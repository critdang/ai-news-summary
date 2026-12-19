import { withRequestHistory } from "@/lib/requestHistory";
import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

async function handleGET(): Promise<NextResponse> {
  const { userId, response } = await authenticatedUser();
  if (!userId) return response!;

  try {
    const preference = await prisma.userPreference.findUnique({
      where: { userId },
      select: { systemLanguage: true },
    });
    const systemLanguage = preference?.systemLanguage === "vi" ? "vi" : "en";
    return NextResponse.json({ data: { systemLanguage } });
  } catch (error) {
    console.error("Failed to fetch system language:", error);
    return NextResponse.json({ error: "Failed to fetch system language" }, { status: 500 });
  }
}

export const GET = withRequestHistory("GET", "/api/preferences/system-language", handleGET);
