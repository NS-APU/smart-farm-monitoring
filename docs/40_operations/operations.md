# 運用手順（起動・設定・障害対応の骨子）

目的: アプリの起動・設定の確認・日々の運用・障害対応の手順の骨子を示す（NFR-6.1・NFR-6.2）。ローカル実行の手順は、現在の実装に基づく。評価環境（AWS）のデプロイ・ロールバック・初期化・障害時の確認は、7 章。バックアップ・復元は [backup-restore.md](./backup-restore.md)。

## 1. 環境ごとの設定（必須の確認）

環境変数の一覧は、`.env.example` と `src/backend/runtime/config.ts` にある。共有・本番の環境では、次を確認してから起動する。

| 変数 | 本番・共有環境での値 | 理由 |
|------|----------------------|------|
| `APP_MODE` | `production`（本番）。Lambda は、**必ず明示する**（未設定は起動エラー） | 既定の `local` は、開発用の設定 |
| `PERSISTENCE` | `dynamodb`（本番。Lambda は、`SfmData` の出力から、環境変数を設定する。`DYNAMODB_OBSERVATIONS_TABLE`・`DYNAMODB_MAIN_TABLE` に、`SfmData` のスタックの出力のテーブル名を指定する。`DYNAMODB_ENDPOINT` は、本番・共有環境では指定しない）。Lambda は **必ず明示する**。Lambda で `file` は使えない（読み取り専用のファイルシステム・複数の実行環境） | メモリのみ・ローカルのファイルは、データが失われる・分裂する |
| `AUTH_PROVIDER` | `cognito`（Amazon Cognito。ADR-0008）。`COGNITO_USER_POOL_ID`・`COGNITO_CLIENT_ID` に、`SfmData` のスタックの出力を指定する。`PERSISTENCE=dynamodb` が必要。`INITIAL_USER_*` とは併用できない。ローカル・テストは、既定の `local` | 本番の Lambda は、パスワードを Cognito に預ける（アプリ内の認証は、セッションをメモリに持つため、Lambda では使えない） |
| `DEV_API_ENABLED` | 指定しない（無効）。`production` では、指定しても無効 | 開発用 API は、全データの消去・時計の操作・ジョブの強制実行を含む |
| `ROLE_DEFINITIONS_JSON`・`INITIAL_USER_ROLE` | 権限を分けたロール定義を指定する。未指定だと、既定の 2 ロール（管理者 `admin`＝全権限、一般 `general`＝手動入力のみ）で動作する | 最小権限（security.md）。ロールは、管理者・一般の 2 種類（ADR-0013） |
| `TRUSTED_PROXY_HOPS` | 評価環境（CloudFront → 関数の URL）は、**設定しない（0）**。関数の URL が `X-Forwarded-For` を切り詰めるため、段数では識別できず、`1` 以上にすると偽装できる（ADR-0010）。既定の 0 は、`X-Forwarded-For` を信頼しない。**Lambda では、0 以外を指定すると、起動時の設定エラー**（段数では識別できないため） | ログインの試行回数の制限の接続元。偽装の防止（V-007） |
| `LOGIN_FAILURE_LIMIT`・`LOGIN_FAILURE_WINDOW_MINUTES` | 既定は、失敗 5 回 / 15 分（IaC が、API の Lambda に、この値を設定する）。**共有の IP などで、誤ってロックされる事例が出たら、回数を増やす・時間を短くする**。変えるときは、GitHub の Environment（development・production）の変数 `SFM_LOGIN_FAILURE_LIMIT`（1〜100）・`SFM_LOGIN_FAILURE_WINDOW_MINUTES`（1〜1440 分）を設定して、デプロイし直す（ワークフローが、そのまま CDK に渡す。未設定なら 5 回 / 15 分。コードの変更は、要らない。手元からのデプロイは、同名の環境変数を指定する）。ローカルは、`LOGIN_FAILURE_LIMIT`・`LOGIN_FAILURE_WINDOW_MINUTES` を指定する | ログインの試行回数の制限（接続元ごと。FR-9.2。D-44）。アカウント単位のロックは、Cognito が持つ（値は、設定できない）。回数を大きくするほど、総当たりに弱くなる |
| 数値の環境変数（`PORT`・`SCHEDULER_TICK_SECONDS`・`INGESTION_RETRY_BASE_DELAY_MS` など） | **空文字・空白のみは、未指定として扱い、既定を使う**（0 ではない。0 にしたいときは `0` と明示する）。範囲は、`SCHEDULER_TICK_SECONDS` が 1〜600（秒）、`INGESTION_RETRY_BASE_DELAY_MS` が 0〜60000（ミリ秒）。範囲外は、起動時の設定エラー（変数名だけを示す） | 空文字が 0 になって、意図せず、ランダムなポートや待ちなしになることを防ぐ。上限は、設定の誤りの検出用 |
| `CLIENT_IP_HEADER` | 評価環境は、`x-sfm-viewer-ip`（IaC で設定する。CloudFront の Function が、利用者の IP を入れる）。**AWS で、ログの `clientKey` が利用者の IP になることを確認する**（ADR-0010）。**`ORIGIN_VERIFY_SECRET` か `ORIGIN_VERIFY_ARN` と一緒でないと、起動時の設定エラー**（CloudFront を経由しない呼び出しで偽装されるため） | ログインの試行回数の制限の接続元（V-007）。CloudFront を経由しない呼び出しでは、クライアントが値を付けられる |
| `ORIGIN_VERIFY_ARN` | 評価環境は、IaC が、Secrets Manager の秘密の ARN を設定する（秘密の値ではない）。**本番の API の Lambda は、必須**（ないと、起動しない）。API の Lambda が、コールドスタートで、秘密を読み、CloudFront の秘密のヘッダーと一致しない呼び出し（関数の URL の直接の呼び出し）を、403 で拒否する（ADR-0010 の追記）。Lambda では、値を直接渡す `ORIGIN_VERIFY_SECRET` は、使えない（ローカルの確認用）。`CLIENT_IP_HEADER` を指定するときは、これか `ORIGIN_VERIFY_SECRET` が必須 | 関数の URL の直接の呼び出しでの、利用者の IP のヘッダーの偽装・ログインの試行回数の制限の回避の防止 |
| `SEED_MODE` | `NONE` | デモデータを混ぜない |
| `EVALUATION_ON_WRITE` | 評価環境の API の Lambda は、`deferred`（IaC が指定する）。ローカル・E2E は、既定の `sync` | `deferred` は、手動入力の保存・修正・削除では、応答の前に、「現在」（短期の評価。重点 2 観点だけ）だけを再計算し（直近 7 日の観測値。通知・連携はしない）、設備・ステータスコード・判断基準の登録・修正・削除・既定値へ戻す操作では、再計算せず、定期の評価（JB-02。5 分ごと）が更新する。「期間の評価」・通知の反映は、最大 5 分遅れる。データが増えると、評価の再計算（直近 90 日の読み出し。設備などの変更は全設備）が重くなり、応答が遅くなるため（ADR-0014） |
| `INITIAL_USER_*` | ローカルのみ（`AUTH_PROVIDER=cognito` では、使えない。最初のユーザーは、手元で `pnpm initial-user` を 1 回だけ実行して作る。commands.md）。初回のみ。初回のログイン後に、ヘッダーの「パスワードの変更」から、自分でパスワードを変更する（最初のユーザーは、変更を強制しない。2 人目以降の、管理者が決めたパスワードは、本人が最初のログインで変更する。D-45）。秘密情報として扱い、リポジトリ・ログに残さない | security.md |

起動時のログに、警告（「開発用 API が有効です」「既定のロール…で動作しています」）が出ていないことを確認する。

## 2. 起動・停止（ローカル実行）

- 起動: `pnpm dev:backend`（バックエンド）、`pnpm dev:frontend`（画面）。手順は [commands.md](../00_project/commands.md)
- 停止: `SIGINT`・`SIGTERM`（Ctrl+C）で、未保存のデータを書き出してから終了する。書き出しに失敗した場合は、ログに記録し、終了コード 1 で終了する
- 起動に失敗した場合: ログのエラーを確認する。データファイルが読めない場合は、[backup-restore.md](./backup-restore.md) の「データファイルが読み込めないとき」

## 3. ログの見方

構造化ログ（JSON。1行1イベント）を標準出力へ出す（AWS では、CloudWatch Logs に入る。見方は 7.6）。主な項目: `time`・`level`・`message`・`requestId`・`userId`・`equipmentId`。パスワード・トークンなどの秘密情報は、値がマスクされる。

| 事象 | ログのメッセージ・`event` | 対応 |
|------|----------------------------|------|
| ログインの成功・失敗・制限・ログアウト | `auth.login.succeeded`・`auth.login.failed`・`auth.login.locked`・`auth.logout`・`auth.refresh.failed` | 失敗が続く接続元・ユーザーIDを確認する（不正なログインの試行） |
| 想定外のエラー（バグ・データの不整合） | `想定外のエラーが発生しました`（`errorName`・`errorMessage`・`errorCause`・`errorStack`・`path`） | 原因の調査。利用者への応答には、内部情報を含めない |
| 取り込みの失敗 | `ファイルの取り込みに失敗しました`・`ファイルを読めませんでした`・`ファイルの一覧の取得に失敗しました`（`sourceId`・`fileId`） | ファイルサーバーの接続・ファイルの形式を確認する。画面の取り込みログ（取り込み設定）にも記録される |
| ジョブの失敗・タイムアウト | `ジョブの実行に失敗しました`（`jobId`・`errorName`） | `OperationTimeoutError` は、外部通信が応答しなかった（既定: 通信30秒・ジョブ10分） |
| ジョブの Lambda（EventBridge）の実行・重複 | `ジョブを終了しました`（`jobId`・`outcome`: `EXECUTED` または `SKIPPED`・`durationMs`）・`前回の実行が続いているため、ジョブを実行しません`・`ジョブのロックを解放できませんでした`（警告） | `SKIPPED` が続くときは、前回の実行が、間隔より長くかかっている（実行時間を確認する）。失敗は `ジョブの実行に失敗しました`。ジョブのログは、ジョブの Lambda のロググループ（関数名は、スタックの出力 `JobFunctionName`）。ADR-0011 |
| 設備の評価の失敗 | `設備の評価に失敗しました`（`equipmentId`。状態の変化の処理の失敗は、`viewpointId`・`stage`〔`NOTIFICATION`＝通知・`FEDERATION`＝連携・`RECORD`＝記録〕も） | その設備の保存データ・判断基準を確認する。ほかの設備の評価は続く。通知・連携・記録の失敗は、変化を記録せず、次の評価で再試行する（記録の前に済んだ通知・連携は、重複しうる）。「評価を実行しました」に、`statusChanges`・`notificationsCreated` がある |
| データファイルの書き込みの失敗 | `データファイルの書き込みに失敗しました。再び書き込みます` | ディスクの空き容量・権限を確認する（メモリ上の変更は保持され、再試行される） |

## 4. 異常の通知への対応（HITL）

- 観点のステータスが「注意」「異常」に変わると、通知が作られる（正常が 15 分以上続いたあとの悪化、または、同じ出来事の中で重くなるとき。改善・「不明」は通知しない。ダッシュボードのヘッダー・通知の画面。Web Push は、購読した端末）
- **データ取得の停止**: 新しいデータが、取得間隔×3（既定）を超えて届かない場合、「データ取得停止」の通知が作られる（暫定仕様。`INGESTION_STOP_NOTIFICATION_ENABLED` で無効にできる）。ロボット・センサーの電源・通信・ファイルの出力を確認する
- **データ取得失敗**: ファイルサーバーに接続できない場合と、ファイル単位の失敗（読み取り不可・形式違い・大きすぎる。既定で通知。`INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED`）の通知。同じ失敗（種類・設備・理由）が続く間は、再通知しない（回復して、再び失敗したとき、新しい設備・理由の失敗のときに、通知する）。接続先・認証情報の設定（取り込み設定）と、ファイルサーバーを確認する
- 画面の判断基準を変更すると、全員の評価・通知に反映される。変更履歴（変更履歴の画面）で、いつ・誰が変更したかを確認できる

## 5. 定期作業（目安）

| 作業 | 頻度 | 内容 |
|------|------|------|
| バックアップ | 日次 | [backup-restore.md](./backup-restore.md) |
| 復元の試験 | 月次 | 同上 |
| ログ・通知の確認 | 随時 | 上記 3・4 |
| 依存パッケージの更新・脆弱性の確認 | 随時 | Dependabot alerts（自動の検知・通知）。`pnpm audit` は、補助（決定。[ADR-0021](../10_design/adr/0021-nonfunctional-ops-doc-rules.md)） |

## 6. 配信（画面）の前提

画面は、ブラウザの History API でルーティングする SPA で、静的配信（S3 + CloudFront。ADR-0006）。運用で、気をつけること:

- **キャッシュ**: 内容が変わらず、再配置されないファイルは、`Cache-Control` が付き直らない（内容が変わった時点で付く。`index.html` は、毎回、再配置される）。古い画面を開いたままの利用者へは、画面が、検出して、再読み込みを案内する（7.6）
- **CSP**: 画面に、外部の資源（フォント・画像・外部の API）やインラインのスクリプトを加えるときは、**CSP（`infra/lib/content-security-policy.ts`）も変える**（変えないと、画面が動かない）。確認: 手元で `pnpm test:csp`（本番ビルドの画面に、同じ CSP を付けて、主な画面を一巡し、違反が出ないこと。`pnpm test:e2e` と同時に実行しない）。AWS では、`pnpm test:smoke`（`smoke-04-delivery-headers.ts`。応答ヘッダー・Cache-Control・ログイン〜ダッシュボードの違反なし）と、ブラウザの開発者ツールのコンソールに、CSP の違反が出ないこと。違反が出た場合は、コンソールの違反の内容（ディレクティブ・ブロックされた URL）から、`content-security-policy.ts` を直して、再デプロイする

### 6.1 関数の URL への直接の呼び出しの防止（ADR-0010 の追記）

CloudFront を経由しない、関数の URL への直接の呼び出しは、403 で拒否する（設計は、ADR-0010 の追記と [security-design.md](../10_design/architecture/security-design.md)）。

