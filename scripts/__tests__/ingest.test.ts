/**
 * scripts/__tests__/ingest.test.ts
 *
 * Integration-style tests for the ingestion worker: dedup by canonical URL,
 * idempotency (reruns don't create duplicates), partial source failure, and
 * feed health tracking. Prisma and the RSS parser are mocked so no real
 * database or network is touched.
 */

import { prisma } from "@/lib/prisma";
import {
  ensureAustralianNewsSources,
  ensureDefaultCategories,
  ensureGitHubBlogSource,
  markStaleIngestionRuns,
  fetchSourceCandidates,
  runIngestion,
} from "../ingest";
import { GITHUB_BLOG_FEED } from "@/lib/githubBlogFeeds";

// Mock Prisma so no real database is touched.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    apiRequestHistory: { create: jest.fn().mockResolvedValue({}) },
    source: { create: jest.fn(), update: jest.fn(), findMany: jest.fn(), upsert: jest.fn() },
    article: { findMany: jest.fn(), create: jest.fn(), createMany: jest.fn(), updateMany: jest.fn() },
    category: { findUnique: jest.fn(), create: jest.fn(), upsert: jest.fn() },
    feedHealth: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      upsert: jest.fn(),
    },
    userPreference: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
    ingestionRun: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $disconnect: jest.fn(),
  },
}));

jest.mock("@/lib/githubRssEnrichment", () => ({
  extractGitHubRepository: jest.fn(),
  fetchGitHubRepositoryMetadata: jest.fn(),
}));

// Mock the RSS parser to avoid real DNS/HTTP calls.
const mockParsedFeed = {
  title: "Example Feed",
  items: [
    {
      title: "Example Article",
      url: "https://example.com/article",
      summary: "An example excerpt.",
      content: null,
      author: null,
      imageUrl: null,
      publishedAt: new Date("2026-01-01T00:00:00Z"),
      guid: "guid-1",
      enclosureUrl: null,
      enclosureType: null,
      enclosureDuration: null,
    },
  ],
};
jest.mock("@/lib/rss/parser", () => ({
  parseFeed: jest.fn(async () => mockParsedFeed),
}));

import { parseFeed } from "@/lib/rss/parser";
import { canonicalizeUrl } from "@/lib/urlUtils";
import { extractGitHubRepository, fetchGitHubRepositoryMetadata } from "@/lib/githubRssEnrichment";
import { AUSTRALIAN_NEWS_CATEGORY, AUSTRALIAN_NEWS_FEEDS } from "@/lib/australianNewsFeeds";

const mockPrisma = prisma as unknown as {
  apiRequestHistory: { create: jest.Mock };
  source: { create: jest.Mock; update: jest.Mock; findMany: jest.Mock; upsert: jest.Mock };
  article: { findMany: jest.Mock; create: jest.Mock; createMany: jest.Mock; updateMany: jest.Mock };
  category: { findUnique: jest.Mock; create: jest.Mock; upsert: jest.Mock };
  feedHealth: {
    findUnique: jest.Mock;
    update: jest.Mock;
    create: jest.Mock;
    upsert: jest.Mock;
  };
  userPreference: { findFirst: jest.Mock; findUnique: jest.Mock; create: jest.Mock };
  ingestionRun: { create: jest.Mock; findFirst: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
  $disconnect: jest.Mock;
};

const mockParseFeed = parseFeed as jest.Mock;
const mockExtractGitHubRepository = extractGitHubRepository as jest.Mock;
const mockFetchGitHubRepositoryMetadata = fetchGitHubRepositoryMetadata as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockParseFeed.mockResolvedValue(mockParsedFeed);
  mockExtractGitHubRepository.mockReturnValue(null);
  mockFetchGitHubRepositoryMetadata.mockResolvedValue(null);

  // Default: no existing articles (all new).
  mockPrisma.article.findMany.mockResolvedValue([]);
  mockPrisma.article.create.mockResolvedValue({ id: "art_1" });
  mockPrisma.article.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.source.create.mockImplementation(async ({ data }: { data: { url: string; categoryId: string } }) => ({
    id: `source-${data.url}`,
    ...data,
  }));
  mockPrisma.source.update.mockImplementation(async ({ where, data }: { where: { id: string }; data: { categoryId: string } }) => ({
    id: where.id,
    ...data,
  }));
  mockPrisma.source.findMany.mockResolvedValue([]);
  mockPrisma.source.upsert.mockResolvedValue({ id: "src_github_blog" });
  mockPrisma.category.findUnique.mockResolvedValue(null);
  mockPrisma.category.create.mockResolvedValue({ id: "cat_1" });
  mockPrisma.category.upsert.mockResolvedValue({ id: "cat_1" });
  mockPrisma.feedHealth.findUnique.mockResolvedValue(null);
  mockPrisma.feedHealth.upsert.mockResolvedValue({});
  mockPrisma.userPreference.findUnique.mockResolvedValue({
    maxArticlesPerSource: 20,
    ingestionIntervalHours: 12,
    githubEnrichmentEnabled: false,
  });
  mockPrisma.ingestionRun.findFirst.mockResolvedValue(null);
  mockPrisma.ingestionRun.create.mockResolvedValue({ id: "run_1" });
  mockPrisma.ingestionRun.update.mockResolvedValue({});
  mockPrisma.ingestionRun.updateMany.mockResolvedValue({ count: 0 });
});

