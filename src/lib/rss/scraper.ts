import * as cheerio from "cheerio";
import { validateFeedUrl } from "@/lib/utils/url-validator";
import { safeFetchText } from "@/lib/utils/safe-fetch";
import type { ArticleContentImage } from "./articleImages";
import { normalizeRssImageUrl } from "./imageUrl";

const CONTENT_SELECTORS = [
  "article",
  '[role="main"]',
  ".post-content",
  ".entry-content",
  ".article-content",
  ".article-body",
  ".post-body",
  ".story-body",
  ".content-body",
  ".blog-content",
  ".blog-body",
  ".blog-detail",
  ".blog__body",
  ".page-content",
  ".single-content",
  ".td-post-content",
  ".c-content",
  ".cmp-text",
  ".field--name-body",
  ".node__content",
  ".prose",
  ".rich-text",
  ".markdown-body",
  "main",
  "#content",
  "#article-body",
  "#post-content",
  ".content",
  "[itemprop='articleBody']",
  "[class*='article-body']",
  "[class*='post-content']",
  "[class*='entry-content']",
  "[class*='blog-content']",
  "[class*='BlogPost']",
];

const REMOVE_SELECTORS = [
  "script", "style", "noscript", "iframe", "svg",
  "nav", "footer", "header",
  ".sidebar", ".comments", ".social-share", ".share-buttons",
  ".related-posts", ".advertisement", ".ad", ".ads",
  ".newsletter-signup", ".cookie-banner", ".popup", ".modal",
  ".breadcrumb", ".breadcrumbs", ".pagination",
  ".author-bio", ".author-box",
  ".wp-block-latest-posts", ".wp-block-categories",
  ".linkby-widget", ".related-content",
  "[class*='InlineContentCardsContainer']", "[class*='InlineContentCard']",
  "[class*='RelatedContent']", "[class*='RelatedStories']",
  "[class*='Taboola']", "[class*='GoogleNews']",
  "[class*='StyledAdUnit']", "[class*='AppPromo']", "[class*='app-promo']",
  "[data-testid*='related']",
  '[role="navigation"]', '[role="complementary"]',
];

const MAX_BODY_SIZE = 2_000_000;
const MAX_CONTENT_SIZE = 200_000;
const FETCH_TIMEOUT = 15_000;
const MIN_CONTENT_TEXT_LENGTH = 100;
const MAX_ARTICLE_IMAGES = 8;
const VIDEO_DURATION = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const COMMON_STORY_WORDS = new Set([
  "after", "also", "and", "are", "been", "but", "for", "from", "has", "have",
  "her", "his", "into", "its", "more", "not", "off", "one", "out", "over",
  "said", "she", "that", "the", "their", "them", "they", "this", "was", "were",
  "what", "when", "who", "with", "you",
]);

export type ScrapedArticleImage = ArticleContentImage;

function storyWords(text: string): Set<string> {
  const words = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return new Set(words.filter((word) => !COMMON_STORY_WORDS.has(word)));
}

function isImageRelevantToStory(
  imageText: string,
  storyContext: string,
): boolean {
  const imageWords = storyWords(imageText);
  const contextWords = storyWords(storyContext);
  if (imageWords.size === 0 || contextWords.size === 0) return false;

  const overlap = [...imageWords].filter((word) => contextWords.has(word));
  return overlap.length >= Math.min(imageWords.size, 2);
}

function isSmallAvatar(
  widthAttribute: string | undefined,
  heightAttribute: string | undefined,
  imageUrl: string,
): boolean {
  const urlDimensions = imageUrl.match(/(?:^|\/)w_(\d+)%2ch_(\d+)/i);
  const width = Number(widthAttribute || urlDimensions?.[1]);
  const height = Number(heightAttribute || urlDimensions?.[2]);
  return width > 0 && height > 0 && Math.max(width, height) <= 80;
}

