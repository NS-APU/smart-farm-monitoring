# 開発仕様書

目的: アプリを実装・テストするための仕様詳細を定める。モジュールとポート／アダプタの対応、AWS なしで動かすローカル実行構成、未確定事項の暫定仕様の対応表（決定・詳細の文書と実装の場所）、ユースケースと画面・API・ジョブの対応、処理の流れ（シーケンス図）を示す。

> **この文書の位置づけ**
> - 画面・API・ジョブの振る舞いは [functional-specification.md](./functional-specification.md)、構成の方針は [architecture.md](../architecture/architecture.md)、データ項目は [data-dictionary.md](../data/data-dictionary.md)、観点・判断基準は [viewpoint/](../viewpoint/) に従う。ここには**重複して書かず**、開発のために決めた事項（構成、ローカル実行、暫定仕様の対応表、処理の流れ）のみを書く
> - 要件・ユースケース・設計のうち、発注者への確認が必要な事項（Q-番号）は、4章に、**決定・詳細の文書と実装の場所**を示す。確認の結果で変わる場合は、4章の「実装の場所」の1か所（設定・定数・アダプタ）を変える

## 2. モジュールとポート／アダプタ

層と依存の向き、モジュールと責務は、[ADR-0001](../adr/0001-modular-monolith-ports-and-adapters.md)・[architecture.md](../architecture/architecture.md) 4 章、コーディング規約は [coding-standards.md](../../20_development/coding-standards.md)。

### 2.3 ポートとアダプタ

ポートは `src/backend/application/ports/` に定義する。ローカルのアダプタは `src/backend/infrastructure/local/`。

| ポート | 役割 | ローカル・テスト | 本番 |
|--------|------|----------------------------|------------------|
| `FileSourcePort` | ファイルの一覧（設備ごとの失敗を `onFailure` で渡し、ほかの設備を続けられる）・読み取り・接続テスト（設備単位 `testEquipment`。読み取り専用。ADR-0026）。各呼び出しは、任意の `{ signal }`（`AbortSignal`）で中止できる（中止は `OperationTimeoutError`）。取得サイズの上限（`maxFileBytes`）は、ポートの引数ではなく、アダプタの構築時の設定で、超えたファイルは `TOO_LARGE`（取り込み側も、一覧のサイズで先に弾く） | `infrastructure/http/`（`address-guard.ts`: 内部のアドレスの判定、`http-probe.ts`: HTTP の接続テスト。ADR-0022） | SFTP・S3 等（Q-002）。HTTP のアダプタに契約テスト（`tests/support/file-source-contract.ts`）を適用。ディレクトリ・S3 のモックは、ない（ADR-0025） |
| `FormatProfile` / `FormatProfileRegistry` | ファイルの解釈（レイアウトと項目の対応づけ。版と状態） | `format-profiles/declarative-profile.ts`: 宣言的な設定（JSON）で、ロボット JSON・環境センサー CSV を読む | 確定仕様の FormatProfile を追加・差し替え（FR-1.12） |
| `Repository`（15種） | 永続化。`Repositories` にまとめる | `local/local-repositories.ts`（組み立て）と `local/repositories/`（集約ごとの実装）: メモリ + JSON ファイル（3.4） | `dynamodb/dynamodb-repositories.ts`（組み立て）と、集約ごとの実装: DynamoDB（物理設計は [data-model.md](../data/data-model.md) 2章・[ADR-0007](../adr/0007-dynamodb-table-design.md)。対応は 4.3） |
| `NotifierPort` | Web Push の配信（画面内の通知は、通知の保存そのもの）。`signal` は受けない（`web-push` ライブラリが `AbortSignal` に対応しないため）。通信の中止は、ライブラリの時間切れ（8 秒。`WEB_PUSH_REQUEST_TIMEOUT_MS`）が行い、外側の時間（`withTimeout`。既定 30 秒）より短くする | `web-push/web-push-notifier.ts`: プッシュサービスへ実際に送る（`WEB_PUSH_DELIVERY=vapid`。送信は `library-sender.ts`〔`web-push` 3.6.7〕）。`local/dummy-web-push.ts`: 配信を記録（テスト通知は、別に記録する）。成功・失敗・購読無効を再現（既定。ローカル・テスト） | Web Push の配信サービス。メール等の追加 |
| `FederationPort` | 農業情報基盤への送信（任意の `{ signal }` で中止できる） | `mock-federation.ts`: 受け取りを記録。成功・停止・遅延・拒否を再現 | `http/ngsi-ld-federation.ts`（NGSI-LD の upsert。`FEDERATION_MODE=ngsi-ld`。ADR-0024）。接続先が未設定のあいだは、保留 |
| `AuthPort` | 認証（誰か）。ロールから権限への変換は、アプリケーション層の `AccessPolicy` | `local-auth.ts`: アプリ内のユーザーID・パスワード、セッション、試行回数の制限（3.6）。`cognito/cognito-identity.ts`: Amazon Cognito（ADR-0008。`AUTH_PROVIDER=cognito`） | Amazon Cognito |
| `ClockPort` | 現在時刻と待機（`sleep`） | `clocks.ts`: システム時計、操作できる時計（固定・進行） | （同じ） |
| `SecretPort` | 秘密情報の読み取り（任意の `signal` で中止できる）・書き込み・状態（非同期） | `ssm/ssm-secret.ts`: パラメータストア（SecureString。5 分のキャッシュ。`get` の `refresh` で取り直す）。`local/env-secret.ts`: メモリ・環境変数 `SECRET_<参照名>`（ローカル・テスト） | Secrets Manager（自動のローテーションが要るとき） |
| `PasswordHasherPort` | パスワードのハッシュ化（ローカルの資格情報が使う） | `password-hasher.ts`: scrypt（ソルトつき） | Cognito では、使わない（ユーザーのパスワードを持たない） |
| `CredentialPort` | 資格情報（パスワード）の管理（作成・再設定・削除）。ユーザー管理（UC-14）・最初のユーザーが使う | `local-credentials.ts`: ハッシュを、ユーザーの記録に持つ | `cognito/cognito-identity.ts`: Cognito（`AdminCreateUser`・`AdminSetUserPassword`・`AdminDeleteUser`） |
| `LoginThrottlePort` | ログインの試行回数の制限（接続元ごと。複数の実行環境で共有する実装が使う） | `in-memory-login-throttle.ts`: メモリ（接続元の数に上限あり。ローカルの認証 `local-auth.ts` も、これを使う） | `dynamodb/login-throttle.ts`: DynamoDB（`LOGINFAIL`。接続元は、オリジンの秘密から導いた鍵の HMAC-SHA256 でキーにする。失敗は、UpdateItem で原子的に数える。TTL で自動削除） |
| `IdGeneratorPort` | 識別子の生成 | `ids.ts`: UUID、連番（テスト用） | （同じ） |
| `Logger` | 構造化ログ（JSON） | `logging/json-logger.ts`: 標準出力、秘密情報らしい名前の項目をマスク | Powertools の Logger 等への差し替え可 |

`Repositories` の15種: 設備、ステータスコード、未登録のコード値の記録（SC-12-5）、判断基準（変更後）、観測値、評価結果（最新と状態変化）、通知（既読は利用者ごと）、取り込み（ファイルの記録・ログ）、連携キュー（ログ）、変更履歴、手動入力、ユーザー、閲覧の割り当て、Web Push の購読、設定。

### 2.4 評価エンジンの構造

評価エンジンの構造は、[architecture.md](../architecture/architecture.md) 7 章を参照する。

## 3. ローカル実行構成（AWS なしで、E2E・負荷テストを動かす）

起動の方法は [commands.md](../../00_project/commands.md)、環境変数は [`.env.example`](../../../.env.example) と `src/backend/runtime/config.ts`（変数の定義・検証・既定値）。

### 3.1 全体

本番は、Hono のアプリを Lambda のハンドラとして使い、DynamoDB・Cognito・EventBridge 等を使う。ローカルでは、**同じ Hono アプリを Node のサーバーとして起動**し、ポートのローカル実装（メモリ／ファイルの Repository、モックの外部サービス、アプリ内の認証、操作できる時計）に差し替える。ドメイン・アプリケーション・提示のコードは、本番と同じ。

```mermaid
flowchart LR
  B[ブラウザ / Playwright] -->|/| V[Vite の開発サーバー<br>:5173]
  V -->|/api/v1 を中継| H[Hono アプリ<br>Node サーバー :8787]
  subgraph APP[バックエンド（同じコード）]
    H --> SV[サービス]
    SCH[スケジューラ<br>手動・テスト・タイマー] --> SV
  end
  SV --> REPO[(Repository<br>メモリ + JSON ファイル)]
  SV --> FS[ファイルサーバー（HTTP）<br>ローカルは dev:demo-feed]
  SV --> FED[農業情報基盤のモック]
  SV --> WP[Web Push のダミー]
  SV --> AUTH[ローカルの認証]
  CLK[操作できる時計] -.-> SV
  DEV[開発用 API /api/v1/dev/*] -.->|停止・遅延・時計・リセット| FS & FED & WP & CLK & REPO
```

### 3.4 Repository のローカル実装（インメモリ + ファイル永続化）

- `infrastructure/local/local-store.ts`: コレクション（キー → 値の Map）を持ち、変更を一定時間（既定 300 ms）まとめて、JSON ファイルへ書く（一時ファイルに書いてから置き換える）。読み込み時に、**各値をスキーマで検証**する（壊れたデータを内部に渡さない）。`PERSISTENCE=memory` ではファイルを使わない
- `infrastructure/local/local-repositories.ts`: 15種の Repository を組み立てる。集約ごとの実装は `infrastructure/local/repositories/`（観測値・通知・取り込みと連携・設備などのマスタ・評価・手動入力と変更履歴・ユーザーと購読）にあり、コレクションの上に実装する。観測値は、設備ごとの索引と、計測日時の順の索引（一意キーと計測日時。保存した新しい一意キーは、次の参照でまとめて加える。読み込みの直後に作る）を持ち、一覧の既定の並べ替え（計測日時）は、全件を並べ替えず、索引をたどって先頭のページだけを取り出す。一覧は、サーバー側で絞り込み・並べ替え・ページ分割する（カーソルは、位置を符号化した不透明な文字列。不正なカーソルは入力不正）
- DynamoDB の実装（`infrastructure/dynamodb/`）は、**同じ `Repositories` の別実装**。AWS SDK（`@aws-sdk/client-dynamodb`・`@aws-sdk/lib-dynamodb`）は、このアダプタだけが使う。**契約テスト**（`tests/integration/repository-contract.test.ts`）を、メモリ・ファイル・DynamoDB（DynamoDB Local）の 3 つに適用している（手順は [commands.md](../../00_project/commands.md)）。DynamoDB 固有の振る舞いは、`tests/integration/dynamodb-adapter.test.ts`
- 既知の差: 観測値の保存と連携キューへの追加は、本番ではトランザクション書き込みで同時に行う（ADR-0004）。取り込みでは、ローカルも DynamoDB のアダプタも、Repository ごとの呼び出しのため、別々（同時に書く対応は、取り込みの組み立てを AWS に合わせるときに行う）。**手動入力の保存・修正・削除は、入力・観測値・連携キューの項目を、`ManualEntryRepository.commitWrite` の 1 回の不可分な書き込みで行う**（DynamoDB は `TransactWriteItems`。ローカルは、確認の後の書き込みを、`await` を挟まない同期の処理で、1 つずつ行い、途中で失敗する経路がないため、巻き戻しは持たない）。DynamoDB の観測値の一覧（レジストリ）・最終の受信日時の更新は、条件つき・追加のため、トランザクションの外で先に行う。上限（100 件）の超過と、一意キーの重なり（書く前の確認）では、更新せずに拒否する。トランザクション自体の失敗（競合の再試行の枯渇など）の後は、更新だけが残りうるが、冪等で、単調に増えるだけで、許容する。書き込みごとに ClientRequestToken を付け、応答だけが失われた SDK の再試行でも、二重に書かない。観測値の一意キー（設備・項目・計測日時・手動入力）の重なりは、書き込みの条件（まだない・論理削除済み・同じ入力のもの）で防ぎ、同時の保存は、片方だけが成功する（もう片方は CONFLICT 409）。変更履歴・評価は、後段で、失敗しても保存の結果に影響しない（変更履歴の記録の失敗は、`AuditService.record` が `error` ログに残して握りつぶす。全サービス共通。ADR-0035）

### 3.5 モックの外部サービス

| モック | 内容 | 停止・遅延の再現 |
|--------|------|------------------|
| ファイルサーバー（HTTP） | テストのプロセスの中の HTTP サーバー（`tests/support/http-file-server.ts`。127.0.0.1。空きポート）。設備の `sourceFilePath` への `HEAD`・`GET` に答える（`Last-Modified`）。ファイルがなければ 404。リクエストを記録する。合成データは `tests/fixtures/file-server/`。バックエンドの `faults.fileServer` と開発用 API `/dev/mocks/file-server` は、ない | `UP`／`DOWN`（接続できない）／`SLOW`（`delayMs`）。時計の `sleep` を使うため、固定した時計では、待たずに時刻だけが進む |
| 農業情報基盤 | 受け取った項目を記録する（`received()`） | `UP`／`DOWN`（停止。連携は保留）／`SLOW`／`REJECT`（受け付けない。連携は失敗） |
| Web Push | 配信を記録する（`delivered()`）。実際のブラウザへの配信は行わない | `UP`／`DOWN`（配信失敗。再送の検証）／`REJECT`（購読が無効。購読を無効にする検証） |

停止・遅延は、開発用 API（3.8）から切り替える。E2E では、実際の Web Push の配信は検証せず、購読の登録・解除と、配信の記録を検証する。ブラウザの Web Push の機能（Push API・通知の許可）は、テストの初期化スクリプトで差し替え、サービスワーカー（`/sw.js`）の登録、サーバーへの購読の登録、ダミーの配信の記録は、実際のものを使う（`tests/e2e/support/push.ts`）。サービスワーカー本体（`public/sw.js`）は、登録された実物のサービスワーカーに push・notificationclick のイベントを渡し、`showNotification`・`openWindow` の引数と、通知を閉じる動作（開いているウィンドウがない場合）を確認する（ヘッドレスの Chromium は、サービスワーカーからの通知の表示を許可しないため、これらは記録する関数に差し替える）。Push サービスからの実際の配信、OS・ブラウザの通知の見た目、実機のブラウザの許可の操作は、E2E では確認できない（実際の配信は、`web-push/web-push-notifier.ts`。E2E は、ダミーの配信の記録を使う。push の本文の形式 `{ title, message, notificationId }` は、`src/shared/schemas/notification.ts` の `PushPayloadSchema`）。

### 3.6 認証のローカル実装（`AuthPort`）

`infrastructure/local/local-auth.ts`。Cognito 版は、`infrastructure/cognito/cognito-identity.ts`（ADR-0008。ローカルとの違いは、ADR の表）。

- パスワードは、Node 標準の `scrypt`（ソルトつき）でハッシュ化して保存する。平文を保存・出力しない。ユーザーが存在しない場合も同じ時間をかけて検証し、処理時間でユーザーの存在を推測させない
- セッションは、不透明なランダムなトークン（アクセス・リフレッシュ）。サーバー側には**ハッシュのみ**を持つ。メモリのみで保持する（再起動で再ログイン）。ユーザーのロール・削除は、次のリクエストから反映する。ユーザーの削除・パスワードの再設定では、そのユーザーのセッションを失効する（本人が自分のパスワードを再設定した場合は、操作に使ったセッションだけを残す）。セッションは、ユーザーの作成日時（世代）を持ち、同じ ID で再登録されたユーザーには、削除前のトークンが使えない。メモリの上限: 期限切れのセッションは発行のたびに掃除し、失敗の記録を持つ接続元は 10,000 まで
- ミドルウェアで、**全ルートに認証・認可を適用**する（`presentation/create-app.ts`）。公開ルートは、ルート一覧（`presentation/route-table.ts`）に `PUBLIC` と明示する（ログイン・更新のみ）。権限は、サーバー側で確認する

### 3.7 時計の固定・進行（`ClockPort`）

- すべての時刻の取得・待機は、`ClockPort`（`now()`・`sleep(ms)`）を介する。直接 `new Date()` を使うのは、システム時計の実装・ミドルウェアの処理時間・UI のみ
- 操作できる時計（`infrastructure/local/clocks.ts`）は、**固定**（`freeze`）・**進行**（`advance`）・**設定**（`set`）・**固定の解除**（`unfreeze`。設定した時刻から実時間で進む）ができる。固定中の `sleep` は、待たずに時刻だけを進める（再試行の待ち時間を、テストで即座に再現できる）
- `local`／`test` の組み立てでは、常に操作できる時計を使う（固定していない間は実時間と同じ）。テストは、固定した時計（`tests/support/test-context.ts` の `TEST_NOW`）で始める

### 3.8 スケジューラ・ジョブ・開発用 API

- ジョブは `JobRunner`（`application/jobs/job-runner.ts`）が、識別子（JB-01〜JB-05）から実行する。EventBridge（ジョブの Lambda。ロックで重複を防ぐ。ADR-0011）・ローカルのスケジューラ・テスト・開発用 API が、同じ入口を使う
- ジョブの Lambda は、実行の文脈の残り時間から、安全の余裕（10 秒）を引いた**期限**（`application/jobs/deadline.ts`）を作り、JB-01 に渡す。取り込みは、取り込み元の切り替え前・ファイルの処理前に期限を確認し、達したら打ち切る。処理しなかった取り込み元・ファイルは、取り込みログに「時間の予算の都合で、次回へ持ち越しました」（結果 PARTIAL）として残し、次回、先に処理される。ローカル・手動の取り込み実行・テストは、期限なし。ADR-0011
- スケジューラ（`application/jobs/scheduler.ts`）は、時計に基づいて、前回の実行から間隔が過ぎたジョブを実行する。`tick()` を**手動・テストから呼び出せる**。サーバー内の定期実行は `SCHEDULER_ENABLED=true`（実時間の間隔で `tick()` を繰り返す）。既定の間隔: JB-01（取り込み。設備ごとの取得間隔は、ジョブの中で判定。取り込み元は、最後の開始が古い順に処理する）1分、JB-02（評価。データ途絶の確認）5分、JB-03（連携）5分、JB-04（通知の配信）1分。1つのジョブの失敗は、他のジョブに影響しない
- **開発用 API**（`/api/v1/dev/*`。`DEV_API_ENABLED=true` のときだけ登録する（既定は無効。`production`・Lambda では常に無効）。ログインが必要で、権限は設けない）:

