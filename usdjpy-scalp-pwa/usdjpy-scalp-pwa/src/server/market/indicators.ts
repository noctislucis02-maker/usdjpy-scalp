/**
 * 四本値から機械的に計算できる事実（前日高安・スイング高安・ATR・東京レンジなど）。
 * AIには「計算済みの事実」として渡し、価格の創作を防ぐ。
 */
import type { Direction, SessionBlock, Timeframe, VolatilityState } from "@/types/market";
import { BASE_SESSIONS } from "@/data/sample";
import type { Candle, FxInterval, FxRawData } from "../fx/types";

const PIP = 0.01;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const pips = (d: number) => Math.round((d / PIP) * 10) / 10;

export interface SwingPoint {
  t: number;
  price: number;
}

export interface TfStructure {
  tf: Timeframe;
  direction: Direction;
  highs: "higher" | "lower" | "equal";
  lows: "higher" | "lower" | "equal";
  swingHighs: SwingPoint[];
  swingLows: SwingPoint[];
}

export interface MarketContext {
  nowIso: string;
  nowJst: string;
  /** 取引日（JST 6:00切替、YYYY-MM-DD） */
  tradeDate: string;
  rate: number;
  prevClose: number | null;
  prevHigh: number;
  prevLow: number;
  todayHigh: number;
  todayLow: number;
  tokyoRange: { high: number; low: number } | null;
  atr5mPips: number;
  atrRatio: number;
  volState: VolatilityState;
  structures: TfStructure[];
  roundNumbers: number[];
  sessions: SessionBlock[];
  londonFixJst: string;
  candles: Record<FxInterval, Candle[]>;
}

/* ---------------- 時刻ヘルパー ---------------- */

function partsIn(tz: string, t: number) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: Number(p.minute) };
}

/** FXの1日はNYクローズ（NY時間17:00）で切り替わる。DSTも自動で吸収 */
export function fxDayKey(t: number): string {
  return partsIn("America/New_York", t + 7 * 3600_000).date;
}

