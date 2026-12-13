import "server-only";

import type { ApiErrorCode, ApiErrorResponse, TokenInfoMetadata } from "@/types/game";
import { APP_NAME } from "./brand.ts";
import { isSolanaAddress } from "./solana.ts";

const SOLANA_PATH = "/onchain/networks/solana";
const CACHE_TTL_MS = 5 * 60_000;
const TOKEN_NOT_FOUND_TTL_MS = 45_000;
const MAX_CACHE_ENTRIES = 256;
const REQUEST_TIMEOUT_MS = 7_000;
const ENRICHMENT_TIMEOUT_MS = 4_000;
const DEFAULT_BASE = "https://pro-api.coingecko.com/api/v3";
const SOLANA_INCINERATOR = "1nc1nerator11111111111111111111111111111111";

type JsonObject = Record<string, unknown>;

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export interface PoolSnapshot {
  address: string;
  createdAtMs: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  priceChange24hPct: number | null;
  buys24h: number | null;
  sells24h: number | null;
  volume1hUsd: number | null;
  volume6hUsd: number | null;
  volume24hUsd: number | null;
}

export interface DiscoveryPool extends PoolSnapshot {
  mint: string;
  name: string;
  symbol: string;
  dex: string;
  priceUsd: number | null;
}

export interface TokenSnapshot {
  observedAtMs: number;
  mint: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  topPool: PoolSnapshot | null;
}

type CachedResult = { value: unknown } | { error: ApiError };

const cache = new Map<string, CachedResult & { expiresAt: number }>();
const inFlight = new Map<string, Promise<unknown>>();

function field(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
    value = (value as JsonObject)[key];
  }
  return value;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

function numeric(value: unknown, minimum = 0): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= minimum ? number : null;
}

function count(value: unknown): number | null {
  const number = numeric(value);
  return number !== null && Number.isSafeInteger(number) ? number : null;
}

function config() {
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key || key === "your_key_here") {
    throw new ApiError("COINGECKO_CONFIG", 503, "Set a CoinGecko API key on the server.");
  }
  const base = (process.env.COINGECKO_API_BASE?.trim() || DEFAULT_BASE).replace(/\/+$/, "");
  const url = URL.canParse(base) ? new URL(base) : null;
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new ApiError("COINGECKO_CONFIG", 503, "Set a valid CoinGecko API base URL on the server.");
  }
  return { base, key, header: base.toLowerCase().includes("pro-api") ? "x-cg-pro-api-key" : "x-cg-demo-api-key" };
}

function badResponse(message: string) {
  return new ApiError("UPSTREAM_BAD_RESPONSE", 502, message);
}

