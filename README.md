# USD/JPY スキャル・ナビ

ドル円のスキャルピング・時間帯トレード向け、スマホ優先のPWA。
Next.js 15（App Router）＋ TypeScript ＋ Tailwind CSS 3 ＋ Google Gemini API（`@google/genai`）。

- 「相場データ更新（AI分析反映）」で、最新レート取得 → Gemini（Google検索グラウンディング付き・**1回の呼び出し**）で分析JSONを生成 → 画面全体を更新
- パスコード保護（`APP_PASSCODE`）、ホーム画面に追加できるPWA

**デプロイとスマホへの追加手順は [DEPLOY_GUIDE.md](./DEPLOY_GUIDE.md) を参照。**

---

## クイックスタート

```bash
npm install                    # Node.js 22 以上
cp .env.example .env.local     # GEMINI_API_KEY・FX_DATA_API_KEY を記入
npm run dev                    # http://localhost:3000
```

キーなしで画面の更新フローだけ試す場合は `.env.local` に `ANALYZE_MOCK=1`。

```bash
npm run build && npm start     # 本番ビルドで確認
npm run test:api               # 別ターミナルで /api/analyze を検証（APP_PASSCODE 設定時は APP_PASSCODE=xxx npm run test:api）
```

---

## 環境変数

| 変数 | 必須 | 既定 | 説明 |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | ✓ | | Google AI Studio で取得 |
| `GEMINI_MODEL` | | `gemini-4-hydrogen` | 分析モデル。**指定したモデルだけを使う**（自動切替なし） |
| `GEMINI_GROUNDING` | | `on` | `on`／`off`（旧値 `two-stage`・`single` は `on` 扱い） |
| `GEMINI_JSON_MODE` | | `auto` | `auto`／`schema`／`prompt`（下記） |
| `FX_DATA_PROVIDER` | | `twelvedata` | `twelvedata`／`yahoo`（キー不要・非公式）／`alphavantage`（有料） |
| `FX_DATA_API_KEY` | ✓※ | | Twelve Data のキー（※yahoo なら不要） |
| `FX_DATA_FALLBACK_PROVIDER` | | | 例 `yahoo` |
| `SEARCH_PROVIDER` / `SEARCH_API_KEY` | | | 任意。Tavily／Brave の結果をGoogle検索の補完として渡す |
| `APP_PASSCODE` | 公開時は必須 | | 設定するとパスコード画面とAPIの401保護が有効 |
| `ANALYZE_MIN_INTERVAL_SEC` | | `30` | 成功後この秒数以内の再実行は直前の結果を返す |
| `ANALYZE_MOCK` | | `0` | `1` で外部APIを呼ばずサンプルを返す |

キーは `.env.local`（`.gitignore` 済み）か Vercel の Environment Variables にだけ書き、`NEXT_PUBLIC_` は付けないでください。

---

## AI分析のしくみ

```
[ボタン] ─POST /api/analyze（ヘッダー x-app-passcode, Accept: application/x-ndjson）→ サーバー
  ① 為替データ取得（1H/15M/5M/1M 四本値）＋ 任意の外部検索            進捗: 最新レート取得中
  ② 計算：前日高安（NYクローズ基準）・スイング高安・ATR・東京レンジ・キリ番
  ③ Gemini を1回だけ呼ぶ：tools: [{ googleSearch: {} }] で本日の指標・要人発言・ニュースを確認しつつ分析JSONを出力
                                                                       進捗: AI相場分析中
  ④ 検証・補正 → MarketSnapshot（画面の型と同一）を返す
```

### Gemini の呼び出しは1回の更新につき1回
| GEMINI_MODEL | 方式（`GEMINI_JSON_MODE=auto`） | 呼び出し |
| --- | --- | --- |
| Gemini 3 以降（例 `gemini-4-hydrogen`・`gemini-3.8-flash`） | Google検索 ＋ `responseJsonSchema` を同じリクエストで（公式に併用可） | 1回 |
| Gemini 2.x（例 `gemini-2.5-flash`） | Google検索 ＋ プロンプトにJSONスキーマを埋め込み、応答テキストからJSONを取り出す（2.5は検索とスキーマ指定を同時に使うと400になるため） | 1回 |
| `GEMINI_GROUNDING=off` | 検索なし ＋ `responseJsonSchema` | 1回 |

- `process.env.GEMINI_MODEL` をリクエストごとに読み、そのモデルだけで `generateContent` を呼びます（未設定時は `gemini-4-hydrogen`）。前後の空白・引用符、`models/`・`google/` 接頭辞は取り除きます。別モデルへの自動切替はしません。
- モデル名をコードに書いてよいのは `src/server/config.ts` の `DEFAULT_GEMINI_MODEL` の1か所だけです。
- 実際に使われたモデルとアプリの版は、`GET /api/analyze` の `providers.model`／`providers.modelEnvRaw`／`appVersion`、画面の「要確認・注意」欄（分析モデル・v番号）、サーバーログ `[analyze] v0.5.0 model=… geminiCalls=1` で確認できます。

