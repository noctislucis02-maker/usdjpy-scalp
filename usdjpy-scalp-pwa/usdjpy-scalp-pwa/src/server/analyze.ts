/**
 * /api/analyze の本体。
 *   1) 為替データ取得（＋任意の外部ニュース検索を並列）
 *   2) Gemini 1段目：Google検索グラウンディングで本日の指標・要人発言・ニュースを確認
 *   3) Gemini 2段目：JSONスキーマで構造化 → 4) 検証・マージ
 */
import type { AnalyzeStage, MarketSnapshot } from "@/types/market";
import { SAMPLE_SNAPSHOT } from "@/data/sample";
import { assertConfig, getConfig } from "./config";
import { fetchFx } from "./fx/providers";
import { buildContext } from "./market/indicators";
import { searchMarketInfo } from "./search/search";
import { buildUserPrompt } from "./ai/prompt";
import { runGeminiAnalysis } from "./ai/gemini";
import { buildSnapshot } from "./sanitize";

export type StageCallback = (stage: AnalyzeStage, message: string) => void;

export const STAGE_MESSAGE: Record<AnalyzeStage, string> = {
  fx: "最新レート取得中",
  search: "Google検索で指標・ニュース確認中",
  ai: "AI相場分析中（JSON構造化）",
  validate: "分析結果を検証中",
};

/* 連打・多重タブ対策：最小間隔内は直前の結果を返す（外部APIの無料枠を守る） */
let lastResult: { at: number; snapshot: MarketSnapshot } | null = null;
let inflight: Promise<MarketSnapshot> | null = null;

export async function analyzeMarket(onStage: StageCallback = () => {}): Promise<MarketSnapshot> {
  const cfg = getConfig();
  assertConfig(cfg);

  if (lastResult && cfg.minIntervalSec > 0) {
    const elapsed = (Date.now() - lastResult.at) / 1000;
    if (elapsed < cfg.minIntervalSec) {
      const wait = Math.ceil(cfg.minIntervalSec - elapsed);
      return withWarning(lastResult.snapshot, `前回の分析から${Math.floor(elapsed)}秒です。API節約のため直前の結果を表示しています（${wait}秒後に再分析できます）。`);
    }
  }
  // 同時に複数リクエストが来たら1回の分析を共有する
  if (inflight) return inflight;

  inflight = (async () => {
    if (cfg.mock) return mockRun(onStage);

    // レート取得と（任意の）外部検索は並列で開始する
    onStage("fx", STAGE_MESSAGE.fx);
    const tradeDate = jstTradeDateNow();
    const searchP =
      cfg.searchProvider === "none"
        ? Promise.resolve({ items: [], warnings: cfg.grounding === "off" ? ["ニュース検索なし（GEMINI_GROUNDING=off かつ SEARCH_PROVIDER=none）。経済指標は「要確認」になります。"] : [] })
        : searchMarketInfo(cfg.searchProvider, cfg.searchApiKey, tradeDate);
    searchP.catch(() => {}); // レート取得で失敗した場合の未処理rejection防止
    const fxRes = await fetchFx(cfg.fxProvider, cfg.fxApiKey, cfg.fxFallbackProvider);
    const ctx = buildContext(fxRes.data);
    const searchRes = await searchP;

    const gem = await runGeminiAnalysis({
      apiKey: cfg.geminiApiKey,
      model: cfg.geminiModel,
      fallbackModel: cfg.geminiFallbackModel,
      grounding: cfg.grounding,
      userPrompt: buildUserPrompt(ctx, searchRes.items),
      tradeDate: ctx.tradeDate,
      onPhase: (phase) => (phase === "research" ? onStage("search", STAGE_MESSAGE.search) : onStage("ai", STAGE_MESSAGE.ai)),
    });

    onStage("validate", STAGE_MESSAGE.validate);
    return buildSnapshot(gem.analysis, ctx, {
      // 出典検証用：外部検索の結果 ＋ Google検索グラウンディングの参照先
      search: [...gem.groundingSources, ...searchRes.items],
      warnings: [...(fxRes.warning ? [fxRes.warning] : []), ...searchRes.warnings, ...gem.warnings],
      model: gem.modelUsed,
      fxProvider: fxRes.data.provider,
    });
  })();

  try {
    const snapshot = await inflight;
    lastResult = { at: Date.now(), snapshot };
    return snapshot;
  } finally {
    inflight = null;
  }
}

function withWarning(s: MarketSnapshot, w: string): MarketSnapshot {
  return { ...s, meta: { ...s.meta, warnings: [w, ...(s.meta.warnings ?? []).filter((x) => x !== w)] } };
}

function jstTradeDateNow(): string {
  const d = new Date(Date.now() + 9 * 3600_000 - 6 * 3600_000);
  return d.toISOString().slice(0, 10);
}

/** ANALYZE_MOCK=1：外部APIを呼ばずにサンプルで画面の更新フローを確認する */
async function mockRun(onStage: StageCallback): Promise<MarketSnapshot> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  onStage("fx", STAGE_MESSAGE.fx);
  await sleep(400);
  onStage("search", STAGE_MESSAGE.search);
  await sleep(400);
  onStage("ai", STAGE_MESSAGE.ai);
  await sleep(900);
  onStage("validate", STAGE_MESSAGE.validate);
  const jitter = Math.round((Math.random() - 0.5) * 10) / 100;
  return {
    ...SAMPLE_SNAPSHOT,
    meta: {
      ...SAMPLE_SNAPSHOT.meta,
      generatedAt: new Date().toISOString(),
      tradeDate: jstTradeDateNow(),
      source: "sample",
      warnings: ["モックモード（ANALYZE_MOCK=1）：外部APIは呼ばずサンプルを返しています。"],
    },
    quote: { ...SAMPLE_SNAPSHOT.quote, rate: Math.round((SAMPLE_SNAPSHOT.quote.rate + jitter) * 1000) / 1000, updatedAt: new Date().toISOString() },
  };
}
