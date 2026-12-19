import { withRequestHistory } from "@/lib/requestHistory";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { summarizeArticle, summarizeBatch, type AIProviderSelection, type BatchArticleInput } from "@/lib/aiProvider";
import { mapWithConcurrency, prepareArticleBatches } from "@/lib/batchProcessing";
import { briefingImpact } from "@/lib/briefing";
import { resolveAIModel } from "@/lib/preferences";
import { parseFeed } from "@/lib/rss/parser";
import { canonicalizeUrl } from "@/lib/urlUtils";
import { scrapeArticle } from "@/lib/rss/scraper";
import { validateFeedUrl } from "@/lib/utils/url-validator";
import * as cheerio from "cheerio";
import { authenticatedUser } from "@/lib/api-auth";
import { getUserProviderKeys } from "@/lib/providerCredentials";
import { extractGitHubRepository, fetchGitHubRepositoryMetadata } from "@/lib/githubRssEnrichment";
import { groupStories } from "@/lib/storyGrouping";

export const maxDuration = 300;

const ALLOWED_HOURS = new Set([12, 24, 48, 72, 168]);
const FEED_FETCH_CONCURRENCY = 4;

type BriefingSource = {
  id: string;
  title: string;
  url: string;
  category: { name: string };
};

async function providerSelection(userId: string, preference: { aiProvider: string; aiModel: string } | null): Promise<AIProviderSelection> {
  const environmentProvider = process.env.AI_PROVIDER === "gemini" || process.env.AI_PROVIDER === "mock"
    ? process.env.AI_PROVIDER
    : "groq";
  const provider = preference?.aiProvider === "gemini" || preference?.aiProvider === "groq" || preference?.aiProvider === "mock"
    ? preference.aiProvider
    : environmentProvider;
  return {
    provider,
    model: resolveAIModel(provider, preference?.aiModel),
    apiKeys: await getUserProviderKeys(userId),
  };
}

async function updateSourceHealth(sourceId: string, error?: string) {
  const checkedAt = new Date();
  if (error) {
    await Promise.all([
      prisma.source.update({
        where: { id: sourceId },
        data: { errorCount: { increment: 1 }, fetchError: error },
      }),
      prisma.feedHealth.upsert({
        where: { sourceId },
        update: { consecutiveFailures: { increment: 1 }, lastError: error, lastChecked: checkedAt },
        create: { sourceId, consecutiveFailures: 1, lastError: error, lastChecked: checkedAt },
      }),
    ]);
    return;
  }
  await Promise.all([
    prisma.source.update({
      where: { id: sourceId },
      data: { lastFetched: checkedAt, errorCount: 0, fetchError: null },
    }),
    prisma.feedHealth.upsert({
      where: { sourceId },
      update: { consecutiveFailures: 0, lastSuccess: checkedAt, lastError: null, lastChecked: checkedAt },
      create: { sourceId, consecutiveFailures: 0, lastSuccess: checkedAt, lastChecked: checkedAt },
    }),
  ]);
}

async function fetchSelectedSources(
  sources: BriefingSource[],
  cutoff: Date,
  now: Date,
  enableGitHubEnrichment: boolean
) {
  const eligibleSources = sources;
  const fetched = await mapWithConcurrency(eligibleSources, FEED_FETCH_CONCURRENCY, async (source) => {
    try {
      const feed = await parseFeed(source.url);
      await updateSourceHealth(source.id);
      const candidates: Array<{
        canonicalUrl: string; title: string; url: string; excerpt: string | null; summary: string | null;
        imageUrl: string | null;
        publishedAt: Date | null; sourceId: string; githubStars: number | null; githubForks: number | null;
        githubTopics: string[]; githubUpdatedAt: Date | null;
      }> = [];
      let githubLookups = 0;
      for (const item of feed.items) {
        if (item.publishedAt && (item.publishedAt < cutoff || item.publishedAt > now)) continue;
        const canonicalUrl = canonicalizeUrl(item.url);
        if (!canonicalUrl) continue;
        const excerpt = item.content || item.summary || null;
        const repository = enableGitHubEnrichment && githubLookups < 10
          ? extractGitHubRepository(item.url, item.title, item.content, item.summary)
          : null;
        const github = repository ? await fetchGitHubRepositoryMetadata(repository) : null;
        if (repository) githubLookups += 1;
        candidates.push({
          canonicalUrl,
          title: item.title || "Untitled",
          url: canonicalUrl,
          excerpt: excerpt?.slice(0, 2_000) ?? null,
          summary: item.summary?.slice(0, 500) ?? null,
          imageUrl: item.imageUrl,
          publishedAt: item.publishedAt,
          sourceId: source.id,
          githubStars: github?.stars ?? null,
          githubForks: github?.forks ?? null,
          githubTopics: github?.topics ?? [],
          githubUpdatedAt: github?.updatedAt ?? null,
        });
      }
      return { source, itemCount: feed.items.length, candidates, error: null };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message.slice(0, 500) : "Feed request failed";
      await updateSourceHealth(source.id, message);
      console.error(`[briefing] Could not fetch source ${source.id}: ${message}`);
      return { source, itemCount: 0, candidates: [], error: message };
    }
  });

  const uniqueCandidates = new Map<string, (typeof fetched)[number]["candidates"][number]>();
  for (const result of fetched) {
    for (const candidate of result.candidates) {
      const key = JSON.stringify([candidate.sourceId, candidate.canonicalUrl]);
      if (!uniqueCandidates.has(key)) uniqueCandidates.set(key, candidate);
    }
  }
  const candidates = [...uniqueCandidates.values()];
  const inserted = candidates.length
    ? await prisma.article.createMany({
        data: candidates.map((candidate) => ({
          title: candidate.title,
          url: candidate.url,
          canonicalUrl: candidate.canonicalUrl,
          excerpt: candidate.excerpt,
          summary: candidate.summary,
          imageUrl: candidate.imageUrl,
          publishedAt: candidate.publishedAt,
          sourceId: candidate.sourceId,
          processingStatus: "pending",
          githubStars: candidate.githubStars,
          githubForks: candidate.githubForks,
          githubTopics: candidate.githubTopics,
          githubUpdatedAt: candidate.githubUpdatedAt,
        })),
        skipDuplicates: true,
      })
    : { count: 0 };

  return {
    sourcesChecked: eligibleSources.length,
    itemsFetched: fetched.reduce((sum, result) => sum + result.itemCount, 0),
    newArticles: inserted.count,
    failedSources: fetched.filter((result) => result.error).map((result) => result.source.title),
  };
}

