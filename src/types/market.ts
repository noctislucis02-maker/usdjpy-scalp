/**
 * 相場データの型定義
 * ------------------------------------------------------------
 * ステップ2で接続するバックエンドAPI（最新レート・ニュース検索・AI分析生成）は、
 * `MarketSnapshot` をそのままJSONで返せば画面全体が更新される設計。
 * 価格はすべて「円」単位の数値（例: 155.432）。pips は 0.01円 = 1pips で換算する。
 * 時刻は JST の "HH:mm"。日付をまたぐ時刻は "24:00" "25:00" のように 24 以上で表す。
 */

/** データの出どころ。UIで「サンプル」「AI分析」などのラベル表示に使う */
export type DataSource = "sample" | "api" | "ai";

export type Direction = "up" | "down" | "range";
export type Timeframe = "1H" | "15M" | "5M" | "1M";
export type VolatilityState = "expanding" | "squeezing" | "normal";
export type Impact = "high" | "medium" | "low";
export type Verdict = "aim" | "wait" | "skip"; // 狙い目 / 引きつけ待ち / 見送り

export interface SnapshotMeta {
  pair: "USD/JPY";
  /** ISO 8601。AI分析を生成した時刻 */
  generatedAt: string;
  /** 分析の対象日（JST, YYYY-MM-DD） */
  tradeDate: string;
  source: DataSource;
  /** AIモデル名など。任意 */
  model?: string;
  /** 分析したサーバーのアプリ版（デプロイ確認用） */
  appVersion?: string;
  /** 為替データの取得元（twelvedata / yahoo など） */
  fxProvider?: string;
  /** データ品質の注意（要確認事項・取得失敗など） */
  warnings?: string[];
  /** AIが参照したニュース・指標の出典 */
  sources?: { title: string; url: string }[];
}

/* ---------- 1. ヘッダー／レート ---------- */

export interface Quote {
  rate: number;
  /** 前日終値比（円） */
  change: number;
  prevHigh: number;
  prevLow: number;
  /** 本日ここまでの高安（任意） */
  todayHigh?: number;
  todayLow?: number;
  /** 想定スプレッド（pips） */
  spreadPips?: number;
  /** レート取得時刻 ISO */
  updatedAt: string;
}

export interface Volatility {
  state: VolatilityState;
  /** 直近ATR（5分足・pips）など、ボラの目安 */
  atrPips: number;
  comment: string;
}

/** 方向感バイアス（合計100になる想定。UI側で正規化もする） */
export interface Bias {
  buy: number;
  sell: number;
  range: number;
  /** 1〜2行の根拠（ダウ理論・材料） */
  rationale: string[];
}

export interface RangeScenario {
  high: number;
  low: number;
  /** 根拠（オプション・直近高安・キリ番など） */
  basis: string[];
}

export interface ExpectedRange {
  main: RangeScenario;
  breakout: RangeScenario;
}

/* ---------- 環境認識（ダウ理論・MTF） ---------- */

export interface SwingStructure {
  /** 高値の推移 */
  highs: "higher" | "lower" | "equal";
  /** 安値の推移 */
  lows: "higher" | "lower" | "equal";
}

export interface TimeframeTrend {
  tf: Timeframe;
  direction: Direction;
  structure: SwingStructure;
  /** 推進波か調整波か */
  wave: "impulse" | "correction";
  note: string;
}

export interface Environment {
  timeframes: TimeframeTrend[];
  /** 全体の一言判定（APIで指定。未指定時はUIが算出値を使う） */
  verdict?: Verdict;
  verdictNote: string;
  /** 推進波・調整波の整理コメント */
  waveSummary: string;
}

/* ---------- 3. 水平線・根拠崩れ ---------- */

export type LevelKind = "R2" | "R1" | "S1" | "S2";

export interface Level {
  kind: LevelKind;
  price: number;
  /** 直近高値・ロールリバーサル等、なぜ機能しているか */
  basis: string;
  onBounce: string;
  onBreak: string;
}

export interface Invalidation {
  side: "long" | "short";
  price: number;
  /** ここを抜けたら目線リセット・損切り */
  note: string;
}

export interface CautionRule {
  id: string;
  severity: "danger" | "caution";
  title: string;
  detail: string;
  /** 該当する時間帯がある場合 "HH:mm" */
  from?: string;
  to?: string;
}

/* ---------- 2. タイムスケジュール ---------- */

export interface SessionBlock {
  id: string;
  name: string;
  /** "HH:mm"。24時以降は "24:00" "25:30" のように表す */
  start: string;
  end: string;
  /** 値動きの癖 */
  tendency: string;
  /** 意識すべきポイント（補足） */
  focus: string;
  /** 当日向けにAIが追記するコメント（任意） */
  todayNote?: string;
}

/** 時刻が確定できない指標・数値に使う表記 */
export const UNCONFIRMED = "要確認";

export interface EconomicEvent {
  id: string;
  /** "HH:mm"（24以上可）。発表時刻が確認できない場合は "要確認" */
  time: string;
  country: "US" | "JP" | "EU" | "GB" | "CN" | "OTHER";
  title: string;
  impact: Impact;
  kind: "indicator" | "speech" | "other";
  forecast?: string;
  previous?: string;
  actual?: string;
  note?: string;
  /** 情報源URL */
  sourceUrl?: string;
}

/* ---------- まとめ ---------- */

export interface MarketSnapshot {
  meta: SnapshotMeta;
  quote: Quote;
  volatility: Volatility;
  bias: Bias;
  ranges: ExpectedRange;
  environment: Environment;
  levels: Level[];
  invalidations: Invalidation[];
  cautions: CautionRule[];
  sessions: SessionBlock[];
  events: EconomicEvent[];
}

/** ステップ2のAPIに渡すリクエスト（予定） */
export interface MarketRefreshRequest {
  pair: "USD/JPY";
  /** クライアントの現在時刻（ISO）。時間帯コメントの生成に使う */
  clientTime: string;
  /** 前回スナップショットの生成時刻（差分生成用・任意） */
  since?: string;
}

export type AnalyzeErrorCode =
  | "MISSING_API_KEY"
  | "UNAUTHORIZED"
  | "FX_RATE_LIMIT"
  | "FX_ERROR"
  | "AI_RATE_LIMIT"
  | "AI_AUTH"
  | "AI_OUTPUT_INVALID"
  | "AI_ERROR"
  | "TIMEOUT"
  | "INTERNAL";

export interface MarketRefreshResponse {
  ok: boolean;
  snapshot?: MarketSnapshot;
  error?: string;
  errorCode?: AnalyzeErrorCode;
  /** 再試行までの目安（秒） */
  retryAfterSec?: number;
  /** 応答したサーバーのアプリ版 */
  appVersion?: string;
}

/** /api/analyze の進捗ストリーム（NDJSON）の1行 */
export type AnalyzeStage = "fx" | "search" | "ai" | "validate";

export type AnalyzeStreamLine =
  | { type: "stage"; stage: AnalyzeStage; message: string }
  | ({ type: "result" } & MarketRefreshResponse);
