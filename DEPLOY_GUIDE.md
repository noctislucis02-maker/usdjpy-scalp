# デプロイガイド（Gemini API ＋ Vercel ＋ スマホのホーム画面追加）

所要時間の目安：30分。必要なもの：Googleアカウント、GitHubアカウント、Vercelアカウント（GitHubでサインアップ可）、Node.js 22 以上。

> 料金・無料枠・画面の文言は 2026年12月時点の情報です。変わることがあるので、各サービスの画面を正としてください。

---

## 1. Gemini API キーを取得する（Google AI Studio）

1. https://aistudio.google.com/ を開き、Googleアカウントでログイン
2. 左メニュー（またはトップ）の **「Get API key」** → **「Create API key」**
3. プロジェクトを選ぶ（初めてなら新規作成でOK）→ 作成されたキーをコピー
4. `.env.local` と Vercel の `GEMINI_API_KEY` に貼り付ける

### 無料枠について
- AI Studio で作ったキーは、無料枠（1分あたり・1日あたりの回数制限あり）でそのまま使えます。**上限はプロジェクト単位**で、AI Studio の **Rate limits** 画面で現在の値を確認できます。1日の上限は米国太平洋時間の0時（日本時間 16〜17時）にリセットされます。
- このアプリは1回の更新で Gemini を **1回だけ** 呼びます（Google検索で最新情報を確認しつつ、そのまま分析JSONを出力）。SDKの自動リトライも無効にしてあり、失敗直後は一定時間ボタンが押せなくなるため、無料枠を連打で使い切ることはありません。
- Google検索グラウンディングにも別枠の上限があります。足りない場合は Google AI Studio で課金（Billing）を有効にしてください。
- 無料枠では、送った内容がGoogleのサービス改善に使われる場合があります（料金ページの記載を確認してください）。為替データとニュースだけなので通常は問題ありませんが、気になる場合は有料枠にしてください。

### モデルについて（重要）
- 使うモデルは `GEMINI_MODEL` で決まります（未設定時 `gemini-4-hydrogen`）。**指定したモデルだけを使い、別モデルへの自動切替はしません。**
- 値には **モデルIDだけ** を書きます（例：`gemini-4-hydrogen`）。引用符や `models/`・`google/` が付いていても自動で取り除きます。
- Gemini 3 以降（`gemini-4-hydrogen` など）は「Google検索」と「JSONスキーマ指定」を同じ呼び出しで使えるので、1回の呼び出しで分析します。2.x 系を指定した場合は、プロンプトでJSONを指示して1回で取得します（`GEMINI_JSON_MODE=auto` が自動で選びます）。

### 404（モデルが見つからない）が出るとき
エラーメッセージに「送信したモデル名」「GEMINI_MODEL の生の値」「アプリの版（v0.5.0 など）」が表示されます。順に確認してください。
1. **アプリの版**：メッセージに `アプリ v0.5.0` 以上が出ていなければ、古い版がデプロイされています（→ 6章のフォルダの入れ子を確認）。
2. **Redeploy したか**：Vercel の環境変数は、変更後に **Deployments → 最新の … → Redeploy** するまで反映されません。
3. **Environment の種類**：`GEMINI_MODEL` を **Production** にもチェックして保存したか（Preview だけだと本番URLには反映されない）。
4. **送信したモデル名の綴り**：`gemini-4-hydrogen` と完全一致しているか（全角文字・余分な文字がないか）。
5. **そのAPIキーで使えるモデルか**：Google AI Studio のモデル選択欄に表示されるか。

### 429（利用上限）が出るとき
エラーのトーストに、どの上限に当たったか（1分あたり／1日あたり／入力トークン／Google検索グラウンディング）、上限値、モデル名が表示されます。
- **画面の一番下が `アプリ v0.5.2` 以上か** をまず確認してください。古い版は1回の更新で2回以上呼び、SDKの自動リトライもあるため、無料枠（例：5 RPM）をすぐ使い切ります。
- **上限値 0／モデル名が別のモデル**：そのモデルはこのキーの無料枠では使えません。`GEMINI_MODEL` を Rate limits 画面で上限が0でないモデル（例：`gemini-4-hydrogen`）にして Redeploy。
- **Google検索グラウンディングの上限（または種類が返されない）**：無料枠では検索グラウンディングが使えないモデルがあります（Googleの料金表では一部モデルの無料枠で「Not available」）。`GEMINI_GROUNDING=off` にして Redeploy すると、検索なしで分析します（指標の時刻は外部検索 `SEARCH_API_KEY` を設定していればそこから、なければ「要確認」）。
- **1分あたり**：トーストに出る秒数（ボタンにも「再実行まで N秒」）待てば再実行できます。
- **1日あたり**：米国太平洋時間0時（日本時間17時）にリセット。
- Vercel の **Logs** で `[analyze] 429 detail` を検索すると、Googleが返した上限の詳細（quotaId など）を確認できます。

