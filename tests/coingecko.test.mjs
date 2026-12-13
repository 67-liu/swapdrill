import assert from "node:assert/strict";
import { test } from "node:test";

import { getTokenSnapshot, getTop10HolderPct } from "../src/lib/coingecko.ts";
import { mintFor, mockUpstreams, SOLANA_PATH } from "./fixtures.mjs";

test("top holders exclude labeled LP, burn, vault and the unlabeled Solana incinerator", async (t) => {
  const mint = mintFor(1);
  const holders = [
    { address: mintFor(100), label: "Raydium LP", percentage: "23.5" },
    { address: mintFor(101), label: "Burn address", percentage: "20" },
    { address: mintFor(102), label: "ProtocolVault", percentage: "18" },
    { address: "1nc1nerator11111111111111111111111111111111", label: null, percentage: "16" },
    { address: mintFor(103), label: null, percentage: "0.1" },
    ...Array.from({ length: 10 }, (_, i) => ({
      address: mintFor(110 + i),
      label: `Wallet ${i + 1}`,
      percentage: "2.2",
    })),
  ];
  mockUpstreams(t, (url) => {
    assert.equal(url.pathname, `${SOLANA_PATH}/tokens/${mint}/top_holders`);
    assert.equal(url.search, "?holders=max");
    return Response.json({ data: { id: `solana_${mint}`, type: "top_holder", attributes: { holders } } });
  });
  assert.equal(await getTop10HolderPct(mint), 22);
});

test("concurrent and repeated 404 lookups share one request until the 45-second TTL expires", async (t) => {
  const mint = mintFor(2);
  let now = 100_000;
  t.mock.method(Date, "now", () => now);
  const fetch = mockUpstreams(t, (url) => {
    assert.equal(url.pathname, `${SOLANA_PATH}/tokens/${mint}`);
    assert.equal(url.search, "?include=top_pools");
    return new Response(null, { status: 404 });
  });
  const missing = { code: "TOKEN_NOT_FOUND", status: 404 };
  await Promise.all([assert.rejects(getTokenSnapshot(mint), missing), assert.rejects(getTokenSnapshot(mint), missing)]);
  assert.equal(fetch.mock.callCount(), 1);
  now += 44_999;
  await assert.rejects(getTokenSnapshot(mint), missing);
  assert.equal(fetch.mock.callCount(), 1);
  now += 1;
  await assert.rejects(getTokenSnapshot(mint), missing);
  assert.equal(fetch.mock.callCount(), 2);
});

test("CoinGecko rate limits are retried; a parsed token-not-found result is cached", async (t) => {
  const mint = mintFor(3);
  let attempt = 0;
  const fetch = mockUpstreams(t, (url) => {
    assert.equal(url.pathname, `${SOLANA_PATH}/tokens/${mint}`);
    return ++attempt === 1 ? new Response(null, { status: 429 }) : Response.json({ data: null });
  });
  await assert.rejects(getTokenSnapshot(mint), { code: "UPSTREAM_RATE_LIMIT", status: 429 });
  await assert.rejects(getTokenSnapshot(mint), { code: "TOKEN_NOT_FOUND", status: 404 });
  await assert.rejects(getTokenSnapshot(mint), { code: "TOKEN_NOT_FOUND", status: 404 });
  assert.equal(fetch.mock.callCount(), 2);
});

test("negative cache evicts the oldest result when it reaches capacity", async (t) => {
  t.mock.method(Date, "now", () => 100_000);
  const fetch = mockUpstreams(t, (url) => {
    assert.ok(url.pathname.startsWith(`${SOLANA_PATH}/tokens/`));
    return new Response(null, { status: 404 });
  });
  for (let id = 1_000; id <= 1_256; id++) {
    await assert.rejects(getTokenSnapshot(mintFor(id)), { code: "TOKEN_NOT_FOUND" });
  }
  await assert.rejects(getTokenSnapshot(mintFor(1_256)), { code: "TOKEN_NOT_FOUND" });
  assert.equal(fetch.mock.callCount(), 257);
  await assert.rejects(getTokenSnapshot(mintFor(1_000)), { code: "TOKEN_NOT_FOUND" });
  assert.equal(fetch.mock.callCount(), 258);
});
