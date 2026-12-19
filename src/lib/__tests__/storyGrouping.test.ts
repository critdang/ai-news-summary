import { diverseStoryContext, groupStories } from "@/lib/storyGrouping";

const story = (id: string, sourceId: string, title = "A major news story today", date = "2026-12-19T00:00:00Z") => ({
  id, sourceId, title, url: `https://example.com/${id}`, publishedAt: date, firstSeenAt: date,
});

it("groups matching headlines across publishers without merging their records", () => {
  const a = story("a", "age");
  const b = story("b", "smh", "A major news story today!");
  const c = story("c", "age");
  const old = story("old", "other", undefined, "2026-12-15T00:00:00Z");
  expect(groupStories([a, b, c, old])).toEqual([[a, b], [c], [old]]);
});

it("groups identical URLs even when publishers use different headlines", () => {
  const a = story("a", "age");
  const b = { ...story("b", "smh", "A different headline"), url: a.url };
  expect(groupStories([a, b])).toEqual([[a, b]]);
});

it("includes alternate coverage within the AI context limit", () => {
  const a = story("a", "age");
  const b = story("b", "smh");
  const other = story("c", "other", "A completely different news story");
  expect(diverseStoryContext([a, b, other], 3)).toEqual([a, other, b]);
  expect(diverseStoryContext([a, b, other], 2)).toHaveLength(2);
});