---

## 2. 為替データ・ニュース検索のキー（README の「APIキーの取得」も参照）

| 変数 | 必須 | 取得先 |
| --- | --- | --- |
| `FX_DATA_API_KEY` | 必須（`FX_DATA_PROVIDER=yahoo` のときは不要） | https://twelvedata.com/register（無料・カード不要） |
| `SEARCH_API_KEY` | 任意 | https://app.tavily.com（無料・カード不要）。Google検索グラウンディングの補完 |

---

## 3. ローカルで確認する

```bash
npm install
cp .env.example .env.local      # GEMINI_API_KEY・FX_DATA_API_KEY・APP_PASSCODE を記入
npm run build                   # 型エラー・ビルドエラーがないことを確認
npm start                       # http://localhost:3000
APP_PASSCODE=（設定した値） npm run test:api   # 別ターミナルで API の動作確認（Gemini を1回呼びます）
```

`test:api` は次を確認します：パスコード不一致で 401 になる → 設定状況 → 分析の進捗 → 返ってきたJSONの形。

> `.env.local` は `.gitignore` で除外済みです（`git status` に出てこないことを確認してから push してください）。

---

## 4. Vercel にデプロイする

1. GitHub に新しい **Private** リポジトリを作り、プロジェクトを push
   ```bash
   git init && git add . && git commit -m "first commit"
   git branch -M main
   git remote add origin https://github.com/<you>/usdjpy-scalp-pwa.git
   git push -u origin main
   ```
2. https://vercel.com/new → リポジトリを **Import**（Framework Preset は自動で Next.js）
3. **Environment Variables** に次を登録（Production / Preview 両方にチェック）

   | Name | 値の例 | 備考 |
   | --- | --- | --- |
   | `GEMINI_API_KEY` | `AIza...` | 必須 |
   | `GEMINI_MODEL` | `gemini-4-hydrogen` | 省略可（未設定でも `gemini-4-hydrogen`）。**Production にチェック** |
   | `FX_DATA_PROVIDER` | `twelvedata` | 省略可 |
   | `FX_DATA_API_KEY` | （Twelve Data のキー） | 必須 |
   | `FX_DATA_FALLBACK_PROVIDER` | `yahoo` | 任意 |
   | `SEARCH_API_KEY` | （Tavily のキー） | 任意 |
   | `APP_PASSCODE` | 推測されにくい8文字以上 | **公開URLなので必ず設定** |

4. **Deploy** → 発行された `https://xxxx.vercel.app` を開き、パスコード画面が出ることを確認
5. 環境変数（`GEMINI_MODEL` など）をあとから変えたときは **Deployments → 最新の … → Redeploy** しないと反映されません。反映されたかは `BASE_URL=https://xxxx.vercel.app APP_PASSCODE=（値） npm run test:api` の最初に表示される `providers.model`、または画面の「要確認・注意」欄の「分析モデル」で確認できます

### 補足
- Node.js は 22 以上が必要です（`package.json` の `engines` で指定済み。Vercel の **Settings → General → Node.js Version** でも 22.x 以上を選べます）。
- AI分析は（検索込みの1回の呼び出しで）20〜60秒かかることがあります。`/api/analyze` は `maxDuration = 120` 秒に設定済み（プランの上限内で有効）。タイムアウトする場合は `GEMINI_MODEL` に速いモデル（Flash-Lite 系）を指定してください。
- パスコードはブラウザに保存され、APIへはヘッダー `x-app-passcode` で送られます。HTTPS（Vercelは標準でHTTPS）で使ってください。変更したいときは `APP_PASSCODE` を変えて Redeploy すれば、各端末で再入力を求められます。
- 同じIPから1分間に10回パスコードを間違えると、一時的に受け付けなくなります（総当たり対策）。

---

## 5. スマホのホーム画面に追加する

### iPhone（Safari）
1. **Safari** で `https://xxxx.vercel.app` を開く（Chrome など他のブラウザではなく Safari で）
2. パスコードを入力して画面が表示されることを確認
3. 画面下の **共有ボタン**（□に↑のアイコン）をタップ
   - iOS のバージョンや表示設定によっては、まずアドレスバー横の **「…」** をタップしてから **「共有」**
4. 一覧を下にスクロールして **「ホーム画面に追加」**
5. 名前（「スキャル・ナビ」）を確認して **「追加」**
6. ホーム画面のアイコンから起動すると、アドレスバーのない全画面アプリとして開きます

