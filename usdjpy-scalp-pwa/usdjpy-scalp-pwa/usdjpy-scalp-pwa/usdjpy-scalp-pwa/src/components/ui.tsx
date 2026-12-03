import type { Direction, Verdict } from "@/types/market";
import { cx } from "@/lib/format";
import { DIRECTION_LABEL, VERDICT_LABEL } from "@/lib/analysis";

export function SectionHeader({ no, title, sub }: { no: string; title: string; sub?: string }) {
  return (
    <div className="mb-3 flex items-end justify-between px-1">
      <h2 className="flex items-center gap-2 text-[17px] font-extrabold">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-card2 text-[12px] text-mute">{no}</span>
        {title}
      </h2>
      {sub && <span className="text-[11px] text-mute">{sub}</span>}
    </div>
  );
}

const DIR_STYLE: Record<Direction, string> = {
  up: "bg-buy/15 text-buy ring-1 ring-buy/40",
  down: "bg-sell/15 text-sell ring-1 ring-sell/40",
  range: "bg-slate-500/15 text-slate-300 ring-1 ring-slate-500/40",
};
const DIR_ARROW: Record<Direction, string> = { up: "↗", down: "↘", range: "→" };

export function DirectionBadge({ dir, size = "sm" }: { dir: Direction; size?: "sm" | "md" }) {
  return (
    <span className={cx("chip", DIR_STYLE[dir], size === "md" && "px-2.5 py-1 text-[13px]")}>
      <span aria-hidden>{DIR_ARROW[dir]}</span>
      {DIRECTION_LABEL[dir]}
    </span>
  );
}

const VERDICT_STYLE: Record<Verdict, string> = {
  aim: "bg-buy text-night",
  wait: "bg-warn text-night",
  skip: "bg-sell text-white",
};

export function VerdictPill({ verdict, large }: { verdict: Verdict; large?: boolean }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full font-extrabold",
        VERDICT_STYLE[verdict],
        large ? "px-4 py-1.5 text-[16px]" : "px-2.5 py-0.5 text-xs",
      )}
    >
      {VERDICT_LABEL[verdict]}
    </span>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "buy" | "sell" | "warn";
}) {
  return (
    <div className="rounded-xl bg-night/60 px-3 py-2">
      <div className="label">{label}</div>
      <div
        className={cx(
          "num text-[17px] font-bold leading-tight",
          tone === "buy" && "text-buy",
          tone === "sell" && "text-sell",
          tone === "warn" && "text-warn",
        )}
      >
        {value}
      </div>
      {sub && <div className="num text-[11px] text-mute">{sub}</div>}
    </div>
  );
}
