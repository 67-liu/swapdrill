"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { APP_ID, APP_NAME } from "../lib/brand";
import { EXAMPLE_MINT } from "../lib/exit";
import { fmtPoolAge } from "../lib/format";
import { parseReview, skills, updateReview } from "../lib/training";
import type {
  AnswerResponse,
  ApiErrorResponse,
  Challenge,
  GameRound,
  Mode,
  Receipt,
  RoundClues,
  RoundResult,
  Skill,
  Verdict,
} from "../types/game";
import {
  CoinGeckoAttribution,
  RevealCard,
  SecurityPills,
  fmtCompactUsd,
  fmtInt,
  fmtPct,
  hasKnownAudit,
  prefersReducedMotion,
  truncateMiddle,
} from "./RevealCard";
import { ScoreCardModal, readDailyStreak, recordDailyResult, utcToday } from "./ScoreCardModal";
import { PreSwapCheckView, type LatestRevealed, type PreSwapRequest } from "./PreSwapCheckView";
import { WorkedExample } from "./WorkedExample";

const REVIEW_KEY = APP_ID + ":review:v1";

/* ---------- procedural Web Audio SFX ---------- */

type Sfx = "click" | "flip" | "win" | "rug";
let audioCtx: AudioContext | null = null;

function getAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

function tone(
  c: AudioContext,
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType,
  peak: number,
  endFreq?: number,
  lowpass?: number,
) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + dur);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  let node: AudioNode = osc;
  if (lowpass) {
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = lowpass;
    osc.connect(f);
    node = f;
  }
  node.connect(gain).connect(c.destination);
  osc.start(start);
  osc.stop(start + dur + 0.03);
}

function playSfx(kind: Sfx) {
  const c = getAudio();
  if (!c) return;
  const t = c.currentTime + 0.005;
  switch (kind) {
    case "click":
      tone(c, 1400, t, 0.045, "triangle", 0.05, 700);
      break;
    case "flip":
      tone(c, 320, t, 0.18, "triangle", 0.05, 900);
      tone(c, 2200, t, 0.03, "square", 0.012);
      break;
    case "win":
      [659.25, 987.77, 1318.5].forEach((f, i) => tone(c, f, t + i * 0.075, 0.32, "sine", 0.07));
      break;
    case "rug":
      tone(c, 150, t, 0.42, "sawtooth", 0.06, 62, 520);
      tone(c, 112, t + 0.06, 0.38, "square", 0.03, 55, 380);
      break;
  }
}

const MUTE_KEY = `${APP_ID}:muted`;

/* ---------- wallet chip (hydration safe) ---------- */

