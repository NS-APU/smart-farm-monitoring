# 開発仕様書

目的: アプリを実装・テストするための仕様詳細を定める。ディレクトリ・パッケージ構成、モジュールとポート／アダプタの対応、AWS なしで動かすローカル実行構成、未確定事項の暫定仕様（採用値と根拠）、ユースケースと画面・API・ジョブの対応、テスト構成を示す。

> **この文書の位置づけ**
> - 画面・API・ジョブの振る舞いは [functional-specification.md](./functional-specification.md)、構成の方針は [architecture.md](../architecture/architecture.md)、データ項目は [data-dictionary.md](../data/data-dictionary.md)、観点・判断基準は [viewpoint/](../viewpoint/) に従う。ここには**重複して書かず**、開発のために決めた事項（構成、ローカル実行、暫定の採用値、テスト）のみを書く
> - 要件・ユースケース・設計のうち、発注者への確認が必要な事項（Q-番号）は、4章に**暫定の採用値と根拠**を示す。確認の結果で変わる場合は、4章の「実装の場所」の1か所（設定・定数・アダプタ）を変える
> - 基礎部分（本書の初版）に続き、全ユースケース（UC-01〜UC-24）を実装した。実装した範囲と、残りの課題は、8章に示す
> - 作成した日: 2026-10-09。技術スタックは [ADR-0005](../adr/0005-tech-stack.md) に従う

## 1. ディレクトリ・パッケージ構成

### 1.1 リポジトリ構成

[directory-structure.md](../../00_project/directory-structure.md) に従い、`src/`（backend・frontend・shared）と `tests/` に分ける。

```text
smart-farm-monitoring/
├── package.json / pnpm-workspace.yaml / pnpm-lock.yaml   # pnpm ワークスペースのルート（ツール類は開発用の依存）
├── tsconfig.json                 # TypeScript の共通設定（各パッケージが継承）
├── eslint.config.js / .oxlintrc.json / .prettierrc / .prettierignore / .editorconfig
├── vitest.config.ts              # 単体・結合テスト、カバレッジ
├── playwright.config.ts          # E2E テスト
├── playwright.stress.config.ts   # 負荷テスト（`pnpm test:stress`。6.5）
├── playwright.csp.config.ts      # 画面の CSP の確認（`pnpm test:csp`。6.7）
├── playwright.smoke.config.ts    # サーバーレス環境のスモークテスト・性能の実測（`pnpm test:smoke`。手動実行。6.6）
├── dev-ports.ts                  # 開発サーバーのポート（Vite 5173・バックエンド 8787。環境変数 E2E_PORT_OFFSET で、両方をずらせる）。playwright.config.ts と vite.config.ts が共有
├── .env.example                  # 環境変数の一覧（ダミー値）
├── src/
│   ├── shared/                   # @smart-farm/shared: フロントエンドとバックエンドで共有する定数・スキーマ・型
│   │   ├── constants/            #   ステータス・観点・データ項目・メトリクス・権限・並べ替え・入力の上限
│   │   ├── schemas/              #   Zod スキーマと型（設備・観測値・評価・判断基準・通知・認証・API・取り込み・監査）
│   │   ├── errors.ts             #   共通のエラー型（AppError）と、検証・重複の生成関数
│   │   └── time.ts・omit-undefined.ts・criteria-text.ts   #   時間の単位・タイムゾーン、値が undefined のキーを除く関数、判断基準の文言
│   ├── backend/                  # @smart-farm/backend: Hono のバックエンド
│   │   ├── domain/               #   ドメイン層（評価エンジン、通知の規則、品質判定）。外部に依存しない純粋なロジック
│   │   ├── application/          #   アプリケーション層（ユースケース）とポート
│   │   ├── infrastructure/       #   インフラ層（ポートのアダプタ。ローカル実装（local/repositories/ に集約ごとの Repository）、FormatProfile、ログ）
│   │   ├── presentation/         #   提示層（Hono アプリ、ルート、領域ごとのハンドラ、認証・認可、共通エラー）
│   │   └── runtime/              #   実行形態（設定、組み立て、Node サーバー、Lambda ハンドラ）
│   └── frontend/                 # @smart-farm/frontend: React + Vite の SPA（pages/・components/・hooks/・api/・auth/・router/・push/・i18n/・styles/。public/ はサービスワーカー・マニフェスト・アプリのアイコン・テーマの初期適用スクリプト）
├── tests/
│   ├── unit/{shared,backend,frontend}/   # 単体テスト（src/ と同じ階層構成）
│   ├── integration/                      # 結合テスト（Hono アプリ・サービス・Repository の契約）
│   ├── e2e/                              # E2E テスト（Playwright。UC-NN-<英語の概略名>.ts と scenario-<英語の概略名>.ts。補助は support/）
│   ├── stress/                           # 負荷テスト（Playwright。stress-NN-<英語の概略名>.ts。補助は support/。6.5）
│   ├── smoke/                            # サーバーレス環境のスモークテスト・性能の実測（Playwright。smoke-NN-<英語の概略名>.ts。補助は support/。6.6）
│   ├── fixtures/                         # 合成データ（HTTP のテスト用ファイルサーバーに置くファイル）
│   └── support/                          # テストの補助（組み立て・データ生成・API のスタブ・画面の単体テストの描画）
├── scripts/                      # 補助スクリプト（e2e-parallel.ts・e2e-parallel-args.ts: E2E の並列実行）
└── test-result/                  # テストの出力（Git 管理外。カバレッジ、スクリーンショット、レポート、E2E_VIDEO=1 のときの動画）
```

### 1.2 パッケージ

| パッケージ | パス | 役割 | 主な依存 |
|------------|------|------|----------|
| （ルート） | `/` | ツール（TypeScript、Vitest、Playwright、ESLint、Prettier）とテストの依存。アプリのコードは持たない | 開発用の依存のみ |
| `@smart-farm/shared` | `src/shared/` | 定数・Zod スキーマ・型・共通のエラー。画面と API で同じ検証を使う（FR-4.1、FR-5.7）。サブパス公開（`@smart-farm/shared/schemas/criteria` のように、`index.ts` を介さない） | zod |
| `@smart-farm/backend` | `src/backend/` | ドメイン・アプリケーション・インフラ・提示・実行形態 | hono、@hono/node-server、@hono/aws-lambda、web-push（3.6.7。Web Push の送信）、zod、shared |
| `@smart-farm/frontend` | `src/frontend/` | SPA | react、react-dom、zod、shared。開発: vite、@vitejs/plugin-react |

- 共通コードは、`exports: { "./*": "./*.ts" }` で、TypeScript のソースを直接公開する。ビルドなしで、Vite・Vitest・Node（型の除去）・tsc が同じソースを読む
- 本体のコードは、拡張子つきの相対 import（`./x.ts`）と `import type` を使う（Node 24 の型の除去、`verbatimModuleSyntax`、`erasableSyntaxOnly` と整合させるため。`enum`・namespace・パラメータプロパティは使わない）

### 1.3 実行環境・バージョン

| 項目 | 内容 |
|------|------|
| Node.js | `engines: >=24`。コードは Node 24 の機能の範囲で書く（開発機は v25.9.0。同じコードで動作を確認した）。バックエンドは、Node の型の除去で、ビルドなしで `.ts` を直接実行する（`node --disable-warning=ExperimentalWarning src/backend/runtime/main.ts`） |
| pnpm | 12.8.2（`packageManager`）。ロックファイル `pnpm-lock.yaml` で固定。pnpm の新しい版の公開から一定時間以内のパッケージを拒否する設定（供給網の保護）が有効で、その範囲外の版は使えない。回避するための除外設定は追加しない。`pnpm-workspace.yaml` に、ライセンス対応の `overrides`（`lightningcss: '-'`。Vite 8 が必須の依存として宣言する MPL-2.0 のパッケージを導入しない。1.5）と、`allowBuilds`（`esbuild: false`。インストール時スクリプトを実行しない）を置く |
| TypeScript | 6.0.3（`~6.0.3`）。ADR-0005 は「6系または7系。周辺ツールの対応を確認して決める」。typescript-eslint 8.71 が TypeScript 6.1 未満のみ対応のため、6.0 系を採用した |
| ESLint | 9.39.5（flat config、typescript-eslint 8.71 の `strictTypeChecked` + `stylisticTypeChecked`、react-hooks 7）。ESLint 10 は採用していない（以前は、`eslint-plugin-jsx-a11y` が未対応だったため。同プラグインは、ライセンス対応で外した。ほかの依存の ESLint 10 への対応は、未確認） |
| oxlint | 1.84（`~1.84.0`）。`jsx-a11y` のルール（アクセシビリティ）の検査のみに使う。`eslint-plugin-jsx-a11y` は、axe-core（MPL-2.0）に依存するため、使わない。設定は `.oxlintrc.json`（1.4・1.5） |
| Vitest / Vite | Vitest 4.1.12（ADR-0005 の 4系）、Vite 8.3 系（`~8.3.1`）、`@vitest/coverage-v8`。CSS の最小化は esbuild（`esbuild ^0.28.0`。`src/frontend/vite.config.ts` の `build.cssMinify: 'esbuild'`。Vite の既定の lightningcss は、MPL-2.0 のため使わない） |
| Playwright | 1.64（chromium） |
| React | 19.3、`react-dom` 19.3 |
| Hono | 4.13、`@hono/node-server` 2.1、`@hono/aws-lambda` 1.0（`hono/aws-lambda` が非推奨のため、同じ Hono プロジェクトのアダプタを使う） |
| Zod | 4.6 |
| web-push | 3.6.7（固定）。Web Push の本文の暗号化（RFC 8291）と VAPID の署名・送信。**ライセンスは MPL-2.0**（弱いコピーレフト）。改変せず（`pnpm patch` などで中身を変えない）、サーバー側（Lambda）だけで使い、配布物（画面）には含めない。MPL-2.0 は 0 件にしていた運用の、唯一の例外（ユーザーが了承）。型定義は配布物にないため、使う範囲だけを `src/backend/infrastructure/web-push/web-push.d.ts` に宣言する。4.0.0 は、公開から日が浅く（2026-11-06）、見送った |

### 1.4 TypeScript・Lint・フォーマット・テストの設定

| 項目 | 内容 |
|------|------|
| tsconfig | ルートの `tsconfig.json` に共通の設定（`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noImplicitOverride`、`noFallthroughCasesInSwitch`、`noImplicitReturns`、`noUnusedLocals`、`noUnusedParameters`、`verbatimModuleSyntax`、`erasableSyntaxOnly`、`isolatedModules`）。`src/shared`・`src/backend`・`src/frontend`・`tests` の各 `tsconfig.json` が継承し、`lib`・`types`・`jsx` のみ変える |
| ESLint | `eslint.config.js`（flat config）。型情報つきの strict 系ルール、`no-console`（ログは共通のロガー）、`enum` の禁止。**依存の向きを `no-restricted-imports` で強制する**: ドメイン・共通コードは Hono・React・AWS SDK・Node 標準・外側の層を import できない。アプリケーション層は Hono・React・AWS SDK・インフラ・提示・実行形態を import できない。フロントエンドは backend を import できない |
| oxlint | `.oxlintrc.json`。`jsx-a11y` プラグインの、eslint-plugin-jsx-a11y の推奨設定と同じルール・オプション（31 ルール）のみを有効にする。`pnpm lint` は、`eslint .` に続けて `oxlint -c .oxlintrc.json src/frontend` を実行する。例外の指定は、`oxlint-disable-next-line` を使う（`eslint-disable` だと ESLint が「未使用の指示」と報告するため） |
| Prettier | `.prettierrc`（シングルクォート、100桁、末尾カンマ）。`docs/`・Markdown・`tests/fixtures/`（意図的に不正な形式のファイルを含む）・`test-result/` は対象外 |
| Vitest | `vitest.config.ts`。プロジェクトを2つ持つ: `node`（`tests/unit/{shared,backend}`・`tests/integration`）、`frontend`（`tests/unit/frontend`、jsdom）。カバレッジは v8、出力は `./test-result/coverage` |
| Playwright | `playwright.config.ts`。`tests/e2e/UC-NN-*.ts`・`tests/e2e/scenario-*.ts`、video は既定で撮らない（`E2E_VIDEO=1` で撮る）、出力は `./test-result/e2e`、HTML レポートは `./test-result/playwright-report`。バックエンドと、フロントエンド（本番ビルドを `vite preview` で配信）を起動して実行する。並列実行は `pnpm test:e2e:parallel`（6章） |

### 1.5 スクリプト

コマンドの詳細と実行結果は [commands.md](../../00_project/commands.md)。

| スクリプト | 内容 |
|------------|------|
| `pnpm test` | 単体・結合テスト（カバレッジつき）→ E2E テスト。カバレッジレポートを `./test-result/` に出力 |
| `pnpm test:unit` / `pnpm test:e2e` | それぞれのみ |
| `pnpm data:backup` | データファイル（`PERSISTENCE=file`）のバックアップ・一覧・復元（`backup`・`list`・`restore`。手順は [backup-restore.md](../../40_operations/backup-restore.md)） |
| `pnpm test:stress` | 負荷テスト（大量データの状態で、全ユースケースの操作の応答時間を計測する。6.5。結果は `./test-result/stresstest.result.log`） |
| `pnpm test:csp` | 画面の CSP の確認（本番ビルドの画面に、CloudFront と同じ CSP を付けて、主な画面を一巡し、違反が出ないことを確認する。6.7） |
| `pnpm test:smoke` | サーバーレス環境（評価環境）のスモークテスト・性能の実測（6.6。手動実行。結果は `./test-result/smoketest.result.log`） |
| `pnpm lint` / `pnpm typecheck` / `pnpm format` | ESLint と oxlint（jsx-a11y）、型検査（共通・backend・frontend・tests）、Prettier |
| `pnpm dev:backend` / `pnpm dev:frontend` / `pnpm build` | ローカルのバックエンド、Vite の開発サーバー、フロントエンドのビルド |

## 2. モジュールとポート／アダプタ

### 2.1 層と依存の向き

依存は内向き（提示・インフラ → アプリケーション → ドメイン。[architecture.md](../architecture/architecture.md) 3.2、[ADR-0001](../adr/0001-modular-monolith-ports-and-adapters.md)）。ドメインは、SDK・Hono・React に依存しない。

| 層 | ディレクトリ | 内容 |
|----|--------------|------|
| ドメイン | `src/backend/domain/` | `evaluation/`（観点の定義、メトリクスの算出、判定、集計、診断メッセージ、評価の単位ごとの評価）、`notification-rules.ts`、`observation-quality.ts`、`status-code.ts`。**純粋関数**。時刻・乱数・DB・ネットワークを使わない |
| アプリケーション | `src/backend/application/` | ユースケース（サービス）、ポートの定義（`ports/`）、ジョブ、スケジューラ、動作設定（`settings.ts`）、初期データ |
| インフラ | `src/backend/infrastructure/` | ポートの実装。`common/`（アダプタ共通の規則: 観測値・手動入力の絞り込みと並べ替え、ページ分割。ローカルと DynamoDB が共有）、`local/`（ローカルのアダプタ）、`dynamodb/`（DynamoDB の Repository。ADR-0007）、`cognito/`（Cognito の認証と資格情報。ADR-0008）、`format-profiles/`、`logging/`。そのほかの本番のアダプタ（Cognito・実ファイルサーバー等）は、同じポートの実装として、ここに追加する |
| 提示 | `src/backend/presentation/` | Hono アプリ、ルート一覧、領域ごとのハンドラ（`handlers.ts`・`viewpoint-handlers.ts`・`manual-entry-handlers.ts`、設定・管理は `admin-handlers.ts` が、`equipment-`・`status-code-`・`criteria-`・`user-`・`ingestion-`・`push-subscription-handlers.ts` をまとめる）、ミドルウェア（`middleware.ts`）、認証・認可の補助（`auth-guards.ts`）、本文・クエリの読み取り（`request-parsing.ts`）、ETag（`etag.ts`）、共通のエラー形式、開発用 API（`dev-routes.ts`）。本番の経路は、インフラ層に依存しない（ESLint で強制。開発用 API の `dev-routes.ts`・`api-deps.ts` を除く） |
| 実行形態 | `src/backend/runtime/` | 環境変数の検証（`config.ts`）、組み立て（`container.ts`）、Node サーバー、Lambda ハンドラ、起動のエントリ |

### 2.2 モジュールとユースケースの対応（ADR-0001 の8モジュール）

| モジュール | アプリケーション層のサービス | 主な責務 | UC |
|------------|------------------------------|----------|----|
| 取り込み | `ingestion/ingestion-service.ts`、`ingestion-admin-service.ts`（設定の参照・変更・状況）、`ingestion-settings.ts`、`file-server-credentials.ts`（認証情報から認証のヘッダーを組み立てる）、`equipment-connections.ts`（設備ごとの接続の保存先。設定のキー `ingestion.equipment-connections`）、`routing-file-source.ts`（設備ごとの接続と設備ごとのファイルパスで、HTTP のアダプタに振り分ける。接続が未設定の設備は、「接続先が設定されていません」の失敗にする〔共通の接続へのフォールバックはない。ADR-0026〕） | 取得 → 重複判定 → 解釈 → 検証 → 保存 → ログ → 評価の更新。再試行、失敗の通知。接続テスト。取り込み元ごとに独立して実行（定期の実行で、1つが想定外のエラーで失敗しても、他の取り込み元は実行し、エラーは、実行後にジョブへ伝える）。**設備ごとの接続の失敗は、設備ごとに分ける**（1 つの設備の失敗が他の設備を止めない。失敗した設備のファイルだけ再試行し、設備ごとの失敗のログ・最終の実行〔失敗〕を残す。通知は取り込み元ごとに 1 回。全設備の失敗は、取り込み元全体の失敗。ADR-0026）。設備ごとの接続・認証情報の管理、設備ごとの接続テスト | UC-08, 09, 15, 16, 24 |
| 設備管理 | `equipment/equipment-service.ts`、`equipment/status-code-service.ts` | 設備の登録・編集・削除（論理）・階層の取得、ステータスコードの登録・編集・削除（論理）・一覧。変更後は、評価を更新し、変更履歴に記録 | UC-12, 17 |
| 手動入力 | `manual-entry/manual-entry-service.ts`、`audit/audit-service.ts` | 検証・保存・修正・論理削除・一覧（検索・絞り込み・並べ替え・ページ分割）・変更履歴の記録と参照。保存後は、評価の更新・連携キューへの追加。項目のカタログと検証は `shared/constants/items.ts`・`shared/schemas/manual-entry.ts`（画面と共通） | UC-06, 07, 18 |
| 評価 | `evaluation/evaluation-service.ts`、`criteria-service.ts`、`criteria-admin-service.ts`（判断基準の編集・既定値へ戻す）、`scope.ts` | 観測値の読み出し → 純粋関数の評価 → 保存 → 状態変化の検知 → 通知・連携キューへ | UC-01〜04, 19, 21 |
| 通知 | `notification/notification-service.ts`、`push-subscription-service.ts` | 作成（状態変化は出来事で判定。取り込み系は 60 分の抑制）、一覧（経過・回復日時・メモの件数・読み込み時点）、既読（個別・一括〔`until` まで。件数つきの確認〕）、メモの追記・一覧、Web Push の購読の登録（暗号鍵つき）・解除・状態、配信（実配信・ダミー）と再送 | UC-05, 10, 22, 23, 24 |
| 連携 | `federation/federation-service.ts` | 連携キューへの追加、非同期の送信、保留・再試行、結果の記録 | UC-11 |
| 参照 | `query/dashboard-query.ts`、`viewpoint-query.ts`、`observation-query.ts` | ダッシュボード・観点の詳細・推移・満足度・計測データの一覧（保存済みの評価結果・観測値を読むだけ） | UC-01〜03, 20, 21 |
| 認証 | `auth/access-policy.ts`、`auth/auth-service.ts`、`auth/user-service.ts` | ロール → 権限の方針、ログイン・更新・ログアウト、認証済みの利用者（権限つき）、ユーザーの登録・編集・削除（一覧は最終ログイン日時つき） | UC-13, 14 |
| （横断）ジョブ | `jobs/job-runner.ts`、`jobs/scheduler.ts` | JB-01〜JB-05 の実行、時計に基づくスケジューラ | UC-08〜12, 24 |

### 2.3 ポートとアダプタ

ポートは `src/backend/application/ports/` に定義する。ローカルのアダプタは `src/backend/infrastructure/local/`。

| ポート | 役割 | ローカル（基礎部分で実装） | 本番（後で追加） |
|--------|------|----------------------------|------------------|
| `FileSourcePort` | ファイルの一覧（設備ごとの失敗を `onFailure` で渡し、ほかの設備を続けられる）・読み取り・接続テスト（設備単位 `testEquipment`。読み取り専用。取り込み元単位の `testConnection` は廃止。ADR-0026） | `infrastructure/http/`（`address-guard.ts`: 内部のアドレスの判定、`http-probe.ts`: HTTP の接続テスト。ADR-0022） | SFTP・S3 等（Q-002）。HTTP のアダプタに契約テスト（`tests/support/file-source-contract.ts`）を適用。ディレクトリ・S3 のモックは廃止した（ADR-0025） |
| `FormatProfile` / `FormatProfileRegistry` | ファイルの解釈（レイアウトと項目の対応づけ。版と状態） | `format-profiles/declarative-profile.ts`: 宣言的な設定（JSON）で、ロボット JSON・環境センサー CSV を読む | 確定仕様の FormatProfile を追加・差し替え（FR-1.12） |
| `Repository`（15種） | 永続化。`Repositories` にまとめる | `local/local-repositories.ts`（組み立て）と `local/repositories/`（集約ごとの実装）: メモリ + JSON ファイル（3.4） | `dynamodb/dynamodb-repositories.ts`（組み立て）と、集約ごとの実装: DynamoDB（物理設計は [data-model.md](../data/data-model.md) 2章・[ADR-0007](../adr/0007-dynamodb-table-design.md)。対応は 4.3） |
| `NotifierPort` | Web Push の配信（画面内の通知は、通知の保存そのもの） | `web-push/web-push-notifier.ts`: プッシュサービスへ実際に送る（`WEB_PUSH_DELIVERY=vapid`。送信は `library-sender.ts`〔`web-push` 3.6.7〕）。`local/dummy-web-push.ts`: 配信を記録（テスト通知は、別に記録する）。成功・失敗・購読無効を再現（既定。ローカル・テスト） | Web Push の配信サービス。メール等の追加 |
| `FederationPort` | 農業情報基盤への送信 | `mock-federation.ts`: 受け取りを記録。成功・停止・遅延・拒否を再現 | `http/ngsi-ld-federation.ts`（NGSI-LD の upsert。`FEDERATION_MODE=ngsi-ld`。ADR-0024）。接続先が未設定のあいだは、保留 |
| `AuthPort` | 認証（誰か）。ロールから権限への変換は、アプリケーション層の `AccessPolicy` | `local-auth.ts`: アプリ内のユーザーID・パスワード、セッション、試行回数の制限（3.6）。`cognito/cognito-identity.ts`: Amazon Cognito（ADR-0008。`AUTH_PROVIDER=cognito`） | Amazon Cognito（実装済み） |
| `ClockPort` | 現在時刻と待機（`sleep`） | `clocks.ts`: システム時計、操作できる時計（固定・進行） | （同じ） |
| `SecretPort` | 秘密情報の読み取り・書き込み・状態（非同期） | `ssm/ssm-secret.ts`: パラメータストア（SecureString。5 分のキャッシュ。`get` の `refresh` で取り直す）。`local/env-secret.ts`: メモリ・環境変数 `SECRET_<参照名>`（ローカル・テスト） | Secrets Manager（自動のローテーションが要るとき） |
| `PasswordHasherPort` | パスワードのハッシュ化（ローカルの資格情報が使う） | `password-hasher.ts`: scrypt（ソルトつき） | Cognito では、使わない（ユーザーのパスワードを持たない） |
| `CredentialPort` | 資格情報（パスワード）の管理（作成・再設定・削除）。ユーザー管理（UC-14）・最初のユーザーが使う | `local-credentials.ts`: ハッシュを、ユーザーの記録に持つ | `cognito/cognito-identity.ts`: Cognito（`AdminCreateUser`・`AdminSetUserPassword`・`AdminDeleteUser`） |
| `LoginThrottlePort` | ログインの試行回数の制限（接続元ごと。複数の実行環境で共有する実装が使う） | `in-memory-login-throttle.ts`: メモリ（ローカルの認証は、`local-auth.ts` が自前で持つ） | `dynamodb/login-throttle.ts`: DynamoDB（`LOGINFAIL`。TTL で自動削除） |
| `IdGeneratorPort` | 識別子の生成 | `ids.ts`: UUID、連番（テスト用） | （同じ） |
| `Logger` | 構造化ログ（JSON） | `logging/json-logger.ts`: 標準出力、秘密情報らしい名前の項目をマスク | Powertools の Logger 等への差し替え可 |

`Repositories` の15種: 設備、ステータスコード、未登録のコード値の記録（SC-12-5）、判断基準（変更後）、観測値、評価結果（最新と状態変化）、通知（既読は利用者ごと）、取り込み（ファイルの記録・ログ）、連携キュー（ログ）、変更履歴、手動入力、ユーザー、閲覧の割り当て、Web Push の購読、設定。

### 2.4 評価エンジンの構造（[architecture.md](../architecture/architecture.md) 7章）

`src/backend/domain/evaluation/`。観点の追加は、「観点の定義」（`viewpoints/`）と「判断基準の既定値」（`default-criteria.ts`。画面〔SC-13 の既定値の併記〕と共有するため `src/shared/constants/`）の追加で行う（NFR-2.7、NFR-8.2）。

