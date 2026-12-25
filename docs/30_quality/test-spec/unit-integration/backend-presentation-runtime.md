# 単体・結合テストの仕様: バックエンド: 提示層・実行形態

目的: バックエンド: 提示層・実行形態の単体・結合テスト（Vitest）の、対象のコード・概要・関連する UC・テストの検証内容を示す。テスト名・グループは、テストのコードと一致させる。

## `tests/unit/backend/presentation/errors.test.ts`

### 対象のコード

- `src/backend/presentation/errors.ts`（API の共通エラー形式。`buildErrorBody`、`handleError`、`handleNotFound`）

### 概要

API のエラー処理（共通のエラー応答）の単体テスト。

- API のエラー処理のテストは、`Hono` アプリに `handleError`・`handleNotFound` を登録し、GET /x が与えたエラーを投げるアプリを作り、`app.request('/x')` で応答を確認する。

### 関連する UC

（UC に直接対応しない基盤。すべての API の、エラー応答の形）

### テスト詳細

#### API のエラー処理

| ID                     | テスト名                                                                          | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-errors-001 | 5xx 相当のアプリのエラー（%s）は、原因・コード・メソッド・パスをログに残し、応答は変えない | 前提: GET /x が、`cause` 付きの `AppError`（INTERNAL_ERROR・NOT_IMPLEMENTED・SERVICE_UNAVAILABLE の各コード）を投げるアプリ。ロガーは、記録するスパイ。操作: `app.request('/x')`。期待結果: 応答のステータスは 500・501・503。本文は `buildErrorBody` と等しい。error のログが 1 件で、`code`・`method`（GET）・`path`（/x）・`errorName`・`errorMessage`・`errorCause`・`errorStack` を含む。（`it.each` で、3 つのコードを検証する） |
| U-errors-002 | 5xx 相当のアプリのエラーのログに、クエリ文字列・リクエストヘッダーの値を含めない | 前提: GET /x が SERVICE_UNAVAILABLE の `AppError` を投げ、JSON ロガーを使うアプリ。操作: `/x?token=dummy-query-secret`（Authorization ヘッダー付き）を呼ぶ。期待結果: ログは 1 行で、`"path":"/x"` を含む。クエリ文字列・ヘッダーの値を含まない。 |
| U-errors-003 | 4xx のアプリのエラーは、ログに残さない | 前提: GET /x が NOT_FOUND の `AppError` を投げ、ロガーを記録するスパイにしたアプリ。操作: `app.request('/x')`。期待結果: ステータスは 404。warn・error のログは 0 件。 |
| U-errors-004 | クライアント起因の HTTP エラー（4xx）は、入力不正（400）にする                    | 前提: GET /x が `HTTPException(404)` を投げるアプリ。操作: `app.request('/x')`。期待結果: 応答のステータスは 400。本文は `buildErrorBody('VALIDATION_ERROR','リクエストが正しくありません。')` と等しい。                                                                                            |
| U-errors-005 | サーバー起因の HTTP エラー（5xx）は、想定外のエラーとして扱い、内部情報を返さない | 前提: GET /x が `HTTPException(503, {message:'internal detail'})` を投げるアプリ。操作: `app.request('/x')`。期待結果: ステータスは 500。応答本文の JSON 文字列に 'internal detail' を含まない。                                                                                                   |
| U-errors-006 | 項目ごとのエラーは、1件もなければ fields を含めない                               | 前提: なし（関数の直接呼び出し）。操作: `buildErrorBody('NOT_FOUND','なし')` と、`buildErrorBody('VALIDATION_ERROR','x',[{name:'a',message:'b'}])`。期待結果: 1つ目は {error:{code:'NOT_FOUND', message:'なし'}} と等しい（fields キーなし）。2つ目の `error.fields` は [{name:'a',message:'b'}]。 |

## `tests/unit/backend/presentation/client-address.test.ts`

### 対象のコード

- `src/backend/presentation/client-address.ts`（接続元の識別。`normalizeClientAddress`、`clientAddressOf`）

### 概要

接続元の識別（ログインの試行回数の制限のキー）の正規化の単体テスト。

- 正規化の関数は、直接呼び出して確認する。接続元のヘッダーからの決定は、`Hono` アプリの GET /x で `clientAddressOf` を呼び、結果を確認する。

### 関連する UC

UC-13（ログイン・ログアウト。ログインの試行回数の制限）

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-client-address-001 | 接続元の正規化 | IPv4 は、変えない |
| U-client-address-002 | 接続元の正規化 | 同じ /64 の別のアドレスは、同じ結果になる |
| U-client-address-003 | 接続元の正規化 | 異なる /64 は、別の結果になる |
| U-client-address-004 | 接続元の正規化 | 表記ゆれ（%s）は、同じ結果になる |
| U-client-address-005 | 接続元の正規化 | /64 の結果は、IPv6 の正規の形（ゼロの連続を `::` に）の /64 で表す |
| U-client-address-006 | 接続元の正規化 | IPv4 射影アドレス（%s）は、IPv4 に戻す |
| U-client-address-007 | 接続元の正規化 | IPv4 射影アドレスは、IPv4 の同じアドレスと、同じ結果になる |
| U-client-address-008 | 接続元の正規化 | IPv4 を埋め込んだ IPv6（射影以外）は、/64 でまとめる |
| U-client-address-009 | 接続元の正規化 | ゾーン ID は、外して正規化する |
| U-client-address-010 | 接続元の正規化 | IP として正しくない値（%s）は、使わない |
| U-client-address-011 | 接続元の決定（ヘッダー） | 接続元のヘッダーの IPv6 は、/64 にまとめる |
| U-client-address-012 | 接続元の決定（ヘッダー） | 接続元のヘッダーの IPv4 射影アドレスは、IPv4 に戻す |
| U-client-address-013 | 接続元の決定（ヘッダー） | 接続元のヘッダーが IP でなければ、使わない |
| U-client-address-014 | 接続元の決定（Lambda のイベント・転送ヘッダー） | Lambda のイベントの接続元（REST API の形）も、正規化して使う |
| U-client-address-015 | 接続元の決定（Lambda のイベント・転送ヘッダー） | Lambda のイベントの接続元（HTTP API の形）も、正規化して使う |
| U-client-address-016 | 接続元の決定（Lambda のイベント・転送ヘッダー） | 信頼するプロキシの段数を指定しても、転送ヘッダーがなければ、ほかの取得元を使う |
| U-client-address-017 | 接続元の決定（Lambda のイベント・転送ヘッダー） | 信頼するプロキシの段数の分だけ、末尾から数えた転送ヘッダーの値を、正規化して使う |

## `tests/unit/backend/presentation/request-helpers.test.ts`

### 対象のコード

- `src/backend/presentation/request-helpers.ts`（リクエストの読み取りの補助のうち、接続元のキー `clientKeyOf`、パスの通知 ID `notificationIdOf`、閲覧範囲 `scopeOfRequest`）

