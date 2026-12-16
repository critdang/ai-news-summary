import { fetchGitHubRepositoryMetadata } from "@/lib/githubRssEnrichment";
import { fetchGitHubTrendingRepositoryDetails } from "@/lib/githubTrendingRss";
import { authenticatedUser } from "@/lib/api-auth";
import { GET } from "../route";

jest.mock("@/lib/githubRssEnrichment", () => ({
  fetchGitHubRepositoryMetadata: jest.fn(),
}));
jest.mock("@/lib/githubTrendingRss", () => ({
  ...jest.requireActual("@/lib/githubTrendingRss"),
  fetchGitHubTrendingRepositoryDetails: jest.fn(),
}));
jest.mock("@/lib/api-auth", () => ({
  authenticatedUser: jest.fn().mockResolvedValue({ userId: "user-1" }),
}));

const mockFetchMetadata = fetchGitHubRepositoryMetadata as jest.Mock;
const mockFetchDetails = fetchGitHubTrendingRepositoryDetails as jest.Mock;
const mockAuthenticatedUser = authenticatedUser as jest.Mock;

describe("GET /api/projects/trending/repository", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthenticatedUser.mockResolvedValue({ userId: "user-1" });
    mockFetchMetadata.mockResolvedValue({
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
      updatedAt: new Date("2026-12-15T10:20:30Z"),
    });
    mockFetchDetails.mockResolvedValue({
      overview: "A short README overview",
      summary: "A short RSS description",
      imageUrl: "https://github.com/owner/repo/raw/main/logo.png",
      imageAlt: "Repository logo",
      publishedAt: null,
      generatedAt: "2026-12-15T20:15:56Z",
    });
  });

  it("returns a bounded overview, normalized image, and GitHub metadata", async () => {
    const response = await GET(new Request(
      "http://localhost/api/projects/trending/repository?fullName=owner%2Frepo&period=weekly&language=python&spokenLanguage=en",
    ));

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data).toMatchObject({
      overview: "A short README overview",
      summary: "A short RSS description",
      imageUrl: "https://github.com/owner/repo/raw/main/logo.png",
      metadata: {
        description: "A useful repository",
        stars: 12,
        forks: 3,
        language: "TypeScript",
        topics: ["news"],
        license: "MIT",
        ownerLogin: "owner",
        ownerAvatarUrl: "https://avatars.githubusercontent.com/u/42?v=4",
      },
    });
    expect(payload.data.metadata.updatedAt).toBe("2026-12-15T10:20:30.000Z");
    expect(mockFetchDetails).toHaveBeenCalledWith(
      { period: "weekly", language: "python", spokenLanguage: "en" },
      "owner/repo",
    );
    expect(mockFetchMetadata).toHaveBeenCalledWith("owner/repo");
  });

  it("rejects malformed repository names and feed selections", async () => {
    for (const query of [
      "fullName=evil.com%2F..%2Fsecret&period=daily&language=all&spokenLanguage=any",
      "fullName=owner%2Frepo&period=quarterly&language=all&spokenLanguage=any",
    ]) {
      const response = await GET(new Request(
        `http://localhost/api/projects/trending/repository?${query}`,
      ));

      expect(response.status).toBe(400);
    }

    expect(mockFetchDetails).not.toHaveBeenCalled();
    expect(mockFetchMetadata).not.toHaveBeenCalled();
  });

  it("requires authentication before loading repository details", async () => {
    mockAuthenticatedUser.mockResolvedValue({
      response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    });

    const response = await GET(new Request(
      "http://localhost/api/projects/trending/repository?fullName=owner%2Frepo&period=daily&language=all&spokenLanguage=any",
    ));

    expect(response.status).toBe(401);
    expect(mockFetchDetails).not.toHaveBeenCalled();
    expect(mockFetchMetadata).not.toHaveBeenCalled();
  });
});