function WalletChip() {
  const [mounted, setMounted] = useState(false);
  const { publicKey, connected, connecting, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  useEffect(() => setMounted(true), []);

  const base = "tactile rounded-xl border px-3 py-2 font-mono text-[11px] font-semibold";
  if (!mounted) {
    return (
      <button type="button" disabled className={`${base} border-white/10 text-white/40`}>
        Wallet
      </button>
    );
  }
  if (connected && publicKey) {
    return (
      <button
        type="button"
        onClick={() => void disconnect()}
        title="Disconnect wallet"
        className={`${base} border-gem/40 bg-gem/10 text-gem`}
      >
        ● {truncateMiddle(publicKey.toBase58())}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setVisible(true)}
      className={`${base} border-pulse/50 bg-pulse/15 text-white hover:bg-pulse/25`}
    >
      {connecting ? "Connecting…" : "Connect"}
    </button>
  );
}

/* ---------- telemetry front face ---------- */

function InfoTip({ label, text }: { label: string; text: string }) {
  const id = useId();
  return (
    <span className="group relative ml-1 inline-flex align-middle normal-case tracking-normal">
      <button
        type="button"
        aria-label={`What does ${label} mean?`}
        aria-describedby={id}
        className="grid h-4 w-4 place-items-center rounded-full border border-white/25 font-sans text-[9px] font-bold text-white/60 hover:border-gem/60 hover:text-gem focus-visible:border-gem focus-visible:text-gem focus-visible:outline-none"
      >
        ?
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none absolute -left-20 top-full z-30 mt-2 w-44 sm:w-56 rounded-lg border border-white/10 bg-panel-2 px-3 py-2 font-sans text-[11.5px] leading-snug text-white/85 opacity-0 shadow-xl transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

function Stat({ label, value, sub, tone }: { label: ReactNode; value: string; sub?: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.06] bg-black/25 p-2.5 max-[360px]:p-1.5 sm:rounded-2xl sm:p-4">
      <p className="telemetry-label">{label}</p>
      <p
        className={`mt-0.5 break-all font-mono text-lg font-semibold sm:mt-1.5 tracking-tight sm:text-2xl ${tone ?? "text-white"}`}
      >
        {value}
      </p>
      {sub ? <p className="mt-1 hidden text-xs leading-snug text-white/75 sm:block">{sub}</p> : null}
    </div>
  );
}

function VolumeBadge({ clue }: { clue: RoundClues["volumeTrend"] }) {
  const map = {
    rising: { icon: "↗", cls: "border-gem/40 bg-gem/10 text-gem" },
    falling: { icon: "↘", cls: "border-rug/40 bg-rug/10 text-rug" },
    steady: { icon: "→", cls: "border-pulse/40 bg-pulse/10 text-pulse" },
    unavailable: { icon: "·", cls: "border-white/10 bg-white/5 text-white/45" },
  } as const;
  const m = map[clue.direction];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 font-mono text-[9px] sm:text-[11px] font-semibold uppercase tracking-wide ${m.cls}`}
    >
      {m.icon} Vol {clue.direction === "unavailable" ? "N/A" : clue.direction}
      {clue.changePct != null && clue.direction !== "unavailable" ? (
        <span className="hidden opacity-80 sm:inline">{fmtPct(clue.changePct, 0)}</span>
      ) : null}
    </span>
  );
}

function CluesFace({
  round,
  index,
  total,
  onGuess,
}: {
  round: GameRound;
  index: number;
  total: number;
  onGuess: (v: Verdict) => void;
}) {
  const c = round.clues;
  const ratio = c.buySellRatio;
  const buyShare = ratio == null ? 100 : (ratio / (1 + ratio)) * 100;
  const fdvHot = c.fdvToLiquidity > 50;
  const h = c.clueHints;

  return (
    <article className="glass drill-face relative rounded-3xl p-3 sm:p-6">
      <div className="pointer-events-none absolute left-0 top-0 h-36 w-36 rounded-full bg-pulse/20 blur-3xl" />
      <div className="relative flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <TokenMark index={index} />
          <div>
            <p className="telemetry-label">
              Solana · {index + 1} / {total}
            </p>
            <h2 className="mt-1 text-sm font-bold tracking-tight sm:text-xl">
              Mystery token {String(index + 1).padStart(2, "0")}
            </h2>
          </div>
        </div>
        <VolumeBadge clue={c.volumeTrend} />
      </div>

      <div className="relative mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:gap-2.5 sm:grid-cols-4">
        <Stat
          label={
            <>
              Pool funds
              <InfoTip
                label="Pool funds"
                text="Reserves available in this trading pool. A larger pool usually absorbs a sale more easily."
              />
            </>
          }
          value={fmtCompactUsd(c.liquidityUsd)}
          sub={h?.liquidity || (c.liquidityUsd >= 100_000 ? "Deep pool · easy to exit" : "Thin pool · high slippage")}
        />
        <Stat
          label={
            <>
              Value ratio
              <InfoTip
                label="Value ratio"
                text="The value of all tokens at the recorded price divided by pool funds. A high ratio can mean sales move the price more."
              />
            </>
          }
          value={`${c.fdvToLiquidity.toFixed(1)}×`}
          sub={h?.fdvToLiquidity || "Fully diluted value relative to pool funds"}
          tone={fdvHot ? "text-risk" : undefined}
        />
        <Stat
          label="Pool age"
          value={fmtPoolAge(c.poolAgeHours)}
          sub={h?.poolAge || (c.poolAgeHours < 72 ? "Brand-new pool · riskier" : "Has been around a while")}
          tone={c.poolAgeHours < 24 ? "text-risk" : undefined}
        />
        <Stat
          label="Trades"
          value={fmtInt(c.transactions24h)}
          sub={c.poolAgeHours < 24 ? "Since this pool opened" : "Swaps in the last day"}
        />
      </div>

      {hasKnownAudit(c.securityAudit) ? (
        <div className="relative mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2 sm:mt-3 sm:px-4 sm:py-2.5">
          <p className="telemetry-label mr-1 hidden sm:block">Contract</p>
          <SecurityPills audit={c.securityAudit} showUnknown={false} />
        </div>
      ) : null}

      <div className="relative mt-2 rounded-xl border border-white/[0.06] bg-black/25 p-2.5 sm:mt-3 sm:p-4">
        <div className="flex items-center justify-between">
          <p className="telemetry-label">Trade count</p>
          <p className="font-mono text-xs text-white/70">
            {ratio == null ? "No sells" : `${ratio.toFixed(2)}× buys per sell`}
          </p>
        </div>
        <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-full bg-rug/70">
          <div
            className="h-full bg-gradient-to-r from-gem/70 to-gem transition-[width] duration-700"
            style={{ width: `${buyShare}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[10px] uppercase tracking-wider">
          <span className="text-gem">Buys {buyShare.toFixed(0)}%</span>
          <span className="text-rug">Sells {(100 - buyShare).toFixed(0)}%</span>
        </div>
        <p className="mt-1.5 hidden text-[12px] text-white/60 sm:block">
          {h?.buySell ||
            (ratio == null || ratio > 1.1
              ? "More buyers than sellers"
              : ratio < 0.9
                ? "More sellers than buyers"
                : "Buyers and sellers balanced")}
        </p>
      </div>

      <p className="relative mt-3 text-center text-[11px] text-white/65 sm:mt-4 sm:text-[13px]">
        {c.poolAgeHours < 24
          ? "Pool under 24h old · use available history."
          : "Look back at the past 24 hours of trading."}
      </p>
      <div className="relative mt-3 grid grid-cols-2 gap-3">
        {(["DOWN", "UP"] as const).map((v) => (
          <button
            type="button"
            key={v}
            data-guess={v}
            onClick={() => onGuess(v)}
            className={`tactile flex items-center justify-between rounded-2xl border px-4 py-3 text-lg font-bold sm:px-6 sm:py-4 sm:text-2xl ${v === "UP" ? "border-gem/40 bg-gem/10 text-gem hover:bg-gem/20" : "border-rug/40 bg-rug/10 text-rose-400 hover:bg-rug/20"}`}
          >
            <span>{v === "UP" ? "Rose" : "Fell"}</span>
            <kbd className="rounded-md border border-current/25 px-2 py-1 font-mono text-xs">
              {v === "UP" ? "→" : "←"}
            </kbd>
          </button>
        ))}
      </div>
    </article>
  );
}

/* ---------- tactile drag-to-swipe wrapper ---------- */

const SWIPE_THRESHOLD = 110;
const NO_SWIPE = "button, a, input, select, textarea, label, summary, kbd, [role='tooltip'], [data-no-swipe]";

function SwipeCard({
  children,
  disabled,
  onSwipe,
}: {
  children: ReactNode;
  disabled: boolean;
  onSwipe: (v: Verdict) => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const rugRef = useRef<HTMLSpanElement>(null);
  const gemRef = useRef<HTMLSpanElement>(null);
  const drag = useRef({ id: -1, x0: 0, y0: 0, dx: 0, dragging: false, raf: 0, done: false });
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const d = drag.current;
    return () => {
      cancelAnimationFrame(d.raf);
      window.clearTimeout(timer.current);
    };
  }, []);

  const paint = (dx: number) => {
    const el = cardRef.current;
    if (!el) return;
    const rot = prefersReducedMotion() ? 0 : Math.max(-14, Math.min(14, dx * 0.055));
    el.style.transform = dx === 0 ? "" : `translate3d(${dx}px,0,0) rotate(${rot}deg)`;
    const p = Math.min(1, Math.abs(dx) / SWIPE_THRESHOLD);
    if (rugRef.current) rugRef.current.style.opacity = dx < 0 ? String(p) : "0";
    if (gemRef.current) gemRef.current.style.opacity = dx > 0 ? String(p) : "0";
  };

  const schedule = () => {
    const d = drag.current;
    if (d.raf) return;
    d.raf = requestAnimationFrame(() => {
      d.raf = 0;
      paint(d.dx);
    });
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (disabled || d.done || d.id !== -1) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest(NO_SWIPE)) return;
    d.id = e.pointerId;
    d.x0 = e.clientX;
    d.y0 = e.clientY;
    d.dx = 0;
    d.dragging = false;
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (e.pointerId !== d.id) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.dragging) {
      // Vertical intent: hand the gesture back to page scrolling.
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        d.id = -1;
        return;
      }
      if (Math.abs(dx) < 8) return;
      d.dragging = true;
      const el = cardRef.current;
      el?.setPointerCapture(e.pointerId);
      el?.classList.remove("is-springing");
      el?.classList.add("is-dragging");
    }
    d.dx = dx;
    schedule();
  };

  const end = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (e.pointerId !== d.id) return;
    d.id = -1;
    if (!d.dragging) return;
    d.dragging = false;
    cancelAnimationFrame(d.raf);
    d.raf = 0;
    const el = cardRef.current;
    if (!el) return;
    el.classList.remove("is-dragging");
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    const dx = d.dx;

    if (!cancelled && !disabled && Math.abs(dx) >= SWIPE_THRESHOLD) {
      d.done = true;
      const v: Verdict = dx < 0 ? "DOWN" : "UP";
      if (prefersReducedMotion()) {
        paint(0);
        onSwipe(v);
        return;
      }
      const dir = Math.sign(dx);
      const far = dir * Math.max(el.offsetWidth * 0.75, Math.abs(dx) + 160);
      el.classList.add("is-flinging");
      el.style.transform = `translate3d(${far}px,0,0) rotate(${dir * 18}deg)`;
      el.style.opacity = "0";
      timer.current = window.setTimeout(() => onSwipe(v), 200);
    } else {
      d.dx = 0;
      if (!prefersReducedMotion()) el.classList.add("is-springing");
      paint(0);
    }
  };

  return (
    <div
      ref={cardRef}
      className="swipe-card"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => end(e, false)}
      onPointerCancel={(e) => end(e, true)}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === "transform")
          e.currentTarget.classList.remove("is-springing");
      }}
    >
      {children}
      <span ref={gemRef} aria-hidden="true" className="swipe-stamp swipe-stamp-gem">
        UP
      </span>
      <span ref={rugRef} aria-hidden="true" className="swipe-stamp swipe-stamp-rug">
        DOWN
      </span>
    </div>
  );
}

