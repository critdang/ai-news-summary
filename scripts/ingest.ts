/**
 * scripts/ingest.ts
 *
 * Scheduled ingestion worker (run by Vercel Cron or the local CLI).
 *
 * For each configured source:
 *   1. Fetch + parse the RSS feed (SSRF-safe via src/lib/rss/parser).
 *   2. Deduplicate by canonical URL.
 *   3. Persist new article metadata for on-demand summarization in the reader.
 *   4. Update Source / FeedHealth / IngestionRun diagnostics.
 *
 * Reliability:
 *   - One source failing does NOT abort other sources (partial success).
 *   - Runs are idempotent: re-running does not create duplicates.
 *   - Splits the total new-article budget across sources.
 *   - Never retries permanent errors; transient errors get exponential backoff.
 *
 * Database credentials are read from the environment only — never logged,
 * never committed. This worker does not call AI providers.
 */

import { prisma } from "../src/lib/prisma.ts";
import { writeRequestHistory, type RequestOutcome } from "../src/lib/requestHistoryStore.ts";
import { parseFeed } from "../src/lib/rss/parser.ts";
import { canonicalizeUrl } from "../src/lib/urlUtils.ts";
import { categorySlug, DEFAULT_CATEGORIES } from "../src/lib/categoryUtils.ts";
import { allocateSourceArticleLimits } from "../src/lib/sourceLimits.ts";
import { mapWithConcurrency } from "../src/lib/batchProcessing.ts";
import { isScheduledIngestionDue } from "../src/lib/ingestionSchedule.ts";
import { extractGitHubRepository, fetchGitHubRepositoryMetadata } from "../src/lib/githubRssEnrichment.ts";
import { GITHUB_BLOG_FEED, isGitHubBlogFeedUrl } from "../src/lib/githubBlogFeeds.ts";
import { AUSTRALIAN_NEWS_CATEGORY, AUSTRALIAN_NEWS_FEEDS } from "../src/lib/australianNewsFeeds.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Config
// ─────────────────────────────────────────────────────────────────────────────

const MAX_ARTICLES_PER_RUN = Number(
  process.env.MAX_ARTICLES_PER_RUN || process.env.MAX_ARTICLES_PER_SOURCE
) || 50;
const FEED_FETCH_CONCURRENCY = Math.max(1, Number(process.env.FEED_FETCH_CONCURRENCY) || 4);
const DEFAULT_LANGUAGE = process.env.DEFAULT_LANGUAGE || "vi";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface ArticleCandidate {
  canonicalUrl: string;
  title: string;
  publisher: string;
  publishedAt: string | null;
  excerpt: string | null;
  category: string;
  sourceId: string;
  url: string;
  originalTitle: string;
  summary: string | null;
  imageUrl: string | null;
  githubStars: number | null;
  githubForks: number | null;
  githubTopics: string[];
  githubUpdatedAt: Date | null;
}

