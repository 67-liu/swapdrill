"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { APP_ID, APP_NAME } from "../lib/brand";
import type { GameRound, Receipt, RoundResult, Skill, Verdict } from "../types/game";
import { skills, trainingReport } from "../lib/training";
import { useOffchainSignMessage } from "./SolanaProvider";
import { fmtPct, truncateMiddle } from "./RevealCard";

/* ---------- streak persistence (localStorage, keyed by UTC date) ---------- */

const STREAK_KEY = `${APP_ID}:daily-streak:v1`;

export function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function prevUtcDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

interface StoredStreak {
  last: string;
  streak: number;
  scores?: Record<string, number>;
}

function readStored(): StoredStreak | null {
  try {
    const raw = localStorage.getItem(STREAK_KEY) ?? localStorage.getItem("tailswipe:daily-streak:v1");
    if (!raw) return null;
    const v = JSON.parse(raw) as StoredStreak;
    return typeof v.last === "string" && typeof v.streak === "number" ? v : null;
  } catch {
    return null;
  }
}

/** Current streak if it is still alive (played today or yesterday, UTC). */
export function readDailyStreak(): number {
  const s = readStored();
  if (!s) return 0;
  const today = utcToday();
  return s.last === today || s.last === prevUtcDay(today) ? s.streak : 0;
}

/** Idempotent per UTC date. Returns the updated streak. */
export function recordDailyResult(date: string, score: number): number {
  const s = readStored();
  let streak = 1;
  if (s) {
    if (s.last === date) streak = s.streak;
    else if (s.last === prevUtcDay(date)) streak = s.streak + 1;
  }
  try {
    localStorage.setItem(
      STREAK_KEY,
      JSON.stringify({ last: date, streak, scores: { ...(s?.scores ?? {}), [date]: score } } satisfies StoredStreak),
    );
  } catch {
    /* storage unavailable: streak stays in memory */
  }
  return streak;
}

/* ---------- canvas PNG ---------- */

interface CardData {
  modeLabel: string;
  date: string;
  score: number;
  total: number;
  price: number;
  risk: number;
  streak: number;
  rows: { skill: Skill; riskCorrect: boolean; symbol: string; verdict: Verdict; correct: boolean; change: number }[];
  signed: { address: string; signature: string } | null;
}

const MONO_FALLBACK = '"JetBrains Mono", ui-monospace, monospace';
const SANS_FALLBACK = '"Space Grotesk", ui-sans-serif, system-ui, sans-serif';
let MONO = MONO_FALLBACK;
let SANS = SANS_FALLBACK;

