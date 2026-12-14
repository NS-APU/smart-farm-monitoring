# テスト仕様書集

目的: すべてのテストの仕様（何を、どの前提・操作で、何を期待して検証しているか）を、種類ごとの文書にまとめた構成と、読み方を示す。テストの方針（種類・配置・カバレッジ目標）は [test-policy.md](../test-policy.md) を参照する。

## 構成

| 文書 | 対象 |
| --- | --- |
| [e2e/](./e2e/) | E2E テスト（Playwright。`tests/e2e/`）。UC ごとの `UC-NN-*.md` と、シナリオの [scenarios.md](./e2e/scenarios.md) |
| [unit-integration/](./unit-integration/README.md) | 単体・結合・IaC のテスト（Vitest）。層ごと |
| [stress.md](./stress.md) | 負荷テスト（`tests/stress/`）。許容時間と根拠・データ規模を含む |
| [smoke.md](./smoke.md) | サーバーレス環境（評価環境）のスモークテスト・性能の実測と、認証の確認（`tests/smoke/`） |
| [csp.md](./csp.md) | 画面の CSP の確認（`tests/csp/`） |
| [traceability.md](./traceability.md) | UC・FR・NFR とテストの対応 |
| [support.md](./support.md) | 共通の検査（レイアウト・スクリーンショット・動画・カバレッジ）・補助・合成データと設定 |

## 読み方

- **ID**: この文書の中でテストを指す番号。テスト名・グループ名は、コードの名称のとおり。ただし、末尾の、レビューの指摘番号（`（V-NNN）`）と、別の Issue への言及（`（別の Issue で…）`）は、書かない（レビューや作業の記録であり、仕様ではないため）。
  - `E{NN}-{連番}`: `tests/e2e/UC-NN-*.ts` のテスト（例: `E05-003`）
  - `ES-{連番}`: `tests/e2e/scenario-*.ts` のテスト
  - `U-{ファイル名の概略}-{連番}`: 単体テスト。`I-…`: 結合テスト
  - `SMK-…`・`A01-…`・`CSP-…`: スモーク・認証の確認・CSP の確認
- **詳細を持たないテスト**: ID・グループ・テスト名（コードのとおり）の表。テスト名が検証内容を表し、前提・操作・期待結果は、テストのコードを参照する
- **〈…〉**: 値を変えて繰り返すテストは、テスト名の値の部分を〈…〉で 1 行に示すことがある
- **「観点」の欄**: 同値分割・境界値の観点（有効・無効・境界のどれか）。特に観点がないものは「通常ケース」など
- **「レイアウトの検査あり」**: そのテストが `shot()` を呼び、撮影の前に `expectCleanLayout` が実行される（[support.md](./support.md)）
- **テストと UC の対応**: E2E は、ファイル名の UC 番号。単体・結合は、各ファイルの「関連する UC」の記載。FR・NFR との対応は、[traceability.md](./traceability.md)

## 実行

コマンドは [commands.md](../../00_project/commands.md) を参照する。実行結果（件数・カバレッジ・応答時間）は、この文書集に書かない。

## 更新のルール

- テストを追加・変更したら、対応する仕様書を更新する。テスト名は、コードと一致させる（末尾の指摘番号などを除く。上の「ID」を参照）
- 件数・カバレッジ・実測の値、Issue 番号、変更の経緯は書かない（[documentation-guidelines.md](../../00_project/documentation-guidelines.md)）
