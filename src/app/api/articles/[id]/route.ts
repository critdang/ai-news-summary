import { withRequestHistory } from "@/lib/requestHistory";
/**
 * src/app/api/articles/[id]/route.ts
 *
 * GET /api/articles/[id] — single article detail.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticatedUser } from "@/lib/api-auth";
import { parseArticleContentImages } from "@/lib/rss/articleImages";
import { getGitHubBlogTopics } from "@/lib/githubBlogFeeds";

async function handleGET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;
    const { id } = await params;

    const article = await prisma.article.findUnique({
      where: { id, source: { userId } },
      include: {
        source: {
          select: {
            id: true,
            title: true,
            url: true,
            category: { select: { name: true, color: true } },
          },
        },
      },
    });

    if (!article) {
      return NextResponse.json({ error: "Article not found" }, { status: 404 });
    }

    return NextResponse.json({
      id: article.id,
      title: article.title,
      url: article.url,
      canonicalUrl: article.canonicalUrl,
      excerpt: article.excerpt,
      summary: article.summary,
      imageUrl: article.imageUrl,
      aiSummary: article.aiSummary,
      aiDetailedStory: article.aiDetailedStory,
      aiDetailedStoryImages: parseArticleContentImages(article.aiDetailedStoryImages),
      relevanceScore: article.relevanceScore,
      relevanceExplanation: article.relevanceExplanation,
      processingStatus: article.processingStatus,
      publishedAt: article.publishedAt,
      githubUpdatedAt: article.githubUpdatedAt,
      firstSeenAt: article.firstSeenAt,
      source: article.source
        ? {
            id: article.source.id,
            title: article.source.title,
            url: article.source.url,
            category: article.source.category.name,
            categoryColor: article.source.category.color,
          }
        : null,
      tags: article.tags,
      bookmarked: article.bookmarked,
      bookmarkNote: article.bookmarkNote,
      githubStars: article.githubStars,
      githubForks: article.githubForks,
      githubTopics: article.githubTopics,
      githubBlogTopics: getGitHubBlogTopics(article.url),
      createdAt: article.createdAt,
      updatedAt: article.updatedAt,
    });
  } catch (error) {
    console.error("Failed to fetch article:", error);
    return NextResponse.json({ error: "Failed to fetch article" }, { status: 500 });
  }
}

export const GET = withRequestHistory("GET", "/api/articles/[id]", handleGET);