async function request(path: string, tokenLookup: boolean, timeoutMs: number): Promise<unknown> {
  const { base, key, header } = config();
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${base}${SOLANA_PATH}${path}`, {
      headers: { Accept: "application/json", [header]: key },
      cache: "no-store",
      redirect: "error",
      signal,
    });
  } catch {
    if (signal.aborted) throw new ApiError("UPSTREAM_TIMEOUT", 504, "CoinGecko did not respond in time.");
    throw new ApiError("UPSTREAM_UNAVAILABLE", 502, "CoinGecko could not be reached.");
  }
  if (response.status === 404 && tokenLookup) {
    throw new ApiError("TOKEN_NOT_FOUND", 404, "CoinGecko has no data for that Solana mint.");
  }
  if (response.status === 429) {
    throw new ApiError("UPSTREAM_RATE_LIMIT", 429, "CoinGecko is rate limiting requests. Try again shortly.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new ApiError("COINGECKO_CONFIG", 503, "CoinGecko denied access. Check the server API key and plan.");
  }
  if (!response.ok) {
    throw new ApiError("UPSTREAM_UNAVAILABLE", 502, "CoinGecko could not serve the requested data.");
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    if (signal.aborted) throw new ApiError("UPSTREAM_TIMEOUT", 504, "CoinGecko did not respond in time.");
    throw badResponse("CoinGecko returned invalid JSON.");
  }
}

function cacheResult(path: string, result: CachedResult, ttlMs: number) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(path, { ...result, expiresAt: Date.now() + ttlMs });
}

function cached<T>(
  path: string,
  parse: (data: unknown) => T,
  { tokenLookup = false, timeoutMs = REQUEST_TIMEOUT_MS } = {},
): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() < hit.expiresAt) {
    return "error" in hit ? Promise.reject(hit.error) : Promise.resolve(hit.value as T);
  }
  cache.delete(path);

  const pending = inFlight.get(path);
  if (pending) return pending as Promise<T>;

  const result = request(path, tokenLookup, timeoutMs)
    .then((data) => {
      const value = parse(data);
      cacheResult(path, { value }, CACHE_TTL_MS);
      return value;
    })
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.code === "TOKEN_NOT_FOUND" && error.status === 404) {
        cacheResult(path, { error }, TOKEN_NOT_FOUND_TTL_MS);
      }
      throw error;
    })
    .finally(() => inFlight.delete(path));
  inFlight.set(path, result);
  return result;
}

function optionalEnrichment<T>(path: string, parse: (data: unknown) => T): Promise<T | null> {
  return cached(path, parse, { timeoutMs: ENRICHMENT_TIMEOUT_MS }).catch(() => null);
}

function relationshipId(resource: unknown, key: string): string | null {
  return text(field(resource, "relationships", key, "data", "id"));
}

function parsePool(resource: unknown): PoolSnapshot | null {
  const attrs = field(resource, "attributes");
  const address = field(attrs, "address");
  if (!isSolanaAddress(address)) return null;
  const createdAtMs = Date.parse(text(field(attrs, "pool_created_at")) ?? "");
  const trades = field(attrs, "transactions", "h24");
  return {
    address,
    createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : null,
    liquidityUsd: numeric(field(attrs, "reserve_in_usd")),
    fdvUsd: numeric(field(attrs, "fdv_usd")),
    priceChange24hPct: numeric(field(attrs, "price_change_percentage", "h24"), -100),
    buys24h: count(field(trades, "buys")),
    sells24h: count(field(trades, "sells")),
    volume1hUsd: numeric(field(attrs, "volume_usd", "h1")),
    volume6hUsd: numeric(field(attrs, "volume_usd", "h6")),
    volume24hUsd: numeric(field(attrs, "volume_usd", "h24")),
  };
}

export function getDiscoveryPools(feed: "trending_pools" | "new_pools", page: number) {
  return cached(`/${feed}?include=base_token,dex&page=${page}`, (body): DiscoveryPool[] => {
    const pools = field(body, "data");
    if (!Array.isArray(pools)) throw badResponse("CoinGecko returned an invalid pool feed.");
    const included = field(body, "included");
    const resourcesById = new Map<string, unknown>();
    if (Array.isArray(included)) {
      for (const resource of included) {
        const id = text(field(resource, "id"));
        if (id) resourcesById.set(id, resource);
      }
    }
    const results: DiscoveryPool[] = [];
    for (const resource of pools) {
      const pool = parsePool(resource);
      const tokenId = relationshipId(resource, "base_token");
      const dexId = relationshipId(resource, "dex");
      if (!pool || !tokenId || !dexId) continue;
      const token = field(resourcesById.get(tokenId), "attributes");
      const mint = field(token, "address");
      const name = text(field(token, "name"));
      const symbol = text(field(token, "symbol"));
      const dex = text(field(resourcesById.get(dexId), "attributes", "name")) ?? dexId;
      if (isSolanaAddress(mint) && tokenId === `solana_${mint}` && name && symbol) {
        const priceUsd = numeric(field(resource, "attributes", "base_token_price_usd"));
        results.push({ ...pool, mint, name, symbol, dex, priceUsd });
      }
    }
    if (pools.length > 0 && results.length === 0) {
      throw badResponse("CoinGecko's pool feed was missing Solana pool or token metadata.");
    }
    return results;
  });
}

export function getHourlyClosePrices(poolAddress: string) {
  return cached(`/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?limit=24&currency=usd&token=base`, (body) => {
    const rows = field(body, "data", "attributes", "ohlcv_list");
    if (!Array.isArray(rows)) throw badResponse("CoinGecko returned an invalid OHLCV response.");
    const closes = new Map<number, number>();
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const timestamp = count(row[0]);
      const close = numeric(row[4]);
      if (timestamp !== null && timestamp > 0 && close !== null && close > 0) closes.set(timestamp, close);
    }
    if (rows.length > 0 && closes.size === 0) throw badResponse("CoinGecko returned no usable OHLCV candles.");
    return [...closes]
      .sort(([a], [b]) => a - b)
      .slice(-24)
      .map(([, close]) => close);
  });
}

export function getTokenSnapshot(mint: string) {
  return cached(
    `/tokens/${encodeURIComponent(mint)}?include=top_pools`,
    (body): TokenSnapshot => {
      const token = field(body, "data");
      if (token === null || (Array.isArray(token) && token.length === 0)) {
        throw new ApiError("TOKEN_NOT_FOUND", 404, "CoinGecko has no data for that Solana mint.");
      }
      const attrs = field(token, "attributes");
      const name = text(field(attrs, "name"));
      const symbol = text(field(attrs, "symbol"));
      if (field(attrs, "address") !== mint || !name || !symbol) {
        throw badResponse("CoinGecko returned invalid token metadata.");
      }

      const poolRefs = field(token, "relationships", "top_pools", "data");
      const included = field(body, "included");
      let topPool: PoolSnapshot | null = null;
      if (Array.isArray(poolRefs) && Array.isArray(included)) {
        for (const ref of poolRefs) {
          const id = text(field(ref, "id"));
          if (!id) continue;
          const resource = included.find((item) => field(item, "id") === id);
          const pool = parsePool(resource);
          if (!pool) continue;
          const tokenId = `solana_${mint}`;
          if (relationshipId(resource, "base_token") === tokenId) {
            topPool = pool;
          } else if (relationshipId(resource, "quote_token") === tokenId) {
            // CoinGecko's pool buys and sells are from the base token's perspective.
            topPool = { ...pool, buys24h: pool.sells24h, sells24h: pool.buys24h, priceChange24hPct: null };
          }
          if (topPool) break;
        }
      }

      return {
        observedAtMs: Date.now(),
        mint,
        name,
        symbol,
        priceUsd: numeric(field(attrs, "price_usd")),
        liquidityUsd: numeric(field(attrs, "total_reserve_in_usd")),
        fdvUsd: numeric(field(attrs, "fdv_usd")),
        volume24hUsd: numeric(field(attrs, "volume_usd", "h24")),
        topPool,
      };
    },
    { tokenLookup: true },
  );
}

function percentage(value: unknown): number | null {
  const parsed = numeric(value);
  return parsed !== null && parsed <= 100 ? parsed : null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function getTokenInfo(mint: string) {
  return optionalEnrichment(`/tokens/${encodeURIComponent(mint)}/info`, (body) => {
    const attrs = field(body, "data", "attributes");
    const address = field(attrs, "address");
    if (address !== undefined && address !== mint) throw badResponse("CoinGecko returned info for a different mint.");

    const holderCount = count(field(attrs, "holders", "count"));
    const gtScore = percentage(field(attrs, "gt_score"));
    const details = field(attrs, "launchpad_details");
    const destination = field(details, "migrated_destination_pool_address");
    const launchpad = {
      graduationPct: percentage(field(details, "graduation_percentage")),
      completed: bool(field(details, "completed")),
      completedAt: text(field(details, "completed_at")),
      migratedPoolAddress: isSolanaAddress(destination) ? destination : null,
    };
    const metadata: TokenInfoMetadata = {
      description: text(field(attrs, "description")),
      coingeckoCoinId: text(field(attrs, "coingecko_coin_id")),
      gtVerified: bool(field(attrs, "gt_verified")),
      launchpad: Object.values(launchpad).some((value) => value !== null) ? launchpad : null,
    };
    const tokenInfo = Object.values(metadata).some((value) => value !== null) ? metadata : null;
    if (holderCount === null && gtScore === null && tokenInfo === null) {
      throw badResponse("CoinGecko returned no usable token info.");
    }
    return { holderCount, gtScore, tokenInfo };
  });
}

function isExcludedHolder(holder: unknown): boolean {
  const attributes = field(holder, "attributes");
  const labelFields = ["label", "labels", "type", "holder_type", "address_type", "category", "tags"];
  const excludedLabel = /\b(?:lp|pool|burn(?:ed|er)?|incinerator|vault|dead)\b/i;
  const excludedFlag = /^(?:is)?(?:lp|pool|liquiditypool|burn(?:ed|address)?|incinerator|vault|dead(?:address)?)$/i;
  return [holder, attributes].some((entry) => {
    if (field(entry, "address") === SOLANA_INCINERATOR) return true;
    const flags = field(entry, "flags");
    for (const group of [entry, flags]) {
      if (typeof group !== "object" || group === null || Array.isArray(group)) continue;
      if (
        Object.entries(group).some(
          ([name, value]) =>
            excludedFlag.test(name.replace(/[_-]/g, "")) &&
            (value === true || value === 1 || /^(?:true|yes|1)$/i.test(text(value) ?? "")),
        )
      )
        return true;
    }

    return [...labelFields.map((key) => field(entry, key)), flags].flat().some((value) => {
      const label =
        text(value) ?? text(field(value, "label")) ?? text(field(value, "name")) ?? text(field(value, "type"));
      return label !== null && excludedLabel.test(label.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " "));
    });
  });
}

export function getTop10HolderPct(mint: string) {
  return optionalEnrichment(`/tokens/${encodeURIComponent(mint)}/top_holders?holders=max`, (body) => {
    const rows = field(body, "data", "attributes", "holders");
    if (!Array.isArray(rows)) throw badResponse("CoinGecko returned an invalid top holders response.");

    const shares: number[] = [];
    for (const row of rows) {
      if (isExcludedHolder(row)) continue;
      const share = numeric(field(row, "percentage")) ?? numeric(field(row, "attributes", "percentage"));
      if (share !== null) shares.push(share);
    }
    if (shares.length === 0) throw badResponse("CoinGecko returned no usable holder percentages.");

    const total = shares
      .sort((a, b) => b - a)
      .slice(0, 10)
      .reduce((sum, share) => sum + share, 0);
    return Math.round(Math.min(total, 100) * 100) / 100;
  });
}

export function apiErrorResponse(error: unknown): Response {
  const failure =
    error instanceof ApiError
      ? error
      : new ApiError("INTERNAL_ERROR", 500, `${APP_NAME} could not complete this request.`);
  const body: ApiErrorResponse = { error: { code: failure.code, message: failure.message } };
  return Response.json(body, { status: failure.status, headers: { "Cache-Control": "no-store" } });
}