describe("markStaleIngestionRuns", () => {
  it("closes runs older than the worker timeout", async () => {
    mockPrisma.ingestionRun.updateMany.mockResolvedValue({ count: 1 });
    const now = new Date("2026-10-19T12:00:00.000Z");

    await expect(markStaleIngestionRuns(now)).resolves.toBe(1);

    expect(mockPrisma.ingestionRun.updateMany).toHaveBeenCalledWith({
      where: {
        status: "running",
        startedAt: { lt: new Date("2026-10-19T11:30:00.000Z") },
      },
      data: {
        status: "failed",
        completedAt: now,
        errorMessage: "Marked failed because the run did not finish within 30 minutes.",
      },
    });
  });
});

describe("fetchSourceCandidates — normalization", () => {
  const source = { id: "src_1", url: "https://example.com/feed.xml", title: "Example", category: "AI" };

  it("retries an aborted feed once and records recovery", async () => {
    const aborted = new Error("This operation was aborted");
    aborted.name = "AbortError";
    mockParseFeed.mockRejectedValueOnce(aborted).mockResolvedValueOnce(mockParsedFeed);
    const result = await fetchSourceCandidates(source, 10);
    expect(mockParseFeed).toHaveBeenCalledTimes(2);
    expect(result.error).toBeUndefined();
    expect(result.candidates).toHaveLength(1);
  });

  it("returns normalized candidates without making AI or article writes", async () => {
    const result = await fetchSourceCandidates(source, 10);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].canonicalUrl).toBe(canonicalizeUrl("https://example.com/article"));
    expect(mockPrisma.article.create).not.toHaveBeenCalled();
    expect(result.candidates[0].excerpt).toBe("An example excerpt.");
  });

  it("keeps full RSS content for the reader when it is available", async () => {
    mockParseFeed.mockResolvedValue({
      ...mockParsedFeed,
      items: [{ ...mockParsedFeed.items[0], summary: "Short RSS summary", content: "Full RSS article content." }],
    });
    const result = await fetchSourceCandidates(source, 10);
    expect(result.candidates[0].excerpt).toBe("Full RSS article content.");
    expect(result.candidates[0].summary).toBe("Short RSS summary");
  });

  it("preserves the publisher image URL for article cards", async () => {
    mockParseFeed.mockResolvedValue({
      ...mockParsedFeed,
      items: [{ ...mockParsedFeed.items[0], imageUrl: "https://images.example.com/cover.jpg" }],
    });

    const result = await fetchSourceCandidates(source, 10);

    expect(result.candidates[0].imageUrl).toBe("https://images.example.com/cover.jpg");
  });

  it("honors the source allocation when slicing parsed feed items", async () => {
    mockParseFeed.mockResolvedValue({
      ...mockParsedFeed,
      items: [mockParsedFeed.items[0], { ...mockParsedFeed.items[0], title: "Second", url: "https://example.com/second" }],
    });
    const result = await fetchSourceCandidates(source, 1);
    expect(result.candidates).toHaveLength(1);
  });

  it("records feed health failure without aborting on a fetch error", async () => {
    mockParseFeed.mockRejectedValue(new Error("DNS resolution failed"));
    const result = await fetchSourceCandidates({ ...source, id: "src_bad" }, 10);
    expect(result.error).toBe("DNS resolution failed");
    expect(mockPrisma.feedHealth.create).toHaveBeenCalled();
    expect(mockPrisma.source.update).toHaveBeenCalled();
  });

  it("records recovery when a previously failing source succeeds", async () => {
    mockPrisma.feedHealth.findUnique.mockResolvedValue({ sourceId: "src_1", consecutiveFailures: 3 });
    await fetchSourceCandidates(source, 10);
    expect(mockPrisma.feedHealth.update).toHaveBeenCalled();
  });

  it("includes GitHub's last-updated date when the RSS item has no publication date", async () => {
    const updatedAt = new Date("2026-12-15T10:20:30Z");
    mockParseFeed.mockResolvedValue({
      ...mockParsedFeed,
      items: [{
        ...mockParsedFeed.items[0],
        title: "owner/repo",
        url: "https://github.com/owner/repo",
        publishedAt: null,
      }],
    });
    mockExtractGitHubRepository.mockReturnValue("owner/repo");
    mockFetchGitHubRepositoryMetadata.mockResolvedValue({
      fullName: "owner/repo",
      description: "A concise repository overview.",
      stars: 12,
      forks: 3,
      topics: ["news"],
      updatedAt,
    });

    const result = await fetchSourceCandidates(source, 10, { enableGitHubEnrichment: true });

    expect(result.candidates[0].publishedAt).toBeNull();
    expect(result.candidates[0].summary).toBe("A concise repository overview.");
    expect(result.candidates[0].githubUpdatedAt).toEqual(updatedAt);
  });
});

