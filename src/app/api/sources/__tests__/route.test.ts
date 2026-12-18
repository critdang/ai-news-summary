import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { GET, POST } from "../route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    source: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
    category: { upsert: jest.fn() },
    feedHealth: { upsert: jest.fn() },
  },
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));

const mockPrisma = prisma as unknown as {
  source: { findMany: jest.Mock; findFirst: jest.Mock; create: jest.Mock };
  category: { upsert: jest.Mock };
  feedHealth: { upsert: jest.Mock };
};

function request(url: string) {
  return new NextRequest("http://localhost/api/sources", {
    method: "POST",
    body: JSON.stringify({ url, title: "Section feed", category: "AI & ML" }),
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.source.findMany.mockResolvedValue([]);
  mockPrisma.source.findFirst.mockResolvedValue(null);
  mockPrisma.category.upsert.mockResolvedValue({ id: "category-1" });
  mockPrisma.source.create.mockResolvedValue({
    id: "source-1",
    title: "GitHub Blog",
    url: "https://blog.github.com/feed/",
    categoryId: "category-1",
  });
  mockPrisma.feedHealth.upsert.mockResolvedValue({});
});

it("reuses an existing GitHub Blog section source instead of duplicating it", async () => {
  const existing = {
    id: "source-2",
    title: "AI & ML",
    url: "https://github.blog/ai-and-ml/feed/",
  };
  mockPrisma.source.findMany.mockResolvedValue([existing]);

  const response = await POST(request("https://github.blog/ai-and-ml/generative-ai/feed/"));
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body.data).toEqual(existing);
  expect(mockPrisma.source.create).not.toHaveBeenCalled();
});

it("stores a section URL as the one canonical GitHub Blog source", async () => {
  const response = await POST(request("https://github.blog/ai-and-ml/generative-ai/feed/"));
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body.data.url).toBe("https://blog.github.com/feed/");
  expect(mockPrisma.category.upsert).toHaveBeenCalledWith(expect.objectContaining({
    create: expect.objectContaining({ name: "GitHub Blog" }),
  }));
  expect(mockPrisma.source.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({
      title: "GitHub Blog",
      url: "https://blog.github.com/feed/",
    }),
  }));
});

it("lists only active sources for the current user", async () => {
  mockPrisma.source.findMany.mockResolvedValue([]);

  const response = await GET();

  expect(response.status).toBe(200);
  expect(mockPrisma.source.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId: "user-1", isActive: true },
  }));
});
