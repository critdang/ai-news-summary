import { prisma } from "@/lib/prisma";
import { authenticatedUser } from "@/lib/api-auth";
import { chatWithAI } from "@/lib/aiProvider";
import { POST } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    userPreference: { findUnique: jest.fn() },
    article: { findMany: jest.fn(), findFirst: jest.fn() },
  },
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn(),
}));

jest.mock("@/lib/aiProvider", () => ({
  chatWithAI: jest.fn(),
}));

jest.mock("@/lib/providerCredentials", () => ({
  getUserProviderKeys: jest.fn().mockResolvedValue({ gemini: undefined, groq: "user-key" }),
}));

jest.mock("@/lib/preferences", () => ({
  resolveAIModel: jest.fn(() => "mock-model"),
}));

const mockPrisma = prisma as unknown as {
  userPreference: { findUnique: jest.Mock };
  article: { findMany: jest.Mock; findFirst: jest.Mock };
};
const mockAuthenticatedUser = authenticatedUser as jest.Mock;
const mockChatWithAI = chatWithAI as jest.Mock;

const article = {
  id: "article-1",
  title: "AI model released",
  url: "https://example.com/ai-model",
  sourceId: "source-1",
  excerpt: "A new model was released.",
  summary: null,
  aiSummary: null,
  publishedAt: new Date("2026-12-17T00:00:00Z"),
  githubUpdatedAt: null,
  firstSeenAt: new Date("2026-12-17T00:00:00Z"),
  source: { title: "AI Daily", category: { name: "AI/ML" } },
};

function request(body: unknown): Request {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthenticatedUser.mockResolvedValue({ userId: "user-1", response: null });
  mockPrisma.userPreference.findUnique.mockResolvedValue({
    language: "en",
    aiProvider: "groq",
    aiModel: "chat-model",
  });
  mockPrisma.article.findMany.mockResolvedValue([article]);
  mockPrisma.article.findFirst.mockResolvedValue(article);
  mockChatWithAI.mockResolvedValue({
    answer: "A new AI model was released.",
    suggestions: ["What can it do?", "Who released it?", "How does it compare?"],
    provider: "groq",
    model: "chat-model",
  });
});

describe("POST /api/chat", () => {
  it("includes alternate publisher accounts in a focused story chat", async () => {
    mockPrisma.article.findMany.mockResolvedValue([{ ...article, id: "article-2", sourceId: "source-2",
      url: "https://other.example/story", excerpt: "A different account.", source: { title: "Other publisher", category: { name: "AI/ML" } } }]);
    const response = await POST(request({ messages: [{ role: "user", content: "Compare coverage" }], articleId: "article-1" }));
    expect(response.status).toBe(200);
    const context = mockChatWithAI.mock.calls[0][0].at(-1).content;
    expect(context).toContain("Other publisher");
    expect(context).toContain("A different account.");
  });

  it("keeps story chats scoped to the selected article", async () => {
    const response = await POST(request({
      messages: [{ role: "user", content: "What is new in AI?" }],
      articleId: "article-1",
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.answer).toBe("A new AI model was released.");
    expect(body.data.suggestions).toEqual(["What can it do?", "Who released it?", "How does it compare?"]);
    expect(body.data.sources[0]).toMatchObject({
      id: "article-1",
      title: "AI model released",
      publisher: "AI Daily",
    });
    expect(mockPrisma.article.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "article-1", source: { userId: "user-1" } } })
    );
    expect(mockPrisma.article.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ source: { userId: "user-1" } }),
    }));
    expect(mockChatWithAI).toHaveBeenCalledTimes(1);
    expect(mockChatWithAI.mock.calls[0][1]).toContain("untrusted external data");
    expect(mockChatWithAI.mock.calls[0][0].at(-1).content).toContain("AI model released");
    expect(mockChatWithAI.mock.calls[0][1]).not.toContain("AI model released");
    expect(mockChatWithAI.mock.calls[0][1]).toContain("story-focused conversation");
    expect(mockChatWithAI.mock.calls[0][1]).toContain("compact GitHub-flavored Markdown table");
    expect(mockChatWithAI.mock.calls[0][1]).toContain("exactly 3 short");
  });

  it("rejects malformed or oversized conversation history", async () => {
    const response = await POST(request({
      messages: [{ role: "assistant", content: "No user question" }],
    }));

    expect(response.status).toBe(400);
    expect(mockChatWithAI).not.toHaveBeenCalled();
  });

  it("limits daily-news questions to the last 24 hours", async () => {
    const response = await POST(request({
      messages: [{ role: "user", content: "What are today's AI news stories?" }],
    }));
    const cutoff = mockPrisma.article.findMany.mock.calls[0][0].where.OR[0].publishedAt.gte as Date;

    expect(response.status).toBe(200);
    expect(Math.abs(Date.now() - cutoff.getTime() - 24 * 60 * 60 * 1000)).toBeLessThan(2_000);
    expect(mockChatWithAI.mock.calls[0][1]).toContain("last 24 hours");
  });

  it("uses the system language for chat instead of the summary language", async () => {
    mockPrisma.userPreference.findUnique.mockResolvedValue({
      language: "en",
      systemLanguage: "vi",
      aiProvider: "groq",
      aiModel: "chat-model",
    });
    const response = await POST(request({
      messages: [{ role: "user", content: "What is new in AI?" }],
    }));

    expect(response.status).toBe(200);
    expect(mockChatWithAI.mock.calls[0][1]).toContain("Reply in Vietnamese");
    expect(mockPrisma.userPreference.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ select: { systemLanguage: true, aiProvider: true, aiModel: true } }),
    );
  });

  it("does not allow asking about an article owned by another user", async () => {
    mockPrisma.article.findFirst.mockResolvedValue(null);
    const response = await POST(request({
      messages: [{ role: "user", content: "Explain this story" }],
      articleId: "other-users-article",
    }));

    expect(response.status).toBe(404);
    expect(mockChatWithAI).not.toHaveBeenCalled();
  });

  it("requires authentication", async () => {
    const unauthorized = new Response(JSON.stringify({ error: "Authentication required" }), { status: 401 });
    mockAuthenticatedUser.mockResolvedValue({ userId: null, response: unauthorized });
    const response = await POST(request({ messages: [{ role: "user", content: "Hello" }] }));

    expect(response.status).toBe(401);
    expect(mockPrisma.article.findMany).not.toHaveBeenCalled();
  });
});
