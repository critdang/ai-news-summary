import { githubRepositoryAvatarUrl, normalizeRssImageUrl, rssImageUrl } from "@/lib/rss/imageUrl";

describe("RSS image URL extraction", () => {
  it("resolves relative images from an article and ignores brand avatars", () => {
    expect(rssImageUrl('<img src="/media/cover.png" alt="Article cover">', "https://blog.github.com/post/"))
      .toBe("https://blog.github.com/media/cover.png");
    expect(rssImageUrl('<img src="https://avatars.githubusercontent.com/u/123">', "https://github.com/post"))
      .toBeNull();
  });

  it("rejects non-public and non-HTTP image URLs", () => {
    expect(normalizeRssImageUrl("http://127.0.0.1/image.png")).toBeNull();
    expect(normalizeRssImageUrl("https://images.example.local/cover.png")).toBeNull();
    expect(normalizeRssImageUrl("javascript:alert(1)")).toBeNull();
  });

  it("uses a GitHub owner avatar only for repository URLs", () => {
    expect(githubRepositoryAvatarUrl("https://github.com/heygen-com/hyperframes"))
      .toBe("https://github.com/heygen-com.png?size=256");
    expect(githubRepositoryAvatarUrl("https://github.com/trending"))
      .toBeNull();
    expect(githubRepositoryAvatarUrl("https://example.com/owner/repository"))
      .toBeNull();
  });
});
