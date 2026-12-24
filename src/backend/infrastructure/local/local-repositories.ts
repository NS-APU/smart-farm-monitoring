/**
 * Repository のローカル実装（インメモリ＋ファイル永続化）の組み立て。ポートは application/ports/repositories.ts。
 * 集約ごとの実装は repositories/ にある。検索・絞り込み・ページ分割は、サーバー側（そこ）で行う（FR-4.2.1, FR-6.8）。
 * DynamoDB の実装（infrastructure/dynamodb）も、同じ契約テスト（tests/integration/repository-contract）を通す。
 */

import { ObservationSchema, observationKey } from '@smart-farm/shared/schemas/observation';
import type { ClockPort } from '../../application/ports/clock-port.ts';
import type { Repositories } from '../../application/ports/repositories.ts';
import { createLocalStore, type LocalStore, type LocalStoreOptions } from './local-store.ts';
import { createEquipmentDeletionRepository } from './repositories/equipment-deletion-repository.ts';
import { createEvaluationRepository } from './repositories/evaluation-repository.ts';
import {
  createFederationRepository,
  createIngestionRepository,
} from './repositories/ingestion-repositories.ts';
import {
  createCriteriaRepository,
  createEquipmentRepository,
  createSettingsRepository,
  createStatusCodeRepository,
  createUnregisteredStatusCodeRepository,
} from './repositories/master-data-repositories.ts';
import { createNotificationRepository } from './repositories/notification-repository.ts';
import { createObservationRepository } from './repositories/observation-repository.ts';
import {
  createAuditLogRepository,
  createInterventionRepository,
  createManualEntryRepository,
} from './repositories/record-repositories.ts';
import {
  createPushSubscriptionRepository,
  createFacilityAccessRepository,
  createUserRepository,
} from './repositories/user-repositories.ts';

export interface LocalRepositories {
  readonly repositories: Repositories;
  readonly store: LocalStore;
}

export interface LocalRepositoriesOptions extends LocalStoreOptions {
  /** 時計。渡したときだけ、ログ類の期限切れ（90 日）を、読み書きのときに消す。 */
  readonly clock?: ClockPort | undefined;
}

export function createLocalRepositories(options: LocalRepositoriesOptions = {}): LocalRepositories {
  const store = createLocalStore(options);

  // コレクションの登録の順序は、ファイルへ書き出す順序になる（そのため、組み立ての順序を保つ）
  const equipment = createEquipmentRepository(store);
  const statusCodes = createStatusCodeRepository(store);
  const unregisteredStatusCodes = createUnregisteredStatusCodeRepository(store);
  const criteria = createCriteriaRepository(store);
  // 観測値は、設備ごとの索引を持つ。読み込み・全消去で、索引を作り直す
  const observations = createObservationRepository(
    store.collection('observations', ObservationSchema, observationKey),
  );

  const ingestion = createIngestionRepository(store, options.clock);

  const repositories: Repositories = {
    equipment,
    statusCodes,
    unregisteredStatusCodes,
    criteria,
    observations: observations.repository,
    evaluations: createEvaluationRepository(store),
    notifications: createNotificationRepository(store),
    ingestion: ingestion.repository,
    federation: createFederationRepository(store, options.clock),
    auditLogs: createAuditLogRepository(store),
    manualEntries: createManualEntryRepository(store, () => repositories),
    interventions: createInterventionRepository(store, () => repositories.federation),
    users: createUserRepository(store),
    facilityAccess: createFacilityAccessRepository(store),
    equipmentDeletions: createEquipmentDeletionRepository(store),
    pushSubscriptions: createPushSubscriptionRepository(store),
    settings: createSettingsRepository(store),
  };

  const originalLoad = store.load.bind(store);
  const originalClear = store.clear.bind(store);
  return {
    repositories,
    store: {
      ...store,
      load() {
        originalLoad();
        observations.resetIndex();
        observations.buildIndexes();
      },
      clear() {
        originalClear();
        observations.resetIndex();
      },
    },
  };
}
