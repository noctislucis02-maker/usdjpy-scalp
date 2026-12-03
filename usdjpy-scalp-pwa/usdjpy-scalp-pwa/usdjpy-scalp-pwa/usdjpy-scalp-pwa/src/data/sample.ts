import type { MarketSnapshot, SessionBlock } from "@/types/market";

/**
 * 時間帯ごとの「値動きの癖」と「意識すべきポイント」。
 * 毎日ほぼ共通なので固定値として持ち、APIは todayNote だけ上書きすればよい。
 * ロンドンフィックスは冬時間 25:00（JST 1:00）／夏時間 24:00。
 */
export const BASE_SESSIONS: SessionBlock[] = [
  {
    id: "tokyo-am",
    name: "東京時間・仲値前",
    start: "08:00",
    end: "09:55",
    tendency:
      "輸入企業などの実需のドル買いが入りやすく、仲値（9:55）に向けてジリ高になりやすい。5・10日（ゴトー日）は特に顕著。",
    focus:
      "9:55通過後は買いが一巡して反落・反転しやすい。仲値直前の高値掴みに注意し、通過後の戻り売り／押し目の形を待つ。",
  },
  {
    id: "tokyo-pm",
    name: "東京時間・午後",
    start: "10:00",
    end: "15:30",
    tendency:
      "流動性が落ちてレンジ化しやすい。値幅は小さく、ヒゲで高安を試しては戻る動きが中心。",
    focus:
      "水平線での逆張りが機能しやすい一方、ブレイク狙いはダマシになりがち。無理に追わず、東京レンジの高安を記録して欧州待ち。",
  },
  {
    id: "eu-open",
    name: "欧州時間・初動",
    start: "16:00",
    end: "18:30",
    tendency:
      "欧州勢の参入で出来高が急増。東京時間のレンジを上下どちらかにブレイクするかが焦点になる。",
    focus:
      "初動の一方向はダマシも多い。東京高安ブレイク後のリターンムーブ（ロールリバーサル）を確認してから方向感を判断する。",
  },
  {
    id: "ny",
    name: "NY時間・指標＆本番",
    start: "21:00",
    end: "24:00",
    tendency:
      "米経済指標（21:30／22:30／24:00など）と要人発言で急変動。1日で最も値幅が出やすい本番の時間帯。",
    focus:
      "指標前後はスプレッド拡大・滑りに注意。発表直前の新規エントリーは見送り、結果が出て形ができてから入る。",
  },
  {
    id: "london-fix",
    name: "ロンドンフィックス",
    start: "25:00",
    end: "25:30",
    tendency:
      "機関投資家の実需フロー（月末・期末は特に大きい）で、突発的に一方向へ動くことがある。",
    focus:
      "フィックス通過後は流れが反転・失速しやすい。保有ポジションは利確優先、新規は控えめに。（夏時間は24:00）",
  },
];

