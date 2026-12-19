import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";

// Reading history is excluded from history itself.
export async function GET() {
  const { userId, response } = await authenticatedUser();
  if (!userId) return response!;
  try {
    const entries = await prisma.apiRequestHistory.findMany({
      where: { userId }, orderBy: { createdAt: "desc" }, take: 50,
      select: { id: true, method: true, route: true, outcome: true, statusCode: true,
        durationMs: true, message: true, createdAt: true },
    });
    return NextResponse.json({ data: entries });
  } catch {
    return NextResponse.json({ error: "Could not load API request history" }, { status: 500 });
  }
}
