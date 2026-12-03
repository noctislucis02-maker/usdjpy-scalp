"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { cx } from "@/lib/format";

type Tone = "error" | "success" | "info";
interface ToastItem {
  id: number;
  tone: Tone;
  title: string;
  detail?: string;
}

const ToastCtx = createContext<(t: Omit<ToastItem, "id">, ms?: number) => void>(() => {});

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const close = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (t: Omit<ToastItem, "id">, ms = t.tone === "error" ? 7000 : 3000) => {
      const id = ++seq.current;
      setItems((xs) => [...xs.slice(-2), { ...t, id }]);
      window.setTimeout(() => close(id), ms);
    },
    [close],
  );

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+76px)] z-50 mx-auto flex max-w-md flex-col gap-2 px-3" aria-live="polite">
        {items.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => close(t.id)}
            className={cx(
              "pointer-events-auto flex w-full items-start gap-2 rounded-2xl border px-3.5 py-3 text-left shadow-xl backdrop-blur-md",
              t.tone === "error" && "border-sell/60 bg-[#2a0f17]/95",
              t.tone === "success" && "border-buy/60 bg-[#0d2a20]/95",
              t.tone === "info" && "border-line bg-card/95",
            )}
          >
            <span className="text-base leading-5">{t.tone === "error" ? "⚠️" : t.tone === "success" ? "✅" : "ℹ️"}</span>
            <span className="min-w-0 flex-1">
              <span className={cx("block text-[13px] font-extrabold", t.tone === "error" ? "text-sell" : t.tone === "success" ? "text-buy" : "text-ink")}>
                {t.title}
              </span>
              {t.detail && <span className="mt-0.5 block text-[12px] leading-snug text-ink/90">{t.detail}</span>}
            </span>
            <span className="text-[11px] text-mute">✕</span>
          </button>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
