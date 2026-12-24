# テストの共通の検査・補助・設定の仕様

目的: E2E・単体・結合テストの、共通の検査（レイアウト・スクリーンショット・動画・カバレッジ）・補助（`tests/e2e/support/`・`tests/support/`）・合成データと設定の仕様を示す。

E2E の共通の検査（レイアウト・スクリーンショット・動画）と、カバレッジの仕様。値は、コード（`tests/e2e/support/viewpoint-scenarios.ts`、`tests/e2e/support/app.ts`、`tests/e2e/support/e2e-options.ts`、`playwright.config.ts`、`vitest.config.ts`）を正とする。

## expectCleanLayout（レイアウトの検査）

- 定義: `tests/e2e/support/viewpoint-scenarios.ts` の `expectCleanLayout(page)`。E2E のテストは、これを直接は呼ばず、`shot` の中で呼ぶ（テストコードの中で、`expectCleanLayout` を直接呼ぶ箇所は、定義以外にない）。
- 実行: 最初に `waitForDrawerSettled(page)` を呼び、観点の詳細のドロワー（`data-testid="viewpoint-drawer"`）のスライドインが終わるのを待つ（ドロワーがなければ、すぐ戻る）。そのあと、ページ内（`page.evaluate`）で、次の問題（下の 7 種）を集め、問題の配列が空であることを `expect(problems, 'レイアウトの問題').toEqual([])` で確認する。問題があれば、テストが失敗する。

| 検査                 | 内容（種別名）       | 判定                                                                                                                              |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 横スクロール         | `horizontal-scroll`  | `document.documentElement` の `scrollWidth` が `clientWidth + 1` を超える                                                         |
| 表示領域のはみ出し   | `out-of-viewport`    | 下のグループの要素の左端が -1px より左、または右端が `clientWidth + 1` より右                                                     |
| 要素の重なり         | `overlap`            | 同じグループの2つの要素の矩形が、幅・高さともに 1px を超えて重なる（幅・高さが 0 の要素と `visibility: hidden` の要素は、対象外） |
| 文字のあふれ         | `clipped-text`       | 下のグループの要素の `scrollWidth` が `clientWidth + 1` を超える（表示されている要素のみ）                                        |
| カードの高さの不揃い | `uneven-card-height` | `.viewpoint-card` のうち、上端の差が 2px 未満（同じ行）のカードの高さの差が 2px を超える                                          |
| ページ下の余計な空白 | `extra-bottom-space` | 文書の高さ（`scrollHeight`）が、見える要素の下端より 64px を超えて大きい（見えない要素が、文書の高さを伸ばしている。画面に収まる〔スクロールしない〕ページは対象外） |
| 表の列の潰れ         | `squeezed-cell`      | 3 文字以上の文字を持つ `td`・`th` の内容の幅（`clientWidth` から左右の padding を除いた幅）が、文字サイズの 2 倍より小さい（文字が 1 字ずつ縦に折り返される） |

- 重なり・はみ出しを調べる要素のグループ（`NO_OVERLAP_SELECTORS`）: `.viewpoint-card`、`.current-card`、`.summary li`、`.panel`、`.horizon-card`、`.feedback-card`、`.trend-metric`、`.score-table tr`、`.app-header-row > *`、`.filter-bar .field`、`.form-grid .field`、`.queue-counts li`、`.source-card`、`.criterion-card`、`.related-statuses li`、`.dialog`、`.login-page > *`、`.login-form > *`。重なりは、グループの内の要素どうしを比べる（グループをまたいだ比較はしない）。
- 文字のあふれを調べる要素（`NO_CLIP_SELECTORS`）: `h1`、`h2`、`h3`、`.status-badge`、`button`、`.tag`、`.summary li`、`.status-segment`。
- 画面の幅: 検査は、その時点のビューポートで行う。既定は 1280x720（`playwright.config.ts` の `projects`）。テストが `page.setViewportSize` で 768px・375px などへ変えた後に `shot` を呼べば、その幅で検査される。

## shot（名前つきのスクリーンショット）

- 定義: `shot(page, testInfo, name)`（`viewpoint-scenarios.ts`）。動作は次の順。
  1. `expectCleanLayout(page)`。問題があれば、ここでテストが失敗する。
  2. `testInfo.outputPath('<name>.png')` に、ページ全体（`fullPage: true`）のスクリーンショットを保存する。
  3. `testInfo.attach(name, { path, contentType: 'image/png' })` で、レポートに添付する。
- 呼び出し: 各テストが、画面の要所（例: `shot(page, testInfo, 'dashboard-mixed')`）で呼ぶ。各テストの詳細（[e2e/](./e2e/)）の「レイアウトの検査あり（shot: 名前）」が、その呼び出しを指す。
- 目視: スクリーンショットは、人が目視して、余計な隙間・要素の重なり・偏りがないことを確認するためのもの。機械的な検査（expectCleanLayout）は、その補助。

## 動画（video）

- `playwright.config.ts` の `use.video` は、既定で `'off'`（撮影しない）。環境変数 `E2E_VIDEO=1`（`tests/e2e/support/e2e-options.ts` の `E2E_VIDEO`）のときだけ、`{ mode: 'on', size: { width: 1280, height: 720 } }` で、すべてのテストを撮影する。
- 複数の利用者のテストは、`newUserSession(browser, testInfo, label)`（`tests/e2e/support/app.ts`）で、利用者 B のブラウザのコンテキストを別に作る。このコンテキストは、`E2E_VIDEO=1` のときだけ、`recordVideo: { dir: testInfo.outputPath('video-<label>'), size: { width: 1280, height: 720 } }` で、コンテキストごとに動画を記録する。ビューポートは 1280x720、`locale` は `ja-JP`、`timezoneId` は `Asia/Tokyo`。
- 出力先は、`outputDir: './test-result/e2e'`（テストごとのフォルダ。環境変数 `E2E_PORT_OFFSET` を指定したインスタンスは、`./test-result/e2e-<ずらした値>`）。

## スクリーンショット・トレース・レポートの設定

| 項目                            | 設定（`playwright.config.ts`）                                                                                                                                                                         | 内容                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `use.screenshot`                | `'on'`                                                                                                                                                                                                 | 各テストの終了時に、自動でスクリーンショットを撮る（`shot` の名前つきの撮影とは別） |
| `use.trace`                     | `'retain-on-failure'`                                                                                                                                                                                  | 失敗したテストのトレースのみ残す                                                      |
| `use.locale` / `use.timezoneId` | `ja-JP` / `Asia/Tokyo`                                                                                                                                                                                 |                                                                                       |
| `use.baseURL`                   | `http://127.0.0.1:5173`                                                                                                                                                                                | フロントエンド（本番ビルドを `vite preview`）。バックエンドは 8787。`E2E_PORT_OFFSET` で、両方をずらす |
| `projects`                      | `chromium` のみ（Desktop Chrome、viewport 1280x720）                                                                                                                                                   |                                                                                       |
| `fullyParallel` / `workers`     | `false` / `1`                                                                                                                                                                                          | バックエンドのデータを共有するため、順次実行                                          |
| `outputDir`                     | `./test-result/e2e`                                                                                                                                                                                    | 動画・スクリーンショット・トレース。実行のたびに消去される                            |
| `reporter`                      | `list` と `html`（`./test-result/playwright-report`。`E2E_PORT_OFFSET` を指定したインスタンスは、`./test-result/playwright-report-<ずらした値>`。`open: 'never'`）                                                                                                                                 |                                                                                       |
| `webServer`                     | バックエンド（`node --disable-warning=ExperimentalWarning src/backend/runtime/main.ts`。`timeout: 60000`）と、フロントエンド（`vite build` → `vite preview`。`E2E_DEV_SERVER=1` なら Vite の開発サーバー。`E2E_FRONTEND_DIST` があれば、ビルドしない。`timeout: 300000`）。どちらも `reuseExistingServer: false` | 環境変数は、下の「playwright.config.ts（E2E）」の表                                                                      |

## カバレッジ

- 計測: Vitest の v8。対象は `src/**/*.{ts,tsx}` と `infra/lib/**/*.ts`。除外は、`src/**/*.d.ts`、`src/frontend/main.tsx`、`src/backend/runtime/main.ts`・`data-backup-main.ts`・`initial-user-main.ts`・`demo-data-main.ts`、`src/frontend/vite.config.ts`（型定義のみ、ロジックを持たない起動のみのエントリ、ビルド設定）。レポートは `./test-result/coverage`（`text-summary`・`html`・`lcov`・`json-summary`）。
- しきい値（`vitest.config.ts`）: 行・分岐・関数・文のすべてで 95%（test-policy.md）。下回ると `vitest run --coverage` が失敗する。
- 計測の対象は、単体・結合（Vitest）のみ。E2E のカバレッジは、計測していない（[test-policy.md](../test-policy.md)）。

## E2E の補助（tests/e2e/support/）

シナリオテスト（`scenario-*.ts`）と UC ごとの E2E が使う補助。ファイル冒頭のコメントの方針: 値は、docs の判断基準・仕様から手計算で選ぶ。評価のコードを呼び出して、期待値を作らない。

### 共通のダミーの値

| 項目                             | 値                                                                                                                                                                                          | 定義                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 初期ユーザー（利用者 A）         | userId `e2e-user`、userName `E2Eテスト用ユーザー`、password `Dummy-Passw0rd-e2e`。ロールは `admin`（playwright.config.ts の `INITIAL_USER_ROLE`）                                          | `e2e-user.ts` の `E2E_USER`                  |
| 利用者 B                         | userId `e2e-user-b`、userName `E2E利用者B`、password `Dummy-Passw0rd-b1`、role `admin`                                                                                                     | `app.ts` の `USER_B`                         |
| 一般ユーザー                     | userId `e2e-general`、userName `E2E一般ユーザー`、password `Dummy-Passw0rd-g1`、role `general`（手動入力のみ。ロールの権限の確認用）                                                         | `app.ts` の `GENERAL`                        |
| 閲覧者                           | userId `e2e-viewer`、userName `E2E閲覧者`、password `Dummy-Passw0rd-v1`、role `viewer`                                                                                                      | `app.ts` の `VIEWER`                         |
| ロール定義（JSON）               | 既定の 2 ロール（`DEFAULT_ROLE_CONFIG`）: `admin`＝名称「管理者」、権限は `PERMISSIONS`（全権限）。`general`＝名称「一般」、権限は `manual-entry:write` のみ。参照のみの確認用に、`viewer`＝名称「閲覧者」、権限は `equipment:view-all`（全設備の閲覧）・`ingestion:read` のみ                           | `e2e-user.ts` の `E2E_ROLE_DEFINITIONS_JSON` |
| 固定する現在時刻 `NOW`           | `2026-10-09T03:00:00.000Z`（2026-10-09 12:00 JST）                                                                                                                                          | `viewpoint-scenarios.ts`                     |
| 設備の識別子                     | ハウス `HOUSE-01`、ロボット `ROBOT-01`、環境センサー `SENSOR-01`（デモの設備）。`app.ts` では `HOUSE_ID`・`ROBOT_ID`・`SENSOR_ID`、`viewpoint-scenarios.ts` では `HOUSE`・`ROBOT`・`SENSOR` |                                              |
| ファイル内の設備の識別子         | ロボット `ROBOT-SAMPLE-01`（`ROBOT_EXTERNAL_ID`）、センサー `SENSOR-SAMPLE-01`（`SENSOR_EXTERNAL_ID`）                                                                                      | `app.ts`                                     |
| Web Push の購読の宛先            | `https://push.example.invalid/e2e/<device>`（`device` 既定 `device-1`）                                                                                                                     | `push.ts`                                    |

### app.ts（UC-04 以降の共通部分）

