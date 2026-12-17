import * as cheerio from "cheerio";
import { z } from "zod";
import { parseFeed } from "@/lib/rss/parser";
import { safeFetchText } from "@/lib/utils/safe-fetch";
import { validateFeedUrl } from "@/lib/utils/url-validator";

const BASE_URL = new URL("https://mshibanami.github.io/GitHubTrendingRSS/");
const MANIFEST_URL = new URL("feed-manifest.json", BASE_URL).toString();
const MANIFEST_TTL_MS = 60 * 60 * 1000;

const periodSchema = z.enum(["daily", "weekly", "monthly"]);
const spokenLanguageSchema = z.enum(["any", "en"]);
const languageSlugSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9._+#*'()-]+$/);
export const githubTrendingRepositoryNameSchema = z.string()
  .min(3)
  .max(201)
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
  .refine((fullName) => fullName.split("/").every((segment) => segment !== "." && segment !== ".."));
const languageSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  slug: languageSlugSchema,
  feeds: z.object({
    daily: z.string().min(1).max(160),
    weekly: z.string().min(1).max(160),
    monthly: z.string().min(1).max(160),
  }),
});
const manifestSchema = z.object({
  generatedAt: z.string().datetime().optional(),
  languages: z.array(languageSchema).min(1).max(5_000),
});

export const githubTrendingSelectionSchema = z.object({
  period: periodSchema.default("daily"),
  language: languageSlugSchema.default("all"),
  spokenLanguage: spokenLanguageSchema.default("any"),
});

export type GitHubTrendingSelection = z.infer<typeof githubTrendingSelectionSchema>;
export type GitHubTrendingLanguage = Pick<z.infer<typeof languageSchema>, "displayName" | "slug">;

export type GitHubTrendingRepository = {
  id: string;
  fullName: string;
  canonicalUrl: string;
  description: string | null;
  imageUrl: string;
  imageAlt: string;
  ownerAvatarUrl: string;
  rank: number;
};

export type GitHubTrendingRepositoryDetails = {
  overview: string | null;
  summary: string | null;
  imageUrl: string;
  imageAlt: string;
  publishedAt: string | null;
  generatedAt: string | null;
};

export type GitHubRepositoryOverviewSections = {
  whatItIs: string;
  whatItDoes: string | null;
  howItWorks: string | null;
};

type FeedManifest = z.infer<typeof manifestSchema>;

let cachedManifest: { expiresAt: number; manifest: FeedManifest } | null = null;
let pendingManifest: Promise<FeedManifest> | null = null;

export class InvalidTrendingSelectionError extends Error {}

async function getFeedManifest(): Promise<FeedManifest> {
  if (cachedManifest && cachedManifest.expiresAt > Date.now()) return cachedManifest.manifest;
  if (pendingManifest) return pendingManifest;

  pendingManifest = (async () => {
    const { text } = await safeFetchText(MANIFEST_URL, {
      timeoutMs: 8_000,
      maxBytes: 1_000_000,
      headers: { Accept: "application/json", "User-Agent": "FastNews-GitHub-Trending" },
    });

    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error("GitHub Trending RSS returned an invalid feed manifest.");
    }

    const parsed = manifestSchema.safeParse(value);
    if (!parsed.success || !parsed.data.languages.some((language) => language.slug === "all")) {
      throw new Error("GitHub Trending RSS returned an invalid feed manifest.");
    }

    cachedManifest = { expiresAt: Date.now() + MANIFEST_TTL_MS, manifest: parsed.data };
    return parsed.data;
  })();

  try {
    return await pendingManifest;
  } finally {
    pendingManifest = null;
  }
}

function repositoryFromUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com" || url.port || url.username || url.password) {
    return null;
  }

  const [owner, name, ...extra] = url.pathname.split("/").filter(Boolean);
  const validSegment = (segment: string | undefined) =>
    Boolean(segment && segment !== "." && segment !== ".." && /^[A-Za-z0-9_.-]+$/.test(segment));
  if (!validSegment(owner) || !validSegment(name) || extra.length > 0) return null;

  const canonicalUrl = `https://github.com/${owner}/${name}`;
  return { owner, name, canonicalUrl };
}