| API | 内容 |
|-----|------|
| `POST /dev/reset` | データを消し、初期データ（と、`{ "seed": "DEMO" }` ならデモの設備・合成データ、`{ "seed": "EQUIPMENT" }` ならデモの設備のみ。`equipmentCreatedAt`（ISO 日時、省略可）で、`EQUIPMENT` の設備の登録日時を指定する。省略は、時計の現在時刻。`DEMO` の設備の登録日時は、合成データの期間の開始）を入れ直す。モックの状態と時計も戻す。初期ユーザーは作り直す（時計が実時間に戻るため、ログインし直す） |
| `POST /dev/observations`（`{ observations[], series[], evaluate?, alignEquipmentRegistration? }`） | 観測値を直接投入する（E2E の前提のデータ用）。`series` は、期間・間隔・値から展開する（上限あり）。`evaluate`（既定 true）なら、保存後に評価を更新する。`alignEquipmentRegistration`（既定 false）が true なら、設備の登録日時を、投入する観測値の最も早い計測日時まで早める（データ活用度合いは、登録日時から数える） |
| `GET /dev/clock`・`PUT /dev/clock`（`{ at?, mode?: FREEZE／RUNNING }`）・`POST /dev/clock/advance`（`{ minutes }`） | 時計の確認・設定・固定・解除・進行 |
| `POST /dev/scheduler/tick` | 間隔が来たジョブを実行 |
| `POST /dev/jobs/{JB-01〜JB-05}/run` | ジョブを1つ実行（JB-01 は、取得間隔が来た設備） |
| `PUT /dev/mocks/{federation／web-push}`（`{ mode?, delayMs? }`） | モックの停止・遅延の切り替え |
| `GET /dev/mocks/federation/received`・`GET /dev/mocks/web-push/delivered` | モックが受け取った内容 |

## 4. 未確定事項の暫定仕様（決め打ち）

暫定仕様ごとに、決定・詳細がある文書と、実装の場所を対応づける。値・規則の内容は、「決定・詳細の文書」（ADR・専用文書）を正とする。確認の結果で変わる値は、「実装の場所」の 1 か所を変える。未確認の事項（Q-番号）の状況は、[open-questions.md](../requirements/open-questions.md) にある。

### 4.1 暫定仕様の一覧

| No. | 項目 | 決定・詳細の文書 | 確認事項 | 実装の場所 | 補足 |
|-----|------|------------------|----------|------------|------|
| 1 | 認証・ロール | [ADR-0013](../adr/0013-environments-and-access-control.md) 3 章、[functional-specification.md](./functional-specification.md) 4 章（権限） | - | `shared/constants/permissions.ts`、`application/auth/access-policy.ts`、`ROLE_DEFINITIONS_JSON`、`presentation/route-table.ts` | - |
| 2 | 最初のユーザーの作成 | [ADR-0008](../adr/0008-cognito-authentication.md)（最初のユーザー）、[ADR-0013](../adr/0013-environments-and-access-control.md) 3 章、[commands.md](../../00_project/commands.md)（`pnpm initial-user`） | - | `infrastructure/local/initial-user.ts`、`runtime/initial-user-cli.ts`、`runtime/config.ts` | - |
| 3 | ログイン試行の制限・セッション | [ADR-0020](../adr/0020-authentication-rules.md) D-44、[ADR-0010](../adr/0010-client-ip-from-cloudfront-function.md)、[ADR-0008](../adr/0008-cognito-authentication.md)、[security.md](../../20_development/security.md)、[security-design.md](../architecture/security-design.md) | - | `infrastructure/local/local-auth.ts`、`shared/schemas/auth.ts` | 失敗だけを数える（成功も数えると、E2E・複数ユーザーの利用で、制限に達するため）。成功でも、失敗の回数を消さない（時間の経過だけで消える。成功で消すと、失敗と成功の繰り返しで、制限を回避できるため） |
| 4 | 取得間隔の既定値 | [ADR-0016](../adr/0016-ingestion-federation-rules.md) D-11 | Q-001 | `shared/constants/status.ts`（`EQUIPMENT_INTERVAL_MINUTES_OPTIONS`・`DEFAULT_INTERVAL_MINUTES_BY_TYPE`）、`shared/schemas/equipment.ts` | - |
| 5 | 「データが古い」の基準 | [ADR-0016](../adr/0016-ingestion-federation-rules.md) D-12、[ADR-0028](../adr/0028-dashboard-improvement.md) D-1、[evaluation.md](../viewpoint/evaluation.md) 5 章 | - | `application/query/dashboard-query.ts`、`shared/schemas/equipment.ts`（`staleThresholdMinutesOf`）、`STALE_AFTER_INTERVALS`、`MIN_STALE_THRESHOLD_MINUTES` | - |
| 6 | 通知の既読の単位 | [ADR-0019](../adr/0019-notification-rules.md) D-39 | Q-018、Q-011 | `application/ports/repositories.ts`（`NotificationRepository`）、`infrastructure/local/repositories/notification-repository.ts` | - |
| 7 | 「不明」の通知 | [ADR-0019](../adr/0019-notification-rules.md) D-37 | - | `domain/notification-rules.ts` | - |
| 8 | 通知の作成条件・重複抑制 | [ADR-0019](../adr/0019-notification-rules.md) D-38・D-42・通知の単位、[ADR-0028](../adr/0028-dashboard-improvement.md) D-1、[evaluation.md](../viewpoint/evaluation.md) 7 章 | - | `domain/notification-rules.ts`、`application/settings.ts` | - |
| 9 | 手動入力と自動取り込みの重なり | [ADR-0018](../adr/0018-manual-input-and-data-rules.md) D-26、[ADR-0028](../adr/0028-dashboard-improvement.md) D-3、[evaluation.md](../viewpoint/evaluation.md) 5 章 | - | `domain/evaluation/measures.ts`、`manual-usage.ts` | - |
| 10 | 判断基準変更の過去の評価 | [evaluation.md](../viewpoint/evaluation.md) 8 章 | - | `application/evaluation/evaluation-service.ts`、`domain/evaluation/messages.ts`、`domain/notification-rules.ts`（通知の本文に「判断基準の変更による」。評価を保存時に実行する環境のみ。AWS では付かない。[ADR-0019](../adr/0019-notification-rules.md)） | - |
| 11 | 評価の単位 | [ADR-0017](../adr/0017-evaluation-rules.md) D-19、[ADR-0019](../adr/0019-notification-rules.md)（通知の単位）、[evaluation.md](../viewpoint/evaluation.md) 1 章 | - | `application/evaluation/scope.ts`・`evaluation-service.ts`、`domain/evaluation/worst-result.ts`、`shared/constants/viewpoints.ts` | - |
| 12 | 短期・長期の定義 | [evaluation.md](../viewpoint/evaluation.md) 5 章、[operation-health.md](../viewpoint/operation-health.md) 2 章、[ADR-0017](../adr/0017-evaluation-rules.md) D-15・D-18・D-23、[ADR-0018](../adr/0018-manual-input-and-data-rules.md) D-26、[ADR-0028](../adr/0028-dashboard-improvement.md) D-1 | Q-009 | `domain/evaluation/scope-evaluator.ts`、`measures.ts`、`viewpoints/`、`shared/constants/items.ts` | - |
| 13 | データの品質（欠損・不正・遅延） | [ADR-0016](../adr/0016-ingestion-federation-rules.md) D-10・D-13、[evaluation.md](../viewpoint/evaluation.md) 4 章 | - | `domain/observation-quality.ts` | - |
| 14 | データ活用度合いの「全データ数」 | [operation-health.md](../viewpoint/operation-health.md) 1 章 | - | `domain/evaluation/measures.ts` | - |
| 15 | MTTR の単位・運用コスト・EconomicProductivity | [robot-health.md](../viewpoint/robot-health.md)、[ADR-0017](../adr/0017-evaluation-rules.md) D-20・D-21 | Q-007 | `domain/evaluation/viewpoints/robot-viewpoints.ts`、`helpers.ts` | - |
| 16 | 診断メッセージ・推奨アクション。「注意」「異常」の診断メッセージは、最も悪い指標を、原因として先頭に示す（D-17） | [evaluation.md](../viewpoint/evaluation.md) 6 章 | Q-010 | `domain/evaluation/messages.ts`、`viewpoints/`、`shared/constants/status.ts` | - |
| 17 | 取り込みの再試行・重複判定 | [ADR-0016](../adr/0016-ingestion-federation-rules.md) D-07・D-08・D-09、[ADR-0023](../adr/0023-http-file-source-per-equipment-file.md) | Q-001 | `application/ingestion/ingestion-service.ts`、`application/ingestion/file-listing.ts`（一覧の取得と再試行）、`application/ingestion/ingestion-log-writer.ts`（取り込みログ・設備ごとの最終の実行の記録）、`application/ingestion/equipment-index.ts`（設備の対応表）、`application/settings.ts` | - |
| 18 | 連携の再送・保留 | [ADR-0016](../adr/0016-ingestion-federation-rules.md) D-06、[ADR-0024](../adr/0024-agri-platform-federation-ngsi-ld.md) 5 章、[ADR-0007](../adr/0007-dynamodb-table-design.md)、[ADR-0019](../adr/0019-notification-rules.md) D-38、[data-dictionary.md](../data/data-dictionary.md) | Q-005 | `application/federation/federation-service.ts`、`application/settings.ts` | - |
| 19 | Web Push の購読・配信 | [ADR-0019](../adr/0019-notification-rules.md) D-36・D-38・D-41、[data-dictionary.md](../data/data-dictionary.md)、[functional-specification.md](./functional-specification.md) 3.15（SC-15） | Q-011 | `application/notification/notification-service.ts`、`application/settings.ts` | - |
| 20 | ステータスコードの状態判定 | [ADR-0017](../adr/0017-evaluation-rules.md) D-23、[ADR-0016](../adr/0016-ingestion-federation-rules.md) D-10 | Q-001 | `domain/evaluation/measures.ts`・`domain/evaluation/engine.ts` | 状態は、カテゴリ（正常・注意・異常）で判定する。走行・姿勢異常・故障の区分は、コードでは判定せず、ステータスコードの名称・説明で表す |
| 21 | 取り込み後・手動入力後の評価 | [ADR-0018](../adr/0018-manual-input-and-data-rules.md) D-27、[ADR-0014](../adr/0014-defer-evaluation-on-manual-entry-write.md)、[ADR-0011](../adr/0011-jobs-eventbridge-lambda.md) | - | `application/ingestion/ingestion-service.ts`、`application/manual-entry/manual-entry-service.ts` | - |
| 22 | 保存期間 | [ADR-0018](../adr/0018-manual-input-and-data-rules.md) D-30、[ADR-0007](../adr/0007-dynamodb-table-design.md) | - | `infrastructure/common/log-retention.ts`・`infrastructure/dynamodb/ingestion-repositories.ts`・`infrastructure/local/repositories/ingestion-repositories.ts` | - |
| 23 | セッションのブラウザでの保持 | [ADR-0008](../adr/0008-cognito-authentication.md)、[coding-standards.md](../../20_development/coding-standards.md) | - | `src/frontend/api/session-storage.ts` | - |
| 24 | 設備の削除・識別子 | [ADR-0018](../adr/0018-manual-input-and-data-rules.md) D-28、[ADR-0023](../adr/0023-http-file-source-per-equipment-file.md)、[functional-specification.md](./functional-specification.md) 3.9（SC-10）、[data-dictionary.md](../data/data-dictionary.md) | - | `application/equipment/equipment-service.ts`・`equipment-deletion-service.ts` | - |
| 25 | ステータスコードの再登録 | [functional-specification.md](./functional-specification.md) 3.11（SC-12） | - | `application/equipment/status-code-service.ts` | - |
| 26 | 手動入力の一意性・連携 | [functional-specification.md](./functional-specification.md) 3.5（SC-06）、[ADR-0024](../adr/0024-agri-platform-federation-ngsi-ld.md) 5 章 | - | `application/manual-entry/manual-entry-service.ts` | - |
| 27 | ユーザー管理の制約 | [ADR-0013](../adr/0013-environments-and-access-control.md)、[functional-specification.md](./functional-specification.md) 3.13（SC-14） | - | `application/auth/user-service.ts` | - |
| 28 | 通知のメッセージの対象名 | [functional-specification.md](./functional-specification.md) 3.4（SC-05） | - | `application/ingestion/ingestion-settings.ts`（`sourceDisplayName`）、`frontend/pages/notifications-page.tsx` | - |
| 29 | 取り込みの即時取得 | [ADR-0016](../adr/0016-ingestion-federation-rules.md)（即時取得）、[functional-specification.md](./functional-specification.md) 3.10（SC-11）・4 章 | - | `presentation/ingestion-handlers.ts`、`application/ingestion/ingestion-service.ts`、`shared/schemas/ingestion.ts`（`IngestionRunRequestSchema`）、`frontend/pages/ingestion-page.tsx`、`frontend/components/equipment-ingestion-table.tsx` | - |
| 30 | 手動入力の画面の既定 | [functional-specification.md](./functional-specification.md) 3.5（SC-06） | - | `frontend/components/manual-entry-form.tsx`、`shared/schemas/manual-entry.ts` | - |
| 31 | 推移（FR-6.5、6.10）の粒度・期間・表示方法、期間の値（診断と同じ算出式を期間全体に当てる） | [evaluation.md](../viewpoint/evaluation.md) 5 章、[functional-specification.md](./functional-specification.md) 3.2（SC-03） | - | `domain/evaluation/series.ts`・`worst-series.ts`（ハウスの推移は、設備ごとに求め、最悪の設備の系列を採る）、`application/query/viewpoint-query.ts`、`frontend/components/trend-section.tsx`・`line-chart.tsx` | - |
| 32 | 開発用 API の有効化 | [security.md](../../20_development/security.md)、[security-design.md](../architecture/security-design.md)、[commands.md](../../00_project/commands.md)、[.env.example](../../../.env.example) | - | `runtime/config.ts`、`runtime/container.ts`、`runtime/dev-controls.ts`、`runtime/lambda.ts` | - |
| 33 | 接続元の識別 | [ADR-0010](../adr/0010-client-ip-from-cloudfront-function.md)、[ADR-0009](../adr/0009-lambda-production-assembly.md)、[security.md](../../20_development/security.md)、[security-design.md](../architecture/security-design.md) | - | `presentation/client-address.ts` | - |
| 34 | データ取得の停止の通知 | [ADR-0016](../adr/0016-ingestion-federation-rules.md) D-12、[ADR-0019](../adr/0019-notification-rules.md) D-38、[.env.example](../../../.env.example) | Q-010、Q-011 | `application/ingestion/ingestion-stop-detector.ts`（`createStopDetector`）、`application/ingestion/ingestion-failure-notifier.ts` | - |
| 35 | ファイル単位の失敗の通知 | [ADR-0019](../adr/0019-notification-rules.md) D-37、[.env.example](../../../.env.example) | - | `application/ingestion/ingestion-service.ts`、`application/ingestion/ingestion-failure-notifier.ts`（通知）、`domain/ingestion/outcome-tally.ts`（失敗の理由の文言）、`application/settings.ts` | - |
| 36 | 計測日時の解釈 | [robot-data-definition.md](../data/robot-data-definition.md)、[environment-sensor-data-definition.md](../data/environment-sensor-data-definition.md)、[ADR-0003](../adr/0003-ingestion-adapter-and-provisional-spec.md) | Q-001 | `infrastructure/format-profiles/declarative-profile.ts`、`*.profile.json` | - |
| 37 | 外部通信のタイムアウト・ジョブの最大実行時間 | [ADR-0023](../adr/0023-http-file-source-per-equipment-file.md)、[ADR-0009](../adr/0009-lambda-production-assembly.md)、[architecture.md](../architecture/architecture.md) 10 章 | Q-002 | `application/with-timeout.ts`、`application/jobs/scheduler.ts` | HTTP のファイルサーバーは、1 回のリクエストの待ち時間を 10 秒とし、一覧は設備ごとの HEAD を順に送るため、設備が多く応答が遅いと、一覧の取得が 30 秒（`ioTimeoutMs`）を超えて、その周期の取り込みが失敗として扱われる（ロボット・センサー 1 台ずつの想定では問題ない。設備が増えるときは、見直す）。**一覧の取得には、全体の期限がある**: 1 回の試行は、通信の上限・全体の上限（通信の上限 × 試行回数。再試行の待ちを含む）・ジョブの期限までの残り（ADR-0011）の最も短い時間で打ち切り、使い切ったら再試行しない。打ち切りでは、`withTimeout` が `AbortSignal` を中止し、ポート（`FileSourcePort`・`FederationPort`・`SecretPort`）の呼び出しの任意の引数 `{ signal }` で伝える。HTTP のアダプタ（`http-client.ts`・`ngsi-ld-http-transport.ts`）は、中止で進行中の要求を破棄（`request.destroy()`）し、`OperationTimeoutError` で失敗する。認証情報の取得（`secrets.get`）にも、時間制限（既定 5 秒）がある（時間切れは、「認証情報を読み出せません」の失敗）。**API の経路（手動の取り込み実行 `POST /ingestion/{sourceId}/run`・連携の接続テスト `POST /federation/test`）は、API の Lambda の上限（29 秒）と画面の待ち時間の上限（20 秒）に収まるよう、別の設定を使う**: 手動の取り込み実行は、通信 10 秒・試行 1 回・待ちなし（`manualRun`）、連携の接続テストは、通信 10 秒（`federation.testTimeoutMs`）。定期の取り込み（ジョブ）は、30 秒・3 回のまま。**画面の API クライアントの待ち時間の上限**は、要求を送ってから応答の本文を読み終えるまでの時間で、既定は 20 秒。手動の取り込み実行（即時取得）は 30 秒、連携の接続テストは 15 秒を、呼び出し側で指定する。時間切れは、通信エラー（接続できない）と区別し、「応答が時間内に届かなかった」ことを示すメッセージにする（コードは `TIMEOUT`）。タイムアウトには、実際のタイマーを使う（`ClockPort` の sleep は、テストで待たずに進むため） **AWS SDK のクライアント（Cognito・SSM・S3・Secrets Manager）にも、接続・リクエストのタイムアウトと試行回数を明示する**（SDK の既定は、リクエストタイムアウトなしで、詰まると Lambda のタイムアウトまで待つ。`infrastructure/aws-client-config.ts`。DynamoDB は `dynamodb/client.ts` で同じ形）。1 回の呼び出しの最悪の待ち時間は、試行回数 ×（接続 + リクエスト）で、各 Lambda のタイムアウト未満になることをテストで検査する: API の Lambda（29 秒）の SSM・S3・Secrets Manager は、接続 2 秒・リクエスト 5 秒・3 回（最悪 21 秒）、Cognito は、1 リクエストで 2 回呼ぶ経路があるため 2 回（1 回あたり最悪 14 秒、2 回で 28 秒）、ファイルサーバーの Lambda（10 秒）の S3・SSM は、接続 1 秒・リクエスト 3 秒・2 回（最悪 8 秒）。リクエストタイムアウトは、`throwOnRequestTimeout` を有効にしないと、警告を出すだけで待ち続ける（SDK の仕様）ため、有効にしている。**値は仮定で、実測していない**。 |
| 38 | ユーザー管理の保護 | [security.md](../../20_development/security.md)、[security-design.md](../architecture/security-design.md)、[ADR-0013](../adr/0013-environments-and-access-control.md)、[ADR-0020](../adr/0020-authentication-rules.md)、[functional-specification.md](./functional-specification.md) 3.13（SC-14） | - | `application/auth/user-service.ts` | - |
| 39 | 判断基準の閾値の範囲 | [ADR-0017](../adr/0017-evaluation-rules.md) D-16、[functional-specification.md](./functional-specification.md) 3.12（SC-13） | Q-001、Q-007 | `shared/schemas/criteria.ts` | - |
| 40 | データの新しさの判定 | [ADR-0016](../adr/0016-ingestion-federation-rules.md) D-12 | - | `application/query/dashboard-query.ts`、`application/ingestion/auto-target.ts` | - |
| 41 | 収穫の情報（本日・今月の収穫量と、今月の見込み）の集計 | [ADR-0028](../adr/0028-dashboard-improvement.md) D-3・D-4、[ADR-0007](../adr/0007-dynamodb-table-design.md)、[data-model.md](../data/data-model.md) 2.1・2.2、[functional-specification.md](./functional-specification.md) 3.1（SC-02）、[glossary.md](../../00_project/glossary.md) | Q-019 | `domain/harvest/daily-harvest.ts`（`computeDailyHarvest`・`mergeDailyHarvestDays`）、`domain/evaluation/measures.ts`（`cumulativeIncrement`。評価の累積と共有）、`application/evaluation/evaluation-service.ts`（`saveDailyHarvest`）、`shared/schemas/harvest.ts`、`shared/time.ts`（`jstDateKey`・`addJstDays`・`daysInJstMonth`・`jstMonthKey`）。読み取りは、`domain/harvest/harvest-summary.ts`（`summarizeHarvest`）、`application/query/dashboard-query.ts`（応答の `harvest`）、定数は `shared/constants/harvest.ts`（見込みの窓 7 日・下限 3 日）、応答の形は `shared/schemas/harvest.ts`（`HarvestInfoSchema`）。画面は、`frontend/pages/dashboard-page.tsx` の「収穫の情報」の帯（段階 B） | 7 日・3 日は、仮の値で、実証実験のデータで、見直す。動かない日に更新を送るかは、確認する（Q-019） |
| 42 | 取り込み失敗・停止の通知の記録の順 | [ADR-0019](../adr/0019-notification-rules.md) D-38 | - | `application/notification/notification-service.ts`（`notifyIngestionFailure`・`clearRecoveredIngestionFailures`） | 通知を作ってから、通知済みの失敗の項目を記録する。通知の作成に失敗したら、項目を記録せず、次の実行で、同じ失敗として再試行する。回復した項目（調べた範囲で失敗していない項目）は、記録から消す。取りこぼしより重複を許容する（状態の変化の通知と同じ方針） |
| 43 | 最初の評価の状態の変化 | [ADR-0024](../adr/0024-agri-platform-federation-ngsi-ld.md) 5 章 | - | `application/evaluation/evaluation-service.ts`（`recordStatusChanges`） | 前回の記録がない最初の評価は、結果が「不明」でも、状態の変化の履歴に追記し、連携キューに積む（「不明」への変化も、連携する） |
| 44 | 操作性の集計（操作ステップ数・操作時間は、1 回の作業あたりの平均。操作エラー率は、合計どうしの比） | [robot-health.md](../viewpoint/robot-health.md) 3 章、[ADR-0017](../adr/0017-evaluation-rules.md) D-22 | - | `shared/constants/items.ts`（`AVERAGE`・`OPERATION_STEP_SUM_KEY`）、`domain/evaluation/measures.ts`、`domain/evaluation/viewpoints/robot-viewpoints.ts` | 平均は、期間内に、その項目が入力された件数で求める（短期・長期とも）。単位は、回/作業・分/作業（小数第 1 位） |

