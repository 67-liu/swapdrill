"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { fmtPoolAge } from "../lib/format";
import { EXAMPLE_MINT } from "../lib/exit";
import { ExitTest } from "./ExitTest";
import type { ApiErrorResponse, InspectResponse, PlainEnglishFlag, PreSwapVerdict, SecurityAudit } from "../types/game";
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
  amount: number;
  /** Bumped on every request so the same mint can be re-checked. */
  nonce: number;
}

export interface LatestRevealed {
  mint: string;
  symbol: string;
}

const DEMOS = [
  { label: "JUP", mint: EXAMPLE_MINT },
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
    label: "Check the risks",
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
      <div className="glass rounded-2xl p-3 sm:p-4">
        <form
          className="flex gap-2"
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
            placeholder="Solana token address"
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-base text-white placeholder:text-white/55 focus:border-pulse/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="tactile rounded-xl bg-violet-200 px-3 py-2 text-sm font-bold text-ink disabled:opacity-50"
          >
            {loading ? "Checking…" : "Check"}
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

        {state.status === "ready" ? (
          <CheckResult
            key={state.data.mint}
            data={state.data}
            initialAmount={request?.mint === state.data.mint ? request.amount : 1_000}
          />
        ) : null}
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

function AuditScanner() {
  return (
    <div className="glass flex items-center gap-3 rounded-2xl p-5" role="status">
      <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-gem/35 border-t-gem motion-reduce:animate-none" />
      <p>Checking CoinGecko pool data and Solana token controls…</p>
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
        <span className="text-sm text-white/70">Up to 10 reported wallets</span>
        <span className={`font-mono text-2xl font-bold ${txt}`}>{v.toFixed(1)}%</span>
      </div>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v)}
        aria-label="Reported large wallets’ share of supply"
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
      ? data.tokenReservesUsd == null
        ? "Pool size not reported."
        : fmtCompactUsd(data.tokenReservesUsd) + " across pools. This pool’s share is unknown."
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
        <PoolRow label="Token volume · 24h" value={fmtCompactUsd(vol)} note={volNote} />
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

function CheckResult({ data, initialAmount }: { data: InspectResponse; initialAmount: number }) {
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
      <div className={`glass relative overflow-hidden rounded-2xl border p-4 sm:p-5 ${v.box}`} role="status">
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full blur-3xl"
          style={{ background: v.glow }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <span
            aria-hidden="true"
            className={`grid h-8 w-8 place-items-center rounded-xl border text-base font-black ${v.box} ${v.text}`}
          >
            {v.icon}
          </span>
          <p className="sr-only">Pre-swap verdict</p>
          <p className={`flex-1 text-xl font-bold tracking-tight ${v.text}`}>{v.label}</p>
          <span className="text-xs text-white/70">
            Pool read {new Date(data.observedAtMs).toISOString().slice(11, 16)} UTC
          </span>
        </div>
        <p className="relative mt-2 text-base leading-snug text-white/90">{data.plainEnglishSummary}</p>
        <div className="relative mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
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
          <CoinGeckoAttribution />
        </div>
      </div>

      <ExitTest mint={data.mint} reserves={data.liquidityUsd} initialAmount={initialAmount} />
      <div className="grid grid-cols-3 gap-2">
        <CountStat label="Main pool" value={data.liquidityUsd} format={(v) => fmtCompactUsd(v)} />
        <CountStat label="Top wallets" value={data.top10HolderPct} format={(v) => `${v.toFixed(1)}%`} />
        <CountStat label="Holders" value={data.holderCount} format={(v) => fmtInt(v)} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ContractCard audit={data.securityAudit} rule={data.plainEnglishFlags.find((f) => f.id === "extensions")} />
        <WhaleCard pct={data.top10HolderPct} holders={data.holderCount} />
      </div>
      <PoolCard data={data} />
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
        {data.metrics.poolAddress && (
          <a
            href={`https://www.geckoterminal.com/solana/pools/${data.metrics.poolAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-gem"
          >
            Main pool on GeckoTerminal
          </a>
        )}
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
