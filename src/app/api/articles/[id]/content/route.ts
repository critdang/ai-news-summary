import { withRequestHistory } from "@/lib/requestHistory";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticatedUser } from "@/lib/api-auth";
import { extractArticleImages, scrapeFullText } from "@/lib/rss/scraper";
import {
  extractGitHubRepositoryOverview,
  githubTrendingRepositoryNameSchema,
} from "@/lib/githubTrendingRss";

async function handleGET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { userId, response } = await authenticatedUser();
  if (!userId) return response!;
  try {
    const { id } = await params;
    const article = await prisma.article.findFirst({
      where: { id, source: { userId } },
      select: { url: true, title: true },
    });
    if (!article) return NextResponse.json({ error: "Article not found" }, { status: 404 });
    const content = await scrapeFullText(article.url);
    const images = extractArticleImages(content, article.url, article.title);
    const url = URL.canParse(article.url) ? new URL(article.url) : null;
    const segments = url?.pathname.split("/").filter(Boolean) ?? [];
    const candidate = url?.protocol === "https:" && url.hostname === "github.com" && segments.length === 2
      ? segments.join("/")
      : null;
    const repository = candidate && githubTrendingRepositoryNameSchema.safeParse(candidate).success
      ? candidate
      : null;
    const overview = content && repository
      ? extractGitHubRepositoryOverview(content, repository)
      : null;
    return NextResponse.json(
      { data: { content, overview, images } },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Failed to extract article content:", error);
    return NextResponse.json({ error: "Could not load readable article content" }, { status: 502 });
  }
}

export const GET = withRequestHistory("GET", "/api/articles/[id]/content", handleGET);
