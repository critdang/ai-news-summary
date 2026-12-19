import { withRequestHistory } from "@/lib/requestHistory";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { summarizeArticle, type AIProviderSelection } from "@/lib/aiProvider";
import { resolveAIModel } from "@/lib/preferences";
import { authenticatedUser } from "@/lib/api-auth";
import { getUserProviderKeys } from "@/lib/providerCredentials";
import {
  articleContentImagesSchema,
  parseArticleContentImages,
  type ArticleContentImage,
} from "@/lib/rss/articleImages";
import { normalizeRssImageUrl } from "@/lib/rss/imageUrl";
import { z } from "zod";

const summaryRequestSchema = z.object({
  articleText: z.string().max(12_000).nullable().optional(),
}).strict();
const detailedStoryRequestSchema = z.object({
  articleText: z.string().max(30_000).nullable().optional(),
  images: articleContentImagesSchema.optional(),
}).strict();

function selectionForPreference(
  preference: { aiProvider: string; aiModel: string } | null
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

async function handlePOST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;
    const searchParams = new URL(request.url).searchParams;
    const mode = searchParams.get("mode");
    if (mode && mode !== "detailed") {
      return NextResponse.json({ error: "Invalid article AI mode" }, { status: 400 });
    }
    const detailedStory = mode === "detailed";
    let articleText: string | null = null;
    let requestedImages: ArticleContentImage[] = [];
    if (request.headers.get("content-type")?.includes("application/json")) {
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return NextResponse.json({ error: "Invalid summary request body" }, { status: 400 });
      }
      if (detailedStory) {
        const parsedBody = detailedStoryRequestSchema.safeParse(rawBody);
        if (!parsedBody.success) {
          return NextResponse.json({ error: "Invalid summary request body" }, { status: 400 });
        }
        articleText = parsedBody.data.articleText?.trim() || null;
        requestedImages = parsedBody.data.images ?? [];
      } else {
        const parsedBody = summaryRequestSchema.safeParse(rawBody);
        if (!parsedBody.success) {
          return NextResponse.json({ error: "Invalid summary request body" }, { status: 400 });
        }
        articleText = parsedBody.data.articleText?.trim() || null;
      }
    }
    const force = searchParams.get("force") === "1";
    const { id } = await params;
    const article = await prisma.article.findUnique({
      where: { id, source: { userId } },
      select: {
        id: true,
        title: true,
        url: true,
        excerpt: true,
        summary: true,
        aiSummary: true,
        aiDetailedStory: true,
        aiDetailedStoryImages: true,
      },
    });
    if (!article) return NextResponse.json({ error: "Article not found" }, { status: 404 });
    if (detailedStory && article.aiDetailedStory && !force) {
      return NextResponse.json({
        data: {
          story: article.aiDetailedStory,
          images: parseArticleContentImages(article.aiDetailedStoryImages),
          cached: true,
        },
      });
    }

    const images: ArticleContentImage[] = [];
    for (const image of requestedImages) {
      const url = normalizeRssImageUrl(image.url, article.url);
      if (!url || url !== image.url) {
        return NextResponse.json({ error: "Invalid publisher image URL" }, { status: 400 });
      }
      images.push({ ...image, url });
    }

    const sourceText = articleText || article.excerpt || article.summary || null;
    if (detailedStory && (!sourceText || sourceText.trim().length < 240)) {
      return NextResponse.json({
        error: "Not enough readable source text for a detailed story overview",
      }, { status: 422 });
    }
    if (!detailedStory && article.aiSummary && !force) {
      return NextResponse.json({ data: { summary: article.aiSummary, cached: true } });
    }
    const summaryWriteWhere = {
      id: article.id,
      source: { userId },
      ...(!force
        ? (detailedStory ? { aiDetailedStory: null } : { aiSummary: null })
        : {}),
    };

    const preference = await prisma.userPreference.findUnique({ where: { userId },
      select: { language: true, aiProvider: true, aiModel: true },
    });
    const apiKeys = await getUserProviderKeys(userId);
    let outcome: Awaited<ReturnType<typeof summarizeArticle>>;
    try {
      outcome = await summarizeArticle(
        article.title,
        sourceText,
        preference?.language || process.env.DEFAULT_LANGUAGE || "vi",
        { ...selectionForPreference(preference), apiKeys, detailedStory }
      );
    } catch (error) {
      console.error("AI provider failed to generate article content:", error);
      if (!detailedStory) {
        await prisma.article.updateMany({
          where: summaryWriteWhere,
          data: { processingStatus: "failed" },
        });
      }
      return NextResponse.json({
        error: detailedStory
          ? "AI providers could not create a detailed story overview"
          : "AI providers could not summarize this article",
      }, { status: 502 });
    }
    if (!outcome) {
      if (!detailedStory) {
        await prisma.article.updateMany({
          where: summaryWriteWhere,
          data: { processingStatus: "failed" },
        });
      }
      return NextResponse.json({
        error: detailedStory
          ? "AI providers could not create a detailed story overview"
          : "AI providers could not summarize this article",
      }, { status: 502 });
    }
    if (detailedStory) {
      const saved = await prisma.article.updateMany({
        where: summaryWriteWhere,
        data: {
          aiDetailedStory: outcome.result.summary,
          aiDetailedStoryImages: images,
        },
      });
      if (!saved.count) {
        const latest = await prisma.article.findFirst({
          where: { id, source: { userId } },
          select: { aiDetailedStory: true, aiDetailedStoryImages: true },
        });
        if (!latest?.aiDetailedStory) {
          return NextResponse.json({
            error: "The detailed story was not saved. Please try again.",
          }, { status: 409 });
        }
        return NextResponse.json({
          data: {
            story: latest.aiDetailedStory,
            images: parseArticleContentImages(latest.aiDetailedStoryImages),
            cached: true,
          },
        });
      }
      return NextResponse.json({
        data: {
          story: outcome.result.summary,
          images,
          provider: outcome.provider,
          cached: false,
        },
      });
    }

    const saved = await prisma.article.updateMany({
      where: summaryWriteWhere,
      data: {
        aiSummary: outcome.result.summary,
        relevanceScore: outcome.result.relevanceScore,
        relevanceExplanation: outcome.result.relevanceExplanation,
        tags: outcome.result.tags,
        processingStatus: "completed",
      },
    });
    if (!saved.count) {
      const latest = await prisma.article.findFirst({ where: { id, source: { userId } }, select: { aiSummary: true } });
      return NextResponse.json({ data: { summary: latest?.aiSummary ?? outcome.result.summary, cached: true } });
    }
    return NextResponse.json({
      data: {
        summary: outcome.result.summary,
        relevanceScore: outcome.result.relevanceScore,
        relevanceExplanation: outcome.result.relevanceExplanation,
        tags: outcome.result.tags,
        provider: outcome.provider,
        cached: false,
      },
    });
  } catch (error) {
    console.error("On-demand article summarization failed:", error);
    return NextResponse.json({ error: "Could not summarize article" }, { status: 500 });
  }
}

export const POST = withRequestHistory("POST", "/api/articles/[id]/summarize", handlePOST);
