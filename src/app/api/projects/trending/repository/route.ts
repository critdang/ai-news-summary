import { withRequestHistory } from "@/lib/requestHistory";
import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/api-auth";
import { fetchGitHubRepositoryMetadata } from "@/lib/githubRssEnrichment";
import {
  fetchGitHubTrendingRepositoryDetails,
  githubTrendingSelectionSchema,
  githubTrendingRepositoryNameSchema,
} from "@/lib/githubTrendingRss";

export const runtime = "nodejs";
export const maxDuration = 30;

async function handleGET(request: Request) {
  const { response } = await authenticatedUser();
  if (response) return response;

  const url = new URL(request.url);
  const fullName = githubTrendingRepositoryNameSchema.safeParse(url.searchParams.get("fullName"));
  const selection = githubTrendingSelectionSchema.safeParse({
    period: url.searchParams.get("period") ?? undefined,
    language: url.searchParams.get("language") ?? undefined,
    spokenLanguage: url.searchParams.get("spokenLanguage") ?? undefined,
  });
  if (!fullName.success || !selection.success) {
    return NextResponse.json({ error: "Choose a valid repository and trending feed selection." }, { status: 400 });
  }

  try {
    const [details, metadata] = await Promise.all([
      fetchGitHubTrendingRepositoryDetails(selection.data, fullName.data),
      fetchGitHubRepositoryMetadata(fullName.data),
    ]);
    return NextResponse.json(
      {
        data: {
          overview: details?.overview ?? null,
          summary: details?.summary ?? null,
          imageUrl: details?.imageUrl ?? null,
          imageAlt: details?.imageAlt ?? null,
          publishedAt: details?.publishedAt ?? null,
          generatedAt: details?.generatedAt ?? null,
          metadata,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("[projects/trending/repository] Could not load repository details:", error);
    return NextResponse.json(
      { error: "Could not load repository details from GitHub Trending RSS." },
      { status: 502 },
    );
  }
}

export const GET = withRequestHistory("GET", "/api/projects/trending/repository", handleGET);
