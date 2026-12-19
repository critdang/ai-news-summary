import { withRequestHistory } from "@/lib/requestHistory";
import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/api-auth";
import {
  fetchGitHubTrending,
  githubTrendingSelectionSchema,
  InvalidTrendingSelectionError,
} from "@/lib/githubTrendingRss";

export const runtime = "nodejs";
export const maxDuration = 30;

async function handleGET(request: Request) {
  const { response } = await authenticatedUser();
  if (response) return response;

  const url = new URL(request.url);
  const selection = githubTrendingSelectionSchema.safeParse({
    period: url.searchParams.get("period") ?? undefined,
    language: url.searchParams.get("language") ?? undefined,
    spokenLanguage: url.searchParams.get("spokenLanguage") ?? undefined,
  });
  if (!selection.success) {
    return NextResponse.json({ error: "Choose a supported GitHub Trending RSS period and language." }, { status: 400 });
  }

  try {
    return NextResponse.json(await fetchGitHubTrending(selection.data));
  } catch (error) {
    if (error instanceof InvalidTrendingSelectionError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[projects/trending] Could not fetch GitHub Trending RSS:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not fetch GitHub Trending RSS." },
      { status: 502 },
    );
  }
}

export const GET = withRequestHistory("GET", "/api/projects/trending", handleGET);
