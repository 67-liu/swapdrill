import "server-only";
import { randomUUID } from "node:crypto";
import type { AnswerResponse, Challenge, GameRound, Mode, RoundResult, Verdict } from "../types/game";
import { ApiError } from "./coingecko.ts";
import { issueReceipt } from "./receipt.ts";

export type Drill = GameRound & Pick<RoundResult, "answer" | "lesson" | "flag" | "reveal">;
type PickPair = { guess: Verdict; choice: number };
type Run = { mode: Mode; date: string; expires: number; rounds: Drill[]; picks: PickPair[] };
const TTL = 3600;
const root = globalThis as typeof globalThis & { swapDrillRuns?: Map<string, string> };
const runs = (root.swapDrillRuns ??= new Map<string, string>());

// For multi-instance hosting the same compare-and-set must be atomic across workers.
const compareAndSet =
  "if redis.call('GET',KEYS[1]) == ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'KEEPTTL') return 1 else return 0 end";
function unavailable(): never {
  throw new ApiError("UPSTREAM_UNAVAILABLE", 503, "Session storage is unavailable. Please retry.");
}
interface SessionStore {
  publishDaily(id: string, value: string, expires: number): Promise<void>;
  create(id: string, value: string, expires: number): Promise<void>;
  get(id: string): Promise<string | null>;
  update(id: string, expected: string, value: string): Promise<boolean>;
}

// The Cloudflare entry point supplies its database once per isolate.
let boundStore: SessionStore | undefined;
export function configureSessionStore(store: SessionStore | undefined) {
  boundStore = store;
}
function shared(): SessionStore | null {
  if (boundStore) return boundStore;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url && !token) return null;
  if (!url?.startsWith("https://") || !token || (process.env.SWAPDRILL_SCORE_SECRET?.trim().length ?? 0) < 32)
    return unavailable();
  const redis = async (commands: (string | number)[]) => {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(commands),
        signal: AbortSignal.timeout(4000),
        redirect: "error",
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok || data.error || !("result" in data)) return unavailable();
      return data.result as string | number | null;
    } catch {
      return unavailable();
    }
  };
  return {
    async publishDaily(id, value, expires) {
      await redis(["SET", id, value, "PXAT", expires, "NX"]);
    },
    async create(id, value) {
      await redis(["SET", id, value, "EX", TTL]);
    },
    async get(id) {
      const saved = await redis(["GET", id]);
      return typeof saved === "string" ? saved : null;
    },
    async update(id, expected, value) {
      return (await redis(["EVAL", compareAndSet, 1, id, expected, value])) === 1;
    },
  };
}

// Persist one immutable snapshot per UTC day. Concurrent first requests all read the winning draw.
export async function dailySet(date: string, build: () => Promise<Drill[]>): Promise<Drill[]> {
  const remote = shared();
  if (!remote) return build();
  const key = "swapdrill:daily:v2:" + date;
  const existing = await remote.get(key);
  if (existing) return JSON.parse(existing);
  const drills = await build();
  const expires = Date.parse(date + "T00:00:00Z") + 86400000 + 60000;
  await remote.publishDaily(key, JSON.stringify(drills), expires);
  const saved = await remote.get(key);
  return saved ? JSON.parse(saved) : unavailable();
}

export async function createRun(mode: Mode, date: string, rounds: Drill[]): Promise<Challenge> {
  const runId = randomUUID();
  const current = Date.now();
  const state: Run = { mode, date, rounds, expires: current + TTL * 1000, picks: [] };
  const key = "swapdrill:" + runId;
  const remote = shared();
  if (remote) {
    await remote.create(key, JSON.stringify(state), state.expires);
  } else {
    while (runs.size >= 512) runs.delete(runs.keys().next().value!);
    runs.set(key, JSON.stringify(state));
  }
  return { mode, date, runId, rounds: rounds.map(({ id, clues, question }) => ({ id, clues, question })) };
}

function locked(): never {
  throw new ApiError("ANSWER_LOCKED", 409, "Answer the questions in order. A recorded choice cannot be changed.");
}

function grade(runId: string, run: Run, index: number): AnswerResponse {
  const { id, answer, question, lesson, flag, reveal } = run.rounds[index];
  const { guess, choice } = run.picks[index];
  const result: RoundResult = {
    roundId: id,
    skill: question.skill,
    guess,
    choice,
    answer,
    lesson,
    flag,
    reveal,
    correct: guess === reveal.verdict,
    riskCorrect: choice === answer,
  };
  if (index + 1 !== run.rounds.length) return { result };
  const receipt = issueReceipt({
    mode: run.mode,
    date: run.date,
    total: run.rounds.length,
    runId,
    price: run.picks.filter((p, i) => p.guess === run.rounds[i].reveal.verdict).length,
    risk: run.picks.filter((p, i) => p.choice === run.rounds[i].answer).length,
  });
  return { result, receipt };
}

export async function answer({ runId, roundId, guess, choice }: Record<string, unknown>): Promise<AnswerResponse> {
  const bad = new ApiError("INVALID_ANSWER", 400, "Select one price direction and one risk answer.");
  if (
    typeof runId !== "string" ||
    !/^[a-f0-9-]{36}$/.test(runId) ||
    typeof roundId !== "string" ||
    (guess !== "UP" && guess !== "DOWN") ||
    typeof choice !== "number" ||
    !Number.isInteger(choice)
  )
    throw bad;
  const remote = shared();
  const key = "swapdrill:" + runId;
  for (let attempt = 0; attempt < 2; attempt++) {
    const saved = remote ? await remote.get(key) : runs.get(key);
    const run: Run | null = typeof saved === "string" ? JSON.parse(saved) : null;
    if (!run || run.expires <= Date.now()) {
      runs.delete(key);
      throw new ApiError("SESSION_EXPIRED", 410, "This drill expired. Start a fresh set.");
    }
    const i = run.rounds.findIndex((r) => r.id === roundId);
    if (i < 0 || choice < 0 || choice >= run.rounds[i].question.options.length) throw bad;
    if (i > run.picks.length) return locked();
    const prior = run.picks[i];
    if (prior) {
      if (prior.guess !== guess || prior.choice !== choice) return locked();
      return grade(runId, run, i);
    }
    run.picks.push({ guess, choice });
    const next = JSON.stringify(run);
    if (remote) {
      if (!(await remote.update(key, saved as string, next))) continue;
    } else {
      runs.set(key, next);
    }
    return grade(runId, run, i);
  }
  return locked();
}
