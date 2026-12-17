import { parseFeed } from "@/lib/rss/parser";
import { safeFetchText } from "@/lib/utils/safe-fetch";
import {
  extractGitHubRepositoryOverview,
  fetchGitHubTrendingRepositoryDetails,
  fetchGitHubTrending,
  githubTrendingSelectionSchema,
  InvalidTrendingSelectionError,
} from "@/lib/githubTrendingRss";

jest.mock("@/lib/rss/parser", () => ({ parseFeed: jest.fn() }));
jest.mock("@/lib/utils/safe-fetch", () => ({ safeFetchText: jest.fn() }));

const mockParseFeed = parseFeed as jest.Mock;
const mockSafeFetchText = safeFetchText as jest.Mock;

describe("GitHub Trending RSS", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSafeFetchText.mockResolvedValue({
      text: JSON.stringify({
        generatedAt: "2026-12-15T20:15:56Z",
        languages: [
          { displayName: "All Languages", slug: "all", feeds: { daily: "daily/all.xml", weekly: "weekly/all.xml", monthly: "monthly/all.xml" } },
          { displayName: "Python", slug: "python", feeds: { daily: "daily/python.xml", weekly: "weekly/python.xml", monthly: "monthly/python.xml" } },
          { displayName: "Cap'n Proto", slug: "cap'n-proto", feeds: { daily: "daily/cap'n-proto.xml", weekly: "weekly/cap'n-proto.xml", monthly: "monthly/cap'n-proto.xml" } },
        ],
      }),
    });
    mockParseFeed.mockResolvedValue({
      items: [
        {
          url: "https://github.com/owner/project",
          summary: "Project description",
          content: '<h1>Project</h1><p><img src="https://raw.githubusercontent.com/owner/project/main/logo.png" alt="Project logo"></p>',
        },
        { url: "https://example.com/not-a-repository", summary: "Not GitHub" },
        { url: "https://github.com/owner/project/tree/main", summary: "Not a repository root" },
        { url: "https://github.com/OWNER/PROJECT?utm_source=feed", summary: "Duplicate" },
        { url: "https://github.com/owner/second-project/", summary: "Second project" },
      ],
    });
  });

  it("loads the selected period/language feed and keeps only unique GitHub repositories", async () => {
    const result = await fetchGitHubTrending({
      period: "weekly",
      language: "cap'n-proto",
      spokenLanguage: "en",
    });

    expect(mockSafeFetchText).toHaveBeenCalledWith(
      "https://mshibanami.github.io/GitHubTrendingRSS/feed-manifest.json",
      expect.objectContaining({ maxBytes: 1_000_000 }),
    );
    expect(mockParseFeed).toHaveBeenCalledWith(
      "https://mshibanami.github.io/GitHubTrendingRSS/en/weekly/cap'n-proto.xml",
    );
    expect(result.data).toEqual([
      {
        id: "https://github.com/owner/project",
        fullName: "owner/project",
        canonicalUrl: "https://github.com/owner/project",
        description: "Project description",
        imageUrl: "https://raw.githubusercontent.com/owner/project/main/logo.png",
        imageAlt: "Project logo",
        ownerAvatarUrl: "https://github.com/owner.png?size=256",
        rank: 1,
      },
      {
        id: "https://github.com/owner/second-project",
        fullName: "owner/second-project",
        canonicalUrl: "https://github.com/owner/second-project",
        description: "Second project",
        imageUrl: "https://github.com/owner.png?size=256",
        imageAlt: "GitHub avatar for owner",
        ownerAvatarUrl: "https://github.com/owner.png?size=256",
        rank: 2,
      },
    ]);
    expect(result.languages).toEqual([
      { displayName: "All Languages", slug: "all" },
      { displayName: "Python", slug: "python" },
      { displayName: "Cap'n Proto", slug: "cap'n-proto" },
    ]);
  });

  it("extracts a bounded README overview and resolves its representative image", async () => {
    const publishedAt = new Date("2026-12-15T10:20:30Z");
    mockParseFeed.mockResolvedValue({
      items: [{
        url: "https://github.com/owner/project",
        summary: "Project description",
        content: [
          "<h1>Project Name</h1>",
          "<p>A concise explanation of this project.</p>",
          '<p><img src="http://127.0.0.1/internal.png" alt="Local image"></p>',
          '<p><img src="/owner/project/raw/main/assets/logo.png" alt="Project logo"></p>',
          "<h2>Installation</h2>",
          "<pre><code>do-not-show-this-command</code></pre>",
          "<p>Do not show setup instructions after the heading.</p>",
        ].join(""),
        publishedAt,
      }],
    });

    await expect(fetchGitHubTrendingRepositoryDetails({
      period: "daily",
      language: "all",
      spokenLanguage: "any",
    }, "owner/project")).resolves.toEqual({
      overview: "Project Name A concise explanation of this project.",
      summary: "Project description",
      imageUrl: "https://github.com/owner/project/raw/main/assets/logo.png",
      imageAlt: "Project logo",
      publishedAt: publishedAt.toISOString(),
      generatedAt: "2026-12-15T20:15:56Z",
    });
  });

  it("extracts a fuller nested README introduction without setup instructions", () => {
    const overview = extractGitHubRepositoryOverview([
      '<div class="markdown-body">',
      "<h1>QM</h1>",
      "<p><a>Quickstart</a> · <a>How it works</a> · <a>Security</a> · <a>Customize</a> · <a>Contribute</a> · <a>Docs</a></p>",
      "<p>A multiplayer agent harness for teams in Slack and on the web.</p>",
      "<p>Self-host always-on agents in your own cloud, with your own model keys.</p>",
      "<p>Teammates message QM in Slack or the web app to run code, query connected tools, publish internal web apps, and automate scheduled work. Each person gets an isolated scope with a sandbox and Postgres keeps conversation state.</p>",
      "<p>Unlike vendor-hosted agents, this runs in your own infrastructure.</p>",
      "<h2>Installation</h2>",
      "<p>Do not include setup steps.</p>",
      "</div>",
    ].join(""), "owner/project");

    expect(overview).toEqual({
      whatItIs: "A multiplayer agent harness for teams in Slack and on the web.",
      whatItDoes: "Teammates message QM in Slack or the web app to run code, query connected tools, publish internal web apps, and automate scheduled work.",
      howItWorks: "Self-host always-on agents in your own cloud, with your own model keys.\n\nEach person gets an isolated scope with a sandbox and Postgres keeps conversation state.",
    });
  });

  it("allows All News to use longer READMEs while keeping Discover overviews unchanged", async () => {
    mockParseFeed.mockResolvedValue({
      items: [{
        url: "https://github.com/owner/project",
        content: `<p>${"Project overview. ".repeat(300)}</p>`,
      }],
    });

    const details = await fetchGitHubTrendingRepositoryDetails({
      period: "daily",
      language: "all",
      spokenLanguage: "any",
    }, "owner/project");

    expect(details?.overview?.length).toBeLessThanOrEqual(2_500);

    const longReadme = [
      `<p>A project for teams ${"intro ".repeat(200)}</p>`,
      `<p>It lets teams manage and automate workflows ${"feature ".repeat(300)}</p>`,
      `<p>It runs in your own cloud with your model keys ${"operation ".repeat(450)}</p>`,
    ].join("");
    const articleOverview = extractGitHubRepositoryOverview(longReadme, "owner/project");
    expect(JSON.stringify(articleOverview).length).toBeGreaterThan(2_500);
    expect(JSON.stringify(articleOverview).length).toBeLessThanOrEqual(6_000);
  });

  it("accepts punctuation used by upstream language slugs", () => {
    for (const language of ["cap'n-proto", "f*", "graphviz-(dot)", "pro*c", "ren'py"]) {
      expect(githubTrendingSelectionSchema.safeParse({
        period: "daily",
        language,
        spokenLanguage: "any",
      }).success).toBe(true);
    }
  });

  it("rejects languages that are not in the upstream manifest", async () => {
    await expect(fetchGitHubTrending({
      period: "daily",
      language: "not-a-language",
      spokenLanguage: "any",
    })).rejects.toBeInstanceOf(InvalidTrendingSelectionError);
    expect(mockParseFeed).not.toHaveBeenCalled();
  });
});
