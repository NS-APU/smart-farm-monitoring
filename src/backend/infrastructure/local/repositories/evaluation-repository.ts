/** 評価結果（最新）と、観点の最終ステータスの変化・日ごとの収穫数の Repository（ローカル実装）。 */

import {
  EvaluationResultSchema,
  type EvaluationResult,
} from '@smart-farm/shared/schemas/evaluation';
import type { Horizon } from '@smart-farm/shared/constants/status';
import { DailyHarvestRecordSchema } from '@smart-farm/shared/schemas/harvest';
import {
  StatusChangeEntrySchema,
  type StatusChangeEntry,
} from '../../../application/ports/records.ts';
import type { EvaluationRepository } from '../../../application/ports/repositories.ts';
import type { LocalStore } from '../local-store.ts';

const evaluationKey = (item: EvaluationResult): string =>
  `${item.equipmentId}#${item.viewpointId}#${item.horizon}#${item.periodDays ?? 0}`;
/** 観点と評価の種類（最終ステータスの記録は、評価の種類を持たない。ADR-0033）。 */
const changeScope = (viewpointId: string, horizon: Horizon | undefined): string =>
  horizon === undefined ? viewpointId : `${viewpointId}#${horizon}`;
const lastStatusChangeKey = (item: StatusChangeEntry): string =>
  `${item.equipmentId}#${changeScope(item.viewpointId, item.horizon)}`;
const statusChangeHistoryKey = (item: StatusChangeEntry): string =>
  `${item.equipmentId}#${changeScope(item.viewpointId, item.horizon)}#${item.changedAt}`;

export function createEvaluationRepository(store: LocalStore): EvaluationRepository {
  const evaluations = store.collection('evaluations', EvaluationResultSchema, evaluationKey);
  const lastStatusChanges = store.collection(
    'lastStatusChanges',
    StatusChangeEntrySchema,
    lastStatusChangeKey,
  );
  const statusChangeHistory = store.collection(
    'statusChangeHistory',
    StatusChangeEntrySchema,
    statusChangeHistoryKey,
  );
  const dailyHarvests = store.collection(
    'dailyHarvests',
    DailyHarvestRecordSchema,
    (item) => item.equipmentId,
  );

  return {
    saveLatest(result) {
      // 保存済みの結果の評価の日時が、これより新しければ、保存しない（同じ日時は、上書きする）
      const existing = evaluations.get(evaluationKey(result));
      if (existing === undefined || existing.evaluatedAt <= result.evaluatedAt) {
        evaluations.put(result);
      }
      return Promise.resolve();
    },
    saveDailyHarvest(record) {
      // 保存済みの更新日時が、これより新しければ、保存しない（同じ日時は、上書きする）
      const existing = dailyHarvests.get(record.equipmentId);
      if (existing === undefined || existing.updatedAt <= record.updatedAt) {
        dailyHarvests.put(record);
      }
      return Promise.resolve();
    },
    getDailyHarvest: (equipmentId) => Promise.resolve(dailyHarvests.get(equipmentId)),
    listDailyHarvest: (equipmentIds) =>
      Promise.resolve(
        [...new Set(equipmentIds)].flatMap((equipmentId) => dailyHarvests.get(equipmentId) ?? []),
      ),
    getLatest: (equipmentId, viewpointId, horizon, periodDays) =>
      Promise.resolve(
        evaluations.get(`${equipmentId}#${viewpointId}#${horizon}#${periodDays ?? 0}`),
      ),
    listLatest: (equipmentId) =>
      Promise.resolve(evaluations.values().filter((item) => item.equipmentId === equipmentId)),
    appendStatusChange(entry) {
      lastStatusChanges.put(entry);
      statusChangeHistory.put(entry);
      return Promise.resolve();
    },
    getLastStatusChange: (equipmentId, viewpointId, horizon) =>
      Promise.resolve(lastStatusChanges.get(`${equipmentId}#${changeScope(viewpointId, horizon)}`)),
    listStatusChanges: (equipmentId, viewpointId, horizon) =>
      Promise.resolve(
        statusChangeHistory
          .values()
          .filter(
            (item) =>
              item.equipmentId === equipmentId &&
              item.viewpointId === viewpointId &&
              item.horizon === horizon,
          )
          .sort((left, right) => left.changedAt.localeCompare(right.changedAt)),
      ),
    deleteByEquipment(equipmentId) {
      for (const item of evaluations.values()) {
        if (item.equipmentId === equipmentId) {
          evaluations.delete(evaluationKey(item));
        }
      }
      for (const item of lastStatusChanges.values()) {
        if (item.equipmentId === equipmentId) {
          lastStatusChanges.delete(lastStatusChangeKey(item));
        }
      }
      for (const item of statusChangeHistory.values()) {
        if (item.equipmentId === equipmentId) {
          statusChangeHistory.delete(statusChangeHistoryKey(item));
        }
      }
      dailyHarvests.delete(equipmentId);
      return Promise.resolve();
    },
  };
}
