"use client";

import { useEffect } from "react";

/** 本番ビルドのみ Service Worker を登録（開発中はキャッシュで混乱しないよう登録しない） */
export default function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* 失敗しても動作には影響しない */
    });
  }, []);
  return null;
}
