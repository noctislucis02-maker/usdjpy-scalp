import { assertAuthorized, passcodeRequired } from "@/server/auth";
import { toAppError } from "@/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** パスコード保護が有効か（値は返さない） */
export async function GET() {
  return Response.json({ required: passcodeRequired() }, { headers: { "Cache-Control": "no-store" } });
}

/** ヘッダー x-app-passcode のパスコードを検証。OKなら 200、不一致は 401 */
export async function POST(req: Request) {
  try {
    assertAuthorized(req);
    return Response.json({ ok: true });
  } catch (e) {
    const err = toAppError(e);
    return Response.json(
      { ok: false, error: err.message, errorCode: err.code, retryAfterSec: err.retryAfterSec },
      { status: err.httpStatus, headers: err.retryAfterSec ? { "Retry-After": String(err.retryAfterSec) } : undefined },
    );
  }
}
