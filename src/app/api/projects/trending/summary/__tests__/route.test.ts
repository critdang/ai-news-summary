import { prisma } from "@/lib/prisma";
import { summarizeArticle } from "@/lib/aiProvider";
import { getUserProviderKeys } from "@/lib/providerCredentials";
import { authenticatedUser } from "@/lib/api-auth";
import { POST } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: { userPreference: { findUnique: jest.fn() } },
}));
jest.mock("@/lib/aiProvider", () => ({ summarizeArticle: jest.fn() }));
jest.mock("@/lib/providerCredentials", () => ({
  getUserProviderKeys: jest.fn(),
}));
jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));
jest.mock("@/lib/preferences", () => ({
  resolveAIModel: jest.fn(() => "test-model"),
}));

const mockPrisma = prisma as unknown as {
  userPreference: { findUnique: jest.Mock };
};
const mockSummarizeArticle = summarizeArticle as jest.Mock;
const mockGetUserProviderKeys = getUserProviderKeys as jest.Mock;
const mockAuthenticatedUser = authenticatedUser as jest.Mock;

describe("POST /api/projects/trending/summary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthenticatedUser.mockResolvedValue({ userId: "user-1" });
    mockPrisma.userPreference.findUnique.mockResolvedValue({
      language: "en",
      aiProvider: "mock",
      aiModel: "mock",
    });
    mockGetUserProviderKeys.mockResolvedValue({ gemini: "gemini-key", groq: "groq-key" });
    mockSummarizeArticle.mockResolvedValue({
      result: {
        summary: "A concise summary.",
        relevanceScore: 7,
        relevanceExplanation: "Useful to developers.",
        tags: ["developer-tools"],
      },
      provider: "mock",
      model: "mock",
    });
  });

  it("summarizes bounded content with the user's provider settings", async () => {
    const response = await POST(new Request("http://localhost/api/projects/trending/summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "owner/repo", content: "README excerpt" }),
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { summary: "A concise summary.", relevanceScore: 7, tags: ["developer-tools"] },
    });
    expect(mockSummarizeArticle).toHaveBeenCalledWith(
      "owner/repo",
      "README excerpt",
      "en",
      {
        provider: "mock",
        model: "test-model",
        apiKeys: { gemini: "gemini-key", groq: "groq-key" },
      },
    );
  });

  it("rejects oversized or malformed summary input", async () => {
    const response = await POST(new Request("http://localhost/api/projects/trending/summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "https://example.com", content: "x".repeat(3_001) }),
    }));

    expect(response.status).toBe(400);
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
  });

  it("requires authentication before calling the AI provider", async () => {
    mockAuthenticatedUser.mockResolvedValue({
      userId: null,
      response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    });

    const response = await POST(new Request("http://localhost/api/projects/trending/summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "owner/repo", content: "README excerpt" }),
    }));

    expect(response.status).toBe(401);
    expect(mockSummarizeArticle).not.toHaveBeenCalled();
  });
});
