/**
 * 顧客評価環境（サーバーレス構成）のスタック。
 *
 *   ブラウザ → CloudFront（独自サブドメイン + ACM の証明書。指定がなければ cloudfront.net）
 *                ├─ /*               → S3（画面の SPA。OAC でバケットを非公開にする）
 *                └─ /api/*・/health  → Lambda の関数の URL（API）
 *
 * - 画面と API を同じオリジンにする（CORS が不要。`/api/v1` の相対パスのまま動く）
 * - 関数の URL は、認証なし（NONE）にする。API の認証は、アプリ側（Cognito）で行う。
 *   CloudFront の OAC で関数の URL を保護すると、POST・PUT の本文のハッシュ計算が必要になり、画面の POST と合わないため
 * - SPA の深いパス（/viewpoints/xxx など）は、CloudFront Function で index.html へ書き換える。
 *   CloudFront のエラー応答（403・404 → index.html）は、API の 403・404 まで書き換えるため、使わない
 * - 評価環境は、いつでも削除・再作成できる（バケットは、削除時に中身ごと削除する。データは、まだ持たない）
 * - API は、バックエンド本体の Lambda（src/backend/runtime/lambda.ts。ADR-0009）。DynamoDB のテーブルと Cognito の
 *   ユーザープールは、別のスタック（data-stack.ts）にあり、ここから、環境変数と、最小権限の IAM で使う。
 *   EventBridge からのジョブの起動は、ADR-0011。
 */

