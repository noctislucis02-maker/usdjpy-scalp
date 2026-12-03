/** トレード振り返り・メモ（LocalStorage保存） */

export interface ReviewEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** 合計損益（pips）。未入力は null */
  resultPips: number | null;
  tradeCount: number | null;
  /** 入力した生の振り返り文 */
  raw: string;
  good: string;
  improve: string;
  hypothesis: string;
  createdAt: string;
}

export interface NoteEntry {
  id: string;
  /** 入力した文章をそのまま保存（改変しない） */
  text: string;
  createdAt: string;
}

export interface BackupFile {
  app: "usdjpy-scalp-pwa";
  version: 1;
  exportedAt: string;
  reviews: ReviewEntry[];
  notes: NoteEntry[];
}
