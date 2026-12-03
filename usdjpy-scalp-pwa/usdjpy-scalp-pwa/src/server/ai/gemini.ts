/**
 * Google Gemini API（@google/genai）による分析。
 *
 * Gemini 2.5 系は「Google検索グラウンディング」と「JSONスキーマ指定」を同じリクエストで使えない（400）ため、
 * 既定は2段階：
 *   1段目：tools: [{ googleSearch: {} }] で最新の指標・要人発言・ニュースを確認し、分析メモ（テキスト）を作る
 *   2段目：responseMimeType=application/json ＋ responseJsonSchema で、1段目のメモと市場データからJSONを作る
 * GEMINI_GROUNDING=single なら1回で試し、拒否されたら自動で2段階に切り替える（Gemini 3 以降向け）。
 */
import { GoogleGenAI } from "@google/genai";
import { AppError } from "../errors";
import type { GroundingMode } from "../config";
import type { SearchItem } from "../search/search";
import { ANALYSIS_SCHEMA, type AiAnalysis } from "./schema";
import { RESEARCH_SYSTEM_PROMPT, SYSTEM_PROMPT, buildResearchPrompt, withFinalInstruction, withResearch } from "./prompt";

export interface GeminiRunOptions {
  apiKey: string;
  model: string;
  fallbackModel: string | null;
  grounding: GroundingMode;
  userPrompt: string;
  tradeDate: string;
  /** 段階が進んだときに呼ぶ（UIの進捗表示用） */
  onPhase?: (phase: "research" | "structure") => void;
}

export interface GeminiResult {
  analysis: AiAnalysis;
  /** Google検索グラウンディングで参照したページ（出典） */
  groundingSources: SearchItem[];
  modelUsed: string;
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

export async function runGeminiAnalysis(opts: GeminiRunOptions): Promise<GeminiResult> {
  const ai = new GoogleGenAI({ apiKey: opts.apiKey, httpOptions: { timeout: 100_000 } });
  try {
    return await runWithModel(ai, opts.model, opts);
  } catch (e) {
    // モデルが使えない（2.5系の新規プロジェクト制限・提供終了など）→ 予備モデルで再実行
    if (isModelUnavailable(e) && opts.fallbackModel && opts.fallbackModel !== opts.model) {
      let r: GeminiResult;
      try {
        r = await runWithModel(ai, opts.fallbackModel, opts);
      } catch (e2) {
        throw mapGeminiError(e2, opts.fallbackModel);
      }
      r.warnings.unshift(
        `モデル ${opts.model} が利用できなかったため ${opts.fallbackModel} で分析しました（GEMINI_MODEL の見直しを推奨）。`,
      );
      return r;
    }
    throw mapGeminiError(e, opts.model);
  }
}

async function runWithModel(ai: GoogleGenAI, model: string, opts: GeminiRunOptions): Promise<GeminiResult> {
  const warnings: string[] = [];

  if (opts.grounding === "off") {
    opts.onPhase?.("structure");
    const analysis = await structure(ai, model, withFinalInstruction(opts.userPrompt));
    return { analysis, groundingSources: [], modelUsed: model, warnings };
  }

  if (opts.grounding === "single") {
    opts.onPhase?.("research");
    try {
      const res = (await ai.models.generateContent({
        model,
        contents: withFinalInstruction(opts.userPrompt) + "\n必要に応じてGoogle検索で本日の経済指標・要人発言・ニュースを確認してから出力してください。",
        config: {
          systemInstruction: SYSTEM_PROMPT,
          tools: [{ googleSearch: {} }],
          responseMimeType: "application/json",
          responseJsonSchema: ANALYSIS_SCHEMA,
          temperature: 0.2,
        },
      })) as GenResponse;
      return { analysis: parseJson(res), groundingSources: groundingOf(res), modelUsed: model, warnings };
    } catch (e) {
      if (isModelUnavailable(e) || !isToolSchemaConflict(e)) throw e;
      warnings.push(`${model} は検索とJSON指定の同時利用に未対応のため、2段階処理に切り替えました。`);
    }
  }

  // ---- 1段目：Google検索グラウンディングで最新情報の確認と分析メモ ----
  opts.onPhase?.("research");
  const research = (await ai.models.generateContent({
    model,
    contents: buildResearchPrompt(opts.userPrompt, opts.tradeDate),
    config: { systemInstruction: RESEARCH_SYSTEM_PROMPT, tools: [{ googleSearch: {} }], temperature: 0.2 },
  })) as GenResponse;
  assertNotBlocked(research);
  const notes = (research.text ?? "").trim();
  const groundingSources = groundingOf(research);
  if (!notes) warnings.push("Google検索での情報収集結果が空でした。経済指標は「要確認」の可能性があります。");
  else if (!groundingSources.length) warnings.push("Google検索の出典が取得できませんでした。指標の時刻・数値は証券会社のカレンダーで確認してください。");

  // ---- 2段目：JSON構造化（ツールなし・スキーマ指定） ----
  opts.onPhase?.("structure");
  const analysis = await structure(ai, model, withResearch(opts.userPrompt, notes, groundingSources));
  return { analysis, groundingSources, modelUsed: model, warnings };
}

async function structure(ai: GoogleGenAI, model: string, prompt: string): Promise<AiAnalysis> {
  const res = (await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseJsonSchema: ANALYSIS_SCHEMA,
      temperature: 0.2,
      maxOutputTokens: 16384,
    },
  })) as GenResponse;
  return parseJson(res);
}

