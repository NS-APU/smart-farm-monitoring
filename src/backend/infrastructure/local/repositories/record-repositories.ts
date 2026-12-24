/** 手動入力と変更履歴の Repository（ローカル実装）。 */

import { AuditLogEntrySchema } from '@smart-farm/shared/schemas/audit';
import { compareIsoInstants } from '@smart-farm/shared/time';
import { InterventionSchema, type Intervention } from '@smart-farm/shared/schemas/intervention';
import { ManualEntrySchema } from '@smart-farm/shared/schemas/manual-entry';
import {
  ManualEntryKeyConflictError,
  type AuditLogRepository,
  type FederationRepository,
  type InterventionRepository,
  type ManualEntryRepository,
  type ObservationRepository,
  type ManualEntryWrite,
} from '../../../application/ports/repositories.ts';
import {
  compareInterventionsNewestFirst,
  matchesIntervention,
} from '../../common/intervention-rules.ts';
import { compareManualEntries, matchesManualEntry } from '../../common/manual-entry-rules.ts';
import type { LocalStore } from '../local-store.ts';
import { paginatedSorted, paginated, saverOf } from './collection-helpers.ts';

/** `commitWrite` が、いっしょに書く、観測値・連携キューの Repository。 */
export interface ManualEntryWriteTargets {
  readonly observations: ObservationRepository;
  readonly federation: FederationRepository;
}

export function createManualEntryRepository(
  store: LocalStore,
  targets: () => ManualEntryWriteTargets,
): ManualEntryRepository {
  const manualEntries = store.collection(
    'manualEntries',
    ManualEntrySchema,
    (item) => item.entryId,
  );

  /** 論理削除でない観測値の一意キーが、ほかの入力の、論理削除でない観測値と重なるか（計測日時は、入力のままと、標準の形の両方で探す）。 */
  async function conflictsWithOthers(write: ManualEntryWrite): Promise<boolean> {
    const { observations } = targets();
    for (const observation of write.observations.filter((item) => !item.isDeleted)) {
      const forms = new Set([
        observation.observedAt,
        new Date(observation.observedAt).toISOString(),
      ]);
      for (const observedAt of forms) {
        const found = await observations.findByKey(
          observation.equipmentId,
          observation.itemKey,
          observedAt,
          observation.source,
        );
        if (
          found !== undefined &&
          !found.isDeleted &&
          found.manualEntryId !== write.entry.entryId
        ) {
          return true;
        }
      }
    }
    return false;
  }

  // 確認と書き込みの間に、別の書き込みが入らないよう、書き込みは 1 つずつ行う（確認の後の書き込みは、待たずに、続けて行う）
  let queue: Promise<void> = Promise.resolve();

  async function commit(write: ManualEntryWrite): Promise<void> {
    if (await conflictsWithOthers(write)) {
      throw new ManualEntryKeyConflictError();
    }
    // ここから先は、待ちを挟まない（インメモリの書き込みは、呼び出しの時点で完了する）
    const { observations, federation } = targets();
    manualEntries.put(write.entry);
    const pending = [
      observations.saveMany(write.observations),
      ...write.federationItems.map((item) => federation.enqueue(item)),
    ];
    await Promise.all(pending);
  }

  return {
    get: (entryId) => Promise.resolve(manualEntries.get(entryId)),
    save: saverOf(manualEntries),
    commitWrite(write) {
      const result = queue.then(() => commit(write));
      queue = result.catch(() => undefined);
      return result;
    },
    deleteByEquipment(equipmentId) {
      const removed = manualEntries
        .values()
        .filter((entry) => entry.equipmentId === equipmentId)
        .map((entry) => entry.entryId);
      for (const entryId of removed) {
        manualEntries.delete(entryId);
      }
      return Promise.resolve(removed);
    },
    list(filter, page, sort = { key: 'observedAt', direction: 'desc' }) {
      const matched = manualEntries
        .values()
        .filter((entry) => matchesManualEntry(entry, filter))
        .sort(compareManualEntries(sort.key, sort.direction));
      return paginated(matched, page);
    },
  };
}

export function createAuditLogRepository(store: LocalStore): AuditLogRepository {
  const auditLogs = store.collection('auditLogs', AuditLogEntrySchema, (item) => item.auditId);
  return {
    add: saverOf(auditLogs),
    deleteByTargets(targetType, targetIds) {
      const ids = new Set(targetIds);
      const removed = auditLogs
        .values()
        .filter((entry) => entry.targetType === targetType && ids.has(entry.targetId));
      for (const entry of removed) {
        auditLogs.delete(entry.auditId);
      }
      return Promise.resolve(removed.length);
    },
    list(filter, page) {
      const fromIso = filter.from?.toISOString();
      const toIso = filter.to?.toISOString();
      const matched = auditLogs
        .values()
        .filter(
          (entry) =>
            (filter.operation === undefined || entry.operation === filter.operation) &&
            (filter.actor === undefined || entry.actor === filter.actor) &&
            (filter.targetType === undefined || entry.targetType === filter.targetType) &&
            (filter.targetId === undefined || entry.targetId === filter.targetId) &&
            (fromIso === undefined || compareIsoInstants(entry.occurredAt, fromIso) >= 0) &&
            (toIso === undefined || compareIsoInstants(entry.occurredAt, toIso) <= 0),
        )
        .sort((left, right) => {
          const sign = filter.direction === 'asc' ? -1 : 1;
          return (
            sign * right.occurredAt.localeCompare(left.occurredAt) ||
            sign * right.auditId.localeCompare(left.auditId)
          );
        });
      return paginated(matched, page);
    },
  };
}

/** `save` が、いっしょに書く、連携キューの Repository（作成の時点では、組み上がっていないため、使うときに引く）。 */
export function createInterventionRepository(
  store: LocalStore,
  federation: () => FederationRepository,
): InterventionRepository {
  const interventions = store.collection(
    'interventions',
    InterventionSchema,
    (item) => item.interventionId,
  );
  const matched = (filter: Parameters<InterventionRepository['listAll']>[0]) =>
    interventions
      .values()
      .filter((item) => matchesIntervention(item, filter))
      .sort(compareInterventionsNewestFirst);
  return {
    get: (interventionId) => Promise.resolve(interventions.get(interventionId)),
    async save(intervention, federationItems = []) {
      // 待ちを挟まず、続けて書く（インメモリの書き込みは、呼び出しの時点で完了する。手動入力の `commitWrite` と同じ）
      interventions.put(intervention);
      await Promise.all(federationItems.map((item) => federation().enqueue(item)));
    },
    list: (filter, page) =>
      paginatedSorted(
        interventions.values().filter((item) => matchesIntervention(item, filter)),
        compareInterventionsNewestFirst,
        page,
      ),
    listAll: (filter) => Promise.resolve(matched(filter)),
    listByNotifications(notificationIds) {
      const result = new Map(notificationIds.map((id) => [id, [] as Intervention[]]));
      for (const item of matched({})) {
        if (item.notificationId !== undefined) {
          result.get(item.notificationId)?.push(item);
        }
      }
      return Promise.resolve(result);
    },
    deleteByEquipment(equipmentId) {
      const removed = interventions
        .values()
        .filter((item) => item.equipmentId === equipmentId)
        .map((item) => item.interventionId);
      for (const interventionId of removed) {
        interventions.delete(interventionId);
      }
      return Promise.resolve(removed);
    },
  };
}
