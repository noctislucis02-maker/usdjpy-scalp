/**
 * Google Gemini API（@google/genai）による分析 —— 1回の更新につき generateContent は1回だけ。
 *
 * - 指定モデル（process.env.GEMINI_MODEL）だけを使う。別モデルへの自動切替はしない
 * - SDK の自動リトライは無効（retryOptions.attempts = 1）。429 を連打しないため
 * - 失敗しても同じリクエスト内で再呼び出ししない（JSON整形の失敗も含む）
 *
 * JSONの出し方（GEMINI_JSON_MODE=auto のとき）
 *   Gemini 3 以降  : tools: [{ googleSearch: {} }] ＋ responseJsonSchema を1回で（公式に併用可）
 *   Gemini 2.x など: tools: [{ googleSearch: {} }] ＋ プロンプトでJSONを指示し、応答テキストから取り出す
 *                    （2.5 系は検索とスキーマ指定を同時に使うと 400 になるため）
 */
import { GoogleGenAI } from "@google/genai";
import { AppError } from "../errors";
import { APP_VERSION } from "../version";
import type { GroundingMode, JsonMode } from "../config";
import type { SearchItem } from "../search/search";
import { ANALYSIS_SCHEMA, type AiAnalysis } from "./schema";
import { JSON_OUTPUT_RULES, SYSTEM_PROMPT, withFinalInstruction } from "./prompt";

export interface GeminiRunOptions {
  apiKey: string;
  model: string;
  grounding: GroundingMode;
  jsonMode: JsonMode;
  userPrompt: string;
}

export interface GeminiResult {
  analysis: AiAnalysis;
  /** Google検索グラウンディングで参照したページ（出典） */
  groundingSources: SearchItem[];
  modelUsed: string;
  /** この分析で行った generateContent の回数（常に1） */
  calls: number;
  /** 実際に使った方式（ログ・表示用） */
  strategy: "search+schema" | "search+prompt-json" | "schema";
  warnings: string[];
}

/** SDK応答のうち使う部分だけ（SDKのバージョン差に強くするため自前で型を持つ） */
interface GenResponse {
  text?: string;
  candidates?: {
    finishReason?: string;
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: { web?: { uri?: string; title?: string } }[];
    };
  }[];
  promptFeedback?: { blockReason?: string };
}

/** Gemini 3 以降は検索グラウンディングとJSONスキーマを同じリクエストで使える */
export function supportsSearchWithSchema(model: string): boolean {
  const m = /^gemini-(\d+)/.exec(model);
  return !!m && Number(m[1]) >= 3;
}

export function chooseStrategy(model: string, grounding: GroundingMode, jsonMode: JsonMode): GeminiResult["strategy"] {
  if (grounding === "off") return "schema";
  if (jsonMode === "schema") return "search+schema";
  if (jsonMode === "prompt") return "search+prompt-json";
  return supportsSearchWithSchema(model) ? "search+schema" : "search+prompt-json";
}

