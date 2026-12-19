import { withRequestHistory } from "@/lib/requestHistory";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveAIModel, validatePreferencesInput } from "@/lib/preferences";
import { checkProviderAvailability } from "@/lib/providerAvailability";
import { authenticatedUser } from "@/lib/api-auth";
import { getUserProviderKeys } from "@/lib/providerCredentials";

const defaultProvider = process.env.AI_PROVIDER === "gemini" ? "gemini" : process.env.AI_PROVIDER === "mock" ? "mock" : "groq";

const DEFAULT_PREFERENCES = {
  language: process.env.DEFAULT_LANGUAGE || "vi",
  systemLanguage: "en" as const,
  retentionDays: 45,
  maxArticlesPerRun: Number(process.env.MAX_ARTICLES_PER_RUN || process.env.MAX_ARTICLES_PER_SOURCE) || 50,
  ingestionIntervalHours: 12 as const,
  aiProvider: defaultProvider,
  aiModel: resolveAIModel(defaultProvider, defaultProvider === "gemini" ? process.env.AI_MODEL : process.env.GROQ_MODEL),
  githubEnrichmentEnabled: true,
};

async function handleGET(): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;
    const [saved, keys] = await Promise.all([
      prisma.userPreference.findUnique({ where: { userId },
        select: { language: true, systemLanguage: true, retentionDays: true, maxArticlesPerSource: true, ingestionIntervalHours: true, aiProvider: true, aiModel: true, githubEnrichmentEnabled: true, geminiApiKeyEncrypted: true, groqApiKeyEncrypted: true },
      }),
      getUserProviderKeys(userId),
    ]);
    const [geminiStatus, groqStatus] = await Promise.all([
      checkProviderAvailability("gemini", keys.gemini),
      checkProviderAvailability("groq", keys.groq),
    ]);
    return NextResponse.json({
      data: saved
        ? {
            language: saved.language,
            systemLanguage: saved.systemLanguage,
            retentionDays: saved.retentionDays,
            maxArticlesPerRun: saved.maxArticlesPerSource,
            ingestionIntervalHours: saved.ingestionIntervalHours,
            aiProvider: saved.aiProvider,
            aiModel: saved.aiModel,
            githubEnrichmentEnabled: saved.githubEnrichmentEnabled,
          }
        : DEFAULT_PREFERENCES,
      availableProviders: {
        gemini: geminiStatus.state === "available",
        groq: groqStatus.state === "available",
        mock: true,
      },
      providerStatus: {
        gemini: geminiStatus,
        groq: groqStatus,
        mock: { state: "available", models: ["mock"] },
      },
      providerCredentials: { gemini: Boolean(saved?.geminiApiKeyEncrypted), groq: Boolean(saved?.groqApiKeyEncrypted) },
    });
  } catch (error) {
    console.error("Failed to fetch preferences:", error);
    return NextResponse.json({ error: "Failed to fetch preferences" }, { status: 500 });
  }
}

async function handlePUT(req: NextRequest): Promise<NextResponse> {
  const { userId, response } = await authenticatedUser();
  if (!userId) return response!;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const validation = validatePreferencesInput(body);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  try {
    const explicitLimits = await prisma.source.aggregate({ where: { userId },
      _sum: { maxArticlesPerRun: true },
    });
    const allocated = explicitLimits._sum.maxArticlesPerRun ?? 0;
    if (allocated > validation.value.maxArticlesPerRun) {
      return NextResponse.json(
        { error: `Per-feed allocations total ${allocated}; lower them before setting a smaller global budget.` },
        { status: 400 }
      );
    }

    const current = await prisma.userPreference.findUnique({ where: { userId }, select: { id: true, systemLanguage: true, aiProvider: true, aiModel: true } });
    const { maxArticlesPerRun, ...otherData } = validation.value;
    const aiProvider = validation.value.aiProvider ?? current?.aiProvider ?? DEFAULT_PREFERENCES.aiProvider;
    const normalizedProvider = aiProvider === "gemini" || aiProvider === "mock" ? aiProvider : "groq";
    const modelCandidate = validation.value.aiModel ?? (aiProvider === current?.aiProvider ? current?.aiModel : undefined);
    const data = {
      ...otherData,
      systemLanguage: validation.value.systemLanguage ?? current?.systemLanguage ?? DEFAULT_PREFERENCES.systemLanguage,
      aiProvider: normalizedProvider,
      aiModel: resolveAIModel(normalizedProvider, modelCandidate),
      maxArticlesPerSource: maxArticlesPerRun,
    };
    const saved = current
      ? await prisma.userPreference.update({ where: { id: current.id }, data })
      : await prisma.userPreference.create({ data: { ...data, userId } });
    return NextResponse.json({
      data: {
        language: saved.language,
        systemLanguage: saved.systemLanguage,
        retentionDays: saved.retentionDays,
        maxArticlesPerRun: saved.maxArticlesPerSource,
        ingestionIntervalHours: saved.ingestionIntervalHours,
        aiProvider: saved.aiProvider,
        aiModel: saved.aiModel,
        githubEnrichmentEnabled: saved.githubEnrichmentEnabled,
      },
    });
  } catch (error) {
    console.error("Failed to save preferences:", error);
    return NextResponse.json({ error: "Failed to save preferences" }, { status: 500 });
  }
}

export const GET = withRequestHistory("GET", "/api/preferences", handleGET);
export const PUT = withRequestHistory("PUT", "/api/preferences", handlePUT);
