import { ApiError, apiErrorResponse, getTokenSnapshot } from "../../../lib/coingecko.ts";
import { getSecurityAudit, isSolanaAddress } from "../../../lib/solana.ts";
import { checkRateLimit } from "../../../lib/rate-limit.ts";
import type { ExitQuote } from "../../../types/game";

export const runtime = "nodejs";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export async function GET(request: Request) {
  const limited = checkRateLimit(request, "quote");
  if (limited) return limited;
  try {
    const params = new URL(request.url).searchParams;
    const mint = params.get("mint");
    const usd = Number(params.get("usd"));
    if (
      !isSolanaAddress(mint) ||
      mint === USDC ||
      params.getAll("mint").length !== 1 ||
      params.getAll("usd").length !== 1 ||
      !Number.isInteger(usd) ||
      usd < 100 ||
      usd > 25000
    ) {
      throw new ApiError("QUOTE_UNAVAILABLE", 400, "Choose a token other than USDC and a supported amount.");
    }
    const [{ priceUsd }, audit] = await Promise.all([getTokenSnapshot(mint), getSecurityAudit(mint)]);
    const noQuote = new ApiError("QUOTE_UNAVAILABLE", 422, "No live route is available for this token and size.");
    if (!priceUsd || audit.decimals === null || audit.extensions?.nonTransferable) throw noQuote;
    const scale = 10 ** audit.decimals;
    // Use decimal arithmetic to floor the quoted sell amount to raw mint units.
    const [coefficient, exponent] = priceUsd.toExponential().split("e");
    const digits = coefficient.replace(".", "");
    const power = audit.decimals + digits.length - 1 - Number(exponent);
    if (power < 0) throw noQuote;
    const raw = (BigInt(usd) * BigInt(10) ** BigInt(power)) / BigInt(digits);
    if (raw < BigInt(1) || raw > BigInt("18446744073709551615")) throw noQuote;
    const amount = raw.toString();
    // Omitting taker requests a price only. Do not send a wallet or return a transaction.
    const query = new URLSearchParams({ inputMint: mint, outputMint: USDC, amount });
    const key = process.env.JUPITER_API_KEY?.trim();
    const res = await fetch("https://api.jup.ag/swap/v2/order?" + query, {
      headers: key ? { "x-api-key": key } : {},
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5500),
    }).catch(() => null);
    if (!res) throw new ApiError("QUOTE_UNAVAILABLE", 504, "Jupiter did not respond. Retry the quote.");
    if (res.status === 429) throw new ApiError("UPSTREAM_RATE_LIMIT", 429, "Jupiter is busy. Retry in a moment.");
    if (!res.ok) throw noQuote;
    const q = await res.json().catch(() => null);
    if (!q || q.errorCode || !q.outAmount) throw noQuote;
    const usdc = Number(q.outAmount) / 1e6;
    if (
      q.inputMint !== mint ||
      q.outputMint !== USDC ||
      q.inAmount !== amount ||
      typeof q.outAmount !== "string" ||
      !/^\d{1,20}$/.test(q.outAmount) ||
      !(usdc > 0)
    ) {
      throw new ApiError("UPSTREAM_BAD_RESPONSE", 502, "Could not match this route to your request.");
    }
    const quote: ExitQuote = {
      inputTokens: Number(raw) / scale,
      usdc,
      priceImpact: Number.isFinite(q.priceImpact) ? q.priceImpact : null,
      fetchedAt: new Date().toISOString(),
    };
    return Response.json(quote, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
