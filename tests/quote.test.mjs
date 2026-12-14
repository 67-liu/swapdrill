import { test } from "node:test";
import assert from "node:assert/strict";
import { GET } from "../src/app/api/quote/route.ts";
import { mintFor, SOLANA_PATH } from "./fixtures.mjs";

async function quote(t, id, upstream) {
  const mint = mintFor(id);
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  process.env.COINGECKO_API_BASE = "https://coingecko.example/api/v3";
  process.env.COINGECKO_API_KEY = "test-key";
  process.env.SOLANA_RPC_URL = "https://solana.example";
  t.mock.method(globalThis, "fetch", async (input, opts) => {
    const url = new URL(input);
    if (url.hostname === "coingecko.example" && url.pathname === SOLANA_PATH + "/tokens/" + mint)
      return Response.json({ data: { attributes: { address: mint, price_usd: "0.25", name: "X", symbol: "X" } } });
    if (url.hostname === "solana.example")
      return Response.json({
        result: {
          value: {
            owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
            data: { parsed: { type: "mint", info: { decimals: 6, mintAuthority: null, freezeAuthority: null } } },
          },
        },
      });
    assert.equal(url.origin + url.pathname, "https://api.jup.ag/swap/v2/order");
    assert.equal(opts.method ?? "GET", "GET");
    assert.equal(url.searchParams.has("taker"), false);
    assert.equal(url.searchParams.get("inputMint"), mint);
    assert.equal(url.searchParams.get("outputMint"), usdc);
    assert.equal(url.searchParams.get("amount"), "4000000000");
    const valid = {
      inputMint: mint,
      outputMint: usdc,
      inAmount: "4000000000",
      outAmount: "995750000",
      priceImpact: -0.2,
      transaction: null,
    };
    return upstream(valid);
  });
  return GET(new Request("http://localhost/api/quote?mint=" + mint + "&usd=1000"));
}
test("quote sells the correct token quantity for USDC with no wallet or transaction", async (t) => {
  const r = await quote(t, 1001, (valid) => Response.json(valid));
  assert.equal(r.status, 200);
  const q = await r.json();
  assert.equal(q.usdc, 995.75);
  assert.equal(q.inputTokens, 4000);
  assert.equal(q.referencePriceUsd, 0.25);
  assert.equal(q.priceImpact, -0.2);
  assert.ok(!("transaction" in q));
});
test("a server outage is not evidence that an exit route is missing", async (t) => {
  const r = await quote(t, 1004, () => new Response(null, { status: 503 }));
  assert.equal(r.status, 502);
  assert.doesNotMatch((await r.json()).error.message, /no live route/i);
});
test("impossible raw token output is rejected", async (t) => {
  const r = await quote(t, 1005, (valid) => Response.json({ ...valid, outAmount: "18446744073709551616" }));
  assert.equal(r.status, 502);
});
test("a mismatched quote never passes as executable output", async (t) => {
  const r = await quote(t, 1002, (valid) => Response.json({ ...valid, inAmount: "1" }));
  assert.equal(r.status, 502);
});
test("Jupiter rate limits do not fabricate a fill", async (t) => {
  const r = await quote(t, 1003, () => new Response(null, { status: 429 }));
  assert.equal(r.status, 429);
  assert.equal((await r.json()).usdc, undefined);
});
