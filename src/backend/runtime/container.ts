/**
 * 組み立て（コンポジションルート）。設定に応じて、ポートの実装（アダプタ）を選び、サービスを組み立てる。
 * 本番（production）は、DynamoDB の Repository・Cognito の認証を使う（設定で必須。ADR-0009）。ファイルサーバー・農業情報基盤・
 * Web Push は、評価環境では、モックのまま（農業情報基盤は NGSI-LD のアダプタ。ファイルサーバーは HTTP。ADR-0025）。
 * ローカル（local）・テスト（test）では、メモリ／ファイルの Repository、ファイルサーバーと農業情報基盤の
 * モック、Web Push のダミー、アプリ内の認証、操作できる時計を使う（AWS なしで E2E・負荷テストを動かす）。
 */

import type { ClockPort } from '../application/ports/clock-port.ts';
import { createDashboardQuery } from '../application/query/dashboard-query.ts';
import { createObservationQuery } from '../application/query/observation-query.ts';
import { createViewpointQuery } from '../application/query/viewpoint-query.ts';
import { seedInitialStatusCodes } from '../application/seed/initial-data.ts';
import type { SeedMode } from '../application/seed/seed-modes.ts';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '../application/settings.ts';
import { createControllableClock, createSystemClock } from '../infrastructure/local/clocks.ts';
import { createUuidGenerator } from '../infrastructure/local/ids.ts';
import { ensureInitialUser } from '../infrastructure/local/initial-user.ts';
import { createJsonLogger, STDOUT_SINK } from '../infrastructure/logging/json-logger.ts';
import type { AppConfig } from './config.ts';
import { buildAdapters } from './build-adapters.ts';
import { buildServices } from './build-services.ts';
import type { Container, ContainerOverrides } from './container-types.ts';
import { buildDevControls } from './dev-controls.ts';
import { seedDemoData } from './seed-demo.ts';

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

export function createContainer(config: AppConfig, overrides: ContainerOverrides = {}): Container {
  const logger =
    overrides.logger ?? createJsonLogger({ sink: STDOUT_SINK, minimumLevel: config.logLevel });
  // 時刻を操作できる時計は、開発用 API が有効なときだけ作る（無効なときは、システム時計。V-143）
  const controllableClock =
    overrides.clock ?? (config.devApiEnabled ? createControllableClock() : undefined);
  const clock: ClockPort = controllableClock ?? createSystemClock();
  const ids = overrides.ids ?? createUuidGenerator();
  const settings = buildSettings(config, overrides);

  const adapters = buildAdapters(config, settings, clock, logger, overrides);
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
    interventionService: services.interventionService,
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
