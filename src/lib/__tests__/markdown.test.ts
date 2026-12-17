import DOMPurify from "isomorphic-dompurify";
import { marked } from "marked";
import { renderMarkdown } from "@/lib/markdown";

jest.mock("marked", () => ({
  marked: { parse: jest.fn(() => "<table><thead><tr><th>Title</th></tr></thead></table>") },
}));

jest.mock("isomorphic-dompurify", () => ({
  __esModule: true,
  default: { sanitize: jest.fn((html: string) => html) },
}));

describe("renderMarkdown", () => {
  it("parses GFM and allows sanitized table markup", () => {
    const markdown = "| Title |\n| --- |\n| Story |";

    expect(renderMarkdown(markdown)).toContain("<table>");
    expect(marked.parse).toHaveBeenCalledWith(markdown, {
      async: false,
      breaks: true,
      gfm: true,
    });
    expect(DOMPurify.sanitize).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        ALLOWED_TAGS: expect.arrayContaining(["table", "thead", "tbody", "tr", "th", "td"]),
      })
    );
  });
});
