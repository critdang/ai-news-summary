import { prisma } from "@/lib/prisma";
import { summarizeArticle } from "@/lib/aiProvider";
import { getUserProviderKeys } from "@/lib/providerCredentials";
import { POST } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    article: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      findFirst: jest.fn(),
    },
    userPreference: { findUnique: jest.fn() },
  },
}));

jest.mock("@/lib/aiProvider", () => ({
  summarizeArticle: jest.fn(),
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));

jest.mock("@/lib/providerCredentials", () => ({
  getUserProviderKeys: jest.fn().mockResolvedValue({ gemini: "key", groq: undefined }),
}));

jest.mock("@/lib/rss/imageUrl", () => ({
  normalizeRssImageUrl: jest.fn((url: string) => url.startsWith("https://cdn.example/") ? url : null),
}));

jest.mock("@/lib/preferences", () => ({
  resolveAIModel: jest.fn((_provider: string, model?: string) => model || "test-model"),
}));

const mockPrisma = prisma as unknown as {
  article: { findUnique: jest.Mock; updateMany: jest.Mock; findFirst: jest.Mock };
  userPreference: { findUnique: jest.Mock };
};
const mockSummarizeArticle = summarizeArticle as jest.Mock;
const mockGetUserProviderKeys = getUserProviderKeys as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.article.findUnique.mockResolvedValue({
    id: "article-1",
    title: "A test article",
    excerpt: "An excerpt",
    summary: null,
    aiSummary: null,
  });
  mockPrisma.article.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.userPreference.findUnique.mockResolvedValue(null);
  mockGetUserProviderKeys.mockResolvedValue({ gemini: "key", groq: undefined });
});

