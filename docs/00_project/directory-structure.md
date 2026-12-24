# ディレクトリ構成

目的: リポジトリ全体と `docs/` のディレクトリ構成、および各ディレクトリの役割を示す。

## リポジトリ全体

```text
smart-farm-monitoring/
├── .github/       # GitHub 設定（ISSUE_TEMPLATE/ の Issue テンプレート、pull_request_template.md の PR テンプレート、workflows/ の CI（ci.yml）と、開発サイト・本番サイトのデプロイ（deploy-development.yml・deploy-production.yml）、日本語フォントのキャッシュを作る warm-font-cache.yml、actions/ の再利用できる手順〔install-japanese-fonts: E2E・負荷テストの日本語フォント〕）
├── docs/          # ドキュメント
├── src/
│   ├── backend/   # バックエンド（Hono）
│   │   ├── domain/          # ドメイン層（評価エンジン・通知の規則・日ごとの収穫数〔harvest/〕・取り込みの結果の集計〔ingestion/〕など。純粋なロジック）
│   │   ├── application/     # アプリケーション層（ユースケース）とポート（ports/）。simulation/ は、シミュレーション（一日を通して変化するデータの生成）
│   │   ├── infrastructure/  # インフラ層（ポートのアダプタ。common/（アダプタ共通の規則: 観測値・手動入力・介入記録の絞り込みと並べ替え、ページ分割）・local/（repositories/ に集約ごとの Repository）・dynamodb/（DynamoDB の Repository。ADR-0007）・cognito/（Cognito の認証と資格情報。ADR-0008）・ssm/（パラメータストアの秘密情報。ADR-0016 の D-55）・http/（ファイルサーバー〔HTTP〕の接続先の検査と接続テスト。ADR-0022）・s3/（自前のファイルサーバーの保管先〔S3〕。ADR-0027）・web-push/（Web Push の実配信。送信の関数とライブラリの型の宣言を含む。ADR-0019 の D-36）・format-profiles/・logging/）
│   │   ├── presentation/    # 提示層（Hono アプリ・ルート・領域ごとのハンドラ・認証認可・共通エラー）
│   │   └── runtime/         # 実行形態（設定・組み立て〔container.ts は設定の合成と組み合わせだけ。container-types.ts・build-storage.ts・build-identity.ts・build-adapters.ts・build-services.ts・dev-controls.ts・seed-demo.ts に分ける〕・Node サーバー・Lambda ハンドラ・終了処理 shutdown.ts・バックアップのコマンドの入口。simulate-cli.ts・simulate-main.ts は `pnpm simulate`、dev-file-server*.ts は `pnpm dev:file-server`）
│   ├── frontend/  # フロントエンド（React + Vite の SPA。config.ts＝一覧の件数などの設定値、pages/〔設備管理は `pages/equipment/` に、フォーム・表・ダイアログなどの部品を分ける〕・components/・hooks/・api/・auth/・router/・push/・i18n/・styles/、public/＝サービスワーカー・マニフェスト・アプリのアイコン・テーマの初期適用スクリプト、third-party-licenses.json＝画面に表示するライセンス情報〔`pnpm licenses:generate` が出力。コミットする。ADR-0030〕）
│   └── shared/    # 共通コード（constants/・schemas/ の定数・Zod スキーマ・型（取り込みは ingestion-connection・-credentials・-logs・-federation に分け、ingestion.ts が再エクスポート）、errors.ts・time.ts・omit-undefined.ts・criteria-text.ts・criteria-bands.ts・criteria-indicators.ts・observation-list-period.ts・date-range.ts などの補助）
├── infra/         # IaC（AWS CDK。顧客評価環境のサーバーレス構成。bin/ のエントリ・lib/ のスタック（評価環境・証明書・GitHub の OIDC・データ（DynamoDB））・test/ のテスト。API の Lambda は、バックエンド本体 `src/backend/runtime/lambda.ts` を、esbuild でまとめて配る。ADR-0006・ADR-0007・ADR-0009）
├── scripts/       # 補助スクリプト（e2e-parallel.ts・e2e-parallel-args.ts: E2E の並列実行。generate-licenses.ts・license-notices.ts: 画面に表示するライセンス情報の出力。ADR-0030。generate-app-icons.ts: アプリのアイコンの出力。federation-subscriptions.ts・federation-subscriptions-lib.ts: 農業情報基盤への QuantumLeap の購読の作成。`pnpm federation:subscriptions`。ADR-0024）
├── tests/
│   ├── unit/          # 単体テスト（src/ と同じ階層構成: backend・frontend・shared）
│   ├── integration/   # 結合テスト
│   ├── e2e/           # E2E テスト（Playwright。UC-NN-<英語の概略名>.ts と scenario-<英語の概略名>.ts。補助は support/）
│   ├── stress/        # 負荷テスト（Playwright。stress-NN-<英語の概略名>.ts。補助は support/: データ規模 scale.ts・データ投入 seed-data.ts・サーバー起動 stress-server.ts・許容時間 limits.ts・計測 recorder.ts・結果ログ report-log.ts・手動入力の計測日時 observed-at.ts など）
│   ├── smoke/         # サーバーレス環境（評価環境）のスモークテスト・性能の実測（Playwright。smoke-NN-<英語の概略名>.ts。認証の確認は auth/auth-NN-<英語の概略名>.ts（`pnpm test:smoke:auth`）。補助は support/: 接続先・認証情報 smoke-env.ts・画面操作 smoke-ui.ts・結果ログ smoke-report.ts など。計測と許容時間は、tests/stress/support/ を共有）
│   ├── csp/           # 画面の CSP の確認（Playwright。csp-NN-<英語の概略名>.ts。本番ビルドの画面に CSP を付けて、主な画面を一巡する。`pnpm test:csp`）
│   ├── fixtures/      # テストデータ（合成データ。HTTP のテスト用ファイルサーバーに置くファイル）
│   └── support/       # テストの補助（組み立て・データ生成・API のスタブ。画面の単体テスト用は frontend.ts・management-frontend.ts。HTTP のテスト用ファイルサーバーは http-file-server.ts・http-test-files.ts。DynamoDB のテスト用は、DynamoDB Local の用意 dynamodb-local-global-setup.ts・テーブルの作成 dynamodb-test-database.ts。Cognito のテスト用は、偽の Cognito fake-cognito.ts）
├── test-result/   # テストの出力（Git 管理外。カバレッジ・レポート・E2E_VIDEO=1 のときの動画）。テストの結果ログ（stresstest.result.log・smoketest.result.log）も、実行のたびに出力される
├── dist/          # ビルドの出力（Git 管理外）
└── .local-data/   # ローカル実行のデータ（Git 管理外。ファイル永続化）
```