| 名称                                                                                               | 種別     | 役割・主な引数・動作                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOUSE_ID`、`ROBOT_ID`、`SENSOR_ID`、`ROBOT_EXTERNAL_ID`、`SENSOR_EXTERNAL_ID` | 定数 | 上の表のとおり |
| `E2eUser`（型）、`USER_B`、`GENERAL`、`VIEWER` | 型・定数 | ダミー利用者（`userId`・`userName`・`password`・`role: 'admin' \| 'general' \| 'viewer'`） |
| `accessToken(request, user = E2E_USER)` | 関数 | `POST /api/v1/auth/login` に `{userId, password}` を送り、応答が成功（`ok`）であることを確認して、アクセストークンを返す。リクエストの文脈と利用者ごとに、メモリ（WeakMap）へ保持して使い回す |
| `api(request, method, path, body?, headers = {})` | 関数 | E2E の利用者（A）の Bearer トークンで `/api/v1<path>` を呼ぶ（method は GET・POST・PUT・DELETE）。`headers` は、Authorization に足す追加のヘッダー。応答が 401 のときは、トークンのキャッシュを消して、ログインし直して、もう一度呼ぶ（サーバーの時計を進めるとトークンの期限が切れるため）。応答はそのまま返す |
| `apiOk(request, method, path, body?)` | 関数 | `api` を呼び、2xx（`ok`）を確認して、JSON の本文を返す（204 なら undefined） |
| `setEquipmentInterval(request, equipmentId, intervalMinutes)` | 関数 | `GET /equipment` で設備の項目を読み、取得間隔（`intervalMinutes`）だけを変えて、`PUT /equipment/<equipmentId>` で送る（設備がなければ例外） |
| `runJob(request, jobId)` | 関数 | `POST /dev/jobs/<JB-01〜JB-05>/run`（本文 `{}`）。JB-01＝取り込み、JB-02＝評価、JB-03＝連携、JB-04＝通知の作成・配信、JB-05＝設備のデータの削除（functional-specification.md の定義） |
| `finishEquipmentDeletions(request)` | 関数 | 削除した設備のデータの削除を完了させる。JB-05 を実行し、時計を 7 分進め（ジョブのロックの期限 6 分のあと）、JB-05 をもう一度実行する（1 回目でデータを削除し、2 回目で設備の記録を消す） |
| `setMock(request, target, mode)` | 関数 | `PUT /dev/mocks/<federation \| web-push>`（本文 `{mode}`。mode は UP・DOWN・SLOW・REJECT）。ファイルサーバーの状態は、`setFileServerMode`（`http-files.ts`）で切り替える |
| `advanceMinutes(request, minutes)` | 関数 | `POST /dev/clock/advance`（本文 `{minutes}`）。サーバーの固定した時計を進める |
| `settlePassword(request, user)` | 関数 | 管理者が決めたパスワードの変更を済ませた状態にする。ログインし、`POST /api/v1/auth/password` でパスワードを、一度、別のもの（`<password>x`）に変え、元のパスワードに戻す（管理者が決めたパスワードは一時のもので、変更するまで、ほかの操作ができないため。新しいパスワードは、現在と同じにできない） |
| `addUser(request, user)` | 関数 | `addUserWithTemporaryPassword` で利用者を追加した後、`settlePassword` を呼ぶ。終わると、パスワードの変更が必要な旨は外れ、パスワードは `user.password` |
| `addUserWithTemporaryPassword(request, user)` | 関数 | `POST /users`（`userId`・`userName`・`password`・`role`）。ユーザー管理の API で、利用者を追加する。パスワードは、管理者が決めた一時のもの（最初のログインで、変更が必要） |
| `defaultEntryEquipmentId(category)` | 関数 | 手動入力の対象の設備の既定。`ENVIRONMENT`＝`SENSOR-01`、`SATISFACTION`＝`HOUSE-01`、それ以外＝`ROBOT-01` |
| `addEntry(request, input)` | 関数 | `POST /manual-entries`（`equipmentId`〔省略は `defaultEntryEquipmentId(category)`〕、`category`、`observedAt`、`items`〔項目 → 数値〕、`note?`）。手動入力を API で登録し、`{ entry: { entryId } }` を返す |
| `addEntryAs(request, user, input)` | 関数 | `addEntry` と同じ `POST /manual-entries`（`input` は `equipmentId?`・`category`・`observedAt`・`items`）を、指定した利用者のトークン（`accessToken(request, user)`）で呼び、成功を確認する（入力者が複数の前提のデータの用意） |
| `robotJson(record)` | 関数 | ロボットの JSON 文字列（その時点のスナップショット 1 つ。設備の識別子・記録の配列は持たない。設備は、設備のファイルのパスで決まる）。`record` は `{hoursAgo, fields}`。`timestamp` は `NOW` から `hoursAgo` 時間前の ISO 文字列で、`fields` の項目（harvestCount など）を展開する |
| `sensorJson(row)` | 関数 | 環境センサーの JSON 文字列（その時点のスナップショット 1 つ。項目 `timestamp`・`temperature`・`humidity`・`illuminance`・`co2`）。`row` は `{hoursAgo, temperature, humidity, illuminance, co2}`（`NOW` から hoursAgo 時間前）。値の空の文字列は欠損（null）、数値の文字列は数値、数値でない文字列はそのまま |
| `prepareApp(request, options = {})` | 関数 | `prepare(request, options)` を呼ぶ。`prepare` は、呼ぶたびに、`preparedEpoch()` の値を増やし、`POST /dev/reset`（`options.equipment === false` なら seed `NONE`、それ以外は `EQUIPMENT`＝デモの設備のみ。本文の `equipmentCreatedAt` に、`options.equipmentRegisteredAt`（既定は固定する現在時刻＝登録直後）を渡す。データ活用度合いは、登録日時から数える。登録直後は、観測値がなければ不明。基準の長さが経ったあとは、0% の異常。`seed` は、投入するデータの最も早い計測日時まで、設備の登録日時を早める）の後、`PUT /dev/clock`（`at` は `options.now` か `NOW`、mode `FREEZE`）で時計を固定する。HTTP のテスト用ファイルサーバーは、`placeFile` などが、必要になったときに、空にして接続する（`http-files.ts`）。テストの最初に呼ぶ |
| `alignBrowserClock(page, at = NOW)` | 関数 | `page.clock.setFixedTime(at)`。ブラウザの時計を、サーバーの固定した時計に合わせる |
| `newUserSession(browser, testInfo, label)` | 関数 | 新しいブラウザのコンテキスト（`recordVideo` は、`E2E_VIDEO=1` のときだけ、`testInfo.outputPath('video-<label>')`、size 1280x720。viewport 1280x720、locale `ja-JP`、timezone `Asia/Tokyo`）を作り、ページを開き、`alignBrowserClock` を呼ぶ。`{context, page}` を返す。複数の利用者のシナリオで、利用者 B のブラウザとして使う |
| `openAs(page, path, user = E2E_USER)` | 関数 | `page.goto(path)`。ユーザー ID の入力欄（ラベル「ユーザーID」）かバナー（banner ロール）のどちらかが現れるまで待ち、入力欄が見えていれば `loginViaUi(page, user.password, user.userId)` でログインする。最後に、バナーが表示されることを確認する（すでにログイン済みならそのまま） |
| `goToMenu(page, name)` | 関数 | ボタン「メニューの開閉」の `aria-expanded` が `false`（メニューが閉じている）なら、そのボタンを押して開く。そのあと、ナビゲーション「メニュー」の中の、名前が `name` に完全一致するリンクをクリックする |
| `openUserMenu(page)` | 関数 | ヘッダー（banner）の、名前が「ログイン中のユーザー」で始まるボタンを押し、メニュー（`menu` ロール、名前「ユーザー」）が表示されることを確認して、そのメニューを返す |
| `goToUserMenu(page, name)` | 関数 | `openUserMenu` で開き、名前が `name` に完全一致するメニュー項目（`menuitem`）をクリックする |
| `logout(page)` | 関数 | `goToUserMenu(page, 'ログアウト')` |
| `goToNotifications(page)` | 関数 | ヘッダーの、名前が「未読の通知」で始まるリンクをクリックする（通知の一覧は、メニューでなく、ヘッダーの通知のアイコンから開く） |
| `showAllNotifications(page)` | 関数 | 通知の一覧で、「既読状態」を「すべて」（`ALL`）にし、URL が `readState=ALL` を含むことを確認する（既読状態の既定は「未読」のため、既読の通知を確かめるときに使う） |
| `unreadBadge(page)`                                                                                | 関数     | ヘッダーの未読件数（`data-testid="unread-count"`）                                                                                                                                                                                                                                                  |
| `unreadBadgeCount(page)` | 関数 | ヘッダーの未読件数を数で返す。件数が分かる（バッジが「—」でなくなる）まで待つ |
| `confirmDialog(page, confirmLabel)`                                                                | 関数     | 確認ダイアログ（`confirm-dialog`）が表示されることを確認し、名前が `confirmLabel` に完全一致するボタンを押し、ダイアログが消えることを確認する                                                                                                                                                      |
| `jstInput(iso)`                                                                                    | 関数     | ISO 日時を、日本時間の `datetime-local` の入力値（`YYYY-MM-DDTHH:mm`）へ変換する                                                                                                                                                                                                                    |

### http-files.ts（取り込みの HTTP のテスト用ファイルサーバーの補助）

取り込み（JB-01）の HTTP アダプタが接続する先を、テストのプロセスの中（127.0.0.1。空きポート。`tests/support/http-file-server.ts`）に立てる。サーバーは、ワーカーごとに 1 つ。バックエンドは、別のプロセス（`HTTP_FILE_SOURCE_ALLOW_PRIVATE=true`）で、そのサーバーに接続する。接続は、設備ごと。HTTP は、1 設備 = 1 ファイル。

- このファイルの関数は、呼ばれた時点で、前回の `prepare` のあとに設定していなければ、サーバーを空にする（ファイル・リクエストの記録・停止などの状態を消す）。
- `prepare`（`/dev/reset`）は、設備ごとの接続を消すため、設備ごとの接続は、`prepare` の回（`preparedEpoch()`）ごとに、保存し直す。

| 名称 | 種別 | 役割・主な引数・動作 |
| ---- | ---- | -------------------- |
| `FileSourceId` | 型 | `'robot'` \| `'environment-sensor'`（取り込み元。ロボットは設備の種別 `ROBOT`、環境センサーは `SENSOR`） |
| `PlaceOptions` | 型 | `equipmentId`（置く先の設備。省略は、その種別の、最初の設備〔設備 ID の順〕）、`modifiedAt`（`Last-Modified`。秒の精度。省略は、置いた時刻）、`omitLastModified`（`Last-Modified` を返さない）、`reassign`（設備が別のパスを持つとき、エラーにせず、このパスに付け替える） |
| `saveEquipmentConnection(request, equipmentId, port)` | 関数 | `PUT /ingestion/equipment/<equipmentId>/connection`（本文 `{ connection: { type: 'HTTP', protocol: 'HTTP', host: '127.0.0.1', port, authMethod: 'NONE' } }`）で、設備の接続を保存する。別のサーバー（ポート）に向ける設備の用意にも使う |
| `removeEquipmentConnection(request, equipmentId)` | 関数 | `DELETE /ingestion/equipment/<equipmentId>/connection`。設備の接続を削除する（この回は、その設備の接続を、保存し直さない） |
| `assignFilePath(request, equipmentId, path)` | 関数 | `PUT /equipment/<equipmentId>` で、設備の `sourceFilePath` だけを変える（設備の現在の値を読み、パスだけを変えて送る。設備がなければ例外） |
| `placeFile(request, sourceId, name, content, options = {})` | 関数 | 任意の内容のファイルを、HTTP のテスト用サーバーの `/<sourceId>/<name>` に置く。その種別の設備（`options.equipmentId` 省略は、設備 ID の最初）の `sourceFilePath` を、そのパスにし、その設備の接続（HTTP・127.0.0.1・サーバーのポート・認証なし）を保存する（その回に保存していなければ）。設備が、別の名前のファイルのパスを持つ（仮のパスを除く）ときは、エラー（`options.reassign: true` で、付け替える）。その種別の設備がなければ、例外 |
| `placeFixture(request, sourceId, fixture, options = {})` | 関数 | `tests/fixtures/file-server/<fixture>` を、`placeFile` で置く。ファイル名は、`options.asName`、なければ fixture の最後の要素。`options` は、`PlaceOptions` と `asName` |
| `assignPlaceholderPaths(request)` | 関数 | ファイルのパスを持たないロボット・センサーに、仮のパス（`/<取り込み元>/not-placed-<設備 ID>.json`。ファイルは置かない）を割り当てる。ファイルのパスを持つ設備は、すべて、このサーバーに接続する |
| `setFileServerMode(request, mode, delayMs?)` | 関数 | ファイルサーバーの状態を切り替える。mode は `UP`（通常）・`DOWN`（接続を切る）・`SLOW`（`delayMs` ミリ秒、応答を遅らせる）・`REJECT`（503）。`UP` 以外では、先に `assignPlaceholderPaths` を呼ぶ（取得の対象にするため） |
| `fileServerRequests()` | 関数 | サーバーが受け取ったリクエスト（`HEAD`・`GET`。停止中のものも含む）の `{method, path}` の配列 |

### e2e-user.ts

| 名称                        | 内容                                                        |
| --------------------------- | ----------------------------------------------------------- |
| `E2E_USER`                  | 上の「共通のダミーの値」のとおり（`as const`）              |
| `E2E_ROLE_DEFINITIONS_JSON` | 上のとおり（`admin`・`general`・`viewer` のロール定義の JSON 文字列） |

### entry.ts（手動入力 SC-06 の画面操作の補助）

| 名称                                                 | 役割・主な引数                                                                                                                                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EntryFormValues`（型） | `equipment`（設備 ID。例 ROBOT-01）、`category`（カテゴリのコード。例 FAILURE）、`observedAt`（日本時間。`2026-10-09T11:00` の形式）、`items`（項目の表示名（単位を除く）→ 入力文字列）、`stars`（スターで選ぶ項目〔満足度〕の表示名 → スターの数 1〜5）、`note` |
| `SATISFACTION_LABELS`（定数） | 満足度の項目の表示名（例: `満足度（収穫精度）`）。9 観点の表示順 |
| `allSatisfactionStars(stars, overrides = {})` | 満足度の 9 観点すべての、スターの数（既定は `stars`。`overrides` で、表示名ごとに変える） |
| `satisfactionApiItems(stars, overrides = {})` | 満足度の入力の API の本文の項目（`satisfaction.<観点>`。9 観点すべて）。観点ごとの値は、`overrides`（観点の識別子 → スター）で変える |
| `starGroup(form, label)` | `form` の `entry-items` の中の、名前が `label` の `radiogroup`（スターのグループ） |
| `mainArea(page)` | 本文（main ロール）。ヘッダーの設備の選択と区別するために使う |
| `fillEntryForm(page, values, form = mainArea(page))` | 指定した項目だけ入力する。ラベル「対象の設備」「カテゴリ」（`selectOption`）、「計測日時（日本時間）」（`fill`）、`entry-items` の中の、名前が項目名の `textbox`（`fill`）、`stars` は `entry-items` の中の、名前が項目名の `radiogroup` の `label.star` の n 番目（n はスターの数）をクリック、「備考（所感・補足情報）」（`fill`） |
| `saveEntry(page)` | 本文の中の「保存する」ボタンを押す |
| `fieldError(page, name, scope = mainArea(page))` | `[data-field="<name>"] .field-error`（例: `equipmentId`、`items.failureCount`） |
| `expectRelatedStatus(page, viewpointId, status, scope = 'period')` | `related-<viewpointId>` の行が表示され、`related-<scope>-<viewpointId>`（`scope` は `period`＝期間の評価〔既定〕・`current`＝現在〔短期の評価〕）の `.status-badge` が status を含むことを確認する |

