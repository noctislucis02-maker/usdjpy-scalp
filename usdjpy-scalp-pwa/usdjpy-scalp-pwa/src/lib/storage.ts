import type { MarketSnapshot } from "@/types/market";

/** LocalStorage の薄いラッパー。SSR・プライベートモードでも落ちないよう try/catch する */

export const STORAGE_KEYS = {
  snapshot: "usdjpy:snapshot",
  checklist: "usdjpy:checklist",
  reviews: "usdjpy:reviews",
  notes: "usdjpy:notes",
} as const;

export function loadJSON<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 容量超過などは無視 */
  }
}

export function downloadJSON(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- 最新分析のキャッシュ（アプリを開き直したら即表示） ---------- */

export interface SavedSnapshot {
  snapshot: MarketSnapshot;
  /** 保存時刻（ISO） */
  savedAt: string;
  /** 表示用の保存時刻（JST, "YYYY/MM/DD HH:mm"） */
  savedAtJst: string;
}

export function formatJst(d: Date): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export function saveSnapshot(snapshot: MarketSnapshot): SavedSnapshot {
  const now = new Date();
  const saved: SavedSnapshot = { snapshot, savedAt: now.toISOString(), savedAtJst: formatJst(now) };
  saveJSON(STORAGE_KEYS.snapshot, saved);
  return saved;
}

export function loadSnapshot(): SavedSnapshot | null {
  const raw = loadJSON<SavedSnapshot | MarketSnapshot | null>(STORAGE_KEYS.snapshot, null);
  if (!raw) return null;
  // ステップ1形式（スナップショット単体）からの移行
  if ("meta" in raw && "quote" in raw) {
    const at = new Date(raw.meta.generatedAt);
    return { snapshot: raw, savedAt: raw.meta.generatedAt, savedAtJst: Number.isNaN(at.getTime()) ? "" : formatJst(at) };
  }
  return raw.snapshot?.meta?.pair === "USD/JPY" ? raw : null;
}
