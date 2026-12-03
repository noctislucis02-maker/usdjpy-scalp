"use client";

import { useCallback, useEffect, useState } from "react";
import { UNAUTHORIZED_EVENT, clearPasscode, fetchAuthRequired, getPasscode, setPasscode, verifyPasscode } from "@/lib/auth";
import { cx } from "@/lib/format";

type GateState = "checking" | "locked" | "open";

/**
 * APP_PASSCODE が設定されているとき、初回だけパスコード入力画面を出す。
 * 認証済みのパスコードは端末に保存し、次回以降は自動で通過する。
 * オフライン時（PWA起動直後など）は保存済みパスコードがあれば通し、APIで改めて検証される。
 */
export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<GateState>("checking");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const required = await fetchAuthRequired();
      if (!alive) return;
      const saved = getPasscode();
      if (required === false) return setState("open");
      if (required === null) return setState(saved ? "open" : "locked"); // オフライン
      if (!saved) return setState("locked");
      const r = await verifyPasscode(saved);
      if (!alive) return;
      if (r.ok) setState("open");
      else {
        clearPasscode();
        setState("locked");
      }
    })();
    const onUnauthorized = () => {
      clearPasscode();
      setError("パスコードが変更されたか、無効になりました。再入力してください。");
      setState("locked");
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      alive = false;
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, []);

  const submit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!code.trim() || submitting) return;
      setSubmitting(true);
      setError(null);
      const r = await verifyPasscode(code.trim());
      setSubmitting(false);
      if (r.ok) {
        setPasscode(code.trim());
        setCode("");
        setState("open");
      } else {
        setError(r.error ?? "パスコードが違います。");
      }
    },
    [code, submitting],
  );

  if (state === "open") return <>{children}</>;

  return (
    <div className="pt-safe flex min-h-dvh items-center justify-center bg-night px-6">
      {state === "checking" ? (
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-buy border-t-transparent" aria-label="確認中" />
      ) : (
        <form onSubmit={submit} className="w-full max-w-xs space-y-5">
          <div className="space-y-2 text-center">
            <img src="/icons/icon-192.png" alt="" width={64} height={64} className="mx-auto rounded-2xl" />
            <h1 className="text-lg font-extrabold">USD/JPY スキャル・ナビ</h1>
            <p className="text-[13px] text-mute">パスコードを入力してください</p>
          </div>
          <input
            type="password"
            inputMode="text"
            autoComplete="current-password"
            autoFocus
            className="input py-3.5 text-center text-lg tracking-[0.3em]"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-label="パスコード"
          />
          {error && <p className="text-center text-[13px] font-bold text-sell">{error}</p>}
          <button type="submit" disabled={!code.trim() || submitting} className={cx("btn w-full bg-buy py-3.5 text-[15px] text-night")}>
            {submitting ? "確認中…" : "ひらく"}
          </button>
          <p className="text-center text-[11px] leading-relaxed text-mute">認証後はこの端末に保存され、次回から入力は不要です。</p>
        </form>
      )}
    </div>
  );
}
