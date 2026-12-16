import {
  GITHUB_BLOG_FEED,
  GITHUB_BLOG_TOPICS,
  getGitHubBlogTopic,
  getGitHubBlogTopics,
  isGitHubBlogFeedUrl,
} from "@/lib/githubBlogFeeds";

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

  it("maps article URLs to parent and nested topic views", () => {
    expect(getGitHubBlogTopics(
      "https://blog.github.com/ai-and-ml/generative-ai/example/"
    )).toEqual(["AI & ML", "Generative AI"]);
    expect(getGitHubBlogTopics(
      "https://blog.github.com/developer-skills/application-development/example/"
    )).toEqual(["Developer Skills", "Application development"]);
    expect(getGitHubBlogTopics("https://example.com/ai-and-ml/example/")).toEqual([]);
    expect(getGitHubBlogTopic("not-a-topic")).toBeNull();
    expect(GITHUB_BLOG_TOPICS).toHaveLength(11);
  });
});
