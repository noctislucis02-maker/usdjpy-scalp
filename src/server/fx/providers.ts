import { AppError, fetchWithTimeout } from "../errors";
import type { FxProviderName } from "../config";
import { OUTPUT_SIZE, sortAndClean, type Candle, type FxInterval, type FxProvider, type FxRawData } from "./types";

const INTERVALS: FxInterval[] = ["1h", "15m", "5m", "1m"];

function rateLimit(provider: string, detail: string): AppError {
  return new AppError("FX_RATE_LIMIT", `為替データAPI（${provider}）の利用上限に達しました。${detail}`, 429, 60);
}

/* ------------------------------------------------------------------ */
/* Twelve Data  https://twelvedata.com/docs#time-series                 */
/* 無料枠: 8クレジット/分・800/日。1回の更新で4クレジット使用             */
/* ------------------------------------------------------------------ */
const TD_INTERVAL: Record<FxInterval, string> = { "1h": "1h", "15m": "15min", "5m": "5min", "1m": "1min" };

interface TdResponse {
  status?: string;
  code?: number;
  message?: string;
  values?: { datetime: string; open: string; high: string; low: string; close: string }[];
}

export function parseTwelveData(json: TdResponse): Candle[] {
  if (json.status === "error" || !json.values) {
    if (json.code === 429) throw rateLimit("Twelve Data", "無料枠は8回/分・800回/日です。1分ほど待って再実行してください。");
    if (json.code === 401) throw new AppError("FX_ERROR", "Twelve Data のAPIキーが無効です（FX_DATA_API_KEY を確認）。", 401);
    throw new AppError("FX_ERROR", `Twelve Data エラー：${json.message ?? "不明"}`, 502);
  }
  return sortAndClean(
    json.values.map((v) => ({
      // timezone=UTC で取得しているので Z を付けて解釈
      t: Date.parse(v.datetime.replace(" ", "T") + "Z"),
      o: Number(v.open),
      h: Number(v.high),
      l: Number(v.low),
      c: Number(v.close),
    })),
  );
}