import { join } from 'node:path';
import { ArnFormat, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { type ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { type IUserPool, type IUserPoolClient } from 'aws-cdk-lib/aws-cognito';
import { type ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Rule, RuleTargetInput, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction as LambdaFunctionTarget } from 'aws-cdk-lib/aws-events-targets';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function as CloudFrontFunction,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  HeadersFrameOption,
  HeadersReferrerPolicy,
  HttpVersion,
  OriginRequestPolicy,
  PriceClass,
  ResponseHeadersPolicy,
  SecurityPolicyProtocol,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront';
import { FunctionUrlOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import {
  Architecture,
  Function as LambdaFunction,
  FunctionUrlAuthType,
  type FunctionUrl,
  Runtime,
} from 'aws-cdk-lib/aws-lambda';
import { RetentionDays, LogGroup } from 'aws-cdk-lib/aws-logs';
import { AaaaRecord, ARecord, HostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import { BlockPublicAccess, Bucket, BucketEncryption, type IBucket } from 'aws-cdk-lib/aws-s3';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { BucketDeployment, CacheControl, Source } from 'aws-cdk-lib/aws-s3-deployment';
import { type Construct } from 'constructs';
import { DEMO_FEED_HTTP_TIMEOUT_SECONDS } from '../../src/backend/application/demo/demo-feed-schedule.ts';
import {
  DEFAULT_SCHEDULE,
  JOB_LAMBDA_TIMEOUT_SECONDS,
} from '../../src/backend/application/jobs/job-schedule.ts';
import {
  LOGIN_FAILURE_LIMIT,
  LOGIN_FAILURE_WINDOW_MINUTES,
  type LoginFailurePolicy,
} from '../../src/backend/infrastructure/common/auth-policy.ts';
import { ORIGIN_SECRET_HEADER } from '../../src/backend/presentation/origin-guard.ts';
import { DEFAULT_SITE_ENVIRONMENT, type SiteEnvironment } from './config.ts';
import { SOURCE_MAP_ENVIRONMENT, bundledLambdaCode } from './bundle-lambda.ts';
import { STATIC_CONTENT_SECURITY_POLICY } from './content-security-policy.ts';

/** ファイルの拡張子がないパス（SPA の画面のパス）を、index.html に書き換える。API のパスには、付けない。 */
export const SPA_REWRITE_CODE = `function handler(event) {
  var request = event.request;
  if (request.uri.indexOf('.') === -1) {
    request.uri = '/index.html';
  }
  return request;
}`;

/** API が使う、データのリソース（data-stack.ts の DataStack）。 */
export interface ApiDataResources {
  readonly observationsTable: ITable;
  readonly mainTable: ITable;
  readonly userPool: IUserPool;
  readonly userPoolClient: IUserPoolClient;
}

/** API の Lambda が、DynamoDB に使う操作（Scan は使わない。トランザクションは、各項目の操作の権限で足りる）。 */
export const DYNAMODB_ACTIONS = [
  'dynamodb:GetItem',
  'dynamodb:BatchGetItem',
  'dynamodb:Query',
  'dynamodb:PutItem',
  'dynamodb:UpdateItem',
  'dynamodb:DeleteItem',
  'dynamodb:BatchWriteItem',
  'dynamodb:ConditionCheckItem',
] as const;

/**
 * API の Lambda が、Cognito に使う管理の操作（ユーザープールに限る。ADR-0008）。`GetUser`・`GlobalSignOut` は、
 * アクセストークンで認可される API のため、IAM の権限は、不要。
 */
export const COGNITO_ACTIONS = [
  'cognito-idp:AdminInitiateAuth',
  'cognito-idp:AdminCreateUser',
  'cognito-idp:AdminSetUserPassword',
  'cognito-idp:AdminDeleteUser',
  'cognito-idp:AdminUserGlobalSignOut',
] as const;

/**
 * 秘密情報（接続先の認証情報・Web Push の秘密鍵。パラメータストアの SecureString）に使う操作（ADR-0016 の D-55）。
 * 環境ごとのパス（`/sfm/<環境>/`）の下だけ。API の Lambda（画面の登録・接続テスト）は、読み取りと書き込み。
 * ジョブの Lambda（取り込み・連携）は、読み取りだけ。
 * 設備の削除のジョブ（JB-05）は、設備ごとの認証情報（`file-server/equipment/` の下）だけ、削除できる（D-28）。API には、付けない。
 */
export const SSM_API_ACTIONS = ['ssm:GetParameter', 'ssm:PutParameter'] as const;
export const SSM_JOB_ACTIONS = ['ssm:GetParameter'] as const;
export const SSM_DELETE_ACTIONS = ['ssm:DeleteParameter'] as const;
/**
 * パラメータストアの暗号化（AWS の管理の鍵）に使う操作。パラメータストア経由（kms:ViaService）の利用に限る。
 * API は、復号と暗号化（書き込み）。ジョブは、復号だけ。
 */
export const KMS_SSM_API_ACTIONS = ['kms:Decrypt', 'kms:Encrypt', 'kms:GenerateDataKey'] as const;
export const KMS_SSM_JOB_ACTIONS = ['kms:Decrypt'] as const;

/** API の Lambda が、オリジンの秘密（Secrets Manager）に使う操作（読み取りのみ。この秘密だけ）。 */
export const ORIGIN_SECRET_READ_ACTION = 'secretsmanager:GetSecretValue';

/**
 * 利用者の IP を入れるヘッダーの名前（小文字。API の Lambda の `CLIENT_IP_HEADER`）。関数の URL は、`X-Forwarded-For` を、
 * 最初の 1 つ（クライアントが付けられる値）に切り詰めるため、段数（`TRUSTED_PROXY_HOPS`）では、利用者の IP を識別できない
 * （ADR-0010）。
 */
export const CLIENT_IP_HEADER = 'x-sfm-viewer-ip';

/**
 * API への、CloudFront の viewer-request の Function。利用者の IP を、専用のヘッダーに、**上書き**で入れる
 * （利用者が同名のヘッダーを付けても、無効。CloudFront は、ヘッダー名を小文字にして渡す）。
 */
export const VIEWER_IP_CODE = `function handler(event) {
  var request = event.request;
  request.headers['${CLIENT_IP_HEADER}'] = { value: event.viewer.ip };
  return request;
}`;

/**
 * API の関数の、同時実行数の上限の既定。公開の URL（認証なし）への呼び出しの急増による、費用の増加の上限になる
 * （上限を超えた呼び出しは、Lambda が拒否し、課金されない）。通常の利用は、同時 1 件未満の見込み（仮定。実測は未確認）。
 * 攻撃を受けている間は、正常な利用者の呼び出しも、拒否されうる（可用性と費用の交換。ADR-0013）。
 * アカウントの同時実行数の上限が小さいと、設定できない（operations.md）。
 */
export const API_DEFAULT_RESERVED_CONCURRENCY = 20;
/** デモ用の HTTP 配信の関数（認証なしの公開の URL。開発サイトのみ）の、同時実行数の上限。呼び出しは、取り込みの周期だけ。 */
export const DEMO_FEED_RESERVED_CONCURRENCY = 5;

export interface EvaluationStackProps extends StackProps {
  /** API が使う、データのリソース（DynamoDB・Cognito）。 */
  readonly data: ApiDataResources;
  /** ビルドした画面（`pnpm build` の出力。dist/frontend）のディレクトリ。 */
  readonly frontendAssetPath: string;
  /** 独自のサブドメイン（例: evaluation.example.com）。指定しなければ、cloudfront.net のドメインを使う。 */
  readonly domainName?: string;
  /** ドメインを管理している Route 53 のホストゾーン名（例: example.com）。domainName を指定するとき、必須。 */
  readonly hostedZoneName?: string;
  /** CloudFront 用の証明書（us-east-1）。domainName を指定するとき、必須。 */
  readonly certificate?: ICertificate;
  /**
   * 合成データを定期的に生成する Lambda（デモ）を作るか。既定は作る（開発サイト）。
   * 本番サイトは、作らない（実データを扱う環境に、合成データを入れない。ADR-0013）。
   * ファイルサーバーのモックの S3 のバケットは、どちらも作る（Lambda には、ローカルのディレクトリがなく、
   * 未設定だと、取り込みが失敗し続けるため。本番サイトは、空のまま。実サーバーのアダプタは）
   */
  readonly includeDemoFeed?: boolean;
  /**
   * 自前のファイルサーバーのバケット（独立したスタック〔file-server-stack.ts〕のもの。ADR-0027）。指定すると、API の Lambda が、
   * 画面から取り込み用のファイルを置く（バケットの `files/` の下への PutObject だけ。環境変数 HOSTED_FILE_SERVER_BUCKET）。
   * 指定しなければ、この機能は使えない（置こうとすると、503）。評価環境のスタックが、ファイルサーバーのスタックに依存する（逆は、ない）。
   */
  readonly hostedFileBucket?: IBucket;
  /**
   * 接続元ごとのログインの失敗の制限（API の Lambda の環境変数 LOGIN_FAILURE_LIMIT・LOGIN_FAILURE_WINDOW_MINUTES）。
   * 既定は、失敗 5 回 / 15 分（D-44）。一部だけを指定すると、残りは、既定の値。
   */
  readonly loginFailurePolicy?: Partial<LoginFailurePolicy>;
  /**
   * Web Push の実配信。指定すると、API・ジョブの Lambda が、プッシュサービスへ実際に送る（WEB_PUSH_DELIVERY=vapid）。
   * 公開鍵は、VAPID の公開鍵（公開の値）。連絡先は、アプリの https の URL。秘密鍵は、パラメータストア（SecretPort）に置く。
   * 指定しなければ、ダミー（購読も受け付けない）。
   */
  readonly webPush?: { readonly publicKey: string; readonly subject: string };
  /**
   * サイトの環境（development・production。既定は development）。秘密情報の、パラメータストアのパスの接頭辞
   * （`/sfm/<環境>/`）になる。環境ごとにパスを分け、開発サイトが、本番サイトの秘密情報を読めないようにする。
   */
  readonly siteEnvironment?: SiteEnvironment;
  /** API の関数の、同時実行数の上限。既定は、`API_DEFAULT_RESERVED_CONCURRENCY`。 */
  readonly apiReservedConcurrency?: number;
}

export class EvaluationStack extends Stack {
  /** 画面と API を公開する URL。 */
  readonly siteUrl: string;

  constructor(scope: Construct, id: string, props: EvaluationStackProps) {
    super(scope, id, props);
    const { domainName, hostedZoneName, certificate } = props;
    if (domainName !== undefined && (hostedZoneName === undefined || certificate === undefined)) {
      throw new Error(
        'domainName を指定するときは、hostedZoneName と certificate も指定してください',
      );
    }
    if (
      domainName !== undefined &&
      hostedZoneName !== undefined &&
      !domainName.endsWith(hostedZoneName)
    ) {
      throw new Error('domainName は、hostedZoneName のサブドメインにしてください');
    }

    const siteBucket = new Bucket(this, 'SiteBucket', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // API（バックエンド本体）。ログの保持期間を絞る（費用。NFR-1.5・NFR-6.3）。
    // メモリ・タイムアウトは、初期値（実測で調整する）: CPU はメモリに比例するため 1024 MB、
    // タイムアウトは、CloudFront のオリジンの応答の上限（30 秒）の内側
    const { data } = props;
    const credentialPathPrefix = `/sfm/${props.siteEnvironment ?? DEFAULT_SITE_ENVIRONMENT}/`;
    // API とジョブの Lambda が共有する、バックエンドの環境変数。秘密情報ではない（ID・テーブル名）。
    // 値は、データのスタックの出力から取る（リポジトリに ID を書かない）
    const backendEnvironment = {
      ...SOURCE_MAP_ENVIRONMENT,
      APP_MODE: 'production',
      PERSISTENCE: 'dynamodb',
      AUTH_PROVIDER: 'cognito',
      COGNITO_USER_POOL_ID: data.userPool.userPoolId,
      COGNITO_CLIENT_ID: data.userPoolClient.userPoolClientId,
      DYNAMODB_OBSERVATIONS_TABLE: data.observationsTable.tableName,
      DYNAMODB_MAIN_TABLE: data.mainTable.tableName,
      // 秘密情報の保管先（パラメータストア）と、環境ごとのパスの接頭辞。値は、パスの名前で、秘密情報ではない
      CREDENTIAL_STORE: 'ssm',
      CREDENTIAL_PATH_PREFIX: credentialPathPrefix,
      LOG_LEVEL: 'info',
      // 農業情報基盤との連携は、NGSI-LD のアダプタ（ADR-0024）。接続先・テナント・context は、画面（SC-11）で設定する。
      // 接続先が未設定のあいだは、連携は保留になる（モックのように、受け取ったことにしない）
      FEDERATION_MODE: 'ngsi-ld',
      // Web Push の実配信。公開鍵と連絡先（公開の値）。秘密鍵は、環境変数に持たず、パラメータストアから読む
      ...(props.webPush === undefined
        ? {}
        : {
            WEB_PUSH_DELIVERY: 'vapid',
            WEB_PUSH_PUBLIC_KEY: props.webPush.publicKey,
            WEB_PUSH_SUBJECT: props.webPush.subject,
          }),
    };
    // 最小権限: 2 つのテーブル（インデックスを含む）への、必要な操作だけ
    const dataTablesPolicy = (): PolicyStatement =>
      new PolicyStatement({
        actions: [...DYNAMODB_ACTIONS],
        resources: [data.observationsTable, data.mainTable].flatMap((table) => [
          table.tableArn,
          `${table.tableArn}/index/*`,
        ]),
      });
    // 秘密情報（パラメータストア）: 環境のパスの下だけ。暗号化の鍵（AWS の管理の鍵）は、パラメータストア経由の利用に限る
    const credentialParametersArn = this.formatArn({
      service: 'ssm',
      resource: 'parameter',
      resourceName: `${credentialPathPrefix.slice(1)}*`,
      arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });
    const credentialPolicies = (
      ssmActions: readonly string[],
      kmsActions: readonly string[],
    ): PolicyStatement[] => [
      new PolicyStatement({ actions: [...ssmActions], resources: [credentialParametersArn] }),
      new PolicyStatement({
        actions: [...kmsActions],
        resources: [
          this.formatArn({
            service: 'kms',
            resource: 'key',
            resourceName: '*',
            arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
          }),
        ],
        conditions: { StringEquals: { 'kms:ViaService': `ssm.${this.region}.amazonaws.com` } },
      }),
    ];
    // 関数の URL の直接の呼び出しの防止（ADR-0010）: CloudFront が、オリジンへの呼び出しに、秘密のヘッダーを付け、
    // API の Lambda が、値を検証する（一致しない呼び出しは、403）。値は、Secrets Manager に、自動生成する（英数字 64 文字。
    // リポジトリ・テンプレートには、書かない。デプロイのときに、動的な参照で、CloudFront の設定と Lambda の環境変数に、同じ値が入る）。
    // 名前は、固定しない（スタックを作り直しても、削除待ちの名前と衝突しない）。スタックの削除で、一緒に消す
    const originSecret = new Secret(this, 'OriginSecret', {
      description:
        'CloudFront が、API のオリジンへの呼び出しに付ける秘密のヘッダーの値（直接の呼び出しの防止）',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const originSecretValue = originSecret.secretValue.unsafeUnwrap();
    const apiFunction = new LambdaFunction(this, 'ApiFunction', {
      code: bundledLambdaCode(join(import.meta.dirname, '../../src/backend/runtime/lambda.ts')),
      handler: 'index.handler',
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 1024,
      timeout: Duration.seconds(29),
      // 関数の URL は、認証なしの公開の URL。呼び出しの急増による費用の増加の上限（上限を超えた呼び出しは、課金されない）
      reservedConcurrentExecutions:
        props.apiReservedConcurrency ?? API_DEFAULT_RESERVED_CONCURRENCY,
      // 手動入力の保存・削除の応答の前に、評価を再計算しない（定期の評価 JB-02 が更新する。ADR-0014）
      environment: {
        ...backendEnvironment,
        CLIENT_IP_HEADER,
        // 秘密のヘッダーの検証（API の Lambda だけ。ジョブ・デモの Lambda には、関数の URL がない）。値は、持たない。秘密の ARN だけを渡し、
        // Lambda が、コールドスタートで、Secrets Manager から読む（秘密の値を、Lambda の設定に持たない）
        ORIGIN_VERIFY_ARN: originSecret.secretArn,
        ...(props.hostedFileBucket === undefined
          ? {}
          : { HOSTED_FILE_SERVER_BUCKET: props.hostedFileBucket.bucketName }),
        EVALUATION_ON_WRITE: 'deferred',
        // ログインを受けるのは、API だけ（ジョブの Lambda には、持たない）。値は、IaC のデプロイで決める（コードの変更は、要らない）
        LOGIN_FAILURE_LIMIT: String(props.loginFailurePolicy?.limit ?? LOGIN_FAILURE_LIMIT),
        LOGIN_FAILURE_WINDOW_MINUTES: String(
          props.loginFailurePolicy?.windowMinutes ?? LOGIN_FAILURE_WINDOW_MINUTES,
        ),
      },
      logGroup: new LogGroup(this, 'ApiLogGroup', {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });
    // 秘密の読み取り: この秘密の GetSecretValue だけ（API の Lambda だけ）
    apiFunction.addToRolePolicy(
      new PolicyStatement({
        actions: [ORIGIN_SECRET_READ_ACTION],
        resources: [originSecret.secretArn],
      }),
    );
    // Cognito は、ユーザープールに限る
    apiFunction.addToRolePolicy(dataTablesPolicy());
    for (const statement of credentialPolicies(SSM_API_ACTIONS, KMS_SSM_API_ACTIONS)) {
      apiFunction.addToRolePolicy(statement);
    }
    // 画面から置くファイルの保管先: ファイルサーバーのバケットの `files/` の下への書き込みだけ（読み取り・削除・一覧は、付けない）
    if (props.hostedFileBucket !== undefined) {
      apiFunction.addToRolePolicy(
        new PolicyStatement({
          actions: ['s3:PutObject'],
          resources: [props.hostedFileBucket.arnForObjects('files/*')],
        }),
      );
    }
    apiFunction.addToRolePolicy(
      new PolicyStatement({
        actions: [...COGNITO_ACTIONS],
        resources: [data.userPool.userPoolArn],
      }),
    );
    const apiUrl = apiFunction.addFunctionUrl({ authType: FunctionUrlAuthType.NONE });

    // ジョブ（JB-01〜JB-05）の Lambda（ADR-0011）。EventBridge の 5 つのルールが、入力 { jobId } で起動する。
    // 認証は使わないため、Cognito の IAM は付けない。同じジョブの重複（前回の実行が終わる前の次の起動）は、
    // DynamoDB のリース式ロックで防ぐ。Lambda の自動の再試行は、しない（失敗は、次の周期で、再び実行される。二重の配信を避ける）
    const jobFunction = new LambdaFunction(this, 'JobFunction', {
      code: bundledLambdaCode(join(import.meta.dirname, '../../src/backend/runtime/job-lambda.ts')),
      handler: 'index.handler',
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 1024,
      timeout: Duration.seconds(JOB_LAMBDA_TIMEOUT_SECONDS),
      environment: backendEnvironment,
      logGroup: new LogGroup(this, 'JobLogGroup', {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      retryAttempts: 0,
    });
    jobFunction.addToRolePolicy(dataTablesPolicy());
    for (const statement of credentialPolicies(SSM_JOB_ACTIONS, KMS_SSM_JOB_ACTIONS)) {
      jobFunction.addToRolePolicy(statement);
    }
    // 設備の削除（JB-05）で、設備ごとの認証情報だけを削除する（連携先・Web Push などの秘密情報は、削除できない。D-28）
    jobFunction.addToRolePolicy(
      new PolicyStatement({
        actions: [...SSM_DELETE_ACTIONS],
        resources: [
          this.formatArn({
            service: 'ssm',
            resource: 'parameter',
            resourceName: `${credentialPathPrefix.slice(1)}file-server/equipment/*`,
            arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
          }),
        ],
      }),
    );
    for (const plan of DEFAULT_SCHEDULE) {
      new Rule(this, `Schedule${plan.jobId.replace('-', '')}`, {
        description: `ジョブ ${plan.jobId} を ${String(plan.intervalMinutes)} 分ごとに起動する`,
        schedule: Schedule.rate(Duration.minutes(plan.intervalMinutes)),
        targets: [
          new LambdaFunctionTarget(jobFunction, {
            event: RuleTargetInput.fromObject({ jobId: plan.jobId }),
            // 配信の再試行もしない。起動の時刻から 1 分を過ぎたイベントは、捨てる（次の周期が、すぐ来る）
            retryAttempts: 0,
            maxEventAge: Duration.minutes(1),
          }),
        ],
      });
    }

    // ジョブの Lambda の失敗（Errors）と、起動の拒否（Throttles）のアラーム（各 1 件）。通知（SNS）は付けない（コンソールで状態を見る）。
    // 5 分の合計が 1 以上で ALARM。データのない期間（ジョブが動かない・失敗がない）は、正常として扱う
    for (const [id, metric, description] of [
      [
        'JobErrorsAlarm',
        jobFunction.metricErrors({ period: Duration.minutes(5) }),
        'ジョブの Lambda が、失敗した（例外・時間切れ）',
      ],
      [
        'JobThrottlesAlarm',
        jobFunction.metricThrottles({ period: Duration.minutes(5) }),
        'ジョブの Lambda が、同時実行の上限で、起動を拒否された',
      ],
    ] as const) {
      new Alarm(this, id, {
        metric,
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: TreatMissingData.NOT_BREACHING,
        alarmDescription: description,
      });
    }

    // デモ用の HTTP ファイル配信（Function URL）。開発サイトだけ。本番サイトは、作らない（ADR-0013・ADR-0025）
    const demoFeedUrl = props.includeDemoFeed === false ? undefined : this.createDemoFeedHttp();

    const spaRewrite = new CloudFrontFunction(this, 'SpaRewrite', {
      code: FunctionCode.fromInline(SPA_REWRITE_CODE),
      runtime: FunctionRuntime.JS_2_0,
    });
    const viewerIp = new CloudFrontFunction(this, 'ViewerIp', {
      code: FunctionCode.fromInline(VIEWER_IP_CODE),
      runtime: FunctionRuntime.JS_2_0,
    });
    const apiBehavior = {
      origin: new FunctionUrlOrigin(apiUrl, {
        customHeaders: { [ORIGIN_SECRET_HEADER]: originSecretValue },
      }),
      functionAssociations: [{ function: viewerIp, eventType: FunctionEventType.VIEWER_REQUEST }],
      viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: AllowedMethods.ALLOW_ALL,
      cachePolicy: CachePolicy.CACHING_DISABLED,
      // Authorization ヘッダー・クエリを、オリジンへ渡す（Host は、関数の URL のものを使う）
      originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
    };
    // 画面（静的ファイル）の応答ヘッダー。マネージドポリシー SECURITY_HEADERS と同じヘッダーに、CSP（frame-ancestors を含む）を加え、
    // X-Frame-Options を DENY にする（埋め込みを許さない）。API（/api/*・/health）は、これまでのマネージドポリシーのまま
    // （API の応答の CSP は、バックエンドが付ける）
    const staticHeadersPolicy = new ResponseHeadersPolicy(this, 'StaticHeadersPolicy', {
      comment: '画面の配信: SECURITY_HEADERS と同じヘッダー + CSP・X-Frame-Options DENY',
      securityHeadersBehavior: {
        contentSecurityPolicy: {
          contentSecurityPolicy: STATIC_CONTENT_SECURITY_POLICY,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(365),
          includeSubdomains: false,
          preload: false,
          override: true,
        },
        // 非推奨のヘッダー。有効にすると、かえって脆弱性になりうるため、無効（0）にする（CSP で守る）
        xssProtection: { protection: false, override: true },
      },
    });
    const distribution = new Distribution(this, 'Distribution', {
      comment: 'smart-farm-monitoring evaluation environment',
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: staticHeadersPolicy,
        functionAssociations: [
          { function: spaRewrite, eventType: FunctionEventType.VIEWER_REQUEST },
        ],
      },
      additionalBehaviors: { '/api/*': apiBehavior, '/health': apiBehavior },
      httpVersion: HttpVersion.HTTP2_AND_3,
      priceClass: PriceClass.PRICE_CLASS_200,
      ...(domainName === undefined || certificate === undefined
        ? {}
        : {
            domainNames: [domainName],
            certificate,
            // 独自の証明書があるときだけ、最低の TLS のバージョンを指定できる（cloudfront.net の証明書は、AWS の既定で固定）
            minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2021,
          }),
    });

    // 画面のファイルを配置し、CloudFront のキャッシュを無効化する（デプロイのたびに、最新の画面になる）。
    // 配置の補助の Lambda のログも、保持期間を絞り、スタックを消すと一緒に消す（CDK の既定は 731 日・残る）。
    // ブラウザのキャッシュの指定（Cache-Control）のため、2 つに分けて配置する:
    // - assets/（ファイル名にハッシュがある。内容が変わればファイル名も変わる）: 長期のキャッシュ（immutable）
    // - それ以外（index.html・sw.js・manifest）: 毎回、更新を確認する（no-cache。ETag で、変わっていなければ 304）。
    //   古い index.html を使い続けて、デプロイで削除された古い部品を取得しにいく（画面が開かない）ことを防ぐ
    // どちらも、prune（配置元にないファイルの削除）を使う。include・exclude で、互いのファイルを、削除しない範囲にする
    const siteLogGroup = new LogGroup(this, 'SiteDeploymentLogGroup', {
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const assetsDeployment = new BucketDeployment(this, 'SiteAssetsDeployment', {
      sources: [Source.asset(props.frontendAssetPath)],
      destinationBucket: siteBucket,
      exclude: ['*'],
      include: ['assets/*'],
      cacheControl: [CacheControl.fromString('public, max-age=31536000, immutable')],
      prune: true,
      logGroup: siteLogGroup,
    });
    const siteDeployment = new BucketDeployment(this, 'SiteDeployment', {
      sources: [Source.asset(props.frontendAssetPath)],
      destinationBucket: siteBucket,
      exclude: ['assets/*'],
      cacheControl: [CacheControl.noCache()],
      distribution,
      distributionPaths: ['/*'],
      prune: true,
      logGroup: siteLogGroup,
    });
    // 新しい index.html は、新しい assets/ を配置したあとに、公開する（部品がない時間を作らない）
    siteDeployment.node.addDependency(assetsDeployment);

    if (domainName !== undefined && hostedZoneName !== undefined) {
      const zone = HostedZone.fromLookup(this, 'HostedZone', { domainName: hostedZoneName });
      const target = RecordTarget.fromAlias(new CloudFrontTarget(distribution));
      new ARecord(this, 'AliasRecord', { zone, recordName: domainName, target });
      new AaaaRecord(this, 'AliasRecordIpv6', { zone, recordName: domainName, target });
    }

    this.siteUrl = `https://${domainName ?? distribution.distributionDomainName}`;
    new CfnOutput(this, 'SiteUrl', { value: this.siteUrl, description: '評価環境の URL' });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new CfnOutput(this, 'ApiFunctionName', { value: apiFunction.functionName });
    new CfnOutput(this, 'JobFunctionName', { value: jobFunction.functionName });
    if (demoFeedUrl !== undefined) {
      new CfnOutput(this, 'DemoFeedUrl', {
        value: demoFeedUrl.url,
        description:
          'デモ用の HTTP ファイル配信の URL（合成データだけ。認証なし。pnpm demo-data use-http-feed --url に指定する。ADR-0025）',
      });
    }
  }

  /**
   * デモ用の HTTP ファイル配信の Lambda と、Function URL（ADR-0025）。取り込み（JB-01）の HTTP アダプタが、設備ごとの
   * `sourceFilePath` に `HEAD`・`GET` する先。リクエストごとに、現在の時刻から、合成データのファイルを作って返す。
   * **権限は付けない**: S3・DynamoDB・Cognito・秘密情報を、使わない（実行ロールの基本の権限〔ログの出力〕だけ）。返すのは、合成データだけ。
   * Function URL は、認証なし（公開の URL）。取り込みの接続先は、公開の FQDN が必要なため（HTTP_FILE_SOURCE_ALLOW_PRIVATE は、
   * 本番の組み立てでは、無効）。呼び出しの量は、取り込みの周期（15 分ごと・設備ごとに HEAD・GET）だけ。
   */
  private createDemoFeedHttp(): FunctionUrl {
    const demoFeedHttpFunction = new LambdaFunction(this, 'DemoFeedHttpFunction', {
      code: bundledLambdaCode(
        join(import.meta.dirname, '../../src/backend/runtime/demo-feed-http-lambda.ts'),
      ),
      handler: 'index.handler',
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(DEMO_FEED_HTTP_TIMEOUT_SECONDS),
      // 認証なしの公開の URL。呼び出しの急増による費用の増加の上限
      reservedConcurrentExecutions: DEMO_FEED_RESERVED_CONCURRENCY,
      environment: { ...SOURCE_MAP_ENVIRONMENT },
      logGroup: new LogGroup(this, 'DemoFeedHttpLogGroup', {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });
    return demoFeedHttpFunction.addFunctionUrl({ authType: FunctionUrlAuthType.NONE });
  }
}
