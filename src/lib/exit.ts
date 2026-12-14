import type { ExitQuote } from "../types/game";

export const QUOTE_LIFETIME = 30_000;
export const EXAMPLE_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

export function sizePair(usd: number): [number, number] {
  return [100, usd === 100 ? 1_000 : usd];
}

export function sizeShare(usd: number, reserves: number | null) {
  return reserves && reserves > 0 && Number.isFinite(reserves) ? (usd / reserves) * 100 : null;
}

/** Compare output per token. Mint rounding can change the ratio between the actual inputs. */
export function compareRates(small: ExitQuote | null, large: ExitQuote | null) {
  if (
    !small ||
    !large ||
    small.referencePriceUsd !== large.referencePriceUsd ||
    ![small.inputTokens, large.inputTokens, small.usdc, large.usdc, small.referencePriceUsd].every(
      (value) => Number.isFinite(value) && value > 0,
    ) ||
    large.inputTokens <= small.inputTokens
  )
    return null;
  const gap = Math.abs(Date.parse(large.fetchedAt) - Date.parse(small.fetchedAt));
  if (!Number.isFinite(gap) || gap >= QUOTE_LIFETIME) return null;
  const expected = small.usdc * (large.inputTokens / small.inputTokens);
  const difference = large.usdc - expected;
  const percent = (difference / expected) * 100;
  return Number.isFinite(percent) ? { expected, difference, percent } : null;
}
