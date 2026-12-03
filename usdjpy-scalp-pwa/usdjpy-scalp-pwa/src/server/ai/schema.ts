/**
 * Gemini の構造化出力（responseMimeType=application/json + responseJsonSchema）に渡すスキーマと、その出力型。
 * 全オブジェクト additionalProperties:false・全項目 required にしてある（他のLLMの構造化出力にもそのまま使える形）。
 * 任意項目は「空文字 ""」で表し、価格の範囲チェックはサーバー側（sanitize.ts）で行う。
 */

export interface AiAnalysis {
  volatility: { state: "expanding" | "squeezing" | "normal"; comment: string };
  bias: { buy: number; sell: number; range: number; rationale: string[] };
  ranges: {
    main: { high: number; low: number; basis: string[] };
    breakout: { high: number; low: number; basis: string[] };
  };
  environment: {
    timeframes: {
      tf: "1H" | "15M" | "5M" | "1M";
      direction: "up" | "down" | "range";
      highs: "higher" | "lower" | "equal";
      lows: "higher" | "lower" | "equal";
      wave: "impulse" | "correction";
      note: string;
    }[];
    verdict: "aim" | "wait" | "skip";
    verdictNote: string;
    waveSummary: string;
  };
  levels: { kind: "R2" | "R1" | "S1" | "S2"; price: number; basis: string; onBounce: string; onBreak: string }[];
  invalidations: { side: "long" | "short"; price: number; note: string }[];
  cautions: { severity: "danger" | "caution"; title: string; detail: string; from: string; to: string }[];
  events: {
    time: string;
    country: "US" | "JP" | "EU" | "GB" | "CN" | "OTHER";
    title: string;
    impact: "high" | "medium" | "low";
    kind: "indicator" | "speech" | "other";
    forecast: string;
    previous: string;
    note: string;
    sourceUrl: string;
  }[];
  sessions: { id: "tokyo-am" | "tokyo-pm" | "eu-open" | "ny" | "london-fix"; tendency: string; focus: string; todayNote: string }[];
  dataQuality: string[];
}

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });
const strArr = (description: string) => ({ type: "array", items: { type: "string" }, description });
const en = (values: string[], description = "") => ({ type: "string", enum: values, description });

function obj(properties: Record<string, unknown>, description = "") {
  return { type: "object", description, properties, required: Object.keys(properties), additionalProperties: false };
}

const scenario = (d: string) =>
  obj({ high: num("上限価格"), low: num("下限価格"), basis: strArr("根拠（直近高安・キリ番・検索で確認できたオプション等）") }, d);

export const ANALYSIS_SCHEMA = obj({
  volatility: obj({
    state: en(["expanding", "squeezing", "normal"], "計算済みのvolStateを基本とする"),
    comment: str("ボラ状態の一言コメント"),
  }),
  bias: obj({
    buy: num("買い%"),
    sell: num("売り%"),
    range: num("レンジ%（3つの合計100）"),
    rationale: strArr("ダウ理論・材料に基づく根拠を1〜2行"),
  }),
  ranges: obj({ main: scenario("メイン想定レンジ"), breakout: scenario("ブレイク時の最大想定レンジ") }),
  environment: obj({
    timeframes: {
      type: "array",
      description: "1H・15M・5M・1M の4件",
      items: obj({
        tf: en(["1H", "15M", "5M", "1M"]),
        direction: en(["up", "down", "range"]),
        highs: en(["higher", "lower", "equal"], "高値の切り上げ/切り下げ/横ばい"),
        lows: en(["higher", "lower", "equal"], "安値の切り上げ/切り下げ/横ばい"),
        wave: en(["impulse", "correction"], "推進波 or 調整波"),
        note: str("その足の状況を1文で"),
      }),
    },
    verdict: en(["aim", "wait", "skip"], "aim=狙い目 / wait=引きつけ待ち / skip=見送り"),
    verdictNote: str("判定の理由と、どこまで引きつけて何を確認したら入るか"),
    waveSummary: str("推進波・調整波の整理"),
  }),
  levels: {
    type: "array",
    description: "R2・R1・S1・S2 の4件",
    items: obj({
      kind: en(["R2", "R1", "S1", "S2"]),
      price: num("価格"),
      basis: str("なぜ機能する水平線か（直近高安・ロールリバーサル等）"),
      onBounce: str("反発時の想定値動き"),
      onBreak: str("ブレイク時の想定値動き"),
    }),
  },
  invalidations: {
    type: "array",
    description: "買い(long)・売り(short)それぞれの根拠崩れライン",
    items: obj({ side: en(["long", "short"]), price: num("価格"), note: str("ここを抜けたら目線リセット・損切りの理由") }),
  },
  cautions: {
    type: "array",
    description: "触らない方がよい条件",
    items: obj({
      severity: en(["danger", "caution"], "danger=触らない / caution=注意"),
      title: str("短い見出し"),
      detail: str("理由"),
      from: str("該当開始 HH:mm（JST, 24時以降は24:00〜29:59）。時間帯でなければ空文字"),
      to: str("該当終了 HH:mm。時間帯でなければ空文字"),
    }),
  },
  events: {
    type: "array",
    description: "本日（JST取引日）のUSD/JPY関連の経済指標・要人発言",
    items: obj({
      time: str("HH:mm（JST, 0:00〜5:59は24:00〜29:59で表記）。検索結果で確認できない場合は「要確認」"),
      country: en(["US", "JP", "EU", "GB", "CN", "OTHER"]),
      title: str("指標名・発言者"),
      impact: en(["high", "medium", "low"]),
      kind: en(["indicator", "speech", "other"]),
      forecast: str("予想値。不明なら「要確認」、該当なしは空文字"),
      previous: str("前回値。不明なら「要確認」、該当なしは空文字"),
      note: str("補足。空文字可"),
      sourceUrl: str("根拠にした検索結果のURL。なければ空文字"),
    }),
  },
  sessions: {
    type: "array",
    description: "5つの時間帯すべて",
    items: obj({
      id: en(["tokyo-am", "tokyo-pm", "eu-open", "ny", "london-fix"]),
      tendency: str("値動きの癖"),
      focus: str("意識すべきポイント（補足）"),
      todayNote: str("本日固有の補足（指標・水平線との関係）。なければ空文字"),
    }),
  },
  dataQuality: strArr("要確認事項・データの不確実性。なければ空配列"),
});