| 部品 | 内容 |
|------|------|
| `viewpoints/*.ts` | 観点の定義（`defineViewpoint`。主要メトリクスを省略すると、判定する指標と同じ）: 判定する指標、必須の入力、「現在」（短期評価）の窓の種類（重点 2 観点だけ）、ダッシュボードの主要メトリクス、メトリクスの算出関数（robot-health.md / house-health.md / operation-health.md の算出式）。ロボット7・ハウス1・評価の運用面2 |
| `default-criteria.ts`（`src/shared/constants/`） | 判断基準の既定値（viewpoint/ の値）。閾値の型は上限型・下限型・範囲型。コードの判定ロジックに閾値を書かない |
| `measures.ts` | 観測値 → 集計済みの入力（使う観測値の選択、手動入力の優先、合計・最新・平均・最悪のカテゴリ、データ活用度合いの入力） |
| `grading.ts` | 閾値判定（境界は「以上」「未満」）、最も悪い判定、短期と長期の組み合わせ（不明を除く） |
| `engine.ts` | 1つの視点の評価: 必須の入力の不足・算出不能 → 不明、最も悪い判定、診断メッセージ・推奨アクション |
| `scope-evaluator.ts` | 評価の単位ごとに、全観点の長期（直近 24 時間〔旧「当日」〕・7・30・60・90日）と、重点 2 観点の短期（「現在」。最新の値。No.12）を評価 |
| `worst-result.ts` | ハウスの結果: 配下の設備の結果から、観点・視点・期間ごとに、「不明」を除いた最も悪い結果を採る（D-19）。どの設備かを診断メッセージの先頭に示す（設備が複数のときだけ） |
| `messages.ts` | 診断メッセージ・推奨アクションの文言（暫定。Q-010） |

## 3. ローカル実行構成（AWS なしで、E2E・負荷テストを動かす）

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

### 3.2 起動の方法

| 形態 | 入口 | 用途 |
|------|------|------|
| Node サーバー | `runtime/main.ts`（`pnpm dev:backend`）。`startNodeServer()`（`runtime/node-server.ts`） | ローカル開発、E2E、負荷テスト |
| Lambda ハンドラ | `runtime/lambda.ts`（`handler`）。`@hono/aws-lambda` の `handle` | 本番（関数の URL）。組み立ては最初の呼び出しで1回。`APP_MODE`・`PERSISTENCE` の明示が必須（未設定は `ConfigError`。`PERSISTENCE=file` は拒否。開発用 API・スケジューラは、指定にかかわらず無効。`SEED_MODE` は `ConfigError`）。初期化に失敗しても、失敗を保持せず、次の呼び出しで再試行する。`APP_MODE=production` は、DynamoDB・Cognito が必須（ADR-0009） |
| デモ用の HTTP ファイル配信の Lambda ハンドラ | `runtime/demo-feed-http-lambda.ts`（`handler`。Function URL のペイロード形式 2.0）。ファイルの内容は `buildDemoFeedFiles`、パスは `application/demo/demo-feed-schedule.ts` の `DEMO_FEED_FILE_PATHS` | Function URL（認証なし。開発サイトだけ）から、`GET`・`HEAD` で、取り込み元ごとの `latest.json` を、リクエストごとに、現在の時刻から作って返す。`Last-Modified` は現在の区間の開始。`GET`・`HEAD` 以外は 405、定めたパス以外は 404。権限・環境変数なし（ADR-0025） |
| デモの取り込みを HTTP 配信に向ける処理 | `runtime/demo-feed-connection.ts`（`parseDemoFeedUrl`・`applyDemoFeed`） | 配信の URL（スキーム・ホスト・ポートだけ）を、デモの設備（ロボット・環境センサー）ごとの接続（HTTP・認証なし）にし、`sourceFilePath` を設定する（すでにあれば、そのまま。デモの設備がなければエラー）。何度実行しても同じ（ADR-0025）。取り込み元の共通の接続は、設定しない（ADR-0026） |
| 自前のファイルサーバー | 中核: `application/hosted-file-server/hosted-file-server.ts`（`createHostedFileServer`。トークンの参照名・大きさの上限の定数を含む）。保管先のポート: `application/ports/hosted-file-store-port.ts`。S3 の実装: `infrastructure/s3/s3-hosted-file-store.ts`（`createS3HostedFileStore`）。Lambda の入り口: `runtime/hosted-file-server-lambda.ts`（`handler`。Function URL のペイロード形式 2.0。`parseHostedFileServerEnv`） | Function URL から、`GET`・`HEAD`（読み取り用トークン）・`PUT`（書き込み用トークン。1 MiB まで・UTF-8 の JSON だけ。不正なら置かず、既存を残す）を受け、S3 の `files/<ファイルパス>` に保管する。認証は Bearer（2 種類のトークン。パラメータストアの `hosted-file-server/read-token`・`write-token`。カンマで 2 つまで併存。未設定は、すべて拒否）。405（メソッド）→ 401（認証）→ パスの検査 → 本文の検査の順。404 は、ファイルなし・規則に合わないパス（`GET`・`HEAD`）。保管先・秘密情報の障害は 503。ログにトークン・本文・パスを出さない。権限は、バケットの `GetObject`・`PutObject`・`ListBucket` と、トークンの読み出しだけ。DynamoDB・Cognito は使わない（ADR-0027）。環境変数 `HOSTED_FILE_SERVER_BUCKET`・`CREDENTIAL_PATH_PREFIX`。IaC: `infra/lib/file-server-stack.ts`（独立したスタック。同時実行数の上限 `SFM_FILE_SERVER_RESERVED_CONCURRENCY`。既定 10） |
| 画面から置くファイル | 検査: `application/ingestion/ingestion-service.ts` の `inspectFile`（取り込みと同じ `toObservations` を、保存せずに使う）。置く: `ingestion-admin-service.ts` の `checkSourceFile`・`placeSourceFile`（設備・ファイルのパスの確認 → 検査 → 保管先へ → 変更履歴）。保管先: `HostedFileStorePort`（本番・開発サイト: S3〔`infrastructure/s3/`〕。ローカル・テスト: メモリ〔`infrastructure/local/memory-hosted-file-store.ts`〕）。API: `presentation/ingestion-handlers.ts`（本文を `c.req.text()` で、ファイルそのものとして読む） | 管理者が、SC-11 の設備の行から、ファイルを置く。置いたファイルは、ロボットの `PUT` と同じ場所（S3 の `files/<設備の sourceFilePath>`）に入り、取り込みが、そのまま読む。バケットが設定されていない本番は、機能なし（置こうとすると 503）。IaC: API の Lambda に、バケットへの `s3:PutObject`（`files/*`）だけを付ける（`infra/lib/evaluation-stack.ts` の `hostedFileBucket`）。環境変数 `HOSTED_FILE_SERVER_BUCKET` |
| シミュレーション（一日を通して変化するデータの投入） | シナリオ: `application/simulation/scenario.ts`（`parseScenario`・`robotStateAt`・`advanceRobotTotals`・`sensorValuesAt`）・`standard-day.ts`（内蔵の標準シナリオ）。実行の中核: `application/simulation/simulator.ts`（`runSimulation`。時計・待つ・置く・回ごとの通知を引数で差し替える）。コマンド: `runtime/simulate-cli.ts`（`parseSimulateArgs`・`loadScenario`・`createHttpPut`・`runSimulateCli`）・`simulate-main.ts`（起動の入口）。ローカルのファイルサーバー: `runtime/dev-file-server.ts`（`startDevFileServer`・`runDevFileServerCli`）・`dev-file-server-main.ts`・`dev-file-server-tokens.ts`（ダミーのトークン） | `pnpm simulate` が、標準シナリオ（または JSON）に沿って、ロボット・環境センサーのファイルを作り、ロボットと同じ `PUT`（書き込み用の Bearer トークン）で置く。**計測日時は、置いた時刻**（実際の時計）で、**値は、シナリオの時刻**（日本時間の一日。倍速で短縮）に従う。累積（収穫数など）は、シナリオの日の 0 時に 0 に戻る。**置けるのは `/<robot\|environment-sensor>/sim-<名前>/<ファイル>.json` だけ**。ローカル以外は https と `--target development` が必要（`development` 以外の値・本番は、指定できない）。トークンは環境変数 `SIM_WRITE_TOKEN` だけ（出力・状態ファイルに出さない）。URL（ホスト名）は、出力しない。状態ファイル（既定 `.local-data/simulation-state.json`）で、`--resume`。`pnpm dev:file-server` は、メモリの保管先・ダミーのトークンで、同じ中核（`createHostedFileServer`）を、127.0.0.1 だけで起動する。手順: operations の 8.13・[simulation.md](../../40_operations/simulation.md) |
| デモデータのコマンド | `runtime/demo-data-main.ts`（`pnpm demo-data seed [--days N] [--url URL]` / `use-http-feed [--url URL]` / `reset [--yes]`）。ロジックは `runtime/demo-data-cli.ts` | 評価環境のデモデータを、手元で、投入（`SEED_MODE=DEMO` と同じ内容。設備があれば何もしない）・リセット（ユーザー・`LOGINFAIL`・`JOBLOCK` 以外の全データを消す。`--yes` がなければ、件数だけ示す）する（ADR-0012）。AWS のエラーは、名前だけを出力する |
| ジョブの Lambda ハンドラ | `runtime/job-lambda.ts`（`handler`） | EventBridge の入力 `{ jobId }` で、JB-01〜JB-05 を実行する（ADR-0011）。組み立ては、API の Lambda と同じ（`parseLambdaConfig`）。実行の前に、`job:{jobId}` のロック（DynamoDB のリース式。期限 360 秒）を取り、取れなければ、実行しない（`SKIPPED`）。失敗は例外を投げる（再試行しない）。入力が不正なときは、内容を出さずに拒否する |
| 組み立て | `runtime/container.ts`（`createContainer(config, overrides)`） | 設定に応じて、アダプタを選び、サービスを組み立てる。テストは、時計・識別子・ログ・動作設定を差し替えて使う |

### 3.3 環境変数

起動時に Zod で検証する（`runtime/config.ts`。エラーには変数名のみで、値を含めない）。変数名とダミー値は `.env.example`。ハンドラの中で `process.env` を直接参照しない。

| 変数 | 既定 | 内容 |
|------|------|------|
| `APP_MODE` | `local` | `local`／`test`／`production`。`production` は、`AUTH_PROVIDER=cognito` と `PERSISTENCE=dynamodb` が必須（満たさなければ `ConfigError`。ADR-0009）。開発用 API は、`DEV_API_ENABLED=true` と明示した場合だけ有効（`production` では、DynamoDB が必須で、`DEV_API_ENABLED=true` は `ConfigError`） |
| `HOST`・`PORT` | `127.0.0.1`・`8787` | Node サーバーの待ち受け（`PORT=0` で空きポート） |
| `AUTH_PROVIDER` | `local` | `local`（アプリ内の認証）／`cognito`（Amazon Cognito。ADR-0008）。`cognito` は、`COGNITO_USER_POOL_ID`・`COGNITO_CLIENT_ID` が必須で、`PERSISTENCE=dynamodb` が必要。`INITIAL_USER_*` とは併用不可 |
| `PERSISTENCE` | `memory` | `memory`（メモリのみ）／`file`（`DATA_FILE` の JSON ファイル）／`dynamodb`（DynamoDB。`DYNAMODB_OBSERVATIONS_TABLE`・`DYNAMODB_MAIN_TABLE` が必須。ローカルの確認用に、`DYNAMODB_ENDPOINT`（DynamoDB Local）。`DEV_API_ENABLED` とは併用不可） |
| `DATA_FILE` | `.local-data/store.json` | ファイル永続化の保存先（Git 管理外） |
| `SEED_MODE` | `NONE` | `DEMO`: デモの設備・合成データ（3日分）・手動入力・評価・通知を投入（設備が1件もないときのみ） |
| `INITIAL_USER_ID`・`INITIAL_USER_NAME`・`INITIAL_USER_PASSWORD` | なし | 最初のユーザー（4章 No.2）。3つそろえて指定する。パスワードは、パスワードの条件（FR-9.2）を満たす |
| `ROLE_DEFINITIONS_JSON`・`INITIAL_USER_ROLE` | 管理者 `admin`（全権限）・一般 `general`（手動入力のみ）の 2 ロール | ロールと権限の割り当て（4章 No.1）。初期ユーザーのロールの既定は、ユーザー管理の権限を持つ最初のロール（既定では `admin`。なければ、`INITIAL_USER_ROLE` の指定が必須） |
| `DEV_API_ENABLED` | `false` | 開発用 API（3.8）を有効にするか。既定は無効。E2E（`playwright.config.ts`）・結合テスト（`tests/support/test-context.ts`）では、明示的に `true` にする。有効なときは、起動時に警告のログを出す。時刻を操作できる時計は、有効なときだけ作る（無効なときは、システム時計） |
| `TRUSTED_PROXY_HOPS` | `0` | 信頼するプロキシの段数（0〜10）。0 は、`X-Forwarded-For` を信頼せず、接続情報（Node: 接続元のアドレス、Lambda: イベントの `sourceIp`）を使う。N は、`X-Forwarded-For` の末尾から N 番目の値（信頼するプロキシが付けた値）を、ログインの試行回数の制限の接続元とみなす（値の数が N に満たなければ使わない）。E2E は 1。**CloudFront → 関数の URL の構成では、`X-Forwarded-For` が切り詰められるため、使わない**（ADR-0010） |
| `CREDENTIAL_STORE` | `memory` | 秘密情報の保管先（`memory`・`ssm`＝パラメータストア）。Lambda は、IaC が `ssm` を設定する。名前に SECRET・KEY を含めない |
| `CREDENTIAL_PATH_PREFIX` | なし | `ssm` のときの、パスの接頭辞（先頭と末尾が `/`。`/sfm/<環境>/`。必須）。形式が不正なときは、設定エラー |
| `HTTP_FILE_SOURCE_ALLOW_PRIVATE` | `false` | ファイルサーバー（HTTP）の接続先に、内部のアドレス（ループバック・プライベート・リンクローカル）を許可するか（ADR-0022）。ローカル・E2E・テストで、手元の HTTP サーバー（`pnpm dev:demo-feed`・テスト用ファイルサーバー）に接続するときだけ `true`。`APP_MODE=production` では、指定しても拒否する。開発サイト・本番には、設定しない |
| `DEMO_FEED_PORT` | `8790` | `pnpm dev:demo-feed`（デモ用の合成データの HTTP 配信。127.0.0.1 だけ）のポート（0〜65535）。コマンドの引数 `--port N` でも指定できる。バックエンドは読まない（ADR-0025） |
| `DEV_FILE_SERVER_PORT` | `8791` | `pnpm dev:file-server`（ローカルのファイルサーバー。127.0.0.1 だけ）のポート（0〜65535）。コマンドの引数 `--port N` でも指定できる。バックエンドは読まない |
| `SIM_FILE_SERVER_URL` | なし | `pnpm simulate`（シミュレーション）の置き先の URL（スキーム・ホスト・ポートだけ）。引数 `--url` が優先する。バックエンドは読まない |
| `SIM_WRITE_TOKEN` | なし（ローカルは、ダミーのトークン） | `pnpm simulate` が、`PUT` に使う書き込み用のトークン。**ローカル以外は必須**。引数・出力・状態ファイルには、出さない。バックエンドは読まない |
| `HOSTED_FILE_SERVER_BUCKET` | なし（必須） | 自前のファイルサーバーの Lambda（`runtime/hosted-file-server-lambda.ts`）が、ファイルを保管する S3 のバケット名（3〜63 文字）。同じ Lambda は、`CREDENTIAL_PATH_PREFIX`（トークンのパラメータストアのパスの接頭辞。例 `/sfm/development/`）と `LOG_LEVEL`（任意）も読む。**API の Lambda も、読む**（画面から置くファイルの保管先。設定すると S3、未設定は、本番では機能なし〔置こうとすると 503〕・それ以外はメモリ）。ジョブの Lambda・ローカルのサーバーは、読まない（ADR-0027。IaC が設定する）。トークンの値は、環境変数に持たない |
| `LOGIN_FAILURE_LIMIT` | `5` | 接続元ごとのログインの失敗の制限の回数（1〜100 の整数。範囲外は設定エラー。4章 No.3） |
| `LOGIN_FAILURE_WINDOW_MINUTES` | `15` | 同じ制限の時間（分。1〜1440 の整数。範囲外は設定エラー。失敗の記録は、この時間で期限が切れる） |
| `CLIENT_IP_HEADER` | 未指定 | 利用者の IP が入っているヘッダーの名前（英数字とハイフン。小文字にして使う）。指定すると、そのヘッダーの値（IP として正しいときだけ）を、ログインの試行回数の制限の接続元とみなす（`TRUSTED_PROXY_HOPS`・接続情報より優先）。評価環境は、CloudFront の Function が入れる `x-sfm-viewer-ip`（ADR-0010） |
| `ORIGIN_VERIFY_SECRET` | 未指定 | CloudFront が、オリジンに付ける秘密のヘッダー（`x-sfm-origin-secret`）の値（英数字 32〜128 文字）。指定すると、API は、値が一致しない呼び出しを、`/health` を含めて、本文なしの 403 で拒否する。**ローカル・テスト用**（Lambda では、起動しない） |
| `ORIGIN_VERIFY_ARN` | 未指定 | 上の秘密の値を保管している Secrets Manager の秘密の ARN（秘密の値ではない）。API の Lambda が、コールドスタートの 1 回だけ、読む。**本番の API の Lambda は、必須** |
| `INGESTION_STOP_NOTIFICATION_ENABLED` | `true` | 新しいデータが届かない取り込み元を、「データ取得停止」として通知するか（4章 No.34） |
| `FEDERATION_MODE` | `mock` | 農業情報基盤との連携の方式（`mock`: モック〔ローカル・テスト〕／`ngsi-ld`: NGSI-LD のアダプタ。接続先・テナント・context は、設定から読む。ADR-0024） |
| `INGESTION_FUTURE_TOLERANCE_MINUTES` | `5` | 取り込みの計測日時の未来の許容（分。0〜60 の整数。範囲外は設定エラー）。受信より、これを超えて先の計測日時は、不正にする。手動入力は、5 分固定（4章 No.13。ADR-0016 の D-13） |
| `INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED` | `true` | ファイル単位の失敗（読み取り不可・形式違い・大きすぎる）も、取り込み失敗として通知するか（4章 No.35） |
| `SCHEDULER_ENABLED`・`SCHEDULER_TICK_SECONDS` | `false`・`30` | サーバー内でスケジューラを動かすか |
| `LOG_LEVEL` | `info` | `debug`／`info`／`warn`／`error` |
| `DEFAULT_INGESTION_INTERVAL_MINUTES`・`STALE_AFTER_INTERVALS` | `15`・`3` | 評価の「全データ数」のスロットの幅（5・15・30・60・360・1440 のいずれか。取り込みの取得間隔は、設備ごとの設定で、この値を使わない）、「古い」の基準の倍数 |
| `WEB_PUSH_DELIVERY` | `dummy` | Web Push の配信の方式。`dummy`: 実際には送らず、記録だけ（ローカル・E2E）。`vapid`: プッシュサービスへ実際に送る（`WEB_PUSH_PUBLIC_KEY`・`WEB_PUSH_SUBJECT` が必要。秘密鍵は、SecretPort の `web-push/vapid-private-key`） |
| `WEB_PUSH_SUBJECT` | なし | VAPID の連絡先（https の URL。アプリの URL など。個人のメールアドレスは使わない）。`WEB_PUSH_DELIVERY=vapid` で必須 |
| `WEB_PUSH_PUBLIC_KEY` | なし | Web Push の公開鍵（VAPID。base64url）。設定すると、購読を受け付け、画面に公開鍵を返す。なければ、Web Push を使えない（画面内の通知のみ）。ダミー値は `.env.example` |
| `INGESTION_RETRY_BASE_DELAY_MS` | `1000` | 取り込みの再試行の待ち時間の基準（試行ごとに2倍） |
| `FEDERATION_EXPIRY_DAYS` | `30` | 連携の破棄の期限（日。1〜365 の整数）。連携キューに積んでから、この日数を過ぎても送れていない項目は、破棄する（ADR-0016 の D-06） |

### 3.4 Repository のローカル実装（インメモリ + ファイル永続化）

- `infrastructure/local/local-store.ts`: コレクション（キー → 値の Map）を持ち、変更を一定時間（既定 300 ms）まとめて、JSON ファイルへ書く（一時ファイルに書いてから置き換える）。読み込み時に、**各値をスキーマで検証**する（壊れたデータを内部に渡さない）。`PERSISTENCE=memory` ではファイルを使わない
- `infrastructure/local/local-repositories.ts`: 15種の Repository を組み立てる。集約ごとの実装は `infrastructure/local/repositories/`（観測値・通知・取り込みと連携・設備などのマスタ・評価・手動入力と変更履歴・ユーザーと購読）にあり、コレクションの上に実装する。観測値は、設備ごとの索引と、計測日時の順の索引（一意キーと計測日時。保存した新しい一意キーは、次の参照でまとめて加える。読み込みの直後に作る）を持ち、一覧の既定の並べ替え（計測日時）は、全件を並べ替えず、索引をたどって先頭のページだけを取り出す。一覧は、サーバー側で絞り込み・並べ替え・ページ分割する（カーソルは、位置を符号化した不透明な文字列。不正なカーソルは入力不正）
- DynamoDB の実装（`infrastructure/dynamodb/`）は、**同じ `Repositories` の別実装**。AWS SDK（`@aws-sdk/client-dynamodb`・`@aws-sdk/lib-dynamodb`）は、このアダプタだけが使う。**契約テスト**（`tests/integration/repository-contract.test.ts`）を、メモリ・ファイル・DynamoDB（DynamoDB Local）の 3 つに適用している（手順は [commands.md](../../00_project/commands.md)）。DynamoDB 固有の振る舞いは、`tests/integration/dynamodb-adapter.test.ts`
- 既知の差: 観測値の保存と連携キューへの追加は、本番ではトランザクション書き込みで同時に行う（ADR-0004）。ローカルは別々の呼び出し。DynamoDB のアダプタも、Repository ごとの呼び出しのため、別々（同時に書く対応は、取り込みの組み立てを AWS に合わせるときに行う）

### 3.5 モックの外部サービス

| モック | 内容 | 停止・遅延の再現 |
|--------|------|------------------|
| ファイルサーバー（HTTP） | テストのプロセスの中の HTTP サーバー（`tests/support/http-file-server.ts`。127.0.0.1。空きポート）。設備の `sourceFilePath` への `HEAD`・`GET` に答える（`Last-Modified`）。ファイルがなければ 404。リクエストを記録する。合成データは `tests/fixtures/file-server/`。バックエンドの `faults.fileServer` と開発用 API `/dev/mocks/file-server` は、廃止した | `UP`／`DOWN`（接続できない）／`SLOW`（`delayMs`）。時計の `sleep` を使うため、固定した時計では、待たずに時刻だけが進む |
| 農業情報基盤 | 受け取った項目を記録する（`received()`） | `UP`／`DOWN`（停止。連携は保留）／`SLOW`／`REJECT`（受け付けない。連携は失敗） |
| Web Push | 配信を記録する（`delivered()`）。実際のブラウザへの配信は行わない | `UP`／`DOWN`（配信失敗。再送の検証）／`REJECT`（購読が無効。購読を無効にする検証） |

停止・遅延は、開発用 API（3.8）から切り替える。E2E では、実際の Web Push の配信は検証せず、購読の登録・解除と、配信の記録を検証する。ブラウザの Web Push の機能（Push API・通知の許可）は、テストの初期化スクリプトで差し替え、サービスワーカー（`/sw.js`）の登録、サーバーへの購読の登録、ダミーの配信の記録は、実際のものを使う（`tests/e2e/support/push.ts`）。サービスワーカー本体（`public/sw.js`）は、登録された実物のサービスワーカーに push・notificationclick のイベントを渡し、`showNotification`・`openWindow` の引数と、通知を閉じる動作を確認する（ヘッドレスの Chromium は、サービスワーカーからの通知の表示を許可しないため、これらは記録する関数に差し替える）。Push サービスからの実際の配信、OS・ブラウザの通知の見た目、実機のブラウザの許可の操作は、E2E では確認できない（実際の配信のアダプタは未実装。push の本文の形式 `{ title, message, notificationId }` は、`sw.js` 側の想定であり、サーバー側に送信の実装はまだない）。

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
- スケジューラ（`application/jobs/scheduler.ts`）は、時計に基づいて、前回の実行から間隔が過ぎたジョブを実行する。`tick()` を**手動・テストから呼び出せる**。サーバー内の定期実行は `SCHEDULER_ENABLED=true`（実時間の間隔で `tick()` を繰り返す）。既定の間隔: JB-01（取り込み。設備ごとの取得間隔は、ジョブの中で判定）1分、JB-02（評価。データ途絶の確認）5分、JB-03（連携）5分、JB-04（通知の配信）1分。1つのジョブの失敗は、他のジョブに影響しない
- **開発用 API**（`/api/v1/dev/*`。`DEV_API_ENABLED=true` のときだけ登録する（既定は無効。`production`・Lambda では常に無効）。ログインが必要で、権限は設けない）:

| API | 内容 |
|-----|------|
| `POST /dev/reset` | データを消し、初期データ（と、`{ "seed": "DEMO" }` ならデモの設備・合成データ、`{ "seed": "EQUIPMENT" }` ならデモの設備のみ）を入れ直す。モックの状態と時計も戻す。初期ユーザーは作り直す（時計が実時間に戻るため、ログインし直す） |
| `POST /dev/observations`（`{ observations[], series[], evaluate? }`） | 観測値を直接投入する（E2E の前提のデータ用）。`series` は、期間・間隔・値から展開する（上限あり）。`evaluate`（既定 true）なら、保存後に評価を更新する |
| `GET /dev/clock`・`PUT /dev/clock`（`{ at?, mode?: FREEZE／RUNNING }`）・`POST /dev/clock/advance`（`{ minutes }`） | 時計の確認・設定・固定・解除・進行 |
| `POST /dev/scheduler/tick` | 間隔が来たジョブを実行 |
| `POST /dev/jobs/{JB-01〜JB-05}/run` | ジョブを1つ実行（JB-01 は、取得間隔が来た設備） |
| `PUT /dev/mocks/{federation／web-push}`（`{ mode?, delayMs? }`） | モックの停止・遅延の切り替え |
| `GET /dev/mocks/federation/received`・`GET /dev/mocks/web-push/delivered` | モックが受け取った内容 |

## 4. 未確定事項の暫定仕様（決め打ち）

rfp.md 7章の方針（推察して仮決め、根拠を記録、確定後に差し替え）に従う。**確認の結果で変わる値は、「実装の場所」の1か所を変える**。ドキュメント側（要件・機能仕様・データ辞書）の TODO は、ここでは解消しない。