- **デプロイの直後**: CloudFront の設定が、全エッジに行き渡るまでの数分間、Lambda が先に新しくなると、画面・API が、403 になることがある（秘密のヘッダーが、まだ付かないため）。数分待って、確認する。続く場合は、下の「うまくいかないとき」

**秘密の扱いの制約（値を変えるときの前提。更新の手順は、未整備）**

- 秘密の値は、2 か所にある。CloudFront のオリジンのヘッダー（デプロイで、Secrets Manager の値が反映される）と、API の Lambda（コールドスタートの 1 回だけ、Secrets Manager から読む。以後、値を変えても、ウォームな実行環境は、古い値のまま）。2 か所の値が食い違う間は、CloudFront 経由の呼び出しも 403 になる
- 起動時の設定の検査: `CLIENT_IP_HEADER` は、`ORIGIN_VERIFY_SECRET` か `ORIGIN_VERIFY_ARN` と一緒でないと、起動しない。Lambda は、`TRUSTED_PROXY_HOPS` が 0 以外だと、起動しない。API の Lambda の環境変数を、コンソールで手動で変えていると、起動に失敗する（デプロイで、IaC の値に戻る）
- **秘密の値を更新（ローテーション）する手順は、まだ書かない**。CloudFormation が、秘密の値の変更だけで、CloudFront の設定を更新するか、更新の途中で 403 になる時間があるかは、AWS で未確認のため。誤った手順は、API が全面的に 403 になる。開発サイトで確認してから、別の Issue で整備する

**確認の手順（ユーザーが実行する。開発サイト。AWS の認証は、手元のプロファイルを使う。値・URL・ARN を、リポジトリ・Issue に書かない）**

1. 関数の URL を取る: `aws lambda get-function-url-config --function-name <ApiFunctionName> --query FunctionUrl --output text`（`ApiFunctionName` は、`SfmEvaluation` の出力）
2. **直接の呼び出しが、403 になる**: `curl -i <関数の URL>health`（`HTTP/… 403`・本文なし）
3. **偽装が、効かない**: `curl -i -X POST <関数の URL>api/v1/auth/login -H "content-type: application/json" -H "x-sfm-viewer-ip: 203.0.113.9" -d '{"userId":"dummy","password":"dummy"}'` を、**7 回以上**、IP の値を変えながら実行する。**すべて 403**（401・429 にならない。ログインの処理に、届いていない）
4. **CloudFront 経由が、動く**: `curl -i https://<サイトの URL>/health` が 200。画面で、ログイン → ダッシュボードの表示ができる。`pnpm test:smoke`（手動実行）が成功する

**うまくいかないとき**

- 4. が 403 のまま（数分待っても）: CloudFront の設定が、反映されていない可能性。`aws cloudfront get-distribution --id <DistributionId> --query Distribution.Status` が `Deployed` か確認する。API の Lambda のログ（7.6）に、「オリジンの検証に失敗したため、呼び出しを拒否しました」が出ていれば、ヘッダーが、届いていない（または、値が違う）
- Lambda が起動しない（5xx）: ログに、「オリジンの秘密を、Secrets Manager から読めませんでした（<エラーの種類>）」が出ていれば、API の Lambda の権限（`secretsmanager:GetSecretValue`）・秘密の ARN・リージョンを確認する。「オリジンの秘密の値が正しくありません」は、秘密が、英数字 32〜128 文字でない（手動で書き換えた場合）
- 緊急で、検証を止めたいとき: 前の版を、デプロイする（7.3）。環境変数での無効化は、設けていない（本番で、黙って無効になることを防ぐため）

## 7. 評価環境（AWS）のデプロイ・ロールバック・初期化・障害時の確認

現在の評価環境は、**開発サイト**（8 章）。本番サイトは 9 章。

顧客評価環境（サーバーレス構成。ADR-0006）の最小の運用手順。環境の作り方（初回の設定・bootstrap・OIDC のロール）は [commands.md](../00_project/commands.md) の「評価環境（IaC）」。

### 7.1 構成（スタック）

| スタック | 中身 | 備考 |
|----------|------|------|
| `SfmData` | DynamoDB のテーブル 2 つ・Cognito のユーザープール | 状態を持つ。削除の保護あり。評価環境の更新・削除では、消えない |
| `SfmEvaluation` | 画面（S3 + CloudFront）・API（Lambda の関数の URL）・ログ | 状態を持たない。何度でも作り直せる。出力: `SiteUrl`・`DistributionId`・`ApiFunctionName`・`JobFunctionName`・`DemoFeedUrl`（開発サイトだけ。デモ用の HTTP 配信の URL。ADR-0025） |
| `SfmFileServer` | 自前のファイルサーバー（S3 のバケット・Lambda の Function URL。ADR-0027） | 評価環境とは別（作り直しても、URL・ファイルが変わらない）。出力: `HostedFileServerUrl`・`HostedFileServerBucketName`・`HostedFileServerFunctionName`。設定・確認は 8.11 |
| `SfmGithubOidc` | GitHub Actions 用のロール | 初回に 1 回だけ作る |

`deploy` は、`SfmData`・`SfmFileServer` → `SfmEvaluation` の順に更新する（Lambda が、`SfmData` の出力を使うため。**`SfmEvaluation` は、画面から置くファイルの保管先として、`SfmFileServer` のバケットを参照する**。`SfmFileServer` は、ほかのスタックに依存しない。評価環境を削除しても、`SfmFileServer` は残る。`SfmFileServer` を削除するときは、先に評価環境を削除する）。

### 7.2 デプロイ

1. 変更が、PR の CI（`ci.yml`）を通り、レビューを受けて、`develop` にマージされていることを確認する
2. データの構造に関わる変更（`SfmData`・テーブルのキー・インデックス）を含む場合は、先に、DynamoDB のオンデマンドバックアップを取る（[backup-restore.md](./backup-restore.md)）
3. GitHub の Actions → 「Deploy development」→ Run workflow（ブランチ: `develop`。PR の前の動作確認では、`feature/*` などを選べる。8.3）。画面のビルド（`pnpm build`）のあと、`cdk deploy --all` が動く。実行中のデプロイは、止めない（CloudFormation の更新が、途中で止まるため）
4. 確認: ワークフローのログの `SiteUrl` を開く。`<SiteUrl>/health` が `{"status":"ok",…}` を返す。ログインできる。API のログに、起動時の警告（1 章）が出ていない（7.6）
   - デプロイ後の確認は、**自動では行わない**（デプロイは `push` で起動し、CI の完了を待たない設計。確認は人が行う。ADR-0021）
   - 開発サイトは、必要に応じて、手元で `pnpm test:smoke`（流れの確認。デモデータへ書き込む）を実行する（手順は [commands.md](../00_project/commands.md) の「サーバーレス環境のスモークテスト」）
   - **本番は、`pnpm test:smoke smoke-04` だけ**（読み取りのみ。引数なしの全件は、本番では実行しない。8.9）。設備が未登録の本番では、`smoke-04` の 3 つ目（ダッシュボード）が失敗する（8.9 の「本番サイトの確認の注意」）

手元から行う場合（検証用）と、差分の確認は、[commands.md](../00_project/commands.md) の「評価環境（IaC）」。

### 7.3 ロールバック

| 状況 | 対応 |
|------|------|
| **デプロイが失敗した**（ワークフローが失敗） | CloudFormation が、直前の状態へ自動で戻す。AWS のコンソール（CloudFormation）で、スタックの状態が `UPDATE_ROLLBACK_COMPLETE` であることを確認する。`UPDATE_ROLLBACK_FAILED` の場合は、失敗したリソースの原因を直し、`aws cloudformation continue-update-rollback --stack-name <スタック名>` を実行する。原因を直してから、7.2 を再実行する |
| **デプロイは成功したが、不具合がある** | 不具合の原因のコミットを、`git revert` で取り消す PR を作り、`develop` にマージして、7.2 を実行する（前の版が、コードから、再び作られる）。急ぐ場合は、手元で、前の正常なコミットをチェックアウトし、`pnpm build` → `pnpm --filter @smart-farm/infra run deploy`（`AWS_PROFILE` を指定）で戻し、あとで、Git にも反映する（revert の PR） |

- **戻すと判断する基準**: `/health` が応答しない、ログインできない、想定外のエラー（3 章）が続く、のいずれか。軽微な不具合は、戻さず、修正して前に進める
- **未確認**: 失敗時の自動ロールバック、`git revert` の PR 経由のロールバックは、実機では確認していない
- **ロールバックで戻らないもの**: `SfmData` のデータ（観測値・設定・ユーザー）。Cognito のユーザーの追加・パスワードの変更。データを前の時点に戻すときは、[backup-restore.md](./backup-restore.md)
- **ログの保持期間を絞る変更より前の版へ戻す場合の注意**: 画面の配置の補助の Lambda の旧いロググループ（`/aws/lambda/` で始まり `CustomCDKBucketDeployment` を含む名前）が残っていると、旧い版の IaC が、同じ名前のグループを作ろうとして失敗する見込み（失敗すれば、CloudFormation が、自動で元に戻す）。先に、そのグループを削除する（デプロイのときのログだけが入っている。[backup-restore.md](./backup-restore.md)）。今後の版どうしの切り戻しでは、起きない
- 画面だけの不具合でも、ロールバックは、スタック全体の更新になる（画面・API は、同時に更新される）

### 7.4 初期ユーザーの作成

評価環境（`AUTH_PROVIDER=cognito`）の最初のユーザー（管理者）は、**ユーザーが、手元で、1 回だけ**作る。手順は、[commands.md](../00_project/commands.md) の「最初のユーザー（Cognito）」。要点:

- `SfmData` の出力（`UserPoolId`・`UserPoolClientId`・`ObservationsTableName`・`MainTableName`）を、環境変数に入れ、`pnpm initial-user` を実行する
- ユーザーが 1 人でもいれば、何もしない（既存のユーザーを上書きしない）
- 実行したら、`INITIAL_USER_*`（特にパスワード）を、すべて消す。初回のログイン後に、ヘッダーの「パスワードの変更」から、パスワードを変更する（最初のユーザーは、変更を強制しない）
- 2 人目以降は、画面の「ユーザー」で作る。**管理者は、2 名以上にする**（管理者が 1 人だけで、パスワードを忘れると、アプリからは復旧できず、AWS の管理者の操作が要る。決定。[ADR-0020](../10_design/adr/0020-authentication-rules.md)）。忘れたときは、管理者が再設定する

### 7.5 データの初期化

- **評価環境のデータを、すべて消して、空から作り直す**（ユーザーを含む。**元に戻せない**。**評価環境は、削除から再作成の完了まで、使えない**）。実行の前に、必要なら、オンデマンドバックアップを取る（[backup-restore.md](./backup-restore.md)）。手順の詳細は、[commands.md](../00_project/commands.md) の「削除と再作成」の「データ（DynamoDB のテーブル）の削除」:
  1. 削除前の値（テーブル名・ユーザープールの ID・`SiteUrl`）を控える
  2. **評価環境（`SfmEvaluation`）を、先に削除する**（`pnpm build` → `pnpm --filter @smart-farm/infra run destroy`。約 10 分。`SfmData` の出力を参照しているため、先に削除しないと、`SfmData` を削除できない）
  3. データのスタック（`SfmData`）を削除する（スタックの削除の保護を無効にして `destroy:data`）。テーブル・ユーザープールは、残る（RETAIN）
  4. テーブルを削除する（削除の保護を無効にして `delete-table`）
  5. Cognito のユーザープールを削除する（コンソールで、削除の保護を無効にして削除）
  6. 再作成する（GitHub Actions の「Deploy development」。**`SiteUrl` は、新しくなる**）。新しいテーブル名・ユーザープールの ID・`SiteUrl` を、控える
  7. 最初のユーザーを作る（7.4）
  8. デモデータを投入する（`pnpm demo-data seed`）。取り込み（JB-01）は、そのまま動く。デモの取り込みを HTTP の配信に向けるときは、続けて `pnpm demo-data use-http-feed`（下の「デモ用の HTTP 配信」。ADR-0025）
- **デモデータの投入・リセット**（ユーザーを残して、データだけを作り直す）: 手元で、`pnpm demo-data` を実行する（[commands.md](../00_project/commands.md) の「デモデータの投入とリセット」。ADR-0012）。本番の組み立て（`APP_MODE=production`）は、`SEED_MODE`・開発用 API を使えないため、別の入口とした。
  - `pnpm demo-data seed`: デモの設備・直近 3 日分の合成データ・評価を投入する。設備がすでにあれば、何もしない
  - `pnpm demo-data reset`: **何も消さず**、消す対象のテーブル名と件数を示す。`pnpm demo-data reset --yes` で、ユーザー・ログインの試行回数の記録・ジョブのロック以外の全データを消す（`--confirm-table <Main テーブル名>` を付けると、環境変数の指す先と名前が違えば、何も消さずに失敗する。取り違えの防止。任意。**元に戻せない**。必要なら、先に、オンデマンドバックアップを取る。[backup-restore.md](./backup-restore.md)）
  - `pnpm demo-data use-http-feed --url <DemoFeedUrl の値>`（または環境変数 `DEMO_FEED_URL`。`seed` にも `--url` を付けられる）: **取り込みを、デモ用の HTTP 配信に向ける**（ADR-0025）。取り込み元（ロボット・環境センサー）の接続と、デモの設備ごとの接続（ADR-0026）を、HTTP（認証なし）にし、デモの設備（`ROBOT-01`・`SENSOR-01`）にファイルのパスを設定する。何度実行しても同じ。デモの設備がなければ、先に `seed`。URL（スタックの出力 `DemoFeedUrl`）は、チャット・Issue・PR に貼らない。実行後、SC-11 の設備ごとの「接続テスト」と「即時取得」で、確認する（Function URL が `HEAD` に `Last-Modified` つきで応答することは、実際の環境で、未確認）。接続方式は HTTP の 1 つだけ（ADR-0025）。ローカルのデモは、`pnpm dev:demo-feed`（commands.md）
  - 消したあとは、`seed` で投入し直す。評価の直前に、`reset --yes` → `seed` で、最新の状態にできる
  - 投入したデータの鮮度は、**取り込み（JB-01）が、デモ用の HTTP 配信（ADR-0025）から、定期に取得する**ことで保つ。配信は、リクエストごとに、現在の時刻の直近 4 区間のデータを返す。**`reset` は、設備と取り込みの設定（接続）も消す**ため、`reset` のあとは、`seed` と `use-http-feed` を、続けて実行する（`DEMO_FEED_URL` を指定すれば、`seed` だけで、同じことをする）。設備がない間に取り込みが走ると、その区間のファイルは、設備が見つからないとして棄却され、取り込み済みの扱いになる
  - 取り込みを止めたいとき（デモを使わない期間）: ロボット・環境センサーの「接続設定」で、「自動取り込みを有効にする」を外す（配信の Lambda は、リクエストがなければ動かず、費用は、かからない）