async function resolveTrendingFeed(selection: GitHubTrendingSelection) {
  const manifest = await getFeedManifest();
  const selectedLanguage = manifest.languages.find((language) => language.slug === selection.language);
  if (!selectedLanguage) throw new InvalidTrendingSelectionError("Choose a language available in GitHub Trending RSS.");

  const relativePath = selectedLanguage.feeds[selection.period];
  if (relativePath !== `${selection.period}/${selectedLanguage.slug}.xml`) {
    throw new Error("GitHub Trending RSS returned an invalid feed path.");
  }

  const path = selection.spokenLanguage === "en" ? `en/${relativePath}` : relativePath;
  const feedUrl = new URL(path.split("/").map(encodeURIComponent).join("/"), BASE_URL).toString();
  return { manifest, selectedLanguage, feedUrl };
}

const DECORATIVE_IMAGE = /(?:badge|shields|stargazers|contributors|trendshift|discord|website|documentation|language|license|link\.png)/i;
const OVERVIEW_STOP_HEADING = /^(?:install(?:ation)?|usage|quick\s*start|get(?:ting)?\s+started|setup|configuration|use\s+from|use\s+as|examples?|commands?|deployment|architecture|agents|benchmark|contributing)\b/i;

function safeDisplayImageUrl(value: string, baseUrl: string): string | null {
  try {
    const url = new URL(value, baseUrl);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const hostname = url.hostname.toLowerCase();
    if (hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) return null;
    if (!validateFeedUrl(url.toString()).valid) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function repositoryOverview(
  content: string,
  fullName: string,
): { overview: string; imageUrl: string | null; imageAlt: string | null } {
  const $ = cheerio.load(content);
  $("script, style, noscript, iframe, video, audio, object, embed, pre, code").remove();
  const repositoryUrl = `https://github.com/${fullName}/`;

  const stopHeading = $("h1, h2, h3, h4").toArray().find((node) =>
    OVERVIEW_STOP_HEADING.test($(node).text().trim()),
  );
  if (stopHeading) {
    const heading = $(stopHeading);
    heading.nextAll().remove();
    const parent = heading.parent();
    heading.remove();
    let section = parent;
    const body = $("body").first()[0];
    while (section.parent().length && section.parent()[0] !== body) {
      section.nextAll().remove();
      section = section.parent();
    }
    section.nextAll().remove();
  }

  $("h1, h2, h3, h4, p, li, blockquote, div, br").each((_, node) => {
    $(node).prepend("\n").append("\n");
  });
  let overview = $("body").text()
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (overview.length > 6_000) {
    const lineEnd = overview.lastIndexOf("\n", 6_000);
    const wordEnd = overview.lastIndexOf(" ", 6_000);
    const end = lineEnd > 0 ? lineEnd : wordEnd;
    overview = overview.slice(0, end > 0 ? end : 6_000);
  }

  const image = $("img[src]").toArray().find((node) => {
    const source = $(node).attr("src") || "";
    const alt = $(node).attr("alt") || "";
    return !DECORATIVE_IMAGE.test(`${source} ${alt}`)
      && safeDisplayImageUrl(source, repositoryUrl) !== null;
  });
  const source = image ? $(image).attr("src") || "" : "";
  return {
    overview,
    imageUrl: source ? safeDisplayImageUrl(source, repositoryUrl) : null,
    imageAlt: image ? ($(image).attr("alt")?.trim().slice(0, 200) || null) : null,
  };
}

export function extractGitHubRepositoryOverview(
  content: string,
  fullName: string,
): GitHubRepositoryOverviewSections | null {
  const parsedFullName = githubTrendingRepositoryNameSchema.safeParse(fullName);
  if (!parsedFullName.success) return null;
  const paragraphs = repositoryOverview(content, parsedFullName.data).overview
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => {
      if (!paragraph || /^(?:unlike|compared (?:to|with))\b/i.test(paragraph)) return false;
      const words = paragraph.split(/\s+/);
      if (words.length <= 3 && !/[.!?]/.test(paragraph)) return false;
      const navigationItems = paragraph.split(/\s*[·|•]\s*/);
      return !(
        navigationItems.length >= 3
        && navigationItems.every((item) =>
          /^(?:quick\s*start|how it works|security|customi[sz]e|contribute|docs?)$/i.test(item),
        )
      );
    });

  const [whatItIs, ...details] = paragraphs;
  if (!whatItIs) return null;

  const sentences = details.flatMap((paragraph) =>
    paragraph.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((sentence) => sentence.trim()) ?? [],
  );
  const isHowItWorks = (sentence: string) =>
    /\b(?:self[- ]host|infrastructure|own (?:cloud|model|keys)|postgres|sandbox|isolated scope|database|model provider)\b/i.test(sentence);
  const isWhatItDoes = (sentence: string) =>
    /\b(?:lets?|allows?|enables?|supports?|helps?|message|run code|query|publish|automate|create|manage)\b/i.test(sentence);
  const howItWorksSentences = sentences.filter(isHowItWorks);
  const whatItDoesSentences = sentences.filter((sentence) =>
    isWhatItDoes(sentence) && !isHowItWorks(sentence),
  );
  const otherSentences = sentences.filter((sentence) =>
    !isHowItWorks(sentence) && !isWhatItDoes(sentence),
  );
  const truncate = (text: string, maxLength: number) => {
    if (text.length <= maxLength) return text;
    const end = text.lastIndexOf(" ", maxLength);
    return text.slice(0, end > 0 ? end : maxLength);
  };

  return {
    whatItIs: truncate(whatItIs, 500),
    whatItDoes: truncate((whatItDoesSentences[0] ?? otherSentences[0] ?? ""), 2_000) || null,
    howItWorks: truncate(howItWorksSentences.join("\n\n"), 3_000) || null,
  };
}

export async function fetchGitHubTrendingRepositoryDetails(
  selection: GitHubTrendingSelection,
  fullName: string,
): Promise<GitHubTrendingRepositoryDetails | null> {
  const parsedFullName = githubTrendingRepositoryNameSchema.parse(fullName);
  const { manifest, feedUrl } = await resolveTrendingFeed(selection);
  const feed = await parseFeed(feedUrl);
  const targetUrl = `https://github.com/${parsedFullName}`.toLowerCase();
  const item = feed.items.find((candidate) =>
    repositoryFromUrl(candidate.url)?.canonicalUrl.toLowerCase() === targetUrl,
  );
  if (!item) return null;

  const detail = item.content
    ? repositoryOverview(item.content, parsedFullName)
    : { overview: "", imageUrl: null, imageAlt: null };
  const compactOverview = detail.overview.replace(/\s+/g, " ").trim();
  const overviewEnd = compactOverview.length > 2_500
    ? compactOverview.lastIndexOf(" ", 2_500)
    : compactOverview.length;
  const owner = parsedFullName.split("/")[0];
  return {
    overview: compactOverview
      ? compactOverview.slice(0, overviewEnd > 0 ? overviewEnd : 2_500)
      : null,
    summary: item.summary?.trim().slice(0, 500) || null,
    imageUrl: detail.imageUrl ?? `https://github.com/${owner}.png?size=256`,
    imageAlt: detail.imageAlt ?? `GitHub avatar for ${owner}`,
    publishedAt: item.publishedAt?.toISOString() ?? null,
    generatedAt: manifest.generatedAt ?? null,
  };
}

export async function fetchGitHubTrending(
  selection: GitHubTrendingSelection
): Promise<{
  data: GitHubTrendingRepository[];
  languages: GitHubTrendingLanguage[];
  period: GitHubTrendingSelection["period"];
  language: string;
  spokenLanguage: GitHubTrendingSelection["spokenLanguage"];
  feedUrl: string;
  generatedAt: string | null;
}> {
  const { manifest, selectedLanguage, feedUrl } = await resolveTrendingFeed(selection);
  const feed = await parseFeed(feedUrl);
  const seen = new Set<string>();
  const data: GitHubTrendingRepository[] = [];

  for (const item of feed.items) {
    const repository = repositoryFromUrl(item.url);
    if (!repository) continue;
    const key = repository.canonicalUrl.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const fullName = `${repository.owner}/${repository.name}`;
    const ownerAvatarUrl = `https://github.com/${repository.owner}.png?size=256`;
    const image = item.content ? repositoryOverview(item.content, fullName) : { imageUrl: null, imageAlt: null };
    data.push({
      id: key,
      fullName,
      canonicalUrl: repository.canonicalUrl,
      description: item.summary?.trim().slice(0, 500) || null,
      imageUrl: image.imageUrl ?? ownerAvatarUrl,
      imageAlt: image.imageAlt ?? `GitHub avatar for ${repository.owner}`,
      ownerAvatarUrl,
      rank: data.length + 1,
    });
  }

  return {
    data,
    languages: manifest.languages.map(({ displayName, slug }) => ({ displayName, slug })),
    period: selection.period,
    language: selectedLanguage.slug,
    spokenLanguage: selection.spokenLanguage,
    feedUrl,
    generatedAt: manifest.generatedAt ?? null,
  };
}
