/** Wire contracts shared by the frontend and the App Router handlers. */
export type Verdict = "UP" | "DOWN";
export type RiskGrade = "A" | "B" | "C" | "D" | "F";
export type VolumeTrend = "rising" | "steady" | "falling" | "unavailable";
export type PreSwapVerdict = "SAFE_TO_EXPLORE" | "PROCEED_WITH_CAUTION" | "HIGH_RUG_RISK";

export interface PlainEnglishFlag {
  id?: string;
  title: string;
  tone: "positive" | "warning" | "danger";
  detail: string;
}

export interface ClueHints {
  liquidity: string;
  fdvToLiquidity: string;
  buySell: string;
  poolAge: string;
  volumeTrend: string;
}

export interface VolumeClue {
  direction: VolumeTrend;
  /** Latest hour's volume versus the hourly average of the preceding five hours. */
  changePct: number | null;
}

export interface ExitQuote {
  inputTokens: number;
  usdc: number;
  referencePriceUsd: number;
  priceImpact: number | null;
  fetchedAt: string;
}

export interface SecurityAudit {
  decimals: number | null;
  /** Null when the RPC could not provide a complete extension list. */
  extensions: {
    permanentDelegate: boolean;
    transferHook: boolean;
    nonTransferable: boolean;
    feeBps: number[];
  } | null;
  /** True when revoked, false when set, and null when unverified. */
  mintAuthorityRevoked: boolean | null;
  /** True when revoked, false when set, and null when unverified. */
  freezeAuthorityRevoked: boolean | null;
  tokenProgram: "SPL" | "Token-2022" | "Unknown";
}

export interface RoundClues {
  liquidityUsd: number;
  fdvToLiquidity: number;
  transactions24h: number;
  /** Null means no sells were recorded, so the ratio is undefined. */
  buySellRatio: number | null;
  poolAgeHours: number;
  volumeTrend: VolumeClue;
  securityAudit: SecurityAudit;
  clueHints: ClueHints;
}

export interface SignalBullet {
  id: "liquidity" | "valuation" | "flow" | "volume" | "age" | "momentum" | "contract";
  tone: "positive" | "neutral" | "caution";
  text: string;
}

export interface RoundReveal {
  verdict: Verdict;
  name: string;
  symbol: string;
  mint: string;
  dex: string;
  /** Older daily snapshots can predate the pool link. */
  poolAddress?: string;
  /** USD price of the selected pool's base token at discovery. */
  priceUsd: number | null;
  priceChange24hPct: number;
  /** Hourly USD closes in chronological order. Empty when unavailable. */
  ohlcvClosePrices: number[];
  securityAudit: SecurityAudit;
  signals: SignalBullet[];
  analystTakeaway: string;
  solscanUrl: string;
  jupiterUrl: string;
}

export type Skill = "liquidity" | "holders" | "contract" | "flow" | "age";
export type Mode = "daily" | "practice";

export interface RiskQuestion {
  skill: Skill;
  prompt: string;
  evidence: string;
  options: string[];
}

export interface GameRound {
  id: string;
  clues: RoundClues;
  question: RiskQuestion;
}

export interface Challenge {
  mode: Mode;
  date: string;
  runId: string;
  rounds: GameRound[];
}

export interface RoundResult {
  roundId: string;
  skill: Skill;
  guess: Verdict;
  correct: boolean;
  choice: number;
  answer: number;
  riskCorrect: boolean;
  flag: "clear" | "warning" | "unknown";
  lesson: string;
  reveal: RoundReveal;
}

export interface Receipt {
  token: string;
  message: string;
}
export interface AnswerResponse {
  result: RoundResult;
  receipt?: Receipt;
}
export interface ScoreProof {
  token: string;
  address?: string;
  signature?: string;
}
export interface ScoreSummary {
  mode: Mode;
  date: string;
  total: number;
  price: number;
  risk: number;
  address?: string;
}

export interface InspectMetrics {
  fdvUsd: number | null;
  fdvToLiquidity: number | null;
  transactions24h: number | null;
  buySellRatio: number | null;
  poolAgeHours: number | null;
  poolAddress: string | null;
  priceChange24hPct: number | null;
}

export interface TokenLaunchpadInfo {
  graduationPct: number | null;
  completed: boolean | null;
  completedAt: string | null;
  migratedPoolAddress: string | null;
}

export interface TokenInfoMetadata {
  description: string | null;
  coingeckoCoinId: string | null;
  gtVerified: boolean | null;
  launchpad: TokenLaunchpadInfo | null;
}

export interface InspectResponse {
  mint: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  /** Local observation time of the CoinGecko token snapshot, not a block timestamp. */
  observedAtMs: number;
  /** Only the leading pool can be used to estimate its depth. */
  liquidityUsd: number | null;
  tokenReservesUsd: number | null;
  volume24hUsd: number | null;
  /** CoinGecko reports these for its top pool, not across every pool. */
  buys24h: number | null;
  sells24h: number | null;
  riskGrade: RiskGrade;
  securityAudit: SecurityAudit;
  signals: SignalBullet[];
  analystTakeaway: string;
  metrics: InspectMetrics;
  verdict: PreSwapVerdict;
  plainEnglishSummary: string;
  plainEnglishFlags: PlainEnglishFlag[];
  /** Share of total supply held by up to ten reported wallets, skipping labeled pool, vault, and burn accounts. */
  top10HolderPct: number | null;
  holderCount: number | null;
  gtScore: number | null;
  tokenInfo: TokenInfoMetadata | null;
  solscanUrl: string;
  jupiterUrl: string;
}

export type ApiErrorCode =
  | "INVALID_STUDY"
  | "QUOTE_UNAVAILABLE"
  | "INVALID_ANSWER"
  | "INVALID_PROOF"
  | "SESSION_EXPIRED"
  | "ANSWER_LOCKED"
  | "INVALID_MINT"
  | "TOKEN_NOT_FOUND"
  | "INSUFFICIENT_POOLS"
  | "COINGECKO_CONFIG"
  | "RATE_LIMITED"
  | "UPSTREAM_RATE_LIMIT"
  | "UPSTREAM_UNAVAILABLE"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_BAD_RESPONSE"
  | "INTERNAL_ERROR";

export interface ApiErrorResponse {
  error: { code: ApiErrorCode; message: string };
}
