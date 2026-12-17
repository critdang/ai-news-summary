import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { GET } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    article: { findMany: jest.fn(), count: jest.fn() },
    source: { findFirst: jest.fn() },
  },
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));

const mockPrisma = prisma as unknown as {
  article: { findMany: jest.Mock; count: jest.Mock };
  source: { findFirst: jest.Mock };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.source.findFirst.mockResolvedValue({ url: "https://blog.github.com/feed/" });
  mockPrisma.article.findMany.mockResolvedValue([{
    id: "article-1",
    title: "GitHub Blog story",
    url: "https://blog.github.com/story/",
    canonicalUrl: "https://blog.github.com/story/",
    excerpt: "<p>Publisher excerpt</p>",
    summary: "Publisher summary",
    imageUrl: "https://blog.github.com/media/story.jpg",
    aiSummary: "Saved quick explanation",
    aiDetailedStory: "Saved detailed story",
    aiDetailedStoryImages: [{
      url: "https://blog.github.com/media/story.jpg",
      alt: "The story",
      caption: "At the scene",
    }],
    relevanceScore: null,
    relevanceExplanation: null,
    processingStatus: "pending",
    publishedAt: null,
    githubUpdatedAt: null,
    firstSeenAt: new Date("2026-12-16T00:00:00Z"),
    source: {
      id: "source-1",
      title: "GitHub Blog",
      url: "https://blog.github.com/feed/",
      category: { name: "GitHub Blog", color: null },
    },
    tags: [],
    bookmarked: false,
    bookmarkNote: null,
    githubStars: null,
    githubForks: null,
    githubTopics: [],
    createdAt: new Date("2026-12-16T00:00:00Z"),
    updatedAt: new Date("2026-12-16T00:00:00Z"),
  }]);
  mockPrisma.article.count.mockResolvedValue(1);
});

it("returns saved AI content and publisher image data with each article", async () => {
  const response = await GET(new NextRequest("http://localhost/api/articles"));
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body.data[0].imageUrl).toBe("https://blog.github.com/media/story.jpg");
  expect(body.data[0].aiSummary).toBe("Saved quick explanation");
  expect(body.data[0].aiDetailedStory).toBe("Saved detailed story");
  expect(body.data[0].aiDetailedStoryImages).toEqual([{
    url: "https://blog.github.com/media/story.jpg",
    alt: "The story",
    caption: "At the scene",
  }]);
});

it("filters a GitHub Blog topic by its article path on the selected source", async () => {
  const response = await GET(new NextRequest(
    "http://localhost/api/articles?sourceId=source-1&githubTopic=generative-ai"
  ));

  expect(response.status).toBe(200);
  expect(mockPrisma.article.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({
      source: { userId: "user-1", id: "source-1" },
      url: { contains: "/ai-and-ml/generative-ai/" },
    }),
  }));
});

it("rejects unknown GitHub Blog topic filters", async () => {
  const response = await GET(new NextRequest(
    "http://localhost/api/articles?sourceId=source-1&githubTopic=not-a-topic"
  ));

  expect(response.status).toBe(400);
  expect(mockPrisma.article.findMany).not.toHaveBeenCalled();
});