### 概要

ハンドラで共通に使う補助の単体テスト。`Hono` アプリの GET ルートで補助を呼び、結果（またはエラー）を確認する。

### 関連する UC

UC-13（接続元のキー。ログインの試行回数の制限）、UC-05（通知 ID。通知のメモ・既読）

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-request-helpers-001 | 接続元のキー | 接続元を取得できれば、正規化した接続元をキーにする |
| U-request-helpers-002 | 接続元のキー | 接続元を取得できなければ、ユーザー ID 単位のキーにする |
| U-request-helpers-003 | パスの通知 ID | 正しい通知 ID は、そのまま返す |
| U-request-helpers-004 | パスの通知 ID | 長すぎる通知 ID は、入力の検証エラーにする |
| U-request-helpers-005 | リクエストの閲覧範囲 | 同じリクエストの中では、閲覧範囲を 1 回だけ求めて、使い回す |
| U-request-helpers-006 | リクエストの閲覧範囲 | リクエストをまたいでは、使い回さない（割り当ての変更を、次のリクエストから反映する） |

## `tests/unit/backend/runtime/config.test.ts`

### 対象のコード

- `src/backend/runtime/config.ts`（実行設定。環境変数をスキーマ（zod）で検証して `AppConfig` にする `parseConfig`、設定エラー `ConfigError`。エラーには変数名だけを含め、値を含めない）
- `src/backend/application/auth/access-policy.ts`（`DEFAULT_ROLE_CONFIG`。ロール定義の指定がないときの既定。2 ロール admin・general）

### 概要

`parseConfig` に環境変数のオブジェクトを直接渡して、既定値・指定値の読み込み・不正値の設定エラー・最初のユーザー（初期ユーザー）・ロール定義を検証する単体テスト。スタブ・時計の固定・ファイル・ネットワークは使わない。共通のデータは、初期ユーザーの3変数 `INITIAL_USER`（INITIAL_USER_ID 'first-user'、INITIAL_USER_NAME '最初のユーザー'、INITIAL_USER_PASSWORD 'Dummy-Passw0rd-1'。ダミー値）と、ロール定義の JSON `roles`（admin: 名称 '管理者'・権限 ['user:manage']、viewer: 名称 '閲覧者'・権限 []）。

### 関連する UC

UC-13、UC-14（初期ユーザーの検証。エラーに値を含めない。ロール定義（設定でロールと権限を割り当てる）は、UC-14 のユーザーのロールの前提）。そのほか、環境変数の既定値・不正値の検証は、（UC に直接対応しない基盤: 実行設定）。

### テスト詳細

#### 実行設定（環境変数）

| ID           | テスト名                                                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-config-001 | 何も指定しなければ、ローカルの既定値になる（メモリ上のデータ、初期ユーザーなし、スケジューラ無効） | 前提: 環境変数なし（`{}`）。操作: `parseConfig({})`。期待結果: mode 'local'、host '127.0.0.1'、port 8787、persistence 'memory'、seedMode 'NONE'、demoSeedDays 3、evaluationOnWrite 'sync'、schedulerEnabled false、defaultIngestionIntervalMinutes 15、staleAfterIntervals 3、logLevel 'info'、devApiEnabled false、trustedProxyHops 0 を含む。`initialUser` は undefined。`roles` のキーは ['admin', 'general']（既定の 2 ロール）。                                                                                                                                                                                                                                                                                                 |
| U-config-002 | 指定した値を読み込む                                                                               | 前提: APP_MODE 'test'、PORT '9000'、PERSISTENCE 'file'、DATA_FILE 'x/store.json'、SEED_MODE 'DEMO'、SCHEDULER_ENABLED 'true'、SCHEDULER_TICK_SECONDS '5'、LOG_LEVEL 'debug'、DEFAULT_INGESTION_INTERVAL_MINUTES '30'、STALE_AFTER_INTERVALS '2'、INGESTION_RETRY_BASE_DELAY_MS '0'。操作: `parseConfig`。期待結果: mode 'test'、port 9000（数値）、persistence 'file'、dataFile 'x/store.json'、seedMode 'DEMO'、schedulerEnabled true（真偽値）、schedulerTickSeconds 5、logLevel 'debug'、defaultIngestionIntervalMinutes 30、staleAfterIntervals 2、ingestionRetryBaseDelayMs 0（境界: 下限の 0）。 |
| U-config-003 | 本番では、開発用 API を無効にする | 前提: APP_MODE 'production' と、本番に必須の設定（`AUTH_PROVIDER=cognito`・`PERSISTENCE=dynamodb`・テーブル名・Cognito の ID。ダミー値）。操作: `parseConfig`。期待結果: `devApiEnabled` は false。 |

#### 実行設定（環境変数）: 不正な値（it.each）

各ケースの共通の操作と期待結果: `parseConfig(env)` が `ConfigError` を投げ（`expect.assertions(3)` で、必ず投げることも確認する）、メッセージに変数名を含み、メッセージに不正な値（env の最初の値）を含まない。

| ID           | テスト名                                                                                          | 値（ケース）                                                                    | 期待結果                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| U-config-004 | PORT が不正なら、設定エラーにして、変数名だけを示す（値は示さない）                               | PORT: 'abc'（数値でない。無効）                                                 | `ConfigError`。メッセージに 'PORT' を含み、'abc' を含まない                             |
| U-config-005 | PORT が不正なら、設定エラーにして、変数名だけを示す（値は示さない）                               | PORT: '70000'（上限 65535 を超える。境界の外）                                  | `ConfigError`。メッセージに 'PORT' を含み、'70000' を含まない                           |
| U-config-006 | APP_MODE が不正なら、設定エラーにして、変数名だけを示す（値は示さない）                           | APP_MODE: 'staging'（local・test・production 以外）                             | `ConfigError`。メッセージに 'APP_MODE' を含み、'staging' を含まない                     |
| U-config-007 | DEFAULT_INGESTION_INTERVAL_MINUTES が不正なら、設定エラーにして、変数名だけを示す（値は示さない） | DEFAULT_INGESTION_INTERVAL_MINUTES: '7'（候補 5・15・30・60・360・1440 にない） | `ConfigError`。メッセージに 'DEFAULT_INGESTION_INTERVAL_MINUTES' を含み、'7' を含まない |
| U-config-008 | SCHEDULER_ENABLED が不正なら、設定エラーにして、変数名だけを示す（値は示さない）                  | SCHEDULER_ENABLED: 'yes'（'true'・'false' 以外）                                | `ConfigError`。メッセージに 'SCHEDULER_ENABLED' を含み、'yes' を含まない                |
| U-config-009 | LOG_LEVEL が不正なら、設定エラーにして、変数名だけを示す（値は示さない）                          | LOG_LEVEL: 'verbose'（debug・info・warn・error 以外）                           | `ConfigError`。メッセージに 'LOG_LEVEL' を含み、'verbose' を含まない                    |

