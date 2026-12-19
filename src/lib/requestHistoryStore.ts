export type RequestOutcome = "success" | "partial" | "failed" | "skipped";

export type RequestHistoryEntry = {
  userId: string;
  method: string;
  route: string;
  outcome: RequestOutcome;
  statusCode?: number;
  durationMs: number;
  message?: string;
};

// History is operational metadata only. Never pass request bodies or headers here.
export function historyMessage(message: string): string {
  return message
    .replace(/https?:\/\/\S+/gi, "[URL]")
    .replace(/\bBearer\s+\S+/gi, "[credential]")
    .replace(/\b(?:sk-|gsk_|AIza)[\w-]+/g, "[credential]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 300);
}

export async function writeRequestHistory(entry: RequestHistoryEntry): Promise<void> {
  try {
    const { prisma } = await import("./prisma.ts");
    await prisma.apiRequestHistory.create({
      data: {
        ...entry,
        durationMs: Math.max(0, Math.min(2_147_483_647, Math.round(entry.durationMs))),
        message: entry.message ? historyMessage(entry.message) : null,
      },
    });
  } catch {
    // History storage must never prevent the requested operation from completing.
    console.warn("[request-history] Could not save an entry.");
  }
}
