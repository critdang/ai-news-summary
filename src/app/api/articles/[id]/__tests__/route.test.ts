import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { GET } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    article: { findUnique: jest.fn() },
  },
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));

const mockFindUnique = prisma.article.findUnique as jest.Mock;

it("returns the complete reader article shape for restoring a selected story", async () => {
  mockFindUnique.mockResolvedValue({
    id: "article-1",
    title: "A story",
    url: "https://blog.github.com/ai-and-ml/generative-ai/story/",
    canonicalUrl: "https://blog.github.com/ai-and-ml/generative-ai/story/",
    excerpt: "An excerpt",
    summary: "A publisher summary",
    imageUrl: "https://blog.github.com/story.jpg",
    aiSummary: "A quick explanation",
    aiDetailedStory: "A detailed story",
    aiDetailedStoryImages: [],
    relevanceScore: 8,
    relevanceExplanation: "Relevant",
    processingStatus: "completed",
    publishedAt: null,
    githubUpdatedAt: null,
    firstSeenAt: new Date("2026-12-17T00:00:00Z"),
    source: {
      id: "source-1",
      title: "GitHub Blog",
      url: "https://blog.github.com/feed/",
      category: { name: "Technology", color: "#123456" },
    },
    tags: [],
    bookmarked: false,
    bookmarkNote: null,
    githubStars: null,
    githubForks: null,
    githubTopics: [],
    createdAt: new Date("2026-12-17T00:00:00Z"),
    updatedAt: new Date("2026-12-17T00:00:00Z"),
  });

  const response = await GET(
    new NextRequest("http://localhost/api/articles/article-1"),
    { params: Promise.resolve({ id: "article-1" }) },
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toMatchObject({
    id: "article-1",
    imageUrl: "https://blog.github.com/story.jpg",
    source: {
      id: "source-1",
      category: "Technology",
      categoryColor: "#123456",
    },
    githubBlogTopics: ["AI & ML", "Generative AI"],
  });
});