#### 実行設定（環境変数） > 最初のユーザー（環境変数の初期ユーザー）

| ID           | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                    |
| ------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-config-010 | 3つの変数がそろっていれば、既定のロール（管理者）で読み込む                    | 前提: `INITIAL_USER` の3変数（ロール定義の指定なし）。操作: `parseConfig`。期待結果: `initialUser` は {userId 'first-user'、userName '最初のユーザー'、password 'Dummy-Passw0rd-1'、role 'admin'} と等しい。                                                                       |
| U-config-011 | 一部だけの指定は、設定エラーにする                                   | 前提: INITIAL_USER_ID 'a' のみ（名前・パスワードなし。無効）。操作: `parseConfig`。期待結果: 'すべて指定してください' を含むエラーを投げる。                                                                                                                                        |
| U-config-012 | ユーザーIDの形式・パスワードの条件を満たさなければ、設定エラーにする | 前提: (a) INITIAL_USER_ID '日本語'（ユーザーIDの形式に合わない）。(b) INITIAL_USER_PASSWORD 'weak'（パスワードの条件を満たさない）。ほかは `INITIAL_USER`。操作: `parseConfig`。期待結果: (a) 'INITIAL_USER_ID' を含むエラーを投げる。(b) 'パスワードの条件' を含むエラーを投げる。 |

#### 実行設定（環境変数） > ロール定義（設定でロールと権限を割り当てる）

| ID           | テスト名                                                                   | 検証内容（前提・操作・期待結果）                                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-config-013 | JSON で、ロールごとの権限を指定できる                                      | 前提: ROLE_DEFINITIONS_JSON に `roles`（admin・viewer）。操作: `parseConfig`。期待結果: `roles` は {admin:{name:'管理者', permissions:['user:manage']}, viewer:{name:'閲覧者', permissions:[]}} と等しい。 |
| U-config-014 | 初期ユーザーのロールは、指定がなければ最初のロール。指定すれば、そのロール | 前提: `INITIAL_USER` と `roles`。(a) INITIAL_USER_ROLE なし。(b) INITIAL_USER_ROLE 'viewer'。操作: `parseConfig`。期待結果: (a) `initialUser.role` は 'admin'（定義の最初のロール）。(b) 'viewer'。        |

ROLE_DEFINITIONS_JSON が不正なケース（it.each）。共通の操作と期待結果: `parseConfig({ROLE_DEFINITIONS_JSON: 値})` が `ConfigError` を投げる（メッセージの内容は検証しない）。

| ID           | テスト名                                               | 値（ケース）                                                           | 期待結果      |
| ------------ | ------------------------------------------------------ | ---------------------------------------------------------------------- | ------------- |
| U-config-015 | JSON として読み取れない ロール定義は、設定エラーにする | 'not json'（JSON として解釈できない）                                  | `ConfigError` |
| U-config-016 | 権限の名前が不正 ロール定義は、設定エラーにする        | {admin:{name:'x', permissions:['everything']}}（権限の定数にない名前） | `ConfigError` |
| U-config-017 | 名称がない ロール定義は、設定エラーにする              | {admin:{permissions:[]}}（name がない）                                | `ConfigError` |