function LoadingCard() {
  return (
    <div className="glass rounded-3xl p-6" aria-busy="true" aria-label="Loading rounds">
      <div className="skeleton h-6 w-48" />
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skeleton h-24" />
        ))}
      </div>
      <div className="skeleton mt-3 h-20" />
      <div className="mt-5 grid grid-cols-2 gap-3">
        <div className="skeleton h-20" />
        <div className="skeleton h-20" />
      </div>
      <p className="mt-4 text-center font-mono text-[11px] uppercase tracking-[0.16em] text-white/35">
        Pulling long-tail pools from CoinGecko…
      </p>
    </div>
  );
}

/* ---------- board ---------- */

function TokenMark({ index }: { index: number }) {
  const pattern = [0x5bdc, 0x637e, 0x395d, 0x7ab5, 0x2f6a][index] ?? 0;
  return (
    <svg aria-hidden="true" viewBox="0 0 46 46" className="h-11 w-11 rounded-xl border border-white/10 bg-black/25">
      {Array.from({ length: 25 }, (_, i) => {
        const x = i % 5,
          y = Math.floor(i / 5);
        const on = pattern & (1 << (y * 3 + Math.min(x, 4 - x)));
        return (
          <rect
            key={i}
            x={6 + x * 7}
            y={6 + y * 7}
            width="6"
            height="6"
            rx="1.5"
            fill={on ? (y < 2 ? "#b3a1ff" : "#47edbc") : "#ffffff0d"}
          />
        );
      })}
    </svg>
  );
}

