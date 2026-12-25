# 単体・結合テストの仕様: IaC・ツール

目的: IaC・ツールの単体・結合テスト（Vitest）の、対象のコード・概要・関連する UC・テストの検証内容を示す。テスト名・グループは、テストのコードと一致させる。

## `infra/test/apps.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-apps-001 | CDK アプリの組み立て | 評価環境: 設定がなければ、データ・ファイルサーバー・評価環境のスタックだけを作る（アカウントに依存しない） |
| U-apps-002 | CDK アプリの組み立て | 評価環境: ログインの失敗の制限（SFM_LOGIN_FAILURE_LIMIT・SFM_LOGIN_FAILURE_WINDOW_MINUTES）を、API の Lambda の環境変数に渡す。指定しなければ、5 回 / 15 分 |
| U-apps-003 | CDK アプリの組み立て | 評価環境: Web Push の実配信（SFM_WEB_PUSH_PUBLIC_KEY・SFM_WEB_PUSH_SUBJECT）を、API・ジョブの両方の Lambda の環境変数に渡す。指定しなければ、渡さない（ダミー） |
| U-apps-004 | CDK アプリの組み立て | 評価環境: アカウントだけを指定しても、証明書のスタックは作らない |
| U-apps-005 | CDK アプリの組み立て | 評価環境: 独自ドメインを指定すると、証明書（us-east-1）のスタックも作る |
| U-apps-006 | CDK アプリの組み立て | 評価環境: 設定の誤り（ドメインだけの指定）は、エラーにする |
| U-apps-007 | CDK アプリの組み立て | GitHub の OIDC: ロールのスタックを作る。既存のプロバイダーの ARN も使える |
| U-apps-008 | CDK アプリの組み立て | GitHub の OIDC: このリポジトリの GitHub のトークンの sub（不変の ID の形式）を、ロールの信頼条件にする |
| U-apps-009 | CDK アプリの組み立て | 評価環境のスタックに、コスト配分用のタグ（Project・Environment・ManagedBy）が付く。Environment は、サイトの環境 |
| U-apps-010 | CDK アプリの組み立て | GitHub の OIDC のスタックは、アカウント共通（開発・本番のロールを持つ）。タグは、Project・ManagedBy |
| U-apps-011 | CDK アプリの組み立て | 秘密情報（パラメータストア）のパスの接頭辞は、サイトの環境ごとに分ける（開発 /sfm/development/・本番 /sfm/production/）。Lambda の環境変数と、IAM のリソースに入る |
| U-apps-012 | CDK アプリの組み立て | 本番サイト（SFM_ENVIRONMENT=production）: 開発サイトとは別の名前のスタックを作る（データ・ユーザー・URL を共有しない） |
| U-apps-013 | CDK アプリの組み立て | ファイルサーバー（ADR-0027）: 評価環境とは別のスタックで、環境ごとに作る。本番サイトだけ、削除の保護がある。同時実行数の上限（SFM_FILE_SERVER_RESERVED_CONCURRENCY）を、関数に渡す |
| U-apps-014 | CDK アプリの組み立て | 画面から置くファイルの保管先: 開発・本番とも、評価環境の API の Lambda に、そのサイトのファイルサーバーのバケットを渡す（環境変数と、PutObject の権限）。評価環境が、ファイルサーバーに依存する |
| U-apps-015 | CDK アプリの組み立て | ファイルサーバーは、評価環境のスタックに含まれない（評価環境を作り直しても、URL・ファイルが変わらない） |
| U-apps-016 | CDK アプリの組み立て | 本番サイト: 独自ドメインを指定すると、本番用の名前の証明書（us-east-1）のスタックも作る |
| U-apps-017 | CDK アプリの組み立て | 本番サイトは、デモ用の HTTP 配信の Lambda を作らない。開発サイトは、作る（実データを扱う環境に、合成データを入れない。ADR-0013） |
| U-apps-018 | CDK アプリの組み立て | サイトの環境の指定が不正なら、エラーにする |
| U-apps-019 | CDK アプリの組み立て | 評価環境のスタックは、環境ごとの bootstrap の識別子で合成する（証明書の us-east-1 のスタックも同じ） |
| U-apps-020 | CDK アプリの組み立て | API の関数の同時実行数の上限（SFM_API_RESERVED_CONCURRENCY）を、評価環境の API の Lambda に渡す。未指定は、既定（20）。独自ドメインありでも渡る |

