"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { fmtPoolAge } from "../lib/format";
import type {
  ApiErrorResponse,
  ExitQuote,
  InspectResponse,
  PlainEnglishFlag,
  PreSwapVerdict,
  SecurityAudit,
} from "../types/game";
import {
  CoinGeckoAttribution,
  fmtCompactUsd,
  fmtInt,
  fmtPrice,
  prefersReducedMotion,
  truncateMiddle,
} from "./RevealCard";

export interface PreSwapRequest {
  mint: string;
  /** Bumped on every request so the same mint can be re-checked. */
  nonce: number;
}

export interface LatestRevealed {
  mint: string;
  symbol: string;
}

const DEMOS = [
  { label: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { label: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { label: "WIF", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
] as const;

const VERDICT: Record<PreSwapVerdict, { label: string; icon: string; box: string; text: string; glow: string }> = {
  SAFE_TO_EXPLORE: {
    label: "No major flags found",
    icon: "✓",
    box: "border-emerald-400/45 bg-emerald-400/10",
    text: "text-emerald-300",
    glow: "rgba(52,211,153,0.22)",
  },
  PROCEED_WITH_CAUTION: {
    label: "Proceed with Caution",
    icon: "⚠",
    box: "border-amber-400/45 bg-amber-400/10",
    text: "text-amber-300",
    glow: "rgba(251,191,36,0.2)",
  },
  HIGH_RUG_RISK: {
    label: "Major risk flags",
    icon: "✕",
    box: "border-rose-500/50 bg-rose-500/10",
    text: "text-rose-400",
    glow: "rgba(244,63,94,0.22)",
  },
};

const FLAG_TONE: Record<PlainEnglishFlag["tone"], { icon: string; cls: string; title: string }> = {
  positive: { icon: "✓", cls: "border-emerald-400/40 bg-emerald-400/15 text-emerald-300", title: "text-white/90" },
  warning: { icon: "!", cls: "border-amber-400/40 bg-amber-400/15 text-amber-300", title: "text-white/90" },
  danger: { icon: "✕", cls: "border-rose-500/45 bg-rose-500/15 text-rose-400", title: "text-white/90" },
};

type State =
  | { status: "idle" }
  | { status: "loading"; mint: string }
  | { status: "error"; mint: string; code: string; message: string }
  | { status: "ready"; data: InspectResponse };

function friendlyError(code: string, message: string): string {
  switch (code) {
    case "INVALID_MINT":
      return "That doesn't look like a Solana token address. Double-check you pasted the full mint.";
    case "TOKEN_NOT_FOUND":
    case "INSUFFICIENT_POOLS":
      return "We couldn't find a trading pool for this token yet. Brand-new or dead tokens often have none.";
    case "RATE_LIMITED":
    case "UPSTREAM_RATE_LIMIT":
      return "Too many checks at once. Wait a few seconds and hit Retry.";
    case "COINGECKO_CONFIG":
      return "The server's CoinGecko API key is missing or invalid.";
    default:
      return message || "Something went wrong. Please retry.";
  }
}

export function PreSwapCheckView({
  request,
  latest,
}: {
  request: PreSwapRequest | null;
  latest: LatestRevealed | null;
}) {
  const [input, setInput] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const reqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const inspect = useCallback(async (raw: string) => {
    const m = raw.trim();
    if (!m) return;
    setInput(m);
    const req = ++reqRef.current;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setState({ status: "loading", mint: m });
    try {
      const res = await fetch(`/api/inspect?mint=${encodeURIComponent(m)}`, { cache: "no-store", signal: ac.signal });
      const body: unknown = await res.json().catch(() => null);
      if (ac.signal.aborted || req !== reqRef.current) return;
      if (!res.ok || !body) {
        const err = (body as ApiErrorResponse | null)?.error;
        setState({
          status: "error",
          mint: m,
          code: err?.code ?? "INTERNAL_ERROR",
          message: err?.message ?? `Request failed (${res.status}).`,
        });
        return;
      }
      setState({ status: "ready", data: body as InspectResponse });
    } catch {
      if (ac.signal.aborted || req !== reqRef.current) return;
      setState({
        status: "error",
        mint: m,
        code: "UPSTREAM_UNAVAILABLE",
        message: "Network error. Check your connection and retry.",
      });
    }
  }, []);

  useEffect(() => {
    if (request?.mint) void inspect(request.mint);
  }, [request?.mint, request?.nonce, inspect]);

  const loading = state.status === "loading";
  const pill =
    "tactile rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-white/80 hover:border-gem/50 hover:text-gem disabled:opacity-50";

  return (
    <section className="mx-auto w-full max-w-2xl" aria-label="Pre-swap token check">
      <div className="glass rounded-3xl p-5 sm:p-6">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void inspect(input);
          }}
        >
          <label htmlFor="preswap-mint" className="sr-only">
            Solana token mint address
          </label>
          <input
            id="preswap-mint"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Paste any Solana token address…"
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-4 py-3 font-mono text-sm text-white placeholder:text-white/30 focus:border-pulse/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="tactile rounded-xl bg-gradient-to-r from-pulse to-gem px-5 py-3 text-sm font-bold text-ink disabled:opacity-50"
          >
            {loading ? "Checking…" : "Check token"}
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="telemetry-label mr-1">Try one</span>
          {DEMOS.map((d) => (
            <button key={d.mint} type="button" disabled={loading} onClick={() => void inspect(d.mint)} className={pill}>
              ${d.label}
            </button>
          ))}
          {latest ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void inspect(latest.mint)}
              className="tactile rounded-full border border-pulse/45 bg-pulse/15 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-white hover:bg-pulse/25 disabled:opacity-50"
            >
              ↺ Last revealed · ${latest.symbol.slice(0, 16)}
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4">
        {state.status === "idle" ? (
          <div className="glass fade-in rounded-3xl p-6 text-center">
            <p className="text-3xl" aria-hidden="true">
              🛡️
            </p>
            <p className="mt-2 text-base font-semibold">Start with a real Solana token.</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-white/55">
              Paste an address or tap a demo token. Check ownership, token controls and selling conditions without
              connecting a wallet.
            </p>
          </div>
        ) : null}

        {state.status === "loading" ? <AuditScanner key={state.mint} /> : null}

        {state.status === "error" ? (
          <div className="glass pop-in rounded-3xl border-rose-500/40 p-6 text-center" role="alert">
            <p className="text-2xl" aria-hidden="true">
              😕
            </p>
            <p className="mt-2 text-base font-semibold">We couldn&apos;t check this token</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-white/65">{friendlyError(state.code, state.message)}</p>
            <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/30">
              {state.code.replaceAll("_", " ")}
            </p>
            <button
              type="button"
              onClick={() => void inspect(state.mint)}
              className="tactile mt-4 rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-ink"
            >
              Retry
            </button>
          </div>
        ) : null}

        {state.status === "ready" ? <CheckResult key={state.data.mint} data={state.data} /> : null}
      </div>
    </section>
  );
}

/** rAF ease-out count-up. Renders the final value instantly under prefers-reduced-motion. */
function useCountUp(target: number | null, ms = 900): number | null {
  const [v, setV] = useState<number | null>(() =>
    target == null || !Number.isFinite(target) ? null : prefersReducedMotion() ? target : 0,
  );
  useEffect(() => {
    if (target == null || !Number.isFinite(target)) {
      setV(null);
      return;
    }
    if (prefersReducedMotion()) {
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

const SCAN_STEPS = [
  { title: "Contract authorities", detail: "Reading mint & freeze authority" },
  { title: "Holder concentration", detail: "Summing the top-10 wallet share" },
  { title: "Pool depth & exit", detail: "Measuring live CoinGecko liquidity" },
] as const;

/** 3-step live audit scanner shown while the inspect request is in flight. */
function AuditScanner() {
  const [step, setStep] = useState(0);
  const [tenths, setTenths] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const e = t - t0;
      setTenths(Math.floor(e / 100));
      setStep(Math.min(SCAN_STEPS.length - 1, Math.floor(e / 750)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="glass fade-in rounded-3xl p-5 sm:p-6" aria-busy="true" aria-label="Running safety check">
      <div className="flex items-center justify-between">
        <p className="telemetry-label">Live audit scan</p>
        <span className="font-mono text-[11px] tabular-nums text-white/50">{(tenths / 10).toFixed(1)}s</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full origin-left bg-gradient-to-r from-pulse to-gem transition-transform duration-500 motion-reduce:transition-none"
          style={{ transform: `scaleX(${(step + 1) / (SCAN_STEPS.length + 0.5)})` }}
        />
      </div>
      <ol className="mt-4 space-y-3" aria-live="polite">
        {SCAN_STEPS.map((s, i) => {
          const status = i < step ? "done" : i === step ? "active" : "pending";
          return (
            <li
              key={s.title}
              className={`flex items-center gap-3 transition-opacity ${status === "pending" ? "opacity-40" : "opacity-100"}`}
            >
              <span className="grid h-6 w-6 shrink-0 place-items-center" aria-hidden="true">
                {status === "done" ? (
                  <span className="grid h-6 w-6 place-items-center rounded-full border border-emerald-400/40 bg-emerald-400/15 text-xs font-black text-emerald-300">
                    ✓
                  </span>
                ) : status === "active" ? (
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-gem/25 border-t-gem motion-reduce:animate-none" />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-white/30" />
                )}
              </span>
              <span>
                <span className="block text-sm font-semibold text-white/90">
                  <span className="font-mono text-[10px] text-white/40">0{i + 1} · </span>
                  {s.title}
                  <span className="sr-only">
                    {" "}
                    {status === "done" ? "completed" : status === "active" ? "in progress" : "pending"}
                  </span>
                </span>
                <span className="block text-[12px] text-white/50">{s.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-center font-mono text-[11px] uppercase tracking-[0.16em] text-white/35">
        Reading live onchain data from CoinGecko…
      </p>
    </div>
  );
}

function CountStat({ label, value, format }: { label: string; value: number | null; format: (v: number) => string }) {
  const v = useCountUp(value);
  return (
    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
      <p className="telemetry-label">{label}</p>
      <p className="mt-1 break-all font-mono text-sm font-bold tabular-nums text-white sm:text-lg">
        <span className="sr-only">{value == null ? "not reported" : format(value)}</span>
        <span aria-hidden="true">{v == null ? "—" : format(v)}</span>
      </p>
    </div>
  );
}

/* ---------- exit slippage simulator ---------- */

const TRADE_MIN = 100;
const TRADE_MAX = 25_000;
const PRESETS = [250, 1_000, 5_000, 10_000] as const;

function posToTrade(pos: number): number {
  const raw = TRADE_MIN * Math.pow(TRADE_MAX / TRADE_MIN, pos / 1000);
  const stepSize = raw < 1_000 ? 10 : raw < 10_000 ? 50 : 100;
  return Math.min(TRADE_MAX, Math.max(TRADE_MIN, Math.round(raw / stepSize) * stepSize));
}
function tradeToPos(t: number): number {
  return Math.round((1000 * Math.log(t / TRADE_MIN)) / Math.log(TRADE_MAX / TRADE_MIN));
}
function fmtUsdWhole(v: number): string {
  return `$${Math.round(v).toLocaleString("en-US")}`;
}
function fmtPresetLabel(v: number): string {
  return v >= 1000 ? `$${v / 1000}K` : `$${v}`;
}

function LiveQuote({ mint, trade }: { mint: string; trade: number }) {
  const [quote, setQuote] = useState<ExitQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!quote) return;
    const timer = window.setTimeout(() => setExpired(true), 30000);
    return () => window.clearTimeout(timer);
  }, [quote]);
  async function requestQuote() {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    setBusy(true);
    setQuote(null);
    setError("");
    setExpired(false);
    try {
      const res = await fetch("/api/quote?" + new URLSearchParams({ mint, usd: String(trade) }), {
        cache: "no-store",
        signal: ac.signal,
      });
      const data = await res.json();
      if (ac.signal.aborted) return;
      if (!res.ok) setError(data.error?.message ?? "No current quote. Try another size.");
      else setQuote(data);
    } catch {
      if (!ac.signal.aborted) setError("Quote unavailable. Try again later.");
    } finally {
      if (!ac.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="mt-4 rounded-xl border border-violet-400/30 bg-violet-500/[.08] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-xs font-semibold text-violet-200">Jupiter · Token → USDC</p>
        <button
          type="button"
          data-quote
          onClick={requestQuote}
          disabled={busy}
          className="tactile rounded-lg bg-violet-200 px-3 py-2 text-xs font-bold text-ink disabled:opacity-60"
        >
          {busy ? "Checking route…" : quote ? "Refresh quote" : "Get live quote"}
        </button>
      </div>
      <div role="status">
        {error && <p className="mt-3 text-sm text-amber-200">{error}</p>}
        {quote && (
          <>
            <p className="mt-3 text-xl font-bold">
              {quote.usdc.toLocaleString("en-US", { maximumFractionDigits: 6 })} USDC from Jupiter
            </p>
            <p className="mt-1 text-xs text-white/75">
              For {quote.inputTokens.toLocaleString("en-US", { maximumSignificantDigits: 8 })} tokens
              {quote.priceImpact !== null && <> · Route impact {quote.priceImpact.toFixed(2)}%</>} ·{" "}
              {quote.fetchedAt.slice(11, 19)} UTC
            </p>
            {expired && <p className="mt-1 text-xs text-amber-300">Over 30 seconds old. Refresh for a new route.</p>}
          </>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-white/65">
        CoinGecko price sets the token quantity. Quotes can change. No wallet or trade required.
      </p>
    </div>
  );
}

function SlippageSim({ liquidityUsd, mint }: { liquidityUsd: number | null; mint: string }) {
  const [trade, setTrade] = useState(1_000);
  const liq = liquidityUsd != null && Number.isFinite(liquidityUsd) && liquidityUsd > 0 ? liquidityUsd : null;
  const impact = liq == null ? null : (trade / (liq + trade)) * 100;
  const level = impact == null ? "none" : impact < 1 ? "ok" : impact < 5 ? "warning" : "danger";
  const bar = level === "danger" ? "bg-rose-500" : level === "warning" ? "bg-amber-400" : "bg-emerald-400";
  const txt = level === "danger" ? "text-rose-400" : level === "warning" ? "text-amber-300" : "text-emerald-300";
  const pos = tradeToPos(trade);
  return (
    <Card title="Test an exit" subtitle="Select a hypothetical sale size and check the available route.">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor="slip-range" className="text-[12px] text-white/55">
          Trade size
        </label>
        <span className="font-mono text-2xl font-bold tabular-nums text-white">{fmtUsdWhole(trade)}</span>
      </div>
      <input
        id="slip-range"
        type="range"
        min={0}
        max={1000}
        step={1}
        value={pos}
        onChange={(e) => setTrade(posToTrade(Number(e.target.value)))}
        aria-valuetext={fmtUsdWhole(trade)}
        className="slip-range mt-3"
        style={{ "--fill": `${pos / 10}%` } as React.CSSProperties}
      />
      <div className="mt-1 flex justify-between font-mono text-[10px] text-white/35">
        <span>$100</span>
        <span>$25K</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setTrade(p)}
            aria-pressed={trade === p}
            className={`tactile rounded-full border px-3 py-1 font-mono text-[11px] font-semibold ${
              trade === p
                ? "border-gem/60 bg-gem/15 text-gem"
                : "border-white/10 bg-white/5 text-white/70 hover:border-gem/40"
            }`}
          >
            {fmtPresetLabel(p)}
          </button>
        ))}
      </div>

      <LiveQuote mint={mint} trade={trade} key={trade} />
      {impact == null ? (
        <div className="mt-4 rounded-xl border border-dashed border-white/10 p-3 text-center text-[12.5px] text-white/55">
          Pool reserves unavailable. The reserve estimate is disabled.
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-white/5 bg-white/[0.03] p-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[12px] text-white/55">Pool depth estimate</span>
            <span className={`font-mono text-xl font-bold tabular-nums ${txt}`}>
              −{impact < 0.01 ? "<0.01" : impact.toFixed(2)}%
            </span>
          </div>
          <div
            className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Number(impact.toFixed(2))}
            aria-label="Reserve model estimate"
          >
            <div
              className={`impact-fill h-full ${bar}`}
              style={{ width: `${Math.min(100, Math.max(1.5, impact * 2))}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-white/60">Reserve model only · pool {fmtCompactUsd(liq)}</p>
        </div>
      )}
      <p className="mt-2 text-[10.5px] leading-snug text-white/35">
        This rough comparison uses trade size ÷ (reserves + trade size). It ignores routes, fees and pool curves.
      </p>
    </Card>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="glass rounded-2xl p-4 sm:p-5">
      <p className="text-sm font-bold text-white">{title}</p>
      <p className="mb-3 text-[12px] text-white/45">{subtitle}</p>
      {children}
    </div>
  );
}

function AuthorityRow({ name, revoked, meaning }: { name: string; revoked: boolean | null; meaning: string }) {
  const view =
    revoked == null
      ? {
          badge: `${name} unverified`,
          cls: "border-white/15 bg-white/5 text-white/50",
          note: "We couldn't confirm this one. Treat it as unknown.",
        }
      : revoked
        ? {
            badge: `${name} Revoked ✓`,
            cls: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
            note: "This built-in permission has been revoked.",
          }
        : { badge: `${name} Active ⚠`, cls: "border-amber-400/45 bg-amber-400/10 text-amber-300", note: meaning };
  return (
    <li className="flex flex-col gap-1">
      <span className={`w-fit rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${view.cls}`}>
        {view.badge}
      </span>
      <span className="text-[12.5px] leading-snug text-white/60">{view.note}</span>
    </li>
  );
}

function ContractCard({ audit, rule }: { audit: SecurityAudit; rule?: PlainEnglishFlag }) {
  return (
    <Card title="Token controls" subtitle="Which permissions still exist?">
      <ul className="space-y-3">
        <AuthorityRow
          name="Mint"
          revoked={audit.mintAuthorityRevoked}
          meaning="The mint authority can increase supply."
        />
        <AuthorityRow
          name="Freeze"
          revoked={audit.freezeAuthorityRevoked}
          meaning="The freeze authority can freeze token accounts."
        />
      </ul>
      {rule && (
        <p className={`mt-3 rounded-lg bg-black/20 p-2.5 text-xs leading-relaxed ${FLAG_TONE[rule.tone].title}`}>
          {rule.detail}
        </p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <span className="rounded-md border border-pulse/40 bg-pulse/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-pulse">
          {audit.tokenProgram === "Unknown" ? "Program unknown" : audit.tokenProgram}
        </span>
        <span className="text-[11.5px] text-white/45">
          {audit.tokenProgram === "Token-2022"
            ? "Additional transfer rules may apply."
            : audit.tokenProgram === "SPL"
              ? "Standard Solana token."
              : "Token standard not reported."}
        </span>
      </div>
    </Card>
  );
}

function WhaleCard({ pct, holders }: { pct: number | null; holders: number | null }) {
  if (pct == null || !Number.isFinite(pct)) {
    return (
      <Card title="Large holders" subtitle="Do a few wallets own most of it?">
        <div className="rounded-xl border border-dashed border-white/10 p-4 text-center">
          <p className="text-sm text-white/60">Holder data isn&apos;t available for this token yet.</p>
          {holders != null ? <p className="mt-1 font-mono text-xs text-white/45">{fmtInt(holders)} holders</p> : null}
          <p className="mt-1 text-[11.5px] text-white/40">
            Check the holder list on Solscan before buying a large amount.
          </p>
        </div>
      </Card>
    );
  }
  const v = Math.max(0, Math.min(100, pct));
  const level = v >= 50 ? "danger" : v >= 25 ? "warning" : "ok";
  const bar = level === "danger" ? "bg-rose-500" : level === "warning" ? "bg-amber-400" : "bg-emerald-400";
  const txt = level === "danger" ? "text-rose-400" : level === "warning" ? "text-amber-300" : "text-emerald-300";
  const note =
    level === "danger"
      ? "A handful of wallets own most of the supply. If they sell, the price can crash."
      : level === "warning"
        ? "Ownership is fairly concentrated. Big holders selling could move the price a lot."
        : "The reported top wallets hold under 25%. Multiple addresses can share an owner.";
  return (
    <Card title="Large holders" subtitle="Do a few wallets own most of it?">
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] text-white/55">Top 10 holders own</span>
        <span className={`font-mono text-2xl font-bold ${txt}`}>{v.toFixed(1)}%</span>
      </div>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v)}
        aria-label="Top 10 holders share of supply"
      >
        <div className={`h-full ${bar} transition-[width] duration-700`} style={{ width: `${v}%` }} />
      </div>
      {holders != null ? (
        <p className="mt-2 font-mono text-[11px] text-white/50">{fmtInt(holders)} wallets hold this token</p>
      ) : null}
      <p className={`mt-2 text-[12.5px] leading-snug ${level === "ok" ? "text-white/60" : txt}`}>{note}</p>
    </Card>
  );
}

function PoolRow({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.03] p-3">
      <p className="text-[11.5px] text-white/50">{label}</p>
      <p className="mt-0.5 font-mono text-lg font-semibold text-white">{value}</p>
      <p className="mt-0.5 text-[11.5px] leading-snug text-white/50">{note}</p>
    </div>
  );
}

function PoolCard({ data }: { data: InspectResponse }) {
  const liq = data.liquidityUsd;
  const vol = data.volume24hUsd;
  const buys = data.buys24h;
  const sells = data.sells24h;
  const age = data.metrics.poolAgeHours;
  const total = buys == null || sells == null ? 0 : buys + sells;
  const buyShare = total > 0 ? ((buys ?? 0) / total) * 100 : 50;

  const liqNote =
    liq == null
      ? "Pool size not reported."
      : liq >= 500_000
        ? "Larger reserves usually reduce price impact. Check a route for your amount."
        : liq >= 50_000
          ? "Larger sales can move the price."
          : "Thin pool. Even small sells can drop the price a lot.";
  const volNote =
    vol == null
      ? "Trading activity not reported."
      : vol >= 100_000
        ? "High turnover. Volume alone cannot guarantee an exit."
        : vol >= 5_000
          ? "Some trading activity."
          : "Very little trading. It may be hard to exit.";
  const flowNote =
    total === 0
      ? "No trades recorded in the last day."
      : buyShare >= 55
        ? "Buy trades outnumber sell trades."
        : buyShare <= 45
          ? "Sell trades outnumber buy trades."
          : "Buy and sell counts are roughly balanced.";
  const ageNote =
    age == null
      ? "Pool age not reported."
      : age < 24
        ? "Only a partial day of trading is available."
        : age < 24 * 7
          ? "Less than a week old. Still early."
          : "Has been trading for a while.";

  return (
    <Card title="Pool Depth & Exit Ease" subtitle="If you buy, how easy is it to sell later?">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <PoolRow label="Money in the pool" value={fmtCompactUsd(liq)} note={liqNote} />
        <PoolRow label="Traded in 24h" value={fmtCompactUsd(vol)} note={volNote} />
        <PoolRow label="Pool age" value={fmtPoolAge(age)} note={ageNote} />
      </div>
      {buys == null || sells == null || !total ? (
        <p className="mt-3 text-xs text-white/60">
          {buys == null || sells == null ? "Trade counts unavailable." : "No trades reported."}
        </p>
      ) : (
        <div className="mt-3 rounded-xl border border-white/5 bg-white/[0.03] p-3">
          <div className="flex items-center justify-between text-[11.5px] text-white/50">
            <span>Buys vs. sells · 24h</span>
            <span className="font-mono">{fmtInt(total)} trades</span>
          </div>
          <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-rose-500/70">
            <div className="h-full bg-emerald-400" style={{ width: `${buyShare}%` }} />
          </div>
          <div className="mt-1.5 flex justify-between font-mono text-[11px]">
            <span className="text-emerald-300">{fmtInt(buys)} buys</span>
            <span className="text-rose-400">{fmtInt(sells)} sells</span>
          </div>
          <p className="mt-1.5 text-[12.5px] text-white/60">{flowNote}</p>
        </div>
      )}
    </Card>
  );
}

function Checklist({ flags }: { flags: PlainEnglishFlag[] }) {
  return (
    <Card title="Risk checklist" subtitle="How to read the evidence behind each check.">
      {flags.length === 0 ? (
        <p className="text-sm text-white/50">No checklist items came back for this token.</p>
      ) : (
        <ul className="space-y-2.5">
          {flags.map((f, i) => {
            const t = FLAG_TONE[f.tone];
            return (
              <li key={f.id ?? `${f.title}-${i}`} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs font-black ${t.cls}`}
                >
                  {t.icon}
                </span>
                <span>
                  <span className={`block text-sm font-semibold ${t.title}`}>
                    <span className="sr-only">
                      {f.tone === "positive" ? "Good: " : f.tone === "warning" ? "Caution: " : "Danger: "}
                    </span>
                    {f.title}
                  </span>
                  <span className="block text-[12.5px] leading-snug text-white/60">{f.detail}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function CheckResult({ data }: { data: InspectResponse }) {
  const v = VERDICT[data.verdict] ?? VERDICT.PROCEED_WITH_CAUTION;
  const [copied, setCopied] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copyMint = async () => {
    let fb = "Copied!";
    try {
      await navigator.clipboard.writeText(data.mint);
    } catch {
      fb = "Copy failed";
    }
    window.clearTimeout(timer.current);
    setCopied(fb);
    timer.current = window.setTimeout(() => setCopied(""), 1800);
  };

  return (
    <div className="pop-in space-y-3">
      <div className={`glass relative overflow-hidden rounded-3xl border p-5 sm:p-6 ${v.box}`} role="status">
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full blur-3xl"
          style={{ background: v.glow }}
        />
        <div className="relative flex items-center gap-3">
          <span
            aria-hidden="true"
            className={`grid h-11 w-11 place-items-center rounded-2xl border text-xl font-black ${v.box} ${v.text}`}
          >
            {v.icon}
          </span>
          <div>
            <p className="telemetry-label">Pre-swap verdict</p>
            <p className={`text-2xl font-black tracking-tight sm:text-3xl ${v.text}`}>{v.label}</p>
          </div>
        </div>
        <p className="relative mt-3 text-[15px] leading-snug text-white/90">{data.plainEnglishSummary}</p>
        <div className="relative mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="min-w-0 break-all text-lg font-bold">
            {data.name} <span className="text-white/50">${data.symbol}</span>
          </span>
          <span className="font-mono text-base font-semibold text-white/90">
            <span className="sr-only">USD price </span>
            {fmtPrice(data.priceUsd)}
          </span>
          <button
            type="button"
            onClick={() => void copyMint()}
            title={`Copy mint address (${data.mint})`}
            aria-label="Copy mint address"
            className="tactile inline-grid rounded-md border border-white/10 bg-white/5 px-2 py-1 font-mono text-[11px] text-white/65 hover:border-gem/50 hover:text-gem"
          >
            <span className={`col-start-1 row-start-1 ${copied ? "invisible" : ""}`}>
              {truncateMiddle(data.mint, 5, 5)} <span aria-hidden="true">⧉</span>
            </span>
            <span aria-hidden="true" className="col-start-1 row-start-1">
              {copied}
            </span>
          </button>
          <span role="status" className="sr-only">
            {copied}
          </span>
          {data.gtScore != null ? (
            <span
              className="rounded-full border border-pulse/40 bg-pulse/10 px-2.5 py-0.5 font-mono text-[11px] text-pulse"
              title="GeckoTerminal trust score (0–100)"
            >
              Trust score {Math.round(data.gtScore)}/100
            </span>
          ) : null}
          {data.holderCount != null ? (
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[11px] text-white/70">
              {fmtInt(data.holderCount)} holders
            </span>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <CountStat label="Liquidity" value={data.liquidityUsd} format={(v) => fmtCompactUsd(v)} />
        <CountStat label="Top-10 hold" value={data.top10HolderPct} format={(v) => `${v.toFixed(1)}%`} />
        <CountStat label="Holders" value={data.holderCount} format={(v) => fmtInt(v)} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ContractCard audit={data.securityAudit} rule={data.plainEnglishFlags.find((f) => f.id === "extensions")} />
        <WhaleCard pct={data.top10HolderPct} holders={data.holderCount} />
      </div>
      <PoolCard data={data} />
      <SlippageSim mint={data.mint} liquidityUsd={data.liquidityUsd} />
      <Checklist flags={data.plainEnglishFlags ?? []} />

      <footer className="glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
        <a
          href={data.solscanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 font-mono text-xs text-white/80 hover:border-pulse/60"
        >
          Solscan ↗
        </a>
        <a
          href={data.jupiterUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 font-mono text-xs text-white/80 hover:border-gem/60"
        >
          Jupiter ↗
        </a>
        <span className="sm:ml-auto">
          <CoinGeckoAttribution />
        </span>
      </footer>
      <p className="text-center font-mono text-[10px] text-white/30">
        Automated check, not financial advice. Always do your own research.
      </p>
    </div>
  );
}
