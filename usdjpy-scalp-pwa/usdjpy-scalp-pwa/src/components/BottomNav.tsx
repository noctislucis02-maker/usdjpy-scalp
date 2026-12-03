"use client";

import { useEffect, useState } from "react";
import { cx } from "@/lib/format";

const ITEMS = [
  { id: "overview", label: "環境", icon: "M3 17l6-6 4 4 8-8M15 7h6v6" },
  { id: "schedule", label: "時間帯", icon: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" },
  { id: "levels", label: "節目", icon: "M4 6h16M4 12h16M4 18h16" },
  { id: "journal", label: "振り返り", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h6M9 17h3" },
] as const;

export default function BottomNav() {
  const [active, setActive] = useState<string>("overview");

  useEffect(() => {
    const els = ITEMS.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-night/95 backdrop-blur-md">
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {ITEMS.map((it) => {
          const on = active === it.id;
          return (
            <li key={it.id}>
              <a
                href={`#${it.id}`}
                onClick={() => setActive(it.id)}
                className={cx("flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-bold transition", on ? "text-buy" : "text-mute")}
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={it.icon} />
                </svg>
                {it.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