### 4.2 FormatProfile の確定仕様（ロボット。Q-001 は提供元の定義。環境センサー。Q-004 は機種・取得方式。[ADR-0003](../adr/0003-ingestion-adapter-and-provisional-spec.md)）

取り込みの形式は、宣言的な設定ファイル（`src/backend/infrastructure/format-profiles/*.profile.json`）で定める。項目・ファイルの構造・累積の値・値の範囲・日時の解釈・確認したい点は、[robot-data-definition.md](../data/robot-data-definition.md)・[environment-sensor-data-definition.md](../data/environment-sensor-data-definition.md)、版の扱いは [ADR-0003](../adr/0003-ingestion-adapter-and-provisional-spec.md)、システム内の項目と版の差分は [data-dictionary.md](../data/data-dictionary.md) 10.2 を参照する。取り込んだ観測値には、解釈に使った版（`robot-json@1.0.0(CONFIRMED)` の形式）を残す。

| 取り込み元 ID | 形式 ID | 設定ファイル |
|---------------|---------|--------------|
| `robot` | `robot-json` | `robot-json.profile.json` |
| `environment-sensor` | `environment-sensor-json` | `environment-sensor-json.profile.json` |

### 4.3 Repository とローカルのコレクション

DynamoDB の物理設計は、[data-model.md](../data/data-model.md) 2 章と [ADR-0007](../adr/0007-dynamodb-table-design.md) の「実装」を参照する。Repository のポートを境界にし、ローカル実装と DynamoDB 実装を差し替える。ドメイン・アプリケーションのコードは変えない。ローカルのコレクション名は、次のとおり（`src/backend/infrastructure/local/`）。

| Repository | ローカルのコレクション |
|------------|------------------------|
| `EquipmentRepository` | `equipment` |
| `EquipmentDeletionRepository` | `equipmentDeletions` |
| `StatusCodeRepository`・`UnregisteredStatusCodeRepository` | `statusCodes`・`unregisteredStatusCodes` |
| `CriteriaRepository` | `criteria` |
| `SettingsRepository` | `settings` |
| `ObservationRepository` | `observations`（設備ごとの索引つき） |
| `ManualEntryRepository` | `manualEntries` |
| `EvaluationRepository` | `evaluations`・`lastStatusChanges`・`statusChangeHistory`・`dailyHarvests` |
| `IngestionRepository` | `ingestedFiles`・`ingestionLogs`・`ingestionEquipmentStates`・`ingestionSourceStates` |
| `FederationRepository` | `federationItems`・`federationLogs`・`federationSentPurged` |
| `NotificationRepository` | `notifications`・`notificationReads`・`notificationMemos`・`ingestionFailureKeys` |
| `AuditLogRepository` | `auditLogs` |
| `UserRepository`・`FacilityAccessRepository`・`PushSubscriptionRepository` | `users`・`facilityAccess`・`pushSubscriptions` |

## 5. ユースケースと画面・API・ジョブの対応

画面（SC）・API・ジョブ（JB）は [functional-specification.md](./functional-specification.md)。E2E テストは `tests/e2e/UC-NN-<英語の概略名>.ts`（ユースケースごと）と `tests/e2e/scenario-<英語の概略名>.ts`（複数のユースケース・複数の利用者をまたぐシナリオ）で、仕様は [test-spec/](../../30_quality/test-spec/README.md) にある。

| UC | ユースケース | 画面 | API | ジョブ | E2E テスト |
|----|--------------|------|-----|--------|-----------|
| UC-01 | 観点別の状態をダッシュボードで確認する | SC-02 | `GET /dashboard`、`GET /equipment` | JB-02（事前計算） | `UC-01-view-dashboard.ts` |
| UC-02 | 診断結果と根拠のメトリクスを確認する | SC-03 | `GET /viewpoints/{id}`、`GET /observations` | JB-02 | `UC-02-view-viewpoint-detail.ts` |
| UC-03 | 状態の推移を確認する | SC-03 | `GET /viewpoints/{id}/series` | JB-02 | `UC-03-view-trend.ts` |
| UC-04 | 推奨アクションを確認する | SC-02、SC-03 | `GET /dashboard`、`GET /viewpoints/{id}` | JB-02 | `UC-04-view-recommended-action.ts` |
| UC-05 | 異常の通知を受けて状況を確認する | SC-05、ヘッダー | `GET /notifications`、`/notifications/unread-count`、`POST /notifications/{id}/read` | JB-04 | `UC-05-check-alert.ts` |
| UC-06 | 復旧対応の結果を記録する | SC-06 | `POST /manual-entries` | JB-02 | `UC-06-record-recovery.ts` |
| UC-07 | 取得できないデータを手動で入力・補完する | SC-06 | `POST /manual-entries` | JB-02 | `UC-07-input-missing-data.ts` |
| UC-08 | ロボットデータを自動で取り込む | **UI なし** → SC-11（即時取得）、確認は SC-09・SC-02 | `POST /ingestion/robot/run`、`GET /ingestion/logs`、`GET /observations` | **JB-01** | `UC-08-import-robot-data.ts` |
| UC-09 | 環境センサーデータを自動で取り込む | **UI なし** → SC-11、SC-09、SC-02 | `POST /ingestion/environment-sensor/run` ほか | **JB-01** | `UC-09-import-sensor-data.ts` |
| UC-10 | 異常・注意を検知して通知する | **UI なし** → 手動入力（SC-06）の保存後、SC-05・ヘッダー | `POST /manual-entries`、`GET /notifications` | **JB-02・JB-04** | `UC-10-detect-and-notify.ts` |
| UC-11 | 農業情報基盤へデータを連携する | **UI なし** → 連携の状況（SC-11） | `GET /federation/logs`、`/federation/settings`・`POST /federation/test`、開発用 API（モックの停止・再開、ジョブの起動） | **JB-03** | `UC-11-federate-data.ts` |
| UC-12 | 構成を管理する | SC-10 | `/equipment` 一式、`/ingestion/equipment/{equipmentId}/…`（設備ごとの接続） | JB-05（設備のデータの削除） | `UC-12-manage-equipment.ts` |
| UC-13 | ログイン・ログアウトする | SC-01 | `/auth/*` | - | `UC-13-login-logout.ts` |
| UC-14 | ユーザーを管理する | SC-14（閲覧の割り当ては SC-10） | `/users` 一式、`/facility-access` 一式（閲覧の割り当て） | - | `UC-14-manage-users.ts` |
| UC-15 | 取り込みを設定し、接続テスト・即時取得を行う | SC-11（設備ごとの接続の設定は SC-10） | `/ingestion/settings`、`/ingestion/{id}/run`、`/ingestion/equipment/{equipmentId}/connection`・`credentials`・`test`・`source-file`、`/federation/settings`・`POST /federation/test` | JB-01 | `UC-15-configure-ingestion.ts`、`UC-15-configure-file-server-connection.ts`、`UC-15-place-source-file.ts` |
| UC-16 | 取り込み・連携の状況を確認する | SC-11 | `GET /ingestion/logs`、`GET /federation/logs`、`GET /ingestion/facility-logs`、`GET /federation/facility-logs` | JB-01・JB-03 | `UC-16-check-ingestion-status.ts` |
| UC-17 | ステータスコードを管理する | SC-12 | `/status-codes` 一式 | - | `UC-17-manage-status-codes.ts` |
| UC-18 | 入力済みデータを管理する | SC-07、SC-08 | `/manual-entries`、`GET /audit-logs` | JB-02 | `UC-18-manage-entries.ts` |
| UC-19 | 判断基準を編集する | SC-13（SC-03 から） | `/viewpoints/{id}/criteria` 一式 | JB-02 | `UC-19-edit-criteria.ts` |
| UC-20 | 取り込み済みデータを一覧で確認する | SC-09 | `GET /observations`、`GET /observations/measurements` | - | `UC-20-view-observations.ts` |
| UC-21 | 満足度をレーダーチャートで確認する | SC-04 | `GET /viewpoints/satisfaction` | JB-02 | `UC-21-view-satisfaction.ts` |
| UC-22 | 通知を一覧で確認し、既読にする | SC-05 | `/notifications` 一式 | - | `UC-22-manage-notifications.ts` |
| UC-23 | Web Push 通知を設定する | SC-15 | `/push-subscription` | JB-04 | `UC-23-configure-web-push.ts` |
| UC-24 | データ取り込みの失敗を通知する | **UI なし** → SC-05（通知）・SC-11（ログ） | `GET /notifications`、`GET /ingestion/logs`、開発用 API | **JB-01 → JB-04** | `UC-24-notify-ingestion-failure.ts` |
| UC-25 | 人の介入を記録する | SC-17（SC-05・SC-16 から）、SC-16（修正・削除） | `POST /interventions`、`PUT`・`DELETE /interventions/{id}` | -（評価・通知は更新しない。連携の対象になる〔JB-03〕） | - |
| UC-26 | 人の介入を一覧・集計で確認する | SC-16 | `GET /interventions`、`GET /interventions/summary`、`GET /audit-logs`（履歴） | - | - |

処理の流れ（9 章）との対応は、次のとおり。

- **図がある**: UC-01＝9.13。UC-05・UC-22＝9.10。UC-06・UC-07＝9.2（評価は 9.3）。UC-08・UC-09＝9.8。UC-10＝9.3・9.10。UC-11＝9.9。UC-12＝9.5・9.5.1。UC-13＝9.1。UC-14＝9.12.1・9.12.2（本人のユーザー名・パスワードの変更は 9.1）。UC-15＝9.12.3（即時取得は 9.8、連携の設定は 9.9）。UC-17＝9.6・9.6.1。UC-18＝9.4。UC-19＝9.7。UC-23＝9.11。UC-24＝9.8・9.10。ジョブ（JB-01〜JB-05）の起動は 9.14
- **図がない（データを変更せず、読むだけ）**: UC-02・UC-03・UC-04・UC-16・UC-20・UC-21・UC-26。入力・出力・閲覧の範囲は、機能仕様書の 4 章。保存済みの評価結果の読み方は 9.13、評価の更新は 9.3
- **図がない（データを変更するが、評価・通知を更新しない）**: UC-25。入力・検証・権限は、機能仕様書の SC-17 と 4・6 章
- **図ではなく、節の注で補う API**: 即時取得（`POST /ingestion/{sourceId}/run`）は 9.8、設備ごとの接続テスト・取り込み用のファイルの検査と配置は 9.12.3、連携の設定・接続の確認は 9.9、本人のユーザー名の変更（`PUT /auth/profile`）は 9.1

## 9. 処理の流れ（シーケンス図）

各図は、コードの呼び出しの順に沿う。participant の名前は、クラス・関数・ファイルの名前に合わせている。共通の前提は次のとおり。

- すべての `/api/v1` のリクエストは、リクエストの文脈（リクエスト ID・構造化ログ）→ オリジンの検証（設定したときだけ。関数の URL への直接の呼び出しを拒否する。[ADR-0010](../adr/0010-client-ip-from-cloudfront-function.md)）→ 本文の大きさの上限（1 MiB）→ ルートごとの認証・権限の確認（`route-table.ts` の `access`。パスワードの変更が済んでいない利用者は、パスワードの変更とログアウトのほかを拒否する〔`PASSWORD_CHANGE_REQUIRED`〕）→ ハンドラの順に通る。エラーは、共通の形式 `{ error: { code, message, fields? } }` に変換する
- ハンドラは薄く、「入力の検証（Zod）→ サービスの呼び出し → 応答」だけを行う。ドメインの規則は、アプリケーション層とドメイン層にある
- 保存は、すべて Repository のポート経由
- 評価: 手動入力・取り込みの保存後は、データが変わった設備だけを評価する（`evaluateAffected`）。設備・ステータスコード・判断基準の変更後は、全設備を評価する（`evaluateAll`）。AWS（`EVALUATION_ON_WRITE=deferred`）では、設備・ステータスコード・判断基準の変更後は評価を呼ばず（定期の評価 JB-02 に任せる）、手動入力は「現在」だけを評価する（`evaluateCurrent`）。いずれも、評価の失敗は、保存の結果に影響させない（ログに残す）。応答に、評価の状態（`evaluation`）を付ける（[ADR-0014](../adr/0014-defer-evaluation-on-manual-entry-write.md)。評価の中身は 9.3）

### 9.1 ログイン・セッションの更新・ログアウト（UC-13）

**ログイン**（`POST /auth/login`。`PUBLIC`）

```mermaid
sequenceDiagram
  autonumber
  actor U as 利用者
  participant LP as LoginPage
  participant AC as AuthProvider
  participant API as ApiClient
  participant APP as create-app guarded
  participant H as handlers
  participant AS as AuthService
  participant AP as AuthPort
  participant TH as LoginThrottlePort
  participant UR as UserRepository
  participant CG as Amazon Cognito

  U->>LP: ユーザーIDとパスワードを入力して送信
  LP->>LP: LoginRequestSchema.safeParse
  LP->>AC: login(userId, password)
  AC->>API: login POST /auth/login<br>anonymous
  API->>APP: POST /api/v1/auth/login
  Note over APP: access が PUBLIC のため認証しない
  APP->>H: handler
  H->>H: parseJsonBody(LoginRequestSchema)<br>clientAddressOf で接続元を決める<br>取得できなければユーザーID単位の値にする
  H->>AS: login(userId, password, clientKey)
  AS->>AP: login(credentials, clientKey)
  alt ローカル実装 createLocalAuth
    AP->>AP: 接続元の失敗がメモリの記録で<br>設定の上限に達していれば RATE_LIMITED 429
    AP->>UR: get(userId)
    UR-->>AP: UserRecord または undefined
    AP->>AP: verifyPassword<br>存在しない場合も dummyHash で同じ時間をかける
  else Cognito 実装 createCognitoIdentity
    AP->>TH: isLocked(clientKey)<br>上限に達していれば RATE_LIMITED 429
    AP->>CG: AdminInitiateAuth<br>ADMIN_USER_PASSWORD_AUTH
    CG-->>AP: トークン または 拒否<br>Cognito の呼び出しの上限は RATE_LIMITED 429
    AP->>UR: get(userId)<br>記録 ロール がなければ失敗として扱う
  end
  alt 失敗 上限超過・不一致・記録なし
    AP->>AP: 不一致のときは接続元の失敗を記録<br>ローカルはメモリ・Cognito は recordFailure
    AP-->>AS: AppError UNAUTHENTICATED 401<br>理由を特定させない同じ文言<br>または RATE_LIMITED 429
    AS->>AS: 警告ログ auth.login.failed<br>または auth.login.locked
    AS-->>H: AppError
    H-->>API: handleError が共通のエラー形式にして 401 または 429
    API-->>LP: ApiError
    LP-->>U: エラーを表示<br>UNAUTHENTICATED は同じ文言
  else 成功
    AP->>AP: 接続元の失敗の記録を削除
    AP->>UR: recordLogin(lastLoginAt だけを部分更新。ユーザーがなければ作らない)
    AP->>AP: セッションを作る<br>ローカルは乱数トークン 2 つを作り SHA-256 のみメモリに保持<br>Cognito は Cognito のトークンを使う
    AP-->>AS: AuthSession
    AS->>AS: toLoginResponse で permissionsOf(role) と<br>mustChangePassword を付ける<br>情報ログ auth.login.succeeded
    AS-->>H: LoginResponse
    H-->>API: 200 JSON
    API->>API: LoginResponseSchema で検証
    API-->>AC: LoginResponse
    AC->>AC: session.set で sessionStorage に保存し setUser
    alt mustChangePassword が true
      Note over AC,LP: AppRoutes が ChangePasswordPage forced だけを表示
    else それ以外
      LP->>LP: ログイン済みになると useEffect が<br>navigate(safeNextPath(next)) を 1 回だけ実行
    end
  end
```

**セッションの更新とログアウト**

