export const GITHUB_BLOG_FEED = {
  title: "GitHub Blog",
  url: "https://blog.github.com/feed/",
  category: "GitHub Blog",
} as const;

export function isGitHubBlogFeedUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const isGitHubBlogHost = url.hostname === "github.blog" || url.hostname === "blog.github.com";
    return isGitHubBlogHost && url.pathname.replace(/\/+$/, "").endsWith("/feed");
  } catch {
    return false;
  }
}
