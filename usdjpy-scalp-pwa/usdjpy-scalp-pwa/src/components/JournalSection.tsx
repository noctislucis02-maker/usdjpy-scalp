"use client";

import { useEffect, useRef, useState } from "react";
import type { BackupFile, NoteEntry, ReviewEntry } from "@/types/journal";
import { organizeReviewLocally } from "@/lib/api";
import { downloadJSON, loadJSON, saveJSON, STORAGE_KEYS } from "@/lib/storage";
import { todayJst } from "@/lib/time";
import { cx, fmtDateTime, uid } from "@/lib/format";
import { SectionHeader } from "./ui";

export default function JournalSection() {
  const [reviews, setReviews] = useState<ReviewEntry[]>([]);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [tab, setTab] = useState<"review" | "notes">("review");
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setReviews(loadJSON<ReviewEntry[]>(STORAGE_KEYS.reviews, []));
    setNotes(loadJSON<NoteEntry[]>(STORAGE_KEYS.notes, []));
  }, []);

  const flash = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg(null), 2500);
  };

  const saveReviews = (list: ReviewEntry[]) => {
    setReviews(list);
    saveJSON(STORAGE_KEYS.reviews, list);
  };
  const saveNotes = (list: NoteEntry[]) => {
    setNotes(list);
    saveJSON(STORAGE_KEYS.notes, list);
  };

  const exportBackup = () => {
    const data: BackupFile = {
      app: "usdjpy-scalp-pwa",
      version: 1,
      exportedAt: new Date().toISOString(),
      reviews,
      notes,
    };
    downloadJSON(`usdjpy-journal-${todayJst()}.json`, data);
    flash("JSONバックアップを書き出しました");
  };

  const importBackup = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as Partial<BackupFile>;
      if (data.app !== "usdjpy-scalp-pwa") throw new Error("形式が違います");
      const mergeById = <T extends { id: string; createdAt: string }>(a: T[], b: T[] = []) => {
        const map = new Map(a.map((x) => [x.id, x]));
        b.forEach((x) => map.set(x.id, x));
        return [...map.values()].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      };
      saveReviews(mergeById(reviews, data.reviews));
      saveNotes(mergeById(notes, data.notes));
      flash("バックアップを読み込みました（同じ記録は上書き）");
    } catch (e) {
      flash(`読み込み失敗：${e instanceof Error ? e.message : "不明なエラー"}`);
    }
  };

  return (
    <section id="journal" className="space-y-3">
      <SectionHeader no="4" title="振り返り＆メモ" sub="端末内に保存" />

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-card p-1">
        {(
          [
            ["review", `振り返り（${reviews.length}）`],
            ["notes", `手法・気づきメモ（${notes.length}）`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cx("rounded-lg py-2 text-[13px] font-bold transition", tab === key ? "bg-card2 text-ink" : "text-mute")}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "review" ? (
        <ReviewPanel reviews={reviews} onChange={saveReviews} onSaved={() => flash("振り返りを保存しました")} />
      ) : (
        <NotesPanel notes={notes} onChange={saveNotes} />
      )}

      <div className="card flex flex-wrap items-center gap-2 py-3">
        <span className="label mr-auto">バックアップ（振り返り＋メモ）</span>
        <button type="button" onClick={exportBackup} className="btn bg-card2 py-2 text-[12px]">
          JSON書き出し
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} className="btn bg-card2 py-2 text-[12px]">
          読み込み
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importBackup(f);
            e.target.value = "";
          }}
        />
      </div>

      {msg && (
        <div className="fixed inset-x-0 bottom-24 z-40 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-[13px] font-bold text-night shadow-lg">
          {msg}
        </div>
      )}
    </section>
  );
}

/* ------------------------------ 振り返り ------------------------------ */

const EMPTY_FORM = { resultPips: "", tradeCount: "", raw: "", good: "", improve: "", hypothesis: "" };

