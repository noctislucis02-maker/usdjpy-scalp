/**
 * サーバー専用の設定読み込み。APIキーは process.env からのみ読み、クライアントへは渡さない。
 * （NEXT_PUBLIC_ を付けた変数だけがブラウザに露出する。本アプリのキーには絶対に付けないこと）
 */
import { AppError } from "./errors";

export type FxProviderName = "twelvedata" | "alphavantage" | "yahoo";
export type SearchProviderName = "tavily" | "brave" | "none";
/**
 * two-stage : 1段目 Google検索グラウンディングで最新情報取得・分析 → 2段目 JSONスキーマで構造化（全モデル対応・既定）
 * single    : 検索＋JSONスキーマを1回で（Gemini 3 以降のみ。失敗したら自動で two-stage に切替）
 * off       : Google検索を使わない（外部検索APIの結果だけで分析）
 */
export type GroundingMode = "two-stage" | "single" | "off";

export interface ServerConfig {
  geminiApiKey: string;
  geminiModel: string;
  geminiFallbackModel: string | null;
  grounding: GroundingMode;
  fxProvider: FxProviderName;
  fxApiKey: string;
  fxFallbackProvider: FxProviderName | null;
  searchProvider: SearchProviderName;
  searchApiKey: string;
  minIntervalSec: number;
  mock: boolean;
}

const FX_PROVIDERS: FxProviderName[] = ["twelvedata", "alphavantage", "yahoo"];
const SEARCH_PROVIDERS: SearchProviderName[] = ["tavily", "brave", "none"];
const GROUNDING: GroundingMode[] = ["two-stage", "single", "off"];

function pick<T extends string>(value: string | undefined, allowed: T[], fallback: T): T {
  const v = (value ?? "").trim().toLowerCase() as T;
  return allowed.includes(v) ? v : fallback;
}

export function getConfig(): ServerConfig {
  const env = process.env;
  const fallbackRaw = (env.FX_DATA_FALLBACK_PROVIDER ?? "").trim().toLowerCase();
  const searchApiKey = (env.SEARCH_API_KEY ?? "").trim();
  const fallbackModel = env.GEMINI_FALLBACK_MODEL === undefined ? "gemini-3.8-flash" : env.GEMINI_FALLBACK_MODEL.trim();
  return {
    geminiApiKey: (env.GEMINI_API_KEY ?? "").trim(),
    geminiModel: (env.GEMINI_MODEL ?? "").trim() || "gemini-2.5-flash",
    geminiFallbackModel: fallbackModel || null,
    grounding: pick(env.GEMINI_GROUNDING, GROUNDING, "two-stage"),
    fxProvider: pick(env.FX_DATA_PROVIDER, FX_PROVIDERS, "twelvedata"),
    fxApiKey: (env.FX_DATA_API_KEY ?? "").trim(),
    fxFallbackProvider: FX_PROVIDERS.includes(fallbackRaw as FxProviderName) ? (fallbackRaw as FxProviderName) : null,
    // 外部検索はGoogle検索グラウンディングの補完。キーがあれば tavily、なければ使わない
    searchProvider: pick(env.SEARCH_PROVIDER, SEARCH_PROVIDERS, searchApiKey ? "tavily" : "none"),
    searchApiKey,
    minIntervalSec: Math.max(0, Number(env.ANALYZE_MIN_INTERVAL_SEC ?? 30) || 0),
    mock: env.ANALYZE_MOCK === "1" || env.ANALYZE_MOCK === "true",
  };
}

/** 必須キーのチェック。足りなければ原因が分かるメッセージで止める */
export function assertConfig(c: ServerConfig): void {
  if (c.mock) return;
  const missing: string[] = [];
  if (!c.geminiApiKey) missing.push("GEMINI_API_KEY");
  if (c.fxProvider !== "yahoo" && !c.fxApiKey) missing.push(`FX_DATA_API_KEY（${c.fxProvider}用）`);
  if (missing.length) {
    throw new AppError(
      "MISSING_API_KEY",
      `APIキーが未設定です：${missing.join("、")}。.env.local（Vercelでは Environment Variables）に設定してください。`,
      400,
    );
  }
}