### 7.6 障害時の確認（ログの見方）

1. **画面が開くか**: `SiteUrl`。開かない場合は、CloudFront（`DistributionId`）の状態と、`SfmEvaluation` のスタックの状態（CloudFormation）を確認する
2. **API が動くか**: `<SiteUrl>/health`。応答しない・5xx の場合は、次の API のログを見る
3. **API のログ**（CloudWatch Logs。保持期間 30 日）:
   - ロググループの名前: `aws lambda get-function-configuration --function-name <ApiFunctionName> --query LoggingConfig.LogGroup --output text`（`ApiFunctionName` は、`SfmEvaluation` の出力）。コンソールでは、Lambda → API の関数 → モニタリング → CloudWatch のログを表示
   - CloudWatch の Logs Insights で、そのロググループを選び、期間を指定して、次のようなクエリで探す（ログは、1 行 1 イベントの JSON で、項目は、そのまま使える。形式は 3 章）

   ```
   # 想定外のエラー・警告（新しい順）
   fields @timestamp, level, message, path, errorName, errorMessage, requestId
   | filter level = "error" or level = "warn"
   | sort @timestamp desc
   | limit 50

   # 変更履歴の記録の失敗（操作は成功しているが、変更履歴が欠けている。ADR-0035）
   fields @timestamp, operation, targetType, targetId, errorMessage
   | filter message like /変更履歴の記録に失敗しました/
   | sort @timestamp desc

   # ログインの失敗・制限（接続元ごとの件数）
   fields @timestamp, event, userId, clientKey
   | filter event = "auth.login.failed" or event = "auth.login.locked"
   | stats count() by clientKey, event
   ```
4. 症状ごとの見方:

| 症状 | 確認すること |
|------|--------------|
| ログインできない | `auth.login.failed`・`auth.login.locked`（3 章）。Cognito のユーザーが存在するか（AWS のコンソール） |
| API が遅い・タイムアウトする | Lambda のタイムアウトは 29 秒（CloudFront の上限 30 秒の内側）。ログの `OperationTimeoutError`。DynamoDB の調整（スロットリング）のエラー |
| 長時間アクセスがないあと、最初のログイン・画面の表示が遅い | Lambda のコールドスタート（許容している。NFR-3.4 は、コールドスタートなら 6 秒以内）。毎回遅い場合は、Logs Insights（7.7）で、Init Duration と実行時間を確認する |
| デプロイの直後から、おかしい | 7.3 のロールバック |
| ログのスタックトレース（`errorStack` など）の行・桁を、元のソースの位置で読みたい | Lambda は、ソースマップ（`index.js.map`）を同梱し、環境変数 `NODE_OPTIONS=--enable-source-maps` で、スタックを元のソースの位置に読み替えて出す。コールドスタートが目に見えて遅くなった場合は、7.7 の `Init Duration` を前後で比べ、`infra/lib/bundle-lambda.ts` の `SOURCE_MAP_ENVIRONMENT` を外して再デプロイすれば戻せる（マップは残る）。影響は未計測 |
| ステータスコードの定義が欠けている（初回のデプロイ直後の投入が途中で失敗したなど） | 初期の定義は、定義が 1 件もないときだけ投入される。欠けた定義は、判断基準の編集の画面の中のステータスコードの欄から登録する |
| 特定の画面だけ（例: 設定 > 取り込み・ステータスコード）が、「新しい版に更新されました。画面を再読み込みしてください」（または、「画面を表示できませんでした」）になる。ほかの画面は、開く | **デプロイのあとに、古い画面（古い `index.html`・バンドル）を使い続けている**。ブラウザのコンソールに `Failed to fetch dynamically imported module: …/assets/<画面>-<ハッシュ>.js`（その URL が 403）が出る。デプロイで、古い画面の部品が削除されるため。画面の「再読み込み」で直る（`index.html` を `no-cache` にしたため〔6 章〕、再読み込みで、新しい版になる）。直らなければ、強制再読み込み（`Ctrl + Shift + R`）、サイトの閲覧データの削除、iPhone のホーム画面のアプリは、完全に終了して、開き直す。画面は、この失敗を検出して、1 回だけ、自動で再読み込みする |

**ジョブの Lambda の失敗のアラーム**（CloudWatch アラーム。通知は付けない）: 取り込み・評価・連携・通知の配信のジョブ（`JobFunctionName`）が止まっていないかを、コンソールで見る。CloudWatch → アラーム → すべてのアラームで、`SfmEvaluation`（本番は `SfmProductionEvaluation`）の、次の 2 件の状態を確認する。

| アラーム（論理 ID の接頭辞） | 見るもの | ALARM になる条件 |
|---|---|---|
| `JobErrorsAlarm` | Lambda の `Errors`（例外・時間切れ） | 5 分の合計が 1 以上 |
| `JobThrottlesAlarm` | Lambda の `Throttles`（同時実行の上限による起動の拒否） | 5 分の合計が 1 以上 |

- ALARM のときは、上の 3（ジョブは `JobFunctionName` のロググループ）で、失敗の時刻のログ（`level` が `error`）を探す。データのない期間は、正常（OK）として扱う。**通知は来ない**ため、画面の「データが古い」とあわせて、定期作業（5 章）の確認の機会に見る
- 費用: アラームの標準解像度の単価は、AWS の公式の料金ページで、US East で 1 アラーム 月 0.10 ドル（無料枠は 10 アラーム）。東京リージョンの単価は未確認。1 サイト 2 件、開発・本番で 4 件、1 ドル 150 円なら月 約 60 円以内の見込み（無料枠を前提にしない。**仮定。実測は未確認**）

- 障害時の連絡先・エスカレーション（運用体制）: 利用者 → システムの管理者（受注者）→ 運用・保守の担当（受注者）。**連絡先は、リポジトリの外で管理する**（公開のため。決定。[ADR-0021](../10_design/adr/0021-nonfunctional-ops-doc-rules.md)）

### 7.7 性能の確認（Lambda の起動時間・実行時間）

画面の操作の時間は、`pnpm test:smoke`（commands.md）で測る。**Lambda 側**の、実行時間と、起動の時間（コールドスタートの Init Duration）は、CloudWatch Logs の Logs Insights で、API・ジョブの Lambda のロググループ（7.6 の 3。ジョブは `JobFunctionName`）に、次のクエリを実行して見る（Lambda が出す `REPORT` 行を使う）。

```
# 実行時間と起動の時間（期間を指定する。1 時間ごと）
filter @type = "REPORT"
| stats count() as invocations, count(@initDuration) as coldStarts,
        avg(@initDuration) as avgInitMs, max(@initDuration) as maxInitMs,
        avg(@duration) as avgDurationMs, pct(@duration, 95) as p95DurationMs, max(@duration) as maxDurationMs,
        max(@maxMemoryUsed / 1000 / 1000) as maxMemoryUsedMB
  by bin(1h)

# コールドスタートだけ（起動の時間の長い順）
filter @type = "REPORT" and ispresent(@initDuration)
| fields @timestamp, @initDuration, @duration, @maxMemoryUsed / 1000 / 1000 as memoryUsedMB
| sort @initDuration desc
| limit 20
```

- 見方: `maxDurationMs` は、Lambda のタイムアウト（API は 29 秒、ジョブは 300 秒。7.6）に対する余裕を見る。`maxMemoryUsedMB` は、設定したメモリ（1024 MB）に対する余裕を見る。`@initDuration` は、コールドスタートのときだけ出る
- 画面の初期表示の許容時間（NFR-3.4）は、**通常は 3 秒以内。長時間アクセスがなく、サーバー（Lambda）が停止したあとの最初の表示（コールドスタート）は、6 秒以内を許容する**。通常の表示が 3 秒を超える場合や、コールドスタートが 6 秒を超える場合は、メモリの設定・処理の分割・キャッシュなどで対応する（対応は別の Issue にする）。コールドスタートの対策（初期化の前倒し・メモリ増・温め・プロビジョンド同時実行）は、費用対効果が薄いため、していない（見直しの条件は、ADR-0021 の更新メモ）

## 8. 開発サイトと本番サイト（評価環境の運用方針）

決定の記録は、[ADR-0013](../10_design/adr/0013-environments-and-access-control.md)。

### 8.2 アクセス制御

- **ログインは、必須**。多要素認証は、設けない。初期ユーザーは、システムの構築時に、**管理者のロールで**作る（7.4）。2 人目以降は、管理者が、画面で作る
- **ロールは、管理者・一般の 2 種類**: 管理者は、すべての操作ができる。一般は、**管理者が割り当てた設備の閲覧・手動入力・自身のユーザー情報の編集**に限る。操作ごとの可否は、ADR-0013 の表。実データを扱う間は、一般ユーザーを登録しない。一般ユーザーを登録したら、管理者が、設備管理のハウスの行の「閲覧の割り当て」で、そのハウスを閲覧できる一般ユーザーを選ぶ（割り当てがないと、何も閲覧できない）

### 8.3 更新の方針

- **開発サイト**: `develop` の更新で、**自動デプロイ**する（`develop` への push で、Actions の「Deploy development」が始まる。7.2）。手動実行も残す。**PR の前の動作確認のために、`develop` 以外のブランチも、デプロイできる**: Environment `development` が許可するブランチは、`develop`・`feature/*`・`release/*`・`hotfix/*`。Actions の「Use workflow from」で、確認したいブランチを選ぶ（`gh workflow run deploy-development.yml --ref <ブランチ>` でも可）。**開発サイトは 1 つ**で、デプロイしたブランチの内容に置き換わる（IaC・DynamoDB・Cognito の変更も、そのまま入る）。確認のあとは、`develop` をデプロイして、戻す。**別のブランチを確認している間は、`develop` にマージしない**（マージすると、自動デプロイで、確認中の内容が `develop` の内容に置き換わる。再デプロイで戻せる。仕組みでは防がない）。選んだブランチに、`deploy-development.yml` が要る（`develop` を取り込む）。**確認の間に `develop` が更新されると、自動デプロイで上書きされる**（上書きを避ける仕組みは、ない。上の「別のブランチを確認している間は、`develop` にマージしない」を守る）
- **本番サイト**: `main` の更新で、自動デプロイする。デプロイできるブランチは `main` だけで、**承認者による承認を必須にする**（自己承認を許可。`main` への push で、「Deploy production」が始まり、承認を待つ。手動実行も使える。9 章）
- 評価する人への告知は、しない

### 8.6 Web Push の実配信の設定と、実機での確認（ユーザーが実行）

開発サイトで、Web Push を、実際の端末へ届ける設定と、確認の手順（ADR-0019 の D-36）。**AWS の操作・GitHub の設定・実機の操作は、ユーザーが行う。** 鍵の値は、チャット・Issue・PR・ログ・コミットに、書かない。

