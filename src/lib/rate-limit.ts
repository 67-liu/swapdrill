import "server-only";

import { isIP, SocketAddress } from "node:net";

import type { ApiErrorResponse } from "@/types/game";

const REQUEST_LIMITS = { answer: 90, verify: 30, study: 10, quote: 20, inspect: 30, practice: 20, "daily-challenge": 60 };
const WINDOW_MS = 60_000;
const MAX_ENTRIES = 4_096;

type RouteBucket = keyof typeof REQUEST_LIMITS;

function normalizeIp(value: string | null): string | null {
  const ip = value?.trim();
  if (!ip || ip.includes("%")) return null;
  const family = isIP(ip);
  if (family === 4) return ip;
  if (family !== 6) return null;
  const { address } = new SocketAddress({ address: ip, family: "ipv6" });
  return address.replace(/^::ffff:(?=\d+\.)/, "");
}

function clientIp(headers: Headers): string {
  // The ingress must overwrite forwarding headers or append the client IP on the right.
  const forwarded = headers.get("x-forwarded-for") ?? "";
  const rightmost = forwarded.slice(forwarded.lastIndexOf(",") + 1);
  return normalizeIp(rightmost) ?? normalizeIp(headers.get("x-real-ip")) ?? "local";
}

export function createRateLimiter(maxEntries = MAX_ENTRIES) {
  // Insertion order tracks the most recent allowed request for each bucket and IP.
  const entries = new Map<string, number[]>();

  return (request: Request, bucket: RouteBucket): Response | null => {
    const now = Date.now();
    const cutoff = now - WINDOW_MS;
    for (const [key, times] of entries) {
      if (times[times.length - 1] > cutoff) break;
      entries.delete(key);
    }

    const key = `${bucket}:${clientIp(request.headers)}`;
    const times = entries.get(key)?.filter((time) => time > cutoff) ?? [];
    if (times.length >= REQUEST_LIMITS[bucket]) {
      const retryAfter = Math.ceil((times[0] - cutoff) / 1_000);
      const body: ApiErrorResponse = {
        error: { code: "RATE_LIMITED", message: "Too many requests. Wait and try again." },
      };
      return Response.json(body, {
        status: 429,
        headers: { "Cache-Control": "no-store", "Retry-After": String(retryAfter) },
      });
    }

    entries.delete(key);
    if (entries.size >= maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest !== undefined) entries.delete(oldest);
    }
    times.push(now);
    entries.set(key, times);
    return null;
  };
}

export const checkRateLimit = createRateLimiter();