/** Resolve the next/font brand stacks from CSS variables so the canvas uses the loaded fonts. */
function resolveBrandFonts(): void {
  if (typeof document === "undefined") return;
  const cs = getComputedStyle(document.documentElement);
  const sans = cs.getPropertyValue("--font-space-grotesk").trim();
  const mono = cs.getPropertyValue("--font-jetbrains-mono").trim();
  SANS = sans ? `${sans}, ${SANS_FALLBACK}` : SANS_FALLBACK;
  MONO = mono ? `${mono}, ${MONO_FALLBACK}` : MONO_FALLBACK;
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawScoreCard(canvas: HTMLCanvasElement, d: CardData) {
  const W = 600;
  const H = 760;
  const DPR = 2;
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(DPR, DPR);

  ctx.fillStyle = "#07080C";
  ctx.fillRect(0, 0, W, H);
  const g1 = ctx.createRadialGradient(60, 0, 0, 60, 0, 420);
  g1.addColorStop(0, "rgba(20,241,149,0.22)");
  g1.addColorStop(1, "rgba(20,241,149,0)");
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);
  const g2 = ctx.createRadialGradient(W, H, 0, W, H, 460);
  g2.addColorStop(0, "rgba(153,69,255,0.28)");
  g2.addColorStop(1, "rgba(153,69,255,0)");
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 30) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 30) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }

  rr(ctx, 16.5, 16.5, W - 33, H - 33, 26);
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.stroke();

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#14F195";
  ctx.font = `700 13px ${MONO}`;
  ctx.fillText(`${APP_NAME.toUpperCase()} · LEARN BEFORE YOU SWAP`, 44, 64);
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.font = `500 12px ${MONO}`;
  ctx.textAlign = "right";
  ctx.fillText(`${d.modeLabel.toUpperCase()} · ${d.date} UTC`, W - 44, 64);
  ctx.textAlign = "left";

  const grad = ctx.createLinearGradient(44, 0, 320, 0);
  grad.addColorStop(0, "#9945FF");
  grad.addColorStop(1, "#14F195");
  ctx.fillStyle = grad;
  ctx.font = `900 92px ${SANS}`;
  ctx.fillText(`${d.score}/${d.total}`, 40, 196);

  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `500 12px ${MONO}`;
  ctx.fillText(`PRICE  ${d.price}/5     RISK  ${d.risk}/5`, 46, 222);

  rr(ctx, W - 214, 112, 170, 92, 18);
  ctx.fillStyle = "rgba(245,158,11,0.10)";
  ctx.fill();
  ctx.strokeStyle = "rgba(245,158,11,0.45)";
  ctx.stroke();
  ctx.fillStyle = "#F59E0B";
  ctx.font = `800 40px ${SANS}`;
  ctx.fillText(`${d.streak}`, W - 194, 166);
  ctx.font = `500 11px ${MONO}`;
  ctx.fillText("DAY STREAK", W - 194, 188);

  let y = 262;
  d.rows.forEach((r, i) => {
    rr(ctx, 44, y, W - 88, 52, 14);
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.stroke();
    rr(ctx, 58, y + 12, 28, 28, 7);
    ctx.fillStyle = r.correct ? "#14F195" : "#F43F5E";
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    ctx.font = `500 11px ${MONO}`;
    ctx.fillText(`R${i + 1}`, 100, y + 31);
    ctx.fillStyle = "#E6E8EE";
    ctx.font = `700 17px ${SANS}`;
    ctx.fillText(`${r.symbol}`.slice(0, 11), 132, y + 33, 113);
    ctx.textAlign = "right";
    ctx.fillStyle = r.change >= 0 ? "#14F195" : "#F43F5E";
    ctx.font = `600 14px ${MONO}`;
    ctx.fillText(fmtPct(r.change), W - 243, y + 32, 100);
    ctx.fillStyle = r.riskCorrect ? "#14F195" : "#F43F5E";
    ctx.font = `800 13px ${MONO}`;
    ctx.fillText(skills[r.skill].label.toUpperCase() + (r.riskCorrect ? "  +1" : "  +0"), W - 62, y + 32);
    ctx.textAlign = "left";
    y += 62;
  });

  const sy = H - 140;
  if (d.signed) {
    rr(ctx, 44, sy, W - 88, 70, 16);
    const sg = ctx.createLinearGradient(44, 0, W - 44, 0);
    sg.addColorStop(0, "rgba(153,69,255,0.22)");
    sg.addColorStop(1, "rgba(20,241,149,0.14)");
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = "rgba(153,69,255,0.7)";
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 15px ${MONO}`;
    ctx.fillText("WALLET SIGNATURE VERIFIED", 64, sy + 30);
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `500 11px ${MONO}`;
    ctx.fillText(`${truncateMiddle(d.signed.address, 6, 6)} · sig ${d.signed.signature.slice(0, 16)}…`, 64, sy + 52);
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.font = `500 11px ${MONO}`;
    ctx.fillText("SERVER SCORED · GUEST RUN", 46, sy + 40);
  }

  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.font = `500 10px ${MONO}`;
  ctx.fillText("Market & Onchain Data powered by CoinGecko API", 46, H - 44);
}

/* ---------- 3D holographic tilt ---------- */

function HoloTilt({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const pt = useRef({ x: 0.5, y: 0.5 });

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const apply = () => {
    raf.current = 0;
    const el = ref.current;
    if (!el) return;
    const { x, y } = pt.current;
    el.style.setProperty("--rx", `${((0.5 - y) * 14).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${((x - 0.5) * 18).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
  };
  const schedule = () => {
    if (!raf.current) raf.current = requestAnimationFrame(apply);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    pt.current = {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
    schedule();
  };
  const onLeave = () => {
    pt.current = { x: 0.5, y: 0.5 };
    schedule();
  };

  return (
    <div className="holo-scene mt-3">
      <div
        ref={ref}
        className="holo-card rounded-2xl border border-white/10 bg-gradient-to-br from-pulse/[0.12] via-white/[0.02] to-gem/[0.10] p-4"
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        onPointerCancel={onLeave}
      >
        {children}
        <span className="holo-sheen" aria-hidden="true" />
      </div>
    </div>
  );
}

/* ---------- modal ---------- */

export interface ScoreCardModalProps {
  open: boolean;
  onClose: () => void;
  mode: "daily" | "practice";
  date: string;
  rounds: GameRound[];
  results: RoundResult[];
  review: Skill[];
  focus: Skill | null;
  streak: number;
  receipt: Receipt;
  onPlayAgain: (skill: Skill | null) => void;
}

export function ScoreCardModal({
  open,
  onClose,
  mode,
  date,
  rounds,
  results,
  review,
  focus,
  streak,
  receipt,
  onPlayAgain,
}: ScoreCardModalProps) {
  const { connected, publicKey } = useWallet();
  const { setVisible, visible } = useWalletModal();
  const { canSign, signMessage } = useOffchainSignMessage();
  const [signed, setSigned] = useState<{ address: string; signature: string } | null>(null);
  const [signing, setSigning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const report = trainingReport(results);
  const nextSkill = report.focus ?? review[0];
  const cleared = focus && !review.includes(focus);
  const score = report.price + report.risk;
  const total = rounds.length * 2;
  const modeLabel = mode === "daily" ? "Daily 5" : "Practice";
  const grid = results.map((r) => (r.riskCorrect ? "🟩" : "🟧")).join("");
  const wallet = signed && signed.address === publicKey?.toBase58() ? signed : null;
  const proofLink = () =>
    window.location.origin + "/verify#" + encodeURIComponent(JSON.stringify({ token: receipt.token, ...wallet }));

  useEffect(() => {
    setSigned(null);
    setNotice(null);
  }, [receipt.token, publicKey]);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Focus management: focus the close button on open, trap Tab inside the dialog, restore focus on close.
  useEffect(() => {
    if (!open || visible) return;
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const items = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !root.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (prev && typeof prev.focus === "function" && document.contains(prev)) prev.focus({ preventScroll: true });
    };
  }, [open, onClose, visible]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (!open) return null;

  const onSign = async () => {
    if (!connected) {
      setVisible(true);
      return;
    }
    setSigning(true);
    setNotice(null);
    try {
      const res = await signMessage(receipt.message);
      if (res.status !== "signed") {
        setNotice(res.status === "failed" ? res.message : "This wallet cannot sign messages. Continue as a guest.");
        return;
      }
      const proof = { address: res.address, signature: res.signatureBase64 };
      const response = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: receipt.token, ...proof }),
      });
      if (!response.ok || (await response.json()).address !== res.address) throw new Error();
      setSigned(proof);
    } catch {
      setNotice("Could not verify the signature. You can still share the server score.");
    } finally {
      setSigning(false);
    }
  };

  const onDownload = async () => {
    try {
      await document.fonts?.ready;
    } catch {
      /* draw with fallbacks */
    }
    resolveBrandFonts();
    const canvas = document.createElement("canvas");
    drawScoreCard(canvas, {
      modeLabel,
      date,
      score,
      total,
      price: report.price,
      risk: report.risk,
      streak,
      signed: wallet,
      rows: results.map((r) => ({
        symbol: r.reveal.symbol,
        verdict: r.reveal.verdict,
        change: r.reveal.priceChange24hPct,
        correct: r.correct,
        skill: r.skill,
        riskCorrect: r.riskCorrect,
      })),
    });
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${APP_ID}-${mode}-${date}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setToast("Score card downloaded");
    }, "image/png");
  };

  const onCopy = async (proofOnly: boolean) => {
    const text = proofOnly
      ? proofLink()
      : [
          `${APP_NAME} ${modeLabel} · ${date}`,
          `Price ${report.price}/5 · Risk ${report.risk}/5 ${grid}`,
          `Learn before you swap. ${window.location.origin}`,
          "#Solana @coingecko_api @superteam",
        ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand("copy");
      ta.remove();
      if (!copied) {
        setToast("Copy unavailable");
        return;
      }
    }
    setToast(proofOnly ? "Verification link copied" : "Share text copied");
  };

  return (
    <div
      className="fade-in fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Score card"
        className="glass pop-in relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-6 sm:rounded-3xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="tactile absolute right-4 top-4 rounded-lg border border-white/10 px-2 py-1 font-mono text-xs text-white/60"
          aria-label="Close score card"
        >
          ESC ✕
        </button>

        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-gem">
          {modeLabel} · {date} UTC
        </p>
        <h2 className="mt-2 text-2xl font-bold">Training report</h2>
        <HoloTilt>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs font-semibold text-gem">Price direction</p>
              <p className="mt-1 text-4xl font-bold">
                {report.price}
                <span className="text-xl text-white/45"> / 5</span>
              </p>
            </div>
            <div className="border-l border-white/15 pl-5">
              <p className="text-xs font-semibold text-violet-300">Risk signals</p>
              <p className="mt-1 text-4xl font-bold">
                {report.risk}
                <span className="text-xl text-white/45"> / 5</span>
              </p>
            </div>
          </div>
          <p className="mt-3 text-xs text-white/65">
            {score} of 10 decisions correct · {streak} day{streak === 1 ? "" : "s"} in your daily streak
          </p>
        </HoloTilt>
        <div className="mt-4 grid gap-2" aria-label="Risk skills">
          {report.breakdown.map(({ skill, correct, attempts }) => (
            <div className="grid grid-cols-[105px_1fr_35px] items-center gap-3 text-xs" key={skill}>
              <span className="text-white/85">{skills[skill].label}</span>
              <div className="flex h-2 gap-1">
                {Array.from({ length: attempts || 1 }, (_, i) => (
                  <span
                    key={i}
                    className={`flex-1 rounded-full ${!attempts ? "bg-white/10" : i < correct ? "bg-gem" : "bg-amber-400/75"}`}
                  />
                ))}
              </div>
              <span className="text-right font-mono text-white/70">{attempts ? correct + "/" + attempts : "—"}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-xl border border-violet-400/20 bg-violet-400/10 p-3.5 text-sm">
          {cleared && (
            <p className="mb-2 font-semibold text-gem">
              {skills[focus].label} · 3/3 focused answers correct. Skill cleared.
            </p>
          )}
          <p className="font-semibold text-violet-200">
            {nextSkill ? "Next drill · " + skills[nextSkill].label : "All five risk questions correct"}
          </p>
          <p className="mt-1 leading-relaxed text-white/80">
            {nextSkill
              ? skills[nextSkill].tip + " Answer all three focused questions correctly to clear this skill."
              : "Try a fresh mix of tokens and practice applying the same checks."}
          </p>
          {review.length > 0 && (
            <p className="mt-2 text-xs text-white/70">
              On this device · {review.map((s) => skills[s].label).join(" · ")}
            </p>
          )}
        </div>
        <button
          data-practice
          type="button"
          onClick={() => onPlayAgain(nextSkill ?? null)}
          className="tactile mt-3 w-full rounded-xl bg-gem px-3 py-3 text-sm font-bold text-ink"
        >
          {nextSkill ? "Practice " + skills[nextSkill].label.toLowerCase() : "Start mixed practice"}
        </button>
        <div className="mt-4 space-y-1.5">
          <p className="telemetry-label">Review your answers</p>
          {results.map((r, i) => {
            const q = rounds[i].question;
            return (
              <details key={r.roundId} className="rounded-xl bg-white/[.04] p-2.5">
                <summary className="cursor-pointer text-xs">
                  <span className="inline-flex w-[90%] items-center gap-2 align-middle">
                    <b className="min-w-0 flex-1 truncate">${r.reveal.symbol}</b>
                    <span className={r.correct ? "text-gem" : "text-amber-300"}>
                      {fmtPct(r.reveal.priceChange24hPct)}
                    </span>
                    <span className={r.riskCorrect ? "text-gem" : "text-amber-300"}>
                      {skills[r.skill].label} {r.riskCorrect ? "✓" : "×"}
                    </span>
                  </span>
                </summary>
                <div className="mt-2 space-y-1 text-xs leading-relaxed text-white/75">
                  <p>
                    Your price call was {r.guess.toLowerCase()}. The price went {r.reveal.verdict.toLowerCase()}.
                  </p>
                  <p>
                    {q.prompt} {q.evidence}
                  </p>
                  {!r.riskCorrect && <p className="text-amber-200">You chose “{q.options[r.choice]}”.</p>}
                  <p className="text-gem">{q.options[r.answer]}</p>
                  <p>{r.lesson}</p>
                </div>
              </details>
            );
          })}
        </div>
        <div className="mt-4 rounded-xl border border-white/10 p-3 text-xs text-white/65">
          <p className="font-semibold text-white">
            {wallet ? "Wallet verified · " + truncateMiddle(wallet.address) : "Server-scored guest run"}
          </p>
          <p className="mt-1">
            {wallet
              ? "The verification link includes your public wallet address and signature."
              : "Optionally sign your two scores. No transaction, no gas."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!wallet && (
              <button
                type="button"
                onClick={onSign}
                disabled={signing || (connected && !canSign)}
                className="tactile flex-auto rounded-lg bg-violet-500/25 p-2.5 font-semibold text-violet-100 disabled:opacity-60"
              >
                {!connected
                  ? "Connect wallet"
                  : signing
                    ? "Verifying…"
                    : canSign
                      ? "Sign score"
                      : "Signing unavailable"}
              </button>
            )}
            <button
              data-copy-proof
              type="button"
              onClick={() => void onCopy(true)}
              className="tactile flex-auto rounded-lg bg-white/10 p-2.5 text-white"
            >
              Copy verification link
            </button>
          </div>
          {notice && <p className="mt-2 text-amber-200">{notice}</p>}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            data-download
            onClick={() => void onDownload()}
            className="tactile rounded-xl border border-white/15 p-3 text-xs font-bold"
          >
            Download PNG
          </button>
          <button
            type="button"
            onClick={() => void onCopy(false)}
            className="tactile rounded-xl border border-white/15 p-3 text-xs font-bold"
          >
            Copy text for X
          </button>
        </div>
        {toast ? (
          <div
            className="fade-in pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-white px-4 py-2 font-mono text-xs font-bold text-ink shadow-xl"
            role="status"
          >
            {toast}
          </div>
        ) : null}
      </div>
    </div>
  );
}