**前提**: 開発サイトに、`develop`（Web Push の配信の変更を含む）がデプロイされている。AWS のコマンドを使う PowerShell で、プロファイルとリージョンを設定する（`$env:AWS_PROFILE = '<プロファイル名>'`・`$env:AWS_DEFAULT_REGION = 'ap-northeast-1'`。リージョンを指定しないと、`You must specify a region` で失敗する）。`aws sts get-caller-identity` で、対象が大学のアカウントであることを確認する。端末は、PC・Android の Chrome・Edge、または、iPhone・iPad（iOS・iPadOS 16.4 以降。**ホーム画面に追加したウェブアプリ**として開く。Safari のタブのままでは、Web Push は使えない。ADR-0019 の D-41）。HTTPS で開く（開発サイトは、HTTPS）。

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| A（鍵の生成） | 手元の PowerShell で、**まず、リポジトリの外の一時のディレクトリへ移る**（`Set-Location $env:TEMP`。リポジトリの中に作ると、誤ってコミットする恐れがある）。次を実行する（Node.js 24 以上。依存の追加は不要）。**秘密鍵は、画面に出さず、一時のファイル（`vapid-private.txt`）に書く**。公開鍵だけが、画面に出る。`node -e "const c=require('node:crypto');const e=c.createECDH('prime256v1');e.generateKeys();require('node:fs').writeFileSync('vapid-private.txt',e.getPrivateKey('base64url'));console.log(e.getPublicKey('base64url'))"` | 公開鍵（87 文字の base64url）が、1 行、表示される。`vapid-private.txt` ができる（43 文字） |
| B（秘密鍵の登録） | 前提の、プロファイル・リージョンの設定を済ませてから、10.2 の例のとおり、`aws ssm put-parameter --name /sfm/development/web-push/vapid-private-key --type SecureString --tier Standard --overwrite --value file://vapid-private.txt` を実行する。同じディレクトリ（`$env:TEMP`）で実行する。**登録したら、すぐに、`Remove-Item vapid-private.txt` で削除する**（鍵の値を、画面・チャット・Issue・PR に貼らない） | 登録に成功する。`aws ssm get-parameter --name /sfm/development/web-push/vapid-private-key --query "Parameter.LastModifiedDate"`（**`--with-decryption` を付けない**）で、更新日時が返る |
| C（公開鍵・連絡先の設定とデプロイ） | GitHub の Environment「development」の変数に、`SFM_WEB_PUSH_PUBLIC_KEY`（手順 A の公開鍵）と `SFM_WEB_PUSH_SUBJECT`（開発サイトの URL。`https://` で始まる。個人のメールアドレスは使わない）を、**2 つとも**設定する。Actions の「Deploy development」を実行する | デプロイが成功する。API・ジョブの Lambda の環境変数に、`WEB_PUSH_DELIVERY=vapid`・公開鍵・連絡先が入る（2 つのうち片方だけを設定すると、デプロイの synth で、エラーになる）。確認（任意）: ジョブの関数の名前は、ワークフローのログの出力 `JobFunctionName`、または、`aws lambda list-functions --query "Functions[?starts_with(FunctionName,'SfmEvaluation')].FunctionName"` の、`JobFunction` を含むもの。`$job = '実際の関数の名前'` としてから、`aws lambda get-function-configuration --function-name $job --query "Environment.Variables.[WEB_PUSH_DELIVERY,WEB_PUSH_SUBJECT]"` を実行し、`vapid` と連絡先が返る（**名前は、引用符で囲んで入力する。`<` `>` は、入力しない**） |
| D（有効化） | 実機で、開発サイトにログインし、ヘッダーのユーザーメニューの「通知の設定」を開く。「有効にする」を押し、ブラウザの通知の許可を「許可」する | 状態が「有効」になる（この端末の購読と、暗号鍵が、サーバーに登録される） |
| E（受信） | 通知を起こす。例: 手動入力（SC-06）で、設備「環境センサー1」・種別「環境」・計測日時「現在」・温度 40・湿度 60・照度 30000・CO2 900 を保存する（温度が、異常の値）。手動入力のあとの評価は、定期のジョブ（JB-02）が行うため、**通知まで、最大 5〜6 分**かかる。さらに、配信のジョブ（JB-04）が、1 分ごとに配信する（**合計で、最大 6〜7 分**）。または、取り込み設定（SC-11）で、ファイルサーバーの接続を失敗させ、「即時取得」を押す（こちらは、すぐに通知が作られ、最大 1〜2 分） | 端末に、通知（見出し「状態の悪化」または「データ取得失敗」と、メッセージ）が、表示される（画面を開いていなくても）。通知を選ぶと、通知の画面（SC-05）が開く |
| F（解除） | 「通知の設定」で、「解除する」を押す。もう一度、通知を起こす | 端末に、通知は届かない（画面内の通知には、残る） |
| G（購読の更新・失効の模擬） | 手順 D で有効にした端末（PC の Chrome・Edge）で、開発者ツール（F12）の「Application」→「Service workers」を開き、`sw.js` の行の「Source」（または「inspect」）から、サービスワーカーのコンソールを開く。コンソールで `self.dispatchEvent(new ExtendableEvent('pushsubscriptionchange'))` を実行する（古い購読の情報は付かない模擬。ブラウザが実際に起こす更新・失効の確認は、手順 H）。続けて、開発者ツールの「Application」→「Cache storage」で、`sfm-push-resubscribe` に、`/push-resubscribe-pending` ができていることを確認する。その後、**サイトのタブを開き直す（再読み込み）**。ネットワークのタブで、`push-public-key`・`push-subscription`（PUT）の呼び出しを確認する | 印が作られ、タブを開き直すと、`GET /api/v1/push-public-key`（ログインなし）と、`PUT /api/v1/push-subscription`（204）が呼ばれて、印が消える。「通知の設定」の状態は「有効」のまま。手順 E の方法で通知を起こすと、届く |
| H（実際の更新・失効の確認） | 手順 D で有効にした端末を、そのまま使い続ける（PC・Android・iPhone・iPad ごと）。ブラウザが購読を更新・失効させる条件は、ブラウザ・OS ごとに異なり、**起こる時期は、決められない**（数日〜数週間かかる場合がある。起こらない場合もある）。通知が届かなくなった、または、「通知の設定」に「無効になりました」と出たときは、そのとき、(1) 直前にタブを開いていたか、(2) タブを開き直したあとに、手順 G と同じ呼び出し（`push-public-key`・`push-subscription` の PUT）があり、通知が届くようになったか、を確認する | 購読が更新・失効しても、タブを開き直すだけで、自動で再購読され、通知が届く。起こらなかった端末は、「起こらなかった」と記録する（確認できなかったものを、確認済みと書かない） |
| I（通知を選んだときの動き） | 手順 D で有効にした端末（PC の Chrome・Edge、Android、iPhone・iPad のホーム画面アプリ）で、**サービスワーカーが新しくなっていることを確認する**（サイトのタブ・ウィンドウを、すべて閉じて、開き直す。新しい動きに切り替わるのは、ブラウザがサービスワーカーを更新してから）。そのうえで、手順 E の方法で通知を起こし、次の 3 つを、それぞれ確認する。(1) サイトを、**通知の画面以外**（例: ダッシュボード）で開いたまま、届いた通知を選ぶ。(2) サイトを、**通知の画面**で開いたまま、届いた通知を選ぶ。(3) サイトのウィンドウ・タブを、**すべて閉じた状態**で、届いた通知を選ぶ。(1) では、ウィンドウの数・タブの数が増えないことを、(1)〜(3) の前後で見比べる。iPhone・iPad は、ホーム画面のアプリを、裏で開いたままにして、(1) を行う。**(1) では、そのウィンドウで入力途中の内容が失われうる**（承認済みの仕様。確認のため、入力途中の画面では行わない） | (1) 開いていたウィンドウが、通知の画面へ移動し、前面に出る（新しいウィンドウ・タブは増えない）。(2) 前面に出るだけで、新しいウィンドウ・タブは増えない。(3) 新しいウィンドウが開き、通知の画面が出る（ログインが要る場合は、ログイン後に、通知の画面へ進む）。移動できない端末では、前面に出るだけになる（その旨を記録する）。起こらない場合（通知を選ぶたびに、新しいウィンドウ・タブが増える）は、修正前と同じ動きで、機能としては使える（記録して、原因を別の作業として扱う） |

- **購読の更新・失効の自動の再購読**（手順 G・H。ADR-0019）: ブラウザが購読を更新・失効させると、サービスワーカーが再購読を試み、「再購読が必要」の印を残す。**サーバーへの登録は、次にログイン後の画面を開いたとき**に行う（サービスワーカーは、ログインのトークンを持てないため）。画面を開くまでは、通知が届かない場合がある（画面内の通知は、届く）。ログインしていない状態では、登録されない（ログインすると行われる）。古い宛先は、画面が解除する（解除できなかった古い購読は、配信が 404・410 で失敗したときに、自動で無効になる）。手順 G は、ハンドラの動作の確認で、ブラウザが実際に起こす更新・失効の確認は、手順 H
- **失敗したときの見方**: API の Lambda・ジョブの Lambda のログ（7.6）の `warn`「Web Push の配信に失敗しました」の `reason`（理由）を見る。`秘密鍵が設定されていません`: 手順 B（パスのとおりに登録したか。環境は `development`）。`秘密鍵を読み取れません`: IAM（`ssm:GetParameter`・暗号化の鍵の `kms:Decrypt`。10.3・10.4）。`HTTP 401・403`: 公開鍵と秘密鍵が、対になっていない（手順 A をやり直し、B・C を両方更新する）、連絡先が不正、または、購読が、別の公開鍵で作られている（各端末で、解除 → 有効化をやり直す）。`HTTP 400`: 購読の内容の不正。`HTTP 404・410`: 購読が無効（自動で破棄される。再度「有効にする」）。`HTTP 429・5xx`・`接続できません`: 一時的な失敗（1 分から倍々で、通知を作ってから 1 時間まで、再送される）。
- 手順 D より前に購読した端末は、暗号鍵を持たないため、**本文なし**で届く（既定の文言「新しい通知があります」）。「解除する」→「有効にする」で、本文つきになる。
- 鍵を作り直したとき（漏えいの疑いなど）は、手順 A〜C を、すべてやり直す。**公開鍵が変わると、既存の購読には、届かなくなる**（プッシュサービスが、HTTP 403 を返す）。各端末が、「解除する」→「有効にする」をやり直す。
- 費用: プッシュサービスへの送信は、無料。パラメータストアの標準のパラメータ・AWS 管理の暗号鍵は、無料。Lambda の実行時間の増加は、通知 1 件あたり数百 ms の見込みで、数円未満（**実測はしていない**）。
- **本番サイトの読み替え**（受信・解除〔手順 E・F〕は、設備の登録のあとに確認する）: 手順 A の鍵は、**本番用に新しく作る**（開発サイトと同じ値を使い回さない。10.2・security.md）。手順 B の秘密鍵のパスは `/sfm/production/web-push/vapid-private-key`（Lambda の権限は、環境ごとのパスの下だけ。10.1）。手順 C の変数は、Environment「production」の `SFM_WEB_PUSH_PUBLIC_KEY`・`SFM_WEB_PUSH_SUBJECT`（本番サイトの URL。**2 つとも**）で、デプロイは「Deploy production」（9.3）。手順 D は、本番サイトの URL で行う。手順 E は、手動入力で通知を起こすため、**本番に設備が登録されてから**行う（設備がないと、起こせない）
- **確認の結果は、その作業の Issue のコメントに記録する**（端末・OS・ブラウザの種類、期待どおりだったか、表示された文言）。実機で確認できなかった端末は、その旨を記録する（D-41 の確認事項）。

### 8.9 独自のサブドメインでの配信（ADR-0006 の追記。ユーザーが実行）

開発サイト・本番サイトを、独自のサブドメイン（HTTPS。最低の TLS は 1.2）で配信する手順。決定は [ADR-0006](../10_design/adr/0006-iac-cdk-and-same-origin-delivery.md)。**AWS の操作・GitHub の設定は、ユーザーが行う。ドメイン名・ホストゾーン名・アカウント ID・ゾーンの ID・ネームサーバーの名前は、リポジトリ・Issue・PR・チャットに書かない**（GitHub の Environment の変数にだけ設定する）。



**手順**（PowerShell。`<…>` は、置き換える。AWS のコマンドは、対象のアカウントのプロファイルを指定してから実行する）

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| A（ゾーンの作成。**1 回だけ**） | デプロイ先のアカウントで、サブドメイン用のホストゾーンを作る。`$env:AWS_PROFILE = '<プロファイル名>'`、`$zone = '<ゾーン>'`、`$created = aws route53 create-hosted-zone --name $zone --caller-reference "sfm-$(Get-Date -Format yyyyMMddHHmmss)" \| ConvertFrom-Json`、`$created.DelegationSet.NameServers`（4 つのネームサーバー。次の手順で使う。**どこにも貼らない**） | ゾーンが作られ、ネームサーバーが 4 つ出る。コンソールの Route 53 → ホストゾーンに、出る |
| B（委任。**1 回だけ**） | **親のドメインのホストゾーンがあるアカウント**の Route 53 で、そのホストゾーンに、レコードを作る。名前: ゾーンのうち、親のドメインより左の部分（例: `sfm`）。タイプ: **NS**。値: 手順 A の 4 つのネームサーバー（1 行に 1 つ）。TTL: 300 | レコードが作られる |
| C（委任の確認。**必ず、デプロイの前に**） | `nslookup -type=NS $zone 8.8.8.8`（反映に、数分かかることがある） | **手順 A の 4 つのネームサーバー**が、出る。出ない間は、先へ進まない（委任が効く前に、デプロイすると、証明書の DNS 検証が、待ち続けて、止まる） |
| C の補足（確認できないとき） | **`nslookup` で、手順 A の 4 つの名前が、出ないことがある**（DNS のキャッシュ・応答の形による。委任が効いていても、出ないことがある）。親のドメインの SOA に、独自名のネームサーバー（例: `ns1.…`。Route 53 の「独自名のネームサーバー」）が出ることもあり、**その名前だけでは、Route 53 かどうかを、判断できない**。出ない場合は、(1) 手順 B のレコード（名前・タイプ NS・値 4 つ）を、見直し、(2) 見直しても、同じなら、デプロイして、**証明書のスタックが、先へ進むか**で確認する（検証が通らなければ、`CREATE_IN_PROGRESS` のまま、止まる。止まったら、20 分で、手順 B・C に戻る） | 証明書のスタックが、数分〜十数分で、完了する |
| D（us-east-1 の bootstrap。**1 回だけ**） | `pnpm --filter @smart-farm/infra run bootstrap:certificate`（プロファイルを指定したまま） | `CDKToolkit` のスタックが、us-east-1 に作られる |
| E（差分の確認。開発サイト） | `$env:SFM_DOMAIN_NAME = 'dev.<ゾーン>'`、`$env:SFM_HOSTED_ZONE_NAME = $zone`、`pnpm build`、`pnpm --filter @smart-farm/infra run diff`、**必ず、`Remove-Item Env:SFM_DOMAIN_NAME, Env:SFM_HOSTED_ZONE_NAME`** | 追加・変更は、(1) 証明書のスタック `SfmEvaluationCertificate`（新規。証明書・リージョンをまたぐ参照の補助）、(2) `SfmEvaluation` の CloudFront（`Aliases`・`ViewerCertificate` の変更）、Route 53 の A・AAAA のレコード（追加）、リージョンをまたぐ参照の補助（追加）。**CloudFront・S3・Lambda・Secrets Manager・DynamoDB の「置き換え」（`[-/+]`）が出たら、中止して、差分を知らせる**。`SfmData` は、変わらない。`infra/cdk.context.json`（ゾーンの検索結果。Git 管理外）に、ドメインの情報が残る。共有しない |
| F（GitHub の設定） | リポジトリの Settings → Environments → `development` の変数に、`SFM_DOMAIN_NAME`（`dev.<ゾーン>`）・`SFM_HOSTED_ZONE_NAME`（`<ゾーン>`）を設定する（2 つとも）。`SFM_WEB_PUSH_SUBJECT` を、新しい URL（`https://dev.<ゾーン>`）に更新する（8.6） | 変数が設定される |
| G（デプロイ） | Actions → 「Deploy development」→ Run workflow（ブランチ: `develop`）。証明書の発行（DNS 検証）は、数分〜十数分かかる | ワークフローが成功する。出力 `SiteUrl` が、新しい URL になる |
| H（確認） | 下の「確認」 | すべて OK |
| I（Web Push の購読のやり直し） | 新しい URL で、ログインし、通知の設定で、購読し直す（8.6 の手順。旧 URL での購読は、届かなくなる） | 新しい URL で、通知が届く |
| J（本番サイト） | 開発サイトの確認の後に、同じ手順を、**A〜D を飛ばして**行う（ゾーン・委任・bootstrap は、共通）。差分の確認は、`$env:SFM_ENVIRONMENT = 'production'` を指定し、`SFM_DOMAIN_NAME` は `www.<ゾーン>`（9.2 の手順 3）。GitHub は、Environment `production` の変数（`SFM_DOMAIN_NAME`・`SFM_HOSTED_ZONE_NAME`・`SFM_WEB_PUSH_SUBJECT`）。デプロイは、9.3。**Web Push も同時に設定するときは、`SFM_WEB_PUSH_PUBLIC_KEY`・`SFM_WEB_PUSH_SUBJECT`（`https://www.<ゾーン>`）も、2 つとも、同じ Environment の変数に設定してから、1 回でデプロイする**（片方だけだと、synth でエラー）。差分の確認（手順 E に相当）にも、2 つを含める（Lambda の環境変数の更新だけが、加わる）。鍵は、8.6 の「本番サイトの読み替え」 | 本番サイトが、`www.<ゾーン>` で、動く |

