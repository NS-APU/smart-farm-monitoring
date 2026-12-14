# 画面の CSP の確認の仕様

目的: 画面の配信ヘッダー（CSP）の確認（`tests/csp/`）の、目的・共通の仕様・テストの検証内容を示す。

## 1. 概要

- 目的: 画面（静的ファイル）の応答に付ける CSP のもとで、画面が動き、CSP の違反が出ないことを、手元で確認する
- 仕様の出典: [ADR-0006](../../10_design/adr/0006-iac-cdk-and-same-origin-delivery.md)・[security.md](../../20_development/security.md)・[security-design.md](../../10_design/architecture/security-design.md)・[operations.md](../../40_operations/operations.md) の配信の節。画面の応答に、CloudFront の独自の応答ヘッダーポリシー（`StaticHeadersPolicy`）が、CSP（`infra/lib/content-security-policy.ts`。同じオリジンだけ。`style-src-attr 'unsafe-inline'` は、`style` 属性だけ。`frame-ancestors 'none'`）と `X-Frame-Options: DENY` などを付ける。API（`/api/*`・`/health`）は、画面の CSP と別。画面の Zod は、`jitless`（CSP のもとで、eval を試して、違反として報告されないため）
- 実行: `pnpm test:csp`（`playwright.csp.config.ts`）。単体・結合・E2E（`pnpm test`）には含めない。本番ビルドの画面に、CloudFront と同じ CSP を付けて実行する（Vite の開発サーバーは、インラインのスクリプトを注入するため、この確認には使えない）
- 関連: 配信のヘッダーの内容は、IaC のテスト（`infra/test/evaluation-stack.test.ts`。[iac-tooling.md](./unit-integration/iac-tooling.md)）が、AWS での応答は、スモークテスト（`smoke-04-delivery-headers.ts`。[smoke.md](./smoke.md)）が確認する

## 2. テスト（`tests/csp/csp-01-no-violations.ts`）

| ID | テスト名 | 検証内容 |
| --- | --- | --- |
| CSP-001 | 主な画面を一巡しても、CSP の違反が出ない（ダッシュボード・観点・推移・手動入力・通知・設備・取り込み・ユーザーなど） | 主な画面を一巡し、違反が出ない |
| CSP-002 | 画面の中の移動（メニュー）と、API の呼び出し（手動入力の保存）でも、CSP の違反が出ない | ユーザーメニューのダイアログ（ユーザー名・パスワード・通知の設定・ライセンス）の表示、メニューの移動と、手動入力の保存（API）でも、違反が出ない |
| CSP-003 | CSP が効いている: インラインのスクリプトは、実行されず、違反として検出される | インラインのスクリプトが実行されず、違反として検出される（CSP が効いていることの確認） |
