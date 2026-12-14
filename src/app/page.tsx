import { GameBoard } from "../components/GameBoard";
import { CoinGeckoAttribution } from "../components/RevealCard";
import { APP_NAME } from "../lib/brand";
import { UserTest } from "../components/UserTest";

export default function Home() {
  return (
    <div className="flex min-h-dvh w-full flex-col">
      <GameBoard />
      <footer className="mx-auto w-full max-w-5xl px-4 pb-8 pt-4 sm:px-6">
        <div className="flex flex-col items-center justify-between gap-3 border-t border-white/5 pt-5 text-center sm:flex-row sm:text-left">
          <p className="font-mono text-[11px] tracking-wide text-white/40">
            {APP_NAME} · Superteam × CoinGecko Long Tail Hackathon · Not financial advice.
          </p>
          <UserTest />
          <CoinGeckoAttribution />
        </div>
      </footer>
    </div>
  );
}
