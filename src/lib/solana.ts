import "server-only";

import bs58 from "bs58";

import type { SecurityAudit } from "@/types/game";

const DEFAULT_RPC_URL = "https://api.mainnet-beta.solana.com";
const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
const SPL_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const REQUEST_TIMEOUT_MS = 4_000;
const CACHE_TTL_MS = 5 * 60_000;
const UNKNOWN_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 256;

const unknownAudit: Readonly<SecurityAudit> = {
  decimals: null,
  extensions: null,
  mintAuthorityRevoked: null,
  freezeAuthorityRevoked: null,
  tokenProgram: "Unknown",
};
const cache = new Map<string, { audit: SecurityAudit; expiresAt: number }>();
const inFlight = new Map<string, Promise<SecurityAudit>>();

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}

export function isSolanaAddress(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  try {
    return bs58.decode(value).length === 32;
  } catch {
    return false;
  }
}

export function getTokenLinks(mint: string) {
  return {
    solscanUrl: `https://solscan.io/token/${mint}`,
    jupiterUrl: `https://jup.ag/?buy=${mint}&sell=${WRAPPED_SOL_MINT}`,
  };
}

function authorityRevoked(value: unknown): boolean | null {
  if (value === null) return true;
  return isSolanaAddress(value) ? false : null;
}

function extensionChecks(entries: unknown): SecurityAudit["extensions"] {
  if (!Array.isArray(entries)) return null;
  let permanentDelegate = false,
    transferHook = false,
    nonTransferable = false;
  const feeBps = new Set<number>();
  for (const entry of entries) {
    const item = record(entry);
    const rule = item?.extension;
    if (typeof rule !== "string" || rule === "unparseableExtension") return null;
    const state = record(item?.state);
    if (rule === "permanentDelegate" || rule === "transferHook") {
      const address = rule === "permanentDelegate" ? state?.delegate : state?.programId;
      if (address === null) continue;
      if (!isSolanaAddress(address)) return null;
      if (rule === "permanentDelegate") permanentDelegate = true;
      else transferHook = true;
    }
    if (rule === "nonTransferable") nonTransferable = true;
    if (rule === "transferFeeConfig") {
      for (const fee of [state?.olderTransferFee, state?.newerTransferFee]) {
        const bps = record(fee)?.transferFeeBasisPoints;
        if (typeof bps !== "number" || !Number.isInteger(bps) || bps < 0 || bps > 10000) return null;
        feeBps.add(bps);
      }
    }
  }
  return { permanentDelegate, transferHook, nonTransferable, feeBps: [...feeBps] };
}

async function requestAudit(url: string, mint: string): Promise<SecurityAudit> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getAccountInfo",
        params: [mint, { encoding: "jsonParsed", commitment: "finalized" }],
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return unknownAudit;

    const body = record(await response.json());
    if (body?.error !== undefined) return unknownAudit;
    const account = record(record(body?.result)?.value);
    const parsed = record(record(account?.data)?.parsed);
    if (parsed?.type !== "mint") return unknownAudit;

    const owner = account?.owner;
    const tokenProgram = owner === SPL_PROGRAM ? "SPL" : owner === TOKEN_2022_PROGRAM ? "Token-2022" : "Unknown";
    if (tokenProgram === "Unknown") return unknownAudit;

    const info = record(parsed.info);
    const decimals = info?.decimals;
    return {
      decimals:
        typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : null,
      extensions: extensionChecks(tokenProgram === "SPL" ? [] : info?.extensions),
      mintAuthorityRevoked: authorityRevoked(info?.mintAuthority),
      freezeAuthorityRevoked: authorityRevoked(info?.freezeAuthority),
      tokenProgram,
    };
  } catch {
    return unknownAudit;
  }
}

export function getSecurityAudit(mint: string): Promise<SecurityAudit> {
  const url = process.env.SOLANA_RPC_URL?.trim() || DEFAULT_RPC_URL;
  const key = `${url}\n${mint}`;
  const hit = cache.get(key);
  if (hit && Date.now() < hit.expiresAt) return Promise.resolve(hit.audit);
  cache.delete(key);

  const pending = inFlight.get(key);
  if (pending) return pending;

  const result = requestAudit(url, mint)
    .then((audit) => {
      if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      const complete =
        audit.mintAuthorityRevoked !== null && audit.freezeAuthorityRevoked !== null && audit.extensions !== null;
      cache.set(key, { audit, expiresAt: Date.now() + (complete ? CACHE_TTL_MS : UNKNOWN_TTL_MS) });
      return audit;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, result);
  return result;
}
