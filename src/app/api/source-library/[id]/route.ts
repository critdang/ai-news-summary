import { withRequestHistory } from "@/lib/requestHistory";
import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { categorySlug } from "@/lib/categoryUtils";
import { validateFeedUrl } from "@/lib/utils/url-validator";
import { canonicalizeUrl } from "@/lib/urlUtils";
import { getRssSourceLibraryEntry } from "@/lib/rssSourceLibrary";

type RouteContext = { params: Promise<{ id: string }> };

async function getLibraryEntry(id: string) {
  const builtInEntry = getRssSourceLibraryEntry(id);
  if (builtInEntry) return builtInEntry;
  return prisma.rssLibrarySource.findUnique({
    where: { id },
    select: { id: true, publisher: true, title: true, url: true, category: true },
  });
}

async function findUserSource(userId: string, entryId: string, url: string) {
  const sources = await prisma.source.findMany({
    where: { userId },
    select: { id: true, url: true, libraryId: true },
  });
  return sources.find((source) => source.libraryId === entryId)
    ?? sources.find((source) => canonicalizeUrl(source.url) === canonicalizeUrl(url));
}

async function handlePOST(_request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;

    const { id } = await context.params;
    const entry = await getLibraryEntry(id);
    if (!entry) return NextResponse.json({ error: "RSS library source not found" }, { status: 404 });

    const validation = validateFeedUrl(entry.url);
    if (!validation.valid) {
      console.error(`Invalid URL configured for RSS library source "${entry.id}":`, validation.error);
      return NextResponse.json({ error: "RSS library source URL is invalid" }, { status: 500 });
    }

    const existing = await findUserSource(userId, entry.id, entry.url);
    if (existing) {
      await prisma.source.update({
        where: { id: existing.id },
        data: { isActive: true, libraryId: entry.id },
      });
      await prisma.feedHealth.upsert({
        where: { sourceId: existing.id },
        update: {},
        create: { sourceId: existing.id, consecutiveFailures: 0 },
      });
      return NextResponse.json({ data: { isSubscribed: true } });
    }

    const slug = categorySlug(entry.category);
    const category = await prisma.category.upsert({
      where: { userId_slug: { userId, slug } },
      update: {},
      create: { name: entry.category, slug, userId, sortOrder: 0 },
    });
    const source = await prisma.source.create({
      data: {
        title: entry.title,
        url: entry.url,
        libraryId: entry.id,
        categoryId: category.id,
        userId,
      },
    });
    await prisma.feedHealth.upsert({
      where: { sourceId: source.id },
      update: {},
      create: { sourceId: source.id, consecutiveFailures: 0 },
    });

    return NextResponse.json({ data: { isSubscribed: true } }, { status: 201 });
  } catch (error) {
    console.error("Failed to subscribe to RSS library source:", error);
    return NextResponse.json({ error: "Failed to subscribe to RSS source" }, { status: 500 });
  }
}

async function handleDELETE(_request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    const { userId, response } = await authenticatedUser();
    if (!userId) return response!;

    const { id } = await context.params;
    const entry = await getLibraryEntry(id);
    if (!entry) return NextResponse.json({ error: "RSS library source not found" }, { status: 404 });

    const source = await findUserSource(userId, entry.id, entry.url);
    if (source) {
      await prisma.source.updateMany({
        where: { id: source.id, userId },
        data: { isActive: false },
      });
    }

    return NextResponse.json({ data: { isSubscribed: false } });
  } catch (error) {
    console.error("Failed to unsubscribe from RSS library source:", error);
    return NextResponse.json({ error: "Failed to unsubscribe from RSS source" }, { status: 500 });
  }
}

export const POST = withRequestHistory("POST", "/api/source-library/[id]", handlePOST);
export const DELETE = withRequestHistory("DELETE", "/api/source-library/[id]", handleDELETE);
