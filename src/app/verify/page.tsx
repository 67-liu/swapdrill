"use client";

import { useEffect, useState } from "react";
import type { ScoreSummary } from "../../types/game";
import { APP_NAME } from "../../lib/brand";

export default function VerifyPage() {
  const [score, setScore] = useState<ScoreSummary | null>();
  useEffect(() => {
    let current: AbortController;
    async function load() {
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      setScore(undefined);
      try {
        const body = decodeURIComponent(location.hash.slice(1));
        if (!body || body.length > 4096) throw new Error();
        const res = await fetch("/api/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal,
        });
        if (!res.ok) throw new Error();
        const value = await res.json();
        if (!signal.aborted) setScore(value);
      } catch {
        if (!signal.aborted) setScore(null);
      }
    }
    void load();
    window.addEventListener("hashchange", load);
    return () => {
      current.abort();
      window.removeEventListener("hashchange", load);
    };
  }, []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center p-5">
      <section className="glass rounded-3xl p-7">
        <div className="font-mono text-xs uppercase tracking-widest text-gem">{APP_NAME} · Result</div>
        <h1 className="my-4 text-3xl font-bold" role="status">
          {score === undefined ? "Checking score…" : score ? "Score verified" : "Could not verify score"}
        </h1>
        {score ? (
          <>
            <p>
              {score.mode === "daily" ? "Daily 5" : "Practice"} · {score.date} UTC
            </p>
            <div className="my-6 grid grid-cols-2 gap-3 text-2xl font-bold">
              <p className="text-gem">
                Price {score.price}/{score.total}
              </p>
              <p className="text-violet-300">
                Risk {score.risk}/{score.total}
              </p>
            </div>
            <p className="break-all text-sm text-white/80">
              {score.address ? "Wallet signature verified · " + score.address : "Guest run · No wallet signature"}
            </p>
            <p className="mt-2 text-sm text-white/60">
              The server recorded these answers for a completed run. Replay and outside help are possible.
            </p>
          </>
        ) : (
          score === null && <p>Check the link or retry later. An expired server key can also invalidate a receipt.</p>
        )}
        <a href="/" className="mt-6 block rounded-xl bg-gem p-3 text-center font-bold text-ink">
          Play {APP_NAME} →
        </a>
      </section>
    </main>
  );
}