### pages.ts（画面の操作・検査の共通部分）

| 名称 | 役割・主な引数 |
| ---- | -------------- |
| `locatorOf(testId)` | テスト ID から、要素を引く関数を作る（例: `const rows = locatorOf('user-row')` → `rows(page)`） |
| `rowBy(testId, attribute)` | 一覧の行のうち、属性（例: `data-user-id`）の値が一致する行を引く関数を作る |
| `dashboardCard(page, viewpointId)` | ダッシュボードの「期間の評価」のカード（`period-<観点>`。10 観点すべてにある） |
| `dashboardPeriod(page, viewpointId)` | `dashboardCard` と同じ（`period-<観点>`） |
| `dashboardCurrent(page, viewpointId)` | ダッシュボードの「現在」のカード（`current-<観点>`。短期の評価。重点 2 観点だけにある） |
| `openDashboard(page, query = '', at?)` | ブラウザの時計を `at`（省略は `NOW`）に揃え、ダッシュボードを開く（ログインしていなければログイン）。見出し「ダッシュボード」（level 1）を確認する |
| `openIngestion(page, user?)` | ブラウザの時計を揃え、取り込みの画面を開く。見出しを確認する |
| `itemListQuery(query = '')` | 計測データの一覧の条件に、項目ごとの一覧にする指定を足したクエリ（`?` つき）を返す。`sort` の指定がなければ `category`、`from` がなければ `2026-09-10`、`to` がなければ `2026-10-09` を足す |
| `openObservationsPage(page, query = '')` | 計測データの画面を、項目ごとの一覧（`itemListQuery` の指定。並べ替え「カテゴリ」）で開く（`page.goto`。クエリは `?` つき）。見出し「計測データ」を確認する |
| `openMeasurementsPage(page, query = '')` | 計測データの画面を、1 回の計測ごとの一覧（日時順。既定）で開く（`page.goto('/observations' + query)`）。見出し「計測データ」を確認する |
| `expectNoHorizontalScroll(page)` | ページに横スクロールが出ない（`scrollWidth <= innerWidth`） |
| `expectHeaderIntact(page)` | ヘッダー（☰・タイトル・通知・ユーザー。`.app-header-row > *`）の各要素が、ページの幅の中に収まる（左端が 0 以上、右端がビューポートの幅以下） |
| `expectEquipmentFieldIntact(page)` | 画面の中の「対象の設備」の選択のラベル（`.equipment-field > span`）が潰れず（高さが 30px 未満）、選択欄（`.equipment-field select`）がページの幅に収まる |
| `userLabelText(user)` | 入力者・変更者の表示（「ユーザー名（ID）」）の文字列。括弧で閉じるため、`e2e-user` が `e2e-user-b` に一致しない |

### helpers.ts

| 名称                                                                       | 役割・主な引数                                                                                           |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `loginViaUi(page, password = E2E_USER.password, userId = E2E_USER.userId)` | ラベル「ユーザーID」「パスワード」に入力し、「ログイン」ボタンを押す（ログイン画面が表示されていること） |
| `changePasswordViaUi(page, currentPassword, newPassword)` | パスワードの変更の画面で、ラベル「現在のパスワード」「新しいパスワード」「新しいパスワード（確認）」に入力し、「パスワードを変更する」ボタンを押す（確認には、新しいパスワードと同じ値を入れる） |
| `gotoAuthenticated(page, path)` | `page.goto(path)`。ログイン画面へ誘導されたときだけ、E2E_USER でログインする |
| `resetBackend(request, seed: 'NONE' \| 'DEMO')` | E2E_USER でログインし、`POST /api/v1/dev/reset`（`{seed}`）を呼び、応答が 204 であることを確認する |
| `expandPanel(page, testId: 'trend')` | 観点の詳細の折りたたみの欄（`trend`＝推移）を開く。すでに開いていれば何もしない（見出し〔summary〕を押して開き、`open` 属性を確認する）。開いた欄の `Locator` を返す |

### ingestion.ts（取り込み SC-11。UC-15、UC-16 の補助）

| 名称                             | 役割・主な引数                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `SourceId`（型）、`SOURCE_NAMES` | `'robot'`＝「ロボットデータ」、`'environment-sensor'`＝「環境センサーデータ」 |
| `sourceCard(page, sourceId)` | `source-<sourceId>`（取り込み元のカード） |
| `logRows(page)` | `ingestion-log-row`（取り込みのログの行。新しい順） |
| `federationRows(page)` | `federation-log-row`（連携の結果の行。新しい順） |
| `runNow(page, sourceId)` | カードの「即時取得」ボタンを押し、`result-<sourceId>` が表示されるまで待って、その要素を返す |
| `runIngestionJob(request, sourceId)` | 取り込みを、ジョブの経路（JB-01。通信の上限 30 秒・試行 3 回）で実行する。他方の取り込み元の設備は、自動取り込みを無効にして、対象から外す。この取り込み元の実行の概要（`result`・`filesProcessed`・`recordCount`・`attempts`）を返す |
| `equipmentRow(page, equipmentId)` | 設備ごとの表の行（`equipment-run-<設備 ID>`） |
| `testEquipmentConnection(page, equipmentId)` | 設備ごとの表の接続テストのボタン（`equipment-test-<設備 ID>`）を押し、`equipment-test-result-<設備 ID>` が表示されるまで待って、その要素を返す（結果は設備ごとに残り、再び実行すると置き換わる） |

### notifications.ts（通知 UC-05・10・22・24 の補助）

| 名称                                      | 役割・主な引数                                                                                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ApiNotification`（型） | `notificationId`、`kind`（`STATUS_CHANGE` \| `INGESTION_FAILURE`）、`viewpointId?`、`equipmentId?`、`sourceId?`、`failedEquipmentIds?`・`failedEquipmentCount?`（取り込みの失敗・停止の通知の、失敗した設備と総数）、`status?`、`message`、`createdAt`、`readState`（`UNREAD` \| `READ`）、`memoCount`（通知に付いたメモの件数）、`progress?`（状態変化の通知だけ。`changes`〔`status`・`changedAt` の配列〕と `recovery`〔`recoveredAt`・`elapsedSeconds`。回復がなければ null〕。経過を示せないときは null） |
| `seedAbnormalEnvironment(request)` | `seed(request, environmentData({ temperature: 40 }))`。温度 40℃（異常）の環境の値を入れて評価する（環境適応性（ハウス・センサー）とデータ活用度合い（ハウス）の通知が作られる） |
| `failIngestion(request, sourceIds)` | ファイルサーバーを DOWN にし、各取り込み元へ `POST /ingestion/<sourceId>/run` を呼び、UP に戻す（取り込み失敗の通知を作る） |
| `recoverIngestion(request, sourceIds)` | ファイルサーバーを UP に戻し、指定の取り込み元ごとに `POST /ingestion/<sourceId>/run` を呼ぶ（取り込みを回復させる。同じ失敗が続く間は再通知しないため、次の失敗を新しい出来事として通知させるには、回復の取り込みが要る） |
| `failIngestionRepeatedly(request, count)` | `count` 回、次を繰り返す: ファイルサーバーを DOWN にし、`POST /ingestion/robot/run` を呼び、時計を 61 分進め（抑制の期間 60 分を超える）、`recoverIngestion(request, ['robot'])` で回復させる。最後に UP に戻す（回復のあとの失敗は、新しい出来事として通知されるため、通知が `count` 件作られる） |
| `listNotifications(request, query = '')` | `GET /notifications?limit=100<query>` の `items`（ログイン中の利用者 A の通知。新しい順） |
| `markReadViaApi(request, notificationId)` | `POST /notifications/<id>/read`。応答が 204 であることを確認する |
| `rowCount(page)` | `notification-row` の数 |

### push.ts（Web Push UC-23 の補助）

実際の Push サービス・ブラウザの許可は使えないため、ページの読み込み前に、ブラウザの機能をスタブへ差し替える。サービスワーカーの登録（/sw.js）と、サーバーへの購読の登録・解除・配信の記録は、実際のものを使う。

| 名称                           | 役割・主な引数                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PushStubOptions`（型） | `supported`（既定 true。false なら `PushManager` を undefined にする）、`permission`（初期の許可。既定 `default`。`granted`・`denied` もあり）、`answer`（許可を求められたときの回答。既定 `granted`）、`device`（購読の宛先の識別。既定 `device-1`）、`navigatorOverride`（端末の種類を、`userAgent`・`platform`・`maxTouchPoints`・`standalone?` の差し替えで再現する。省略は、実際のブラウザのまま） |
| `IOS_DEVICES`（定数） | `navigatorOverride` に渡す端末の見本（`iphoneSafari`・`ipadosSafari`・`androidChrome`。`userAgent`・`platform`・`maxTouchPoints`。機種・OS のバージョンはダミー） |
| `stubPush(page, options = {})` | `page.addInitScript` で、`navigatorOverride` があれば、`navigator` の `userAgent`・`platform`・`maxTouchPoints`（・`standalone`）を、getter の値に差し替える。続けて、`window.Notification` を `permission` の getter と `requestPermission`（`answer` を返す）を持つスタブへ差し替える。`supported` なら、`PushManager.prototype.subscribe`（localStorage の `e2e-push-endpoint` に endpoint を保存して、購読オブジェクトを返す）と `getSubscription`（保存があれば購読オブジェクト、なければ null）を差し替える。購読オブジェクトの `unsubscribe` は、保存を消して true を返す。`page.goto` の前に呼ぶ |
| `deliveredPushes(request)` | `GET /dev/mocks/web-push/delivered` の `items`（`notificationId`・`subscriptionId`）。Web Push のダミーが配信した内容 |
| `deliveredTestPushes(request)` | `GET /dev/mocks/web-push/test-delivered` の `items`（`subscriptionId`）。Web Push のダミーが、テスト通知として送った内容（通知の配信の記録には、含まれない） |
| `pushStatus(request)` | `POST /push-subscription/status`（本文なし）（`isAvailable`・`publicKey`・`isSubscribed`・`isInvalidated`）。ログイン中の利用者の購読の状態 |

### viewpoint-scenarios.ts（観点の画面 UC-01〜04・21 の補助）