### リトライ連打の防止
- **SDKの自動リトライは無効**（`httpOptions.retryOptions.attempts = 1`）。
- **同じリクエスト内で再呼び出ししない**：モデルが使えない・検索とスキーマの併用不可・JSONが読めない、いずれも1回で止めてエラーを返します。
- **失敗後は待機**：429（上限）は60秒、混雑・キー不正・モデル不可は30秒、JSON解析失敗・タイムアウトは20秒。この間は為替APIもGeminiも呼ばずに同じエラーを返し、ボタンも「再実行まで N秒」で押せなくなります。キー未設定・パスコード不一致は外部APIを呼ぶ前に止まるので待機なし。
- **同時リクエストは1回の分析を共有**、成功後 `ANALYZE_MIN_INTERVAL_SEC` 秒以内は直前の結果を返します。
- ※ サーバー側の待機・共有はサーバーのインスタンス単位です（Vercelで複数インスタンスに分かれた場合は、画面側の待機が連打を防ぎます）。

### 分析ルール（プロンプトで厳守させ、サーバーでも検証）
- **ダウ理論×MTF**：1H/15M（上位足）と 5M/1M（短期足）の高値・安値の切り上げ／切り下げ、推進波／調整波
- **水平線と根拠崩れ**：R2>R1>現在値>S1>S2、買い／売りそれぞれの「抜けたら目線リセット・損切り」ライン
- **引きつけて撃つ**：上位足一致＋水平線まで8pips以内で「狙い目」、位置が中途半端なら「引きつけ待ち」
- **時間帯への統合**：仲値前／東京午後／欧州初動／NY／ロンフィク（夏冬自動）に本日の指標を時刻順に組み込む
- **要確認**：検索で確認できない時刻・予想値・前回値は推測せず「要確認」。出典URLは検索結果・グラウンディング参照先にあるものだけ採用
- **価格はAIに作らせない**：現在値・前日高安・ATRは四本値から計算。現在値から極端に離れた水平線・レンジは除外・補正
- 重要度「高」の指標の前後15分は、AIが書き忘れても「触らない」条件に自動追加

### エラー時
画面は落ちず、前回の表示を維持したままトーストで原因を表示します。

| errorCode | HTTP | 例 |
| --- | --- | --- |
| `MISSING_API_KEY` | 400 | キー未設定（どのキーかを表示） |
| `UNAUTHORIZED` | 401 / 429 | パスコード不一致／試行過多 |
| `FX_RATE_LIMIT` | 429 | Twelve Data の無料枠超過 |
| `AI_RATE_LIMIT` | 429 / 503 | Gemini の無料枠超過・混雑 |
| `AI_AUTH` | 401 / 403 | Gemini キー不正 |
| `AI_OUTPUT_INVALID` | 502 | 出力切れ・ブロック・JSON解析不可 |
| `AI_ERROR` | 400 / 502 | モデルが使えない等 |
| `TIMEOUT` | 504 | 外部APIの応答遅延 |

---

## パスコード保護
- `APP_PASSCODE` を設定すると、初回アクセス時にパスコード画面を表示。認証に成功したパスコードは端末（localStorage）に保存し、次回から自動で通過します。
- `/api/analyze`（GET/POST）はヘッダー `x-app-passcode` を検証し、不一致は `401`。同じIPから1分間に10回失敗すると `429`。
- `GET /api/auth` は保護の有無だけを返し、`POST /api/auth` でパスコードを検証します。
- 振り返り・メモは端末内にしか保存されないため、サーバー側に個人データはありません。

## PWA
- `public/manifest.webmanifest`：`display: standalone`、`orientation: portrait`、`background_color`／`theme_color` = `#0B0F19`、アイコン 192／512／maskable 512／Apple Touch 180
- `app/layout.tsx`：`viewport`（`viewport-fit=cover`、テーマ色）、Apple Web App メタタグ（`apple-mobile-web-app-capable`、ステータスバー、タイトル、apple-touch-icon）
- `public/sw.js`：本番ビルドのみ登録。画面はネットワーク優先、静的ファイルはキャッシュ優先、`/api/*` はキャッシュしない

---

## ファイル構成

```
src/
  app/api/analyze/route.ts   POST（JSON / NDJSON進捗）・GET（設定確認）
  app/api/auth/route.ts      パスコード確認
  server/                    サーバー専用（キーを扱うのはここだけ）
    config.ts                  環境変数
    auth.ts                    パスコード検証・総当たり対策
    analyze.ts                 処理の流れ・失敗後の待機・連打対策・モック
    fx/providers.ts            Twelve Data / Yahoo / Alpha Vantage
    market/indicators.ts       前日高安・ダウ構造・ATR・東京レンジ・ロンフィク時刻
    search/search.ts           Tavily / Brave（任意）
    ai/gemini.ts               Gemini 呼び出し（1回・リトライなし）
    ai/prompt.ts               分析ルール・検索指示
    ai/schema.ts               JSONスキーマ
    sanitize.ts                AI出力の検証・補正・マージ
  components/AuthGate.tsx    パスコード画面
  lib/auth.ts                パスコード保存・ヘッダー
  lib/api.ts                 進捗ストリームの受信
scripts/check-api.mjs        npm run test:api
scripts/check-layout.mjs     npm run build の直前に入れ子のコピーを検出（prebuild）
DEPLOY_GUIDE.md              キー取得・Vercel・ホーム画面追加
```

本アプリは個人の判断補助ツールで、投資助言ではありません。AIの分析には誤りが含まれる可能性があるため、必ずチャートで確認してください。