```mermaid
sequenceDiagram
  autonumber
  participant PG as 画面の読み込み
  participant AC as AuthProvider
  participant API as ApiClient
  participant APP as create-app guarded
  participant H as handlers
  participant AS as AuthService
  participant AP as AuthPort
  participant SS as sessionStorage

  PG->>API: request GET など 認証つきの呼び出し
  API->>APP: Authorization Bearer<br>アクセストークン
  APP->>AS: authenticate(accessToken)
  AS->>AP: verifyAccessToken
  Note over AP: ローカルはメモリのセッションを引き 期限切れなら<br>アクセストークンだけ無効にして null<br>Cognito は GetUser で検証し 無効なら null<br>どちらも利用者の記録を読み ロールの変更・削除を反映
  AP-->>AS: null
  AS-->>APP: null
  APP-->>API: 401 UNAUTHENTICATED
  alt ほかの要求がすでに更新済み 現在のトークンが送ったものと違う
    API->>APP: 更新せず 現在のトークンで元のリクエストを再送
  else 更新が必要
    API->>API: refreshSessionOnce<br>同時に 1 つだけ実行
    API->>APP: POST /auth/refresh<br>にリフレッシュトークンを送る anonymous PUBLIC
    APP->>H: handler
    H->>AS: refresh(refreshToken)
    AS->>AP: refresh(refreshToken)
    alt 有効
      AP->>AP: ローカルは古いセッションを削除して createSession<br>Cognito は REFRESH_TOKEN_AUTH で更新し<br>リフレッシュトークンは回転しない
      AP-->>AS: AuthSession
      AS-->>H: LoginResponse
      H-->>API: 200 JSON
      API->>SS: session.set
      API->>AC: onSessionRefreshed<br>最新のロール・権限を表示へ反映
      API->>APP: 元のリクエストを 1 度だけ再送
    else 無効または期限切れ
      AP-->>AS: AppError UNAUTHENTICATED 401
      AS->>AS: 警告ログ auth.refresh.failed
      AS-->>H: AppError
      H-->>API: 401
      API->>SS: session.clear
      API->>AC: onSessionExpired<br>sessionExpired を true にして setUser null
      Note over AC: AppRoutes がログイン画面へ戻す<br>reason=expired
    end
  end
  PG->>AC: ログアウト操作 logout
  AC->>API: logout POST /auth/logout
  API->>APP: POST /api/v1/auth/logout LOGIN
  APP->>H: handler
  H->>AS: logout(accessToken)<br>bearerTokenOf で取り出す
  AS->>AP: verifyAccessToken と logout(accessToken)
  Note over AP: ローカルはその端末のセッションだけ削除<br>Cognito は GlobalSignOut で<br>そのユーザーのすべての端末のセッションが終わる
  AS->>AS: 情報ログ auth.logout
  H-->>API: 204
  AC->>SS: session.clear と setUser null<br>通信に失敗しても実行する
```

**パスワードの変更**（`POST /auth/password`。`LOGIN`）

```mermaid
sequenceDiagram
  autonumber
  participant CPP as ChangePasswordPage
  participant AC as AuthProvider
  participant API as ApiClient
  participant APP as create-app guarded
  participant H as handlers
  participant US as UserService
  participant AP as AuthPort
  participant CR as CredentialPort
  participant UR as UserRepository
  participant AU as AuditService

  CPP->>CPP: findPasswordPolicyViolation と<br>現在のパスワードと違うことを検証
  CPP->>AC: changePassword(currentPassword, newPassword)
  AC->>API: changePassword POST /auth/password
  API->>APP: POST /api/v1/auth/password
  APP->>APP: authenticateRequest<br>mustChangePassword が true でも通す
  APP->>H: handler
  H->>H: parseJsonBody(ChangePasswordRequestSchema)<br>clientAddressOf で接続元を決める
  H->>US: changeOwnPassword(userId, body, clientKey)
  US->>US: 新しいパスワードが現在と同じなら<br>VALIDATION_ERROR 400
  US->>AP: login(userId, currentPassword, clientKey)<br>現在のパスワードの確認。ログインと同じ手順
  alt 現在のパスワードの誤り
    AP-->>US: AppError UNAUTHENTICATED
    US-->>API: VALIDATION_ERROR 400 と fields currentPassword
    API-->>CPP: ApiError
  else 一致
    US->>CR: reset(userId, newPassword)<br>ローカルはハッシュ Cognito は AdminSetUserPassword
    US->>UR: save(mustChangePassword を false)
    US->>AP: revokeSessionsOf(userId)<br>この端末を含むすべてのセッションを失効
    US->>AP: login(userId, newPassword, clientKey)<br>新しいセッションを発行<br>有効になるまで 700 ms 間隔で最大 3 回再試行
    US->>AU: record UPDATE user<br>パスワードは残さず passwordChanged だけ示す
    US-->>H: AuthSession
    H-->>API: 200 toLoginResponse
    API-->>AC: LoginResponse
    AC->>AC: session.set と setUser
  end
```

- ログインの失敗は、理由（ユーザーIDの有無・パスワードの誤り・記録なし）を利用者に特定させない（同じ文言。存在しないユーザーも、同じ時間をかけて検証する〔ローカル〕）
- 接続元ごとの失敗は、設定した回数・時間に達すると、正しいパスワードでも拒否する（`RATE_LIMITED`）。接続元を取得できないときは、ユーザーID単位で数える。アカウント単位のロックは、アプリでは持たず、Cognito に任せる（ADR-0020 D-44）。接続元の識別は ADR-0010
- セッションは、アクセストークン 30 分・リフレッシュトークン 7 日。ローカルはメモリだけに持つ（再起動で消える）。Cognito はリクエストごとに `GetUser` で検証するため、パスワードの再設定・ログアウト・ユーザーの削除で、アクセストークンもすぐ無効になる（ADR-0008）。画面は `sessionStorage` に保存する
- 更新は、アクセストークンの期限切れ（401）を受けて、画面が行う。同時に 1 つだけ実行し、ほかの要求がすでに更新していれば、更新を重ねずに再送だけする（重ねると、直前に発行したトークンが無効になり、再送中の要求が 401 になるため）
- ローカルは、更新のたびにトークンを替える。Cognito は、リフレッシュトークンを回転しない。ログアウトは、ローカルはその端末だけ、Cognito はそのユーザーのすべての端末のセッションを終了する（ADR-0008）
- 管理者が決めたパスワードは一時のもの（`mustChangePassword`）。変更が済むまで、パスワードの変更とログアウト以外のルートは `PASSWORD_CHANGE_REQUIRED` で拒否し、画面は変更の画面だけを出す（ADR-0020 D-45）
- パスワードの変更は、現在のパスワードの確認を求める（誤りは、接続元ごとの失敗に数える）。ほかの端末を含め全セッションを失効し、この端末は新しいセッションに替わる。パスワードは変更履歴に残さない
- パスワードの再設定（管理者による再設定・本人による変更）は、再設定 → セッションの失効の順に行う。失効だけが失敗したときは、再設定は戻さず、503（`SERVICE_UNAVAILABLE`。「パスワードは変更済みですが、ほかの端末のログインを終了できませんでした。同じ操作を、もう一度行ってください。」）を返し、変更履歴には、`passwordChanged` と `sessionRevocationFailed` を残す（本人による変更では、新しいセッションは作らない）
- Cognito は、全セッションの失効と同じ秒に発行したトークンも、失効として扱うことがある。そのため、新しいセッションが有効（アクセストークンを検証できる）になるまで、700 ms の間隔で、最大 3 回、ログインし直す。有効にならなければ、パスワードは変更済みのまま、401（「パスワードを変更しました。新しいパスワードで、ログインし直してください。」）を返す
- 本人のユーザー名の変更（`PUT /auth/profile`。`LOGIN`。権限は不要）は、入力が `{ userName }` だけで、ロール・ユーザーID・パスワードは変えられない。ユーザーの記録を更新し、変更履歴に、変更前後の内容を、操作者を本人として残す（`UserService.updateOwnProfile`）。パスワードの変更が済んでいない利用者は使えない（`PASSWORD_CHANGE_REQUIRED`。許すルートは、パスワードの変更とログアウトだけ）
- ログイン後の戻り先（`next`）は、同じサイト内のパスだけを許す

### 9.2 手動入力の登録（UC-06・UC-07）

`POST /manual-entries`。`manual-entry:write` の権限が要る。

```mermaid
sequenceDiagram
  autonumber
  participant FORM as ManualEntryForm
  participant API as ApiClient
  participant APP as create-app guarded
  participant MH as manual-entry-handlers
  participant MS as ManualEntryService.create
  participant REP as Repositories
  participant FS as FederationService
  participant AU as AuditService
  participant EV as EvaluationService

  FORM->>FORM: validateManualEntry と<br>ManualEntryInputSchema で検証<br>jstDateTimeToIso で UTC に変換
  FORM->>API: createManualEntry(api, input, options)<br>古い計測日時の確認の後は<br>confirmOldObservedAt true を付ける
  API->>APP: POST /api/v1/manual-entries
  APP->>APP: authenticateRequest と<br>requirePermission<br>manual-entry:write
  APP->>MH: handler
  MH->>MH: parseJsonBody(ManualEntryRequestSchema)<br>confirmOldObservedAt を入力から分ける<br>scopeOfRequest で閲覧範囲を決める
  MH->>MS: create(input, userId, scope, options)
  MS->>REP: statusCodes.get<br>ステータスコードの項目があるときだけ
  MS->>MS: assertValid 不備は VALIDATION_ERROR<br>400 と fields<br>未登録・削除済みのステータスコードも不備
  MS->>MS: assertInScope<br>範囲外の設備は NOT_FOUND 404
  MS->>REP: equipment.get 無い・削除済み・削除中は<br>NOT_FOUND 404<br>種別に入力できないカテゴリは VALIDATION_ERROR 400
  MS->>REP: observations.findByKey 項目ごと<br>計測日時の 2 つの表記で<br>同じ設備・項目・計測日時の MANUAL が<br>他の入力にあれば CONFLICT 409
  MS->>MS: assertOldObservedAtConfirmed<br>計測日時が 90 日より前で<br>確認済みの指定がなければ<br>OLD_OBSERVED_AT_UNCONFIRMED 428
  MS->>FS: prepare OBSERVATION 対象<br>manual-entry と entryId<br>書かずに、積む項目を作る
  MS->>REP: manualEntries.commitWrite<br>入力 と 観測値 項目ごと source MANUAL quality VALID<br>と 連携キューの項目 status PENDING を<br>1 回の不可分な書き込みで保存<br>一意キーが重なれば CONFLICT 409
  MS->>AU: record CREATE manual-entry after<br>に entry
  AU->>REP: auditLogs.add
  alt EVALUATION_ON_WRITE が sync
    MS->>EV: evaluateAffected MANUAL_ENTRY<br>設備と それを含むハウスを評価 9.3
  else deferred AWS
    MS->>EV: evaluateCurrent MANUAL_ENTRY<br>「現在」だけを直近 7 日分で評価 ADR-0014
  end
  Note over MS,EV: 評価の失敗は ログに残し 保存の結果に影響させない
  MS->>REP: relatedStatuses<br>evaluations.getLatest<br>で関連観点の最新のステータス 観点ごとに並列
  MS->>REP: judgeEntryUsage<br>合計の項目だけ 設備と項目の自動の観測値を<br>新しい順に 1 件 関連観点の読み出しと並列
  MS-->>MH: entry と viewpointStatuses と evaluation と usage
  MH-->>API: 201 JSON
  API-->>FORM: ManualEntrySaveResponse
  FORM->>FORM: notifyUnreadChanged<br>でヘッダーの未読件数を読み直し<br>直前の設備を<br>localStorage に記憶し 入力をクリア
```

- 同じ設備・項目・計測日時の手動入力は 1 つだけ（取得元が同じ観測値の一意キー）。重なると、入力済みデータの修正を促す（409）
- 計測日時が現在から 90 日（`OLD_OBSERVED_AT_DAYS`。評価の期間の最大）より前のときは、リクエスト本文の `confirmOldObservedAt: true` がなければ、保存せず、`OLD_OBSERVED_AT_UNCONFIRMED`（428）を返す。確認は、検証・閲覧範囲・設備・重複の確認の後、保存の直前に行う。確認済みの指定は、保存する入力・変更履歴・連携のデータに含めない。一括入力（すべて）は、カテゴリごとにこの API を呼ぶため、同じ規則（最初のカテゴリで 428 を受けたら、残りを送らずに確認する）
- 閲覧範囲外の設備は、存在しないものとして扱う（設備の有無を漏らさない。ADR-0013）。削除中の設備も、存在しないものとして扱う（ADR-0018）
- 評価は、保存の後に、影響する設備とそれを含むハウスだけを更新する。`sync` は応答の前に全期間を評価し、評価の状態は `DONE`。`deferred`（AWS）は、応答の前に「現在」だけを評価し（`CURRENT`。失敗は `DEFERRED`）、「期間の評価」と状態の変化の処理（通知・連携）は、定期の評価（JB-02）が行う。全期間の評価は、データが増えると応答が遅くなるため（ADR-0014）
- 「現在」の評価では、ロボットの直近の日ごとの収穫数も更新する（ADR-0028）
- 応答の関連観点のステータスは、入力した項目に関係する観点だけを、ハウス単位で返す。「現在」「期間の評価」のどちらもまだなければ、含めない
- 応答の `usage` は、項目ごとの「評価に使われるか」。合計の項目で、評価の期間に同じ設備・項目の自動取り込みの値があれば、手動入力は使われない

### 9.3 評価（JB-02 と、各保存の後）

評価の呼び出しは、全設備を評価する `evaluateAll`、変わった設備とそれを含むハウスだけを評価する `evaluateAffected`、手動入力の保存の直後に「現在」だけを評価する `evaluateCurrent` を使い分ける。

**全期間の評価（`evaluateAll`・`evaluateAffected`）**

```mermaid
sequenceDiagram
  autonumber
  participant C as 呼び出し元
  participant EV as EvaluationService
  participant REP as Repositories
  participant CS as CriteriaService
  participant IS as IngestionSettings
  participant DOM as domain evaluation
  participant NR as domain notification-rules
  participant FS as FederationService
  participant NS as NotificationService

  alt 全設備 JB-02 と 設備・ステータスコード・判断基準の変更後
    C->>EV: evaluateAll(trigger)
  else 変わった設備だけ 取り込み・手動入力の保存後
    C->>EV: evaluateAffected(trigger, 設備の一覧)
  end
  Note over EV: 評価は同時に 1 つだけ<br>実行中に重なった要求は 1 回にまとめる<br>評価する設備は合算し 全設備の要求があれば全設備
  EV->>REP: equipment.list 削除済みを除く<br>statusCodes.list(includeDeleted)
  EV->>CS: getAllEffective<br>変更後の基準が無ければ既定値
  EV->>IS: listSources<br>自動取り込みの対象の判定に使う
  EV->>EV: 評価する設備を決める<br>evaluateAffected は 指定の設備と それを含むハウス<br>ロボット・センサーが先 ハウスが後
  loop 設備ごと 1 つの失敗で残りを止めない
    opt ハウス
      EV->>REP: evaluations.listLatest<br>今回評価していない配下の設備
      EV->>DOM: aggregateWorstResults<br>ロボットの観点と環境適応性は<br>配下の設備の最も悪い結果 不明を除く
    end
    EV->>EV: resolveEvaluationScope<br>運用面の観点のため ハウスは配下の観測値も含める
    EV->>REP: observations.findForEvaluation(ids,<br>now マイナス 90 日, now) と<br>observations.findLatestBefore(ids,<br>累積の項目, now マイナス 90 日)
    EV->>DOM: evaluateScope 集約していない観点 ×<br>「現在」と各期間の窓ごとに<br>aggregateMeasures と evaluateHorizon
    DOM-->>EV: EvaluationDraft の配列<br>「現在」は basisStale を含む
    EV->>REP: evaluations.saveLatest 各結果を並列に<br>評価の日時が新しいときだけ上書き
    opt ロボット
      EV->>REP: evaluations.saveDailyHarvest<br>日ごとの収穫数を 窓の全体で作り直す<br>失敗は評価の失敗にしない
    end
    EV->>REP: evaluations.getLastStatusChange<br>観点ごとの直前の変化を並列に読む<br>重点 2 観点の設備は 評価の種類ごとの直前の変化も
    loop 観点ごと 最終ステータスの基準の期間の結果
      opt 重点 2 観点 かつ 通知の単位の設備 ADR-0033
        loop 現在 と 期間の評価
          opt 直前の変化から変わった
            opt 注意・異常へ変わった
              EV->>REP: evaluations.listStatusChanges<br>評価の種類の履歴<br>まだなければ 最終ステータスの履歴
              EV->>NR: isNotifiableStatusChange
              opt 通知する
                EV->>NS: notifyStatusChange 9.10<br>その評価の種類と診断
              end
            end
            EV->>REP: evaluations.appendStatusChange 評価の種類つき<br>完了の印として最後に記録
          end
        end
      end
      EV->>DOM: combineHorizonStatuses(現在,<br>期間の評価) 不明を除く悪い方
      alt 直前の変化と同じ
        Note over EV: 何もしない
      else 変わった
        opt 重点 2 観点以外 かつ 通知の単位の観点で 注意・異常へ変わった
          EV->>REP: evaluations.listStatusChanges
          EV->>NR: isNotifiableStatusChange<br>履歴から 新しい出来事か<br>より重い重大度かを判定
          opt 通知する
            EV->>NS: notifyStatusChange 9.10<br>期間の評価
          end
        end
        EV->>FS: enqueue EVALUATION 設備と観点<br>同じ悪さのときは 期間の評価 を送る
        EV->>REP: evaluations.appendStatusChange<br>完了の印として最後に記録
      end
    end
  end
  alt 失敗した設備がある
    EV-->>C: 全設備の評価のあとに 最初の失敗を伝える
  else 失敗なし
    EV-->>C: EvaluationRunSummary
  end
```

**手動入力の保存の直後の「現在」だけの評価（`evaluateCurrent`。`EVALUATION_ON_WRITE` が deferred の AWS）**

```mermaid
sequenceDiagram
  autonumber
  participant MS as ManualEntryService
  participant EV as EvaluationService
  participant REP as Repositories
  participant CS as CriteriaService
  participant IS as IngestionSettings
  participant DOM as domain evaluation

  MS->>EV: evaluateCurrent(MANUAL_ENTRY, 影響する設備)
  Note over EV: 全期間の評価とは別の順番待ち<br>重なった要求は 1 回にまとめる
  EV->>REP: equipment.list 削除済みを除く<br>statusCodes.list(includeDeleted)
  EV->>CS: getAllEffective
  EV->>IS: listSources
  EV->>EV: 評価する設備を決める<br>指定の設備と それを含むハウス<br>ロボット・センサーが先 ハウスが後
  loop 設備ごと 1 つの失敗で残りを止めない
    opt ハウス
      EV->>REP: evaluations.listLatest<br>今回評価していない配下の設備
      EV->>DOM: aggregateWorstResults<br>配下の設備の「現在」の結果だけ
    end
    EV->>REP: observations.findForEvaluation(ids,<br>now マイナス 7 日, now) と<br>observations.findLatestBefore(ids,<br>累積の項目, now マイナス 7 日)
    EV->>DOM: evaluateScope 「現在」の窓だけ
    DOM-->>EV: EvaluationDraft の配列
    EV->>REP: evaluations.saveLatest 各結果を並列に<br>評価の日時が新しいときだけ上書き
    opt ロボット
      EV->>REP: evaluations.getDailyHarvest<br>保存済みのときだけ 直近の日を再計算して<br>evaluations.saveDailyHarvest
    end
  end
  alt 失敗した設備がある
    EV-->>MS: 全設備の評価のあとに 最初の失敗を伝える
  else 失敗なし
    EV-->>MS: EvaluationRunSummary
  end
```

- 保存・変更の応答の前に評価するか（設定 `EVALUATION_ON_WRITE`。ADR-0014）
  - `sync`（ローカル・E2E）: 応答の前に評価する。手動入力・取り込みは変わった設備とハウスだけ。設備・ステータスコード・判断基準の変更は全設備
  - `deferred`（AWS）: 手動入力の保存・修正・削除は「現在」だけを評価する（2 つ目の図）。設備・ステータスコード・判断基準の変更は評価せず、JB-02 が更新する
  - 保存の後の評価が失敗しても、保存の結果には影響させない（ログに残す）
