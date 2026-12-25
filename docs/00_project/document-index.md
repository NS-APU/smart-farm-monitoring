# ドキュメント一覧

目的: `docs/` 以下のドキュメントの一覧と、それぞれの内容を示す。ドキュメントを追加・移動・削除したら、この表を更新する。

ディレクトリごとの役割は [directory-structure.md](./directory-structure.md) を参照する。

| ディレクトリ | ドキュメント | 内容 |
| --- | --- | --- |
| [00_project](./) | [project-overview.md](./project-overview.md) | プロジェクト全体のオーバービュー |
| | [goals.md](./goals.md) | ゴール・達成したいこと |
| | [glossary.md](./glossary.md) | 用語集 |
| | [directory-structure.md](./directory-structure.md) | ディレクトリ構成 |
| | [commands.md](./commands.md) | よく使うコマンド |
| | [documentation-guidelines.md](./documentation-guidelines.md) | ドキュメント運用ルール |
| | [document-index.md](./document-index.md) | ドキュメント一覧（本書） |
| [10_design/requirements](../10_design/requirements/) | [rfp.md](../10_design/requirements/rfp.md) | RFP（発注者の要求と要件定義への橋渡し） |
| | [open-questions.md](../10_design/requirements/open-questions.md) | 確認事項・未確定事項（受注者が付け加えた備忘録。RFP の要求ではない） |
| | [functional-requirements.md](../10_design/requirements/functional-requirements.md) | 機能要件 |
| | [non-functional-requirements.md](../10_design/requirements/non-functional-requirements.md) | 非機能要件 |
| | [use-cases.md](../10_design/requirements/use-cases.md) | ユースケース |
| [10_design/architecture](../10_design/architecture/) | [system-overview.md](../10_design/architecture/system-overview.md) | システム全体像 |
| | [architecture.md](../10_design/architecture/architecture.md) | アーキテクチャ設計 |
| | [human-in-the-loop.md](../10_design/architecture/human-in-the-loop.md) | 人が判断に関与する仕組み（異常のライフサイクル、人の入力と評価への反映） |
| | [security-design.md](../10_design/architecture/security-design.md) | セキュリティ設計（秘密情報・認証・認可・外部の接続先・公開のエンドポイント・開発・運用の安全装置・デプロイの認証・環境ごとのデータ） |
| [10_design/data](../10_design/data/) | [data-flow.md](../10_design/data/data-flow.md) | データの流れ |
| | [data-model.md](../10_design/data/data-model.md) | データモデル（論理モデルと DynamoDB の物理設計の案） |
| | [data-dictionary.md](../10_design/data/data-dictionary.md) | データ項目定義（データ辞書） |
| | [robot-data-definition.md](../10_design/data/robot-data-definition.md) | 収穫ロボットのデータ定義（確定。項目・ファイルの構造・累積の値の扱い・ステータスコード・サンプル） |
| | [environment-sensor-data-definition.md](../10_design/data/environment-sensor-data-definition.md) | 環境センサーのデータ定義（確定。項目・ファイルの構造・運用の仮定・サンプル） |
| | [ngsi-ld-context.jsonld](../10_design/data/ngsi-ld-context.jsonld) | 農業情報基盤の連携の context（JSON-LD。独自の型・属性の定義。ADR-0024） |
| [10_design/functions](../10_design/functions/) | [functional-specification.md](../10_design/functions/functional-specification.md) | 機能仕様書（画面・API・非同期処理の振る舞い） |
| | [ui-design-guidelines.md](../10_design/functions/ui-design-guidelines.md) | UI デザイン方針（方向性・デザイントークン・状態の表し方と色覚への配慮・アイコン・共通のレイアウト・守ること） |
| | [dev_spec.md](../10_design/functions/dev_spec.md) | 開発仕様書（ポート／アダプタ、ローカル実行構成、暫定仕様の対応表、UC と画面・API・ジョブの対応、処理の流れ） |
| [10_design/viewpoint](../10_design/viewpoint/) | [viewpoint-overview.md](../10_design/viewpoint/viewpoint-overview.md) | 健全性評価の観点（概要・記載形式・観点一覧） |
| | [evaluation.md](../10_design/viewpoint/evaluation.md) | 観点に共通する評価方針 |
| | [robot-health.md](../10_design/viewpoint/robot-health.md) | ロボットの健全性の観点（収穫精度・収穫速度・操作性・メンテナンス性・コスト効率・安全性・耐久性） |
| | [house-health.md](../10_design/viewpoint/house-health.md) | ハウスの健全性の観点（環境適応性） |
| | [operation-health.md](../10_design/viewpoint/operation-health.md) | 評価の運用面の観点（データ活用度合い・満足度） |
| [10_design/adr](../10_design/adr/) | [0001-modular-monolith-ports-and-adapters.md](../10_design/adr/0001-modular-monolith-ports-and-adapters.md) | ADR-0001 モジュラーモノリスとポート・アダプタ構成（承認） |
| | [0002-deployment-serverless.md](../10_design/adr/0002-deployment-serverless.md) | ADR-0002 デプロイ構成は、サーバーレスを基本とする（承認） |
| | [0003-ingestion-adapter-and-provisional-spec.md](../10_design/adr/0003-ingestion-adapter-and-provisional-spec.md) | ADR-0003 取り込みの取得・解釈の分離と仕様の仮決め（承認） |
| | [0004-federation-outbox-standalone.md](../10_design/adr/0004-federation-outbox-standalone.md) | ADR-0004 農業情報基盤との連携を連携キューによる非同期方式にする（承認） |
| | [0005-tech-stack.md](../10_design/adr/0005-tech-stack.md) | ADR-0005 技術スタックを TypeScript・Hono・React・DynamoDB 等で確定する（承認） |
| | [0006-iac-cdk-and-same-origin-delivery.md](../10_design/adr/0006-iac-cdk-and-same-origin-delivery.md) | ADR-0006 IaC に AWS CDK を使い、画面と API を CloudFront の同じオリジンで配信する（承認） |
| | [0007-dynamodb-table-design.md](../10_design/adr/0007-dynamodb-table-design.md) | ADR-0007 DynamoDB のテーブルを、観測値の専用テーブルと、そのほかの集約テーブルに分ける（承認） |
| | [0008-cognito-authentication.md](../10_design/adr/0008-cognito-authentication.md) | ADR-0008 認証に Amazon Cognito を使い、資格情報は Cognito、ロールは DynamoDB に持つ（承認） |
| | [0009-lambda-production-assembly.md](../10_design/adr/0009-lambda-production-assembly.md) | ADR-0009 API の Lambda で、本番モード（DynamoDB・Cognito）の組み立てを動かす（承認。6 章は ADR-0010 で置換） |
| | [0010-client-ip-from-cloudfront-function.md](../10_design/adr/0010-client-ip-from-cloudfront-function.md) | ADR-0010 利用者の IP は、CloudFront の Function でヘッダーに入れて、Lambda が読む（承認） |
| | [0011-jobs-eventbridge-lambda.md](../10_design/adr/0011-jobs-eventbridge-lambda.md) | ADR-0011 ジョブ（JB-01〜JB-05）を、EventBridge から Lambda で実行し、DynamoDB のロックで重複を防ぐ（承認） |
| | [0012-demo-data-and-s3-file-server-mock.md](../10_design/adr/0012-demo-data-and-s3-file-server-mock.md) | ADR-0012 評価環境のデモデータは、ファイルサーバーのモック（S3）と、手元のコマンドで用意する（承認） |
| | [0013-environments-and-access-control.md](../10_design/adr/0013-environments-and-access-control.md) | ADR-0013 評価環境は、開発サイトと本番サイトに分け、ログイン必須・管理者／一般の 2 ロールで制御する（承認） |
| | [0014-defer-evaluation-on-manual-entry-write.md](../10_design/adr/0014-defer-evaluation-on-manual-entry-write.md) | ADR-0014 手動入力の保存・削除の評価の再計算を、AWS では、応答から外し、定期の評価（JB-02）に任せる。手動入力は、「現在」だけ、応答の前に評価する（承認） |
| | [0015-provisional-policy-external-specs.md](../10_design/adr/0015-provisional-policy-external-specs.md) | ADR-0015 ファイルサーバー・ファイル仕様・農業情報基盤は、回答を待たず、暫定の方針で進める（承認） |
| | [0016-ingestion-federation-rules.md](../10_design/adr/0016-ingestion-federation-rules.md) | ADR-0016 取り込み・連携の規則を、恒久の仕様にする（承認） |
| | [0017-evaluation-rules.md](../10_design/adr/0017-evaluation-rules.md) | ADR-0017 評価・観点・メトリクスの規則を、恒久の仕様にする（承認） |
| | [0018-manual-input-and-data-rules.md](../10_design/adr/0018-manual-input-and-data-rules.md) | ADR-0018 手動入力・データの扱いの規則を、恒久の仕様にする（承認） |
| | [0019-notification-rules.md](../10_design/adr/0019-notification-rules.md) | ADR-0019 通知の規則を、恒久の仕様にする（承認） |
| | [0020-authentication-rules.md](../10_design/adr/0020-authentication-rules.md) | ADR-0020 認証の規則（ログインの制限・パスワード）を、恒久の仕様にする（承認） |
| | [0021-nonfunctional-ops-doc-rules.md](../10_design/adr/0021-nonfunctional-ops-doc-rules.md) | ADR-0021 非機能・運用・文書の規則を、恒久の仕様にする（承認） |
| | [0022-file-server-http-connection-provisional.md](../10_design/adr/0022-file-server-http-connection-provisional.md) | ADR-0022 ファイルサーバーの接続（HTTP）の暫定設計（設定の項目・接続テスト・内部のアドレスの拒否・Lambda からのアクセス手段の比較。承認） |
| | [0023-http-file-source-per-equipment-file.md](../10_design/adr/0023-http-file-source-per-equipment-file.md) | ADR-0023 HTTP のファイルサーバーの取得を、設備ごとのファイルパスで行う（設備のファイルパス・HTTP の一覧・取得・接続テストの動作。承認） |
| | [0024-agri-platform-federation-ngsi-ld.md](../10_design/adr/0024-agri-platform-federation-ngsi-ld.md) | ADR-0024 農業情報基盤との連携を、NGSI-LD（Orion-LD）の upsert で行う（データモデル・設定・認証なし・停止中の運用） |
| | [0025-demo-http-file-feed.md](../10_design/adr/0025-demo-http-file-feed.md) | ADR-0025 デモの取り込みを、HTTP のファイル配信（Lambda の Function URL）に置き換える（認証なし・合成データだけ・3 つの PR に分ける） |
| | [0026-per-equipment-file-server-connection.md](../10_design/adr/0026-per-equipment-file-server-connection.md) | ADR-0026 ファイルサーバーの接続を、設備ごとに持つ（保存先・認証情報の参照名・権限・API・失敗の分離・移行・2 つの PR に分ける） |
| | [0027-self-hosted-file-server.md](../10_design/adr/0027-self-hosted-file-server.md) | ADR-0027 ファイルサーバーを、こちらで用意する（S3 + Lambda の Function URL。ロボットが PUT で置き、取り込みが GET・HEAD で読む。トークン 2 種類・独立したスタック） |
| | [0028-dashboard-improvement.md](../10_design/adr/0028-dashboard-improvement.md) | ADR-0028 ダッシュボードを改善する（「現在」を重点 2 観点だけにし、基準を観点ごとにする・収穫量の表示・カードと内訳・推奨アクションの帯・データの情報） |
| | [0029-status-metric-current-only.md](../10_design/adr/0029-status-metric-current-only.md) | ADR-0029 ステータスのメトリクスを、収穫速度の「現在」だけで扱う（収穫速度の期間の評価・メンテナンス性・耐久性では、判定にも表示にも使わない） |
| | [0030-third-party-licenses-display.md](../10_design/adr/0030-third-party-licenses-display.md) | ADR-0030 画面に含まれるオープンソースのライセンスを、画面から確認できるようにする（対象・出力の作り方・ユーザーメニューのダイアログ・単体テストで最新を保証） |
| | [0031-per-equipment-auto-ingestion.md](../10_design/adr/0031-per-equipment-auto-ingestion.md) | ADR-0031 自動取り込みの有効・無効を、取り込み元ごとから設備ごとにする（設備ごとの「接続設定」ダイアログで、ファイルパス・取得間隔・自動取り込み・接続を設定する） |
| | [0032-status-trend-final-status.md](../10_design/adr/0032-status-trend-final-status.md) | ADR-0032 ステータスの推移は、最終ステータス（通知・連携と同じ履歴）のままにする（「現在」の評価を持つ観点は、その旨を注記する） |
| | [0033-notify-per-current-and-period.md](../10_design/adr/0033-notify-per-current-and-period.md) | ADR-0033 通知は、「現在」と「期間の評価」のそれぞれの悪化で判定する（評価の種類ごとの履歴・通知に評価の種類を保存・連携と評価の推移は最終ステータスのまま・確認用シナリオ） |
| | [0034-job-failure-alarms.md](../10_design/adr/0034-job-failure-alarms.md) | ADR-0034 ジョブの Lambda の失敗を、CloudWatch のアラームで記録する（Errors・Throttles の各 1 件・通知なし・コンソールで確認・費用の見込み・見直しの条件） |
| | [0035-audit-failure-does-not-fail-operation.md](../10_design/adr/0035-audit-failure-does-not-fail-operation.md) | ADR-0035 変更履歴（監査）の記録の失敗は、ログに残し、操作の結果は変えない（欠落の許容範囲・検知・見直しの条件） |
| | [0036-human-intervention-records.md](../10_design/adr/0036-human-intervention-records.md) | ADR-0036 人の介入を、1 件ずつ記録し、集計・可視化する（介入記録・時間・人数・待ち時間の定義・通知との関係・権限・MTTR との関係・農業情報基盤への連携） |
| | （今後追加） | 設計判断の記録（ADR） |
| [20_development](../20_development/) | [coding-standards.md](../20_development/coding-standards.md) | コーディング規約 |
| | [security.md](../20_development/security.md) | セキュリティ・機密情報（方針） |
| [30_quality](../30_quality/) | [test-policy.md](../30_quality/test-policy.md) | テスト方針 |
| | [test-spec/README.md](../30_quality/test-spec/README.md) | テスト仕様書集の目次（種類・構成・読み方） |
| | [test-spec/e2e/](../30_quality/test-spec/e2e/)（`UC-01-view-dashboard.md` ほか UC ごとに 26 ファイル） | E2E テストの仕様（UC ごと。対応するテストファイル・テストの概要・テスト詳細・詳細を持たないテストの一覧） |
| | [test-spec/e2e/scenarios.md](../30_quality/test-spec/e2e/scenarios.md) | E2E のシナリオテストの仕様（複数の UC・利用者をまたぐシナリオと、画面の部品ごとのシナリオ） |
| | [test-spec/unit-integration/](../30_quality/test-spec/unit-integration/README.md)（層ごとに 8 ファイル） | 単体・結合テストの仕様（層ごと。対象のコード・概要・関連する UC・テスト詳細・詳細を持たないテストの一覧。README は構成と読み方） |
| | [test-spec/stress.md](../30_quality/test-spec/stress.md) | 負荷テストの仕様（目的・共通の仕様・許容時間と根拠・データ規模・テスト・制約・実行方法） |
| | [test-spec/smoke.md](../30_quality/test-spec/smoke.md) | サーバーレス環境のスモークテストの仕様（共通の仕様・テスト・認証の確認） |
| | [test-spec/csp.md](../30_quality/test-spec/csp.md) | 画面の CSP の確認の仕様 |
| | [test-spec/traceability.md](../30_quality/test-spec/traceability.md) | UC・FR・NFR とテストの対応（トレーサビリティ） |
| | [test-spec/support.md](../30_quality/test-spec/support.md) | テストの共通の検査・補助・設定の仕様 |
| [40_operations](../40_operations/) | [git-workflow.md](../40_operations/git-workflow.md) | Git・ブランチ・PR運用 |
| | [operations.md](../40_operations/operations.md) | 運用手順（環境ごとの設定・起動停止・ログの見方・異常の通知への対応・定期作業・配信の前提。評価環境（AWS）のデプロイ・ロールバック・初期ユーザー・データの初期化・障害時の確認） |
| | [federation-platform-setup.md](../40_operations/federation-platform-setup.md) | 農業情報基盤との連携の準備・確認の手順（基盤側の確認 6 点。ADR-0024。ユーザーが実行） |
| | [ai-agent-workflow.md](../40_operations/ai-agent-workflow.md) | AI エージェントの作業手順（このプロジェクト固有。Projects の操作・動作確認のポート・PR の定型・公開リポジトリで書かないもの） |
| | [simulation.md](../40_operations/simulation.md) | シミュレーション（一日を通して変化するデータの投入）の手順（`pnpm simulate`・`pnpm dev:file-server`。標準シナリオ・時間の進め方・安全のための制限・ローカルと開発サイトでの手順・自分のシナリオ） |
| | [backup-restore.md](../40_operations/backup-restore.md) | バックアップ・復元の手順（ローカル実行・評価環境の DynamoDB（PITR・オンデマンド・復元）） |