describe("default categories", () => {
  it("upserts the six supported categories idempotently", async () => {
    await ensureDefaultCategories("test-user");

    expect(mockPrisma.category.upsert).toHaveBeenCalledTimes(6);
    expect(mockPrisma.category.upsert).toHaveBeenCalledWith({
      where: { userId_slug: { userId: "test-user", slug: "3d-modeling-cad" } },
      update: {},
      create: { name: "3D Modeling/CAD", slug: "3d-modeling-cad", sortOrder: 4, userId: "test-user" },
    });
  });
});

describe("Australian News sources", () => {
  it("adds the four feeds under one per-user category and creates feed-health rows", async () => {
    mockPrisma.category.upsert.mockResolvedValue({ id: "australian-news-category" });

    await ensureAustralianNewsSources("test-user");

    expect(mockPrisma.category.upsert).toHaveBeenCalledWith({
      where: { userId_slug: { userId: "test-user", slug: "australian-news" } },
      update: {},
      create: {
        name: AUSTRALIAN_NEWS_CATEGORY,
        slug: "australian-news",
        sortOrder: 7,
        userId: "test-user",
      },
    });
    expect(mockPrisma.source.create).toHaveBeenCalledTimes(4);
    for (const feed of AUSTRALIAN_NEWS_FEEDS) {
      expect(mockPrisma.source.create).toHaveBeenCalledWith({
        data: {
          title: feed.title,
          url: feed.url,
          categoryId: "australian-news-category",
          userId: "test-user",
        },
      });
    }
    expect(mockPrisma.feedHealth.upsert).toHaveBeenCalledTimes(4);
  });

  it("reuses equivalent URLs and moves existing sources into the Australian News category", async () => {
    mockPrisma.category.upsert.mockResolvedValue({ id: "australian-news-category" });
    mockPrisma.source.findMany.mockResolvedValue([
      {
        id: "existing-sbs",
        url: "https://www.sbs.com.au/news/feed?utm_source=fastnews",
        categoryId: "old-category",
      },
      ...AUSTRALIAN_NEWS_FEEDS.slice(1).map((feed, index) => ({
        id: `existing-${index}`,
        url: feed.url,
        categoryId: "australian-news-category",
      })),
    ]);

    await ensureAustralianNewsSources("test-user");

    expect(mockPrisma.source.create).not.toHaveBeenCalled();
    expect(mockPrisma.source.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.source.update).toHaveBeenCalledWith({
      where: { id: "existing-sbs" },
      data: { categoryId: "australian-news-category" },
    });
    expect(mockPrisma.feedHealth.upsert).toHaveBeenCalledTimes(4);
  });
});

