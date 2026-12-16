export const GITHUB_BLOG_FEED = {
  title: "GitHub Blog",
  url: "https://blog.github.com/feed/",
  category: "GitHub Blog",
} as const;

export const GITHUB_BLOG_TOPICS = [
  { id: "ai-and-ml", label: "AI & ML", path: "/ai-and-ml/" },
  { id: "generative-ai", label: "Generative AI", path: "/ai-and-ml/generative-ai/" },
  { id: "llms", label: "LLMs", path: "/ai-and-ml/llms/" },
  { id: "developer-skills", label: "Developer Skills", path: "/developer-skills/" },
  { id: "application-development", label: "Application development", path: "/developer-skills/application-development/" },
  { id: "programming-languages-and-frameworks", label: "Programming languages & frameworks", path: "/developer-skills/programming-languages-and-frameworks/" },
  { id: "career-growth", label: "Career growth", path: "/developer-skills/career-growth/" },
  { id: "open-source", label: "Open Source", path: "/open-source/" },
  { id: "news-insights", label: "News & Insights", path: "/news-insights/" },
  { id: "product-news", label: "Product news", path: "/news-insights/product-news/" },
  { id: "company-news", label: "Company news", path: "/news-insights/company-news/" },
] as const;

export type GitHubBlogTopicId = (typeof GITHUB_BLOG_TOPICS)[number]["id"];

export function getGitHubBlogTopic(value: string) {
  return GITHUB_BLOG_TOPICS.find((topic) => topic.id === value) ?? null;
}

export function getGitHubBlogTopics(articleUrl: string): string[] {
  try {
    const url = new URL(articleUrl);
    if (url.hostname !== "github.blog" && url.hostname !== "blog.github.com") return [];
    const path = url.pathname.toLowerCase();
    return GITHUB_BLOG_TOPICS
      .filter((topic) => path.startsWith(topic.path))
      .map((topic) => topic.label);
  } catch {
    return [];
  }
}

export function isGitHubBlogFeedUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const isGitHubBlogHost = url.hostname === "github.blog" || url.hostname === "blog.github.com";
    return isGitHubBlogHost && url.pathname.replace(/\/+$/, "").endsWith("/feed");
  } catch {
    return false;
  }
}
