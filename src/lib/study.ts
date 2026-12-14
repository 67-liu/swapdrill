import "server-only";
import { ApiError } from "./coingecko.ts";

type Survey = {
  id: string;
  day: string;
  experience: string;
  example: boolean;
  comparison: boolean;
  seconds: number;
  takeaway: string;
  obstacle: string;
  assistance: string;
  share: boolean;
};

let save: ((response: Survey) => Promise<void>) | undefined;

export function configureStudyStore(store: typeof save) {
  save = store;
}

export async function receiveStudy(data: Record<string, unknown>) {
  const { id, consent, experience, example, comparison, seconds, takeaway, obstacle, assistance, share } = data;
  if (
    Object.keys(data).length !== 10 ||
    typeof id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ||
    consent !== true ||
    typeof example !== "boolean" ||
    typeof comparison !== "boolean" ||
    typeof share !== "boolean" ||
    typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 0 || seconds > 86400 ||
    typeof experience !== "string" || !["first", "experienced", "team"].includes(experience) ||
    typeof assistance !== "string" || !["alone", "help", "stopped"].includes(assistance) ||
    typeof takeaway !== "string" || !["scale", "quote", "always", "unsure"].includes(takeaway) ||
    typeof obstacle !== "string" ||
    !["find", "language", "numbers", "live", "loading", "mobile", "other", "none"].includes(obstacle)
  ) throw new ApiError("INVALID_STUDY", 400, "Check the answers and consent.");
  if (!save) throw new ApiError("INTERNAL_ERROR", 503, "The study is only available on the hosted site.");
  await save({
    id, day: new Date().toISOString().slice(0, 10), experience, example, comparison, seconds,
    takeaway, obstacle, assistance, share,
  });
  return { saved: true };
}
