import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";
import type { Receipt, ScoreSummary } from "../types/game";
import { APP_NAME } from "./brand.ts";
import { ApiError } from "./coingecko.ts";
import { isSolanaAddress } from "./solana.ts";

// A single local Node process shares its temporary key across route bundles.
const runtime = globalThis as typeof globalThis & { swapDrillKey?: Buffer };
function mac(data: string) {
  const secret = process.env.SWAPDRILL_SCORE_SECRET?.trim();
  if (secret && secret.length < 32)
    throw new ApiError("INTERNAL_ERROR", 503, "Use a score secret of at least 32 characters.");
  const key = secret || (runtime.swapDrillKey ??= randomBytes(32));
  return createHmac("sha256", key)
    .update("swapdrill/score/v2." + data)
    .digest();
}

type Claims = Omit<ScoreSummary, "address"> & { runId: string };
function message({ mode, date, price, risk, total, runId }: Claims) {
  return [
    APP_NAME + " · " + (mode === "daily" ? "Daily 5" : "Practice") + " · v2",
    "UTC date: " + date,
    "Price: " + price + "/" + total,
    "Risk: " + risk + "/" + total,
    "Run: " + runId,
    "Score only. No transaction.",
  ].join("\n");
}

export function issueReceipt(claims: Claims): Receipt {
  const data = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return { token: data + "." + mac(data).toString("base64url"), message: message(claims) };
}

function invalid(): never {
  throw new ApiError("INVALID_PROOF", 400, "The score receipt or wallet signature could not be verified.");
}

export function verifyReceipt({ token, address, signature }: Record<string, unknown>): ScoreSummary {
  if (typeof token !== "string" || !/^[\w-]{1,768}\.[\w-]{43}$/.test(token)) return invalid();
  const [data, tag] = token.split(".");
  if (!timingSafeEqual(Buffer.from(tag), Buffer.from(mac(data).toString("base64url")))) return invalid();
  const claims: Claims = JSON.parse(Buffer.from(data, "base64url").toString());
  const { mode, date, total, price, risk } = claims;
  if (address === undefined && signature === undefined) return { mode, date, total, price, risk };
  if (!isSolanaAddress(address) || typeof signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(signature))
    return invalid();
  const bytes = Buffer.from(signature, "base64");
  const pub = bs58.decode(address);
  if (bytes.toString("base64") !== signature || !ed25519.utils.isValidPublicKey(pub, false)) return invalid();
  if (
    ed25519.Point.fromBytes(pub).isSmallOrder() ||
    !ed25519.verify(bytes, Buffer.from(message(claims)), pub, { zip215: false })
  )
    return invalid();
  return { mode, date, total, price, risk, address };
}
