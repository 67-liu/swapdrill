// Opt-in check against a running deployment. Never use a funded key or a transaction.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import bs58 from "bs58";
import { compareRates } from "../src/lib/exit.ts";
const base = new URL(process.argv[2] ?? "http://localhost:3000");
async function call(path, data, status = 200) {
  const r = await fetch(new URL(path, base), {
    ...(data ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) } : {}),
    redirect: "manual",
    signal: AbortSignal.timeout(25000),
  });
  const value = await r.json();
  assert.equal(r.status, status, path + " " + r.status + " " + (value?.error?.code ?? ""));
  return value;
}
for (const path of ["/", "/verify"]) {
  const page = await fetch(new URL(path, base), { redirect: "manual" });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes("SwapDrill"));
  if (path === "/") assert.ok(html.includes("Recorded example"));
  const urls = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]))];
  assert.ok(urls.length > 2);
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(
      urls.slice(i, i + 4).map(async (path) => {
        const a = await fetch(new URL(path, base));
        assert.equal(a.status, 200, path);
        assert.ok((await a.arrayBuffer()).byteLength > 0);
      }),
    );
  }
  console.log("PASS", path, urls.length, "assets");
}
const daily = await call("/api/daily-challenge");
assert.equal(daily.rounds.length, 5);
assert.equal(new Set(daily.rounds.map((r) => r.question.skill)).size, 5);
assert.doesNotMatch(JSON.stringify(daily.rounds), /"(mint|verdict|answer|reveal|symbol|poolAddress)":/);
let receipt;
const another = await call("/api/daily-challenge");
if (another.date === daily.date) {
  assert.notEqual(daily.runId, another.runId);
  const questions = (game) => game.rounds.map(({ clues, question }) => ({ clues, question }));
  assert.deepEqual(questions(another), questions(daily));
}
let price = 0,
  risk = 0;
const picked = (i) => ({ runId: daily.runId, roundId: daily.rounds[i].id, guess: i % 2 ? "DOWN" : "UP", choice: 0 });
await call("/api/answer", picked(1), 409);
for (let i = 0; i < 5; i++) {
  const answer = await call("/api/answer", picked(i));
  assert.equal(answer.result.roundId, daily.rounds[i].id);
  if (i === 0) {
    assert.deepEqual(await call("/api/answer", picked(i)), answer);
    await call("/api/answer", { ...picked(i), choice: 1 }, 409);
  }
  price += Number(answer.result.correct);
  risk += Number(answer.result.riskCorrect);
  receipt = answer.receipt;
}
assert.ok(receipt);
console.log("PASS five anonymous rounds, sequential grading, locked retries");
const guest = await call("/api/verify", { token: receipt.token });
assert.equal(guest.price, price);
assert.equal(guest.risk, risk);
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const address = bs58.encode(publicKey.export({ format: "der", type: "spki" }).subarray(-32));
const signature = sign(null, Buffer.from(receipt.message), privateKey).toString("base64");
assert.equal((await call("/api/verify", { address, signature, token: receipt.token })).address, address);
await call("/api/verify", { token: receipt.token + "x" }, 400);
console.log("PASS signed and guest receipts, invalid receipt rejected");
const focus = await call("/api/practice?focus=liquidity");
assert.equal(
  new Set(focus.rounds.filter((r) => r.question.skill === "liquidity").map((r) => r.question.prompt)).size,
  3,
);
const mint = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const check = await call("/api/inspect?mint=" + mint);
assert.equal(check.mint, mint);
assert.equal(check.securityAudit.decimals, 6);
assert.ok(check.observedAtMs > 0);
const small = await call("/api/quote?mint=" + mint + "&usd=100");
await new Promise((resolve) => setTimeout(resolve, 2100));
const large = await call("/api/quote?mint=" + mint + "&usd=1000");
assert.ok(small.usdc > 0 && large.usdc > 0);
assert.ok(!("transaction" in small) && !("transaction" in large));
const comparison = compareRates(small, large);
if (large.referencePriceUsd === small.referencePriceUsd) {
  assert.ok(comparison);
  console.log("PASS matched JUP quotes", small.usdc, large.usdc, large.fetchedAt);
} else {
  assert.equal(comparison, null);
  console.log("PASS withheld comparison after reference price changed", large.fetchedAt);
}
console.log("PASS focused questions and Solana mint checks");
