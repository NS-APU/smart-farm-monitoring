# ドキュメント運用ルール

目的: ドキュメントの置き場所・書き方・更新の決まりを定める。

ディレクトリごとの役割は [directory-structure.md](./directory-structure.md)、ファイル一覧は [document-index.md](./document-index.md) を参照する。

## 置き場所

- 新しいドキュメントは、内容に最も近い番号のディレクトリに置く。迷う場合は関係者に確認する
- サブディレクトリは `10_design/` と `30_quality/test-spec/` のみ用意する。それ以外のディレクトリは直下にフラットに置き、ファイルが増えて見通しが悪くなったら相談のうえで分割する
- 空のディレクトリは `.gitkeep` で保持する。最初のドキュメントを追加したら `.gitkeep` は削除する
- コード内コメントには「なぜそうしたか」のみを書く。仕様・設計の説明は `docs/` に書く

## 記述ルール

- 形式は Markdown、言語は日本語とする
- ファイル名は英小文字・ハイフン区切り（例: `data-flow.md`）。ディレクトリは `NN_分類名` 形式（`10_design` 配下のサブディレクトリは分類名のみ）
- 各ドキュメントの冒頭に「目的（この文書で何がわかるか）」を書く
- 1ドキュメント1テーマとし、同じ内容を複数箇所に書かない（重複させず相互リンクで参照する）
- リンクは相対パスで記述する
- 用語は [glossary.md](./glossary.md) の表記に統一する。新しい業務用語・略語を使う場合は先に用語集へ追加する
- 図は Mermaid でテキストとして記述し、差分レビューできるようにする（画像のみの図は避ける）
- 未確定事項は `TODO:` を付けて明記し、推測で埋めない
- ADR 以外のドキュメントに、Issue 番号（#NNN）を書かない。Issue を見なくても意味が通る文にし、決定の根拠が要るときは ADR を示す。未確定事項は、確認事項の番号（[open-questions.md](../10_design/requirements/open-questions.md) の Q-xxx）で示す。運用文書の例示（`Closes #123` など、実在しない番号）は書いてよい
- ADR 以外のドキュメントに、実施・確認の記録（「確認済み」「実施済み」「未実施」と、その日付・実施者・結果）を書かない。結果は、作業の Issue・PR のコメントに残し、決定に関わる検証は、ADR に残す。手順書は、手順と、期待する結果だけを書く
- ADR 以外のドキュメントに、具体的な日付（YYYY-MM-DD）と、現在の状態（「実装済み」「未実装」「まだ」など）を書かない（すぐに古くなるため）。期限・保持期間のように、仕様として日付や期間が意味を持つ場合は、日付ではなく、期間や条件で書く
- 実行の結果（件数・カバレッジ・実測の時間）は、ドキュメントに書かない。確認は、[commands.md](./commands.md) のコマンドで行う
- 上の 3 つの例外は、コマンドの例示の値（実在しない日付）と、ADR（決定日・ステータスの日付）とする
- 設計文書の「仮定」と「制約としての未確認」（例: 費用の実測は未確認）は、AGENTS.md が明記を求めているので、書いてよい。禁止するのは、「いつ確認した」という実施の経過としての記録である

## 更新ルール

- コードの変更に伴い影響するドキュメントも、同じPR内で更新する
- 変更内容とドキュメントの対応の目安

| 変更内容 | 更新するドキュメント |
|----------|----------------------|
| 機能の追加・仕様変更 | `10_design/requirements/functional-requirements.md`（必要に応じて `use-cases.md`） |
| 確認事項の追加・状況の変更 | `10_design/requirements/open-questions.md`（Q 番号は、再利用しない） |
| 構成・コンポーネント・処理の流れの変更 | `10_design/architecture/architecture.md` / `system-overview.md` / `10_design/data/data-flow.md` |
| HITL（人の確認・承認フロー）の変更 | `10_design/architecture/human-in-the-loop.md` |
| 画面・API・処理の振る舞いの変更 | `10_design/functions/functional-specification.md` |
| データ項目・スキーマの変更 | `10_design/data/data-model.md` / `data-dictionary.md` |
| 実装・開発規約・コーディング規約・セキュリティ方針の変更 | `20_development/`（`coding-standards.md` / `security.md`） |
| セキュリティの設計・措置の変更（秘密情報の保管・認証・認可・接続先の検査・公開のエンドポイント・デプロイの認証） | `10_design/architecture/security-design.md` |
| ロボット・ハウスの健全性の評価観点・判断基準の変更 | `10_design/viewpoint/` |
| テスト方針の変更 | `30_quality/` |
| Git・ブランチ・PR運用、デプロイ・運用手順・リリース手順の変更 | `40_operations/` |
| 技術選定・設計方針の決定や変更 | `10_design/adr/` に新規ADRを追加 |
| ドキュメントの追加・移動・削除 | [document-index.md](./document-index.md)（ディレクトリ構成が変わる場合は [directory-structure.md](./directory-structure.md) も） |
| コマンドの追加・変更 | `00_project/commands.md` |
| 規約・作業ルールの変更 | `AGENTS.md` |

- ドキュメントのみの変更はコミットtype `docs` を使う

## ADR（設計判断の記録）

- 重要な技術選定・設計判断は `docs/10_design/adr/NNNN-タイトル.md`（例: `0001-select-database.md`）として残す
- 記載項目: ステータス（提案/承認/廃止/置換）・背景・決定内容・検討した選択肢・結果（トレードオフ）
- 承認済みADRは書き換えない。判断を変える場合は新しいADRを追加し、旧ADRのステータスを「置換」にする
