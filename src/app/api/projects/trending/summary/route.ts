import { withRequestHistory } from "@/lib/requestHistory";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { summarizeArticle, type AIProviderSelection } from "@/lib/aiProvider";
import { resolveAIModel } from "@/lib/preferences";
import { authenticatedUser } from "@/lib/api-auth";
import { getUserProviderKeys } from "@/lib/providerCredentials";
import { githubTrendingRepositoryNameSchema } from "@/lib/githubTrendingRss";

export const runtime = "nodejs";
export const maxDuration = 30;

const requestSchema = z.object({
  fullName: githubTrendingRepositoryNameSchema,
  content: z.string().trim().min(1).max(3_000),
});

function selectionForPreference(
  preference: { aiProvider: string; aiModel: string } | null,
): AIProviderSelection {
  const environmentProvider = process.env.AI_PROVIDER === "gemini" || process.env.AI_PROVIDER === "mock"
    ? process.env.AI_PROVIDER
    : "groq";
  const provider = preference?.aiProvider === "gemini" || preference?.aiProvider === "groq" || preference?.aiProvider === "mock"
    ? preference.aiProvider
    : environmentProvider;
  return {
    provider,
    model: resolveAIModel(provider, preference?.aiModel),
  };
}

async function handlePOST(request: Request) {
  const { userId, response } = await authenticatedUser();
  if (!userId) return response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Provide valid repository summary input." }, { status: 400 });
  }

  const input = requestSchema.safeParse(body);
  if (!input.success) {
    return NextResponse.json({ error: "Provide a valid repository and up to 3,000 characters of overview text." }, { status: 400 });
  }

  try {
    const preference = await prisma.userPreference.findUnique({
      where: { userId },
      select: { language: true, aiProvider: true, aiModel: true },
    });
    const selection = {
      ...selectionForPreference(preference),
      apiKeys: await getUserProviderKeys(userId),
    };

    let outcome: Awaited<ReturnType<typeof summarizeArticle>>;
    try {
      outcome = await summarizeArticle(
        input.data.fullName,
        input.data.content,
        preference?.language || process.env.DEFAULT_LANGUAGE || "vi",
        selection,
      );
    } catch (error) {
      console.error("[projects/trending/summary] AI provider failed:", error);
      return NextResponse.json({ error: "AI providers could not summarize this repository." }, { status: 502 });
    }

    if (!outcome) {
      return NextResponse.json({ error: "AI providers could not summarize this repository." }, { status: 502 });
    }

    return NextResponse.json({
      data: {
        summary: outcome.result.summary,
        relevanceScore: outcome.result.relevanceScore,
        relevanceExplanation: outcome.result.relevanceExplanation,
        tags: outcome.result.tags,
        provider: outcome.provider,
        model: outcome.model,
      },
    });
  } catch (error) {
    console.error("[projects/trending/summary] Could not load AI preferences:", error);
    return NextResponse.json({ error: "Could not prepare repository summarization." }, { status: 500 });
  }
}

export const POST = withRequestHistory("POST", "/api/projects/trending/summary", handlePOST);
