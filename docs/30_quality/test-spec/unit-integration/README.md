# 単体・結合テストの仕様

目的: 単体・結合テスト（Vitest）の仕様を、層ごとのファイルにまとめた構成と、読み方を示す。

## 実行の単位

Vitest（`vitest.config.ts`）の 3 つのプロジェクトで実行する。

| プロジェクト | 環境 | 対象 |
| --- | --- | --- |
| `node` | node | `tests/unit/shared/`・`tests/unit/backend/`・`tests/integration/` |
| `frontend` | jsdom | `tests/unit/frontend/`（`tests/unit/frontend/setup.ts` を読み込む） |
| `infra` | node | `infra/test/`（IaC の AWS CDK。CDK は `infra/` の依存のため、テストも `infra/` に置く） |

テストファイル名は、対象のファイル名ではなく、テーマ別。実行のコマンドは、[commands.md](../../../00_project/commands.md) を参照する。

## 層ごとの仕様

| 仕様 | 対象のテストファイル |
| --- | --- |
| [shared.md](./shared.md) | `tests/unit/shared/` |
| [backend-domain.md](./backend-domain.md) | `tests/unit/backend/domain/` |
| [backend-application.md](./backend-application.md) | `tests/unit/backend/application/` |
| [backend-infrastructure.md](./backend-infrastructure.md) | `tests/unit/backend/infrastructure/`（`dynamodb/` を含む） |
| [backend-presentation-runtime.md](./backend-presentation-runtime.md) | `tests/unit/backend/presentation/`・`tests/unit/backend/runtime/` |
| [frontend.md](./frontend.md) | `tests/unit/frontend/` |
| [integration.md](./integration.md) | `tests/integration/` |
| [iac-tooling.md](./iac-tooling.md) | `infra/test/`・`tests/unit/tooling/` |

`presentation/` には、対応する単体テストのディレクトリがなく、結合テスト（`app.request`）で検証する。

## 読み方

- 各テストファイルの節は、対象のコード（`src/` のパス）・概要・関連する UC・テスト詳細（ID・テスト名・検証内容）の順
- 「詳細を持たないテスト」の表は、ID・グループ（describe）・テスト名（it）を示す。テスト名（コードのとおり）が検証内容を表し、前提・操作・期待結果は、テストのコードを参照する
- `it.each` など、値を変えて繰り返すテストは、テスト名の値の部分を〈…〉で示す
- ID は、この文書の中でテストを指す番号（`U-<ファイル名の概略>-<連番>`。結合テストは `I-`）
