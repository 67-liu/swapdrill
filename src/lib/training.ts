import type { RoundResult, Skill } from "../types/game";

export const skills: Record<Skill, { label: string; tip: string }> = {
  liquidity: {
    label: "Liquidity",
    tip: "Compare the size of a sale with pool reserves. Smaller pools are easier to move.",
  },
  holders: {
    label: "Large holders",
    tip: "Look at the top wallets together. A large share can give a few sellers outsized influence.",
  },
  contract: {
    label: "Token controls",
    tip: "Check both powers. Mint can increase supply. Freeze can block a token account.",
  },
  flow: {
    label: "Trade balance",
    tip: "Count buys and sells separately. A trade count tells you nothing about its dollar size.",
  },
  age: { label: "Pool age", tip: "Check how much history exists before interpreting a 24-hour statistic." },
};
export const skillList = Object.keys(skills) as Skill[];

export function parseReview(value: string | null): Skill[] {
  try {
    const list = JSON.parse(value ?? "[]");
    return Array.isArray(list) ? [...new Set<Skill>(list.filter((skill) => skillList.includes(skill)))] : [];
  } catch {
    return [];
  }
}

/** Only a completed three-question focus set retires a skill. Price guesses never affect review. */
export function updateReview(previous: Skill[], results: RoundResult[], focus: Skill | null) {
  const pending = new Set(previous);
  for (const result of results) if (!result.riskCorrect) pending.add(result.skill);
  if (focus) {
    const work = results.filter((result) => result.skill === focus);
    if (work.length === 3 && work.every((result) => result.riskCorrect)) pending.delete(focus);
  }
  return [...pending];
}

export function trainingReport(results: RoundResult[]) {
  const breakdown = skillList.map((skill) => {
    const rows = results.filter((r) => r.skill === skill);
    const correct = rows.filter((r) => r.riskCorrect).length;
    return { skill, correct, attempts: rows.length, missed: rows.length - correct };
  });
  const weakest = breakdown
    .filter((row) => row.missed > 0)
    .sort((a, b) => b.missed / b.attempts - a.missed / a.attempts || b.missed - a.missed)[0];
  return {
    price: results.filter((r) => r.correct).length,
    risk: results.filter((r) => r.riskCorrect).length,
    breakdown,
    focus: weakest?.skill ?? null,
  };
}
