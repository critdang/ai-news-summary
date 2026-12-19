import { withRequestHistory } from "@/lib/requestHistory";
import { NextRequest, NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { canonicalizeUrl } from "@/lib/urlUtils";
import { RSS_SOURCE_LIBRARY, type RssSourceLibraryEntry } from "@/lib/rssSourceLibrary";
import { validateFeedUrl } from "@/lib/utils/url-validator";

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

async function handleGET(): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;

    const [sources, customEntries, user] = await Promise.all([
      prisma.source.findMany({
        where: { userId },
        select: { id: true, url: true, libraryId: true, isActive: true },
      }),
      prisma.rssLibrarySource.findMany({
        orderBy: [{ publisher: "asc" }, { title: "asc" }],
        select: { id: true, publisher: true, title: true, url: true, category: true },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
    ]);
    const entries: RssSourceLibraryEntry[] = [
      ...RSS_SOURCE_LIBRARY,
      ...customEntries,
    ];

    return NextResponse.json({
      data: entries.map((entry) => {
        const source = sources.find((candidate) => candidate.libraryId === entry.id)
          ?? sources.find((candidate) => canonicalizeUrl(candidate.url) === canonicalizeUrl(entry.url));
        return { ...entry, isSubscribed: source?.isActive ?? false };
      }),
      canAddSources: user?.role === "admin",
    });
  } catch (error) {
    console.error("Failed to fetch RSS source library:", error);
    return NextResponse.json({ error: "Failed to fetch RSS source library" }, { status: 500 });
  }
}

async function handlePOST(request: NextRequest): Promise<NextResponse> {
  const { userId, response } = await authenticatedUser();
  if (!userId) return response!;
  let user: { role: string } | null;
  try {
    user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  } catch (error) {
    console.error("Failed to verify RSS library administrator access:", error);
    return NextResponse.json({ error: "Could not verify RSS library permissions" }, { status: 500 });
  }
  if (user?.role !== "admin") {
    return NextResponse.json({ error: "Only administrators can add shared RSS sources" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "A publisher, title, and RSS URL are required" }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  const publisher = typeof input.publisher === "string" ? input.publisher.trim() : "";
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const url = typeof input.url === "string" ? input.url.trim() : "";
  if (!publisher || publisher.length > 100 || !title || title.length > 200 || !url || url.length > 2048) {
    return NextResponse.json({ error: "Publisher, title, or RSS URL is missing or too long" }, { status: 400 });
  }

  const validation = validateFeedUrl(url);
  if (!validation.valid) {
    return NextResponse.json({ error: validation.error || "Invalid feed URL" }, { status: 400 });
  }
  const parsedUrl = new URL(url);
  if (parsedUrl.username || parsedUrl.password) {
    return NextResponse.json({ error: "RSS URLs must not contain credentials" }, { status: 400 });
  }
  const canonicalUrl = canonicalizeUrl(url);
  if (!canonicalUrl) {
    return NextResponse.json({ error: "Invalid feed URL" }, { status: 400 });
  }
  if (RSS_SOURCE_LIBRARY.some((entry) => canonicalizeUrl(entry.url) === canonicalUrl)) {
    return NextResponse.json({ error: "This RSS URL is already in the library" }, { status: 409 });
  }

  try {
    const existing = await prisma.rssLibrarySource.findUnique({ where: { canonicalUrl }, select: { id: true } });
    if (existing) {
      return NextResponse.json({ error: "This RSS URL is already in the library" }, { status: 409 });
    }

    const entry = await prisma.rssLibrarySource.create({
      data: {
        publisher,
        title,
        url,
        canonicalUrl,
        category: publisher,
        createdBy: userId,
      },
      select: { id: true, publisher: true, title: true, url: true, category: true },
    });
    return NextResponse.json({ data: { ...entry, isSubscribed: false } }, { status: 201 });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return NextResponse.json({ error: "This RSS URL is already in the library" }, { status: 409 });
    }
    console.error("Failed to add RSS source to the shared library:", error);
    return NextResponse.json({ error: "Failed to add RSS source to the library" }, { status: 500 });
  }
}

export const GET = withRequestHistory("GET", "/api/source-library", handleGET);
export const POST = withRequestHistory("POST", "/api/source-library", handlePOST);