| ID           | テスト名                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                      |
| ------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-config-018 | 初期ユーザーのロールが、ロール定義にない場合は、設定エラーにする | 前提: `INITIAL_USER` と、(a) `roles` に INITIAL_USER_ROLE 'none'（定義にないロール）。(b) ROLE_DEFINITIONS_JSON '{}'（ロール定義が空で、最初のロールがない）。操作: `parseConfig`。期待結果: (a)(b) ともに 'INITIAL_USER_ROLE' を含むエラーを投げる。 |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-config-019 | 実行設定（環境変数） | 画面から置くファイルの保管先のバケット（HOSTED_FILE_SERVER_BUCKET）は、省略できる。形式が正しくない名前は、エラー |
| U-config-020 | 実行設定（環境変数） | PERSISTENCE=dynamodb: テーブル名・接続先・リージョンを読み込む（メモリ・ファイルでは、持たない） |
| U-config-021 | 実行設定（環境変数） | PERSISTENCE=dynamodb: テーブル名の指定がなければ、設定エラーにする |
| U-config-022 | 実行設定（環境変数） | PERSISTENCE=dynamodb: 開発用 API（リセットで、全データを消す）とは、同時に使えない |
| U-config-023 | 実行設定（環境変数） | AUTH_PROVIDER=cognito: ユーザープール・クライアントの ID とリージョンを読み込む。既定は local（Cognito の設定は、持たない） |
| U-config-024 | 実行設定（環境変数） | AUTH_PROVIDER=cognito: ID の指定がなければ、設定エラーにする |
| U-config-025 | 実行設定（環境変数） | AUTH_PROVIDER=cognito: PERSISTENCE=dynamodb が必要（ユーザーのロールと、ログインの試行回数の制限を、DynamoDB に持つ） |
| U-config-026 | 実行設定（環境変数） | AUTH_PROVIDER=cognito: INITIAL_USER_*（環境変数の初期ユーザー）は、使えない |
| U-config-027 | 実行設定（環境変数） | 不正な AUTH_PROVIDER は、設定エラーにする |
| U-config-028 | 実行設定（環境変数） | 手動入力の保存の後の評価（EVALUATION_ON_WRITE）は、sync（既定）か deferred。それ以外は設定エラー |
| U-config-029 | 実行設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | 既定は、失敗 5 回 / 15 分（従来の値） |
| U-config-030 | 実行設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | LOGIN_FAILURE_LIMIT・LOGIN_FAILURE_WINDOW_MINUTES で、回数・時間を変えられる（片方だけの指定もできる） |
| U-config-031 | 実行設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | 境界値: 〈…〉 は、有効 |
| U-config-032 | 実行設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | 範囲外・不正な値は、設定エラー: 〈…〉 |
| U-config-033 | 実行設定（環境変数） > 連携の破棄の期限（FEDERATION_EXPIRY_DAYS） | 既定は 30 日。環境変数で変えられる |
| U-config-034 | 実行設定（環境変数） > 連携の破棄の期限（FEDERATION_EXPIRY_DAYS） | 境界値: 〈…〉 は、有効 |
| U-config-035 | 実行設定（環境変数） > 連携の破棄の期限（FEDERATION_EXPIRY_DAYS） | 範囲外・不正な値は、設定エラー: 〈…〉 |
| U-config-036 | 実行設定（環境変数） > ファイル単位の失敗の通知（INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED。ADR-0019 の D-37） | 既定は、通知する。false を指定すると、通知しない |
| U-config-037 | 実行設定（環境変数） > 取り込みの計測日時の未来の許容（INGESTION_FUTURE_TOLERANCE_MINUTES。ADR-0016 の D-13） | 既定は 5 分。分で指定できる（0〜60） |
| U-config-038 | 実行設定（環境変数） > 取り込みの計測日時の未来の許容（INGESTION_FUTURE_TOLERANCE_MINUTES。ADR-0016 の D-13） | 範囲外・不正な値は、設定エラー: 〈…〉 |
| U-config-039 | 実行設定（環境変数） > 農業情報基盤との連携の方式（FEDERATION_MODE。ADR-0024） | 既定は mock（モック。ローカル・テスト）。ngsi-ld を指定すると、NGSI-LD のアダプタを使う |
| U-config-040 | 実行設定（環境変数） > 農業情報基盤との連携の方式（FEDERATION_MODE。ADR-0024） | それ以外の値は、設定エラー |
| U-config-041 | 実行設定（環境変数） > Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36） | 既定は dummy（実際には送らない）。連絡先は、持たない |
| U-config-042 | 実行設定（環境変数） > Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36） | vapid: 公開鍵と、連絡先（https の URL）があれば、実配信にする |
| U-config-043 | 実行設定（環境変数） > Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36） | dummy のまま、公開鍵・連絡先を指定してもよい（購読は、受け付ける。配信は、しない） |
| U-config-044 | 実行設定（環境変数） > Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36） | vapid で、〈…〉場合は、設定エラー |
| U-config-045 | 実行設定（環境変数） > Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36） | 連絡先は、https の URL のみ（〈…〉 は、設定エラー。個人のメールアドレスを、設定に持たない） |
| U-config-046 | 実行設定（環境変数） > Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36） | 不正な WEB_PUSH_DELIVERY は、設定エラー |
| U-config-047 | 実行設定（環境変数） > Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36） | Lambda の設定でも、同じ（vapid は、公開鍵・連絡先が必要） |
| U-config-048 | 実行設定（環境変数） > ファイルサーバー（HTTP）の内部のアドレスの許可（HTTP_FILE_SOURCE_ALLOW_PRIVATE。ADR-0022） | 既定は、拒否（SSRF の対策） |
| U-config-049 | 実行設定（環境変数） > ファイルサーバー（HTTP）の内部のアドレスの許可（HTTP_FILE_SOURCE_ALLOW_PRIVATE。ADR-0022） | ローカル・テストでは、true を指定すると、許可する |
| U-config-050 | 実行設定（環境変数） > ファイルサーバー（HTTP）の内部のアドレスの許可（HTTP_FILE_SOURCE_ALLOW_PRIVATE。ADR-0022） | 本番（APP_MODE=production）では、指定しても、拒否する |
| U-config-051 | 実行設定（環境変数） > 秘密情報の保管（CREDENTIAL_STORE・CREDENTIAL_PATH_PREFIX。D-55） | 既定は、メモリ（ローカル・テスト）。接頭辞は、なし |
| U-config-052 | 実行設定（環境変数） > 秘密情報の保管（CREDENTIAL_STORE・CREDENTIAL_PATH_PREFIX。D-55） | ssm（パラメータストア）は、パスの接頭辞が要る |
| U-config-053 | 実行設定（環境変数） > 秘密情報の保管（CREDENTIAL_STORE・CREDENTIAL_PATH_PREFIX。D-55） | パスの接頭辞が不正なときは、設定エラー: 〈…〉 |
| U-config-054 | 実行設定（環境変数） > 秘密情報の保管（CREDENTIAL_STORE・CREDENTIAL_PATH_PREFIX。D-55） | 不明な保管先は、設定エラー |
| U-config-055 | 実行設定（環境変数） > 秘密情報の保管（CREDENTIAL_STORE・CREDENTIAL_PATH_PREFIX。D-55） | メモリのときは、接頭辞を指定しても、使わない（設定エラーにしない） |
| U-config-056 | 実行設定（環境変数） | デモデータの日数（DEMO_SEED_DAYS）は、1〜31 の整数。範囲外は設定エラー |
| U-config-057 | 実行設定（環境変数） > 本番（APP_MODE=production）の必須の設定（ADR-0009） | DynamoDB と Cognito がそろっていれば、読み込める |
| U-config-058 | 実行設定（環境変数） > Lambda の設定 | 開発用 API・スケジューラを、指定があっても使えなくする |
| U-config-059 | 実行設定（環境変数） > Lambda の設定 | SEED_MODE の指定は、起動のたびにデモデータを投入してしまうため、設定エラーにする |
| U-config-060 | 実行設定（環境変数） > 開発用 API の有効化 | DEV_API_ENABLED=true と明示したときだけ有効にする（ローカル・テスト） |
| U-config-061 | 実行設定（環境変数） > 開発用 API の有効化 | 本番では、DEV_API_ENABLED=true を、設定エラーにする（本番は DynamoDB 必須で、開発用 API を使えない） |
| U-config-062 | 実行設定（環境変数） > 開発用 API の有効化 | 真偽値でない指定は、設定エラーにする |
| U-config-063 | 実行設定（環境変数） > 利用者の IP のヘッダー（CLIENT_IP_HEADER） | 既定は指定なし。指定したヘッダー名は、小文字にして読み込む |
| U-config-064 | 実行設定（環境変数） > 利用者の IP のヘッダー（CLIENT_IP_HEADER） | ヘッダー名として不正な値（〈…〉）は、設定エラーにする |
| U-config-065 | 実行設定（環境変数） > 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 既定は指定なし（検証しない）。指定した値を、そのまま読み込む |
| U-config-066 | 実行設定（環境変数） > 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 秘密の保管先の ARN（ORIGIN_VERIFY_ARN。秘密の値ではない）は、既定は指定なし。指定した値を、読み込む。ARN として正しくない値は、設定エラー |
| U-config-067 | 実行設定（環境変数） > 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | Lambda では、秘密の値を環境変数（ORIGIN_VERIFY_SECRET）で渡せない（ARN で指定する。秘密を、Lambda の設定に持たない） |
| U-config-068 | 実行設定（環境変数） > 秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET） | 短すぎる・英数字以外を含む・空の値は、設定エラーにする（エラーの内容に、値を含めない） |
| U-config-069 | 実行設定（環境変数） > 信頼するプロキシの段数 | 既定は 0（X-Forwarded-For を信頼しない）。指定した段数を読み込む |
| U-config-070 | 実行設定（環境変数） > 信頼するプロキシの段数 | 範囲外・不正な値（〈…〉）は、設定エラーにする |
| U-config-073 | 実行設定（環境変数） > 数値の環境変数の空文字と範囲 | PORT・DEMO_SEED_DAYS・SCHEDULER_TICK_SECONDS・DEFAULT_INGESTION_INTERVAL_MINUTES・STALE_AFTER_INTERVALS・INGESTION_RETRY_BASE_DELAY_MS・TRUSTED_PROXY_HOPS は、空文字・空白のみなら、未指定として既定を使う（it.each。既定は 8787・3・30・15・3・1000・0） |
| U-config-074 | 実行設定（環境変数） > 数値の環境変数の空文字と範囲 | FEDERATION_EXPIRY_DAYS・INGESTION_FUTURE_TOLERANCE_MINUTES・LOGIN_FAILURE_LIMIT・LOGIN_FAILURE_WINDOW_MINUTES も、空文字なら既定を使う（何も指定しない場合と同じ値になる） |
| U-config-075 | 実行設定（環境変数） > 数値の環境変数の空文字と範囲 | 明示の 0 は、0 として読む（PORT・INGESTION_RETRY_BASE_DELAY_MS。空文字とは区別する） |
| U-config-076 | 実行設定（環境変数） > 数値の環境変数の空文字と範囲 | SCHEDULER_TICK_SECONDS の範囲は 1〜600（境界: 600 は可、601 は設定エラー） |
| U-config-077 | 実行設定（環境変数） > 数値の環境変数の空文字と範囲 | INGESTION_RETRY_BASE_DELAY_MS の範囲は 0〜60000（境界: 60000 は可、60001 は設定エラー） |
| U-config-078 | 実行設定（環境変数） > 数値の環境変数の空文字と範囲 | 範囲外のエラーは、変数名だけを示し、値を含めない（SCHEDULER_TICK_SECONDS に 98765 を指定） |
| U-config-071 | 実行設定（環境変数） > ロール定義（設定でロールと権限を割り当てる） | 初期ユーザーのロールの既定は、ユーザー管理の権限を持つ最初のロール（記述の順序で、管理できない初期ユーザーにならない） |
| U-config-072 | 実行設定（環境変数） > ロール定義（設定でロールと権限を割り当てる） | ユーザー管理の権限を持つロールがなく、INITIAL_USER_ROLE も指定しなければ、設定エラーにする |
| U-config-079 | 実行設定（環境変数） > 開発用 API の有効化 | 開発用 API が有効なとき、ループバック以外の HOST（0.0.0.0・::・LAN の IP・ホスト名・::ffff:127.0.0.1・範囲外の 127.0.0.256）は、HOST と DEV_API_ENABLED を示す設定エラーにする |
| U-config-080 | 実行設定（環境変数） > 開発用 API の有効化 | 開発用 API が有効なとき、ループバックの HOST（127.0.0.1・localhost・LOCALHOST・::1・[::1]・127.0.0.2）は、読み込める |
| U-config-081 | 実行設定（環境変数） > 開発用 API の有効化 | 開発用 API が無効（未指定・false）なら、HOST が 0.0.0.0 でも読み込める。本番（開発用 API なし）で HOST が 0.0.0.0 でも読み込める |
| U-config-082 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | CLIENT_IP_HEADER だけ（オリジン秘密なし）は、CLIENT_IP_HEADER・ORIGIN_VERIFY_SECRET・ORIGIN_VERIFY_ARN を示す設定エラーにする |
| U-config-083 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | CLIENT_IP_HEADER は、ORIGIN_VERIFY_SECRET か ORIGIN_VERIFY_ARN があれば、読み込める |
| U-config-084 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | CLIENT_IP_HEADER を指定しなければ、オリジン秘密の有無にかかわらず、従来どおり読み込める |
| U-config-085 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | CLIENT_IP_HEADER の組み合わせの設定エラーに、不正なオリジン秘密の値を含めない |
| U-config-086 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | Lambda では、TRUSTED_PROXY_HOPS が 1・2・10 のとき、設定エラーにする |
| U-config-087 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | Lambda では、TRUSTED_PROXY_HOPS が未指定・0・空文字なら、読み込める |
| U-config-088 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | Node サーバー（Lambda ではない）の TRUSTED_PROXY_HOPS=1 は、従来どおり読み込める |
| U-config-089 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | 評価環境の API の Lambda の設定（CLIENT_IP_HEADER と ORIGIN_VERIFY_ARN の組・TRUSTED_PROXY_HOPS なし）は、読み込める |
| U-config-090 | 実行設定（環境変数） > 接続元の識別設定の組み合わせ | Lambda でも、CLIENT_IP_HEADER だけ（オリジン秘密なし）は、設定エラーにする |