interface SourceFetchResult {
  sourceId: string;
  sourceUrl: string;
  fetched: number;
  skipped: number;
  candidates: ArticleCandidate[];
  error?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

async function ensureSourcePreference(userId: string): Promise<void> {
  const existing = await prisma.userPreference.findUnique({ where: { userId } });
  if (!existing) {
    await prisma.userPreference.create({
      data: {
        language: DEFAULT_LANGUAGE,
        retentionDays: 45,
        aiProvider: process.env.AI_PROVIDER || "groq",
        aiModel: process.env.AI_PROVIDER === "gemini"
          ? process.env.AI_MODEL || "gemini-3.8-flash"
          : process.env.GROQ_MODEL || "openai/gpt-oss-20b",
        maxArticlesPerSource: MAX_ARTICLES_PER_RUN,
        ingestionIntervalHours: 12,
        userId,
      },
    });
  }
}

export async function ensureDefaultCategories(userId: string): Promise<void> {
  for (const [sortOrder, name] of DEFAULT_CATEGORIES.entries()) {
    await prisma.category.upsert({
      where: { userId_slug: { userId, slug: categorySlug(name) } },
      update: {},
      create: { name, slug: categorySlug(name), sortOrder, userId },
    });
  }
}

export async function ensureGitHubBlogSource(userId: string): Promise<void> {
  const existingSources = await prisma.source.findMany({
    where: { userId },
    select: { id: true, url: true },
  });
  let source = existingSources.find((candidate) => isGitHubBlogFeedUrl(candidate.url));

  if (!source) {
    const slug = categorySlug(GITHUB_BLOG_FEED.category);
    const category = await prisma.category.upsert({
      where: { userId_slug: { userId, slug } },
      update: {},
      create: {
        name: GITHUB_BLOG_FEED.category,
        slug,
        sortOrder: DEFAULT_CATEGORIES.length,
        userId,
      },
    });
    source = await prisma.source.upsert({
      where: { userId_url: { userId, url: GITHUB_BLOG_FEED.url } },
      update: {},
      create: {
        title: GITHUB_BLOG_FEED.title,
        url: GITHUB_BLOG_FEED.url,
        categoryId: category.id,
        userId,
      },
    });
  }

  await prisma.feedHealth.upsert({
    where: { sourceId: source.id },
    update: {},
    create: { sourceId: source.id, consecutiveFailures: 0 },
  });
}

export async function ensureAustralianNewsSources(userId: string): Promise<void> {
  const slug = categorySlug(AUSTRALIAN_NEWS_CATEGORY);
  const category = await prisma.category.upsert({
    where: { userId_slug: { userId, slug } },
    update: {},
    create: {
      name: AUSTRALIAN_NEWS_CATEGORY,
      slug,
      sortOrder: DEFAULT_CATEGORIES.length + 1,
      userId,
    },
  });
  const existingSources = await prisma.source.findMany({
    where: { userId },
    select: { id: true, url: true, categoryId: true },
  });
  const sourcesByUrl = new Map(
    existingSources.map((source) => [canonicalizeUrl(source.url), source]),
  );

  for (const feed of AUSTRALIAN_NEWS_FEEDS) {
    const canonicalUrl = canonicalizeUrl(feed.url);
    const existing = sourcesByUrl.get(canonicalUrl);
    const source = existing
      ? existing.categoryId === category.id
        ? existing
        : await prisma.source.update({
          where: { id: existing.id },
          data: { categoryId: category.id },
        })
      : await prisma.source.create({
        data: {
          title: feed.title,
          url: feed.url,
          categoryId: category.id,
          userId,
        },
      });

    await prisma.feedHealth.upsert({
      where: { sourceId: source.id },
      update: {},
      create: { sourceId: source.id, consecutiveFailures: 0 },
    });
  }
}

export async function markStaleIngestionRuns(now = new Date(), userId?: string): Promise<number> {
  const cutoff = new Date(now.getTime() - 30 * 60 * 1000);
  const result = await prisma.ingestionRun.updateMany({
    where: { status: "running", startedAt: { lt: cutoff }, ...(userId ? { userId } : {}) },
    data: {
      status: "failed",
      completedAt: now,
      errorMessage: "Marked failed because the run did not finish within 30 minutes.",
    },
  });
  return result.count;
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-source fetch and normalization
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchSourceCandidates(
  source: {
    id: string;
    url: string;
    title: string;
    category: string;
  },
  articleLimit: number,
  options: { enableGitHubEnrichment?: boolean } = {}
): Promise<SourceFetchResult> {
  const result: SourceFetchResult = {
    sourceId: source.id,
    sourceUrl: source.url,
    fetched: 0,
    skipped: 0,
    candidates: [],
  };

  let parsed;
  try {
    try {
      parsed = await parseFeed(source.url);
    } catch (error) {
      const aborted = error instanceof Error && (error.name === "AbortError" || /operation was aborted/i.test(error.message));
      if (!aborted) throw error;
      // A single retry can recover from a transient feed timeout.
      parsed = await parseFeed(source.url);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Update feed health: record failure.
    await updateFeedHealth(source.id, false, message);
    await prisma.source.update({
      where: { id: source.id },
      data: { errorCount: { increment: 1 }, fetchError: message },
    });
    result.error = message;
    return result;
  }

  result.fetched = parsed.items.length;
  const items = parsed.items.slice(0, Math.max(0, articleLimit));

  let githubLookups = 0;
  for (const item of items) {
    const canonical = canonicalizeUrl(item.url);
    if (!canonical) {
      result.skipped++;
      continue;
    }
    const excerpt = item.content || item.summary || null;
    const repository = options.enableGitHubEnrichment && githubLookups < 10
      ? extractGitHubRepository(item.url, item.title, item.content, item.summary)
      : null;
    const github = repository ? await fetchGitHubRepositoryMetadata(repository) : null;
    if (repository) githubLookups += 1;
    result.candidates.push({
      canonicalUrl: canonical,
      title: item.title || "Untitled",
      originalTitle: item.title || "Untitled",
      publisher: parsed.title || source.title,
      publishedAt: item.publishedAt?.toISOString() ?? null,
      excerpt: excerpt ? excerpt.slice(0, 2000) : null,
      category: source.category,
      sourceId: source.id,
      url: item.url,
      summary: github?.description ?? item.summary ?? null,
      imageUrl: item.imageUrl,
      githubStars: github?.stars ?? null,
      githubForks: github?.forks ?? null,
      githubTopics: github?.topics ?? [],
      githubUpdatedAt: github?.updatedAt ?? null,
    });
  }

  // Mark source as successfully fetched.
  await updateFeedHealth(source.id, true);
  await prisma.source.update({
    where: { id: source.id },
    data: {
      lastFetched: new Date(),
      errorCount: 0,
      fetchError: null,
      title: parsed.title || source.title,
    },
  });

  return result;
}

async function updateFeedHealth(
  sourceId: string,
  success: boolean,
  error?: string
): Promise<void> {
  const health = await prisma.feedHealth.findUnique({ where: { sourceId } });
  if (success) {
    if (health) {
      await prisma.feedHealth.update({
        where: { sourceId },
        data: {
          consecutiveFailures: 0,
          lastSuccess: new Date(),
          lastError: null,
          lastChecked: new Date(),
        },
      });
    } else {
      await prisma.feedHealth.create({
        data: {
          sourceId,
          consecutiveFailures: 0,
          lastSuccess: new Date(),
          lastChecked: new Date(),
        },
      });
    }
  } else {
    const failures = health ? health.consecutiveFailures + 1 : 1;
    if (health) {
      await prisma.feedHealth.update({
        where: { sourceId },
        data: {
          consecutiveFailures: failures,
          lastError: error ?? null,
          lastChecked: new Date(),
        },
      });
    } else {
      await prisma.feedHealth.create({
        data: {
          sourceId,
          consecutiveFailures: failures,
          lastError: error ?? null,
          lastChecked: new Date(),
        },
      });
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

export async function runIngestion(options: { scheduled?: boolean; userId?: string } = {}): Promise<void> {
  if (!options.userId) {
    await runIngestionWork(options);
    return;
  }
  const started = Date.now();
  const scheduled = options.scheduled ?? process.env.INGESTION_SCHEDULED === "true";
  const route = scheduled ? "/api/cron/ingest" : "/api/ingestion/refresh";
  try {
    const result = await runIngestionWork(options);
    await writeRequestHistory({ userId: options.userId, method: "JOB", route,
      outcome: result?.outcome ?? "success", durationMs: Date.now() - started, message: result?.message });
  } catch (error) {
    await writeRequestHistory({ userId: options.userId, method: "JOB", route,
      outcome: "failed", durationMs: Date.now() - started,
      message: error instanceof Error ? error.message : "Ingestion failed" });
    throw error;
  }
}

async function runIngestionWork(options: { scheduled?: boolean; userId?: string }): Promise<{ outcome: RequestOutcome; message?: string } | undefined> {
  const scheduled = options.scheduled ?? process.env.INGESTION_SCHEDULED === "true";
  if (!options.userId) {
    const users = await prisma.user.findMany({ select: { id: true } });
    for (const user of users) await runIngestion({ scheduled, userId: user.id });
    return;
  }
  const userId = options.userId;
  const startedAt = Date.now();
  await ensureDefaultCategories(userId);
  await ensureSourcePreference(userId);

  const preferences = await prisma.userPreference.findUnique({ where: { userId },
    select: { maxArticlesPerSource: true, ingestionIntervalHours: true, githubEnrichmentEnabled: true },
  });
  if (scheduled) {
    const latestRun = await prisma.ingestionRun.findFirst({
      where: { scheduled: true, completedAt: { not: null }, userId },
      orderBy: { completedAt: "desc" },
      select: { completedAt: true },
    });
    const intervalHours = preferences?.ingestionIntervalHours ?? 12;
    if (!isScheduledIngestionDue(latestRun?.completedAt ?? null, intervalHours)) {
      console.log(`[ingest] scheduled run skipped; the ${intervalHours}-hour interval has not elapsed`);
      return { outcome: "skipped", message: "Scheduled interval has not elapsed." };
    }
    await ensureGitHubBlogSource(userId);
  }
  await ensureAustralianNewsSources(userId);
  const savedArticleLimit = preferences?.maxArticlesPerSource;
  const totalArticleBudget =
    typeof savedArticleLimit === "number" && savedArticleLimit > 0
      ? savedArticleLimit
      : MAX_ARTICLES_PER_RUN;

  const staleRunCount = await markStaleIngestionRuns(new Date(), userId);
  if (staleRunCount > 0) {
    console.warn(`[ingest] marked stale runs failed: ${staleRunCount}`);
  }

  const run = await prisma.ingestionRun.create({
    data: {
      status: "running",
      scheduled,
      userId,
      sourcesProcessed: 0,
    },
  });

  const sources = await prisma.source.findMany({
    where: { userId, isActive: true },
    include: { category: { select: { name: true } } },
    orderBy: [{ category: { name: "asc" } }, { title: "asc" }],
  });
  const sourceAllocations = allocateSourceArticleLimits(sources, totalArticleBudget);

  if (sources.length === 0) {
    await prisma.ingestionRun.update({
      where: { id: run.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        sourcesProcessed: 0,
      },
    });
    console.log("No sources configured. Ingestion run completed.");
    return { outcome: "success" };
  }

  const eligibleSources = sources.filter((source) => (sourceAllocations.get(source.id) ?? 0) > 0);
  const fetchedSources = await mapWithConcurrency(eligibleSources, FEED_FETCH_CONCURRENCY, async (source) => {
    const started = Date.now();
    try {
      const fetched = await fetchSourceCandidates(
        { ...source, category: source.category.name },
        sourceAllocations.get(source.id) ?? 0,
        { enableGitHubEnrichment: preferences?.githubEnrichmentEnabled ?? true }
      );
      await writeRequestHistory({ userId, method: "FEED", route: scheduled ? "/api/cron/ingest" : "/api/ingestion/refresh",
        outcome: fetched.error ? "failed" : "success", durationMs: Date.now() - started,
        message: source.title + (fetched.error ? ": " + fetched.error : "") });
      return { source, fetched };
    } catch (error) {
      await writeRequestHistory({ userId, method: "FEED", route: scheduled ? "/api/cron/ingest" : "/api/ingestion/refresh",
        outcome: "failed", durationMs: Date.now() - started,
        message: source.title + ": " + (error instanceof Error ? error.message : "Feed failed") });
      throw error;
    }
  });
  const hadError = fetchedSources.some(({ fetched }) => Boolean(fetched.error));
  const totalFetched = fetchedSources.reduce((sum, item) => sum + item.fetched.fetched, 0);
  let duplicateCount = fetchedSources.reduce((sum, item) => sum + item.fetched.skipped, 0);
  const uniqueCandidates = new Map<string, ArticleCandidate>();
  for (const { fetched } of fetchedSources) {
    for (const candidate of fetched.candidates) {
      const key = JSON.stringify([candidate.sourceId, candidate.canonicalUrl]);
      if (uniqueCandidates.has(key)) duplicateCount++;
      else uniqueCandidates.set(key, candidate);
    }
  }
  const candidates = [...uniqueCandidates.values()];
  const existing = candidates.length ? await prisma.article.findMany({
    where: { canonicalUrl: { in: candidates.map((candidate) => candidate.canonicalUrl) }, source: { userId } },
    select: { canonicalUrl: true, sourceId: true },
  }) : [];
  const existingKeys = new Set(existing.map((article) => JSON.stringify([article.sourceId, article.canonicalUrl])));
  const isExisting = (candidate: ArticleCandidate) => existingKeys.has(JSON.stringify([candidate.sourceId, candidate.canonicalUrl]));
  const newCandidates = candidates.filter((candidate) => !isExisting(candidate));
  duplicateCount += candidates.length - newCandidates.length;

  // Refresh available feed content and optional GitHub metadata for known
  // articles without replacing user notes, bookmarks, or saved AI summaries.
  const existingCandidates = candidates.filter(isExisting);
  await mapWithConcurrency(existingCandidates, 4, async (candidate) => {
    const data: {
      excerpt?: string;
      summary?: string;
      imageUrl?: string;
      publishedAt?: Date;
      githubStars?: number | null;
      githubForks?: number | null;
      githubTopics?: string[];
      githubUpdatedAt?: Date;
    } = {};
    if (candidate.excerpt) data.excerpt = candidate.excerpt;
    if (candidate.summary) data.summary = candidate.summary;
    if (candidate.imageUrl) data.imageUrl = candidate.imageUrl;
    if (candidate.publishedAt) data.publishedAt = new Date(candidate.publishedAt);
    if (candidate.githubStars !== null || candidate.githubForks !== null || candidate.githubTopics.length > 0) {
      data.githubStars = candidate.githubStars;
      data.githubForks = candidate.githubForks;
      data.githubTopics = candidate.githubTopics;
      if (candidate.githubUpdatedAt) data.githubUpdatedAt = candidate.githubUpdatedAt;
    }
    if (Object.keys(data).length === 0) return;

    await prisma.article.updateMany({
      where: { canonicalUrl: candidate.canonicalUrl, sourceId: candidate.sourceId, source: { userId } },
      data,
    });
  });

  if (newCandidates.length) {
    await prisma.article.createMany({
      data: newCandidates.map((candidate) => ({
        title: candidate.originalTitle,
        url: candidate.canonicalUrl,
        canonicalUrl: candidate.canonicalUrl,
        excerpt: candidate.excerpt,
        summary: candidate.summary,
        imageUrl: candidate.imageUrl,
        publishedAt: candidate.publishedAt ? new Date(candidate.publishedAt) : null,
        sourceId: candidate.sourceId,
        processingStatus: "pending",
        aiSummary: null,
        githubStars: candidate.githubStars,
        githubForks: candidate.githubForks,
        githubTopics: candidate.githubTopics,
        githubUpdatedAt: candidate.githubUpdatedAt,
      })),
      skipDuplicates: true,
    });
  }
  const totalNew = newCandidates.length;
  const status: "completed" | "failed" | "partial" =
    hadError && totalNew === 0 ? "failed" : hadError ? "partial" : "completed";
  const sourceFailures = fetchedSources.filter(({ fetched }) => fetched.error).length;

  await prisma.ingestionRun.update({
    where: { id: run.id },
    data: {
      status,
      completedAt: new Date(),
      articleCount: totalFetched,
      newCount: totalNew,
      errorCount: sourceFailures,
      errorMessage: hadError
        ? fetchedSources.flatMap(({ source, fetched }) => fetched.error ? [source.title + ": " + fetched.error] : []).join("; ")
        : null,
      sourcesProcessed: sources.length,
    },
  });

  console.log(
    `[ingest] Run ${run.id} ${status}: sources=${sources.length} fetched=${totalFetched} new=${totalNew} duplicates=${duplicateCount} durationMs=${Date.now() - startedAt}`
  );
  return {
    outcome: status === "completed" ? "success" : status === "partial" ? "partial" : "failed",
    message: hadError ? fetchedSources.flatMap(({ source, fetched }) => fetched.error ? [source.title + ": " + fetched.error] : []).join("; ") : undefined,
  };
}

