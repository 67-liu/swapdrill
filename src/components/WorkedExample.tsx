"use client";

import { useEffect, useRef, useState } from "react";
import { CoinGeckoAttribution } from "./RevealCard";

// Recorded in docs/02-decision.png and docs/03-quote.png. This lesson never feeds the live APIs or scores.
const small = 98.192889;
const large = 958.0336;
const scaled = small * 10;
const gap = scaled - large;

export function WorkedExample({ onLive }: { onLive: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<"scale" | "check" | null>(null);
  useEffect(() => {
    if (choice) window.dispatchEvent(new Event("swapdrill:example-result"));
  }, [choice]);
  useEffect(() => {
    const open = () => {
      if (window.location.hash === "#example" && !dialog.current?.open) dialog.current?.showModal();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  function reset() {
    setChoice(null);
    if (window.location.hash === "#example")
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="tactile py-1 font-semibold text-violet-200 underline decoration-violet-300/45 underline-offset-4"
        onClick={() => dialog.current?.showModal()}
      >
        Try a real example
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="example-title"
        onClose={reset}
        className="m-auto max-h-[92dvh] w-[min(92vw,31rem)] overflow-y-auto overscroll-contain rounded-3xl border border-violet-300/25 bg-panel p-4 text-white shadow-2xl backdrop:bg-black/80 backdrop:backdrop-blur-sm sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-xs uppercase tracking-wide text-violet-200">
            Recorded example · 14 Dec 2026
          </span>
          <button
            type="button"
            aria-label="Close example"
            onClick={() => dialog.current?.close()}
            className="tactile h-9 w-9 shrink-0 rounded-full border border-white/20 text-lg"
          >
            ×
          </button>
        </div>
        <h2 id="example-title" className="mt-3 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
          Up <span className="text-gem">963%</span>. Can you sell at that price?
        </h2>
        <p className="mt-3 text-base leading-snug text-white/85">
          CoinGecko showed a 24-hour rally in a Solana pool. Jupiter quoted <b>{small} USDC</b> for $100
          worth of the token. USDC is a dollar-linked token.
        </p>
        <div className="my-4 rounded-2xl border border-white/10 bg-black/25 p-4">
          <p className="font-semibold">Would a $1,000 sale return ten times as much?</p>
          {choice === null ? (
            <div className="mt-3 grid gap-2">
              <button
                type="button"
                onClick={() => setChoice("scale")}
                className="tactile rounded-xl border border-white/15 bg-white/5 p-3 text-left text-sm font-semibold hover:border-violet-300"
              >
                Yes, about {scaled.toFixed(2)} USDC
              </button>
              <button
                type="button"
                onClick={() => setChoice("check")}
                className="tactile rounded-xl border border-white/15 bg-white/5 p-3 text-left text-sm font-semibold hover:border-violet-300"
              >
                We need a second quote
              </button>
            </div>
          ) : (
            <div role="status" className="mt-3">
              <p className="text-sm font-semibold text-violet-200">
                {choice === "check"
                  ? "Exactly. Size can change the rate."
                  : "That assumes the same rate at both sizes."}
              </p>
              <div className="mt-3 flex items-baseline justify-between gap-2 text-sm">
                <span>$100 quote × 10</span>
                <span className="font-mono">{scaled.toFixed(2)} USDC</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-violet-300" />
              <div className="mt-3 flex items-baseline justify-between gap-2 text-sm">
                <span>$1,000 quote</span>
                <span className="font-mono">{large.toFixed(2)} USDC</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-amber-300">
                <div className="h-full rounded-full bg-gem" style={{ width: (large / scaled) * 100 + "%" }} />
              </div>
              <p className="mt-3 font-bold text-amber-200">{gap.toFixed(2)} USDC less than expected</p>
              <p className="mt-2 text-sm leading-snug text-white/80">
                Jupiter quoted less per token on the larger sale. Size, routing, fees and the three seconds between
                quotes can all matter.
              </p>
            </div>
          )}
        </div>
        {choice && (
          <div className="mb-4 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="tactile rounded-xl bg-gem p-3 text-sm font-bold text-ink"
            >
              Play Daily 5
            </button>
            <button
              type="button"
              onClick={() => {
                reset();
                dialog.current?.close();
                onLive();
              }}
              className="tactile rounded-xl border border-white/20 p-3 text-sm font-bold"
            >
              Try live JUP quotes
            </button>
          </div>
        )}
        <p className="text-xs leading-relaxed text-white/70">
          Historical $Punch quotes at 03:00:19 and 03:00:22 UTC, rounded for display. No trade occurred. This example is
          unscored.
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <CoinGeckoAttribution />
          <a
            className="text-xs text-violet-200 underline"
            href="https://github.com/67-liu/swapdrill#one-real-example"
            target="_blank"
            rel="noopener noreferrer"
          >
            See original screenshots
          </a>
        </div>
      </dialog>
    </>
  );
}