function twelveData(apiKey: string): FxProvider {
  return {
    name: "twelvedata",
    async fetchAll(): Promise<FxRawData> {
      const results = await Promise.all(
        INTERVALS.map(async (iv) => {
          const url =
            `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent("USD/JPY")}` +
            `&interval=${TD_INTERVAL[iv]}&outputsize=${OUTPUT_SIZE[iv]}&timezone=UTC&apikey=${encodeURIComponent(apiKey)}`;
          const res = await fetchWithTimeout(url);
          if (res.status === 429) throw rateLimit("Twelve Data", "1分ほど待って再実行してください。");
          return [iv, parseTwelveData((await res.json()) as TdResponse)] as const;
        }),
      );
      return { provider: "twelvedata", candles: Object.fromEntries(results) as Record<FxInterval, Candle[]>, fetchedAt: new Date().toISOString() };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Alpha Vantage  FX_INTRADAY（※有料プレミアム機能）                       */
/* ------------------------------------------------------------------ */
const AV_INTERVAL: Record<FxInterval, string> = { "1h": "60min", "15m": "15min", "5m": "5min", "1m": "1min" };

export function parseAlphaVantage(json: Record<string, unknown>, iv: FxInterval): Candle[] {
  const note = (json["Note"] ?? json["Information"]) as string | undefined;
  if (note) {
    if (/premium/i.test(note)) {
      throw new AppError("FX_ERROR", "Alpha Vantage の FX_INTRADAY は有料プレミアム機能です。FX_DATA_PROVIDER を twelvedata に変更してください。", 402);
    }
    throw rateLimit("Alpha Vantage", "無料枠は25回/日です。");
  }
  if (json["Error Message"]) throw new AppError("FX_ERROR", `Alpha Vantage エラー：${String(json["Error Message"])}`, 502);
  const series = json[`Time Series FX (${AV_INTERVAL[iv]})`] as Record<string, Record<string, string>> | undefined;
  if (!series) throw new AppError("FX_ERROR", "Alpha Vantage から時系列データを取得できませんでした。", 502);
  return sortAndClean(
    Object.entries(series).map(([ts, v]) => ({
      t: Date.parse(ts.replace(" ", "T") + "Z"),
      o: Number(v["1. open"]),
      h: Number(v["2. high"]),
      l: Number(v["3. low"]),
      c: Number(v["4. close"]),
    })),
  ).slice(-OUTPUT_SIZE[iv]);
}

function alphaVantage(apiKey: string): FxProvider {
  return {
    name: "alphavantage",
    async fetchAll(): Promise<FxRawData> {
      const results = await Promise.all(
        INTERVALS.map(async (iv) => {
          const url =
            `https://www.alphavantage.co/query?function=FX_INTRADAY&from_symbol=USD&to_symbol=JPY` +
            `&interval=${AV_INTERVAL[iv]}&outputsize=full&apikey=${encodeURIComponent(apiKey)}`;
          const res = await fetchWithTimeout(url);
          return [iv, parseAlphaVantage((await res.json()) as Record<string, unknown>, iv)] as const;
        }),
      );
      return { provider: "alphavantage", candles: Object.fromEntries(results) as Record<FxInterval, Candle[]>, fetchedAt: new Date().toISOString() };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Yahoo Finance 非公式エンドポイント（キー不要・予告なく仕様変更の可能性）   */
/* ------------------------------------------------------------------ */
const YH: Record<FxInterval, { interval: string; range: string }> = {
  "1h": { interval: "1h", range: "10d" },
  "15m": { interval: "15m", range: "5d" },
  "5m": { interval: "5m", range: "2d" },
  "1m": { interval: "1m", range: "1d" },
};

interface YhResponse {
  chart?: {
    error?: { description?: string } | null;
    result?: {
      meta?: { regularMarketPrice?: number };
      timestamp?: number[];
      indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[] }[] };
    }[];
  };
}

export function parseYahoo(json: YhResponse, iv: FxInterval): { candles: Candle[]; last?: number } {
  const r = json.chart?.result?.[0];
  if (!r || json.chart?.error) throw new AppError("FX_ERROR", `Yahoo Finance エラー：${json.chart?.error?.description ?? "データなし"}`, 502);
  const q = r.indicators?.quote?.[0] ?? {};
  const ts = r.timestamp ?? [];
  const candles = sortAndClean(
    ts.map((t, i) => ({ t: t * 1000, o: q.open?.[i] ?? NaN, h: q.high?.[i] ?? NaN, l: q.low?.[i] ?? NaN, c: q.close?.[i] ?? NaN })),
  ).slice(-OUTPUT_SIZE[iv]);
  return { candles, last: r.meta?.regularMarketPrice };
}

function yahoo(): FxProvider {
  return {
    name: "yahoo",
    async fetchAll(): Promise<FxRawData> {
      let last: number | undefined;
      const results = await Promise.all(
        INTERVALS.map(async (iv) => {
          const url = `https://query1.finance.yahoo.com/v8/finance/chart/JPY=X?interval=${YH[iv].interval}&range=${YH[iv].range}`;
          const res = await fetchWithTimeout(url, { headers: { "User-Agent": "Mozilla/5.0 (usdjpy-scalp-pwa)" } });
          if (res.status === 429) throw rateLimit("Yahoo Finance", "しばらく待って再実行してください。");
          if (!res.ok) throw new AppError("FX_ERROR", `Yahoo Finance HTTP ${res.status}`, 502);
          const parsed = parseYahoo((await res.json()) as YhResponse, iv);
          if (iv === "1m") last = parsed.last;
          return [iv, parsed.candles] as const;
        }),
      );
      return { provider: "yahoo", candles: Object.fromEntries(results) as Record<FxInterval, Candle[]>, lastPrice: last, fetchedAt: new Date().toISOString() };
    },
  };
}

export function createFxProvider(name: FxProviderName, apiKey: string): FxProvider {
  switch (name) {
    case "alphavantage":
      return alphaVantage(apiKey);
    case "yahoo":
      return yahoo();
    default:
      return twelveData(apiKey);
  }
}

/** 主プロバイダ → 失敗時はフォールバック（設定時のみ） */
export async function fetchFx(
  primary: FxProviderName,
  apiKey: string,
  fallback: FxProviderName | null,
): Promise<{ data: FxRawData; warning?: string }> {
  try {
    const data = await createFxProvider(primary, apiKey).fetchAll();
    assertEnough(data);
    return { data };
  } catch (e) {
    if (!fallback || fallback === primary) throw e;
    const data = await createFxProvider(fallback, apiKey).fetchAll();
    assertEnough(data);
    const reason = e instanceof Error ? e.message : String(e);
    return { data, warning: `為替データは ${primary} の取得に失敗したため ${fallback} を使用（${reason}）` };
  }
}

function assertEnough(d: FxRawData) {
  for (const iv of INTERVALS) {
    if ((d.candles[iv]?.length ?? 0) < 10) {
      throw new AppError("FX_ERROR", `為替データ（${iv}足）の本数が不足しています。市場休場中の可能性があります。`, 502);
    }
  }
}