**確認**（手順 H。開発サイト。`<サイト>` は、新しいサイトの名前）
1. 名前解決: `nslookup <サイト>`（CloudFront の IP が、出る）
2. `curl.exe -i https://<サイト>/health` が **200**。`curl.exe -i http://<サイト>/` は、HTTPS へ**リダイレクト**（301・302）
3. ブラウザで、`https://<サイト>/` を開き、**証明書が有効**（鍵のアイコン → 証明書。発行元は Amazon。対象は、サイトの名前）。ログイン → ダッシュボード・手動入力・通知・推移が、動く（コンソールに、CSP の違反が出ない。ADR-0006）
4. **最低の TLS が、1.2 以上**: `aws cloudfront get-distribution-config --id <DistributionId> --query "DistributionConfig.ViewerCertificate.[MinimumProtocolVersion,SSLSupportMethod]" --output text`（`DistributionId` は、`SfmEvaluation` の出力）が、`TLSv1.2_2021`・`sni-only`。（古い TLS を、クライアントから指定して確かめる方法は、クライアント・OpenSSL の設定で、結果が変わるため、判断に使わない）
5. `SMOKE_BASE_URL` に新しい URL を指定して、`pnpm test:smoke`（`smoke-04` の応答ヘッダー・Cache-Control を含む）が成功する（手動実行）
6. 結果（OK・NG）を、その作業の Issue に報告する（ドメイン名・URL は、書かない）

**本番サイトの確認（手順 J）の注意**
- `nslookup` には、ホスト名だけを渡す（`https://` や末尾の `/` を付けない）。`curl.exe` の URL は、`https://<サイト>/health`（スラッシュを重ねない）
- 確認の 5 は、**`pnpm test:smoke smoke-04` だけ**を実行する（読み取りのみ。ログインはする）。**引数なしの `pnpm test:smoke` は、実行しない**（`smoke-01`・`smoke-02` が、デモデータの `SENSOR-01` に書き込む。本番には、デモデータがなく、本番のデータは変更しない）
- `smoke-04` の 3 つ目（ログイン → ダッシュボードが、CSP のもとで動く）は、**設備が登録されていない本番では、失敗する**（ダッシュボードが「設備が登録されていません」の表示で、観点の集計・カードを待って、時間切れになる。配信の問題ではない）。設備の登録の後に、通る。それまでは、`pnpm test:smoke smoke-04 --grep-invert "実際の画面"`（応答ヘッダーと Cache-Control の 2 件）と、ブラウザのコンソールに、CSP の違反が出ないことの目視で確認する

**うまくいかないとき**
- 証明書のスタックが、長く `CREATE_IN_PROGRESS`（20 分以上）: 委任が、効いていない。手順 C をやり直す。ゾーンに、検証用の CNAME（`_…`）が、作られているか、Route 53 のコンソールで確認する
- `cdk diff`・デプロイが、「ホストゾーンが見つからない」: プロファイル（アカウント）が違う、または、`SFM_HOSTED_ZONE_NAME` が、手順 A のゾーンの名前と、違う。IaC は、`SFM_DOMAIN_NAME` が、ゾーンのサブドメインでなければ、エラーにする
- 名前が、解決されない: DNS の反映待ち（数分）。続く場合は、ゾーンに A・AAAA のレコードがあるか、確認する
- **戻す**: GitHub の Environment の変数 `SFM_DOMAIN_NAME`・`SFM_HOSTED_ZONE_NAME` を、削除（`SFM_WEB_PUSH_SUBJECT` は、元の URL に戻す）し、再デプロイする（cloudfront.net の URL に戻る。Route 53 のレコードは、スタックの更新で、消える）。その後、CloudFormation のコンソールで、us-east-1 の `SfmEvaluationCertificate` を、削除する（`destroy` は、評価環境のすべてのスタックを削除するため、使わない）。ゾーン・親の NS レコードは、残してよい

### 8.11 自前のファイルサーバーの設定と、接続・取り込みの確認（ADR-0027。ユーザーが実行）

こちらで用意した、ファイルを置けるファイルサーバー（S3 のバケット + Lambda の Function URL。スタック `SfmFileServer`）に、ロボットが `PUT` で設備ごとのファイルを置き、取り込み（JB-01）が、設備ごとの接続（Bearer）で、`GET`・`HEAD` して読む。**AWS の操作・GitHub の設定・トークンの登録は、ユーザーが行う**（AI エージェントは、実行しない。AGENTS.md 13 章）。**サーバーの URL（ホスト名）・トークンの値は、チャット・Issue・PR・ログ・コミットに書かない。**

検証用の設備を登録し、接続テスト・`PUT`・取り込み・権限と検査の確認を行う（確認項目は、実証実験の現地訪問のチェックリスト〔Issue〕にある）。ロボットの代わりにファイルを置く例は、下の `curl`。

**前提**:
- 開発サイト: `develop`（自前のファイルサーバーの IaC の変更を含む）が、「Deploy development」でデプロイされ、スタック `SfmFileServer` ができている。本番サイト: 9 章のとおり、「Deploy production」（`SfmProductionFileServer`）。**開発サイトで、先に確認する**
- AWS のコマンドを使う PowerShell で、プロファイルとリージョンを設定する（`$env:AWS_PROFILE = '<プロファイル名>'`・`$env:AWS_DEFAULT_REGION = 'ap-northeast-1'`）。`aws sts get-caller-identity` で、対象が大学のアカウントであることを確認する
- **（API・デモ配信の Lambda の上限も含む）**: 評価環境のスタック（`SfmEvaluation`・`SfmProductionEvaluation`）の API の Lambda（既定 20。変数 `SFM_API_RESERVED_CONCURRENCY`）・デモ配信の Lambda（5。開発サイトのみ）にも、同時実行数の上限を付けている（公開 API の濫用対策。ADR-0013）。次の確認は、この分も含める。**予約の合計**は、1 つの環境で API 20 + ファイルサーバー 10 = 30。開発・本番の両方で 60。デモ配信の 5 を足して **65**。AWS は、予約したあとに残る未予約の同時実行数に、下限（**100**。公式ドキュメントで再確認する）を設けるため、アカウントの上限（`ConcurrentExecutions`）は **165 以上**、未予約（`UnreservedConcurrentExecutions`）は、デプロイ前の時点で、**この環境の分を引いても 100 以上残る**ことが必要。足りなければ、変数 `SFM_API_RESERVED_CONCURRENCY`・`SFM_FILE_SERVER_RESERVED_CONCURRENCY` を下げるか、上限の引き上げを依頼する（確認は、ユーザーの作業。**未確認**）。API の上限に達すると、呼び出しが拒否される（正常な利用者も含む。画面は、エラー表示になる）。頻発するときは、変数で上限を上げて、デプロイし直す
- **デプロイの前に、同時実行数の上限を確認する**（`develop` へのマージで、「Deploy development」が自動で動き、`SfmFileServer` が作られる。本番サイトは、`main` へのマージ〔9.3〕。関数に、同時実行数の上限〔既定 10。費用の増加の対策〕を付けるため）: `aws lambda get-account-settings --query "AccountLimit.[ConcurrentExecutions,UnreservedConcurrentExecutions]"`。通常のアカウントは、上限が大きい（1,000 など）。**この値が小さい（10 など）と、予約できず、`SfmFileServer` のデプロイが失敗する**（ほかのスタックの更新が、巻き込まれて止まるおそれがある。AWS は、予約したあとに残る未予約の同時実行数に、下限を設けている。値は、AWS の公式ドキュメントで確認する）。その場合は、AWS に、上限の引き上げを依頼するか、GitHub の Environment の変数 `SFM_FILE_SERVER_RESERVED_CONCURRENCY`（1〜1000）で、予約の値を下げる。確認の結果は、その作業の Issue のコメントに記録する（アカウント ID は、書かない）

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| A（デプロイ・URL の取得） | 「Deploy development」が成功していることを確認する（`develop` へのマージで、自動で動く。手動で動かすときは 7.2）。スタックの出力を取る: `aws cloudformation describe-stacks --stack-name SfmFileServer --query "Stacks[0].Outputs"`（本番サイトは `SfmProductionFileServer`）。`HostedFileServerUrl`（`https://<ホスト>/`）・`HostedFileServerBucketName`・`HostedFileServerFunctionName` が返る。ホスト部分を、`$base`（`https://` から `/` の前まで）として、手元の変数に控える（**画面のコピーを、チャット・Issue・PR に貼らない**） | デプロイが成功する。出力が 3 つ返る |
| B（トークンの生成） | **まず、リポジトリの外の一時のディレクトリへ移る**（`Set-Location $env:TEMP`）。次を実行する（Node.js 24 以上）。値は、画面に出さず、一時のファイルに書く: `node -e "const c=require('node:crypto');const f=require('node:fs');f.writeFileSync('read-token.txt',c.randomBytes(32).toString('base64url'));f.writeFileSync('write-token.txt',c.randomBytes(32).toString('base64url'))"` | `read-token.txt`・`write-token.txt` ができる（それぞれ 43 文字。読み取り用と書き込み用は、**別の値**） |
| C（トークンの登録） | `aws ssm put-parameter --name /sfm/development/hosted-file-server/read-token --type SecureString --tier Standard --overwrite --value file://read-token.txt` と、同じく `.../write-token`（`--value file://write-token.txt`）を実行する（本番サイトは、パスを `/sfm/production/hosted-file-server/…` にし、**本番用に、新しく作った値**を使う。開発サイトと使い回さない。10.2）。**登録しても、ファイルは、すぐには削除しない**（検証で使う。確認が終わったら、削除する）。状態の確認（**`--with-decryption` を付けない**）: `aws ssm get-parameter --name /sfm/development/hosted-file-server/read-token --query "Parameter.LastModifiedDate"` | 登録に成功し、更新日時が返る。ロボット側には、**書き込み用のトークンだけ**を渡す（読み取り用は、渡さない） |

**ロボットの代わりに PUT する例**: 合成データのサンプル（`tests/fixtures/file-server/robot/robot-definition-sample-001.json`）を、書き込み用のトークンで置く: `$w = (Get-Content write-token.txt -Raw).Trim()` → `curl.exe -i -X PUT -H "Authorization: Bearer $w" -H "Content-Type: application/json" --data-binary "@<リポジトリのパス>\tests\fixtures\file-server\robot\robot-definition-sample-001.json" "https://<ホスト>/robot/robot-a/latest.json"`（`<リポジトリのパス>` は、このリポジトリを手元に置いたフォルダの絶対パス〔例: `C:\Project\NS-APU\smart-farm-monitoring`〕。ファイルのパスは、検証用の設備のもの（`/robot/robot-a/latest.json`）と同じにする。`-k` は付けない〔証明書を検証する〕）。期待する結果: `HTTP/1.1 204`。ファイルが置かれる。**ロボット側が、同じ形（HTTPS の `PUT`・`Authorization: Bearer`）で置けるかを、宇都宮大学に確認する**（ADR-0027 の未確認事項）

- **トークンの更新（ローテーション。漏えいの疑い・定期）**: ①新しい値を作る（手順 B）。②**読み取り用**: パラメータの値を、`<新><カンマ><旧>`（カンマで区切って 2 つ）にして登録し（旧が、まだ使える）、SC-10 の各設備の認証情報を、新しい値に更新し、「接続テスト」で確かめてから、パラメータを、新しい値だけにして登録する。**書き込み用**: 同じく、`<新><カンマ><旧>` にしてから、ロボット側の設定（書き込み用のトークン）を、新しい値に切り替え、置けることを確かめてから、新しい値だけにする。③値の反映は、最長 5 分（アプリが、5 分、キャッシュするため）。④一時のファイルを削除する。3 つ以上を並べても、先頭の 2 つだけが有効。
- **失敗したときの見方**: 状態の見方（HTTP）: `401` は、トークンが違う・未設定（手順 C のパス・環境〔`development`・`production`〕・値の前後の空白を確認する）。`503` は、保管先・パラメータストアの障害（ログの `errorName`。`AccessDeniedException` は IAM〔`SfmFileServer` の関数の権限。10.3 と同じ方法〕。`NoSuchBucket` は、環境変数）。`413` は、1 MiB を超えた。`400` は、JSON でない・パスが規則に合わない・本文がない。`429`（呼び出しの制限）は、同時実行数の上限に達した（上限を上げるときは、GitHub の Environment の変数 `SFM_FILE_SERVER_RESERVED_CONCURRENCY` を設定して、デプロイし直す）。取り込み側（SC-11）の表示: 「認証情報が設定されていません」は、登録していない（認証方式を変えたあと、設備と接続を保存してから登録する。認証情報は、設備ごと）。「認証情報を読み出せません」は、パラメータストアの読み出しの失敗（IAM〔`ssm:GetParameter`〕・パスのどちらか。10.4）。「認証に失敗しました」は、値の誤り（または、更新の反映待ち。最長 5 分）。「ファイルが見つかりません」は、ファイルが置かれていない場合に出る（認証を受け付けないサーバー〔公開のファイル置き場など〕を使っている場合にも出る）。失敗の理由は、画面に、固定の文言で示される。接続先・ファイルパス・認証情報は、画面・ログに出ない。詳細は、API の Lambda のログ（7.6）の `warn` で、取り込み元・試行回数だけを確認できる。
- **ログの見方**: ロググループは、スタックの出力 `HostedFileServerFunctionName` の関数（7.6 と同じ方法。`aws logs tail /aws/lambda/<関数名> --since 1h`）。出るのは、`warn`「ファイルサーバーの認証に失敗しました」（メソッドだけ）、`error`（トークンの読み出し・保管先の失敗。`errorName` だけ）、`info`「ファイルを置きました」（大きさだけ）。**トークン・本文・ファイルパスは、ログに出ない**。
- **本番サイトの読み替え**: スタックは `SfmProductionFileServer`。トークンのパスは `/sfm/production/hosted-file-server/…`（本番用に、新しく作る）。デプロイは「Deploy production」（9.3）。バケットは、削除の保護（RETAIN）・スタックの削除の保護つき（削除は、9.7）。本番サイトに、デモ用の配信は、ない（実データ用の設備だけ。ADR-0013・ADR-0021）。

