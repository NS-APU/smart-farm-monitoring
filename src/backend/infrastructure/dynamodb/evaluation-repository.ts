/** 評価結果（最新）と、観点の最終ステータスの変化・日ごとの収穫数の Repository（DynamoDB 実装）。 */

import {
  EvaluationResultSchema,
  type EvaluationResult,
} from '@smart-farm/shared/schemas/evaluation';
import { DailyHarvestRecordSchema } from '@smart-farm/shared/schemas/harvest';
import { StatusChangeEntrySchema } from '../../application/ports/records.ts';
import type { EvaluationRepository } from '../../application/ports/repositories.ts';
import { HORIZONS, type Horizon } from '@smart-farm/shared/constants/status';
import { KEY_VIEWPOINT_IDS, VIEWPOINT_IDS } from '@smart-farm/shared/constants/viewpoints';
import { instantKey } from './keys.ts';
import { mainAggregate } from './main-table.ts';
import {
  batchGetItems,
  batchWriteItems,
  putItemIf,
  queryAll,
  transactWrite,
  type Database,
} from './operations.ts';

const evaluationPartition = (equipmentId: string): string => `EVAL#${equipmentId}`;
const evaluationSortKey = (
  result: Pick<EvaluationResult, 'viewpointId' | 'horizon' | 'periodDays'>,
): string => `${result.viewpointId}#${result.horizon}#${result.periodDays ?? 0}`;
const lastChangePartition = (equipmentId: string): string => `SCLAST#${equipmentId}`;
const historyPartition = (equipmentId: string, viewpointId: string): string =>
  `SCH#${equipmentId}#${viewpointId}`;
// 評価の種類ごとの変化（ADR-0033）は、最終ステータスの変化と別の PK に置く（最終ステータスの履歴の読み取りに、混ざらない）
const horizonLastChangePartition = (equipmentId: string): string => `SCHZLAST#${equipmentId}`;
const horizonHistoryPartition = (equipmentId: string, viewpointId: string, horizon: Horizon) =>
  `SCHZ#${equipmentId}#${viewpointId}#${horizon}`;
const lastChangeKey = (equipmentId: string, viewpointId: string, horizon: Horizon | undefined) =>
  horizon === undefined
    ? { pk: lastChangePartition(equipmentId), sk: viewpointId }
    : { pk: horizonLastChangePartition(equipmentId), sk: `${viewpointId}#${horizon}` };
const changeHistoryPartition = (
  equipmentId: string,
  viewpointId: string,
  horizon: Horizon | undefined,
): string =>
  horizon === undefined
    ? historyPartition(equipmentId, viewpointId)
    : horizonHistoryPartition(equipmentId, viewpointId, horizon);
// 日ごとの収穫数は、評価結果の PK（EVAL#）に足さない（`listLatest` が、同じ PK の全項目を評価結果として解釈するため）
const dailyHarvestPartition = (equipmentId: string): string => `HARVDAY#${equipmentId}`;
const DAILY_HARVEST_SORT_KEY = 'DAYS';

