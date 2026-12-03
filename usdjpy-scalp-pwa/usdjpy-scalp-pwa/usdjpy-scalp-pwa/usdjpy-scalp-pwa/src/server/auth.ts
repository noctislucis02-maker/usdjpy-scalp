/**
 * パスコード保護。環境変数 APP_PASSCODE が設定されているときだけ有効。
 * クライアントはヘッダー `x-app-passcode` でパスコードを送る（HTTPS前提）。
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";

export const PASSCODE_HEADER = "x-app-passcode";

export function passcodeRequired(): boolean {
  return !!(process.env.APP_PASSCODE ?? "").trim();
}

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** 長さに依存しない定数時間比較 */
export function passcodeMatches(input: string | null | undefined): boolean {
  const expected = (process.env.APP_PASSCODE ?? "").trim();
  if (!expected) return true;
  if (!input) return false;
  return timingSafeEqual(digest(input.trim()), digest(expected));
}

/* 総当たり対策：同じIPから1分間に10回失敗したら一時的に拒否（サーバーのインスタンス単位） */
const failures = new Map<string, { count: number; resetAt: number }>();
const MAX_FAILS = 10;
const WINDOW_MS = 60_000;

export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
}

function isLocked(ip: string): number {
  const f = failures.get(ip);
  if (!f) return 0;
  if (Date.now() > f.resetAt) {
    failures.delete(ip);
    return 0;
  }
  return f.count >= MAX_FAILS ? Math.ceil((f.resetAt - Date.now()) / 1000) : 0;
}

function recordFailure(ip: string) {
  const f = failures.get(ip);
  if (!f || Date.now() > f.resetAt) failures.set(ip, { count: 1, resetAt: Date.now() + WINDOW_MS });
  else f.count++;
}

/** APIの入口で呼ぶ。不一致なら 401（試行過多は 429）の AppError を投げる */
export function assertAuthorized(req: Request): void {
  if (!passcodeRequired()) return;
  const ip = clientIp(req);
  const wait = isLocked(ip);
  if (wait) throw new AppError("UNAUTHORIZED", `パスコードの試行回数が多すぎます。${wait}秒後に再試行してください。`, 429, wait);
  if (!passcodeMatches(req.headers.get(PASSCODE_HEADER))) {
    recordFailure(ip);
    throw new AppError("UNAUTHORIZED", "パスコードが違うか、未入力です。", 401);
  }
  failures.delete(ip);
}