describe("scheduled GitHub Blog source", () => {
  it("stores the same URL separately for each publisher feed", async () => {
    mockPrisma.source.findMany.mockResolvedValue([
      { id: "age", title: "The Age", url: "https://age.example/feed", maxArticlesPerRun: null, category: { name: "News" } },
      { id: "smh", title: "SMH", url: "https://smh.example/feed", maxArticlesPerRun: null, category: { name: "News" } },
    ]);
    await runIngestion({ scheduled: false, userId: "test-user" });
    const rows = mockPrisma.article.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(2);
    expect(rows.map((row: { sourceId: string }) => row.sourceId).sort()).toEqual(["age", "smh"]);
    expect(rows[0].canonicalUrl).toBe(rows[1].canonicalUrl);
  });

  it("includes the failing source name in run history", async () => {
    mockPrisma.source.findMany.mockResolvedValue([{
      id: "src_example", title: "Example Feed", url: "https://example.com/feed.xml",
      maxArticlesPerRun: null, category: { name: "AI" },
    }]);
    mockParseFeed.mockRejectedValue(new Error("Feed unavailable"));
    await runIngestion({ scheduled: false, userId: "test-user" });
    expect(mockPrisma.ingestionRun.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "failed", errorMessage: "Example Feed: Feed unavailable" }),
    }));
    expect(mockPrisma.apiRequestHistory.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      method: "FEED", outcome: "failed", message: "Example Feed: Feed unavailable",
    }) });
    expect(mockPrisma.apiRequestHistory.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      method: "JOB", outcome: "failed", route: "/api/ingestion/refresh",
    }) });
  });

  it("only sends active user sources to the ingestion worker", async () => {
    await runIngestion({ userId: "test-user" });

    expect(mockPrisma.source.findMany).toHaveBeenLastCalledWith({
      where: { userId: "test-user", isActive: true },
      include: { category: { select: { name: true } } },
      orderBy: [{ category: { name: "asc" } }, { title: "asc" }],
    });
    expect(mockParseFeed).not.toHaveBeenCalled();
  });

  it("adds and fetches one canonical source during scheduled ingestion", async () => {
    mockPrisma.source.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        id: "src_github_blog",
        title: GITHUB_BLOG_FEED.title,
        url: GITHUB_BLOG_FEED.url,
        maxArticlesPerRun: null,
        category: { name: GITHUB_BLOG_FEED.category },
      }]);

    await runIngestion({ scheduled: true, userId: "test-user" });

    expect(mockPrisma.source.upsert).toHaveBeenCalledWith({
      where: { userId_url: { userId: "test-user", url: GITHUB_BLOG_FEED.url } },
      update: {},
      create: {
        title: GITHUB_BLOG_FEED.title,
        url: GITHUB_BLOG_FEED.url,
        categoryId: "cat_1",
        userId: "test-user",
      },
    });
    expect(mockParseFeed).toHaveBeenCalledWith(GITHUB_BLOG_FEED.url);
    expect(mockPrisma.article.createMany).toHaveBeenCalled();
  });

  it("reuses an existing GitHub Blog feed alias instead of adding another source", async () => {
    mockPrisma.source.findMany.mockResolvedValue([
      { id: "existing-blog-source", url: "https://github.blog/open-source/feed/" },
    ]);

    await ensureGitHubBlogSource("test-user");

    expect(mockPrisma.source.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.feedHealth.upsert).toHaveBeenCalledWith({
      where: { sourceId: "existing-blog-source" },
      update: {},
      create: { sourceId: "existing-blog-source", consecutiveFailures: 0 },
    });
  });

  describe("refreshing existing article content", () => {
    it("updates newly available RSS text and images without touching user-generated fields", async () => {
      const url = "https://github.com/heygen-com/hyperframes";
      const publishedAt = new Date("2026-12-17T07:00:00Z");
      const excerpt = '<p>Open-source AI video editor for agents.</p><img src="https://raw.githubusercontent.com/heygen-com/hyperframes/main/logo.png" alt="HyperFrames">';
      mockPrisma.source.findMany.mockResolvedValue([{
        id: "src_trending",
        title: "GitHub Monthly Trending Repositories",
        url: "https://example.com/trending.xml",
        maxArticlesPerRun: null,
        category: { name: "GitHub" },
      }]);
      mockParseFeed.mockResolvedValue({
        ...mockParsedFeed,
        items: [{
          ...mockParsedFeed.items[0],
          title: "heygen-com/hyperframes",
          url,
          content: excerpt,
          summary: "Open-source AI video editor for agents.",
          imageUrl: "https://raw.githubusercontent.com/heygen-com/hyperframes/main/logo.png",
          publishedAt,
        }],
      });
      mockPrisma.article.findMany.mockResolvedValue([{ canonicalUrl: canonicalizeUrl(url), sourceId: "src_trending" }]);

      await runIngestion({ scheduled: false, userId: "test-user" });

      expect(mockPrisma.article.updateMany).toHaveBeenCalledWith({
        where: { canonicalUrl: canonicalizeUrl(url), sourceId: "src_trending", source: { userId: "test-user" } },
        data: {
          excerpt,
          summary: "Open-source AI video editor for agents.",
          imageUrl: "https://raw.githubusercontent.com/heygen-com/hyperframes/main/logo.png",
          publishedAt,
        },
      });
      expect(mockPrisma.article.createMany).not.toHaveBeenCalled();
    });
  });
});
