/**
 * 組み立て（コンポジションルート）。設定に応じて、ポートの実装（アダプタ）を選び、サービスを組み立てる。
 * 本番（production）は、DynamoDB の Repository・Cognito の認証を使う（設定で必須。ADR-0009）。ファイルサーバー・農業情報基盤・
 * Web Push は、評価環境では、モックのまま（農業情報基盤は NGSI-LD のアダプタ。ファイルサーバーは HTTP。ADR-0025）。
 * ローカル（local）・テスト（test）では、メモリ／ファイルの Repository、ファイルサーバーと農業情報基盤の
 * モック、Web Push のダミー、アプリ内の認証、操作できる時計を使う（AWS なしで E2E・負荷テストを動かす）。
 */

import { createAuthService } from '../application/auth/auth-service.ts';
import { createNotificationRecipients } from '../application/access/notification-recipients.ts';
import { createUserService } from '../application/auth/user-service.ts';
import { createFacilityAccessService } from '../application/access/facility-access-service.ts';
import { createFacilityScopeService } from '../application/access/facility-scope.ts';
import { createAuditService } from '../application/audit/audit-service.ts';
import { createManualEntryService } from '../application/manual-entry/manual-entry-service.ts';
import { createCriteriaAdminService } from '../application/evaluation/criteria-admin-service.ts';
import { createCriteriaPreviewService } from '../application/evaluation/criteria-preview-service.ts';
import { createIngestionAdminService } from '../application/ingestion/ingestion-admin-service.ts';
import { createPushSubscriptionService } from '../application/notification/push-subscription-service.ts';
import { createCriteriaService } from '../application/evaluation/criteria-service.ts';
import { createEvaluationService } from '../application/evaluation/evaluation-service.ts';
import { createEquipmentDeletionService } from '../application/equipment/equipment-deletion-service.ts';
import { createEquipmentService } from '../application/equipment/equipment-service.ts';
import { createStatusCodeService } from '../application/equipment/status-code-service.ts';
import { createFederationService } from '../application/federation/federation-service.ts';
import { createFacilityLogService } from '../application/ingestion/facility-log-service.ts';
import { createIngestionSettings } from '../application/ingestion/ingestion-settings.ts';
import { createIngestionService } from '../application/ingestion/ingestion-service.ts';
import { createJobRunner } from '../application/jobs/job-runner.ts';
import { DEFAULT_SCHEDULE, createScheduler } from '../application/jobs/scheduler.ts';
import { createNotificationService } from '../application/notification/notification-service.ts';
import type { ClockPort } from '../application/ports/clock-port.ts';
import type { IdGeneratorPort } from '../application/ports/id-generator-port.ts';
import type { Logger } from '../application/ports/logger-port.ts';
import { createDashboardQuery } from '../application/query/dashboard-query.ts';
import { createObservationQuery } from '../application/query/observation-query.ts';
import { createViewpointQuery } from '../application/query/viewpoint-query.ts';
import { seedInitialStatusCodes } from '../application/seed/initial-data.ts';
import type { SeedMode } from '../application/seed/seed-modes.ts';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '../application/settings.ts';
import {
  createControllableClock,
  createSystemClock,
  type ControllableClock,
} from '../infrastructure/local/clocks.ts';
import { createUuidGenerator } from '../infrastructure/local/ids.ts';
import { ensureInitialUser } from '../infrastructure/local/initial-user.ts';
import { isBlockedConnectionHost } from '../infrastructure/http/address-guard.ts';
import { readHttpFile, statHttpFile } from '../infrastructure/http/http-file-reader.ts';
import { probeHttpFile } from '../infrastructure/http/http-probe.ts';
import { createEquipmentConnections } from '../application/ingestion/equipment-connections.ts';
import { createRoutingFileSource } from '../application/ingestion/routing-file-source.ts';
import { probeNgsiLd } from '../infrastructure/http/ngsi-ld-federation.ts';
import { createFederationAdminService } from '../application/federation/federation-admin-service.ts';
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
import type { AppConfig } from './config.ts';
import { buildAdapters, type Adapters } from './build-adapters.ts';

const DEMO_SEED = 20_261_009;
/** デモの温度の基準（℃）。環境適応性が「注意」になり、通知の例が得られる。 */
const DEMO_TEMPERATURE_BASE_CELSIUS = 26;

import type { Container, ContainerOverrides } from './container-types.ts';

// デモデータのコマンド（demo-data-cli.ts）が、ここから import する
export { dynamoClientOptions } from './build-storage.ts';

export type { Container, ContainerOverrides };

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
