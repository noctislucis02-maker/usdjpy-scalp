"use client";

import { useEffect, useState } from "react";
import { getJstClock, type JstClock } from "@/lib/time";

/** JST の現在時刻を intervalMs ごとに更新（初回はハイドレーション差異を避けるため null） */
export function useJstClock(intervalMs = 15_000): JstClock | null {
  const [clock, setClock] = useState<JstClock | null>(null);
  useEffect(() => {
    const tick = () => setClock(getJstClock());
    tick();
    const id = window.setInterval(tick, intervalMs);
    const onVis = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [intervalMs]);
  return clock;
}