エクスポートされる名称: `HOUSE`・`ROBOT`・`SENSOR`、`NOW`、`Level`（`'NORMAL' | 'CAUTION' | 'ERROR'`）、`hoursAgo(hours)`・`daysAgo(days)`（`NOW` から相対の ISO 文字列）、`SeededObservation`・`SeededSeries`・`SeedBody`（型）、`merge(...bodies)`、`apiToken(request)`（E2E_USER でログインしてアクセストークンを返す）、`PrepareOptions`（`equipment?`・`now?`）、`prepare`、`preparedEpoch()`（`prepare` を呼んだ回数。`prepare` を呼ぶたびに増える）、`setClock(request, at)`（`PUT /dev/clock`、mode `FREEZE`）、`seed(request, body)`（`POST /dev/observations`、`evaluate: true` を既定で付ける）、`runEvaluation(request)`（`POST /dev/jobs/JB-02/run`）、観点別のデータ関数（下の表）、`SATISFACTION_ITEMS`、`satisfactionData`、`expectCleanLayout(page)`、`waitForDrawerSettled(page)`、`shot(page, testInfo, name)`、`VIEWPOINT_ORDER`、`ExpectedStatus`、`mixedScenario`、`MIXED_EXPECTED`。

#### 画面の検査

| 名称                         | 動作                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shot(page, testInfo, name)` | `expectCleanLayout(page)` を呼んだ後、`testInfo.outputPath('<name>.png')` にページ全体（fullPage）のスクリーンショットを保存し、`testInfo.attach(name, ...)` で添付する                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `waitForDrawerSettled(page)` | 観点の詳細のドロワー（`data-testid="viewpoint-drawer"`）の要素のアニメーション（`getAnimations()`）が、すべて終わる（`finished`）まで待つ。ドロワーがなければ、すぐ戻る。`expectCleanLayout` が、検査の前に呼ぶ |
| `expectCleanLayout(page)` | `waitForDrawerSettled(page)` を呼んだ後、ページ内で、上の「expectCleanLayout（レイアウトの検査）」の表の 7 種を調べ、問題の配列が空であることを `expect(problems, 'レイアウトの問題').toEqual([])` で確認する。重なり・はみ出しを調べる要素のグループ、文字のあふれを調べる要素は、その表の下の箇条書きのとおり |
| `VIEWPOINT_ORDER`            | 観点の表示順と名称: harvestAccuracy＝収穫精度、harvestSpeed＝収穫速度、environmentalAdaptability＝環境適応性、operability＝操作性、maintainability＝メンテナンス性、costEfficiency＝コスト効率、safety＝安全性、dataUtilization＝データ活用度合い、durability＝耐久性、satisfaction＝満足度                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

#### 内部の補助（エクスポートされない）

- `hourly(equipmentId, itemKey, value, {from=23, to=1, source?})`: 1時間ごと（`intervalMinutes: 60`）の系列。23時間前から1時間前まで（23点）
- `quarterHourly(equipmentId, itemKey, value, {from=23, to=1})`: 15分ごと（`intervalMinutes: 15`）の系列（データ活用度合いの「取得できた間隔」用）
- `manual(equipmentId, itemKey, value, hours=1)`: 手動入力の観測値（`source: 'MANUAL'`、`observedAt` は hours 時間前）
- `auto(equipmentId, itemKey, value, hours=1)`: 自動取り込みの観測値（`source` の指定なし）

#### 観点別のデータ関数の値

「正常・注意・異常」は、各関数の `level` 引数（`NORMAL`・`CAUTION`・`ERROR`）。「不明」は、そのデータを投入しないこと（データなし）。データはすべて、直近24時間の中（NOW の 23 時間前〜1 時間前）。

| 関数                                                 | 引数                                                                                         | 投入する値（正常 / 注意 / 異常。コメントの手計算）                                                                                                                                                                                                                                                                            | 備考                                                  |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `environmentData(values = {}, hours = 1)`            | `temperature`・`humidity`・`illuminance`・`co2`（省略は正常値。`null` はその項目を入れない） | 省略時の値: 温度 `temperatureCelsius` 20、湿度 `humidityPercent` 60、照度 `illuminanceLux` 30000、CO2 `co2Ppm` 900。観測は SENSOR-01 の `hours` 時間前（既定 1）。例: 温度 40 を指定すると異常、27 は既定の基準で注意（シナリオの注記）、25℃未満が正常                                                                        | `null` を指定した項目は、投入されない（不明の作り方） |
| `harvestAccuracyData(level)`                         | level                                                                                        | ロボットの `harvestCount` を 10/時間（系列 23 点＝収穫数 230）。手動入力（1時間前）: 損傷 `damagedFruitCount`・誤収穫 `wrongHarvestCount`・取り残し `missedFruitCount`。正常 2・1・3（可販果率 98.7%）、注意 16・8・3（89.6%）、異常 40・10・3（78.3%）。可販果率 = 100 − (損傷 + 誤収穫) ÷ 230 × 100                         |                                                       |
| `harvestAccuracyBoundary(damaged, wrong)`            | 損傷数・誤収穫数                                                                             | 収穫数 `harvestCount` 100（自動 1 件）、`damagedFruitCount` = damaged、`wrongHarvestCount` = wrong（手動）、`missedFruitCount` 0                                                                                                                                                                                              | 境界値用（収穫数 100 に対する損傷 + 誤収穫）          |
| `harvestSpeedData(level, statusCode = 'HARVESTING')` | level、statusCode                                                                            | 系列（ロボット）: `harvestCount` 10/時間、`harvestOperatingHours` = 正常 0.1 / 注意 0.18 / 異常 0.4、`travelStoppedHours` = 稼働時間 × 0.02（小数 5 桁に丸める。走行停止率 2%）、`statusCode`。1果実あたりの平均処理時間 = 収穫稼働時間 × 3600 ÷ 収穫数 → 36 秒 / 64.8 秒 / 144 秒                                            |                                                       |
| `travelStoppedBoundary(stoppedHours)`                | 走行停止時間                                                                                 | `harvestCount` 100、`harvestOperatingHours` 1.0、`travelStoppedHours` = stoppedHours、`statusCode` HARVESTING（自動 1 件ずつ）                                                                                                                                                                                                | 境界値用（走行停止率 = 停止 ÷ 稼働 × 100）            |
| `operabilityData(level)`                             | level                                                                                        | 手動入力: 操作ステップ数 `operationStepCount` = 4 / 7 / 12、操作時間 `operationMinutes` = 8 / 15 / 35、操作エラー数 `operationErrorCount` = 0 / 1 / 5。基準（コメント）: ステップ数 5 以上で注意・10 以上で異常、操作時間 10 分以上で注意・30 分以上で異常                                                                    |                                                       |
| `maintainabilityData(level, statusCode = 'STANDBY')` | level、statusCode                                                                            | 手動入力: 故障回数 `failureCount` 1、復旧に要した時間（分）`recoveryMinutes` = 90 / 300 / 600（MTTR = 1.5 / 5 / 10 時間）、自動 `statusCode`。基準: MTTR 4 時間以上で注意、8 時間以上で異常                                                                                                                                   |                                                       |
| `safetyData(level)`                                  | level                                                                                        | 系列: `operatingHours` 1/時間（稼働時間 23 時間）。手動: 緊急停止回数 `emergencyStopCount` = 0 / 1 / 2、ヒヤリハット `nearMissCount` 0。緊急停止頻度 = 回数 ÷ 稼働時間 × 100（1 回/100稼働時間以上で注意、5 以上で異常）                                                                                                             |                                                       |
| `durabilityData(level, statusCode = 'STANDBY')`      | level、statusCode                                                                            | 系列: `operatingHours` を 1 サンプルあたり 26.1 / 13 / 1（23 サンプル → 稼働時間 600.3h / 299h / 23h）。手動: `failureCount` 1、`recoveryMinutes` 60、自動 `statusCode`。MTBF = 稼働時間 ÷ 故障回数（100 時間未満で異常、500 時間未満で注意）                                           |                                                       |
| `costEfficiencyData`                               | なし                                                                                         | 系列: `harvestCount` 10、`harvestOperatingHours` 0.1、`operatingHours` 1（各 1時間ごと）。手動: 損傷 2、誤収穫 1、故障 1、復旧 180 分、ロボット費 `robotCostYenPerHour` 300、人件費 `laborCostYenPerHour` 1200、保守費 `maintenanceCostYen` 150、電気代 `electricityCostYen` 100（費用はすべて円/時間）。コメント: 判断基準が「異常」になる現実的な値（稼働率 88.5% で異常。経済生産性は判定に使わない） | コスト効率に必要な、すべての入力                      |
| `dataUtilizationData(level)`                         | level                                                                                        | 系列: ロボット `harvestCount` 10 を 15 分ごと（全期間）。センサー `temperatureCelsius` 20 を 15 分ごと: 正常＝全期間（23〜1 時間前）、注意＝13〜1 時間前（約半分）、異常＝なし。手動: `failureCount` 1                                                                                                                        | ロボット・センサー・手動入力の取得の割合              |
| `satisfactionData(scores, hours = 1)`                | 9 観点の点数（1〜5。null・未指定は入れない）                                                 | 手動入力で、`HOUSE-01` の `satisfaction.<観点>`（`SATISFACTION_ITEMS` の順: harvestAccuracy・harvestSpeed・environmentalAdaptability・operability・maintainability・costEfficiency・safety・dataUtilization・durability）                                                                                                     | 値の数が 9 未満なら、後ろの観点が未入力（不明）       |
| `mixedScenario`                                    | なし                                                                                         | `merge(harvestAccuracyData('NORMAL'), harvestSpeedData('CAUTION'), environmentData({temperature: 40}), maintainabilityData('NORMAL', 'HARVESTING'), safetyData('CAUTION'))`                                                                                                                                                   | 4つのステータスが混在するデータ（ハウス）             |
| `MIXED_EXPECTED`                                     | なし                                                                                         | 収穫精度＝正常、収穫速度＝注意、環境適応性＝異常、操作性＝不明（データなし）、メンテナンス性＝正常、コスト効率＝不明（コストの入力なし）、安全性＝注意、データ活用度合い＝異常（取得が間引かれている）、耐久性＝異常（稼働時間 23h）、満足度＝不明                                                                            | 型は `ExpectedStatus`（正常・注意・異常・不明）       |

注: 数値の根拠は、ファイル内のコメント（手計算）による。

## 単体・結合の補助（tests/support/、setup.ts）

単体・結合テストが共通で使う補助のコードの仕様。テストではないため、ID は付けない。

### tests/support/builders.ts（テストデータの生成。合成データ。実データは使わない）

| エクスポート                     | 種類 | 役割・主な引数                                                                                                                                                                                                                                                                                                                                                | 使う値                                                                                                                                                                                                        |
| -------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FACILITY_ID`                    | 定数 | 設備（ハウス）の識別子                                                                                                                                                                                                                                                                                                                                        | `HOUSE-T1`                                                                                                                                                                                                    |
| `ROBOT_ID`                       | 定数 | 設備（ロボット）の識別子                                                                                                                                                                                                                                                                                                                                      | `ROBOT-T1`                                                                                                                                                                                                    |
| `SENSOR_ID`                      | 定数 | 設備（センサー）の識別子                                                                                                                                                                                                                                                                                                                                      | `SENSOR-T1`                                                                                                                                                                                                   |
| `ROBOT_EXTERNAL_ID`              | 定数 | ロボットの、ファイルの中の識別子                                                                                                                                                                                                                                                                                                                              | `ROBOT-SAMPLE-01`                                                                                                                                                                                             |
| `SENSOR_EXTERNAL_ID`             | 定数 | センサーの、ファイルの中の識別子                                                                                                                                                                                                                                                                                                                              | `SENSOR-SAMPLE-01`                                                                                                                                                                                            |
| `equipmentSet(createdAt?)`       | 関数 | ハウス・ロボット・センサーの 3 設備（`Equipment[]`）を作る。引数 `createdAt` は作成日時（既定 `2026-10-01T00:00:00.000Z`）。                                                                                                                                                                                                                                  | 設備名: ハウス = `テストハウス`、ロボット = `テストロボット`、センサー = `テストセンサー`。ロボット・センサーは、`facilityId` = `HOUSE-T1`、`externalId` = 上の外部 ID。すべて `isDeleted: false`             |
| `FACILITY_2_ID` | 定数 | 2 つ目のハウスの識別子（閲覧の割り当て〔ハウスごと〕のテストで、範囲外の設備に使う） | `HOUSE-T2` |
| `ROBOT_2_ID` | 定数 | 2 つ目のハウスのロボットの識別子 | `ROBOT-T2` |
| `SENSOR_2_ID` | 定数 | 2 つ目のハウスのセンサーの識別子 | `SENSOR-T2` |
| `secondHouseSet(createdAt?)` | 関数 | 2 つ目のハウス・ロボット・センサーの 3 設備（`Equipment[]`）を作る。引数 `createdAt` は作成日時（既定 `2026-10-02T00:00:00.000Z`）。 | 設備名: ハウス = `テストハウス2`、ロボット = `テストロボット2`、センサー = `テストセンサー2`。ロボット・センサーは、`facilityId` = `HOUSE-T2`、`externalId` = `ROBOT-SAMPLE-02`・`SENSOR-SAMPLE-02`。すべて `isDeleted: false` |
| `STATUS_CODE_FIXTURES` | 定数 | テスト用のステータスコード定義（`statusCodeMap` の元の配列）。ドメインのテストが、アプリケーション層の初期データに依存しないよう、テスト側で持つ。値は、初期データと同じ内容 | `STANDBY`・`RUNNING`・`HARVESTING`・`STOPPED`・`LOW_BATTERY`・`RUNNING_ERROR`・`HARVEST_ERROR`・`FALLEN` の 8 件 |
| `statusCodeMap`                | 関数 | テスト用のステータスコード定義（`STATUS_CODE_FIXTURES`。`src/backend/application/seed/initial-data.ts` の `INITIAL_STATUS_CODES` と同じ内容を、`builders.ts` に持つ。ドメインのテストが application に依存しないため）を、コード → 定義の `Map` にして返す。                                                                                                                                                                                                                  | 初期データの定義                                                                                                                                                                                              |
| `ObservationOverrides`           | 型   | `observation` の引数。`itemKey`・`value`（必須。値は数値・文字列・null）、`equipmentId`・`observedAt`・`receivedAt`・`source`・`quality`・`isDeleted`・`enteredBy`（入力者。手動入力）（省略可）。                                                                                                                                                                                           |                                                                                                                                                                                                               |
| `observation(overrides)`         | 関数 | 観測値（`Observation`）を 1 件作る。カテゴリは、項目 `itemKey` から決める（`statusCode` は `STATUS`。それ以外は、カテゴリ `HARVEST`・`OPERATION`・`ENVIRONMENT`・`OPERABILITY`・`SAFETY`・`COST`・`FAILURE`・`SATISFACTION` の順に、項目カタログ `itemsOfCategory` から探す）。どのカテゴリにもなければ、`カタログにない項目です: <itemKey>` で例外を投げる。 | 既定値: 設備 = `ROBOT-T1`、`observedAt` = `2026-10-09T02:00:00.000Z`（日本時間 11:00。TEST_NOW の 1 時間前）、`source` = `AUTO_IMPORT`、`quality` = `VALID`、`receivedAt` = `observedAt`、`isDeleted` = false |
| `observations(values, options?)` | 関数 | 項目キー → 値の組から、同じ時刻・同じ設定（`options`: `ObservationOverrides` から `itemKey`・`value` を除いたもの）の観測値の配列を作る。                                                                                                                                                                                                                     | 上と同じ既定値                                                                                                                                                                                                |
| `must(value, message?)`          | 関数 | 値が `undefined` なら例外を投げ、そうでなければ値を返す（テストの前提の確認）。                                                                                                                                                                                                                                                                               | 既定のメッセージ: `テストの前提が成り立っていません`                                                                                                                                                          |

