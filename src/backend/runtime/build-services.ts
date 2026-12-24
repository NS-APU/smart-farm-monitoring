/**
 * アプリケーション層のサービスの組み立て。アダプタ（ポートの実装）と設定を、サービスに結び付ける。
 */

import { createAuthService } from '../application/auth/auth-service.ts';
import { createNotificationRecipients } from '../application/access/notification-recipients.ts';
import { createUserService } from '../application/auth/user-service.ts';
import { createFacilityAccessService } from '../application/access/facility-access-service.ts';
import { createFacilityScopeService } from '../application/access/facility-scope.ts';
import { createAuditService } from '../application/audit/audit-service.ts';
import { createInterventionService } from '../application/intervention/intervention-service.ts';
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
import {
  createFederationItemPreparer,
  createFederationService,
} from '../application/federation/federation-service.ts';
import { createFacilityLogService } from '../application/ingestion/facility-log-service.ts';
import { createIngestionSettings } from '../application/ingestion/ingestion-settings.ts';
import { createIngestionService } from '../application/ingestion/ingestion-service.ts';
import { createJobRunner } from '../application/jobs/job-runner.ts';
import { DEFAULT_SCHEDULE, createScheduler } from '../application/jobs/scheduler.ts';
import { createNotificationService } from '../application/notification/notification-service.ts';
import type { ClockPort } from '../application/ports/clock-port.ts';
import type { IdGeneratorPort } from '../application/ports/id-generator-port.ts';
import type { Logger } from '../application/ports/logger-port.ts';
import type { AppSettings } from '../application/settings.ts';
import { isBlockedConnectionHost } from '../infrastructure/http/address-guard.ts';
import { readHttpFile, statHttpFile } from '../infrastructure/http/http-file-reader.ts';
import { probeHttpFile } from '../infrastructure/http/http-probe.ts';
import { createEquipmentConnections } from '../application/ingestion/equipment-connections.ts';
import { createRoutingFileSource } from '../application/ingestion/routing-file-source.ts';
import { probeNgsiLd } from '../infrastructure/http/ngsi-ld-federation.ts';
import { createFederationAdminService } from '../application/federation/federation-admin-service.ts';
import type { AppConfig } from './config.ts';
import type { Adapters } from './build-adapters.ts';

export interface ServiceDeps {
  readonly config: AppConfig;
  readonly settings: AppSettings;
  readonly adapters: Adapters;
  readonly logger: Logger;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
}

/** アプリケーション層のサービスを、アダプタに結び付けて組み立てる。 */
export function buildServices({ config, settings, adapters, logger, clock, ids }: ServiceDeps) {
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
    logger,
  });
  const manualEntryService = createManualEntryService({
    repositories,
    audit: auditService,
    evaluation: evaluationService,
    evaluationOnWrite: config.evaluationOnWrite,
    federationItems: createFederationItemPreparer({
      equipment: repositories.equipment,
      clock,
      ids,
    }),
    clock,
    ids,
    logger,
  });
  const interventionService = createInterventionService({
    repositories,
    audit: auditService,
    federationItems: createFederationItemPreparer({
      equipment: repositories.equipment,
      clock,
      ids,
    }),
    clock,
    ids,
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
    interventionService,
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

export type Services = ReturnType<typeof buildServices>;
