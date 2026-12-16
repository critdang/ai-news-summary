import { extractGitHubRepository, fetchGitHubRepositoryMetadata } from "../githubRssEnrichment";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("extractGitHubRepository", () => {
  it("uses a repository URL from an RSS item", () => {
    expect(extractGitHubRepository("https://github.com/vercel/next.js/releases/tag/v16.0.0")).toBe("vercel/next.js");
  });

  it("finds a repository URL embedded in RSS HTML", () => {
    expect(extractGitHubRepository('<a href="https://github.com/openai/openai-node">OpenAI Node</a>')).toBe("openai/openai-node");
  });

  it("does not treat GitHub navigation pages as repositories", () => {
    expect(extractGitHubRepository("https://github.com/trending")).toBeNull();
  });
});

describe("fetchGitHubRepositoryMetadata", () => {
  it("parses a repository's last-updated date", async () => {
    const updatedAt = "2026-12-15T10:20:30Z";
    (globalThis.fetch as jest.Mock) = jest.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: async () => ({
        full_name: "owner/repo",
        description: "A useful repository",
        homepage: "https://example.com/",
        language: "TypeScript",
        stargazers_count: 12,
        forks_count: 3,
        topics: ["news"],
        license: { spdx_id: "MIT" },
        owner: { login: "owner", avatar_url: "https://avatars.githubusercontent.com/u/42?v=4" },
        updated_at: updatedAt,
      }),
    } as Response);

    await expect(fetchGitHubRepositoryMetadata("owner/repo")).resolves.toMatchObject({
      fullName: "owner/repo",
      description: "A useful repository",
      homepage: "https://example.com/",
      language: "TypeScript",
      stars: 12,
      forks: 3,
      topics: ["news"],
      license: "MIT",
      ownerLogin: "owner",
      ownerAvatarUrl: "https://avatars.githubusercontent.com/u/42?v=4",
      updatedAt: new Date(updatedAt),
    });
  });

  it("ignores an invalid repository update date", async () => {
    (globalThis.fetch as jest.Mock) = jest.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      json: async () => ({ full_name: "owner/repo", updated_at: "not-a-date" }),
    } as Response);

    await expect(fetchGitHubRepositoryMetadata("owner/repo")).resolves.toMatchObject({
      updatedAt: null,
    });
  });
});