export async function runGeminiAnalysis(opts: GeminiRunOptions): Promise<GeminiResult> {
  // retryOptions を変数経由で渡す（SDKの型差でビルドが落ちないように）。attempts=1 = リトライなし
  const httpOptions = { timeout: 100_000, retryOptions: { attempts: 1 } };
  const ai = new GoogleGenAI({ apiKey: opts.apiKey, httpOptions });
  const strategy = chooseStrategy(opts.model, opts.grounding, opts.jsonMode);

  // Gemini 3 以降は温度を既定のまま使う（低い温度を指定すると出力が不安定になることがあるため）。2.x のみ 0.2
  const base = supportsSearchWithSchema(opts.model)
    ? { systemInstruction: SYSTEM_PROMPT }
    : { systemInstruction: SYSTEM_PROMPT, temperature: 0.2 };
  const config =
    strategy === "search+schema"
      ? { ...base, tools: [{ googleSearch: {} }], responseMimeType: "application/json", responseJsonSchema: ANALYSIS_SCHEMA }
      : strategy === "schema"
        ? { ...base, responseMimeType: "application/json", responseJsonSchema: ANALYSIS_SCHEMA }
        : { ...base, systemInstruction: `${SYSTEM_PROMPT}\n\n${JSON_OUTPUT_RULES}`, tools: [{ googleSearch: {} }] };

  const contents =
    withFinalInstruction(opts.userPrompt) +
    (strategy === "schema" ? "" : "\n本日の経済指標・要人発言・ドル円ニュース・オプション情報は、Google検索で確認してから出力してください。");

  let res: GenResponse;
  try {
    res = (await ai.models.generateContent({ model: opts.model, contents, config })) as GenResponse;
  } catch (e) {
    throw mapGeminiError(e, opts.model, strategy);
  }

  const analysis = parseAnalysis(res);
  const groundingSources = groundingOf(res);
  const warnings: string[] = [];
  if (strategy !== "schema" && !groundingSources.length) {
    warnings.push("Google検索の出典が取得できませんでした。指標の時刻・数値は証券会社のカレンダーで確認してください。");
  }
  return { analysis, groundingSources, modelUsed: opts.model, calls: 1, strategy, warnings };
}

/* ---------------- 応答の解析（再呼び出しはしない） ---------------- */

function assertNotBlocked(res: GenResponse) {
  if (res.promptFeedback?.blockReason) {
    throw new AppError("AI_OUTPUT_INVALID", `Gemini が応答をブロックしました（${res.promptFeedback.blockReason}）。`, 502);
  }
  const reason = res.candidates?.[0]?.finishReason;
  if (reason && ["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(reason)) {
    throw new AppError("AI_OUTPUT_INVALID", `Gemini が応答を中断しました（${reason}）。`, 502);
  }
  if (reason === "MAX_TOKENS") {
    throw new AppError("AI_OUTPUT_INVALID", "AIの出力が長すぎて途中で切れました。", 502);
  }
}

/** 応答テキストからJSONを取り出す（コードブロック・前後の文章・末尾カンマを許容） */
export function extractJson(text: string): unknown {
  let t = text.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence) t = fence[1].trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no json object");
  const body = t.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    return JSON.parse(body.replace(/,\s*([}\]])/g, "$1"));
  }
}

function parseAnalysis(res: GenResponse): AiAnalysis {
  assertNotBlocked(res);
  let parsed: unknown;
  try {
    parsed = extractJson(res.text ?? "");
  } catch {
    throw new AppError("AI_OUTPUT_INVALID", "AIの出力からJSONを読み取れませんでした。", 502);
  }
  const o = parsed as Partial<AiAnalysis> | null;
  // 最低限の中身がなければ失敗扱い（足りない項目は sanitize.ts が計算値で補う）
  if (!o || typeof o !== "object" || (!o.bias && !o.levels && !o.environment)) {
    throw new AppError("AI_OUTPUT_INVALID", "AIの出力に分析結果が含まれていませんでした。", 502);
  }
  return o as AiAnalysis;
}

function groundingOf(res: GenResponse): SearchItem[] {
  const meta = res.candidates?.[0]?.groundingMetadata;
  const query = (meta?.webSearchQueries ?? []).join(" / ");
  const seen = new Set<string>();
  return (meta?.groundingChunks ?? [])
    .map((c) => c.web)
    .filter((w): w is { uri: string; title?: string } => !!w?.uri && !seen.has(w.uri) && !!seen.add(w.uri))
    .map((w) => ({ query, title: w.title || w.uri, url: w.uri, snippet: "" }));
}

/* ---------------- 429 の詳細（どの上限に当たったか） ---------------- */

