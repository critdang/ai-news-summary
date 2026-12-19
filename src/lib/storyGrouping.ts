export type StoryIdentity = {
  id: string;
  title: string;
  url: string;
  sourceId: string;
  publishedAt: Date | string | null;
  githubUpdatedAt?: Date | string | null;
  firstSeenAt: Date | string;
};

const STORY_WINDOW_MS = 48 * 60 * 60 * 1000;

function headlineKey(title: string): string | null {
  const normalized = title.normalize("NFKC").toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  // Short, generic headlines are too ambiguous to group by title.
  return normalized.length >= 12 && normalized.split(/\s+/).length >= 3 ? normalized : null;
}

function storyTime(story: StoryIdentity): number {
  return new Date(story.publishedAt ?? story.githubUpdatedAt ?? story.firstSeenAt).getTime();
}

/** Preserve input order and each publisher's article. Group only strong matches. */
export function groupStories<T extends StoryIdentity>(articles: T[]): T[][] {
  const groups: T[][] = [];
  const byKey = new Map<string, T[][]>();
  for (const article of articles) {
    const headline = headlineKey(article.title);
    const keys = ["url:" + article.url, ...(headline ? ["title:" + headline] : [])];
    const candidates = new Set(keys.flatMap((key) => byKey.get(key) ?? []));
    const group = [...candidates].find((items) =>
      !items.some((item) => item.sourceId === article.sourceId) &&
      (items.some((item) => item.url === article.url) ||
        (headline !== null && headlineKey(items[0].title) === headline && Math.abs(storyTime(items[0]) - storyTime(article)) <= STORY_WINDOW_MS))
    );
    if (group) {
      group.push(article);
      for (const key of keys) {
        const indexed = byKey.get(key) ?? [];
        if (!indexed.includes(group)) byKey.set(key, [...indexed, group]);
      }
    } else {
      const next = [article];
      groups.push(next);
      for (const key of keys) byKey.set(key, [...(byKey.get(key) ?? []), next]);
    }
  }
  return groups;
}

/** Give distinct stories a chance before adding alternate publisher accounts. */
export function diverseStoryContext<T extends StoryIdentity>(articles: T[], limit: number): T[] {
  const groups = groupStories([...new Map(articles.map((article) => [article.id, article])).values()]);
  const alternateSlots = Math.min(4, Math.max(0, limit - 1), groups.reduce((sum, group) => sum + group.length - 1, 0));
  const primaryCount = Math.min(groups.length, Math.max(0, limit - alternateSlots));
  const result = groups.slice(0, primaryCount).map((group) => group[0]);
  for (let index = 1; result.length < limit && groups.slice(0, primaryCount).some((group) => group.length > index); index++) {
    for (const group of groups.slice(0, primaryCount)) {
      if (group[index]) result.push(group[index]);
      if (result.length >= limit) break;
    }
  }
  for (const group of groups.slice(primaryCount)) {
    if (result.length >= limit) break;
    result.push(group[0]);
  }
  return result;
}