### tests/support/test-context.ts（テスト用の組み立て。時計の固定・連番の識別子・ログなし・メモリ上のデータ）

| エクスポート                                                       | 種類       | 役割・主な引数                                                                                                                                                                                                                                                                        | 使う値                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_USER`                                                        | 定数       | テスト用の初期ユーザー（ダミーの認証情報）。定義は `tests/support/test-constants.ts`。ここから再公開する                                                                                                                                                                                                                                            | `userId` = `test-user`、`userName` = `テストユーザー`、`password` = `Dummy-Passw0rd-test`                                                                                                                                                                                                                                                                                                           |
| `TEST_NOW`                                                         | 定数       | 固定する現在時刻（日本時間 2026-10-09 12:00）。定義は `tests/support/test-constants.ts`。ここから再公開する                                                                                                                                                                                                                                         | `new Date('2026-10-09T03:00:00Z')`                                                                                                                                                                                                                                                                                                                                                                  |
| `TestContext` | 型 | テスト用の組み立ての結果。`container`・`app`（Hono）・`clock`（`ControllableClock`）・`config`・`login`・`request` を持つ。 | |
| `TestContextOptions` | 型 | `createTestContext` の引数。`env`（設定の上書き）・`now`（時計の初期値）・`logger`（ログの出力先。ログに秘密情報が含まれないことの検証用。省略時は何も出力しない）・`webPushSender`（`WEB_PUSH_DELIVERY=vapid` のとき、プッシュサービスへの送信の代わりに使う偽物）・`federationTransport`（`FEDERATION_MODE=ngsi-ld` のとき、実際の接続の代わりに使う偽物）・`hostedFileStore`（ファイルを置く保管先の差し替え〔障害の再現〕。`null` は保管先が設定されていない状態。省略はメモリの保管先）。 | |
| `createTestContext(options?)` | 非同期関数 | 設定（`parseConfig`）・制御できる時計・連番の識別子・ロガーでコンテナ（`createContainer`）を作って初期化（`initialize`）し、アプリ（`createApp`）を作って、`TestContext` を返す。指定があれば、`webPushSender`・`federationTransport`・`hostedFileStore` をコンテナに渡す。 | 設定: `APP_MODE` = `test`、`PERSISTENCE` = `memory`、`INITIAL_USER_ID`・`INITIAL_USER_NAME`・`INITIAL_USER_PASSWORD` = `TEST_USER` の値、`INGESTION_RETRY_BASE_DELAY_MS` = `1000`、`DEV_API_ENABLED` = `true`（`options.env` で上書き可）。時計の初期値 = `options.now` または `TEST_NOW`。識別子 = `createSequentialIdGenerator('test')`。ロガー = `options.logger` または `NULL_LOGGER` |
| `TestContext.login` | メソッド | `POST /api/v1/auth/login`（`TEST_USER` の認証情報）を呼び、アクセストークンを返す。 | `TEST_USER` |
| `TestContext.request(path, options?)` | メソッド | 認証つきのリクエスト（`/api/v1` を前に付ける）を、アプリへ直接送る（`app.request`）。引数 `options`: `method`（既定 `GET`）・`body`（JSON。指定すると `content-type: application/json`）・`token`（省略すると `login` で得る）・`headers`（追加のヘッダー）。 | |
| `markPasswordChanged(context, userId)` | 非同期関数 | 管理者が登録した利用者は、最初のログインで、パスワードの変更が必要になるため、そのユーザーを、変更済み（`mustChangePassword: false`）として、リポジトリに保存し直す。ユーザーがいなければ、例外。変更の強制そのものを確かめるテスト以外で、登録した利用者を、そのまま操作するための補助 | |
| `withEquipment(options?)` | 非同期関数 | `createTestContext` に、設備の一式（`equipmentSet`）を登録した組み立て | |
| `withSourceFilePaths(context)` | 非同期関数 | 登録済みのロボット・センサーのうち、`sourceFilePath` がないものに、`/<種別の小文字>/<設備 ID>.json`（種別の小文字は `robot`・`sensor`）を設定する（設備は、ファイルのパスを持つとき、自動取り込みの対象になる）。ファイルサーバーに接続しないテスト（観測値を直接保存する）向け。取り込みを実行するテストは、`withHttpFiles` を使う | |
| `untilEvaluationStarted()` | 非同期関数 | 評価の要求の直後に呼び、`setImmediate` を 2 回待って、その評価が開始される（待機中でなくなる）まで待つ | |
| `errorOf(response)` | 非同期関数 | エラー応答（共通形式）の本文を、スキーマで検証して取り出す | |
| `addUserAndLogin(context, user)` | 非同期関数 | ユーザー（`userId`・`role` は必須、`password` は省略可）をリポジトリに直接保存し（`userName` は `userId` と同じ。`createdAt` は `TEST_NOW`）、ログインして、アクセストークンを返す（ロールごとの認可の検証用）。 | 既定のパスワード: `Dummy-Passw0rd-extra` |
| `THREE_ROLES_JSON` | 定数 | 3 ロール（管理者・評価者・閲覧者）の設定の例（JSON 文字列）。既定の 2 ロール（管理者・一般）以外にも、設定の変更だけで対応できることの確認用。 | `admin`（管理者）: `equipment:manage`・`equipment:view-all`・`ingestion:configure`・`ingestion:run`・`ingestion:read`・`status-code:manage`・`manual-entry:write`・`criteria:edit`・`user:manage`・`audit:read`。`evaluator`（評価者）: `manual-entry:write`・`criteria:edit`・`ingestion:run`・`ingestion:read`・`audit:read`。`viewer`（閲覧者）: 権限なし |

### tests/support/send.ts・auth.ts・manual-entry-fixtures.ts（管理 API の結合テストの補助）

管理 API の結合テスト（`tests/integration/management-*.test.ts`、`password-change`・`role-access`・`security-hardening`）で共有する補助。

| ファイル | エクスポート | 役割・主な引数 |
| -------- | ------------ | -------------- |
| `tests/support/send.ts` | `send(context, method, path, body?, token?)`（関数） | `context.request` を呼ぶ。`token` を省略すると、test-user のトークンで、`/api/v1` 配下のパスを呼ぶ。本文は JSON で送る。応答（`Response`）を返す |
| `tests/support/auth.ts` | `loginRaw(context, userId, password, headers?)`（関数） | `POST /api/v1/auth/login` を呼び、生の応答（`Response`）を返す。ステータス・ヘッダーを検査するテストで使う。ログイン API 自体を検査するテストは、リクエストの形が検査対象のため、直接呼ぶ |
| | `loginAs(context, userId, password)`（関数） | ログインできることを前提に、`LoginResponseSchema` で解釈した応答を返す。200 でなければ、`テストの前提: ログインできる` で失敗させる。トークンだけが要るときは `(await loginAs(...)).accessToken` |
| `tests/support/manual-entry-fixtures.ts` | `OBSERVED_AT`（定数） | 既定の計測日時（`2026-10-09T02:00:00.000Z`） |
| | `entryBody(overrides?)`（関数） | 手動入力の既定の入力（equipmentId=ROBOT-T1、category=OPERABILITY、observedAt=`OBSERVED_AT`、items={operationStepCount:4, operationMinutes:8, operationErrorCount:0}）。`overrides` で一部を差し替える |
| | `satisfactionItems(overrides?)`（関数） | 満足度の入力（9 観点すべて）。観点ごとの値は、指定がなければ 4 |
| | `satisfactionItemsExcept(itemKey)`（関数） | 満足度の入力から、指定した観点だけを除いたもの（一部の観点だけの入力） |
| | `createEntry(context, body?)`（関数） | `POST /manual-entries` が 201 であることを確認し、応答を `ManualEntrySaveResponseSchema` で解釈して返す |

### tests/support/test-constants.ts・fixtures-path.ts（定数だけの補助）

アプリ全体の組み立て（`test-context.ts`）に依存せずに使えるよう、定数だけを分けたファイル。

| ファイル | エクスポート | 役割 |
| -------- | ------------ | ---- |
| `tests/support/test-constants.ts` | `TEST_USER`（定数） | テスト用の初期ユーザー（userId `test-user`、名前、ダミーのパスワード） |
| | `TEST_NOW`（定数） | 固定する現在時刻（日本時間 2026-10-09 12:00） |
| | `STUB_MODIFIED_AT`（定数） | ファイルサーバーのスタブのファイルの更新日時。`TEST_NOW` の 1 分前（`2026-10-09T02:59:00.000Z`）。更新日時が 1 秒以内のファイルは、書き換えの最中かもしれないため、読まずに次の周期に回すので、時計と同じ時刻にはしない |
| `tests/support/fixtures-path.ts` | `FIXTURES_DIRECTORY`（定数） | フィクスチャ（合成データ）のディレクトリ（`tests/fixtures`） |

### tests/support/http-test-files.ts・http-file-server.ts（取り込みの HTTP のテスト用ファイルサーバー）

取り込み（JB-01）の HTTP アダプタが接続する先を、テストのプロセスの中（127.0.0.1。空きポート）に立てる、単体・結合テスト用の補助。E2E 用の補助は、`tests/e2e/support/http-files.ts`（上の「http-files.ts」）。

| ファイル | エクスポート | 種類 | 役割・動作 |
| -------- | ------------ | ---- | ---------- |
| `http-file-server.ts` | `HttpFileOptions`（型） | 型 | `modifiedAt`（`Last-Modified`。省略は、置いた時刻）・`omitLastModified`（`Last-Modified` を返さない） |
| | `HttpFileRequest`（型） | 型 | サーバーが受け取ったリクエスト（`method`・`path`） |
| | `HttpFileServer`（型） | 型 | `port`・`faults`（停止・遅延・拒否の再現。`FaultController`）・`requests`（受け取ったリクエスト。停止中のものも含む）・`put(path, content, options?)`・`remove(path)`・`reset()`（すべてのファイルとリクエストの記録を消し、状態を通常〔UP〕に戻す）・`close()` |
| | `startHttpFileServer()` | 非同期関数 | 127.0.0.1 の空きポートで、サーバーを立てる。ファイルがなければ 404。`HEAD` はヘッダーだけ、`GET` は内容を返す。停止（DOWN）は、リクエストを記録したあと、接続を切る。遅延（SLOW）は、`delayMs` ミリ秒、応答を遅らせる。拒否（REJECT）は 503。サーバーは `unref` して、テストの終了を妨げない |
| `http-test-files.ts` | `HTTP_FILES_ENV`（定数） | 定数 | `{ HTTP_FILE_SOURCE_ALLOW_PRIVATE: 'true' }`（127.0.0.1 のテスト用サーバーに接続できるようにする設定。`APP_MODE=test` のときだけ有効） |
| | `FileSourceId`（型） | 型 | `'robot'` \| `'environment-sensor'` |
| | `PlaceOptions`（型） | 型 | `equipmentId`（置く先の設備。省略は、その種別の、最初の設備〔設備 ID の順〕）・`modifiedAt`・`omitLastModified` |
| | `HttpTestFiles`（型） | 型 | `server`（`HttpFileServer`）・`faults`（`server.faults`）・`placeFile`・`placeFixture`・`assignPath` |
| | `HttpTestContext`（型） | 型 | `TestContext` に `files`（`HttpTestFiles`）を足したもの |
| | `useHttpFileServer(context)` | 非同期関数 | テスト用サーバーを立て、`files` を付けた `HttpTestContext` を返す。`HTTP_FILE_SOURCE_ALLOW_PRIVATE=true` でないコンテキストは、エラー（`テストの前提: …`）。接続は、設備ごと（HTTP・127.0.0.1・サーバーのポート・認証なし）に、ファイルのパスを設定するとき（`files.*`）に保存する |
| | `withHttpFiles(options?)` | 非同期関数 | `withEquipment` に `HTTP_FILES_ENV` を足して作り、`useHttpFileServer` を呼ぶ（設備の一式を登録し、テスト用サーバーに接続した組み立て） |
| | `files.placeFile(sourceId, name, content, options?)` | メソッド | 任意の内容のファイルを、テスト用サーバーの `/<sourceId>/<name>` に置き、その種別の設備の `sourceFilePath` をそのパスにし、その設備の接続を保存する。設備が、別のパスを持つときは、エラー（1 設備 = 1 ファイル。同じパスの上書き、または、別の設備〔`equipmentId`〕への配置にする） |
| | `files.placeFixture(sourceId, fixtureRelativePath, options?)` | メソッド | `tests/fixtures/file-server/<fixtureRelativePath>` を、`files.placeFile` で置く。名前は、`options.asName`、なければ元のファイル名。`options` は、`PlaceOptions` と `asName` |
| | `files.assignPath(equipmentId, path)` | メソッド | 設備の `sourceFilePath` と接続を設定する（ファイルは置かない。ファイルが、まだ置かれていない状態の確認用） |

### tests/support/dynamodb-test-database.ts（DynamoDB アダプタのテスト用の補助）

DynamoDB アダプタのテストが使う補助。テストごとに、名前が重複しないテーブルを DynamoDB Local に作り、後で消す。接続先は、vitest の `globalSetup`（`dynamodb-local-global-setup.ts`）が用意する。認証情報は、DynamoDB Local 用の、明らかにダミーの値。

| エクスポート | 種類 | 役割 |
| ------------ | ---- | ---- |
| `DynamoTestDatabase`（型） | 型 | `client`・`tables`・`ready`（テーブルの作成が終わったら解決する） |
| `dynamoTestClientOptions()` | 関数 | DynamoDB Local へのクライアントの設定（リージョン・接続先・ダミーの認証情報）を返す。接続先がなければ、例外 |
| `createDynamoTestDatabase()` | 関数 | 新しい（空の）テーブルの組を作る。作成は、非同期に進む（`ready`） |
| `dropDynamoTestTables()` | 非同期関数 | 作ったテーブルを、すべて消す |
| `whenReady(repositories, ready)` | 関数 | `Repositories` の各メソッドを、テーブルの作成が終わってから実行するようにする |
| `createDynamoRepositoriesForTest()` | 関数 | 契約テスト用: 新しい（空の）DynamoDB の `Repositories` |

### tests/support/viewpoint-fixtures.ts（観点の詳細・推移・満足度・計測データの画面のテスト用の応答データ。合成データ）

内部の定数: `HOUSE` = 設備 ID `HOUSE-01`（ハウス）。

| エクスポート                             | 種類 | 役割・主な引数                                                                                                                                                                  | 使う値                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `diagnosis(overrides?)`                  | 関数 | 期間ごとの診断（`HorizonDiagnosis`）を作る。引数は一部の上書き。                                                                                                                | 既定: `horizon` = `LONG`、`periodDays` = 7、`status` = `CAUTION`、診断メッセージ「環境適応性: 注意。温度 27.0℃（注意）、湿度 60.0%（正常）」、推奨対応「確認が望ましい状態です。ハウスの環境を現場で確認し、調整してください」、`statusDetail` = null、`isCustomCriteria` = false、`criteriaVersion` = `DEFAULT`、評価の期間 = `2026-10-02T03:00:00.000Z` 〜 `2026-10-09T03:00:00.000Z`、`evaluatedAt` = `2026-10-09T03:00:00.000Z`                                                                                             |
| `detail(overrides?)`                     | 関数 | 観点の詳細（`ViewpointDetailResponse`。環境適応性）を作る。引数は一部の上書き。                                                                                                 | ハウス `HOUSE-01`・観点 `environmentalAdaptability`（環境適応性）・`LONG`（7 日）・短期あり（`hasShortHorizon`）。短期の診断 = 正常（「環境適応性: 正常。温度 20.0℃（正常）」、`periodDays` = null、評価の開始 `2026-10-08T03:00:00.000Z`）。長期 = `diagnosis`（注意）。指標: 温度 27（注意・主）、湿度 60（正常・主）、照度 null（不明・主）、CO2 900（状態なし・主でない）。「現在」の指標（`currentMetrics`）: 温度 20（正常・主）、湿度 58（正常・主）、照度 null（不明・主）、CO2 880（状態なし・主でない）。判断基準 = `getDefaultCriteria('environmentalAdaptability')`。`usesStatusIndicator` = false、`radar` = null                                    |
| `speedDetail(overrides?)`                | 関数 | ステータスコードで判定する観点（収穫速度。`harvestSpeed`）の詳細を作る（`detail` を上書き）。                                                                                   | 状態 `NORMAL`。ステータスは、短期（「現在」）の診断だけが持つ: 短期（`short`）= 正常・`periodDays` = null・`statusDetail` = コード `HARVESTING`・名称「収穫中」・カテゴリ `NORMAL`・診断メッセージ「収穫速度: 正常。平均処理時間 36.0秒/果実（正常）、ステータス 収穫中（正常）」・推奨対応「現在の状態を維持し、引き続き推移を確認してください」。長期（`long`。`selected` も同じ）= 正常・`statusDetail` = null・独自の判断基準（`isCustomCriteria` = true）。指標（`metrics`）・「現在」の指標（`currentMetrics`）: `averageSecondsPerFruit` = 36（正常・主）。判断基準 = 収穫速度の既定値に `version: 'V2'`・`isDefault: false`。`usesStatusIndicator` = true                                                                                                                                                                                                  |
| `satisfactionDetail(scores, overrides?)` | 関数 | 満足度の詳細を作る。引数 `scores` は、9 観点（順に、収穫精度・収穫速度・環境適応性・操作性・メンテナンス性・コスト効率・安全性・データ活用度合い・耐久性）の 1〜5 または null。 | 総合満足度: 9 観点すべてが入力済みなら、平均（小数第 1 位に丸める）。1 つでも null があれば null。状態: null → `UNKNOWN`、4 以上 → `NORMAL`、3 以上 4 未満 → `CAUTION`、3 未満 → `ERROR`。観点 `satisfaction`・名称「満足度」・`hasShortHorizon` = false・`short` = null・`currentMetrics` = null。診断メッセージ「満足度: <状態>」、推奨対応「満足度の低い観点について、農作業者から所感を聞き取ってください」。指標 `overallSatisfaction`。`radar` = 9 観点の `viewpointId`・名称・`score`（`scores[i]` または null）。判断基準 = `getDefaultCriteria('satisfaction')` |
| `series(overrides?)`                     | 関数 | 推移（`SeriesResponse`。環境適応性・長期・日ごと）を作る。                                                                                                                      | `horizon` = `LONG`、`periodDays` = 7、`bucket` = `DAY`、期間 = `2026-10-02T15:00:00.000Z` 〜 `2026-10-09T03:00:00.000Z`。系列: 温度（主。7 点。日付 02〜08 の 15:00Z。値 = 20 + 添字、ただし 3 点目（添字 2）は null。平均 23.5）、湿度（主。7 点とも null。平均 null）、CO2（主でない。7 点とも 900。平均 900）。ステータスの履歴: 初期 `NORMAL`、`2026-10-06T03:00:00.000Z` に `CAUTION` へ変化。フィードバック: 短期 = `diagnosis({ horizon: 'SHORT', periodDays: null, status: 'NORMAL' })`、長期 = `diagnosis`           |
| `observationList(overrides?)`            | 関数 | 計測データの一覧の応答（`ObservationListResponse`）を作る。`nextCursor` = null。                                                                                        | 5 件（共通: 環境情報・自動取り込み・有効・`receivedAt` = `2026-10-09T02:00:00.000Z`・削除なし）: ①SENSOR-01 の温度 27.5（`2026-10-09T02:00:00.000Z`）②ROBOT-01 の statusCode `HARVESTING`（カテゴリ STATUS。01:00Z）③ROBOT-01 の harvestCount null（カテゴリ HARVEST・品質 MISSING・手動入力。00:00Z）④SENSOR-01 の照度 30000（品質 LATE。10/08 23:00Z）⑤設備 `GONE-01` の項目 `customUnknownItem`、値 `UNDEFINED_CODE`（カテゴリ STATUS・品質 INVALID。10/08 22:00Z。カタログにない項目・存在しない設備の例）                  |
| `STATUS_CODES_RESPONSE`                  | 定数 | ステータスコードの一覧の応答。                                                                                                                                                  | `HARVESTING`（収穫中・NORMAL）、`FALLEN`（転倒（姿勢異常）・ERROR）。いずれも `isDeleted` = false                                                                                                                                                                                                                                                                                                                                                                                                                               |

### tests/support/frontend.ts（フロントエンドのテスト用の補助: API のスタブ（fetch）、応答のデータ、セッション）

| エクスポート                           | 種類 | 役割・主な引数                                                                                                                                                                                                                                            | 使う値                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FakeRequest`                          | 型   | スタブが受け取った要求の記録。`method`・`path`（先頭の `/api/v1` を除く）・`query`（`URLSearchParams`）・`body`（文字列の本文を JSON として解析した値。本文がない・解析できないときは `undefined`）・`rawBody`（本文の文字列そのもの。本文がなければ `undefined`）・`contentType`（本文の Content-Type）・`authorization`（ヘッダー）・`ifNoneMatch`（条件つき GET の前回の ETag）・`ifMatch`（版つき更新の条件。読み込んだ時点の ETag）。 |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `FakeHandler`                          | 型   | `(request) => Response \| Promise<Response> \| undefined`。                                                                                                                                                                                               |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `jsonResponse(body, status = 200)`     | 関数 | JSON の応答（`content-type: application/json`）を作る。                                                                                                                                                                                                   | 既定のステータス 200                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `errorResponse(status, code, message)` | 関数 | エラー応答（本文 `{ error: { code, message } }`）を作る。                                                                                                                                                                                                 |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `createFakeFetch(handler)`             | 関数 | API のスタブ（`vi.fn` の fetch 関数 `fetchFn`）と、呼び出しの記録 `calls`（`FakeRequest[]`）を返す。ハンドラが `undefined` を返した要求は、404（コード `NOT_FOUND`・メッセージ「見つかりません」）にする。                                                | アドレスの基準 `http://localhost`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `createMemorySession(initial = null)`  | 関数 | メモリ上のセッション（`SessionAccess`。`get`・`set`・`clear` と、`current`）を作る。引数は初期のログイン応答。                                                                                                                                            |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `WORKER_LOGIN`                         | 定数 | 農作業者のログイン応答（`LoginResponse`）。                                                                                                                                                                                                               | アクセストークン `access-token-1`、更新トークン `refresh-token-1`（ダミー）、アクセストークンの期限 `2026-10-09T03:30:00.000Z`、更新トークンの期限 `2026-10-16T03:00:00.000Z`。利用者 `worker-1`・「農作業者A」・ロール `worker`・権限 `equipment:manage`、`equipment:view-all`、`ingestion:read`、`user:manage`、`mustChangePassword` = false                                                                                                                                                                |
| `VIEWER_LOGIN`                         | 定数 | 閲覧者のログイン応答（`WORKER_LOGIN` を元に変更）。                                                                                                                                                                                                       | 利用者名「閲覧者B」・ロール `viewer`・権限なし                                                                                                                                                                                                                                                                                                                                                                                          |
| `equipmentTree`                      | 関数 | 設備の階層（`EquipmentTreeResponse`）を作る。                                                                                                                                                                                                             | ハウス「ハウス1」`HOUSE-01`の下に、ロボット「収穫ロボット1」`ROBOT-01`・センサー「環境センサー1」`SENSOR-01`。作成日時 `2026-10-01T00:00:00.000Z`                                                                                                                                                                                                                                                                                       |
| `twoFacilityTree()` | 関数 | ハウスが 2 つの設備の階層（`EquipmentTreeResponse`）を作る。ダッシュボードの「対象」の確認用。 | `equipmentTree()` に、ハウス「ハウス2」`HOUSE-02`（配下にロボット「収穫ロボット2」`ROBOT-02`）を足したもの。作成日時 `2026-10-01T00:00:00.000Z` |
| `card(overrides?)`                     | 関数 | ダッシュボードの観点のカード（`ViewpointCard`）を作る。                                                                                                                                                                                                   | 既定: 観点 `safety`（安全性）・状態 `NORMAL`（短期・長期とも）・指標 `emergencyStopPerHour` = 0、`nearMissPerHour` = null・診断メッセージ「安全性: 正常。緊急停止頻度 0.0回/100稼働時間（正常）」・推奨対応「現在の状態を維持し、引き続き推移を確認してください」・評価の期間 `2026-10-02T03:00:00.000Z` 〜 `2026-10-09T03:00:00.000Z`・`horizonUsed` = `LONG`・`current` = null（指定がなければ、「現在」はなし。`currentResult()` で作って渡す）。短期・長期のステータスは、指定の `status`（既定 `NORMAL`）と同じにする（`UNKNOWN` のときの短期は null）                                                                              |
| `currentResult(overrides?)` | 関数 | 「現在」（短期の評価）の結果（`CurrentResult`）を作る。 | 既定: 状態 `NORMAL`・指標 `emergencyStopPerHour` = 0、`nearMissPerHour` = null・診断メッセージ「安全性: 正常。緊急停止頻度 0.0回/100稼働時間（正常）」・推奨対応「現在の状態を維持し、引き続き推移を確認してください」・評価の期間 `2026-10-08T03:05:00.000Z` 〜 `2026-10-09T03:05:00.000Z`・`evaluatedAt` = `2026-10-09T03:05:00.000Z`・`isCustomCriteria` = false |
| `pinClockToDashboardFixture()` | 関数 | 呼んだテストの `beforeEach` で、`vi.useFakeTimers({ toFake: ['Date'] })` と `vi.setSystemTime` で、現在の時刻（Date だけ。タイマーはそのまま）を固定し、`afterEach` で `vi.useRealTimers()` に戻す。評価が更新されていない警告（最終の評価から 15 分以上）が、実際の現在の時刻で出ないようにする。 | `2026-10-09T03:05:00.000Z`（`dashboard()` の最終の評価の 5 分後） |
| `harvestInfo(overrides?)` | 関数 | 収穫の情報（`HarvestInfo`）の見本を作る。 | 日付 `2026-10-09`・今日 4320（手動入力ではない）・今月 38000・予測 `{ monthCount: 144400, dailyAverage: 4500, basisDays: 7 }`・日ごと 9 日分（10/1〜10/9。合計 38000。手動入力なし）・`robotCount` = 2・`unavailableRobotCount` = 0 |
| `dashboard(overrides?)`                | 関数 | ダッシュボードの応答（`DashboardResponse`）を作る。                                                                                                                                                                                                       | `HOUSE-01`・長期 7 日・`evaluatedAt` = `2026-10-09T03:00:00.000Z`・`lastReceivedAt` = `2026-10-09T02:55:00.000Z`・鮮度 `FRESH`・`staleEquipment` = `[]`・`lastManualInputAt` = null。件数 {正常 1・注意 1・異常 0・不明 1}。`currentSummary`・`periodSummary` は、観点のカードから数える（「現在」と「期間」は別々）。`harvest` = null（収穫の情報は、指定がなければなし。帯を出さない）。観点 3 件: 安全性（既定）、収穫速度（注意。指標 `averageSecondsPerFruit` = 72・`travelStoppedRatePercent` = 2・独自の判断基準。ステータスは持たない）、満足度（不明。短期 null・長期 `UNKNOWN`・指標なし・評価の期間 null） |

