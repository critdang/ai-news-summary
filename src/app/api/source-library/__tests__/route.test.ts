import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticatedUser } from "@/lib/api-auth";
import { RSS_SOURCE_LIBRARY } from "@/lib/rssSourceLibrary";
import { GET, POST as ADD_TO_LIBRARY } from "../route";
import { DELETE, POST as SUBSCRIBE } from "../[id]/route";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    source: {
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    rssLibrarySource: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    user: { findUnique: jest.fn() },
    category: { upsert: jest.fn() },
    feedHealth: { upsert: jest.fn() },
  },
}));

jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn(),
}));

const mockPrisma = prisma as unknown as {
  source: {
    findMany: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
    create: jest.Mock;
  };
  rssLibrarySource: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    create: jest.Mock;
  };
  user: { findUnique: jest.Mock };
  category: { upsert: jest.Mock };
  feedHealth: { upsert: jest.Mock };
};

const mockAuthenticatedUser = authenticatedUser as jest.Mock;
const context = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthenticatedUser.mockResolvedValue({ userId: "user-1", role: "user" });
  mockPrisma.source.findMany.mockResolvedValue([]);
  mockPrisma.source.update.mockResolvedValue({ id: "source-1" });
  mockPrisma.source.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.source.create.mockResolvedValue({ id: "source-1" });
  mockPrisma.rssLibrarySource.findMany.mockResolvedValue([]);
  mockPrisma.rssLibrarySource.findUnique.mockResolvedValue(null);
  mockPrisma.rssLibrarySource.create.mockResolvedValue({
    id: "library-source-1",
    publisher: "Example News",
    title: "Latest",
    url: "https://example.com/feed.xml",
    category: "Example News",
  });
  mockPrisma.user.findUnique.mockResolvedValue({ role: "user" });
  mockPrisma.category.upsert.mockResolvedValue({ id: "category-1" });
  mockPrisma.feedHealth.upsert.mockResolvedValue({});
});

it("returns the shared library with subscription state scoped to the current user", async () => {
  mockPrisma.source.findMany.mockResolvedValue([
    {
      id: "source-1",
      url: "https://7news.com.au/feed/",
      libraryId: null,
      isActive: true,
    },
  ]);

  const response = await GET();
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body.data).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: "7news-top-stories",
      publisher: "7NEWS",
      isSubscribed: true,
    }),
    expect.objectContaining({
      id: "sbs-latest-news",
      publisher: "SBS News",
      title: "Latest News",
      url: "https://www.sbs.com.au/news/topic/latest/feed",
      isSubscribed: false,
    }),
  ]));
  expect(body.canAddSources).toBe(false);
  expect(mockPrisma.source.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId: "user-1" },
  }));
});

it("includes dynamically added sources for all signed-in users", async () => {
  mockPrisma.rssLibrarySource.findMany.mockResolvedValue([{
    id: "shared-feed",
    publisher: "Example News",
    title: "Latest",
    url: "https://example.com/feed.xml",
    category: "Example News",
  }]);

  const response = await GET();
  const body = await response.json();

  expect(body.data).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: "shared-feed",
      publisher: "Example News",
      isSubscribed: false,
    }),
  ]));
});

it("creates a user-owned source when subscribing to a catalog entry", async () => {
  const response = await SUBSCRIBE(new Request("http://localhost"), context("sbs-latest-news"));
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body.data.isSubscribed).toBe(true);
  expect(mockPrisma.category.upsert).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId_slug: { userId: "user-1", slug: "australian-news" } },
  }));
  expect(mockPrisma.source.create).toHaveBeenCalledWith({
    data: {
      title: "Latest News",
      url: "https://www.sbs.com.au/news/topic/latest/feed",
      libraryId: "sbs-latest-news",
      categoryId: "category-1",
      userId: "user-1",
    },
  });
  expect(mockPrisma.feedHealth.upsert).toHaveBeenCalledWith(expect.objectContaining({
    where: { sourceId: "source-1" },
  }));
});

it("reactivates an existing feed without duplicating it", async () => {
  mockPrisma.source.findMany.mockResolvedValue([
    {
      id: "source-existing",
      url: "https://7news.com.au/feed/",
      libraryId: null,
      isActive: false,
    },
  ]);

  const response = await SUBSCRIBE(new Request("http://localhost"), context("7news-top-stories"));

  expect(response.status).toBe(200);
  expect(mockPrisma.source.update).toHaveBeenCalledWith({
    where: { id: "source-existing" },
    data: { isActive: true, libraryId: "7news-top-stories" },
  });
  expect(mockPrisma.source.create).not.toHaveBeenCalled();
});

it("unsubscribes only the current user's source while retaining its articles", async () => {
  mockPrisma.source.findMany.mockResolvedValue([
    {
      id: "source-1",
      url: "https://www.sbs.com.au/news/feed",
      libraryId: "sbs-top-stories",
    },
  ]);

  const response = await DELETE(new Request("http://localhost"), context("sbs-top-stories"));
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body.data.isSubscribed).toBe(false);
  expect(mockPrisma.source.updateMany).toHaveBeenCalledWith({
    where: { id: "source-1", userId: "user-1" },
    data: { isActive: false },
  });
});

it("rejects IDs that are not in the curated catalog", async () => {
  const response = await SUBSCRIBE(new NextRequest("http://localhost/api/source-library/not-real", { method: "POST" }), context("not-real"));

  expect(response.status).toBe(404);
  expect(mockPrisma.source.findMany).not.toHaveBeenCalled();
});

