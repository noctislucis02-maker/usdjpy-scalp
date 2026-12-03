"use client";

import { useEffect, useState } from "react";
import type { Level, MarketSnapshot } from "@/types/market";
import type { EntryEvaluation } from "@/lib/analysis";
import { activeCautions } from "@/lib/analysis";
import type { JstClock } from "@/lib/time";
import { displayTime } from "@/lib/time";
import { cx, fmtPips, toPips } from "@/lib/format";
import { loadJSON, saveJSON, STORAGE_KEYS } from "@/lib/storage";
import { SectionHeader, VerdictPill } from "./ui";

type LadderRow =
  | { type: "level"; price: number; level: Level }
  | { type: "rate"; price: number }
  | { type: "stop"; price: number; side: "long" | "short"; note: string };

export default function LevelsSection({
  snapshot,
  clock,
  evaluation,
}: {
  snapshot: MarketSnapshot;
  clock: JstClock | null;
  evaluation: EntryEvaluation;
}) {
  const rate = snapshot.quote.rate;
  const [open, setOpen] = useState<string | null>(null);

  const ladder: LadderRow[] = [
    ...snapshot.levels.map((l) => ({ type: "level" as const, price: l.price, level: l })),
    ...snapshot.invalidations.map((i) => ({ type: "stop" as const, price: i.price, side: i.side, note: i.note })),
    { type: "rate" as const, price: rate },
  ].sort((a, b) => b.price - a.price);

  const active = clock ? activeCautions(snapshot, clock.tradingMinutes) : [];
  const activeIds = new Set(active.map((c) => c.id));

  return (
    <section id="levels" className="space-y-3">
      <SectionHeader no="3" title="短期節目・警戒条件" sub="水平線は直近高安・ロールリバーサル" />

      {/* 水平線ラダー */}
      <div className="card p-2">
        <ul className="divide-y divide-line/50">
          {ladder.map((row, i) => {
            if (row.type === "rate") {
              return (
                <li key="rate" className="flex items-center gap-2 bg-card2/80 px-2 py-2">
                  <span className="w-9 text-[11px] font-bold text-mute">現在</span>
                  <span className="num text-lg font-extrabold">{rate.toFixed(3)}</span>
                  <span className="h-px flex-1 bg-gradient-to-r from-ink/50 to-transparent" />
                </li>
              );
            }
            if (row.type === "stop") {
              return (
                <li key={`stop-${row.side}-${i}`} className="flex items-start gap-2 px-2 py-2">
                  <span className="w-9 pt-0.5 text-[10px] font-extrabold leading-tight text-warn">
                    根拠
                    <br />
                    崩れ
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="num font-bold text-warn">{row.price.toFixed(2)}</span>
                      <span className="text-[11px] text-mute">{row.side === "long" ? "買いの損切り目安" : "売りの損切り目安"}</span>
                      <span className="num ml-auto text-[11px] text-mute">{fmtPips(toPips(row.price - rate))}</span>
                    </div>
                    <p className="text-[12px] leading-snug text-mute">{row.note}</p>
                  </div>
                </li>
              );
            }
            const l = row.level;
            const isR = l.kind.startsWith("R");
            const isOpen = open === l.kind;
            return (
              <li key={l.kind}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-2 py-2.5 text-left"
                  onClick={() => setOpen(isOpen ? null : l.kind)}
                  aria-expanded={isOpen}
                >
                  <span
                    className={cx(
                      "grid w-9 place-items-center rounded-md py-0.5 text-[12px] font-extrabold",
                      isR ? "bg-sell/15 text-sell" : "bg-buy/15 text-buy",
                    )}
                  >
                    {l.kind}
                  </span>
                  <span className="num text-[17px] font-bold">{l.price.toFixed(2)}</span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-mute">{l.basis}</span>
                  <span className={cx("num text-[12px] font-bold", isR ? "text-sell" : "text-buy")}>
                    {fmtPips(toPips(l.price - rate))}
                  </span>
                  <span className={cx("text-mute transition", isOpen && "rotate-90")}>▸</span>
                </button>
                {isOpen && (
                  <div className="grid grid-cols-2 gap-2 px-2 pb-3 text-[12px] leading-snug">
                    <div className="rounded-lg bg-night/60 p-2">
                      <div className="mb-0.5 font-bold text-ink/80">反発時</div>
                      {l.onBounce}
                    </div>
                    <div className="rounded-lg bg-night/60 p-2">
                      <div className="mb-0.5 font-bold text-ink/80">ブレイク時</div>
                      {l.onBreak}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="px-2 pb-1 pt-2 text-[11px] text-mute">タップで反発／ブレイク時の想定を表示</p>
      </div>

      {/* 警戒・見送り条件 */}
      <div className="space-y-2">
        <div className="label px-1">本日の警戒・見送り条件</div>
        {snapshot.cautions.map((c) => {
          const danger = c.severity === "danger";
          const live = activeIds.has(c.id);
          return (
            <div
              key={c.id}
              className={cx(
                "rounded-2xl border-2 p-3",
                danger ? "border-sell/70 bg-sell/[.08]" : "border-warn/60 bg-warn/[.06]",
                live && "ring-2 ring-offset-2 ring-offset-night " + (danger ? "ring-sell" : "ring-warn"),
              )}
            >
              <div className="flex items-start gap-2">
                <span className={cx("text-lg leading-none", danger ? "text-sell" : "text-warn")}>{danger ? "⛔" : "⚠️"}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className={cx("text-[14px] font-extrabold", danger ? "text-sell" : "text-warn")}>{c.title}</h3>
                    {live && <span className="chip animate-pulse bg-sell text-white">いま該当</span>}
                  </div>
                  {c.from && c.to && (
                    <div className="num text-[11px] text-mute">
                      {displayTime(c.from).label}〜{displayTime(c.to).label}
                    </div>
                  )}
                  <p className="mt-0.5 text-[12px] leading-snug text-ink/90">{c.detail}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <EntryChecklist evaluation={evaluation} today={clock?.tradingDate ?? null} />
    </section>
  );
}

const CHECK_ITEMS = [
  { id: "align", text: "上位足（1H・15M）と目線が一致している" },
  { id: "pull", text: "水平線まで引きつけた（中途半端な位置ではない）" },
  { id: "stop", text: "損切り位置（根拠崩れライン）が明確" },
  { id: "event", text: "重要指標・要人発言の直前ではない" },
] as const;

interface ChecklistState {
  date: string;
  checked: Record<string, boolean>;
}

function EntryChecklist({ evaluation, today }: { evaluation: EntryEvaluation; today: string | null }) {
  const [state, setState] = useState<ChecklistState>({ date: "", checked: {} });

  useEffect(() => {
    if (!today) return;
    const saved = loadJSON<ChecklistState>(STORAGE_KEYS.checklist, { date: today, checked: {} });
    setState(saved.date === today ? saved : { date: today, checked: {} });
  }, [today]);

  const update = (next: ChecklistState) => {
    setState(next);
    saveJSON(STORAGE_KEYS.checklist, next);
  };

  const toggle = (id: string) => update({ date: today ?? state.date, checked: { ...state.checked, [id]: !state.checked[id] } });
  const reset = () => update({ date: today ?? state.date, checked: {} });

  const done = CHECK_ITEMS.filter((c) => state.checked[c.id]).length;
  const allOk = done === CHECK_ITEMS.length;

  return (
    <div className={cx("card space-y-2", allOk && "border-buy/70")}>
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-extrabold">エントリー前 5秒チェック</span>
        <button type="button" onClick={reset} className="text-[12px] font-bold text-mute underline-offset-2 active:underline">
          リセット
        </button>
      </div>
      <ul className="space-y-1.5">
        {CHECK_ITEMS.map((c) => {
          const on = !!state.checked[c.id];
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => toggle(c.id)}
                aria-pressed={on}
                className={cx(
                  "flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left text-[14px] font-semibold transition active:scale-[.99]",
                  on ? "border-buy/60 bg-buy/10" : "border-line bg-night/50",
                )}
              >
                <span
                  className={cx(
                    "grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 text-sm font-black",
                    on ? "border-buy bg-buy text-night" : "border-mute/60",
                  )}
                >
                  {on ? "✓" : ""}
                </span>
                {c.text}
              </button>
            </li>
          );
        })}
      </ul>
      <div
        className={cx(
          "flex items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-bold",
          allOk ? "bg-buy/15 text-buy" : "bg-night/60 text-mute",
        )}
      >
        <span>{allOk ? "全項目OK：ルール通りのエントリー条件" : `${done}/${CHECK_ITEMS.length} 確認済み`}</span>
        <span className="flex items-center gap-1.5 text-[11px] font-semibold">
          環境評価 <VerdictPill verdict={evaluation.verdict} />
        </span>
      </div>
    </div>
  );
}