export interface QuotaInfo {
  /** 例 GenerateRequestsPerMinutePerProjectPerModel-FreeTier */
  quotaIds: string[];
  /** 例 generativelanguage.googleapis.com/generate_content_free_tier_requests */
  metrics: string[];
  /** エラーが示すモデル */
  models: string[];
  /** 上限値（"limit: 0" など） */
  limit: number | null;
  /** 再試行までの秒数（RetryInfo.retryDelay / "Please retry in 31.0s"） */
  retryAfterSec: number | null;
  freeTier: boolean;
}

/** Gemini API の 429 応答（SDKのエラーメッセージにJSON本文が含まれる）から上限の種類を取り出す */
export function parseQuotaError(e: unknown): QuotaInfo {
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e ?? "");
  const info: QuotaInfo = { quotaIds: [], metrics: [], models: [], limit: null, retryAfterSec: null, freeTier: false };
  const add = (arr: string[], v: unknown) => {
    if (typeof v === "string" && v && !arr.includes(v)) arr.push(v);
  };
  // JSON本文を探して details を読む
  const start = text.indexOf("{");
  if (start >= 0) {
    try {
      const body = JSON.parse(text.slice(start)) as { error?: { details?: Record<string, unknown>[] } };
      for (const d of body.error?.details ?? []) {
        for (const v of (d.violations as Record<string, unknown>[] | undefined) ?? []) {
          add(info.quotaIds, v.quotaId);
          add(info.metrics, v.quotaMetric);
          add(info.models, (v.quotaDimensions as Record<string, unknown> | undefined)?.model);
          const qv = Number(v.quotaValue);
          if (Number.isFinite(qv)) info.limit = qv;
        }
        if (typeof d.retryDelay === "string") info.retryAfterSec = Math.ceil(parseFloat(d.retryDelay));
      }
    } catch {
      /* 本文がJSONでなければ下の正規表現で拾う */
    }
  }
  for (const m of text.matchAll(/quotaId["']?\s*[:=]\s*["']?([A-Za-z0-9_-]+)/g)) add(info.quotaIds, m[1]);
  for (const m of text.matchAll(/(?:quotaMetric["']?\s*[:=]\s*["']?|metric:\s*)([A-Za-z0-9_./-]+)/g)) add(info.metrics, m[1]);
  for (const m of text.matchAll(/model:\s*([A-Za-z0-9_.-]+)/g)) add(info.models, m[1]);
  const lim = /limit:\s*(\d+)/.exec(text);
  if (lim && info.limit === null) info.limit = Number(lim[1]);
  const retry = /retry in\s*([\d.]+)\s*s/i.exec(text);
  if (retry && info.retryAfterSec === null) info.retryAfterSec = Math.ceil(parseFloat(retry[1]));
  info.freeTier = /free_?tier/i.test([...info.quotaIds, ...info.metrics].join(" ") + text);
  return info;
}

function describeQuota(q: QuotaInfo): string {
  const id = q.quotaIds.join(" ");
  const metric = q.metrics.join(" ");
  const kind = /search|grounding/i.test(id + metric)
    ? "Google検索グラウンディングの回数"
    : /InputTokens|input_token/i.test(id + metric)
      ? /PerDay/i.test(id) ? "1日あたりの入力トークン数" : "1分あたりの入力トークン数"
      : /PerDay/i.test(id)
        ? "1日あたりのリクエスト数"
        : /PerMinute/i.test(id)
          ? "1分あたりのリクエスト数"
          : "利用上限";
  return kind;
}

function rateLimitError(e: unknown, model: string, strategy: GeminiResult["strategy"]): AppError {
  const q = parseQuotaError(e);
  const kind = describeQuota(q);
  const usesSearch = strategy !== "schema";
  const parts = [
    kind === "利用上限" ? "Gemini API の利用上限に達しました（429" : `Gemini API の${kind}の上限に達しました（429`,
    q.freeTier ? "・無料枠" : "",
    q.limit !== null ? `・上限値 ${q.limit}` : "",
    `・モデル ${q.models[0] ?? model}）。`,
  ];
  let hint = "";
  if (q.limit === 0) {
    hint = /search|grounding/i.test(q.quotaIds.join(" ") + q.metrics.join(" "))
      ? "このモデルの無料枠では Google検索グラウンディングが使えません（上限0）。Vercel の環境変数 GEMINI_GROUNDING=off にして Redeploy してください。"
      : `「${q.models[0] ?? model}」はこのAPIキーの無料枠では使えません（上限0）。Google AI Studio の Rate limits で上限が0でないモデルを GEMINI_MODEL に指定してください。`;
  } else if (/PerDay/i.test(q.quotaIds.join(" "))) {
    hint = "1日の上限は米国太平洋時間の0時（日本時間17時）にリセットされます。";
  } else if (!q.quotaIds.length && usesSearch) {
    hint = "上限の種類が返されませんでした。無料枠で Google検索グラウンディングが使えないモデルの可能性があります。GEMINI_GROUNDING=off を試してください。";
  }
  const retry = q.retryAfterSec ?? (/PerDay/i.test(q.quotaIds.join(" ")) ? 300 : 60);
  console.warn("[analyze] 429 detail", JSON.stringify({ model, strategy, ...q }));
  return new AppError("AI_RATE_LIMIT", parts.join("") + hint, 429, Math.min(Math.max(retry, 10), 3600));
}

/* ---------------- エラー変換 ---------------- */

function statusOf(e: unknown): number {
  if (typeof e === "object" && e && "status" in e) {
    const s = Number((e as { status?: unknown }).status);
    if (Number.isFinite(s)) return s;
  }
  const m = /\b(400|401|403|404|429|500|503)\b/.exec(e instanceof Error ? e.message : String(e));
  return m ? Number(m[1]) : NaN;
}

const msgOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function mapGeminiError(e: unknown, model: string, strategy: GeminiResult["strategy"]): AppError {
  if (e instanceof AppError) return e;
  const s = statusOf(e);
  const m = msgOf(e);
  if (/API key not valid|API_KEY_INVALID/i.test(m) || s === 401) {
    return new AppError("AI_AUTH", "Gemini APIキーが無効です（GEMINI_API_KEY を確認）。", 401, 30);
  }
  if (s === 403) return new AppError("AI_AUTH", "Gemini API へのアクセスが拒否されました（キーの権限・制限を確認）。", 403, 30);
  if (s === 429 || /RESOURCE_EXHAUSTED|quota/i.test(m)) return rateLimitError(e, model, strategy);
  if (s === 503 || s === 500 || /overloaded|UNAVAILABLE/i.test(m)) {
    return new AppError("AI_RATE_LIMIT", "Gemini API が混雑しています。", 503, 30);
  }
  if (s === 404 || /no longer available|is not found|not supported for generateContent|does not have access to model/i.test(m)) {
    const raw = process.env.GEMINI_MODEL;
    const from = raw?.trim() ? `GEMINI_MODEL="${raw}"` : "GEMINI_MODEL 未設定のため既定値";
    return new AppError(
      "AI_ERROR",
      `Gemini API がモデル「${model}」を見つけられませんでした（404。送信したモデル名：${model}／${from}／アプリ v${APP_VERSION}）。` +
        `モデル名の綴り、このAPIキーで使えるモデルか（Google AI Studio）、Vercel で環境変数の変更後に Redeploy したかを確認してください。`,
      404,
      30,
    );
  }
  if (s === 400 && strategy === "search+schema" && /controlled generation|response_?mime_?type|response_?(json_)?schema|tool/i.test(m)) {
    return new AppError(
      "AI_ERROR",
      `モデル「${model}」は検索とJSONスキーマの同時利用に未対応です。GEMINI_JSON_MODE=prompt（または auto）にしてください。`,
      400,
      30,
    );
  }
  if (/timed? ?out|abort/i.test(m)) return new AppError("TIMEOUT", "Gemini API の応答がタイムアウトしました。", 504, 20);
  return new AppError("AI_ERROR", `Gemini API エラー：${m}`, 502, 20);
}