### 4.1 暫定仕様の一覧

| No. | 項目 | 採用値（暫定） | 根拠 | 確認事項 | 実装の場所 |
|-----|------|----------------|------|----------|------------|
| 1 | 認証・ロール | ログイン必須（全API）。ロールは設定で割り当てる。**既定は 2 ロール（`admin`＝管理者〔全権限〕・`general`＝一般〔手動入力のみ〕。ADR-0013）**。操作ごとの権限は10種（設備管理、全設備の閲覧〔閲覧範囲の判定に使う。既定では管理者〕、取り込み設定、取り込みの実行、取り込みの状況・ログの閲覧、ステータスコード管理、手動入力、判断基準の編集、ユーザー管理、変更履歴の参照）。「要ログイン」の操作は、権限不要。メニューは、権限のない項目（取り込み・ユーザー管理）を表示しない（サーバー側でも拒否） | security.md は全APIの認証・認可を求める。architecture.md 9章は、1ロールでも3ロールでも、設定で成り立つ構造を求める。FR-9.6（設備の登録・管理は管理者）。既定は、管理者・一般の 2 ロール（ADR-0013。**ロールの分割は実装済み。設備の割り当ても実装済み**） | 決定済み（ADR-0013） | `shared/constants/permissions.ts`、`application/auth/access-policy.ts`、`ROLE_DEFINITIONS_JSON`、`presentation/route-table.ts` |
| 2 | 最初のユーザーの作成 | ローカル: 環境変数 `INITIAL_USER_*`。ユーザーが1人もいないときのみ作成（冪等）。パスワードはハッシュ化して保存。Cognito: Lambda は `INITIAL_USER_*` を読まず（併用不可）、手元で 1 回だけ `pnpm initial-user` を実行する（ADR-0008） | architecture.md 9章「デプロイ時の設定または初期化コマンド」。秘密情報は環境変数（security.md） | 要件側 R-13。ロールは ADR-0013 | `infrastructure/local/initial-user.ts`、`runtime/initial-user-cli.ts`、`runtime/config.ts` |
| 3 | ログイン試行の制限・セッション | 同じ接続元（`TRUSTED_PROXY_HOPS` の設定に従う。既定は、`X-Forwarded-For` を信頼せず、接続情報の接続元。接続元を取得できない環境では、ユーザーID単位）から、**失敗**が、既定で、15分で5回に達したら、一時的に拒否（成功でリセット）。回数・時間は、環境変数 `LOGIN_FAILURE_LIMIT`（1〜100）・`LOGIN_FAILURE_WINDOW_MINUTES`（1〜1440 分）で変えられる（範囲外は、起動時の設定エラー。AWS では、IaC の `SFM_LOGIN_FAILURE_LIMIT`・`SFM_LOGIN_FAILURE_WINDOW_MINUTES` で指定して、デプロイし直す）。アクセストークン30分、リフレッシュトークン7日。パスワードは8文字以上で英大文字・英小文字・数字を含む | FR-9.2・FR-9.3 の構想時の値。成功も数えると、E2E・複数ユーザーの利用で制限に達するため、失敗のみを数える。入力の長さの上限: ユーザーID 100・パスワード 128・リフレッシュトークン 4096 文字（ローカルのトークンは 43 文字程度だが、Cognito のリフレッシュトークンは 1,000 文字を超え、長さが固定ではないため）。**本番（AWS）**: 経路は確定した（CloudFront → 関数の URL）。接続元は、CloudFront の関数が付けるヘッダー（`CLIENT_IP_HEADER`）から取る（[ADR-0010](../adr/0010-client-ip-from-cloudfront-function.md)。ADR-0009 の `TRUSTED_PROXY_HOPS=2` から変更した）。アカウント単位の制限（一時ロック）は、アプリでは持たず、Cognito のユーザーごとのロックに任せる（**【決定（[ADR-0020](../adr/0020-authentication-rules.md)）】接続元ごとの制限は、5 回 / 15 分を恒久化し、設定値（環境変数）にする）**）。E2E は `TRUSTED_PROXY_HOPS=1` で、テストごとに接続元を分ける | 決定済み（ADR-0020・ADR-0013） | `infrastructure/local/local-auth.ts`、`shared/schemas/auth.ts` |
| 4 | 取得間隔の既定値 | **15分**（候補: 5分／15分／30分／1時間／6時間／日次）。画面の更新（約10秒）とは独立。**【決定（[ADR-0016](../adr/0016-ingestion-federation-rules.md)。実装済み）】取得間隔は、設備ごと。候補は 1分／5分／10分／15分／30分／1時間（6時間・日次を外す。10秒・30秒は見送る）。既定は、ロボット 1分、環境センサー 5分。画面の更新は、10秒ごとの自動更新（表示中のタブ）を恒久化。実装済み: 設備ごとの設定・ジョブでの判定・取り込み設定の取り込み元ごとの欄の削除。「データが古い」の判定を設備ごとにするのは、別の作業で行う** | FR-1.5 の構想時の値（現状）。決定の根拠: ADR-0016（D-11） | FR-1.5（Q-001） | `shared/constants/status.ts`（`EQUIPMENT_INTERVAL_MINUTES_OPTIONS`・`DEFAULT_INTERVAL_MINUTES_BY_TYPE`）、`shared/schemas/equipment.ts` |
| 5 | 「データが古い」の基準 | 最終のデータ取得（受信）から、**設備ごとに、その設備の取得間隔 × 3、最低 3 分**（取得間隔は、設備ごとの設定。既定は、ロボット 1 分 → 3 分、センサー 5 分 → 15 分）を超えた設備が 1 つでもあれば STALE（ハウスは、配下のロボット・センサーで判定する）。どの設備にもデータがなければ NONE（未取得）。まだデータのない設備は、判定しない。評価の定期実行（JB-02）で、データの途絶を、「現在」の評価では、最新の値が、その設備の「データが古い」の基準を超えた時点で「不明」に反映する（手動入力だけの設備は、24時間の窓から外れた時点。決定。[ADR-0028](../adr/0028-dashboard-improvement.md)。実装済み。No.12）。**【決定（[ADR-0016](../adr/0016-ingestion-federation-rules.md)。実装済み）】基準は、設備ごとに、その設備の取得間隔 × 3、最低 3 分（1分→3分、5分→15分、10分→30分、15分→45分、30分→90分、1時間→3時間）。ダッシュボードは、選んだ設備（ハウスなら配下の設備）のいずれかが古ければ警告し、古い設備を `staleEquipment` で返す。新しい計測値がなければ、受信日時を更新しない。自動取り込みが有効でない間（手動のみの運用）は、警告を出さず、最終の手動入力を示す** | FR-6.3 は基準が未定だった。取得が数回連続で失敗した状態を「古い」とする | FR-6.3 | `application/query/dashboard-query.ts`、`shared/schemas/equipment.ts`（`staleThresholdMinutesOf`）、`STALE_AFTER_INTERVALS`、`MIN_STALE_THRESHOLD_MINUTES` |
| 6 | 通知の既読の単位 | **利用者ごと**（通知ごとに、読んだ利用者を持つ）。未読の件数も利用者ごと。**【決定（ADR-0019）】利用者ごとを恒久化。一括既読は、読み込み時点までの通知だけを対象にし、件数つきで確認する（実装済み）** | data-model.md 1.1 の NOTIFICATION_READ（USER ごと）に従う | 決定済み（ADR-0019）。Q-018・Q-011 は、ユーザーが判断 | `application/ports/repositories.ts`（NotificationRepository）、`local-repositories.ts` |
| 7 | 「不明」の通知 | **通知しない**（注意・異常のみ。ダッシュボードには表示する）。**【決定（ADR-0019。実装済み）】恒久化。「不明」は、状態の変化とみなさない（異常 → 不明 → 異常は再通知しない。通知の判定は、履歴から「不明」を除いて行う。履歴には「不明」も残す）。欠損・遅延は、個別に通知しない** | FR-7.1 は「注意」「異常」のみを明記。データの欠損での過剰な通知を避ける | 決定済み（ADR-0019） | `domain/notification-rules.ts` |
| 8 | 通知の作成条件・重複抑制 | 観点の**最終ステータス**（重点 2 観点は、「現在」と「期間の評価」（7日）の「不明」を除く悪い方。ほかの 8 観点は、「期間の評価」だけ。決定。[ADR-0028](../adr/0028-dashboard-improvement.md)。実装済み）が、「注意」「異常」に**悪化**したとき（初回の評価を含む）。重複抑制のキー（観点・設備・ステータス）は、通知に残す。**取り込み失敗・停止は、通知済みの「失敗の項目」（種類・設備・理由。取り込み元・状況ごと）を記録し、同じ項目が続く間は、再通知しない**（回復のあとの失敗・新しい項目は通知する）。**【決定（ADR-0019。実装済み）】状態変化の通知は、時間による抑制をやめ、出来事で判定する**: 履歴（「不明」を除く）で、直前が正常で、正常が `recurrenceAfterNormalMinutes`（既定 15 分）以上続いたあと、または、履歴がないときは、新しい出来事として通知する。同じ出来事の中（正常が 15 分未満の行き来を含む）では、その出来事で、通知した重大度（注意 < 異常）より重いときだけ通知する。改善（異常 → 注意）は通知しない。取り込み系は、失敗の項目で判定する（`ingestionFailureKey`・`newIngestionFailureKeys`。ADR-0019 の D-38）。状態変化の判定は、`isNotifiableStatusChange`（純粋関数）。**通知の本文に、どちらの評価で出たか（「現在」「期間の評価」）を、設備名のあとに示す**（`【異常】収穫速度（ロボット1）［現在］: …`。ほかの 8 観点は `［期間の評価］` だけ。同じ悪さのときは「現在」を選び、診断メッセージも「現在」のもの〔`selectStatusChangeHorizon`〕。古いデータで判定した「現在」の通知は、評価の種類の欄に「古いデータ」を添える〔`［現在・古いデータ］`。`buildStatusChangeMessage` の `basisStale`〕。連携のペイロードは、同じ悪さのとき、従来どおり「期間の評価」の指標・診断メッセージを送る〔外部に渡す指標の意味を変えない〕。決定。[ADR-0028](../adr/0028-dashboard-improvement.md)。実装済み）。**【決定・実装済み（ADR-0019 の「通知の単位」）】通知の対象は、設備（ロボット・センサー）の結果と、運用面の観点（データ活用度合い・満足度）のハウスの結果。ハウスの、ロボットの観点・環境適応性（配下の設備の集約）は、通知しない**（同じ事象の二重の通知をなくす）。出来事の判定は、設備ごとの履歴で行う | FR-7.1・FR-7.3（抑制の条件は未定だった）。FR-7.4 | 決定済み（ADR-0019） | `domain/notification-rules.ts`、`application/settings.ts` |
| 9 | 手動入力と自動取り込みの重なり | 状態値・ステータスコード・手動専用の件数の項目は、同じ設備・項目・計測日時では、**手動入力を評価に使い**、自動取り込みの値は評価に使わない（両方を保持する。二重に数えない）。計測日時が異なれば、両方を使う。**【決定（[ADR-0018](../adr/0018-manual-input-and-data-rules.md)。実装済み）】合計（累積）の項目は、累積のスナップショットとし（期間の値 = 期間内の増分の合計。減ったらリセット）、評価の期間に、同じ設備・項目の自動の値（使える数値）が 1 件でもあれば、自動だけを使い（手動は評価に使わない）、なければ手動だけを使う。取得元は、評価の期間ごと（短期 24 時間・長期の各期間）・設備ごと・項目ごとに決める（期間によって変わりうる。例: 24 時間は自動なし→手動、7 日は自動あり→自動）。期間の直前の値（基準）も、選んだ取得元の値だけから選ぶ。手動入力が評価に使われるかは、`judgeManualUsage`（1 つの期間）・`judgeManualUsageInEvaluationPeriods`（すべての期間）で取り出せる（`domain/evaluation/manual-usage.ts`）。データ活用度合い（手動入力の数え方）は、評価に使われない手動入力も数える（変えない）**。収穫量の表示の取得元（日ごと・手動優先。No.41）は、この規則とは別で、評価の規則（D-26）は変えない（[ADR-0028](../adr/0028-dashboard-improvement.md)） | FR-4.1.4「区別して保持」。手動入力は、現場の確認による補正・補完の意図だったが、補正は要件にない | 決定済み（ADR-0018） | `domain/evaluation/measures.ts`、`manual-usage.ts` |
| 10 | 判断基準変更の過去の評価 | **過去の評価は、再計算せず、保持する**（判定に使った基準の版を結果に残す）。変更後は、現在の評価（最新の結果）のみ再評価する。変更した基準による判定には、診断メッセージで、その旨を示す。**【決定（[ADR-0017](../adr/0017-evaluation-rules.md)）】推移グラフの背景の帯は、現在の基準で描き、画面に説明する。基準の変更による状態変化は、通知し、本文に「判断基準の変更による」と示す。保存前に、影響を確認できる（「影響を確認」。入力途中の閾値を、保存済みの評価結果の指標に当てた再判定。保存しない。判定は評価と共有）** | data-model.md 1.3「判定に使った基準の版を残す」。履歴の改ざんを避ける | 決定済み（ADR-0017） | `application/evaluation/evaluation-service.ts`、`domain/evaluation/messages.ts` |
| 11 | 評価の単位 | **ロボット**: そのロボットの観測値のみ（ロボットの7観点）。**センサー**: そのセンサーのみ（環境適応性）。**ハウス**: ロボットの7観点と環境適応性は、**配下の設備（ロボット・センサー）の結果のうち、最も悪い結果**（観点・視点・期間ごとに、「不明」を除いた最も悪い判定。同じ悪さなら、登録順で先頭。すべて「不明」なら「不明」。メトリクス・推奨アクションは、採った設備のもの。どの設備かを、診断メッセージの先頭に「（設備名）」で示し、同じ規則で、評価結果の任意の項目 `worstEquipmentName` にも持たせる〔その観点の設備が複数のときだけ。1 つだけなら、その設備の結果と同じ。`worstEquipmentName` は null〕）。データ活用度合い・満足度は、**ハウス単位**（ハウスと配下の観測値・手動入力で評価する）。評価の順は、ロボット・センサー → ハウス（同じ回に、配下の結果を先に保存する。一部の設備だけを評価するときは、評価しない配下の設備の、保存済みの最新の結果を読む）。**【決定・実装済み（[ADR-0017](../adr/0017-evaluation-rules.md)）】** 以前の、ハウスで配下の観測値をまとめて評価する方式（複数台のロボットで、合計・最新・平均を、ロボットをまたいで集計する近似）は、廃止した。通知の単位は、設備（決定・実装済み）。ハウスの集約の結果（ロボットの観点・環境適応性）は、通知しない（状態の変化の履歴・連携キューには、ハウスの分も残す）。運用面の観点は、ハウスの結果を通知する（`isStatusChangeNotificationUnit`） | FR-5.3 が未定だった。FR-6.6（ハウス・ロボット・センサーを選んで表示）、data-dictionary.md 8.1 の観点の対象 | 決定済み（ADR-0017） | `application/evaluation/scope.ts`・`evaluation-service.ts`、`domain/evaluation/worst-result.ts`、`shared/constants/viewpoints.ts` |
| 12 | 短期・長期の定義 | **短期（「現在」）**: 重点 2 観点（収穫速度・環境適応性）だけ。基準は、最新の値（下の【決定】）。**長期（「期間の評価」）**: 直近N日（N＝1・7・30・60・90。ローリング。N＝1 の画面の名前は「直近 24 時間」）。集計の種類は、項目カタログに持つ: 合計（件数・時間・金額）、状態値（短期＝最新、長期＝平均）、評価（満足度。各入力者の、期間内の最新の入力を取り、観点ごとに入力者の平均を取る＝1 人 1 票。短期・長期とも。入力者の記録がない入力は、1 人として扱う。決定。[ADR-0017](../adr/0017-evaluation-rules.md)）、累積の合計（自動の合計 5 項目。期間の値＝期間内の増分の合計。設備ごとに、計測日時の順に、直前の値との差を足す。期間の直前の値を基準にし〔なければ 0 から〕、値が減ったら、リセットとみなして、減った時点の値そのものを増分にする。「期間の評価」で使う。収穫速度の「現在」は、最新の累積値の比（下の【決定】）。取得元は、期間に自動があれば自動だけ、なければ手動だけ〔No.9〕。決定。[ADR-0018](../adr/0018-manual-input-and-data-rules.md)。実装済み）、ステータスコード（短期＝最新、長期＝期間内の最も悪いカテゴリ）。**短期評価（「現在」）を持たない観点**: 重点 2 観点以外の 8 観点（収穫精度を含む）。コスト効率・耐久性（MTBF・稼働率は長い期間の指標）、データ活用度合い・満足度（一定期間の指標）は、長い期間・一定期間の指標のため（[ADR-0017](../adr/0017-evaluation-rules.md)）。収穫精度・操作性・メンテナンス性・安全性は、「現在」の評価を行わない（評価・通知・観点の詳細・手動入力の保存の直後の評価のすべてから外す。通知は、「期間の評価」だけで判定する。収穫精度は、傷つけた果実数・誤収穫数・取り残し数が人の入力で、ロボット・センサーの連携だけでは決まらないため。以前に保存した、これらの観点の「現在」の結果は、削除せず、読む側〔`hasCurrentEvaluation`・`hasShortHorizon`〕で除外する）。**表示の既定の期間は、全観点で 30 日（期間未選択の表示。`DEFAULT_PERIOD_DAYS`・`defaultPeriodDays`。期間を選べば、観点によらず、選んだ期間）。最終ステータス（通知・連携・変化の記録の基準）の期間は、別（`STATUS_BASIS_PERIOD_DAYS`・`statusPeriodDays`。満足度は 30 日、ほかは 7 日。[ADR-0017](../adr/0017-evaluation-rules.md)・[ADR-0028](../adr/0028-dashboard-improvement.md)）**。**【決定（[ADR-0028](../adr/0028-dashboard-improvement.md)）。実装済み】「現在」（短期）の基準は、観点ごと**: **収穫速度**の平均処理時間・走行停止率＝最新の累積値（収穫稼働時間・走行停止時間・収穫数）から求める比（直近 24 時間の増分の比にはしない。TODO: 累積の基準〔今日の分・電源投入後・通算〕を提供元に確認する。値の意味は、基準しだいで変わる）。収穫速度のステータス＝最新のコード。**環境適応性**（温度・湿度・照度・CO2）＝最新の値。**最新の値の古さの上限**＝その設備の「データが古い」の基準（取得間隔 × 3、最低 3 分。No.5）。超えた値も、本日（JST の 0 時から現在まで）の記録なら、使って判定する（古い値でも、新しい値と同じに、正常・注意・異常を判定する。評価に使う値の範囲の開始は、「本日の 0 時」と「評価時刻から上限だけ前」の早い方〔0 時の直前の、新しい値が、0 時を境に消えないため〕。本日の記録がなければ「不明」）。**古いことは、評価結果の `basisStale` で持つ**（使った値〔観点の入力の項目。ステータスコードを含む〕の計測日時のうち、最も古いものが、上限を超えているとき true。新しい項目が、古い項目を隠さない。境界: 上限ちょうどは古くない）。画面は、注記とタグ「古いデータ」を示し、通知の本文は、評価の種類の欄に「古いデータ」を添える。自動取り込みの対象の設備〔古さの上限がある設備〕だけ。手動入力だけの設備・ハウス自身の観測値は、24 時間の窓のまま（`basisStale` は常に false）。ハウスの結果は、悪い設備を採るため、その設備の `basisStale` を引き継ぐ。止まったロボットの最後の値が「現在」の評価として残る時間は、最大 約 24 時間（本日の 0 時を過ぎると、本日の記録がなければ「不明」に戻る）（`scope-evaluator.ts` の `windowStart`・`evaluateScope`・`oldestUsedObservedMs`。結果は、`EvaluationDraft.basisStale` → 評価結果の任意の項目 `basisStale`。API は、「現在」（ダッシュボードの `current`・観点の詳細の `short`）に、`basisStale` を返す。通知・連携・状態の変化の判定は、古いデータで判定した「現在」も、新しい値と同じに使う。連携のペイロードの項目は変えない）。**最新の値の取得元**: 自動取り込みが有効な設備は、水準の値・ステータスは、自動と手動のうち新しい方。累積の値の比は、自動だけ（D-26。手動を混ぜない）。手動入力だけの設備は、これまでどおり、24 時間の窓の中の最新。基準の全体は、[evaluation.md](../viewpoint/evaluation.md) 5 章。**「不明」の理由の種類**: データ不足（未入力・未取得・古い）と、待てば解消する（累積が 0 で比が算出できない。以前は、収穫精度の「現在」の最低件数にも使った。以前に保存した結果の読み取りのため、値は残す）の 2 つを、評価の結果に持たせる（`unknownReason`。以前の保存は、データ不足として扱う）。データ入力・取り込みへの案内は、データ不足のときだけ出す。画面の「現在」の見出しは、基準を示す（最新の値〔記録の時刻。`basisObservedAt`〕）。古さの上限を超えた「現在」は、値の近くに、計測時刻と理由の注記を示す（`components/current-stale-value.ts`。状態が「不明」〔データ不足〕で、値と計測日時があるときだけ）。収穫速度の「現在」の欄だけ、最新の累積値であることを注記する（TODO: 累積の基準を提供元に確認できたら、文言を直す） | evaluation.md 5章は、短期を「直近値（観点に応じた直近の集計）」とし、短期を持たない観点は未定だった | 決定済み（ADR-0017。評価関係者に確認する。Q-009） | `domain/evaluation/scope-evaluator.ts`、`measures.ts`、`viewpoints/`、`shared/constants/items.ts` |
| 13 | データの品質（欠損・不正・遅延） | **不正**（INVALID）: 型・範囲外、未定義のステータスコード、計測日時が受信より5分を超えて未来。**欠損**（MISSING）: 値がない（0 で代用しない）。**遅延**（LATE）: 受信が計測から60分を超えて遅れた。評価には、有効（VALID）・遅延（LATE）の値を使い、欠損・不正は使わない。受信が評価時刻より後の値は使わない。不正な値は元の値を残す。**カタログにない項目は、保存せず、棄却数に数える**（取り込みの側で、先に棄却する）。**【決定（[ADR-0016](../adr/0016-ingestion-federation-rules.md)）。範囲・未来の許容は実装済み（2026-11-12）。手動入力の狭い上限は、実装済み】範囲外の数値は不正（温度 −50〜100℃、湿度 0〜100%、照度 0〜200,000 lx、CO2 0〜10,000 ppm、1果実あたりの収穫時間 0〜3,600秒。範囲は、項目の定義〔`items.ts`〕にあり、取り込み・手動入力の共通。手動入力の1果実あたりの収穫時間は 0〜300秒。項目の定義の `manualMax`。実装済み）。件数・金額・時間・分は、単位・集計期間が決まったら範囲を足す。外れ値の検出はしない。遅延（60分は設定値）は評価に使う。計測日時の未来の許容は、取り込みが既定5分の設定値（`INGESTION_FUTURE_TOLERANCE_MINUTES`。0〜60）、手動入力は5分固定** | FR-1.6、evaluation.md 4章。決定: ADR-0016（D-09・D-10・D-13） | FR-1.6 | `domain/observation-quality.ts` |
| 14 | データ活用度合いの「全データ数」 | 期間（最初の観測値の日時から評価時刻まで）を、間隔（取り込み間隔の既定値。手動入力は1日）に区切り、データの入口（ロボット・環境センサー・手動入力）ごとに、**値が1件以上あった間隔の数を取得数、間隔の総数を全データ数**とする。ロボット・センサーが登録されていない入口は、全データ数に含めない。観測値が1件もなければ「不明」。**【決定（[ADR-0017](../adr/0017-evaluation-rules.md)）】スロット = 設備ごとの「古い」の基準（取得間隔 × 3、最低 3 分。ADR-0016 D-12）** | operation-health.md の確認事項（全データ数の定義が未定だった） | 決定済み（ADR-0017） | `domain/evaluation/measures.ts` |
| 15 | MTTR の単位・運用コスト・EconomicProductivity | 復旧に要した時間は分で入力し、MTTR は**時間**（÷60）で判定する。運用コスト（円）＝（ロボットコスト＋人件費）（円/時間）× 稼働時間 ＋ メンテナンス費 ＋ 電気代。EconomicProductivity ＝（可販果率÷100 × 収穫速度（個/時間）× 稼働率÷100）÷ 運用コスト。**単位を円とすると、判断基準（1.0／1.2）に対して値が小さく、異常になりやすい**。**【決定（[ADR-0017](../adr/0017-evaluation-rules.md)）】4 つの費用は、すべて円/時間にそろえ、運用コスト（円/時間）= 4 項目の合計。経済生産性は、根拠が確認できるまで、判定から外し、参考として表示する（コスト効率の判定は、可販果率・平均処理時間・稼働率）。復旧に要した時間は、分で入力し、MTTR は時間（÷60）で判定する（現状を恒久化）。「復旧に要した時間」は、故障回数と同じ入力の中の合計。操作性は、期間内の入力の平均（1 作業あたり）** | robot-health.md の確認事項（単位・集計期間の混在だった）。判断基準の値は変えず、式のみ仮決めだった | 決定済み（ADR-0017）。経済生産性の根拠は確認する（Q-007） | `domain/evaluation/viewpoints/robot-viewpoints.ts`、`helpers.ts` |
| 16 | 診断メッセージ・推奨アクション | 観点・ステータスごとの文言は、共通のひな形（根拠の指標と値・判定、不明の理由）＋観点ごとの注意・異常時の1文。「不明」（評価前を含む）の推奨アクションは、全観点共通の1文（`shared/constants/status.ts` の `UNKNOWN_ACTION`。ダッシュボードのカードと、観点の詳細で同じ文言を使う） | evaluation.md 6章（文言は未定だった） | 決定済み（ADR-0017）。現場の対応手順は確認する（Q-010） | `domain/evaluation/messages.ts`、`viewpoints/`、`shared/constants/status.ts` |
| 17 | 取り込みの再試行・重複判定 | 接続・一覧の取得は、最大3回（初回を含む）、待ち時間 1秒 → 2秒（倍々）。それでも失敗なら、失敗を記録して通知（UC-24）。同じファイルは、（識別子が同じで、最新の版とハッシュが同じ）なら取り込まない（ファイルごとに最新の版の 1 件を記録する。名前が違えば、内容が同じでも別のファイル）。**識別子が同じで内容が変わったファイルは、新しい版として取り込む**。**【実装済み（ADR-0016 の D-08）】変わった観測値だけを保存・連携に積む**: 一意キー（設備・項目・計測日時・取得元）で既存の観測値を引き、**値と品質が同じなら、触らない**（受信日時も、そのまま。新しい計測がなければ、「最終のデータ取得」が更新されず、「古い」を検知できる）。新しい計測日時の観測値は、新しく保存する。同じ計測日時で値が違えば、上書きする（受信日時も更新）。消えた行は、反映しない（観測値を消さない）。連携キューの項目・取り込みログの件数・評価の更新は、変わった分だけ。**更新日時が 1 秒以内のファイルは、読まずに、次の周期に回す**（書き換えの最中の読み取りを避ける。続けて回すのは 2 周期まで。更新日時が現在時刻より未来のときは、回さずに読む。数えは、プロセスの中だけで持ち、プロセスが替わると、数え直す）。形式違いのファイルは、失敗として記録し、同じ内容を再び取り込まない。ファイルの読み取り・一覧の取得・接続テストは、30 秒（`ingestion.ioTimeoutMs`）で打ち切る。10 MiB（`ingestion.maxFileBytes`）を超えるファイルは、読まずに失敗とする。ファイルの取り込み中の想定外の例外は、原因（種類・メッセージ・ファイルID）をログに残し、取り込みログ（失敗）と通知を残してから、呼び出し元へ伝える。**【決定（[ADR-0016](../adr/0016-ingestion-federation-rules.md)。実装済み）】周期の中の再試行（最大3回・1秒→2秒）と、重複判定の規則は、恒久化。提供元のファイルは、JSON 形式で、更新のたびに全体が書き換わり、中身は最新の値だけ（通常 1 MB 以内）。毎周期読み、内容のハッシュが同じなら何もしない。違えば解析し、新規・変更の観測値だけを保存・連携に積む（新しい計測がなければ、受信日時を更新しない）。消えた行は反映しない。10 MiB の上限は維持。更新日時が1秒以内のファイルは、次の周期に回す（更新日時が未来のとき、または、2周期続けて回されたときは、読む）。読めない・大きすぎるファイルは、毎周期再試行する。原本は、残さない（提供元に任せる）。配信の再試行は、別に決める** | UC-08・FR-1.6・data-flow.md 3章。決定: ADR-0016（D-07・D-08・D-09） | Q-001 | `application/ingestion/ingestion-service.ts`、`application/settings.ts` |
| 18 | 連携の再送・保留 | 連携対象: 取り込んだファイルごとの観測値（生データ）、観点の最終ステータスが変わったときの評価結果（派生データ）、設備の名前・ID（登録・修正のとき。削除では送らない。ADR-0024。 の PR 2）。送信失敗時は、間隔を広げて再試行（5分から、試行ごとに2倍、上限12時間。**決定: 上限を 60 分に縮める**。基盤が、ふだん停止していて、起動が不定期のため。ADR-0024。 の PR 1）。農業情報基盤の停止は「保留」、拒否・想定外は「失敗」。**復旧後は、送信に成功したら、溜まった保留・失敗の項目の次の再試行を、すぐ（今）に戻して、積んだ順に送る**（実装済み。ADR-0016 の D-06）。戻す件数は、1 回の成功につき、最大でバッチの件数（100 件）の、古い順で、試行の回数は変えない（戻した項目が送れたら、次の 100 件を戻す。1 回 100 件、5 分ごと）。送信に失敗した実行では、戻さない（停止の間は、間隔を広げて再試行する）。取り出しは、次の試行の日時の順（同じ日時は、積んだ日時の順）で、DynamoDB では、未送信の項目の GSI1 を、次の試行の日時の範囲で読む（期限が来た項目・先の項目だけを読み、溜まった件数に比例して読まない）。追いつく時間の目安（概算）: 1 回 100 件・5 分ごとで、1 時間に最大 1,200 件。**破棄の期限（実装済み。ADR-0016 の D-06）**: 積んでから、期限（設定値 `FEDERATION_EXPIRY_DAYS`。既定30日。ちょうど30日は過ぎていない）を過ぎても送れていない項目は、送らずに破棄する（状態「期限切れ」。内容は消す）。期限は、次の試行の日時が来て取り出した項目で確かめる（先の項目は、次の試行の日時（最大12時間先）まで待つ）。破棄したら、連携のログに結果「期限切れ」（件数・メッセージ）を記録し、通知（種別 `FEDERATION_EXPIRED`。同じ種類は、60分に1件。本文に件数は含めず、連携のログを確認するよう促す）を作る。通知の失敗は、連携の処理に影響させない。農業情報基盤が停止中でも、期限切れの項目は破棄する。**1 項目の大きさ（確認・対応済み。ADR-0016 の D-06）**: 連携キューの 1 項目は、データベース（DynamoDB）の 1 項目で、上限は約400 KB。観測値は、1 件が約300バイト（JSON）。DynamoDB Local での実測: 同じ形の観測値は、1,500件（約460 KB）まで保存でき、2,000件で上限を超えた。1 ファイル分の観測値が上限の件数（1,000件。約300 KB）を超えるときは、複数の項目に分けて積む（順序を保ち、参照に `#part-{番号}-of-{総数}` を付け、内容に `part: { index, total }` を持たせる。上限以下は、分けない）。ファイルの上限（10 MiB）では、観測値が数十万件になりうるため、項目は数百になる。**【決定（[ADR-0016](../adr/0016-ingestion-federation-rules.md)。D-05 は連携方式、積む対象は D-08）】送信の順序は保証しない（基盤の形式は、順序に依存しない時系列にする）。冪等性は、観測値の一意キー（設備・項目・計測日時）と連携項目の ID を送り、受け手で吸収する（ただし、農業情報基盤では、実機で、QuantumLeap が重複を吸収せず、同じ時刻の行が重なることを確認した。重複を受け入れる。ADR-0024 の 5 章）。連携に積む対象を、新規・変更の観測値だけにすることは、D-08 で実装する** | ADR-0004（方針は設定で持てる形）。FR-8.3。決定: ADR-0016（D-06） | Q-005（決定済み。ADR-0024） | `application/federation/federation-service.ts`、`application/settings.ts` |
| 19 | Web Push の購読・配信 | 購読は、利用者・端末ごと（エンドポイントごと）。状態（有効・無効）は端末ごとに確認する（`GET /push-subscription?endpoint=`）。通知を作ると、Web Push の配信（待機）を持つ。**配信の状態は、購読ごと**（通知の `webPushDeliveries`。未試行・失敗〔再送待ち〕・成功・断念）で、通知の `deliveries` の WEB_PUSH は、そのまとめの状態（未完了の間は PENDING。すべて成功か、配信する相手がなければ SUCCESS。断念があれば FAILURE で終了）。**配信の対象は、最初の配信の実行時点（作成から最大 1 分後）の、有効な購読**で、そのあとに購読した端末には、過去の通知を配信しない（画面内の通知で見られる）。購読がなければ、配信は完了とする（画面内の通知のみ）。**失敗した購読にだけ**、JB-04 で再送する（届いた購読には再配信しない）。**再送の間隔は、1 分から倍々（1・2・4・8・16・32 分。上限 60 分）。通知を作ってから 60 分を過ぎたら、未完了の購読への配信を断念する**（断念した通知は、画面内の通知として残る）。**Web Push の有効期限（TTL）は、その期限までの残りの秒数**（`NotifierPort.deliver` の `ttlSeconds`）。購読が無効なら（配信で無効と返る、または、再送待ちの間に解除された）、購読を無効にして、その購読への配信は断念する。設定は、`webPushRetryBaseMinutes`（1）・`webPushRetryMaxMinutes`（60）・`webPushExpiryMinutes`（60）。**【決定（ADR-0019）】購読は、利用者 × 端末で、この端末の有効化・解除だけ。宛先は、その設備を閲覧できる利用者（設備の割り当てと一緒）。実配信は、実装済み。再送は、実装済み**。**実配信**: `PUT /push-subscription` は、`{ endpoint, keys? }`（`keys` は `{ p256dh, auth }`。base64url。購読に保存し、API の応答には出さない。なければ、本文なしで配信）。配信アダプタは、VAPID の秘密鍵を、配信のたびに SecretPort（`web-push/vapid-private-key`）から読み、送信の結果を、2xx＝配信・404/410＝購読が無効・それ以外＝一時的な失敗（再送）にする。本文は `{ title（種別の表示名）, message（300 文字まで）, notificationId }`。**【テスト通知】** 設定画面の「テスト通知を送る」は、自分のこの端末の購読だけへ、同じ配信アダプタ（`NotifierPort.deliverTest`。実配信かダミーかは、`WEB_PUSH_DELIVERY` に従う）で送る。本文は `{ title: 'テスト通知', message, notificationId: 'test' }`、有効期限（TTL）は 60 秒。**通知の記録は作らず、通知の配信の記録（`deliveries`・`webPushDeliveries`）にも含めない**。**1 分に 1 回まで**: 購読の記録の `testSentAt`（直近のテスト通知の日時。購読し直しても残す）で判定し、送る前に書く（失敗も数える。Lambda の複数の実行環境でも守る。ログインの試行回数の制限と同じ考え方〔ADR-0008〕）。**購読が無効になったことの判定**: 状態の応答の `isInvalidated`（宛先を指定したときはその端末の購読、指定しないときは有効な購読がなく無効にされた購読がある利用者）。配信の結果で購読が無効にされた記録（`isActive: false`）が、もう一度有効にするまで残ることを使う | FR-7.2・FR-7.7 | 決定済み（ADR-0019）。通知手段・現場の端末は、ユーザーが判断（Q-011。対応する環境は ADR-0019） | `application/notification/notification-service.ts`、`application/settings.ts` |
| 20 | ステータスコードの状態判定 | 走行: `RUNNING`・`HARVESTING`、それ以外は停止。姿勢異常: `FALLEN`。故障・異常: カテゴリが異常。定義にない・削除済みのコード値は、不正な値。**【決定（[ADR-0017](../adr/0017-evaluation-rules.md)）】状態は、カテゴリ（正常・注意・異常）で判定する。走行・姿勢異常・故障の区分は置かず、ステータスコードの名称・説明で表す。`describeRobotState` は、整理する（削除はユーザーに確認）** | FR-3.3（コード仕様が未提供） | Q-001 | `domain/status-code.ts` |
| 21 | 取り込み後・手動入力後の評価 | 取り込みの保存後に、評価を更新する（評価の失敗は、取り込みの結果に影響させない）。手動入力の登録・修正・削除後の評価・通知は、通常の規則（保存後に再評価。状態変化で通知）で扱う。**取り込み・手動入力の保存後は、データが変わった設備と、それを含むハウスだけを評価する**（`evaluateAffected`。ほかの設備の評価の更新は、定期の評価 JB-02 が行う。手順10の負荷テストで、全設備の評価が、同時接続の保存の応答を遅くしたため）。設備・ステータスコードの変更後、判断基準の変更後は、全設備を再評価する（失敗しても、変更の結果に影響させない）。評価は、設備ごとの区切りで、イベントループへ制御を戻し、実行の開始の直前に届いた要求は、同じ回にまとめる。**【決定（[ADR-0018](../adr/0018-manual-input-and-data-rules.md)）】修正・削除の後の評価の更新と通知は、この規則のまま。通知に、修正が原因であることは示さない。SC-07 でも、評価の更新（AWS は数分）を示す** | FR-5.4、UC-18 | 決定済み（ADR-0018） | `application/ingestion/ingestion-service.ts`、`application/manual-entry/manual-entry-service.ts` |
| 22 | 保存期間 | 観測値・手動入力・評価結果・状態変化の履歴・通知・変更履歴は、**期限なし**。**取り込みログ・連携ログ・送信済みの連携項目は、90 日で自動削除**（TTL。決定。[ADR-0018](../adr/0018-manual-input-and-data-rules.md)。**実装済み**。DynamoDB は `ttl`〔ログは日時の 90 日後、送信済みの連携項目は送信済みになった時点の 90 日後。以前の項目には付けない〕。ローカルは、時計を渡したとき、読み書きで消す〔DynamoDB の削除は、期限から遅れることがある〕。**連携キューの「送信済み」の件数は、消えた分を含む累計**〔画面は「送信済み（累計）」〕）。バックアップは、PITR 35 日（変更なし） | NFR-3.6・NFR-4.2 | 決定済み（ADR-0018）。保存期間の指定・バックアップの世代の要望はない | `infrastructure/common/log-retention.ts`・`infrastructure/dynamodb/ingestion-repositories.ts`・`infrastructure/local/repositories/ingestion-repositories.ts` |
| 23 | セッションのブラウザでの保持 | アクセス・リフレッシュトークンを、`sessionStorage` に保持（タブを閉じると消える）。`dangerouslySetInnerHTML` は使わない。Cognito への移行時に、Cookie（HttpOnly）方式も含めて見直す | 基礎部分の簡素な方式 | 決定済み（ADR-0008・ADR-0013） | `src/frontend/api/session-storage.ts` |
| 24 | 設備の削除・識別子 | **設備を削除すると、配下の設備（ハウスの場合）とデータも削除する**（決定。[ADR-0018](../adr/0018-manual-input-and-data-rules.md)。**実装済み**）。削除は、2 段階: (1) 削除の操作で、設備（ハウスは配下も）を削除済み（`isDeleted`）にし（画面・評価・取り込み・計測データ・手動入力の一覧から外れる）、削除の要求（`EquipmentDeletion`）を記録し、変更履歴（削除の操作・実行者）を残す。(2) ジョブ（JB-05。`application/equipment/equipment-deletion-service.ts`）が、観測値・手動入力と個別の変更履歴・評価結果・状態変化の履歴・設備ごとの最終の取り込みとファイルの取り込み済みの記録・送信していない連携項目・設備ごとの認証情報（ハウスは、閲覧の割り当ても）を削除し、ジョブのロックの期限だけ待って、もう一度削除（実行中の書き込みの掃除）してから、設備の記録を消し、変更履歴に、削除した件数を残す。変更履歴・通知・取り込みログ・連携ログは残す。削除中の設備と同じ設備 ID は、登録できない（409）。削除が終わった設備 ID は、再登録できる。以前の論理削除で、削除の要求がない設備は、移行コマンド（`pnpm migrate-deleted-equipment`）で、削除の要求にする。ハウスは親を持てず、ロボット・センサーは親のハウス（削除されていないもの）が必須。**データ上の識別子（`externalId`）は、同じ種別の中で一意（取り込みの照合には使わない）。ファイルパス（`sourceFilePath`。ロボット・センサーだけ。[ADR-0023](../adr/0023-http-file-source-per-equipment-file.md)）は、すべての設備の中で一意（1 設備 = 1 ファイル。ロボット・センサーの種別を問わない）**（重複は 409。削除済みは数えない） | FR-2。画面で、配下を含む削除を、確認のダイアログで明示する | FR-2 | 決定済み・実装済み（ADR-0018） | `application/equipment/equipment-service.ts`・`equipment-deletion-service.ts` |
| 25 | ステータスコードの再登録 | **論理削除したコード値と同じコード値は、再び登録できる**（削除を取り消し、新しい内容で有効にする）。有効なコード値との重複は 409。コード値は変更できない（名称・説明・カテゴリのみ） | FR-3.2（再利用の扱いは未定） | FR-3 | `application/equipment/status-code-service.ts` |
| 26 | 手動入力の一意性・連携 | 同じ設備・項目・計測日時の手動入力は、1つだけ（重複は 409。修正で解消する）。保存・修正・削除は、観測値（取得元＝手動入力）と評価・変更履歴に反映し、**連携キューにも積む**（生データとして、取り込みと同様に連携） | FR-4.1.4、FR-8.1 | FR-4.2 | `application/manual-entry/manual-entry-service.ts` |
| 27 | ユーザー管理の制約 | ログイン中のユーザー自身は削除できない（409）。ロールは、設定にあるものだけ。ユーザーの削除・ロールの変更は、次のリクエストから反映する | FR-9.4（制約は未定だった） | 決定済み（ADR-0013） | `application/auth/user-service.ts` |
| 28 | 通知のメッセージの対象名 | 取り込み失敗の通知のメッセージには、取り込み元の**表示名**（「ロボットデータ」「環境センサーデータ」）を使う（未知の取り込み元は識別子）。通知の対象列は、設備の名称（階層にない場合は設備ID）・取り込み元の表示名で示す | FR-7.5。農作業者が、識別子でなく名称で対象を判断できるように | FR-7.5 | `application/ingestion/ingestion-settings.ts`（`sourceDisplayName`）、`frontend/pages/notifications-page.tsx` |
| 29 | 取り込みの即時取得 | `POST /ingestion/{id}/run` は、**取り込みを同期して実行し、結果を 202 で返す**（恒久の仕様。機能仕様書 3.10・4.2。結果は、取り込みログでも確認できる）。実行中は 409。画面は、「取得中…」を示し、結果の件数を表示し、ログ・連携の状況を読み直す。実行前の確認ダイアログは設けない（取り込みは、差分だけを保存するため、副作用が小さい） | FR-1.7。E2E で結果を確定的に確認するため | 決定済み（[ADR-0016](../adr/0016-ingestion-federation-rules.md)） | `presentation/admin-handlers.ts`、`application/ingestion/ingestion-service.ts` |
| 30 | 手動入力の画面の既定 | 計測日時の既定は現在（日本時間）。直前に入力した設備・カテゴリを、ブラウザ（`localStorage`）に記憶して、次の入力の既定にする（保存できない環境では、記憶しない）。URL の `?equipmentId=` で設備を明示したとき（異常・注意の観点の「対応の結果を記録する」から）は、一覧にある設備なら、記憶した設備より優先する（機能仕様書 3.5）。入力の検証は、API と同じ（shared）を、保存の前に行い、API が正 | FR-4.1（入力の負担を減らす） | - | `frontend/components/manual-entry-form.tsx`、`shared/schemas/manual-entry.ts` |
| 31 | 推移（FR-6.5、6.10）の粒度・期間・表示方法 | メトリクスの推移は、**「直近 24 時間」（旧「当日」。1日）: 直近24時間の1時間ごと**（状態値は最新）、**直近7・30・60・90日: 日本時間の日ごと**（長期の集計）。区間ごとに、評価と同じ算出式でメトリクスを求め、データがない・算出できない区間は欠損（0 で代用しない。グラフは線を途切れさせる）。期間の平均値は、値がある区間の平均（**【決定（[ADR-0017](../adr/0017-evaluation-rules.md)）】診断の値と同じ算出式を、期間全体に当てた「期間の値」に変える**）。観点のステータスの推移は、状態変化の履歴から、期間の開始時点のステータスと期間内の変化を、時系列の帯と一覧で示す。「現在」を持たない観点（重点 2 観点以外の 8 観点）は、短期視点でも長期の推移を返し、短期のフィードバックは示さない（画面は、視点ごとの判定を診断の欄に 1 箇所だけ示し、`series` の `feedback` は使わない）。グラフは、期間（直近N日）の選択に従い、判断基準の区分を背景の帯で示す | FR-6.5、6.10 の推移の粒度・期間・表示方法が未確定だった（機能仕様書 7章）。要求は「グラフ等」 | 決定済み（ADR-0017。粒度・表示方法は、現状を恒久化。ステータスの推移は、最終ステータスの履歴で、期間を変えても同じ。画面に説明する） | `domain/evaluation/series.ts`、`application/query/viewpoint-query.ts`、`frontend/components/trend-section.tsx`・`line-chart.tsx` |
| 32 | 開発用 API の有効化 | **環境変数 `DEV_API_ENABLED=true` と明示したときだけ有効**（既定は無効）。`production` と Lambda では、指定にかかわらず無効。有効なときは、起動時に警告を出し、時刻を操作できる時計を作る | security.md（全 API に認証・認可）。全データの消去・時計の操作・ジョブの強制実行が、ログイン済みの全員に開放されることを防ぐ（レビュー V-001・V-002・V-143） | E2E・負荷テストの設定で、明示的に有効にする。専用の権限（`dev:operate`）の追加は、権限の一覧の変更を伴うため、未実施 | `runtime/config.ts`、`runtime/container.ts`、`runtime/lambda.ts` |
| 33 | 接続元の識別 | `CLIENT_IP_HEADER`（指定したヘッダーの IP。ADR-0010）→ `TRUSTED_PROXY_HOPS`（既定 0。0 は `X-Forwarded-For` を信頼しない。N は、末尾から N 番目の値）→ 接続情報 → ユーザーID単位 | クライアントが付ける `X-Forwarded-For` の先頭を使うと、試行回数の制限を回避できる（V-007・V-008） | 本番の経路（確定済み。ADR-0010） | `presentation/client-address.ts` |
| 34 | データ取得の停止の通知 | 新しいデータ（自動取り込みの受信）が、**設備ごとの基準（その設備の取得間隔 × `STALE_AFTER_INTERVALS`〔既定 3〕、最低 3 分）を超えて止まった**設備を、「データ取得停止」として通知する（JB-01 の中で判定。**取り込み元ごとに 1 件**で、止まった設備の名前をまとめる〔先頭の 3 つ。残りは「ほか N 件」〕。止まった設備が増えたとき・回復〔新しいデータが届いた〕のあとの再停止のときに通知し、同じ停止が続く間は再通知しない）。一度もデータを取り込んでいない設備・無効な取り込み元は対象外。通知の種別は `INGESTION_FAILURE`（重複抑制のキーは別）。`INGESTION_STOP_NOTIFICATION_ENABLED=false` で無効にできる。**【決定（[ADR-0016](../adr/0016-ingestion-federation-rules.md)）】基準は、設備ごとに、その設備の取得間隔 × 3、最低 3 分** | ファイルが 0 件でも取り込みは成功になり、ロボット・センサーの停止（通信断・出力の停止）が、誰にも伝わらない（V-018） | Q-010・Q-011（通知の条件・宛先） | `application/ingestion/ingestion-service.ts`（`notifyStoppedSources`） |
| 35 | ファイル単位の失敗の通知 | **既定で通知する**（設定で切り替えは残す）。`INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED=false` で、通知しない。読み取り不可・形式違い・大きすぎるファイルの失敗も、取り込み失敗として通知する（実装済み。それまでは、既定で通知しなかった。No.17・UC-24 の仕様） | 失敗の通知が、ファイル一覧の取得の失敗だけでは、ロボットが壊れた形式を出し続けても、気づけない（V-017）。通知の条件は、発注者の確認が先に必要なため、既存の仕様を保ち、設定で切り替える | 決定済み（ADR-0019） | `application/ingestion/ingestion-service.ts`、`application/settings.ts` |
| 36 | 計測日時の解釈 | プロファイルの `utcOffsetMinutes`（既定 540 = 日本時間）。**タイムゾーンのない日時は、日本時間として解釈**する（実行環境のタイムゾーンに依存しない）。ISO 8601 以外・存在しない日時は、読み取れない記録として数える。タイムゾーンつき（Z・±hh:mm）は、そのまま。JSON は、設定した項目が1つも読み取れない、CSV は、設定した項目の列が1つもない場合は、形式違い（構造の変更の検出） | 開発 PC は日本時間、Lambda は UTC のため、ローカルでは動き、本番で9時間ずれる、気づきにくい不具合を防ぐ（V-019・V-020） | Q-001（日時の表記・タイムゾーン） | `infrastructure/format-profiles/declarative-profile.ts`、`*.profile.json` |
| 37 | 外部通信のタイムアウト・ジョブの最大実行時間 | ファイルサーバー（一覧・読み取り・接続テスト）・農業情報基盤の送信・Web Push の配信は、30 秒（`ioTimeoutMs`）で打ち切る（農業情報基盤は「保留」、Web Push は配信の失敗）。HTTP のファイルサーバーは、1 回のリクエストの待ち時間を 10 秒とし、一覧は設備ごとの HEAD を順に送るため、設備が多く応答が遅いと、全体で 30 秒を超えて、その周期の取り込みが失敗として扱われる（ロボット・センサー 1 台ずつの想定では問題ない。設備が増えるときは、見直す。ADR-0023）。スケジューラは、ジョブごとに 10 分で打ち切り、ログに残して、次のジョブへ進む | 応答しない通信が、評価・連携・通知の配信を止め続けないように（V-042）。実際のタイマーを使う（`ClockPort` の sleep は、テストで待たずに進むため） | 実ファイルサーバーの特性（Q-002） | `application/with-timeout.ts`、`application/jobs/scheduler.ts` |
| 38 | ユーザー管理の保護 | ユーザー管理の権限を持つ利用者が、**1人もいなくなる変更（最後の管理者を権限のないロールへ変更）は 409**。ユーザーの削除で、Web Push の購読とセッションも削除する。パスワードの再設定で、セッションを失効する | 画面から回復できなくなることを防ぐ（V-010）。削除後も通知が届き続ける・削除前のトークンが再登録で復活することを防ぐ（V-004〜V-006） | 決定済み（ADR-0013） | `application/auth/user-service.ts` |
| 39 | 判断基準の閾値の範囲 | 単位が % の指標は、すべての閾値が 0〜100。それ以外は、物理的な範囲が未定義のため、検証しない | 判定が発動しない（常に正常・常に異常）基準を、保存できないように（V-028） | 指標ごとの範囲（Q-001・Q-007）。判断基準の既定値は、暫定（決定。ADR-0017。画面に説明する） | `shared/schemas/criteria.ts` |
| 40 | データの新しさの判定 | ダッシュボードの「最終のデータ取得」・鮮度は、**自動取り込みで、削除されていない観測値**だけで判定する（手動入力は含めない）。**【決定（[ADR-0016](../adr/0016-ingestion-federation-rules.md)）】自動取り込みが有効でない間（手動のみの運用）は、警告を出さず（`dataFreshness` = `MANUAL`）、最終の手動入力（`lastManualInputAt`。入力・修正した日時。論理削除を除く）を示す。単位は設備: 同じ種別の取り込み元が有効で、取得先がある（HTTP は `sourceFilePath`。モック・S3 は種別が合えば対象）設備が、自動取り込みの対象。選んだ設備（ハウスなら配下）に、対象が 1 つもなければ、手動のみ。対象があれば、従来どおり（対象でない設備は判定しない。手動入力は含めない）** | 手動入力で、ロボット・センサーの供給の停止が隠れないように（V-024） | FR-6.3 | `application/query/dashboard-query.ts`、`application/ingestion/auto-target.ts` |
| 41 | 収穫の情報（本日・今月の収穫量と、今月の見込み）の集計 | **【決定（[ADR-0028](../adr/0028-dashboard-improvement.md)）。実装済み〔日ごとの値の集計と保存〔書き込み〕は段階 A、読み取り〔`summarizeHarvest`・API の `harvest`〕と画面の表示は段階 B〕】** **境界**: 本日＝JST の 0 時から現在まで、今月＝JST の 1 日 0 時から現在まで（暦日・暦月。規約どおり、日単位の区切りだけ JST）。**日ごとの値**: ロボットごと・JST の暦日ごとに、その日に手動入力の収穫数があれば手動、なければ自動を使う（手動優先。1 日の中では、自動と手動を混ぜない〔累積の値の増分が壊れるため〕）。手動の値が、その日の途中までの累計のとき、その日は手動だけで求めるため、手動の最後の入力より後に、自動で収穫した分は含まれない（手動入力は、その日の最後の値が、その日の収穫量になる）。**今月**＝日ごとの値の合計（本日の値を含む）。**ハウス**＝選んだハウスの配下のロボットの合計（台ごとの内訳は出さない）。一部のロボットのデータが古い・欠けているときは、取れる分の合計に、「N 台中 M 台のデータが古いため、少ない可能性があります」の注記を添える。手動の値を含むときだけ、取得元の注記を添える（functional-specification.md 3.1）。**見込み**＝昨日までの今月の累計 ＋（今日から月末までの日数。今日を含む）×（直近 7 日〔昨日まで〕の日平均）。日平均は、日ごとの値（日ごと・手動優先）から求め、今日の実績は、見込みに使わない（日の途中で値が揺れないようにする）。細部: 直近 7 日の窓は、前月の日も含める（月初から出せる）。今月の記録が 1 件もなくても（今月の収穫量が「—」でも）、前月を含む窓に有効な日が 3 日以上あれば、見込みを出す（昨日までの今月の累計は 0 として求める。例: 12/1 に、前月の直近 7 日〔11/24〜11/30〕のうち記録のある日が 6 日・合計 30,000 個〔日平均 5,000 個〕なら、0 ＋ 31 × 5,000 ＝ 155,000 個）。出せないのは、有効な日が 3 日未満のときだけ。その日の収穫数の記録が 1 件もない日は、平均から除き、記録があり増分が 0 の日は、0 として含める。平均に使える日が 3 日未満なら、見込みを出さない（「データが足りないため」と案内する）。複数のロボットは、ハウスの日ごとの合計（配下のいずれかの記録がある日を、有効な日とする）から、日平均を求める。見込みが、今月の実績より小さいときは、実績を見込みとして示す（今月の実績があるときだけ）。「見込み」であることと、前提（直近 7 日の日平均が続いた場合）を、一緒に示す。**集計と保存**: ロボットの評価（`evaluateAndSave`。評価のジョブ〔JB-02。5 分ごと〕・取り込みのあと・手動入力の保存の直後・デモの投入）の最後に、ロボットごとの日ごとの値（今日を含む 38 日分。今月の分と、月初の見込みのための前月の 7 日分）と、その日の取得元（自動・手動）を集計して保存する（通常の評価は、読んでいる 90 日分の観測値から、窓の全体を作り直す。ハウス・センサーは書かない）。API（`dashboard-query`）が、保存値を、対象のロボット分まとめて 1 回で読み（`listDailyHarvest`）、純粋関数 `summarizeHarvest` で、ハウスの合計・今月・見込み・手動の日・台数を求めて、応答の `harvest` に、構造化した値で返す（注記の文章は、画面の辞書で組み立てる）。「N 台中 M 台」の M は、自動取り込みのデータが古いロボット（手動のみの運用は、古さを判定しないため、数えない）と、記録のないロボットの合計（重ねない）。全台が古い・記録なしのとき（M と N が同じ）は、この注記を出さない（「少ない」ではなく、値は「—」または記録のある分で、「—」と「本日の記録がありません」で足りるため）。収穫量は、取り込みから約 1 分で更新される（評価のジョブの分は、最大 5 分）。手動入力の保存の直後（AWS の `EVALUATION_ON_WRITE=deferred`）の「現在」だけの評価は、読んでいる 7 日分の観測値から、そのロボットの直近 7 日分（今日を含む）の日ごとの値だけを再計算して、保存済みの値と合わせて保存する（保存済みの項目がなければ、書かない。7 日分だけの項目は、今月を少なく見せるため）。7 日より前の日付で入力したときだけ、その日の値は、次の通常の評価で反映する。最初の通常の評価で、既存の観測値から、38 日分を作る（それまでの最大 5 分は、収穫量の欄は「―」）。書き込みの失敗は、ログに残し、評価を失敗にしない。保存の形は、[data-model.md](../data/data-model.md) 2.2。**評価の取得元との関係**: 評価（収穫精度・コスト効率など、収穫数を使う評価）は、D-26（窓の中に自動があれば自動だけ、なければ手動だけ。No.9）のまま変えない。収穫量の表示（日ごと・手動優先）とは、規則が別になるため、同じ日・同じ設備に自動と手動の両方があるとき、画面の収穫量と、評価の母数（収穫数）が、まれにずれる | ダッシュボードに、収穫の情報を示す。画面の更新（約 10 秒）のたびに観測値から集計する案は、1 人・1 台あたり月 約 1,000 円（仮定。実測は未確認）で、利用者・ロボットが増えると、月 5,000 円の目安を超えるため、採らない（ADR-0028） | 決定済み（ADR-0028）。**7 日・3 日は、仮の値**で、根拠は未確認（実証実験のデータで、式・値を見直す）。TODO: ロボットが、動かない日に更新を送るか（記録なしの日になるか、増分 0 の日になるか）を、提供元に確認する（見込みの高さに影響する）。見直しの条件: 夜間も稼働するロボットで、0 時の区切りに問題が出たとき（一日の始まりを設定値にする）。収穫量と評価の母数のずれが、問題になったとき（収穫数だけ、または累積の 5 項目すべてを、日ごと・手動優先にそろえることを、別の Issue で検討する） | `domain/harvest/daily-harvest.ts`（`computeDailyHarvest`・`mergeDailyHarvestDays`）、`domain/evaluation/measures.ts`（`cumulativeIncrement`。評価の累積と共有）、`application/evaluation/evaluation-service.ts`（`saveDailyHarvest`）、`shared/schemas/harvest.ts`、`shared/time.ts`（`jstDateKey`・`addJstDays`・`daysInJstMonth`・`jstMonthKey`）。読み取りは、`domain/harvest/harvest-summary.ts`（`summarizeHarvest`）、`application/query/dashboard-query.ts`（応答の `harvest`）、定数は `shared/constants/harvest.ts`（見込みの窓 7 日・下限 3 日）、応答の形は `shared/schemas/harvest.ts`（`HarvestInfoSchema`）。画面は、`frontend/pages/dashboard-page.tsx` の「収穫の情報」の帯（段階 B） |
| 42 | 取り込み失敗・停止の通知の記録の順 | 通知を作ってから、通知済みの失敗の項目を記録する。通知の作成に失敗したら、項目を記録せず、次の実行で、同じ失敗として再試行する。回復した項目（調べた範囲で失敗していない項目）は、記録から消す。取りこぼしより重複を許容する（状態の変化の通知と同じ方針） | [ADR-0019](../adr/0019-notification-rules.md) の D-38 | - | `application/notification/notification-service.ts`（`notifyIngestionFailure`・`clearRecoveredIngestionFailures`） |
| 43 | 最初の評価の状態の変化 | 前回の記録がない最初の評価は、結果が「不明」でも、状態の変化の履歴に追記し、連携キューに積む（「不明」への変化も、連携する） | [ADR-0024](../adr/0024-agri-platform-federation-ngsi-ld.md) | - | `application/evaluation/evaluation-service.ts`（`recordStatusChanges`） |

