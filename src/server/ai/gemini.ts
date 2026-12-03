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
  if (s === 429 || /RESOURCE_EXHAUSTED|quota/i.test(m)) {
    return new AppError("AI_RATE_LIMIT", "Gemini API の利用上限（1分または1日あたりの回数）に達しました。", 429, 60);
  }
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
