import { parseFeed } from "@/lib/rss/parser";
import { safeFetchText } from "@/lib/utils/safe-fetch";

jest.mock("../utils/safe-fetch.ts", () => ({
  safeFetchText: jest.fn(),
}));

const mockSafeFetchText = safeFetchText as jest.Mock;

function feedWithImage(imageMarkup: string): string {
  return `<?xml version="1.0"?>
    <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
      <channel>
        <title>GitHub Blog</title>
        <link>https://blog.github.com/</link>
        <item>
          <title>Image article</title>
          <link>https://blog.github.com/article/</link>
          <content:encoded><![CDATA[${imageMarkup}]]></content:encoded>
        </item>
      </channel>
    </rss>`;
}

describe("parseFeed image URLs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("resolves relative RSS images against the article URL", async () => {
    mockSafeFetchText.mockResolvedValue({ text: feedWithImage('<img src="/media/cover.png">') });

    const feed = await parseFeed("https://blog.github.com/feed/");

    expect(feed.items[0].imageUrl).toBe("https://blog.github.com/media/cover.png");
  });

  it("rejects unsafe RSS image protocols", async () => {
    mockSafeFetchText.mockResolvedValue({ text: feedWithImage('<img src="javascript:alert(1)">') });

    const feed = await parseFeed("https://blog.github.com/feed/");

    expect(feed.items[0].imageUrl).toBeNull();
  });
});