### 4.2 FormatProfile の確定仕様（ロボット。Q-001 は提供元の定義。環境センサー。Q-004 は機種・取得方式。[ADR-0003](../adr/0003-ingestion-adapter-and-provisional-spec.md)）

仕様は、宣言的な設定ファイル（`src/backend/infrastructure/format-profiles/*.profile.json`）。**ロボット・環境センサーの状態は、ともに「確定」**（`CONFIRMED`。本システムが定める取り込み仕様。[robot-data-definition.md](../data/robot-data-definition.md)・[environment-sensor-data-definition.md](../data/environment-sensor-data-definition.md)）、根拠は設定の `basis` に記載する。取り込んだ観測値には、解釈に使った版（`robot-json@1.0.0(CONFIRMED)`・`environment-sensor-json@1.0.0(CONFIRMED)` の形式）を残す。確定仕様の提供後は、新しい設定を追加し、差分を [data-dictionary.md](../data/data-dictionary.md) 10.2 に記録する（FR-1.11、FR-1.12）。

| プロファイル | 取り込み元 | 形式 | レイアウト | 項目の対応 | 根拠 |
|--------------|------------|------|------------|------------|------|
| `robot-json`（**1.0.0。確定**。0.3.0 は、0.2.0 の「設備の識別子 + 記録の配列」から、スナップショットに変更した仮決め。項目・構造は変えていない） | `robot`（ロボットデータ） | JSON | その時点のスナップショット 1 つ（フラットな JSON。`timestamp`〔ISO 8601〕と項目。設備の識別子・記録の配列は持たない）。収穫数・稼働時間・待機時間・収穫稼働時間・走行停止時間は、累積の値（スナップショット。期間の値は増分の合計）、1 果実あたりの収穫時間は、その時点の値と推察 | `harvestCount`、`harvestSecondsPerFruit`、`operatingHours`、`standbyHours`、`harvestOperatingHours`、`travelStoppedHours`、`statusCode`（キー名は、データ辞書の識別子と同じ） | 確定: 本システムが定める取り込み仕様（項目・構造・累積の値の扱い・ステータスコード・値の範囲・サンプル・確認したい点は、専用文書）。提供元の定義は未入手（Q-001）。構想時の項目から定めた。提供元から別の定義が示されたら、差分を洗い出して、版を上げる |
| `environment-sensor-json`（**1.0.0。確定**。0.1.0 は、CSV〔`environment-sensor-csv@0.1.0`〕から置き換えた仮決め。項目・構造は変えていない） | `environment-sensor` | JSON | その時点のスナップショット 1 つ（フラットな JSON。`timestamp`〔ISO 8601〕と項目。設備の識別子・記録の配列は持たない）。値のない項目は `null`（欠損） | ファイルの項目名 `temperature`・`humidity`・`illuminance`・`co2` → `temperatureCelsius`、`humidityPercent`、`illuminanceLux`、`co2Ppm`（システム内の識別子。単位は ℃・%・lx・ppm） | 確定: 本システムが定める取り込み仕様（項目・構造・値の範囲・運用の仮定・サンプル・確認したい点は、専用文書）。機種・取得方式は未確定（Q-004）。提供元から別の定義が示されたら、差分を洗い出して、版を上げる |

