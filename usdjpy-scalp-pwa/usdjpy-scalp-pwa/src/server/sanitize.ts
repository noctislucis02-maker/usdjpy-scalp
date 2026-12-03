/**
 * AI出力の検証と、計算済みデータとのマージ。
 * - 価格が現在値から極端に離れている／順序が崩れている → 計算値で補正し warnings に記録
 * - 時刻の書式が不正 → 「要確認」
 * - 重要度高の指標（時刻確定）には、AIが書き忘れても「前後15分は触らない」を必ず追加
 */
import type {
  CautionRule,
  EconomicEvent,
  Invalidation,
  Level,
  LevelKind,
  MarketSnapshot,
  RangeScenario,
  SessionBlock,
  TimeframeTrend,
} from "@/types/market";
import { UNCONFIRMED } from "@/types/market";
import type { AiAnalysis } from "./ai/schema";
import type { MarketContext } from "./market/indicators";
import type { SearchItem } from "./search/search";

const PIP = 0.01;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const nonEmpty = (s: unknown): s is string => typeof s === "string" && s.trim() !== "";
const TIME_RE = /^(\d{1,2}):([0-5]\d)$/;

/** "HH:mm" を取引日の分（360〜1799）として妥当か判定し、ゼロ埋めして返す */
export function normalizeTime(t: string | undefined): string | null {
  const m = TIME_RE.exec((t ?? "").trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 6) h += 24; // 0〜5時台は翌日表記（24〜29時）に寄せる
  if (h > 29) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function shiftTime(hhmm: string, deltaMin: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = Math.min(29 * 60 + 59, Math.max(6 * 60, h * 60 + m + deltaMin));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function buildSnapshot(
  ai: AiAnalysis,
  ctx: MarketContext,
  opts: { search: SearchItem[]; warnings: string[]; model: string; fxProvider: string },
): MarketSnapshot {
  const warnings = [...opts.warnings];
  const rate = ctx.rate;
  const near = (p: unknown, maxPips: number) => isNum(p) && Math.abs(p - rate) / PIP <= maxPips;

  /* ---- bias ---- */
  const b = ai.bias ?? { buy: 34, sell: 33, range: 33, rationale: [] };
  const raw = [b.buy, b.sell, b.range].map((x) => (isNum(x) && x > 0 ? x : 0));
  const total = raw[0] + raw[1] + raw[2] || 1;
  const buy = Math.round((raw[0] / total) * 100);
  const sell = Math.round((raw[1] / total) * 100);

  /* ---- ranges ---- */
  const fixRange = (s: RangeScenario | undefined, maxPips: number, fallback: RangeScenario, label: string): RangeScenario => {
    if (!s || !near(s.high, maxPips) || !near(s.low, maxPips)) {
      warnings.push(`${label}の価格が不正だったため前日高安ベースで補正しました。`);
      return fallback;
    }
    const high = Math.max(s.high, s.low);
    const low = Math.min(s.high, s.low);
    return { high: r3(high), low: r3(low), basis: (s.basis ?? []).filter(nonEmpty).slice(0, 4) };
  };
  const mainFallback = { high: Math.max(ctx.prevHigh, ctx.todayHigh), low: Math.min(ctx.prevLow, ctx.todayLow), basis: ["前日・本日高安（自動算出）"] };
  const main = fixRange(ai.ranges?.main, 250, mainFallback, "メイン想定レンジ");
  const breakout = fixRange(
    ai.ranges?.breakout,
    400,
    { high: r3(main.high + 0.5), low: r3(main.low - 0.5), basis: ["メイン想定±50pips（自動算出）"] },
    "ブレイク時想定レンジ",
  );

  /* ---- timeframes（足りない足は計算値で補う） ---- */
  const tfs: TimeframeTrend[] = ctx.structures.map((st) => {
    const a = ai.environment?.timeframes?.find((x) => x.tf === st.tf);
    return {
      tf: st.tf,
      direction: a?.direction ?? st.direction,
      structure: { highs: a?.highs ?? st.highs, lows: a?.lows ?? st.lows },
      wave: a?.wave ?? "correction",
      note: a?.note || "（自動判定）",
    };
  });

  /* ---- levels ---- */
  const kinds: LevelKind[] = ["R2", "R1", "S1", "S2"];
  const levels: Level[] = [];
  for (const k of kinds) {
    const l = ai.levels?.find((x) => x.kind === k);
    if (!l || !near(l.price, 200)) {
      warnings.push(`水平線 ${k} の価格が不正なため除外しました。`);
      continue;
    }
    if ((k.startsWith("R") && l.price < rate) || (k.startsWith("S") && l.price > rate)) {
      warnings.push(`水平線 ${k}（${l.price.toFixed(2)}）が現在値の${k.startsWith("R") ? "下" : "上"}にあります（ブレイク済みの可能性）。`);
    }
    levels.push({ kind: k, price: r3(l.price), basis: l.basis, onBounce: l.onBounce, onBreak: l.onBreak });
  }

  /* ---- invalidations ---- */
  const invalidations: Invalidation[] = (ai.invalidations ?? [])
    .filter((x) => (x.side === "long" || x.side === "short") && near(x.price, 200))
    .slice(0, 2)
    .map((x) => ({ side: x.side, price: r3(x.price), note: x.note }));
  if (!invalidations.some((x) => x.side === "long")) {
    const sl = ctx.structures.find((s) => s.tf === "5M")?.swingLows.at(-1)?.price ?? ctx.todayLow;
    invalidations.push({ side: "long", price: r3(sl - 0.02), note: "5分足の直近押し安値割れ（自動算出）" });
  }
  if (!invalidations.some((x) => x.side === "short")) {
    const sh = ctx.structures.find((s) => s.tf === "5M")?.swingHighs.at(-1)?.price ?? ctx.todayHigh;
    invalidations.push({ side: "short", price: r3(sh + 0.02), note: "5分足の直近戻り高値超え（自動算出）" });
  }

  /* ---- events ---- */
  const searchUrls = new Set(opts.search.map((x) => x.url));
  const events: EconomicEvent[] = (ai.events ?? [])
    .filter((e) => nonEmpty(e.title))
    .map((e, i) => {
      const t = normalizeTime(e.time);
      return {
        id: `ev-${i + 1}`,
        time: t ?? UNCONFIRMED,
        country: e.country ?? "OTHER",
        title: e.title,
        impact: e.impact ?? "medium",
        kind: e.kind ?? "indicator",
        forecast: nonEmpty(e.forecast) ? e.forecast : undefined,
        previous: nonEmpty(e.previous) ? e.previous : undefined,
        note: nonEmpty(e.note) ? e.note : undefined,
        // 検索結果に存在しないURLは捏造の可能性があるため採用しない
        sourceUrl: nonEmpty(e.sourceUrl) && searchUrls.has(e.sourceUrl) ? e.sourceUrl : undefined,
      };
    })
    .sort((a, b) => (a.time === UNCONFIRMED ? 1 : b.time === UNCONFIRMED ? -1 : a.time.localeCompare(b.time)));
  const unconfirmed = events.filter((e) => e.time === UNCONFIRMED).length;
  if (unconfirmed) warnings.push(`発表時刻が「要確認」の指標が${unconfirmed}件あります。証券会社の経済指標カレンダーで確認してください。`);

  /* ---- cautions ---- */
  const cautions: CautionRule[] = (ai.cautions ?? [])
    .filter((c) => nonEmpty(c.title))
    .map((c, i) => {
      const from = normalizeTime(c.from);
      const to = normalizeTime(c.to);
      const valid = from && to && from < to;
      return {
        id: `c-${i + 1}`,
        severity: c.severity === "danger" ? "danger" : "caution",
        title: c.title,
        detail: c.detail,
        ...(valid ? { from, to } : {}),
      };
    });
  // 重要指標の前後15分は必ず danger を入れる
  for (const ev of events) {
    if (ev.impact !== "high" || ev.time === UNCONFIRMED) continue;
    const from = shiftTime(ev.time, -15);
    const to = shiftTime(ev.time, 15);
    const covered = cautions.some((c) => c.severity === "danger" && c.from && c.to && c.from <= from && c.to >= to);
    if (!covered) {
      cautions.push({
        id: `auto-${ev.id}`,
        severity: "danger",
        title: `${ev.title} 前後15分は触らない`,
        detail: "発表前後はスプレッド拡大・急変動が起きやすい。発表後の1本目の足が確定するまで待つ。",
        from,
        to,
      });
    }
  }

  /* ---- sessions ---- */
  const sessions: SessionBlock[] = ctx.sessions.map((base) => {
    const a = ai.sessions?.find((x) => x.id === base.id);
    return {
      ...base,
      tendency: nonEmpty(a?.tendency) ? a.tendency : base.tendency,
      focus: nonEmpty(a?.focus) ? a.focus : base.focus,
      todayNote: nonEmpty(a?.todayNote) ? a.todayNote : undefined,
    };
  });

  /* ---- 出典（AIが参照したURLを優先、なければ検索上位） ---- */
  const used = new Set(events.map((e) => e.sourceUrl).filter(Boolean));
  const sources = [
    ...opts.search.filter((s) => used.has(s.url)),
    ...opts.search.filter((s) => !used.has(s.url)),
  ]
    .slice(0, 8)
    .map((s) => ({ title: s.title || s.url, url: s.url }));

  (ai.dataQuality ?? []).filter(nonEmpty).forEach((q) => warnings.push(q));

  return {
    meta: {
      pair: "USD/JPY",
      generatedAt: new Date().toISOString(),
      tradeDate: ctx.tradeDate,
      source: "ai",
      model: opts.model,
      fxProvider: opts.fxProvider,
      warnings: [...new Set(warnings)],
      sources,
    },
    quote: {
      rate,
      change: ctx.prevClose != null ? r3(rate - ctx.prevClose) : 0,
      prevHigh: ctx.prevHigh,
      prevLow: ctx.prevLow,
      todayHigh: ctx.todayHigh,
      todayLow: ctx.todayLow,
      updatedAt: ctx.nowIso,
    },
    volatility: {
      state: ai.volatility?.state ?? ctx.volState,
      atrPips: ctx.atr5mPips,
      comment: ai.volatility?.comment || `5分足ATR ${ctx.atr5mPips}pips（過去比${ctx.atrRatio}倍）`,
    },
    bias: { buy, sell, range: 100 - buy - sell, rationale: (b.rationale ?? []).filter(nonEmpty).slice(0, 2) },
    ranges: { main, breakout },
    environment: {
      timeframes: tfs,
      verdict: ai.environment?.verdict,
      verdictNote: ai.environment?.verdictNote || "",
      waveSummary: ai.environment?.waveSummary || "",
    },
    levels,
    invalidations,
    cautions,
    sessions,
    events,
  };
}
