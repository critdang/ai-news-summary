import { prisma } from "@/lib/prisma";
import { scrapeFullText } from "@/lib/rss/scraper";
import { GET } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    article: { findFirst: jest.fn() },
  },
}));

jest.mock("@/lib/rss/scraper", () => ({
  scrapeFullText: jest.fn(),
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));

const mockPrisma = prisma as unknown as {
  article: { findFirst: jest.Mock };
};
const mockScrapeFullText = scrapeFullText as jest.Mock;

describe("GET /api/articles/[id]/content", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns a fuller bounded README overview for a GitHub repository article", async () => {
    mockPrisma.article.findFirst.mockResolvedValue({
      url: "https://github.com/owner/project",
    });
    mockScrapeFullText.mockResolvedValue([
      '<div class="markdown-body">',
      "<h1>Project Name</h1>",
      "<p>A comprehensive workspace for managing and understanding research projects.</p>",
      "<p>Teams use it to organize research and share findings.</p>",
      "<p>It runs in your own cloud with your own model keys.</p>",
      "<h2>Installation</h2>",
      "<p>Setup instructions stay on GitHub.</p>",
      "</div>",
    ].join(""));

    const response = await GET(
      new Request("http://localhost/api/articles/article-1/content"),
      { params: Promise.resolve({ id: "article-1" }) },
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.overview).toEqual({
      whatItIs: "A comprehensive workspace for managing and understanding research projects.",
      whatItDoes: "Teams use it to organize research and share findings.",
      howItWorks: "It runs in your own cloud with your own model keys.",
    });
    expect(mockPrisma.article.findFirst).toHaveBeenCalledWith({
      where: { id: "article-1", source: { userId: "user-1" } },
      select: { url: true },
    });
  });

  it("leaves non-GitHub articles without a repository overview", async () => {
    mockPrisma.article.findFirst.mockResolvedValue({ url: "https://example.com/article" });
    mockScrapeFullText.mockResolvedValue("<p>Readable publisher article content.</p>");

    const response = await GET(
      new Request("http://localhost/api/articles/article-1/content"),
      { params: Promise.resolve({ id: "article-1" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { overview: null, content: "<p>Readable publisher article content.</p>" },
    });
  });
});