### tests/support/management-frontend.ts（通知・手動入力・設定・管理系の画面（SC-05〜SC-15）の単体テストの補助）

`frontend.ts`・`viewpoint-fixtures.ts` のスタブ・データを使う。

| エクスポート                                    | 種類 | 役割・主な引数                                                                                                                                                                                                      | 使う値                                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RouteHandler`                                  | 型   | `(request: FakeRequest) => Response \| Promise<Response> \| undefined`                                                                                                                                              |                                                                                                                                                                                                                                                                            |
| `Routes`                                        | 型   | `METHOD /path` → ハンドラの対応（読み取り専用）。                                                                                                                                                                   |                                                                                                                                                                                                                                                                            |
| `FULL_LOGIN`                                    | 定数 | 全権限を持つ利用者（農作業者）のログイン応答。                                                                                                                                                                      | トークン・期限は `WORKER_LOGIN` と同じ値。利用者 `worker-1`・「農作業者A」・ロール `worker`・権限 = `PERMISSIONS`（`src/shared/constants/permissions.ts`）の全部                                                                                                           |
| `READ_ONLY_LOGIN`                               | 定数 | 権限のない利用者（閲覧者）のログイン応答。                                                                                                                                                                          | 「閲覧者B」・ロール `viewer`・権限なし                                                                                                                                                                                                                                     |
| `loginWith(permissions)`                        | 関数 | 一部の権限だけを持つ利用者のログイン応答（`FULL_LOGIN` の権限を差し替え）。                                                                                                                                         |                                                                                                                                                                                                                                                                            |
| `withBaseRoutes(routes = {})`                   | 関数 | 共通のルートに、テストごとのルートを重ねたハンドラ（`FakeHandler`）を返す。テストごとのルートが優先。                                                                                                               | 共通のルート: `GET /equipment` = `equipmentTree`、`GET /equipment/deletions` = `{ items: [] }`（削除中の設備 0 件）、`GET /notifications/unread-count` = `{ unreadCount: 0 }`、`GET /interventions` = `{ items: [], nextCursor: null }`（通知に紐づく介入 0 件）、`GET /status-codes` = `STATUS_CODES_RESPONSE`、`GET /status-codes/unregistered` = `{ items: [] }`（未登録のコード値 0 件）、`GET /federation/settings` = `{ mode: 'mock', settings: { tenant: 'smart_farm_monitoring', contextUrl: 'https://example.test/context.jsonld', enabled: false }, endpoint: { configured: false } }`（連携先の設定。モックの環境・未設定）                                                                                                                |
| `RenderOptions`                                 | 型   | `login`（ログイン応答。省略時 `FULL_LOGIN`）・`pushBrowser`（Web Push のブラウザの代役。省略可）。                                                                                                                  |                                                                                                                                                                                                                                                                            |
| `renderApp(path, routes = {}, options = {})`    | 関数 | `window.history.pushState` で `path` へ移動し、メモリ上のセッション・API のスタブ（`withBaseRoutes(routes)`）で `App` を描画する。`createFakeFetch` の結果（`fetchFn`・`calls`）と、`render` の結果を合わせて返す。 |                                                                                                                                                                                                                                                                            |
| `callsOf(calls, method, path)`                  | 関数 | 記録から、指定のメソッド・パスの呼び出しだけを返す。                                                                                                                                                                |                                                                                                                                                                                                                                                                            |
| `noContent`                                   | 関数 | 204（本文なし）の応答を返す。                                                                                                                                                                                       |                                                                                                                                                                                                                                                                            |
| `notification(overrides?)`                      | 関数 | 通知（`NotificationItem`）を作る。                                                                                                                                                                                  | 既定: `notificationId` = `n-1`、種別 `STATUS_CHANGE`、観点 `environmentalAdaptability`、設備 `HOUSE-01`、状態 `ERROR`、メッセージ「【異常】環境適応性（ハウス1）: 環境適応性: 異常。温度 40.0℃（異常）」、`createdAt` = `2026-10-09T02:00:00.000Z`、`readState` = `UNREAD`、`memoCount` = 0 |
| `intervention(overrides?)` | 関数 | 介入記録の応答（`InterventionView`）を作る。 | 既定: `interventionId` = `i-1`、設備 `HOUSE-01`、開始 `2026-10-09T01:00:00.000Z`・終了 `2026-10-09T02:30:00.000Z`（日本時間 10:00〜11:30。経過 1 時間 30 分）、種別 `UNPLANNED`、作業内容 `ADJUSTMENT`、作業人数 2、通知・待ち時間・メモなし、作成・更新 `2026-10-09T02:35:00.000Z`、`isDeleted` = false |
| `manualEntry(overrides?)`                       | 関数 | 手動入力の一覧の項目（`ManualEntryListItem`）を作る。                                                                                                                                                                                   | 既定: `entryId` = `e-1`、設備 `ROBOT-01`、カテゴリ `FAILURE`、計測日時 `2026-10-09T02:00:00.000Z`、項目 `failureCount` = 2・`recoveryMinutes` = 90、備考「ケーブルを交換した」、入力者 `worker-1`、作成・更新 `2026-10-09T02:05:00.000Z`、`isDeleted` = false              |
| `errorBody(status, code, message, fields = [])` | 関数 | エラー応答を作る。`fields`（`{ name, message }` の配列）が空でなければ、本文の `error` に `fields` を付ける。                                                                                                       |                                                                                                                                                                                                                                                                            |
| `at(items, index)`                              | 関数 | 配列の指定の位置の要素を返す。なければ、例外（`テストの前提: <index> 番目の要素がある`）。                                                                                                                          |                                                                                                                                                                                                                                                                            |
| `requireElement(element)` | 関数 | DOM の要素（`null` でないもの）を取り出す。`null` なら、例外（`テストの前提: 要素がある`）。 | |
| `confirmDetailsOf(dialog)` | 関数 | 確認のダイアログの「対象の項目」（`.dialog-details > div` の `dt` → `dd`）を、ラベル → 値のオブジェクトで返す。なければ空。 | |
| `confirmNotesOf(dialog)` | 関数 | 確認のダイアログの「影響の説明」（`.dialog-notes > li`）を、並びのまま返す。なければ空。 | |

### tests/support/response.d.ts（型の宣言のみ）

| 宣言                                                             | 役割                                                                                                                                                                             |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `declare global { interface Body { json(): Promise<unknown> } }` | テストでは、応答の本文（JSON）を、検証前の値（`unknown`）として扱う。標準の型（`any`）のままでは、検証せずに値を使えるため、型を絞る。値のコードは含まない（`export {}` のみ）。 |

### tests/unit/frontend/setup.ts（フロントエンドの単体テストの共通の準備）

- 適用範囲: `vitest.config.ts` の、フロントエンドのテストのプロジェクト（環境 `jsdom`。対象 `tests/unit/frontend/**/*.test.{ts,tsx}`）の `setupFiles` に指定されている。
- 設定: `@testing-library/react` の `configure` で、非同期の待ち（`waitFor`・`findBy`）の上限 `asyncUtilTimeout` を 5000 ms にする（既定は 1000 ms。テスト全体の負荷が高いと、画面の更新が間に合わず、まれに失敗するため）。ファイルの読み込み時に 1 回実行される。
- `createMemoryStorage`（内部の関数）: `Map` を使った、メモリ上の `Storage`（`length`・`clear`・`getItem`（なければ null）・`key`・`removeItem`・`setItem`）。
- `beforeEach`: `window.localStorage` を、空のメモリ上の実装に差し替える（`Object.defineProperty`。`configurable`・`writable`）。理由（コードのコメント）: Node の実験的な localStorage が jsdom のものを隠すことがあるため。テストを互いに独立させる。
- `afterEach`: `@testing-library/react` の `cleanup` で、描画した内容を片付ける（テストを互いに独立させる）。
- 使う値: 待ちの上限（5000 ms）だけ（ダミーの認証情報・時刻は使わない）。

## 合成データと設定

### tests/fixtures/file-server/（合成データ。12ファイル）

HTTP のテスト用ファイルサーバーの取り込み元（`robot`・`environment-sensor`）に置く、ダミーの設備データ。各ファイルは、その時点のスナップショット 1 つの JSON（設備の識別子・記録の配列は持たない。設備は、設備のファイルのパスで決まる）。ロボットのファイルは、`timestamp` と項目（`harvestCount`・`harvestSecondsPerFruit`・`operatingHours`・`standbyHours`・`harvestOperatingHours`・`travelStoppedHours`・`statusCode`）を持つ。環境センサーのファイルは、`timestamp`・`temperature`・`humidity`・`illuminance`・`co2` を持つ。観測日時は、2026-10-09 の `01:00:00Z`〜`02:15:00Z`（日本時間 10:00〜11:15）、または、タイムゾーンなしの `2026-10-09T11:10:00`、または、なし。E2E では `tests/e2e/support/http-files.ts` の `placeFixture(request, 取り込み元, フィクスチャ)` が、HTTP のテスト用ファイルサーバーに置き、その種別の設備のファイルのパスを、置いたファイルに合わせる（ファイル名は、フィクスチャの最後の要素）。単体・結合のテストでは、`tests/support/http-test-files.ts` の `files.placeFixture` が、同じ動作をする。

| ファイル | 種別 | 内容（何を表す合成データか） | 件数 | 不正・欠損の箇所 |
| -------- | ---- | ---------------------------- | ---- | ---------------- |
| `robot/robot-definition-sample-001.json` | 正常 | ロボットの JSON（定義のサンプル。全項目あり） | 1 件 | なし。`2026-10-09T02:00:00Z`（harvestCount 128、harvestSecondsPerFruit 42.5、operatingHours 3.25、standbyHours 0.5、harvestOperatingHours 2.5、travelStoppedHours 0.125、statusCode HARVESTING） |
| `robot/robot-definition-sample-002-partial.json` | 一部欠損 | ロボットの JSON（定義のサンプル） | 1 件 | `timestamp` がタイムゾーンなし（`2026-10-09T11:10:00`）。harvestSecondsPerFruit が null（欠損）、travelStoppedHours の項目がない。harvestCount 130、operatingHours 3.4、standbyHours 0.5、harvestOperatingHours 2.6、statusCode STANDBY |
| `robot/robot-sample-001.json` | 正常 | ロボットの JSON | 1 件 | なし。`2026-10-09T01:00:00Z`（harvestCount 12、harvestSecondsPerFruit 45.0、operatingHours 0.25、standbyHours 0.02、harvestOperatingHours 0.15、travelStoppedHours 0.003、statusCode HARVESTING） |
| `robot/robot-sample-002-partial.json` | 一部不正 | ロボットの JSON。不正・欠損の値を含む | 1 件 | `2026-10-09T02:00:00Z`。harvestCount が -3（負の値）、statusCode が `UNDEFINED_CODE`（未定義のコード）、standbyHours が null（欠損）、harvestSecondsPerFruit の項目がない。operatingHours 0.25、harvestOperatingHours 0.15、travelStoppedHours 0.003 |
| `robot/robot-sample-003-broken.json` | 壊れたファイル | JSON が途中で切れている（`{ "timestamp": "2026-10-09T02:15:00Z", "harvestCount": ` で終わる） | 解釈不能 | JSON として不正（閉じていない） |
| `robot/robot-sample-004-no-timestamp.json` | 一部不正（観測日時なし） | ロボットの JSON | 1 件 | `timestamp` がない。harvestCount 5 のみ |
| `environment-sensor/sensor-definition-sample-001.json` | 正常 | 環境センサーの JSON（定義のサンプル。全項目あり） | 1 件 | なし。`2026-10-09T02:00:00Z`（temperature 24.5、humidity 62.0、illuminance 48000、co2 650） |
| `environment-sensor/sensor-definition-sample-002-partial.json` | 一部欠損 | 環境センサーの JSON（定義のサンプル） | 1 件 | `timestamp` がタイムゾーンなし（`2026-10-09T11:10:00`）。humidity が null（欠損）、co2 の項目がない。temperature 25.1、illuminance 51000 |
| `environment-sensor/sensor-sample-001.json` | 正常（一部欠損の値を含む） | 環境センサーの JSON | 1 件 | temperature が null（欠損）。`2026-10-09T01:30:00Z`（humidity 59.0、illuminance 29500、co2 900） |
| `environment-sensor/sensor-sample-002-invalid.json` | 一部不正 | 環境センサーの JSON。不正な値を含む | 1 件 | `2026-10-09T01:45:00Z`。temperature が文字列 `"abc"`（数値でない）、humidity が 120（範囲外の値）。illuminance 30000、co2 880 |
| `environment-sensor/sensor-sample-003-bad-structure.json` | 壊れたファイル（構造が不正） | JSON としては正しいが、期待する構造と異なる。`id`（`SENSOR-SAMPLE-01`）と `data`（`time`・`temp` を持つ配列）を持つ | 構造が不正 | 最上位に `timestamp`・`temperature` などの項目がない。`data` の中は、`time` `2026-10-09T02:00:00Z`・`temp` 22.0 |
| `environment-sensor/sensor-sample-004-no-timestamp.json` | 一部不正（観測日時なし） | 環境センサーの JSON | 1 件 | `timestamp` がない（illuminance・co2 の項目もない）。temperature 22.0・humidity 50 のみ |

注: ここに書いたのは、ファイルの内容の事実。どのテストがどのファイルを使うかは、各テストファイルの断片に書く。

### playwright.config.ts（E2E）

- テストの置き場所: `testDir: './tests/e2e'`
- `testMatch`: `/(?:UC-\d{2}|scenario)-[a-z0-9-]+\.ts$/`（`UC-NN-...ts` と `scenario-...ts`）
- `outputDir`: `./test-result/e2e`（`E2E_PORT_OFFSET` を指定したインスタンスは、`./test-result/e2e-<ずらした値>`。HTML レポートも同様）
- `fullyParallel: false`、`workers: 1`（1 つのインスタンスの中。並列は、複数のインスタンスで行う。`pnpm test:e2e:parallel`）
- 既知の制約: 固定した時計の同一の瞬間に作った、ステータスの履歴は、同じキー（時刻だけ）に上書きされる。変更履歴は、キーに ID を含むため上書きされないが、同じ瞬間の並びは、作成順でなく ID の順になる。E2E は、時計を進めてから、次の操作を行う
- `reporter`: `list` と `html`（`outputFolder: './test-result/playwright-report'`。`E2E_PORT_OFFSET` を指定したインスタンスは、`./test-result/playwright-report-<ずらした値>`。`open: 'never'`）
- `use`: `baseURL` は `http://127.0.0.1:5173`（フロントエンド。バックエンドは 8787）、`video: 'off'`（既定。`E2E_VIDEO=1` のときだけ `{ mode: 'on', size: { width: 1280, height: 720 } }`）、`screenshot: 'on'`、`trace: 'retain-on-failure'`、`locale: 'ja-JP'`、`timezoneId: 'Asia/Tokyo'`
- `projects`: `chromium` のみ（`devices['Desktop Chrome']`、viewport 1280x720）
- `webServer`（2つ。どちらも `reuseExistingServer: false`。バックエンドは `timeout: 60000`、フロントエンドは `timeout: 300000`〔本番ビルドを含む〕）
  - バックエンド: `node --disable-warning=ExperimentalWarning src/backend/runtime/main.ts`、待機 URL は `http://127.0.0.1:8787/health`。環境変数は次のとおり。

    | 環境変数                        | 値                                                                                                                                    | ダミーか                                         |
    | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
    | `APP_MODE`                      | `test`                                                                                                                                | 設定値                                           |
    | `PORT`                          | `8787`                                                                                                                                | 設定値                                           |
    | `PERSISTENCE`                   | `memory`                                                                                                                              | 設定値                                           |
    | `DEV_API_ENABLED`               | `true`                                                                                                                                | 設定値（開発用 API は既定で無効。E2E では明示的に有効にする） |
    | `HTTP_FILE_SOURCE_ALLOW_PRIVATE` | `true`                                                                                                                               | 設定値（ファイルサーバーの接続設定の E2E が、手元の 127.0.0.1 のテスト用サーバーに接続するため。内部のアドレスの拒否は、既定で有効） |
    | `TRUSTED_PROXY_HOPS`            | `1`                                                                                                                                   | 設定値（接続元を、`X-Forwarded-For` で、テストごとに分ける。ログインの試行回数の制限が接続元ごとのため） |
    | `SEED_MODE`                     | `NONE`                                                                                                                                | 設定値                                           |
    | `INITIAL_USER_ID`               | `E2E_USER.userId` = `e2e-user`                                                                                                        | ダミー                                           |
    | `INITIAL_USER_NAME`             | `E2E_USER.userName` = `E2Eテスト用ユーザー`                                                                                           | ダミー                                           |
    | `INITIAL_USER_PASSWORD`         | `E2E_USER.password` = `Dummy-Passw0rd-e2e`                                                                                            | 明らかにダミー（e2e-user.ts のコメントにも明記） |
    | `LOG_LEVEL`                     | `warn`                                                                                                                                | 設定値                                           |
    | `INGESTION_RETRY_BASE_DELAY_MS` | `10`                                                                                                                                  | 設定値                                           |
    | `ROLE_DEFINITIONS_JSON`         | `E2E_ROLE_DEFINITIONS_JSON`（`{...DEFAULT_ROLE_CONFIG, "viewer":{"name":"閲覧者","permissions":["equipment:view-all","ingestion:read"]}}`） | 設定値                                           |
    | `INITIAL_USER_ROLE`             | `admin`                                                                                                                              | 設定値                                           |
    | `WEB_PUSH_PUBLIC_KEY`           | Base64 文字列（デコードすると `dummy-web-push-public-key-for-e2e-0123456789-abcdefghijklmnop-qrs`）                                   | ダミー（コメントにも「公開鍵（ダミー）」とある） |

  - フロントエンド: `node ../../node_modules/vite/bin/vite.js build --outDir <出力先> --emptyOutDir && node ../../node_modules/vite/bin/vite.js preview --outDir <出力先> --host 127.0.0.1 --port 5173 --strictPort`（`cwd: src/frontend`。出力先は `test-result/e2e-dist`。`E2E_PORT_OFFSET` を指定したインスタンスは、出力先が `test-result/e2e-dist-<ずらした値>`。ポート（バックエンド 8787・フロントエンド 5173）も、その値の分だけずれる）、待機 URL は `http://127.0.0.1:5173`。環境変数 `E2E_DEV_SERVER=1` のときは `node ../../node_modules/vite/bin/vite.js`（開発サーバー）、`E2E_FRONTEND_DIST` があるときは、ビルドせずに、そのディレクトリを配信する。環境変数の指定なし

### vitest.config.ts（単体・結合）

- プロジェクト（3つ）
  - `node`: 環境 `node`。include は `tests/unit/shared/**/*.test.ts`・`tests/unit/backend/**/*.test.ts`・`tests/unit/tooling/**/*.test.ts`・`tests/integration/**/*.test.ts`。`globalSetup` は `tests/support/dynamodb-local-global-setup.ts`（DynamoDB Local〔Java〕の用意）、`testTimeout` は 20000 ms
  - `infra`: 環境 `node`。include は `infra/test/**/*.test.ts`（IaC のテスト）。`testTimeout` は 30000 ms、`sequence.groupOrder` は 1（ほかのプロジェクトが終わってから実行する）
  - `frontend`: 環境 `jsdom`。include は `tests/unit/frontend/**/*.test.{ts,tsx}`。setupFiles は `tests/unit/frontend/setup.ts`
- カバレッジ: provider `v8`、`reportsDirectory: './test-result/coverage'`、reporter は `text-summary`・`html`・`lcov`・`json-summary`
- 対象（include）: `src/**/*.{ts,tsx}`・`infra/lib/**/*.ts`
- 除外（exclude）: `src/**/*.d.ts`、`src/frontend/main.tsx`、`src/backend/runtime/main.ts`・`data-backup-main.ts`・`initial-user-main.ts`・`demo-data-main.ts`、`src/frontend/vite.config.ts`（コメントの理由: 型定義のみ／ロジックを持たない起動のみのエントリ／ビルド・開発サーバーの設定）
- しきい値（thresholds）: lines 95、branches 95、functions 95、statements 95

