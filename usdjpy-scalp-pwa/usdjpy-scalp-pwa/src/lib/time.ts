/**
 * JST（Asia/Tokyo）の時刻ユーティリティ。
 * 取引日は JST 6:00 で切り替える前提。0:00〜5:59 は「前日の 24:00〜29:59」として扱い、
 * NY時間・ロンドンフィックス（25:00）を同じタイムライン上で比較できるようにする。
 */

export const TRADING_DAY_START_MIN = 6 * 60;

export interface JstClock {
  /** 0〜23 */
  hour: number;
  minute: number;
  second: number;
  /** 0:00 からの分（0〜1439） */
  minutesOfDay: number;
  /** 取引日基準の分（360〜1799） */
  tradingMinutes: number;
  /** YYYY-MM-DD（暦日） */
  date: string;
  /** YYYY-MM-DD（取引日。6:00前は前日扱い） */
  tradingDate: string;
  /** 0=日 … 6=土 */
  weekday: number;
}

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
  hourCycle: "h23",
});

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getJstClock(d: Date = new Date()): JstClock {
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  const minutesOfDay = hour * 60 + minute;
  return {
    hour,
    minute,
    second,
    minutesOfDay,
    tradingMinutes: minutesOfDay < TRADING_DAY_START_MIN ? minutesOfDay + 1440 : minutesOfDay,
    date: `${parts.year}-${parts.month}-${parts.day}`,
    tradingDate:
      minutesOfDay < TRADING_DAY_START_MIN
        ? new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - 1)).toISOString().slice(0, 10)
        : `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAYS.indexOf(parts.weekday ?? "Sun"),
  };
}

/** "HH:mm"（24以上可）→ 分 */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** 分 → 表示用 "HH:mm"。24時以降は実時刻にし、翌日フラグを返す */
export function displayTime(hhmm: string): { label: string; nextDay: boolean } {
  const min = toMinutes(hhmm);
  const nextDay = min >= 1440;
  const m = min % 1440;
  const label = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { label, nextDay };
}

/** 取引日基準の分で [start, end) に入っているか */
export function isWithin(tradingMin: number, start: string, end: string): boolean {
  return tradingMin >= toMinutes(start) && tradingMin < toMinutes(end);
}

/** 開始までの残り分（過ぎていれば負数） */
export function minutesUntil(tradingMin: number, hhmm: string): number {
  return toMinutes(hhmm) - tradingMin;
}

export function formatRemain(min: number): string {
  if (min < 60) return `${min}分`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}時間${m}分` : `${h}時間`;
}

export function clockLabel(c: JstClock): string {
  return `${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}`;
}

/** 今日の JST 日付 YYYY-MM-DD */
export function todayJst(): string {
  return getJstClock().date;
}
