/** パスコードの端末内保存と、APIリクエスト用ヘッダー */

const KEY = "usdjpy:passcode";
export const PASSCODE_HEADER = "x-app-passcode";
/** API が 401 を返したときに発火（AuthGate が入力画面に戻す） */
export const UNAUTHORIZED_EVENT = "app:unauthorized";

export function getPasscode(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function setPasscode(code: string): void {
  try {
    window.localStorage.setItem(KEY, code);
  } catch {
    /* プライベートモード等では保存できない（毎回入力） */
  }
}

export function clearPasscode(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}

export function authHeaders(): Record<string, string> {
  const code = typeof window === "undefined" ? "" : getPasscode();
  return code ? { [PASSCODE_HEADER]: code } : {};
}

/** パスコードをサーバーで検証 */
export async function verifyPasscode(code: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/auth", { method: "POST", headers: { [PASSCODE_HEADER]: code }, cache: "no-store" });
    if (res.ok) return { ok: true };
    const json = (await res.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, error: json?.error ?? `認証に失敗しました（HTTP ${res.status}）` };
  } catch {
    return { ok: false, error: "サーバーに接続できません。通信状況を確認してください。" };
  }
}

/** 保護が有効か。オフラインで確認できない場合は null */
export async function fetchAuthRequired(): Promise<boolean | null> {
  try {
    const res = await fetch("/api/auth", { cache: "no-store" });
    if (!res.ok) return null;
    return ((await res.json()) as { required?: boolean }).required === true;
  } catch {
    return null;
  }
}
