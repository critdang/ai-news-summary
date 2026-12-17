import { safeFetchText } from "@/lib/utils/safe-fetch";
import { validateFeedUrl } from "@/lib/utils/url-validator";
import { extractArticleImages, scrapeFullText } from "@/lib/rss/scraper";

jest.mock("@/lib/utils/safe-fetch", () => ({
  safeFetchText: jest.fn(),
}));

jest.mock("@/lib/utils/url-validator", () => ({
  validateFeedUrl: jest.fn(() => ({ valid: true })),
}));

const mockSafeFetchText = safeFetchText as jest.Mock;
const mockValidateFeedUrl = validateFeedUrl as jest.Mock;

describe("publisher article extraction", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockValidateFeedUrl.mockReturnValue({ valid: true });
  });

  it("removes video prompts and related-story cards while keeping story photos", async () => {
    mockSafeFetchText.mockResolvedValue({
      contentType: "text/html; charset=utf-8",
      text: [
        "<html><article>",
        "<p>The court announced a decision after a lengthy hearing involving several parties.</p>",
        "<p>The ruling sets out the timeline, evidence considered by the judge, and the next steps for the case.</p>",
        "<figure><img src='/images/story.jpg' alt='The courthouse'><figcaption>The courthouse after the hearing.</figcaption></figure>",
        "<p>WATCH THE VIDEO ABOVE: A reporter explains the case.</p>",
        "<p>Know the news with the 7NEWS app: Download today.</p>",
        "<div class='StyledInlineContentCardsContainer'><a href='/unrelated'><img src='/images/related.jpg'><p>Unrelated recommended story</p></a></div>",
        "<h2>Other latest in videos</h2>",
        "<figure><img src='/images/relevant-video.jpg' alt='Queensland Health has launched an independent review after an ID error at Logan Hospital led to the wrong body being buried.'><figcaption>1:03</figcaption></figure>",
        "<figure><img src='/images/unrelated-video.jpg' alt='A man has been shot dead by police after taking a woman hostage in Toowoomba.'><figcaption>0:37</figcaption></figure>",
        "<figure><img src='/images/another-video.jpg' alt='Former Bachelor Sam Wood has pleaded guilty to domestic violence charges.'><figcaption>2:22</figcaption></figure>",
        "<figure><img src='/images/unrelated-still.jpg' alt='Former Bachelor Sam Wood has pleaded guilty to domestic violence charges.'></figure>",
        "<figure><img src='https://static.ffx.io/images/w_40%2Ch_40%2Cc_fill/g_auto:faces/angelica.jpg' alt='Angelica Snowden'></figure>",
        "</article></html>",
      ].join(""),
    });

    const content = await scrapeFullText("https://news.example/article");

    expect(content).toContain("The court announced a decision");
    expect(content).not.toContain("WATCH THE VIDEO ABOVE");
    expect(content).not.toContain("Know the news");
    expect(content).not.toContain("Unrelated recommended story");
    expect(extractArticleImages(
      content,
      "https://news.example/article",
      "Queensland Health has launched a review after an ID error at Logan Hospital.",
    )).toEqual([
      {
        url: "https://news.example/images/story.jpg",
        alt: "The courthouse",
        caption: "The courthouse after the hearing.",
      },
      {
        url: "https://news.example/images/relevant-video.jpg",
        alt: "Queensland Health has launched an independent review after an ID error at Logan Hospital led to the wrong body being buried.",
        caption: "",
      },
    ]);
  });

  it("returns no images for invalid publisher image URLs", () => {
    mockValidateFeedUrl.mockReturnValue({ valid: false });

    expect(extractArticleImages(
      '<figure><img src="http://127.0.0.1/private.png" alt="Private"></figure>',
      "https://news.example/article",
    )).toEqual([]);
  });
});