- 取り込みの後の評価は、観測値を保存したときだけ行う
- 評価の単位は設備（ADR-0017 D-19）。ハウスのロボットの観点・環境適応性は、配下の設備の最も悪い結果にする（「不明」を除く）。運用面の観点（データ活用度合い・満足度）は、ハウスと配下の観測値で評価する。ハウスは配下の評価のあとに評価する
- 「現在」を持つのは、重点観点（収穫速度・環境適応性）だけ（ADR-0028 D-1）。ほかの観点は「期間の評価」だけを評価する
  - 古さの上限（設備の「データが古い」の基準）を超えた値も、本日（JST の 0 時から）の記録なら使って判定し、古いことを `basisStale` に持つ。手動入力だけの設備と、ハウス自身の観測値は、直近 24 時間の窓
- 最終ステータスは、「現在」と「期間の評価」のうち「不明」を除く悪い方。その基準の期間は 7 日（満足度は 30 日）で、表示の既定の期間（30 日）とは別（ADR-0028）。連携・変化の記録は、この最終ステータスが、直前に記録した変化から変わったときに行う。通知は、「現在」を持たない観点はこの最終ステータスで、重点 2 観点は「現在」と「期間の評価」のそれぞれの変化で判定する（評価の種類ごとの変化も、別に記録する。ADR-0033）
- 通知（ADR-0019）
  - 通知の単位は設備。ハウスの集約の結果は通知しない（運用面の観点はハウスの結果を通知する）
  - 「不明」は通知せず、状態の変化とみなさない。注意・異常への悪化で、新しい出来事（正常が一定時間続いたあと）か、それまでより重い重大度のときだけ通知する
  - 通知しない変化も、連携キューへの積み込みと、変化の記録は行う
  - 重点 2 観点の通知は、評価の種類ごとに出し、その評価の診断を示す（ADR-0033）。連携は、同じ悪さのとき、指標の意味を変えないため「期間の評価」を送る
- 変化の記録を最後に行うのは、完了の印にするため。通知か連携が失敗したら記録せず、次の評価が同じ変化として再試行する（通知・連携の重複は許容する。ADR-0016 の D-06・ADR-0024）
- 1 つの設備の失敗は、残りの設備の評価を止めない。失敗した設備はすべてログに残し、最初の失敗を呼び出し元へ伝える
- 評価結果と日ごとの収穫数の保存は、保存済みより新しい日時のときだけ。同時に動く別の評価が遅れて終わっても、新しい結果を上書きしない
- 判断基準を変えても、過去の評価は再計算しない（ADR-0017 D-24。9.7）

### 9.4 手動入力の修正と削除（UC-18）

`PUT`・`DELETE /manual-entries/:entryId`。どちらも `manual-entry:write` の権限が要る。

```mermaid
sequenceDiagram
  autonumber
  participant UI as EntryListPage と ManualEntryForm
  participant API as ApiClient
  participant MH as manual-entry-handlers
  participant MS as ManualEntryService
  participant REP as Repositories
  participant FS as FederationService
  participant AU as AuditService
  participant EV as EvaluationService

  Note over UI: 修正は、一覧から開くダイアログの<br>ManualEntryForm 登録と同じ検証
  UI->>API: updateManualEntry(api, entryId, input)
  API->>MH: PUT /api/v1/manual-entries/:entryId<br>認証・権限の確認の後 handler<br>parseJsonBody(ManualEntryRequestSchema) と scopeOfRequest
  MH->>MS: update(entryId, input, userId, scope, options)
  MS->>REP: manualEntries.get と equipment.get<br>無い・削除済み・範囲外・設備が削除中は<br>NOT_FOUND 404
  MS->>MS: assertValid と assertInScope<br>と findActiveEquipment<br>設備かカテゴリを変えたときだけ<br>カテゴリの適合を確認
  MS->>REP: observations.findByKey<br>assertNoConflict 自分の入力は除く CONFLICT 409
  MS->>MS: assertOldObservedAtConfirmed<br>計測日時が 90 日より前で 修正前から変えたときだけ<br>確認済みの指定がなければ 428
  MS->>FS: prepare OBSERVATION<br>修正前の削除と修正後
  MS->>REP: manualEntries.commitWrite<br>修正前の観測値を isDeleted true<br>にしてから 修正後を保存 同じキーは後者が残る<br>入力は enteredBy と createdAt を維持し updatedAt を更新<br>連携キューの項目と 1 回の不可分な書き込み
  MS->>AU: record UPDATE before と after
  MS->>EV: evaluateAffected MANUAL_ENTRY<br>修正前と修正後の設備 deferred では evaluateCurrent<br>9.2 と同じ
  MS->>REP: relatedStatuses と judgeEntryUsage<br>並列
  MS-->>MH: entry と viewpointStatuses と evaluation と usage
  MH-->>API: 200 JSON
  API-->>UI: ManualEntrySaveResponse

  Note over UI: 削除は 一覧の確認ダイアログで確定
  UI->>API: deleteManualEntry(api, entryId)
  API->>MH: DELETE /api/v1/manual-entries/:entryId<br>認証・権限の確認の後 handler と scopeOfRequest
  MH->>MS: delete(entryId, userId, scope)
  MS->>REP: manualEntries.get と equipment.get<br>無い・削除済み・範囲外・設備が削除中は<br>NOT_FOUND 404
  MS->>FS: prepare OBSERVATION<br>削除済みの観測値として送る
  MS->>REP: manualEntries.commitWrite<br>入力を isDeleted true 論理削除<br>観測値も isDeleted true<br>評価の集計の対象から外れる<br>連携キューの項目と 1 回の不可分な書き込み
  MS->>AU: record DELETE before
  MS->>EV: evaluateAffected MANUAL_ENTRY<br>deferred では evaluateCurrent
  MS->>REP: relatedStatuses
  MS-->>MH: entry isDeleted true と<br>viewpointStatuses と evaluation
  MH-->>API: 200 JSON 修正と同じ形で usage はない
  API-->>UI: ManualEntrySaveResponse
```

- 修正では、設備を変えられる。評価の更新は、修正前と修正後の設備の両方を対象にする。カテゴリの適合は、設備かカテゴリを変えたときだけ確かめる（既存の組み合わせは、そのまま修正できる）
- 修正前の観測値は、削除済みにしてから、修正後の観測値を保存する。連携キューにも、修正前の削除と修正後の両方を積む
- 入力者と作成日時は、修正しても変わらない。他の人の入力も、閲覧範囲内なら、修正・削除できる（ADR-0013）
- 手動入力の削除は、論理削除（入力と観測値を削除済みにする）。変更履歴には、修正前・削除前の内容を残す。設備を削除したときは、その設備の入力は、設備のデータとともに、削除のジョブ（JB-05）が消す（ADR-0018）
- 評価の更新は、登録と同じ規則（9.2）。失敗しても、修正・削除の結果に影響させない

### 9.5 設備の登録・修正・削除（UC-12）

```mermaid
sequenceDiagram
  autonumber
  participant PG as EquipmentPage
  participant APP as Hono アプリ
  participant ES as EquipmentService
  participant DS as EquipmentDeletionService
  participant REP as EquipmentRepository
  participant ST as SettingsRepository
  participant EC as EquipmentConnections
  participant FD as FederationService
  participant AU as AuditService
  participant EV as EvaluationService

  alt 登録 POST /equipment 201
    PG->>APP: EquipmentCreateRequestSchema<br>で検証して送信 権限<br>equipment:manage
    APP->>ES: create(input, actor)
    ES->>DS: isDeleting(equipmentId)<br>データの削除が終わっていない同じ設備IDは<br>CONFLICT 409
    ES->>REP: get(equipmentId)<br>削除済みを含め存在すれば CONFLICT 409
    ES->>REP: 親のハウスが有効かを<br>assertFacility<br>ロボット・センサーのみ
    ES->>REP: list で externalId<br>が同じ種別の中で一意かを<br>assertExternalIdUnique 重複は<br>CONFLICT
    ES->>REP: list で sourceFilePath<br>がすべての設備の中で一意かを<br>assertSourceFilePathUnique<br>重複は CONFLICT
    ES->>REP: save(isDeleted false createdAt)
    ES->>AU: record CREATE
    ES->>FD: enqueue EQUIPMENT<br>設備の名前・ID を連携キューへ ADR-0024
    ES->>EV: evaluateAll EQUIPMENT_CHANGE<br>ただし EVALUATION_ON_WRITE が deferred の AWS では呼ばない ADR-0014
    ES-->>APP: 設備と evaluation の状態
  else 修正 PUT /equipment/ID 200
    APP->>ES: update(equipmentId, input,<br>actor)
    ES->>REP: get 無い・削除済みは<br>NOT_FOUND
    Note over ES: ハウスには facilityId・sourceFilePath・<br>intervalMinutes は付けられない<br>VALIDATION_ERROR<br>子は親のハウスを変更できる
    ES->>ES: assertFacility と<br>assertExternalIdUnique と<br>assertSourceFilePathUnique 自分は除く
    ES->>REP: save 設備ID・種別・createdAt<br>は維持
    ES->>AU: record UPDATE before と after
    alt 名称か親のハウスが変わった
      ES->>FD: enqueue EQUIPMENT
    end
    ES->>EV: evaluateAll EQUIPMENT_CHANGE<br>ただし EVALUATION_ON_WRITE が deferred の AWS では呼ばない ADR-0014
    ES-->>APP: 設備と evaluation の状態
  else 削除 DELETE /equipment/ID 200 evaluation
    APP->>ES: delete(equipmentId, actor)
    ES->>REP: get 無い・削除済みは<br>NOT_FOUND
    ES->>REP: ハウスなら配下の有効な設備を list<br>で取得
    ES->>ST: 削除する設備のデータ上の識別子を<br>deletedExternalIds に追加
    loop 対象と配下の設備
      ES->>REP: save isDeleted true<br>画面・評価・取り込みから外れる
      ES->>EC: remove 設備ごとの接続を削除
      ES->>AU: record DELETE before
    end
    ES->>DS: request(target, children, actor)<br>削除の要求を PURGING で記録
    ES->>EV: evaluateAll EQUIPMENT_CHANGE<br>ただし EVALUATION_ON_WRITE が deferred の AWS では呼ばない ADR-0014
    ES-->>APP: evaluation の状態
  end
```

- 画面は、成功後に設備の階層を読み直し、削除の確認ダイアログを挟む。ハウスは、配下の設備とデータがすべて削除されることを示す。ハウス・ロボット・環境センサーとも、削除する設備の名前を入力させて確認する
- 登録・修正のダイアログは、設備の名称・ハウスなどだけを保存する。ファイルパス・取得間隔・自動取り込み・接続は、「接続設定」のダイアログが、取り込みの設定（`PUT /ingestion/equipment/{id}/settings`）→ 接続の順に保存する（9.12.3）。接続の保存に失敗しても、保存した取り込みの設定は取り消さない。修正（`PUT /equipment/{id}`）は、ファイルパス・取得間隔を、いまの値のまま送る
- 設備IDは、削除中の設備と同じものを登録できない。削除が終わると、同じ設備IDを再登録できる（ADR-0018）
- 修正で変えられないのは、設備ID・種別・作成日時。ハウスは親を持てず、ファイルのパス・取得間隔も指定できない
- `externalId` は、同じ種別の設備の中で一意。`sourceFilePath` は、種別を問わず全設備の中で一意（1 設備 = 1 ファイルで、ファイルのパスで設備を決めるため。ADR-0023）
- 連携キューへ積むのは、登録と、名称・親のハウスの修正のとき。削除では積まない（農業情報基盤に送信済みのデータは、削除しない。ADR-0018）
- 削除すると、設備は、すぐに削除済みになり、以降は `NOT_FOUND` として扱われる。設備のデータは、非同期のジョブ（JB-05。9.5.1）が削除する。ハウスは、配下のロボット・センサーも削除する。残すのは、設備の変更履歴・通知・取り込みログ・連携ログ
- 削除済みの設備の認証情報は、設備の削除のときにジョブが削除する（ADR-0026）
- 評価の更新に失敗しても、設備の保存・削除の結果には影響させない

#### 9.5.1 設備のデータの削除（JB-05）

```mermaid
sequenceDiagram
  autonumber
  participant JR as JobRunner
  participant DS as EquipmentDeletionService
  participant DR as EquipmentDeletionRepository
  participant OBS as ObservationRepository
  participant ME as ManualEntryRepository
  participant AL as AuditLogRepository
  participant EVR as EvaluationRepository
  participant IR as IngestionRepository
  participant FR as FederationRepository
  participant SEC as SecretPort
  participant FA as FacilityAccessRepository
  participant REP as EquipmentRepository
  participant AU as AuditService

  JR->>DS: run() 1 分ごと
  DS->>DR: list 削除の要求
  loop 要求ごと 1 回の実行の時間の上限まで
    Note over DS: SWEEPING で sweepAfter 前の要求は何もしない
    loop 対象の設備と配下の設備
      DS->>OBS: deleteByEquipment(shouldStop)<br>時間の上限で止まれば<br>次の実行で続きから
      DS->>ME: deleteByEquipment 手動入力
      DS->>AL: deleteByTargets manual-entry<br>手動入力の個別の変更履歴
      DS->>EVR: deleteByEquipment<br>評価結果とステータスの変化の履歴
      DS->>IR: deleteEquipmentRecords<br>最終の取り込みと<br>ファイルの取り込み済みの記録
      DS->>FR: discardUnsentByEquipment<br>送信していない連携項目
      DS->>SEC: delete 設備ごとの認証情報
      DS->>FA: delete ハウスの閲覧の割り当て<br>ハウスのみ
    end
    alt phase が PURGING
      DS->>DR: save phase SWEEPING<br>sweepAfter は ジョブのロックの期限だけ先
    else phase が SWEEPING で待ちが明けた
      Note over DS: このときも上の削除を行う 掃除<br>実行中の取り込み・評価が<br>削除のあとに書いたデータを消す
      DS->>REP: delete 設備の記録を物理削除
      DS->>DR: delete 削除の要求
      DS->>AU: record DELETE 削除した設備と<br>削除したデータの件数
    end
    Note over DS,DR: 失敗したら lastError に<br>エラーの種類の名前だけを残し<br>次の実行で続きから
  end
```

- 削除は冪等で、途中で止まっても（時間の上限・失敗）、次の実行で続きから削除する
- 掃除を挟むのは、削除のあとにも、実行中の取り込み・評価が、その設備のデータを書くことがあるため。ジョブの 1 回の実行の最長の時間（ロックの期限）だけ待ってから、もう一度削除する
- 削除が終わるまで、設備の記録は、削除済みで残る。要求の記録が、進行（削除中・失敗）を持ち、画面の「削除中の設備」に出る（`GET /equipment/deletions`）
- 失敗の記録には、エラーの種類の名前だけを残し、メッセージ・値は残さない
- 設備の変更履歴に残す削除の記録は、削除した設備と、削除したデータの件数

### 9.6 ステータスコードの登録・修正・削除（UC-17）

```mermaid
sequenceDiagram
  autonumber
  participant APP as Hono アプリ
  participant SS as StatusCodeService
  participant REP as StatusCodeRepository
  participant AU as AuditService
  participant EV as EvaluationService

  alt 登録 POST /status-codes 201
    APP->>SS: create(input, actor) 権限<br>status-code:manage
    SS->>REP: get(code)
    Note over SS: 有効な同じコードがあれば CONFLICT 409<br>削除済みなら削除を取り消して定義を更新する
    SS->>REP: save(isDeleted false)
    SS->>AU: record CREATE
  else 修正 PUT /status-codes/CODE 200
    APP->>SS: update(code, input, actor)
    SS->>REP: get 無い・削除済みは<br>NOT_FOUND
    SS->>REP: save 名称・カテゴリ・説明を更新
    SS->>AU: record UPDATE before と after
  else 削除 DELETE /status-codes/CODE 200 evaluation
    APP->>SS: delete(code, actor)
    SS->>REP: get 無い・削除済みは<br>NOT_FOUND
    SS->>REP: save isDeleted true 論理削除
    SS->>AU: record DELETE before
  end
  SS->>EV: evaluateAll STATUS_CODE_CHANGE<br>ただし EVALUATION_ON_WRITE が deferred の AWS では呼ばない ADR-0014
  SS-->>APP: 定義と evaluation の状態<br>削除は evaluation の状態のみ
```

- コード値は、英大文字で始まり、英大文字・数字・アンダースコアで、100 文字以内。修正では変えられない
- ステータスコードの削除は、設備の削除と違い、論理削除のまま。定義が削除済みになるだけで、観測値は消えない。削除済みのコード値は、登録で削除を取り消し、定義を更新する
- 定義は、収穫速度の「現在」の判定に使うため、登録・修正・削除のたびに、全設備の評価を更新する。評価の更新に失敗しても、定義の保存の結果には影響させない
- 削除したコード値は、取り込みでは、定義のないコード値として扱われ、不正（INVALID）の観測値になる（9.6.1）

#### 9.6.1 未登録のコード値の記録と一覧

```mermaid
sequenceDiagram
  autonumber
  participant IS as IngestionService
  participant UR as UnregisteredStatusCodeRepository
  participant APP as Hono アプリ
  participant SS as StatusCodeService
  participant SR as StatusCodeRepository

  IS->>IS: countUnregisteredStatusCodes<br>保存した不正の観測値のうち 定義にない<br>コード値を ファイルごとに集計
  Note over IS: 全ファイルの処理の後に<br>コード値ごとに合算
  IS->>UR: list 記録のあるコード値
  IS->>IS: planUnregisteredRecording<br>記録のある値は加算<br>新しい値は上限の範囲で<br>件数の多い順に選ぶ
  loop 選んだコード値 1 つずつ
    IS->>UR: record(code, count, seenAt)
  end
  Note over IS,UR: 失敗しても 取り込みは失敗にしない
  APP->>SS: listUnregistered 権限<br>status-code:manage
  SS->>UR: list
  SS->>SR: list 論理削除を除く
  SS-->>APP: 登録済みを除き 件数の多い順<br>登録できる形式か と 初期値の案つき
```

- 記録は、確認のための参考の情報（観測値が元のデータ）。記録の失敗は、取り込みを失敗にしない。ログには、値を出さず（秘密・個人情報が含まれうるため）、種類数と件数だけを残す
- 数えるのは、保存した不正（INVALID）の観測値のうち、定義がない（削除済みを含む）コード値だけ。空の値と、登録済みのコード値が別の理由で不正になったものは、数えない
- 記録するコード値は、対になっていないサロゲートを置換文字にし、100 文字で切る
- 上限（費用と肥大を抑えるため。ADR-0007）: 1 回の取り込みで新しく記録する値は 20 種類、全体は 50 種類。すでに記録のある値の加算は、上限に達しても続ける
- 記録は削除しない。登録済みかは、読むときに定義と照らす。登録したコード値を、あとで削除すると、一覧に戻る
- 画面は、`status-code:manage` の利用者にだけ取得する。読み取りの費用を抑えるため、自動で更新せず、最初の取得と、手動の「更新」・登録・修正・削除のあとの再取得だけ。登録できる形式の行だけ、登録のダイアログを開ける

### 9.7 判断基準の編集・影響の確認・既定値へ戻す（UC-19）

