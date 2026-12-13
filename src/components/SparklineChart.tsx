"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

import { fmtPrice } from "./RevealCard";

export interface SparklineChartProps {
  prices: number[];
  /** Colors the line emerald when true, crimson when false. */
  positive: boolean;
  height?: number;
  /** Delay before the path-draw animation starts (e.g. to wait for a card flip). */
  drawDelayMs?: number;
}

const W = 600;
const PAD = 10;

function fmtChange(v: number): string {
  if (!Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
}

/** Normalized (0..1) point positions, shared by rendering and on-screen length measurement. */
function normPoints(clean: number[], h: number): [number, number][] {
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const last = clean.length - 1;
  return clean.map((p, i) => [i / last, (PAD + (1 - (p - min) / span) * (h - PAD * 2)) / h]);
}

export function SparklineChart({ prices, positive, height = 120, drawDelayMs = 0 }: SparklineChartProps) {
  const rawId = useId();
  const gradId = `spark${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const boxRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [len, setLen] = useState<number | null>(null);
  const clean = prices.filter((p) => Number.isFinite(p));
  const sig = clean.join(",");

  // The line uses a non-scaling stroke, so dash lengths are in screen pixels: measure the on-screen length.
  useLayoutEffect(() => {
    const el = boxRef.current;
    const pts = sig ? sig.split(",").map(Number) : [];
    if (!el || pts.length < 2) return;
    const norm = normPoints(pts, height);
    const measure = () => {
      const r = el.getBoundingClientRect();
      let total = 0;
      for (let i = 1; i < norm.length; i++) {
        total += Math.hypot((norm[i][0] - norm[i - 1][0]) * r.width, (norm[i][1] - norm[i - 1][1]) * r.height);
      }
      setLen(Math.ceil(total) + 2);
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [sig, height]);

  if (clean.length < 2) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.02] font-mono text-[11px] uppercase tracking-[0.16em] text-white/35"
        style={{ height }}
      >
        Hourly OHLCV unavailable for this pool
      </div>
    );
  }

  const color = positive ? "#14F195" : "#F43F5E";
  const h = height;
  let min = Infinity;
  let max = -Infinity;
  let minIdx = 0;
  let maxIdx = 0;
  clean.forEach((p, i) => {
    if (p < min) {
      min = p;
      minIdx = i;
    }
    if (p > max) {
      max = p;
      maxIdx = i;
    }
  });
  const span = max - min || 1;
  const last = clean.length - 1;
  const x = (i: number) => (i / last) * W;
  const y = (p: number) => PAD + (1 - (p - min) / span) * (h - PAD * 2);
  const pctX = (i: number) => `${(x(i) / W) * 100}%`;
  const pctY = (p: number) => `${(y(p) / h) * 100}%`;

  const line = clean.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(2)},${y(p).toFixed(2)}`).join(" ");
  const area = `${line} L${W},${h} L0,${h} Z`;
  const start = clean[0] ?? 0;
  const lastPrice = clean[last] ?? 0;

  const active = hover ?? last;
  const activePrice = clean[active] ?? lastPrice;
  const activeChange = start !== 0 ? ((activePrice - start) / start) * 100 : NaN;
  const changeUp = !(activeChange < 0);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const idx = Math.round(ratio * last);
    setHover((prev) => (prev === idx ? prev : idx));
  };

  const dot = (
    i: number,
    p: number,
    c: string,
    opts: { label?: string; big?: boolean; live?: boolean; late?: boolean } = {},
  ) => (
    <span
      className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 ${opts.late ? "spark-late" : ""}`}
      style={{ left: pctX(i), top: pctY(p) }}
    >
      <span
        className={`block rounded-full ring-2 ring-[#07080C] ${opts.big ? "h-3 w-3" : "h-2 w-2"} ${opts.live ? "live-dot" : ""}`}
        style={{ background: c, color: c, boxShadow: `0 0 ${opts.big ? 14 : 10}px ${c}` }}
      />
      {opts.label ? (
        <span className="absolute left-1/2 top-2.5 -translate-x-1/2 whitespace-nowrap font-mono text-[9px] text-white/45">
          {opts.label}
        </span>
      ) : null}
    </span>
  );

  const tipShift = active / last > 0.7 ? "-100%" : active / last < 0.3 ? "0%" : "-50%";
  const drawVars = { "--draw-delay": `${drawDelayMs}ms` } as CSSProperties;
  const lineStyle: CSSProperties = len == null ? { opacity: 0 } : { strokeDasharray: len, strokeDashoffset: len };

  return (
    <div>
      <div
        className="mb-1.5 flex items-baseline justify-between gap-2 font-mono text-[11px] tabular-nums"
        aria-live="polite"
      >
        <span className="text-white/45">
          {hover == null ? "latest" : `t+${active}h`}
          <span className="ml-2 font-semibold text-white">{fmtPrice(activePrice)}</span>
        </span>
        <span className={changeUp ? "text-gem" : "text-rug"}>
          {fmtChange(activeChange)} <span className="text-white/35">vs first point</span>
        </span>
      </div>

      <div
        ref={boxRef}
        className="relative w-full cursor-crosshair touch-none select-none"
        style={{ height, ...drawVars }}
        role="img"
        aria-label={`Hourly price sparkline, ${clean.length} points, ${fmtChange(start !== 0 ? ((lastPrice - start) / start) * 100 : NaN)} over the window`}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
      >
        <svg
          viewBox={`0 0 ${W} ${h}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.32" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <line
            x1={0}
            x2={W}
            y1={y(start)}
            y2={y(start)}
            stroke="rgba(255,255,255,0.18)"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          <path d={area} fill={`url(#${gradId})`} className="spark-late" />
          <path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
            className={len == null ? "" : "spark-draw"}
            style={lineStyle}
          />
          {hover != null ? (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={0}
              y2={h}
              stroke="rgba(255,255,255,0.55)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {hover != null ? (
            <line
              x1={0}
              x2={W}
              y1={y(activePrice)}
              y2={y(activePrice)}
              stroke="rgba(255,255,255,0.14)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>
        {hover == null && maxIdx !== last ? dot(maxIdx, max, "#9945FF", { label: "high", late: true }) : null}
        {hover == null && minIdx !== last ? dot(minIdx, min, "#F59E0B", { label: "low", late: true }) : null}
        {hover == null
          ? dot(last, lastPrice, color, { live: true, late: true })
          : dot(active, activePrice, "#FFFFFF", { big: true })}
        {hover != null ? (
          <span
            className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-md border border-white/15 bg-[#07080C]/95 px-2 py-1 font-mono text-[10px] tabular-nums text-white shadow-lg"
            style={{ left: pctX(active), transform: `translate(${tipShift}, calc(-100% - 4px))` }}
          >
            <span className="text-white/45">t+{active}h</span> {fmtPrice(activePrice)}{" "}
            <span className={changeUp ? "text-gem" : "text-rug"}>{fmtChange(activeChange)}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}
