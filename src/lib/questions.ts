import "server-only";
import type { RiskQuestion, RoundClues, RoundResult, Skill } from "../types/game";
import { skillList } from "./training.ts";

export function skillOrder(seed: number, focus?: Skill): Skill[] {
  const list = [...skillList.slice(seed % 5), ...skillList.slice(0, seed % 5)];
  if (!focus) return list;
  const others = list.filter((s) => s !== focus);
  return [focus, others[0], focus, others[1], focus];
}

export function exercise(skill: Skill, clues: RoundClues, holders: number | null, seed: number, variant = 0) {
  const {
    securityAudit: audit,
    poolAgeHours: hours,
    liquidityUsd: depth,
    transactions24h: trades,
    buySellRatio,
  } = clues;
  function build(
    prompt: string,
    evidence: string,
    options: string[],
    index: number,
    flag: RoundResult["flag"],
    lesson: string,
  ) {
    const shift = seed % options.length;
    const question: RiskQuestion = {
      skill,
      prompt,
      evidence,
      options: [...options.slice(shift), ...options.slice(0, shift)],
    };
    return { question, answer: (index - shift + options.length) % options.length, flag, lesson };
  }
  switch (skill) {
    case "liquidity": {
      const thin = depth < 100_000;
      const evidence = "$" + Math.floor(depth).toLocaleString("en-US") + " in pool reserves";
      if (variant === 1)
        return build(
          "Would a $500 sale exceed 1% of reserves?",
          evidence,
          ["Yes, over 1%", "No, 1% or less"],
          depth < 50_000 ? 0 : 1,
          depth < 50_000 ? "warning" : "clear",
          "Divide $500 by the pool reserves. At $50,000 the share is exactly 1%. Actual execution depends on the route and liquidity near the current price.",
        );
      if (variant === 2)
        return build(
          "How can you check the exit for a specific size?",
          evidence,
          ["Get a fresh route quote", "Use FDV as cash available", "Count the buys"],
          0,
          thin ? "warning" : "clear",
          "Reserves measure pool depth. Get a quote for your actual size to see a routed estimate. Prices and routes can still change.",
        );
      return build(
        "How large is a $1,000 sale relative to this pool?",
        evidence,
        ["Over 1% of reserves", "1% or less of reserves"],
        thin ? 0 : 1,
        thin ? "warning" : "clear",
        "A $1,000 sale is " +
          (thin ? "over" : "at most") +
          " 1% of this pool. A larger share can move price more. This ratio alone cannot predict a fill.",
      );
    }
    case "contract": {
      const { mintAuthorityRevoked: mint, freezeAuthorityRevoked: freeze } = audit;
      const status = (v: boolean | null) => (v === null ? "unknown" : v ? "revoked" : "active");
      const active = mint === false || freeze === false;
      const off = mint === true && freeze === true;
      if (variant) {
        const minting = variant === 1;
        const control = minting ? mint : freeze;
        return build(
          minting ? "Can the mint authority still issue tokens?" : "Can the freeze authority still freeze accounts?",
          "Mint " + status(mint) + " · Freeze " + status(freeze),
          ["Yes, still active", "No, revoked", "Cannot confirm"],
          control === null ? 2 : control ? 1 : 0,
          control === null ? "unknown" : control ? "clear" : "warning",
          control === null
            ? "The authority lookup was inconclusive. Check the mint account again."
            : (minting
                ? "Mint authority governs new issuance."
                : "Freeze authority governs freezing a token account.") +
                (control
                  ? " This authority was revoked. Check the other token rules separately."
                  : " This control remains active. Check who holds it."),
        );
      }
      return build(
        "Is either built-in token control still active?",
        "Mint " + status(mint) + " · Freeze " + status(freeze),
        ["At least one is active", "Both are revoked", "Cannot confirm"],
        active ? 0 : off ? 1 : 2,
        active ? "warning" : off ? "clear" : "unknown",
        active
          ? [
              mint === false && "The mint authority can increase supply.",
              freeze === false && "The freeze authority can block token accounts.",
            ]
              .filter(Boolean)
              .join(" ")
          : off
            ? "Both controls are revoked. Other token rules and trading risks can still apply."
            : "A missing authority check leaves this question open. Retry the live check before relying on it.",
      );
    }
    case "holders": {
      const concentrated = holders !== null && holders >= 25;
      const exposure =
        holders === null ? "Top wallets · data unavailable" : "Top wallets · " + holders.toFixed(2) + "% of supply";
      if (variant === 1)
        return build(
          "Do these wallets hold at least half the supply?",
          exposure,
          ["At least half", "Less than half", "Cannot tell"],
          holders === null ? 2 : holders >= 50 ? 0 : 1,
          holders === null ? "unknown" : concentrated ? "warning" : "clear",
          holders === null
            ? "No holder share was reported. A missing figure cannot show how dispersed the supply is."
            : "Half means 50%. Even smaller holdings can affect a shallow pool if they move together.",
        );
      if (variant === 2)
        return build(
          "Does this prove how many people control those wallets?",
          exposure,
          ["Yes, one person per wallet", "Cannot tell from wallet data"],
          1,
          holders === null ? "unknown" : concentrated ? "warning" : "clear",
          "One person can own many wallets. Custodians can also hold tokens for many people. Investigate the addresses before inferring control.",
        );
      return build(
        "Do the largest reported wallets control at least a quarter of supply?",
        exposure,
        ["At least a quarter", "Less than a quarter", "Cannot tell"],
        holders === null ? 2 : concentrated ? 0 : 1,
        holders === null ? "unknown" : concentrated ? "warning" : "clear",
        holders === null
          ? "Missing ownership data cannot rule out concentration. Inspect the holder list directly."
          : concentrated
            ? "The reported wallets hold at least 25%. Check for treasury and vesting accounts before drawing conclusions."
            : "The reported wallets fall below 25%. Multiple wallets can still have the same owner.",
      );
    }
    case "flow": {
      const buys = buySellRatio === null ? trades : Math.round(trades * (buySellRatio / (1 + buySellRatio)));
      const sells = trades - buys;
      const warning = sells > buys || trades < 10 || buys / trades > 0.75;
      const activity = buys.toLocaleString("en-US") + " buys · " + sells.toLocaleString("en-US") + " sells";
      if (variant === 1)
        return build(
          "Which side traded more dollars?",
          activity,
          ["Buyers", "Sellers", "Cannot tell from counts"],
          2,
          warning ? "warning" : "clear",
          "A single large sale can outweigh several small buys. Compare dollar volume by side before drawing that conclusion.",
        );
      if (variant === 2)
        return build(
          "Did buys account for more than three quarters of trades?",
          activity,
          ["Yes, over 75%", "No, at most 75%"],
          buys > trades * 0.75 ? 0 : 1,
          warning ? "warning" : "clear",
          "Divide buys by total trades. A high buy share alone cannot explain whether small holders can exit.",
        );
      return build(
        "What does this trade count show?",
        activity,
        ["More sell orders filled", "More buy orders filled", "Equal trade counts"],
        buys < sells ? 0 : buys > sells ? 1 : 2,
        warning ? "warning" : "clear",
        (trades < 10
          ? "The sample is tiny."
          : sells > buys
            ? "Sells outnumber buys."
            : buys / trades > 0.75
              ? "Buys dominate. Check that sellers can exit."
              : "Trading is more two-sided.") + " Counts alone cannot tell you which side traded more money.",
      );
    }
    case "age": {
      const young = hours < 24;
      const duration =
        hours < 1
          ? "Pool opened less than an hour ago"
          : "Pool age · " + Math.floor(hours).toLocaleString("en-US") + " hours";
      if (variant === 1)
        return build(
          "Could this pool cover a full week of trading?",
          duration,
          ["Yes, at least one week", "No, less than one week"],
          hours >= 168 ? 0 : 1,
          hours < 168 ? "warning" : "clear",
          "Seven days are 168 hours. A young pool has a shorter record across market conditions.",
        );
      if (variant === 2)
        return build(
          "What does the creation time actually date?",
          duration,
          ["The trading pool", "The first token issuance", "The first holder wallet"],
          0,
          hours < 168 ? "warning" : "clear",
          "The pool can open long after the token was issued. Check the mint separately for its history.",
        );
      return build(
        "Could this pool cover a full day of trading?",
        duration,
        ["Yes, at least 24 hours", "No, only partial history"],
        young ? 1 : 0,
        hours < 168 ? "warning" : "clear",
        young
          ? "The pool opened less than 24 hours ago. Its daily move covers only the trading history available."
          : hours < 168
            ? "The pool has a full day of history, but less than a week. Early trading can still be volatile."
            : "This pool has at least a week of history. Age alone cannot establish how easy it is to sell.",
      );
    }
  }
}
