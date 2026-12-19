import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { summarizeBatch } from "@/lib/aiProvider";
import { parseFeed } from "@/lib/rss/parser";
import { extractGitHubRepository, fetchGitHubRepositoryMetadata } from "@/lib/githubRssEnrichment";
import { POST } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    userPreference: { findUnique: jest.fn() },
    source: { findMany: jest.fn(), update: jest.fn() },
    feedHealth: { upsert: jest.fn() },
    article: { createMany: jest.fn(), findMany: jest.fn() },
  },
}));

jest.mock("@/lib/aiProvider", () => ({
  summarizeArticle: jest.fn(),
  summarizeBatch: jest.fn(),
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));

jest.mock("@/lib/providerCredentials", () => ({
  getUserProviderKeys: jest.fn().mockResolvedValue({ gemini: undefined, groq: undefined }),
}));

jest.mock("@/lib/preferences", () => ({
  resolveAIModel: jest.fn((_provider: string, model?: string) => model || "mock"),
}));

jest.mock("@/lib/rss/parser", () => ({
  parseFeed: jest.fn(),
}));

jest.mock("@/lib/githubRssEnrichment", () => ({
  extractGitHubRepository: jest.fn(),
  fetchGitHubRepositoryMetadata: jest.fn(),
}));

const mockPrisma = prisma as unknown as {
  userPreference: { findUnique: jest.Mock };
  source: { findMany: jest.Mock; update: jest.Mock };
  feedHealth: { upsert: jest.Mock };
  article: { createMany: jest.Mock; findMany: jest.Mock };
};
const mockSummarizeBatch = summarizeBatch as jest.Mock;
const mockParseFeed = parseFeed as jest.Mock;
const mockExtractGitHubRepository = extractGitHubRepository as jest.Mock;
const mockFetchGitHubRepositoryMetadata = fetchGitHubRepositoryMetadata as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  const updatedAt = new Date(Date.now() - 60 * 60 * 1000);
  const rssItems = Array.from({ length: 61 }, (_, index) => ({
    title: `Article ${index}`,
    url: index === 0 ? "https://github.com/owner/repo" : `https://example.com/article-${index}`,
    content: `Excerpt ${index}`,
    summary: null,
    publishedAt: index < 2 ? null : updatedAt,
  }));
  const articles = rssItems.map((item, index) => ({
    id: `article-${index}`,
    title: item.title,
    url: item.url,
    canonicalUrl: item.url,
    excerpt: item.content,
    summary: null,
    aiSummary: null,
    publishedAt: item.publishedAt,
    githubUpdatedAt: index === 0 ? updatedAt : null,
    firstSeenAt: updatedAt,
    relevanceScore: null,
    tags: [],
    source: { title: "Example feed", category: { name: "AI" } },
  }));

  mockPrisma.userPreference.findUnique.mockResolvedValue({
    language: "en",
    aiProvider: "mock",
    aiModel: "mock",
    maxArticlesPerSource: 50,
    githubEnrichmentEnabled: true,
  });
  mockPrisma.source.findMany.mockResolvedValue([{
    id: "source-1",
    title: "Example feed",
    url: "https://example.com/feed.xml",
    category: { name: "AI" },
  }]);
  mockPrisma.source.update.mockResolvedValue({});
  mockPrisma.feedHealth.upsert.mockResolvedValue({});
  mockPrisma.article.createMany.mockResolvedValue({ count: rssItems.length });
  mockPrisma.article.findMany.mockResolvedValue(articles);
  mockParseFeed.mockResolvedValue({ title: "Example feed", items: rssItems });
  mockExtractGitHubRepository.mockImplementation((url: string) => url.includes("github.com/owner/repo") ? "owner/repo" : null);
  mockFetchGitHubRepositoryMetadata.mockResolvedValue({
    fullName: "owner/repo",
    stars: 1,
    forks: 0,
    topics: [],
    updatedAt,
  });
  mockSummarizeBatch.mockImplementation(async (batch: Array<{ canonicalUrl: string }>) => ({
    results: batch.map((article) => ({
      canonicalUrl: article.canonicalUrl,
      summary: "Generated summary",
      relevanceScore: 5,
      relevanceExplanation: "Relevant",
      tags: [],
    })),
    provider: "mock",
    model: "mock",
    usage: {},
  }));
});

describe("POST /api/briefing", () => {
  it("can generate from saved articles without refreshing feeds", async () => {
    const response = await POST(new NextRequest("http://localhost/api/briefing", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ hours: 24, refreshFeeds: false }),
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.refresh).toBeNull();
    expect(body.summarized).toBe(61);
    expect(mockParseFeed).not.toHaveBeenCalled();
    expect(mockPrisma.article.findMany.mock.calls[0][0].where.source.isActive).toBe(true);
  });
  it("reports the number of articles omitted when a batch fails", async () => {
    mockSummarizeBatch.mockResolvedValueOnce(null);
    const response = await POST(new NextRequest("http://localhost/api/briefing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hours: 24 }),
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.scanned).toBe(61);
    expect(body.summarized).toBe(56);
    expect(body.omitted).toBe(5);
    expect(body.truncated).toBe(true);
  });

  it("includes every matching feed article and summarizes batches beyond the old limit", async () => {
    const request = new NextRequest("http://localhost/api/briefing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hours: 24, categories: ["AI"] }),
    });

    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.scanned).toBe(61);
    expect(body.summarized).toBe(61);
    expect(body.data).toHaveLength(61);
    expect(body.truncated).toBe(false);
    expect(mockPrisma.article.createMany.mock.calls[0][0].data).toHaveLength(61);
    expect(mockSummarizeBatch).toHaveBeenCalledTimes(13);
    expect(body.data[0].dateLabel).toBe("Updated");
    expect(body.data[1].dateLabel).toBe("Received");

    const articleQuery = mockPrisma.article.findMany.mock.calls[0][0];
    expect(articleQuery.take).toBeUndefined();
    expect(articleQuery.where.source).toEqual({
      userId: "user-1",
      isActive: true,
      category: { name: { in: ["AI"] } },
    });
    expect(articleQuery.where.OR).toHaveLength(3);
  });
});
