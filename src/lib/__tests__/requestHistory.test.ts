import { withRequestHistory } from "@/lib/requestHistory";
import { historyMessage } from "@/lib/requestHistoryStore";
import { prisma } from "@/lib/prisma";

jest.mock("@/auth", () => ({ requireUserId: jest.fn().mockResolvedValue("user-1") }));
jest.mock("@/lib/prisma", () => ({ prisma: { apiRequestHistory: { create: jest.fn().mockResolvedValue({}) } } }));

const create = (prisma as unknown as { apiRequestHistory: { create: jest.Mock } }).apiRequestHistory.create;

beforeEach(() => jest.clearAllMocks());

it("records a failed response without consuming it", async () => {
  const handler = withRequestHistory("GET", "/api/example", async () => Response.json({ error: "Feed timed out" }, { status: 502 }));
  const response = await handler();
  expect(await response.json()).toEqual({ error: "Feed timed out" });
  expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({
    userId: "user-1", route: "/api/example", outcome: "failed", statusCode: 502, message: "Feed timed out",
  }) });
});

it("records incomplete briefings as partial", async () => {
  const handler = withRequestHistory("POST", "/api/briefing", async () => Response.json({ truncated: true, omitted: 3 }));
  await handler();
  expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ outcome: "partial", message: "3 articles could not be summarized." }) });
});

it("removes common credentials and URLs from diagnostic messages", () => {
  expect(historyMessage("Bearer abc https://example.com/?key=x gsk_example")).toBe("[credential] [URL] [credential]");
});
