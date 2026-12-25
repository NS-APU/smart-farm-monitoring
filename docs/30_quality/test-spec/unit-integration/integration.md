# 単体・結合テストの仕様: 結合テスト

目的: 結合テストの単体・結合テスト（Vitest）の、対象のコード・概要・関連する UC・テストの検証内容を示す。テスト名・グループは、テストのコードと一致させる。

## `tests/integration/access-log.test.ts`

### 概要

アクセスログのテスト。アプリ全体（認証・ルート・ログ）を、テスト用の組み立てで動かす。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-access-log-001 | アクセスログ | 認証後のリクエストには、操作者（userId）と対象の設備（equipmentId）を残す。公開ルートには、操作者がない |

## `tests/integration/api-hardening.test.ts`

### 概要

API の堅牢化の結合テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-api-hardening-001 | セキュリティヘッダー | API・ヘルスチェックの応答に、CSP・フレーム禁止・参照元なし・HSTS・nosniff を付ける |
| I-api-hardening-002 | Web Push の購読の宛先 | 〈…〉 の宛先は、400 で拒否する |
| I-api-hardening-003 | Web Push の購読の宛先 | https のドメイン名の宛先は受け付ける。状態の問い合わせ・解除の endpoint も、同じ検証をする |
| I-api-hardening-004 | 対象の種類の検証 | 変更履歴の対象の種類は、定義にあるものだけ指定できる |
| I-api-hardening-005 | 対象の種類の検証 | 変更履歴の対象の ID は、空・長すぎる値を 400 で拒否する |
| I-api-hardening-006 | ユーザー管理の権限を持つ最後の利用者 | ユーザー管理の権限を持つ唯一の利用者を、権限のないロールへ変更することは、409 で拒否する |
| I-api-hardening-007 | ユーザー管理の権限を持つ最後の利用者 | ほかにユーザー管理の権限を持つ利用者がいれば、変更できる。権限を保つロールへの変更は、常にできる |
| I-api-hardening-012 | ユーザー管理の権限を持つ最後の利用者 | 更新は、読み出した版を送る。古い版の更新は、409（読み込み直す旨）で拒否し、記録を変えない |
| I-api-hardening-008 | 認証の事象のログ | ログインの成功・失敗・制限、ログアウトを、イベント名つきで記録し、パスワード・トークンは記録しない |
| I-api-hardening-009 | 認証の事象のログ | ログインに成功したら auth.login.succeeded、ログアウトしたら auth.logout を、操作者つきで記録する |
| I-api-hardening-010 | データの新しさ | 手動入力だけがある場合は、データを受信していない（NONE）。自動取り込みの観測値があれば、新しさを判定する |
| I-api-hardening-011 | データの新しさ | 削除済みの観測値は、データの新しさに数えない |

## `tests/integration/api.test.ts`

### 対象のコード

- `src/backend/presentation/create-app.ts`（Hono アプリの組み立て。共通ミドルウェア・ルートの登録。ルート表のすべてにハンドラがなければ、またルート表にないハンドラがあれば、組み立て時にエラー）
- `src/backend/presentation/route-table.ts`（`/api/v1` のルート一覧 ROUTE_TABLE。ルートごとの認可の要件 PUBLIC / LOGIN / 権限、対応する UC を宣言）
- `src/backend/presentation/middleware.ts`・`errors.ts`（リクエスト識別子・キャッシュ禁止ヘッダー・認証・認可・共通エラー形式）
- `src/backend/presentation/handlers.ts`・`dev-routes.ts`（各ルートのハンドラ。開発用 API `/dev/*`）
- `src/backend/infrastructure/local/local-auth.ts`（ローカルの認証。ログイン失敗の回数制限 LOGIN_FAILURE_LIMIT = 5、トークン発行）
- `src/backend/infrastructure/logging/json-logger.ts`（JSON ログ。秘密情報を出力しないことの検証対象）
- `src/backend/application/query/dashboard-query.ts`・`src/backend/application/notification/notification-service.ts`（ダッシュボードの取得、通知の一覧・既読）

### 概要

`/api/v1` の API を、Hono アプリの `app.request` で直接呼び出す結合テスト（HTTP サーバーは起動しない）。次を検証する。

- 共通事項: ヘルスチェック、リクエスト識別子とキャッシュ禁止ヘッダー、404・500・413 の共通のエラー形式。
- 認証（UC-13）: ログイン・失敗・入力不正・回数制限（429）・更新とログアウト・ログに秘密情報を出さないこと・トークンの有効期限。
- 認証・認可（全ルート）: ルート表（ROUTE_TABLE）の全ルートについて、未認証は 401、ロールごとの権限（3ロールの設定）は 403 または認可通過。`it.each` で展開される各ケースを、メソッド・パス・必要な権限ごとに本書に記載する。
- 設備・ステータスコード・ダッシュボード・通知の API の取得・絞り込み・不正なクエリ・既読。ダッシュボードの ETag と 304。
- 開発用 API（`/dev/*`）: 認証が必要・本番相当では登録しない・時計・スケジューラ・ジョブ・モック・リセット。

共通の準備（`tests/support/test-context.ts`）:

- `createTestContext`: 環境 APP_MODE=test、PERSISTENCE=memory（メモリ上のデータ）。初期ユーザーは TEST_USER（userId `test-user`、パスワード `Dummy-Passw0rd-test` のダミー値）。時計は制御可能な時計で、TEST_NOW（2026-10-09T03:00:00Z、日本時間 12:00）に固定。識別子は連番（`test` 接頭辞）、ログは既定で出力しない（NULL_LOGGER）。`createContainer` で組み立て、`initialize` する。
- `context.login`: TEST_USER で POST /api/v1/auth/login し、アクセストークンを返す。`context.request(path, {method, body, token, headers})`: トークン省略時はログインし、`/api/v1` + path を Bearer 認証で呼ぶ（本文があれば JSON）。
- `addUserAndLogin(context, {userId, role})`: ユーザーを保存してログインし、トークンを返す（パスワードは既定 `Dummy-Passw0rd-extra`）。`THREE_ROLES_JSON`: ロールの設定の例（admin は 10 権限すべて、evaluator は manual-entry:write・criteria:edit・ingestion:run・ingestion:read・audit:read の 5 権限、viewer は権限なし）。
- `tests/support/builders.ts`: `equipmentSet`（ハウス HOUSE-T1、ロボット ROBOT-T1、センサー SENSOR-T1）、`observation`（合成の観測値）。`withEquipment`（`test-context.ts`）は、テストコンテキストに設備 3 件を保存する。`withSourceFilePaths(context)` は、ハウス以外の設備に、ファイルのパス（`sourceFilePath`）を設定して、自動取り込みの対象にする。

### 関連する UC

UC-13（認証）、UC-01（ダッシュボード）、UC-05・UC-22（通知）、UC-12・UC-17（設備・ステータスコードの参照）。全ルートの認証・認可の表は、ルート表（route-table.ts）の useCases に従い、UC-01〜UC-24 の各 API のルートにまたがる。共通事項・開発用 API は「（UC に直接対応しない基盤: API の共通処理・開発用 API）」。

### テスト詳細

#### 共通事項

| ID        | テスト名                                                               | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-001 | ヘルスチェックは認証なしで応答し、外部の状態に依存しない | 前提: HTTP のテスト用ファイルサーバー（`useHttpFileServer`。内部のアドレスへの接続を許可する `HTTP_FILES_ENV`）を使うコンテキストで、農業情報基盤のモックの障害（`faults.federation`）とファイルサーバーの障害（`files.faults`）を、どちらも mode=DOWN にする。操作: 認証なしで GET /health。期待: 200、本文が `{status: 'ok', time: TEST_NOW の ISO 文字列}` |
| I-api-002 | 応答に、リクエストの識別子を付け、運用データをキャッシュさせない       | 操作: GET /health を 3 回（ヘッダーなし、x-request-id: `request-12345`、x-request-id: `bad id with spaces`）。期待: ヘッダーなしの応答の x-request-id は 36 文字の UUID 形式（`^[0-9a-f-]{36}$`）、`request-12345` はそのまま返る、空白を含む値は返らない（別の値になる）、ヘッダーなしの応答の cache-control が `no-store`、x-content-type-options が `nosniff` |
| I-api-003 | 存在しないパスは、共通のエラー形式で 404 を返す                        | 操作: GET /api/v1/nothing（認証なし）。期待: 404、エラー形式（ErrorResponseSchema）の code が NOT_FOUND                                                                                                                                                                                                                                                          |
| I-api-004 | 想定外のエラーは、500 と汎用のメッセージだけを返し、内部情報を含めない | 前提: 設備リポジトリの `list` が `Error('C:\secret\internal\path.ts: SELECT * FROM users')` で reject するようにスパイ。操作: 認証つきで GET /equipment。期待: 500。応答本文の文字列に `secret`・`SELECT` を含まない。本文が `{error: {code: 'INTERNAL_ERROR'}}` を含む                                                                                          |
| I-api-005 | 大きすぎるリクエストは、413 で拒否する                                 | 操作: POST /api/v1/auth/login に、content-length 2MiB（2 * 1024 * 1024）、本文 `x` を 2MiB 分。期待: 413、エラーの code が VALIDATION_ERROR                                                                                                                                                                                                                      |

#### 認証（UC-13）

| ID        | テスト名                                                                                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-006 | ログインすると、アクセストークン・リフレッシュトークン・有効期限・利用者（権限つき）を返す                                       | 操作: POST /api/v1/auth/login に TEST_USER の userId・パスワード。期待: 200。本文が LoginResponseSchema に適合。user が userId `test-user`・userName `テストユーザー`・role `admin`。permissions が 10 件（既定の最初のユーザーは、管理者で、全権限）。accessTokenExpiresAt が TEST_NOW の 30 分後                                                                                                                                                                                                                                                                                                                                                                                                                          |
| I-api-007 | 認証に失敗したら、原因を特定できないメッセージで 401 を返す                                                                      | 操作: ログインを 2 回（正しいユーザーで誤ったパスワード `wrong`、存在しないユーザー `nobody` でパスワード `wrong`）。期待: 前者が 401。2 つのエラー本文が完全に等しい。メッセージが `ユーザーIDまたはパスワードが正しくありません。`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| I-api-008 | 入力が不正なら、項目ごとのエラーつきの 400 を返す                                                                                | 操作: ログインに本文 `{}`、および本文 `{`（JSON として不正）。期待: `{}` は 400 で、fields に name が userId の要素と password の要素を含む。`{` は 400 で code が VALIDATION_ERROR                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| I-api-009 | 同じ接続元（X-Forwarded-For）からの失敗が続くと、429 で一時的に拒否する                                                          | 前提: 環境 TRUSTED_PROXY_HOPS=1（信頼するプロキシが 1 段。末尾の値を接続元として数える）。操作: x-forwarded-for `203.0.113.{n}, 192.0.2.1`（n は 1〜5 の連番）から、誤ったパスワードで LOGIN_FAILURE_LIMIT 回（5 回）ログイン。次に、x-forwarded-for `198.51.100.7, 192.0.2.1` から正しいパスワードでログイン、x-forwarded-for `198.51.100.7, 192.0.2.2` から正しいパスワードでログイン。期待: 失敗 5 回は各 401。末尾が `192.0.2.1` の正しいパスワードのログインは 429。末尾が `192.0.2.2` は 200                                                                                                                                                                                                                                                                                                                                                                     |
| I-api-010 | リフレッシュトークンでセッションを更新でき、ログアウトでトークンが無効になる                                                     | 操作: ログイン → POST /auth/refresh（ログインのリフレッシュトークン）→ 更新後のアクセストークンで POST /auth/logout → 同トークンで GET /equipment → 最初のリフレッシュトークンで再度 POST /auth/refresh。期待: 更新 200、ログアウト 204、ログアウト後の GET /equipment は 401、使用済みのリフレッシュトークンの再利用は 401                                                                                                                                                                                                                                                                                                                                                                                |
| I-api-011 | トークンなしでログアウトすると、401 を返す（ログアウトは要ログイン）                                                             | 操作: トークンなしで POST /api/v1/auth/logout。期待: 401                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| I-api-012 | ログ・応答に、パスワード・トークン・パスワードのハッシュを出力しない（ログインの成功・失敗・制限・更新・ログアウト・認証エラー） | 前提: JSON ロガー（最小レベル debug）の出力を配列に集める。環境 TRUSTED_PROXY_HOPS=1（x-forwarded-for の値を接続元として使う）。操作: 誤ったパスワード `Wrong-Passw0rd-dummy` で `192.0.2.50` から 5 回失敗、同じ接続元で正しいパスワード（制限される）、`192.0.2.51` から正しいパスワードでログイン、リフレッシュ、ログアウト、更新後トークンで GET /equipment（401）、`Bearer invalid-token-dummy` で GET /api/v1/equipment。期待: ログ行が 1 行以上、パスワードのハッシュが空でない。ログ全体に、正しいパスワード・誤ったパスワード・ログインとリフレッシュ後のアクセストークン・リフレッシュトークン・`invalid-token-dummy`・パスワードのハッシュのいずれも含まれない。ログイン・リフレッシュの応答本文に、パスワードのハッシュを含まず、ログイン応答に `scrypt` を含まない |
| I-api-013 | アクセストークンの有効期限が切れたら 401 を返す                                                                                  | 操作: ログインして、時計を 31 分進め、そのトークンで GET /equipment。期待: 401（有効期限は I-api-006 で 30 分）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

#### 認証・認可（全ルート）

共通: ルート表 ROUTE_TABLE のうち access が PUBLIC でないルート（64 ルート）が、`it.each` で展開される。パスの `:xxx` 形式のパラメータは `x` に置換して呼ぶ。必要な権限の列挙値は、route-table.ts の access（`LOGIN` は要ログインのみで権限なし）。

| ID        | テスト名                                                                                                                                          | 検証内容（前提・操作・期待結果）                                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

**未認証・無効なトークンは 401（全ルートの展開。メソッド・パス・必要な権限）**

| ID        | テスト名                                                                   | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                      |
| --------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-015 | POST /auth/logout: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/auth/logout に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-131 | POST /auth/password: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/auth/password に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-132 | PUT /auth/profile: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/auth/profile に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-016 | GET /equipment: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/equipment に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-133 | GET /equipment/deletions: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/equipment/deletions に送る（必要な権限: equipment:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-017 | POST /equipment: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/equipment に送る（必要な権限: equipment:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-018 | PUT /equipment/:equipmentId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/equipment/x に送る（必要な権限: equipment:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-019 | DELETE /equipment/:equipmentId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で DELETE /api/v1/equipment/x に送る（必要な権限: equipment:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-020 | GET /dashboard: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/dashboard に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-021 | GET /viewpoints/:viewpointId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/viewpoints/x に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-022 | GET /viewpoints/:viewpointId/series: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/viewpoints/x/series に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-023 | GET /viewpoints/:viewpointId/criteria: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/viewpoints/x/criteria に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-024 | PUT /viewpoints/:viewpointId/criteria: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/viewpoints/x/criteria に送る（必要な権限: criteria:edit。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-134 | POST /viewpoints/:viewpointId/criteria/preview: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/viewpoints/x/criteria/preview に送る（必要な権限: criteria:edit。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-025 | POST /viewpoints/:viewpointId/criteria/reset: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/viewpoints/x/criteria/reset に送る（必要な権限: criteria:edit。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-026 | GET /observations: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/observations に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-135 | GET /observations/measurements: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/observations/measurements に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-027 | POST /manual-entries: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/manual-entries に送る（必要な権限: manual-entry:write。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-028 | GET /manual-entries: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/manual-entries に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-029 | PUT /manual-entries/:entryId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/manual-entries/x に送る（必要な権限: manual-entry:write。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-030 | DELETE /manual-entries/:entryId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で DELETE /api/v1/manual-entries/x に送る（必要な権限: manual-entry:write。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-031 | GET /audit-logs: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/audit-logs に送る（必要な権限: audit:read。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-032 | GET /status-codes: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/status-codes に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-136 | GET /status-codes/unregistered: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/status-codes/unregistered に送る（必要な権限: status-code:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-033 | POST /status-codes: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/status-codes に送る（必要な権限: status-code:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-034 | PUT /status-codes/:code: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/status-codes/x に送る（必要な権限: status-code:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-035 | DELETE /status-codes/:code: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で DELETE /api/v1/status-codes/x に送る（必要な権限: status-code:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-036 | GET /notifications: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/notifications に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-037 | GET /notifications/unread-count: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/notifications/unread-count に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-038 | POST /notifications/read-all: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/notifications/read-all に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-039 | POST /notifications/:notificationId/read: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/notifications/x/read に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-137 | POST /notifications/:notificationId/memos: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/notifications/x/memos に送る（必要な権限: manual-entry:write。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-138 | GET /notifications/:notificationId/memos: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/notifications/x/memos に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-040 | POST /push-subscription/status: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/push-subscription/status に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-041 | PUT /push-subscription: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/push-subscription に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-042 | DELETE /push-subscription: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で DELETE /api/v1/push-subscription に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-139 | POST /push-subscription/test: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/push-subscription/test に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-043 | GET /ingestion/settings: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/ingestion/settings に送る（必要な権限: ingestion:read。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-044 | PUT /ingestion/equipment/:equipmentId/settings: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/ingestion/equipment/x/settings に送る（必要な権限: ingestion:configure。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-046 | POST /ingestion/:sourceId/run: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/ingestion/x/run に送る（必要な権限: ingestion:run。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-140 | PUT /ingestion/equipment/:equipmentId/connection: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/ingestion/equipment/x/connection に送る（必要な権限: ingestion:configure。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-141 | DELETE /ingestion/equipment/:equipmentId/connection: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で DELETE /api/v1/ingestion/equipment/x/connection に送る（必要な権限: ingestion:configure。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-142 | PUT /ingestion/equipment/:equipmentId/credentials: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/ingestion/equipment/x/credentials に送る（必要な権限: ingestion:configure。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-143 | POST /ingestion/equipment/:equipmentId/test: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/ingestion/equipment/x/test に送る（必要な権限: ingestion:run。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-144 | POST /ingestion/equipment/:equipmentId/source-file/check: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/ingestion/equipment/x/source-file/check に送る（必要な権限: ingestion:configure。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-145 | PUT /ingestion/equipment/:equipmentId/source-file: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/ingestion/equipment/x/source-file に送る（必要な権限: ingestion:configure。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-047 | GET /ingestion/logs: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/ingestion/logs に送る（必要な権限: ingestion:read。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-146 | GET /federation/settings: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/federation/settings に送る（必要な権限: ingestion:read。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-147 | PUT /federation/settings: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/federation/settings に送る（必要な権限: ingestion:configure。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-148 | POST /federation/test: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/federation/test に送る（必要な権限: ingestion:run。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-048 | GET /federation/logs: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/federation/logs に送る（必要な権限: ingestion:read。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-149 | GET /ingestion/facility-logs: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/ingestion/facility-logs に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-150 | GET /federation/facility-logs: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/federation/facility-logs に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-049 | GET /users: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/users に送る（必要な権限: user:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-050 | POST /users: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/users に送る（必要な権限: user:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-051 | PUT /users/:userId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/users/x に送る（必要な権限: user:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-052 | DELETE /users/:userId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で DELETE /api/v1/users/x に送る（必要な権限: user:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-151 | GET /facility-access: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/facility-access に送る（必要な権限: user:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-152 | PUT /facility-access/:facilityId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/facility-access/x に送る（必要な権限: user:manage。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-175 | POST /interventions: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で POST /api/v1/interventions に送る（必要な権限: manual-entry:write。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-176 | GET /interventions: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/interventions に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-177 | GET /interventions/summary: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で GET /api/v1/interventions/summary に送る（必要な権限: なし（要ログイン）。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-178 | PUT /interventions/:interventionId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で PUT /api/v1/interventions/x に送る（必要な権限: manual-entry:write。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |
| I-api-179 | DELETE /interventions/:interventionId: 未認証・無効なトークンは 401 | 3種のリクエスト（(1) 認証ヘッダなし、(2) Authorization: Bearer invalid-token、(3) Authorization: Basic abc）を app.request で DELETE /api/v1/interventions/x に送る（必要な権限: manual-entry:write。パスのパラメータは x に置換）。3件とも HTTP 401 で、エラー形式の code が UNAUTHENTICATED |

**ロールごとの権限（3ロールの設定でも、設定の変更だけで成り立つ）**
共通の前提（`threeRoles`）: 環境 ROLE_DEFINITIONS_JSON に THREE_ROLES_JSON を渡して createTestContext。トークンは、admin（初期ユーザー TEST_USER。ロールの設定の先頭＝admin のロールが割り当たる。`context.login` で取得）、evaluator（userId `evaluator-1`、role evaluator）、viewer（`viewer-1`、role viewer）、stranger（`stranger-1`、role `unknown-role`＝設定にないロール）。各ルートを、4 者のトークンで、本文なし、パラメータを x にして呼ぶ。「認可を通る」は、ステータスが 401 でも 403 でもないこと（パラメータが x や本文なしのため、400・404 などになってもよい）。期待の共通: 管理者は認可を通る。要ログインのルートは、閲覧者と stranger も認可を通る（評価者は検証しない）。権限が必要なルートは、閲覧者と stranger が 403。評価者は、権限が manual-entry:write・criteria:edit・ingestion:run・ingestion:read・audit:read のいずれかなら認可を通り、それ以外（equipment:manage・ingestion:configure・status-code:manage・user:manage）なら通らない（401 または 403）。

| ID        | テスト名                                                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                   |
| --------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-api-053 | POST /auth/logout: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/auth/logout を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-153 | POST /auth/password: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/auth/password を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-154 | PUT /auth/profile: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/auth/profile を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-054 | GET /equipment: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/equipment を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-155 | GET /equipment/deletions: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/equipment/deletions を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: equipment:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-055 | POST /equipment: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/equipment を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: equipment:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-056 | PUT /equipment/:equipmentId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/equipment/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: equipment:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-057 | DELETE /equipment/:equipmentId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、DELETE /api/v1/equipment/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: equipment:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-058 | GET /dashboard: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/dashboard を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-059 | GET /viewpoints/:viewpointId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/viewpoints/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-060 | GET /viewpoints/:viewpointId/series: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/viewpoints/x/series を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-061 | GET /viewpoints/:viewpointId/criteria: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/viewpoints/x/criteria を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-062 | PUT /viewpoints/:viewpointId/criteria: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/viewpoints/x/criteria を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: criteria:edit。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-156 | POST /viewpoints/:viewpointId/criteria/preview: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/viewpoints/x/criteria/preview を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: criteria:edit。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-063 | POST /viewpoints/:viewpointId/criteria/reset: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/viewpoints/x/criteria/reset を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: criteria:edit。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-064 | GET /observations: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/observations を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-157 | GET /observations/measurements: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/observations/measurements を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-065 | POST /manual-entries: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/manual-entries を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: manual-entry:write。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-066 | GET /manual-entries: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/manual-entries を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-067 | PUT /manual-entries/:entryId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/manual-entries/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: manual-entry:write。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-068 | DELETE /manual-entries/:entryId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、DELETE /api/v1/manual-entries/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: manual-entry:write。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-069 | GET /audit-logs: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/audit-logs を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: audit:read。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-070 | GET /status-codes: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/status-codes を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-158 | GET /status-codes/unregistered: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/status-codes/unregistered を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: status-code:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-071 | POST /status-codes: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/status-codes を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: status-code:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-072 | PUT /status-codes/:code: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/status-codes/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: status-code:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-073 | DELETE /status-codes/:code: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、DELETE /api/v1/status-codes/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: status-code:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-074 | GET /notifications: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/notifications を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-075 | GET /notifications/unread-count: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/notifications/unread-count を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-076 | POST /notifications/read-all: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/notifications/read-all を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-077 | POST /notifications/:notificationId/read: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/notifications/x/read を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-159 | POST /notifications/:notificationId/memos: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/notifications/x/memos を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: manual-entry:write。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-160 | GET /notifications/:notificationId/memos: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/notifications/x/memos を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-078 | POST /push-subscription/status: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/push-subscription/status を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-079 | PUT /push-subscription: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/push-subscription を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-080 | DELETE /push-subscription: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、DELETE /api/v1/push-subscription を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-161 | POST /push-subscription/test: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/push-subscription/test を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-081 | GET /ingestion/settings: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/ingestion/settings を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:read。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-082 | PUT /ingestion/equipment/:equipmentId/settings: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/ingestion/equipment/x/settings を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:configure。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-084 | POST /ingestion/:sourceId/run: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/ingestion/x/run を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:run。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-162 | PUT /ingestion/equipment/:equipmentId/connection: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/ingestion/equipment/x/connection を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:configure。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-163 | DELETE /ingestion/equipment/:equipmentId/connection: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、DELETE /api/v1/ingestion/equipment/x/connection を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:configure。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-164 | PUT /ingestion/equipment/:equipmentId/credentials: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/ingestion/equipment/x/credentials を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:configure。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-165 | POST /ingestion/equipment/:equipmentId/test: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/ingestion/equipment/x/test を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:run。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-166 | POST /ingestion/equipment/:equipmentId/source-file/check: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/ingestion/equipment/x/source-file/check を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:configure。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-167 | PUT /ingestion/equipment/:equipmentId/source-file: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/ingestion/equipment/x/source-file を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:configure。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-085 | GET /ingestion/logs: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/ingestion/logs を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:read。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-168 | GET /federation/settings: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/federation/settings を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:read。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-169 | PUT /federation/settings: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/federation/settings を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:configure。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-170 | POST /federation/test: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/federation/test を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:run。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-086 | GET /federation/logs: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/federation/logs を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: ingestion:read。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-171 | GET /ingestion/facility-logs: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/ingestion/facility-logs を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-172 | GET /federation/facility-logs: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/federation/facility-logs を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-087 | GET /users: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/users を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: user:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-088 | POST /users: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/users を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: user:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-089 | PUT /users/:userId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/users/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: user:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-090 | DELETE /users/:userId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、DELETE /api/v1/users/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: user:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-173 | GET /facility-access: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/facility-access を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: user:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-174 | PUT /facility-access/:facilityId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/facility-access/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: user:manage。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持たないため、401 または 403 になる（「401・403 ではない」が偽であることを検証） |
| I-api-180 | POST /interventions: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、POST /api/v1/interventions を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: manual-entry:write。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-181 | GET /interventions: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/interventions を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-182 | GET /interventions/summary: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、GET /api/v1/interventions/summary を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: なし（要ログイン）。管理者・閲覧者・権限のないロール（unknown-role）の3つは、いずれも 401・403 ではない（認可を通る。評価者の結果は検証しない） |
| I-api-183 | PUT /interventions/:interventionId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、PUT /api/v1/interventions/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: manual-entry:write。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-184 | DELETE /interventions/:interventionId: 権限がないロールは 403、権限があるロールは認可を通る | 3ロール設定で、管理者・評価者・閲覧者・unknown-role の4者のトークンから、DELETE /api/v1/interventions/x を本文なしで呼ぶ（context.request。パラメータは x に置換）。必要な権限: manual-entry:write。管理者は 401・403 ではない。閲覧者・unknown-role は 403。評価者は、この権限を持つため 401・403 ではない |
| I-api-091 | 権限のない操作は、共通のエラー形式で 403 を返す                                                    | 前提: 3 ロールの設定。操作: 閲覧者（viewer-1）のトークンで POST /equipment。期待: 403。エラーが `{code: 'FORBIDDEN', message: 'この操作を行う権限がありません。'}` を含む                                                                                                                                                                                            |
| I-api-092 | ログイン応答の権限は、ロールの設定に従う                                                           | 前提: 3 ロールの設定（`threeRoles`。viewer-1 を含む 4 者を登録済み）。操作: viewer-1 / `Dummy-Passw0rd-extra` で POST /auth/login。期待: 応答の user.permissions が空配列                                                                                                                                                                                                          |

#### 設備・ステータスコード（UC-12, UC-17 の参照）

| ID        | テスト名                                                | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                   |
| --------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-093 | 設備を、ハウス → ロボット／センサーの階層で返す         | 前提: 設備 3 件（ハウス HOUSE-T1、ロボット ROBOT-T1、センサー SENSOR-T1）を保存。操作: 認証つきで GET /equipment。期待: EquipmentTreeResponseSchema に適合。facilities が 1 件で、facility.equipmentId が HOUSE-T1。children の equipmentType を並べ替えると `['ROBOT', 'SENSOR']` |
| I-api-094 | 設備が未登録なら、空の階層を返す                        | 前提: 設備なし。操作: GET /equipment。期待: 本文が `{facilities: []}`                                                                                                                                                                                                              |
| I-api-095 | ステータスコードの初期の定義（8件）を、コード値順に返す | 前提: 初期データのみ。操作: GET /status-codes。期待: items の code が順に `FALLEN`・`HARVESTING`・`HARVEST_ERROR`・`LOW_BATTERY`・`RUNNING`・`RUNNING_ERROR`・`STANDBY`・`STOPPED`（8 件）。FALLEN の category が `ERROR`                                                          |

#### ダッシュボード（UC-01）

| ID        | テスト名                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                               |
| --------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-096 | 設備を省略すると、最初のハウスの全観点を、スキーマに合う形で返す | 前提: 設備 3 件。ハウス以外の設備に `withSourceFilePaths` でファイルのパスを設定（自動取り込みの対象にする）。センサー SENSOR-T1 の temperatureCelsius = 20 を TEST_NOW の 1 分前の時刻で保存し、evaluateAll('DEV')。操作: GET /dashboard（クエリなし）。期待: 200。DashboardResponseSchema に適合。equipmentId が HOUSE-T1、horizon が LONG、periodDays が 30、dataFreshness が FRESH。viewpoints が 10 件 |
| I-api-097 | 設備・視点・長期の期間を、クエリで指定できる                     | 前提: 設備 3 件、evaluateAll('DEV')（観測値なし）。操作: GET /dashboard?equipmentId=SENSOR-T1&horizon=SHORT&periodDays=30。期待: DashboardResponseSchema に適合。equipmentId が SENSOR-T1、horizon が SHORT、periodDays が 30。viewpoints が 1 件                                                             |
| I-api-098 | クエリが不正（horizon=MIDDLE）なら 400                           | 前提: 設備 3 件。操作: GET /dashboard?horizon=MIDDLE（horizon の許容値外）。期待: 400、エラーの code が VALIDATION_ERROR                                                                                                                                                                                       |
| I-api-099 | クエリが不正（periodDays=5）なら 400                             | 操作: GET /dashboard?periodDays=5（許容する期間外）。期待: 400、code が VALIDATION_ERROR                                                                                                                                                                                                                       |
| I-api-100 | クエリが不正（periodDays=abc）なら 400                           | 操作: GET /dashboard?periodDays=abc（数値でない）。期待: 400、code が VALIDATION_ERROR                                                                                                                                                                                                                         |
| I-api-101 | クエリが不正（equipmentId=%E6%97%A5%E6%9C%AC）なら 400           | 操作: GET /dashboard?equipmentId=%E6%97%A5%E6%9C%AC（URL エンコードされた「日本」。設備 ID の形式に合わない値）。期待: 400、code が VALIDATION_ERROR                                                                                                                                                           |
| I-api-102 | 設備が未登録、または指定した設備がなければ 404                   | 前提: 設備なしのコンテキストと、設備 3 件のコンテキスト。操作: 前者で GET /dashboard、後者で GET /dashboard?equipmentId=NONE。期待: どちらも 404                                                                                                                                                               |

**更新の読み直し（FR-6.7）: 変化がなければ、小さな応答（304）を返す。** 共通の前提（`withEvaluatedData`）: 設備 3 件、センサーの temperatureCelsius = 20（TEST_NOW の 1 分前）を保存し、evaluateAll('DEV')。

| ID        | テスト名                                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-103 | 応答に ETag を付け、同じ内容で If-None-Match を付けると、本文のない 304 を返す       | 操作: GET /dashboard で etag ヘッダーを取得し、その値を If-None-Match に付けて再度 GET /dashboard。期待: 最初の etag が `^"[0-9a-f]+"$` の形式。2 回目は 304、本文が空文字、etag が最初と同じ、cache-control が `no-store`                                                                         |
| I-api-104 | 弱い比較（W/）・複数の値・ワイルドカードの If-None-Match でも、一致すれば 304 を返す | 操作: 取得した etag に対し、If-None-Match を `W/{etag}`、`"other", {etag}`（複数の値）、`*` の 3 通りで GET /dashboard。期待: 3 通りとも 304                                                                                                                                                       |
| I-api-105 | 一致しない、または評価結果が変わったときは、200 と新しい ETag を返す                 | 操作: (1) 現在の etag（before）を取得 → If-None-Match `"unknown"` で GET。(2) センサーの temperatureCelsius = 40（TEST_NOW の 30 秒前）を保存して evaluateAll('DEV') し、If-None-Match に before を付けて GET。期待: (1) は 200 で、etag が before と同じ。(2) は 200 で、etag が before と異なる |
| I-api-106 | 認証していなければ、If-None-Match があっても 401 を返す（304 で認証を回避できない）  | 操作: etag を取得し、認証ヘッダーなしで If-None-Match にその etag を付けて GET /api/v1/dashboard。期待: 401                                                                                                                                                                                        |

#### 通知（UC-05, UC-22）

共通の前提（`withNotifications`）: 設備 3 件、「期間の評価」を正常に保つ過去の観測（センサーの temperatureCelsius = 20 を 10 件、TEST_NOW の 48〜57 時間前。「現在」の窓の外）と、センサーの temperatureCelsius = 30（TEST_NOW の 1 分前）を保存し、evaluateAll('DEV')。これで、通知が 2 件できる（環境適応性のセンサーの「現在」、データ活用度合いのハウス。ADR-0033。evaluation-notification.test.ts の I-evaluation-notification-007 参照）。

| ID        | テスト名                                                       | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                          |
| --------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-107 | 通知を新しい順に一覧し、未読の件数を返す                       | 操作: GET /notifications、GET /notifications/unread-count。期待: 一覧が NotificationListResponseSchema に適合し、items が 2 件、すべて readState が UNREAD。先頭の kind が STATUS_CHANGE。先頭に dedupKey の項目がない。未読件数が `{unreadCount: 2}` |
| I-api-108 | 種別・既読／未読で絞り込め、ページ分割できる                   | 操作: GET /notifications?limit=1、その nextCursor を cursor に付けて ?limit=1&cursor=...、?kind=INGESTION_FAILURE、?readState=UNREAD。期待: 1 ページ目 1 件で nextCursor が null でない。2 ページ目 1 件で nextCursor が null。kind=INGESTION_FAILURE の items が空。readState=UNREAD の items が 2 件 |
| I-api-109 | 一覧のクエリが不正（limit=0）なら 400                          | 操作: GET /notifications?limit=0（最小値 1 の下）。期待: 400                                                                                                                                                                                                                                                              |
| I-api-110 | 一覧のクエリが不正（limit=101）なら 400                        | 操作: GET /notifications?limit=101（最大値 100 の上）。期待: 400                                                                                                                                                                                                                                                          |
| I-api-111 | 一覧のクエリが不正（kind=OTHER）なら 400                       | 操作: GET /notifications?kind=OTHER（種別の許容値外）。期待: 400                                                                                                                                                                                                                                                          |
| I-api-112 | 一覧のクエリが不正（readState=SEEN）なら 400                   | 操作: GET /notifications?readState=SEEN（許容値外）。期待: 400                                                                                                                                                                                                                                                            |
| I-api-113 | 一覧のクエリが不正（cursor=%21%21）なら 400                    | 操作: GET /notifications?cursor=%21%21（`!!`。カーソルとして不正）。期待: 400                                                                                                                                                                                                                                             |
| I-api-114 | 個別に既読にでき、未読の件数に反映される。存在しない通知は 404 | 操作: 一覧の先頭の通知を POST /notifications/{id}/read、存在しない `none` を POST /notifications/none/read、その後 GET /notifications/unread-count、GET /notifications?readState=READ。期待: 既読にした応答が 204、存在しない通知が 404、未読件数が `{unreadCount: 1}`、既読の一覧の notificationId が既読にした 1 件のみ |
| I-api-116 | 一括の既読の本文が不正なら 400                                 | 操作: POST /notifications/read-all に、本文 `{kind: 'OTHER'}`、本文が JSON でない `x`（認証つき）、本文 `{readState: 'UNREAD'}`（until なし）、本文 `{readState: 'UNREAD', until: '2099-01-01T00:00:00.000Z'}`。期待: `{kind: 'OTHER'}` が 400、JSON でない本文が 400、until のない `{readState: 'UNREAD'}` が 400、until つきの `{readState: 'UNREAD', until}` は 200                                                                                                    |

#### 開発用 API（ローカル・テストのみ）

| ID        | テスト名                                                                                   | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-api-117 | 認証が必要                                                                                 | 操作: 認証なしで GET /api/v1/dev/clock。期待: 401                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| I-api-118 | ルート一覧のすべてにハンドラがある。ハンドラのないルートがあれば、組み立て時にエラーにする | 操作: `createApp(container)`（ROUTE_TABLE のまま）と、ROUTE_TABLE に `GET /no-handler`（access LOGIN）を足した表で `createApp(container, 表)`。期待: 前者は例外なし。後者は、メッセージに `GET /no-handler` を含む例外                                                                                                                                                                                                                                                                                                                                                                                  |
| I-api-119 | 本番相当（dev なし）では、ルートを登録しない                                               | 前提: `createApp({...container, dev: undefined})`。操作: 認証つきで GET /api/v1/dev/clock。期待: 404                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| I-api-120 | 時計を固定・進行・解除できる                                                               | 操作: GET /dev/clock、PUT /dev/clock（本文 `{at: '2026-10-09T03:10:00.000Z', mode: 'FREEZE'}`）、POST /dev/clock/advance（`{minutes: 15}`）、PUT /dev/clock（`{mode: 'RUNNING'}`）、PUT /dev/clock（本文 `{}`）。期待: 取得は `{now: TEST_NOW の ISO 文字列, frozen: true}`。固定は `{now: '2026-10-09T03:10:00.000Z', frozen: true}`。15 分進めると `{now: '2026-10-09T03:25:00.000Z', frozen: true}`。RUNNING で frozen が false。本文 `{}` は 200                                                                                                                                                    |
| I-api-121 | スケジューラとジョブを、手動で起動できる。存在しないジョブは 404                           | 前提: 設備 3 件。操作: POST /dev/scheduler/tick、POST /dev/jobs/JB-02/run、POST /dev/jobs/JB-99/run。期待: tick の応答が `{executed: ['JB-01', 'JB-02', 'JB-03', 'JB-04', 'JB-05']}`。JB-02 の応答が jobId `JB-02` で summary.equipmentEvaluated が 3。JB-99 が 404                                                                                                                                                                                                                                                                                                                                              |
| I-api-123 | モックが受け取った連携・配信の内容を確認できる                                             | 前提: 設備 3 件。evaluateAll('DEV') のあと、ジョブ JB-03 を `jobRunner.run` で実行。操作: GET /dev/mocks/federation/received、GET /dev/mocks/web-push/delivered。期待: federation/received の items が 1 件以上。web-push/delivered が `{items: []}`（購読がないため）                                                                                                                                                                                                                                                                                                                                 |
| I-api-124 | データをリセットし、初期データ（と、指定ならデモデータ）を入れ直す                         | 前提: 設備 3 件（HOUSE-T1 系）。操作: POST /dev/reset（本文なし）→ トークンなしで（context.request が再ログイン）GET /equipment → POST /dev/reset（本文 `{seed: 'DEMO'}`、再ログイン）→ GET /equipment → GET /status-codes。期待: リセットが 204、そのあとの設備の階層が `facilities: []`。DEMO のリセットが 204、そのあとの facilities[0].facility.equipmentId が `HOUSE-01`、GET /status-codes が 200（初期データが入る）                                                                                                                                                                             |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-api-125 | 認証（UC-13） | ロック時（429）のメッセージは、待ち時間（設定の時間。既定は 15 分）と、管理者に連絡する旨を示す。応答の形・エラーコードは変えない（SC-01-3） |
| I-api-126 | 認証（UC-13） | ロック時のメッセージの待ち時間は、環境変数 LOGIN_FAILURE_WINDOW_MINUTES から作る（失敗 2 回 / 30 分）（SC-01-3） |
| I-api-127 | 認証・認可（全ルート） | ルート一覧は、機能仕様書 4.1 の API（38件。取り込み元ごとの接続テスト POST /ingestion/{sourceId}/test は、設備ごとの接続に移して、廃止した）と、購読の状態の取得（POST /push-subscription/status。端末ごとの状態を示すため追加。購読の宛先を URL に載せないため、本文で受ける）・この端末へのテスト通知（POST /push-subscription/test）・購読に使う公開鍵の取得（GET /push-public-key。認証なし）・本人のパスワード変更・ユーザー名の編集（POST /auth/password・PUT /auth/profile）・閲覧の割り当て（GET・PUT /facility-access）・通知のメモの追記と一覧（POST・GET /notifications/{id}/memos）・ハウス別の取り込み・連携のログ（GET /ingestion/facility-logs・GET /federation/facility-logs）・連携先の設定（GET・PUT /federation/settings・POST /federation/test）・計測単位の観測値の一覧（GET /observations/measurements）・設備ごとの取り込みの設定の保存（PUT /ingestion/equipment/{equipmentId}/settings）・設備ごとの接続の保存・削除・認証情報の登録・接続テスト（PUT・DELETE /ingestion/equipment/{equipmentId}/connection・PUT .../credentials・POST .../test）・取り込み用のファイルを置く検査と置く操作（POST .../source-file/check・PUT .../source-file）・未登録のコード値の一覧（GET /status-codes/unregistered）・判断基準の影響のプレビュー（POST /viewpoints/{viewpointId}/criteria/preview）・人の介入の記録・一覧・集計・修正・削除（POST・GET /interventions・GET /interventions/summary・PUT・DELETE /interventions/{interventionId}）を網羅している（重複なし） |
| I-api-128 | 通知（UC-05, UC-22） | 一括で既読にでき、本文で範囲を絞れる。読み込んだ時点（until）が必須で、既読にした件数を返す |
| I-api-129 | 開発用 API（ローカル・テストのみ） | モック（農業情報基盤・Web Push）の停止・遅延を再現できる。ファイルサーバー向けのモックの経路（/dev/mocks/file-server）は、ない（404。ADR-0025） |
| I-api-130 | 開発用 API（ローカル・テストのみ） | ルート表にないハンドラがあれば、組み立て時にエラーにする |

## `tests/integration/application-services.test.ts`

### 対象のコード

- `src/backend/application/evaluation/criteria-service.ts`（判断基準の参照。変更後の値がなければ既定値を返す。`createCriteriaService`）
- `src/backend/application/equipment/equipment-service.ts`（設備の階層の取得。`createEquipmentService.getTree`）
- `src/backend/application/equipment/status-code-service.ts`（ステータスコードの一覧。`createStatusCodeService.list`）
- `src/backend/application/seed/initial-data.ts`（ステータスコードの初期の定義の投入。`INITIAL_STATUS_CODES`、`seedInitialStatusCodes`）

### 概要

判断基準・設備・ステータスコードの参照と、初期データの投入の結合テスト（サービス + ローカルの Repository）。ローカルの Repository（infrastructure）を使うため、単体ではなく結合に置く。

- 共通の準備: 参照のテストは、`createLocalRepositories` のメモリ上のリポジトリを使う。設備のテストは `tests/support/builders.ts` の `equipmentSet`（ハウス HOUSE-T1・ロボット ROBOT-T1・センサー SENSOR-T1。作成日時 2026-10-01T00:00:00.000Z）を使う。設備サービスとステータスコードサービスで使わない依存（変更履歴・評価・時計・ログ）は、`UNUSED_DEPS`（`vi.fn` のスタブ、`createControllableClock`、`NULL_LOGGER`）で渡す。

### 関連する UC

UC-12（設備の階層）・UC-17（ステータスコードの一覧と初期の定義）・UC-19（判断基準の参照）。

### テスト詳細

#### 判断基準・設備・ステータスコードの参照

| ID                     | テスト名                                                              | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-application-services-001 | 判断基準は、変更後の値があればそれを、なければ既定値を返す            | 前提: メモリのリポジトリに、観点 safety の判断基準（既定値に isDefault false、version 'v2' を付けたもの）だけを保存する。操作: `getEffective('safety')`、`getEffective('harvestSpeed')`、`getAllEffective` を呼ぶ。期待結果: safety は保存した値と等しい。harvestSpeed（保存なし）は `getDefaultCriteria('harvestSpeed')` と等しい。全件の Map は size 10 で、safety の version が 'v2'。                                                                    |
| I-application-services-005 | 保存済みの判断基準に、判定の対象でなくなった指標（経済生産性）が残っていても、返さない | 前提: メモリのリポジトリに、観点 costEfficiency の既定の判断基準に経済生産性の条件（LOWER 1.2/1.0）を足し、version 'v2' を付けたものを保存する。操作: `getEffective('costEfficiency')`。期待結果: version は 'v2'。`criteria` は既定値の `criteria` と等しく、経済生産性を含まない |
| I-application-services-002 | 設備の階層は、ハウスごとに配下を並べ、論理削除した設備を除く          | 前提: 次の5件を、この順で保存する。2番目のハウス HOUSE-T2（作成日時 2026-10-02）、センサー SENSOR-T1、ロボット ROBOT-T1（isDeleted true）、ハウス HOUSE-T1、センサー SENSOR-T0（SENSOR-T1 と同じ作成日時）。操作: `getTree` を呼ぶ。期待結果: ハウスの並びは HOUSE-T1、HOUSE-T2（作成日時の順）。HOUSE-T1 の配下は SENSOR-T0、SENSOR-T1（作成日時が同じなので設備IDの順）。HOUSE-T2 の配下は []。全ハウスの配下のどれにも ROBOT-T1（論理削除）が含まれない。 |
| I-application-services-003 | ステータスコードは、コード値の順に返し、論理削除を除く                | 前提: コード 'B'・'A_X'・'A'（いずれもカテゴリ NORMAL、isDeleted false）と、'C'（isDeleted true）を、この順で保存する。操作: `list` を呼ぶ。期待結果: items のコードは ['A','A_X','B']（コード値の昇順。論理削除の 'C' を含まない）。                                                                                                                                                                                                                        |
| I-application-services-004 | ステータスコードの初期の定義は、1件もなければ投入し、あれば何もしない | 前提: 空のメモリのリポジトリ。操作: `seedInitialStatusCodes` を2回呼ぶ。期待結果: 1回目の戻り値は `INITIAL_STATUS_CODES.length`（投入した件数）。2回目は 0。`INITIAL_STATUS_CODES` のコードは、STANDBY・RUNNING・HARVESTING・STOPPED・LOW_BATTERY・RUNNING_ERROR・HARVEST_ERROR・FALLEN の8件、この順。                                                                                                                                                        |
| I-application-services-006 | ステータスコードの初期の定義（プリセット）は、すべて、説明を持つ（一覧に、説明を示す） | 前提: 空のメモリのリポジトリ。操作: `seedInitialStatusCodes` を呼び、`statusCodes.list({includeDeleted: false})` で読む。期待結果: 保存された件数が `INITIAL_STATUS_CODES.length`。すべての定義の description が、「。」で終わる |

## `tests/integration/audit-failure-tolerance.test.ts`

### 概要

変更履歴の記録が失敗したときの結合テスト。記録の書き込み（`auditLogs.add`）を失敗させても、手動入力の登録・修正・削除、設備・ステータスコードの登録は成功し、データは保存され、手動入力では評価も実行される。失敗は、`error` ログに残る。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-audit-failure-tolerance-001 | 変更履歴の記録の失敗（手動入力） | 登録: 記録に失敗しても 201 を返し、入力を保存し、評価も実行する |
| I-audit-failure-tolerance-002 | 変更履歴の記録の失敗（手動入力） | 修正: 記録に失敗しても 200 を返し、修正を保存し、評価も実行する |
| I-audit-failure-tolerance-003 | 変更履歴の記録の失敗（手動入力） | 削除: 記録に失敗しても 200 を返し、入力を削除済みにし、評価も実行する |
| I-audit-failure-tolerance-004 | 変更履歴の記録の失敗（そのほかの管理操作） | 設備の登録・ステータスコードの登録: 記録に失敗しても、成功を返し、保存する |

## `tests/integration/auth-contract.test.ts`

### 概要

認証・資格情報（AuthPort・CredentialPort）の契約テスト。ローカルの実装と、Cognito の実装（偽の Cognito。実際の AWS には、 接続しない）に、同じシナリオを適用する（ADR-0008）。ログイン・更新・ログアウト・トークンの検証・セッションの失効・ ログインの試行回数の制限・ユーザー管理（作成・パスワードの再設定・削除）が、どちらでも、同じ振る舞いになることを確かめる。 実装ごとに違う振る舞い（本人のパスワードの再設定で、現在のセッションを残すか）は、末尾に、実装ごとに書く。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-auth-contract-001 | 認証・資格情報の契約（$name） | ログインできる。セッションに、ユーザー・ロール・期限があり、最終ログインの日時を記録する |
| I-auth-contract-002 | 認証・資格情報の契約（$name） | パスワードの誤り・存在しないユーザー・形式が不正なユーザーIDは、同じメッセージで拒否する（存在を推測させない） |
| I-auth-contract-003 | 認証・資格情報の契約（$name） | 同じ接続元の失敗が 〈…〉 回に達したら、正しいパスワードでも拒否する。別の接続元は、影響を受けない |
| I-auth-contract-004 | 認証・資格情報の契約（$name） | 制限の時間が過ぎたら、再びログインできる |
| I-auth-contract-005 | 認証・資格情報の契約（$name） | ログインに成功しても、失敗の回数は、リセットされない（成功をはさんで、制限の時間内に、失敗が上限に達したら、拒否する） |
| I-auth-contract-006 | 認証・資格情報の契約（$name） | アクセストークンを検証できる。知らないトークンと、期限切れのトークンは、null |
| I-auth-contract-007 | 認証・資格情報の契約（$name） | ロール・ユーザー名の変更と、ユーザーの削除は、次の検証から反映される |
| I-auth-contract-008 | 認証・資格情報の契約（$name） | リフレッシュトークンで、セッションを更新できる。更新後のアクセストークンが使える |
| I-auth-contract-009 | 認証・資格情報の契約（$name） | 知らないリフレッシュトークンと、期限切れのリフレッシュトークンは、UNAUTHENTICATED |
| I-auth-contract-010 | 認証・資格情報の契約（$name） | 削除されたユーザーは、リフレッシュできない |
| I-auth-contract-011 | 認証・資格情報の契約（$name） | ログアウトすると、アクセストークンも、リフレッシュトークンも、使えなくなる。2 回目のログアウトは、エラーにしない |
| I-auth-contract-012 | 認証・資格情報の契約（$name） | そのユーザーのセッションを、失効できる。ユーザーがいなくても、エラーにしない |
| I-auth-contract-013 | 認証・資格情報の契約（$name） > ユーザー管理（資格情報の預け先） | 作成したユーザーは、そのパスワードでログインできる。同じユーザーIDの重複は、競合 |
| I-auth-contract-014 | 認証・資格情報の契約（$name） > ユーザー管理（資格情報の預け先） | パスワードを再設定すると、古いパスワードは使えず、新しいパスワードで、ログインできる。古いセッションは、失効する |
| I-auth-contract-015 | 認証・資格情報の契約（$name） > ユーザー管理（資格情報の預け先） | パスワードを変えない更新は、ログインできる状態を保つ（ロール・名前だけの変更） |
| I-auth-contract-016 | 認証・資格情報の契約（$name） > ユーザー管理（資格情報の預け先） | 削除したユーザーは、ログインできず、セッションも使えない。同じ ID で作り直しても、古いトークンは使えない |
| I-auth-contract-017 | 認証・資格情報の契約（$name） > ログインの処理中の、同時の変更 | ログインの処理中にロールが変更されても、ロールは戻らない（最終ログインの日時だけを記録する） |
| I-auth-contract-018 | 認証・資格情報の契約（$name） > ログインの処理中の、同時の変更 | ログインの処理中にユーザーが削除されても、ユーザーは復活しない |
| I-auth-contract-019 | 実装ごとに違う振る舞い（ADR-0008） | ローカル: 本人が自分のパスワードを再設定しても、現在のセッションは残る |
| I-auth-contract-020 | 実装ごとに違う振る舞い（ADR-0008） | Cognito: 本人が自分のパスワードを再設定すると、すべての端末のセッションが終了する（再ログイン） |
| I-auth-contract-021 | 実装ごとに違う振る舞い（ADR-0008） > 管理者が決めたパスワードは、一時のもの。本人が変更する（D-45。$name） | 管理者が登録した利用者の、ログインのセッションは、パスワードの変更が必要な旨を示す。変更すると、外れる |
| I-auth-contract-022 | 実装ごとに違う振る舞い（ADR-0008） > 管理者が決めたパスワードは、一時のもの。本人が変更する（D-45。$name） | 変更すると、管理者が決めたパスワードは使えず、本人が決めたパスワードで、ログインできる。ほかのセッションは、失効する |
| I-auth-contract-023 | 実装ごとに違う振る舞い（ADR-0008） > 管理者が決めたパスワードは、一時のもの。本人が変更する（D-45。$name） | 現在のパスワードの誤りは、currentPassword のエラー。変更しない。ログインの失敗と同じく、接続元ごとの制限に数える |
| I-auth-contract-024 | 実装ごとに違う振る舞い（ADR-0008） > 管理者が決めたパスワードは、一時のもの。本人が変更する（D-45。$name） | 新しいパスワードが、現在のパスワードと同じなら、newPassword のエラー（一時のパスワードのままにできない） |
| I-auth-contract-025 | 実装ごとに違う振る舞い（ADR-0008） > 管理者が決めたパスワードは、一時のもの。本人が変更する（D-45。$name） | 管理者が、他の利用者のパスワードを再設定すると、一時のもの。自分自身の再設定は、強制しない |
| I-auth-contract-026 | 実装ごとに違う振る舞い（ADR-0008） | ログアウトは、Cognito では、そのユーザーのすべての端末のセッションを終了し、ローカルでは、その端末だけ |

## `tests/integration/cognito-wiring.test.ts`

### 概要

Cognito の認証の組み立て（build-identity.ts）・最初のユーザーを作るコマンド・ログインの試行回数の制限（DynamoDB）の、結合テスト （ADR-0008）。DynamoDB は DynamoDB Local、Cognito は偽の Cognito（実際の AWS には、接続しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-cognito-wiring-001 | ログインの試行回数の制限（DynamoDB） | 同じ接続元の失敗が 〈…〉 回に達したら、制限する。別の接続元は、影響を受けない |
| I-cognito-wiring-002 | ログインの試行回数の制限（DynamoDB） | 制限の回数・時間は、設定で変えられる（失敗 2 回 / 3 分）。既定の 5 回 / 15 分には、よらない |
| I-cognito-wiring-003 | ログインの試行回数の制限（DynamoDB） | 制限の時間が過ぎたら、制限を解く。古い失敗は、数えない |
| I-cognito-wiring-004 | ログインの試行回数の制限（DynamoDB） | 同じ接続元から、並列に失敗を記録しても、すべて数える（上限の 1 回前まで並列で記録しても、制限にかからず、あと 1 回で制限する） |
| I-cognito-wiring-005 | ログインの試行回数の制限（DynamoDB） | 接続元は、鍵つきのハッシュ（HMAC）でキーにする。鍵なしの SHA-256 のキーでは、記録を引けない。同じ鍵なら、同じ記録を共有し、別の鍵なら、共有しない |
| I-cognito-wiring-006 | ログインの試行回数の制限（DynamoDB） | 並列に失敗を記録しても、数え漏れず、記録のあとは制限する |
| I-cognito-wiring-007 | ログインの試行回数の制限（DynamoDB） | 制限の時間が過ぎた直後に、並列に失敗を記録しても、新しい時間の分を、すべて数える |
| I-cognito-wiring-008 | ログインの試行回数の制限（DynamoDB） | 制限を超えたあとも、失敗を記録し続けても、窓は延びず、時間が過ぎれば解ける |
| I-cognito-wiring-009 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | 最初のユーザーを作り（Cognito と DynamoDB の両方）、そのユーザーで、ログイン・更新・ユーザー管理ができる |
| I-cognito-wiring-010 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | 接続元の制限の記録は、オリジンの秘密から導いた鍵で、ハッシュにする（同じ秘密の実行環境は、制限を共有し、別の秘密では、共有しない） |
| I-cognito-wiring-011 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | 実際の Cognito に近い長さのトークンで、API のログイン・更新・認証つきの呼び出しができる |
| I-cognito-wiring-012 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | 接続元ごとのロック時のメッセージの待ち時間は、環境変数 LOGIN_FAILURE_WINDOW_MINUTES から作る（失敗 2 回 / 30 分）（SC-01-3） |
| I-cognito-wiring-013 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | ユーザーが 1 人でもいれば、何もしない（何度実行しても、既存のユーザーを上書きしない） |
| I-cognito-wiring-014 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | 指定の不足・Cognito でない設定・パスワードの条件に合わない値は、エラー（終了コード 1）。パスワードは、出力しない |
| I-cognito-wiring-015 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | AWS のエラーは、名前だけを出力する（メッセージの、アカウント ID・ARN を、出力しない） |
| I-cognito-wiring-016 | Cognito の認証の組み立てと、最初のユーザーを作るコマンド | Error でない値が投げられても、エラーとして、終了コード 1 にする |

## `tests/integration/criteria-preview.test.ts`

### 概要

判断基準の「影響のプレビュー」の結合テスト（SC-13-2。UC-19。ADR-0017 の D-24。POST /viewpoints/{id}/criteria/preview）。 入力途中の閾値を、保存済みの評価結果（メトリクス・ステータスコードのカテゴリ）に当てて再判定し、状態が変わる設備・観点を返す （観測値は読まない。保存しない）。ハウスは、配下の設備の再判定した結果を、最も悪いものに再集計する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-criteria-preview-001 | 影響のプレビュー（POST /viewpoints/{id}/criteria/preview）: 状態が変わる設備・観点 | 入力途中の閾値で、状態が変わる設備だけを「現在 → 変更後」で返す。ハウスは、配下の設備の結果を再集計する（複数台） |
| I-criteria-preview-002 | 影響のプレビュー（POST /viewpoints/{id}/criteria/preview）: 状態が変わる設備・観点 | 悪化する変更（正常上限を 20℃ 未満にする）も出す。ハウスは、最も悪い設備に合わせて再集計する（20℃ のセンサーも、正常 → 注意） |
| I-criteria-preview-003 | 影響のプレビュー（POST /viewpoints/{id}/criteria/preview）: 状態が変わる設備・観点 | 変わらないとき（現在と同じ閾値）は、変わる設備を返さない（対象の数は返す） |
| I-criteria-preview-004 | 影響のプレビュー（POST /viewpoints/{id}/criteria/preview）: 状態が変わる設備・観点 | プレビューは、保存しない: 判断基準・変更履歴・保存済みの評価結果は、変わらない（何度押しても同じ） |
| I-criteria-preview-005 | 影響のプレビュー（POST /viewpoints/{id}/criteria/preview）: 状態が変わる設備・観点 | 実際の評価との一致: プレビューの「変更後」は、同じ閾値を保存して評価し直した後の、設備・ハウスの状態と一致する |
| I-criteria-preview-006 | 影響のプレビュー: 未評価・「不明」・削除済み・「現在」の決め方 | 一度も評価されていない設備（保存済みの結果がない）は、変わる設備に含めず、未評価として、区別して返す |
| I-criteria-preview-007 | 影響のプレビュー: 未評価・「不明」・削除済み・「現在」の決め方 | 状態が「不明」の設備（観測値がない）は、閾値を変えても「不明」のまま。変わる設備に含めず、数だけ返す |
| I-criteria-preview-008 | 影響のプレビュー: 未評価・「不明」・削除済み・「現在」の決め方 | 削除済みの設備は、対象に含めない（ハウスの再集計にも使わない） |
| I-criteria-preview-009 | 影響のプレビュー: 未評価・「不明」・削除済み・「現在」の決め方 | 「現在」は、保存済みのステータスではなく、現在の判断基準を保存済みの結果に当てた判定。評価の前に、判断基準が変わっていても、閾値と無関係な差を出さない |
| I-criteria-preview-010 | 影響のプレビュー: 未評価・「不明」・削除済み・「現在」の決め方 | ロボットの観点（操作性）: ロボットと、ハウス（配下の最悪）の状態が変わる設備として返す。センサーは、対象外 |
| I-criteria-preview-011 | 影響のプレビュー: 検証・権限・閲覧範囲 | 入力が不正なときは、保存と同じ検証で 400（VALIDATION_ERROR）。メッセージも、保存と同じ |
| I-criteria-preview-012 | 影響のプレビュー: 検証・権限・閲覧範囲 | この観点で編集できない指標・重複・不足は、保存と同じく 400 |
| I-criteria-preview-013 | 影響のプレビュー: 検証・権限・閲覧範囲 | 存在しない観点は 404。本文が JSON でないときは 400 |
| I-criteria-preview-014 | 影響のプレビュー: 検証・権限・閲覧範囲 | 権限は、判断基準の変更（criteria:edit）と同じ: 権限のない利用者は 403、未認証は 401 |
| I-criteria-preview-015 | 影響のプレビュー: 検証・権限・閲覧範囲 | 閲覧範囲: 全設備を閲覧できない利用者には、割り当てたハウス（と配下）だけを対象にする。範囲外の設備・ハウスは、含めない |
| I-criteria-preview-016 | 影響のプレビュー: 保存と同じ検証（指標の下限・未知の指標） | 負にならない指標の閾値が負・未知の指標は、保存と同じく 400。温度の負の閾値は、400 にならない |
| I-criteria-preview-017 | 評価（操作性）: 同じ期間の複数の入力は、1 回の作業あたりの平均で判定する | 操作ステップ数 4・6・8 回の 3 件は、平均 6 回（注意）。合計 18 回（異常）では判定しない |

## `tests/integration/daily-harvest-evaluation.test.ts`

### 概要

日ごとの収穫数の書き込み（ロボットの評価の最後。ADR-0028 の D-4）の結合テスト。 評価のジョブ・取り込みのあと・手動入力の保存の直後・デモの投入は、すべて、ロボットの評価（`evaluateAndSave`）を通る。 通常の評価は、読んでいる 90 日分の観測値から 38 日分を作る。「現在」だけの評価（手動入力の保存の直後。AWS）は、 読んだ 7 日分から、今日を含む 7 日分だけを更新し、保存済みの項目がなければ書かない。書き込みの失敗は、評価を失敗にしない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-daily-harvest-evaluation-001 | 通常の評価（evaluateAll・evaluateAffected）: 38 日分を書く | 評価のジョブ（evaluateAll）が、既存の観測値から、日ごと・手動優先の値を作って保存する（初回の作り直し） |
| I-daily-harvest-evaluation-002 | 通常の評価（evaluateAll・evaluateAffected）: 38 日分を書く | 観測値が 1 件もなくても、項目を書く（日の配列は空。「記録なし」と「項目なし」は、読む側が、同じに扱う） |
| I-daily-harvest-evaluation-003 | 通常の評価（evaluateAll・evaluateAffected）: 38 日分を書く | ハウス・センサーは、書かない（ロボットだけ） |
| I-daily-harvest-evaluation-004 | 通常の評価（evaluateAll・evaluateAffected）: 38 日分を書く | 取り込みのあとの評価（evaluateAffected）も書く。新しいデータで、値と更新日時が新しくなる |
| I-daily-harvest-evaluation-005 | 通常の評価（evaluateAll・evaluateAffected）: 38 日分を書く | 窓（今日を含む 38 日）より古い日は、保存しない（通常の評価は、窓の全体を作り直す。保存済みの古い日も、残らない） |
| I-daily-harvest-evaluation-006 | 「現在」だけの評価（evaluateCurrent）: 直近 7 日分だけを更新する | 保存済みの項目がなければ、書かない（7 日分だけの項目は、今月を少なく見せるため。最初の通常の評価が、38 日分を作る） |
| I-daily-harvest-evaluation-007 | 「現在」だけの評価（evaluateCurrent）: 直近 7 日分だけを更新する | 保存済みの項目があれば、直近 7 日（今日を含む）だけを再計算して合成する。7 日より前の日は、保存済みのまま |
| I-daily-harvest-evaluation-008 | 「現在」だけの評価（evaluateCurrent）: 直近 7 日分だけを更新する | 7 日の中で、記録がなくなった日（論理削除）は、消える |
| I-daily-harvest-evaluation-009 | 手動入力の保存の直後 | 同期の評価（EVALUATION_ON_WRITE=sync。既定）: 保存の応答の前に、今日の値が、手動の値になる |
| I-daily-harvest-evaluation-010 | 手動入力の保存の直後 | 後回しの評価（EVALUATION_ON_WRITE=deferred。AWS）: 保存済みの項目があれば、7 日分を更新する。なければ、書かない |
| I-daily-harvest-evaluation-011 | 書き込みの失敗は、評価を失敗にしない | 保存の失敗: 評価は成功し、評価結果は保存され、失敗はログに残る（設備 ID と、エラーの種類） |
| I-daily-harvest-evaluation-012 | 書き込みの失敗は、評価を失敗にしない | 保存済みの項目の読み取りの失敗（「現在」だけの評価）: 評価は成功し、短期の結果は保存され、失敗はログに残る |
| I-daily-harvest-evaluation-013 | 書き込みの失敗は、評価を失敗にしない | 保存の失敗があっても、次の評価で、保存できる（失敗の影響が残らない） |

## `tests/integration/dashboard-harvest.test.ts`

### 概要

ダッシュボードの応答の「収穫の情報」（`harvest`。ADR-0028 の D-3）の結合テスト。 選んだハウスの配下のロボット（ロボットを選んだときは、そのロボット）の、日ごとの収穫数（保存済み）から求める。 センサー・ロボットのいないハウスは null。手動のみの運用（`dataFreshness` が MANUAL）の戻り値にも、同じ値を持つ。 評価・集計は、この呼び出しで行わず、保存済みの値を 1 回で読む（NFR-3.4）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-dashboard-harvest-001 | ハウスを選んだとき: 配下のロボットの合計 | 配下のロボットの、今日・今月の収穫数と見込み、台数を返す |
| I-dashboard-harvest-002 | ハウスを選んだとき: 配下のロボットの合計 | 記録がまだないロボットは、台数に数える（少ない可能性の注記の対象）。ほかのロボットの記録は、合計する |
| I-dashboard-harvest-003 | ハウスを選んだとき: 配下のロボットの合計 | 記録がまったくなければ、値はすべて null（0 ではない）。応答は、帯を出す（null でなく、台数つき） |
| I-dashboard-harvest-004 | ハウスを選んだとき: 配下のロボットの合計 | 日ごとの系列は、本日・今月と同じ集計（合計・手動の日）で、応答のスキーマを通る。以前の応答（系列なし）も読める |
| I-dashboard-harvest-005 | ハウスを選んだとき: 配下のロボットの合計 | 手動入力の日（今月）と、本日が手動かを返す |
| I-dashboard-harvest-006 | ハウスを選んだとき: 配下のロボットの合計 | 論理削除されたロボットと、ほかのハウスのロボットの記録は、合計に入れない |
| I-dashboard-harvest-007 | ロボット・センサー・ロボットのいないハウス | ロボットを選んだときは、そのロボットだけの値（台数は 1） |
| I-dashboard-harvest-008 | ロボット・センサー・ロボットのいないハウス | センサーを選んだときは null |
| I-dashboard-harvest-009 | ロボット・センサー・ロボットのいないハウス | ロボットが 1 台もないハウス（センサーだけ・ロボットがすべて削除済み）は null |
| I-dashboard-harvest-010 | データの新しさ（古いロボット） | 自動取り込みの最終の受信が古いロボットは、台数に数える。収穫数は、合計に含める |
| I-dashboard-harvest-011 | データの新しさ（古いロボット） | 古いロボットが、ロボットの記録も持たないときは、1 台として数える（重ねない） |
| I-dashboard-harvest-012 | データの新しさ（古いロボット） | 手動のみの運用（MANUAL）でも、同じ値を持つ。古さは判定せず、記録のないロボットだけを数える |
| I-dashboard-harvest-013 | 読み取りと応答の形 | 保存済みの日ごとの収穫数を、対象のロボットについて 1 回だけ読む（この呼び出しで、集計し直さない） |
| I-dashboard-harvest-014 | 読み取りと応答の形 | センサーを選んだときは、読まない |
| I-dashboard-harvest-015 | 読み取りと応答の形 | 月の境目: 翌月の 1 日は、前月の記録を、見込みの日平均に使い、今月は 1 日分から始まる |
| I-dashboard-harvest-016 | 読み取りと応答の形 | 月初（12/1）に今月の記録がまだなくても、前月の窓（11/24〜11/30）に記録のある日が 3 日以上あれば、見込みを出す |
| I-dashboard-harvest-017 | 読み取りと応答の形 | HTTP の応答（GET /dashboard）にも、`harvest` を含め、スキーマに合う |

## `tests/integration/dashboard-worst-equipment.test.ts`

### 概要

ダッシュボードの応答に、悪い設備の名前（`worstEquipmentName`）を載せる結合テスト（推奨アクションの帯の「対象: 設備名」）。 カードの値は「期間」（長期の結果）から、`current` の値は「現在」（短期の結果）から取る。結果に項目がない（保存にない）・評価前のカードは null。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-dashboard-worst-equipment-001 | ダッシュボード: 悪い設備の名前 | カードには「期間」（長期の結果）の設備名、current には「現在」（短期の結果）の設備名を返す |
| I-dashboard-worst-equipment-002 | ダッシュボード: 悪い設備の名前 | 以前に保存した、収穫精度の「現在」（短期）の結果は、無視する（current は null。カードは、「期間」の結果） |
| I-dashboard-worst-equipment-003 | ダッシュボード: 悪い設備の名前 | 結果が設備名を持たない（null・以前の保存で項目がない）ときは、null を返す。短期の結果がないカードの current は null |
| I-dashboard-worst-equipment-004 | ダッシュボード: 悪い設備の名前 | 評価前のカード（NOT_EVALUATED）は、null |

## `tests/integration/demo-data-cli.test.ts`

### 概要

評価環境のデモデータを、投入・リセットするコマンド（`pnpm demo-data`。ADR-0012）の結合テスト。 DynamoDB は DynamoDB Local（実際の AWS には、接続しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-demo-data-cli-001 | pnpm demo-data seed | デモの設備・合成データ・評価を投入する。設備がすでにあれば、何もしない（上書きしない） |
| I-demo-data-cli-002 | pnpm demo-data seed | --days で、合成データの日数を指定できる（実測用。既定は 3 日） |
| I-demo-data-cli-003 | pnpm demo-data seed | --days の値が不正なら、何も投入せず、エラー（終了コード 1）: 〈…〉 |
| I-demo-data-cli-004 | pnpm demo-data seed | 本番サイト（SFM_ENVIRONMENT=production）では、〈…〉 を実行しない（何も投入・削除せず、終了コード 1） |
| I-demo-data-cli-005 | pnpm demo-data seed | PERSISTENCE=dynamodb でなければ、設定エラー（終了コード 1）。コマンドの指定がなければ、使い方を示す |
| I-demo-data-cli-006 | pnpm demo-data use-http-feed（デモ用の HTTP 配信。ADR-0025） | seed のあとに、デモの設備ごとの接続を HTTP にする（--url）。接続先は、出力しない。何度実行しても、同じ |
| I-demo-data-cli-007 | pnpm demo-data use-http-feed（デモ用の HTTP 配信。ADR-0025） | 設備ごとの接続も、デモの設備（ロボット・環境センサー）に保存する。何度実行しても、同じ（ADR-0026） |
| I-demo-data-cli-008 | pnpm demo-data use-http-feed（デモ用の HTTP 配信。ADR-0025） | seed の設備（ファイルのパスを持たない。以前に投入したものも同じ）に、ファイルのパスを設定する。環境変数 DEMO_FEED_URL でも指定できる |
| I-demo-data-cli-009 | pnpm demo-data use-http-feed（デモ用の HTTP 配信。ADR-0025） | seed に --url を付けると、投入のあとに、同じ設定をする |
| I-demo-data-cli-010 | pnpm demo-data use-http-feed（デモ用の HTTP 配信。ADR-0025） | URL がない・正しくなければ、何も変えず、エラー（終了コード 1）: 〈…〉 |
| I-demo-data-cli-011 | pnpm demo-data use-http-feed（デモ用の HTTP 配信。ADR-0025） | デモの設備がなければ、先に seed を実行するよう、エラー（終了コード 1）。seed の URL が正しくなければ、投入しない |
| I-demo-data-cli-012 | pnpm demo-data use-http-feed（デモ用の HTTP 配信。ADR-0025） | 本番サイト（SFM_ENVIRONMENT=production）では、実行しない |
| I-demo-data-cli-013 | pnpm demo-data reset | --yes がなければ、何も消さず、消す対象の件数と、実行の方法を示す |
| I-demo-data-cli-014 | pnpm demo-data reset | --yes で、設備・観測値・評価を消し、ユーザー・ログイン失敗の記録・ジョブのロックは残す。ステータスコードは、入れ直す |
| I-demo-data-cli-015 | pnpm demo-data reset | 未登録のコード値の記録（UNREGSC）も、消す（残すパーティションに含めない） |
| I-demo-data-cli-016 | pnpm demo-data reset | 日ごとの収穫数（HARVDAY）も、消す（投入の評価が書いたものが、コードの変更なしで、消える） |
| I-demo-data-cli-017 | pnpm demo-data reset | リセットのあとに、もう一度、投入できる |
| I-demo-data-cli-018 | pnpm demo-data reset | AWS のエラーは、名前だけを出力する（メッセージの、アカウント ID・ARN・接続先を、出力しない）。到達できない接続先の DynamoDB で、reset が失敗しても、同じ |
| I-demo-data-cli-019 | pnpm demo-data reset | --confirm-table が、対象の Main テーブルの名前と違えば、--yes があっても、何も消さずに失敗する |
| I-demo-data-cli-020 | pnpm demo-data reset | --confirm-table が、対象の Main テーブルの名前と同じなら、消す。値がなければ、エラー |
| I-demo-data-cli-021 | pnpm demo-data reset | --yes がないときは、対象の Main テーブルの名前を示す（取り違えの確認のため） |
| I-demo-data-cli-022 | pnpm demo-data reset | resetData は、dryRun を指定しなければ、消さない（既定は、件数を数えるだけ）。確認の名前が違えば、失敗する |

## `tests/integration/demo-feed-connection.test.ts`

### 概要

デモの取り込みを、デモ用の HTTP 配信に向ける処理（ADR-0025）のテスト。接続先の URL の解析と、 デモの設備ごとの接続・ファイルのパスの設定。データはメモリ（実際の AWS には、接続しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-demo-feed-connection-001 | 接続先の URL の解析（parseDemoFeedUrl） | https の URL を、HTTP の接続設定（HTTPS・認証なし）にする。ポートは、指定があれば持つ。ホストは小文字にそろう |
| I-demo-feed-connection-002 | 接続先の URL の解析（parseDemoFeedUrl） | http の URL も、HTTP（平文）の接続設定にする（手元の確認用。ポートの指定あり） |
| I-demo-feed-connection-003 | 接続先の URL の解析（parseDemoFeedUrl） | 正しくない URL（〈…〉。〈…〉）は、設定エラーにする |
| I-demo-feed-connection-004 | 接続先の URL の解析（parseDemoFeedUrl） | エラーのメッセージに、指定された URL（ホスト・認証情報）を含めない |
| I-demo-feed-connection-005 | 取り込みを、デモ用の HTTP 配信に向ける（applyDemoFeed） | デモの設備（ロボット・環境センサー）ごとの接続を HTTP にし、ファイルのパスを設定する。取り込み元の設定は、変えない |
| I-demo-feed-connection-006 | 取り込みを、デモ用の HTTP 配信に向ける（applyDemoFeed） | 何度実行しても、同じ結果になる（ファイルのパスを設定済みの設備は、数えない。接続先の変更は、反映する） |
| I-demo-feed-connection-007 | 取り込みを、デモ用の HTTP 配信に向ける（applyDemoFeed） | 設備にすでにあるファイルのパスは、上書きしない |
| I-demo-feed-connection-008 | 取り込みを、デモ用の HTTP 配信に向ける（applyDemoFeed） | デモの設備がなければ、先に seed を実行するよう、エラーにして、何も変えない |

## `tests/integration/demo-feed-equipment-connection.test.ts`

### 概要

デモの取り込みを、デモ用の HTTP 配信に向ける処理（ADR-0025）が、デモの設備ごとの接続（ADR-0026）も保存することのテスト。 取り込み元の共通の接続は、ない（取り込み元の設定は、変えない）。データはメモリ（実際の AWS には、接続しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-demo-feed-equipment-connection-001 | デモの設備ごとの接続（applyDemoFeed） | デモの設備（ロボット・環境センサー）の設備ごとの接続に、同じ接続（HTTP・認証なし）を保存する。取り込み元の設定は、変えない |
| I-demo-feed-equipment-connection-002 | デモの設備ごとの接続（applyDemoFeed） | 何度実行しても、同じ（接続先の変更は、反映する）。デモの設備以外の設備ごとの接続は、変えない |
| I-demo-feed-equipment-connection-003 | デモの設備ごとの接続（applyDemoFeed） | デモの設備がなければ、何も保存しない（先に seed を実行するエラー） |

## `tests/integration/demo-feed-http.test.ts`

### 概要

デモ用の HTTP ファイル配信（ADR-0025）のテスト。ハンドラ（Function URL のリクエスト・レスポンス）の動作と、 配信を、取り込み（JB-01）の HTTP アダプタが、実際のファイルサーバーと同じ手順（設備ごとの `sourceFilePath` への `HEAD`・`GET`）で読み、 観測値を保存することを確かめる。HTTP サーバーは、手元（127.0.0.1）で、ハンドラを呼ぶだけ。実際の AWS には、接続しない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-demo-feed-http-001 | デモ用の HTTP 配信のハンドラ（createDemoFeedHttpHandler） | GET: 取り込み元ごとのパスで、合成データのファイルを返す（JSON。Last-Modified は、現在の区間の開始。キャッシュしない） |
| I-demo-feed-http-002 | デモ用の HTTP 配信のハンドラ（createDemoFeedHttpHandler） | HEAD: ヘッダーだけ（本文なし）。GET と同じ Last-Modified を返す |
| I-demo-feed-http-003 | デモ用の HTTP 配信のハンドラ（createDemoFeedHttpHandler） | 同じ区間では、同じ内容・同じ Last-Modified。区間が変わると、新しい区間のスナップショット・新しい Last-Modified になる |
| I-demo-feed-http-004 | デモ用の HTTP 配信のハンドラ（createDemoFeedHttpHandler） | GET・HEAD 以外は 405（Allow を示す）。定めたパス以外・パスがないリクエストは 404。いずれも、ファイルの内容を含めない |
| I-demo-feed-http-005 | デモ用の HTTP 配信を、取り込み（JB-01）が読む | デモの設備の sourceFilePath（use-http-feed が設定したもの）ごとに、配信のファイルを取得し、ロボット・環境センサーの観測値を保存する |
| I-demo-feed-http-006 | デモ用の HTTP 配信を、取り込み（JB-01）が読む | 次の区間になると、配信のファイルが新しい区間のスナップショットに変わり、新しい区間の観測値を取り込む（古い区間の観測値は、そのまま残る） |
| I-demo-feed-http-007 | デモ用の HTTP 配信を、取り込み（JB-01）が読む | 同じ区間のうちに、もう一度取り込んでも、観測値は増えない（内容が同じ）。接続テストも成功する |

## `tests/integration/demo-feed-server.test.ts`

### 概要

ローカルのデモ配信コマンド（`pnpm dev:demo-feed`。ADR-0025）のテスト。手元（127.0.0.1）の HTTP サーバーが、 配信のハンドラの結果（GET は本文つき・HEAD は本文なし・404・405）を返すことと、ポートの指定・案内の表示を確かめる。 空いているポート（0）を使うので、開発サーバー（8787・5173）には触れない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-demo-feed-server-001 | デモ配信の HTTP サーバー（startDemoFeedServer） | GET: 取り込み元ごとのパスで、合成データを返す（HEAD は、ヘッダーだけ） |
| I-demo-feed-server-002 | デモ配信の HTTP サーバー（startDemoFeedServer） | 存在しないパスは 404、GET・HEAD 以外は 405 |
| I-demo-feed-server-003 | デモ配信の HTTP サーバー（startDemoFeedServer） | 停止すると、接続を受け付けない |
| I-demo-feed-server-004 | ポートの指定（parseDemoFeedPort） | 指定がなければ既定、--port と DEMO_FEED_PORT で指定できる（--port が優先） |
| I-demo-feed-server-005 | ポートの指定（parseDemoFeedPort） | 不正な値（〈…〉）は、設定エラー |
| I-demo-feed-server-006 | ポートの指定（parseDemoFeedPort） | --port に値がないときは、設定エラー |
| I-demo-feed-server-007 | コマンド（runDemoFeedCli） | 起動して、使い方（バックエンド側の設定）を表示する |
| I-demo-feed-server-008 | コマンド（runDemoFeedCli） | 使われているポートでは、起動に失敗する |

## `tests/integration/demo-feed.test.ts`

### 概要

デモ用の合成データのファイルの生成（擬似のロボット・環境センサー。ADR-0012・ADR-0025）のテスト: ファイルの生成の規則。 配信（HTTP のハンドラ）と、取り込みの通しは、demo-feed-http.test.ts。 ファイルは、その時点のスナップショット 1 つ（フラットな JSON。設備の識別子・記録の配列は持たない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-demo-feed-001 | 合成データのファイルの生成（buildDemoFeedFiles） | 取り込み元ごとに、1 つのファイル（latest.json）を作る。どちらも JSON で、現在の区間のスナップショット 1 つ（1 つのファイルを随時上書きする方式。ADR-0016 の D-08） |
| I-demo-feed-002 | 合成データのファイルの生成（buildDemoFeedFiles） | 内容は、区間の時刻から決まる（同じ区間は同じ内容。実行の時刻が違っても、同じ区間は同じ）。区間が変われば、計測日時が進み、内容が変わる |
| I-demo-feed-003 | 合成データのファイルの生成（buildDemoFeedFiles） | ロボットの収穫数・稼働時間は、「今日（日本時間）これまでの累計」（累積。日本時間の 0 時にリセット。D-26） |
| I-demo-feed-004 | 合成データのファイルの生成（buildDemoFeedFiles） | ロボットも環境センサーも、設備の識別子・記録の配列を持たない。ファイルの項目名は、形式定義の項目名（FormatProfile が読める形） |

## `tests/integration/dev-file-server.test.ts`

### 概要

ローカルのファイルサーバー（`pnpm dev:file-server`）の結合テスト。実際に、手元（127.0.0.1）の HTTP サーバーを起動し、 ロボットと同じ `PUT`（書き込み用のダミーのトークン）で置いたファイルを、`GET`・`HEAD`（読み取り用のダミーのトークン）で読めること、 読み取り・書き込みの権限が分かれていること、シミュレーションのコマンド（`pnpm simulate`）が、そのサーバーに置けることを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-dev-file-server-001 | ローカルのファイルサーバー | 書き込み用のトークンで置き、読み取り用のトークンで、読める（GET・HEAD） |
| I-dev-file-server-002 | ローカルのファイルサーバー | 読み取り用のトークンでは置けず、書き込み用のトークンでは読めない。トークンなしも、拒否する |
| I-dev-file-server-003 | ローカルのファイルサーバー | まだ置いていないファイルは 404。JSON でない内容・空の内容は、400 |
| I-dev-file-server-004 | ローカルのファイルサーバー | 1 MiB を超える内容は、413 |
| I-dev-file-server-005 | ローカルのファイルサーバー | ポートを 0 にすると、空いているポートを使う。起動中のポートを、重ねて使うと、失敗する |
| I-dev-file-server-006 | ローカルのファイルサーバー | シミュレーションのコマンドが、ダミーのトークン（既定）で、このサーバーに置ける |
| I-dev-file-server-007 | ポートの指定（parseDevFileServerPort）・起動の案内（runDevFileServerCli） | 既定は 8791。--port または環境変数 DEV_FILE_SERVER_PORT で指定できる。不正な値は、設定エラー |
| I-dev-file-server-008 | ポートの指定（parseDevFileServerPort）・起動の案内（runDevFileServerCli） | 起動すると、ローカル専用であること・ダミーのトークン・接続の設定の手順（具体的な画面名）を案内する |

## `tests/integration/dev-seed.test.ts`

### 対象のコード

- `src/backend/presentation/dev-routes.ts`（開発用 API。`POST /dev/reset`（seed: NONE・DEMO・EQUIPMENT）、`POST /dev/observations`（観測値と系列の投入）、`POST /dev/scheduler/tick`、`PUT /dev/clock`。認証が必要）
- `src/backend/infrastructure/local/synthetic-data.ts`（合成データ。系列の展開の上限 `MAX_EXPANDED_OBSERVATIONS` = 200,000 件）
- 補助: `tests/support/test-context.ts`（`createTestContext`・`context.request`・`context.login`・`TEST_NOW`）、`src/shared/schemas/evaluation.ts`（`DashboardResponseSchema`）、`src/shared/schemas/api.ts`（`ErrorResponseSchema`）

### 概要

- 開発用 API のうち、E2E で状態ごと（正常・注意・異常・不明）の値を用意するために使う、データ投入（`POST /dev/observations`、`POST /dev/reset` の seed=EQUIPMENT）と、リセット時のスケジューラの状態を、Hono アプリに `context.request` で直接リクエストして検証する結合テスト。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）のコンテナと Hono アプリを作る。`POST /dev/observations` の describe では、`POST /dev/reset`（seed='EQUIPMENT'）でデモの設備（HOUSE-01・ROBOT-01・SENSOR-01）だけを入れた状態にする。リセットは時計を実時間に戻すため、続けて `PUT /dev/clock`（at=TEST_NOW・mode='FREEZE'）で時計を TEST_NOW に固定する。`HOUR_ISO(h)` は、TEST_NOW の h 時間前の ISO 文字列。
- 開発用 API は、`context.request` が既定でログインして取得したトークンを付ける（トークンを明示する場合は `context.login`）。

### 関連する UC

（UC に直接対応しない基盤: E2E のテストデータ投入用の開発用 API。根拠: ファイル先頭のコメント「E2E は、この API で、状態ごと（正常・注意・異常・不明）の値を用意する」）

### テスト詳細

#### POST /dev/reset（seed: EQUIPMENT）

| ID             | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                            |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-dev-seed-001 | デモの設備（ハウス・ロボット・センサー）だけを入れ、観測値は入れない | 前提: `createTestContext`。操作: `POST /dev/reset`（{seed:'EQUIPMENT'}）、ログインして `GET /equipment`、観測値のリポジトリを `query({}, {limit: 10})`。期待結果: reset は 204。設備の階層の facilities[0].facility.equipmentId が 'HOUSE-01'、その children の equipmentId が ['ROBOT-01', 'SENSOR-01']。観測値が 0 件。 |

#### POST /dev/reset（スケジューラの状態）

| ID             | テスト名                                                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-dev-seed-002 | リセットすると、スケジューラの「前回の実行」も消し、同じ時刻でも、次の tick で全ジョブを実行する | 前提: `createTestContext`。ログインし、`PUT /dev/clock`（at=TEST_NOW・mode='FREEZE'）で時計を固定する。操作: `POST /dev/scheduler/tick` を 2 回。`POST /dev/reset`（{seed:'NONE'}）。再度ログインし（`afterReset` のトークンを使う）、`PUT /dev/clock` で同じ時刻（TEST_NOW）に固定して、`POST /dev/scheduler/tick`。期待結果: 1 回目の応答が {executed: ['JB-01', 'JB-02', 'JB-03', 'JB-04', 'JB-05']} と一致。2 回目（同じ時刻）が {executed: []}。リセット後の tick が {executed: ['JB-01', 'JB-02', 'JB-03', 'JB-04', 'JB-05']} と一致（同じ時刻でも全ジョブを実行する）。 |

#### POST /dev/observations

共通の前提: `POST /dev/reset`（seed='EQUIPMENT'）の状態（観測値なし）。

| ID             | テスト名                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-dev-seed-003 | 観測値（個別）と系列（一定の間隔の同じ値）を保存し、評価を更新する | 操作: `POST /dev/observations`。observations は、(1) SENSOR-01・temperatureCelsius・1 時間前・value=27。(2) ROBOT-01・damagedFruitCount・2 時間前・value=3・source='MANUAL'・quality='LATE'・receivedAt=1 時間前。series は、SENSOR-01・humidityPercent・from=3 時間前・to=1 時間前・intervalMinutes=60・value=60。続けて、観測値のリポジトリを `query({}, {limit: 20})`、`GET /dashboard`。期待結果: 200 で、応答が {saved: 5}（個別 2 件 + 系列 3 点）。保存した damagedFruitCount の行が category='HARVEST'・source='MANUAL'・quality='LATE'・receivedAt=1 時間前。humidityPercent の行が 3 件。ダッシュボードの environmentalAdaptability の status が CAUTION（評価が更新された）。 |
| I-dev-seed-004 | evaluate=false なら、保存だけで、評価しない                        | 操作: `POST /dev/observations`（evaluate=false。observations は SENSOR-01・temperatureCelsius・1 時間前・value=20 の 1 件）。期待結果: 評価のリポジトリの `listLatest(HOUSE-01)` が空配列（評価が作られていない）。（応答のステータスコード、観測値が保存されたことの確認はない）                                                                                                                                                                                                                                                                                                                                                                                                        |
| I-dev-seed-005 | 値の欠損（null）と文字列（ステータスコード）も保存できる           | 操作: `POST /dev/observations`。observations は、(1) ROBOT-01・statusCode・1 時間前・value='HARVESTING'。(2) ROBOT-01・harvestCount・1 時間前・value=null・quality='MISSING'。期待結果: 200（それだけ。保存件数・保存された値の確認はない）。                                                                                                                                                                                                                                                                                                                                                                                                          |

不正な入力（it.each。`POST /dev/observations`。期待結果は、すべて、ステータスコード 400、`error.code` が VALIDATION_ERROR）:

| ID             | テスト名                      | 値（ケース）                                                                                                                                                                                          | 期待結果              |
| -------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| I-dev-seed-006 | 項目カタログにない項目 は 400 | observations=[{equipmentId:'ROBOT-01', itemKey:'unknownItem', observedAt:1 時間前, value:1}]                                                                                                          | 400・VALIDATION_ERROR |
| I-dev-seed-007 | 不正な日時 は 400             | observations=[{ROBOT-01, itemKey:'harvestCount', observedAt:'yesterday', value:1}]                                                                                                                    | 400・VALIDATION_ERROR |
| I-dev-seed-008 | 不正な間隔 は 400             | series=[{ROBOT-01, harvestCount, from=2 時間前, to=1 時間前, intervalMinutes:0, value:1}]                                                                                                             | 400・VALIDATION_ERROR |
| I-dev-seed-009 | 展開すると多すぎる系列 は 400 | series=[{ROBOT-01, harvestCount, from=TEST_NOW の (MAX_EXPANDED_OBSERVATIONS + 10) 分前（200,010 分前）, to=TEST_NOW, intervalMinutes:1, value:1}]（展開すると上限 200,000 件を超える。境界値の上側） | 400・VALIDATION_ERROR |

| ID             | テスト名                                   | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                            |
| -------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-dev-seed-010 | 複数の系列を合わせて上限を超える場合は 400 | 操作: `POST /dev/observations` に、同じ内容の系列 3 本（ROBOT-01・harvestCount・from=TEST_NOW の 100,000 分前・to=TEST_NOW・intervalMinutes=1・value=1。1 本あたり約 100,001 点で、単独では上限 200,000 以内、3 本の合計は約 300,003 点で上限を超える）を指定。期待結果: 400。（`error.code` の確認はない） |
| I-dev-seed-011 | 認証なしでは使えない                       | 操作: トークンなしで `POST /api/v1/dev/observations`（content-type: application/json・本文 '{}'）。期待結果: 401。                                                                                                                                                                                          |
| I-dev-seed-012 | equipmentCreatedAt を指定すると、デモの設備の登録日時にする（省略は時計の現在時刻） | 前提: `createTestContext`。操作: `POST /dev/reset`（{seed:'EQUIPMENT', equipmentCreatedAt: TEST_NOW の 23 時間前}）。期待結果: 設備 3 件のすべての `createdAt` が、指定した日時。 |
| I-dev-seed-013 | alignEquipmentRegistration を指定すると、設備の登録日時を、最も早い計測日時まで早める（すでに早い設備は、そのまま） | 前提: `POST /dev/reset`（EQUIPMENT）・時計を TEST_NOW に固定。操作: 設備の登録日時（createdAt）に 5 時間前のものがないことを確かめる。`POST /dev/observations`（alignEquipmentRegistration=true。SENSOR-01・temperatureCelsius・value=20。計測日時 5 時間前・1 時間前）、続けて、2 時間前の 1 件（同じ指定）。期待結果: 最初の投入のあと、設備 3 件の `createdAt` が、すべて 5 時間前。2 回目のあとも、設備 3 件の `createdAt` が、5 時間前のまま（遅い方には動かさない）。 |

## `tests/integration/dynamodb-adapter.test.ts`

### 概要

DynamoDB アダプタ固有の振る舞い（ADR-0007）のテスト。契約テスト（repository-contract.test.ts）が確かめない、 時刻の正規化・複数のパーティションの併合・カウンター・読み取りの上限・競合の少ない更新などを、DynamoDB Local で確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-dynamodb-adapter-001 | 観測値（DynamoDB） | 計測日時は、ミリ秒の有無にかかわらず、同じ時刻なら同じキー。保存したときの文字列を返す |
| I-dynamodb-adapter-002 | 観測値（DynamoDB） | 正規化していない計測日時でも、カーソルでページを送れる |
| I-dynamodb-adapter-003 | 観測値（DynamoDB） | カテゴリは、項目カタログにない項目・カタログと違う値でも、そのまま保存し、絞り込める |
| I-dynamodb-adapter-004 | 観測値（DynamoDB） > 計測日時の順の一覧（複数のパーティションの併合） | 〈…〉: どの件数でページを送っても、ローカルの実装と同じ順序（昇順・降順）で、すべて返る |
| I-dynamodb-adapter-005 | 観測値（DynamoDB） > 計測日時の順の一覧（複数のパーティションの併合） | 値・カテゴリの順は、条件に合う観測値を読み、アプリ側で並べ替える（ページ送りも同じ） |
| I-dynamodb-adapter-006 | 観測値（DynamoDB） > 計測日時の順の一覧（複数のパーティションの併合） | 値・カテゴリの順で、不正なカーソルは、読む前に、入力不正にする |
| I-dynamodb-adapter-007 | 観測値（DynamoDB） > 計測日時の順の一覧（複数のパーティションの併合） | 計測日時の順で、不正なカーソル（形式・取得元・日時）は、入力不正にする |
| I-dynamodb-adapter-008 | 観測値（DynamoDB） | 範囲が空（開始が終了より後）なら、何も返さない |
| I-dynamodb-adapter-009 | 観測値（DynamoDB） | 読む観測値が上限を超えたら、期間を絞り込むよう、入力不正にする（評価の入力は、上限なし） |
| I-dynamodb-adapter-010 | 観測値（DynamoDB） | 「問題あり」の絞り込みも、読んだ件数（絞る前）が上限を超えたら、問題ありが少なくても、期間を絞り込むよう案内して、入力不正にする（SC-09-3） |
| I-dynamodb-adapter-011 | 観測値（DynamoDB） | 最終の受信日時: 自動取り込み（論理削除・手動入力を除く）と全体を、別に持ち、古い値で戻さない |
| I-dynamodb-adapter-012 | 観測値（DynamoDB） | 保存: 空は何もしない。25 件を超えても保存でき、同じ一意キーは、あとのものを残す |
| I-dynamodb-adapter-013 | 観測値（DynamoDB） | 解釈できない計測日時の検索は、見つからない。知らない設備の絞り込みは、空 |
| I-dynamodb-adapter-014 | 通知（DynamoDB） | 同じ識別子の通知を追加すると、上書きする（件数は増えない）。なければ、更新は追加になる |
| I-dynamodb-adapter-015 | 通知（DynamoDB） | カーソルでページを送れる。絞り込みで埋まらないページも、続きを探して埋める。不正なカーソルは入力不正 |
| I-dynamodb-adapter-016 | 通知（DynamoDB） | 重複抑制のキーは、あとから、古い通知を追加しても、最新の通知を指したまま |
| I-dynamodb-adapter-017 | 通知（DynamoDB） | 既読にしても、2 回目は数えない。既読済みの絞り込み（READ）の一括は、0 件 |
| I-dynamodb-adapter-018 | 通知（DynamoDB） > 既読の同時のトランザクションの競合（TransactionConflict） | 一括既読は、同じカウンターへの同時のトランザクションの競合でも、エラーにならず、すべて既読にする。件数・カウンターが合う |
| I-dynamodb-adapter-019 | 通知（DynamoDB） > 既読の同時のトランザクションの競合（TransactionConflict） | 一括既読は、通知ごとではなく、まとめて書く（トランザクションの数が、通知の件数より、ずっと少ない） |
| I-dynamodb-adapter-020 | 通知（DynamoDB） > 既読の同時のトランザクションの競合（TransactionConflict） | 一時的な競合は、再試行して、既読にする（1 件の既読・一括既読）。競合が続くときは、エラーにする |
| I-dynamodb-adapter-021 | 通知（DynamoDB） > 既読の同時のトランザクションの競合（TransactionConflict） | 通知の追加は、一時的な競合を再試行して追加する（カウンターは 1 件分だけ）。競合が続くときは、エラーにして、何も書かない |
| I-dynamodb-adapter-022 | 通知（DynamoDB） > 既読の同時のトランザクションの競合（TransactionConflict） | 一括既読の途中で、同じ利用者が別に既読にした通知があっても、二重に数えない |
| I-dynamodb-adapter-023 | 通知（DynamoDB） | 配信の状態が変わると、未完了の一覧に、載る・載らなくなる |
| I-dynamodb-adapter-024 | 連携（DynamoDB） | 状態が変わるたびに、状態ごとの件数を更新する。同じ状態の更新は、件数を変えない |
| I-dynamodb-adapter-025 | 連携（DynamoDB） | 送信してよい項目は、読む 1 回の件数より多くても、積んだ順に、上限の件数だけ返す |
| I-dynamodb-adapter-026 | 連携（DynamoDB） | 次の試行の日時が先の項目は、読まない（送信してよい項目・戻す項目の取り出しが、溜まった件数に比例しない） |
| I-dynamodb-adapter-027 | 連携（DynamoDB） | 連携ログは、カーソルでページを送れる（新しい順） |
| I-dynamodb-adapter-028 | 連携（DynamoDB） | 連携ログは、ハウス別の記録の書き込みが失敗したら、ログ本体も残さない |
| I-dynamodb-adapter-029 | 連携（DynamoDB） > 保存期間（TTL。90 日。ADR-0018 の D-30） | 連携ログ・ハウス別の連携の記録に、ログの日時の 90 日後の TTL を付ける |
| I-dynamodb-adapter-030 | 連携（DynamoDB） > 保存期間（TTL。90 日。ADR-0018 の D-30） | 送信済みの連携項目だけに、送信済みになった時点（更新日時）の 90 日後の TTL を付ける。送信していない項目には付けない |
| I-dynamodb-adapter-031 | 連携（DynamoDB） > 保存期間（TTL。90 日。ADR-0018 の D-30） | 取り込みログ（設備ごと・設備なし）・ハウス別の取り込みの記録に、ログの開始日時の 90 日後の TTL を付ける。取り込み元・設備の一覧には付けない |
| I-dynamodb-adapter-032 | 取り込み（DynamoDB） | 取り込み済みファイルの記録は、ファイルごとに 1 件だけ持つ（版が変わっても、項目が増えない） |
| I-dynamodb-adapter-033 | 取り込み（DynamoDB） | 取り込み元の最終の開始日時は、古い日時で戻らない。設備ごとの最終の実行は、設備ごとの 1 件を、古い実行で戻さずに上書きする |
| I-dynamodb-adapter-034 | 取り込み（DynamoDB） | 設備ごとのログは、設備ごとのパーティションに持ち、設備のないログ（取り込み元単位）と合わせて、新しい順にページを送れる。取り込み元で絞り込める |
| I-dynamodb-adapter-035 | 取り込み（DynamoDB） | 取り込みログは、取り込み元をまたいで、カーソルでページを送れる（新しい順）。取り込み元で絞ってもページを送れる |
| I-dynamodb-adapter-036 | 取り込み（DynamoDB） | 取り込みログは、期間の範囲の外を指すカーソル（上端より後・下端より前）を、入力不正にする（設備を指定した場合） |
| I-dynamodb-adapter-037 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | 取り込み元のログで、ハウス別の記録の書き込みが失敗したら、ログ本体も登録も残さない（エラーを返す） |
| I-dynamodb-adapter-038 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | 取り込み元のログで、登録の書き込みが失敗したら、ログ本体もハウス別の記録も残さない |
| I-dynamodb-adapter-039 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | 設備のログで、設備の登録の書き込みが失敗したら、ログ本体もハウス別の記録も残さない |
| I-dynamodb-adapter-040 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | 成功すれば、ログ本体・ハウス別の記録・登録が、1 回のトランザクションで書かれ、一覧・ハウス別・設備ごとのどれにも出る |
| I-dynamodb-adapter-041 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | 同じハウスが 2 回あっても、エラーにならず、ハウス別の記録は 1 件（あとの内容） |
| I-dynamodb-adapter-042 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | ハウスが 98 件（トランザクションの上限 100 件から、ログ本体と登録を引いた件数）なら、1 回のトランザクションで書く |
| I-dynamodb-adapter-043 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | ハウスが 98 件を超えるときは、ログ本体・登録・ハウス別の記録の先頭 98 件を先に書き、残りを続けて書く。すべてのハウス別の記録が残る |
| I-dynamodb-adapter-044 | 取り込み（DynamoDB） > 取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く） | ハウスが 98 件を超えて、続きの書き込みが失敗しても、ログ本体と登録は残り、一覧から欠けない |
| I-dynamodb-adapter-045 | 変更履歴・手動入力（DynamoDB） | 変更履歴は、絞り込みの結果で、ページを送れる。範囲が空なら、何も返さない |
| I-dynamodb-adapter-046 | 変更履歴・手動入力（DynamoDB） | 変更履歴は、期間の範囲の外を指すカーソル（上端より後・下端より前）を、入力不正にする。範囲の中のカーソルは使える |
| I-dynamodb-adapter-047 | 変更履歴・手動入力（DynamoDB） | 手動入力は、計測日時を変えて保存しても、1 件のまま（古い位置を残さない） |
| I-dynamodb-adapter-048 | テーブルの作成・組み立て（DynamoDB） | テーブルの作成は、すでにあれば、そのまま使う。消すのは、なくても失敗しない |
| I-dynamodb-adapter-049 | テーブルの作成・組み立て（DynamoDB） | PERSISTENCE=dynamodb（接続先を指定）: 起動時にテーブルを作り、初期データを用意する |
| I-dynamodb-adapter-050 | 手動入力の不可分な書き込み（DynamoDB。commitWrite） | トランザクションの上限（100 件）を超える書き込みは、RangeError で拒否し、一覧・最終の受信日時を進めない |
| I-dynamodb-adapter-051 | 手動入力の不可分な書き込み（DynamoDB。commitWrite） | 一意キーが、ほかの入力と重なる書き込みは、拒否し、一覧・最終の受信日時を進めない |
| I-dynamodb-adapter-052 | 手動入力の不可分な書き込み（DynamoDB。commitWrite） | 同じ ClientRequestToken・同じ内容の再送は、二重に書かず成功する（応答だけが失われた再送）。別のトークンなら、条件の不成立になる |

## `tests/integration/equipment-connection-api.test.ts`

### 概要

設備ごとのファイルサーバーの接続（ADR-0026。UC-12・UC-15）の管理 API・管理サービスの結合テスト。 - `PUT・DELETE /ingestion/equipment/{equipmentId}/connection`・`PUT .../credentials`・`POST .../test` - `GET /ingestion/settings` の設備ごとの項目（ファイルのパス・接続・認証情報の状態） - 設備の削除で、設備ごとの接続も削除する。認証情報の値は、応答・ログ・変更履歴に残さない（NFR-5.4） データはメモリ（実際の AWS には、接続しない）。認証情報は、明らかにダミーとわかる値。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-equipment-connection-api-001 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | ロボットの接続を保存し、応答は、接続・認証情報の状態を示す。保存先に、その設備の接続が入る |
| I-equipment-connection-api-002 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | センサーも保存できる。上書きできる。もう一方の設備の接続は、変わらない |
| I-equipment-connection-api-003 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | 認証が必要な接続を保存すると、認証情報は、未設定（NOT_CONFIGURED） |
| I-equipment-connection-api-004 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | 不正な入力（〈…〉）は、保存せず、400 |
| I-equipment-connection-api-005 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | 本文に connection がなければ、400 |
| I-equipment-connection-api-006 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | 内部のアドレス（〈…〉）は、接続先に指定できない（取り込み元と同じ。connection.host のエラー） |
| I-equipment-connection-api-007 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | HTTP_FILE_SOURCE_ALLOW_PRIVATE を指定すると、内部のアドレスも保存できる（ローカル・テスト用） |
| I-equipment-connection-api-008 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | 存在しない設備は 404。保存しない |
| I-equipment-connection-api-009 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | ハウスには、設定できない（400。設備の ID の項目のエラー） |
| I-equipment-connection-api-010 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | 削除済みの設備には、設定できない（404） |
| I-equipment-connection-api-011 | PUT /ingestion/equipment/{equipmentId}/connection（設備ごとの接続の保存） | 設備の ID の形式が正しくなければ、400 |
| I-equipment-connection-api-012 | DELETE /ingestion/equipment/{equipmentId}/connection（未設定に戻す） | 設備ごとの接続を削除する。削除後は、接続なし（共通の接続に戻らない。保存済みの旧い共通の接続があっても、使わない） |
| I-equipment-connection-api-013 | DELETE /ingestion/equipment/{equipmentId}/connection（未設定に戻す） | 設備ごとの接続がなくても、成功する（何度でも）。もう一方の設備の接続は、残る |
| I-equipment-connection-api-014 | DELETE /ingestion/equipment/{equipmentId}/connection（未設定に戻す） | 存在しない設備は 404。ハウスは 400。削除済みの設備は 404 |
| I-equipment-connection-api-015 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | Basic: 設備ごとの参照名に、JSON で保存する。応答は、状態だけ（値を含めない）。取り込み元の共通の保存名・もう一方の設備は、変わらない |
| I-equipment-connection-api-016 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | Bearer・API キー: 文字列を保存する。上書きで、更新日時が変わる |
| I-equipment-connection-api-017 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | 認証方式が、保存済みの接続と違えば 400。保存しない |
| I-equipment-connection-api-018 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | 設備ごとの接続が未設定なら 400（先に、設備ごとの接続の保存が必要） |
| I-equipment-connection-api-019 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | 認証なし（NONE）の接続には、登録できない（400） |
| I-equipment-connection-api-020 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | 不正な入力（〈…〉）は、400。応答に値を含めない |
| I-equipment-connection-api-021 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | 存在しない設備は 404・ハウスは 400・削除済みの設備は 404 |
| I-equipment-connection-api-022 | PUT /ingestion/equipment/{equipmentId}/credentials（設備ごとの認証情報。書き込み専用） | 秘密情報の保管先が失敗したら 503。原因・値を、応答・ログに出さない |
| I-equipment-connection-api-023 | GET /ingestion/settings の設備ごとの項目（接続・認証情報の状態） | 接続がない設備は、接続なし（認証情報は不要）。ファイルのパスを示す |
| I-equipment-connection-api-024 | GET /ingestion/settings の設備ごとの項目（接続・認証情報の状態） | 以前に保存された取り込み元の接続（connection・connectionRef）は、読めるが、応答に出さない。設備の接続には、使わない |
| I-equipment-connection-api-025 | GET /ingestion/settings の設備ごとの項目（接続・認証情報の状態） | 設備ごとの接続があれば、設備の接続と、設備の認証情報の状態を示す。もう一方の種別・設備は、影響を受けない |
| I-equipment-connection-api-026 | GET /ingestion/settings の設備ごとの項目（接続・認証情報の状態） | 認証なし（NONE）の設備ごとの接続は、認証情報が不要。保管先は、読まない |
| I-equipment-connection-api-027 | GET /ingestion/settings の設備ごとの項目（接続・認証情報の状態） | 保管先の読み出しは、認証が必要な設備ごとに 1 回。保管先の障害は、UNAVAILABLE（設定は、読める） |
| I-equipment-connection-api-028 | GET /ingestion/settings の設備ごとの項目（接続・認証情報の状態） | 設備の一覧（GET /equipment）には、接続・接続先を含めない（全ログインユーザーが読めるため） |
| I-equipment-connection-api-029 | GET /ingestion/settings の設備ごとの「データが古い」の基準（staleThresholdMinutes） | 取得間隔の既定の設備は、間隔 × 3（ロボット 1 分は、最低の 3 分。センサー 5 分は、15 分）。ハウスは、設備の一覧に含まれない（基準を持たない） |
| I-equipment-connection-api-030 | GET /ingestion/settings の設備ごとの「データが古い」の基準（staleThresholdMinutes） | 設備の取得間隔を変えると、基準も変わる（間隔 × 3。もう一方の設備は、変わらない） |
| I-equipment-connection-api-031 | GET /ingestion/settings の設備ごとの「データが古い」の基準（staleThresholdMinutes） | 倍数の設定（STALE_AFTER_INTERVALS）に従う |
| I-equipment-connection-api-032 | 変更履歴・ログに、認証情報の値を残さない | 接続の保存・上書き・削除を記録する（接続先を含む）。認証情報の更新は、「更新した」事実と認証方式だけ（値・ユーザー名を含めない） |
| I-equipment-connection-api-033 | 変更履歴・ログに、認証情報の値を残さない | 保存できなかった（検証エラー）操作は、記録しない |
| I-equipment-connection-api-034 | 権限（ingestion:configure・ingestion:run） | 一般ユーザーは、〈…〉 〈…〉 を使えない（403。何も保存しない） |
| I-equipment-connection-api-035 | 権限（ingestion:configure・ingestion:run） | 未ログインは、〈…〉 〈…〉 を使えない（401） |
| I-equipment-connection-api-036 | 権限（ingestion:configure・ingestion:run） | 管理者は、4 つの操作とも使える |
| I-equipment-connection-api-037 | POST /ingestion/equipment/{equipmentId}/test（設備 1 つの接続テスト） | 設備ごとの接続・認証情報で、その設備のファイルに接続できれば、ok。失敗は、理由だけを message に示す（接続先・認証情報を含めない） |
| I-equipment-connection-api-038 | POST /ingestion/equipment/{equipmentId}/test（設備 1 つの接続テスト） | 存在しない設備・削除済みの設備は 404 |
| I-equipment-connection-api-039 | 設備の削除と、データのリセット | 設備を削除すると、その設備ごとの接続も削除する（もう一方の設備の接続は、残る）。認証情報は、保管先に削除の機能がないため、残す |
| I-equipment-connection-api-040 | 設備の削除と、データのリセット | ハウスを削除すると、配下のロボット・センサーの接続も、すべて削除する |
| I-equipment-connection-api-041 | 設備の削除と、データのリセット | POST /dev/reset は、設備ごとの接続も消す（設定と同じ保存先を、すべて消すため） |

## `tests/integration/equipment-connection-ingestion.test.ts`

### 概要

設備ごとの接続での取り込み（ADR-0026）の結合テスト。 接続は、設備ごと（認証情報も、設備ごと）。設備に接続がなければ、「接続先が設定されていません」の失敗にする（共通の接続は、ない）。 1 台の接続の失敗（停止・認証の失敗・未設定）が、同じ取り込み元の、ほかの設備の取り込みを止めない（失敗の分離）。 別々の HTTP のテスト用サーバー（tests/support/http-file-server.ts）に、設備ごとに接続する。認証情報は、明らかにダミーとわかる値。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-equipment-connection-ingestion-001 | 設備ごとの接続での取り込み | 2 台のロボットが、別々のサーバーに接続して、それぞれのファイルを取り込む。ほかの設備のサーバーには、問い合わせない |
| I-equipment-connection-ingestion-002 | 設備ごとの接続での取り込み | 以前に保存された取り込み元の共通の接続（connection・connectionRef）があっても、接続のない設備は、使わない（共通の接続へのフォールバックは、ない） |
| I-equipment-connection-ingestion-003 | 設備ごとの接続での取り込み | 設備に接続がない設備は、「接続先が設定されていません」で失敗する。接続のある設備は、取り込む |
| I-equipment-connection-ingestion-004 | 設備ごとの接続での取り込み | 設備ごとの認証情報（BASIC。設備ごとに別の値）で取得できる。別の設備の認証情報は、使わない |
| I-equipment-connection-ingestion-005 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 一方のサーバーが停止（DOWN）していても、他方の設備は取り込まれる。失敗した設備に、設備ごとの失敗のログと、最終の実行（失敗）が残る |
| I-equipment-connection-ingestion-006 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 認証に失敗した設備があっても、他方の設備は取り込まれる（理由は、固定の文言。値・接続先を含めない） |
| I-equipment-connection-ingestion-007 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 再試行の間に復旧すれば、失敗したパスだけを再試行して取り込む。成功したファイルは保たれ、失敗は残らない・通知もしない |
| I-equipment-connection-ingestion-008 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 回復すれば、次の回で取り込まれる（取り込み済みのファイルは、取り込み直さない） |
| I-equipment-connection-ingestion-009 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 設備ごとの失敗は、取り込み元ごとに 1 回だけ通知する（設備の名前と固定の理由。接続先・パスを含めない）。同じ失敗が続く間は、時間がたっても繰り返さない |
| I-equipment-connection-ingestion-010 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 失敗した設備が回復して、再び失敗したときは、新しい出来事として通知する。ほかの設備が失敗し続けても、回復した設備は数え直す |
| I-equipment-connection-ingestion-011 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 失敗した設備が増えたときは、新しい設備の失敗を通知する。すでに通知した設備だけなら、通知しない |
| I-equipment-connection-ingestion-012 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 取得の対象でない（取得間隔が来ていない）設備の項目は、ほかの設備の取り込みで消えない。失敗し続ける設備を、繰り返し通知しない |
| I-equipment-connection-ingestion-013 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 失敗した設備が多いときは、通知に、先頭の 3 件と「ほか N 件」を載せる |
| I-equipment-connection-ingestion-014 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | すべての設備が失敗なら、取り込み結果は失敗（取り込み元全体の失敗として、取り込み元のログ・通知）。設備ごとの最終の実行は、すべて失敗 |
| I-equipment-connection-ingestion-015 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 取り込める設備が 1 つもなく、一部が失敗（残りは、ファイルがまだない）のときも、取り込み結果は失敗。失敗した設備に、設備ごとのログ |
| I-equipment-connection-ingestion-016 | 失敗の分離（1 台の接続の失敗が、ほかの設備の取り込みを止めない） | 失敗がなければ、これまでどおり（設備ごとの失敗のログ・通知は、ない） |
| I-equipment-connection-ingestion-017 | 設備の接続テスト（testEquipment・testEquipmentConnection） | 成功: その設備の接続先に接続して、「接続できました」。ほかの設備のサーバーには、接続しない |
| I-equipment-connection-ingestion-018 | 設備の接続テスト（testEquipment・testEquipmentConnection） | ファイルパスのない設備は、NO_FILE_PATH の文言で失敗する（接続しない） |
| I-equipment-connection-ingestion-019 | 設備の接続テスト（testEquipment・testEquipmentConnection） | 接続が解決できない設備は、NOT_CONFIGURED の文言で失敗する |
| I-equipment-connection-ingestion-020 | 設備の接続テスト（testEquipment・testEquipmentConnection） | 認証に失敗すれば、AUTH_FAILED の文言で失敗する（認証情報・接続先を含めない）。認証情報が正しければ、成功する |
| I-equipment-connection-ingestion-021 | 設備の接続テスト（testEquipment・testEquipmentConnection） | 設備がない・削除済みの設備は、NOT_FOUND |
| I-equipment-connection-ingestion-022 | 一覧の再試行（スタブのファイルソース） | 失敗したパスの再試行が、一覧そのものの失敗（時間切れ）になっても、取得できたファイルは取り込み、再試行したパスは、失敗のまま |
| I-equipment-connection-ingestion-023 | 一覧の再試行（スタブのファイルソース） | 失敗したパスの再試行が、想定外のエラーになったときは、取り込み元全体の失敗として扱う |
| I-equipment-connection-ingestion-024 | 一覧の再試行（スタブのファイルソース） | 失敗したパスの再試行で取得できたファイルは、前回の結果に加わる。持ち主のいないパスの失敗は、設備ごとの失敗にしない |

## `tests/integration/equipment-data-purge-contract.test.ts`

### 概要

設備のデータの削除（D-28）に使う、Repository の削除用のメソッドの契約テスト。 実装（メモリ・ファイル永続化・DynamoDB）ごとに、同じ振る舞いを確かめる。削除は、対象の設備のデータだけに作用し、 残すもの（取り込みログ・通知・設備の変更履歴など）と、ほかの設備のデータは、残る。 評価結果の削除（I-equipment-data-purge-contract-006）は、「現在」を持つ観点の、評価の種類（「現在」・「期間の評価」）ごとのステータスの変化（最後の変化・履歴。ADR-0033）も、対象に含む。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-equipment-data-purge-contract-001 | 設備のデータの削除用の Repository（$name） | 設備の記録: 物理削除すると、削除済みも含めて、取り出せない。ない設備の削除は、成功する。ほかの設備は、残る |
| I-equipment-data-purge-contract-002 | 設備のデータの削除用の Repository（$name） | 観測値: 設備の観測値（自動・手動・論理削除済み）と、最終の受信日時を削除する。ほかの設備は、残る |
| I-equipment-data-purge-contract-003 | 設備のデータの削除用の Repository（$name） | 観測値: 中断（shouldStop）しても、もう一度呼ぶと、続きから削除し、最後には、すべて消える |
| I-equipment-data-purge-contract-004 | 設備のデータの削除用の Repository（$name） | 手動入力: 設備の手動入力（論理削除済みも）を削除し、入力の ID を返す。ほかの設備は、残る |
| I-equipment-data-purge-contract-005 | 設備のデータの削除用の Repository（$name） | 変更履歴: 指定した種類・ID の履歴だけを削除し、件数を返す。ほかの種類・ID は、残る |
| I-equipment-data-purge-contract-006 | 設備のデータの削除用の Repository（$name） | 評価結果: 設備の最新の評価結果と、ステータスの変化（最終・履歴）を、すべての観点について削除する。ほかの設備は、残る |
| I-equipment-data-purge-contract-007 | 設備のデータの削除用の Repository（$name） | 評価結果: 設備の日ごとの収穫数（評価結果とは別の項目）も削除する。ほかの設備は、残る |
| I-equipment-data-purge-contract-008 | 設備のデータの削除用の Repository（$name） | 取り込み: 設備ごとの最終の実行と、設備のファイルの取り込み済みの記録を削除する。取り込みログ（設備ごと）は残り、一覧から見える |
| I-equipment-data-purge-contract-009 | 設備のデータの削除用の Repository（$name） | 連携: 設備の送信していない項目（待機・失敗・保留。評価・観測値・設備の内容）を破棄し、状態ごとの件数を減らす。送信済み・ほかの設備は、残る |
| I-equipment-data-purge-contract-010 | 設備のデータの削除用の Repository（$name） | 設備の削除の要求: 保存・取得・一覧（設備 ID の順）・削除。同じ設備は上書きする |
| I-equipment-data-purge-contract-011 | 設備のデータの削除用の Repository（$name） | 連携: 破棄と、同じ項目の状態の更新が、同時に起きても、状態ごとの件数の合計が、残った項目数と一致する |

## `tests/integration/equipment-deletion-api.test.ts`

### 概要

設備の削除（D-28。UC-12）の結合テスト: 削除すると、設備はすぐに外れ（削除中）、ジョブ（JB-05）が、 設備のデータを削除する。削除が終わった設備の ID は、再登録できる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-equipment-deletion-api-001 | 設備の削除（UC-12） | 削除すると、設備はすぐに一覧・評価から外れる。設備の記録は、削除済みで残り、削除中の一覧に出る |
| I-equipment-deletion-api-002 | 設備の削除（UC-12） | ジョブが、設備の観測値・手動入力・評価結果を削除し、設備の記録を消す。変更履歴（設備）は残り、削除の記録（件数）が加わる |
| I-equipment-deletion-api-003 | 設備の削除（UC-12） | 日ごとの収穫数も、ジョブが削除する。削除の中に書かれた分（途中の評価の書き込み）も、掃除の段階で消える |
| I-equipment-deletion-api-004 | 設備の削除（UC-12） | ハウスを削除すると、配下のロボット・センサーも削除する（削除中の一覧には、配下の名前が出る） |
| I-equipment-deletion-api-005 | 設備の削除（UC-12） | 削除中の設備と同じ設備 ID は、登録できない（409）。削除が終わると、同じ設備 ID を再登録できる |
| I-equipment-deletion-api-006 | 設備の削除（UC-12） | 削除の要求がなく、削除済みのまま残っている設備（以前の論理削除）の設備 ID は、これまでどおり、登録できない |
| I-equipment-deletion-api-007 | 削除中の設備のデータ（削除ジョブが消すまで、画面に出さない） | 計測データの一覧に、削除中の設備の観測値を出さない（設備を指定しない一覧でも） |
| I-equipment-deletion-api-008 | 削除中の設備のデータ（削除ジョブが消すまで、画面に出さない） | 手動入力の一覧に、削除中の設備の入力を出さず、その入力の修正・削除は、見つからない（404） |
| I-equipment-deletion-api-009 | 削除中の設備のデータ（削除ジョブが消すまで、画面に出さない） | 設備を削除する前の手動入力・その変更履歴は、ジョブが、削除する（変更履歴の「手動入力」の履歴に、残らない） |

## `tests/integration/equipment-auto-ingest.test.ts`

### 概要

設備ごとの自動取り込みの有効・無効（ADR-0031）の結合テスト。 ロボット・センサーごとに持つ。省略は、有効。ハウスは持てない。設備の修正（`PUT /equipment/{id}`）で省略したときは、いまの設定のまま。変更履歴に残す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-equipment-auto-ingest-001 | 登録 | 自動取り込み（〈…〉）を指定して、ロボット・センサーを登録できる。応答に含まれる |
| I-equipment-auto-ingest-002 | 登録 | 省略すると、持たない（有効として扱う） |
| I-equipment-auto-ingest-003 | 登録 | ハウスには、指定できない（400） |
| I-equipment-auto-ingest-004 | 設備の修正（PUT /equipment/{id}） | 自動取り込みを省略すると、いまの設定のまま（既定には戻さない） |
| I-equipment-auto-ingest-005 | 設備の修正（PUT /equipment/{id}） | 指定すると、変更できる |
| I-equipment-auto-ingest-006 | 設備の修正（PUT /equipment/{id}） | ハウスには、指定できない（400） |
| I-equipment-auto-ingest-007 | 変更履歴 | 取り込みの設定の変更で、自動取り込みの前後の値を残す |

## `tests/integration/equipment-interval.test.ts`

### 概要

設備ごとの取得間隔（ADR-0016 の D-11）の結合テスト。 設備（ロボット・センサー）ごとに、取り込みの取得間隔（分）を持つ。選べる値は、1・5・10・15・30・60 分。 未設定は、種別ごとの既定（ロボット 1 分・センサー 5 分）。ハウスは持てない。変更履歴に残す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-equipment-interval-001 | 登録 | 取得間隔 〈…〉 分を指定して、ロボット・センサーを登録できる。応答・一覧に含まれる |
| I-equipment-interval-002 | 登録 | 取得間隔は、任意。省略すると、持たない（種別ごとの既定として扱う） |
| I-equipment-interval-003 | 登録 | 変更履歴に、取得間隔を残す |
| I-equipment-interval-004 | 登録 | 候補にない取得間隔（〈…〉）は、400。登録しない |
| I-equipment-interval-005 | 登録 | ハウスには、指定できない（400） |
| I-equipment-interval-006 | 修正 | 取得間隔を、設定・変更・解除できる（省略は、既定に戻す） |
| I-equipment-interval-007 | 修正 | 修正の変更履歴に、変更前後の取得間隔を残す |
| I-equipment-interval-008 | 修正 | ハウスには、指定できない（400）。候補にない取得間隔も、400 |

## `tests/integration/equipment-source-file-path.test.ts`

### 概要

設備のファイルパス（ADR-0023）の結合テスト。 設備（ロボット・センサー）ごとに、ファイルサーバー（HTTP）の、取得するファイルのパスを持つ。 ハウスは持てない。ほかの設備（ロボット・センサーの種別を問わず）と同じパスは、登録できない（1 設備 = 1 ファイル。ファイルの中に設備の識別子を持たず、パスで設備を決めるため）。変更履歴に残す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-equipment-source-file-path-001 | 登録 | ロボット・センサーに、ファイルパスを指定して登録できる。応答・一覧に含まれる。ファイルパスは、任意 |
| I-equipment-source-file-path-002 | 登録 | 変更履歴に、ファイルパスを残す |
| I-equipment-source-file-path-003 | 登録 | 不正なファイルパス（〈…〉）は、400。登録しない |
| I-equipment-source-file-path-004 | 登録 | ハウスには、指定できない（400） |
| I-equipment-source-file-path-005 | 登録 | ほかの設備と同じファイルパスは、種別が違っても、重複して登録できない（409。1 設備 = 1 ファイル）。削除した設備の分は、重複としない |
| I-equipment-source-file-path-006 | 修正 | ファイルパスを、設定・変更・解除できる（省略は、解除）。自分自身と同じ値は、重複としない |
| I-equipment-source-file-path-007 | 修正 | ほかの設備と重複するファイルパス（同じ種別）は、409 |
| I-equipment-source-file-path-008 | 修正 | ほかの設備と重複するファイルパス（別の種別）も、修正で、409（1 設備 = 1 ファイル） |
| I-equipment-source-file-path-009 | 修正 | ハウスには、指定できない（400）。不正なファイルパスも、400 |

## `tests/integration/evaluation-affected.test.ts`

### 概要

評価の対象を絞る実行（evaluateAffected）の結合テスト。手動入力・取り込みの保存後に、データが変わった設備と、それを含むハウスだけを評価する。 実行中に重なった要求は、設備をまとめて1回にする（全設備の要求が重なったら、全設備）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-evaluation-affected-001 | 評価の対象を絞る実行（evaluateAffected） | ロボットを指定すると、そのロボットと、それを含むハウスだけを評価する（ほかのセンサーは評価しない） |
| I-evaluation-affected-002 | 評価の対象を絞る実行（evaluateAffected） | ハウスを指定すると、そのハウスだけを評価する（配下のロボット・センサーのデータは、ハウスの評価に含まれる） |
| I-evaluation-affected-003 | 評価の対象を絞る実行（evaluateAffected） | 登録にない設備だけを指定したら、何も評価しない |
| I-evaluation-affected-004 | 評価の対象を絞る実行（evaluateAffected） | 実行中に重なった要求は、設備をまとめて1回にする |
| I-evaluation-affected-005 | 評価の対象を絞る実行（evaluateAffected） | 待機中の要求に、全設備の要求が重なったら、全設備を評価する。その後の絞った要求は、全設備のまま |
| I-evaluation-affected-006 | 保存後の評価の対象 | 手動入力の登録は、入力した設備とハウスだけを評価する |
| I-evaluation-affected-007 | 保存後の評価の対象 | 設備を変更した修正は、変更前と変更後の設備を評価し、削除は、その設備を評価する |
| I-evaluation-affected-008 | 保存の応答を遅くしないため、DynamoDB への往復を直列にしない | 評価結果の保存と、直前の状態の変化の読み出しを、並列に行う。保存される結果の数は、変わらない |
| I-evaluation-affected-009 | 保存の応答を遅くしないため、DynamoDB への往復を直列にしない | 手動入力の保存後の、関連する観点の最新の結果の読み出しを、並列に行う。観点の順は、変わらない |

## `tests/integration/evaluation-current.test.ts`

### 概要

「現在」（短期の評価）だけの同期評価（`evaluateCurrent`）の結合テスト。 手動入力の保存の直後（AWS の `EVALUATION_ON_WRITE=deferred`）に、影響する設備とハウスの、短期の評価だけを、直近 7 日の観測値で行う。 - 短期の結果は、全期間を読む定期の評価（`evaluateAll`）の、短期の結果と一致する - 保存するのは、短期の結果だけ（長期の結果は、触らない）。ハウスの結果は、配下の設備の短期の結果の最悪 - 状態の変化の処理（通知・連携・変化の記録）は、行わない（定期の評価に任せる） - 読む観測値は、直近 7 日分（90 日分でない）

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-evaluation-current-001 | 「現在」（短期の評価）だけの同期評価 | 短期の結果は、全期間を読む定期の評価（evaluateAll）の短期の結果と、すべての項目が一致する（データセット 〈…〉。ハウスの集約を含む） |
| I-evaluation-current-002 | 「現在」（短期の評価）だけの同期評価 | 保存するのは、短期の結果だけ。長期の結果は、触らない（評価の日時も、そのまま） |
| I-evaluation-current-003 | 「現在」（短期の評価）だけの同期評価 | 観点ごとの短期の結果は、短期を持つ観点だけ（短期を持たない観点の結果は、作らない） |
| I-evaluation-current-004 | 「現在」（短期の評価）だけの同期評価 | 状態の変化の処理（通知・連携・変化の記録）は、行わない。異常になっても、通知は、定期の評価に任せる |
| I-evaluation-current-005 | 「現在」（短期の評価）だけの同期評価 | 読む観測値は、直近 7 日分（定期の評価の 90 日分でない） |
| I-evaluation-current-006 | 「現在」（短期の評価）だけの同期評価 | 遅れて終わった古い評価は、新しい「現在」を上書きしない（評価の日時が新しい結果が残る） |

## `tests/integration/evaluation-notification.test.ts`

### 対象のコード

- `src/backend/application/evaluation/evaluation-service.ts`（評価の実行 JB-02。設備ごと・観点ごと・視点（短期・長期）ごとに評価して保存し、状態の変化の記録・通知・連携キューへの追加を行う。「現在」を持つ観点（収穫速度・環境適応性）は、「現在」と「期間の評価」ごとにも状態の変化を記録し、通知は、それぞれで判定する（ADR-0033）。最終ステータスの状態の変化は、連携・評価の推移に使う）
- `src/backend/application/evaluation/criteria-service.ts`、`src/shared/constants/default-criteria.ts`（既定の判断基準）、`src/backend/domain/evaluation/`（messages.ts・engine.ts ほか。判断基準による判定、診断メッセージ・推奨アクション）
- `src/backend/application/notification/notification-service.ts`、`src/backend/domain/notification-rules.ts`（通知の作成と重複の抑制、一覧・既読、Web Push の配信と再送 JB-04）
- `src/backend/application/federation/federation-service.ts`（農業情報基盤との連携 JB-03。連携キューの送信、保留・失敗・再試行の間隔）
- `src/backend/application/query/dashboard-query.ts`（ダッシュボードの参照。観点カード、データの新しさの判定）
- `src/backend/application/jobs/job-runner.ts`、`src/backend/application/jobs/scheduler.ts`（ジョブ JB-01〜JB-04 の起動、スケジューラの tick と start・stop）
- `src/backend/infrastructure/local/`（dummy-web-push.ts、mock-federation.ts、synthetic-data.ts、faults.ts、local-repositories.ts。テストで使うモック・合成データ・メモリ上のリポジトリ）

### 概要

評価（JB-02）、異常検知と通知（UC-10）、通知の一覧・既読（UC-05, UC-22）、Web Push の配信と再送（JB-04）、農業情報基盤との連携（UC-11。JB-03）、ダッシュボード（UC-01）、ジョブとスケジューラを、メモリ上のコンテナで通して検証する結合テスト（HTTP は使わず、`context.container` のサービス・リポジトリを直接呼ぶ）。

共通の準備:

- `createTestContext`（`tests/support/test-context.ts`）で、`APP_MODE=test`・`PERSISTENCE=memory` のコンテナを作る。時計は `TEST_NOW`（2026-10-09T03:00:00Z。日本時間 12:00）に固定した制御可能な時計（`context.clock.advance` で進める）、識別子は連番、ログは出さない。
- `setup` で、3設備（`equipmentSet`）を保存する。ハウス `HOUSE-T1`（テストハウス）、ロボット `ROBOT-T1`（テストロボット）、センサー `SENSOR-T1`（テストセンサー）。ロボット・センサーは、ハウスの配下。
- 観測値は、`observation`（`tests/support/builders.ts`）で作る合成データ。多くのテストは、センサーの `temperatureCelsius`（温度）を、TEST_NOW の1時間前などの時刻で1件だけ保存する（`temperature(値, 観測時刻)`）。「現在」だけを変えるテストは、あわせて、過去の正常な観測（`normalPast`。温度 20 を 10 件、TEST_NOW の 48〜57 時間前。「現在」の窓（24 時間）の外で、7 日の窓の中）を保存し、「期間の評価」（7 日の平均）を正常に保つ（直近の 1 件が 15〜45 のどれでも、7 日の平均は正常の範囲のため、「現在」の通知だけが出る）。一部は `generateAutoObservations`（15分間隔の合成データ。seed 1）・`generateManualObservations` を使う。
- 評価は `evaluationService.evaluateAll('DEV')` で起動する。通知の確認は、テストユーザー（`test-user`）の `notifications.list` から行う。
- 連携・Web Push・取り込みの障害は、`context.container.dev?.faults.<対象>.set({ mode })` で作る（UP / DOWN / REJECT）。モックは `context.container.dev?.mocks.webPush` / `.federation`。
- 既定値（`src/backend/application/settings.ts`）: 取得間隔 15分、データが古い基準 取得間隔の3倍（45分）、通知の抑制 60分、正常が 15 分以上続いたあとの再発の判定 15分、Web Push の再送の間隔 1分から2倍ずつ・上限 60分、Web Push の配信の期限 通知を作ってから 60分、連携の再試行の間隔 5分から2倍ずつ・上限 60分、連携の一括件数 100。

テストの前提の数: 評価結果の保存は、ハウス52件（短期2 + 長期 10観点×5期間）、ロボット36件（短期1 + 長期 7観点×5期間）、センサー6件（短期1 + 長期 1観点×5期間）。「現在」（短期）を持つのは、収穫速度・環境適応性の 2 観点だけ（ハウスは短期 2、ロボットは収穫速度の短期 1、センサーは環境適応性の短期 1）。連携キューには、状態の変化の評価結果が、ハウス10観点・ロボット7観点・センサー1観点の計18件積まれる（初回の評価はすべて状態の変化）。

### 関連する UC

UC-01（ダッシュボードのテスト）、UC-05・UC-22（通知の一覧・既読のテスト）、UC-10（異常・注意の検知と通知のテスト）、UC-11（農業情報基盤への連携のテスト）。根拠: describe 名と、ファイル先頭のコメント。評価（JB-02）、Web Push の配信（JB-04。FR-7.2, FR-7.7）、ジョブとスケジューラ（JB-01〜JB-04）は、UC に直接対応しない基盤（バックグラウンドのジョブ）。評価前の推奨アクションの検証（I-evaluation-notification-027）は、テスト中のコメントで UC-04（FR-5.5）に言及している。「通知の一覧・既読」の前提として、取り込みの失敗の通知（UC-24。種別 INGESTION_FAILURE）を作っている。

### テスト詳細

#### 評価（JB-02）

共通の前提: `setup` の3設備。`evaluateAll('DEV')` を実行して、リポジトリ `evaluations` に保存された評価結果を確認する。

| ID                            | テスト名                                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-evaluation-notification-001 | 設備ごと・観点ごとに、短期と長期（当日・7・30・60・90日）の結果を保存する            | 前提: 観測値なし。操作: `evaluateAll('DEV')`。期待: 戻り値が `equipmentEvaluated: 3`・`resultsSaved: 94`（52 + 36 + 6）。`evaluations.listLatest` の件数が、ハウス 52、ロボット 36、センサー 6。                                                                                                                                                                                                                                                         |
| I-evaluation-notification-002 | データがない観点は、不明として評価し、取得・入力を確認する推奨アクションを付ける     | 前提: 観測値なし。操作: 評価後に、ハウスの `harvestAccuracy`（LONG・7日）の最新結果を取得。期待: `status: 'UNKNOWN'`・`criteriaVersion: 'DEFAULT'`・`isCustomCriteria: false`。`recommendedAction` に「データの取得・入力を確認」を含む。                                                                                                                                                                                                                  |
| I-evaluation-notification-004 | 手動入力の値が自動取り込みと同じ項目・時刻で重なる場合は、手動入力を使う             | 前提: センサーの温度を、同じ時刻（TEST_NOW の1時間前）で、自動取り込み 20 と手動入力（`source: 'MANUAL'`）40 の2件、保存。操作: 評価。期待: センサーの `environmentalAdaptability`（SHORT）の `metrics.temperatureCelsius` が 40、`status` が `ERROR`。                                                                                                                                                                                                    |
| I-evaluation-notification-005 | 変更した判断基準があれば、それで判定し、判断基準の版と変更済みの識別を結果に残す     | 前提: センサーの温度 20（TEST_NOW の1時間前）。環境適応性の既定の判断基準を元に、温度の RANGE の閾値を `errorLower 0, normalLower 22, normalUpper 25, errorUpper 35` に変えた判断基準（`isDefault: false`、`version: 'v2'`）を `criteria.save`。操作: 評価。期待: センサーの環境適応性（SHORT）が `status: 'CAUTION'`・`criteriaVersion: 'v2'`・`isCustomCriteria: true`。`diagnosticMessage` に `CUSTOM_CRITERIA_NOTE` を含む。                           |
| I-evaluation-notification-006 | 判断基準が見つからない観点があれば、評価を失敗させる（設定の不整合を握りつぶさない） | 前提: `criteria.getAllEffective` が空の Map を返す判断基準サービスで、`createEvaluationService` を直接組み立てる（リポジトリ・通知・時計は実物。設定は既定値から組む。連携は `vi.fn`）。操作: `evaluateAll('DEV')`。期待: 「判断基準が見つかりません」を含む例外で reject。                                                                                                                                                                                                         |

#### 異常検知と通知（UC-10）

共通の前提: センサーの温度を保存し、`evaluateAll('DEV')` で評価して、通知を確認する。通知は「注意」「異常」への変化で作る。「現在」を持つ観点（環境適応性）の通知は、「現在」と「期間の評価」ごとに判定する（ADR-0033）。I-evaluation-notification-007〜009 は、過去の正常な観測（`normalPast`）をあわせて保存し、「期間の評価」を正常に保つ（「現在」だけが変わる）。環境適応性は、ハウスとセンサーの両方で評価されるが、通知は、センサー（設備）だけ（ハウスの集約の結果は通知しない）。ロボットのデータがなく取得の割合が低いため、データ活用度合い（ハウス）も「異常」になる（テスト中のコメント）。そのため、温度 30 のときの初回の通知は 2件（環境適応性のセンサーの「現在」、データ活用度合いのハウス）。

| ID                            | テスト名                                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-evaluation-notification-007 | 観点が「注意」に変わったら、ステータス・観点名・設備・診断メッセージを含む通知を作る | 前提: 過去の正常な観測（`normalPast`）と、センサーの温度 30（TEST_NOW の1時間前）。操作: 評価。期待: `notificationsCreated` が 2。センサー宛の通知が、`kind: 'STATUS_CHANGE'`・`viewpointId: 'environmentalAdaptability'`・`status: 'CAUTION'`。`message` に「【注意】環境適応性（テストセンサー）［現在］」と「温度 30.0℃（注意）」を含む。`deliveries` が `[IN_APP, SUCCESS]`・`[WEB_PUSH, PENDING]` の順の2件。 |
| I-evaluation-notification-008 | 同じ状態が続く間は、通知を繰り返さない | 前提: 過去の正常な観測（`normalPast`）と、センサーの温度 30。1回目の評価で通知 2件。操作: 続けて2回目の評価、時計を3時間進めて3回目の評価。期待: 2回目は `statusChanges: 0`・`notificationsCreated: 0`。3回目は `notificationsCreated` が 0。通知の総数は 2件のまま。 |
| I-evaluation-notification-009 | 「注意」から「異常」に悪化したら、新しい通知を作る | 前提: 過去の正常な観測（`normalPast`）と、温度 30（TEST_NOW の2時間前）で評価（注意の通知）。操作: 温度 45（TEST_NOW の1時間前）を追加して再評価。期待: 2回目の `notificationsCreated` が 1（「期間の評価」は正常のまま。「現在」の異常）。`status: 'ERROR'` かつ環境適応性の通知が 1件（センサー）。 |
| I-evaluation-notification-011 | 正常・不明の評価では、通知を作らない（不明の通知は不要とする暫定）。登録直後の設備は、観測値がなくても、データ活用度合いを不明にする | 前提: 設備を、評価時刻に登録し直後とする。観測値を保存しない（データなし）。操作: 評価。期待: `statusChanges` が 0 より大きい。`notificationsCreated` が 0。通知の一覧が空配列。 |
| I-evaluation-notification-012 | 状態の変化を記録し、評価結果（派生データ）を連携キューに積む                         | 前提: センサーの温度 30（TEST_NOW の1時間前）。操作: 評価後に、`evaluations.getLastStatusChange(センサー, 'environmentalAdaptability')` と、`federation.listDue(TEST_NOW + 1秒, 1000)` を取得。期待: 状態の変化が `status: 'CAUTION'`・`changedAt` が TEST_NOW。キューの全項目が `targetType: 'EVALUATION'`。件数が 18。`targetRef` が `SENSOR-T1#environmentalAdaptability` の項目の `payload` が `status: 'CAUTION'` を含む。 |

#### 通知の一覧・既読（UC-05, UC-22）

共通の前提（`withNotifications`）: 過去の正常な観測（`normalPast`）と、センサーの温度 30 を評価して、状態の変化の通知 2件（環境適応性のセンサーの「現在」、データ活用度合いのハウス）を作る。`withHttpFiles` で作ったコンテキストに、ロボットのフィクスチャ（`robot/robot-sample-001.json`）を置き、ファイルサーバーの障害（`files.faults`）を `DOWN` にして、`ingestionService.runSource('robot')` を実行し、取り込みの失敗の通知（種別 `INGESTION_FAILURE`。取り込み元 `robot`）を1件作る。計 3件の通知。

| ID                            | テスト名                                                       | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-evaluation-notification-013 | 一覧を、種別・既読／未読で絞り込める。既読の状態は利用者ごと   | 操作: `list(USER, { limit: 20 })` の先頭の通知を `markRead`。その後、`readState: 'UNREAD'`、`readState: 'READ'`、`kind: 'INGESTION_FAILURE'`、別の利用者（`someone-else`）の `readState: 'UNREAD'` で一覧を取得。期待: 全件 3件。未読 2件、既読 1件。種別の絞り込みの `sourceId` が `['robot']`、その `equipmentId` が `undefined`。別の利用者の未読が 3件（既読の状態が利用者ごと）。 |
| I-evaluation-notification-014 | 未読の件数を数え、一括で既読にする（絞り込みの範囲または全件） | 操作と期待: `unreadCount(USER)` が 3。`markAllRead(USER, { kind: 'INGESTION_FAILURE' })` の戻りが 1、その後の `unreadCount` が 2。`markAllRead(USER, {})` の戻りが 2、その後の `unreadCount` が 0。 |
| I-evaluation-notification-015 | ページ分割し、カーソルで次のページを取得できる                 | 操作: `list(USER, { limit: 2 })` の `nextCursor` を指定して、次の `limit: 2` を取得。期待: 1ページ目が 2件で `nextCursor` が null でない。2ページ目が 1件で `nextCursor` が null。 |

#### Web Push の配信と再送（FR-7.2, FR-7.7。JB-04）

共通の前提（`withSubscriptions`。購読 ID の既定は `s-1` の 1 件）: 過去の正常な観測（`normalPast`）と、センサーの温度 30 を評価して、通知 2件を作り、購読ごとに Web Push の購読（購読 ID、ユーザー `test-user`、endpoint `https://push.invalid/<購読 ID>`、有効）を保存する。補助: `firstNotification`（作成日時が最も古い通知）、`webPushOf`（通知の `WEB_PUSH` の配信を返す）、`deliver`（`notificationService.deliverPending`）、`failWith`（Web Push のモックの停止・拒否の設定）。

| ID                            | テスト名                                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-evaluation-notification-017 | 購読がなければ、配信する相手がなく、配信は完了とする（画面内の通知のみ）           | 前提: 購読を保存しない（過去の正常な観測（`normalPast`）と、センサーの温度 30 を評価して通知 2件）。操作: `deliverPending`。期待: `notificationsProcessed: 2`・`delivered: 0`・`failed: 0`。Web Push のモックの配信が空配列。先頭（作成日時が最も古い）の通知の `WEB_PUSH` の配信が `result: 'SUCCESS'`・`attempts: 0`。続けて `deliverPending` すると `notificationsProcessed: 0`。 | |
| I-evaluation-notification-019 | 復旧後の再送で配信できる                                                           | 前提: 障害 `DOWN` で1回 `deliverPending`（失敗）。操作: 障害を `UP` に戻し、時計を 1 分進めて、`deliverPending`。期待: 戻りが `delivered: 2`・`failed: 0`。最初の通知の Web Push の配信が `SUCCESS`・`attempts: 2`。 |
| I-evaluation-notification-021 | 配信の失敗が通知のエラー以外（想定外）でも、記録して再送の対象にする               | 前提: Web Push のモックの `deliver` を `mockRejectedValue(new Error('想定外'))` に差し替える（通知のエラー型ではない例外）。操作: `deliverPending`。期待: 先頭（作成日時が最も古い）の通知の `webPushDeliveries` の先頭が `result: 'FAILURE'`・`errorMessage: '配信に失敗しました'`。                                                                                                                                                                  |

#### 農業情報基盤との連携（UC-11。JB-03）

共通の前提（`withQueue`）: センサーの温度 20（TEST_NOW の1時間前）を保存して評価し、連携キューに評価結果 18件を積む。連携は `context.container.jobRunner.run('JB-03')` で実行する。再試行の間隔は、基準 5分から試行ごとに2倍、上限 60分。

| ID                            | テスト名                                                                               | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-evaluation-notification-022 | 連携キューの項目を送り、結果（成功）を記録する                                         | 操作: `run('JB-03')`。期待: 戻りが `jobId: 'JB-03'`・`summary: { sent: 18, failed: 0, held: 0 }`。連携のモックの受信が 18件。連携の記録（`listLogs`）の先頭が `result: 'SENT'`・`itemCount: 18`。`countByStatus` が `SENT: 18`・`PENDING: 0`。続けて `run('JB-03')` すると `sent: 0`（送信済みは再び送らない）、記録は 1件のまま（キューが空なら記録を作らない）。                                                                             |
| I-evaluation-notification-023 | 農業情報基盤が停止していたら、連携を保留し、他の機能（取り込み・評価・通知）は継続する | 前提: 連携の障害を `DOWN`。操作: `run('JB-03')`、続けて `evaluateAll('DEV')`。期待: 連携の戻りが `summary: { held: 18 }`。`countByStatus` が `HELD: 18`。連携の記録の先頭が `result: 'HELD'`・`message` に「保留」を含む。評価の戻りが `equipmentEvaluated: 3`。                                                                                                                                                                              |
| I-evaluation-notification-024 | 保留中は間隔を広げながら再試行し、復旧後に、保留していた項目をすべて送る               | 前提: 連携の障害を `DOWN` にして `run('JB-03')`（1回目の保留。次の試行は5分後）。操作と期待（時刻は1回目からの経過）: 0分で `run` → `held: 0, sent: 0`（次の試行の日時の前）。5分で `run`（まだ `DOWN`）→ `held: 18`（2回目の失敗）。10分で `run` → `held: 0, sent: 0`（2回目の失敗で間隔が10分に広がったため、まだ送らない）。障害を `UP` に戻し、15分で `run` → `sent: 18`。連携のモックの受信が 18件。                                        |
| I-evaluation-notification-025 | 連携先が受け付けなかった場合は、失敗として記録し、再試行の間隔を上限まで広げる         | 前提: 連携の障害を `REJECT`。操作: `run('JB-03')`。期待: 戻りが `failed: 18`。TEST_NOW の24時間後を基準にした `listDue` の先頭 1件が `status: 'FAILED'`・`attempts: 1`・`result: '農業情報基盤への連携に失敗しました'`。その項目の `attempts` を 20 に更新し、時計を24時間進めて再度 `run('JB-03')`（`REJECT` のまま）。さらに、時計の現在から48時間後を基準にした `listDue(…, 100)` の先頭の項目の、次の試行の日時と現在時刻の差が、720分以下。 |
| I-evaluation-notification-026 | 想定外のエラーも、失敗として記録する                                                   | 前提: 連携のモックの `send` を `mockRejectedValue(new Error('想定外'))` に差し替える（連携の停止のエラー型ではない例外）。操作: `run('JB-03')`。期待: 戻りが `summary: { failed: 18 }`。                                                                                                                                                                                                                                                         |

#### ダッシュボード（UC-01）

共通の前提: 補助関数 `get(context, overrides)` が、`dashboardQuery.get` を、既定で、設備 `HOUSE-T1`（ハウス）・`horizon: 'LONG'`・`periodDays: 7` で呼ぶ。ハウスの観点は10個。データが古いかの基準は、設備ごとの取得間隔 × 3（最低 3 分）。基準をそろえるテストは、ロボット・センサーの取得間隔を 15 分にして（`useFifteenMinuteIntervals`）、45 分にする。

| ID                            | テスト名                                                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-evaluation-notification-027 | 評価がまだなら、全観点を不明にして、評価されていない旨を示す。データは未取得                         | 前提: 評価も観測値の保存もしない。ロボット・センサーに、`withSourceFilePaths` でファイルのパスを設定（自動取り込みの対象にする）。操作: `get(context)`。期待: `dataFreshness: 'NONE'`・`lastReceivedAt: null`・`evaluatedAt: null`・`summary: { NORMAL: 0, CAUTION: 0, ERROR: 0, UNKNOWN: 10 }`。観点カードが 10件。先頭のカードが `name: '収穫精度'`・`status: 'UNKNOWN'`・`statuses: { short: null, long: 'UNKNOWN' }`・`horizonUsed: 'LONG'`。先頭の `diagnosticMessage` に「評価がまだ行われていません」を含む。10件すべての `recommendedAction` が「データの取得・入力を確認してください（取り込みの状況、手動入力）。」。                                                                                                                                                                                                                                               |
| I-evaluation-notification-028 | 観点を表示順に、ステータス・主要メトリクス・診断メッセージ・推奨アクションつきで返し、件数を集計する | 前提: ロボット・センサーの取得間隔を 15 分にし（`useFifteenMinuteIntervals`）、`withSourceFilePaths` でファイルのパスを設定。`generateAutoObservations`（ロボット・センサー、TEST_NOW の3時間前から15分前まで、15分間隔、seed 1）と `generateManualObservations`（ロボット、TEST_NOW の30分前）を保存して評価。操作: `get(context)`。期待: 観点の並びが 収穫精度（harvestAccuracy）、harvestSpeed、environmentalAdaptability、operability、maintainability、costEfficiency、safety、dataUtilization、durability、satisfaction の順。`harvestSpeed` のカードが `status: 'NORMAL'`、`metrics` のキーが `averageSecondsPerFruit`・`travelStoppedRatePercent`、`statusDetail`（「期間の評価」）が null、`current.statusDetail`（「現在」）が `category: 'NORMAL'` を含む（ステータスは、「現在」の結果だけが持つ。ADR-0029）、`recommendedAction` に「維持」を含む。`summary.UNKNOWN` が 0 より大きく、`summary` の合計が 10。`evaluatedAt` が TEST_NOW。`dataFreshness` が `'FRESH'`。`staleEquipment` が空配列。 |
| I-evaluation-notification-029 | 最終のデータ取得から取得間隔の3倍が過ぎたら、データが古いとする                                      | 前提: ロボット・センサーの取得間隔を 15 分にし（`useFifteenMinuteIntervals`）、`withSourceFilePaths` でファイルのパスを設定。センサーの温度 20（TEST_NOW の1分前に取得）を保存して評価。操作と期待（境界値）: そのまま取得 → `FRESH`。時計を44分進めて取得（最終の取得から45分ちょうど）→ `FRESH`。さらに2分進めて取得（47分）→ `STALE`。そのときの `lastReceivedAt` が TEST_NOW の1分前の時刻。`staleEquipment` が、センサー 1 件（`equipmentId`・`name`・`lastReceivedAt`（TEST_NOW の1分前）・`thresholdMinutes: 45`）。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| I-evaluation-notification-030 | 短期視点を指定すると、短期評価を持つ観点は短期の結果を、持たない観点は長期の結果を返す               | 前提: センサーの温度 30（TEST_NOW の1分前）を保存して評価。操作: `get(context, { horizon: 'SHORT' })`。期待: `environmentalAdaptability` が `horizonUsed: 'SHORT'`・`statuses: { short: 'CAUTION', long: 'CAUTION' }`。`satisfaction` が `horizonUsed: 'LONG'`・`statuses: { short: null, long: 'UNKNOWN' }`。                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| I-evaluation-notification-031 | 長期の期間を切り替えられる                                                                           | 前提: センサーの温度 30（TEST_NOW の3日前）を保存して評価。操作: `periodDays: 1` と `periodDays: 7` で取得。期待: `environmentalAdaptability` の `statuses.long` が、1日のとき `UNKNOWN`、7日のとき `CAUTION`。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| I-evaluation-notification-032 | 対象の設備を選ぶと、その種別の観点だけを返す（ロボット7、センサー1）                                 | 前提: 観測値なしで評価。操作: ロボット・センサーを指定して取得。期待: ロボットの観点カードが 7件。センサーの観点カードの `viewpointId` が `['environmentalAdaptability']` のみ。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| I-evaluation-notification-033 | 存在しない設備・論理削除した設備は、見つからないエラーにする                                         | 前提: ロボットを `isDeleted: true` で保存し直す。操作: ロボットの `get`、存在しない設備 `NONE` の `get`。期待: どちらも `code: 'NOT_FOUND'` で reject。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

#### ジョブ（JB-01〜JB-05）とスケジューラ

共通の前提: デフォルトのスケジュール（`DEFAULT_SCHEDULE`）は、JB-01 1分、JB-02 5分、JB-03 5分、JB-04 1分、JB-05 1分の間隔。

| ID                            | テスト名                                                                     | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-evaluation-notification-036 | ジョブの識別子を判定できる                                                   | 操作: `isJobId` を、`JOB_IDS` の全要素と `'JB-99'` に呼ぶ。期待: `JOB_IDS` の全要素が true。`'JB-99'` が false。（コンテナ・時計は使わない）                                                                                                                                                                                                                                                                            |
| I-evaluation-notification-037 | ジョブを、識別子から起動できる（取り込み・評価・連携・通知の配信）           | 前提: `withHttpFiles` のコンテキストで、ロボットの取り込み元にフィクスチャ `robot/robot-sample-001.json`、環境センサーの取り込み元に `environment-sensor/sensor-sample-001.json` を置く。操作: `JOB_IDS` の全ジョブを `jobRunner.run(jobId)` で `Promise.all` で起動。期待: 結果の `jobId` の並びが `JOB_IDS` と同じ。JB-01 の結果の `summaries` が、`sourceId: 'robot'`（`recordCount: 7`）と `sourceId: 'environment-sensor'` の2件。JB-02 の結果が `summary.equipmentEvaluated: 3`。（JB-03・JB-04 は、`jobId` の確認のみ） |
| I-evaluation-notification-038 | 時計を進めると、間隔が来たジョブだけを実行する（手動・テストから起動できる） | 操作と期待（`scheduler.tick` の戻り）: 1回目 → `['JB-01','JB-02','JB-03','JB-04','JB-05']`。時計を進めずすぐ → `[]`。1分進めて → `['JB-01','JB-04','JB-05']`。さらに4分進めて（計5分）→ `['JB-01','JB-02','JB-03','JB-04','JB-05']`。                                                                                                                                                                                                         |
| I-evaluation-notification-039 | 1つのジョブが失敗しても、他のジョブは実行する                                | 前提: `runner.run` をモック（JB-01 は reject、ほかは成功）にして `createScheduler`（`DEFAULT_SCHEDULE`）を作る。操作: `tick`。期待: 戻りが `['JB-01','JB-02','JB-03','JB-04','JB-05']`。`run` が 5回呼ばれる。                                                                                                                                                                                                                |
| I-evaluation-notification-040 | 実行中の tick に重ねて呼び出しても、二重に実行しない                         | 前提: `run` が 20ms（実時間）後に成功を返すモック。プランは JB-01 のみ。操作: `tick` を `Promise.all` で2回同時に呼ぶ。期待: 1つ目が `['JB-01']`、2つ目が `[]`。`run` が 1回だけ呼ばれる。                                                                                                                                                                                                                            |
| I-evaluation-notification-041 | 実時間の間隔で tick を繰り返し、止められる                                   | 前提: `now` を呼ぶたびに1分進む時計（`createSteppingClock`）と、JB-04（1分間隔）のみのプラン、`run` が成功を返すモック。操作: `scheduler.start(5)` を2回呼び、`run` が 2回以上呼ばれるまで `vi.waitFor` で待つ。`stop` を2回呼び、その時点の呼び出し回数を記録して実時間 30ms 待つ。期待: 待ったあとの呼び出し回数が、止めた時点と同じ（止まったあとは tick しない）。                                              |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

- 「通知の条件（D-37・D-38・D-42）」と「通知の経過・回復日時（ADR-0019 の D-42）」の補助 `evaluateAfter` は、時計を進め、過去の正常な観測（`normalPast`）と、センサーの温度（固定の日時 TEST_NOW の1時間前を上書き）を保存して評価する。「期間の評価」は正常に保ち、「現在」だけを変える（D-38 の判定を、「現在」の通知で確かめる）。不明を挟んだ再通知のテスト（I-evaluation-notification-052）は、8 日進めた時計を基準に、過去の正常な観測（温度 20 を 10 件、48〜57 時間前）と温度 30（1時間前）を保存し直す。古いデータの通知のテスト（I-evaluation-notification-057・058）、Web Push の配信の対象のテスト（I-evaluation-notification-062）、判断基準の変更の再評価のテスト（I-evaluation-notification-087）も、過去の正常な観測をあわせて保存する。
- 「「現在」と「期間の評価」ごとの通知（ADR-0033）」（I-evaluation-notification-089〜094）は、「現在」に使う観測（TEST_NOW の1時間前）と、「期間の評価」（7 日）だけに入る観測（TEST_NOW の 48 時間前から 1 時間ずつ前）を、別々に上書きして、両方の評価の種類を独立に変える。「期間の評価」を注意に保つときは、温度 30 を 10 件（`cautionPast`）保存する。I-evaluation-notification-093・094 は、評価の種類ごとの履歴がまだない状態（切り替えの直後）を、最終ステータスの状態の変化だけを記録して作る。
- I-evaluation-notification-095 は、「期間の評価」を注意に保つ過去の観測（温度 30 を 10 件）を保存し、`evaluateAfter` を使わずに、「現在」だけを 注意 → 正常 → 注意 に変える。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-evaluation-notification-043 | 評価（JB-02） | ハウスの環境適応性は、配下のセンサーの結果から求める（基本構成では、センサーと同じ結果） |
| I-evaluation-notification-044 | 評価（JB-02） | 合計（累積）の項目は、自動があれば自動だけを評価に使い、手動入力は評価に使わない（D-26。両方とも保持する） |
| I-evaluation-notification-045 | 評価（JB-02） | 合計（累積）の項目で、自動がなければ、手動入力だけを評価に使う（手動のみの運用） |
| I-evaluation-notification-046 | 満足度の最終ステータス（通知・連携の基準）は、30 日で評価する（D-18） | 20 日前の満足度（すべて 1）でも、30 日の期間の中のため、「異常」になり、通知する |
| I-evaluation-notification-047 | 満足度の最終ステータス（通知・連携の基準）は、30 日で評価する（D-18） | 7 日より前の入力は、ほかの観点の最終ステータスには使わない（従来どおり 7 日） |
| I-evaluation-notification-048 | 異常検知と通知（UC-10） > 通知の条件（D-37・D-38・D-42） | 再発: 異常 → 正常が 15 分以上続く → 異常 は、新しい出来事として通知する（60 分以内でも抑制しない） |
| I-evaluation-notification-049 | 異常検知と通知（UC-10） > 通知の条件（D-37・D-38・D-42） | 短い行き来: 異常 → 正常が 15 分未満 → 異常 は、同じ出来事として通知しない |
| I-evaluation-notification-050 | 異常検知と通知（UC-10） > 通知の条件（D-37・D-38・D-42） | 改善（異常 → 注意）は、通知しない |
| I-evaluation-notification-051 | 異常検知と通知（UC-10） > 通知の条件（D-37・D-38・D-42） | 注意 → 異常 → 注意 → 異常: 悪化（注意 → 異常）は通知し、同じ出来事で、異常を繰り返さない |
| I-evaluation-notification-052 | 異常検知と通知（UC-10） > 通知の条件（D-37・D-38・D-42） | 不明を挟んだ再通知はしない: 注意 → 不明（データなし）→ 注意 は、継続とみなす |
| I-evaluation-notification-053 | 異常検知と通知（UC-10） > 通知の条件（D-37・D-38・D-42） | 不明の記録は、状態の変化の履歴に残る（評価の推移・経過のため） |
| I-evaluation-notification-054 | 異常検知と通知（UC-10） > 通知の本文の評価の種類（ADR-0028 の D-1） | 「現在」だけが悪いとき（期間の評価は正常）は、［現在］と、「現在」の診断メッセージ |
| I-evaluation-notification-055 | 異常検知と通知（UC-10） > 通知の本文の評価の種類（ADR-0028 の D-1） | 通知・連携の基準（最終ステータス）の期間は 7 日のまま。表示の既定の期間は 30 日で、30 日では正常でも、7 日で悪ければ通知する |
| I-evaluation-notification-056 | 異常検知と通知（UC-10） > 通知の本文の評価の種類（ADR-0028 の D-1） | 「期間の評価」だけが悪いとき（「現在」は正常）は、［期間の評価］と、「期間の評価」の診断メッセージ |
| I-evaluation-notification-057 | 異常検知と通知（UC-10） > 通知の本文の評価の種類（ADR-0028 の D-1） | 古いデータで判定した「現在」で出た通知は、評価の種類の欄に「古いデータ」を添える（［現在・古いデータ］）。新しいデータの「現在」は、今のまま |
| I-evaluation-notification-058 | 異常検知と通知（UC-10） > 通知の本文の評価の種類（ADR-0028 の D-1） | 止まって（値が古くなって）も、同じ日のうちは、状態が変わらないため、通知を重ねない。再開しても、同じ出来事として、再通知しない |
| I-evaluation-notification-059 | 異常検知と通知（UC-10） > 通知の本文の評価の種類（ADR-0028 の D-1） | 同じ悪さのときも、「現在」の通知は、［現在］と「現在」の診断メッセージ。連携のペイロードは、従来どおり「期間の評価」の指標・診断メッセージ（連携の指標の意味を変えない） |
| I-evaluation-notification-060 | 異常検知と通知（UC-10） > 通知の本文の評価の種類（ADR-0028 の D-1） | 「現在」を持たない観点（7 観点）は、常に［期間の評価］ |
| I-evaluation-notification-061 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 購読している端末へ配信し、購読ごとの配信の状態と、まとめの状態を記録する。配信済みの通知は、再び配信しない |
| I-evaluation-notification-062 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 配信の対象は、最初の配信の実行時点の購読。そのあとに購読した端末には、過去の通知を配信しない（I-07） |
| I-evaluation-notification-063 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 配信に失敗したら、購読ごとに記録して、1 分後に再送する。次の試行の日時の前は、再送しない。画面内の通知には影響しない |
| I-evaluation-notification-064 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 再送の間隔は、1 分から倍々（1・2・4・8・16・32 分）。通知を作ってから 1 時間（60 分）で、断念する。断念した通知は、画面内の通知として残る |
| I-evaluation-notification-065 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 失敗した購読にだけ、再送する。届いた購読には、再配信しない（二重配信がない） |
| I-evaluation-notification-066 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | Web Push の有効期限（TTL）は、期限（通知を作ってから 1 時間）までの残りの秒数。再送が遅れると、短くなる |
| I-evaluation-notification-067 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 購読が無効（解除・期限切れ）なら、購読を無効にして、その購読への配信は断念する |
| I-evaluation-notification-068 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 再送待ちの間に、購読が解除（無効に）されたら、その購読への配信は断念する |
| I-evaluation-notification-069 | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 購読ごとの状態を持たない通知（新しい通知の、最初の配信）: 購読ごとの形式で配信する |
| I-evaluation-notification-069a | Web Push の配信と再送（FR-7.2, FR-7.7。JB-04。ADR-0019 の D-38） | 購読ごとの状態を持たない、以前の形式の失敗: 再送・変更されず、無視される |
| I-evaluation-notification-070 | ダッシュボード（UC-01） > 手動のみの運用（自動取り込みが有効でない間。ADR-0016 の D-12） | ロボット・センサーとも自動取り込みが有効でなければ、警告せず（古い・未取得にしない）、最終の手動入力の日時を返す。以前の自動取り込みのデータが古くても、警告しない |
| I-evaluation-notification-071 | ダッシュボード（UC-01） > 手動のみの運用（自動取り込みが有効でない間。ADR-0016 の D-12） | 手動入力がまだなければ、最終の手動入力は、なし（null）。論理削除した手動入力は、数えない。警告はしない |
| I-evaluation-notification-072 | ダッシュボード（UC-01） > 手動のみの運用（自動取り込みが有効でない間。ADR-0016 の D-12） | 一部の種別だけ有効なら、有効な設備だけで、従来どおり判定する（無効な種別の設備は、判定しない）。無効な種別の設備を選べば、手動のみ |
| I-evaluation-notification-073 | ダッシュボード（UC-01） > 手動のみの運用（自動取り込みが有効でない間。ADR-0016 の D-12） | HTTP は、設備ごとのファイルパスがない設備は、取り込み元が有効でも、手動のみ（取得されないため）。パスがある設備は、従来どおり |
| I-evaluation-notification-074 | ダッシュボード（UC-01） > 手動のみの運用（自動取り込みが有効でない間。ADR-0016 の D-12） | 自動取り込みが有効な間は、従来どおり（手動入力は、判定に含めない。最終の手動入力は、なし） |
| I-evaluation-notification-075 | ダッシュボード（UC-01） > 設備ごとの「古い」の基準（ADR-0016 の D-12） | 設備ごとに、その設備の取得間隔 × 3（既定: ロボット 1 分 → 3 分、センサー 5 分 → 15 分）で判定する。ハウスは、配下のいずれかが古ければ、古い |
| I-evaluation-notification-076 | ダッシュボード（UC-01） > 設備ごとの「古い」の基準（ADR-0016 の D-12） | 設備の取得間隔を変えると、その設備の基準が変わる（ロボットを 1 時間にすると 180 分） |
| I-evaluation-notification-077 | ダッシュボード（UC-01） > 設備ごとの「古い」の基準（ADR-0016 の D-12） | 最低 3 分（1 分間隔のロボットで、3 分は新しい・3 分を超えると古い） |
| I-evaluation-notification-078 | ダッシュボード（UC-01） > 設備ごとの「古い」の基準（ADR-0016 の D-12） | まだデータのない設備は、判定の対象にしない（ほかの設備にデータがあれば、その設備だけで判定する） |
| I-evaluation-notification-079 | ダッシュボード（UC-01） > 設備ごとの「古い」の基準（ADR-0016 の D-12） | どの設備にもデータがなければ、未取得（NONE）。古い設備は、ない |
| I-evaluation-notification-080 | ダッシュボード（UC-01） > 設備ごとの「古い」の基準（ADR-0016 の D-12） | 手動入力は、判定に含めない（自動データの停止が隠れない） |
| I-evaluation-notification-081 | ダッシュボード（UC-01） > 設備ごとの「古い」の基準（ADR-0016 の D-12） | 最終のデータ取得（lastReceivedAt）は、判定の対象の設備の、最も新しい受信日時 |
| I-evaluation-notification-082 | ジョブ（JB-01〜JB-05）とスケジューラ | ジョブランナーは、5つのサービスを組み合わせて作る |
| I-evaluation-notification-083 | 通知の経過・回復日時（ADR-0019 の D-42） | 通知ごとに、次の通知までの経過と、最初に正常に戻った日時（通知の時点からの経過時間つき）を返す（10:00 異常 → 10:20 正常 → 10:40 異常） |
| I-evaluation-notification-084 | 通知の経過・回復日時（ADR-0019 の D-42） | 1 件ずつのページで読んでも、同じ（次の通知が、別のページにあっても、経過を導出する） |
| I-evaluation-notification-085 | 通知の経過・回復日時（ADR-0019 の D-42） | 注意 → 異常 の通知: 注意の通知の経過に、異常への変化が入る。どちらも、未回復 |
| I-evaluation-notification-086 | 通知の経過・回復日時（ADR-0019 の D-42） | 取り込み失敗の通知には、経過を付けない。履歴がない状態変化の通知（設備を削除した、など）は、経過を示せない（null） |
| I-evaluation-notification-087 | 異常検知と通知（UC-10） | 判断基準の変更の再評価（契機 `CRITERIA_CHANGE`）で「注意」に変わったら、通知の本文に「判断基準の変更による」を示す。通常の評価では示さない（D-24） |
| I-evaluation-notification-088 | 登録から基準の長さが経った設備で、観測値が 1 件もなければ、データ活用度合い（ハウス）は 0% の異常になり、通知する | 前提: 設備は、評価時刻より前に登録済み（作成日時は 10/01）。観測値を保存しない。操作: 評価。期待: `notificationsCreated` が 1。通知は、ハウスのデータ活用度合い（ステータス ERROR）だけ。 |
| I-evaluation-notification-089 | 異常検知と通知（UC-10） > 「現在」と「期間の評価」ごとの通知（ADR-0033） | 「期間の評価」が注意のままでも、「現在」が 注意 → 正常（15 分以上）→ 注意 になったら、「現在」の再悪化を通知する |
| I-evaluation-notification-090 | 異常検知と通知（UC-10） > 「現在」と「期間の評価」ごとの通知（ADR-0033） | 「現在」が注意のままでも、「期間の評価」が 異常 → 正常（15 分以上）→ 異常 になったら、「期間の評価」の再悪化を通知する |
| I-evaluation-notification-091 | 異常検知と通知（UC-10） > 「現在」と「期間の評価」ごとの通知（ADR-0033） | 同じ評価で両方が悪化したら、「現在」と「期間の評価」の通知を 1 件ずつ作る（それぞれの診断メッセージ） |
| I-evaluation-notification-092 | 異常検知と通知（UC-10） > 「現在」と「期間の評価」ごとの通知（ADR-0033） | 連携と最終ステータスの記録は、今のまま（「現在」だけが変わっても、最終ステータスが同じなら、連携しない） |
| I-evaluation-notification-093 | 異常検知と通知（UC-10） > 「現在」と「期間の評価」ごとの通知（ADR-0033） | 評価の種類の履歴がまだない（切り替えの直後）: 最終ステータスの履歴で判定する。通知済みの状態が続くだけなら、通知しない |
| I-evaluation-notification-094 | 異常検知と通知（UC-10） > 「現在」と「期間の評価」ごとの通知（ADR-0033） | 評価の種類の履歴がまだない（切り替えの直後）: 正常が 15 分以上続いたあとの本当の悪化は、通知する |
| I-evaluation-notification-095 | 通知の経過・回復日時（ADR-0019 の D-42） | 「現在」の通知の経過・回復日時は、「現在」の履歴と、次の「現在」の通知までで求める（「期間の評価」が悪いままでも、回復を示す。ADR-0033） |

## `tests/integration/evaluation-per-equipment.test.ts`

### 概要

評価の単位: 設備（ロボット・環境センサー）ごとに評価し、ハウスの結果は、配下の設備のうち最も悪い結果にする（D-19。FR-5.3）。 運用面の観点（データ活用度合い・満足度）は、ハウス単位のまま。基本構成（ハウス 1・ロボット 1・センサー 1）では、結果は変わらない。 複数台のロボット・センサーがある構成のテストは、合成データ（実データは使わない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-evaluation-per-equipment-001 | 複数台のロボット: ハウスは、最も悪いロボットの結果 | ロボット B が 12:00 に転倒、A が 12:01 に稼働中 → ハウスの短期は「異常」（最新の A だけで、B の転倒を見逃さない） |
| I-evaluation-per-equipment-002 | 複数台のロボット: ハウスは、最も悪いロボットの結果 | ハウスの結果は、最も悪いロボットの結果と同じ（メトリクス・判定・推奨アクション）。ほかの期間も、期間ごとに最悪を採る |
| I-evaluation-per-equipment-003 | 複数台のロボット: ハウスは、最も悪いロボットの結果 | 悪いロボットがなければ、診断メッセージの設備名は、正常の判定でも先頭のロボット（複数台のときだけ付く） |
| I-evaluation-per-equipment-004 | 複数台のロボット: ハウスは、最も悪いロボットの結果 | 1 台がデータなし（不明）でも、判定できた台の悪化を、ハウスの結果にする |
| I-evaluation-per-equipment-005 | 複数台のロボット: ハウスは、最も悪いロボットの結果 | すべてのロボットがデータなしなら、ハウスも「不明」（設備名は付けない） |
| I-evaluation-per-equipment-006 | 複数のセンサー: ハウスの環境適応性は、最も悪いセンサーの結果 | センサー 1 が 40℃、1 分後にセンサー 2 が 22℃ → ハウスは「異常」。短期も、長期の平均も、混ぜない |
| I-evaluation-per-equipment-007 | 複数のセンサー: ハウスの環境適応性は、最も悪いセンサーの結果 | センサーごとの結果は、そのセンサーの観測値だけで評価する（ほかのセンサーの値を混ぜない） |
| I-evaluation-per-equipment-008 | 運用面の観点は、ハウス単位のまま | データ活用度合いは、ハウスの結果だけ（ロボット・センサーにはない）。配下の設備のデータを、まとめて数える |
| I-evaluation-per-equipment-009 | 運用面の観点は、ハウス単位のまま | 満足度は、ハウスの入力だけから評価する（設備の結果の最悪にはしない） |
| I-evaluation-per-equipment-010 | 基本構成（ハウス 1・ロボット 1・センサー 1）では、結果は変わらない | ハウスの結果は、ロボット・センサーの結果と同じ（診断メッセージに設備名を付けない） |
| I-evaluation-per-equipment-011 | 評価の実行順と、一部の設備だけの評価 | 一部の設備だけを評価するとき、ハウスは、評価しない設備の保存済みの最新の結果も使う |
| I-evaluation-per-equipment-012 | 評価の実行順と、一部の設備だけの評価 | 保存済みの結果がまだない設備（評価の前）しかないハウスは、ハウス自身の観測値で評価する（従来と同じ） |
| I-evaluation-per-equipment-013 | 評価の実行順と、一部の設備だけの評価 | ハウスの状態の変化は、集約した結果で検知し、履歴に記録する。通知は、ハウスには出さず、悪い設備（ロボット B）に出す（D-19 の論点 3） |
| I-evaluation-per-equipment-014 | 通知の単位は、設備（D-19 の論点 3） | 複数台で、ロボット B だけが異常のとき、通知はロボット B の 1 件。本文に、設備名と観点名が、1 回ずつ入る |
| I-evaluation-per-equipment-015 | 通知の単位は、設備（D-19 の論点 3） | 複数のセンサーで、センサー B だけが 40℃（異常）のとき、環境適応性の通知は、センサー B の「現在」と「期間の評価」の 1 件ずつ（ハウスの通知は出ない。ADR-0033） |
| I-evaluation-per-equipment-016 | 通知の単位は、設備（D-19 の論点 3） | 基本構成（1:1:1）で、センサーが異常のとき、環境適応性の通知は、センサーの「現在」と「期間の評価」の 1 件ずつ（ハウスの通知は出ない。ADR-0033） |
| I-evaluation-per-equipment-017 | 通知の単位は、設備（D-19 の論点 3） | 運用面の観点（データ活用度合い・満足度）は、ハウスの結果そのものを通知する |
| I-evaluation-per-equipment-018 | 通知の単位は、設備（D-19 の論点 3） | 通知しないハウスの変化も、状態の変化の履歴と連携キューには、ハウスの分を積む |
| I-evaluation-per-equipment-019 | 通知の単位は、設備（D-19 の論点 3） | D-38 の抑制は、設備ごとに動く: 短い行き来（正常が 15 分未満）は通知せず、正常が 15 分以上続いたあとの悪化は、ロボット B の 2 件目の通知になる |
| I-evaluation-per-equipment-020 | ハウスの結果の悪い設備の名前 | 複数のロボットのうち悪いロボットの名前を、ハウスの結果に持たせ、ダッシュボードの応答（API）で、「現在」にも返す。ロボット自身の結果には持たせない |
| I-evaluation-per-equipment-021 | ハウスの結果の悪い設備の名前 | すべてのロボットがデータなしで「不明」なら、設備名を持たせない（null） |
| I-evaluation-per-equipment-022 | データ連携率のスロットは、設備ごとの基準 | データ連携率のスロットは、設備ごとの「古い」の基準。評価・詳細・推移の全データ数が一致する |
| I-evaluation-per-equipment-023 | データ連携率のスロットは、設備ごとの基準 | 自動取り込みを無効にした設備は、全データ数に数えない（有効な設備だけを合算する） |
| I-evaluation-per-equipment-024 | データ連携率のスロットは、設備ごとの基準 | 配下の設備がすべて無効のハウスは、全データ数が手動入力の分だけ |
| I-evaluation-per-equipment-027 | データ連携率は、登録からの期間を数える（観測値が 1 件もなくても） | 観測値が 1 件もなくても、登録から基準の長さが経っていれば、取得数 0 で算出する。評価・詳細・推移の全データ数が一致する（登録は 60 分前: ロボット 20 個 + センサー 4 個 + 手動 1 個。ステータスは異常） |
| I-evaluation-per-equipment-028 | データ連携率は、登録からの期間を数える（観測値が 1 件もなくても） | 登録から基準の長さが経っていなければ、観測値がなくても、不明のまま（登録直後の誤通知を避ける。登録は 2 分前） |
| I-evaluation-per-equipment-025 | 同じ悪さの設備は、作成日時が早い設備を採る（ID の昇順や、一覧の順ではない） | どちらも「注意」（30℃・31℃）のとき、ハウスの結果は、作成日時が早いセンサーの値と名前 |
| I-evaluation-per-equipment-026 | 同じ悪さの設備は、作成日時が早い設備を採る（ID の昇順や、一覧の順ではない） | 作成日時が同じなら、ID の昇順で先頭のセンサー（登録は、ID の遅い方が先） |

## `tests/integration/evaluation-retry.test.ts`

### 概要

評価（JB-02）の、状態の変化の通知・連携・記録の失敗と再試行の結合テスト（ADR-0019 の D-37・D-38）。 状態の変化の記録は、通知・連携のあとに行う（完了の印）。通知・連携・記録のどれかが失敗した評価は、変化を記録せず、 次の評価で再試行する（通知が永久に失われない）。記録の前に、通知・連携が済んでいる場合は、再試行で重複しうる（許容）。 「現在」を持つ観点（センサーの環境適応性）は、評価の種類ごとに、通知 → 評価の種類の変化の記録を行い、そのあとに、最終ステータスの連携 → 記録を行う（ADR-0033）。そのため、評価の種類の記録が済んだあとの、連携・最終ステータスの記録の失敗では、再試行で「現在」の通知は重ならない。 共通の準備（`setup`）: 設備 3 件、センサーの温度 30（注意）の観測と、「期間の評価」を正常に保つ過去の観測（温度 20 を 10 件、TEST_NOW の 48〜57 時間前。「現在」の窓の外）を保存する。初回の評価で、センサーの環境適応性の「現在」が「注意」に変わり、通知は、「現在」の 1 件。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-evaluation-retry-001 | 状態の変化の通知・連携・記録の失敗と再試行 | 通知の作成が失敗した評価の次の評価で、通知が作られる（変化を記録していないため、永久に失われない） |
| I-evaluation-retry-002 | 状態の変化の通知・連携・記録の失敗と再試行 | 連携の積み込みが失敗した評価の次の評価で、変化の記録・連携が行われる（「現在」の通知は、評価の種類の記録が済んでいるため、重ならない） |
| I-evaluation-retry-003 | 状態の変化の通知・連携・記録の失敗と再試行 | 状態の変化の記録が失敗した評価の次の評価で、変化が再び検出される（連携は、重複しうる。「現在」の通知は、評価の種類の記録が済んでいるため、重ならない） |
| I-evaluation-retry-004 | 状態の変化の通知・連携・記録の失敗と再試行 | 失敗がなければ、通知の作成 → 評価の種類の変化の記録、連携への積み込み → 最終ステータスの変化の記録の順に行い、通知は 1 回だけ |
| I-evaluation-retry-005 | 状態の変化の通知・連携・記録の失敗と再試行 > ログ | 評価の失敗のログに、設備・観点・段階（通知・連携・記録）を残す（秘密情報・個人情報は含まない） |
| I-evaluation-retry-006 | 状態の変化の通知・連携・記録の失敗と再試行 > ログ | 連携・記録の失敗の段階も、ログに残る |
| I-evaluation-retry-007 | 状態の変化の通知・連携・記録の失敗と再試行 > ログ | 「評価を実行しました」のログに、状態の変化の件数と通知の件数を入れる |
| I-evaluation-retry-008 | 状態の変化の通知・連携・記録の失敗と再試行 | 評価の種類の変化の記録が失敗した評価の次の評価で、その変化が再び検出され、通知が作られる（通知は、重複しうる。ADR-0033） |

## `tests/integration/evaluation-shared-reads.test.ts`

### 概要

評価の観測値の読み取りの共有（負荷テストの同時の保存の応答時間）の結合テスト。 ハウスの評価は、配下の設備の観測値も読む（運用面の観点。D-19）。評価の対象が 1 つのハウス（と配下）だけの回は、配下の設備を先に評価した ときの読み取りを使い、同じ観測値（最長 90 日）を読み直さない。複数のハウスをまたぐ回は、共有しない（保持する量を抑えるため）。 共有しても、評価の結果（ステータス・メトリクス・診断メッセージ）は、変わらない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-evaluation-shared-reads-001 | 評価の観測値の読み取りの共有（1 つのハウスだけの回） | 手動入力の保存後の評価（ロボットと、それを含むハウス）は、各設備の観測値を、1 回ずつだけ読む（ハウスが、ロボットの観測値を読み直さない） |
| I-evaluation-shared-reads-002 | 評価の観測値の読み取りの共有（1 つのハウスだけの回） | 全設備の評価も、ハウスが 1 つだけなら、各設備の観測値を 1 回ずつだけ読む |
| I-evaluation-shared-reads-003 | 評価の観測値の読み取りの共有（1 つのハウスだけの回） | 複数のハウスをまたぐ回（全設備の評価）は、共有しない（保持する量を抑える）。ハウスの評価は、配下の設備を含めて、読む |
| I-evaluation-shared-reads-004 | 評価の観測値の読み取りの共有（1 つのハウスだけの回） | 共有しても、評価の結果は変わらない: 共有する回（ハウス 1 つ）と、共有しない回（ハウスが 2 つ）の、ハウス 1 と配下の評価結果（診断メッセージ・メトリクスを含む）が一致する |

## `tests/integration/evaluation-short-basis.test.ts`

### 概要

「現在」（短期の評価）の基準の結合テスト（ADR-0028 の D-1）。 - 「現在」を持つのは、重点 2 観点（収穫速度・環境適応性）だけ。収穫精度・操作性・メンテナンス性・安全性の、保存済みの短期の結果は、 削除せず、読む側で除外する（ハウスの集約・状態の変化の判定。通知に影響しない） - 最新の値の古さの上限は、その設備の「データが古い」の基準（取得間隔 × 設定の倍数、最低 3 分）。計測日時から数える - 古さの上限を超えた値も、本日（JST の 0 時から）の記録なら、使って判定する。古いことは、`basisStale` で結果に残す - 自動取り込みの対象でない設備（手動入力だけ）・ハウス自身の観測値は、24 時間の窓

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-evaluation-short-basis-001 | 「現在」を持たない観点（収穫精度・操作性・メンテナンス性・安全性）の、保存済みの短期の結果は、読む側で除外する | 評価（すべての設備）は、「現在」を持たない観点の短期の結果を、作らない |
| I-evaluation-short-basis-002 | 「現在」を持たない観点（収穫精度・操作性・メンテナンス性・安全性）の、保存済みの短期の結果は、読む側で除外する | ハウスの評価は、配下の設備の残った短期の結果を、集約しない（ハウスに、短期の結果ができない） |
| I-evaluation-short-basis-003 | 「現在」を持たない観点（収穫精度・操作性・メンテナンス性・安全性）の、保存済みの短期の結果は、読む側で除外する | 残った短期の結果が「異常」でも、状態の変化（通知・連携の基準）は、期間の評価だけで決まる |
| I-evaluation-short-basis-004 | 「現在」を持たない観点（収穫精度・操作性・メンテナンス性・安全性）の、保存済みの短期の結果は、読む側で除外する | 残った短期の結果が「異常」でも、通知は作らない（設備の評価も、期間の評価だけで判定する） |
| I-evaluation-short-basis-005 | 「現在」を持たない観点（収穫精度・操作性・メンテナンス性・安全性）の、保存済みの短期の結果は、読む側で除外する | 「現在」だけの評価（手動入力の保存の直後）も、残った短期の結果を、ハウスに集約しない。重点 2 観点の短期だけを作る |
| I-evaluation-short-basis-006 | 「現在」を持たない観点（収穫精度・操作性・メンテナンス性・安全性）の、保存済みの短期の結果は、読む側で除外する | 設備の削除（deleteByEquipment）は、残った短期の結果も、消す（残った結果で、失敗しない） |
| I-evaluation-short-basis-007 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | ロボット（既定 1 分間隔 × 3 = 3 分）: 上限の内の最新の累積値・ステータスコードで、収穫速度を評価する |
| I-evaluation-short-basis-008 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | ロボット: 上限（3 分）を超えた値も、本日の記録なら、使って判定する。保存した結果に、古いデータとして残る |
| I-evaluation-short-basis-009 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | ハウスの「現在」は、配下のロボットの結果から求める。古いロボットの判定も、古いデータとして引き継ぐ |
| I-evaluation-short-basis-010 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 上限を超えた値が異常な値なら、「現在」も異常と判定する（古いデータ）。期間の評価も、異常のまま |
| I-evaluation-short-basis-011 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 本日の記録がない（昨日の記録だけ）なら、「不明」。値は null、取得時刻も null。古いデータではない |
| I-evaluation-short-basis-012 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 環境センサー（既定 5 分間隔 × 3 = 15 分）: 15 分以内の最新の値は、古くない。15 分を超えた値は、古いデータ（どちらも判定する） |
| I-evaluation-short-basis-013 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 設定の倍数（STALE_AFTER_INTERVALS）に従う。倍数を 10 にすると、センサーの上限は 50 分（40 分は古くない・51 分は古い） |
| I-evaluation-short-basis-014 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 設備ごとの取得間隔に従う。センサーを 15 分間隔にすると、上限は 45 分 |
| I-evaluation-short-basis-015 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 手動入力だけの設備（取得先がない）は、24 時間の窓の中の最新の値を使う。古いデータにはならない |
| I-evaluation-short-basis-016 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 設備の自動取り込みが無効なら、取得先があっても、手動入力だけの運用と同じ（24 時間の窓） |
| I-evaluation-short-basis-017 | 最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える） | 配下に設備がなく、ハウス自身の観測値で評価するときは、24 時間の窓（上限を設けない） |

## `tests/integration/facility-access.test.ts`

### 概要

閲覧の割り当て（ハウスごと）の API の結合テスト（ADR-0013。FR-9.8）。 `GET /facility-access`（表: 行がハウス、列が一般ユーザー）・`PUT /facility-access/{facilityId}`（そのハウスを閲覧できるユーザーの置き換え）。 権限は `user:manage`（管理者のみ）。管理者（全設備を閲覧する権限をもつロール）は、割り当ての対象にならない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-facility-access-001 | 閲覧の割り当ての表（GET /facility-access） | 行は、ハウス（作成の順）と、閲覧できるユーザー。列は、一般ユーザー（管理者は、対象外のため、含めない） |
| I-facility-access-002 | 閲覧の割り当ての表（GET /facility-access） | 割り当てたユーザーを返す。削除済みのハウスは、行に出さない。存在しない・管理者に変わったユーザーは、返さない |
| I-facility-access-003 | 閲覧の割り当ての表（GET /facility-access） | 管理者以外（ユーザー管理の権限がない利用者）は、見られない（403） |
| I-facility-access-004 | 閲覧の割り当ての変更（PUT /facility-access/{facilityId}） | そのハウスを閲覧できるユーザーを、置き換える（重複は、まとめる）。応答は、変更後の行。すぐに反映される |
| I-facility-access-005 | 閲覧の割り当ての変更（PUT /facility-access/{facilityId}） | 空にすると、そのハウスを閲覧できる一般ユーザーが、いなくなる |
| I-facility-access-006 | 閲覧の割り当ての変更（PUT /facility-access/{facilityId}） | 〈…〉 は、404（変更しない） |
| I-facility-access-007 | 閲覧の割り当ての変更（PUT /facility-access/{facilityId}） | 削除済みのハウスは、404 |
| I-facility-access-008 | 閲覧の割り当ての変更（PUT /facility-access/{facilityId}） | 入力が不正（〈…〉）なら、400 で拒否し、変更しない |
| I-facility-access-009 | 閲覧の割り当ての変更（PUT /facility-access/{facilityId}） | 管理者以外は、変更できない（403） |
| I-facility-access-010 | 閲覧の割り当ての変更（PUT /facility-access/{facilityId}） | 変更履歴に、変更前後のユーザーを、操作者つきで残す |
| I-facility-access-011 | ユーザーの削除と、割り当て | ユーザーを削除すると、そのユーザーの割り当てを、すべてのハウスから外す（ほかのユーザーは、そのまま） |
| I-facility-access-012 | 閲覧の割り当ての同時の変更 | 同じハウスを同時に変更すると、片方だけが成功し（200）、もう片方は 409（他の管理者が変更しました）。更新が黙って消えない |
| I-facility-access-013 | 閲覧の割り当ての同時の変更 | 続けて変更すれば、どちらも成功する（版が進むだけ） |

## `tests/integration/facility-log-api.test.ts`

### 概要

取り込み・連携のハウス別のログ API（ADR-0013。FR-9.8）の結合テスト。 一般ユーザーは、割り当てたハウスの分だけを見る。接続先・認証情報・失敗の理由・全体の件数・キューの件数は、返さない。 全体のログ・設定（管理者向け）は、取り込みの参照権限（管理者のみ）が必要。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-facility-log-api-001 | GET /ingestion/facility-logs（ハウス別の取り込みの記録） | 一般ユーザーには、割り当てたハウスの分だけを返す。範囲外のハウス・ハウスの内訳がないログは、含めない |
| I-facility-log-api-002 | GET /ingestion/facility-logs（ハウス別の取り込みの記録） | 接続先・失敗の理由・全体の件数・再試行の回数などは、返さない |
| I-facility-log-api-003 | GET /ingestion/facility-logs（ハウス別の取り込みの記録） | 割り当てがない一般ユーザーには、何も返さない |
| I-facility-log-api-004 | GET /ingestion/facility-logs（ハウス別の取り込みの記録） | 管理者には、すべてのハウスの分を、新しい順に返す |
| I-facility-log-api-005 | GET /ingestion/facility-logs（ハウス別の取り込みの記録） | 割り当ての変更は、すぐに反映される |
| I-facility-log-api-006 | GET /ingestion/facility-logs（ハウス別の取り込みの記録） | limit と cursor で、続きを取れる |
| I-facility-log-api-007 | GET /ingestion/facility-logs（ハウス別の取り込みの記録） | ログインしていなければ、拒否する |
| I-facility-log-api-008 | GET /federation/facility-logs（ハウス別の連携の記録） | 一般ユーザーには、割り当てたハウスの分だけを返す。失敗の理由・キューの件数は、返さない |
| I-facility-log-api-009 | GET /federation/facility-logs（ハウス別の連携の記録） | 割り当てがなければ空。管理者には、すべてのハウスの分 |
| I-facility-log-api-010 | 失敗の行の設備とファイルのパス（SC-11-6 の残り） | 一般ユーザーには、失敗の記録に、設備・ファイルのパス・失敗の理由を返さない（ハウスと結果だけ） |
| I-facility-log-api-011 | 失敗の行の設備とファイルのパス（SC-11-6 の残り） | 管理者には、失敗のログの設備の識別子と、その設備のファイルのパス（取り込みの設定の応答）を返す。接続先のホスト名・認証情報は、ログに含めない |
| I-facility-log-api-012 | 全体のログ・設定（管理者向け）は、一般ユーザーには、これまでどおり使えない | 〈…〉 は、取り込みの参照権限がなければ 403 |

## `tests/integration/facility-scope-api.test.ts`

### 概要

閲覧系の API の、閲覧範囲（割り当てたハウス）による絞り込みの結合テスト（ADR-0013。FR-9.8）。 一般ユーザー（ロール general）は、割り当てられたハウス（配下のロボット・センサーを含む）だけを閲覧できる。範囲外の設備は、存在しないもの （404）として扱い、設備の有無を漏らさない。割り当てがない一般ユーザーは、何も閲覧できない。管理者は、全設備。 対象: 設備の階層・ダッシュボード・観点の詳細・推移・観測値・手動入力（一覧・登録・修正・削除）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-facility-scope-api-001 | 設備の階層・ダッシュボード・観点 | 設備の階層: 割り当てたハウス（と配下）だけ。割り当てがなければ、空。管理者は全部 |
| I-facility-scope-api-002 | 設備の階層・ダッシュボード・観点 | ダッシュボード: 範囲外のハウス・ロボット・センサーは、404（存在しないもの）。範囲内は、200 |
| I-facility-scope-api-003 | 設備の階層・ダッシュボード・観点 | 設備を省略すると、閲覧できる最初のハウス。割り当てがなければ、404 |
| I-facility-scope-api-004 | 設備の階層・ダッシュボード・観点 | 観点の詳細・推移: 範囲外の設備は 404、範囲内は 200 |
| I-facility-scope-api-005 | 観測値の一覧（GET /observations） | 設備を指定しないと、範囲内の設備の観測値だけ（手動入力の観測値を含む）。割り当てがなければ、空。管理者は全部 |
| I-facility-scope-api-006 | 観測値の一覧（GET /observations） | 範囲外の設備を指定すると、404。範囲内（ハウスを指定すると、配下を含む）は、200 |
| I-facility-scope-api-007 | 観測値の一覧（GET /observations） | キーワードで検索しても、範囲外の設備の観測値は出ない（設備名の部分一致でも） |
| I-facility-scope-api-008 | 手動入力（一覧・登録・修正・削除） | 一覧: 範囲内の設備の入力だけ。範囲外の設備を指定すると 404。割り当てがなければ空。管理者は全部 |
| I-facility-scope-api-009 | 手動入力（一覧・登録・修正・削除） | 登録: 範囲内の設備には 201、範囲外の設備は 404（登録しない）。割り当てがなければ 404 |
| I-facility-scope-api-010 | 手動入力（一覧・登録・修正・削除） | 修正・削除: 範囲内の入力は、他人の入力にもできる。範囲外の入力は 404（変更しない）。範囲外の設備へ付け替えることもできない |

## `tests/integration/federation-by-facility.test.ts`

### 概要

連携ログのハウス別の内訳（ADR-0013。一般ユーザーに、閲覧できるハウスの分だけを見せるため）の結合テスト。 項目を積むときに、送るデータの設備からハウスを決め、送った結果（成功・失敗・保留・期限切れ）を、ハウスごとの項目数で記録する。 設備に結びつかない項目（ハウスを決められない項目・設備のないデータ）は、ハウスの内訳に含めない（全設備を閲覧できる利用者だけが、全体のログで見る）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-by-facility-001 | 連携のハウス別の内訳 | 観測値の項目は、観測値の設備のハウスを、項目に持つ（複数のハウスにまたがれば、すべて） |
| I-federation-by-facility-002 | 連携のハウス別の内訳 | 評価の項目は、設備のハウスを持つ。ハウス自身の評価は、そのハウス |
| I-federation-by-facility-003 | 連携のハウス別の内訳 | 設備を特定できない項目・見つからない設備の項目は、ハウスを持たない |
| I-federation-by-facility-004 | 連携のハウス別の内訳 | 送信の結果のログに、ハウスごとの項目数を記録する（成功） |
| I-federation-by-facility-005 | 連携のハウス別の内訳 | 保留・失敗のときも、ハウスごとの項目数を記録する |
| I-federation-by-facility-006 | 連携のハウス別の内訳 | 期限切れで破棄したときも、そのハウスの分を記録する。項目の facilityIds は、破棄しても残る |
| I-federation-by-facility-007 | 連携のハウス別の内訳 | ハウスを持たない項目だけの送信は、ハウスの内訳を持たない |

## `tests/integration/federation-equipment.test.ts`

### 概要

設備の連携（D-35: 設備の名前・ID。ADR-0024）の結合テスト。 設備を登録・修正（名称・ハウスの変更）したとき、連携キューに積む。削除では、積まない（基盤のデータは、削除しない。D-28）。 連携を設定した初回に、既存の設備を、まとめて積む（enqueueAllEquipment）。 送信は、偽の transport で確かめる（実際の接続先に依存しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-equipment-001 | 設備の連携 | ハウス・ロボットを登録すると、名前・親のハウスを、設備のエンティティとして送る |
| I-federation-equipment-002 | 設備の連携 | 名称を修正すると、新しい名前を送る。名称・ハウスが変わらない修正（取得間隔だけなど）は、送らない |
| I-federation-equipment-003 | 設備の連携 | 設備を削除しても、何も送らない（基盤のデータは、削除しない。D-28） |
| I-federation-equipment-004 | 設備の連携 | 連携を設定した初回に、既存の設備（削除済みを除く）を、まとめて積む |

## `tests/integration/federation-expiry.test.ts`

### 概要

連携の破棄の期限（ADR-0016 の D-06）の結合テスト。 期限（設定値。既定 30 日）を過ぎた未送信の項目は、送らずに破棄し（状態「期限切れ」）、連携のログに「期限切れ」で記録して、通知する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-expiry-001 | 破棄の期限 | 期限（既定 30 日）を過ぎた項目は、送らずに破棄し、連携のログに「期限切れ」で記録して、通知する |
| I-federation-expiry-002 | 破棄の期限 | 破棄した項目は、状態が「期限切れ」になり、内容（payload）は消え、以後は、送信の対象にならない |
| I-federation-expiry-003 | 破棄の期限 | 期限の境界: ちょうど 30 日は、破棄しない（送る）。30 日を 1 ミリ秒でも過ぎたら、破棄する |
| I-federation-expiry-004 | 破棄の期限 | 期限は、設定値で変えられる（例: 7 日）。ログ・通知の期限の日数も、設定値になる |
| I-federation-expiry-005 | 破棄の期限 | 同じ実行で、期限内の項目は送り、期限切れの項目だけを破棄する（ログは、期限切れと成功の 2 件） |
| I-federation-expiry-006 | 破棄の期限 | 農業情報基盤が停止中でも、期限切れの項目は破棄する（期限内の項目だけが、保留になる） |
| I-federation-expiry-007 | 破棄の期限 | 通知は、60 分に 1 件（抑制の間に破棄した分は、連携のログにだけ残る）。60 分が過ぎたら、また通知する |

## `tests/integration/federation-item-size.test.ts`

### 概要

連携キューの 1 項目の大きさ（ADR-0016 の D-06）の結合テスト。 DynamoDB の 1 項目の上限（約 400 KB）を超える観測値（1 つのファイル分）は、複数の項目に分けて積む。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-item-size-001 | 連携キューの 1 項目の大きさ | DynamoDB の 1 項目の上限（約 400 KB）を超える観測値（3,500 件。約 1 MB）も、複数の項目に分けて、積める |
| I-federation-item-size-002 | 連携キューの 1 項目の大きさ | 上限以下の件数（1,000 件）は、分割せず、1 項目で、これまでと同じ参照・内容で積む |
| I-federation-item-size-003 | 連携キューの 1 項目の大きさ | 取り込み: 環境センサーのファイル（その時点のスナップショット 1 つ。4 項目）は、1 つの項目として積み、農業情報基盤へ、すべての観測値を送る（分割は、1 つのファイルの観測値が上限を超えるときだけ。設備ごとに 1 ファイルのため、取り込みでは起きない） |

## `tests/integration/federation-ngsi-ld-wiring.test.ts`

### 概要

農業情報基盤の NGSI-LD のアダプタの組み立て（FEDERATION_MODE=ngsi-ld。ADR-0024）の結合テスト。 接続先が未設定のあいだは、連携を保留にする（モックのように、受け取ったことにしない）。設定すると、設備ごとのエンティティを送る。 送信は、偽の transport で確かめる（実際の接続先に依存しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-ngsi-ld-wiring-001 | FEDERATION_MODE=ngsi-ld の組み立て | 接続先が未設定のあいだは、送信せず、保留にする（モックのように、受け取ったことにしない） |
| I-federation-ngsi-ld-wiring-002 | FEDERATION_MODE=ngsi-ld の組み立て | 接続先と設定（有効）を保存すると、設備ごとのエンティティを、設定のテナント・context で送る |
| I-federation-ngsi-ld-wiring-003 | FEDERATION_MODE=ngsi-ld の組み立て | 手動入力の入力者・備考・ユーザーの情報は、送らない |
| I-federation-ngsi-ld-wiring-004 | FEDERATION_MODE=ngsi-ld の組み立て | FEDERATION_MODE を指定しなければ、モック（受け取りを記録する） |

## `tests/integration/federation-per-item.test.ts`

### 概要

連携の送信の、項目ごとの結果（ADR-0016 の D-06・ADR-0024）の結合テスト。 一部の項目だけが受け付けられなかったとき、その項目だけを失敗（または保留）にし、ほかの項目は送信済みにする。 連携のログは結果ごとに残し、失敗した項目は、再試行の間隔を保ち、期限で破棄する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-per-item-001 | 項目ごとの結果 | 一部の項目だけが受け付けられなかったとき、その項目だけを失敗にし、ほかは送信済みにする |
| I-federation-per-item-002 | 項目ごとの結果 | 連携のログに、結果ごとの項目数を残す（全件成功のときは、成功の 1 件だけ） |
| I-federation-per-item-003 | 項目ごとの結果 | 保留の項目は、保留のまま、試行の回数を増やす |
| I-federation-per-item-004 | 項目ごとの結果 | 送信に成功した実行で、今回失敗した項目の次の試行を、今に戻さない（間隔を保つ） |
| I-federation-per-item-005 | 項目ごとの結果 | 不正な項目が続いても、あとから積んだ正常な項目は送られ、不正な項目だけが期限で破棄される |

## `tests/integration/federation-port-contract.test.ts`

### 概要

FederationPort の契約テスト（ADR-0004・ADR-0024）。 既存のモックと、NGSI-LD のアダプタ（手元の模擬の基盤〔HTTP サーバー〕に送る）に、同じ契約を適用する。 契約: 送信できる → 成功。停止している → FederationUnavailableError（保留）。受け付けない → FederationRejectedError（失敗）。 テストは、模擬の基盤を使い、実際の接続先に依存しない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-port-contract-001 | FederationPort の契約: %s | 基盤が動いていれば、送信でき、基盤が受け取る |
| I-federation-port-contract-002 | FederationPort の契約: %s | 基盤が停止していれば、FederationUnavailableError（保留） |
| I-federation-port-contract-003 | FederationPort の契約: %s | 基盤が受け付けなければ、FederationRejectedError（失敗） |
| I-federation-port-contract-004 | FederationPort の契約: %s | 停止から復旧したら、再び送信できる |
| I-federation-port-contract-005 | FederationPort の契約: %s | 応答しない基盤への送信は、中止の信号で中止でき、OperationTimeoutError で失敗する（接続が残らない） |
| I-federation-port-contract-006 | FederationPort の契約: %s | すでに中止された信号では、基盤に送らず、OperationTimeoutError で失敗する |

## `tests/integration/federation-recovery.test.ts`

### 概要

農業情報基盤の復旧後の連携（ADR-0016 の D-06）の結合テスト。 送信に成功したら、溜まった保留・失敗の項目の次の試行を、すぐ（今）に戻す（1 回の成功につき、最大でバッチの件数）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-recovery-001 | 送信に成功したら、溜まった項目を、すぐ送る | 停止の間に保留になった項目は、復旧後の最初の成功の直後の実行で、再試行の間隔を待たずに送る |
| I-federation-recovery-002 | 送信に成功したら、溜まった項目を、すぐ送る | 戻す件数は、1 回の成功につき、バッチの件数まで（古い順）。残りは、次の成功で戻す |
| I-federation-recovery-003 | 送信に成功したら、溜まった項目を、すぐ送る | 送信に失敗した実行では、溜まった項目を戻さない（停止の間は、間隔を広げて再試行する） |
| I-federation-recovery-004 | 送信に成功したら、溜まった項目を、すぐ送る | 戻した項目の試行の回数は、変えない（再試行の間隔の計算を保つ） |

## `tests/integration/federation-scope.test.ts`

### 概要

農業情報基盤へ連携するデータの範囲（ADR-0004 の D-35。ADR-0024）の結合テスト。 連携するのは、ロボット・環境センサーのデータ（手動入力を含む）、観点の分析結果（評価）、設備の名前・ID だけ。 **システムに登録するユーザー・設定のデータは、連携しない**。ユーザーの登録・ステータスコードの登録・判断基準の変更・ 連携先の設定の変更をしても、連携キューにも、基盤への送信にも、それらの内容が含まれないことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-scope-001 | 農業情報基盤へ連携するデータの範囲 | ユーザー・ステータスコード・判断基準・連携先の設定を変更しても、その内容は、連携キューにも、基盤への送信にも、含まれない |

## `tests/integration/federation-settings-api.test.ts`

### 概要

連携先の設定の API（SC-11。UC-15。ADR-0024）の結合テスト。 GET・PUT /federation/settings、POST /federation/test。接続先の URL は、取得・更新の応答に含める（変更履歴・ログには出さない）。 送信・確認は、偽の transport で確かめる（実際の接続先に依存しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-federation-settings-api-001 | GET /federation/settings | 方式（既定は mock）・既定の設定（テナント smart_farm_monitoring・無効）・接続先の状態（未設定）を返す |
| I-federation-settings-api-002 | GET /federation/settings | 接続先の URL は、連携先の設定を見られる利用者（ingestion:read）にだけ返す。一般の利用者は、403 |
| I-federation-settings-api-003 | PUT /federation/settings | 設定と接続先を保存する。応答・取得に、接続先の URL を含める |
| I-federation-settings-api-004 | PUT /federation/settings | 接続先が未設定のまま有効にすると、400（項目のエラー） |
| I-federation-settings-api-005 | PUT /federation/settings | 不正な入力（〈…〉）は、400 |
| I-federation-settings-api-006 | PUT /federation/settings | 変更履歴に、設定の変更と、接続先を更新したこと（値は、含めない）を残す |
| I-federation-settings-api-007 | PUT /federation/settings | 連携を有効にすると、既存の設備を、基盤へ送る（無効 → 有効のとき。ADR-0024。D-35） |
| I-federation-settings-api-008 | 開発用のリセット（POST /dev/reset） | 連携先の設定（接続先・テナント・有効）も、初期の状態（未設定）に戻す |
| I-federation-settings-api-009 | POST /federation/test | モックの環境では、確認せずに、その旨を返す |
| I-federation-settings-api-010 | POST /federation/test | 接続先が未設定なら、その旨を返す |
| I-federation-settings-api-011 | POST /federation/test | 設定済みなら、読み取りの要求（GET）だけを送り、成功を返す。接続先を、応答に含めない |
| I-federation-settings-api-012 | POST /federation/test | 基盤が成功を返さなければ、失敗（状態コードだけ）を返す |
| I-federation-settings-api-013 | POST /federation/test | 確認の通信のタイムアウトは、画面の上限（20 秒）より短い |

## `tests/integration/hosted-file-server.test.ts`

### 概要

自前のファイルサーバー（ADR-0027）の結合テスト。ロボットが `PUT`（書き込み用のトークン）で置いたファイルを、 取り込み（JB-01）の HTTP アダプタが、設備ごとの接続（Bearer。読み取り用のトークン）で `HEAD`・`GET` して、観測値を保存することを確かめる。 HTTP サーバーは、手元（127.0.0.1）で、Lambda の入り口を呼ぶだけ。保管先・秘密情報は、メモリ。実際の AWS には、接続しない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-hosted-file-server-001 | 自前のファイルサーバーに、ロボットが置き、取り込みが読む | ロボットが PUT したファイルを、取り込み（Bearer の GET・HEAD）が読み、観測値を保存する。接続テストも成功する |
| I-hosted-file-server-002 | 自前のファイルサーバーに、ロボットが置き、取り込みが読む | 同じ内容のままなら、もう一度取り込んでも観測値は増えない。ロボットが内容を更新して PUT すると、新しい値を取り込む |
| I-hosted-file-server-003 | 自前のファイルサーバーに、ロボットが置き、取り込みが読む | ファイルがまだ置かれていない設備は、取り込みの対象にならない（失敗にしない）。置かれた設備のファイルは、取り込む |
| I-hosted-file-server-004 | 自前のファイルサーバーに、ロボットが置き、取り込みが読む | 読み取り用のトークンが違うと、接続テストは「認証に失敗しました」。書き込み用のトークンを、読み取りに登録しても通らない |
| I-hosted-file-server-005 | 自前のファイルサーバーに、ロボットが置き、取り込みが読む | JSON でないファイルは、置けない（PUT が 400）。すでに置いたファイルは、そのまま取り込める |

## `tests/integration/http-file-source-contract.test.ts`

### 概要

FileSourcePort の契約テストを、HTTP のファイルサーバー（手元の HTTP サーバー。設備ごとのファイルパス）に適用する（ADR-0023）。 取り込み元がない（未知の識別子）場合は、利用できない旨の失敗（FileSourceUnavailableError）になること。HTTP では、ファイルの識別子は、ファイルパス（`/` + 名前）。 設備（ロボット）ごとに 1 ファイル。ファイルを置くたびに、その名前のファイルパスを持つロボットを登録し、その設備の接続（手元の HTTP サーバー）を持たせる（ADR-0026）。 応答しない接続先への呼び出し（接続テスト・一覧・読み取り）は、中止の信号で中止でき、OperationTimeoutError で失敗する（進行中の通信は破棄され、接続が残らない）。すでに中止された信号では、接続先に要求しない。アダプタに設定した取得サイズの上限（`maxFileBytes`）を超える内容は、一覧にその大きさで出て、読み取りは TOO_LARGE で失敗する（ちょうど上限の内容は読める）（共通の契約は `tests/support/file-source-contract.ts`）。

## `tests/integration/http-file-source.test.ts`

### 概要

ファイルサーバーの接続設定（HTTP）の結合テスト（ADR-0022・ADR-0023・ADR-0026。UC-15）。 設備ごとの接続の保存（検証・変更履歴）と、接続テスト・取り込み（手元の HTTP サーバー・秘密情報・認証方式・設備ごとのファイルパス）を、API を通して確かめる。 接続・認証情報は、設備ごと（共通の接続・`PUT /ingestion/{sourceId}/credentials`・`POST /ingestion/{sourceId}/test` は、ない）。 認証情報は、明らかにダミーとわかる値。内部のアドレスは、既定で拒否する（HTTP_FILE_SOURCE_ALLOW_PRIVATE で、テストだけ許可）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-http-file-source-001 | 接続設定の保存（設備ごと） | 既定の設備は、接続が未設定 |
| I-http-file-source-002 | 接続設定の保存（設備ごと） | 接続方式 MOCK（廃止。ADR-0025）は、設備の接続に保存できない（検証エラー）。保存済みの設定は、変わらない |
| I-http-file-source-003 | 接続設定の保存（設備ごと） | 以前に保存された取り込み元の接続（接続方式 MOCK）は、無視される。取り込み設定を取得できる（設備の接続は、未設定） |
| I-http-file-source-004 | 接続設定の保存（設備ごと） | HTTP の接続設定を保存でき、変更履歴に残る。値（パスワードなど）は、含まれない |
| I-http-file-source-005 | 接続設定の保存（設備ごと） | 設備ごとの取り込みの設定の保存は、設備ごとの接続を変えない。本文に旧項目（connection）を含めても、無視される（取り込み元の設定にも残らない）。取り込みの設定の応答に、設備ごとの自動取り込み（`autoIngestEnabled`）が出る |
| I-http-file-source-007 | 接続設定の保存（設備ごと） | 不正な接続設定（〈…〉）は、保存しない |
| I-http-file-source-008 | 接続設定の保存（設備ごと） | 内部のアドレス（〈…〉）は、接続先に指定できない（SSRF の対策） |
| I-http-file-source-009 | 接続設定の保存（設備ごと） | HTTP_FILE_SOURCE_ALLOW_PRIVATE を指定すると、内部のアドレスも指定できる（ローカル・テスト用） |
| I-http-file-source-010 | 接続テスト（HTTP。設備ごと） | 認証なし: 接続できれば、成功 |
| I-http-file-source-011 | 接続テスト（HTTP。設備ごと） | Basic 認証: 秘密情報のユーザー名・パスワードで、接続できる |
| I-http-file-source-012 | 接続テスト（HTTP。設備ごと） | Bearer トークン・API キーも、送れる |
| I-http-file-source-013 | 接続テスト（HTTP。設備ごと） | 認証情報が未設定なら、接続せずに、理由を示す（値・接続先を含めない） |
| I-http-file-source-014 | 接続テスト（HTTP。設備ごと） | HTTP 〈…〉 は、失敗の理由を示す（接続先・ファイルパス・認証情報を含めない） |
| I-http-file-source-015 | 接続テスト（HTTP。設備ごと） | 認証情報を更新すると、すぐ、新しい値で接続できる（キャッシュに残った古い値で、失敗し続けない） |
| I-http-file-source-016 | 接続テスト（HTTP。設備ごと） | 内部のアドレスは、既定では、接続テストでも拒否する（保存済みの設備の接続が、あとから内部のアドレスだった場合） |
| I-http-file-source-017 | 接続テスト（HTTP。設備ごと） | 接続が未設定の設備は、接続テストが失敗する（接続先が設定されていない旨を示す） |
| I-http-file-source-018 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | 設備のファイルを取得して、取り込める。接続テストも、同じファイルで成功する |
| I-http-file-source-019 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | Last-Modified を返さないサーバー（公開のサーバーなど）でも、取り込める（書き換え直後とみなして、回さない） |
| I-http-file-source-020 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | 内容が同じなら、取り込み直さない。ファイルが書き換わったら、変わった分だけ取り込む |
| I-http-file-source-021 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | 認証（Bearer）: 秘密情報のトークンを付けて取得する。トークンがなければ、取り込みは失敗として記録され、理由に値・接続先を含めない |
| I-http-file-source-022 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | 認証情報が間違っている（401）とき: 取り込みは失敗として記録され、何も取り込まない |
| I-http-file-source-023 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | サーバーにまだファイルがない設備は、取り込みの対象にならない（取り込む記録がなく、失敗にもしない） |
| I-http-file-source-024 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | 大きさの上限（10 MiB）を超えるファイルは、取得せずに、失敗として扱う |
| I-http-file-source-025 | 取り込み（HTTP。設備ごとのファイルパス。ADR-0023） | ファイルパスが設定されていない設備は、接続テストが、その旨で失敗する（接続しない） |
| I-http-file-source-026 | 取り込み（設備に接続が未設定。ADR-0025・ADR-0026） | 取得の対象の設備（ファイルパスを持つ設備）がなければ、取り込みは成功し、0 件（失敗にしない） |
| I-http-file-source-027 | 取り込み（設備に接続が未設定。ADR-0025・ADR-0026） | 取得の対象の設備があれば、取り込みは失敗として記録され、何も取り込まない（理由に、内部の情報を含めない） |

## `tests/integration/http-test-files.test.ts`

### 概要

取り込みのテスト用の、HTTP のファイルサーバーの補助（tests/support/http-file-server.ts・http-test-files.ts。ADR-0025）のテスト。 サーバーの動作（HEAD・GET・更新日時・404・停止・遅延・拒否）と、設備へのファイルのパスの設定（1 設備 = 1 ファイル）、取り込みの通し。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-http-test-files-001 | HTTP のテスト用ファイルサーバー（startHttpFileServer） | GET は内容、HEAD はヘッダーだけ（大きさ・更新日時）を返す。更新日時の指定がなければ、置いた時刻。リクエストを記録する |
| I-http-test-files-002 | HTTP のテスト用ファイルサーバー（startHttpFileServer） | ファイルがなければ 404。消したファイルも 404。更新日時を示さないファイルは、Last-Modified を返さない。reset で、すべて消える |
| I-http-test-files-003 | HTTP のテスト用ファイルサーバー（startHttpFileServer） | 停止（DOWN）は、接続を切る（復旧で、また使える）。拒否（REJECT）は 503。遅延（SLOW）は、指定のミリ秒、応答を遅らせる |
| I-http-test-files-004 | 取り込みの HTTP のテスト用ファイルサーバーの準備（useHttpFileServer・withHttpFiles） | 共通の接続は設定しない。ファイルのパスを設定した設備（placeFile・assignPath）の接続を、テスト用のサーバー（127.0.0.1。HTTP・認証なし）にする |
| I-http-test-files-005 | 取り込みの HTTP のテスト用ファイルサーバーの準備（useHttpFileServer・withHttpFiles） | placeFile・placeFixture は、取り込み元の種別の設備の sourceFilePath を、/<取り込み元>/<名前> にして、ファイルを置く。取り込みが成功する |
| I-http-test-files-006 | 取り込みの HTTP のテスト用ファイルサーバーの準備（useHttpFileServer・withHttpFiles） | 同じ設備に、同じパスを置き直せる（上書き）。更新日時を指定できる。asName で、フィクスチャの名前を変えられる |
| I-http-test-files-007 | 取り込みの HTTP のテスト用ファイルサーバーの準備（useHttpFileServer・withHttpFiles） | 同じ設備に、別の名前のファイルを置こうとすると、エラー（HTTP は 1 設備 = 1 ファイル）。別の設備（equipmentId）になら、置ける |
| I-http-test-files-008 | 取り込みの HTTP のテスト用ファイルサーバーの準備（useHttpFileServer・withHttpFiles） | assignPath は、ファイルを置かずに、sourceFilePath だけを設定する（ファイルがない状態）。取り込みは、ファイルなしで成功する（0 件） |
| I-http-test-files-009 | 取り込みの HTTP のテスト用ファイルサーバーの準備（useHttpFileServer・withHttpFiles） | その種別の設備がなければ、エラー。内部のアドレスを許可していないコンテキストでは、準備できない |

## `tests/integration/ingestion-by-facility.test.ts`

### 概要

取り込みログのハウス別の内訳（ADR-0013。一般ユーザーに、閲覧できるハウスの分だけを見せるため）の結合テスト。 取り込みの結果を、ハウスごとに記録する。ハウスに結びつけられない結果（接続の失敗・設備に結びつかないファイルの失敗）は、記録しない （全設備を閲覧できる利用者だけが、全体のログで見る）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-ingestion-by-facility-001 | 取り込みログのハウス別の内訳 | 2 つのハウスの設備のファイル（設備ごとに 1 ファイル）があれば、ハウスごとに、取り込んだ件数を記録する |
| I-ingestion-by-facility-002 | 取り込みログのハウス別の内訳 | 形式違いのファイルは、そのファイルのパスをもつ設備のハウスの失敗として記録し、他のハウスの成功は、そのまま記録する |
| I-ingestion-by-facility-003 | 取り込みログのハウス別の内訳 | 同じハウスに、成功したファイルと失敗したファイルがあれば、結果は失敗、件数は成功した分 |
| I-ingestion-by-facility-004 | 取り込みログのハウス別の内訳 | 設備に結びつかないファイルの失敗は、ハウスの内訳に含めない（全設備を閲覧できる利用者だけが、全体のログで見る） |
| I-ingestion-by-facility-005 | 取り込みログのハウス別の内訳 | ファイルサーバーに接続できない失敗は、ハウスの内訳に含めない |
| I-ingestion-by-facility-006 | 取り込みログのハウス別の内訳 | 新しいファイルがない取り込み（0 件）は、ログに残さない（ハウスの内訳もない） |
| I-ingestion-by-facility-007 | 取り込みログのハウス別の内訳 | ハウス別の一覧には、ログの内訳が、そのハウスの分だけ載る |

## `tests/integration/ingestion-credentials.test.ts`

### 概要

ファイルサーバーの認証情報の登録（D-47。UC-15。FR-1.4）の結合テスト。認証情報は、設備ごと（ADR-0026。 `PUT /ingestion/equipment/{equipmentId}/credentials`）。取り込み元ごとの登録（`PUT /ingestion/{sourceId}/credentials`）は、ない。 書き込み専用（保存後は、値を再表示しない）。「設定済み／未設定」と更新日時だけを示す。 値（パスワード・トークン・API キー）は、画面・API の応答・ログ・エラー・変更履歴のどこにも残さない。 認証情報は、明らかにダミーとわかる値。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-ingestion-credentials-001 | 状態（設定済み／未設定） | 接続が未設定・認証なしは、認証情報が不要（NOT_REQUIRED） |
| I-ingestion-credentials-002 | 状態（設定済み／未設定） | 認証方式があり、まだ登録していなければ、未設定（NOT_CONFIGURED） |
| I-ingestion-credentials-003 | 状態（設定済み／未設定） | 登録すると、設定済み（CONFIGURED）と更新日時を示す。上書きで、更新日時が変わる |
| I-ingestion-credentials-004 | 登録（書き込み専用） | Basic: ユーザー名・パスワードを、秘密情報の保管先に、JSON で保存する。応答は、状態だけ（値を含めない） |
| I-ingestion-credentials-005 | 登録（書き込み専用） | Bearer・API キー: 文字列を保存する |
| I-ingestion-credentials-006 | 登録（書き込み専用） | 設備ごとに、別の保存名（もう一方の設備は、変わらない） |
| I-ingestion-credentials-007 | 登録（書き込み専用） | 登録した認証情報で、設備の接続テストが成功する（保存から、接続まで） |
| I-ingestion-credentials-008 | 入力の検証 | 不正な入力（〈…〉）は、保存せず、400。応答に値を含めない |
| I-ingestion-credentials-009 | 入力の検証 | 認証が不要な設定（接続が未設定・認証なし）には、登録できない |
| I-ingestion-credentials-010 | 入力の検証 | 存在しない設備は、404 |
| I-ingestion-credentials-011 | 権限 | 取り込みの設定の権限（ingestion:configure）がなければ、403。保存しない |
| I-ingestion-credentials-012 | 値を残さない（画面・API の応答・ログ・エラー・変更履歴） | 変更履歴には、「認証情報を更新した」という事実だけを残す（値・認証方式以外の内容は、残さない） |
| I-ingestion-credentials-013 | 値を残さない（画面・API の応答・ログ・エラー・変更履歴） | ログ（アクセスログ・アプリのログ）に、リクエストの本文の値を出さない |
| I-ingestion-credentials-014 | 値を残さない（画面・API の応答・ログ・エラー・変更履歴） | 秘密情報の保管先が失敗しても、エラー・ログに値を出さない |
| I-ingestion-credentials-015 | 値を残さない（画面・API の応答・ログ・エラー・変更履歴） | 設定の取得（GET /ingestion/settings）の応答に、値を含めない |
| I-ingestion-credentials-016 | 値を残さない（画面・API の応答・ログ・エラー・変更履歴） | 状態を読み出せないとき（保管先の障害）は、UNAVAILABLE を示す（設定の画面は、読める） |
| I-ingestion-credentials-017 | エラーの形式 | 検証のエラーは、項目名を返す（画面が、項目に表示する） |

## `tests/integration/ingestion-per-equipment.test.ts`

### 概要

設備ごとの取得間隔での取り込み（ADR-0016 の D-11）の結合テスト。 取り込みのジョブ（JB-01。1 分ごとに起動）が、設備ごとに、「最終の開始から、その設備の取得間隔が過ぎたか」を判定し、 間隔が来た設備のファイルだけを取り込む（HTTP は、設備ごとのファイル）。未設定の間隔は、種別ごとの既定（ロボット 1 分・センサー 5 分）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-ingestion-per-equipment-001 | 接続方式 HTTP（設備ごとのファイル） | 初回は、取り込みの記録がない設備を、すべて取り込む。以後は、設備ごとの間隔が来た設備のファイルだけを取り込む |
| I-ingestion-per-equipment-002 | 接続方式 HTTP（設備ごとのファイル） | 間隔が来ていない設備のファイルは、一覧の問い合わせにも含めない。どの設備も来ていない取り込み元は、問い合わせない |
| I-ingestion-per-equipment-003 | 接続方式 HTTP（設備ごとのファイル） | 起動のずれを許す: 間隔の 5 秒前までに起動されても、間隔が来たものとして扱う。それより早ければ、扱わない |
| I-ingestion-per-equipment-004 | 接続方式 HTTP（設備ごとのファイル） | 取得間隔を変えると、次の判定から、反映される（設備ごとの設定 intervalMinutes） |
| I-ingestion-per-equipment-005 | 接続方式 HTTP（設備ごとのファイル） | ファイルパスのない設備・削除済みの設備は、取り込まない（取り込みの記録も、更新しない） |
| I-ingestion-per-equipment-006 | 接続方式 HTTP（設備ごとのファイル） | 接続できなかった場合も、開始の日時を更新する（間隔が来るまで、再試行しない） |
| I-ingestion-per-equipment-007 | 接続方式 HTTP（設備ごとのファイル） | 即時取得（runSource）は、間隔に関係なく、その取り込み元のすべての設備を取り込み、開始の日時を更新する。そのあとの、定期の実行は、間隔が来るまで、動かない |
| I-ingestion-per-equipment-008 | 接続方式 HTTP（設備ごとのファイル） | 自動取り込みを無効にした設備は、動かさず、その設備の記録も、更新しない |
| I-ingestion-per-equipment-009 | 取り込みログは、設備ごと。空振りは残さず、設備ごとの最終の実行を持つ（ADR-0016 の D-48） | 新しいデータがあった設備ごとに、ログを 1 件ずつ残す（設備・取り込み元・件数・結果・ハウス） |
| I-ingestion-per-equipment-010 | 取り込みログは、設備ごと。空振りは残さず、設備ごとの最終の実行を持つ（ADR-0016 の D-48） | 空振り（新しいデータがない成功）は、ログに残さない。設備ごとの最終の実行（開始・終了・結果）は、更新し、最後にデータが取れた日時は、そのまま |
| I-ingestion-per-equipment-011 | 取り込みログは、設備ごと。空振りは残さず、設備ごとの最終の実行を持つ（ADR-0016 の D-48） | 接続できない失敗は、設備に結びつかないため、取り込み元ごとに 1 件（設備の指定なし）。設備ごとの最終の実行は、失敗にする |
| I-ingestion-per-equipment-012 | 取り込みログは、設備ごと。空振りは残さず、設備ごとの最終の実行を持つ（ADR-0016 の D-48） | 設備のファイルが形式違いなら、その設備のログ（失敗）を残す。ほかの設備は、成功のログ |
| I-ingestion-per-equipment-013 | 取り込みログは、設備ごと。空振りは残さず、設備ごとの最終の実行を持つ（ADR-0016 の D-48） | 設備のファイルが、読み取れなかった記録（計測日時がない）のときは、棄却として、そのファイルの設備のログ（失敗）に数える。取り込み元単位のログは、残さない |
| I-ingestion-per-equipment-014 | 取り込みログは、設備ごと。空振りは残さず、設備ごとの最終の実行を持つ（ADR-0016 の D-48） | 取り込めなかった不正な値は、その設備のログに数える。同じ不正な値が続いても（新しく保存した観測値がない）、ログを増やさない |
| I-ingestion-per-equipment-015 | 設備を指定した即時取得（runSource の equipmentId） | 指定した設備のファイルだけを取り込む: 一覧の問い合わせはその設備のファイルだけ。ほかの設備は、取り込まず、取り込みの記録・ログも作らない |
| I-ingestion-per-equipment-016 | 設備を指定した即時取得（runSource の equipmentId） | 指定した設備の取得間隔が来ていなくても、取り込む。その設備の開始の日時を更新するため、定期の実行は、間隔が来るまで、その設備を動かさない |
| I-ingestion-per-equipment-017 | 設備を指定した即時取得（runSource の equipmentId） | 指定がなければ、これまでどおり、取り込み元の、すべての設備のファイルを取り込む（ファイルのパスの指定なし） |
| I-ingestion-per-equipment-018 | 設備を指定した即時取得（runSource の equipmentId） | 設備が見つからない（存在しない・削除済み）ときは、NOT_FOUND。取り込まない |
| I-ingestion-per-equipment-019 | 設備を指定した即時取得（runSource の equipmentId） | その取り込み元の種別の設備でない（センサー・ハウス）ときは、検証エラー（項目 equipmentId）。取り込まない |
| I-ingestion-per-equipment-020 | 設備を指定した即時取得（runSource の equipmentId） | ファイルのパスがない設備は、検証エラー（項目 equipmentId。「ファイルのパスが設定されていません。」）。取り込まない |
| I-ingestion-per-equipment-021 | 設備を指定した即時取得（runSource の equipmentId） | 二重実行: 設備を指定しても、同じ取り込み元の実行は、同時に 1 つだけ（もう一方は CONFLICT）。実行が終われば、また実行できる |
| I-ingestion-per-equipment-022 | 設備を指定した即時取得（runSource の equipmentId） > 取り込めなかった記録の理由の種類を、取り込みログのエラー内容に、種類ごとの件数で残す（値は含めない） | 計測日時が読めない記録は、「計測日時が読めない」: 計測日時のないファイルを取り込む。ログの errorMessage が「取り込めなかった記録: 計測日時が読めない 1件」。 |
| I-ingestion-per-equipment-023 | 設備を指定した即時取得（runSource の equipmentId） > 取り込めなかった記録の理由の種類を、取り込みログのエラー内容に、種類ごとの件数で残す（値は含めない） | 不正な値は「値が不正」。値そのものは含めない: 収穫数に小数（1.5）を持つファイルを取り込む。errorMessage が「取り込めなかった記録: 値が不正 1件」で、1.5 を含まない。 |
| I-ingestion-per-equipment-024 | 設備を指定した即時取得（runSource の equipmentId） > 取り込めなかった記録の理由の種類を、取り込みログのエラー内容に、種類ごとの件数で残す（値は含めない） | 値がない（null）項目は「値がない」: 収穫数が null のファイルを取り込む。errorMessage が「取り込めなかった記録: 値がない 1件」。 |
| I-ingestion-per-equipment-025 | 設備を指定した即時取得（runSource の equipmentId） > 取り込めなかった記録の理由の種類を、取り込みログのエラー内容に、種類ごとの件数で残す（値は含めない） | 項目の定義にない項目は「定義にない項目」。項目名も含めない: 定義にない項目を含むファイルを取り込む。errorMessage が「取り込めなかった記録: 定義にない項目 1件」。結果は PARTIAL。 |

## `tests/integration/ingestion-reliability.test.ts`

### 概要

取り込みの信頼性の結合テスト。 失敗の通知、データ供給の停止の検知、構造の変更・日時の解釈、外部通信のタイムアウト、想定外の例外、ファイルの大きさの上限、取り込みの順序（失敗した段階ごとの、次回の挙動）、ジョブの時間の予算（期限。持ち越し・取り込み元の処理順）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-ingestion-reliability-001 | 取り込み失敗の通知（FR-7.4） | 形式が仕様と異なるファイルだけの取り込み（失敗）でも、取り込み失敗を通知する |
| I-ingestion-reliability-002 | 取り込み失敗の通知（FR-7.4） | 既定（設定なし）でも、ファイル単位の失敗（形式違い）を、取り込み失敗として通知する（ADR-0019 の D-37） |
| I-ingestion-reliability-003 | 取り込み失敗の通知（FR-7.4） | 設定（INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED=false）で、ファイル単位の失敗の通知を、オフにできる |
| I-ingestion-reliability-004 | 取り込み失敗の通知（FR-7.4） | ファイルを読めなかった場合も、取り込み失敗を通知する（内部情報を含めない） |
| I-ingestion-reliability-005 | 取り込み失敗の通知（FR-7.4） | 一部のファイルだけ失敗した（PARTIAL の）場合も通知する。すべて成功なら通知しない |
| I-ingestion-reliability-006 | データ供給の停止の検知（無音の停止） | 新しいデータの取り込みが、取得間隔×基準の倍数を超えて止まったら、データ取得の停止を通知する |
| I-ingestion-reliability-007 | データ供給の停止の検知（無音の停止） | 基準の期間内は通知しない。同じ停止が続く間は、時間がたっても、繰り返し通知しない（D-38） |
| I-ingestion-reliability-008 | データ供給の停止の検知（無音の停止） | 新しいデータが届いて回復したあと、再び止まったら、新しい出来事として通知する |
| I-ingestion-reliability-009 | データ供給の停止の検知（無音の停止） | 一度もデータを取り込んでいない取り込み元（未取得）は、通知しない |
| I-ingestion-reliability-010 | データ供給の停止の検知（無音の停止） | 環境変数で、停止の通知を無効にできる |
| I-ingestion-reliability-011 | データ供給の停止の検知（無音の停止） | 自動取り込みを無効にした設備は、停止していても通知しない |
| I-ingestion-reliability-012 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 設備ごとの基準（その設備の取得間隔 × 3、最低 3 分）で判定する。既定のロボット 1 分は、3 分を超えたら通知する（取り込み元の最長の間隔に引きずられない） |
| I-ingestion-reliability-013 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 自動取り込みの対象でない設備（HTTP で、設備ごとのファイルパスがない）は、自動取り込みが有効でも、停止を通知しない（手動のみの運用）。ファイルパスがあれば、通知する |
| I-ingestion-reliability-014 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 最低 3 分: 3 分までは通知しない（境界） |
| I-ingestion-reliability-015 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 設備の取得間隔を長くすると、その設備の基準が延びる（ロボットを 30 分にすると、89 分は通知せず、91 分は通知する） |
| I-ingestion-reliability-016 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 同じ種別の別の設備が新しくても、止まった設備は通知する（取り込み元の最終ではなく、設備ごと） |
| I-ingestion-reliability-017 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 止まった設備が複数でも、取り込み元ごとに 1 件にまとめる（設備の名前を、すべて含める） |
| I-ingestion-reliability-018 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 止まった設備が 4 つ以上なら、先頭の 3 つの名前と「ほか N 件」にする |
| I-ingestion-reliability-019 | データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12） | 種別が違う設備は、それぞれの取り込み元で判定する（センサー 5 分は、15 分まで通知しない） |
| I-ingestion-reliability-020 | 構造の変更の検出 | 項目名がすべて変わり、1つも読み取れないファイルは、形式違いとして失敗にする（0件の成功にしない） |
| I-ingestion-reliability-021 | 構造の変更の検出 | 項目名が変わった JSON も、形式違いとして失敗にする |
| I-ingestion-reliability-022 | 計測日時の解釈 | タイムゾーンのない日時は、実行環境のタイムゾーン（TZ）に関係なく、日本時間として解釈する |
| I-ingestion-reliability-023 | 外部通信のタイムアウト | ファイル一覧の取得が応答しない場合も、タイムアウトして失敗として記録・通知する（再試行のあと） |
| I-ingestion-reliability-024 | 外部通信のタイムアウト | ファイルの読み取りが応答しない場合は、そのファイルを失敗として扱い、次のファイルを処理する |
| I-ingestion-reliability-025 | 想定外の例外 | ファイルの保存で想定外の例外が起きたら、原因のログと、失敗の取り込みログ・通知を残してから、呼び出し元へ伝える |
| I-ingestion-reliability-026 | ファイルの大きさの上限 | 上限を超えるファイルは、読まずに失敗として扱い、通知する。上限以下のファイルは取り込む |
| I-ingestion-reliability-027 | 複数の取り込み元の失敗 | 複数の取り込み元で想定外のエラーが起きたら、すべてをまとめて（AggregateError）呼び出し元へ伝える |
| I-ingestion-reliability-028 | 複数の取り込み元の失敗 | 設備と取り込み状態の両方の読み出しが失敗しても、未処理の拒否にならず、取り込み元ごとの失敗として伝わる |
| I-ingestion-reliability-029 | 外部通信のタイムアウト | 手動の取り込み実行（API の経路）は、応答しない接続先を、API の経路の上限で打ち切り、再試行せずに失敗を返す |
| I-ingestion-reliability-030 | 外部通信のタイムアウト | 手動の取り込み実行で、応答しない設備が複数あっても、一覧の取得は 1 回の上限で打ち切る |
| I-ingestion-reliability-031 | 取り込みの順序（連携キューへの投入 → 観測値の保存 → 取り込み済みの記録） | 連携キューへの投入が失敗したら、観測値も取り込み済みの記録も残さない。次回、再び取り込み、投入・取り込み済みの記録・評価まで進む |
| I-ingestion-reliability-032 | 取り込みの順序（連携キューへの投入 → 観測値の保存 → 取り込み済みの記録） | 観測値の保存が失敗したら、投入は済み、取り込み済みの記録は残さない（次回、再び投入する。重複は受け手が吸収する） |
| I-ingestion-reliability-033 | 取り込みの順序（連携キューへの投入 → 観測値の保存 → 取り込み済みの記録） | 取り込み済みの記録が失敗したら、投入・保存は済んでいる。次回、観測値は変更なしで、投入は積まれない |
| I-ingestion-reliability-034 | ジョブの時間の予算（期限） | 期限がなければ、これまでどおり、すべての取り込み元を処理する（先の取り込み元が時間を使っても、持ち越さない） |
| I-ingestion-reliability-035 | ジョブの時間の予算（期限） | 先の取り込み元が期限を使い切ったら、後の取り込み元には進まず、取り込みログに「持ち越し」を残す。設備の最終の実行は記録しない |
| I-ingestion-reliability-036 | ジョブの時間の予算（期限） | 持ち越した取り込み元は、次の実行（期限に余裕がある）で、最初に処理される |
| I-ingestion-reliability-037 | ジョブの時間の予算（期限） | 1 つの取り込み元の途中で期限に達したら、残りのファイルは処理せず、持ち越しとして記録する。処理したファイルの設備だけ、最終の実行を記録する |
| I-ingestion-reliability-038 | ジョブの時間の予算（期限） | 取り込み元は、最後に取り込みを始めた日時が古い順に処理する（一度も取り込んでいない取り込み元が最優先） |
| I-ingestion-reliability-039 | ジョブの時間の予算（期限） | 取り込み元の順序は、最後の開始が古い取り込み元が先（既定の順序のロボットより、センサーの開始が古ければ、センサーが先） |
| I-ingestion-reliability-040 | 外部通信のタイムアウト | 一覧の取得が時間切れになったら、その試行の通信の中止を、ポートに伝える（時間切れのあとも、通信が続かない） |
| I-ingestion-reliability-041 | 外部通信のタイムアウト | 一覧の取得の全体の上限（通信の時間 × 試行回数。再試行の待ちを含む）に達したら、再試行しない |
| I-ingestion-reliability-042 | 外部通信のタイムアウト | ジョブの期限が近いときは、1 回の通信の上限より短い、期限までの残りで、一覧の取得を打ち切り、再試行しない |

## `tests/integration/ingestion-source-file.test.ts`

### 概要

ブラウザから、設備ごとの取り込み用のファイルを置く機能（UC-15。SC-11。ADR-0027）の結合テスト。 `POST /ingestion/equipment/{id}/source-file/check`（検査だけ。保存しない）と、`PUT /ingestion/equipment/{id}/source-file`（検査して置く）。 本文は、ファイルそのもの（JSON のテキスト。上限は、API の本文の上限と同じ 1 MiB）。管理者（`ingestion:configure`）だけ。 置いたファイルは、ロボットの `PUT` と同じ場所（設備の `sourceFilePath`）に入り、取り込みが、そのまま読める。 保管先は、メモリ（実際の S3 には、接続しない）。ファイルの内容は、変更履歴・ログに残さない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-ingestion-source-file-001 | 検査（POST …/source-file/check） | 取り込みと同じ解釈で、読み取れた計測日時・項目数・仕様の版を返す。何も保存しない |
| I-ingestion-source-file-002 | 検査（POST …/source-file/check） | JSON でない・形式が仕様と違う・計測日時がない内容は、置けない（ok: false。理由を返す）。200 で返す |
| I-ingestion-source-file-003 | 検査（POST …/source-file/check） | 値が範囲外などの項目は、警告にする（置ける。取り込みでは「不正」になる点を、項目名で知らせる。値は、含めない） |
| I-ingestion-source-file-004 | 検査（POST …/source-file/check） | 環境センサーは、センサーの仕様で解釈する（ロボットのファイルは、置けない） |
| I-ingestion-source-file-005 | 置く（PUT …/source-file） | 設備の sourceFilePath に、ファイルの内容のまま置く。応答に、置いた日時・検査の結果を返す。変更履歴に、内容を含めずに残す |
| I-ingestion-source-file-006 | 置く（PUT …/source-file） | 同じパスに置き直すと、新しい内容に置き換わる |
| I-ingestion-source-file-007 | 置く（PUT …/source-file） | 置けない内容（JSON でない・形式が違う・計測日時がない）は 400。置かず、すでにあるファイルを残す |
| I-ingestion-source-file-008 | 置く（PUT …/source-file） | 警告だけの内容（項目が範囲外）は、置ける |
| I-ingestion-source-file-009 | 置く（PUT …/source-file） | API の本文の上限（1 MiB）を超えるファイルは、413（置かない） |
| I-ingestion-source-file-010 | 置く（PUT …/source-file） | 保管先の障害は 503（内容・パスを含めない）。保管先が設定されていないときも、503（機能が設定されていない旨）。検査は、保管先に依存しない |
| I-ingestion-source-file-011 | サービスの境界（API の本文の上限の内側） | API の本文の上限を超える内容は、サービスも拒否する（検査・置くとも、400 の項目 content）。置かない |
| I-ingestion-source-file-012 | サービスの境界（API の本文の上限の内側） | 保管先が Error でない値を投げても、503（ログには、種類が分からない旨だけを出す。値は出さない） |
| I-ingestion-source-file-013 | サービスの境界（API の本文の上限の内側） | 取り込み元の設定にない取り込み元は、検査できない（取り込みの設定の誤り） |
| I-ingestion-source-file-014 | 対象の設備・権限 | ファイルのパスがない設備・ハウス・存在しない設備・削除した設備は、置けない（400・400・404・404） |
| I-ingestion-source-file-015 | 対象の設備・権限 | 設定の権限（ingestion:configure）がない利用者（一般）は、検査も置くことも、できない（403）。ログインしていなければ 401 |
| I-ingestion-source-file-016 | 置いたファイルを、取り込みが読む（自前のファイルサーバーと同じ場所） | 画面から置く（PUT）→ ファイルサーバー（GET・HEAD。Bearer）→ 取り込みが、観測値を保存する |

## `tests/integration/ingestion-update-in-place.test.ts`

### 概要

更新されるファイルの取り込み（ADR-0016 の D-08）の結合テスト。 提供元は、1 つのファイルを随時更新する（更新のたびに全体が書き換わり、中身は最新の値だけ）。履歴は、こちらが、取得を繰り返して積み上げる。 変わった分（新しい計測日時の観測値・同じ計測日時で値が違う観測値）だけを保存・連携に積み、同じ値は触らない（受信日時もそのまま）。 消えた行は、反映しない。更新日時が 1 秒以内のファイルは、書き換えの最中かもしれないため、次の周期に回す（安全策つき）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-ingestion-update-in-place-001 | 変わった分だけ取り込む（D-08） | 初回は、すべて新しい観測値として保存し、連携に積む |
| I-ingestion-update-in-place-002 | 変わった分だけ取り込む（D-08） | 新しい計測日時のスナップショットに変わったら、その分を、保存・連携に積む。古い観測値の受信日時は、変えない |
| I-ingestion-update-in-place-003 | 変わった分だけ取り込む（D-08） | 同じ計測日時で値が違えば、上書きする（受信日時も更新）。保存・連携に積むのは、その分だけ |
| I-ingestion-update-in-place-004 | 変わった分だけ取り込む（D-08） | 計測以外の部分だけが変わった（ファイルの内容は変わった）ときは、何も保存せず、連携にも積まず、受信日時も更新しない（停止を検知できる） |
| I-ingestion-update-in-place-005 | 変わった分だけ取り込む（D-08） | ファイルの内容が同じなら、何もしない（読み取りのあと、重複として扱う） |
| I-ingestion-update-in-place-006 | 変わった分だけ取り込む（D-08） | 古い計測日時の値は、ファイルから消えても、反映しない（観測値を消さない）。最新の値だけのファイルに、書き換わっても、履歴が積み上がる |
| I-ingestion-update-in-place-007 | 変わった分だけ取り込む（D-08） | 評価は、変わった設備だけを更新する（変わらなければ、評価し直さない） |
| I-ingestion-update-in-place-008 | 変わった分だけ取り込む（D-08） | 不正な値も、同じ規則で扱う（値が変わらなければ触らない。変わったら、上書きする） |
| I-ingestion-update-in-place-009 | 書き換えの最中のファイルを読まない（更新日時が 1 秒以内は、次の周期に回す） | 更新日時が 1 秒以内のファイルは、読まずに、次の周期に回す。更新から 1 秒より後になったら、読む |
| I-ingestion-update-in-place-010 | 書き換えの最中のファイルを読まない（更新日時が 1 秒以内は、次の周期に回す） | 更新日時がちょうど 1 秒前でも、回す（1 秒以内）。1 秒を超えたら、読む |
| I-ingestion-update-in-place-011 | 書き換えの最中のファイルを読まない（更新日時が 1 秒以内は、次の周期に回す） | 安全策: 更新日時が、こちらの現在時刻より未来のときは、回さずに読む（時計のずれで、永遠に取り込まれないのを避ける） |
| I-ingestion-update-in-place-012 | 書き換えの最中のファイルを読まない（更新日時が 1 秒以内は、次の周期に回す） | 安全策: 同じファイルが、2 周期続けて回されたら、3 周期目は、回さずに読む |
| I-ingestion-update-in-place-013 | 書き換えの最中のファイルを読まない（更新日時が 1 秒以内は、次の周期に回す） | 回したあと、読めたら、数えをやり直す（次に回されるときは、また 2 周期まで） |

## `tests/integration/ingestion.test.ts`

### 対象のコード

- `src/backend/application/ingestion/ingestion-service.ts`（取り込みのユースケース。取得・取り込み済みの判定・解釈・検証・保存・ログ・評価の更新・再試行・失敗通知・二重実行の防止・スケジューラ用の実行）
- `src/backend/domain/ingestion/outcome-tally.ts`（ファイルごとの結果の集計・判定）、`src/backend/application/ingestion/due-scope.ts`（設備ごとの取得間隔の判定）・`equipment-failures.ts`（設備ごとの一覧取得の失敗）。`ingestion-service.ts` から呼ぶ、副作用のない関数
- `src/backend/application/ingestion/observation-mapper.ts`（パース結果から観測値への変換）・`ingestion-failure-notifier.ts`（失敗の通知と、回復した項目の消去）・`ingestion-stop-detector.ts`（データ取得の停止の検知）。`ingestion-service.ts` から呼ぶ
- `src/backend/application/ingestion/file-listing.ts`（ファイル一覧の取得と再試行）・`ingestion-log-writer.ts`（取り込みログ・設備ごとの最終の実行の記録）・`equipment-index.ts`（設備の対応表）・`file-inspection.ts`（取り込み用ファイルの検査）・`source-order.ts`（取り込み元の実行順）・`equipment-scope.ts`（設備指定の対象の検査）・`connection-test.ts`（接続テスト）。`ingestion-service.ts` から呼ぶ
- `src/backend/application/ingestion/ingestion-settings.ts`（取り込み元の設定。保存がなければ既定の取り込み元を返す。表示名）
- `src/backend/infrastructure/format-profiles/declarative-profile.ts` とプロファイル定義 `robot-json.profile.json`・`environment-sensor-json.profile.json`（ファイルの解釈。版の表記は `robot-json@1.0.0(CONFIRMED)` など）
- `src/backend/domain/observation-quality.ts`（値の品質の分類。VALID・LATE・MISSING・INVALID。遅延は 60 分）
- `src/backend/infrastructure/local/local-repositories.ts`（メモリ上のデータ。取り込み済みファイルの判定、観測値の一意キー）
- 補助: `tests/support/test-context.ts`、`tests/support/builders.ts`、`tests/fixtures/file-server/`

### 概要

- 取り込み（UC-08 ロボット、UC-09 環境センサー、UC-24 失敗の通知・再試行、取り込みの制御・設定）の結合テスト。ファイル名のコメントには UC-08, UC-09, UC-15, UC-24、JB-01 とある。
- 共通の準備（`setup`）: `createTestContext` で、メモリ上のデータ（PERSISTENCE=memory）、HTTP のテスト用ファイルサーバー（`withHttpFiles`。設備ごとの接続を、そのサーバーにする）、連番の識別子、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z。日本時間 12:00）、ログ出力なしのコンテナを作る。再試行の基準の待ち時間は 1000ms（INGESTION_RETRY_BASE_DELAY_MS）。テスト用ユーザー（test-user）で、設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。
- 合成データのフィクスチャ（`tests/fixtures/file-server/`）: `robot/robot-sample-001.json`（1 記録。計測日時 01:00、7 項目）、`robot/robot-sample-002-partial.json`（計測日時 02:00。収穫数 -3〔不正〕・待機時間 null〔欠損〕・未登録のステータスコード）、`robot/robot-sample-003-broken.json`（JSON が途中で切れた形式違い）、`robot/robot-sample-004-no-timestamp.json`（計測日時がない）、`robot/robot-definition-sample-001.json`・`robot-definition-sample-002-partial.json`（ロボットのデータ定義の文書のサンプル 1・2）、`environment-sensor/sensor-sample-001.json`（計測日時 01:30。温度 null・湿度 59・照度 29500・CO2 900）、`environment-sensor/sensor-sample-002-invalid.json`（温度 `abc`・湿度 120）、`environment-sensor/sensor-sample-003-bad-structure.json`（構造が仕様と異なる形式違い）、`environment-sensor/sensor-sample-004-no-timestamp.json`（計測日時がない）、`environment-sensor/sensor-definition-sample-001.json`・`sensor-definition-sample-002-partial.json`（環境センサーのデータ定義の文書のサンプル 1・2）。
- ファイルは `context.files.placeFixture(取り込み元, フィクスチャのパス)`（名前を変えるときは、オプションの `asName`）または `context.files.placeFile(取り込み元, ファイル名, 内容)` で、HTTP のテスト用ファイルサーバーに置く。置くと、その取り込み元の種別の設備の `sourceFilePath`（`/<取り込み元>/<名前>`）と接続が設定される（1 設備 = 1 ファイル）。時計は `context.clock.set / advance` で操作する。
- `build` を使うテスト（I-ingestion-010、-024、-029〜-031）は、`build` で、取り込みサービスを直接組み立てる。ファイル取得（`fileSource`）をスタブにし（I-ingestion-010・-024 は、FormatProfile のレジストリもスタブ）、評価・通知・連携キューは `vi.fn` のモック、データはメモリ上、時計は TEST_NOW に固定、`retryBaseDelayMs: 0`（待たずに再試行）。
- 取り込みの結果の判定（実装 `decideResult`）: 取り込んだファイルが 0 件、または失敗ファイルも読み取れなかった件数も 0 なら SUCCESS。それ以外は、保存した件数が 1 以上なら PARTIAL、0 なら FAILURE。保存した件数は、品質が VALID または LATE の観測値の数。
- 取り込み時刻 TEST_NOW（03:00）は、フィクスチャの計測日時（01:00〜02:00）から 60 分を超えているため、特に時計を動かさないテストの観測値は、品質 LATE になる。I-ingestion-005 と -016 は、時計を計測の直後に設定して、遅延にならないようにしている。

### 関連する UC

UC-08（ロボットデータの自動取り込み）、UC-09（環境センサーデータの自動取り込み）、UC-24（取り込み失敗の通知。再試行・単独稼働）、UC-12（設備の削除と取り込みの対象外。I-ingestion-039・-040）、UC-15（取り込み設定。ファイル先頭のコメントに UC-15 とある。「取り込みの実行の制御・設定」のグループの、設定の保存・接続テスト・無効化のテストが関係する）。根拠: describe 名と、ファイル先頭のコメント（UC-08, UC-09, UC-15, UC-24。JB-01）。

### テスト詳細

#### UC-08 ロボットデータの自動取り込み

前提は、`setup` の設備 3 件。ロボット用の取り込み元の ID は `robot`。取り込みの呼び出しは `container.ingestionService.runSource('robot')`。

| ID              | テスト名                                                                                                    | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-ingestion-001 | ファイルサーバーの新しいファイルを読み、ロボットに紐づけて保存し、評価を更新する                            | 前提: `robot/robot-sample-001.json` を robot に置く。操作: `runSource('robot')`。期待結果: 結果の要約が result=SUCCESS・filesProcessed=1・recordCount=7・rejectedCount=0・attempts=1。ROBOT-T1 の観測値が 7 件で、すべて source=AUTO_IMPORT・sourceFileId=`/robot/robot-sample-001.json`。先頭の観測値の formatProfileVersion が `robot-json@1.0.0(CONFIRMED)`。ハウス HOUSE-T1 の最新の評価（`evaluations.listLatest`）が 1 件以上ある。                                                                                                                                |
| I-ingestion-002 | 取り込みログに、成功・件数・解釈の版を記録する                                                              | 前提: 同上のフィクスチャを置く。操作: `runSource('robot')` のあと、`ingestion.listLogs({}, {limit:10})`。期待結果: 先頭のログが sourceId=robot・result=SUCCESS・filesProcessed=1・recordCount=7・formatProfileVersion=`robot-json@1.0.0(CONFIRMED)`。                                                                                                                                                                                                                                                                                                              |
| I-ingestion-060 | 設定した項目の一部がファイルに見つからなければ、結果は成功のまま、取り込みログのエラー内容に、項目名だけを残す | 前提: ロボットの `harvestCount`（値 98765）・`statusCode` だけのファイルを置く。操作: `runSource('robot')` のあと、`ingestion.listLogs({}, {limit:10})`。期待結果: 先頭のログが result=SUCCESS・recordCount=2・rejectedCount=0。errorMessage が「設定した項目がファイルに見つかりません: 」に、見つからなかった 5 項目の識別子（設定の順）を続けた文で、値（98765）を含まない。 |
| I-ingestion-061 | 設定した項目がすべてファイルにあれば、取り込みログのエラー内容は、なし | 前提: `robot/robot-sample-001.json` を置く。操作: `runSource('robot')` のあと、`ingestion.listLogs`。期待結果: 先頭のログの errorMessage が undefined。 |
| I-ingestion-062 | 取り込めなかった記録の理由の種類を、取り込みログのエラー内容に、種類ごとの件数で残す。結果（一部成功）は変えない | 前提: `robot/robot-sample-002-partial.json` を置き、時計を 02:05 にする。操作: `runSource('robot')` のあと、`ingestion.listLogs`。期待結果: 先頭のログが result=PARTIAL・recordCount=3・rejectedCount=3。errorMessage が「取り込めなかった記録: 値が不正 2件、値がない 1件。設定した項目がファイルに見つかりません: harvestSecondsPerFruit」。 |
| I-ingestion-003 | 同じファイルを、重複して取り込まない                                                                        | 前提: 1 回取り込み済み。操作: もう一度 `runSource('robot')`。期待結果: 要約が filesProcessed=0・recordCount=0・result=SUCCESS。観測値は 7 件のまま。                                                                                                                                                                                                                                                                                                                                                                                                                 |
| I-ingestion-005 | 欠損・不正な値を区別して記録し、評価に使う値は有効な値だけにする                                            | 前提: `robot/robot-sample-002-partial.json` を置き、時計を 2026-10-09T02:05:00Z に設定（計測の直後。遅延にならない）。操作: `runSource('robot')`。期待結果: 要約が result=PARTIAL・filesProcessed=1・recordCount=3・rejectedCount=3。観測値の品質別の件数が、VALID=3。MISSING は [itemKey, value] が [['standbyHours', null]] の 1 件。INVALID は itemKey を整列すると ['harvestCount', 'statusCode']。INVALID の harvestCount の value は -3（元の値を残す）。評価に使う値の確認（評価の結果を見る検査）は、このテストにはない。 |
| I-ingestion-007 | 形式違いのファイルだけのとき、取り込み結果は失敗にする                                                      | 前提: `robot/robot-sample-003-broken.json` だけを置く。操作: `runSource('robot')`。期待結果: result=FAILURE・recordCount=0・rejectedCount=1。                                                                                                                                                                                                                                                                                                                                                                                                                               |
| I-ingestion-010 | カタログにない項目は、保存せず、読み取れなかったものとして数える                                            | 前提: `build` で、ファイル `x.json` を返すスタブと、FormatProfile のスタブ（1 レコード: 2026-10-09T01:00:00Z、fields = {notInCatalog: 1, harvestCount: 2}、rejectedCount=0）を使う。ロボット（ROBOT-T1）を、sourceFilePath=`x.json` にして保存する（ファイルのパスで、設備が決まる）。操作: `runSource('robot')`。期待結果: recordCount=1・rejectedCount=1。保存された観測値の itemKey が ['harvestCount'] だけ。                                                                                                                                                                                             |
| I-ingestion-011 | 計測から60分を超えて届いたデータは、遅延として区別して記録し、評価には使う                                  | 前提: `robot/robot-sample-001.json` を置く（時計は 03:00 のまま。計測 01:00 から 120 分後）。操作: `runSource('robot')`。期待結果: 観測値のすべてが quality=LATE。HOUSE-T1 の harvestAccuracy・LONG・7 の最新の評価が存在し、metrics が定義されている（`getLatest(...)?.metrics` が undefined でない）。                                                                                                                                                                                                                                                        |
| I-ingestion-012 | 保存した観測値を、連携キューに積む（生データ）                                                              | 前提: `robot/robot-sample-001.json` を置く。操作: `runSource('robot')` のあと、`federation.listDue(TEST_NOW + 1 秒, 100)`。期待結果: targetType=OBSERVATION の項目がちょうど 1 件（1 ファイルにつき 1 件）。                                                                                                                                                                                                                                                                                                                                                                |

#### UC-09 環境センサーデータの自動取り込み

環境センサー用の取り込み元の ID は `environment-sensor`。観測値の確認は SENSOR-T1。

| ID              | テスト名                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-ingestion-016 | 取り込んだ環境の値から、環境適応性が評価される                     | 前提: 計測日時 01:15・温度 22・湿度 57.5・照度 31000・CO2 890 の JSON（`evaluation.json`）を置き、時計を 2026-10-09T01:25:00Z に設定。操作: `runSource('environment-sensor')`。期待結果: HOUSE-T1 の environmentalAdaptability・SHORT（期間日数 null）の最新の評価が、status=NORMAL で、metrics.temperatureCelsius=22。                                                                                                                                                                            |

#### UC-24 取り込み失敗の通知（再試行・単独稼働）

ファイルサーバーの停止・復旧は、`context.files.faults.set({ mode: 'DOWN' })`・`set({ mode: 'UP' })` で入れる（遅延は `SLOW`、拒否は `REJECT`）。再試行の最大回数は 3（既定）、通知の抑制期間の既定は 60 分。

| ID              | テスト名                                                                                       | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-ingestion-017 | ファイルサーバーが停止していたら、間隔を広げて再試行し、失敗を記録して通知する                 | 前提: `robot/robot-sample-001.json` を置き、ファイルサーバーを mode=DOWN にする。操作: `runSource('robot')`。期待結果: 要約が result=FAILURE・attempts=3。時計の経過がちょうど 3000ms（待ち時間 1 秒 + 2 秒）。先頭のログが result=FAILURE・attempts=3・errorMessage=「ファイルサーバーに接続できませんでした」。test-user の通知の先頭が kind=INGESTION_FAILURE・sourceId=robot・message に「データ取得失敗」を含む。 |
| I-ingestion-019 | 接続できない取り込み元があっても、他の取り込み元の取り込みは継続できる（取り込み元ごとに独立） | 前提: `robot/robot-sample-001.json` を robot に、`environment-sensor/sensor-sample-001.json` を environment-sensor に置く。ファイルサーバーを DOWN にして robot を実行（失敗）、UP に戻す。操作: `runSource('environment-sensor')`。期待結果: robot の要約が result=FAILURE。environment-sensor の要約が filesProcessed=1。                                                                                                                     |

#### 取り込みの実行の制御・設定

| ID              | テスト名                                                                                                               | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-ingestion-020 | 存在しない取り込み元は、見つからないエラーにする                                                                       | 前提: `setup` のみ。操作: `runSource('none')` と、存在しない設備 ID（`ROBOT-NONE`）での `testEquipmentConnection`（接続テストは設備ごと）。期待結果: どちらも code=NOT_FOUND で reject。                                                                                                                                                                                                                                   |
| I-ingestion-021 | 実行中の取り込み元を重ねて実行すると、競合（二重実行の防止）にする                                                     | 前提: `robot/robot-sample-001.json` を置き、ファイルサーバーを mode=SLOW・delayMs=10 にする。操作: `runSource('robot')` を 2 つ同時に実行（`Promise.allSettled`）。期待結果: fulfilled が 1 件。rejected の理由が AppError で、code=CONFLICT。                                                                                                                                                     |
| I-ingestion-023 | スケジューラからの実行: 取得間隔が来た取り込み元だけ実行する                                                           | 前提: `robot/robot-sample-001.json` を robot に、`environment-sensor/sensor-sample-001.json` を environment-sensor に置く（ファイルを持つ設備がある取り込み元だけが対象）。ロボット・センサーの設備の intervalMinutes を 15 にする。操作: `runDueSources` を (1) 最初、(2) 直後、(3) 時計を 14 分進めて、(4) さらに 1 分進めて（計 15 分）の順に呼ぶ。期待結果: (1) 要約の sourceId を整列して ['environment-sensor', 'robot']。(2) 空配列。(3) 空配列。(4) 2 件。                                                             |
| I-ingestion-024 | スケジューラからの実行: ある取り込み元が想定外のエラーで失敗しても、他の取り込み元は実行し、エラーは呼び出し元へ伝える | 前提: `build` で、ファイル一覧が空のスタブと、robot-json の FormatProfile だけ返さない（undefined）レジストリを使う。設備（ハウス・ロボット・センサー）を、ロボット・センサーに sourceFilePath を設定して保存する。操作: `runDueSources`。期待結果: code=INTERNAL_ERROR で reject。設備ごとの最終の実行（`ingestion.listEquipmentRuns()`）に、SENSOR-T1 はあり、ROBOT-T1 はない（ロボットが失敗しても、環境センサーは実行された）。environment-sensor のログ（`listLogs({sourceId:'environment-sensor'})`）は 0 件（ファイルがなく、新しいデータもないため）。                             |
| I-ingestion-025 | 自動取り込みを無効にした設備は、スケジューラから実行しない（有効な設備のある取り込み元だけ動く） | 前提: robot・environment-sensor にフィクスチャ（`robot/robot-sample-001.json`・`environment-sensor/sensor-sample-001.json`）を置く。環境センサーの設備の `autoIngestEnabled` を false にする。操作: `runDueSources`。期待結果: 要約の sourceId が ['robot']。 |
| I-ingestion-026 | FormatProfile が見つからない設定は、内部の設定の誤りとして扱う                                                         | 前提: すべての取り込み元の profileId を 'none' にして `saveSources`。操作: `runSource('robot')`。期待結果: code=INTERNAL_ERROR で reject。                                                                                                                                                                                                                   |
| I-ingestion-027 | 取り込み後の評価が失敗しても、取り込みの結果は成功のままにする                                                         | 前提: `robot/robot-sample-001.json` を置き、`evaluationService.evaluateAffected` を、Error('評価の失敗') で reject するようにスパイ。操作: `runSource('robot')`。期待結果: 要約の result=SUCCESS。`evaluateAffected` が呼ばれている。                                                                                                                                        |
| I-ingestion-028 | 取り込み設定の保存がなければ既定の取り込み元（ロボット・環境センサー）を返し、保存した設定を優先する | 前提: `withEquipment`（取り込み設定の保存なし。接続設定を保存する HTTP の準備〔`withHttpFiles`〕は使わない）。操作: `listSources`（既定）。先頭（robot）の profileId を変えた 1 件だけを `saveSources` し、再び `listSources`。期待結果: 既定は sourceId が ['robot', 'environment-sensor']。保存後は、変更した 1 件だけの配列と等しい。 |

#### 取り込みの境界（スタブのファイル取得）

`build` でスタブのファイル取得を使う。評価・通知・連携キューはモック、再試行の待ちなし。

| ID              | テスト名                                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-ingestion-029 | ファイルを読めなかった場合は、そのファイルを失敗として数え、取り込みは失敗にする | 前提: 一覧は `a.json` の 1 件を返し、`readFile` が FileSourceUnavailableError('読めない') で reject するスタブ。操作: `runSource('robot')`。期待結果: 要約が result=FAILURE・filesProcessed=1・recordCount=0。先頭のログの errorMessage が「1件のファイルを取り込めませんでした」。                                                                     |
| I-ingestion-030 | 一覧の取得が接続エラー以外で失敗した場合は、一覧を取得できなかった旨を記録する   | 前提: `listFiles` が Error('想定外') で reject するスタブ。操作: `runSource('robot')`。期待結果: 要約が result=FAILURE・attempts=3。先頭のログの errorMessage が「ファイルの一覧を取得できませんでした」。`notifyIngestionFailure` が `{sourceId:'robot', sourceName:'ロボットデータ', reason:'ファイルの一覧を取得できませんでした', failureKeys:['LISTING:ファイルの一覧を取得できませんでした']}` で呼ばれている。 |
| I-ingestion-031 | 形式違い以外の想定外のエラーは、握りつぶさず、呼び出し元へ伝える                 | 前提: 一覧は `a.json` の 1 件、`readFile` は `{"timestamp":"2026-10-09T01:00:00Z","harvestCount":1}` を返す。`observations.saveMany` を Error('保存の失敗') で reject するようスパイ。操作: `runSource('robot')`。期待結果: 「保存の失敗」のエラーで reject される。                                                                                                             |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-ingestion-032 | UC-08 ロボットデータの自動取り込み | 同じパスのファイルは、内容が同じなら、再び取り込まない（同じ値の観測値は保存しない）。内容が変わったファイルは新しい版として取り込む（ファイルごとに最新の版の記録） |
| I-ingestion-033 | UC-08 ロボットデータの自動取り込み | 設備のファイルのパスを修正すると、新しいパスのファイルは、別のファイルとして読むが、同じ値の観測値は保存しない（D-08。取り込み済みの判定は、パスと内容のハッシュ） |
| I-ingestion-034 | UC-08 ロボットデータの自動取り込み | 形式違いのファイルは、失敗として記録し、他のファイル（別の設備のファイル）の取り込みを継続する |
| I-ingestion-035 | UC-08 ロボットデータの自動取り込み | 設備は、ファイルのパスで決める（ファイルの中に設備の識別子はない）。設備のデータ上の識別子（externalId）は、取り込みの照合に使わない |
| I-ingestion-036 | UC-08 ロボットデータの自動取り込み | ファイルごとに、そのファイルのパスの設備のデータになる（別の設備のファイルの内容は、混ざらない） |
| I-ingestion-037 | UC-08 ロボットデータの自動取り込み | 旧構造のファイル（設備の識別子 + 記録の配列）は、読まない。形式違いとして、失敗にする |
| I-ingestion-038 | UC-08 ロボットデータの自動取り込み | 計測日時のないファイル（項目はある）は、読み取れなかった記録として数える。保存しない |
| I-ingestion-039 | UC-08 ロボットデータの自動取り込み | 削除した設備のファイルは、取得しない（ファイルのパスで設備を決めるため、取り込みの対象から外れる）。ほかの設備のファイルは、取り込む |
| I-ingestion-040 | UC-08 ロボットデータの自動取り込み | 設備を削除すると、そのデータ上の識別子（種別・削除日時）を、削除済みの一覧に残す（過去のログの表示のため。取り込みの照合には、使わない）。ハウスを削除すれば、配下の設備の識別子も |
| I-ingestion-041 | UC-08 ロボットデータの自動取り込み | データ定義（確定）の文書のサンプル 1: 7 項目とも、すべて有効な値として保存し、解釈に使った版（確定）を残す |
| I-ingestion-042 | UC-08 ロボットデータの自動取り込み | データ定義（確定）の文書のサンプル 2: タイムゾーンのない日時は日本時間・null は欠損・省略した項目は保存しない |
| I-ingestion-043 | UC-08 ロボットデータの自動取り込み | 累積の項目（収穫数・稼働時間など）は、ファイルの値（累積のスナップショット）のまま保存する。ファイルが更新されるたびに、新しい計測日時の値が積み上がる（増分に変えない。D-26） |
| I-ingestion-044 | UC-08 ロボットデータの自動取り込み | 値の範囲（収穫数は整数の 0 以上・1 果実あたりの収穫時間は 0〜3,600・時間は 0 以上）の外は、不正にして評価に使わず、元の値を残す。境界の値は有効（D-10） |
| I-ingestion-045 | UC-08 ロボットデータの自動取り込み | ステータスコード: 未登録の値は、棄却せず、不正の品質で、元の値のまま保存する（同じファイルの、ほかの項目は有効のまま） |
| I-ingestion-046 | UC-09 環境センサーデータの自動取り込み | JSON を読み、センサーに紐づけて保存する。null の値は欠損として記録する |
| I-ingestion-047 | UC-09 環境センサーデータの自動取り込み | データ定義（確定）の文書のサンプル 1: 4 項目とも、すべて有効な値として保存し、解釈に使った版（確定）を残す |
| I-ingestion-048 | UC-09 環境センサーデータの自動取り込み | データ定義（確定）の文書のサンプル 2: タイムゾーンのない日時は日本時間・null は欠損・省略した項目は保存しない |
| I-ingestion-049 | UC-09 環境センサーデータの自動取り込み | 範囲外・数値でない値を区別して扱う。計測日時のないファイルは、読み取れなかった記録として数える。項目の一部だけのファイルは、読める |
| I-ingestion-050 | UC-09 環境センサーデータの自動取り込み | 計測日時のないファイル（項目はある）は、読み取れなかった記録として数える。項目の一部だけのファイル（温度だけ）は、読める |
| I-ingestion-051 | UC-09 環境センサーデータの自動取り込み | 環境センサーの値の範囲（温度 −50〜100・照度 0〜200,000・CO2 0〜10,000）の外は、不正にして評価に使わず、元の値を残す。境界の値は有効（D-10） |
| I-ingestion-052 | UC-09 環境センサーデータの自動取り込み > 取り込みの計測日時の未来の許容（D-13。既定 5 分。設定 INGESTION_FUTURE_TOLERANCE_MINUTES） | 既定: 受信の 5 分先までは有効。それを超える未来は、不正にして、棄却数に数える |
| I-ingestion-053 | UC-09 環境センサーデータの自動取り込み > 取り込みの計測日時の未来の許容（D-13。既定 5 分。設定 INGESTION_FUTURE_TOLERANCE_MINUTES） | 設定値を変えると、許容も変わる（10 分に広げれば、6 分先は有効。0 分にすれば、5 分先も不正） |
| I-ingestion-054 | UC-09 環境センサーデータの自動取り込み | 旧構造のファイル（設備の識別子 sensorId + 記録の配列）は、読まない。形式違いとして、失敗にする |
| I-ingestion-055 | UC-09 環境センサーデータの自動取り込み | 構造が仕様と異なる JSON は、形式違いとして扱う |
| I-ingestion-056 | UC-24 取り込み失敗の通知（再試行・単独稼働） | 同じ種類の失敗が続く間は、時間がたっても、繰り返し通知しない（D-38） |
| I-ingestion-057 | UC-24 取り込み失敗の通知（再試行・単独稼働） | 取り込みが成功して回復したあとの失敗は、新しい出来事として通知する（時間に関係なく） |
| I-ingestion-058 | UC-24 取り込み失敗の通知（再試行・単独稼働） | 別の取り込み元の失敗は、別々に数える（片方が続いていても、もう片方の最初の失敗は通知する） |
| I-ingestion-059 | 取り込みの実行の制御・設定 | 接続テスト（設備ごと）: 成功と失敗を、内部情報を含まないメッセージで返す |

## `tests/integration/input-validation.test.ts`

### 対象のコード

- `src/shared/date-range.ts`・`src/shared/schemas/api.ts`（`DateRangeShape`・`refineDateRange`）
- `src/backend/presentation/viewpoint-handlers.ts`・`manual-entry-handlers.ts`・`ingestion-handlers.ts`（期間つきのクエリ）、`request-helpers.ts`（`viewpointIdOf`）、`status-code-handlers.ts`（`code`）

### 概要

入力検証の統一（期間の前後関係・観点 ID・ステータスのコード値）の結合テスト。Hono アプリ（`context.request`）から呼ぶ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-input-validation-001 | 期間の前後関係（from ≦ to） | %s: 開始が終了より後なら 400。from・to のパスつきで、日本語のメッセージ（観測値の一覧・計測ごとの一覧・手動入力の一覧・変更履歴・取り込みのログ） |
| I-input-validation-002 | 期間の前後関係（from ≦ to） | %s: 開始 ＝ 終了、片方だけの指定は、受け付ける（同上の 5 つ） |
| I-input-validation-003 | 期間の前後関係（from ≦ to） | 期間が必須の操作（並べ替え）で、開始が終了より後なら、期間の上限（31 日）より先に、前後関係を 1 回だけ指摘する |
| I-input-validation-004 | 観点 ID（観点の詳細・推移） | %s: 未知の観点は、設備の指定より先に、404（観点が見つかりません。） |
| I-input-validation-005 | ステータスのコード値（パスのパラメータ） | PUT・DELETE /status-codes/:code: 形式が違う（%s）なら 400。fields の name は code（小文字・数字で始まる・101 文字） |
| I-input-validation-006 | ステータスのコード値（パスのパラメータ） | 形式が正しい未登録のコード値は、これまでどおり 404 |

## `tests/integration/intervention-api.test.ts`

### 対象のコード

- `src/backend/presentation/intervention-handlers.ts`・`route-table.ts`・`handlers.ts`（介入記録の API。`POST・GET /interventions`・`GET /interventions/summary`・`PUT・DELETE /interventions/{interventionId}`）
- `src/backend/application/intervention/intervention-service.ts`（記録・修正・削除・一覧・集計。権限・閲覧範囲・通知との整合・変更履歴）
- `src/backend/domain/intervention-summary.ts`（集計）、`src/shared/schemas/intervention.ts`・`intervention-api.ts`

### 概要

介入記録の API（UC-25・UC-26。FR-10。ADR-0036）を、Hono アプリに `app.request` で直接リクエストして検証する結合テスト（メモリ上のデータ。ローカルと DynamoDB の両方の振る舞いは、intervention-service-contract.test.ts が検証する）。時計は固定（2026-10-09T03:00:00Z）。変更履歴は、既存の `GET /audit-logs`（`targetType=intervention`）で確かめる。データは合成データ。

関連する UC: UC-25・UC-26。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-intervention-api-001 | 介入記録の記録・修正・削除（POST・PUT・DELETE /interventions） | 記録すると、201 で記録を返す。記録者は、応答に含めない |
| I-intervention-api-002 | 介入記録の記録・修正・削除（POST・PUT・DELETE /interventions） | 開始・終了の日時は、ミリ秒つきの標準の形にそろえて保存する |
| I-intervention-api-003 | 介入記録の記録・修正・削除（POST・PUT・DELETE /interventions） | 修正すると、内容を置き換える（関連する通知の解除を含む）。記録者・作成日時は変わらない |
| I-intervention-api-004 | 介入記録の記録・修正・削除（POST・PUT・DELETE /interventions） | 関連する通知は、修正で、別の通知に付け替えられる |
| I-intervention-api-005 | 介入記録の記録・修正・削除（POST・PUT・DELETE /interventions） | 削除は、論理削除。一覧・集計・通知別の取得に含めず、再度の修正・削除は 404 |
| I-intervention-api-006 | 介入記録の記録・修正・削除（POST・PUT・DELETE /interventions） | 存在しない記録の修正・削除は 404 |
| I-intervention-api-007 | 入力の検証（400。項目ごとのエラー） | 〈…〉（必須の項目がない・種別が定義にない・作業人数が 0・作業人数が小数・作業人数が上限（100）を超える・待ち時間が負・日時が ISO 8601 でない・開始が終了より後・終了が未来・開始が未来・待ち時間が経過時間を超える・作業内容が種別に合わない。いずれも 400 VALIDATION_ERROR で、該当の項目名を fields に含み、記録しない） |
| I-intervention-api-008 | 入力の検証（400。項目ごとのエラー） | 修正でも、同じ検証をする（保存済みの記録は変わらない） |
| I-intervention-api-009 | 入力の検証（400。項目ごとのエラー） | 待ち時間が経過時間と同じ・作業人数が 100 は、受け付ける |
| I-intervention-api-010 | 入力の検証（400。項目ごとのエラー） | 存在しない設備（登録されていない設備）への記録は 404 |
| I-intervention-api-011 | 関連する通知との整合 | 通知の設備と同じ設備なら、記録できる |
| I-intervention-api-012 | 関連する通知との整合 | 通知がなければ 404 |
| I-intervention-api-013 | 関連する通知との整合 | 設備が通知の設備と違えば 400（記録・修正とも） |
| I-intervention-api-014 | 関連する通知との整合 | 対象の設備を 1 つに決められない通知（複数の設備にまたがる取り込みの失敗など）には、紐づけられない（400。記録・修正とも）。通知なしの記録は、できる |
| I-intervention-api-015 | 変更履歴（記録・修正・削除。GET /audit-logs?targetType=intervention） | 記録・修正・削除を、対象の種類 intervention で、変更者・変更前後つきで残す |
| I-intervention-api-016 | 変更履歴（記録・修正・削除。GET /audit-logs?targetType=intervention） | 検証で拒否した記録は、履歴に残さない |
| I-intervention-api-017 | 一覧（GET /interventions） | 開始日時の新しい順で返し、記録者は含めない |
| I-intervention-api-018 | 一覧（GET /interventions） | 絞り込み: 〈…〉（設備〔ロボット〕・設備〔ハウス。配下も含める〕・種別・作業内容・通知あり・通知なし・通知〔notificationId〕・期間〔開始〕・期間〔終了〕） |
| I-intervention-api-019 | 一覧（GET /interventions） | ページ送り: 件数ごとに、重複・抜けなく読める |
| I-intervention-api-020 | 一覧（GET /interventions） | 不正なクエリは 400: 〈…〉（種別が定義にない・作業内容が定義にない・通知の有無が true・false でない・期間が逆・件数が範囲外） |
| I-intervention-api-021 | 集計（GET /interventions/summary） | 回数・経過時間・人時を、記録から集計する（24 時間。1 時間ごとの推移） |
| I-intervention-api-022 | 集計（GET /interventions/summary） | 作業時間は、待ち時間のある記録だけを対象にし、対象の件数を示す（未入力は「不明」で、混ぜない） |
| I-intervention-api-023 | 集計（GET /interventions/summary） | 検知から着手までの時間は、通知つきの記録だけ。負の値は除き、除いた件数を示す |
| I-intervention-api-024 | 集計（GET /interventions/summary） | 対象の記録がないときの平均は null（0 にしない） |
| I-intervention-api-025 | 集計（GET /interventions/summary） | 種別・作業内容・設備別の内訳を返す |
| I-intervention-api-026 | 集計（GET /interventions/summary） | 24 時間の推移は 1 時間ごと（24 区間。記録のない区間も含める）。開始日時の区間に数える |
| I-intervention-api-027 | 集計（GET /interventions/summary） | 7 日以上は、日ごと（日本時間の暦日）。期間の外の記録は、含めない |
| I-intervention-api-028 | 集計（GET /interventions/summary） | 期間の既定は 30 日。選択肢にない期間は 400 |
| I-intervention-api-029 | 集計（GET /interventions/summary） | 絞り込み（設備・種別・作業内容・通知の有無）の範囲を集計する |
| I-intervention-api-030 | 集計（GET /interventions/summary） | 判定（正常・注意・異常）は返さない |
| I-intervention-api-031 | 権限 | 記録・修正・削除は manual-entry:write が要る（ない利用者は 403）。一覧・集計は、ログインしていれば読める |
| I-intervention-api-032 | 権限 | 未ログインは 401 |
| I-intervention-api-033 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 一覧・集計は、範囲内の設備の記録だけ（割り当てがなければ、何も返さない）。管理者は全設備 |
| I-intervention-api-034 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 範囲外の設備・通知の指定は 404（一覧の絞り込み・記録） |
| I-intervention-api-035 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 範囲外の記録の修正・削除・範囲外の設備への付け替えは 404。記録は変わらない |
| I-intervention-api-036 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 範囲内の記録は、他の人が記録したものも、修正・削除できる |
| I-intervention-api-037 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 取り込みの失敗などの、ハウスに属さない通知は、範囲が限られた利用者には存在しないもの（404） |
| I-intervention-api-038 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 割り当てたハウスを equipmentId に指定すると、配下の設備の記録だけが含まれる（一覧・集計） |
| I-intervention-api-039 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 割り当てのないハウスを equipmentId に指定すると 404（一覧・集計） |
| I-intervention-api-040 | 閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う） | 割り当てたハウスの配下でも、論理削除した記録は、ハウスを指定した一覧・集計に含まれない |
| I-intervention-api-041 | 介入記録の記録・修正・削除（POST・PUT・DELETE /interventions） | 通知なしで記録した介入は、修正で、あとから通知に紐づけられる（通知の設備と同じ設備のとき）。別の設備の通知は 400 |

## `tests/integration/intervention-dynamodb.test.ts`

### 対象のコード

- `src/backend/infrastructure/dynamodb/intervention-repository.ts`（介入記録の DynamoDB 実装。`INTV`・`INTVID#`・`INTVN#` の項目）

### 概要

介入記録の DynamoDB 実装に固有の振る舞い（保存の形・全件の走査を使わないこと・期間のキー条件・同時の保存・連携キューへの追加と同じ書き込み）を、DynamoDB Local で検証する。振る舞いの共通部分（契約）は、次の節のテストが、ローカルの実装と同じ内容で検証する。DynamoDB Local は、`DYNAMODB_ENDPOINT`（起動済み）または `DYNAMODB_LOCAL_DIR`（jar から起動）で用意する。データは合成データ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-intervention-dynamodb-001 | 介入記録の DynamoDB 実装 | Main テーブルに、記録（INTV）・ID のポインタ・通知別の参照を、開始日時（UTC・ミリ秒つきに正規化）のキーで持つ |
| I-intervention-dynamodb-002 | 介入記録の DynamoDB 実装 | 通知なしの記録・論理削除した記録は、通知別の参照を持たない。付け替えると、古い参照を消す |
| I-intervention-dynamodb-003 | 介入記録の DynamoDB 実装 | 設備の削除は、記録・ポインタ・通知別の参照を、すべて消す |
| I-intervention-dynamodb-004 | 介入記録の DynamoDB 実装 | 全件の走査（Scan）を使わない（取得・保存・一覧・集計・通知別・設備の削除） |
| I-intervention-dynamodb-005 | 介入記録の DynamoDB 実装 | 期間を指定した一覧・集計は、期間の外の記録を読まない（キー条件で範囲を絞る） |
| I-intervention-dynamodb-006 | 介入記録の DynamoDB 実装 | 同じ記録への同時の保存（通知の付け替え）でも、記録と通知別の参照が食い違わない |
| I-intervention-dynamodb-007 | 介入記録の DynamoDB 実装 | 新しい記録の同時の保存（同じ ID）でも、1 件のまま |
| I-intervention-dynamodb-008 | 介入記録の DynamoDB 実装 | 連携キューの項目を渡すと、記録と同じ書き込み（1 回のトランザクション）で、キューに積む。積めなければ、記録も保存しない |

## `tests/integration/intervention-federation.test.ts`

### 対象のコード

- `src/backend/application/intervention/intervention-service.ts`（保存のたびに、連携キューの項目を作って、記録と同じ書き込みで保存する）
- `src/backend/domain/federation-payload.ts`・`ngsi-ld-mapping.ts`、`src/backend/infrastructure/http/ngsi-ld-federation.ts`（連携の内容・変換・送信）
- `src/backend/infrastructure/local/mock-federation.ts`（モックの連携）

### 概要

介入記録の連携（ADR-0024 7 章）の結合テスト。登録・修正・削除（論理）のたびに、完全な最新の状態を連携キューに積み、NGSI-LD では型 HumanIntervention を `options=replace` で送る（既存の型は `options=update` のまま）。モックの連携でも、項目を受け取る。送信は、偽の transport で確かめる（実際の接続先に依存しない）。基盤が `replace` を受け付けるかは、実基盤で未確認。データは合成データ。ローカルと DynamoDB の両方の保存は、intervention-service-contract.test.ts・intervention-dynamodb.test.ts が検証する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-intervention-federation-001 | 介入記録の連携（連携キュー） | 登録・修正・削除のたびに、介入記録の完全な最新の状態を、連携キューに積む。記録者・メモは含めない |
| I-intervention-federation-002 | 介入記録の連携（連携キュー） | 保存に失敗したときは、連携キューにも積まない |
| I-intervention-federation-003 | 介入記録の連携（連携キュー） | 記録の保存と同じ書き込み（save）に、連携キューの項目を渡す（保存のたびに 1 件） |
| I-intervention-federation-004 | 介入記録の連携（NGSI-LD の送信） | HumanIntervention を、options=replace で送る。記録者・メモは送らない |
| I-intervention-federation-005 | 介入記録の連携（NGSI-LD の送信） | 修正・削除も、同じエンティティの識別子で、古い順に replace で送る。待ち時間を未入力に戻すと、属性を送らない。削除は deleted: true |
| I-intervention-federation-006 | 介入記録の連携（モックの連携） | FEDERATION_MODE を指定しなければ、モックが、介入記録の項目を受け取る |

## `tests/integration/intervention-repository-contract.test.ts`

### 対象のコード

- `src/backend/application/ports/repositories.ts`（`InterventionRepository`・`InterventionFilter`）
- `src/backend/infrastructure/local/repositories/record-repositories.ts`（ローカルの実装 `createInterventionRepository`）
- `src/backend/infrastructure/dynamodb/intervention-repository.ts`（DynamoDB の実装）
- `src/backend/infrastructure/common/intervention-rules.ts`（絞り込み・並びの規則。ローカルと DynamoDB が共有する）

### 概要

介入記録の Repository のポートの振る舞い（契約）を、`describe.each` で、3 つの実装（`メモリ`・`ファイル永続化`・`DynamoDB`）に、同じテストを適用して検証する。1 つのテストが、実装ごとの 3 つのテストになる。開始日時の新しい順の一覧、絞り込み（設備・閲覧範囲・種別・作業内容・通知の有無・期間）、ページ送り、集計用の読み取り、開始日時・通知の付け替え・解除・論理削除、通知ごとの記録、設備の削除を検証する。データは合成データ（利用者 `user-1`）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-intervention-repository-contract-001 | 介入記録の Repository の契約（$name） > 保存・取得・一覧 | 保存・取得でき、一覧は、論理削除を除き、開始日時の新しい順で返す。同じ識別子は上書きする |
| I-intervention-repository-contract-002 | 介入記録の Repository の契約（$name） > 保存・取得・一覧 | 開始日時が同じ記録は、識別子の新しい順に並べる |
| I-intervention-repository-contract-003 | 介入記録の Repository の契約（$name） > 保存・取得・一覧 | 開始日時の表記（UTC のミリ秒の有無）が違っても、日時の順に並べる |
| I-intervention-repository-contract-004 | 介入記録の Repository の契約（$name） > 保存・取得・一覧 | ページ送り: 件数ごとに、重複・抜けなく、新しい順で読める |
| I-intervention-repository-contract-005 | 介入記録の Repository の契約（$name） > 絞り込み | 設備・種別・作業内容・通知の有無で絞り込める |
| I-intervention-repository-contract-006 | 介入記録の Repository の契約（$name） > 絞り込み | 期間は、開始日時で絞り込む（両端を含む） |
| I-intervention-repository-contract-007 | 介入記録の Repository の契約（$name） > 絞り込み | 閲覧範囲（設備の ID の集合）で絞り込める。指定がなければ制限せず、空の集合は何も返さない |
| I-intervention-repository-contract-008 | 介入記録の Repository の契約（$name） > 絞り込み | 絞り込みの結果も、ページ送りできる（先頭のページが、条件に合う記録だけで埋まる） |
| I-intervention-repository-contract-009 | 介入記録の Repository の契約（$name） > 集計のための読み取り（listAll） | 期間・設備の範囲の記録を、論理削除を除き、一覧と同じ並びで、すべて返す |
| I-intervention-repository-contract-010 | 介入記録の Repository の契約（$name） > 集計のための読み取り（listAll） | 1 ページ（1,000 件）を超える範囲も、すべて読む |
| I-intervention-repository-contract-011 | 介入記録の Repository の契約（$name） > 開始日時の変更・論理削除 | 開始日時を変えて保存しても、1 件のまま（古い位置に残らず、新しい位置で並ぶ） |
| I-intervention-repository-contract-012 | 介入記録の Repository の契約（$name） > 開始日時の変更・論理削除 | 論理削除した記録は、一覧・集計から除き、取得では返す（削除済みの印つき） |
| I-intervention-repository-contract-013 | 介入記録の Repository の契約（$name） > 通知ごとの記録（listByNotifications） | 通知ごとに、紐づく記録を、開始日時の新しい順で返す。紐づきのない通知は、空 |
| I-intervention-repository-contract-014 | 介入記録の Repository の契約（$name） > 通知ごとの記録（listByNotifications） | 通知を付け替えると、古い通知からは外れ、新しい通知に付く |
| I-intervention-repository-contract-015 | 介入記録の Repository の契約（$name） > 通知ごとの記録（listByNotifications） | 通知の紐づきを解除すると、通知ごとの記録から外れる（記録は、一覧に残る） |
| I-intervention-repository-contract-016 | 介入記録の Repository の契約（$name） > 通知ごとの記録（listByNotifications） | 論理削除すると、通知ごとの記録から外れる |
| I-intervention-repository-contract-017 | 介入記録の Repository の契約（$name） > 通知ごとの記録（listByNotifications） | 通知つきの記録の開始日時を変えても、通知ごとの記録に、1 件のまま残る |
| I-intervention-repository-contract-018 | 介入記録の Repository の契約（$name） > 通知ごとの記録（listByNotifications） | 開始日時の変更と、通知の付け替えを、同時に行っても、古い参照は残らない |
| I-intervention-repository-contract-019 | 介入記録の Repository の契約（$name） > 設備の削除（deleteByEquipment） | 設備の記録（論理削除済みも）だけを、すべて削除し、削除した ID を返す。ほかの設備の記録は残す |
| I-intervention-repository-contract-020 | 介入記録の Repository の契約（$name） > 設備の削除（deleteByEquipment） | 通知ごとの記録からも、削除した記録を外す |
| I-intervention-repository-contract-021 | 介入記録の Repository の契約（$name） > 設備の削除（deleteByEquipment） | 記録のない設備は、何も削除せず、空の配列を返す |

## `tests/integration/intervention-service-contract.test.ts`

### 対象のコード

- `src/backend/application/intervention/intervention-service.ts`（介入記録のサービス）
- `src/backend/infrastructure/local/`・`src/backend/infrastructure/dynamodb/`（Repository の実装）

### 概要

介入記録のサービスを、`describe.each` で、3 つの Repository の実装（`メモリ`・`ファイル永続化`・`DynamoDB`）に、同じテストを適用して検証する契約テスト。1 つのテストが、実装ごとの 3 つのテストになる。ローカルと AWS（DynamoDB Local。`DYNAMODB_ENDPOINT` または `DYNAMODB_LOCAL_DIR`）の両方で、通知の付け替え・解除、論理削除、連携キューへの追加、閲覧範囲、集計が同じ結果になることを確かめる。データは合成データ（利用者 `user-1`）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-intervention-service-contract-001 | 介入記録のサービス（$name の Repository） | 記録すると、一覧・通知別の取得・集計に現れる。記録者は応答に含めず、変更履歴に残す |
| I-intervention-service-contract-002 | 介入記録のサービス（$name の Repository） | 修正で、通知を付け替え・解除できる。通知別の取得が、食い違わない |
| I-intervention-service-contract-003 | 介入記録のサービス（$name の Repository） | 論理削除すると、一覧・通知別・集計から外れ、記録は残る。再度の修正・削除は NOT_FOUND |
| I-intervention-service-contract-004 | 介入記録のサービス（$name の Repository） | 登録・修正・削除のたびに、完全な最新の状態を、連携キューに積む（記録者・メモは含めない。待ち時間を不明に戻すと、持たない） |
| I-intervention-service-contract-005 | 介入記録のサービス（$name の Repository） | 通知との整合: 通知がない・範囲外は NOT_FOUND、設備が違う・設備を決められない通知は VALIDATION_ERROR |
| I-intervention-service-contract-006 | 介入記録のサービス（$name の Repository） | 閲覧範囲: 一覧・集計は範囲内の設備の記録だけ。範囲外の設備の指定・記録の修正・削除は NOT_FOUND |
| I-intervention-service-contract-007 | 介入記録のサービス（$name の Repository） | ハウスを指定すると、配下の設備の記録を含める。削除中の設備の記録は、含めない |
| I-intervention-service-contract-008 | 介入記録のサービス（$name の Repository） | 集計: 待ち時間の不明は作業時間に混ぜず、検知から着手までの負の値は除いて件数を示す |

## `tests/integration/job-lambda.test.ts`

### 概要

ジョブの Lambda のハンドラを、本番の設定（APP_MODE=production・DynamoDB・Cognito）で動かす結合テスト（ADR-0011）。 DynamoDB は DynamoDB Local、Cognito は偽の Cognito（実際の AWS には、接続しない）。EventBridge の入力（`{ jobId }`）を渡す。 同じジョブの重複（前回の実行が終わる前の次の起動・複数の実行環境）で、二重に実行しないことを確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-job-lambda-001 | ジョブの Lambda のハンドラ（本番の設定） | EventBridge の入力（jobId）で、4 種のジョブを、それぞれ実行できる（データが空でも成功する） |
| I-job-lambda-002 | ジョブの Lambda のハンドラ（本番の設定） | 入力が不正（〈…〉）なら、内容を出さずに拒否する |
| I-job-lambda-003 | ジョブの Lambda のハンドラ（本番の設定） | 同じジョブが実行中なら、次の起動は、実行せずに終わる（前回の実行が終わる前の次の起動）。終われば、また実行できる |
| I-job-lambda-004 | ジョブの Lambda のハンドラ（本番の設定） | Lambda の残り時間から、安全の余裕を引いた期限を作り、ジョブに渡す。実行の文脈がなければ、期限なし |
| I-job-lambda-005 | ジョブの Lambda のハンドラ（本番の設定） | 別の実行環境（別の Lambda）が、同じジョブを実行中でも、実行しない（ロックは、DynamoDB で共有する） |
| I-job-lambda-006 | ジョブの Lambda のハンドラ（本番の設定） | ジョブが失敗したら、エラーを投げる（再試行はしない）。ロックは解放され、次の起動は実行できる |
| I-job-lambda-007 | ジョブの Lambda のハンドラ（本番の設定） | 初期化に失敗しても、失敗を保持せず、次の起動で、再試行する |
| I-job-lambda-008 | ジョブの Lambda のハンドラ（本番の設定） | SEED_MODE の指定は、設定エラーにする（ジョブの起動のたびに、デモデータを投入しない） |

## `tests/integration/job-lock-contract.test.ts`

### 概要

ジョブの排他（JobLockPort）の契約テスト（ADR-0011）。メモリの実装と、DynamoDB の実装（DynamoDB Local）に、 同じシナリオを適用する。DynamoDB は、条件つきの書き込みで、同時に取りに来ても、1 つだけが成功することを確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-job-lock-contract-001 | ジョブの排他の契約: %s | ロックを取れる。同じ名前を、続けて取ると、取れない（待たずに null）。別の名前は、独立している |
| I-job-lock-contract-002 | ジョブの排他の契約: %s | 解放すると、すぐに取り直せる。解放済みのリースを、もう一度解放しても、エラーにしない |
| I-job-lock-contract-003 | ジョブの排他の契約: %s | 期限が過ぎると、解放されていなくても、取れる（実行が異常終了した場合）。期限の前は、取れない |
| I-job-lock-contract-004 | ジョブの排他の契約: %s | 期限が過ぎて、別の実行にロックを取られたあと、古い実行が解放しても、新しいロックは、消えない |
| I-job-lock-contract-005 | ジョブの排他の契約: %s | 同時に取りに来ても、取れるのは、1 つだけ |

## `tests/integration/lambda-production.test.ts`

### 概要

Lambda のハンドラを、本番の設定（APP_MODE=production・DynamoDB・Cognito）で動かす結合テスト（ADR-0009）。 DynamoDB は DynamoDB Local、Cognito は偽の Cognito（実際の AWS には、接続しない）。 CloudFront → 関数の URL → Lambda の経路の、X-Forwarded-For の扱い（TRUSTED_PROXY_HOPS=2）も確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-lambda-production-001 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | /health に答え、ログイン → 認証つきの呼び出し → 更新 → ログアウトが、できる |
| I-lambda-production-002 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | 開発用 API は、登録されない。デモデータは、投入されない（ユーザー以外の設備もない） |
| I-lambda-production-003 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | ログインの試行回数の制限は、環境変数（LOGIN_FAILURE_LIMIT・LOGIN_FAILURE_WINDOW_MINUTES）で変えられる。本番の組み立て（DynamoDB・Cognito）でも、効く |
| I-lambda-production-004 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | ログインの試行回数の制限は、利用者の IP（CloudFront Function が入れるヘッダー）ごと。関数の URL が切り詰める X-Forwarded-For・エッジごとに変わる接続元には、よらない |
| I-lambda-production-005 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | 関数の URL の直接の呼び出し（秘密のヘッダーなし）は、/health・ログインを含めて 403。利用者の IP のヘッダーを偽装しても、ログインの制限を回避できない |
| I-lambda-production-006 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | 本番の API の Lambda は、ORIGIN_VERIFY_ARN がないと、起動しない（検証が、黙って無効になることを防ぐ） |
| I-lambda-production-007 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | 秘密は、環境変数の ARN から、実行時に Secrets Manager で読む。コールドスタートの 1 回だけで、以後の呼び出しでは、読み直さない |
| I-lambda-production-008 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | 秘密を読めなかったときは、起動に失敗し（検証なしでは、動かない）、失敗を保持せず、次の呼び出しで、読み直す |
| I-lambda-production-009 | Lambda のハンドラ（本番の設定: DynamoDB・Cognito） | 秘密の値を、環境変数（ORIGIN_VERIFY_SECRET）で渡した Lambda は、起動しない（秘密を、Lambda の設定に持たない） |

## `tests/integration/log-retention.test.ts`

### 概要

ログ類の保存期間（90 日。ADR-0018 の D-30）の、アプリの組み立て（ローカルの保存先）での確認。 取り込みログ・連携ログは、組み立ての時計で 90 日が過ぎると、画面の一覧（API）に出ない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-log-retention-001 | ログ類の保存期間（組み立て） | 取り込みログ・連携ログは、90 日が過ぎると、API の一覧に出ない |

## `tests/integration/management-manual-entry-create.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/manual-entry/manual-entry-service.ts`（手動入力の登録）
- `src/backend/application/evaluation/evaluation-service.ts`（評価の再計算）、`src/backend/application/notification/notification-service.ts`（通知）、`src/backend/application/federation/federation-service.ts`（連携キュー）
- 補助: `tests/support/test-context.ts`、`tests/support/builders.ts`、`tests/support/send.ts`、`tests/support/manual-entry-fixtures.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- 手動入力の登録（`POST /manual-entries`。ステータスコード〔文字列の項目〕の手動入力を含む）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- `entryBody` の既定（`tests/support/manual-entry-fixtures.ts`）: equipmentId=ROBOT-T1、category=OPERABILITY、observedAt=2026-10-09T02:00:00.000Z、items={operationStepCount:4, operationMinutes:8, operationErrorCount:0}。`createEntry` は、`POST /manual-entries` が 201 であることと、応答を `ManualEntrySaveResponseSchema` で解釈できることを確認して返す。
- 「評価が失敗しても、…の保存は成功する」系のテストは、`context.container.evaluationService.evaluateAffected` を、Error('評価の失敗') で reject する関数に差し替える。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-06・UC-07（手動入力の登録）、UC-10（通知。I-management-manual-entry-create-002）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### 手動入力の登録（UC-06、UC-07。POST /manual-entries）

| ID                   | テスト名                                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-management-manual-entry-create-001 | 正しい入力を保存し、入力者・取得元（手動入力）・評価後の関連観点のステータスを返す | 前提: `withEquipment`。操作: `POST /manual-entries`（既定の入力 + note「現場で確認した」）。期待結果: 201。応答の entry が equipmentId=ROBOT-T1・category=OPERABILITY・enteredBy=test-user・note=現場で確認した・isDeleted=false。ROBOT-T1 の観測値（`findForEvaluation`、2026-10-01 から TEST_NOW）が 3 件で、すべて source=MANUAL・manualEntryId=応答の entryId・enteredBy=test-user。viewpointStatuses に viewpointId=operability が含まれ、それが name=操作性・status=NORMAL。 |
| I-management-manual-entry-create-002 | 注意・異常になる値を保存すると、通知を作成し、ステータスに反映する（UC-10）        | 前提: `withEquipment`。操作: 入力 items={operationStepCount:12, operationMinutes:35, operationErrorCount:2} を `POST /manual-entries` し、`GET /notifications`。期待結果: 応答の operability の status=ERROR。通知の一覧に、viewpointId=operability の通知があり、kind=STATUS_CHANGE・status=ERROR・readState=UNREAD。                                                                                                                                                             |
| I-management-manual-entry-create-003 | ハウスへの入力（満足度）は、ハウスの観点のステータスを返す                         | 前提: `withEquipment`。操作: equipmentId=HOUSE-T1・category=SATISFACTION・items={'satisfaction.harvestAccuracy': 5} を `POST /manual-entries`。期待結果: 201。応答の viewpointStatuses の viewpointId が ['dataUtilization', 'satisfaction'] と一致。                                                                                                                                                                                                                              |

以下の 10 件は、既定の入力の一部を差し替えて `POST /manual-entries` する（it.each）。各ケースの期待は、すべて、ステータスコード 400、`error.code` が VALIDATION_ERROR、`error.fields` の name に「期待する項目名」を含む。

| ID                   | テスト名                                                                           | 値（ケース）                                                    | 期待結果                                                    |
| -------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------- |
| I-management-manual-entry-create-004 | 不正な入力（計測日時が未入力（形式が不正））は、項目ごとのエラーで拒否する         | observedAt='not-a-date'                                         | 400・VALIDATION_ERROR・fields に `observedAt`               |
| I-management-manual-entry-create-005 | 不正な入力（未来の計測日時（許容の 5 分を超える））は、項目ごとのエラーで拒否する  | observedAt='2026-10-09T03:06:00.000Z'（現在 03:00 + 6 分）      | 400・VALIDATION_ERROR・fields に `observedAt`               |
| I-management-manual-entry-create-006 | 不正な入力（カテゴリが存在しない）は、項目ごとのエラーで拒否する                   | category='UNKNOWN'                                              | 400・VALIDATION_ERROR・fields に `category`                 |
| I-management-manual-entry-create-007 | 不正な入力（1 果実あたりの収穫時間が、手動入力の上限（1800 秒）を超える）は、項目ごとのエラーで拒否する | category='HARVEST'・items={harvestSecondsPerFruit: 1800.1} | 400・VALIDATION_ERROR・fields に `items.harvestSecondsPerFruit` |
| I-management-manual-entry-create-008 | 不正な入力（項目が空）は、項目ごとのエラーで拒否する                               | items={}                                                        | 400・VALIDATION_ERROR・fields に `items`                    |
| I-management-manual-entry-create-009 | 不正な入力（カテゴリに属さない項目）は、項目ごとのエラーで拒否する                 | items={temperatureCelsius: 20}（カテゴリは OPERABILITY のまま） | 400・VALIDATION_ERROR・fields に `items.temperatureCelsius` |
| I-management-manual-entry-create-010 | 不正な入力（整数でない値（操作ステップ数 1.5））は、項目ごとのエラーで拒否する     | items={operationStepCount: 1.5}                                 | 400・VALIDATION_ERROR・fields に `items.operationStepCount` |
| I-management-manual-entry-create-011 | 不正な入力（範囲外の値（操作時間 -1））は、項目ごとのエラーで拒否する              | items={operationMinutes: -1}                                    | 400・VALIDATION_ERROR・fields に `items.operationMinutes`   |
| I-management-manual-entry-create-012 | 不正な入力（数値でない値）は、項目ごとのエラーで拒否する                           | items={operationMinutes: '5'}（文字列）                         | 400・VALIDATION_ERROR・fields に `items.operationMinutes`   |
| I-management-manual-entry-create-013 | 不正な入力（備考が長すぎる）は、項目ごとのエラーで拒否する                         | note='あ' × 2001 文字                                           | 400・VALIDATION_ERROR・fields に `note`                     |

| ID                   | テスト名                                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-management-manual-entry-create-014 | 計測日時の境界値: 計測日時ちょうど現在 + 5分（許容の境界）                               | 値: observedAt='2026-10-09T03:05:00.000Z'（固定の現在 03:00 + 5 分ちょうど）。操作: 既定の入力で `POST /manual-entries`。期待結果: 201（有効。境界の値）。                                                                                                                                                                                                                                                                                 |
| I-management-manual-entry-create-015 | 計測日時の境界値: 現在の時刻                                                             | 値: observedAt='2026-10-09T03:00:00.000Z'（現在の時刻）。操作: 同上。期待結果: 201。                                                                                                                                                                                                                                                                                                                                                       |
| I-management-manual-entry-create-016 | 満足度は 1〜5 の整数（境界値: 0 は不正、1 と 5 は正常、6 は不正）                        | 前提: HOUSE-T1・SATISFACTION・計測日時 02:00・9 観点の項目（`satisfactionItems`。既定は 4）のうち 'satisfaction.harvestSpeed' だけ値を変える。操作: 値を、0、6、1、5 の順に `POST /manual-entries`。期待結果: 0 は 400、6 は 400、1 は 201。5 は 409（同じ設備・項目・計測日時の 2 回目で、競合。コードのコメントにもある）。                                                                                                                                                                            |
| I-management-manual-entry-create-017 | 存在しない設備・削除済みの設備は 404                                                     | 前提: `withEquipment`。`DELETE /equipment/SENSOR-T1` で、センサーを削除済みにする。操作: equipmentId='NOPE-1' の入力を `POST /manual-entries`。削除済みの SENSOR-T1 に、category=ENVIRONMENT・items={temperatureCelsius: 20} を `POST /manual-entries`。期待結果: どちらも 404。                                                                                                                                                         |
| I-management-manual-entry-create-018 | 本文が JSON でない・必須項目がない場合は 400                                             | 前提: `withEquipment`。操作: 本文 {category: 'OPERABILITY'}（equipmentId などがない）を `POST /manual-entries`。期待結果: 400。fields の name に `equipmentId` を含む。（本文が JSON でない場合の確認は、コードにはない）                                                                                                                                                                              |
| I-management-manual-entry-create-019 | 保存・修正・削除のたびに、人手入力データ（生データ）を、農業情報基盤への連携キューに積む | 前提: `withEquipment`。操作: 入力を `POST` → `PUT /manual-entries/{entryId}`（items={operationMinutes: 9}）→ `DELETE /manual-entries/{entryId}`。連携キューから、2027-01-01 時点の期限の項目のうち、targetRef が `manual-entry#` で始まるものを集める。期待結果: 登録直後は 1 件で、その payload の observations が 3 件・すべて isDeleted=false。削除後は 3 件（登録・修正・削除）で、3 件目の observations は、すべて isDeleted=true。 |
| I-management-manual-entry-create-020 | 評価が失敗しても、入力の保存は成功する                                                   | 前提: `evaluateAffected` が reject する。操作: `POST /manual-entries`（既定の入力）。期待結果: 201。応答の viewpointStatuses が空配列。                                                                                                                                                                                                                                                                                                         |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-management-manual-entry-create-021 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） | 満足度の保存後に返す、関連観点のステータスは、満足度の既定の期間（30 日）で評価した値 |
| I-management-manual-entry-create-022 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） | 自動取り込みの項目（稼働情報の 4 項目・収穫数・1 果実あたりの収穫時間）を、手動で入力して保存できる。手動入力として保持し、境界値（1800 秒）も保存できる |
| I-management-manual-entry-create-023 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） > ステータスコード（文字列の項目）の手動入力（ステータスのカテゴリ） | 登録済みのコードを、手動で入力して保存できる。観測値は、文字列の値の手動入力として保持する |
| I-management-manual-entry-create-024 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） > ステータスコード（文字列の項目）の手動入力（ステータスのカテゴリ） | 登録のないコードは、項目のエラーで拒否する（何も保存しない） |
| I-management-manual-entry-create-025 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） > ステータスコード（文字列の項目）の手動入力（ステータスのカテゴリ） | 削除済みのコードは、入力できない（新規・修正とも）。数値・空の文字列も、拒否する |
| I-management-manual-entry-create-026 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） > ステータスコード（文字列の項目）の手動入力（ステータスのカテゴリ） | 修正で、別の登録済みのコードに変えられる。一覧・キーワード検索は、コードの文字列で引ける |
| I-management-manual-entry-create-027 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） > ステータスコード（文字列の項目）の手動入力（ステータスのカテゴリ） | 手動入力のコードは、評価に使われる（異常のコードを入力すると、ステータスの観点が「異常」になる） |
| I-management-manual-entry-create-028 | 手動入力の登録（UC-06、UC-07。POST /manual-entries） | 満足度は、9観点が揃わないと保存できない（一部の観点だけの入力は 400。何も保存しない） |

#### 変更履歴の内容（追加分）

| ID | テスト名 | 検証内容（前提・操作・期待結果） |
| -- | -- | -- |
| I-management-manual-entry-create-029 | 登録の変更履歴に、操作・対象・入力者と、登録後の内容を記録する（登録前は持たない） | 前提: `withEquipment`。操作: 既定の入力（note「履歴の確認」）を `POST /manual-entries` し、`GET /audit-logs?operation=CREATE`。期待結果: 1 件。targetType=manual-entry・targetId=応答の entryId・actor=test-user。after が entryId・equipmentId=ROBOT-T1・note=履歴の確認を含む。before は持たない。 |

## `tests/integration/management-manual-entry-manage.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/manual-entry/manual-entry-service.ts`（手動入力の修正・削除・一覧）
- `src/backend/application/audit/audit-service.ts`（変更履歴）
- 補助: `tests/support/test-context.ts`、`tests/support/builders.ts`、`tests/support/send.ts`、`tests/support/manual-entry-fixtures.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- 入力済みデータの管理（`GET`・`PUT`・`DELETE /manual-entries`）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- `entryBody` の既定（`tests/support/manual-entry-fixtures.ts`）: equipmentId=ROBOT-T1、category=OPERABILITY、observedAt=2026-10-09T02:00:00.000Z、items={operationStepCount:4, operationMinutes:8, operationErrorCount:0}。`createEntry` は、`POST /manual-entries` が 201 であることと、応答を `ManualEntrySaveResponseSchema` で解釈できることを確認して返す。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-18（入力済みデータの管理）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### 入力済みデータの管理（UC-18。GET・PUT・DELETE /manual-entries、GET /audit-logs）

前提の共通: `threeEntries` で 3 件登録する。first = ROBOT-T1・OPERABILITY・01:00・items={operationStepCount:4}・note「朝の作業」。second = ROBOT-T1・FAILURE・02:00・items={failureCount:1, recoveryMinutes:90}。third = HOUSE-T1・SATISFACTION・02:30・items=9 観点（`satisfactionItems`。既定は 4）のうち 'satisfaction.safety' だけ 3。一覧は `GET /manual-entries` + クエリで、200 と `ManualEntryListResponseSchema` に合うことを確認し、items のカテゴリの並びを比べる。

| ID                   | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                |
| -------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-manual-entry-manage-001 | 一覧は、計測日時の新しい順（既定）で返し、論理削除したものは含めない | 前提: 3 件登録し、second（FAILURE）を `DELETE`。操作: `GET /manual-entries`。期待結果: items のカテゴリが ['SATISFACTION', 'OPERABILITY']、nextCursor が null。 |

絞り込み（it.each。3 件登録済みの状態で `GET /manual-entries` + クエリ。期待結果は、items のカテゴリの並び（新しい順）が、表の値と一致）:

| ID                   | テスト名                                                 | 値（クエリ）                                                                                                    | 期待結果（カテゴリの並び）                               |
| -------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| I-management-manual-entry-manage-002 | 絞り込み: カテゴリ                                       | `?category=FAILURE`                                                                                             | ['FAILURE']                                              |
| I-management-manual-entry-manage-003 | 絞り込み: 設備（ハウス。配下も含める） | `?equipmentId=HOUSE-T1` | ['SATISFACTION', 'FAILURE', 'OPERABILITY']（ハウスを指定すると、配下のロボット・センサーの入力も含める） |
| I-management-manual-entry-manage-026 | 絞り込み: 設備（ロボット） | `?equipmentId=ROBOT-T1` | ['FAILURE', 'OPERABILITY'] |
| I-management-manual-entry-manage-004 | 絞り込み: 期間（開始）                                   | `?from=2026-10-09T02:00:00.000Z`                                                                                | ['SATISFACTION', 'FAILURE']                              |
| I-management-manual-entry-manage-005 | 絞り込み: 期間（終了）                                   | `?to=2026-10-09T01:30:00.000Z`                                                                                  | ['OPERABILITY']                                          |
| I-management-manual-entry-manage-006 | 絞り込み: 期間（開始と終了。両端を含む）                 | `?from=2026-10-09T01:00:00.000Z&to=2026-10-09T02:00:00.000Z`（境界の値が、ちょうど first と second の計測日時） | ['FAILURE', 'OPERABILITY']                               |
| I-management-manual-entry-manage-007 | 絞り込み: キーワード（備考）                             | `?q=朝の`                                                                                                       | ['OPERABILITY']                                          |
| I-management-manual-entry-manage-008 | 絞り込み: キーワード（項目名）                           | `?q=復旧に要`                                                                                                   | ['FAILURE']                                              |
| I-management-manual-entry-manage-009 | 絞り込み: キーワード（値と単位）                         | `?q=90分`                                                                                                       | ['FAILURE']                                              |
| I-management-manual-entry-manage-010 | 絞り込み: キーワード（入力者。大文字小文字を区別しない） | `?q=TEST-USER`（入力者は test-user）                                                                            | ['SATISFACTION', 'FAILURE', 'OPERABILITY']（3 件すべて） |
| I-management-manual-entry-manage-011 | 絞り込み: キーワード（設備名）                           | `?q=テストハウス`                                                                                               | ['SATISFACTION']                                         |
| I-management-manual-entry-manage-012 | 絞り込み: キーワード（カテゴリ名）                       | `?q=故障情報`                                                                                                   | ['FAILURE']                                              |
| I-management-manual-entry-manage-013 | 絞り込み: 該当なし                                       | `?q=zzzz`                                                                                                       | []（空）                                                 |

並べ替え（it.each。3 件登録済みの状態。期待結果は、items のカテゴリの並び）:

| ID                   | テスト名                                                 | 値（クエリ）                                                | 期待結果（カテゴリの並び）                                       |
| -------------------- | -------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------- |
| I-management-manual-entry-manage-014 | 並べ替え: 計測日時の昇順                                 | `?sort=observedAt&direction=asc`                            | ['OPERABILITY', 'FAILURE', 'SATISFACTION']                       |
| I-management-manual-entry-manage-015 | 並べ替え: カテゴリの昇順                                 | `?sort=category&direction=asc`                              | ['FAILURE', 'OPERABILITY', 'SATISFACTION']                       |
| I-management-manual-entry-manage-016 | 並べ替え: カテゴリの降順                                 | `?sort=category&direction=desc`                             | ['SATISFACTION', 'OPERABILITY', 'FAILURE']                       |
| I-management-manual-entry-manage-017 | 並べ替え: 入力者の昇順（同じ入力者は計測日時の新しい順） | `?sort=enteredBy&direction=asc`（入力者はすべて test-user） | ['SATISFACTION', 'FAILURE', 'OPERABILITY']（計測日時の新しい順） |

| ID                   | テスト名                                                                              | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-management-manual-entry-manage-018 | ページ分割: limit ごとに nextCursor を返し、最後のページは null。不正なカーソルは 400 | 前提: 3 件登録。操作: `GET /manual-entries?limit=2`、その nextCursor を付けて `?limit=2&cursor=...`、`?cursor=bad`。期待結果: 1 ページ目は 2 件で nextCursor が null でない。2 ページ目は 1 件で nextCursor が null。`cursor=bad` は 400。                                                                                                                                                                                                                                                                                                                                                                                                             |
| I-management-manual-entry-manage-019 | 修正すると、観測値も修正後の内容になり、評価を更新し、変更履歴に前後を残す            | 前提: ROBOT-T1・OPERABILITY・02:00・items={operationStepCount:12} を登録。操作: `PUT /manual-entries/{entryId}`（observedAt=01:30・items={operationMinutes:8}・note「訂正」）、`GET /audit-logs?operation=UPDATE`。期待結果: 200。entry が entryId 同じ・enteredBy=test-user・note=訂正・createdAt が登録時と同じ。ROBOT-T1 の観測値の itemKey が ['operationMinutes'] だけ（修正前の operationStepCount は残らない）。変更履歴の UPDATE が 1 件で、targetType=manual-entry・targetId=entryId・actor=test-user。before に items.operationStepCount=12、after に items.operationMinutes=8。（評価の更新の確認はない） |
| I-management-manual-entry-manage-020 | 同じ内容のまま修正しても、自分自身とは競合しない。他の入力と重なる修正は 409          | 前提: first（02:00・operationMinutes=5）と、別の入力（01:00・operationMinutes=7）を登録。操作: first を、同じ計測日時 02:00・operationMinutes=6 で `PUT`。first を、計測日時 01:00・operationMinutes=6 に `PUT`（別の入力と、設備・項目・計測日時が重なる）。期待結果: 前者は 200（自分自身とは競合しない）。後者は 409 で、fields の name に `items.operationMinutes` を含む。                                                                                                                                                                                                                                                                        |
| I-management-manual-entry-manage-021 | 修正の入力が不正なら 400。存在しない・削除済みの入力の修正・削除は 404                | 前提: 入力を 1 件登録し、`DELETE` で削除済みにする。操作: 削除済みの入力を、items={} （不正）で `PUT`。削除済みの入力を、正しい入力で `PUT`。削除済みの入力を再度 `DELETE`。`DELETE /manual-entries/none`。期待結果: 4 つとも 404（コードのコメント: 削除済みは、検証より先に、存在を確認する。つまり、不正な入力でも 400 ではなく 404）。                                                                                                                                                                                                                                                                                                             |
| I-management-manual-entry-manage-022 | 修正の入力が不正なら（存在する入力の場合）400、設備が存在しなければ 404               | 前提: 入力を 1 件登録（削除しない）。操作: items={operationMinutes: -5} で `PUT`。equipmentId='NOPE-1' で `PUT`。期待結果: 前者は 400、後者は 404。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| I-management-manual-entry-manage-023 | 削除すると、観測値も集計から外れ、評価を更新し、変更履歴に削除前の内容を残す          | 前提: ROBOT-T1・OPERABILITY・items={operationStepCount:12, operationMinutes:35} を登録。操作: `DELETE /manual-entries/{entryId}`、`GET /audit-logs?operation=DELETE`、`GET /dashboard`。期待結果: 200。応答の entry が entryId 同じ・isDeleted=true、evaluation=DONE、viewpointStatuses に viewpointId=operability・status=UNKNOWN が含まれる。ROBOT-T1 の評価用の観測値が空配列。変更履歴の先頭の before に entryId があり、after は undefined。ダッシュボードの operability の status が UNKNOWN（評価の更新後、データなしになる）。                                                                                                                                                                                                                                                         |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-management-manual-entry-manage-024 | 入力済みデータの管理（UC-18。GET・PUT・DELETE /manual-entries、GET /audit-logs） | 満足度の修正も、9観点が揃った状態を保つ（一部の観点だけにする修正は 400。元の入力は変わらない） |
| I-management-manual-entry-manage-025 | 入力済みデータの管理（UC-18。GET・PUT・DELETE /manual-entries、GET /audit-logs） | 既存の、一部の観点だけの満足度の入力は、そのまま残る。修正するときは、9観点を揃える |

## `tests/integration/management-audit-log.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/audit/audit-service.ts`（変更履歴）
- `src/backend/application/manual-entry/manual-entry-service.ts`（変更履歴を残す元の操作）、`status-code-service.ts`（ステータスコードの変更）
- 補助: `tests/support/test-context.ts`、`tests/support/send.ts`、`tests/support/manual-entry-fixtures.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- 変更履歴（`GET /audit-logs`）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `entryBody` の既定（`tests/support/manual-entry-fixtures.ts`）: equipmentId=ROBOT-T1、category=OPERABILITY、observedAt=2026-10-09T02:00:00.000Z、items={operationStepCount:4, operationMinutes:8, operationErrorCount:0}。`createEntry` は、`POST /manual-entries` が 201 であることと、応答を `ManualEntrySaveResponseSchema` で解釈できることを確認して返す。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-18（変更履歴）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### 変更履歴（GET /audit-logs）

共通の前提: `prepareLogs`。固定の現在 03:00 に、手動入力の登録（CREATE）。1 分進めて `PUT`（UPDATE。03:01）。1 分進めて `DELETE`（DELETE。03:02）。1 分進めて `PUT /status-codes/STANDBY`（UPDATE。03:03。対象の種類は status-code）。合計 4 件。

絞り込み（it.each。`prepareLogs` の 4 件に、`GET /audit-logs` + クエリ。期待結果は、items の件数）:

| ID | テスト名 | 値（クエリ） | 期待結果（件数） |
| -- | -- | -- | -- |
| I-management-audit-log-004 | 絞り込み: 操作種別 | `?operation=CREATE` | 1 |
| I-management-audit-log-005 | 絞り込み: 変更者 | `?actor=test-user` | 4 |
| I-management-audit-log-006 | 絞り込み: 変更者（該当なし） | `?actor=other-user` | 0 |
| I-management-audit-log-007 | 絞り込み: 対象の種類 | `?targetType=status-code` | 1 |
| I-management-audit-log-008 | 絞り込み: 期間（開始） | `?from=2026-10-09T03:02:00.000Z` | 2 |
| I-management-audit-log-009 | 絞り込み: 期間（終了） | `?to=2026-10-09T03:01:00.000Z` | 2 |
| I-management-audit-log-010 | 絞り込み: ページ分割 | `?limit=3` | 3 |
| I-management-audit-log-011 | 絞り込み: 対象の ID | `?targetType=status-code&targetId=STANDBY` | 1 |
| I-management-audit-log-012 | 絞り込み: 対象の ID（該当なし） | `?targetType=status-code&targetId=NO-SUCH` | 0 |
| I-management-audit-log-013 | 絞り込み: 対象の ID（種類が違う） | `?targetType=criteria&targetId=STANDBY` | 0 |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-management-audit-log-001 | 変更履歴（GET /audit-logs） | 新しい順（既定）で返し、昇順にもできる |
| I-management-audit-log-002 | 変更履歴（GET /audit-logs） | 対象の種類と ID で、その入力の履歴（登録・編集・削除）だけを返す。別の入力の履歴は含めない（SC-07-10） |
| I-management-audit-log-003 | 変更履歴（GET /audit-logs） | 対象の ID は、種類を指定せずに単独でも絞り込める。ページ分割でも、対象の履歴だけを返す |

## `tests/integration/management-equipment.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/equipment/equipment-service.ts`（設備管理）
- `src/backend/application/evaluation/evaluation-service.ts`（評価の再計算）
- 補助: `tests/support/test-context.ts`、`tests/support/builders.ts`、`tests/support/send.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- 設備管理（`POST`・`PUT`・`DELETE /equipment`）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- 「評価が失敗しても、…の保存は成功する」系のテストは、`context.container.evaluationService.evaluateAll` を、Error('評価の失敗') で reject する関数に差し替える。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-12（設備管理）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### 設備管理（UC-12。POST・PUT・DELETE /equipment）

共通の前提: `NEW_FACILITY` = {equipmentId:'HOUSE-N1', equipmentType:'FACILITY', name:'新しいハウス'}。特に記載のないテストは `withEquipment`（HOUSE-T1・ROBOT-T1・SENSOR-T1。ROBOT-T1 の externalId は ROBOT-SAMPLE-01）を使う。

| ID                   | テスト名                                                       | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-equipment-001 | ハウス・ロボット・センサーを登録し、階層で返す。変更履歴に残す | 前提: `createTestContext`（設備なし）。操作: `POST /equipment` で、ハウス（HOUSE-N1）、ロボット（ROBOT-N1・名称「新しいロボット」・facilityId=HOUSE-N1・externalId=ROBOT-FILE-1）、センサー（SENSOR-N1・名称「新しいセンサー」・facilityId=HOUSE-N1）を順に登録し、`GET /equipment`、`GET /audit-logs?targetType=equipment`。期待結果: 3 件とも 201。ロボットの応答が `EquipmentSchema` に合う。一覧の facilities が 1 件で、その children の名称が ['新しいロボット', '新しいセンサー']。変更履歴が 3 件。 |

不正な登録（it.each。`withEquipment` の状態で `POST /equipment`。期待結果は、表のステータスコードで、`error.fields` の name に「期待する項目名」を含む）:

| ID                   | テスト名                                                   | 値（ケース）                                                                                                     | 期待結果                     |
| -------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| I-management-equipment-002 | 不正な登録（設備IDが重複）は拒否する                       | NEW_FACILITY の equipmentId='HOUSE-T1'（既存と同じ）                                                             | 409・fields に `equipmentId` |
| I-management-equipment-003 | 不正な登録（設備IDの形式が不正）は拒否する                 | NEW_FACILITY の equipmentId='bad id!'                                                                            | 400・fields に `equipmentId` |
| I-management-equipment-004 | 不正な登録（名称が空）は拒否する                           | NEW_FACILITY の name=' '（空白のみ）                                                                             | 400・fields に `name`        |
| I-management-equipment-005 | 不正な登録（名称が長すぎる）は拒否する                     | NEW_FACILITY の name='あ' × 201 文字                                                                             | 400・fields に `name`        |
| I-management-equipment-006 | 不正な登録（ロボットに親のハウスがない）は拒否する         | {equipmentId:'R-1', equipmentType:'ROBOT', name:'ロボット'}（facilityId なし）                                   | 400・fields に `facilityId`  |
| I-management-equipment-007 | 不正な登録（ハウスに親がある）は拒否する                   | NEW_FACILITY に facilityId='HOUSE-T1' を付ける                                                                   | 400・fields に `facilityId`  |
| I-management-equipment-008 | 不正な登録（親のハウスが存在しない）は拒否する             | ROBOT・facilityId='NONE-1'                                                                                       | 400・fields に `facilityId`  |
| I-management-equipment-009 | 不正な登録（親がハウスではない）は拒否する                 | ROBOT・facilityId='ROBOT-T1'（ロボットを親に指定）                                                               | 400・fields に `facilityId`  |
| I-management-equipment-010 | 不正な登録（データ上の識別子が重複（同じ種別））は拒否する | {equipmentId:'R-2', ROBOT, facilityId:'HOUSE-T1', externalId:'ROBOT-SAMPLE-01'}（既存ロボットと同じ externalId） | 409・fields に `externalId`  |

| ID                   | テスト名                                                                                     | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-management-equipment-011 | 削除済みの設備と同じ設備IDも、重複として拒否する。データ上の識別子は、別の種別なら重複しない | 前提: `withEquipment`。`DELETE /equipment/SENSOR-T1` で削除済みにする。操作: 同じ設備 ID（SENSOR-T1・SENSOR・facilityId=HOUSE-T1）を `POST`。別の設備 ID（SENSOR-N9・SENSOR）に、ロボットの externalId='ROBOT-SAMPLE-01' を付けて `POST`。期待結果: 前者は 409、後者（種別が違えば externalId は重複しない）は 201。                                                                                                                                                                                                                                                                           |
| I-management-equipment-012 | 名称・データ上の識別子・親のハウスを変更できる。設備IDと種別は変更できない                   | 前提: `withEquipment` に HOUSE-N1 を `POST`。操作: `PUT /equipment/ROBOT-T1`（name='移したロボット'・facilityId='HOUSE-N1'・externalId='ROBOT-FILE-2'）、`PUT /equipment/HOUSE-T1`（name='新名称'）、`PUT /equipment/SENSOR-T1`（name='センサー改' だけ）。期待結果: 前 2 つは 200。ロボットの応答が equipmentId=ROBOT-T1・equipmentType=ROBOT・facilityId=HOUSE-N1・externalId=ROBOT-FILE-2。センサーの応答が name=センサー改・facilityId=HOUSE-T1（親は据え置き）で、externalId は undefined。（`PUT` の本文に equipmentId・equipmentType は含めていない） |

変更の検証（it.each。`withEquipment` の状態で `PUT`。期待結果はステータスコードのみ）:

| ID                   | テスト名                                                   | 値（ケース）                                                                                         | 期待結果 |
| -------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------- |
| I-management-equipment-013 | 変更の検証（名称が空）                                     | `PUT /equipment/ROBOT-T1` {name:''}                                                                  | 400      |
| I-management-equipment-014 | 変更の検証（ハウスに親を指定）                             | `PUT /equipment/HOUSE-T1` {name:'x', facilityId:'HOUSE-T1'}                                          | 400      |
| I-management-equipment-015 | 変更の検証（親が存在しない）                               | `PUT /equipment/ROBOT-T1` {name:'x', facilityId:'NONE-1'}                                            | 400      |
| I-management-equipment-016 | 変更の検証（自分自身と同じデータ上の識別子（重複しない）） | `PUT /equipment/ROBOT-T1` {name:'x', externalId:'ROBOT-SAMPLE-01'}（自分の現在の externalId と同じ） | 200      |
| I-management-equipment-017 | 変更の検証（存在しない設備）                               | `PUT /equipment/NONE-1` {name:'x'}                                                                   | 404      |

| ID                   | テスト名                                                                                   | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-equipment-018 | 他の設備と同じデータ上の識別子には変更できない                                             | 前提: `withEquipment` に、ロボット R-2（facilityId=HOUSE-T1・externalId=ROBOT-FILE-9）を `POST`。操作: `PUT /equipment/ROBOT-T1`（name='x'・externalId='ROBOT-FILE-9'）。期待結果: 409。                                                                                                                                                                                                                                                                                                                 |
| I-management-equipment-019 | ロボットを削除すると（論理削除）、一覧から外れ、ハウスの評価の対象から外れる。データは残る | 前提: `withEquipment`。観測値 1 件（itemKey=operationStepCount・value=12。`observation` の既定の設備）を保存し、`evaluateAll('DEV')`。操作: `DELETE /equipment/ROBOT-T1`、`GET /equipment`、`GET /dashboard?equipmentId=ROBOT-T1`。期待結果: 200。リポジトリの ROBOT-T1 が isDeleted=true で残る。一覧の facilities[0].children が 1 件（センサーのみ）。`/dashboard?equipmentId=ROBOT-T1` が 404。（ハウスの評価結果そのものの確認、観測値が残ることの確認はない） |
| I-management-equipment-020 | ハウスを削除すると、配下のロボット・センサーも削除する                                     | 前提: `withEquipment`。操作: `DELETE /equipment/HOUSE-T1`、`GET /equipment`、`GET /audit-logs?operation=DELETE`。期待結果: 200。一覧が {facilities: []}。DELETE の変更履歴が 3 件（ハウス・ロボット・センサー）。                                                                                                                                                                                                                                                                                        |
| I-management-equipment-021 | 存在しない・削除済みの設備の削除は 404                                                     | 前提: `withEquipment`、SENSOR-T1 を `DELETE` 済み。操作: 削除済みの SENSOR-T1 の `DELETE`、存在しない NONE-1 の `DELETE`。期待結果: どちらも 404。                                                                                                                                                                                                                                                                                                                                                       |
| I-management-equipment-022 | 評価が失敗しても、設備の保存は成功する                                                     | 前提: `createTestContext`。`evaluateAll` を、Error('評価の失敗') で reject する関数に差し替える。操作: NEW_FACILITY を `POST /equipment`。期待結果: 201。                                                                                                                                                                                                                                                                                                                                                |

#### 変更履歴の内容（追加分）

| ID | テスト名 | 検証内容（前提・操作・期待結果） |
| -- | -- | -- |
| I-management-equipment-023 | 登録の変更履歴に、操作・対象・変更者と、登録後の内容（登録前は持たない）を記録する | 前提: `createTestContext`。操作: `NEW_FACILITY` を `POST /equipment` し、`GET /audit-logs?targetType=equipment`。期待結果: 1 件。operation=CREATE・targetType=equipment・targetId=HOUSE-N1・actor=test-user。after が equipmentId=HOUSE-N1・equipmentType=FACILITY・name=新しいハウス・isDeleted=false。before は持たない。 |
| I-management-equipment-024 | 変更の変更履歴に、変更前・変更後の内容を記録する | 前提: `withEquipment`。操作: `PUT /equipment/ROBOT-T1`（name=改名したロボット）し、`GET /audit-logs?targetType=equipment`。期待結果: 1 件。operation=UPDATE・targetId=ROBOT-T1・actor=test-user。before が name=テストロボット、after が name=改名したロボット（どちらも isDeleted=false）。 |
| I-management-equipment-025 | 削除の変更履歴は、削除する設備ごとに、削除前の内容を記録する（削除後の内容は持たない） | 前提: `withEquipment`。操作: `DELETE /equipment/HOUSE-T1` し、`GET /audit-logs?operation=DELETE&direction=asc`。期待結果: 3 件が、HOUSE-T1・ROBOT-T1・SENSOR-T1 の順（targetType=equipment・actor=test-user）。before は各設備の内容（isDeleted=false）。after は持たない。 |

## `tests/integration/management-status-code.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/equipment/status-code-service.ts`（ステータスコード管理）
- 補助: `tests/support/test-context.ts`、`tests/support/send.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- ステータスコード管理（`POST`・`PUT`・`DELETE /status-codes`）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- 「評価が失敗しても、…の保存は成功する」系のテストは、`context.container.evaluationService.evaluateAll` を、Error('評価の失敗') で reject する関数に差し替える。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-17（ステータスコード管理）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### ステータスコード（UC-17。POST・PUT・DELETE /status-codes）

共通の前提: `NEW_CODE` = {code:'CHARGING', name:'充電中', category:'NORMAL', description:'充電している'}。`createTestContext` の初期の定義は、FALLEN・HARVESTING・HARVEST_ERROR・LOW_BATTERY・RUNNING・RUNNING_ERROR・STANDBY・STOPPED の 8 件（I-management-status-code-001 の一覧の期待値から分かる）。

| ID                   | テスト名                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-status-code-001 | 登録・編集・削除（論理削除）ができ、コード値順の一覧に反映される | 操作: NEW_CODE を `POST /status-codes`、`PUT /status-codes/CHARGING`（name='充電待ち'・category='CAUTION'。description は指定しない）、`GET /status-codes`、`DELETE /status-codes/CHARGING`、`GET /status-codes`。期待結果: 登録は 201 で、応答が `StatusCodeDefinitionSchema` に合い、code=CHARGING・description=充電している。編集は 200 で、応答の description が undefined（指定しないと空になる）。一覧のコード値の並びが ['CHARGING', 'FALLEN', 'HARVESTING', 'HARVEST_ERROR', 'LOW_BATTERY', 'RUNNING', 'RUNNING_ERROR', 'STANDBY', 'STOPPED']（コード値順）で、先頭の name が「充電待ち」。削除は 200 で、削除後の一覧に CHARGING がない。 |

不正な登録（it.each。`createTestContext` の状態で `POST /status-codes`。期待結果は、表のステータスコードで、`error.fields` の name に「期待する項目名」を含む）:

| ID                   | テスト名                                                 | 値（ケース）                       | 期待結果                     |
| -------------------- | -------------------------------------------------------- | ---------------------------------- | ---------------------------- |
| I-management-status-code-002 | 不正な登録（コード値が重複）は拒否する                   | NEW_CODE の code='STANDBY'（既存） | 409・fields に `code`        |
| I-management-status-code-003 | 不正な登録（コード値が小文字）は拒否する                 | code='charging'                    | 400・fields に `code`        |
| I-management-status-code-004 | 不正な登録（コード値が空）は拒否する                     | code=''                            | 400・fields に `code`        |
| I-management-status-code-005 | 不正な登録（名称が空）は拒否する                         | name=' '（空白のみ）               | 400・fields に `name`        |
| I-management-status-code-006 | 不正な登録（名称が長すぎる）は拒否する                   | name='あ' × 101 文字               | 400・fields に `name`        |
| I-management-status-code-007 | 不正な登録（カテゴリが不正（不明は選べない））は拒否する | category='UNKNOWN'                 | 400・fields に `category`    |
| I-management-status-code-008 | 不正な登録（説明が長すぎる）は拒否する                   | description='あ' × 501 文字        | 400・fields に `description` |

| ID                   | テスト名                                                                                               | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-status-code-009 | 削除済みのコード値を登録し直すと、削除を取り消して、定義を更新する                                     | 前提: `DELETE /status-codes/STOPPED` で削除済み。操作: {code:'STOPPED', name:'停止（再登録）', category:'ERROR'} を `POST`。期待結果: 201。リポジトリの STOPPED が name=停止（再登録）・category=ERROR・isDeleted=false。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| I-management-status-code-010 | 存在しない・削除済みの編集・削除は 404。編集の入力が不正なら 400                                       | 前提: STOPPED を削除済み。操作: `PUT /status-codes/NONE`（name='x'・category='NORMAL'）、削除済みの `PUT /status-codes/STOPPED`（同じ本文）、削除済みの `DELETE /status-codes/STOPPED`、`PUT /status-codes/STANDBY`（name=''・category='NORMAL'）。期待結果: 順に 404、404、404、400。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| I-management-status-code-011 | カテゴリを変更すると、観点の判定に反映される（待機中: 正常 → 異常で、収穫速度の「現在」が異常） | 前提: `withEquipment`。観測値 4 件（statusCode='STANDBY'、harvestOperatingHours=1、travelStoppedHours=0.02、harvestCount=100。`observation` の既定の設備）を保存し、`evaluateAll('DEV')`。`GET /dashboard` の viewpoints から viewpointId=harvestSpeed の status を取る関数を用意する。操作: `PUT /status-codes/STANDBY`（name='待機中'・category='ERROR'）の前後で status を取る。期待結果: 変更前は NORMAL、変更後は ERROR（評価の再計算を明示的に呼ばなくても反映される）。                                                                                                                                                                                                                                                                                                                                                          |
| I-management-status-code-012 | 評価が失敗しても、定義の保存は成功する                                                                 | 前提: `createTestContext`、`evaluateAll` が reject する。操作: NEW_CODE を `POST /status-codes`。期待結果: 201。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| I-management-status-code-013 | 登録・編集・削除は、変更履歴に、操作者・変更前後の定義を残す。入力が不正で保存しなかった操作は残さない | 前提: `createTestContext`。操作: CHARGING を `POST`、1 分進めて `PUT`（name='充電待ち'・category='CAUTION'）、1 分進めて `DELETE`。続けて、重複するコード（STANDBY）の `POST`（409 になる）と、存在しない NOT_DEFINED の `DELETE`（404 になる）。`GET /audit-logs?targetType=status-code&direction=asc`。期待結果: [operation, targetId, actor] が [CREATE, CHARGING, test-user]、[UPDATE, CHARGING, test-user]、[DELETE, CHARGING, test-user] の 3 件だけ。CREATE は before が undefined・after に name=充電中・category=NORMAL。UPDATE は before に name=充電中・category=NORMAL、after に name=充電待ち・category=CAUTION。DELETE は before に name=充電待ち・isDeleted=false、after が undefined。（`POST`・`DELETE` の失敗は、入力不正ではなく、重複と存在しないもの） |

## `tests/integration/management-criteria.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/evaluation/criteria-admin-service.ts`・`criteria-service.ts`（判断基準の編集・既定値へ戻す）、`evaluation-service.ts`（評価の再計算）
- 補助: `tests/support/test-context.ts`、`tests/support/send.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- 判断基準の編集（版つき更新と同時の更新を含む。`GET`・`PUT`・`POST reset /viewpoints/{id}/criteria`）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- 「評価が失敗しても、…の保存は成功する」系のテストは、`context.container.evaluationService.evaluateAll` を、Error('評価の失敗') で reject する関数に差し替える。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-19（判断基準の編集）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria）

共通の前提: 対象は観点 environmentalAdaptability（URL=`/viewpoints/environmentalAdaptability/criteria`）。`environment(overrides)` は 4 指標の範囲型の判断基準: temperatureCelsius（errorLower=0・normalLower=10・normalUpper=25・errorUpper=35。label='温度（変更後）'。overrides で上書き）、humidityPercent（30・40・80・90）、illuminanceLux（10000・20000・40000・50000）、co2Ppm（200・800・1000・3000）。`put`・`reset` は、直前に `GET` で取った ETag を If-Match に付けて送る（版つき更新）。

| ID                   | テスト名                                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-management-criteria-001 | 既定値を返し、変更すると変更済み（版・変更者つき）になり、すべての利用者の評価に使われる | 前提: `withEquipment`。SENSOR-T1 の temperatureCelsius=27 の観測値を保存し、`evaluateAll('DEV')`。操作: `GET`（変更前）、`PUT`（`environment({normalUpper: 28})`）、`GET /viewpoints/environmentalAdaptability?equipmentId=SENSOR-T1`、再度 `PUT`（`environment`）。期待結果: 変更前は isDefault=true・version='DEFAULT'。`PUT` は 200 で、isDefault=false・version='CUSTOM-1'・updatedBy=test-user・criteria[0].label='温度（変更後）'。観点の詳細は、selected.isCustomCriteria=true・status=NORMAL。2 回目の `PUT` の version が 'CUSTOM-2'。（利用者を切り替えての確認はない） |
| I-management-criteria-002 | 既定値へ戻すと、既定値の判定に戻り、変更履歴に残る                                       | 前提: `withEquipment`。`PUT`（`environment({normalUpper: 28})`）で変更済みにする。操作: `POST .../criteria/reset`、`GET /audit-logs?targetType=criteria`。期待結果: reset は 200 で、isDefault=true・version='DEFAULT'。変更履歴が 2 件（変更と戻し）で、先頭（新しい方）の after に isDefault=true。（戻した後の判定結果の確認はない）                                                                                                                                                                                                                                              |

不正な入力（it.each。`withEquipment` の状態で `PUT`（本文 {criteria}）。期待結果は、すべて、400、`error.fields` の name に「期待する項目名」を含む、かつ、その後の `GET` で isDefault=true のまま（保存されない））:

| ID                   | テスト名                                                   | 値（ケース）                                                                    | 期待結果                                                                 |
| -------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| I-management-criteria-003 | 不正な入力（範囲型の大小関係が逆転）は保存できない         | `environment({normalLower: 30})`（normalLower=30 が normalUpper=25 より大きい） | 400・fields に `criteria.0.thresholds`・isDefault=true のまま            |
| I-management-criteria-004 | 不正な入力（条件名が空）は保存できない                     | 1 件目の label=''                                                               | 400・fields に `criteria.0.label`・isDefault=true のまま                 |
| I-management-criteria-005 | 不正な入力（条件名が長すぎる）は保存できない               | 1 件目の label='あ' × 201 文字                                                  | 400・fields に `criteria.0.label`・isDefault=true のまま                 |
| I-management-criteria-006 | 不正な入力（数値でない閾値）は保存できない                 | 1 件目の thresholds.errorLower='a'（文字列）                                    | 400・fields に `criteria.0.thresholds.errorLower`・isDefault=true のまま |
| I-management-criteria-007 | 不正な入力（条件が空）は保存できない                       | criteria=[]                                                                     | 400・fields に `criteria`・isDefault=true のまま                         |
| I-management-criteria-008 | 不正な入力（編集できない指標（ステータス））は保存できない | 1 件だけで、indicator='status'                                                  | 400・fields に `criteria.0.indicator`・isDefault=true のまま             |
| I-management-criteria-009 | 不正な入力（指標の重複）は保存できない                     | 1 件目（temperatureCelsius）を 2 回 + 残り 3 件                                 | 400・fields に `criteria.1.indicator`・isDefault=true のまま             |
| I-management-criteria-010 | 不正な入力（指標の不足）は保存できない                     | 先頭の 3 指標だけ（co2Ppm がない）                                              | 400・fields に `criteria`・isDefault=true のまま                         |
| I-management-criteria-011 | 不正な入力（条件が21件）は保存できない                     | 1 件目と同じ条件 × 21 件（上限 20 件を超える）                                  | 400・fields に `criteria`・isDefault=true のまま                         |

| ID                   | テスト名                                                                | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-criteria-012 | 上限型・下限型の大小関係も検証する（収穫速度: 注意開始値 < 異常開始値） | 前提: `withEquipment`。観点 harvestSpeed の判断基準（kind='UPPER'。thresholds={cautionFrom, errorFrom}）。正しい入力 = travelStoppedRatePercent（5, 10）と averageSecondsPerFruit（60, 120）。操作: travelStoppedRatePercent を（cautionFrom=10, errorFrom=10）にして `PUT /viewpoints/harvestSpeed/criteria`、正しい入力で `PUT`。期待結果: 前者は 400、後者は 200。（確認しているのは、上限型（UPPER）で、注意開始値と異常開始値が同じ値の場合。下限型の確認はない） |
| I-management-criteria-013 | 存在しない観点は 404                                                    | 前提: `withEquipment`。操作: `GET /viewpoints/nothing/criteria`、`PUT /viewpoints/nothing/criteria`（本文 {}）、`POST /viewpoints/nothing/criteria/reset`。期待結果: すべて 404。                                                                                                                                                                                                                                                                                                                        |
| I-management-criteria-014 | 評価が失敗しても、判断基準の保存は成功する                              | 前提: `withEquipment`、`evaluateAll` が reject する。操作: `PUT`（`environment`）。期待結果: 200。                                                                                                                                                                                                                                                                                                                                                                                                     |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-management-criteria-015 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | GET は、判断基準の版を ETag に付ける。変わっていなければ、If-None-Match に 304 を返す |
| I-management-criteria-016 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | If-Match がない更新は 428（PRECONDITION_REQUIRED）。保存しない |
| I-management-criteria-017 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | 現在の版と一致しない If-Match の更新は 409（CONFLICT）。保存しない |
| I-management-criteria-018 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | 現在の版と一致する If-Match の更新は成功する。弱い比較の接頭辞（W/）つきでも一致とみなす |
| I-management-criteria-019 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | ワイルドカード（*）は、条件として受け付けない（版を確かめない更新はできない） |
| I-management-criteria-020 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | 更新すると、版（ETag）が変わる。同じ内容で更新し直しても、変わる |
| I-management-criteria-021 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | 既定値へ戻しても、版（ETag）が変わる |
| I-management-criteria-022 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | ほかの変更（保存済みの判断基準の書き換え）でも、版（ETag）が変わる |
| I-management-criteria-023 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | 2 人が同じ版を読み、先に保存すると、後の保存は 409。先の変更は、上書きされない |
| I-management-criteria-024 | 判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria） > 版つき更新（SC-13-1。ETag と If-Match） | 既定値へ戻す操作も、同じ扱い: If-Match がなければ 428、一致しなければ 409、一致すれば成功 |
| I-management-criteria-025 | 判断基準の同時の更新（UC-19。PUT・POST reset /viewpoints/{id}/criteria） | 2 人が同じ版で、同時に保存すると、片方だけが成功し（200）、もう片方は 409。更新が消えず、版は 1 つだけ進む |
| I-management-criteria-026 | 判断基準の同時の更新（UC-19。PUT・POST reset /viewpoints/{id}/criteria） | 2 人が同じ版で、同時に「既定値へ戻す」と保存をしても、片方だけが成功する |

#### 変更履歴の内容（追加分）

| ID | テスト名 | 検証内容（前提・操作・期待結果） |
| -- | -- | -- |
| I-management-criteria-027 | 変更履歴に、変更前・変更後の内容（版・変更者を含む）と、既定値へ戻した記録を残す | 前提: `withEquipment`。操作: 環境適応性の判断基準を更新（normalUpper=28）し、既定値へ戻して、`GET /audit-logs?targetType=criteria&direction=asc`。期待結果: 2 件とも operation=UPDATE・targetId=environmentalAdaptability・actor=test-user。1 件目は before が isDefault=true・version=DEFAULT、after が isDefault=false・version=CUSTOM-1・updatedBy=test-user。2 件目は before が isDefault=false・version=CUSTOM-1、after が isDefault=true・version=DEFAULT。 |

## `tests/integration/management-users.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/auth/user-service.ts`・`auth-service.ts`（ユーザー管理）
- 補助: `tests/support/test-context.ts`、`tests/support/send.ts`、`tests/support/auth.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- ユーザー管理（`GET`・`POST`・`PUT`・`DELETE /users`）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- ログインは `loginAs`（成功を前提に応答を返す）・`loginRaw`（生の応答を返す）（`tests/support/auth.ts`）。`markPasswordChanged` は、登録したユーザーを、パスワード変更済み（mustChangePassword=false）として扱う（`tests/support/test-context.ts`）。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-14（ユーザー管理）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### ユーザー管理（UC-14。GET・POST・PUT・DELETE /users）

共通の前提: `NEW_USER` = {userId:'worker-2', userName:'作業者2', password:'Dummy-Passw0rd-new', role:'general'}。ログインは `POST /api/v1/auth/login`（userId・password）。

| ID                   | テスト名                                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-users-001 | 一覧は、ロールの選択肢つきで、パスワードのハッシュを含めずに返す                 | 前提: `createTestContext`。操作: `GET /users`。期待結果: `UserListResponseSchema` に合う。items が 1 件で userId=test-user・role=admin、lastLoginAt が定義済み。roles が [{roleId:'admin', name:'管理者'}, {roleId:'general', name:'一般'}] と一致。応答の JSON 文字列に 'scrypt' を含まない。 |
| I-management-users-002 | 登録したユーザーは、そのパスワードでログインでき、変更履歴にパスワードを残さない | 前提: `createTestContext`。操作: NEW_USER を `POST /users`、NEW_USER の userId・password でログイン、`GET /audit-logs`。期待結果: 登録は 201、ログインは 200。変更履歴の JSON 文字列に、パスワード（Dummy-Passw0rd-new）も 'scrypt' も含まない。                  |

不正な登録（it.each。`createTestContext` の状態で `POST /users`。期待結果は、表のステータスコードで、`error.fields` の name に「期待する項目名」を含む）:

| ID                   | テスト名                                            | 値（ケース）                                             | 期待結果                  |
| -------------------- | --------------------------------------------------- | -------------------------------------------------------- | ------------------------- |
| I-management-users-003 | 不正な登録（ユーザーIDが重複）は拒否する            | userId='test-user'（既存）                               | 409・fields に `userId`   |
| I-management-users-004 | 不正な登録（ユーザーIDの形式が不正）は拒否する      | userId='bad id'（空白を含む）                            | 400・fields に `userId`   |
| I-management-users-005 | 不正な登録（ユーザー名が空）は拒否する              | userName=''                                              | 400・fields に `userName` |
| I-management-users-006 | 不正な登録（パスワードが7文字（境界値））は拒否する | password='Abcde1x'（7 文字。大文字・小文字・数字は含む） | 400・fields に `password` |
| I-management-users-007 | 不正な登録（パスワードに数字がない）は拒否する      | password='Abcdefghij'（10 文字）                         | 400・fields に `password` |
| I-management-users-008 | 不正な登録（パスワードに英大文字がない）は拒否する  | password='abcdefg1'（8 文字）                            | 400・fields に `password` |
| I-management-users-009 | 不正な登録（パスワードに英小文字がない）は拒否する  | password='ABCDEFG1'（8 文字）                            | 400・fields に `password` |
| I-management-users-010 | 不正な登録（定義されていないロール）は拒否する      | role='boss'                                              | 400・fields に `role`     |

| ID                   | テスト名                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-management-users-011 | パスワードが8文字（境界値）なら登録できる                        | 前提: `createTestContext`。操作: NEW_USER の password='Abcdef1x'（8 文字）で `POST /users`。期待結果: 201。                                                                                                                                                                                                                                                                                                                                                                                                                              |
| I-management-users-012 | ユーザー名・ロールを変更でき、パスワードは指定したときだけ変わる | 前提: 環境変数 ROLE_DEFINITIONS_JSON で、admin（権限 user:manage）・general・viewer（権限なし）の 3 ロールを定義。NEW_USER を `POST`。操作: `PUT /users/worker-2`（userName='改名'・role='viewer'。パスワードなし）、続けて `PUT`（同じ + password='Dummy-Passw0rd-changed'）。その後、旧パスワードと新パスワードでログイン。期待結果: 2 回の `PUT` とも 200。旧パスワード（Dummy-Passw0rd-new）のログインは 401、新パスワードのログインは 200。（パスワードなしの 1 回目の直後には、ログインを確認していない） |

変更の検証（it.each。`createTestContext` に NEW_USER を `POST` した状態で `PUT /users/worker-2`。期待結果はステータスコードのみ）:

| ID                   | テスト名                                   | 値（ケース）                                    | 期待結果 |
| -------------------- | ------------------------------------------ | ----------------------------------------------- | -------- |
| I-management-users-013 | 変更の検証（ユーザー名が空）               | {userName:'', role:'general'}                    | 400      |
| I-management-users-014 | 変更の検証（定義されていないロール）       | {userName:'x', role:'boss'}                     | 400      |
| I-management-users-015 | 変更の検証（パスワードが条件を満たさない） | {userName:'x', role:'general', password:'short'} | 400      |

| ID                   | テスト名                                                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-management-users-016 | 削除したユーザーは、次のリクエストから使えない。自分自身は削除できない。存在しなければ 404           | 前提: `createTestContext`。NEW_USER を `POST` し、ログインして、そのトークン（otherToken）を取得。操作: `DELETE /users/test-user`（自分自身）、`DELETE /users/worker-2`、同じ `DELETE` をもう一度、otherToken で `GET /equipment`、`PUT /users/nobody`。期待結果: 順に 409、204、404、401（削除後のトークンは使えない）、404。                                                                                                                                                                                                                                                                             |
| I-management-users-017 | 登録・変更・削除は、変更履歴に、変更したユーザーとともに残り、パスワード（平文・ハッシュ）は残らない | 前提: `createTestContext`。操作: NEW_USER（password='Dummy-Passw0rd-audit'）を `POST`、`PUT`（userName='改名'・role='general'・password='Dummy-Passw0rd-audit2'）、`DELETE`。`GET /audit-logs?targetType=user`。期待結果: operation の集合が CREATE・DELETE・UPDATE（並べ替えて比較）。すべての項目が targetType=user・targetId=worker-2・actor=test-user。UPDATE の before が {userId:'worker-2', userName:'作業者2', role:'general'} と完全一致、after が {userId:'worker-2', userName:'改名', role:'general'} と完全一致。履歴全体の JSON 文字列に 'Dummy-Passw0rd'・'scrypt'・'passwordHash' を含まない。 |
| I-management-users-018 | ロールを変更すると、そのユーザーの発行済みのトークンにも、次のリクエストから、新しい権限が適用される | 前提: 環境変数 ROLE_DEFINITIONS_JSON で、admin（user:manage）・general・viewer（権限なし）を定義。NEW_USER（role=admin）を `POST` し、`markPasswordChanged` で変更済みにして、ログインしてトークンを取得。操作: そのトークンで `GET /users`（変更前）、`PUT /users/worker-2`（role='viewer'）、同じトークンで `GET /users`（変更後）。期待結果: 変更前は 200、変更後は 403。                                                                                                                                                                                                                                                                                     |

## `tests/integration/management-ingestion-settings.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/ingestion/ingestion-service.ts`・`ingestion-settings.ts`・`ingestion-admin-service.ts`（取り込み設定・接続テスト・即時取得・ログ）、`src/backend/application/federation/federation-service.ts`（連携キューと連携ログ）
- 補助: `tests/support/test-context.ts`、`tests/support/builders.ts`、`tests/support/send.ts`、`tests/support/http-test-files.ts`、`tests/fixtures/file-server/`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- 取り込みの設定・接続テスト・即時取得・ログの APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-15・UC-16（取り込み・ログ）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### 取り込み（UC-15、UC-16）

共通の前提: `settings(context)` は `GET /ingestion/settings` を `IngestionSettingsResponseSchema` で解釈して返す。取り込み元は robot と environment-sensor。`withHttpFiles()` は、`withEquipment` に加えて、HTTP のテスト用ファイルサーバーを立て、設備ごとの接続をそれにする（環境変数 HTTP_FILE_SOURCE_ALLOW_PRIVATE=true）。`context.files.placeFixture(取り込み元, フィクスチャのパス)` は合成データのフィクスチャを、`placeFile(取り込み元, 名前, 内容)` は任意の内容のファイルを、HTTP のテスト用ファイルサーバーに置く。どちらも、その取り込み元の種別の設備（複数あれば設備 ID の昇順で最初）のファイルのパスを `/<取り込み元>/<名前>` にする（1 設備 = 1 ファイル）。`context.files.faults` は、ファイルサーバーの障害の設定。`placeNewRobotData`・`placeNewSensorData` は、timestamp=2026-10-09T01:00:00Z のまま値（harvestCount・temperature）だけを変えたファイル（robot.json・sensor.json）を置く（取り込みログは、新しいデータがあった実行だけ残るため）。

| ID                   | テスト名                                                                                     | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-ingestion-settings-001 | 取り込み元の設定と状況（解釈に使う仕様の版・状態、最終の取得）を返す。認証情報の値は含めない | 前提: `withHttpFiles`。robot に `robot/robot-sample-001.json` を置き、`POST /ingestion/robot/run` で取り込む。操作: `GET /ingestion/settings`。期待結果: sources の sourceId が ['robot', 'environment-sensor']。robot が isRunning=false・formatProfile={versionLabel:'robot-json@1.0.0(CONFIRMED)', status:'CONFIRMED'}・lastStartedAt と lastSuccessAt が TEST_NOW の ISO 文字列。environment-sensor は lastStartedAt=null・lastSuccessAt=null。（「認証情報の値は含めない」ことの確認はコードにない） |

設備ごとの取り込みの設定（`PUT /ingestion/equipment/{equipmentId}/settings`。ADR-0031）が不正（it.each。`withEquipment` で、`ROBOT_ID` に、表の本文を送る。期待結果は、すべて、400、`error.fields` の name に「期待する項目名」を含む）:

| ID                   | テスト名                                                | 値（ケース）                                         | 期待結果                              |
| -------------------- | ------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------- |
| I-management-ingestion-settings-002 | 設備ごとの取り込みの設定: 自動取り込みの指定がない は、保存しない（400） | `{ sourceFilePath: '/robots/x.json' }`               | 400・fields に `autoIngestEnabled`    |
| I-management-ingestion-settings-003 | 設備ごとの取り込みの設定: 取得間隔が候補にない は、保存しない（400）     | `{ intervalMinutes: 7, autoIngestEnabled: true }`    | 400・fields に `intervalMinutes`      |

| ID                   | テスト名                                                                                                     | 検証内容（前提・操作・期待結果）                                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-ingestion-settings-004 | 即時取得（設備を指定）: 本文の equipmentId の設備だけを取り込む。本文なしと空の本文は、取り込み元全体。見つからない設備は 404、種別が違う設備は 400（項目 equipmentId）、不正な本文は 400 | 前提: `withHttpFiles`。robot に `robot/robot-sample-001.json` を置く。操作: `POST /ingestion/robot/run` に、本文 {equipmentId:'NO-SUCH'}、{equipmentId: SENSOR_ID}、{equipmentId: FACILITY_ID}、{equipmentId: 1}、{} を順に送る。期待結果: 順に 404、400、400、400、202。種別が違う設備（SENSOR_ID）の応答の fields が name='equipmentId' の 1 件。（本文なしの場合は、この `it` では確認していない） |
| I-management-ingestion-settings-005 | 即時取得は、API の経路（短い通信の上限・再試行なし）の指定で、取り込みを実行する | 前提: `withHttpFiles`。`ingestionService.runSource` を `vi.spyOn` で監視する。操作: `POST /ingestion/robot/run`。期待結果: `runSource` が、'robot' と route='manual' を含むオプションで呼ばれる。（短い通信の上限・再試行なしの値そのものは、この `it` では確認していない） |
| I-management-ingestion-settings-006 | 設備ごとの取り込みの設定: ハウスは、検証エラー（400）。存在しない設備は、404                                 | 前提: `withEquipment`。操作: ハウス（`FACILITY_ID`）と存在しない設備 ID に、`{ autoIngestEnabled: true }` を `PUT /ingestion/equipment/{id}/settings`。期待結果: ハウスは 400、存在しない設備は 404。 |
| I-management-ingestion-settings-007 | 設備ごとの取り込みの設定: ほかの設備と同じファイルパスは、保存しない（409）                                  | 前提: `withEquipment`。センサーに `/sensors/shared.json`（autoIngestEnabled=true）を設定する。操作: ロボットに同じパスを `PUT`。期待結果: 409。                                                                              |
| I-management-ingestion-settings-008 | 取り込みログは、取り込み元で絞り込め、新しい順に、ページ分割して返す                                       | 前提: `withHttpFiles`。操作: `placeNewRobotData`（harvestCount=1）で `POST /ingestion/robot/run`、1 分進め、`placeNewSensorData`（temperature=20）で environment-sensor を run、1 分進め、`placeNewRobotData`（harvestCount=2）で robot を run（計 3 回。毎回、新しいデータがある）。`GET /ingestion/logs`、`?sourceId=robot`、`?limit=2`。期待結果: 全体が 3 件。robot だけが sourceId の並び ['robot', 'robot']。`limit=2` は 2 件で、nextCursor が null でない。（「新しい順」の並びの確認は、この `it` にはない）                                                                                                            |
| I-management-ingestion-settings-009 | 連携の状況: 結果の記録（新しい順）と、連携キューの状態ごとの件数を返す                                     | 前提: `withHttpFiles`。robot に `robot/robot-sample-001.json` を置いて run。連携の障害（`container.dev.faults.federation`）を mode='DOWN' にして、ジョブ JB-03 を実行（保留になる）。mode='UP' に戻し、6 分進めて JB-03 を再実行（送信）。操作: `GET /federation/logs`。期待結果: items の result の並びが ['SENT', 'HELD']（新しい順）。queue.SENT が 0 より大きい。queue.HELD が 0。nextCursor が null。                                                                                                                                 |
| I-management-ingestion-settings-010 | 連携の状況: 農業情報基盤が受け付けない場合は「失敗」、停止中は「保留」を、キューの件数とともに返す         | 前提: `withHttpFiles`。robot に `robot/robot-sample-001.json` を置いて run。連携の障害を mode='REJECT' にして JB-03 を実行。操作: `GET /federation/logs`。期待結果: items の result が ['FAILED']。items[0].message が「農業情報基盤への連携に失敗しました」。queue.FAILED が 0 より大きく、queue.SENT が 0。（停止中の「保留」は、この `it` では確認していない）                                                                                                   |
| I-management-ingestion-settings-011 | 連携の状況: 結果の記録は、limit ごとにページ分割して、新しい順に返す                                       | 前提: `withHttpFiles`。robot に `robot/robot-sample-001.json` を置いて run。連携の障害を mode='DOWN' にし、721 分進めて JB-03 を実行することを 3 回繰り返す（記録が 3 件）。操作: `GET /federation/logs?limit=2`、その nextCursor を付けた `?limit=2&cursor=...`。期待結果: 1 ページ目は 2 件で、nextCursor が null でなく、items[0] の occurredAt が items[1] より新しい（`localeCompare` の結果が 1）。2 ページ目は 1 件で、nextCursor が null。2 ページ目の queue が 1 ページ目の queue と等しい。 |
| I-management-ingestion-settings-012 | 取り込みログ: 該当する取り込み元がなければ、空の一覧を返す。ページ分割は、取り込み元の絞り込みと併用できる | 前提: `withHttpFiles`。`placeNewRobotData`（harvestCount=1・2・3）で robot を run し、そのつど 1 分進める（3 回）。続けて `placeNewSensorData`（temperature=20）で environment-sensor を 1 回 run（計 4 件）。操作: `GET /ingestion/logs?sourceId=unknown`、`?sourceId=robot&limit=2`、その nextCursor を付けた `?sourceId=robot&limit=2&cursor=...`。期待結果: unknown は {items: [], nextCursor: null} と一致。1 ページ目は 2 件。2 ページ目は 1 件で、nextCursor が null。2 ページの全項目の sourceId の集合が {robot} だけ。                                                                |
| I-management-ingestion-settings-013 | 取り込みログ: 失敗した取り込みは、失敗の内容（内部情報なし）を記録して返す。成功は、失敗の内容を持たない   | 前提: `withHttpFiles`。robot に `robot/robot-sample-001.json` を置いて run（成功）。1 分進め、ファイルサーバーの障害を mode='DOWN' にして、robot を run（失敗）。操作: `GET /ingestion/logs`。期待結果: result の並びが ['FAILURE', 'SUCCESS']（新しい順）。失敗の errorMessage が「ファイルサーバーに接続できませんでした」と一致し、ホスト（127.0.0.1）・ポート・ファイルのパス（/robot/robot-sample-001.json）を含まない。成功の errorMessage が undefined で、recordCount が 7。                                                            |

ログの一覧のクエリが不正（it.each。`withEquipment` で `GET` する。期待結果は、すべて、ステータスコード 400、`error.code` が VALIDATION_ERROR）:

| ID                   | テスト名                                                           | 値（パス）                                        | 期待結果              |
| -------------------- | ------------------------------------------------------------------ | ------------------------------------------------- | --------------------- |
| I-management-ingestion-settings-014 | ログの一覧のクエリが不正（/ingestion/logs?limit=0）なら 400        | `/ingestion/logs?limit=0`（下限未満）             | 400・VALIDATION_ERROR |
| I-management-ingestion-settings-015 | ログの一覧のクエリが不正（/ingestion/logs?limit=101）なら 400      | `/ingestion/logs?limit=101`（上限 100 を超える）  | 400・VALIDATION_ERROR |
| I-management-ingestion-settings-016 | ログの一覧のクエリが不正（/ingestion/logs?cursor=%21%21）なら 400  | `/ingestion/logs?cursor=%21%21`（不正なカーソル） | 400・VALIDATION_ERROR |
| I-management-ingestion-settings-017 | ログの一覧のクエリが不正（/ingestion/logs?sourceId=）なら 400      | `/ingestion/logs?sourceId=`（sourceId が空）      | 400・VALIDATION_ERROR |
| I-management-ingestion-settings-018 | ログの一覧のクエリが不正（/federation/logs?limit=0）なら 400       | `/federation/logs?limit=0`                        | 400・VALIDATION_ERROR |
| I-management-ingestion-settings-019 | ログの一覧のクエリが不正（/federation/logs?limit=101）なら 400     | `/federation/logs?limit=101`                      | 400・VALIDATION_ERROR |
| I-management-ingestion-settings-020 | ログの一覧のクエリが不正（/federation/logs?cursor=%21%21）なら 400 | `/federation/logs?cursor=%21%21`                  | 400・VALIDATION_ERROR |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-management-ingestion-settings-021 | 取り込み（UC-15、UC-16） | ロボット・環境センサーの形式定義は、ともに「確定」（版 1.0.0）と返す |
| I-management-ingestion-settings-022 | 取り込み（UC-15、UC-16） | 最終の実行・最終の成功は、設備ごとの最終の実行から求める。ログに残らない空振りでも更新し、失敗では、最終の成功を更新しない |
| I-management-ingestion-settings-023 | 取り込み（UC-15、UC-16） | 設備ごとの取り込みの設定（ファイルパス・取得間隔・自動取り込み）を保存し、変更履歴に残す。取り込みの設定の応答に、設備ごとの値が出る |
| I-management-ingestion-settings-024 | 取り込み（UC-15、UC-16） | 取り込みの設定の応答に、取り込み元ごとの有効／無効（isEnabled）は、ない。設備は、省略のとき自動取り込みが有効 |
| I-management-ingestion-settings-025 | 取り込み（UC-15、UC-16） | 設備ごとの取り込みの設定は、省略した項目を、持たない・既定に戻す（置き換え）。名前・ハウスは、変えない |
| I-management-ingestion-settings-026 | 取り込み（UC-15、UC-16） | 接続テスト（設備ごと）: 接続できれば成功、ファイルサーバーが停止していれば、内部情報を含まない失敗を返す |
| I-management-ingestion-settings-027 | 取り込み（UC-15、UC-16） | 即時取得: 取り込んだ件数を返し、ログに記録する。同じファイルは、2回目は取り込まない（新しいデータがなければ、ログに残さない） |
| I-management-ingestion-settings-028 | 取り込み（UC-15、UC-16） > 取り込みログの絞り込み（設備・結果・期間。ADR-0016 の D-48） | 設備で絞り込むと、その設備のログと、その設備の取り込み元の、設備に結びつかないログ（接続の失敗）を返す |
| I-management-ingestion-settings-029 | 取り込み（UC-15、UC-16） > 取り込みログの絞り込み（設備・結果・期間。ADR-0016 の D-48） | 結果で絞り込める（成功／失敗）。期間（日時。両端を含む）でも、絞り込める。組み合わせられる |
| I-management-ingestion-settings-030 | 取り込み（UC-15、UC-16） > 取り込みログの絞り込み（設備・結果・期間。ADR-0016 の D-48） | 登録のない設備は、空の一覧（設備に結びつかないログも含めない）。条件が不正なら、400 |
| I-management-ingestion-settings-031 | 取り込み（UC-15、UC-16） > 取り込みログの絞り込み（設備・結果・期間。ADR-0016 の D-48） | 取り込みに、設備ごとの最終の実行（開始・結果・最後の成功・最後にデータが取れた日時）を含める。一度も実行していない設備は、なし |

#### 変更履歴の内容（追加分）

| ID | テスト名 | 検証内容（前提・操作・期待結果） |
| -- | -- | -- |
| I-management-ingestion-settings-032 | 設備ごとの取り込みの設定の変更履歴に、変更前・変更後の内容を記録する | 前提: `withEquipment`。操作: `PUT /ingestion/equipment/ROBOT-T1/settings`（sourceFilePath=/robots/changed.json・intervalMinutes=30・autoIngestEnabled=false）し、`GET /audit-logs?targetType=equipment`。期待結果: 1 件。operation=UPDATE・targetId=ROBOT-T1・actor=test-user。before が equipmentId=ROBOT-T1・name=テストロボット、after が sourceFilePath・intervalMinutes=30・autoIngestEnabled=false を含む。 |

## `tests/integration/management-push-subscription.test.ts`

### 対象のコード

- `src/backend/presentation/route-table.ts`・`create-app.ts`・`handlers.ts`・`manual-entry-handlers.ts`・`admin-handlers.ts`・`viewpoint-handlers.ts`（Hono アプリの API。`/api/v1` 配下のルートと認可）
- `src/backend/application/notification/push-subscription-service.ts`・`notification-service.ts`（Web Push の購読と通知の配信）
- 補助: `tests/support/test-context.ts`、`tests/support/send.ts`、`src/shared/schemas/*`（応答のスキーマ検証に使う）

### 概要

- Web Push の購読とテスト通知（`/push-subscription`）の APIを、Hono アプリに `app.request` で直接リクエストして検証する結合テスト。ファイル先頭のコメントのとおり、画面と同じ検証を共有するため、入力の同値分割（正常・各項目の不正・境界値）を網羅している。
- 共通の準備: `createTestContext` で、メモリ上のデータ、固定した時計（TEST_NOW = 2026-10-09T03:00:00Z）、連番の識別子、ログ出力なしのコンテナと Hono アプリを作る。初期ユーザーは test-user（ロール admin）。`withEquipment` は、これに加えて設備 3 件を保存する（ハウス HOUSE-T1、ロボット ROBOT-T1（外部の識別子 ROBOT-SAMPLE-01）、センサー SENSOR-T1（外部の識別子 SENSOR-SAMPLE-01））。設備が不要なテストは `createTestContext` だけを使う。
- リクエストは `send(context, メソッド, パス, 本文, トークン)`（`tests/support/send.ts`）。トークンを省略すると、test-user でログインして取得したトークンを、`Authorization: Bearer` で付ける。パスは `/api/v1` を除いた形で書く（以降の表のパスも同様）。
- `errorOf(response)` は、応答を `ErrorResponseSchema` で解釈して `error`（code・fields）を返す。項目ごとのエラーの検証は、`error.fields` の `name` に期待する項目名が含まれることで行う。
- `entryBody` の既定（`tests/support/manual-entry-fixtures.ts`）: equipmentId=ROBOT-T1、category=OPERABILITY、observedAt=2026-10-09T02:00:00.000Z、items={operationStepCount:4, operationMinutes:8, operationErrorCount:0}。`createEntry` は、`POST /manual-entries` が 201 であることと、応答を `ManualEntrySaveResponseSchema` で解釈できることを確認して返す。
- 以降の表の「テスト名」は、一覧の ID に対応する展開後の名前。it.each のケースは、ID ごとに 1 行で、入力の値と期待する応答（ステータスコード・エラーコード・項目名）を書く。

### 関連する UC

UC-23（Web Push の購読）。根拠: ファイル先頭のコメントと describe 名。

### テスト詳細

#### Web Push の購読（UC-23。POST /push-subscription/status・PUT・DELETE /push-subscription）

共通の前提: ENDPOINT='https://push.example.invalid/endpoint-1'。公開鍵ありの環境は、環境変数 WEB_PUSH_PUBLIC_KEY='dummy-web-push-public-key' を渡した `withEquipment`。

| ID                   | テスト名                                                                          | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-management-push-subscription-001 | 公開鍵が設定されていれば、購読・状態の確認・解除ができる                          | 前提: 公開鍵ありの `withEquipment`。操作: `POST /push-subscription/status`（購読前。本文なし）、`PUT /push-subscription`（endpoint=ENDPOINT）を 2 回、`POST /push-subscription/status`、`DELETE /push-subscription`（本文なし）、`POST /push-subscription/status`。期待結果: 購読前は {isAvailable:true, publicKey:'dummy-web-push-public-key', isSubscribed:false, isInvalidated:false} と一致。`PUT` は 2 回とも 204。購読後の isSubscribed=true。`DELETE` は 204。解除後の isSubscribed=false で、リポジトリの有効な購読（`listActive`）が 0 件。               |
| I-management-push-subscription-002 | 端末（endpoint）ごとに購読でき、endpoint を指定した解除は、その端末のみ           | 前提: 公開鍵ありの `withEquipment`。`PUT` で ENDPOINT と `ENDPOINT-2` を購読。操作: `POST /push-subscription/status`（本文 `{ endpoint }`）で、ENDPOINT・`ENDPOINT-3` の状態を確認、`DELETE /push-subscription`（endpoint=ENDPOINT）、ENDPOINT・`ENDPOINT-2` の状態を確認。期待結果: 購読直後の有効な購読が 2 件。ENDPOINT は isSubscribed=true、未購読の `ENDPOINT-3` は false。解除後は、ENDPOINT が false、`ENDPOINT-2` が true。残った有効な購読の endpoint が [`ENDPOINT-2`] だけ。 |
| I-management-push-subscription-003 | 旧 GET /push-subscription（宛先をクエリに載せる形）は廃止した。ルートがないものとして、404 を返す | 前提: 公開鍵ありの `withEquipment`。`PUT /push-subscription`（endpoint=ENDPOINT）で購読。操作: `GET /push-subscription?endpoint=...`。期待結果: 404。 |
| I-management-push-subscription-004 | POST /push-subscription/status は、宛先を本文で受けて、その端末の購読の有無を返す。宛先が不正なら 400 | 前提: 公開鍵ありの `withEquipment`。`PUT` で ENDPOINT を購読。操作: `POST /push-subscription/status`（本文 endpoint=ENDPOINT、`ENDPOINT-other`、`not a url`）。期待結果: ENDPOINT は 200 で isSubscribed=true、`ENDPOINT-other` は isSubscribed=false、`not a url` は 400。 |
| I-management-push-subscription-005 | 購読すると、通知の配信（JB-04）の対象になり、解除すると、配信されない             | 前提: 公開鍵ありの `withEquipment`。ENDPOINT を購読。操作: 注意・異常になる入力（items={operationStepCount:12, operationMinutes:35, operationErrorCount:2}）を `POST /manual-entries` し、ジョブ JB-04 を実行、`GET /notifications`。期待結果: 通知が 1 件以上。Web Push のモックの配信数（`webPush.delivered`）が、通知の件数と同じ。（解除した後に配信されないことの確認はコードにない）                                          |
| I-management-push-subscription-006 | 公開鍵が設定されていない環境では、利用できない旨を返し、購読を受け付けない（503） | 前提: 公開鍵なしの `withEquipment`。操作: `POST /push-subscription/status`、`PUT /push-subscription`（endpoint=ENDPOINT）。期待結果: 状態の応答が {isAvailable:false, publicKey:null, isSubscribed:false, isInvalidated:false} と一致。`PUT` は 503。                                                                                                                                                                                                                                              |

不正な購読（it.each。公開鍵ありの `withEquipment` で `PUT /push-subscription`。期待結果は、すべて 400）:

| ID                   | テスト名                                   | 値（ケース）                 | 期待結果 |
| -------------------- | ------------------------------------------ | ---------------------------- | -------- |
| I-management-push-subscription-007 | 不正な購読（endpoint が URL でない）は 400 | {endpoint:'not a url'}       | 400      |
| I-management-push-subscription-008 | 不正な購読（endpoint がない）は 400        | {}（本文は空のオブジェクト） | 400      |

不正なテスト通知（it.each。公開鍵ありの `withEquipment` で `POST /push-subscription/test`。期待結果は、すべて 400）:

| ID                                 | テスト名                                    | 値（ケース）                                                                                    | 期待結果 |
| ---------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------- |
| I-management-push-subscription-014 | 不正な入力（endpoint が URL でない）は 400  | {endpoint:'not a url'}                                                                          | 400      |
| I-management-push-subscription-015 | 不正な入力（endpoint がない）は 400         | {}（本文は空のオブジェクト）                                                                    | 400      |
| I-management-push-subscription-016 | 不正な入力（内部のアドレス）は 400          | {endpoint:'https://169.254.169.254/'}（内部のアドレス 169.254.169.254 への送信先は、拒否する） | 400      |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-management-push-subscription-009 | Web Push の購読（UC-23。POST /push-subscription/status・PUT・DELETE /push-subscription） | 購読が配信の結果で無効にされると、状態の応答の isInvalidated が true になる。もう一度購読すると false に戻る（SC-15-6） |
| I-management-push-subscription-010 | Web Push のテスト通知（UC-23。POST /push-subscription/test。SC-15-2） | この端末（購読）へだけ送り、204 を返す。通知の記録は作らず、通知の配信の記録にも含めない |
| I-management-push-subscription-011 | Web Push のテスト通知（UC-23。POST /push-subscription/test。SC-15-2） | 1 分に 1 回まで: 1 分以内の再送は 429（RATE_LIMITED。あと何秒かを示す）。1 分たてば、また送れる |
| I-management-push-subscription-012 | Web Push のテスト通知（UC-23。POST /push-subscription/test。SC-15-2） | この端末が有効でなければ 404。送らない |
| I-management-push-subscription-013 | Web Push のテスト通知（UC-23。POST /push-subscription/test。SC-15-2） | 配信サービスの停止は 503。購読が無効と返されたら 409（購読は無効になり、状態の isInvalidated が true） |

## `tests/integration/management-deferred-evaluation.test.ts`

### 概要

設備・ステータスコード・判断基準の登録・修正・削除の応答の前に、評価を再計算するかの設定 （`EVALUATION_ON_WRITE`。ADR-0014 の対象の拡張）の結合テスト。 `sync`（既定。ローカル・E2E）は、応答の前に全設備の評価を実行する。`deferred`（AWS の Lambda）は、評価せず、定期の評価（JB-02）が更新する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-management-deferred-evaluation-001 | 評価を、保存の応答の前に行う（EVALUATION_ON_WRITE=sync。既定） | 設備・ステータスコード・判断基準の登録・修正・削除・既定値へ戻す操作のたびに、全設備の評価を実行し、応答の評価の状態は DONE |
| I-management-deferred-evaluation-002 | 評価を、保存の応答の前に行わない（EVALUATION_ON_WRITE=deferred。AWS） | 設備・ステータスコード・判断基準の変更で、評価を実行しない。応答の評価の状態は DEFERRED。評価の結果は、増えない |
| I-management-deferred-evaluation-003 | 評価を、保存の応答の前に行わない（EVALUATION_ON_WRITE=deferred。AWS） | 変更そのもの（設備・ステータスコード・判断基準・変更履歴）は、これまでどおり、応答の前に保存される |
| I-management-deferred-evaluation-004 | 評価を、保存の応答の前に行わない（EVALUATION_ON_WRITE=deferred。AWS） | 定期の評価（JB-02。evaluateAll）が、変更を、評価に反映する |
| I-management-deferred-evaluation-005 | 評価を、保存の応答の前に行わない（EVALUATION_ON_WRITE=deferred。AWS） | 保存の検証に失敗したとき（重複など）は、従来どおりのエラーで、評価の状態は返さない |

## `tests/integration/manual-entry-atomic-write.test.ts`

### 概要

手動入力の保存・修正・削除の、書き込みの原子性（入力・観測値・連携キューの項目を、1 回の不可分な書き込みで保存する）と、一意キー（設備・項目・計測日時・手動入力）の競合（同時の保存で、片方だけが成功する）の結合テスト（POST・PUT・DELETE /manual-entries）。個別の書き込み（`manualEntries.save`・`observations.saveMany`・`federation.enqueue`）は、失敗させて、使われないことを確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-atomic-write-001 | 手動入力の書き込みの原子性 | 保存・修正・削除は、入力・観測値・連携キューを、個別に書かず、1 回の操作で書く |
| I-manual-entry-atomic-write-002 | 手動入力の書き込みの原子性 | 書き込みが失敗したら、入力・観測値・連携キューのどれも残さず、再送で保存できる |
| I-manual-entry-atomic-write-003 | 手動入力の書き込みの原子性 | 同じ設備・項目・計測日時の保存を同時に行うと、片方だけが成功し、もう片方は 409（CONFLICT）で、観測値は 1 組だけ |
| I-manual-entry-atomic-write-004 | 手動入力の書き込みの原子性 | 計測日時を変えない修正は、修正前の観測値と同じ一意キーを書き直しても成功する |
| I-manual-entry-atomic-write-005 | 手動入力の書き込みの原子性 | 修正の書き込みが失敗したら、元の入力・観測値・連携キューのまま変わらず、再送で修正できる |
| I-manual-entry-atomic-write-006 | 手動入力の書き込みの原子性 | 削除の書き込みが失敗したら、入力・観測値・連携キューは残り、再送で削除できる |

## `tests/integration/manual-entry-category-by-equipment.test.ts`

### 概要

手動入力の、対象の設備の種別ごとのカテゴリの制限の結合テスト。 - ハウス: 満足度情報だけ／ロボット: 環境情報・満足度情報以外／環境センサー: 環境情報だけ - 新しい入力と、対象かカテゴリを変える修正は、合わない組み合わせを 400（フィールド: category）で拒否する - 既存の入力（合わない組み合わせ）は、対象・カテゴリを変えない修正（備考だけの変更など）で、そのまま扱える

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-category-by-equipment-001 | 新しい入力: 対象の設備の種別に合うカテゴリだけ保存できる | 〈…〉: 合うカテゴリは、保存できる（201） |
| I-manual-entry-category-by-equipment-002 | 新しい入力: 対象の設備の種別に合うカテゴリだけ保存できる | 〈…〉（〈…〉）に、合わないカテゴリ 〈…〉 は、400（category）で拒否し、保存しない |
| I-manual-entry-category-by-equipment-003 | 修正: 既存の組み合わせは、そのまま修正できる | 対象・カテゴリを変えない修正（値・備考の変更）は、合わない組み合わせでも、保存できる |
| I-manual-entry-category-by-equipment-004 | 修正: 既存の組み合わせは、そのまま修正できる | カテゴリを、合わないものへ変える修正は、400（category）。対象を、合わないものへ変える修正も、400 |
| I-manual-entry-category-by-equipment-005 | 修正: 既存の組み合わせは、そのまま修正できる | 対象とカテゴリを、合う組み合わせへ変える修正は、保存できる |

## `tests/integration/manual-entry-cross-field.test.ts`

### 概要

手動入力の、項目間の制約の結合テスト（収穫成功回数は、収穫試行回数以下。果実損傷数と誤収穫数の合計は、収穫数以下）。新しい入力・修正とも、違反は 400（フィールド: `items.harvestSuccessCount`・`items.damagedFruitCount`）で拒否し、何も保存しない。同じ入力に、比べる値がすべてあるときだけ比べる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-cross-field-001 | 手動入力の項目間の制約: 収穫成功回数 ≤ 収穫試行回数 | 成功回数が試行回数より大きい入力は、400（items.harvestSuccessCount）で拒否し、保存しない |
| I-manual-entry-cross-field-002 | 手動入力の項目間の制約: 収穫成功回数 ≤ 収穫試行回数 | 成功回数が試行回数と同じ・以下なら、保存できる（201） |
| I-manual-entry-cross-field-003 | 手動入力の項目間の制約: 収穫成功回数 ≤ 収穫試行回数 | 片方だけの入力は、比べない（保存済みの値とも比べない） |
| I-manual-entry-cross-field-004 | 手動入力の項目間の制約: 収穫成功回数 ≤ 収穫試行回数 | 修正でも、同じ制約で拒否する（400） |
| I-manual-entry-cross-field-005 | 手動入力の項目間の制約: 果実損傷数 + 誤収穫数 ≤ 収穫数 | 合計が収穫数より大きい入力は、400（items.damagedFruitCount）で拒否し、保存しない |
| I-manual-entry-cross-field-006 | 手動入力の項目間の制約: 果実損傷数 + 誤収穫数 ≤ 収穫数 | 合計が収穫数以下なら保存できる（201）。3 つがそろわない入力は、比べない |
| I-manual-entry-cross-field-007 | 手動入力の項目間の制約: 果実損傷数 + 誤収穫数 ≤ 収穫数 | 修正でも、同じ制約で拒否する（400） |

## `tests/integration/manual-entry-deferred-evaluation.test.ts`

### 概要

手動入力の保存・修正・削除の応答の前に、評価を再計算するかの設定（`EVALUATION_ON_WRITE`。ADR-0014）の結合テスト。 `sync`（既定。ローカル・E2E）は、応答の前に、全期間を評価する。`deferred`（AWS の Lambda）は、応答の前に、「現在」（短期の評価）だけを 評価し、「期間の評価」（長期の評価）と、状態の変化の処理（通知・連携）は、定期の評価（JB-02）が行う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-deferred-evaluation-001 | 評価を、保存の応答の前に行う（EVALUATION_ON_WRITE=sync。既定） | 保存・修正・削除のたびに、影響する設備の評価を実行し、応答の評価の状態は DONE |
| I-manual-entry-deferred-evaluation-002 | 評価を、保存の応答の前に行う（EVALUATION_ON_WRITE=sync。既定） | 「現在」だけの評価（evaluateCurrent）は、呼ばない（全期間を評価するため） |
| I-manual-entry-deferred-evaluation-003 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | 保存・修正・削除で、「現在」だけを評価する（全期間の評価は、しない）。応答の評価の状態は CURRENT。保存するのは、短期の結果だけ |
| I-manual-entry-deferred-evaluation-004 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | 「現在」の評価に失敗したときは、入力の保存の結果には影響させず、応答の評価の状態は DEFERRED（定期の評価に任せる） |
| I-manual-entry-deferred-evaluation-005 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | 入力そのもの（手動入力・観測値・変更履歴）は、これまでどおり、保存される。保存・削除は、評価の有無に影響されない |
| I-manual-entry-deferred-evaluation-006 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | 関連する観点のステータスは、「現在」（いま評価した）と「期間の評価」（前回の評価。まだなければ null）を、別々に返す |
| I-manual-entry-deferred-evaluation-007 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | 「現在」を持たない観点（メンテナンス性）の入力は、「期間の評価」の前は、関連観点のステータスを含めない（評価の状態は、CURRENT） |
| I-manual-entry-deferred-evaluation-008 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | 削除の応答（DELETE。200）にも、評価の状態（CURRENT）と、関連観点のステータスを含める。応答は、共有のスキーマで読める |
| I-manual-entry-deferred-evaluation-009 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | 定期の評価（JB-02。evaluateAll）が、「期間の評価」（長期）と、状態の変化の処理を行う。「現在」は、保存の応答の前に評価済み |
| I-manual-entry-deferred-evaluation-010 | 「現在」（短期の評価）だけを、保存の応答の前に行う（EVALUATION_ON_WRITE=deferred。AWS） | API の応答に、evaluation（CURRENT）が含まれる。応答は、共有のスキーマで読める |

## `tests/integration/manual-entry-list-facility.test.ts`

### 概要

手動入力の一覧（GET /manual-entries）で、ハウスを指定したときの配下の扱いの結合テスト（SC-07-8）。 計測データ（SC-09）と同じく、ハウスを指定すると、そのハウスの配下のロボット・センサーの入力も含める。 ロボット・センサーを指定したときは、その設備の入力だけ。ほかのハウスの入力は、含めない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-list-facility-001 | 手動入力の一覧: 設備の絞り込み（SC-07-8） | ハウスを指定すると、そのハウスの配下のロボット・センサーの入力も含める。ほかのハウスの入力は含めない |
| I-manual-entry-list-facility-002 | 手動入力の一覧: 設備の絞り込み（SC-07-8） | ロボット・センサーを指定すると、その設備の入力だけ |
| I-manual-entry-list-facility-003 | 手動入力の一覧: 設備の絞り込み（SC-07-8） | ハウスの指定は、カテゴリ・キーワードの絞り込みと、あわせて使える |
| I-manual-entry-list-facility-004 | 手動入力の一覧: 設備の絞り込み（SC-07-8） | 設備の指定がなければ、全設備の入力 |

## `tests/integration/manual-entry-observed-at-normalize.test.ts`

### 概要

手動入力の計測日時（observedAt）の正規化の結合テスト。API に、小数秒のない日時（`…:00Z`）を渡しても、保存の入口でミリ秒つきの標準の形（`…:00.000Z`）にそろえ、同じ瞬間の自動取り込みの値との手動優先・一覧の並びが、表記の違いに左右されないことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-observed-at-normalize-001 | 手動入力 API: 計測日時の表記の正規化 | 小数秒のない計測日時は、ミリ秒つきの標準の形で保存する（応答の入力・観測値） |
| I-manual-entry-observed-at-normalize-002 | 手動入力 API: 計測日時の表記の正規化 | 修正でも、小数秒のない計測日時は、標準の形で保存する |
| I-manual-entry-observed-at-normalize-003 | 手動入力 API: 計測日時の表記の正規化 | 自動取り込みの同じ瞬間の値と、手動入力の観測値の計測日時が、同じ文字列になる（手動優先の判定の前提） |

## `tests/integration/manual-entry-old-observed-at.test.ts`

### 概要

古い計測日時（現在から 90 日より前）の、確認つき保存の結合テスト（POST・PUT /manual-entries）。確認済みの指定（`confirmOldObservedAt: true`）がなければ、428（`OLD_OBSERVED_AT_UNCONFIRMED`）で拒否し、何も保存しない。指定は、保存・監査のデータに残さない。修正で、計測日時を変えなければ、再確認を求めない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-old-observed-at-001 | 古い計測日時（90 日より前）の確認つき保存: 新規（POST） | 確認済みの指定がなければ、428（OLD_OBSERVED_AT_UNCONFIRMED）で拒否し、保存しない |
| I-manual-entry-old-observed-at-002 | 古い計測日時（90 日より前）の確認つき保存: 新規（POST） | 確認済みの指定が false でも、拒否する（428） |
| I-manual-entry-old-observed-at-003 | 古い計測日時（90 日より前）の確認つき保存: 新規（POST） | 確認済みの指定（confirmOldObservedAt: true）があれば、保存できる（201）。指定は、保存した入力・監査に残さない |
| I-manual-entry-old-observed-at-004 | 古い計測日時（90 日より前）の確認つき保存: 新規（POST） | 境界: ちょうど 90 日前は、確認なしで保存できる。90 日より 1 ミリ秒でも前は、拒否する |
| I-manual-entry-old-observed-at-005 | 古い計測日時（90 日より前）の確認つき保存: 新規（POST） | 90 日以内の日時は、確認なしで保存できる（201） |
| I-manual-entry-old-observed-at-006 | 古い計測日時（90 日より前）の確認つき保存: 新規（POST） | 確認済みの指定が、真偽値でなければ、400 |
| I-manual-entry-old-observed-at-007 | 古い計測日時（90 日より前）の確認つき保存: 新規（POST） | 入力の誤り（400）は、古い日時の確認より先に返す。確認済みの指定があっても、誤りは保存しない |
| I-manual-entry-old-observed-at-008 | 古い計測日時（90 日より前）の確認つき保存: 修正（PUT） | 計測日時を古い日時に変える修正は、確認済みの指定がなければ、428 で拒否し、元の入力のまま |
| I-manual-entry-old-observed-at-009 | 古い計測日時（90 日より前）の確認つき保存: 修正（PUT） | 確認済みの指定があれば、古い日時に変える修正を保存できる（200） |
| I-manual-entry-old-observed-at-010 | 古い計測日時（90 日より前）の確認つき保存: 修正（PUT） | 計測日時を変えない修正は、すでに古い入力でも、再確認を求めない（200） |
| I-manual-entry-old-observed-at-011 | 古い計測日時（90 日より前）の確認つき保存: 修正（PUT） | 同じ時刻の別の表記（ミリ秒なし）は、計測日時を変えていないものとして扱う |

## `tests/integration/manual-entry-usage.test.ts`

### 概要

手動入力の保存の応答の「評価に使われるか」（項目ごと。D-26。SC-06-5）の結合テスト。 合計（累積）の項目は、評価の期間に、同じ設備・項目の自動取り込みの値があれば、手動入力は使われない（保存はできる）。 判定は、評価の結果ではなく、観測値で行う（`deferred`〔AWS〕でも、同じ判定ができる）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-manual-entry-usage-001 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 合計の項目で、直近 24 時間に自動取り込みの値があれば、すべての評価の期間で、使われない（保存はできる） |
| I-manual-entry-usage-002 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 自動取り込みの値がなければ、使われる（自動優先の期間はない） |
| I-manual-entry-usage-003 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 自動取り込みの値が 3 日前にしかなければ、短期視点・長期の当日では、手動が使われ、長期の 7 日以上では、使われない（期間ごとに取得元が変わる） |
| I-manual-entry-usage-004 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 自動取り込みの値は、同じ設備・同じ項目のものだけが対象（ほかの項目・ほかの設備の自動は、影響しない） |
| I-manual-entry-usage-005 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 使えない自動の値（品質が有効でない・論理削除・評価時刻より後の計測日時）は、数えない |
| I-manual-entry-usage-006 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 合計でない項目（温度など）と、手動専用の件数の項目は、自動があっても、使われる |
| I-manual-entry-usage-007 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 複数の項目を入力したときは、項目ごとに判定する（自動のある項目だけ、使われない） |
| I-manual-entry-usage-008 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 計測日時が、現在より少し未来（許容の範囲内）でも、自動優先の判定ができる |
| I-manual-entry-usage-009 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 計測日時が 90 日より前なら、どの評価の期間にも入らないため、自動優先とは示さない |
| I-manual-entry-usage-010 | 保存の応答の「評価に使われるか」（EVALUATION_ON_WRITE=%s） | 修正の応答にも、同じ判定を含める。削除の応答には、含めない |

## `tests/integration/migrate-deleted-equipment-cli.test.ts`

### 概要

論理削除済みの設備を、削除の要求に移す移行コマンド（`pnpm migrate-deleted-equipment`。D-28）の結合テスト。 論理削除では、設備の記録・データが残る。設備のデータを削除するため、削除済みで残っている設備を、 削除のジョブ（JB-05）が、削除できるように、削除の要求にする。DynamoDB は DynamoDB Local（実際の AWS には、接続しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-migrate-deleted-equipment-cli-001 | 以前の論理削除済みの設備の、削除の要求への移行 | 削除済みで残っている設備を、削除の要求にする（ハウスは配下と 1 件、ハウスが登録中の削除済みの設備は、単独で 1 件） |
| I-migrate-deleted-equipment-cli-002 | 以前の論理削除済みの設備の、削除の要求への移行 | 何度実行しても同じ（すでに要求になっている設備、削除済みでない設備は、対象にしない） |
| I-migrate-deleted-equipment-cli-003 | 以前の論理削除済みの設備の、削除の要求への移行 | MIGRATE_DRY_RUN=true なら、件数を示すだけで、書き込まない |
| I-migrate-deleted-equipment-cli-004 | 以前の論理削除済みの設備の、削除の要求への移行 | メモリの保存先は、移す対象が残らないため、拒否する。AWS のエラーは、名前だけを出力する |

## `tests/integration/migrate-notification-counters-cli.test.ts`

### 概要

既存の通知の移行コマンド（`pnpm migrate-notification-counters`。ADR-0013・ADR-0019 の D-41）の結合テスト。 通知に、閲覧範囲のハウス（facilityId）を持たない通知に、ハウスを補い、ハウスごとのカウンター（通知の総数・利用者ごとの既読数）を 再集計する。DynamoDB は DynamoDB Local（実際の AWS には、接続しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-migrate-notification-counters-cli-001 | 既存の通知の移行（facilityId の補完と、ハウスごとのカウンターの再集計） | 移行前は、ハウスの情報がなく、一般ユーザーのハウスごとの未読の件数は、0（安全側） |
| I-migrate-notification-counters-cli-002 | 既存の通知の移行（facilityId の補完と、ハウスごとのカウンターの再集計） | 通知にハウスを補い（設備のハウス。ハウス自身はその ID）、ハウスごとのカウンター（総数・既読数）を、再集計する。ハウスに属さない通知・設備が見つからない通知は、補わない |
| I-migrate-notification-counters-cli-003 | 既存の通知の移行（facilityId の補完と、ハウスごとのカウンターの再集計） | 何度実行しても同じ（2 回目は、補う通知がなく、カウンターも同じ値）。移行のあとに作った通知・既読も、合う |
| I-migrate-notification-counters-cli-004 | 既存の通知の移行（facilityId の補完と、ハウスごとのカウンターの再集計） | MIGRATE_DRY_RUN=true なら、対象の件数を示すだけで、書き込まない |
| I-migrate-notification-counters-cli-005 | 既存の通知の移行（facilityId の補完と、ハウスごとのカウンターの再集計） | ローカルのファイル（PERSISTENCE=file）の通知にも、ハウスを補える（カウンターは、持たない） |
| I-migrate-notification-counters-cli-006 | 既存の通知の移行（facilityId の補完と、ハウスごとのカウンターの再集計） | データを保存しない設定（メモリ）は、何も書き込まず、終了コード 1 |
| I-migrate-notification-counters-cli-007 | 既存の通知の移行（facilityId の補完と、ハウスごとのカウンターの再集計） | 失敗は、エラーの名前だけを出力する（メッセージの、アカウント ID・ARN を、出力しない） |

## `tests/integration/migrate-user-roles-cli.test.ts`

### 概要

既存ユーザーのロールの移行コマンド（`pnpm migrate-user-roles`。ADR-0013）の結合テスト。 既存のユーザーのロール（農作業者 worker）を、新しいロール（管理者・一般）に移す。 DynamoDB は DynamoDB Local（実際の AWS には、接続しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-migrate-user-roles-cli-001 | 既存ユーザーのロールの移行（worker → admin） | 既定では、ロール worker のユーザーを、管理者（admin）に移す。ほかのユーザーは、変えない |
| I-migrate-user-roles-cli-002 | 既存ユーザーのロールの移行（worker → admin） | 移したあとの、ユーザーの名前・作成日時などは、変えない |
| I-migrate-user-roles-cli-003 | 既存ユーザーのロールの移行（worker → admin） | 何度実行しても同じ（移すユーザーがなければ、何もしない） |
| I-migrate-user-roles-cli-004 | 既存ユーザーのロールの移行（worker → admin） | MIGRATE_DRY_RUN=true なら、対象の人数を示すだけで、書き込まない |
| I-migrate-user-roles-cli-005 | 既存ユーザーのロールの移行（worker → admin） | 移す先を、MIGRATE_TO_ROLE で指定できる（ロール定義にあるロールだけ） |
| I-migrate-user-roles-cli-006 | 既存ユーザーのロールの移行（worker → admin） | 設定の誤り（〈…〉）は、何も書き込まず、終了コード 1 にする |
| I-migrate-user-roles-cli-007 | 既存ユーザーのロールの移行（worker → admin） | ローカルのファイル（PERSISTENCE=file。`.local-data/store.json`）のユーザーも、同じように移せる |
| I-migrate-user-roles-cli-008 | 既存ユーザーのロールの移行（worker → admin） | DynamoDB の失敗は、エラーの名前だけを出力する（メッセージの、アカウント ID・ARN を、出力しない） |

## `tests/integration/notification-memo.test.ts`

### 概要

通知のメモ（ADR-0019 の D-42）の結合テスト（API）。 利用者が、通知にメモ（自由記述）を追記できる。共有（全員が読める）・追記のみ（編集・削除はない）。入力者と日時を持つ。 書ける人は、手動入力ができる人と同じ権限（manual-entry:write）。農業情報基盤には送らない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-notification-memo-001 | 追記・一覧 | 通知にメモを追記できる。入力者（ログイン中の利用者）と日時が残る。一覧は、入力の古い順 |
| I-notification-memo-002 | 追記・一覧 | 本文は、前後の空白を除いて保存する。改行を含められる。2000 文字まで |
| I-notification-memo-003 | 追記・一覧 | 不正な本文（〈…〉）は、400。保存しない |
| I-notification-memo-004 | 追記・一覧 | 本文がない・本文の型が違う入力も、400 |
| I-notification-memo-005 | 追記・一覧 | 通知がなければ、追記も一覧も、404 |
| I-notification-memo-006 | 追記・一覧 | メモは、通知ごと。ほかの通知のメモは、混ざらない |
| I-notification-memo-007 | 共有・追記のみ | メモは、全員が読める。別の利用者も、追記でき、入力者が分かる |
| I-notification-memo-008 | 共有・追記のみ | 編集・削除の API はない（追記のみ） |
| I-notification-memo-009 | 権限（手動入力と同じ） | 手動入力ができる権限（manual-entry:write）がなければ、追記は 403。読むのは、ログインしていれば、できる |
| I-notification-memo-010 | 権限（手動入力と同じ） | ログインしていなければ、追記も一覧も、401 |
| I-notification-memo-011 | 通知一覧のメモの件数 | 通知一覧の各項目に、メモの件数（memoCount）を返す。メモがなければ 0 |
| I-notification-memo-012 | 農業情報基盤には送らない | メモを追記しても、連携キューに積まない |
| I-notification-memo-013 | メモの件数の上限（1 通知） | 上限ちょうどまでは追記でき、超えると 400（VALIDATION_ERROR）。保存せず、一覧は上限の件数のまま |
| I-notification-memo-014 | メモの件数の上限（1 通知） | 上限は、通知ごと。ほかの通知には、影響しない |

## `tests/integration/notification-read-all.test.ts`

### 概要

一括既読（ADR-0019 の D-39）の結合テスト（API）。 一括既読は、画面に読み込んだ時点（`until`）までに届いた通知だけを対象にし、件数つきの確認ができる。 その後に届いた通知は、未読のまま残る。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-notification-read-all-001 | 通知一覧の応答: 読み込んだ時点（asOf） | 通知一覧は、サーバーが読み込んだ時点（asOf）を返す。画面は、この時点までを一括既読の対象にする |
| I-notification-read-all-002 | POST /notifications/read-all: 読み込んだ時点（until）までの未読だけを既読にし、件数を返す | until 以前（ちょうどを含む）の未読だけを既読にして、件数（markedCount）を返す。あとに届いた通知は、未読のまま |
| I-notification-read-all-003 | POST /notifications/read-all: 読み込んだ時点（until）までの未読だけを既読にし、件数を返す | 種別で絞り込める。絞り込みの範囲外は、未読のまま。同じ範囲をもう一度実行しても、0 件 |
| I-notification-read-all-004 | POST /notifications/read-all: 読み込んだ時点（until）までの未読だけを既読にし、件数を返す | 既読の通知だけの範囲（readState=READ）は、0 件。未読の指定（UNREAD）は、未指定と同じ |
| I-notification-read-all-005 | POST /notifications/read-all: 読み込んだ時点（until）までの未読だけを既読にし、件数を返す | 既読は、利用者ごと。ほかの利用者の未読は、変わらない |
| I-notification-read-all-006 | POST /notifications/read-all: 読み込んだ時点（until）までの未読だけを既読にし、件数を返す | 不正な入力（〈…〉）は、400。既読にしない |
| I-notification-read-all-007 | POST /notifications/read-all: 読み込んだ時点（until）までの未読だけを既読にし、件数を返す | 本文がなければ、400（until が必須。画面を開いたあとに届いた通知まで、既読にしてしまうのを避ける） |
| I-notification-read-all-008 | POST /notifications/read-all: 読み込んだ時点（until）までの未読だけを既読にし、件数を返す | until がない入力は、項目名（until）を示して 400 |
| I-notification-read-all-009 | GET /notifications/unread-count: 範囲の未読件数（確認ダイアログの件数） | 指定がなければ、すべての未読の件数（ヘッダーの未読数） |
| I-notification-read-all-010 | GET /notifications/unread-count: 範囲の未読件数（確認ダイアログの件数） | until・種別を指定すると、その範囲の未読の件数。一括既読が既読にする件数と一致する |
| I-notification-read-all-011 | GET /notifications/unread-count: 範囲の未読件数（確認ダイアログの件数） | 不正なクエリ（〈…〉）は、400 |

## `tests/integration/notification-scope.test.ts`

### 概要

通知の閲覧範囲（ハウス）による絞り込みの結合テスト（ADR-0013・ADR-0019 の D-41。FR-9.8）。 通知は、その設備（ハウス）を閲覧できる利用者にだけ、配信（Web Push）・表示（一覧・未読の件数・既読・一括既読・メモ）する。 一般ユーザーは、割り当てたハウスの通知だけ。管理者（全設備を閲覧する権限）は、すべて。ハウスに属さない通知 （取り込みの失敗・取得停止・連携の期限切れ）は、管理者のみ。範囲外の通知は、存在しないもの（404）として扱う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-notification-scope-001 | 通知の作成: 閲覧範囲のハウスを、作成時に固定する | ハウス自身の通知はそのハウス、ロボット・センサーの通知は所属ハウス。ハウスに属さない通知は、なし |
| I-notification-scope-002 | 通知の作成: 閲覧範囲のハウスを、作成時に固定する | 作成後に、設備が移動・削除されても、通知のハウスは、変わらない |
| I-notification-scope-003 | 一覧・未読の件数・既読・一括既読 | 一覧: 管理者はすべて。一般は、割り当てたハウスの通知だけ。割り当てがなければ空。ハウスに属さない通知は、管理者のみ |
| I-notification-scope-004 | 一覧・未読の件数・既読・一括既読 | 一覧: 種別・既読の絞り込みと、ページ分割（1 件ずつ）でも、範囲外の通知が出ない・漏れない |
| I-notification-scope-005 | 一覧・未読の件数・既読・一括既読 | 未読の件数（ヘッダーの印）: 範囲内だけ。管理者は全部。既読にすると、その利用者の範囲の分が減る。ほかの利用者は、変わらない |
| I-notification-scope-006 | 一覧・未読の件数・既読・一括既読 | 割り当てを変えると、未読の件数と一覧に、すぐに反映される |
| I-notification-scope-007 | 一覧・未読の件数・既読・一括既読 | 範囲の未読の件数と一括既読: 範囲内の通知だけが対象で、確認の件数と、既読にする件数が一致する。ほかのハウス・管理者は、変わらない |
| I-notification-scope-008 | 個別の既読・メモ: 範囲外の通知は、存在しないもの（404） | 既読: 範囲外・ハウスなしの通知は 404（既読にならない）。範囲内は 204 |
| I-notification-scope-009 | 個別の既読・メモ: 範囲外の通知は、存在しないもの（404） | メモの読み書き: 範囲外・ハウスなしの通知は 404。範囲内は、読み書きできる（他の一般ユーザーの入力も、範囲内なら読める） |
| I-notification-scope-010 | Web Push の宛先: 通知のハウスを閲覧できる利用者の購読だけ | ハウスの通知: そのハウスを閲覧できる一般ユーザーと、管理者の購読へ。ほかのハウスの一般ユーザー・割り当てのない利用者へは、送らない |
| I-notification-scope-011 | Web Push の宛先: 通知のハウスを閲覧できる利用者の購読だけ | ハウスに属さない通知（取り込みの失敗など）: 全設備を閲覧できる利用者（管理者）の購読だけ |
| I-notification-scope-012 | Web Push の宛先: 通知のハウスを閲覧できる利用者の購読だけ | 宛先のない通知（購読する資格のある利用者がいない）は、配信の対象が空で、終了する（失敗にしない） |
| I-notification-scope-013 | Web Push の宛先: 通知のハウスを閲覧できる利用者の購読だけ | 配信の宛先は、最初の配信の時点で決まる（あとで割り当てを変えても、すでに配信した通知の宛先は、変わらない） |
| I-notification-scope-014 | 一覧・未読の件数・既読・一括既読 | 一覧: 設備（equipmentId）で絞ると、その設備の通知だけ。閲覧範囲・種別と組み合わせられる。範囲外の設備は、空（エラーにしない）。形式が不正なら 400 |

## `tests/integration/observation-measurements.test.ts`

### 概要

計測単位の観測値の一覧（GET /observations/measurements）の結合テスト。 1 回の計測（設備・計測日時・取得元〔手動入力は 1 回の入力〕）の項目を 1 つにまとめ、日時順に、計測単位でページを分ける （1 回の計測は、ページの境界で割れない）。キーワード・カテゴリで絞ったときも、その計測の全項目を返す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-observation-measurements-001 | 1 回の計測にまとめる | 同じ設備・計測日時・取得元の項目を 1 つの計測にする。項目は、項目の定義の順 |
| I-observation-measurements-002 | 1 回の計測にまとめる | 設備・日時・取得元・手動入力の 1 回の入力が違えば、別の計測。同じ日時の別の設備も、別の計測 |
| I-observation-measurements-003 | 1 回の計測にまとめる | 論理削除した観測値は、含めない。受信日時は、計測の中の最も新しい値 |
| I-observation-measurements-004 | 日時順・ページ分割 | 既定は新しい順。asc は古い順 |
| I-observation-measurements-005 | 日時順・ページ分割 | 計測単位でページを分け（〈…〉）、全ページをたどると、すべての計測が、重複・欠けなく並ぶ。1 回の計測は、ページの境界で割れない |
| I-observation-measurements-006 | 日時順・ページ分割 | 同じ日時の計測は、まとめて同じページに入る（limit を超えることがある） |
| I-observation-measurements-007 | 日時順・ページ分割 | 1 ページの読み取りの大きさ（項目数）を超える量でも、全ページで、取りこぼさない |
| I-observation-measurements-008 | 日時順・ページ分割 | データがなければ、空。不正なページの指定は、400 |
| I-observation-measurements-009 | 絞り込み | 設備・取得元・期間で絞る。ハウスを指定すると、配下の設備の計測も含む |
| I-observation-measurements-010 | 絞り込み | カテゴリ・キーワードで絞ると、一致した項目を含む計測を、全項目で返す |
| I-observation-measurements-011 | 絞り込み | キーワードは、期間（31 日以内）が必須。足りなければ 400 |
| I-observation-measurements-012 | 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込み（SC-09-3） | 有効でない項目を 1 つでも含む計測だけを返す（遅延を含む）。その計測は、有効な項目も含めて、全項目を示す |
| I-observation-measurements-013 | 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込み（SC-09-3） | 指定しない・false なら、すべての計測を返し、期間も不要。ほかの条件（設備・取得元）とも組み合わせられる |
| I-observation-measurements-014 | 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込み（SC-09-3） | ページ分割しても、「問題あり」の計測だけが、重複・欠けなく並ぶ |
| I-observation-measurements-015 | 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込み（SC-09-3） | 期間（31 日以内）が必須。足りなければ 400（from・to）。不正な値も 400 |
| I-observation-measurements-016 | 閲覧の範囲 | 割り当てのない一般ユーザーには、何も返さない（範囲外の設備の指定は、存在しないもの） |
| I-observation-measurements-017 | 項目の並び・ページの続きと期間の組み合わせ・展開の取得 | 項目の定義にない項目は、定義の項目のあとに、項目名の順で並べる |
| I-observation-measurements-018 | 項目の並び・ページの続きと期間の組み合わせ・展開の取得 | 次のページの続きと、利用者が指定した期間（〈…〉 の向きの 〈…〉）を、組み合わせても、範囲の外を返さない |
| I-observation-measurements-019 | 項目の並び・ページの続きと期間の組み合わせ・展開の取得 | 絞り込みで選んだ計測の全項目を取り直したとき、観測値が見つからなければ（取得の間に消えた）、一致した項目だけを返す |
| I-observation-measurements-020 | 1 回の読み取りの大きさを超える量（サービスの直接の呼び出し） | 閲覧範囲を指定しなければ全設備。1 回の読み取り（最大 500 行）で、ページの分が、そろわなければ、続きを読む |

## `tests/integration/observation-time-index.test.ts`

### 概要

観測値の一覧（計測日時の順）の結合テスト。計測日時の順の索引（保存のたびに、新しい一意キーだけを覚え、参照のときにまとめて加える）を使っても、 全件を並べ替えた場合と同じ結果（順序・ページ分割・絞り込み）になること。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-observation-time-index-001 | 観測値の一覧の計測日時の順（索引） | 降順・昇順とも、全件を並べ替えた結果と同じ順序でページ分割する（同じ日時は一意キーの昇順） |
| I-observation-time-index-002 | 観測値の一覧の計測日時の順（索引） | 索引ができたあとに保存した観測値（新しい一意キー・上書き）も、次の一覧に反映する |
| I-observation-time-index-003 | 観測値の一覧の計測日時の順（索引） | 一度に多数（索引へ併合する件数）を保存しても、同じ順序になる |
| I-observation-time-index-004 | 観測値の一覧の計測日時の順（索引） | 設備・期間などの絞り込みと、先のページ（オフセット）も、全件を絞り込んで並べ替えた結果と同じ |
| I-observation-time-index-005 | 観測値の一覧の計測日時の順（索引） | 全消去のあとは、索引も空になり、新しく保存した観測値だけを返す |
| I-observation-time-index-006 | 観測値の一覧の計測日時の順（索引） | 不正なカーソルは、入力不正として拒否する |

## `tests/integration/observation-usage.test.ts`

### 概要

計測データの一覧の「評価に使われていません」の印のための、行ごとの `usage`（D-26。SC-09-4）の結合テスト。 合計（累積）の項目の手動入力の行に、評価に使われるか（`used`・自動優先の期間 `autoPriorityPeriods`）を付ける（クエリ `includeUsage=true` のときだけ）。 判定は、評価の結果ではなく、観測値で行う（保存の応答の `usage` と同じ規則）。読み取りは、行の数ではなく、 手動入力の行の設備・項目の組の数だけ増える（組ごとに、自動取り込みの観測値を最新の 1 件）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-observation-usage-001 | 項目ごとの一覧（GET /observations）の usage | 合計の項目の手動入力に、評価の期間に自動取り込みの値があれば、すべての期間で使われない旨を付ける |
| I-observation-usage-002 | 項目ごとの一覧（GET /observations）の usage | 自動取り込みの値がなければ、使われる（自動優先の期間はない） |
| I-observation-usage-003 | 項目ごとの一覧（GET /observations）の usage | 自動取り込みの値が 3 日前にしかなければ、短期・長期の当日は使われ、7 日以上では使われない（一部の期間だけ） |
| I-observation-usage-004 | 項目ごとの一覧（GET /observations）の usage | 合計でない項目（温度・手動専用の件数）の手動入力には、usage を付けない（自動があっても使われるため） |
| I-observation-usage-005 | 項目ごとの一覧（GET /observations）の usage | 自動取り込みは、同じ設備・同じ項目のものだけが対象（ほかの項目・ほかの設備の自動は、影響しない） |
| I-observation-usage-006 | 項目ごとの一覧（GET /observations）の usage | 使えない自動の値（品質が有効でない・論理削除）は、数えない |
| I-observation-usage-007 | 項目ごとの一覧（GET /observations）の usage | 90 日より前の手動入力には、usage を付けない（どの評価の期間にも入らないため） |
| I-observation-usage-008 | 項目ごとの一覧（GET /observations）の usage | includeUsage がなければ（既定）、usage を付けず、自動取り込みの観測値も読まない。指定したときは、設備・項目の組ごとに 1 回だけ多く読む |
| I-observation-usage-009 | 項目ごとの一覧（GET /observations）の usage | includeUsage の指定が正しくなければ、400 |
| I-observation-usage-010 | 計測ごとの一覧（GET /observations/measurements）の usage | 計測の項目ごとに usage を付ける（合計の項目の手動入力だけ。自動取り込みの計測・合計でない項目は付けない） |
| I-observation-usage-011 | 計測ごとの一覧（GET /observations/measurements）の usage | includeUsage がなければ、usage を付けない |
| I-observation-usage-012 | 計測ごとの一覧（GET /observations/measurements）の usage | 読み取りは、手動入力の行の数ではなく、設備・項目の組の数だけ増える（15 回の入力・1 組 → 1 回） |
| I-observation-usage-013 | 計測ごとの一覧（GET /observations/measurements）の usage | 設備・項目の組ごとに 1 回（ロボットの収穫数・稼働時間とセンサーの収穫数の 3 組 → 3 回。同じ組の複数の入力は 1 回） |

## `tests/integration/origin-secret.test.ts`

### 概要

関数の URL への直接の呼び出しの防止（ADR-0010 の追記）の結合テスト。 CloudFront が、オリジンへの呼び出しに、秘密のヘッダー（ORIGIN_SECRET_HEADER）を付け、API が、値を検証する（設定 ORIGIN_VERIFY_SECRET）。 一致しない呼び出し（CloudFront を経由しない直接の呼び出し）は、本文なしの 403 で拒否する。これにより、利用者の IP のヘッダー （CLIENT_IP_HEADER）は、CloudFront の Function が入れた値だけになり、直接の呼び出しで偽装して、ログインの試行回数の制限を回避できない。 秘密が未設定（ローカル・E2E）のときは、検証しない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-origin-secret-001 | 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 秘密が未設定なら、検証しない（ローカル・E2E は、これまでどおり） |
| I-origin-secret-002 | 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | ヘッダーがない呼び出し（直接の呼び出し）は、/health・ログイン・認証つきの API のすべてで、本文なしの 403 |
| I-origin-secret-003 | 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 値が違う・一部だけ合う・長すぎる・空の呼び出しは、403 |
| I-origin-secret-004 | 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 値が合う呼び出し（CloudFront 経由）は、これまでどおり動く（ヘッダー名は、大文字・小文字を区別しない） |
| I-origin-secret-005 | 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 直接の呼び出しで、利用者の IP のヘッダーを偽装しても、ログインの試行（失敗）に数えられず、制限も回避できない。正規の経路の制限は、そのまま効く |
| I-origin-secret-006 | 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 拒否の記録（ログ）に、秘密の値・送られた値を含めない |

## `tests/integration/password-change.test.ts`

### 概要

管理者が決めたパスワードの「一時」の扱いと、本人によるパスワード変更の結合テスト（D-45。FR-9.4・FR-9.7。UC-13・UC-14）。 Hono アプリ（app.request）から、ログイン → 変更の強制 → 変更 → 他のセッションの失効までを確かめる（ローカルの認証）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-password-change-001 | 管理者が決めたパスワードは、一時のもの（D-45） | 管理者が登録した利用者は、最初のログインで、パスワードの変更が必要な旨がわかる。ログインはできる |
| I-password-change-002 | 管理者が決めたパスワードは、一時のもの（D-45） | 変更するまで、パスワードの変更・ログアウト以外の API は、拒否する（403。PASSWORD_CHANGE_REQUIRED） |
| I-password-change-003 | 管理者が決めたパスワードは、一時のもの（D-45） | セッションを更新（リフレッシュ）しても、変更が必要な旨は、変わらない |
| I-password-change-004 | 管理者が決めたパスワードは、一時のもの（D-45） | 新しいパスワードを決めると、変更が必要な旨がなくなり、新しいセッションで、すべての API が使える。管理者が決めたパスワードは、使えなくなる |
| I-password-change-005 | 管理者が決めたパスワードは、一時のもの（D-45） | 管理者が、パスワードを再設定すると（他の利用者）、再設定したパスワードも、一時のもの（変更が必要） |
| I-password-change-006 | 管理者が決めたパスワードは、一時のもの（D-45） | パスワードを指定しない更新（ユーザー名・ロールだけ）は、変更が必要な旨を、変えない |
| I-password-change-007 | 管理者が決めたパスワードは、一時のもの（D-45） | 管理者が、自分自身のパスワードを再設定したときは、変更を強制しない（自分で決めたパスワードのため） |
| I-password-change-008 | 管理者が決めたパスワードは、一時のもの（D-45） | 最初のユーザー（初期ユーザー）と、記録に印のない既存のユーザーは、変更を強制しない |
| I-password-change-009 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 変更が必要でない利用者も、自分のパスワードを変えられる（現在のパスワードを入力する） |
| I-password-change-010 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 現在のパスワードが違うと、400（currentPassword のエラー）で、変更しない |
| I-password-change-011 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 新しいパスワードが、条件を満たさない（〈…〉）と、400（newPassword のエラー）で、変更しない |
| I-password-change-012 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 新しいパスワードが、現在のパスワードと同じだと、400（newPassword のエラー）。一時のパスワードのままにはできない |
| I-password-change-013 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 変更すると、ほかの端末のセッション（アクセス・リフレッシュ）は、失効する。変更に使ったセッションは、新しいセッションに替わる |
| I-password-change-014 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 認証がなければ 401。本文が不正（項目の欠け）なら 400 |
| I-password-change-015 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 現在のパスワードの誤りは、ログインの失敗と同じく、接続元ごとの制限に数える。上限（既定 5 回）で 429 |
| I-password-change-016 | 本人によるパスワードの変更（POST /auth/password。FR-9.7） | 変更は、変更履歴に残る（操作者は本人。パスワード・ハッシュは残さない） |

## `tests/integration/push-public-key.test.ts`

### 概要

Web Push の公開鍵の取得（`GET /push-public-key`。認証なし）の結合テスト。サービスワーカーが、購読の更新・失効のあとに、認証なしで再購読するために使う。返すのは、公開してよい値（VAPID の公開鍵）だけ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-push-public-key-001 | Web Push の公開鍵の取得（GET /push-public-key） | 認証なしで、設定の公開鍵を返す |
| I-push-public-key-002 | Web Push の公開鍵の取得（GET /push-public-key） | 公開鍵が設定されていなければ、null を返す |

## `tests/integration/repository-contract.test.ts`

### 対象のコード

- `src/backend/application/ports/repositories.ts`（Repository のポート。設備・ステータスコード・判断基準・観測値・評価結果・通知・取り込み・連携・変更履歴・ユーザー・Web Push の購読・手動入力・設定の操作の契約）
- `src/backend/infrastructure/local/local-repositories.ts`（ポートのローカル実装。`createLocalRepositories` が、`repositories` と `store` を返す）
- `src/backend/infrastructure/local/local-store.ts`（コレクションの保持。メモリ、または、ファイルへの遅延書き込み。`load`・`flush`・`clear`・`collection`）
- `src/backend/infrastructure/common/notification-rules.ts`・`ingestion-rules.ts`（通知・取り込みログの絞り込み・並べ替えの規則。ローカル実装と DynamoDB 実装が共有する。同時刻の順序は、通知 ID・ログ ID の降順で、両実装とも同じ）
- 補助: `tests/support/builders.ts`（`equipmentSet`・`observation`・`ROBOT_ID`・`SENSOR_ID`。合成データ）。`tests/support/test-context.ts`・`viewpoint-fixtures.ts` は、このファイルでは使わない

### 概要

- Repository のポートの振る舞い（契約）を、実装ごとに検証する。`describe.each` で、次の実装に、同じテストを適用する（ローカルの 2 実装に加えて、3 つ目に `DynamoDB` がある）。
  - `メモリ`: `createLocalRepositories`（ファイルを使わない）
  - `ファイル永続化`: 一時ディレクトリ（`mkdtempSync(tmpdir/smart-farm-repo-*)`）の `store.json` を指定し、`flushDelayMs: 0` で `createLocalRepositories({ filePath, flushDelayMs: 0 })`
  - `DynamoDB`: `createDynamoRepositoriesForTest`（`tests/support/dynamodb-test-database.ts`）。テストごとに、名前が重複しないテーブルの組を DynamoDB Local に作り、終了時に消す。DynamoDB Local は、`DYNAMODB_ENDPOINT`（起動済み）または `DYNAMODB_LOCAL_DIR`（jar から起動）で用意する。検証内容は、上の 2 つと共通（`Subject.flush` は何もしない）
- 各テストは、その場で `create` して、新しい（空の）Repository で始める。時計・スタブは使わない。データは合成データ（`builders.ts`）と、テスト内で作る値。利用者は `USER = user-1`、`OTHER_USER = user-2`。
- ID の展開: 1 つの契約テストが、実装ごとの ID になる（`メモリ`、`ファイル永続化`、`DynamoDB` の順）。「詳細を持つ」表の先頭の 38 行は、1 行に 2 つの ID（メモリ／ファイル永続化）を並べ、検証内容は共通。
- 同時刻の順序（ID は、各実装で、コードの順に付く）: 次の 3 件が、契約テストにある。
  - 通知 > 同時刻の通知の順序: 作成日時が同じ通知は、通知 ID の降順に並ぶ（追加の順に依らない）
  - 通知 > 同時刻の通知の順序: 重複抑制のキーの最新は、作成日時が同じなら、通知 ID が大きい方（追加の順に依らない）
  - 取り込みログ: 開始日時が同じログは、ログ ID の降順に並ぶ（全体・ハウス別とも。追加の順に依らない）
- 契約テストの中では、`Subject.flush`（ファイルへの書き込み）は呼ばない。ファイル永続化の実装でも、検証するのは、Repository の API の振る舞い。ファイルへの保存・読み込みは、後半の `ファイル永続化` のテストが検証する。
- 後半の `describe('ファイル永続化')` は、`describe.each` の外にある、ローカルのファイル永続化（`local-store.ts`）だけのテスト（実装ごとの展開は無い）。

### 関連する UC

（UC に直接対応しない基盤: Repository の契約）。データの対応の目安として、UC-12（設備）、UC-17（ステータスコード）、UC-19（判断基準）、UC-08・UC-09・UC-20（観測値・取り込み）、UC-16（取り込みログ・連携）、UC-11（連携キュー・ログ）、UC-05・UC-22（通知）、UC-14（ユーザー）、UC-23（Web Push の購読）、UC-07・UC-18（手動入力）の保存先。

### テスト詳細

#### Repository の契約（メモリ／ファイル永続化。設備・ステータスコード・判断基準）

各行の ID は、左が `メモリ`、右が `ファイル永続化`。

| ID（メモリ / ファイル永続化）                         | テスト名                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-repository-contract-001 / I-repository-contract-039 | 設備: 保存・取得でき、論理削除は一覧から除く（指定すれば含める） | 前提: `equipmentSet` のハウスとロボット。操作: ハウス、ロボット、ロボットを `isDeleted: true` にしたものの順で `equipment.save`（同じ識別子の上書き）。期待: `get(ハウス)` はハウスと等しい。`get('NONE')` は undefined。`list` は `[ハウス]` のみ（論理削除を除く）。`list({ includeDeleted: true })` は 2 件 |
| I-repository-contract-002 / I-repository-contract-040 | ステータスコード: 保存・取得でき、論理削除は一覧から除く         | 前提: コード A（name a・NORMAL・削除なし）、コード B（name b・ERROR・`isDeleted: true`）を `statusCodes.save`。期待: `get('A')` は name が a。`get('Z')` は undefined。`list` のコードは `['A']`。`list({ includeDeleted: true })` は 2 件                                                                       |
| I-repository-contract-003 / I-repository-contract-041 | 判断基準: 変更後の値を保存・取得・削除できる                     | 前提: 観点 `safety` の判断基準（UPPER 指標 `a`・注意 1・異常 2・version `v1`・`isDefault: false`）。操作: `criteria.save` → `get('safety')` → `delete('safety')` → `get('safety')`。期待: 保存した値と等しい。削除後は undefined                                                                                   |
| I-repository-contract-004 / I-repository-contract-042 | 観測値 > 同じ一意キー（設備・項目・計測日時・取得元）の値は、上書きする                           | 前提: seeded。操作: 同じキー（ロボット・harvestCount・01:00・AUTO_IMPORT）で値 30 を `saveMany`。`query({ itemKey: 'harvestCount' }, { limit: 10 }, { key: 'observedAt', direction: 'asc' })`。期待: 値が `[30, 1]`（3 が 30 に上書きされ、論理削除の 99 は含まれない）        |
| I-repository-contract-005 / I-repository-contract-043 | 観測値 > 評価の入力: 指定した設備・期間の、論理削除でない観測値を返す                             | 操作: `findForEvaluation([ROBOT_ID], 01:30, 03:00)`。期待: 項目名の並べ替え後が `['failureCount','harvestCount','operatingHours','statusCode']`（01:00 の harvestCount と 03:00 の削除済みは含まれない。センサーは含まれない）。すべて、設備がロボットで、`isDeleted` が false |
| I-repository-contract-006 / I-repository-contract-044 | 観測値 > 一覧: カテゴリ で絞り込める                                                              | `query({ category: 'HARVEST' }, { limit: 50 })` の件数が 2（harvestCount 2 件。削除済みを除く）                                                                                                                                                                                |
| I-repository-contract-007 / I-repository-contract-045 | 観測値 > 一覧: 項目 で絞り込める                                                                  | `query({ itemKey: 'operatingHours' })` の件数が 1                                                                                                                                                                                                                              |
| I-repository-contract-008 / I-repository-contract-046 | 観測値 > 一覧: 取得元 で絞り込める                                                                | `query({ source: 'MANUAL' })` の件数が 1（failureCount）                                                                                                                                                                                                                       |
| I-repository-contract-009 / I-repository-contract-047 | 観測値 > 一覧: 設備 で絞り込める                                                                  | `query({ equipmentIds: [SENSOR_ID] })` の件数が 1                                                                                                                                                                                                                              |
| I-repository-contract-010 / I-repository-contract-048 | 観測値 > 一覧: 期間（開始） で絞り込める                                                          | `query({ from: 02:30 })` の件数が 2（02:30 の failureCount と 02:40 の statusCode。境界の 02:30 を含む。03:00 の削除済みは除く）                                                                                                                                               |
| I-repository-contract-011 / I-repository-contract-049 | 観測値 > 一覧: 期間（終了） で絞り込める                                                          | `query({ to: 01:00 })` の件数が 1（境界の 01:00 を含む）                                                                                                                                                                                                                       |
| I-repository-contract-012 / I-repository-contract-050 | 観測値 > 一覧: 論理削除を含める で絞り込める                                                      | `query({ includeDeleted: true })` の件数が 7                                                                                                                                                                                                                                   |
| I-repository-contract-013 / I-repository-contract-051 | 観測値 > 一覧: 複数の項目（itemKeys）と、アプリ側の追加の条件（matches）で絞り込める              | `itemKeys: ['harvestCount','operatingHours']` の結果の項目の集合が、その 2 つ。`matches: 値が 21` の結果の項目が `['temperatureCelsius']`。`itemKeys: ['harvestCount']` と `matches: 値が 21` の両方を指定すると空配列                                                         |
| I-repository-contract-014 / I-repository-contract-052 | 観測値 > 一覧: 計測日時・カテゴリ・値で並べ替えられる（既定は計測日時の新しい順）                 | 並べ替え未指定で `itemKey: 'harvestCount'` の値が `[1, 3]`（計測日時の新しい順）。ロボットの絞り込みで、値の降順の先頭の値が 3、カテゴリの昇順の先頭のカテゴリが `FAILURE`、計測日時の昇順の先頭の計測日時が `2026-10-09T01:00:00.000Z`                                        |
| I-repository-contract-015 / I-repository-contract-053 | 観測値 > 一覧: ページ分割し、次のページのカーソルを返す                                           | 削除済みを除く 6 件。`limit: 4` の 1 ページ目は 4 件で `nextCursor` が null でない。そのカーソルで `limit: 4` の 2 ページ目は 2 件で `nextCursor` が null。2 ページの合計の（項目・計測日時・取得元・設備）の組が 6 通り（重複なし）                                           |
| I-repository-contract-016 / I-repository-contract-054 | 観測値 > 一覧: 不正なカーソルは、入力不正（VALIDATION_ERROR）にする                               | `cursor: '!!'` は `AppError` で reject。`cursor` が `'-3'` の base64url（負の値）は、`code` が `VALIDATION_ERROR` で reject                                                                                                                                                    |
| I-repository-contract-017 / I-repository-contract-055 | 観測値 > 最終のデータ取得日時: 受信日時の最大（設備を指定すればその設備のみ）。1件もなければ null | `latestReceivedAt` が `2026-10-09T03:00:00.000Z`（論理削除の 99 の受信日時）。`latestReceivedAt([SENSOR_ID])` が `02:50:00.000Z`。データのない別のインスタンスでは null                                                                                                      |
| I-repository-contract-018 / I-repository-contract-056 | 評価結果: 観点・視点・期間ごとの最新を上書き保存し、状態の変化を記録できる | 操作: ロボット・`safety` の評価結果を、SHORT（NORMAL）、同じキーで ERROR、LONG（7 日）の順に `evaluations.saveLatest`。期待: `getLatest(…SHORT, null)` の状態が `ERROR`（上書き）。`getLatest(…LONG, 7)` はあり、`getLatest(…LONG, 30)` は undefined。`listLatest(ROBOT)` は 2 件、`listLatest(SENSOR)` は 0 件。さらに、`getLastStatusChange` は最初は undefined。状態の変化を CAUTION（01:00）、ERROR（02:00）の順に `appendStatusChange` した後、最新の変化の状態が `ERROR`。`listStatusChanges(ROBOT, 'safety')` の状態が `['CAUTION','ERROR']`（古い順）。観点 `durability`・設備 SENSOR では空配列 |
| I-repository-contract-019 / I-repository-contract-057 | 通知 > 新しい順に一覧でき、種別・既読／未読で絞り込める。既読は利用者ごと | 操作: `markRead(n-1, USER)`（戻り値 true）の後、USER で `list`（絞り込みなし・UNREAD・READ・種別 INGESTION_FAILURE）、OTHER_USER で UNREAD。期待: 絞り込みなしは `['n-3','n-2','n-1']`。UNREAD は 2 件。READ は `['n-1']`。種別の絞り込みは 1 件。OTHER_USER の UNREAD は 3 件（既読は USER のみ）    |
| I-repository-contract-020 / I-repository-contract-058 | 通知 > 未読の件数は、利用者ごとに数える                                   | 操作: USER が n-1 を 2 回 `markRead`。期待: `unreadCount(USER)` が 2、`unreadCount(OTHER_USER)` が 3                                                                                                                                                                                                  |
| I-repository-contract-021 / I-repository-contract-059 | 通知 > 存在しない通知を既読にすると false を返す                          | `markRead('none', USER)` が false                                                                                                                                                                                                                                                                     |
| I-repository-contract-022 / I-repository-contract-060 | 通知 > 一括で既読にでき、絞り込みの範囲のみ既読にする                     | `markAllRead(USER, { kind: 'INGESTION_FAILURE' })` が 1、続けて `markAllRead(USER, {})` が 2、もう一度が 0。最後の `unreadCount(USER)` が 0                                                                                                                                                           |
| I-repository-contract-023 / I-repository-contract-061 | 通知 > 同じ重複抑制のキーの、最新の通知を取得できる                       | `findLatestByDedupKey('same')` の ID が `n-3`。`'none'` は undefined。`get(n-2)` の種別が `INGESTION_FAILURE`。`get('none')` は undefined                                                                                                                                                             |
| I-repository-contract-024 / I-repository-contract-062 | 通知 > 配信が未完了の通知: Web Push のまとめの状態が未完了（PENDING）の通知だけを返す | 前提: n-1（PENDING・0 回）、n-2（SUCCESS・1 回）、n-3（FAILURE・2 回。購読ごとの状態なし）、n-4（FAILURE・7 回。購読ごとの状態 ABANDONED あり）、n-5（配信なし `[]`）、n-6（PENDING・3 回。購読ごとの状態 FAILURE あり）を `add`。操作: `listUndelivered()`。n-1 を SUCCESS に `update` して、再度 `listUndelivered()`。期待: 1 回目は ID の並べ替え後が `['n-1','n-3','n-6']`。更新後は `['n-3','n-6']`。n-6 の `webPushDeliveries` が、保存した購読ごとの状態と等しい |
| I-repository-contract-025 / I-repository-contract-063 | 取り込み: ファイルごとに、最新の版の記録だけを持つ。同じ識別子・同じハッシュを、取り込み済みとして判定できる | 前提: 取り込み元 `robot` で、`a.json`（ハッシュ h1・SUCCESS）、`bad.json`（h2・FAILURE）を `ingestion.recordFile`。期待（`findIngestedFile`）: `(robot, a.json, h1)` あり。`(robot, copy.json, h1)` は undefined（名前が違えば、内容が同じでも別のファイル）。`(robot, a.json, h-new)` は undefined（内容が変わった）。`(robot, bad.json, h2)` あり。`(robot, other.json, h2)` は undefined（失敗も、同じ名前・同じ内容のときだけ）。`(environment-sensor, a.json, h1)` は undefined（取り込み元が違う）。続けて `a.json` を h-new で `recordFile` すると、`(robot, a.json, h-new)` あり、`(robot, a.json, h1)` は undefined（前の版は上書き） |
| I-repository-contract-026 / I-repository-contract-064 | 取り込みログ: 新しい順に一覧でき、取り込み元で絞り込める。設備ごとのログは、その取り込み元の絞り込みに含まれる | 前提: ロボット・センサーの設備ごとの最終の実行を `recordEquipmentRuns`（SUCCESS・データなし）で先に記録。`addLog` で l-1（robot・01:00・設備なし）、l-2（robot・02:00・ROBOT_ID）、l-3（environment-sensor・03:00・SENSOR_ID）、l-4（environment-sensor・04:00・設備なし）。期待: `listLogs({}, { limit: 10 })` のログ ID が `['l-4','l-3','l-2','l-1']`、設備の ID が `[undefined, SENSOR_ID, ROBOT_ID, undefined]`。`listLogs({ sourceId: 'robot' })` のログ ID が `['l-2','l-1']` |
| I-repository-contract-028 / I-repository-contract-066 | 連携キュー: 次の試行の日時が来た、送信済みでない項目を、積んだ順に返す                           | 前提: `federation.enqueue` で、f-2（PENDING・積む 00:02）、f-1（HELD・積む 00:01）、f-3（SENT・00:03）、f-4（FAILED・次の試行 09:00・積む 00:04）。f-4 以外の次の試行は 00:00。操作: `listDue(03:00, 10)`、`listDue(03:00, 1)`、f-2 を SENT にして `update`。期待: 1 回目が `['f-1','f-2']`（積んだ順。HELD を含む。SENT と、次の試行が未来の f-4 を除く）。上限 1 では 1 件。`countByStatus` が `{ PENDING: 0, SENT: 2, FAILED: 1, HELD: 1, EXPIRED: 0 }`                                                             |
| I-repository-contract-029 / I-repository-contract-067 | 連携ログ: 新しい順に一覧できる                                                                   | `federation.addLog` で a（01:00・HELD）、b（02:00・SENT）。`listLogs({ limit: 10 })` のログ ID が `['b','a']`                                                                                                                                                                                                                                                                                                                                                                                                |
| I-repository-contract-030 / I-repository-contract-068 | 変更履歴: 操作種別・変更者・期間で絞り込める（新しい順）                                        | 前提: `auditLogs.add` で a-1（CREATE・USER・01:00）、a-2（UPDATE・OTHER_USER・02:00）、a-3（DELETE・USER・03:00）。対象の種別はすべて `manual-entry`、対象の ID はすべて `e-1`。期待（`list(filter, { limit: 10 })` の監査 ID）: `{}` は `['a-3','a-2','a-1']`。`operation: UPDATE` は `['a-2']`。`actor: USER` は `['a-3','a-1']`。`targetType: manual-entry` は 3 件（新しい順）、`criteria` は空。`targetType: manual-entry` と `targetId: e-1` は `['a-3','a-2','a-1']`、`targetId: e-2` は空。`direction: asc` は `['a-1','a-2','a-3']`、`desc` は `['a-3','a-2','a-1']`。`from 02:00` と `to 02:30` は `['a-2']` |
| I-repository-contract-031 / I-repository-contract-069 | ユーザー: 保存・取得・一覧・削除できる                                                          | 前提: `b-user`、`a-user`（ロール worker）の順に `users.save`。期待: `list` のユーザー ID が `['a-user','b-user']`（保存の順でなく、ID 順）。`get(a-user)` あり。`delete(a-user)` 後の `get` は undefined                                                                                                                                                                                                                                                                                     |
| I-repository-contract-032 / I-repository-contract-070 | Web Push の購読: 有効なものだけ返し、無効化・利用者ごとの削除ができる                           | 前提: s-1・s-2（USER）、s-3（OTHER_USER）を保存（有効）。操作: `deactivate('s-1')`、`deactivate('none')`（存在しない ID）。期待: `listActive` の購読 ID（並べ替え後）が `['s-2','s-3']`。`deleteByUser(USER)` 後の `listActive` が `['s-3']`                                                                                                                                                                                                                                               |
| I-repository-contract-033 / I-repository-contract-071 | Web Push の購読: 利用者ごとに一覧でき（無効を含む）、識別子で削除できる。同じ識別子は上書きする | 前提: s-2（USER・エンドポイント a）、s-1（USER・b）、s-3（OTHER_USER・c）の順に保存。さらに s-2 を同じ識別子で、エンドポイント a2 に保存し直す。s-1 を `deactivate`。操作: `listByUser(USER)`。`delete('s-2')`、`delete('none')`。期待: 一覧の ID が `['s-1','s-2']`。s-2 のエンドポイントが `https://push.invalid/a2`（上書き）。s-1 の `isActive` が false（無効を含む）。`s-2` の削除後の `listByUser(USER)` が `['s-1']`                                                                   |
| I-repository-contract-034 / I-repository-contract-072 | 手動入力（1回の入力） > 保存・取得でき、一覧は、論理削除を除き、計測日時の新しい順（既定）で返す。同じ識別子は上書きする | 操作: e-1 を `note: '修正後'` で保存し直す。期待: `ids({})` が `['e-3','e-2','e-1']`（e-4 を除き、新しい順）。`get(e-1)` の `note` が `修正後`（上書き）。`get(e-4)` の `isDeleted` が true（取得は論理削除でも返す）。`get('none')` は undefined                |
| I-repository-contract-035 / I-repository-contract-073 | 手動入力（1回の入力） > カテゴリ・設備・期間・アプリ側の条件（matches）で絞り込める                                      | `category: FAILURE` は `['e-2']`。`equipmentId: SENSOR` は `['e-3']`。`from 02:00` は `['e-3','e-2']`（境界を含む）。`to 02:00` は `['e-2','e-1']`（境界を含む）。`matches: 入力者が OTHER_USER` は `['e-2']`                                                    |
| I-repository-contract-036 / I-repository-contract-074 | 手動入力（1回の入力） > 計測日時・カテゴリ・入力者で並べ替えられる（同じ値は、計測日時の新しい順）                       | 計測日時の昇順は `['e-1','e-2','e-3']`。カテゴリの昇順は `['e-2','e-3','e-1']`（FAILURE、同じ OPERABILITY の e-3 と e-1 は新しい順）。カテゴリの降順は `['e-3','e-1','e-2']`。入力者の昇順は `['e-3','e-1','e-2']`（user-1 の e-3・e-1 は新しい順、次に user-2） |
| I-repository-contract-037 / I-repository-contract-075 | 手動入力（1回の入力） > ページ分割し、不正なカーソルは入力不正にする                                                     | `limit: 2` の 1 ページ目が `['e-3','e-2']`。その `nextCursor` で 2 ページ目が `['e-1']` で、`nextCursor` が null。`cursor: 'bad'` は `code` が `VALIDATION_ERROR` で reject                                                                                      |
| I-repository-contract-038 / I-repository-contract-076 | 設定: キーごとに値を保存・取得できる。未設定は undefined | `settings.get('a')` は最初は undefined。`set('a', { nested: [1, 2] })` の後、`get('a')` が `{ nested: [1, 2] }` と等しい |
| I-repository-contract-187 | 保存したデータを、再起動（新しいインスタンスの読み込み）後も保持する                   | 操作: 1 つ目のインスタンス（`{ filePath }`）に、設備（ハウス）、観測値（harvestCount 3）、設定（k=v）を保存して `store.flush`。2 つ目のインスタンス（同じ `filePath`）で `store.load`。期待: 設備一覧が 1 件、観測値の一覧が 1 件、設定 `k` が `v`。読み込み後に harvestCount 4（02:30）を追加し、`findForEvaluation([ROBOT_ID], 00:00, 04:00)` が 2 件（設備ごとの索引に反映される） |
| I-repository-contract-188 | 変更は、少し待ってからまとめてファイルへ書く                                           | 操作: `flushDelayMs: 10` で、`settings.set('k','v')` するだけ（`flush` は呼ばない）。`vi.waitFor` で、ファイルが書かれるまで待つ。期待: ファイルを JSON として読んで、`version: 1` を含む                                                                                                                                                                                                 |
| I-repository-contract-189 | ファイルがなければ、空の状態で始める                                                   | ファイルのない `filePath` で `store.load` した後、`equipment.list` が `[]` と等しい（`resolves`）                                                                                                                                                                                                                                                                                     |
| I-repository-contract-190 | ファイルの内容がスキーマに合わなければ、読み込みを失敗させる（壊れたデータを使わない） | 前提: ファイルに `{ version: 1, collections: { equipment: [{ equipmentId: 'X' }] } }`（設備のスキーマに足りない項目がある）を書く。操作: `store.load`。期待: 例外を投げる（メッセージは指定しない）                                                                                                                                                                                     |
| I-repository-contract-191 | リセットすると、すべてのデータを消す                                                   | ファイルなし（メモリ）で `settings.set('k','v')`。`store.clear` 後、`settings.get('k')` が undefined                                                                                                                                                                                                                                                                                    |
| I-repository-contract-192 | 同じ名前のコレクションを重複して登録できない                                           | ファイルなし（メモリ）で、すでにある名前 `equipment` で `store.collection('equipment', z.string, …)` を呼ぶと、メッセージに `重複` を含む例外を投げる                                                                                                                                                                                                                                   |
| I-repository-contract-193 | Repository の契約（$name） | 設備: 保存・取得でき、論理削除は一覧から除く（指定すれば含める） |
| I-repository-contract-194 | Repository の契約（$name） | 設備: ファイルパス（sourceFilePath）も、保存・取得できる |
| I-repository-contract-195 | Repository の契約（$name） | ステータスコード: 保存・取得でき、論理削除は一覧から除く |
| I-repository-contract-196 | Repository の契約（$name） > 未登録のコード値（SC-12-5） | 記録がなければ、空 |
| I-repository-contract-197 | Repository の契約（$name） > 未登録のコード値（SC-12-5） | 件数を加え、最終の日時を更新する（なければ作る）。コード値ごとに 1 件 |
| I-repository-contract-198 | Repository の契約（$name） > 未登録のコード値（SC-12-5） | 同時の加算でも、件数を取りこぼさない |
| I-repository-contract-199 | Repository の契約（$name） > 未登録のコード値（SC-12-5） | 登録できない形式・日本語・100 文字の値も、そのまま記録でき、大文字・小文字は別の値 |
| I-repository-contract-200 | Repository の契約（$name） > 未登録のコード値（SC-12-5） | ステータスコードの定義（登録）とは別の記録（定義の一覧に、現れない） |
| I-repository-contract-201 | Repository の契約（$name） | 判断基準: 変更後の値を保存・取得・削除できる |
| I-repository-contract-202 | Repository の契約（$name） > 観測値 | 同じ一意キー（設備・項目・計測日時・取得元）の値は、上書きする |
| I-repository-contract-203 | Repository の契約（$name） > 観測値 | 評価の入力: 指定した設備・期間の、論理削除でない観測値を返す |
| I-repository-contract-204 | Repository の契約（$name） > 観測値 | 期間の直前の値（累積の項目の基準。D-26）: 設備・項目ごとに、指定した日時より前の、論理削除でない最新の観測値を返す |
| I-repository-contract-205 | Repository の契約（$name） > 観測値 | 期間の直前の値: 手動入力と自動取り込みが混在していても、計測日時が最も新しいものを返す |
| I-repository-contract-206 | Repository の契約（$name） > 観測値 | 期間の直前の値: 対象がなければ、空を返す |
| I-repository-contract-207 | Repository の契約（$name） > 観測値 | 一覧: 〈…〉 で絞り込める |
| I-repository-contract-208 | Repository の契約（$name） > 観測値 | 一覧: 期間の開始と終了が同じ日時なら、その日時の観測値だけを返す（両端を含む。計測単位の一覧が使う） |
| I-repository-contract-209 | Repository の契約（$name） > 観測値 | 一覧: 複数の項目（itemKeys）と、アプリ側の追加の条件（matches）で絞り込める |
| I-repository-contract-210 | Repository の契約（$name） > 観測値 | 一覧: 設備・項目・取得元（自動取り込み）・期間（終了を含む）・使える値（matches）で絞り、新しい順に 1 件だけ読める（保存の応答の「評価に使われるか」） |
| I-repository-contract-211 | Repository の契約（$name） > 観測値 | 一覧: 「問題あり」（有効でない: 欠損・遅延・不正）だけに絞り込める。計測日時の順・値の順のどちらでも。ほかの条件とも組み合わせられる（SC-09-3） |
| I-repository-contract-212 | Repository の契約（$name） > 観測値 | 一覧: 計測日時・カテゴリ・値で並べ替えられる（既定は計測日時の新しい順） |
| I-repository-contract-213 | Repository の契約（$name） > 観測値 | 一覧: ページ分割し、次のページのカーソルを返す |
| I-repository-contract-214 | Repository の契約（$name） > 観測値 | 一覧: 不正なカーソルは、入力不正（VALIDATION_ERROR）にする |
| I-repository-contract-215 | Repository の契約（$name） > 観測値 | 最終のデータ取得日時: 受信日時の最大（設備を指定すればその設備のみ）。1件もなければ null |
| I-repository-contract-216 | Repository の契約（$name） > 観測値 | 設備ごとの最終の手動入力の日時: 手動入力（論理削除を除く）だけの、受信日時の最大。自動取り込みは含めない。なければ、含めない |
| I-repository-contract-217 | Repository の契約（$name） > 観測値 | 設備ごとの最終のデータ取得日時: データのある設備だけを返す。自動取り込みのみ（手動入力・論理削除を除く）と、全体を、選べる |
| I-repository-contract-218 | Repository の契約（$name） | 評価結果: 評価の日時が古い結果は、新しい結果を上書きしない（同じ日時は上書きする。別の視点・期間は独立） |
| I-repository-contract-219 | Repository の契約（$name） | 評価結果: 悪い設備の名前（worstEquipmentName）を、保存・読み取りで往復する。項目がない以前の保存も、そのまま読める |
| I-repository-contract-220 | Repository の契約（$name） | 評価結果: 古いデータで判定したか（basisStale）を、保存・読み取りで往復する（true・false）。項目がない以前の保存も、そのまま読める |
| I-repository-contract-221 | Repository の契約（$name） | 評価結果: 観点・視点・期間ごとの最新を上書き保存し、状態の変化を記録できる |
| I-repository-contract-222 | Repository の契約（$name） > 日ごとの収穫数（ADR-0028 の D-4） | 保存・取得でき、保存のない設備は undefined（評価結果の一覧には、含まれない） |
| I-repository-contract-223 | Repository の契約（$name） > 日ごとの収穫数（ADR-0028 の D-4） | 更新日時が古い保存は、新しい保存を上書きしない。同じ日時・新しい日時は、上書きする |
| I-repository-contract-224 | Repository の契約（$name） > 日ごとの収穫数（ADR-0028 の D-4） | 更新日時は、ミリ秒の違い（同じ秒の中）でも、時刻の順で比べる |
| I-repository-contract-077 | Repository の契約（$name） > 日ごとの収穫数（ADR-0028 の D-4） | 一覧: 指定した設備のうち、保存のあるものだけを、指定した順に返す（重複・保存のない設備・空の指定も扱える） |
| I-repository-contract-078 | Repository の契約（$name） > 日ごとの収穫数（ADR-0028 の D-4） | 設備の削除（deleteByEquipment）で、その設備の項目も消える。ほかの設備は残る |
| I-repository-contract-079 | Repository の契約（$name） > 通知 | 取り込みの失敗の項目（通知の重複の抑制）を、重複抑制のキーごとに保存・読み出し・削除できる（空にすると削除） |
| I-repository-contract-080 | Repository の契約（$name） > 通知 | 新しい順に一覧でき、種別・既読／未読で絞り込める。既読は利用者ごと |
| I-repository-contract-081 | Repository の契約（$name） > 通知 | 未読の件数は、利用者ごとに数える |
| I-repository-contract-082 | Repository の契約（$name） > 通知 | 存在しない通知を既読にすると false を返す |
| I-repository-contract-083 | Repository の契約（$name） > 通知 | 一括で既読にでき、絞り込みの範囲のみ既読にする |
| I-repository-contract-084 | Repository の契約（$name） > 通知 | 一括既読は、until 以前（ちょうどを含む）に作成された通知だけを既読にする。範囲の未読の件数と一致する |
| I-repository-contract-085 | Repository の契約（$name） > 通知 | 範囲の未読の件数: 絞り込みなしは、すべての未読。既読だけの範囲（READ）は、0。通知一覧も until で絞れる |
| I-repository-contract-086 | Repository の契約（$name） > 通知 > 閲覧範囲（ハウス） | 一覧: 指定したハウスの通知だけ（ハウスなしの通知は含めない）。空の指定は何も返さない。指定なしは全部 |
| I-repository-contract-087 | Repository の契約（$name） > 通知 > 閲覧範囲（ハウス） | 一覧: ページ分割（1 件ずつ）でも、範囲外の通知を飛ばして、範囲内の通知を、漏れなく返す |
| I-repository-contract-088 | Repository の契約（$name） > 通知 > 閲覧範囲（ハウス） | 未読の件数: ハウスごとのカウンターの合計。指定なしは、全体。既読にすると、そのハウスの分が減る。ほかの利用者は、変わらない |
| I-repository-contract-089 | Repository の契約（$name） > 通知 > 閲覧範囲（ハウス） | 範囲の未読の件数・一括既読: 指定したハウスの通知だけ（件数と、既読にした件数が一致する）。ほかのハウス・ハウスなしは、未読のまま |
| I-repository-contract-090 | Repository の契約（$name） > 通知 > 閲覧範囲（ハウス） | 一括既読（範囲の指定なし）でも、ハウスごとのカウンターが合う |
| I-repository-contract-091 | Repository の契約（$name） > 通知 | 同じ重複抑制のキーの、最新の通知を取得できる |
| I-repository-contract-092 | Repository の契約（$name） > 通知 | 通知のメモ: 追記でき、通知ごとに、入力の古い順に取得できる。件数は、通知ごとに数える |
| I-repository-contract-093 | Repository の契約（$name） > 通知 | 状態変化の通知の日時: 指定した日時より新しい状態変化の通知の、設備・観点・評価の種類・作成日時を、古い順に返す |
| I-repository-contract-094 | Repository の契約（$name） > 通知 | 配信が未完了の通知: Web Push のまとめの状態が未完了（PENDING）の通知と、購読ごとの状態を持たない以前の形式の失敗だけを返す |
| I-repository-contract-095 | Repository の契約（$name） | 取り込み: ファイルごとに、最新の版の記録だけを持つ。同じ識別子・同じハッシュを、取り込み済みとして判定できる |
| I-repository-contract-096 | Repository の契約（$name） | 取り込みログ: 新しい順に一覧でき、取り込み元で絞り込める。設備ごとのログは、その取り込み元の絞り込みに含まれる |
| I-repository-contract-097 | Repository の契約（$name） | 取り込みログ: 設備・結果・期間で絞り込める。設備を指定すると、その設備のログと、指定した取り込み元の（設備に結びつかない）ログを返す。条件つきでも、ページを送れる |
| I-repository-contract-098 | Repository の契約（$name） | 取り込み: 取り込み元の最終の開始日時を、記録・取得できる。古い日時で戻さない。ログの追加では、変わらない |
| I-repository-contract-099 | Repository の契約（$name） | 取り込み: 設備ごとの最終の実行（開始・終了・結果・最後の成功・最後にデータが取れた日時）を、上書きで 1 件ずつ記録・取得できる。新しい実行だけで更新し、空の指定は何もしない |
| I-repository-contract-100 | Repository の契約（$name） > ハウス別のログ（一般ユーザーが、閲覧できるハウスの分だけを見る） | 取り込みログ: ハウスごとの記録を、指定したハウスの分だけ、新しい順に返す。ハウスの記録がないログは、含めない |
| I-repository-contract-101 | Repository の契約（$name） > ハウス別のログ（一般ユーザーが、閲覧できるハウスの分だけを見る） | 取り込みログ: ハウス別の一覧は、ページで続きを取れ、同じログの複数のハウスを、取りこぼさない |
| I-repository-contract-102 | Repository の契約（$name） > ハウス別のログ（一般ユーザーが、閲覧できるハウスの分だけを見る） | 取り込みログ: 全体のログ（管理者向け）は、ハウスごとの内訳を含めて、そのまま返す |
| I-repository-contract-103 | Repository の契約（$name） > ハウス別のログ（一般ユーザーが、閲覧できるハウスの分だけを見る） | 連携ログ: ハウスごとの記録を、指定したハウスの分だけ、新しい順に返す。ハウスの記録がないログは、含めない |
| I-repository-contract-104 | Repository の契約（$name） | 連携キュー: 次の試行の日時が来た、送信済みでない項目を、積んだ順に返す |
| I-repository-contract-105 | Repository の契約（$name） | 連携キュー: 期限切れの項目は、送信の対象にも、戻す対象にも含めず、状態ごとの件数に数える |
| I-repository-contract-106 | Repository の契約（$name） | 連携キュー: 次の試行の日時が先の、保留・失敗の項目だけを、積んだ順に返す（送信に成功した後に、すぐ送る対象） |
| I-repository-contract-107 | Repository の契約（$name） | 連携ログ: 新しい順に一覧できる |
| I-repository-contract-108 | Repository の契約（$name） | 変更履歴: 操作種別・変更者・期間で絞り込める（新しい順） |
| I-repository-contract-109 | Repository の契約（$name） | ユーザー: 保存・取得・一覧・削除できる |
| I-repository-contract-110 | Repository の契約（$name） | ユーザー: 「パスワードの変更が必要」の印（mustChangePassword）を、保存して、取得できる。印のない記録は、印なしのまま（既存のユーザー） |
| I-repository-contract-111 | Repository の契約（$name） | 閲覧の割り当て（ハウスごと）: 保存・取得・一覧・削除ができ、同じハウスは上書きする。ハウスの識別子の順に返す |
| I-repository-contract-112 | Repository の契約（$name） | Web Push の購読: 有効なものだけ返し、無効化・利用者ごとの削除ができる |
| I-repository-contract-113 | Repository の契約（$name） | Web Push の購読: 利用者ごとに一覧でき（無効を含む）、識別子で削除できる。同じ識別子は上書きする |
| I-repository-contract-114 | Repository の契約（$name） > 手動入力（1回の入力） | 保存・取得でき、一覧は、論理削除を除き、計測日時の新しい順（既定）で返す。同じ識別子は上書きする |
| I-repository-contract-115 | Repository の契約（$name） > 手動入力（1回の入力） | カテゴリ・設備・期間・アプリ側の条件（matches）で絞り込める |
| I-repository-contract-116 | Repository の契約（$name） > 手動入力（1回の入力） | 計測日時・カテゴリ・入力者で並べ替えられる（同じ値は、計測日時の新しい順） |
| I-repository-contract-117 | Repository の契約（$name） > 手動入力（1回の入力） | ページ分割し、不正なカーソルは入力不正にする |
| I-repository-contract-118 | Repository の契約（$name） | 設定: キーごとに値を保存・取得できる。未設定は undefined |
| I-repository-contract-119 | ファイル永続化 | 日ごとの収穫数を、再起動後も保持する。保存の条件（古い更新日時が負ける）も、読み込み後に働く |
| I-repository-contract-120 | Repository の契約（$name） | 連携キュー: 同じ項目の状態を、同時に別の状態へ更新しても、状態ごとの件数の合計が、項目数からずれない |
| I-repository-contract-121 | Repository の契約（$name） | 連携キュー: 同じ項目を、同時に積んでも、状態ごとの件数は、1 件分だけ増える |
| I-repository-contract-122 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 保存済みの記録がないことを期待して保存できる。すでにあれば、競合（409）で、書かない |
| I-repository-contract-123 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 保存済みの版と一致するときだけ保存する。一致しなければ、競合（409）で、書かない |
| I-repository-contract-124 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 同じ版からの同時の保存は、片方だけが成功する |
| I-repository-contract-125 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 記録がないことを期待した同時の保存も、片方だけが成功する |
| I-repository-contract-126 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 削除: 保存済みの版と一致するときだけ削除する。一致しなければ、競合で、残す |
| I-repository-contract-127 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 削除: 記録がないことを期待するときは、記録がなければ何もしない。あれば、競合で、残す |
| I-repository-contract-128 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 削除: 記録がない（削除済み）のに、版を指定すると、競合 |
| I-repository-contract-129 | Repository の契約: 条件つき保存（$name） > 判断基準の条件つき保存・削除（版: CUSTOM-n） | 同じ版からの同時の「削除」と「保存」は、片方だけが成功する |
| I-repository-contract-130 | Repository の契約: 条件つき保存（$name） > 閲覧の割り当ての条件つき保存（版） | 記録がない（版 0）ときに保存でき、版は 1 になる。続けて、読んだ版で保存すると、版が進む |
| I-repository-contract-131 | Repository の契約: 条件つき保存（$name） > 閲覧の割り当ての条件つき保存（版） | 版のない既存の記録は、版 0 として扱う（移行不要） |
| I-repository-contract-132 | Repository の契約: 条件つき保存（$name） > 閲覧の割り当ての条件つき保存（版） | 版が合わなければ、競合（409）で、書かない。引数の記録の version は無視する |
| I-repository-contract-133 | Repository の契約: 条件つき保存（$name） > 閲覧の割り当ての条件つき保存（版） | 同じ版からの同時の保存は、片方だけが成功する（記録がないときも、版のない既存の記録のときも） |
| I-repository-contract-149 | Repository の契約（$name） | ユーザー: recordLogin は、lastLoginAt だけを更新し、ほかの項目（ロールなど）は変えない |
| I-repository-contract-150 | Repository の契約（$name） | ユーザー: recordLogin は、存在しないユーザーを作らない（削除済みのユーザーを復活させない） |
| I-repository-contract-151 | Repository の契約（$name） | ユーザー: recordLogin は、版（version）を変えない。直後の版つきの更新は、読んだ版のまま成功する |
| I-repository-contract-173 | Repository の契約（$name） > 通知 > 重複抑制つきの追加（addUnlessSuppressed） | 同じキーの最新が、抑制の開始時刻より新しければ、追加しない。前提: 同じ重複抑制のキーの通知（01:00）を 1 件追加。操作: 開始時刻 00:30 で、同じキーの別の通知（02:00）を `addUnlessSuppressed`。期待: false。最新は元の通知のまま。追加した通知は取得できない。未読件数は 1 |
| I-repository-contract-174 | Repository の契約（$name） > 通知 > 重複抑制つきの追加（addUnlessSuppressed） | 最新が、開始時刻と同じか古ければ追加し、最新が新しい通知になる。前提: 同じキーの通知（01:00）を 1 件追加。操作: 開始時刻 01:00 で、同じキーの別の通知（02:00）を `addUnlessSuppressed`。期待: true（境界は期間の外）。最新は新しい通知。未読件数は 2 |
| I-repository-contract-175 | Repository の契約（$name） > 通知 > 重複抑制つきの追加（addUnlessSuppressed） | 同じキーが、まだない場合は、追加する。操作: 空の状態で `addUnlessSuppressed`。期待: true。最新が追加した通知 |
| I-repository-contract-176 | Repository の契約（$name） > 通知 > 重複抑制つきの追加（addUnlessSuppressed） | 同じキーを同時に追加しても、通知は 1 件だけ作られる。操作: 同じキーで ID の違う通知 6 件を、`Promise.all` で同時に `addUnlessSuppressed`（DynamoDB Local では、本物の競合になる）。期待: true は 1 件だけ。保存された通知は 1 件で、最新と同じ。未読件数は 1 |
| I-repository-contract-179 | Repository の契約（$name） > ユーザー: 版つきの更新・削除（同時の更新との競合） | 更新: 版が一致すれば、版を 1 増やして保存する（版のない記録は 0 から）。読み捨てる版は、渡した記録の version |
| I-repository-contract-180 | Repository の契約（$name） > ユーザー: 版つきの更新・削除（同時の更新との競合） | 更新: 版が違う・記録がないときは、競合（ConcurrencyConflictError）で、何も書かない |
| I-repository-contract-181 | Repository の契約（$name） > ユーザー: 版つきの更新・削除（同時の更新との競合） | 更新: 証人の版が違う・証人の記録がないときは、競合で、対象も書かない |
| I-repository-contract-182 | Repository の契約（$name） > ユーザー: 版つきの更新・削除（同時の更新との競合） | 削除: 版が一致すれば、消す。違う・記録がない・証人の版が違うときは、競合で、何も消さない |
| I-repository-contract-183 | Repository の契約（$name） > ユーザー: 版つきの更新・削除（同時の更新との競合） | 同時の降格: 2 人の管理者が、互いを、証人にして、同時に降格すると、どちらか一方だけが成功する（管理者は 0 人にならない） |
| I-repository-contract-184 | Repository の契約（$name） > ユーザー: 版つきの更新・削除（同時の更新との競合） | 同時の削除: 2 人の管理者が、互いを、証人にして、同時に削除すると、どちらか一方だけが成功する |
| I-repository-contract-185 | Repository の契約（$name） > ユーザー: 版つきの更新・削除（同時の更新との競合） | 同時の更新: 同じ版からの 2 つの更新は、どちらか一方だけが成功する（更新の消失を防ぐ） |
| I-repository-contract-186 | Repository の契約（$name） | 評価の種類ごとのステータスの変化: 最終ステータスの変化とは別に、評価の種類ごとに、最後の変化と古い順の履歴を持つ（ADR-0033） |
| I-repository-contract-225 | Repository の契約（$name） > 通知 > 同時刻の通知の順序 | 作成日時が同じ通知は、通知 ID の降順に並ぶ（追加の順に依らない） |
| I-repository-contract-226 | Repository の契約（$name） > 通知 > 同時刻の通知の順序 | 重複抑制のキーの最新は、作成日時が同じなら、通知 ID が大きい方（追加の順に依らない） |
| I-repository-contract-227 | Repository の契約（$name） | 取り込みログ: 開始日時が同じログは、ログ ID の降順に並ぶ（全体・ハウス別とも。追加の順に依らない） |
| I-repository-contract-228 | Repository の契約（$name） > 手動入力（1回の入力） > 入力・観測値・連携キューの不可分な書き込み（commitWrite） | 入力・観測値・連携キューの項目を、まとめて書く（連携の件数・最終の手動入力の日時・一覧にも反映する） |
| I-repository-contract-229 | Repository の契約（$name） > 手動入力（1回の入力） > 入力・観測値・連携キューの不可分な書き込み（commitWrite） | ほかの入力の、論理削除でない観測値と、一意キーが重なるときは、ManualEntryKeyConflictError で、何も書かない |
| I-repository-contract-230 | Repository の契約（$name） > 手動入力（1回の入力） > 入力・観測値・連携キューの不可分な書き込み（commitWrite） | 論理削除済みの観測値の一意キーは、別の入力が使える |
| I-repository-contract-231 | Repository の契約（$name） > 手動入力（1回の入力） > 入力・観測値・連携キューの不可分な書き込み（commitWrite） | 修正: 同じ入力の、修正前（論理削除）と修正後の観測値が、同じ一意キーでも書ける（あとのものを残す）。計測日時を変えると、古い位置は論理削除し、新しい位置は有効にして、入力の位置も移る |
| I-repository-contract-232 | Repository の契約（メモリ） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | ハウスのない通知にハウスを補い、ハウス別の未読の件数に反映する。求められない通知は、補わない。前提: ハウスのない通知 4 件（ハウス 1 の設備 2 件・ハウス 2 の設備 1 件・ハウスを求められない 1 件。user-1 が 1 件を既読）。操作: `rebuildFacilityIndex`（`dryRun: false`、利用者 2 人）。期待: 補う前は、ハウス別の未読が 0。結果は、確認 4・補った 3・ハウス 2・利用者 2。ハウス別の未読が、[1, 1, 2, 1]。求められない通知は、ハウスを補わない |
| I-repository-contract-233 | Repository の契約（メモリ） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | dryRun: 書き込まず、補う件数と、確認した件数だけを返す。操作: 同じ前提で `dryRun: true`。期待: 結果は、確認 4・補った 3・ハウス 2・利用者 2。ハウス別の未読は 0 のまま。通知にハウスを補わない |
| I-repository-contract-234 | Repository の契約（メモリ） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | 2 回続けて実行しても同じ（2 回目は、補う通知がない）。操作: `dryRun: false` を 2 回。期待: 2 回目の結果は、確認 4・補った 0・ハウス 2・利用者 2。ハウス別の未読が、1 回目の後と同じ |
| I-repository-contract-235 | Repository の契約（メモリ） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | 通知がない・利用者がいなくても動く（件数は 0）。操作: 通知なしで実行 → 件数がすべて 0。利用者 0 人で実行 → 確認 4・補った 3・利用者 0 |
| I-repository-contract-236 | Repository の契約（ファイル永続化） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | ハウスのない通知にハウスを補い、ハウス別の未読の件数に反映する。求められない通知は、補わない。前提: ハウスのない通知 4 件（ハウス 1 の設備 2 件・ハウス 2 の設備 1 件・ハウスを求められない 1 件。user-1 が 1 件を既読）。操作: `rebuildFacilityIndex`（`dryRun: false`、利用者 2 人）。期待: 補う前は、ハウス別の未読が 0。結果は、確認 4・補った 3・ハウス 2・利用者 2。ハウス別の未読が、[1, 1, 2, 1]。求められない通知は、ハウスを補わない |
| I-repository-contract-237 | Repository の契約（ファイル永続化） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | dryRun: 書き込まず、補う件数と、確認した件数だけを返す。操作: 同じ前提で `dryRun: true`。期待: 結果は、確認 4・補った 3・ハウス 2・利用者 2。ハウス別の未読は 0 のまま。通知にハウスを補わない |
| I-repository-contract-238 | Repository の契約（ファイル永続化） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | 2 回続けて実行しても同じ（2 回目は、補う通知がない）。操作: `dryRun: false` を 2 回。期待: 2 回目の結果は、確認 4・補った 0・ハウス 2・利用者 2。ハウス別の未読が、1 回目の後と同じ |
| I-repository-contract-239 | Repository の契約（ファイル永続化） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | 通知がない・利用者がいなくても動く（件数は 0）。操作: 通知なしで実行 → 件数がすべて 0。利用者 0 人で実行 → 確認 4・補った 3・利用者 0 |
| I-repository-contract-240 | Repository の契約（DynamoDB） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | ハウスのない通知にハウスを補い、ハウス別の未読の件数に反映する。求められない通知は、補わない。前提: ハウスのない通知 4 件（ハウス 1 の設備 2 件・ハウス 2 の設備 1 件・ハウスを求められない 1 件。user-1 が 1 件を既読）。操作: `rebuildFacilityIndex`（`dryRun: false`、利用者 2 人）。期待: 補う前は、ハウス別の未読が 0。結果は、確認 4・補った 3・ハウス 2・利用者 2。ハウス別の未読が、[1, 1, 2, 1]。求められない通知は、ハウスを補わない |
| I-repository-contract-241 | Repository の契約（DynamoDB） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | dryRun: 書き込まず、補う件数と、確認した件数だけを返す。操作: 同じ前提で `dryRun: true`。期待: 結果は、確認 4・補った 3・ハウス 2・利用者 2。ハウス別の未読は 0 のまま。通知にハウスを補わない |
| I-repository-contract-242 | Repository の契約（DynamoDB） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | 2 回続けて実行しても同じ（2 回目は、補う通知がない）。操作: `dryRun: false` を 2 回。期待: 2 回目の結果は、確認 4・補った 0・ハウス 2・利用者 2。ハウス別の未読が、1 回目の後と同じ |
| I-repository-contract-243 | Repository の契約（DynamoDB） > 通知 > ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う） | 通知がない・利用者がいなくても動く（件数は 0）。操作: 通知なしで実行 → 件数がすべて 0。利用者 0 人で実行 → 確認 4・補った 3・利用者 0 |
| I-repository-contract-244 | Repository の契約（メモリ） > 通知 > 閲覧範囲（ハウス） | 一覧: 設備を指定すると、その設備の通知だけ（設備のない通知は含めない）。種別・既読・ハウスの範囲と、組み合わせられる |
| I-repository-contract-245 | Repository の契約（ファイル永続化） > 通知 > 閲覧範囲（ハウス） | 一覧: 設備を指定すると、その設備の通知だけ（設備のない通知は含めない）。種別・既読・ハウスの範囲と、組み合わせられる |
| I-repository-contract-246 | Repository の契約（DynamoDB） > 通知 > 閲覧範囲（ハウス） | 一覧: 設備を指定すると、その設備の通知だけ（設備のない通知は含めない）。種別・既読・ハウスの範囲と、組み合わせられる |

## `tests/integration/request-limits.test.ts`

### 概要

リクエストの入力の上限の結合テスト。巨大な入力を、API の入口で 400（VALIDATION_ERROR）にする（手動入力の項目数、一覧のカーソルの長さ）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-request-limits-001 | リクエストの入力の上限 | 手動入力の項目が 51 件なら、400（VALIDATION_ERROR）。fields に items を含み、何も保存しない |
| I-request-limits-002 | リクエストの入力の上限 | 手動入力の項目が 50 件でも、項目の検証（カテゴリに属さない項目）で 400 になる（上限の検査は通る） |
| I-request-limits-003 | リクエストの入力の上限 | 修正（PUT）も、項目が 51 件なら 400 |
| I-request-limits-004 | リクエストの入力の上限 | カーソルが 1001 文字なら 400（VALIDATION_ERROR） |

## `tests/integration/role-access.test.ts`

### 概要

ロール（管理者・一般）ごとの認可と、本人によるユーザー名の編集の結合テスト（ADR-0013。FR-9.5・FR-9.6・FR-9.7。UC-14）。 既定のロール（`admin`＝全権限、`general`＝手動入力のみ）で、Hono アプリ（app.request）から確かめる。 一般が使えない操作は、ルート一覧（route-table.ts）から導き、増えたルートも、自動で確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-role-access-001 | ロールごとの認可（既定のロール。ADR-0013） | 管理者は、すべての権限を持つ。一般は、手動入力の権限だけを持つ（ログインの応答に、ロールと権限の一覧が含まれる） |
| I-role-access-002 | ロールごとの認可（既定のロール。ADR-0013） > 一般が使えない操作は、API の入口で拒否する（403 FORBIDDEN） | 管理者のみの操作が、ルート一覧にある（権限のあるルートが、一般に開かれていない） |
| I-role-access-003 | ロールごとの認可（既定のロール。ADR-0013） > 一般が使えない操作は、API の入口で拒否する（403 FORBIDDEN） | 〈…〉: 一般は拒否され、管理者は拒否されない |
| I-role-access-004 | ロールごとの認可（既定のロール。ADR-0013） > 一般が使えない操作は、API の入口で拒否する（403 FORBIDDEN） | 〈…〉: 一般も、権限による拒否はされない |
| I-role-access-005 | ロールごとの認可（既定のロール。ADR-0013） | 取り込みの設定・状況・ログと、連携のログの閲覧は、管理者のみ（ADR-0013。一般への開放は、設備ごとに絞れるようになってから） |
| I-role-access-006 | ロールごとの認可（既定のロール。ADR-0013） | 一般は、割り当てられたハウスのダッシュボード・設備・通知・観測値を閲覧でき、手動入力の一覧も読める（割り当ては） |
| I-role-access-007 | 自身のユーザー情報の編集（PUT /auth/profile。FR-9.7） | 一般も、自分のユーザー名を変えられる。ロール・ユーザー ID は、変わらない |
| I-role-access-008 | 自身のユーザー情報の編集（PUT /auth/profile。FR-9.7） | ロール・ユーザー ID・パスワードを送っても、変わらない（ユーザー名だけを受け付ける） |
| I-role-access-009 | 自身のユーザー情報の編集（PUT /auth/profile。FR-9.7） | 管理者も、自分のユーザー名を変えられる（ロールは、管理者のまま） |
| I-role-access-010 | 自身のユーザー情報の編集（PUT /auth/profile。FR-9.7） | ユーザー名が不正（〈…〉）なら、400 で拒否し、変更しない |
| I-role-access-011 | 自身のユーザー情報の編集（PUT /auth/profile。FR-9.7） | ログインしていなければ、拒否する（401） |
| I-role-access-012 | 自身のユーザー情報の編集（PUT /auth/profile。FR-9.7） | 管理者が決めたパスワードの変更が済むまでは、できない（403 PASSWORD_CHANGE_REQUIRED） |
| I-role-access-013 | 自身のユーザー情報の編集（PUT /auth/profile。FR-9.7） | 変更の履歴（操作履歴）に、変更前・変更後のユーザー名を残す |
| I-role-access-014 | 他人のユーザー情報・ロールは、一般には変えられない | 一般は、ユーザー管理（一覧・登録・変更・削除）を使えない。自分のロールも、管理者に変えられない |

## `tests/integration/runtime-resilience.test.ts`

### 概要

実行時の耐障害性の結合・単体テスト。 外部通信のタイムアウト、設備単位の評価の失敗の分離、評価の直列化、内部のデータ不整合のエラー形式。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-runtime-resilience-001 | withTimeout（外部通信のタイムアウト） | 時間内に完了すれば、結果を返す。失敗は、そのまま伝える |
| I-runtime-resilience-002 | withTimeout（外部通信のタイムアウト） | 時間内に完了しなければ、OperationTimeoutError で失敗させる |
| I-runtime-resilience-003 | withTimeout（外部通信のタイムアウト） | 0 以下なら、タイムアウトを設けない。Error でない値の失敗は、Error にして伝える |
| I-runtime-resilience-004 | errorLogFields（失敗のログ用のフィールド） | エラーの種類・メッセージ・原因・スタック（長さを限る）を返す |
| I-runtime-resilience-005 | errorLogFields（失敗のログ用のフィールド） | Error でない値・文字列の原因・スタックがない場合も扱える |
| I-runtime-resilience-006 | スケジューラのジョブの最大実行時間 | ジョブが応答しなくても、時間が過ぎたら失敗として記録し、次のジョブを実行する（全ジョブが止まらない） |
| I-runtime-resilience-007 | 農業情報基盤・Web Push の通信のタイムアウト | 農業情報基盤が応答しなければ、タイムアウトして「保留」にする（連携の処理が止まらない） |
| I-runtime-resilience-008 | 農業情報基盤・Web Push の通信のタイムアウト | Web Push の配信が応答しなければ、配信の失敗として記録する（再送の対象） |
| I-runtime-resilience-009 | 評価 | 1つの設備の評価が失敗しても、残りの設備を評価し、失敗した設備をログに残してから、最初の失敗を伝える |
| I-runtime-resilience-010 | 評価 | 評価を同時に実行しない。実行中に重なった要求は、実行が終わってから、1回にまとめて実行する |
| I-runtime-resilience-011 | エラーの応答 | 入力の検証の失敗（本文・クエリ・パスのパラメータ）は、400 を返す |
| I-runtime-resilience-012 | エラーの応答 | 保存済みのデータの不整合（内部の検証の失敗）は、入力の誤りではなく、500 とし、原因をログに残す |

## `tests/integration/secret-store-wiring.test.ts`

### 概要

秘密情報の保管先の組み立て（ADR-0016 の D-55）の結合テスト。 設定（CREDENTIAL_STORE）で、パラメータストア（ssm）かメモリかを選ぶ。パラメータストアのクライアントは、偽物に差し替える。 失敗しても、値が、ログに出ないことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-secret-store-wiring-001 | 秘密情報の保管先（コンテナの組み立て） | 既定は、メモリ。書き込んだ値を読め、状態は設定済みになる（パラメータストアには、接続しない） |
| I-secret-store-wiring-002 | 秘密情報の保管先（コンテナの組み立て） | CREDENTIAL_STORE=ssm は、パラメータストアの、環境のパスの下に、SecureString で書き込み、読み取る |
| I-secret-store-wiring-003 | 秘密情報の保管先（コンテナの組み立て） | パラメータストアの失敗は、エラーの種類の名前だけをログに残し、値・AWS のエラーの内容は、ログにもエラーにも出さない |

## `tests/integration/security-hardening.test.ts`

### 概要

セキュリティの強化の結合テスト。 開発用 API の既定無効、ユーザー削除・パスワード再設定時のセッションと Web Push 購読の失効、 接続元の識別（信頼するプロキシの設定）、入力の長さの上限。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-security-hardening-001 | 開発用 API の有効化 | 環境変数で明示しなければ、開発用 API を登録しない（ログイン済みでも 404） |
| I-security-hardening-002 | 開発用 API の有効化 | DEV_API_ENABLED=true と明示すると、ローカル・テストでは有効になる |
| I-security-hardening-003 | ユーザー削除・パスワード再設定とセッション | ユーザーを削除すると、そのユーザーの Web Push の購読も削除する |
| I-security-hardening-004 | ユーザー削除・パスワード再設定とセッション | 削除したユーザーと同じIDで再登録しても、削除前のアクセス・リフレッシュトークンは使えない |
| I-security-hardening-005 | ユーザー削除・パスワード再設定とセッション | パスワードを再設定すると、発行済みのアクセス・リフレッシュトークンを失効する |
| I-security-hardening-006 | ユーザー削除・パスワード再設定とセッション | パスワードを変えない更新（名称・ロール）では、セッションを失効しない |
| I-security-hardening-007 | ユーザー削除・パスワード再設定とセッション | 自分のパスワードを再設定した場合、操作に使った現在のセッションだけを残し、ほかのセッションは失効する |
| I-security-hardening-008 | ログインの試行回数の制限は、環境変数で変えられる（D-44） | LOGIN_FAILURE_LIMIT=2・LOGIN_FAILURE_WINDOW_MINUTES=1: 2 回の失敗で拒否（429）し、1 分後に、再び試行できる |
| I-security-hardening-009 | ログインの試行回数の制限は、環境変数で変えられる（D-44） | 回数を緩める（LOGIN_FAILURE_LIMIT=8）と、既定の 5 回を超えても、拒否しない。8 回で拒否する |
| I-security-hardening-010 | 接続元の識別（ログインの試行回数の制限） | 既定（信頼するプロキシなし）では、X-Forwarded-For を信頼せず、値を変えても制限を回避できない |
| I-security-hardening-011 | 接続元の識別（ログインの試行回数の制限） | 信頼するプロキシが1段のとき、末尾（プロキシが付けた値）を接続元にし、先頭の偽装では回避できない |
| I-security-hardening-012 | 接続元の識別（ログインの試行回数の制限） | 信頼するプロキシの段数より、ヘッダーの値が少ない場合は、ヘッダーを使わない |
| I-security-hardening-013 | 接続元の識別（ログインの試行回数の制限） | 接続元のヘッダー（CLIENT_IP_HEADER）を指定したとき、そのヘッダーの IP を接続元にする。X-Forwarded-For が変わっても、回避できない |
| I-security-hardening-014 | 接続元の識別（ログインの試行回数の制限） | 接続元が IPv6 のとき、同じ /64 の別のアドレスや表記を使っても、制限を回避できない。別の /64 は、影響を受けない |
| I-security-hardening-015 | 接続元の識別（ログインの試行回数の制限） | 接続元のヘッダーの値が IP でないときは、使わず、ユーザーID単位に切り替える（偽の値で、回避できない） |
| I-security-hardening-016 | 接続元の識別（ログインの試行回数の制限） | 接続元を取得できない環境では、ユーザーID単位で数え、1人の失敗がほかの利用者のログインを止めない |
| I-security-hardening-017 | 入力の長さの上限 | パスワード・リフレッシュトークン・ユーザーIDが長すぎる場合は、検証せずに 400 にする |
| I-security-hardening-018 | 入力の長さの上限 | リフレッシュトークンは、4096 文字まで、検証に進む（Cognito のトークンは、1,000 文字を超える） |
| I-security-hardening-019 | 入力の長さの上限 | ユーザー登録・再設定のパスワードにも上限がある |

## `tests/integration/simulation-day-flow.test.ts`

### 概要

シミュレーション（`pnpm simulate`）の一日の流れの結合テスト。仮想の時計で、標準シナリオの 12:00〜14:30 を高速に流し、 実際のファイルサーバー（手元の HTTP サーバー。中核は、開発サイトと同じ）へ、シミュレーションが、ロボットと同じ `PUT` で置き、 取り込み（JB-01）が読んで観測値にし、評価（JB-02）が、13:00 台の収穫異常と、13:20 前後の高温から、通知（STATUS_CHANGE）を作るところまでを確かめる。 確認用シナリオ（`recurrence-check`）では、「現在」の 異常 → 正常 → 注意 が、再発として通知されること（ADR-0033）を確かめる。 保管先・秘密情報は、メモリ。実際の AWS には、接続しない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-simulation-day-flow-001 | シミュレーションの一日の流れ（置く → 取り込み → 評価 → 通知） | 12:00〜14:30 を流すと、毎回の取り込みで新しい観測値が増え、昼の高温（注意 → 異常）と、13:00 台のロボットの異常が、通知になる |
| I-simulation-day-flow-002 | シミュレーションの一日の流れ（置く → 取り込み → 評価 → 通知） | 確認用シナリオ（recurrence-check）を、倍速 10 で 08:00〜16:50 流すと、収穫速度・環境適応性の「現在」の 異常 → 正常 → 注意 が、それぞれ再発として通知になる |
| I-simulation-day-flow-003 | シミュレーションの一日の流れ（置く → 取り込み → 評価 → 通知） | 標準シナリオの 12:00〜14:30 を流すと、終了の時刻が来た介入記録が、通常の記録と同じ経路で保存され、通知つきの記録は、その設備の通知に紐づく（開始が通知の作成より前にならない） |

## `tests/integration/unknown-reason-query.test.ts`

### 概要

「不明」の理由（`unknownReason`）と、「現在」の基準の時刻（`basisObservedAt`）・古いデータで判定したか（`basisStale`）を、API （ダッシュボード・観点の詳細）で返す結合テスト（ADR-0028 の D-1）。項目がない保存済みの結果の「不明」は、データ不足として返し、 `basisStale` の項目がない「現在」は、古くないもの（false）として返す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-unknown-reason-query-001 | ダッシュボード: 「不明」の理由と、「現在」の基準の時刻 | 「現在」に、「不明」の理由（待てば解消する）を返す。基準の時刻は、使った値がないので null |
| I-unknown-reason-query-002 | ダッシュボード: 「不明」の理由と、「現在」の基準の時刻 | 以前に保存した、収穫精度の「現在」の結果（件数不足の「不明」）は、無視する（current は null） |
| I-unknown-reason-query-003 | ダッシュボード: 「不明」の理由と、「現在」の基準の時刻 | 「現在」に、使った最新の値の計測日時を返す。「不明」でなければ、理由は null |
| I-unknown-reason-query-004 | ダッシュボード: 「不明」の理由と、「現在」の基準の時刻 | 古いデータで判定した「現在」: 状態は判定した状態（注意）で、`basisStale` は true。指標の判定の印も付く。状態の合成（悪い方）も、この状態を使う |
| I-unknown-reason-query-005 | ダッシュボード: 「不明」の理由と、「現在」の基準の時刻 | 「期間の評価」の区画に、理由を返す。以前の保存（項目がない）の「不明」は、データ不足 |
| I-unknown-reason-query-006 | ダッシュボード: 「不明」の理由と、「現在」の基準の時刻 | まだ評価していない観点の「不明」は、データ不足 |
| I-unknown-reason-query-007 | 観点の詳細: 「不明」の理由と、「現在」の基準の時刻 | 診断の「現在」「期間の評価」に、理由と基準の時刻を返す（以前の保存の「不明」は、データ不足） |
| I-unknown-reason-query-008 | 観点の詳細: 「不明」の理由と、「現在」の基準の時刻 | 「現在」の基準の時刻（最新の値の計測日時）と、「不明」でない結果の理由（null）を返す |
| I-unknown-reason-query-009 | 観点の詳細: 「不明」の理由と、「現在」の基準の時刻 | 古いデータで判定した「現在」: 判定した状態（注意）と、`basisStale`（true）・計測日時を返す。指標の判定も返す |

## `tests/integration/unregistered-status-codes.test.ts`

### 概要

未登録のコード値（SC-12-5。UC-08・UC-17。ADR-0017 の D-23）の結合テスト。 取り込みで、定義にないステータスコードを、不正の品質で保存した観測値から、コード値ごとに（件数・最終の日時）記録し、 `GET /status-codes/unregistered`（管理者のみ）で返す。登録済み（論理削除でない）のコード値は、読むときに除く。 合成データ（ダミーのコード値）だけを使う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-unregistered-status-codes-001 | 取り込み: 未登録のコード値の記録（UC-08） | 不正で保存した、定義にないステータスコードを、コード値ごとに、件数・最終の日時つきで記録する。登録済みのコード値は、記録しない |
| I-unregistered-status-codes-002 | 取り込み: 未登録のコード値の記録（UC-08） | 新しい計測日時の同じ値は、件数を加算し、最終の日時を更新する。変わらないファイルの再取り込みと、同じ内容の再読み込みは、加算しない |
| I-unregistered-status-codes-003 | 取り込み: 未登録のコード値の記録（UC-08） | ファイルの内容が変わっても、変わっていない観測値（同じ一意キー・同じ値・同じ品質）は、もう一度、数えない |
| I-unregistered-status-codes-004 | 取り込み: 未登録のコード値の記録（UC-08） | 論理削除したコード値は、未登録として記録する |
| I-unregistered-status-codes-005 | 取り込み: 未登録のコード値の記録（UC-08） | 不正でない値（有効・欠損・数値の不正・ほかの項目の不正）は、記録しない |
| I-unregistered-status-codes-006 | 取り込み: 未登録のコード値の記録（UC-08） | 値は 100 文字で切って記録する（登録できない形式の値も、そのまま記録する） |
| I-unregistered-status-codes-007 | 取り込み: 未登録のコード値の記録（UC-08） > 記録の上限（1 回の取り込みで新しい値 20 種類・全体で 50 件） | 1 回の取り込みで新しく記録するのは 20 種類まで（件数の多い順）。観測値の保存は、止めない |
| I-unregistered-status-codes-008 | 取り込み: 未登録のコード値の記録（UC-08） > 記録の上限（1 回の取り込みで新しい値 20 種類・全体で 50 件） | 全体で 50 件に達したら、新しい値は記録しない。すでにある値の件数の加算は、続ける |
| I-unregistered-status-codes-009 | 取り込み: 未登録のコード値の記録（UC-08） > 記録の失敗・ログ | 記録に失敗しても、取り込みは失敗にしない（観測値の保存・取り込み済みの記録・結果は、そのまま）。失敗は、原因を、値を含めずにログに残す |
| I-unregistered-status-codes-010 | 取り込み: 未登録のコード値の記録（UC-08） > 記録の失敗・ログ | ログには、値そのものを出さない（件数・種類数だけ） |
| I-unregistered-status-codes-011 | 取り込み: 未登録のコード値の記録（UC-08） > 記録の失敗・ログ | 未登録の値がなければ、記録もログも、しない |
| I-unregistered-status-codes-012 | GET /status-codes/unregistered（UC-17。SC-12-5。管理者のみ） | ルート一覧にあり、管理者のステータスコードの管理の権限（status-code:manage）が要る |
| I-unregistered-status-codes-013 | GET /status-codes/unregistered（UC-17。SC-12-5。管理者のみ） | 記録がなければ、空の一覧 |
| I-unregistered-status-codes-014 | GET /status-codes/unregistered（UC-17。SC-12-5。管理者のみ） | コード値・件数・最終の日時・登録できる形式か・初期値の案を返す。件数の多い順（同じなら、最終の日時の新しい順、コード値の順） |
| I-unregistered-status-codes-015 | GET /status-codes/unregistered（UC-17。SC-12-5。管理者のみ） | 登録済み（論理削除でない）のコード値は除く。記録は消えず、あとで、そのコードを削除すると、一覧に戻る。再登録すると、また除く |
| I-unregistered-status-codes-016 | GET /status-codes/unregistered（UC-17。SC-12-5。管理者のみ） | 取り込んだ未登録の値が、そのまま、一覧に出る（取り込み → 一覧 → 登録 → 一覧から消える） |
| I-unregistered-status-codes-017 | GET /status-codes/unregistered（UC-17。SC-12-5。管理者のみ） | 一般ユーザーは、403（FORBIDDEN）。未認証は、401 |

## `tests/integration/user-display-names.test.ts`

### 概要

入力者・変更者の表示名（SC-07-7。FR-4.2.1・FR-4.2.3）の結合テスト（API）。 画面の「入力者」「変更者」を「ユーザー名（ID）」で出せるよう、読み取りの応答に、表示名の項目を足す: 入力データ一覧（`enteredByName`）・変更履歴（`actorName`）・判断基準（`updatedByName`）・通知のメモ（`enteredByName`）。 読み取り時に、現在のユーザー名へ解決する（履歴に、変更時点の名前を保存しない）。削除済みの利用者は、項目を出さない（ID のみ）。 保存データ（DB）は変えない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-user-display-names-001 | 入力データ一覧（GET /manual-entries）の入力者の表示名 | 入力者のユーザー名を、enteredByName で返す（enteredBy は、ユーザー ID のまま） |
| I-user-display-names-002 | 入力データ一覧（GET /manual-entries）の入力者の表示名 | 複数の入力者は、それぞれのユーザー名で返す |
| I-user-display-names-003 | 入力データ一覧（GET /manual-entries）の入力者の表示名 | 入力のあと、利用者がユーザー名を変えると、現在のユーザー名で返す（変更時点の名前は、保存しない） |
| I-user-display-names-004 | 入力データ一覧（GET /manual-entries）の入力者の表示名 | 入力者が削除済みの利用者なら、enteredByName を出さない（ユーザー ID のみ） |
| I-user-display-names-005 | 入力データ一覧（GET /manual-entries）の入力者の表示名 | 一般ユーザーにも、他の利用者の入力の入力者の名前を返す（手動入力は、他人の入力も見える・修正できる。ADR-0013） |
| I-user-display-names-006 | 入力データ一覧（GET /manual-entries）の入力者の表示名 | 保存・修正の応答の入力は、DB の保存の形のまま（表示名を、保存しない） |
| I-user-display-names-007 | 変更履歴（GET /audit-logs）の変更者の表示名 | 変更者のユーザー名を、actorName で返す（actor は、ユーザー ID のまま） |
| I-user-display-names-008 | 変更履歴（GET /audit-logs）の変更者の表示名 | 現在のユーザー名で返す。ユーザー名を変えると、過去の履歴も、新しい名前になる |
| I-user-display-names-009 | 変更履歴（GET /audit-logs）の変更者の表示名 | 変更者が削除済みの利用者なら、actorName を出さない（ユーザー ID のみ） |
| I-user-display-names-010 | 変更履歴（GET /audit-logs）の変更者の表示名 | 履歴は管理者のみ（audit:read）。一般ユーザーは、名前の解決にかかわらず、403 のまま |
| I-user-display-names-011 | 判断基準（GET・PUT・POST reset /viewpoints/{id}/criteria）の最終変更者の表示名 | 既定値（変更していない）は、最終変更者も、表示名もない |
| I-user-display-names-012 | 判断基準（GET・PUT・POST reset /viewpoints/{id}/criteria）の最終変更者の表示名 | 変更すると、変更の応答と、そのあとの取得に、最終変更者のユーザー名を、updatedByName で返す |
| I-user-display-names-013 | 判断基準（GET・PUT・POST reset /viewpoints/{id}/criteria）の最終変更者の表示名 | 既定値へ戻した応答は、最終変更者も、表示名もない |
| I-user-display-names-014 | 判断基準（GET・PUT・POST reset /viewpoints/{id}/criteria）の最終変更者の表示名 | 最終変更者が削除済みの利用者なら、updatedByName を出さない（updatedBy のみ） |
| I-user-display-names-015 | 通知のメモ（GET・POST /notifications/{id}/memos）の入力者の表示名 | 追記の応答と一覧に、入力者のユーザー名を、enteredByName で返す。別の利用者が読んでも同じ |
| I-user-display-names-016 | 通知のメモ（GET・POST /notifications/{id}/memos）の入力者の表示名 | 入力者がユーザー名を変えると、現在のユーザー名で返す。削除済みの利用者は、enteredByName を出さない |

## `tests/integration/viewpoint-queries.test.ts`

### 対象のコード

- `src/backend/presentation/viewpoint-handlers.ts`（`GET /viewpoints/:viewpointId`・`GET /viewpoints/:viewpointId/series`・`GET /observations` のハンドラ。クエリの検証、設備の指定がなければ最初のハウスを対象にする。視点の既定は LONG、期間の既定は 30 日）
- `src/backend/application/query/viewpoint-query.ts`（観点の詳細と推移。詳細は保存済みの最新の評価結果を読むだけ。推移は観測値から区間ごとのメトリクスを求め、状態変化の履歴を返す）
- `src/backend/application/query/observation-query.ts`（観測値の一覧。設備・観点・カテゴリ・項目・取得元・期間の絞り込み、キーワード検索、並べ替え、ページ分割）
- `src/backend/application/query/dashboard-query.ts`（ダッシュボードの `metricStatuses`）
- `src/backend/application/evaluation/evaluation-service.ts`（`evaluateAll`。テストの `seed` が、評価結果の保存に使う）
- `src/backend/domain/evaluation/series.ts`（推移の区間・集計）、`src/shared/constants/default-criteria.ts`（既定の判断基準）、`messages.ts`（診断メッセージ）、`viewpoints/*`（観点の定義）
- 補助: `tests/support/test-context.ts`（`createTestContext`・`TEST_NOW`）、`tests/support/builders.ts`（`equipmentSet`・`observation`・`FACILITY_ID`・`ROBOT_ID`・`SENSOR_ID`・`must`）。`tests/support/viewpoint-fixtures.ts` は、このファイルでは使わない（フロントエンドの単体テストが使う）

### 概要

- Hono アプリ（`context.request` が `app.request('/api/v1…')` を、ログイン済みのトークンつきで呼ぶ）から、保存済みの評価結果を読む API を検証する。対象は、観点の詳細（UC-02。UC-04 の診断メッセージ・推奨アクションを含む）、満足度の詳細（UC-21）、推移（UC-03）、ダッシュボードのメトリクスごとの判定（UC-01）、観測値の一覧（元データ。FR-6.4）。値は、同値分割（正常・注意・異常・不明）と境界値で選ぶ。
- 共通の準備: `createTestContext`（時計を `TEST_NOW = 2026-10-09T03:00:00Z`（日本時間 12:00）に固定、識別子は連番、ログなし、メモリのデータ）。`setup` が、`equipmentSet` の 3 設備（ハウス `HOUSE-T1`・ロボット `ROBOT-T1`・センサー `SENSOR-T1`）を保存する。
- `seed(context, rows)`: `observation` で作った観測値を `saveMany` で保存し、`evaluationService.evaluateAll('DEV')` で全観点を評価して、評価結果を保存する（これを `GET` で読む）。`hoursAgo(n)` は `TEST_NOW` の n 時間前。
- `environment(温度, 計測日時)`: センサーの 4 指標（温度＝引数、湿度 60、照度 30000、CO2 900。いずれも正常な値）。計測日時の既定は 1 時間前。
- `detailOf`・`seriesOf` は、応答の HTTP ステータスが 200 であることを確認し、応答を、共通のスキーマ（`ViewpointDetailResponseSchema`・`SeriesResponseSchema`）で解析する（スキーマに合わなければ失敗）。`errorCodeOf` は、エラー応答（`ErrorResponseSchema`）の `error.code` を返す。
- 設備を指定しない場合は、最初のハウス（`HOUSE-T1`）が対象。視点を指定しない場合は LONG、期間は 30 日。

### 関連する UC

UC-02（観点の詳細・元データ）、UC-04（診断メッセージ・推奨アクション）、UC-21（満足度）、UC-03（推移）、UC-01（ダッシュボードのメトリクスごとの判定）、UC-20（観測値の一覧）。根拠: describe 名と、ファイル先頭のコメント（UC-02・UC-04・UC-21。SC-03・SC-04、UC-03、元データ FR-6.4）。

### テスト詳細

#### 観点の詳細（UC-02。GET /viewpoints/{id}）

| ID                      | テスト名                                                                                                     | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-viewpoint-queries-001 | 診断結果・根拠のメトリクスと指標ごとの判定・判断基準・短期と長期の判定の対象期間を、スキーマに合う形で返す   | 前提: `environment(20)` を保存・評価。操作: `GET /viewpoints/environmentalAdaptability?`（既定: LONG・30 日）。期待: 設備 `HOUSE-T1`、観点 `environmentalAdaptability`、名称 `環境適応性`、horizon LONG、periodDays 30、horizonUsed LONG、hasShortHorizon true、status NORMAL、isEvaluated true、usesStatusIndicator false、radar null。メトリクスの（ID・値・判定）が、`temperatureCelsius` 20、`humidityPercent` 60、`illuminanceLux` 30000、`co2Ppm` 900 で、すべて NORMAL。メトリクスはすべて isPrimary。判断基準は isDefault true・version `DEFAULT`・基準 4 件。selected は LONG・30 日・NORMAL・isCustomCriteria false・evaluatedTo が `TEST_NOW`・evaluatedFrom が 30 日前。診断メッセージに `温度 20.0℃（正常）` を含む。short は SHORT・periodDays null・evaluatedFrom が 24 時間前。`long.periodDays` が 30 |
| I-viewpoint-queries-002 | 温度 20℃ なら、環境適応性は NORMAL                                                                           | 温度の同値分割（正常の代表値）。`environment(20)`。観点の status が NORMAL。メトリクス `temperatureCelsius` の値が 20、判定が NORMAL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| I-viewpoint-queries-003 | 温度 27℃ なら、環境適応性は CAUTION                                                                          | 同上（注意の代表値）。温度 27 → status CAUTION、`temperatureCelsius` の値 27・判定 CAUTION                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| I-viewpoint-queries-004 | 温度 5℃ なら、環境適応性は CAUTION                                                                           | 同上（注意。正常範囲より低い側の代表値）。温度 5 → CAUTION                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| I-viewpoint-queries-005 | 温度 40℃ なら、環境適応性は ERROR                                                                            | 同上（異常の代表値）。温度 40 → ERROR                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| I-viewpoint-queries-006 | 温度 -5℃ なら、環境適応性は ERROR                                                                            | 同上（異常。低い側の代表値）。温度 -5 → ERROR                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| I-viewpoint-queries-007 | 温度 10℃ なら、環境適応性は NORMAL                                                                           | 境界値（10℃以上 25℃未満が正常）。温度 10（正常範囲の下限ちょうど）→ NORMAL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| I-viewpoint-queries-008 | 温度 9.9℃ なら、環境適応性は CAUTION                                                                         | 境界値。温度 9.9（正常範囲の下限の直前）→ CAUTION                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-009 | 温度 24.9℃ なら、環境適応性は NORMAL                                                                         | 境界値。温度 24.9（正常範囲の上限の直前）→ NORMAL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-010 | 温度 25℃ なら、環境適応性は CAUTION                                                                          | 境界値。温度 25（正常範囲の上限ちょうど。上限は含まない）→ CAUTION                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| I-viewpoint-queries-011 | 温度 34.9℃ なら、環境適応性は CAUTION                                                                        | 境界値（0℃以上 35℃未満が注意以内）。温度 34.9 → CAUTION                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| I-viewpoint-queries-012 | 温度 35℃ なら、環境適応性は ERROR                                                                            | 境界値。温度 35（注意の上限ちょうど）→ ERROR                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| I-viewpoint-queries-013 | 温度 0℃ なら、環境適応性は CAUTION                                                                           | 境界値。温度 0（注意の下限ちょうど）→ CAUTION                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| I-viewpoint-queries-014 | 温度 -0.1℃ なら、環境適応性は ERROR                                                                          | 境界値。温度 -0.1（注意の下限の直前）→ ERROR                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| I-viewpoint-queries-015 | 複数の指標は、最も悪い判定を観点のステータスにする（湿度が異常なら、温度が正常でも異常）                     | 前提: 温度 20・照度 30000・CO2 900 は正常、湿度 95 を保存。期待: status が ERROR。メトリクスの判定が、順に `NORMAL, ERROR, NORMAL, NORMAL`（温度・湿度・照度・CO2）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| I-viewpoint-queries-016 | 一部の指標だけ取得できていれば、取得できた指標だけで判定し、欠けた指標は値なし・判定なしにする               | 前提: センサーの温度 27 のみ保存。期待: status が CAUTION。メトリクス（ID・値・判定）が、`temperatureCelsius` 27・CAUTION、`humidityPercent` null・UNKNOWN、`illuminanceLux` null・UNKNOWN、`co2Ppm` null・UNKNOWN                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| I-viewpoint-queries-017 | 評価に必要なデータがなければ、不明とし、データ不足の旨・欠けた項目・取得と入力を確認する推奨アクションを返す | 前提: データなしで評価（`seed(context, [])`）。操作: `GET /viewpoints/harvestAccuracy`。期待: status UNKNOWN、isEvaluated true。selected の診断メッセージに `データ不足のため評価できません` と `未取得の項目` を含む。推奨アクションに `データの取得・入力を確認` を含む。メトリクスの値がすべて null                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| I-viewpoint-queries-018 | 分母が 0（収穫数 0）の場合は、不明とし、算出できない指標を示す                                               | 前提: ロボットの harvestCount・damagedFruitCount・wrongHarvestCount・missedFruitCount をすべて 0 で保存。操作: `harvestAccuracy` の詳細。期待: status UNKNOWN。診断メッセージに `算出できない指標` を含む                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| I-viewpoint-queries-019 | 評価がまだ保存されていなければ、評価前（isEvaluated=false）として、値のないメトリクスと不明を返す            | 前提: データも評価もなし（`seed` を呼ばない）。期待: status UNKNOWN、isEvaluated false、selected・short・long がすべて null。メトリクスはすべて値 null・判定 null（UNKNOWN ではなく null）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| I-viewpoint-queries-020 | 短期視点を指定すると、短期の診断結果・メトリクスを返す（短期は最新の観測値）                                 | 前提: `environment(20, 30 時間前)` と `environment(40, 1 時間前)`。操作: `horizon=SHORT` と `horizon=LONG`。期待: SHORT は horizon SHORT・horizonUsed SHORT、selected.horizon SHORT、先頭のメトリクス（温度）が値 40・判定 ERROR。LONG（既定の 30 日）の先頭のメトリクスが値 30（20 と 40 の平均）・判定 CAUTION。LONG の status が ERROR（短期が異常のため、短期・長期のうち悪い方）                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| I-viewpoint-queries-021 | 短期評価を持たない観点（costEfficiency）は、短期を指定しても長期の結果を返し、短期は null                    | 前提: データなしで評価。操作: `costEfficiency` を `horizon=SHORT` で取得。期待: hasShortHorizon false、horizon SHORT、horizonUsed LONG、short null。selected.horizon が LONG                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| I-viewpoint-queries-022 | 短期評価を持たない観点（durability）は、短期を指定しても長期の結果を返し、短期は null                        | 同上。観点 `durability`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| I-viewpoint-queries-023 | 短期評価を持たない観点（dataUtilization）は、短期を指定しても長期の結果を返し、短期は null                   | 同上。観点 `dataUtilization`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| I-viewpoint-queries-024 | 長期の期間 1 日を選ぶと、その期間の結果を返す                                                                | 前提: `environment(20)`。操作: `periodDays=1`。期待: `periodDays` が 1、selected.periodDays が 1、selected.evaluatedFrom が `TEST_NOW` の 1 日前                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| I-viewpoint-queries-025 | 長期の期間 7 日を選ぶと、その期間の結果を返す                                                                | 同上。`periodDays=7`（期間 7 日。evaluatedFrom は 7 日前）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| I-viewpoint-queries-026 | 長期の期間 30 日を選ぶと、その期間の結果を返す                                                               | 同上。`periodDays=30`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| I-viewpoint-queries-027 | 長期の期間 60 日を選ぶと、その期間の結果を返す                                                               | 同上。`periodDays=60`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| I-viewpoint-queries-028 | 長期の期間 90 日を選ぶと、その期間の結果を返す                                                               | 同上。`periodDays=90`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| I-viewpoint-queries-029 | 期間によって結果が変わる（直近は正常でも、30日平均は注意）                                                   | 前提: `environment(20, 2 時間前)`、`environment(30)` を 10・15・20 日前に保存。操作: `periodDays=7` と `periodDays=30`。期待: 7 日の先頭のメトリクスが値 20・NORMAL。30 日が値 27.5（20 と 30×3 の平均）・CAUTION                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-030 | ステータスコードで判定する観点（収穫速度の「現在」）は、ステータスコードの名称（カテゴリ名ではなく）を返す。「期間の評価」は、ステータスを返さない | 前提: ロボットの harvestOperatingHours 1、travelStoppedHours 0.02、harvestCount 100、statusCode `HARVEST_ERROR` を保存。操作: `harvestSpeed` の詳細。期待: usesStatusIndicator true。short（「現在」）の statusDetail が `{ code: 'HARVEST_ERROR', name: '収穫異常', category: 'ERROR' }` と等しく、short の診断メッセージに `ステータス 収穫異常（異常）` を含む。long（「期間の評価」）の statusDetail が null で、診断メッセージに `ステータス` を含まず、status が NORMAL（平均処理時間・走行停止率だけで判定）。selected（長期）の statusDetail も null。観点の status は ERROR（「現在」と「期間の評価」の悪い方）                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| I-viewpoint-queries-119 | メンテナンス性・耐久性は、ステータスコードを判定に使わない（詳細は、ステータスを返さない） | 前提: ロボットの failureCount 1、recoveryMinutes 60、operatingHours 1000、statusCode `FALLEN`（異常のカテゴリ）を保存。操作: `maintainability` と `durability` の詳細を順に取得。期待: どちらも usesStatusIndicator false。long の statusDetail が null。long の status が NORMAL（ステータスが異常でも、ほかの値だけで判定） |
| I-viewpoint-queries-031 | 変更した判断基準による判定は、変更済みの判断基準と、その旨の診断メッセージを返す                             | 前提: 環境適応性の既定の判断基準を取り、温度の RANGE 基準の `normalUpper` を 30 に変えて（version `V2`・isDefault false）`criteria.save`。温度 27 のデータを評価。期待: 応答の criteria が isDefault false・version `V2`。status NORMAL（27 が正常に入る）。selected.isCustomCriteria が true。診断メッセージに `CUSTOM_CRITERIA_NOTE` を含む                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| I-viewpoint-queries-032 | ロボットを指定すると、ロボットの観点を返す。その設備では評価しない観点は 404                                 | 前提: データなしで評価。操作と期待: `harvestAccuracy?equipmentId=ROBOT-T1` が HTTP 200。`environmentalAdaptability?equipmentId=SENSOR-T1` が HTTP 200。`harvestAccuracy?equipmentId=SENSOR-T1` のエラーコードが `NOT_FOUND`。`satisfaction?equipmentId=ROBOT-T1` のエラーコードが `NOT_FOUND`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| I-viewpoint-queries-033 | 存在しない観点 は 404                                                                                        | `GET /viewpoints/unknown-viewpoint` のエラーコードが `NOT_FOUND`（無効: 存在しない観点）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| I-viewpoint-queries-034 | 存在しない設備 は 404                                                                                        | `GET /viewpoints/safety?equipmentId=NOT-EXIST` のエラーコードが `NOT_FOUND`（無効: 存在しない設備）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| I-viewpoint-queries-035 | 論理削除した設備は 404。設備が1つもなく、設備の指定もなければ 404                                            | 前提: ロボットを `isDeleted: true` で保存。別に、設備が 1 つもない `createTestContext`。期待: `safety?equipmentId=ROBOT-T1` が `NOT_FOUND`。設備のないコンテキストで設備の指定なしの `GET /viewpoints/safety` が `NOT_FOUND`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| I-viewpoint-queries-036 | クエリが不正（horizon=MIDDLE）なら 400                                                                       | `GET /viewpoints/safety?horizon=MIDDLE` のエラーコードが `VALIDATION_ERROR`（無効な視点の値）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| I-viewpoint-queries-037 | クエリが不正（periodDays=5）なら 400                                                                         | `periodDays=5` が `VALIDATION_ERROR`（選べない期間。選べるのは 1・7・30・60・90 日）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| I-viewpoint-queries-038 | クエリが不正（periodDays=abc）なら 400                                                                       | `periodDays=abc` が `VALIDATION_ERROR`（数値でない）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| I-viewpoint-queries-039 | クエリが不正（equipmentId=%E6%97%A5%E6%9C%AC）なら 400                                                       | `equipmentId=%E6%97%A5%E6%9C%AC`（「日本」。設備 ID の形式に合わない値）が `VALIDATION_ERROR`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

#### 満足度の詳細（UC-21。GET /viewpoints/satisfaction）

共通: `stars(scores, 計測日時 = 1 時間前)` は、満足度以外の 9 観点（`SATISFACTION_TARGET_VIEWPOINT_IDS` の順）の満足度の項目 `satisfaction.{観点}` を、ハウス `HOUSE-T1`・取得元 MANUAL・値 = scores の各要素で作る（要素が足りない軸は作らない）。軸の先頭は `harvestAccuracy`（収穫精度）。判定の基準（テストのコメント）は、総合満足度 = 合計 ÷ 9（小数第 1 位）。4.0 以上が正常、3.0 以上が注意、3.0 未満が異常。

| ID                      | テスト名                                                                          | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-viewpoint-queries-040 | 9観点の満足度を軸ごとに返し、総合満足度（平均。小数第1位）を判定する              | 前提: `stars([5,4,3,4,5,4,3,4,5])`。操作: `GET /viewpoints/satisfaction`。期待: radar が 9 点で、スコアが `[5,4,3,4,5,4,3,4,5]`。radar の先頭が `{ viewpointId: 'harvestAccuracy', name: '収穫精度', score: 5 }`。hasShortHorizon が false。メトリクス `overallSatisfaction` が値 4.1（平均 4.111…を小数第 1 位に丸める）・判定 NORMAL。status NORMAL |
| I-viewpoint-queries-041 | 満足度 [5,5,5,5,5,5,5,5,5] なら、総合満足度 5 で NORMAL                           | 同値分割（正常）。`overallSatisfaction` の値が 5、status が NORMAL                                                                                                                                                                                                                                                                                    |
| I-viewpoint-queries-042 | 満足度 [4,4,4,4,4,4,4,4,4] なら、総合満足度 4 で NORMAL                           | 境界値（4.0 ちょうど）。値 4、status NORMAL                                                                                                                                                                                                                                                                                                           |
| I-viewpoint-queries-043 | 満足度 [4,4,4,4,4,4,4,4,3] なら、総合満足度 3.9 で CAUTION                        | 境界値（4.0 の直前。合計 35 ÷ 9 = 3.9）。値 3.9、status CAUTION                                                                                                                                                                                                                                                                                       |
| I-viewpoint-queries-044 | 満足度 [3,3,3,3,3,3,3,3,3] なら、総合満足度 3 で CAUTION                          | 境界値（3.0 ちょうど）。値 3、status CAUTION                                                                                                                                                                                                                                                                                                          |
| I-viewpoint-queries-045 | 満足度 [3,3,3,3,3,3,3,3,2] なら、総合満足度 2.9 で ERROR                          | 境界値（3.0 の直前。合計 26 ÷ 9 = 2.9）。値 2.9、status ERROR                                                                                                                                                                                                                                                                                         |
| I-viewpoint-queries-046 | 満足度 [1,1,1,1,1,1,1,1,1] なら、総合満足度 1 で ERROR                            | 同値分割（異常。最小）。値 1、status ERROR                                                                                                                                                                                                                                                                                                            |
| I-viewpoint-queries-047 | 9観点のいずれかが未入力なら、不明とし、入力済みの軸の値と未入力の軸（null）を返す | 前提: `stars([5,4,3,4,5,4,3,4])`（8 件。9 つ目が未入力）。期待: status UNKNOWN。radar のスコアが `[5,4,3,4,5,4,3,4,null]`。selected の診断メッセージに `データ不足のため評価できません` を含む                                                                                                                                                        |
| I-viewpoint-queries-048 | 満足度が1つも入力されていなければ、不明で、すべての軸が未入力                     | 前提: データなしで評価。期待: status UNKNOWN。radar のすべての点のスコアが null                                                                                                                                                                                                                                                                       |
| I-viewpoint-queries-049 | 評価前でも、レーダーチャートの軸（未入力）を返す                                  | 前提: 評価なし（`seed` を呼ばない）。期待: isEvaluated false。radar が 9 点（件数のみ確認。値は確認しない）                                                                                                                                                                                                                                           |
| I-viewpoint-queries-050 | 期間を選ぶと、その期間に入力した人の満足度の平均で判定する                        | 前提: すべて 5 の満足度を 1 時間前（入力者 A）、すべて 1 の満足度を 10 日前（入力者 B）に保存（入力者を分ける）。操作: `periodDays=7` と `periodDays=30`。期待: 7 日は radar の先頭のスコアが 5、status NORMAL。30 日は先頭のスコアが 3（5 と 1 の平均）、status CAUTION                                                                                                                        |

#### 推移（UC-03。GET /viewpoints/{id}/series）

| ID                      | テスト名                                                                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I-viewpoint-queries-051 | 短期は、直近24時間の1時間ごと（24区間）。観測値のない区間は欠損（null）で、期間の平均は値のある区間の平均            | 前提: `environment` を、温度 20（1 時間前）、30（5 時間前）、10（20 時間前）で保存。操作: `GET …/environmentalAdaptability/series?horizon=SHORT`。期待: 設備 `HOUSE-T1`、horizon SHORT、horizonUsed SHORT、periodDays null、bucket HOUR、hasShortHorizon true、`to` が `TEST_NOW`。温度の点が 24 個で、値が null でない点が 3 個。期間の平均（`average`）が 20（値のある 3 区間 20・30・10 の平均）。isPrimary が true。最後の点の `at` が `2026-10-09T03:00:00.000Z`、先頭の点が `2026-10-08T04:00:00.000Z`、`from` が `2026-10-08T04:00:00.000Z` |
| I-viewpoint-queries-052 | 直近7日は、日本時間の日ごと（7区間。最後は今日）。日の境界（日本時間 0:00）の値は、新しい日に入る                    | 前提: 温度 30 を `2026-10-08T15:00:00.000Z`（日本時間 10/09 0:00）、温度 10 を `2026-10-08T14:59:59.999Z`（その 1 ミリ秒前）に保存。操作: `periodDays=7`。期待: bucket DAY、horizonUsed LONG、periodDays 7。温度の点の `at` が `10-02T15:00Z` から `10-08T15:00Z` まで、1 日ごとの 7 点（`2026-10-02T15:00:00.000Z`、`…03T15…`、`…04T15…`、`…05T15…`、`…06T15…`、`…07T15…`、`…08T15…`）。値が `[null,null,null,null,null,10,30]`。平均が 20                                                |
| I-viewpoint-queries-053 | 期間 1 日の推移は、HOUR 単位で 24 区間                                                                               | 前提: `environment(20)`。`periodDays=1`。bucket が HOUR、先頭のメトリクスの点が 24、periodDays が 1                                                                                                                                                                                                                                                                                                                                                                                        |
| I-viewpoint-queries-054 | 期間 7 日の推移は、DAY 単位で 7 区間                                                                                 | 同上。`periodDays=7`。bucket DAY、点が 7、periodDays が 7                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| I-viewpoint-queries-055 | 期間 30 日の推移は、DAY 単位で 30 区間                                                                               | 同上。`periodDays=30`。bucket DAY、点が 30                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-056 | 期間 60 日の推移は、DAY 単位で 60 区間                                                                               | 同上。`periodDays=60`。bucket DAY、点が 60                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-057 | 期間 90 日の推移は、DAY 単位で 90 区間                                                                               | 同上。`periodDays=90`。bucket DAY、点が 90                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-058 | データが1件もなければ、すべての区間が欠損で、平均も null（0 で代用しない）                                           | 前提: データなしで評価。操作: 設備・期間の指定なし（既定: LONG・30 日）。期待: すべてのメトリクスの平均が null。すべてのメトリクスのすべての点の値が null                                                                                                                                                                                                                                                                                                                                   |
| I-viewpoint-queries-059 | 欠損・不正な値は使わず、遅延した値（受信が区間の後）は、受信済みなら、計測の区間に入れる。未受信の値は使わない       | 前提: センサーの温度を保存。21（3 時間前・通常）、22（5 時間前の計測・受信が 2 時間前・quality LATE）、99（7 時間前・INVALID）、null（9 時間前・MISSING）、50（11 時間前の計測・受信が `TEST_NOW` の 1 時間後＝まだ受信していない）。操作: `horizon=SHORT`。期待: 温度の点のうち値が null でない値が、古い順に `[22, 21]`（99・null・50 は使わない。22 は計測の区間に入る）                                                                                                                |
| I-viewpoint-queries-060 | 割合のメトリクスは、区間ごとに、評価と同じ算出式で求める（収穫精度: 可販果率）                                       | 前提: ロボットの harvestCount 100・damagedFruitCount 4・wrongHarvestCount 1・missedFruitCount 0 を、2 時間前（`2026-10-09T01:00:00.000Z` の区間）に保存。操作: `harvestAccuracy` の `horizon=LONG&periodDays=1`（収穫精度は短期を持たない。直近 24 時間の 1 時間ごと）。期待: `marketableFruitRatePercent` の値が null でない点が `[{ at: '2026-10-09T01:00:00.000Z', value: 95 }]` の 1 点。平均が 95。メトリクスの ID の並びが `marketableFruitRatePercent, recognitionAccuracyPercent, missedFruitRatePercent, damagedFruitRatePercent`                    |
| I-viewpoint-queries-061 | 短期評価を持たない観点（costEfficiency）は、短期を指定しても長期の推移（日ごと）を返し、短期のフィードバックは null  | 前提: データなしで評価。操作: `horizon=SHORT&periodDays=30`。期待: horizon SHORT、horizonUsed LONG、hasShortHorizon false、periodDays 30、bucket DAY。`feedback.short` が null。`feedback.long.periodDays` が 30                                                                                                                                                                                                                                                                           |
| I-viewpoint-queries-062 | 短期評価を持たない観点（durability）は、短期を指定しても長期の推移（日ごと）を返し、短期のフィードバックは null      | 同上。観点 `durability`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| I-viewpoint-queries-063 | 短期評価を持たない観点（satisfaction）は、短期を指定しても長期の推移（日ごと）を返し、短期のフィードバックは null    | 同上。観点 `satisfaction`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| I-viewpoint-queries-064 | 短期評価を持たない観点（dataUtilization）は、短期を指定しても長期の推移（日ごと）を返し、短期のフィードバックは null | 同上。観点 `dataUtilization`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| I-viewpoint-queries-130 | 短期評価を持たない観点（harvestAccuracy）は、短期を指定しても長期の推移（日ごと）を返し、短期のフィードバックは null | 同上。観点 `harvestAccuracy` |
| I-viewpoint-queries-065 | 視点ごとのフィードバック（最新の診断メッセージ・推奨アクション）を、短期・長期で返す                                 | 前提: `environment(40)`（異常）。操作: 既定のクエリ。期待: `feedback.short` が horizon SHORT・status ERROR。`feedback.long` が horizon LONG・periodDays 30・status ERROR。長期の推奨アクションに `対応が必要な状態です` を含む                                                                                                                                                                                                                                                              |
| I-viewpoint-queries-066 | 評価前は、フィードバックが null で、評価の推移も空                                                             | 前提: 評価なし。期待: feedback が `{ short: null, long: null }` と等しい。statusHistory が `{ initial: null, changes: [] }` と等しい                                                                                                                                                                                                                                                                                                                                                       |
| I-viewpoint-queries-067 | 評価の推移は、期間の開始時点のステータスと、期間内の変化を、古い順に返す                                       | 前提: 時計を動かして 3 回評価する。20 日前（時計）に温度 20（計測は 20 日と 1 時間前）→ 正常。5 日前に温度 27 → 注意。1 日前に温度 40 → 異常。最後に時計を `TEST_NOW` に戻す。操作: `periodDays=30` と `periodDays=7`。期待: 30 日は initial が null、changes の状態が `['NORMAL','CAUTION','ERROR']`。7 日は initial が `NORMAL`（20 日前の変化）、changes の状態が `['CAUTION','ERROR']`                                                                                                 |
| I-viewpoint-queries-068 | その設備では評価しない観点・存在しない観点・不正なクエリは、詳細と同じエラー                                         | 設備の登録のみ（評価なし）。`harvestAccuracy/series?equipmentId=SENSOR-T1` が `NOT_FOUND`。`/viewpoints/unknown/series` が `NOT_FOUND`。`safety/series?periodDays=3` が `VALIDATION_ERROR`                                                                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-069 | センサーを指定すると、センサーの観測値だけで、環境適応性の推移を返す                                                 | 前提: `environment(20)`（`SENSOR-T1`）と、登録していない設備 `OTHER-EQUIPMENT` の温度 99（1 時間前）を保存。操作: `equipmentId=SENSOR-T1&periodDays=7`。期待: 応答の equipmentId が `SENSOR-T1`。先頭のメトリクスの平均が 20（99 を含まない）。設備を選んだときは、どのメトリクスも設備ごとの系列（`equipmentSeries`）が空                                                                                                                                                                                                                                              |
| I-viewpoint-queries-120 | ハウスの推移は、設備ごとに集計し、最悪の設備の系列を採る（評価と同じ。D-19） > センサー A=40（異常）・B=22（正常）なら、推移の値・期間の値は、最悪の A の 40。ハウスの診断の値と一致する（まとめた 31 にならない） | 前提: ハウスの配下に 2 つ目のセンサー（`SENSOR-T1B`）を登録し、A（`SENSOR-T1`）の温度 40・B の温度 22（ほかの項目は正常。1 時間前）を保存して評価する。操作: `GET /viewpoints/environmentalAdaptability` と `/series`（ともに `periodDays=7`）。期待: 診断の温度の値・推移の期間の値・最後の区間の値が、すべて 40（まとめた 31 にならない）。設備ごとの系列は、登録順（A・B）で、期間の値が [40, 22]、期間で最悪の印（`isWorstOfPeriod`）が [true, false]、最後の区間の最悪の印（`isWorst`）が [true, false] |
| I-viewpoint-queries-121 | 同上 > 最悪の設備は、区間ごとに決める（日によって、悪い設備が入れ替わる）。同じ悪さのときは、登録順で先頭 | 前提: 20 時間前（昨日）は A=22（正常）・B=40（異常）、1 時間前（今日）は A=30・B=31（ともに注意）。操作: `periodDays=7` の推移。期待: 最後の 2 区間の温度が [40, 30]（昨日は B、今日は同じ悪さなので、登録順で先頭の A） |
| I-viewpoint-queries-122 | 同上 > 累積系の「合計」の指標（収穫数）も、ハウス合計にせず、最悪のロボットの系列を採る | 前提: ロボット 2 台（`ROBOT-T1`・`ROBOT-T1B`）。収穫数は、ともに 100。損傷数は、1 台目 5・2 台目 40（可販果率は 95・60）。操作: `harvestAccuracy` の詳細と推移（`periodDays=7`）。期待: 可販果率の期間の値が、診断の値と一致し、60（最悪のロボット。合計の 77.5 にならない）。設備ごとの期間の値は [95, 60] |
| I-viewpoint-queries-123 | 同上 > 配下の設備が 1 つだけなら、設備ごとの系列は返さない（ハウスの系列は、その設備の値） | 前提: センサー 1 つの基本構成で、温度 20 を保存。操作: `periodDays=7` の推移。期待: どのメトリクスも `equipmentSeries` が空。先頭のメトリクスの期間の値が 20 |
| I-viewpoint-queries-124 | 同上 > 応答は、設備ごとの系列（equipmentSeries）を含めて、スキーマに合う。1 台以下のときの空の配列も、スキーマに合う | 前提: センサー 2 台（A=40・B=22）。操作: ハウス（`periodDays=7`）と、センサー A を指定した推移の生の応答を、`SeriesResponseSchema.safeParse`。期待: どちらも成功。ハウスは `equipmentSeries` が 2 件、センサー指定は空 |
| I-viewpoint-queries-125 | 同上 > 3 台のとき、最悪の設備は区間ごとに入れ替わる。同じ悪さ（全員正常）は、登録順で先頭 | 前提: センサー 3 台（A・B・C）。一昨日: 全員正常（21・22・23）、昨日: A=22（正常）・B=30（注意）・C=40（異常）、今日: A=30・B=31（注意）・C=22（正常）。操作: `periodDays=7` の推移。期待: 最後の 3 区間の温度が [21, 40, 30]。各区間の最悪の印は、A・C・A |
| I-viewpoint-queries-126 | 同上 > 一方が「不明」（データなし）の区間は、判定できる設備の値を採る | 前提: 昨日は B だけにデータ（22。A は不明）、今日は A=40・B=22。操作: `periodDays=7` の推移。期待: 最後の 2 区間の温度が [22, 40]。A の系列の最後の 2 区間は [null, 40] |
| I-viewpoint-queries-127 | 同上 > ロボット／センサーを直接選んだときは、設備ごとの系列が空（2 ケース） | 前提: ハウスの配下にセンサー 2 台（A=40・B=22）。操作: ロボット（収穫精度）・センサー A（環境適応性）を `equipmentId` で指定して `periodDays=7` の推移。期待: 応答の equipmentId が指定した設備。メトリクスがあり、すべての `equipmentSeries` が空 |
| I-viewpoint-queries-128 | 同上 > 短期（SHORT）の推移も、複数台のとき、最悪の設備の系列を採る | 前提: センサー 2 台（A=40・B=22。1 時間前）。操作: `horizon=SHORT`。期待: 24 区間で、値のある区間の温度は [40]。期間の値が 40。期間で最悪の印が [true, false] |
| I-viewpoint-queries-129 | 同上 > 同じ悪さのときは、作成日時が早い設備の系列を採る（ID の昇順や、一覧の順ではない） | 前提: センサー 2 つ（ID は A が先・作成日時は Z が先。作成日時の遅い A を先に登録）、1 時間前に A=31・Z=30（ともに注意）。操作: `periodDays=7` の推移。期待: 最後の区間と期間の平均が 30（Z の値）、期間の最悪の系列は Z |

#### ダッシュボードのメトリクスごとの判定（UC-01。FR-6.2）

| ID                      | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-viewpoint-queries-070 | 主要メトリクスごとの判定（metricStatuses）を返し、評価前のカードは空 | 操作: 評価前に `GET /dashboard`（`DashboardResponseSchema` で解析）。その後、温度 27・湿度 60・照度 30000（CO2 は保存しない）を保存・評価して、再度 `GET /dashboard`。期待: 評価前は、すべてのカードの `metricStatuses` が空（キー 0 個）。評価後の環境適応性のカードの `metricStatuses` が `{ temperatureCelsius: 'CAUTION', humidityPercent: 'NORMAL', illuminanceLux: 'NORMAL', co2Ppm: 'UNKNOWN' }` と等しい |

#### 観測値の一覧（元データ。GET /observations）

共通（`withData`）: 次の 8 件を保存して評価する。センサー `SENSOR-T1` の温度 20・湿度 60・照度 30000・CO2 900（すべて 1 時間前）。ロボット `ROBOT-T1` の harvestCount 100（2 時間前）、damagedFruitCount 3（3 時間前・取得元 MANUAL）、statusCode `HARVESTING`（4 時間前）、operatingHours 1（5 時間前・quality LATE）。応答は `ObservationListResponseSchema` で解析する（HTTP 200 を確認）。

| ID                      | テスト名                                                                                              | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-viewpoint-queries-071 | 設備を省略すると全設備、ハウスは配下のロボット・センサーを含み、ロボットはそのロボットのみ。新しい順  | 操作: 設備の指定なし、`equipmentId=HOUSE-T1`、`equipmentId=ROBOT-T1`。期待: 指定なしが 8 件、ハウスが 8 件、ロボットが 4 件で、すべて設備がロボット。指定なしの計測日時が、新しい順（降順）に並んでいる                                                                                             |
| I-viewpoint-queries-072 | 観点を指定すると、その観点の元データの項目だけを返す（環境適応性は環境の4項目、収穫精度は収穫の項目） | `viewpointId=environmentalAdaptability` の項目の集合が `{temperatureCelsius, humidityPercent, illuminanceLux, co2Ppm}`。`viewpointId=harvestAccuracy&equipmentId=ROBOT-T1` が `{harvestCount, damagedFruitCount}`。`viewpointId=dataUtilization`（入力が集計値のみの観点）は 8 件（すべての観測値） |
| I-viewpoint-queries-073 | カテゴリ・項目・取得元・期間で絞り込める（期間は両端を含む）                                          | `category=ENVIRONMENT` が 4 件。`itemKey=harvestCount` が 1 件。`source=MANUAL` の項目が `['damagedFruitCount']`。`from`＝3 時間前、`to`＝2 時間前（両端が、damagedFruitCount と harvestCount の計測日時ちょうど）の項目（並べ替え後）が `['damagedFruitCount','harvestCount']`（両端を含む）       |
| I-viewpoint-queries-074 | キーワード（項目の表示名）で検索できる                                                                | キーワード `収穫数`（`q`）→ 項目 `['harvestCount']`                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-075 | キーワード（カテゴリの表示名）で検索できる                                                            | キーワード `環境情報` → 項目（並べ替え後）`['co2Ppm','humidityPercent','illuminanceLux','temperatureCelsius']`                                                                                                                                                                                      |
| I-viewpoint-queries-076 | キーワード（設備の名称）で検索できる                                                                  | キーワード `テストセンサー`（設備の名称）→ 項目（並べ替え後）`['co2Ppm','humidityPercent','illuminanceLux','temperatureCelsius']`                                                                                                                                                                   |
| I-viewpoint-queries-077 | キーワード（取得元の表示名）で検索できる                                                              | キーワード `手動`（取得元 MANUAL の表示名）→ 項目 `['damagedFruitCount']`                                                                                                                                                                                                                           |
| I-viewpoint-queries-078 | キーワード（状態の表示名）で検索できる                                                                | キーワード `遅延`（quality LATE の表示名）→ 項目 `['operatingHours']`                                                                                                                                                                                                                               |
| I-viewpoint-queries-079 | キーワード（値）で検索できる                                                                          | キーワード `30000`（値）→ 項目 `['illuminanceLux']`                                                                                                                                                                                                                                                 |
| I-viewpoint-queries-080 | キーワード（ステータスコードの名称）で検索できる                                                      | キーワード `収穫中`（statusCode `HARVESTING` の名称）→ 項目 `['statusCode']`                                                                                                                                                                                                                        |
| I-viewpoint-queries-081 | キーワード（大文字・小文字を区別しない項目名）で検索できる                                            | キーワード `TEMPERATURECELSIUS`（大文字）→ 項目 `['temperatureCelsius']`                                                                                                                                                                                                                            |
| I-viewpoint-queries-082 | キーワードに一致するデータがなければ、空の一覧を返す。空白だけのキーワードは、絞り込まない            | `q=存在しない`（URL エンコード）の `items` が `[]`。`q=%20%20`（空白 2 文字）の `items` が 8 件（絞り込まない）                                                                                                                                                                                     |
| I-viewpoint-queries-083 | 並べ替え（observedAt・asc）の先頭は operatingHours                                                    | `sort=observedAt&direction=asc` の先頭の項目が `operatingHours`（最も古い計測日時＝5 時間前）                                                                                                                                                                                                       |
| I-viewpoint-queries-084 | 並べ替え（observedAt・desc）の先頭は co2Ppm                                                           | `sort=observedAt&direction=desc` の先頭が `co2Ppm`（最も新しい 4 件が同じ計測日時のため、同じ計測日時は、一意キーの順（項目名の昇順）で並ぶ、とテストにコメントがある）                                                                                                                             |
| I-viewpoint-queries-085 | 並べ替え（value・desc）の先頭は illuminanceLux                                                        | `sort=value&direction=desc` の先頭が `illuminanceLux`（値 30000）                                                                                                                                                                                                                                   |
| I-viewpoint-queries-086 | 並べ替え（value・asc）の先頭は statusCode                                                             | `sort=value&direction=asc` の先頭が `statusCode`（値は文字列 `HARVESTING`）                                                                                                                                                                                                                         |
| I-viewpoint-queries-087 | 並べ替え（category・asc）の先頭は co2Ppm                                                              | `sort=category&direction=asc` の先頭が `co2Ppm`（カテゴリ ENVIRONMENT のうち、項目名の昇順の先頭）                                                                                                                                                                                                  |
| I-viewpoint-queries-088 | ページ分割（limit・cursor）で、全件を重複なく返す。不正なカーソルは 400                               | `limit=3` の 1 ページ目、その `nextCursor` で 2 ページ目、3 ページ目。期待: 件数が `[3,3,2]`。1 ページ目の `nextCursor` が null でない。3 ページ目の `nextCursor` が null。（設備＋項目）の組が 8 通り（重複なし）。`cursor=not-a-cursor` のエラーコードが `VALIDATION_ERROR`                       |
| I-viewpoint-queries-089 | 存在しない設備 は /observations?equipmentId=NOT-EXIST                                                 | `GET /observations?equipmentId=NOT-EXIST` のエラーコードが `NOT_FOUND`（無効: 存在しない設備）。テスト名の 2 つ目の `%s` は、コードでなく、パスの値が入る                                                                                                                                           |
| I-viewpoint-queries-090 | 存在しない観点 は /observations?viewpointId=unknown                                                   | `viewpointId=unknown` のエラーコードが `NOT_FOUND`（無効: 存在しない観点）                                                                                                                                                                                                                          |
| I-viewpoint-queries-091 | 不正なカテゴリ は /observations?category=UNKNOWN                                                      | `category=UNKNOWN` のエラーコードが `VALIDATION_ERROR`（無効: カテゴリの値）                                                                                                                                                                                                                        |
| I-viewpoint-queries-092 | 不正な日時 は /observations?from=yesterday                                                            | `from=yesterday` が `VALIDATION_ERROR`（無効: 日時の形式）                                                                                                                                                                                                                                          |
| I-viewpoint-queries-093 | 不正な並べ替え は /observations?sort=name                                                             | `sort=name`（選べるのは observedAt・category・value）が `VALIDATION_ERROR`                                                                                                                                                                                                                          |
| I-viewpoint-queries-094 | 範囲外の件数 は /observations?limit=0                                                                 | `limit=0`（範囲外の件数）が `VALIDATION_ERROR`                                                                                                                                                                                                                                                      |
| I-viewpoint-queries-095 | 論理削除した観測値は返さない                                                                          | 前提（`withData` でなく、`setup`）: `environment(20)` と、センサーの温度 1（9 時間前・`isDeleted: true`）を保存。操作: `itemKey=temperatureCelsius`。期待: 1 件（論理削除の値は含まれない）                                                                                                       |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-viewpoint-queries-096 | 観点の詳細の「現在」の指標（FR-5.6） | 「現在」（短期の評価）の指標・指標の判定を、「期間」の指標とは別に返す（水準の指標は、「現在」は直近値、「期間」は平均） |
| I-viewpoint-queries-097 | 観点の詳細の「現在」の指標（FR-5.6） | 短期を持たない観点（コスト効率）と、評価前の観点は、「現在」の指標がない（null） |
| I-viewpoint-queries-098 | 観点の詳細の「現在」の指標（FR-5.6） | 視点（horizon）を指定しても、「現在」の指標は、同じ（視点の切り替えは、画面にない。API は後方互換） |
| I-viewpoint-queries-099 | 満足度の既定の期間は 30 日（D-18）。期間を選べば、選んだ期間で評価する | 観点の詳細: 期間を選ばないと、30 日で評価する（20 日前の入力が、評価に入る） |
| I-viewpoint-queries-100 | 満足度の既定の期間は 30 日（D-18）。期間を選べば、選んだ期間で評価する | 観点の詳細: 期間（〈…〉 日）を選ぶと、その期間で評価する（20 日前の入力は、期間による）→ 〈…〉 |
| I-viewpoint-queries-101 | 満足度の既定の期間は 30 日（D-18）。期間を選べば、選んだ期間で評価する | 観点の詳細: 満足度以外の観点も、期間を選ばないと、表示の既定の 30 日で評価する。7 日を選べば、7 日で評価する |
| I-viewpoint-queries-102 | 満足度の既定の期間は 30 日（D-18）。期間を選べば、選んだ期間で評価する | 推移: 満足度は、期間を選ばないと、30 日（日ごと 30 区間）。期間を選べば、その期間 |
| I-viewpoint-queries-103 | 満足度の既定の期間は 30 日（D-18）。期間を選べば、選んだ期間で評価する | ダッシュボード: 期間を選ばないと、満足度のカードも、ほかのカードも、表示の既定の 30 日で評価する |
| I-viewpoint-queries-104 | 満足度の既定の期間は 30 日（D-18）。期間を選べば、選んだ期間で評価する | ダッシュボード: 期間（〈…〉 日）を選ぶと、すべてのカードを、その期間で評価する（満足度 〈…〉・環境適応性 〈…〉） |
| I-viewpoint-queries-105 | 満足度の集計: 入力者ごとの最新の平均（1 人 1 票。D-18） | 同じ入力者が複数回入力したときは、最新の入力だけを使う |
| I-viewpoint-queries-106 | 満足度の集計: 入力者ごとの最新の平均（1 人 1 票。D-18） | 入力の回数が違う入力者は、1 人 1 票で平均する（入力の多い人の意見が重くならない） |
| I-viewpoint-queries-107 | 満足度の集計: 入力者ごとの最新の平均（1 人 1 票。D-18） | 期間を選ぶと、その期間に入力した人だけで集計する（期間内に入力のない人は含まれない） |
| I-viewpoint-queries-108 | ダッシュボードの「現在」と「期間」（FR-5.6） | 短期を持つ観点のカードは、「現在」（短期の評価。直近の値）と「期間」（選んだ期間の評価。平均）を、別々に返す |
| I-viewpoint-queries-109 | ダッシュボードの「現在」と「期間」（FR-5.6） | 短期を持たない観点（コスト効率）は、「現在」がない（null）。評価前のカードも、「現在」・評価日時がない |
| I-viewpoint-queries-110 | ダッシュボードの「現在」と「期間」（FR-5.6） | 観点の数は、「現在」と「期間」を、別々に数える（混ぜない）。短期を持たない観点は、「現在」の数に含めない |
| I-viewpoint-queries-111 | 観測値の一覧（元データ。GET /observations） > 並べ替え（値・カテゴリ）・キーワード検索は、期間（31 日以内）が必須 | 〈…〉 で、期間（from・to）がなければ、400（項目ごとのエラーつき） |
| I-viewpoint-queries-112 | 観測値の一覧（元データ。GET /observations） > 並べ替え（値・カテゴリ）・キーワード検索は、期間（31 日以内）が必須 | 片方だけでも、400（指定していない方の項目のエラー） |
| I-viewpoint-queries-113 | 観測値の一覧（元データ。GET /observations） > 並べ替え（値・カテゴリ）・キーワード検索は、期間（31 日以内）が必須 | 境界: ちょうど 31 日は、受け付ける。31 日と 1 ミリ秒は、400 |
| I-viewpoint-queries-114 | 観測値の一覧（元データ。GET /observations） > 並べ替え（値・カテゴリ）・キーワード検索は、期間（31 日以内）が必須 | 計測日時の順（既定）は、期間がなくても、全期間をページで送れる。空白だけのキーワードも、期間は不要 |
| I-viewpoint-queries-115 | 観測値の一覧（元データ。GET /observations） > 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込みは、期間（31 日以内）が必須（SC-09-3） | 期間（from・to）がなければ、400（項目ごとのエラーつき）。片方だけでも、指定していない方の項目 |
| I-viewpoint-queries-116 | 観測値の一覧（元データ。GET /observations） > 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込みは、期間（31 日以内）が必須（SC-09-3） | 境界: ちょうど 31 日は、受け付ける。31 日と 1 ミリ秒は、400 |
| I-viewpoint-queries-117 | 観測値の一覧（元データ。GET /observations） > 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込みは、期間（31 日以内）が必須（SC-09-3） | 「問題あり」の観測値だけを返す（遅延を含む）。指定しない・false なら、期間は不要で、すべて返す |
| I-viewpoint-queries-118 | 観測値の一覧（元データ。GET /observations） > 「問題あり」（有効でない: 欠損・遅延・不正）の絞り込みは、期間（31 日以内）が必須（SC-09-3） | 値の順の並べ替えとも組み合わせられる。不正な値（true・false 以外）は、400 |

## `tests/integration/web-push-delivery.test.ts`

### 概要

Web Push の実配信（ADR-0019 の D-36・D-38）の結合テスト。 設定（WEB_PUSH_DELIVERY=vapid）で、ダミーの代わりに、実配信のアダプタを組み立てる。プッシュサービスへの送信は、偽物に差し替える。 通知を作って配信すると、購読ごとに送られ、結果（配信できた・購読が無効・失敗）が、配信の状態に反映されることを確かめる。 あわせて、購読の登録が、暗号鍵（keys）を保存すること、ログに秘密情報が出ないことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| I-web-push-delivery-001 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | 通知を作って配信すると、購読の宛先・鍵へ、本文つきで送る。ダミーには、配信しない。VAPID の秘密鍵は、秘密情報から読む |
| I-web-push-delivery-002 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | 購読ごとに送る（2 つの端末へ、それぞれの宛先で） |
| I-web-push-delivery-003 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | プッシュサービスが 410 を返した購読は、無効にする（以降の配信先から除く） |
| I-web-push-delivery-004 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | プッシュサービスが 503 を返したら、失敗として記録し、再送の対象にする（次の試行の日時を持つ） |
| I-web-push-delivery-005 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | プッシュサービスが 413 を返したら、再送せずに、その購読の配信を断念する（購読は無効にしない・次の試行を持たない） |
| I-web-push-delivery-006 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | 413 で断念した購読があっても、ほかの購読の配信は続く |
| I-web-push-delivery-007 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | 秘密鍵が未設定なら、送らずに、失敗として記録する（設定後の再送で届く）。記録に、設定の場所を示す |
| I-web-push-delivery-008 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | 失敗の理由（プッシュサービスの HTTP の状態コード・設定の不足）を、ログに残す（運用で、原因を切り分けるため。秘密情報は含まない） |
| I-web-push-delivery-009 | Web Push の実配信（WEB_PUSH_DELIVERY=vapid） | ログに、秘密鍵・購読の鍵・宛先を出さない |
| I-web-push-delivery-010 | 購読の登録: 暗号鍵（keys）の保存 | PUT /push-subscription は、鍵（p256dh・auth）を購読の記録に保存する。鍵は、状態の応答に出さない |
| I-web-push-delivery-011 | 購読の登録: 暗号鍵（keys）の保存 | 鍵なしの登録も受け付ける（以前の画面からの登録）。その購読は、本文なしで送る |
| I-web-push-delivery-012 | 購読の登録: 暗号鍵（keys）の保存 | 不正な鍵（〈…〉）は、400。保存しない |
| I-web-push-delivery-013 | 購読の登録: 暗号鍵（keys）の保存 | 同じ端末の再登録は、鍵を上書きする（購読の鍵が変わった場合） |
| I-web-push-delivery-014 | 既定（WEB_PUSH_DELIVERY=dummy） | ダミーに配信する（実際には送らない）。送信の関数は、使われない |
| I-web-push-delivery-015 | テスト通知（POST /push-subscription/test。SC-15-2） | 実配信（vapid）では、この端末の宛先・鍵へ、テスト通知の本文を、短い有効期限で送る。通知の記録は作らない。ダミーには、送らない |
| I-web-push-delivery-016 | テスト通知（POST /push-subscription/test。SC-15-2） | プッシュサービスが 410 を返したら、409 で、購読を無効にする。503 を返したら、503（内部の情報・宛先を含まない） |
| I-web-push-delivery-017 | テスト通知（POST /push-subscription/test。SC-15-2） | 1 分以内の再送は、プッシュサービスへ送らずに、429 |