## `tests/unit/backend/runtime/hosted-file-server-lambda.test.ts`

### 概要

自前のファイルサーバー（ADR-0027）の Lambda の入り口（Function URL のイベントの変換・環境変数の読み取り）の単体テスト。 中核（createHostedFileServer）の動作は、`hosted-file-server.test.ts`。ここでは、イベント・レスポンスの対応だけを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-hosted-file-server-lambda-001 | Function URL のイベントの変換（createHostedFileServerLambdaHandler） | PUT（本文は、そのまま）→ GET: 置いたファイルを、レスポンスの形式（statusCode・headers・body）で返す |
| U-hosted-file-server-lambda-002 | Function URL のイベントの変換（createHostedFileServerLambdaHandler） | PUT: isBase64Encoded の本文は、復号して置く（UTF-8 の日本語を含む JSON も、そのまま読める） |
| U-hosted-file-server-lambda-003 | Function URL のイベントの変換（createHostedFileServerLambdaHandler） | HEAD は本文なし。Authorization ヘッダー名は、大文字・小文字を区別しない |
| U-hosted-file-server-lambda-004 | Function URL のイベントの変換（createHostedFileServerLambdaHandler） | ヘッダーがないイベントは、エラーにせず、401（認証なし）にする |
| U-hosted-file-server-lambda-005 | Function URL のイベントの変換（createHostedFileServerLambdaHandler） | メソッド・パス・本文がないイベントは、エラーにせず、405・404・400 にする |
| U-hosted-file-server-lambda-006 | 環境変数の読み取り（parseHostedFileServerEnv） | バケット名と、秘密情報のパスの接頭辞を読む（ログの水準は、任意） |
| U-hosted-file-server-lambda-007 | 環境変数の読み取り（parseHostedFileServerEnv） | バケット名・接頭辞がない、または、形式が正しくないときは、エラー（起動しない） |

## `tests/unit/backend/runtime/process-shutdown.test.ts`

### 概要

プロセスの終了処理のテスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-process-shutdown-001 | プロセスの終了処理 | 〈…〉: サーバーを止め（データを書き出し）、終了コード 0 で終了する |
| U-process-shutdown-002 | プロセスの終了処理 | 停止処理（データの書き込み）が失敗したら、ログに残し、非ゼロの終了コードで終了する |
| U-process-shutdown-003 | プロセスの終了処理 | 〈…〉: ログに残し、データを書き出してから、終了コード 1 で終了する。重ねて起きても、1回だけ処理する |

## `tests/unit/backend/runtime/runtime.test.ts`

### 対象のコード