- **ファイルの中に、設備の識別子・記録の配列は持たない**。ファイルがどの設備のものかは、**設備ごとのファイルのパス（`sourceFilePath`。1 設備 = 1 ファイル。ほかの設備と同じパスは登録できない）**で決める。取り込みは、ファイルを取得した設備（そのパスの設備）を、記録の設備とする。計測日時がない・読めないファイルは、読み取れなかった記録として数える。計測日時も項目もない（旧構造を含む）ファイルは、形式違い（`FormatError`）。設備の `externalId` は、取り込みの照合に使わない。削除した設備のファイルは、取得しないため、「削除済みの設備」の集計（`deletedEquipmentCount`）は、行わない（常に 0。過去のログの表示のために、項目と設定 `equipment.deletedExternalIds` は残す）
- ファイルは、**1 つのファイルを随時更新する方式**（更新のたびに全体が書き換わり、中身は最新の値だけ）。取り込みは、変わった観測値だけを保存・連携に積む（No.17。ADR-0016 の D-08）。先頭の BOM（U+FEFF）は、取り除いて読む。CSV は、扱わない（削除した）。実際の形式の提供後に、必要なら、プロファイルを追加・差し替える
- 合成データ（`tests/fixtures/file-server/`）: 正常、一部欠損・不正、計測日時なし、形式違い（壊れた JSON、構造の違う JSON）。いずれも、その時点のスナップショット 1 つ（1 ファイル = 1 設備）。ロボット・環境センサーは、専用文書のサンプル（ロボット: `robot-definition-sample-001.json`・`robot-definition-sample-002-partial.json`。環境センサー: `sensor-definition-sample-001.json`・`sensor-definition-sample-002-partial.json`）も置く（文書と同じ内容であることを、テストで確認する）。実データは使わない

### 4.3 DynamoDB の物理設計（[data-model.md](../data/data-model.md) 2章）との対応

Repository のポートを境界にし、ローカル実装と DynamoDB 実装を差し替える。ドメイン・アプリケーションのコードは変えない。

| テーブル（data-model.md） | Repository | ローカルの保持 | DynamoDB 実装での留意点 |
|---------------------------|------------|----------------|--------------------------|
| Facilities | `EquipmentRepository` | コレクション `equipment` | ハウスと配下を同じパーティションに。一覧は、論理削除を除く |
| Observations（PK `{設備}#{項目}`、SK `{計測日時}#{取得元}`） | `ObservationRepository` | コレクション `observations` + 設備ごとの索引 | `findForEvaluation` は、項目（カタログ）ごとの範囲クエリ。`findLatestBefore` は、累積の項目の、期間の直前の値を、パーティションごとに 1 件読む（新しい順に Limit 3 の Query）。手動入力の一覧は GSI-1。値・カテゴリでの並べ替えは、アプリ側。`saveMany` と連携キューへの追加は、トランザクション書き込み。最終の受信日時は、設備ごとの集計項目などを検討（検証事項: data-model.md 2.4） |
| IngestedFiles | `IngestionRepository` | `ingestedFiles`・`ingestionLogs` | `LOG#{日時}` の TTL。ファイルの記録は、ファイルごとに最新の 1 件 |
| Evaluations | `EvaluationRepository` | `evaluations`（最新。キーは設備・観点・視点・期間）、`lastStatusChanges`・`statusChangeHistory` | ローカルは、視点・期間ごとの最新を上書き。状態変化の履歴は、通知の判定とステータスの推移（FR-6.10）に使う。data-model.md のキー（ハウス・観点・視点、SK＝評価日時）と、設備・期間を含める点が異なるため、実装時にキーを確定する |
| 日ごとの収穫量（Main の新しい種類の項目。段階 A） | `EvaluationRepository` の `saveDailyHarvest`・`getDailyHarvest`・`listDailyHarvest` | `dailyHarvests`（キーは設備 ID） | ロボットごとに 1 件（PK `HARVDAY#{設備ID}`・SK `DAYS`。評価結果の `EVAL#` には足さない）。更新日時が新しいときだけの条件つきの書き込み（同じ日時は上書き）。一覧は `BatchGetItem`（結果整合）。設備の削除（D-28）の `deleteByEquipment` で削除し、デモデータのリセットは、コードの変更なしで消える。テーブル・インデックスの追加、IaC の変更、データの移行は要らない（[ADR-0028](../adr/0028-dashboard-improvement.md)。[data-model.md](../data/data-model.md) 2.2） |
| Notifications（既読は利用者ごと）、GSI-2 | `NotificationRepository` | `notifications`・`notificationReads` | 種別・既読での絞り込みは GSI-2。既読は、利用者ごとの項目。重複抑制の検索（同じキーの最新）の索引が必要 |
| FederationQueue | `FederationRepository` | `federationItems`・`federationLogs` | 状態ごとのパーティション。TTL（送信済み） |
| Config | `CriteriaRepository`、`StatusCodeRepository`、`UserRepository`、`PushSubscriptionRepository`、`SettingsRepository` | `criteria`・`statusCodes`・`users`・`pushSubscriptions`・`settings` | 少量のデータ。ユーザーは、Cognito では、名前・ロール・最終ログインのみ（パスワードのハッシュは持たない。ADR-0008） |
| AuditLog | `AuditLogRepository` | `auditLogs` | 月ごとのパーティション。TTL |

## 5. ユースケースと画面・API・ジョブの対応

画面（SC）・API・ジョブ（JB）は [functional-specification.md](./functional-specification.md)。E2E テストは `tests/e2e/UC-NN-<英語の概略名>.ts`（ユースケースごと）と `tests/e2e/scenario-<英語の概略名>.ts`（複数のユースケース・複数の利用者をまたぐシナリオ。5.2）（6章）。「状態」列は、実装の状態（全ユースケースの画面・API・E2E テストを実装済み）。

| UC | ユースケース | 画面 | API | ジョブ | E2E テスト | 状態 |
|----|--------------|------|-----|--------|-----------|------|
| UC-01 | 観点別の状態をダッシュボードで確認する | SC-02 | `GET /dashboard`、`GET /equipment` | JB-02（事前計算） | `UC-01-view-dashboard.ts` | 実装済み |
| UC-02 | 診断結果と根拠のメトリクスを確認する | SC-03 | `GET /viewpoints/{id}`、`GET /observations` | JB-02 | `UC-02-view-viewpoint-detail.ts` | 実装済み |
| UC-03 | 状態の推移を確認する | SC-03 | `GET /viewpoints/{id}/series` | JB-02 | `UC-03-view-trend.ts` | 実装済み |
| UC-04 | 推奨アクションを確認する | SC-02、SC-03 | `GET /dashboard`、`GET /viewpoints/{id}` | JB-02 | `UC-04-view-recommended-action.ts` | 実装済み |
| UC-05 | 異常の通知を受けて状況を確認する | SC-05、ヘッダー | `GET /notifications`、`/notifications/unread-count`、`POST /notifications/{id}/read` | JB-04 | `UC-05-check-alert.ts` | 実装済み |
| UC-06 | 復旧対応の結果を記録する | SC-06 | `POST /manual-entries` | JB-02 | `UC-06-record-recovery.ts` | 実装済み |
| UC-07 | 取得できないデータを手動で入力・補完する | SC-06 | `POST /manual-entries` | JB-02 | `UC-07-input-missing-data.ts` | 実装済み |
| UC-08 | ロボットデータを自動で取り込む | **UI なし** → SC-11（即時取得）、確認は SC-09・SC-02 | `POST /ingestion/robot/run`、`GET /ingestion/logs`、`GET /observations` | **JB-01** | `UC-08-import-robot-data.ts` | 実装済み |
| UC-09 | 環境センサーデータを自動で取り込む | **UI なし** → SC-11、SC-09、SC-02 | `POST /ingestion/environment-sensor/run` ほか | **JB-01** | `UC-09-import-sensor-data.ts` | 実装済み |
| UC-10 | 異常・注意を検知して通知する | **UI なし** → 手動入力（SC-06）の保存後、SC-05・ヘッダー | `POST /manual-entries`、`GET /notifications` | **JB-02・JB-04** | `UC-10-detect-and-notify.ts` | 実装済み |
| UC-11 | 農業情報基盤へデータを連携する | **UI なし** → 連携の状況（SC-11） | `GET /federation/logs`、開発用 API（モックの停止・再開、ジョブの起動） | **JB-03** | `UC-11-federate-data.ts` | 実装済み |
| UC-12 | 構成を管理する | SC-10 | `/equipment` 一式、`/ingestion/equipment/{equipmentId}/…`（設備ごとの接続） | - | `UC-12-manage-equipment.ts` | 実装済み |
| UC-13 | ログイン・ログアウトする | SC-01 | `/auth/*` | - | `UC-13-login-logout.ts` | 実装済み |
| UC-14 | ユーザーを管理する | SC-14 | `/users` 一式 | - | `UC-14-manage-users.ts` | 実装済み |
| UC-15 | 取り込みを設定し、接続テスト・即時取得を行う | SC-11（設備ごとの接続の設定は SC-10） | `/ingestion/settings`、`/ingestion/{id}/run`、`/ingestion/equipment/{equipmentId}/connection`・`credentials`・`test` | JB-01 | `UC-15-configure-ingestion.ts`、`UC-15-configure-file-server-connection.ts` | 実装済み |
| UC-16 | 取り込み・連携の状況を確認する | SC-11 | `GET /ingestion/logs`、`GET /federation/logs`、`GET /ingestion/facility-logs`、`GET /federation/facility-logs` | JB-01・JB-03 | `UC-16-check-ingestion-status.ts` | 実装済み |
| UC-17 | ステータスコードを管理する | SC-12 | `/status-codes` 一式 | - | `UC-17-manage-status-codes.ts` | 実装済み |
| UC-18 | 入力済みデータを管理する | SC-07、SC-08 | `/manual-entries`、`GET /audit-logs` | JB-02 | `UC-18-manage-entries.ts` | 実装済み |
| UC-19 | 判断基準を編集する | SC-13（SC-03 から） | `/viewpoints/{id}/criteria` 一式 | JB-02 | `UC-19-edit-criteria.ts` | 実装済み |
| UC-20 | 取り込み済みデータを一覧で確認する | SC-09 | `GET /observations` | - | `UC-20-view-observations.ts` | 実装済み |
| UC-21 | 満足度をレーダーチャートで確認する | SC-04 | `GET /viewpoints/satisfaction` | JB-02 | `UC-21-view-satisfaction.ts` | 実装済み |
| UC-22 | 通知を一覧で確認し、既読にする | SC-05 | `/notifications` 一式 | - | `UC-22-manage-notifications.ts` | 実装済み |
| UC-23 | Web Push 通知を設定する | SC-15 | `/push-subscription` | JB-04 | `UC-23-configure-web-push.ts` | 実装済み |
| UC-24 | データ取り込みの失敗を通知する | **UI なし** → SC-05（通知）・SC-11（ログ） | `GET /notifications`、`GET /ingestion/logs`、開発用 API | **JB-01 → JB-04** | `UC-24-notify-ingestion-failure.ts` | 実装済み |

### 5.1 UI のないユースケース（UC-08〜UC-11、UC-24）の E2E の方針

利用者の画面操作がないユースケースは、**画面・API・ジョブのどこで検証するかを、次のとおり決める**。いずれも、AWS なしのローカル構成（3章）で、ブラウザ（Playwright）から実行できる。

| UC | 入口（トリガー） | 結果の確認（画面） | 補助（開発用 API・テストコード） |
|----|------------------|--------------------|----------------------------------|
| UC-08 | テストコードが、HTTP のテスト用ファイルサーバー（`tests/e2e/support/http-files.ts` の `placeFile`・`placeFixture`）に、合成データのファイルを置く（設備の `sourceFilePath` も設定する）。**SC-11 の「即時取得」ボタン**（`POST /ingestion/robot/run`）で取り込む | SC-09（取り込み済みデータの一覧）、SC-02（評価の更新）、SC-11（取り込みログ） | スケジューラの経路は、`POST /dev/jobs/JB-01/run`、または時計を進めて `POST /dev/scheduler/tick`（結合テストでも検証） |
| UC-09 | 同上（`environment-sensor/` に JSON） | 同上（環境適応性） | 同上 |
| UC-10 | **手動入力（SC-06）で、注意・異常になる値を保存**する（保存後に評価を更新）。取り込み（UC-08・UC-09）したデータの判定も、ファイルを置いて即時取得で起こす。定期の経路は、評価の取りこぼし・データ途絶: 時計を進めて `POST /dev/jobs/JB-02/run`、`POST /dev/scheduler/tick` | SC-05（通知の一覧）、ヘッダーの未読の件数、SC-02 | 配信は `POST /dev/jobs/JB-04/run`。Web Push は、ダミーの記録（`GET /dev/mocks/web-push/delivered`） |
| UC-11 | 評価・取り込みの結果が連携キューに積まれる。`POST /dev/jobs/JB-03/run` で送信 | SC-11 の連携の状況（送信済み・失敗・保留） | `PUT /dev/mocks/federation`（`DOWN`／`UP`）で停止・復旧を再現。`GET /dev/mocks/federation/received` で、受け取りを確認。停止中も、ダッシュボード・取り込み・通知が動くことを同じシナリオで確認 |
| UC-24 | HTTP のテスト用ファイルサーバーを停止（`setFileServerMode`。`DOWN`＝接続を切る）にして、SC-11 の「即時取得」を実行（再試行の待ち時間は、固定した時計で即座に進める） | SC-05（取り込み失敗の通知）、SC-11（失敗のログ） | 同じ失敗を繰り返しても、抑制の期間内は通知が増えないこと、時計を進めると通知されることを確認。通知の Web Push の配信の失敗・再送（`PUT /dev/mocks/web-push`、`POST /dev/jobs/JB-04/run`）、画面の幅（1280px・768px・375px）での SC-05・SC-11 の表示も確認 |

- **複数ユーザー**のシナリオ（例: 利用者Aが入力 → 利用者Bが通知を確認）は、ログインのユーザーを切り替える（ブラウザのコンテキストを分ける）。ユーザーの追加は、ユーザー管理（SC-14）、または、ロール設定を変えた別のサーバー起動で行う
- E2E の前提のデータは、`POST /dev/reset`（`DEMO` または `NONE`）で用意する

### 5.2 シナリオテスト（複数のユースケース・複数の利用者をまたぐ E2E）

UC 単位の E2E（`UC-NN-*.ts`）とは別に、**複数の利用者が関わる流れ**と**関連するユースケースの連なり**を、1つのテストで通しで確かめる。利用者A（初期ユーザー）と利用者B（別のブラウザのコンテキスト。動画はコンテキストごとに記録）を切り替え、ユースケースシナリオ（use-cases.md）の基本フロー・代替フローを順に通る。各ユースケースの値の同値分割は `UC-NN-*.ts` が担い、シナリオテストは重複を避けて、ユースケースの連なりと、利用者をまたぐ影響（Aの操作が、Bの画面・通知・評価に反映される）に絞る。画面の要所では、スクリーンショットの撮影とレイアウトの機械的な検査（`shot()`）を行う。

