import { apiErrorResponse } from "../../../lib/coingecko.ts";
import { checkRateLimit } from "../../../lib/rate-limit.ts";
import { skillList } from "../../../lib/training.ts";
import { getPractice } from "../../../lib/scoring.ts";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const limited = checkRateLimit(request, "practice");
  if (limited) return limited;
  try {
    const focus = new URL(request.url).searchParams.get("focus");
    return Response.json(await getPractice(skillList.find((s) => s === focus)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