- `src/backend/runtime/container.ts`（組み立て（コンポジションルート）。`createContainer`、`initialize`、`close`。設定の合成と、下記の各部分の組み合わせだけを行う。本番設定の必須の構成は、config.ts で検証する）
- `src/backend/runtime/container-types.ts`（`Container`・`ContainerOverrides`）、`build-storage.ts`（ストレージ。DynamoDB・メモリ／ファイル）、`build-identity.ts`（認証・資格情報。Cognito・アプリ内の認証）、`build-adapters.ts`（アダプタ）、`build-services.ts`（サービス）、`dev-controls.ts`（開発用の操作）、`seed-demo.ts`（デモデータの投入）。いずれも、`createContainer` を通して確かめる
- `src/backend/runtime/config.ts`（`parseConfig`、`ConfigError`）
- `src/backend/runtime/node-server.ts`（Node サーバー。`startNodeServer`。ローカル・E2E・負荷テストで、同じ Hono アプリを HTTP で提供し、スケジューラを動かす）
- `src/backend/runtime/lambda.ts`（Lambda のハンドラ。`createLambdaHandler`。関数の URL のイベントを処理し、組み立ては最初の呼び出しで1度だけ行う）

### 概要

組み立て・永続化・初期データ・Node サーバー・Lambda ハンドラの、実行時の結合部分を、実際のコンテナ・HTTP・ファイルで確かめる単体テスト（`runtime.test.ts`・`config.test.ts` が、組み立て・Node サーバー・Lambda ハンドラ・設定を担う）。

- 共通の環境変数 `ENV`: APP_MODE 'test'、DEV_API_ENABLED 'true'（開発用 API は既定で無効のため、明示的に有効にする）、LOG_LEVEL 'error'、PORT '0'（空いているポートを使う）、初期ユーザー（`tests/support/test-constants.ts` の TEST_USER: ID 'test-user'、名前 'テストユーザー'、パスワード 'Dummy-Passw0rd-test'。ダミー値）。
- 時計の固定: 一部のテストで `createControllableClock(TEST_NOW)`（2026-10-09T03:00:00Z）。ログは `NULL_LOGGER`（スケジューラのテストだけ、`info` を記録するロガー）。ID は、デモデータのテストで `createSequentialIdGenerator`。
- ファイル永続化のテストは、`mkdtempSync` で作った一時ディレクトリの store.json に書き出す。
- HTTP のテストは、実際のポート（PORT '0'）で `startNodeServer` し、`fetch` で呼び出す。

### 関連する UC

UC-13（U-runtime-002: 起動時に作成。U-runtime-006: 初期ユーザーのパスワードをハッシュで保存）。そのほか、組み立て・Node サーバー・Lambda ハンドラは、（UC に直接対応しない基盤: 実行時の組み立て・サーバー・Lambda）。デモデータ（U-runtime-004）は、ダッシュボード（UC-01）に表示するデモの状態（正常・注意・不明）を用意する処理の検証（`dashboardQuery` を使う）。

### テスト詳細

#### 組み立て（コンポジションルート）

| ID            | テスト名                                                                                                | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-runtime-002 | 初期化すると、ステータスコードの初期の定義と、最初のユーザーを用意する（冪等）                          | 前提: `ENV`（初期ユーザーあり）、ログは NULL_LOGGER。操作: `container.initialize` を2回呼ぶ。期待結果: ステータスコードのリポジトリの `list` は 8 件。ユーザーのリポジトリの `list` は 1 件（2回呼んでも増えない）。                                                                                                                                                                    |
| U-runtime-003 | 初期ユーザーの指定がなければ、ユーザーを作らない                                                        | 前提: APP_MODE 'test' のみ（初期ユーザーなし）。操作: `initialize`。期待結果: ユーザーの `list` は []。                                                                                                                                                                                                                                                                                   |
| U-runtime-004 | デモデータ（SEED_MODE=DEMO）で、設備・観測値・評価・通知を用意する。2回目は重複させない                 | 前提: `ENV` に SEED_MODE 'DEMO'、時計を TEST_NOW に固定、連番の ID 生成。操作: `initialize` を2回呼び、先頭の設備で `dashboardQuery.get`（horizon 'LONG'、periodDays 7）を呼ぶ。期待結果: 設備の `list` は 3 件（2回目で増えない）。ダッシュボードの summary の NORMAL・CAUTION・UNKNOWN が、いずれも 0 より大きい（正常・注意・不明が混在）。TEST_USER の未読通知の件数が 0 より大きい。 |
| U-runtime-005 | ファイル永続化: 終了時に書き出し、次の起動で読み込む                                                    | 前提: `ENV` に PERSISTENCE 'file'、DATA_FILE（一時ディレクトリの store.json）、SEED_MODE 'DEMO'。時計は TEST_NOW。操作: 1つ目のコンテナを `initialize` して `close`。同じ設定で2つ目のコンテナを作る（`initialize` は呼ばない）。期待結果: store.json を JSON として読むと `version: 1` を含む。2つ目のコンテナの設備は 3 件、ユーザーは 1 件。                                         |
| U-runtime-006 | ファイル永続化: 初期ユーザーのパスワードは、ハッシュ化して保存し、平文を保存ファイルに残さない          | 前提: `ENV` に PERSISTENCE 'file'、DATA_FILE（一時ディレクトリ）。操作: `initialize` して `close`、store.json を文字列で読む。期待結果: 内容に TEST_USER のパスワード（'Dummy-Passw0rd-test'）を含まない。'scrypt$'（ハッシュの形式の接頭辞）を含む。                                                                                                                                     |
| U-runtime-007 | 開発用の操作（時計・モック・リセット）は、無効にでき、そのとき undefined になる                         | 前提: (a) `parseConfig(ENV)` の `devApiEnabled` を false にした設定。(b) `parseConfig(ENV)` のまま（ENV が DEV_API_ENABLED 'true' を指定しているため有効）。操作: `createContainer`。期待結果: (a) `container.dev` は undefined。(b) defined。                                                                                                                                                                          |
| U-runtime-008 | 動作設定を、上書きできる                                                                                | 前提: `ENV`、`settings: { staleAfterIntervals: 10 }` を渡す。操作: `createContainer`。期待結果: `container.config.mode` は 'test'。`container.scheduler` は defined。                                                                                                                                                                                                                         |

#### Node サーバー（ローカル・E2E・負荷テスト）

| ID            | テスト名                                                                      | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-runtime-009 | 同じ Hono アプリを HTTP で提供し、ログインして API を呼び出せる。終了で止まる | 前提: `startNodeServer(parseConfig(ENV))`（PORT '0'）。操作: GET /health。POST /api/v1/auth/login（userId・password は TEST_USER）。返った accessToken を Authorization: Bearer で、GET /api/v1/status-codes。`server.close`。期待結果: /health は 200。ログインは 200。ステータスコード一覧は 200。終了後に GET /health を呼ぶと、リクエストが拒否される（`rejects.toThrow`）。 |
| U-runtime-010 | スケジューラを有効にすると、時間が来たジョブを実行する                        | 前提: `ENV` に SCHEDULER_ENABLED 'true'、SCHEDULER_TICK_SECONDS '1'。`info` ログを配列に記録するロガーを渡す。操作: 50ms ごとに記録を調べ、最大 5 秒待つ（5 秒で 「スケジューラが動きませんでした」の失敗にする）。見つかったら `server.close`。期待結果: ログに '評価を実行しました' が含まれる。                                                                                 |
| U-runtime-011 | ポートがすでに使われていれば、起動に失敗する                                  | 前提: 1つ目のサーバーを PORT '0' で起動。操作: 1つ目が使っているポートを PORT に指定して2つ目の `startNodeServer`。期待結果: 2つ目は例外で失敗する（`rejects.toThrow`。エラーの種類・メッセージは検証しない）。最後に1つ目を閉じる。                                                                                                                                               |

