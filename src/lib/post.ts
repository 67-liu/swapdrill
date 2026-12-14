import "server-only";
import { ApiError, apiErrorResponse } from "./coingecko.ts";
import { checkRateLimit } from "./rate-limit.ts";

export async function postJSON(
  request: Request,
  route: "answer" | "verify" | "study",
  handle: (input: Record<string, unknown>) => unknown,
) {
  const limited = checkRateLimit(request, route);
  if (limited) return limited;
  const invalid = new ApiError(
    route === "study" ? "INVALID_STUDY" : route === "answer" ? "INVALID_ANSWER" : "INVALID_PROOF",
    400,
    "Invalid request.",
  );
  try {
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json" || !request.body) throw invalid;
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 4096) {
        void reader.cancel();
        throw invalid;
      }
      chunks.push(value);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw invalid;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid;
    return Response.json(await handle(body), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