| 配置 | 通るユースケース | 内容 |
|------|------------------|------|
| `UC-05-check-alert.ts`（末尾） | UC-07 → UC-10 → UC-05 → UC-02・04 → UC-06 → UC-01 → UC-22 | Aの入力で異常になり、Bが通知・根拠・推奨アクションを確認し、復旧の結果を記録する。既読は利用者ごと |
| `UC-11-federate-data.ts`（末尾） | UC-09 → UC-10 → UC-11 → UC-16 | 取り込み → 評価・通知 → 農業情報基盤の停止（保留）→ 復旧後の送信 → 連携の結果の確認 |
| `UC-12-manage-equipment.ts`（末尾） | UC-13 → UC-14 → UC-12 → UC-15 → UC-08・09 → UC-01 → UC-10 → UC-05 → UC-02・04 → UC-06 → UC-18 → UC-11・16 → UC-22 → UC-13 | 運用の一連（ログインから、構成・取り込み・異常の確認・復旧の記録・連携・別の利用者の既読・ログアウトまで） |
| `UC-18-manage-entries.ts`（末尾） | UC-06 → UC-18 | Aが入力し、Bが修正し、履歴で確認する |
| `UC-19-edit-criteria.ts`、`UC-21-view-satisfaction.ts`、`UC-22-manage-notifications.ts`、`UC-24-notify-ingestion-failure.ts`（各シナリオ） | UC-19 → UC-02、UC-07 → UC-21 → UC-19、UC-22（既読は利用者ごと）、UC-08 → UC-24 → UC-22 → UC-16 → UC-15 | 各ユースケースに近い、利用者A・Bのシナリオ |
| `scenario-user-onboarding.ts` | UC-13 → UC-14 → UC-13 → UC-12 → UC-01 → UC-14 → UC-13 → UC-12 → UC-14 → UC-13 | Aが利用者Bを登録し、Bがログインして構成を登録し、Aが確認する。Bのロールを閲覧者へ変更すると、Bは参照のみになり、Bを削除すると、Bの画面はログイン画面へ戻り、再ログインできない |
| `scenario-manual-entry-sharing.ts` | UC-07 → UC-10 → UC-22 → UC-20 → UC-02・04 → UC-18 → UC-01 → UC-20 → UC-18 | Aが入力した異常な値を、Bが通知・一覧・診断で確認して修正し、Aが改善と履歴を確認する。Aが削除すると、Bの画面からも消え、観点は不明になる |
| `scenario-criteria-change.ts` | UC-01・04 → UC-19 → UC-01・04・02 → UC-21 → UC-03 → UC-19 → UC-10・22・05 → UC-19 → UC-18 | Aが判断基準を緩める・厳しくする・既定値へ戻すと、Bのダッシュボード・詳細・満足度・推移・通知が、そのたびに変わる。変更は履歴に残る |
| `scenario-outage-recovery.ts` | UC-23 → UC-09・10 → UC-11 → UC-24 → UC-22・05 → UC-16 → UC-01 → UC-15・08 → UC-11・16 → UC-22 | ファイルサーバーと農業情報基盤が同時に止まる。Aだけが有効にした Web Push は、Aの端末にだけ配信される。Bが状況を確認して復旧させ、連携の保留がすべて送られる |
| `scenario-configuration-changes.ts` | UC-17 → UC-15・08 → UC-01・04 → UC-20 → UC-17 → UC-10・22 → UC-12 → UC-20 → UC-12 → UC-18 | Aがステータスコードを登録して取り込み、Bが評価・一覧で確認する。Aがカテゴリ・ロボットの名称・削除を変更すると、Bの評価・通知・一覧・設備の選択に反映される |
| `scenario-scheduled-ingestion.ts` | UC-12 → UC-08・09 → UC-01 → UC-09・10 → UC-01・22 → UC-15 → UC-16 → UC-11 | Aが設備ごとの取得間隔・取り込み元の有効／無効を設定し、定期の取り込み（JB-01）がその設定どおりに動く。Bは、データが古くなった旨と、新しいデータによる異常の通知を、画面で確認する |

## 6. テスト構成

方針は [test-policy.md](../../30_quality/test-policy.md)。ここでは、構成と、本プロジェクトで追加した決めを示す。

### 6.1 種類と配置

| 種類 | 配置 | 実行 | 外部依存 |
|------|------|------|----------|
| 単体テスト | `tests/unit/{shared,backend,frontend}/`（`src/` と同じ階層構成）。名前は対象のファイル名に合わせる（`*.test.ts`・`*.test.tsx`） | Vitest（`node` と `frontend`（jsdom）のプロジェクト） | すべて、スタブ・メモリ・一時ディレクトリ |
| 結合テスト | `tests/integration/`: Hono アプリ（`app.request`）、サービス + ローカルのアダプタ（メモリ上のデータ、モックの外部サービス、HTTP のテスト用ファイルサーバー、固定した時計）、Repository の契約テスト | Vitest | 外部サービスはモック |
| E2E テスト | `tests/e2e/UC-NN-<ユースケース名の英語の概略名>.ts`（例: `UC-01-view-dashboard.ts`）、`tests/e2e/scenario-<シナリオの英語の概略名>.ts`（例: `scenario-user-onboarding.ts`）。補助は `tests/e2e/support/` | Playwright（chromium）。バックエンド（`APP_MODE=test`、メモリ上のデータ、固定のダミーの初期ユーザー）と Vite を起動 | テスト環境一式（ローカル構成） |
| 負荷テスト | `tests/stress/stress-NN-<英語の概略名>.ts`（補助は `tests/stress/support/`）。`pnpm test:stress` で実行（`pnpm test` には含めない。6.5） | Playwright（chromium）。`playwright.stress.config.ts` | 同じローカル構成。大量の合成データを、起動時に投入 |
| 画面の CSP の確認 | `tests/csp/csp-NN-<英語の概略名>.ts`。`pnpm test:csp` で実行（`pnpm test` には含めない。6.7） | Playwright（chromium）。`playwright.csp.config.ts` | 本番ビルドの画面（`vite preview`）と、E2E と同じローカルのバックエンド |
| スモークテスト・性能の実測（サーバーレス環境） | `tests/smoke/smoke-NN-<英語の概略名>.ts`（補助は `tests/smoke/support/`）。`pnpm test:smoke` で実行（`pnpm test` には含めない。手動実行。6.6） | Playwright（chromium）。`playwright.smoke.config.ts` | AWS 上の評価環境（環境変数で接続先・ユーザーを渡す） |
| 画面の単体テストの補助 | `tests/support/management-frontend.ts`（API のスタブ（`METHOD /path` → 応答）での、アプリ全体の描画。全権限・権限なしのログイン）。Node の実験的な `localStorage` が jsdom を隠すため、`tests/unit/frontend/setup.ts` でテストごとにメモリ上の実装へ差し替える | - | - |
| 合成データ | `tests/fixtures/`（匿名化・合成データのみ。意図的に不正な形式のファイルを含む） | - | - |
| テストの補助 | `tests/support/`（組み立て `test-context.ts`、データ生成 `builders.ts`、API のスタブ `frontend.ts`） | - | - |

- E2E は、ユースケースのシナリオ（`UC-NN`）ごとに、画面で操作できる値を**同値分割**（有効・無効・境界）して網羅する。複数の利用者が関わるユースケースは、ブラウザのコンテキストを分けて、**利用者を切り替えるシナリオ**（動画は、コンテキストごとに記録）を持つ。関連するユースケースを続けて行う**統合シナリオ**は、該当する UC のファイルに持つもの（例: UC-12 の運用の一連）と、独立した `scenario-*.ts`（5.2）に持つものがある。サーバーの時計を固定し、ブラウザの時計も `page.clock.setFixedTime` で合わせる
- E2E のファイル名は、test-policy.md（接尾辞 `.test.ts`）と異なる。ユースケースの番号と概略名を、ファイル名で示すため。Playwright の `testMatch` で、`UC-NN-*.ts` と `scenario-*.ts` のみを対象にする（`support/` の補助は、テストとして実行しない）
- テストケース名は、「条件と期待結果」がわかる日本語。Arrange / Act / Assert に分け、1テストで1つの振る舞いを検証する
- テストは互いに独立（テストごとに、組み立て・一時ディレクトリ・時計を作る）。現在時刻・外部通信・乱数は、固定・差し替える

### 6.2 カバレッジ（本体コード全体で 95% 以上）

- **行・分岐・関数・文のすべてで 95% 以上**を、本体コード（`src/` 全体）に課す（Vitest の `coverage.thresholds`。下回ると `pnpm test` が失敗する）。test-policy.md の目標（90%）より厳しい値を採用する（ユーザーの指示。prompt-apps.md）
- 計測: Vitest の v8。レポートは `./test-result/coverage`（`text-summary`・`html`・`lcov`・`json-summary`）
- 計測の対象外（`vitest.config.ts` に理由を明記）: 型定義（`*.d.ts`）、起動のみでロジックを持たないエントリ（`src/frontend/main.tsx`、`src/backend/runtime/main.ts`・`data-backup-main.ts`。結線は `app.tsx`・`node-server.ts`・`shutdown.ts`・`data-backup.ts` のテストで検証）、ビルド設定（`vite.config.ts`）。型だけのファイル（ポート、依存の型）は、実行できる文がなく、合計に影響しない
- E2E のカバレッジ: 現時点は、Vitest（単体・結合）の計測で、基準を満たしている。E2E（ブラウザ・別プロセスのサーバー）の計測の統合（フロントエンドは Playwright の v8 カバレッジ、バックエンドは `NODE_V8_COVERAGE`）は、E2E でしか通らないコードが増え、必要になった時点で検討する
- 重点（分岐をすべて網羅）: アラート・異常検知の判定（閾値の境界値）、欠損・異常値・遅延の扱い、認可（全ルートの認証・権限の表）、取り込みの失敗・再試行、通知の重複抑制

### 6.3 E2E の設定（Playwright）

- **video は、既定では撮らない**（`use.video: 'off'`。撮影のために、全体の所要時間が約 2 割延びる）。環境変数 `E2E_VIDEO=1` のときだけ撮る（`use.video: { mode: 'on' }`。`newUserSession` のコンテキストも同じ）。出力は `./test-result/` 配下: 動画（`E2E_VIDEO=1` のとき）・スクリーンショット・トレースは `./test-result/e2e/`、HTML レポートは `./test-result/playwright-report/`
- バックエンド: `node --disable-warning=ExperimentalWarning src/backend/runtime/main.ts`（`APP_MODE=test`、`PERSISTENCE=memory`、`LOG_LEVEL=warn`、再試行の待ち時間 10 ms）。フロントエンド: 本番ビルド（`vite build` の成果物 `./test-result/e2e-dist`）を `vite preview`（`127.0.0.1:5173`。`/api/v1` をバックエンド `127.0.0.1:8787` へ中継）で配信する（Vite の開発サーバーは、モジュールを 1 つずつ配信するため、初期表示が遅く、全体で約 2 割長い。開発サーバーを使うときは、環境変数 `E2E_DEV_SERVER=1`）。1 つのインスタンスの中では、テストは1ワーカーで、順次実行する（バックエンドのデータを共有するため。各テストの前に `POST /dev/reset`）
- テスト用の初期ユーザー（`tests/e2e/support/e2e-user.ts`）は、明らかにダミーとわかる値。実際の認証情報ではない
- 画面の確認（余計な隙間・要素の重なり・偏りがないこと）は、スクリーンショット（`screenshot: 'on'` と、シナリオごとの名前つきの撮影）を目視して行う。`shot()` と `expectCleanLayout`（`tests/e2e/support/viewpoint-scenarios.ts`）が、撮影のたびに、横スクロール・要素の重なり・表示領域からのはみ出し・文字のあふれ・同じ行のカードの高さの不揃い・表の列の潰れ（文字が1字ずつ縦に折り返される）・ページの下の余計な空白（見えない要素が文書の高さを伸ばす）を機械的に確認する
- ロール: E2E のサーバーは、管理者（`admin`。全権限）・一般（`general`。手動入力のみ）の既定の 2 ロールに、参照のみの確認用の閲覧者（`viewer`。`ingestion:read` のみ）を加えて起動する（`ROLE_DEFINITIONS_JSON`。`tests/e2e/support/e2e-user.ts`）。権限による表示・操作の制限と、サーバー側の拒否を確かめる
- Web Push の公開鍵は、ダミー値の `WEB_PUSH_PUBLIC_KEY` を渡す。ブラウザの Push API・通知の許可は、`addInitScript` で差し替える（3.5）
- バックエンドには、`DEV_API_ENABLED=true`（開発用 API）と `TRUSTED_PROXY_HOPS=1`（接続元を、`X-Forwarded-For` で、テストごとに分ける）を渡す
- 前提: ポート 5173（Vite）・8787（バックエンド）が空いていること（`reuseExistingServer: false`）。全 E2E を 1 つのランナーで実行すると、約 20 分（CI の実測。17〜21 分）。CI では、4 つのシャード（`--shard=N/4`）に分けて、別のランナーで並行して実行する。**手元では、`pnpm test:e2e:parallel [--shards N]`（`scripts/e2e-parallel.ts`。既定 4）で、同じように分けて、並列に実行する**: フロントエンドを 1 回ビルドし、インスタンスごとに、バックエンド・`vite preview` を、環境変数 `E2E_PORT_OFFSET`（100 × 番号）でずらしたポート（既定の 5173・8787 と重ならない。ユーザーの開発サーバーと同時に動く）で起動する。出力先は `./test-result/e2e-<ずらした値>/`・`./test-result/playwright-report-<ずらした値>/`。インスタンス同士は、状態を共有しない（バックエンドは、インスタンスごと。HTTP のテスト用ファイルサーバーは、空きポート）
- 同じ時刻（固定した時計の同一の瞬間）に作った、ステータスの履歴・変更履歴は、同じキーに上書き・順序が不定になるため、E2E は、時計を進めてから次の操作を行う（既知の制約）

### 6.4 `pnpm` のスクリプト

| スクリプト | 内容 |
|------------|------|
| `pnpm test` | `vitest run --coverage && playwright test`。単体・結合・E2E を実行し、カバレッジのレポートを `./test-result/` に出力 |
| `pnpm data:backup` | データファイル（`PERSISTENCE=file`）のバックアップ・一覧・復元（`backup`・`list`・`restore`。手順は [backup-restore.md](../../40_operations/backup-restore.md)） |
| `pnpm test:stress` | 負荷テスト（6.5）。結果は `./test-result/stresstest.result.log`（Git 管理外）、仕様は [stress.md](../../30_quality/test-spec/stress.md)。`pnpm test` には含めない（約2〜3分。ポートが E2E と同じため、同時に実行しない） |
| `pnpm test:smoke` | サーバーレス環境のスモークテスト・性能の実測（6.6）。結果は `./test-result/smoketest.result.log`。`pnpm test` には含めない（手動実行。接続先・ユーザーは環境変数） |
| `pnpm lint` | ESLint（依存の向きの強制を含む） |
| `pnpm typecheck` | 共通・backend・frontend・tests の型検査 |
| `pnpm format` | Prettier で整形（確認のみは `pnpm format:check`） |

### 6.5 負荷テスト（`pnpm test:stress`）

大量のデータの状態で、ユースケース（UC-01〜UC-24）の**すべての利用者の操作**を、ブラウザ（Playwright）で行い、各操作の**応答時間**（操作から、結果・次の画面の主要な内容が描画されるまで）と**次の操作が可能になるまでの時間**（読み込み中・保存中の表示が消え、通信がすべて終わり、1回描画されるまで）を計測して、`./test-result/stresstest.result.log` に1行ずつ記録する。許容時間は、`tests/stress/support/limits.ts` の1か所で管理し（NFR-3.3・3.4・3.5。NFR に明示のない操作は、最も近い基準に合わせる。採用した値と根拠は [stress.md](../../30_quality/test-spec/stress.md)）、超えたら、テストは失敗する（記録は、失敗しても出力する）。

| 項目 | 内容 |
|------|------|
| 設定・実行 | `playwright.stress.config.ts`（`testDir: tests/stress`、`testMatch: stress-NN-*.ts`、動画・トレースなし）。`pnpm test:stress` は `playwright test -c playwright.stress.config.ts`。フロントエンドは、`vite build`（本番と同じ最適化）の成果物を `vite preview` で配信する。ポートは `dev-ports.ts`（E2E と同じ） |
| バックエンド | `tests/stress/support/stress-server.ts`。通常の起動（`startNodeServer`）の直後に、合成データを Repository へ直接投入し（`seed-data.ts`）、評価し、標準出力に `STRESS_SEED_DONE` を出す（Playwright の `webServer.wait` が待つ）。`DEV_API_ENABLED=true`（UI のない UC のジョブの起動・モックの操作のため） |
| データ規模 | `tests/stress/support/scale.ts` の定数（調整できる）。ハウス3（ロボット4・センサー4。15分・60分間隔）、観測値 約63万件（1年分。最初のハウスは、1:1:1・15分間隔で約35万件）、手動入力 5,000、通知 5,000（未読 約3,500）、変更履歴 5,000、ステータスコード 308、取り込みログ 5,000、取り込み済みファイルの記録 35,000、連携キュー 10,000、利用者 11。実際の件数は、結果ログの先頭に記録 |
| 計測のしくみ | `tests/stress/support/recorder.ts`（`measure`・`measureRefresh`）。結果ログの組み立ては `report-log.ts`、開始・終了の処理は `global-setup.ts`・`global-teardown.ts` |
| シナリオ | `stress-01-single-user.ts`（単独利用。全 UC の約150操作。UC-08〜UC-11・UC-24 は、即時取得・開発用 API のジョブ（JB-01〜JB-04）・HTTP のテスト用ファイルサーバー（`support/http-files.ts`。設備ごとに 1 ファイル。停止は接続を切る）・モック（農業情報基盤）の停止・復旧で起こし、結果が画面に表れるまでを測る）、`stress-02-concurrent-users.ts`（同時接続。NFR-3.1 の10名が、別のセッションで、全員がそろってから、いっせいに、表示・推移・一覧・入力の保存・通知の既読を操作。2巡。手動入力の計測日時は、利用者ごとに基準の時刻を固定して遡る（`support/observed-at.ts`。呼ぶたびに現在の時刻を読むと、2巡の間隔が約1分のとき、同じ設備・項目・日時になり、409 で不安定になる）。HTTP のエラー（400 以上）の応答は、結果ログの備考に残す）、`stress-03-bulk-ingestion.ts`（取り込みの大量実行。専用のハウスに追加した、ロボット 20 台・センサー 10 台（設備ごとに 1 ファイル。ロボットは各 1080 記録、センサーは各 2160 記録。形式違いを含む。`support/scale.ts` の `BULK_INGESTION`）の即時取得、取り込み済みの判定のみの再実行、同じパスの新しい内容の定期取り込み（JB-01）、連携・評価のジョブ、その後の画面の表示・保存。追加した設備は、テストの終わりに、ハウスごと削除する）、`stress-04-mobile-layout.ts`（モバイル・タブレット幅。375px・768px で、主要な9画面を大量データの状態で開き、ページの横スクロールがないことを確認し、スクリーンショットを保存する。応答時間は計測しない） |
| 画面の確認 | 大量データ表示時の主要な画面のスクリーンショット（1280px 幅は stress-01〜03、375px・768px 幅は stress-04）を、`test-result/stress/screenshots/` に保存する（目視で、レイアウト（隙間・被り・偏り・はみ出し）を確認する） |
| 制約 | メモリ実装の1プロセス・1台での計測（DynamoDB・Lambda・ネットワークの遅延を含まない）。ブラウザは、同じ PC の Chromium（ヘッドレス）。計測は、Playwright の操作と描画の確認を含み、数ミリ秒の誤差がある |

### 6.6 サーバーレス環境のスモークテスト・性能の実測（`pnpm test:smoke`）

評価環境（AWS。CloudFront → API の Lambda → Cognito・DynamoDB）に対して、主要な経路が動くことと、性能（ADR-0002 の「実測で確認する」）を、確かめる。

| 項目 | 内容 |
|------|------|
| 設定・実行 | `playwright.smoke.config.ts`（`testDir: tests/smoke`、`testMatch: smoke-NN-*.ts`、サーバーは起動しない、動画・トレースなし）。**手動で実行する**（CI に載せない）。接続先・ユーザーは、環境変数 `SMOKE_BASE_URL`・`SMOKE_USER_ID`・`SMOKE_PASSWORD`（`tests/smoke/support/smoke-env.ts`。`https://` のみ（ローカルの確認は http の localhost も可）。値は、記録に残さない） |
| `smoke-01-flow.ts` | ログイン → ダッシュボード → 手動入力（`SENSOR-01` に、正常の値を 1 件保存）→ 通知の一覧 → 入力の削除 → ログアウト。各操作の時間も記録する |
| `smoke-02-performance.ts` | NFR-3.4 初期表示（新しいブラウザの状態から、ログイン → ダッシュボード。5 回）／NFR-3.3 自動更新（3 回）／NFR-3.5 推移（観点の詳細で、直近 30 日。3 回。**1 か月分のデータが前提**。`pnpm demo-data seed --days 30`）／定期の取り込み（JB-01）の実行時間（取り込みログ API の開始〜終了。Lambda のタイムアウトに対する余裕） |
| `smoke-03-cold-start.ts` | `SMOKE_COLD_START=1` のときだけ動く。60 分以上アクセスがない状態で、ログイン → ダッシュボードの時間（1 回目＝コールドスタートの可能性、2 回目＝ウォーム）を、NFR-3.4（1 回目は 6 秒、2 回目は 3 秒）と比べる |
| 計測・判定 | 負荷テストと同じ部品（`tests/stress/support/recorder.ts` の `measure`・`measureRefresh`）と許容時間（`limits.ts`）を使う。記録の出力先だけ、環境変数 `MEASURE_OUTPUT_DIR`（`playwright.smoke.config.ts` が設定）で `test-result/smoke/` に分ける。時間は、端末のブラウザから見た時間（通信を含む） |
| 結果 | `test-result/smoketest.result.log`（`tests/smoke/support/smoke-report.ts`。実行日時・端末の環境・許容時間・操作ごとの結果・集計・取り込みの実行時間・判定。環境の URL・ユーザーは載せない） |
| ほかのジョブ・Lambda の起動 | JB-02〜04 の実行時間と、Lambda の起動の時間（Init Duration）は、CloudWatch Logs で見る（operations.md 7.7） |

### 6.7 画面の CSP の確認（`pnpm test:csp`）

- 目的: 画面（静的ファイル）の配信に付ける CSP（`infra/lib/content-security-policy.ts`。CloudFront の応答ヘッダーポリシーと同じ定数）のもとで、画面が動き、CSP の違反が出ないことを、AWS に適用する前に確かめる
- 構成: 本番と同じ成果物（`vite build`）を `vite preview` で配信し（開発サーバーは、インラインのスクリプトを注入するため、使えない）、画面（HTML）の応答に CSP を付けて、ローカルのバックエンドと動かす。バックエンド・ブラウザ・ロケールは、E2E と同じ（`playwright.csp.config.ts`）。ポートも同じため、`pnpm test:e2e` と同時に実行しない
- 内容（`tests/csp/csp-01-no-violations.ts`）: 主な画面（14 画面）を一巡して違反が出ない・メニューの移動と手動入力の保存（API の呼び出し）で違反が出ない・CSP が効いている（インラインのスクリプトは、実行されず、違反として検出される）。違反は、`securitypolicyviolation` イベントとコンソールで検出する（発生元のファイル・行を記録する）
- 画面の Zod は、`jitless`（`src/frontend/lib/zod-config.ts`）。Zod が eval を試すと、CSP の違反として報告されるため。Zod と設定は、専用のチャンクにまとめて、共有スキーマより先に、設定が実行されるようにしている（`src/frontend/vite.config.ts`）
- AWS 上の応答ヘッダー・Cache-Control・実際の画面の違反なしは、`pnpm test:smoke`（`tests/smoke/smoke-04-delivery-headers.ts`）で確認する（手動実行）

## 7. API の補足（入出力の詳細）

[functional-specification.md](./functional-specification.md) 4章が「実装時に補う」とした、API の入出力の詳細を示す（全ルートを実装済み）。型は `src/shared/schemas/` の Zod スキーマが正（画面と API で共有）。

