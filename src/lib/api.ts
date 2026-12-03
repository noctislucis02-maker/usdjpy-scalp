import { UNAUTHORIZED_EVENT, authHeaders } from "./auth";
import type { AnalyzeErrorCode, AnalyzeStage, AnalyzeStreamLine, MarketRefreshResponse, MarketSnapshot } from "@/types/market";

export class AnalyzeError extends Error {
  constructor(
    message: string,
    public code: AnalyzeErrorCode | "NETWORK" = "INTERNAL",
    public retryAfterSec?: number,
    public serverVersion?: string,
  ) {
    super(message);
    this.name = "AnalyzeError";
  }
}

/**
 * 「相場データ更新（AI分析反映）」ボタンから呼ぶ。
 * POST /api/analyze を NDJSON で受け、進捗（stage）を onStage に流しながら最終結果を返す。
 * APIキーはサーバー側だけで使われ、ブラウザには一切渡らない。
 */
export async function analyzeMarket(onStage: (stage: AnalyzeStage, message: string) => void): Promise<MarketSnapshot> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 150_000);
  let res: Response;
  try {
    res = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson", ...authHeaders() },
      body: JSON.stringify({ pair: "USD/JPY", clientTime: new Date().toISOString() }),
      cache: "no-store",
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    const aborted = e instanceof Error && e.name === "AbortError";
    throw new AnalyzeError(aborted ? "分析がタイムアウトしました（150秒）。" : "サーバーに接続できません。通信状況を確認してください。", aborted ? "TIMEOUT" : "NETWORK");
  }

  try {
    const type = res.headers.get("content-type") ?? "";
    if (res.status === 401) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
      throw new AnalyzeError("パスコードが無効です。再入力してください。", "UNAUTHORIZED");
    }
    // ストリームでない応答（試行過多の429・ホスティング側のエラーページ等）
    if (!type.includes("ndjson") || !res.body) {
      const json = (await res.json().catch(() => null)) as MarketRefreshResponse | null;
      if (json?.ok && json.snapshot) return json.snapshot;
      throw new AnalyzeError(json?.error ?? `サーバーエラー（HTTP ${res.status}）`, json?.errorCode ?? "INTERNAL", json?.retryAfterSec, json?.appVersion);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let result: MarketRefreshResponse | null = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as AnalyzeStreamLine;
        if (msg.type === "stage") onStage(msg.stage, msg.message);
        else result = msg;
      }
      if (done) break;
    }
    if (!result) throw new AnalyzeError("分析結果を受信できませんでした。", "INTERNAL");
    if (!result.ok || !result.snapshot)
      throw new AnalyzeError(result.error ?? "分析に失敗しました。", result.errorCode ?? "INTERNAL", result.retryAfterSec, result.appVersion);
    return result.snapshot;
  } catch (e) {
    if (e instanceof AnalyzeError) throw e;
    const aborted = e instanceof Error && e.name === "AbortError";
    throw new AnalyzeError(aborted ? "分析がタイムアウトしました（150秒）。" : "分析結果の受信中に通信が切れました。", aborted ? "TIMEOUT" : "NETWORK");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 振り返り文を「良かった点／改善点／ルール化への仮説」に振り分ける。
 * 現状は行頭記号によるルールベース。ステップ2でAI整理APIに差し替える想定。
 *   ○ / + / 良 で始まる行 → 良かった点
 *   × / - / 改 で始まる行 → 改善点
 *   → / 仮 / ルール で始まる行 → 仮説
 *   記号なし → 改善点（迷ったら反省側に寄せる）
 */
export function organizeReviewLocally(raw: string): { good: string; improve: string; hypothesis: string } {
  const good: string[] = [];
  const improve: string[] = [];
  const hypo: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const strip = (s: string) => s.replace(/^(○|◯|\+|良[:：]?|×|✕|-|ー|改[:：]?|→|仮[:：]?|ルール[:：]?)\s*/, "");
    if (/^(○|◯|\+|良)/.test(t)) good.push(strip(t));
    else if (/^(→|仮|ルール)/.test(t)) hypo.push(strip(t));
    else improve.push(strip(t));
  }
  const join = (a: string[]) => a.map((s) => `・${s}`).join("\n");
  return { good: join(good), improve: join(improve), hypothesis: join(hypo) };
}