async function handlePOST(request: NextRequest): Promise<NextResponse> {
  const { userId, response } = await authenticatedUser();
  if (!userId) return response!;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "A briefing request is required" }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const requestedUrl = typeof input.url === "string" ? input.url.trim() : "";
  if (requestedUrl) {
    if (requestedUrl.length > 2_000) {
      return NextResponse.json({ error: "Article URL is too long" }, { status: 400 });
    }
    const validation = validateFeedUrl(requestedUrl);
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error || "Invalid article URL" }, { status: 400 });
    }

    try {
      const [preferences, scraped] = await Promise.all([
        prisma.userPreference.findUnique({ where: { userId }, select: { language: true, aiProvider: true, aiModel: true } }),
        scrapeArticle(requestedUrl),
      ]);
      if (!scraped) {
        return NextResponse.json({ error: "Could not extract readable article content from this URL" }, { status: 422 });
      }
      const provider = await providerSelection(userId, preferences);
      const articleText = scraped.content
        ? cheerio.load(scraped.content).text().replace(/\s+/g, " ").trim().slice(0, 12_000)
        : scraped.excerpt;
      const outcome = await summarizeArticle(
        scraped.title,
        articleText,
        preferences?.language || process.env.DEFAULT_LANGUAGE || "vi",
        provider,
      );
      if (!outcome) {
        return NextResponse.json({ error: "AI providers could not summarize this article" }, { status: 502 });
      }
      const parsedUrl = new URL(requestedUrl);
      return NextResponse.json({
        data: [{
          id: `url-${encodeURIComponent(parsedUrl.hostname)}-${Date.now()}`,
          title: scraped.title,
          url: requestedUrl,
          publisher: parsedUrl.hostname,
          category: "From URL",
          displayDate: null,
          dateLabel: "Published",
          summary: outcome.result.summary,
          relevanceScore: outcome.result.relevanceScore,
          relevanceExplanation: outcome.result.relevanceExplanation,
          impact: briefingImpact(outcome.result.relevanceScore),
          tags: outcome.result.tags,
        }],
        scanned: 1,
        provider: outcome.provider,
        model: outcome.model,
      });
    } catch (error) {
      console.error("URL briefing generation failed:", error);
      return NextResponse.json({ error: "Could not fetch or generate a briefing for this URL" }, { status: 500 });
    }
  }

  const hours = Number(input.hours ?? 24);
  if (!Number.isInteger(hours) || !ALLOWED_HOURS.has(hours)) {
    return NextResponse.json({ error: "Choose a range from 12 hours to 7 days" }, { status: 400 });
  }
  const categories = input.categories ?? [];
  if (!Array.isArray(categories) || categories.length > 20 || categories.some((name) => typeof name !== "string" || name.length > 100)) {
    return NextResponse.json({ error: "Category filter is invalid" }, { status: 400 });
  }
  if (input.refreshFeeds !== undefined && typeof input.refreshFeeds !== "boolean") {
    return NextResponse.json({ error: "Feed refresh option is invalid" }, { status: 400 });
  }

  try {
    const now = new Date();
    const cutoff = new Date(now.getTime() - hours * 60 * 60 * 1000);
    const [preferences, configuredSources] = await Promise.all([
      prisma.userPreference.findUnique({ where: { userId }, select: { language: true, aiProvider: true, aiModel: true, githubEnrichmentEnabled: true } }),
      prisma.source.findMany({
        where: { userId, isActive: true, ...(categories.length ? { category: { name: { in: categories as string[] } } } : {}) },
        include: { category: { select: { name: true } } },
        orderBy: [{ category: { name: "asc" } }, { title: "asc" }],
      }),
    ]);
    const refresh = input.refreshFeeds === false ? null : await fetchSelectedSources(
      configuredSources as BriefingSource[],
      cutoff,
      now,
      preferences?.githubEnrichmentEnabled ?? true,
    );
    const queryNow = new Date();
    const queryCutoff = new Date(queryNow.getTime() - hours * 60 * 60 * 1000);

    const articles = await prisma.article.findMany({
      where: {
        source: {
          userId,
          isActive: true,
          ...(categories.length ? { category: { name: { in: categories as string[] } } } : {}),
        },
        OR: [
          { publishedAt: { gte: queryCutoff, lte: queryNow } },
          { publishedAt: null, githubUpdatedAt: { gte: queryCutoff, lte: queryNow } },
          { publishedAt: null, githubUpdatedAt: null, firstSeenAt: { gte: queryCutoff, lte: queryNow } },
        ],
      },
      orderBy: [
        { relevanceScore: "desc" },
        { publishedAt: "desc" },
        { githubUpdatedAt: "desc" },
        { firstSeenAt: "desc" },
      ],
      select: {
        id: true,
        title: true,
        url: true,
        canonicalUrl: true,
        sourceId: true,
        excerpt: true,
        summary: true,
        aiSummary: true,
        publishedAt: true,
        githubUpdatedAt: true,
        firstSeenAt: true,
        relevanceScore: true,
        tags: true,
        source: { select: { title: true, category: { select: { name: true } } } },
      },
    });
    if (articles.length === 0) {
      return NextResponse.json({ data: [], scanned: 0, summarized: 0, hours, refresh, truncated: false, omitted: 0 });
    }

    const stories = groupStories(articles);
    const inputs: BatchArticleInput[] = stories.map((group) => {
      const article = group[0];
      return ({
      canonicalUrl: article.canonicalUrl,
      title: article.title,
      publisher: article.source.title,
      publishedAt: (article.publishedAt ?? article.githubUpdatedAt ?? article.firstSeenAt).toISOString(),
      excerpt: group.map((item) => `${item.source.title}: ${item.excerpt || item.summary || item.aiSummary || ""}`).join("\n"),
      category: article.source.category.name,
      });
    });
    const prepared = prepareArticleBatches(inputs, {
      maxArticles: 5,
      maxInputChars: 20_000,
      maxExcerptChars: 1_200,
    });
    const provider = await providerSelection(userId, preferences);
    const batches = prepared.batches;
    const responses = await mapWithConcurrency(batches, 2, (batch) =>
      summarizeBatch(batch, preferences?.language || process.env.DEFAULT_LANGUAGE || "vi", provider)
    );
    const summaries = new Map(
      responses.flatMap((response) => response?.results.map((result) => [result.canonicalUrl, result] as const) ?? [])
    );
    const data = stories.flatMap((group) => {
      const article = group[0];
      const summary = summaries.get(article.canonicalUrl);
      if (!summary) return [];
      return [{
        id: article.id,
        title: article.title,
        url: article.url,
        publisher: article.source.title,
        publishers: group.map((item) => item.source.title),
        category: article.source.category.name,
        displayDate: (article.publishedAt ?? article.githubUpdatedAt ?? article.firstSeenAt).toISOString(),
        dateLabel: article.publishedAt ? "Published" : article.githubUpdatedAt ? "Updated" : "Received",
        summary: summary.summary,
        relevanceScore: summary.relevanceScore,
        relevanceExplanation: summary.relevanceExplanation,
        impact: briefingImpact(summary.relevanceScore),
        tags: summary.tags,
      }];
    });
    if (data.length === 0) {
      return NextResponse.json({
        error: `AI provider ${provider.provider || "configured"} could not summarize the fetched articles. Check provider credentials, model access, or rate limits.`,
        refresh,
        scanned: stories.length,
      }, { status: 502 });
    }
    const omitted = stories.length - data.length;
    return NextResponse.json({
      data,
      scanned: stories.length,
      summarized: data.length,
      hours,
      refresh,
      truncated: omitted > 0,
      omitted,
      provider: responses.find((response) => response)?.provider ?? null,
      model: responses.find((response) => response)?.model ?? null,
    });
  } catch (error) {
    console.error("Daily briefing generation failed:", error);
    return NextResponse.json({ error: "Could not fetch feeds or generate the daily briefing" }, { status: 500 });
  }
}

export const POST = withRequestHistory("POST", "/api/briefing", handlePOST);
