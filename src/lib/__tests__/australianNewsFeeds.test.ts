import { AUSTRALIAN_NEWS_FEEDS, isAustralianNewsFeedUrl } from "@/lib/australianNewsFeeds";

describe("Australian News feeds", () => {
  it("recognizes equivalent feed URLs so a preset does not add duplicate sources", () => {
    expect(AUSTRALIAN_NEWS_FEEDS).toHaveLength(4);
    expect(isAustralianNewsFeedUrl("https://www.sbs.com.au/news/feed?utm_source=fastnews")).toBe(true);
    expect(isAustralianNewsFeedUrl("https://7news.com.au/feed")).toBe(true);
    expect(isAustralianNewsFeedUrl("https://www.smh.com.au/rss/other.xml")).toBe(false);
  });
});
