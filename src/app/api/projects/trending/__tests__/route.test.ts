import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/api-auth";
import { fetchGitHubTrending } from "@/lib/githubTrendingRss";
import { GET } from "../route";

jest.mock("@/lib/api-auth", () => ({ authenticatedUser: jest.fn() }));
jest.mock("@/lib/githubTrendingRss", () => ({
  fetchGitHubTrending: jest.fn(),
  githubTrendingSelectionSchema: jest.requireActual("@/lib/githubTrendingRss").githubTrendingSelectionSchema,
  InvalidTrendingSelectionError: jest.requireActual("@/lib/githubTrendingRss").InvalidTrendingSelectionError,
}));

const mockAuthenticatedUser = authenticatedUser as jest.Mock;
const mockFetchGitHubTrending = fetchGitHubTrending as jest.Mock;

describe("GET /api/projects/trending", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthenticatedUser.mockResolvedValue({ userId: "user-1", response: null });
    mockFetchGitHubTrending.mockResolvedValue({ data: [], languages: [] });
  });

  it("requires authentication", async () => {
    const unauthorized = NextResponse.json({ error: "Authentication required" }, { status: 401 });
    mockAuthenticatedUser.mockResolvedValueOnce({ userId: null, response: unauthorized });

    const response = await GET(new Request("http://localhost/api/projects/trending"));

    expect(response.status).toBe(401);
    expect(mockFetchGitHubTrending).not.toHaveBeenCalled();
  });

  it("rejects unsupported query options", async () => {
    const response = await GET(new Request("http://localhost/api/projects/trending?period=yearly"));

    expect(response.status).toBe(400);
    expect(mockFetchGitHubTrending).not.toHaveBeenCalled();
  });

  it("uses validated feed selections", async () => {
    const response = await GET(new Request(
      "http://localhost/api/projects/trending?period=weekly&language=python&spokenLanguage=en",
    ));

    expect(response.status).toBe(200);
    expect(mockFetchGitHubTrending).toHaveBeenCalledWith({
      period: "weekly",
      language: "python",
      spokenLanguage: "en",
    });
  });
});
