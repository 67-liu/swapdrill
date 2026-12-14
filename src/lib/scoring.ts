import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type {
  ClueHints,
  Challenge,
  InspectResponse,
  PlainEnglishFlag,
  Skill,
  PreSwapVerdict,
  RiskGrade,
  SecurityAudit,
  SignalBullet,
  Verdict,
  VolumeClue,
  VolumeTrend,
} from "@/types/game";
import {
  ApiError,
  getDiscoveryPools,
  getHourlyClosePrices,
  getTokenInfo,
  getTokenSnapshot,
  getTop10HolderPct,
  type DiscoveryPool,
  type PoolSnapshot,
} from "./coingecko.ts";
import { exercise, skillOrder } from "./questions.ts";
import { createRun, dailySet, type Drill } from "./sessions.ts";
import { fmtPoolAge } from "./format.ts";
import { getSecurityAudit, getTokenLinks } from "./solana.ts";

const ROUND_COUNT = 5;
const CLEAR_MOVE_PCT = 10;
const MIN_LIQUIDITY_USD = 1_000;
const MAX_FDV_USD = 100_000_000;
const THIN_POOL_USD = 10_000;
const DEEP_POOL_USD = 100_000;
const ESTABLISHED_LIQUIDITY_USD = 500_000;
const ESTABLISHED_HOLDER_COUNT = 10_000;
const ESTABLISHED_GT_SCORE = 70;
const MATURE_POOL_HOURS = 7 * 24;
const MIN_FLOW_TRADES = 10;
const COMMON_BASE_MINTS = new Set([
  "So11111111111111111111111111111111111111112", // Wrapped SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

type Candidate = DiscoveryPool & {
  verdict: Verdict;
  liquidityUsd: number;
  fdvToLiquidity: number;
  priceChange24hPct: number;
  buys24h: number;
  sells24h: number;
  poolAgeHours: number;
};

interface SignalMetrics {
  liquidityUsd: number | null;
  fdvToLiquidity: number | null;
  buys24h: number | null;
  sells24h: number | null;
  volume24hUsd: number | null;
  poolAgeHours: number | null;
  priceChange24hPct: number | null;
}

interface Orderflow {
  swaps: number | null;
  buyShare: number | null;
}

interface ScoredSignal {
  bullet: SignalBullet;
  points: number;
}

interface RoundSnapshot {
  pool: Candidate;
  rank: string;
  ohlcvClosePrices: number[];
}

let daily: { date: string; result: Promise<Drill[]> } | undefined;

function ratio(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null || denominator <= 0) return null;
  const value = numerator / denominator;
  return Number.isFinite(value) ? value : null;
}

function poolAge(createdAtMs: number | null, nowMs: number): number | null {
  return createdAtMs === null || createdAtMs > nowMs ? null : (nowMs - createdAtMs) / 3_600_000;
}

function volumeClue(pool: PoolSnapshot, ageHours: number): VolumeClue {
  const { volume1hUsd, volume6hUsd } = pool;
  if (ageHours < 6 || volume1hUsd === null || volume6hUsd === null || volume6hUsd < volume1hUsd) {
    return { direction: "unavailable", changePct: null };
  }
  const previousAverage = (volume6hUsd - volume1hUsd) / 5;
  if (previousAverage === 0) {
    return volume1hUsd > 0 ? { direction: "rising", changePct: null } : { direction: "steady", changePct: 0 };
  }
  const changePct = (volume1hUsd / previousAverage - 1) * 100;
  const direction = changePct >= 20 ? "rising" : changePct <= -20 ? "falling" : "steady";
  return { direction, changePct: Number.isFinite(changePct) ? changePct : null };
}

function scoredSignal(id: SignalBullet["id"], points: number, max: number, text: string): ScoredSignal {
  const tone = points === max ? "positive" : points > 0 ? "neutral" : "caution";
  return { bullet: { id, tone, text }, points };
}

function liquiditySignal({ liquidityUsd, fdvToLiquidity }: SignalMetrics): ScoredSignal {
  const depthPoints =
    liquidityUsd === null ? 0 : liquidityUsd >= DEEP_POOL_USD ? 25 : liquidityUsd >= THIN_POOL_USD ? 12 : 0;
  const valuationPoints = fdvToLiquidity === null ? 0 : fdvToLiquidity <= 10 ? 20 : fdvToLiquidity <= 50 ? 10 : 0;
  const reserves = liquidityUsd === null ? "Liquidity is unavailable" : `${usd.format(liquidityUsd)} in reserves`;
  const valuation = fdvToLiquidity === null ? "" : `, FDV at ${fdvToLiquidity.toFixed(1)}× liquidity`;
  const read =
    liquidityUsd === null
      ? "Slippage is hard to gauge."
      : depthPoints === 0
        ? "Small trades can move price."
        : fdvToLiquidity !== null && fdvToLiquidity > 50
          ? "Reserves are thin relative to valuation."
          : depthPoints === 25
            ? "Depth can absorb larger swaps."
            : "Larger exits can incur slippage.";
  return scoredSignal("liquidity", depthPoints + valuationPoints, 45, `${reserves}${valuation}. ${read}`);
}

function getOrderflow({ buys24h, sells24h }: Pick<SignalMetrics, "buys24h" | "sells24h">): Orderflow {
  if (buys24h === null || sells24h === null) return { swaps: null, buyShare: null };
  const swaps = buys24h + sells24h;
  return { swaps, buyShare: swaps > 0 ? buys24h / swaps : null };
}

function poolDepth(liquidityUsd: number | null): "unknown" | "thin" | "moderate" | "deep" {
  if (liquidityUsd === null) return "unknown";
  if (liquidityUsd < THIN_POOL_USD) return "thin";
  return liquidityUsd < DEEP_POOL_USD ? "moderate" : "deep";
}

function tradeBalance({ swaps, buyShare }: Orderflow): "unknown" | "quiet" | "buying" | "selling" | "balanced" {
  if (swaps === null) return "unknown";
  if (swaps < MIN_FLOW_TRADES || buyShare === null) return "quiet";
  if (buyShare > 0.55) return "buying";
  return buyShare < 0.45 ? "selling" : "balanced";
}

function clueHints(pool: Candidate, volumeTrend: VolumeTrend): ClueHints {
  const depth = {
    unknown: "Trading funds are unknown",
    thin: "Small trades can move the price",
    moderate: "Big trades can move the price",
    deep: "More funds to handle trades",
  };
  const balance = {
    unknown: "Buy and sell counts are unknown",
    quiet: "Too few trades to judge",
    buying: "More buys than sells",
    selling: "More sells than buys",
    balanced: "Buys and sells are roughly even",
  };
  const volume = {
    rising: "More money is changing hands",
    falling: "Less money is changing hands",
    steady: "Trading volume is holding steady",
    unavailable: "Recent trading history is too limited",
  };
  return {
    liquidity: depth[poolDepth(pool.liquidityUsd)],
    fdvToLiquidity:
      pool.fdvToLiquidity <= 10
        ? "More trading funds relative to token value"
        : pool.fdvToLiquidity <= 50
          ? "Limited trading funds for its value"
          : "High token value compared with trading funds",
    buySell: balance[tradeBalance(getOrderflow(pool))],
    poolAge:
      pool.poolAgeHours < 24
        ? "Trading opened less than a day ago"
        : pool.poolAgeHours < MATURE_POOL_HOURS
          ? "Less than a week of trading history"
          : "At least a week of trading history",
    volumeTrend: volume[volumeTrend],
  };
}

function orderflowSignal({ swaps, buyShare }: Orderflow, turnover: number | null): ScoredSignal {
  if (swaps === null) return scoredSignal("flow", 0, 25, "24h buy and sell counts are unavailable.");
  if (buyShare === null) return scoredSignal("flow", 0, 25, "Zero reported swaps in 24h.");

  const flowPoints = swaps >= 50 && buyShare >= 0.45 && buyShare <= 0.75 ? 15 : swaps >= 10 && buyShare >= 0.3 ? 8 : 0;
  const volumePoints =
    turnover === null ? 0 : turnover >= 0.1 && turnover <= 3 ? 10 : turnover > 0 && turnover <= 10 ? 5 : 0;
  const activity = `${Math.round(buyShare * 100)}% buys over ${swaps.toLocaleString("en-US")} swaps in 24h`;
  const traded =
    turnover === null
      ? ""
      : `, ${turnover > 0 && turnover < 0.01 ? "<0.01" : decimal.format(turnover)}× reserve turnover`;
  const read =
    swaps < 10
      ? "Thin sample."
      : buyShare < 0.45
        ? "Sell-skewed by count."
        : buyShare > 0.75
          ? "One-sided buy count."
          : turnover !== null && turnover > 10
            ? "Very high turnover for available depth."
            : "Two-way activity.";
  return scoredSignal("flow", flowPoints + volumePoints, 25, `${activity}${traded}. ${read}`);
}

function contractSignal({ mintAuthorityRevoked, freezeAuthorityRevoked, tokenProgram }: SecurityAudit): ScoredSignal {
  const authorityStatus = (revoked: boolean | null) =>
    revoked === null ? "unverified" : revoked ? "revoked" : "active";
  const points = (Number(mintAuthorityRevoked ?? 0.5) + Number(freezeAuthorityRevoked ?? 0.5)) * 10;
  const tone =
    mintAuthorityRevoked === false || freezeAuthorityRevoked === false
      ? "caution"
      : points === 20
        ? "positive"
        : "neutral";
  const program = tokenProgram === "Unknown" ? "" : `${tokenProgram} `;
  const status = `${program}mint authority ${authorityStatus(mintAuthorityRevoked)}, freeze authority ${authorityStatus(freezeAuthorityRevoked)}.`;
  const impact =
    mintAuthorityRevoked === false && freezeAuthorityRevoked === false
      ? " Supply can expand and accounts can be frozen."
      : mintAuthorityRevoked === false
        ? " Supply can still expand."
        : freezeAuthorityRevoked === false
          ? " Accounts can still be frozen."
          : "";
  return { bullet: { id: "contract", tone, text: status + impact }, points };
}

function maturitySignal(poolAgeHours: number | null): ScoredSignal {
  if (poolAgeHours === null) return scoredSignal("age", 0, 10, "Pool creation time is unavailable.");
  const points = poolAgeHours >= MATURE_POOL_HOURS ? 10 : poolAgeHours >= 24 ? 5 : 0;
  const read =
    points === 10
      ? "Established trading history."
      : points === 5
        ? "Limited trading history."
        : "Early trading can be volatile.";
  return scoredSignal("age", points, 10, `${fmtPoolAge(poolAgeHours)} old. ${read}`);
}

function explainMove(
  { priceChange24hPct: change, liquidityUsd, poolAgeHours: metricsAge }: SignalMetrics,
  { swaps, buyShare }: Orderflow,
): string {
  if (change === null) return "The 24h price change is unavailable, leaving the move unconfirmed.";

  const magnitude = Math.abs(change);
  const period = metricsAge !== null && metricsAge < 24 ? "over the available history" : "over 24h";
  const move =
    magnitude < 0.01
      ? "Price was flat " + period
      : `Price ${change > 0 ? "rose" : "fell"} ${decimal.format(magnitude)}% ${period}`;
  const thinDepth =
    liquidityUsd !== null && liquidityUsd < 10_000
      ? ` with just ${usd.format(liquidityUsd)} in reserves to absorb trades`
      : "";
  if (swaps !== null && swaps >= 10 && buyShare !== null && (buyShare >= 0.55 || buyShare <= 0.45)) {
    const buySkew = buyShare >= 0.55;
    const side = buySkew ? "buys" : "sells";
    const share = Math.round((buySkew ? buyShare : 1 - buyShare) * 100);
    const connector = magnitude >= 0.01 && buySkew !== change > 0 ? "despite" : "alongside";
    return `${move} ${connector} ${share}% ${side} by swap count${thinDepth}.`;
  }
  if (thinDepth) return `${move}${thinDepth}, leaving price sensitive to modest orders.`;
  const context =
    swaps !== null && swaps >= 10
      ? "with a roughly even buy/sell count"
      : "with too little swap data to explain the move";
  return `${move} ${context}.`;
}

function signalBreakdown(metrics: SignalMetrics, securityAudit: SecurityAudit) {
  const orderflow = getOrderflow(metrics);
  const rated = [
    liquiditySignal(metrics),
    orderflowSignal(orderflow, ratio(metrics.volume24hUsd, metrics.liquidityUsd)),
    contractSignal(securityAudit),
    maturitySignal(metrics.poolAgeHours),
  ];
  const score = rated.reduce((total, { points }) => total + points, 0);
  const riskGrade: RiskGrade = score >= 80 ? "A" : score >= 65 ? "B" : score >= 50 ? "C" : score >= 35 ? "D" : "F";
  return { signals: rated.map(({ bullet }) => bullet), riskGrade, analystTakeaway: explainMove(metrics, orderflow) };
}

function checkExtensions(ext: SecurityAudit["extensions"]): PlainEnglishFlag {
  const title = "Do additional transfer rules apply?";
  if (!ext)
    return {
      id: "extensions",
      title,
      tone: "warning",
      detail: "The RPC did not confirm Token-2022 rules. Transfer restrictions remain unknown.",
    };
  const notes = [];
  if (ext.nonTransferable) notes.push("This token blocks ordinary transfers.");
  if (ext.permanentDelegate) notes.push("A permanent delegate can transfer or burn tokens held in other accounts.");
  if (ext.transferHook) notes.push("A transfer hook runs custom program logic on transfers.");
  if (ext.feeBps.some((rate) => rate > 0))
    notes.push(
      "Configured transfer fee rates include " +
        ext.feeBps.map((rate) => rate / 100 + "%").join(" and ") +
        ". Caps and the active epoch affect the actual fee.",
    );
  return {
    id: "extensions",
    title,
    tone: ext.nonTransferable || ext.permanentDelegate ? "danger" : notes.length ? "warning" : "positive",
    detail:
      notes.join(" ") ||
      "No permanent delegate, active hook, non-transferable rule or positive configured fee was reported.",
  };
}

function preSwapVerdict(
  metrics: Pick<SignalMetrics, "liquidityUsd" | "poolAgeHours" | "buys24h" | "sells24h">,
  {
    top10HolderPct: holders,
    holderCount,
    gtScore,
  }: Pick<InspectResponse, "top10HolderPct" | "holderCount" | "gtScore">,
  audit: SecurityAudit,
) {
  const { liquidityUsd, poolAgeHours } = metrics;
  const depth = poolDepth(liquidityUsd);
  const established =
    liquidityUsd !== null &&
    liquidityUsd >= ESTABLISHED_LIQUIDITY_USD &&
    ((holderCount !== null && holderCount >= ESTABLISHED_HOLDER_COUNT) ||
      (gtScore !== null && gtScore >= ESTABLISHED_GT_SCORE));
  const riskTone = established ? "warning" : "danger";
  const poolDetails = {
    unknown: "The available trading reserves are unknown, so check what you would receive if you sold.",
    thin: "Trading reserves are low enough for even a small sale to push the price down.",
    moderate: "Trading reserves can absorb smaller trades, while a large sale could push the price down.",
    deep: "The available trading reserves usually make it easier to sell.",
  };
  const concentrated = holders !== null && holders >= 50;
  const concentrationDetail =
    holders === null
      ? "The largest wallets’ holdings are unknown, so check who owns the tokens before swapping."
      : `Up to ten of the largest reported wallets hold ${decimal.format(holders)}% of all tokens${
          holders >= 25 ? ", so sales by a few holders could push the price down" : ""
        }.${
          established && concentrated
            ? " This can include DAO treasury or vesting tokens, so check who controls those wallets."
            : ""
        }`;

  const { mintAuthorityRevoked, freezeAuthorityRevoked } = audit;
  const active = mintAuthorityRevoked === false || freezeAuthorityRevoked === false;
  const revoked = mintAuthorityRevoked === true && freezeAuthorityRevoked === true;
  const permissions = [
    mintAuthorityRevoked === false ? "create more tokens" : null,
    freezeAuthorityRevoked === false ? "freeze token accounts" : null,
  ]
    .filter(Boolean)
    .join(" and ");
  const contractDetail = active
    ? `An account can still ${permissions}, which could affect what you can sell or receive.${
        established ? " Established tokens sometimes keep these powers for governance, so check who controls them." : ""
      }`
    : revoked
      ? "The built-in controls for creating more tokens and freezing accounts are both turned off."
      : "Some controls could not be verified, so check who can create more tokens or freeze accounts before swapping.";

  const balance = tradeBalance(getOrderflow(metrics));
  const flowDetails = {
    unknown: "Today's buy and sell counts are unavailable, so check recent trading activity before swapping.",
    quiet: "The main pool reported too few trades in the past day to judge recent demand.",
    buying: "The main pool recorded more buys than sells in the past day.",
    selling: "The main pool recorded more sells than buys in the past day, so check the latest price before swapping.",
    balanced: "The main pool recorded roughly equal numbers of buys and sells in the past day.",
  };
  const mature = poolAgeHours !== null && poolAgeHours >= MATURE_POOL_HOURS;
  const plainEnglishFlags: PlainEnglishFlag[] = [
    {
      id: "liquidity",
      title: "How easy is it to sell?",
      tone: depth === "thin" ? "danger" : depth === "deep" ? "positive" : "warning",
      detail: poolDetails[depth],
    },
    {
      id: "holders",
      title: "Who holds the tokens?",
      tone: concentrated ? riskTone : holders === null || holders >= 25 ? "warning" : "positive",
      detail: concentrationDetail,
    },
    {
      id: "contract",
      title: "Who can create or freeze tokens?",
      tone: active ? riskTone : revoked ? "positive" : "warning",
      detail: contractDetail,
    },
    {
      id: "flow",
      title: "Are more trades buys or sells?",
      tone: balance === "buying" || balance === "balanced" ? "positive" : "warning",
      detail: flowDetails[balance],
    },
    {
      id: "age",
      title: "How long has it traded?",
      tone: mature ? "positive" : "warning",
      detail:
        poolAgeHours === null
          ? "The main pool's age is unknown, so its trading history is hard to judge."
          : mature
            ? "The main pool has been open for at least a week."
            : "The main pool is less than a week old, so there is little trading history to go on.",
    },
  ];

  const extension = audit.tokenProgram === "Token-2022" ? checkExtensions(audit.extensions) : null;
  if (extension) plainEnglishFlags.push(extension);
  const verdict: PreSwapVerdict = plainEnglishFlags.some(({ tone }) => tone === "danger")
    ? "HIGH_RUG_RISK"
    : plainEnglishFlags.some(({ tone }) => tone === "warning")
      ? "PROCEED_WITH_CAUTION"
      : "SAFE_TO_EXPLORE";
  const exitSummary = {
    unknown: "Selling costs are hard to gauge",
    thin: "Selling could move the price sharply",
    moderate: "Larger sales could get a worse price",
    deep: "Available reserves should make selling easier",
  }[depth];
  const authoritySummary = active
    ? `someone can still ${permissions}`
    : revoked
      ? "mint and freeze powers are off"
      : "some token powers remain unverified";
  const flowSummary = {
    unknown: "the recent mix of buys and sells is unknown",
    quiet: "there have been few recent swaps",
    buying: "recent trade counts favor buying",
    selling: "recent trade counts favor selling",
    balanced: "recent buys and sells were roughly even",
  }[balance];
  const ownershipSummary =
    holders === null
      ? "the largest wallets’ share is unknown"
      : holders >= 25
        ? `a few wallets hold ${decimal.format(holders)}% of the supply`
        : flowSummary;
  const plainEnglishSummary =
    (extension && extension.tone !== "positive" ? extension.detail + " " : "") +
    `${exitSummary}, ${authoritySummary}, and ${ownershipSummary}.`;
  return { verdict, plainEnglishSummary, plainEnglishFlags };
}

function candidate(pool: DiscoveryPool, nowMs: number): Candidate | null {
  const { liquidityUsd, fdvUsd, priceChange24hPct, buys24h, sells24h } = pool;
  const fdvToLiquidity = ratio(fdvUsd, liquidityUsd);
  const poolAgeHours = poolAge(pool.createdAtMs, nowMs);
  if (
    COMMON_BASE_MINTS.has(pool.mint) ||
    liquidityUsd === null ||
    liquidityUsd < MIN_LIQUIDITY_USD ||
    fdvUsd === null ||
    fdvUsd <= 0 ||
    fdvUsd > MAX_FDV_USD ||
    fdvToLiquidity === null ||
    priceChange24hPct === null ||
    Math.abs(priceChange24hPct) < CLEAR_MOVE_PCT ||
    buys24h === null ||
    sells24h === null ||
    buys24h + sells24h < 5 ||
    poolAgeHours === null
  ) {
    return null;
  }
  return {
    ...pool,
    liquidityUsd,
    fdvToLiquidity,
    priceChange24hPct,
    buys24h,
    sells24h,
    poolAgeHours,
    verdict: priceChange24hPct > 0 ? "UP" : "DOWN",
  };
}

async function loadCandidates(nowMs: number): Promise<Candidate[]> {
  const unique = new Map<string, Candidate>();
  const failures: unknown[] = [];
  for (const page of [1, 2, 3]) {
    const feeds = await Promise.allSettled([
      getDiscoveryPools("trending_pools", page),
      getDiscoveryPools("new_pools", page),
    ]);
    for (const feed of feeds) {
      if (feed.status === "rejected") {
        failures.push(feed.reason);
        continue;
      }
      for (const pool of feed.value) {
        const current = candidate(pool, nowMs);
        if (!current) continue;
        const previous = unique.get(current.mint);
        if (
          !previous ||
          current.liquidityUsd > previous.liquidityUsd ||
          (current.liquidityUsd === previous.liquidityUsd && current.address < previous.address)
        ) {
          unique.set(current.mint, current);
        }
      }
    }
    const candidates = [...unique.values()];
    if (candidates.length >= ROUND_COUNT && new Set(candidates.map((item) => item.verdict)).size === 2) {
      return candidates;
    }
    if (feeds.every((feed) => feed.status === "rejected" || feed.value.length === 0)) break;
  }
  if (failures.length > 0) throw failures[0];
  throw new ApiError(
    "INSUFFICIENT_POOLS",
    503,
    "CoinGecko has too few qualifying Solana movers for five rounds right now.",
  );
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function buildRoundSnapshots(nowMs: number, seed: string): Promise<RoundSnapshot[]> {
  const candidates = await loadCandidates(nowMs);
  const ranked = candidates.map((pool) => ({ pool, rank: digest(`${seed}:${pool.mint}`) }));
  ranked.sort((a, b) => a.rank.localeCompare(b.rank, "en"));

  const selected = new Set<Candidate>();
  for (const verdict of ["UP", "DOWN"] as const) {
    for (const { pool } of ranked.filter(({ pool }) => pool.verdict === verdict).slice(0, 2)) selected.add(pool);
  }
  for (const { pool } of ranked) {
    if (selected.size === ROUND_COUNT) break;
    selected.add(pool);
  }

  return Promise.all(
    ranked
      .filter(({ pool }) => selected.has(pool))
      .map(async ({ pool, rank }) => {
        let ohlcvClosePrices: number[];
        try {
          ohlcvClosePrices = await getHourlyClosePrices(pool.address);
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          ohlcvClosePrices = [];
        }
        return { pool, rank, ohlcvClosePrices };
      }),
  );
}

function enrichRounds(snapshots: RoundSnapshot[], focus?: Skill): Promise<Drill[]> {
  const order = skillOrder(parseInt(snapshots[0].rank.slice(0, 4), 16), focus);
  return Promise.all(
    snapshots.map(async ({ pool, rank, ohlcvClosePrices }, i) => {
      const {
        mint,
        name,
        symbol,
        dex,
        verdict,
        liquidityUsd,
        fdvToLiquidity,
        buys24h,
        sells24h,
        poolAgeHours,
        priceUsd,
        priceChange24hPct,
      } = pool;
      const [securityAudit, holders] = await Promise.all([
        getSecurityAudit(mint),
        order[i] === "holders" ? getTop10HolderPct(mint) : null,
      ]);
      const { signals, analystTakeaway } = signalBreakdown(pool, securityAudit);
      const volumeTrend = volumeClue(pool, poolAgeHours);
      const clues = {
        liquidityUsd,
        fdvToLiquidity,
        transactions24h: buys24h + sells24h,
        buySellRatio: ratio(buys24h, sells24h),
        poolAgeHours,
        volumeTrend,
        securityAudit,
        clueHints: clueHints(pool, volumeTrend.direction),
      };
      return {
        id: randomUUID(),
        clues,
        ...exercise(order[i], clues, holders, parseInt(rank.slice(4, 8), 16), order[i] === focus ? i / 2 : 0),
        reveal: {
          verdict,
          poolAddress: pool.address,
          name,
          symbol,
          mint,
          dex,
          priceUsd,
          priceChange24hPct,
          ohlcvClosePrices,
          securityAudit,
          signals,
          analystTakeaway,
          ...getTokenLinks(mint),
        },
      };
    }),
  );
}

export async function getDailyChallenge(): Promise<Challenge> {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  if (daily?.date !== date) {
    const result = dailySet(date, async () => enrichRounds(await buildRoundSnapshots(now.getTime(), date)));
    daily = { date, result };
    void result.catch(() => {
      if (daily?.result === result) daily = undefined;
    });
  }

  const rounds = await daily.result;
  return createRun(
    "daily",
    date,
    rounds.map((r) => ({ ...r, id: randomUUID() })),
  );
}

export async function getPractice(focus?: Skill): Promise<Challenge> {
  const snapshots = await buildRoundSnapshots(Date.now(), randomUUID());
  return createRun("practice", new Date().toISOString().slice(0, 10), await enrichRounds(snapshots, focus));
}

export async function inspectToken(mint: string): Promise<InspectResponse> {
  const [{ snapshot, info, top10HolderPct }, securityAudit] = await Promise.all([
    getTokenSnapshot(mint).then(async (snapshot) => {
      const [info, top10HolderPct] = await Promise.all([getTokenInfo(mint), getTop10HolderPct(mint)]);
      return { snapshot, info, top10HolderPct };
    }),
    getSecurityAudit(mint),
  ]);
  const { topPool, fdvUsd, observedAtMs, ...token } = snapshot;
  const liquidityUsd = topPool?.liquidityUsd ?? null;
  const buys24h = topPool?.buys24h ?? null;
  const sells24h = topPool?.sells24h ?? null;
  const metrics = {
    fdvUsd,
    fdvToLiquidity: ratio(fdvUsd, liquidityUsd),
    buySellRatio: ratio(buys24h, sells24h),
    transactions24h: buys24h === null || sells24h === null ? null : buys24h + sells24h,
    poolAgeHours: poolAge(topPool?.createdAtMs ?? null, observedAtMs),
    poolAddress: topPool?.address ?? null,
    priceChange24hPct: topPool?.priceChange24hPct ?? null,
  };
  const signalMetrics = { ...metrics, liquidityUsd, buys24h, sells24h, volume24hUsd: token.volume24hUsd };
  const holders = { top10HolderPct, holderCount: info?.holderCount ?? null, gtScore: info?.gtScore ?? null };
  const { riskGrade, signals, analystTakeaway } = signalBreakdown(signalMetrics, securityAudit);
  return {
    ...token,
    observedAtMs,
    tokenReservesUsd: token.liquidityUsd,
    liquidityUsd,
    buys24h,
    sells24h,
    riskGrade,
    securityAudit,
    signals,
    analystTakeaway,
    metrics,
    ...preSwapVerdict(signalMetrics, holders, securityAudit),
    ...holders,
    tokenInfo: info?.tokenInfo ?? null,
    ...getTokenLinks(mint),
  };
}