it("adds new sources to the shared library only for administrators", async () => {
  const response = await ADD_TO_LIBRARY(new NextRequest("http://localhost/api/source-library", {
    method: "POST",
    body: JSON.stringify({ publisher: "Example News", title: "Latest", url: "https://example.com/feed.xml" }),
    headers: { "Content-Type": "application/json" },
  }));

  expect(response.status).toBe(403);
  expect(mockPrisma.rssLibrarySource.create).not.toHaveBeenCalled();
});

it("allows administrators to add a validated shared source", async () => {
  mockAuthenticatedUser.mockResolvedValue({ userId: "admin-1", role: "admin" });
  mockPrisma.user.findUnique.mockResolvedValue({ role: "admin" });

  const response = await ADD_TO_LIBRARY(new NextRequest("http://localhost/api/source-library", {
    method: "POST",
    body: JSON.stringify({ publisher: "Example News", title: "Latest", url: "https://example.com/feed.xml" }),
    headers: { "Content-Type": "application/json" },
  }));
  const body = await response.json();

  expect(response.status).toBe(201);
  expect(body.data.isSubscribed).toBe(false);
  expect(mockPrisma.rssLibrarySource.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({
      publisher: "Example News",
      title: "Latest",
      url: "https://example.com/feed.xml",
      canonicalUrl: "https://example.com/feed.xml",
      createdBy: "admin-1",
    }),
  }));
});

it("rejects private and credential-bearing URLs for shared sources", async () => {
  mockAuthenticatedUser.mockResolvedValue({ userId: "admin-1", role: "admin" });
  mockPrisma.user.findUnique.mockResolvedValue({ role: "admin" });
  for (const url of ["http://localhost/feed.xml", "https://user:pass@example.com/feed.xml"]) {
    const response = await ADD_TO_LIBRARY(new NextRequest("http://localhost/api/source-library", {
      method: "POST",
      body: JSON.stringify({ publisher: "Example News", title: "Latest", url }),
      headers: { "Content-Type": "application/json" },
    }));
    expect(response.status).toBe(400);
  }
  expect(mockPrisma.rssLibrarySource.create).not.toHaveBeenCalled();
});

it("prevents duplicate built-in feed URLs from being added as custom entries", async () => {
  mockAuthenticatedUser.mockResolvedValue({ userId: "admin-1", role: "admin" });
  mockPrisma.user.findUnique.mockResolvedValue({ role: "admin" });

  const response = await ADD_TO_LIBRARY(new NextRequest("http://localhost/api/source-library", {
    method: "POST",
    body: JSON.stringify({
      publisher: "SBS",
      title: "Duplicate",
      url: "https://www.sbs.com.au/news/feed/",
    }),
    headers: { "Content-Type": "application/json" },
  }));

  expect(response.status).toBe(409);
  expect(mockPrisma.rssLibrarySource.create).not.toHaveBeenCalled();
});

it("allows users to subscribe to an admin-added source", async () => {
  mockPrisma.rssLibrarySource.findUnique.mockResolvedValue({
    id: "library-source-1",
    publisher: "Example News",
    title: "Latest",
    url: "https://example.com/feed.xml",
    category: "Example News",
  });

  const response = await SUBSCRIBE(new Request("http://localhost"), context("library-source-1"));

  expect(response.status).toBe(201);
  expect(mockPrisma.source.create).toHaveBeenCalledWith({
    data: {
      title: "Latest",
      url: "https://example.com/feed.xml",
      libraryId: "library-source-1",
      categoryId: "category-1",
      userId: "user-1",
    },
  });
});

it("includes every supplied official 7NEWS and VnExpress RSS URL", () => {
  const urls = RSS_SOURCE_LIBRARY.map((entry) => entry.url);
  const requestedUrls = [
    "https://7news.com.au/news/rss",
    "https://7news.com.au/sport/rss",
    "https://7news.com.au/lifestyle/rss",
    "https://7news.com.au/entertainment/rss",
    "https://7news.com.au/business/finance/rss",
    "https://7news.com.au/politics/rss",
    "https://7news.com.au/sunrise/rss",
    "https://vnexpress.net/rss/the-gioi.rss",
    "https://vnexpress.net/rss/thoi-su.rss",
    "https://vnexpress.net/rss/kinh-doanh.rss",
    "https://vnexpress.net/rss/giai-tri.rss",
    "https://vnexpress.net/rss/the-thao.rss",
    "https://vnexpress.net/rss/phap-luat.rss",
    "https://vnexpress.net/rss/giao-duc.rss",
    "https://vnexpress.net/rss/goc-nhin.rss",
    "https://vnexpress.net/rss/bat-dong-san.rss",
    "https://vnexpress.net/rss/tin-moi-nhat.rss",
    "https://vnexpress.net/rss/tin-noi-bat.rss",
    "https://vnexpress.net/rss/suc-khoe.rss",
    "https://vnexpress.net/rss/gia-dinh.rss",
    "https://vnexpress.net/rss/du-lich.rss",
    "https://vnexpress.net/rss/khoa-hoc-cong-nghe.rss",
    "https://vnexpress.net/rss/oto-xe-may.rss",
    "https://vnexpress.net/rss/y-kien.rss",
    "https://vnexpress.net/rss/tam-su.rss",
    "https://vnexpress.net/rss/vne-go.rss",
    "https://vnexpress.net/rss/thu-gian.rss",
    "https://vnexpress.net/rss/spotlight.rss",
    "https://vnexpress.net/rss/tin-xem-nhieu.rss",
  ];

  expect(urls).toEqual(expect.arrayContaining(requestedUrls));
  expect(new Set(urls).size).toBe(urls.length);
});
