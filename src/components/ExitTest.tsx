"use client";

import { useEffect, useRef, useState } from "react";
import { compareRates, QUOTE_LIFETIME, sizePair, sizeShare } from "../lib/exit";
import type { ExitQuote } from "../types/game";

function dollars(value: number) {
  return "$" + value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function percent(value: number) {
  if (value < 0.01) return "<0.01%";
  if (value > 1 && value < 1.005) return ">1%";
  if (value < 1 && value > 0.995) return "<1%";
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 }) + "%";
}

export function SizePicker({ value, onSelect }: { value: number; onSelect: (amount: number) => void }) {
  return (
    <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Hypothetical sale size">
      {[100, 1000, 5000, 10000].map((size) => (
        <button
          key={size}
          type="button"
          aria-pressed={value === size}
          onClick={() => onSelect(size)}
          className={`tactile min-h-10 rounded-xl border font-mono text-sm font-semibold ${
            value === size
              ? "border-gem/60 bg-gem/15 text-gem"
              : "border-white/10 bg-white/5 text-white/80 hover:border-gem/40"
          }`}
        >
          {size === 100 ? "$100" : "$" + size / 1000 + "K"}
        </button>
      ))}
    </div>
  );
}

/** The 1% reference is the drill's arithmetic question, never a predicted execution cost. */
export function PoolLesson({ amount, reserves }: { amount: number; reserves: number }) {
  const share = sizeShare(amount, reserves);
  if (share === null) return null;
  return (
    <div className="mb-3" aria-live="polite">
      <p className="flex flex-wrap items-baseline justify-between gap-1 text-base font-semibold">
        <span>What if you sold {dollars(amount)}?</span>
        <span className={share > 1 ? "text-amber-200" : "text-violet-200"}>{percent(share)} of reserves</span>
      </p>
      <p className="mt-1 text-sm leading-snug text-white/75">
        1% of this pool was {dollars(reserves / 100)}. Try a size, then check a live quote.
      </p>
    </div>
  );
}

type Observation = { quote: ExitQuote } | { error: string; retryOther: boolean };

async function readQuote(mint: string, usd: number, signal: AbortSignal): Promise<Observation> {
  try {
    const res = await fetch("/api/quote?" + new URLSearchParams({ mint, usd: String(usd) }), {
      cache: "no-store",
      signal,
    });
    const data = await res.json();
    if (!res.ok) return { error: data.error?.message ?? "No quote received.", retryOther: res.status === 422 };
    return { quote: data };
  } catch {
    return { error: "Couldn’t reach the quote service. Please retry.", retryOther: false };
  }
}