```mermaid
sequenceDiagram
  autonumber
  participant PG as CriteriaEditPage
  participant APP as criteria-handlers
  participant CA as CriteriaAdminService
  participant CS as CriteriaService
  participant REP as CriteriaRepository
  participant AU as AuditService
  participant EV as EvaluationService
  participant PV as CriteriaPreviewService
  participant ER as Repositories

  PG->>APP: GET /viewpoints/:id/criteria<br>LOGIN
  APP->>CA: get(viewpointId)<br>観点が無ければ NOT_FOUND
  CA->>CS: getEffective<br>変更後の基準があればそれ<br>なければ既定値
  CA-->>APP: CriteriaView usesStatusIndicator と<br>最終変更者の表示名を含む
  APP-->>PG: 200 JSON と ETag<br>保存・既定値へ戻す操作の If-Match に使う
  alt 影響の確認 POST preview
    PG->>PG: CriteriaUpdateRequestSchema で検証
    PG->>APP: POST /viewpoints/:id/criteria/preview<br>権限 criteria:edit 保存しない
    APP->>PV: preview(viewpointId, input, scope)<br>scope は閲覧範囲
    PV->>PV: findIndicatorViolations<br>保存と同じ検証
    PV->>CS: getEffective で現在の基準
    PV->>ER: equipment.list<br>対象は 閲覧できる設備のうち この観点を持つもの
    PV->>ER: evaluations.listLatest 対象の設備ごとに並列<br>観測値は読まない
    PV->>PV: rejudgeStatus<br>保存済みの metrics と statusDetail に<br>現在の基準と入力途中の基準を当てる<br>ハウスは aggregateWorstResults で再集計
    PV->>PV: 状態は 表示の既定の期間の期間の評価と<br>現在 のうち 不明を除く悪い方
    PV-->>PG: CriteriaPreviewResponse<br>changes unevaluated unknownCount
  else 保存 PUT
    PG->>PG: CriteriaUpdateRequestSchema で検証<br>閾値の大小関係と条件名
    PG->>APP: PUT /viewpoints/:id/criteria 権限<br>criteria:edit と If-Match
    APP->>APP: viewpointIdOf で観点を確認<br>無ければ NOT_FOUND
    APP->>CA: get で現在の版を求め<br>assertIfMatch で If-Match と比較<br>なければ 428 不一致は 409 で保存しない
    APP->>APP: CriteriaUpdateRequestSchema で本文を検証<br>不備は VALIDATION_ERROR
    APP->>CA: update(viewpointId, input,<br>actor)
    CA->>CA: findIndicatorViolations<br>指標は既定値と同じ構成 重複と不足は<br>VALIDATION_ERROR
    CA->>CS: getEffective で before を取得
    CA->>REP: save 版 CUSTOM-n isDefault false<br>updatedAt updatedBy
    CA->>AU: record UPDATE before と after
    alt EVALUATION_ON_WRITE が sync
      CA->>EV: evaluateAll CRITERIA_CHANGE 9.3<br>失敗しても保存の結果に影響させない
    else deferred の AWS
      Note over CA,EV: 評価しない JB-02 が更新する ADR-0014
    end
    CA-->>PG: CriteriaView と evaluation<br>DONE または DEFERRED
    Note over PG,APP: 409 のときは 競合の表示と読み込み直し<br>DEFERRED のときは 反映に数分かかる旨を添える
  else 既定値へ戻す POST reset
    PG->>PG: 確認のダイアログ<br>既定値のときは押せない
    PG->>APP: POST /viewpoints/:id/criteria/reset<br>権限 criteria:edit と If-Match
    APP->>APP: viewpointIdOf で観点を確認<br>無ければ NOT_FOUND
    APP->>CA: get で現在の版を求め<br>assertIfMatch で If-Match と比較<br>なければ 428 不一致は 409
    APP->>CA: reset(viewpointId, actor)
    CA->>CS: getEffective で before を取得
    CA->>REP: delete(viewpointId)
    CA->>AU: record UPDATE before と after<br>に既定値
    alt EVALUATION_ON_WRITE が sync
      CA->>EV: evaluateAll CRITERIA_CHANGE 9.3<br>失敗しても保存の結果に影響させない
    else deferred の AWS
      Note over CA,EV: 評価しない JB-02 が更新する ADR-0014
    end
    CA-->>PG: 既定値の CriteriaView と evaluation
  end
```

- 判断基準の変更は、システム全体（すべての利用者）に適用する。版（CUSTOM-n）・変更者・日時を残し、変更の前後を変更履歴に記録する
- 指標の構成は、観点の既定値と同じ（追加・削除・重複はできない）。ステータスコードで判定する指標は、ここでは編集できない。この検証は、保存と影響の確認で同じ
- 版つき更新: 保存・既定値へ戻す操作には、読み込んだ時点の版（ETag）を If-Match に付ける。付けないと 428、ほかの管理者が先に変更して版が変わっていると 409 で、保存しない。版の確認は、本文の検証より先に行う。確認した版（`version`）は、保存・削除の条件にも渡す（`saveIf`・`deleteIf`）。確認から保存までの間に、ほかの更新が入っても、409 で、上書きしない
- 影響の確認は、保存済みの評価結果を再判定するだけで、観測値を読まず、何も保存しない（ADR-0017 D-24）
  - 「現在」と「変更後」は、同じ保存済みの結果に、現在の基準と入力途中の基準を当てた判定にする（閾値と無関係な差を出さない）。「不明」の結果は、基準によらないため再判定しない
  - 対象は、閲覧できる設備（ADR-0013）
- 評価の更新は、現在の結果だけ。過去の評価は再計算せず、保持する（ADR-0017 D-24）。AWS では、評価を更新せず、JB-02 が最大 5 分で反映する（ADR-0014）

### 9.8 取り込み（JB-01。UC-08・UC-09・UC-15・UC-24）

**起動から取得まで**

```mermaid
sequenceDiagram
  autonumber
  participant SCH as Scheduler.tick
  participant JR as JobRunner
  participant IS as IngestionService
  participant ST as IngestionSettings
  participant ER as EquipmentRepository
  participant R as IngestionRepository
  participant FSP as FileSourcePort
  participant UR as UnregisteredStatusCodeRepository
  participant NS as NotificationService
  participant EV as EvaluationService

  SCH->>JR: run JB-01 1 分ごと
  JR->>IS: runDueSources
  IS->>ST: listSources 保存が無ければ既定の 2 取り込み元<br>ロボットと環境センサー
  IS->>ER: list 設備 有効な取り込み元があれば 1 回だけ
  IS->>R: listEquipmentRuns 設備ごとの最終の開始日時<br>1 回の Query
  loop 有効で実行中でない取り込み元
    IS->>IS: 種別が合う設備のうち ファイルのパスを持ち<br>記録が無い または 最終の開始から<br>その設備の取得間隔が過ぎた設備を選ぶ<br>起動のずれの余裕は 5 秒
    alt 間隔が来た設備がある
      IS->>IS: 実行中の集合に追加 すでに実行中なら CONFLICT
      IS->>FSP: listFiles(sourceId, paths) 間隔が来た設備の<br>ファイルだけ 最大 3 回 失敗後に 1 秒 2 秒と待つ<br>2 回目以降は失敗した設備のファイルだけ
      Note over FSP: 設備ごとの接続と認証情報で HEAD<br>まだ置かれていない 404 は一覧に含めない<br>接続や認証の失敗は設備ごとの失敗として渡す
      alt 対象のすべての設備で 3 回とも失敗
        IS->>R: addLog FAILURE attempts 3<br>errorMessage 取り込み元単位
        IS->>NS: notifyIngestionFailure 9.10
        IS->>R: recordEquipmentRuns 対象の設備を FAILURE
      else 一覧を取得できた
        IS->>IS: ステータスコードの定義を読む
        loop ファイルごと 更新日時の古い順に 1 つずつ
          IS->>IS: processFile 次の図
        end
        alt 想定外の例外 保存の失敗など
          IS->>R: addLog FAILURE 取り込み元単位<br>recordEquipmentRuns 対象の設備を FAILURE
          IS->>NS: notifyIngestionFailure 9.10
          IS-->>JR: 例外 他の取り込み元の実行後にジョブへ伝える
        else 例外なし
          IS->>UR: record 保存した不正の値のうち 未登録の<br>ステータスコードを コード値ごとに集計して記録<br>失敗しても取り込みに影響させない
          IS->>R: recordEquipmentRuns 設備ごとに 1 回<br>開始日時 結果 新しいデータが取れたか
          IS->>R: addLog 設備ごと 新しいデータがあった設備と<br>失敗だけ 設備に結びつかない結果は取り込み元単位<br>空振りは残さない
          opt 一部の設備の一覧を取得できなかった
            IS->>R: addLog 設備ごと FAILURE
            IS->>NS: notifyIngestionFailure 9.10<br>設備ごとの失敗の項目
          end
          opt ファイル単位の失敗があり 設定で通知が有効
            IS->>NS: notifyIngestionFailure 9.10
          end
          IS->>NS: clearRecoveredIngestionFailures<br>今回調べた範囲で失敗していない項目を回復とみなす
          opt recordCount が 1 以上
            IS->>EV: evaluateAffected INGESTION 保存した設備だけ<br>失敗しても取り込みの結果に影響させない
          end
        end
      end
    end
  end
  IS->>IS: データ取得の停止の判定 3 つ目の図<br>取り込みの失敗の有無にかかわらず行う
  IS-->>JR: 実行結果の一覧 失敗があれば最初のエラー<br>複数なら 1 つにまとめて伝える
```

**ファイルごとの処理（`processFile`）**

```mermaid
sequenceDiagram
  autonumber
  participant IS as IngestionService
  participant FSP as FileSourcePort
  participant R as IngestionRepository
  participant FP as FormatProfile
  participant DQ as domain classifyValue
  participant OBS as ObservationRepository
  participant FED as FederationService

  alt ファイルが大きすぎる 既定 10 MiB
    IS->>IS: 読まずに失敗として数える
  else 更新日時が 1 秒以内 続けて 2 周期まで
    IS->>IS: 書き換えの最中かもしれないため読まない<br>次の周期に回す
  else 読む
    IS->>FSP: readFile(sourceId, fileId)
    alt 読めない
      IS->>IS: 失敗として数える<br>取り込み済みの記録は残さない
    else 読めた
      IS->>IS: 内容の SHA-256 を計算
      IS->>R: findIngestedFile(sourceId,<br>fileId, hash)
      alt 同じ識別子の最新の版が同じハッシュ
        IS->>IS: 何もしない 件数にも数えない
      else 未取り込み または 内容が変わった
        IS->>FP: parse(content)
        alt FormatError 形式違い
          IS->>R: recordFile FAILURE<br>形式が仕様と異なる旨
        else 解釈できた
          Note over IS: 設備はファイルのパスで決める<br>ファイルの中に設備の識別子は持たない
          loop 項目ごと
            IS->>DQ: classifyValue(itemKey, rawValue,<br>context)
            DQ-->>IS: VALID LATE MISSING INVALID<br>定義にない項目は保存せず棄却数に数える
          end
          loop 項目ごと
            IS->>OBS: findByKey(設備, 項目,<br>計測日時, 取得元)
            OBS-->>IS: 値と品質が同じなら 変わらない
          end
          opt 変わった観測値がある
            IS->>FED: enqueue OBSERVATION<br>取り込み元とファイルの参照<br>失敗したら何も保存・記録せず 次回 全体を再び取り込む
          end
          IS->>OBS: saveMany 変わった観測値だけ<br>取得元 AUTO_IMPORT と FormatProfile の版つき
          IS->>R: recordFile SUCCESS ファイルごとに最新の 1 件<br>recordCount は変わった記録のうち<br>VALID と LATE の数
        end
      end
    end
  end
```

**データ取得の停止の判定（新しいデータが届かない設備）**

```mermaid
sequenceDiagram
  autonumber
  participant IS as IngestionService
  participant ER as EquipmentRepository
  participant ST as IngestionSettings
  participant OBS as ObservationRepository
  participant NS as NotificationService

  IS->>IS: 設定で停止の通知が無効なら何もしない
  IS->>ER: 設備の一覧 取り込みの判定で読んだ結果を使う
  IS->>ST: listSources 有効な取り込み元だけ
  IS->>OBS: receivedAtByEquipment 自動取り込みの最終の受信日時<br>自動取り込みの対象の設備だけ
  loop 有効な取り込み元
    IS->>IS: 種別が合う設備のうち 最終の受信が基準を超えた設備を<br>止まったとみなす 基準は取得間隔 × 3 で最低 3 分<br>一度もデータがない設備は対象外
    opt 止まった設備がある
      IS->>NS: notifyIngestionFailure 状況は STOPPED<br>止まった設備の名前 先頭の 3 つとほか N 件<br>失敗の項目は設備ごと
    end
    IS->>NS: clearRecoveredIngestionFailures 状況は STOPPED<br>止まっていない設備の項目を回復とみなして消す
  end
```

- 取り込み元は 2 つ（ロボット・環境センサー）で、ファイルは設備ごとに 1 つ（1 設備 = 1 ファイル）。設備はファイルのパスで決め、接続と認証情報も設備ごとに持つ。ファイルの置き場は HTTP のファイルサーバーのみ（ADR-0023・ADR-0026・ADR-0027）
- 取得間隔は設備ごとで、最終の開始日時から判定する。取得に失敗しても、次の間隔が来るまで再試行しない（記録はジョブ全体の 1 分周期とは独立）。JB-01 は 1 分ごとに起動し、間隔が来た設備だけを取り込む
- 1 つの設備の接続・認証の失敗は、同じ取り込み元のほかの設備を止めない。対象のすべての設備で一覧を取得できないときだけ、取り込み元全体の失敗として扱う。取り込み元ごとに独立して実行し、想定外のエラーで 1 つが失敗しても、他の取り込み元は実行する
- 画面の「すべての設備を即時取得」（`POST /ingestion/{sourceId}/run`。`ingestion:run`。SC-11）は、取得間隔の判定を通らず、ファイルのパスを持つ設備すべてを、同期して取り込み、結果の概要を 202 で返す（図の `runDueSources` と、以降の処理は同じ）。取り込み元がなければ `NOT_FOUND`、同じ取り込み元が実行中なら `CONFLICT`（409）。設備の行の「即時取得」は、同じ API の本文（省略できる）に `{ equipmentId }` を付けて、**その設備のファイルだけ**を取り込む: `runSource(sourceId, { equipmentId })` が、設備を検査し（設備がない・削除済みは `NOT_FOUND`。取り込み元の種別〔ROBOT・SENSOR〕と違う設備・ハウスは `VALIDATION_ERROR`〔項目 `equipmentId`〕。ファイルのパスがない設備は `VALIDATION_ERROR`〔項目 `equipmentId`、「ファイルのパスが設定されていません。」〕）、その設備の集合を、取得間隔の判定で絞った実行（`runLocked(sourceId, dueEquipmentIds)`）と同じ経路に渡す（実行中の判定は、取り込み元単位のまま。検査は、実行中の判定より先。取り込みログ・通知・評価・設備ごとの最終の実行の記録は、取り込み元全体の実行と同じ処理）。本文の解釈は、本文なし・空を許す（`IngestionRunRequestSchema`。`parseOptionalJsonBody`）。「接続テスト」は設備ごと（取り込み元単位はない。ADR-0026。9.12.3）。画面からの接続テストは、設備の「接続設定」ダイアログだけ
- 同じファイルを繰り返し読むため、重複は 2 段で防ぐ。ファイルは識別子とハッシュ（設備のファイルは最新の 1 件だけ記録）、観測値は一意キー（設備・項目・計測日時・取得元）で、値と品質が同じなら保存も連携もせず、受信日時も変えない（提供元が書き換え続けても「新しい計測がない」ことを受信日時で検知するため）。ファイルから消えた行は反映しない（ADR-0016 の D-08）
- 更新から 1 秒以内のファイルは、途中までの内容を読まないよう次の周期に回す。回すのは続けて 2 周期までで、時計のずれや書き換えが続くファイルが永遠に取り込まれないようにする安全策
- 読めない・大きすぎる・形式違いのファイルは、そのファイルだけを失敗として数え、ほかのファイルの取り込みは続ける。形式違いは「取り込み済み」として記録し、同じ内容を繰り返し取り込まない。想定外の例外（保存の失敗など）は記録を作らず、次回に再び取り込む
- 取り込みログは、新しいデータがあった設備と失敗した設備ごとに 1 件ずつ残す。設備に結びつかない結果（接続不可・想定外のエラー・解釈できない記録）は取り込み元単位で 1 件。空振り（新しいデータのない成功）は残さず、代わりに設備ごとに最終の実行日時と結果を上書きで持つ（ADR-0016 の D-48）
- 評価は、新しい観測値を保存した設備だけを対象にし、評価の失敗は取り込みの結果に影響させない
- 定義にないステータスコードは棄却せず、不正の品質で保存する。1 回の実行ごとに、コード値ごとの件数を記録する（上限あり。ADR-0017 の D-23）
- データ取得の停止は、ファイルが 0 件でも取り込みは成功になるために必要な無音の停止の検知。通知の抑制は 9.10 の「失敗の項目」で行い、停止と失敗は別々に数える（ADR-0016 の D-12・ADR-0019 の D-38）

### 9.9 連携（JB-03。UC-11）

```mermaid
sequenceDiagram
  autonumber
  participant SCH as Scheduler.tick
  participant JR as JobRunner
  participant FED as FederationService
  participant FR as FederationRepository
  participant PORT as FederationPort
  participant NS as NotificationService

  SCH->>JR: run JB-03 5 分ごと
  JR->>FED: runPending
  FED->>FR: listDue(now, 100)
  Note over FR: status が SENT と EXPIRED 以外 かつ<br>nextAttemptAt が now 以前を nextAttemptAt の古い順に<br>同じなら enqueuedAt の古い順
  opt 積んでから破棄の期限を過ぎた項目がある 既定 30 日
    FED->>FR: update status を EXPIRED にし 内容を消す
    FED->>FR: addLog result EXPIRED と itemCount と<br>ハウスごとの項目数
    FED->>NS: notifyFederationExpired 9.10<br>失敗しても連携の処理に影響させない
  end
  alt 送る項目がない
    FED-->>JR: sent 0 failed 0 held 0 と expired の件数
  else 送る項目がある
    FED->>PORT: send(items) バッチ全体を 1 回で送る
    Note over PORT: NGSI-LD の upsert で 1 回の要求に最大 100 エンティティ<br>接続できない 時間切れ 408 429 5xx 連携先が未設定または無効は停止中<br>それ以外の拒否 207 のエラー 内部のアドレスは失敗
    alt 成功
      PORT-->>FED: 完了 result SENT
    else FederationUnavailableError または時間切れ 停止中
      PORT-->>FED: エラー result HELD
    else その他のエラー
      PORT-->>FED: エラー result FAILED
    end
    loop 各項目
      FED->>FR: update status と updatedAt を更新<br>SENT 以外は attempts を 1 増やし nextAttemptAt を<br>5 分から倍々 上限 60 分で後ろへ
    end
    FED->>FR: addLog result と itemCount と message<br>ハウスごとの項目数
    opt result SENT
      FED->>FR: listWaiting(now, 100) HELD と FAILED で<br>nextAttemptAt が now より先
      FED->>FR: update nextAttemptAt を now に戻す<br>attempts は変えない
    end
    FED-->>JR: 件数の概要 sent failed held expired
  end
```