| API | 補足 |
|-----|------|
| 共通 | 本文は JSON（UTF-8）、上限 1 MiB（超えると 413）。応答に、`X-Request-Id`（なければ生成）、`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`。エラーは `{ "error": { "code", "message", "fields?" } }`（`code`: `VALIDATION_ERROR` 400、`UNAUTHENTICATED` 401、`FORBIDDEN` 403、`NOT_FOUND` 404、`CONFLICT` 409、`PRECONDITION_REQUIRED` 428（版の確認が必要な更新に `If-Match` がない）、`RATE_LIMITED` 429、`INTERNAL_ERROR` 500、`NOT_IMPLEMENTED` 501、`SERVICE_UNAVAILABLE` 503）。全ルートにハンドラがある（ハンドラのないルートがあると、アプリの組み立てが失敗する）。`NOT_IMPLEMENTED`（501）は、将来のルート追加の途中用に残す |
| `GET /health`（`/api/v1` の外） | 認証不要。`{ status, time }`。外部（農業情報基盤・ファイルサーバー）の状態に依存しない |
| `POST /auth/login` | 入力 `{ userId, password }`。応答 `{ accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt, user: { userId, userName, role, permissions[], mustChangePassword } }`（`mustChangePassword`: 管理者が決めたパスワードを、本人がまだ変更していない。`true` の間は、パスワードの変更とログアウト以外の API は、403 `PASSWORD_CHANGE_REQUIRED`。D-45）。失敗は 401（原因を特定できないメッセージ）、制限超過は 429 |
| `POST /auth/refresh` | 入力 `{ refreshToken }`。応答はログインと同じ（ローカルの認証は、リフレッシュで古いトークンを使えなくする。AWS の Cognito は、リフレッシュトークンを回転しない。[ADR-0008](../adr/0008-cognito-authentication.md)） |
| `POST /auth/logout` | 204 |
| `PUT /auth/profile` | 入力 `{ userName }`（本人。権限は不要。ロール・ユーザーID・パスワードは、送られても読み捨てる）。応答は、変更後のユーザー情報（`userId`・`userName`・`role`・`lastLoginAt?`）。ユーザー名は、前後の空白を取り除き、空・200 文字超は 400（`fields`: `userName`）。管理者が決めたパスワードの変更が済むまでは、403（`PASSWORD_CHANGE_REQUIRED`）。操作履歴に、本人を操作者として、変更前後を残す |
| `POST /auth/password` | 入力 `{ currentPassword, newPassword }`（本人。権限は不要）。応答はログインと同じ（新しいセッション。`user.mustChangePassword` は `false`）。現在のパスワードの誤りは 400（`fields`: `currentPassword`。ログインの失敗と同じく、接続元ごとの制限に数える。上限は 429）、新しいパスワードが条件を満たさない・現在と同じなら 400（`newPassword`）。成功すると、ユーザーの記録の「変更が必要」の印を外し、すべてのセッションを失効して、新しいセッションを作る（ローカル・Cognito で同じ動き）。**Cognito は、全セッションの失効と同じ秒に発行したトークンも、失効として扱うことがある**（評価環境で確認）ため、新しいセッションが有効（アクセストークンを検証できる）になるまで、700 ms の間隔で、最大 3 回、ログインし直す。有効にならなければ、パスワードは変更済みのまま、401（「パスワードを変更しました。新しいパスワードで、ログインし直してください」）。変更の履歴（`UPDATE`・`user`）に、`passwordChanged: true` を残す（パスワード・ハッシュは、残さない）。 |
| `GET /equipment` | `{ facilities: [{ facility, children[] }] }`（論理削除を除く） |
| `GET /status-codes` | `{ items[] }`（コード値順。論理削除を除く） |
| `GET /status-codes/unregistered` | 管理者のみ（`status-code:manage`）。`{ items[] }`（SC-12-5）。1 件は `{ code, count, lastSeenAt, isRegistrable, suggestedCode? }`（取り込みで、定義にないコード値として記録した値。`code` は 100 文字で切った値。`isRegistrable` は、登録できる形式〔`^[A-Z][A-Z0-9_]*$`・100 文字以内〕か。`suggestedCode` は、登録の初期値の案〔大文字化・空白と区切りの置き換え。変換できなければ、項目なし〕）。登録済み（論理削除でない）のコード値は、読むときに除く（記録は消さない）。件数の多い順（同じなら、最終の日時の新しい順、コード値の順）。応答は、共有のスキーマ `UnregisteredStatusCodeListResponseSchema` で検証する |
| `GET /dashboard`（応答の観点のカードに、「現在」＝短期の評価の `current`、「期間」の評価の日時 `evaluatedAt` を持つ。件数は `summary`〔悪い方。通知・連携の基準〕・`currentSummary`・`periodSummary`。画面の状態ごとの観点の数〔内訳〕は、`periodSummary` だけを使う〔`summary`・`currentSummary` は、応答に残すが、画面は使わない〕） | クエリ `equipmentId`（省略時は最初のハウス。設備がなければ 404）、`horizon`（`SHORT`／`LONG`、既定 `LONG`）、`periodDays`（1・7・30・60・90。省略時は、観点ごとの既定の期間: 満足度 30、ほかは 7。選べば、すべての観点を、選んだ期間で評価する。`defaultPeriodDays`）。応答は functional-specification.md 4.2 に加えて、`dataFreshness`（`FRESH`／`STALE`／`NONE`／`MANUAL`〔手動のみの運用〕）、`lastManualInputAt`（`MANUAL` のときだけ。最終の手動入力の日時。なければ null）、`staleEquipment`（古い設備の `{ equipmentId, name, lastReceivedAt, thresholdMinutes }`。設備ごとの基準）、`evaluatedAt`、観点ごとの `statuses`（短期・長期）・`statusDetail`（ステータスコードの名称）・`horizonUsed`（「現在」を持たない観点で `SHORT` を指定した場合は `LONG`）。設備の種別ごとに、観点を絞る（ハウス10、ロボット7、センサー1）。評価はこの呼び出しでは行わない（事前計算）。応答に、内容のハッシュの `ETag` を付け、`If-None-Match` が一致すれば、本文のない 304 を返す（約10秒間隔の読み直しを、変化がなければ小さな応答にする。functional-specification.md 3.1。認証・認可の後に判定するため、304 で認証は回避できない）。画面の API クライアントは、ETag のある GET に自動で `If-None-Match` を付け、304 なら前回の本文を使う（`frontend/api/client.ts`）。応答の `harvest`（`HarvestInfo`。選んだハウス〔ロボットを選んだときは、そのロボット〕の、配下のロボットの合計。センサー・ロボットのいないハウスは null で、画面は帯を出さない。以前の応答〔持たない〕も、null として読む）: `date`（今日。JST の暦日）・`todayCount`（今日の記録があるロボットの合計。1 台もなければ null）・`todayIsManual`・`monthCount`（今月の記録がある日の合計。1 日もなければ null）・`manualDates`（今月の、手動を含む日。昇順）・`forecast`（`{ monthCount, dailyAverage, basisDays }`。出せないとき null）・`forecastUnavailable`（`INSUFFICIENT_DAYS` または null）・`daily`（ミニ棒グラフ用の日ごとの系列。日付の昇順。今月の初日と、今日から 6 日前〔直近 7 日〕の早いほうから、今日まで。最大 31 件。各項目は `{ date, count, isManual }`。ハウスの合計〔その日に記録のあるロボットの合計。本日・今月と同じ集計〕で、記録のない日は `count` が null、その日に 1 台でも手動なら `isManual` が true。範囲に記録が 1 日もなければ空。以前の応答〔持たない〕も、空として読む。DB の変更・追加の読み取りなし。`summarizeHarvest` が、すでに読んでいる日ごとの値から作る）・`robotCount`・`unavailableRobotCount`（データが古い、または、日ごとの値の記録がないロボットの台数。重ねない）。注記の文章は、画面の辞書で組み立てる（決定。[ADR-0028](../adr/0028-dashboard-improvement.md)。実装済み）。「現在」（`current`）・「期間」（カードの `unknownReason`）・観点の詳細の診断に、「不明」の理由の種類 `unknownReason`（`DATA_SHORTAGE`・`BELOW_MIN_COUNT`。「不明」以外は null。以前の保存の「不明」は `DATA_SHORTAGE`）と、最新の値の計測日時 `basisObservedAt`（最新の値で評価する観点の「現在」だけ。ほかは null）を返す（決定。[ADR-0028](../adr/0028-dashboard-improvement.md)。実装済み）。「現在」（`current`）・カード（「期間」の分）に、悪い設備の名前 `worstEquipmentName`（任意。ハウスの結果が、悪い設備を選び、かつ候補が複数のときだけ、その設備名。ほかは null。評価前のカードは null。以前の保存・古い応答は、項目がなく、null として扱う。推奨アクションの帯の「対象: 設備名」に使う。決定。[ADR-0028](../adr/0028-dashboard-improvement.md)。実装済み） |
| `GET /notifications/{id}/memos`、`POST /notifications/{id}/memos` | 通知のメモ（ADR-0019 の D-42）。一覧は、`{ items[] }`（入力の古い順。全件。1件は `{ memoId, notificationId, enteredBy, enteredByName?, body, createdAt }`。`enteredByName` は、入力者の表示名〔読み取り時の現在のユーザー名。保存しない。削除済みの利用者は、項目なし。SC-07-7〕）。追記は、入力 `{ body }`（前後の空白を除き、1〜2000 文字。手動入力のメモと同じ上限）、201 で、追記したメモ（`enteredByName` つき）を返す。**権限**: 一覧は要ログイン、追記は、手動入力と同じ権限（`manual-entry:write`）。通知がなければ 404。**編集・削除の API はない**（追記のみ）。共有（全員が読める）。農業情報基盤には送らない。変更履歴（監査ログ）には載せない。メモ数の上限はない |
| `GET /notifications` | **閲覧範囲**: 一般は、割り当てたハウスの通知だけ（ハウスに属さない通知は、全設備を閲覧できる利用者だけ）。未読の件数・既読・一括既読・メモも同じ。範囲外の通知は、存在しないもの（404）。クエリ `kind`、`readState`、`limit`（1〜100、既定20）、`cursor`。応答 `{ items[], nextCursor, asOf }`（`asOf` は、サーバーが読み込んだ時点。一括既読の `until` に使う）。1件は `{ notificationId, kind, viewpointId?, equipmentId?, sourceId?, status?, message, createdAt, readState, memoCount, progress? }`（取り込み失敗の通知は、設備ではなく `sourceId`）。既読は、ログイン中の利用者ごと。**`progress`**（状態変化の通知だけ。ADR-0019 の D-42）は、状態の変化の履歴から導出する（新しい保存はない）: `changes`（経過。通知の時点から、同じ観点・設備の次の通知〔なければ現在〕までの、状態の変化。古い順。「不明」を除き、同じ状態が続くものは 1 件にまとめる。次の通知の時点の状態を含む）と、`recovery`（回復日時。経過の中で最初に「正常」に戻った `recoveredAt` と、通知の時点からの `elapsedSeconds`。正常がなければ `null`＝未回復）。経過を示せないとき（履歴がない）は `progress: null`。取り込み失敗・連携の期限切れの通知には付かない。次の通知は、ページより新しい通知も含めて探す |
| `GET /notifications/unread-count` | クエリ `kind`・`until`（ともに任意。ISO 8601 UTC）。応答 `{ unreadCount }`（利用者ごと）。`kind`・`until` を指定すると、その範囲（`until` 以前に作成された通知。ちょうどを含む）の未読の件数（一括既読の確認の件数。`POST /notifications/read-all` が既読にする件数と一致する。ADR-0019 の D-39）。指定がなければ、すべての未読（ヘッダーの未読数。カウンターで数える）。不正なクエリは 400 |
| `POST /notifications/{id}/read` | 204。存在しなければ 404 |
| `POST /notifications/read-all` | 本文 `{ kind?, readState?, until }`（**`until` は必須**。ISO 8601 UTC。`until` 以前に作成された未読の通知だけを既読にする。画面を開いたあとに届いた通知を、既読にしないため。ADR-0019 の D-39）。応答 200 `{ markedCount }`（新しく既読にした件数）。`readState=READ` の範囲は 0 件。本文がない・`until` がない・不正な値は 400（何も既読にしない）。既読は、ログイン中の利用者ごと |
| `GET /viewpoints/{id}`（応答に、「現在」＝短期の評価の指標 `currentMetrics`〔`metrics` と同じ行・順。短期を持たない観点、評価前は null〕を持つ。画面は、`horizon` を常に `LONG` で送り、「現在」は `short`・`currentMetrics`、「期間の評価」は `long`・`metrics` を示す）、`GET /viewpoints/{id}/series` | クエリ `equipmentId`（省略時は最初のハウス）、`horizon`（画面は使わない。API は、後方互換のため残す）、`periodDays`（省略時は、その観点の既定の期間。応答の `periodDays` に、使った期間を示す）。応答の型は `src/shared/schemas/evaluation.ts`（詳細: 診断・メトリクス・判断基準、推移: 時点ごとのステータス）。`id` が観点にない場合は 404 |
| `GET /observations/measurements` | 計測単位の一覧。クエリ `equipmentId`、`category`、`source`、`from`・`to`、`q`（キーワード。期間必須）、`problemOnly`（`true`・`false`。`true` は、有効でない項目を含む計測だけ。期間必須）、`includeUsage`（`true`・`false`。`true` は、合計の項目の手動入力の行に `usage` を付ける。下の `GET /observations` と同じ）、`direction`、`limit`、`cursor`（前のページの最後の計測の日時）。応答 `{ items[]（`equipmentId`・`observedAt`・`source`・`manualEntryId?`・`receivedAt`・`items[]`＝その計測の項目ごとの観測値〔項目の定義の順。`usage?` を含みうる〕）, nextCursor }`。日時順だけ。同じ日時の計測は、まとめて同じページに入る（`limit` を超えることがある）。カテゴリ・キーワード・`problemOnly` で絞ると、一致した項目を含む計測を、全項目で返す |
| `GET /observations` | クエリ `equipmentId`、`viewpointId`、`category`、`itemKey`、`source`、`from`・`to`（計測日時）、`q`（キーワード。項目・カテゴリ・設備・取得元・状態の表示名、値の部分一致）、`problemOnly`（`true`・`false`。`true` は、品質が有効でない〔欠損・遅延・不正〕観測値だけ）、`includeUsage`（`true`・`false`。省略は `false`）、`sort`（`observedAt`／`category`／`value`）、`direction`、`limit`、`cursor`。応答 `{ items[], nextCursor }`。**`includeUsage=true` のときだけ、合計（累積）の項目の手動入力の行（計測日時が評価の期間〔最長 90 日〕の中）に、`usage`＝`{ used, autoPriorityPeriods[] }`（保存・修正の応答の `usage` から `itemKey` を除いたもの。`used`: いずれかの評価の期間で使われるか／`autoPriorityPeriods`: 自動取り込みの値を使うため、使われない評価の期間〔`{ horizon, periodDays }`。短期は `periodDays` が null〕）を付ける**（SC-09-4。判定は観測値で行い、評価の結果は使わない。読み取りは、一覧のほかに、行の設備・項目の組ごとに、自動取り込みの観測値を最新の 1 件。省略時は、読まない。加算の契約変更）。**`sort` が `category`・`value`、または、`q`（空白だけは除く）の指定、または、`problemOnly=true` があるときは、期間（`from`・`to`）が必須で、`to − from` は 31 日以内**（ADR-0007 の判断）。足りない・超えるときは、`VALIDATION_ERROR`（400。`from`・`to` の項目ごとのエラーつき）。計測日時の順（既定）は、期間が不要。ローカル・DynamoDB の実装の両方に適用する（API の入力検証） |
| `POST /equipment`、`PUT /equipment/{id}`、`DELETE /equipment/{id}` | 登録は `{ equipmentId, equipmentType, name, facilityId?, externalId?, sourceFilePath?, intervalMinutes? }`（201。設備ID・`externalId`・`sourceFilePath` の重複は 409。ハウスに `sourceFilePath`・`intervalMinutes` を指定すると 400。`intervalMinutes` は 1・5・10・15・30・60 のいずれか。それ以外は 400）。修正は `{ name, facilityId?, externalId?, sourceFilePath?, intervalMinutes? }`（設備IDと種別は変更できない。`externalId`・`sourceFilePath`・`intervalMinutes` を省略すると解除〔`intervalMinutes` は、種別ごとの既定に戻す。ロボット 1 分・センサー 5 分〕）。削除は 200 `{ evaluation }`（ハウスは配下も。4.1 No.24）。登録・修正の応答は、設備に `evaluation` を加えた形（`EquipmentSaveResponse`）。`evaluation` は、`DONE`＝応答の前に全設備の評価を更新した／`DEFERRED`＝評価は定期の評価（JB-02）が更新する（`EVALUATION_ON_WRITE=deferred`。ADR-0014）。なければ `DONE`。変更のたびに、評価を更新し（`deferred` では、しない）、変更履歴に記録 |
| `POST /status-codes`、`PUT /status-codes/{code}`、`DELETE /status-codes/{code}` | 登録は `{ code, name, category, description? }`（201。コード値は英大文字・数字・アンダースコア。重複は 409。削除済みの再登録は 4.1 No.25）。修正は `{ name, category, description? }`。登録・修正の応答は、定義に `evaluation` を加えた形（`StatusCodeSaveResponse`）。削除は 200 `{ evaluation }`。`evaluation` は、`DONE`／`DEFERRED`（設備と同じ。ADR-0014）。なければ `DONE` |
| `POST /manual-entries` | 入力 `{ equipmentId, category, observedAt, items, note? }`（`items` は項目の識別子 → 数値。検証は shared の `validateManualEntry` と同じ）。応答 201 `{ entry, viewpointStatuses[], evaluation?, usage? }`（関連観点のステータス。`evaluation` は、`DONE`＝保存の前に全期間の評価を更新した／`CURRENT`＝保存の前に、重点 2 観点の「現在」（短期の評価）だけを更新した（`EVALUATION_ON_WRITE=deferred`。「期間の評価」は定期の評価〔JB-02〕が更新する）／`DEFERRED`＝評価は定期の評価が更新する（ステータスは前回の評価の値。「現在」の評価に失敗したとき。ADR-0014）。なければ `DONE`。`viewpointStatuses[]` の各項目は、`status`（短期・長期の悪い方）・`current`（「現在」。「現在」を持たない観点は null）・`period`（「期間の評価」。まだなければ null）。`usage` は、入力した項目ごとの「評価に使われるか」〔`{ itemKey, used, autoPriorityPeriods[] }`。`used`: いずれかの評価の期間で使われるか／`autoPriorityPeriods`: 自動取り込みの値を使うため、使われない評価の期間〔`{ horizon, periodDays }`。短期は `periodDays` が null〕。合計の項目だけが、使われない場合がある。評価の結果ではなく観測値で判定するため、`deferred` でも同じ。D-26〕）。設備がなければ 404、検証の不備は 400（`fields`）、同じ設備・項目・計測日時の入力があれば 409。ロボットの保存の直後に、そのロボットの日ごとの収穫量も更新して保存する（`sync` は、全期間の評価で 38 日分を作り直す。`deferred` は、「現在」だけの評価で、直近 7 日分を更新し、保存済みの項目がなければ書かない。決定。[ADR-0028](../adr/0028-dashboard-improvement.md)。実装済み〔段階 A〕。No.41） |
| `GET /manual-entries` | クエリ `q`、`category`、`equipmentId`（ハウスを指定すると、配下のロボット・センサーの入力も含める）、`from`・`to`、`sort`（`observedAt`／`category`／`enteredBy`）、`direction`、`limit`、`cursor`。論理削除を除く。応答 `{ items[], nextCursor }`。1件に、入力者の表示名 `enteredByName?`（読み取り時の現在のユーザー名。保存しない。削除済みの利用者は、項目なし。SC-07-7）を付ける（`q` の対象と、`sort=enteredBy` は、従来どおりユーザー ID） |
| `PUT /manual-entries/{id}`、`DELETE /manual-entries/{id}` | 修正は登録と同じ入力・応答（200。`usage` を含む）。削除は論理削除で、登録・修正と同じ形の応答（200。`entry` は、削除済みの入力。`usage` は含まない）。存在しなければ 404。修正・削除も、評価の更新・変更履歴・連携キューに反映 |
| `GET /audit-logs` | 権限 `audit:read`。クエリ `operation`（`CREATE`／`UPDATE`／`DELETE`）、`actor`、`targetType`（`manual-entry`・`criteria`・`equipment`・`status-code`・`user`・`ingestion-settings`）、`targetId`（対象の ID。1〜200 文字。その対象の履歴だけを返す。読んだ後に絞る）、`from`・`to`、`direction`、`limit`、`cursor`。1件は `{ auditId, occurredAt, operation, targetType, targetId, actor, actorName?, before?, after? }`（`actorName` は、変更者の表示名。読み取り時の現在のユーザー名。保存しない。削除済みの利用者は、項目なし。`actor` の絞り込みは、従来どおりユーザー ID。SC-07-7） |
| `GET /viewpoints/{id}/criteria`、`PUT /viewpoints/{id}/criteria`、`POST /viewpoints/{id}/criteria/reset`、`POST /viewpoints/{id}/criteria/preview` | **影響の確認（`preview`。SC-13-2）**: 入力は更新と同じ `{ criteria[] }`（同じ検証。`If-Match` は不要。権限は `criteria:edit`。閲覧範囲に従う）。保存しない。応答は `{ viewpointId, evaluatedAt, targetCount, changes[]（equipmentId・equipmentName・equipmentType・current・after）, unevaluated[], unknownCount }`。保存済みの評価結果（`metrics`・`statusDetail`）に、現在の判断基準と入力途中の判断基準を当てた再判定（`rejudgeStatus`。評価と共有）で、観点の状態（短期・長期の既定期間の悪い方）が変わる設備だけを返す。ハウスは配下の再判定した結果を `aggregateWorstResults` で再集計する。「不明」は不変。読み取りは設備ごとの `listLatest` のみ。応答（更新・取得）は、判断基準 `{ viewpointId, criteria[], version, isDefault, updatedAt?, updatedBy?, updatedByName?, usesStatusIndicator }`（`updatedByName` は、最終変更者の表示名。読み取り時の現在のユーザー名。保存しない。削除済みの利用者は、項目なし。SC-07-7。`usesStatusIndicator` は、ステータスコードでも判定する観点。その指標はここでは編集しない）。更新は `{ criteria[] }`（大小関係・数値・条件名を検証。不備は 400）。**版つき更新（SC-13-1。同時編集の検出）**: `GET` の応答に、内容のハッシュの `ETag` を付け、更新（`PUT`）・既定値へ戻す（`POST .../reset`）は、その値を `If-Match` に付ける。`If-Match` がなければ 428（`PRECONDITION_REQUIRED`）、現在の版と一致しなければ 409（`CONFLICT`。保存しない）。確認の順序は、認証・権限・観点の存在 → 428 → 409 → 入力の検証。版の確認と保存は、1 つの原子的な操作ではない（確認のあと、保存までの間に、ほかの更新が入る余地が、わずかにある）。更新・リセットの応答は、判断基準に `evaluation` を加えた形（`CriteriaSaveResponse`。`DONE`／`DEFERRED`。設備と同じ。ADR-0014）。更新・リセットのたびに、現在の評価を更新し（`deferred` では、しない）、変更履歴に記録 |
| `GET /ingestion/settings`、`PUT /ingestion/settings` | 参照は `ingestion:read`、更新は `ingestion:configure`（いずれも管理者のみ）。取り込み元ごとの `{ sourceId, kind, profileId, isEnabled, formatProfile: { versionLabel, status }, lastStartedAt, lastSuccessAt, equipment[], isRunning }`（取り込み元の `connection`・`connectionRef`・`credentials` は、ない。ADR-0026）。`equipment[]` は、設備ごとの `{ equipmentId, name, sourceFilePath?, connection?, staleThresholdMinutes?, credentials, lastStartedAt, lastResult, lastSuccessAt, lastDataAt }`（`connection` は、設備の接続。未設定なら省略。`credentials` は、認証情報の状態〔値は含めない〕。`staleThresholdMinutes` は、「データが古い」の基準〔取得間隔 × `STALE_AFTER_INTERVALS`、最低 3 分〕。ADR-0026）。更新は `{ sources: [{ sourceId, isEnabled }] }`（取り込み元ごとの有効／無効だけ。取得間隔は、設備ごとの設定〔設備 API〕、接続は、設備ごと〔下の `…/equipment/{equipmentId}/connection`〕。送られた `connection`・`connectionRef`・取得間隔は、無視する）。`connection` は、`{ type: 'HTTP', protocol, host, port?, authMethod, apiKeyHeaderName }`（ADR-0022。以前に保存された取り込み元の `connection`・`connectionRef`・`{ type: 'MOCK' }` は、読み込むときに無視する。ADR-0025・ADR-0026）。認証情報の値は含めない |
| `PUT /ingestion/equipment/{equipmentId}/connection`、`DELETE /ingestion/equipment/{equipmentId}/connection` | 権限 `ingestion:configure`（ADR-0026）。設備ごとの接続の保存・削除。`PUT` の入力は `{ connection: { type: 'HTTP', protocol, host, port?, authMethod, apiKeyHeaderName } }`（認証情報の値は含めない。内部のアドレスは 400 の項目 `connection.host`）。ロボット・センサーだけ（ハウスは 400。存在しない・削除済みは 404）。`DELETE` は、設備ごとの接続を削除する（なければ何もしない）。応答は、いずれも `{ equipmentId, connection?, credentials }`（削除後は、`connection` が省略〔未設定〕。共通の接続には戻らない）。保存先は、設定のキー `ingestion.equipment-connections`（設備 ID → 接続）。変更履歴は、対象の種類 `ingestion-settings`・対象 ID `equipment-connections/<設備ID>`（`CREATE`・`UPDATE`・`DELETE`） |
| `PUT /ingestion/equipment/{equipmentId}/credentials` | 権限 `ingestion:configure`。書き込み専用。書き込み専用。入力は `{ authMethod: 'BASIC', username, password }`・`{ authMethod: 'BEARER', token }`・`{ authMethod: 'API_KEY', apiKey }`（認証方式は、保存済みの設備ごとの接続と同じでなければ 400。設備ごとの接続が未設定・認証方式が `NONE` も 400）。値は、Basic は JSON。値は、SecretPort の `file-server/equipment/<設備 ID の SHA-256 の先頭 32 文字（16 進）>` に保存する（設備 ID は、大文字・100 文字まで使えるが、参照名は、小文字・1 階層 64 文字までのため、ハッシュにする）。応答は、状態 `{ state, updatedAt? }`（値を含めない）。保管先の失敗は、原因を引き継がず 503。変更履歴は、`credentials/equipment/<設備ID>`（更新した事実と認証方式だけ）。設備を削除すると、認証情報も、設備の削除のジョブ（JB-05）が、保管先から削除する |
| `POST /ingestion/equipment/{equipmentId}/test` | 権限 `ingestion:run`。設備 1 つの接続テスト（その設備の接続・認証情報で、設備のファイルの `HEAD`。接続が未設定なら、「接続先が設定されていません」の失敗）。`{ ok, message }`（200。失敗は、理由だけ）。設備がない・削除済みは 404 |
| `POST /ingestion/equipment/{equipmentId}/source-file/check`、`PUT /ingestion/equipment/{equipmentId}/source-file` | 権限 `ingestion:configure`（管理者のみ。ADR-0027）。設備ごとの取り込み用のファイルを、画面から置く。**本文は、ファイルそのもの**（UTF-8 の JSON のテキスト。`{content}` などの包みは付けない。1 MiB まで。超えると 413）。`check` は、取り込みと同じ解釈（FormatProfile・項目の検証。`IngestionService.inspectFile`）で、**保存せず**に検査し、`{ ok, formatLabel, size, observedAt?, itemCount, problems[], warnings[] }`（200）を返す（置けない内容は、`ok: false` と `problems`。エラーにしない。`warnings` は、取り込みで「不正」「欠損」になる項目の項目名だけで、値を含めない）。`PUT` は、同じ検査をして、置けるときだけ、設備の `sourceFilePath` の場所（ロボットの `PUT` と同じ場所。同じパスのファイルは置き換わる）に保存し、`{ …検査の結果, placedAt }`（200）を返す。置けない内容（空・JSON でない・仕様と違う・計測日時がない）は 400（項目 `content`）。ファイルのパスがない設備・ハウスは 400（項目 `sourceFilePath`・`equipmentId`）、設備がない・削除済みは 404、保管先が設定されていない・障害は 503（内容・パスを含めない。障害は、API の Lambda のログに、エラーの種類の名前だけを `warn` で残す）。変更履歴（対象の種類 `ingestion-settings`。対象 ID `source-file/equipment/<設備 ID>`）に、大きさと計測日時だけを残す（内容は、残さない） |
| `POST /ingestion/{sourceId}/run` | 即時取得は、同期して実行し、`{ sourceId, result, filesProcessed, recordCount, rejectedCount, attempts }` を 202 で返す（4.1 No.29）。実行中は 409 |
| `GET /federation/settings`・`PUT /federation/settings`・`POST /federation/test` | 連携先の設定（ADR-0024）。権限: 取得 `ingestion:read`・更新 `ingestion:configure`・接続の確認 `ingestion:run`（管理者のみ）。応答 `{ mode: 'mock'｜'ngsi-ld', settings: { tenant, contextUrl, enabled }, endpoint: { configured, updatedAt? } }`（**接続先の値は、返さない**）。更新の入力 `{ settings, endpoint? }`（`endpoint` を省略すると、保存済みの接続先を保つ）。接続先が未設定のまま `enabled: true` は、400（`settings.enabled`）。無効 → 有効にしたとき、既存の設備を連携キューに積む。変更履歴は、対象の種類 `ingestion-settings`（`federation/settings`・`federation/endpoint`。接続先の値は、残さない）。接続の確認は、`{ ok, message }`（読み取りの `GET /entities?type=Greenhouse&limit=1` だけ。モックの環境は、確認できない旨） |
| `GET /ingestion/logs`、`GET /federation/logs` | 権限 `ingestion:read`（管理者のみ。ないと 403）。クエリ `sourceId`（取り込みログのみ）、`equipmentId`（取り込みログのみ。その設備のログと、その設備の取り込み元〔設備の種別と同じ種別〕の、設備に結びつかないログ。登録のない設備は、空）、`result`（取り込みログのみ。`SUCCESS`＝成功、`FAILURE`＝失敗〔一部成功を含む〕）、`from`・`to`（取り込みログのみ。ログの開始日時〔ISO 8601〕の範囲。両端を含む。画面は、日本時間の日付から変換する）、`limit`（画面は 20）、`cursor`。取り込みログは、新しい順（並べ替えはない）。連携は、`{ items[], nextCursor, queue: { PENDING, SENT, FAILED, HELD, EXPIRED } }`（連携キューの件数を含む） |
| `GET /ingestion/facility-logs`、`GET /federation/facility-logs` | 要ログイン（ハウス別の記録。一般ユーザー向け）。クエリ `limit`・`cursor`。**閲覧できるハウスの分だけ**を、新しい順に返す（管理者は、すべてのハウス。割り当てがなければ、空）。取り込みは、`{ items: [{ logId, facilityId, sourceId, occurredAt, result: 'SUCCESS'｜'FAILURE', recordCount }], nextCursor }`。連携は、`{ items: [{ logId, facilityId, occurredAt, result, itemCount }], nextCursor }`。接続先・認証情報・失敗の理由・全体の件数・連携キューの件数は、含めない。記録は、取り込みログ・連携ログの `facilities`（ハウスごとの内訳）から作る（取り込み: ファイルの設備のハウス。失敗したファイルは、設備の `sourceFilePath` が同じ設備のハウス。連携: 項目の `facilityIds`〔積むときに、送るデータの設備から決める〕）。ハウスに結びつけられない結果・以前のログは、含めない |
| `GET /facility-access` | 権限 `user:manage`。閲覧の割り当ての表 `{ facilities: [{ facilityId, name, userIds[] }], users: [{ userId, userName }] }`（行: 削除済みでないハウス〔作成の順〕。列: 全設備を閲覧する権限をもたない利用者。存在しないユーザー・管理者の割り当ては、返さない） |
| `PUT /facility-access/{facilityId}` | 権限 `user:manage`。入力 `{ userIds[] }`（そのハウスを閲覧できるユーザーの置き換え。重複はまとめる）。応答は、変更後の行 `{ facilityId, name, userIds[] }`。存在しないユーザー・管理者は 400（`fields`: `userIds`）、存在しない・削除済みのハウス・ハウスでない設備は 404。変更履歴（対象 `facility-access`）に、変更前後を残す |
| `GET /users`、`POST /users`、`PUT /users/{id}`、`DELETE /users/{id}` | 権限 `user:manage`。一覧は `{ items[], roles[] }`（`lastLoginAt` を含む。パスワードのハッシュは含めない）。登録は `{ userId, userName, password, role }`（201。重複は 409）、修正は `{ userName, role, password? }`、削除は 204（本人は 409） |
| `POST /push-subscription/test` | この端末（自分の購読）へのテスト通知。入力 `{ endpoint }`（宛先。https のドメイン名のみ）。成功は 204。購読がない（利用者のものでない・解除済み）は 404、無効にされた購読・配信サービスが購読を無効と返したは 409（`CONFLICT`。購読を無効にする）、同じ端末へ 1 分以内の再送は 429（`RATE_LIMITED`。あと何秒かを示す）、配信の失敗・タイムアウトは 503（`SERVICE_UNAVAILABLE`。内部の情報を含まない）。通知の記録は作らない |
| `GET /push-subscription`、`PUT /push-subscription`、`DELETE /push-subscription` | 状態は、クエリ `endpoint`（端末の宛先）を指定すると、その端末の購読の有無。応答 `{ isAvailable, publicKey, isSubscribed, isInvalidated }`（`isInvalidated`: 購読が、配信の結果で無効にされたか）。登録 `{ endpoint, keys? }`（`keys` は `{ p256dh, auth }`。保存し、応答には出さない。公開鍵が未設定なら 503）、解除は本文 `{ endpoint? }`（なければ、利用者のすべての購読）。いずれも、ログイン中の利用者が対象 |
| 開発用 API | 3.8 |