function ReviewPanel({
  reviews,
  onChange,
  onSaved,
}: {
  reviews: ReviewEntry[];
  onChange: (list: ReviewEntry[]) => void;
  onSaved: () => void;
}) {
  const [date, setDate] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);

  useEffect(() => setDate(todayJst()), []);

  const set = (k: keyof typeof EMPTY_FORM) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const organize = () => {
    const r = organizeReviewLocally(form.raw);
    setForm((f) => ({
      ...f,
      good: [f.good, r.good].filter(Boolean).join("\n"),
      improve: [f.improve, r.improve].filter(Boolean).join("\n"),
      hypothesis: [f.hypothesis, r.hypothesis].filter(Boolean).join("\n"),
    }));
  };

  const canSave = !!(form.raw || form.good || form.improve || form.hypothesis);

  const save = () => {
    if (!canSave) return;
    const num = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));
    const entry: ReviewEntry = {
      id: uid(),
      date: date || todayJst(),
      resultPips: num(form.resultPips),
      tradeCount: num(form.tradeCount),
      raw: form.raw,
      good: form.good,
      improve: form.improve,
      hypothesis: form.hypothesis,
      createdAt: new Date().toISOString(),
    };
    onChange([entry, ...reviews]);
    setForm(EMPTY_FORM);
    onSaved();
  };

  const remove = (id: string) => {
    if (window.confirm("この振り返りを削除しますか？")) onChange(reviews.filter((r) => r.id !== id));
  };

  return (
    <div className="space-y-3">
      <div className="card space-y-3">
        <div className="grid grid-cols-3 gap-2">
          <label className="space-y-1">
            <span className="label">日付</span>
            <input type="date" className="input px-2 text-[13px]" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="label">損益(pips)</span>
            <input inputMode="decimal" className="input num" placeholder="+12.5" value={form.resultPips} onChange={set("resultPips")} />
          </label>
          <label className="space-y-1">
            <span className="label">回数</span>
            <input inputMode="numeric" className="input num" placeholder="3" value={form.tradeCount} onChange={set("tradeCount")} />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="label">今日のトレード・気づき（自由記入）</span>
          <textarea
            rows={4}
            className="input leading-relaxed"
            placeholder={"○ S1まで引きつけて買えた\n× 仲値直前に飛び乗った\n→ 9:50以降は新規買いしない"}
            value={form.raw}
            onChange={set("raw")}
          />
        </label>
        <button type="button" onClick={organize} disabled={!form.raw.trim()} className="btn w-full bg-card2 text-ink ring-1 ring-line">
          ↓ 3項目に整理する（○良い ×改善 →仮説）
        </button>

        <ReviewField label="良かった点" tone="buy" value={form.good} onChange={set("good")} />
        <ReviewField label="改善点" tone="sell" value={form.improve} onChange={set("improve")} />
        <ReviewField label="ルール化への仮説" tone="warn" value={form.hypothesis} onChange={set("hypothesis")} />

        <button type="button" onClick={save} disabled={!canSave} className="btn w-full bg-buy py-3 text-night text-[15px]">
          振り返りを保存
        </button>
      </div>

      {reviews.length > 0 && (
        <ul className="space-y-2">
          {reviews.map((r) => (
            <li key={r.id}>
              <details className="card group p-0">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3">
                  <span className="num text-[13px] font-bold">{r.date}</span>
                  {r.resultPips != null && (
                    <span className={cx("num text-[13px] font-extrabold", r.resultPips >= 0 ? "text-buy" : "text-sell")}>
                      {r.resultPips > 0 ? "+" : ""}
                      {r.resultPips}p
                    </span>
                  )}
                  {r.tradeCount != null && <span className="text-[11px] text-mute">{r.tradeCount}回</span>}
                  <span className="ml-auto text-mute transition group-open:rotate-90">▸</span>
                </summary>
                <div className="space-y-2 border-t border-line/60 px-4 py-3 text-[13px] leading-relaxed">
                  {r.good && <Block title="良かった点" tone="buy" text={r.good} />}
                  {r.improve && <Block title="改善点" tone="sell" text={r.improve} />}
                  {r.hypothesis && <Block title="ルール化への仮説" tone="warn" text={r.hypothesis} />}
                  {r.raw && <Block title="元のメモ" text={r.raw} />}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-mute">{fmtDateTime(r.createdAt)} 保存</span>
                    <button type="button" onClick={() => remove(r.id)} className="text-[12px] font-bold text-sell">
                      削除
                    </button>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const TONE = { buy: "text-buy border-buy", sell: "text-sell border-sell", warn: "text-warn border-warn" } as const;

function ReviewField({
  label,
  tone,
  value,
  onChange,
}: {
  label: string;
  tone: keyof typeof TONE;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
}) {
  return (
    <label className={cx("block space-y-1 border-l-2 pl-2.5", TONE[tone].split(" ")[1])}>
      <span className={cx("text-[12px] font-bold", TONE[tone].split(" ")[0])}>{label}</span>
      <textarea rows={2} className="input leading-relaxed" value={value} onChange={onChange} />
    </label>
  );
}

function Block({ title, text, tone }: { title: string; text: string; tone?: keyof typeof TONE }) {
  return (
    <div>
      <div className={cx("text-[11px] font-bold", tone ? TONE[tone].split(" ")[0] : "text-mute")}>{title}</div>
      <p className="whitespace-pre-wrap">{text}</p>
    </div>
  );
}

/* ------------------------------ メモ帳 ------------------------------ */

function NotesPanel({ notes, onChange }: { notes: NoteEntry[]; onChange: (list: NoteEntry[]) => void }) {
  const [text, setText] = useState("");

  const add = () => {
    if (!text.trim()) return;
    // 入力内容は改変せずそのまま保存する（trim もしない）
    onChange([{ id: uid(), text, createdAt: new Date().toISOString() }, ...notes]);
    setText("");
  };

  const remove = (id: string) => {
    if (window.confirm("このメモを削除しますか？")) onChange(notes.filter((n) => n.id !== id));
  };

  const copyAll = async () => {
    const all = notes.map((n) => `・${n.text}`).join("\n");
    try {
      await navigator.clipboard.writeText(all);
    } catch {
      /* 非対応ブラウザは無視 */
    }
  };

  return (
    <div className="space-y-3">
      <div className="card space-y-2">
        <textarea
          rows={3}
          className="input leading-relaxed"
          placeholder="ルール案や気づきをそのまま書き留める（例：ゴトー日の仲値前は押し目買いのみ）"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="button" onClick={add} disabled={!text.trim()} className="btn w-full bg-buy text-night">
          メモを追加
        </button>
      </div>

      {notes.length > 0 && (
        <div className="card p-2">
          <div className="flex items-center justify-between px-2 pb-1 pt-1">
            <span className="label">ストック（新しい順）</span>
            <button type="button" onClick={copyAll} className="text-[12px] font-bold text-mute">
              全てコピー
            </button>
          </div>
          <ul className="divide-y divide-line/50">
            {notes.map((n) => (
              <li key={n.id} className="flex gap-2 px-2 py-2.5">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-buy" />
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed">{n.text}</p>
                  <span className="text-[10px] text-mute">{fmtDateTime(n.createdAt)}</span>
                </div>
                <button type="button" onClick={() => remove(n.id)} className="self-start px-1 text-[12px] text-mute" aria-label="削除">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
