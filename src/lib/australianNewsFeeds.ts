import { canonicalizeUrl } from "@/lib/urlUtils";

export const AUSTRALIAN_NEWS_CATEGORY = "Australian News";

export const AUSTRALIAN_NEWS_FEEDS = [
  { title: "SBS News", url: "https://www.sbs.com.au/news/feed" },
  { title: "Sydney Morning Herald", url: "https://www.smh.com.au/rss/feed.xml" },
  { title: "The Age", url: "https://www.theage.com.au/rss/feed.xml" },
  { title: "7NEWS", url: "https://7news.com.au/feed/" },
] as const;

export function isAustralianNewsFeedUrl(url: string): boolean {
  const canonicalUrl = canonicalizeUrl(url);
  return canonicalUrl !== ""
    && AUSTRALIAN_NEWS_FEEDS.some((feed) => canonicalizeUrl(feed.url) === canonicalUrl);
}