### 8.12 画面から、取り込み用のファイルを置く（ADR-0027。ユーザーが実行）

管理者が、SC-11 の設備の行の「ファイルを置く」から、取り込み用のファイルを、ブラウザから置く（ロボット側の対応が進まない場合の、手動の配置）。流れ: ファイルを選ぶ →「内容を確認」（取り込みと同じ解釈で検査する。保存はしない）→「置く」（確認のダイアログ）。置けない内容（空・JSON でない・仕様と違う・計測日時がない）は、置けない。置いたあとは、自動では取り込まず、設備の行の「即時取得」（または「すべての設備を即時取得」）を押す。

前提: 自前のファイルサーバー（8.11 の手順 A〜C）と、設備のファイルパスの設定。API の Lambda には、ファイルサーバーのバケットの `files/` の下への `s3:PutObject` だけが付く（読み取り・削除・一覧は付けない）。

確認項目は、現地訪問のチェックリスト（Issue）にある。失敗したときの見方は、8.11。

### 8.13 シミュレーション

シミュレーション（`pnpm simulate`）は、[simulation.md](./simulation.md)。

### 8.14 設備の削除（データの削除）（ADR-0018 の D-28。ユーザーが実行）

設備を削除すると、設備は、すぐに画面・評価・取り込みから外れ、設備のデータは、ジョブ（JB-05。1 分ごと）が削除する。削除が終わるまで（数分かかることがある）、設備の管理（SC-10）の表の上に、「削除中の設備」が出る。

- **削除したデータは、元に戻せない**。誤って削除したときは、35 日以内なら、PITR で別のテーブルに復元して、必要なデータを取り出せる（[backup-restore.md](./backup-restore.md)）。農業情報基盤に送信済みのデータは、削除されない
- **削除中に、失敗したとき**: 「削除中の設備」に「削除に失敗しました。自動で再試行します」が出る。ジョブが、次の実行（1 分後）で、続きから削除する。続けて失敗するときは、ジョブの Lambda のログ（`設備のデータの削除に失敗しました`。`errorName`）を確認する（権限〔DynamoDB・パラメータストアの削除〕・テーブルの設定）
- **同じ設備 ID の再登録**: 削除が終わってから（「削除中の設備」から消えてから）できる。削除中は、登録の画面が、エラーを返す
- **ジョブ（JB-05）の IAM**: ジョブの Lambda は、設備ごとの認証情報（パラメータストアの `file-server/equipment/` の下）だけ、削除できる。IaC（`SfmEvaluation`）を、デプロイして、反映する（GitHub Actions の「Deploy development」）
- **未確認**: AWS（DynamoDB の実データでの削除の時間・ジョブの IAM・パラメータストアの削除）での確認は、まだ行っていない

### 8.15 配信が未完了の通知の確認（旧形式の失敗が残っていないか。任意。ユーザーが実行）

Web Push の配信の記録の旧形式（購読ごとの状態を持たない失敗）の互換コードは、廃止した（ADR-0019 の D-38 の更新）。旧形式の失敗が、保存データに残っていても、**再送・更新されず、無視されるだけ**で、表示・配信には影響しない。この確認は、残りがないことを知りたいときだけ行う（読み取りだけ）。

**前提**: 8.6 の前提と同じ（プロファイル・リージョンの設定。`aws sts get-caller-identity` で対象を確認する）。メインのテーブル名（`DYNAMODB_MAIN_TABLE` の値。`SfmData` のスタックの出力）を、`$table` に設定する。

1. 値のファイル（引用符の扱いを避けるため、ファイルで渡す。リポジトリの外の一時のディレクトリに作る）を用意する: `Set-Content -Path $env:TEMPalues.json -Value '{":p":{"S":"UNDELIVERED"}}'`。配信が未完了の通知の索引（`gsi1`。`gsi1pk` が `UNDELIVERED`。`gsi1sk` は、`{作成日時}#{通知ID}`）を読む。件数: `aws dynamodb query --table-name $table --index-name gsi1 --key-condition-expression "gsi1pk = :p" --expression-attribute-values file://$env:TEMPalues.json --select COUNT`。一覧（作成日時の古い順）: `--select COUNT` を、`--projection-expression "gsi1sk"` に替える
2. 結果の見方: 通常は、直近の未完了の通知だけ（作成から 60 分以内。配信の期限を過ぎた通知は、ジョブ（JB-04）が終了させ、索引から外れる）。**作成日時が 60 分より古いエントリが残っていれば、旧形式の失敗の可能性がある**（互換コードの廃止の前から残っていたもの。無視されるだけで、害はない）。削除や書き換えは、不要
3. 結果（件数・古いエントリの有無）は、作業の Issue・PR のコメントに残す（この文書には、確認の記録を書かない）

### 8.16 人の介入の記録・集計・可視化の確認（ADR-0036。ユーザーが実行）

開発サイトで、人の介入（復旧・調整・点検などの作業）の記録・修正・削除・変更履歴・集計・グラフ・閲覧範囲・農業情報基盤への連携を確認する手順。**画面の操作・AWS の操作・基盤側の確認は、ユーザーが行う。** 接続先・認証情報・トークン・実データは、Issue・PR・チャットに書かない。

**前提**: 開発サイトに、`develop`（介入記録の変更を含む）がデプロイされている。確認用の設備（ロボット・センサー。複数のハウスにまたがる閲覧範囲の確認には、ハウスを 2 つ以上）が登録されている。利用者は、管理者（全操作・変更履歴）、一般（記録・修正・削除ができる）、閲覧範囲が限られた一般、記録の権限（`manual-entry:write`）を持たないロール（ロール設定に、あれば。なければ、その確認は「未確認」にする）を用意する。通知の行が必要なときは、通知を起こす（simulation.md の手順で、状態が悪化する設備を流す）。データの用意は、画面からの手入力、または `pnpm simulate`（API 経由で介入記録を作る。環境変数 `SIM_API_URL`・`SIM_API_TOKEN` と制約は、[simulation.md](./simulation.md) の「介入記録のシミュレーション」。**本番の API を指定しない**）。

#### A. 記録（通知から・通知なし）

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| A-1 | 「通知」の、設備が決まる通知の行で、「介入を記録」を押す | 「介入を記録」のダイアログが開く。設備と関連する通知が選ばれ、設備は、通知の設備に固定される（文字で示され、変えられない） |
| A-2 | 設備が決まらない通知（取り込みの失敗・連携の期限切れ）の行を見る | 「介入を記録」が出ない |
| A-3 | A-1 のダイアログで、開始日時（空欄から入力）・終了日時・種別・作業内容・作業人数を入れて、保存する | 結果の通知が出る。通知の行に、紐づく介入の件数と、開始日時・種別・作業内容・経過時間・作業人数が出る。通知の未読・既読と、ヘッダーの未読の件数は、変わらない |
| A-4 | サイドメニューの「人の介入」で、「介入を記録」を押し、設備を選び、通知を選ばずに保存する | 通知なしの介入が記録され、一覧に出る（「関連する通知」は空） |
| A-5 | ダイアログで、次の誤りを、1 つずつ入れて保存する: 開始が終了以降、未来の日時（開始・終了とも）、作業人数 0・101・小数、待ち時間が経過時間より大きい、種別を選ぶ前の作業内容（選べない）、種別を変えたあと（合わない作業内容は外れる） | 保存されず、項目ごとにエラーが出る。作業内容は、種別に合うものだけ選べる |
| A-6 | 待ち時間を空欄にして保存する。別の記録では 0 を入れて保存する | 空欄は「不明」、0 は「0 分」と、区別して表示される |

#### B. 修正・削除・変更履歴

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| B-1 | 一覧の行の「修正」で、作業人数・メモなどを変えて保存する | 一覧・集計が更新される（記録者は、一覧には出ない） |
| B-2 | 通知に紐づく記録の「修正」で、通知との紐づけを解除して保存する | 通知なしの記録になり、設備を選び直せる。通知の行の紐づく介入の件数が減る。「関連する通知」の選択欄は、「紐づけなし」と、同じ設備の通知から選べる（付け替えは、環境センサーの通知が 1 件のため、紐づけなしにして、同じ設備を選び直し、その通知を選ぶ流れで、E2E が確認する） |
| B-3 | 一覧の行の「削除」を押す | 設備・開始日時・種別・作業内容を示す確認が出る。確認すると、一覧・集計から消える |
| B-4 | 管理者で、行の「履歴」、または、変更履歴の画面で、対象の種類を「介入記録」にして開く | 登録・修正・削除の履歴が出る（変更前後の値・記録者を含む） |
| B-5 | 一般ロールで、「人の介入」を見る | 行に「履歴」がない。変更履歴へ入る入口が出ない（管理者だけ） |

#### C. 集計・グラフ（「人の介入」画面）

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| C-1 | 期間を、直近 24 時間・7・30・60・90 日に切り替える（既定は 30 日） | 集計・内訳・推移・一覧が、期間に合わせて変わる。推移の粒度は、24 時間が 1 時間ごと、7 日以上は日ごと |
| C-2 | 集計の項目を見る | 回数・経過時間（合計・平均）・人時・作業時間（合計・平均）・検知から着手までの時間（平均）が出る。作業時間は、待ち時間が入力された記録だけの集計で、対象の件数が添えられる（未入力の記録は「不明」）。検知から着手までは、通知つきの記録だけで、対象の件数と、除いた件数が添えられる。値がないときは「—」 |
| C-3 | 手入力した記録の値と、集計を突き合わせる（例: 経過時間の合計・人時＝作業人数 × 経過時間の合計） | 一致する。丸め（分単位・人時は小数 1 桁）の差だけ |
| C-4 | 内訳（種別・作業内容・設備別）と、推移のグラフ（回数・経過時間・人時。指標ごとに開閉）、数値の表（開閉）を見る。点を選ぶ | 内訳の合計が、集計と合う。点の選択で、日時と値だけが出る |
| C-5 | 画面全体で、状態の色・判定を探す | **正常・注意・異常の判定・基準線・判断基準の帯が、ない**（中立の 1 色） |
| C-6 | 別の画面で記録を追加し、「人の介入」を開いたまま、しばらく待つ。その後、「更新」を押す | 自動では更新されない（待っても変わらない）。「更新」で再取得され、読み込んだ時刻が結果の通知に出る |
| C-7 | 記録が 0 件の条件にする（設備・種別などで絞る、または記録のない環境） | 「条件に合う介入記録はありません。」、または「直近30日の介入記録は、まだありません。」（期間の名称は、選んだ期間）。推移は「この期間に、介入の記録はありません。」 |
| C-8 | 通知の行の「「人の介入」で見る」を押す | その通知に紐づく介入だけが出る（期間・ページ分割なし）。「通知: この通知に紐づく介入だけ」の印と「解除」が出て、集計は、通知で絞らない旨が出る |
| C-9 | 一覧の件数が 20 件を超えるとき、ページを送る。狭い画面（900px 以下）にする | 開始日時の新しい順（並べ替えは、できない）。狭い画面は、カード表示で、修正・削除が操作できる |

#### D. 権限・設備の閲覧範囲

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| D-1 | 一般ロールで、「人の介入」・通知の行を見て、記録・修正・削除する | 操作できる |
| D-2 | 記録の権限を持たないロールの利用者で、「人の介入」・通知を見る（なければ「未確認」） | 閲覧できるが、「介入を記録」・「修正」・「削除」が、出ない |
| D-3 | 閲覧範囲が限られた利用者で、「人の介入」・通知を見る | 範囲外の設備の介入が、一覧・集計（件数）・内訳・推移に出ない。設備の選択肢にも出ない。範囲外の設備の通知に、「介入を記録」が出ない |
| D-4 | 管理者で、範囲外だった設備を含めた変更履歴（対象の種類「介入記録」）を見る。範囲を限った利用者に、履歴の入口がないことを確認する | 管理者は全設備の履歴を見られる。範囲を限った利用者には、入口がない（履歴は、管理者だけ。範囲の外の設備の介入は、履歴にも出ない） |

#### E. 農業情報基盤への連携（基盤側の確認は、ユーザーが行う）

介入記録は、登録・修正・削除のたびに、連携のキューに積まれ、送信される（`options=replace`）。基盤側の確認の手順は、[federation-platform-setup.md](./federation-platform-setup.md) の 2.6。ここに内容を重ねて書かない。

| 手順 | 操作 | 期待する結果 |
|------|------|--------------|
| E-1 | 連携の設定（「取り込み」の「農業情報基盤連携」の画面の「連携先の設定」）を有効にした状態で、介入を、登録・修正・削除する | 連携のログに、介入記録の送信が出る。失敗したものは、再送される |
| E-2 | 基盤側で、`HumanIntervention` が受け取れていること、修正で属性が置き換わること（`waitMinutes` を空にして修正すると、消える）、削除が、削除の印（`deleted`）で届くことを確かめる（federation-platform-setup.md 2.6） | 受け取れている |