export const SAMPLE_SNAPSHOT: MarketSnapshot = {
  meta: {
    pair: "USD/JPY",
    generatedAt: "2026-12-04T07:30:00+09:00",
    tradeDate: "2026-12-04",
    source: "sample",
  },
  quote: {
    rate: 155.42,
    change: 0.28,
    prevHigh: 155.78,
    prevLow: 154.61,
    todayHigh: 155.51,
    todayLow: 155.08,
    spreadPips: 0.2,
    updatedAt: "2026-12-04T07:30:00+09:00",
  },
  volatility: {
    state: "squeezing",
    atrPips: 6.8,
    comment: "米雇用統計待ちで値幅が縮小。三角持ち合いの終盤。",
  },
  bias: {
    buy: 45,
    sell: 25,
    range: 30,
    rationale: [
      "1時間足は安値切り上げ継続（154.61→155.08）で上目線。ただし前日高値155.78手前で失速中。",
      "22:30の米雇用統計まではレンジ想定、結果次第で155.80のブレイク／154.60割れを判断。",
    ],
  },
  ranges: {
    main: {
      high: 155.8,
      low: 154.95,
      basis: ["前日高値 155.78", "東京早朝の押し安値 155.08 付近", "155.00 キリ番＋OP"],
    },
    breakout: {
      high: 156.5,
      low: 154.3,
      basis: ["156.50 大口OP（観測）", "週安値 154.30", "雇用統計の平均変動幅 ±70pips"],
    },
  },
  environment: {
    timeframes: [
      {
        tf: "1H",
        direction: "up",
        structure: { highs: "higher", lows: "higher" },
        wave: "correction",
        note: "上昇トレンド中の調整局面。155.78が直近高値。",
      },
      {
        tf: "15M",
        direction: "up",
        structure: { highs: "equal", lows: "higher" },
        wave: "correction",
        note: "高値横ばい・安値切り上げのアセンディング。",
      },
      {
        tf: "5M",
        direction: "range",
        structure: { highs: "lower", lows: "higher" },
        wave: "correction",
        note: "155.08〜155.51で収束。どちらかのブレイク待ち。",
      },
      {
        tf: "1M",
        direction: "down",
        structure: { highs: "lower", lows: "lower" },
        wave: "impulse",
        note: "短期は押し目形成中の下落波。",
      },
    ],
    verdictNote: "上位足は上。S1（155.20）まで引きつけて反発確認なら買い。中途半端な位置は見送り。",
    waveSummary:
      "1H・15Mは上昇の推進波を終えて調整中。5Mの収束が上に抜ければ次の推進波の起点、155.08割れなら調整が深くなる。",
  },
  levels: [
    {
      kind: "R2",
      price: 155.78,
      basis: "前日高値・今週高値",
      onBounce: "2回目のトライで止まればダブルトップ警戒→155.40まで押す想定",
      onBreak: "実体で抜ければ156.00キリ番→156.50OPまで走りやすい",
    },
    {
      kind: "R1",
      price: 155.51,
      basis: "本日高値（東京時間）",
      onBounce: "上ヒゲで止まるとレンジ継続。155.20まで戻す",
      onBreak: "抜けて押し目が155.50で止まればロールリバーサルで買い",
    },
    {
      kind: "S1",
      price: 155.2,
      basis: "15分足の押し安値／旧レジスタンス（ロールリバーサル）",
      onBounce: "上位足と一致する本命の買い場。5分足で下ヒゲ確認後に買い",
      onBreak: "155.08の目線リセットラインを試しにいく",
    },
    {
      kind: "S2",
      price: 155.0,
      basis: "キリ番＋OP設定。1時間足の押し安値帯",
      onBounce: "大きく反発しやすいが指標前は値幅が出にくい",
      onBreak: "1時間足の上昇構造が崩れ154.60（前日安値）まで下落想定",
    },
  ],
  invalidations: [
    {
      side: "long",
      price: 155.06,
      note: "本日安値155.08割れで5分足の安値切り上げが崩れる→買い目線リセット・損切り",
    },
    {
      side: "short",
      price: 155.81,
      note: "前日高値155.78を実体で上抜け→売り目線は撤退",
    },
  ],
  cautions: [
    {
      id: "nfp",
      severity: "danger",
      title: "米雇用統計 22:30 前後15分は触らない",
      detail: "スプレッド拡大と上下の振り回しが起きやすい。発表後1本目の足が確定するまで待つ。",
      from: "22:15",
      to: "22:45",
    },
    {
      id: "nakane",
      severity: "caution",
      title: "仲値直前（9:50〜9:55）の新規買い",
      detail: "実需の買いが一巡した瞬間に反落しやすい。飛び乗りになりやすい時間帯。",
      from: "09:50",
      to: "10:00",
    },
    {
      id: "squeeze",
      severity: "caution",
      title: "煮詰まり中のブレイク初動",
      detail: "5分足の収束が続く間の初動ブレイクはダマシ率が高い。リターンムーブを待つ。",
    },
    {
      id: "friday",
      severity: "caution",
      title: "金曜NY後半の薄商い",
      detail: "週末前のポジション調整で突発的に動きやすい。25時以降は新規を控える。",
      from: "25:00",
      to: "29:00",
    },
  ],
  sessions: BASE_SESSIONS.map((s) =>
    s.id === "ny"
      ? { ...s, todayNote: "本日は米雇用統計。発表前はレンジ、結果次第で一方向に50〜100pips動く可能性。" }
      : s.id === "tokyo-am"
        ? { ...s, todayNote: "本日は4日でゴトー日ではないが、週末前の実需が入りやすい。" }
        : s,
  ),
  events: [
    { id: "e1", time: "08:50", country: "JP", title: "日本 10月 家計支出", impact: "medium", kind: "indicator", forecast: "-1.0%", previous: "-1.1%" },
    { id: "e2", time: "10:30", country: "JP", title: "植田日銀総裁 講演", impact: "high", kind: "speech", note: "利上げ時期への言及に注意" },
    { id: "e3", time: "22:30", country: "US", title: "米 11月 雇用統計（非農業部門雇用者数）", impact: "high", kind: "indicator", forecast: "+18.5万", previous: "+15.0万" },
    { id: "e4", time: "22:30", country: "US", title: "米 11月 失業率", impact: "high", kind: "indicator", forecast: "4.2%", previous: "4.2%" },
    { id: "e5", time: "24:00", country: "US", title: "米 12月 ミシガン大消費者信頼感（速報）", impact: "medium", kind: "indicator", forecast: "72.0", previous: "71.8" },
    { id: "e6", time: "26:00", country: "US", title: "FRB理事 講演", impact: "medium", kind: "speech" },
  ],
};