### Android（Chrome）
1. **Chrome** で `https://xxxx.vercel.app` を開く
2. パスコードを入力して画面が表示されることを確認
3. 右上の **︙（メニュー）** → **「アプリをインストール」**（表示されない場合は **「ホーム画面に追加」** → **「インストール」**）
   - 画面下に「インストール」の案内が出た場合はそれをタップしてもOK
4. ホーム画面（またはアプリ一覧）のアイコンから起動

### うまくいかないとき
- **アイコンが表示されない／全画面にならない**：一度ホーム画面のアイコンを削除し、ブラウザでページを再読み込みしてから追加し直す
- **古い画面のまま**：アプリを完全に終了して開き直す（Service Worker が新しい版に切り替わります）
- **パスコード画面が毎回出る**：プライベートブラウズでは保存できません。通常モードで開いてください
- **「更新できませんでした」**：トーストの理由を確認（キー未設定・上限到達など）。前回の分析は表示されたままです

---

## 6. ビルドが型エラーで失敗するとき（フォルダの入れ子）

### 症状
```
./usdjpy-scalp-pwa/usdjpy-scalp-pwa/src/app/api/analyze/route.ts:6:10
Type error: Module '"@/server/ai/gemini"' has no exported member 'chooseStrategy'.
```
または `npm run build` の最初に `[check-layout] ✗ プロジェクトの中に別のコピーが入っています` と表示される。

### 原因
zip の中身は `usdjpy-scalp-pwa/` フォルダごと入っています。既存のプロジェクトフォルダの**中で**展開すると、`プロジェクト/usdjpy-scalp-pwa/…` という入れ子のコピーができます。
内側（新しい版）のファイルの `@/…` は外側（古い版）の `src/` を参照するため、新しい版にしかない関数（`chooseStrategy` など）が見つからず型エラーになります。
内側を消すだけだと、今度は**古い版がそのままデプロイ**されるので注意してください。

### 直し方（リポジトリのルート＝package.json がある階層で実行）
macOS / Linux / WSL：
```bash
# 1. 最新の zip をプロジェクトの「外」に展開
unzip -o ~/Downloads/usdjpy-scalp-pwa.zip -d /tmp/latest

# 2. ルートを最新版で置き換える（.git・.env.local・.vercel・node_modules は残す）
#    ※ --delete は最新版に無いファイルを消します（入れ子フォルダもここで消える）。自分で追加したファイルがあれば先に退避
rsync -a --delete --exclude .git --exclude .env.local --exclude .vercel --exclude node_modules /tmp/latest/usdjpy-scalp-pwa/ ./

# 3. 確認してから push
npm install && npm run build
git add -A && git commit -m "Replace with latest version and remove nested copy" && git push
```

Windows（エクスプローラー）：
1. zip をデスクトップなど**プロジェクトの外**に展開
2. 展開された `usdjpy-scalp-pwa` フォルダの**中身**（`src`、`package.json` など）を全選択し、プロジェクトのルートに貼り付けて「上書き」
3. プロジェクトの中にある `usdjpy-scalp-pwa` フォルダを削除
4. `npm run build` で確認して commit・push

### どの版が動いているかの確認
- **画面の一番下**（振り返り＆メモの下までスクロール）に `アプリ v0.5.1` と常に表示されます。
- 更新に失敗したときのトーストの見出しにも `サーバー v0.5.1` と表示されます。
- Vercel の **Deployments → 該当デプロイ → Build Logs** に `[check-layout] ビルド対象: …（usdjpy-scalp-pwa v0.5.1）` という行が出ます。この行が無ければ、Vercel は新しい版のフォルダをビルドしていません。
- GitHub で、Vercel の Root Directory に当たるフォルダの `package.json` を開き、`"version": "0.5.1"` になっているか確認します。

### Vercel 側の確認
**Settings → General → Root Directory** が、`package.json` のある階層を指しているか確認します（リポジトリ直下に置いたなら空欄のまま）。

> 再発防止：`tsconfig.json` は `src/` だけを型チェックする設定にしてあり、`npm run build` の直前に入れ子のコピーを検出する `scripts/check-layout.mjs` が自動で走ります。

---

## 7. セキュリティのチェックリスト
- [ ] `.env.local` を Git に含めていない（`.gitignore` 済み）
- [ ] キーに `NEXT_PUBLIC_` を付けていない
- [ ] Vercel に `APP_PASSCODE` を設定した
- [ ] GitHub リポジトリは Private
- [ ] Google AI Studio で使用量を時々確認（想定外の利用がないか）
