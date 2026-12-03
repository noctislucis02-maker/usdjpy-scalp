#!/usr/bin/env node
/**
 * ビルド前チェック（npm run build の直前に自動実行）
 * プロジェクトの中に、このプロジェクトの別コピー（zipを展開したフォルダ等）が入っていないかを調べる。
 * 入っていると、内側のファイルが外側の src を参照して型エラーになったり、古い版がデプロイされたりする。
 */
import { readdirSync, existsSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const SKIP = new Set(["node_modules", ".next", ".git", ".vercel", "out"]);
const found = [];

function walk(dir, depth) {
  if (depth > 4) return;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    const pkg = join(full, "package.json");
    if (existsSync(pkg)) {
      try {
        const j = JSON.parse(readFileSync(pkg, "utf8"));
        if (j.name === "usdjpy-scalp-pwa") found.push({ dir: relative(root, full), version: j.version ?? "?" });
      } catch {
        /* 壊れた package.json は無視 */
      }
    }
    if (existsSync(join(full, "src", "app", "api", "analyze", "route.ts")) && !found.some((f) => f.dir === relative(root, full))) {
      found.push({ dir: relative(root, full), version: "?" });
    }
    walk(full, depth + 1);
  }
}

walk(root, 0);

const self = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
console.log(`[check-layout] ビルド対象: ${root}（usdjpy-scalp-pwa v${self.version ?? "?"}）`);

if (found.length) {
  console.error("\n[check-layout] ✗ プロジェクトの中に別のコピーが入っています：");
  for (const f of found) console.error(`    ./${f.dir}  （v${f.version}）`);
  console.error(`
  このままだと、内側のファイルが外側の src を参照して型エラーになるか、古い版がデプロイされます。
  直し方：
    1. 最新版（最も新しいzipの中身）を、package.json があるこの階層（リポジトリのルート）に上書きコピーする
    2. 上の内側フォルダを削除して commit・push する
    3. Vercel の Settings → General → Root Directory が、package.json のある階層を指しているか確認する
  詳しくは DEPLOY_GUIDE.md の「ビルドが型エラーで失敗するとき」を参照。
`);
  process.exit(1);
}
console.log("[check-layout] ✓ 入れ子のコピーなし");