function output(usdc: number) {
  if (usdc > 0 && usdc < 0.01) return "<0.01";
  return usdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function RatePair({ mint, amount }: { mint: string; amount: number }) {
  const sizes = sizePair(amount);
  const [rows, setRows] = useState<Observation[]>([]);
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const expiry = useRef<number>(undefined);
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!rows.length || !table.current) return;
    const area = table.current.getBoundingClientRect();
    if (area.top < window.innerHeight && area.bottom > window.innerHeight) {
      table.current.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }, [rows]);
  useEffect(
    () => () => {
      controller.current?.abort();
      window.clearTimeout(expiry.current);
    },
    [],
  );

  async function check() {
    if (busy) return;
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    window.clearTimeout(expiry.current);
    setRows([]);
    setBusy(true);
    setExpired(false);
    const first = await readQuote(mint, sizes[0], ac.signal);
    if (ac.signal.aborted) return;
    setRows([first]);
    if ("error" in first && !first.retryOther) {
      setBusy(false);
      return;
    }
    // Space the two reads for Jupiter's keyless tier. Changing size unmounts and cancels this pair.
    const started = Date.now();
    expiry.current = window.setTimeout(() => setExpired(true), QUOTE_LIFETIME);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 2100));
    if (ac.signal.aborted) return;
    if (Date.now() - started >= QUOTE_LIFETIME) {
      setExpired(true);
      setBusy(false);
      return;
    }
    const second = await readQuote(mint, sizes[1], ac.signal);
    if (ac.signal.aborted) return;
    setRows([first, second]);
    setBusy(false);
  }

  const [small, large] = rows.map((row) => ("quote" in row ? row.quote : null));
  const change = compareRates(small, large);
  const hasComparison = !expired && Boolean(change);
  useEffect(() => {
    if (hasComparison) window.dispatchEvent(new Event("swapdrill:quote-comparison"));
  }, [hasComparison]);
  const error = rows.some((row) => "error" in row);
  return (
    <div className="mt-3 scroll-mt-28" ref={table}>
      <button
        type="button"
        data-quote
        onClick={check}
        disabled={busy}
        className="tactile min-h-11 w-full rounded-xl bg-gem px-2 py-2 text-sm font-bold text-ink disabled:opacity-70"
      >
        {busy
          ? "Checking " + dollars(sizes[rows.length ? 1 : 0]) + "…"
          : rows.length
            ? "Refresh both quotes"
            : "Compare " + dollars(sizes[0]) + " vs " + dollars(sizes[1]) + " live"}
      </button>
      <div role="status" aria-live="polite" aria-atomic="true">
        {!!rows.length && (
          <div className="mt-3 overflow-hidden rounded-xl border border-white/10 bg-black/25">
            <div className="flex justify-between bg-white/5 px-3 py-2 text-xs text-white/70">
              <span>Sale size</span>
              <span>USDC from Jupiter</span>
            </div>
            {sizes.map((size, index) => {
              const row = rows[index];
              return (
                <div className="flex items-baseline justify-between gap-3 border-t border-white/5 px-3 py-2" key={size}>
                  <span className="font-mono text-sm">{dollars(size)}</span>
                  <span className="min-w-0 text-right">
                    {!row ? (
                      <span className="text-sm text-white/60">{busy ? "Checking…" : "Not checked"}</span>
                    ) : "error" in row ? (
                      <span className="text-sm text-amber-200">{row.error}</span>
                    ) : (
                      <>
                        <b className="block break-all font-mono text-lg tabular-nums" data-output={size}>
                          {row.quote.usdc.toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 6,
                          })}
                        </b>
                        <span className="block text-xs text-white/65">
                          {row.quote.inputTokens.toLocaleString("en-US", { maximumSignificantDigits: 8 })} tokens ·{" "}
                          {row.quote.fetchedAt.slice(11, 19)} UTC
                        </span>
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {expired ? (
          <p className="mt-3 text-sm text-amber-200">This check is over 30 seconds old. Refresh both quotes.</p>
        ) : change ? (
          <div data-comparison className="mt-3 rounded-xl border border-violet-300/20 bg-violet-400/10 p-3">
            <p className="font-semibold text-violet-100">
              {Math.abs(change.percent) < 0.01
                ? "The two rates differ by less than 0.01%."
                : "The larger sale quotes " +
                  percent(Math.abs(change.percent)) +
                  (change.percent < 0 ? " less" : " more") +
                  " per token."}
            </p>
            <p className="mt-1 text-sm leading-snug text-white/80">
              {Math.abs(change.difference) < 0.005
                ? "The difference on the larger sale is under 0.01 USDC."
                : "At the smaller sale’s rate you’d get " +
                  output(change.expected) +
                  " USDC. The larger quote is " +
                  output(Math.abs(change.difference)) +
                  " USDC " +
                  (change.difference < 0 ? "lower." : "higher.")}{" "}
              Routes, fees and prices can change between checks.
            </p>
          </div>
        ) : !busy && error ? (
          <p className="mt-2 text-sm text-white/75">
            A missing quote leaves the outcome unknown. It does not mean zero USDC.
          </p>
        ) : small && large ? (
          <p className="mt-2 text-sm text-amber-200">
            The quotes don’t share a comparable price, size or time window. Refresh both.
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ExitTest({
  mint,
  reserves,
  initialAmount,
}: {
  mint: string;
  reserves: number | null;
  initialAmount: number;
}) {
  const [amount, setAmount] = useState(initialAmount);
  const share = sizeShare(amount, reserves);
  return (
    <section className="glass rounded-2xl p-4 sm:p-5" aria-label="Compare sale sizes">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">What would you get back?</h2>
        <span className="font-mono text-sm text-gem">{dollars(amount)} sale</span>
      </div>
      <p className="mb-3 mt-1 text-sm text-white/75">
        Check a sale in USDC, a dollar-linked token. No wallet or trade.
      </p>
      <SizePicker value={amount} onSelect={setAmount} />
      <input
        type="range"
        id="slip-range"
        min={100}
        max={25000}
        step={10}
        value={amount}
        aria-label="Custom sale size in dollars"
        aria-valuetext={dollars(amount)}
        onChange={(e) => setAmount(Number(e.target.value))}
        className="slip-range my-4"
        style={{ "--fill": ((amount - 100) / 24900) * 100 + "%" } as React.CSSProperties}
      />
      <p className="text-sm text-white/75">
        {share === null ? (
          "Main pool depth is unknown. You can still request quotes."
        ) : (
          <>
            {dollars(amount)} equals <b className="text-white">{percent(share)}</b> of the main pool’s reserves. This
            measures size only.
          </>
        )}
      </p>
      <RatePair mint={mint} amount={amount} key={amount} />
      <p className="mt-3 text-xs leading-relaxed text-white/65">
        The CoinGecko price sets the token amount. Jupiter checks each sale separately on Solana. Quotes can change.
      </p>
    </section>
  );
}
