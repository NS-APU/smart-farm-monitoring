# テスト仕様書

目的: `tests/` 配下のすべてのテスト（E2E・単体・結合）について、対応するユースケース（UC）、テストの概要、テストの詳細（前提・操作・期待結果・同値分割と境界値の観点・使用するデータ）を示す。

この文書は、テストコードを読み込み、テスト名の一覧は機械的に抽出し（件数・ID）、検証内容は、コードを1件ずつ読んで書いた。テストコードに無い検証は書いていない。テスト名と実際の検証内容が食い違うものは、各節の「テスト名と検証内容の差」と、7章にまとめた。

> このファイルの本文（2〜10章）は、実行結果（成功・失敗の件数）を持たない。最終テスト（手順11。2026-10-12）の実測値（件数・カバレッジ・実行時間）は、1.2節と11章に示す。5.5節の既存の出力の記述は、手順11より前のもの。

## 1. 概要

### 1.1 目的と対象

- 目的: 収穫ロボット・スマートハウス向け稼働モニタリング基盤の、すべてのテストの仕様（何を、どの前提・操作で、何を期待して検証しているか）を、ユースケース（[use-cases.md](../docs/10_design/requirements/use-cases.md)）との対応つきで示す。
- 対象: `tests/` 配下のすべて。E2E（Playwright。`tests/e2e/UC-01〜UC-24` の25ファイル〔UC-15 が 2 ファイル〕と `scenario-*.ts` の11ファイル）、単体（Vitest。`tests/unit/`）、結合（Vitest。`tests/integration/`）。補助（`tests/e2e/support/`、`tests/support/`、`tests/unit/frontend/setup.ts`）と合成データ（`tests/fixtures/`）は、5章に示す。 負荷テスト（`tests/stress/`。4 ファイル・4 件。`pnpm test:stress`。`pnpm test` には含めない）は、9章に示す（件数の表には含めない）。画面の CSP の確認（`tests/csp/`。1 ファイル・3 件。`pnpm test:csp`。手元で実行。`pnpm test` には含めない）は、37章に示す（件数の表には含めない）。サーバーレス環境（評価環境）のスモークテスト・性能の実測（`tests/smoke/`。4 ファイル・8 件と、認証の `tests/smoke/auth/`。1 ファイル・2 件。`pnpm test:smoke`・`pnpm test:smoke:auth`。手動実行。`pnpm test` には含めない）は、13章に示す（件数の表には含めない）。
- 方針の出典: [test-policy.md](../docs/30_quality/test-policy.md)（種類と役割・配置・カバレッジ目標）、[dev_spec.md](../docs/10_design/functions/dev_spec.md) 5章（UC と画面・API・ジョブの対応）・6章（テスト構成）、[as-built.md](../docs/10_design/architecture/as-built.md) の「テストアーキテクチャ」。
- テストの種類の役割（test-policy.md・dev_spec.md 6.1）:

| 種類       | 対象                                                                                                 | 実行                                                                                    | 外部依存                         |
| ---------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------- |
| 単体テスト | 関数・クラス・画面コンポーネント単位のロジック。`tests/unit/{shared,backend,frontend}/`              | Vitest（`node` プロジェクトと `frontend`（jsdom）プロジェクト）                         | スタブ・メモリ・一時ディレクトリ |
| 結合テスト | Hono アプリ（`app.request`）、サービス + ローカルのアダプタ、Repository の契約。`tests/integration/` | Vitest（`node` プロジェクト）                                                           | 外部サービスはモック。時計は固定 |
| E2E テスト | ユースケースに沿った利用者の操作フロー。`tests/e2e/`                                                 | Playwright（chromium）。バックエンド（`APP_MODE=test`、メモリ上のデータ）と Vite を起動 | テスト環境一式（ローカル構成）   |

### 1.2 テストの件数（抽出した値。2026-11-10 の実測。`develop` の `3d7a67f`〔Issue #342 のマージ〕に、Issue #197 の PR 1 の変更を加えた状態）

抽出の方法: E2E は Playwright の `--list`（テストを実行せず、定義を列挙する。for ループで生成されるテストも、1件ずつ数える）。単体・結合は、Vitest の `list`（`it.each` の展開後の件数）。E2E の件数は、ファイル中の `test(` の記述数（470 か所）ではなく、ループによる展開を含む値。

| 種類                                       | ファイル数 | テスト件数 |
| ------------------------------------------ | ---------: | ---------: |
| E2E: UC ごと（`tests/e2e/UC-01〜UC-24`）   |         25 |        833 |
| E2E: シナリオ（`tests/e2e/scenario-*.ts`） |         11 |         46 |
| 単体: shared                               |         16 |        331 |
| 単体: backend/domain                       |         11 |        337 |
| 単体: backend/application                  |          13 |        133 |
| 単体: backend/presentation                 |          1 |          3 |
| 単体: backend/infrastructure               |         21 |        463 |
| 単体: backend/runtime                      |          3 |        136 |
| 単体: frontend                             |         36 |        656 |
| 単体: infra（`infra/test/`。IaC）          |          6 |        109 |
| 結合（`tests/integration/`）               |         57 |       1392 |
| 合計                                       |        200 |       4439 |

追記（2026-11-19。Issue #519）: 上の表（2026-11-10 の実測）のあとに、単体: tooling（`tests/unit/tooling/`。E2E の実行まわり。ポートのずらし・実行の設定・並列実行の引数の解析）1 ファイル・19 件を追加した（上の表の件数には含まない）。全 E2E は 943 件（2026-11-19 の実測。`pnpm test:e2e:parallel`〔2 インスタンス〕で、すべて成功）。

追記（2026-11-22。Issue #154 の PR 1）: 画面の用語の統一（69 章）で、単体（frontend）に 1 ファイル・4 件を追加した（`tests/unit/frontend/glossary-wording.test.ts` の 3 件、`entry-pages.test.tsx` の 1 件）。単体・結合は、3915 件 → 3919 件（`vitest list`）、frontend の単体は 789 件 → 793 件（41 → 42 ファイル）。E2E は 943 件のまま（件数の変更なし）。

追記（2026-11-22。Issue #156）: 評価しない設備を選んでいるときの案内（70 章）で、単体: frontend に 1 ファイル・8 件（`not-applicable-notice.test.tsx`）、E2E に 2 件（UC-02・UC-21）を追加した。`vitest list` は 3927 件（3919 + 8）、`playwright test --list` は 945 件。上の表の件数には含まない。

追記（2026-11-22。Issue #153）: 確認のダイアログの対象と影響（71 章）で、単体（frontend）に 1 ファイル・9 件を追加した（`tests/unit/frontend/confirm-dialog.test.tsx` の 4 件、`entry-pages.test.tsx` の 2 件、`status-codes-page.test.tsx` の 2 件、`users-page.test.tsx` の 1 件）。単体・結合は、3927 件 → 3936 件（`vitest list`。#154 の PR 1〔69 章〕と #156〔70 章〕のマージ後の値）、frontend の単体は 801 件 → 810 件（43 → 44 ファイル）。E2E は 943 件のまま（既存の 3 テストに、確認のダイアログの検証を追加。件数の変更なし）。

追記（2026-11-22。Issue #150 の PR 1）: 結果の通知の部品・SC-06-3（72 章）で、単体（frontend）に 1 ファイル・11 件を追加した（`tests/unit/frontend/result-notice.test.tsx` の 9 件、`entry-pages.test.tsx` の 2 件）。補助 `tests/support/scroll-into-view.ts` を追加した（テストではない）。単体・結合は、3936 件 → 3947 件（`vitest list`）、frontend の単体は 810 件 → 821 件（44 → 45 ファイル）。E2E は 945 件 → 946 件（`playwright test --list`。UC-06 に 1 件）。上の表の件数には含まない。

追記（2026-11-22。Issue #152 の PR 1）: 一覧の共通部品・設備の選択肢の種別・ハウスの指定の配下（73 章）で、単体（frontend）に 2 ファイル・25 件（`list-filter-parts.test.tsx` の 12 件、`list-filter-pages.test.tsx` の 13 件）、結合に 1 ファイル・4 件（`manual-entry-list-facility.test.ts`）と、既存の 1 件の追加（`management-api.test.ts` の設備の絞り込みにロボットの指定）を追加した。単体・結合は、3947 件 → 3977 件（`vitest list`）、frontend の単体は 821 件 → 846 件（45 → 47 ファイル）。E2E は 946 件 → 956 件（`playwright test --list`。UC-18 に 4 件・UC-16・UC-20・UC-22 に各 1 件・scenario-responsive-layout に 3 件）。上の表の件数には含まない。

追記（2026-11-22。Issue #155 の PR 1）: 画面名の統一・SC-09 の改名・現在地の強調（74 章）で、単体（frontend）に 14 件（`app-layout.test.tsx` の現在地の強調）、E2E に 1 件（`scenario-sidebar.ts`）を追加した。ファイルの追加はない。単体・結合は、3977 件 → 3991 件（`vitest list`）、frontend の単体は 846 件 → 860 件（47 ファイルのまま）。E2E は 956 件 → 957 件（`playwright test --list`）。上の表の件数には含まない。

追記（2026-11-22。Issue #154 の PR 2）: ヘルプヒントと凡例（75 章。SC-02-7・SC-09-2・SC-06-9 の一般項目）で、単体: shared に 1 ファイル・16 件（`help-dictionary.test.ts`）、単体（frontend）に 2 ファイル・27 件（`help-hint.test.tsx` の 15 件、`help-hint-pages.test.tsx` の 12 件）、E2E に 6 件（UC-01 に 3 件・UC-20 に 1 件・UC-06 に 2 件）を追加した。この PR での増分は +43 件（単体）・+6 件（E2E）で、全体の合計は、ほかの PR のマージ後にまとめて直す。上の表の件数には含まない。

追記（2026-11-22。Issue #165 の PR 1）: 判断基準の版つき更新（78 章）で、増分は、単体・結合が +19 件（結合 `management-api.test.ts` の +10 件、単体 frontend の `criteria-edit-page.test.tsx` の +5 件・`api-client.test.ts` の +4 件）、E2E が +2 件（`UC-19-edit-criteria.ts`）。ファイルの追加はない。上の表の件数には含まない。

追記（2026-11-23。Issue #157 の PR 2）: パスワード欄の共通部品・ログインの初期フォーカス（76 章）で、単体（frontend）に 1 ファイル・26 件（`password-input.test.tsx` の 17 件、`app.test.tsx` の 4 件、`change-password.test.tsx` の 3 件、`users-page.test.tsx` の 2 件）、E2E に 4 件（`UC-13-login-logout.ts` の 3 件、`UC-14-manage-users.ts` の 1 件）を追加した（増分のみ。全体の合計は、マージ後にまとめて直す）。

追記（2026-11-22。Issue #159 の PR 3）: Web Push の設定（iPhone・iPad の案内・購読が無効になったときの案内・テスト通知。77 章）で、単体・結合に 54 件（単体: backend/application に 1 ファイル 13 件〔`push-subscription-service.test.ts`〕と `push-payload.test.ts` の 1 件、backend/infrastructure に 7 件〔`web-push-notifier.test.ts` の 5 件、`adapters.test.ts` の 2 件〕、frontend に 22 件〔`push.test.tsx`〕。結合: 11 件〔`management-api.test.ts` の 8 件、`web-push-delivery.test.ts` の 3 件〕）、E2E に 9 件（`UC-23-configure-web-push.ts`）を追加した（+54 件・+9 件。ファイルの追加は、単体の 1 ファイル）。上の表の件数には含まない。

追記（2026-11-22。Issue #163 の PR 1）: 親のハウスの付け替えの確認（79 章。SC-10-7）で、単体（frontend）に 8 件（`equipment-page.test.tsx`）、E2E に 2 件（`UC-12-manage-equipment.ts`）を追加した。ファイルの追加はない。上の表の件数には含まない。この PR の増分だけを書く（合計は、マージ後にまとめて直す）。

追記（2026-11-22。Issue #164 の PR 1）: 連携の結果の語の統一・保留の説明（80 章）で、単体（frontend）に 2 件（`ingestion-page.test.tsx`）を追加した。ファイルの追加・E2E の件数の変更はない（E2E は、既存の 1 件〔UC-16 の E16-016〕に、連携の説明の検証を追加）。増分: 単体・結合 +2 件、E2E +0 件。上の表の件数には含まない。

追記（2026-11-23。Issue #164 の PR 2）: 失敗したファイルの表示（81 章。SC-11-6 の残り）で、単体（frontend）に 7 件（`ingestion-page.test.tsx` の 6 件、`facility-ingestion-view.test.tsx` の 1 件）、結合に 2 件（`facility-log-api.test.ts`）、E2E に 3 件（`UC-16-check-ingestion-status.ts`）を追加した。ファイルの追加はない。増分: 単体・結合 +9 件、E2E +3 件。上の表の件数には含まない。この PR の増分だけを書く（合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #460）: ログイン後の戻り先の検証と遷移の 1 か所化（82 章）で、単体（frontend）に 30 件（`app.test.tsx`。`safeNextPath` の表 25 件・遷移 5 件）、E2E に 7 件（`UC-13-login-logout.ts`）を追加した。ファイルの追加はない（増分のみ。全体の合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #157 の PR 1）: ログイン画面の文言（83 章。SC-01-1・01-2・01-3・01-5）で、単体・結合に 21 件（単体: frontend 13 件〔`app.test.tsx`〕・backend/infrastructure 5 件〔`adapters.test.ts` 2 件・`cognito-identity.test.ts` 3 件〕、結合 3 件〔`api.test.ts` 2 件・`cognito-wiring.test.ts` 1 件〕）、E2E に 3 件（`UC-13-login-logout.ts`）を追加した。ファイルの追加はない（増分のみ。全体の合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #158 の PR 1）: ダッシュボードの鮮度の表示（85 章。D-12・SC-02-6・SC-11-9）で、単体に 2 ファイル・17 件（単体: shared 1 ファイル 7 件〔`evaluation-schedule.test.ts`〕、単体: frontend 1 ファイル 10 件〔`dashboard-freshness.test.tsx`〕）、E2E に 2 件（`UC-01-view-dashboard.ts`）を追加した（増分のみ。全体の合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #160 の PR 1）: 観点の詳細の整理（84 章。SC-03-2・03-3・03-4・03-9）で、単体に 15 件（frontend 13 件〔`charts.test.tsx` 5 件・`viewpoint-pages.test.tsx` 8 件〕・shared 2 件〔`criteria-text.test.ts`〕）、E2E に 5 件（`UC-03-view-trend.ts` 4 件・`UC-02-view-viewpoint-detail.ts` 1 件）を追加した。ファイルの追加はない（増分のみ。全体の合計は、マージ後にまとめて直す）。
追記（2026-11-23。Issue #160 の PR 2）: ダッシュボードのカードの簡素化（判定の対象期間を分まで・満足度の期間は共通と違うときだけ満足度のカードに・詳細へのリンクを題名の 1 つに。SC-02-8）と、満足度の「不明」の案内文（SC-04-1）（86 章）で、単体（frontend）に 6 件（`viewpoint-pages.test.tsx` 5 件・`router-polling.test.tsx` 1 件）を追加した。E2E の追加はない（既存の `UC-01-view-dashboard.ts`・`UC-21-view-satisfaction.ts` の期待値を更新・補強。ファイルの追加もない。増分のみ。全体の合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #165 の PR 2）: 判断基準の編集の既定値の併記（87 章。SC-13-3）で、増分は、単体（frontend）が +7 件（`criteria-edit-page.test.tsx`）、E2E が +4 件（`UC-19-edit-criteria.ts`）。ファイルの追加はない（既存の `scenario-criteria-change.ts` と `UC-19-edit-criteria.ts` の期待値を更新・補強）。上の表の件数には含まない（全体の合計は、マージ後にまとめて直す）。
追記（2026-11-23。Issue #154 の PR 4）: 判断基準の版の表示の廃止・条件名の説明（SC-13-5）と、ステータスコードのカテゴリの凡例（SC-12-6）（88 章）で、増分は、単体（frontend）が +4 件（`criteria-edit-page.test.tsx` +2 件、`status-codes-page.test.tsx` +2 件。既存の 2 件〔「版」の表示の検査〕は、期待値を変更）、E2E が +2 件（`UC-17-manage-status-codes.ts` +1 件、`UC-19-edit-criteria.ts` +1 件。既存の E2E の期待値を変更）。ファイルの追加はない。上の表の件数には含まない（全体の合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #159 の PR 1）: 通知一覧の経過・回復日時・メモ（SC-05-1）と、種別名「状態の悪化」（SC-05-2）（89 章）で、増分は、単体（frontend）が +16 件（`notification-progress.test.tsx`〔新規ファイル〕。既存の `notifications-page.test.tsx` は、期待値を 1 か所変更）、E2E が +2 件（`UC-22-manage-notifications.ts`。既存の E2E・負荷テストの期待値を変更）。上の表の件数には含まない（全体の合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #159 の PR 2）: 通知から観点のドロワーへの遷移（SC-05-6）と、通知一覧の 10 秒の再取得での新着の扱い（SC-05-10）（90 章）で、増分は、単体（frontend）が +9 件（`notifications-polling.test.tsx`〔新規ファイル。6 件〕、`notifications-page.test.tsx`〔+3 件。既存の 2 件は、期待値を変更〕）、E2E が +2 件（`UC-22-manage-notifications.ts`。既存の E2E〔UC-05・UC-12・UC-22・`scenario-*`〕・負荷テストの期待値・操作を変更）。上の表の件数には含まない（全体の合計は、マージ後にまとめて直す）。

追記（2026-11-23。Issue #159 の追加）: Web Push の通知の見出しを「状態の悪化」に変更（91 章）。増分は、0 件（単体 3 ファイル〔`push-payload.test.ts`・`web-push-notifier.test.ts`・`web-push-library-sender.test.ts`〕の期待値を変更。テストの追加・削除なし）。上の表の件数には含まない。

追記（2026-11-23。Issue #154 の追加）: 観点の詳細（SC-03）・満足度の詳細（SC-04）の判断基準の「版」の表示の廃止（92 章）。増分は、0 件（単体 `viewpoint-pages.test.tsx` の 2 件、E2E `UC-19-edit-criteria.ts`・`scenario-criteria-change.ts` の期待値を変更。テストの追加・削除なし）。上の表の件数には含まない。

追記（2026-11-23。Issue #150 の PR 2）: 入力データの修正のダイアログ化（SC-07-2）と、修正・削除の後の評価の更新の表示（D-27。削除の応答 204 → 200）（93 章）。増分は、単体（frontend）+8 件（`entry-pages.test.tsx`。9 件を追加し、既存の 1 件〔修正のキャンセル〕は、同じ検証を含む新しい 1 件に置き換えた）、結合 +1 件（`manual-entry-deferred-evaluation.test.ts`）、E2E +2 件（UC-18）。既存の複数のテストの期待値を変えた（93.2）。ファイルの追加はない。上の表の件数には含まない。

追記（2026-11-23。Issue #155 の PR 3）: 変更履歴への導線（SC-07-10・SC-09-5・SC-13-6。SC-08-4）と、変更履歴の API の対象の ID の条件（94 章）。増分は、単体（frontend）+23 件（新規ファイル `history-links.test.tsx`・1 ファイル）、結合 +6 件（`management-api.test.ts` に 5 件、`api-hardening.test.ts` に 1 件。既存の 2 件〔`repository-contract.test.ts`・`dynamodb-adapter.test.ts`〕に、対象の ID の検査を追記）、E2E +4 件（UC-18 に 2 件、UC-19 に 1 件、UC-20 に 1 件）。既存のテスト 1 件の期待値を、承認済みの仕様変更に合わせて変えた（UC-20 の取得元のセル。94.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-23。Issue #154 の PR 3）: 入力者・変更者の表示名（SC-07-7。「ユーザー名（ID）」。API の応答に表示名の項目を追加。DB の変更なし）（95 章）。増分は、単体（frontend）+7 件（新規ファイル `user-label.test.ts` の 4 件・1 ファイル、`entry-pages.test.tsx` に 2 件、`criteria-edit-page.test.tsx` に 1 件）、結合 +16 件（新規ファイル `user-display-names.test.ts`・1 ファイル）、E2E +1 件（UC-18）。既存のテスト（単体 1 件・E2E の 7 ファイル）の期待値を、承認済みの仕様変更に合わせて変えた（95.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #155 の PR 2）: 観点まわりの導線（SC-03-6 の前の観点・次の観点、SC-04-4 の満足度の表の観点名のリンク、SC-02-10 の「対応の結果を記録する」と、データ入力の設備の初期値〔リンクで明示した設備を、直前に入力した設備より優先〕）（96 章）。増分は、単体（frontend）+17 件（`viewpoint-pages.test.tsx` に 6 件、`viewpoint-drawer.test.tsx` に 6 件、`entry-pages.test.tsx` に 5 件。ファイルの追加はない）、E2E +6 件（`scenario-viewpoint-drawer.ts` に 2 件、UC-06 に 3 件、UC-21 に 1 件）。既存のテストの期待値の変更はない（96.2）。上の表の件数には含まない。

追記（2026-11-24。Issue #152 の PR 2）: 計測データ（SC-09）の「問題あり（欠損・遅延・不正を含む）」の絞り込み（SC-09-3。API の `problemOnly`。期間〔31 日以内〕必須。選んでいる間は自動で更新しない）（97 章）。増分は、単体（共有）+3 件（`observation-list-period.test.ts`）、単体（frontend）+15 件（新規ファイル `observations-problem-filter.test.tsx`・1 ファイル）、結合 +9 件（`viewpoint-queries.test.ts` に 4 件、`observation-measurements.test.ts` に 4 件、`dynamodb-adapter.test.ts` に 1 件。`repository-contract.test.ts` に、実装ごとに実行される契約テストを 1 件追加〔3 実装で 3 実行。ローカルのメモリ・ローカルのファイル・DynamoDB〕）、E2E +5 件（UC-20）。既存のテストの期待値の変更はない（97.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #158 の PR 2a）: 未登録のコード値の記録・取り込みへの組み込み・API（SC-12-5 の前半。`GET /status-codes/unregistered`。画面は PR 2b）（98 章）。増分は、単体（backend）+33 件（新規ファイル `unregistered-status-code.test.ts`・1 ファイル）、結合 +33 件（新規ファイル `unregistered-status-codes.test.ts` の 17 件・1 ファイル、`repository-contract.test.ts` に契約テスト 5 件〔3 実装で 15 実行。ローカルのメモリ・ローカルのファイル・DynamoDB〕、`demo-data-cli.test.ts` に 1 件）、E2E +2 件（UC-17）。既存のテスト 2 件（結合）を、承認済みの仕様変更〔ルートの追加・依存の追加〕に合わせて変えた（98.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #158 の PR 2b）: ステータスコード（SC-12）の「未登録のコード値」の一覧（SC-12-5 の後半。管理者のみ。自動では更新しない。登録のダイアログへの導線。登録できない形式の行は、登録のボタンを出さない）（99 章）。増分は、単体（frontend）+9 件（`status-codes-page.test.tsx`）、E2E +3 件（UC-17）。既存のテストの期待値の変更・削除・スキップはない（テストの補助 `management-frontend.ts` に、既定のルートを 1 つ足した。99.2）。上の表の件数には含まない。

追記（2026-11-24。Issue #561）: 評価（JB-02）の、状態の変化の通知・連携・記録の失敗と再試行（100 章）。状態の変化の記録を、通知・連携のあとに行う（失敗したら記録せず、次の評価で再試行する。記録の前に済んだ通知・連携は、重複しうる）。評価の失敗のログに設備・観点・段階を残し、「評価を実行しました」に変化・通知の件数を入れる。増分は、結合 +7 件（`evaluation-retry.test.ts`）。既存のテストの期待値の変更・削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #227）: 合計の 5 項目（収穫数・稼働時間・待機時間・収穫稼働時間・走行停止時間）の集計を、累積の値の増分の合計にする（D-26。101 章）。期間の値は、期間内の増分の合計（期間の直前の値を基準にし、値が減ったらリセット）。増分は、単体 +24 件（`measures.test.ts` +15・`series.test.ts` +4・`domain-rules.test.ts` +2・`seeded-data.test.ts` +3）、結合 +11 件（`repository-contract.test.ts` +3 件 × 3 実装〔メモリ・ファイル永続化・DynamoDB〕= +9、`demo-feed.test.ts` +2）。既存のテストの期待値・データの変更は 4 件（`measures.test.ts` の 2 件・`seeded-data.test.ts` の 1 件・E2E の `UC-03-view-trend.ts` の 1 件。承認済みの仕様変更〔D-26〕による。101.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #228）: 合計（累積）の項目で、自動取り込みを優先する（D-26。102 章）。評価の期間に、同じ設備・項目の自動の値があれば、自動だけを使い、手動入力は使わない（自動がなければ、手動だけ）。手動入力が評価に使われるかを取り出す純粋関数を追加した（画面・API は #162）。増分は、単体 +38 件（`measures.test.ts` +18・`manual-usage.test.ts` +16〔新規ファイル〕・`series.test.ts` +3・`domain-rules.test.ts` +1）、結合 +2 件（`evaluation-notification.test.ts`）、E2E +3 件（`UC-07-input-missing-data.ts`）。既存のテストの期待値の変更は 2 件（`measures.test.ts`。承認済みの仕様変更〔D-26〕による。102.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #162 の PR 1）: 保存時の表示（SC-06-5。D-26）。手動入力の保存・修正の応答に、項目ごとの「評価に使われるか」（`usage`）を加え、画面の保存結果のパネル（データ入力〔SC-06〕と入力済みデータ〔SC-07〕の修正の、同じ部品）に、評価に使われない項目を一覧する。合計の 5 項目の入力欄に、値の意味（今日これまでの累計）のヘルプヒントを付けた（SC-06-9 のうち D-26 の分）（103 章）。増分は、単体・結合 +38 件（`manual-entry-usage.test.ts` +20〔新規ファイル。`sync`・`deferred` の 2 設定 × 10 件〕・`repository-contract.test.ts` +3〔1 件 × 3 実装〕・`entry-pages.test.tsx` +8・`help-hint-pages.test.tsx` +6・`help-dictionary.test.ts` +1）、E2E +2 件（`UC-07-input-missing-data.ts` +1・`UC-18-manage-entries.ts` +1。UC-07 の既存の 3 件に、確認を追加）。既存のテストの期待値の変更は 1 件（`help-dictionary.test.ts`。承認済みの仕様変更〔D-26〕による。103.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #162 の PR 2）: 計測データの一覧（SC-09-4。D-26）の「評価に使われていません」の印。一覧の API（`GET /observations`・`GET /observations/measurements`）に、クエリ `includeUsage=true` のときだけ、合計の項目の手動入力の行ごとの `usage` を付け、画面（SC-09。計測ごと・項目ごとの両方）に、評価に使われない手動入力の行へ、「評価に使われていません」（一部の評価の期間だけなら「一部の評価に使われていません」）のタグと、理由のヘルプヒントを付けた（104 章）。増分は、単体・結合 +19 件（`observation-usage.test.ts` +13〔新規ファイル〕・`observations-usage-tag.test.tsx` +6〔新規ファイル〕）、E2E +1 件（`UC-20-view-observations.ts`）。既存のテストの期待値の変更・削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #404）: 設備・ステータスコード・判断基準の登録・修正・削除の応答の前の評価（ADR-0014 の対象の拡張。105 章）。AWS（`EVALUATION_ON_WRITE=deferred`）では、全設備の評価（`evaluateAll`）を実行せず、定期の評価（JB-02）に任せる。応答に評価の状態（`evaluation`）を加え（削除は 204 から 200 `{ evaluation }`）、画面の保存後のメッセージは、`DEFERRED` のとき、定期の評価で行われる旨を示す（判断基準は、「現在の評価を更新しました」と言い切らない）。増分は、単体・結合 +17 件（結合 `management-deferred-evaluation.test.ts` +5〔新規ファイル〕・単体 frontend `management-deferred-evaluation.test.tsx` +12〔新規ファイル〕）。既存のテストの期待値の変更は、結合 7 件（`management-api.test.ts` の削除の応答 3 件・`equipment-connection-api.test.ts` の削除の応答 2 件・`unregistered-status-codes.test.ts` の削除の応答 2 件が 204 → 200）と、単体 frontend 2 件（削除の応答の模擬を、204 から 200 の本文つきに変えた。`equipment-page.test.tsx`・`status-codes-page.test.tsx`）。承認済みの仕様変更〔API の応答の変更〕による。105.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #212 の PR 1）: 評価の単位（設備ごとに評価し、ハウスの結果は、配下の設備の最も悪い結果。D-19。106 章）。増分は、単体 +9 件（backend/domain の `worst-result.test.ts`。新規ファイル）・結合 +13 件（`evaluation-per-equipment.test.ts`。新規ファイル）・E2E +1 件（UC-01）。既存のテストの期待値の変更は、結合 1 件（`runtime-resilience.test.ts` の、評価の失敗のログの順。評価の順を、ロボット・センサー → ハウスにしたため）と、結合 1 件のテスト名の変更（`evaluation-notification.test.ts`。期待値は変えていない）。承認済みの仕様変更〔D-19〕による。106.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #212 の PR 2）: 通知の単位（設備。ハウスの集約の結果は通知しない。D-19 の論点 3。107 章）。増分は、単体 +1 件（backend/domain の `domain-rules.test.ts`）・結合 +6 件（`evaluation-per-equipment.test.ts`）・E2E +1 件（UC-10）。既存のテストの期待値の変更は、結合 23 件（`evaluation-per-equipment.test.ts` 1・`evaluation-notification.test.ts` 18・`api.test.ts` 4。ハウスの通知がなくなり、通知の件数が減ったため）と、E2E 44 件（UC-05 2・UC-06 1・UC-07 2・UC-10 20・UC-22 16・UC-23 1・シナリオ 2。テストの定義の数。通知の件数・対象の行。107.2）。承認済みの仕様変更〔D-19 の論点 3〕による。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-24。Issue #165 の PR 3）: 判断基準の影響の確認（影響のプレビュー。SC-13-2。D-24。108 章）。増分は、単体・結合 +54 件（backend/domain の `rejudge.test.ts` 14・結合の `criteria-preview.test.ts` 15・frontend の `criteria-impact-preview.test.tsx` 11・backend/domain の `scope-evaluator-equivalence.test.ts` 10・結合の `evaluation-shared-reads.test.ts` 4。いずれも新規ファイル。後ろの 2 つは、負荷テストの同時の保存の応答時間の改善〔評価の高速化・読み取りの共有。108.4〕）・E2E +7 件（UC-19）。既存のテストの期待値の変更は、結合 1 件（`api.test.ts` のルート一覧。ルート数 57 → 58。API の追加による。108.2）。承認済みの仕様変更〔SC-13-2〕による。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-25。Issue #190）: 変更履歴（SC-08）の変更点の印（変更・追加・なし。SC-08-5。109 章）。増分は、単体 +40 件（frontend の `audit-diff.test.ts` 21・`history-diff-marks.test.tsx` 17・`design-tokens.test.ts` 2〔ライト・ダークの各 1〕。前 2 つは新規ファイル）・E2E +6 件（UC-18。広い幅・タブレット幅・スマートフォン幅の各 2 件）。既存のテストの期待値の変更は、単体 1 件（`entry-pages.test.tsx` の「手動入力の履歴は、項目の値のほかに…」。備考が空になった項目を「なし」の印で示す。承認済みの仕様変更〔SC-08-5〕による）と、E2E 1 件のロケーターの変更（UC-18 の「手動入力以外の変更…内容を開いて確認できる」。内容が、項目ごとの区切りに分かれたため。期待値は同じ。109.2）。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-25。Issue #300・#302）: 環境センサーのデータ定義（確定。専用文書 `docs/10_design/data/environment-sensor-data-definition.md`。形式定義 `environment-sensor-json` を、状態「確定」・版 1.0.0 に）と、ファイルの構造の変更（設備の識別子・記録の配列を持たない、その時点のスナップショット 1 つ。設備は、設備ごとのファイルのパス〔1 設備 = 1 ファイル〕で決める。環境センサーのファイルの項目名は短い名前。ロボットは `robot-json@0.3.0`）（110 章）。増分は、単体・結合 +35 件（4751 件 → 4786 件。新規ファイル 1: `tests/unit/backend/infrastructure/environment-sensor-data-definition.test.ts`〔31 件〕）・E2E +0 件（置き換えのみ）。既存のテストの期待値・構造の変更は、110.2。削除した取り込みの規則のテスト（削除済みの設備の識別子の集計・未登録の識別子・1 つのファイルの複数の記録・700 記録の分割の取り込み）は、新しい構造に合わせて置き換えた（110.2）。スキップはない。上の表の件数には含まない。

追記（2026-11-25。Issue #299・#301）: 収穫ロボットのデータ定義（確定。専用文書 `docs/10_design/data/robot-data-definition.md`。形式定義 `robot-json` を、状態「確定」・版 1.0.0 に。項目・構造・値の範囲は変えない。時間の単位は「時間」〔小数〕。累積の値の扱い・ステータスコードを明記）（111 章）。増分は、単体・結合 +74 件（4786 件 → 4860 件。新規ファイル 2: `tests/unit/backend/infrastructure/robot-data-definition.test.ts`〔43 件〕・`tests/unit/shared/manual-input-items-definition.test.ts`〔26 件。手動入力の項目の確定。データ辞書 5.2 と項目のカタログの一致〕。結合は `ingestion.test.ts` に +5 件）・E2E +0 件（期待値の更新のみ）。既存のテストの期待値の変更は、111.2（版の表記 `robot-json@0.3.0(PROVISIONAL)` → `robot-json@1.0.0(CONFIRMED)`・状態「仮決め」→「確定」）。削除・スキップはない。上の表の件数には含まない。
追記（2026-11-25。Issue #298 の PR 1）: 自前のファイルサーバー（S3 + Lambda の Function URL。ロボットが PUT で置き、取り込みが Bearer の GET・HEAD で読む。ADR-0027）のハンドラ・S3 の保管先のアダプタ（112 章）。増分は、単体・結合 +36 件（4860 件 → 4896 件。新規ファイル 4: `tests/unit/backend/application/hosted-file-server.test.ts`〔20 件〕・`tests/unit/backend/infrastructure/s3-hosted-file-store.test.ts`〔4 件〕・`tests/unit/backend/runtime/hosted-file-server-lambda.test.ts`〔6 件〕・`tests/integration/hosted-file-server.test.ts`〔5 件〕。IaC の `infra/test/bundle-lambda.test.ts` に +1 件）・E2E +0 件。既存のテストの期待値の変更・削除・スキップは、ない。上の表の件数には含まない。
追記（2026-11-25。Issue #298 の PR 2）: 自前のファイルサーバーの IaC（独立したスタック `SfmFileServer`・`SfmProductionFileServer`。S3・Lambda・Function URL・最小の権限・同時実行数の上限。ADR-0027）（113 章）。増分は、単体・結合・IaC +15 件（4896 件 → 4911 件。新規ファイル 1: `infra/test/file-server-stack.test.ts`〔12 件〕。`infra/test/apps.test.ts` +2 件・`infra/test/config.test.ts` +1 件）・E2E +0 件。既存のテストの期待値の変更は、113.2（スタックの一覧に、ファイルサーバーのスタックが加わる。承認済みの仕様変更）。削除・スキップはない。上の表の件数には含まない。
追記（2026-11-25。Issue #565）: ブラウザから、設備ごとの取り込み用のファイルを置く機能（SC-11 の設備の行の「ファイルを置く」。検査と置く API・保管先〔S3〕・API の Lambda への `s3:PutObject` だけの IaC・ダイアログ。ADR-0027）（114 章）。増分は、単体・結合・IaC +66 件（4911 件 → 4977 件。新規ファイル 3: `tests/integration/ingestion-source-file.test.ts`〔16 件〕・`tests/unit/frontend/source-file-dialog.test.tsx`〔29 件〕・`tests/unit/backend/infrastructure/memory-hosted-file-store.test.ts`〔3 件〕。`infra/test/evaluation-stack.test.ts` +4 件・`infra/test/apps.test.ts` +1 件・`tests/unit/frontend/api-client.test.ts` +1 件・`s3-hosted-file-store.test.ts` +2 件・`hosted-file-server.test.ts` +2 件・`hosted-file-server-lambda.test.ts` +1 件・`tests/unit/backend/runtime/config.test.ts` +1 件。全ルートの認可のテスト〔`tests/integration/api.test.ts`〕は、ルートが 2 つ増え、ルートごとに 3 件で +6 件）・E2E +8 件（833 件 → 841 件。新規ファイル 1: `tests/e2e/UC-15-place-source-file.ts`）。既存のテストの期待値の変更は、114.2（ルートの総数 58 → 60。承認済みの仕様追加）。削除・スキップはない。上の表の件数には含まない。
追記（2026-11-25。Issue #375）: 一日を通して変化するデータを `PUT` で置くシミュレーション（`pnpm simulate`。標準シナリオ・倍速・再開・本番へ置けない制限）と、ローカルのファイルサーバー（`pnpm dev:file-server`）（115 章）。増分は、単体・結合 +108 件（4977 件 → 5085 件。231 ファイル。新規ファイル 5: `tests/unit/backend/application/simulation-scenario.test.ts`〔26 件〕・`simulation-simulator.test.ts`〔18 件〕・`tests/unit/backend/runtime/simulate-cli.test.ts`〔55 件〕・`tests/integration/dev-file-server.test.ts`〔8 件〕・`simulation-day-flow.test.ts`〔1 件〕）・E2E +0 件（画面の変更なし）。既存のテストの期待値の変更は、ない。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-26。Issue #230）: 取り込みログ・連携ログ・送信済みの連携項目の 90 日の期限（TTL）（116 章）。増分は、単体・結合 +13 件（5085 件 → 5098 件。233 ファイル。新規ファイル 2: `tests/unit/backend/infrastructure/log-retention.test.ts`〔8 件〕・`tests/integration/log-retention.test.ts`〔1 件〕。既存ファイルへの追加: `tests/integration/dynamodb-adapter.test.ts` +3 件・`tests/unit/frontend/ingestion-page.test.tsx` +1 件）・E2E +0 件。既存のテストの期待値の変更は、ない。削除・スキップはない。上の表の件数には含まない。

追記（2026-11-26。Issue #229）: 設備の削除で、配下の設備とデータも削除する（非同期のジョブ JB-05・再登録・確認の UI・移行コマンド。D-28）（117 章）。増分は、単体・結合 +60 件（5085 件 → 5145 件。235 ファイル。#230 の +13 件と合わせると、5158 件・237 ファイル。新規ファイル 4: `tests/integration/equipment-data-purge-contract.test.ts`〔27 件。3 実装〕・`equipment-deletion-api.test.ts`〔8 件〕・`migrate-deleted-equipment-cli.test.ts`〔4 件〕・`tests/unit/backend/application/equipment-deletion-service.test.ts`〔6 件〕。既存ファイルへの追加・差し替えは、合計 +15 件〔秘密情報の削除 +6・確認ダイアログの名前入力 +4・設備管理ページの削除中の表示 +2 など〕）・E2E +0 件（UC-12 の 3 件を、新しい仕様に合わせて差し替え）。承認済みの仕様変更（D-28）により、既存のテストの期待値を変えた（117.2）。削除・スキップはない。上の表の件数には含まない。

内訳（2026-11-12 の実測。Issue #318・#115・#330・#331・#332・#127・#102・#197〔PR 1〜3〕・#198・#201〔PR 1〜3〕・#202・#231・#200・#192〔PR 1・2〕・#177〔PR 1〜3〕・#326・#351・#352・#353・#354・#355・#356・#357・#358・#359・#360・#361〜#366・#367〔PR A・PR B〕・#344〔PR 1・PR 2a・PR 2b・PR 3a・PR 3b。PR 2b は、件数を変えない。PR 3a は、削除。PR 3b は、MOCK の削除と、未設定の取り込み元・`dev:demo-feed` の追加〕。#326 の分〔単体 6 件・E2E 4 件〕・#351 の分〔単体 5 件〕・#352 の分〔単体 39 件・E2E 15 件〕・#353 の分〔単体 正味 9 件・E2E 6 件〕・#354 の分〔単体 正味 7 件・E2E 11 件〕・#355・#356 の分〔単体 11 件・E2E 9 件〕・#357 の分〔単体 15 件・E2E 15 件〕・#358〜#360 の分〔単体・結合 63 件・E2E 15 件〕・#361〜#366 の分〔単体・結合 103 件・E2E 20 件〕は 2026-11-17 までに、#344 の PR 1 の分〔単体・結合 35 件〕・PR 2a の分〔単体・結合 13 件〕は 2026-11-18 に加算し、PR 3a の分〔単体・結合 −44 件。S3 の廃止に伴う削除〕は 2026-11-18 に差し引き、PR 3b の分〔単体・結合 +7 件・E2E −1 件。66 章〕は 2026-11-18 に加算し、#367 の PR A の分〔単体・結合 +171 件・E2E +19 件。67 章〕・PR B の分〔単体・結合 −27 件・E2E −4 件。68 章〕は 2026-11-19 に加算・差し引き、frontend の単体テストの全件〔41 ファイル・789 件成功〕と、E2E の `--list`〔943 件〕、`vitest list`〔3896 件〕で確認した。単体・結合の全件〔DynamoDB Local が必要〕は、CI で確認する）: E2E 943 件（UC ごと 855 件・25 ファイル、シナリオ 88 件・15 ファイル。`playwright test --list` の件数）、単体・結合 3896 件・163 ファイル（`vitest list` の件数。`it.each` の展開後。IaC のテスト 101 件・6 ファイルを含む）。実測（`pnpm test:unit`。`--maxWorkers=3`。DynamoDB Local あり。手元〔Windows〕）は、161 ファイル・3483 件成功・2 件スキップ（Windows では実行しないファイル権限のテスト）で、カバレッジは、Statements 99.17%・Branches 95.4%・Functions 99.31%・Lines 99.15%（一覧の件数は、スキップを含めない値で、実測の成功の件数と一致した）。E2E・負荷テストは、CI（Linux。`ci:full`）で確認する（2026-11-09 の PR #327 の CI では全件成功。この変更〔#197〕の CI の結果は、PR に記載）。負荷テスト（`pnpm test:stress`）は 4 ファイル・4 件（9章）、スモークテスト（`pnpm test:smoke`）は 3 ファイル・5 件、認証のスモークテスト（`pnpm test:smoke:auth`）は 1 ファイル・2 件（13章）で、いずれも、上の件数に含めない。Sprint 3 以降の変更・追加は、14〜61 章に記録している（1.4 に索引。追加したテストの ID は、仮の ID）。
以下は、過去の時点の実測値の経緯（現在の件数は、上の表と内訳）。この件数（以下の段落の値）は、Sprint 2 のサーバーレス化の実装（Issue #71〜#79・#123 など）を含む（Sprint1 の取り込み（Issue #30〜#39・#60・#62）以降の変更は、12 章）。以下は、Sprint1 の取り込み時点までの経緯。最終テスト（手順11。2026-10-12）の実測値（単体・結合 1511 件）から、層ごとのファイルの分割と、テストの追加（表示名のテスト 1 件、許容時間の倍率の単体テスト 14 件、トークンの更新の重なりのテスト 1 件、IaC のテスト 35 件）で変わった（12章）。参考として、最終テスト（手順11。2026-10-12）の実測値（`pnpm test` は、単体・結合 1511 件成功・2 件スキップ、E2E 764 件成功。カバレッジ: 行 99.39%・分岐 96.03%・関数 99.79%・文 99.41%）。負荷テスト（`pnpm test:stress`）は、4 件（443 操作。9章）で、上の件数に含めない。

取り込み後の実測値（Issue #38 の取り込み時に、コミット済みの内容を、一時ディレクトリに展開して、実行した。単体・結合は、Issue #71 で更新した）: `pnpm test:unit`（カバレッジの閾値つき）は、65 ファイル・1564 件（成功 1562・スキップ 2）で成功（Issue #39 の PR #58 で、許容時間の倍率の単体テスト 14 件を加え、Issue #60 の PR #61 で、トークンの更新の重なりのテスト 1 件を加え、Issue #71・#87 で、IaC のテスト 35 件を加えた後の値）。カバレッジは、行 99.40%・分岐 96.12%・関数 99.80%・文 99.42%（すべて閾値 95% 以上）。`pnpm test:e2e` は 764 件すべて成功（43.6 分）。`pnpm test:stress` は 4 件成功（443 操作・NG 0。応答時間は、実行環境で異なる）。

Sprint 2 の実装後の実測値（2026-10-21。`develop` の 21098db。手元（Windows）: 単体・結合。E2E・負荷テストは、GitHub Actions（Linux。PR #124）。詳細は commands.md の「実行結果」）: `pnpm test:unit`（カバレッジの閾値つき）は、85 ファイル・1901 件（成功 1899・スキップ 2）で成功（約 123 秒）。カバレッジは、行 99.46%・分岐 95.69%・関数 99.83%・文 99.47%（すべて閾値 95% 以上）。CI（Linux）は、1901 件すべて成功。`pnpm test:e2e` は、764 件すべて成功（CI。22.7 分）。`pnpm test:stress` は、4 件成功（CI。1.7 分）。サーバーレス環境（AWS）の実測（`pnpm test:smoke`）は、13 章。

E2E のファイル別の件数（2026-11-10 の実測。Issue #318・#115）:

| UC           | テストファイル                                               | 件数 | shot() の呼び出し箇所 | 画面の幅の変更（setViewportSize の箇所） |
| ------------ | ----------------------------------------------------- | ---: | --------------------: | ---------------------------------------: |
| UC-01        | `tests/e2e/UC-01-view-dashboard.ts`                   |   33 |                    17 |                                        1 |
| UC-02        | `tests/e2e/UC-02-view-viewpoint-detail.ts`            |   78 |                    17 |                                        2 |
| UC-03        | `tests/e2e/UC-03-view-trend.ts`                       |   23 |                    11 |                                        2 |
| UC-04        | `tests/e2e/UC-04-view-recommended-action.ts`          |   20 |                     5 |                                        0 |
| UC-05        | `tests/e2e/UC-05-check-alert.ts`                      |    7 |                     6 |                                        0 |
| UC-06        | `tests/e2e/UC-06-record-recovery.ts`                  |   31 |                     5 |                                        0 |
| UC-07        | `tests/e2e/UC-07-input-missing-data.ts`               |   43 |                     6 |                                        1 |
| UC-08        | `tests/e2e/UC-08-import-robot-data.ts`                |   22 |                     4 |                                        0 |
| UC-09        | `tests/e2e/UC-09-import-sensor-data.ts`               |   27 |                     4 |                                        0 |
| UC-10        | `tests/e2e/UC-10-detect-and-notify.ts`                |   46 |                    10 |                                        0 |
| UC-11        | `tests/e2e/UC-11-federate-data.ts`                    |   14 |                     4 |                                        0 |
| UC-12        | `tests/e2e/UC-12-manage-equipment.ts`                 |   32 |                    10 |                                        0 |
| UC-13        | `tests/e2e/UC-13-login-logout.ts`                     |   37 |                     8 |                                        2 |
| UC-14        | `tests/e2e/UC-14-manage-users.ts`                     |   35 |                    13 |                                        2 |
| UC-15        | `tests/e2e/UC-15-configure-file-server-connection.ts` |   12 |                     3 |                                        0 |
| UC-15        | `tests/e2e/UC-15-configure-ingestion.ts`              |   33 |                     5 |                                        0 |
| UC-16        | `tests/e2e/UC-16-check-ingestion-status.ts`           |   21 |                     6 |                                        0 |
| UC-17        | `tests/e2e/UC-17-manage-status-codes.ts`              |   30 |                     9 |                                        0 |
| UC-18        | `tests/e2e/UC-18-manage-entries.ts`                   |   52 |                    11 |                                        3 |
| UC-19        | `tests/e2e/UC-19-edit-criteria.ts`                    |   43 |                    11 |                                        2 |
| UC-20        | `tests/e2e/UC-20-view-observations.ts`                |   41 |                     6 |                                        2 |
| UC-21        | `tests/e2e/UC-21-view-satisfaction.ts`                |   33 |                     4 |                                        1 |
| UC-22        | `tests/e2e/UC-22-manage-notifications.ts`             |   41 |                     8 |                                        2 |
| UC-23        | `tests/e2e/UC-23-configure-web-push.ts`               |   31 |                    10 |                                        1 |
| UC-24        | `tests/e2e/UC-24-notify-ingestion-failure.ts`         |   20 |                     6 |                                        2 |
| （シナリオ）       | `tests/e2e/scenario-configuration-changes.ts`         |    1 |                     4 |                                        0 |
| （シナリオ）       | `tests/e2e/scenario-criteria-change.ts`               |    1 |                     5 |                                        0 |
| （シナリオ）       | `tests/e2e/scenario-manual-entry-sharing.ts`          |    1 |                     5 |                                        0 |
| （シナリオ）       | `tests/e2e/scenario-outage-recovery.ts`               |    1 |                     4 |                                        0 |
| （シナリオ）       | `tests/e2e/scenario-responsive-layout.ts`             |    4 |                     2 |                                        2 |
| （シナリオ）       | `tests/e2e/scenario-scheduled-ingestion.ts`           |    1 |                     4 |                                        0 |
| （シナリオ）       | `tests/e2e/scenario-user-onboarding.ts`               |    1 |                     5 |                                        0 |

「shot() の呼び出し箇所」は、`await shot(` の記述の数（ループの中の呼び出しは、1か所と数える。実行時の撮影枚数ではない）。

単体・結合のファイル別の件数は、4章の各ファイルの節の冒頭に示す。

### 1.3 読み方

- **ID**: この文書の中でテストを指す番号。テスト名は、コードの名称のとおり。
  - `E{NN}-{連番3桁}`: `tests/e2e/UC-NN-*.ts` のテスト（例: `E05-003`）。連番は、ファイル内の定義順（Playwright の一覧の順。for ループで生成されるテストは、展開した順）。
  - `ES-01`〜`ES-06`: `scenario-*.ts` のテスト（ファイル名の昇順。ES-01 = `scenario-configuration-changes.ts`、ES-02 = `scenario-criteria-change.ts`、ES-03 = `scenario-manual-entry-sharing.ts`、ES-04 = `scenario-outage-recovery.ts`、ES-05 = `scenario-scheduled-ingestion.ts`、ES-06 = `scenario-user-onboarding.ts`）。
  - `U-{ファイル名}-{連番3桁}`: 単体テスト（例: `U-grading-001`）。`I-{ファイル名}-{連番3桁}`: 結合テスト（例: `I-api-014`）。ファイル名は、`.test.ts(x)` を除いた名前。連番は、Vitest の一覧の順（定義順。`it.each` は展開後）。
- **UC の節（2章）の構成**: 関連する要求（use-cases.md の記載）→ 対応するテストファイル → テストの概要（そのUCで何を検証しているか。基本フロー・代替フロー・バリエーションとの対応）→ テスト詳細（describe のグループごとに、テスト名・検証内容・前提・操作・期待結果・観点・データ）→ テスト名と検証内容の差 → 読み切れなかった範囲。
- **「観点」の欄**: 同値分割・境界値の観点（有効・無効・境界のどれか）。特に観点がないものは「通常ケース」など。
- **「レイアウトの検査あり」**: そのテストが `shot()` を呼び、撮影の前に `expectCleanLayout` が実行される（5.1節）。`shot:` の後の名前は、`shot()` の第3引数（スクリーンショットのファイル名）。
- **表にまとめたケース**: 幅 1280・768・375px の検査や、境界値の表形式のケースなど、同じパターンの繰り返しは、表にまとめている。表の1行が、1つの ID（1テスト）に対応する。
- **単体・結合（4章）**: テストファイルごとに、対象のコード・概要・関連する UC・テスト詳細（ID・テスト名・検証内容）。
- **事実のみ**: テストコードに無い検証は書いていない。テスト名と検証内容の食い違いは、各節の末尾と7章に示す。

### 1.4 テストと UC の対応の凡例

| 対応の種類                         | 表す内容                                                                                                                                        | どこに書いてあるか |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| E2E（UC ごと）                     | `tests/e2e/UC-NN-*.ts` は、UC-NN のユースケースシナリオ（基本フロー・代替フロー）と、画面で操作できる値の同値分割（有効・無効・境界）を検証する | 2章                |
| E2E（UC ファイルの末尾のシナリオ） | 同じファイルの末尾に、利用者 A・B など、複数の利用者・複数の UC をまたぐテストがある                                                            | 3.2節              |
| E2E（`scenario-*.ts`）             | 複数の UC・複数の利用者をまたぐ6本のシナリオ（A = 初期ユーザー、B = 別のブラウザのコンテキスト）                                                | 3章                |
| 単体・結合の「関連する UC」        | 各テストファイルの節の「関連する UC」の記載。根拠は、describe 名の UC 記載、as-built.md の「UC とテストの対応」の表、対象のコードの役割         | 4章                |
| UC に直接対応しない基盤            | 単体・結合のうち、特定の UC に対応しない基盤（共通の型・時計・設定・組み立てなど）のテスト                                                      | 4章                |
| FR・NFR との対応                   | use-cases.md の各 UC の「関連する要求」の欄に挙げられた FR・NFR を、UC の側から引く                                                             | 6章                |

### 1.5 実行コマンド

[commands.md](../docs/00_project/commands.md) の記載による（この文書の作成では、テストは実行していない。E2E は、実行のたびに `./test-result/e2e` を消去するため）。

```bash
pnpm test            # 単体・結合（カバレッジつき）→ E2E（vitest run --coverage && playwright test）
pnpm test:unit       # 単体・結合のみ（vitest run --coverage。しきい値の検査つき）
pnpm test:e2e        # E2E のみ（playwright test）

# 単一ファイル・テスト名で絞り込み
pnpm exec vitest run tests/unit/shared/shared.test.ts
pnpm exec playwright test tests/e2e/UC-06-record-recovery.ts
pnpm exec playwright test tests/e2e/UC-12-manage-equipment.ts -g "運用の一連"
pnpm exec playwright test tests/e2e/scenario-outage-recovery.ts
```

- E2E の前提: ポート 5173（Vite）・8787（バックエンド）が空いていること（`reuseExistingServer: false`）。テストは1ワーカーで順次実行する（バックエンドのデータを共有するため。各テストの前に `POST /dev/reset`）。出力は `./test-result/` 配下（5.4節）。
- ドキュメント間の件数の違い: commands.md の「実行結果（2026-10-12。手順8のリファクタリング後）」の件数（単体・結合 1280 件、E2E 759 件）は、手順8の時点の件数。最新の件数は、commands.md の「実行結果（2026-10-12。最終テスト（手順11）の対応後）」と、この文書の1.2節で一致する。

### 1.4 14〜69 章（変更・追加したテストの記録）の索引

14〜69 章は、Sprint 3 以降の変更で、変更・追加したテストを、章ごとに記録したもの（追加したテストの ID は、仮の ID。本体の 2〜4 章の表は、これらの追加を、個別には含めない）。1.2 の件数は、これらを含む、2026-11-09 の実測。

| 章 | 内容 | Issue |
| -- | ---- | ----- |
| 14 | 満足度の見直し | #211（#221〜#223。D-18） |
| 15 | 認証の見直し | #243（#244・#245。D-44・D-45） |
| 16 | 連携の見直し | #195（#203〜#205。D-06） |
| 17 | 観測値の一覧の並べ替え・検索に、期間を必須にする | #91 |
| 18 | 秘密情報（SecretPort）のパラメータストア実装 | #206 |
| 19 | ファイルサーバーの接続（HTTP）の暫定設計 | #172 |
| 20 | ファイルサーバーの認証情報の登録（書き込み専用） | #207 |
| 21 | ファイル仕様の見直し（1 つのファイルを随時更新） | #174・#199 |
| 22・23 | 設備ごとのファイルパス・HTTP の一覧・取得 | #119 |
| 24 | 通知の条件の見直し | #236 |
| 25 | 通知の経過・回復日時 | #238 |
| 26 | Web Push の配信を購読ごとに・再送の見直し | #237 |
| 27 | 通知のメモ | #239 |
| 28 | 一括既読の確認 | #240 |
| 29 | Web Push の実配信 | #241 |
| 30 | 負荷テストの UC-10 を、通知の出来事の判定に合わせる | #320 |
| 31・32 | 古い画面の部品の取得の失敗への対応・配信のキャッシュの指定 | #323 |
| 33 | ロールの分割（管理者・一般）と、自身のユーザー名の編集 | #115 |
| 34 | 閲覧の割り当て（ハウスごと）と、閲覧系 API の絞り込み | #330（#116 の子） |
| 35 | 通知の閲覧範囲（ハウスごと）と、既存の通知の移行 | #331（#116 の子） |
| 36 | 取り込み・連携のログのハウス別の記録と、一般ユーザー向けの画面 | #332（#116 の子） |
| 37 | 画面の配信ヘッダー（CSP・frame-ancestors・X-Frame-Options） | #127（#263 の子） |
| 38 | 関数の URL への直接の呼び出しの防止（秘密のヘッダー・Secrets Manager） | #102（#263 の子） |
| 39 | 設備ごとの取得間隔（設備のスキーマ・API・設備管理の画面。PR 1） | #197（#194 の子） |
| 40 | 設備ごとの取得間隔での取り込み（取り込みのジョブ・ファイルの一覧・最終の開始日時の記録。PR 2） | #197（#194 の子） |
| 41 | 取り込み元ごとの取得間隔の削除（SC-11・API・保存設定。「古い」の基準の暫定。PR 3） | #197（#194 の子） |
| 42 | 設備ごとの「データが古い」の基準（ダッシュボード・停止の通知） | #198（#194 の子） |
| 43 | 取り込み済みファイルの記録を、ファイルごとに最新の 1 件にする（PR 1） | #201（#194 の子） |
| 44 | 取り込みログを設備ごとにし、空振りを残さない・設備ごとの最終の実行を持つ（PR 2） | #201（#194 の子） |
| 45 | 取り込みログの絞り込み（設備・結果・期間）と、SC-11 の設備の列・設備ごとの最終の実行（PR 3） | #201（#194 の子） |
| 46 | 削除済みの設備のレコードを、棄却数と別に数える | #231（#194 の子） |
| 47 | データ品質の規則（値の範囲の追加・取り込みの未来の許容を設定値に） | #200（#194 の子） |
| 48 | 自動取り込みの項目（数値の 6 項目）を、手動でも入力できる・手動入力の上限（PR 1） | #192（#194 の子） |
| 49 | ステータスコード（文字列）を、手動でも入力できる（PR 2） | #192（#194 の子） |
| 50 | 農業情報基盤への連携（NGSI-LD のアダプタ・変換・連携先の設定の保管。PR 1） | #177（#260 の子） |
| 51 | 農業情報基盤への連携（設備の名前・ID。PR 2） | #177（#260 の子） |
| 52 | 農業情報基盤への連携（連携先の設定の API・SC-11 の画面・接続の確認・AWS の切り替え。PR 3） | #177（#260 の子） |
| 53 | アプリのアイコン（タブ・ホーム画面・通知） | #326（#261 の子） |
| 54 | ヘッダーの通知のアイコンと件数のバッジ（サイドメニューの「通知」を外す） | #351（#261 の子） |
| 55 | テーマ（システム・ライト・ダーク）の切り替え（入口は、56 章で、ユーザーメニューへ移した） | #352（#261 の子） |
| 56 | ヘッダーのユーザーメニュー（ユーザー名・ロール・個人の操作・テーマ・ログアウト） | #353（#261 の子） |
| 57 | ヘッダーの ☰ とタイトル（Greenhouse Monitor）・サイドメニューの開閉・引き出しの高さ・設定の歯車 | #354（#261 の子） |
| 58 | ダッシュボードの操作と表示の整理（対象のハウス・取得日時・期間・手動更新）と、状態の見せ方（用語・観点別の状態の表） | #355・#356（#261 の子） |
| 59 | 観点の詳細・満足度の詳細を、ダッシュボードの上の右からのドロワーで開く | #357（#261 の子） |
| 60 | 判断基準のスライダー入力・満足度の判断基準の編集・データ入力のカテゴリの対象別の絞り込み | #358・#359・#360（#261 の子） |
| 61 | データ入力のスライダー・通知一覧の対象（ハウス）と設備の列・取り込み済みデータの 1 回の計測ごとの一覧・設定の登録・修正・割り当てのダイアログ | #361〜#366（#261 の子） |
| 62 | デモ用の HTTP ファイル配信・デモの取り込みを HTTP 配信に向けるコマンド（#344 の PR 1。ADR-0025） | #344 |
| 63 | 取り込みの結合テストを、HTTP のテスト用ファイルサーバーに置き換える（#344 の PR 2a。ADR-0025） | #344 |
| 64 | E2E・負荷テストを、HTTP のテスト用ファイルサーバーに置き換える（#344 の PR 2b。ADR-0025） | #344 |
| 65 | ファイルサーバーのモックの S3・デモ用の S3 に置く Lambda の廃止（#344 の PR 3a。ADR-0025）に伴う、テストの削除・変更 | #344 |
| 66 | ファイルサーバーのモック（接続方式 MOCK）の廃止（#344 の PR 3b。ADR-0025）に伴う、テストの削除・変更・追加 | #344 |
| 67 | ファイルサーバーの接続を、設備ごとに持つ（#367 の PR A。ADR-0026）で、追加・変更・削除したテスト | #367 |
| 68 | 取り込み元の共通の接続・共通の認証情報の廃止（#367 の PR B。ADR-0026）に伴う、テストの削除・変更・追加 | #367 |
| 69 | 画面での呼び方（用語集。「論理削除」を使わない・「メトリクス」は「指標」）に伴う、テストの追加・変更 | #154（PR 1） |
| 70 | 評価しない設備を選んでいるときの案内（エラーの見た目をやめ、親のハウスへ切り替えるボタンを付ける。SC-03-1・SC-04-6） | #156 |
| 71 | 確認のダイアログに、対象と影響を示す（手動入力・ステータスコード・ユーザー）に伴う、テストの追加・変更 | #153 |
| 72 | 結果の通知の部品（role="status"・表示されたとき画面内へスクロール）と、データ入力の保存結果への適用（SC-06-3）に伴う、テストの追加・変更 | #150（PR 1） |
| 73 | 一覧の共通部品（絞り込みの枠・条件のクリア・ページ送りの表示範囲）・設備の選択肢の種別・ハウスの指定の配下（SC-07-3・SC-07-8・SC-06-8・SC-09-7 の代替）に伴う、テストの追加・変更 | #152（PR 1） |
| 74 | 画面名の統一（取り込み・ステータスコード）・SC-09 の「計測データ」への改名・メニューの現在地の強調（パスの前方一致）（SC-COM-2・SC-09-1・SC-COM-4）に伴う、テストの追加・変更 | #155（PR 1） |
| 75 | ヘルプヒント（「?」）と凡例（状態・データの状態）・用語辞書（指標・入力項目の説明）（SC-02-7・SC-09-2・SC-06-9 の一般項目）に伴う、テストの追加 | #154（PR 2） |
| 76 | パスワード欄の共通部品（表示切替・Caps Lock の注意）とログインの初期フォーカス（SC-01-4）に伴う、テストの追加 | #157（PR 2） |
| 77 | Web Push の設定（iPhone・iPad の Safari のタブでの案内・購読が無効になったときの案内・この端末へのテスト通知）（SC-15-8・SC-15-6・SC-15-2）に伴う、テストの追加・変更 | #159（PR 3） |
| 78 | 判断基準の版つき更新（同時編集の検出。`If-Match`・`ETag`。409・428。SC-13-1）に伴う、テストの追加・変更 | #165（PR 1） |
| 79 | 親のハウスの付け替えの確認（影響の説明。キャンセルで修正に戻る。親を変えない修正は確認しない）（SC-10-7）に伴う、テストの追加・変更 | #163（PR 1） |
| 80 | 連携の結果の語の統一（「成功」を「送信済み」に）と、連携の保留の説明（SC-11-4・SC-11-10）に伴う、テストの追加・変更 | #164（PR 1） |
| 81 | 失敗したファイルの表示（取り込みのログの失敗の行に、設備名と、設備のファイルのパス〔管理者のみ〕）（SC-11-6 の残り）に伴う、テストの追加・変更 | #164（PR 2） |
| 82 | ログイン後の戻り先の検証（`safeNextPath`）と、ログイン後の遷移の 1 か所化（SC-01）に伴う、テストの追加 | #460 |
| 83 | ログイン画面の文言（期限切れの理由・忘れたときの案内・ロック時の文言・システムの目的の 1 行。SC-01-1・01-2・01-3・01-5）に伴う、テストの追加・変更 | #157（PR 1） |
| 84 | 観点の詳細の整理（推移・元データの折りたたみ、視点ごとの判定の 1 箇所化、グラフの値の表示、推移の説明、短期評価なしの理由。SC-03-2・03-3・03-4・03-9）に伴う、テストの追加・変更 | #160（PR 1） |
| 85 | ダッシュボードの鮮度の表示（古い設備の一覧・評価が更新されていない警告・最終の評価と最終のデータ取得のヘルプヒント）（D-12・SC-02-6・SC-11-9）に伴う、テストの追加・変更 | #158（PR 1） |
| 86 | ダッシュボードのカードの簡素化（判定の対象期間を分まで・満足度の期間は共通と違うときだけ・詳細へのリンクを 1 つに。SC-02-8）と、満足度の「不明」の案内文（SC-04-1）に伴う、テストの追加・変更 | #160（PR 2） |
| 87 | 判断基準の編集の既定値の併記（各閾値の「既定: xx」・既定と違うとき〔変更済み〕の強調。SC-13-3）に伴う、テストの追加・変更 | #165（PR 2） |
| 88 | 判断基準の編集の版の表示の廃止・条件名の説明（SC-13-5）と、ステータスコードのカテゴリの凡例（SC-12-6）に伴う、テストの追加・変更 | #154（PR 4） |
| 89 | 通知一覧の経過・回復日時・メモ（SC-05-1）と、種別名「状態の悪化」（SC-05-2）に伴う、テストの追加・変更 | #159（PR 1） |
| 90 | 通知から観点のドロワーへの遷移（SC-05-6）と、通知一覧の再取得での新着の扱い（SC-05-10）に伴う、テストの追加・変更 | #159（PR 2） |
| 91 | Web Push の通知の見出しを「状態の悪化」に（SC-05-2 の続き）に伴う、テストの変更 | #159（追加） |
| 92 | 観点の詳細（SC-03）・満足度の詳細（SC-04）の判断基準の「版」の表示の廃止（SC-13-5 の続き）に伴う、テストの変更 | #154（追加） |
| 93 | 入力データの修正のダイアログ化（SC-07-2）と、修正・削除の後の評価の更新の表示（D-27。削除の応答 204 → 200）に伴う、テストの追加・変更 | #150（PR 2） |
| 94 | 変更履歴への導線（入力データ一覧・計測データ・判断基準の編集から）と、変更履歴の API の対象の ID の条件・対象を絞った表示の手動更新に伴う、テストの追加 | #155（PR 3） |
| 95 | 入力者・変更者の表示名（入力データ一覧・変更履歴・判断基準の編集・通知のメモ。API の応答に表示名の項目を追加）に伴う、テストの追加・変更 | #154（PR 3） |
| 96 | 観点まわりの導線（前の観点・次の観点、満足度の表の観点名のリンク、「対応の結果を記録する」と、データ入力の設備の初期値）に伴う、テストの追加 | #155（PR 2） |
| 97 | 計測データの「問題あり（欠損・遅延・不正を含む）」の絞り込み（API の `problemOnly`・期間必須・自動更新の停止）に伴う、テストの追加 | #152（PR 2） |
| 98 | 未登録のコード値の記録・取り込みへの組み込み・API（`GET /status-codes/unregistered`）に伴う、テストの追加・変更 | #158（PR 2a） |
| 99 | 未登録のコード値の一覧（SC-12-5。ステータスコードの画面）に伴う、テストの追加 | #158（PR 2b） |
| 100 | 評価の、状態の変化の通知・連携・記録の失敗と再試行（通知が永久に失われない）に伴う、テストの追加 | #561 |
| 101 | 合計の項目の集計を、累積の値の増分の合計にする（D-26）に伴う、テストの追加・更新 | #227 |
| 102 | 合計の項目で、自動取り込みを優先する（D-26）に伴う、テストの追加・更新 | #228 |
| 103 | 保存・修正の応答の「評価に使われるか」（`usage`）と、評価に使われない項目の表示・合計の項目の入力欄の値の意味（D-26。SC-06-5・SC-06-9）に伴う、テストの追加・更新 | #162（PR 1） |
| 104 | 計測データの一覧の「評価に使われていません」の印（`usage`。D-26。SC-09-4）に伴う、テストの追加 | #162（PR 2） |
| 105 | 設備・ステータスコード・判断基準の保存後の評価を、AWS では、応答の前に行わない（ADR-0014 の対象の拡張）に伴う、テストの追加・更新 | #404 |
| 106 | 評価の単位: 設備ごとに評価し、ハウスの結果は、配下の設備の最も悪い結果（D-19）に伴う、テストの追加・更新 | #212（PR 1） |
| 107 | 通知の単位: 設備（ロボット・センサー）の結果を通知し、ハウスの集約の結果は通知しない（D-19 の論点 3）に伴う、テストの追加・更新 | #212（PR 2） |
| 108 | 判断基準の影響の確認（影響のプレビュー）: 入力途中の閾値を、保存済みの評価結果に当てて再判定する（SC-13-2。D-24）に伴う、テストの追加・更新 | #165（PR 3） |
| 109 | 変更履歴の変更点の印（変更・追加・なし。SC-08-5）に伴う、テストの追加・更新 | #190 |
| 110 | 環境センサーのデータ定義（確定）と、ファイルの構造の変更（スナップショット・1 設備 = 1 ファイル）に伴う、テストの追加・更新 | #300・#302 |
| 111 | 収穫ロボットのデータ定義（確定。`robot-json@1.0.0`）に伴う、テストの追加・更新 | #299・#301 |
## 2. UC 別のテスト仕様

UC ごとの E2E テストの仕様は、[e2e/](../docs/30_quality/test-spec/e2e/) の `UC-NN-*.md` を参照する。

## 3. シナリオテスト（scenario-*.ts）

複数の UC・利用者をまたぐシナリオと、画面の部品ごとのシナリオの仕様は、[e2e/scenarios.md](../docs/30_quality/test-spec/e2e/scenarios.md) を参照する。

## 4. 単体・結合テスト

単体・結合テストの仕様は、[unit-integration/](../docs/30_quality/test-spec/unit-integration/README.md) を参照する。

## 5. 共通の検査・補助・設定

E2E の共通の検査（レイアウト・スクリーンショット・動画）と、カバレッジの仕様。値は、コード（`tests/e2e/support/viewpoint-scenarios.ts`、`tests/e2e/support/app.ts`、`tests/e2e/support/e2e-options.ts`、`playwright.config.ts`、`vitest.config.ts`）から確認した。

### 5.1 expectCleanLayout（レイアウトの検査）

- 定義: `tests/e2e/support/viewpoint-scenarios.ts` の `expectCleanLayout(page)`。E2E のテストは、これを直接は呼ばず、`shot()` の中で呼ぶ（テストコードの中で、`expectCleanLayout` を直接呼ぶ箇所は、定義以外にない）。
- 実行: ページ内（`page.evaluate`）で、次の4つの問題を集め、問題の配列が空であることを `expect(problems, 'レイアウトの問題').toEqual([])` で確認する。問題があれば、テストが失敗する。

| 検査                 | 内容（種別名）       | 判定                                                                                                                              |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 横スクロール         | `horizontal-scroll`  | `document.documentElement` の `scrollWidth` が `clientWidth + 1` を超える                                                         |
| 表示領域のはみ出し   | `out-of-viewport`    | 下のグループの要素の左端が -1px より左、または右端が `clientWidth + 1` より右                                                     |
| 要素の重なり         | `overlap`            | 同じグループの2つの要素の矩形が、幅・高さともに 1px を超えて重なる（幅・高さが 0 の要素と `visibility: hidden` の要素は、対象外） |
| 文字のあふれ         | `clipped-text`       | 下のグループの要素の `scrollWidth` が `clientWidth + 1` を超える（表示されている要素のみ）                                        |
| カードの高さの不揃い | `uneven-card-height` | `.viewpoint-card` のうち、上端の差が 2px 未満（同じ行）のカードの高さの差が 2px を超える                                          |

- 重なり・はみ出しを調べる要素のグループ（`NO_OVERLAP_SELECTORS`）: `.viewpoint-card`、`.summary li`、`.panel`、`.horizon-card`、`.feedback-card`、`.trend-metric`、`.score-table tr`、`.app-header-row > *`、`.filter-bar .field`、`.form-grid .field`、`.queue-counts li`、`.source-card`、`.criterion-card`、`.related-statuses li`、`.dialog`、`.login-page > *`、`.login-form > *`。重なりは、グループの内の要素どうしを比べる（グループをまたいだ比較はしない）。
- 文字のあふれを調べる要素（`NO_CLIP_SELECTORS`）: `h1`、`h2`、`h3`、`.status-badge`、`button`、`.tag`、`.summary li`、`.status-segment`。
- 画面の幅: 検査は、その時点のビューポートで行う。既定は 1280x720（`playwright.config.ts` の `projects`）。テストが `page.setViewportSize` で 768px・375px などへ変えた後に `shot()` を呼べば、その幅で検査される（`setViewportSize` を使うテストの箇所数は、1.2節の表）。

### 5.2 shot()（名前つきのスクリーンショット）

- 定義: `shot(page, testInfo, name)`（`viewpoint-scenarios.ts`）。動作は次の順。
  1. `expectCleanLayout(page)`（5.1節）。問題があれば、ここでテストが失敗する。
  2. `testInfo.outputPath('<name>.png')` に、ページ全体（`fullPage: true`）のスクリーンショットを保存する。
  3. `testInfo.attach(name, { path, contentType: 'image/png' })` で、レポートに添付する。
- 呼び出し: 各テストが、画面の要所（例: `shot(page, testInfo, 'dashboard-mixed')`）で呼ぶ。呼び出し箇所の数は、1.2節の表。各テストの節の「レイアウトの検査あり（shot: 名前）」が、その呼び出しを指す。
- 目視: スクリーンショットは、人が目視して、余計な隙間・要素の重なり・偏りがないことを確認するためのもの（dev_spec.md 6.3）。機械的な検査（5.1節）は、その補助。

### 5.3 動画（video）

- `playwright.config.ts` の `use.video` は、既定で `'off'`（撮影しない。撮影のために、全体の所要時間が約 2 割延びる。Issue #519）。環境変数 `E2E_VIDEO=1`（`tests/e2e/support/e2e-options.ts` の `E2E_VIDEO`）のときだけ、`{ mode: 'on', size: { width: 1280, height: 720 } }` で、すべてのテストを撮影する。
- 複数の利用者のテストは、`newUserSession(browser, testInfo, label)`（`tests/e2e/support/app.ts`）で、利用者 B のブラウザのコンテキストを別に作る。このコンテキストは、`E2E_VIDEO=1` のときだけ、`recordVideo: { dir: testInfo.outputPath('video-<label>'), size: { width: 1280, height: 720 } }` で、コンテキストごとに動画を記録する。ビューポートは 1280x720、`locale` は `ja-JP`、`timezoneId` は `Asia/Tokyo`。
- 出力先は、`outputDir: './test-result/e2e'`（テストごとのフォルダ。環境変数 `E2E_PORT_OFFSET` を指定したインスタンスは、`./test-result/e2e-<ずらした値>`）。

### 5.4 スクリーンショット・トレース・レポートの設定

| 項目                            | 設定（`playwright.config.ts`）                                                                                                                                                                         | 内容                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `use.screenshot`                | `'on'`                                                                                                                                                                                                 | 各テストの終了時に、自動でスクリーンショットを撮る（`shot()` の名前つきの撮影とは別） |
| `use.trace`                     | `'retain-on-failure'`                                                                                                                                                                                  | 失敗したテストのトレースのみ残す                                                      |
| `use.locale` / `use.timezoneId` | `ja-JP` / `Asia/Tokyo`                                                                                                                                                                                 |                                                                                       |
| `use.baseURL`                   | `http://127.0.0.1:5173`                                                                                                                                                                                | フロントエンド（本番ビルドを `vite preview`）。バックエンドは 8787。`E2E_PORT_OFFSET` で、両方をずらす |
| `projects`                      | `chromium` のみ（Desktop Chrome、viewport 1280x720）                                                                                                                                                   |                                                                                       |
| `fullyParallel` / `workers`     | `false` / `1`                                                                                                                                                                                          | バックエンドのデータを共有するため、順次実行                                          |
| `outputDir`                     | `./test-result/e2e`                                                                                                                                                                                    | 動画・スクリーンショット・トレース。実行のたびに消去される                            |
| `reporter`                      | `list` と `html`（`./test-result/playwright-report`、`open: 'never'`）                                                                                                                                 |                                                                                       |
| `webServer`                     | バックエンド（`node --disable-warning=ExperimentalWarning src/backend/runtime/main.ts`。`timeout: 60000`）と、フロントエンド（`vite build` → `vite preview`。`E2E_DEV_SERVER=1` なら Vite の開発サーバー。`E2E_FRONTEND_DIST` があれば、ビルドしない。`timeout: 300000`）。どちらも `reuseExistingServer: false` | 環境変数は 5.8節                                                                      |

### 5.5 カバレッジ

- 計測: Vitest の v8。対象は `src/**/*.{ts,tsx}`。除外は、`src/**/*.d.ts`、`src/frontend/main.tsx`、`src/backend/runtime/main.ts`、`src/frontend/vite.config.ts`（型定義のみ、ロジックを持たない起動のみのエントリ、ビルド設定）。レポートは `./test-result/coverage`（`text-summary`・`html`・`lcov`・`json-summary`）。
- しきい値（`vitest.config.ts`）: 行・分岐・関数・文のすべてで 95%（test-policy.md の 90% より厳しい値）。下回ると `vitest run --coverage` が失敗する。
- 計測の対象は、単体・結合（Vitest）のみ。E2E のカバレッジは、計測していない（dev_spec.md 6.2）。
- 既存の出力（この作業ではテストを実行していないため、既存の出力ファイルを参照した値。ファイルの更新日時を示す）:
  - `test-result/coverage/coverage-summary.json`（手順8のリファクタリング後の再計測。2026-10-11 19:26。計測対象 195 ファイル）: 行 99.63%（4,076／4,091）、文 99.64%（4,222／4,237）、関数 99.85%（1,340／1,342）、分岐 96.29%（2,285／2,373）。この文書のテスト件数（1.2節）と同じ版のテストで計測している。
  - `test-result/e2e/.last-run.json`（更新 2026-10-11 01:46）: `status` は `passed`、`failedTests` は空。ただし、`test-result/e2e/` に残る出力は、`UC-24-notify-ingestion-failure.ts` のテストのもののみ（直近の実行が、このファイルのみだったため）。全 E2E の成功・失敗の件数は、既存の出力から確認できない。
  - 単体・結合のテストの成功・失敗の件数は、`test-result/` に出力がなく、確認できない。

### 5.6 E2E の補助（tests/e2e/support/）

シナリオテスト（`scenario-*.ts`）と UC ごとの E2E が使う補助。ファイル冒頭のコメントの方針: 値は、docs の判断基準・仕様から手計算で選ぶ。評価のコードを呼び出して、期待値を作らない。

#### 共通のダミーの値

| 項目                             | 値                                                                                                                                                                                          | 定義                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 初期ユーザー（利用者 A）         | userId `e2e-user`、userName `E2Eテスト用ユーザー`、password `Dummy-Passw0rd-e2e`。ロールは `admin`（playwright.config.ts の `INITIAL_USER_ROLE`）                                          | `e2e-user.ts` の `E2E_USER`                  |
| 利用者 B                         | userId `e2e-user-b`、userName `E2E利用者B`、password `Dummy-Passw0rd-b1`、role `admin`                                                                                                     | `app.ts` の `USER_B`                         |
| 閲覧者                           | userId `e2e-viewer`、userName `E2E閲覧者`、password `Dummy-Passw0rd-v1`、role `viewer`                                                                                                      | `app.ts` の `VIEWER`                         |
| ロール定義（JSON）               | 既定の 2 ロール（`DEFAULT_ROLE_CONFIG`）: `admin`＝名称「管理者」、権限は `PERMISSIONS`（全権限）。`general`＝名称「一般」、権限は `manual-entry:write` のみ。参照のみの確認用に、`viewer`＝名称「閲覧者」、権限は `equipment:view-all`（全設備の閲覧）・`ingestion:read` のみ（#115・#330）                           | `e2e-user.ts` の `E2E_ROLE_DEFINITIONS_JSON` |
| 固定する現在時刻 `NOW`           | `2026-10-09T03:00:00.000Z`（2026-10-09 12:00 JST）                                                                                                                                          | `viewpoint-scenarios.ts`                     |
| 設備の識別子                     | ハウス `HOUSE-01`、ロボット `ROBOT-01`、環境センサー `SENSOR-01`（デモの設備）。`app.ts` では `HOUSE_ID`・`ROBOT_ID`・`SENSOR_ID`、`viewpoint-scenarios.ts` では `HOUSE`・`ROBOT`・`SENSOR` |                                              |
| ファイル内の設備の識別子         | ロボット `ROBOT-SAMPLE-01`（`ROBOT_EXTERNAL_ID`）、センサー `SENSOR-SAMPLE-01`（`SENSOR_EXTERNAL_ID`）                                                                                      | `app.ts`                                     |
| ファイルサーバーのモックのルート | `test-result/e2e-file-server`（`FILE_SERVER_ROOT`。playwright.config.ts の `FILE_SERVER_DIR` と同じ）                                                                                       | `app.ts`                                     |
| Web Push の購読の宛先            | `https://push.example.invalid/e2e/<device>`（`device` 既定 `device-1`）                                                                                                                     | `push.ts`                                    |

#### app.ts（UC-04 以降の共通部分）

| 名称                                                                                               | 種別     | 役割・主な引数・動作                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FILE_SERVER_ROOT`、`HOUSE_ID`、`ROBOT_ID`、`SENSOR_ID`、`ROBOT_EXTERNAL_ID`、`SENSOR_EXTERNAL_ID` | 定数     | 上の表のとおり                                                                                                                                                                                                                                                                                      |
| `E2eUser`（型）、`USER_B`、`VIEWER`                                                                | 型・定数 | ダミー利用者（`userId`・`userName`・`password`・`role: 'admin' \| 'general' \| 'viewer'`）                                                                                                                                                                                                                      |
| `accessToken(request, user = E2E_USER)`                                                            | 関数     | `POST /api/v1/auth/login` に `{userId, password}` を送り、応答が成功（`ok`）であることを確認して、アクセストークンを返す。リクエストの文脈と利用者ごとに、メモリ（WeakMap）へ保持して使い回す                                                                                                       |
| `api(request, method, path, body?)`                                                                | 関数     | E2E の利用者（A）の Bearer トークンで `/api/v1<path>` を呼ぶ（method は GET・POST・PUT・DELETE）。応答が 401 のときは、トークンのキャッシュを消して、ログインし直して、もう一度呼ぶ（サーバーの時計を進めるとトークンの期限が切れるため）。応答はそのまま返す                                       |
| `apiOk(request, method, path, body?)`                                                              | 関数     | `api` を呼び、2xx（`ok`）を確認して、JSON の本文を返す（204 なら undefined）                                                                                                                                                                                                                        |
| `runJob(request, jobId)`                                                                           | 関数     | `POST /dev/jobs/<JB-01〜JB-04>/run`（本文 `{}`）。JB-01＝取り込み、JB-02＝評価、JB-03＝連携、JB-04＝通知の作成・配信（functional-specification.md の定義）                                                                                                                                          |
| `setMock(request, target, mode)`                                                                   | 関数     | `PUT /dev/mocks/<file-server \| federation \| web-push>`（本文 `{mode}`。mode は UP・DOWN・SLOW・REJECT）                                                                                                                                                                                           |
| `advanceMinutes(request, minutes)`                                                                 | 関数     | `POST /dev/clock/advance`（本文 `{minutes}`）。サーバーの固定した時計を進める                                                                                                                                                                                                                       |
| `addUser(request, user)`                                                                           | 関数     | `POST /users`（`userId`・`userName`・`password`・`role`）。ユーザー管理の API で、利用者を追加する                                                                                                                                                                                                  |
| `addEntry(request, input)`                                                                         | 関数     | `POST /manual-entries`（`equipmentId` 既定 `ROBOT-01`、`category`、`observedAt`、`items`、`note?`）。手動入力を API で登録する                                                                                                                                                                      |
| `clearFileServer()`                                                                                | 関数     | ルートを作り（なければ）、中のファイルだけを消す（ディレクトリは残す。Windows でサーバーが参照するディレクトリの削除が EPERM になるため）                                                                                                                                                           |
| `removeSourceDirectory(sourceId)`                                                                  | 関数     | 取り込み元のディレクトリそのものを消す（取り込み元の場所がない状態を作る）                                                                                                                                                                                                                          |
| `placeFile(sourceId, name, content)`                                                               | 関数     | ファイルサーバーのモックの `<取り込み元>/<name>` に、任意の内容の UTF-8 ファイルを置く                                                                                                                                                                                                              |
| `placeFixture(sourceId, fixture, asName?)`                                                         | 関数     | `tests/fixtures/file-server/<fixture>` をモックの `<取り込み元>/` へコピーする（ファイル名は `asName`、なければ fixture の最後の要素）                                                                                                                                                              |
| `robotJson(records, robotId = 'ROBOT-SAMPLE-01')`                                                  | 関数     | ロボットの JSON 文字列。`records` は `{hoursAgo, fields}` の配列で、`timestamp` は `NOW` から `hoursAgo` 時間前の ISO 文字列。`fields` の項目（harvestCount など）を展開する                                                                                                                        |
| `sensorCsv(rows, sensorId = 'SENSOR-SAMPLE-01')`                                                   | 関数     | 環境センサーの CSV 文字列。ヘッダー `sensor_id,timestamp,temperature_c,humidity_pct,illuminance_lx,co2_ppm`。行は `{hoursAgo, temperature, humidity, illuminance, co2}`（`NOW` から hoursAgo 時間前）                                                                                               |
| `prepareApp(request, options = {})`                                                                | 関数     | `clearFileServer()` を呼び、`prepare(request, options)` を呼ぶ。`prepare` は `POST /dev/reset`（`options.equipment === false` なら seed `NONE`、それ以外は `EQUIPMENT`＝デモの設備のみ）の後、`PUT /dev/clock`（`at` は `options.now` か `NOW`、mode `FREEZE`）で時計を固定する。テストの最初に呼ぶ |
| `alignBrowserClock(page, at = NOW)`                                                                | 関数     | `page.clock.setFixedTime(at)`。ブラウザの時計を、サーバーの固定した時計に合わせる                                                                                                                                                                                                                   |
| `newUserSession(browser, testInfo, label)`                                                         | 関数     | 新しいブラウザのコンテキスト（`recordVideo` は、`E2E_VIDEO=1` のときだけ、`testInfo.outputPath('video-<label>')`、size 1280x720。viewport 1280x720、locale `ja-JP`、timezone `Asia/Tokyo`）を作り、ページを開き、`alignBrowserClock` を呼ぶ。`{context, page}` を返す。複数の利用者のシナリオで、利用者 B のブラウザとして使う |
| `openAs(page, path, user = E2E_USER)`                                                              | 関数     | `page.goto(path)`。ユーザー ID の入力欄（ラベル「ユーザーID」）かバナー（banner ロール）のどちらかが現れるまで待ち、入力欄が見えていれば `loginViaUi(page, user.password, user.userId)` でログインする。最後に、バナーが表示されることを確認する（すでにログイン済みならそのまま）                  |
| `goToMenu(page, name)`                                                                             | 関数     | ナビゲーション「メニュー」の中の、名前が `name` に完全一致するリンクをクリックする                                                                                                                                                                                                                  |
| `unreadBadge(page)`                                                                                | 関数     | ヘッダーの未読件数（`data-testid="unread-count"`）                                                                                                                                                                                                                                                  |
| `confirmDialog(page, confirmLabel)`                                                                | 関数     | 確認ダイアログ（`confirm-dialog`）が表示されることを確認し、名前が `confirmLabel` に完全一致するボタンを押し、ダイアログが消えることを確認する                                                                                                                                                      |
| `jstInput(iso)`                                                                                    | 関数     | ISO 日時を、日本時間の `datetime-local` の入力値（`YYYY-MM-DDTHH:mm`）へ変換する                                                                                                                                                                                                                    |

#### e2e-user.ts

| 名称                        | 内容                                                        |
| --------------------------- | ----------------------------------------------------------- |
| `E2E_USER`                  | 上の「共通のダミーの値」のとおり（`as const`）              |
| `E2E_ROLE_DEFINITIONS_JSON` | 上のとおり（`admin`・`general`・`viewer` のロール定義の JSON 文字列） |

#### entry.ts（手動入力 SC-06 の画面操作の補助）

| 名称                                                 | 役割・主な引数                                                                                                                                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EntryFormValues`（型）                              | `equipment`（設備 ID。例 ROBOT-01）、`category`（カテゴリのコード。例 FAILURE）、`observedAt`（日本時間。`2026-10-09T11:00` の形式）、`items`（項目の表示名（単位を除く）→ 入力文字列）、`note`      |
| `mainArea(page)`                                     | 本文（main ロール）。ヘッダーの設備の選択と区別するために使う                                                                                                                                        |
| `fillEntryForm(page, values, form = mainArea(page))` | 指定した項目だけ入力する。ラベル「対象の設備」「カテゴリ」（`selectOption`）、「計測日時（日本時間）」（`fill`）、`entry-items` の中の項目名のラベル（`fill`）、「備考（所感・補足情報）」（`fill`） |
| `saveEntry(page)`                                    | 本文の中の「保存する」ボタンを押す                                                                                                                                                                   |
| `fieldError(page, name, scope = mainArea(page))`     | `[data-field="<name>"] .field-error`（例: `equipmentId`、`items.failureCount`）                                                                                                                      |
| `expectRelatedStatus(page, viewpointId, status)`     | `related-<viewpointId>` の行が表示され、`.status-badge` が status を含むことを確認する                                                                                                               |

#### pages.ts（画面の操作・検査の共通部分。手順8で、UC ごとのファイルの複製を集約した）

| 名称 | 役割・主な引数 |
| ---- | -------------- |
| `locatorOf(testId)` | テスト ID から、要素を引く関数を作る（例: `const rows = locatorOf('user-row')` → `rows(page)`） |
| `rowBy(testId, attribute)` | 一覧の行のうち、属性（例: `data-user-id`）の値が一致する行を引く関数を作る |
| `dashboardCard(page, viewpointId)` | ダッシュボードの観点のカード（`card-<観点>`） |
| `openDashboard(page, query = '')` | ダッシュボードを開く（ログインしていなければログイン）。見出し「ダッシュボード」を確認する |
| `openIngestion(page, user?)` | ブラウザの時計を揃え、取り込みの画面を開く。見出しを確認する |
| `openObservationsPage(page, query = '')` | 計測データの画面を開く（`page.goto`。クエリは `?` つき）。見出しを確認する |
| `expectNoHorizontalScroll(page)` | ページに横スクロールが出ない（`scrollWidth <= innerWidth`） |
| `expectHeaderIntact(page)` | ヘッダーの「対象の設備」のラベルが潰れず、選択欄がページの幅に収まる |
| `userIdText(userId)` | 利用者ID だけに一致する正規表現（`e2e-user` が `e2e-user-b` に一致しない） |

#### helpers.ts

| 名称                                                                       | 役割・主な引数                                                                                           |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `loginViaUi(page, password = E2E_USER.password, userId = E2E_USER.userId)` | ラベル「ユーザーID」「パスワード」に入力し、「ログイン」ボタンを押す（ログイン画面が表示されていること） |
| `gotoAuthenticated(page, path)`                                            | `page.goto(path)`。ログイン画面へ誘導されたときだけ、E2E_USER でログインする                             |
| `resetBackend(request, seed: 'NONE' \| 'DEMO')`                            | E2E_USER でログインし、`POST /api/v1/dev/reset`（`{seed}`）を呼び、応答が 204 であることを確認する       |

#### ingestion.ts（取り込み SC-11。UC-15、UC-16 の補助）

| 名称                             | 役割・主な引数                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `SourceId`（型）、`SOURCE_NAMES` | `'robot'`＝「ロボットデータ」、`'environment-sensor'`＝「環境センサーデータ」                  |
| `sourceCard(page, sourceId)`     | `source-<sourceId>`（取り込み元のカード）                                                      |
| `logRows(page)`                  | `ingestion-log-row`（取り込みのログの行。新しい順）                                            |
| `federationRows(page)`           | `federation-log-row`（連携の結果の行。新しい順）                                               |
| `runNow(page, sourceId)`         | カードの「即時取得」ボタンを押し、`result-<sourceId>` が表示されるまで待って、その要素を返す   |
| `testConnection(page, sourceId)` | カードの「接続テスト」ボタンを押し、`result-<sourceId>` が表示されるまで待って、その要素を返す |

#### notifications.ts（通知 UC-05・10・22・24 の補助）

| 名称                                      | 役割・主な引数                                                                                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ApiNotification`（型）                   | `notificationId`、`kind`（`STATUS_CHANGE` \| `INGESTION_FAILURE`）、`viewpointId?`、`equipmentId?`、`sourceId?`、`status?`、`message`、`createdAt`、`readState`（`UNREAD` \| `READ`） |
| `seedAbnormalEnvironment(request)`        | `seed(request, environmentData({ temperature: 40 }))`。温度 40℃（異常）の環境の値を入れて評価する（環境適応性（ハウス・センサー）とデータ活用度合い（ハウス）の通知が作られる）       |
| `failIngestion(request, sourceIds)`       | ファイルサーバーを DOWN にし、各取り込み元へ `POST /ingestion/<sourceId>/run` を呼び、UP に戻す（取り込み失敗の通知を作る）                                                           |
| `failIngestionRepeatedly(request, count)` | ファイルサーバーを DOWN にし、`count` 回、`POST /ingestion/robot/run` の後に時計を 61 分進める（抑制の期間 60 分を超える）。最後に UP に戻す                                          |
| `listNotifications(request, query = '')`  | `GET /notifications?limit=100<query>` の `items`（ログイン中の利用者 A の通知。新しい順）                                                                                             |
| `markReadViaApi(request, notificationId)` | `POST /notifications/<id>/read`。応答が 204 であることを確認する                                                                                                                      |
| `rowCount(page)`                          | `notification-row` の数                                                                                                                                                               |

#### push.ts（Web Push UC-23 の補助）

実際の Push サービス・ブラウザの許可は使えないため、ページの読み込み前に、ブラウザの機能をスタブへ差し替える。サービスワーカーの登録（/sw.js）と、サーバーへの購読の登録・解除・配信の記録は、実際のものを使う。

| 名称                           | 役割・主な引数                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PushStubOptions`（型）        | `supported`（既定 true。false なら `PushManager` を undefined にする）、`permission`（初期の許可。既定 `default`。`granted`・`denied` もあり）、`answer`（許可を求められたときの回答。既定 `granted`）、`device`（購読の宛先の識別。既定 `device-1`）                                                                                                                                                                                                           |
| `stubPush(page, options = {})` | `page.addInitScript` で、`window.Notification` を `permission` の getter と `requestPermission()`（`answer` を返す）を持つスタブへ差し替える。`supported` なら、`PushManager.prototype.subscribe`（localStorage の `e2e-push-endpoint` に endpoint を保存して、購読オブジェクトを返す）と `getSubscription`（保存があれば購読オブジェクト、なければ null）を差し替える。購読オブジェクトの `unsubscribe()` は、保存を消して true を返す。`page.goto` の前に呼ぶ |
| `deliveredPushes(request)`     | `GET /dev/mocks/web-push/delivered` の `items`（`notificationId`・`subscriptionId`）。Web Push のダミーが配信した内容                                                                                                                                                                                                                                                                                                                                           |
| `pushStatus(request)`          | `GET /push-subscription`（`isAvailable`・`publicKey`・`isSubscribed`）。ログイン中の利用者の購読の状態                                                                                                                                                                                                                                                                                                                                                          |

#### viewpoint-scenarios.ts（観点の画面 UC-01〜04・21 の補助）

エクスポートされる名称: `HOUSE`・`ROBOT`・`SENSOR`、`NOW`、`Level`（`'NORMAL' | 'CAUTION' | 'ERROR'`）、`hoursAgo(hours)`・`daysAgo(days)`（`NOW` から相対の ISO 文字列）、`SeededObservation`・`SeededSeries`・`SeedBody`（型）、`merge(...bodies)`、`apiToken(request)`（E2E_USER でログインしてアクセストークンを返す）、`PrepareOptions`（`equipment?`・`now?`）、`prepare`、`setClock(request, at)`（`PUT /dev/clock`、mode `FREEZE`）、`seed(request, body)`（`POST /dev/observations`、`evaluate: true` を既定で付ける）、`runEvaluation(request)`（`POST /dev/jobs/JB-02/run`）、観点別のデータ関数（下の表）、`SATISFACTION_ITEMS`、`satisfactionData`、`expectCleanLayout(page)`、`shot(page, testInfo, name)`、`VIEWPOINT_ORDER`、`ExpectedStatus`、`mixedScenario()`、`MIXED_EXPECTED`。

##### 画面の検査

| 名称                         | 動作                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shot(page, testInfo, name)` | `expectCleanLayout(page)` を呼んだ後、`testInfo.outputPath('<name>.png')` にページ全体（fullPage）のスクリーンショットを保存し、`testInfo.attach(name, ...)` で添付する                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `expectCleanLayout(page)`    | ページ内で次を調べ、問題の配列が空であることを `expect(problems, 'レイアウトの問題').toEqual([])` で確認する。(1) 横スクロールがない（`scrollWidth` が `clientWidth + 1` を超えない）。(2) 重なりを調べる要素のグループ（`.viewpoint-card`・`.summary li`・`.panel`・`.horizon-card`・`.feedback-card`・`.trend-metric`・`.score-table tr`・`.app-header-row > *`・`.filter-bar .field`・`.form-grid .field`・`.queue-counts li`・`.source-card`・`.criterion-card`・`.related-statuses li`・`.dialog`・`.login-page > *`・`.login-form > *`）で、同じグループの要素どうしが重ならない（幅・高さとも 1px を超える重なり）。また、表示領域の左右にはみ出さない（左 -1px より左、右が `clientWidth + 1` より右）。(3) 文字のはみ出し（`scrollWidth` が `clientWidth + 1` を超える）がない要素: `h1`・`h2`・`h3`・`.status-badge`・`button`・`.tag`・`.summary li`・`.status-segment`。(4) 同じ行（上端の差が 2px 未満）の `.viewpoint-card` の高さの差が 2px 以下 |
| `VIEWPOINT_ORDER`            | 観点の表示順と名称: harvestAccuracy＝収穫精度、harvestSpeed＝収穫速度、environmentalAdaptability＝環境適応性、operability＝操作性、maintainability＝メンテナンス性、costEfficiency＝コスト効率、safety＝安全性、dataUtilization＝データ活用度合い、durability＝耐久性、satisfaction＝満足度                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

##### 内部の補助（エクスポートされない）

- `hourly(equipmentId, itemKey, value, {from=23, to=1, source?})`: 1時間ごと（`intervalMinutes: 60`）の系列。23時間前から1時間前まで（23点）
- `quarterHourly(equipmentId, itemKey, value, {from=23, to=1})`: 15分ごと（`intervalMinutes: 15`）の系列（データ活用度合いの「取得できた間隔」用）
- `manual(equipmentId, itemKey, value, hours=1)`: 手動入力の観測値（`source: 'MANUAL'`、`observedAt` は hours 時間前）
- `auto(equipmentId, itemKey, value, hours=1)`: 自動取り込みの観測値（`source` の指定なし）

##### 観点別のデータ関数の値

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
| `safetyData(level)`                                  | level                                                                                        | 系列: `operatingHours` 1/時間（稼働時間 23 時間）。手動: 緊急停止回数 `emergencyStopCount` = 0 / 1 / 2、ヒヤリハット `nearMissCount` 0。緊急停止頻度 = 回数 ÷ 稼働時間（0.01 回/時間以上で注意、0.05 以上で異常）                                                                                                             |                                                       |
| `durabilityData(level, statusCode = 'STANDBY')`      | level、statusCode                                                                            | 系列: `operatingHours` を 1 サンプルあたり 26.1 / 13 / 1（23 サンプル → 稼働時間 600.3h / 299h / 23h。コメントの手計算は 600h / 300h / 23h）。手動: `failureCount` 1、`recoveryMinutes` 60、自動 `statusCode`。MTBF = 稼働時間 ÷ 故障回数（100 時間未満で異常、500 時間未満で注意）                                           |                                                       |
| `costEfficiencyData()`                               | なし                                                                                         | 系列: `harvestCount` 10、`harvestOperatingHours` 0.1、`operatingHours` 1（各 1時間ごと）。手動: 損傷 2、誤収穫 1、故障 1、復旧 60 分、ロボット費 `robotCostYenPerHour` 300、人件費 `laborCostYenPerHour` 1200、保守費 `maintenanceCostYen` 500、電気代 `electricityCostYen` 400。コメント: 判断基準が「異常」になる現実的な値 | コスト効率に必要な、すべての入力                      |
| `dataUtilizationData(level)`                         | level                                                                                        | 系列: ロボット `harvestCount` 10 を 15 分ごと（全期間）。センサー `temperatureCelsius` 20 を 15 分ごと: 正常＝全期間（23〜1 時間前）、注意＝13〜1 時間前（約半分）、異常＝なし。手動: `failureCount` 1                                                                                                                        | ロボット・センサー・手動入力の取得の割合              |
| `satisfactionData(scores, hours = 1)`                | 9 観点の点数（1〜5。null・未指定は入れない）                                                 | 手動入力で、`HOUSE-01` の `satisfaction.<観点>`（`SATISFACTION_ITEMS` の順: harvestAccuracy・harvestSpeed・environmentalAdaptability・operability・maintainability・costEfficiency・safety・dataUtilization・durability）                                                                                                     | 値の数が 9 未満なら、後ろの観点が未入力（不明）       |
| `mixedScenario()`                                    | なし                                                                                         | `merge(harvestAccuracyData('NORMAL'), harvestSpeedData('CAUTION'), environmentData({temperature: 40}), maintainabilityData('NORMAL', 'HARVESTING'), safetyData('CAUTION'))`                                                                                                                                                   | 4つのステータスが混在するデータ（ハウス）             |
| `MIXED_EXPECTED`                                     | なし                                                                                         | 収穫精度＝正常、収穫速度＝注意、環境適応性＝異常、操作性＝不明（データなし）、メンテナンス性＝正常、コスト効率＝不明（コストの入力なし）、安全性＝注意、データ活用度合い＝異常（取得が間引かれている）、耐久性＝異常（稼働時間 23h）、満足度＝不明                                                                            | 型は `ExpectedStatus`（正常・注意・異常・不明）       |

注: 数値の根拠は、ファイル内のコメント（手計算）による。`durabilityData` の NORMAL は、コードの値 26.1 × 23 = 600.3 で、コメントは「600h（26.09 × 23）」と書いている。

#### 読み切れなかった範囲

なし

### 5.7 単体・結合の補助（tests/support/、setup.ts）

単体・結合テストが共通で使う補助のコードの仕様。テストではないため、ID は付けない。内容は、コードの読み取りに基づく。

#### tests/support/builders.ts（テストデータの生成。合成データ。実データは使わない）

| エクスポート                     | 種類 | 役割・主な引数                                                                                                                                                                                                                                                                                                                                                | 使う値                                                                                                                                                                                                        |
| -------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FACILITY_ID`                    | 定数 | 設備（ハウス）の識別子                                                                                                                                                                                                                                                                                                                                        | `HOUSE-T1`                                                                                                                                                                                                    |
| `ROBOT_ID`                       | 定数 | 設備（ロボット）の識別子                                                                                                                                                                                                                                                                                                                                      | `ROBOT-T1`                                                                                                                                                                                                    |
| `SENSOR_ID`                      | 定数 | 設備（センサー）の識別子                                                                                                                                                                                                                                                                                                                                      | `SENSOR-T1`                                                                                                                                                                                                   |
| `ROBOT_EXTERNAL_ID`              | 定数 | ロボットの、ファイルの中の識別子                                                                                                                                                                                                                                                                                                                              | `ROBOT-SAMPLE-01`                                                                                                                                                                                             |
| `SENSOR_EXTERNAL_ID`             | 定数 | センサーの、ファイルの中の識別子                                                                                                                                                                                                                                                                                                                              | `SENSOR-SAMPLE-01`                                                                                                                                                                                            |
| `equipmentSet(createdAt?)`       | 関数 | ハウス・ロボット・センサーの 3 設備（`Equipment[]`）を作る。引数 `createdAt` は作成日時（既定 `2026-10-01T00:00:00.000Z`）。                                                                                                                                                                                                                                  | 設備名: ハウス = `テストハウス`、ロボット = `テストロボット`、センサー = `テストセンサー`。ロボット・センサーは、`facilityId` = `HOUSE-T1`、`externalId` = 上の外部 ID。すべて `isDeleted: false`             |
| `statusCodeMap()`                | 関数 | テスト用のステータスコード定義（`STATUS_CODE_FIXTURES`。`src/backend/application/seed/initial-data.ts` の `INITIAL_STATUS_CODES` と同じ内容を、`builders.ts` に持つ。ドメインのテストが application に依存しないため）を、コード → 定義の `Map` にして返す。                                                                                                                                                                                                                  | 初期データの定義                                                                                                                                                                                              |
| `ObservationOverrides`           | 型   | `observation()` の引数。`itemKey`・`value`（必須。値は数値・文字列・null）、`equipmentId`・`observedAt`・`receivedAt`・`source`・`quality`・`isDeleted`（省略可）。                                                                                                                                                                                           |                                                                                                                                                                                                               |
| `observation(overrides)`         | 関数 | 観測値（`Observation`）を 1 件作る。カテゴリは、項目 `itemKey` から決める（`statusCode` は `STATUS`。それ以外は、カテゴリ `HARVEST`・`OPERATION`・`ENVIRONMENT`・`OPERABILITY`・`SAFETY`・`COST`・`FAILURE`・`SATISFACTION` の順に、項目カタログ `itemsOfCategory` から探す）。どのカテゴリにもなければ、`カタログにない項目です: <itemKey>` で例外を投げる。 | 既定値: 設備 = `ROBOT-T1`、`observedAt` = `2026-10-09T02:00:00.000Z`（日本時間 11:00。TEST_NOW の 1 時間前）、`source` = `AUTO_IMPORT`、`quality` = `VALID`、`receivedAt` = `observedAt`、`isDeleted` = false |
| `observations(values, options?)` | 関数 | 項目キー → 値の組から、同じ時刻・同じ設定（`options`: `ObservationOverrides` から `itemKey`・`value` を除いたもの）の観測値の配列を作る。                                                                                                                                                                                                                     | 上と同じ既定値                                                                                                                                                                                                |
| `must(value, message?)`          | 関数 | 値が `undefined` なら例外を投げ、そうでなければ値を返す（テストの前提の確認）。                                                                                                                                                                                                                                                                               | 既定のメッセージ: `テストの前提が成り立っていません`                                                                                                                                                          |

#### tests/support/test-context.ts（テスト用の組み立て。時計の固定・連番の識別子・ログなし・メモリ上のデータ）

| エクスポート                                                       | 種類       | 役割・主な引数                                                                                                                                                                                                                                                                        | 使う値                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_USER`                                                        | 定数       | テスト用の初期ユーザー（ダミーの認証情報）。定義は `tests/support/test-constants.ts`。ここから再公開する                                                                                                                                                                                                                                            | `userId` = `test-user`、`userName` = `テストユーザー`、`password` = `Dummy-Passw0rd-test`                                                                                                                                                                                                                                                                                                           |
| `TEST_NOW`                                                         | 定数       | 固定する現在時刻（日本時間 2026-10-09 12:00）。定義は `tests/support/test-constants.ts`。ここから再公開する                                                                                                                                                                                                                                         | `new Date('2026-10-09T03:00:00Z')`                                                                                                                                                                                                                                                                                                                                                                  |
| `TestContext`                                                      | 型         | テスト用の組み立ての結果。`container`・`app`（Hono）・`clock`（`ControllableClock`）・`config`・`fileServerDirectory`・`login()`・`request()`・`placeFixture()`・`placeFile()` を持つ。                                                                                               |                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TestContextOptions`                                               | 型         | `createTestContext` の引数。`env`（設定の上書き）・`now`（時計の初期値）・`logger`（ログの出力先。ログに秘密情報が含まれないことの検証用。省略時は何も出力しない）。                                                                                                                  |                                                                                                                                                                                                                                                                                                                                                                                                     |
| `createTestContext(options?)`                                      | 非同期関数 | 一時ディレクトリ（`os.tmpdir()` 配下の `smart-farm-test-*`）をモックのファイルサーバーとして作り、設定（`parseConfig`）・制御できる時計・連番の識別子・ロガーでコンテナ（`createContainer`）を作って初期化（`initialize()`）し、アプリ（`createApp`）を作って、`TestContext` を返す。 | 設定: `APP_MODE` = `test`、`PERSISTENCE` = `memory`、`FILE_SERVER_DIR` = 一時ディレクトリ、`INITIAL_USER_ID`・`INITIAL_USER_NAME`・`INITIAL_USER_PASSWORD` = `TEST_USER` の値、`INGESTION_RETRY_BASE_DELAY_MS` = `1000`（`options.env` で上書き可）。時計の初期値 = `options.now` または `TEST_NOW`。識別子 = `createSequentialIdGenerator('test')`。ロガー = `options.logger` または `NULL_LOGGER` |
| `TestContext.login()`                                              | メソッド   | `POST /api/v1/auth/login`（`TEST_USER` の認証情報）を呼び、アクセストークンを返す。                                                                                                                                                                                                   | `TEST_USER`                                                                                                                                                                                                                                                                                                                                                                                         |
| `TestContext.request(path, options?)`                              | メソッド   | 認証つきのリクエスト（`/api/v1` を前に付ける）を、アプリへ直接送る（`app.request`）。引数 `options`: `method`（既定 `GET`）・`body`（JSON。指定すると `content-type: application/json`）・`token`（省略すると `login()` で得る）・`headers`（追加のヘッダー）。                       |                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TestContext.placeFixture(sourceId, fixtureRelativePath, asName?)` | メソッド   | `tests/fixtures/file-server/<fixtureRelativePath>` を、モックのファイルサーバーの `<sourceId>` ディレクトリへコピーする（名前は `asName` または元のファイル名）。                                                                                                                     |                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TestContext.placeFile(sourceId, name, content)`                   | メソッド   | 任意の内容のファイルを、モックのファイルサーバーの `<sourceId>` ディレクトリに書く（UTF-8）。                                                                                                                                                                                         |                                                                                                                                                                                                                                                                                                                                                                                                     |
| `addUserAndLogin(context, user)`                                   | 非同期関数 | ユーザー（`userId`・`role`・`password` は省略可）をリポジトリに直接保存し（`userName` は `userId` と同じ。`createdAt` は `TEST_NOW`）、ログインして、アクセストークンを返す（ロールごとの認可の検証用）。                                                                             | 既定のパスワード: `Dummy-Passw0rd-extra`                                                                                                                                                                                                                                                                                                                                                            |
| `withEquipment(options?)`                                          | 非同期関数 | `createTestContext` に、設備の一式（`equipmentSet()`）を登録した組み立て（手順8で、結合テストの複製を集約） |
| `errorOf(response)`                                                | 非同期関数 | エラー応答（共通形式）の本文を、スキーマで検証して取り出す（同上） |
| `THREE_ROLES_JSON`                                                 | 定数       | 3 ロール（管理者・評価者・閲覧者）の設定の例（JSON 文字列。ロールの分け方は未確定（Q-017）のため、設定で切り替える）。                                                                                                                                                                | `admin`（管理者）: `equipment:manage`・`ingestion:configure`・`ingestion:run`・`status-code:manage`・`manual-entry:write`・`criteria:edit`・`user:manage`・`audit:read`。`evaluator`（評価者）: `manual-entry:write`・`criteria:edit`・`ingestion:run`・`audit:read`。`viewer`（閲覧者）: 権限なし                                                                                                  |


#### tests/support/test-constants.ts・fixtures-path.ts（定数だけの補助）

アプリ全体の組み立て（`test-context.ts`）に依存せずに使えるよう、定数だけを分けたファイル（Sprint1 の取り込みで切り出した。12章）。

| ファイル | エクスポート | 役割 |
| -------- | ------------ | ---- |
| `tests/support/test-constants.ts` | `TEST_USER`（定数） | テスト用の初期ユーザー（userId `test-user`、名前、ダミーのパスワード） |
| | `TEST_NOW`（定数） | 固定する現在時刻（日本時間 2026-10-09 12:00） |
| `tests/support/fixtures-path.ts` | `FIXTURES_DIRECTORY`（定数） | フィクスチャ（合成データ）のディレクトリ（`tests/fixtures`） |
#### tests/support/viewpoint-fixtures.ts（観点の詳細・推移・満足度・元データの画面のテスト用の応答データ。合成データ）

内部の定数: `HOUSE` = 設備 ID `HOUSE-01`（ハウス）。

| エクスポート                             | 種類 | 役割・主な引数                                                                                                                                                                  | 使う値                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `diagnosis(overrides?)`                  | 関数 | 期間ごとの診断（`HorizonDiagnosis`）を作る。引数は一部の上書き。                                                                                                                | 既定: `horizon` = `LONG`、`periodDays` = 7、`status` = `CAUTION`、診断メッセージ「環境適応性: 注意。温度 27.0℃（注意）、湿度 60.0%（正常）」、推奨対応「確認が望ましい状態です。ハウスの環境を現場で確認し、調整してください」、`statusDetail` = null、`isCustomCriteria` = false、`criteriaVersion` = `DEFAULT`、評価の期間 = `2026-10-02T03:00:00.000Z` 〜 `2026-10-09T03:00:00.000Z`、`evaluatedAt` = `2026-10-09T03:00:00.000Z`                                                                                             |
| `detail(overrides?)`                     | 関数 | 観点の詳細（`ViewpointDetailResponse`。環境適応性）を作る。引数は一部の上書き。                                                                                                 | ハウス `HOUSE-01`・観点 `environmentalAdaptability`（環境適応性）・`LONG`（7 日）・短期あり（`hasShortHorizon`）。短期の診断 = 正常（「環境適応性: 正常。温度 20.0℃（正常）」、`periodDays` = null、評価の開始 `2026-10-08T03:00:00.000Z`）。長期 = `diagnosis()`（注意）。指標: 温度 27（注意・主）、湿度 60（正常・主）、照度 null（不明・主）、CO2 900（状態なし・主でない）。判断基準 = `getDefaultCriteria('environmentalAdaptability')`。`usesStatusIndicator` = false、`radar` = null                                    |
| `speedDetail(overrides?)`                | 関数 | ステータスコードで判定する観点（収穫速度。`harvestSpeed`）の詳細を作る（`detail` を上書き）。                                                                                   | `statusDetail` = コード `HARVESTING`・名称「収穫中」・カテゴリ `NORMAL`。状態 `NORMAL`。短期なし（`short` = null）。長期 = 正常・独自の判断基準（`isCustomCriteria` = true）。指標: `averageSecondsPerFruit` = 36（正常・主）。判断基準 = 収穫速度の既定値に `version: 'V2'`・`isDefault: false`。`usesStatusIndicator` = true                                                                                                                                                                                                  |
| `satisfactionDetail(scores, overrides?)` | 関数 | 満足度の詳細を作る。引数 `scores` は、9 観点（順に、収穫精度・収穫速度・環境適応性・操作性・メンテナンス性・コスト効率・安全性・データ活用度合い・耐久性）の 1〜5 または null。 | 総合満足度: 9 観点すべてが入力済みなら、平均（小数第 1 位に丸める）。1 つでも null があれば null。状態: null → `UNKNOWN`、4 以上 → `NORMAL`、3 以上 4 未満 → `CAUTION`、3 未満 → `ERROR`。観点 `satisfaction`・名称「満足度」・`hasShortHorizon` = false。診断メッセージ「満足度: <状態>」、推奨対応「満足度の低い観点について、農作業者から所感を聞き取ってください」。指標 `overallSatisfaction`。`radar` = 9 観点の `viewpointId`・名称・`score`（`scores[i]` または null）。判断基準 = `getDefaultCriteria('satisfaction')` |
| `series(overrides?)`                     | 関数 | 推移（`SeriesResponse`。環境適応性・長期・日ごと）を作る。                                                                                                                      | `horizon` = `LONG`、`periodDays` = 7、`bucket` = `DAY`、期間 = `2026-10-02T15:00:00.000Z` 〜 `2026-10-09T03:00:00.000Z`。系列: 温度（主。7 点。日付 02〜08 の 15:00Z。値 = 20 + 添字、ただし 3 点目（添字 2）は null。平均 23.5）、湿度（主。7 点とも null。平均 null）、CO2（主でない。7 点とも 900。平均 900）。ステータスの履歴: 初期 `NORMAL`、`2026-10-06T03:00:00.000Z` に `CAUTION` へ変化。フィードバック: 短期 = `diagnosis({ horizon: 'SHORT', periodDays: null, status: 'NORMAL' })`、長期 = `diagnosis()`           |
| `observationList(overrides?)`            | 関数 | 計測データの一覧の応答（`ObservationListResponse`）を作る。`nextCursor` = null。                                                                                        | 5 件（共通: 環境情報・自動取り込み・有効・`receivedAt` = `2026-10-09T02:00:00.000Z`・削除なし）: ①SENSOR-01 の温度 27.5（`2026-10-09T02:00:00.000Z`）②ROBOT-01 の statusCode `HARVESTING`（カテゴリ STATUS。01:00Z）③ROBOT-01 の harvestCount null（カテゴリ HARVEST・品質 MISSING・手動入力。00:00Z）④SENSOR-01 の照度 30000（品質 LATE。10/08 23:00Z）⑤設備 `GONE-01` の項目 `customUnknownItem`、値 `UNDEFINED_CODE`（カテゴリ STATUS・品質 INVALID。10/08 22:00Z。カタログにない項目・存在しない設備の例）                  |
| `STATUS_CODES_RESPONSE`                  | 定数 | ステータスコードの一覧の応答。                                                                                                                                                  | `HARVESTING`（収穫中・NORMAL）、`FALLEN`（転倒（姿勢異常）・ERROR）。いずれも `isDeleted` = false                                                                                                                                                                                                                                                                                                                                                                                                                               |

#### tests/support/frontend.ts（フロントエンドのテスト用の補助: API のスタブ（fetch）、応答のデータ、セッション）

| エクスポート                           | 種類 | 役割・主な引数                                                                                                                                                                                                                                            | 使う値                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FakeRequest`                          | 型   | スタブが受け取った要求の記録。`method`・`path`（先頭の `/api/v1` を除く）・`query`（`URLSearchParams`）・`body`（文字列の本文を JSON として解析した値。なければ `undefined`）・`authorization`（ヘッダー）・`ifNoneMatch`（条件つき GET の前回の ETag）。 |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `FakeHandler`                          | 型   | `(request) => Response \| Promise<Response> \| undefined`。                                                                                                                                                                                               |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `jsonResponse(body, status = 200)`     | 関数 | JSON の応答（`content-type: application/json`）を作る。                                                                                                                                                                                                   | 既定のステータス 200                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `errorResponse(status, code, message)` | 関数 | エラー応答（本文 `{ error: { code, message } }`）を作る。                                                                                                                                                                                                 |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `createFakeFetch(handler)`             | 関数 | API のスタブ（`vi.fn` の fetch 関数 `fetchFn`）と、呼び出しの記録 `calls`（`FakeRequest[]`）を返す。ハンドラが `undefined` を返した要求は、404（コード `NOT_FOUND`・メッセージ「見つかりません」）にする。                                                | アドレスの基準 `http://localhost`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `createMemorySession(initial = null)`  | 関数 | メモリ上のセッション（`SessionAccess`。`get`・`set`・`clear` と、`current`）を作る。引数は初期のログイン応答。                                                                                                                                            |                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `WORKER_LOGIN`                         | 定数 | 農作業者のログイン応答（`LoginResponse`）。                                                                                                                                                                                                               | アクセストークン `access-token-1`、更新トークン `refresh-token-1`（ダミー）、アクセストークンの期限 `2026-10-09T03:30:00.000Z`、更新トークンの期限 `2026-10-16T03:00:00.000Z`。利用者 `worker-1`・「農作業者A」・ロール `worker`・権限 `equipment:manage`、`equipment:view-all`、`ingestion:read`、`user:manage`                                                                                                                                                                |
| `VIEWER_LOGIN`                         | 定数 | 閲覧者のログイン応答（`WORKER_LOGIN` を元に変更）。                                                                                                                                                                                                       | 利用者名「閲覧者B」・ロール `viewer`・権限なし                                                                                                                                                                                                                                                                                                                                                                                          |
| `equipmentTree()`                      | 関数 | 設備の階層（`EquipmentTreeResponse`）を作る。                                                                                                                                                                                                             | ハウス「ハウス1」`HOUSE-01`の下に、ロボット「収穫ロボット1」`ROBOT-01`・センサー「環境センサー1」`SENSOR-01`。作成日時 `2026-10-01T00:00:00.000Z`                                                                                                                                                                                                                                                                                       |
| `card(overrides?)`                     | 関数 | ダッシュボードの観点のカード（`ViewpointCard`）を作る。                                                                                                                                                                                                   | 既定: 観点 `safety`（安全性）・状態 `NORMAL`（短期・長期とも）・指標 `emergencyStopPerHour` = 0、`nearMissPerHour` = null・診断メッセージ「安全性: 正常。緊急停止頻度 0.000回/時間（正常）」・推奨対応「現在の状態を維持し、引き続き推移を確認してください」・評価の期間 `2026-10-02T03:00:00.000Z` 〜 `2026-10-09T03:00:00.000Z`・`horizonUsed` = `LONG`                                                                               |
| `dashboard(overrides?)`                | 関数 | ダッシュボードの応答（`DashboardResponse`）を作る。                                                                                                                                                                                                       | `HOUSE-01`・長期 7 日・`evaluatedAt` = `2026-10-09T03:00:00.000Z`・`lastReceivedAt` = `2026-10-09T02:55:00.000Z`・鮮度 `FRESH`・古いとみなす閾値 45 分。件数 {正常 1・注意 1・異常 0・不明 1}。観点 3 件: 安全性（既定）、収穫速度（注意。指標 `averageSecondsPerFruit` = 72・`travelStoppedRatePercent` = 2・ステータス `HARVESTING`（収穫中）・独自の判断基準）、満足度（不明。短期 null・長期 `UNKNOWN`・指標なし・評価の期間 null） |

#### tests/support/management-frontend.ts（通知・手動入力・設定・管理系の画面（SC-05〜SC-15）の単体テストの補助）

`frontend.ts`・`viewpoint-fixtures.ts` のスタブ・データを使う。

| エクスポート                                    | 種類 | 役割・主な引数                                                                                                                                                                                                      | 使う値                                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RouteHandler`                                  | 型   | `(request: FakeRequest) => Response \| Promise<Response> \| undefined`                                                                                                                                              |                                                                                                                                                                                                                                                                            |
| `Routes`                                        | 型   | `METHOD /path` → ハンドラの対応（読み取り専用）。                                                                                                                                                                   |                                                                                                                                                                                                                                                                            |
| `FULL_LOGIN`                                    | 定数 | 全権限を持つ利用者（農作業者）のログイン応答。                                                                                                                                                                      | トークン・期限は `WORKER_LOGIN` と同じ値。利用者 `worker-1`・「農作業者A」・ロール `worker`・権限 = `PERMISSIONS`（`src/shared/constants/permissions.ts`）の全部                                                                                                           |
| `READ_ONLY_LOGIN`                               | 定数 | 権限のない利用者（閲覧者）のログイン応答。                                                                                                                                                                          | 「閲覧者B」・ロール `viewer`・権限なし                                                                                                                                                                                                                                     |
| `loginWith(permissions)`                        | 関数 | 一部の権限だけを持つ利用者のログイン応答（`FULL_LOGIN` の権限を差し替え）。                                                                                                                                         |                                                                                                                                                                                                                                                                            |
| `withBaseRoutes(routes = {})`                   | 関数 | 共通のルートに、テストごとのルートを重ねたハンドラ（`FakeHandler`）を返す。テストごとのルートが優先。                                                                                                               | 共通のルート: `GET /equipment` = `equipmentTree()`、`GET /notifications/unread-count` = `{ unreadCount: 0 }`、`GET /status-codes` = `STATUS_CODES_RESPONSE`                                                                                                                |
| `RenderOptions`                                 | 型   | `login`（ログイン応答。省略時 `FULL_LOGIN`）・`pushBrowser`（Web Push のブラウザの代役。省略可）。                                                                                                                  |                                                                                                                                                                                                                                                                            |
| `renderApp(path, routes = {}, options = {})`    | 関数 | `window.history.pushState` で `path` へ移動し、メモリ上のセッション・API のスタブ（`withBaseRoutes(routes)`）で `App` を描画する。`createFakeFetch` の結果（`fetchFn`・`calls`）と、`render` の結果を合わせて返す。 |                                                                                                                                                                                                                                                                            |
| `callsOf(calls, method, path)`                  | 関数 | 記録から、指定のメソッド・パスの呼び出しだけを返す。                                                                                                                                                                |                                                                                                                                                                                                                                                                            |
| `noContent()`                                   | 関数 | 204（本文なし）の応答を返す。                                                                                                                                                                                       |                                                                                                                                                                                                                                                                            |
| `notification(overrides?)`                      | 関数 | 通知（`NotificationItem`）を作る。                                                                                                                                                                                  | 既定: `notificationId` = `n-1`、種別 `STATUS_CHANGE`、観点 `environmentalAdaptability`、設備 `HOUSE-01`、状態 `ERROR`、メッセージ「【異常】環境適応性（ハウス1）: 環境適応性: 異常。温度 40.0℃（異常）」、`createdAt` = `2026-10-09T02:00:00.000Z`、`readState` = `UNREAD` |
| `manualEntry(overrides?)`                       | 関数 | 手動入力（`ManualEntry`）を作る。                                                                                                                                                                                   | 既定: `entryId` = `e-1`、設備 `ROBOT-01`、カテゴリ `FAILURE`、計測日時 `2026-10-09T02:00:00.000Z`、項目 `failureCount` = 2・`recoveryMinutes` = 90、備考「ケーブルを交換した」、入力者 `worker-1`、作成・更新 `2026-10-09T02:05:00.000Z`、`isDeleted` = false              |
| `errorBody(status, code, message, fields = [])` | 関数 | エラー応答を作る。`fields`（`{ name, message }` の配列）が空でなければ、本文の `error` に `fields` を付ける。                                                                                                       |                                                                                                                                                                                                                                                                            |
| `at(items, index)`                              | 関数 | 配列の指定の位置の要素を返す。なければ、例外（`テストの前提: <index> 番目の要素がある`）。                                                                                                                          |                                                                                                                                                                                                                                                                            |

#### tests/support/response.d.ts（型の宣言のみ）

| 宣言                                                             | 役割                                                                                                                                                                             |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `declare global { interface Body { json(): Promise<unknown> } }` | テストでは、応答の本文（JSON）を、検証前の値（`unknown`）として扱う。標準の型（`any`）のままでは、検証せずに値を使えるため、型を絞る。値のコードは含まない（`export {}` のみ）。 |

#### tests/unit/frontend/setup.ts（フロントエンドの単体テストの共通の準備）

- 適用範囲: `vitest.config.ts` の、フロントエンドのテストのプロジェクト（環境 `jsdom`。対象 `tests/unit/frontend/**/*.test.{ts,tsx}`）の `setupFiles` に指定されている。
- `createMemoryStorage()`（内部の関数）: `Map` を使った、メモリ上の `Storage`（`length`・`clear`・`getItem`（なければ null）・`key`・`removeItem`・`setItem`）。
- `beforeEach`: `window.localStorage` を、空のメモリ上の実装に差し替える（`Object.defineProperty`。`configurable`・`writable`）。理由（コードのコメント）: Node の実験的な localStorage が jsdom のものを隠すことがあるため。テストを互いに独立させる。
- `afterEach`: `@testing-library/react` の `cleanup()` で、描画した内容を片付ける（テストを互いに独立させる）。
- 使う値: なし（ダミーの認証情報・時刻は使わない）。

### 5.8 合成データと設定

#### tests/fixtures/file-server/（合成データ。6ファイル）

ファイルサーバーのモックの取り込み元（`robot`・`environment-sensor`）に置く、ダミーの設備データ。ファイル内の設備の識別子は `ROBOT-SAMPLE-01`（ロボット）と `SENSOR-SAMPLE-01`（環境センサー）。観測日時はすべて 2026-10-09 の UTC 01:00〜02:15（日本時間 10:00〜11:15）。E2E では `tests/e2e/support/app.ts` の `placeFixture(sourceId, fixture)` が、`test-result/e2e-file-server/<取り込み元>/` へコピーする（ファイル名は `fixture` の最後の要素。`asName` を指定すると、その名前）。

| ファイル                                              | 種別                           | 内容（何を表す合成データか）                                                                                                                                                                                                   | 件数          | 不正・欠損の箇所                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `robot/robot-sample-001.json`                         | 正常                           | ロボット `ROBOT-SAMPLE-01` の JSON。`robotId` と `records` の配列。項目は `timestamp`・`harvestCount`・`harvestSecondsPerFruit`・`operatingHours`・`standbyHours`・`harvestOperatingHours`・`travelStoppedHours`・`statusCode` | レコード 2 件 | なし。1件目 `2026-10-09T01:00:00Z`（harvestCount 12、harvestSecondsPerFruit 45.0、operatingHours 0.25、standbyHours 0.02、harvestOperatingHours 0.15、travelStoppedHours 0.003、statusCode HARVESTING）。2件目 `01:15:00Z`（11、47.5、0.25、0.03、0.14、0.004、RUNNING）                                                                                                   |
| `robot/robot-sample-002-partial.json`                 | 一部不正                       | ロボット `ROBOT-SAMPLE-01` の JSON。正常と不正のレコードが混在                                                                                                                                                                 | レコード 4 件 | 1件目 `01:30:00Z` は正常（harvestCount 10、operatingHours 0.25、harvestOperatingHours 0.15、travelStoppedHours 0.003、statusCode HARVESTING）。2件目 `01:45:00Z` は harvestCount が -3（負の値）、statusCode が `UNDEFINED_CODE`（未定義のコード）。3件目 `02:00:00Z` は harvestCount が null（欠損）、operatingHours 0.25。4件目は `timestamp` がなく harvestCount 5 のみ |
| `robot/robot-sample-003-broken.json`                  | 壊れたファイル                 | JSON が途中で切れている（`{ "robotId": "ROBOT-SAMPLE-01", "records": [ { "timestamp": "2026-10-09T02:15:00Z", "harvestCount": ` で終わる）                                                                                     | 解釈不能      | JSON として不正（閉じていない）                                                                                                                                                                                                                                                                                                                                            |
| `environment-sensor/sensor-sample-001.csv`            | 正常（一部欠損の値を含む）     | 環境センサー `SENSOR-SAMPLE-01` の CSV。ヘッダー `sensor_id,timestamp,temperature_c,humidity_pct,illuminance_lx,co2_ppm`                                                                                                       | データ行 3 行 | 3行目（`01:30:00Z`）の `temperature_c` が空（欠損）。1行目 `01:00:00Z`（21.5、58.0、30000、880）、2行目 `01:15:00Z`（22.0、57.5、31000、890）、3行目（空、59.0、29500、900）                                                                                                                                                                                               |
| `environment-sensor/sensor-sample-002-invalid.csv`    | 一部不正                       | 同じヘッダーの CSV。不正な行を含む                                                                                                                                                                                             | データ行 3 行 | 1行目 `01:45:00Z` は `temperature_c` が `abc`（数値でない）、`humidity_pct` が 120（範囲外の値）。2行目 `02:00:00Z` は列が不足（`sensor_id,timestamp,temperature_c` の3列のみ）。3行目は `sensor_id` が `SENSOR-UNKNOWN-99`（未登録の識別子）で、他の項目は 22.0、50、30000、880                                                                                           |
| `environment-sensor/sensor-sample-003-bad-header.csv` | 壊れたファイル（ヘッダー不正） | ヘッダーが `id,time,temp` で、期待する列名と異なる CSV                                                                                                                                                                         | データ行 1 行 | ヘッダー行が不正（`sensor_id`・`timestamp` などの列名がない）。データ行は `SENSOR-SAMPLE-01,2026-10-09T02:00:00Z,22.0`                                                                                                                                                                                                                                                     |

注: ここに書いたのは、ファイルの内容の事実。どのテストがどのファイルを使うかは、各テストファイルの断片に書く。

#### playwright.config.ts（E2E）

- テストの置き場所: `testDir: './tests/e2e'`
- `testMatch`: `/(?:UC-\d{2}|scenario)-[a-z0-9-]+\.ts$/`（`UC-NN-...ts` と `scenario-...ts`）
- `outputDir`: `./test-result/e2e`（`E2E_PORT_OFFSET` を指定したインスタンスは、`./test-result/e2e-<ずらした値>`。HTML レポートも同様）
- `fullyParallel: false`、`workers: 1`（1 つのインスタンスの中。並列は、複数のインスタンスで行う。`pnpm test:e2e:parallel`。dev_spec.md 6 章）
- `reporter`: `list` と `html`（`outputFolder: './test-result/playwright-report'`、`open: 'never'`）
- `use`: `baseURL` は `http://127.0.0.1:5173`（フロントエンド。バックエンドは 8787）、`video: 'off'`（既定。`E2E_VIDEO=1` のときだけ `{ mode: 'on', size: { width: 1280, height: 720 } }`）、`screenshot: 'on'`、`trace: 'retain-on-failure'`、`locale: 'ja-JP'`、`timezoneId: 'Asia/Tokyo'`
- `projects`: `chromium` のみ（`devices['Desktop Chrome']`、viewport 1280x720）
- `webServer`（2つ。どちらも `reuseExistingServer: false`。バックエンドは `timeout: 60000`、フロントエンドは `timeout: 300000`〔本番ビルドを含む〕）
  - バックエンド: `node --disable-warning=ExperimentalWarning src/backend/runtime/main.ts`、待機 URL は `http://127.0.0.1:8787/health`。環境変数は次のとおり。

    | 環境変数                        | 値                                                                                                                                    | ダミーか                                         |
    | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
    | `APP_MODE`                      | `test`                                                                                                                                | 設定値                                           |
    | `PORT`                          | `8787`                                                                                                                                | 設定値                                           |
    | `PERSISTENCE`                   | `memory`                                                                                                                              | 設定値                                           |
    | `FILE_SERVER_DIR`               | `test-result/e2e-file-server`                                                                                                         | 設定値（ファイルサーバーのモックの場所）         |
    | `SEED_MODE`                     | `NONE`                                                                                                                                | 設定値                                           |
    | `INITIAL_USER_ID`               | `E2E_USER.userId` = `e2e-user`                                                                                                        | ダミー                                           |
    | `INITIAL_USER_NAME`             | `E2E_USER.userName` = `E2Eテスト用ユーザー`                                                                                           | ダミー                                           |
    | `INITIAL_USER_PASSWORD`         | `E2E_USER.password` = `Dummy-Passw0rd-e2e`                                                                                            | 明らかにダミー（e2e-user.ts のコメントにも明記） |
    | `LOG_LEVEL`                     | `warn`                                                                                                                                | 設定値                                           |
    | `INGESTION_RETRY_BASE_DELAY_MS` | `10`                                                                                                                                  | 設定値                                           |
    | `ROLE_DEFINITIONS_JSON`         | `E2E_ROLE_DEFINITIONS_JSON`（`{...DEFAULT_ROLE_CONFIG, "viewer":{"name":"閲覧者","permissions":["ingestion:read"]}}`） | 設定値                                           |
    | `INITIAL_USER_ROLE`             | `admin`                                                                                                                              | 設定値                                           |
    | `WEB_PUSH_PUBLIC_KEY`           | Base64 文字列（デコードすると `dummy-web-push-public-key-for-e2e-0123456789-abcdefghijklmnop-qrs`）                                   | ダミー（コメントにも「公開鍵（ダミー）」とある） |

  - フロントエンド: `node ../../node_modules/vite/bin/vite.js build --outDir <出力先> --emptyOutDir && node ../../node_modules/vite/bin/vite.js preview --outDir <出力先> --host 127.0.0.1 --port 5173 --strictPort`（`cwd: src/frontend`。出力先は `test-result/e2e-dist`）、待機 URL は `http://127.0.0.1:5173`。環境変数 `E2E_DEV_SERVER=1` のときは `node ../../node_modules/vite/bin/vite.js`（開発サーバー）、`E2E_FRONTEND_DIST` があるときは、ビルドせずに、そのディレクトリを配信する。環境変数の指定なし

#### vitest.config.ts（単体・結合）

- プロジェクト（2つ）
  - `node`: 環境 `node`。include は `tests/unit/shared/**/*.test.ts`・`tests/unit/backend/**/*.test.ts`・`tests/integration/**/*.test.ts`
  - `frontend`: 環境 `jsdom`。include は `tests/unit/frontend/**/*.test.{ts,tsx}`。setupFiles は `tests/unit/frontend/setup.ts`
- カバレッジ: provider `v8`、`reportsDirectory: './test-result/coverage'`、reporter は `text-summary`・`html`・`lcov`・`json-summary`
- 対象（include）: `src/**/*.{ts,tsx}`
- 除外（exclude）: `src/**/*.d.ts`、`src/frontend/main.tsx`、`src/backend/runtime/main.ts`、`src/frontend/vite.config.ts`（コメントの理由: 型定義のみ／ロジックを持たない起動のみのエントリ／ビルド・開発サーバーの設定）
- しきい値（thresholds）: lines 95、branches 95、functions 95、statements 95（コメント: test-policy.md の 90% より厳しい値を採用）

#### 読み切れなかった範囲

なし

## 6. UC・FR・NFR とテストの対応（トレーサビリティ）

- 対応の根拠: use-cases.md の各 UC の「関連する要求」の欄（RQ・FR・NFR の番号）。FR・NFR の番号は、この欄に書かれているものだけを使う（番号の内容は、[functional-requirements.md](../docs/10_design/requirements/functional-requirements.md)・[non-functional-requirements.md](../docs/10_design/requirements/non-functional-requirements.md)）。
- テストと UC の対応: E2E は、ファイル名の UC 番号。単体・結合は、4章の各ファイルの「関連する UC」の記載。
- 「UC に直接対応しない基盤」の単体・結合テストは、この表に現れない（4章を参照）。

### 6.1 UC とテストの対応

| UC    | ユースケース                                       | E2E（ファイル・件数）                        | 関連する単体・結合テスト（4章の「関連する UC」の記載による）                                                                                                                                                                                                                                                  |
| ----- | -------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UC-01 | 観点別の状態をダッシュボードで確認する             | `UC-01-view-dashboard.ts`（33 件）           | `unit/shared/shared.test.ts`、`unit/frontend/api-client.test.ts`、`unit/frontend/app.test.tsx`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/api.test.ts`、`integration/evaluation-notification.test.ts`、`integration/viewpoint-queries.test.ts`                                                   |
| UC-02 | 診断結果と根拠のメトリクスを確認する               | `UC-02-view-viewpoint-detail.ts`（78 件）    | `unit/shared/criteria-text.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/viewpoint-queries.test.ts`                                                                                                                                    |
| UC-03 | 状態の推移を確認する                               | `UC-03-view-trend.ts`（23 件）               | `unit/shared/criteria-text.test.ts`、`unit/backend/domain/series.test.ts`、`unit/frontend/charts.test.tsx`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/viewpoint-queries.test.ts`                                                                                                                 |
| UC-04 | 推奨アクションを確認する                           | `UC-04-view-recommended-action.ts`（20 件）  | `unit/backend/domain/viewpoint-evaluation.test.ts`、`unit/frontend/charts.test.tsx`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/evaluation-notification.test.ts`、`integration/viewpoint-queries.test.ts`                                                                                         |
| UC-05 | 異常の通知を受けて状況を確認する                   | `UC-05-check-alert.ts`（7 件）               | `unit/frontend/notifications-page.test.tsx`、`integration/api.test.ts`、`integration/evaluation-notification.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                              |
| UC-06 | 復旧対応の結果を記録する                           | `UC-06-record-recovery.ts`（31 件）          | `unit/frontend/entry-pages.test.tsx`、`integration/management-api.test.ts`                                                                                                                                                                                                                                    |
| UC-07 | 取得できないデータを手動で入力・補完する           | `UC-07-input-missing-data.ts`（43 件）       | `unit/shared/manual-entry.test.ts`、`unit/shared/shared.test.ts`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                                             |
| UC-08 | ロボットデータを自動で取り込む                     | `UC-08-import-robot-data.ts`（22 件）        | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`integration/ingestion.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                        |
| UC-09 | 環境センサーデータを自動で取り込む                 | `UC-09-import-sensor-data.ts`（27 件）       | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`integration/ingestion.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                        |
| UC-10 | 異常・注意を検知して通知する                       | `UC-10-detect-and-notify.ts`（46 件）        | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/domain/grading.test.ts`、`unit/backend/domain/measures.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`integration/evaluation-notification.test.ts`、`integration/management-api.test.ts`                                            |
| UC-11 | 農業情報基盤へデータを連携する                     | `UC-11-federate-data.ts`（14 件）            | `unit/backend/infrastructure/adapters.test.ts`、`integration/evaluation-notification.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                                                      |
| UC-12 | ハウス・ロボット・センサーの構成を管理する         | `UC-12-manage-equipment.ts`（34 件）         | `unit/shared/shared.test.ts`、`integration/application-services.test.ts`、`unit/frontend/equipment-page.test.tsx`、`integration/api.test.ts`、`integration/ingestion.test.ts`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`                                       |
| UC-13 | ログイン・ログアウトする                           | `UC-13-login-logout.ts`（37 件）             | `unit/shared/shared.test.ts`、`unit/backend/application/auth.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`unit/backend/runtime/config.test.ts`、`unit/backend/runtime/runtime.test.ts`、`unit/frontend/api-client.test.ts`、`unit/frontend/app.test.tsx`、`integration/api.test.ts` |
| UC-14 | ユーザーを管理する                                 | `UC-14-manage-users.ts`（35 件）             | `unit/shared/shared.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`unit/backend/runtime/config.test.ts`、`unit/frontend/users-page.test.tsx`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`                                                                     |
| UC-15 | 取り込みを設定し、接続テスト・即時取得を行う       | `UC-15-configure-ingestion.ts`（33 件）・`UC-15-configure-file-server-connection.ts`（12 件）・`UC-15-configure-file-server-connection.ts`（12 件）      | `unit/backend/infrastructure/adapters.test.ts`、`unit/frontend/ingestion-page.test.tsx`、`integration/ingestion.test.ts`、`integration/management-api.test.ts`                                                                                                                                                |
| UC-16 | 取り込み・連携の状況を確認する                     | `UC-16-check-ingestion-status.ts`（22 件）   | `unit/frontend/ingestion-page.test.tsx`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                                                                      |
| UC-17 | ステータスコードを管理する                         | `UC-17-manage-status-codes.ts`（30 件）      | `integration/application-services.test.ts`、`unit/frontend/status-codes-page.test.tsx`、`integration/api.test.ts`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`                                                                                                   |
| UC-18 | 入力済みデータを管理する（一覧・修正・削除・履歴） | `UC-18-manage-entries.ts`（52 件）           | `unit/shared/manual-entry.test.ts`、`unit/frontend/entry-pages.test.tsx`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                                     |
| UC-19 | 判断基準を編集する                                 | `UC-19-edit-criteria.ts`（43 件）            | `unit/shared/criteria-text.test.ts`、`unit/shared/shared.test.ts`、`unit/backend/domain/domain-rules.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`unit/frontend/criteria-edit-page.test.tsx`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`               |
| UC-20 | 取り込み済みデータを一覧で確認する                 | `UC-20-view-observations.ts`（41 件）        | `unit/shared/criteria-text.test.ts`、`unit/backend/infrastructure/seeded-data.test.ts`、`unit/frontend/observations-page.test.tsx`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/repository-contract.test.ts`、`integration/viewpoint-queries.test.ts`                                              |
| UC-21 | 満足度をレーダーチャートで確認する                 | `UC-21-view-satisfaction.ts`（33 件）        | `unit/shared/criteria-text.test.ts`、`unit/shared/shared.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/viewpoint-queries.test.ts`                                                                                                      |
| UC-22 | 通知を一覧で確認し、既読にする                     | `UC-22-manage-notifications.ts`（41 件）     | `unit/backend/infrastructure/adapters.test.ts`、`unit/frontend/notifications-page.test.tsx`、`integration/api.test.ts`、`integration/evaluation-notification.test.ts`、`integration/repository-contract.test.ts`                                                                                              |
| UC-23 | Web Push 通知を設定する                            | `UC-23-configure-web-push.ts`（31 件）       | `unit/backend/infrastructure/adapters.test.ts`、`unit/frontend/push.test.tsx`、`integration/management-api.test.ts`、`integration/repository-contract.test.ts`                                                                                                                                                |
| UC-24 | データ取り込みの失敗を通知する                     | `UC-24-notify-ingestion-failure.ts`（20 件） | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`integration/api.test.ts`、`integration/evaluation-notification.test.ts`、`integration/ingestion.test.ts`                                                                                                         |

E2E のシナリオ（`scenario-*.ts`）が通る UC は、3章の表を参照する。

### 6.2 FR・NFR と UC・テストの対応

use-cases.md の各 UC の「関連する要求」に挙げられた FR・NFR を、UC の側から引いた表。FR・NFR の内容は、functional-requirements.md・non-functional-requirements.md を参照する（ここでは番号のみ）。範囲の記載（例: FR-5.1〜FR-5.4）は、個別の番号に展開した。use-cases.md のどの UC にも現れない FR・NFR は、この表に載らない（対応するテストの有無は、この表からは分からない）。

| 要件     | 関連する UC         | E2E のテストファイル                                                                             |
| -------- | ------------------- | ------------------------------------------------------------------------------------------------ |
| FR-1.1   | UC-08               | `UC-08-import-robot-data.ts`                                                                     |
| FR-1.2   | UC-09               | `UC-09-import-sensor-data.ts`                                                                    |
| FR-1.3   | UC-08・UC-09・UC-15 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`、`UC-15-configure-ingestion.ts`      |
| FR-1.4   | UC-15               | `UC-15-configure-ingestion.ts`                                                                   |
| FR-1.5   | UC-15               | `UC-15-configure-ingestion.ts`                                                                   |
| FR-1.6   | UC-08・UC-09        | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`                                      |
| FR-1.7   | UC-15               | `UC-15-configure-ingestion.ts`                                                                   |
| FR-1.8   | UC-16               | `UC-16-check-ingestion-status.ts`                                                                |
| FR-1.9   | UC-08・UC-09・UC-24 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`、`UC-24-notify-ingestion-failure.ts` |
| FR-1.10  | UC-08・UC-09        | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`                                      |
| FR-1.11  | UC-08・UC-09        | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`                                      |
| FR-1.12  | UC-08・UC-09        | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`                                      |
| FR-2.1   | UC-12               | `UC-12-manage-equipment.ts`                                                                      |
| FR-2.2   | UC-12               | `UC-12-manage-equipment.ts`                                                                      |
| FR-2.3   | UC-12               | `UC-12-manage-equipment.ts`                                                                      |
| FR-2.4   | UC-12               | `UC-12-manage-equipment.ts`                                                                      |
| FR-2.5   | UC-12               | `UC-12-manage-equipment.ts`                                                                      |
| FR-2.6   | UC-12               | `UC-12-manage-equipment.ts`                                                                      |
| FR-3.1   | UC-17               | `UC-17-manage-status-codes.ts`                                                                   |
| FR-3.2   | UC-17               | `UC-17-manage-status-codes.ts`                                                                   |
| FR-3.3   | UC-17               | `UC-17-manage-status-codes.ts`                                                                   |
| FR-3.4   | UC-17               | `UC-17-manage-status-codes.ts`                                                                   |
| FR-4.1.1 | UC-07               | `UC-07-input-missing-data.ts`                                                                    |
| FR-4.1.2 | UC-06               | `UC-06-record-recovery.ts`                                                                       |
| FR-4.1.3 | UC-06・UC-07        | `UC-06-record-recovery.ts`、`UC-07-input-missing-data.ts`                                        |
| FR-4.1.4 | UC-07               | `UC-07-input-missing-data.ts`                                                                    |
| FR-4.1.5 | UC-06・UC-07・UC-10 | `UC-06-record-recovery.ts`、`UC-07-input-missing-data.ts`、`UC-10-detect-and-notify.ts`          |
| FR-4.2.1 | UC-18               | `UC-18-manage-entries.ts`                                                                        |
| FR-4.2.2 | UC-18               | `UC-18-manage-entries.ts`                                                                        |
| FR-4.2.3 | UC-18               | `UC-18-manage-entries.ts`                                                                        |
| FR-5.1   | UC-01・UC-21        | `UC-01-view-dashboard.ts`、`UC-21-view-satisfaction.ts`                                          |
| FR-5.2   | UC-01・UC-02        | `UC-01-view-dashboard.ts`、`UC-02-view-viewpoint-detail.ts`                                      |
| FR-5.3   | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| FR-5.4   | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| FR-5.5   | UC-02・UC-04        | `UC-02-view-viewpoint-detail.ts`、`UC-04-view-recommended-action.ts`                             |
| FR-5.6   | UC-03               | `UC-03-view-trend.ts`                                                                            |
| FR-5.7   | UC-19               | `UC-19-edit-criteria.ts`                                                                         |
| FR-5.8   | UC-19               | `UC-19-edit-criteria.ts`                                                                         |
| FR-6.1   | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| FR-6.2   | UC-01・UC-04        | `UC-01-view-dashboard.ts`、`UC-04-view-recommended-action.ts`                                    |
| FR-6.3   | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| FR-6.4   | UC-02               | `UC-02-view-viewpoint-detail.ts`                                                                 |
| FR-6.5   | UC-03               | `UC-03-view-trend.ts`                                                                            |
| FR-6.6   | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| FR-6.7   | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| FR-6.8   | UC-20               | `UC-20-view-observations.ts`                                                                     |
| FR-6.9   | UC-21               | `UC-21-view-satisfaction.ts`                                                                     |
| FR-6.10  | UC-03               | `UC-03-view-trend.ts`                                                                            |
| FR-7.1   | UC-05・UC-10        | `UC-05-check-alert.ts`、`UC-10-detect-and-notify.ts`                                             |
| FR-7.2   | UC-10・UC-23        | `UC-10-detect-and-notify.ts`、`UC-23-configure-web-push.ts`                                      |
| FR-7.3   | UC-10               | `UC-10-detect-and-notify.ts`                                                                     |
| FR-7.4   | UC-05・UC-24        | `UC-05-check-alert.ts`、`UC-24-notify-ingestion-failure.ts`                                      |
| FR-7.5   | UC-05・UC-22        | `UC-05-check-alert.ts`、`UC-22-manage-notifications.ts`                                          |
| FR-7.6   | UC-05・UC-22        | `UC-05-check-alert.ts`、`UC-22-manage-notifications.ts`                                          |
| FR-7.7   | UC-10・UC-24        | `UC-10-detect-and-notify.ts`、`UC-24-notify-ingestion-failure.ts`                                |
| FR-8.1   | UC-11               | `UC-11-federate-data.ts`                                                                         |
| FR-8.2   | UC-11               | `UC-11-federate-data.ts`                                                                         |
| FR-8.3   | UC-11・UC-16        | `UC-11-federate-data.ts`、`UC-16-check-ingestion-status.ts`                                      |
| FR-8.4   | UC-11               | `UC-11-federate-data.ts`                                                                         |
| FR-9.1   | UC-13               | `UC-13-login-logout.ts`                                                                          |
| FR-9.2   | UC-13               | `UC-13-login-logout.ts`                                                                          |
| FR-9.3   | UC-13               | `UC-13-login-logout.ts`                                                                          |
| FR-9.4   | UC-14               | `UC-14-manage-users.ts`                                                                          |
| FR-9.5   | UC-14               | `UC-14-manage-users.ts`                                                                          |
| FR-9.6   | UC-14               | `UC-14-manage-users.ts`                                                                          |
| NFR-2.1  | UC-11               | `UC-11-federate-data.ts`                                                                         |
| NFR-2.2  | UC-11               | `UC-11-federate-data.ts`                                                                         |
| NFR-2.3  | UC-08・UC-09        | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`                                      |
| NFR-2.4  | UC-12               | `UC-12-manage-equipment.ts`                                                                      |
| NFR-3.3  | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| NFR-3.4  | UC-01               | `UC-01-view-dashboard.ts`                                                                        |
| NFR-4.4  | UC-08・UC-09        | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`                                      |
| NFR-5.1  | UC-13・UC-14        | `UC-13-login-logout.ts`、`UC-14-manage-users.ts`                                                 |
| NFR-5.4  | UC-15               | `UC-15-configure-ingestion.ts`                                                                   |
| NFR-5.7  | UC-18               | `UC-18-manage-entries.ts`                                                                        |
| NFR-6.4  | UC-16               | `UC-16-check-ingestion-status.ts`                                                                |
| NFR-7.2  | UC-02               | `UC-02-view-viewpoint-detail.ts`                                                                 |
| NFR-7.4  | UC-19               | `UC-19-edit-criteria.ts`                                                                         |
| NFR-8.2  | UC-19               | `UC-19-edit-criteria.ts`                                                                         |

## 7. テスト名と検証内容の差（まとめ）

手順8（リファクタリング）で、UC-01〜UC-24 とシナリオ（scenario-*.ts）の、テスト名・コメントと検証内容の差を解消した。解消の方法は、次の2通り。各 UC の節の「テスト名と検証内容の差」に、解消した内容を記載している。

- **検証を追加した**: テスト名が言う内容を、アサーションに追加した（期待値の書き換え・削除はしていない）
- **テスト名・コメントを、実際の検証に合わせた**: 追加するには、新しいデータ・手順が要るもの、または、同じ振る舞いを別のテストが検証しているもの。置換した名称は、各 UC の節の見出し・説明に反映している

あわせて、変更者・入力者の確認を、利用者ID の全文一致にした（`e2e-user-b` に一致しない。`tests/e2e/support/pages.ts` の `userIdText`）。

（4章の単体・結合テストの「テスト名と検証内容の差」は、本件の対象外で、変更していない。）

## 8. 手順9（後半）のレビュー指摘への対応で追加したテスト

レビュー指摘（`work/.current-session/work/review.md`）への対応で、次のテストを追加した（既存のテストの期待値の書き換え・削除・スキップはしていない。例外として、既定を変更した開発用 API の `devApiEnabled`（`tests/unit/backend/runtime/config.test.ts` の「既定値」の1か所）と、接続元の指定の入力（`tests/integration/api.test.ts` の1件の `X-Forwarded-For` の値と環境変数）は、仕様の変更に合わせた）。追加時点の件数: 単体・結合 1495 件（1280 件から増加）、E2E 763 件（759 件から 4 件増加）。

| ファイル | 対応する指摘 | 内容 |
| --- | --- | --- |
| `tests/integration/security-hardening.test.ts` | V-001・V-004〜V-009 | 開発用 API の既定無効、ユーザー削除での購読の削除、削除・パスワード再設定でのセッションの失効、信頼するプロキシの段数・接続元不明のときの試行回数の制限、入力の長さの上限 |
| `tests/integration/ingestion-reliability.test.ts` | V-017〜V-020・V-042・V-046・V-057・V-058 | ファイル単位の失敗の通知（有効・無効）、データ取得停止の通知、構造の変更の検出、タイムゾーンのない日時（TZ=UTC・Asia/Tokyo）、タイムアウト、想定外の例外、ファイルの大きさの上限、複数の取り込み元の失敗 |
| `tests/integration/runtime-resilience.test.ts` | V-042・V-044・V-052・V-056・V-097 | withTimeout・errorLogFields・スケジューラのジョブの最大実行時間・農業情報基盤と Web Push のタイムアウト・評価の設備単位の失敗の分離と直列化・内部の検証の失敗の応答（500） |
| `tests/integration/api-hardening.test.ts` | V-010・V-013・V-015・V-016・V-024・V-117 | セキュリティヘッダー、Web Push の宛先、対象の種類の検証、最後の管理者の保護、認証の事象のログ、データの新しさ |
| `tests/integration/file-source-contract.test.ts`（契約は `tests/support/file-source-contract.ts`） | V-128 | FileSourcePort の契約テストを、ファイルサーバーのモックに適用 |
| `tests/unit/backend/runtime/config.test.ts`・`runtime.test.ts` | V-001・V-002・V-007・V-011・V-041・V-133・V-143 | 開発用 API・信頼するプロキシの設定、初期ユーザーのロールの既定、Lambda の必須設定・初期化の再試行・接続元（sourceIp） |
| `tests/unit/backend/infrastructure/adapters.test.ts` | V-005・V-006・V-009・V-019・V-020 | セッションの失効・世代・掃除、失敗の記録の上限、計測日時の解釈・構造の変更の検出 |
| `tests/unit/backend/infrastructure/store-and-logging-hardening.test.ts` | V-048・V-069・V-142・V-194 | データファイルの版・破損、権限、書き込みの失敗の再試行、ロガーの堅牢化（9 件。1 件は Windows でスキップ）。プロセスの終了処理とアクセスログは、層ごとに、次の 2 行のファイルへ分割した（12章） |
| `tests/unit/backend/runtime/process-shutdown.test.ts` | V-047・V-065 | プロセスの終了処理（SIGINT・SIGTERM・未処理のエラー。5 件） |
| `tests/integration/access-log.test.ts` | V-099 | アクセスログ（認証後の操作者・対象の設備。1 件） |
| `tests/unit/backend/infrastructure/performance-structures.test.ts` | V-075・V-077・V-082・V-088・V-189・V-191 | 上位件数の選択が全件の並べ替えと同じ結果、索引・キャッシュ、日時の比較の境界、キーワード検索の判定の一致 |
| `tests/unit/backend/infrastructure/data-backup.test.ts` | V-043 | バックアップ・復元・一覧・コマンド |
| `tests/unit/backend/infrastructure/csv-parsing.test.ts` | V-196 | CSV の読み取り: `splitCsvLine` の引用符つきの値（6 ケース）、UTF-8 の BOM つきの環境センサーの CSV の見出し、引用符で囲んだ値（区切り文字を含む）の行で列の数がずれないこと（計 8 件） |
| `tests/unit/shared/criteria-range.test.ts` | V-028 | 率（%）の閾値の範囲 |
| `tests/unit/frontend/service-worker.test.ts` | V-064・V-127 | sw.js の push の本文の読み取り（失敗でも通知を表示） |
| `tests/unit/frontend/resilience.test.tsx` | V-059〜V-061・V-063・V-116・V-167 | API クライアントの JSON でない応答・タイムアウト、ポーリングの一時的な失敗の保持、タブの再表示、エラーバウンダリ、権限の表示の更新、ダッシュボードの古い内容の帯 |
| `tests/unit/frontend/accessibility.test.tsx` | V-149・V-151・V-154・V-163・V-173・V-182 | 確認ダイアログのキーボード操作、フォーカスの色のコントラスト、画面のタイトル、見出し、通知の件数の読み上げ |
| `tests/unit/frontend/input-assist.test.tsx` | V-150・V-155 | 全角の数字、検証エラーのときのフォーカスとエラーの要約 |
| `tests/unit/frontend/ui-refinements.test.tsx` | V-062・V-153・V-200 | サービスワーカーの準備の待ち時間、グラフの数値の表、ハウスの削除の確認 |
| `tests/e2e/scenario-responsive-layout.ts` | V-103・V-158 | 375px・768px 幅の主要な画面（ダッシュボード・観点の詳細・データ入力・通知・計測データ・設備・取り込み設定）の、横スクロール・重なりの検査つきのスクリーンショットと、元データの表（長い設備名・桁の多い値） |

（`tests/unit/frontend/setup.ts` に、非同期の待ちの上限（5秒）を設定した。V-101。）

## 9. 負荷テスト（`tests/stress/`）

負荷テストの仕様（共通の仕様・許容時間と根拠・データ規模・テスト・制約・実行方法）は、[stress.md](../docs/30_quality/test-spec/stress.md) を参照する。結果（`test-result/stresstest.result.log`）は、実行のたびに出力され、Git 管理外。

## 10. 手順10（負荷テスト）で追加・変更したテスト

負荷テストの結果を受けた、コードの修正（保存後の評価の対象の絞り込み、評価の実行の区切り、観測値の計測日時の順の索引）に伴い、次のテストを追加・変更した（期待値の書き換え・削除・スキップはしていない）。

| ファイル | 内容 |
| --- | --- |
| `tests/integration/evaluation-affected.test.ts`（新規） | `evaluateAffected`: ロボット指定でロボットとハウスだけを評価、ハウス指定、登録にない設備、重なった要求の設備のまとめ、全設備の要求が重なったときの全設備、手動入力の登録・修正（設備の変更）・削除での評価の対象 |
| `tests/integration/observation-time-index.test.ts`（新規） | 計測日時の順の索引: 降順・昇順の順序（同じ日時は一意キーの昇順）とページ分割が全件の並べ替えと同じ、索引ができたあとの保存（新しい一意キー・上書き・重複）の反映、多数の保存（併合）、設備・期間の絞り込みと先のページ、全消去、不正なカーソル |
| `tests/integration/management-api.test.ts`・`ingestion.test.ts` | 「評価が失敗しても、保存・取り込みの結果は成功する」の2件が、失敗させる対象のメソッドを、`evaluateAll` から `evaluateAffected`（保存後に呼ぶようになったメソッド）に変更（期待値・検証は同じ） |
| `tests/integration/ingestion.test.ts`・`ingestion-reliability.test.ts`・`evaluation-notification.test.ts`、`tests/integration/application-services.test.ts`（もとは `application-misc.test.ts`。12章） | 評価サービスのスタブに `evaluateAffected` を追加（入力のみの変更） |

## 11. 最終テスト（手順11。2026-10-12）で追加・変更したテスト

`pnpm test`（単体・結合・E2E）と `pnpm test:stress`（負荷テスト）を実行し、テストの失敗・スクリーンショットの目視で見つけた問題を、コードをあるべき姿に修正した。バグ修正は、先に再現するテストを書き、失敗を確認してから修正した。既存のテストの期待値の書き換え・削除・スキップはしていない（`ui-refinements.test.tsx` の1件は、構造の変更に合わせた検査の対象の変更。下の表）。

### 11.1 追加・変更したテスト

| ファイル | 内容 | きっかけ（再現の方法） |
| --- | --- | --- |
| `tests/integration/evaluation-affected.test.ts`（2か所）・`tests/integration/runtime-resilience.test.ts`（1か所）、補助 `tests/support/test-context.ts` の `untilEvaluationStarted()` | 「重なった評価の要求を1回にまとめる」テストで、評価の開始を待つ方法を、`setTimeout(1ms)` から、`setImmediate` を2回待つ補助に変えた。期待値は変更なし | 通しの `pnpm test` の1回目で、`evaluation-affected.test.ts` が、まれに `[3,3,3]`（期待 `[2,3,3]`）で失敗。評価は開始の直前に `setImmediate` で制御を戻すが、テストは「1ms 待てば開始済み」と仮定しており、負荷で、タイマーが先に動くと、待機中の回に合流する（テスト側の競合）。各ファイルを6回連続で実行して成功 |
| `tests/unit/frontend/accessibility.test.tsx`（1件追加） | 開発ビルド（StrictMode）でも、確認ダイアログを開くと、キャンセルにフォーカスがあり、Esc で、開く前のボタンへ戻る | 修正前に失敗を確認（フォーカスが背景の「削除」のボタンに奪われる）。修正: `ConfirmDialog` の効果の解除で、ダイアログが画面に残っているときは、フォーカスを戻さない（`form-controls.tsx`） |
| `tests/e2e/UC-12-manage-equipment.ts`（E12-030。1件追加） | キーボード（Enter）で「削除」を開くと、確認のキャンセルにフォーカスがあり、3px の実線の枠が見える。Esc で閉じ、フォーカスは「削除」へ戻る。スクリーンショット `uc12-confirm-keyboard-focus` | 手順9で「確認ダイアログのフォーカスの枠」を目視していなかった。このテストが、上の不具合（フォーカスの喪失）を、実ブラウザで再現した |
| `tests/unit/frontend/ui-refinements.test.tsx`（V-153 の1件を変更） | 推移のグラフの数値の表: 「表が `visually-hidden`」の検査を、「表が、`.visually-hidden` の枠の中にある（表自体には付けない）」に変更。表の行数・値の検査は、そのまま | 修正の影響: 隠した表（`<table class="visually-hidden">`）は、`overflow`・`clip` で内容が切れず、行が文書の高さを伸ばし、推移（直近60日・90日）のページの下に、425px・1313px の余計な空白ができていた。構造を、`div.visually-hidden` の中の `table` にした |
| `tests/e2e/support/viewpoint-scenarios.ts`（`expectCleanLayout`。検査を2つ追加） | (1) `extra-bottom-space`: 文書の高さが、見える要素の下端より 64px を超えて大きくない。(2) `squeezed-cell`: 表のセルの内容の幅が、文字2つ分より小さくない（文字が1字ずつ縦に折り返されない）。`shot()` のたびに実行される | (1) 修正前に、UC-03 の「直近60日」「直近90日」が失敗して再現。(2) 修正前に、`scenario-responsive-layout.ts` の 375px・768px が、設備一覧（`.equipment-table`）・ステータスコード一覧（375px）で失敗して再現。修正: `management.css` に、`.equipment-table`（最小幅 640px。設備ID・名称・識別子は10em以上で折り返す）と `.status-code-table`（最小幅 820px）を追加し、表の枠の中で横にスクロールする |
| `tests/e2e/scenario-responsive-layout.ts`（画面を4つ追加。件数は4件のまま） | 375px・768px で確認する画面に、入力済みデータ（`entry-list`）・変更履歴（`entry-history`）・ステータスコード（`status-codes`）・ユーザー（`users`）を追加 | 負荷テストの375px のスクリーンショットで、ステータスコード一覧の列が潰れて重なっているのを見つけた。E2E に、この画面がなかった |
| `tests/unit/shared/stress-observed-at.test.ts`（新規。4件） | 負荷テストの手動入力の計測日時の補助（`tests/stress/support/observed-at.ts`）: `jstInput` の形式、基準の時刻からの1分刻みの遡り、呼び出しの間に1分経っても重複しない、利用者を30分離せば2巡でも重複しない | 負荷テストの同時接続の「保存」が、約3回に1回、10名全員が 409 で NG。原因は、計測日時を、呼ぶたびに現在の時刻から作っていたため、2巡の間隔が約1分のとき、同じ分になること |
| `tests/stress/stress-02-concurrent-users.ts`・`tests/stress/support/ui.ts`・`observed-at.ts`（新規）・`recorder.ts` | 計測日時を、基準の時刻を固定して作る。結果ログの備考に、HTTP のエラー（400 以上）の応答（例: `POST /manual-entries → 409 CONFLICT`）を残す | 同上。診断のために、備考へ記録して、409 を特定した。修正後、同時接続を単独で5回連続・全体で再実行して、すべて成功 |
| `tests/stress/stress-04-mobile-layout.ts`（新規。1件） | 大量データの状態で、375px・768px 幅の9画面（ダッシュボード・観点の詳細・満足度・取り込み済みデータ・通知・入力済みデータ・設備・ステータスコード・ユーザー）を開き、ページの横スクロールがないことを確認し、スクリーンショット（`40-mobile-*`）を保存する。応答時間は計測しない（判定の対象外） | 手順10で「モバイル幅での大量データ表示は未確認」だった。このテストの目視で、ステータスコード一覧の問題を見つけた |

### 11.2 最終の実測値

| 項目 | 値 |
| --- | --- |
| 単体・結合（`pnpm test:unit`） | 53 ファイル・1513 件（成功 1511・スキップ 2）。約68秒 |
| E2E | 764 件すべて成功（約45分）。通し `pnpm test` は約46分、終了コード 0 |
| カバレッジ | 行 99.39%・分岐 96.03%・関数 99.79%・文 99.41% |
| 負荷テスト | 4 件成功（約2分）。443 操作すべてが許容時間内（NG 0） |

## 12. Sprint1 の取り込み（Issue #30〜#39・#60・#62）と、Sprint2 の IaC・DynamoDB・Cognito・Lambda・ジョブ・S3 のファイルサーバー（Issue #71・#73・#74・#75・#76・#77・#79・#87・#95・#100・#107・#117・#123）で変更・追加したテスト

ローカルにあった成果物を、層ごとに `develop` へ取り込む過程で、次の変更をした。**テストの期待値の書き換え・削除・スキップはしていない**（分割・移動、テストの追加、ポートの直書きの修正、CI で現れた環境の違い・タイミング依存の調整のみ）。**ただし、Issue #73（DynamoDB アダプタ）では、仕様の変更に伴う期待値の変更が 2 か所ある（下の表。Issue の作業内容「`PERSISTENCE=dynamodb` の組み立てを追加する」「IaC に、DynamoDB のテーブルを追加する」による。削除・スキップはしていない）**。

| 変更 | 内容 | 件数への影響 |
| ---- | ---- | ------------ |
| `application-misc.test.ts`（14 件）の、層ごとの分割（Issue #33。PR #52） | 認可・認証 6 件 → `tests/unit/backend/application/auth.test.ts`、参照 4 件 → `tests/integration/application-services.test.ts`（サービス + ローカルの Repository のため結合）、ローカルのデータ保持 1 件 → `tests/unit/backend/infrastructure/local-store.test.ts`、API のエラー処理 3 件 → `tests/unit/backend/presentation/errors.test.ts` | 合計は変わらない（application 14→6、infrastructure +1、presentation +3、integration +4） |
| `store-and-logging-hardening.test.ts`（15 件）の、層ごとの分割（Issue #32。PR #51） | インフラの 9 件は、そのファイルに残す。プロセスの終了処理 5 件 → `tests/unit/backend/runtime/process-shutdown.test.ts`、アクセスログ 1 件 → `tests/integration/access-log.test.ts` | 合計は変わらない（infrastructure −6、runtime +5、integration +1） |
| 定数だけの補助の切り出し（Issue #32・#33） | `FIXTURES_DIRECTORY` → `tests/support/fixtures-path.ts`、`TEST_NOW`・`TEST_USER` → `tests/support/test-constants.ts`（`test-context.ts` から再公開）。infrastructure・runtime のテストが、presentation・runtime を使う `test-context.ts` に依存しないようにするため | なし |
| ドメインのテストの補助 `builders.ts` の、application への依存の解消（Issue #30。PR #49） | `statusCodeMap()` が、application の `INITIAL_STATUS_CODES` を使っていたのを、同じ内容のテスト用の定義 `STATUS_CODE_FIXTURES` に変えた | なし |
| メトリクスの表示名のテストの追加（Issue #36。PR #55） | `viewpoint-definitions.test.ts` に U-viewpoint-definitions-022 を追加。先に書き、`economicProductivity` で失敗することを確認してから、表示名を「経済生産性」に修正した | domain +1 |
| UC-13 のポートの直書きの修正（Issue #37。PR #56） | 外部への戻り先を拒否したあとの確認（E13-021〜E13-024）が、origin を `http://127.0.0.1:5173` と直書きしていたのを、Playwright の `baseURL` と比べる形に直した。テスト名・検証の内容は変えていない | なし |
| Linux の CI で、E2E のレイアウトの検査が失敗した件の対応（Issue #39。PR #58） | フォントの指定に Noto Sans CJK JP を加えた（`app.css`）。UC-23 のボタンの下端の許容（+24px）と、UC-24 の SC-11（375px）の日時の高さの上限（60px）を、調整した。ほかの検査・期待値は変えていない | なし |
| CI の負荷テストの許容時間の倍率の追加（Issue #39。PR #58） | 環境変数 `STRESS_LIMIT_FACTOR`（1 以上 3 以下。既定 1）で、許容時間に倍率をかけられるようにした（`tests/stress/support/limits.ts`）。CI の `stress` ジョブだけ 1.5。GitHub のランナーの速さの揺れで、同時 10 人の保存（UC-06）が、許容 3 秒付近（約 2〜3.5 秒）で判定が変わったため。NFR の値は変えていない。先に単体テスト `tests/unit/shared/stress-limits.test.ts`（14 件）を書き、失敗を確認してから実装した | shared +14（1 ファイル） |
| セッション更新の重なりの不具合の修正（Issue #60。PR #61） | 期限切れで複数の読み込みが同時に 401 になるとき、更新が済んだあとに遅れて届いた 401 で、もう一度更新し、直前に発行したトークンを無効にしていた（E2E の複数ユーザーのシナリオが、ときどき失敗した原因）。先に、再現する単体テスト U-api-client-023 を書き、失敗を確認してから、`client.ts` を修正した。既存のテストの期待値は変えていない | frontend +1 |
| CI の E2E で、ときどき失敗するテストの、タイミング依存の修正（Issue #62） | UC-12（`複数のハウス・ロボット・センサーを追加できる` など、登録が連続するテスト）は、登録した行が表示されるまで待ってから、次の登録を入力する（登録の成功で入力欄が空に戻るため）。UC-18（2 か所）・UC-20（11 か所）は、表の列を 1 回だけ読んで比べていたのを、再試行つきの `expect.poll` にした。**期待値・検証内容は変えていない**（文字列の期待値は、変更の前後で同じ）。タイミング依存のため、先に再現するテストは書けない。CI（`ci:full`）の E2E の複数回の実行で確認する | なし |
| IaC（AWS CDK）のテストの追加（Issue #71） | `infra/test/` に、6 ファイル・35 件を追加した（うち 2 件は、Issue #87 の不具合の再現と回帰のテスト）（Vitest の `infra` プロジェクト）。CDK の assertions で、合成したテンプレートを検証し、AWS には接続しない。`evaluation-stack.test.ts`（12 件）: S3 の非公開・OAC・SSL 強制・削除時の中身ごとの削除、CloudFront の HTTPS 転送・セキュリティヘッダー・SPA のパスの書き換え（エラー応答は使わない）、`/api/*`・`/health` の API への振り分け、関数の URL（認証なし）と公開に必要な 2 つの権限、独自ドメイン（別名・証明書・TLS 1.2 以上・A と AAAA のレコード）、設定の誤りのエラー。`github-oidc-stack.test.ts`（7 件）: OIDC プロバイダー・ロールの信頼条件（リポジトリと Environment。GitHub のトークンの sub の、不変の ID の形式を含む）・権限（CDK のロールを引き受けることだけ）。`apps.test.ts`（7 件）・`config.test.ts`（5 件）: アプリの組み立て・環境変数の検証・このリポジトリのロールの信頼条件。`api-handler.test.ts`（3 件）: 最小の API。`bundle-lambda.test.ts`（1 件）: esbuild でのバンドル。既存のテストの期待値は変えていない。`vitest.config.ts` に、`infra` プロジェクトと、カバレッジの対象（`infra/lib/`・`infra/lambda/`）を追加した | infra +35（6 ファイル） |
| DynamoDB アダプタのテストの追加（Issue #73） | 契約テスト（`repository-contract.test.ts`）の実装の一覧に、`DynamoDB`（DynamoDB Local）を追加した。既存のテスト（メモリ・ファイル永続化）の期待値は、変えていない。DynamoDB 固有の振る舞い（時刻の正規化・複数のパーティションの併合順とカーソル・カウンター・読み取りの上限・再送・条件つきの更新など）を、`tests/integration/dynamodb-adapter.test.ts`（34 件）と、`tests/unit/backend/infrastructure/dynamodb/` の 3 ファイル（キー・カーソル・併合 15 件、観測値の変換 9 件、操作と再送 12 件。偽のクライアントを使う）で確かめる。DynamoDB Local は、vitest の globalSetup（`tests/support/dynamodb-local-global-setup.ts`）が、`DYNAMODB_ENDPOINT`（起動済み）または `DYNAMODB_LOCAL_DIR`（jar から起動）で用意する。どちらもなければ、DynamoDB のテストは、設定を促すエラーで失敗する（スキップしない） | 契約テスト +39（84 → 123）、`dynamodb-adapter.test.ts` 34、単体 36（15・9・12）。`config.test.ts` に 3 件（`PERSISTENCE=dynamodb` の設定の読み込み・必須・開発用 API との併用不可）を追加（28 → 31） |
| **期待値の変更 1**: `runtime.test.ts`（Issue #73） | 「本番用のアダプタ（DynamoDB・Cognito・実ファイルサーバー）は未実装のため、本番設定では組み立てを拒否する」の、`PERSISTENCE=dynamodb` を「未実装」として拒否する期待（`toThrow('未実装')`）を外した。DynamoDB の組み立てを追加したため（Issue #73 の作業内容）。テスト名を「Cognito・実ファイルサーバー」に改め、本番設定の拒否（`production`）の期待は、そのまま。`PERSISTENCE=dynamodb` の振る舞い（テーブル名が必須・開発用 API と併用不可）は、`config.test.ts`、組み立てと初期化は、`dynamodb-adapter.test.ts` が検証する | 件数は変わらない（21） |
| **期待値の変更 2**: `infra/test/apps.test.ts`（Issue #73） | 評価環境のアプリが作るスタック名の期待値に、データのスタック `SfmData` を加えた（4 か所。`['SfmEvaluation']` → `['SfmData', 'SfmEvaluation']` など。リージョンの期待にも `SfmData:ap-northeast-1`）。IaC にテーブルを追加したため（Issue #73 の作業内容） | 件数は変わらない（7） |
| IaC（データのスタック）のテストの追加（Issue #73） | `infra/test/data-stack.test.ts`（4 件）: テーブルは 2 つ・オンデマンド課金。キー・インデックスが、アダプタのテスト用の定義（`table-schema.ts`）と同じ。スタック・テーブルの削除の保護、スタックを消してもテーブルを残す（RETAIN）、ポイントインタイムリカバリ。テーブル名の生成（出力で参照） | infra +4（35 → 39） |
| 認証・資格情報の契約テストの追加（Issue #74） | `tests/integration/auth-contract.test.ts`（33 件）: ローカルの実装と、Cognito の実装（**偽の Cognito**。`tests/support/fake-cognito.ts`。実際の AWS には、接続しない）に、同じシナリオを適用する（`describe.each` の 2 実装 × 14 件 + 実装ごとの違い 3 件 + ユーザー管理 4 件を含む）。ログイン・パスワードの誤りと存在しないユーザーの同一の拒否・接続元ごとの試行回数の制限（制限・解除・リセット）・トークンの検証と期限・ロールと名前の変更とユーザーの削除の反映・リフレッシュ（期限切れ・削除されたユーザー）・ログアウト・セッションの失効・ユーザー管理（作成・重複・パスワードの再設定・削除と再作成）。**既存のテスト（認証・権限・ユーザー管理）は、変更していない** | 結合 +33 |
| Cognito アダプタ固有のテストの追加（Issue #74） | `tests/unit/backend/infrastructure/cognito-identity.test.ts`（21 件。偽のクライアントに、エラーを注入する）: Cognito へ送る内容（`ADMIN_USER_PASSWORD_AUTH`・`MessageAction: SUPPRESS`・恒久のパスワード）、スロットリング・想定外のエラー・Error でない値、記録のないユーザー・チャレンジ・有効期間のない応答、不正なトークン・ユーザー名の形式、更新（新しいリフレッシュトークン）、後始末（パスワードの条件を満たさない作成・戻す操作の失敗）、引き継ぎ、作り直し、削除の冪等 | 単体 +21 |
| ユーザー管理サービスの、資格情報の預け先のテストの追加（Issue #74） | `tests/unit/backend/application/user-service.test.ts`（6 件）: 作成は、資格情報を預けてから記録を書く（記録にハッシュを持たない）。記録を書けなかったら、預けた資格情報を戻し（戻せなくても、元のエラー）、削除は、資格情報を先に消す（消せなければ、記録を残す） | 単体 +6 |
| Cognito の組み立て・最初のユーザーのコマンド・試行回数の制限（DynamoDB）のテストの追加（Issue #74） | `tests/integration/cognito-wiring.test.ts`（9 件。DynamoDB Local + 偽の Cognito）: DynamoDB の試行回数の制限（制限・時間の経過・リセット・記録の上限）、`pnpm initial-user` のコマンド（作成・2 回目は何もしない・指定の不足と不正な設定・AWS のエラーは名前だけを出力・Error でない値）、組み立てた container で、ログイン・更新・ユーザー管理・ログアウト | 結合 +9 |
| 設定・IaC のテストの追加（Issue #74） | `config.test.ts` に 5 件（`AUTH_PROVIDER=cognito` の設定の読み込み・ID の必須・`PERSISTENCE=dynamodb` の必須・`INITIAL_USER_*` との併用不可・不正な値）、`infra/test/data-stack.test.ts` に 5 件（ユーザープールの設定・パスワードの条件・削除の保護と RETAIN・アプリクライアントの設定と有効期限・出力と TTL）を追加。**期待値の変更は、なし** | 単体 +5（config）・+5（infra） |
| **期待値の変更**: `security-hardening.test.ts`（Issue #95） | 「パスワード・リフレッシュトークン・ユーザーIDが長すぎる場合は、検証せずに 400 にする」の、リフレッシュトークンの長さを、257 文字から **4097 文字**に変えた。リフレッシュトークンの長さの上限を、256 から **4096** に引き上げたため（Cognito のリフレッシュトークンは、1,000 文字を超え、256 文字では、更新が必ず入力不正になった。ユーザーの確認済み）。パスワード・ユーザーID の期待は、そのまま | 件数は変わらない |
| リフレッシュトークンの長さの境界のテストの追加（Issue #95） | `security-hardening.test.ts` に 1 件: 4096 文字は、検証を通って、無効なトークンとして 401、4097 文字は、検証せずに 400 | 結合 +1 |
| 実際の長さのトークンでの、Cognito の API のテストの追加（Issue #95） | `cognito-wiring.test.ts` に 1 件: 実際の Cognito に近い長さ（リフレッシュ 約 1,500 文字・アクセス 約 1,000 文字）のトークンで、API のログイン・更新・認証つきの呼び出しが成功する。**修正の前に書き、更新が 400 になることを確認してから、修正した**。偽の Cognito（`fake-cognito.ts`）のトークンの長さも、実際に近い長さに変えた（短いトークンでは、入力の長さの上限の不具合を、見つけられなかった） | 結合 +1 |
| **時刻に依存するテストの修正**（Issue #95 の PR。期待値は、緩めていない） | `dev-seed.test.ts` の「観測値（個別）と系列…を保存し、評価を更新する」が、**2026-10-16 02:00 UTC を過ぎてから、毎回失敗**した。`/dev/reset` が時計を実際の現在時刻に戻すのに、観測値の日時は固定（TEST_NOW = 2026-10-09）で、評価の対象の期間（7 日）の外に出て、`UNKNOWN` になるため。ヘルパー `withEquipment`（リセットのあと）で、時計を TEST_NOW に固定した（期待値の `CAUTION` は、そのまま）。同じ型の問題が、ほかにないか、システム時刻を約 2 か月後・約 1 年後にして、全テスト（`tests/unit/shared`・`tests/unit/backend`・`tests/integration`）を流して確かめた（見つかったのは、この 1 件のみ。ほかに失敗した 1 件は、時計の実時間の進みを確かめるテストで、確認の方法が前提を壊したためで、問題ではない） | 件数は変わらない |
| **期待値の変更 1**: `runtime.test.ts`（Issue #75） | 「本番用のアダプタ（Cognito・実ファイルサーバー）は未実装のため、本番設定では組み立てを拒否する」を**削除した**（`createContainer(parseConfig({ APP_MODE: 'production' }))` が `ConfigError`（'未実装'）になる期待）。本番（Cognito・DynamoDB）を実装し、組み立てを拒否しなくなったため（Issue #75 の作業内容）。代わりに、本番に必須の構成（`config.test.ts`）と、本番の設定での Lambda の動作（`lambda-production.test.ts`）を検証する。「本番のアダプタが未実装の間は、呼び出しがエラーになる」は、テスト名を「本番（APP_MODE=production）で、Cognito の設定がなければ、設定エラーにする」に改めた（期待の `ConfigError` は、そのまま） | 件数は、-1 +1（SEED_MODE のテストを追加） |
| **期待値の変更 2**: `config.test.ts`（Issue #75） | 「本番では、開発用 API を無効にする」「本番では、DEV_API_ENABLED=true でも、強制的に無効にする」の、前提に、本番に必須の設定（Cognito・DynamoDB のダミー値）を追加した（必須になったため。1 件目の期待結果は、そのまま）。**2 件目は、期待結果を変えた**: `devApiEnabled` が false になる期待から、**`ConfigError`（'DEV_API_ENABLED'）になる期待**に変えた。本番は DynamoDB が必須で、`PERSISTENCE=dynamodb` は、もともと `DEV_API_ENABLED=true` を拒否する（全データを消す API を、DynamoDB に使わないため。Issue #73）ため、「本番で DEV_API_ENABLED=true を、強制的に無効にする」動作には、到達できなくなった（より厳しい動作になった）。強制的に無効にする動作は、Lambda の設定のテスト（メモリの設定）で、引き続き検証する | 件数は変わらない |
| **期待値の変更 3**: `infra/test/evaluation-stack.test.ts`（Issue #75） | 「関数は、Node.js 24・ARM・10 秒で、ログの保持期間を絞る」の、タイムアウトを 10 秒から **29 秒**、メモリを 256 MB から **1024 MB** に変えた（テスト名も改めた）。API の Lambda を、最小の実装から、バックエンド本体に置き換えたため（Issue #75。メモリは CPU に比例するため、タイムアウトは CloudFront の応答の上限 30 秒の内側。実測による調整は Issue #79）。ランタイム・アーキテクチャ・ハンドラ・ログの保持期間の期待は、そのまま | 件数は変わらない |
| **削除**: `infra/test/api-handler.test.ts`（Issue #75。ユーザーの承認済み） | 仮の API（`infra/lambda/api.ts`。`/health` だけに答える）の 3 件のテストを、仮の API ごと**削除した**。バックエンド本体に置き換えたため。`/health` への応答は、`bundle-lambda.test.ts`（まとめたハンドラを、別のプロセスで呼ぶ）と、`lambda-production.test.ts` が検証する | infra -3 |
| Lambda の本番の組み立ての単体テストの追加（Issue #75） | `config.test.ts` に 6 件（本番に必須の設定がそろっていれば読み込める、必須の設定が不足している 3 通り（何も指定しない・認証が Cognito でない・データが DynamoDB でない）は設定エラー、Lambda の設定は開発用 API・スケジューラを使えなくする、`SEED_MODE` は設定エラー）。`runtime.test.ts` に 1 件（Lambda は `SEED_MODE` を使えない） | 単体 +7 |
| IaC（API の Lambda）のテストの追加（Issue #75） | `evaluation-stack.test.ts` に 3 件: 環境変数（本番・DynamoDB・Cognito。ID・テーブル名は、`SfmData` の出力を参照）、秘密情報・開発用 API・デモデータ・初期ユーザーの環境変数がない、IAM は最小権限（DynamoDB は 2 テーブルとインデックスへの必要な 8 操作で `Scan` なし、Cognito はユーザープールへの 5 操作、API の Lambda のロールにワイルドカードのリソースなし）。`bundle-lambda.test.ts` に 1 件: バックエンド本体のハンドラを、AWS SDK を含めて 1 ファイルにまとめ（大きさ 8 MB 未満）、別のプロセスで、`/health` に 200 で答える。`vitest.config.ts` のカバレッジの対象から `infra/lambda/` を外した | infra +4 |
| Lambda の本番設定の結合テストの追加（Issue #75） | `tests/integration/lambda-production.test.ts`（3 件。DynamoDB Local + 偽の Cognito）: 本番設定で、`/health`・ログイン・認証つきの呼び出し・更新・ログアウトができる、開発用 API は 404・デモデータは投入されない、ログインの試行回数の制限は、`X-Forwarded-For` の末尾から 2 番目（利用者の IP）ごとで、先頭に偽の値を付けても回避できない（`TRUSTED_PROXY_HOPS=2`）。**この 3 件目は、Issue #100 で、書き換えた（下の「期待値の変更 4」）** | 結合 +3 |
| **期待値の変更 4**: `lambda-production.test.ts` の 3 件目（Issue #100。バグ修正） | 「ログインの試行回数の制限は、利用者の IP（X-Forwarded-For の末尾から 2 番目）ごと」を、**前提ごと書き換えた**。Issue #75 のテストは、「CloudFront が利用者の IP を付け、関数の URL が CloudFront の IP を付ける」という、`X-Forwarded-For` の想定の形を、自分で組み立てて渡しており、**実際の関数の URL の挙動（`X-Forwarded-For` を最初の 1 つに切り詰める）と違っていた**。AWS での確認（2026-10-20）で、接続元が利用者の IP にならないことがわかった。書き換え後は、実際の形（`X-Forwarded-For` は 1 つ、接続元はリクエストごとに変わるエッジの IP）で、CloudFront の Function が入れるヘッダー（`CLIENT_IP_HEADER`）の IP ごとに制限されることを検証する。**先に、書き換え後のテストを書き、修正の前は失敗することを確認した** | 件数は変わらない |
| **期待値の変更 5**: `infra/test/evaluation-stack.test.ts`（Issue #100） | 「環境変数」の `TRUSTED_PROXY_HOPS: '2'` の期待を、`CLIENT_IP_HEADER: 'x-sfm-viewer-ip'` と、`TRUSTED_PROXY_HOPS` を持たないことに変えた。「API の振る舞いは、関数の関連付けなし」（`FunctionAssociations: Match.absent()`）を、「viewer-request の関数の関連付けあり」に変えた（利用者の IP をヘッダーに入れる CloudFront の Function を付けたため）。それ以外の期待は、そのまま | 件数は変わらない |
| 接続元のヘッダーのテストの追加（Issue #100） | `security-hardening.test.ts` に 2 件（`CLIENT_IP_HEADER` のヘッダーの IP を接続元にし、`X-Forwarded-For` が変わっても回避できない・IPv6 も別の接続元になる／IP でない値は使わず、ユーザーID単位に切り替える）。`config.test.ts` に 4 件（既定は指定なし・小文字にして読み込む／ヘッダー名として不正な値 3 通りは設定エラー） | 結合 +2・単体 +4 |
| IaC（利用者の IP のヘッダー）のテストの追加（Issue #100） | `evaluation-stack.test.ts` に 1 件: API の入口の CloudFront Function が、利用者の IP を、専用のヘッダーに**上書き**で入れる（利用者が同名のヘッダーを付けても無効。ほかのヘッダーは、そのまま。IPv6 も可）。Function のコードを `node:vm` で実行して確かめる | infra +1 |
| **期待値の変更 6**: `infra/test/data-stack.test.ts`（Issue #80） | 「データを守る」の、ポイントインタイムリカバリの期待を、「有効である」から、**「有効で、復元できる期間が 35 日である」**（`PointInTimeRecoveryEnabled: true` と `RecoveryPeriodInDays: 35`）に、**厳しくした**（緩めてはいない）。IaC が、期間を指定せず、AWS の既定（35 日）に任せていたため、期間を明示し、backup-restore.md の記述（35 日）を、コードで確認できるようにした（Issue #80。ユーザーの承認済み） | 件数は変わらない |
| IaC（ログの保持期間）のテストの追加（Issue #80） | `evaluation-stack.test.ts` に 1 件: ロググループは 2 つ（API・画面の配置の補助の Lambda）で、どちらも保持期間 30 日・スタックを消すと一緒に消える。画面の配置の補助の Lambda のログが、CDK の既定（731 日・残る）になっていたため、期間を絞った（`cdk synth` で確認） | infra +1 |
| **期待値の変更 7**: `infra/test/evaluation-stack.test.ts`（Issue #76） | 「ログは、すべてのロググループで、30 日で自動削除し、スタックを消すと一緒に消す」の、ロググループの数の期待を、**2 つから 3 つ**に変えた（API・画面の配置の補助の Lambda に、ジョブの Lambda（Issue #76）のロググループが増えたため）。各ロググループが、30 日・削除（`Delete`）である期待は、そのまま | 件数は変わらない |
| ジョブの排他の追加（Issue #76） | `tests/integration/job-lock-contract.test.ts`（10 件）: ジョブの排他のポート（`JobLockPort`）の契約を、メモリの実装と DynamoDB の実装（DynamoDB Local）に、同じシナリオで適用する（各 5 件: 取得・同じ名前は取れない・別の名前は独立／解放して取り直せる・二重の解放はエラーにしない／期限の前は取れず、期限が過ぎれば取れる／期限が過ぎて別の実行に取られたあと、古い実行の解放は、新しいロックを消さない／同時に 10 個が取りに来ても 1 つだけ） | 結合 +10 |
| ジョブの排他の実行の単体テストの追加（Issue #76） | `tests/unit/backend/application/job-execution.test.ts`（5 件）: ロックが取れたら実行して終了時に解放する／同じジョブが実行中なら実行せず `SKIPPED`・別のジョブは実行できる／ジョブが失敗してもロックを解放し、エラーを伝える／解放の失敗は、結果（成功）を隠さず警告を残す／解放の失敗で、ジョブの失敗を置き換えない | 単体 +5 |
| ジョブの Lambda の結合テストの追加（Issue #76） | `tests/integration/job-lambda.test.ts`（11 件。DynamoDB Local + 偽の Cognito。本番の設定）: EventBridge の入力（`jobId`）で 4 種のジョブを実行できる（データが空でも成功）／不正な入力 5 通りを、内容を出さずに拒否／同じジョブが実行中なら、次の起動は実行せず終わり、別のジョブは実行でき、終われば、また実行できる／別の実行環境（別の Lambda）が実行中でも、実行しない（ロックは、DynamoDB で共有）／ジョブが失敗したら、エラーを投げ、ロックは解放される／初期化の失敗は保持せず、次の起動で再試行／`SEED_MODE` は設定エラー | 結合 +11 |
| IaC（ジョブの Lambda と EventBridge）のテストの追加（Issue #76） | `evaluation-stack.test.ts` に 5 件: ジョブの Lambda は、Node.js 24・ARM・1024 MB・タイムアウトはロックの期限より短く、Lambda の自動の再試行は 0／環境変数は API と同じ本番の構成で、秘密情報・利用者の IP のヘッダー・開発用 API の設定がない／EventBridge のルールが `DEFAULT_SCHEDULE` の 4 種の間隔ごとで、入力は `jobId`、再試行 0・古いイベントは 1 分で捨てる、呼び出しの権限がルールごとにある／IAM は DynamoDB の 2 テーブルへの必要な操作だけ（Cognito の権限・ワイルドカードなし）／関数名の出力。`bundle-lambda.test.ts` に 1 件: ジョブの Lambda を、AWS SDK を含む 1 ファイルにまとめ、別のプロセスで、JB-04 を実行できる | infra +6 |
| IaC（Lambda のコードのまとめの共有）のテストの追加（Issue #107。バグ修正） | `bundle-lambda.test.ts` に 1 件: API とジョブの 2 つの Lambda を、まとめ（バンドル）を有効にして、1 つの合成に入れ、それぞれが、別のコードにまとめられる（ジョブのコードにだけ、入力の検証の文言がある・API のコードにだけ、ヘルスチェックの経路がある）。**CDK が、同じディレクトリ・同じオプションのまとめを使い回し、ジョブの Lambda が、API のコードで動いた不具合の、再現と回帰のテスト。先に書き、修正の前は失敗する（まとめが 1 つしかできない）ことを確認した。既存のテストの期待値は、変えていない** | infra +1 |
| **期待値の変更 8**: `infra/test/evaluation-stack.test.ts`（Issue #77） | ① 「バケットは、公開せず、SSL を強制し、暗号化し、削除のときは中身ごと削除する」の、**自動削除のカスタムリソース（`Custom::S3AutoDeleteObjects`）の数を、1 つから 2 つ**に変えた（画面のバケットに、ファイルサーバーのモックのバケットが増えたため）。バケットの公開のブロック・暗号化・SSL の強制・削除の期待は、そのまま。② 「ジョブの Lambda の IAM は最小権限」の、**許可する操作の期待を、DynamoDB の必要な操作だけから、DynamoDB の必要な操作と、S3 の読み取り（`s3:ListBucket`・`s3:GetObject`）に**変え、**文の数を 1 つから 3 つ**にした（ファイルサーバーのモックの読み取りが増えたため）。Cognito の権限・ワイルドカードのリソースがない期待は、そのまま | 件数は変わらない |
| S3 のファイルサーバーのモックの追加（Issue #77） | `tests/integration/s3-file-source.test.ts`（20 件）: `FileSourcePort` の契約テスト（5 件。ローカルのモックと同じ。偽の S3 に適用）と、S3 固有の振る舞い（続きの取得・直下のファイルだけ・「ディレクトリ」を表すオブジェクトの除外・ファイルがない取り込み元・AWS のエラー（バケットなし）の扱い・ファイルなし／本文なし・取り込み元の外へ出る識別子の拒否（5 + 5 通り））。`tests/integration/s3-ingestion.test.ts`（3 件）: 組み立てが、`FILE_SERVER_S3_BUCKET` で S3 版を選び、JB-01 が S3 のファイルから、観測値を保存して評価を更新する／同じファイルを、もう一度取り込んでも、増えない／接続テスト（成功・バケットなしで失敗）。`tests/support/fake-s3.ts`（偽の S3）を追加 | 結合 +23 |
| IaC（S3 のバケットと権限）・設定のテストの追加（Issue #77） | `evaluation-stack.test.ts` に 3 件: バケットは非公開・暗号化・SSL 強制・ファイルを 3 日で自動削除・評価環境と一緒に削除／API・ジョブの Lambda は、このバケットの読み取りだけ（`s3:ListBucket`・`s3:GetObject`。書き込み・削除・ワイルドカードなし）で、バケット名を環境変数で受ける／バケット名の出力。`config.test.ts` に 2 件: `FILE_SERVER_S3_BUCKET`（既定は指定なし・読み込める・空は設定エラー） | infra +3・単体 +2 |
| **テストの準備の変更**（期待値は、変えていない）: `infra/test/apps.test.ts`（Issue #77） | スタックの名前だけを確かめるテストが、スタックを作るたびに、Lambda のコードのまとめ（esbuild）を実行していた（3 件 × 2 つ）。まとめの確認は、`bundle-lambda.test.ts` で行うため、`apps.test.ts` では、CDK のコンテキスト（`aws:cdk:bundling-stacks` を空）を環境変数で渡して、省いた。CPU の負荷を下げ、全体を並列で流したときの、30 秒の時間切れ（最初のテストが 8.8 秒かかり、負荷で 30 秒を超えた）を直した。**時間の上限（30 秒）は、緩めていない**。最初のテストは、8.8 秒から 0.3 秒になった | 件数は変わらない |
| デモデータのコマンドのテストの追加（Issue #77。ADR-0012） | `tests/integration/demo-data-cli.test.ts`（8 件。DynamoDB Local + 偽の S3）: `seed` が、設備 3 件・ステータスコード 8 件・評価を作り、2 回目は何もしない／PERSISTENCE=dynamodb でない・コマンドがない・不明なコマンドは、終了コード 1 で使い方を示す／`reset` が、`--yes` なしでは、何も消さず、対象の件数（S3 のファイルを含む）を示す／`--yes` で、設備・観測値・評価・S3 のファイルを消し、ユーザー・ログイン失敗の記録・ジョブのロックを残し、ステータスコードを入れ直す／リセットのあとに、もう一度投入できる／S3 のバケットを指定しなければ、DynamoDB だけを消す／AWS のエラーは名前だけを出力し（アカウント ID を出さない）、S3 の削除に失敗したときは DynamoDB を消さない／S3 の一部を消せなかったときも、DynamoDB を消さない。`tests/unit/backend/infrastructure/clear-bucket.test.ts`（5 件）: バケットを空にする（続きを取りながら、まとめて消す・dryRun は件数だけ・空は 0 件・一部を消せなければエラー・バケットがなければそのエラー） | 結合 +8・単体 +5 |
| **テストの実行順の変更**（期待値は、変えていない）: `vitest.config.ts`（Issue #77） | infra のプロジェクト（CDK の合成。単独でも 1 つのテストが約 4〜12 秒）が、DynamoDB Local を使うほかのテストと同時に動くと、CPU を取り合い、30 秒の時間切れになることがあった（全体の実行で、`bundle-lambda.test.ts` の最初のテスト・`apps.test.ts` の最初のテストが失敗）。**時間の上限（30 秒）は緩めず**、infra のプロジェクトを、ほかのプロジェクトが終わってから動かす（`sequence.groupOrder: 1`）。全体の実行時間は、約 75 秒から約 95 秒に増えた | 件数は変わらない |
| **期待値の変更 9**: `infra/test/evaluation-stack.test.ts`（Issue #77） | 合成データを生成する Lambda・ルール・ロググループが増えたことに伴う変更。① 「ログは、すべてのロググループで、30 日で自動削除し…」の、**ロググループの数を、3 つから 4 つ**に変えた（各ロググループが 30 日・削除である期待は、そのまま）。② 「EventBridge のルールは、既定の実行間隔（4 種）ごと…」は、ルールの数を数える対象を、**入力に jobId を持つルール（ジョブのルール）だけ**に絞った（合成データの生成のルールは、入力を持たない別のルールで、別のテストで確かめる）。ジョブのルールの数（4 つ）・間隔・入力・再試行・古いイベントを捨てる期待は、そのまま。③ 同じテストの「呼び出しの権限」は、**関数がジョブの Lambda のものだけ**を数えるようにした（期待の数 4 は、そのまま）。④ 「API・ジョブの Lambda は、このバケットだけを、読み取りだけできる…。バケット名は、環境変数で渡す」の、**バケット名を環境変数で受ける関数の数を、2 つから 3 つ**に変えた（合成データを生成する Lambda が加わったため）。権限の期待（読み取りだけ）は、そのまま | 件数は変わらない |
| 合成データの定期生成のテストの追加（Issue #77。ADR-0012） | `tests/integration/demo-feed.test.ts`（8 件。偽の S3・メモリ）: ファイルの生成（直近 4 区間・ロボットの JSON と環境センサーの CSV・名前の形式／内容が区間の時刻から決まる（同じ区間は同じ内容・区間が変われば値も変わる）／FormatProfile が読める形）、ハンドラ（取り込み元ごとの場所に置く・内容の種類を指定する／もう一度実行しても同じ名前・同じ内容／バケットの指定がなければ設定エラー・S3 のエラーは、そのまま投げる）、置いたファイルの取り込み（JB-01 が、観測値を保存する（4 区間 × ロボット 6 項目・センサー 4 項目）／同じファイルは、増えない）。`evaluation-stack.test.ts` に 5 件: 生成の Lambda（Node.js 24・ARM・256 MB・短いタイムアウト・環境変数はバケット名だけ）・IAM（取り込み元の下への書き込みだけ）・15 分ごとのルール（入力なし・再試行 0）・関数名の出力／API・ジョブの Lambda に書き込みの権限がない。`bundle-lambda.test.ts` は、Issue #107 の回帰のテストに、生成の Lambda を加え、3 つの Lambda が、別のコードにまとめられることを確かめる。合成データの値の生成を共通の関数（`generateAutoSample`）に取り出したが、既存のテスト（デモデータ・評価・通知・取り込み）の期待値は、変えていない（乱数を消費する順序を保った） | 結合 +8・infra +5 |
| デモデータの日数の指定のテストの追加（Issue #79） | `config.test.ts` に 1 件（`DEMO_SEED_DAYS` は 1〜31 の整数で、既定 3・範囲外・小数は設定エラー）。`tests/integration/demo-data-cli.test.ts` に 5 件（8 件 → 13 件。DynamoDB Local + 偽の S3）: `seed --days 2` が、2 日前から始まる合成データを作る（3 日分ではない）／`--days` の値がない・数字でない・0・32 のときは、何も投入せずに、`--days には、1〜31 の整数を指定してください` で終了コード 1。**既存のテストの期待値は、変えていない**（`--days` を付けない `seed` は、これまでどおり、直近 3 日分） | node +6（単体 +1、結合 +5） |
| スモークテスト用の部品の単体テストの追加（Issue #79） | `tests/unit/shared/smoke-env.test.ts`（11 件）: URL・ユーザーID・パスワードを読む（URL は、末尾のスラッシュを除いた origin）／ローカルの確認用に限り、http の localhost を許す／3 つの変数が未指定・空なら、その名前を示すエラー／URL でない・平文の http・パス・クエリ・フラグメントがある URL はエラー／エラーにパスワードを含めない。`tests/unit/shared/smoke-report.test.ts`（5 件）: 取り込みの実行時間の行（件数・最大・p50・上限に対する割合・記録なし）／結果ログの組み立て（実行日時・端末の環境・許容時間・操作ごとの結果・集計・判定・NG の一覧）／すべて OK の判定・取り込みの実行時間がなければ節を出さない／環境の URL・認証情報に関わる項目を載せない | node +16 |
| 評価結果の保存・読み出しの並列化のテストの追加（Issue #79。サーバーレス環境の実測で、手動入力の保存・削除が許容時間を超えたことへの対応） | `tests/integration/evaluation-affected.test.ts` に 2 件（7 件 → 9 件）: `evaluateAffected` が、評価結果の保存（`saveLatest`）と、直前の状態の変化の読み出し（`getLastStatusChange`）を並列に行い、保存される結果の数（ロボット 40・ハウス 56）は変わらない／手動入力の保存後の、関連する観点の最新の結果の読み出し（`getLatest`）を並列に行い、観点の順は変わらない。**修正前のコードでは、この 2 件が失敗することを確認した**（重なりの最大数が 1）。**既存のテストの期待値は、変えていない** | node +2 |
| 手動入力の保存後の評価の遅延のテストの追加（Issue #123。ADR-0014） | `tests/integration/manual-entry-deferred-evaluation.test.ts`（6 件）: `sync`（既定）では、保存・修正・削除のたびに影響する設備の評価を実行し（設備の変更を伴う修正は、変更前と変更後）、応答の `evaluation` は `DONE`／`deferred` では、評価を実行せず、応答は `DEFERRED`・評価の結果は増えない／入力そのもの（手動入力・観測値）は保存される／関連する観点のステータスは、前回の評価の値（評価がなければ空）／定期の評価（`evaluateAll`）が、保存した入力を反映する／API の応答に `evaluation: DEFERRED` が含まれ、共有のスキーマで読める。`config.test.ts` に 1 件（`EVALUATION_ON_WRITE` は `sync`・`deferred`、それ以外は設定エラー。既定の確認に `evaluationOnWrite: sync` を追加）、`entry-pages.test.tsx` に 3 件（保存後の説明が、評価の状態 `DEFERRED`・`DONE`・なしに合う。`DEFERRED` は、数分かかる旨と、前回のステータスであることを示す）、`infra/test/evaluation-stack.test.ts` に 1 件（API の環境変数 `EVALUATION_ON_WRITE` は `deferred`。ジョブの Lambda には持たない）。**既存のテストの期待値は、変えていない**（既存の「環境変数」のテストは、追加した設定の影響を受けない） | node +5、frontend +3、infra +1 |
| **期待値の変更 10**: `infra/test/github-oidc-stack.test.ts`・`apps.test.ts`・`config.test.ts`（Issue #117。**仕様の変更**: GitHub の Environment の改名（`evaluation` → `development`）と、サイトの環境（開発・本番）の導入） | ① `github-oidc-stack.test.ts`: ロールの props を `environmentName: 'evaluation'` から `deployRoles`（開発・本番の 2 つ）に変え、開発サイトのロールの信頼条件の `sub` の Environment を `evaluation` → `development` に変えた（2 か所） ② `apps.test.ts`: `sub` の `environment:evaluation` を `development` に変えた（2 か所）。「全スタックに、コスト配分用のタグ（Project・Environment・ManagedBy）が付く」（OIDC のスタックの `Environment` タグ `evaluation` を確認していた）を、**2 件に置き換えた**: 評価環境のスタックに、`Environment` がサイトの環境（development・production）のタグが付く／OIDC のスタックは、アカウント共通（開発・本番のロールを持つ）で、`Environment` のタグは付けず、Project・ManagedBy が付く ③ `config.test.ts`: `readConfig` の戻り値に `environment: 'development'` が加わったため、3 か所の `toEqual` の期待値に追加した。**検証を緩めたのではなく、仕様の変更に合わせた**。開発サイトの既存のスタックは、タグの値（`Environment`）以外は変わらないことを、変更の前後の合成結果の比較で確認した | なし（件数は、同じ。②で、1 件を 2 件に置き換え、+1） |
| 本番サイト（IaC）のテストの追加（Issue #117。ADR-0013） | `infra/test/` に 10 件（63 件 → 73 件）: `config.test.ts` に 2 件（`SFM_ENVIRONMENT` は development（既定）・production・空白は未指定・それ以外はエラー／スタックの名前: 開発の既存の名前は変えない・本番は別の名前で、`Evaluation` を含み、重ならない）、`github-oidc-stack.test.ts` に 3 件（ロールは 2 つで、本番のロールを引き受けられるのは Environment「production」のジョブだけ／開発のロールは production を許さず、本番のロールは development を許さない／開発の既存のロールは置き換わらない（コンストラクトの ID・ロール名・出力の ID が、これまでと同じ）。出力 `ProductionDeployRoleArn` の確認も追加）、`apps.test.ts` に 5 件（本番のスタックは別の名前／本番の独自ドメインは、本番用の名前の証明書のスタックも作る／本番は、合成データを生成する Lambda・ルールを作らず、開発は作る（ファイルサーバーのモックのバケットは、どちらにもある）／サイトの環境が不正ならエラー／評価環境のタグ・OIDC のスタックのタグ（②で、1 件を 2 件に置き換えた分を含む））。ワークフローは、`actionlint` で確認した | infra +10 |
| デモデータのコマンドの、本番サイトでの安全装置のテストの追加（Issue #117） | `tests/integration/demo-data-cli.test.ts` に 2 件（13 件 → 15 件。DynamoDB Local + 偽の S3）: `SFM_ENVIRONMENT=production` のとき、`seed`・`reset --yes` は、何も投入・削除せず、`開発サイト専用` と示して、終了コード 1。**既存のテストの期待値は、変えていない** | 結合 +2 |
| 負荷テストの部品の変更（Issue #79。テストの期待値は、変えていない） | `tests/stress/support/recorder.ts` の記録の出力先を、環境変数 `MEASURE_OUTPUT_DIR`（既定 `test-result/stress`）で切り替えられるようにした（サーバーレス環境のスモークテストが、同じ計測の部品を、別の出力先で使うため）。負荷テストの動作・出力先は、変わらない | なし |

**Issue #77 では、上の「期待値の変更 8・9」のとおり、IaC の仕様の変更（S3 のバケットと権限、合成データを生成する Lambda の追加）に伴う期待値の変更が、6 か所ある**（それ以外の期待は、そのまま）。**Issue #76 では、上の「期待値の変更 7」のとおり、IaC の仕様の変更（ロググループの増加）に伴う期待値の変更が 1 件ある**（各ロググループの保持期間・削除の期待は、そのまま）。**Issue #100（バグ修正）では、上の「期待値の変更 4・5」のとおり、前提の誤りに伴う期待値の変更がある**（修正の前に、書き換え後のテストが失敗することを確認した）。**Issue #75 では、上の「期待値の変更 1〜3」と「削除」のとおり、仕様の変更に伴う期待値の変更・削除がある**（テストを通すためではなく、実装の変更で、前提が変わったため。実装の前に、ユーザーへ方針を示した。api-handler.test.ts の削除は、承認済み。そのほかは、PR で、あらためて確認する）。
取り込み後の件数と実測値は、1.2 節。

**Issue #80 では、上の「期待値の変更 6」のとおり、IaC のテストの期待を、厳しくした**（緩めたのではなく、期間を明示するため）。

## 13. サーバーレス環境のスモークテスト・性能の実測（`tests/smoke/`。Issue #79）

`pnpm test:smoke`（`playwright.smoke.config.ts`）で実行する。単体・結合・E2E（`pnpm test`）には含めない。**手動で実行する**（CI には載せない）。評価環境（AWS。CloudFront → API の Lambda → Cognito・DynamoDB）に対して、ログインから手動入力・通知・ログアウトまでの流れが動くことと、主要な操作の時間が、許容時間（負荷テストと同じ。NFR-3.x）以内であることを確かめる。接続先・ユーザーは、環境変数（`SMOKE_BASE_URL`・`SMOKE_USER_ID`・`SMOKE_PASSWORD`）で渡し、記録には残さない。方針は dev_spec.md 6.6・commands.md。

### 13.1 共通の仕様

| 項目 | 内容 |
| --- | --- |
| 前提のデータ | 評価環境の、デモデータ（`ROBOT-01`・`SENSOR-01`。`pnpm demo-data seed`）。推移の実測（NFR-3.5）は、1 か月分のデータ（`pnpm demo-data seed --days 30`）が前提 |
| 操作 | Playwright（chromium、1280x720）で、利用者の操作を行う。画面の要素は、E2E・負荷テストと同じ。動画・トレース・スクリーンショットは取らない（ログインのパスワードが、記録に残るため） |
| 計測・判定 | 負荷テストと同じ部品（`measure`・`measureRefresh`）と許容時間（`limits.ts`）。(1) 応答時間と (2) 次の操作が可能になるまでの時間の、どちらも許容時間以内なら OK。時間は、端末のブラウザから見た時間（端末と環境の間の通信を含む） |
| 出力 | `test-result/smoketest.result.log`（実行日時・端末の環境・許容時間・操作ごとの結果・集計・取り込みの実行時間・判定。環境の URL・ユーザーは載せない） |
| 環境への書き込み | `smoke-01` が、`SENSOR-01` に、正常の範囲の値（温度 23℃・湿度 60%）の手動入力を 1 件保存し、終わりに削除する（論理削除。変更履歴には残る）。失敗して残ったときは、入力済みデータで「スモークテスト」を検索して、削除する |

### 13.2 テスト

| ID | ファイル・テスト名 | 検証内容 |
| --- | --- | --- |
| SMK-001 | `smoke-01-flow.ts` ログイン → ダッシュボード → 手動入力 → 通知 → ログアウト | ログイン画面を開く／ログインして、ダッシュボードが表示される（NFR-3.4）／再読み込みでも表示される／メニューから「データ入力」を開く／環境の値を入力して保存し、結果（保存しました・関連する観点）が表示される／通知の一覧が表示される／入力済みデータで「スモークテスト」を検索し、削除する／ログアウトで、ログイン画面に戻り、保護された画面（`/notifications`）は、ログイン画面に誘導される。各操作の時間を記録し、許容時間（画面 3 秒・操作 3 秒・初期表示 3 秒）を超えたら失敗 |
| SMK-002 | `smoke-02-performance.ts` NFR-3.4 ダッシュボードの初期表示 | 新しいブラウザの状態（認証・キャッシュを引き継がない）から、ログインして、ダッシュボードを表示するまでを、5 回測る（許容 3 秒） |
| SMK-003 | `smoke-02-performance.ts` NFR-3.5 推移の表示・NFR-3.3 自動更新 | ダッシュボードの自動更新（約 10 秒ごとの再取得）を 3 回測る（許容 10 秒）／観点「環境適応性」の詳細で、期間「直近30日」への切り替えを 3 回（「直近7日」を挟む）測る（許容 10 秒。1 か月分のデータが前提） |
| SMK-004 | `smoke-02-performance.ts` JB-01 定期の取り込みの実行時間 | API でログインし、取り込みログ（`GET /ingestion/logs`。`robot`・`environment-sensor` それぞれ直近 50 件）の、開始〜終了の時間を求める。記録が 1 件以上あり、最大が Lambda のタイムアウト（300 秒）未満であること。結果ログに、件数・最大・p50・p95・タイムアウトに対する割合を載せる |
| SMK-005 | `smoke-03-cold-start.ts` NFR-3.4 コールドスタート | `SMOKE_COLD_START=1` のときだけ実行（それ以外はスキップ）。60 分以上アクセスがない状態で、ログイン → ダッシュボードの時間を、1 回目（コールドスタートの可能性）と 2 回目（ウォーム）で測り、許容と比べる（1 回目＝コールドスタートは 6 秒、2 回目＝ウォームは 3 秒。NFR-3.4。Issue #168） |

Lambda 側の実行時間・起動の時間（Init Duration）は、CloudWatch Logs で見る（operations.md 7.7）。

### 13.3 実行結果

- **ローカルでの動作確認**（2026-10-21。画面とバックエンドを、ユーザーの開発サーバーとは別の空きポートで起動し、`SMOKE_BASE_URL` に指定した。AWS の環境ではない）: 5 件（SMK-001〜SMK-005。コールドスタートは `SMOKE_COLD_START=1` で実行）がすべて成功。ただし、取り込みログの件数のテスト（SMK-004）は、定期の取り込みが動かないローカルでは、記録がなく失敗するため、API で取り込みを 1 回実行してから、成功を確認した。画面の要素と、結果ログの出力の確認のためで、性能の値は、AWS の環境のものではない。
- **AWS の評価環境での実行結果**（2026-10-21。ユーザーが、手元から実行。端末のブラウザから見た時間。④の実行）:

  | 実測（2026-10-21。AWS の評価環境） | 手動入力の保存（応答／次の操作可能／API） | 手動入力の削除（応答／次の操作可能／API） | 判定 |
  | --- | --- | --- | --- |
  | ① 30 日分・`sync`（PR #122 の前。11:29） | 3.46／3.48／3.17 秒 | 2.99／3.02／2.57 秒 | **NG**（許容 3 秒を、保存・削除が超過） |
  | ② 30 日分・`sync`（PR #122 のあと。12:11） | 2.53／2.67／2.40 秒 | 3.05／3.06／2.44 秒 | **NG**（削除が超過） |
  | ③ 3 日分・`sync`（13:02。2 回目） | 1.38／1.41／0.92 秒 | 1.46／1.48／0.97 秒 | OK |
  | ④ 30 日分・`deferred`（PR #124 のあと。13:57） | **0.39／0.51／0.30 秒** | **0.42／0.56／0.28 秒** | **OK（全 24 操作が許容内）** |

  ④（`deferred`。30 日分）の主な結果。許容時間は、`tests/stress/support/limits.ts`:

  | 項目 | 結果 | 許容 | 判定 |
  | --- | --- | --- | --- |
  | NFR-3.4 初期表示（新しいブラウザの状態から、ログイン → ダッシュボード。5 回） | 0.89〜1.43 秒（応答）。最初の 1 回だけ 1.43 秒 | 3 秒 | OK |
  | NFR-3.3 自動更新（3 回） | 0.20〜0.24 秒（状態 304） | 10 秒 | OK |
  | NFR-3.5 推移（直近 30 日。3 回） | 1.35〜1.91 秒（API の最大 1.43 秒） | 10 秒 | OK |
  | 手動入力の保存・削除 | 保存 0.39 秒・削除 0.42 秒 | 3 秒 | OK（①は、保存 3.46 秒・削除 2.99 秒で NG） |
  | そのほかの画面・操作（ログイン・通知・入力済みデータ・ログアウトなど） | 0.27〜0.96 秒 | 3 秒 | OK |
  | JB-01 定期の取り込みの実行時間（取り込みログ。記録は各 1 件） | 0.03〜0.08 秒 | 300 秒（Lambda のタイムアウト） | 参考（データの入れ直しの直後で、記録が少ない） |

  原因の切り分け（Issue #79・#123）:

  - **サーバー側の処理が遅かった**: CloudWatch Logs Insights の `durationMs`（Lambda の内部）は、②の実行で、保存 2,350 ms・削除 2,399 ms で、ブラウザから見た API の時間（2,397 ms・2,440 ms）とほぼ一致した（通信の遅さではない）
  - **データ量に比例した**: ②（30 日分）と③（3 日分）の差から、保存・削除は、固定で約 0.9 秒 + 約 0.05 秒/日。評価（直近 90 日の読み出し）が、保存・削除の応答の前に動くため。90 日分以上では、約 5〜6 秒の見込み（直線で延ばした推定）
  - 評価結果の保存・読み出しの並列化（PR #122）は、保存で約 0.8 秒、削除で約 0.1 秒の改善にとどまった（往復の直列は、主因ではなかった）
  - Lambda のメモリの使用は 237〜248 MB（設定 1,024 MB の約 24 %）
  - **対応: 評価を保存・削除の応答から外した**（Issue #123。ADR-0014）。④で、30 日分でも、保存・削除が 0.4 秒前後になった（データ量に依存しない）

  **コールドスタートの実測**（`smoke-03`。2026-10-21 17:07。最後のアクセスから 60 分以上あけた状態。API の Lambda のログで、直前のアクセスがないことを確認した。ユーザーの実行）:

  | 項目 | コールド（1 回目） | ウォーム（2 回目。続けて測定） | 許容 | 判定 |
  | --- | --- | --- | --- | --- |
  | ログイン → ダッシュボードの表示（応答／次の操作可能まで） | 2.96／3.21 秒 | 1.40／1.42 秒 | 3 秒 | コールドは、次の操作可能まで 3.21 秒で、許容を約 0.2 秒超過（応答は許容内）。ウォームは OK |
  | `POST /auth/login`（API。ブラウザから見た時間） | 1,728 ms | 427 ms | - | コールドで、約 1.3 秒長い |

  - **Lambda の起動（CloudWatch Logs。API のロググループの REPORT）**: 起動（Init Duration）は、542 ms と 417 ms の 2 回（実行環境が 2 つ起動した。ログインの直後に、画面が、設備・ダッシュボード・未読件数を同時に呼ぶため、最初の環境が処理しているあいだに、別の呼び出しが、別の実行環境を起動する）。使用メモリは 137〜142 MB（設定 1,024 MB の約 14 %）
  - ログイン（最初の呼び出し）の Lambda の実行時間は 926 ms で、アクセスログの `durationMs`（553 ms）より約 370 ms 長い。**最初の呼び出しで、コンテナの組み立て・初期化（`createLambdaHandler`。DynamoDB の準備・ステータスコードの確認など）を行う**ため（ソースコードにもとづく推定）
  - 以上から、コールドスタートで、約 1.3〜1.6 秒の遅延が加わる（Init Duration 約 0.4〜0.5 秒 + 最初の呼び出しの初期化 約 0.4 秒 + 別の実行環境の起動）
  - **ユーザーの判断（2026-10-21）: 許容として記録する**（既知の制約。10 人程度・評価用の環境のため。NFR-3.4 の 3 秒は、暫定の基準）。インフラ・コードの変更はしない。改善が必要になったときの案: API の Lambda のメモリを増やす（1,769 MB 以上。CPU が増える）、初期化を、最初の呼び出しを待たずに、起動の直後から始める、5 分ごとに API を呼んで温め続ける（EventBridge。同時に複数の API が呼ばれるため、効果は部分的）

  **再検討（2026-10-28。Issue #168）**: コールドスタートの対策は、**しない**。ユーザーの判断（今朝の実際の利用で、違和感はなかった）。NFR-3.4 を、「**通常は 3 秒以内。コールドスタートは、6 秒以内を許容する**」と明記した（ADR-0021 の更新メモ）。実測の約 3.2 秒は、許容の範囲内。

  検討した案（効果は、見込み。測っていない）:

  | 案 | 費用の影響 | 効果の見込み | 判断 |
  | --- | --- | --- | --- |
  | 初期化を、最初の呼び出しを待たず、起動の直後から始める | なし | 小さい（API の Lambda は CommonJS のため、起動フェーズの中では、終わらない。ESM とトップレベルの await が要る） | 見送り |
  | API の Lambda のメモリを 1,769 MB に増やす | ほぼなし（無料枠の内の見込み） | 不確実 | 見送り |
  | 5 分ごとに軽いリクエストで温める | ほぼなし | 部分的（ログイン直後の同時呼び出しで、別の実行環境が起動する） | 見送り |
  | プロビジョンド同時実行（1 環境） | 月約 1,300〜2,100 円（仮定。Tokyo の Arm の公式の料金は、未確認） | 確実（設定数の範囲） | 見送り |

  見直しの条件: 実証の開始後に、Logs Insights の `coldStarts` の件数が多い、または、遅いという指摘があったとき。見直す場合は、新しい Issue にする。

  **未実施**: `EVALUATION_ON_WRITE=deferred` で評価が応答の前に動かないことの、ログによる確認（`trigger` が `MANUAL_ENTRY` の「評価を実行しました」がないこと）（④の結果が、効果を示している）。

## 14. Sprint 3 の、満足度の見直し（Issue #211。#221・#222・#223。D-18）で変更・追加したテスト

満足度の評価方法（Issue #144 の D-18）の実装で、次の変更・追加をした。この章は、Sprint 3 のほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。**テストの削除・スキップはしていない**。期待値の変更は、仕様の変更に伴うもので、下の表に、理由とともに示す。

### 14.1 期待値・入力の変更（仕様の変更に伴う）

| 変更 | 内容 | 理由 |
| ---- | ---- | ---- |
| **入力の変更**: 結合 `management-api.test.ts`（Issue #221）の 3 か所 | 満足度（`SATISFACTION`）の入力を、1 観点だけから、9 観点すべてに変えた（保存後のステータス・1〜5 の境界値（0・6 は 400、1 は 201、同じ日時の 2 回目は 409）・一覧の絞り込み用の `threeEntries`）。期待値は、変えていない | 満足度は、9 観点が揃わないと保存できなくなったため（1 観点だけの入力は、400） |
| **入力の変更**: E2E UC-06（E06-003）・UC-07（E07-009）・UC-18（`prepareThree` の入力 C・E18-021）・UC-21（E21-001・E21-017 の入力） | 満足度の入力を、数値の文字入力（1 観点）から、スターで 9 観点を選ぶ形に変えた。期待する表示（例: 「満足度（メンテナンス性）: 4スター」）は、変えていない | 同上 |
| **置き換え**: E2E UC-07 の旧 E07-027〜032（満足度 0・1・5・6・3.5・「四」の入力） | 画面の入力を、5 つのスターの選択（1〜5）に変え、範囲外の値（0・6・3.5・「四」）の確認は、API が 400 で拒否することの確認（E07-027g〜j）に移した（画面では、範囲外を選べなくなったため）。1 と 5 の保存は、E07-027a〜e に含む | 数値の文字入力が、スターに変わったため。**削除ではなく、移動** |
| **入力の変更**: E2E UC-21（E21-009〜012・極端な値のテスト）の、一部の観点が未入力の入力 | `POST /manual-entries` から、観測値の直接投入（`seed`）に変えた。期待値は、変えていない | 一部の観点だけの入力は、API が受け付けなくなったため。「既存の、一部だけの入力」として扱う |
| **期待値の変更**: E2E UC-21（E21-014。Issue #222） | 「同じ観点を複数回入力すると、期間内の平均になる（5 と 3 → 4）」を、「同じ入力者は、最新の入力だけを使う（5 のあとに 3 → 3。総合 4.0 → 3.9）」に変えた | 満足度の評価に使う値が、期間内の全入力の平均から、各入力者の最新の入力の平均（1 人 1 票）に変わったため |
| **入力の変更**: E2E UC-21（E21-015）・結合 `viewpoint-queries.test.ts`（I-viewpoint-queries-050。Issue #222） | 「期間を選ぶと、その期間の入力だけで集計する」の、20 日前の入力と、1 時間前（結合は 10 日前）の入力を、別の入力者にした。期間ごとの期待値（7 日・当日: 3.0、30 日以上: 4.0）は、変えていない | 同じ入力者だと、最新の 1 件だけになるため |
| **期待値の変更**: E2E UC-21（E21-015。Issue #223） | 期間を選ばずに開いたときの総合満足度を、`3.0`（7 日）から `4.0`（30 日。20 日前の入力を含む）に変えた。期間を選んだとき（当日・7・30・60・90 日）の期待値は、変えていない | 満足度の既定の期間が 30 日になったため |
| **期待値の変更**: E2E UC-01（E01-016）・UC-02（短期へ切り替えた直後の URL。Issue #223） | URL の期待を、`?horizon=SHORT&periodDays=7` から `?horizon=SHORT` に変えた | 期間を選んでいないときは、期間を URL・API に付けなくなったため |
| **期待値の変更**: 画面の単体 `app.test.tsx`（U-app-022。Issue #223） | 初回の `/dashboard` のクエリの `periodDays` が `7` であるという期待を、付かない（`has('periodDays')` が false）に変えた | 同上（期間を選ぶまでは、観点ごとの既定の期間で評価した結果を返すため） |

### 14.2 追加したテスト

| 層・ファイル | 追加した内容（件数） | Issue |
| ------------ | -------------------- | ----- |
| 単体: `tests/unit/shared/manual-entry.test.ts` | 満足度は 9 観点すべてが必須（揃っている・一部だけ・1 つもない・範囲外 0 と 6・満足度以外のカテゴリには課さない）（5） | #221 |
| 単体: `tests/unit/frontend/entry-pages.test.tsx` | 満足度の入力: スターのグループ 9 つ・選び直し・何も選ばない／一部だけ選ぶと、選んでいない観点のエラーで API を呼ばない・9 観点で保存し選択を空に戻す・ラジオのグループ（6）。修正: 一部の観点だけの既存の入力は、未入力を空で示し、揃うまで保存できない（1） | #221 |
| 結合: `tests/integration/management-api.test.ts` | 9 観点が揃わない保存は 400（何も保存しない）・修正も 9 観点を保つ・既存の一部だけの入力は残り、修正では揃える（3）。満足度の保存後のステータスは、30 日で評価した値（1） | #221・#223 |
| E2E: `tests/e2e/UC-07-input-missing-data.ts` | E07-027a〜m（満足度のスター 1〜5・スターは 5 つだけ・範囲外は API が 400・9 観点が揃わないと保存できない・キーボード・375px 幅）（13。旧 6 件を置き換え） | #221 |
| 単体: `tests/unit/backend/domain/measures.test.ts` | 満足度（`RATING`）: 同じ入力者は最新だけ・入力者ごとの最新の平均・期間内に入力のない人は含めない・削除した入力は使わない・観点ごとに最新を選ぶ・入力者の記録がない入力は 1 人・同じ日時は後のもの＋小数第 6 位・短期も同じ規則（8）。満足度以外の状態値は従来どおり（1） | #222 |
| 結合: `tests/integration/viewpoint-queries.test.ts` | 満足度の集計: 同じ入力者の最新だけ・入力の回数が違う入力者の 1 人 1 票・期間内に入力した人だけ（3） | #222 |
| E2E: `tests/e2e/UC-21-view-satisfaction.ts` | E21-014a: 入力者が複数のとき、1 人 1 票（A が 5 を 3 回・B が 1 を 1 回 → 3.0・注意）（1） | #222 |
| 単体: `tests/unit/shared/shared.test.ts` | 観点ごとの既定の期間（満足度 30・ほかは 7・選べる期間のいずれか・知らない観点は 7）（2） | #223 |
| 単体: `tests/unit/frontend/viewpoint-pages.test.tsx` | 期間を選んでいないときは、期間を送らず 7 日を示す・視点を切り替えても期間を選んだことにならない・期間を選ぶと保つ・満足度のカードのリンクは期間を付けない・満足度の詳細は 30 日・選べる期間（1・7・30・60・90）・URL の期間（7）（7） | #223 |
| 結合: `tests/integration/viewpoint-queries.test.ts` | 満足度の既定の期間: 詳細（期間を選ばない・期間 1・7・30・60・90 の it.each（5））・満足度以外は 7 日・推移（30 区間・7 区間）・ダッシュボード（満足度のカードだけ 30 日。期間 7・30 を選ぶ it.each（2））（11） | #223 |
| 結合: `tests/integration/evaluation-notification.test.ts` | 満足度の最終ステータス（通知の基準）は 30 日（20 日前の入力で「異常」の通知）・ほかの観点は従来どおり 7 日（2） | #223 |
| E2E: `tests/e2e/UC-21-view-satisfaction.ts` | E21-015a〜c: 期間を選ばないと、満足度のカードだけ 30 日（評価期間の表示）・詳細へ期間なしで開く／ダッシュボードで直近 7 日を選ぶと、満足度のカードも 7 日（不明）／最終ステータス（通知の基準）も 30 日（20 日前の「すべて 1」で、異常の通知）（3） | #223 |
| 補助 | `tests/support/builders.ts`（観測値に入力者 `enteredBy` を指定できる）、`tests/e2e/support/entry.ts`（スターの入力・9 観点の API の項目）、`tests/e2e/support/app.ts`（`addEntryAs`: 指定した利用者として入力する） | #221〜#223 |

### 14.3 件数の変化（Sprint 3 の変更全体の件数ではない）

- E2E: UC-07 が 36 → 43 件、UC-21 が 29 → 33 件（`playwright test --list` の件数。このファイルの件数のみ）。
- 実測（2026-11-02。`develop` に #269〜#271 を取り込んだ結果。手元（Windows））: `pnpm test:unit` は、91 ファイル・2025 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、行 99.42%・分岐 95.7%・関数 99.83%・文 99.44%。E2E は、UC-21・07・18・06・01・02・scenario-criteria-change の 271 件が成功。

## 15. Sprint 3 の、認証の見直し（Issue #243。#244・#245。D-44・D-45）で変更・追加したテスト

この章は、Sprint 3 のほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。**テストの期待値の変更・削除・スキップはしていない**。

### 15.1 ログインの失敗の制限（接続元ごと）を、設定値にする（Issue #244。D-44）

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/runtime/config.test.ts` | 既定は 5 回 / 15 分（1）。`LOGIN_FAILURE_LIMIT`・`LOGIN_FAILURE_WINDOW_MINUTES` で変えられる・片方だけも可（1）。境界値: 回数 1・100、時間 1・1440 は有効（4）。範囲外・不正（0・101・小数・数値でない・時間 0・1441・小数・負）は設定エラー（8） |
| 単体: `tests/unit/backend/infrastructure/adapters.test.ts` | ローカルの認証: 制限の回数・時間を設定で変えられる（失敗 2 回 / 3 分で、2 回で拒否し、3 分後に解く）（1） |
| 結合: `tests/integration/cognito-wiring.test.ts` | DynamoDB のスロットル: 設定（2 回 / 3 分）で、2 回で制限し、3 分の直前まで制限し、過ぎたら解く（1） |
| 結合: `tests/integration/security-hardening.test.ts` | API（メモリのスロットル）: `LOGIN_FAILURE_LIMIT=2`・`LOGIN_FAILURE_WINDOW_MINUTES=1` で、2 回の失敗で 429、1 分後に再び試行できる（1）。回数を緩める（8）と、既定の 5 回を超えても拒否せず、8 回で拒否する（1） |
| 結合: `tests/integration/lambda-production.test.ts` | 本番の組み立て（DynamoDB・Cognito）でも、環境変数（2 回 / 30 分）が効き、2 回の失敗で 429（1）。補助 `productionHandler` が、環境変数を追加で受ける（期待値は、変えていない） |
| IaC: `infra/test/config.test.ts` | `SFM_LOGIN_FAILURE_LIMIT`・`SFM_LOGIN_FAILURE_WINDOW_MINUTES`: 未指定・空白は設定に含めない（1）。読み取り・片方だけ（1）。境界値（4）。範囲外・不正はエラー（7） |
| IaC: `infra/test/evaluation-stack.test.ts` | API の Lambda の環境変数は、既定で 5 / 15。ジョブの Lambda には持たない（1）。スタックの引数で変えられる（1） |
| IaC: `infra/test/apps.test.ts` | `createEvaluationApp` が、環境変数の指定を API の Lambda に渡す。未指定は 5 / 15（1） |

件数の合計は、単体 +15・結合 +4・IaC +16（新規 35 件）。実測（2026-11-02。手元（Windows））: `pnpm test:unit` は、91 ファイル・2060 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、行 99.42%・分岐 95.73%・関数 99.83%・文 99.44%。

### 15.2 管理者が決めたパスワードを一時のものにし、本人が最初のログインで変更を強制する（Issue #245。D-45）

追加したテストの ID は、仮（次回の抽出で振り直す）。

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/shared.test.ts` | パスワード変更の入力（現在のパスワードは必須・128 文字まで、新しいパスワードは条件を満たす）（1）。認証済みの利用者: `mustChangePassword` の指定がなければ false（1） |
| 結合: `tests/integration/password-change.test.ts`（新規） | 管理者が登録した利用者は、変更が必要（1）。変更するまで、変更・ログアウト以外は 403 `PASSWORD_CHANGE_REQUIRED`（1）。リフレッシュしても変わらない（1）。変更すると、新しいセッションで使え、管理者が決めたパスワードは使えない（1）。管理者が他の利用者のパスワードを再設定すると、再び一時のもの（1）。パスワードを指定しない更新は、変えない（1）。管理者が自分自身のパスワードを再設定したときは、強制しない（1）。初期ユーザーと印のない既存のユーザーは、強制しない（1）。変更が必要でない利用者も変更できる（1）。現在のパスワードの誤りは 400（currentPassword）（1）。新しいパスワードが条件を満たさない 5 通り（5）。現在と同じ（1）。ほかのセッションの失効（1）。認証なし 401・本文の不備 400（1）。誤りは接続元ごとの制限に数え、上限で 429（1）。変更履歴にパスワード・ハッシュを残さない（1）。合計 20 |
| 結合: `tests/integration/auth-contract.test.ts` | ローカル・Cognito（偽）の両方で、同じ振る舞い: 登録した利用者の変更が必要な旨と、変更で外れる・管理者が決めたパスワードは使えず、ほかのセッションは失効する・現在のパスワードの誤りと接続元ごとの制限・現在と同じは拒否・他の利用者の再設定は一時のもの、自分自身の再設定は強制しない（5 × 2 実装 = 10） |
| 単体: `tests/unit/backend/application/user-service-password.test.ts`（新規。評価環境の不具合の再現・回帰） | 新しいセッションが、すぐに有効なら、待たずに返す（1）。失効として扱われたら（全セッションの失効と同じ秒の発行）、700 ms 置いて、ログインし直し、有効なセッションを返す（1）。何度やり直しても有効にならなければ、パスワードは変更済みのまま、ログインし直す旨の 401（1）。合計 3 |
| 結合: `tests/integration/repository-contract.test.ts` | ユーザーの記録の `mustChangePassword`（真・偽・印なし）の保存・取得（1 × 3 実装（メモリ・ファイル・DynamoDB）= 3） |
| 単体: `tests/unit/frontend/change-password.test.tsx`（新規） | 変更が必要な利用者は、変更の画面だけ（メニューなし・API を呼ばない）（1）。ログインから変更の画面へ（1）。変更すると新しいセッションを保存して、もとの画面へ（1）。入力の不足・不正（4 通り）でも API を呼ばない（1）。現在のパスワードの誤り（サーバーの項目のエラー）（1）。429 のメッセージ（1）。ログアウト（1）。入力欄の属性（1）。変更が必要でない利用者が、ヘッダーから変更できる（1）。合計 9 |
| E2E: `tests/e2e/UC-13-login-logout.ts` | 最初のログインで、変更の画面だけ・直接 URL でも同じ・変更後に使え、管理者が決めたパスワードは使えない（1）。サーバーも 403 `PASSWORD_CHANGE_REQUIRED`（1）。入力の誤りを項目ごとに示す（1）。ログアウト（1）。375px 幅で収まる（1）。変更が必要でない利用者の変更と、ほかの端末のセッションの失効（1）。合計 6 |

#### 期待値・入力の変更（仕様の変更に伴う。期待する振る舞いを弱めたものはない）

| 変更 | 内容 | 理由 |
| ---- | ---- | ---- |
| **期待値の変更**: 結合 `api.test.ts` | ルート一覧の件数を 40 から 41 に変え、`POST /auth/password` を含むことを確かめる | ルートを 1 つ加えたため |
| **期待値の変更**: 結合 `auth-contract.test.ts`・単体 `adapters.test.ts`・単体 `auth.test.ts` | ログインのセッションの `principal`・応答の `user` に、`mustChangePassword: false` が加わった（期待値に項目を加えた） | 認証済みの利用者・セッションに、変更が必要な旨を持たせたため |
| **入力の変更**: 結合 `management-api.test.ts`（ロールを変更すると…発行済みのトークンにも）・`security-hardening.test.ts`（`createWorker`。4 件が使う） | 管理者が登録した利用者を、補助 `markPasswordChanged`（`tests/support/test-context.ts`。変更済みの印にする）で、変更済みにしてから、操作する。期待値は、変えていない | 管理者が登録した利用者は、最初のログインでは、変更しないと、ほかの操作ができないため。強制そのものは、`password-change.test.ts` で確かめる |
| **補助の変更**: E2E `support/app.ts` の `addUser` | 管理者が決めたパスワードで追加したあと、API で、パスワードの変更を済ませる（一度、別のものに変え、もとに戻す。`settlePassword`）。強制を確かめるテストは、`addUserWithTemporaryPassword` を使う。利用者を追加する、ほかの E2E は、そのまま | 同上 |
| **期待値の変更**: E2E UC-14（登録して、そのパスワードでログイン／パスワードの再設定）・`scenario-user-onboarding.ts` | 画面で登録した利用者・パスワードを再設定した利用者の、最初のログインは、パスワードの変更の画面になる。変更してから、利用者の画面（登録・再設定したパスワードでは、一時のため、そのままは使えない）を確かめる。「閲覧者」のテストは、変更を済ませてから（`settlePassword`）、権限を確かめる。「一覧に、最終ログイン日時…」のテストは、一度もログインしていない利用者として、`addUserWithTemporaryPassword` を使う | 管理者が決めた（登録・再設定の）パスワードは、一時のものになったため |

実測（2026-11-02。手元（Windows））: `pnpm test:unit` は、93 ファイル・2071 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、行 99.43%・分岐 95.75%・関数 99.83%・文 99.44%。E2E は、UC-13・UC-14・`scenario-user-onboarding.ts` と、利用者を追加するほかの E2E（UC-05・07・12・15〜19・21〜24・scenario 4 本）の、計 447 件が成功（UC-12 のシナリオは、補助の追加後に再実行して成功）。

### 15.3 評価環境での認証の確認（`pnpm test:smoke:auth`。Issue #243。手動で実行する）

`tests/smoke/auth/auth-01-password-change.ts`（2 件。設定は `playwright.smoke-auth.config.ts`。性能の実測とは分け、結果ログを上書きしない）。

| ID（仮） | テスト名 | 内容 |
| -------- | -------- | ---- |
| A01-001 | 管理者が決めたパスワードの変更の強制と、本人によるパスワード変更（Cognito・DynamoDB の経路） | 管理者が確認用のユーザーを登録 → 最初のログインは変更が必要・ほかの API は 403 `PASSWORD_CHANGE_REQUIRED` → 別のセッションでもログイン → 現在のパスワードの誤りは 400（`currentPassword`）→ 本人が変更（新しいセッション・変更が必要な旨が外れる・API が使える）→ 古いセッション（変更に使った端末・別の端末）のアクセストークン・リフレッシュトークンは 401 → 管理者が決めたパスワードは 401・本人が決めたパスワードでログインできる → 管理者が再設定すると、再び変更が必要（管理者自身のセッションは、そのまま）→ 変更履歴に `passwordChanged` が残り、パスワードは残らない。終わりに、確認用のユーザーを削除する |
| A01-002 | 接続元ごとのログインの失敗の制限が、指定した回数（`SMOKE_LOGIN_LIMIT`）で効く（任意） | 存在しないユーザーの失敗を、指定した回数まで 401、次は 429。指定がなければ、スキップする。この端末の接続元が、制限の時間、ログインできなくなる |

実行: ローカル（メモリ・ローカル認証。`LOGIN_FAILURE_LIMIT=3`）で 2 件成功（2026-11-02。テストの論理の確認）。AWS の評価環境: 1 回目（2026-11-02）は、A01-001 が失敗（新しいセッションが 401。15.2 の補足）。修正（PR #277）のデプロイ後の再実行で、A01-001 が成功（1 passed・1 skipped。9.8 秒）。A01-002 も、成功（既定の 5 回 / 15 分: `SMOKE_LOGIN_LIMIT=5` で 2 passed。変数 `SFM_LOGIN_FAILURE_LIMIT=3`・`SFM_LOGIN_FAILURE_WINDOW_MINUTES=1` で再デプロイして、`SMOKE_LOGIN_LIMIT=3` で 2 passed。確認後、既定に戻した。2026-11-02。ユーザーが実行）。

#### 15.2 の補足: 評価環境（AWS）で見つかった不具合と、再現・回帰のテスト（2026-11-02）

評価環境での認証の確認（15.3）の 1 回目で、パスワード変更の直後に返した新しいセッションのアクセストークンが、401 になった（Cognito が、全セッションの失効と同じ秒に発行したトークンも、失効として扱うと推定）。上の単体 3 件（`user-service-password.test.ts`）と、偽の Cognito のオプション（`revokeSameSecond`。同じ秒の失効を再現する）で再現・回帰のテストにした。結合の契約テスト（`auth-contract.test.ts`）の、管理者が決めたパスワードの節は、ローカルと「同じ秒の失効あり」の Cognito（偽）で実行する（件数は、変わらない。修正を外すと、この節の 2 件が失敗することを確認した）。

## 16. Sprint 3 の、連携の見直し（Issue #195。#203・#204・#205。D-06）で変更・追加したテスト

この章は、Sprint 3 のほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。**テストの期待値の変更・削除・スキップはしていない**。

### 16.1 送信に成功したら、溜まった項目をすぐ送る（Issue #203）

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/federation-recovery.test.ts`（新規） | 停止の間に保留になった項目は、復旧後の最初の成功の直後の実行で、再試行の間隔を待たずに送る（1）。戻す件数は、1 回の成功につき、バッチの件数まで（古い順）で、残りは次の成功で戻す（1）。送信に失敗した実行では、戻さない（1）。戻した項目の試行の回数は変えない（1） |
| 結合: `tests/integration/repository-contract.test.ts`（メモリ・ファイル永続化・DynamoDB の 3 通り） | 連携キュー: 次の試行の日時が先の、保留・失敗の項目だけを、積んだ順に返す（`listWaiting`。次の試行の日時が来ているもの・送信済み・待機は含めない。件数の上限が効く）（1 × 3） |
| 結合: `tests/integration/dynamodb-adapter.test.ts`（DynamoDB Local） | 次の試行の日時が先の項目は、読まない（期限が来た項目の取り出し・先の項目の取り出しで、Query が返した項目が、取り出した件数以下。事前に、先の項目を 30 件積む。変更前は 56 件を読み、失敗した）（1） |

実測（2026-11-02。手元（Windows））: `pnpm test:unit` は、95 ファイル・2117 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.42%・Branches 95.8%・Functions 99.73%・Lines 99.4%。E2E: UC-11・シナリオ（停止と復旧）の 14 件が成功（別ポート 18787・15173）。**途中で、E2E の 2 件が失敗した**: 同じ時刻に積んだ項目の並びが、挿入順から ID 順に変わったため（ローカルの取り出しの並べ替えの不具合）。テストは変えず、ローカルの実装を、同じ時刻なら挿入順（安定ソート）に直した。

### 16.2 破棄の期限と、期限切れの記録・通知（Issue #204）

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/federation-expiry.test.ts`（新規） | 期限（既定 30 日）を過ぎた項目は、送らずに破棄し、連携のログに「期限切れ」（件数・メッセージ）で記録して、通知する（1）。破棄した項目は、状態「期限切れ」で、以後は送信の対象にならず、件数に数える（1）。期限の境界: ちょうど 30 日は破棄しない・30 日と 1 ミリ秒は破棄する（1）。期限は設定値（7 日）で変えられ、ログ・通知の日数も変わる（1）。同じ実行で、期限内の項目は送り、期限切れだけを破棄する（1）。農業情報基盤が停止中でも、期限切れは破棄し、期限内だけが保留になる（1）。通知は 60 分に 1 件で、60 分が過ぎたら、また通知する（1） |
| 結合: `tests/integration/repository-contract.test.ts`（3 通り） | 連携キュー: 期限切れの項目は、送信の対象にも、戻す対象にも含めず、状態ごとの件数に数える（1 × 3） |
| 単体: `tests/unit/backend/runtime/config.test.ts` | `FEDERATION_EXPIRY_DAYS`: 既定 30 日・環境変数で変えられる（1）。境界値 1・365 は有効（2）。範囲外・不正（0・366・小数・数値でない・負）は設定エラー（5） |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx` | 連携の記録の「期限切れ」と、連携キューの期限切れの件数を表示する（1） |
| 単体: `tests/unit/frontend/notifications-page.test.tsx` | 連携の期限切れの通知を、種別「連携の期限切れ」で表示し、種別の絞り込みにも選べる（1） |
| E2E: `tests/e2e/UC-11-federate-data.ts` | 停止が 30 日を過ぎて続くと、送れていない項目を破棄し、連携のログに「期限切れ」で記録して、通知する（期限の直前の 29 日では保留のまま）。復旧しても、破棄した項目は送らない（1。`pnpm test:e2e` の UC-11・UC-16・停止と復旧のシナリオ 36 件が成功） |

**変更した既存のテスト（仕様の変更に伴う。期待する振る舞いは、変えていない）**: 状態「期限切れ」の追加で、連携キューの件数の応答に `EXPIRED` が増え、ジョブの要約に `expired` が増えたため、完全一致で比べていた期待値に、`EXPIRED: 0`・`expired: 0` を足した（`repository-contract.test.ts`・`dynamodb-adapter.test.ts`・`runtime-resilience.test.ts`・`federation-recovery.test.ts`）。画面のテストの連携キューのデータに `EXPIRED: 5` を足した（`ingestion-page.test.tsx`）。通知サービスの偽物に、新しいメソッド（`notifyFederationExpired`）を足した（`evaluation-notification.test.ts`・`ingestion.test.ts`・`ingestion-reliability.test.ts`）。

実測（2026-11-02。手元（Windows））: `pnpm test:unit` は、96 ファイル・2137 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.4%・Branches 95.81%・Functions 99.73%・Lines 99.38%。E2E の追加分は、実装のあとに書いた（結合・単体は、先に失敗を確認した）。

### 16.3 連携キューの 1 項目の大きさの確認と対応（Issue #205）

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/domain/federation-payload.test.ts`（新規） | 上限（1,000 件）以下は、分割せず、そのまま 1 項目（1）。上限を超えたら、上限の件数ごとに分け、順序を保ち、参照に連番・内容に part を持たせ、元の情報（sourceId・fileId）を引き継ぐ（1）。観測値の配列を持たない内容は、そのまま（1）。境界: 1,001 件は、1,000 件と 1 件の 2 項目（1） |
| 結合: `tests/integration/federation-item-size.test.ts`（新規。DynamoDB Local） | DynamoDB の 1 項目の上限（約 400 KB）を超える観測値（3,500 件。約 1 MB）も、4 項目に分けて積め、すべて送れる（1。**変更前は、DynamoDB の項目の大きさの上限で失敗することを確認した**）。上限以下（1,000 件）は、分割せず、これまでと同じ参照・内容（1）。取り込み: 環境センサーの CSV（700 行 × 4 項目 = 2,800 件）を取り込むと、1,000・1,000・800 件の 3 項目に分けて積み、すべて送る（1） |

実測（DynamoDB Local。Issue #205 の確認。一時のテストで測り、削除した）: 観測値 1 件は、JSON で約 307 バイト。1,000 件（約 307 KB）・1,200 件（約 368 KB）・1,300 件（約 399 KB）・1,500 件（約 460 KB）まで保存でき、**2,000 件（約 614 KB）で、項目の大きさの上限を超えて失敗した**（実際の DynamoDB の上限は、約 400 KB。ここで使った DynamoDB Local は、JSON より、小さく数える。保存できた件数に余裕を見て、1 項目 1,000 件にした）。

実測（2026-11-02。手元（Windows））: `pnpm test:unit` は、98 ファイル・2144 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.4%・Branches 95.81%・Functions 99.73%・Lines 99.38%。E2E: UC-11・シナリオ（停止と復旧）の 15 件が成功（別ポート 18787・15173）。**テストの期待値の変更・削除・スキップはしていない**。

## 17. 観測値の一覧の、値・カテゴリ順の並べ替えとキーワード検索で、期間（31 日以内）を必須にする（Issue #91。ADR-0007 の判断）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

### 17.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/observation-list-period.test.ts`（新規） | 期間が必須の操作の判定（計測日時の順・空白だけのキーワードは不要。値・カテゴリの順・キーワードは必要）（2）。期間の判定（上限 31 日。開始・終了のどちらかがない = MISSING。境界: ちょうど 31 日は有効・1 ミリ秒超は TOO_LONG。短い期間は有効。案内の文言）（4） |
| 結合: `tests/integration/viewpoint-queries.test.ts`（GET /observations） | 値の順・カテゴリの順・キーワードで、期間がなければ 400（`from`・`to` の項目ごとのエラー）（3）。片方だけでも 400（指定していない方の項目）（1）。境界: ちょうど 31 日は受け付け、31 日と 1 ミリ秒・32 日は 400（1）。計測日時の順は、期間がなくても、31 日を超えても受け付ける。空白だけのキーワードも期間は不要（1） |
| 単体: `tests/unit/frontend/observations-page.test.tsx`（SC-09） | 値の順・カテゴリの順・キーワード・開始日だけ・終了日だけで、案内を表示し、API を呼ばない（5）。31 日を超える期間（10/1〜11/1 の 32 日分）で、案内（1）。31 日以内（10/1〜10/31）なら、並べ替え・キーワード付きで取得し、案内は出さない（1）。日時順・空白だけのキーワードは、期間なしで一覧を表示（1）。画面の操作: 値の順で案内、期間を入れると一覧に戻る（1） |
| 単体: `tests/unit/frontend/viewpoint-pages.test.tsx`（SC-02 の元データ） | 診断期間が 31 日を超えるとき、既定は診断期間の全体で取得し、案内なし（1）。値の順・キーワードを使うと、終了日時から 31 日分に絞って取得し、その旨を表示し、戻すと診断期間の全体に戻る（2）。診断期間が 31 日以内なら、そのまま取得（1）。評価前（診断期間なし）は、キーワード・並べ替えを無効にして案内し、日時順で取得する（1） |
| E2E: `tests/e2e/UC-20-view-observations.ts` | 期間なしで値の順・カテゴリの順・キーワードを選ぶと案内が出て、期間を指定すると一覧に戻る。日時順は全期間を表示（1）。期間が 31 日を超えると案内、ちょうど 31 日（開始日から終了日まで 31 日分）は一覧（1）。API は、期間のない・31 日を超える値・カテゴリの順・キーワードを、400（`from`・`to` のエラー）で拒否し、日時順は受け付ける（1） |

### 17.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

値・カテゴリの順の並べ替えと、キーワード検索に期間が必須になったため、これらを使う既存のテストに、期間（31 日以内）の指定を加えた。**期待する結果（件数・並び）は、変えていない**。テストの削除・スキップはしていない。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/integration/viewpoint-queries.test.ts` | キーワード検索（8 件の表）・該当なしのキーワード・値とカテゴリの並べ替え（3 件）の API 呼び出しに、期間（データを含む 7 日間）を付けた | API が、期間のない呼び出しを 400 にするため |
| `tests/unit/frontend/observations-page.test.tsx` | 「ページ分割と、取得失敗の表示」で、キーワードを入力する前に、期間（URL の `from`・`to`）を指定して始めるようにした | 画面が、期間のないキーワードで、API を呼ばず、案内を示すため（取得失敗の再現ができなくなる） |
| `tests/e2e/UC-20-view-observations.ts` | キーワード 6 件・値の並べ替え 2 件・カテゴリの並べ替え 1 件で、一覧を開くときに、期間（`?from=2026-10-08&to=2026-10-09`）を指定する | 同上 |
| `tests/e2e/UC-07-input-missing-data.ts`・`UC-09-import-sensor-data.ts` | 観測値の一覧を、キーワード付きで開く URL に、期間を加えた | 同上 |
| `tests/stress/stress-01-single-user.ts`・`stress-02-concurrent-users.ts`（負荷テスト） | stress-01: 直近 30 日の期間の指定を、キーワード・値・カテゴリの並べ替えの計測が済むまで続け、期間の絞り込みの解除は、そのあとに移した。stress-02: 値の昇順の並べ替えの前に、直近 30 日の期間を入力する | 同上。**Issue #91 の PR で、負荷テストへの反映を漏らし、リリースの PR（`main` 宛ての CI の stress）で、失敗して見つかった。** 修正後、手元で、CI と同じ倍率（`STRESS_LIMIT_FACTOR=1.5`）で、4 件成功 |

実測（手元（Windows））: 上の変更の確認として、E2E の UC-20・UC-07・UC-09・UC-02 の 189 件が成功（別ポート 18787・15173）。`pnpm test:unit` は、99 ファイル・2171 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.41%・Branches 95.86%・Functions 99.73%・Lines 99.39%。**途中の 1 回の全体実行で、2 件（`entry-pages.test.tsx` の満足度の修正・`demo-data-cli.test.ts` の reset）が失敗したが、単独で再実行すると成功し、再度の全体実行も成功した（全体実行時の負荷による不安定さ。この変更とは無関係）**。結合・単体は、先に失敗を確認してから実装した。E2E の追加分は、実装のあとに実行した。

## 18. 認証情報の登録と SecretPort の AWS 実装のうち、SecretPort のパラメータストア実装（Issue #206。ADR-0016 の D-55）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

### 18.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/application/secret-reference.test.ts`（新規） | 参照名の検証: 正しい形式（5）、不正（空・絶対パス・末尾の `/`・`..`・空の階層・大文字・空白・日本語・5 階層・65 文字・先頭の記号の 13）、境界（64 文字・4 階層）（1）、エラーに参照名を含めない（1） |
| 単体: `tests/unit/backend/infrastructure/ssm-secret.test.ts`（新規。クライアントの偽物） | 読み取り: 接頭辞・復号つき・未設定・不正な参照名はパラメータストアに送らない（3）。キャッシュ: 5 分以内は呼ばない・5 分ちょうどで取り直す・`refresh` ですぐ取り直す・未設定もキャッシュ・書き込みでキャッシュが新しい値になる（5）。書き込み: SecureString・上書き・標準・空と 4 KB 超の拒否と 4 KB ちょうど（2）。状態: 設定済み・更新日時・復号しない・未設定・キャッシュしない（3）。失敗: 読み取り・書き込み・状態の確認のエラーに、値・AWS のエラーの内容が出ない・失敗はキャッシュしない（4。合計 17） |
| 単体: `tests/unit/backend/infrastructure/local-secret.test.ts`（新規） | メモリ: 書き込み・読み取り・状態・上書きと更新日時・不正な入力の拒否（3）。環境変数: 参照名の変換・書き込みはメモリだけで環境変数が優先されない・状態に値を含めない（3） |
| 単体: `tests/unit/backend/runtime/config.test.ts` | `CREDENTIAL_STORE`・`CREDENTIAL_PATH_PREFIX`: 既定はメモリ（1）、ssm はパスの接頭辞が必須（1）、接頭辞の不正（先頭・末尾の `/`・大文字・空の階層・`..`・空白）は設定エラー（6）、不明な保管先（1）、メモリでは接頭辞を使わない（1） |
| 結合: `tests/integration/secret-store-wiring.test.ts`（新規） | コンテナの組み立て: 既定はメモリ（1）。`CREDENTIAL_STORE=ssm` は、環境のパスの下に SecureString で書き込み・読み取る（1）。失敗しても、エラーの種類の名前だけをログに残し、値・AWS のエラーの内容は、ログにもエラーにも出ない（1） |
| IaC: `infra/test/evaluation-stack.test.ts` | 環境変数: `CREDENTIAL_STORE=ssm`・環境ごとのパスの接頭辞が、API・ジョブの両方に入る（1）。IAM（API）: パスの下の `ssm:GetParameter`・`ssm:PutParameter`、暗号化の鍵は `kms:ViaService` に限る・全リソースの権限はない（1）。IAM（ジョブ）: 読み取りだけで、書き込み・暗号化の権限はない（1） |
| IaC: `infra/test/apps.test.ts` | パスの接頭辞が、サイトの環境ごとに分かれ（開発 `/sfm/development/`・本番 `/sfm/production/`）、IAM のリソースも、環境のパスの下だけ（1） |

### 18.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/unit/backend/infrastructure/adapters.test.ts` | 環境変数の SecretPort のテスト 1 件: 非同期（`await`）にし、参照名を `FILE_SERVER` から `file-server`（環境変数は `SECRET_FILE_SERVER` のまま）にした。期待する値は、変えていない | `SecretPort` を、非同期の読み取り・書き込み・状態を持つ形に作り直した（D-55）。参照名を、小文字の形式に限った（パスの安全のため） |
| `infra/test/evaluation-stack.test.ts` | ジョブの IAM のテスト 1 件: 許可する操作に、パラメータストアの読み取りと、復号を加え（`SSM_JOB_ACTIONS`・`KMS_SSM_JOB_ACTIONS`）、ステートメントの数を 3 から 5 にした。書き込み・暗号化の操作が、ないことの確認を加えた | ジョブの Lambda に、秘密情報の読み取りの権限を付けたため（最小権限は、保つ） |

実測（手元（Windows））: `pnpm test:unit` は、103 ファイル・2231 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.41%・Branches 95.83%・Functions 99.73%・Lines 99.39%。**AWS での実環境の確認（IaC の適用後の、IAM のシミュレーター。operations.md 10.3）は、開発サイトで、確認済み**（2026-11-05。ユーザーが実行。環境変数・パラメータストアの権限・暗号化の鍵の権限が、すべて期待どおり）。実際の暗号化・復号は、#207・#241 で確認する。本番サイトは、未実施。

## 19. ファイルサーバーの接続（HTTP）の暫定設計（Issue #172。ADR-0022）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

### 19.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/infrastructure/address-guard.test.ts`（新規。88 件） | 拒否する IPv4・IPv6（ループバック・プライベートの境界・169.254〔メタデータ〕・キャリアグレード NAT・予約・マルチキャスト・IPv4 マッピング〔10 進・16 進〕・NAT64・6to4 など）、許可する IPv4・IPv6（範囲の外側の境界）、IP アドレスとして読めない値は拒否、拒否・許可するホスト名（内部のドメイン・数字だけ・16 進）、接続設定のホスト（[IPv6] を含む） |
| 単体: `tests/unit/shared/file-server-connection.test.ts`（新規。77 件） | 接続設定のスキーマ: MOCK・HTTP の既定値・ホスト（有効・無効・小文字化）・ポート・プロトコル・ファイルパス（有効・無効）・認証方式・API キーのヘッダー名（予約済みの名前の拒否）・認証情報の値は持てない・取り込み元の設定への connection の追加（既存の設定は MOCK として読める。変更では省略できる）・接続先の表示 |
| 単体: `tests/unit/backend/infrastructure/http-probe.test.ts`（新規。41 件。手元の HTTP サーバーに実際に接続） | 成功（HEAD・405 のとき GET の Range・空のファイル〔416〕・認証のヘッダー）、失敗の理由（HTTP の状態 8 種・リダイレクトに従わない・接続できない・タイムアウト・エラーの文言に接続先・ファイルパス・認証情報を含めない）、内部のアドレスの拒否（接続せずに拒否・名前の解決の結果が内部〔DNS リバインディング〕・1 つでも内部なら拒否・許可の指定・名前を解決できない）、ネットワークのエラーの分類 |
| 単体: `tests/unit/backend/application/file-server-credentials.test.ts`（新規。23 件） | 秘密情報の参照名、認証のヘッダー（NONE・Basic〔JSON〕・Bearer・API キー・未設定・形式違い・ヘッダーの注入・エラーに値を含めない） |
| 単体: `tests/unit/backend/application/routing-file-source.test.ts`（新規。11 件） | MOCK はこれまでのファイルソースへ。HTTP: 秘密情報から認証のヘッダーを組み立てて接続テスト・NONE は秘密情報を読まない・未設定は接続しない・保管先の障害・認証に失敗したら取り直して 1 度だけ再試行・値が同じなら再試行しない・取り込み元ごとの接続設定。一覧・取得は NOT_IMPLEMENTED |
| 単体: `tests/unit/backend/runtime/config.test.ts`（3 件を追加） | `HTTP_FILE_SOURCE_ALLOW_PRIVATE`: 既定は拒否・ローカル・テストでは許可・本番では指定しても拒否 |
| 結合: `tests/integration/http-file-source.test.ts`（新規。29 件） | 接続設定の保存（既定は MOCK・保存と変更履歴・connection の省略は現在を保つ・MOCK に戻せる・不正な設定・内部のアドレス 6 種の拒否・許可の指定）、接続テスト（認証なし・Basic・Bearer・API キー・認証情報が未設定・失敗の理由〔接続先・認証情報を含めない〕・認証情報の更新の反映・保存済みの設定が内部のアドレスだった場合の拒否・MOCK はこれまでどおり）、HTTP の取り込み元の取り込みは失敗として記録される |
| 画面: `tests/unit/frontend/ingestion-connection.test.tsx`（新規。18 件） | 接続方式の切り替え・保存済みの設定の表示・ポートの案内・平文 HTTP の警告・保存（送る内容・変えていないときは connection を送らない・不正な入力・サーバーのエラーの表示）・接続テストの失敗の理由・認証情報の入力欄がない・参照のみ |
| E2E: `tests/e2e/UC-15-configure-file-server-connection.ts`（新規。8 件） | 既定は MOCK・HTTP を選ぶと入力が出る・保存して再読み込みしても保持・接続テストに成功し、テスト用サーバーには HEAD だけが届く・モックに戻せる・平文 HTTP の警告・不正な入力は保存しない・ファイルがない（404）理由の表示・認証情報が未設定で接続しない・API キーのヘッダー名 |

### 19.2 変更した既存のテスト

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| （なし） | 既存のテストの期待値・内容は、変更していない（追加のみ） | - |

E2E の設定（`playwright.config.ts`）に、環境変数 `HTTP_FILE_SOURCE_ALLOW_PRIVATE=true` を加えた（手元のテスト用サーバー〔127.0.0.1〕に接続するため。内部のアドレスの拒否は、既定で有効。拒否そのものは、単体・結合テストで確かめる）。

実測（手元（Windows））: `pnpm test:unit` は、110 ファイル・2521 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.28%・Branches 95.6%・Functions 99.64%・Lines 99.27%。E2E は、UC-15・UC-16 の既存 54 件と、新規 8 件（UC-15-configure-file-server-connection.ts）が、すべて成功（空きポートで実行）。

## 20. ファイルサーバーの認証情報を、画面から、書き込み専用で登録する（Issue #207。D-47）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

### 20.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/ingestion-credentials-input.test.ts`（新規。24 件） | 認証情報の登録の入力のスキーマ: Basic（ユーザー名・パスワードの有効・無効・境界。`:`・制御文字）、Bearer・API キー（空白の除去・空・空白・改行〔ヘッダーの注入〕・日本語・長さ・境界）、認証方式 NONE・未知・組み合わせ違い、認証情報の状態（値を持たない） |
| 結合: `tests/integration/ingestion-credentials.test.ts`（新規。28 件） | 状態（認証が不要・未設定・設定済みと更新日時・上書きで更新日時が変わる・保管先の障害は UNAVAILABLE）、登録（Basic は JSON・Bearer・API キー・応答に値を含めない・取り込み元ごとに別の保存名・登録した認証情報で接続テストが成功）、入力の検証（認証方式が保存済みと違う・不正な値 12 種・認証が不要な設定・存在しない取り込み元）、権限（`ingestion:configure` がなければ 403）、値を残さない（変更履歴・ログ・保管先の失敗・設定の取得の応答） |
| 画面: `tests/unit/frontend/ingestion-connection.test.tsx`（11 件を追加） | 状態の表示（未設定・設定済み〔更新日時〕・確認できない・不要）、Basic の入力（伏せ字・保存・入力を空に戻す・画面に値を残さない）、Bearer・API キー、不正な入力 3 種と、トークンの空白、サーバーの項目のエラー、認証方式が未保存のときの案内、新しく選んだだけのときの案内、権限がない利用者 |
| E2E: `tests/e2e/UC-15-configure-file-server-connection.ts`（2 件を追加） | 認証情報を書き込み専用で登録し、「設定済み」と更新日時を示し、再読み込みしても値を表示せず、登録した認証情報で接続テストが成功する（1）、認証方式を変えて未保存のときは、登録できない（1） |

### 20.2 変更した既存のテスト（仕様の変更に伴う）

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/integration/api.test.ts` | ルート一覧のテスト 1 件: 件数を 41 から 42 に、題名に認証情報の登録（`PUT /ingestion/{sourceId}/credentials`）を加え、そのルートを含む確認を 1 行加えた。ルートごとの権限のテスト（`it.each`）は、新しいルートの分が自動で増える | API を 1 つ追加したため（機能仕様書 4.1 にも追加） |
| `tests/unit/frontend/ingestion-connection.test.tsx` | #172 で追加した 1 件（「認証情報の値の入力欄は、この画面にはない」）を、削除し、上の 11 件に置き換えた | #172 では、入力欄がないことを、仕様としていた。#207 で、書き込み専用の入力欄を加えたため（ユーザーの承認済みの D-47） |
| `tests/e2e/UC-15-configure-file-server-connection.ts` | #172 で追加した 1 件（認証情報が未設定のとき〜入力欄はない）を、「状態は未設定」「入力欄は、保存後に出る」に変更した。テスト用サーバーに、Basic 認証を要求するファイルを加えた | 同上 |

実測（手元（Windows））: `pnpm test:unit`（`--maxWorkers=3`）は、112 ファイル・2585 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.21%・Branches 95.52%・Functions 99.6%・Lines 99.2%。E2E は、UC-15・UC-16 の既存 54 件と、UC-15-configure-file-server-connection.ts の 10 件が、すべて成功（空きポートで実行）。並列数を指定せずに全体を実行すると、`entry-pages.test.tsx`（満足度の入力）・`demo-data-cli.test.ts`・DynamoDB Local を使うテストが、負荷でタイムアウトすることがあった（単独・並列数を絞った実行では成功。この変更とは関係がない）。

## 21. ファイル仕様の仮決めを、「1 つのファイルを随時更新する」方式に見直す（Issue #174・#199。ADR-0003・ADR-0016 の D-08）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

### 21.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/ingestion-update-in-place.test.ts`（新規。13 件） | 変わった分だけ取り込む（初回は全件・新しい計測日時の記録が加わったら、その分だけ〔古い観測値の受信日時は変えない〕・同じ計測日時で値が違えば上書き・計測以外の部分だけが変わったときは何も保存せず受信日時も更新しない〔停止を検知できる〕・内容が同じなら何もしない・消えた行は反映しない・評価は変わった設備だけ・不正な値も同じ規則）。書き換えの最中のファイルを読まない（更新日時が 1 秒以内は次の周期に回す・境界〔ちょうど 1 秒〕・更新日時が未来なら読む・2 周期続けて回されたら 3 周期目は読む・読めたら数えをやり直す） |
| 単体: `tests/unit/backend/application/ingestion-settings.test.ts`（新規。4 件） | 既定の FormatProfile（ロボット `robot-json`・環境センサー `environment-sensor-json`）、保存済みの設定の旧い識別子（`environment-sensor-csv`）の読み替え（ほかの項目は変えない・保存し直すと旧い識別子が残らない・未知の識別子はそのまま） |
| 単体: `tests/unit/backend/infrastructure/adapters.test.ts`（1 件を追加） | UTF-8 の BOM つきの JSON も読める（ロボット・環境センサー） |
| 結合: `tests/integration/ingestion.test.ts`（1 件を追加） | 未登録のセンサーのデータは、読み取れなかったものとして数える（CSV では、同じファイルに混ぜていた。JSON は 1 ファイル 1 設備のため、別に確認する） |
| 結合: `tests/integration/demo-feed.test.ts`（1 件を追加） | 次の区間でファイルが上書きされたら、新しい区間の観測値だけを取り込む（消えた古い区間は反映しない） |

### 21.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

仕様の変更: (1) 環境センサーの形式を、CSV から JSON に置き換えた（ユーザーの承認済み。CSV のプロファイル・サンプル・テストと、CSV の読み取りの実装を削除）。(2) 取り込みを、変わった観測値だけにした（D-08）。(3) 更新日時が 1 秒以内のファイルを、次の周期に回す（D-08）。(4) 合成データの生成を、取り込み元ごとに 1 つのファイル（`latest.json`）を上書きする方式にした。**テストの期待値を、通すためだけに書き換えてはいない**。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/unit/backend/infrastructure/csv-parsing.test.ts` | **削除** | CSV の読み取りの実装を削除したため（承認済み） |
| `tests/fixtures/file-server/environment-sensor/` | CSV の 3 つ（`sensor-sample-001.csv`・`-002-invalid.csv`・`-003-bad-header.csv`）を削除し、JSON の 3 つ（`sensor-sample-001.json`・`-002-invalid.json`・`-003-bad-structure.json`）を新設 | (1) |
| `tests/unit/backend/infrastructure/adapters.test.ts` | FormatProfile の環境センサーのテストを、CSV から JSON に書き換え。版の表記（ロボット `0.2.0`・環境センサー `environment-sensor-json@0.1.0`）を更新 | (1)・ADR-0003 の更新 |
| `tests/integration/ingestion.test.ts` | 環境センサーのテスト（CSV を読む・不正・見出しの違い）を JSON に書き換え。**不正なサンプルの件数**: 取り込み 2 件・読み取れなかった 4 件 → 3 件・3 件（JSON は 1 ファイル 1 設備で、項目の一部だけの記録は読める。CSV の「列の不足」「未登録のセンサー」の行はない）。版の表記。**スタブのファイルの更新日時**を、時計の 1 分前に（`STUB_MODIFIED_AT`） | (1)・(3)。更新日時が時計と同じだと、次の周期に回されるため |
| `tests/integration/ingestion-reliability.test.ts` | 列名が変わった CSV → 項目名が変わった JSON。スタブのファイルの更新日時を、時計の 1 分前に | (1)・(3) |
| `tests/integration/management-api.test.ts` | 版の表記（`robot-json@0.2.0`） | ADR-0003 の更新 |
| `tests/integration/s3-ingestion.test.ts` | 環境センサーのサンプルを JSON に。S3 のオブジェクトの更新日時を、時計の 1 分前に | (1)・(3) |
| `tests/integration/federation-item-size.test.ts` | 700 行の CSV → 700 記録の JSON（件数・項目の分け方の期待は、同じ。2,800 件・1,000／1,000／800 件） | (1) |
| `tests/integration/demo-feed.test.ts` | 区間ごとのファイル（`robot-<時刻>.json`・`sensor-<時刻>.csv`）の期待を、取り込み元ごとの `latest.json`（JSON。直近 4 区間の記録）に書き換え。同じ名前・同じ内容の確認は、上書きの確認に。取り込みの件数の期待は、ファイル数（4）→ 1 | (4) |
| `tests/integration/demo-data-cli.test.ts`・`s3-file-source.test.ts`・`tests/unit/backend/infrastructure/clear-bucket.test.ts` | 置くオブジェクトの名前だけ（`.csv` → `.json`）。期待は、同じ | (1)・(4) |
| `tests/support/fake-s3.ts`・`tests/support/test-constants.ts` | 偽の S3 に、更新日時を指定する補助（`setModifiedAt`）、スタブの更新日時の定数（`STUB_MODIFIED_AT`）を追加 | (3)・(4) |
| `tests/e2e/support/app.ts`・`UC-08`〜`UC-12`・`UC-15`・`UC-16`・`UC-24`・`scenario-*` | センサーの CSV の生成（`sensorCsv`）を JSON の生成（`sensorJson`）に。ファイル名の `.csv` → `.json`。サンプルのファイル名。版の表記 | (1) |
| `tests/e2e/UC-09-import-sensor-data.ts` | CSV 固有のテストを JSON に書き換え（BOM・CRLF つき CSV → BOM・CRLF つき JSON、ヘッダーのみの CSV → 記録が空の JSON、見出しの違う CSV → 構造の違う JSON）。**件数の期待**: 同じ名前で内容が訂正されたファイルの再取り込み 8 件 → 2 件（温度の 2 件だけが変わった。D-08）、不正なサンプル 取り込み 2 件・読み取れなかった 4 件 → 3 件・3 件 | (1)・(2) |
| `tests/e2e/UC-16-check-ingestion-status.ts` | 不正なサンプル（一部成功）の件数 2・4 → 3・3 | (1) |
| `tests/stress/support/files.ts`・`scale.ts`・`stress-03-bulk-ingestion.ts` | 環境センサーのファイルを JSON に。置いたファイルの更新日時を、1 分前にする（置いた直後に実行しても、次の周期に回されない） | (1)・(3) |

### 21.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、113 ファイル・2599 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.22%・Branches 95.54%・Functions 99.6%・Lines 99.21%。E2E（空きポートで実行）: UC-08（22 件）・UC-09（27 件。件数の期待を直したあと）、UC-05・UC-10〜UC-12・UC-15（2 ファイル）・UC-16・UC-17・UC-24・`scenario-configuration-changes`・`scenario-outage-recovery`・`scenario-scheduled-ingestion` の 210 件が成功。UC-16 の 1 件（不正なサンプルの件数）は、期待を直したあと、該当の 6 件（取り込みの結果の同値分割）を再実行して成功した（ファイル全体の再実行は、していない）。負荷テスト（`tests/stress/`）は、実行していない（ファイルの生成を JSON にしたのみ。型・lint は成功）。

## 22. 設備ごとのファイルパス（Issue #119 の 1 つめの PR。ADR-0023）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。HTTP のアダプタ（2 つめの PR）のテストは、その PR で、この章に追記する。

### 22.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/equipment-source-file-path.test.ts`（新規。18 件） | ファイルパスの形式（有効な値・`/` で始まらない・末尾が `/`・`.`/`..`/空の区間・クエリ・フラグメント・空白・`%`・501 文字・1 文字）。設備の登録・修正のリクエストで、ロボット・センサーは指定できる／ハウスは拒否（項目名 `sourceFilePath`）／不正な形式は拒否。保存済みの設備のスキーマの規則 |
| 結合: `tests/integration/equipment-source-file-path.test.ts`（新規。12 件） | 登録（ロボット・センサー・応答と一覧に含む・任意・変更履歴に残る）、不正な形式 5 種（400・登録しない）、ハウスは 400、同じ種別の中の重複は 409・種別が違えば登録できる・削除した設備の分は重複にしない。修正（設定・変更・解除〔省略〕・自分自身と同じ値・ほかの設備と重複は 409・ハウスは 400・不正な形式は 400） |
| 結合: `tests/integration/repository-contract.test.ts`（1 件 × 2 実装を追加） | 設備のファイルパスの保存・取得（メモリ・DynamoDB Local の両方） |
| 単体: `tests/unit/frontend/equipment-page.test.tsx`（3 件を追加） | 一覧にファイルパスを表示（ハウス・未設定は「—」）、登録（入力すれば送る・空なら送らない・不正な形式は送らず項目に表示・登録後に入力を空にする）、修正（変更・解除・ハウスには項目がない） |
| E2E: `tests/e2e/UC-12-manage-equipment.ts`（1 件を追加） | ファイルパスの重複（同じ種別）は登録できない・形式が不正なら登録できない |

### 22.2 変更した既存のテスト

仕様の変更に伴う、期待値の変更はない（**既存の期待値は、書き換えていない**）。次の 2 件に、確認を**追加**した。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/e2e/UC-12-manage-equipment.ts` | 「ハウスを登録 → ロボット・環境センサーを紐づけて登録」で、ロボットにファイルパスを指定し、一覧に表示されることを確認。「名称・データ上の識別子を修正できる」に、ファイルパスの修正を追加（テスト名を「名称・データ上の識別子・ファイルパスを修正できる」に）。登録の補助（`addChild`）に、ファイルパスの入力を追加 | 設備の登録・修正の項目が増えたため |

### 22.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、115 ファイル・2635 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.23%・Branches 95.57%・Functions 99.6%・Lines 99.21%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-12 の 30 件が成功、追加した重複のテスト 1 件は、初回に失敗した（先に、サーバーの重複のエラーを出すと、そのエラー表示が残り、次の入力検証のエラーより優先して表示されるため。既存の画面の挙動で、今回の変更ではない）。確認の順序（入力検証 → 重複）を直して、この 1 件を単独で再実行し、成功した（UC-12 全体の再実行は、していない）。`scenario-responsive-layout`・`scenario-configuration-changes`・`scenario-user-onboarding` の 6 件が成功。

## 23. HTTP のファイルサーバーの一覧・取得（Issue #119 の 2 つめの PR。ADR-0023）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。設備ごとのファイルパス（1 つめの PR）は、22 章。

### 23.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/infrastructure/http-file-reader.test.ts`（新規。25 件。手元の HTTP サーバーに実際に接続） | メタデータ（HEAD で大きさ・更新日時・本文は取得しない／`Last-Modified`・`Content-Length` がなければ不明／不正な `Last-Modified` は不明／405 のとき GET の Range〔`Content-Range` の大きさ〕／空のファイル〔416〕は大きさ 0／認証のヘッダーと、引数のパス）、失敗の理由（401・403・404・500・302・418）、内部のアドレスの拒否。取得（日本語・分割して届く本文／空／上限を超える本文〔`Content-Length` なしでも途中で失敗・`Content-Length` が超過なら読まずに失敗〕／上限ちょうどは読める／状態コード 4 種とリダイレクトに従わない／応答が途中で切れる・応答しない／内部のアドレスの拒否／エラーの文言に接続先・ファイルパス・認証情報を含めない） |
| 単体: `tests/unit/backend/application/routing-file-source.test.ts`（12 件を追加。11 → 23 件） | 接続テスト（ファイルパスが設定された最初の設備〔設備 ID の順。パスのない設備・削除済み・別の種別は使わない〕／設備がなければ接続せずに NO_FILE_PATH）。一覧（設備ごとのファイル・識別子はファイルパス・更新日時の古い順・同じなら識別子の順／更新日時・大きさが不明なら 1970 年・0／見つからない設備は除き、ほかの失敗は一覧全体の失敗／設備がなければ空・接続しない／取り込み元の種別に合う設備だけ／認証のヘッダーと、認証失敗時の取り直し〔1 度だけ〕／未設定なら接続しない）。取得（一覧のファイルパスで取得・上限と接続設定を渡す／設備にないパスは取得せずに NOT_FOUND／認証失敗時の取り直し〔値が同じなら再試行しない〕／TOO_LARGE を伝える） |
| 結合: `tests/integration/http-file-source-contract.test.ts`（新規。5 件） | FileSourcePort の契約テスト（モック・S3 と同じ契約）を、HTTP のアダプタ（手元の HTTP サーバー・設備ごとのファイルパス）に適用 |
| 結合: `tests/integration/http-file-source.test.ts`（取り込みの 1 件を、8 件に置き換え。29 → 34 件。ほかに、接続テスト・設定の保存は、ファイルパスの設備への移行に合わせて変更） | 取り込み（設備のファイルの取得・取り込みと、接続テスト／`Last-Modified` を返さないサーバーでも取り込める／同じ内容は取り込み直さず、書き換わったら変わった分だけ／Bearer の認証〔トークンなしは失敗・理由に値・接続先・ファイルパスを含めない〕／認証情報が違う〔401〕と何も取り込まない／サーバーにファイルがない設備は対象にならない／大きさの上限を超えるファイルは取得せずに失敗〔GET を送らない〕／ファイルパスが設定された設備がなければ接続テストは、その旨で失敗〔接続しない〕） |
| 単体: `tests/unit/shared/file-server-connection.test.ts`（1 件を追加） | 接続設定は、ファイルパスを持たない。保存済みの設定に残る `filePath` は、読み出すときに、無視する（移行） |
| 単体: `tests/unit/frontend/ingestion-connection.test.tsx`（既存の 2 件に確認を追加） | SC-11 に、ファイルパスの入力欄がなく、設備ごとという案内を表示する（HTTP のときだけ） |
| E2E: `tests/e2e/UC-15-configure-file-server-connection.ts`（2 件を追加。10 → 12 件） | ファイルパスが設定された設備がないときの接続テスト／設備に設定したファイルパスのファイルを、即時取得で取り込む（同じ内容は取り込み直さない。サーバーには HEAD と GET だけが届く） |

### 23.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

仕様の変更: (1) 取り込み元の接続設定から `filePath`（1 取り込み元 = 1 ファイル）を廃止し、設備ごとのファイルパスにした（ADR-0023）。(2) HTTP の一覧・取得を実装した（それまでは「まだ使えません」の失敗）。(3) 失敗の理由に `TOO_LARGE`・`NO_FILE_PATH` を追加し、`NOT_IMPLEMENTED` を削除した。**テストの期待値を、通すためだけに書き換えてはいない**。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/unit/shared/file-server-connection.test.ts` | 接続設定の入力から `filePath` を除く。「ファイルパス」の検証（有効 3 件・無効 12 件。77 → 63 件）を削除し、同じ事例を、共有のスキーマ（`FilePathSchema`）のテスト（`equipment-source-file-path.test.ts`。制御文字・バックスラッシュ・`/data/env.csv` を追加。18 → 21 件）に移した。接続先の表示（`describeConnectionTarget`）の期待から、パスを除く | (1)。検証の規則は、変えていない（設備のファイルパスで検証する） |
| `tests/unit/backend/application/routing-file-source.test.ts` | 取り込み元に、設備（ファイルパスつきのロボット）を渡す。振り分けの依存の形を変更。HTTP の一覧・取得が「まだ使えません」になる確認（1 件）を、実際の一覧・取得の確認に置き換え | (1)(2) |
| `tests/unit/backend/infrastructure/http-probe.test.ts` | 接続設定の `filePath` を、呼び出しの `path` 引数に（41 件のまま。期待は同じ） | (1) |
| `tests/unit/frontend/ingestion-connection.test.tsx` | ファイルパスの入力・保存の内容・不正な入力（2 件）の確認を削除し、案内の確認に | (1) |
| `tests/integration/http-file-source.test.ts` | 接続設定から `filePath` を除く。不正なファイルパス 2 件の確認を削除。接続テストの前提に、ファイルパスつきの設備を加える。取り込みの「まだ使えません」の確認を、実際の取り込みの確認に置き換え | (1)(2) |
| `tests/integration/ingestion-credentials.test.ts` | 接続テストの 1 件で、ファイルパスつきの設備を準備する | (1)。接続テストは、設備のファイルで行うため |
| `tests/unit/backend/application/file-server-credentials.test.ts` | 接続設定から `filePath` を除く | (1) |
| `tests/support/file-source-contract.ts` | 契約に、名前から識別子を求める `fileIdOf`（省略は名前そのもの）を加える。モック・S3 の期待は、変えていない | HTTP では、ファイルの識別子がファイルパスのため |
| `tests/e2e/UC-15-configure-file-server-connection.ts` | ファイルパスの入力・保存後の表示・不正な入力の確認を削除し、設備に API でファイルパスを設定する補助に置き換え。テスト用サーバーが、ファイルの内容と `Last-Modified` を返す。接続テストで届くリクエストの期待は、同じ（HEAD 1 件） | (1)(2) |

### 23.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、117 ファイル・2669 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.23%・Branches 95.57%・Functions 99.6%・Lines 99.22%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-15 の 12 件、UC-08・UC-09・UC-16 の 70 件が成功（モックの取り込みが、振り分けの変更後も動くことの確認）。

## 24. 通知の条件の見直し（Issue #236。ADR-0019 の D-37・D-38・D-42）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様の変更: (1) 状態変化の通知を、時間による抑制（同じキー 60 分）から、**出来事で判定**する方式に変更（正常が 15 分以上続いたあとの悪化・履歴がないときは、新しい出来事として通知する。同じ出来事の中は、通知した重大度より重いときだけ通知する）。(2) 改善（異常 → 注意）は通知しない。(3) 「不明」は、状態の変化とみなさない（通知の判定では、履歴から除く。履歴には残す）。(4) ファイル単位の失敗の通知を、既定でオンにした。

### 24.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/domain/status-change-notification.test.ts`（新規。21 件） | 通知の判定（`isNotifiableStatusChange`）: 対象の状態・履歴がない・不明だけの履歴、改善・悪化・同じ状態、不明を挟んだ継続・不明を挟んで正常を経た再発・不明のあとの改善、再発（20 分・10 分・境界の 15 分と 14 分・指定した時間）、同じ出来事の中の行き来（注意 → 異常 → 注意 → 異常・注意のあとに短い正常を挟んで異常・異常のあとに短い正常を挟んで注意・区切りより前の異常を数えない） |
| 結合: `tests/integration/evaluation-notification.test.ts`（1 件を 6 件に置き換え。44 → 49 件） | 再発（異常 → 正常 20 分 → 異常は、60 分以内でも通知する）・短い行き来（正常 5 分は通知しない）・改善（通知しない）・注意 → 異常 → 注意 → 異常（2 回目の異常を通知しない）・不明を挟んだ継続（通知しない）・不明の記録が履歴に残る |
| 結合: `tests/integration/ingestion-reliability.test.ts`（1 件を 2 件に置き換え。17 → 18 件） | ファイル単位の失敗（形式違い）を、既定（設定なし）で通知する。設定で、オフにできる |
| 単体: `tests/unit/backend/runtime/config.test.ts`（1 件を追加。85 → 86 件） | `INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED` の既定は、true。false で、オフ |
| E2E: `tests/e2e/UC-10-detect-and-notify.ts`（2 件を、4 件に置き換え） | 再発（正常が 14 分続いたあとは通知しない・15 分続いたあとは通知する）、改善（通知しない）、不明を挟んだ継続（時間が経っても、通知しない） |

### 24.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

**テストの期待値を、通すためだけに書き換えてはいない**。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/unit/backend/domain/domain-rules.test.ts` | `isNotifiableTransition`（直前の 1 件との比較）の表（12 行）を削除（59 → 47 件）。判定は、履歴を使う `isNotifiableStatusChange` に置き換え、上の新しい単体テストで、同じ事例（履歴なし・注意 → 異常・同じ状態・不明など）と、新しい事例を確認 | (1)(2)(3)。「異常 → 注意」を通知する、という期待は、(2) により変わった |
| `tests/integration/evaluation-notification.test.ts` | 「状態が行き来しても、抑制の期間（60 分）内の同じ状態の通知は繰り返さず、期間が過ぎたら通知する」を、上の 6 件に置き換え。評価サービスの組み立て（2 件）に、通知の設定を渡す（型の変更のみ） | (1)。60 分の抑制は、状態変化の通知では、なくなった |
| `tests/integration/runtime-resilience.test.ts` | 評価サービスの組み立てに、通知の設定を渡す（型の変更のみ） | 評価サービスが、通知の設定を使うようになったため |
| `tests/integration/ingestion-reliability.test.ts` | 「既定（設定なし）では、ファイル単位の失敗（形式違い）を通知しない」を、「既定で通知する」と、「設定でオフにできる」に置き換え | (4) |
| `tests/e2e/UC-10-detect-and-notify.ts` | 「異常 → 不明 → 異常は、60 分以内は増やさない」を、「不明を挟んだ継続は、時間が経っても通知しない」に。「抑制の期間（60 分）が過ぎたあとに、再び異常になると、新しく通知する（境界 59 分・60 分）」を、「再発（境界 14 分・15 分）」に置き換え | (1)(3)。ステータスの変化の履歴は、時刻ごとに 1 件（同じ時刻の変化は上書きされる。既存の性質）のため、時計が止まっている E2E では、入力の削除の前に、時計を 1 分進める |
| `tests/e2e/UC-24-notify-ingestion-failure.ts` | 「形式違いは通知しない」を、「形式違いも、既定で通知する（ロボットは通知なし・センサーは通知 1 件）」に変更 | (4) |

### 24.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、118 ファイル・2685 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.24%・Branches 95.59%・Functions 99.6%・Lines 99.23%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-05・UC-06・UC-07・UC-08・UC-09・UC-10・UC-11・UC-16・UC-19・UC-21・UC-22・UC-23・UC-24 と、`scenario-outage-recovery`・`scenario-scheduled-ingestion`・`scenario-criteria-change`・`scenario-manual-entry-sharing`・`scenario-configuration-changes` が成功（2 回に分けて実行。初回に失敗した UC-10・UC-24 の 3 件は、上のテストの修正のあと、全体を再実行して成功した）。

## 25. 通知の経過・回復日時（Issue #238。ADR-0019 の D-42）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: 通知一覧の API が、状態変化の通知ごとに、経過（通知の時点から、同じ観点・設備の次の通知〔なければ現在〕までの、状態の変化。「不明」を除き、同じ状態が続くものは 1 件にまとめる）と、回復日時（最初に「正常」に戻った日時と、通知の時点からの経過秒数。なければ未回復）を返す。状態の変化の履歴から導出し、新しい保存はない。

### 25.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/domain/notification-progress.test.ts`（新規。15 件） | 導出（`buildNotificationProgress`）: 経過（10:00 異常 → 10:20 正常 → 10:40 異常・次の通知がなければ現在まで・次の通知より後と通知より前は含めない・次の通知の時点ちょうどは含め 1 分後は含めない・不明を除き同じ状態を 1 件にまとめる・通知の作成日時が変化の日時よりミリ秒だけ後でも通知の時点の状態とする・順不同の履歴）、回復日時（最初に正常に戻った日時と秒数・注意 → 異常 → 正常・未回復・端数の切り捨て・次の通知より後の回復は数えない）、経過を示せない（履歴なし・不明だけ・通知の時点以前の履歴なし） |
| 結合: `tests/integration/repository-contract.test.ts`（1 件 × 3 実装〔メモリ・ファイル・DynamoDB Local〕を追加。135 → 138 件） | 状態変化の通知の日時（`listStatusChangeTimes`）: 指定した日時より新しい（ちょうどは含めない）状態変化の通知だけの、設備・観点・作成日時を、古い順に返す（取り込み失敗の通知は含めない） |
| 結合: `tests/integration/evaluation-notification.test.ts`（4 件を追加。49 → 53 件） | 通知ごとの経過・回復日時（異常 → 正常 5 分 → 異常: 最初の通知は経過 3 件と回復 300 秒・最新の通知は未回復）、1 件ずつのページで読んでも同じ（次の通知が別のページにあっても導出できる）、注意 → 異常（注意の通知の経過に異常が入る）、取り込み失敗の通知には付けない・履歴がない状態変化の通知は null |
| E2E: `tests/e2e/UC-22-manage-notifications.ts`（2 件を追加） | 通知一覧の API が、経過（異常 → 正常 → 異常）と回復（300 秒）・未回復を返す。取り込み失敗の通知には、経過を付けない |

### 25.2 変更した既存のテスト

仕様の変更に伴う、期待値の変更はない（**既存の期待値は、書き換えていない**）。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/integration/federation-expiry.test.ts`・`runtime-resilience.test.ts` | 通知サービスの組み立てに、状態変化の履歴（`evaluations`）を渡す（型の変更のみ） | 通知サービスが、経過の導出に履歴を使うようになったため |

### 25.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、119 ファイル・2707 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.23%・Branches 95.59%・Functions 99.61%・Lines 99.22%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-05・UC-10・UC-22・UC-23・UC-24 が成功。

## 26. Web Push の配信を購読ごとにし、再送を倍々の間隔・1 時間で断念にする（Issue #237。ADR-0019 の D-38）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様の変更: (1) 配信の状態を、通知ごとに 1 つから、**購読ごと**（通知の `webPushDeliveries`）にした。通知の WEB_PUSH の状態は、そのまとめ（未完了の間は PENDING。すべて成功か、配信する相手がなければ SUCCESS。断念があれば FAILURE で終了）。失敗した購読にだけ再送し、二重配信がない（I-06 の解消）。(2) 再送の間隔を、1 分から倍々（上限 60 分）にし、通知を作ってから 60 分で断念する（それまでは、最大 3 回〔約 3 分〕で打ち切り）。(3) 配信の対象は、最初の配信の実行時点の有効な購読（I-07 を、設計として明記）。(4) Web Push の有効期限（TTL）を、期限までの残りの秒数にした（`NotifierPort.deliver` の `ttlSeconds`）。(5) 設定 `maxDeliveryAttempts` を廃止し、再送の間隔・期限の設定に置き換え。

### 26.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/domain/notification-delivery.test.ts`（新規。22 件） | 既定値、再送の間隔（1・2・4・8・16・32・60 分の表・指定した間隔）、断念の期限（境界の 59 分と 60 分）、TTL（残りの秒数・端数の切り捨て・期限後も 1 秒以上）、まとめの状態（相手がなければ成功・すべて成功・未完了・断念のみ）、配信が必要な通知の条件（未完了・成功・断念して終了した失敗・以前の形式の失敗・配信を持たない通知） |
| 結合: `tests/integration/evaluation-notification.test.ts`（配信の describe を、6 件から 12 件に置き換え。53 → 59 件） | 購読ごとの状態の記録と二重の配信がない・購読がなければ完了・そのあとに購読した端末には配信しない（I-07）・失敗の再送（1 分後。次の試行の日時の前は再送しない）・倍々の間隔（1・2・4・8・16・32 分）と 60 分での断念（画面内の通知は残る）・失敗した購読にだけ再送（届いた購読に再配信しない）・復旧後の再送・TTL（3600 秒 → 再送が 10 分遅れて 3000 秒）・購読が無効（REJECT）なら断念・再送待ちの間の購読の解除・想定外のエラー・以前の形式の通知（未完了は購読ごとの形式で配信、失敗は配信せずに終了） |

### 26.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

**テストの期待値を、通すためだけに書き換えてはいない**。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/integration/repository-contract.test.ts` | 「配信が未完了の通知: 未配信、または試行回数が上限未満の失敗のみ」を、新しい条件（まとめの状態が PENDING の通知と、購読ごとの状態を持たない以前の形式の失敗。断念して終了した失敗は除く）に置き換え。`listUndelivered` の引数（試行回数の上限）をなくした。購読ごとの状態の保存・取得を確認 | (1)(2)(5)。上限・期限は、通知サービスが、購読ごとの状態で判断する |
| `tests/integration/dynamodb-adapter.test.ts` | 同上（疎な索引に載る・載らなくなる条件を、新しい条件に） | 同上 |
| `tests/integration/runtime-resilience.test.ts` | `listUndelivered` の引数をなくす。配信がタイムアウトしたときの期待を、「通知の状態が FAILURE」から、「購読ごとの状態が FAILURE（試行 1・再送待ち）で、通知のまとめの状態は PENDING のまま再送の対象に残る」に | (1)。失敗は、再送が終わるまで、通知のまとめの状態を PENDING にする |
| `tests/unit/backend/infrastructure/adapters.test.ts` | ダミーの配信の呼び出しに、有効期限の引数（`ttlSeconds`）を渡す（型の変更のみ） | (4) |
| `tests/e2e/UC-10-detect-and-notify.ts`・`UC-23-configure-web-push.ts`・`UC-24-notify-ingestion-failure.ts` | 失敗からの復旧後の再送は、次の試行の日時（失敗の 1 分後）に行う形に（復旧の直後は、再送しないことの確認を追加。UC-10・UC-23）。「再送は最大 3 回まで」の 2 件（UC-23・UC-24）を、「1 分から倍々の間隔で、通知を作ってから 1 時間まで。1 時間を過ぎたら、復旧しても配信しない」に置き換え | (2) |

### 26.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、120 ファイル・2735 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.22%・Branches 95.59%・Functions 99.56%・Lines 99.21%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-10・UC-23・UC-24・`scenario-outage-recovery` の 97 件が成功（初回に、再送のタイミングが変わった 3 件が失敗し、上のとおり修正したあと、全体を再実行して成功した）。

## 27. 通知のメモ（Issue #239。ADR-0019 の D-42）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: 通知に、利用者がメモ（自由記述。前後の空白を除き、1〜2000 文字）を追記できる（`POST /notifications/{id}/memos`）。共有（全員が読める。`GET /notifications/{id}/memos`。入力の古い順）・追記のみ（編集・削除の API はない）。入力者（ユーザー ID）と日時を持つ。追記は、手動入力と同じ権限（`manual-entry:write`）。農業情報基盤には送らない。通知一覧の応答に、メモの件数（`memoCount`）を加えた。メモは、通知とは別の項目で持つ（DynamoDB: `NMEMO#{通知ID}` ＋ 件数のカウンター）。

### 27.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/repository-contract.test.ts`（1 件 × 3 実装〔メモリ・ファイル・DynamoDB Local〕を追加。138 → 141 件） | メモ（`addMemo`・`listMemos`・`memoCounts`）: 追記の順と日時の順が違っても、入力の古い順（同じ日時は、メモの識別子の順）で取得できる・本文は、改行を含めて、そのまま保存される・通知ごとに件数を数える（メモがなければ 0）・メモがない通知は空・空の指定 |
| 結合: `tests/integration/notification-memo.test.ts`（新規。14 件） | 追記（入力者・日時・入力の古い順・本文の前後の空白を除く・改行・2000 文字まで）、不正な本文（空・空白だけ・2001 文字は 400 で、保存しない。本文がない・型が違う）、通知がなければ 404（追記・一覧）、通知ごとに混ざらない、共有（別の利用者が追記でき、閲覧者も読める。入力者が分かる）、編集・削除の API がない（404）、権限（`manual-entry:write` がなければ追記は 403・読むのはできる・未ログインは 401）、通知一覧の `memoCount`、農業情報基盤の連携キューに積まない |
| E2E: `tests/e2e/UC-22-manage-notifications.ts`（2 件を追加） | メモを追記すると、入力者・日時が残り、一覧は入力の古い順・通知一覧が件数を返す。不正な本文は 400・編集・削除はできない・通知がなければ 404 |

### 27.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

**テストの期待値を、通すためだけに書き換えてはいない**。応答の項目（`memoCount`）の追加と、API の追加への追従。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/integration/api.test.ts` | ルート数の確認を、42 件から 44 件に（通知のメモの追記・一覧）。2 つのルートの存在を確認 | API の追加 |
| `tests/support/management-frontend.ts`（画面の単体テストの通知の見本データ） | `memoCount: 0` を追加 | 通知一覧の応答の項目が増えたため |
| `tests/e2e/support/notifications.ts` | 通知の型に `memoCount` を追加 | 同上 |
| `tests/integration/evaluation-notification.test.ts`・`ingestion.test.ts`・`ingestion-reliability.test.ts` | 通知サービスの偽物に、`addMemo`・`listMemos` を追加（型の変更のみ） | 通知サービスのインターフェースの追加 |

### 27.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、121 ファイル・2756 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.23%・Branches 95.56%・Functions 99.56%・Lines 99.21%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-05・UC-10・UC-22・UC-23・UC-24 の 139 件が成功。

## 28. 一括既読を、読み込み時点までに限り、件数つきの確認をつける（Issue #240。ADR-0019 の D-39）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: 一括既読は、画面に読み込んだ時点（一覧の応答の `asOf`）までに作成された通知だけを対象にする。画面は、`GET /notifications/unread-count?kind&until` で範囲の未読の件数を取り、確認ダイアログで件数を示して、確認すると、同じ `until` で `POST /notifications/read-all` を呼ぶ。`until` は必須（なければ 400）。応答は 200 `{ markedCount }`（新しく既読にした件数）。件数が 0 のときは、確認を開かず、その旨を示す。既読だけの範囲（`readState=READ`）は、件数を問い合わせず、その旨を示す。

### 28.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/repository-contract.test.ts`（2 件 × 3 実装〔メモリ・ファイル・DynamoDB Local〕を追加。141 → 147 件） | `until` 以前（ちょうどを含む）に作成された通知だけを既読にする・範囲の未読の件数（`countUnread`）が、既読にする件数と一致する・`until` より後の通知と、ほかの利用者の未読は変わらない。絞り込みなしは、すべての未読の件数・既読だけの範囲（`readState=READ`）は 0 件・通知一覧も `until` で絞れる。DynamoDB 実装の `until`（ソートキーの上端）を外すと、この 2 件が失敗することを確認した |
| 結合: `tests/integration/notification-read-all.test.ts`（新規。15 件） | 通知一覧の `asOf`。一括既読: `until` 以前（ちょうどを含む）だけを既読にして `markedCount` を返す・あとに届いた通知は未読のまま・種別で絞れる・同じ範囲の再実行は 0 件・`readState` の指定（READ は 0 件・UNREAD は未指定と同じ）・既読は利用者ごと・不正な入力（`until` がない・日時でない・種別が不正）と、本文がない場合は 400 で、既読にしない・`until` がない入力は項目名（`until`）つき。`unread-count`: 指定なしはすべての未読・`until`・種別の範囲の件数が、一括既読の件数と一致する・不正なクエリは 400 |
| 単体: `tests/unit/frontend/notifications-page.test.tsx`（4 件を 9 件にした。下記 28.2 の置き換えを含む） | 確認ダイアログ: 件数を示し、確認すると、条件と `until`（読み込んだ時点）を指定して API を呼ぶ・「やめる」を選ぶと既読にしない・0 件のときは、確認を開かず、その旨を示す・既読だけの範囲は、件数を問い合わせない・確認のあとに画面が読み直されても、確認した範囲（`until`）で実行する・件数の確認の失敗・一括既読の失敗は、エラーを表示する |
| E2E: `tests/e2e/UC-22-manage-notifications.ts`（3 件を追加） | 確認で「キャンセル」を選ぶと既読にならない（件数・「読み込んだ時点より後に届いた通知は、既読にしません」を表示）・既読にした件数の表示・0 件のときは、確認を開かず、その旨を示す。API: 一覧の `asOf` までの未読だけを既読にして件数を返し、あとに届いた通知は未読のまま。`until` がない一括既読は 400 |

### 28.2 変更した既存のテスト（仕様の変更に伴う。ユーザーの承認済み）

**テストの期待値を、通すためだけに書き換えてはいない**。一括既読の API が、`until` 必須・200 で件数を返す形になり、画面が、確認ダイアログをはさむようになった。通知一覧の応答に、`asOf` が増えた。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/integration/api.test.ts`（I-api-115・I-api-116） | 一括既読の呼び出しに `until` を付け、応答を 204 から 200 `{ markedCount }`（絞り込みで 0 件、全体で 3 件）に。本文が不正な場合に、`until` がない入力（400）を加え、`until` つきの `readState=UNREAD` は 200 に。テスト名に、`until` が必須で件数を返すことを追記 | 一括既読の API の仕様の変更 |
| `tests/unit/frontend/notifications-page.test.tsx` | 一括既読の 3 件（絞り込みの範囲・既読状態の範囲・すべて）を、確認ダイアログをはさむ流れ（件数の問い合わせ → 件数を示す → 確認 → `until` つきの呼び出し → 件数の通知）に変更。「一括の既読に失敗した場合」も、確認のあとの失敗に。通知一覧のスタブの応答に `asOf` を追加 | 画面の仕様の変更、応答の項目の追加 |
| `tests/unit/frontend/app.test.tsx`・`app-layout.test.tsx` | 通知一覧のスタブの応答に `asOf` を追加 | 応答の項目の追加 |
| `tests/e2e/UC-05-check-alert.ts`・`UC-12-manage-equipment.ts`・`UC-22-manage-notifications.ts`・`scenario-outage-recovery.ts` | 「すべての通知を既読にする」「絞り込みの範囲を既読にする」を押したあとに、確認ダイアログの「既読にする」を押す手順を追加（UC-22 の 3 箇所は、ダイアログの件数の確認も追加） | 画面の仕様の変更 |
| `tests/stress/stress-01-single-user.ts` | 「絞り込みの範囲を、まとめて既読にする」に、確認ダイアログの確認を追加。直後の「すべての通知を既読にする」は、未読がないため、確認は開かず、その旨の表示を確認 | 画面の仕様の変更 |

### 28.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`）は、122 ファイル・2782 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.22%・Branches 95.57%・Functions 99.57%・Lines 99.20%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-05・UC-12・UC-22 と、障害からの復旧のシナリオの 78 件が成功（UC-22 は 39 件。3 件を追加）。負荷テスト（`stress-01-single-user.ts`）は、実行していない（型の確認と lint のみ）。

## 29. Web Push の実配信（Issue #241。ADR-0019 の D-36）で変更・追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: 設定 `WEB_PUSH_DELIVERY=vapid`（既定は `dummy`）で、プッシュサービスへ実際に送る配信アダプタを使う。購読の暗号鍵（p256dh・auth）を、購読の登録（`PUT /push-subscription` の `keys`。任意）で保存し、本文つきで送る（鍵のない購読は、本文なし）。VAPID の秘密鍵は、配信のたびに SecretPort（`web-push/vapid-private-key`）から読む。結果は、2xx が配信・404/410 が購読の無効・それ以外（429・5xx・400 台・接続できない）が一時的な失敗（再送）。失敗の理由（秘密情報を含まない）を、ログにも残す。実際のプッシュサービスへの送信は、自動テストでは行わない（送信の関数を偽物にして検証する。実機の確認は、運用手順 8.6）。

### 29.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/infrastructure/web-push-notifier.test.ts`（新規。24 件） | 送る内容（宛先・鍵・本文・VAPID・有効期限・緊急度）、見出しは種別の表示名（3 種別）、鍵のない購読は本文なし、長いメッセージは切り詰め、負の有効期限は 0。結果: 2xx は配信（3 値）、404・410 は購読が無効、429・500・502・503 と 400・401・403・413 は失敗（HTTP の状態コードを含む）、例外は「接続できません」（宛先・例外の内容を含めない）。秘密鍵: 未設定は送らずに失敗、読み取りの失敗は例外の内容を含めない、エラーに秘密鍵・購読の鍵・宛先を含めない |
| 単体: `tests/unit/backend/infrastructure/web-push-library-sender.test.ts`（新規。5 件） | ライブラリの呼び出し（購読・本文・TTL・緊急度・待ち時間・VAPID）、鍵・本文がない場合、2xx 以外（WebPushError）は状態コードとして返す、それ以外の例外はそのまま投げる。**実物のライブラリ**で、実在の形式の VAPID 鍵・購読の鍵から、暗号化した本文・VAPID の署名つきのリクエストを組み立てられる（送信はしない） |
| 単体: `tests/unit/backend/application/push-payload.test.ts`（新規。2 件） | 見出し・本文・識別子が、共有のスキーマに適合する、300 文字の上限（ちょうどは、そのまま。超えると「…」で切る） |
| 単体: `tests/unit/backend/runtime/config.test.ts`（10 件を追加） | `WEB_PUSH_DELIVERY` の既定（dummy）・vapid（公開鍵・連絡先が必要。足りなければ設定エラー）・連絡先は https の URL のみ・不正な値・Lambda の設定でも同じ |
| 結合: `tests/integration/web-push-delivery.test.ts`（新規。16 件） | vapid の組み立て: 購読の宛先・鍵・本文つきで送る（ダミーへは配信しない）・購読ごとに送る・410 で購読を無効にする・503 は失敗として記録し再送の対象・秘密鍵が未設定なら送らず失敗として記録・失敗の理由をログに残す（秘密情報を含まない）・ログに秘密鍵・鍵・宛先を出さない。購読の登録: 鍵を保存し、状態の応答に出さない・鍵なしの登録も受け付け本文なしで送る・不正な鍵（5 通り）は 400 で保存しない・再登録で鍵を上書き。既定（dummy）は、ダミーに配信し、送信の関数は使わない |
| 単体: `tests/unit/frontend/push.test.tsx`（2 件を追加） | 購読が暗号鍵を返さない（片方だけを含む）ときは、宛先だけを返す。鍵を返さない場合は、宛先だけを登録する |
| 結合（IaC）: `infra/test/config.test.ts`（6 件）・`infra/test/apps.test.ts`（1 件）を追加 | `SFM_WEB_PUSH_PUBLIC_KEY`・`SFM_WEB_PUSH_SUBJECT`（未指定は含めない・両方を読む・片方だけはエラー・連絡先は https のみ）。両方を指定すると、API・ジョブの両方の Lambda の環境変数に `WEB_PUSH_DELIVERY=vapid`・公開鍵・連絡先が入る。指定しなければ、入らない |
| E2E: `tests/e2e/UC-23-configure-web-push.ts`（1 件を追加） | 有効にすると、購読の宛先に加えて、暗号鍵（p256dh・auth）を、サーバーへ送る |

### 29.2 変更した既存のテスト（仕様の変更に伴う。PR で、理由を示して、ユーザーに確認する）

**テストの期待値を、通すためだけに書き換えてはいない**。購読の登録に暗号鍵が加わった（ブラウザの購読の窓口が、宛先に加えて鍵を返す）ことへの追従。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/unit/frontend/push.test.tsx` | ブラウザの購読の見本に `toJSON`（宛先・鍵）を追加。「購読する」は、宛先に加えて鍵を返すこと、画面の「有効にする」は、`PUT /push-subscription` の本文が `{ endpoint, keys }` になることを確認するよう変更 | 購読の窓口（`PushBrowser.subscribe`）の戻り値が、宛先の文字列から、宛先と鍵になったため |
| `tests/e2e/support/push.ts` | ブラウザの購読のスタブに `toJSON`（宛先・ダミーの鍵）を追加 | 同上 |
| `tests/support/test-context.ts` | 送信の関数の偽物（`webPushSender`）を渡せるようにした（既存のテストには、影響しない） | 実配信のアダプタの組み立てのテストのため |
| `tests/tsconfig.json` | ライブラリ（`web-push`）の型の宣言ファイルを、型検査の対象に加えた | 配布物に型定義がないため、自前の宣言を使う |

### 29.3 実測

手元（Windows）: `pnpm test:unit`（`--maxWorkers=3`。IaC のテストを含む）は、126 ファイル・2848 件成功・2 件スキップ（Windows で実行しないファイル権限のテスト）。カバレッジは、Statements 99.22%・Branches 95.56%・Functions 99.57%・Lines 99.21%。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は成功。E2E（空きポート 18787・15173 で実行）: UC-23 の 31 件が成功（1 件を追加）。**実際のプッシュサービス・実機への配信は、未確認**（運用手順 8.6。ユーザーが実行）。

## 30. 負荷テストの UC-10 を、通知の出来事の判定（D-38）に合わせる（Issue #320）で変更したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。

### 30.1 経緯

`pnpm test:stress` が、`develop` で失敗した（#315 の PR の CI〔`ci:full`〕で発覚。依存の更新を含まない `develop` でも、ローカルで再現した。2026-11-09）。失敗した手順は、UC-10「異常な値（温度 40℃）を入力して保存し、…通知の一覧の先頭が、新しい異常の通知（環境適応性・異常）であること」。

原因は、製品の不具合ではなく、**負荷テストの前提と、#236 で決めた通知の仕様（ADR-0019 の D-38）のずれ**。負荷テストの初期データでは、環境センサーの環境適応性が、4 日前から異常。直前の UC-07 で、温度 23 ℃ を入力して、状態が正常になり、その約 30 秒後に、UC-10 で 40 ℃ を入力する。D-38 では、正常が 15 分以上続いたあとの悪化だけが、新しい出来事として通知される。30 秒の正常は、同じ出来事の中の行き来で、通知は作られない（以前の、同じキーなら 60 分に 1 件、の仕様では、通知が作られていた）。負荷テストは、`main` 向けの PR か、`ci:full` ラベルの PR でしか実行されず、#236〜#241 の PR では実行していなかったため、気づくのが遅れた。

### 30.2 変更したテスト（仕様の変更に伴う。ユーザーの承認済み）

**期待値は、変えていない**（通知の一覧の先頭が、新しい異常の通知であること）。前提を、仕様に合わせた。

| ファイル | 変更の内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/stress/stress-01-single-user.ts` | UC-10 の、異常な値（温度 40℃）を入力する前に、開発用 API `POST /dev/clock/advance` で、サーバーの時計を 16 分進める（4 行） | 正常が 15 分以上続いたあとの悪化（新しい出来事）を再現し、D-38 の仕様でも、新しい異常の通知が作られるようにするため |

### 30.3 実測

負荷テスト（`pnpm test:stress`）: 修正前（`develop`）は、UC-10 の 1 手順が NG（ローカル・CI とも）。修正後は、ローカル（Windows。空きポート 18787・15173）で、4 件すべて成功（NG なし）。CI（`ci:full`）の結果は、PR に記載する。

## 31. 古い画面の部品（チャンク）の取得の失敗への対応（Issue #323。案 A）で追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: デプロイのあとに、ブラウザが古い画面を使い続けると、削除済みの画面の部品（遅延読み込みのチャンク）の取得に失敗する（`Failed to fetch dynamically imported module`）。この失敗を、汎用の「画面を表示できませんでした」ではなく、専用に扱う。1 回だけ（前回の自動の再読み込みから 60 秒以内は、繰り返さない）自動で再読み込みし、続けて失敗するときは、「新しい版に更新されました。画面を再読み込みしてください」と、再読み込みのボタンを示す。ふつうの描画の例外は、これまでどおり。

### 31.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/stale-chunk.test.tsx`（新規。14 件） | `isChunkLoadError`: Chrome・Edge・Firefox・Safari の、動的 import の失敗のメッセージは true。ふつうの例外・別の TypeError・文字列・null は false。`tryAutoReload`: 初回は再読み込み・直後の 2 回目はしない（繰り返さない）・60 秒が過ぎれば再び再読み込み・保存領域が使えないときはしない・保存の値が壊れていても初回として扱う。エラーバウンダリ: 初回は自動で再読み込みし、案内と再読み込みのボタンを示す・続けて失敗するときは繰り返さず、ボタンで再読み込みできる・ふつうの描画の例外は、これまでどおり |
| E2E: `tests/e2e/UC-17-manage-status-codes.ts`（1 件を追加） | ステータスコードの画面の部品の取得を失敗させると、1 回だけ自動で再読み込みし、続けて失敗するときは、案内（新しい版に更新されました）と、再読み込みのボタンが出る（「画面を表示できませんでした」は出ない）。取得できるようになったあと、ボタンで再読み込みすると、画面が開く |

### 31.2 変更した既存のテスト

なし（既存のテストの期待値は、変えていない。`resilience.test.tsx` の、ふつうの描画の例外の 3 件は、そのまま成功）。

### 31.3 実測

手元（Windows）: 単体 `stale-chunk.test.tsx` 14 件成功、`resilience.test.tsx` を含む画面の単体は成功。E2E（空きポート 18787・15173）: 追加した 1 件が成功（実際のブラウザ〔Chromium〕で、メッセージの判定が合うことを確認）。全体の結果は、PR に記載する。

## 32. 画面の配信のキャッシュの指定（Issue #323。案 B）で追加したテスト

この章は、ほかの変更を含まない（1.2 節の件数は、更新していない）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: 画面のファイルを、2 つの `BucketDeployment` に分けて配置する。ハッシュつきの `assets/` は、`Cache-Control: public, max-age=31536000, immutable`、それ以外（`index.html`・`sw.js`・`manifest.webmanifest`）は、`no-cache`。互いのファイルを削除しない（`exclude`・`include`）。新しい `index.html` は、新しい `assets/` を配置したあとに、公開する。キャッシュの無効化は、全ファイルを配置したあとの 1 回。

### 32.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| IaC: `infra/test/evaluation-stack.test.ts`（1 件を追加） | 配置が 2 つに分かれる。`assets/` の配置は、`exclude: ['*']`・`include: ['assets/*']`・`immutable` の長期のキャッシュ。それ以外の配置は、`exclude: ['assets/*']`・`no-cache`。どちらも prune。キャッシュの無効化（`/*`）は、それ以外の配置だけ。それ以外の配置は、`assets/` の配置に依存する |

### 32.2 変更した既存のテスト

なし（既存の「画面のファイルを配置し、CloudFront のキャッシュを無効化する」〔prune・`/*`〕と、ロググループの数〔4。配置の補助の Lambda のログは、2 つの配置で共有〕は、そのまま成功）。

### 32.3 実測

手元（Windows）: `infra/test/evaluation-stack.test.ts` 37 件成功。IaC のテスト全体は、PR に記載する。**AWS での実際のデプロイ・配信されるヘッダーは、未確認**（AWS の操作は、ユーザーが行う。PR の確認手順を参照）。

## 33. ロールの分割（管理者・一般）と、自身のユーザー名の編集（Issue #115）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-10 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0013）: ロールは、管理者（`admin`。全権限）・一般（`general`。手動入力 `manual-entry:write` のみ）の 2 種類。取り込みの設定の参照・状況・ログ、連携のログの閲覧は、新しい権限 `ingestion:read` で、管理者だけ（設備ごとに絞れるようになる #116 まで）。本人が、自分のユーザー名を変えられる（`PUT /auth/profile`。ロール・ユーザー ID・パスワードは変えられない）。以前の既定のロール `worker` は、未知のロール（権限なし）。既存のユーザーは、`pnpm migrate-user-roles` で移す。

### 33.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/role-access.test.ts`（新規。55 件） | 管理者は全権限（9 種）、一般は `manual-entry:write` だけ（ログインの応答）。**ルート一覧（`route-table.ts`）から導く**: 一般が使えない操作（権限が要るルートのうち、`manual-entry:write` 以外。20 ルート）は、一般が 403 `FORBIDDEN`、管理者は 403 でない。「ログインだけで使える」ルート・手動入力のルートは、一般も 403 にならない（ルートが増えても、自動で確かめる）。取り込みの設定・状況・ログと連携のログは、一般が 403、管理者が 200。一般も、設備・ダッシュボード・通知・手動入力の一覧を閲覧できる。**`PUT /auth/profile`**: 一般も、自分のユーザー名を変えられる（ロールは `general` のまま）。ロール・ユーザー ID・パスワードを送っても、変わらない。管理者も変えられる。不正なユーザー名（空・空白だけ・201 文字・ない）は 400（変更しない）。未ログインは 401。管理者が決めたパスワードの変更前は 403 `PASSWORD_CHANGE_REQUIRED`。操作履歴に、本人を操作者として、変更前後を残す（パスワードのハッシュを含まない）。一般は、ユーザー管理（一覧・登録・変更・削除）を使えず、自分のロールも、管理者に変えられない |
| 結合: `tests/integration/migrate-user-roles-cli.test.ts`（新規。10 件） | 既定では、ロール `worker` のユーザーを `admin` に移し、ほかのユーザーは変えない。名前・作成日時は変えない。何度実行しても同じ（対象がなければ何もしない）。`MIGRATE_DRY_RUN=true` は、人数を示すだけで書き込まない。`MIGRATE_TO_ROLE` で移す先を変えられる。設定の誤り（移す先がロール定義にない・移す元と同じ・メモリ保存）は、何も書き込まず、終了コード 1。ローカルのファイル（`PERSISTENCE=file`）も移せる。DynamoDB の失敗は、エラーの名前だけを出力する（アカウント ID・ARN を出さない）。DynamoDB Local を使う |
| 結合: `tests/integration/api.test.ts`（2 件を追加） | `PUT /auth/profile` の、未認証・無効なトークンは 401。3 ロールの設定でも、ロールごとの権限（ルート表の全ルート）が成り立つ |
| 単体: `tests/unit/backend/application/user-service.test.ts`（3 件を追加） | 自身のユーザー名の編集（`updateOwnProfile`）: ユーザー名だけを変え、ロール・資格情報には触れない。操作履歴に、操作者を本人として、変更前後を残す。存在しないユーザーは `NOT_FOUND` |
| 単体: `tests/unit/backend/application/auth.test.ts`（2 件を追加。既存の 1 件を置き換え） | 既定は 2 ロール（管理者・一般）。`worker` は未知のロール（権限なし）。`ingestion:read` は、管理者だけ |
| 単体: `tests/unit/frontend/profile-page.test.tsx`（新規。9 件） | ヘッダーの「ユーザー名の変更」から開く（一般を含む）。ユーザー ID・ロールは表示だけ。変更すると、ユーザー名だけを送り、ヘッダーの表示も変わる。前後の空白は取り除く。空・空白だけ・201 文字は、送らずに誤りを示す。サーバーの検証エラーは、入力欄に示す。保存の失敗は、失敗した旨を示す |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx`（1 件を追加） | 閲覧の権限（`ingestion:read`）がなければ、権限がない旨だけを示し、取り込み・連携の API を呼ばない。閲覧の権限だけなら、参照のみ |
| 単体: `tests/unit/frontend/app-layout.test.tsx`（1 件を追加） | 一般（手動入力の権限だけ）には、設定の「取り込み」「ユーザー」を表示しない |
| E2E: `tests/e2e/UC-14-manage-users.ts`（2 件を追加。E14-033・E14-034） | 一般のメニュー・権限メッセージ・サーバー側の拒否（`/users`・`/ingestion/*`・`/federation/logs` が 403）と、手動入力の画面が開けること。一般が、自分のユーザー名を変えられ、読み直しても残り、一覧に反映され、ロールは `general` のまま |

### 33.2 変更した既存のテスト

- ロール `worker` を使っていたテストを、新しい既定のロールに合わせた: 既定の最初のユーザーは `admin`（`api.test.ts`・`config.test.ts`・`auth-contract.test.ts` ほか）、登録するユーザーは `general`（`management-api.test.ts`・`password-change.test.ts`・`security-hardening.test.ts`・`user-service*.test.ts` ほか）。自分自身を更新するテストは、`admin` のまま（ユーザー管理の権限を失わないため）。個別のロール定義を使うテスト（`management-api.test.ts` の 2 件）は、`admin`・`general`・`viewer` の 3 ロールに変えた
- `THREE_ROLES_JSON`（`tests/support/test-context.ts`）に、`ingestion:read` を加えた（管理者・評価者）
- E2E: 既定の 2 ロール（`DEFAULT_ROLE_CONFIG`）に、参照のみの確認用の `viewer`（`ingestion:read` のみ）を加えた（`e2e-user.ts`）。初期ユーザー・利用者 B は `admin`（`playwright.config.ts` の `INITIAL_USER_ROLE`・`app.ts`）。UC-14 の期待値（ロールの表示名・選択肢）を更新
- フロントエンド: 取り込み画面のテスト（`ingestion-page.test.tsx`・`ingestion-connection.test.tsx`）の「参照のみ」の利用者に、`ingestion:read` を加えた。`WORKER_LOGIN`（`tests/support/frontend.ts`）の権限に `ingestion:read` を加えた
- 負荷テストの初期データ（`tests/stress/support/seed-data.ts`）のユーザーのロールを `admin` にした
- E2E（UC-17。#323 の「古い画面の部品の取得」）: 再読み込みのあとの取得（2 回目）が来るまで待ってから、取得を許可する。最初の失敗の警告は、再読み込みの前に、一瞬表示され、遅い環境（CI）で、その警告を通過したあとに、許可が先になって、再読み込みのあとに警告が出ず、ボタンのクリックが失敗した（この PR の CI で 1 回。CI のトレースで、順序を確認）。期待値は、変えていない

### 33.3 実測

手元（Windows。2026-11-10）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **130 ファイル・2946 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.18%・Branches 95.53%・Functions 99.43%・Lines 99.16%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173。`playwright test --workers=1`）: ロールに関わる UC を実行し、**すべて成功**。UC-13・UC-14（34 件。追加した E14-033・E14-034 を含む）・UC-15（2 ファイル）・UC-16・シナリオ「新しい利用者の受け入れから、権限の変更・削除まで」（最初の実行で、UC-14 の期待値・利用者 B のロールの誤りが見つかり、直した）と、`USER_B`・`VIEWER` を使う UC-05・UC-07・UC-12・UC-17・UC-18・UC-19。それ以外の E2E と、負荷テスト・スモークテストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の移行（`pnpm migrate-user-roles`）・デプロイ後の確認は、未確認**（AWS の操作は、ユーザーが行う。operations.md 8.7）

## 34. 閲覧の割り当て（ハウスごと）と、閲覧系 API の絞り込み（Issue #330。#116 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-10 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0013）: 一般ユーザーは、管理者が**ハウス側から**割り当てたハウス（配下のロボット・センサーを含む）だけを閲覧できる。割り当ては、ハウスごとの専用の記録（`facilityAccess`）で、管理者は、権限 `equipment:view-all`（全設備を閲覧。既定では管理者）で、全設備。範囲外の設備は、存在しないもの（404）。割り当てがない一般ユーザーは、何も閲覧できない。割り当ての変更は、すぐに反映される（リクエストごとに判定）。適用先: 設備の階層・ダッシュボード・観点の詳細・推移・観測値・手動入力（一覧・登録・修正・削除）。通知（#331）・取り込み/連携のログ（#332）は、この章の範囲外。

### 34.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/repository-contract.test.ts`（1 件を追加。ローカル・ファイル・DynamoDB の 3 実装で 3 件） | 閲覧の割り当て（ハウスごと）の Repository: 保存・取得・一覧（ハウスの識別子の順）・削除。同じハウスは上書き |
| 結合: `tests/integration/facility-access.test.ts`（新規。15 件） | `GET /facility-access`: 行はハウス（作成の順。削除済みは出さない）、列は一般ユーザー（管理者・存在しないユーザーは出さない）。管理者以外は 403。`PUT /facility-access/{facilityId}`: ユーザーの置き換え（重複はまとめる）・すぐに反映・空にできる。存在しない・ロボット（ハウスでない）・削除済みのハウスは 404。存在しないユーザー・管理者・指定なし・配列でないは 400（変更しない）。管理者以外は 403。変更履歴に、変更前後を、操作者つきで残す。ユーザーを削除すると、すべてのハウスの割り当てから外す |
| 結合: `tests/integration/facility-scope-api.test.ts`（新規。10 件） | 2 つのハウスと、一般ユーザー（割り当てあり・なし）・管理者で確かめる。設備の階層（割り当てたハウスと配下だけ。なしは空。管理者は全部）。ダッシュボード・観点の詳細・推移（範囲外のハウス・ロボット・センサー・存在しない設備は 404、範囲内は 200。設備の省略は、閲覧できる最初のハウス。なしは 404）。観測値（指定なしは範囲内だけ〔手動入力の観測値を含む〕。範囲外の指定は 404。キーワードで検索しても、範囲外の設備名の一致は出ない）。手動入力（一覧は範囲内だけ・範囲外の指定は 404。登録は範囲外・割り当てなしで 404。修正・削除は、範囲内なら他人の入力にもでき、範囲外は 404、範囲外への付け替えも 404） |
| 結合: `tests/integration/api.test.ts`（4 件を追加） | 新しいルート（`GET /facility-access`・`PUT /facility-access/{facilityId}`）の、未認証・無効なトークンは 401 と、3 ロールの設定での、ロールごとの権限 |
| 結合: `tests/integration/role-access.test.ts`（2 件を追加） | ルート一覧から導く、管理者のみのルートが増えた分（2 ルート）。一般が閲覧できるのは、割り当てたハウスだけ（既存の 1 件を更新） |
| 単体: `tests/unit/backend/application/facility-scope.test.ts`（新規。7 件） | 閲覧範囲の判定: 全設備を閲覧する権限の利用者は全設備。割り当てたハウスと配下だけ閲覧できる。割り当てなしは何も閲覧できない（ほかのユーザーの割り当ては影響しない）。複数のハウス。削除済み・存在しないハウス、削除済みの配下の設備の割り当ては無効。割り当ての変更は、次の判定から反映（キャッシュしない）。設備の階層の絞り込み |
| 単体: `tests/unit/frontend/facility-access-panel.test.tsx`（新規。14 件） | 設備管理のハウスの行の閲覧の割り当て: ハウスの行に、閲覧できる一般ユーザー（なければ「なし」）を示す（ロボット・センサーの行にはない）。ボタンで、そのハウスを閲覧できる一般ユーザーを選ぶパネルが開き、割り当て済みはチェック済み。保存で、そのハウスの全ユーザーを送り、保存した旨を示し、パネルを閉じ、行の表示が新しくなる。もとに戻すと変更なし・「閉じる」で保存せずに閉じる。保存の失敗はチェックそのまま。対象の一般ユーザーがいない旨。取得に失敗しても、設備の一覧は表示する。ユーザーを管理する権限がない利用者・参照のみの利用者には、列・ボタン・API の呼び出しがない。ユーザー管理には、表を出さない。閲覧できるハウスがない一般ユーザーへの案内（ダッシュボード・データ入力。管理者には、これまでの案内） |
| E2E: `tests/e2e/UC-12-manage-equipment.ts`（1 件を追加。E12-031）・`tests/e2e/UC-14-manage-users.ts`（1 件を追加。E14-035） | UC-12: 管理者が、ハウスの行から、一般ユーザーを割り当てると、一般ユーザーは、割り当てられたハウスだけを閲覧でき（設備の選択・API の 404）、外すと、すぐに見えなくなる（閲覧者には、割り当ての操作を出さない。E12-028 に追加）。UC-14: 割り当てがない一般ユーザーは、何も閲覧できず、案内が示され、手動入力の登録は 404 |

### 34.2 変更した既存のテスト

- 権限の数が 10（`equipment:view-all` を追加）になった（`api.test.ts` のログインの応答）。ルートの数が 47（`GET /facility-access`・`PUT /facility-access/{facilityId}` を追加）になった
- 一般ユーザーが、設備・ダッシュボード・通知・手動入力の一覧を閲覧するテスト（`role-access.test.ts`）に、ハウスの割り当てを加えた
- `UserServiceDeps` に `facilityAccess` が加わり、`createUserService` を組み立てているテスト（`user-service*.test.ts`・`auth-contract.test.ts`）に渡した
- フロントエンドのテスト用の利用者 `WORKER_LOGIN`（`tests/support/frontend.ts`）に、全設備の閲覧権限（`equipment:view-all`）を加えた
- E2E: 参照のみの確認用の `viewer` に、`equipment:view-all` を加えた（`e2e-user.ts`）。UC-18 の長い名前の利用者を、管理者のロールにした（設備への登録に、閲覧範囲が要るため）
- 履歴の画面の、対象の種類の表示名に、「閲覧の割り当て」を加えた
- **画面の場所の変更（ユーザーの指摘）**: 当初は、ユーザー管理に、行がハウス・列が一般ユーザーの表を置いたが（`facility-access-section.test.tsx` の 9 件・E2E E14-035）、意図と異なったため、**設備管理のハウスの行**に移した（`facility-access-panel.test.tsx` の 14 件・E2E E12-031）。データ・API・閲覧範囲のテストは、変わらない

### 34.3 実測

手元（Windows。2026-11-10）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **134 ファイル・3001 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.2%・Branches 95.51%・Functions 99.45%・Lines 99.18%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173。`playwright test --workers=1`）: 画面の場所を変えたあと、UC-01・12（E12-031 を含む）・14（E14-035 を含む）・シナリオ（ユーザーの受け入れ）の **101 件が、すべて成功**（変更前の画面〔ユーザー管理の表〕では、UC-01・05・07・12・13・14・16〜19・シナリオの 334 件が、すべて成功）。それ以外の E2E と、負荷テスト・スモークテストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認（割り当て・閲覧範囲）は、未確認**（AWS の操作は、ユーザーが行う）

## 35. 通知の閲覧範囲（ハウスごと）と、既存の通知の移行（Issue #331。#116 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-10 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0013・ADR-0019 の D-41）: 通知に、作成時のハウス（`facilityId`。ハウス自身はその ID。ロボット・センサーは所属ハウス。作成時に固定）を持たせる。通知は、そのハウスを閲覧できる利用者（全設備を閲覧する権限 `equipment:view-all` をもつ利用者と、割り当てた一般ユーザー）にだけ、表示（一覧・未読の件数・既読・一括既読・メモ）・配信（Web Push）する。ハウスに属さない通知（取り込みの失敗・取得停止・連携の期限切れ）は、管理者のみ。範囲外の通知は、存在しないもの（404）。未読の件数は、ハウスごとのカウンター（`NFTOTAL#{ハウス}`・`NFREAD#{ハウス}#{利用者}`）の合計。既存の通知は、`pnpm migrate-notification-counters` で補う。

### 35.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/repository-contract.test.ts`（5 件を追加。ローカル・ファイル・DynamoDB の 3 実装で 15 件） | 通知の閲覧範囲（ハウス）の Repository: 一覧（指定したハウスの通知だけ・空の指定は何も返さない・指定なしは全部）。ページ分割（1 件ずつ）でも、範囲外を飛ばして漏れなく返す。未読の件数（ハウスごとのカウンターの合計。指定なしは全体。既読にすると、そのハウスの分が減る。同じ通知を 2 回既読にしても、数え直さない。ほかの利用者は、変わらない）。範囲の未読の件数と一括既読（指定したハウスの通知だけ。確認の件数と既読にした件数が一致）。範囲の指定なしの一括既読でも、ハウスごとのカウンターが合う |
| 結合: `tests/integration/notification-scope.test.ts`（新規。13 件） | 通知の作成: ハウス自身はそのハウス、ロボット・センサーは所属ハウス、ハウスに属さない通知はなし。作成後に設備が移動しても、通知のハウスは変わらない。一覧（管理者は全部・一般は割り当てたハウスだけ・割り当てなしは空）。種別の絞り込み・ページ分割でも、範囲外が出ない・漏れない。未読の件数（範囲内だけ。既読にすると、その利用者の分だけ減る）。割り当ての変更の即時反映。範囲の未読の件数と一括既読（確認の件数と一致。ほかのハウス・管理者は変わらない）。範囲外・ハウスなしの通知の既読・メモの読み書きは 404（範囲内は可）。**Web Push の宛先**: ハウスの通知は、そのハウスを閲覧できる一般ユーザーと管理者の購読だけ。ハウスなしは、管理者だけ。宛先がなければ、対象が空で終了（失敗にしない）。宛先は、最初の配信の時点で決まり、あとで割り当てを変えても、配信済みの通知の宛先は変わらない |
| 結合: `tests/integration/migrate-notification-counters-cli.test.ts`（新規。7 件） | 既存の通知の移行（DynamoDB Local）: 移行前は、ハウスの情報がなく、一般ユーザーのハウスごとの未読の件数は 0。移行で、ハウスを補い（ハウス自身はその ID。ハウスに属さない通知・設備が見つからない通知は補わない）、ハウスごとのカウンター（総数・既読数）を再集計して、件数が合う。何度実行しても同じで、移行のあとの通常の既読も合う。`MIGRATE_DRY_RUN=true` は、書き込まない。ローカルのファイルにもハウスを補える。メモリ保存は、書き込まずに終了コード 1。失敗は、エラーの名前だけを出力する |
| E2E: `tests/e2e/UC-22-manage-notifications.ts`（2 件を追加。E22-033・E22-034） | 一般ユーザーには、割り当てられたハウスの通知だけが、一覧・ヘッダーの未読の件数に出る（取り込みの失敗は、管理者のみ。範囲外の既読・メモは 404）。割り当てがない一般ユーザーには、通知が出ず、割り当てると、すぐに出る |

### 35.2 変更した既存のテスト

- `createNotificationService` を組み立てているテスト（`federation-expiry.test.ts`・`runtime-resilience.test.ts`）に、宛先（`NotificationRecipients`）を渡した。Web Push の応答のタイムアウトのテスト（`runtime-resilience.test.ts`）は、購読の利用者（全設備を閲覧できる管理者）を登録した（宛先のない購読には、配信しないため）
- 通知のメモのテスト（`notification-memo.test.ts`）の 3 ロールの設定に、評価者・閲覧者の全設備の閲覧権限（`equipment:view-all`）を加えた（取り込み失敗の通知は、ハウスに属さないため、全設備を閲覧できる利用者だけが、メモできる）。`THREE_ROLES_JSON` の管理者にも、同じ権限を加えた。一括既読のテスト（`notification-read-all.test.ts`）の、もう 1 人の利用者を、管理者にした（利用者ごとの既読の確認が目的で、割り当てを使わないため）

### 35.3 実測

手元（Windows。2026-11-10）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **136 ファイル・3036 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.15%・Branches 95.46%・Functions 99.37%・Lines 99.14%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173。`playwright test --workers=1`）: 通知に関わる UC-05・UC-10・UC-22（E22-033・E22-034 を含む）・UC-23・UC-24 の **145 件が、すべて成功**（最初の実行で、E22-033 の検証の誤りが 1 件見つかり、直して、再実行して成功）。それ以外の E2E と、負荷テスト・スモークテストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認（通知の絞り込み・カウンターの移行）は、未確認**（AWS の操作は、ユーザーが行う。operations.md 8.8）

## 36. 取り込み・連携のログのハウス別の記録と、一般ユーザー向けの画面（Issue #332。#116 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-10 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0013。ADR-0007・ADR-0016 の追記）: 取り込みログ・連携ログに、ハウスごとの内訳（任意の `facilities`）を記録する。取り込みは、取り込んだ観測値の設備のハウスごとの結果（成功／失敗）と件数。取り込めなかったファイルは、設備の `sourceFilePath` が同じ設備のハウスの失敗。連携は、項目に、送るデータの設備のハウス（`facilityIds`。積むときに決める）を持たせ、送信・破棄のログに、ハウスごとの項目数。一般ユーザーは、ハウス別の API（`GET /ingestion/facility-logs`・`GET /federation/facility-logs`。要ログイン）と専用の画面で、閲覧できるハウスの分だけを見る（日時・ハウス・取り込み元・結果・件数。接続先・認証情報・失敗の理由・全体の件数・連携キューの件数は、見せない）。ハウスに結びつけられない結果（接続の失敗・設備に結びつかないファイルの失敗・以前のログ）は、管理者のみ。管理者の既存の画面・API は、変えない。

### 36.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/repository-contract.test.ts`（4 件を追加。ローカル・ファイル・DynamoDB の 3 実装で 12 件） | ハウス別のログの Repository: 取り込みの記録（指定したハウスの分だけを新しい順に返す・ハウスの内訳がないログは含めない・空の指定は何も返さない）。ページ分割（1 件ずつ）で、同じログの複数のハウスを取りこぼさない。全体のログ（管理者向け）は、内訳を含めて返す。連携の記録（指定したハウスの分だけ・ハウスの内訳がないログは含めない） |
| 結合: `tests/integration/ingestion-by-facility.test.ts`（新規。7 件） | 取り込みログのハウス別の内訳: 1 つのファイルに 2 つのハウスのデータがあれば、ハウスごとの件数。形式違いのファイルは、そのファイルのパスをもつ設備のハウスの失敗（他のハウスの成功は、そのまま）。同じハウスに、成功と失敗があれば、失敗・件数は成功した分。設備に結びつかない失敗・接続の失敗・新しいファイルがない取り込みは、内訳を持たない。ハウス別の一覧に、そのハウスの分だけが載る |
| 結合: `tests/integration/federation-by-facility.test.ts`（新規。7 件） | 連携のハウス別の内訳: 観測値の項目は、観測値の設備のハウス（複数にまたがれば、すべて）。評価の項目は、設備のハウス（ハウス自身はその ID）。設備を特定できない項目・見つからない設備は、ハウスなし。送信の結果（成功・保留）・期限切れの破棄のログに、ハウスごとの項目数。ハウスなしの項目だけの送信は、内訳なし |
| 結合: `tests/integration/facility-log-api.test.ts`（新規。12 件） | ハウス別のログの API: 一般ユーザーには、割り当てたハウスの分だけ（範囲外・ハウスの内訳がないログは含めない）。接続先・失敗の理由・全体の件数・再試行の回数は返さない。割り当てがなければ空。管理者は全ハウス。割り当ての変更は、すぐに反映。limit・cursor の続き。未ログインは 401。連携は、キューの件数・失敗の理由を返さない。全体のログ・連携のログ・設定は、一般には、これまでどおり 403 |
| 単体: `tests/unit/frontend/facility-ingestion-view.test.tsx`（新規。5 件） | 一般ユーザー向けの画面: 取り込み・連携の記録（ハウス名・取り込み元・結果・件数）。管理用の設定・ログ・連携のログ・認証情報・キューの件数は、取得も表示もしない。記録がなければ、その旨。続きがあれば、次のページを取得。取得に失敗したら、エラーと再読み込み |
| E2E: `tests/e2e/UC-16-check-ingestion-status.ts`（1 件を追加。E16-022） | 一般ユーザーが、メニューの「取り込み」から、割り当てたハウスの取り込み・連携の記録だけを見る（設定・エラー内容・キューの件数は出ない）。割り当てを別のハウスに変えると、すぐに、ハウス 1 の記録が出なくなる |

### 36.2 変更した既存のテスト

仕様の変更（一般ユーザーにも「取り込み」を表示し、閲覧できるハウスの記録だけを示す）に合わせて、期待を変えた。テストの意図（一般ユーザーには、管理用の内容を示さない・サーバー側で拒否する）は、変えていない。

- `tests/unit/frontend/app-layout.test.tsx`: 一般（手動入力の権限だけ）のメニューに、「取り込み」を加えた（「ユーザー」は、引き続き、表示しない）
- `tests/unit/frontend/ingestion-page.test.tsx`: 取り込みの参照権限がない利用者は、「権限がない旨」ではなく、ハウス別の記録を表示する。取り込みの設定・ログ・連携のログは、引き続き、取得しない
- `tests/e2e/UC-14-manage-users.ts`: 一般のメニューに「取り込み」が出る。直接開くと、ハウス別の記録の画面（管理用の内容は出ない）。管理用の API は、引き続き、サーバー側で 403
- `tests/integration/api.test.ts`: ルート一覧に、ハウス別の 2 つの API を加えた（47 → 49 件）
- `federation-expiry.test.ts`・`federation-recovery.test.ts`・`federation-item-size.test.ts`・`runtime-resilience.test.ts`: `createFederationService` の依存に、設備の取得（`equipment`）を加えた（期待は、変えていない）

### 36.3 実測

手元（Windows。2026-11-10）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **140 ファイル・3085 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.14%・Branches 95.39%・Functions 99.33%・Lines 99.13%（基準は、すべて 95% 以上）。1 回目の実行で、ルート一覧のテスト（api.test.ts）が、新しい 2 つのルートを知らずに失敗し、期待を更新して、再実行して成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: 取り込み・連携に関わる UC-11・UC-14・UC-15（2 ファイル）・UC-16（E16-022 を含む）・UC-22 の **157 件が、すべて成功**（E16-022 は、最初の実行で、検証の前提の誤り〔2 つ目のハウスが、既定では存在しない・2 つ目のハウスの評価も連携に積まれる〕が見つかり、直して、再実行して成功）。それ以外の E2E と、負荷テスト・スモークテストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認（ハウス別の記録の書き込み・読み取り）は、未確認**（AWS の操作は、ユーザーが行う。DynamoDB Local では、契約テストで確認）

## 37. 画面の配信ヘッダー（CSP・frame-ancestors・X-Frame-Options。Issue #127。#263 の子）で追加・変更したテスト

この章の単体・IaC のテストは、1.2 節の件数に含めている（2026-11-10 の実測）。画面の CSP の確認（`tests/csp/`）と、スモークテスト（`tests/smoke/smoke-04-delivery-headers.ts`）は、件数の表に含めない。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0006・security.md・operations.md 6 章）: 画面（静的ファイル）の応答に、CloudFront の独自の応答ヘッダーポリシー（`StaticHeadersPolicy`）が、これまでのマネージドポリシーと同じヘッダー（HSTS・`X-Content-Type-Options`・`Referrer-Policy`・`X-XSS-Protection`）に加えて、CSP（`infra/lib/content-security-policy.ts`。同じオリジンだけ。`style-src-attr 'unsafe-inline'` は、`style` 属性だけ。`frame-ancestors 'none'`）と、`X-Frame-Options: DENY` を付ける。API（`/api/*`・`/health`）は、これまでのマネージドポリシーのまま。画面の Zod は、`jitless`（CSP のもとで、eval を試して、違反として報告されないため）。

### 37.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| IaC: `infra/test/evaluation-stack.test.ts`（3 件を追加） | CSP の内容（同じオリジンだけ・インラインのスクリプトと eval を許さない・`'unsafe-inline'` は style 属性だけ・`frame-ancestors 'none'`）。画面の配信に、独自の応答ヘッダーポリシー（CSP・`X-Frame-Options: DENY`・HSTS 1 年など）を付ける。API（`/api/*`・`/health`）は、マネージドポリシーのまま |
| 単体: `tests/unit/frontend/zod-config.test.ts`（新規。2 件） | 画面の Zod の設定（読み込みの前は jitless でなく、後は jitless）。jitless でも、検証の結果は、変わらない |
| 手元の確認: `tests/csp/csp-01-no-violations.ts`（新規。3 件。`pnpm test:csp`） | 本番ビルドの画面に、CloudFront と同じ CSP を付けて、主な 14 画面を一巡し、違反が出ない。メニューの移動と手動入力の保存（API）でも、違反が出ない。CSP が効いている（インラインのスクリプトは、実行されず、違反として検出される） |
| スモーク: `tests/smoke/smoke-04-delivery-headers.ts`（新規。3 件。手動実行。AWS で実行） | 画面の応答ヘッダー（CSP・`X-Frame-Options: DENY`・HSTS など。API は、画面の CSP と別）。Cache-Control（`index.html`・`sw.js`・マニフェストは `no-cache`、`assets/` は `immutable`）。実際の画面（ログイン → ダッシュボード）が、CSP のもとで動き、違反が出ない |

### 37.2 変更した既存のテスト

なし。

### 37.3 実測

手元（Windows。2026-11-10）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **141 ファイル・3090 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.14%・Branches 95.39%・Functions 99.33%・Lines 99.13%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- `pnpm test:csp`（空きポート 18787・15173）: **3 件が成功**。最初の実行で、**実際の違反（`script-src eval`）が見つかった**（Zod が、起動時に `new Function` を試す。例外は捕まえて動くが、CSP の違反として報告される）。Zod の `jitless` を設定しても、共有スキーマが、設定より先に実行される（Zod と共有スキーマが、同じチャンクのため）ことが分かり、Zod と設定を専用のチャンクにまとめて解消し、再実行して成功
- E2E（空きポート 18787・15173）: Zod の設定が、画面全体に影響しないことの確認として、UC-01・03・07・13 の **136 件が、すべて成功**。それ以外の E2E と、負荷テスト（本番ビルドの画面を使う）は、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認（応答ヘッダー・CSP のもとでの画面の動作）は、未確認**（AWS の操作は、ユーザーが行う。`pnpm test:smoke`・ブラウザの開発者ツールのコンソール。operations.md 6 章）

## 38. 関数の URL への直接の呼び出しの防止（秘密のヘッダー・Secrets Manager。Issue #102。#263 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-10 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0010 の追記・security.md・operations.md 6.1）: CloudFront が、API のオリジン（関数の URL）への呼び出しに、秘密のヘッダー（`x-sfm-origin-secret`）を付け、API の Lambda が検証する。一致しない呼び出し（直接の呼び出し）は、`/health`・ログインを含めて、本文なしの 403。秘密の値は、Secrets Manager に自動生成し、API の Lambda は、環境変数の ARN（`ORIGIN_VERIFY_ARN`）で、コールドスタートの 1 回だけ読む（環境変数に値を持たない。IAM は、この秘密の `GetSecretValue` だけ）。本番の API の Lambda は、ARN が必須。Lambda では、値を直接渡す `ORIGIN_VERIFY_SECRET` は、使えない。

### 38.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/origin-secret.test.ts`（新規。6 件） | 秘密が未設定なら、検証しない。ヘッダーがない呼び出しは、`/health`・ログイン・認証つきの API・存在しないパスのすべてで、本文なしの 403。値が違う・一部だけ合う・長すぎる・空は 403。値が合えば動く（ヘッダー名は、大文字・小文字を区別しない）。**直接の呼び出しで、利用者の IP のヘッダーを偽装しても、ログインの試行に数えられず、制限も回避できない**（正規の経路の制限は、効く）。拒否の記録に、設定の値・送られた値を含めない |
| 結合: `tests/integration/lambda-production.test.ts`（4 件を追加。DynamoDB Local・偽の Cognito・偽の Secrets Manager） | 本番の設定で、関数の URL の直接の呼び出しは 403（偽装も効かない）。ARN がないと、起動しない。秘密は、コールドスタートの 1 回だけ読む。読めなかったときは、起動に失敗し、次の呼び出しで、読み直す。`ORIGIN_VERIFY_SECRET`（値の直接の指定）を渡した Lambda は、起動しない |
| 単体: `tests/unit/backend/infrastructure/origin-secret-reader.test.ts`（新規。7 件） | Secrets Manager から、指定した ARN の秘密を、GetSecretValue で読む。値がない・バイナリ・空・短すぎる・英数字以外を含む値は、失敗する（エラーに、値を含めない）。AWS の呼び出しの失敗は、エラーの種類の名前だけを伝える（AWS のエラーの内容・ARN を含めない） |
| 単体: `tests/unit/backend/runtime/config.test.ts`（4 件を追加） | `ORIGIN_VERIFY_SECRET`（既定は未指定。短すぎる・英数字以外・空は、設定エラー。エラーに値を含めない）。`ORIGIN_VERIFY_ARN`（ARN として正しくない値は、設定エラー）。Lambda では、`ORIGIN_VERIFY_SECRET` は使えない |
| IaC: `infra/test/evaluation-stack.test.ts`（4 件を追加） | Secrets Manager の秘密を自動生成する（英数字 64 文字。名前は固定しない。スタックの削除で消える）。CloudFront の API のオリジンにだけ、秘密のヘッダーを付ける（S3 のオリジンには付けない）。API の Lambda の環境変数は、秘密の ARN だけ（値は持たない。ジョブ・デモの Lambda には、持たせない。CloudFront のヘッダーは、動的な参照）。IAM は、API の Lambda だけが、この秘密の `GetSecretValue`（ジョブの Lambda は、持たない） |

### 38.2 変更した既存のテスト

- `tests/integration/lambda-production.test.ts`: 本番の設定の Lambda に、`ORIGIN_VERIFY_ARN` と、偽の Secrets Manager を渡し、既存の呼び出しには、CloudFront が付ける秘密のヘッダーを付けた（既存の期待は、変えていない）
- IaC の「秘密情報（パスワード・トークン・キー・シークレット）を、環境変数に持たない」テストは、**変えていない**（環境変数には、秘密の ARN〔`ORIGIN_VERIFY_ARN`〕だけを渡す設計にしたため、そのまま成功する）

### 38.3 実測

手元（Windows。2026-11-10）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **143 ファイル・3119 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.14%・Branches 95.37%・Functions 99.29%・Lines 99.12%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- 途中で、既存の IaC のテスト（環境変数に秘密情報を持たない）が、環境変数に秘密の値を持つ最初の設計で失敗し、ユーザーの判断で、実行時に Secrets Manager から読む設計に変えて、テストの期待は、変えずに成功した
- **AWS での実際の確認（直接の呼び出しが 403・CloudFront 経由が動く・偽装が効かない・Cognito のロック）は、未確認**（AWS の操作は、ユーザーが行う。operations.md 6.1）。CloudFormation が、CloudFront のオリジンのヘッダーに、Secrets Manager の動的な参照を使えること・SDK が、Lambda のバンドルに含まれて動くことも、デプロイで確認する

## 39. 設備ごとの取得間隔（設備のスキーマ・API・設備管理の画面。Issue #197 の PR 1。#194 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-11 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-11）: 設備（ロボット・センサー）に、任意の項目 `intervalMinutes`（1・5・10・15・30・60 分。6 時間・日次は外した）を持たせる。未設定は、種別ごとの既定（ロボット 1 分・センサー 5 分）。ハウスには指定できない（400）。設備の登録・修正・一覧（設備管理 SC-10）で設定・表示でき、修正で省略すると、既定に戻す。変更履歴に残す。**この PR は、設定値を持つところまで**（取り込みのジョブが、この値で、設備ごとに独立して取り込むのは、#197 の続きの PR）。

### 39.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/equipment-interval.test.ts`（新規。22 件） | 取得間隔の候補（1・5・10・15・30・60）・既定値（ロボット 1・センサー 5）。設備の取得間隔の実際の値（指定・既定・ハウスは undefined）。登録・修正・保存のスキーマ（候補の値は有効、候補にない値〔0・2・61・360・1440・小数・負・文字列・null〕は無効。ハウスには指定できない） |
| 結合: `tests/integration/equipment-interval.test.ts`（新規。20 件） | 6 つの候補すべてで、ロボット・センサーを登録でき、応答・一覧に含まれる。省略すると持たない。変更履歴に残す（登録・修正の前後）。候補にない値（0・2・61・6 時間・日次・小数・負・文字列）は 400 で登録しない。ハウスには指定できない（登録・修正とも 400）。修正で、設定・変更・解除（既定に戻す） |
| 単体: `tests/unit/frontend/equipment-page.test.tsx`（3 件を追加） | 一覧に、取得間隔（指定した値・未設定は「既定（1 分／5 分）」・ハウスは「—」）。登録で、取得間隔を選べる（候補の選択肢・既定のままなら送らない・選べば含める・登録後は既定に戻す）。修正（ロボット）で、変更・既定に戻せる。ハウスには、項目がない |
| E2E: `tests/e2e/UC-12-manage-equipment.ts`（2 件を追加） | 一覧の取得間隔の表示・登録・修正・既定に戻す・ハウスには項目がない。サーバー側でも、候補にない値（6 時間）・ハウスへの指定を、拒否（400） |

### 39.2 変更した既存のテスト

なし（既存のテストの期待は、変えていない。設備管理の表に、取得間隔の列を、ファイルパスの列の後に加えたため、列の位置が変わらない）。

### 39.3 実測

手元（Windows。2026-11-11）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **145 ファイル・3164 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.14%・Branches 95.39%・Functions 99.3%・Lines 99.12%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: UC-12（新しい 2 件を含む）・レスポンシブ表示のシナリオの **38 件が、すべて成功**。それ以外の E2E と、負荷テスト・スモークテストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- 負荷テスト（`pnpm test:stress`。空きポート）: **4 件が、すべて成功**（CI の `stress` が、取得間隔の画面操作が残っていた `stress-01` の 1 件で失敗したため、修正して再実行した。E2E の検索範囲が、`tests/e2e` だけで、`tests/stress` を含めていなかった）
- **AWS での実際の確認は、なし**（この PR は、設定値を持つところまでで、取り込みの挙動は、変わらない）


## 40. 設備ごとの取得間隔での取り込み（取り込みのジョブ・ファイルの一覧・最終の開始日時の記録。Issue #197 の PR 2。#194 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-11 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-11）: 取り込みのジョブ（JB-01）が、設備（ロボット・センサー）ごとに、最終の開始日時から、その設備の取得間隔（指定がなければ、ロボット 1 分・センサー 5 分）が過ぎたものだけを取り込む。接続方式 HTTP（設備ごとのファイル）は、間隔が来た設備のファイルだけを問い合わせる。モック・S3（1 つのファイルに複数の設備）は、設備のどれかの間隔が来たら、ファイル全体を取り込む（最短の間隔で動く）。設備が 1 つもない種別は、種別の既定の間隔。記録のない設備は、すぐ取り込む。ジョブの起動のずれのため、5 秒の余裕を見る。取り込みに失敗しても、開始の日時は更新し、間隔が来るまで再試行しない。即時取得は、間隔にかかわらず、すべての設備を取り込む。**この PR の移行中の状態**: 「データが古い」の判定・「データ取得停止」の通知は、取り込み元ごとの取得間隔のまま（#198）。取り込み設定（SC-11）の取り込み元ごとの欄は、残す（PR 3 で外す）。

### 40.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/ingestion-per-equipment.test.ts`（新規。11 件） | HTTP: 初回は記録のない設備をすべて取り込み、以後は、設備ごとの間隔が来た設備のファイルだけ。間隔が来ていない設備は、一覧の問い合わせにも含めない（どれも来ていなければ、問い合わせない）。起動のずれ（間隔の 5 秒前までは来たものとする。それより早ければ、扱わない）。取得間隔の変更が、次の判定から反映される。ファイルパスのない設備・削除済みの設備は、取り込まず、記録も更新しない。接続できなかった場合も、開始の日時を更新する。即時取得は、間隔に関係なく、すべてを取り込む。無効の取り込み元は、動かさず、記録も更新しない。MOCK: どれかの間隔が来たら、ファイル全体を取り込む。間隔がすべて長ければ、最短の間隔まで動かさない。設備のない種別は、既定の間隔 |
| 結合: `tests/integration/repository-contract.test.ts`（1 件 × 3 実装を追加） | 設備ごとの最終の開始日時の記録・取得（メモリ・ファイル・DynamoDB の同じ契約）。新しい日時のときだけ更新し、古い日時で戻さない。空の指定は何もしない |
| 単体: `tests/unit/backend/application/routing-file-source.test.ts`（3 件を追加） | パスの指定があれば、そのパスの設備のファイルだけを問い合わせる。空の指定は、何も問い合わせない。未指定は、すべて。モック・S3 は、パスの指定を使わない |

### 40.2 変更した既存のテスト（前提の更新）

取得間隔が、取り込み元ごとから、設備ごとの設定に移ったため、「取得間隔（15 分）が過ぎるまでは、実行しない」ことを検証していた既存のテストは、**前提に、設備の取得間隔の設定（15 分）を加えた**。期待する結果（取得間隔の前は実行しない・過ぎたら実行する）は、変えていない（仕様の変更は、ユーザーが承認済み）。

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/ingestion.test.ts`（「スケジューラからの実行: 取得間隔が来た取り込み元だけ実行する」） | 前提に、設備の `intervalMinutes: 15` を設定 |
| E2E: `tests/e2e/UC-08-import-robot-data.ts`（2 件） | 前提に、ロボットの取得間隔 15 分の設定（API。`setEquipmentInterval`）を追加 |
| E2E: `tests/e2e/UC-09-import-sensor-data.ts`（1 件） | 前提に、センサーの取得間隔 15 分の設定を追加 |
| E2E: `tests/e2e/UC-15-configure-ingestion.ts`（1 件） | 取り込み元ごとの取得間隔の画面操作を、ロボットの取得間隔 1 時間の設定（API）に置き換え。題名を「設備の取得間隔を 1 時間にすると…」に変更 |
| E2E: `tests/e2e/scenario-scheduled-ingestion.ts`（1 件） | 画面での取り込み元の設定のあとに、ロボット 15 分・センサー 5 分の設定を追加（「データが古い」の判定は、#198 まで、取り込み元ごとの設定） |
| E2E: `tests/e2e/support/app.ts` | 設備の取得間隔を API で設定する `setEquipmentInterval` を追加 |

### 40.3 実測

手元（Windows。2026-11-11）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **146 ファイル・3181 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.14%・Branches 95.37%・Functions 99.3%・Lines 99.13%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（コミット前に確認）
- E2E（空きポート 18787・15173）: 前提を更新した UC-08・UC-09・UC-15・取り込みのシナリオの **83 件が、すべて成功**。それ以外の E2E と、負荷テスト・スモークテストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認は、なし**（DynamoDB の `EQINGEST` は、DynamoDB Local の契約テストで確認。実環境での確認は、リリースの後の開発サイトで）


## 41. 取り込み元ごとの取得間隔の削除（SC-11・API・保存設定。「データが古い」の基準の暫定。Issue #197 の PR 3。#194 の子）で追加・変更・削除したテスト

この章は、1.2 節の件数に含めている（2026-11-11 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-11）: 取得間隔は、設備ごとの設定（設備管理 SC-10。PR 1）で、取り込み元（SC-11）には持たない。取り込み設定の画面・API（`PUT /ingestion/settings`）・保存設定（`ingestion.sources`）から、取り込み元ごとの取得間隔を削除した。以前に保存された値は、移行せず、読み込むときに無視する（送られても、無視する）。画面には、「取得間隔は、設備ごとに、設備管理で設定します」の案内を示す。**#198 までの暫定**: 「データが古い」の判定（ダッシュボード）と「データ取得停止」の通知の基準は、その種別（ロボット／センサー）の設備の**最長**の取得間隔 × 倍数（設備がなければ、種別の既定の間隔）。

### 41.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/application/source-interval.test.ts`（新規。3 件） | 代表の取得間隔: その種別の設備の最長（指定のない設備は、種別の既定）。ほかの種別・ハウスは数えない。設備がなければ、種別の既定（ロボット 1 分・センサー 5 分） |
| 単体: `tests/unit/backend/application/ingestion-settings.test.ts`（1 件を追加） | 以前に保存された、取り込み元ごとの取得間隔は、読み込むときに無視し、保存し直すと残らない |
| 結合: `tests/integration/management-api.test.ts`（1 件を追加） | 以前のクライアントが、取り込み元の取得間隔を送っても、無視して保存し（200）、設定にも応答にも残らない |
| 結合: `tests/integration/evaluation-notification.test.ts`（1 件を追加） | 「データが古い」の基準が、設備ごとの取得間隔から決まる（既定のロボット 1 分・センサー 5 分は 15 分、ロボットを 1 時間にすると 180 分） |

### 41.2 削除したテスト（機能の削除に伴うもの。ユーザーが事前に承認）

取り込み元ごとの取得間隔の入力欄・候補を削除したため、これだけを検証していたテストを削除した（テストを通すための削除ではない）。取得間隔の候補・設定・既定は、設備管理側のテスト（39 章）で検証している。

| ファイル | 削除した内容（件数） |
| -------- | -------------------- |
| E2E: `tests/e2e/UC-15-configure-ingestion.ts`（6 件） | 取得間隔の同値分割（5分・15分・30分・1時間・6時間・日次を選んで保存でき、再読み込みしても保持される。E15-004〜E15-009） |
| 結合: `tests/integration/management-api.test.ts`（7 件） | 取得間隔の候補 6 値（5・15・30・60・360・1440）を保存できる、候補にない取得間隔（10）は 400 |

### 41.3 変更した既存のテスト（期待の変更）

| ファイル | 変更 |
| -------- | ---- |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx`（3 件） | 取得間隔の入力欄が、ないこと・案内を示すこと・保存の送信に含まれないこと（取得間隔の選択・無効の確認を外した） |
| 単体: `tests/unit/frontend/ingestion-connection.test.tsx`（1 件） | 保存の送信から、取得間隔を外した |
| 結合: `tests/integration/management-api.test.ts`（3 件） | 取り込み元の設定の表示・保存・重複の指定から、取得間隔を外した |
| 結合: `tests/integration/ingestion.test.ts`（1 件） | 取り込み設定の既定・保存の確認を、取得間隔から、有効／無効に変えた |
| E2E: `tests/e2e/UC-15-configure-ingestion.ts`（3 件） | 画面に取得間隔の欄がなく、案内があること、保存・参照のみの確認から、取得間隔を外した |
| E2E: `tests/e2e/UC-16-check-ingestion-status.ts`（1 件） | 「設定の見直し」の確認を、取得間隔から、有効／無効に変えた |
| 負荷テスト: `tests/stress/stress-01-single-user.ts`（1 件） | UC-15 の計測の操作を、「取得間隔を 5 分に変更して『設定を保存』を押す」から、「『設定を保存』を押す」に変えた（取得間隔の入力欄がなくなったため。計測の名前が変わる）。定期取り込みの前提の説明を、設備ごとの既定に変えた |
| 負荷テスト: `tests/stress/stress-03-bulk-ingestion.ts`（1 件） | 取り込み元の取得間隔を 5 分にする設定を削除した（設備ごとの既定〔ロボット 1 分・センサー 5 分〕で、時計を 6 分進めれば、定期取り込みが動くため。期待は変えていない） |

### 41.4 変更した既存のテスト（前提の更新。期待は変えていない）

「データが古い」の基準・停止の基準は、取り込み元ごとの 15 分から、設備ごとの設定（未設定は、ロボット 1 分・センサー 5 分）になったため、15 分を前提にしていたテストに、設備の取得間隔 15 分の設定を加えた。

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/evaluation-notification.test.ts`（2 件） | 前提に、設備の取得間隔 15 分の設定を追加（古いとする基準 45 分・ダッシュボードの基準） |
| 結合: `tests/integration/ingestion-reliability.test.ts`（1 件） | 停止の通知の前提に、ロボットの取得間隔 15 分の設定を追加 |
| E2E: `tests/e2e/UC-01-view-dashboard.ts`（5 件） | 「古い」の境界値（44〜46 分）の前提に、ロボット・センサーの取得間隔 15 分の設定を追加 |
| E2E: `tests/e2e/scenario-scheduled-ingestion.ts`（1 件） | 取り込み元の画面の取得間隔の操作を、設備の取得間隔の設定（API）に置き換え、「古い」の基準（ロボット 15 分・センサー 5 分のうち最長の 15 分 × 3 = 45 分）に合わせて、時計を進める時間を 16 分から 46 分にした |

### 41.5 実測

手元（Windows。2026-11-11）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **147 ファイル・3180 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.13%・Branches 95.36%・Functions 99.3%・Lines 99.12%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173。全件）: **812 件中 811 件が成功**。1 件（UC-16 の「設定の見直し」）は、取得間隔の画面操作が残っていたため失敗し、修正して再実行した（UC-16 の 22 件が、すべて成功）。そのほかの E2E に、失敗はなかった
- **AWS での実際の確認は、なし**


## 42. 設備ごとの「データが古い」の基準（ダッシュボード・「データ取得停止」の通知。Issue #198。#194 の子）で追加・変更・削除したテスト

この章は、1.2 節の件数に含めている（2026-11-11 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-12）: 「データが古い」の基準は、設備（ロボット・センサー）ごとに、その設備の取得間隔 × 倍数（既定 3）、最低 3 分。ダッシュボードは、選んだ設備（ハウスなら配下のロボット・センサー）の、自動取り込みの最終の受信日時を、設備ごとに判定し、1 つでも古ければ STALE（古い設備を `staleEquipment` で返す）。まだ 1 件もデータのない設備は、判定しない（どの設備にもデータがなければ NONE）。警告の文に、古い設備の名前（先頭の 3 つ。残りは「ほか N 件」）を添える。「データ取得停止」の通知は、同じ基準（設備ごと）で、取り込み元ごとに 1 件、止まった設備の名前をまとめて通知する。#197 で入れた暫定の基準（その種別の設備の最長の取得間隔 × 倍数）は、廃止した。

### 42.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/equipment-stale.test.ts`（新規。10 件） | 設備ごとの基準: 最低 3 分。取得間隔 1・5・10・15・30・60 分 → 3・15・30・45・90・180 分（D-12 の表）。倍数が小さく 3 分に満たなければ、最低 3 分。未設定は、種別ごとの既定。ハウスは、基準を持たない |
| 結合: `tests/integration/repository-contract.test.ts`（1 件 × 3 実装を追加） | 設備ごとの最終のデータ取得日時: データのある設備だけを返す。自動取り込みのみ（手動入力・論理削除を除く）と、全体を選べる。空の指定・データのない場合は、空 |
| 結合: `tests/integration/evaluation-notification.test.ts`（7 件を追加） | ダッシュボード: 設備ごとの基準（ロボット 3 分・センサー 15 分）で判定し、ハウスは配下のいずれかが古ければ STALE で、古い設備だけを返す。設備の取得間隔を変えると基準が変わる（ロボット 1 時間 → 180 分）。最低 3 分の境界。データのない設備は判定しない。どの設備にもなければ NONE。手動入力は含めない。最終のデータ取得は、最も新しい受信日時 |
| 結合: `tests/integration/ingestion-reliability.test.ts`（7 件を追加） | 停止の通知: 設備ごとの基準で判定（既定のロボット 1 分は、3 分を超えたら通知）。最低 3 分の境界。取得間隔を長くすると基準が延びる。同じ種別の別の設備が新しくても、止まった設備は通知する。止まった設備が複数でも、取り込み元ごとに 1 件にまとめる。4 つ以上は、先頭の 3 つと「ほか N 件」。種別が違う設備は、それぞれの取り込み元で判定 |
| 単体: `tests/unit/frontend/app.test.tsx`（1 件を追加） | 警告に、古い設備の名前を示す（最大 3 つ。それ以上は「ほか N 件」） |
| E2E: `tests/e2e/UC-01-view-dashboard.ts`（1 件を追加） | ハウスは、配下のいずれかの設備が古ければ警告し、古い設備の名前を示す。新しい設備（センサー）だけを選べば、警告しない。ロボットの取得間隔を 5 分にすると、基準が 15 分になり、警告が消える |

### 42.2 削除したテスト

| ファイル | 削除した内容（件数） |
| -------- | -------------------- |
| 単体: `tests/unit/backend/application/source-interval.test.ts`（3 件。ファイルごと） | #197 の暫定の基準（その種別の設備の最長の取得間隔）の単体テスト。暫定の基準を、廃止したため |
| 結合: `tests/integration/evaluation-notification.test.ts`（3 件） | 取り込み元ごとの基準（有効な取り込み元がなければ既定の取得間隔で決める・取り込み間隔の最短を基準にする）と、#197 の暫定の基準（最長）のテスト。設備ごとの基準のテスト（42.1）に置き換えた |

### 42.3 変更した既存のテスト（仕様の変更による期待の更新。ユーザーが事前に承認）

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/evaluation-notification.test.ts`（2 件） | 応答の `staleThresholdMinutes`（基準 1 つ）を、`staleEquipment`（古い設備）に置き換えた（応答の形の変更） |
| 単体: `tests/support/frontend.ts` | ダッシュボードの応答のテスト用の既定値を、`staleEquipment: []` にした |
| E2E: `tests/e2e/scenario-scheduled-ingestion.ts`（1 件） | 「古い」の基準が、設備ごと（ロボット 45 分・センサー 15 分）になり、ハウスは、いずれかの設備が古ければ警告するため、センサーに新しいデータが入っても、ロボットが古いままなら、警告が残る。ロボットの新しいファイルを置き、ロボットの取得間隔（15 分）が過ぎてから取り込んで、警告が消える流れにした。「ロボットの取得間隔が来ていないので取り込まない」の確認は、そのまま残した |

### 42.4 実測

手元（Windows。2026-11-11）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **147 ファイル・3202 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.14%・Branches 95.37%・Functions 99.3%・Lines 99.12%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173。全件）: **824 件が、すべて成功**
- **AWS での実際の確認は、なし**（設備ごとの最終の受信日時の読み取りは、DynamoDB Local の契約テストで確認）


## 43. 取り込み済みファイルの記録を、ファイルごとに最新の 1 件にする（Issue #201 の PR 1。#194 の子）で変更したテスト

この章は、1.2 節の件数に含めている（2026-11-11 の実測。件数は、置き換えのため、変わらない）。

仕様（ADR-0016 の D-07 の見直し・D-48）: 取り込み済みファイルの記録は、取り込み元ごと・ファイルごとに、**最新の版の 1 件を上書き**する（版ごとに増えないように）。同じ識別子で、最新の版と同じハッシュなら、取り込まない（形式違いの失敗の記録も同じ）。**「内容のハッシュが同じで成功済み」（名前が違う同じ内容）の判定は、やめた**（別のファイルとして読む。観測値は、D-08 により、同じ値なら保存・連携しないため、増えない）。DynamoDB は、`SRC#{取り込み元}` / `FILE#{ファイル}` の 1 件（以前の版ごとの項目・`HASH#…` は、読まない。移行は不要）。

### 43.1 変更したテスト（仕様の変更による期待の更新。ユーザーが事前に承認）

| 層・ファイル | 変更 |
| ------------ | ---- |
| 結合: `tests/integration/repository-contract.test.ts`（1 件 × 3 実装） | 取り込み済みの判定: 同じ識別子・同じハッシュは、取り込み済み（失敗も）。名前が違えば、内容が同じでも、別のファイル（以前は、取り込み済み）。内容が変われば新しい版。新しい版を記録すると、前の版は上書きされる |
| 結合: `tests/integration/dynamodb-adapter.test.ts`（1 件） | 「同じ内容で、成功した記録が複数あっても、最初の成功を残す」を、「ファイルごとに 1 件だけ持つ（版が変わっても、項目が増えない）」に置き換えた（DynamoDB の項目数を数える） |
| 単体: `tests/unit/backend/infrastructure/performance-structures.test.ts`（1 件） | 内容のハッシュの索引（V-082）のテストを、ファイルごとの最新の記録のテストに置き換えた（索引は、なくなった） |
| 結合: `tests/integration/ingestion.test.ts`（1 件） | 名前が違う同じ内容のファイルは、取り込まない（ファイル 0 件）から、別のファイルとして読むが、同じ値は保存しない（ファイル 1 件・取り込み 0 件・観測値は増えない）に変えた |
| E2E: `tests/e2e/UC-08-import-robot-data.ts`（1 件）・`tests/e2e/UC-09-import-sensor-data.ts`（1 件） | 同上（画面の「ファイル 0 件、取り込み 0 件」を、「ファイル 1 件、取り込み 0 件」に。観測値の件数は、変わらない） |

### 43.2 実測

手元（Windows。2026-11-11）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **147 ファイル・3202 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.15%・Branches 95.35%・Functions 99.3%・Lines 99.13%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: 取り込み関連の UC-08・UC-09・UC-15・UC-16・UC-24・取り込みのシナリオ（119 件）が、すべて成功（UC-09 の 1 件は、最初の実行で、同じ仕様変更の確認が残っていて失敗し、修正して再実行した）。そのほかの E2E と、負荷テストは、CI（`ci:full`）で確認する
- **AWS での実際の確認は、なし**（DynamoDB の項目の数は、DynamoDB Local で確認）


## 44. 取り込みログを設備ごとにし、空振りを残さない・設備ごとの最終の実行を持つ（Issue #201 の PR 2。#194 の子）で追加・変更・削除したテスト

この章は、1.2 節の件数に含めている（2026-11-12 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-48）: 取り込みログは、**新しいデータがあった設備・ファイルを取り込めなかった設備ごとに、1 件ずつ**残す（`equipmentId` を持つ）。**空振り（新しいデータがない成功）は、残さない**。設備に結びつかない結果（接続の失敗・一覧の取得の失敗・想定外の例外・どの設備にも結びつかない記録やファイルの失敗）は、**取り込み元単位**で 1 件（設備の指定なし）。設備ごとに、**最終の実行**（開始・終了・結果・最後の成功・最後にデータが取れた日時）を、1 回の実行につき 1 回の書き込みで、上書きする（取得間隔の判定と、SC-11 の取り込み元ごとの「最終の実行」「最終の成功」を兼ねる。設備が 1 つもない取り込み元は、取り込み元ごとの開始日時）。ファイルが 1 つの設備のもの（HTTP）は、ファイルの結果を、その設備のログにし、1 つのファイルに複数の設備が入る場合（モック・S3）は、設備ごとの記録の数を、それぞれのログにする。記録を保存した設備が 1 つだけのファイルは、結びつかない記録も、その設備のログに数える。取り込めなかった不正な値は、新しく保存した観測値だけ数える（同じ不正な値が、更新のたびに、ログを増やさないように）。DynamoDB は、設備のログを `ILOGE#{設備}` に持つ（設備の一覧は、設備ごとの最終の実行の項目）。

### 44.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/ingestion-per-equipment.test.ts`（7 件を追加） | 新しいデータがあった設備ごとに、ログを 1 件ずつ残す（設備・取り込み元・件数・結果・ハウス）。空振りは残さず、設備ごとの最終の実行は更新し、最後にデータが取れた日時は、そのまま。接続できない失敗は、取り込み元ごとに 1 件（設備の指定なし）で、設備ごとの最終の実行は失敗。設備のファイルが形式違いなら、その設備のログ（失敗）で、ほかの設備は成功。1 つのファイルに複数の設備が入る場合の、設備ごとの件数と、どの設備にも結びつかない記録（取り込み元単位。一部成功）。設備が 1 つもない取り込み元の、取り込み元ごとの開始日時。取り込めなかった不正な値は、その設備のログに数え、同じ不正な値が続いても、ログを増やさない |
| 結合: `tests/integration/repository-contract.test.ts`（3 件 × 3 実装に置き換え） | ログ: 設備ごとのログは、取り込み元の絞り込みに含まれる。取り込み元の最終の開始日時（古い日時で戻さない。ログの追加では変わらない）。設備ごとの最終の実行（開始・終了・結果・最後の成功・最後にデータが取れた日時を、上書き 1 件で。古い実行で戻さない。空の指定は何もしない） |
| 結合: `tests/integration/dynamodb-adapter.test.ts`（1 件を追加） | 設備ごとのログを、設備ごとのパーティションに持ち、設備のないログと合わせて、新しい順にページを送れる。取り込み元で絞り込める。取り込み元の最終の開始日時・設備ごとの最終の実行は、古い日時で戻らない |
| 結合: `tests/integration/management-api.test.ts`（1 件を追加） | 最終の実行・最終の成功は、設備ごとの最終の実行から求める。ログに残らない空振りでも更新し、失敗では、最終の成功を更新しない |

### 44.2 削除したテスト（機能の置き換えによる。ユーザーが事前に承認）

| ファイル | 削除した内容（件数） |
| -------- | -------------------- |
| 結合: `tests/integration/repository-contract.test.ts`（4 件 × 3 実装） | 取り込みログから、取り込み元の直近の成功・データ取り込みの日時を求めるテスト 2 件と、設備ごとの最終の開始日時のテスト（#197）。上の置き換えのテストに統合した（ログの追加から、取り込み元の状態を更新する仕組みは、なくした） |
| 結合: `tests/integration/dynamodb-adapter.test.ts`（1 件） | 取り込み元の直近の日時が、古いログを後から足しても、戻らない（ログから求める仕組みの確認）。置き換えた |

### 44.3 変更した既存のテスト（仕様の変更による期待の更新。ユーザーが事前に承認）

「空振りを残さない」「設備ごとにログを残す」ことにより、実行のたびにログが 1 件ずつ増えることを前提にしていたテストに、新しいデータになるファイルを置く前提を加え、期待を更新した。

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/ingestion-by-facility.test.ts`（6 件） | ハウスごとの内訳を、設備ごとのログの内訳を合わせて確かめる。設備に結びつかない失敗・接続の失敗は、取り込み元単位のログ（設備の指定なし）。新しいファイルがない取り込みは、ログに残さない |
| 結合: `tests/integration/ingestion.test.ts`（1 件） | 新しいデータのない実行は、ログに残さない（取り込み元の開始日時は、記録している） |
| 結合: `tests/integration/management-api.test.ts`（3 件） | 即時取得の 2 回目（新しいデータなし）は、ログに残さない（ログは 1 件）。ログの絞り込み・ページ分割のテストは、実行のたびに、新しいデータになるファイルを置く |
| 結合: `tests/integration/demo-feed.test.ts`（1 件） | 取り込み元の開始日時の確認を、設備ごとの最終の実行の確認に変えた |
| E2E: `tests/e2e/UC-16-check-ingestion-status.ts`（4 件） | ログの一覧（自動の読み直し・取り込み元の絞り込み・ページ分割 2 件）で、実行のたびに、新しいデータになるファイルを置く |
| E2E: `tests/e2e/UC-15-configure-ingestion.ts`（2 件） | 「取得間隔 1 時間」「自動取り込みの無効」の確認を、取り込みログの件数から、取り込み元ごとの「最終の実行」の日時に変えた（新しいデータがない実行は、ログに残らないため） |
| E2E: `tests/e2e/UC-08-import-robot-data.ts`（1 件） | 形式違いのファイルと正常なファイルが混在するとき、設備のログ（成功）と、取り込み元単位のログ（取り込めなかったファイル）の 2 件になる |
| E2E: `tests/e2e/UC-12-manage-equipment.ts`（1 件） | 古い識別子のファイル（どの設備にも結びつかない）は、取り込み元単位のログ（一部成功・読み取れなかった 1）、新しい識別子のファイルは、設備のログ（成功）の 2 件 |

### 44.4 実測

手元（Windows。2026-11-12）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **147 ファイル・3208 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.16%・Branches 95.33%・Functions 99.31%・Lines 99.14%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173。全件）: 最初の全件の実行で、**14 件が失敗**した。うち 12 件は、上の仕様の変更による期待の更新（44.3）、1 件（UC-14 の画面幅の確認）は、ブラウザの DNS の警告による一時的な失敗、1 件（UC-15 の接続設定）は、同じ実行の中の一時的な失敗で、再実行で成功した。期待の更新と、不正な値の設備への結びつけの調整のあと、影響する UC-08・09・12・15・16 と取り込みのシナリオの **145 件が、すべて成功**した（そのほかの E2E は、最初の実行で成功した）
- 負荷テスト（`pnpm test:stress`。空きポート）: 4 件が、すべて成功
- **AWS での実際の確認は、なし**（DynamoDB の項目・読み取りは、DynamoDB Local で確認）


## 45. 取り込みログの絞り込み（設備・結果・期間）と、SC-11 の設備の列・設備ごとの最終の実行（Issue #201 の PR 3。#194 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-12 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-48）: 取り込みログの取得（`GET /ingestion/logs`）に、**設備**（`equipmentId`。その設備のログと、その設備の取り込み元の、設備に結びつかないログ。登録のない設備は、空）・**結果**（`result`: `SUCCESS`＝成功、`FAILURE`＝失敗。一部成功を含む）・**期間**（`from`・`to`。ログの開始日時。両端を含む）の絞り込みを加えた（新しい順。並べ替えはない）。取り込み設定・状況の応答に、取り込み元ごとの、設備ごとの最終の実行（`equipment`）を含める。画面（SC-11）は、ログの表に**設備の列**を加え、絞り込み（設備・結果・期間〔日本時間の日付〕）を URL に反映し、**1 ページ 20 件**（連携の記録も同じ）にした。取り込み元のカードに、設備ごとの最終の実行（日時・結果・最後にデータが取れた日時）を示す。取り込み元での絞り込み（画面）は、設備での絞り込みに置き換えた（API の `sourceId` は、残す）。

### 45.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/repository-contract.test.ts`（1 件 × 3 実装） | 取り込みログの絞り込み: 設備（その設備のログ + 指定した取り込み元の、設備に結びつかないログ。取り込み元の指定がなければ、その設備のログだけ）・結果（成功は SUCCESS、失敗は FAILURE と一部成功）・期間（両端を含む）・組み合わせ・取り込み元との併用。条件つきでも、カーソルでページを送れる |
| 結合: `tests/integration/management-api.test.ts`（4 件） | 設備で絞り込む（その設備のログと、その設備の取り込み元の接続の失敗）。結果・期間・組み合わせ。登録のない設備は空。不正な条件（結果・日時）は 400。取り込み設定・状況に、設備ごとの最終の実行を含める（一度も実行していない設備は、日時・結果が null） |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx`（3 件を追加。1 件を置き換え） | 設備・結果・期間（日本時間の日付）の絞り込みが、API の条件と URL に反映される（1 ページ 20 件）。条件を変えると、1 ページ目に戻る。取り込み元ごとに、設備ごとの最終の実行を表示する（一度も実行していない設備は、その旨）。置き換えた 1 件は、取り込み元での絞り込み |
| E2E: `tests/e2e/UC-16-check-ingestion-status.ts`（1 件を追加） | 新しいデータがない実行は、ログを増やさず、設備ごとの最終の実行（日時・結果）だけを更新する。最後にデータが取れた日時は、そのまま。一度も実行していない設備は、その旨 |

### 45.2 変更したテスト（仕様の変更による期待の更新。ユーザーが事前に承認）

| ファイル | 変更 |
| -------- | ---- |
| E2E: `tests/e2e/UC-16-check-ingestion-status.ts`（3 件を置き換え） | 取り込み元での絞り込み（3 件）を、設備・結果・期間の絞り込み（URL への反映・再読み込みでの保持・設備に結びつかない失敗の表示）、21 件のログの 2 ページ（1 ページ 20 件）、条件を変えると 1 ページ目に戻る、に置き換えた。連携の記録のページ分割も、21 件・20 件に変えた。ログの一覧の列に「設備」を加えた |
| E2E: `tests/e2e/UC-08-import-robot-data.ts`・`UC-09-import-sensor-data.ts`・`UC-12-manage-equipment.ts` | ログの表のセルの位置（設備の列を加えたため、結果以降が 1 つ後ろへ）を直した。UC-09 の形式違いの混在は、2 行（設備のログ・取り込み元単位のログ）の確認に変えた |
| E2E: `tests/e2e/UC-24-notify-ingestion-failure.ts`（3 件） | 失敗のログ 13 件・2 ページ（10 件・3 件）を、23 件・2 ページ（20 件・3 件）に変えた（1 ページが 20 件になったため。表の崩れがないことの確認は、そのまま） |
| 負荷テスト: `tests/stress/stress-01-single-user.ts`（1 件） | UC-16 の計測の操作「取り込みのログを、取り込み元（ロボットデータ）で絞り込む」を、「設備（ロボット）で絞り込む」に変えた（画面の絞り込みが、取り込み元から設備になったため。計測の名前が変わる。期待は、同じ） |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx` | 一覧の列に「設備」を加え、設備の名前（設備に結びつかないログは「—」）の確認を加えた。ログのテストデータに、設備を持たせた |

### 45.3 実測

手元（Windows。2026-11-12）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **147 ファイル・3217 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.16%・Branches 95.38%・Functions 99.31%・Lines 99.15%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173。全件 814 件）: 最初の全件の実行で **5 件が失敗**した。うち 3 件（UC-24 の画面幅）は、1 ページが 20 件になった仕様の変更による期待の更新（45.2）、2 件（判断基準の変更・手動入力の共有のシナリオ）は、ブラウザの DNS の警告を伴う一時的な失敗で、修正・再実行で成功した（UC-24 と 2 つのシナリオの 22 件が、すべて成功）。取り込み関連の UC-08・09・12・15・16 の 133 件は、別の実行で、すべて成功した（2 件の期待の修正のあと、再実行して成功）
- 負荷テスト（`pnpm test:stress`。空きポート）: 4 件が、すべて成功（CI の `stress` が、取り込み元での絞り込みの操作が残っていた `stress-01` の 1 件で失敗したため、修正して再実行した。画面の項目を変えたときの、`tests/stress` の検索が、漏れていた）
- **AWS での実際の確認は、なし**（DynamoDB の絞り込みは、DynamoDB Local の契約テストで確認）


## 46. 削除済みの設備のレコードを、棄却数と別に数える（Issue #231。#194 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-12 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0018 の D-28）: 取り込みファイルに残る、**削除した設備のレコード**は、「削除済みの設備」として**別に数え**（`deletedEquipmentCount`）、保存せず、**棄却数に含めない**。登録のない識別子は、これまでどおり棄却。設備を削除するとき、データ上の識別子を、設定 `equipment.deletedExternalIds` に残す（設備の記録が消えて〔#229〕も判定できる）。同じ識別子で登録し直せば、登録中が優先。取り込みの結果と、取り込み元単位のログに数を持つ（削除済みの設備のレコードだけの実行は、D-48 により、ログを残さない）。画面（SC-11）は、即時取得の結果に「削除済みの設備の記録 N 件」、ログの表に「削除済みの設備」の列を示す。

### 46.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/ingestion.test.ts`（4 件） | 登録のない識別子は棄却のまま、削除済みの設備のレコードは取り込み元単位のログに別の項目で示す。設備の記録がなくても、別に残した一覧で判定する。同じ識別子で登録し直せば、登録中として取り込む（削除済みの一覧より優先）。設備を削除すると、識別子（種別・削除日時）を一覧に残す（ハウスを削除すれば、配下の設備の識別子も） |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx`（1 件） | 即時取得の結果に、「削除済みの設備の記録 N 件」を、読み取れなかった記録と別に示す（0 件のときは示さない） |

### 46.2 変更した既存のテスト（仕様の変更による期待の更新。ユーザーが事前に承認）

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/ingestion.test.ts`（1 件） | 「削除した設備のデータ上の識別子のデータは、読み取れなかったものとして数える」を、「別に数える（棄却数 0・削除済みの設備 2 件。取り込みログは増えない）」に変えた |
| E2E: `tests/e2e/UC-12-manage-equipment.ts`（1 件） | 削除したロボットの識別子のファイルを、取り込みのログの「除外した件数 1」で確かめていたのを、即時取得の結果（読み取れなかった記録 0 件・削除済みの設備の記録 1 件）と、ログが増えないことの確認に変えた |
| E2E: `tests/e2e/UC-16-check-ingestion-status.ts` | ログの表の列に「削除済みの設備」を加え、エラー内容の列の位置を 1 つ後ろへ |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx` | 列に「削除済みの設備」を加え、その表示の確認を加えた。ログのテストデータに、削除済みの設備の数を持たせた |
| 結合: `tests/integration/application-services.test.ts` | 設備のサービスの依存に、設定（削除した設備の識別子を残す先）を加えた |

### 46.3 実測

手元（Windows。2026-11-12）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **161 ファイル・3483 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.17%・Branches 95.4%・Functions 99.31%・Lines 99.15%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: UC-12・UC-16・UC-24 の 77 件が、すべて成功。そのほかの E2E と負荷テストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認は、なし**

## 47. データ品質の規則（値の範囲の追加・取り込みの未来の許容を設定値に。Issue #200。#194 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-12 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-10・D-13）: データとして許容する値の範囲（取り込み・手動入力の共通）を、温度 −50〜100・照度 0〜200,000・CO2 濃度 0〜10,000・1 果実あたりの収穫時間 0〜3,600 に広げる（湿度 0〜100 は、もとから）。範囲外は不正にして、評価に使わず、元の値を残す（取り込み）／保存しない（手動入力）。入力欄の説明・エラーは、範囲を示す。取り込みの計測日時の未来の許容は、設定値（`INGESTION_FUTURE_TOLERANCE_MINUTES`。0〜60。既定 5 分）。手動入力は 5 分固定。

### 47.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/domain/domain-rules.test.ts`（17 件） | 範囲外の不正（温度・照度・CO2・1 果実あたりの収穫時間の、下限の外・上限の外）、範囲の境界値（下限・上限）は有効、未来の許容は設定値で変わる（5 分ちょうどは許容・設定を 10 分にすれば 6 分先も有効・0 分にすれば 5 分先も不正） |
| 単体: `tests/unit/shared/manual-entry.test.ts`（11 件） | 入力欄の説明に範囲（上限・下限）を示す、環境情報の項目（温度・湿度・照度・CO2）の境界値（下限・上限は有効、範囲外は、範囲を示すエラー） |
| 単体: `tests/unit/backend/runtime/config.test.ts`（5 件） | `INGESTION_FUTURE_TOLERANCE_MINUTES` の既定（5）・指定（0・10・60）、範囲外・不正な値（負・61・小数・数値でない）は設定エラー |
| 結合: `tests/integration/ingestion.test.ts`（3 件） | 環境センサーのファイルで、範囲外の値は不正（元の値を残し、棄却数に数える）・境界の値は有効。未来の許容（既定 5 分先までは有効・6 分先は不正）。設定値（10 分・0 分）を変えると、判定が変わる |
| E2E: `tests/e2e/UC-07-input-missing-data.ts`（8 件） | 手動入力で、温度（−50.1・−50・100・100.1）・照度（200000・200001）・CO2 濃度（10000・10001）の境界値。範囲外は、範囲を示すエラーで、保存しない |

### 47.2 変更した既存のテスト（仕様の変更による期待の更新。Issue #200 に、エラーメッセージを範囲に合わせることが記載済み）

| ファイル | 変更 |
| -------- | ---- |
| E2E: `tests/e2e/UC-07-input-missing-data.ts` | 照度の負の値のエラーの文言を、「照度は0以上の数値で指定してください」から、「照度は0以上200000以下の数値で指定してください」に変えた（上限を加えたため） |
| 単体: `tests/unit/backend/domain/domain-rules.test.ts` | 品質の判定の文脈に、未来の許容（`futureToleranceMinutes`）を加えた（引数の追加。期待値は、変えていない） |

### 47.3 実測

手元（Windows。2026-11-12）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **161 ファイル・3483 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.17%・Branches 95.4%・Functions 99.31%・Lines 99.15%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: UC-06・UC-07・UC-08・UC-09・UC-18 の 183 件が、すべて成功。`pnpm test:stress`: 4 件成功。そのほかの E2E は、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認は、なし**

## 48. 自動取り込みの項目（数値の 6 項目）を、手動でも入力できる・手動入力の上限（Issue #192 の PR 1。#194 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-12 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-10・派生の方針）: ロボットデータの数値の 6 項目（収穫数・1 果実あたりの収穫時間・稼働時間・待機時間・収穫稼働時間・走行停止時間）を、手動でも入力できるようにする（稼働情報〔`OPERATION`〕を手動入力のカテゴリに加える。収穫数・1 果実あたりの収穫時間は、収穫情報）。項目の定義に、手動入力の上限（`manualMax`。任意）を、データとしての上限（`max`）と別に持たせる（1 果実あたりの収穫時間: データ 0〜3,600 秒・手動入力 0〜300 秒）。入力欄の説明・エラーは、手動入力の上限を示す。ステータスコード（文字列）は、別の PR（PR 2）。

### 48.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/manual-entry.test.ts`（11 件） | 稼働情報の 4 項目・収穫数・1 果実あたりの収穫時間が、手動入力の項目になる。稼働情報（0 以上の数値）・収穫数（0 以上の整数）の検証。1 果実あたりの収穫時間: 説明（0 以上 300 以下）、境界値（0・0.1・300 は有効、−0.1・300.1・3600 は範囲を示すエラー）、データとしての上限（3,600）を別に保つ |
| 単体: `tests/unit/backend/domain/domain-rules.test.ts`（1 件） | 取り込み（データとして）は、1 果実あたりの収穫時間が 3,600 秒まで有効（手動入力の上限 300 秒より広い） |
| 単体: `tests/unit/frontend/entry-pages.test.tsx`（1 件） | 入力画面で、稼働情報・収穫情報の項目を選べ、1 果実あたりの収穫時間に、手動入力の範囲（0〜300）を示す |
| 結合: `tests/integration/management-api.test.ts`（2 件） | 稼働情報の 4 項目・収穫数・1 果実あたりの収穫時間（300 秒の境界）を、手動で保存でき、手動入力の観測値として保持する。1 果実あたりの収穫時間が 300.1 秒は、400 |
| E2E: `tests/e2e/UC-07-input-missing-data.ts`（5 件） | 稼働情報の 4 項目を、ロボットに入力して保存し、取り込み済みデータに手動入力として出る。収穫数（120 は保存・1.5 はエラー）、1 果実あたりの収穫時間（300 は保存・300.1 はエラー） |

### 48.2 変更した既存のテスト（仕様の変更による期待の更新。Issue #192 の作業項目に、稼働情報を手動入力のカテゴリに加えることが記載済み）

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/management-api.test.ts` | 「自動取り込みのみのカテゴリ（稼働情報）」は 400、の行を、「手動入力できないカテゴリ（ステータス。別の PR で加える）」に変えた（稼働情報が、手動入力できるカテゴリになったため） |
| 単体: `tests/unit/shared/manual-entry.test.ts` | 「手動入力できないカテゴリ」の例を、稼働情報から、ステータスに変えた（同上） |
| 単体: `tests/unit/frontend/entry-pages.test.tsx` | 一覧の「不正なクエリの値は、無視する」で、不正なカテゴリの例を、稼働情報（`OPERATION`）から、存在しない値（`UNKNOWN`）に変えた（稼働情報が、有効なカテゴリになったため） |

### 48.3 実測

手元（Windows。2026-11-12）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **161 ファイル・3483 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.17%・Branches 95.4%・Functions 99.31%・Lines 99.15%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: UC-06・UC-07・UC-18・UC-20 の 180 件が、すべて成功。`pnpm test:stress`: 4 件成功。そのほかの E2E は、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認は、なし**

## 49. ステータスコード（文字列）を、手動でも入力できる（Issue #192 の PR 2。#194 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-12 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0016 の D-10・派生の方針）: ステータスコード（文字列の項目）を、ステータス（`STATUS`）のカテゴリで、手動でも入力できる。手動入力の `items` の値は、数値または文字列（保存済みのデータは、そのまま）。画面は、登録済み（削除していない）のコードを、名称（コード）で選ぶ。API は、文字列でない・空・登録のない・削除済みのコードを、項目のエラーで拒否する（新規・修正とも）。手動入力のコードは、観測値（文字列・取得元＝手動入力）として保存し、評価のステータスの判定に使われる。

### 49.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/manual-entry.test.ts`（5 件） | ステータスのカテゴリの項目・ステータスコードの検証（文字列は有効、数値・空の文字列は選択を求めるエラー）、数値の項目に文字列は不可、入力のスキーマが数値と文字列だけを受け付ける |
| 単体: `tests/unit/frontend/entry-pages.test.tsx`（3 件） | ステータスのカテゴリで、登録済みのコードを名称（コード）の選択肢で示し（削除済みは出ない）、選んだコードを文字列で送る。コードを選ばずに保存するとエラーで送らない。入力済みデータの一覧に、コードを示す |
| 結合: `tests/integration/management-api.test.ts`（5 件） | 登録済みのコードを保存でき、観測値は文字列・手動入力として保持する。登録のないコードは 400（何も保存しない）。削除済みのコードは、新規・修正とも 400（数値・空の文字列も）。修正でコードを変えられ、キーワード検索でコードを引ける。異常のコードを入力すると、評価に使われる |
| E2E: `tests/e2e/UC-07-input-missing-data.ts`（2 件） | ステータスコードを、登録済みのコードから選んで入力して保存でき、取り込み済みデータに手動入力として出る。コードを選ばずに保存するとエラー |

### 49.2 変更した既存のテスト（仕様の変更による期待の更新）

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/management-api.test.ts` | 「手動入力できないカテゴリ（ステータス）は 400」の行を削除した（ステータスが、手動入力できるカテゴリになったため。存在しないカテゴリが 400 になる行は、残っている） |
| 単体: `tests/unit/shared/manual-entry.test.ts` | 「手動入力できないカテゴリ」の例を、ステータスから、存在しない値（`UNKNOWN`）に変えた（同上） |
| 負荷テスト: `tests/stress/support/seed-data.ts` | 手動入力の合成データで、文字列の項目（ステータスコード）に、登録済みの合成のコードを入れるようにした（数値を入れないため） |

### 49.3 実測

手元（Windows。2026-11-12）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **161 ファイル・3483 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.17%・Branches 95.4%・Functions 99.32%・Lines 99.15%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: UC-06・UC-07・UC-17・UC-18・UC-20 の 212 件が、すべて成功
- `pnpm test:stress`: 1 回目は、UC-17「登録したコードの削除」の応答時間が許容の 3 秒を超えて（3.7 秒）、1 件失敗した。同じ条件で、もう一度実行したところ、4 件すべて成功した（ほかの処理と重なった一時的な遅れとみている。CI の結果で、再発しないかを確認する）
- そのほかの E2E は、CI（`ci:full`）で確認する（結果は、PR に記載）
- **AWS での実際の確認は、なし**

## 50. 農業情報基盤への連携（NGSI-LD のアダプタ・変換・連携先の設定の保管。Issue #177 の PR 1。#260 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-13 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0024）: 連携キューの項目（観測値・評価）を、NGSI-LD のエンティティにして、`POST {接続先}/entityOperations/upsert?options=update` で送る。環境の 4 項目は `IndoorEnvironmentObserved`、ほかの観測値は `EquipmentObserved`、評価は `ViewpointEvaluation`。備考・入力者・不正・欠損・削除済みの観測値は送らない。同じエンティティの複数の時刻は、古い順の別の要求にする。接続先が未設定・無効のあいだは保留。結果は、2xx → 成功、接続できない・5xx・408・429 → 保留、そのほか → 失敗。接続先は書き込み専用の秘密情報、テナント名・context の URL・有効／無効は通常の設定。

### 50.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/domain/ngsi-ld-mapping.test.ts`（29 件） | 識別子・属性名・unitCode。環境の 4 項目の IndoorEnvironmentObserved（refDevice・取得元）、環境以外の EquipmentObserved（refEquipment・ステータスコード・満足度の属性名）、時刻ごとの断片と並び順、送らないもの（削除済み・欠損・不正・備考・入力者）、遅延は送る、評価の ViewpointEvaluation（指標の平らな属性）、要求の分け方（同じエンティティの複数の時刻・100 件の上限） |
| 単体: `tests/unit/backend/infrastructure/ngsi-ld-http-transport.test.ts`（7 件） | POST の内容・ヘッダー、204、リダイレクトに従わない、接続できない・時間切れ、内部のアドレスの拒否（IP の直接の指定・名前の解決の結果）、応答が大きすぎる、失敗の文言に接続先・本文を含めない |
| 単体: `tests/unit/backend/infrastructure/ngsi-ld-federation.test.ts`（28 件） | 要求の形（パス・テナント・context の Link・refDevice）、複数の項目・複数の時刻、送るものがない項目、未設定・無効は保留、状態コードごとの成功・保留・失敗、送信の失敗の分類、失敗の文言に接続先・本文・データを含めない、途中の要求の失敗 |
| 単体: `tests/unit/shared/federation-connection.test.ts`（20 件） | 接続先 URL の検査（https・http・ポート・不正な形）、テナント名・context URL の検査 |
| 単体: `tests/unit/shared/ngsi-ld-context.test.ts`（3 件） | context（JSON-LD）が、標準モデルの context を取り込み、@vocab を持つ。設定の既定の URL が、同じパスを指す。ホスト名を含まない |
| 単体: `tests/unit/backend/application/federation-connection-store.test.ts`（7 件） | 既定の設定、接続先を秘密情報にだけ保管（状態に値を出さない）、接続の組み立て、無効のときも接続を返す、不正な入力を保存しない、壊れた保管値の扱い |
| 単体: `tests/unit/backend/runtime/config.test.ts`（2 件） | `FEDERATION_MODE` の既定（mock）・指定（ngsi-ld）・不正な値 |
| 結合: `tests/integration/federation-port-contract.test.ts`（8 件） | FederationPort の契約（成功・停止は保留・拒否は失敗・復旧後の再送）を、モックと、NGSI-LD のアダプタ（模擬の基盤〔手元の HTTP サーバー〕）の両方に適用 |
| 結合: `tests/integration/federation-ngsi-ld-wiring.test.ts`（4 件） | `FEDERATION_MODE=ngsi-ld` で、接続先が未設定のあいだは保留（受け取ったことにしない）、設定すると設備ごとのエンティティを送る、入力者・備考を送らない、指定しなければモック |

### 50.2 変更した既存のテスト

| ファイル | 変更 |
| -------- | ---- |
| `tests/support/test-context.ts` | テストの組み立てに、農業情報基盤への送信の偽物（`federationTransport`）を渡せるようにした（期待値の変更ではない） |

再試行の間隔の上限を 12 時間から 60 分にしたこと（`retryMaxDelayMinutes`）による、既存のテストの期待の変更は、なかった。

### 50.3 実測

手元（Windows。2026-11-13）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **161 ファイル・3483 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.13%・Branches 95.15%・Functions 99.29%・Lines 99.11%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E・負荷テストは、CI（`ci:full`）で確認する（結果は、PR に記載）
- **実際の農業情報基盤への接続は、していない。AWS での確認も、なし**

## 51. 農業情報基盤への連携（設備の名前・ID。Issue #177 の PR 2。#260 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-13 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0024。D-35）: 設備を登録・修正（名称・ハウスの変更）したとき、設備の名前・ID（親のハウスを含む）を、連携キューに積み、設備のエンティティ（`Greenhouse`・`HarvestRobot`・`EnvironmentSensor`）として送る。取得間隔・ファイルパス・データ上の識別子は、送らない。削除では、何も送らない（D-28）。連携を設定した初回に、既存の設備（削除済みを除く）を、まとめて積む（`enqueueAllEquipment`）。

### 51.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/backend/domain/ngsi-ld-mapping.test.ts`（6 件） | 設備 → 設備のエンティティ（ハウス・ロボット・センサーの型・名前・親のハウスへの関連）、名前・ID・親以外（データ上の識別子・ファイルパス・取得間隔）を送らない、内容が正しくない設備は送らない |
| 結合: `tests/integration/federation-equipment.test.ts`（4 件） | 登録すると名前・親を送る（データ上の識別子は送らない）、名称の修正は送り、名称・ハウスが変わらない修正は送らない、削除では送らない、既存の設備（削除済みを除く）をまとめて積む |

### 51.2 変更した既存のテスト

| ファイル | 変更 |
| -------- | ---- |
| `tests/integration/application-services.test.ts`・`evaluation-notification.test.ts`・`ingestion*.test.ts`・`runtime-resilience.test.ts`・`federation-item-size.test.ts` | サービスの偽物（依存）に、増えたメソッド・依存（`enqueueAllEquipment`・設備のサービスの `federation`・`list`）を足した（期待値の変更ではない） |

### 51.3 実測

手元（Windows。2026-11-13）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **161 ファイル・3483 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.13%・Branches 95.16%・Functions 99.29%・Lines 99.11%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: UC-11・UC-12・UC-16 の 71 件が、すべて成功。`pnpm test:stress`: 4 件成功。そのほかの E2E は、CI（`ci:full`）で確認する（結果は、PR に記載）
- **実際の農業情報基盤への接続は、していない。AWS での確認も、なし**

## 52. 農業情報基盤への連携（連携先の設定の API・SC-11 の画面・接続の確認・AWS の切り替え。Issue #177 の PR 3。#260 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-13 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ADR-0024）: SC-11 の「農業情報基盤への連携」に、連携先の設定（接続先〔書き込み専用〕・テナント名・context の URL・有効／無効）と、接続の確認を加える。API は `GET/PUT /federation/settings`（`ingestion:read`・`ingestion:configure`）と `POST /federation/test`（`ingestion:run`）。接続先は、応答・変更履歴・ログに出さない。接続先が未設定のままでは、有効にできない。無効 → 有効にしたとき、既存の設備を連携キューに積む。接続の確認は、読み取り（`GET /entities?type=Greenhouse&limit=1`）だけ。開発用のリセットで、連携先の設定（メモリの秘密情報）も戻す。AWS の `FEDERATION_MODE=ngsi-ld`。

### 52.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/shared/federation-connection.test.ts`（4 件） | 更新の要求（接続先は省略できる）・不正な入力の拒否・応答（接続先の値を含めない）・接続の確認の応答のスキーマ |
| 単体: `tests/unit/backend/application/federation-admin-service.test.ts`（13 件） | 設定の取得、更新（接続先の省略は保つ）、変更履歴（接続先の値を残さない）、接続先が未設定のままの有効化の拒否、無効 → 有効のとき既存の設備を積む（すでに有効・無効にするときは積まない）、不正な接続先の拒否、接続の確認（未設定・モック・成功・失敗） |
| 単体: `tests/unit/backend/infrastructure/ngsi-ld-federation.test.ts`（10 件） | 接続の確認 `probeNgsiLd`: 読み取り（GET）だけを送る・テナント・context、成功以外の状態コード、送信の失敗の固定の文言（接続先・本文を含めない） |
| 単体: `tests/unit/backend/infrastructure/ngsi-ld-http-transport.test.ts`（1 件） | GET（本文なし・パス・ヘッダー） |
| 単体: `tests/unit/backend/infrastructure/local-secret.test.ts`（1 件） | メモリの秘密情報の `clear` |
| 単体: `tests/unit/frontend/federation-settings.test.tsx`（11 件・新規） | 設定の表示（未設定・設定済み〔値は出さない〕・モックの案内）、保存（接続先の入力は書き込み専用・空なら送らない）、入力の検証（接続先・テナント・context）、サーバーの項目のエラー、接続の確認（成功・失敗）、参照だけの権限 |
| 結合: `tests/integration/federation-settings-api.test.ts`（14 件・新規） | 取得・保存（応答に接続先を含めない）・未設定のままの有効化は 400・不正な入力・変更履歴（値を含めない）・有効にすると既存の設備を送る・開発用リセットで戻る・接続の確認（モック・未設定・成功・失敗） |
| 結合: `tests/integration/role-access.test.ts`・`api.test.ts`（ルートごとの 9 件） | 新しい 3 つのルートに、認可・認証の既存の確認が、自動で適用される（ルート一覧から導く） |
| 結合: `tests/integration/federation-scope.test.ts`（1 件） | 連携するデータの範囲（D-35）: ユーザー・ステータスコード・判断基準・連携先の設定を変更しても、その内容（ユーザー ID・名前・パスワード・コードの名称・判断基準のラベル・接続先）は、連携キューにも、基盤への送信にも含まれない。連携の種類は、観測値・評価・設備だけ（Issue #177 の完了条件） |
| IaC: `infra/test/evaluation-stack.test.ts`（1 件） | API・ジョブの Lambda に `FEDERATION_MODE=ngsi-ld` |
| E2E: `tests/e2e/UC-11-federate-data.ts`（4 件） | 設定の保存（モックの案内・接続先を表示しない・再読み込み後も保たれる）、接続の確認（モックの旨）・不正な入力、未設定のまま有効にするとエラー、スマートフォン幅で、はみ出さない |

### 52.2 変更した既存のテスト

| ファイル | 変更 |
| -------- | ---- |
| 結合: `tests/integration/api.test.ts` | ルート一覧の確認で、ルートの数を 49 → 52 にし、連携先の設定の 3 つのルートを加えた（ルートを増やしたための、仕様の変更） |
| `tests/support/management-frontend.ts` | 画面テストの共通のルートに、`GET /federation/settings`（モックの環境・未設定）を加えた（既存の画面テストが、新しい取得で失敗しないため。期待値の変更ではない） |
| `tests/integration/federation-*.test.ts`・`tests/unit/backend/infrastructure/ngsi-ld-federation.test.ts` | 送信の本文が、省略できる（GET を加えたため）ことに合わせて、読み取りの型を整えた（期待値の変更ではない） |
| E2E: `tests/e2e/UC-11-federate-data.ts` | 先頭のコメントの「再送の間隔の上限 12 時間」を、60 分に直した（PR 1 の仕様の変更に合わせた記載。期待値の変更ではない） |

### 52.3 実測

手元（Windows。2026-11-13）:

- `pnpm test:unit`（`--maxWorkers=3`。DynamoDB Local あり）: **161 ファイル・3483 件成功・2 件スキップ**（Windows では実行しないファイル権限のテスト）。カバレッジ: Statements 99.14%・Branches 95.18%・Functions 99.3%・Lines 99.13%（基準は、すべて 95% 以上）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- E2E（空きポート 18787・15173）: UC-11・UC-15（2 ファイル）・UC-16・UC-24 の 100 件が、すべて成功。`pnpm test:stress`: 4 件成功。そのほかの E2E は、CI（`ci:full`）で確認する（結果は、PR に記載）
- **実際の農業情報基盤への接続は、していない。AWS での確認も、なし**

## 53. アプリのアイコン（タブ・ホーム画面・通知。Issue #326。#261 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-16 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: アプリのアイコン（仮の絵柄）を、ブラウザのタブ（`icon.svg`・`favicon.ico`）、ホーム画面（`apple-touch-icon.png`・マニフェストの `icons` の `icon-192.png`・`icon-512.png`）、Web Push の通知（`sw.js` の `showNotification` の `icon`・`badge`。`icon-192.png`・`badge-72.png`）で用意する。`favicon.ico` を、ブラウザが自動で取得するときに 403 にならないようにする（`ui-design-guidelines.md` 7.5）。

### 53.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/app-icons.test.ts`（6 件・新規） | `index.html` の `<link rel="icon">`（SVG・`favicon.ico`）と `apple-touch-icon` の指定と、参照先のファイルの存在、`apple-touch-icon.png` が 180×180 の PNG、`icon.svg` が `viewBox` のある SVG、`favicon.ico` が 32×32 の画像を 1 つ含む ICO（PNG 埋め込み）、マニフェストの `icons` に 192×192・512×512 の PNG があり、参照先が存在し、宣言の大きさと一致、通知で指定する `icon-192.png`・`badge-72.png`（72×72）の存在 |
| E2E: `tests/e2e/scenario-app-icons.ts`（4 件・新規） | `favicon.ico` が画像として取得できる（403 にならない）、`index.html` の `<link>` の参照先（`icon.svg`・`favicon.ico`・`apple-touch-icon.png`）がすべて画像として取得できる、マニフェストの `icons` の参照先がすべて画像として取得できる（192×192・512×512 を含む）、通知のアイコン・バッジが取得できる |
| スモーク: `tests/smoke/smoke-04-delivery-headers.ts`（既存の 1 件に、確認の対象を追加） | 配信（S3 + CloudFront）で、アイコンの 6 ファイルが 200 で、`Cache-Control` が `no-cache` であること（件数は変わらない。手元で実行していない） |

### 53.2 変更した既存のテスト

| ファイル | 変更 |
| -------- | ---- |
| 単体: `tests/unit/frontend/service-worker.test.ts`（2 件） | `showNotification` の第 2 引数の期待値に、`icon: '/icon-192.png'`・`badge: '/badge-72.png'` を加えた（通知にアイコンを付ける、承認済みの仕様の拡張〔範囲 C〕による変更。期待値を緩めたのではなく、項目を加えた） |
| E2E: `tests/e2e/UC-23-configure-web-push.ts`（2 件） | 同じ期待値の変更（E23-028・E23-029）。記録用の型 `NotificationOptionsRecorded` に `icon`・`badge` を加えた |

### 53.3 実測

手元（Windows。2026-11-16）:

- 単体（`vitest run --project frontend`）: **34 ファイル・585 件が、すべて成功**。`pnpm test:unit` の全件（DynamoDB Local が必要）は、手元で実行していない。CI で確認する
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: `scenario-app-icons.ts`（4 件）と UC-23（31 件）の 35 件が、すべて成功。そのほかの E2E は、CI（`ci:full`）で確認する
- **未確認**: 配信（S3 + CloudFront）での取得と `Cache-Control`（スモークテスト `smoke-04`。AWS）、実機（iPhone・iPad のホーム画面、Android の通知）での表示

## 54. ヘッダーの通知のアイコンと件数のバッジ（サイドメニューの「通知」を外す。Issue #351。#261 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-16 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: 通知は、サイドメニューの項目でなく、上部のバーのベルのアイコンから開く。アイコンの右上に、未読の件数の赤いバッジを重ねる。0 件のときはバッジを隠し（要素は残る）、100 件以上は「99+」と表示する。リンクの名前（読み上げ）は、実際の件数「未読の通知: N件」。通知の画面にいる間は、アイコンを現在の画面として強調する（`aria-current="page"`）。メニューから「通知」と、その件数の印（`.nav-badge`）をなくす（`functional-specification.md` 2.3・`ui-design-guidelines.md` 7.2・8 章）。

### 54.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/app-layout.test.tsx`（正味 5 件の増） | ヘッダーのバッジ（件数・読み上げの対象外・リンクの先）、0 件のときバッジを隠す（要素は残り、リンクの名前は 0 件）、99 件は「99」・100 件と 105 件は「99+」（リンクの名前は実際の件数。3 件）、通知の画面で、ヘッダーのリンクが現在の画面を示す |

### 54.2 変更した既存のテスト

仕様の変更（承認済み。A: 0 件はバッジなし、B: 100 件以上は「99+」）による。期待値を緩めたのではなく、仕様に合わせて、確認の対象を変えた。

| ファイル | 変更 |
| -------- | ---- |
| 単体: `tests/unit/frontend/app-layout.test.tsx`（2 件） | 「メニューの中のリンクは 9 つ。通知の項目の隣に件数の印がある」→「8 つで、通知の項目と件数の印がない」。「未読が 0 件のときは、メニューの件数の印を出さない」→ 上のヘッダーのバッジの確認に置き換えた。引き出しを閉じる確認は、押す項目を「通知」から「取り込み済みデータ」に変えた |
| 単体: `tests/unit/frontend/app.test.tsx`（2 件） | メニューの項目の一覧から「通知」を除いた。権限のないロールの確認と、通知の画面への移動は、ヘッダーのリンク（「未読の通知: N件」）を使い、現在の画面は、そのリンクの `aria-current` で確認する（メニューに、現在の項目がない） |
| 単体: `tests/unit/frontend/accessibility.test.tsx`（1 件） | 画面の移動の確認で押すリンクを、メニューの「通知」からヘッダーのリンクに変えた |
| E2E: `tests/e2e/support/app.ts` | ヘルパー `goToNotifications`（ヘッダーのリンクで、通知を開く）を追加した |
| E2E: UC-05・06・07・10・14・23、`scenario-manual-entry-sharing`・`scenario-outage-recovery`・`scenario-scheduled-ingestion` | `goToMenu(page, '通知')` を `goToNotifications(page)` に置き換えた（件数は変わらない） |
| E2E: `tests/e2e/UC-13-login-logout.ts`（4 件） | メニューの「通知」を押していた箇所を、ヘッダーのリンクに変えた |
| E2E: `tests/e2e/UC-22-manage-notifications.ts`（`expectUnreadBadgeIntact`。デスクトップ・タブレット・スマートフォンの各幅） | ヘッダーの確認を、新しい構造（丸いアイコン + 右上に重ねるバッジ）に書き直した（バッジの高さ・右端・アイコンの上端・文字のあふれ・他の要素と重ならないこと。0 件はバッジが隠れていること）。3 桁の未読（105・104）の表示は「99+」。リンクの名前は 105 件のまま確認する |
| 負荷テスト: `tests/stress/stress-01-single-user.ts` | メニューの「通知」を押す 4 か所を、ヘッダーのリンクに変えた。「先頭の通知を既読にすると件数が変わる」の確認は、バッジの文字（未読が 100 件以上のときは「99+」のまま変わらない）でなく、リンクの名前（実際の件数）で確認する（最初の実行で、この確認が失敗し、原因が「99+」と分かったため直した） |
| スモーク: `tests/smoke/smoke-01-flow.ts` | メニューの「通知」を押す箇所を、ヘッダーのリンクに変えた（手元で実行していない） |

### 54.3 実測

手元（Windows。2026-11-16）:

- 単体（`vitest run --project frontend`）: **34 ファイル・590 件が、すべて成功**。`pnpm test:unit` の全件（DynamoDB Local が必要）は、手元で実行していない。CI で確認する
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: UC-05・06・07・10・13・14・22・23・24 と `scenario-*.ts` の **320 件が、すべて成功**。そのほかの E2E は、CI（`ci:full`）で確認する
- 負荷テスト（`pnpm test:stress`。空きポート）: **4 件が成功**（初回は、上の理由で 1 件失敗し、テストを直して、再実行した）
- **未確認**: 開発サイトでの表示、実機（スマートフォン）での見た目

## 55. テーマ（システム・ライト・ダーク）の切り替え（Issue #352。#261 の子）で追加・変更したテスト

（#353 で、テーマの入口を、ヘッダーのテーマのボタンから、ユーザーメニューの中の項目へ移した。この章のテストのうち、メニューの操作に関するものは、56 章で、ユーザーメニューを入口にする形に置き換えている。）

この章は、1.2 節の件数に含めている（2026-11-16 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: 画面の明るさを、ヘッダーのテーマのメニュー（アイコンのボタン。現在の設定を表す）から、システム（既定。ブラウザ〔OS〕の設定に従う）・ライト・ダークで選べる。選ぶとすぐ切り替わる。設定は、この端末のブラウザ（`localStorage` の `smart-farm.theme`）に保存し、再読み込み後も保つ。適用は、`html` 要素の `data-theme`（システムは、外す）。描画の前の最初の適用は、`public/theme-init.js`（CSP がインラインのスクリプトを許さないため、別ファイル）。ダークの値は、`app.css` の 2 か所（ブラウザの設定がダークのとき・「ダーク」を選んだとき）に、同じものを置く（`ui-design-guidelines.md` 4・5・7.2・8・9 章、`functional-specification.md` 2.3）。

### 55.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/theme.test.ts`（21 件・新規） | 設定の読み取り（3 つの値はそのまま。null・空・大文字・余分な空白・JSON など、不正な値はシステム）、保存と読み取り、保存領域が使えない（undefined・アクセスの例外）ときも、例外にしない、`html` の `data-theme` への適用（システムは外す）、初期表示用のスクリプト `theme-init.js`（ライト・ダークを、描画の前に `data-theme` に設定する。システム・保存なし・不正な値は、何もしない。保存領域のアクセスの例外でも、例外にしない。アプリ本体と同じ保存先・同じ値） |
| 単体: `tests/unit/frontend/theme-menu.test.tsx`（13 件・新規） | 既定はシステム（ボタンの名前に現在の設定。メニューは閉じている）、開くと 3 項目で現在の設定にチェック、保存された設定（ライト・ダーク）の読み取りと、不正な値はシステム、選ぶと `data-theme` が変わり・保存され・メニューが閉じ・ボタンにフォーカスが戻る（ダーク・ライト）、システムを選ぶと `data-theme` を外してシステムを保存、作り直しても設定が保たれる、Esc・外側の操作・もう一度ボタンで閉じる、開くと現在の項目にフォーカスがあり、↑↓・Home・End で移る（端で折り返す） |
| 単体: `tests/unit/frontend/design-tokens.test.ts`（4 件を追加） | ダークの値が、ブラウザの設定のときと「ダーク」を選んだときの 2 か所で、名前も値も完全に同じ（変異検査: 片方の値を 1 つ変えると、失敗することを確認した）、3 つの指定（ブラウザの設定・ダーク・ライト）がこの順に 1 つずつある、ライトを選んだときは値を上書きしない（`color-scheme: light` だけ）、ダークを選んだときは `color-scheme: dark` |
| 単体: `tests/unit/frontend/app-layout.test.tsx`（1 件を追加） | ヘッダーに、テーマのボタン（現在の設定を示す）があり、通知のアイコンの前に並ぶ |
| E2E: `tests/e2e/scenario-theme.ts`（15 件・新規） | 既定のシステムで `data-theme` がなく、ブラウザの設定（ライト・ダーク）の変更にすぐ追従する（背景の実際の色で確認）、メニューが 3 項目で現在の設定にチェック、「ダーク」を選ぶとブラウザの設定がライトでもダークになり、再読み込みしても保たれ、システムに戻すとブラウザの設定に従う、「ライト」を選ぶとブラウザの設定がダークでもライト、設定は別のブラウザのコンテキストに引き継がれない、保存された値が不正ならシステム、キーボード（Enter で開く・↓・Enter で選ぶ・Esc で閉じてフォーカスが戻る）、外側を押すと設定を変えずに閉じる、`/theme-init.js` が JavaScript として配信される、デスクトップ・タブレット・スマートフォンの各幅 × ライト・ダークで、メニューが幅に収まり、テーマのボタンと通知のアイコンが重ならず、レイアウトの検査（`shot`）を通る（6 件） |

### 55.2 変更した既存のテスト

| ファイル | 変更 |
| -------- | ---- |
| 単体: `tests/unit/frontend/design-tokens.test.ts` | ダークのトークンの読み取りを、新しい構造（ブラウザの設定がダークのときのブロック）に合わせた。既存のコントラスト・色覚の確認の期待値は、変えていない（ライト・ダークの値も、変えていない） |

実装の途中で、E2E の新しいテスト（タブレット幅）が、メニューが画面の左へ 5px はみ出すことを検出し、メニューを開いたとき、画面の幅からはみ出す分だけ位置をずらすように、実装を直した（テストの期待は変えていない）。

### 55.3 実測

手元（Windows。2026-11-16）:

- 単体（`vitest run --project frontend`）: **36 ファイル・629 件が、すべて成功**。`pnpm test:unit` の全件（DynamoDB Local が必要）は、手元で実行していない。CI で確認する
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: `scenario-theme.ts`（15 件）の初回の実行で、タブレット幅の 2 件が失敗し（上記）、直して、15 件がすべて成功。あわせて、UC-01・13・22・24 と `scenario-*.ts` の 162 件が、すべて成功（ヘッダーの要素を増やしたため、重なりの検査が入る画面を確認した）。そのほかの E2E は、CI（`ci:full`）で確認する
- 画面の CSP の確認（`pnpm test:csp`）: 3 件が成功（本番ビルドに、`theme-init.js` が含まれることを確認した）
- 負荷テスト（`pnpm test:stress`。空きポート）: 4 件が成功
- **未確認**: 開発サイトでの表示、実機での見た目、OS のダーク・ライトの切り替えの実機での追従

## 56. ヘッダーのユーザーメニュー（ユーザー名・ロール・個人の操作・テーマ・ログアウト。Issue #353。#261 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-16 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様: ヘッダーの右端に、ユーザーアイコン・ユーザー名・ロール（括弧内。管理者・一般。知らないロールは括弧なし）を 1 つのボタンにして置き、押すと、ユーザー名の変更・パスワードの変更・通知の設定（画面へのリンク）、テーマ（システム〔既定〕・ライト・ダーク。選ぶとすぐ切り替わる）、ログアウトを開く。サイドメニューの「設定」から「通知の設定」を外す（5 項目 → 4 項目）。テーマは、#352 でヘッダーに置いたボタンを、ユーザーメニューの中の項目へ移した（ユーザーの決定）。長いユーザー名は省略し（全文は、ボタンの名前・ツールチップ）、狭い幅（900px 以下）は、アイコンだけにする。個人の設定の画面（ユーザー名・パスワード・通知の設定）にいる間は、ボタンと該当の項目が、現在の画面を示す。開閉・キーボード（↑↓・Home・End・Esc）・位置の補正は、共通のフック `hooks/use-popup-menu.ts`（`functional-specification.md` 2.3、`ui-design-guidelines.md` 4・7.2・8・9 章）。

### 56.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/user-menu.test.tsx`（22 件・新規） | 表示（ユーザー名の隣のロール〔管理者・一般〕、知らないロールは括弧なし、ボタンの名前にユーザー名とロールを含む、長いユーザー名〔200 文字〕の全文をボタンの名前とツールチップに持つ）、項目と操作（ユーザー名の変更・パスワードの変更・通知の設定・テーマ 3 項目・ログアウトを、この順に示す。選ぶと画面へ移り閉じる。個人の設定の画面で、ボタンと項目が現在の画面を示す。ほかの画面では示さない）、キーボードと閉じ方（開くと最初の項目にフォーカス、↑↓・Home・End で全項目を移る〔端で折り返す〕、Esc で閉じてボタンにフォーカスが戻る、外側・もう一度ボタンで閉じる）、ユーザーメニューの中のテーマ（見出し「テーマ」のまとまり、既定はシステムにチェック、保存された設定の読み取り、不正な値はシステム、「ダーク」「ライト」を選ぶと `data-theme` が変わり・保存され・閉じてボタンにフォーカスが戻る、システムを選ぶと `data-theme` を外してシステムを保存、作り直しても保たれる） |
| E2E: `tests/e2e/scenario-user-menu.ts`（6 件・新規） | 管理者は「ユーザー名（管理者）」・一般は「ユーザー名（一般）」を示し、ボタンの名前にも含む、開くと 4 つのリンク・ボタンとテーマ 3 項目を、この順に示し、サイドメニューに「通知の設定」はない、項目を選ぶと画面へ移り閉じて、ボタンと項目が現在の画面を示す、長いユーザー名（200 文字）でも、デスクトップ・タブレット・スマートフォンの各幅で、ヘッダーが崩れない（広い幅は省略して全文はツールチップ・ボタンの名前、狭い幅はアイコンだけ）、メニューが幅に収まる、レイアウトの検査（`shot`）を通る |

### 56.2 変更・削除した既存のテスト

仕様の変更（承認済み。ユーザーメニューの新設、テーマの入口の移動、「通知の設定」の移動）による。期待値を緩めたのではなく、操作の入口と、表示の位置が変わったための書き換え。

| ファイル | 変更 |
| -------- | ---- |
| 単体: `tests/unit/frontend/theme-menu.test.tsx`（13 件）**削除** | テーマだけのメニュー（ヘッダーのボタン）をなくしたため、テストも削除した。同じ観点（既定・保存された設定の読み取り・不正な値・選ぶと適用され保存される・システムへ戻す・再作成後も保たれる・Esc・外側・キーボード）は、`user-menu.test.tsx` の「ユーザーメニューの中のテーマ」と「キーボードと閉じ方」に移した。**移していない観点**: 「開くと、現在の設定の項目にフォーカスがある」（ユーザーメニューは、最初の項目にフォーカスする仕様に変えたため） |
| 単体: `tests/unit/frontend/app-layout.test.tsx`（3 件） | サイドメニューのリンクは、8 → 7 項目、「設定」の中は、5 → 4 項目（一般は 4 → 3 項目）。ヘッダーの確認を、「テーマのボタンがない。ユーザーメニューが、通知のアイコンの後ろ（右端）にある」に変えた |
| 単体: `tests/unit/frontend/app.test.tsx`（2 件） | メニューの項目の一覧から「通知の設定」を除いた。ログアウトの確認は、ユーザーメニューを開いて、「ログアウト」を選ぶ |
| 単体: `tests/unit/frontend/change-password.test.tsx`・`profile-page.test.tsx`（4 件） | 「パスワードの変更」「ユーザー名の変更」を開く操作を、ユーザーメニュー経由にした。ヘッダーのユーザー名の確認を、`getByLabelText('ログイン中のユーザー')` から、`getByTestId('user-name')` に変えた（ボタンの名前が「ログイン中のユーザー: 名前（ロール）」になったため） |
| 単体: `tests/unit/frontend/design-tokens.test.ts` | 変更なし |
| E2E: `tests/e2e/support/app.ts` | ヘルパー `openUserMenu`・`goToUserMenu`・`logout` を追加した |
| E2E: `tests/e2e/scenario-theme.ts`（15 件） | 件数は変えず、テーマを選ぶ入口を、ヘッダーのテーマのボタンから、ユーザーメニューの「テーマ」に変えた。現在の設定は、メニューを開いて、チェックで確認する。レイアウトの確認は、テーマのボタンと通知のアイコンから、ユーザーのボタンと通知のアイコンに変えた。「ヘッダーにテーマだけのボタンがない」の確認を足した |
| E2E: UC-12・UC-13（6 か所）・UC-14・UC-23・`scenario-user-onboarding` | ログアウト・「パスワードの変更」「ユーザー名の変更」「通知の設定」を開く操作を、ヘルパーで、ユーザーメニュー経由にした。ヘッダーのユーザー名の確認を `getByTestId('user-name')` に変えた（強制のパスワード変更の画面〔ヘッダーなし〕のログアウトは、そのまま） |
| 負荷テスト: `stress-01-single-user.ts`・`stress-02-concurrent-users.ts` | 「通知の設定を開く」「ログアウト」を、ユーザーメニューの項目を選ぶ形にした（メニューを開く操作は、計測しない。計測の名前を、実際の操作に合わせた） |
| スモーク: `tests/smoke/smoke-01-flow.ts` | 「ログアウト」を、ユーザーメニューの項目を選ぶ形にした（手元で実行していない） |

### 56.3 実測

手元（Windows。2026-11-16）:

- 単体（`vitest run --project frontend`）: **36 ファイル・638 件が、すべて成功**。`pnpm test:unit` の全件（DynamoDB Local が必要）は、手元で実行していない。CI で確認する
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: `scenario-theme.ts`（15 件）と `scenario-user-menu.ts`（6 件）の 21 件が、すべて成功。あわせて、UC-01・12・13・14・22・23・24 と `scenario-*.ts` の **268 件が、すべて成功**。そのほかの E2E は、CI（`ci:full`）で確認する
- 画面の CSP の確認（`pnpm test:csp`）: 3 件が成功
- 負荷テスト（`pnpm test:stress`。空きポート）: **手元では、安定して成功しなかった**。3 回の実行で、許容時間（3 秒）を超えた操作が毎回出た（操作は、回ごとに違う: UC-12 の登録・名称の変更、UC-02 の詳細、UC-20 の並べ替え、UC-17 など）。**今回の変更のない `develop` でも、同じように失敗した**（UC-06・UC-12・UC-17 など）ため、手元の負荷（別のプロセスが CPU を使っている）による揺らぎと判断した。期待値・許容は緩めていない。判定は、CI（`ci:full`。Linux）で行う
- **未確認**: 負荷テストの手元での成功、開発サイトでの表示、実機での見た目

## 57. ヘッダーの ☰ とタイトル（Greenhouse Monitor）・サイドメニューの開閉・引き出しの高さ・設定の歯車（Issue #354。#261 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-17 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ユーザーの決定）: アプリのタイトルを「Greenhouse Monitor」にする（画面・ブラウザのタブ・マニフェストの `name`・`short_name`・Web Push の既定の見出し）。ヘッダーの左に、☰（サイドメニューの開閉）と、タイトル（ダッシュボードへのリンク）を、画面の幅に関わらず、この順に置く。サイドメニューの中には、タイトルを置かない。広い幅では、サイドメニューは既定で開いていて、☰ で閉じられる（本文が全幅になる。閉じている間は `hidden`。閉じた状態は保存しない）。狭い幅（900px 以下）の引き出しは、画面の高さ（`100dvh`）まで届く。「設定」のアイコンは、歯車（`functional-specification.md` 2.3、`ui-design-guidelines.md` 7.2・8 章）。

### 57.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/app-layout.test.tsx`（正味 7 件の増） | 広い幅の開閉（既定で開いている・☰ で閉じる〔`hidden`・`sidebar-collapsed`〕・もう一度押すと開く、閉じた状態は保存しない〔作り直すと開く〕、閉じたまま画面を移動しても閉じたまま）、広い幅では引き出しの操作〔Esc・本文のスクロールの固定・本文を覆う面〕をしない、ヘッダーの ☰ とタイトル（広い幅・狭い幅の両方で、ヘッダーの左に、☰、タイトルの順。タイトルは `/` へのリンクで、サイドメニューの中にはない）、タイトルを押すとダッシュボードへ移りサイドメニューは開閉しない、「設定」のアイコンが歯車（以前の太陽に似た絵柄ではない） |
| E2E: `tests/e2e/scenario-sidebar.ts`（11 件・新規） | 広い幅: 既定で開いていて、☰ で閉じると、本文の外側の幅が広がり、メニューが見えず移動の対象にもならない〔Tab で、☰ の次はタイトル〕、再読み込み・もう一度押すと開く、閉じたまま画面を移動しても閉じたまま、再読み込みで開く、タイトルがダッシュボードへのリンクで、ブラウザのタブの題名が「ダッシュボード - Greenhouse Monitor」、「設定」のアイコンが歯車。4 つの画面（デスクトップ 1280・タブレット 768・スマートフォン 375×667・高さの低い 375×420）: ヘッダーの左に ☰ とタイトルが 1 行で並び、ページの幅に収まり、他の要素と重ならない（レイアウトの検査 `shot`）。狭い幅（3 つ）: 引き出しが、画面の上端から下端まで届き（**実測。以前は、375×667 で 437px で止まっていた**）、閉じるボタン・Esc・外側で閉じる |

### 57.2 変更した既存のテスト

仕様の変更（承認済み）による。期待値を緩めたのではなく、操作の入口・表示の位置・名前が変わったための書き換え。

| ファイル | 変更 |
| -------- | ---- |
| 単体: `tests/unit/frontend/app-layout.test.tsx`（引き出しの 5 件・広い幅の 1 件） | ☰ の名前を「メニューを開く」から「メニューの開閉」に変えた（開閉のどちらでも使うため。状態は `aria-expanded`）。「広い幅では、引き出しの操作を行わない」は、広い幅では ☰ で、閉じ・開きできるようになったため、「Esc では閉じず、本文のスクロールの固定も行わない」の確認に変えた |
| 単体: `accessibility.test.tsx`・`illustration.test.tsx`・`service-worker.test.ts`、E2E: UC-23 | タイトルの文字列を、「稼働モニタリング」から「Greenhouse Monitor」に変えた（ブラウザのタブの題名・ログイン画面のブランド・Web Push の既定の見出し） |
| E2E: `tests/e2e/support/app.ts`（`goToMenu`） | 「☰ が見えていれば押す」から、「☰ の状態（`aria-expanded`）が閉じていれば、押す」に変えた（広い幅でも ☰ が見えるため。**初回の実行で、ログイン直後に、画面の描画前に「メニューが見えない」と誤って判断して、開いているメニューを閉じ、`scenario-user-onboarding` が失敗した**ため、見えているかでなく、状態で判断するように直した） |

### 57.3 実測

手元（Windows。2026-11-17）:

- 単体（`vitest run --project frontend`）: **36 ファイル・645 件が、すべて成功**。`pnpm test:unit` の全件（DynamoDB Local が必要）は、手元で実行していない。CI で確認する。変異検査: 広い幅で閉じない実装にすると、開閉の 3 件が失敗することを確認した
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: `scenario-sidebar.ts`（11 件。初回に、測り方の誤り 2 件〔本文の最大幅で測った・設定の行のアイコンが 2 つある〕で失敗し、測り方を直して、全件成功）。UC-01・13・22・23・24 と `scenario-*.ts` の 210 件（初回は、上の `goToMenu` の競合で 1 件失敗 → 直して、関連の 53 件が成功）。`goToMenu` を使う残りの UC は、別に再実行して確認した。そのほかの E2E は、CI（`ci:full`）で確認する
- 画面の CSP の確認（`pnpm test:csp`）: 3 件が成功
- **未確認**: 負荷テスト（手元は、別のプロセスの負荷で、安定しない〔#353 の記録〕。CI で確認する）、開発サイトでの表示、実機（スマートフォン）での、引き出しの高さ・タイトルの見え方、ホーム画面の名前（「Greenhouse Monitor」）の省略

## 58. ダッシュボードの操作と表示の整理（対象のハウス・取得日時・期間・手動更新）と、状態の見せ方（用語・観点別の状態の表）（Issue #355・#356。#261 の子）で追加・変更・削除したテスト

この章は、1.2 節の件数に含めている（2026-11-17 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。#355 と #356 は、ユーザーの指示で、1 つの PR にまとめた。

仕様（ユーザーの決定）:
- **#355**: ヘッダーの「対象の設備」を、画面の中へ移す。ダッシュボードは、**ハウス単位**で、「対象のハウス」（ハウスだけ）。観点の詳細・満足度の詳細は、「対象の設備」（ハウス・ロボット・センサー）。選択は、画面をまたいで共有し、ダッシュボードを表示したときは、選択を、そのハウスにそろえる。ヘッダーの最終のデータ取得日時を、ダッシュボードの中へ移す。ダッシュボードの視点（短期・長期）の切り替えをやめ、期間だけにする（常に長期。観点の詳細の視点は、そのまま）。手動の「更新」を置く（更新中は押せない）。判定の対象期間は、全観点で同じなら、上部に 1 回だけ示す（違うとき〔満足度の既定の 30 日など〕は、カードごと）。カードのステータスは、最終ステータス（短期・長期の悪い方。通知と同じ）のままで、短期が悪いときは、その旨をカードに示す。
- **#356**: 見出しを、「状態ごとの観点の数」（タイル）・「観点別の状態」（表）・「観点ごとの診断と推奨アクション」（カード）にする。件数の下に、観点別の状態の表（1 行に 1 観点: 観点名・状態）を置く。

### 58.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/viewpoint-pages.test.tsx`（ダッシュボードの 3 つの `describe`・観点の詳細・満足度の詳細） | **操作**: 視点の切り替えがなく、長期で、選んだ期間で取得する・期間を URL で保持する、古い URL の視点は使わず、期間を選ぶと URL から外れる、「対象のハウス」はハウスだけを選べ、選ぶとそのハウスで取得し直す、詳細でロボットを選んでから戻ると、そのロボットのハウスを対象にし、選択もハウスにそろう（カードから開く詳細が、ハウスの詳細になる）、「更新」が、すぐ取得し直し、取得の間は更新中で、押しても重ねて取得しない。**表示**: 最終のデータ取得日時・最終の評価日時が、ダッシュボードの中にあり、ヘッダーにはない、判定の対象期間が全観点で同じなら上部に 1 回だけ（カードには出さない）・違うときはカードごと・期間のある観点がなければ出さない、カード・表の詳細へのリンクが、長期と期間を引き継ぐ。**状態の見せ方**: 3 つの見出しが見分けられる、観点別の状態の表（列・行・状態・件数のタイルの後ろ・カードの前）、短期が悪いときの注記（短期だけが悪い・長期が不明で短期だけある・長期と同じ・短期がない、の各場合）。**観点の詳細・満足度の詳細**: 「対象の設備」が、ページの中で、ハウス・ロボット・センサーを選べ、ヘッダーにはない（無効の場合を含む） |
| E2E: `tests/e2e/UC-01-view-dashboard.ts`（正味 9 件の増） | ダッシュボードはハウス単位（「対象のハウス」は、ハウスだけ。ヘッダーに対象の設備がない）、ロボット・センサーは、観点の詳細で、対象の設備に選んで確認する（収穫速度は注意・センサーでは評価しない旨・環境適応性は異常・他の設備のデータは評価に使わない）、詳細でセンサーを選んでから戻ると、そのハウスを対象にする、期間の選択（視点がない・古い URL の視点は使わない・URL に反映され再読み込みで保持）、短期が悪いときの注記、手動の「更新」（約 10 秒の自動更新を待たずに、新しい評価結果を読み直す）、観点別の状態の表（10 観点・カードと同じ状態・3 つの見出し・件数のタイルとカードの間・スマートフォン幅で幅に収まる）、長い設備名（200 文字）のハウスで、「対象のハウス」・期間・更新が幅に収まる（3 つの幅） |
| E2E: `tests/e2e/UC-04-view-recommended-action.ts`（1 件。件数は同じ） | 視点の切り替えをダッシュボードから観点の詳細へ移し、「ダッシュボードは長期の推奨アクションと短期が悪い旨、詳細で視点を切り替えると、その視点の推奨アクション」の確認に変えた |
| 負荷テスト: `stress-01-single-user.ts`・`stress-02-concurrent-users.ts` | 「対象のハウス」の切り替え（ハウス 2・3・1）、「更新」を押す（手動の更新）、ロボット・センサーは、観点の詳細で「対象の設備」に切り替える（計測の名前を、実際の操作に合わせた） |

### 58.2 変更・削除した既存のテスト

仕様の変更（承認済み）による。期待値を緩めたのではなく、操作の入口・表示の位置・名前が変わったための書き換え。

| ファイル | 変更 |
| -------- | ---- |
| 単体: `viewpoint-pages.test.tsx`・`app.test.tsx`・`accessibility.test.tsx` | 視点（短期・長期）の切り替えのテスト（ダッシュボード）を、期間だけのテストに置き換えた。「対象の設備」がヘッダーにある前提のテストを、「対象のハウス」（ダッシュボード）・「対象の設備」（観点の詳細）に移した。ヘッダーの最終のデータ取得日時の確認を、ダッシュボードの中の確認に変えた。カードのリンクの確認を、長期と期間を引き継ぐ（カードと表の両方）に変えた。見出しの確認を、新しい 3 つの見出しに変えた。戻るリンクは、期間だけを引き継ぐ |
| 単体（**削除 2 件**）: `app.test.tsx`・`viewpoint-pages.test.tsx` | (1) 「設備を選ぶと、その設備のダッシュボードを取得し直す」（ヘッダーの選択で、ロボットを選ぶ）。ダッシュボードがハウス単位になり、ロボットを選べなくなったため。観点は、「対象のハウス」（ハウスだけ。選ぶとそのハウスで取得し直す）と、観点の詳細の「対象の設備」（ハウス・ロボット・センサー。選ぶとその設備で取得し直す）のテストに移した。(2) 「短期評価を持たない観点を短期で表示している場合は、長期の結果を表示している旨を示す」（ダッシュボード）。ダッシュボードに視点がなくなり、この注記が出る場面がなくなったため。**移す先はない**（観点の詳細の、短期評価を持たない観点の注記の確認は、観点の詳細のテストに残る）。そのほか、「設備が 1 つもなければ、選択を無効にする」（ヘッダー）は、ダッシュボードが「設備の登録の案内を示す」・観点の詳細の「選択を無効にする」の 2 つに分かれた |
| E2E（**削除 1 件**）: `UC-01-view-dashboard.ts` | 「ロボットを選ぶと、カードが奇数（7）でも、最後のカードが横幅いっぱいに広がり、隙間ができない」。ダッシュボードがハウス単位になり、UI では、ロボットのダッシュボード（7 観点）を開けなくなった（ハウスは常に 10 観点）。CSS の規則自体は残る。**ロボット・センサー単位のダッシュボード（API の `GET /dashboard` に、ロボット・センサーを指定した場合）は、結合テストが確認している** |
| E2E: UC-01（設備の種別・視点・古い設備の 7 件） | ダッシュボードでロボット・センサーを選ぶ確認を、観点の詳細で選ぶ確認に移した。視点の切り替えを、期間の選択と、短期が悪い旨の注記の確認に置き換えた（短期評価を持たない観点の注記の確認は、視点がなくなったためなくなった）。ヘッダーの取得日時の確認を、ダッシュボードの中の確認（`data-status`）に変えた。「新しい設備だけを選べば、警告しない」を、「取得間隔を変えて更新すると、警告が消える」に変えた。期間の選択の確認は、全観点で同じ期間になるため、上部の 1 回の表示（`evaluated-period-common`）の確認に変えた |
| E2E: UC-02・05・09・12・21・22、`scenario-configuration-changes`・`scenario-scheduled-ingestion`・`scenario-user-onboarding`、補助 `support/pages.ts`・`stress/support/ui.ts` | ヘッダーの「対象の設備」・「対象: 設備名」・取得日時を使っていた箇所を、ダッシュボードの「対象のハウス」・観点の詳細（または満足度の詳細）の「対象の設備」・ダッシュボードの取得日時に変えた。補助 `expectHeaderIntact` は、ヘッダーの要素が幅に収まる確認に変え、設備の選択の確認は `expectEquipmentFieldIntact` に分けた |

### 58.3 実測

手元（Windows。2026-11-17）:

- 単体（`vitest run --project frontend`）: **36 ファイル・656 件が、すべて成功**。`pnpm test:unit` の全件（DynamoDB Local が必要）は、手元で実行していない。CI で確認する
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: UC-01〜05・09・12・20〜22・24 と `scenario-*.ts` の 414 件のうち、412 件が成功し、**2 件が失敗した**（UC-04 の視点の切り替え・UC-21 の期間の欄の名前。どちらも、ダッシュボードの視点・期間を使っていたテスト）。直して、UC-04・UC-21 の 53 件が、すべて成功。そのほかの E2E は、CI（`ci:full`）で確認する
- 画面の CSP の確認（`pnpm test:csp`）: 3 件が成功
- 負荷テスト（`pnpm test:stress`。空きポート）: 4 件が成功
- **未確認**: 開発サイトでの表示、実機での見た目、スモークテスト（`smoke-02` は、観点の詳細の「長期の期間」を使い、変更なし。手元で実行していない）

## 59. 観点の詳細・満足度の詳細を、右からのドロワーで開く（Issue #357。#261 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-17 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。

仕様（ユーザーの決定）:
- ダッシュボードのカード・観点別の状態の表の行から開く観点の詳細は、**右からのドロワー**（URL は `/?viewpoint=観点`）。満足度の詳細も同じ。通知の「詳細を確認」も、ドロワー（#159 の SC-05-6）。直接 URL（`/viewpoints/…`・`/satisfaction`）・データ入力の結果のリンクは、従来どおり全画面のページ。
- 幅は `min(880px, 100vw)`（900px 以下は全画面）。ダッシュボードは描画したまま（閉じても、スクロール位置・期間・対象のハウスが保たれる）。✕・Esc・背面・戻るで閉じる。開いている間は、スクロールの固定・フォーカスの閉じ込め・閉じたら開いたカードへ戻す。ドロワーの見出しは h2（パンくずなし）。「ページで開く」で全画面のページへ移れる。
- ドロワーを開いている間は、対象の設備を、ハウスにそろえない（閉じたときにそろえる）。ドロワーの中で期間を切り替えても、ドロワーは開いたまま。

### 59.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/viewpoint-drawer.test.tsx`（新規。15 件） | **開く**: カードで、ダイアログ（ドロワー）が開き URL が `/?viewpoint=…`、表の行・満足度でも開く、ダッシュボードを作り直さず見出しは h2、URL に観点があれば最初から開く（知らない観点は無視）、開いている間は本文のスクロールを固定（`drawer-open`）、「ページで開く」が視点・期間を引き継ぐ（満足度は満足度の詳細）、期間を選んでいなければ観点の既定の期間（7 日・満足度 30 日）を付ける。**閉じる**: ✕・Esc・背面・戻る（`it.each` ほか）、閉じたら開いたカードにフォーカスが戻る。**フォーカスと中の操作**: 開くと閉じるボタンにフォーカス・Tab の閉じ込め、中で期間・視点を切り替えても開いたまま、中でロボットを選んでもハウスに戻されず、閉じるとそろう。**従来どおり**: 直接 URL は全画面のページ（パンくず・h1） |
| E2E: `tests/e2e/scenario-viewpoint-drawer.ts`（新規。15 件） | 開く（幅 880px・画面の高さいっぱい・ダッシュボードは背面に残る、表の行・満足度、URL に観点があれば再読み込みしても開く・直接 URL は全画面、「ページで開く」）、閉じる（スクロール位置・期間・対象のハウスが保たれる、フォーカスの戻り、✕・Esc・背面・戻る）、ドロワーの中の操作とフォーカス（Tab・Shift+Tab の閉じ込め、期間・視点の切り替え、ロボットの選択）、スマートフォン・タブレット幅の全画面（中でスクロールし背面は固定）、ダーク |

### 59.2 変更した既存のテスト

仕様の変更（承認済み）による。期待値を緩めたのではなく、詳細への入口が、ページ遷移からドロワーに変わったための書き換え。

| ファイル | 変更 |
| -------- | ---- |
| 単体: `app.test.tsx`・`viewpoint-pages.test.tsx` | カード・観点別の状態の表のリンクの期待値を、`/viewpoints/…?horizon=LONG&periodDays=…`・`/satisfaction?periodDays=…` から、`/?viewpoint=…`（期間を選んだときだけ `periodDays` を付ける）に変えた |
| E2E: `UC-01-view-dashboard.ts`・`UC-04-view-recommended-action.ts`・`UC-21-view-satisfaction.ts` | 詳細を開いたあとの URL・見出し（h1 ではなくドロワーの h2）・ダイアログの確認に変えた。UC-21 の `overallBadge` は、ページの h1 とドロワーの h2 の両方を見る |
| E2E: `UC-02-view-viewpoint-detail.ts`・`UC-03-view-trend.ts` | カードで開くと、まずドロワーが開くことを確認し、「ページで開く」で全画面のページへ移ってから、従来の確認（パンくず・推移・フィードバックなど）を続ける（UC-03 は、期間の引き継ぎも、ドロワーの URL と、ページの URL の両方で確認） |
| 負荷テスト: `stress-01-single-user.ts`・`stress-02-concurrent-users.ts` | ドロワーは、メニューの移動の前に閉じる必要があるため、ドロワーを閉じる操作（✕・Esc）を加えた |

### 59.3 実測

手元（Windows。2026-11-17）:

- 単体（`vitest run --project frontend`）: **37 ファイル・671 件が、すべて成功**。`pnpm test:unit` の全件（DynamoDB Local が必要）は、手元で実行していない。CI で確認する
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: UC-01〜05・10・12・13・21・22 と `scenario-*.ts` の 424 件のうち、420 件が成功し、**4 件が失敗した**（UC-02・UC-03・UC-21 の 2 件。いずれも、カードで開くと全画面のページに移る前提のテスト）。上の方針で直して、UC-02・03・21 の 134 件が、すべて成功。そのほかの E2E は、CI（`ci:full`）で確認する
- 画面の CSP の確認（`pnpm test:csp`）: 3 件が成功
- 負荷テスト（`pnpm test:stress`。空きポート）: 4 件が成功
- 件数: E2E の `--list` は 894 件（879 件から +15）
- **CI（Linux）での失敗と対応**: 初回の CI（`ci:full`）の E2E で、3 件が失敗した（`scenario-viewpoint-drawer.ts` のダーク、UC-04 の 2 件。いずれも、`shot` のレイアウト検査が、ドロワーのパネルを画面の外〔`out-of-viewport`〕と検出した）。原因は、ドロワーのスライドイン（0.2 秒）の途中で検査が走ったこと（手元では、速くて起きなかった）。期待値は緩めず、補助 `waitForDrawerSettled`（ドロワーのアニメーションの完了を待つ。`support/viewpoint-scenarios.ts`）を、`expectCleanLayout` と、ドロワーの位置を読む 3 か所〔`waitForTimeout(400)` の固定待ちを置き換え〕に入れた。手元で、アニメーションを 1.5 秒に遅くして、修正前は失敗し（`out-of-viewport`）、修正後は、ドロワー・UC-02・03・04・21 の 169 件が成功することを確認した（遅くした設定は戻した）
- **未確認**: 開発サイトでの表示、実機（スマートフォン・タブレット）での見た目と操作（スクロールの固定・フォーカス）、スモークテスト（手元で実行していない）

## 60. 判断基準のスライダー入力（#358）・満足度の判断基準の編集（#359）・データ入力のカテゴリの対象別の絞り込み（#360）（Issue #358・#359・#360。#261 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-17 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。3 つの Issue は、ユーザーの指示で、1 つの PR にまとめた。

仕様（ユーザーの決定）:
- **#358**: 判断基準の編集（SC-13）の閾値を、スライダーと数値の欄が連動する共通の部品にし、全観点に適用する。範囲の目安・単位・現在値と変更後の値を示し、正常・注意・異常の帯を、現在と変更後で並べる（色と文字で示す）。スライダーの範囲の目安は、指標ごとの表（`shared/constants/criteria-ranges.ts`。仮の値）。
- **#359**: 「最低基準となる満足度」は、総合満足度の判断基準（注意下限・異常下限）の編集として扱う（評価の規則は変えない）。満足度の詳細に、判断基準の状態と、判断基準の編集への入口を置き、他の観点と同じ部品で編集する。
- **#360**: 手動入力のカテゴリを、対象の設備の種別で絞る。ハウスは満足度情報だけ、ロボットは環境情報・満足度情報以外、環境センサーは環境情報だけ。画面（設備を選ぶまでカテゴリは選べない。対象を変えて選べなくなるカテゴリは、カテゴリと入力値を空にして案内）と、API（新しい入力と、対象かカテゴリを変える修正で、合わない組み合わせを 400）の両方。既存の入力は、そのまま扱える。

### 60.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/criteria-edit-page.test.tsx`（10 件） | スライダーが閾値ごとにあり、名前が数値の欄のラベルと別（同じラベルが 2 つにならない）・範囲の目安の属性（最小・最大・目盛り）、範囲の目安・現在値・変更後（変更なし）の文章、スライダー→数値の欄の連動と、保存で送る値、小数の目盛り（0.5）、数値の欄→スライダーの連動（数値でない間は最小の位置・変更後「—」、全角の数字）、範囲外の値でスライダーの範囲が広がる、帯（現在・変更後・元に戻すと消える。条件の文章〔aria-label〕・区分の文字）、範囲型は 5 区分、大小関係が成り立たない間は変更後の帯を出さず別の表示、権限がなければスライダーが無効 |
| 単体: `tests/unit/frontend/threshold-slider.test.ts`（新規。5 件） | 目盛りの丸め（浮動小数点の誤差）、範囲（目安のとおり・範囲外で広がる〔上下〕・数値でない値は使わない・目安のない指標は入力から決める） |
| 単体: `tests/unit/backend/domain/criteria-ranges.test.ts`（新規。24 件） | 既定の判断基準の全指標（観点をまたいで 19 指標）に範囲の目安があり、既定の閾値が範囲に収まる（指標を足したときの漏れ・ずれの検出） |
| 単体: `tests/unit/frontend/viewpoint-pages.test.tsx`（2 件） | 満足度の詳細に、判断基準の状態（既定値／変更済み〔版〕）と、判断基準の編集への入口（満足度の編集画面へ）があり、変更後の閾値が一覧に出る（#359） |
| 単体: `tests/unit/frontend/entry-pages.test.tsx`（8 件） | 設備を選ぶまでカテゴリは無効で案内、設備の種別ごとの選べるカテゴリ（3 種別）、対象を変えて選べなくなるときはカテゴリと値を空にして案内（選ぶと消え、値は戻らない）、同じ種別なら残す、記憶したカテゴリが設備に合わないときは空、修正で以前の入力のカテゴリを残し、合わない種別へ変えると空にする（#360） |
| 単体: `tests/unit/shared/manual-entry.test.ts`（2 件） | 種別ごとのカテゴリの定義、手動入力のカテゴリが、いずれか 1 つの種別だけで選べる（#360） |
| 結合: `tests/integration/manual-entry-category-by-equipment.test.ts`（新規。12 件） | 合うカテゴリは保存できる（3 種別）、合わない組み合わせは 400（`category`）で拒否し保存しない（6 通り）、以前の入力は対象・カテゴリを変えない修正（値・備考）で保存でき、合わないカテゴリ・対象へ変える修正は 400、合う組み合わせへ変える修正は保存できる（#360） |
| E2E: `tests/e2e/UC-19-edit-criteria.ts`（8 件） | スライダーで調整して保存すると評価に反映される（範囲の目安・現在値・変更後・帯の連動）、キーボード（矢印・Home・End）、9 観点すべての編集に同じ部品がある、満足度の詳細から入り、スライダーで注意下限を 3.5 にすると総合満足度 3.9 が正常になる（#359）、権限がなければ無効、3 つの幅（1280・768・375px）でのレイアウト（はみ出し・潰れ・スライダーの高さ 44px 以上） |
| E2E: `tests/e2e/scenario-entry-category.ts`（新規。7 件） | 種別ごとの選べるカテゴリ、設備を選ぶまでカテゴリは選べない、対象を変えたときの空にする・案内・選び直して保存、各対象の合うカテゴリで保存、API が合わない組み合わせを 400 で拒否（3 通り）（#360） |

### 60.2 変更した既存のテスト

仕様の変更（承認済み）による。期待値を緩めたのではなく、「設備を選ぶ前にカテゴリを選べる」「ハウス・センサーに故障情報を入力できる」前提が、変わったための書き換え。**削除・スキップはしていない**。

| ファイル | 変更 |
| -------- | ---- |
| 単体: `entry-pages.test.tsx`（2 件） | 「カテゴリを選ぶと、その項目だけ表示」「自動取り込みの項目も手動入力のカテゴリで選べる」で、先に、ロボットを選んでから、カテゴリを選ぶ |
| 結合: `evaluation-affected.test.ts`・`manual-entry-deferred-evaluation.test.ts`・`federation-ngsi-ld-wiring.test.ts` | ロボットの故障情報を、ハウス・センサーへ移す修正・入力（今は 400）を、合う組み合わせ（ハウスの満足度情報・センサーの環境情報）に変えた。ロボットとハウスの評価の対象・件数の期待値は、そのまま。連携のテストの 2 件目は、入力の対象を、ハウスからロボットに変えた（送らない情報の確認は、そのまま） |
| E2E: `UC-07-input-missing-data.ts`（2 件） | 「環境情報（ハウスへの入力）」を「環境情報（環境センサーへの入力）」にした（ハウスに環境情報は入力できない）。「カテゴリを選ぶと、その項目だけを表示する」は、先にロボットを選ぶ |
| E2E 補助: `support/app.ts` | API で手動入力を作る補助（`addEntry`・`addEntryAs`）の、対象の設備の既定を、カテゴリで決める（環境情報はセンサー、満足度情報はハウス、そのほかはロボット） |

### 60.3 実測

手元（Windows。2026-11-17）:

- 単体・結合（`vitest run`。`--maxWorkers=3`）: 168 ファイル・3640 件のうち、**DynamoDB Local が必要な 10 ファイル（161 件。cognito-wiring・demo-data-cli・dynamodb-adapter・federation-item-size・job-lambda・job-lock-contract・lambda-production・migrate-*・repository-contract）が、接続先がなく失敗した**（この変更の前から。手元では実行できず、CI で確認する）。それ以外の 3477 件は成功（変更前は、手動入力のカテゴリの変更で、結合テスト 3 件が失敗し、上のとおり直した）
- frontend（`vitest run --project frontend`）: **38 ファイル・696 件が、すべて成功**（671 件から +25）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: 全件（902 件。新しい UC-19 の 8 件・シナリオ 7 件を足す前）を実行し、899 件が成功、**3 件が失敗した**（UC-07 の 2 件は、上のとおり、仕様の変更に伴う書き換え。UC-04「状態を変更する API を呼ばない」の 1 件は、定期の読み直し〔約 10 秒〕を 20 秒待つ確認が、時間切れになった）。UC-04 の 1 件は、**直後に、単独・既定の並列度で 7 回繰り返して、すべて成功し、再現しなかった**（並列度を 4 にすると、共有の状態の初期化が干渉して失敗するため、無効な繰り返し）。原因は未特定で、CI（`ci:full`）で複数回実行して確認する。UC-07 を直して、UC-04・UC-07 の 78 件が成功。新しい UC-19 の 8 件・シナリオ 7 件が成功。`--list` は 909 件（894 件から +15）
- 画面の CSP（`pnpm test:csp`）: 3 件が成功
- 負荷テスト（`pnpm test:stress`。空きポート）: 4 件が成功
- 変異テスト: カテゴリの検証（修正時の条件・ロボットのカテゴリの定義）、スライダー→数値の連動、変更後の帯の出し分け、「変更なし」の表示を、それぞれ壊すと、対応するテストが失敗することを確認した（元に戻した）
- **未確認**: 開発サイトでの表示、実機（スマートフォン）でのスライダーの操作、スモークテスト（手元で実行していない）

## 61. データ入力のスライダー（#361）・通知一覧の対象と設備の列（#362）・取り込み済みデータの 1 回の計測ごとの一覧（#363）・設定の登録・修正・割り当てのダイアログ（#364〜#366）（Issue #361〜#366。#261 の子）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-17 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。6 つの Issue は、ユーザーの指示で、1 つの PR にまとめた（#367 は、設計を先に進めるため、別にした）。

仕様（ユーザーの決定）:
- **#361**: 数値の項目は、数値の欄とスライダーを連動させ、範囲の目安・単位を示す（目安は、項目ごとの表〔仮の値。確定は #516〕。保存できる範囲は超えない）。満足度の 9 観点は、広い幅で 3 つずつ（3 列）、狭い幅で 1 列。
- **#362**: 通知一覧の「対象」をハウスにし、「設備」の列を足す（API の変更なし）。
- **#363**: 取り込み済みデータは、日時順（既定）で、1 回の計測（設備・計測日時・取得元〔手動入力は 1 回の入力〕）ごとに 1 行。API を足す（`GET /observations/measurements`。日時順だけ。計測単位のページ分割）。カテゴリ・値の順は、従来の項目ごと。取り込みのログから、取得したデータへのリンク。
- **#364〜#366**: ハウス・設備（メニュー名を改称）・ユーザー・ステータスコードの登録・修正と、閲覧の割り当てを、ダイアログで行う（共通の部品 `Modal`。背面を押しても閉じない）。閲覧の割り当ては、ユーザーの一覧の表から選ぶ。

### 61.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 単体: `tests/unit/frontend/modal.test.tsx`（新規。9 件） | ダイアログの名前（h2）・✕、最初の入力欄へのフォーカス（なければ ✕）、背面のスクロールの停止、Esc・✕で閉じてフォーカスを戻す、**開発ビルド（StrictMode）でも、開いたボタンへフォーカスを戻す**、背面を押しても閉じない、Tab の循環、Tab・Esc 以外のキーは何もしない、広い幅・識別子 |
| 単体: `tests/unit/frontend/equipment-page.test.tsx`・`users-page.test.tsx`・`status-codes-page.test.tsx`（4 + 2 + 3 件） | 題名・表の上の登録のボタン（表より前）・権限がなければ出さない・ダイアログの名前・キャンセル・Esc で閉じる・修正のダイアログ・保存で閉じて通知・一覧が空でも登録のボタンがある |
| 単体: `tests/unit/frontend/facility-access-panel.test.tsx`（3 件） | 閲覧の割り当てのダイアログの名前（ハウス名）、ユーザーの一覧の表（列・行・行ごとの選択）、✕・Esc・「閉じる」で閉じる、背面で閉じない、ハウスの割り当ての記録がなければ、どのユーザーも選ばれていない（#365） |
| 単体: `tests/unit/frontend/notifications-page.test.tsx`（2 件） | 対象（ハウス）・設備の列（ハウス・ロボット・センサー・取り込み失敗・設備の一覧にない設備の 5 通り）、親のハウスが一覧にない設備は、対象に親のハウスの ID（#362） |
| 単体: `tests/unit/frontend/entry-pages.test.tsx`（6 件） | 数値の項目のスライダー（範囲・目盛り・メタ）、スライダー→数値の欄の連動と保存で送る値、数値の欄→スライダー（全角・読めない値・「未入力」）、目安を超える値でスライダーの範囲が広がる（保存できる上限は超えない）、ステータスコード・満足度にスライダーがない、満足度の 3 列の枠（#361） |
| 単体: `tests/unit/frontend/observations-page.test.tsx`（7 件。新規の 6 件と、カードの確認を、項目ごと・計測ごとの 2 件に分けた 1 件） | 計測ごとの行（項目と値・カテゴリ・状態・testid）、計測ごと／項目ごとの案内、有効でない項目の状態・計測の状態の件数、同じ日時でも設備・取得元が違えば別の行・カテゴリを「・」でつなぐ・ステータスコードの名称、設備・項目が定義にないときは識別子のまま、条件の API への反映と次のページ（#363） |
| 単体: `tests/unit/frontend/ingestion-page.test.tsx`（1 件） | 取り込みのログから、取得したデータへのリンク（設備・自動取り込み・実行の日付〔日本時間〕。取得件数 0 は出さない。#363） |
| 単体: `tests/unit/frontend/entry-value-input.test.tsx`（新規。4 件） | 範囲の目安のない項目は数値の欄だけ、最小・上限のない項目は目安のまま、保存できる範囲（上限）の中に収める、空欄・読めない文字の読み上げ・全角の数字（#361） |
| 単体: `tests/unit/frontend/jst.test.ts`（新規。4 件） | 日本時間の日付・日時の変換（開始・終了・形式が不正・存在しない日付・日付をまたぐ。#363 の期間の指定で使う。日時の書式の実装を、分岐のないものに変えたことの確認） |
| 単体: `tests/unit/frontend/viewpoint-drawer.test.tsx`（1 件） | Tab 以外のキーは何もしない、ドロワーの外にフォーカスがあるときの Tab は、ドロワーの最初の要素へ（#357 のコードの確認の追加） |
| 単体: `tests/unit/backend/domain/measures.test.ts`（2 件） | 数値の項目・満足度の項目に、文字列の値（取り込みの不整合）があっても、集計に使わない（既存の機能の確認の追加） |
| 単体: `tests/unit/shared/entry-ranges.test.ts`（新規。29 件） | 手動入力できる数値の項目（満足度を除く）のすべてに範囲の目安があり、保存できる範囲に収まる。整数の項目の目盛りは整数（項目を足したときの漏れ・ずれの検出。#361） |
| 結合: `tests/integration/observation-measurements.test.ts`（新規。18 件） | 1 回の計測にまとめる（項目の定義の順・設備／日時／取得元／手動入力の入力ごとに別・論理削除・受信日時）、日時順（新しい順・古い順）、計測単位のページ分割（境界で割れない・同じ日時の計測はまとめて同じページ・読み取りの大きさを超える量・空・不正な指定は 400）、絞り込み（設備・ハウス・取得元・期間・カテゴリ・キーワードで全項目）、キーワードは期間必須、閲覧範囲、項目の定義にない項目の並び、ページの続きと利用者の期間の組み合わせ（新しい順・古い順）、全項目の取り直しで観測値が消えていた場合の扱い、1 回の読み取りの大きさを超える量（サービスの直接の呼び出し。閲覧範囲の指定なし）（#363） |
| 結合: `tests/integration/repository-contract.test.ts`（3 件 = 1 つのテスト × メモリ・ファイル・DynamoDB の 3 実装） | 期間の開始と終了が同じ日時なら、その日時の観測値だけを返す（両端を含む。計測単位の一覧が使う。#363） |
| E2E: `tests/e2e/scenario-dialogs.ts`（新規。10 件） | ダイアログの操作（開く・最初の入力欄・Esc・フォーカスの戻り・背面のスクロールの停止、背面を押しても閉じない・✕・キャンセル、Tab・Shift+Tab の循環、登録成功で閉じて通知、エラーでは閉じない、修正、ユーザー・ステータスコード）、3 つの幅（1280・768・375px）での収まり（#364〜#366） |
| E2E: `tests/e2e/scenario-entry-slider.ts`（新規。8 件） | スライダーと数値の欄の連動・矢印キー・保存した値、目安を超える値・保存できる上限、ステータスコード・満足度にスライダーがない、満足度の 3 列（1280px）・1 列（375px）、3 つの幅での数値の項目のレイアウト（#361） |
| E2E: `tests/e2e/UC-20-view-observations.ts`（2 件） | 1 回の計測として 1 行にまとめる（ロボット 3 項目・センサー 2 項目・手動入力 1 項目の例。項目ごとの一覧への切り替え）、キーワード・カテゴリで絞っても、計測の全項目を示す（#363） |
| E2E: `UC-22-manage-notifications.ts`（既存の拡張）・`UC-08-import-robot-data.ts`（同） | 通知の対象（ハウス）・設備の列の内容（#362）、取り込みのログから、取得したデータの一覧へ移る（#363） |

### 61.2 変更した既存のテスト

仕様の変更（承認済み）による。期待値を緩めたのではなく、操作の入口・表示の単位・名前が変わったための書き換え。**削除・スキップはしていない**（置き換えたものは、移した先を示す）。

| ファイル | 変更 |
| -------- | ---- |
| 単体: `equipment-page.test.tsx`・`users-page.test.tsx`・`status-codes-page.test.tsx`・`facility-access-panel.test.tsx` | 登録のフォームは、ボタンで開くダイアログの中。補助で、ボタンを押して開く。登録に成功すると、ダイアログは閉じるため、「登録後は、入力欄を空にする」は、「閉じて、開き直すと空」に変えた。取得間隔の登録のテストは、開き直して、親のハウスを選び直す。割り当てのテストは、見出し→ダイアログの名前に |
| 単体: `app-layout.test.tsx`・`app.test.tsx` | メニュー名「設備」→「ハウス・設備」 |
| 単体: `observations-page.test.tsx` | 従来のテスト（項目ごとの行・並べ替え・期間の必須・カード）は、並べ替え「カテゴリ」（期間つき）の、項目ごとの一覧の確認に移し、既定（日時順）のテストは、計測ごとの API・行（`measurement-row`）に変えた |
| 単体: `ingestion-page.test.tsx` | ログの表の列に、「取得したデータ」を足した |
| 単体: `notifications-page.test.tsx` | 列の見出しを、8 列（対象・設備）にした |
| 結合: `api.test.ts`・`role-access.test.ts` | ルート一覧の件数を 52 → 53 にした（`GET /observations/measurements` を足したため）。ルートの存在の確認を足した。ルートごとの認可の確認は、ルートの表から作るため、新しいルートの分（`api.test.ts` 2 件・`role-access.test.ts` 1 件）が、自動で増えた |
| E2E: `UC-05`・`UC-06`・`UC-07`・`UC-10`・`UC-22`・`scenario-criteria-change`・`scenario-manual-entry-sharing` | 通知の行を、「ハウス1」で絞っていた箇所を、メッセージ中の「（ハウス1）」にした（対象の列が、ハウス名になり、センサー・ロボットの行にも「ハウス1」が入るため）。UC-22 の見出しを 8 列にした |
| E2E: `UC-12`・`UC-14`・`UC-17`・`scenario-user-onboarding`・`scenario-configuration-changes`・`scenario-responsive-layout`・`stress-01`・`stress-04` | 登録のフォームは、ダイアログ（ボタンで開く補助を足した。すでに開いていれば何もしない）。権限のない利用者は、登録のボタンもフォームもない確認に。登録成功後の確認は、閉じて、開き直すと空に。メニュー名・見出しを「ハウス・設備」に。割り当ては、ダイアログ・表の確認に |
| E2E: `UC-20-view-observations.ts`・`UC-07`・`UC-08`・`UC-09`・`UC-11`・`UC-12`・`scenario-configuration-changes`・`scenario-manual-entry-sharing`・補助 `support/pages.ts` | 項目ごとの内容・件数を確認するテストは、項目ごとの一覧（並べ替え「カテゴリ」。補助 `itemListQuery`・`openObservationsPage`）で開く。日時順（既定）の確認は、計測ごとの行（`measurement-row`）・項目（`measurement-item`）に変えた（例: 1 回の手動入力の 4 項目は、4 行→ 1 行・4 項目）。UC-20 の既定の一覧・日時順の並べ替え・ページ分割・期間は、計測ごとの一覧で確認する |
| 負荷テスト: `stress-01`・`stress-02`・`stress-03` | 取り込み済みデータの一覧の行: 日時順（既定）は `measurement-row`、値・カテゴリの順は `observation-row`。設備・ステータスコード・ユーザーの登録は、ボタンで開くダイアログの操作を足した（期待値・許容時間は、緩めていない） |
| E2E: `UC-06`・`UC-07`・`UC-18`・`UC-24`・`support/entry.ts`・`stress-01〜03` | 項目の入力欄を、ラベルの部分一致（スライダーの名前にも項目名が入る）ではなく、テキストの欄（textbox）で取る |
| E2E: `UC-16-check-ingestion-status.ts` | ログの見出しに「取得したデータ」を足した |

### 61.3 実測

手元（Windows。2026-11-17）:

- 単体・結合（`vitest run`。`--maxWorkers=3`）: 173 ファイル・3743 件のうち、**DynamoDB Local が必要な 10 ファイル（162 件。cognito-wiring・demo-data-cli・dynamodb-adapter・federation-item-size・job-lambda・job-lock-contract・lambda-production・migrate-*・repository-contract）は、接続先がなく失敗した**（この変更の前から。CI で確認する）。新しい契約テスト（メモリ・ファイルの実装）は成功。`api.test.ts` の 1 件（ルートの件数）は、上のとおり直して成功
- frontend（`vitest run --project frontend`）: **41 ファイル・744 件が、すべて成功**（696 件から +48）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（空きポート 18787・15173）: 全件（929 件）を実行し、**928 件が成功、1 件が失敗**（UC-16 のログの見出しに「取得したデータ」が増えた期待値。直して成功）。ダイアログの E2E で、**開発ビルド（StrictMode）では、閉じたあとのフォーカスが、開いたボタンに戻らない不具合**（開く前の要素を、効果の中で控えていたため、1 回目の効果が移したフォーカスを控えていた）を見つけ、最初の描画で控えるように直した。単体テストにも、StrictMode の確認を足した。`--list` は 929 件（909 件から +20）
- **CI（`ci:full`）の最初の実行で、`unit-test` が、分岐のカバレッジ 94.65%（基準 95%）で失敗した**（テストは、DynamoDB を使うものを含め、3721 件が、すべて成功）。基準は、緩めず、新しいコードの分岐を減らす・テストを足すことで、直した: 防御的な分岐（実際には到達しない `undefined` の確認）を、型・データの持ち方（日時の枠・保存済みの判断基準・必須のキャンセル）で、なくす。日本時間の日時の書式を、分岐のない実装にする。通っていなかった分岐への、テストの追加（上の 61.1。CI と同じ全体の分岐の割合は、手元では、DynamoDB のコードが動かないため、測れず、前回の CI の値との差から、約 95.1% と推定した。**CI で確認する**）
- 画面の CSP（`pnpm test:csp`）: 3 件が成功
- **CI（`ci:full`）の `stress`（負荷テスト）が、通常は約 3 分のところ、20 分近くかかって失敗した**（`unit-test` の分岐カバレッジの修正後の、2 回目の実行）。負荷テストは、最初の PR の作成時に、最後の画面の変更を反映したあとの、通しの実行をしておらず、「4 件が成功」という以前の記載は、取り下げる。手元で、同じ構成（空きポート）で再現して、原因は 2 つだった。**(1) 負荷テストが、取り込み済みデータ・登録の画面の変更に合っていなかった**: 日時順（既定）の一覧は、行が `measurement-row`（#363）になったが、`observation-row` を待ち続け、操作ごとに 30 秒の待ちで、時間がかかった（計測は、失敗を NG として記録し、次へ進む）。設備・ステータスコード・ユーザーの登録は、ダイアログ（#364・#366）のため、ボタンで開く操作がなく、30 秒の待ちで失敗した。→ `stress-01〜03` を、新しい画面に合わせた（日時順は `measurement-row`、値・カテゴリの順は `observation-row`。登録は、ボタンで開いてから入力）。**(2) 実際の性能の問題**: 計測ごとの一覧 API（`GET /observations/measurements`）が、カテゴリ・取得元・キーワードで絞ると、約 60 万件で、7〜8 秒（許容は 3 秒）。絞り込んだ計測は、1 計測ごとに、全項目を、計測の日時の 1 点の期間で取り直す（1 ページ最大 20 回）が、ローカルの実装の、計測日時の順の索引の昇順の走査が、期間の指定にかかわらず、先頭（最も古い日時）から全件をたどっていたため。→ 索引を、期間の開始・終了で二分探索し、範囲の中だけをたどるようにした（`local/repositories/observation-repository.ts`。条件の判定は、従来のまま。DynamoDB の実装は、キーの範囲で読むため、影響なし）。**最初の修正は、日時を文字列の照合で探したため、ミリ秒のない日時（`...:00Z`）が、期間の境界（`...:00.000Z`）で除かれ、既存の単体テスト `performance-structures.test.ts`「ミリ秒のない計測日時の観測値が、期間の境界（同じ時刻）で、除かれない」が、CI で失敗した（手元では、関連する 2 ファイルだけを実行し、見落とした）。索引の並びは、ミリ秒の有無が混ざると、同じ秒の中で、日時の順と一致しないため、秒の単位（先頭 19 文字）で探す形に直した（範囲は、少し広く取れ、厳密な判定は、従来の条件の判定が行う）。**直したあとの UC-20 の応答は、0.06〜0.15 秒。手元（空きポート）で、負荷テストは **4 件が成功（NG 0。2.3 分）**。ただし、直前の実行では、同時接続 10 人の「値の昇順」の並べ替え（項目ごとの一覧。今回の変更の対象外）が、許容 3 秒を 0.01〜0.1 秒だけ超えた回があり（前回の記録は 0.9〜1.5 秒）、実行時の負荷で変わる境界の値である（再発すれば、別に調べる）
- 変異テスト: スライダー→数値の欄の連動・計測のまとめ（設備・日時・取得元）・カテゴリの検証は、#358〜#360 の PR で確認済み。今回は、ダイアログの開く前のフォーカスの控え方を戻すと、E2E が失敗することを確認した（直前の実行）
- **未確認**: 開発サイトでの表示、実機（スマートフォン）でのダイアログ・スライダーの操作、スモークテスト（手元で実行していない）、**取り込み済みデータの計測単位の一覧の、DynamoDB での動作**（`query` は、ポートの契約テストで、同じ日時の期間を確認する。DynamoDB の実装は、CI で確認する）

## 62. デモ用の HTTP ファイル配信（#344 の PR 1。ADR-0025）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-18 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。#344（モック・S3 のファイルサーバーの廃止）を、3 つの PR に分けた**最初の PR（追加のみ）**。MOCK・S3 のファイルソース・デモ用の定期生成は、残す（PR 3 で削除する）。

仕様（ADR-0025）:
- デモ用の HTTP 配信: 専用の Lambda に、認証なしの Function URL（開発サイトだけ）。`GET`・`HEAD` で、取り込み元ごとの `latest.json`（`/robot/latest.json`・`/environment-sensor/latest.json`）を、リクエストごとに、現在の時刻から作って返す（`Last-Modified` は現在の区間の開始）。`GET`・`HEAD` 以外は 405、定めたパス以外は 404。権限・環境変数なし
- `pnpm demo-data use-http-feed [--url URL]`・`seed --url` で、取り込み元の接続を HTTP（認証なし）にし、デモの設備にファイルのパス（`sourceFilePath`）を設定する（何度実行しても同じ）。`seed`・`SEED_MODE=DEMO`・E2E の設備は、ファイルパスを持たない（変えない）

### 62.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/demo-feed-http.test.ts`（新規。6 件） | ハンドラ: `GET` が各パスで合成データのファイルを返す（JSON・`Last-Modified` は区間の開始・キャッシュしない）、`HEAD` はヘッダーだけ（`GET` と同じヘッダー。メソッドの大文字・小文字を問わない）、同じ区間は同じ内容・区間が変わると最新の区間を含む内容と新しい `Last-Modified`、`GET`・`HEAD` 以外・メソッドなしは 405（`Allow`）、定めたパス以外・`..` を含むパス・パスなしは 404（内容を含めない）。取り込み: 手元の HTTP サーバーが、ハンドラを呼ぶだけの形で、`use-http-feed` と同じ処理（`applyDemoFeed`）で設定した、デモの設備の `sourceFilePath` ごとに、HTTP アダプタ（`HEAD`・`GET`）が読み、ロボット・環境センサーの観測値を保存する（4 区間 × 項目）／同じ区間のうちの 2 回目は増えない・接続テストが成功する |
| 結合: `tests/integration/demo-feed-connection.test.ts`（新規。16 件） | 接続先の URL の解析（https・http・ポート・ホストの小文字化・正しくない URL の 9 通り〔空・スキームなし・http・https 以外・パス・クエリ・フラグメント・認証情報・ユーザー名・ホストの空白〕・エラー文に URL を含めない）、設定の適用（取り込み元の接続を HTTP にし、ほかの設定を変えない／何度実行しても同じ・接続先の変更は反映／設備にあるファイルのパスは上書きしない／デモの設備がなければ、先に seed のエラーで、何も変えない） |
| 結合: `tests/integration/demo-data-cli.test.ts`（既存のファイルに 9 件。DynamoDB Local が必要） | `use-http-feed`: seed のあとに接続を HTTP にする・何度実行しても同じ・接続先を出力しない／seed の設備（ファイルのパスを持たない。以前に投入したものも同じ）に設定する・環境変数 `DEMO_FEED_URL`／`seed --url` で、投入のあとに同じ設定をする／URL がない・`--url` の値がない・正しくない URL（4 通り）は、何も変えずエラー／デモの設備がなければ先に seed のエラー・`seed` の URL が正しくなければ投入しない／本番サイト（`SFM_ENVIRONMENT=production`）では実行しない |
| IaC: `infra/test/evaluation-stack.test.ts`（既存のファイルに 4 件） | デモ用の HTTP 配信: 関数（Node.js 24・ARM・256 MB・短いタイムアウト・環境変数なし）、IAM は基本の実行ロールだけ（追加の権限なし）、Function URL は認証なしでこの関数だけに向き、呼び出しの許可もこの関数だけ、出力 `DemoFeedUrl`（値はテンプレートに書かない） |

### 62.2 変更した既存のテスト

仕様の変更（承認済み）による。期待値を緩めたのではなく、スタックの構成が増えたための更新。**削除・スキップはしていない**。

| ファイル | 変更 |
| -------- | ---- |
| IaC: `infra/test/evaluation-stack.test.ts`「ログは、すべてのロググループで、30 日で自動削除し…」 | ロググループの数を 4 → 5 にした（デモ用の HTTP 配信の関数のロググループを足したため）。保持期間 30 日・スタックと一緒に削除、の確認は、そのまま（新しいロググループも満たす） |
| IaC: `infra/test/apps.test.ts`「本番サイトは、合成データを生成する Lambda・ルールを作らない…」 | 出力 `DemoFeedUrl` が、開発サイトにあり、本番サイトにないことの確認を足した（既存の確認は、そのまま） |

### 62.3 実測

手元（Windows。2026-11-18）:

- 単体・結合・フロントエンド・IaC（`vitest run --maxWorkers=3`）: 175 ファイル・3778 件のうち、**DynamoDB Local が必要な 10 ファイルの 171 件は、実行できず失敗**（この変更の前の 162 件に、今回足した `demo-data-cli.test.ts` の 9 件を加えた数。**CI で確認する**）。それ以外は、すべて成功。新しい 2 ファイル（22 件）・IaC（6 ファイル・113 件）は、成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E・負荷テスト: 実行していない（この PR は、E2E・負荷テストが使う画面・API・設定〔`SEED_MODE=NONE`〕を変えない）。CI（`ci:full`）で確認する
- **未確認**: 実際の Function URL が、`HEAD` に `Last-Modified` つきで応答すること（手元の HTTP サーバーと、ハンドラの直接の呼び出しでは確認済み）、開発サイトでのデモの取り込み（`use-http-feed` のあとの、SC-11 の接続テスト・即時取得）、`demo-data-cli.test.ts` の 9 件（DynamoDB Local）、Function URL の費用への影響（実測）

## 63. 取り込みの結合テストを、HTTP のテスト用ファイルサーバーに置き換える（#344 の PR 2a。ADR-0025）で追加・変更したテスト

この章は、1.2 節の件数に含めている（2026-11-18 の実測）。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。#344 の **PR 2a**: 取り込みの結合テストが使うファイルサーバーを、モック（接続方式 MOCK。ディレクトリ）から、HTTP のテスト用サーバーに置き換える。E2E・負荷テストは PR 2b、MOCK 自体の削除は PR 3。MOCK 専用の観点のテストは、MOCK のまま残す。

仕様（承認済み）:
- HTTP のアダプタは、設備ごとの `sourceFilePath`（**1 設備 = 1 ファイル**）へ `HEAD`・`GET` する（ADR-0023）。そのため、「1 つの取り込み元に複数のファイル」を前提にしていたテストは、**同じパスの上書き**・**別の設備の追加**に言い換える。「ファイル N 件」は「ファイルを持つ設備 N 件」の意味になる
- 停止は、テスト用サーバーが接続を切る（`files.faults.set({ mode: 'DOWN' })`）。復旧・遅延・拒否も、同じ指定
- テストの期待値を、通すためだけに緩めていない。削除・スキップはしていない（期待値の数・テストの数は、減っていない）

### 63.1 追加したテスト

| 層・ファイル | 追加した内容（件数） |
| ------------ | -------------------- |
| 結合: `tests/integration/http-test-files.test.ts`（新規。9 件） | テスト用サーバー: `GET`（内容）・`HEAD`（大きさ・更新日時。指定がなければ置いた時刻）・リクエストの記録、404・消したファイル・`Last-Modified` なし・`reset`、停止（接続を切る。復旧で使える）・拒否（503）・遅延。準備: 取り込み元の接続をテスト用サーバー（HTTP・認証なし）にする、`placeFile`・`placeFixture` が設備の `sourceFilePath` を設定して取り込みが成功する、同じパスの置き直し（上書き）・更新日時の指定・`asName`、同じ設備に別の名前のファイルはエラー（別の設備なら置ける）、`assignPath`（ファイルなしの取り込みは成功。0 件）、設備がない・内部のアドレスを許可していないコンテキストはエラー |
| 結合: `tests/integration/ingestion.test.ts`（既存のファイルに 4 件） | 設備のファイルのパスを修正すると、新しいパスのファイルは別のファイルとして読むが、同じ値の観測値は保存しない（D-08。言い換えた「同じパスの置き直し」の観点を補う）。削除済みの設備の識別子の分類 3 件を、HTTP で成り立つ形で（別の設備のファイルの中に、削除済みの設備の識別子のレコードがある）: 「削除済みの設備」として別に数え、ログを増やさない（D-28・D-48）／登録のない識別子の棄却と、削除済みの設備を、同じ実行で別に数える／設備の記録が残っていなくても、削除済みの一覧で判定する（#229） |

### 63.2 変更した既存のテスト

仕様の変更（承認済み）による。**期待値は、特記したものを除き、変えていない**（準備の置き方を HTTP に変えただけ）。削除・スキップなし。

| ファイル | 変更 |
| -------- | ---- |
| `ingestion.test.ts` | 39 件のうち、31 件は、準備を HTTP（`withHttpFiles`・`await files.placeFixture/placeFile`・`files.faults`）に変えただけ。3 件はスタブのファイル取得で、変更なし |
| `ingestion.test.ts`「名前が違えば、内容が同じファイルも、読む…」→「同じパスのファイルは、内容が同じなら、再び取り込まない…」 | 別名コピーは、HTTP では成り立たない（1 設備 = 1 ファイル）ため、同じパスへの同じ内容の置き直しに言い換えた。**期待値の変更: `copied` を `{ filesProcessed: 1, recordCount: 0 }` → `{ filesProcessed: 0, recordCount: 0 }`**（取り込み済みの判定は、パスと内容のハッシュ。同じパスの同じ内容は、読み飛ばす）。「別のファイルでも、同じ値は保存しない」観点は、63.1 の追加テストで補った |
| `ingestion.test.ts`「形式違いのファイルは、…他のファイルの取り込みを継続する」 | 正常なファイルを ROBOT-T1、形式違いのファイルを別の設備（ROBOT-T2）に置いた。期待値は変更なし |
| `ingestion.test.ts`「未来の許容（既定。受信の 5 分先まで有効。D-13）」 | 2 つのファイルを、別の設備（SENSOR-T1・SENSOR-T2）に置いた。期待値は変更なし |
| `ingestion.test.ts`（HTTP で変わった点） | `sourceFileId` が、ファイル名から、設備のファイルパス（`/robot/robot-sample-001.json`）になった。接続テストの停止時の文言が、`接続できませんでした（ファイルサーバーに接続できません）。接続先と認証情報の設定を確認してください`（HTTP は、理由つき）になり、**期待を、含まない・含む、から、この文言との一致に変えた**（あわせて、接続先・ポート・ファイルパスを含めないことを確認）。停止の再試行・通知の抑制・取り込み元ごとの独立・二重実行の防止・スケジューラの 2 件は、ファイル（または設備のパス）を置く前提を足した（HTTP は、ファイルパスを持つ設備だけが対象のため）。「取り込み設定の保存がなければ既定の取り込み元を返す」は、HTTP 接続を保存しない `withEquipment()` のまま |
| `ingestion.test.ts`（MOCK のまま） | 削除済みの設備のデータの扱い 3 件（削除した設備の識別子のデータ・登録のない識別子の棄却と削除済みの設備の区別・設備の記録が残っていなくても削除済みの一覧で判定）は、MOCK 専用として残した（HTTP 版は 63.1）。**PR 3 で、MOCK とともに削除する** |
| `ingestion-reliability.test.ts` | 26 件のうち 10 件は、準備を HTTP に変えただけ（形式違いの通知・停止の検知・構造の変更・日時の解釈）。設備ごとの基準 8 件のうち 7 件は、パスを持たない設備は自動取り込みの対象でない（#202）ため、`receive()` が、既定でファイルパスを設定する（ファイルは置かない）ようにした。期待値は変更なし。パスなし＝通知なしの 1 件は、`hasFilePath: false`。スタブのファイル取得の 7 件・ファイルを使わない 1 件は、変更なし |
| `ingestion-update-in-place.test.ts` | 13 件すべて。`utimesSync` を、`modifiedAt`（更新日時は整数秒。1 秒未満の端数は、テストの時計を進めて再現）に変えた。500 ms・1000 ms・1001 ms・未来の境界の期待値は、変更なし（経過時間を、一時的に出力して確認した）。「同じファイルが 2 周期続けて回されたとき」は、周期ごとに時計を 1 秒進め、同じ内容を新しい更新日時で置き直した |
| `management-api.test.ts` | 取り込み設定・状況（UC-15・UC-16）のうち、ファイルを置くテスト。準備を HTTP に変えた。取り込みログの 2 テストは、`placeNewRobotData`・`placeNewSensorData` が、名前を変えずに、固定名のファイルを内容だけ変えて上書きする形（期待値の数値は、変更なし）。「エラー文・ログに内部情報を含めない」の 2 テストは、ディレクトリのパスを含めない、から、接続先（`127.0.0.1`）・ポート番号・ファイルパスを含めない、に言い換えた。`PUT /ingestion/settings` 系（MOCK の接続を入力にするもの）は、変更なし |
| `evaluation-notification.test.ts` | 2 か所。通知の一覧・既読の組み立てと、「ジョブを識別子から起動できる」は、ファイルを置いて、設備を取り込みの対象にした（後者は、センサーのファイルも置いた）。期待値は変更なし |
| `federation-item-size.test.ts` | 取り込みの 1 件。**期待値の変更: `targetRef` を `environment-sensor#big.json#part-N-of-3` → `environment-sensor#/environment-sensor/big.json#part-N-of-3`**（HTTP のファイル識別子は、設備のファイルパス）。件数・記録数は変更なし |
| `api.test.ts` | ヘルスチェック 1 件を、HTTP のテスト用サーバーの停止（`files.faults`）に変えた（期待値は変更なし）。`/dev/mocks/file-server` を使う 1 件は、MOCK 専用として残した（PR 3 で扱う） |

### 63.3 実測

手元（Windows。2026-11-18）:

- 単体・結合・フロントエンド・IaC（`vitest run --maxWorkers=3`）: 176 ファイル・3791 件のうち、**DynamoDB Local が必要な 10 ファイルの 171 件は、実行できず失敗**（元の 162 件に、PR 1 で足した `demo-data-cli.test.ts` の 9 件を加えた数。**CI で確認する**）。それ以外は、すべて成功（3618 件）。`vitest list` は 3789 件
- 変更したファイルごと: `ingestion` 43・`ingestion-reliability` 26・`ingestion-update-in-place` 13・`management-api` 162・`evaluation-notification` 69・`api` 150 が成功。`federation-item-size` は、DynamoDB を使う 1 件だけ失敗（元から）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 期待値の行（`expect(`）の数・テストの数は、変更の前後で減っていない（`ingestion` は 92 → 104・39 → 43、`management-api` は 281 → 285）。`skip`・`only`・`todo` はない
- E2E・負荷テスト: 実行していない（この PR は、E2E・負荷テストを変えない。PR 2b）。CI（`ci:full`）で確認する
- **未確認**: `federation-item-size.test.ts` の DynamoDB を使う 1 件（元から、手元では実行できない）、CI での全件

## 64. E2E・負荷テストを、HTTP のテスト用ファイルサーバーに置き換える（#344 の PR 2b。ADR-0025）で変更したテスト

この章は、1.2 節の件数に含めている（件数は変えない。2026-11-18 の実測）。#344 の **PR 2b**: E2E・負荷テストが使うファイルサーバーを、モック（接続方式 MOCK。ディレクトリ）から、HTTP のテスト用サーバーに置き換える。結合テストは PR 2a（63 章）、MOCK 自体の削除は PR 3。**テストの追加・削除はない**（E2E は 929 件、負荷テストは 4 件のまま）。

仕様（承認済み）:
- HTTP のアダプタは、設備ごとの `sourceFilePath`（**1 設備 = 1 ファイル**）へ `HEAD`・`GET` する（ADR-0023）。そのため、「1 つの取り込み元に複数のファイル」を前提にしていたテストは、**同じパスの上書き**・**別の設備の追加**・**設備のファイルのパスの付け替え**に言い換える。「ファイル N 件」は「ファイルを持つ設備 N 件」の意味になる
- E2E の補助（`tests/e2e/support/http-files.ts`）: テストのプロセスの中の HTTP サーバー（`tests/support/http-file-server.ts`）に、バックエンド（別のプロセス）が接続する。`prepare`（`/dev/reset`）は取り込み元の接続を MOCK に戻すため、補助が、必要になった時点で、サーバーを空にし、接続を HTTP にする。`placeFile`・`placeFixture` は、API で設備のファイルのパスを設定してから、ファイルを置く（同じ設備に別の名前はエラー。`reassign` で付け替え、`equipmentId` で別の設備）。停止（`setFileServerMode`）は、サーバーが接続を切る。**停止などを指定したとき、ファイルのパスを持たないロボット・センサーに、仮のパス（設備ごとに一意）を割り当てる**（HTTP は、ファイルのパスを持つ設備だけが取得の対象のため。モックは、取り込み元の全体が止まった）
- 負荷テストの補助（`tests/stress/support/http-files.ts`）: 同様に、HTTP のテスト用サーバーを使う。シードの設備（ロボット・センサー）は、ファイルのパスを設定して、設備ごとに 1 ファイルを置く。大量の取り込みは、**専用のハウスに、設備を追加**して、設備ごとに 1 ファイルを置き、テストの終わりに、ハウスごと削除する

### 64.1 変更した既存のテスト

仕様の変更（承認済み）による。**期待値は、特記したものを除き、変えていない**（準備の置き方を HTTP に変えただけ）。削除・スキップなし。

| ファイル | 変更 |
| -------- | ---- |
| E2E: `UC-05`・`UC-08`・`UC-09`・`UC-10`・`UC-11`・`UC-12`・`UC-15`（取り込み設定）・`UC-16`・`UC-17`・`UC-24`・`scenario-scheduled-ingestion`・`scenario-outage-recovery`・`scenario-configuration-changes`・補助 `support/notifications.ts` | ファイルを置く操作（`placeFile`・`placeFixture`）と、ファイルサーバーの停止・復旧（`setMock('file-server')`）を、HTTP のテスト用サーバーの補助（`await placeFile(request, ...)`・`setFileServerMode`）に変えた。UC-19・UC-22・UC-23 は、補助（`notifications.ts`）の変更を受けるが、テストの変更はない |
| E2E: 同じ設備に複数のファイルを置いていたテスト（`UC-08` 9 件・`UC-09` 6 件・`UC-10` 2 件・`UC-12` 2 件・`UC-16` 1 群・`scenario-scheduled-ingestion` 1 件） | **同じパスの上書き**（取得間隔・追加のデータ・評価の更新など。置き直した内容が、新しい版として取り込まれる）、**別の設備を追加**（形式違い + 正常・識別子の対応づけ・記録がない JSON + 空のファイル・新しいファイルだけを取り込む。ロボット・センサーを 1 台追加して、そちらにファイルを置く。ファイルの中の識別子は、その設備の識別子に合わせる）、**設備のファイルのパスの付け替え**（`reassign`。「名前を変えた同じ内容のファイルは、別のファイルとして読むが、同じ値は保存しない」）に言い換えた。テストの意図は、変えていない |
| E2E: `UC-16` の `placeNewData`・`enqueueNewData` | 毎回、別の名前のファイルを置いていたのを、固定名のファイルを、内容（値）だけ変えて、置き直す形にした（連携キューを積むために、新しいデータにする意図は同じ） |
| E2E: ファイルサーバーの停止のテスト（`UC-05`・`UC-08`・`UC-09`・`UC-15`・`UC-16`・`UC-24`・`scenario-outage-recovery`・`support/notifications.ts` の補助 ほか） | 停止を指定すると、ファイルのパスを持たない設備に、仮のパスが割り当てられ、停止が効く（補助で一括。個々のテストの期待値は、変更なし）。`UC-09` の 3 件は、停止の前に、ファイルを置く形にした |
| **E2E: `UC-15`（接続テスト・停止時）** | **期待値の変更: `接続できませんでした。接続先と認証情報の設定を確認してください` → `接続できませんでした（ファイルサーバーに接続できません）。接続先と認証情報の設定を確認してください`**（HTTP の停止は、理由がわかる失敗として、理由が括弧書きで付く）。あわせて、内部情報の確認を、ディレクトリのパスから、接続先（`127.0.0.1`）・ファイルパスを含めないことに変えた |
| **E2E: `UC-12`「データ上の識別子を修正すると…」** | **期待値の変更: 古い識別子のファイルのログの結果 `一部成功` → `失敗`**（HTTP は、ログが設備ごと。古い識別子のファイルは、2 つ目のロボットのファイルとして読むが、どの設備にも対応づかず、有効な記録が 1 件もないため）。取得 1・取り込み 0・読み取れなかった 1 は、変更なし |
| **E2E: `scenario-configuration-changes`（変更履歴）** | **期待値の変更: 設備の変更履歴 2 件 → 3 件**（準備のファイルを置く操作が、API で設備のファイルのパスを設定するため、「編集」が 1 件多い。順序: 削除・編集・編集） |
| E2E: `UC-15`（二重実行の防止） | モックの遅延（1.5 秒）を、HTTP のテスト用サーバーの遅延（`setFileServerMode('SLOW', 1500)`）に変えた。期待値は変更なし |
| E2E（MOCK のまま） | `UC-08` の「応答が遅くても（60 秒の遅延）、時計を進めて待たずに、取り込める」と、`UC-15` の「取り込み元の場所（ディレクトリ）がなくても、内部情報を含めずに、接続できない旨を表示する」は、MOCK 専用（HTTP の応答の待ちは 10 秒で時間切れ。ディレクトリは、HTTP にない）のため、MOCK のまま残し、直前にコメントを足した。**PR 3 で、MOCK とともに削除する** |
| 負荷: `stress-01`（単独利用）・`support/files.ts`・`support/http-files.ts`（新規） | 取り込みのファイルを、設備ごとに 1 ファイル（シードのロボット 4 台・センサー 4 台。「ファイル 4 件」。以前は同じ機体のファイル 5 本）に、停止の再現を、サーバー側の切り替えに変えた。接続テストは、ファイルを置いたあとに行う。計測の期待値・許容時間は、変更なし |
| **負荷: `stress-03`（取り込みの大量実行）・`support/scale.ts`** | **規模の変更: 取り込み元ごとに 150 ファイル（各 144 記録）→ 専用のハウスに追加した、ロボット 20 台・センサー 10 台（設備ごとに 1 ファイル。ロボット各 1080 記録・センサー各 2160 記録。取り込み元ごとに、約 21,600 記録で、以前と同じ）。形式違いは、5 → 2 ファイル**。承認した案は、設備 150 台（ロボット 100・センサー 50）だったが、設備を API で追加するたびに評価の更新が走り、大量のデータの状態では 1 台あたり数秒で、件数が増えるほど遅くなり、1 リクエストが 30 秒を超えたため、台数を現実的な規模に抑え、記録の総数を保った。追加した設備は、テストの終わりに（失敗したときも）ハウスごと削除する。許容時間は、変更なし |
| 設定: `playwright.stress.config.ts` | 負荷テストのバックエンドが、テスト用のファイルサーバー（127.0.0.1）に接続できるよう、`HTTP_FILE_SOURCE_ALLOW_PRIVATE=true` を足した（E2E の設定と同じ） |

### 64.2 実測

手元（Windows。2026-11-18。空きポート 18787・15173。実行後に、ポート設定は戻した）:

- E2E（変更した 12 ファイル・230 件）: 初回 187 件成功・43 件失敗（失敗の原因: ファイルを置く前の停止・同じ設備への複数ファイル・文言・変更履歴の件数）→ 直して再実行し、228 件成功・2 件失敗（`scenario-scheduled-ingestion` のあとのファイル名・`UC-12` のログの結果）→ 直して、該当の 2 件が成功
- E2E（停止などを使う 11 ファイル。UC-19・UC-22・UC-23 を含む）: 仮のパスを設備ごとに一意にしたあとの再実行で、**296 件がすべて成功**（仮のパスが同じ種別で重複して、UC-22 の 2 件が 409 で失敗したため、直した）。`UC-11`・`UC-12`・`UC-17`・`scenario-scheduled-ingestion`・`scenario-configuration-changes` は、仮のパスの変更より前に、成功を確認した（停止を使わないため、仮のパスの影響はない）
- 負荷テスト（`pnpm test:stress`）: **4 件が成功（NG 0。2.6 分）**。stress-03 は、即時取得 ロボット 2.1 秒・センサー 1.6 秒、定期取り込み（JB-01）3.8 秒（許容 10 秒）。なお、設備を API で 150 台追加する案での実行は、設備の追加が 30 秒を超えて失敗した（上の規模の変更）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: CI（`ci:full`）での E2E の全件（929 件）・負荷テスト。手元の負荷テストは、実行環境の負荷で、許容時間の境界の操作が、許容を超えることがある（これまでも同様）

## 65. ファイルサーバーのモックの S3・デモ用の S3 に置く Lambda の廃止（#344 の PR 3a。ADR-0025）に伴う、テストの削除・変更

この章は、1.2 節の件数に反映している（単体・結合: 3789 件 → 3745 件〔−44 件〕。2026-11-18 の実測）。#344 の **PR 3a**: S3 のバケット・S3 に置くデモ用 Lambda・EventBridge のルール・S3 のファイルソース・バケットを空にする処理・設定 `FILE_SERVER_S3_BUCKET`・依存 `@aws-sdk/client-s3` を削除した。デモの取り込みは、PR 1 以降、HTTP の配信で動く（開発サイトで確認済み）。**削除したテストは、削除した機能を対象にしたもの**で、対象の機能が、なくなったため（理由を、下の表に示す）。期待値を、通すためだけに緩めたものはない。ディレクトリのモック（接続方式 MOCK）は、PR 3b で削除する。

### 65.1 削除したテスト（−44 件）

| ファイル | 削除した内容（件数） | 理由 |
| -------- | -------------------- | ---- |
| `tests/integration/s3-file-source.test.ts`（ファイルごと削除。20 件）・`tests/integration/s3-ingestion.test.ts`（3 件）・`tests/unit/backend/infrastructure/clear-bucket.test.ts`（5 件）・補助 `tests/support/fake-s3.ts` | S3 のファイルソース（一覧・取得・接続テスト・FileSourcePort の契約）、S3 経由の取り込み、バケットを空にする処理 | 対象（`infrastructure/s3/`）を削除した。HTTP のファイルソースは、`http-file-source*.test.ts`・契約テストで、同じ観点（一覧・取得・接続テスト・契約）が検証されている |
| `tests/integration/demo-feed.test.ts`（6 件を削除。生成の規則の 3 件は残す） | S3 に置くデモ用 Lambda のハンドラ（置く場所・上書き・バケット未指定のエラー）、置いたファイルの取り込み（JB-01）3 件 | 対象（`demo-feed-lambda.ts`）を削除した。配信（HTTP のハンドラ）と、取り込みの通しは、`demo-feed-http.test.ts` が検証している。**S3 版の「次の区間で、ファイルが上書きされたら、新しい区間の観測値だけを取り込む」は、HTTP 版として `demo-feed-http.test.ts` に移した（+1 件）** |
| `tests/unit/backend/runtime/config.test.ts`（2 件） | `FILE_SERVER_S3_BUCKET`（既定は未指定・指定・空は設定エラー） | 設定を削除した |
| `tests/integration/demo-data-cli.test.ts`（3 件を削除。DynamoDB Local が必要） | `reset` の S3 のファイルの削除に関する 3 件（バケットを指定しない場合は DynamoDB だけを消す・S3 の削除に失敗したら DynamoDB を消さない・S3 のエラーを名前だけ出力） | `reset` の S3 の処理を削除した。**「AWS のエラーは、名前だけを出力する（アカウント ID・ARN・接続先を出力しない）」は、到達できない接続先の DynamoDB で `reset` を失敗させる形に書き直し（+1 件。DynamoDB Local を使わず、手元で実行できる）**。`reset` の他のテスト（件数だけ示す・`--yes` で消す・ユーザーなどを残す・投入し直せる）は、S3 の期待を外して残した |
| `infra/test/evaluation-stack.test.ts`（−7 件） | ファイルサーバーのモックの S3（バケットの公開・暗号化・保持期間・ライフサイクル、API・ジョブの読み取りの権限、環境変数、出力）、S3 に置く Lambda（関数・IAM・EventBridge のルール・出力）の 8 件を削除し、**「ファイルサーバーのモックの S3 のバケット・S3 に置く Lambda・EventBridge のデモ用のルール・それらの出力は、ない。API・ジョブの Lambda に、S3 の権限・環境変数はない」の 1 件を追加** | 対象のリソースを削除した。削除の確認を、追加した |

### 65.2 変更した既存のテスト

仕様の変更（承認済み。リソースの削除）による。**期待値の緩和ではない**。

| ファイル | 変更 |
| -------- | ---- |
| `infra/test/evaluation-stack.test.ts` | 画面のバケット: 中身ごと削除するカスタムリソースの数 2 → 1（ファイルサーバーのモックのバケットが、なくなった）。ロググループの数 5 → 4（S3 に置くデモ用 Lambda のロググループが、なくなった。保持期間 30 日・削除の確認は、そのまま）。ジョブの Lambda の IAM: 許可する操作から S3 の読み取り（`s3:ListBucket`・`s3:GetObject`）を除き、文の数 5 → 3 |
| `infra/test/apps.test.ts` | 出力 `DemoFeedFunctionName`・`FileServerBucketName` は、開発サイト・本番サイトの、どちらにもない（以前は、開発サイトに `DemoFeedFunctionName`、どちらにも `FileServerBucketName`） |
| `infra/test/bundle-lambda.test.ts` | バンドルの対象のデモ用ハンドラを、`demo-feed-lambda.ts`（削除）から、`demo-feed-http-lambda.ts` に変えた（3 つの入口が、別のまとめになる確認は、同じ） |

### 65.3 実測

手元（Windows。2026-11-18）:

- 単体・結合・フロントエンド・IaC（`vitest run --maxWorkers=3`）: DynamoDB Local が必要な 10 ファイルが、実行できず失敗（元から。**CI で確認する**）。それ以外は、すべて成功。IaC は 6 ファイル・106 件が成功。`vitest list` は 3745 件（−44 件）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E・負荷テスト: 実行していない（この PR は、E2E・負荷テストが使う画面・API・設定を変えない。S3 の経路は、PR 2a・2b で、使わなくなっている）。CI（`ci:full`）で確認する
- **未確認**: AWS の実環境での、リソースの削除（デプロイ）。開発サイトの更新（「Deploy development」）のあとに、運用者が確認する（下の PR の手順）

## 66. ファイルサーバーのモック（接続方式 MOCK）の廃止（#344 の PR 3b。ADR-0025）に伴う、テストの削除・変更・追加

この章は、1.2 節の件数に反映している（単体・結合: 3745 件 → 3752 件〔+7 件〕、E2E: 929 件 → 928 件〔−1 件〕、frontend の単体: 744 件 → 749 件〔+5 件〕。2026-11-18 の実測）。#344 の **PR 3b**: 接続方式 MOCK（ディレクトリのモック）・開発用 API `/dev/mocks/file-server`・環境変数 `FILE_SERVER_DIR`・画面の「接続方式」の選択を削除した。取り込み元の接続は HTTP だけで、**未設定が既定**（保存済みの `{ type: 'MOCK' }` は、読み込むときに未設定として読み替える）。自動取り込み・即時取得の対象は、ファイルのパスを持つ設備だけ。ローカルでデモ用の配信を起動する `pnpm dev:demo-feed` を追加した。**削除したテストは、削除した機能（MOCK・ディレクトリのモック）を対象にしたもの**で、期待値を、通すためだけに緩めたものはない。

### 66.1 削除したテスト

| ファイル | 削除した内容 | 理由 |
| -------- | ------------ | ---- |
| `tests/integration/file-source-contract.test.ts`（ファイルごと） | ディレクトリのモック（`mock-file-server.ts`）の FileSourcePort の契約 | 対象を削除した。HTTP のファイルソースは、`http-file-source-contract.test.ts` が、同じ契約（共通の `tests/support/file-source-contract.ts`）を検証している |
| `tests/unit/backend/infrastructure/adapters.test.ts`（6 件） | 「ファイルサーバーのモック」: 更新日時・名前順の一覧、ディレクトリがない場合、読み取り、ルートの外へ出られない、停止（DOWN）、遅延（SLOW） | 対象（`mock-file-server.ts`）を削除した |
| `tests/unit/backend/application/routing-file-source.test.ts`（3 件） | 接続方式 MOCK の取り込み元を、これまでのファイルソースへ渡す 3 件（テスト・一覧・取得／設定にない取り込み元／ファイルパスを使わない一覧） | MOCK の振る舞いを削除した。**未設定の取り込み元の振る舞いは、下の「追加」で検証する** |
| `tests/unit/shared/file-server-connection.test.ts`（1 件） | 接続設定 MOCK の「type だけで有効」 | MOCK を廃止した。「MOCK は不正」を、下の「書き直し」で検証する |
| `tests/integration/ingestion-per-equipment.test.ts`（4 件） | 接続方式 MOCK の 3 件（どれかの間隔が来たらファイル全体を取り込む／間隔がすべて長ければ最短の間隔まで／設備がない種別を既定の間隔で動かす）、設備が 1 つもない取り込み元の、取り込み元ごとの最終の開始日時 | MOCK 専用。設備（ファイルのパス）を持たない取り込み元は、定期の取り込みで動かさなくなった。**動かさないことは、既存の「ファイルパスのない設備・削除済みの設備は、取り込まない」が検証している** |
| `tests/integration/ingestion.test.ts`（3 件） | 「MOCK 専用」の、削除済みの設備の扱い 3 件 | MOCK 専用。HTTP 版が、同じファイルにある |
| `tests/integration/http-file-source.test.ts`（1 件） | 「MOCK に戻せる」 | 画面・API で、未設定（MOCK）に戻す手段がなくなった |
| `tests/e2e/UC-08-import-robot-data.ts`（1 件） | モックの遅延（SLOW。60 秒）を、時計を進めて待つテスト | 時計を進めるモックの遅延は、MOCK 専用。HTTP の応答の待ちは、10 秒で時間切れになる（HTTP の SLOW・時間切れは、結合テストで検証している） |

### 66.2 変更した既存のテスト

仕様の変更（承認済み。ADR-0025）による。**期待値の緩和ではない**。

| ファイル | 変更前 → 変更後（理由） |
| -------- | ----------------------- |
| `tests/unit/shared/file-server-connection.test.ts` | 「connection がない既存の設定は、MOCK として読める」: `connection` が `{ type: 'MOCK' }` → `undefined`（省略可・未設定が既定）。`describeConnectionTarget({ type: 'MOCK' })` が undefined → 引数が `undefined` のとき undefined。`parse({ type: 'MOCK' })` の成功 → 失敗（MOCK は不正） |
| `tests/unit/backend/application/auto-target.test.ts` | 設備の例を、HTTP とファイルパスの有無で組み直した。「モック・S3 は、ファイルパスなしでも対象」→「ファイルパスがなければ対象でない」（対象は、ファイルパスを持つ設備だけ）。「無効」「種別違い」「ハウス」の、対象でない（false）の期待は、変えず、設備にファイルパスを付けた（ファイルパスがなくても false になるため、その理由で false であることを確かめる） |
| `tests/unit/backend/runtime/config.test.ts`・`runtime.test.ts` | `FILE_SERVER_DIR`（`fileServerDirectory`）の指定と期待を外した（設定を削除した） |
| `tests/unit/frontend/ingestion-connection.test.tsx` | 「接続方式」を選ぶ操作を除いた（選択を廃止）。「接続設定の入力は、読み取り専用になる」: 接続方式の select の確認を、プロトコル・認証方式の select（無効）とホスト・ポート（読み取り専用）に移した（観点は広がった）。「認証が不要（モック・認証なし）」→「認証が不要（接続が未設定・認証なし）」（期待は同じ） |
| `tests/integration/http-file-source.test.ts` | 「既定の取り込み元は、接続方式 MOCK」: `{ type: 'MOCK' }` → `connection` が `undefined`。不正な接続設定・内部アドレスの「保存されない」の確認は、未設定のままであることの確認にした。「MOCK の取り込み元は、これまでどおり」は、未設定の接続テスト（「接続先が設定されていません」で失敗）に置き換えた |
| `tests/integration/ingestion-per-equipment.test.ts` | 「1 つのファイルに複数の設備が入る（モック・S3）」を、HTTP 向けに書き直した。変更前は、設備ごとのログが成功で、取り込み元単位の PARTIAL ログが 1 件。変更後は、ROBOT-1 のファイルに別の設備の記録が混ざると、その設備のログが PARTIAL（取得 1 件・読み取れなかった 1 件）になり、取り込み元単位のログは残らない（HTTP は 1 設備 1 ファイルのため） |
| `tests/integration/api.test.ts` | 開発用 API のモックのテスト: `/dev/mocks/file-server` を DOWN にして取り込みが FAILURE になる確認 → federation を DOWN・SLOW にする確認に変え、`/dev/mocks/file-server` が 404 になる確認を足した |
| `tests/integration/demo-data-cli.test.ts` | 既定の接続の期待: `['MOCK','MOCK']` → `[undefined, undefined]`（DynamoDB Local が必要。手元では実行できない。**CI で確認する**） |
| `tests/integration/ingestion.test.ts` | 「想定外のエラーで失敗しても、他の取り込み元は実行する」: 設備（ファイルのパスつき）を登録する前提を足した。期待のうち、「センサーの、取り込み元ごとの開始日時がある」→「センサーの、設備ごとの最終の実行がある（ロボットは、実行の前に失敗するため、ない）」（実行したことの確認。設備を持たない取り込み元は、定期の取り込みで動かさなくなった） |
| `tests/integration/evaluation-notification.test.ts`（12 件）・`api-hardening.test.ts`（2 件）・`api.test.ts`（1 件） | 期待値は変えず、前提だけ直した。既定の接続（MOCK）に頼っていた（設備が、ファイルのパスなしでも、自動取り込みの対象だった）ため、各テストの冒頭で、`withSourceFilePaths`（ロボット・センサーにファイルのパスを設定する補助。`tests/support/test-context.ts`）を呼ぶ |
| `tests/e2e/UC-15-configure-file-server-connection.ts` | 「既定は、接続方式『モック』。HTTP を選ぶと…」→「既定は、接続が未設定（案内と、空の入力）。接続方式の選択はない」。「モックに戻せる。もう一方の取り込み元は変わらない」→「一方の取り込み元に設定しても、もう一方は未設定のまま」。接続方式を選ぶ操作を除いた |
| `tests/e2e/UC-15-configure-ingestion.ts` | 「取り込み元のディレクトリがなくても…」（MOCK 専用）→「接続先が未設定の取り込み元は、接続テストで、設定を促す旨を表示する」。「取得間隔を 1 時間にすると…」「自動取り込みを無効にした取り込み元は…」: 期待は変えず、設備にファイルを置く前提を足した（定期の取り込みの対象は、ファイルのパスを持つ設備）。無効の取り込み元のテストは、「ログが 0 件」→「ロボットのログが 0 件・環境センサーのログが 1 件」（環境センサーのファイルを置いたため） |
| `tests/e2e/UC-01-view-dashboard.ts`（8 件） | データの鮮度の判定（未取得・古い・手動のみの運用）の 8 件は、自動取り込みの運用を前提とするため、設備に仮のファイルのパスを設定する前提を足した（`assignPlaceholderPaths`。`tests/e2e/support/http-files.ts`）。**「データが 1 件もない（未取得）」の 1 件は、期待を変えた**: 観点の診断 「評価がまだ行われていません」 → 「データ不足のため評価できません。未取得の項目: 収穫数、果実損傷数、誤収穫数、取り残し数」（設備にファイルのパスを設定した時点で、評価が 1 回行われるため。観点が「不明」であること・10 件が不明であることは、同じ） |
| `tests/e2e/UC-16-check-ingestion-status.ts` | 列見出しの確認を、`allTextContents()` の即時の取得から、待つ書き方 `toHaveText([...])` にした（期待する見出しは同じ。表の描画の前に読んで空になる競合の対策。全件の実行で 1 回、空になって失敗した） |
| `tests/e2e/support/app.ts`・`http-files.ts`・`viewpoint-scenarios.ts` | MOCK 用の補助（`FILE_SERVER_ROOT`・`clearFileServer`・`removeSourceDirectory`・ディレクトリへの `placeFile`・`placeFixture`・`setMock('file-server')`）を削除。`playwright.config.ts`・`playwright.stress.config.ts` の `FILE_SERVER_DIR` を削除 |

### 66.3 追加したテスト

- `tests/integration/demo-feed-server.test.ts`（12 件。`pnpm dev:demo-feed` の本体）: GET・HEAD・404・405・停止・ポートの指定（既定・`--port`・環境変数・不正な値 5 通り）・使い方の表示・使用中のポートで失敗する
- `tests/unit/shared/file-server-connection.test.ts`（+2 件）: 保存済みの `{ type: 'MOCK' }` は、未設定として読める／不正な HTTP の接続設定は、未設定に読み替えず、失敗する
- `tests/unit/backend/application/routing-file-source.test.ts`（+5 件）: 接続が未設定の取り込み元の、接続テスト（`NOT_CONFIGURED`）・一覧（対象がなければ空、あれば失敗）・取得（`NOT_FOUND`）、取り込み元の設定がない場合
- `tests/unit/backend/application/auto-target.test.ts`（+1 件）: 接続が未設定でも、有効・種別一致・ファイルパスありなら対象
- `tests/unit/frontend/ingestion-connection.test.tsx`（+7 ケース）: 接続方式の欄がない・未設定の案内と空の入力・保存済みでは案内を出さない・何も入力せず保存すると接続を送らない・一部だけの入力は保存しない（3 通り）
- `tests/integration/http-file-source.test.ts`（+6 件）: 既定は未設定・`PUT` に MOCK を送ると 400・保存済みの MOCK は未設定として読める・未設定の接続テスト・未設定で対象の設備がなければ成功 0 件・あれば失敗
- `tests/e2e`: 接続が未設定の取り込み元の接続テスト（UC-15）、接続の既定（未設定）・もう一方は未設定のまま（UC-15）

### 66.4 実測

手元（Windows。2026-11-18）:

- E2E（`pnpm test:e2e`）: **928 件中 918 件が成功、10 件が失敗**（全件の初回）。失敗の内訳は、UC-01 の鮮度の 8 件（ファイルのパスを持つ設備がない前提のため。上の変更で修正）、UC-16 の列見出し 1 件（上の競合。待つ書き方に修正）、定期取り込みのシナリオ 1 件（初回は、ページの準備が 30 秒を超えて失敗。**再実行で成功**。実行環境の負荷によるもので、全体の所要は 2.6 時間だった）。**修正後に、失敗した 10 件を再実行し、すべて成功**。それ以外の 918 件は、初回の全件の実行で成功
- 単体・結合・フロントエンド・IaC（`vitest run --maxWorkers=3`）: 173 ファイル中 163 ファイル・3584 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。DynamoDB Local が必要な 10 ファイル（168 件）が、実行できず失敗（元から。**CI で確認する**）。カバレッジのしきい値の判定は、失敗したファイルがあるため、手元では出ない（**CI で確認する**）。`vitest list` は 3752 件（+7 件）、`playwright test --list` は 928 件（−1 件）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 負荷テスト（`pnpm test:stress`）: **4 件が成功（NG 0。439 操作すべてが許容時間内。2.8 分）**。実行は、E2E の全件の実行が終わったあとに、単独で行った
- **未確認**: CI（`ci:full`）での E2E・負荷テスト・カバレッジ、DynamoDB Local が必要なテスト、`pnpm dev:demo-feed` の手元のバックエンドへの接続（コマンドのテストは、HTTP の応答までを確認した）

## 67. ファイルサーバーの接続を、設備ごとに持つ（#367 の PR A。ADR-0026）で、追加・変更・削除したテスト

この章は、1.2 節の件数に反映している（単体・結合: 3752 件 → 3923 件〔+171 件〕、frontend の単体: 749 件 → 794 件〔+45 件。単体・結合の内数〕、E2E: 928 件 → 947 件〔+19 件〕。2026-11-19 の実測）。#367 の **PR A**: ファイルサーバーの接続を、取り込み元の共通の 1 つから、**設備ごと**にした（設備に接続があればそれを、なければ共通の接続を使う〔移行期間〕）。設備ごとの接続・認証情報の API、**取り込みの失敗の設備ごとの分離**、設備のダイアログの「取り込み元の接続」、SC-11 の設備ごとの表、移行コマンド `pnpm migrate-equipment-connections` を追加した。共通の接続の廃止は、次の PR（PR B）。**削除したテストは、廃止した画面の部品（SC-11 の共通の接続の入力）を対象にしたもの**で、同じ観点を、設備のダイアログのテストとして書き直している。期待値を、通すためだけに緩めたものはない。

### 67.1 追加したテスト

- **取り込みの実行**（`tests/integration/equipment-connection-ingestion.test.ts`〔21 件〕、`tests/unit/backend/application/routing-file-source.test.ts`〔+16 件〕）: 設備ごとの接続（別々のサーバー・設備の接続が共通の接続より優先・未設定で `NOT_CONFIGURED`・設備ごとの認証情報）、**失敗の分離**（一方のサーバーが停止・認証失敗でも、他方の設備は取り込まれる。失敗した設備に、設備ごとの失敗のログと最終の実行〔失敗〕。再試行は、失敗したファイルだけ。回復後の取り込み。通知は取り込み元ごとに 1 回。一部の失敗は一部成功・取り込める設備がなければ失敗）、設備ごとの接続テスト
- **管理 API**（`tests/integration/equipment-connection-api.test.ts`〔59 件〕）: 認可（管理者・一般・未ログイン）、検証（不正なホスト・内部アドレス・MOCK・設備がない・ハウス・削除済み）、認証方式の不一致、認証情報の値が応答・ログ・監査に出ないこと、`describe` の接続の出どころ（設備ごと・共通・未設定）と**停止の基準（`staleThresholdMinutes`。サーバーの設定の倍数）**、接続の削除で共通に戻ること、設備の削除で接続も消えること、リセット
- **移行コマンド**（`tests/integration/migrate-equipment-connections-cli.test.ts`〔11 件〕）: ドライラン・`--yes`・冪等・共通の接続が未設定の種別・ファイルのパスなし／削除済み／ハウスのスキップ・認証情報を写さない・出力に値がない・エラー
- **デモの取り込み**（`tests/integration/demo-feed-equipment-connection.test.ts`〔3 件〕、`demo-data-cli.test.ts`〔+1 件。DynamoDB Local が必要〕）: デモの設備ごとの接続の保存・冪等
- **画面の単体**（`tests/unit/frontend/equipment-connection.test.tsx`〔57 件〕、`ingestion-page.test.tsx`〔+12 件〕）: 設備のダイアログの「取り込み元の接続」（出し分け・検証・保存の流れ〔設備→接続〕・部分失敗・コピー〔認証情報を写さない〕・解除・認証情報・接続テスト・SC-10-5・SC-10-9）、SC-11 の設備ごとの表（出どころ・停止中の判定〔サーバーが返す基準〕・接続テスト・リンク・説明文・共通の入力がないこと）
- **E2E**（+19 件）: UC-08（失敗の分離 3 件）・UC-16（設備ごとの表 4 件）・UC-12（SC-10-5・SC-10-9 の 3 件）・UC-15 の接続（設備のダイアログで 21 件に書き直し。コピー・解除・共通の接続の注意・登録と同時の保存・接続だけが失敗した場合）・UC-15 の設定（`enabled-impact`・権限）
- **負荷テスト**: stress-01 に、設備のダイアログの「取り込み元の接続」の表示時間と、設備と接続を同時に保存する操作を、stress-03 に、大量取り込み後の設備ごとの表（30 台以上）の表示時間を追加

### 67.2 削除・変更したテスト

仕様の変更（承認済み。ADR-0026）による。**期待値の緩和ではない**。

| ファイル | 変更 |
| -------- | ---- |
| `tests/unit/frontend/ingestion-connection.test.tsx`（ファイルごと削除。25 件） | SC-11 の取り込み元のカードの、共通の接続の入力（接続設定・認証情報・接続テスト・未保存の扱い）。入力欄がなくなったため。**同じ観点は、`equipment-connection.test.tsx` に、設備のダイアログのテストとして書き直した** |
| `tests/unit/frontend/ingestion-page.test.tsx`（既存の 9 件を変更） | 接続先の参照名の入力・最終の成功・カードの接続テストの確認を、設備ごとの表・設備ごとの接続テスト・共通入力がないことの確認に変更。「設定の保存」は、現在の参照名を、そのまま送る確認に変更 |
| `tests/integration/api.test.ts` | ルート数の期待 53 → 57（新しい 4 つのルート）。新しい 4 つの `toContain` を追加 |
| `tests/e2e/UC-15-configure-file-server-connection.ts`（旧 10 件） | カードでの共通の接続の入力・保存を、設備のダイアログで検証する形に書き直し（同じ観点） |
| `tests/e2e/UC-15-configure-ingestion.ts`（参照名の画面テスト 11 件） | **画面の入力欄がなくなったため、API のテスト（`PUT /ingestion/settings`。同じ値・同じメッセージ）に変更**。「エラーを直して保存」の 1 件は、画面の入力欄に固有のため削除 |
| `tests/e2e/UC-15-configure-ingestion.ts`・`UC-16`・`UC-24`・`UC-05`・`UC-12`・`scenario-outage-recovery` | カードの接続テストを、設備ごとの接続テストに変更。「最終の成功」（3 か所）を、取り込み元の最終の実行と、設備ごとの表の「最後にデータが取れた日時」「最終の実行（結果）」に変更。列の位置の指定を、列の見出し（`data-label`）の指定に変更。UC-24 のレイアウトは、長い接続先の参照名を、長いファイルのパスに変更 |
| `tests/e2e/support/http-files.ts`・`tests/stress/support/http-files.ts` | 取り込み元の**共通の接続**を、テスト用サーバーにする代わりに、**設備ごとの接続**を、ファイルのパスの設定のときに保存する（共通の接続は、設定しない）。`tests/e2e/support/ingestion.ts` の `testConnection` を `testEquipmentConnection` に置き換え |
| `tests/integration/` の `FileSourcePort` のスタブ・モック | `testEquipment`・`testEquipmentConnection` を追加（期待値は変えない） |

### 67.3 実測

手元（Windows。2026-11-19）:

- 単体・結合・フロントエンド・IaC（`vitest run --maxWorkers=3`）: 177 ファイル中 167 ファイル・3754 件が成功、2 件スキップ。DynamoDB Local が必要な 10 ファイル（169 件）が、実行できず失敗（元から。**CI で確認する**）。カバレッジのしきい値の判定は、失敗したファイルがあるため、手元では出ない（**CI で確認する**）。`vitest list` は 3923 件、`playwright test --list` は 947 件。フロントエンド（`--project frontend`）は、41 ファイル・794 件がすべて成功
- E2E: SC-11・設備に関わる 9 ファイル（UC-05・08・12・15〔2 ファイル〕・16・24・scenario-outage-recovery・scenario-scheduled-ingestion）を、通常の実行（画面のレイアウト検査を含む）で実行し、163 件が成功・2 件が失敗 → 失敗は、設備ごとの表の列を 10 から 7 に減らしたことに、UC-16 のテストが追いついていなかった分（列の見出し・`data-label`）。テストを直して、UC-16 を再実行し、27 件がすべて成功。その前の途中で、設備ごとの表が 1280px 幅で潰れる問題（10 列）が見つかり、7 列にして、直した。UC-09・10・11・17・01・scenario-configuration-changes も、レイアウト検査を一時的に外して、成功を確認した。**E2E の全体（947 件）の手元の実行は、していない**（前回の全体の実行は 2.6 時間かかった）。CI（`ci:full`）で確認する
- 負荷テスト（`pnpm test:stress`）: **4 件が成功（NG 0。441 操作すべてが許容時間内。3.0 分）**。途中の 1 回は、他の作業が動いている状態で、stress-02 の 1 操作（ログイン・並べ替え）が許容（3 秒）を 3.0〜3.3 秒で超えた。許容は緩めていない。他の作業のない状態で再実行し、成功した
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: CI（`ci:full`）での E2E 全体・カバレッジ、DynamoDB Local が必要なテスト、AWS・実機での移行コマンドの実行（運用者の作業。operations.md 8.10）

## 68. 取り込み元の共通の接続・共通の認証情報の廃止（#367 の PR B。ADR-0026）に伴う、テストの削除・変更・追加

この章は、1.2 節の件数に反映している（単体・結合: 3923 件 → 3896 件〔−27 件〕、frontend の単体: 794 件 → 789 件〔−5 件。単体・結合の内数〕、E2E: 947 件 → 943 件〔−4 件〕。2026-11-19 の実測）。#367 の **PR B**: 取り込み元の共通の接続（`IngestionSource.connection`）・接続設定の参照名（`connectionRef`）・共通の認証情報（`file-server/<取り込み元>`）・接続の出どころ「共通」と、共通の接続へのフォールバックを廃止した。取り込みの接続は、設備ごとの接続だけ（なければ「接続先が設定されていません」）。`PUT /ingestion/{sourceId}/credentials`・`POST /ingestion/{sourceId}/test`・`FileSourcePort.testConnection`・移行コマンド `pnpm migrate-equipment-connections` を削除した（開発サイトの移行は済み。本番サイトは、共通の接続を設定したことがなく、移行は不要）。保存済みの旧項目は、読み込むときに無視する。**削除したテストは、廃止した機能（共通の接続・参照名・共通の認証情報・出どころ・フォールバック・移行コマンド）を対象にしたもの**で、同じ観点（検証・認証情報・接続テスト・取り込みの振る舞い）は、設備ごとの接続のテストとして残している。期待値を、通すためだけに緩めたものはない。

### 68.1 削除したテスト

| ファイル | 削除した内容 | 理由 |
| -------- | ------------ | ---- |
| `tests/integration/migrate-equipment-connections-cli.test.ts`（ファイルごと。11 件） | 移行コマンド | コマンドを削除した |
| `tests/unit/backend/application/routing-file-source.test.ts`（7 件） | 取り込み元の `testConnection`・共通の接続へのフォールバック・最初の設備を選ぶ接続テスト | 共通の接続と `testConnection` を廃止した。**同じ観点は、`testEquipment` のテスト（認証・`NOT_CONFIGURED`・`NO_FILE_PATH`・設備なし）に残っている** |
| `tests/unit/backend/application/auto-target.test.ts`（1 件）・`file-server-credentials.test.ts`（2 件） | 接続が未設定の取り込み元でも対象／取り込み元ごとの参照名 | 取り込み元が接続を持たなくなった。共通の参照名の関数を廃止した（設備ごとの参照名のテストを追加） |
| `tests/integration/management-api.test.ts`（3 件） | 接続設定の参照名の検証（空・使えない文字・長すぎる）が 400 になるテスト | 参照名を廃止した（同じ値を送っても無視されることの確認を追加） |
| `tests/integration/equipment-connection-api.test.ts`（1 件）・`equipment-connection-ingestion.test.ts`（1 件） | 共通の接続だけで設備が「共通」になる／設備の接続が共通の接続より優先される | 出どころ「共通」とフォールバックを廃止した（旧項目が使われないことの確認を追加） |
| `tests/unit/frontend/equipment-connection.test.tsx`（4 件）・`ingestion-page.test.tsx`（1 件） | 共通の接続を使う設備の注意・「この設備の接続にする」・解除で共通に戻る・共通の注意がないこと | 共通の接続を廃止した |
| `tests/e2e/UC-15-configure-ingestion.ts`（11 件） | 接続先の参照名の検証（API。不正 7 件・正常 3 件）と、画面の「設定を保存」が参照名を変えないこと | 参照名を廃止した。**取り込み元の設定の更新が、有効／無効だけになったことを確かめる 9 件に置き換えた** |
| `tests/e2e/UC-15-configure-file-server-connection.ts`（2 件） | 共通の接続（移行期間）を使っている設備の注意（SC-11・設備のダイアログ） | 共通の接続を廃止した |

### 68.2 変更した既存のテスト

仕様の変更（承認済み。ADR-0026）による。**期待値の緩和ではない**。

| ファイル | 変更 |
| -------- | ---- |
| `tests/unit/backend/application/routing-file-source.test.ts` | 全体を「接続は設備ごと」の形に直した。`testConnection` で書かれていた認証のテスト（ヘッダー・`NONE`・未設定・保管先の障害・取り直し・認証失敗）は、`testEquipment` に移した（期待は同じ） |
| `tests/unit/backend/application/ingestion-settings.test.ts` | 保存済みの旧項目つきの設定が読めること・無視されること・保存し直しても残らないことを追加。読み替えのテストの期待から `connectionRef` を外した |
| `tests/integration/http-file-source.test.ts`・`ingestion-credentials.test.ts`・`management-api.test.ts` | 接続設定の保存・検証・内部アドレスの拒否・接続テスト・認証情報の登録・取り込みを、設備ごとの API（`PUT /ingestion/equipment/{id}/connection`・`credentials`・`POST …/test`）に書き直した。検証エラーの項目名は `sources.0.connection.*` から `connection.*`。`PUT /ingestion/settings` は `{ sourceId, isEnabled }` だけ（旧項目は、以前は参照名の検証で 400、いまは無視） |
| `tests/integration/ingestion.test.ts`・`ingestion-by-facility.test.ts`・`ingestion-per-equipment.test.ts`・`ingestion-reliability.test.ts`・`equipment-connection-ingestion.test.ts`・`evaluation-notification.test.ts`・`demo-feed-http.test.ts` | `FileSourcePort`・`IngestionService` のスタブから `testConnection` を除き、接続テストを設備ごと（`testEquipmentConnection`）に変更（メッセージの期待は同じ） |
| `tests/integration/demo-data-cli.test.ts`・`demo-feed-connection.test.ts`・`demo-feed-equipment-connection.test.ts` | デモの取り込みの結果を `{ connections, equipment }` に。出力の文言を「接続を設定した設備 N 件・ファイルのパスを設定した設備 M 件」に変更（`demo-data-cli` は、DynamoDB Local が必要。**CI で確認する**） |
| `tests/integration/api.test.ts` | ルート数の期待 57 → 55（削除した 2 ルート）。削除したルートが存在しないことの確認を追加 |
| `tests/support/http-test-files.ts`・`tests/support/file-source-contract.ts` | 補助は、共通の接続を設定せず、設備のファイルのパスを設定するときに、その設備の接続を保存する。契約テストの接続テストを `testEquipment` に |
| `tests/unit/shared/file-server-connection.test.ts` | 「取り込み元の設定（connection の追加）」を、「共通の接続の廃止」（旧項目は無視される）に差し替えた |
| `tests/unit/frontend/ingestion-page.test.tsx`・`equipment-connection.test.tsx` | 保存の送信を `{ sourceId, isEnabled }` に。表の見出し「接続先（出どころ）」→「接続先」・出どころの表示がないこと。解除は「接続を未設定に戻す」（確認・結果の文言） |
| `tests/e2e/UC-15-*`・`UC-16`・`UC-01` | 出どころの確認（`equipment-origin`・`data-origin`）を、接続先（`equipment-target`）の確認に。見出し「接続先」。解除の文言。`PUT /ingestion/settings` から `connectionRef` を除く。**「未設定に戻したあと、接続テスト・取り込みが失敗し、もう一方の設備は成功する」を追加** |

### 68.3 追加したテスト

- 旧項目（`connection`・`connectionRef`）が保存済みでも、`GET /ingestion/settings` が読め、応答に出ない（`equipment-connection-api.test.ts`）。`PUT /ingestion/settings` が `{ sourceId, isEnabled }` だけで成功し、旧項目を送っても無視される（`http-file-source.test.ts`・`management-api.test.ts` 3 件）
- 旧い共通の接続が保存されていても、接続のない設備は使わず、「接続先が設定されていません」で失敗する（`equipment-connection-ingestion.test.ts`）
- 設備ごとの参照名の形・同じ ID は同じ参照名・100 文字の大文字 ID（`file-server-credentials.test.ts`）
- E2E: 取り込み元の設定の更新の検証（不正 5 件・応答に旧項目がないこと・旧項目が無視されること・「設定を保存」が有効／無効だけを保存すること）、接続を未設定に戻したあとの動作

### 68.4 実測

手元（Windows。2026-11-19）:

- 単体・結合・フロントエンド・IaC（`vitest run --maxWorkers=3`）: 176 ファイル中 166 ファイル・3727 件が成功、2 件スキップ。DynamoDB Local が必要な 10 ファイル（169 件）が、実行できず失敗（元から。**CI で確認する**）。カバレッジのしきい値の判定は、失敗したファイルがあるため、手元では出ない（**CI で確認する**）。`vitest list` は 3896 件、`playwright test --list` は 943 件。フロントエンド（`--project frontend`）は 41 ファイル・789 件がすべて成功
- E2E: 影響を受けるファイル（UC-15〔2 ファイル〕で 44 件、UC-16・01・24・05・08・12・14 で 194 件）が、すべて成功。**E2E の全体（943 件）の手元の実行は、していない**。CI（`ci:full`）で確認する
- 負荷テスト（`pnpm test:stress`）: 4 件が成功（3.2 分。許容は緩めていない）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: CI（`ci:full`）での E2E 全体・カバレッジ、DynamoDB Local が必要なテスト（`demo-data-cli` の出力文言の変更を含む）、本番サイトでの確認（共通の接続の設定がないため、移行は不要）

## 69. 画面での呼び方（用語集。「論理削除」を使わない・「メトリクス」は「指標」）に伴う、テストの追加・変更

この章は、1.2 節の追記に反映している（単体・結合: 3915 件 → 3919 件〔+4 件〕、frontend の単体: 789 件 → 793 件〔+4 件。単体・結合の内数〕、E2E: 943 件のまま。2026-11-22 の実測）。#154 の **PR 1**（SC-07-6・SC-04-3）: 画面の文言から「論理削除」をやめ、「メトリクス」を「指標」にする（承認済みの仕様変更。用語集「画面での呼び方」）。

### 69.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/glossary-wording.test.ts`（新規。3 件） | 画面の文言（`MESSAGES`）に、画面では使わない言葉を含めない | 文言を集められていること（100 件超。検査の空振りを防ぐ）。文言に「論理削除」を含まないこと。文言に「メトリクス」を含まないこと |
| `tests/unit/frontend/entry-pages.test.tsx`（1 件） | 入力済みデータ一覧の説明文は、「論理削除」を使わず、削除したデータの扱いを示す | 前提: 一覧に 1 件。期待結果: 説明文が「手動で入力したデータの一覧です。誤りは、修正・削除できます。削除したデータは、一覧と集計の対象から外れます。変更履歴には残ります」と完全一致。画面に「論理削除」を含まない |

### 69.2 変更した既存のテスト（期待値の追加。緩和なし）

| ファイル | テスト | 変更 | 理由 |
| -------- | ------ | ---- | ---- |
| `tests/unit/frontend/viewpoint-pages.test.tsx` | 根拠のメトリクス: 全メトリクスの値…を表示する | 見出し「根拠の指標」・列見出し「指標」「値」・「メトリクス」を含まないことの期待を追加 | 「メトリクス」を「指標」に統一する（SC-04-3） |
| `tests/unit/frontend/viewpoint-pages.test.tsx` | 総合満足度・判定・判断基準…レーダーチャート・観点ごとのスターを表示する | 表の列見出しが「指標」「値」であり、「メトリクス」を含まないことの期待を追加 | 同上（満足度の表。SC-04-3） |

既存の期待値を書き換えたテストは、なし（画面の文言を直接検査していたテストが、なかった）。E2E・結合・負荷・スモーク・IaC のテストに、変えた語（「論理削除」「メトリクス」と、説明文の全文）を画面の表示として検査しているものは、なかった（テスト名・コメントに内部用語が残っているものは、変えない）。

### 69.3 実測

手元（Windows。2026-11-22）:

- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり）: 178 ファイル・3919 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。カバレッジは、Statements 99.06%・Branches 95.52%・Functions 99.17%・Lines 99.04%
- E2E: 影響する UC-18・UC-02・UC-21 の 163 件が、すべて成功（空きポートで実行）。**E2E の全体（943 件）の手元の実行は、していない**。CI（`ci:full`）で確認する
- 負荷テスト（`pnpm test:stress`）: 1 回目は、同時接続の 10 人（`stress-02`）で、1 件の計測（UC-20 の値の昇順の並べ替え。stress-user-08）が、許容 3 秒を 0.02 秒超え（3.02 秒）て失敗し、3 件が成功。**許容は緩めていない**。変更（画面の文言）と無関係の、許容の近くの揺れとみなして、そのまま再実行したところ、2 回目は、4 件がすべて成功（2.3 分）。1 回目の失敗は、記録のみ（原因の調査は、していない）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）


## 70. 評価しない設備を選んでいるときの案内（#156。SC-03-1・SC-04-6）で追加・変更したテスト

この章は、1.2 節の追記のとおり、`vitest list` を 3927 件（+8 件）、`playwright test --list` を 945 件（+2 件）にした。観点の詳細（SC-03）・満足度の詳細（SC-04）で、ロボット・センサーに評価しない観点を開いたときの表示を、エラーの見た目（`role="alert"`）から、中立の案内（`role="status"`・情報のアイコン）にした。2 画面に重複していた表示を、共通の部品 `NotApplicableNotice`（`src/frontend/components/not-applicable-notice.tsx`）にまとめ、選んでいる設備の親のハウスへ切り替える「ハウス「名称」を表示」ボタンを付けた。ダッシュボードのドロワーの中も、同じ部品を使う。`data-testid="not-applicable"` は保った。 案内の文は、開いた観点を評価する設備の種類（共通の定義 `viewpointsForEquipmentType` から導く）に合わせて、満足度は「ハウスの評価です」、ロボットの観点は「ロボットとハウスで評価します」、センサーの観点は「センサーとハウスで評価します」にした。

### 70.1 追加したテスト

| ファイル | 内容 |
| -------- | ---- |
| `tests/unit/frontend/not-applicable-notice.test.tsx`（新規。8 件） | 満足度: ロボットを選ぶと `role="status"`（`state-error` でない）・サーバーのメッセージ・「この観点（満足度）は、ハウスの評価です（ロボットでは評価しません）」を示し、`role="alert"` がない。ボタンで、親のハウスに切り替わり、満足度を表示する。ハウスが複数あるとき、配下のロボットの親のハウス（ハウス 2）へ切り替える（ハウス 1 のボタンは出ない）。観点の詳細: センサーにロボットの観点（収穫精度）を開くと、「この観点（収穫精度）は、ロボットとハウスで評価します（センサーでは評価しません）」（「ハウスの評価です」とは言わない）と、ハウスへの切り替え。ロボットにセンサーの観点（環境適応性）を開くと、「…センサーとハウスで評価します（ロボットでは評価しません）」。存在しない観点をロボットを選んで開いたときは、「評価します」と言わず、ボタンも出さず、選び直しを案内する。ハウスを選んでいて NOT_FOUND のとき（存在しない観点など）は、ボタンを出さず、「ハウスまたは対象の設備を選び直してください」を案内する。ドロワーの中（`/?viewpoint=satisfaction`）でロボットを選んだときも、同じ案内とハウスへの切り替え |
| `tests/e2e/UC-02-view-viewpoint-detail.ts`（1 件） | 評価しない設備の案内の「ハウスを表示」で、親のハウスに切り替えて、観点の詳細を表示できる |
| `tests/e2e/UC-21-view-satisfaction.ts`（1 件） | 評価しない設備の案内の「ハウスを表示」で、親のハウスに切り替えて、満足度を表示できる |

### 70.2 変更した既存のテスト

承認済みの仕様変更（Issue #156 のコメント。2026-11-18）による。**期待値の緩和ではない**（確認する内容を、新しい表示に合わせて、増やした）。

| ファイル | 変更 |
| -------- | ---- |
| `tests/e2e/UC-02-view-viewpoint-detail.ts`（センサーに評価しない観点を開く） | 「設備を選び直してください」の確認を、`role="status"`・「この観点（収穫精度）は、ロボットとハウスで評価します（センサーでは評価しません）」・メイン領域に `role="alert"` がないこと、に変えた（サーバーのメッセージ「この設備では評価しない観点です」の確認は、そのまま） |
| `tests/e2e/UC-21-view-satisfaction.ts`（ロボットに満足度を開く） | 「ハウスまたは対象の設備を選び直してください」の確認を、`role="status"`・「この観点（満足度）は、ハウスの評価です（ロボットでは評価しません）」・`role="alert"` がないこと、に変えた（サーバーのメッセージの確認は、そのまま） |

変更しなかった既存のテスト（`not-applicable` を使うもの。すべて成功）: 単体 `viewpoint-pages.test.tsx` の 2 件（ハウスを選んでいて NOT_FOUND のとき。切り替え先がなく、従来の文言「ハウスまたは対象の設備を選び直してください」を示すため、期待は同じ）・`accessibility.test.tsx`、E2E `UC-01-view-dashboard.ts`・`UC-12-manage-equipment.ts`・`scenario-user-onboarding.ts`。
### 70.3 実測

手元（Windows。2026-11-22）:

- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり）: 178 ファイル・3923 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.06%・Branches 95.5%・Functions 99.17%・Lines 99.04%
- E2E: 影響するファイル（UC-02・UC-21・UC-01・UC-12・`scenario-user-onboarding`）の 195 件が、すべて成功（7.8 分。ポートは `E2E_PORT_OFFSET=20000`）。案内の文を設備の種類に合わせた修正のあと、UC-02・UC-21 の 113 件を再実行し、すべて成功（2.4 分）。**E2E の全体（945 件）の手元の実行は、していない**。CI（`ci:full`）で確認する
- 負荷テスト（`pnpm test:stress`）: 4 件が成功（3.2 分。許容は緩めていない。案内の文の修正の前の実行。文言だけの変更のため、修正のあとは、再実行していない）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）


## 71. 確認のダイアログに、対象と影響を示す（手動入力・ステータスコード・ユーザー）に伴う、テストの追加・変更

この章は、1.2 節の追記に反映している（単体・結合: 3927 件 → 3936 件〔+9 件〕、frontend の単体: 801 件 → 810 件〔+9 件。単体・結合の内数〕、E2E: 945 件のまま。#154 の PR 1〔69 章〕と #156〔70 章〕のマージ後の値）。Issue #153（SC-07-5・SC-12-2・SC-14-2・SC-12-3）: 共通の `ConfirmDialog` に、対象の項目（ラベルと値）と影響の説明（注記）を示せるようにし、3 画面の削除の確認に適用する（承認済みの仕様変更）。設備の削除の確認は、#229 で扱うため、変えない。

### 71.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/confirm-dialog.test.tsx`（新規。4 件） | 確認のダイアログの、対象の項目と影響の説明 | 対象の項目（ラベルと値）を、渡した順に、定義リスト（dt・dd）で示すこと。影響の説明を、渡した順に、箇条書きで示し、説明文（message）は残ること。対象の項目・注記を渡さない（または空の）ときは、どちらも表示しないこと（既存の使い方は変わらない）。対象の項目・注記があっても、キャンセルが先に並び、確認のボタンが確認の文言であること |
| `tests/unit/frontend/entry-pages.test.tsx`（2 件） | 手動入力の削除の確認（SC-07-5） | 前提: 一覧に、ロボットの故障情報 1 件（計測日時 2026-10-09T02:00:00Z）。期待結果: 対象が「計測日時: 2026/10/09 11:00:00」「設備: 収穫ロボット1」「項目: 故障回数: 2回、復旧に要した時間: 90分」で、説明に「一覧と集計の対象から外れます」「元に戻す操作はありません（変更履歴には残ります）」を含み、「論理削除」を含まないこと。設備が階層にない行は設備 ID で示し、2 行目から開くと、2 行目の対象（日時・項目）を示すこと |
| `tests/unit/frontend/status-codes-page.test.tsx`（2 件） | ステータスコードの削除の確認・カテゴリ変更の影響（SC-12-2・SC-12-3） | 削除の確認が、対象（コード値 CHARGING・名称 充電中）と、「不正な値」の説明と、影響の注記 2 件（「削除は、次の評価から反映されます。過去の評価は、そのまま保持します」「影響する観点: 収穫速度・メンテナンス性・耐久性」）を示すこと。修正のダイアログのカテゴリの欄に、カテゴリ変更の影響の説明を常に示し（欄の `aria-describedby` と対応）、登録のダイアログには示さないこと |
| `tests/unit/frontend/users-page.test.tsx`（1 件） | ユーザーの削除の確認（SC-14-2） | 対象が「ユーザー名: 閲覧者B」「ユーザーID: viewer-1」で、「削除したユーザーは、ログインできなくなります」と、Web Push 通知の購読・ログイン中の状態（セッション）も削除される旨を示すこと |

補助（`tests/support/management-frontend.ts`）に、確認のダイアログの対象の項目・注記を読む関数（`confirmDetailsOf`・`confirmNotesOf`）を追加した。

### 71.2 変更した既存のテスト（期待値の追加。緩和・削除・スキップなし）

| ファイル | テスト | 変更 | 理由 |
| -------- | ------ | ---- | ---- |
| `tests/e2e/UC-18-manage-entries.ts` | 削除: 確認を求め…（UC-18） | 確認のダイアログが、設備名「収穫ロボット1」・項目「緊急停止回数: 1回」・「元に戻す操作はありません（変更履歴には残ります）」を含むことの期待を追加 | 削除の確認に、対象と、元に戻せない旨を示す（SC-07-5） |
| `tests/e2e/UC-17-manage-status-codes.ts` | 削除: 確認を求め…（UC-17） | 確認のダイアログが、コード値 STOPPED・名称 停止中・影響の注記（次の評価から反映・過去の評価は保持・影響する観点）を含むことの期待を追加 | 削除の確認に、対象と影響を示す（SC-12-2・SC-12-3） |
| `tests/e2e/UC-17-manage-status-codes.ts` | 編集: 名称・説明・カテゴリを変更できる…（UC-17） | 修正のダイアログのカテゴリの欄に、カテゴリ変更の影響の説明があることの期待を追加 | カテゴリ変更の影響を示す（SC-12-3） |
| `tests/e2e/UC-14-manage-users.ts` | 削除: 確認を求め…（UC-14） | 確認のダイアログが、ユーザー名・ユーザーID・「Web Push 通知の購読」「ログイン中の状態（セッション）」を含むことの期待を追加 | 削除の確認に、対象と、購読・セッションも削除される旨を示す（SC-14-2） |

既存の期待値を書き換えたテストは、なし（すべて、検証の追加）。変えた語（削除の確認の説明文・ステータスコードの説明・ユーザーの説明）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索し、既存の検証（「入力データを削除しますか」「一覧と集計の対象から外れます」「不正な値」「ユーザーを削除しますか」など）は、新しい文言にも含まれるため、変更は不要だった。負荷・スモークは、確認のダイアログの中のボタン（「削除」）だけを操作しており、影響を受けない。

### 71.3 実測

手元（Windows。2026-11-22）:

- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり）: 179 ファイル・3928 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。カバレッジは、Statements 99.06%・Branches 95.53%・Functions 99.17%・Lines 99.04%
- 新しいテストは、実装の前に書き、失敗（新規の 7 件が失敗。残り 2 件は、対象の項目・注記がないときの既存の動作の確認で、実装前から成功）を確認してから実装した
- E2E: 影響する UC-14・UC-17・UC-18 と、シナリオ（手動入力の共有・ユーザーの受け入れ）の 119 件が、すべて成功（`E2E_PORT_OFFSET=10000` の空きポートで実行）。**E2E の全体（943 件）の手元の実行は、していない**。CI（`ci:full`）で確認する
- 負荷テスト（`pnpm test:stress`）: 4 件が成功（2.1 分。許容は緩めていない）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: CI（`ci:full`）での E2E 全体、画面の目視（ライト・ダーク・スマートフォン幅 375px での確認ダイアログの見た目）

## 72. 結果の通知の部品（`role="status"`・表示されたとき画面内へスクロール）と、データ入力の保存結果への適用（#150 の PR 1。SC-06-3）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、`vitest list` を 3947 件（+11 件）、`playwright test --list` を 946 件（+1 件）にした。Issue #150 の方針 1（承認済み）: 保存・修正・削除などの結果の通知を、共通の部品（`ResultNotice`・`useRevealOnChange`）にまとめ、`role="status"` で読み上げ、表示されたとき（現れた・変わったとき）に、画面内へスクロールする（フォーカスは動かさない）。データ入力の保存結果のパネル（SC-06-3）にも、同じ規則を適用した。既存の完了メッセージ（判断基準・設備・通知・入力済みデータ・プッシュ通知・ステータスコード・ユーザー・ユーザー名の変更・農業情報基盤の設定・設備の接続・取り込みの結果）は、同じ部品に置き換えた（`data-testid`・文言は変えない）。

### 72.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/result-notice.test.tsx`（新規。9 件） | 結果の通知の部品（`ResultNotice`）と、表示されたときのスクロール（`useRevealOnChange`） | 成功は `role="status"`・`form-success`・「正常」の形のアイコン・文字はそのまま。失敗（ok=false）は `role="status"` のまま `form-error`・「異常」の形のアイコン。表示されたとき、その要素を `scrollIntoView({ block: 'nearest', behavior: 'smooth' })` で画面内へ寄せること。動きを減らす設定（`prefers-reduced-motion: reduce`）のときは `behavior: 'auto'`。フォーカスを動かさず、通知に `tabindex` がないこと。メッセージが変わったとき、もう一度スクロールし、同じメッセージの描き直しではしないこと。メッセージがないときは何も表示せず、スクロールもしないこと。`scrollIntoView` のない環境（jsdom）でも落ちないこと。フックは、合図（signal）が変わるたびにスクロールし、同じ合図ではしないこと |
| `tests/unit/frontend/entry-pages.test.tsx`（2 件） | データ入力の保存結果（SC-06-3）・修正・削除の通知（SC-07） | 保存結果のパネル（`entry-result`）が `role="status"` で、保存後に、そのパネルへスクロールすること（2 回目の保存でも、もう一度）。フォーカスが、結果へ移らないこと。修正・削除の通知（`entries-notice`）が `role="status"` で、現れたとき・削除で変わったときにスクロールすること |
| `tests/e2e/UC-06-record-recovery.ts`（1 件） | スマートフォン幅（375px）での保存結果（SC-06-3） | 375px 幅で保存すると、結果のパネルが `role="status"`（名前: 保存しました）で、保存の直後に画面内（ビューポート内）に見え、フォーカスが結果へ移らないこと |

補助（`tests/support/scroll-into-view.ts`。新規）: jsdom にない `Element.prototype.scrollIntoView` を、モックに差し替え・戻す関数（`stubScrollIntoView`・`restoreScrollIntoView`）。

### 72.2 変更した既存のテスト

なし（既存のテストの期待値の変更・削除・スキップは、していない）。変えた構造・語（`form-success`・`form-error`・`entries-notice`・`entry-result`・`role="status"`・各完了メッセージの `data-testid`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索し、既存の検証（`data-testid`・文言・クラス名 `form-success`）は、新しい構造でも成り立つため、変更は不要だった。負荷・スモークは、`entry-result`・`entries-notice` の `data-testid` と文言だけを使っており、変更はない。`message-icons.test.tsx` などの、読み込み中の `role="status"` の確認も、影響を受けない。

### 72.3 実測

手元（Windows。2026-11-22）:

- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり）: 181 ファイル・3949 件のうち、3947 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.06%・Branches 95.49%・Functions 99.18%・Lines 99.04%
- 新しいテスト（部品の 9 件・SC-06-3 の単体・UC-06 の E2E）は、実装の前に書き、失敗を確認してから実装した（SC-07 の通知の単体は、置き換えの前の実装で、失敗することを確認した。UC-06 の E2E は、SC-06-3 の変更を戻して、失敗することを確認した）
- E2E: 影響するファイル（UC-05・06・07・10・11・12・14・15〔2 ファイル〕・16・17・18・19・21・22・23・24 と、シナリオ 7 件〔configuration-changes・criteria-change・dialogs・entry-category・entry-slider・manual-entry-sharing・user-onboarding〕）の 592 件のうち、589 件が成功した（`E2E_PORT_OFFSET=10000`・`10100` の 2 インスタンスを同時に実行。233 件が 10.7 分、359 件が 16.0 分）。残る 3 件（UC-16 の 2 件・UC-19 の 1 件）は、30 秒のタイムアウトで失敗した（2 インスタンスと、ほかの検査〔lint・テストの一覧の取得〕を同時に動かした負荷の下。UC-16 の 1 件は、`locator.click` のタイムアウト）。**この 3 件を単独で再実行し、すべて成功した（14.9 秒）**。期待値・許容時間は、緩めていない。**E2E の全体（946 件）の手元の実行は、していない**。CI（`ci:full`）で確認する
- 負荷テスト（`pnpm test:stress`）: 4 件が成功（2.1 分。許容は緩めていない）。実行後、`test-result/stresstest.result.log` を、`git checkout` で戻した
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 全件の E2E（CI で確認）、画面の目視（ライト・ダーク・スマートフォン幅の見た目。UC-06 の E2E は、375px 幅のスクロールを確認しているが、目視はしていない）、スクリーンリーダーでの読み上げ（`role="status"` の通知）、AWS・実機

## 73. 一覧の共通部品（絞り込みの枠・条件のクリア・ページ送りの表示範囲）・設備の選択肢の種別・ハウスの指定の配下（#152 の PR 1。SC-07-3・SC-07-8・SC-06-8・SC-09-7 の代替）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、`vitest list` を 3977 件（+30 件）、`playwright test --list` を 956 件（+10 件）にした。Issue #152 の方針（承認済み）: 一覧の絞り込みの共通の部品（適用中の条件の数・条件のクリア・狭い幅での折りたたみ・ページ送りの表示範囲）を、SC-05・SC-07・SC-08・SC-09・SC-11 に適用した。設備の選択肢に種別（ロボット・センサー）を付け（SC-06-8・SC-07-8）、手動入力の一覧（`GET /manual-entries`）で、ハウスを指定すると、配下のロボット・センサーの入力も含める（SC-09 と同じ）。

### 73.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/list-filter-parts.test.tsx`（新規。12 件） | 絞り込みの枠（`FilterPanel`）・ページ送り（`Pager`）の表示範囲・設備の選択肢の表示（`equipmentOptionLabel`）・データ入力のフォーム（SC-06-8） | 適用中の条件が 0 件なら、条件の数を示さず、条件のクリアは選べないこと。1 件以上なら「適用中の条件 N 件」を示し、クリアで `onClear` を呼ぶこと。開閉のボタンが、閉じた状態（`aria-expanded=false`・`data-open=false`）から始まり、押すと開く（名前が「絞り込みを開く」→「閉じる」）こと。項目は、閉じていても DOM に残り、絞り込みの並び（`filter-bar`）のままであること。ページ送りが、ページの大きさと件数から「21〜40 件目」（2 ページ目・20 件）・「41〜47 件目」（最後のページ・7 件）・「1〜1 件目」を示すこと。件数 0・ページの大きさ／件数なしでは範囲を示さず、総件数・総ページを示さないこと。ページの番号の要素（`pager-page`）と前へ・次へは、そのままであること。設備の選択肢が、ハウスは名称のまま、ロボット・センサーは字下げ＋種別（「（ロボット）」「（センサー）」）であること。データ入力のフォームの設備の選択肢が、種別つきであること |
| `tests/unit/frontend/list-filter-pages.test.tsx`（新規。13 件） | 各画面への適用（SC-07・SC-08・SC-09・SC-05・SC-11） | SC-07: 設備の絞り込みの選択肢が種別つきであること。キーワードの対象（設備名・カテゴリ・入力者・備考・入力項目の名称と値）を説明文に示すこと。適用中の条件の数（絞り込み・並べ替えのうち、初期値と違うもの）を示し、条件のクリアで URL のクエリが空になり、API の条件（キーワード・カテゴリ・設備）が外れ、並べ替えが初期値（計測日時・降順）に戻ること。並べ替えを既定の値にしたクエリは、条件に数えないこと。ページ送りの表示範囲が「1〜2 件目」→「21〜22 件目」になること。SC-08・SC-09・SC-05: 条件の数と条件のクリア（SC-09 は、クリアで日時順の API に戻ること）、表示範囲。SC-05: 「既読にする」の操作が、絞り込みの枠の外にあること。SC-11: ログの条件（設備・結果・期間）の数と、クリア（ほかのクエリ `keep=1` は残ること）、表示範囲 |
| `tests/integration/manual-entry-list-facility.test.ts`（新規。4 件） | 手動入力の一覧のハウスの指定（SC-07-8） | ハウスを指定すると、ハウス自身と配下のロボット・センサーの入力を返し、ほかのハウスの入力を含めないこと。ロボット・センサーを指定すると、その設備の入力だけ。ハウスの指定を、カテゴリ・キーワードの絞り込みとあわせて使えること。指定がなければ全設備 |
| `tests/e2e/UC-18-manage-entries.ts`（4 件） | SC-07・SC-08 | 設備の選択肢（種別つき）と、ハウスを選ぶと配下の入力（3 件）も含めること。キーワードの説明文。条件の数（3 件）と、条件のクリア（一覧・入力欄・URL・無効化）。変更履歴の条件の数と条件のクリア |
| `tests/e2e/UC-20-view-observations.ts`（1 件） | SC-09 | 条件の数（2 件）と、条件のクリア（計測ごとの一覧に戻り、件数が増えること） |
| `tests/e2e/UC-22-manage-notifications.ts`（1 件） | SC-05 | 条件の数（2 件）と、条件のクリア（5 件に戻ること） |
| `tests/e2e/UC-16-check-ingestion-status.ts`（1 件） | SC-11 | ログの条件の数（3 件）と、条件のクリア（設備・結果・期間・URL） |
| `tests/e2e/scenario-responsive-layout.ts`（3 件） | 狭い幅での折りたたみ | 375px・768px: 絞り込みの項目が隠れ、開閉のボタン（`aria-expanded=false`）・条件の数・条件のクリアが見え、開くと項目が見え、閉じると隠れること（開いた状態・閉じた状態のスクリーンショット）。1280px: 開閉のボタンが出ず、項目が常に見え、条件のクリアが使えること |

### 73.2 変更した既存のテスト（承認済みの仕様変更に伴う。緩和・削除・スキップなし）

| ファイル | テスト | 変更 | 理由 |
| -------- | ------ | ---- | ---- |
| `tests/unit/frontend/viewpoint-pages.test.tsx` | 対象の設備の選択肢 | `'　収穫ロボット1'`・`'　環境センサー1'` → `'　収穫ロボット1（ロボット）'`・`'　環境センサー1（センサー）'` | 設備の選択肢に種別を付ける（共通の設備ラベル。SC-06-8・SC-07-8） |
| `tests/integration/management-api.test.ts` | 入力済みデータの管理 > 絞り込み: 設備 | ハウスの指定の期待値を `['SATISFACTION']`（ハウス自身の入力だけ）→ `['SATISFACTION', 'FAILURE', 'OPERABILITY']`（配下のロボットの入力も含める）に変更。ロボットの指定（`['FAILURE', 'OPERABILITY']`）を追加 | ハウスを指定したとき、配下のロボット・センサーの入力も含める（SC-09 と同じ。SC-07-8） |
| `tests/e2e/UC-01-view-dashboard.ts`（5 箇所）・`UC-02-view-viewpoint-detail.ts`（4 箇所）・`scenario-viewpoint-drawer.ts`（1 箇所） | 対象の設備の選択（`selectOption({ label })`） | ラベルを、種別つきの表示に変更 | 同上 |
| `tests/e2e/UC-06-record-recovery.ts`・`UC-07-input-missing-data.ts`（データ入力の設備の選択肢）・`UC-12-manage-equipment.ts`（2 箇所。観点の詳細・データ入力の設備の選択肢） | 設備の選択肢の一覧（`toHaveText`） | 同上 | 同上 |
| `tests/e2e/UC-20-view-observations.ts`（`expectFiltersInside`）・`UC-22-manage-notifications.ts`（`expectFilterBarIntact`） | 絞り込みの欄が、幅に収まる・重ならない検査 | 狭い幅では、絞り込みが折りたたまれるため、開閉のボタンが見えるときは、先に開いてから、同じ検査をする（検査の内容は、変えていない） | 折りたたまれていると、項目の位置が 0 になり、検査が空振りするため。検査を保つ |

既存の期待値を足したテスト: UC-18（ページ送りの範囲。1 ページ目 1〜20 件目・2 ページ目 21〜21 件目。入力・履歴の 2 件）・UC-20・UC-22・UC-16（同。各 1 件）。

変えた語・構造（設備の選択肢のラベル・絞り込みの枠〔`filter-bar` の入れ物〕・ページ送りの表示・`GET /manual-entries` の `equipmentId`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。負荷（`tests/stress`）・スモーク（`tests/smoke`）は、設備の選択に値（ID）を、キーワードの入力にラベル（キーワード）を使っており、変更は不要だった（負荷は、実行して成功を確認した）。

### 73.3 実測

手元（Windows。2026-11-22）:

- 新しいテスト（単体 25 件・結合 4 件）は、実装の前に書き、失敗を確認してから実装した（29 件のうち 23 件が失敗。残りの 6 件は、変更前から成り立つ確認〔ハウスの名称・ロボット・センサーの指定・指定なしなど〕）。既存の結合テスト（`management-api.test.ts` の設備の絞り込み）の期待値は、API の変更の後に、更新した（全体の実行で、変更前の期待値が失敗することを確認した）
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり）: 184 ファイル・3979 件のうち、3977 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.06%・Branches 95.51%・Functions 99.18%・Lines 99.04%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンスずつ実行）: 影響するファイルの 470 件が、すべて成功。1 回目: scenario-responsive-layout・UC-16・UC-18・UC-20・UC-22 の 177 件（7.4 分）。2 回目: UC-01・UC-02・UC-06・UC-07・UC-12・UC-24・scenario-viewpoint-drawer・scenario-entry-category・scenario-manual-entry-sharing の 293 件（9.5 分）。失敗 0 件
- 負荷テスト（`pnpm test:stress`。`E2E_PORT_OFFSET=10000`）: 4 件が成功（2.6 分。許容は緩めていない。測定の NG なし）。実行後、`test-result/stresstest.result.log` を、`git checkout` で戻した
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 全件の E2E（CI で確認）、画面の目視（ライト・ダーク・スマートフォン幅の見た目。折りたたみの開閉・条件の数・クリアの配置は、E2E のスクリーンショットを撮ったが、目視はしていない）、スクリーンリーダーでの読み上げ（`aria-live` の条件の数・`aria-expanded`）、AWS・実機・スモークテスト（`tests/smoke`）

## 74. 画面名の統一（取り込み・ステータスコード）・SC-09 の「計測データ」への改名・メニューの現在地の強調（#155 の PR 1。SC-COM-2・SC-09-1・SC-COM-4）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、`vitest list` を 3991 件（+14 件）、`playwright test --list` を 957 件（+1 件）にした。Issue #155 の方針（承認済み）: 画面の見出し・リンク・案内と機能仕様書を、メニューの名前（「取り込み」「ステータスコード」「ユーザー」）にそろえた（見出し「取り込み設定・状況」→「取り込み」、リンク「取り込み設定・状況へ」→「取り込みへ」、リンク・案内の「ステータスコード管理」→「ステータスコード」「メニューの「ステータスコード」」。ユーザー〔SC-14〕は、画面がすでに「ユーザー」のため、仕様書の画面名だけを直した）。SC-09 は、手動入力も含むため、「取り込み済みデータ」→「計測データ」に改めた（メニュー・見出し・説明文・リンク「計測データ一覧へ」）。メニューの現在地の強調は、パスの前方一致にした（区切りの `/` の単位。ダッシュボード `/` は完全一致のみ）。ルートのパス・識別子・API は変えていない。

### 74.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/app-layout.test.tsx`（14 件追加） | メニューの現在地の強調（`aria-current`）。`/data-entry`・`/data-entry/list`・`/data-entry/history`・`/observations`・`/settings/equipment`・`/settings/ingestion`・`/settings/status-codes`・`/settings/users`・`/`（9 件）、メニューにない画面（4 件）、区切りの単位（1 件） | 各パスで、強調される項目が、期待する 1 つだけであること（入力データ一覧・変更履歴で「データ入力」。ダッシュボードは `/` のときだけ）。`/viewpoints/safety`・`/satisfaction`・`/settings/push`・`/notifications` では、ダッシュボードを含め、どの項目も強調しないこと。`/data-entry-x` を「データ入力」にしないこと |
| `tests/e2e/scenario-sidebar.ts`（1 件追加） | 現在地の強調（広い幅） | ダッシュボードで「ダッシュボード」だけ。8 つのパス（データ入力・入力データ一覧・変更履歴・計測データ・設定の 4 画面）を開き、強調が、期待する 1 項目だけであること。観点の詳細では、どの項目も強調しないこと |

既存のテストに足した確認: `tests/e2e/UC-18-manage-entries.ts`（入力データ一覧・変更履歴の 2 件の中に、メニューの現在地が「データ入力」だけであることの確認）、`tests/e2e/UC-20-view-observations.ts`（メニューから開く 1 件の中に、現在地が「計測データ」だけであることの確認）。

### 74.2 変更した既存のテスト（承認済みの仕様変更に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| 見出し「取り込み設定・状況」→「取り込み」: `tests/e2e/support/pages.ts`・`UC-15-configure-ingestion.ts`・`UC-16-check-ingestion-status.ts`（2 箇所）・`UC-22-manage-notifications.ts`・`scenario-responsive-layout.ts`（`heading`。部分一致の「取り込み設定」）、負荷テスト `stress-01-single-user.ts`・`stress-03-bulk-ingestion.ts`（見出しの確認・画面名の表示） | 見出しの期待値、負荷テストの画面名の表示を「取り込み」「取り込み（SC-11）」にした | 見出しを、メニューの名前「取り込み」にそろえたため（SC-COM-2） |
| リンク「取り込み設定・状況へ」→「取り込みへ」: `UC-01-view-dashboard.ts`・`UC-02-view-viewpoint-detail.ts`・`UC-04-view-recommended-action.ts`（2 箇所）、単体 `viewpoint-pages.test.tsx`（3 箇所） | リンクの名前 | 同上 |
| 「ステータスコード管理」の案内・リンク: `UC-02-view-viewpoint-detail.ts`・単体 `viewpoint-pages.test.tsx`（注記の文言を、「ステータスコード管理」→「メニューの「ステータスコード」」。部分一致の語を、より長い語に変えた〔緩めていない〕）、`UC-19-edit-criteria.ts`（リンク「ステータスコード管理へ」→「ステータスコードへ」） | 注記・リンクの文言 | 案内の画面名を、メニューの名前にそろえたため |
| 「取り込み済みデータ」→「計測データ」: メニュー・見出し・リンクの期待値（`goToMenu`・`heading`・リンク「計測データ一覧へ」）: E2E `scenario-configuration-changes.ts`・`scenario-manual-entry-sharing.ts`（2 箇所）・`scenario-responsive-layout.ts`・`scenario-sidebar.ts`・`UC-02-view-viewpoint-detail.ts`・`UC-07-input-missing-data.ts`（3 箇所）・`UC-20-view-observations.ts`・`support/pages.ts`（2 箇所）、単体 `app-layout.test.tsx`・`app.test.tsx`・`viewpoint-pages.test.tsx`、負荷テスト `stress-01〜04`（メニューの名前・見出し・画面名の表示） | 期待値の語 | SC-09 の画面名を「計測データ」に改めたため（SC-09-1） |
| テスト名・describe 名・コメントの画面名: 上のファイルに加え、`UC-08-import-robot-data.ts`・`UC-09-import-sensor-data.ts`・`UC-12-manage-equipment.ts`・`UC-14-manage-users.ts`（メニュー・画面を指す「ユーザー管理」→「ユーザー」）・`UC-18-manage-entries.ts`・`scenario-entry-slider.ts`、単体 `ingestion-page.test.tsx`・`status-codes-page.test.tsx`・`users-page.test.tsx`・`facility-access-panel.test.tsx`・`list-filter-pages.test.tsx`・`observations-page.test.tsx`・`criteria-edit-page.test.tsx`・`equipment-connection.test.tsx`、結合 `management-api.test.ts`・`manual-entry-list-facility.test.ts`、スモーク `auth-01-password-change.ts`（コメント） | 名前だけ（検証の内容は、変えていない） | 画面名の統一。テスト仕様書の本文（2〜9 章）の名前も、同じ語に更新した |

変えた語（「取り込み設定・状況」「取り込み設定」〔見出しの部分一致〕「取り込み済みデータ」「ステータスコード管理」「ユーザー管理」）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。IaC（`infra/test`）・スモーク（`tests/smoke`。コメントの 1 件を除く）には、該当がなかった。次は、画面名ではないため、変えていない: 権限・API・サービスを指す「ユーザー管理」（`user:manage`・UC-14 のサービス・結合テストの describe 名）、データの状態を指す「取り込み済みのファイル」「取り込み済みになる」（UC-08・UC-09 など）、ユースケースの題名（UC-20「取り込み済みデータを一覧で確認する」。ユースケース・要件の見直しは、この PR に含めない）。過去の章（11 章以降）の記述は、当時の名前のまま。

### 74.3 実測

手元（Windows。2026-11-22）:

- 新しいテスト（単体 14 件）は、実装の前に書き、失敗を確認してから実装した（3 件が失敗: `/data-entry/list`・`/data-entry/history`〔前方一致にしないと成り立たない〕と、`/observations`〔期待値を、改名後の「計測データ」にしていたため〕。残りの 11 件は、変更前から成り立つ確認〔完全一致で成り立つパス・強調しない画面・区切りの単位〕）。前方一致の実装のコミットでは、`/observations` の期待値を、改名の前の名前にして通し、改名のコミットで「計測データ」に変えた
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり）: 184 ファイル・3993 件のうち、3991 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.06%・Branches 95.51%・Functions 99.18%・Lines 99.04%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンスずつ実行）: 影響する 20 ファイル（scenario-sidebar・UC-18・UC-20・scenario-responsive-layout・UC-01・UC-04・UC-19・UC-22・UC-16・UC-15〔2 ファイル〕・UC-14・scenario-configuration-changes・scenario-entry-slider・scenario-manual-entry-sharing・UC-12・UC-09・UC-08・UC-07・UC-02）の 618 件のうち、1 回目は 616 件が成功し、2 件（scenario-responsive-layout の 375px・768px の「主要な画面が、横にはみ出さず、重ならずに表示できる」）が失敗した。原因は、画面一覧の見出しの期待値「取り込み設定」（部分一致）を、更新し忘れたことで、「取り込み」に直して、scenario-responsive-layout の 7 件がすべて成功した（期待値の緩和ではなく、改名への追従）
- 負荷テスト（`pnpm test:stress`。`E2E_PORT_OFFSET=10000`）: 4 件のうち 3 件が成功し、stress-01 の 1 件が、測定の NG（UC-17 の登録したコードの削除: 次の操作が可能になるまでが 3.046 秒で、許容 3 秒を超えた）。画面名とは無関係の時間のため、許容は緩めず、stress-01 を単独で 1 回再実行し、成功した（1.1 分）。実行後、`test-result/stresstest.result.log` を、`git checkout` で戻した
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 全件の E2E（CI で確認）、画面の目視（メニューの現在地の強調の見た目・ライト・ダーク・スマートフォン幅）、スクリーンリーダーでの読み上げ、AWS・実機・スモークテスト（`tests/smoke`）

## 75. ヘルプヒント（「?」）と凡例（状態・データの状態）・用語辞書（指標・入力項目の説明）（#154 の PR 2。SC-02-7・SC-09-2・SC-06-9 の一般項目）に伴う、テストの追加

この章は、1.2 節の追記のとおり、単体を +43 件（shared 16 件・frontend 27 件）、E2E を +6 件にした（この PR での増分。全体の合計は、ほかの PR のマージ後にまとめて直す）。Issue #154 の方針（承認済み）: 共通のヘルプヒント（`HelpHint`）を、ダッシュボード・観点の詳細の指標名と、データ入力の入力欄に置き、状態の凡例（ダッシュボード）とデータの状態の凡例（計測データ）を、折りたたみ式で置いた。指標の説明は、指標の定義（`metrics.ts` の `help`）、入力項目・カテゴリの説明は、`item-help.ts` に持つ。説明は、設計の定義（viewpoint・data-dictionary・用語集・ADR-0016 の D-10・ADR-0017）から書いた。D-20（コスト）・D-21（故障）・D-22（操作）・D-26（合計の項目）の項目には、付けない（#215・#217・#162 で行う）。既存のテストの変更はない（ボタンの名前を、`aria-label` ではなく、文字から決めたため、ラベルで入力欄を探す既存のテストに、ボタンが混ざらない）。

### 75.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/help-hint.test.tsx`（15 件） | ヘルプヒント（`HelpHint`）11 件、凡例（`Legend`）1 件、状態の凡例 1 件、データの状態の凡例 1 件 | はじめは閉じている（`aria-expanded=false`・説明なし）。名前は「{対象}の説明」で、`title`・`aria-label` に頼らない。押すと開き、`aria-controls` が説明を指し、もう一度押すと閉じる。入力例・用語の一覧。Esc で閉じてフォーカスを残し、外側へ伝えない（閉じているときの Esc は、外側へ伝える）。外側を押す（`pointerdown`）・フォーカスが外へ移ると閉じる。同時に開くのは 1 つ。ダイアログの中の Esc は、ヒントだけを閉じ、もう一度でダイアログが閉じる。画面の幅からはみ出す分だけ、右・左へずらす。凡例は、はじめは閉じていて、ボタンで開閉する（`aria-expanded`・`aria-controls`）。状態の凡例は、4 状態の意味（evaluation.md 2 章）、データの状態の凡例は、4 状態の意味と評価での扱い（D-10。有効・遅延は使う、欠損・不正は使わない） |
| `tests/unit/frontend/help-hint-pages.test.tsx`（12 件） | ダッシュボード 5 件（指標名のヒント・指標名のテキストが変わらない・定義のない指標にヒントがない・状態の凡例）、観点の詳細 1 件、計測データ 1 件、データ入力 5 件 | 走行停止率・MTBF・ステータス・平均処理時間のヒントと説明。`dt` のテキストは、これまでどおり。温度など定義のない指標には、ボタンがない。凡例を開くと、意味が出る。観点の詳細の根拠の指標のヒントと、主要の印。計測データの凡例（欠損は使わない・遅延は使う）。データ入力: カテゴリ（選べるカテゴリの意味）・計測日時・備考・ヒヤリハット件数・緊急停止回数・1 果実あたりの収穫時間（入力例）にヒントがあり、ラベルで入力欄を探す操作に混ざらない。コスト・故障・操作の項目（D-20・D-21・D-22）には、ボタンがない |
| `tests/unit/shared/help-dictionary.test.ts`（16 件） | 指標の説明（11 件）、入力項目の説明（5 件）、カテゴリの説明（1 件） | 定義のある指標（MTTR・MTBF・走行停止率・データ連携率・可販果率・総合満足度・ステータス）に説明があり、画面で使わない内部用語を含まない。運用コスト・取得数・温度などには付けない。説明のある入力項目は、すべてカタログにあり、手動入力できる。入力例は、保存できる範囲に収まる。ヒヤリハットの説明は、設計の定義を使う。D-20・D-21・D-22・D-26 の項目には、説明を付けない。全カテゴリに説明がある |
| `tests/e2e/UC-01-view-dashboard.ts`（3 件） | 状態の凡例、指標名のヒント、スマートフォン幅 | 「状態の見かた」を開閉し、4 状態の意味が出る。指標名の「?」で説明が開き、Esc・外側のクリックで閉じ、Enter でも開ける。375px で、説明が画面の幅に収まり、横にスクロールしない |
| `tests/e2e/UC-20-view-observations.ts`（1 件） | データの状態の凡例 | 「データの状態の見かた」を開閉し、有効・欠損・遅延・不正の意味と評価での扱いが出る |
| `tests/e2e/UC-06-record-recovery.ts`（2 件） | 入力欄のヒント | 安全情報の項目・カテゴリ・計測日時・備考の「?」の開閉・Esc・同時に 1 つだけ開くこと。1 果実あたりの収穫時間の意味と入力例。コスト・故障・操作の項目には「?」がないこと |

### 75.2 変更した既存のテスト

なし。変えた語・構造（`Field` の `help`、指標名の描画、凡例の追加）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索し、既存の期待値が変わるものがないことを、frontend の単体（885 件）の全件の実行で確認した。

### 75.3 実測

手元（Windows。2026-11-23）:

- 新しいテストは、実装の前に書き、失敗（読み込みの失敗）を確認してから実装した
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり。`origin/develop` を取り込んだ後）: 187 ファイル・4044 件のうち、4042 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.08%・Branches 95.46%・Functions 99.23%・Lines 99.06%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンスずつ実行）: 新しい 6 件と、影響する UC・シナリオ（UC-01・UC-02・UC-06・UC-07・UC-18・UC-20・scenario-responsive-layout・scenario-viewpoint-drawer・scenario-entry-category・scenario-entry-slider）の全件が成功（126 件・230 件）。途中の失敗: ① UC-01 の新しい 375px の 1 件が、説明の位置の補正を `transform` で行ったため、ページの横スクロールが残り失敗した（`left` でずらす実装に直した）。② 続いて、見えない押す範囲を疑似要素で広げたため、`shot()` のレイアウト検査（clipped-text）に掛かった（負の余白で広げる実装に直した）。③ UC-20 の新しい 1 件が、同時の負荷で、1 回目はクリックがタイムアウトした（空白の画面）。単独で再実行して成功した（許容は緩めていない）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 全件の E2E・負荷テスト（CI の `ci:full` で確認）、画面の目視（ライト・ダーク・スマートフォン幅の見た目）、スクリーンリーダーでの読み上げ、実機のタップ（iOS の Safari を含む）。

## 76. パスワード欄の共通部品（表示切替・Caps Lock の注意）とログインの初期フォーカス（#157 の PR 2。SC-01-4）に伴う、テストの追加

この章は、1.2 節の追記のとおり、単体（frontend）に 1 ファイル・26 件、E2E に 4 件を追加した（増分。全体の合計は、マージ後にまとめて直す）。Issue #157 の方針（承認済み）: パスワード欄を、共通の部品 `PasswordInput`（`src/frontend/components/password-input.tsx`）にして、ログイン・パスワードの変更・ユーザーの登録／再設定の 3 画面に適用する。表示切替（既定は非表示。`aria-pressed`・`aria-label`・`type="button"`）と、Caps Lock の注意（読み上げ用の領域 `aria-live="polite"`）を持つ。ログインには、開いたときの初期フォーカス（ユーザーIDの欄）を付ける。既存の期待値は、変えていない。

### 76.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/password-input.test.tsx`（新規。17 件） | 部品の表示切替（7 件）と Caps Lock の注意（10 件） | 既定は `type=password`・`aria-pressed=false`。ボタンは `type=button`・`aria-label` を持つ。名前に「パスワード」を含まない（欄のラベルでの検索が、欄とボタンの 2 件にならない）。押すと `type=text`・`aria-pressed=true`、もう一度押すと戻る。名前は切り替えても変わらない。表示にしても、スペルチェック・自動の大文字化は切る。2 つの欄は、独立して切り替わる。注意: 初めは出さない（読み上げ用の領域〔`aria-live=polite`〕は、常に置く）。キーを押したとき `getModifierState('CapsLock')` が真なら示す・偽なら出さない。CapsLock キーの押下でも示す。キーを離して偽になれば消える。欄から離れると消える。欄のクリックで、真なら示す。表示にしているときも示す。文言に「Caps Lock」を含む（文字で示す）。呼び出し側の `onKeyDown`・`onBlur` も実行する（ブラウザの Caps Lock の状態は、`modifierCapsLock` を持つキーイベントで再現） |
| `tests/unit/frontend/app.test.tsx`（4 件追加） | ログイン: 初期フォーカス・パスワード欄 | 開いたとき、ユーザーIDの欄にフォーカスがある。パスワードは既定で非表示で、表示切替で表示になり、送信（API 呼び出し・検証のエラー）は起きない。Caps Lock がオンのキー入力で、注意を示す。表示切替・注意は、パスワード欄だけ（ユーザーIDの欄にはない） |
| `tests/unit/frontend/change-password.test.tsx`（3 件追加） | パスワードの変更: 3 つの欄 | 現在・新しい・確認の 3 欄に表示切替があり、既定は非表示で、欄ごとに切り替わる。切替で、変更の API を呼ばない。新しいパスワードの欄で Caps Lock がオンのキー入力をすると、その欄（2 番目）にだけ注意を示す |
| `tests/unit/frontend/users-page.test.tsx`（2 件追加） | ユーザーの登録・修正のダイアログ | 登録のダイアログのパスワード欄に表示切替があり（既定は非表示）、押すと表示になる。切替で、登録の検証（必須のエラー）は起きない。修正（再設定）のダイアログのパスワード欄にも、表示切替と Caps Lock の注意がある |
| `tests/e2e/UC-13-login-logout.ts`（3 件追加） | ログイン・パスワードの変更 | ログイン画面を開くと、ユーザーIDの欄にフォーカスがある。パスワードは既定で非表示で、表示切替で表示・非表示を切り替えられる（切替ではログインを送信せず、パスワードは URL に出ない。表示にしたままでも、ログインできる）。スマートフォン幅（375px）で、切替のボタンが画面の幅に収まり、ボタンと入力欄が 44px 以上。パスワードの変更の画面の 3 欄に表示切替があり、既定は非表示で、欄ごとに切り替わる（表示にしたままでも、変更できる） |
| `tests/e2e/UC-14-manage-users.ts`（1 件追加） | ユーザーの登録のダイアログ | パスワード欄は、既定で非表示で、表示切替で表示・非表示を切り替えられる。切替では、登録せず、必須のエラーも出ない |

### 76.2 変更した既存のテスト

なし。既存のテストの期待値は、変えていない。表示切替のボタンの名前（「入力した文字を表示」）に「パスワード」を含めないことで、既存のテストの `getByLabel('パスワード')`・`getByLabelText('パスワード', { exact: false })`（部分一致）が、欄だけに一致する状態を保った。変えた構造（パスワード欄の `<input>` → `PasswordInput`。ログインのパスワード欄を `label` の入れ子から `htmlFor` へ）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`getByLabel('パスワード')`・`type="password"`・`[data-field="password"]`）。ほかの取り込み設定の認証情報の欄（`tests/e2e/UC-15-*`）は、この部品を使わない（範囲外）ため、変えていない。

### 76.3 実測

手元（Windows。2026-11-22）:

- 新しいテスト（単体）は、実装の前に書き、失敗を確認してから実装した（部品がなく、`password-input.test.tsx` は読み込みに失敗。ほかの 3 ファイルは、追加した 9 件が失敗し、既存の 53 件は成功）
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり。develop の取り込み前の状態）: 185 ファイル・4019 件のうち、4017 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.07%・Branches 95.52%・Functions 99.18%・Lines 99.05%
- develop（#163 の PR 1 まで）を取り込んだ後: フロントエンドの単体（`--project frontend`）は 48 ファイル・894 件がすべて成功。`pnpm lint`・`pnpm typecheck`・`pnpm format:check` は、終了コード 0。追加した E2E 4 件（UC-13 の 3 件・UC-14 の 1 件）は、すべて成功
- E2E（`E2E_PORT_OFFSET=10100`。1 インスタンス）: 影響する 6 ファイル（UC-13・UC-14・scenario-user-onboarding・scenario-user-menu・scenario-theme・UC-12）の 135 件のうち、1 回目は 131 件が成功し、4 件が失敗した。1 件（UC-13 の新しいテスト）は、テストの誤り（ログインの前に、ユーザーIDを入力していなかった）で、直して成功した。残りの 3 件（scenario-theme の別のコンテキスト・scenario-user-menu の項目の選択・scenario-user-onboarding の設備の行の数）は、30 秒のタイムアウト、または設備の行が 0 件（5 秒の待ち）で、ほかのセッションとの同時実行の負荷によるものと見られる。3 ファイルを、単独で再実行して、22 件すべてが成功した（期待値・許容は、緩めていない）。直した UC-13 の 1 件は、単独で成功した
- 負荷テスト（`pnpm test:stress`）: 手元では、実行していない（同時の負荷で測定が不安定になるため。CI の `ci:full` で確認する）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 全件の E2E（CI で確認）、実ブラウザでの Caps Lock の状態の取得（`getModifierState`。単体テストは、キーイベントのモックで確認。E2E は、Caps Lock の状態を再現しにくいため、確認していない）、画面の目視（目のアイコン・注意の見た目・ライト・ダーク・スマートフォン幅のスクリーンショット）、スクリーンリーダーでの読み上げ（`aria-live` の注意・切替ボタンの名前）、フォーカス時点（クリック以外）での Caps Lock の確認（ブラウザの仕様上、キー入力まで状態を取得できない）、AWS・実機・スモークテスト（`tests/smoke`）、負荷テスト

## 77. Web Push の設定（iPhone・iPad の Safari のタブでの案内・購読が無効になったときの案内・この端末へのテスト通知）（#159 の PR 3。SC-15-8・SC-15-6・SC-15-2）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、`vitest list` を +54 件、`playwright test --list` を +9 件にした。Issue #159 の方針（承認済み）: 設定画面（SC-15）で、(1) iOS・iPadOS の Safari のタブで開いているときは、「ホーム画面に追加して、アイコンから開き直してください」と案内する（SC-15-8。#154 の SC-15-4 と同一）、(2) 購読が無効になったとき、設定画面を開くと「無効になりました。もう一度有効にしてください」と示す（SC-15-6）、(3) 「テスト通知を送る」を設ける（宛先は、自分のこの端末だけ。1 分に 1 回まで。通知の記録には残さない。SC-15-2）。API を 1 つ追加した（`POST /push-subscription/test`）。

### 77.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/application/push-subscription-service.test.ts`（新規。13 件） | 購読のユースケース。無効になったことの判定（`isInvalidated`）4 件、テスト通知（`sendTest`）9 件 | 宛先を指定したときは、その端末の購読だけを見る／再度有効にすると消える／宛先を指定しないときは、有効な購読がなく無効な購読がある利用者だけ／購読がなければ false。テスト通知: この端末（購読）だけに送る（ほかの端末・利用者には送らない。TTL は 60 秒）／有効でなければ NOT_FOUND（ほかの利用者の購読の宛先も）／無効にされた購読は CONFLICT／1 分以内は RATE_LIMITED（あと何秒か）・1 分たてば送れる／端末ごと・利用者ごとの制限／制限の記録は購読の記録に残り、購読し直しても消えない／購読が無効と返ったら無効にして CONFLICT／配信の失敗・タイムアウトは SERVICE_UNAVAILABLE（内部の情報を含まない。失敗も 1 分の制限に数える） |
| `tests/unit/backend/application/push-payload.test.ts`（1 件追加） | テスト通知の本文 | 見出し「テスト通知」・識別子は固定の `test`・共有のスキーマに適合 |
| `tests/unit/backend/infrastructure/web-push-notifier.test.ts`（5 件追加） | 実配信のテスト通知（`deliverTest`） | テスト通知の本文・宛先・鍵・TTL・VAPID／鍵のない購読は本文なし／404・410 は購読が無効／503・例外・秘密鍵の未設定は配信の失敗（宛先・鍵・秘密鍵をメッセージに含めない） |
| `tests/unit/backend/infrastructure/adapters.test.ts`（2 件追加） | Web Push のダミー | テスト通知は、通知の配信の記録（`delivered`）と別に記録する・リセットで消える／停止（DOWN）で失敗・拒否（REJECT）で購読が無効（記録しない） |
| `tests/unit/frontend/push.test.tsx`（22 件追加） | `needsHomeScreen`（判定。13 件）と、設定画面（9 件） | 判定: iPhone・iPad（モバイル表示）・iPadOS（デスクトップ表示。Mac を名乗る。タッチの点数）の Safari のタブは true／Mac の Safari（タッチなし）・Android の Chrome・iPhone の Chrome・Firefox・Edge・User-Agent なしは false／ホーム画面から開いている（`navigator.standalone`・`display-mode: standalone`）・Web Push に対応しているときは false／`matchMedia` がなくても判定できる。画面: iOS のタブの案内（有効にできない）とそれ以外の未対応の文言／購読が無効になったときの案内（有効・ふつうの無効のときは出さない・もう一度有効にすると消える）／テスト通知のボタン（有効なときだけ・押すと宛先つきで API・429 のメッセージ・409 のあとに状態を取り直して「無効になりました」） |
| `tests/integration/management-api.test.ts`（8 件追加） | `POST /push-subscription/test` と、状態の `isInvalidated` | 配信の結果で購読が無効にされると `isInvalidated` が true・再購読で false／テスト通知は、この端末だけに送り 204・通知の記録を作らず、通知の配信の記録にも含めない／1 分以内は 429（あと何秒か）・1 分後に 204／有効でなければ 404／停止は 503・購読が無効と返されたら 409 で無効にする／不正な入力（URL でない・宛先なし・内部のアドレス）は 400 |
| `tests/integration/web-push-delivery.test.ts`（3 件追加） | 実配信（vapid）のテスト通知 | 宛先・鍵へ、テスト通知の本文を、TTL 60 秒で送る（通知の記録なし・ダミーには送らない）／410 は 409 で購読を無効に・503 は 503（内部の情報・宛先を含まない）／1 分以内の再送は、送らずに 429 |
| `tests/e2e/UC-23-configure-web-push.ts`（9 件追加） | iPhone・iPad の Safari のタブでの案内（5 件）、テスト通知（4 件） | User-Agent・platform・タッチの点数・standalone の差し替え（`support/push.ts` の `navigatorOverride`）で、iPhone・iPadOS の Safari のタブは案内（有効にできない）／ホーム画面から開いている（対応）は案内なしで有効にできる／ホーム画面から開いていても未対応なら、これまでの文言／Android の未対応は、これまでの文言。テスト通知: 有効なときだけボタン・押すとこの端末の購読へ送り、通知の一覧に出ない／1 分以内の再送は拒否（あと何秒か）・1 分たてば送れる／端末ごとの制限／配信の停止はエラー・購読が無効と返されたら「無効になりました」 |

既存のテストに足した確認: `tests/e2e/UC-23-configure-web-push.ts`（「購読が無効になっている…場合は、…画面の状態は「無効」になる」に、「無効になりました。もう一度有効にしてください」の確認を、「購読が自動で破棄された後も、もう一度有効にでき…」に、案内が消える確認を追加）。

### 77.2 変更した既存のテスト（承認済みの仕様変更に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/integration/management-api.test.ts`（購読の状態の 2 箇所） | 状態の応答の期待値に `isInvalidated: false` を追加 | 状態の応答に `isInvalidated` を追加した（期待値の追加。緩和なし） |
| `tests/integration/api.test.ts`（ルート一覧） | ルートの数 55 → 56。`POST /push-subscription/test` を含むことを追加。テスト名に、追加したルートを追記 | API を 1 つ追加した |
| `tests/unit/frontend/push.test.tsx`（補助） | 窓口の偽物（`fakePush`）に `needsHomeScreen` を追加。状態の応答の例（`AVAILABLE`・未対応のサーバーの例）に `isInvalidated: false` を追加 | 窓口（`PushBrowser`）・状態の応答に項目を追加した（既存のテストの期待値は変えていない） |
| `tests/integration/federation-expiry.test.ts`・`tests/integration/runtime-resilience.test.ts`（配信の偽物） | `NotifierPort` の偽物に `deliverTest` を追加（既存の期待値は変えていない） | `NotifierPort` にテスト通知の送信を追加した（型の要請） |
| `tests/e2e/support/push.ts` | `stubPush` に `navigatorOverride`（任意）を追加。`pushStatus` の型に `isInvalidated` を追加。`deliveredTestPushes` を追加 | 端末の種類の差し替えと、テスト通知の記録の確認のため（省略時は、これまでと同じ） |

変えた語・構造（`対応していません`・`push-limitation`・`push-state`・`isSubscribed`・`NotifierPort`・`createDummyWebPush`・`PushBrowser`・ルートの数）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。負荷テスト（`stress-01`）は、通知の設定を、有効にする・解除するの 2 操作だけで使い（`push-state`・`push-done`・「有効にする」「解除する」）、変えていない。IaC・スモークには、該当がなかった。

### 77.3 実測

手元（Windows。2026-11-22。ほかの作業と同時に実行）:

- 新しいテストは、実装の前に書いた。実装を外した状態（`git stash` で `src/` を戻した状態）で、単体の 4 ファイルを実行し、39 件が失敗することを確認してから、実装した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 185 ファイル・4050 件のうち、4048 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.05%・Branches 95.5%・Functions 99.15%・Lines 99.03%。
- E2E（`E2E_PORT_OFFSET=10200`。1 インスタンス）: `UC-23-configure-web-push.ts` の 40 件のうち、38 件が成功、2 件が失敗した（`page.goto` の中断・ヘッダーの表示待ちの 30 秒のタイムアウト。同時の負荷による。操作の前の失敗）。失敗した 2 件を、単独で再実行して、2 件とも成功した。`scenario-outage-recovery.ts`（SC-15 を使うシナリオ）の 1 件も成功。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E・CSP のテスト（CI で確認）、画面の目視（ライト・ダーク・スマートフォン幅の見た目。E2E のスクリーンショットは撮ったが、目視はしていない）、スクリーンリーダー、**実機（iPhone・Android）での、案内の表示・テスト通知の受信**、**実際の Web Push の配信（`WEB_PUSH_DELIVERY=vapid`）**、AWS（実機確認はユーザーの作業）

## 78. 判断基準の版つき更新（同時編集の検出。`If-Match`・`ETag`。409・428。#165 の PR 1。SC-13-1）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体・結合を +19 件、E2E を +2 件にした。Issue #165 の方針 1（承認済み）: 判断基準の更新（`PUT /viewpoints/{viewpointId}/criteria`）と既定値へ戻す（`POST /viewpoints/{viewpointId}/criteria/reset`）を、`GET` の応答の `ETag`（内容のハッシュ。版・変更日時を含む）を `If-Match` に付ける条件付き更新にした。`If-Match` がなければ 428（`PRECONDITION_REQUIRED`）、現在の版と一致しなければ 409（`CONFLICT`。保存しない）。画面は、読み込んだ ETag を保持して送り、409 のときは「他の管理者が変更しました。読み込み直してください」と「読み込み直す」を示す。API の契約変更（リクエストヘッダー）で、DB の変更・費用の変化はない。

### 78.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/management-api.test.ts`（10 件追加。「版つき更新（SC-13-1）」） | `GET` が ETag を付け、If-None-Match に 304 を返す | ETag が 32 桁の 16 進を引用符で囲んだ形であること。同じ ETag を If-None-Match に付けると 304 |
| | If-Match がない更新は 428 | `code` が `PRECONDITION_REQUIRED`。保存されない（版 `DEFAULT` のまま） |
| | 現在の版と一致しない If-Match の更新は 409 | `code` が `CONFLICT`。保存されない |
| | 一致する If-Match の更新は成功。弱い比較の接頭辞（`W/`）つきでも一致 | 200 |
| | ワイルドカード（`*`）は条件として受け付けない | 409。保存されない |
| | 更新すると版（ETag）が変わる。同じ内容で更新し直しても変わる | 既定値・1 回目・2 回目の 3 つの ETag が、すべて異なる |
| | 既定値へ戻しても、版（ETag）が変わる | 変更後の ETag と、既定値へ戻したあとの ETag が異なる |
| | ほかの変更（リポジトリの保存済みの判断基準の書き換え）でも、版（ETag）が変わる | 書き換えの前後で ETag が異なる |
| | 2 人が同じ版を読み、先に保存すると、後の保存は 409。先の変更は上書きされない | 先は 200・後は 409。保存済みの条件名が先のもの。読み込み直した版なら、保存できる（200） |
| | 既定値へ戻す操作も同じ扱い | If-Match がなければ 428、古い版なら 409（戻らない）、一致すれば 200 |
| `tests/unit/frontend/api-client.test.ts`（4 件追加。「版つき更新」） | `requestWithEtag` が、本文と応答の ETag を返す（なければ undefined） | 2 つの応答（ETag あり・なし） |
| | 304 でも、現在の版（ETag）を返す | 前回の ETag で 304 になったときも、同じ ETag |
| | `ifMatch` を指定すると If-Match ヘッダーに付ける。指定しなければ付けない | 付く（`"v1"`）・付かない（null） |
| | 409 は `ApiError`（`CONFLICT`）にする | `status` 409・`code` `CONFLICT` |
| `tests/unit/frontend/criteria-edit-page.test.tsx`（5 件追加。「版つき更新」） | 保存は、読み込んだ ETag を If-Match に付けて送る | PUT の If-Match が `"etag-1"` |
| | 既定値へ戻す操作も、読み込んだ ETag を If-Match に付ける | POST の If-Match が `"etag-2"` |
| | 保存が 409 なら、その旨と「読み込み直す」を示す。読み込み直すと、最新の内容・版で保存できる | `role="alert"`・文言・ボタン。読み込み直すと、版 v3・値 70・案内が消える。2 回目の PUT の If-Match が新しい ETag |
| | 既定値へ戻す操作が 409 でも同じ案内（確認のダイアログは閉じる） | 案内・ボタンが出る。ダイアログがない |
| | 409 以外のエラーには、「読み込み直す」を示さない | 500 のとき、メッセージだけ |
| `tests/e2e/UC-19-edit-criteria.ts`（2 件追加。「事後条件」の中） | 同時編集の検出: 2 人の管理者（別のブラウザ）が同じ判断基準を開き、先に保存すると、後から保存した人に案内を示す。読み込み直せば保存できる。先の変更は上書きされない | 案内の文言・ボタン・保存済みの値（API）・読み込み直したあとの版 CUSTOM-1・もう一度の保存で CUSTOM-2 |
| | 同時編集の検出: 既定値へ戻す操作も、先に変更されていれば、戻さず、案内を示す | 案内。API で版 CUSTOM-2 のまま |

### 78.2 変更した既存のテスト（承認済みの API の契約変更〔If-Match 必須〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/integration/management-api.test.ts`（「判断基準の編集」の既存の 6 件: 既定値を返し変更すると…・既定値へ戻す・不正な入力 9 件〔`it.each`〕・上限型・下限型の大小関係・評価が失敗しても保存は成功） | 更新・既定値へ戻す呼び出しを、現在の版（`GET` の ETag）を If-Match に付ける補助（`put`・`reset`）に変えた。期待値は変えていない | If-Match が必須になったため（付けないと 428）。存在しない観点の 404 の確認は、If-Match なしのまま（観点の確認が先） |
| `tests/integration/federation-scope.test.ts`（1 件） | 判断基準の更新に、現在の ETag を If-Match に付けた。更新が 200 であることの確認を足した | 同上。更新が、静かに失敗して、確認の意味がなくならないようにするため |
| `tests/e2e/UC-19-edit-criteria.ts`（`saveLongCriteria`。最大長の判断基準を API で保存する補助。幅の確認の 7 件が使う） | 読み込んだ応答の ETag を If-Match に付けて保存する | 同上 |
| `tests/e2e/support/app.ts`（`api`） | 任意のヘッダーを渡せる引数を追加した（既存の呼び出しは変わらない） | If-Match を付けるため |
| `tests/support/frontend.ts`（`FakeRequest`） | `ifMatch`（If-Match の値）を追加した | 画面の単体テストで、送った版を確かめるため |

変えた語・API（`/criteria`・`criteria/reset`・`updateCriteria`・`resetCriteria`・`getCriteria`）で、単体・結合・E2E・負荷（`tests/stress`）・スモーク・IaC（`infra/test`）のテストを検索した。ほかのテストは、画面の操作（If-Match は、画面が付ける）か、サービスの直接の呼び出し（サービスの契約は変えていない）のため、変更は不要だった。権限のない利用者の 403 の確認（UC-19）は、If-Match の確認より前に権限を確かめるため、変更していない。

### 78.3 実測

手元（Windows。2026-11-22）:

- 新しいテストのうち、結合・単体の 19 件は、実装の前に書き、失敗を確認してから実装した（結合 9 件が失敗〔428・409 の期待・ETag の付与・版の変化〕。画面・API クライアントの単体は、実装に着手した段階で、画面の呼び出しの型が変わり、既存の確認とともに失敗した）。E2E の 2 件は、実装のあとに書いて、成功を確認した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり。ほかの作業と同時に実行）: 1 回目（`develop` の取り込み前）は、184 ファイル・4012 件のうち、4009 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）、1 件が失敗した（`infra/test/bundle-lambda.test.ts` の 1 件。esbuild のバンドルが、30 秒の許容を、負荷で超えた。単独で再実行して、4 件すべて成功した。許容は緩めていない）。最後に `develop` を取り込んだあとの再実行は、185 ファイル・4048 件のうち、4046 件が成功、2 件スキップ、失敗 0 件（カバレッジ: Statements 99.08%・Branches 95.48%・Lines 99.06%）。
- E2E（`E2E_PORT_OFFSET=10300`。1 インスタンス）: 影響する 2 ファイル（`UC-19-edit-criteria.ts`・`scenario-criteria-change.ts`）の 54 件が、すべて成功（失敗 0・スキップ 0）。新しい 2 件を含む。`develop` を取り込んだあとにも、同じ 2 ファイルを再実行して、54 件が成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 負荷テスト（手元では実行しない。CI の `ci:full` で確認）、全件の E2E（CI で確認）、画面の目視（競合の案内の見た目・ライト・ダーク・スマートフォン幅）、スクリーンリーダーでの読み上げ、AWS・実機（実際の配信経路で `ETag`・`If-Match` が、そのまま届くこと〔配信の途中で弱い ETag に変わっても一致する実装にしてある〕）、スモークテスト（`tests/smoke`）

## 79. 親のハウスの付け替えの確認（影響の説明。キャンセルで修正に戻る。親を変えない修正は確認しない）（#163 の PR 1。SC-10-7）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、単体（frontend）を 8 件、E2E を 2 件、追加した。Issue #163 の方針（承認済み）: 設備の修正のダイアログで、ロボット・環境センサーの親のハウスを変えて保存するとき、保存の前に、確認のダイアログ（`ConfirmDialog` の `details`・`notes`。#153）を、修正のダイアログの前面に示す。変更前・変更後のハウスの名称（ID でなく）と、影響（閲覧の割り当て・ハウスの評価・通知・過去の評価）を示す。キャンセル・Esc は、保存せず、修正のダイアログに戻る。親を変えない修正は、確認を出さない。API・DB は変えない（機能仕様書 3.9「修正の確認」）。

### 79.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/equipment-page.test.tsx`（8 件追加） | 親のハウスを変えて保存すると、確認を示す（1 件）。確認でキャンセル（1 件）。確認で Esc（1 件）。確認で確定（1 件）。親を変えない修正（名称だけ。1 件）。親を変えてから元に戻した修正（1 件）。入力に誤りがある（名称が空。1 件）。確定した保存が失敗（1 件） | 確認: 見出し「親のハウスを変更しますか」、対象（設備名）・変更前・変更後のハウスの名称（ID を含まない）、「親のハウスをハウス1からハウス2に変えます。閲覧できる利用者（割り当て）と、ハウスの評価が変わります」、2 つの注記（この設備のデータは、新しいハウスの配下のものとして評価される／通知と過去の評価は、元のハウスのまま残る）。確認の前は `PUT` しない。キャンセル: `PUT` せず、確認が消え、修正のダイアログに、入力（名称・親のハウス）が残る。Esc: 確認だけが閉じ、修正のダイアログは残る。確定: `PUT /equipment/ROBOT-01` が 1 回、本文は `{ name, facilityId: 'HOUSE-02' }`。「修正しました」を示し、ダイアログが閉じる。親を変えない・元に戻した修正: 確認なしで `PUT` が 1 回。入力エラー: エラーが先で、確認も `PUT` もない。失敗: 確認が閉じ、修正のダイアログにエラー（`role="alert"`）を示す |
| `tests/e2e/UC-12-manage-equipment.ts`（2 件追加） | 親のハウスを変えるときの確認（内容の確認とキャンセル）。親を変えない修正は、確認を出さない | 確認の見出し・対象・変更前（ハウス1）・変更後（Bハウス）・影響・2 つの注記（ID の HOUSE-B を含まない）。キャンセルで、確認が閉じ、修正のダイアログに、選んだ親のハウスが残り、「修正しました」は出ない。修正をやめると、階層は、ハウス1 の直下に、ロボット・センサーのまま。名称だけの修正は、確認なしで「修正しました」 |

### 79.2 変更した既存のテスト（承認済みの仕様変更に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/e2e/UC-12-manage-equipment.ts` の「ロボットを別のハウスへ移せる（親のハウスの変更）」（テスト名に「確認のダイアログで確定する。Issue #163」を追記） | 保存のあとに、確認のダイアログ（見出し・「親のハウスをハウス1からBハウスに変えます」の文言）を確認し、「親のハウスを変更して保存」で確定する手順を足した。保存後の期待値（「修正しました」・階層の並び）は、変えていない | 親のハウスを変えて保存するときは、確認を挟むため（承認済みの仕様変更） |

変えた語・構造（修正のダイアログで親のハウスを変える操作）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。修正のダイアログで親のハウスを選び直すテストは、上の E2E の 1 件だけだった（`UC-15`・`scenario-user-onboarding`・負荷テスト `stress-01` の「親のハウス」の選択は、登録のダイアログ。確認の対象外）。結合テスト `management-api.test.ts`・`facility-scope-api.test.ts`（API）は、画面を経由しないため、変更していない。

### 79.3 実測

手元（Windows。2026-11-22）:

- 新しいテスト（単体 8 件）は、実装の前に書き、失敗を確認してから実装した（8 件のうち 5 件が失敗: 確認を示す・キャンセル・Esc・確定・失敗。残りの 3 件〔親を変えない・元に戻した・入力エラー〕は、変更前から成り立つ、確認を出さないことの確認）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり。ほかの作業と同時に実行）: 184 ファイル・4001 件のうち、3998 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）、1 件が失敗（`infra/test/bundle-lambda.test.ts`。esbuild のバンドルが、同時の負荷で、許容 30 秒を超えた）。許容は緩めず、単独で再実行し、4 件すべて成功した。この PR の変更とは関係しない
- E2E（`E2E_PORT_OFFSET=10400`。1 インスタンス）: 影響する `UC-12-manage-equipment.ts` の 39 件が、すべて成功（失敗 0 件。2.7 分）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 手元の負荷テスト（`pnpm test:stress`）は、実行していない（CI の `ci:full` で確認）
- **未確認**: 全件の E2E（CI で確認）、画面の目視（確認のダイアログが、修正のダイアログの前面に出る見た目・ライト・ダーク・スマートフォン幅。E2E のクリックは、前面に出ていることを前提に成功している）、スクリーンリーダーでの読み上げ、AWS・実機・スモークテスト（`tests/smoke`）

## 80. 連携の結果の語の統一（「成功」を「送信済み」に）と、連携の保留の説明（#164 の PR 1。SC-11-4・SC-11-10）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、単体（frontend）を 2 件追加した。Issue #164 の方針（承認済み）: SC-11 の「農業情報基盤への連携」の連携の結果の語を、連携キューの状態の語（送信済み・失敗・保留・期限切れ）にそろえた（「成功」を「送信済み」にした。一般ユーザー向けのハウス別の記録も同じ。取り込みの結果の「成功」は変えない）。連携の説明文に、保留になる場合（農業情報基盤の停止中、または接続先が未設定・無効のとき）と、復旧後に送ること・破棄の期限（既定 30 日）を足した（ADR-0016・ADR-0024 の記載、`ngsi-ld-federation.ts` の「連携先が未設定・無効 → 保留」と合うことを確認した）。API・DB の変更はない。

### 80.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/ingestion-page.test.tsx`（2 件追加） | 連携の結果の語（SC-11-4） | 結果が `SENT`・`FAILED`・`HELD`・`EXPIRED` の 4 行の結果の欄が、「送信済み」「失敗」「保留」「期限切れ」であり、連携キューの件数の見出しの語と同じであること |
| 同上 | 連携の説明（SC-11-10） | 説明文が、「農業情報基盤が停止中、または接続先が未設定・無効のときも、保留に」「復旧後」「既定 30 日」を含み、結果の語に「（成功」を使わないこと |

既存のテストに足した確認: `tests/e2e/UC-16-check-ingestion-status.ts` の E16-016（農業情報基盤が停止しているときの保留）に、連携の説明が、保留になる場合と期限を示すことの検証を追加した（件数の変更なし）。

### 80.2 変更した既存のテスト（承認済みの仕様変更に伴う。緩和・削除・スキップなし）

| ファイル | テスト | 変更 | 理由 |
| -------- | ------ | ---- | ---- |
| `tests/unit/frontend/ingestion-page.test.tsx` | 取り込みのログと、連携の状況を表示する（U-ingestion-page-002） | 連携の 1 行目の結果の期待値 `成功` → `送信済み`（`成功` を含まないことの確認を追加） | 連携の結果の語を、連携キューの状態の語にそろえる（SC-11-4） |
| `tests/unit/frontend/facility-ingestion-view.test.tsx` | 取りこみの参照権限がなければ、ハウス別の記録を表示する | ハウス別の連携の 1 行目の期待値 `成功` → `送信済み`（`成功` を含まないことの確認を追加） | 同上 |
| `tests/e2e/UC-11-federate-data.ts`（2 箇所。E11-001・連携の復旧後の確認） | 連携の結果の欄（`.log-result`） | `成功` → `送信済み`。E11-001 の名前の「成功を記録する」→「送信済みを記録する」 | 同上 |
| `tests/e2e/UC-12-manage-equipment.ts`（1 箇所）・`scenario-outage-recovery.ts`（1 箇所）・`scenario-scheduled-ingestion.ts`（1 箇所） | 連携の結果の欄（`.log-result`） | `成功` → `送信済み` | 同上 |
| `tests/e2e/UC-16-check-ingestion-status.ts`（3 箇所。E16-015・E16-018・一般ユーザー以外の閲覧者） | 連携の結果の欄（`.log-result`） | `成功` → `送信済み`。E16-015・E16-018 の名前の「「成功」を記録」→「「送信済み」を記録」 | 同上 |

変えた語（連携の結果の「成功」）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。結合・負荷・スモーク・IaC は、連携の結果の語を画面で検査しておらず（結合は API の値 `SENT` を検査。負荷は、画面の項目の ID と操作を使う）、変更は不要だった。取り込みの結果の「成功」（`equipment-result-*`・取り込みのログの `.log-result`・即時取得の結果）は、別の語で、変えていない。

### 80.3 実測

手元（Windows。2026-11-22。ほかの作業が同時に動いており、負荷が高い状態）:

- 新しいテスト（単体 2 件）と、変更した単体 2 件は、実装の前に書き、失敗を確認してから実装した（新しい 2 件と、変更した 2 件〔ingestion-page・facility-ingestion-view〕が失敗。実装後、44 件〔2 ファイル〕が、すべて成功）。新しい 2 件のうち、説明文の検査は、最初の実装で、「送信に成功したら」の動作の説明の「成功」まで、禁止する書き方になっていたため、結果の語の「（成功」だけを禁止するように、検査の書き方を直した（期待値の緩和ではない）
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 184 ファイルのうち 183 が成功。3995 件のうち、3992 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）、1 件が失敗（`infra/test/bundle-lambda.test.ts` の「TypeScript のハンドラを、依存なしの 1 ファイルにまとめる」。esbuild のまとめが、負荷で 30 秒の許容を超えた〔64 秒〕）。このファイルを、単独で 2 回再実行しても、同じ許容の超過で失敗した（1 回目: 1 件失敗・3 件成功〔109 秒〕、2 回目: 2 件失敗・2 件成功〔104 秒。1 件が約 31 秒〕）。この変更は、`infra/` を変えておらず、許容は緩めていない。CI で確認する
- E2E（`E2E_PORT_OFFSET=10500`。1 インスタンス）: UC-16・UC-11・scenario-outage-recovery・scenario-scheduled-ingestion・UC-12 の 85 件のうち、84 件が成功、1 件が失敗（UC-11 の E11-001。`/settings/ingestion` の最初の表示が、30 秒の許容を超えた）。失敗した 1 件を、単独で再実行して、成功した（1.5 分）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。同時の負荷で測定が不安定になるため、CI の `ci:full` で確認）、全件の E2E（CI で確認）、IaC の `bundle-lambda.test.ts`（手元では、負荷で許容を超えた。CI で確認）、画面の目視（連携の説明文・結果の語。ライト・ダーク・スマートフォン幅）、スクリーンリーダー、AWS・実機・スモークテスト（`tests/smoke`）

## 81. 失敗したファイルの表示（取り込みのログの失敗の行に、設備名と、設備のファイルのパス〔管理者のみ〕）（#164 の PR 2。SC-11-6 の残り）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、単体（frontend）を 7 件、結合を 2 件、E2E を 3 件、追加した。Issue #164 の方針（承認済み）: SC-11 の取り込みのログの、**失敗の行**に、設備名と、その設備のファイルのパスを示す。ファイルのパスは管理者の画面だけで、一般ユーザーには、ハウス名と結果だけ（FR-9.8・ADR-0013）。着手時の確認: 取り込みのログは、設備ごとの失敗を、`equipmentId` で持つ（#201・#367）。ファイルのパスは、ログには記録がなく、設備の項目（`sourceFilePath`）にあり、管理者の `GET /ingestion/settings` が、すでに返している。そのため、API・ログの項目・保存するデータの変更はなく、画面で、ログの設備の識別子と、設備の現在のファイルのパスを突き合わせた。ログの時点のパスは持たないため、「ファイルのパス（現在の設定）」と示す。設備の一覧にない設備は、「（削除済みの設備）」と示す（識別子・パスは示さない）。

### 81.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/ingestion-page.test.tsx`（6 件追加） | 失敗の行の設備とファイルのパス（管理者の画面） | 失敗の行に、設備名と「ファイルのパス（現在の設定）: /data/robot-1.json」を示し、接続先のホスト名・ポートは含まない（1 件）。成功・一部成功の行は、設備名だけ（1 件）。設備にファイルのパスがなければ「ファイルのパスは未設定です」（1 件）。削除済みの設備（設備の一覧にない）は「（削除済みの設備）」で、識別子・パスを示さない（1 件）。設備に結びつかない失敗は「—」で、パスなし（1 件）。設備の状況の応答を取得するまでは、削除済みと示さない（1 件） |
| `tests/unit/frontend/facility-ingestion-view.test.tsx`（1 件追加） | 一般ユーザー向けの記録 | 失敗の行にも、ファイルのパス・「削除済みの設備」・設備の識別子を示さない（ハウス名・取り込み元・結果だけ） |
| `tests/integration/facility-log-api.test.ts`（2 件追加） | 失敗の行のファイルのパスの権限（API） | 一般ユーザーの `GET /ingestion/facility-logs` は、設備のファイルのパス・設備の識別子・`equipmentId`・`sourceFilePath` を返さない（失敗の記録は、ハウスと結果だけ）（1 件）。管理者には、失敗のログの `equipmentId` と、設備の状況（`GET /ingestion/settings`）の `sourceFilePath` を返し、ログ自体には、パスを含まない（1 件） |
| `tests/e2e/UC-16-check-ingestion-status.ts`（3 件追加） | 失敗の行の設備名とファイルのパス（管理者）、パスの変更・設備の削除、一般ユーザー | 壊れたファイルの失敗の行に、「収穫ロボット1」と「ファイルのパス（現在の設定）: /robot/robot-sample-003-broken.json」を示し、ホスト名（127.0.0.1）は示さない。成功の行は、設備名だけ（1 件）。設備のファイルのパスを変えると、現在のパスを示し、設備を削除すると「（削除済みの設備）」で、識別子・パスを示さない（1 件）。一般ユーザーには、失敗の行にも、ハウス名と失敗だけで、パス・「ファイルのパス」の語を示さない（1 件） |

### 81.2 変更した既存のテスト（承認済みの仕様変更に伴う。緩和・削除・スキップなし）

| ファイル | テスト | 変更 | 理由 |
| -------- | ------ | ---- | ---- |
| `tests/e2e/UC-08-import-robot-data.ts` | 設備ごとの接続: 1 つのファイルサーバーの停止が、ほかの設備の取り込みを止めない（Issue #367。ADR-0026） | 失敗の設備の行の「ファイルのパスを含まない」の検査（`failure` の行全体に `not.toContainText(SECOND_PATH)`）を、**エラー内容の欄**（8 列目）に絞った。行全体の「接続先のホスト名（127.0.0.1）を含まない」の検査は、そのまま。失敗の行の設備の列に、設備のファイルのパス（現在の設定）を示すことの検査（`ingestion-log-path`）を足した | 失敗の行の設備の列に、設備のファイルのパスを示すため（Issue #164。承認済みの仕様変更）。失敗の理由（エラー内容）に、ファイルのパス・接続先を含まないことは、変わらず検査している |

変えた構造（取り込みのログの設備の列。失敗の行）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。**行にパス・ホスト名が出ないこと**を検査しているものも検索した（`not.toContainText`・`not.toHaveText`・`toBeHidden`・`toHaveCount(0)` のうち、ファイルのパス・ホスト名・接続先を対象にしたもの）。取り込みのログの行を対象にしていたのは、上の 1 件だけだった（`UC-15-configure-file-server-connection.ts`・`UC-15-configure-ingestion.ts` の同種の検査は、接続テストの結果の表示が対象）。設備の列を検査するもの（`ingestion-page.test.tsx` の設備名・「—」、`UC-16` の `td` の 3 列目〔設備〕）は、成功の行・設備に結びつかない行の表示で、変わらない。負荷テスト・スモーク・IaC は、この列を検査していない。

### 81.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている状態）:

- 新しいテストは、実装の前に書き、失敗を確認してから実装した。単体 6 件（`ingestion-page.test.tsx`）のうち、失敗の行にパスを示す・パス未設定・削除済みの設備の 3 件が失敗した（残りの 3 件〔成功の行・設備に結びつかない失敗・応答の取得前〕は、変更前から成り立つ、表示しないことの確認）。E2E は、実装を外した状態で 3 件のうち 2 件が失敗した（一般ユーザーの 1 件は、変更前から成り立つ）。一般ユーザー向けの単体 1 件・結合 2 件は、API・一般ユーザーの画面を変えないため、変更前から成功する（権限の回帰の確認）
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 184 ファイルすべて成功。4012 件のうち、4010 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）、失敗 0 件。終了コード 0
- E2E（`E2E_PORT_OFFSET=10500`。1 インスタンス。CI の `e2e` で、UC-08 の既存の検査〔失敗の行にファイルのパスを含まない〕が失敗したため、取り込みのログの行を検査する E2E を、すべて実行した）: UC-08・UC-09（51 件）、UC-15（2 ファイル）・UC-24・UC-05・UC-16（計 102 件）、UC-12・scenario-outage-recovery・scenario-scheduled-ingestion（41 件）が、すべて成功（失敗 0 件）。`develop`（#539・#541）を取り込んだあとに実行した
- 取り込み後の確認: `pnpm lint`・`pnpm typecheck`・`pnpm format:check` 成功（終了コード 0）。関連する単体・結合（4 ファイル・78 件）成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 手元の負荷テスト（`pnpm test:stress`）は、実行していない（CI の `ci:full` で確認）
- **未確認**: 全件の E2E（CI で確認）、画面の目視（失敗の行の設備名の下のファイルのパスの見た目・長いパスの折り返し・ライト・ダーク・スマートフォン幅〔カード表示〕）、スクリーンリーダー、AWS・実機・スモークテスト（`tests/smoke`）

## 82. ログイン後の戻り先の検証（`safeNextPath`）と、ログイン後の遷移の 1 か所化（#460。SC-01）に伴う、テストの追加

この章は、1.2 節の追記のとおり、単体（frontend）に 30 件、E2E に 7 件を追加した（増分。全体の合計は、マージ後にまとめて直す）。Issue #460 のバグ: (1) `safeNextPath` が、`/` で始まり `//` で始まらないことだけを見るため、バックスラッシュ（ブラウザが `/` として解釈する）を含む値が通り、`history.replaceState` が別のオリジンを拒否して例外になる。(2) ログイン後の遷移が 2 か所（`app.tsx` の `Redirect` と、`LoginPage` の `navigate`）にあり、競合する。修正: `safeNextPath` を `new URL(next, window.location.origin)` で解釈し、origin の一致と、ログイン画面（`/login` とその下）でないことを確かめる。遷移は、ログイン済みの `LoginPage` の `useEffect` の 1 か所にする（ログイン済みでログイン画面を開いたときも、戻り先、なければダッシュボードへ 1 回だけ）。

### 82.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/app.test.tsx`（25 件） | `safeNextPath` の表 | 正常（`/notifications`・クエリ・ハッシュつき・観点の詳細・`/`・`/%5Cx`〔デコードしない。パスの文字そのもの〕）は、そのまま返す。拒否してダッシュボード（`/`）を返す値: バックスラッシュ 1 つ・2 つ・バックスラッシュとタブ、タブ・改行を挟んだ `/`、`//x`、`//[`（URL として解釈できない）、`https://`、同じ origin の絶対 URL、`javascript:`、`data:`、スキームなしの相対パス、先頭が空白、`/login`・クエリ・末尾のスラッシュ・その下・`/a/../login`・ハッシュつき、空、null |
| 同上（5 件） | ログイン後の遷移 | 戻り先（クエリ・ハッシュつき）へ、`history.replaceState` を 1 回だけ呼んで移る。戻り先がバックスラッシュを含むときは、ダッシュボードへ、1 回だけ移り、エラーを表示しない。ログイン済みでログイン画面を開くと、戻り先へ 1 回だけ移る。戻り先がなければ・安全でなければ、ダッシュボードへ移る（エラーを表示しない） |
| `tests/e2e/UC-13-login-logout.ts`（7 件） | 戻り先 | クエリなしの保護された画面（`/notifications`）から、ログイン後に、その画面へ戻る（`replaceState` の記録: 誘導の 1 回と、戻り先への 1 回）。安全でない戻り先 5 件（バックスラッシュ 1 つ・2 つ、タブを挟んだプロトコル相対、`/login`、`/login?next=…`）は、ダッシュボードへ移り、エラーを表示せず、移動は 1 回だけ。ログイン済みでログイン画面を開くと、戻り先がなければダッシュボードへ、あればそこへ、安全でなければダッシュボードへ、それぞれ 1 回だけ移る（エラーなし） |

既存の安全でない戻り先の 4 件（別のサイト・プロトコル相対・スキームなしの相対パス・空。E2E）にも、「ログイン後の移動は 1 回だけ」「エラーを表示しない」の確認を足した（期待値の緩和ではない）。

### 82.2 変更した既存のテスト

なし。既存の期待値は、変えていない（上のとおり、既存の E2E の 4 件には、確認を足した。単体の既存の 2 件〔`戻り先へ移動する`・`戻り先がなければ…`〕は、そのまま成功する）。変えた構造（ログイン後の遷移の場所・`safeNextPath`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`safeNextPath`・`loginRedirectPath`・`/login`）。ログイン画面の表示・URL の形（`/login?next=…`）は変えておらず、ほかのテストの変更は不要だった。

### 82.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている）:

- 新しいテストは、実装の前に書き、失敗を確認してから実装した。単体: 追加した 30 件のうち 13 件が失敗（`safeNextPath` の表のバックスラッシュ・タブ・改行・ログイン画面の各値、バックスラッシュの戻り先で `replaceState` が 2 回、ログイン済みでログイン画面を開いたときの戻り先）、実装後は、`app.test.tsx` の 67 件がすべて成功。E2E: 追加した 7 件と、確認を足した既存の 4 件のうち、6 件が失敗（安全でない戻り先 5 件〔バックスラッシュ 1 つ・2 つ・タブ・`/login`・`/login?next=…`〕の「移動は 1 回だけ」と、ログイン済みでログイン画面を開く 1 件。クエリなしの戻り先と、確認を足した既存の 4 件は、実装前も成功）、実装後は、UC-13・UC-14・scenario-user-onboarding・scenario-user-menu の 90 件が、すべて成功（`E2E_PORT_OFFSET=10600`。1 インスタンス）。実装前の E2E は、バックスラッシュの戻り先でも、ダッシュボードの表示は成功した（`Redirect` が先に移るため）が、不正な URL への `replaceState` を呼ぶことで、検出できた
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 185 ファイル・4060 件のうち、4058 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.08%・Branches 95.47%・Functions 99.22%・Lines 99.06%
- E2E（`UC-13-login-logout.ts` の全 47 件）: 47 件がすべて成功（修正の後、`lint` の指摘を直した後に再実行）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。同時の負荷で測定が不安定になるため、CI の `ci:full` で確認）、全件の E2E（CI で確認）、画面の目視、AWS・実機・スモークテスト（`tests/smoke`）

## 83. ログイン画面の文言（期限切れの理由・忘れたときの案内・ロック時の文言・システムの目的の 1 行。#157 の PR 1。SC-01-1・01-2・01-3・01-5）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、単体・結合に 21 件、E2E に 3 件を追加した（増分。全体の合計は、マージ後にまとめて直す）。変えた仕様: (1) セッションが切れて、ログイン画面へ戻されたとき、「セッションの有効期限が切れました。もう一度ログインしてください」を示す（ログイン画面の URL に、理由の印 `reason=expired` を足す。印は許可リスト〔`expired` だけ〕で検証し、ほかの値は無視する）。最初の訪問・ログアウトのあとは、示さない。(2) パスワードを忘れたときは、管理者に連絡する旨を示す。(3) ロック時（429 `RATE_LIMITED`）の文言を、待ち時間（設定の時間 `LOGIN_FAILURE_WINDOW_MINUTES`。既定 15 分）を含む「ログインに失敗した回数が上限に達しました。15 分ほどしてから、やり直してください。解除できないときは、管理者に連絡してください」にした（API の応答の形・エラーコードは、変えない）。Cognito の呼び出しの上限のときは、待ち時間を示さない文言にした。(4) システムの目的を 1 行で示す。

### 83.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/app.test.tsx`（13 件） | ログイン画面の文言 | 期限切れで戻されたとき、理由（`role="status"`）と、URL の `next`・`reason=expired` を確認する。期限切れのあと、ログインすると元の画面へ戻り（クエリは空）、ログアウトでは理由を示さない。最初の訪問（未認証で保護された画面を開く）・ログイン画面を直接開いたとき・理由の印が許可しない値のとき（未知の値・空・大文字小文字違い・前後の空白の 4 件）は、示さない。印 `expired` つきの URL は、示す。`parseLoginReason`（許可リスト。`constructor`・`__proto__`・null を含む）・`loginRedirectPath`（理由の有無）。忘れたときの案内（連絡先の名前・メールアドレス・電話番号を書かない）、システムの目的の 1 行 |
| `tests/unit/backend/infrastructure/adapters.test.ts`（2 件） | ローカルの認証のロック時の文言 | 既定（15 分）と、設定の時間（30 分）から作られる |
| `tests/unit/backend/infrastructure/cognito-identity.test.ts`（3 件） | Cognito の実装のロック時の文言 | 接続元ごとのロック: 既定（15 分）と、設定の時間（45 分）から作られる。Cognito の呼び出しの上限: 待ち時間を示さず、管理者に連絡する旨を示す |
| `tests/integration/api.test.ts`（2 件） | ロック時の API の応答 | 429・`RATE_LIMITED`・文言（既定）、応答の形（`{error: {code, message}}`）が変わらない。環境変数（失敗 2 回 / 30 分）から、文言の待ち時間が作られる |
| `tests/integration/cognito-wiring.test.ts`（1 件） | Cognito の組み立てでの設定値 | 環境変数（失敗 2 回 / 30 分）から、接続元ごとのロックの文言が作られる |
| `tests/e2e/UC-13-login-logout.ts`（3 件） | 画面の文言 | 目的の 1 行と忘れたときの案内が見え、連絡先の具体的な名前・メールアドレス・電話番号がない。期限切れ（時計を 7 日 + 1 分進める）で、理由が見え、再読み込みしても示し続け、ログイン・ログアウトのあとは示さない。最初の訪問・許可しない理由の印・ログアウトのあとは示さない |

### 83.2 変更した既存のテスト（承認済みの仕様変更）

| ファイル | 変えた内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/e2e/UC-13-login-logout.ts`（E13-015・E13-017・E13-019 ほか、ロック時の文言を確認する 4 か所。定数 `LOCKED_MESSAGE`） | ロック時の文言の期待値を、「ログインの試行回数が上限を超えました。しばらくしてからやり直してください」から、「ログインに失敗した回数が上限に達しました。15 分ほどしてから、やり直してください。解除できないときは、管理者に連絡してください」に変えた | SC-01-3 の承認済みの仕様変更（待ち時間を設定値から作り、解除できないときの連絡先を示す） |
| 同上（E13-027 `リフレッシュトークン（7日）の期限が切れたら…`） | URL の期待値を、`/login?next=%2Fnotifications` から `/login?next=%2Fnotifications&reason=expired` に変え、期限切れの理由の表示と、ログイン後に URL のクエリが空であることの確認を足した | SC-01-1 の承認済みの仕様変更（期限切れで戻されたときは、理由の印を URL に付ける） |

変えた語・構造（ロック時の文言・`loginRedirectPath`・`LOGIN_LOCKED_MESSAGE`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。ほかに、期待値を変えたテストはない（スモークの `smoke-01-flow.ts` の `/login?next=%2Fnotifications$` は、ログアウトのあとの最初の訪問で、理由の印が付かないため、変更なし）。

### 83.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている）:

- 新しい単体・結合のテストは、実装の前に書き、失敗を確認してから実装した（追加した 21 件のうち 15 件が失敗〔frontend 7 件・adapters 2 件・cognito-identity 3 件・cognito-wiring 1 件・api 2 件〕。frontend の 13 件のうち 6 件〔最初の訪問・ログイン画面の直接・許可しない印の 4 件〕は、実装前も、理由を示さないため、成功した）。実装後は、5 ファイルの 365 件が成功。E2E は、実装のあとに書いて実行した（実装前の失敗は、確認していない）
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 189 ファイル・4200 件のうち、4198 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.07%・Branches 95.47%・Functions 99.2%・Lines 99.05%
- E2E（`E2E_PORT_OFFSET=10600`。1 インスタンス。`UC-13-login-logout.ts` の全 50 件）: 50 件がすべて成功（1.2 分）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。同時の負荷で測定が不安定になるため、CI の `ci:full` で確認）、全件の E2E（CI で確認）、画面の目視（目的の 1 行・期限切れのお知らせ・忘れたときの案内。ライト・ダーク・スマートフォン幅）、スクリーンリーダー、AWS・実機（Cognito での実際のロック時の文言）・スモークテスト（`tests/smoke`）

## 84. 観点の詳細の整理（推移・元データの折りたたみ、視点ごとの判定の 1 箇所化、グラフの値の表示、推移の説明、短期評価なしの理由。#160 の PR 1。SC-03-2・03-3・03-4・03-9）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、単体に 15 件、E2E に 5 件を追加した（増分。全体の合計は、マージ後にまとめて直す）。変えた仕様（機能仕様書 3.2。ADR-0017 D-15・D-24・D-25）: (1) 観点の詳細の構成を、上から、診断・根拠の指標・推移・元データ・判断基準にし、推移と元データを折りたたみ（既定は閉。期間・設備を切り替えても、開閉を保つ）にした。(2) 「視点ごとのフィードバック」（推移の欄）を、「視点ごとの判定」（診断の欄）に 1 つにまとめた（診断メッセージ・推奨アクション・判定の対象期間を含む）。(3) グラフの点を押す・フォーカスすると、日時・値・状態をグラフの下に示す（矢印キー・Home・End で前後の点へ）。値の表を、見える折りたたみにした（状態の列を足した）。(4) ステータスの推移・背景の帯の説明と、ステータスの帯の両端の日時を示す。(5) 「短期評価はありません」に、理由のヘルプヒントを添えた。

### 84.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/shared/criteria-text.test.ts`（2 件） | `criterionStatusAt` | 値が入る区分のステータス（境界は、下限を含み、上限を含まない）。区分がなければ null |
| `tests/unit/frontend/charts.test.tsx`（5 件） | `formatBucketFullLabel`（1 件）、`LineChart` の点の選択（4 件） | 日時の表示（1 時間ごと・日ごと）。選ぶ前の案内。クリックで日時・値・状態を表示。フォーカスと矢印キー・Home で前後の点へ（Tab の停止は 1 点）。判断基準がなければ「判定なし」 |
| `tests/unit/frontend/viewpoint-pages.test.tsx`（8 件） | 観点の詳細の構成 | 欄の並び（診断・根拠・推移・元データ・判断基準）。推移・元データが `details`（既定は閉）で、見出しの押下で開閉。開いた推移が、期間の切り替え後も開いたまま。値の表が、見える折りたたみ（日時・値・状態の列）。点を選ぶと日時・値・状態。推移の説明（最終ステータスの履歴で期間を変えても同じ・背景の帯は現在の基準）。ステータスの帯の両端の日時。「短期評価はありません」のヘルプヒント（長い期間・一定期間・直近24時間） |
| `tests/e2e/UC-03-view-trend.ts`（4 件） | 推移の欄の折りたたみ・グラフの値・説明 | 既定で閉じ、見出しで開閉し、「視点ごとのフィードバック」がない。点のクリックとキーボード（矢印キー）で、日時・値・状態。値の表（既定は閉。日時・値・状態の列）。推移の説明と、帯の両端の日時 |
| `tests/e2e/UC-02-view-viewpoint-detail.ts`（1 件） | 観点の詳細の構成 | 欄の並び。推移・元データが既定で閉。視点ごとの判定に診断メッセージ・推奨アクションがある |

### 84.2 変更した既存のテスト（承認済みの仕様変更）

| ファイル | 変えた内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/unit/frontend/viewpoint-pages.test.tsx`（「視点ごとのフィードバック…を、短期・長期で表示する」「フィードバックが未評価なら、その旨を示す」） | 検査の対象を、推移の欄の `feedback-short`・`feedback-long` から、診断の欄の `horizon-short`・`horizon-long` に変え、題名を「視点ごとの判定に…」「未評価の視点は、その旨を示す」にした。内容（ステータス・推奨アクション・未評価の文言）の期待値は、そのまま | 同じ内容の 2 つの欄を、1 つにした（SC-03-4）。残したのは、診断の欄の「視点ごとの判定」（表示内容を比べ、フィードバックの内容〔診断メッセージ・推奨アクション〕を足した） |
| 同上（「短期評価を持たない観点: 短期の判定は…」） | 推移の欄の `feedback-short` が無いことと、`no-short-note` の文言の検査を、推移の欄に「短期評価はありません」が出ないこと（診断の欄の 1 箇所だけ）の検査に変えた | 同上 |
| `tests/unit/frontend/ui-refinements.test.tsx`（グラフの数値の表。V-153） | 表が見えない枠（`.visually-hidden`）の中にある検査を、見える折りたたみ（`details[data-testid=trend-values-…]`）の中にあり、`visually-hidden` の中にない検査に変えた。欠損の「—」を、1 つから 2 つ（値と、足した状態の列）に変えた | SC-03-2（値の表を、見える折りたたみにした。状態の列を足した） |
| `tests/e2e/UC-03-view-trend.ts`（`openDetail` ほか、既存の 23 件） | `openDetail` で、推移の欄を開く手順（`expandPanel`）を足した。`feedback-short`・`feedback-long` を `horizon-short`・`horizon-long` に変えた。指標ごとの開閉の検査の `summary` を、直下の `summary`（`:scope > summary`）にした（値の表の `summary` と区別するため）。耐久性・コスト効率・データ活用度合いの検査は、診断の欄の「短期評価はありません」と、ヘルプヒントの理由の検査にした | 推移の欄が折りたたみ（既定は閉）になったため。フィードバックの欄がなくなったため |
| `tests/e2e/UC-02-view-viewpoint-detail.ts`（元データを見る 7 件・タブレット幅の全欄の表示） | 元データの欄を開く手順を足した。タブレット幅の全欄の表示の検査は、推移・元データを開いてから確認する | 元データ・推移の欄が折りたたみ（既定は閉）になったため |
| `tests/e2e/UC-05-check-alert.ts`・`scenario-manual-entry-sharing.ts`（元データの「手動入力」）、`UC-10-detect-and-notify.ts`・`UC-19-edit-criteria.ts`・`scenario-criteria-change.ts`（ステータスの推移）、`scenario-responsive-layout.ts`（元データの表の幅） | 検査の前に、該当の欄を開く手順を足した | 同上 |
| `tests/stress/stress-01-single-user.ts` | 短期への切り替えの確認を `feedback-short` から `horizon-short` に変え、元データのページ送りの前に、元データの欄を開く手順を足した（計測の外） | 同上。手元では実行していない（CI で確認） |

変えた語・構造（`feedback-short`・`feedback-long`・`no-short-note`・`trend`・`source-data`・`status-history`・`trend-table-*`・「視点ごとのフィードバック」）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。スモーク（`smoke-02-performance.ts`）・CSP（`csp-01-no-violations.ts`）は、`trend` の文字の確認・画面の一巡だけで、変更の必要がなかった。

### 84.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている）:

- 新しい単体のテストは、実装の前に書いたが、実装前の失敗の確認はしていない（実装のあとに、すべて成功を確認）。E2E は、実装のあとに書いて実行した。
- - 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 189 ファイル・4224 件のうち、4222 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.05%・Branches 95.41%・Functions 99.2%・Lines 99.03%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンスずつ）: `UC-02-view-viewpoint-detail.ts`・`UC-03-view-trend.ts` の 107 件が成功。`UC-01`・`UC-04`・`UC-05`・`UC-10`・`UC-19`・`UC-21`・`scenario-criteria-change`・`scenario-manual-entry-sharing`・`scenario-viewpoint-drawer`・`scenario-responsive-layout` の 231 件のうち、`scenario-responsive-layout.ts` の 2 件（元データの表の幅。375px・768px）が失敗した（元データの欄が折りたたみになった、検査の側の追従漏れ）。欄を開く手順を足し、同ファイルの 7 件を再実行して、すべて成功。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: CI の負荷テスト（`ci:full`）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP（`playwright.csp.config.ts`）、画面の目視（折りたたみ・点の選択・帯の両端の日時。ライト・ダーク・スマートフォン幅）、スクリーンリーダー、実際の指での点のタップ、ドロワー内の折りたたみの目視

## 85. ダッシュボードの鮮度の表示（古い設備の一覧・評価が更新されていない警告・最終の評価と最終のデータ取得のヘルプヒント）（#158 の PR 1。D-12・SC-02-6・SC-11-9）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、単体に 17 件、E2E に 2 件を追加した（増分。全体の合計は、マージ後にまとめて直す）。変えた仕様: (1) 「データが古い」の警告を開くと、古い設備の一覧（設備名・最終の受信日時・基準〔分〕）を示す。(2) 最終の評価から 15 分（評価の間隔 5 分 × 3 回分）以上たったとき、「評価が更新されていません（最終の評価: 日時）」の警告を示す。(3) 「最終の評価」「最終のデータ取得」（手動のみの運用は「最終の手動入力」）の横にヘルプヒントを置く。API の変更はない。

### 85.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/shared/evaluation-schedule.test.ts`（7 件） | 評価の間隔の定数と、評価が更新されていないかの判定 | 評価の間隔が、評価のジョブ（JB-02）の実行間隔（`DEFAULT_SCHEDULE`）と同じ。基準は、間隔 × 3 回分 = 15 分。境界: 14 分 59 秒は更新されている、ちょうど 15 分・16 分は更新されていない。評価の直後・評価の日時より前（時計のずれ）・評価なし（null）・読めない値は、警告しない |
| `tests/unit/frontend/dashboard-freshness.test.tsx`（10 件） | 古い設備の一覧 | 警告の文は先頭 3 件と「ほか N 件」のまま。一覧は、閉じた状態から始まり、開くと、設備名・最終の受信日時・基準（分）を、全件（5 件）示す。古い設備の指定がなければ、一覧を出さない |
| 同上 | 評価の鮮度の警告 | 現在の時刻を固定して、14 分 59 秒は出ない・15 分ちょうど・16 分は出る（最終の評価の日時を含む。`role="alert"`）。評価なし（null）は出ない。データの古い警告とは、別に出る |
| 同上 | ヘルプヒント | 「最終の評価」: 5 分ごと・最大 5 分・15 分以上。「最終のデータ取得」: 10 秒ごとに更新・取得間隔ごと・「自動取り込みを有効にする」。手動のみの運用: 「最終の手動入力」の説明（取得間隔の説明は出さない） |
| `tests/e2e/UC-01-view-dashboard.ts`（2 件） | 評価の鮮度の警告・ヘルプヒント | サーバーとブラウザの時計を 14 分・15 分進め（評価の定期実行は動かさない）、14 分は警告なし、15 分は警告（最終の評価を示す）。評価（JB-02）を動かして「更新」すると、最終の評価が更新され、警告が消える。ヘルプヒントの内容（最大 5 分・10 秒ごとに更新・取得間隔ごと） |

### 85.2 変更した既存のテスト

| ファイル | 変えた内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/e2e/UC-01-view-dashboard.ts`（「ハウスは、配下のいずれかの設備が古ければ警告し…」） | 期待値は変えず、古い設備の一覧を開いて、設備名・最終の受信日時（2026/10/09 11:50:00）・基準（3 分）を確認する検証を足した | 古い設備の一覧（D-12）の追加 |
| `tests/e2e/support/pages.ts`（`openDashboard`） | ダッシュボードを開く前に、ブラウザの時計を、サーバーの固定した時計（既定は NOW）に揃えるようにした（時刻を指定できる引数を追加） | 評価が更新されていない警告は、ブラウザの時計と比べる。サーバーの時計は、E2E では過去（2026-10-09）に固定されるため、揃えないと、すべてのダッシュボードの E2E で、警告が出る。期待値は変えていない |
| `tests/unit/frontend/app.test.tsx`・`viewpoint-pages.test.tsx` | 各テストの前後で、現在の時刻（Date だけ）を、フィクスチャの最終の評価の 5 分後に固定する（`tests/support/frontend.ts` の `pinClockToDashboardFixture`） | 同上（実際の現在の時刻だと、フィクスチャの最終の評価は古く、警告が出て、`alert` を探す既存のテストが複数に当たる）。期待値は変えていない |

変えた語・構造（古い設備の警告・`alert`・「最終の評価」・`openDashboard`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。負荷（`tests/stress`）・スモーク（`tests/smoke`）・IaC に、該当はない。E2E で `getByRole('alert')` を使うほかのファイルは、ダッシュボード以外の画面か、評価の日時がない状態で、影響を確認した（85.3）。

### 85.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている）:

- 新しいテストは、実装の前に書き、失敗を確認してから実装した（`dashboard-freshness.test.tsx` の 10 件のうち 7 件が失敗〔「警告を出さない」の 3 件は、実装前も成功〕。`evaluation-schedule.test.ts` は、定数と判定の関数を、同時に作った）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 191 ファイル・4226 件のうち、4224 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.08%・Branches 95.49%・Functions 99.2%・Lines 99.06%
- E2E（`E2E_PORT_OFFSET=10100`。1 インスタンス）: ダッシュボードを開くファイル（`UC-01`・`UC-04`・`scenario-viewpoint-drawer`）と、`getByRole('alert')` を使う・古い設備の警告を使うファイル（`scenario-scheduled-ingestion`・`UC-02`・`UC-06`・`UC-13`・`UC-14`・`UC-17`・`UC-18`・`UC-19`・`UC-21`・`UC-23`・`scenario-user-onboarding`）の 14 ファイル・498 件が、すべて成功（24.2 分）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。同時の負荷で測定が不安定になるため、CI の `ci:full` で確認）、全件の E2E（CI で確認）、画面の目視（警告・一覧・ヘルプヒント。ライト・ダーク・スマートフォン幅）、スクリーンリーダー、AWS・実機（端末の時計とサーバーの時計のずれがあるときの警告）・スモークテスト（`tests/smoke`）

## 86. ダッシュボードのカードの簡素化（判定の対象期間を分まで・満足度の期間は共通と違うときだけ・詳細へのリンクを 1 つに）と、満足度の「不明」の案内文（#160 の PR 2。SC-02-8・SC-04-1）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、単体（frontend）に 6 件を追加した（増分。E2E の追加はなし。全体の合計は、マージ後にまとめて直す）。変えた仕様（機能仕様書 3.1・3.3。ui-design-guidelines.md）: (1) ダッシュボードの判定の対象期間（上部の共通の期間と、カードの期間）の日時を、分までにした（秒を省く。最終の評価・最終のデータ取得など、ほかの日時と、ほかの画面の日時は、変えない）。(2) 共通の期間は、満足度を除く観点で判定し、満足度の期間が共通と違うときだけ、満足度のカードに期間を示す（満足度を除く観点の間で期間が違うときは、期間のあるカードごとに示す）。(3) カードの詳細へのリンクは、題名の 1 つだけにした（「詳細を見る」を廃止）。(4) 満足度の「不明」の案内文を、実態に合わせて 2 つにした（期間内に入力が 1 件もない場合と、一部の観点だけの以前の入力が残っている場合）。API の変更はない。

### 86.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/router-polling.test.tsx`（1 件） | `formatDateTimeMinutesJst` | UTC の日時を、秒を省いて日本時間で表示（`2026/10/09 12:04`）。欠損・不正は「—」 |
| `tests/unit/frontend/viewpoint-pages.test.tsx`（5 件） | ダッシュボードのカードの期間 | 満足度の期間が共通と違う（既定の 30 日）とき、満足度のカードにだけ、分までを示し、共通の期間は上部に示す。満足度の期間が共通と同じなら、満足度のカードにも示さない。満足度が「不明」でも、期間があり、共通と違えば、満足度のカードにだけ示し、期間がなければ示さない。満足度を除く観点の間で期間が違うときは、上部にまとめず、期間のあるカードごとに示す |
| 同上 | カードのリンク | カードの詳細へのリンクは、題名の 1 つだけ（見出しの中。「詳細を見る」はない）。題名と観点別の状態の表で、観点名のリンクは 2 つ |
| 同上 | 満足度の案内文 | 期間内に入力が 1 件もない（9観点すべてが未入力）とき、「期間内に、満足度の入力がありません」・月に 1 回の目安・期間を長くする案内を示し、9観点の一覧と「未入力の観点があります」は示さない |

### 86.2 変更した既存のテスト（承認済みの仕様変更。緩和・削除・スキップなし）

| ファイル | 変えた内容 | 理由 |
| -------- | ---------- | ---- |
| `tests/unit/frontend/viewpoint-pages.test.tsx`（「判定の対象期間が、全観点で同じなら、上部に 1 回だけ…」） | 題名を「判定の対象期間は、分までを示す…満足度を除く観点で同じなら…」にし、期待値を、秒なし（`2026/10/02 12:00 〜 2026/10/09 12:00`）に変え、秒（`12:00:00`）が含まれないことの検査を足した | 日時を分までにした（SC-02-8） |
| 同上（「判定の対象期間が、観点で違うとき（例: 満足度の既定は 30 日）は、上部にまとめず、カードごとに示す」） | 「満足度の期間が、共通の期間…と違うとき…満足度のカードにだけ…」に置き換えた（共通の期間は上部に示し、安全性・収穫速度のカードには示さず、満足度のカードにだけ示す） | 満足度の期間は、共通と違うとき、満足度のカードにだけ示す（SC-02-8） |
| 同上（「期間を選んでいないとき、満足度のカードの詳細へのリンクは…」「カード・観点別の状態の表のリンクは、観点の詳細のドロワーを開く…」） | カード内のリンクの期待値を、2 つから 1 つ（`['/?viewpoint=…']`）にした。リンク先の値は、そのまま | 二重のリンクを 1 つにした（SC-02-8） |
| 同上（満足度の詳細: 「9観点のいずれかが未入力なら、不明とし…」「評価がまだなら、その旨を示す」） | 前者に、案内文（「未入力の観点があります: 操作性、耐久性」「以前の、一部の観点だけの入力が残っている」「以前の入力を修正して、または新しく、9観点すべてを入力してください」）の検査を足した。後者は、9観点すべてが未入力のため、「収穫精度」を含む検査を、「期間内に、満足度の入力がありません」を含む検査に変えた | 案内文を、実態に合わせて 2 つにした（SC-04-1）。9観点すべてが未入力のときは、9観点の一覧を示さない |
| `tests/unit/frontend/app.test.tsx`（ダッシュボードの UC-01 の、観点のカード） | 共通の期間の期待値を、秒なし（`2026/10/02 12:00 〜 2026/10/09 12:00`）に変えた | 日時を分までにした |
| `tests/e2e/UC-01-view-dashboard.ts`（4 つのステータスが混在するとき…） | 収穫精度のカードの `.evaluated-period` の検査（秒まで）を、上部の共通の期間（`evaluated-period-common`。分まで）・収穫精度のカードに期間がない・満足度のカードにだけ 30 日の期間（分まで）・カードのリンクが 1 つ、の検査に変えた | 日時を分までにした・満足度の期間の示し方・二重のリンクを 1 つにした |
| 同上（期間（当日・直近7日・30日・60日・90日）で、評価の対象期間とステータスが変わる 5 件） | 判定の対象期間の期待値を、秒なし（開始・終了とも）に変えた | 日時を分までにした |
| `tests/e2e/UC-21-view-satisfaction.ts`（期間を選ばないと、満足度のカードだけ 30 日で評価し…） | 満足度のカードの期間の期待値を、秒なしに変え、安全性のカードに期間が出ない（0 件）・上部の共通の期間（分まで）の検査に変えた（旧: 安全性のカードにも期間を示していた） | 日時を分までにした・満足度の期間は、共通と違うときだけ、満足度のカードに示す |
| 同上（一部の観点が未入力・まったく入力されていない） | 前者は、「未入力の観点があります: データ活用度合い、耐久性」と「以前の、一部の観点だけの入力が残っている」の検査にした。後者は、「収穫精度、収穫速度」（9観点の一覧）を含む検査を、「期間内に、満足度の入力がありません」・「月に 1 回を目安に、9観点すべてを入力してください」を含み、「未入力の観点があります」・9観点の一覧を含まない検査にした | 満足度の案内文を、実態に合わせて 2 つにした（SC-04-1） |
| `tests/stress/stress-01-single-user.ts` | 「注意・異常の観点の推奨アクションを確認する」の操作を、カードの「詳細を見る」（`.card-link`）から、カードの題名のリンク（見出しの中のリンク）に変えた | 「詳細を見る」を廃止した（SC-02-8）。手元では実行していない（CI で確認） |

変えた語・構造（`判定の対象期間`・`evaluated-period`・`evaluated-period-common`・`詳細を見る`・`card-link`・`satisfaction-missing`・「未入力の観点があります」・カード内のリンク）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。ほかの E2E（`UC-02-view-viewpoint-detail.ts` の観点の詳細の「判定の対象期間」など）は、観点の詳細の表示で、変更していない（秒まで）。結合・スモーク・CSP・IaC に、該当はない。

### 86.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている）:

- 新しい単体のテストは、実装の前に書き、失敗を確認してから実装した（実装前に、単体の 8 件が失敗した〔変更した既存の 3 件を含む〕。満足度の「一部の観点が未入力」の案内文の検査は、文言の定数を先に変えたため、実装前も成功）。`formatDateTimeMinutesJst` のテストは、関数を同時に作った）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 191 ファイル・4247 件のうち、4245 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.05%・Branches 95.43%・Functions 99.21%・Lines 99.03%。途中の確認で、`notifications-page.test.tsx` の 1 件が、並行する負荷でタイムアウトしたが、単独で再実行して成功した（許容時間は変えていない）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: `UC-01`・`UC-02`・`UC-04`・`UC-07`・`UC-21`・`scenario-criteria-change`・`scenario-responsive-layout`・`scenario-user-onboarding`・`scenario-viewpoint-drawer` の 9 ファイル・265 件が、すべて成功（11.0 分）。（最初に、2 ワーカーで実行して失敗したが、E2E は 1 ワーカーが前提〔データを共有する〕のため、手順の誤り。1 ワーカーで全件を再実行した結果が上の値）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認。`stress-01-single-user.ts` のカードのリンクの操作を変更した）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP（`playwright.csp.config.ts`）、画面の目視（カードの見た目・ライト・ダーク・スマートフォン幅）、スクリーンリーダー（カードの題名のリンクの読み上げ）


## 87. 判断基準の編集の既定値の併記（各閾値の「既定: xx」・既定と違うとき〔変更済み〕の強調。#165 の PR 2。SC-13-3）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +7 件、E2E を +4 件にした。Issue #165 の方針 3（承認済み）: 判断基準の編集画面（SC-13。観点・満足度で共通）の各閾値の横に、「既定: xx」（単位つき）を、閾値の入力・現在値・変更後の値と同じ並び（目安の範囲 → 既定 → 現在値 → 変更後）で示す。保存されている値が既定値と違うとき（変更済み）は、太字・情報のアイコン・「（変更済み）」の文字で強調する（色だけに頼らない）。既定値は、判断基準の既定値の定義（`default-criteria.ts`）を、バックエンドの領域から共通コード（`src/shared/constants/`）へ移して使う（API の応答・保存データの変更はない。評価の振る舞いも変えていない）。暫定の明記（#220）・影響のプレビュー（PR 3）・スライダーの範囲の目安（#516）は、この PR に含めない。

### 87.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/criteria-edit-page.test.tsx`（7 件追加。「既定値の併記（SC-13-3）」） | 範囲型: 閾値ごとの「既定: xx」を、単位つきで、入力の並びで示す | 温度（範囲型）の 4 つの閾値の meta の全文（`既定: 0℃`・`10℃`・`25℃`・`35℃`）。既定値のままなら、強調しない |
| | 上限型: 注意開始値・異常開始値の既定 | 走行停止率（`既定: 5%`・`10%`）・平均処理時間（`既定: 60秒/果実`・`120秒/果実`） |
| | 下限型: 注意下限・異常下限の既定。単位のない指標（総合満足度）は、単位を付けない | `既定: 4`・`既定: 3` |
| | 既定値と違う閾値（変更済み）は、文字・アイコンで強調する。同じ閾値は強調しない。入力で変えても、既定の表示は、保存されている値で決まる | `既定: 10℃（変更済み）`・クラス `threshold-default-changed`・装飾のアイコン（`aria-hidden`）は、その 1 つだけ。入力を 10 にしても、現在値 15 と比べて「変更済み」のまま |
| | 既定値へ戻した後は、強調が消える | 戻す操作と読み直しの後、`既定: 90%`・`既定: 80%`（強調なし） |
| | 参照のみの利用者（権限なし）にも、既定を示す | CO2 の 4 つの閾値 |
| | 既定値の指標・型と合わない判断基準には、既定を示さない（比べる既定がない） | 上限型として返った湿度（既定は範囲型）に、`threshold-default` がない |
| `tests/e2e/UC-19-edit-criteria.ts`（4 件追加。「閾値の既定値の併記（SC-13-3）」） | 閾値ごとに「既定: xx」を、単位つきで、入力の並びで示す（範囲型・下限型・上限型）。既定値のままなら、強調しない | 温度・湿度・可販果率・走行停止率・平均処理時間。強調（`.threshold-default-changed`）が 0 件 |
| | 保存した変更を強調する。入力の途中では、既定の表示は変わらない。見るだけの利用者にも示す。既定値へ戻すと、強調は消える | 保存前は `既定: 10℃`。保存後は `既定: 10℃（変更済み）`（アイコン 1 つ・ほかの閾値は強調なし・meta の全文）。閲覧者の画面も同じ。戻すと 0 件 |
| | 満足度（総合満足度）の判断基準にも、単位なしで既定を示し、変更済みを強調する | `既定: 4`・`既定: 3`。注意下限を 3.5 にして保存すると `既定: 4（変更済み）` |
| | スマートフォン幅（375px）でも、はみ出さずに並ぶ | `既定: 10℃（変更済み）`・ページ全体の横のはみ出しがない |

### 87.2 変更した既存のテスト（承認済みの仕様変更〔既定値の併記〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/frontend/criteria-edit-page.test.tsx`（「範囲の目安・現在値・変更後の値を、単位つきで示す。変更していない間は「変更なし」」） | 温度の meta の全文の期待値に、`既定: 0℃（変更済み）` を加えた（`目安の範囲: -10℃〜50℃既定: 0℃（変更済み）現在値: 5℃変更後: 5℃（変更なし）`）。湿度の期待値は変えていない（応答の型が既定と違うため、既定を示さない） | 各閾値に既定値を併記する仕様（SC-13-3）。画面の例の応答（異常下限 5）は、既定（0）と違うため「変更済み」 |
| `tests/e2e/UC-19-edit-criteria.ts`（「閾値ごとに、スライダーと数値の欄が連動し…」） | 温度の正常下限の meta の全文の期待値 2 か所（変更前・スライダーを動かした後）に、`既定: 10℃` を加えた。保存後に、`既定: 10℃（変更済み）`（現在値 18℃）の確認を足した | 同上 |
| `tests/e2e/UC-19-edit-criteria.ts`（「すべての観点（9 観点）の判断基準の編集に、同じ部品…」） | 9 観点の確認に、各指標の meta が `既定: ` を含むことの確認を足した | 同上 |
| `tests/e2e/UC-19-edit-criteria.ts`（「下限型の満足度（総合満足度）も、同じ部品で編集できる…」） | 総合満足度の注意下限の meta の全文の期待値に、`既定: 4` を加えた（`目安の範囲: 1〜5既定: 4現在値: 4変更後: 4（変更なし）`） | 同上 |
| `tests/e2e/scenario-criteria-change.ts`（「Aが判断基準を緩める・厳しくする・既定値へ戻す…」） | 保存後に、正常上限の `既定: 25℃（変更済み）`、既定値へ戻した後に、`既定: 25℃` の確認を足した（既存の確認は変えていない） | 同上 |
| `tests/unit/backend/domain/*.test.ts`・`tests/unit/frontend/charts.test.tsx`・`tests/unit/frontend/viewpoint-pages.test.tsx`・`tests/unit/shared/criteria-text.test.ts`・`tests/integration/*.test.ts`・`tests/support/viewpoint-fixtures.ts`（計 10 ファイル） | 判断基準の既定値の読み込み元（import）を、`src/backend/domain/evaluation/default-criteria.ts` から `src/shared/constants/default-criteria.ts` に変えた。期待値は変えていない | 既定値の定義を、画面と評価で共有するため、共通コードへ移した（API・保存データの変更なし） |

変えた語・構造（`threshold-meta`・`threshold-default`・`現在値`・`変更後`・`criterion-edit-`・`criterion-card`・`default-criteria`・`既定`）で、単体・結合・E2E・負荷（`tests/stress`）・スモーク・CSP・IaC（`infra/test`）のテストを検索した。負荷（`stress-01-single-user.ts`）は、判断基準の編集の温度の欄に入力する操作だけで、meta の文言には依存しない。CSP（`csp-01-no-violations.ts`）は、画面を開くだけで、文言には依存しない。スモーク・IaC に、該当はない。

### 87.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている）:

- 新しい単体の 7 件は、実装の前に書き、失敗を確認してから実装した（実装前に、新しい 6 件が失敗した〔「既定値の指標・型と合わない…には、既定を示さない」の 1 件は、実装前も成功〕）。E2E の 4 件は、実装のあとに書いて、成功を確認した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 191 ファイル・4254 件のうち、4252 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.05%・Branches 95.44%・Functions 99.21%・Lines 99.03%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 影響する `UC-19-edit-criteria.ts`・`scenario-criteria-change.ts`・`scenario-responsive-layout.ts` の 3 ファイル・65 件、`UC-02-view-viewpoint-detail.ts` の判断基準の 4 件（`-g "判断基準"`）、`UC-13-login-logout.ts` の保護された画面の 5 件（`-g "保護された画面"`）が、すべて成功（失敗 0・スキップ 0）。最後の実装の変更（共通コードの複製の書き方）のあとに、同じ範囲を再実行した結果
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP（`playwright.csp.config.ts`）、画面の目視（強調の見た目・ライト・ダーク・スマートフォン幅）、スクリーンリーダー（「既定: …（変更済み）」の読み上げ）

## 88. 判断基準の編集の版の表示の廃止・条件名の説明（SC-13-5）と、ステータスコードのカテゴリの凡例（SC-12-6）（#154 の PR 4）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +4 件、E2E を +2 件にした。Issue #154 の方針 7・8（承認済み）: (1) 判断基準の編集画面（SC-13）の「版: CUSTOM-1」の表示をやめ、「現在の状態」に「既定値」または「変更済み」と、変更済みのときの最終変更（「最終変更: 日時 / 変更者: ユーザーID」。日時・変更者が分からなければ、あるものだけ）だけを示す。条件名の入力欄のラベルの横に、説明（ヘルプヒント）を足す（診断メッセージと、観点の詳細の判断基準の表で、どの条件に当てはまったかを示す名前。200 文字以内）。API の `version` は変えず、リセット後に再変更すると同じ `CUSTOM-1` に戻る制約（as-built.md I-13）は、内部の既知の制約のまま。(2) ステータスコード（SC-12）に、折りたたみ式の「カテゴリの見かた」（`StatusCodeLegend`）を置き、正常・注意・異常の意味と対応の目安（evaluation.md 2 章の定義。ダッシュボードの状態の凡例と同じ文）と、カテゴリが観点（収穫速度・メンテナンス性・耐久性）の判定にそのまま使われることを示す。個々のコードの説明（「—」）は、変えない。観点の詳細（SC-03）・満足度の詳細（SC-04）の判断基準の「変更済み（版: …）」の表示は、この PR では変えていない。変更者の表示名への置き換え（PR 3）・判断基準の暫定の注記（#220）・未登録のコード値（#158）は、この PR に含めない。

### 88.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/criteria-edit-page.test.tsx`（2 件追加） | 既定値のときは「既定値」だけを示す | 「現在の状態: 既定値」（最終変更・版を示さない） |
| | 条件名の説明のボタン | 「条件名」のラベルで入力欄を探せる（ボタンは混ざらない）。「条件名の説明」を開くと、診断メッセージ・判断基準の表・「どの条件に当てはまったか」を含む説明が出る |
| `tests/unit/frontend/status-codes-page.test.tsx`（2 件追加） | 凡例の開閉と内容 | はじめは閉じている（`aria-expanded=false`）。開くと、正常・注意・異常の意味と対応の目安（「農作業者の確認が望ましい」「農作業者の対応が必要」）、観点（収穫速度・メンテナンス性・耐久性）への使われ方を示し、「不明」は示さない。もう一度押すと閉じる |
| | 参照のみの利用者 | 権限がなくても、凡例を開ける |
| `tests/e2e/UC-17-manage-status-codes.ts`（1 件追加。閲覧者の既存の 1 件に、凡例を開く確認を追加） | 「カテゴリの見かた」の開閉 | 閉じている → 開く（3 カテゴリの意味・「不明」なし・観点名）→ 閉じる。コードの説明（「—」）は、凡例を開いても変わらない |
| `tests/e2e/UC-19-edit-criteria.ts`（1 件追加） | 条件名の説明 | ボタンを開くと、診断メッセージ・判断基準の表・「どの条件に当てはまったか」が出る。Esc で閉じる。入力欄は、ラベルで操作できる |

### 88.2 変更した既存のテスト（承認済みの仕様変更〔版の表示の廃止〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/frontend/criteria-edit-page.test.tsx`（「変更済みなら、…を示す」） | 「版: v2」を含む → 「変更済み」「最終変更」「変更者: worker-1」を含み、「版」「v2」を含まない | 内部の版を示さない（SC-13-5） |
| 同上（「変更者・変更日時が不明な変更済みの判断基準は…」） | 「版だけを示す」→ 「現在の状態: 変更済み」だけを示す（全文一致） | 同上 |
| 同上（版つき更新。「読み込み直すと、最新の内容と版で、保存できる」） | 読み込み直しの待ちの条件を、「版: v3」→ 「変更者: worker-2」（他の管理者の変更の表示）に変えた | 版を示さないため。別の利用者の変更が表示されることで、読み込み直しを確認する |
| `tests/e2e/UC-19-edit-criteria.ts`（「閾値を編集して保存すると、変更済み…」） | 「版: CUSTOM-1」→ 「最終変更」を含み、「版」「CUSTOM」を含まない。「変更者: e2e-user」「2026/10/09」は、そのまま | 同上 |
| 同上（「変更を繰り返すと、版が進む」） | 画面の「版: CUSTOM-1」「版: CUSTOM-2」→ 画面は「変更済み」（「版」を含まない）。内部の版は、API の `version` で、`CUSTOM-1` → `CUSTOM-2` を確認する（2 回目は、通知の文言が 1 回目と同じため、`expect.poll` で待つ） | 版は、画面から API の確認へ。検査の中身（版が進むこと）は、維持 |
| 同上（同時編集の検出 2 件） | 「版: CUSTOM-1」「版: CUSTOM-2」→ 「変更済み」・変更者の表示（読み込み直したあとは、先に保存した利用者 A の ID。保存したあとは、利用者 B の ID）と、API の `version`（`CUSTOM-1`・`CUSTOM-2`） | 同上 |
| `tests/e2e/scenario-criteria-change.ts`（「Aが判断基準を緩める・厳しくする…」） | 保存後の「版: CUSTOM-1」→ 「変更済み」（「版」を含まない）。厳しくしたあとの「版: CUSTOM-2」→ 「変更済み」 | 同上 |

観点の詳細（SC-03）・満足度の詳細（SC-04）の判断基準の「変更済み（版: …）」の検査（`tests/unit/frontend/viewpoint-pages.test.tsx` の 2 か所、`UC-19-edit-criteria.ts`・`scenario-criteria-change.ts` の観点の詳細の確認）は、その時点では、表示を変えていないため、変えていない（その後、92 章〔#154 の追加〕で、「版」の表示をやめ、期待値を変更した）。

変えた語・構造（`criteria-state`・`版:`・`CUSTOM-`・`変更者`・`条件名`・ステータスコードの画面の構成）で、単体・結合・E2E・負荷（`tests/stress`）・スモーク・CSP・IaC（`infra/test`）のテストを検索した。負荷テスト・CSP・スモークは、`criteria-state` の文言・版を見ておらず、変更不要（ステータスコード・判断基準の画面を開く操作のみ）。影響する E2E のファイル（`UC-17`・`UC-19`・`UC-02`・`scenario-criteria-change`・`scenario-responsive-layout`・`scenario-configuration-changes`・`scenario-dialogs`・`scenario-sidebar`）は、すべて実行した。

### 88.3 実測

手元（Windows。2026-11-23。ほかの作業が同時に動いている）:

- 新しい単体の 4 件は、実装の前に書き、失敗を確認してから実装した（実装前に、新しい 3 件〔条件名の説明 1 件・凡例 2 件〕と、変更した既存の 2 件が失敗した。「既定値のときは…」の 1 件は、実装前も成功）。E2E の 2 件は、実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 191 ファイル・4258 件のうち、4256 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.05%・Branches 95.44%・Functions 99.21%・Lines 99.03%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: `UC-17-manage-status-codes.ts`・`UC-19-edit-criteria.ts`・`scenario-criteria-change.ts`・`scenario-responsive-layout.ts`・`scenario-configuration-changes.ts`・`scenario-dialogs.ts`・`scenario-sidebar.ts`・`UC-02-view-viewpoint-detail.ts` の 8 ファイル・200 件が、すべて成功（7.3 分）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP（`playwright.csp.config.ts`）、画面の目視（凡例・説明のボタンの見た目・ライト・ダーク・スマートフォン幅）、スクリーンリーダー（凡例・「条件名の説明」の読み上げ）


## 89. 通知一覧の経過・回復日時・メモ（SC-05-1）と、種別名「状態の悪化」（SC-05-2）（#159 の PR 1）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +16 件、E2E を +2 件にした。Issue #159 の方針 1・2（承認済み。ADR-0019 の D-42）: (1) 通知一覧の各行に、回復日時（「11:20 に回復（20 分）」「未回復」。状態変化の通知だけ）と、開閉できる欄「経過・メモ」を置く（経過: 「11:00 異常 → 11:20 正常 → 11:40 異常」。メモ: 共有・追記のみ・入力者と日時つき。入力は `manual-entry:write` の権限）。API（#238・#239）は変えない。推奨アクションは、一覧に載せない。(2) 通知の種別名「異常検知」を、「状態の悪化」にする（絞り込みの選択肢も同じ）。通知の本文（メッセージ）・Web Push の見出しは、変えていない。観点の詳細へのリンクの遷移（SC-05-6）・10 秒の再取得でのずれ（SC-05-10）は、この PR に含めない。

### 89.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/notification-progress.test.tsx`（16 件追加） | 種別名 | 「状態の悪化」。絞り込みの選択肢は、すべて・状態の悪化・データ取得失敗・連携の期限切れ |
| | 回復日時・経過 | 回復あり（「11:20 に回復（20 分）」・経過）・未回復・日付をまたぐ（月/日つき・時間と分）。経過なし（`progress` が null・なし）の通知は、経過・回復を出さず、メモの欄だけ。推奨アクションを出さない（5 件） |
| | メモ | 見出しの件数・開くまで読み込まない・入力の古い順に入力者・日時つきで示す・メモなし・追記（前後の空白を除いて送る・結果の通知・入力欄を空に・件数の更新）・空の入力は送らずエラー・追記の失敗はエラー（入力を残す）・読み込みの失敗・権限なしは読むだけ・権限ありは入力できる（8 件）。編集・削除の操作がない |
| | 表示の整形 | `formatShortDateTimeJst`（同じ日は時刻だけ・違う日は月/日つき・日本時間の 0 時台）・`formatElapsed`（1 分未満・分・時間と分・日と時間）（2 件） |
| `tests/e2e/UC-22-manage-notifications.ts`（2 件追加） | 経過・回復日時 | 異常 → 正常（5 分後）→ 異常（25 分後）: 最初の通知は「回復（5 分）」と経過、最新の通知は「未回復」。推奨アクションは出ない |
| | メモ | 取り込み失敗の通知は、経過・回復を出さない。空は追記できない・追記すると入力者・日時つきで残る・読み込み直しても残る・別の利用者（管理者）にも見える・編集・削除の操作がない |

### 89.2 変更した既存のテスト（承認済みの仕様変更〔種別名〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/frontend/notifications-page.test.tsx`（「通知を、日時・種別・…で表示する」） | 1 行目の種別の期待値「異常検知」→「状態の悪化」。ほかの 1 件は、テスト名の語のみ | 種別名の変更（SC-05-2） |
| `tests/e2e/UC-22-manage-notifications.ts` | 一覧の行の種別「異常検知」→「状態の悪化」。種別の絞り込みの 9 通りと「…の通知から、対象の観点の詳細を開く」は、テスト名の語のみ | 同上 |
| `tests/e2e/UC-10-detect-and-notify.ts` | 通知の行の種別「異常検知」→「状態の悪化」 | 同上 |
| `tests/stress/stress-01-single-user.ts`（種別での絞り込み） | 測定の名称と、全行が含む語を、「状態の悪化」に | 同上。**手元では実行していない**（CI の `ci:full` で確認） |
| `UC-05-check-alert.ts`・`scenario-outage-recovery.ts` | コメントの語のみ | 同上 |

この文書の、UC-05・UC-10・UC-22 と通知の一覧の単体テスト（U-notifications-page）の該当する記述も、「状態の悪化」に合わせた。Web Push の通知の見出し（`push-payload.ts`）と、その単体テスト（「異常検知」）は、変えていない。

変えた語・構造（`異常検知`・`kindLabels`・通知の一覧の行・`.notification-message` の中身）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。通知の一覧の行を使う E2E（UC-05〜14・19・21〜24 と、`scenario-*` の 6 ファイル）は、すべて実行した（89.3）。結合テスト（`evaluation-notification.test.ts`）の「異常検知と通知」は、機能の名称で、画面の種別名ではなく、変更不要。スモーク・CSP は、種別名を見ておらず、変更不要。

### 89.3 実測


手元（Windows。2026-11-23）:

- 新しい単体の 16 件は、実装の前に書き、失敗を確認してから実装した（実装前は、16 件すべてが失敗）。E2E の 2 件は、画面の実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 192 ファイル・4274 件のうち、4272 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.04%・Branches 95.4%・Functions 99.22%・Lines 99.02%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 通知の一覧の行を使う 21 ファイル・547 件（UC-05〜14・19・21〜24 と、`scenario-*` の 6 ファイル）。546 件が成功、1 件が失敗（`UC-19-edit-criteria.ts` の 1 件）。失敗は、同じ出力先を使う別の実行を誤って重ねて起動したため、Playwright の記録ファイルが消えた（ENOENT）ことによる。その 1 件を単独で再実行して成功（1 件）。結果として 547 件すべてが成功。所要時間は 19.1 分（単体・結合の全件と同時に実行）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認。種別の絞り込みの測定の語を変更した）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP（`playwright.csp.config.ts`）、画面の目視（経過・メモの欄の見た目・ライト・ダーク・スマートフォン幅）、スクリーンリーダー（開閉の欄・メモの入力の読み上げ）

## 90. 通知から観点のドロワーへの遷移（SC-05-6）と、通知一覧の再取得での新着の扱い（SC-05-10）（#159 の PR 2）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +9 件、E2E を +2 件にした。Issue #159 の方針 4・6（承認済み。ADR-0019 の D-42）: (1) 観点のある通知の「詳細を確認」は、全画面の観点のページ（`/viewpoints/…`）ではなく、ダッシュボード上のドロワー（`/?viewpoint=観点`。視点・期間は付けない）で開く。開くとき、ダッシュボードの対象のハウスは、通知のハウス（`facilityId`）になる（通知の設備が、そのハウスの配下なら、ドロワーは、その設備で開く。設備が別のハウスへ移った・階層にないときは、通知のハウス）。取り込み失敗などの通知の遷移（取り込みの状況）と、既読になる動作は、変えない。(2) 通知一覧の約 10 秒の再取得で、新しい通知が先頭に入ると、表示中の行が下へずれることを、単体テストで再現し（90.3）、新着は自動では加えず、「新着あり（N 件）。押すと更新します」を示す（押すと、新着を含めて更新する）形にした。開いている「経過・メモ」の欄・入力途中のメモは、再取得で、閉じない・失われないことを確認した（行が、同じ通知のまま保たれるため。修正の前後で同じ）。API・DB は、変えていない。

### 90.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/notifications-polling.test.tsx`（6 件追加） | 新着の扱い | 再取得で新しい通知が届いても、表示中の行は動かず、「新着あり（1 件）」を示す。押すと、新着を先頭に加えて更新し、表示を消す（1 件）。再取得のたびに、件数を数え直す（1 件 → 2 件）（1 件） |
| | 欄・入力の保持 | 開いている「経過・メモ」の欄と、入力途中のメモは、再取得のあとも、同じ行（同じ要素）で、閉じない・失われない（1 件） |
| | 内容の更新 | 表示中の通知の内容（既読・メモの件数）は、再取得で、その場で更新する（行の位置・数は変わらず、「新着あり」も出ない）（1 件） |
| | 自分の操作のあと | 個別の既読のあとは、新着を含めて更新する（1 件） |
| | 絞り込みの変更 | 条件を変えると、新しい条件の一覧を、そのまま示す（「新着あり」を出さない）（1 件） |
| `tests/unit/frontend/notifications-page.test.tsx`（3 件追加） | 設備の選択 | ロボット・センサーの通知は、通知のハウス（ハウス 2）をダッシュボードの対象にし、観点の詳細は、通知の設備で開く（ほかのハウスを、対象にしない）。設備が、通知のハウスの配下にない（移動した）・階層にない（削除した）ときは、通知のハウスを対象にする（3 件） |
| `tests/e2e/UC-22-manage-notifications.ts`（2 件追加） | ドロワーへの遷移 | 別のハウスのセンサーの通知から開くと、URL が `/?viewpoint=…`、ドロワーが通知の設備（センサー 2）で開き、ダッシュボードの対象のハウスがハウス 2（異常のカード）。閉じても、ハウス 2 のまま |
| | 新着の表示 | 画面を開いたまま、新しい通知を作ると、約 10 秒の再取得のあと、「新着あり（N 件）」を示し、表示中の行は動かない。押すと、新着が先頭に入り、表示が消える |

### 90.2 変更した既存のテスト（承認済みの仕様変更〔遷移先が、全画面のページから、ドロワーへ〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/frontend/notifications-page.test.tsx`（「状態の悪化の通知から観点の詳細を開くと…」「既読の通知から詳細を開いても…」） | 遷移先の期待値 `/viewpoints/environmentalAdaptability` → `/?viewpoint=environmentalAdaptability`（リンクの `href` と、現在の位置）。ドロワーが開くことを追加。「取り込み失敗の通知からは…」は、リンクの `href` が `/settings/ingestion` のままであることを追加 | 遷移先の変更（SC-05-6） |
| `tests/e2e/UC-22-manage-notifications.ts`（「…の観点の詳細を、ダッシュボード上のドロワーで開くと…」） | URL `/viewpoints/…` → `/?viewpoint=…`。見出し h1 → ドロワーの h2（ダッシュボードの h1 が残ることを追加）。対象の設備の選択は、ドロワーの中で確認 | 同上 |
| `tests/e2e/UC-05-check-alert.ts`（通知から開く 2 件） | 見出し h1 → ドロワーの h2、対象の設備の選択は、ドロワーの中で確認。URL の期待値を追加。ドロワーを閉じてから（Esc）、通知の一覧へ戻る。注意の通知の 1 件は、ドロワーが開くことを追加 | 同上 |
| `tests/e2e/UC-12-manage-equipment.ts`・`scenario-criteria-change.ts`・`scenario-manual-entry-sharing.ts` | ドロワーが開くことの確認を追加。見出しは h1 → h2。次の画面へ移る前に、ドロワーを閉じる（背面のスクリーンが、メニューの操作を受けないため） | 同上 |
| `tests/e2e/scenario-viewpoint-drawer.ts` | 冒頭のコメントのみ（通知の「詳細を確認」も、ドロワー） | 同上 |
| `tests/stress/stress-01-single-user.ts` | 通知の「詳細を確認」のあと、メニューへ移る前に、ドロワーを閉じる（Esc）。**手元では実行していない**（CI の `ci:full` で確認） | 同上 |

変えた語・構造（`詳細を確認`・`PATHS.viewpoint`・`/viewpoints/`・通知の一覧の再取得）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。通知から観点の詳細を開くのは、上の E2E と負荷テストだけ（`/viewpoints/` を `goto` で直接開くテストは、通知の遷移ではないため、変えていない）。

### 90.3 実測

SC-05-10 の再現確認（修正の前）: 通知一覧の 2 行を表示し、再取得（10 秒）で、先頭に新しい通知を返すと、操作中の 2 行目が、3 行目へ、ずれた（`notifications-polling.test.tsx` の 3 件が失敗）。開いている「経過・メモ」の欄と入力途中のメモは、行が同じ通知のまま保たれ、閉じない・失われない（実機での確認は、していない）。再現した（行がずれる）ため、方針どおり、新着を自動では加えない形に直した。

手元（Windows。2026-11-23）:

- 新しい単体の 9 件（`notifications-polling.test.tsx` の 6 件と、`notifications-page.test.tsx` の 3 件）は、実装の前に書き、失敗を確認してから実装した（実装前は、`notifications-polling.test.tsx` の 6 件のうち 4 件〔残りの 2 件は、表示中の行の更新と、絞り込みの変更で、修正の前後で同じ動作〕と、`notifications-page.test.tsx` の 5 件〔新規の 3 件と、遷移先を変えた既存の 2 件〕が失敗。合計 9 件）。E2E の 2 件は、画面の実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 193 ファイル・4283 件のうち、4281 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: Statements 99.04%・Branches 95.38%・Functions 99.22%・Lines 99.02%
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 影響する 8 ファイル（UC-05・UC-10・UC-12・UC-22・UC-24・`scenario-criteria-change`・`scenario-manual-entry-sharing`・`scenario-viewpoint-drawer`）175 件。1 回目は、171 件が成功、4 件が失敗（UC-05 の 2 件・UC-22 の 2 件。いずれも、新しい検査の書き方の誤り: ドロワーの h2 が複数あり〔strict mode〕、新着の表示後の先頭の行の文面が、同じ時刻の通知の並びで変わらないことを期待していた）。検査を直して、UC-05 と UC-22 の 2 ファイル 53 件を再実行し、すべて成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認。通知の「詳細を確認」のあとに、ドロワーを閉じる操作を足した）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP（`playwright.csp.config.ts`）、画面の目視（ドロワー・「新着あり」の見た目・ライト・ダーク・スマートフォン幅）、実機での行のずれ（SC-05-10 は、単体テストでの再現）、スクリーンリーダー（「新着あり」の読み上げ）

## 91. Web Push の通知の見出しを「状態の悪化」に（#159 の追加。SC-05-2 の続き）に伴う、テストの変更

この章は、1.2 節の追記のとおり、増分は 0 件（テストの追加はなく、既存の単体の期待値を変えた）。通知の種別「異常検知」の画面の名前を「状態の悪化」にした（89 章）のに合わせ、Web Push の通知の見出し（`src/backend/application/notification/push-payload.ts` の `TITLES.STATUS_CHANGE`）を、「異常検知」から「状態の悪化」にした。ほかの種別の見出し（「データ取得失敗」「連携の期限切れ」）と、通知の本文（メッセージ）は、変えていない。

### 91.1 変更した既存のテスト（承認済みの仕様変更〔見出しの語〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/backend/application/push-payload.test.ts`（「種別の表示名を見出しに、メッセージを本文に…」） | 見出しの期待値「異常検知」→「状態の悪化」 | 見出しの語の変更 |
| `tests/unit/backend/infrastructure/web-push-notifier.test.ts`（「購読の宛先・鍵へ、通知の見出し・本文・識別子を送る…」「見出しは、通知の種別…の表示名」の `STATUS_CHANGE` の行） | 送る内容の見出し「異常検知」→「状態の悪化」。種別ごとの見出しの表の `STATUS_CHANGE` の行も同じ | 同上 |
| `tests/unit/backend/infrastructure/web-push-library-sender.test.ts` | 送る本文の例（`{"title":"状態の悪化"}`）と、暗号化された本文が平文を含まないことの確認の語を、「状態の悪化」に | 同上（ライブラリの送信の検証。振る舞いは同じ） |

変えた語（`異常検知`・`TITLES`・`buildPushPayload`）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。見出しを検証するのは、上の単体 3 ファイルだけ。E2E（UC-23）は、Web Push を記録だけのダミーで検証し、見出しの語を使わない（`title` は、ダミーの値）。結合テスト（`evaluation-notification.test.ts`）の「異常検知」は、ユースケースの名前で、見出しではない。画面（`notification-progress.test.tsx`）の「異常検知」は、画面で使わないことの確認で、画面の種別名のまま。

### 91.2 実測

手元（Windows。2026-11-23）:

- 実装の前に、期待値を変えて実行し、失敗を確認した（`push-payload.test.ts` の 1 件、`web-push-notifier.test.ts` の 2 件。実装前は、3 件が失敗）。実装後は、成功。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 193 ファイル・4283 件のうち、4281 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: Web Push の配信・通知を使う UC-10・UC-23・UC-24 の 106 件が、すべて成功（見出しの語を検証するテストは、ない）。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認。この変更は、負荷テストの対象〔画面〕に影響しない）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP、実機での Web Push の見出しの表示（実機確認は、別の作業）。

## 92. 観点の詳細（SC-03）・満足度の詳細（SC-04）の判断基準の「版」の表示の廃止（#154 の追加。SC-13-5 の続き）に伴う、テストの変更

この章は、1.2 節の追記のとおり、増分は 0 件（テストの追加はなく、既存の単体・E2E の期待値を変えた）。判断基準の編集（SC-13）で「版: CUSTOM-1」の表示をやめた（88 章）のに合わせ、観点の詳細（SC-03。`criteria-table.tsx`）と満足度の詳細（SC-04。`satisfaction-page.tsx`）の判断基準の状態の表示を、「変更済み（版: V2）」から「変更済み」だけにした。API の `version`・内部の版（`V2`・`CUSTOM-1` など）は、変えていない（as-built.md の I-13 は、内部の既知の制約のまま）。画面の文言の定義 `MESSAGES.viewpoint.criteriaVersion`（「版」）は、使う箇所がなくなったため、削除した。

### 92.1 変更した既存のテスト（承認済みの仕様変更〔画面の「版」の表示の廃止〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/frontend/viewpoint-pages.test.tsx`（「変更した判断基準・ステータスコードで判定する観点: …」） | 判断基準の状態の期待値「変更済み（版: V2）」→「変更済み」（完全一致）。テスト名の語も追従 | 版の表示の廃止（SC-03） |
| 同上（「総合満足度の判断基準を変更しているときは、…」） | 同「変更済み（版: V3）」→「変更済み」（完全一致）。テスト名の語も追従 | 同（SC-04） |
| `tests/e2e/UC-19-edit-criteria.ts`（「閾値を編集して保存すると、…」「同時編集の検出」の観点の詳細側の確認 2 か所） | `toContainText('変更済み（版: CUSTOM-1）')` → `toHaveText('変更済み')`（完全一致なので、「版」を含まないことも確認する） | 同 |
| `tests/e2e/scenario-criteria-change.ts`（利用者 B の観点の詳細） | 同上 | 同 |

変えた語・構造（`criteria-state`・`変更済み`・`版`・`criteriaVersion`）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。判断基準の状態の表示（`criteria-state`）を検証するのは、上のファイルと、`UC-02-view-viewpoint-detail.ts`（「既定値」の確認だけ）。結合・負荷・スモーク・CSP・IaC のテストには、この表示を検証するものはない。

### 92.2 実測

手元（Windows。2026-11-23）:

- 実装の前に、期待値を変えて実行し、失敗を確認した（`viewpoint-pages.test.tsx` の 2 件が失敗）。実装後は、成功。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 193 ファイル・4283 件のうち、4281 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 判断基準の状態を検証する UC-02・UC-19・`scenario-criteria-change` の 139 件が、すべて成功。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認。この表示を検証する負荷テストはない）、全件の E2E（CI で確認）、スモーク（`tests/smoke`）・CSP、画面の目視（ライト・ダーク・スマートフォン幅）。

## 93. 入力データの修正のダイアログ化（SC-07-2）と、修正・削除の後の評価の更新の表示（D-27。DELETE の応答の変更）（#150 の PR 2）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +8 件、結合を +1 件、E2E を +2 件にした。Issue #150 の方針 2・3（承認済み）: (1) 入力データ一覧（SC-07）の修正の編集欄を、表の上のインラインのパネルから、設定の画面（#364〜#366）と同じダイアログ（`Modal`。幅は広め〔880px〕。キャンセル・Esc・✕ で閉じ、保存に成功すると閉じ、閉じると「修正」のボタンへフォーカスが戻る）にした。ダイアログのテスト ID は、`entry-edit` のまま。(2) 修正・削除の後に、保存（SC-06）と同じ部品（`ManualEntryResult`）で、評価の更新（ローカル〔`DONE`〕: 関連する観点のステータス／AWS〔`DEFERRED`〕: 「ステータスへの反映には、数分かかります」）を示す。結果の表示のテスト ID は、`entries-notice` のまま（見出しが「修正しました」「削除しました」。以前は、見出しのない 1 行の通知）。(3) `DELETE /manual-entries/{id}` の応答を、204（本文なし）から、200（保存と同じ形。`entry` は削除済みの入力）に変えた。権限・閲覧範囲・変更履歴・再評価・連携キューの挙動は、変えていない。DB は、変えていない。

### 93.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/entry-pages.test.tsx`（9 件追加。既存の 1 件を置き換え） | ダイアログ（SC-07-2） | 「修正」で、名前が「入力内容の修正」のダイアログ（`aria-modal`。表の上のパネルの中ではない）が開き、入力内容を表示する（1 件）。キャンセルで閉じ、「修正」のボタンへフォーカスが戻る（1 件）。Esc と ✕ でも閉じ、API を呼ばない（1 件）。保存に成功すると閉じる。サーバーのエラーでは、閉じず、エラーを示す（1 件） |
| | 評価の更新の表示（D-27） | 修正の後: ローカル（`DONE`）は「入力内容を修正し、評価を更新しました…」と関連する観点のステータス（リンクを含む。一覧へのリンクは出さない）、AWS（`DEFERRED`）は「ステータスへの反映には、数分かかります」（2 件）。削除の後: 同じ 2 通り（2 件）。関連する観点がなければ、その旨。次の「削除」を押すと、結果は消える（1 件） |
| `tests/integration/manual-entry-deferred-evaluation.test.ts`（1 件追加） | 削除の応答（`deferred`） | `DELETE` が 200 で、`evaluation` は `DEFERRED`、`entry` は削除済み、関連する観点のステータスは、前回の評価の値（共有のスキーマで読める） |
| `tests/e2e/UC-18-manage-entries.ts`（2 件追加） | ダイアログの操作 | 「修正」で、ダイアログが開き（画面内）、最初の入力欄（対象の設備）にフォーカスがある。背面のスクロールを止める。Esc・✕・キャンセルのそれぞれで閉じ、そのたびに「修正」のボタンへフォーカスが戻る。結果の通知は出ない |
| | 修正の後の評価の更新 | 修正前の MTTR 10 時間（異常）を、90 分（1.5 時間）へ修正すると、「入力内容を修正し、評価を更新しました」と、関連する観点（メンテナンス性）が「正常」。一覧へのリンクは出ず、ダッシュボードへのリンクがある |

### 93.2 変更した既存のテスト（承認済みの仕様変更〔削除の応答 204 → 200、修正・削除の結果の表示、修正のダイアログ化〕に伴う。緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/integration/management-api.test.ts`（「削除すると、観測値も集計から外れ、評価を更新し、変更履歴に削除前の内容を残す」） | 応答の期待値 204 → 200。本文が共有のスキーマ（`ManualEntrySaveResponseSchema`）で読め、`entry` が削除済み・`evaluation` が `DONE`・関連する観点（操作性）が「不明」であることを追加 | 削除の応答の変更 |
| `tests/integration/facility-scope-api.test.ts`（「修正・削除: 範囲内の入力は、他人の入力にもできる。範囲外の入力は 404…」） | 範囲内の削除の期待値 204 → 200。本文の `entry`（識別子・削除済み）を追加。範囲外の 404 は、変えていない | 同上 |
| `tests/integration/manual-entry-deferred-evaluation.test.ts`（sync・deferred の「保存・修正・削除…」の 2 件） | 削除の応答の `evaluation`（`DONE`・`DEFERRED`）の期待値を追加 | 同上 |
| `tests/e2e/UC-10-detect-and-notify.ts`・`UC-11-federate-data.ts` | 削除（API）の応答の期待値 204 → 200 | 同上 |
| `tests/unit/frontend/entry-pages.test.tsx`（削除の 3 件・修正の 2 件） | 削除の応答の準備を、204（本文なし）から、200（保存と同じ形）に。結果の確認を、通知の本文全体（「修正しました」）から、結果の見出し（「修正しました」「削除しました」）に。修正のダイアログの検証（`entry-edit`）は、そのまま使える | 同上・結果の表示の変更 |
| `tests/e2e/UC-18-manage-entries.ts`・`scenario-manual-entry-sharing.ts`・`UC-12-manage-equipment.ts`・`tests/smoke/smoke-01-flow.ts`・`tests/stress/stress-01-single-user.ts` | 結果の確認を、`entries-notice` の本文全体から、その中の見出し（「修正しました」「削除しました」）に。UC-18 の幅の狭い画面の確認に、修正のダイアログが画面に収まることを追加。**スモーク・負荷テストは、手元では実行していない** | 結果の表示の変更・ダイアログ化 |

変えた語・構造（`entry-edit`・`entries-notice`・`DELETE /manual-entries`・`deleteManualEntry`・`204`・`noContent`）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。修正の編集欄が「表の上のインラインのパネル」であることを前提にした検査は、なかった（テスト ID `entry-edit` の下で、入力欄を操作するだけ。ダイアログも同じ ID）。削除の応答が 204 であることを前提にした検査は、上の 5 か所（結合 2・E2E 2〔UC-10・UC-11〕と、単体のフェイクの応答）。`api` の補助（`tests/e2e/support/app.ts` の `apiOk`）は、204 のとき `undefined` を返す処理のままで、200 でも動く（ほかの 204 の API のため）。

### 93.3 実測

手元（Windows。2026-11-23）:

- 単体（frontend）の新しいテストは、実装の前に書き、失敗を確認してから実装した（実装前は、ダイアログの `role="dialog"` がなく、結果は本文のない 1 行の通知だった）。結合は、期待値を書いたが、バックエンドの実装を先に済ませてから実行した（実装前の失敗は確認していない）。E2E は、画面の実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 193 ファイル・4292 件のうち、4290 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件（実行前の 4283 件に、追加の 9 件〔単体 8・結合 1〕）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 影響する 12 ファイルを実行し、すべて成功。UC-06（34 件）・UC-07（58 件）・UC-10（46 件）・UC-11（18 件）・UC-12（39 件）・UC-18（58 件）・UC-20（45 件）・`scenario-manual-entry-sharing`（1 件）・`scenario-responsive-layout`（7 件）・`scenario-dialogs`（10 件）・`scenario-entry-category`（7 件）・`scenario-entry-slider`（8 件）。UC-18 は、1 回目に、新しい検査 1 件が失敗した（修正後のメンテナンス性が「不明」。取り込み済みのステータスの準備〔UC-06 と同じ〕を、新しい検査に足していなかったため。検査の準備の誤りで、画面の不具合ではない）。準備を足して、UC-18 の全件を再実行し、58 件すべて成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認。結果の見出しの検査に変えた）、スモーク（`tests/smoke`。AWS。結果の見出しの検査に変えた）、全件の E2E（CI で確認）、CSP、AWS での削除の応答（`deferred`。結合テストで確認）、画面の目視（ダイアログ・結果のパネルの見た目・ライト・ダーク・スマートフォン幅の実機）、スクリーンリーダー（ダイアログ・結果の読み上げ）、費用・性能の実測（削除の応答に、関連観点のステータスの読み出しが 1 回加わる。実測は未確認）

## 94. 変更履歴への導線（SC-07-10・SC-09-5・SC-13-6。#152 の SC-08-4）と、変更履歴の API の対象の ID の条件・対象を絞った表示の手動更新（#155 の PR 3）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +23 件、結合を +6 件、E2E を +4 件にした。Issue #155 の方針 5（承認済み）と、読み取り量の判断（案 C）: (1) 変更履歴（SC-08）を、URL の `targetType`・`targetId` で、対象を指定して開けるようにし、チップ「対象: 種類（名前）」と「解除」を示す（ID の入力欄は設けない）。(2) 変更履歴の API（`GET /audit-logs`）に、対象の ID の条件（`targetId`。1〜200 文字）を足した。読んだ後に絞る（索引なし。DB は変えない）。(3) 対象を指定した表示は、読み取りの量を抑えるため、自動の更新（約 10 秒ごと・タブへ戻ったとき）を止め、手動の「更新」にする（`usePolling` の間隔に `null`）。(4) 入力データ一覧の各行の「履歴」、計測データの手動入力の行の「入力データを開く」「履歴」、判断基準の編集の「変更履歴を見る」。履歴へのリンクは、変更履歴の権限（`audit:read`）がある利用者にだけ示す。

### 94.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/history-links.test.tsx`（23 件。新規） | 入力データ一覧の「履歴」（5 件） | 変更履歴の権限があれば、各行に「履歴」があり、対象の種類=手動入力・入力の ID の変更履歴を開く。ID に URL に使えない文字があってもエンコードする。権限がなければ「履歴」を示さず（修正は示す）、入力の権限がなくても変更履歴の権限があれば「履歴」を示し（修正は示さない）、どちらもなければ操作の列を示さない |
| | 計測データの手動入力の行（5 件） | 計測ごとの一覧の手動入力の行に、「入力データを開く」（設備・計測日の日本時間の日で絞る）と「履歴」。UTC では前日の計測日時でも、日本時間の日にする。自動取り込みの行には示さない。履歴の権限がなければ「履歴」を示さない。項目ごとの一覧でも同じ |
| | 判断基準の編集（2 件） | 変更履歴の権限があれば「変更履歴を見る」（種類=判断基準・観点の ID）。権限がなければ示さない |
| | 変更履歴の対象の絞り込み（7 件） | URL の種類・ID を API のクエリに渡し、チップに名前（計測日時・設備名・項目）で示す（ID の入力欄はない）。判断基準は観点名、設備は設備名、解決できなければ種類だけ。「解除」で ID だけを外す（種類・操作種別は残る）。条件の数に数え、条件のクリアで外れる。種類のない ID は無視する。対象を絞らない表示は、チップも「更新」もない |
| | 手動の更新（2 件）・`usePolling`（2 件） | 対象を絞った表示は、定期の取得も、タブへ戻ったときの取得もしない。「更新」で取り直す。対象を絞らない表示は、これまでどおり定期に取得する。`usePolling` の間隔に `null` を指定すると、最初の取得と `reload` だけで取得し、数値へ変わると定期の取得を始める |
| `tests/integration/management-api.test.ts`（5 件） | `GET /audit-logs` の `targetId` | 対象の種類と ID の絞り込み（一致・該当なし・種類が違う〔3 件〕）。ある入力の履歴（登録・編集・削除）だけを返し、別の入力の履歴を含めない。種類なしの単独指定と、ページ分割でも、対象の履歴だけを返す |
| `tests/integration/api-hardening.test.ts`（1 件） | 入力の検証 | `targetId` が空・201 文字は 400。通常の値は 200 |
| `tests/e2e/UC-18-manage-entries.ts`（2 件） | 一覧の「履歴」から変更履歴へ | 各行の「履歴」で、その入力の履歴だけが出る（センサーの入力の履歴は出ない）。チップに名前が出る。対象を絞った表示は、API で履歴を足しても自動では増えず、「更新」で増える。「解除」で、同じ種類の全体に戻り、「更新」のボタンはなくなる。対象が該当なしなら「該当する履歴はありません」。条件のクリアでチップが消える |
| `tests/e2e/UC-19-edit-criteria.ts`（1 件） | 判断基準から変更履歴へ | 「変更履歴を見る」で、その観点の判断基準の履歴だけが出て、チップに観点名が出る |
| `tests/e2e/UC-20-view-observations.ts`（1 件） | 計測データから入力データ・履歴へ | 手動入力の行に「入力データを開く」「履歴」があり、自動取り込みの行にはない。「入力データを開く」で、設備・日で絞った入力データ一覧（その入力 1 件）へ。「履歴」で、その入力の履歴（チップに項目名）へ |

### 94.2 変更した既存のテスト（緩和・削除・スキップなし）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/integration/repository-contract.test.ts`（変更履歴の絞り込み） | 対象の ID の検査を追記（対象の種類と ID・一致しない ID） | `targetId` の追加。既存の期待値は変えていない |
| `tests/integration/dynamodb-adapter.test.ts`（変更履歴・手動入力） | 対象の ID の検査を追記（ページを送る・該当なし） | 同上 |
| `tests/e2e/UC-20-view-observations.ts`（「手動入力（UC-07）で保存したデータは、手動入力として一覧に現れ、入力の削除（UC-18）で、一覧から外れる」） | 手動入力の行の取得元のセルの期待値を、「手動入力」から、「手動入力入力データを開く履歴」（取得元の文字と、導線のリンクの文字。管理者の画面）に変更 | 手動入力の行の取得元の下に、導線（入力データを開く・履歴。SC-09-5）を加えた。厳しさは、変えていない（完全一致のまま） |
| `tests/e2e/UC-18-manage-entries.ts`（閲覧者） | 行の「履歴」が出ない検査を追記 | 権限による出し分け |
| `tests/e2e/UC-19-edit-criteria.ts`（閲覧者） | 「変更履歴を見る」が出ない検査を追記 | 同上 |

変えた語・構造（取得元のセル・操作の列・`measurement-row`・`entry-row`・`audit-row`・`/audit-logs`・`usePolling`・判断基準の編集の見出しまわり）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。取得元のセルが「手動入力」の文字だけであることを前提にした検査（完全一致）は、UC-20 の 1 か所（実際の手動入力の行）。ほかは、`toContainText`、または、導線のない合成の観測値の行（入力の ID がない）。負荷テスト・スモークは、手元では実行していない（下の「未確認」）。

### 94.3 実測

手元（Windows。2026-11-23）:

- 新しいテスト（単体・結合）は、実装の前に書き、失敗を確認してから実装した（実装前は、単体 16 件が失敗）。E2E は、画面の実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 194 ファイル・4321 件のうち、4319 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 影響する 20 ファイル（573 件。UC-02・06・07・08・09・11・12・13・17・18・19・20、`scenario-manual-entry-sharing`・`scenario-responsive-layout`・`scenario-criteria-change`・`scenario-configuration-changes`・`scenario-entry-slider`・`scenario-sidebar`・`scenario-dialogs`・`scenario-entry-category`）を実行し、1 回目は 572 件が成功、1 件が失敗した（UC-20「手動入力（UC-07）で保存したデータは、手動入力として一覧に現れ…」。取得元のセルの完全一致の検査。手動入力の行に導線が加わったため。承認済みの仕様変更。94.2）。期待値を、仕様どおりに更新して、UC-20 の全件（46 件）を再実行し、すべて成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、スモーク（`tests/smoke`。AWS）、全件の E2E（CI で確認）、CSP、画面の目視（チップ・「更新」・各リンクの見た目。ライト・ダーク・スマートフォン幅）、スクリーンリーダー、読み取り量・費用の実測（見積もりは仮定。ADR-0007。実測は未確認。公式の単価は未再確認）


## 95. 入力者・変更者の表示名（SC-07-7。#154 の PR 3）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +7 件、結合を +16 件、E2E を +1 件にした。Issue #154 の方針 4（承認済み）: 入力データ一覧（SC-07）の入力者・変更履歴（SC-08）の変更者・判断基準の編集（SC-13）の最終変更者・通知のメモ（SC-05）の入力者を、ユーザー ID だけでなく、「ユーザー名（ID）」で表示する。API の応答に、任意の表示名の項目（`enteredByName`・`actorName`・`updatedByName`）を足し、応答を作るサービスが、**読み取りのたびに**、利用者の一覧を 1 回読んで、現在のユーザー名を付ける（履歴には、変更時点の名前を保存しない。削除済みの利用者は、項目を出さず、ID だけ。DB の変更なし）。名前の解決はサーバーで行うため、一般ユーザーにも、手動入力の入力者・メモの入力者の名前を返す。変更履歴・判断基準の変更は、管理者のみのまま。

### 95.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/user-display-names.test.ts`（16 件。新規） | 入力データ一覧（6 件） | 入力者のユーザー名を `enteredByName` で返し、`enteredBy` は ID のまま。複数の入力者。入力のあとにユーザー名を変えると、現在のユーザー名で返し、保存した入力には名前を含めない。削除済みの利用者は項目なし。一般ユーザーにも、他の利用者の入力の入力者の名前を返す。保存の応答の入力は、DB の形のまま |
| | 変更履歴（4 件） | `actorName` を返す。ユーザー名を変えると過去の履歴も新しい名前（保存した履歴には含めない）。削除済みの利用者は項目なし。一般ユーザーは、403 のまま（権限の範囲は変わらない） |
| | 判断基準（4 件） | 既定値は、最終変更者も表示名もない。変更の応答と取得に `updatedByName`（保存した判断基準には含めない）。既定値へ戻した応答は表示名なし。削除済みの利用者は項目なし |
| | 通知のメモ（2 件） | 追記の応答と一覧に `enteredByName`（別の利用者が読んでも同じ）。ユーザー名の変更は現在の名前で返し、削除済みの利用者は項目なし（保存したメモには含めない） |
| `tests/unit/frontend/user-label.test.ts`（4 件。新規） | 「ユーザー名（ID）」の組み立て | 名前があれば「名前（ID）」。名前がない・空なら ID だけ。長い名前・ID も連結する |
| `tests/unit/frontend/entry-pages.test.tsx`（2 件） | 入力データ一覧・変更履歴 | 入力者・変更者を「ユーザー名（ID）」で表示し、名前がなければ ID だけ |
| `tests/unit/frontend/criteria-edit-page.test.tsx`（1 件） | 判断基準の編集 | 最終変更の変更者を「ユーザー名（ID）」で表示 |
| `tests/e2e/UC-18-manage-entries.ts`（1 件） | 現在のユーザー名での表示 | 入力者・変更者を「ユーザー名（ID）」で表示。利用者がユーザー名を変えると、過去の入力・履歴も新しい名前になる。利用者を削除すると、ID だけになる |

### 95.2 変更した既存のテスト（緩和・削除・スキップなし。承認済みの仕様変更）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/frontend/notification-progress.test.tsx`（通知のメモの表示） | 入力者の表示の期待値を、ID（「worker-1」を含む）から、メモの見出しの完全一致（「作業者1（worker-1） / 日時」。名前がなければ「worker-2 / 日時」）に変更 | 入力者を「ユーザー名（ID）」にし、見出しの区切りを、括弧から「 / 」に変えた（括弧が重ならないため）。厳しさは、上げた |
| `tests/e2e/UC-18-manage-entries.ts` | 入力者・変更者の検査（一覧・並べ替え〔入力者の昇順・降順の列の値〕・履歴・修正・複数ユーザーのシナリオ）を、ID（`userIdText`・ID の文字列）から、「ユーザー名（ID）」の完全な文字列（`userLabelText`・列の値の完全一致）に変更。長いユーザー ID の表示（一覧・履歴）に、ラベルの検査を追加 | 入力者・変更者の表示の仕様変更。ID だけの検査は、名前つきの表示でも通るが、新しい表示を確かめるため、厳しくした |
| `tests/e2e/UC-19-edit-criteria.ts` | 最終変更の変更者（「変更者: e2e-user」〔3 か所〕）と、履歴の変更者（2 か所）の期待値を、「ユーザー名（ID）」に変更 | 同上 |
| `tests/e2e/UC-06-record-recovery.ts`・`UC-17-manage-status-codes.ts`・`scenario-criteria-change.ts`・`scenario-manual-entry-sharing.ts` | 入力者・変更者の期待値を、ID から「ユーザー名（ID）」に変更 | 同上 |
| `tests/e2e/UC-22-manage-notifications.ts` | メモの API の応答と、画面のメモ（追記した利用者・別の利用者が見る画面）に、「ユーザー名（ID）」の検査を追加 | 同上（追加） |
| `tests/e2e/support/pages.ts` | `userIdText`（ID の正規表現）を、`userLabelText`（「ユーザー名（ID）」）に置き換え | 上の変更のため（`userIdText` の利用は、すべて置き換えた） |
| `tests/integration/auth-contract.test.ts`・`federation-expiry.test.ts`・`runtime-resilience.test.ts`、`tests/unit/backend/application/user-service.test.ts`・`user-service-password.test.ts` | サービスの組み立てに、`users`（利用者のリポジトリ）を渡す | 変更履歴・通知のサービスの依存を追加したため。期待値は変えていない |
| `tests/support/management-frontend.ts` | `manualEntry` の型を、一覧の 1 件（`ManualEntryListItem`）に変更 | 表示名の項目を持てるように。既存の値は変えていない |

変えた語・構造（入力者・変更者の表示、`enteredBy`・`actor`・`updatedBy`、`entry-row`・`audit-row`・`criteria-state`・`notification-memo`、`/manual-entries`・`/audit-logs`・`/memos`・`/criteria`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。ID の表示を、完全一致・部分一致で確かめていたもの（上の表）を更新した。負荷テスト（変更者の絞り込みなど。入力欄の ID は変えていない）・スモーク（API の確認だけ）は、変更の必要がなかった。

### 95.3 実測

手元（Windows。2026-11-23）:

- 新しいテスト（結合・単体）は、実装の前に書き、失敗を確認してから実装した（実装前は、結合 9 件・単体 4 件が失敗。結合のうち 7 件は、「ない」ことの検査のため、実装前も成功）。E2E の 1 件は、画面の実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 196 ファイル・4344 件のうち、4342 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 影響する 13 ファイルを実行し、すべて成功。UC-06・17・18・19・22、`scenario-criteria-change`・`scenario-manual-entry-sharing` の 7 ファイル（232 件）は、すべて成功。UC-18 に 1 件を追加したあと、その 1 件を実行して成功。UC-02・07・11・12・20、`scenario-configuration-changes` の 6 ファイル（242 件）も、すべて成功
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、スモーク（`tests/smoke`。AWS）、全件の E2E（CI で確認）、CSP、画面の目視（長いユーザー名・ID の折り返し。ライト・ダーク・スマートフォン幅）、スクリーンリーダー、DynamoDB（AWS）での応答時間・費用の実測（リクエストごとに、利用者の一覧を 1 回読む。利用者約 10 名の想定で、影響は小さい見込み。実測は未確認）


## 96. 観点まわりの導線（SC-03-6・SC-04-4・SC-02-10。#155 の PR 2）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +17 件、E2E を +6 件にした。Issue #155 の方針 3（承認済み）と、データ入力の設備の初期値の方針（案 A。承認済み）: (1) 観点のドロワーの上部に、「前の観点」「次の観点」を置く（ダッシュボードの観点の並びで前後へ。最初・最後は片方を無効にする。期間・対象の設備は保つ。全画面のページには付けない）。(2) 満足度の表の観点名を、その観点のドロワーを開くリンクにする（レーダーの軸は、対象外）。(3) 異常・注意の観点のカード・詳細に、「対応の結果を記録する」を付け、データ入力へ、対象の設備を URL（`?equipmentId=`）で明示して移る。データ入力の設備の初期値は、(1) 修正する入力、(2) リンクで明示された設備、(3) 直前に入力した設備、(4) ダッシュボードの対象の順（直前に入力した設備の記憶があると、`selectEquipment` だけでは、引き継ぎが効かないため）。API・DB の変更はない。

### 96.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/viewpoint-drawer.test.tsx`（6 件） | 前の観点・次の観点 | 次の観点を押すと、ドロワーの観点が切り替わり（URL の `viewpoint` を差し替え、期間を保ち、履歴は積まない）、前の観点で戻る。次が満足度なら、満足度の詳細に切り替わる。最初では「前の観点」、最後では「次の観点」が `aria-disabled` で、押しても URL は変わらない。ロボットを選んだまま切り替えても、設備の選択を保つ。観点の並びが分からない間（ダッシュボードの取得の失敗）と、全画面のページには出さない |
| `tests/unit/frontend/viewpoint-pages.test.tsx`（6 件） | 「対応の結果を記録する」（4 件） | ダッシュボードのカード: 異常・注意だけに出て、対象のハウスを指定してデータ入力へ移る（正常・不明には出さない）。観点の詳細: 注意・異常のとき診断結果に出る（評価した設備を指定）。正常には出さず、不明のときは既存の案内（データ入力へ）だけで重複しない。ドロワーの中でも出る（ロボットを選んでいれば、そのロボット）。満足度の詳細: 総合満足度が注意・異常のとき出る（正常は出さない） |
| | 満足度の表の観点名のリンク（2 件） | 表の観点名 9 件がリンク（`/?viewpoint=観点`）で、レーダーの軸はリンクにしない。選んだ期間を引き継ぎ（`periodDays=60`）、押すと、ダッシュボードに、その観点のドロワーが開く |
| `tests/unit/frontend/entry-pages.test.tsx`（5 件） | 対象の設備の初期値（リンクで明示された設備） | 直前に入力した設備の記憶があっても、リンクの設備を選ぶ（合わない記憶したカテゴリは空にする）。記憶したカテゴリが、リンクの設備の種別に合うときは、そのカテゴリを使う。記憶がなければ、ダッシュボードの対象より、リンクの設備を優先する。一覧にない設備は無視し、従来の優先順位（記憶、ダッシュボードの対象）に従う。通常の入口（クエリなし）は、従来どおり記憶した設備 |
| `tests/e2e/scenario-viewpoint-drawer.ts`（2 件） | 前の観点・次の観点 | 観点の並びで前後へ切り替わる（期間を保つ）。最初・最後は無効。切り替えは履歴を積まず、「戻る」で閉じる。スマートフォン幅（375px）でも、前後の観点・「ページで開く」・閉じるが、横にはみ出さず、押せる |
| `tests/e2e/UC-06-record-recovery.ts`（3 件） | 異常・注意の観点から、対応の結果を記録する | **直前に入力した設備の記憶がある状態**（`localStorage` に、別の設備〔ロボット〕とカテゴリを記憶）で、異常のカードの「対応の結果を記録する」を押すと、記憶ではなく、カードのハウスでデータ入力が開く（合わない記憶したカテゴリは空）。正常のカードには出ない。通常の入口（URL の直接指定）は、記憶した設備（ロボット・故障情報）。観点の詳細（ドロワー）の診断結果からも同じ導線で、そのまま入力して保存できる。不明の観点には出ない |
| `tests/e2e/UC-21-view-satisfaction.ts`（1 件） | 表の観点名のリンク | 表の観点名が 9 件リンクで、レーダーの軸は 0 件。押すと、選んだ期間を引き継いで、その観点のドロワーが開き、「次の観点」で次の観点へ移れる |

### 96.2 変更した既存のテスト

なし（既存のテストの期待値・件数の変更はない。削除・スキップもない）。

変えた語・構造（カードの内部のリンク、満足度の表の観点名、ドロワーの上部の操作、データ入力のクエリ、`viewpointDrawerPath` の移動先）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。カード・満足度の表のリンクの数・名前を前提にした検査は、UC-01（正常のカードの詳細へのリンクが 1 つだけ）と、UC-21（表のスターの検査）があるが、いずれも、対象のカード（正常）・要素（`getByRole('img')`）が変わらないため、影響しない。負荷テスト・スモークの、カードの題名のリンク（`getByRole('heading').getByRole('link')`）は、見出しの中に限定しているため、影響しない。

### 96.3 実測

手元（Windows。2026-11-24）:

- 新しいテスト（単体）は、実装の前に書き、失敗を確認してから実装した（実装を退避した状態で、3 ファイルを実行し、13 件が失敗。残りは、「出ない」「従来どおり」の検査のため、実装前も成功）。E2E は、画面の実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 196 ファイル・4361 件のうち、4359 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 新規・変更した 3 ファイル（UC-06・UC-21・`scenario-viewpoint-drawer`）は 89 件のうち 88 件が成功し、1 件が失敗した（UC-06 に追加した、記憶ありのテストの検査のミス。カードの外にも、別の異常・注意の観点の「対応の結果を記録する」があるのに、ページ全体で 1 件と数えていた。検査を、対象のカードの中に限定して直し〔期待値を緩めたのではなく、検査の対象を正しく限定〕、UC-06 の追加の 3 件を再実行して、すべて成功）。影響する 27 ファイル（UC-01〜05・07〜13・17・18・19・22・24、`scenario-configuration-changes`・`scenario-criteria-change`・`scenario-manual-entry-sharing`・`scenario-outage-recovery`・`scenario-responsive-layout`・`scenario-scheduled-ingestion`・`scenario-sidebar`・`scenario-user-onboarding`・`scenario-entry-slider`・`scenario-dialogs`。705 件）は、すべて成功（16.9 分）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、スモーク（`tests/smoke`。AWS）、全件の E2E（CI で確認）、CSP、画面の目視（ドロワーの上部の配置・「対応の結果を記録する」の見た目。ライト・ダーク・スマートフォン幅）、スクリーンリーダー（前後の観点の無効の読み上げ）

## 97. 計測データの「問題あり（欠損・遅延・不正を含む）」の絞り込み（SC-09-3。#152 の PR 2）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体（共有）を +3 件、単体（frontend）を +15 件、結合を +9 件（契約テストは、実装ごとに実行）、E2E を +5 件にした。Issue #152 の方針（承認済み。案 A: 読んだ後に絞る）: (1) `GET /observations`・`GET /observations/measurements` に、任意のクエリ `problemOnly`（`true`・`false`）を足した。`true` は、品質が有効でない（欠損・遅延・不正）観測値だけ（計測ごとの一覧は、有効でない項目を 1 つでも含む計測を、全項目で）。(2) 指定したときは、期間（`from`・`to`。31 日以内）が必須（キーワードと同じ。400・項目ごとのエラー）。(3) リポジトリは、`ObservationFilter.problemOnly` を、ローカル・DynamoDB の両方で、同じ `matchesObservation` で判定する（契約テストでそろえる）。(4) 画面（SC-09）は、絞り込みの枠に「問題あり（欠損・遅延・不正を含む）」のチェックボックスを置く（条件の数・条件のクリアに含める）。選んでいる間は、自動の更新を止め、手動の「更新」にする。DB・スキーマの変更はない。

### 97.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/shared/observation-list-period.test.ts`（3 件） | 期間が必須の操作の判定・案内 | 日時順でキーワードがなくても、`problemOnly: true` なら、期間が必要（値の順との組み合わせも）。`false`・未指定は、これまでどおり。案内は、「問題あり」のときは「「問題あり」の絞り込みは、期間（31 日以内）を指定してください。多いときは、期間を狭めてください」、それ以外は、並べ替え・検索の案内 |
| `tests/unit/frontend/observations-problem-filter.test.tsx`（15 件。新規） | 入力欄（3 件） | 絞り込みの枠に、チェックボックス「問題あり（欠損・遅延・不正を含む）」と、説明「期間は 31 日以内。多いときは、期間を狭めてください」を示す（既定は外れている。「更新」のボタンと自動で更新しない旨の案内は出ない）。URL の `problemOnly=true` で選んだ状態になり、`true` 以外の値は、選んでいない扱い（API にも送らない） |
| | 期間が必須（7 件） | 期間がない・31 日を超える・片方だけのとき、「問題あり」の案内を示し、一覧の API を呼ばない。画面の操作で、チェックを入れると案内が出て、期間（開始日・終了日）を入れると、計測ごとの一覧に戻り、API に `problemOnly=true` と期間を送る。日時順は計測ごと、日時以外の並べ替えは項目ごとの API に、`problemOnly=true` を付ける。有効でない項目（欠損）と有効な項目の全項目を示す。該当がなければ「該当するデータはありません」。上限（5 万件）を超えたときのエラー（期間を絞り込むよう案内する文言）を、そのまま示し、再読み込みできる |
| | 適用中の条件の数・条件のクリア（2 件） | 「問題あり」を、適用中の条件に数え（カテゴリ・期間と合わせて 4 件）、条件のクリアで、URL・チェック・API の条件から外れ、「更新」も消える。チェックを外すと、期間のない案内も消えて一覧に戻る |
| | 自動の更新の停止（3 件） | 選んでいる間は、定期の取得も、タブへ戻ったときの取得もしない。「更新」で取り直し、「自動では更新しません」と案内する。選んでいないときは、これまでどおり定期に取得する。外すと、定期の取得に戻る |
| `tests/integration/viewpoint-queries.test.ts`（4 件） | `GET /observations` の `problemOnly` | 期間がなければ 400（`from`・`to`。片方だけなら、足りない方）で、案内は「問題あり」の絞り込みを示す。ちょうど 31 日は受け付け、31 日と 1 ミリ秒は 400。有効でない観測値（遅延を含む）だけを返し、カテゴリとの組み合わせも効く。指定しない・`false` は、期間が不要で、すべて返す。値の順の並べ替えとも組み合わせられる。`true`・`false` 以外は 400 |
| `tests/integration/observation-measurements.test.ts`（4 件） | `GET /observations/measurements` の `problemOnly` | 有効でない項目を 1 つでも含む計測（遅延・欠損・不正）だけを返し、その計測は、有効な項目も含めて全項目を示す。指定しない・`false` は、すべて（期間不要）。設備・取得元とも組み合わせられる。1 件ずつページを分けても、問題ありの計測だけが重複・欠けなく並ぶ。期間が必須（400・`from`・`to`）で、31 日超・不正な値も 400 |
| `tests/integration/repository-contract.test.ts`（1 件 × 3 実装） | `ObservationFilter.problemOnly`（契約テスト） | 欠損・遅延・不正だけに絞れる（論理削除した問題ありは含めない）。計測日時の順・値の順のどちらでも同じ。設備・取得元との組み合わせが効く。`false` は絞らない。**ローカル（メモリ・ファイル）と DynamoDB で、同じ結果** |
| `tests/integration/dynamodb-adapter.test.ts`（1 件） | 読んだ件数の上限 | 「問題あり」でも、読んだ件数（絞る前）が上限を超えたら、問題ありが少なくても、期間を絞り込むよう案内して、入力不正（`VALIDATION_ERROR`）にする。期間を狭めると（読む件数が上限以内なら）、問題ありだけを返す |
| `tests/e2e/UC-20-view-observations.ts`（5 件） | 「問題あり」の絞り込み（SC-09-3） | 欠損・遅延・不正・有効のデータで、計測ごとの一覧は、有効でない項目を含む計測だけを、全項目で示す（状態は、有効でない項目の件数）。条件の数に含まれ、手動の「更新」と案内が出る。新しい問題ありのデータが増えても自動では更新せず、「更新」で取り直す。外すと、すべてに戻る。項目ごとの一覧は、有効でない項目だけで、条件のクリアで外れる。期間がなければ案内を示し、期間を入れると戻り、31 日を超えると案内を示す。該当がなければ、その旨を示す。API は、期間必須（400）・有効でない観測値・計測だけを返す・不正な値は 400 |

### 97.2 変更した既存のテスト

なし（既存のテストの期待値・件数の変更はない。削除・スキップもない）。

変えた語・構造（計測データの絞り込みの枠にチェックボックスを追加、API の任意のクエリ `problemOnly`、`requiresListPeriod` の引数・`listPeriodGuidance` の追加、`ObservationFilter` の項目の追加）で、単体・結合・E2E・負荷・スモーク・CSP・IaC のテストを検索した。絞り込みの枠の項目の数・並びを前提にした検査（`.filter-bar .field` の重なり・はみ出し〔`scenario-responsive-layout.ts`・UC-20 の幅の検査・UC-22〕）は、項目の追加の影響を受けるため、実行して確認した（97.3）。`LIST_PERIOD_GUIDANCE` の文言と、キーワード・並べ替えの案内の検査は、変えていない（「問題あり」の案内は、別の定数）。

### 97.3 実測

手元（Windows。2026-11-24）:

- 新しいテスト（単体・結合）は、実装の前に書き、失敗を確認してから実装した（実装前の失敗: 実装を退避した状態で、6 ファイル〔共有・frontend・結合の 4 ファイル・契約テスト〕を実行し、24 件が失敗〔共有の関数がない・API が期間を求めない・リポジトリが絞らない・画面にチェックボックスがない〕）。E2E は、画面の実装のあとに追加して実行した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 197 ファイル・4391 件のうち、4389 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.03%・Branches 95.32%・Functions 99.19%・Lines 99.01%）。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー。影響する 13 ファイル）: UC-20（新規 5 件を含む）・UC-08・UC-09・UC-11・UC-13・`scenario-responsive-layout`・`scenario-sidebar` の 189 件、UC-07・UC-12・UC-18・`scenario-configuration-changes`・`scenario-entry-slider`・`scenario-manual-entry-sharing` の 168 件が、すべて成功（失敗 0 件）。絞り込みの枠のチェックボックスの幅（CSS）を調整したあと、UC-20 と `scenario-responsive-layout` の 58 件を再実行し、すべて成功。画面は、スクリーンショットで、デスクトップ幅（1280px）の配置を確認した。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、スモーク（`tests/smoke`。AWS）、全件の E2E（CI で確認）、CSP、AWS・DynamoDB の実環境での読み取りの量（ADR-0007 の見積もりは仮定。実測は未確認）、画面の目視（タブレット・スマートフォン幅・ダークテーマでのチェックボックスの配置）、スクリーンリーダー

## 98. 未登録のコード値の記録・取り込みへの組み込み・API（SC-12-5。#158 の PR 2a）に伴う、テストの追加・変更

この章は、1.2 節の追記のとおり、増分として、単体（backend）を +33 件、結合を +33 件（契約テストは、実装ごとに実行）、E2E を +2 件にした。Issue #158 の方針（承認済み。案 B）: (1) `Main` に、新しい項目の種類（`UNREGSC` / `{コード値}`。値・件数・最終の日時。コード値ごとに 1 件）を足した（テーブル・索引・インフラの変更なし）。(2) 取り込みは、1 回の実行で新しく保存した「不正」の、定義にないステータスコードの観測値を、コード値ごとに集計し、1 コード値ずつ加算する。上限は、1 回の取り込みで新しい値 20 種類・全体で 50 種類・値は 100 文字。記録の失敗は、取り込みを失敗にしない（ログには、値を出さず、件数・種類数だけ）。(3) `GET /status-codes/unregistered`（管理者のみ。`status-code:manage`）は、登録済み（論理削除でない）のコード値を除き、件数の多い順に、登録できる形式か・初期値の案つきで返す。画面は、PR 2b。

### 98.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/unregistered-status-code.test.ts`（33 件。新規） | 純粋な規則（集計・切り詰め・上限・形式・案） | 定義がない・論理削除したコード値は未登録（登録済みは、そうでない）。100 文字（文字単位。サロゲートペアを割らない）で切り、対になっていないサロゲートは置換文字にする。集計は、不正の品質の、定義にないコード値だけ（登録済み・数値・欠損・ほかの項目・有効は数えない。切ったあとの値で数える。空は記録しない）。上限（1 回に新しい値 20・全体 50）: 件数の多い順に選び、すでにある値の加算は続け、新しい値の上限に数えない。登録できる形式の判定（9 通り）と、初期値の案（変換できる 6 通り・できない 6 通り） |
| `tests/integration/unregistered-status-codes.test.ts`（17 件。新規） | 取り込みでの記録（11 件） | 不正の定義にないコード値を、コード値ごとに、件数・最終の日時つきで記録し、登録済みは記録しない（観測値は、不正で元の値を残して保存）。新しい計測日時の同じ値は加算し、変わらないファイル・変わっていない観測値は数えない。論理削除したコード値は記録する。有効・欠損・数値・ほかの項目の不正は記録しない。100 文字で切る（登録できない形式も記録）。1 回の取り込みで 20 種類まで（件数の多い順。上限の警告に種類数。値は、ログに出ない）。全体で 50 件に達したら、新しい値は記録せず、すでにある値は加算する（観測値は保存する）。記録に失敗しても、取り込みの結果は、失敗がない場合と同じ（原因をログに残し、値は出さない）。ログに値を出さない（件数・種類数）。未登録の値がなければ、記録もログもしない |
| | `GET /status-codes/unregistered`（6 件） | ルート一覧にあり、`status-code:manage`。記録がなければ空。コード値・件数・最終の日時・登録できる形式か・初期値の案を返し、件数の多い順（同じなら、最終の日時の新しい順、コード値の順）。登録済みを除き、削除すると戻り、再登録するとまた除く（記録は消えない）。取り込み → 一覧 → 登録 → 一覧から消える。一般は 403（FORBIDDEN）・未認証は 401 |
| `tests/integration/repository-contract.test.ts`（5 件 × 3 実装） | 未登録のコード値の記録の契約テスト | 記録がなければ空。件数の加算・最終の日時の更新（なければ作る）。同時の加算（5 並列）でも取りこぼさない。登録できない形式・日本語・100 文字の値・大文字小文字の別も、そのまま記録できる。ステータスコードの定義の一覧に現れない。**ローカル（メモリ・ファイル）と DynamoDB で、同じ結果** |
| `tests/integration/demo-data-cli.test.ts`（1 件） | `pnpm demo-data reset` | 未登録のコード値の記録（`UNREGSC`）は、残すパーティションに含まれず、リセットで消える（DynamoDB Local） |
| `tests/e2e/UC-17-manage-status-codes.ts`（2 件） | 未登録のコード値（API。画面がないため、API を直接呼ぶ） | 定義にないコード値を取り込むと、コード値・件数・最終の日時・登録できる形式か・初期値の案を返す（件数の多い順。登録済みを除く）。登録すると消え、削除すると戻る。閲覧者（変更する権限なし）は 403 |

### 98.2 変更した既存のテスト

承認済みの仕様変更（ルートの追加・サービスの依存の追加）に伴う。緩和・削除・スキップはない。

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/integration/api.test.ts`（ルート一覧の網羅の確認） | ルートの件数の期待値 56 → 57。`GET /status-codes/unregistered` が含まれることの確認と、テスト名への追記を足した | API の追加（`GET /status-codes/unregistered`） |
| `tests/integration/application-services.test.ts`（ステータスコードの一覧） | `createStatusCodeService` の引数に、`unregisteredStatusCodes` を足した（期待値は変えない） | サービスの依存の追加（型を満たすため） |

変えた語・構造（`Repositories` に `unregisteredStatusCodes` を追加、`StatusCodeService.listUnregistered`、取り込みの `FileOutcome`、ルート表）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。`Repositories` を全項目で組み立てる箇所は、ローカル・DynamoDB の組み立てだけで、負荷テスト（`tests/stress`）・スモーク（`tests/smoke`）・IaC（`infra/test`）に、変更は要らない。取り込みを使う E2E は、実行して確認した（98.3）。

### 98.3 実測

手元（Windows。2026-11-24）:

- 新しいテスト（単体・結合）は、実装の前に書いた。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 199 ファイル・4460 件のうち、4458 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.03%・Branches 95.3%・Functions 99.2%・Lines 99.01%）。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー。取り込みを使う 20 ファイル）: UC-08・UC-09・UC-10・UC-11・UC-15（2 ファイル）・UC-16・UC-17（新規 2 件を含む）・UC-24・`scenario-scheduled-ingestion`・`scenario-outage-recovery`・`scenario-configuration-changes` の 246 件、UC-05・UC-12・UC-13・UC-18・UC-19・UC-20・`scenario-responsive-layout`・`scenario-sidebar` の 286 件が、すべて成功（失敗 0 件。計 532 件）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、スモーク（`tests/smoke`。AWS）、全件の E2E（CI で確認）、CSP、AWS・DynamoDB の実環境での記録の量・費用（ADR-0007 の見積もりは仮定。実測は未確認）、実際のファイルサーバーのデータでの確認

## 99. 未登録のコード値の一覧（SC-12-5。#158 の PR 2b）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体（frontend）を +9 件、E2E を +3 件にした。Issue #158 の方針（承認済み）: ステータスコードの画面に、管理者だけに、取り込みで記録した「未登録のコード値」（`GET /status-codes/unregistered`。98 章）の一覧を示す。自動では更新しない（画面を開いたときの 1 回の取得と、手動の「更新」、登録・修正・削除のあとの再取得だけ）。登録できる形式の行の「登録」で、既存の登録のダイアログ（#366）を開き、コード値は初期値の案にする。登録できない形式の行は、「登録できない形式」と理由を示し、登録のボタンは出さない（取り込みは、コード値をそのまま定義と照らすため）。登録した後に取り込むデータから有効になり、すでに保存した「不正な値」は評価し直さない旨を、画面に示す。

### 99.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/status-codes-page.test.tsx`（9 件） | 未登録のコード値の一覧（管理者） | コード値・件数・最後に取り込んだ日時を、API の順で示し、登録後に取り込む分から有効になる旨・評価し直さない旨の注記を示す。取得は 1 回で、自動では更新しない |
| | 狭い幅のカード | 表は `card-table`で、各セルが、同じ列の見出しを項目名（`data-label`）として持つ |
| | 0 件 | 空の状態の文言（「未登録のコード値はありません」） |
| | 取得の失敗 | パネルの中に、エラーと再読み込みを示し、定義の一覧は影響を受けない。再読み込みで取得できる |
| | 手動の「更新」 | 押すと読み直し、新しい内容を示す（呼び出しは 2 回） |
| | 登録できる形式の行の「登録」 | 登録のダイアログが開き、コード値が初期値になり、注記を示す。名称を入れて登録すると、定義と未登録の一覧の両方を読み直し、一覧から消える |
| | キャンセル・通常の登録 | キャンセルで閉じる。通常の「ステータスコードの登録」を開くと、初期値は空で、一覧からの注記は出ない |
| | 登録できない形式の行 | 「登録できない形式」と理由を示し、登録のボタンを出さない。案があれば、形式の例を示す |
| | 権限 | 変更する権限がなければ、一覧を出さず、取得もしない |
| `tests/e2e/UC-17-manage-status-codes.ts`（3 件） | 未登録のコード値の画面 | 0 件の空の状態。取り込みのあと、自動では更新されず、「更新」で、件数の多い順に表示する。登録できない形式の行は、理由と形式の例を示し、登録のボタンを出さない |
| | 登録 | 「登録」でダイアログが開き、コード値が初期値になる。登録すると、定義の表に加わり、一覧から消える。そのコードを削除すると、一覧に戻る |
| | 権限 | 閲覧者（変更する権限なし）には、一覧を表示しない |

### 99.2 変更した既存のテスト

期待値を変えた既存のテストは、ない（緩和・削除・スキップはない）。次の 2 点だけ、変えた。

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/support/management-frontend.ts`（テストの補助） | 既定のルートに `GET /status-codes/unregistered`（0 件）を足した | ステータスコードの画面が、管理者のとき、未登録のコード値を取得するため（足さないと、既存のテストで、404 のエラーが画面に出る） |
| `tests/e2e/UC-17-manage-status-codes.ts`（describe 名） | API の確認の describe 名の「画面での確認は、別の PR」を、「画面は、次の describe」に変えた（テストの中身は、変えない） | 画面の追加に合わせた名前の更新 |

変えた語・構造（ステータスコードの画面に、一覧・「登録」「更新」のボタン・「登録できない形式」などの文言を追加）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。`getByRole('button', { name: '登録' })` や `{ name: '更新' }` で、ステータスコードの画面を引くテストは、なかった（Playwright の名前の指定は部分一致のため、重なりを確認した）。`cardTable()`（カードの表が 1 つだけであること）を使う単体テストは、既定で 0 件（表が出ない）のため、影響を受けない。負荷テスト（`tests/stress`。ステータスコードの画面を開き、約 300 件を登録・修正・削除する）は、画面に、1 回の取得が加わるだけで、操作は変えない。スモーク・IaC に変更は要らない。

### 99.3 実測

手元（Windows。2026-11-24）:

- 新しいテスト（単体）は、実装の前に書き、失敗（8 件）を確認した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 199 ファイル・4469 件のうち、4467 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.03%・Branches 95.3%・Functions 99.2%・Lines 99.01%）。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-17（新規 3 件を含む）・`scenario-dialogs`・`scenario-responsive-layout`・`scenario-sidebar`・`scenario-configuration-changes`・UC-13 の 116 件が、すべて成功（失敗 0 件）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、スモーク（AWS）、CSP、画面の目視（広い幅のスクリーンショットだけ確認。スマホ幅・スクリーンリーダーは未確認）、AWS・DynamoDB の実環境での費用（画面を開いたときの 1 回の Query。仮定。実測は未確認）


## 100. 評価の、状態の変化の通知・連携・記録の失敗と再試行（#561）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、結合を +7 件にした。Issue #561 の方針（承認済み）: 評価（JB-02）は、観点ごとに、通知の作成 → 連携キューへの積み込み → 状態の変化の記録の順に行い、記録を完了の印として最後に行う。どれかが失敗したら、変化を記録せず、次の評価で再試行する（以前は、記録を先に行ったため、通知の作成が失敗すると、次の評価で「変化なし」になり、通知が永久に作られなかった）。記録の前に済んだ通知・連携は、再試行で重複しうる（取りこぼしより重複を許容する。連携の重複は、ADR-0016 の D-06・ADR-0024 の 5 章のとおり受け入れる）。評価の失敗のログに、設備・観点・段階（`NOTIFICATION`・`FEDERATION`・`RECORD`）を残し、「評価を実行しました」のログに、`statusChanges`・`notificationsCreated` を入れる。

### 100.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/evaluation-retry.test.ts`（7 件） | 通知の作成の失敗 | 通知の作成が 1 回失敗した評価は、エラーを返し、その設備の変化を記録せず、連携にも積まない。次の評価で、通知が作られ、変化が記録され、連携に積まれる（通知は 1 件）。さらにその次の評価では、通知を繰り返さない |
| | 連携の積み込みの失敗 | 失敗した評価では、通知は作られ（通知が先）、変化は記録されない。次の評価で、変化の記録・連携が行われ、通知は重複する（2 件。許容）。その次の評価では増えない |
| | 状態の変化の記録の失敗 | 失敗した評価では、通知・連携は済み、変化は記録されない。次の評価で、変化が再び検出され、記録される（通知・連携の項目は、重複する。許容）。その次の評価では増えない |
| | 呼び出しの順序 | 失敗がなければ、通知の作成 → 連携への積み込み → 変化の記録の順に呼ばれ、通知は 1 件だけ |
| | 失敗のログ（通知） | 「設備の評価に失敗しました」に、契機・設備・観点・段階（`NOTIFICATION`）・エラーのメッセージが入る |
| | 失敗のログ（連携・記録） | 連携の失敗・記録の失敗で、段階が、`FEDERATION`・`RECORD` になる |
| | 実行のログ | 「評価を実行しました」に、`statusChanges`・`notificationsCreated` が、実行の結果と同じ値で入る |

既存の通知の条件のテスト（Issue #236。D-37・D-38・D-42。`evaluation-notification.test.ts`）は、変更せず、すべて成功した。

### 100.2 変更した既存のテスト

ない（期待値の変更・削除・スキップ・緩和は、ない）。

変えた語・構造（評価の失敗のログに `viewpointId`・`stage` を追加、「評価を実行しました」のログに `statusChanges`・`notificationsCreated` を追加、通知・連携・記録の順序の変更）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した。ログのメッセージを検証するテスト（`runtime-resilience.test.ts` の「設備の評価に失敗しました」の件数、`runtime.test.ts` の「評価を実行しました」の有無）は、フィールドの追加の影響を受けない。連携の項目の件数・順序を検証するテストは、評価の中の呼び出しの順序に依存しない。DynamoDB の経路（`appendStatusChange` はトランザクション）は、呼び出しの順序だけが変わり、実装は変えない。

### 100.3 実測

手元（Windows。2026-11-24）:

- 新しいテストは、実装の前に書き、失敗（7 件）を確認した（変化が先に記録され、通知が失われる）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 200 ファイル・4476 件のうち、4474 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.04%・Branches 95.31%・Functions 99.2%・Lines 99.01%）。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-10・UC-05・UC-11 の 71 件が、すべて成功（失敗 0 件）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- **未確認**: AWS のログでの原因の確認（ユーザーが実行）、手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、AWS・DynamoDB の実環境での費用（読み書きの回数は、ほぼ変わらない。仮定。実測は未確認）

## 101. 合計の項目の集計を、累積の値の増分の合計にする（D-26。#227）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体 +24 件・結合 +11 件にした。Issue #227 の方針（D-26。承認済み）: 合計の 5 項目（収穫数・稼働時間・待機時間・収穫稼働時間・走行停止時間）は、累積のスナップショット。**期間の値 = 期間内の増分の合計**（設備ごとに、計測日時の順に、直前の値との差を足す）。期間の直前の値（期間より前で、最も新しい使える値）を基準にし、なければ 0 から始まるとみなす。値が減ったときは、リセットとみなし、減った時点の値そのものを増分にする。短期・長期・推移（区間ごと）とも同じ。手動専用の件数の項目（果実損傷数など）は、現状のまま、入力ごとの値を足す。取得元の優先（自動優先）は #228 の範囲で、混在時は、取得元を区別せず、計測日時の順につなげる。

### 101.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/measures.test.ts`（15 件） | 累積の集計（D-26） | 8:00 に 0・12:00 に 1,200・16:00 に 2,400 なら 2,400（足し算の 3,600 にならない）。5 項目すべてが累積。値が減ったらリセット（減った時点の値が増分）。同じ値の繰り返しは増分 0。期間の直前の値が基準。直前の値は期間より前で最新のもの。直前の値が大きければ（リセット）最初の値が増分。直前の値がなければ 0 から（1 件だけなら、その値）。直前の値は使える観測値だけ（論理削除・欠損・不正・評価時刻より後に受信を除く）。期間内に観測値がなければ、直前の値があっても未取得。設備ごとに増分を求めて合計（別の設備をつなげない）。計測日時の順に並んでいない入力でも順に求める。小数（稼働時間）は小数第 6 位に丸める。短期も同じ。手動専用の件数の項目は、入力ごとの値を足す |
| `tests/unit/backend/domain/series.test.ts`（4 件） | 推移（区間ごと）の累積 | 区間の値は、前の区間の最後の値を基準にした増分（リセットあり）。データのない区間をまたいでも、基準は、その前の最後の値。期間の前の値（`priorObservations`）を最初の区間の基準にする。期間の前の値がなければ 0 から |
| `tests/unit/backend/domain/domain-rules.test.ts`（2 件） | 評価の単位の各期間の累積 | 各期間（当日・7・30・60・90 日）の値が、その期間の直前の値を基準にした増分の合計（期間より前の値を基準に使う）。読んだ範囲より前の値（`baselineObservations`）も基準に使う |
| `tests/unit/backend/infrastructure/seeded-data.test.ts`（3 件） | 合成データの累積 | 状態値の系列は、同じ値を並べる。合成データ（`generateAutoObservations`）の累積の項目は、「今日（日本時間）これまでの累計」で、日本時間の 0 時にリセット。状態値は累積にしない |
| `tests/integration/repository-contract.test.ts`（3 件 × 3 実装） | 期間の直前の値（`findLatestBefore`） | 設備・項目ごとに、日時より前で最新の、論理削除でない観測値を返す（日時ちょうど・後は含めない。対象外の項目・設備は返さない）。手動入力と自動取り込みが混在しても、計測日時が最も新しいものを返す。対象がなければ空 |
| `tests/integration/demo-feed.test.ts`（2 件） | デモのファイルの累積 | ロボットの収穫数・稼働時間は、「今日（日本時間）これまでの累計」（日本時間の 0 時にリセット）。含める最初の区間より前の分も含み、区間の数に依らず、同じ区間は同じ値 |

### 101.2 変更した既存のテスト（承認済みの仕様変更〔D-26〕による）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/unit/backend/domain/measures.test.ts` | 合計の項目は、期間内の合計にする（短期・長期とも）→ 累積の項目（稼働時間）は、期間内の増分の合計にする | 稼働時間（累積の項目）の 0.25・0.5 の期待値を、0.75（足し算）から 0.5（増分の合計）へ。D-26 で、累積の値は足さない |
| 同上 | 計測日時が異なれば、手動入力と自動取り込みの両方を使う | 収穫数（累積の項目）の 10（自動）・12（手動）の期待値を、22 から 12（増分の合計 = 10 + 2）へ。両方を使う（計測日時が異なれば、どちらも落とさない）点は同じ。取得元の優先は #228 |
| `tests/e2e/UC-03-view-trend.ts` | 割合の指標（収穫精度の可販果率）は、区間ごとに分子・分母のそろった区間だけを点にし、判断基準の帯を背景に描く | 収穫数のデータを、各時間「100」の繰り返しから、累積の値（4 時間前 100・3 時間前 200・2 時間前 300・1 時間前 400）へ。期待値（95%・85%・70%、平均 83.3%）は変えていない。同じ値の繰り返しは、増分 0 になり、割合が算出できないため |
| `tests/unit/backend/infrastructure/seeded-data.test.ts` | expandSeededSeries の、from 以上 to 以下を、一定の間隔で並べる | 累積の項目（稼働時間）の系列の値を、「同じ値の繰り返し」から、「value を増分とした累積の値」（0.25・0.5・0.75・1・1.25）へ。同じ値の繰り返しは、増分 0 になり、期間の値が 0 になるため。累積でない項目は、同じ値を並べる（上のテストで確認） |

テストデータ（テスト内容ではなく、データの定義）の変更: `tests/fixtures/file-server/robot/robot-sample-001.json` の 2 件目の記録を、累積の値にそろえた（収穫数 11→23、稼働時間 0.25→0.5、待機時間 0.03→0.05、収穫稼働時間 0.14→0.29、走行停止時間 0.004→0.007）。`tests/stress/support/files.ts` の合成ファイルも、累積の値にそろえた。E2E の合成データ（`viewpoint-scenarios.ts` の系列）は、`expandSeededSeries` が累積の項目を積み上げるため、定義は変えていない（期間の値は、従来の合計と同じ）。

変えた語・構造（集計の種類 `CUMULATIVE`・`findLatestBefore`・`priorObservations`・合成データの累積）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`harvestCount`・`operatingHours`・`standbyHours`・`harvestOperatingHours`・`travelStoppedHours`・`TOTAL`・`aggregation`・`findForEvaluation`・`robot-sample`）。スモークと IaC のテストに、該当はない。

### 101.3 実測

手元（Windows。2026-11-24）:

- 新しいテストは、実装の前に書き、失敗（17 件。単体の累積の集計・推移・評価の単位）を確認した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 200 ファイル・4511 件のうち、4509 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-01・02・03・05・07・08・10・11・12・15（取り込み）・16・20 と、シナリオ（定期の取り込み・停止と復旧・画面幅）の 463 件が成功（失敗 0 件）。初回の実行で、UC-03 の 1 件が失敗した（収穫数が、同じ値の繰り返し〔増分 0〕のデータだったため。101.2 のとおりデータを累積の値にして、UC-03 の 27 件を再実行し、成功）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認。負荷テストの合成データ・評価の入力の読み取りが変わった）、全件の E2E（CI で確認）、AWS・DynamoDB の実環境（`findLatestBefore` の実機の読み取り。費用は、実測未確認）、画面の目視。


## 102. 合計の項目で、自動取り込みを優先する（D-26。#228）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体 +38 件・結合 +2 件・E2E +3 件にした。Issue #228 の方針（D-26。承認済み）: 合計（累積）の項目（収穫数・稼働時間・待機時間・収穫稼働時間・走行停止時間）は、**評価の期間に、同じ設備・項目の自動取り込みの値（使える数値）が 1 件でもあれば、自動だけを使い、手動入力は使わない**。自動がなければ、手動だけを使う（手動のみの運用）。両方とも保持する。取得元は、評価の期間ごと（短期 24 時間・長期の各期間）・設備ごと・項目ごとに決める（期間によって、取得元が変わりうる）。期間の直前の値（基準）も、使う取得元の値だけから選ぶ。推移（区間ごと）は、期間の全体で決める。状態値・ステータスコード・手動専用の件数の項目は、現状のまま（どちらも使う。同じ計測日時のときだけ、手動を優先）。データ活用度合い（手動入力の数え方）は、変えない。手動入力が評価に使われるかを、純粋関数（`judgeManualUsage`・`judgeManualUsageInEvaluationPeriods`）で取り出せる（画面・API の変更は、#162）。

### 102.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/measures.test.ts`（18 件） | 合計（累積）の項目の取得元（自動優先） | 自動の 1,800 → 手動の 1,700 → 自動の 2,400 は、自動だけの 2,400（混ぜると 4,200）。期間の直前の自動の値を基準にした増分は 600。自動の基準は、自動の値だけから選ぶ（直前が手動でも基準にしない）。自動がなければ、手動だけ（手動の基準は、手動の値だけから選ぶ）。期間の外にしか自動がなければ、手動だけ。短期（24 時間）と長期（7 日）で、取得元が違う（短期は自動なし→手動、長期は自動あり→自動）。設備ごと・項目ごとに判定。5 項目すべて。使えない自動（論理削除・欠損・不正・評価時刻より後に受信）は、自動として数えない。遅延（LATE）の自動は数える。文字列だけの自動は数えない。手動専用の件数・状態値は、従来どおり手動も使う。データ活用度合い（手動入力の取得数）は変わらない。取得元を決める設備・項目を、呼び出し側が渡せる。**状態値・ステータスコードの重なり（3 件）**: 同じ計測日時は手動を使う（温度）、計測日時が異なれば両方を使う（温度）、ステータスコードは自動があっても手動を使う |
| `tests/unit/backend/domain/manual-usage.test.ts`（16 件。新規ファイル） | 手動入力が評価に使われるかの判定 | 1 つの期間: 累積の項目で自動があれば使われない（`AUTO_PRIORITY`）。自動がなければ使われる。自動が期間の外だけなら使われる。使えない自動は数えない。設備・項目ごとに判定。状態値・ステータスコード・手動専用の件数は、自動があっても使われる。期間の外（`OUT_OF_PERIOD`）。使えない値（`UNUSABLE`。論理削除・欠損・不正・評価時刻より後に受信）。受信済みの時点（`knownAt`）の指定。設備・項目の絞り込み。自動取り込みは結果に含めない。集計（`aggregateMeasures`）の取得元の選択と一致。すべての評価の期間: 期間の一覧（短期・当日・7・30・60・90 日）、期間によって使われるかが違う（24 時間は使われる・7 日以上は使われない）、どの期間でも使われない（`usedInAnyPeriod` が false）、期間の外の期間 |
| `tests/unit/backend/domain/series.test.ts`（3 件） | 推移の累積（取得元） | 取得元は、推移の期間の全体で決める（自動があれば、手動だけの区間は欠損のまま）。期間の全体に自動がなければ、手動だけで増分を求める。区間をまたぐ基準も、取得元ごとに引き継ぐ（間の手動入力は、自動の基準にならない） |
| `tests/unit/backend/domain/domain-rules.test.ts`（1 件） | 評価の単位の各期間の取得元 | 当日は自動なし→手動（450）、7・30・60・90 日は自動あり→自動（1,500）。手動の基準は、手動の値から選ぶ |
| `tests/integration/evaluation-notification.test.ts`（2 件） | 評価（JB-02）の取得元 | 自動の 1,800 → 手動の 1,700 → 自動の 2,400 で、収穫精度の損傷率が、自動だけの収穫数 2,400 で求まる（10%。手動を混ぜると 5.7%）。両方の観測値を保持している。自動がなければ、手動の増分の合計（250）で求まる |
| `tests/e2e/UC-07-input-missing-data.ts`（3 件） | 手動入力（画面）と評価の取得元 | 自動の 1,800 → 手動の 1,700（画面から入力）→ 自動の 2,400 で、観点の詳細の損傷率が 2.1%（自動だけの 2,400。混ぜると 1.2%）。計測データの一覧に、自動 2 件・手動 1 件を保持。自動がなければ、手動の増分の合計（10.0%）。短期は自動なし→手動（10.0%）、7 日は自動あり→自動（3.3%） |

### 102.2 変更した既存のテスト（承認済みの仕様変更〔D-26〕による）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/unit/backend/domain/measures.test.ts` | 同じ設備・項目・計測日時では、手動入力を使い、自動取り込みの値は二重に数えない → 合計（累積）の項目で、同じ計測日時に自動取り込みと手動入力が重なるときも、自動があれば、自動だけを使う | 収穫数（累積の項目）の期待値を、17（手動の 12 を使う）から 15（自動の 10 → 5〔リセット〕だけ）へ。D-26 で、合計の項目は、自動があれば手動を使わない。「同じ計測日時は手動を優先」の検証は、状態値（温度）の新しいテストで、そのまま残した（状態値は、従来どおり） |
| 同上 | 計測日時が異なれば、手動入力と自動取り込みの両方を使う → 合計（累積）の項目で、計測日時が異なるときも、自動があれば、手動入力を使わない | 収穫数（累積の項目）の期待値を、12（10 + 2 の増分）から 10（自動だけ）へ。「計測日時が異なれば両方を使う」の検証は、状態値（温度）の新しいテストで、そのまま残した |

テストの削除・スキップ・許容の緩和は、ない。ほかの既存のテスト（単体・結合・E2E）の期待値は、変えていない（取得元を混ぜる既存のテストは、上の 2 件だけだった）。

変えた語・構造（合計の項目の取得元の優先・基準の取得元ごとの保持〔`latestBaselineObservations`〕・`autoCumulativeKeys`・評価の窓の関数〔`evaluationWindows`〕）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`applyManualPriority`・`latestBaselineObservations`・`priorObservations`・`baselineObservations`・`source: 'MANUAL'`・合計の 5 項目のキー）。負荷テスト（`tests/stress`）は、手動入力を全カテゴリで合成し、5 項目の手動入力も含むが、評価の値を検証しない（性能の測定）。スモーク・IaC に、該当はない。

### 102.3 実測

手元（Windows。2026-11-24）:

- 新しいテストは、実装の前に書き、失敗（15 件。変更した既存のテスト 2 件を含む。`manual-usage.test.ts` は、実装がなく、読み込みに失敗）を確認した。E2E は、実装を外して実行し、自動優先の 2 件が失敗（手動だけの運用の 1 件は成功）を確認した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 201 ファイル・4551 件のうち、4549 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.04%・Branches 95.29%・Functions 99.21%・Lines 99.02%）。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-07（新規 3 件を含む）の 61 件と、UC-01・02・03・05・08・10・20・21・`scenario-scheduled-ingestion`・`scenario-outage-recovery` の 321 件（合計 382 件）が、すべて成功（失敗 0 件）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、AWS・DynamoDB の実環境（読み取りの回数は、変わらない。仮定。実測は未確認）、画面の目視

## 103. 保存・修正の応答の「評価に使われるか」と、評価に使われない項目の表示・合計の項目の入力欄の値の意味（D-26。SC-06-5・SC-06-9）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合 +38 件・E2E +2 件にした。Issue #162 の PR 1 の方針（D-26。承認済み）: 手動入力の保存・修正の応答に、**項目ごとの「評価に使われるか」**（`usage`。`used`＝いずれかの評価の期間で使われるか、`autoPriorityPeriods`＝自動取り込みの値を使うため使われない評価の期間）を加える。合計（累積）の項目は、評価の期間に、同じ設備・項目の自動取り込みの値があれば、手動入力は使われない（保存はできる）。判定は、評価の結果ではなく観測値で行うため、AWS（`deferred`）でも同じ。画面は、保存結果のパネル（データ入力〔SC-06〕と入力済みデータ〔SC-07〕の修正で、同じ部品）の中に、評価に使われない項目を、項目名とともに一覧する。合計の 5 項目の入力欄に、値の意味（今日これまでの累計）のヘルプヒントを付ける。削除の応答には、`usage` を含めない。

### 103.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/manual-entry-usage.test.ts`（20 件。新規ファイル。`sync`・`deferred` の 2 設定 × 10 件） | 保存・修正の応答の `usage` | 合計の項目で、直近 24 時間に自動があれば、すべての評価の期間（短期・長期の当日・7・30・60・90 日）で使われない（保存はできる）。自動がなければ使われる。自動が 3 日前だけなら、短期・当日は手動、7 日以上は自動優先（期間ごとに取得元が変わる）。ほかの項目・ほかの設備の自動は、影響しない。使えない自動（品質が有効でない・論理削除・評価時刻より後）は数えない。合計でない項目（温度）と手動専用の件数（故障回数）は、自動があっても使われる。複数の項目は、項目ごとに判定。計測日時が、許容の範囲で少し未来でも判定できる。90 日より前は、自動優先とは示さない。修正の応答にも含め、削除の応答には含めない |
| `tests/integration/repository-contract.test.ts`（1 件 × 3 実装 = 3 件） | 観測値の一覧（`query`）の、判定が使う条件 | 設備・項目・取得元（自動取り込み）・期間（終了を含む）・使える値（`matches`）で絞り、新しい順に 1 件だけ読める（使えない値・手動入力・別の項目・別の設備・終了より後を飛ばす）。ローカル（メモリ・ファイル）と DynamoDB（DynamoDB Local）で、同じ結果 |
| `tests/unit/frontend/entry-pages.test.tsx`（8 件） | 保存結果の「評価に使われない項目」（SC-06・SC-07） | 評価に使われない項目を、項目名とともに一覧し、「この期間は自動取り込みの値を使うため、この入力は評価に使われません」と示す（使われる項目は出さない・保存の結果はそのまま）。すべて使われる・`usage` がない（従来の応答）ときは示さない。一部の評価の期間だけ自動優先のときは、その期間（短期視点・長期視点〔直近 N 日〕）を示す。`DEFERRED` でも同じ。次の保存で使われる入力になれば消える。修正（SC-07）の結果も同じ部品で示す。削除の結果は示さない |
| `tests/unit/frontend/help-hint-pages.test.tsx`（6 件） | 合計の 5 項目の入力欄のヘルプヒント（SC-06-9） | 収穫数・稼働時間・待機時間・収穫稼働時間・走行停止時間の説明に、値の意味（今日これまでの累計）と、自動取り込みの値がある期間は評価に使われないことを示す（5 件）。合計でない項目（1 果実あたりの収穫時間）の説明は変えない |
| `tests/unit/shared/help-dictionary.test.ts`（1 件） | 入力項目の説明（用語辞書） | 合計の 5 項目の説明が、「今日これまでの累計」と、自動取り込みの値がある期間の扱いを含み、集計の種類が累積であること |
| `tests/e2e/UC-07-input-missing-data.ts`（1 件。ほかに、既存の 3 件に確認を追加） | 画面（SC-06） | 合計の項目の入力欄のヘルプヒントが、値の意味（今日これまでの累計）を示し、合計でない項目には示さない（新規 1 件）。既存の D-26 の 3 件（自動あり→評価に使われない旨を項目名つきで示す／自動なし→示さない／3 日前の自動だけ→長期視点の 7 日以上を示す）に、保存結果の確認を追加（期待値は、変えていない） |
| `tests/e2e/UC-18-manage-entries.ts`（1 件） | 画面（SC-07。修正） | 修正の保存の後、自動取り込みの値がある期間の収穫数は、評価に使われない旨を、データ入力と同じ部品で示す |

### 103.2 変更した既存のテスト（承認済みの仕様変更〔D-26〕による）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/unit/shared/help-dictionary.test.ts` | D-20（コスト 4 項目の単位）・D-21（復旧時間）・D-22（操作性）・D-26（合計の項目）の項目には、説明を付けない（別の Issue で行う） | D-26 の合計の 5 項目を、「説明を付けない」の一覧から外し（今回、説明を付けるため）、題名を「D-20・D-21・D-22 の項目には…」に直した。一覧が 14 件から 9 件に減ったため、一覧が空でないことの確認（件数の下限）を、10 超から 5 超に直した（D-20・D-21・D-22 の項目に説明がないことの検証は、そのまま）。合計の 5 項目の説明の検証は、新しいテスト（上）に移した |

テストの削除・スキップ・許容の緩和は、ない（上の件数の下限は、検証の対象の項目が、D-26 の 5 項目の分だけ減ったことによる）。ほかの既存のテスト（単体・結合・E2E）の期待値は、変えていない。

変えた語・構造（保存・修正の応答〔`usage`〕・保存結果のパネル〔`ManualEntryResult`〕・合計の 5 項目の入力欄の説明〔`ITEM_HELP`〕）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`viewpointStatuses`・`ManualEntrySaveResponse`・`entry-result`・`entries-notice`・`の説明`・`entry-items`・`findItemHelp`・`ITEM_HELP_KEYS`）。応答の項目の追加（任意）は、既存の検証を変えない。入力欄の「?」の有無を数えるテスト（UC-06 の E2E。コスト・故障・操作のカテゴリ）は、合計の項目を含まない。負荷テスト（`tests/stress`）・スモーク（`tests/smoke`）は、保存の応答の形を検証せず、IaC（`infra/test`）に該当はない。

### 103.3 実測

手元（Windows。2026-11-24）:

- 新しいテストのうち、単体・結合・フロントエンドは、実装の前に書き、失敗（`manual-entry-usage.test.ts` の 20 件はすべて、`usage` がなく失敗）を確認した。E2E は、実装のあとに書いた（同じ振る舞いの単体・結合の失敗は、実装の前に確認済み）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 202 ファイル・4589 件のうち、4587 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.05%・Branches 95.27%・Functions 99.22%・Lines 99.03%）。
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-06・UC-07・UC-18 の 161 件を実行し、159 件が成功、2 件が失敗した（失敗は、今回追加した 2 件。テストの探し方〔「収穫数」が「誤収穫数」にも一致する〕の誤りで、実装の不具合ではない）。探し方を直して（名前を完全一致に・項目の欄から探す）、今回追加・確認を加えた 5 件を再実行し、すべて成功（失敗 0 件）。さらに、`scenario-entry-category`・`scenario-entry-slider`・`scenario-manual-entry-sharing`・UC-20 の 67 件が、すべて成功（失敗 0 件）
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功
- 費用・性能: 保存・修正の応答の前に、合計の項目を入力したときだけ、設備・項目ごとの自動取り込みの観測値を、新しい順に 1 件読む問い合わせが加わる（DynamoDB の実装では、項目ごとに、設備の項目の一覧〔`Main`〕の読み出しと、観測値の Query〔1 ページ〕が 1 回ずつ）。関連観点のステータスの読み出しと並列で、評価の結果は使わない。評価のように 90 日分の観測値を読まない。保存の応答時間への影響（ADR-0014 の約 0.3 秒）は、仮定として小さい（実測は未確認）
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、AWS・DynamoDB の実環境（保存の応答時間・読み取りの回数。実測は未確認）、実機・スマートフォンの幅・スクリーンリーダーでの確認、画面の目視

## 104. 計測データの一覧の「評価に使われていません」の印（D-26。SC-09-4）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体・結合 +19 件・E2E +1 件にした。Issue #162 の PR 2 の方針（D-26。承認済み）: 計測データの一覧の、**評価に使われない手動入力の行**に、「評価に使われていません」のタグを付け、ヘルプヒントで、「この期間は自動取り込みの値を使うため」と説明する。判定は、保存・修正の応答の `usage` と同じ規則（合計〔累積〕の項目は、評価の期間に、同じ設備・項目の自動取り込みの値があれば、手動入力は使われない）で、評価の結果ではなく観測値で行う。一覧の API は、クエリ `includeUsage=true` のときだけ、合計の項目の手動入力の行（計測日時が評価の期間〔最長 90 日〕の中）に `usage`（`used`・`autoPriorityPeriods`）を付ける。読み取りは、一覧のほかに、行の設備・項目の組ごとに、自動取り込みの観測値を最新の 1 件（行の数・ページの数には比例しない）。画面は、API の `usage` を表示する（評価の期間によって取得元が変わる行は、「一部の評価に使われていません」）。

### 104.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/observation-usage.test.ts`（13 件。新規ファイル） | 一覧の API の `usage`（項目ごとの一覧 9 件・計測ごとの一覧 4 件） | 項目ごとの一覧: 合計の項目の手動入力に、直近 24 時間に自動があれば、すべての評価の期間で使われない旨を付ける。自動がなければ使われる（自動優先の期間はない）。自動が 3 日前だけなら、短期・当日は使われ、7 日以上は使われない（一部の期間だけ）。合計でない項目（温度・手動専用の件数）の手動入力・自動取り込みの行には付けない。ほかの項目・ほかの設備の自動は影響しない。使えない自動（品質が有効でない・論理削除）は数えない。90 日より前の手動入力には付けない。`includeUsage` がなければ、`usage` を付けず、自動取り込みの観測値も読まない（読み取り 1 回）。指定したときは、設備・項目の組ごとに 1 回だけ多く読む。`includeUsage` の値が不正なら 400。計測ごとの一覧: 計測の項目ごとに `usage` を付ける（合計の項目の手動入力だけ）。`includeUsage` がなければ付けない。15 回の入力・1 組でも、読み取りの増加は 1 回。設備・項目の 3 組で 3 回（同じ組の複数の入力は 1 回） |
| `tests/unit/frontend/observations-usage-tag.test.tsx`（6 件。新規ファイル） | 画面（SC-09-4）のタグとヘルプヒント | 計測ごとの一覧: 評価に使われない項目にだけタグ（使われる項目・合計でない項目・自動取り込みの計測には付けない）。ヘルプヒントが開閉し、「この期間は自動取り込みの値を使うため、この入力は評価に使われません」と示す。一部の期間だけのときは「一部の評価に使われていません」と、自動取り込みの値を使う期間を示す。API に `includeUsage=true` を付けて読む。項目ごとの一覧: 手動入力の行にだけタグ（使われる行・自動取り込みの行・`usage` のない行には付けない。一部の期間だけの行は「一部の…」）。API に `includeUsage=true` を付けて読む |
| `tests/e2e/UC-20-view-observations.ts`（1 件） | 画面（SC-09-4） | 自動取り込みの値がある期間の収穫数の手動入力に「評価に使われていません」を付け、ヘルプヒントで理由を示す。自動のない稼働時間の手動入力・合計でない温度の手動入力・自動取り込みの行には付けない（計測ごとの一覧・項目ごとの一覧の両方）。横スクロールがない |

### 104.2 変更した既存のテスト

なし。削除・スキップ・許容の緩和もない。

変えた語・構造（一覧の API の応答の行〔`usage`〕・クエリ〔`includeUsage`〕・SC-09 の行のタグ〔`usage-tag`〕・保存結果の理由の文の部品〔`evaluation-usage.ts`。`ManualEntryResult` は、同じ文を返す〕）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`measurement-row`・`observation-row`・`measurement-item`・`observations-page`・`/observations`・`listObservations`・`listMeasurements`・`ObservationListResponse`・`MeasurementListResponse`・`createObservationQuery`・`評価に使われ`）。応答の項目・クエリの追加（任意）は、既存の検証を変えない。負荷テスト（`tests/stress`）は、一覧の行の数・表示だけを見ていて（列・文言の検証はない）、変更は不要。ただし、一覧の読み取りが、手動入力の合計の項目の行がある設備・項目の組の分だけ増えるため、負荷テストの所要時間への影響は、CI（`ci:full`）で確認する。

### 104.3 実測

手元（Windows。2026-11-24）:

- 新しいテストのうち、結合（`observation-usage.test.ts`）・フロントエンド（`observations-usage-tag.test.tsx`）は、実装の前に書き、失敗（結合は 13 件のうち 10 件、フロントエンドは 6 件のすべて）を確認した。E2E は、実装のあとに書いた（同じ振る舞いの単体・結合の失敗は、実装の前に確認済み）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 204 ファイル・4608 件のうち、4606 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.05%・Branches 95.28%・Functions 99.22%・Lines 99.03%）。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（lint は、テストの非 null アサーションの指摘を直したあと、変更したファイルに対して再実行して成功）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-20 の 52 件を実行し、51 件が成功、1 件が失敗した（失敗は、今回追加した 1 件。テストの前提のデータの作り方の誤り〔稼働時間を、収穫のカテゴリで入力した。400〕で、実装の不具合ではない）。直して、その 1 件を再実行し、成功（失敗 0 件）。
- 費用・性能（仮定。実測は未確認）: 一覧（SC-09）は、`includeUsage=true` を付けて読む。一覧の読み取りのほかに、表示しているページの、合計の項目の手動入力の行（計測日時が評価の期間の中）の、設備・項目の組ごとに、自動取り込みの観測値の Query が加わる（DynamoDB の実装では、組ごとに、設備の項目の一覧〔`Main`〕の読み出しと、観測値の Query〔1 ページ〕が 1 回ずつ）。該当する行がなければ、読まない。組の数は、ページの中の、合計の項目の手動入力の行の設備・項目の組の数で、行の数・ページの数・全体の件数には比例しない（1 ページ 20 計測の上限で、理論上は 20 計測 × 5 項目）。評価のように 90 日分の観測値は読まない。ほかの画面〔SC-02 の元データなど〕は、`includeUsage` を付けないため、変わらない。自動更新（約 10 秒ごと）のたびに、同じだけ読む。
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、AWS・DynamoDB の実環境（一覧の応答時間・読み取りの回数。実測は未確認）、実機・スマートフォンの幅・スクリーンリーダーでの確認、画面の目視

## 105. 設備・ステータスコード・判断基準の保存後の評価を、AWS では、応答の前に行わない（ADR-0014 の対象の拡張。#404）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合 +17 件にした。Issue #404 の方針（承認済み）: 設備・ステータスコード・判断基準の登録・修正・削除（判断基準は、既定値へ戻す操作を含む）も、AWS（`EVALUATION_ON_WRITE=deferred`）では、応答の前に全設備の評価（`evaluateAll`。直近 90 日の観測値を設備ごとに読む）を実行せず、定期の評価（JB-02。5 分ごと）に任せる。ローカル・E2E・負荷テスト（`sync`）は、従来どおり、応答の前に実行する。応答に、手動入力と同じ形の任意項目 `evaluation`（`DONE`・`DEFERRED`。項目がなければ `DONE`）を加える。設備・ステータスコードの削除は、評価の状態を返すため、204 から 200（`{ evaluation }`）にした（手動入力の削除と同じ。#150）。画面の保存後のメッセージ（SC-10・SC-12・SC-13）は、`DEFERRED` のとき、「評価の更新は、定期の評価で行われ、反映には、数分かかります」を加える。`DONE` のときは、従来どおり（判断基準の保存は「保存しました。現在の評価を更新しました」）。

### 105.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/management-deferred-evaluation.test.ts`（5 件。新規ファイル） | `EVALUATION_ON_WRITE` の設定ごとの、設備・ステータスコード・判断基準の変更（API 経由） | `sync`（既定）: 設備の登録・修正・削除、ステータスコードの登録・修正・削除、判断基準の更新・既定値へ戻す操作の 8 回で、`evaluateAll` が、それぞれの契機（`EQUIPMENT_CHANGE`・`STATUS_CODE_CHANGE`・`CRITERIA_CHANGE`）で 8 回呼ばれる（`evaluateAffected` は呼ばれない）。応答の評価の状態は `DONE`（削除は 200 で `{ evaluation: DONE }`）。評価の結果が保存される。`deferred`: 同じ 8 回の操作で、`evaluateAll`・`evaluateAffected` が呼ばれず、応答の評価の状態は `DEFERRED`（削除は 200 で `{ evaluation: DEFERRED }`）、評価の結果は増えない。`deferred` でも、変更そのもの（設備・ステータスコード・判断基準）と変更履歴は、応答の前に保存される。定期の評価（`evaluateAll('SCHEDULED')`）が、登録した設備を評価に反映する（評価の前は空、評価の後は結果がある。評価した設備は 4 件）。重複（409）では、評価を呼ばない |
| `tests/unit/frontend/management-deferred-evaluation.test.tsx`（12 件。新規ファイル） | 保存後のメッセージの出し分け（SC-10・SC-12・SC-13。`withEvaluationNote`） | `withEvaluationNote`: `DEFERRED` のときだけ、メッセージの後に補足を加える（`DONE`・項目なしは、そのまま）。設備: 修正・ハウスの登録・削除（`DEFERRED` で「…。評価の更新は、定期の評価で行われ、反映には、数分かかります」、`DONE` で従来どおり）。ステータスコード: 登録・修正（`DEFERRED`／`DONE`）・削除。判断基準: 保存（`DEFERRED` は、「保存しました。評価の更新は…」で、「現在の評価を更新しました」と言わない。`DONE`・項目なしは「保存しました。現在の評価を更新しました」）、既定値へ戻す操作（`DEFERRED`／`DONE`） |

### 105.2 変更した既存のテスト

テストを通すためだけの書き換え・削除・スキップ・許容の緩和はない。次の期待値・模擬の変更は、API の応答の仕様変更（設備・ステータスコードの削除は、204 から 200 の本文つき。評価の状態を返すため）による。

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/integration/management-api.test.ts`（3 件）・`tests/integration/equipment-connection-api.test.ts`（2 件）・`tests/integration/unregistered-status-codes.test.ts`（2 件） | 設備・ハウス・ステータスコードの削除の応答の状態を、204 から 200 に変更（削除されることの検証は、変更なし） | 削除の応答が、評価の状態（`evaluation`）を返す 200 になった |
| `tests/unit/frontend/equipment-page.test.tsx`（1 件）・`status-codes-page.test.tsx`（1 件） | 削除の API の模擬の応答を、`noContent()`（204）から `jsonResponse({ evaluation: 'DONE' })` に変更（期待する表示は、変更なし） | 同上。画面は、応答の本文（評価の状態）を読む |
| `tests/integration/application-services.test.ts`（2 件） | サービスの組み立てに、新しい依存 `evaluationOnWrite: 'sync'` を追加（期待値は、変更なし） | 設備・ステータスコード・判断基準のサービスが、設定を受け取る |

変えた語・構造（設備・ステータスコードの削除の応答の状態・本文、設備・ステータスコード・判断基準の保存の応答の `evaluation`、保存後のメッセージ、サービスの依存 `evaluationOnWrite`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`DELETE /equipment`・`DELETE /status-codes`・`/equipment/`・`/status-codes`・`equipment-notice`・`status-codes-notice`・`criteria-notice`・`現在の評価を更新`・`修正しました`・`削除しました`・`登録しました`・`createEquipmentService`・`createStatusCodeService`・`createCriteriaAdminService`・`noContent`・`apiOk`）。E2E（`apiOk` は 204 も本文も扱う）・負荷テスト・スモーク・IaC は、`sync`（`EVALUATION_ON_WRITE` の既定）で動くため、期待値・メッセージは変わらず、変更は不要。`infra/test/evaluation-stack.test.ts` は、API の Lambda の環境変数 `EVALUATION_ON_WRITE=deferred` の検証で、変更は不要（IaC の変更はない）。

影響の確認（コードでの確認。AWS の実環境は未確認）: 判断基準の保存の後に、「評価の結果がすでに更新されている」前提で動く箇所を探した。画面（判断基準の編集）は、保存の後、判断基準を読み直すだけで、評価の結果を読まない。ダッシュボード・観点の詳細は、保存済みの最新の評価結果を読むため、`deferred` では、最大 5 分、前の評価を示す（設備を登録した直後は、評価がまだない設備として示す）。基準の変更による通知は、評価の実行（JB-02）の中で作られる（評価の契機は、ログにだけ残り、通知の作成に使われない）。判断基準の影響のプレビュー（#165 の PR 3）は、未実装。E2E（`sync`）で、保存の直後に評価が更新されていることを前提にした検証は、期待値の変更が不要。

### 105.3 実測

手元（Windows。2026-11-24）:

- 新しいテストは、実装の前に書き、失敗を確認した（結合 `management-deferred-evaluation.test.ts` は、5 件のうち 4 件が失敗、1 件〔重複の 409〕は、実装の前から成功）。フロントエンドは、`withEvaluationNote` の追加と、画面の変更の後に成功を確認した。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 206 ファイル・4625 件のうち、4623 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.06%・Branches 95.29%・Functions 99.22%・Lines 99.03%）。1 回目の実行では、削除の応答の状態（204）を期待する既存のテストのうち、5 件（`management-api.test.ts` の 3 件・`unregistered-status-codes.test.ts` の 2 件）が失敗した（応答を 200 にしたため。105.2 のとおり、期待値を 200 に変えた。変更の前に、検索で見つけられていなかった）。変えたあとの再実行で、失敗 0 件。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: 影響する UC・シナリオ（UC-12・UC-17・UC-19・`scenario-configuration-changes.ts`・`scenario-criteria-change.ts`・`scenario-dialogs.ts`）の 146 件を実行し、146 件が成功（失敗 0 件。5.3 分）。E2E は `sync` で動くため、期待値の変更はない。
- 費用・性能（仮定。実測は未確認）: AWS の API の Lambda は、設備・ステータスコード・判断基準の変更で、全設備 × 直近 90 日の観測値の読み出し（`evaluateAll`）を、応答の前に行わなくなる。その分の Lambda の実行時間と DynamoDB の読み取りは、API からは減り、JB-02（5 分ごと）の実行は変わらない（設備などの変更は、まれな管理者の操作のため、削減量は小さい見込み）。
- **未確認**: AWS の実環境での所要時間・応答時間（設備の修正の応答の短縮。CloudWatch での実測。Issue #404 の「次に確認すべきこと」）、`deferred` での定期の評価による反映（結合テストでは、`evaluateAll('SCHEDULED')` で確認）の AWS での確認、手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、実機・スマートフォンの幅・スクリーンリーダーでの確認、画面の目視

## 106. 評価の単位: 設備ごとに評価し、ハウスの結果は、配下の設備の最も悪い結果（D-19。#212 の PR 1）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体 +9 件・結合 +13 件・E2E +1 件にした。Issue #212 の方針（D-19。承認済み）: 設備（ロボット・環境センサー）ごとに、その設備の観測値だけで評価し、**ハウスの結果は、配下の設備の最も悪い結果**にする（ロボットの観点・環境適応性。観点 × 視点・期間ごと。「不明」を除いた最も悪い判定。すべて「不明」なら「不明」。同じ悪さなら、登録順で先頭）。どの設備が悪いかを、診断メッセージの先頭に「（設備名）」で示す（その観点の設備が複数のときだけ。基本構成〔ハウス 1・ロボット 1・センサー 1〕の結果は変えない）。運用面の観点（データ活用度合い・満足度）は、ハウス単位のまま。評価の順は、ロボット・センサー → ハウス。この PR は、評価の集計だけ（通知の単位の変更〔ハウス単独の通知を止める〕は、別の PR）。

### 106.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/worst-result.test.ts`（9 件。新規ファイル） | ハウスの結果（`aggregateWorstResults`） | 最も悪い設備の結果を採り、診断メッセージの先頭に設備名を付ける（メトリクス・推奨アクションも、その設備のもの）。異常 > 注意 > 正常。「不明」は除く。すべて「不明」なら「不明」（設備名なし）。同じ悪さは、登録順で先頭。設備が 1 つなら、その設備の結果と同じ（設備名なし）。観点・視点・期間ごとに、別々に最悪を採る。観点ごとに、その観点の結果を持つ設備だけから採る。設備に結果がなければ、結果を返さない |
| `tests/integration/evaluation-per-equipment.test.ts`（13 件。新規ファイル） | 複数台のロボット・センサーの評価（`evaluateAll`・`evaluateAffected`） | ロボット B が転倒、1 分後にロボット A が稼働中 → ハウスの短期は「異常」（以前は最新の A で「正常」）。ハウスの結果は、最も悪いロボットの結果と同じ（長期も）。悪い設備がなくても、複数台なら先頭のロボットの名前。1 台が不明でも、判定できた台の悪化を採る。すべて不明なら、ハウスも不明。センサー 1 が 40℃、1 分後にセンサー 2 が 22℃ → ハウスは「異常」（短期・長期の平均〔以前は 31℃ で注意〕）。センサーごとの結果は、そのセンサーの観測値だけ。データ活用度合いは、ハウスの結果だけ（配下のデータをまとめて数える）。満足度は、ハウスの入力から。基本構成: ハウスの結果は、ロボット・センサーの結果と同じ（全フィールド）で、ハウスの結果は 56 件。一部の設備だけの評価で、評価しないロボットの保存済みの結果を使う。配下に保存済みの結果がなければ、ハウス自身の観測値で評価する（従来と同じ）。ハウスの状態の変化・通知は、集約した結果で検知し、本文に設備名が入る（通知は、これまでどおり、設備とハウスの両方に出る） |
| `tests/e2e/UC-01-view-dashboard.ts`（1 件） | ダッシュボード（ロボット 2 台） | ロボット 2 が転倒し、1 分後にロボット 1 が収穫中。ハウスのメンテナンス性が「異常」で、診断メッセージが「（収穫ロボット2）メンテナンス性: 異常」で始まり、「ステータス 転倒（姿勢異常）」を含む |

### 106.2 変更した既存のテスト（承認済みの仕様変更〔D-19〕による）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/integration/runtime-resilience.test.ts` | 1つの設備の評価が失敗しても、残りの設備を評価し、失敗した設備をログに残してから、最初の失敗を伝える | 失敗のログの順の期待値を、[ハウス, ロボット] から [ロボット, ハウス] に変更し、ロボットの失敗の内容を確かめる位置を、2 番目から 1 番目に変更した。評価の順を、ロボット・センサー → ハウスにしたため（ハウスの結果は、配下の設備の結果から求める）。失敗する設備・件数（2 件）・伝える失敗・ほかの設備の結果が保存されることは、変えていない |
| `tests/integration/evaluation-notification.test.ts` | ハウスの評価は、配下のロボット・センサーの観測値をまとめて使う → ハウスの環境適応性は、配下のセンサーの結果から求める（基本構成では、センサーと同じ結果） | テスト名だけを変更（求め方が、「観測値をまとめて使う」から「配下の結果から求める」に変わったため）。期待値（ハウス・センサーが「正常」、ロボットに環境適応性がない、収穫速度のステータスがある）は、変えていない |

テストの削除・スキップ・許容の緩和は、ない。ほかの既存のテスト（単体・結合・E2E）の期待値は、変えていない（基本構成の結果は変わらないため）。

変えた語・構造（ハウスの評価の求め方・評価の順・診断メッセージの設備名・`memberEquipmentOf`・`aggregateWorstResults`）で、単体・結合・E2E・負荷・スモーク・IaC のテスト（デモデータ・seed を含む）を検索した（`FACILITY_ID`・`listLatest`・`evaluateAll`・`evaluateAffected`・`ハウスの評価`・`まとめて`・`equipmentEvaluated`・`resultsSaved` など）。

### 106.3 実測

手元（Windows。2026-11-24）:

- 新しいテストは、実装の前に書き、失敗を確認した（結合 `evaluation-per-equipment.test.ts` は、13 件のうち 7 件が失敗〔基本構成・運用面の観点・評価しない設備・不明などの、従来と同じ結果を確かめる 6 件は、実装の前から成功〕。単体 `worst-result.test.ts` は、実装がなく、読み込みに失敗。E2E は、評価のコードを元に戻して実行し、設備名の期待で失敗）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 208 ファイル・4647 件のうち、4645 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.05%・Branches 95.27%・Functions 99.23%・Lines 99.03%）。1 回目の実行では、評価の失敗のログの順を期待する既存のテスト 1 件（`runtime-resilience.test.ts`）が失敗した（評価の順を、ロボット・センサー → ハウスにしたため。106.2 のとおり、順の期待値を変えた）。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-01（新規 1 件を含む）・02・03・04・05・06・07・10・19・21・22・`scenario-criteria-change`・`scenario-outage-recovery`・`scenario-scheduled-ingestion` の 472 件と、UC-12・17・18・20 の 189 件（合計 661 件）が、すべて成功（失敗 0 件）

- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、AWS・DynamoDB の実環境（評価の読み取りの回数は、観測値は変わらず、評価の回ごとに、評価しない配下の設備の保存済みの結果の読み取り〔`listLatest`〕が、ハウスの数 × 評価しない配下の設備の数だけ、一部の設備だけの評価のときに増える。`evaluateAll` では増えない。仮定。実測は未確認）、画面の目視

## 107. 通知の単位: 設備（ロボット・センサー）の結果を通知し、ハウスの集約の結果は通知しない（D-19 の論点 3。#212 の PR 2）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体 +1 件・結合 +6 件・E2E +1 件にした。Issue #212 の方針（D-19 の論点 3。ADR-0019 の「通知の単位」。承認済み）: **通知の単位は、設備（ロボット・環境センサー）**。ハウスの結果のうち、配下の設備の集約（ロボットの観点・環境適応性）は、通知しない（同じ事象が、設備とハウスで二重に通知されていた）。**運用面の観点（データ活用度合い・満足度）は、ハウス単位の評価で、ハウスの結果そのものを通知する**（手動入力の漏れは、データ活用度合いの観点が知らせる。ADR-0019 の D-37）。通知しない変化も、状態の変化の履歴と連携キューには、ハウスの分を残す。通知の作成 → 連携 → 記録の順序（#561）と、出来事の判定（D-38）は、変えない（設備ごとの履歴で判定する）。既存の通知（ハウスで作られたもの）は、そのまま残す（DB の変更なし）。

### 107.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/domain-rules.test.ts`（1 件） | 通知の単位（`isStatusChangeNotificationUnit`） | ロボット・センサーは、観点によらず通知の単位。ハウスは、ロボットの観点・環境適応性は通知しない。データ活用度合い・満足度は通知する |
| `tests/integration/evaluation-per-equipment.test.ts`（6 件。「通知の単位は、設備」） | 複数台・基本構成での通知（`evaluateAll`） | ロボット B だけが異常 → 通知はロボット B の 1 件。本文は「【異常】メンテナンス性（テストロボットB）:」で、ハウスの集約の診断メッセージ（先頭の「（設備名）」）を使わない。センサー B だけが 40℃ → 環境適応性の通知はセンサー B の 1 件。基本構成（1:1:1）でセンサーが異常 → センサーの 1 件（以前は 2 件）。満足度・データ活用度合いは、ハウスの通知が出る。通知しないハウスの変化も、状態の変化の履歴と連携キュー（ハウスの分）に積まれる。D-38 の抑制は、設備ごとに動く（正常が 5 分の行き来は通知せず、正常が 20 分続いたあとの悪化は、ロボット B の 2 件目。ハウスの通知は 0 件） |
| `tests/e2e/UC-10-detect-and-notify.ts`（1 件） | 同じハウスに環境センサーが 2 つ | センサー 2 だけが異常 → 通知（API・通知の一覧）はセンサー 2 の 1 件。ダッシュボードのハウスの環境適応性は「異常」で、診断メッセージの先頭に「（環境センサー2）」が入る |

### 107.2 変更した既存のテスト（承認済みの仕様変更〔D-19 の論点 3〕による）

ハウスの集約の結果の通知がなくなったため、**通知の件数（1:1:1 の環境適応性・ロボットの観点は、2 件 → 1 件）と、ハウスの通知の行を確かめていた箇所**だけを変えた。判定・抑制の条件（出来事・改善・不明・境界）の期待は、変えていない。

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/integration/evaluation-per-equipment.test.ts`（1 件） | ハウスの状態の変化は、集約した結果で検知し、履歴に記録する。通知は、悪い設備（ロボット B）に出す | テスト名と、通知の期待を変更（以前: ロボット B とハウスの 2 件で、ハウスの本文に設備名が入る。今: ロボット B の 1 件）。ハウスの状態の変化の検知（履歴）の期待は、変えていない |
| `tests/integration/evaluation-notification.test.ts`（18 件） | 異常検知と通知（UC-10）の 8 件（注意の通知・同じ状態・注意 → 異常・再発・短い行き来・改善・注意 → 異常 → 注意 → 異常・不明を挟んだ再通知）、通知の一覧・既読の 3 件、Web Push の配信と再送の 7 件 | 環境適応性の通知の件数を、ハウスとセンサーの 2 件から、センサーの 1 件に（1 回の評価で作る通知は、3 件 → 2 件〔センサーの環境適応性・ハウスのデータ活用度合い〕）。それに伴い、一覧・未読・一括既読・ページ分割・Web Push の配信の件数・再送の回数を、3〜4 件 → 2〜3 件に変更した。判定の条件の期待は、変えていない |
| `tests/integration/api.test.ts`（4 件） | 通知（UC-05, UC-22）の一覧・絞り込み・既読・一括既読 | 件数（3 件 → 2 件）と未読の件数を変更。ページ分割は、件数が 2 件になったため、1 件ずつ（`limit=1`）に変更した（先頭・次のページ・最後のページを確かめる目的は同じ） |
| `tests/e2e/UC-10-detect-and-notify.ts`（20 件） | 通知の件数・対象の行を確かめるテスト（ステータスの同値分割 12 通りのうち通知する 8 通り・注意 → 異常・異常 → 不明・再発〔14 分・15 分〕・改善・同じ異常・遅延・定期の評価・農業情報基盤の停止・SC-06 の画面・栽培環境の指標 6 通り・ロボットと環境の同時・取り込み 3 件・Web Push の配信 4 件など） | 環境適応性・ロボットの観点の通知を、「ハウスとセンサー（ロボット）の 2 件」から、「センサー（ロボット）の 1 件」に変更。ハウスの通知の行（「（ハウス1）」）を確かめていた箇所を、センサーの行に変更。再発の境界は、2 件・4 件 → 1 件・2 件 |
| `tests/e2e/UC-22-manage-notifications.ts`（通知を 4 件にした準備を使う 15 件ほか） | 通知の一覧・絞り込み・既読・複数の利用者・長い設備名 | 準備の通知を、5 件（状態の悪化 3 件・取り込み失敗 2 件）から、4 件（状態の悪化 2 件〔センサーの環境適応性・ハウスのデータ活用度合い〕・取り込み失敗 2 件）に変更し、件数・未読の件数・絞り込みの件数・「すべて既読」の件数を変更。ハウスの環境適応性の通知の行を、データ活用度合い（ハウス）の行とセンサーの行に変更 |
| `tests/e2e/UC-05-check-alert.ts`（2 件）・`UC-06-record-recovery.ts`（1 件）・`UC-07-input-missing-data.ts`（2 件）・`scenario-criteria-change.ts`（1 件）・`scenario-manual-entry-sharing.ts`（1 件）・`UC-23-configure-web-push.ts`（1 件） | 通知の確認・既読・件数 | ハウスの通知の行を、センサー（ロボット）の通知の行に変更。UC-06 の通知の件数・未読の増分を 2 → 1。UC-07 の通知の件数を 2 → 1。UC-05 の複数の利用者のシナリオでは、Bの既読の確認を、センサーの通知（Bが開いて既読）と、データ活用度合いの通知（Bは未読のまま）に変更。UC-23 の通知の件数の下限を 4 → 3（ハウスの環境適応性の通知がなくなったため） |

テストの削除・スキップ・許容の緩和は、ない。

変えた語・構造（通知の作成の単位・ハウスの通知・通知の件数・「（ハウス1）」の行・`notificationsCreated`）で、単体・結合・E2E・負荷・スモーク・IaC のテストを検索した（`notificationsCreated`・`（ハウス1）`・`HOUSE-01`・`notification-row`・`listNotifications`・`unreadBadge`・`toHaveLength`・`prepareFiveNotifications` など）。負荷テスト（`tests/stress`）は、通知の一覧の先頭の行（環境適応性・異常）を確かめる箇所を確認した。件数・ハウスの行に依存しない（先頭の行は、新しい異常のセンサーの通知）。スモーク・IaC に、該当するテストはない。

### 107.3 実測

手元（Windows。2026-11-24）:

- 新しいテストは、実装の前に書き、失敗を確認した（単体 `domain-rules.test.ts`: `isStatusChangeNotificationUnit` がなく失敗。結合 `evaluation-per-equipment.test.ts`: 通知の単位の 6 件のうち、ハウスの通知が出ることを検出する 4 件〔複数台のロボット・複数のセンサー・基本構成・D-38〕が失敗し、運用面の観点・履歴と連携の 2 件は、実装の前から成功〔変更前の動作を保つことの確認〕。E2E の新規 1 件は、実装を元に戻して実行し、通知が 2 件になって失敗）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 208 ファイル・4654 件のうち、4652 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの閾値も満たした（Statements 99.05%・Branches 95.27%・Functions 99.23%・Lines 99.03%）。実装の前（1 回目の実行）は、通知の件数を期待する既存の結合 22 件（`evaluation-notification.test.ts` 18・`api.test.ts` 4）が失敗した（107.2 のとおり、承認済みの仕様変更の件数に変更した）。
- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-05・06・07・09・10・11・22・23・`scenario-configuration-changes`・`scenario-criteria-change`・`scenario-manual-entry-sharing`・`scenario-outage-recovery`・`scenario-scheduled-ingestion` の 288 件のうち、287 件が成功し、UC-23 の 1 件が失敗した（通知の件数の下限が 4 のまま。上の 107.2 のとおり 3 に変更）。続けて、UC-08・10（新規 1 件を含む）・12・13・19・21・23・24・`scenario-sidebar` の 326 件が、すべて成功した（UC-23 の変更後の 1 件を含む）。
- 費用・性能（仮定。実測は未確認）: 通知の作成（書き込み）が、ハウスの集約の結果の分だけ減る（1:1:1 では、環境適応性・ロボットの観点の通知が、2 件 → 1 件）。通知しない変化では、通知の判定のための状態の変化の履歴の読み取り（`listStatusChanges`）も行わない。評価の読み取り・連携キューへの積み込み・状態の変化の記録は、変わらない。
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認。手元で実行していない UC・シナリオが残る）、AWS・DynamoDB の実環境、画面の目視、Web Push の実機での受信

## 108. 判断基準の影響の確認（影響のプレビュー）: 入力途中の閾値を、保存済みの評価結果に当てて再判定する（SC-13-2。D-24。#165 の PR 3）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合 +54 件（backend/domain 14・結合 15・frontend 11・backend/domain 10〔評価の高速化。108.4〕・結合 4〔読み取りの共有。108.4〕）・E2E +7 件にした。Issue #165 の SC-13-2（承認済み）: 判断基準の編集画面の「影響を確認」（自動では実行しない）で、入力途中の閾値を、**保存済みの評価結果（`metrics`・`statusDetail`）に当てて再判定**し（観測値は読まない。保存しない）、状態が変わる設備・観点（ハウスを含む）だけを、「現在」と「変更後」で一覧にする。ハウスは、再判定した配下の設備の結果を、`aggregateWorstResults` で再集計する。判定は、評価（`evaluateHorizon`）と同じ処理（`rejudgeStatus`）を共有する。API は `POST /viewpoints/{viewpointId}/criteria/preview`（権限は `criteria:edit`。閲覧範囲に従う）。

### 108.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/rejudge.test.ts`（14 件） | 判定の共有（`rejudgeStatus`）。「閾値 A で評価した結果のメトリクスを、閾値 B で再判定した結果」と「閾値 B で評価した結果」の一致 | 10 観点それぞれで、入力の組み合わせ（欠損・0・半分・2 倍・ステータスコードのカテゴリ）60 通り × 閾値 B（倍率 4 通りと、指標の値にそろえた境界）5 通りで、再判定の結果が、評価の結果と一致し、複数の状態を比べている。境界値（上限型は以上、下限型は未満、範囲型は [正常下限, 正常上限)）。「不明」（未取得・算出できない・観測値がない・ステータスコードが未取得）は、閾値を変えても「不明」。環境適応性の部分判定。ステータスコードのカテゴリが異常なら、閾値を緩めても異常 |
| `tests/integration/criteria-preview.test.ts`（15 件） | `POST /viewpoints/{id}/criteria/preview` | 状態が変わる設備だけが「現在」「変更後」で出る（ハウスは、配下の複数台のセンサーを再集計）。悪化する変更。変わらないとき。保存しない（判断基準・変更履歴・保存済みの結果が変わらない）。保存して評価し直した結果との一致。未評価の設備は、一覧と区別。「不明」の設備は、数だけ。削除済みの設備は対象外。「現在」は、保存済みのステータスではなく、現在の判断基準を保存済みの結果に当てた判定（評価の前に判断基準が変わっていても、差が出ない）。ロボットの観点（操作性）とハウス。検証エラーは保存と同じ 400（メッセージも同じ）。この観点で編集できない指標・重複・不足は 400。存在しない観点は 404。権限（403・401）。閲覧範囲（割り当てたハウスだけ・割り当てなしは空・管理者は全部） |
| `tests/unit/frontend/criteria-impact-preview.test.tsx`（11 件） | 判断基準の編集（SC-13）の「影響を確認」 | 押すまで実行しない。押すと、入力途中の閾値を送り（保存はしない）、変わる設備を「現在」「変更後」で一覧にする。保存済みの評価結果に対する影響であること（最大約 5 分前・結果が変わりうること・定期の評価・評価日時）の明記。「変わる設備はありません」。対象の設備がないとき。未評価の設備・「不明」の設備の件数と注記。不正な入力は、API を呼ばず、保存と同じメッセージ。サーバーの検証エラー・エラー。入力を変えると結果を消す。確認中は押せない。権限がなければ出さない |
| `tests/e2e/UC-19-edit-criteria.ts`（7 件。「影響の確認」） | 画面（実ブラウザ・API・評価） | 押すまで実行しない・変わるハウスとセンサーの一覧・保存しない（読み込み直しても既定値）。保存した後のダッシュボードの状態が、確認した「変更後」と一致。変わらないとき。「不明」（観測値がない）の注記と件数。不正な入力は、保存と同じメッセージ。閲覧者には出さない・サーバーが 403。スマートフォン幅（375px）で、はみ出さない |

### 108.2 変更した既存のテスト（承認済みの仕様変更〔SC-13-2〕による）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/integration/api.test.ts`（1 件） | ルート一覧が、仕様書の API を網羅している（重複なし） | ルートの数を 57 → 58 に変更し、テスト名に `POST /viewpoints/{viewpointId}/criteria/preview` を加え、そのルートがあることの確認を足した。理由: API の追加。ルートごとの認証・認可のテスト（401・403）は、ルート一覧から生成されるため、新しいルートにも自動で適用される |

テストの削除・スキップ・許容の緩和は、ない。変えた語・構造（`criteria`・`criteria/reset`・判断基準の編集画面の見出し・ボタン・`evaluateHorizon`）で、単体・結合・E2E・負荷（`tests/stress`）・スモーク・IaC のテストを検索した。判断基準の編集の既存のテストは、期待値を変えていない（`engine.ts` は、判定を関数に分けただけで、既存の評価のテストが、そのまま成功する）。負荷（`tests/stress`）・スモーク・IaC は、判断基準の画面の操作（保存・既定値へ戻す）を使うが、ボタンの追加（新しい操作）だけで、既存の操作の名前・順序は変えていない。

### 108.3 実測

手元（Windows。2026-11-24）:

- 新しいテストは、実装の前に書き、失敗を確認した（単体 `rejudge.test.ts`: `rejudgeStatus` がなく 14 件が失敗。画面の単体 `criteria-impact-preview.test.tsx`: 11 件のうち、押さないと実行しない・権限がなければ出さないの 2 件を除く 9 件が失敗。結合 `criteria-preview.test.ts` は、API の実装の前に書いたが、実装前の実行はしていない）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 213 ファイル・4711 件のうち、4709 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: 行 99.04%・分岐 95.21%。
- `pnpm lint`・`pnpm typecheck`・`pnpm format:check`: 成功（終了コード 0）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-01・02・06・07・10・19・`scenario-criteria-change`・`scenario-manual-entry-sharing` の 344 件が成功（UC-19 の新しい 7 件を含む。108.4 の評価の高速化・読み取りの共有の後）。
- 負荷テスト（`pnpm test:stress`。`E2E_PORT_OFFSET=10000`。108.4 の修正の後）: stress-01〜04 の 4 件が成功。全 441 操作が許容時間内（NG 0 件）。同時接続の「復旧対応の結果を入力して『保存する』を押す」は、最大 1.02 秒（API の最大 734 ms）。
- 費用・性能（仮定。実測は未確認）: 影響の確認 1 回あたりの読み取りは、設備ごとの保存済みの評価結果の Query のみ（観測値は読まない。読み取りは約 20 RRU/設備以下と見積もり）。ボタンを押したときだけ実行する（自動では実行しない）。
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、AWS・DynamoDB の実環境、画面の目視（スマートフォン幅・スクリーンリーダーを含む）、再判定は保存済みの評価結果に対するもの（AWS での実測は未確認）

### 108.4 負荷テスト（同時接続）の失敗の修正: 手動入力の保存後の評価を速くする（評価の計算の高速化・観測値の読み取りの共有）

CI の負荷テスト（`stress-02`。10 人が同時に `POST /manual-entries`。`EVALUATION_ON_WRITE=sync`）で、「復旧対応の結果を入力して『保存する』を押す（全員が同時）」が、許容時間（CI は 3 秒 × 1.5 = 4.5 秒）を超えた（約 4.6〜5.1 秒）。この PR の変更で遅くなったのではなく、基準（#571 の内容）にもある、評価の時間の不安定さ（手元の測定: 基準・この PR の変更前とも、最大 1.5〜2.8 秒の間でばらつく）。保存の応答は、評価の完了まで待つ（同時の要求は、最大 2 回の評価にまとまる）ため、1 回の評価（`evaluateAffected`。ロボット + ハウス）の時間が、そのまま応答時間になる。

| 計測（手元。stress と同じ合成データ。ロボット 1 件の手動入力の保存後の評価 1 回。評価の計算の内訳は、CPU プロファイル） | 値 |
| ---------------------------------------------------------------------------------------------------------------------- | -- |
| 1 回の評価の時間（変更前） | 約 600〜630 ms（ロボット約 270 ms・ハウス約 300 ms） |
| 内訳（変更前） | 評価の計算 `evaluateScope` 約 82%（`aggregateMeasures` のうち、累積の項目の基準の引き直し〔窓ごとに全件を走査〕が約 46%・観測値の日時の解釈〔窓ごとに全件〕が約 23%・自動の取り込みの判定と手動入力の優先で、点ごとのキーの組み立てが約 20%）、観測値の読み取り約 18%（`findForEvaluation`・`findLatestBefore`。ハウスが、ロボットの観測値を読み直していた〔読み取りの件数 140,175 件 → 共有後 87,834 件〕） |
| 1 回の評価の時間（変更後） | 約 300〜380 ms |

修正（評価の結果は、変えない）:

- **評価の計算**（`scope-evaluator.ts`・`measures.ts`）: 観測値の計測日時・受信日時の解釈と、評価に使えるかの判定を、観測値ごとに 1 回だけ行う（`usablePoints`）。累積の項目の基準は、候補を 1 回だけ並べた索引（`createBaselineIndex`）から、窓の開始ごとに二分探索で引く。自動の取り込みの判定・手動入力の優先は、点ごとにキーの文字列を組み立てない。
- **観測値の読み取りの共有**（`evaluation-service.ts`）: 評価の対象が 1 つのハウス（と配下）だけの回は、設備ごとに読み、ハウスの評価が、先に読んだ配下の設備の観測値を使う。複数のハウスをまたぐ回は、保持する量を抑えるため、共有しない。

追加したテスト（実装の前に書いた。`evaluation-shared-reads.test.ts` の 2 件は、変更前のコードで、ハウスがロボットの観測値を読み直すため失敗することを確認した。`scope-evaluator-equivalence.test.ts` は、変更前の手順と同じ結果であることの確認のため、変更前のコードでも成功し、基準の同時刻の扱いを壊すと失敗することを確認した）:

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/scope-evaluator-equivalence.test.ts`（10 件） | 評価の単位の評価（`evaluateScope`）の高速化が、結果を変えない | 窓ごとに全件を解釈し直す、変更前の手順（`aggregateMeasures` の `observations`・`priorObservations`。推移と同じ経路）と、全観点・全窓の診断の全項目が一致する。8 つのデータセット（同じ計測日時の重なり・手動入力と自動取り込みの重なり・論理削除・品質・遅れて受信した値・値の減少〔リセット〕・期間より前の基準・ステータスコード・満足度）、観測値がない・基準がない場合、同時刻の累積の値が多いデータ |
| `tests/integration/evaluation-shared-reads.test.ts`（4 件） | 観測値の読み取りの共有 | 手動入力の保存後の評価（ロボットとハウス）と、ハウスが 1 つだけの全設備の評価で、各設備の観測値を 1 回ずつだけ読む。複数のハウスをまたぐ回は、共有しない。共有した回と、共有しない回で、ハウスと配下の評価結果（診断メッセージ・メトリクスを含む）が一致する |

負荷テスト（`stress-02`。`E2E_PORT_OFFSET=10000`。手元。この操作〔保存する〕の全利用者の応答時間の最大 / API の最大。許容は、手元 3 秒）:

| | 1 回目 | 2 回目 | 3 回目 | 4 回目 |
| - | -: | -: | -: | -: |
| 変更前（HEAD。同じ手元。4 回続けて）応答 / API | 2.55 s / 1,995 ms | 2.61 s / 2,317 ms | 2.07 s / 1,901 ms | 2.06 s / 1,845 ms |
| 変更後（評価の高速化・読み取りの共有）応答 / API | 1.58 s / 1,341 ms | 1.06 s / 827 ms | 1.66 s / 1,456 ms | 1.56 s / 955 ms |

平均は、応答の最大が 2.32 秒 → 1.46 秒（約 37% 減）、API の最大が 2,015 ms → 1,145 ms（約 43% 減）。CI の実測（変更前の同じ操作が約 4.6〜5.1 秒）は、未確認（CI で確認する）。

## 109. 変更履歴の変更点の印（変更・追加・なし。SC-08-5。#190）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体 +40 件・E2E +6 件にした。Issue #190 の方針（承認済み）: 変更履歴（SC-08）の編集の変更前・変更後は、全項目を残したまま、値が変わった項目に「変更」、追加された項目に「追加」、なくなった項目に「なし」の印（文字つきのタグ・太字・枠線。色だけに頼らない）を付ける。登録・削除には付けない。対象は 7 種類すべてで、共通の比べ方（`lib/audit-diff.ts`）で求める。API・データの変更はない（画面側で比べるだけ）。

### 109.1 追加したテスト（仮の ID）

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/audit-diff.test.ts`（21 件。新規ファイル） | 差分の純粋関数（`isSameValue`・`auditFieldsOf`・`diffFields`） | 値の比べ方（数値と文字列は違う・`undefined` と `null` は違う・オブジェクトは深く・キーの順序は無関係・文字列の配列は順序を無視・オブジェクトの配列は順序どおり・UTC 日時の表記ゆれは同じ）。項目への分割（識別子〔`indicator`・`sourceId`〕を持つ配列は要素ごと・重なる／欠ける識別子は分けない・記録でないものは undefined）。7 種類の実際のデータの形（設備・ステータスコード・ユーザー・閲覧の割り当て・取り込み設定〔取り込み元・接続〕・判断基準〔版・既定値かどうか・更新日時・更新者は、印の対象外〕・手動入力）で、変更・追加・なし・変更なし・順序違い・入れ子 |
| `tests/unit/frontend/history-diff-marks.test.tsx`（17 件。新規ファイル） | 画面（SC-08-5）の印 | 手動入力: 変わった項目（項目の値・設備）に「変更」（変更前後の両方）・変わらない項目と日時の表記ゆれには付けない・変更後に「追加」「なし」（値は示さない。空になった備考も「なし」）・文字のタグ（状態の部品は使わない）・狭い幅のカード（同じセル）・登録・削除・変更なしには付けない。設備ほか: 閉じた状態の 1 行（「変更: 名称・取得間隔　追加: …」）・内容の中の印と全項目が残ること・「なし」・変更なし（「変更された項目はありません」）・登録・削除・片方だけの記録には付けない・ステータスコード・ユーザー・閲覧の割り当て（順序違いは変更にしない）・取り込み設定（取り込み元・接続）。判断基準: 閾値が変わった指標だけに印・要約は指標名・版は表示だけ残る。CSS: タグは太字・枠線・中立のトークン（状態の色なし）・「なし」は破線 |
| `tests/unit/frontend/design-tokens.test.ts`（+2 件。ライト・ダークの各 1） | 変更点の印のコントラスト | 文字（`--color-text`）がタグの面（`--color-surface-muted`）の上で 4.5:1 以上、枠（`--color-border-control`）がタグの面・面の上で 3:1 以上 |
| `tests/e2e/UC-18-manage-entries.ts`（+6 件。広い幅 1280px・タブレット幅 768px・スマートフォン幅 375px の各 2 件） | 画面（実ブラウザ・API） | 手動入力: 変更・なし（変更後）・追加を付ける・変わらない項目・登録・削除には付けない・タグが文字・太字・枠線を持つ（計算後のスタイル）・カードの幅の中に見える。設備・ステータスコード・判断基準: 閉じた状態で 1 行が見える（内容は閉じたまま）・開くと印が付く・変わらない項目には付かず全項目が残る・判断基準は変えた指標だけ |

### 109.2 変更した既存のテスト（承認済みの仕様変更〔SC-08-5〕による）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/unit/frontend/entry-pages.test.tsx`（1 件） | 手動入力の履歴は、項目の値のほかに、計測日時・設備・カテゴリ・備考を示す（備考が空・カテゴリが未知でも表示できる） | 変更後に「備考」が出ない（`not.toContain('備考')`）→ 「備考」を「なし」の印で示し（`toContain('備考なし')`）、修正前の備考の値は示さない（`not.toContain('修正前の備考')`）に変更した。理由: 備考が空になる修正は、「なくなった項目」で、変更後に「なし」の印を付ける仕様のため。空の備考の値を示さないことの確認は残した |
| `tests/e2e/UC-18-manage-entries.ts`（1 件） | 手動入力以外の変更（設備・ステータスコード）の履歴は、内容を開いて確認できる | 変更後の内容の確認を、`locator('pre').nth(1)` から、変更後の列（`td.nth(5)`）の `pre` のうち「待機（変更）」を含むもの（開いていて見える）に変更した。理由: 内容が、項目ごとの区切り（項目ごとの `pre`）に分かれ、`nth(1)` が変更前の列の 2 つ目を指すようになったため。確認する内容（変更後の名称が出る）は同じで、開いた状態であることの確認を加えた |

テストの削除・スキップ・許容の緩和は、ない。変えた語・構造（変更前後の値の表示・`audit-json`・`audit-row`・`audit-table`・内容を表示・手動入力の項目の行）で、単体・結合・E2E・負荷（`tests/stress`。変更履歴の行の文言・操作種別の絞り込みだけを見る。列・内容の構造には依存しない）・スモーク（変更履歴の API の応答だけ）・IaC のテストを検索した。UC-17・UC-19・UC-20・UC-12 の変更履歴の確認と、`scenario-criteria-change`・`scenario-configuration-changes`・`scenario-manual-entry-sharing` は、期待値を変えていない（ステータスコードの JSON の行 `"category": "CAUTION"` は、そのまま残る）。

### 109.3 実測

手元（Windows。2026-11-25）:

- 新しいテストのうち、画面の単体（`history-diff-marks.test.tsx`）は、実装の前に書き、失敗（17 件のうち 14 件。印のない 3 件は成功）を確認した。差分の純粋関数（`audit-diff.test.ts`）は、関数と同じ時に書いたため、先に失敗を確認していない。E2E は、実装のあとに書いた。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 215 ファイル・4751 件のうち、4749 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジ: 行 99.05%・分岐 95.24%。
- `pnpm lint`・`pnpm typecheck`・`pnpm format:check`: 成功（終了コード 0）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-18・UC-17・UC-19・`scenario-criteria-change`・`scenario-configuration-changes`・`scenario-manual-entry-sharing` の 173 件が成功（UC-18 の新しい 6 件を含む）。UC-12 の変更履歴を使う 1 件と、UC-20 の 1 件も成功。
- 費用・性能（仮定。実測は未確認）: 画面側で、表示中の履歴（1 ページ 20 件）の変更前後を比べるだけで、API・読み取り・保存の費用への影響はない。1 件あたりの比較は、項目数（数個〜数十個）の線形で、画面の描画への影響は、実測していない。
- **未確認**: 手元の負荷テスト（`pnpm test:stress`。CI の `ci:full` で確認）、全件の E2E（CI で確認）、AWS の実環境、画面の目視（スマートフォン幅の実機・スクリーンリーダー・色覚シミュレーション）。ライト・ダークのコントラストは、トークンの計算（`design-tokens.test.ts`）で確認した。

## 110. 環境センサーのデータ定義（確定）と、ファイルの構造の変更（スナップショット・1 設備 = 1 ファイル）（#300・#302）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合 +35 件・E2E +0 件にした。方針（承認済み）: (1) 環境センサーのデータ定義を、「確定」（本システムが定める取り込み仕様）とし、専用の文書にまとめる。形式定義 `environment-sensor-json` は、状態 `CONFIRMED`・版 `1.0.0`（項目・値の範囲は変えない）。(2) ファイルの中に、設備の識別子（`sensorId`・`robotId`）と記録の配列（`records`）を持たない。ファイルは、その時点のスナップショット 1 つ（フラットな JSON: `timestamp` と項目）。設備は、設備ごとのファイルのパス（`sourceFilePath`）で決める。(3) 環境センサーのファイルの項目名を、`temperature`・`humidity`・`illuminance`・`co2` にする（システム内の識別子 `temperatureCelsius` などは、変えない）。(4) 1 設備 = 1 ファイル: ファイルのパスは、ほかの設備（種別を問わない）と同じにできない（409）。(5) ロボットも同じ構造（`robot-json@0.3.0`。仮決めのまま）。(6) 形式定義のエンジンは、`recordsPath`・`equipmentIdPath` を持たない（`layout` は `timestampField` だけ）。旧構造の互換は残さない。保存済みの観測値・取り込みログの版の表記は、移行しない。データスキーマ（DB）の変更はない。設備の `externalId` の項目は残すが、取り込みの照合には使わない（削除済みの設備の識別子の集計は、取り込みでは行わない）。

### 110.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/infrastructure/environment-sensor-data-definition.test.ts`（31 件。新規ファイル） | 専用文書・形式定義・項目の定義（実装）の一致と、文書のサンプルの取り込み | 形式定義: 状態 `CONFIRMED`・版 `1.0.0`・版の表記・根拠（`basis`）が確定と専用文書の名前を示す。文書と実装の一致: 項目の表の 4 項目の行に、ファイルの項目名・識別子・日本語名・単位・値の範囲が、項目の定義（`ITEM_CATALOG`）・形式定義と同じ値で書かれている。形式定義のレイアウトは `timestampField` だけ。文書が、確定の位置づけ・版・版を上げる方針・確認したい点・運用の仮定・設備への割り付け（`sourceFilePath`・1 設備 = 1 ファイル・スナップショット）を示し、旧構造のキー（`sensorId`・`records`）を構造の表に載せない。サンプル（合成データ）: 文書の 2 つの JSON が fixture と同じ内容・サンプル 1 は 4 項目とも読めてすべて有効・サンプル 2 はタイムゾーンのない日時が日本時間・`null` が欠損・省略した項目は含めない。値の範囲（D-10）の境界・遅延・`null` を 0 で代用しない |
| `tests/unit/backend/infrastructure/adapters.test.ts`（FormatProfile の節を、新しい構造に書き直し） | スナップショットの解析 | ロボット・環境センサーを、項目の識別子へ対応づけて読む（設備の識別子は読まない）。環境センサーは、ファイルの項目名から識別子へ。`null` は欠損のまま。計測日時がないファイルは、読み取れなかった記録 1 件（`record` なし）。旧構造（設備の識別子 + 記録の配列）・空のオブジェクト・トップが配列・数値・壊れた JSON・内部の識別子の名前の項目だけのファイルは、形式違い。計測日時の解釈（タイムゾーンなし・オフセット・不正）。`utcOffsetMinutes` |
| `tests/integration/equipment-source-file-path.test.ts`（+1 件） | ファイルのパスの重複の検証 | 修正で、別の種別の設備と同じパスは 409（`sourceFilePath` のエラー）。登録でも、種別が違っても 409（既存のテストの期待値を変更。110.2） |
| `tests/integration/ingestion.test.ts`（置き換え・追加） | 設備のファイルのパスでの割り付け | `externalId` を別の値にしても、ファイルのパスの設備のデータになる。ファイルごとに、そのパスの設備のデータになる（混ざらない）。旧構造のファイルは形式違いの失敗。計測日時のないファイルは、読み取れなかった記録。削除した設備のファイルは取得せず、ほかの設備のファイルは取り込む。環境センサーの値の範囲（境界・範囲外。3 台のセンサーのファイル）。文書のサンプル 1・2 の取り込み（版は確定の表記） |
| `tests/integration/management-api.test.ts`（+1 件） | 取り込み設定の API | ロボットは `robot-json@0.3.0(PROVISIONAL)`・`PROVISIONAL`、環境センサーは `environment-sensor-json@1.0.0(CONFIRMED)`・`CONFIRMED` |
| `tests/e2e/UC-08-import-robot-data.ts`・`UC-09-import-sensor-data.ts`・`UC-12-manage-equipment.ts`（置き換え） | 旧構造・パスの重複・削除した設備 | 旧構造のファイルは失敗。ロボットのファイルのパスと同じパスをセンサーに設定できない（API 409。画面のエラー表示）。削除したロボットのファイルは取得せず、ほかのロボットのファイルは取り込む。データ上の識別子を修正しても、取り込みに影響しない |

使用するデータ: 合成データ（`tests/fixtures/file-server/`。ロボット・環境センサーとも、スナップショット 1 つ。計測日時なしのファイル〔`robot-sample-004-no-timestamp.json`・`sensor-sample-004-no-timestamp.json`〕を追加。`sensor-definition-sample-001.json`・`sensor-definition-sample-002-partial.json` は、専用文書のサンプルと同じ内容）。実データは使わない。

### 110.2 変更した既存のテスト（承認済みの仕様変更による。期待値を通すためだけに書き換えていない。削除・スキップ・許容の緩和はない）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/unit/backend/infrastructure/adapters.test.ts` | FormatProfile のテスト一式 | 構造の変更（スナップショット・設備の識別子なし）に合わせて、fixture・入力・期待値（`record` の形・版 `robot-json@0.3.0(PROVISIONAL)`・環境センサーの項目名）を変更。複数の記録・設備の識別子を前提にしたテストは、旧構造を読まないことのテストに置き換えた |
| `tests/integration/ingestion.test.ts` ほか取り込みの結合（`ingestion-reliability`・`ingestion-update-in-place`・`ingestion-by-facility`・`ingestion-per-equipment`・`equipment-connection-ingestion`・`unregistered-status-codes`・`http-test-files`・`evaluation-notification`・`management-api`） | ファイルの内容・件数・版 | ファイルの内容をスナップショットに変更。1 つのファイルの観測値の件数（ロボット 14 → 7、環境センサー 12 → 4 など）・版の表記を更新。1 つのファイルに複数の記録・複数の設備の識別子が入る前提のテストは、設備ごとの 1 ファイル（複数の設備を登録）、または、記録ごとに取り込みを繰り返す形に言い換えた（記録の集計・上限・ハウス別の内訳・設備ごとのログの検証は、同じ観点を保つ） |
| `tests/integration/ingestion.test.ts` | 削除した設備の識別子の集計（4 件）・登録のない識別子の棄却（2 件） | ファイルの中に設備の識別子を持たなくなったため、前提がなくなった。置き換え: 削除した設備のファイルは取得しない・`externalId` は照合に使わない・旧構造は形式違い。設備を削除したときの識別子の一覧への記録（過去のログの表示のために残す）のテストは、残した |
| `tests/integration/federation-item-size.test.ts` | 取り込み: 700 記録のファイルを 3 項目に分けて積む | 1 つのファイルから取り込める観測値が項目の数までになるため、1 つの項目で積むことのテストに置き換えた（分割そのものは、同じファイルの単体のテストが、引き続き確認） |
| `tests/integration/demo-feed.test.ts`・`demo-feed-http.test.ts`・`demo-feed-server.test.ts` | デモのファイルの生成・配信 | 直近の複数の区間の記録（`buckets`）をやめ、現在の区間のスナップショット 1 つにした。期待値（件数 24・16 → 6・4 など）を変更 |
| `tests/integration/equipment-source-file-path.test.ts` | 同じファイルパスは、種別が違えば登録できる | すべての設備の間で一意（409）に変更したため、期待値を `201` から `409` に変更 |
| `tests/e2e/UC-08・UC-09・UC-10・UC-12・UC-15・UC-16・UC-17・scenario-configuration-changes ほか` | 取り込みの件数・ファイルの内容・版の表示 | 合成データの補助（`robotJson`・`sensorJson`）を、スナップショット 1 つに変更。件数（14 → 7 など）・ログの件数・版の表記（`robot-json@0.3.0(PROVISIONAL)`）を更新。複数の記録を前提にしたテスト（ステータスコードの集計など）は、記録ごとにファイルを置いて取り込む形に変更。登録のない機体 ID・センサー ID のテストは、旧構造のテストに置き換えた。ロボットとセンサーが同じファイルのパスを使うテストは、別のパスにした |
| `tests/stress/`（`support/files.ts`・`http-files.ts`・`scale.ts`・`stress-01`・`stress-03`） | ファイルの内容・規模 | 1 ファイルの記録数（`recordsPerFile`）をなくし、スナップショット 1 つにした。取り込みの大量実行の処理する観測値の総数は、約 21,600 件 → ファイル数 × 項目数に減る（ファイル数・設備数は、変えていない） |

テストの削除・スキップ・許容の緩和は、ない（上の置き換えは、仕様がなくなった前提のテストを、新しい仕様の同じ観点のテストにしたもの）。変えた語・構造（`sensorId`・`robotId`・`records`・`recordsPath`・`equipmentIdPath`・`externalId`・ファイル側の項目名）で、単体・結合・E2E・負荷・スモーク・IaC・fixture・デモのファイルを検索した（スモーク・IaC のテストは、構造に依存しない）。

### 110.3 実測

手元（Windows。2026-11-25）:

- 新しい構造のテスト（FormatProfile の単体・ファイルのパスの重複の結合）は、実装の前に書き、失敗を確認した（旧構造の解析器・パスの重複が同じ種別だけの状態で、`adapters.test.ts` の 27 件と、`equipment-source-file-path.test.ts` の 2 件が失敗）。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 216 ファイル・4786 件のうち、4784 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの基準を満たす。
- `pnpm lint`・`pnpm typecheck`・`pnpm format:check`: 成功（終了コード 0）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-05・08・09・10・11・12・15（2 ファイル）・16・17・24・`scenario-configuration-changes`・`scenario-outage-recovery`・`scenario-scheduled-ingestion` が成功（最初の実行で失敗した 4 件〔版の表記・件数・ロボットとセンサーの同じパス・ステータスコードの行数〕は、期待値を更新して、成功）。
- 負荷テスト（`pnpm test:stress`。`E2E_PORT_OFFSET=10000`）: 4 件がすべて成功。441 操作・すべて許容時間内（NG 0 件）・約 2.2 分。
- 費用・性能（仮定。実測は未確認）: 保存する観測値・読み取りは、1 つのファイルの項目数（ロボット 7・環境センサー 4）までで、これまでの想定（各 1 記録）と同じ。費用への影響はない。
- **未確認**: 全件の E2E（CI の `ci:full` で確認）、AWS の実環境、画面の目視（スマートフォン幅・スクリーンリーダー）、手元で実行していない E2E の UC（上記以外）。

## 111. 収穫ロボットのデータ定義（確定）（#299・#301）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合 +74 件・E2E +0 件にした。方針（承認済み）: (1) 収穫ロボットのデータ定義を、「確定」（本システムが定める、ロボットの取り込み仕様）とし、専用の文書 `docs/10_design/data/robot-data-definition.md` にまとめる。提供元の定義が示されたら、差分を洗い出して、版を上げる。(2) 形式定義 `robot-json` は、状態 `CONFIRMED`・版 `1.0.0`。項目（7 つ）・構造（その時点のスナップショット 1 つ。設備の識別子・記録の配列なし。1 設備 = 1 ファイル）・値の範囲・ファイルの項目名（システム内の識別子と同じ）は、変えない。(3) 時間の単位を「時間」（小数）に定め、合計の 5 項目（収穫数・稼働時間・待機時間・収穫稼働時間・走行停止時間）は、累積の値（期間の値は、期間内の増分の合計。値が減ったらリセット。ADR-0018 の D-26）であることを明記した。累積の基準（今日の分・電源投入後・通算）・時間の単位・ステータスコードの一覧は、提供元の確認前の想定として、専用文書の「確認したい点」に残した。(4) 手動入力の項目（データ辞書 5.2）を、現在の実装のとおり確定した（本システムが定める。収穫試行回数・収穫成功回数・誤認識数は、参考として残し、観点の判定に使わない。ADR-0017）。データスキーマ（DB）の変更・保存済みデータの移行は、ない（保存済みの観測値・取り込みログの版の表記は、移行しない）。

### 111.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/infrastructure/robot-data-definition.test.ts`（43 件。新規ファイル） | 専用文書・形式定義・項目の定義（実装）の一致と、文書のサンプルの取り込み | 形式定義: 状態 `CONFIRMED`・版 `1.0.0`・版の表記・根拠（`basis`）が、確定・専用文書の名前・版を上げる方針・累積の基準を示す。文書と実装の一致: 項目の表の 7 項目の行に、日本語名・単位・値の範囲（手動入力の範囲を含む）が、項目の定義（`ITEM_CATALOG`）と同じ値で書かれている。合計の 5 項目は、項目の定義でも文書でも累積（1 果実あたりの収穫時間は、その時点の値）。時間の単位が「時間」。形式定義の項目は 7 つ（追加なし。ファイルの項目名は識別子と同じ）で、レイアウトは `timestampField` だけ。文書が、確定の位置づけ・版・累積の値の扱い・ステータスコード・確認したい点・運用の仮定・設備への割り付け（`sourceFilePath`・1 設備 = 1 ファイル）を示し、旧構造のキー（`robotId`・`records`）と、累積・増分の食い違う記述を含まない。文書のサンプル 2 つが、fixture と同じ内容で、実際の形式定義で取り込める（サンプル 1: 7 項目とも有効。サンプル 2: `null` は欠損・タイムゾーンなしは日本時間・省略した項目は含めない）。累積の項目は、ファイルの値のまま読む。値の範囲の境界（収穫数・1 果実あたりの収穫時間・時間）・数値でない値・ステータスコード（登録済み・未登録・論理削除・数値・`null`）・遅延・未来の日時・`null` を 0 で代用しない・計測日時の読み方 |
| `tests/unit/shared/manual-input-items-definition.test.ts`（26 件。新規ファイル） | 手動入力の項目（データ辞書 5.2）の表と、項目のカタログ（`ITEM_CATALOG`）の一致 | 手動入力だけの 17 項目が、表に過不足なくある（環境情報・満足度情報の行を含めて 19 行）。17 項目それぞれの、カテゴリ・日本語名・型（整数／数値）・範囲（0 以上）・単位が、実装と同じ値。カテゴリは、手動入力で選べるカテゴリ。環境情報の行は 5.1 の 4 項目、満足度情報の行は 9 観点の 1〜5 のスター（整数）。すべての行の状態が「確定」（仮の行がない）。ADR-0017 で「参考として残す」収穫試行回数・収穫成功回数・誤認識数は、「参考。判定に使わない」と書かれている。参考以外は、使う観点が書かれている。5.2 に、確定・見直しの条件が書かれ、Q-003 の TODO が残っていない |
| `tests/integration/ingestion.test.ts`（+5 件） | ロボットの取り込み（確定の仕様） | 文書のサンプル 1: 7 項目とも有効・版 `robot-json@1.0.0(CONFIRMED)` を観測値に残す。サンプル 2: タイムゾーンなしは日本時間・`null` は欠損・省略した項目は保存しない。累積の項目は、ファイルの値（累積のスナップショット）のまま保存し、ファイルの更新で新しい計測日時の値が積み上がる（増分に変えない）。値の範囲（境界は有効・範囲外・整数でない収穫数・数値でない値は不正で、元の値を残す）。未登録のステータスコードは、不正の品質で元の値のまま保存し、同じファイルのほかの項目は有効 |

使用するデータ: 合成データ（`tests/fixtures/file-server/robot/`。`robot-definition-sample-001.json`・`robot-definition-sample-002-partial.json` を追加。専用文書のサンプルと同じ内容）。実データは使わない。

### 111.2 変更した既存のテスト（承認済みの仕様変更による。期待値を通すためだけに書き換えていない。削除・スキップ・許容の緩和はない）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/unit/backend/infrastructure/adapters.test.ts` | FormatProfile の「版と状態を持ち、解釈に使った版の表記を作る」 | ロボットの形式定義が、版 `0.3.0`・`PROVISIONAL` から、版 `1.0.0`・`CONFIRMED`・`robot-json@1.0.0(CONFIRMED)` になったため、期待値を変更。テストの題名・説明の「仮決め」を、「確定」に変更 |
| `tests/integration/ingestion.test.ts` | 「ファイルサーバーの新しいファイルを読み、ロボットに紐づけて保存し、評価を更新する」「取り込みログに、成功・件数・解釈の版を記録する」 | 観測値・取り込みログに残る版の表記を、`robot-json@0.3.0(PROVISIONAL)` から `robot-json@1.0.0(CONFIRMED)` に変更 |
| `tests/integration/management-api.test.ts` | 取り込み設定の API（2 件） | 取り込み元の形式定義の版・状態を、ロボット `robot-json@1.0.0(CONFIRMED)`・`CONFIRMED` に変更（題名も、ロボット・環境センサーとも確定、に変更） |
| `tests/e2e/UC-15-configure-ingestion.ts` | 取り込み設定の画面の「解釈に使っている仕様」 | ロボットの表示を、`robot-json@0.3.0(PROVISIONAL)（仮決め）` から `robot-json@1.0.0(CONFIRMED)（確定）` に変更 |
| `tests/stress/support/files.ts` | コメント | 形式の説明（ロボットは仮決め・環境センサーは確定）を、ともに確定に変更（コードの変更なし） |

テストの削除・スキップ・許容の緩和は、ない。変えた語・版・状態（`0.3.0`・`PROVISIONAL`・`仮決め`・`robot-json`）で、単体・結合・E2E・負荷・スモーク・IaC・fixture・デモのファイルを検索した（フロントエンドの単体テストの `PROVISIONAL`・`v0.1` は、画面の表示の確認用のダミーの値で、ロボットの版に依存しない。スモーク・IaC のテストは、版に依存しない）。

### 111.3 実測

手元（Windows。2026-11-25）:

- 新しいテストは、実装の前に書き、失敗を確認した（文書がない状態で、`robot-data-definition.test.ts` が読み込みに失敗。`adapters.test.ts`・`management-api.test.ts` の版の期待値・`ingestion.test.ts` の版の期待値と文書のサンプル 1 が失敗〔6 件・読み込み失敗 1 ファイル〕）。結合の新しい 4 件（サンプル 2・累積の保存・範囲・未登録のステータスコード）は、取り込みの既存の振る舞いを確かめるもので、実装の変更の前から成功した。
- 手動入力の項目のテスト（`manual-input-items-definition.test.ts`）は、データ辞書 5.2 を変える前に実行し、失敗を確認した（26 件のうち 5 件〔状態が「確定」・参考の項目 3 件・5.2 の確定の記載〕が失敗）。文書を実装に合わせたあと、26 件が成功。文書と実装の食い違いは、収穫成功回数の「使う観点」（文書は「収穫精度」、実装・ADR-0017 は判定に使わない）だけで、文書を実装に合わせた。
- 単体・結合・フロントエンド・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 218 ファイル・4860 件のうち、4858 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの基準を満たす（Statements 99%・Branches 95.09%・Functions 99.25%・Lines 98.98%）。
- `pnpm lint`・`pnpm typecheck`・`pnpm format:check`: 成功（終了コード 0）
- E2E（`E2E_PORT_OFFSET=10000`。1 インスタンス・1 ワーカー）: UC-15（2 ファイル）・UC-08・UC-16 の 99 件が、すべて成功（失敗 0 件・スキップ 0 件。約 2.6 分。UC-15 の取り込み設定の画面の、ロボットの版・状態の表示を含む）
- 負荷テスト（`pnpm test:stress`。`E2E_PORT_OFFSET=10000`。全体を 1 回）: 4 件がすべて成功。441 操作・すべて許容時間内（NG 0 件）・約 2.1 分（126 秒）。結果のログ `test-result/stresstest.result.log` を更新した
- 費用・性能（仮定。実測は未確認）: 保存する観測値・読み取りは、これまでと同じ（1 つのファイルの項目数 7 まで）。形式定義の設定の更新と文書だけで、費用への影響はない。
- **未確認**: 全件の E2E（CI の `ci:full` で確認）、AWS の実環境、実機（提供元の定義は未入手。確定は、こちらが定めた仕様）、画面の目視（スマートフォン幅・スクリーンリーダー）、手元で実行していない E2E の UC（上記以外）。

## 112. 自前のファイルサーバー（S3 + Lambda の Function URL。ロボットが PUT で置き、取り込みが GET・HEAD で読む）（#298 の PR 1）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体・結合 +36 件・E2E +0 件にした。方針（承認済み。ADR-0027）: (1) ファイルの保管は S3、読み書きの仲介は専用の Lambda（Function URL）。1 つの URL で、`GET`・`HEAD`（読み取り用トークン）・`PUT`（書き込み用トークン）を受ける。(2) 認証は Bearer の 2 種類のトークン（読み取り用・書き込み用。互いの権限に使えない）。パラメータストアから読み、カンマで 2 つまで併存できる（ローテーション）。未設定は、すべて拒否。(3) `PUT` は、パス（`FilePathSchema`）・大きさ（1 MiB まで）・UTF-8 の JSON を検査し、不正なら置かず、既存を残す。(4) この PR は、コード・テスト・ドキュメントのみ（IaC・デプロイは PR 2）。データスキーマの変更は、ない。依存パッケージは、`@aws-sdk/client-s3` を追加した（承認済み）。

### 112.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/application/hosted-file-server.test.ts`（20 件。新規ファイル） | 中核（`createHostedFileServer`）。保管先・秘密情報は、メモリの実装 | GET: 置かれたファイルを、JSON・`Last-Modified`・`ETag`・`no-store` つきで返す。HEAD: 本文なしで、GET と同じヘッダー。ファイルなしは 404。規則に合わないパス（`..`・`%` のエスケープ・空・`/` のみ・先頭が `/` でない）は 404。PUT: 204 で置き、読み取り用のトークンで読める。上書きで新しい内容。設備ごとのパスは、別のファイル。上限（1 MiB）ちょうどは置け、1 バイト超は 413（置かない）。JSON でない・空・UTF-8 でない・本文なしは 400 で、既存を残す。規則に合わないパスへの PUT は 400。認証: トークンなし・違う・Basic・空の Bearer は 401（`WWW-Authenticate`）。スキームの大文字・小文字を区別しない。読み取り用では置けず、書き込み用では読めない。認証の失敗は、PUT の検査より先。未設定のあいだは、すべて 401（空のトークンでも通らない）。ローテーション: カンマで 2 つ並べると両方通り、3 つ目以降は無効（前後の空白は無視）。秘密情報を読めないときは 503。メソッド: GET・HEAD・PUT 以外は 405（`Allow`。認証より先）。メソッドの大文字・小文字を区別しない。保管先の障害は 503（内容・パスを含めない）。ログ: トークン・本文・パス・保管先のエラーの内容を、出さない |
| `tests/unit/backend/infrastructure/s3-hosted-file-store.test.ts`（4 件。新規ファイル） | S3 の保管先（`createS3HostedFileStore`）。クライアントの偽物 | put: `files/` つきのキー・`application/json` で `PutObject`。get: 内容・更新日時・ETag・大きさを読める。head: 内容を読まず、メタデータだけ（`HeadObject`）。ファイルなし（`NoSuchKey`・`NotFound`）は undefined。権限・障害（`AccessDenied` など）は、そのまま投げる。接頭辞の外を指せない（`/` で始まらない・`..`・空・`/` のみは、保管先に送らず拒否） |
| `tests/unit/backend/runtime/hosted-file-server-lambda.test.ts`（6 件。新規ファイル） | Lambda の入り口（Function URL のイベントの変換）・環境変数の読み取り | PUT（本文そのまま）→ GET。PUT の `isBase64Encoded`（日本語の JSON を含む）。HEAD は本文なし・`Authorization` の名前の大文字・小文字を区別しない。メソッド・パス・本文のないイベントは、405・404・400。環境変数: バケット名・秘密情報のパスの接頭辞を読む（ログの水準は任意）。足りない・形式が正しくないときはエラー |
| `tests/integration/hosted-file-server.test.ts`（5 件。新規ファイル） | ロボットの PUT → 取り込みの GET・HEAD（Bearer）。手元の HTTP サーバーが、Lambda の入り口を呼ぶ。取り込みの設定は、設備ごとの接続（HTTP・Bearer）と読み取り用トークン（SC-10 の「認証情報」と同じ保管先） | PUT したファイルを取り込み、観測値を保存する（書き換えの直後の 1 秒以内のファイルは、次の周期に回すため、時計を進める）。接続テストも成功。同じ内容では観測値が増えず、内容を更新して PUT すると新しい値を取り込む。ファイルが置かれていない設備は、失敗にせず対象にならず、置かれた設備は取り込む。読み取り用のトークンが違う、または書き込み用のトークンを登録しても、接続テストは「認証に失敗しました」。JSON でないファイルは PUT が 400 で、すでに置いたファイルは取り込める |
| `infra/test/bundle-lambda.test.ts`（+1 件） | Lambda のバンドル | 自前のファイルサーバーのハンドラが、S3・パラメータストアの SDK を含む 1 ファイルになり、別のプロセスで読み込める。DynamoDB・Cognito のコードを含まない。環境変数がないときは、AWS に接続せず、環境変数の誤りで失敗する |

使用するデータ: 合成データ（`tests/fixtures/file-server/robot/robot-sample-001.json`）。トークンは、明らかにダミーの値（`dummy-read-token` など）。実データ・接続先は使わない。

### 112.2 変更した既存のテスト

ない（期待値の変更・削除・スキップ・許容の緩和は、ない）。変えた語・項目は、ない（画面・メッセージの変更なし）ため、画面・E2E・負荷・スモークの検索は、不要。

### 112.3 実測

手元（Windows。2026-11-25）:

- 新しいテストは、実装の前に書き、失敗を確認した（中核・S3 の保管先・Lambda の入り口は、実装のファイルがなく、読み込みに失敗）。S3 の保管先の 1 件は、テストの書き方の誤り（クラスのインスタンスに対する `toMatchObject`）で失敗し、テストを直した。結合の 1 件は、テストの誤り（置き換えの文字列がフィクスチャになく、内容が変わらないまま PUT していた）を、PUT の結果の確認で特定し、JSON の値を変える書き方に直した（実装は変えていない）。
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 222 ファイル・4896 件のうち、4894 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの基準を満たす（Statements 98.97%・Branches 95.07%・Functions 99.19%・Lines 98.94%）。
- `pnpm lint`・`pnpm typecheck`・`pnpm format:check`: 成功（終了コード 0）
- 費用・性能（仮定。実測は未確認）: 月 約 50 円（1 環境。ロボット 1 台を 1 分ごと・センサー 1 台を 5 分ごとに更新する想定。無料枠なし。ADR-0027）。IaC・デプロイは PR 2 のため、この PR では、費用は発生しない。
- **未確認**: 実際の S3・Function URL の動作（`HEAD` の `Last-Modified`・ファイルなしの 404 と権限の 403 の区別）、ロボットの HTTPS の PUT への対応、アカウントの Lambda の同時実行数の上限、E2E・負荷テスト（画面・API の変更がないため実行していない。CI の `ci:full` で確認）。

## 113. 自前のファイルサーバーの IaC（独立したスタック。S3・Lambda の Function URL・最小の権限・同時実行数の上限）（#298 の PR 2）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合・IaC +15 件・E2E +0 件にした。方針（承認済み。ADR-0027）: (1) ファイルサーバーは、評価環境・データのスタックとは別の、独立したスタック（開発 `SfmFileServer`・本番 `SfmProductionFileServer`）にする（Function URL のホストが、評価環境の作り直しで変わらないようにする）。(2) バケットは、非公開・SSE-S3・SSL 以外を拒否・バージョニングなし。本番は RETAIN・スタックの削除の保護。開発は、削除で中身ごと消える。(3) 関数は、Node.js 24・ARM・256MB・10 秒・同時実行数の上限（既定 10。環境変数 `SFM_FILE_SERVER_RESERVED_CONCURRENCY` で変更）。(4) 権限は、バケットの `files/` の下の `GetObject`・`PutObject`、バケットの `ListBucket`、トークンのパラメータストア（この機能のパスだけ）の読み出しと、パラメータストア経由の復号だけ。(5) デプロイのワークフローに、環境変数 `SFM_FILE_SERVER_RESERVED_CONCURRENCY` の受け渡しを足した（設定ファイルの変更。承認済み）。削除用のスクリプト `destroy:file-server` を足した。データスキーマの変更・依存パッケージの追加は、ない。

### 113.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `infra/test/file-server-stack.test.ts`（12 件。新規ファイル） | ファイルサーバーのスタックのテンプレート | バケット: 非公開（パブリックアクセスをすべてブロック）・SSE-S3（AES256）・SSL 以外を拒否するポリシー・バージョニングなし。開発サイト: `DeletionPolicy: Delete`・中身の自動削除・スタックの削除の保護なし。本番サイト: `Retain`（`UpdateReplacePolicy` も）・自動削除なし・スタックの削除の保護あり。関数: Node.js 24・ARM・256MB・タイムアウト 10 秒・ハンドラ。環境変数は、バケット名・パスの接頭辞・ログの水準の 3 つだけ（トークンの値を持たない）。パスの接頭辞は、環境ごと（`/sfm/development/`・`/sfm/production/`）で、互いのパスを含まない。同時実行数の上限は、既定 10・指定で変更。Function URL は、認証なし・この関数だけに向き、`InvokeFunctionUrl` の許可も、この関数だけ。ログは 30 日。権限: `kms:Decrypt`・`s3:GetObject`・`s3:ListBucket`・`s3:PutObject`・`ssm:GetParameter` の 5 つだけ。オブジェクトの権限は `files/*` に限り、`ListBucket` はバケットだけ、`ssm:GetParameter` は `parameter/sfm/<環境>/hosted-file-server/*` だけ、復号はパラメータストア経由（`kms:ViaService`）に限る。`s3:Delete`・`s3:*`・DynamoDB・Cognito・Secrets Manager の権限と、`*` のリソースがない。CloudFront・DynamoDB・Cognito・EventBridge のリソースを持たない。出力: URL（`FunctionUrl` を参照。値は書かない）・バケット名・関数名 |
| `infra/test/apps.test.ts`（+2 件） | アプリの組み立て | ファイルサーバーのスタックを、環境ごとに作る。本番だけ削除の保護。同時実行数の上限（既定 10・環境変数で 4）を関数に渡す。環境ごとにパスを分け、本番のテンプレートに開発のパスを含まない。評価環境のスタックに、ファイルサーバーのリソース・パスを含まない（独立） |
| `infra/test/config.test.ts`（+1 件） | 設定 | `SFM_FILE_SERVER_RESERVED_CONCURRENCY` は、1〜1000 の整数。未指定・空白は未指定。0・1001・小数・文字列は、エラー |

使用するデータ: ダミーのアカウント ID・リージョン（`111111111111`）。実際の AWS には、接続しない。

### 113.2 変更した既存のテスト（承認済みの仕様変更による。期待値を通すためだけに書き換えていない。削除・スキップ・許容の緩和はない）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `infra/test/apps.test.ts` | 評価環境: 設定がなければ…スタックだけを作る・アカウントだけを指定しても…・独自ドメインを指定すると…（スタックと、リージョンの一覧）・本番サイト: 開発サイトとは別の名前のスタックを作る・本番サイト: 独自ドメインを指定すると… | 作られるスタックの一覧に、ファイルサーバーのスタック（`SfmFileServer`・`SfmProductionFileServer`）が加わったため、期待値を変更（最初のテストは、題名も「データ・ファイルサーバー・評価環境」に変更）。開発・本番で、スタックの名前が重ならないことの確認は、そのまま |
| `infra/test/config.test.ts` | スタックの名前: 開発サイトの既存の名前は、変えない。本番サイトは、別の名前 | 名前の定義に、`fileServer` が加わったため、期待値に追加。既存の名前（`SfmData`・`SfmEvaluation`・証明書）は、変えていない |

テストの削除・スキップ・許容の緩和は、ない。変えた語・名前（`SfmData`・`SfmEvaluation`・`STACK_NAMES`・スタックの一覧）で、単体・結合・E2E・負荷・スモーク・IaC を検索した（E2E・負荷・スモークは、スタックの名前に依存しない。`bundle-lambda.test.ts` の「API・ジョブ・デモ配信の 3 つのまとめ」は、スタックを作らず、入口を直接まとめるため、変更なし）。

### 113.3 実測

手元（Windows。2026-11-25）:

- 新しいテストは、実装の前に書き、失敗を確認した（スタックのモジュールがなく読み込みに失敗。スタック名・設定の期待値のテスト 8 件が失敗）。実装後、2 件が、テストの前提の誤りで失敗した（開発サイトの自動削除のカスタムリソースの Lambda も数に含めていた・Function URL は、呼び出しの許可を 2 つ作る）。**期待値を緩めず**、対象を絞る形（ファイルサーバーの関数だけ・`InvokeFunctionUrl` の許可だけ）に、テストを直した（実装は変えていない）。
- `cdk synth`（バンドルを含む。画面のビルド後。開発・本番とも）: 成功。本番のテンプレートは、バケット `Retain`・関数の同時実行数 10・権限が設計どおり、開発は、`Delete`・自動削除。
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 223 ファイル・4911 件のうち、4909 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件。カバレッジの基準を満たす（Statements 98.97%・Branches 95.08%・Functions 99.19%・Lines 98.94%）。
- 費用（仮定。実測は未確認）: ADR-0027 のとおり、約 50 円/月（1 環境）。このPR で、IaC を追加したが、**デプロイは、運用者が行う**（まだ、費用は発生していない）。
- **未確認**: AWS へのデプロイ（`cdk deploy`・アカウントの Lambda の同時実行数の上限での予約）、実際の S3・Function URL の動作（`HEAD` の `Last-Modified`・ファイルなしの 404）、ロボットの HTTPS の PUT への対応、E2E・負荷テスト（画面・API の変更がないため実行していない。CI の `ci:full` で確認）。

## 114. ブラウザから、設備ごとの取り込み用のファイルを置く（SC-11 の「ファイルを置く」。検査・置く API・IaC・ダイアログ）（#565）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合・IaC +66 件・E2E +8 件にした。方針（承認済み。ADR-0027 の更新）: (1) 管理者（`ingestion:configure`）が、SC-11 の、ファイルのパスがある設備の行の「ファイルを置く」から、ダイアログで、ファイルを選ぶ → 「内容を確認」（置く前の検査）→ 「置く」（確認のダイアログ）→ 結果の通知。**置いたあとは、自動では取り込まない**（「今すぐ取り込む」で、利用者が即時取得を行う）。(2) API は `POST /ingestion/equipment/{id}/source-file/check`（検査だけ。保存しない）と `PUT …/source-file`（検査して置く）。**本文は、ファイルそのもの**（JSON の包みなし。1 MiB まで）。(3) 検査は、取り込みと同じ解釈。置けないのは、空・JSON でない・仕様と違う・計測日時がない・1 MiB 超。項目の範囲外などは、警告にして、置ける。(4) 置く先は、設備の `sourceFilePath`（ロボットの `PUT` と同じ S3 の場所。置き換える）。(5) API の Lambda に、バケットの `files/` の下への `s3:PutObject` だけを付ける（環境変数 `HOSTED_FILE_SERVER_BUCKET`。評価環境のスタックが、ファイルサーバーのスタックのバケットを参照する）。(6) ローカル・テストは、メモリの保管先。バケットが未設定の本番は、機能なし（503）。データスキーマの変更・依存パッケージの追加は、ない。

### 114.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/ingestion-source-file.test.ts`（16 件。新規ファイル） | 検査・置く API・権限・保管先の障害・取り込みまでの流れ | 検査: 取り込みと同じ解釈で、計測日時・項目数 7・仕様の版を返し、**何も保存しない**。JSON でない・形式が違う・計測日時がない・空は、`ok: false` と理由（200）。範囲外の値は、警告（項目名だけ。値を含めない）。環境センサーは、センサーの仕様で解釈する。置く: 設備の `sourceFilePath` に、内容のまま置く。置き直すと置き換わる。置けない内容は 400 で、置かず、既存を残す。警告だけの内容は置ける。1 MiB 超は 413（置かない）。保管先の障害は 503（内容・パスを含めない。ログに、エラーの種類の名前だけを出し、内容・パス・ファイルの内容は出さない）。保管先が未設定は 503（機能が設定されていない旨）。検査は、保管先に依存しない。変更履歴に、大きさと計測日時だけを残す（内容を含めない）。ファイルのパスがない設備・ハウスは 400、存在しない・削除済みは 404。設定の権限がない利用者（一般）は、検査も置くことも 403。未ログインは 401。置いたファイルを、自前のファイルサーバーのハンドラ（Bearer の `GET`・`HEAD`）経由で、取り込みが読み、観測値を保存する。サービスの境界: API の本文の上限を超える内容は、サービスも拒否する（400 の項目 `content`。置かない）。保管先が Error でない値を投げても 503（ログには、種類が分からない旨だけ。値は出さない）。設定にない取り込み元は、検査できない |
| `tests/unit/frontend/source-file-dialog.test.tsx`（29 件。新規ファイル） | ダイアログ・設備の行のボタン | ボタンの表示条件（設定の権限・ファイルのパス）。ファイル選択 → 内容を確認 → 結果（置けます・置けません・理由・警告・計測日時・項目数）。置く（確認のダイアログ → 成功の通知・「今すぐ取り込む」の導線。権限がなければ出ない）。失敗（400・413・503・通信）の表示。1 MiB 超は、送信せず拒否。二重送信の防止・処理中は閉じられない。別のファイルを選んだときの前の結果の破棄。ファイルの選択を取り消すと、前のファイルと結果を消す。確認の実行中は、Esc・キャンセルで閉じない。ファイルの読み取りの失敗の表示。読み取りの途中で別のファイルを選ぶと、前の内容を捨てる |
| `tests/unit/backend/infrastructure/memory-hosted-file-store.test.ts`（3 件。新規ファイル） | ローカル・テスト用のメモリの保管先 | ファイルがなければ undefined。置いたファイルを、内容・更新日時（時計の時刻）・大きさ・ETag つきで読める（head は本文なし）。置き直すと、内容・更新日時・ETag が変わり、別のパスは変わらない |
| `tests/unit/backend/infrastructure/s3-hosted-file-store.test.ts`（+2 件）・`tests/unit/backend/application/hosted-file-server.test.ts`（+2 件）・`tests/unit/backend/runtime/hosted-file-server-lambda.test.ts`（+1 件）・`tests/unit/backend/runtime/config.test.ts`（+1 件） | 保管先・ファイルサーバーの境界の形 | S3 の応答の項目が欠けても、既定値で読む（更新日時 1970 年・ETag なし・大きさ 0・本文が空）。保管先が ETag を返さなければ、ETag のヘッダーを付けない。Error でない値が投げられても 503（値をログに出さない）。ヘッダーがないイベントは 401。`HOSTED_FILE_SERVER_BUCKET` は、省略でき、形式が正しくない名前はエラー |
| `tests/unit/frontend/api-client.test.ts`（+1 件） | API クライアント | `textBody` は、JSON にせず、そのまま本文にして送る（`Content-Type: application/json`） |
| `infra/test/evaluation-stack.test.ts`（+4 件） | API の Lambda の環境変数・権限 | API の Lambda に、バケット名（環境変数）。ジョブの Lambda には渡さない。API の権限は、バケットの `files/` の下への `s3:PutObject` だけ（読み取り・削除・一覧なし）。バケットを渡さなければ、環境変数も権限も付かない。評価環境がファイルサーバーに依存し、逆はない |
| `infra/test/apps.test.ts`（+1 件） | アプリの組み立て | 開発・本番とも、そのサイトのファイルサーバーのバケットを、評価環境の API に渡す（環境変数・権限）。評価環境が、そのサイトのファイルサーバーのスタックに依存する（互いに混ざらない） |
| `tests/e2e/UC-15-place-source-file.ts`（8 件。新規ファイル） | 「ファイルを置く」の操作（SC-11） | SC-10 でロボットのファイルのパスを設定し、SC-11 で、ファイルを選び、内容を確認（項目数などの表示）、置く（確認のダイアログ。キャンセルでは置かない → 確定 → 成功の通知）。環境センサーの設備でも置ける。置けない内容（`robot-sample-003-broken.json`）では、「置く」が使えず、理由が出る（ダイアログは閉じず、別のファイルを選び直せる）。1 MiB 超のファイルは、送信せず、その場でエラー。Esc で閉じ、フォーカスを開いたボタンへ戻す。閲覧者（参照のみ）・一般ユーザーには、ボタンが出ない。375px 幅で、設備の行・ダイアログ・確認のダイアログ・結果の通知が、横にはみ出さない |

使用するデータ: 合成データ（`tests/fixtures/file-server/robot/`・`environment-sensor/`）。トークンは、明らかにダミーの値。実データ・接続先は使わない。実際の AWS には、接続しない。

### 114.2 変更した既存のテスト（承認済みの仕様追加による。期待値を通すためだけに書き換えていない。削除・スキップ・許容の緩和はない）

| ファイル | テスト | 変更と理由 |
| -------- | ------ | ---------- |
| `tests/integration/api.test.ts` | ルート一覧は、機能仕様書 4.1 の API … を網羅している（重複なし） | ルートの総数の期待値を 58 から 60 に変更し、新しい 2 つのルート（`POST /ingestion/equipment/:equipmentId/source-file/check`・`PUT …/source-file`）の存在の確認と、題名の説明を追加した。重複なし・ほかのルートの確認は、そのまま |
| `tests/integration/evaluation-notification.test.ts` | ジョブランナーは、4つのサービスを組み合わせて作る | 取り込みのサービスの偽物に、新しいメソッド `inspectFile` を足した（型を満たすため。期待値の変更ではない） |

テストの支援（`tests/support/test-context.ts`: 保管先の差し替え。`tests/support/frontend.ts`: 偽の fetch に、JSON でない本文を扱う項目）は、既存のテストの振る舞いを変えていない。テストの削除・スキップ・許容の緩和は、ない。変えた語・項目（SC-11 の設備の行のボタン・ルートの総数）で、単体・結合・E2E・負荷・スモーク・IaC を検索した（既存の E2E・負荷テストは、設備の行のボタンの数・並びに依存しない。「即時取得」のボタンと名前が重ならないよう、通知のボタンは「今すぐ取り込む」にした）。

### 114.3 実測

手元（Windows。2026-11-25）:

- バックエンドの結合テストは、実装の前に書き、失敗を確認した（13 件が失敗）。IaC のテストも、実装の前に書き、失敗を確認した（3 件が失敗）。保管先の失敗のログのテストは、テストを先に直し、失敗を確認した。画面の単体テストは、エージェントが担当し、API クライアントの `textBody` のテストだけ、実装前の失敗を確認した（ダイアログは、実装後の初回実行で、22 件が通り、3 件は、テスト側の修正〔フォーカスを置いてから押す・413 のコードの指定〕で通した）。実装後に失敗した 1 件は、結合テストの前提の誤り（ローカルの接続先を許す設定がなかった）で、テストを直した。
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 最初の実行で、ルートの総数のテストの期待値の更新（114.2）の前に、その 1 件だけが失敗した。期待値を更新したあとの実行は、全件が成功したが、**分岐のカバレッジが 94.87% で、基準（95%）を下回り、終了コードが 1 になった**。基準は緩めず、未カバーの分岐を調べ、実在する振る舞いのテストを足した（上の表の追加分。S3 の応答の欠け・Error でない失敗・本文の上限・読み取りの失敗・選択の取り消しなど）。到達できない防御のコード（プロファイルが既知の項目しか返さないため、起きない「取り込みの対象にない項目」の警告）は、削除した。最終の結果: **226 ファイル・4977 件のうち、4975 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件・終了コード 0**。カバレッジの基準を満たす（Statements 98.95%・Branches 95.08%・Functions 99.2%・Lines 98.92%）。
- `pnpm lint`・`pnpm typecheck`・`pnpm format:check`: 成功（終了コード 0）
- `cdk synth`（バンドルを含む。開発・本番）: 成功。API の Lambda に、バケット名の環境変数と、`s3:PutObject`（`files/*`）だけが付く。
- E2E（`E2E_PORT_OFFSET=10000`。1 ワーカー）: UC-15（3 ファイル）・UC-16・`scenario-dialogs`・`scenario-responsive-layout` の 100 件が、すべて成功（新規 8 件を含む。約 2.8 分）。
- 負荷テスト（`pnpm test:stress`。`E2E_PORT_OFFSET=10000`。全体を 1 回）: 4 件がすべて成功。441 操作・すべて許容時間内（NG 0 件）・約 2.2 分。`test-result/stresstest.result.log` を更新した。
- 費用（仮定。実測は未確認）: API の呼び出しと S3 の `PUT` が、手動で置く回数だけ増える（1 円に満たない見込み）。
- **確認済み**（2026-11-25）: 開発サイトで、実際の S3 に、画面から置き、取り込めること（operations.md 8.12 の手順 A〜H。ユーザーの報告。すべて想定どおり）。全件の E2E・負荷テストは、CI（`ci:full`）で成功した。CI の `unit-test` の失敗 1 件（フォーカスの復帰の確認の待ち不足。実装は正しく、テストを `waitFor` で待つ形に直した）は、修正後の同じコミットで、CI を 3 回実行し、すべて成功した。
- **未確認**: 画面の目視（スマートフォン幅・スクリーンリーダー）。費用の実測。本番サイトでの確認。

## 115. 一日を通して変化するデータを置くシミュレーション（`pnpm simulate`・`pnpm dev:file-server`）（#375）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体・結合 +108 件にした。方針（承認済み）: ロボットと同じ `PUT` で、ファイルサーバーに置く（案 A）。**計測日時は、置いた時刻（実際の時計）**、**値は、シナリオの時刻**（日本時間の一日。倍速で短縮）。累積は、シナリオの日の 0 時に 0 へ。置けるのは `sim-` で始まるパスだけで、ローカル以外は https と `--target development`（本番は、指定できない）。トークンは環境変数だけ。

### 115.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/application/simulation-scenario.test.ts`（26 件。新規ファイル） | シナリオの検証・状態・累積・センサーの補間 | 時間帯の隙間・重なり・逆順・ステータスコード・活動・値の範囲・点の順序・名前・未知の項目の拒否（値は、メッセージに含めない）。ある時刻の状態（設備を限定した時間帯が優先。1 台目だけの異常。収穫中だけ 1 果実あたりの時間を出す）。累積の積み上げ（活動ごと・倍率・日本時間の 0 時のリセット・標準シナリオの一日の流れ）。センサーの補間（キーフレームの間は直線・端は一定・24:00 は翌日の 0 時）。検証を通っていないシナリオへの安全な既定 |
| `tests/unit/backend/application/simulation-simulator.test.ts`（18 件。新規ファイル） | 実行の中核（仮想の時計） | 回数・間隔・終了の時刻。**計測日時は、置いた時刻**。値は、シナリオの時刻（夜は照度 0・午前は収穫）。1 台目だけの異常。累積が一日のうちは減らず、0 時に 0 へ。設備ごとの違い（再現できる）。確定した形式定義（robot-json・environment-sensor-json）で、そのまま読める。収穫数は整数・範囲の内側。停止と再開（累積が途切れない）。一時的な失敗は続け、認証の失敗は止め、連続して失敗したら止める |
| `tests/unit/backend/runtime/simulate-cli.test.ts`（55 件。新規ファイル） | コマンド（引数・制限・置く処理・状態ファイル・実行） | 既定値・書き方・不正な指定。**実際の設備のパスに置けない・ローカル以外は https と `--target development`・`production` は指定できない・URL に認証情報などを含められない・エラーにホスト名・トークンを含めない**。置く処理（Bearer・HTTP 状態ごとの fatal の区別・通信の失敗）。実行（出力にホスト名を出さない・試し実行は通信しない・状態ファイル・`--resume`・不一致や壊れた状態ファイルは設定エラー・認証失敗は終了コード 1・JSON のシナリオ） |
| `tests/integration/dev-file-server.test.ts`（8 件。新規ファイル） | ローカルのファイルサーバー（実際に 127.0.0.1 で起動） | 書き込み用で置き、読み取り用で `GET`・`HEAD`。権限の分離（互いに使えない・トークンなしは 401）。404・不正な内容は 400・1 MiB 超は 413。空きポート。`pnpm simulate` が、既定のダミーのトークンで置ける。ポートの指定。起動の案内（画面名で示す） |
| `tests/integration/simulation-day-flow.test.ts`（1 件。新規ファイル） | 置く → 取り込み → 評価 → 通知 | 仮想の時計で、標準シナリオの 12:00〜14:30 を、実際のファイルサーバー（手元の HTTP。中核は開発サイトと同じ）へ置き、毎回、取り込む（2 ファイル × 16 回）。観測値が増え、収穫数は減らない。12:30 に環境適応性が「注意」、13:40 に「異常」。13:00 台の 1 台目の停止のあと、収穫速度が「異常」になり、通知（状態の変化）が作られる（異常の前には、ロボットの通知がない） |

使用するデータ: 合成データ（シナリオから生成）。トークンは、明らかにダミーの値。実データ・接続先は使わない。実際の AWS には、接続しない。

### 115.2 変更した既存のテスト

ない（期待値の変更・削除・スキップ・許容の緩和は、ない）。変えた語・項目（画面の項目・列・件数・ID・メッセージ）は、ない（画面の変更なし）。

### 115.3 実測

手元（Windows。2026-11-25）:

- 単体・結合・IaC（`pnpm test:unit --maxWorkers=2`。DynamoDB Local あり）: 最初の実行は、全件が成功したが、**分岐のカバレッジが 94.82% で、基準（95%）を下回り、終了コードが 1 になった**。基準は緩めず、新規ファイルの未カバーの分岐を調べ、(1) 到達できない防御（配列の添字の代替値・必ず値がある引数）は、構造を直して削除し、(2) 到達できる分岐（通信の失敗で Error でないもの・状態ファイルの形の違い・開発サイトの案内・一時的な失敗・予期しない例外の再送出・シナリオの端の扱い）は、テストを足した。最終の結果: **231 ファイル・5085 件のうち、5083 件が成功、2 件スキップ（Windows では実行しないファイル権限のテスト）。失敗 0 件・終了コード 0**。カバレッジの基準を満たす（Statements 98.55%・Branches 95.16%・Functions 98.76%・Lines 98.51%）。
- `pnpm lint`・`pnpm typecheck`・`pnpm format:check`: 成功（終了コード 0）
- 実際のプロセスでの確認: `pnpm dev:file-server --port 18791`（空きポート）を起動し、`pnpm simulate --url http://127.0.0.1:18791/ --speed 1440 --tick 1` で一日分（61 回・失敗 0）を置いた。置いたファイルが、読み取り用のトークンで読め、状態ファイルが書かれた。ローカル以外の URL を `--target` なしで指定すると、拒否された（終了コード 1）。
- 費用（仮定。実測は未確認）: 開発サイトへの一日分の実行で、`PUT` は約 435 回（1 円に満たない見込み）。ローカルは、かからない。
- E2E・負荷テスト: 画面の変更がないため、手元では実行していない。CI（`ci:full`）で実行する。
- **確認済み**（2026-11-25）: 開発サイトの自前のファイルサーバーへの実際の投入（operations.md 8.13・simulation.md の手順 2。ロボット 1 台・環境センサー 1 台。ユーザーの報告: 特に問題なし。項目ごとの結果の報告はない）。
- **未確認**: ローカルのバックエンド・画面での、取り込み・ダッシュボードの目視（simulation.md の手順 1）。費用の実測。`pnpm simulate` の Ctrl+C（シグナル）による中断（起動の入口 `simulate-main.ts` は、単体テストの対象外。中断の判定は、`runSimulateCli` のテストで確認済み）。

## 116. 取り込みログ・連携ログ・送信済みの連携項目の 90 日の期限（TTL）（D-30）（#230）に伴う、テストの追加

この章は、1.2 節の追記のとおり、増分として、単体・結合 +13 件・E2E +0 件にした。方針（承認済み。ADR-0018 の D-30）: (1) ログ（取り込みログ・連携ログ・ハウス別の記録）は、日時の 90 日後、送信済みの連携項目は、送信済みになった時点（更新日時）の 90 日後に、DynamoDB の TTL（`ttl`。エポック秒）で消す。(2) 連携キューの「送信済み」の件数（カウンター）は、TTL で消えても減らないため、消えた分を含む累計とし、画面は「送信済み（累計）」にする。(3) 以前に作った項目には、`ttl` を付けない（期限なしのまま）。(4) ローカル実装は、時計を渡したときだけ、読み書きで消す（固定の日付のデータを使うテストが、時間の経過で壊れないように）。

### 116.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/infrastructure/log-retention.test.ts`（8 件。新規ファイル） | 期限の計算と、ローカル実装の期限切れ | 保存期間は 90 日。TTL の値は日時の 90 日後（エポック秒。ミリ秒の端数は切り上げ。ミリ秒のない形式も同じ値）。期限の 1 ミリ秒前は残り、期限の時刻から消える。取り込みログ・連携ログ（ハウス別の内訳を含む）は 90 日後から一覧に出ない。送信済みの項目は消え、送信していない項目（失敗・保留）は消えない。送信済みの件数は、消えた分を含む累計で、時間が進んでも変わらない。時計を渡さないときは消さない |
| `tests/integration/log-retention.test.ts`（1 件。新規ファイル） | アプリの組み立て（ローカルの保存先）での確認 | 90 日の 1 分前までは、取り込みログ・連携ログが API の一覧（`GET /ingestion/logs`・`GET /federation/logs`）に出て、90 日を過ぎると出ない |
| `tests/integration/dynamodb-adapter.test.ts`（+3 件） | DynamoDB（DynamoDB Local）の `ttl` | 連携ログ・ハウス別の連携の記録に、日時の 90 日後。送信済みの連携項目だけに、更新日時の 90 日後（待機・失敗・保留には付けない）。取り込みログ（設備ごと・設備なし）・ハウス別の取り込みの記録に、開始日時の 90 日後。取り込み元の一覧（`ILOGSRC`）には付けない |
| `tests/unit/frontend/ingestion-page.test.tsx`（+1 件） | 画面（SC-11） | 連携キューの「送信済み」が「送信済み（累計）」で、ほかの状態に「累計」が付かない |

使用するデータ: 合成データ（固定の日時・明らかにダミーの ID）。実データ・接続先は使わない。実際の AWS には、接続しない（TTL による実際の削除は、未確認）。

### 116.2 変更した既存のテスト

ない（期待値の変更・削除・スキップ・許容の緩和は、ない）。変えた語（連携キューの「送信済み」→「送信済み（累計）」）で、全種類のテスト（単体・結合・E2E・負荷・スモーク・IaC）を検索した。件数は `strong` の要素・`toContain` で確かめており、既存のテストの期待値は変わらない。

### 116.3 実測

手元（Windows。2026-11-26）:

- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり）: 233 ファイル・5096 件成功・2 件スキップ（Windows では実行しないファイル権限のテスト）。終了コード 0。カバレッジ: 行 98.52%・分岐 95.14%・関数 98.76%・文 98.56%（基準は、すべて 95% 以上）
- E2E（`pnpm test:e2e:parallel tests/e2e/UC-16-check-ingestion-status.ts tests/e2e/UC-11-federate-data.ts`。空きポート。連携キューの表示を確かめる UC）: 49 件成功・失敗 0（終了コード 0）。全 E2E・負荷テストは、手元では実行していない（変更は、連携キューの「送信済み」の表示の語だけ）。CI（`ci:full`）で実行する。
- **未確認**: AWS の DynamoDB での、TTL による実際の削除（TTL は `Main` テーブルで有効。削除は、期限から遅れることがある）。DynamoDB Local は、TTL による削除を行わないため、`ttl` の値の確認までを、テストで行った。

## 117. 設備の削除で、配下の設備とデータも削除する（ジョブ JB-05。確認の UI。再登録。認証情報の削除。移行コマンド）（D-28）（#229）に伴う、テストの追加・更新

この章は、1.2 節の追記のとおり、増分として、単体・結合 +60 件・E2E +0 件にした。方針（承認済み。ADR-0018 の D-28 と、ユーザーが追加で決めた点）: (1) 削除の操作で、設備（ハウスは配下も）を削除済みにし、削除の要求を記録する。データの削除は、ジョブ（JB-05）が行う。(2) 取り込み済みファイルの記録は、設備のパスの分だけ削除する。設備ごとの最終の取り込みは削除し、設備ごとのログは残す。ハウスの閲覧の割り当ても削除する。(3) 設備ごとの認証情報（パラメータストア）も削除する（ジョブの IAM に、設備ごとの認証情報のパスだけの削除権限を追加）。(4) PR は 1 つにまとめる。

### 117.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/integration/equipment-data-purge-contract.test.ts`（27 件。新規ファイル。メモリ・ファイル永続化・DynamoDB〔DynamoDB Local〕の 3 実装 × 9 件） | 削除用の Repository のメソッドの契約 | 設備の物理削除（ない設備でも成功）。観測値（自動・手動・論理削除済み。最終の受信日時・項目の一覧も）の削除と、中断（`shouldStop`）から続きの削除。手動入力（論理削除済みも）の削除と ID の返却。変更履歴の、種類・ID を指定した削除。評価結果・ステータスの変化（最終・履歴）の削除。取り込み: 設備ごとの最終の実行と、ファイルの取り込み済みの記録の削除と、設備ごとのログが残り、設備を指定しない一覧に見えること。連携: 送信していない項目の破棄と状態ごとの件数の減算（送信済み・ほかの設備は残る）。削除の要求の保存・取得・一覧・削除。いずれも、ほかの設備のデータは残る |
| `tests/unit/backend/application/equipment-deletion-service.test.ts`（6 件。新規ファイル） | 削除ジョブの本体（ローカルの Repository・メモリの秘密情報・操作できる時計） | 削除の要求と削除中の一覧。1 回目で、データを削除し、残すもの（設備の変更履歴・取り込みログ・送信済みの連携項目・ほかの設備）を残し、掃除の待ちになる。待ちの間は何もしない。待ちを過ぎたら、実行中に書かれたデータを掃除し、設備の記録と要求を消し、変更履歴に、件数を残す。ハウスの削除（配下・閲覧の割り当て）。失敗は、エラーの種類だけを記録し、次の実行で続きから削除する（メッセージ・ARN は記録しない）。時間の上限で止まり、次の実行で続きから |
| `tests/integration/equipment-deletion-api.test.ts`（8 件。新規ファイル） | 削除の API・ジョブ・画面の一覧（結合） | 削除するとすぐ一覧・評価から外れ、削除中の一覧（`GET /equipment/deletions`）に出る。ジョブが、観測値・手動入力・評価結果を削除し、設備の記録を消す。ハウスの削除（配下の名前）。削除中の設備 ID は登録できない（409）。削除が終わると、再登録できる。以前の論理削除（要求がない）の設備 ID は、これまでどおり登録できない。計測データ・手動入力の一覧に、削除中の設備のデータを出さず、手動入力の修正・削除は 404。手動入力の個別の変更履歴が消える |
| `tests/integration/migrate-deleted-equipment-cli.test.ts`（4 件。新規ファイル。DynamoDB Local） | 以前の論理削除の設備を、削除の要求にする移行コマンド | ハウスは配下と 1 件、ハウスが登録中の削除済みの設備は単独で 1 件。何度実行しても同じ。MIGRATE_DRY_RUN。メモリの拒否・AWS のエラーは名前だけ |
| `tests/unit/backend/infrastructure/ssm-secret.test.ts`・`local-secret.test.ts`（+6 件） | 秘密情報の削除 | パラメータストアの削除（接頭辞・キャッシュ・未設定でも成功・失敗は値を含まないメッセージで SERVICE_UNAVAILABLE・不正な参照名は送らない）。メモリ・環境変数（書き込んだ値だけ消す） |
| `tests/unit/frontend/confirm-dialog.test.tsx`（+4 件） | 名前を入力して確認する | 入力が一致するまで押せない・前後の空白は無視・全角と半角の違いは不一致・処理中は押せない・入力欄を渡さない既存の使い方は変わらない |
| `tests/unit/frontend/equipment-page.test.tsx`（+2 件） | 削除中の設備の表示 | 表の上に、名前・配下の名前・状態（削除中・失敗は、自動で再試行する旨）を示す。なければ出ない |

使用するデータ: 合成データ（明らかにダミーの ID・トークン）。実データ・接続先は使わない。実際の AWS には、接続しない。

### 117.2 変更した既存のテスト（承認済みの仕様変更〔D-28。ジョブ JB-05 の追加〕による。期待値を通すためだけに書き換えていない。削除・スキップ・許容の緩和はない）

| ファイル | 変更 | 理由 |
| -------- | ---- | ---- |
| `tests/unit/frontend/equipment-page.test.tsx`「削除: …」 | 確認のダイアログの文言（「過去のデータは残ります」→ 観測値・手動入力・評価結果などの削除・元に戻せない・送信済みは削除されない）、ハウスは名前の入力が必要、通知（「削除しました」→「削除を始めました。…」） | D-28（削除すると、データも削除。ハウスは名前の入力で確認） |
| `tests/unit/frontend/ui-refinements.test.tsx`（2 件）・`management-deferred-evaluation.test.tsx`（1 件） | ハウスの削除の確認の、配下の説明の文言と、削除の通知の文言 | 同上 |
| `tests/e2e/UC-12-manage-equipment.ts`（3 件）・`scenario-configuration-changes.ts`（1 件） | 削除の確認の文言・通知・「過去のデータは残る」→「設備のデータも削除される（一覧に出ない）」。削除済みの設備 ID は重複エラー → 削除中は 409・削除が終わると再登録できる。ハウスの削除に、名前の入力を追加 | D-28 |
| `tests/stress/stress-01-single-user.ts` | ハウスの削除に、名前の入力を追加。通知の文言 | D-28 |
| `tests/integration/api.test.ts`・`dev-seed.test.ts`・`evaluation-notification.test.ts`・`runtime-resilience.test.ts` | ジョブの一覧（JB-01〜JB-05）・実行回数・間隔ごとの実行。ルートの数 60 → 61（`GET /equipment/deletions`） | ジョブ JB-05・API の追加 |
| `infra/test/evaluation-stack.test.ts`（2 件） | ジョブの IAM: パラメータストアの操作に、設備ごとの認証情報のパスだけの `ssm:DeleteParameter` を追加（ステートメント 3 → 4）。「削除はない」→「それ以外の削除はない」 | 設備ごとの認証情報の削除（ユーザーの指示） |
| 手書きの偽物・補助（`routing-file-source.test.ts`・`web-push-notifier.test.ts` の SecretPort の偽物に `delete`、`application-services.test.ts` に削除の依存、`tests/support/management-frontend.ts` の既定のルート、`tests/e2e/support/app.ts` の `finishEquipmentDeletions`） | 期待値の変更ではない（新しいメソッド・ルートに合わせた補助） | ポート・API の追加 |

変えた語（確認の文言・通知・「過去のデータは残ります」・ジョブの一覧）で、全種類のテスト（単体・結合・E2E・負荷・スモーク・IaC）を検索した。スモーク（`tests/smoke/`）は、設備の削除を使わず、影響はない。

### 117.3 実測

手元（Windows。2026-11-26）:

- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=3`。DynamoDB Local あり。**#230・#225 のマージ後の `develop` を取り込んだあと**: 237 ファイル・5156 件成功・2 件スキップ。カバレッジ: 行 98.52%・分岐 95.19%・関数 98.70%・文 98.55%。lint・整形も成功。以下は、取り込む前の値）: 235 ファイル・5143 件成功・2 件スキップ（Windows では実行しないファイル権限のテスト）。終了コード 0。カバレッジ: 行 98.51%・分岐 95.16%・関数 98.70%・文 98.55%（基準は、すべて 95% 以上）
- E2E（`pnpm test:e2e:parallel`。空きポート。UC-01・UC-12・UC-15・UC-16・UC-20・`scenario-configuration-changes`）: 145 件成功・失敗 0（終了コード 0）
- 負荷テスト（`E2E_PORT_OFFSET=10000 pnpm test:stress`。空きポート）: 4 件成功（約 2.3 分。NG 0。ハウスの削除に、名前の入力を加えた UC-12 の手順を含む）。記録ファイル（`stresstest.result.log`）は、手元の実行で書き換わるため、コミットしていない。
- **未確認**: AWS（DynamoDB の実データ）での、削除の時間（1 年分の約 63 万件。ジョブ 1 回の上限 240 秒で足りるか）と費用（実測は未確認。見積もりは ADR-0007 の仮定）、ジョブの IAM（設備ごとの認証情報のパスの `ssm:DeleteParameter`）・パラメータストアの削除、移行コマンド（`pnpm migrate-deleted-equipment`）の AWS での実行（operations.md 8.14）。CI（`ci:full`）の E2E（全件）・負荷テスト。

## 118. ダッシュボードの改善（段階 7-1。「データの情報」・推奨アクションの項目・収穫量のタイルの配置）（D-2・D-3）に伴う、テストの追加・更新

ダッシュボードの見直しのうち、画面だけの 8 項目（「データの情報」を警告があっても既定で閉じる・見出し行の囲みを画面幅 600px 未満で隠す・警告のバッジはモバイルでも出す・区画の中の最終のデータ取得／最終の評価を日時と説明の情報のコールアウトにする・推奨アクションの項目の並びと評価のラベルの丸いタグ・収穫量のタイルの中を、タイルの幅が足りるとき横並び）の実装で、次の変更・追加をした。決定は ADR-0028（2026-12-07 の更新）。**テストのスキップはしていない**。期待値の変更・テストの統合は、承認済みの仕様変更に伴うもので、下の表に、理由とともに示す。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。1.2 節の件数は、更新していない。この PR の増分（正味）は、単体 +4 件（`dashboard-bands` 35 → 36・`dashboard-actions` 22 → 23・`dashboard-harvest` 34 → 36）、E2E +2 件（`UC-01-view-dashboard.ts` 69 → 71）。

### 118.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/frontend/dashboard-bands.test.tsx`（新規 3 件） | 区画の中のコールアウト | 最終のデータ取得・最終の評価は、項目名と日時（上段）・説明（下段）の情報のコールアウトで、`role` を付けない。日時は、手動のみの運用では最終の手動入力（まだなければ「まだありません」）、未取得では「未取得」。評価がまだなければ、最終の評価は出さない。本文は、警告 → 情報の通知 → 最終のデータ取得 → 最終の評価の順。項目名と説明文の一覧（`dl`）は、ない |
| `tests/unit/frontend/dashboard-bands.test.tsx`（新規 1 件） | 画面幅 600px 未満（CSS の記述の検査。jsdom は、メディアクエリを評価しない） | 囲み（`.band-meta`）は 600px 未満で `display: none`。警告のバッジは、隠さない。900px 以下では隠さない |
| `tests/unit/frontend/dashboard-actions.test.tsx`（+1 件） | 推奨アクションの項目の 1 行目 | 状態バッジ（先頭）→ アイコン → 観点名 → 評価のラベル → 「対象: 設備名」の順。評価のラベルは、「現在」「期間の評価」とも、丸いタグ（`.tag`）で同じクラス |
| `tests/unit/frontend/dashboard-harvest.test.tsx`（+2 件） | 収穫量のタイルの中の配置 | DOM の順（見出し → 本体〔収穫量の列 → グラフ〕。今月は、値 → 見込み）。コンテナクエリ（`container-type: inline-size`・内側の幅 370px 以上で、左 10rem 以上・右 2:3 の列）の CSS の記述 |
| `tests/e2e/UC-01-view-dashboard.ts`（新規 2 件。ほかに、既存の 1 件へ、推奨アクションの 1 行目の並びの確認を追加） | 画面幅ごとの表示（実ブラウザ） | 600px 以上で囲みが見え、599px・375px では隠れ、警告のバッジは見える。区画を開くと、日時がコールアウトで見える（横スクロールなし）。収穫量のタイルは、1280px・900px で横並び、1000px（タイル 2 つ・幅が足りない）・375px で縦並び（タイルの外にはみ出さない）。推奨アクションの 1 行目は、状態バッジが先頭で、バッジ → アイコン → 観点名 → タグの順（左から右）で、評価のラベルが丸いタグ |

### 118.2 期待値を変えたテスト・統合したテスト（理由つき）

| ファイル・テスト | 変更前 | 変更後 | 理由 |
| ---------------- | ------ | ------ | ---- |
| `dashboard-bands.test.tsx`「データの情報」の既定の開閉（7 件 → 5 件） | 警告があるときは、最初に読み込んだときだけ既定で開く。後から出た警告では開かない | 警告があっても、既定は閉じる。バッジは閉じた状態でも見出し行にある。ユーザーが開閉したあとは保つ | 仕様の変更（ADR-0028 の、警告があるときは既定で開く、決定の変更）。前提「警告があるとき既定で開く」がなくなったため、「既定で開いたあと閉じる」「警告がなくて開く」の 2 件を 1 件（開く → 警告の出入りでも開いたまま → 閉じる → 閉じたまま）に、「期間の切り替えで既定を決め直さない」の 2 件を 1 件（閉じたまま）に統合した。確かめる内容は、すべて残っている |
| `dashboard-bands.test.tsx`「警告 2 種は、警告の色のコールアウト。情報 2 種は…」 | 区画の中のコールアウトは、警告 2 つだけ | 警告 2 つのあとに、情報のコールアウト 2 つ（最終のデータ取得・最終の評価）が続く | 仕様の変更（日時と説明の情報のコールアウトを、区画の中に置く） |
| `dashboard-bands.test.tsx`「区画の本文は…」「通知がなければ…」 | 本文は、通知のコールアウトと、項目名と説明文の一覧（`dl`） | 本文は、同じコールアウトの欄の中に、通知 → 最終のデータ取得 → 最終の評価。通知がなくても、日時のコールアウトは出る | 同上 |
| `dashboard-bands.test.tsx`「手動のみの運用では、説明は…」「データが古いとき（STALE）は…」 | 項目名を `dt` で、「（古い）」を 1 か所で確認 | 項目名は、コールアウトの上段（`.data-info-note-title strong`）で確認。「（古い）」は、見出し行の囲みと、コールアウトの 2 か所 | 同上（同じ文言が、2 か所に出るようになった） |
| `app.test.tsx`（3 件） | 最終のデータ取得の日時・「（古い）」・「未取得」を、画面全体から 1 件だけ探す | 見出し行の囲み（`dashboard-meta`・`data-status`）の中と、コールアウトの値（`data-info-note-received-value`）で、別々に確認 | 同じ文言が、見出し行の囲みと、区画の中のコールアウトの 2 か所に出るようになったため（探し方の変更。確かめる内容は同じ） |
| `UC-01-view-dashboard.ts`（警告・未取得・手動のみ・古い設備を扱う複数の件）・`scenario-scheduled-ingestion.ts`（1 件） | 警告があると、「データの情報」の帯が既定で開いていて、警告が見える | 警告があっても、帯は閉じている。バッジが見え、帯を開くと警告が見える。最終のデータ取得の日時は、コールアウトにも出る | 仕様の変更（既定で閉じる）。警告の文言・role・古い設備の一覧・基準（45 分・46 分の境界など）の確認は、そのまま |

変えた語（「データの情報」・既定で開く・最終のデータ取得・最終の評価・（古い）・未取得・`data-info-note-*`・`dashboard-meta`・`data-status`・`band-meta`・`action-item-scope`・`harvest-tile`）で、全種類のテスト（単体・結合・E2E・負荷・スモーク・IaC）を検索した。負荷テスト（`tests/stress/`）・スモーク（`tests/smoke/`）・IaC・結合テストは、これらの語を使っておらず、変更はない。

### 118.3 実測

手元（Windows。2026-12-07）:

- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=4`。DynamoDB Local あり）: 259 ファイル・5741 件成功・2 件スキップ（Windows では実行しないファイル権限のテスト）。終了コード 0。カバレッジ: 行 98.54%・分岐 95.17%・関数 98.82%・文 98.58%（基準は、すべて 95% 以上）
- E2E（空きポート。UC-01 と `scenario-scheduled-ingestion`）: 85 件成功・失敗 0（終了コード 0）
- 負荷テスト（`E2E_PORT_OFFSET=300 pnpm test:stress`。空きポート）: **手元では失敗した**（4 件中 2 件失敗。2 回とも）。失敗は、UC-17（コードの削除）・UC-20（計測データの並べ替え。同時）・UC-02（観点の詳細。同時）・UC-06・UC-12 の、許容 3 秒の超過で、実行のたびに、超える操作が違う。**変更前の `develop` でも、同じ 2 件（単独利用・同時接続）が、同じ種類の超過（UC-20・UC-02・UC-17）で失敗した**（36 件の超過）。このマシンは、ほかのアプリも動いており、負荷で揺れる。テストの許容は、変えていない。CI（`ci:full`）の結果で確認する。記録ファイル（`stresstest.result.log`）は、手元の実行で書き換わるため、コミットしていない。
- **未確認**: CI（`ci:full`）の E2E（全件）・負荷テスト、実機のタップ・スクリーンリーダーの読み上げ、600px 前後・1050px 前後の幅での見た目（幅の境界は、CSS からの推定。実ブラウザでは、1280px・1000px・900px・375px で確認）、状態の色・枠のコントラストの実測、AWS 実環境。

## 119. 古いデータで判定する「現在」（古さの上限を超えた値も、本日の記録なら判定する。`basisStale`。タグ・注記・通知の本文）（D-1）に伴う、テストの追加・更新

ダッシュボードの見直しのうち、評価・通知・保存の形に関わる項目（「現在」は、古さの上限を超えた値も、本日〔JST の 0 時から〕の記録なら、使って判定する。古いことを、評価結果の任意の項目 `basisStale` で持つ。画面にタグ「古いデータ」と注記。通知の本文に「古いデータ」）の実装で、次の変更・追加をした。決定は ADR-0028 の 2026-12-07 の更新（段階 2）と ADR-0019。**テストのスキップはしていない**。期待値の変更・統合・削除は、承認済みの仕様変更に伴うもので、下の表に、理由とともに示す。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。1.2 節の件数は、更新していない。この PR の増分（正味。ファイルごと）は、118.1 の下の表のとおり。

### 119.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/backend/domain/short-window.test.ts`（36 → 38 件。書き換えを含む） | 「現在」の評価（純粋関数） | 上限を超えた値も、本日の記録なら判定する（正常・異常とも。`basisStale` が true）。境界（上限ちょうどは古くない・1 ミリ秒超えると古い）。ステータスコードも、使った値に含める（古いステータスコードで、古いデータ）。**新しい項目が、古い項目を隠さない**（温度 5 分前・湿度 2 時間前 → 古い。取得時刻は新しい方）。本日の記録がなければ「不明」（昨日の値だけ）。窓の開始は、「本日の 0 時」と「上限だけ前」の早い方（上限が長い設備は、上限だけ前）。**0 時の直前の新しい値は、0 時を境に消えない**（0:05・上限 30 分・23:50 の値）。上限がない設備は、古いデータにならない（24 時間の窓のまま）。新しいデータの結果は、状態・指標・取得時刻が、導入の前と同じ |
| `tests/unit/backend/domain/worst-result.test.ts`（+3 件） | ハウスの集約 | 悪い設備の `basisStale` を引き継ぐ（古い設備が悪いなら true・新しい設備が悪いなら false・項目がなければ省略のまま） |
| `tests/unit/backend/domain/domain-rules.test.ts`（+1 件） | 通知の本文 | 古いデータで判定した「現在」の通知は `［現在・古いデータ］`。古くない「現在」・省略・「期間の評価」は今のまま |
| `tests/integration/repository-contract.test.ts`（+1 件。メモリ・ファイル・DynamoDB の 3 実装で実行） | 保存の往復 | `basisStale` の true・false が、保存・読み取り・一覧で往復する。項目がない以前の保存も読める（**保存の形の変更の確認**） |
| `tests/integration/evaluation-notification.test.ts`（+2 件） | 通知（結合） | 古いデータの「現在」の通知に `［現在・古いデータ］`、新しいデータには付かない。センサーが止まって（値が古くなって）も、同じ日のうちは、状態が変わらず、通知を重ねない・再開しても再通知しない |
| `tests/unit/frontend/dashboard-actions.test.tsx`（+1 件） | 推奨アクションの項目 | 古いデータの「現在」の項目に、評価のラベルのあと、タグ「古いデータ」。新しい「現在」・「期間の評価」の項目には付かない |
| `tests/e2e/UC-01-view-dashboard.ts`（+1 件） | 実ブラウザ | 古い値が異常なら、「現在」は異常。推奨アクションの項目と、観点の詳細の「現在」の欄に、タグ「古いデータ」と注記 |

### 119.2 期待値を変えたテスト・統合したテスト（理由つき）

| ファイル・テスト | 変更前 | 変更後 | 理由 |
| ---------------- | ------ | ------ | ---- |
| `short-window.test.ts`（古さの上限を超えた値の 10 件ほど。収穫速度・環境適応性・「表示用に返す」の describe） | 上限を超えた値は使わず「不明」（データ不足）。値は表示用に返し、判定の印は付けない | 本日の記録なら、使って判定し、`basisStale` が true。本日の記録がなければ「不明」 | 仕様の変更（ADR-0028 の、古い値で判定しない、決定の変更）。「表示用に返す」の describe は、判定する describe に置き換えた |
| `scope-evaluator-equivalence.test.ts`（11 件） | 基準の手順（参照の実装）に、表示用の値の分岐 | 参照の実装を、新しい規則（判定・`basisStale`）に合わせた。高速化が結果を変えないことの確認（同じデータセット・同じ比較）は、そのまま | 同上（参照の実装が、評価の規則そのものを複製しているため） |
| `evaluation-short-basis.test.ts`（古さの上限・倍数・取得間隔の 8 件） | 上限を超えると「不明」（データ不足） | 上限を超えても判定し、`basisStale` が true（上限の内は false）。倍数・取得間隔の確認は、`basisStale` の境界で行う | 同上 |
| `unknown-reason-query.test.ts`（ダッシュボード・観点の詳細の各 1 件。補助の `setupStale`） | 古い値は、状態「不明」・判定の印なし | 判定した状態（注意）・指標の判定・`basisStale`（true）。古くない「現在」は false。「期間の評価」は項目を持たない | 同上 |
| `dashboard-cards.test.tsx`（古さの上限を超えた「現在」の 5 件 → 4 件） | 状態は不明。値は判定の印なし。注記が理由を伝えるため、不明の理由 1 行は出さない | 判定した状態・判定の印。見出し行にタグ、値の近くに注記。値がない「不明」には、注記もタグもなく、理由 1 行と案内を示す。「期間の評価」には付けない。**削除: 「待てば解消する理由の不明には、注記を示さない」**（注記の有無は、`basisStale` だけで決まり、不明の理由とは関係がなくなったため。値がない「不明」の場合に統合） | 同上 |
| `viewpoint-pages.test.tsx`（観点の詳細の 2 件を書き換え） | 状態は不明。値は「判定なし」。注記 | 見出しにタグ、欄の注記（新しい文言）。根拠の指標の表の「現在」の列に、値と判定。古くない・値がない不明には出さない | 同上 |
| `UC-01-view-dashboard.ts`（古さの上限を超えた「現在」の 2 件 → 3 件） | 状態は不明。注記は「古いため、状態は判定していません」 | 正常（判定）・タグ・新しい文言の注記・不明の理由 1 行と案内はない | 同上 |

変えた語（古さの上限・不明・表示用・判定の印なし・判定していません・`basisObservedAt`・`unknownReason`・`［現在］`・`current-*-stale-note`）で、全種類のテスト（単体・結合・E2E・負荷・スモーク・IaC）を検索した。負荷テスト・スモーク・IaC は、これらの語を使っておらず、変更はない（E2E の `UC-10`・`scenario-scheduled-ingestion` の「古さの上限の内の値」の準備は、そのままで通る）。

### 119.3 実測

手元（Windows。2026-12-07）:

- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0。lint は、最初の実行で 1 件〔`eqeqeq`・`prefer-optional-chain`〕が出て、直したあと、成功）
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=4`。DynamoDB Local あり）: 259 ファイル・5752 件成功・2 件スキップ（Windows では実行しないファイル権限のテスト）。終了コード 0。カバレッジ: 行 98.55%・分岐 95.20%・関数 98.82%・文 98.59%（基準は、すべて 95% 以上）
- E2E（空きポート。UC-01・UC-04・UC-05・UC-10・`scenario-scheduled-ingestion`・`scenario-criteria-change`・`scenario-configuration-changes`）: 162 件成功・失敗 0
- 負荷テスト（`E2E_PORT_OFFSET=300 pnpm test:stress`。空きポート）: **手元では失敗した**（4 件中 2 件失敗）。UC-20・UC-02・UC-17 の、許容 3 秒の超過で、実行のたびに、超える操作が違う。変更前の `develop` でも、同じ 2 件が、同じ種類の超過で失敗した（118.3 に記録）。許容は、変えていない。CI（`ci:full`）の結果で確認する。記録ファイル（`stresstest.result.log`）は、コミットしていない。
- **未確認**: CI（`ci:full`）の E2E（全件）・負荷テスト、AWS 実環境での評価の保存（`basisStale` の項目を持つ結果の DynamoDB への書き込み・約 20 バイトの増加による書き込みの費用への影響。実測は未確認）、開発サイトでの見た目、実機のタップ・スクリーンリーダー、状態の色・枠のコントラストの実測。

## 120. 表示の既定の期間を 30 日にする（通知・連携の基準は 7 日のまま）（D-15・D-18）に伴う、テストの追加・更新

ダッシュボードの見直しの最後（段階 3）の、期間を選ばないときの表示の既定を、全観点で 30 日にする実装（`DEFAULT_PERIOD_DAYS` を 7 → 30）と、通知・連携・変化の記録の基準（最終ステータス）の期間を、表示の既定から分ける実装（`STATUS_BASIS_PERIOD_DAYS` = 7・`statusPeriodDays`）で、次の変更・追加をした。決定は ADR-0028 の 2026-12-07 の更新（段階 3）と ADR-0017。**テストのスキップ・削除はしていない**。期待値の変更は、承認済みの仕様変更に伴うもので、下の表に、理由とともに示す。追加したテストの ID は、仮の ID（次回の抽出で振り直す）。1.2 節の件数は、更新していない。この PR の増分（正味）は、単体・結合 +3 件（`shared` 29 → 31・`evaluation-notification` 77 → 78）、E2E 0 件（既存の 1 件へ、既定の 30 日の確認を追加）。

### 120.1 追加したテスト

| ファイル | 内容 | 検証 |
| -------- | ---- | ---- |
| `tests/unit/shared/shared.test.ts`（+2 件。既存の 1 件は書き換え） | 期間の既定（純粋関数） | 表示の既定は、全観点（満足度を含む）で 30 日（`DEFAULT_PERIOD_DAYS`・`defaultPeriodDays`）。**最終ステータスの基準の期間は、別**で、満足度は 30 日、ほかは 7 日（`STATUS_BASIS_PERIOD_DAYS`・`statusPeriodDays`）。基準は、表示の既定と違う値であること。基準も、選べる期間のいずれか（評価のジョブが、毎回その期間の結果を作る）。知らない観点は、共通の 7 日 |
| `tests/integration/evaluation-notification.test.ts`（+1 件） | **通知の基準の期間が 7 日のまま**であること（結合） | 直近 7 日に悪化（60℃ と 22℃）があり、8〜20 日前は 22℃: 通知は、7 日の評価（異常）で出る（［期間の評価］）。画面の既定（期間を選ばない）は、30 日で、正常（`periodDays` は 30）。7 日を選ぶと、異常 |
| `tests/e2e/UC-02-view-viewpoint-detail.ts`（既存の 1 件に追加） | 元データ（実ブラウザ） | 期間を選ばないとき（30 日）は、10 日前の 4 件も含め 8 件。7 日を選ぶと、直近 7 日の 4 件だけ（以前の確認を、7 日を明示して残した） |

### 120.2 期待値を変えたテスト（理由つき）

すべて、「期間を選ばないときの表示の既定が、7 日（満足度は 30 日）→ 全観点で 30 日」への仕様の変更に伴う。確かめる内容（期間を送らない・不正なクエリは既定として扱う・見出しに対象期間を示す・既定の期間をリンクに付ける）は、そのまま。

| ファイル・テスト | 変更前 | 変更後 |
| ---------------- | ------ | ------ |
| 「期間の評価」の見出し（`accessibility`・`app`・`dashboard-bands`・`dashboard-cards`〔2〕・`dashboard-harvest`・`viewpoint-pages`〔3〕・E2E の `UC-01`〔2〕・`UC-21`） | 「期間の評価（直近7日。満足度は直近30日）」 | 「期間の評価（直近30日）」（満足度の断りがなくなった） |
| `dashboard-bands.test.tsx`（対象期間は、見出しに示す） | 見出しに「直近7日」 | 「直近30日」 |
| `viewpoint-drawer.test.tsx`（「ページで開く」） | 期間を選んでいないとき、`?periodDays=7`（観点の既定） | `?periodDays=30`（表示の既定） |
| `viewpoint-pages.test.tsx`（期間の選択の既定・不正なクエリの 2 件） | 期間の選択は 7（直近7日） | 30（直近30日） |
| `api.test.ts`（ダッシュボード。設備を省略） | `periodDays: 7` | `periodDays: 30` |
| `viewpoint-queries.test.ts`（観点の詳細・ダッシュボード・推移の 4 件） | 期間を選ばない: 満足度以外は 7 日。ダッシュボードは、満足度だけ 30 日で、ほかは 7 日 | 全観点で 30 日（観点の詳細の 20 日前の値は、30 日では「正常」。7 日を選ぶと「不明」を、明示して確認）。推移の最新の診断は、30 日 |
| E2E `UC-02-view-viewpoint-detail.ts`（観点の詳細の対象期間・長期の見出し。2 件） | 判定の対象期間 7 日・「期間の評価（直近7日）」 | 30 日（2026/09/09 12:00 〜 10/09 12:00）・「期間の評価（直近30日）」 |
| E2E `UC-03-view-trend.ts`（推移。5 件） | 既定の推移の期間が 7 日（直近 7 日の推移・期間の見出し・ステータスの帯の始点・フィードバック） | 直近 7 日の推移の確認は、**7 日を選んで開く**（`?periodDays=7`。6 日分のデータの、点・線・平均値の確認を保つ）。期間の切り替えの確認は、既定の 30 日 → 7 日 → 30 日。ステータスの帯の始点は、既定の 30 日（2026/09/10）。グラフの左右の隙間の確認（レイアウト）は、6 日分のデータに合う 7 日で行う |

変えた語（既定の期間・直近7日・満足度は直近30日・`periodDays=7`・`DEFAULT_PERIOD_DAYS`・`defaultPeriodDays`・`periodTitleWithSatisfaction`）で、全種類のテスト（単体・結合・E2E・負荷・スモーク・IaC）を検索した。通知・連携・変化の記録のテスト（`evaluation-notification` ほか）は、基準が 7 日のままのため、変更はない。負荷テスト・スモーク・IaC は、これらの語を使っておらず、変更はない。収穫の見込みの「直近 7 日の日平均」は、別の規則で、変えていない。

### 120.3 実測

手元（Windows。2026-12-07）:

- `pnpm format:check`・`pnpm lint`・`pnpm typecheck`: 成功（終了コード 0）
- 単体・結合・IaC（`pnpm test:unit --maxWorkers=4`。DynamoDB Local あり）: 259 ファイル・5755 件成功・2 件スキップ（Windows では実行しないファイル権限のテスト）。終了コード 0。カバレッジ: 行 98.55%・分岐 95.20%・関数 98.82%・文 98.59%（基準は、すべて 95% 以上）
- E2E の全体（`pnpm test:e2e:parallel`。2 インスタンス。空きポート）: 1097 件成功・失敗 0（約 19 分。終了コード 0）
- 負荷テスト（`E2E_PORT_OFFSET=300 pnpm test:stress`。空きポート）: 4 件中 3 件成功、1 件失敗（単独利用の UC-17「コードの削除」が、許容 3 秒を超えた。変更前の `develop` でも、同じ種類の超過〔UC-17・UC-20・UC-02〕で失敗した〔118.3 に記録〕）。許容は、変えていない。CI（`ci:full`）の結果で確認する。記録ファイル（`stresstest.result.log`）は、コミットしていない。
- **未確認**: CI（`ci:full`）、AWS 実環境、開発サイトでの見た目（既定の期間の表示・URL）、実機のタップ・スクリーンリーダー、30 日の既定での推移グラフの見た目の細部（グラフの左右の隙間の確認は、7 日で行った。30 日では、目盛りの文字の並びが変わり、0.6px の差が出る）。
