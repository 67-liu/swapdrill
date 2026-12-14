import assert from "node:assert/strict";
import { test } from "node:test";

import { inspectToken } from "../src/lib/scoring.ts";
import { mintFor, mockUpstreams, SOLANA_PATH } from "./fixtures.mjs";

const NOW = Date.parse("2026-12-10T00:00:00Z");
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

function inspectFixture(
  t,
  {
    mint = mintFor(1),
    symbol = "TEST",
    poolLiquidity = 500_000,
    tokenLiquidity = poolLiquidity,
    holderCount = 10_000,
    gtScore = 69,
    concentration = 10,
    mintAuthority = null,
    freezeAuthority = null,
    extensions,
  } = {},
) {
  const pool = mintFor(900);
  const tokenId = `solana_${mint}`;
  const poolId = `solana_${pool}`;
  const path = `${SOLANA_PATH}/tokens/${mint}`;
  t.mock.method(Date, "now", () => NOW);
  mockUpstreams(t, (url, options) => {
    if (url.hostname === "solana.example") {
      assert.equal(JSON.parse(options.body).params[0], mint);
      return Response.json({
        result: {
          value: {
            owner:
              extensions !== undefined
                ? "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
                : "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
            data: { parsed: { type: "mint", info: { mintAuthority, freezeAuthority, decimals: 6, extensions } } },
          },
        },
      });
    }
    switch (url.pathname) {
      case path:
        assert.equal(url.searchParams.get("include"), "top_pools");
        return Response.json({
          data: {
            id: tokenId,
            type: "token",
            attributes: {
              address: mint,
              name: symbol,
              symbol,
              price_usd: "0.5",
              fdv_usd: "1000000",
              total_reserve_in_usd: tokenLiquidity,
              volume_usd: { h24: "250000" },
            },
            relationships: { top_pools: { data: [{ id: poolId, type: "pool" }] } },
          },
          included: [
            {
              id: poolId,
              type: "pool",
              attributes: {
                address: pool,
                reserve_in_usd: poolLiquidity,
                pool_created_at: "2026-11-01T00:00:00Z",
                transactions: { h24: { buys: 55, sells: 53 } },
                price_change_percentage: { h24: "1.25" },
              },
              relationships: { base_token: { data: { id: tokenId, type: "token" } } },
            },
          ],
        });
      case `${path}/info`:
        return Response.json({
          data: { attributes: { address: mint, holders: { count: holderCount }, gt_score: gtScore } },
        });
      case `${path}/top_holders`:
        return Response.json({
          data: { attributes: { holders: [{ address: mintFor(901), label: null, percentage: concentration }] } },
        });
      default:
        assert.fail(`Unexpected upstream request ${url}`);
    }
  });
  return inspectToken(mint);
}

function flag(result, id) {
  return result.plainEnglishFlags.find((item) => item.id === id);
}

test("thin leading pool and active mint authority remain danger flags even with high adoption", async (t) => {
  const result = await inspectFixture(t, {
    poolLiquidity: 9_999,
    tokenLiquidity: 900_000,
    mintAuthority: mintFor(902),
  });
  assert.equal(result.verdict, "HIGH_RUG_RISK");
  assert.equal(result.liquidityUsd, 9_999);
  assert.equal(flag(result, "liquidity").tone, "danger");
  assert.equal(flag(result, "contract").tone, "danger");
  assert.equal(result.metrics.fdvToLiquidity, 1_000_000 / 9_999);
});

