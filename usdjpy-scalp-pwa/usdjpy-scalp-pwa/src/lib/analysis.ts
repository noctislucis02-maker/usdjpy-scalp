import type {
  CautionRule,
  Direction,
  Level,
  MarketSnapshot,
  TimeframeTrend,
  Verdict,
} from "@/types/market";
import { toPips } from "./format";
import { isWithin } from "./time";

/**
 * 「引きつけて撃つ（一本釣り）」のエントリー環境評価。
 * - 上位足（1H・15M）の方向一致 … 最大40点
 * - 目線方向の水平線までの距離   … 最大40点（近いほど高い＝引きつけ済み）
 * - 短期足（5M）が逆行していないか … 最大20点
 * 「触らない」条件（danger）の時間帯なら強制的に見送り。
 */

export interface EntryEvaluation {
  score: number;
  verdict: Verdict;
  /** 狙う方向（上位足基準）。上位足がバラバラなら range */
  bias: Direction;
  higherAligned: boolean;
  nearestLevel: Level | null;
  /** 現在値から狙いの水平線までの距離（pips, 絶対値） */
  distancePips: number | null;
  reasons: string[];
  blockedBy: CautionRule | null;
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  aim: "狙い目",
  wait: "引きつけ待ち",
  skip: "見送り",
};

export const DIRECTION_LABEL: Record<Direction, string> = {
  up: "上昇",
  down: "下降",
  range: "レンジ",
};

function tf(list: TimeframeTrend[], key: TimeframeTrend["tf"]) {
  return list.find((t) => t.tf === key);
}

export function activeCautions(s: MarketSnapshot, tradingMin: number): CautionRule[] {
  return s.cautions.filter((c) => c.from && c.to && isWithin(tradingMin, c.from, c.to));
}

export function evaluateEntry(s: MarketSnapshot, tradingMin: number): EntryEvaluation {
  const reasons: string[] = [];
  const h1 = tf(s.environment.timeframes, "1H");
  const m15 = tf(s.environment.timeframes, "15M");
  const m5 = tf(s.environment.timeframes, "5M");
  const rate = s.quote.rate;

  // 1) 上位足の方向一致
  let bias: Direction = "range";
  let score = 0;
  const higherAligned = !!h1 && !!m15 && h1.direction === m15.direction && h1.direction !== "range";
  if (higherAligned && h1) {
    bias = h1.direction;
    score += 40;
    reasons.push(`上位足（1H・15M）が${DIRECTION_LABEL[bias]}で一致`);
  } else if (h1 && h1.direction !== "range") {
    bias = h1.direction;
    score += 20;
    reasons.push(`1Hは${DIRECTION_LABEL[h1.direction]}だが15Mと不一致`);
  } else {
    reasons.push("上位足の方向が定まらない（レンジ）");
  }

  // 2) 目線方向の水平線までの距離
  let nearestLevel: Level | null = null;
  let distancePips: number | null = null;
  if (bias !== "range") {
    const candidates =
      bias === "up"
        ? s.levels.filter((l) => l.kind.startsWith("S") && l.price <= rate)
        : s.levels.filter((l) => l.kind.startsWith("R") && l.price >= rate);
    candidates.sort((a, b) => Math.abs(a.price - rate) - Math.abs(b.price - rate));
    nearestLevel = candidates[0] ?? null;
    if (nearestLevel) {
      distancePips = Math.abs(toPips(rate - nearestLevel.price));
      const pts = distancePips <= 3 ? 40 : distancePips <= 8 ? 25 : distancePips <= 15 ? 10 : 0;
      score += pts;
      reasons.push(
        pts >= 25
          ? `${nearestLevel.kind}（${nearestLevel.price.toFixed(2)}）まで${distancePips}pips：引きつけ十分`
          : `${nearestLevel.kind}（${nearestLevel.price.toFixed(2)}）まで${distancePips}pips：まだ中途半端な位置`,
      );
    } else {
      reasons.push("目線方向に引きつける水平線が見当たらない");
    }
  }

  // 3) 短期足が逆行していないか
  if (m5) {
    if (m5.direction === bias) {
      score += 20;
      reasons.push("5Mも同方向");
    } else if (m5.direction === "range") {
      score += 10;
      reasons.push("5Mは収束中（ブレイク待ち）");
    } else {
      reasons.push("5Mが逆行中（押し目・戻りの途中）");
    }
  }

  // 4) 触らない条件
  const blockedBy = activeCautions(s, tradingMin).find((c) => c.severity === "danger") ?? null;

  let verdict: Verdict = score >= 70 ? "aim" : score >= 40 ? "wait" : "skip";
  if (blockedBy) {
    verdict = "skip";
    reasons.unshift(`警戒時間帯：${blockedBy.title}`);
  }

  return { score: Math.min(100, score), verdict, bias, higherAligned, nearestLevel, distancePips, reasons, blockedBy };
}

/** バイアスを合計100に正規化 */
export function normalizeBias(b: { buy: number; sell: number; range: number }) {
  const total = b.buy + b.sell + b.range || 1;
  const buy = Math.round((b.buy / total) * 100);
  const sell = Math.round((b.sell / total) * 100);
  return { buy, sell, range: 100 - buy - sell };
}
