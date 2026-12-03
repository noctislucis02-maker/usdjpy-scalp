"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnalyzeStage, MarketSnapshot } from "@/types/market";
import { SAMPLE_SNAPSHOT } from "@/data/sample";
import { AnalyzeError, analyzeMarket } from "@/lib/api";
import { evaluateEntry } from "@/lib/analysis";
import { loadSnapshot, saveSnapshot } from "@/lib/storage";
import { useJstClock } from "./useJstClock";
import TopBar from "./TopBar";
import OverviewSection from "./OverviewSection";
import ScheduleSection from "./ScheduleSection";
import LevelsSection from "./LevelsSection";
import JournalSection from "./JournalSection";
import BottomNav from "./BottomNav";
import { ToastProvider, useToast } from "./Toast";
import AuthGate from "./AuthGate";
import { APP_VERSION } from "@/lib/version";

const STAGE_ORDER: AnalyzeStage[] = ["fx", "search", "ai", "validate"];

export interface AnalyzeProgress {
  stage: AnalyzeStage;
  done: AnalyzeStage[];
}

export default function Dashboard() {
  return (
    <AuthGate>
      <ToastProvider>
        <DashboardInner />
      </ToastProvider>
    </AuthGate>
  );
}

function DashboardInner() {
  const [snapshot, setSnapshot] = useState<MarketSnapshot>(SAMPLE_SNAPSHOT);
  const [savedAtJst, setSavedAtJst] = useState<string | null>(null);
  const [progress, setProgress] = useState<AnalyzeProgress | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);
  const busy = useRef(false); // 二重送信防止（state 更新より先に効く）
  const clock = useJstClock();
  const toast = useToast();

  // 前回の最新分析を即座に復元
  useEffect(() => {
    const saved = loadSnapshot();
    if (saved) {
      setSnapshot(saved.snapshot);
      setSavedAtJst(saved.savedAtJst);
    }
  }, []);

  // 失敗後の待ち時間カウントダウン（この間はボタンを押せない＝APIへの連打を防ぐ）
  useEffect(() => {
    if (!cooldownUntil) return;
    const tick = () => {
      const sec = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownSec(sec);
      if (sec === 0) setCooldownUntil(0);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  const handleRefresh = useCallback(async () => {
    if (busy.current || Date.now() < cooldownUntil) return;
    busy.current = true;
    setProgress({ stage: "fx", done: [] });
    try {
      const next = await analyzeMarket((stage) => setProgress({ stage, done: STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(stage)) }));
      setSnapshot(next);
      const saved = saveSnapshot(next);
      setSavedAtJst(saved.savedAtJst);
      const warnCount = next.meta.warnings?.length ?? 0;
      toast({
        tone: "success",
        title: "相場データを更新しました",
        detail: warnCount ? `要確認・注意が${warnCount}件あります（バイアス欄の下に表示）` : undefined,
      });
    } catch (e) {
      const err = e instanceof AnalyzeError ? e : new AnalyzeError(e instanceof Error ? e.message : "不明なエラー");
      if (err.retryAfterSec && err.code !== "MISSING_API_KEY") setCooldownUntil(Date.now() + err.retryAfterSec * 1000);
      toast({
        tone: "error",
        title: `更新できませんでした（前回のデータを表示中）${err.serverVersion ? ` サーバー v${err.serverVersion}` : ""}`,
        detail: err.retryAfterSec && !err.message.includes("秒") ? `${err.message}（約${err.retryAfterSec}秒後に再実行できます）` : err.message,
      });
    } finally {
      busy.current = false;
      setProgress(null);
    }
  }, [toast, cooldownUntil]);

  // 初回描画（SSR）では時刻依存の判定をしない＝ハイドレーション差異を防ぐ
  const tradingMin = clock?.tradingMinutes ?? -1;
  const evaluation = useMemo(() => evaluateEntry(snapshot, tradingMin), [snapshot, tradingMin]);

  return (
    <div className="mx-auto min-h-dvh max-w-md">
      <TopBar
        snapshot={snapshot}
        clock={clock}
        progress={progress}
        savedAtJst={savedAtJst}
        cooldownSec={cooldownSec}
        onRefresh={handleRefresh}
      />

      <main className="space-y-7 px-3 pb-28 pt-3">
        <OverviewSection snapshot={snapshot} evaluation={evaluation} />
        <ScheduleSection snapshot={snapshot} clock={clock} />
        <LevelsSection snapshot={snapshot} clock={clock} evaluation={evaluation} />
        <JournalSection />
        <p className="pt-2 text-center text-[10px] leading-relaxed text-mute/70">
          本アプリの分析は個人の判断補助を目的としたもので、投資助言ではありません。
          <br />
          {snapshot.meta.source === "sample" ? "表示データはサンプルです。" : "AIの分析には誤りが含まれる可能性があります。必ずチャートで確認してください。"}
        </p>
        <p className="num text-center text-[11px] font-bold text-mute">
          アプリ v{APP_VERSION}
          {snapshot.meta.appVersion && snapshot.meta.appVersion !== APP_VERSION && `（表示中の分析は v${snapshot.meta.appVersion} で作成）`}
        </p>
      </main>

      <BottomNav />
    </div>
  );
}
