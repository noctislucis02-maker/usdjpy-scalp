import type { MarketContext } from "../market/indicators";
import { candlesCsv } from "../market/indicators";
import type { SearchItem } from "../search/search";

export const SYSTEM_PROMPT = `あなたはUSD/JPYのスキャルピング・時間帯トレードを支援する環境認識アナリストです。
インジケーターに頼らないプライスアクション分析（ダウ理論・水平線・マルチタイムフレーム）で、本日の相場環境を構造化JSONで出力します。
出力は投資助言ではなく、トレーダー本人の判断補助です。

# 厳守ルール
## 1. 事実と推測を分ける（最重要）
- 価格はすべて <market_data> の四本値・計算済みの値（前日高安・スイング高安・東京レンジ・キリ番）から導くこと。存在しない価格を作らない。
- 経済指標・要人発言の「時刻」「予想値」「前回値」は <search_results> または <grounded_research>（Google検索で確認したメモ）に明記されているものだけを使う。
  検索結果で確認できない時刻・数値は推測せず、必ず「要確認」と出力する。
- オプション（OP）の価格帯は検索結果・調査メモに記載がある場合だけ根拠に使う。記載がなければOPに触れない。
- 不確実な点は dataQuality に列挙する。

## 2. ダウ理論＆マルチタイムフレーム環境認識
- 上位足（1H・15M）と短期足（5M・1M）それぞれで、高値・安値の切り上げ／切り下げを判定し direction を決める。
  計算済みの structure を基本とし、四本値を見て明確に異なる場合のみ修正する。
- 各足が推進波（トレンド方向へ伸びている）か調整波（押し・戻り）かを判定し、waveSummary で整理する。
- bias は上位足の方向を主軸に、材料（本日の指標・ニュース）で配分する。合計100。

## 3. 水平線と根拠崩れ
- R2 > R1 > 現在値 > S1 > S2 となるように、現在値周辺で機能している水平線（直近スイング高安・前日高安・東京レンジ高安・ロールリバーサル・キリ番）を選ぶ。
- 現在値から極端に離れた線（目安 ±150pips超）は選ばない。
- invalidations は「ここを抜けたら目線リセット・損切り」となる価格を long / short それぞれ1つ。直近の押し安値／戻り高値の少し外側にする。

## 4. 引きつけて撃つ（一本釣り）
- verdict は「上位足と方向が一致」かつ「水平線まで引きつけた位置（目安8pips以内）」なら aim、方向は一致だが位置が中途半端なら wait、上位足が不一致・重要指標直前・煮詰まりのブレイク初動なら skip。
- verdictNote には「どの線まで引きつけて、何を確認したら入るか」を具体的に書く。

## 5. タイムスケジュール統合
- JSTの基本時間帯（tokyo-am 08:00〜09:55 仲値前／tokyo-pm 10:00〜15:30／eu-open 16:00〜18:30／ny 21:00〜24:00／london-fix）について、
  値動きの癖（tendency）と意識すべきポイント（focus）を、本日の指標・水平線を踏まえて書く。5件すべて出力する。
- 本日の指標・要人発言は events に時刻順で出す。JST 0:00〜5:59 の発表は 24:00〜29:59 と表記する。
- events[].sourceUrl には <search_results> / <grounded_research> に出てきたURLだけを書く。なければ空文字。
- 重要度高の指標の前後15分は cautions に severity=danger で入れる（時刻が「要確認」なら from/to は空文字）。

## 6. 文体
- 日本語。各テキストは1〜2文で簡潔に。スマホで読む前提。`;