- 項目が積まれるのは、取り込み（9.8）・手動入力の登録・修正・削除・観点ステータスの変化の保存時・設備の登録と修正（名前と ID）・連携の設定を無効から有効にしたとき（既存の全設備）。積んだ項目は `PENDING`・attempts 0・nextAttemptAt は積んだ時刻から始まる
- 観測値の配列が 1,000 件を超えるときは、1,000 件ごとの複数の項目に分けて積む（DynamoDB の 1 項目の上限〔約 400 KB〕に収めるため。ADR-0016 の D-06）
- 項目には、送るデータの設備のハウスを記録し、連携のログには、ハウスごとの項目数を持たせる（一般ユーザーが、閲覧できるハウスの分だけを見るため。送信の仕組みは変えない）
- 農業情報基盤が停止中（`HELD`）でも、他の処理は止まらない。連携先が未設定・無効のときも、保留として扱い、積んだ項目の期限の判定を進める。再送の間隔は 5 分から倍々で、上限は 60 分（起動の不定期な基盤を、起動後に最大 60 分で再開させるため。ADR-0024）
- 復旧後は、最初に送信に成功したとき、溜まった保留・失敗の項目の次の試行が今に戻り（1 回の成功につき最大でバッチの件数）、次の実行（5 分以内）で送られる
- 期限は、次の試行の日時が来た項目を取り出したときに確かめる。期限切れの項目は、送らずに破棄して（内容を消す）、連携のログに「期限切れ」と記録し、通知する（ADR-0016 の D-06）
- 1 回のバッチが複数の要求に分かれて、途中の要求で失敗したときは、バッチ全体を失敗として再送する。送信済みの分は重複するが、受け入れる（ADR-0016 の D-06・ADR-0024）。送信の順序は保証しない
- 連携先の設定（ADR-0024）は、接続先（秘密情報）と、テナント・context・有効を分けて保管する。接続先の値は変更履歴に残さない。接続の確認は読み取りだけで、書き込みはしない
  - 取得（`GET /federation/settings`）は `ingestion:read`、更新（`PUT /federation/settings`）は `ingestion:configure`。応答に、接続先の値は含めず、設定済みかと更新日時だけを返す
  - 更新は、接続先が未設定のまま有効にすると `VALIDATION_ERROR`（接続先を先に設定する）。接続先（指定があるとき）を先に保存し、続いて設定を保存する。無効から有効にしたときは、既存の全設備を連携キューに積む。変更履歴には、設定の変更前後と、接続先を更新したことだけを残す
  - 接続の確認（`POST /federation/test`。`ingestion:run`）は、失敗をエラーにせず、`ok: false` と理由の文言を返す（モックの連携先で動いている環境と、接続先が未設定のときは、確認せず、その旨を返す）
- 画面（SC-11）は、結果の記録（新しい順）と、連携キューの状態ごとの件数（`PENDING`・`SENT`・`FAILED`・`HELD`・`EXPIRED`）を表示する

### 9.10 通知の生成と配信（UC-05・UC-10・UC-22・UC-24。JB-04）

**生成（観点の状態の悪化）**

```mermaid
sequenceDiagram
  autonumber
  participant EV as EvaluationService
  participant ER as EvaluationRepository
  participant NS as NotificationService
  participant NR as NotificationRepository

  EV->>ER: getLastStatusChange 観点ごとの直前の状態<br>最終ステータスは短期と長期のうち 不明を除く悪い方<br>重点 2 観点は 評価の種類ごとにも 同じ流れ ADR-0033
  alt 直前と同じ状態
    EV->>EV: 何もしない
  else 状態が変わった
    opt 設備の結果 またはハウスの運用面の観点 かつ 新しい状態が注意か異常
      EV->>ER: listStatusChanges 履歴 今回の変化を含めない
      EV->>EV: isNotifiableStatusChange(履歴, 次, now, 15)<br>不明は通知しない 正常が 15 分以上続いたあとの<br>悪化は新しい出来事 同じ出来事は重くなるときだけ<br>改善は通知しない
    end
    alt 通知する
      EV->>NS: notifyStatusChange 評価の種類を保存<br>古いデータで判定した現在には その旨を添える
      NS->>NR: add 時間による抑制はしない<br>配信は IN_APP が SUCCESS<br>WEB_PUSH が PENDING attempts 0
    else 通知しない ハウスの集約の結果を含む
      EV->>EV: 通知は作らない
    end
    Note over EV,ER: 通知の作成 → 連携キューへの積み込み → 状態の変化の記録の順<br>通知しない変化も 連携キューと記録は行う
    EV->>ER: appendStatusChange 完了の印として最後に記録<br>どれかが失敗したら記録せず 次の評価で再試行する
  end
```

**生成（取り込みの失敗・停止、連携の期限切れ）**

```mermaid
sequenceDiagram
  autonumber
  participant ING as IngestionService
  participant FED as FederationService
  participant NS as NotificationService
  participant NR as NotificationRepository

  ING->>NS: notifyIngestionFailure(sourceId, 失敗の項目, 失敗した設備)<br>状況は失敗または停止。通知に失敗した設備を持たせる
  NS->>NR: getIngestionFailureKeys(dedupKey) 通知済みの項目
  NS->>NS: newIngestionFailureKeys いま失敗している項目のうち 通知済みにないもの
  alt 新しい項目がない
    NS-->>ING: null 作らない
  else 新しい項目がある 最初の失敗 設備が増えた 理由が変わった 回復のあとの再失敗
    NS->>NR: add 配信は IN_APP が SUCCESS<br>WEB_PUSH が PENDING attempts 0
    NS->>NR: setIngestionFailureKeys 通知を作ってから項目を記録
    NS-->>ING: Notification
  end
  ING->>NS: clearRecoveredIngestionFailures<br>調べた範囲で失敗していない項目を記録から消す
  NS->>NR: setIngestionFailureKeys 変わるときだけ
  FED->>NS: notifyFederationExpired
  NS->>NR: addUnlessSuppressed(通知, now - 60 分)<br>判定と作成を、キーごとに原子的に行う<br>配信は IN_APP が SUCCESS<br>WEB_PUSH が PENDING attempts 0
  alt 最新の createdAt が now - 60 分より新しい
    NS-->>FED: null 作らない
  else 60 分以上 または 初回
    NS-->>FED: Notification
  end
```

**配信（JB-04）と、画面での確認**（Web Push の配信は、購読ごと。ADR-0019 の D-38）

```mermaid
sequenceDiagram
  autonumber
  participant SCH as Scheduler.tick
  participant JR as JobRunner
  participant NS as NotificationService
  participant NR as NotificationRepository
  participant PR as PushSubscriptionRepository
  participant RC as NotificationRecipients
  participant WP as NotifierPort
  participant UI as ヘッダーと SC-05

  SCH->>JR: run JB-04 1 分ごと
  JR->>NS: deliverPending
  NS->>NR: listUndelivered() Web Push のまとめが<br>PENDING の通知 疎な索引 UNDELIVERED
  NS->>PR: listActive 1 回の実行で 1 度
  loop 通知ごと
    opt 購読ごとの状態 webPushDeliveries がまだない
      NS->>RC: recipientsOf(facilityId) 通知のハウスを閲覧できる利用者<br>ハウスに属さない通知は全設備を閲覧できる利用者だけ
      NS->>NS: 宛先の利用者の有効な購読ごとに PENDING を作る<br>宛先の購読がなければ配信は完了 SUCCESS
    end
    loop 未完了の購読ごと
      alt 通知を作ってから 60 分を過ぎた または 購読が無効になった
        NS->>NS: ABANDONED 断念
      else FAILURE で 次の試行の日時の前
        NS->>NS: 再送しない
      else
        NS->>WP: deliver(notification, subscription,<br>ttlSeconds 期限までの残り)
        alt SUBSCRIPTION_GONE
          NS->>PR: deactivate(subscriptionId)
          NS->>NS: ABANDONED
        else NotificationDeliveryError または<br>タイムアウト
          NS->>NS: FAILURE 理由と<br>次の試行の日時 1 分から倍々 上限 60 分<br>ログ warn に reason
        else 配信できた
          NS->>NS: SUCCESS
        end
      end
    end
    NS->>NR: update webPushDeliveries と まとめの状態<br>未完了の間は PENDING すべて成功 または<br>相手なしで SUCCESS 断念があれば FAILURE
  end

  UI->>NS: API 経由で GET<br>/notifications/unread-count を約<br>10 秒ごと
  UI->>NS: GET /notifications<br>絞り込みとカーソル 閲覧できるハウスの通知だけ<br>応答に asOf 読み込んだ時点
  NS->>NR: 状態変化の通知は listStatusChangeTimes で<br>次の通知を探し 状態変化の履歴から<br>経過と回復日時 progress を導出<br>重点 2 観点は 同じ評価の種類の通知と履歴で<br>memoCounts で メモの件数 memoCount
  UI->>NS: POST /notifications/:id/memos<br>メモの追記 追記のみで編集と削除はない
  NS->>NR: addMemo 入力者と日時を記録
  UI->>NS: POST /notifications/:id/read 個別<br>または 一括: GET unread-count?until で件数を確認し<br>POST read-all（until 必須。読み込み時点まで）
  NS->>NR: markRead(notificationId, userId,<br>now) 既読は通知と利用者の組で保存
  UI->>UI: notifyUnreadChanged<br>で未読件数を読み直す
```

- 配信（JB-04）の 1 回の実行は、通知を作成日時の古い順に処理し、配信を試みる通知を、設定（`notification.deliveryBatchLimit`。既定 50 件）まで、ジョブの期限（ADR-0011。Lambda の残り時間から余裕を引いた時刻）の前までに限る。配信 1 回のタイムアウト（30 秒）の間に期限を過ぎる見込みなら、新しい通知には進まない。残りは、次の周期（1 分）で配信する（欠落しない）。再送を待っている通知（次の試行の日時の前）は、件数に数えない。1 つの通知の購読ごとの配信は、設定（`notification.deliveryConcurrency`。既定 5）まで同時に行う
- 通知の単位は設備（ロボット・センサー）。ハウスの結果のうち、ロボットの観点・環境適応性は配下の設備の集約で、設備の通知と二重になるため通知しない。運用面の観点（データ活用度合い・満足度）は、ハウス単位の評価なので、ハウスの結果そのものを通知する。通知しない変化も、状態の変化の履歴と連携キューには残す（ADR-0019）
- 通知するのは「注意」「異常」への悪化だけ。「不明」は通知せず、状態の変化とみなさない。正常が 15 分以上続いたあとの悪化は新しい出来事として通知し、同じ出来事の中では、それまでより重くなるときだけ通知する（短い行き来を繰り返し通知しないため）。改善・回復は通知しない。時間による抑制はしない（ADR-0019 の D-37・D-38・D-42）
- 通知のもとにする評価は、通知するステータスと同じ悪さの「現在」があれば「現在」、なければ「期間の評価」（ADR-0028）
- 取り込みの失敗・停止の通知は、失敗の項目（種類・設備・理由）が続く間は、時間がたっても再通知しない。いま失敗している項目に、通知済みにないものがあるときだけ通知し、回復した項目は記録から消す（回復のあとの失敗は、新しい出来事）。通知の作成に失敗したときは項目を記録せず、次の実行で再試行する。取得の対象でない設備（取得間隔が来ていない）の項目は消さない（ADR-0019 の D-38）
- 連携の期限切れの通知だけが、同じキーで 60 分に 1 件（抑制の間に破棄した分は、連携のログに残る）
- 通知の作成 → 連携キューへの積み込み → 状態の変化の記録の順にし、記録を完了の印として最後に行う。どれかが失敗したら記録せず、次の評価で同じ変化として再試行する（通知・連携が永久に失われないため。再試行で重複しうるが許容する）。通知の判定は、今回の変化を記録する前の履歴で行う
- Web Push は、購読ごとに状態を持ち、失敗した購読にだけ再送する（二重配信をなくす）。再送は 1 分から倍々で上限 60 分、通知を作ってから 60 分で断念する。Web Push の有効期限（TTL）は、この期限までの残りにそろえる。断念しても画面内の通知は残り、Web Push の失敗は評価・取り込み・画面内通知に影響させない
- Web Push の宛先は、通知のハウスを閲覧できる利用者の購読だけ。一覧・未読件数・既読・メモも、閲覧できるハウスの通知だけが対象（範囲外は存在しないものとして扱う）
- 通知の経過と回復日時は、状態の変化の履歴から導出し、新しい保存はない。メモは共有・追記のみで、農業情報基盤には送らない（ADR-0019 の D-42）
- 一括既読は、画面に読み込んだ時点（`until`）までの範囲に限り、先に件数を確認する。画面を開いたあとに届いた通知まで既読にしないため（ADR-0019 の D-39）

### 9.11 Web Push の購読（UC-23）

```mermaid
sequenceDiagram
  autonumber
  participant PG as PushSettingsPage
  participant PB as PushBrowser
  participant SW as Service Worker sw.js
  participant APP as create-app guarded と push-subscription-handlers
  participant PS as PushSubscriptionService
  participant PR as PushSubscriptionRepository
  participant NP as NotifierPort

  PG->>PB: currentEndpoint<br>/sw.js を登録して ready を待ち<br>この端末の購読の宛先を返す
  PG->>APP: POST /api/v1/push-subscription/status に<br>endpoint を本文で送る LOGIN<br>宛先を URL に載せない
  APP->>PS: status(userId, endpoint)
  PS->>PR: listByUser(userId)
  PS-->>PG: isAvailable と publicKey と<br>isSubscribed と isInvalidated
  Note over PG: この端末に宛先がなければ<br>サーバーの結果によらず無効と表示
  alt 有効にする
    PG->>PB: requestPermission ブラウザの確認
    alt 許可されない
      Note over PG: 購読せず 許可の状態に応じた案内を表示
    else 許可
      PG->>PB: subscribe(publicKey)
      PB->>SW: pushManager.subscribe<br>applicationServerKey
      PB-->>PG: endpoint と 暗号鍵<br>keys p256dh・auth
      PG->>APP: PUT /api/v1/push-subscription に<br>endpoint と keys を送る
      APP->>PS: subscribe(userId, endpoint, keys)
      Note over PS: publicKey が未設定なら<br>SERVICE_UNAVAILABLE 503
      PS->>PR: listByUser(userId)<br>同じ購読の testSentAt を引き継ぐ
      PS->>PR: save subscriptionId<br>は利用者と宛先の SHA-256 keys isActive<br>true 同じ利用者・端末は上書き
      APP-->>PG: 204
    end
  else 解除する
    PG->>PB: unsubscribe 解除した宛先
    PG->>APP: DELETE /api/v1/push-subscription に<br>endpoint を送る<br>ブラウザに購読がなければ endpoint なし
    APP->>PS: unsubscribe(userId, endpoint)
    PS->>PR: listByUser(userId)<br>endpoint が一致する購読 なければすべて
    PS->>PR: delete(subscriptionId)
    APP-->>PG: 204
  else テスト通知を送る
    PG->>APP: POST /api/v1/push-subscription/test に<br>endpoint を送る
    APP->>PS: sendTest(userId, endpoint)
    Note over PS: 購読がなければ NOT_FOUND 404<br>無効なら CONFLICT 409<br>1 分以内は RATE_LIMITED 429
    PS->>PR: save testSentAt 送る前に書く
    PS->>NP: deliverTest(購読, ttlSeconds)<br>タイムアウトつき 通知の記録は作らない
    alt 配信サービスが購読を無効と返した
      PS->>PR: deactivate(subscriptionId)
      PS-->>PG: CONFLICT 409
      PG->>PG: 状態を取り直して<br>無効になったことを表示
    else 配信の失敗・タイムアウト
      PS-->>PG: SERVICE_UNAVAILABLE 503
      PG->>PG: 状態を取り直す
    end
  end
```

- 購読は、利用者と端末（宛先）ごと。同じ利用者・端末の登録は上書きする。公開鍵（VAPID）が設定されていない環境では、購読を受け付けない
- 暗号鍵（`keys`）は、サーバーが本文つきで配信するために保存する。ブラウザが返さなければ、本文なしで配信する
- テスト通知は、自分のこの端末だけへ、1 分に 1 回まで送る。制限の記録は、送る前に購読へ書き（失敗も数える。複数の実行環境でも守る）、購読し直しても引き継ぐ（解除・再登録で避けられないように）
- ブラウザに購読がないときの解除は、宛先なしで送り、その利用者のすべての端末の購読を解除する
- 配信（JB-04）で購読が無効と返されると、購読を無効にする（記録は残り、もう一度有効にすると有効に戻る）。通知の配信は 9.10

#### 購読の更新・失効のあとの再購読

ブラウザが購読を更新・失効させたとき（`pushsubscriptionchange`）は、サービスワーカーが再購読を試み、次に画面を開いたとき、画面が、サーバーの登録を置き換える。サービスワーカーは、ログインのトークン（画面のタブの sessionStorage）を持てないため、認証つきの API（`PUT /push-subscription`）は、画面が呼ぶ。

```mermaid
sequenceDiagram
  autonumber
  participant BR as ブラウザ
  participant SW as Service Worker sw.js
  participant CS as Cache Storage
  participant APP as push-public-key-handlers と push-subscription-handlers
  participant RS as PushResubscriber

  BR->>SW: pushsubscriptionchange<br>古い購読 oldSubscription
  opt ブラウザが新しい購読を渡していない
    SW->>APP: GET /api/v1/push-public-key PUBLIC
    APP-->>SW: publicKey 未設定は null
    SW->>BR: pushManager.subscribe<br>失敗しても印は残す
  end
  SW->>CS: 再購読が必要な印<br>古い宛先 oldEndpoint を書く
  Note over RS: 次にログイン後の画面を開いたとき
  RS->>CS: 印を読む なければ終了
  RS->>APP: GET /api/v1/push-public-key
  RS->>BR: subscribe(publicKey)<br>すでに購読があればその購読が返る
  RS->>APP: PUT /api/v1/push-subscription<br>新しい endpoint と keys
  RS->>APP: DELETE /api/v1/push-subscription<br>古い endpoint 失敗しても続ける
  RS->>CS: 印を消す
```

- 公開鍵の取得（`GET /push-public-key`）は、認証なし。公開してよい値（VAPID の公開鍵）だけを返す。未設定は `{ "publicKey": null }`
- 印は、Cache Storage のキャッシュ `sfm-push-resubscribe` の `/push-resubscribe-pending`（本文は JSON。古い宛先がわかるときだけ `oldEndpoint`）。名前・形式は、`sw.js` と `src/frontend/push/push-resubscribe.ts` で同じ
- 登録の API の挙動は、変えない（同じ利用者・端末は上書き。宛先が変わると、別の購読として保存する）。古い宛先は、画面が `DELETE` で解除する。解除できなかった（ブラウザが古い宛先を渡さなかった場合を含む）古い購読は、配信が失敗（HTTP 404・410）したときに、自動で無効になる
- 通知の許可がなくなっていれば、再購読せず、印を消す。公開鍵がない・購読や登録に失敗したときは、印を残し、次に画面を開いたときに、やり直す。ただし、既存の購読の公開鍵が違い、購読が `InvalidStateError` で失敗したときは、印を消す（繰り返しても失敗する。鍵を変えたときは、運用手順 8.6 のとおり、各端末で、解除してから有効にする）
- 印を消すのは、読んだ印と、消す直前の印が同じときだけ（処理中に、サービスワーカーが書いた新しい印を失わない）。利用者が、「通知の設定」で、有効にした・解除したときも、印を消す（解除したあとに、黙って再購読しない）
- 印は、端末・オリジンで 1 つで、利用者に紐づかない。共有端末では、ログアウトで印を消す（ブラウザの購読は端末単位で、別の利用者への引き継ぎは、完全には防げない）