test("JUP-like deep governance token has authority and custody warnings", async (t) => {
  const result = await inspectFixture(t, {
    mint: JUP,
    symbol: "JUP",
    concentration: 50,
    mintAuthority: mintFor(902),
    freezeAuthority: mintFor(902),
  });
  assert.equal(result.verdict, "PROCEED_WITH_CAUTION");
  assert.equal(flag(result, "contract").tone, "warning");
  assert.match(flag(result, "contract").detail, /governance/i);
  assert.equal(flag(result, "holders").tone, "warning");
  assert.match(flag(result, "holders").detail, /treasury|vesting|custody/i);
  assert.match(result.plainEnglishSummary, /sell|exit/i);
  assert.match(result.plainEnglishSummary, /mint|freeze/i);
  assert.match(result.plainEnglishSummary, /wallet|supply/i);
  for (const { detail } of result.plainEnglishFlags) {
    assert.ok(!result.plainEnglishSummary.includes(detail), `Repeated checklist detail: ${detail}`);
  }
});

test("GeckoTerminal score can establish adoption when holder count is unavailable", async (t) => {
  const result = await inspectFixture(t, {
    mint: mintFor(2),
    holderCount: null,
    gtScore: 70,
    freezeAuthority: mintFor(902),
  });
  assert.equal(result.verdict, "PROCEED_WITH_CAUTION");
  assert.equal(flag(result, "contract").tone, "warning");
});

test("unproven token with deep liquidity retains danger flags", async (t) => {
  const result = await inspectFixture(t, {
    mint: mintFor(3),
    holderCount: 9_999,
    gtScore: 69,
    concentration: 50,
    mintAuthority: mintFor(902),
  });
  assert.equal(result.verdict, "HIGH_RUG_RISK");
  assert.equal(flag(result, "holders").tone, "danger");
  assert.equal(flag(result, "contract").tone, "danger");
});

test("clean, deep token is safe to explore", async (t) => {
  const result = await inspectFixture(t, { mint: mintFor(4) });
  assert.equal(result.verdict, "SAFE_TO_EXPLORE");
  assert.ok(result.plainEnglishFlags.every(({ tone }) => tone === "positive"));
});

test("token-wide reserves cannot certify the depth of one pool", async (t) => {
  const result = await inspectFixture(t, { mint: mintFor(5), poolLiquidity: null, tokenLiquidity: 800_000 });
  assert.equal(result.tokenReservesUsd, 800_000);
  assert.equal(result.liquidityUsd, null);
  assert.equal(result.metrics.fdvToLiquidity, null);
  assert.equal(flag(result, "liquidity").tone, "warning");
  assert.match(result.signals.find(({ id }) => id === "liquidity").text, /unavailable/);
  assert.equal(result.verdict, "PROCEED_WITH_CAUTION");
  assert.equal(result.observedAtMs, NOW);
});

test("a Token-2022 delegate overrides otherwise favorable checks", async (t) => {
  const result = await inspectFixture(t, {
    mint: mintFor(6),
    extensions: [
      { extension: "permanentDelegate", state: { delegate: mintFor(901) } },
      {
        extension: "transferFeeConfig",
        state: { olderTransferFee: { transferFeeBasisPoints: 0 }, newerTransferFee: { transferFeeBasisPoints: 250 } },
      },
      { extension: "transferHook", state: { programId: mintFor(903) } },
    ],
  });
  assert.equal(result.verdict, "HIGH_RUG_RISK");
  assert.match(flag(result, "extensions").detail, /delegate/i);
  assert.match(flag(result, "extensions").detail, /2.5%/);
  assert.match(flag(result, "extensions").detail, /hook/i);
  assert.equal(result.securityAudit.decimals, 6);
});
test("missing Token-2022 extension data cannot produce a clean result", async (t) => {
  const result = await inspectFixture(t, { mint: mintFor(7), extensions: null });
  assert.equal(result.verdict, "PROCEED_WITH_CAUTION");
  assert.equal(flag(result, "extensions").tone, "warning");
});
test("revoked hook and delegate do not create a false positive", async (t) => {
  const result = await inspectFixture(t, {
    mint: mintFor(8),
    extensions: [
      { extension: "permanentDelegate", state: { delegate: null } },
      { extension: "transferHook", state: { programId: null } },
    ],
  });
  assert.equal(result.verdict, "SAFE_TO_EXPLORE");
  assert.equal(flag(result, "extensions").tone, "positive");
});
