"use client";

import type { AnalyzeStage, MarketSnapshot } from "@/types/market";
import type { JstClock } from "@/lib/time";
import { clockLabel } from "@/lib/time";
import { cx, fmtSigned, toPips } from "@/lib/format";
import type { AnalyzeProgress } from "./Dashboard";

const SOURCE_LABEL = { sample: "サンプル", api: "API", ai: "AI分析" } as const;

const STEPS: { stage: AnalyzeStage; label: string }[] = [
  { stage: "fx", label: "最新レート取得中" },
  { stage: "ai", label: "AI相場分析中..." },
];

export default function TopBar({
  snapshot,
  clock,
  progress,
  savedAtJst,
  cooldownSec,
  onRefresh,
}: {
  snapshot: MarketSnapshot;
  clock: JstClock | null;
  progress: AnalyzeProgress | null;
  savedAtJst: string | null;
  /** 失敗後の再実行待ち（秒）。0 なら押せる */
  cooldownSec: number;
  onRefresh: () => void;
}) {
  const { quote, meta } = snapshot;
  const up = quote.change >= 0;
  const loading = !!progress;
  const waiting = !loading && cooldownSec > 0;

  return (
    <header className="pt-safe sticky top-0 z-30 border-b border-line/60 bg-night/90 backdrop-blur-md">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] text-mute">
            <span className="font-bold text-ink/80">USD/JPY</span>
            <span className="num">JST {clock ? clockLabel(clock) : "--:--"}</span>
            <span
              className={cx(
                "chip px-1.5 py-0 text-[10px]",
                meta.source === "sample" ? "bg-slate-600/40 text-slate-300" : "bg-buy/20 text-buy",
              )}
            >
              {SOURCE_LABEL[meta.source]}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="num text-[30px] font-extrabold leading-none tracking-tight">{quote.rate.toFixed(3)}</span>
            <span className={cx("num text-sm font-bold", up ? "text-buy" : "text-sell")}>
              {up ? "▲" : "▼"} {fmtSigned(toPips(quote.change))}p
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading || waiting}
          aria-busy={loading}
          className="btn shrink-0 flex-col gap-0 bg-buy/15 px-3 py-1.5 text-buy ring-1 ring-buy/50 disabled:opacity-80"
          aria-label="相場データ更新（AI分析反映）"
        >
          <span className="flex items-center gap-1 text-[13px]">
            <svg viewBox="0 0 24 24" className={cx("h-4 w-4", loading && "animate-spin")} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 4v5h-5" />
            </svg>
            {loading ? "更新中…" : waiting ? `再実行まで ${cooldownSec}秒` : "相場データ更新"}
          </span>
          <span className="text-[9px] font-semibold opacity-80">
            {savedAtJst ? `最終 ${savedAtJst.slice(5)}` : "AI分析反映"}
          </span>
        </button>
      </div>

      {/* 進捗：最新レート取得中 → AI相場分析中... */}
      {progress && (
        <div className="flex items-center gap-1.5 border-t border-line/50 px-3 py-1.5 text-[11px]" role="status">
          {STEPS.map((s, i) => {
            const done = progress.done.includes(s.stage);
            const active =
              progress.stage === s.stage ||
              (s.stage === "fx" && progress.stage === "search") ||
              (s.stage === "ai" && progress.stage === "validate");
            return (
              <span key={s.stage} className="flex items-center gap-1.5">
                {i > 0 && <span className="text-mute">→</span>}
                <span className={cx("flex items-center gap-1 font-bold", done ? "text-buy" : active ? "text-ink" : "text-mute/60")}>
                  {done ? "✓" : active ? <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-buy border-t-transparent" /> : "・"}
                  {s.label}
                </span>
              </span>
            );
          })}
        </div>
      )}
    </header>
  );
}
