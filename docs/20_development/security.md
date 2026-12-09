# セキュリティ・機密情報

目的: 秘密情報の管理、扱うデータの取り扱い、アプリケーションのセキュリティ、AIエージェントの権限設定の、方針を定める。具体的な設計・措置は、[security-design.md](../10_design/architecture/security-design.md) に示す。

## 秘密情報の管理

秘密情報 = APIキー、パスワード、アクセストークン、DB接続文字列、証明書・秘密鍵、クラウドの認証情報、ロボット・センサー機器の接続認証情報など。

- 秘密情報はコードに直接書かず、環境変数から読み込む
- ローカル開発では `.env` に記載する。`.env` はGit管理対象外とし、必要な変数名とダミー値を `.env.example` に記載して共有する
- 本番・検証環境では、クラウドのシークレット管理サービス（AWS のパラメータストア。SecureString）を使い、`.env` ファイルを配置しない（詳細は [security-design.md](../10_design/architecture/security-design.md) の「秘密情報」。決定は [ADR-0016](../10_design/adr/0016-ingestion-federation-rules.md)）
- 環境（開発・検証・本番）ごとに異なる認証情報を使い、使い回さない
- 権限は必要最小限とする（最小権限の原則）。読み取り専用で足りる場合は書き込み権限を付けない
- 秘密情報をチャット・メール・Issue・PR・ドキュメントに貼り付けて共有しない
- 秘密情報を誤ってコミット・公開した場合は、履歴から消すだけでなく **直ちに該当の認証情報を無効化・再発行** し、関係者に報告する
- `.gitignore` に、`.env`・鍵・証明書ファイル・認証情報ファイル・ログ・ダンプ・実データのエクスポートファイルを含める（対象の一覧は、security-design.md）

## 扱うデータと取り扱い

| 区分 | 例 | 取り扱い |
|------|----|----------|
| 圃場・ハウスの運用データ | センサー値、ロボット稼働ログ、栽培・収量データ、ハウスの位置情報 | 協力農家・関係機関の機密情報として扱う。許可なく外部に公開・共有しない |
| 研究・評価データ | 第三者評価の結果、評価用データセット | 公開範囲は関係者の合意に従う |

- 実データ（本番・圃場由来のデータ）をリポジトリにコミットしない。テスト・サンプルには匿名化したデータか合成データを使う
- ログに個人情報・秘密情報・リクエスト本文全体を出力しない。必要な場合はマスキングする
- 外部サービス（生成AI・翻訳・オンラインツール等）に実データ・個人情報・秘密情報を入力しない
- 環境ごとのデータ: 開発サイトは、基本は合成データで、実際のロボット・センサーとの結合確認では、実データを取り込むことがある（[ADR-0021](../10_design/adr/0021-nonfunctional-ops-doc-rules.md) の D-53）。本番サイトは、実データを扱える（[ADR-0013](../10_design/adr/0013-environments-and-access-control.md) の 6 章）。どちらも、個人情報は入れず、リポジトリ・ログ・コミット・Issue・PR に、実データ・個人情報・秘密情報を入れない

## アプリケーションのセキュリティ

### 通信

- 通信は HTTPS / TLS で暗号化する。ロボット・センサーとサーバ間の通信も同様に暗号化・認証を行う

### 認証・認可

- 全てのAPIに認証・認可を設け、ユーザーの役割に応じて操作できる範囲を制限する。データ・設定を変える操作は、権限を持つ人だけが実行でき、操作履歴に残す（設計は [architecture.md](../10_design/architecture/architecture.md) 9 章。操作履歴の範囲（FR-4.2.3）と、アクセス制御・ログイン・パスワードの設計は、[security-design.md](../10_design/architecture/security-design.md) の「認証・認可」。決定は [ADR-0013](../10_design/adr/0013-environments-and-access-control.md)・[ADR-0020](../10_design/adr/0020-authentication-rules.md)）

### 外部入力の検証

- 外部入力（API・画面・センサーからのデータ）は必ず検証し、SQLインジェクション・XSS等を防ぐ（クエリはプレースホルダを使い、文字列結合で組み立てない）
- エラーメッセージに内部情報（スタックトレース、パス、SQL、設定値）を含めない

### 公開の範囲

- 認証なしで公開するのは、ヘルスチェック（`/health`）やログインなど、安全な範囲に限る。デモ用の HTTP 配信など、認証なしで公開するものは、合成データだけを返す（[ADR-0025](../10_design/adr/0025-demo-http-file-feed.md)）
- Lambda の関数の URL の直接の呼び出しは、拒否する（[ADR-0010](../10_design/adr/0010-client-ip-from-cloudfront-function.md)）
- 管理者が設定する接続先（ファイルサーバー・農業情報基盤）は、内部のアドレスへの接続を拒否して、SSRF を防ぐ（[ADR-0022](../10_design/adr/0022-file-server-http-connection-provisional.md)・[ADR-0024](../10_design/adr/0024-agri-platform-federation-ngsi-ld.md)）
- 画面の配信のヘッダー（CSP・フレームの禁止・HSTS など）は、[security-design.md](../10_design/architecture/security-design.md) の「認証・認可」

### 依存パッケージ

- 依存パッケージは信頼できるものを選び、脆弱性は、GitHub の Dependabot alerts（自動の検知・通知）で確認する（`npm audit` は、補助。自動更新 PR と、CI での audit は、使わない。決定。[ADR-0021](../10_design/adr/0021-nonfunctional-ops-doc-rules.md)）。リポジトリは公開のため、シークレットスキャン・プッシュ保護を有効にする（無料）

## AWS へのデプロイの認証・設定

顧客評価環境のデプロイ（`infra/`。[ADR-0006](../10_design/adr/0006-iac-cdk-and-same-origin-delivery.md)）には、次の決まりを適用する。具体的な設計は、[security-design.md](../10_design/architecture/security-design.md) の「デプロイの認証」。

- **長期のアクセスキーを、GitHub にも、リポジトリにも、CI の設定にも置かない**。GitHub Actions は、OIDC の一時的な認証で、AWS のロールを引き受ける。ロールは、環境（開発サイト・本番サイト）ごとに分ける
- ロールの ARN・アカウント ID・ドメイン名・ホストゾーン名は、リポジトリ（公開）に書かない（GitHub の Environment のシークレット・環境変数で渡す）
- AWS に接続するコマンド（`cdk bootstrap`・`deploy`・`destroy` など）は、**ユーザーが、対象のアカウントのプロファイルを指定して実行する**。AI エージェントは、AWS への適用をしない（AGENTS.md 12 章）。実行ログ・出力のアカウント ID・ARN は、チャット・Issue・PR に貼らない
- 認証・認可は、アプリ側で必ず行う（API の Lambda の関数の URL は、認証なしで公開されるため）

## AIエージェントの権限設定

- 対象例: `.env`, `.env.*`（`.env.example` を除く）、`**/*.pem`, `**/*.key`, `**/*credentials*`, 実データの格納ディレクトリ
- AIエージェントが守るルールは [AGENTS.md](../../AGENTS.md) の「10. セキュリティ・機密情報」に定める（二重管理を避けるため、ここには書かない）