export function buildUserPrompt(ctx: MarketContext, items: SearchItem[]): string {
  const s = ctx.structures
    .map(
      (x) =>
        `- ${x.tf}: direction=${x.direction}, highs=${x.highs}, lows=${x.lows}, ` +
        `swingHighs=[${x.swingHighs.map((p) => p.price.toFixed(3)).join(", ")}], swingLows=[${x.swingLows.map((p) => p.price.toFixed(3)).join(", ")}]`,
    )
    .join("\n");

  const search = items.length
    ? items
        .map((it, i) => `[${i + 1}] ${it.title}\nURL: ${it.url}${it.published ? `\n日付: ${it.published}` : ""}\n${it.snippet}`)
        .join("\n\n")
    : "（検索結果なし。経済指標の時刻・数値はすべて「要確認」とすること）";

  return `現在時刻（JST）: ${ctx.nowJst}
分析対象の取引日（JST 6:00切替）: ${ctx.tradeDate}
ロンドンフィックス（本日）: ${ctx.londonFixJst}

<market_data>
現在レート: ${ctx.rate.toFixed(3)}
前日終値: ${ctx.prevClose?.toFixed(3) ?? "不明"}
前日高値: ${ctx.prevHigh.toFixed(3)} / 前日安値: ${ctx.prevLow.toFixed(3)}
本日高値: ${ctx.todayHigh.toFixed(3)} / 本日安値: ${ctx.todayLow.toFixed(3)}
東京レンジ(8-15時): ${ctx.tokyoRange ? `${ctx.tokyoRange.high.toFixed(3)} - ${ctx.tokyoRange.low.toFixed(3)}` : "未形成"}
5分足ATR(14): ${ctx.atr5mPips}pips（過去比 ${ctx.atrRatio}倍 → volState=${ctx.volState}）
近くのキリ番: ${ctx.roundNumbers.map((n) => n.toFixed(2)).join(", ")}

計算済みのダウ構造（フラクタル2本で検出したスイング高安）:
${s}

1時間足（直近48本）:
${candlesCsv(ctx.candles["1h"], 48)}

15分足（直近64本）:
${candlesCsv(ctx.candles["15m"], 64)}

5分足（直近60本）:
${candlesCsv(ctx.candles["5m"], 60)}

1分足（直近45本）:
${candlesCsv(ctx.candles["1m"], 45)}
</market_data>

<search_results>
${search}
</search_results>`;
}

export const FINAL_INSTRUCTION = "上記だけを根拠に、指定スキーマのJSONで本日の環境認識を出力してください。";

export function withFinalInstruction(userPrompt: string): string {
  return `${userPrompt}\n\n${FINAL_INSTRUCTION}`;
}

/* ---------------- Gemini 1段目（Google検索グラウンディング）用 ---------------- */

export const RESEARCH_SYSTEM_PROMPT = `あなたはUSD/JPYの短期トレード向けリサーチャーです。Google検索で最新情報を確認し、事実と分析メモを日本語の箇条書きでまとめます。
厳守：
- 検索で確認できた事実だけを書く。確認できない時刻・予想値・前回値は推測せず「要確認」と書く。
- 時刻はすべて日本時間（JST）に換算する。JST 0:00〜5:59 は 24:00〜29:59 と表記する。
- 各事実の末尾に、根拠にしたページのURLを ( ) で付ける。
- 価格は与えられた市場データの値だけを使い、存在しない価格を作らない。`;

export function buildResearchPrompt(userPrompt: string, tradeDate: string): string {
  return `${userPrompt}

---
上の市場データを踏まえ、Google検索で次を調べてまとめてください（対象：JSTの取引日 ${tradeDate} の6:00〜翌6:00）。
1. 本日の米国・日本など USD/JPY に影響する経済指標：発表時刻(JST)・指標名・重要度(高/中/低)・予想・前回
2. 本日の要人発言・講演の予定（日銀・FRB・財務省など）：時刻(JST)・人物
3. 直近24時間のドル円の主なニュース・材料（介入警戒、金利、株価など）
4. 本日のNYカット（JST 24:00）の主なオプション設定（記載のある報道がある場合のみ）
5. 上記と市場データを合わせた、ダウ理論（1H/15M・5M/1M）と水平線の観点での短い分析メモ

形式：
## 指標・要人発言
- HH:MM | 国 | 名称 | 重要度 | 予想 | 前回 | (URL)
## ニュース・材料
- …（URL）
## オプション
- …（URL）／記載なしなら「確認できず」
## 分析メモ
- …`;
}

/** 2段目（JSON構造化）用：1段目の調査メモを追記 */
export function withResearch(userPrompt: string, notes: string, sources: SearchItem[]): string {
  const src = sources.length ? sources.map((s, i) => `[G${i + 1}] ${s.title} ${s.url}`).join("\n") : "（出典なし）";
  return `${userPrompt}

<grounded_research>
${notes || "（Google検索での調査結果なし。経済指標の時刻・数値はすべて「要確認」とすること）"}

出典一覧:
${src}
</grounded_research>

上の <market_data>・<search_results>・<grounded_research> だけを根拠に、指定スキーマのJSONを出力してください。`;
}
