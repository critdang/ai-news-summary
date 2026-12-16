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