**この確認で明らかにする項目（現時点は、いずれも未確認）**: 基盤が `options=replace` を受け付けるか、`HumanIntervention` を受け取れるか、QuantumLeap の購読の対象に `HumanIntervention` を加える必要があるか。結果は、そのとおりに記録する（未確認のままのものは「未確認」）。

#### 結果の記録・後片付け

- 結果（各手順の成功・失敗、失敗の内容）は、確認の Issue のコメントに記録する。**確認していない項目は、「未確認」と明記する**。接続先・認証情報・トークン・実データは、書かない。この文書には、確認の記録を書かない
- 確認用の介入記録は、画面の「削除」で消す。確認用に流したシミュレーションの設備・データは、8.14 の手順で削除する。基盤側の確認用のエンティティは、federation-platform-setup.md の 3 章に従って削除する

#### この確認の範囲外・未決の事項

- 一覧の並べ替え: 設けない（開始日時の新しい順に固定）。確認しない
- AWS（DynamoDB の実データ・連携のキュー）での時間・規模の確認、`pnpm simulate` の API 経由の記録の、開発サイトでの動作: 未確認（この確認の中で、行ったものを記録する）

## 9. 本番サイトの運用手順（ADR-0013）

本番サイトは、現場での実証実験に使う環境（実データ可。個人情報は不可）。開発サイト（7 章・8 章）とは、**データ・ユーザー・URL を共有しない**。`main` から、承認つきでデプロイする（9.2）。AWS に接続する操作は、**ユーザーが実行する**（AGENTS.md 13 章）。

### 9.1 構成と、開発サイトとの違い

| 項目 | 開発サイト | 本番サイト |
|------|-----------|------------|
| AWS のアカウント・リージョン | 同じアカウント・東京 | 同じ |
| スタック | `SfmData`・`SfmEvaluation`（独自ドメインのときは `SfmEvaluationCertificate`） | `SfmProductionData`・`SfmProductionEvaluation`（同 `SfmProductionEvaluationCertificate`） |
| 環境変数 `SFM_ENVIRONMENT` | 未設定、または `development` | `production` |
| GitHub の Environment | `development`（デプロイできるブランチ: `develop`） | `production`（`main` のみ。**承認者の承認が必須**） |
| デプロイのロール（OIDC） | `sfm-github-actions-deploy` | `sfm-github-actions-deploy-production` |
| bootstrap の識別子（9.10） | `hnb659fds`（`CDKToolkit`） | `sfmprod`（`CDKToolkit-sfmprod`） |
| ワークフロー | 「Deploy development」 | 「Deploy production」（`main` 以外では動かない） |
| データ | 基本は合成データ | 実データ可（個人情報は不可。9.8） |
| デモ用の HTTP 配信（Lambda の Function URL。ADR-0025） | あり | **なし** |
| 自前のファイルサーバー（S3 + Lambda の Function URL。ADR-0027） | `SfmFileServer`（削除してよい） | `SfmProductionFileServer`（バケットは RETAIN・スタックの削除の保護。トークン・URL・バケットは、開発サイトと別） |
| `pnpm demo-data` | 使える | **使えない**（`SFM_ENVIRONMENT=production` のとき実行しない安全装置） |
| データの保護（削除の保護・RETAIN・PITR 35 日・ログ 30 日） | あり | 同じ |

### 9.2 初回の作成（1 回だけ。ユーザーが行う）

前提: 開発サイトの初回の設定（bootstrap・OIDC のプロバイダー。commands.md「評価環境（IaC）」）と、GitHub の Environment `development` の設定（commands.md「初回の設定」の手順 4）が済んでいる。

0. **本番用の bootstrap**（識別子 `sfmprod`。**まだ行っていないときだけ**）: 9.10 の手順 1
1. **OIDC のスタックを更新**（本番用のロールを作る）: `pnpm --filter @smart-farm/infra run deploy:oidc`。出力 `ProductionDeployRoleArn` を控える
2. **GitHub の Environment `production` を作る**（Settings → Environments）:
   - Deployment branches and tags: **Selected branches** → `main` だけ
   - Required reviewers: **承認者**（Prevent self-review は、オフ）
   - Environment のシークレット `AWS_DEPLOY_ROLE_ARN`: 手順 1 の `ProductionDeployRoleArn`
   - 独自のサブドメインを使うときは、Environment の変数 `SFM_DOMAIN_NAME`・`SFM_HOSTED_ZONE_NAME`（2 つとも。開発サイトとは別のサブドメイン。手順は 8.9）
3. **差分の確認**（推奨）: 次のとおり。作られるのは、本番の 2 つのスタック（`SfmProductionData`・`SfmProductionEvaluation`）だけで、開発サイトのスタックは、出ない
   ```powershell
   $env:AWS_PROFILE = '<プロファイル名>'
   $env:SFM_ENVIRONMENT = 'production'
   pnpm build
   pnpm --filter @smart-farm/infra run diff
   Remove-Item Env:SFM_ENVIRONMENT   # 必ず消す（以降のコマンドが、本番を向かないように）
   ```
4. **デプロイ**: GitHub の Actions → 「Deploy production」→ Run workflow（Branch: `main`）→ 承認者が、Review deployments で承認する。ログの `SiteUrl` が、本番サイトの URL
5. **確認**: `<SiteUrl>/health` が、`{"status":"ok",…}` を返す。最初のユーザー（9.5）でログインできる。取り込み（JB-01）が、失敗しない（空のバケットなので、ファイル 0 件で終わる。取り込みの失敗の通知が出ない）。デモ用の HTTP 配信の Lambda が、ない

### 9.3 デプロイ（更新）

1. 変更が、PR の CI を通り、`develop` → `release/*` → `main` にマージされていることを確認する
2. 「Deploy production」→ Run workflow（Branch: `main`）→ 承認者が承認する（**承認の前に、PR の CI の成功を確認する**。下の段落）。実行中のデプロイは、止めない（CloudFormation の更新が、途中で止まるため）
3. 確認は、7.2 の 4 と同じ（本番の `SiteUrl`）。`pnpm test:smoke` は、**本番では、`smoke-04` だけ**（8.9 の「本番サイトの確認の注意」。引数なしの全件は、デモデータへ書き込むため、実行しない）

`main` への push（リリース・hotfix のマージ）でも、「Deploy production」が始まり、承認を待つ。**承認は、必須**。承認の前に、`main` の CI（PR の E2E・負荷テストを含む）が成功していることを確認する。承認待ちは、30 日で期限切れになる（承認しなければ、デプロイされない。手動実行で、やり直せる）。

### 9.4 ロールバック

7.3 と同じ考え方。不具合の原因のコミットを `git revert` で取り消す PR を作り、`develop` → `release/*` → `main` にマージして、9.3 を実行する。**`SfmProductionData` のデータは、ロールバックで戻らない**（9.6）。手元からのデプロイ（`SFM_ENVIRONMENT=production`）は、承認の経路を通らないため、緊急のときだけ、ユーザーの判断で行う。

### 9.5 最初のユーザー

`SfmProductionData` の出力を使う（開発サイトの手順は、commands.md「最初のユーザー」）。ユーザー ID・名前は、匿名の識別子にする（9.8）。

```powershell
# PowerShell の例。<…> を、置き換える
$env:AWS_PROFILE = '<プロファイル名>'
$data = aws cloudformation describe-stacks --stack-name SfmProductionData --region ap-northeast-1 --query "Stacks[0].Outputs" | ConvertFrom-Json
$env:AUTH_PROVIDER = 'cognito'
$env:PERSISTENCE = 'dynamodb'
$env:COGNITO_USER_POOL_ID = ($data | Where-Object { $_.OutputKey -eq 'UserPoolId' }).OutputValue
$env:COGNITO_CLIENT_ID = ($data | Where-Object { $_.OutputKey -eq 'UserPoolClientId' }).OutputValue
$env:DYNAMODB_OBSERVATIONS_TABLE = ($data | Where-Object { $_.OutputKey -eq 'ObservationsTableName' }).OutputValue
$env:DYNAMODB_MAIN_TABLE = ($data | Where-Object { $_.OutputKey -eq 'MainTableName' }).OutputValue
$env:INITIAL_USER_ID = '<ユーザーID>'
$env:INITIAL_USER_NAME = '<ユーザー名>'
$env:INITIAL_USER_PASSWORD = (Read-Host 'パスワード（8 文字以上。英大文字・英小文字・数字を含む）' -MaskInput)
pnpm initial-user
# すべて消す（パスワードを残さない。ほかのコマンドが、本番を向かないように）
Remove-Item Env:AUTH_PROVIDER, Env:PERSISTENCE, Env:COGNITO_USER_POOL_ID, Env:COGNITO_CLIENT_ID, Env:DYNAMODB_OBSERVATIONS_TABLE, Env:DYNAMODB_MAIN_TABLE, Env:INITIAL_USER_ID, Env:INITIAL_USER_NAME, Env:INITIAL_USER_PASSWORD, Env:INITIAL_USER_ROLE -ErrorAction SilentlyContinue
```

- 最初のユーザーのロールは、ロール定義の最初の、ユーザー管理の権限を持つロール（既定のロールでは、管理者 `admin`）。2 人目以降は、管理者が、画面（ユーザー）で作る

### 9.6 バックアップ・復元

ポイントインタイムリカバリ（35 日）と、オンデマンドのバックアップの手順は、[backup-restore.md](./backup-restore.md) と同じ。テーブル名は、`SfmProductionData` の出力（`ObservationsTableName`・`MainTableName`）に読み替える。**実証実験の開始前と、大きな変更の前に、オンデマンドのバックアップを取る**。

### 9.7 データの削除（実証実験の終了後など）

**元に戻せない**。削除の前に、保管の要否を決め、必要ならオンデマンドのバックアップを取る（9.6）。

1. 評価環境のスタックを削除する: `$env:SFM_ENVIRONMENT = 'production'` のうえで、`pnpm --filter @smart-farm/infra run destroy`（`SfmProductionEvaluation*`。画面・API・ジョブ・ログ。独自ドメインのとき、証明書・DNS のレコードも）。データは、残る
2. データのスタックを削除する: スタックの削除の保護・テーブルの削除の保護を外し、`pnpm --filter @smart-farm/infra run destroy:data`（`SfmProductionData`）。手順の詳細は、commands.md「削除と再作成」の「データ（DynamoDB のテーブル）の削除」と同じ（スタック名を読み替える）。Cognito のユーザーも消える
3. 終わったら、`Remove-Item Env:SFM_ENVIRONMENT` で、環境変数を消す

**実行の前に**: `$env:SFM_ENVIRONMENT = 'production'` を設定し、`echo $env:SFM_ENVIRONMENT` で確かめ、`pnpm --filter @smart-farm/infra run diff` の `Stack` の行が、**本番の 2 スタック（`SfmProductionData`・`SfmProductionEvaluation`）だけ**であることを確認する（`SfmData`・`SfmEvaluation` が出たら、中止する。開発サイトを消してしまう）。データのスタックの削除のあとは、テーブル（RETAIN）と Cognito のユーザープールを、別に削除する（commands.md「削除と再作成」）

4. 自前のファイルサーバー（`SfmProductionFileServer`。置かれたファイルが消える）が不要になったら、保管の要否を決めてから（必要なら、バケットの中身を取り出す）、スタックの削除の保護を外し、`pnpm --filter @smart-farm/infra run destroy:file-server` で削除する。**バケットは、RETAIN のため、スタックを消しても残る**（中身ごと消すときは、バケットを、別に削除する）。トークン（パラメータストア。10.1）も、不要なら削除する

**`pnpm demo-data reset` は、本番サイトでは使えない**（安全装置）。一部のデータだけを消すときは、画面の削除（手動入力・設備など）を使う。

### 9.8 実データの扱いの条件（ADR-0013 6 章）

ADR-0013 の 6 の表のとおり。**実データを入れる前に、ロールの移行・直接呼びの拒否・画面の配信ヘッダー・独自のサブドメインを済ませる**（取り込み元の実ファイルサーバー〔自前のファイルサーバー。8.11〕の接続も要る。本番サイトでの確認は、これから行う）。保管の期間（1 年分）は、保存期間の確認後に見直す。要点: 個人情報は入れない／ユーザー名・ID は匿名の識別子／ログに実データ・個人情報・認証情報を出さない／最初は管理者だけ／バックアップは PITR 35 日 + 開始前のオンデマンド。

### 9.10 bootstrap の識別子の分離（開発サイトと本番サイトで、CDK のデプロイ用ロールを分ける。ユーザーが実行）

**目的**: 開発サイトのジョブ（Environment `development`）が、本番サイト用の CDK のデプロイ用ロールを引き受けられないようにする。bootstrap の識別子（qualifier。`cdk-<識別子>-*` のロール・バケットの名前に入る）を環境ごとに分け、OIDC のロールが引き受けられる範囲を、自分の環境の識別子だけにする（`infra/lib/config.ts` の `BOOTSTRAP_QUALIFIERS`）。

| 環境 | 識別子 | bootstrap のスタック名 | 状態 |
|------|--------|------------------------|------|
| 開発サイト | `hnb659fds`（`cdk bootstrap` の既定） | `CDKToolkit` | **変更なし**（すでに bootstrap 済み。手順は、不要） |
| 本番サイト | `sfmprod` | `CDKToolkit-sfmprod` | 新規（下の手順 1） |

本番サイトの bootstrap は、**別のスタック名**で行う。同じスタック名（`CDKToolkit`）に別の識別子で実行すると、開発サイトの bootstrap のリソースを置き換えてしまうため、スクリプトは、スタック名を指定している。

**実行の前に**: `AWS_PROFILE` を指定し、対象のアカウントであることを確認する（commands.md）。出力のアカウント ID・ARN は、チャット・Issue・PR に貼らない。