## `infra/test/bundle-lambda.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-bundle-lambda-001 | Lambda のコードのバンドル（esbuild の JS API） | TypeScript のハンドラを、依存なしの 1 ファイル（index.js）にまとめる |
| U-bundle-lambda-002 | バックエンド本体の Lambda のハンドラ（まとめた結果） | AWS SDK を含む 1 ファイルになり、そのまま実行できる（/health に答える） |
| U-bundle-lambda-003 | ジョブの Lambda のハンドラ（まとめた結果） | AWS SDK を含む 1 ファイルになり、そのまま実行できる（EventBridge の入力で、ジョブを実行する） |
| U-bundle-lambda-004 | API とジョブの Lambda を、1 つの合成に入れたとき | それぞれが、別のコードにまとめられる（CDK がまとめを使い回して、ジョブの Lambda が API のコードで動かない） |
| U-bundle-lambda-005 | 自前のファイルサーバーの Lambda のハンドラ（まとめた結果） | S3・パラメータストアの SDK を含む 1 ファイルになり、そのまま読み込める。DynamoDB・Cognito のコードは含まない |
| U-bundle-lambda-006 | Lambda のコードのソースマップ | index.js のそばに index.js.map があり、index.js から参照される（スタックを元のソースの位置で読める） |
| U-bundle-lambda-007 | Lambda のコードのソースマップ | ランタイムでマップを使うための環境変数は、NODE_OPTIONS=--enable-source-maps |

## `infra/test/config.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-config-001 | IaC の設定（環境変数） | 何も指定しなければ、アカウントにもドメインにも依存しない |
| U-config-002 | IaC の設定（環境変数） | 空白だけの値は、未指定として扱う |
| U-config-003 | IaC の設定（環境変数） | アカウントと、独自ドメイン・ホストゾーンを読み取る |
| U-config-004 | IaC の設定（環境変数） > Web Push の実配信（ADR-0019 の D-36） | 指定しなければ、設定に含めない（Web Push は、これまでどおり、購読を受け付けない。空白は、未指定として扱う） |
| U-config-005 | IaC の設定（環境変数） > Web Push の実配信（ADR-0019 の D-36） | SFM_WEB_PUSH_PUBLIC_KEY（公開鍵）と SFM_WEB_PUSH_SUBJECT（連絡先の https の URL）を、読み取る |
| U-config-006 | IaC の設定（環境変数） > Web Push の実配信（ADR-0019 の D-36） | どちらか片方だけの指定は、エラー（実配信には、2 つとも必要） |
| U-config-007 | IaC の設定（環境変数） > Web Push の実配信（ADR-0019 の D-36） | 連絡先は、https の URL のみ（〈…〉 は、エラー。個人のメールアドレスを、設定に持たない） |
| U-config-008 | IaC の設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | 指定しなければ、設定に含めない（アプリの既定の、失敗 5 回 / 15 分）。空白は、未指定として扱う |
| U-config-009 | IaC の設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | SFM_LOGIN_FAILURE_LIMIT・SFM_LOGIN_FAILURE_WINDOW_MINUTES を読み取る（片方だけも可） |
| U-config-010 | IaC の設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | 境界値: 〈…〉=〈…〉 は、有効 |
| U-config-011 | IaC の設定（環境変数） > ログインの失敗の制限（接続元ごと。D-44） | 範囲外・不正な値は、エラー: 〈…〉=〈…〉 |
| U-config-012 | IaC の設定（環境変数） | サイトの環境（SFM_ENVIRONMENT）は、development（既定）か production。空白は、未指定。それ以外は、エラー |
| U-config-013 | IaC の設定（環境変数） | ファイルサーバーの関数の同時実行数の上限（SFM_FILE_SERVER_RESERVED_CONCURRENCY）は、1〜1000 の整数。空白・未指定は、未指定。範囲外・整数でない値は、エラー |
| U-config-014 | IaC の設定（環境変数） | スタックの名前: 開発サイトの既存の名前は、変えない。本番サイトは、別の名前（削除のコマンドが、*Evaluation* で選ぶため、Evaluation を含む） |
| U-config-015 | IaC の設定（環境変数） | ドメイン名とホストゾーン名は、片方だけの指定を許さない |
| U-config-016 | IaC の設定（環境変数） | 独自ドメインには、AWS の認証（アカウントの特定）が必要 |
| U-config-017 | IaC の設定（環境変数） | bootstrap の識別子: 環境ごとに別。開発サイトは既定のまま。本番サイト用の bootstrap のコマンドは、同じ識別子を使う |
| U-config-018 | IaC の設定（環境変数） | API の関数の同時実行数の上限（SFM_API_RESERVED_CONCURRENCY）は、1〜1000 の整数。空白・未指定は、未指定。範囲外・整数でない値は、エラー |