const NON_STORY_PARAGRAPHS = [
  /^watch\s+(?:the\s+)?video\s+(?:above|below)\b/i,
  /^know\s+the\s+news\s+with\b/i,
  /^(?:download|install)\s+(?:the\s+)?(?:7news\s+)?app\b/i,
  /^add\s+.+\s+as\s+your\s+(?:preferred|favorite)\s+(?:news\s+)?source\b/i,
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cleanHtml($: cheerio.CheerioAPI, el: cheerio.Cheerio<any>): string | null {
  const clone = el.clone();
  for (const sel of REMOVE_SELECTORS) {
    clone.find(sel).remove();
  }
  clone.find("p").each((_, paragraph) => {
    const node = $(paragraph);
    const text = node.text().replace(/\s+/g, " ").trim();
    if (NON_STORY_PARAGRAPHS.some((pattern) => pattern.test(text))) {
      node.remove();
    }
  });
  const html = clone.html();
  if (!html) return null;

  const text = clone.text().replace(/\s+/g, " ").trim();
  if (text.length < MIN_CONTENT_TEXT_LENGTH) return null;

  return html.length > MAX_CONTENT_SIZE ? html.slice(0, MAX_CONTENT_SIZE) : html;
}

function findBestContentBlock($: cheerio.CheerioAPI): string | null {
  for (const selector of CONTENT_SELECTORS) {
    const el = $(selector).first();
    if (el.length > 0) {
      const cleaned = cleanHtml($, el);
      if (cleaned) return cleaned;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let bestEl: cheerio.Cheerio<any> | null = null;
  let bestScore = 0;

  $("div, section").each((_, elem) => {
    const el = $(elem);
    const text = el.text().replace(/\s+/g, " ").trim();
    const paragraphs = el.find("p").length;
    const links = el.find("a").length;

    if (text.length < 300 || paragraphs < 2) return;

    const linkDensity = links > 0 ? text.length / links : text.length;
    const score = text.length * 0.5 + paragraphs * 100 + linkDensity * 0.1;

    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
    }
  });

  if (bestEl) {
    const cleaned = cleanHtml($, bestEl);
    if (cleaned) return cleaned;
  }

  return null;
}

export function extractArticleImages(
  content: string | null,
  baseUrl: string,
  storyContext = "",
): ScrapedArticleImage[] {
  if (!content) return [];
  const $ = cheerio.load(content);
  const images: ScrapedArticleImage[] = [];
  const seen = new Set<string>();

  $("img").each((_, element) => {
    if (images.length >= MAX_ARTICLE_IMAGES) return false;
    const image = $(element);
    const srcSetCandidate = image.attr("srcset")?.split(",")[0]?.trim().split(/\s+/)[0];
    const candidate = [
      image.attr("src"),
      image.attr("data-src"),
      image.attr("data-lazy-src"),
      image.attr("data-original"),
      srcSetCandidate,
    ].find(Boolean);
    const url = normalizeRssImageUrl(candidate, baseUrl);
    if (!url || seen.has(url)) return;

    const figure = image.closest("figure");
    const caption = figure.find("figcaption").first().text().trim()
      || image.parent().find("[class*='Caption']").first().text().trim();
    const alt = (image.attr("alt") || "").trim();
    const anchor = image.closest("a");
    const isVideoThumbnail = VIDEO_DURATION.test(caption);
    const imageText = [alt, image.attr("title"), anchor.attr("title"), anchor.attr("aria-label")]
      .filter(Boolean)
      .join(" ");
    const imageWords = storyWords(imageText);
    if (
      isSmallAvatar(image.attr("width"), image.attr("height"), url)
      || (isVideoThumbnail && !isImageRelevantToStory(imageText, storyContext))
      || (imageWords.size >= 5 && !isImageRelevantToStory(imageText, storyContext))
    ) return;
    seen.add(url);
    images.push({
      url,
      alt: alt.slice(0, 300),
      caption: (isVideoThumbnail ? "" : caption).replace(/\s+/g, " ").slice(0, 300),
    });
  });

  return images;
}

export interface ScrapedArticle {
  title: string;
  content: string | null;
  imageUrl: string | null;
  author: string | null;
  excerpt: string | null;
}

/**
 * Fetch an arbitrary web page once and extract article metadata + readable
 * content (read-it-later). Reuses the same SSRF-safe fetch and content-block
 * heuristics as scrapeFullText, but also returns title/image/author so a saved
 * URL can be stored as a first-class Article.
 */
export async function scrapeArticle(url: string): Promise<ScrapedArticle | null> {
  const validation = validateFeedUrl(url);
  if (!validation.valid) return null;

  try {
    const { text: html, contentType } = await safeFetchText(url, {
      timeoutMs: FETCH_TIMEOUT,
      maxBytes: MAX_BODY_SIZE,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; AI-News-Summary/1.0; +https://github.com/critdang/ai-news-summary)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
      },
    });

    if (!contentType.includes("text/html") && !contentType.includes("xhtml")) {
      return null;
    }

    const $ = cheerio.load(html);

    const meta = (name: string) =>
      $(`meta[property="${name}"]`).attr("content") ||
      $(`meta[name="${name}"]`).attr("content") ||
      null;

    const title =
      meta("og:title") ||
      meta("twitter:title") ||
      $("title").first().text().trim() ||
      $("h1").first().text().trim() ||
      url;

    const imageUrl = meta("og:image") || meta("twitter:image") || null;
    const author =
      meta("author") || meta("article:author") || $('[rel="author"]').first().text().trim() || null;

    // Strip chrome before scoring the content block (mirrors scrapeFullText).
    for (const sel of REMOVE_SELECTORS) {
      $(sel).remove();
    }
    const content = findBestContentBlock($);

    const excerpt = content
      ? cheerio.load(content).text().replace(/\s+/g, " ").trim().slice(0, 300)
      : null;

    return {
      title: title.slice(0, 500),
      content,
      imageUrl,
      author: author ? author.slice(0, 200) : null,
      excerpt,
    };
  } catch {
    return null;
  }
}

export async function scrapeFullText(url: string): Promise<string | null> {
  const validation = validateFeedUrl(url);
  if (!validation.valid) return null;

  try {
    const { text: html, contentType } = await safeFetchText(url, {
      timeoutMs: FETCH_TIMEOUT,
      maxBytes: MAX_BODY_SIZE,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; AI-News-Summary/1.0; +https://github.com/critdang/ai-news-summary)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
      },
    });

    if (!contentType.includes("text/html") && !contentType.includes("xhtml")) {
      return null;
    }

    const $ = cheerio.load(html);

    for (const sel of REMOVE_SELECTORS) {
      $(sel).remove();
    }

    const content = findBestContentBlock($);

    return content;
  } catch {
    return null;
  }
}
