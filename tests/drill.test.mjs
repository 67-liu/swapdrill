import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { GET as daily } from "../src/app/api/daily-challenge/route.ts";
import { GET as practice } from "../src/app/api/practice/route.ts";
import { mintFor, mockUpstreams } from "./fixtures.mjs";

function markets(t) {
  const data = [],
    included = [{ id: "dex", attributes: { name: "Test DEX" } }];
  for (let i = 1; i <= 7; i++) {
    const mint = mintFor(i);
    included.push({ id: "solana_" + mint, attributes: { address: mint, name: "Private token", symbol: "HIDDEN" } });
    data.push({
      relationships: { base_token: { data: { id: "solana_" + mint } }, dex: { data: { id: "dex" } } },
      attributes: {
        address: mintFor(100 + i),
        reserve_in_usd: "5000",
        fdv_usd: "1000000",
        pool_created_at: new Date(Date.now() - 7200000).toISOString(),
        transactions: { h24: { buys: 5, sells: 45 } },
        price_change_percentage: { h24: i < 4 ? "45" : "-12" },
        base_token_price_usd: "1",
      },
    });
  }
  mockUpstreams(t, (url) => {
    if (url.hostname === "solana.example")
      return Response.json({
        result: {
          value: {
            owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
            data: {
              parsed: { type: "mint", info: { mintAuthority: mintFor(90), freezeAuthority: null, decimals: 6 } },
            },
          },
        },
      });
    if (url.pathname.endsWith("top_holders"))
      return Response.json({ data: { attributes: { holders: [{ percentage: "58" }] } } });
    if (url.pathname.includes("ohlcv"))
      return Response.json({ data: { attributes: { ohlcv_list: [[123, 1, 1, 1, 1, 1]] } } });
    return Response.json({ data, included });
  });
}
async function start(t, focus) {
  markets(t);
  const r = await (focus ? practice : daily)(
    new Request("http://localhost/api/" + (focus ? "practice?focus=" + focus : "daily-challenge")),
  );
  assert.equal(r.status, 200);
  const game = await r.json();
  assert.ok(game.runId, "each game must have a server session");
  return game;
}
async function submit(path, body) {
  const { POST } = await import("../src/app/api/" + path + "/route.ts");
  const r = await POST(
    new Request("http://localhost/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: r.status, data: await r.json() };
}

test("anonymous daily rounds omit identities and answers and test all five skills", async (t) => {
  const g = await start(t);
  assert.equal(g.rounds.length, 5);
  assert.doesNotMatch(JSON.stringify(g.rounds), /poolAddress/);
  assert.doesNotMatch(JSON.stringify(g), /HIDDEN|Private token|priceChange24hPct|verdict|"answer"|"reveal"|"mint":/);
  assert.deepEqual(g.rounds.map((r) => r.question.skill).sort(), ["age", "contract", "flow", "holders", "liquidity"]);
});

test("focused practice prioritizes missed skill and includes both price directions", async (t) => {
  const g = await start(t, "flow");
  assert.equal(g.rounds.filter((r) => r.question.skill === "flow").length, 3);
  const moves = new Set();
  for (const r of g.rounds) {
    const answer = await submit("answer", { runId: g.runId, roundId: r.id, guess: "UP", choice: 0 });
    assert.equal(answer.status, 200);
    assert.ok(answer.data.result.reveal.poolAddress);
    moves.add(answer.data.result.reveal.verdict);
  }
  assert.equal(moves.size, 2);
});

test("grade both decisions separately, reject out-of-order, altered retries and invalid choices", async (t) => {
  const g = await start(t);
  const body = { runId: g.runId, roundId: g.rounds[0].id, guess: "UP", choice: 0 };
  assert.equal((await submit("answer", { ...body, roundId: g.rounds[1].id })).status, 409);
  assert.equal((await submit("answer", { ...body, choice: 99 })).status, 400);
  assert.equal((await submit("answer", { ...body, guess: "GEM" })).status, 400);
  const [a, b] = await Promise.all([submit("answer", body), submit("answer", { ...body, choice: 1 })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const first = a.status === 200 ? a : b;
  assert.equal(first.data.receipt, undefined);
  assert.equal(first.data.result.correct, first.data.result.reveal.priceChange24hPct > 0);
  assert.equal(first.data.result.riskCorrect, first.data.result.choice === first.data.result.answer);
  assert.ok(first.data.result.lesson);
  const repeat = await submit("answer", { ...body, choice: first.data.result.choice });
  assert.deepEqual(repeat, first);
});

test("completed scores only count server results and require the exact wallet signature", async (t) => {
  const g = await start(t);
  let receipt;
  for (const r of g.rounds) {
    const a = await submit("answer", { runId: g.runId, roundId: r.id, guess: "UP", choice: 0, score: 999 });
    assert.equal(a.status, 200);
    receipt = a.data.receipt;
  }
  assert.ok(receipt);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const address = new PublicKey(publicKey.export({ format: "der", type: "spki" }).subarray(-32)).toBase58();
  const signature = sign(null, Buffer.from(receipt.message), privateKey).toString("base64");
  const proof = { token: receipt.token, address, signature };
  const ok = await submit("verify", proof);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.address, address);
  assert.ok(ok.data.price >= 2 && ok.data.price <= 3);
  assert.equal(ok.data.total, 5);
  assert.equal(ok.data.mode, "daily");
  assert.equal((await submit("verify", { token: receipt.token })).status, 200);
  assert.equal((await submit("verify", { ...proof, token: "x" + receipt.token })).status, 400);
  assert.equal((await submit("verify", { ...proof, signature: Buffer.alloc(64).toString("base64") })).status, 400);
  const identity = Buffer.alloc(32);
  identity[0] = 1;
  const invalid = {
    token: receipt.token,
    address: new PublicKey(identity).toBase58(),
    signature: Buffer.concat([identity, Buffer.alloc(32)]).toString("base64"),
  };
  assert.equal((await submit("verify", invalid)).status, 400);
});

test("expired sessions cannot be graded", async (t) => {
  const game = await start(t);
  const then = Date.now() + 2 * 60 * 60 * 1000;
  t.mock.method(Date, "now", () => then);
  assert.equal(
    (await submit("answer", { runId: game.runId, roundId: game.rounds[0].id, guess: "DOWN", choice: 1 })).status,
    410,
  );
});

test("a rally never clears thin liquidity, active mint or holder warnings", async (t) => {
  const game = await start(t);
  const answers = [];
  for (const r of game.rounds) {
    const x = await submit("answer", { runId: game.runId, roundId: r.id, guess: "UP", choice: 0 });
    answers.push(x.data.result);
  }
  for (const a of answers) assert.equal(a.flag, "warning");
  const { trainingReport } = await import("../src/lib/training.ts");
  const missed = answers.map((a, i) => ({ ...a, riskCorrect: i !== 2, correct: i === 0 }));
  const report = trainingReport(missed);
  assert.equal(report.price, 1);
  assert.equal(report.risk, 4);
  assert.equal(report.focus, answers[2].skill);
  assert.equal(trainingReport(answers.map((a) => ({ ...a, riskCorrect: true }))).focus, null);
});

test("each focused set teaches three different decisions for the same skill", async (t) => {
  markets(t);
  for (const skill of ["age", "flow", "holders", "contract", "liquidity"]) {
    const game = await (await practice(new Request("http://localhost/api/practice?focus=" + skill))).json();
    const questions = game.rounds.filter((r) => r.question.skill === skill).map((r) => r.question);
    assert.equal(new Set(questions.map((q) => q.prompt)).size, 3, skill);
    assert.ok(questions.every((q) => new Set(q.options).size === q.options.length));
  }
});

test("unreported holders must stay unknown, even when a follow-up question is asked", async () => {
  const { exercise } = await import("../src/lib/questions.ts");
  const clues = { liquidityUsd: 200000, poolAgeHours: 500, securityAudit: {}, transactions24h: 25, buySellRatio: 1.5 };
  const item = exercise("holders", clues, null, 0, 1);
  assert.equal(item.flag, "unknown");
  assert.match(item.question.options[item.answer], /cannot|unknown|missing/i);
  const next = exercise("age", clues, null, 0, 2);
  assert.match(next.question.options[next.answer], /pool/i);
});

test("a shared daily draw survives an instance restart and handles simultaneous first loads", async () => {
  const { dailySet, configureSessionStore } = await import("../src/lib/sessions.ts");
  const saved = new Map();
  let loads = 0;
  const setup = () =>
    configureSessionStore({
      get: async (key) => saved.get(key) ?? null,
      publishDaily: async (key, data, expires) => {
        if (!saved.has(key)) saved.set(key, data);
        assert.ok(expires > Date.now());
      },
    });
  const build = async () => [{ marker: ++loads }];
  try {
    setup();
    const [a, b] = await Promise.all([dailySet("2099-02-05", build), dailySet("2099-02-05", build)]);
    assert.deepEqual(a, b);
    const count = loads;
    setup();
    assert.deepEqual(await dailySet("2099-02-05", build), a);
    assert.equal(loads, count);
    assert.notDeepEqual(await dailySet("2099-02-06", build), a);
  } finally {
    configureSessionStore(undefined);
  }
});
