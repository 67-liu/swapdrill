import { ApiError, apiErrorResponse } from "../../../lib/coingecko.ts";
import { checkRateLimit } from "../../../lib/rate-limit.ts";
import { inspectToken } from "../../../lib/scoring.ts";
import { isSolanaAddress } from "../../../lib/solana.ts";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const limited = checkRateLimit(request, "inspect");
  if (limited) return limited;
  try {
    const mints = new URL(request.url).searchParams.getAll("mint");
    const mint = mints[0];
    if (mints.length !== 1 || !isSolanaAddress(mint)) {
      throw new ApiError("INVALID_MINT", 400, "Provide one valid base58 Solana mint address.");
    }
    return Response.json(await inspectToken(mint), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