function RiskStep({
  round,
  guess,
  busy,
  error,
  choose,
  back,
}: {
  round: GameRound;
  guess: Verdict;
  busy: boolean;
  error: string;
  choose: (i: number) => void;
  back: () => void;
}) {
  const q = round.question;
  return (
    <article className="glass pop-in relative overflow-hidden rounded-3xl p-5 sm:p-7" aria-busy={busy}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs uppercase tracking-[.14em] text-gem">{skills[q.skill].label}</p>
        <button
          type="button"
          onClick={back}
          disabled={busy}
          className="tactile rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70"
        >
          Your call · {guess === "UP" ? "Rose" : "Fell"} <span className="ml-2 underline">Edit</span>
        </button>
      </div>
      <div className="mt-5 rounded-2xl border border-violet-400/25 bg-gradient-to-r from-violet-400/15 to-transparent px-5 py-6">
        <p className="telemetry-label">Evidence</p>
        <p className="mt-2 font-mono text-xl font-bold leading-snug tracking-tight text-violet-100 sm:text-2xl">
          {q.evidence}
        </p>
      </div>
      <h2 className="my-5 text-xl font-semibold leading-tight sm:text-2xl">{q.prompt}</h2>
      <div className="grid gap-2.5">
        {q.options.map((option, i) => (
          <button
            type="button"
            className="tactile group flex items-center gap-3 rounded-xl border border-white/10 bg-white/[.035] p-3.5 text-left text-sm font-semibold hover:border-gem/60 hover:bg-gem/10 disabled:opacity-60 sm:text-base"
            data-choice={i}
            key={option}
            onClick={() => choose(i)}
            disabled={busy}
          >
            <kbd className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-white/10 text-xs text-white/70 group-hover:text-gem">
              {i + 1}
            </kbd>
            {option}
            <span aria-hidden="true" className="ml-auto text-white/40 group-hover:text-gem">
              →
            </span>
          </button>
        ))}
      </div>
      <p role="status" className="mt-4 text-sm text-white/55">
        {error || (busy ? "Checking both answers…" : "Choose one answer to reveal the token.")}
      </p>
    </article>
  );
}