export function createEvaluationRepository(db: Database): EvaluationRepository {
  const evaluations = mainAggregate(db, EvaluationResultSchema);
  const changes = mainAggregate(db, StatusChangeEntrySchema);
  const dailyHarvests = mainAggregate(db, DailyHarvestRecordSchema);

  return {
    async saveLatest(result) {
      // 保存済みの結果の評価の日時が、これより新しければ、保存しない（遅れて終わった古い評価が、新しい結果を上書きしない。
      // 同じ日時は、上書きする）。評価の日時は、ISO 8601（UTC）の文字列で、辞書順が、時刻の順
      await putItemIf(
        db,
        db.tables.main,
        {
          pk: evaluationPartition(result.equipmentId),
          sk: evaluationSortKey(result),
          data: result,
        },
        {
          expression: 'attribute_not_exists(pk) OR #data.#evaluatedAt <= :evaluatedAt',
          names: { '#data': 'data', '#evaluatedAt': 'evaluatedAt' },
          values: { ':evaluatedAt': result.evaluatedAt },
        },
      );
    },
    async saveDailyHarvest(record) {
      // 保存済みの更新日時が、これより新しければ、保存しない（`saveLatest` と同じ。同じ日時は、上書きする）
      await putItemIf(
        db,
        db.tables.main,
        {
          pk: dailyHarvestPartition(record.equipmentId),
          sk: DAILY_HARVEST_SORT_KEY,
          data: record,
        },
        {
          expression: 'attribute_not_exists(pk) OR #data.#updatedAt <= :updatedAt',
          names: { '#data': 'data', '#updatedAt': 'updatedAt' },
          values: { ':updatedAt': record.updatedAt },
        },
      );
    },
    getDailyHarvest: (equipmentId) =>
      dailyHarvests.get(dailyHarvestPartition(equipmentId), DAILY_HARVEST_SORT_KEY),
    async listDailyHarvest(equipmentIds) {
      const unique = [...new Set(equipmentIds)];
      const items = await batchGetItems(
        db,
        db.tables.main,
        unique.map((equipmentId) => ({
          pk: dailyHarvestPartition(equipmentId),
          sk: DAILY_HARVEST_SORT_KEY,
        })),
        { consistent: false },
      );
      const records = new Map(
        items.map((item) => {
          const record = dailyHarvests.parse(item);
          return [record.equipmentId, record] as const;
        }),
      );
      return unique.flatMap((equipmentId) => records.get(equipmentId) ?? []);
    },
    getLatest: (equipmentId, viewpointId, horizon, periodDays) =>
      evaluations.get(
        evaluationPartition(equipmentId),
        evaluationSortKey({ viewpointId, horizon, periodDays }),
      ),
    listLatest: (equipmentId) => evaluations.list(evaluationPartition(equipmentId)),
    async appendStatusChange(entry) {
      // 最終の変化と履歴は、同時に書く（片方だけ残らない）
      const last = lastChangeKey(entry.equipmentId, entry.viewpointId, entry.horizon);
      await transactWrite(db, [
        changes.putOperation(last.pk, last.sk, entry),
        changes.putOperation(
          changeHistoryPartition(entry.equipmentId, entry.viewpointId, entry.horizon),
          instantKey(entry.changedAt),
          entry,
        ),
      ]);
    },
    getLastStatusChange(equipmentId, viewpointId, horizon) {
      const last = lastChangeKey(equipmentId, viewpointId, horizon);
      return changes.get(last.pk, last.sk);
    },
    listStatusChanges: (equipmentId, viewpointId, horizon) =>
      changes.list(changeHistoryPartition(equipmentId, viewpointId, horizon)),
    async deleteByEquipment(equipmentId) {
      // 最新の評価結果・最終の変化・観点ごとの変化の履歴の、すべての項目（キーだけ）を集めて、まとめて削除する
      const partitions = [
        evaluationPartition(equipmentId),
        lastChangePartition(equipmentId),
        ...VIEWPOINT_IDS.map((viewpointId) => historyPartition(equipmentId, viewpointId)),
        horizonLastChangePartition(equipmentId),
        ...KEY_VIEWPOINT_IDS.flatMap((viewpointId) =>
          HORIZONS.map((horizon) => horizonHistoryPartition(equipmentId, viewpointId, horizon)),
        ),
      ];
      const keys = (
        await Promise.all(partitions.map((partition) => queryAll(db, db.tables.main, partition)))
      ).flat();
      await batchWriteItems(db, db.tables.main, [
        ...keys.map((item) => ({ delete: { pk: item.pk, sk: item.sk } })),
        // 日ごとの収穫数（1 項目。キーが決まっているため、探さずに削除する）
        { delete: { pk: dailyHarvestPartition(equipmentId), sk: DAILY_HARVEST_SORT_KEY } },
      ]);
    },
  };
}
