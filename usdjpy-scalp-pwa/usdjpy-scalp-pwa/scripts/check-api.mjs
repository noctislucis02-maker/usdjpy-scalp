#!/usr/bin/env node
/**
 * /api/analyze の動作確認スクリプト
 *   1. npm run dev（または npm run build && npm start）でサーバーを起動
 *   2. 別ターミナルで npm run test:api
 * 環境変数 BASE_URL で接続先を変更可（既定 http://localhost:3000）
 *   例：BASE_URL=https://xxxx.vercel.app APP_PASSCODE=xxxx npm run test:api
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
// APP_PASSCODE を設定している場合は同じ値を渡す： APP_PASSCODE=xxxx npm run test:api
const AUTH = process.env.APP_PASSCODE ? { "x-app-passcode": process.env.APP_PASSCODE } : {};

const ok = (m) => console.log(`  ✓ ${m}`);
const ng = (m) => {
  console.log(`  ✗ ${m}`);
  process.exitCode = 1;
};

console.log(`\n[0] GET ${BASE}/api/auth（パスコード保護）`);
const auth = await (await fetch(`${BASE}/api/auth`)).json();
console.log(`  パスコード保護: ${auth.required ? "有効" : "無効"}`);
if (auth.required) {
  const r = await fetch(`${BASE}/api/analyze`, { method: "POST", headers: { "x-app-passcode": "__wrong__" } });
  (r.status === 401 ? ok : ng)(`誤ったパスコードで /api/analyze → ${r.status}（401が正常）`);
  if (!process.env.APP_PASSCODE) {
    console.log("  ! APP_PASSCODE を指定して再実行してください： APP_PASSCODE=xxxx npm run test:api\n");
    process.exit(process.exitCode ?? 0);
  }
}

console.log(`\n[1] GET ${BASE}/api/analyze（設定状況）`);
const cfgRes = await fetch(`${BASE}/api/analyze`, { headers: AUTH });
const cfg = await cfgRes.json();
console.log(JSON.stringify(cfg, null, 2));
if (!cfgRes.ok) {
  ng(`設定確認に失敗（HTTP ${cfgRes.status}）`);
  process.exit(1);
}
if (!cfg.mock && !cfg.configured.gemini) console.log("  ! GEMINI_API_KEY 未設定：次のテストはエラー応答（MISSING_API_KEY）になるのが正常です");

console.log(`\n[2] POST ${BASE}/api/analyze（NDJSONストリーム）`);
const t0 = Date.now();
const res = await fetch(`${BASE}/api/analyze`, { method: "POST", headers: { Accept: "application/x-ndjson", "Content-Type": "application/json", ...AUTH }, body: "{}" });
if (!res.ok) {
  ng(`POST /api/analyze → HTTP ${res.status}: ${await res.text()}`);
  process.exit(1);
}
const reader = res.body.getReader();
const dec = new TextDecoder();
let buf = "";
let result = null;
for (;;) {
  const { value, done } = await reader.read();
  if (value) buf += dec.decode(value, { stream: true });
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.type === "stage") console.log(`  … ${((Date.now() - t0) / 1000).toFixed(1)}s ${msg.message}`);
    else result = msg;
  }
  if (done) break;
}

if (!result) {
  ng("result 行を受信できませんでした");
} else if (!result.ok) {
  console.log(`  エラー応答: [${result.errorCode}] ${result.error}`);
  if (result.errorCode === "MISSING_API_KEY") ok("キー未設定時にクラッシュせずエラーを返しました");
  else ng("分析に失敗しました");
} else {
  const s = result.snapshot;
  ok(`分析成功（${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
  const checks = [
    ["meta.pair", s.meta?.pair === "USD/JPY"],
    ["quote.rate が数値", typeof s.quote?.rate === "number"],
    ["bias 合計100", s.bias && s.bias.buy + s.bias.sell + s.bias.range === 100],
    ["ranges.main high>low", s.ranges?.main?.high > s.ranges?.main?.low],
    ["environment.timeframes 4件", s.environment?.timeframes?.length === 4],
    ["levels 1件以上", (s.levels?.length ?? 0) > 0],
    ["invalidations long/short", ["long", "short"].every((x) => s.invalidations?.some((i) => i.side === x))],
    ["sessions 5件", s.sessions?.length === 5],
    ["events 配列", Array.isArray(s.events)],
    ["events の時刻が HH:mm か「要確認」", (s.events ?? []).every((e) => /^\d{2}:\d{2}$/.test(e.time) || e.time === "要確認")],
  ];
  for (const [name, pass] of checks) (pass ? ok : ng)(name);
  console.log(`\n  レート ${s.quote.rate} / 前日高値 ${s.quote.prevHigh} / 前日安値 ${s.quote.prevLow}`);
  console.log(`  バイアス 買${s.bias.buy}:売${s.bias.sell}:レンジ${s.bias.range} / 判定 ${s.environment.verdict}`);
  console.log(`  水平線 ${s.levels.map((l) => `${l.kind}=${l.price}`).join(" ")}`);
  console.log(`  指標 ${s.events.length}件 / 警戒 ${s.cautions.length}件 / 注意事項 ${s.meta.warnings?.length ?? 0}件`);
  (s.meta.warnings ?? []).forEach((w) => console.log(`    - ${w}`));
}
console.log("");
