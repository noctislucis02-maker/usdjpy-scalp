"use client";

import { useMemo } from "react";
import type { EconomicEvent, MarketSnapshot, SessionBlock } from "@/types/market";
import { UNCONFIRMED } from "@/types/market";
import type { JstClock } from "@/lib/time";
import { displayTime, formatRemain, isWithin, minutesUntil, toMinutes } from "@/lib/time";
import { cx } from "@/lib/format";
import { SectionHeader } from "./ui";

type Row =
  | { type: "session"; start: number; session: SessionBlock; events: EconomicEvent[] }
  | { type: "event"; start: number; event: EconomicEvent };

const FLAG: Record<EconomicEvent["country"], string> = {
  US: "🇺🇸",
  JP: "🇯🇵",
  EU: "🇪🇺",
  GB: "🇬🇧",
  CN: "🇨🇳",
  OTHER: "🌐",
};

export default function ScheduleSection({ snapshot, clock }: { snapshot: MarketSnapshot; clock: JstClock | null }) {
  const now = clock?.tradingMinutes ?? null;

  // 時間帯と指標を時系列で統合。時間帯の中に収まる指標はその時間帯カードに入れる
  const rows = useMemo<Row[]>(() => {
    const sessions = [...snapshot.sessions].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
    const events = snapshot.events.filter((e) => e.impact !== "low" && e.time !== UNCONFIRMED).sort((a, b) => toMinutes(a.time) - toMinutes(b.time));
    const used = new Set<string>();
    const list: Row[] = sessions.map((s) => {
      const inside = events.filter((e) => isWithin(toMinutes(e.time), s.start, s.end));
      inside.forEach((e) => used.add(e.id));
      return { type: "session", start: toMinutes(s.start), session: s, events: inside };
    });
    events.filter((e) => !used.has(e.id)).forEach((e) => list.push({ type: "event", start: toMinutes(e.time), event: e }));
    return list.sort((a, b) => a.start - b.start);
  }, [snapshot.sessions, snapshot.events]);

  const unconfirmed = snapshot.events.filter((e) => e.time === UNCONFIRMED);

  const current = now == null ? null : snapshot.sessions.find((s) => isWithin(now, s.start, s.end));
  const next =
    now == null
      ? null
      : [...snapshot.sessions].sort((a, b) => toMinutes(a.start) - toMinutes(b.start)).find((s) => toMinutes(s.start) > now);

  return (
    <section id="schedule" className="space-y-3">
      <SectionHeader no="2" title="本日のタイムスケジュール" sub="JST" />

      {/* 現在地サマリー */}
      <div className="card flex items-center gap-3 py-3">
        <span className="relative flex h-3 w-3 shrink-0">
          <span className={cx("absolute inline-flex h-full w-full rounded-full opacity-60", current ? "animate-ping bg-buy" : "bg-mute")} />
          <span className={cx("relative inline-flex h-3 w-3 rounded-full", current ? "bg-buy" : "bg-mute")} />
        </span>
        <div className="text-[13px] leading-snug">
          {now == null ? (
            "現在時刻を取得中…"
          ) : current ? (
            <>
              <b className="text-buy">{current.name}</b> 進行中（残り{formatRemain(toMinutes(current.end) - now)}）
            </>
          ) : next ? (
            <>
              時間帯の合間です。次は <b>{next.name}</b>（あと{formatRemain(toMinutes(next.start) - now)}）
            </>
          ) : (
            "本日の主要時間帯は終了しました。"
          )}
        </div>
      </div>

      <ol className="relative space-y-2.5 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-line">
        {rows.map((row) =>
          row.type === "session" ? (
            <SessionItem key={row.session.id} session={row.session} events={row.events} now={now} />
          ) : (
            <li key={row.event.id} className="relative pl-8">
              <Dot state={eventState(row.event, now)} small />
              <EventLine event={row.event} now={now} standalone />
            </li>
          ),
        )}
      </ol>

      {unconfirmed.length > 0 && (
        <div className="rounded-2xl border-2 border-dashed border-warn/60 bg-warn/[.05] p-3">
          <div className="mb-2 text-[13px] font-extrabold text-warn">発表時刻が要確認の指標・発言</div>
          <ul className="space-y-2">
            {unconfirmed.map((e) => (
              <li key={e.id}>
                <EventLine event={e} now={null} />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-mute">検索結果から時刻を確認できませんでした。証券会社の指標カレンダーで確認してください。</p>
        </div>
      )}
    </section>
  );
}

type State = "past" | "current" | "future";

function sessionState(s: SessionBlock, now: number | null): State {
  if (now == null) return "future";
  if (isWithin(now, s.start, s.end)) return "current";
  return toMinutes(s.end) <= now ? "past" : "future";
}

function eventState(e: EconomicEvent, now: number | null): State {
  if (now == null || e.time === UNCONFIRMED) return "future";
  const d = minutesUntil(now, e.time);
  if (d <= 0 && d > -15) return "current";
  return d <= 0 ? "past" : "future";
}

function Dot({ state, small }: { state: State; small?: boolean }) {
  return (
    <span
      className={cx(
        "absolute left-[13px] top-4 -translate-x-1/2 rounded-full ring-4 ring-night",
        small ? "h-2 w-2" : "h-3 w-3",
        state === "current" ? "bg-buy" : state === "past" ? "bg-line" : "bg-mute",
      )}
    />
  );
}

function TimeLabel({ hhmm }: { hhmm: string }) {
  if (hhmm === UNCONFIRMED) return <span className="text-[11px] text-warn">要確認</span>;
  const t = displayTime(hhmm);
  return (
    <span className="num">
      {t.nextDay && <span className="mr-0.5 text-[10px] text-mute">翌</span>}
      {t.label}
    </span>
  );
}

function SessionItem({ session, events, now }: { session: SessionBlock; events: EconomicEvent[]; now: number | null }) {
  const state = sessionState(session, now);
  const progress =
    state === "current" && now != null
      ? ((now - toMinutes(session.start)) / (toMinutes(session.end) - toMinutes(session.start))) * 100
      : 0;

  return (
    <li className="relative pl-8">
      <Dot state={state} />
      <div
        className={cx(
          "rounded-2xl border p-3.5 transition",
          state === "current"
            ? "animate-glow border-buy bg-buy/[.07]"
            : state === "past"
              ? "border-line/50 bg-card/60 opacity-60"
              : "border-line/70 bg-card",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[13px] font-bold text-mute">
              <TimeLabel hhmm={session.start} /> 〜 <TimeLabel hhmm={session.end} />
            </div>
            <h3 className="text-[16px] font-extrabold leading-tight">{session.name}</h3>
          </div>
          {state === "current" && <span className="chip shrink-0 bg-buy text-night">● 現在進行中</span>}
          {state === "past" && <span className="chip shrink-0 bg-line/60 text-mute">終了</span>}
        </div>

        {state === "current" && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-night">
            <div className="h-full bg-buy" style={{ width: `${progress}%` }} />
          </div>
        )}

        <dl className="mt-2.5 space-y-2 text-[13px] leading-snug">
          <div>
            <dt className="label mb-0.5">値動きの癖</dt>
            <dd>{session.tendency}</dd>
          </div>
          <div className="rounded-lg border-l-2 border-warn bg-warn/[.06] px-2.5 py-1.5">
            <dt className="mb-0.5 text-[11px] font-bold text-warn">意識すべきポイント</dt>
            <dd>{session.focus}</dd>
          </div>
          {session.todayNote && (
            <div className="rounded-lg bg-card2 px-2.5 py-1.5">
              <dt className="mb-0.5 text-[11px] font-bold text-buy">本日の補足</dt>
              <dd>{session.todayNote}</dd>
            </div>
          )}
        </dl>

        {events.length > 0 && (
          <ul className="mt-2.5 space-y-1.5 border-t border-line/60 pt-2.5">
            {events.map((e) => (
              <li key={e.id}>
                <EventLine event={e} now={now} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

function EventLine({ event, now, standalone }: { event: EconomicEvent; now: number | null; standalone?: boolean }) {
  const until = now == null || event.time === UNCONFIRMED ? null : minutesUntil(now, event.time);
  const soon = until != null && until > 0 && until <= 30;
  const state = eventState(event, now);
  return (
    <div
      className={cx(
        "flex items-start gap-2 text-[13px]",
        standalone && "rounded-xl border border-line/60 bg-card px-3 py-2",
        state === "past" && "opacity-55",
      )}
    >
      <span className="w-11 shrink-0 font-bold">
        <TimeLabel hhmm={event.time} />
      </span>
      <span className="shrink-0">{FLAG[event.country]}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1">
          <span
            className={cx(
              "chip px-1.5 py-0 text-[10px]",
              event.impact === "high" ? "bg-sell/20 text-sell" : "bg-warn/20 text-warn",
            )}
          >
            {event.impact === "high" ? "高" : "中"}
          </span>
          {event.kind === "speech" && <span className="chip bg-card2 px-1.5 py-0 text-[10px] text-mute">要人発言</span>}
          {soon && <span className="chip animate-pulse bg-warn px-1.5 py-0 text-[10px] text-night">あと{until}分</span>}
          {state === "current" && <span className="chip bg-sell px-1.5 py-0 text-[10px] text-white">発表直後</span>}
        </div>
        <div className="font-semibold leading-snug">{event.title}</div>
        {(event.forecast || event.previous || event.actual) && (
          <div className="num text-[11px] text-mute">
            {event.forecast && `予想 ${event.forecast}`}
            {event.previous && `　前回 ${event.previous}`}
            {event.actual && <b className="text-ink">　結果 {event.actual}</b>}
          </div>
        )}
        {event.note && <div className="text-[11px] text-mute">{event.note}</div>}
        {event.sourceUrl && (
          <a href={event.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] text-mute underline underline-offset-2">
            出典
          </a>
        )}
      </div>
    </div>
  );
}
