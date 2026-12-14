"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { GameRound, SecurityAudit, SignalBullet } from "../types/game";
import type { RoundResult } from "../types/game";
import { skills } from "../lib/training";
import { SparklineChart } from "./SparklineChart";
import { PoolLesson, SizePicker } from "./ExitTest";

/* ---------- shared formatting helpers (owned by the frontend) ---------- */

export function fmtCompactUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: v >= 1000 ? 1 : 2,
  }).format(v);
}

export function fmtPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1) return `$${v.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  return `$${v.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function fmtInt(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return Math.round(v).toLocaleString("en-US");
}

export function truncateMiddle(s: string, head = 4, tail = 4): string {
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export function CoinGeckoAttribution() {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-sm font-mono text-[11px] text-white/55 transition-colors hover:text-gem focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gem"
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-gem shadow-[0_0_8px_#14F195]" />
      Powered by CoinGecko API ↗
    </a>
  );
}

const TONE: Record<SignalBullet["tone"], { dot: string; text: string; label: string }> = {
  positive: { dot: "bg-gem shadow-[0_0_8px_#14F195]", text: "text-white/85", label: "text-gem" },
  neutral: { dot: "bg-pulse shadow-[0_0_8px_#9945FF]", text: "text-white/75", label: "text-pulse" },
  caution: { dot: "bg-risk shadow-[0_0_8px_#F59E0B]", text: "text-white/85", label: "text-risk" },
};

export function SignalList({ signals }: { signals: SignalBullet[] }) {
  if (signals.length === 0) {
    return <p className="font-mono text-xs text-white/40">No onchain signals reported.</p>;
  }
  return (
    <ul className="space-y-2">
      {signals.map((s) => {
        const t = TONE[s.tone];
        return (
          <li key={`${s.id}-${s.text}`} className="flex items-start gap-2.5 text-[13px] leading-snug">
            <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${t.dot}`} />
            <span className={t.text}>
              <span className={`mr-1.5 font-mono text-[10px] uppercase tracking-[0.14em] ${t.label}`}>{s.id}</span>
              {s.text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Solana security audit pills ---------- */

const PILL =
  "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] sm:px-2 sm:text-[10px] font-semibold uppercase tracking-[0.08em]";
const PILL_OK = `${PILL} border-gem/40 bg-gem/10 text-gem`;
const PILL_WARN = `${PILL} border-risk/45 bg-risk/10 text-risk`;
const PILL_MUTED = `${PILL} border-white/10 bg-white/[0.03] text-white/40`;
const PILL_PROG = `${PILL} border-pulse/40 bg-pulse/10 text-pulse`;

export function hasKnownAudit(a: SecurityAudit | null | undefined): boolean {
  return !!a && (a.mintAuthorityRevoked != null || a.freezeAuthorityRevoked != null || a.tokenProgram !== "Unknown");
}

function AuthorityPill({
  name,
  revoked,
  showUnknown,
}: {
  name: string;
  revoked: boolean | null;
  showUnknown: boolean;
}) {
  if (revoked == null) return showUnknown ? <span className={PILL_MUTED}>{name} unverified</span> : null;
  return revoked ? (
    <span className={PILL_OK} title={`${name} authority revoked`}>
      {name} Revoked ✓
    </span>
  ) : (
    <span className={PILL_WARN} title={`${name} authority still active`}>
      {name} Active ⚠
    </span>
  );
}

/** Terminal-grade Solana contract pills. Returns null when nothing is known. */
export function SecurityPills({
  audit,
  showUnknown = true,
  className = "",
}: {
  audit: SecurityAudit | null | undefined;
  showUnknown?: boolean;
  className?: string;
}) {
  if (!audit || !hasKnownAudit(audit)) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`} aria-label="Solana security audit">
      <AuthorityPill name="Mint" revoked={audit.mintAuthorityRevoked} showUnknown={showUnknown} />
      <AuthorityPill name="Freeze" revoked={audit.freezeAuthorityRevoked} showUnknown={showUnknown} />
      {audit.tokenProgram !== "Unknown" ? (
        <span className={`${PILL_PROG} ${showUnknown ? "" : "max-[360px]:hidden"}`}>{audit.tokenProgram}</span>
      ) : null}
    </div>
  );
}

export function AnalystTakeaway({ text }: { text: string | null | undefined }) {
  const t = text?.trim();
  if (!t) return null;
  return (
    <div className="relative overflow-hidden rounded-xl border border-pulse/30 bg-gradient-to-r from-pulse/[0.12] to-gem/[0.05] py-3 pl-4 pr-3">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-pulse to-gem" />
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-pulse">&gt; Analyst takeaway</p>
      <p className="mt-1 text-[13.5px] leading-snug text-white/90">{t}</p>
    </div>
  );
}

/* ---------- flip card ---------- */

export interface RevealCardProps {
  round: GameRound;
  result: RoundResult;
  isLast: boolean;
  onNext: () => void;
  /** Opens the Pre-Swap Check tab and runs the full check on this mint. */
  onFullCheck?: (mint: string, amount: number) => void;
}

export function RevealCard({ round, result, isLast, onNext, onFullCheck }: RevealCardProps) {
  const { reveal } = result;
  const { question } = round;
  const [amount, setAmount] = useState(1_000);
  const [copyFeedback, setCopyFeedback] = useState("");
  const copyTimer = useRef<number | undefined>(undefined);
  const nextRef = useRef<HTMLButtonElement>(null);
  const up = reveal.priceChange24hPct >= 0;
  const both = result.correct && result.riskCorrect;

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (document.activeElement === document.body) nextRef.current?.focus({ preventScroll: true });
    }, 650);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  async function copyMint() {
    let feedback: string;
    try {
      await navigator.clipboard.writeText(reveal.mint);
      feedback = "Copied!";
    } catch {
      feedback = "Copy failed";
    }
    window.clearTimeout(copyTimer.current);
    setCopyFeedback(feedback);
    copyTimer.current = window.setTimeout(() => setCopyFeedback(""), 1800);
  }

  return (
    <article className={`glass pop-in relative overflow-hidden rounded-3xl p-4 sm:p-6 ${both ? "reveal-win" : ""}`}>
      {both && (
        <span className="reveal-sparks" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <i key={i} style={{ "--a": `${i * 30}deg` } as CSSProperties} />
          ))}
        </span>
      )}
      <div role="status" className="grid grid-cols-[.85fr_1.15fr] gap-2 sm:grid-cols-[.8fr_1.2fr] sm:gap-3">
        <div className="min-w-0 rounded-2xl border border-white/10 bg-black/25 p-3 sm:p-4">
          <p className="telemetry-label">Price · {result.correct ? "Correct" : "Missed"}</p>
          <p
            className={`mt-2 break-words font-mono text-lg font-semibold sm:text-2xl ${up ? "text-gem" : "text-rose-400"}`}
          >
            {fmtPct(reveal.priceChange24hPct)}
          </p>
          <p className="mt-1 text-xs text-white/65">
            Your call · {result.guess === "UP" ? "Rose" : "Fell"} ·{" "}
            {round.clues.poolAgeHours < 24 ? "partial day" : "past 24h"}
          </p>
        </div>
        <div className="min-w-0 rounded-2xl border border-violet-400/25 bg-violet-400/10 p-3 sm:p-4">
          <p className="telemetry-label">
            {skills[result.skill].label} · {result.riskCorrect ? "Correct" : "Missed"}
          </p>
          <p className="mt-2 text-base font-bold leading-tight sm:text-lg">{question.options[result.answer]}</p>
          {!result.riskCorrect && (
            <p className="mt-1 text-xs text-white/65">You chose {question.options[result.choice]}</p>
          )}
          <p className={`mt-1 text-xs ${result.flag === "clear" ? "text-gem" : "text-amber-300"}`}>
            {result.flag === "clear"
              ? "No alert on this check"
              : result.flag === "unknown"
                ? "Evidence unavailable"
                : "Worth a closer look"}
          </p>
        </div>
      </div>
      <div className="mt-3 rounded-xl bg-white/[.04] px-4 py-3">
        <p className="font-mono text-xs text-violet-200">{question.evidence}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-white/85">{result.lesson}</p>
      </div>
      {/* identity */}
      <div className="relative mt-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="telemetry-label">Token revealed</p>
          <h2 className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-2xl font-bold tracking-tight sm:text-3xl">
            <span className="max-w-full truncate">{reveal.name}</span>
            <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2">
              <span className="max-w-full truncate text-white/55">${reveal.symbol}</span>
              <span className="font-mono text-sm font-semibold tracking-normal text-white/85" title="USD price">
                <span className="sr-only">USD price </span>
                {fmtPrice(reveal.priceUsd)}
              </span>
            </span>
          </h2>
        </div>
        <div className="flex flex-wrap gap-2 font-mono text-[11px]">
          <span className="max-w-full truncate rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/70">
            {reveal.dex}
          </span>
          <button
            type="button"
            aria-label="Copy mint address"
            title={`Copy mint address (${reveal.mint})`}
            onClick={() => void copyMint()}
            className="tactile inline-grid cursor-pointer rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/70 hover:border-gem/50 hover:text-gem"
          >
            <span className={`col-start-1 row-start-1 ${copyFeedback ? "invisible" : ""}`}>
              {truncateMiddle(reveal.mint, 5, 5)} <span aria-hidden="true">⧉</span>
            </span>
            <span aria-hidden="true" className="col-start-1 row-start-1">
              {copyFeedback}
            </span>
          </button>
          <span role="status" className="sr-only">
            {copyFeedback}
          </span>
        </div>
      </div>

      <div className="relative mt-3 rounded-2xl border border-violet-300/15 bg-violet-400/5 p-3 sm:p-4">
        <PoolLesson amount={amount} reserves={round.clues.liquidityUsd} />
        <SizePicker value={amount} onSelect={setAmount} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {onFullCheck && (
          <button
            type="button"
            data-inspect
            onClick={() => onFullCheck(reveal.mint, amount)}
            className="tactile flex-auto rounded-xl border border-violet-400/50 bg-violet-400/10 px-4 py-3 text-sm font-semibold text-violet-100 hover:bg-violet-400/20"
          >
            Check this token
          </button>
        )}
        <button
          type="button"
          data-next
          ref={nextRef}
          onClick={onNext}
          className="tactile flex-auto rounded-xl bg-gem px-5 py-3 text-sm font-bold text-ink"
        >
          {isLast ? "View training report" : "Next token"}
        </button>
      </div>
      <SecurityPills audit={reveal.securityAudit} className="relative mt-4" />
      <div className="relative mt-3 rounded-2xl border border-white/5 bg-black/30 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="telemetry-label">Hourly close · USD</span>
          <span className="font-mono text-xs text-white/65">{reveal.ohlcvClosePrices.length} pts</span>
        </div>
        <SparklineChart prices={reveal.ohlcvClosePrices} height={82} drawDelayMs={130} />
        {reveal.ohlcvClosePrices.length >= 2 && (
          <p className="mt-4 text-xs leading-relaxed text-white/70">
            The score uses CoinGecko’s reported price move. This chart starts at the first available hourly close. Hours
            with no trades can be missing.
          </p>
        )}
      </div>
      <details className="mt-4 border-t border-white/10 pt-3">
        <summary className="cursor-pointer text-sm font-semibold">Why the price and risk signals can differ</summary>
        <div className="mt-3">
          <AnalystTakeaway text={reveal.analystTakeaway} />
        </div>
        <SignalList signals={reveal.signals} />
      </details>
      <footer className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {reveal.poolAddress && (
          <a
            href={`https://www.geckoterminal.com/solana/pools/${reveal.poolAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-gem"
          >
            View pool on GeckoTerminal
          </a>
        )}
        <a href={reveal.solscanUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-white/65">
          View on Solscan ↗
        </a>
        <CoinGeckoAttribution />
      </footer>
    </article>
  );
}