各ディレクトリの詳細は、層の責務を [architecture.md](../10_design/architecture/architecture.md) 4 章、パッケージの構成を `package.json`・`pnpm-workspace.yaml`、テストを [test-spec/](../30_quality/test-spec/README.md) で参照する。

ルート直下の主なファイルは次のとおり。

| ファイル | 役割 |
|----------|------|
| `README.md` | プロジェクトの入口（概要・目的・ドキュメントへの案内・ライセンス） |
| `AGENTS.md` | AIエージェント向けの作業ルール。詳細は `docs/` に書き、ここからは参照のみとする |
| `.env.example` | 必要な環境変数の一覧（値はダミー） |
| `.gitignore` | Git管理対象外のファイルの定義 |
| `.gitattributes` | 行末の指定（LF に統一。Windows の `core.autocrlf` に依らず、チェックアウトを LF にする） |
| `package.json`・`pnpm-workspace.yaml`・`pnpm-lock.yaml` | pnpm ワークスペース（ルートはツール類、`src/` 配下の3つがアプリのパッケージ、`infra/` が IaC のパッケージ）とスクリプト |
| `tsconfig.json` | TypeScript の共通設定（各パッケージが継承） |
| `eslint.config.js`・`.oxlintrc.json`・`.prettierrc`・`.prettierignore`・`.editorconfig` | Lint（ESLint と、アクセシビリティ用の oxlint）・フォーマットの設定 |
| `vitest.config.ts`・`playwright.config.ts`・`playwright.stress.config.ts`・`playwright.csp.config.ts`・`playwright.smoke.config.ts`・`playwright.smoke-auth.config.ts` | 単体・結合テスト（カバレッジ）、E2E テスト、負荷テスト（`pnpm test:stress`）、画面の CSP の確認（`pnpm test:csp`）、評価環境の性能の実測（`pnpm test:smoke`）・認証の確認（`pnpm test:smoke:auth`。`tests/smoke/auth/`）の設定 |
| `dev-ports.ts` | 開発サーバーのポート（Vite 5173・バックエンド 8787。環境変数 `E2E_PORT_OFFSET` で、両方をずらせる）。`playwright.config.ts` と `src/frontend/vite.config.ts` が共有する |

