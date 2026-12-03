"use client";

import type { MarketSnapshot, RangeScenario, SwingStructure, TimeframeTrend, VolatilityState } from "@/types/market";
import type { EntryEvaluation } from "@/lib/analysis";
import { normalizeBias } from "@/lib/analysis";
import { cx, fmtPips, toPips } from "@/lib/format";
import { DirectionBadge, SectionHeader, Stat, VerdictPill } from "./ui";

const VOL_LABEL: Record<VolatilityState, { text: string; tone: "buy" | "sell" | "warn" | undefined }> = {
  expanding: { text: "拡大中", tone: "sell" },
  squeezing: { text: "煮詰まり", tone: "warn" },
  normal: { text: "通常", tone: undefined },
};

export default function OverviewSection({
  snapshot,
  evaluation,
}: {
  snapshot: MarketSnapshot;
  evaluation: EntryEvaluation;
}) {
  const { quote, volatility, bias, ranges, environment } = snapshot;
  const rate = quote.rate;
  const b = normalizeBias(bias);
  const vol = VOL_LABEL[volatility.state];

  return (
    <section id="overview" className="space-y-3">
      <SectionHeader no="1" title="本日のバイアス・予想レンジ" sub={snapshot.meta.tradeDate} />

      {/* レート周辺 */}
      <div className="card space-y-3">
        <div className="grid grid-cols-3 gap-2">
          <Stat label="前日高値" value={quote.prevHigh.toFixed(2)} sub={fmtPips(toPips(quote.prevHigh - rate))} />
          <Stat label="前日安値" value={quote.prevLow.toFixed(2)} sub={fmtPips(toPips(quote.prevLow - rate))} />
          <Stat label="ボラティリティ" value={vol.text} tone={vol.tone} sub={`ATR5M ${volatility.atrPips}p`} />
        </div>
        <p className="text-xs leading-relaxed text-mute">{volatility.comment}</p>
      </div>

      {/* 方向感バイアス */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <span className="label">方向感バイアス</span>
          <span className="num text-xs font-bold">
            <span className="text-buy">買 {b.buy}%</span>
            <span className="mx-1 text-mute">:</span>
            <span className="text-sell">売 {b.sell}%</span>
            <span className="mx-1 text-mute">:</span>
            <span className="text-slate-300">レンジ {b.range}%</span>
          </span>
        </div>
        <div className="flex h-4 overflow-hidden rounded-full bg-night" role="img" aria-label={`買い${b.buy}% 売り${b.sell}% レンジ${b.range}%`}>
          <div className="bg-buy" style={{ width: `${b.buy}%` }} />
          <div className="bg-slate-500/70" style={{ width: `${b.range}%` }} />
          <div className="bg-sell" style={{ width: `${b.sell}%` }} />
        </div>
        <ul className="space-y-1.5">
          {bias.rationale.map((r, i) => (
            <li key={i} className="flex gap-2 text-[13px] leading-snug">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-mute" />
              {r}
            </li>
          ))}
        </ul>
      </div>

      {/* データ品質・出典 */}
      {((snapshot.meta.warnings?.length ?? 0) > 0 || (snapshot.meta.sources?.length ?? 0) > 0) && (
        <details className="group rounded-2xl border border-warn/40 bg-warn/[.05] px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[13px] font-bold text-warn">
            <span className="transition group-open:rotate-90">▸</span>
            要確認・注意 {snapshot.meta.warnings?.length ?? 0}件／出典 {snapshot.meta.sources?.length ?? 0}件
          </summary>
          <ul className="mt-2 space-y-1 text-[12px] leading-snug">
            {snapshot.meta.warnings?.map((w, i) => (
              <li key={i}>・{w}</li>
            ))}
          </ul>
          {!!snapshot.meta.sources?.length && (
            <ul className="mt-2 space-y-1 border-t border-line/60 pt-2 text-[11px]">
              {snapshot.meta.sources.map((s) => (
                <li key={s.url} className="truncate">
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-mute underline underline-offset-2">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {snapshot.meta.model && (
            <p className="mt-2 text-[10px] text-mute">
              分析モデル：{snapshot.meta.model}／為替データ：{snapshot.meta.fxProvider ?? "-"}
              {snapshot.meta.appVersion && `／v${snapshot.meta.appVersion}`}
            </p>
          )}
        </details>
      )}

      {/* 予想レンジ */}
      <div className="card space-y-4">
        <RangeRow title="メイン想定" scenario={ranges.main} rate={rate} accent="ink" />
        <div className="border-t border-line/60" />
        <RangeRow title="ブレイク時 最大想定" scenario={ranges.breakout} rate={rate} accent="warn" />
      </div>

      {/* 環境認識ステータス */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <span className="label">環境認識（ダウ理論×MTF）</span>
          <VerdictPill verdict={environment.verdict ?? evaluation.verdict} large />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <TfGroup title="上位足" items={environment.timeframes.filter((t) => t.tf === "1H" || t.tf === "15M")} />
          <TfGroup title="短期足" items={environment.timeframes.filter((t) => t.tf === "5M" || t.tf === "1M")} />
        </div>

        <p className="rounded-xl bg-night/60 px-3 py-2 text-[13px] leading-snug">{environment.verdictNote}</p>

        {/* 引きつけて撃つ：エントリー環境評価 */}
        <div className="rounded-xl border border-line/70 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px] font-bold">エントリー環境評価（引きつけ度）</span>
            <span className="num text-lg font-extrabold">
              {evaluation.score}
              <span className="text-xs text-mute">/100</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-night">
            <div
              className={cx(
                "h-full rounded-full transition-all",
                evaluation.verdict === "aim" ? "bg-buy" : evaluation.verdict === "wait" ? "bg-warn" : "bg-sell",
              )}
              style={{ width: `${evaluation.score}%` }}
            />
          </div>
          <ul className="mt-2 space-y-1 text-xs text-mute">
            {evaluation.reasons.map((r, i) => (
              <li key={i}>・{r}</li>
            ))}
          </ul>
        </div>

        <details className="group text-xs text-mute">
          <summary className="cursor-pointer list-none font-semibold text-ink/80">
            <span className="mr-1 inline-block transition group-open:rotate-90">▸</span>推進波／調整波の整理
          </summary>
          <p className="mt-1.5 leading-relaxed">{environment.waveSummary}</p>
          <ul className="mt-2 space-y-1">
            {environment.timeframes.map((t) => (
              <li key={t.tf}>
                <b className="text-ink/80">{t.tf}</b>：{t.note}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}

function RangeRow({
  title,
  scenario,
  rate,
  accent,
}: {
  title: string;
  scenario: RangeScenario;
  rate: number;
  accent: "ink" | "warn";
}) {
  const span = scenario.high - scenario.low || 1;
  const pos = Math.min(100, Math.max(0, ((rate - scenario.low) / span) * 100));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className={cx("text-[13px] font-bold", accent === "warn" && "text-warn")}>{title}</span>
        <span className="num text-[11px] text-mute">幅 {toPips(span).toFixed(0)}pips</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="上限" value={scenario.high.toFixed(2)} sub={`上値余地 ${fmtPips(toPips(scenario.high - rate))}`} tone="buy" />
        <Stat label="下限" value={scenario.low.toFixed(2)} sub={`下値余地 ${fmtPips(toPips(scenario.low - rate))}`} tone="sell" />
      </div>
      <div className="relative mt-3 h-1.5 rounded-full bg-gradient-to-r from-sell/60 via-slate-500/50 to-buy/60">
        <div
          className="absolute -top-1 h-3.5 w-1 -translate-x-1/2 rounded bg-ink shadow"
          style={{ left: `${pos}%` }}
          title="現在レート"
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {scenario.basis.map((x) => (
          <span key={x} className="chip bg-card2 font-medium text-mute">
            {x}
          </span>
        ))}
      </div>
    </div>
  );
}

function structureText(s: SwingStructure) {
  const m = { higher: "↑", lower: "↓", equal: "＝" } as const;
  return `高値${m[s.highs]} 安値${m[s.lows]}`;
}

function TfGroup({ title, items }: { title: string; items: TimeframeTrend[] }) {
  return (
    <div className="rounded-xl bg-night/60 p-2.5">
      <div className="label mb-1.5">{title}</div>
      <div className="space-y-2">
        {items.map((t) => (
          <div key={t.tf} className="flex items-center justify-between gap-1">
            <span className="num w-8 text-[13px] font-extrabold">{t.tf}</span>
            <div className="flex flex-col items-end gap-0.5">
              <DirectionBadge dir={t.direction} />
              <span className="text-[10px] text-mute">
                {structureText(t.structure)}・{t.wave === "impulse" ? "推進波" : "調整波"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
