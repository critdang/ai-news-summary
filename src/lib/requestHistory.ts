import { historyMessage, writeRequestHistory } from "./requestHistoryStore";

async function currentUser(): Promise<string | null> {
  try {
    const { requireUserId } = await import("@/auth");
    return await requireUserId();
  } catch {
    return null;
  }
}

export function withRequestHistory<T extends (...args: never[]) => Promise<Response>>(
  method: string,
  route: string,
  handler: T,
): (...args: Parameters<T>) => Promise<Response> {
  return async (...args: Parameters<T>) => {
    const started = Date.now();
    let response: Response;
    try {
      response = await handler(...args);
    } catch (error) {
      const userId = await currentUser();
      if (userId) await writeRequestHistory({
        userId, method, route, outcome: "failed", durationMs: Date.now() - started,
        message: error instanceof Error ? historyMessage(error.message) : "Unhandled request error",
      });
      throw error;
    }
    const durationMs = Date.now() - started;
    const userId = await currentUser();
    if (userId) {
      let message: string | undefined;
      let partial = false;
      if (response.status >= 400 || route === "/api/briefing") {
        try {
          const body: unknown = await response.clone().json();
          if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
            message = historyMessage(body.error);
          }
          if (body && typeof body === "object" && "truncated" in body && body.truncated === true) {
            partial = true;
            const omitted = "omitted" in body && typeof body.omitted === "number" ? body.omitted : 0;
            message ??= `${omitted} articles could not be summarized.`;
          }
        } catch { /* A status code still records non-JSON errors. */ }
        if (response.status >= 400) message ??= `HTTP ${response.status}`;
      }
      await writeRequestHistory({ userId, method, route, durationMs, statusCode: response.status,
        outcome: response.status >= 400 ? "failed" : partial ? "partial" : "success", message });
    }
    return response;
  };
}