## docs/ の構成

```text
docs/
├── 00_project/       # プロジェクト全般・管理
├── 10_design/        # 設計
│   ├── requirements/   # 要件（RFP・確認事項・機能・非機能・ユースケース）
│   ├── architecture/   # アーキテクチャ・システム構成・HITL・セキュリティ設計
│   ├── data/           # データの流れ・データモデル・データ項目定義・ロボットと環境センサーのデータ定義
│   ├── functions/      # 機能（画面・API・処理の振る舞い）
│   ├── viewpoint/      # ロボット・ハウスの健全性の評価観点・判断基準
│   └── adr/            # 設計判断の記録（ADR）
├── 20_development/   # 実装・開発規約
├── 30_quality/       # テスト・品質保証
│   └── test-spec/      # テスト仕様書集（種類・UC ごと）
│       ├── e2e/          # E2E テストの仕様（UC ごと。scenarios.md はシナリオ）
│       └── unit-integration/  # 単体・結合テストの仕様（層ごと）
└── 40_operations/    # 運用・保守・リリース
```

| ディレクトリ | 内容 | 置くもの（例） |
|--------------|------|----------------|
| [00_project](./) | プロジェクト全般・管理 | 概要、ゴール、用語集、よく使うコマンド、ディレクトリ構成、ドキュメント運用、ドキュメント一覧 |
| [10_design/requirements](../10_design/requirements/) | 要件（何を作るか） | RFP、確認事項、機能要件、非機能要件、ユースケース |
| [10_design/architecture](../10_design/architecture/) | 基本設計・構成（どう作るか） | システム全体像、アーキテクチャ設計、セキュリティ設計 |
| [10_design/data](../10_design/data/) | データ設計 | データの流れ、データモデル、データ項目定義、ロボットと環境センサーのデータ定義 |
| [10_design/functions](../10_design/functions/) | 機能ごとの仕様（各機能がどう動くか） | 機能仕様書 |
| [10_design/viewpoint](../10_design/viewpoint/) | ロボット・ハウスの健全性の評価観点・判断基準 | 評価観点、判断基準（閾値・区分）、基準の根拠 |
| [10_design/adr](../10_design/adr/) | 設計判断の記録（ADR） | `NNNN-タイトル.md` |
| [20_development](../20_development/) | 実装・開発規約 | コーディング規約、セキュリティ・機密情報、開発環境構築手順 |
| [30_quality](../30_quality/) | テスト・品質保証 | テスト計画、テスト方針 |
| [30_quality/test-spec](../30_quality/test-spec/) | テスト仕様書集 | 負荷テストの仕様（種類・UC ごとの仕様） |
| [40_operations](../40_operations/) | 運用・保守・リリース | Git・ブランチ・PR運用、運用手順（operations.md）、バックアップ・復元（backup-restore.md）、デプロイ手順、リリース手順 |

- ファイル単位の一覧は [document-index.md](./document-index.md) を参照する
- ドキュメントの置き方・書き方・更新の決まりは [documentation-guidelines.md](./documentation-guidelines.md) を参照する
