import { apiErrorResponse } from "../../../lib/coingecko.ts";
import { checkRateLimit } from "../../../lib/rate-limit.ts";
import { getDailyChallenge } from "../../../lib/scoring.ts";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const limited = checkRateLimit(request, "daily-challenge");
  if (limited) return limited;
  try {
    return Response.json(await getDailyChallenge(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