function assertNotBlocked(res: GenResponse) {
  if (res.promptFeedback?.blockReason) {
    throw new AppError("AI_OUTPUT_INVALID", `Gemini が応答をブロックしました（${res.promptFeedback.blockReason}）。`, 502);
  }
  const reason = res.candidates?.[0]?.finishReason;
  if (reason && ["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(reason)) {
    throw new AppError("AI_OUTPUT_INVALID", `Gemini が応答を中断しました（${reason}）。再実行してください。`, 502);
  }
}

function parseJson(res: GenResponse): AiAnalysis {
  assertNotBlocked(res);
  if (res.candidates?.[0]?.finishReason === "MAX_TOKENS") {
    throw new AppError("AI_OUTPUT_INVALID", "AIの出力が長すぎて途中で切れました。再実行してください。", 502);
  }
  const text = (res.text ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(text) as AiAnalysis;
  } catch {
    throw new AppError("AI_OUTPUT_INVALID", "AIの出力をJSONとして解析できませんでした。再実行してください。", 502);
  }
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

/* ---------------- エラー判定 ---------------- */

function statusOf(e: unknown): number {
  if (typeof e === "object" && e && "status" in e) {
    const s = Number((e as { status?: unknown }).status);
    if (Number.isFinite(s)) return s;
  }
  const m = /\b(400|401|403|404|429|500|503)\b/.exec(e instanceof Error ? e.message : String(e));
  return m ? Number(m[1]) : NaN;
}

const msgOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function isModelUnavailable(e: unknown): boolean {
  const s = statusOf(e);
  const m = msgOf(e);
  return s === 404 || /no longer available|is not found|not found for API version|not supported for generateContent|does not have access to model/i.test(m);
}

function isToolSchemaConflict(e: unknown): boolean {
  return statusOf(e) === 400 && /controlled generation|response_?mime_?type|response_?(json_)?schema|tool/i.test(msgOf(e));
}

function mapGeminiError(e: unknown, model: string): AppError {
  if (e instanceof AppError) return e;
  const s = statusOf(e);
  const m = msgOf(e);
  if (/API key not valid|API_KEY_INVALID/i.test(m) || s === 401) {
    return new AppError("AI_AUTH", "Gemini APIキーが無効です（GEMINI_API_KEY を確認）。", 401);
  }
  if (s === 403) return new AppError("AI_AUTH", "Gemini API へのアクセスが拒否されました（キーの権限・制限を確認）。", 403);
  if (s === 429 || /RESOURCE_EXHAUSTED|quota/i.test(m)) {
    return new AppError("AI_RATE_LIMIT", "Gemini API の利用上限（無料枠の1分/1日あたり回数）に達しました。時間をおいて再実行してください。", 429, 60);
  }
  if (s === 503 || s === 500 || /overloaded|UNAVAILABLE/i.test(m)) {
    return new AppError("AI_RATE_LIMIT", "Gemini API が混雑しています。少し待って再実行してください。", 503, 30);
  }
  if (isModelUnavailable(e)) return new AppError("AI_ERROR", `モデル ${model} が利用できません（GEMINI_MODEL を確認）。`, 400);
  if (/timed? ?out|abort/i.test(m)) return new AppError("TIMEOUT", "Gemini API の応答がタイムアウトしました。再実行してください。", 504);
  return new AppError("AI_ERROR", `Gemini API エラー：${m}`, 502);
}