### 9.12 ユーザー管理と取り込み設定（UC-14・UC-15）

#### 9.12.1 ユーザーの登録・修正・削除

```mermaid
sequenceDiagram
  autonumber
  participant APP as Hono アプリ
  participant US as UserService
  participant UR as UserRepository
  participant CP as CredentialPort
  participant AS as AuthPort
  participant PS as PushSubscriptionRepository
  participant FA as FacilityAccessRepository
  participant AU as AuditService

  alt ユーザーの登録 POST /users 201
    APP->>US: create(input, actor) 権限<br>user:manage
    US->>US: assertKnownRole<br>定義されていないロールは<br>VALIDATION_ERROR
    US->>UR: get(userId) 重複は CONFLICT 409
    US->>CP: register(userId, password)<br>ローカルは scrypt のハッシュを返し記録に持つ<br>Cognito は Cognito に持つ
    US->>UR: save mustChangePassword true<br>管理者が決めたパスワードは一時
    Note over US,CP: save に失敗したら CredentialPort.remove で<br>預けた資格情報を戻す
    US->>AU: record CREATE after は<br>PublicUser
  else ユーザーの修正 PUT /users/ID 200
    APP->>US: update(userId, input, actor)
    US->>UR: get なければ NOT_FOUND
    US->>US: assertKnownRole と 送られた版が<br>読んだ版と違えば CONFLICT 409
    US->>UR: 権限のないロールへの変更なら list して<br>残る管理者を 証人 に選ぶ<br>いなければ CONFLICT 409
    alt パスワードを指定した場合
      US->>CP: reset(userId, password)
    end
    US->>UR: update(記録, 読んだ版, 証人)<br>版の一致と証人の版の一致を<br>1 つの不可分な操作で確認<br>他の利用者のパスワードを<br>再設定したら mustChangePassword true
    alt パスワードを指定した場合
      US->>AS: revokeSessionsOf(userId)<br>本人が操作したときは<br>操作に使ったセッションだけ残す
    end
    US->>AU: record UPDATE before と after
  else ユーザーの削除 DELETE /users/ID 204
    APP->>US: delete(userId, actor)
    US->>UR: get なければ NOT_FOUND
    US->>US: 本人なら CONFLICT 409
    US->>UR: 管理者の削除なら list して<br>残る管理者（操作者を優先）を 証人 に選ぶ<br>いなければ CONFLICT 409
    US->>CP: remove(userId) 資格情報を先に削除
    US->>UR: remove(userId, 読んだ版, 証人)<br>条件を満たさなければ CONFLICT 409
    US->>AS: revokeSessionsOf(userId)
    US->>PS: deleteByUser(userId)
    US->>FA: list して 割り当てに含まれるハウスから<br>save で userId を外す
    US->>AU: record DELETE before
  end
```

- パスワードは、ユーザーの記録・応答・変更履歴に含めない。ユーザーの記録と資格情報は、別々に書くため、途中で失敗しても、ログインできる状態や、残った資格情報で別のユーザーが作られる状態にならない順序で書く（作成は資格情報から、削除は資格情報から）
- 管理者が、登録・再設定で決めたパスワードは、一時のもの。本人が、最初のログインで、新しいパスワードを決めるまで、ほかの操作は拒否される（`PASSWORD_CHANGE_REQUIRED`。ADR-0020）。自分自身のパスワードの再設定は、自分で決めたものなので、強制しない
- パスワードを再設定すると、そのユーザーのセッションを失効する。ユーザーを削除すると、セッション・Web Push の購読・閲覧の割り当てを外す（削除後も通知が届き続けることを防ぐ）
- ログイン中の本人は、削除できない。ユーザー管理の権限を持つ最後の利用者を、権限のないロールへ変更することも、削除することもできない（画面から回復できなくなるため）
- **同時の更新との競合（ADR-0007）**: ユーザーの記録は、更新の版（`version`。記録にない既存のユーザーは 0）を持ち、更新（`PUT /users/ID`）は、一覧で読んだ版（`PublicUser.version`）を、`UserUpdateRequest.version` に付けて送る。保存済みの版と違えば、409（「他の管理者が変更しました。読み込み直してください。」）。版を省略した更新は、サーバーが読んだ版で更新する（読んでから書くまでの間だけを守る）。**最後の管理者の保護は、「残る管理者（証人）」の版の確認を、書き込みと同じ不可分な操作（DynamoDB は `TransactWriteItems` の `ConditionCheck`。ローカルは、`await` を挟まない同期の 1 ブロック）に入れる**（2 人の管理者が、同時に互いを降格・削除しても、どちらか一方だけが成功する。件数のカウンターは持たない）。ユーザーの削除（`DELETE /users/ID`）は、サーバーが読んだ版と証人で行い、リクエストに版は付けない。ログインの記録（`lastLoginAt`）は版を変えない。変更履歴に、版は残さない
- 本人によるパスワードの変更・ユーザー名の変更は、`user:manage` の権限を要さず、別の入口で行う（9.1。ADR-0020）

#### 9.12.2 閲覧の割り当て（ハウスごと）

```mermaid
sequenceDiagram
  autonumber
  participant PG as EquipmentPage
  participant APP as Hono アプリ
  participant FS as FacilityAccessService
  participant ER as EquipmentRepository
  participant UR as UserRepository
  participant FA as FacilityAccessRepository
  participant AU as AuditService

  alt 割り当ての表の取得 GET /facility-access 権限 user:manage
    PG->>APP: ハウスの行の閲覧設定
    APP->>FS: table()
    FS->>UR: list 全設備を閲覧できる権限を<br>もたないユーザーだけを対象にする
    FS->>FA: list
    FS->>ER: list 有効なハウス
    FS-->>APP: ハウスごとの割り当て済みユーザーと<br>割り当てできるユーザー
  else 割り当ての変更 PUT /facility-access/ID 200
    PG->>APP: そのハウスを閲覧できる<br>ユーザーを送信
    APP->>FS: setUsers(facilityId, userIds, actor)
    FS->>ER: list 有効なハウスになければ<br>NOT_FOUND
    FS->>UR: list 対象外のユーザーが含まれれば<br>VALIDATION_ERROR
    FS->>FA: get 変更前
    FS->>FA: save そのハウスのユーザーを置き換える
    FS->>AU: record UPDATE before と after
  end
```

- 割り当ての対象は、全設備を閲覧する権限をもたない利用者（一般）だけ。管理者・存在しないユーザーは、割り当てられない（入力の誤り）
- 変更は、そのハウスの閲覧できるユーザーを、置き換える。閲覧範囲の判定は、リクエストのたびに割り当てを読むため、変更は、次のリクエストから反映される（ADR-0013）
- ハウスを削除すると、そのハウスの割り当ても削除する（同じハウスIDを再登録したときに、旧ハウスの閲覧権限を引き継がないため。9.5.1）

#### 9.12.3 取り込み設定（設備ごとの取り込みの設定・接続・認証情報）

```mermaid
sequenceDiagram
  autonumber
  participant PG as EquipmentPage
  participant APP as Hono アプリ
  participant IA as IngestionAdminService
  participant ES as EquipmentService
  participant ER as EquipmentRepository
  participant EC as EquipmentConnections
  participant SEC as SecretPort
  participant AU as AuditService

  alt 設備ごとの取り込みの設定の保存 PUT /ingestion/equipment/ID/settings
    PG->>APP: 接続設定のダイアログの保存<br>（接続の保存の前）
    APP->>ES: updateIngestionSettings(equipmentId, input, actor) 権限<br>ingestion:configure
    ES->>ES: 無い・削除済みは NOT_FOUND<br>ハウスは VALIDATION_ERROR<br>同じファイルパスは CONFLICT
    ES->>ES: ファイルパス・取得間隔・自動取り込みを置き換える<br>省略したファイルパス・取得間隔は解除
    ES->>AU: record UPDATE equipment<br>before と after
  else 設備ごとの接続の保存 PUT /ingestion/equipment/ID/connection
    PG->>APP: 設備の保存のあとに<br>接続を送信
    APP->>IA: setEquipmentConnection(equipmentId, connection, actor) 権限<br>ingestion:configure
    IA->>ER: get 無い・削除済みは NOT_FOUND<br>ハウスは VALIDATION_ERROR
    IA->>IA: 内部のアドレスは<br>VALIDATION_ERROR
    IA->>EC: list 変更前の接続
    IA->>EC: save(equipmentId, connection)<br>認証情報の値は含めない
    IA->>AU: record CREATE または UPDATE<br>接続先だけを before と after に残す
  else 設備ごとの接続の削除 DELETE /ingestion/equipment/ID/connection
    APP->>IA: clearEquipmentConnection(equipmentId, actor)
    IA->>ER: get 無い・削除済みは NOT_FOUND<br>ハウスは VALIDATION_ERROR
    alt 接続がある
      IA->>EC: remove(equipmentId)
      IA->>AU: record DELETE before
    end
  else 設備ごとの認証情報の登録 PUT /ingestion/equipment/ID/credentials
    APP->>IA: setEquipmentCredentials(equipmentId, input, actor)
    IA->>ER: get 無い・削除済みは NOT_FOUND<br>ハウスは VALIDATION_ERROR
    IA->>EC: list 接続がない・認証方式が NONE<br>保存済みと違うときは VALIDATION_ERROR
    IA->>SEC: set(設備ごとの参照名, 値)<br>失敗は SERVICE_UNAVAILABLE
    IA->>AU: record UPDATE<br>値は含めず 更新したことと認証方式だけ
  end
```

- 取り込み元（種別）は、識別子・種別・FormatProfile だけを持つ。自動取り込みの有効・無効（`autoIngestEnabled`）・取得間隔・ファイルのパスは、設備の項目（9.5。ADR-0031）。接続（接続先・認証方式）と認証情報は、設備ごとに持つ（ADR-0026）
- 設備ごとの接続は、設備の項目には持たず、取り込みの設定の保存先に持つ。設備の一覧は、ログインした利用者のだれもが読めるが、接続先は、取り込みを参照する権限が要るため
- 認証情報の値は、保管先（SecretPort）へ渡すだけで、応答・ログ・変更履歴・例外のメッセージに含めない。保管先のエラーは、値を含みうるため、引き継がない
- 認証情報の登録は、接続の保存が先に要る。保存済みの認証方式と同じ方式だけ登録できる
- 接続を削除しても、認証情報は削除しない。認証情報は、設備の削除のとき、ジョブ（9.5.1）が削除する
- 設備を削除すると、設備ごとの接続も削除する（9.5）
- 設備ごとの接続テスト（`POST /ingestion/equipment/{equipmentId}/test`。`ingestion:run`）は、設備がない・削除済みなら `NOT_FOUND`。設備ごとの接続と認証情報で、ファイルサーバーへの到達を確かめる（時間切れつき）。失敗はエラーにせず、`ok: false` と、接続先・認証情報を含まない固定の文言を返す
- 取り込み用のファイルの検査（`POST /ingestion/equipment/{equipmentId}/source-file/check`）と配置（`PUT /ingestion/equipment/{equipmentId}/source-file`）は、どちらも `ingestion:configure`。本文は、ファイルそのもので、1 MiB を超えると `VALIDATION_ERROR`。ハウス、またはファイルのパスがない設備も `VALIDATION_ERROR`。検査は、取り込みと同じ解釈（FormatProfile）で、何も保存しない。置けない内容（空・形式違い・計測日時が読めない）は、検査ではエラーにせず `ok: false` と理由を返し、配置では `VALIDATION_ERROR` で置かない
- 配置は、検査に通ったときだけ、設備の `sourceFilePath` の場所に、自前のファイルサーバーの保管先（ADR-0027）へ、置き換えて保存する。保管先がない、または障害のときは `SERVICE_UNAVAILABLE`。変更履歴に残すのは、大きさと計測日時だけで、内容は、変更履歴にもログにも残さない

### 9.13 参照（ダッシュボードと ETag。UC-01）

```mermaid
sequenceDiagram
  autonumber
  participant PG as DashboardPage
  participant UP as usePolling
  participant API as ApiClient
  participant APP as Hono アプリ
  participant DQ as DashboardQuery
  participant IS as IngestionSettings
  participant REP as Repositories

  PG->>UP: fetchDashboard を 10 秒ごと<br>失敗が続くと 20・40・60 秒に延ばす 成功で戻る<br>前の要求が未完了なら重ねない<br>タブが表示中のみ<br>表示に戻ったときと 手動の更新でもすぐ
  UP->>API: request GET /dashboard に<br>equipmentId と horizon と<br>periodDays 期間を選んだときだけ
  API->>APP: Bearer と If-None-Match に前回の ETag<br>同じトークンのとき
  APP->>APP: 認証 LOGIN<br>パスワードの変更が済むまでは拒否
  APP->>APP: resolveEquipmentId<br>省略時は閲覧できる最初のハウス<br>閲覧範囲外は NOT_FOUND
  APP->>DQ: get(equipmentId, horizon, periodDays)
  DQ->>REP: equipment.get 削除済みは NOT_FOUND<br>equipment.list と evaluations.listLatest
  DQ->>DQ: 観点ごとにカードを作る<br>期間の評価は 選んだ期間 省略時は表示の既定の期間<br>「現在」は 持つ観点だけ<br>最終ステータスは 不明を除く悪い方
  DQ->>IS: listSources<br>自動取り込みの対象の設備を決める
  alt 対象の設備がなく 手動のみの運用
    DQ->>REP: observations.receivedAtByEquipment(manualOnly)<br>最終の手動入力
  else 自動取り込みの対象がある
    DQ->>REP: observations.receivedAtByEquipment(autoImportOnly)
    DQ->>DQ: judgeFreshness<br>設備ごとの基準で データが古い設備を判定
  end
  opt 対象にロボットがある
    DQ->>REP: evaluations.listDailyHarvest<br>対象のロボット 1 回
    DQ->>DQ: summarizeHarvest で収穫の情報 harvest<br>日ごとの系列 daily を含む
  end
  DQ-->>APP: DashboardResponse<br>評価はこの呼び出しでは行わない
  APP->>APP: jsonWithEtag 本文の SHA-256 を<br>ETag にする
  alt If-None-Match が一致
    APP-->>API: 304 本文なし
    API->>API: 前回の本文を使う
  else 一致しない
    APP-->>API: 200 JSON と ETag
    API->>API: ETag と本文を URL ごとに記憶
  end
  API->>API: DashboardResponseSchema で検証<br>不正は INVALID_RESPONSE
  API-->>UP: DashboardResponse
  UP-->>PG: data
```

- ダッシュボードの参照は、保存済みの評価結果を読むだけで、評価しない。結果は、評価（9.3）が更新する（NFR-3.4）
- ハウスの結果は、評価のときに、配下の設備の結果から求めて保存している。参照では、選んだ設備の保存済みの結果だけを読む
- 期間を選ばないときは、全観点で、表示の既定の期間（30 日）の「期間の評価」を示す。通知・連携の基準の期間（7 日）とは別（ADR-0028）
- 「現在」の結果は、保存した値をそのまま返す（古さの判定 `basisStale` を含む）。「現在」を持たない観点は、持たない（null）
- データの新しさは、自動取り込みの受信日時で、設備ごとに判定する（ADR-0016 の D-12）。手動入力で、供給の停止が隠れないようにするため、手動のみの運用だけ、手動入力の日時を返す
- 認証・認可は、304 の判定より前に済む（304 で認証を回避できない）
- 通信と更新
  - アクセストークンの期限切れ（401）は、セッションを更新して、再試行する
  - 更新に失敗しても、取得済みの内容は残し、古い内容であることを知らせる。失敗が続いたら、エラーにする
  - 304 でも、前回の本文をスキーマで検証する

### 9.14 スケジューラ（ジョブの起動）

**ローカル（開発・E2E・負荷テスト）**

```mermaid
sequenceDiagram
  autonumber
  participant T as setInterval または 開発用 API
  participant SCH as Scheduler.tick
  participant CK as ClockPort
  participant JR as JobRunner

  T->>SCH: tick SCHEDULER_TICK_SECONDS ごと<br>SCHEDULER_ENABLED のときだけ<br>または POST /dev/scheduler/tick
  SCH->>SCH: 実行中なら何もしない 二重実行の防止
  loop DEFAULT_SCHEDULE のジョブごと
    SCH->>CK: now
    alt 前回の実行から間隔が過ぎた または 初回
      SCH->>SCH: lastRunAt を更新
      SCH->>JR: run(jobId) 最大の実行時間つき<br>失敗や時間切れは ログに残し 他のジョブへ影響させない
    end
  end
  SCH-->>T: 実行したジョブの識別子
```

**AWS（EventBridge。ADR-0011）**

```mermaid
sequenceDiagram
  autonumber
  participant EB as EventBridge
  participant JL as job-lambda handler
  participant EX as runJobExclusively
  participant LK as JobLockPort
  participant JR as JobRunner

  EB->>JL: jobId を入力に ジョブごとの間隔で起動<br>配信の再試行はしない
  JL->>JL: jobId を検証 不正は拒否<br>コンテナは 最初の呼び出しで組み立てる
  JL->>EX: runJobExclusively(jobId)
  EX->>LK: tryAcquire(job:jobId, 期限)
  alt ロックを別の実行が持っている
    EX-->>JL: SKIPPED 何もしない
  else 取得できた
    EX->>JR: run(jobId)
    EX->>LK: release ジョブが失敗しても解放する
    EX-->>JL: EXECUTED
  end
  JL-->>EB: ジョブが失敗したら 例外
```

**ジョブの振り分け（`JobRunner.run`）**

```mermaid
sequenceDiagram
  autonumber
  participant JR as JobRunner
  participant ING as IngestionService
  participant EV as EvaluationService
  participant FS as FederationService
  participant NS as NotificationService
  participant ED as EquipmentDeletionService

  alt JB-01 取り込み
    JR->>ING: runDueSources<br>取得間隔が過ぎた設備だけ
  else JB-02 評価
    JR->>EV: evaluateAll(SCHEDULED) 9.3
  else JB-03 連携
    JR->>FS: runPending
  else JB-04 通知の配信
    JR->>NS: deliverPending
  else JB-05 設備のデータの削除
    JR->>ED: run
  end
```

- ジョブの失敗は、ほかのジョブへ影響させない。1 つのジョブの最大の実行時間を超えたら、失敗として記録し、次のジョブへ進む（ローカル）
- 「前回の実行」は、ジョブの開始前に更新するため、ジョブが失敗しても、次の実行は、次の間隔まで待つ（再試行は、次の周期）
- AWS では、同じジョブの重複（前回の実行が終わる前の、次の起動）を、DynamoDB のリース式ロックで防ぐ。ロックの期限は、Lambda のタイムアウトより長くし、異常終了しても、期限が過ぎれば、次の実行が取れる。EventBridge も Lambda も再試行しない（二重の取り込み・配信を避ける）。Lambda の中では、タイマーのスケジューラを動かさない
- 時計は `ClockPort`。E2E・結合テストでは、時計を固定し、`/dev/clock/advance` で進めて、`tick` や各ジョブを呼ぶ
- 開発用 API の `POST /dev/jobs/:jobId/run` は、`JobRunner.run` を直接呼ぶ（間隔の判定・ロック・時間の上限は、通らない）。開発用 API は、本番では登録しない
