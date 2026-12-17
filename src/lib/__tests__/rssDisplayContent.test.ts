jest.mock("isomorphic-dompurify", () => ({
  __esModule: true,
  default: { sanitize: (content: string) => content },
}));

import { githubRepositoryAvatarUrl, normalizeRssImageUrl, rssImageUrl } from "@/lib/rss/imageUrl";
import { shouldAutoLoadFullArticle } from "@/lib/rss/displayContent";

describe("short RSS previews", () => {
  it("requests the publisher article for short or missing previews", () => {
    expect(shouldAutoLoadFullArticle(null, "<p>Brief teaser.</p>")).toBe(true);
    expect(shouldAutoLoadFullArticle(null, null)).toBe(true);
  });

  it("keeps a sufficiently detailed RSS preview without an extra fetch", () => {
    const detailedPreview = `<p>${"A detailed publisher preview. ".repeat(10)}</p>`;
    expect(shouldAutoLoadFullArticle(null, detailedPreview)).toBe(false);
    expect(shouldAutoLoadFullArticle(detailedPreview, "<p>Brief teaser.</p>")).toBe(false);
  });
});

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
