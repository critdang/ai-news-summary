import { withRequestHistory } from "@/lib/requestHistory";
/**
 * src/app/api/sources/route.ts
 *
 * GET /api/sources — list sources.
 * POST /api/sources — add a new RSS source (validated against SSRF).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateFeedUrl } from "@/lib/utils/url-validator";
import { categorySlug } from "@/lib/categoryUtils";
import { authenticatedUser } from "@/lib/api-auth";
import { GITHUB_BLOG_FEED, isGitHubBlogFeedUrl } from "@/lib/githubBlogFeeds";

async function handleGET(): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;
    const sources = await prisma.source.findMany({
      where: { userId, isActive: true },
      orderBy: [{ category: { name: "asc" } }, { title: "asc" }],
      include: {
        category: { select: { id: true, name: true, color: true } },
        _count: { select: { articles: true } },
        health: true,
      },
    });
    return NextResponse.json({
      data: sources.map(({ category, ...source }) => ({
        ...source,
        category: category.name,
        categoryId: category.id,
        categoryColor: category.color,
      })),
    });
  } catch (error) {
    console.error("Failed to fetch sources:", error);
    return NextResponse.json({ error: "Failed to fetch sources" }, { status: 500 });
  }
}

async function handlePOST(req: NextRequest): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;
    const body = await req.json();
    const { url, title, category } = body as {
      url?: string;
      title?: string;
      category?: string;
    };

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "url is required" }, { status: 400 });
    }

    const validation = validateFeedUrl(url);
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error || "Invalid feed URL" },
        { status: 400 }
      );
    }

    const requestedUrl = url.trim();
    const isGitHubBlogFeed = isGitHubBlogFeedUrl(requestedUrl);
    const sourceUrl = isGitHubBlogFeed ? GITHUB_BLOG_FEED.url : requestedUrl;
    const cat = isGitHubBlogFeed
      ? GITHUB_BLOG_FEED.category
      : typeof category === "string" ? category.trim().slice(0, 100) : "Uncategorized";
    const sourceTitle = isGitHubBlogFeed
      ? GITHUB_BLOG_FEED.title
      : typeof title === "string" && title.trim()
        ? title.trim().slice(0, 200)
        : sourceUrl;

    // All GitHub Blog section feeds redirect to one feed; preserve one source per user.
    const existing = isGitHubBlogFeed
      ? (await prisma.source.findMany({ where: { userId } })).find((source) => isGitHubBlogFeedUrl(source.url))
      : await prisma.source.findFirst({ where: { url: sourceUrl, userId } });
    if (existing) {
      const source = existing.isActive === false
        ? await prisma.source.update({ where: { id: existing.id }, data: { isActive: true } })
        : existing;
      return NextResponse.json({ data: source }, { status: 200 });
    }

    const slug = categorySlug(cat);
    const categoryRow = await prisma.category.upsert({
      where: { userId_slug: { userId, slug } },
      update: {},
      create: { name: cat || "Uncategorized", slug, userId, sortOrder: 0 },
    });

    const source = await prisma.source.create({
      data: {
        title: sourceTitle,
        url: sourceUrl,
        categoryId: categoryRow.id,
        userId,
      },
    });

    // Ensure a FeedHealth row exists.
    await prisma.feedHealth.upsert({
      where: { sourceId: source.id },
      update: {},
      create: { sourceId: source.id, consecutiveFailures: 0 },
    });

    return NextResponse.json({ data: source }, { status: 201 });
  } catch (error) {
    console.error("Failed to create source:", error);
    return NextResponse.json(
      { error: "Failed to create source" },
      { status: 500 }
    );
  }
}

export const GET = withRequestHistory("GET", "/api/sources", handleGET);
export const POST = withRequestHistory("POST", "/api/sources", handlePOST);