## `infra/test/data-stack.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-data-stack-001 | データ（DynamoDB）のスタック | テーブルは 2 つ（観測値・そのほか）で、オンデマンド課金 |
| U-data-stack-002 | データ（DynamoDB）のスタック | キー・インデックスは、アダプタのテスト用の定義（table-schema.ts）と同じ |
| U-data-stack-003 | データ（DynamoDB）のスタック | データを守る: スタックの削除・テーブルの削除の保護、スタックを消しても残す、35 日のポイントインタイムリカバリ |
| U-data-stack-004 | データ（DynamoDB）のスタック | テーブル名は、CloudFormation に生成させる（名前の衝突を避ける）。名前は、出力で参照できる |
| U-data-stack-005 | データ（Cognito）のスタック（ADR-0008） | ユーザープールは 1 つ。管理者だけが、ユーザーを作る（自己登録・メール・MFA・パスワードの回復なし）。ユーザー名は、大文字・小文字を区別する |
| U-data-stack-006 | データ（Cognito）のスタック（ADR-0008） | パスワードの条件は、アプリと同じ（8 文字以上で、英大文字・英小文字・数字） |
| U-data-stack-007 | データ（Cognito）のスタック（ADR-0008） | データを守る: 削除の保護・スタックを消しても残す（RETAIN） |
| U-data-stack-008 | データ（Cognito）のスタック（ADR-0008） | アプリクライアント: シークレットなし。サーバー側のパスワード認証とリフレッシュだけ。有効期限は、アプリの方針（30 分・30 分・7 日） |
| U-data-stack-009 | データ（Cognito）のスタック（ADR-0008） | ID は、出力で参照できる。Main テーブルは、ttl の属性で、期限切れの記録を消す |

