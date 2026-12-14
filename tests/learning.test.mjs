import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRates, sizeShare, sizePair } from "../src/lib/exit.ts";
import { updateReview, parseReview } from "../src/lib/training.ts";

const sample = { inputTokens: 99, usdc: 98.01, referencePriceUsd: 1.01, fetchedAt: "2026-12-14T12:00:00Z" };
const larger = { ...sample, inputTokens: 1000, usdc: 970 };

test("measure against actual token quantities, not the ratio of requested dollars", () => {
  const result = compareRates(sample, larger);
  assert.ok(Math.abs(result.difference + 20) < 1e-9);
  assert.ok(Math.abs(result.percent + (100 * 20) / 990) < 1e-9);
  assert.equal(compareRates(sample, { ...larger, usdc: 1010 }).difference, 20);
});
test("decline comparisons across stale, missing or incompatible observations", () => {
  for (const item of [
    null,
    { ...larger, inputTokens: 99 },
    { ...larger, usdc: 0 },
    { ...larger, referencePriceUsd: 2 },
    { ...larger, fetchedAt: "2026-12-14T12:00:32Z" },
    { ...larger, fetchedAt: "bad" },
  ])
    assert.equal(compareRates(sample, item), null);
});
test("always choose distinct sizes and distinguish reserve share from price impact", () => {
  assert.deepEqual(sizePair(100), [100, 1000]);
  assert.deepEqual(sizePair(25000), [100, 25000]);
  assert.equal(sizeShare(1000, 25000), 4);
  assert.equal(sizeShare(1000, null), null);
  assert.equal(sizeShare(1000, 0), null);
  assert.equal(sizeShare(1000, 500), 200);
});

const answer = (skill, riskCorrect) => ({ skill, riskCorrect, correct: !riskCorrect });
test("only missed risk skills enter review and only a complete focused set clears one", () => {
  const pending = updateReview([], [answer("age", false), answer("flow", false), answer("liquidity", true)], null);
  assert.deepEqual(pending, ["age", "flow"]);
  assert.deepEqual(updateReview(pending, [answer("age", true)], null), pending);
  const drills = [answer("age", true), answer("age", true), answer("age", true)];
  assert.deepEqual(updateReview(pending, drills.slice(1), "age"), pending);
  assert.deepEqual(updateReview(pending, [...drills.slice(1), answer("age", false)], "age"), pending);
  assert.deepEqual(updateReview(pending, [...drills, answer("contract", false)], "age"), ["flow", "contract"]);
});
test("review storage accepts only known skill names and tolerates corruption", () => {
  assert.deepEqual(parseReview('["flow","foo","flow","age",23]'), ["flow", "age"]);
  for (const value of [null, "bad", "{}", "null"]) assert.deepEqual(parseReview(value), []);
});