#### Lambda のハンドラ（関数の URL）

共通の準備: `functionUrlEvent(method, path, body)` で、関数の URL（ペイロード形式 2.0）のイベントを作る（host 'example.invalid'、sourceIp '192.0.2.10'、timeEpoch は TEST_NOW）。

| ID            | テスト名                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-runtime-012 | 同じアプリを、Lambda のイベントとして処理する（組み立ては最初の1回だけ） | 前提: `createLambdaHandler({...ENV, APP_MODE:'local', PERSISTENCE:'memory'})`。操作: GET /health、POST /api/v1/auth/login（TEST_USER の userId と誤ったパスワード 'wrong'）、再び GET /health を、同じハンドラで呼ぶ。期待結果: 1回目の /health は statusCode 200 で、本文の JSON は status 'ok' を含む。ログインは statusCode 401。2回目の /health は statusCode 200。 |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-runtime-014 | 組み立て（コンポジションルート） | 開発用 API が無効なとき、時計はシステム時計で、時刻を操作できる実装を持たない |
| U-runtime-015 | 組み立て（コンポジションルート） | 開発用 API を有効にした場合、起動時に警告のログを出す |
| U-runtime-016 | Lambda のハンドラ（関数の URL） | 本番（APP_MODE=production）で、Cognito の設定がなければ、設定エラーにする（ADR-0009） |
| U-runtime-017 | Lambda のハンドラ（関数の URL） | SEED_MODE は、Lambda では使えない（起動のたびにデモデータを投入しない） |
| U-runtime-018 | Lambda のハンドラ（関数の URL） | APP_MODE・PERSISTENCE が未設定なら、既定（local・メモリ）で動かさず、設定エラーにする |
| U-runtime-019 | Lambda のハンドラ（関数の URL） | ファイルの永続化は、読み取り専用のファイルシステム・複数の実行環境では使えないため、拒否する |
| U-runtime-020 | Lambda のハンドラ（関数の URL） | DEV_API_ENABLED=true と指定されても、Lambda では開発用 API を登録しない |
| U-runtime-021 | Lambda のハンドラ（関数の URL） | ログインの試行回数の制限は、イベントの接続元（sourceIp）ごとに数え、X-Forwarded-For は信頼しない |
| U-runtime-022 | Lambda のハンドラ（関数の URL） | 初期化が失敗しても、失敗を保持せず、次の呼び出しで再試行する |
| U-runtime-023 | Lambda のハンドラ（関数の URL） | 初期化の非同期処理が失敗した場合も、次の呼び出しで再試行する |
| U-runtime-024 | 組み立て（コンポジションルート） | 組み立ての結果（コンテナ）は、決まった項目だけを返す（公開の形を固定する） |
| U-runtime-025 | 組み立て（コンポジションルート） | 農業情報基盤への送信のタイムアウトは、上書きした動作設定（federation.ioTimeoutMs）に従う |

## `tests/unit/backend/runtime/node-server-shutdown.test.ts`

### 概要

Node サーバーの停止処理の単体テスト。進行中のジョブを上限つきで待ってからサーバーを止めること、`server.close()` に上限があることを検査する（上限の待ちは、フェイクタイマーで、実時間を待たない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-runtime-026 | Node サーバーの停止処理 | 進行中のジョブの完了を待ってから、サーバーを止める |
| U-runtime-027 | Node サーバーの停止処理 | ジョブが上限を超えても終わらなければ、警告のログを出して、停止を続ける |
| U-runtime-028 | Node サーバーの停止処理 | ジョブが動いていなければ、警告なしで、すぐ停止する |
| U-runtime-029 | サーバーを止める処理（closeServer） | close のコールバックが上限内に呼ばれれば、成功する。待機中の接続も閉じる |
| U-runtime-030 | サーバーを止める処理（closeServer） | close の失敗は、そのまま reject する |
| U-runtime-031 | サーバーを止める処理（closeServer） | close のコールバックが上限内に呼ばれなければ、reject する |

## `tests/unit/backend/runtime/simulate-cli.test.ts`

### 概要

