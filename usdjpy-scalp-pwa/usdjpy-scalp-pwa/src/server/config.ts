/**
 * サーバー専用の設定読み込み。APIキーは process.env からのみ読み、クライアントへは渡さない。
 * （NEXT_PUBLIC_ を付けた変数だけがブラウザに露出する。本アプリのキーには絶対に付けないこと）
 */
import { AppError } from "./errors";

export type FxProviderName = "twelvedata" | "alphavantage" | "yahoo";
export type SearchProviderName = "tavily" | "brave" | "none";
/**
 * on  : Google検索グラウンディングを使う（既定）。1回の呼び出しで検索・分析・JSON出力まで行う
 * off : Google検索を使わない（外部検索APIの結果だけで分析）
 * ※ 旧設定値 "two-stage" / "single" は "on" として扱う（どちらも1回の呼び出しになる）
 */
export type GroundingMode = "on" | "off";

/**
 * JSONの出し方
 * auto   : モデル名から判定（Gemini 3 以降 → schema、それ以外 → prompt）
 * schema : responseJsonSchema（検索と併用できるのは Gemini 3 以降のみ）
 * prompt : プロンプトでJSONを指示し、応答テキストから取り出す（2.5 系で検索と併用する方法）
 */
export type JsonMode = "auto" | "schema" | "prompt";

export interface ServerConfig {
  geminiApiKey: string;
  geminiModel: string;
  grounding: GroundingMode;
  jsonMode: JsonMode;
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
const JSON_MODES: JsonMode[] = ["auto", "schema", "prompt"];

/** GEMINI_MODEL の表記ゆれを吸収（前後の空白・引用符・"models/" 接頭辞） */
export function normalizeModelName(raw: string | undefined): string {
  return (raw ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim()
    .replace(/^models\//, "");
}

function pick<T extends string>(value: string | undefined, allowed: T[], fallback: T): T {
  const v = (value ?? "").trim().toLowerCase() as T;
  return allowed.includes(v) ? v : fallback;
}

export function getConfig(): ServerConfig {
  const env = process.env;
  const fallbackRaw = (env.FX_DATA_FALLBACK_PROVIDER ?? "").trim().toLowerCase();
  const searchApiKey = (env.SEARCH_API_KEY ?? "").trim();
  return {
    geminiApiKey: (env.GEMINI_API_KEY ?? "").trim(),
    // 毎リクエストで process.env.GEMINI_MODEL を読む（未設定時のみ既定値）。別モデルへの自動切替はしない
    geminiModel: normalizeModelName(env.GEMINI_MODEL) || "gemini-2.5-flash",
    grounding: (env.GEMINI_GROUNDING ?? "").trim().toLowerCase() === "off" ? "off" : "on",
    jsonMode: pick(env.GEMINI_JSON_MODE, JSON_MODES, "auto"),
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
