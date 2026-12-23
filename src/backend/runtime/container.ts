/**
 * 組み立て（コンポジションルート）。設定に応じて、ポートの実装（アダプタ）を選び、サービスを組み立てる。
 * 本番（production）は、DynamoDB の Repository・Cognito の認証を使う（設定で必須。ADR-0009）。ファイルサーバー・農業情報基盤・
 * Web Push は、評価環境では、モックのまま（農業情報基盤は NGSI-LD のアダプタ。ファイルサーバーは HTTP。ADR-0025）。
 * ローカル（local）・テスト（test）では、メモリ／ファイルの Repository、ファイルサーバーと農業情報基盤の
 * モック、Web Push のダミー、アプリ内の認証、操作できる時計を使う（AWS なしで E2E・負荷テストを動かす）。
 */

import { randomBytes } from 'node:crypto';
import { createAccessPolicy, type AccessPolicy } from '../application/auth/access-policy.ts';
import { createAuthService, type AuthService } from '../application/auth/auth-service.ts';
import { createNotificationRecipients } from '../application/access/notification-recipients.ts';
import { createUserService, type UserService } from '../application/auth/user-service.ts';
import {
  createFacilityAccessService,
  type FacilityAccessService,
} from '../application/access/facility-access-service.ts';
import {
  createFacilityScopeService,
  type FacilityScopeService,
} from '../application/access/facility-scope.ts';
import { createAuditService, type AuditService } from '../application/audit/audit-service.ts';
import {
  createManualEntryService,
  type ManualEntryService,
} from '../application/manual-entry/manual-entry-service.ts';
import {
  createCriteriaAdminService,
  type CriteriaAdminService,
} from '../application/evaluation/criteria-admin-service.ts';
import {
  createCriteriaPreviewService,
  type CriteriaPreviewService,
} from '../application/evaluation/criteria-preview-service.ts';
import {
  createIngestionAdminService,
  type IngestionAdminService,
} from '../application/ingestion/ingestion-admin-service.ts';
import {
  createPushSubscriptionService,
  type PushSubscriptionService,
} from '../application/notification/push-subscription-service.ts';
import { createCriteriaService } from '../application/evaluation/criteria-service.ts';
import {
  createEvaluationService,
  type EvaluationService,
} from '../application/evaluation/evaluation-service.ts';
import {
  createEquipmentDeletionService,
  type EquipmentDeletionService,
} from '../application/equipment/equipment-deletion-service.ts';
import {
  createEquipmentService,
  type EquipmentService,
} from '../application/equipment/equipment-service.ts';
import {
  createStatusCodeService,
  type StatusCodeService,
} from '../application/equipment/status-code-service.ts';
import {
  createFederationService,
  type FederationService,
} from '../application/federation/federation-service.ts';
import {
  createFacilityLogService,
  type FacilityLogService,
} from '../application/ingestion/facility-log-service.ts';
import {
  createIngestionSettings,
  type IngestionSettings,
} from '../application/ingestion/ingestion-settings.ts';
import {
  createIngestionService,
  type IngestionService,
} from '../application/ingestion/ingestion-service.ts';
import { createJobRunner, type JobRunner } from '../application/jobs/job-runner.ts';
import {
  DEFAULT_SCHEDULE,
  createScheduler,
  type Scheduler,
} from '../application/jobs/scheduler.ts';
import {
  createNotificationService,
  type NotificationService,
} from '../application/notification/notification-service.ts';
import { errorLogFields } from '../application/error-fields.ts';
import type { ClockPort } from '../application/ports/clock-port.ts';
import type { IdGeneratorPort } from '../application/ports/id-generator-port.ts';
import type { Logger } from '../application/ports/logger-port.ts';
import type { Repositories } from '../application/ports/repositories.ts';
import { createDashboardQuery, type DashboardQuery } from '../application/query/dashboard-query.ts';
import {
  createObservationQuery,
  type ObservationQuery,
} from '../application/query/observation-query.ts';
import { createViewpointQuery, type ViewpointQuery } from '../application/query/viewpoint-query.ts';
import { seedInitialStatusCodes } from '../application/seed/initial-data.ts';
import type { SeedMode } from '../application/seed/seed-modes.ts';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '../application/settings.ts';
import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { S3Client } from '@aws-sdk/client-s3';
import { SSMClient } from '@aws-sdk/client-ssm';
import { createCognitoIdentity } from '../infrastructure/cognito/cognito-identity.ts';
import { createDocumentClient } from '../infrastructure/dynamodb/client.ts';
import { createDynamoRepositories } from '../infrastructure/dynamodb/dynamodb-repositories.ts';
import { createJobLock } from '../infrastructure/dynamodb/job-lock.ts';
import type { LoginFailurePolicy } from '../infrastructure/common/auth-policy.ts';
import { deriveKey } from '../infrastructure/common/derive-key.ts';
import { createLoginThrottle } from '../infrastructure/dynamodb/login-throttle.ts';
import { createTables } from '../infrastructure/dynamodb/table-admin.ts';
import { createDefaultFormatProfileRegistry } from '../infrastructure/format-profiles/declarative-profile.ts';
import {
  createControllableClock,
  createSystemClock,
  type ControllableClock,
} from '../infrastructure/local/clocks.ts';
import { createDummyWebPush } from '../infrastructure/local/dummy-web-push.ts';
import { createFaultController } from '../infrastructure/local/faults.ts';
import { createUuidGenerator } from '../infrastructure/local/ids.ts';
import { ensureInitialUser } from '../infrastructure/local/initial-user.ts';
import { createInMemoryJobLock } from '../infrastructure/local/in-memory-job-lock.ts';
import { createInMemoryLoginThrottle } from '../infrastructure/local/in-memory-login-throttle.ts';
import { createLocalAuth } from '../infrastructure/local/local-auth.ts';
import { createLocalCredentials } from '../infrastructure/local/local-credentials.ts';
import { createLocalRepositories } from '../infrastructure/local/local-repositories.ts';
import type { LocalStore } from '../infrastructure/local/local-store.ts';
import { hashPassword } from '../infrastructure/local/password-hasher.ts';
import { isBlockedConnectionHost } from '../infrastructure/http/address-guard.ts';
import { readHttpFile, statHttpFile } from '../infrastructure/http/http-file-reader.ts';
import { probeHttpFile } from '../infrastructure/http/http-probe.ts';
import {
  createEquipmentConnections,
  type EquipmentConnections,
} from '../application/ingestion/equipment-connections.ts';
import { createRoutingFileSource } from '../application/ingestion/routing-file-source.ts';
import { createMemorySecretPort } from '../infrastructure/local/env-secret.ts';
import { createSsmSecretPort, type SsmCommandSender } from '../infrastructure/ssm/ssm-secret.ts';
import { createS3HostedFileStore } from '../infrastructure/s3/s3-hosted-file-store.ts';
import { createMemoryHostedFileStore } from '../infrastructure/local/memory-hosted-file-store.ts';
import type { HostedFileStorePort } from '../application/ports/hosted-file-store-port.ts';
import { createLibrarySender } from '../infrastructure/web-push/library-sender.ts';
import {
  createWebPushNotifier,
  type WebPushSender,
} from '../infrastructure/web-push/web-push-notifier.ts';
import type { NotifierPort } from '../application/ports/notifier-port.ts';
import type { SecretPort } from '../application/ports/secret-port.ts';
import { createMockFederation } from '../infrastructure/local/mock-federation.ts';
import { createNgsiLdFederation, probeNgsiLd } from '../infrastructure/http/ngsi-ld-federation.ts';
import {
  createFederationAdminService,
  type FederationAdminService,
} from '../application/federation/federation-admin-service.ts';
import {
  createHttpNgsiLdTransport,
  type NgsiLdTransport,
} from '../infrastructure/http/ngsi-ld-http-transport.ts';
import { createFederationConnectionStore } from '../application/federation/federation-connection-store.ts';
import type { FederationPort } from '../application/ports/federation-port.ts';
import {
  DEMO_ROBOT_ID,
  DEMO_SENSOR_ID,
  buildDemoEquipment,
  generateAutoObservations,
  generateManualObservations,
} from '../infrastructure/local/synthetic-data.ts';
import { createJsonLogger, STDOUT_SINK } from '../infrastructure/logging/json-logger.ts';
import type { DevApiDeps } from '../presentation/api-deps.ts';
import { MS_PER_DAY, MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { AppConfig, CognitoConfig, DynamoDbConfig } from './config.ts';
import type { AuthPort } from '../application/ports/auth-port.ts';
import type { CredentialPort } from '../application/ports/credential-port.ts';
import type { JobLockPort } from '../application/ports/job-lock-port.ts';
import type { LoginThrottlePort } from '../application/ports/login-throttle-port.ts';

const DEMO_SEED = 20_261_009;
/** デモの温度の基準（℃）。環境適応性が「注意」になり、通知の例が得られる。 */
const DEMO_TEMPERATURE_BASE_CELSIUS = 26;

export interface Container {
  readonly config: AppConfig;
  readonly logger: Logger;
  readonly clock: ClockPort;
  readonly repositories: Repositories;
  /** 資格情報（パスワード）の管理。最初のユーザーを作るコマンドが使う。 */
  readonly credentials: CredentialPort;
  readonly policy: AccessPolicy;
  readonly authService: AuthService;
  readonly equipmentService: EquipmentService;
  readonly equipmentDeletionService: EquipmentDeletionService;
  readonly statusCodeService: StatusCodeService;
  readonly auditService: AuditService;
  readonly manualEntryService: ManualEntryService;
  readonly criteriaAdminService: CriteriaAdminService;
  readonly criteriaPreviewService: CriteriaPreviewService;
  readonly userService: UserService;
  readonly facilityAccessService: FacilityAccessService;
  readonly facilityScope: FacilityScopeService;
  readonly ingestionAdminService: IngestionAdminService;
  /** 連携先の設定（SC-11）。 */
  readonly federationAdminService: FederationAdminService;
  readonly facilityLogService: FacilityLogService;
  readonly pushSubscriptionService: PushSubscriptionService;
  readonly dashboardQuery: DashboardQuery;
  readonly viewpointQuery: ViewpointQuery;
  readonly observationQuery: ObservationQuery;
  readonly notificationService: NotificationService;
  readonly evaluationService: EvaluationService;
  readonly ingestionService: IngestionService;
  /** 農業情報基盤との連携（連携キューへの追加・送信）。 */
  readonly federationService: FederationService;
  readonly ingestionSettings: IngestionSettings;
  /** 設備ごとのファイルサーバーの接続（ADR-0026）。 */
  readonly equipmentConnections: EquipmentConnections;
  readonly jobRunner: JobRunner;
  /** ジョブの排他（EventBridge からの起動。ジョブの Lambda が使う）。 */
  readonly jobLock: JobLockPort;
  /** 秘密情報の保管先（接続先の認証情報・Web Push の秘密鍵。値は、ログ・画面・履歴に出さない）。 */
  readonly secrets: SecretPort;
  /** 画面から置く、取り込み用のファイルの保管先（ADR-0027）。本番で、バケットが未設定のときは、undefined（機能なし）。 */
  readonly hostedFileStore: HostedFileStorePort | undefined;
  readonly scheduler: Scheduler;
  /** 開発用の操作（時計・モック・リセット）。環境変数 DEV_API_ENABLED で明示した場合だけ有効（既定・本番では undefined）。 */
  readonly dev: DevApiDeps | undefined;
  /** 信頼するプロキシの段数（接続元の識別）。 */
  readonly trustedProxyHops: number;
  /** 利用者の IP が入っているヘッダーの名前（接続元の識別）。 */
  readonly clientIpHeader: string | undefined;
  /** CloudFront が付ける秘密のヘッダーの値（関数の URL の直接の呼び出しの拒否。未指定は検証しない）。 */
  readonly originVerifySecret: string | undefined;
  /** 初期データ・最初のユーザー・（指定なら）デモデータを用意する。起動時に1度呼ぶ。 */
  initialize(): Promise<void>;
  /** 未保存のデータを書き出し、スケジューラを止める。 */
  close(): void;
}

export interface ContainerOverrides {
  readonly logger?: Logger;
  readonly clock?: ControllableClock;
  readonly ids?: IdGeneratorPort;
  readonly settings?: Partial<AppSettings>;
  /** Cognito のクライアント（テストで、偽のクライアントに差し替える）。 */
  readonly cognitoClient?: Pick<CognitoIdentityProviderClient, 'send'>;
  /** パラメータストアのクライアント（テストで、偽のクライアントに差し替える）。 */
  readonly ssmClient?: SsmCommandSender;
  /** Web Push の送信の関数（テストで、偽物に差し替える。WEB_PUSH_DELIVERY=vapid のとき使う）。 */
  readonly webPushSender?: WebPushSender;
  /** 農業情報基盤への送信（テストで、偽物に差し替える。FEDERATION_MODE=ngsi-ld のとき使う）。 */
  readonly federationTransport?: NgsiLdTransport;
  /** 画面から置くファイルの保管先（テストで、差し替える。null は、保管先が設定されていない状態）。 */
  readonly hostedFileStore?: HostedFileStorePort | null;
}

/** 設定の既定値に、環境変数の設定と、テストの上書きを重ねる。 */
function buildSettings(config: AppConfig, overrides: ContainerOverrides): AppSettings {
  return {
    ...DEFAULT_APP_SETTINGS,
    federation: { ...DEFAULT_APP_SETTINGS.federation, expiryDays: config.federationExpiryDays },
    defaultIngestionIntervalMinutes: config.defaultIngestionIntervalMinutes,
    staleAfterIntervals: config.staleAfterIntervals,
    ingestion: {
      ...DEFAULT_APP_SETTINGS.ingestion,
      retryBaseDelayMs: config.ingestionRetryBaseDelayMs,
      stopNotificationEnabled: config.ingestionStopNotificationEnabled,
      notifyFileFailures: config.ingestionFileFailureNotificationEnabled,
      futureToleranceMinutes: config.ingestionFutureToleranceMinutes,
      stopAfterIntervals: config.staleAfterIntervals,
    },
    ...overrides.settings,
  };
}

/** DynamoDB Local など、別の接続先（ローカルの開発用）に使う、明らかにダミーの認証情報。 */
const LOCAL_DYNAMODB_CREDENTIALS = {
  accessKeyId: 'localdummykey',
  secretAccessKey: 'localdummysecret',
};
const LOCAL_DYNAMODB_REGION = 'ap-northeast-1';

/** データの保持（Repository）。メモリ・ファイルは、ローカルの実装。store は、ローカルの実装だけが持つ。 */
interface Storage {
  readonly repositories: Repositories;
  readonly store: LocalStore | undefined;
  /** 使う前の準備（DynamoDB Local のテーブルの作成など）。 */
  readonly prepare: () => Promise<void>;
  /** ログインの試行回数の制限。複数の実行環境で共有する必要がある DynamoDB は、DynamoDB に持つ。 */
  readonly loginThrottle: LoginThrottlePort;
  /** ジョブの排他（リース式ロック）。複数の実行環境が、同じジョブを起動しうる DynamoDB は、DynamoDB に持つ。 */
  readonly jobLock: JobLockPort;
}

/**
 * DynamoDB の接続のオプション。別の接続先（DynamoDB Local）のときだけ、ダミーの認証情報を使う。
 * AWS では、実行ロール（手元のコマンドでは、プロファイル）の認証情報。デモデータのコマンド（demo-data-cli.ts）も使う。
 */
export function dynamoClientOptions(dynamodb: DynamoDbConfig) {
  return {
    region:
      dynamodb.region ?? (dynamodb.endpoint === undefined ? undefined : LOCAL_DYNAMODB_REGION),
    endpoint: dynamodb.endpoint,
    credentials: dynamodb.endpoint === undefined ? undefined : LOCAL_DYNAMODB_CREDENTIALS,
  };
}

/** ログインの試行回数の制限の、接続元のハッシュの鍵に使う、用途のラベル（鍵の導出。ADR-0008）。 */
const LOGIN_THROTTLE_KEY_LABEL = 'smart-farm/login-throttle/client-hash/v1';

/**
 * 接続元のハッシュの鍵。オリジンの秘密（API の Lambda が、Secrets Manager から読む。lambda.ts）から、用途のラベルで導く
 * （複数の Lambda の実行環境で、同じ鍵になり、制限を共有する）。
 * 秘密がないとき（ローカル・テスト）は、プロセスごとのランダムな鍵（メモリだけ）にする。この鍵は、複数のプロセスで食い違う
 * ため、AWS の API の Lambda では、使わない（秘密の読み込みは、本番で必須。IaC は、非本番でも、設定する）。
 */
function loginThrottleHashKey(originVerifySecret: string | undefined): Buffer {
  return originVerifySecret === undefined
    ? randomBytes(32)
    : deriveKey(originVerifySecret, LOGIN_THROTTLE_KEY_LABEL);
}

function buildDynamoStorage(
  dynamodb: DynamoDbConfig,
  clock: ClockPort,
  loginFailurePolicy: LoginFailurePolicy,
  originVerifySecret: string | undefined,
): Storage {
  const options = dynamoClientOptions(dynamodb);
  const tables = { observations: dynamodb.observationsTable, main: dynamodb.mainTable };
  const client = createDocumentClient(options);
  return {
    repositories: createDynamoRepositories({ client, tables }),
    loginThrottle: createLoginThrottle(
      { client, tables },
      clock,
      loginThrottleHashKey(originVerifySecret),
      loginFailurePolicy,
    ),
    jobLock: createJobLock({ client, tables }, clock),
    store: undefined,
    // AWS のテーブルは、IaC で作る。ローカルの接続先のときだけ、作る（すでにあれば、そのまま使う）
    prepare: () =>
      dynamodb.endpoint === undefined ? Promise.resolve() : createTables(options, tables),
  };
}

function buildLocalStorage(config: AppConfig, logger: Logger, clock: ClockPort): Storage {
  // 時計を渡し、ログ類の期限切れ（90 日）を、DynamoDB の TTL と同じく、消す
  const { repositories, store } = createLocalRepositories(
    config.persistence === 'file'
      ? {
          clock,
          filePath: config.dataFile,
          onFlushError: (error) => {
            logger.error('データファイルの書き込みに失敗しました。再び書き込みます', {
              ...errorLogFields(error),
            });
          },
        }
      : { clock },
  );
  store.load();
  return {
    repositories,
    store,
    prepare: () => Promise.resolve(),
    loginThrottle: createInMemoryLoginThrottle(clock, config.loginFailurePolicy),
    jobLock: createInMemoryJobLock(clock),
  };
}

/** 認証（誰か）と、資格情報（パスワード）の管理。ローカルは、アプリ内の認証、Cognito は、Amazon Cognito（ADR-0008）。 */
interface Identity {
  readonly auth: AuthPort;
  readonly credentials: CredentialPort;
}

function buildCognitoIdentity(
  cognito: CognitoConfig,
  storage: Storage,
  clock: ClockPort,
  overrides: ContainerOverrides,
  loginFailurePolicy: LoginFailurePolicy,
): Identity {
  return createCognitoIdentity({
    client:
      overrides.cognitoClient ??
      new CognitoIdentityProviderClient(
        cognito.region === undefined ? {} : { region: cognito.region },
      ),
    userPoolId: cognito.userPoolId,
    clientId: cognito.clientId,
    users: storage.repositories.users,
    clock,
    throttle: storage.loginThrottle,
    loginFailurePolicy,
  });
}

/** ローカル・テスト用のアダプタ: Repository、ファイルサーバーと農業情報基盤のモック、Web Push のダミー、認証。 */
function buildAdapters(
  config: AppConfig,
  clock: ClockPort,
  logger: Logger,
  overrides: ContainerOverrides,
) {
  const storage =
    config.dynamodb === undefined
      ? buildLocalStorage(config, logger, clock)
      : buildDynamoStorage(
          config.dynamodb,
          clock,
          config.loginFailurePolicy,
          config.originVerifySecret,
        );
  const { repositories, store, prepare } = storage;

  const faults = {
    federation: createFaultController(),
    webPush: createFaultController(),
  };
  const mocks = {
    federation: createMockFederation({ faults: faults.federation, clock }),
    webPush: createDummyWebPush({ faults: faults.webPush }),
  };
  // 秘密情報の保管先: パラメータストア（本番・開発サイト）、または、メモリ（ローカル・テスト）。使う場所は、HTTP の取り込み・認証情報の登録・Web Push など
  // メモリの保管先は、開発用のリセットで消すため、変数に持つ（パラメータストアのときは、使わない）
  const memorySecrets = createMemorySecretPort();
  const secrets: SecretPort =
    config.secrets.provider === 'ssm' && config.secrets.pathPrefix !== undefined
      ? createSsmSecretPort({
          client: overrides.ssmClient ?? new SSMClient({}),
          pathPrefix: config.secrets.pathPrefix,
          logger,
        })
      : memorySecrets;
  // Web Push の配信: vapid なら、プッシュサービスへ実際に送る（秘密鍵は、秘密情報から読む）。それ以外は、ダミー（記録だけ）
  const webPush: NotifierPort =
    config.webPushDelivery === 'vapid' &&
    config.webPushPublicKey !== undefined &&
    config.webPushSubject !== undefined
      ? createWebPushNotifier({
          secrets,
          publicKey: config.webPushPublicKey,
          subject: config.webPushSubject,
          send: overrides.webPushSender ?? createLibrarySender(),
          logger,
        })
      : mocks.webPush;
  const policy = createAccessPolicy(config.roles);
  const { auth, credentials }: Identity =
    config.cognito === undefined
      ? {
          auth: createLocalAuth({
            users: repositories.users,
            clock,
            loginFailurePolicy: config.loginFailurePolicy,
          }),
          credentials: createLocalCredentials({ hash: hashPassword }),
        }
      : buildCognitoIdentity(config.cognito, storage, clock, overrides, config.loginFailurePolicy);
  // 取り込みの解釈の仕様（FormatProfile）は、不変のため、取り込みと設定の参照で共有する
  const profiles = createDefaultFormatProfileRegistry();
  // 農業情報基盤への連携: FEDERATION_MODE=ngsi-ld のとき、NGSI-LD のアダプタ（接続先・テナント・context は、設定から読む。ADR-0024）。
  // 既定は、モック（ローカル・テスト）。アダプタでは、接続先が未設定のあいだ、連携は保留になる（モックのように、受け取ったことにしない）
  const federationConnection = createFederationConnectionStore({
    settings: repositories.settings,
    secrets,
  });
  const federationTransport =
    overrides.federationTransport ??
    createHttpNgsiLdTransport({ allowPrivateAddresses: config.httpFileSourceAllowPrivate });
  // 画面から置くファイルの保管先: バケットがあれば S3、なければ、本番は機能なし・それ以外はメモリ。テストの差し替えが優先
  const hostedFileStore: HostedFileStorePort | undefined =
    overrides.hostedFileStore === null
      ? undefined
      : (overrides.hostedFileStore ??
        (config.hostedFileServerBucket !== undefined
          ? createS3HostedFileStore({
              client: new S3Client({}),
              bucket: config.hostedFileServerBucket,
            })
          : config.mode === 'production'
            ? undefined
            : createMemoryHostedFileStore(clock)));
  const federationPort: FederationPort =
    config.federationMode === 'ngsi-ld'
      ? createNgsiLdFederation({
          connection: () => federationConnection.get(),
          transport: federationTransport,
          equipment: repositories.equipment,
          timeoutMs: DEFAULT_APP_SETTINGS.federation.ioTimeoutMs,
        })
      : mocks.federation;
  return {
    repositories,
    store,
    prepare,
    jobLock: storage.jobLock,
    faults,
    mocks,
    memorySecrets,
    federationPort,
    federationTransport,
    federationConnection,
    webPush,
    secrets,
    hostedFileStore,
    policy,
    auth,
    credentials,
    profiles,
  };
}

type Adapters = ReturnType<typeof buildAdapters>;

interface ServiceDeps {
  readonly config: AppConfig;
  readonly settings: AppSettings;
  readonly adapters: Adapters;
  readonly logger: Logger;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
}

/** アプリケーション層のサービスを、アダプタに結び付けて組み立てる。 */
function buildServices({ config, settings, adapters, logger, clock, ids }: ServiceDeps) {
  const { repositories, webPush, policy, auth, credentials, profiles } = adapters;
  const authService = createAuthService({ auth, policy, logger });

  const criteria = createCriteriaService({ criteria: repositories.criteria });
  const notificationService = createNotificationService({
    notifications: repositories.notifications,
    evaluations: repositories.evaluations,
    pushSubscriptions: repositories.pushSubscriptions,
    users: repositories.users,
    recipients: createNotificationRecipients({ repositories, policy }),
    webPush,
    clock,
    ids,
    settings: settings.notification,
    logger,
  });
  const federation = createFederationService({
    federation: repositories.federation,
    equipment: repositories.equipment,
    notifications: notificationService,
    port: adapters.federationPort,
    clock,
    ids,
    settings: settings.federation,
    logger,
  });
  const ingestionSettings = createIngestionSettings(repositories.settings);
  const evaluationService = createEvaluationService({
    repositories,
    criteria,
    notifications: notificationService,
    federation,
    clock,
    settings,
    logger,
  });
  // HTTP のファイルサーバーのファイルソース（設備ごとのファイルパスで、接続テスト・一覧・取得）
  const allowPrivateAddresses = config.httpFileSourceAllowPrivate;
  const equipmentConnections = createEquipmentConnections(repositories.settings);
  const routedFileSource = createRoutingFileSource({
    ingestionSettings,
    equipmentConnections,
    equipment: repositories.equipment,
    secrets: adapters.secrets,
    maxFileBytes: settings.ingestion.maxFileBytes,
    http: {
      probe: (input) => probeHttpFile({ ...input, allowPrivateAddresses }),
      stat: (input) => statHttpFile({ ...input, allowPrivateAddresses }),
      read: (input) => readHttpFile({ ...input, allowPrivateAddresses }),
    },
  });
  const ingestionService = createIngestionService({
    repositories,
    ingestionSettings,
    fileSource: routedFileSource,
    profiles,
    evaluation: evaluationService,
    notifications: notificationService,
    federation,
    clock,
    ids,
    settings: settings.ingestion,
    logger,
  });
  const auditService = createAuditService({
    auditLogs: repositories.auditLogs,
    users: repositories.users,
    clock,
    ids,
  });
  const manualEntryService = createManualEntryService({
    repositories,
    audit: auditService,
    evaluation: evaluationService,
    evaluationOnWrite: config.evaluationOnWrite,
    federation,
    clock,
    ids,
    logger,
  });
  const criteriaAdminService = createCriteriaAdminService({
    criteriaService: criteria,
    criteriaRepository: repositories.criteria,
    users: repositories.users,
    audit: auditService,
    evaluation: evaluationService,
    evaluationOnWrite: config.evaluationOnWrite,
    clock,
    logger,
  });
  const criteriaPreviewService = createCriteriaPreviewService({
    criteriaService: criteria,
    repositories,
  });
  const equipmentDeletionService = createEquipmentDeletionService({
    repositories,
    secrets: adapters.secrets,
    listSources: () => ingestionSettings.listSources(),
    audit: auditService,
    clock,
    logger,
  });
  const equipmentService = createEquipmentService({
    equipment: repositories.equipment,
    settings: repositories.settings,
    deletion: equipmentDeletionService,
    equipmentConnections,
    federation,
    audit: auditService,
    evaluation: evaluationService,
    evaluationOnWrite: config.evaluationOnWrite,
    clock,
    logger,
  });
  const statusCodeService = createStatusCodeService({
    statusCodes: repositories.statusCodes,
    unregisteredStatusCodes: repositories.unregisteredStatusCodes,
    audit: auditService,
    evaluation: evaluationService,
    evaluationOnWrite: config.evaluationOnWrite,
    logger,
  });
  const userService = createUserService({
    users: repositories.users,
    policy,
    credentials,
    audit: auditService,
    clock,
    sessions: auth,
    pushSubscriptions: repositories.pushSubscriptions,
    facilityAccess: repositories.facilityAccess,
  });
  const facilityAccessService = createFacilityAccessService({
    repositories,
    policy,
    audit: auditService,
  });
  const facilityScope = createFacilityScopeService({ repositories });
  const ingestionAdminService = createIngestionAdminService({
    ingestionSettings,
    equipmentConnections,
    ingestion: repositories.ingestion,
    equipment: repositories.equipment,
    federation: repositories.federation,
    ingestionService,
    profiles,
    audit: auditService,
    secrets: adapters.secrets,
    hostedFileStore: adapters.hostedFileStore,
    clock,
    logger,
    isConnectionAllowed: (connection) =>
      config.httpFileSourceAllowPrivate || !isBlockedConnectionHost(connection.host),
    staleAfterIntervals: config.staleAfterIntervals,
  });
  const facilityLogService = createFacilityLogService({ repositories });
  const federationAdminService = createFederationAdminService({
    store: adapters.federationConnection,
    federation,
    audit: auditService,
    mode: config.federationMode,
    probe: (connection) =>
      probeNgsiLd(connection, adapters.federationTransport, settings.federation.testTimeoutMs),
  });
  const pushSubscriptionService = createPushSubscriptionService({
    subscriptions: repositories.pushSubscriptions,
    clock,
    publicKey: config.webPushPublicKey,
    webPush,
    ioTimeoutMs: settings.notification.ioTimeoutMs,
  });
  const jobRunner = createJobRunner({
    ingestion: ingestionService,
    evaluation: evaluationService,
    federation,
    notifications: notificationService,
    equipmentDeletion: equipmentDeletionService,
  });
  const scheduler = createScheduler({ runner: jobRunner, clock, plans: DEFAULT_SCHEDULE, logger });

  return {
    authService,
    criteria,
    notificationService,
    evaluationService,
    ingestionSettings,
    equipmentConnections,
    ingestionService,
    federation,
    auditService,
    manualEntryService,
    criteriaAdminService,
    criteriaPreviewService,
    equipmentService,
    equipmentDeletionService,
    statusCodeService,
    userService,
    facilityAccessService,
    facilityScope,
    ingestionAdminService,
    federationAdminService,
    facilityLogService,
    pushSubscriptionService,
    jobRunner,
    scheduler,
  };
}

type Services = ReturnType<typeof buildServices>;

/** デモの設備と、合成データ（観測値）を入れ、評価する。設備がすでにあれば、何もしない。 */
async function seedDemoData(
  { repositories }: Adapters,
  { evaluationService }: Services,
  settings: AppSettings,
  clock: ClockPort,
  days: number,
): Promise<void> {
  if ((await repositories.equipment.list({ includeDeleted: true })).length > 0) {
    return;
  }
  const now = clock.now();
  const from = new Date(now.getTime() - days * MS_PER_DAY);
  // 設備の登録は、合成データの期間の開始（データ活用度合いは、登録日時から数える）
  for (const equipment of buildDemoEquipment(from)) {
    await repositories.equipment.save(equipment);
  }
  await repositories.observations.saveMany([
    ...generateAutoObservations({
      robotId: DEMO_ROBOT_ID,
      sensorId: DEMO_SENSOR_ID,
      from,
      to: now,
      intervalMinutes: settings.defaultIngestionIntervalMinutes,
      seed: DEMO_SEED,
      temperatureBaseCelsius: DEMO_TEMPERATURE_BASE_CELSIUS,
    }),
    ...generateManualObservations({
      robotId: DEMO_ROBOT_ID,
      at: new Date(now.getTime() - 30 * MS_PER_MINUTE),
      enteredBy: undefined,
    }),
  ]);
  await evaluationService.evaluateAll('SEED');
}

/** 開発用の操作（時計・モックの停止・リセット・観測値の用意）。ローカル・テストのみ。 */
function buildDevControls(
  adapters: Adapters,
  services: Services,
  clock: ControllableClock,
  initialize: (seedMode: SeedMode) => Promise<void>,
): DevApiDeps {
  const { repositories, store, faults, mocks } = adapters;
  const { scheduler, evaluationService } = services;
  return {
    clock,
    faults,
    mocks,
    async reset(seedMode, equipmentCreatedAt) {
      store?.clear();
      scheduler.reset();
      mocks.federation.reset();
      mocks.webPush.reset();
      // 連携先の接続先など、メモリの秘密情報も、初期の状態に戻す（設定の保管は、データのリセットで戻る）
      adapters.memorySecrets.clear();
      faults.federation.reset();
      faults.webPush.reset();
      clock.unfreeze();
      clock.set(new Date());
      await initialize(seedMode === 'EQUIPMENT' ? 'NONE' : seedMode);
      if (seedMode === 'EQUIPMENT') {
        for (const equipment of buildDemoEquipment(equipmentCreatedAt ?? clock.now())) {
          await repositories.equipment.save(equipment);
        }
      }
    },
    async seedObservations(observations, evaluate, registerFrom) {
      await repositories.observations.saveMany(observations);
      if (registerFrom !== undefined) {
        // 設備の登録日時を、指定の日時まで早める（すでに早ければ、そのまま）
        for (const equipment of await repositories.equipment.list({ includeDeleted: true })) {
          if (new Date(equipment.createdAt).getTime() > registerFrom.getTime()) {
            await repositories.equipment.save({
              ...equipment,
              createdAt: registerFrom.toISOString(),
            });
          }
        }
      }
      if (evaluate) {
        await evaluationService.evaluateAll('DEV');
      }
      return observations.length;
    },
  };
}

export function createContainer(config: AppConfig, overrides: ContainerOverrides = {}): Container {
  const logger =
    overrides.logger ?? createJsonLogger({ sink: STDOUT_SINK, minimumLevel: config.logLevel });
  // 時刻を操作できる時計は、開発用 API が有効なときだけ作る（無効なときは、システム時計。V-143）
  const controllableClock =
    overrides.clock ?? (config.devApiEnabled ? createControllableClock() : undefined);
  const clock: ClockPort = controllableClock ?? createSystemClock();
  const ids = overrides.ids ?? createUuidGenerator();
  const settings = buildSettings(config, overrides);

  const adapters = buildAdapters(config, clock, logger, overrides);
  const services = buildServices({ config, settings, adapters, logger, clock, ids });
  const { repositories, store, policy } = adapters;

  async function initialize(seedMode: SeedMode = config.seedMode): Promise<void> {
    await adapters.prepare();
    await seedInitialStatusCodes(repositories.statusCodes);
    if (config.initialUser !== undefined) {
      const created = await ensureInitialUser(
        repositories.users,
        config.initialUser,
        clock.now(),
        adapters.credentials,
      );
      if (created) {
        logger.info('最初のユーザーを作成しました', { userId: config.initialUser.userId });
      }
    }
    if (seedMode === 'DEMO') {
      await seedDemoData(adapters, services, settings, clock, config.demoSeedDays);
    }
  }

  const dev =
    config.devApiEnabled && controllableClock !== undefined
      ? buildDevControls(adapters, services, controllableClock, initialize)
      : undefined;
  if (dev !== undefined) {
    logger.warn('開発用 API が有効です。本番・共有環境では無効にしてください');
  }

  return {
    config,
    logger,
    clock,
    repositories,
    credentials: adapters.credentials,
    policy,
    authService: services.authService,
    equipmentService: services.equipmentService,
    equipmentDeletionService: services.equipmentDeletionService,
    statusCodeService: services.statusCodeService,
    auditService: services.auditService,
    manualEntryService: services.manualEntryService,
    criteriaAdminService: services.criteriaAdminService,
    criteriaPreviewService: services.criteriaPreviewService,
    userService: services.userService,
    facilityAccessService: services.facilityAccessService,
    facilityScope: services.facilityScope,
    ingestionAdminService: services.ingestionAdminService,
    federationAdminService: services.federationAdminService,
    facilityLogService: services.facilityLogService,
    pushSubscriptionService: services.pushSubscriptionService,
    dashboardQuery: createDashboardQuery({
      repositories,
      settings,
      clock,
    }),
    viewpointQuery: createViewpointQuery({
      repositories,
      criteria: services.criteria,
      settings,
      clock,
    }),
    observationQuery: createObservationQuery({ repositories, clock }),
    notificationService: services.notificationService,
    evaluationService: services.evaluationService,
    ingestionService: services.ingestionService,
    federationService: services.federation,
    ingestionSettings: services.ingestionSettings,
    equipmentConnections: services.equipmentConnections,
    jobRunner: services.jobRunner,
    jobLock: adapters.jobLock,
    secrets: adapters.secrets,
    hostedFileStore: adapters.hostedFileStore,
    scheduler: services.scheduler,
    dev,
    trustedProxyHops: config.trustedProxyHops,
    clientIpHeader: config.clientIpHeader,
    originVerifySecret: config.originVerifySecret,
    initialize: () => initialize(),
    close() {
      services.scheduler.stop();
      store?.flush();
    },
  };
}
