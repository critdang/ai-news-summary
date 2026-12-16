import { GITHUB_BLOG_FEED, isGitHubBlogFeedUrl } from "@/lib/githubBlogFeeds";

describe("GitHub Blog feed preset", () => {
  it("uses the canonical all-topics feed and recognizes redirected section-feed aliases", () => {
    expect(GITHUB_BLOG_FEED).toEqual({
      title: "GitHub Blog",
      url: "https://blog.github.com/feed/",
      category: "GitHub Blog",
    });
    expect(isGitHubBlogFeedUrl("https://github.blog/ai-and-ml/feed/")).toBe(true);
    expect(isGitHubBlogFeedUrl("https://other.example/feed/")).toBe(false);
  });
});