シミュレーションのコマンド（`pnpm simulate`）の単体テスト: 引数の検証・本番へ置かないための制限・HTTP の置く処理・状態ファイル・実行と終了コード。 時計・待つ・ファイル・通信は、差し替える（仮想の時計で待たずに流し、実際には、通信しない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-simulate-cli-001 | 引数の検証（parseSimulateArgs）: 既定値・書き方 | URL だけ指定すると、既定の設備（ロボット 2 台・センサー 1 台）・標準シナリオ・倍速 60・10 秒ごと・1 日分 |
| U-simulate-cli-002 | 引数の検証（parseSimulateArgs）: 既定値・書き方 | URL は、環境変数 SIM_FILE_SERVER_URL からも指定できる。引数が優先する |
| U-simulate-cli-003 | 引数の検証（parseSimulateArgs）: 既定値・書き方 | 設備のパス（--robot・--sensor）は、繰り返して指定でき、指定すると既定を置き換える。順番が、設備の番号になる |
| U-simulate-cli-004 | 引数の検証（parseSimulateArgs）: 既定値・書き方 | シナリオ・倍速・間隔・開始時刻・日数・再開・状態ファイル・試し実行を、指定できる |
| U-simulate-cli-005 | 引数の検証（parseSimulateArgs）: 既定値・書き方 | URL がなければ、設定エラー |
| U-simulate-cli-006 | 引数の検証（parseSimulateArgs）: 既定値・書き方 | 不正な指定 〈…〉 は、設定エラー |
| U-simulate-cli-007 | 引数の検証: 本番へ置かないための制限 | ファイルのパスは、/<robot\|environment-sensor>/sim-<名前>/<ファイル>.json だけ。実際の設備のパスに、置けない |
| U-simulate-cli-008 | 引数の検証: 本番へ置かないための制限 | 同じパスを 2 回指定できない |
| U-simulate-cli-009 | 引数の検証: 本番へ置かないための制限 | ローカル（127.0.0.1・localhost・[::1]）以外は、https と --target development が必要。トークンも、環境変数で必要 |
| U-simulate-cli-010 | 引数の検証: 本番へ置かないための制限 | --target は development だけ。本番（production など）は、指定できない |
| U-simulate-cli-011 | 引数の検証: 本番へ置かないための制限 | URL に、認証情報・パス・クエリ・断片を含められない（トークンやホスト名が、ログに漏れる経路を、作らない） |
| U-simulate-cli-012 | 引数の検証: 本番へ置かないための制限 | エラーのメッセージに、URL（ホスト名）・トークンの値を含めない |
| U-simulate-cli-013 | 引数の検証: 本番へ置かないための制限 | ローカルで、トークンの指定がなければ、ローカル用のダミーのトークン（dev:file-server と同じ）を使う |
| U-simulate-cli-014 | シナリオの読み込み（loadScenario） | standard-day は、内蔵の標準シナリオ |
| U-simulate-cli-015 | シナリオの読み込み（loadScenario） | .json のファイルは、読み込んで検証する。ファイルがない・JSON でない・内容が不正なときは、設定エラー（値は、含めない） |
| U-simulate-cli-016 | シナリオの読み込み（loadScenario） | standard-day でも .json でもない名前は、設定エラー |
| U-simulate-cli-017 | 置く処理（createHttpPut） | PUT で、パスに、Bearer のトークン・JSON の本文を送る。成功（2xx）は、ok |
| U-simulate-cli-018 | 置く処理（createHttpPut） | HTTP 〈…〉 は、続けても無駄な失敗（fatal） |
| U-simulate-cli-019 | 置く処理（createHttpPut） | HTTP 〈…〉 は、一時的な失敗（続ける） |
| U-simulate-cli-020 | 置く処理（createHttpPut） | 通信の失敗は、一時的な失敗。理由には、エラーの種類だけを入れる（メッセージ・ホスト名は、入れない） |
| U-simulate-cli-021 | 実行（runSimulateCli） | 標準の一日を流し、すべての設備に、各回ごとに置いて、終了コード 0。開始と完了の案内を出す（ホスト名は出さない） |
| U-simulate-cli-022 | 実行（runSimulateCli） | 回ごとに、シナリオの時刻・何日目・置いた件数・ロボットのステータスを出す |
| U-simulate-cli-023 | 実行（runSimulateCli） | --dry-run は、通信せず、状態ファイルも書かない。その旨を案内する |
| U-simulate-cli-024 | 実行（runSimulateCli） | 各回のあと、状態ファイルを書く。中断（Ctrl+C 相当）すると、終了コード 0 で、続きの案内を出す |
| U-simulate-cli-025 | 実行（runSimulateCli） | --resume で、状態ファイルの続きから（時刻・累積を引き継ぎ、終了の時刻も、最初のまま）。終わったあとの再開は、何もしない |
| U-simulate-cli-026 | 実行（runSimulateCli） | --resume で、状態ファイルがなければ、最初から。シナリオ・設備が、状態ファイルと違えば、設定エラー（終了コード 1） |
| U-simulate-cli-027 | 実行（runSimulateCli） | 壊れた状態ファイルでの --resume は、設定エラー |
| U-simulate-cli-028 | 実行（runSimulateCli） | 認証の失敗（HTTP 401）は、終了コード 1。トークンを確認する案内を出し、トークンの値は出さない |
| U-simulate-cli-029 | 実行（runSimulateCli） | 引数が不正なら、案内を出して、終了コード 1（通信しない） |
| U-simulate-cli-030 | 実行（runSimulateCli） | シナリオの JSON ファイルを指定して、流せる |
| U-simulate-cli-031 | 実行（runSimulateCli）: そのほかの経路 | ローカル以外（開発サイト）への試し実行は、接続先を「開発サイト」と案内する（URL・トークンは出さない） |
| U-simulate-cli-032 | 実行（runSimulateCli）: そのほかの経路 | 一時的な失敗が続いて止まったときは、終了コード 1。理由を示し、トークンの案内は出さない |
| U-simulate-cli-033 | 実行（runSimulateCli）: そのほかの経路 | 状態ファイルの形が違えば（JSON としては読める）、設定エラー |
| U-simulate-cli-034 | 実行（runSimulateCli）: そのほかの経路 | 設定の誤りでない予期しない例外は、握りつぶさず、そのまま投げる |
| U-simulate-cli-035 | 実行（runSimulateCli）: そのほかの経路 | Error でないものが投げられた通信の失敗も、一時的な失敗として扱う |
| U-simulate-cli-036 | シナリオの読み込み（loadScenario） | recurrence-check は、内蔵の確認用シナリオ（再発の通知を確かめる。ADR-0033） |

## `tests/unit/backend/runtime/simulate-api.test.ts`

### 概要

シミュレーション（`pnpm simulate`）の、介入記録の API への記録の単体テスト: 環境変数の組み合わせ・試し実行・401 の扱い・トークンを出力しないこと・API の呼び出しの内容。通信は、偽の fetch に差し替える。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-simulate-api-001 | 介入記録の API の指定（環境変数） | どちらも指定がなければ、介入記録の記録先はない（ファイルを置くだけ） |
| U-simulate-api-002 | 介入記録の API の指定（環境変数） | 両方を、--target development とともに指定すると、記録先になる（URL は、正規化する） |
| U-simulate-api-003 | 介入記録の API の指定（環境変数） | 片方だけの指定は、設定エラー。メッセージに、足りない項目の名前だけを示し、URL・トークンの値は含めない |
| U-simulate-api-004 | 介入記録の API の指定（環境変数） | --target development がなければ、設定エラー（本番へは、記録できない）。値は、含めない |
| U-simulate-api-005 | 介入記録の API の指定（環境変数） | URL は、http・https のスキーム・ホスト（・ポート）だけ。パス・認証情報・クエリ・別のスキームは、設定エラー（値は、含めない） |
| U-simulate-api-006 | 介入記録の API への記録（runSimulateCli） | 指定があれば、定義の数だけ POST /api/v1/interventions を呼ぶ。ID トークンを Bearer で付け、本文は、介入記録の入力（通知つきは通知に紐づく） |
| U-simulate-api-007 | 介入記録の API への記録（runSimulateCli） | 指定がなければ、API を呼ばず、ファイルを置くだけ（記録しない旨を案内する） |
| U-simulate-api-008 | 介入記録の API への記録（runSimulateCli） | --dry-run は、API を呼ばない（記録する予定の件数だけ示す） |
| U-simulate-api-009 | 介入記録の API への記録（runSimulateCli） | 401 は、記録の失敗として数え、シミュレーションは止めない。最後に、失敗の件数と、トークンの期限切れかもしれない旨を示す（トークンは出さない） |
| U-simulate-api-010 | 介入記録の API への記録（runSimulateCli） | 通知の取得に失敗（401 以外）しても、紐づけずに記録する。その件数を報告する |
| U-simulate-api-011 | 介入記録の API への記録（runSimulateCli） | 設備が登録されていない（ファイルパスが合わない）ときは、記録できず、失敗として数える（値は、出さない） |