export function jstLabel(t: number): string {
  const p = partsIn("Asia/Tokyo", t);
  return `${p.date} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function jstTradeDate(t: number): string {
  // JST 6:00 より前は前日扱い
  return partsIn("Asia/Tokyo", t - 6 * 3600_000).date;
}

/** ロンドンフィックス（ロンドン16:00）のJST表記。冬時間 "25:00" / 夏時間 "24:00" */
export function londonFixJst(t: number): string {
  const p = partsIn("Europe/London", t);
  const utcH = new Date(t).getUTCHours();
  const offset = (p.hour - utcH + 24) % 24; // 0 = GMT, 1 = BST
  return offset === 1 ? "24:00" : "25:00";
}

/* ---------------- 計算 ---------------- */

/** フラクタル（左右n本より高い/安い）でスイング高安を検出 */
export function findSwings(c: Candle[], n = 2): { highs: SwingPoint[]; lows: SwingPoint[] } {
  const highs: SwingPoint[] = [];
  const lows: SwingPoint[] = [];
  for (let i = n; i < c.length - n; i++) {
    let isH = true;
    let isL = true;
    for (let k = 1; k <= n; k++) {
      if (!(c[i].h > c[i - k].h && c[i].h >= c[i + k].h)) isH = false;
      if (!(c[i].l < c[i - k].l && c[i].l <= c[i + k].l)) isL = false;
    }
    if (isH) highs.push({ t: c[i].t, price: c[i].h });
    if (isL) lows.push({ t: c[i].t, price: c[i].l });
  }
  return { highs, lows };
}

function compare(a: number | undefined, b: number | undefined, tol = 2 * PIP): "higher" | "lower" | "equal" {
  if (a == null || b == null) return "equal";
  if (b - a > tol) return "higher";
  if (a - b > tol) return "lower";
  return "equal";
}

export function dowStructure(tf: Timeframe, c: Candle[]): TfStructure {
  const { highs, lows } = findSwings(c);
  const h = highs.slice(-3);
  const l = lows.slice(-3);
  const hs = compare(h.at(-2)?.price, h.at(-1)?.price);
  const ls = compare(l.at(-2)?.price, l.at(-1)?.price);
  let direction: Direction = "range";
  if ((hs === "higher" && ls !== "lower") || (ls === "higher" && hs === "equal")) direction = "up";
  if ((hs === "lower" && ls !== "higher") || (ls === "lower" && hs === "equal")) direction = "down";
  return { tf, direction, highs: hs, lows: ls, swingHighs: h, swingLows: l };
}

export function atrPips(c: Candle[], period = 14): number {
  if (c.length < period + 1) return 0;
  const trs: number[] = [];
  for (let i = 1; i < c.length; i++) {
    trs.push(Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c)));
  }
  const last = trs.slice(-period);
  return pips(last.reduce((a, b) => a + b, 0) / last.length);
}

export function buildContext(fx: FxRawData, now = Date.now()): MarketContext {
  const { candles } = fx;
  const c1 = candles["1m"];
  const rate = r3(fx.lastPrice && Number.isFinite(fx.lastPrice) ? fx.lastPrice : c1[c1.length - 1].c);

  // 前日高安（1時間足をNYクローズ基準でグループ化）
  const byDay = new Map<string, Candle[]>();
  for (const k of candles["1h"]) {
    const key = fxDayKey(k.t);
    byDay.set(key, [...(byDay.get(key) ?? []), k]);
  }
  const days = [...byDay.keys()].sort();
  const today = byDay.get(days[days.length - 1]) ?? [];
  const prev = days.length >= 2 ? byDay.get(days[days.length - 2]) ?? [] : [];
  const hi = (xs: Candle[]) => Math.max(...xs.map((x) => x.h));
  const lo = (xs: Candle[]) => Math.min(...xs.map((x) => x.l));
  const prevHigh = prev.length ? r3(hi(prev)) : r3(hi(today));
  const prevLow = prev.length ? r3(lo(prev)) : r3(lo(today));
  const prevClose = prev.length ? r3(prev[prev.length - 1].c) : null;

  // 本日高安は細かい足（15分足）で
  const todayKey = days[days.length - 1];
  const today15 = candles["15m"].filter((k) => fxDayKey(k.t) === todayKey);
  const todayHigh = r3(Math.max(hi(today15.length ? today15 : today), rate));
  const todayLow = r3(Math.min(lo(today15.length ? today15 : today), rate));

  // 東京時間（JST 8:00〜15:00）のレンジ
  const tradeDate = jstTradeDate(now);
  const tokyo = candles["15m"].filter((k) => {
    const p = partsIn("Asia/Tokyo", k.t);
    return jstTradeDate(k.t) === tradeDate && p.hour >= 8 && p.hour < 15;
  });
  const tokyoRange = tokyo.length ? { high: r3(hi(tokyo)), low: r3(lo(tokyo)) } : null;

  // ボラティリティ（5分足ATRの直近14本 / 過去50本）
  const c5 = candles["5m"];
  const atrNow = atrPips(c5, 14);
  const atrBase = atrPips(c5.slice(0, Math.max(15, c5.length - 14)), Math.min(50, Math.max(14, c5.length - 15)));
  const atrRatio = atrBase > 0 ? Math.round((atrNow / atrBase) * 100) / 100 : 1;
  const volState: VolatilityState = atrRatio >= 1.3 ? "expanding" : atrRatio <= 0.75 ? "squeezing" : "normal";

  // キリ番（0.50刻み、現在値の上下各3本）
  const base = Math.floor(rate * 2) / 2;
  const roundNumbers = [-2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3].map((d) => r3(base + d)).filter((p) => Math.abs(p - rate) <= 1.6);

  const fix = londonFixJst(now);
  const sessions = BASE_SESSIONS.map((s) =>
    s.id === "london-fix" ? { ...s, start: fix, end: fix === "24:00" ? "24:30" : "25:30" } : s,
  );

  return {
    nowIso: new Date(now).toISOString(),
    nowJst: jstLabel(now),
    tradeDate,
    rate,
    prevClose,
    prevHigh,
    prevLow,
    todayHigh,
    todayLow,
    tokyoRange,
    atr5mPips: atrNow,
    atrRatio,
    volState,
    structures: [
      dowStructure("1H", candles["1h"]),
      dowStructure("15M", candles["15m"]),
      dowStructure("5M", candles["5m"]),
      dowStructure("1M", candles["1m"]),
    ],
    roundNumbers,
    sessions,
    londonFixJst: fix,
    candles,
  };
}

/** AIに渡す四本値CSV（JST表記・直近N本） */
export function candlesCsv(c: Candle[], n: number): string {
  return ["time_jst,open,high,low,close", ...c.slice(-n).map((k) => `${jstLabel(k.t).slice(5)},${k.o.toFixed(3)},${k.h.toFixed(3)},${k.l.toFixed(3)},${k.c.toFixed(3)}`)].join("\n");
}