describe("POST /api/articles/[id]/summarize", () => {
  it("uses supplied full article text for an on-demand summary", async () => {
    mockSummarizeArticle.mockResolvedValue({
      result: {
        summary: "A detailed explanation of the story.",
        relevanceScore: 2,
        relevanceExplanation: "It is not related to the reader's technical interests.",
        tags: ["local news"],
      },
      provider: "groq",
      model: "test-model",
    });

    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ articleText: "The complete readable publisher story." }),
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(200);
    expect(mockSummarizeArticle).toHaveBeenCalledWith(
      "A test article",
      "The complete readable publisher story.",
      "vi",
      expect.objectContaining({ provider: "groq", model: "test-model" }),
    );
    expect(mockPrisma.article.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "article-1", aiSummary: null, source: { userId: "user-1" } },
      data: expect.objectContaining({ aiSummary: "A detailed explanation of the story." }),
    }));
  });

  it("rejects oversized summary text before calling an AI provider", async () => {
    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ articleText: "x".repeat(12_001) }),
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(400);
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
  });

  it("generates and saves a detailed story and its validated images separately from the quick explanation", async () => {
    mockPrisma.article.findUnique.mockResolvedValue({
      id: "article-1",
      title: "A test article",
      url: "https://news.example/article",
      excerpt: "An excerpt",
      summary: null,
      aiSummary: "Existing short explanation",
      aiDetailedStory: null,
      aiDetailedStoryImages: null,
    });
    mockSummarizeArticle.mockResolvedValue({
      result: {
        summary: "A longer, multi-paragraph explanation of the story.",
        relevanceScore: 2,
        relevanceExplanation: "It is not related to the reader's technical interests.",
        tags: ["local news"],
      },
      provider: "groq",
      model: "test-model",
    });

    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize?mode=detailed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        articleText: "A ".repeat(6_500),
        images: [{
          url: "https://cdn.example/story.jpg",
          alt: "The story",
          caption: "At the scene",
        }],
      }),
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: {
        story: "A longer, multi-paragraph explanation of the story.",
        images: [{ url: "https://cdn.example/story.jpg", alt: "The story", caption: "At the scene" }],
        provider: "groq",
        cached: false,
      },
    });
    expect(mockSummarizeArticle).toHaveBeenCalledWith(
      "A test article",
      "A ".repeat(6_500).trim(),
      "vi",
      expect.objectContaining({ detailedStory: true }),
    );
    expect(mockPrisma.article.updateMany).toHaveBeenCalledWith({
      where: { id: "article-1", source: { userId: "user-1" }, aiDetailedStory: null },
      data: {
        aiDetailedStory: "A longer, multi-paragraph explanation of the story.",
        aiDetailedStoryImages: [{
          url: "https://cdn.example/story.jpg",
          alt: "The story",
          caption: "At the scene",
        }],
      },
    });
  });

  it("returns a saved detailed story and images without calling AI again", async () => {
    mockPrisma.article.findUnique.mockResolvedValue({
      id: "article-1",
      title: "A test article",
      url: "https://news.example/article",
      excerpt: null,
      summary: null,
      aiSummary: "Saved quick explanation",
      aiDetailedStory: "Saved detailed story",
      aiDetailedStoryImages: [{
        url: "https://cdn.example/story.jpg",
        alt: "The story",
        caption: "At the scene",
      }],
    });

    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize?mode=detailed", {
      method: "POST",
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: {
        story: "Saved detailed story",
        images: [{ url: "https://cdn.example/story.jpg", alt: "The story", caption: "At the scene" }],
        cached: true,
      },
    });
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
    expect(mockPrisma.article.updateMany).not.toHaveBeenCalled();
  });

  it("regenerates a saved detailed story only when explicitly forced", async () => {
    mockPrisma.article.findUnique.mockResolvedValue({
      id: "article-1",
      title: "A test article",
      url: "https://news.example/article",
      excerpt: null,
      summary: null,
      aiSummary: "Saved quick explanation",
      aiDetailedStory: "Saved detailed story",
      aiDetailedStoryImages: [],
    });
    mockSummarizeArticle.mockResolvedValue({
      result: {
        summary: "A replacement detailed story.",
        relevanceScore: 2,
        relevanceExplanation: "It is not related to the reader's technical interests.",
        tags: ["local news"],
      },
      provider: "groq",
      model: "test-model",
    });

    const response = await POST(new Request(
      "http://localhost/api/articles/article-1/summarize?mode=detailed&force=1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleText: "A ".repeat(6_500) }),
      },
    ), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { story: "A replacement detailed story.", cached: false },
    });
    expect(mockPrisma.article.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "article-1", source: { userId: "user-1" } },
      data: expect.objectContaining({ aiDetailedStory: "A replacement detailed story." }),
    }));
  });

  it("rejects untrusted image URLs before generating a detailed story", async () => {
    mockPrisma.article.findUnique.mockResolvedValue({
      id: "article-1",
      title: "A test article",
      url: "https://news.example/article",
      excerpt: null,
      summary: null,
      aiSummary: null,
      aiDetailedStory: null,
      aiDetailedStoryImages: null,
    });

    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize?mode=detailed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        articleText: "A ".repeat(6_500),
        images: [{ url: "http://127.0.0.1/private.png", alt: "Private", caption: "" }],
      }),
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(400);
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
    expect(mockPrisma.article.updateMany).not.toHaveBeenCalled();
  });

  it("rejects detailed source text beyond its request limit", async () => {
    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize?mode=detailed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ articleText: "x".repeat(30_001) }),
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(400);
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
    expect(mockPrisma.article.updateMany).not.toHaveBeenCalled();
  });

  it("does not generate a detailed overview from a short teaser", async () => {
    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize?mode=detailed", {
      method: "POST",
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(422);
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
    expect(mockPrisma.article.updateMany).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON summary requests", async () => {
    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(400);
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
  });

  it("returns an existing summary unless an explicit regeneration is requested", async () => {
    mockPrisma.article.findUnique.mockResolvedValue({
      id: "article-1",
      title: "A test article",
      excerpt: "An excerpt",
      summary: null,
      aiSummary: "Previously saved",
    });

    const cachedResponse = await POST(new Request("http://localhost/api/articles/article-1/summarize", {
      method: "POST",
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(cachedResponse.status).toBe(200);
    await expect(cachedResponse.json()).resolves.toMatchObject({
      data: { summary: "Previously saved", cached: true },
    });
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
  });

  it("replaces a cached summary when explicitly regenerated", async () => {
    mockPrisma.article.findUnique.mockResolvedValue({
      id: "article-1",
      title: "A test article",
      excerpt: "An excerpt",
      summary: null,
      aiSummary: "Previously saved",
    });
    mockSummarizeArticle.mockResolvedValue({
      result: {
        summary: "A better explanation from the fuller story.",
        relevanceScore: 2,
        relevanceExplanation: "It is not related to the reader's technical interests.",
        tags: ["local news"],
      },
      provider: "groq",
      model: "test-model",
    });

    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize?force=1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ articleText: "The complete readable publisher story." }),
    }), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { summary: "A better explanation from the fuller story.", cached: false },
    });
    expect(mockPrisma.article.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "article-1", source: { userId: "user-1" } },
      data: expect.objectContaining({ aiSummary: "A better explanation from the fuller story." }),
    }));
  });

  it("marks the article failed when providers cannot produce a summary", async () => {
    mockSummarizeArticle.mockResolvedValue(null);

    const response = await POST(new Request("http://localhost/api/articles/article-1/summarize"), {
      params: Promise.resolve({ id: "article-1" }),
    });

    expect(response.status).toBe(502);
    expect(mockPrisma.article.updateMany).toHaveBeenCalledWith({
      where: { id: "article-1", aiSummary: null, source: { userId: "user-1" } },
      data: { processingStatus: "failed" },
    });
  });
});