type LoadState =
  { status: "loading" } | { status: "error"; code: string; message: string } | ({ status: "ready" } & Challenge);

export function GameBoard() {
  const [mode, setMode] = useState<Mode>("daily");
  const [focus, setFocus] = useState<Skill | null>(null);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<RoundResult[]>([]);
  const [guess, setGuess] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [scoreOpen, setScoreOpen] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [checkReq, setCheckReq] = useState<PreSwapRequest | null>(null);
  const [muted, setMuted] = useState(false);
  const [streak, setStreak] = useState(0);
  const [review, setReview] = useState<Skill[]>([]);
  const mutedRef = useRef(false);
  const answerRef = useRef<AbortController | null>(null);
  const sfxTimer = useRef<number | undefined>(undefined);

  const clearSfxTimer = useCallback(() => {
    if (sfxTimer.current !== undefined) {
      window.clearTimeout(sfxTimer.current);
      sfxTimer.current = undefined;
    }
  }, []);

  useEffect(() => clearSfxTimer, [clearSfxTimer]);

  useEffect(() => {
    try {
      const m = (localStorage.getItem(MUTE_KEY) ?? localStorage.getItem("tailswipe:muted")) === "1";
      mutedRef.current = m;
      setMuted(m);
      setReview(parseReview(localStorage.getItem(REVIEW_KEY)));
    } catch {
      /* ignore */
    }
    setStreak(readDailyStreak());
    if (window.location.hash === "#jup") {
      setShowCheck(true);
      setCheckReq({ mint: EXAMPLE_MINT, amount: 1_000, nonce: 1 });
    }
  }, []);

  const sfx = useCallback((k: Sfx) => {
    if (!mutedRef.current) playSfx(k);
  }, []);

  const toggleMute = () => {
    const next = !muted;
    mutedRef.current = next;
    setMuted(next);
    try {
      localStorage.setItem(MUTE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
    if (!next) playSfx("click");
  };

  useEffect(() => {
    const ac = new AbortController();
    clearSfxTimer();
    setState({ status: "loading" });
    setIndex(0);
    setResults([]);
    setGuess(null);
    setReceipt(null);
    setBusy(false);
    setError("");
    setScoreOpen(false);
    void (async () => {
      try {
        const url = mode === "daily" ? "/api/daily-challenge" : "/api/practice" + (focus ? "?focus=" + focus : "");
        const res = await fetch(url, { cache: "no-store", signal: ac.signal });
        const data = await res.json();
        if (ac.signal.aborted) return;
        if (!res.ok || !data?.runId || data.rounds?.length !== 5) {
          setState({
            status: "error",
            code: data?.error?.code ?? "INTERNAL_ERROR",
            message: data?.error?.message ?? "Could not load a complete set.",
          });
          return;
        }
        setState({ ...data, status: "ready" });
      } catch {
        if (!ac.signal.aborted)
          setState({
            status: "error",
            code: "UPSTREAM_UNAVAILABLE",
            message: "Network error. Check your connection and retry.",
          });
      }
    })();
    return () => {
      ac.abort();
      answerRef.current?.abort();
      answerRef.current = null;
    };
  }, [mode, nonce, focus, clearSfxTimer]);

  const rounds = state.status === "ready" ? state.rounds : [];
  const round = rounds[index];
  const result = results[index];
  const price = results.filter((r) => r.correct).length;
  const risk = results.filter((r) => r.riskCorrect).length;
  const isLast = index === rounds.length - 1;
  const chooseMove = useCallback(
    (v: Verdict) => {
      if (!round || result || guess) return;
      setGuess(v);
      sfx("click");
      window.scrollTo(0, 0);
    },
    [round, result, guess, sfx],
  );

  const answer = useCallback(
    async (choice: number) => {
      if (
        !guess ||
        !round ||
        state.status !== "ready" ||
        result ||
        answerRef.current ||
        choice >= round.question.options.length
      )
        return;
      const ac = new AbortController();
      answerRef.current = ac;
      setBusy(true);
      setError("");
      try {
        const res = await fetch("/api/answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ac.signal,
          body: JSON.stringify({ runId: state.runId, roundId: round.id, guess, choice }),
        });
        const data = (await res.json()) as AnswerResponse & Partial<ApiErrorResponse>;
        if (ac.signal.aborted) return;
        if (res.status === 410 || res.status === 409) {
          setState({
            status: "error",
            code: data.error?.code ?? "SESSION_EXPIRED",
            message: data.error?.message ?? "Start a new set.",
          });
          return;
        }
        if (!res.ok || data.result?.roundId !== round.id) {
          setError(data.error?.message ?? "Try that answer again.");
          return;
        }
        const completed = [...results, data.result];
        setResults(completed);
        if (data.receipt) {
          setReceipt(data.receipt);
          const pending = updateReview(review, completed, focus);
          setReview(pending);
          try {
            localStorage.setItem(REVIEW_KEY, JSON.stringify(pending));
          } catch {
            // Practice still works when browser storage is disabled.
          }
          if (mode === "daily")
            setStreak(
              recordDailyResult(
                state.date,
                completed.filter((r) => r.correct).length + completed.filter((r) => r.riskCorrect).length,
              ),
            );
        }
        window.scrollTo(0, 0);
        sfx("flip");
        sfxTimer.current = window.setTimeout(() => sfx(data.result.riskCorrect ? "win" : "rug"), 350);
      } catch {
        if (!ac.signal.aborted) setError("Connection lost. Retry the same choice.");
      } finally {
        if (answerRef.current === ac) {
          answerRef.current = null;
          setBusy(false);
        }
      }
    },
    [guess, round, state, result, results, mode, sfx, review, focus],
  );

  const next = useCallback(() => {
    if (!result) return;
    sfx("click");
    if (isLast) {
      setScoreOpen(true);
      return;
    }
    setIndex((i) => i + 1);
    setGuess(null);
    window.scrollTo(0, 0);
  }, [result, isLast, sfx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (scoreOpen || showCheck || busy || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable], [role=dialog], dialog, summary")) return;
      if (result && (e.key === "ArrowRight" || (e.key === "Enter" && !el?.closest("button,a")))) next();
      else if (!result && !guess && (e.key === "ArrowLeft" || e.key === "ArrowRight"))
        chooseMove(e.key === "ArrowLeft" ? "DOWN" : "UP");
      else if (!result && guess && /^[123]$/.test(e.key)) void answer(Number(e.key) - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scoreOpen, showCheck, busy, result, guess, chooseMove, answer, next]);

  const switchMode = (m: Mode) => {
    sfx("click");
    clearSfxTimer();
    setShowCheck(false);
    if (window.location.hash === "#jup")
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (m !== mode) {
      setMode(m);
      setFocus(null);
    }
    window.scrollTo(0, 0);
  };

  const openCheck = useCallback(
    (mint?: string, amount = 1_000) => {
      sfx("click");
      clearSfxTimer();
      setShowCheck(true);
      if (mint) setCheckReq((r) => ({ mint, amount, nonce: (r?.nonce ?? 0) + 1 }));
      else if (!showCheck) setCheckReq(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [sfx, clearSfxTimer, showCheck],
  );

  const latest = results.at(-1)?.reveal;
  const latestRevealed: LatestRevealed | null = latest ? { mint: latest.mint, symbol: latest.symbol } : null;
  const playAnother = (skill: Skill | null) => {
    clearSfxTimer();
    setScoreOpen(false);
    setFocus(skill);
    setMode("practice");
    setNonce((n) => n + 1);
    window.scrollTo(0, 0);
  };

  const closeScore = useCallback(() => setScoreOpen(false), []);

  return (
    <>
      <header inert={scoreOpen} className="sticky top-0 z-30 border-b border-white/5 bg-ink/75 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-3">
          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-pulse to-gem text-lg font-black text-ink shadow-[0_0_24px_-4px_#9945FF]"
            >
              {APP_NAME[0]}
            </div>
            <div className="leading-tight">
              <p className="text-base font-extrabold tracking-tight">{APP_NAME}</p>
              <p className="hidden font-mono text-[10px] uppercase tracking-[0.06em] text-white/70 min-[400px]:block">
                Learn before you swap
              </p>
            </div>
          </div>

          <div
            className="order-3 flex w-full rounded-xl border border-white/10 bg-white/[0.03] p-1 md:order-none md:ml-4 md:w-auto"
            role="tablist"
            aria-label="Game mode"
          >
            {(
              [
                ["daily", "Daily 5"],
                ["practice", "Practice"],
                ["check", "Pre-Swap Check"],
              ] as const
            ).map(([m, label]) => {
              const active = m === "check" ? showCheck : !showCheck && mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => (m === "check" ? openCheck() : switchMode(m))}
                  className={`tactile flex-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-semibold sm:px-3 sm:text-xs md:w-32 md:flex-none ${
                    active ? "bg-white text-ink shadow" : "text-white/60 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={muted}
              aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
              className="tactile grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/5 text-sm"
            >
              {muted ? "🔇" : "🔊"}
            </button>
            <WalletChip />
          </div>
        </div>
      </header>

      <main inert={scoreOpen} className="mx-auto w-full max-w-3xl flex-1 px-3 pb-8 pt-3 sm:px-6 sm:pt-6">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2 sm:mb-5">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[.14em] text-gem">
              {showCheck ? (
                "Pre-Swap Check · Solana"
              ) : (
                <>
                  {mode === "daily" ? "Daily 5" : focus ? skills[focus].label + " practice" : "Practice"} ·{" "}
                  {state.status === "ready" ? state.date : utcToday()} UTC
                </>
              )}
            </p>
            <h1 className="mt-1 text-2xl font-bold leading-tight tracking-tight sm:text-[32px]">
              {showCheck
                ? "Could you sell at that price?"
                : result
                  ? "Price & risk review"
                  : guess
                    ? "Read the risk signal"
                    : "Did the price rise or fall?"}
            </h1>
          </div>
          {!showCheck && round && (
            <div className="hidden items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-[12px] sm:flex">
              <span>
                Price <b className="text-gem">{price}/5</b>
              </span>
              <span>
                Risk <b className="text-violet-300">{risk}/5</b>
              </span>
              {mode === "daily" && streak > 0 && <span className="text-amber-300">{streak}d</span>}
            </div>
          )}
        </div>
        {showCheck && result && (
          <button
            type="button"
            className="tactile mb-3 rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-gem"
            onClick={() => switchMode(mode)}
          >
            Return to round {index + 1} of 5
          </button>
        )}
        {!showCheck && !result && !guess && index === 0 && mode === "daily" && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 text-sm text-white/80 sm:mb-3">
            <span>Guess the move. Test a sale. No wallet.</span>
            <div className="flex flex-wrap items-center gap-x-4">
              <WorkedExample onLive={() => openCheck(EXAMPLE_MINT)} />
              <button
                type="button"
                className="tactile py-1 font-semibold text-gem underline decoration-gem/40 underline-offset-4"
                onClick={() => openCheck(EXAMPLE_MINT)}
              >
                Simulate $1,000 of JUP
              </button>
            </div>
          </div>
        )}
        {!showCheck && round && (
          <div className="mb-3">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs text-white/65">
              <span className="hidden sm:inline">Token {index + 1} of 5</span>
              <span className="sm:hidden">
                Price {price}/5 · Risk {risk}/5
              </span>
              <span>{result ? "Review" : guess ? "2 / 2 · Risk question" : "1 / 2 · Price direction"}</span>
            </div>
            <div className="flex gap-1.5" aria-hidden="true">
              {rounds.map((item, i) => (
                <span
                  key={item.id}
                  className={`h-1 flex-1 rounded-full ${results[i] ? "bg-gem" : i === index ? "bg-violet-400" : "bg-white/10"}`}
                />
              ))}
            </div>
          </div>
        )}

        {showCheck ? <PreSwapCheckView request={checkReq} latest={latestRevealed} /> : null}

        <div hidden={showCheck} className="swipe-stage">
          {state.status === "loading" ? <LoadingCard /> : null}

          {state.status === "error" ? (
            <div className="glass pop-in rounded-3xl p-6 text-center">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-rug">
                {state.code.replaceAll("_", " ")}
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm text-white/75">{state.message}</p>
              {state.code === "COINGECKO_CONFIG" ? (
                <p className="mt-1 font-mono text-[11px] text-white/45">
                  Server CoinGecko API key is missing. Set it and retry.
                </p>
              ) : state.code === "UPSTREAM_RATE_LIMIT" ? (
                <p className="mt-1 font-mono text-[11px] text-white/45">
                  CoinGecko rate limit hit. Wait a few seconds and retry.
                </p>
              ) : null}
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setNonce((n) => n + 1)}
                  className="tactile rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-ink"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => openCheck()}
                  className="tactile rounded-xl border border-white/15 px-5 py-2.5 text-sm text-white/80"
                >
                  Try Pre-Swap Check
                </button>
              </div>
            </div>
          ) : null}

          {round &&
            (result ? (
              <RevealCard
                key={round.id}
                round={round}
                result={result}
                onNext={next}
                isLast={isLast}
                onFullCheck={openCheck}
              />
            ) : guess ? (
              <RiskStep
                round={round}
                guess={guess}
                busy={busy}
                error={error}
                choose={answer}
                back={() => {
                  setGuess(null);
                  setError("");
                }}
              />
            ) : (
              <SwipeCard key={round.id} disabled={false} onSwipe={chooseMove}>
                <CluesFace round={round} index={index} total={rounds.length} onGuess={chooseMove} />
              </SwipeCard>
            ))}
          {round && !result && !guess && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-white/70">
              <span>Tap, swipe or use arrow keys. Then answer one risk question.</span>
              <CoinGeckoAttribution />
            </div>
          )}
          {!guess && !result && index === 0 && mode === "daily" && review.length > 0 && (
            <section
              aria-label="Skills to revisit"
              className="mt-4 rounded-2xl border border-violet-300/20 bg-violet-400/5 p-4"
            >
              <h2 className="font-bold text-violet-100">Skills to revisit</h2>
              <p className="mt-1 text-sm text-white/75">
                Saved on this device. Get all three focused questions right in one set to clear a skill.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {review.map((skill) => (
                  <button
                    type="button"
                    key={skill}
                    onClick={() => playAnother(skill)}
                    className="tactile rounded-xl border border-violet-300/30 bg-violet-300/10 px-3 py-2 text-sm font-semibold"
                  >
                    {skills[skill].label}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      {state.status === "ready" && receipt ? (
        <ScoreCardModal
          receipt={receipt}
          open={scoreOpen}
          onClose={closeScore}
          mode={mode}
          date={state.date}
          rounds={state.rounds}
          results={results}
          review={review}
          focus={focus}
          streak={streak}
          onPlayAgain={playAnother}
        />
      ) : null}
    </>
  );
}
