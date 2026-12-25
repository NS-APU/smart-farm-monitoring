/**
 * Repository の DynamoDB 実装（ADR-0007）の組み立て。ポートは application/ports/repositories.ts。
 * 同じ契約テスト（tests/integration/repository-contract.test.ts）を、ローカルの実装と同じく通す。
 * テーブルは、IaC（infra/）で作る。ここでは、作らない。
 */

import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { Repositories } from '../../application/ports/repositories.ts';
import { createEquipmentDeletionRepository } from './equipment-deletion-repository.ts';
import { createEvaluationRepository } from './evaluation-repository.ts';
import { createFederationRepository, createIngestionRepository } from './ingestion-repositories.ts';
import {
  createCriteriaRepository,
  createEquipmentRepository,
  createSettingsRepository,
  createStatusCodeRepository,
  createUnregisteredStatusCodeRepository,
} from './master-data-repositories.ts';
import { createInterventionRepository } from './intervention-repository.ts';
import { createNotificationRepository } from './notification-repository.ts';
import { createObservationRepository } from './observation-repository.ts';
import type { Database } from './operations.ts';
import { createAuditLogRepository, createManualEntryRepository } from './record-repositories.ts';
import type { TableNames } from './table-schema.ts';
import {
  createFacilityAccessRepository,
  createPushSubscriptionRepository,
  createUserRepository,
} from './user-repositories.ts';

export interface DynamoRepositoriesOptions {
  readonly client: DynamoDBDocumentClient;
  readonly tables: TableNames;
  /** 再送の警告・失敗のログ先（省略するとログなし）。 */
  readonly logger?: Database['logger'];
  /** 1 回の操作で読む観測値の上限（既定は 50,000 件）。テストで、下げる。 */
  readonly observationReadLimit?: number;
}

export function createDynamoRepositories(options: DynamoRepositoriesOptions): Repositories {
  const db: Database = {
    client: options.client,
    tables: options.tables,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  };
  return {
    equipment: createEquipmentRepository(db),
    statusCodes: createStatusCodeRepository(db),
    unregisteredStatusCodes: createUnregisteredStatusCodeRepository(db),
    criteria: createCriteriaRepository(db),
    observations: createObservationRepository(
      db,
      options.observationReadLimit === undefined ? {} : { readLimit: options.observationReadLimit },
    ),
    evaluations: createEvaluationRepository(db),
    notifications: createNotificationRepository(db),
    ingestion: createIngestionRepository(db),
    federation: createFederationRepository(db),
    equipmentDeletions: createEquipmentDeletionRepository(db),
    auditLogs: createAuditLogRepository(db),
    manualEntries: createManualEntryRepository(db),
    interventions: createInterventionRepository(db),
    users: createUserRepository(db),
    facilityAccess: createFacilityAccessRepository(db),
    pushSubscriptions: createPushSubscriptionRepository(db),
    settings: createSettingsRepository(db),
  };
}
