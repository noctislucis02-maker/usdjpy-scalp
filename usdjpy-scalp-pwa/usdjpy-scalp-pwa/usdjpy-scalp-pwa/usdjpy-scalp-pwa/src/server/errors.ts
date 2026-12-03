import type { AnalyzeErrorCode } from "@/types/market";

/** ユーザーにそのまま表示できる日本語メッセージを持つエラー */
export class AppError extends Error {
  constructor(
    public code: AnalyzeErrorCode,
    message: string,
    public httpStatus = 500,
    public retryAfterSec?: number,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError")) {
    return new AppError("TIMEOUT", "外部APIの応答がタイムアウトしました。時間をおいて再実行してください。", 504);
  }
  const msg = e instanceof Error ? e.message : String(e);
  return new AppError("INTERNAL", `サーバー内部エラー：${msg}`, 500);
}

/** fetch にタイムアウトを付ける */
export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}