## 8. 実装した範囲と、申し送り

### 8.1 実装済み

| 領域 | 内容 |
|------|------|
| 共通 | 定数（ステータス・観点10・データ項目カタログ・メトリクスの表示・権限）、Zod スキーマ（設備・観測値・ステータスコード・判断基準（検証つき）・評価・通知・認証・取り込み・連携・変更履歴・手動入力・API）、エラー型。手動入力の検証・値の範囲の説明は、画面と API で共通（`shared/schemas/manual-entry.ts`） |
| ドメイン | 10観点のメトリクス算出・判定・「現在」（短期。重点 2 観点・窓の種類）と期間の評価（長期）・不明（理由の種類）・最も悪い判定・診断メッセージ・推奨アクション、集計、評価の単位、通知の規則（本文の評価の種類を含む）、品質判定、ステータスコードの状態判定（単体テストで、閾値の境界値を網羅） |
| アプリケーション | 評価、判断基準の編集、通知（作成・抑制・一覧・既読・配信・再送）、Web Push の購読、取り込み（再試行・重複判定・検証・失敗の通知・設定・状況）、連携（キュー・保留・再試行）、手動入力（登録・修正・削除・一覧）、変更履歴、設備・ステータスコード・ユーザーの管理、ダッシュボード・観点の詳細・推移・取り込み済みデータの参照、認証・認可、ジョブ・スケジューラ、初期データ |
| インフラ（ローカル） | Repository（メモリ + ファイル）、農業情報基盤・Web Push のモック、ローカルの認証、操作できる時計、宣言的な FormatProfile（ロボット JSON・環境センサー CSV）、構造化ログ、合成データの生成 |
| 日ごとの収穫数と、収穫の情報（書き込みは段階 A、読み取り・API・画面の表示は段階 B） | `domain/harvest/daily-harvest.ts`（日ごと・手動優先の集計と、保存済みの日との合成）、ロボットの評価の最後の保存（`evaluation-service.ts`）、`EvaluationRepository` の保存・取得・一覧・削除（メモリ・ファイル・DynamoDB）、共有のスキーマ・JST の暦日の補助関数。読み取りは、`domain/harvest/harvest-summary.ts`（`summarizeHarvest`）、`dashboard-query` の応答の `harvest`、画面の「収穫の情報」の帯（ダッシュボード） |
| 提示・実行形態 | Hono アプリ（認証・認可のミドルウェア、共通エラー形式、全ルートのハンドラ）、開発用 API、Node サーバー、Lambda ハンドラ、環境変数の検証、デモデータ |
| フロントエンド | SC-01〜SC-15 の全画面: ログイン、共通ヘッダー・ナビゲーション（未読の通知・権限による項目の表示）、ダッシュボード（対象〔ハウスを選ぶ欄〕・期間・手動の更新・「データの情報」の帯〔見出し行にバッジ・囲み、本文にデータの状態の通知のコールアウト。警告があっても既定で閉じる〔バッジで知らせる。囲みは 600px 未満で隠す。最終のデータ取得・最終の評価は、本文の情報のコールアウト〕。`DataInfoBand`・`DataCallouts`〕・収穫の情報の帯〔アイコンとミニ棒グラフ。`harvest-mini-chart.tsx`・`harvest-chart-model.ts`〕・推奨アクションの帯〔重点 2 観点のうち異常・注意のものだけの項目。悪い方の評価の推奨アクション・対象の設備名。「対応の結果を記録する」は付けない〔観点の詳細に残る〕。項目の選び方は `components/recommended-actions-model.ts`、描画は `recommended-actions.tsx`。観点名のリンクを項目全体に広げる〔疑似要素〕。0 件は 1 行、判定できていない観点を添える〕・「現在」セクション〔重点 2 観点の大きなカード。基準の小見出しつき。古いデータで判定したときは、注記とタグ「古いデータ」つき〕・「期間の評価」セクション〔先頭に、状態ごとの観点の数の内訳（ドーナツ＋表〔状態｜件数｜割合｜意味〕。見える見出しはない。吹き出しで該当する観点名。`components/status-breakdown.tsx`・割合・扇形の計算は `status-breakdown-model.ts`。API の `periodSummary` を使う）、続いて 10 観点のカード〔2 列 × 5 行。見出しに判定の対象期間〕。カードの各指標は、ミニカード〔`dashboard-page.tsx` の `MetricList`・`MetricCardLabel`。診断メッセージ・推奨アクション・「対応の結果を記録する」は、カードに出さない〕。観点別の状態の表・「状態の見かた」の凡例は廃止）、観点の詳細（「現在」の欄の基準の見出し・「不明」の理由に応じた案内）・推移、満足度、通知、データ入力、入力済みデータ、変更履歴、取り込み済みデータ、設備、取り込み設定・状況、ステータスコード、判断基準の編集、ユーザー、通知の設定（Web Push。`public/sw.js`）。一覧の条件は URL に反映 |
| テスト | 単体・結合 1513 件（53ファイル。うち2件は、Windows では実行しないファイル権限のテスト。カバレッジ 行 99.39%・分岐 96.03%・関数 99.79%・文 99.41%）、E2E 764 件（UC-01〜UC-24 の24ファイル（754件）と、シナリオテスト `scenario-*.ts` の7ファイル（10件。5.2。`scenario-responsive-layout.ts` は、375px・768px 幅の主要な画面の確認）。複数ユーザー・統合シナリオ・権限を含む。動画あり）。`pnpm test` は成功。計測値の詳細は [commands.md](../../00_project/commands.md) |

### 8.2 課題・申し送り

- **手順9（後半）の確認待ち**: レビュー指摘のうち、発注者・ユーザーの判断が先に必要なもの・本番のスコープ外のものは、`work/.current-session/work/review.md` の各項目の「状態」に、理由と提案を記載している
- **負荷テスト**（`pnpm test:stress`）は実装済み（6.5。結果は `./test-result/stresstest.result.log`。仕様は [stress.md](../../30_quality/test-spec/stress.md)）。ローカルのメモリ実装・1台での計測であり、本番（DynamoDB・Lambda 等）の性能は、本番のアダプタの実装後に、同じテストで確認する
- **E2E のカバレッジ**は、Vitest（単体・結合）の計測のみ。E2E（ブラウザ・別プロセスのサーバー）の計測の統合は未実施（6.2）
- **本番のアダプタ**のうち、DynamoDB の Repository は実装済み（DynamoDB Local で、契約テストを通した。AWS では、`Main` テーブルの一部のみ、手元のバックエンドから確認済み）。Cognito の認証も、実装済み（偽の Cognito で契約テストを通し、実際の Cognito でも、手元のバックエンドから確認済み。Lambda からも確認済み（2026-10-20。ADR-0009・ADR-0010））。Lambda は、これらを、本番の設定（`APP_MODE=production`）で使う（ADR-0009）。実ファイルサーバー・実際の Web Push の配信・農業情報基盤は未実装。ポートの契約テストを、実装時に同じものを適用する
- **未使用のコード**: `frontend/pages/placeholder-page.tsx`（全画面を実装したため、どの画面からも使っていない。削除の候補）
- **テスト方針との差**: カバレッジの目標は 95%（test-policy.md の 90% より厳しい）、E2E のファイル名は `UC-NN-*.ts`・`scenario-*.ts`（test-policy.md の接尾辞 `.test.ts` と異なる）。いずれも 6章に理由を記載
- **既知の制約**: 固定した時計の同一の瞬間に作った、ステータスの履歴・変更履歴は、同じキーの上書き・順序の不定が起こる。E2E は、時計を進めてから次の操作を行う
- 4.1 の暫定仕様（No.24〜30）は、機能仕様書・要件との差があるため、発注者の確認（FR-2 のハウス削除の扱い、FR-3.2 の再登録など）が必要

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
    AP->>UR: save(lastLoginAt を更新)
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
    US->>AP: login(userId, newPassword, clientKey)<br>新しいセッションを発行<br>有効になるまで間隔を置いて再試行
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
  FORM->>API: createManualEntry(api, input)
  API->>APP: POST /api/v1/manual-entries
  APP->>APP: authenticateRequest と<br>requirePermission<br>manual-entry:write
  APP->>MH: handler
  MH->>MH: parseJsonBody(ManualEntryInputSchema)<br>scopeOfRequest で閲覧範囲を決める
  MH->>MS: create(input, userId, scope)
  MS->>REP: statusCodes.get<br>ステータスコードの項目があるときだけ
  MS->>MS: assertValid 不備は VALIDATION_ERROR<br>400 と fields<br>未登録・削除済みのステータスコードも不備
  MS->>MS: assertInScope<br>範囲外の設備は NOT_FOUND 404
  MS->>REP: equipment.get 無い・削除済み・削除中は<br>NOT_FOUND 404<br>種別に入力できないカテゴリは VALIDATION_ERROR 400
  MS->>REP: observations.findByKey 項目ごと<br>計測日時の 2 つの表記で<br>同じ設備・項目・計測日時の MANUAL が<br>他の入力にあれば CONFLICT 409
  MS->>REP: manualEntries.save(entry)
  MS->>REP: observations.saveMany 項目ごと<br>source MANUAL quality VALID
  MS->>FS: enqueue OBSERVATION 対象<br>manual-entry と entryId
  FS->>REP: federation.enqueue status<br>PENDING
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
  FORM->>FORM: notifyUnreadChanged<br>でヘッダーの未読件数を読み直し<br>直前の設備とカテゴリを<br>localStorage に記憶し 入力をクリア
```

- 同じ設備・項目・計測日時の手動入力は 1 つだけ（取得元が同じ観測値の一意キー）。重なると、入力済みデータの修正を促す（409）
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
    EV->>REP: evaluations.getLastStatusChange<br>観点ごとの直前の変化を並列に読む
    loop 観点ごと 最終ステータスの基準の期間の結果
      EV->>DOM: combineHorizonStatuses(現在,<br>期間の評価) 不明を除く悪い方
      alt 直前の変化と同じ
        Note over EV: 何もしない
      else 変わった
        opt 通知の単位の観点で 注意・異常へ変わった
          EV->>REP: evaluations.listStatusChanges
          EV->>NR: isNotifiableStatusChange<br>履歴から 新しい出来事か<br>より重い重大度かを判定
          opt 通知する
            EV->>NS: notifyStatusChange 9.10<br>同じ悪さのときは 現在 の診断を選ぶ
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
- 最終ステータスは、「現在」と「期間の評価」のうち「不明」を除く悪い方。その基準の期間は 7 日（満足度は 30 日）で、表示の既定の期間（30 日）とは別（ADR-0028）。通知・連携・変化の記録は、この最終ステータスが、直前に記録した変化から変わったときに行う
- 通知（ADR-0019）
  - 通知の単位は設備。ハウスの集約の結果は通知しない（運用面の観点はハウスの結果を通知する）
  - 「不明」は通知せず、状態の変化とみなさない。注意・異常への悪化で、新しい出来事（正常が一定時間続いたあと）か、それまでより重い重大度のときだけ通知する
  - 通知しない変化も、連携キューへの積み込みと、変化の記録は行う
  - 通知は、同じ悪さのとき「現在」の診断を選ぶ。連携は、指標の意味を変えないため「期間の評価」を送る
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
  API->>MH: PUT /api/v1/manual-entries/:entryId<br>認証・権限の確認の後 handler<br>parseJsonBody(ManualEntryInputSchema) と scopeOfRequest
  MH->>MS: update(entryId, input, userId, scope)
  MS->>REP: manualEntries.get と equipment.get<br>無い・削除済み・範囲外・設備が削除中は<br>NOT_FOUND 404
  MS->>MS: assertValid と assertInScope<br>と findActiveEquipment<br>設備かカテゴリを変えたときだけ<br>カテゴリの適合を確認
  MS->>REP: observations.findByKey<br>assertNoConflict 自分の入力は除く CONFLICT 409
  MS->>REP: observations.saveMany<br>修正前の観測値を isDeleted true<br>にしてから 修正後を保存<br>同じキーは後者が残る
  MS->>REP: manualEntries.save enteredBy と<br>createdAt は維持し updatedAt<br>を更新
  MS->>FS: enqueue OBSERVATION<br>修正前の削除と修正後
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
  MS->>REP: manualEntries.save isDeleted<br>true 論理削除
  MS->>REP: observations.saveMany 観測値も<br>isDeleted true<br>評価の集計の対象から外れる
  MS->>FS: enqueue OBSERVATION<br>削除済みの観測値として送る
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

- 画面は、成功後に設備の階層を読み直し、削除の確認ダイアログを挟む。ハウスは、配下の設備とデータがすべて削除されることを示し、ハウスの名前を入力させて確認する。ロボット・センサーは、警告つきの確認ダイアログ
- 登録・修正のダイアログは、設備の保存のあとに、設備ごとの接続（入力があれば）を続けて保存する（9.12.3）。接続の保存に失敗しても、保存した設備は取り消さない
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
- 定義は、収穫速度・メンテナンス性・耐久性の判定に使うため、登録・修正・削除のたびに、全設備の評価を更新する。評価の更新に失敗しても、定義の保存の結果には影響させない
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
    PV->>PV: indicatorViolations<br>保存と同じ検証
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
    CA->>CA: indicatorViolations<br>指標は既定値と同じ構成 重複と不足は<br>VALIDATION_ERROR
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
- 版つき更新: 保存・既定値へ戻す操作には、読み込んだ時点の版（ETag）を If-Match に付ける。付けないと 428、ほかの管理者が先に変更して版が変わっていると 409 で、保存しない。版の確認は、本文の検証より先に行う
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
          IS->>OBS: saveMany 変わった観測値だけ<br>取得元 AUTO_IMPORT と FormatProfile の版つき
          IS->>R: recordFile SUCCESS ファイルごとに最新の 1 件<br>recordCount は変わった記録のうち<br>VALID と LATE の数
          opt 変わった観測値がある
            IS->>FED: enqueue OBSERVATION<br>取り込み元とファイルの参照
          end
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
- 画面の「即時取得」（SC-11）は、設備すべてを同期して取り込み、結果の概要を 202 で返す。「接続テスト」は設備ごと（取り込み元単位は廃止。ADR-0026）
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

  EV->>ER: getLastStatusChange 観点ごとの直前の状態<br>最終ステータスは短期と長期のうち 不明を除く悪い方
  alt 直前と同じ状態
    EV->>EV: 何もしない
  else 状態が変わった
    opt 設備の結果 またはハウスの運用面の観点 かつ 新しい状態が注意か異常
      EV->>ER: listStatusChanges 履歴 今回の変化を含めない
      EV->>EV: isNotifiableStatusChange(履歴, 次, now, 15)<br>不明は通知しない 正常が 15 分以上続いたあとの<br>悪化は新しい出来事 同じ出来事は重くなるときだけ<br>改善は通知しない
    end
    alt 通知する
      EV->>NS: notifyStatusChange 同じ悪さのときは 現在の評価を選ぶ<br>古いデータで判定した現在には その旨を添える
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

  ING->>NS: notifyIngestionFailure(sourceId, 失敗の項目)<br>状況は失敗または停止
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
  NS->>NR: findLatestByDedupKey(dedupKey)
  NS->>NS: isWithinSuppression(最新の<br>createdAt, now, 60 分)
  alt 60 分未満
    NS-->>FED: null 作らない
  else 60 分以上 または 初回
    NS->>NR: add 配信は IN_APP が SUCCESS<br>WEB_PUSH が PENDING attempts 0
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
  NS->>NR: 状態変化の通知は listStatusChangeTimes で<br>次の通知を探し 状態変化の履歴から<br>経過と回復日時 progress を導出<br>memoCounts で メモの件数 memoCount
  UI->>NS: POST /notifications/:id/memos<br>メモの追記 追記のみで編集と削除はない
  NS->>NR: addMemo 入力者と日時を記録
  UI->>NS: POST /notifications/:id/read 個別<br>または 一括: GET unread-count?until で件数を確認し<br>POST read-all（until 必須。読み込み時点まで）
  NS->>NR: markRead(notificationId, userId,<br>now) 既読は通知と利用者の組で保存
  UI->>UI: notifyUnreadChanged<br>で未読件数を読み直す
```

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
  PG->>APP: GET /api/v1/push-subscription に<br>endpoint を付ける LOGIN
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
    US->>US: assertKnownRole と<br>assertUserManagerRemains<br>管理できる利用者が 1 人もいなくなる<br>ロールの変更は CONFLICT 409
    alt パスワードを指定した場合
      US->>CP: reset(userId, password)
    end
    US->>UR: save 他の利用者のパスワードを<br>再設定したら mustChangePassword true
    alt パスワードを指定した場合
      US->>AS: revokeSessionsOf(userId)<br>本人が操作したときは<br>操作に使ったセッションだけ残す
    end
    US->>AU: record UPDATE before と after
  else ユーザーの削除 DELETE /users/ID 204
    APP->>US: delete(userId, actor)
    US->>UR: get なければ NOT_FOUND
    US->>US: 本人なら CONFLICT 409
    US->>CP: remove(userId) 資格情報を先に削除
    US->>UR: delete
    US->>AS: revokeSessionsOf(userId)
    US->>PS: deleteByUser(userId)
    US->>FA: list して 割り当てに含まれるハウスから<br>save で userId を外す
    US->>AU: record DELETE before
  end
```

- パスワードは、ユーザーの記録・応答・変更履歴に含めない。ユーザーの記録と資格情報は、別々に書くため、途中で失敗しても、ログインできる状態や、残った資格情報で別のユーザーが作られる状態にならない順序で書く（作成は資格情報から、削除は資格情報から）
- 管理者が、登録・再設定で決めたパスワードは、一時のもの。本人が、最初のログインで、新しいパスワードを決めるまで、ほかの操作は拒否される（`PASSWORD_CHANGE_REQUIRED`。ADR-0020）。自分自身のパスワードの再設定は、自分で決めたものなので、強制しない
- パスワードを再設定すると、そのユーザーのセッションを失効する。ユーザーを削除すると、セッション・Web Push の購読・閲覧の割り当てを外す（削除後も通知が届き続けることを防ぐ）
- ログイン中の本人は、削除できない。ユーザー管理の権限を持つ最後の利用者を、権限のないロールへ変更することもできない（画面から回復できなくなるため）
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
    PG->>APP: ハウスの行の閲覧の割り当て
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

#### 9.12.3 取り込み設定（取り込み元・設備ごとの接続と認証情報）

```mermaid
sequenceDiagram
  autonumber
  participant PG as EquipmentPage
  participant APP as Hono アプリ
  participant IA as IngestionAdminService
  participant IS as IngestionSettings
  participant ER as EquipmentRepository
  participant EC as EquipmentConnections
  participant SEC as SecretPort
  participant AU as AuditService

  alt 取り込み元の更新 PUT /ingestion/settings
    APP->>IA: update(input, actor) 権限<br>ingestion:configure
    IA->>IS: listSources 現在の設定を取得
    IA->>IA: sourceId の存在と重複を確認<br>不正は VALIDATION_ERROR<br>isEnabled を変更<br>指定のない取り込み元は残す
    IA->>IS: saveSources
    IA->>AU: record UPDATE ingestion-settings<br>before と after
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

- 取り込みの設定は、取り込み元ごとの有効・無効だけ。接続（接続先・認証方式）と認証情報は、設備ごとに持つ（ADR-0026）。取得間隔と、ファイルのパスは、設備の項目（9.5）
- 設備ごとの接続は、設備の項目には持たず、取り込みの設定の保存先に持つ。設備の一覧は、ログインした利用者のだれもが読めるが、接続先は、取り込みを参照する権限が要るため
- 認証情報の値は、保管先（SecretPort）へ渡すだけで、応答・ログ・変更履歴・例外のメッセージに含めない。保管先のエラーは、値を含みうるため、引き継がない
- 認証情報の登録は、接続の保存が先に要る。保存済みの認証方式と同じ方式だけ登録できる
- 接続を削除しても、認証情報は削除しない。認証情報は、設備の削除のとき、ジョブ（9.5.1）が削除する
- 設備を削除すると、設備ごとの接続も削除する（9.5）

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

  PG->>UP: fetchDashboard を 10 秒ごと<br>タブが表示中のみ<br>表示に戻ったときと 手動の更新でもすぐ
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
