import type { AnalyzeStreamLine, MarketRefreshResponse } from "@/types/market";
import { analyzeMarket } from "@/server/analyze";
import { toAppError } from "@/server/errors";
import { assertAuthorized, passcodeRequired } from "@/server/auth";
import { describeModelSource, getConfig } from "@/server/config";
import { APP_VERSION } from "@/server/version";
import { chooseStrategy } from "@/server/ai/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** AI分析は30〜60秒かかることがある（Vercel では プランの上限内で有効） */
export const maxDuration = 120;

/**
 * POST /api/analyze
 * - 通常：MarketRefreshResponse（{ ok, snapshot } / { ok:false, error, errorCode }）をJSONで返す
 * - Accept: application/x-ndjson：進捗（stage）を1行ずつ流し、最後の1行に同じ形の結果（type:"result"）を返す
 */
export async function POST(req: Request) {
  const wantsStream = (req.headers.get("accept") ?? "").includes("application/x-ndjson");

  // パスコード（APP_PASSCODE 設定時のみ）。不一致はストリームを開かずに 401
  try {
    assertAuthorized(req);
  } catch (e) {
    const err = toAppError(e);
    return Response.json({ ok: false, error: err.message, errorCode: err.code, retryAfterSec: err.retryAfterSec, appVersion: APP_VERSION } satisfies MarketRefreshResponse, {
      status: err.httpStatus,
    });
  }

  if (!wantsStream) {
    try {
      const snapshot = await analyzeMarket();
      return Response.json({ ok: true, snapshot } satisfies MarketRefreshResponse);
    } catch (e) {
      const err = toAppError(e);
      console.error("[analyze]", err.code, err.message);
      return Response.json(
        { ok: false, error: err.message, errorCode: err.code, retryAfterSec: err.retryAfterSec, appVersion: APP_VERSION } satisfies MarketRefreshResponse,
        { status: err.httpStatus },
      );
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: AnalyzeStreamLine) => controller.enqueue(encoder.encode(JSON.stringify(line) + "\n"));
      try {
        const snapshot = await analyzeMarket((stage, message) => send({ type: "stage", stage, message }));
        send({ type: "result", ok: true, snapshot, appVersion: APP_VERSION });
      } catch (e) {
        const err = toAppError(e);
        console.error("[analyze]", err.code, err.message);
        send({ type: "result", ok: false, error: err.message, errorCode: err.code, retryAfterSec: err.retryAfterSec, appVersion: APP_VERSION });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

/** 設定状況の確認用（キーの値は返さない。パスコード保護時は要認証） */
export async function GET(req: Request) {
  try {
    assertAuthorized(req);
  } catch (e) {
    const err = toAppError(e);
    return Response.json({ ok: false, error: err.message, errorCode: err.code }, { status: err.httpStatus });
  }
  const c = getConfig();
  return Response.json({
    ok: true,
    appVersion: APP_VERSION,
    configured: {
      gemini: !!c.geminiApiKey,
      fx: c.fxProvider === "yahoo" || !!c.fxApiKey,
      search: c.searchProvider === "none" || !!c.searchApiKey,
      passcode: passcodeRequired(),
    },
    providers: {
      // 実際に generateContent に渡すモデル名（process.env.GEMINI_MODEL、未設定時は既定値）
      model: c.geminiModel,
      modelSource: describeModelSource().source,
      // 環境変数に入っている生の値（引用符・空白・接頭辞の混入を確認するため）
      modelEnvRaw: describeModelSource().raw,
      grounding: c.grounding,
      jsonMode: c.jsonMode,
      strategy: chooseStrategy(c.geminiModel, c.grounding, c.jsonMode),
      geminiCallsPerUpdate: 1,
      fx: c.fxProvider,
      fxFallback: c.fxFallbackProvider,
      search: c.searchProvider,
    },
    mock: c.mock,
  });
}