| 手順 | 操作 | 確認 |
|------|------|------|
| 1（本番用の bootstrap。東京） | `pnpm --filter @smart-farm/infra run bootstrap:production`。独自のサブドメインを使う（証明書のスタックがある）ときは、`pnpm --filter @smart-farm/infra run bootstrap:production:certificate`（us-east-1）も | `aws cloudformation describe-stacks --stack-name CDKToolkit-sfmprod --query "Stacks[0].StackStatus"` が `CREATE_COMPLETE`（us-east-1 も同様。`--region us-east-1`）。**既存の `CDKToolkit` は、変わらない**（`describe-stacks` の `LastUpdatedTime` が、更新されていない） |
| 2（コードの反映） | この変更を、`develop` にマージする（開発サイトの自動デプロイは、これまでと同じ識別子・ロールのため、影響を受けない）。続けて、`release/*` → `main` にマージする（**`develop` の、まだリリースしていない変更も、すべて本番に入る**。本番に入れてよい内容か、先に確認する）。「Deploy production」が始まっても、**手順 3 が済むまで、承認しない**（承認待ちは、30 日で期限切れ） | 開発サイトのデプロイが、成功する |
| 3（本番用のロールの更新） | **マージ後のコード（`main`）で**、`pnpm --filter @smart-farm/infra run deploy:oidc`。本番用のロール（`sfm-github-actions-deploy-production`）の権限が、`cdk-sfmprod-*` だけになる。開発サイトのロールは、変わらない（`cdk-hnb659fds-*`） | `aws iam get-role-policy --role-name sfm-github-actions-deploy-production --policy-name AssumeCdkRoles` の `Resource` が `cdk-sfmprod-*`。開発サイトのロール（`sfm-github-actions-deploy`）は `cdk-hnb659fds-*` |
| 4（差分の確認。任意） | 9.2 の手順 3 と同じ（`SFM_ENVIRONMENT = 'production'`）。差分は、スタックのパラメータ（bootstrap のバージョンの参照先）と、資産（Lambda のコード・画面のファイル）の置き場所（バケット）の変更だけのはず。データ・ユーザーのリソースの置き換え（`replace`）が出たら、中止する | `diff` に、`replace` がない |
| 5（本番サイトのデプロイ） | 「Deploy production」を承認する（9.3） | `<SiteUrl>/health` が `ok` を返す。ログの AWS の認証（OIDC のロールの引き受け）が成功する |

**切り替え時に、デプロイが止まらないか**
- **開発サイト**: 識別子・ロールの権限とも、変わらない。止まらない
- **本番サイト**: 手順 1 は、既存のものに触れない（追加のみ）。手順 3 の後は、**古いコード（識別子 `hnb659fds`）での本番のデプロイは、デプロイ用ロールを引き受けられず、失敗する**（デプロイの前に失敗するため、スタックは変わらない）。手順 3 から手順 5 の間に、古いコードで本番のデプロイが必要になったときは、ロールの更新を、古いコードで再実行すれば、戻る。手順 2 の後の `main` は、新しい識別子で動く
- **手元からの本番のデプロイ**（9.4。緊急時）: 新しいコードでは、`sfmprod` の bootstrap（手順 1）が、先に必要（なければ、bootstrap の不足で失敗する）
- AWS での確認は、**未確認**（この手順は、ローカルの synth とテストでの確認まで。実際のアカウントでの、bootstrap・ロールの更新・差分・デプロイの結果は、ユーザーが確認して、記録する）

**ロールバック**: コードを戻す PR（`git revert`）を `main` にマージし、`deploy:oidc` を、戻したコードで再実行する（本番用のロールが、`cdk-hnb659fds-*` に戻る）。手順 1 の bootstrap（`CDKToolkit-sfmprod`）は、残してよい（費用は、バケット・ロールのみで、小さい）。

**この分離の限界**: 防げるのは、**誤操作・環境変数の書き換えだけ**。`feature/*` に push できる人は、`BOOTSTRAP_QUALIFIERS` やワークフロー自体を書き換えられる。また、開発サイトの識別子（`hnb659fds`）のデプロイ用ロールは、CloudFormation の操作に絞りがなく、実行ロールは管理者権限のため、本番のスタックを `--role-arn` の指定で更新する経路は残る（仮説・未確認）。完全に塞ぐには、bootstrap の実行ポリシー（`--cloudformation-execution-policies`）の絞り込み（**未着手**。別 Issue）か、本番を別のアカウントに分ける必要がある（ADR-0013）。

## 10. 秘密情報（パラメータストア）の運用手順（ADR-0016 の D-55・ADR-0009）

接続先の認証情報（ファイルサーバー・農業情報基盤）と、Web Push の秘密鍵（VAPID）は、**AWS Systems Manager パラメータストアの SecureString（標準）**に保管する。値は、AWS の管理の鍵で暗号化される。**AWS への接続・値の登録は、ユーザーが行う**（AGENTS.md 12 章。値を、チャット・Issue・PR・リポジトリに書かない）。

### 10.1 構成

| 項目 | 内容 |
|------|------|
| パス | `/sfm/<環境>/<種類>/<名前>`。環境は、`development`（開発サイト）・`production`（本番サイト）。種類の例: `file-server`・`federation`・`web-push` |
| 参照名（アプリ） | `<種類>/<名前>`（例: `file-server/equipment/<設備 ID の SHA-256 の先頭 32 文字（16 進）>`・`web-push/vapid-private-key`）。小文字・数字・`.`・`_`・`-` の 1〜4 階層（1 階層 64 文字まで）。それ以外は、アプリが、拒否する |
| 権限（IaC） | API の Lambda: そのパスの下の `ssm:GetParameter`・`ssm:PutParameter`。ジョブの Lambda: `ssm:GetParameter` だけ。暗号化の鍵（AWS の管理の鍵）は、パラメータストア経由（`kms:ViaService`）の利用に限る。**開発サイトの権限では、本番のパス（`/sfm/production/`）を読めない** |
| 自前のファイルサーバーのトークン（ADR-0027） | `hosted-file-server/read-token`（読み取り用）・`hosted-file-server/write-token`（書き込み用）。値は、トークンの文字列（256 ビットのランダム値。カンマで 2 つまで並べられる〔ローテーション〕）。**画面からは登録できない**（8.11 の手順で、運用者が、AWS で登録する）。権限は、`SfmFileServer` の関数の `ssm:GetParameter`（この 2 つのパスだけ）。API・ジョブの Lambda は、読まない（API の Lambda は、画面から置くファイルのために、同じバケットへの `s3:PutObject` だけを持つ。8.12） |
| 環境変数（Lambda） | `CREDENTIAL_STORE=ssm`・`CREDENTIAL_PATH_PREFIX=/sfm/<環境>/`（秘密ではない。IaC が設定する） |
| キャッシュ | アプリは、読み取りの結果を、5 分、Lambda の実行環境の中で持つ。値を更新したあと、ほかの実行環境が、新しい値を使うまで、最長 5 分。接続先の認証に失敗したときは、アプリが、すぐ取り直す |
| 上限 | 1 つの値は、4 KB まで（標準のパラメータの上限）。空の値は、保存できない |
| 値の形式（ファイルサーバーの認証情報） | 参照名は、設備ごとに `file-server/equipment/<設備 ID の SHA-256 の先頭 32 文字（16 進）>`（ADR-0026。設備を削除すると、設備の削除のジョブが、パラメータも削除する）。取り込み元の共通の認証情報（`file-server/<取り込み元の識別子>`）は、使わない（残っている古い値は、運用者が、AWS で削除する）。認証方式ごとに、Basic は JSON `{"username":"…","password":"…"}`（ユーザー名に `:` を含めない）、Bearer はトークンの文字列、API キーは API キーの文字列（送るヘッダー名は、画面で設定）。Bearer・API キーは、前後の空白・改行を取り除く。表示できる ASCII だけ（ヘッダーの注入を避ける）。形式が違うと、接続テスト（SC-11）が「認証情報の形式が正しくありません」になる。登録のあとは、接続テストで確かめる（ADR-0022） |

### 10.2 値の登録・更新

- **ファイルサーバーの認証情報**は、管理者が、**設備の「接続設定」ダイアログ（SC-10）の「認証情報」**から、設備ごとに（`file-server/equipment/<ハッシュ>`）、書き込み専用で登録する（取り込み元の共通の認証情報〔`file-server/<取り込み元>`〕は、使わない。残っている古い値は、運用者が、AWS で削除する。上書きのみで、保存後は再表示しない。「設定済み／未設定」と更新日時を示す）。次の手動の手順は、画面がない値（Web Push の秘密鍵など）に使う

- 値は、コマンドの履歴に残らない方法で渡す（例: PowerShell で、`Read-Host -AsSecureString` で受け取った値を使う。値を、コマンドの引数に直接書かない）。
- 作成・更新の例（`<値のファイル>` は、値だけを書いた、一時のファイル。登録後に、安全に削除する）:

```powershell
aws ssm put-parameter --name /sfm/development/web-push/vapid-private-key --type SecureString --tier Standard --overwrite --value file://<値のファイル>
```

- 状態の確認（**値は、復号しない**。`--with-decryption` を付けない）:

```powershell
aws ssm get-parameter --name /sfm/development/web-push/vapid-private-key --query "Parameter.LastModifiedDate"
```

- 本番サイトは、パスを `/sfm/production/…` にして、同じ手順で登録する。**開発サイトと本番サイトで、同じ値を使い回さない**（security.md）。
- 削除は、アプリからは、しない（ユーザーが、AWS で行う。共通の認証情報の古い値の削除も同じ）。

### 10.3 IaC の適用後の確認（IAM。値を使わずに確認できる）

アプリが、秘密情報を使う処理は、ファイルサーバーの認証情報（SC-11 の登録と接続テスト）・HTTP の取得（認証情報の読み出しを含む）・Web Push の秘密鍵（実配信の設定と実機での確認は 8.6）に限られる。**適用後は、IAM のシミュレーターで、権限を確認する**（ユーザーが実行。下の `file-server/robot` は、シミュレーションの対象のパスの例で、実在しなくてよい）。プロファイル（`$env:AWS_PROFILE`）とリージョン（`--region ap-northeast-1`）を指定し、対象が大学のアカウントであることを、`aws sts get-caller-identity` で確認してから行う。

- **リソースは、1 つずつ**シミュレートする。**複数のリソースを渡すと、判定が、操作ごとに 1 つにまとめられ**（1 つでも許可されないと、全体が implicitDeny）、期待どおりの設定でも、すべて implicitDeny に見える。
- API・ジョブの Lambda の実行ロールは、スタックの出力（`ApiFunctionName`・`JobFunctionName`）の関数から、`aws lambda get-function-configuration --query Role` で取る。

```powershell
$env:AWS_PROFILE = '<プロファイル名>'
$region = 'ap-northeast-1'
$account = aws sts get-caller-identity --region $region --query Account --output text
$dev  = "arn:aws:ssm:${region}:${account}:parameter/sfm/development/file-server/robot"
$prod = "arn:aws:ssm:${region}:${account}:parameter/sfm/production/file-server/robot"
foreach ($role in $apiRole, $jobRole) {
  foreach ($target in @(@('development', $dev), @('production', $prod))) {
    "---- $($role.Split('/')[-1]) × $($target[0])"
    aws iam simulate-principal-policy --policy-source-arn $role --action-names ssm:GetParameter ssm:PutParameter ssm:DeleteParameter --resource-arns $target[1] --query "EvaluationResults[].[EvalActionName,EvalDecision]" --output text
  }
}
```

| ロール × パス | GetParameter | PutParameter | DeleteParameter |
|---------------|--------------|--------------|-----------------|
| API × `/sfm/development/…` | allowed | allowed | implicitDeny |
| API × `/sfm/production/…` | implicitDeny | implicitDeny | implicitDeny |
| ジョブ × `/sfm/development/…` | allowed | implicitDeny | implicitDeny |
| ジョブ × `/sfm/production/…` | implicitDeny | implicitDeny | implicitDeny |

暗号化の鍵（`kms:ViaService` の条件）は、鍵の ARN（`arn:aws:kms:<リージョン>:<アカウント ID>:key/<任意の ID>`）に対して、`--context-entries "ContextKeyName=kms:ViaService,ContextKeyValues=ssm.<リージョン>.amazonaws.com,ContextKeyType=string"` を付けて、`kms:Decrypt`・`kms:Encrypt`・`kms:GenerateDataKey` を確認する。

| ロール | 条件あり（パラメータストア経由） | 条件なし（直接の利用） |
|--------|----------------------------------|------------------------|
| API | `Decrypt`・`Encrypt`・`GenerateDataKey` が allowed | `Decrypt` は implicitDeny |
| ジョブ | `Decrypt` が allowed。`Encrypt`・`GenerateDataKey` は implicitDeny | `Decrypt` は implicitDeny |

**シミュレーターの限界**: 見るのは、ロールの IAM のポリシーだけ。AWS の管理の鍵（`alias/aws/ssm`）のキーポリシーは、評価しない。実際に、暗号化・復号できるかは、秘密情報を使う処理が入ったときに、確かめる（足りなければ、`AccessDeniedException`）。

**本番サイトは、本番のデプロイ（`main` へのマージ）のあとに、パスを `/sfm/production/` にして、同じ確認を行う**（未確認）。アカウント ID は、記録しない（リポジトリ・Issue・PR に書かない）。

### 10.4 障害時

- 「秘密情報を読み取れませんでした」「秘密情報を保存できませんでした」が出るとき: ログの `errorName`（エラーの種類の名前だけ。値・AWS のエラーの内容は、ログに出さない）を確認する。`AccessDeniedException` なら、10.3 の IAM と、暗号化の鍵の権限を確認する。`ThrottlingException` は、時間をおいて、再び試す。
- 認証に失敗する（接続先の認証情報を、AWS で更新した直後）: アプリは、認証の失敗で、すぐ取り直す。それでも失敗するときは、最長 5 分待つ。

## 11. 農業情報基盤との連携の準備・確認（ADR-0024）

農業情報基盤（NGSI-LD）への連携は、画面（SC-11）の「連携先の設定」で、接続先・テナント・context を設定し、有効にする。基盤側の準備（QuantumLeap への購読）と確認の手順は、[federation-platform-setup.md](./federation-platform-setup.md)（ユーザーが実行。ADR-0024）。基盤は、ふだん停止していて、停止中は連携が「保留」になる（破棄の期限は、既定 30 日。設定で変えられる）。