## `infra/test/evaluation-stack.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-evaluation-stack-001 | 評価環境のスタック: 画面の配信（S3 + CloudFront） | バケットは、公開せず、SSL を強制し、暗号化し、削除のときは中身ごと削除する |
| U-evaluation-stack-002 | 評価環境のスタック: 画面の配信（S3 + CloudFront） | バケットは、CloudFront の OAC（SigV4）からだけ読める |
| U-evaluation-stack-003 | 評価環境のスタック: 画面の配信（S3 + CloudFront） | 画面は、HTTPS へ転送し、セキュリティヘッダーを付け、SPA の深いパスを index.html に書き換える |
| U-evaluation-stack-004 | 評価環境のスタック: 画面の配信（S3 + CloudFront） | API の入口で、利用者の IP を、専用のヘッダーに上書きで入れる（利用者が同名のヘッダーを付けても、無効） |
| U-evaluation-stack-005 | 評価環境のスタック: 画面の配信（S3 + CloudFront） | CloudFront のエラー応答（403・404 → index.html）は、使わない（API のエラーまで書き換えるため） |
| U-evaluation-stack-006 | 評価環境のスタック: 画面の配信（S3 + CloudFront） | 画面のファイルを配置し、CloudFront のキャッシュを無効化する |
| U-evaluation-stack-007 | 評価環境のスタック: 画面の配信（S3 + CloudFront） | 画面のファイルは、2 つに分けて配置する。ハッシュ付きの assets/ は、長期のキャッシュ（immutable）、それ以外（index.html・sw.js・manifest）は、毎回、更新を確認する（no-cache） |
| U-evaluation-stack-008 | 評価環境のスタック: 画面の配信ヘッダー（CSP・frame-ancestors） | CSP は、画面が動く最小の許可（同じオリジンだけ）。スクリプトのインライン・eval を許さず、インラインのスタイルは、style 属性だけに限る。埋め込みは許さない |
| U-evaluation-stack-009 | 評価環境のスタック: 画面の配信ヘッダー（CSP・frame-ancestors） | 画面の配信に、独自の応答ヘッダーポリシー（CSP・X-Frame-Options DENY と、これまでのマネージドポリシーと同じヘッダー）を付ける |
| U-evaluation-stack-010 | 評価環境のスタック: 画面の配信ヘッダー（CSP・frame-ancestors） | API（/api/*・/health）の応答は、これまでのマネージドポリシーのまま（API の CSP は、バックエンドが付ける） |
| U-evaluation-stack-011 | 評価環境のスタック: API（Lambda の関数の URL） | /api/* と /health を、API へ向ける（HTTPS のみ・全メソッド・認証ヘッダーを渡す） |
| U-evaluation-stack-012 | 評価環境のスタック: API（Lambda の関数の URL） | 関数は、Node.js 24・ARM・1024 MB・29 秒（CloudFront の応答の上限 30 秒の内側）で、ログの保持期間を絞る |
| U-evaluation-stack-013 | 評価環境のスタック: API（Lambda の関数の URL） | ログは、すべてのロググループで、30 日で自動削除し、スタックを消すと一緒に消す（画面の配置の補助の Lambda を含む） |
| U-evaluation-stack-014 | 評価環境のスタック: API（Lambda の関数の URL） | 関数の URL は認証なし（認証はアプリ側）。公開に必要な 2 つの権限がある |
| U-evaluation-stack-015 | 評価環境のスタック: 関数の URL への直接の呼び出しの防止（秘密のヘッダー。ADR-0010） | Secrets Manager に、秘密の値を自動生成する（英数字だけ・64 文字。名前は固定せず、スタックの作り直しで、衝突しない）。値は、リポジトリ・テンプレートに、書かない |
| U-evaluation-stack-016 | 評価環境のスタック: 関数の URL への直接の呼び出しの防止（秘密のヘッダー。ADR-0010） | API のオリジン（関数の URL）にだけ、秘密のヘッダーを付ける。S3 のオリジンには、付けない |
| U-evaluation-stack-017 | 評価環境のスタック: 関数の URL への直接の呼び出しの防止（秘密のヘッダー。ADR-0010） | API の Lambda の環境変数は、秘密の ARN だけ（ORIGIN_VERIFY_ARN。秘密の値は、持たない）。ジョブ・デモの Lambda には、持たせない。CloudFront のヘッダーは、動的な参照（リテラルでない） |
| U-evaluation-stack-018 | 評価環境のスタック: 関数の URL への直接の呼び出しの防止（秘密のヘッダー。ADR-0010） | IAM: API の Lambda だけが、この秘密の GetSecretValue（読み取りのみ）を持つ。ジョブの Lambda は、持たない |
| U-evaluation-stack-019 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | 環境変数: 本番・DynamoDB・Cognito。ID・テーブル名は、データのスタックの出力を参照し、リポジトリに書かない |
| U-evaluation-stack-020 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | API の環境変数: ログインの失敗の制限（接続元ごと）は、既定で、失敗 5 回 / 15 分。ジョブの Lambda には、持たない（D-44） |
| U-evaluation-stack-021 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | API の環境変数: ログインの失敗の制限は、スタックの引数（デプロイ時の指定）で変えられる。コードの変更は、要らない |
| U-evaluation-stack-022 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | API の環境変数 EVALUATION_ON_WRITE は deferred（手動入力の保存・削除の応答の前に、評価しない。ADR-0014）。ジョブの Lambda には、持たない |
| U-evaluation-stack-023 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | 環境変数: 秘密情報の保管先は、パラメータストア（環境ごとのパスの接頭辞）。API とジョブの両方に、同じ設定を持つ（D-55） |
| U-evaluation-stack-024 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | 環境変数: 農業情報基盤との連携は、NGSI-LD のアダプタ（FEDERATION_MODE=ngsi-ld）。API（設定・接続の確認）とジョブ（送信）の両方に持つ（ADR-0024） |
| U-evaluation-stack-025 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | IAM（API）: パラメータストアは、環境のパスの下だけ（読み取り・書き込み）。復号・暗号化は、SSM 経由の利用に限る。ワイルドカードの全リソースはない |
| U-evaluation-stack-026 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | IAM（ジョブ）: パラメータストアは、環境のパスの下の読み取りと、設備ごとの認証情報（file-server/equipment/）の削除だけ。書き込み・ほかの秘密情報の削除はない |
| U-evaluation-stack-027 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | 秘密情報（パスワード・トークン・キー・シークレット）を、環境変数に持たない。開発用 API・デモデータ・初期ユーザーの設定もない |
| U-evaluation-stack-028 | 評価環境のスタック: API はバックエンド本体（ADR-0009） | IAM は最小権限: DynamoDB は、2 つのテーブル（インデックスを含む）への、必要な操作だけ（Scan なし）。Cognito は、ユーザープールへの管理の 5 操作だけ |
| U-evaluation-stack-029 | 評価環境のスタック: ジョブを EventBridge から Lambda で実行する（ADR-0011） | ジョブの Lambda は、Node.js 24・ARM・1024 MB で、タイムアウトはロックの期限より短い。Lambda の自動の再試行はしない |
| U-evaluation-stack-030 | 評価環境のスタック: ジョブを EventBridge から Lambda で実行する（ADR-0011） | 環境変数は、API と同じ本番の構成（ID・テーブル名は、データのスタックの出力）。秘密情報・開発用 API・利用者の IP のヘッダーはない |
| U-evaluation-stack-031 | 評価環境のスタック: ジョブを EventBridge から Lambda で実行する（ADR-0011） | EventBridge のルールは、既定の実行間隔（4 種）ごと。入力は、jobId。再試行はせず、古いイベントは捨てる |
| U-evaluation-stack-032 | 評価環境のスタック: ジョブを EventBridge から Lambda で実行する（ADR-0011） | IAM は最小権限: DynamoDB の 2 テーブル（インデックスを含む）への、必要な操作と、秘密情報（パラメータストア）の読み取り・復号だけ。Cognito の権限・ワイルドカードのリソースはない |
| U-evaluation-stack-033 | 評価環境のスタック: ジョブを EventBridge から Lambda で実行する（ADR-0011） | ジョブの Lambda の関数名を出力する（動作の確認で、ログを探すため） |
| U-evaluation-stack-034 | 評価環境のスタック: デモ用の HTTP ファイル配信（ADR-0025） | 関数は、Node.js 24・ARM・小さいメモリで、タイムアウトは短い。環境変数は NODE_OPTIONS（ソースマップ）だけ（S3・DynamoDB・秘密情報を、使わない） |
| U-evaluation-stack-035 | 評価環境のスタック: デモ用の HTTP ファイル配信（ADR-0025） | IAM は、基本の実行ロールだけ: 追加の権限（S3・DynamoDB・Secrets Manager・パラメータストアなど）を、付けない |
| U-evaluation-stack-036 | 評価環境のスタック: デモ用の HTTP ファイル配信（ADR-0025） | Function URL は、認証なし（公開の URL）で、この関数だけに向く。呼び出しの許可も、この関数だけ |
| U-evaluation-stack-037 | 評価環境のスタック: デモ用の HTTP ファイル配信（ADR-0025） | ファイルサーバー用の S3 のバケット・S3 に置く Lambda・EventBridge のデモ用のルール・それらの出力は、ない（ADR-0025）。S3 のバケットは、画面の配信用だけ。API・ジョブの Lambda に、S3 の権限・環境変数はない |
| U-evaluation-stack-038 | 評価環境のスタック: デモ用の HTTP ファイル配信（ADR-0025） | URL を出力する（pnpm demo-data use-http-feed に指定するため）。URL の値は、テンプレートに書かない（デプロイ時に決まる） |
| U-evaluation-stack-039 | 評価環境のスタック: ドメインと出力 | ドメインを指定しなければ、cloudfront.net のドメインを使い、別名・DNS のレコードを作らない |
| U-evaluation-stack-040 | 評価環境のスタック: ドメインと出力 | 独自のサブドメインを指定すると、別名・証明書・TLS 1.2 以上・A と AAAA のレコードを作る |
| U-evaluation-stack-041 | 評価環境のスタック: ドメインと出力 | ドメインだけを指定する（ホストゾーン・証明書がない）と、エラーにする |
| U-evaluation-stack-042 | 評価環境のスタック: ドメインと出力 | ドメインが、ホストゾーンのサブドメインでなければ、エラーにする |
| U-evaluation-stack-043 | 評価環境のスタック: 画面から置くファイルの保管先（ADR-0027） | API の Lambda に、バケット名を、環境変数 HOSTED_FILE_SERVER_BUCKET で渡す。ジョブの Lambda には、渡さない |
| U-evaluation-stack-044 | 評価環境のスタック: 画面から置くファイルの保管先（ADR-0027） | API の Lambda の権限は、バケットの `files/` の下への PutObject だけ（読み取り・削除・一覧は、付けない）。ジョブの Lambda には、S3 の権限がない |
| U-evaluation-stack-045 | 評価環境のスタック: 画面から置くファイルの保管先（ADR-0027） | バケットを渡さなければ、環境変数も S3 の権限も、付けない（本番で、バケットが未設定の状態に当たる） |
| U-evaluation-stack-046 | 評価環境のスタック: 画面から置くファイルの保管先（ADR-0027） | 評価環境のスタックが、ファイルサーバーのスタックに依存する（逆は、ない。ファイルサーバーは、独立のまま） |
| U-evaluation-stack-047 | 評価環境のスタック: ソースマップ | API・ジョブ・デモ配信の 3 つの Lambda が、すべて NODE_OPTIONS=--enable-source-maps を持つ |
| U-evaluation-stack-048 | 評価環境のスタック: 失敗のアラーム（ADR-0034） | ジョブの Lambda の Errors・Throttles のアラームが各 1 件（計 2 件。5 分の合計が 1 以上・欠測は正常）で、通知の行動（AlarmActions）を持たない |
| U-evaluation-stack-049 | 評価環境のスタック: 公開 API の濫用対策（同時実行数の上限） | API の Lambda に、同時実行数の上限を付ける（既定は 20。指定で変えられる） |
| U-evaluation-stack-050 | 評価環境のスタック: 公開 API の濫用対策（同時実行数の上限） | デモ配信の Lambda（開発サイトのみ）に、同時実行数の上限（5）を付ける。デモなし（本番サイト）には、その Lambda がない |
| U-evaluation-stack-051 | 評価環境のスタック: 公開 API の濫用対策（同時実行数の上限） | ジョブの Lambda（関数の URL がなく、EventBridge の起動だけ）には、上限を付けない |

## `infra/test/file-server-stack.test.ts`

### 概要

自前のファイルサーバーのスタック（ADR-0027）のテスト。S3 のバケット・Lambda（Function URL）・権限・環境ごとの違いを確かめる。 Lambda のコードのまとめ（esbuild）は省く（bundle-lambda.test.ts で確認する）。実際の AWS には、接続しない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-file-server-stack-001 | 自前のファイルサーバーのスタック: S3 のバケット | 非公開（パブリックアクセスをすべてブロック）・サーバー側の暗号化（SSE-S3）・SSL 以外を拒否する。バージョニングはしない（履歴は、取り込みが積み上げる） |
| U-file-server-stack-002 | 自前のファイルサーバーのスタック: S3 のバケット | 開発サイト: スタックを消すと、バケットも消える（中身ごと）。削除の保護は、ない |
| U-file-server-stack-003 | 自前のファイルサーバーのスタック: S3 のバケット | 本番サイト: スタックを消しても、バケットは残す（RETAIN。中身を自動で消さない）。スタックの削除の保護を、有効にする |
| U-file-server-stack-004 | 自前のファイルサーバーのスタック: Lambda と Function URL | Node.js 24・ARM・256MB で、タイムアウトは短い。環境変数は、バケット名・パスの接頭辞・ログの水準だけ（トークンの値を持たない） |
| U-file-server-stack-005 | 自前のファイルサーバーのスタック: Lambda と Function URL | 秘密情報のパスの接頭辞は、環境ごとに分ける（開発 /sfm/development/・本番 /sfm/production/）。IAM のリソースにも、入る |
| U-file-server-stack-006 | 自前のファイルサーバーのスタック: Lambda と Function URL | 同時実行数の上限を付ける（費用の増加の対策。既定は 10。指定で変えられる） |
| U-file-server-stack-007 | 自前のファイルサーバーのスタック: Lambda と Function URL | Function URL は、URL 自体は認証なし（アプリが、トークンで認証する）。この関数だけに向き、呼び出しの許可も、この関数だけ |
| U-file-server-stack-008 | 自前のファイルサーバーのスタック: Lambda と Function URL | ログは、30 日で自動削除する |
| U-file-server-stack-009 | 自前のファイルサーバーのスタック: 権限（最小権限） | バケットの `files/` の下の GetObject・PutObject と、バケットの ListBucket（ファイルなしを 404 にするため）、トークンのパラメータストアの読み出し（この機能のパスだけ）と復号だけ |
| U-file-server-stack-010 | 自前のファイルサーバーのスタック: 権限（最小権限） | 削除・書き込み以外の S3 の操作・DynamoDB・Cognito・Secrets Manager の権限を、付けない。「すべて」のリソース（*）は、暗号化の鍵（パラメータストア経由に限る）だけ |
| U-file-server-stack-011 | 自前のファイルサーバーのスタック: 独立と出力 | 評価環境・データのリソース（CloudFront・DynamoDB・Cognito・EventBridge）を、持たない（独立したスタック） |
| U-file-server-stack-012 | 自前のファイルサーバーのスタック: 独立と出力 | URL・バケット名・関数名を出力する（運用者が、ロボットの設定・手動の配置・ログの確認に使う）。URL の値は、テンプレートに書かない（デプロイ時に決まる） |
| U-file-server-stack-013 | 自前のファイルサーバーのスタック: ソースマップ | Lambda が、スタックを元のソースの位置で出す（NODE_OPTIONS=--enable-source-maps） |

## `infra/test/github-oidc-stack.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-github-oidc-stack-001 | GitHub Actions の OIDC のスタック | GitHub の OIDC プロバイダーを作る（クライアント ID は sts.amazonaws.com） |
| U-github-oidc-stack-002 | GitHub Actions の OIDC のスタック | ロールを引き受けられるのは、指定したリポジトリの Environment のジョブだけ |
| U-github-oidc-stack-003 | GitHub Actions の OIDC のスタック | 主体（sub）の接頭辞を指定すると、不変の ID の形式（組織・リポジトリの ID を含む）を条件にできる |
| U-github-oidc-stack-004 | GitHub Actions の OIDC のスタック | ロールの権限は、CDK のデプロイ用ロールを引き受けることだけ（開発サイトのロールは、既定の識別子） |
| U-github-oidc-stack-005 | GitHub Actions の OIDC のスタック | bootstrap の識別子を変えると、引き受け先のロール名も変わる |
| U-github-oidc-stack-006 | GitHub Actions の OIDC のスタック | プロバイダーが、すでにあるときは、新しく作らず、その ARN を使う |
| U-github-oidc-stack-007 | GitHub Actions の OIDC のスタック | ロールの ARN を出力する（GitHub のシークレットに設定する） |
| U-github-oidc-stack-008 | GitHub Actions の OIDC のスタック | ロールは、開発サイトと本番サイトの 2 つ。本番のロールを引き受けられるのは、Environment「production」のジョブだけ |
| U-github-oidc-stack-009 | GitHub Actions の OIDC のスタック | 開発サイトのロールは、production の Environment を許さず、本番サイトのロールは、development の Environment を許さない |
| U-github-oidc-stack-010 | GitHub Actions の OIDC のスタック | 開発サイトの既存のロールは、置き換わらない（コンストラクトの ID・ロール名・出力の ID が、これまでと同じ） |
| U-github-oidc-stack-011 | GitHub Actions の OIDC のスタック | 環境ごとに、引き受けられる bootstrap のロールの識別子が別（開発のロールは、本番の識別子のロールを引き受けられない） |

## `tests/unit/tooling/e2e-tooling.test.ts`

### 概要

E2E の実行まわりの単体テスト: ポートのずらし（dev-ports.ts）、実行の設定（e2e-options.ts）、 並列実行の引数の解析（scripts/e2e-parallel-args.ts）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-e2e-tooling-001 | dev-ports.ts（E2E_PORT_OFFSET） | 未指定なら、既定のポート（バックエンド 8787・フロントエンド 5173）で、ずらしは 0 |
| U-e2e-tooling-002 | dev-ports.ts（E2E_PORT_OFFSET） | 指定した値を、両方のポートに足す |
| U-e2e-tooling-003 | dev-ports.ts（E2E_PORT_OFFSET） | 0 と、上限（50000）は、受け付ける |
| U-e2e-tooling-004 | dev-ports.ts（E2E_PORT_OFFSET） | 範囲外・整数でない値（〈…〉）は、エラーにする |
| U-e2e-tooling-005 | e2e-options.ts | 環境変数がなければ、動画は撮らず、本番ビルドを配信し、ビルド済みの指定も接尾辞もない |
| U-e2e-tooling-006 | e2e-options.ts | E2E_VIDEO=1・E2E_DEV_SERVER=1 のときだけ、有効になる（ほかの値は無効） |
| U-e2e-tooling-007 | e2e-options.ts | ビルド済みのディレクトリと、ポートをずらしたインスタンスの接尾辞を、読む |
| U-e2e-tooling-008 | scripts/e2e-parallel-args.ts（parseArgs） | 引数がなければ、既定のインスタンス数で、Playwright の引数はない |
| U-e2e-tooling-009 | scripts/e2e-parallel-args.ts（parseArgs） | --shards N と --shards=N を読む（1 と上限を含む） |
| U-e2e-tooling-010 | scripts/e2e-parallel-args.ts（parseArgs） | それ以外の引数は、順序を保って、Playwright に渡す |
| U-e2e-tooling-011 | scripts/e2e-parallel-args.ts（parseArgs） | --shards が範囲外・整数でない・値がない（〈…〉）は、エラーにする |

## `tests/unit/tooling/license-notices.test.ts`

### 概要

サイトに表示するライセンス情報の生成（scripts/license-notices.ts）の単体テスト。 画面（ブラウザ）に配布する依存の、名前・版・ライセンス名・ライセンスの本文を集める。 最後のグループは、コミット済みの出力（src/frontend/third-party-licenses.json）が、いまの依存と一致することを確かめる（古いと失敗する。ADR-0030）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-license-notices-001 | collectLicenseNotices | 依存（dependencies）の名前・版・ライセンス名・本文を、名前の順に集める |
| U-license-notices-002 | collectLicenseNotices | 依存の依存（推移的な依存）も、集める。上の階層の node_modules（兄弟の配置）から探す |
| U-license-notices-003 | collectLicenseNotices | 同じ名前・版は、1 件にまとめる。版が違えば、別々に示す |
| U-license-notices-004 | collectLicenseNotices | ワークスペースの依存（workspace:）は、一覧に載せず、その依存を集める |
| U-license-notices-005 | collectLicenseNotices | 本文の改行を LF にそろえ、前後の空白を除く（Windows と Linux で、同じ出力にする） |
| U-license-notices-006 | collectLicenseNotices | ライセンス名が、旧形式（{ type }）でも読める |
| U-license-notices-007 | collectLicenseNotices | ライセンスのファイルがない依存は、黙って飛ばさず、名前を示して失敗する |
| U-license-notices-008 | collectLicenseNotices | ライセンス名がない依存は、名前を示して失敗する |
| U-license-notices-009 | collectLicenseNotices | 見つからない依存は、名前を示して失敗する（インストール漏れを、出力が欠けたまま通さない） |
| U-license-notices-010 | renderLicenseNotices | 整形した JSON（末尾に改行）にする。絶対パスなど、環境で変わる値を含まない |
| U-license-notices-011 | コミット済みの出力（src/frontend/third-party-licenses.json） | 画面の依存の、いまのライセンス情報と一致する（依存を更新したら、pnpm licenses:generate を実行して、コミットする） |
| U-license-notices-012 | コミット済みの出力（src/frontend/third-party-licenses.json） | 画面に含まれる依存（react・react-dom・zod）を含み、コピーレフトのライセンスを含まない |

## `tests/unit/tooling/federation-subscriptions.test.ts`

### 概要

農業情報基盤への QuantumLeap の購読の作成スクリプト（scripts/federation-subscriptions-lib.ts。ADR-0024）の単体テスト: 入力（環境変数・引数）の解析、購読の本文、既存の購読との照合。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-federation-subscriptions-001 | parseArgs | 引数がなければ、確認だけ（apply は false） |
| U-federation-subscriptions-002 | parseArgs | --apply で、作成する |
| U-federation-subscriptions-003 | parseArgs | 知らない引数は、エラー |
| U-federation-subscriptions-004 | parseSettings | 環境変数から、設定と接続先を読む（接続先の末尾の / は取り除く） |
| U-federation-subscriptions-005 | parseSettings | テナントと context の URL を省略すると、本システムの既定を使う |
| U-federation-subscriptions-006 | parseSettings | 〈…〉 が未設定なら、変数名を示すエラー |
| U-federation-subscriptions-007 | parseSettings | URL が不正なら、値を含まないエラー |
| U-federation-subscriptions-008 | parseSettings | テナント名が不正なら、エラー |
| U-federation-subscriptions-009 | buildSubscriptionBody | 型ごとに、QuantumLeap への購読の本文を作る |
| U-federation-subscriptions-010 | buildSubscriptionBody | watchedAttributes・attributes は、書かない（すべての属性を対象にする） |
| U-federation-subscriptions-011 | buildSubscriptionBody | 対象の型は、3 つ |
| U-federation-subscriptions-012 | planSubscriptions | 購読が 1 件もなければ、3 型とも作る |
| U-federation-subscriptions-013 | planSubscriptions | 型・通知先・テナント・context が同じなら、作らない |
| U-federation-subscriptions-014 | planSubscriptions | 型が展開された形（URI の末尾）でも、同じ型として扱う |
| U-federation-subscriptions-015 | planSubscriptions | 通知先が違えば、衝突として、違う項目の名前だけを示す（値は含めない） |
| U-federation-subscriptions-016 | planSubscriptions | テナント（fiware-service）が違えば、衝突 |
| U-federation-subscriptions-017 | planSubscriptions | context が違えば、衝突（配列に、設定の context が含まれていれば、同じ） |
| U-federation-subscriptions-018 | planSubscriptions | 応答に @context がなければ、context は、照合に含めない |
| U-federation-subscriptions-019 | planSubscriptions | 同じ型に、同じ購読と違う購読があれば、同じものを優先して、作らない |
| U-federation-subscriptions-020 | planSubscriptions | 配列でない応答・購読でない要素は、無視する（購読なしとして扱う） |
| U-federation-subscriptions-021 | isSubscriptionActive | 同じ購読が active なら true |
| U-federation-subscriptions-022 | isSubscriptionActive | active でない（paused・expired など）なら false |
| U-federation-subscriptions-023 | isSubscriptionActive | 購読がなければ false |
