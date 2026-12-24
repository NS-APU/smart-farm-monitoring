/**
 * 介入記録の集計（FR-10.4。evaluation.md 9 章。ADR-0036 D-2・D-3）。純粋な関数（入出力なし）。
 * - 経過時間 = 終了 − 開始、人時 = 作業人数 × 経過時間、作業時間 = 経過時間 − 待ち時間
 * - 待ち時間が未入力の記録は、作業時間の集計に混ぜない（対象の記録だけで割り、対象の件数を示す）
 * - 検知から着手までの時間は、通知つきの記録だけ。開始が通知の作成より前（負の値）の記録は、除いて、除いた件数を示す
 * - 記録者は、集計に使わない（個人別の集計はしない）
 */

import { MS_PER_MINUTE, MINUTES_PER_HOUR } from '@smart-farm/shared/time';
import type { NotificationId } from '@smart-farm/shared/schemas/common';
import {
  INTERVENTION_KINDS,
  INTERVENTION_WORK_TYPES,
  interventionElapsedMinutes,
  type Intervention,
} from '@smart-farm/shared/schemas/intervention';
import type {
  InterventionMetrics,
  InterventionSummaryResponse,
} from '@smart-farm/shared/schemas/intervention-api';

/** 1 つの記録の、導出した値。 */
interface DerivedValues {
  readonly elapsedMinutes: number;
  readonly workerHours: number;
  /** 待ち時間が未入力（不明）なら undefined。 */
  readonly workMinutes: number | undefined;
  /** 通知なしなら undefined（対象外）。通知の作成日時を読めない・負の値のときは、`excluded`。 */
  readonly detection: { readonly minutes: number } | { readonly excluded: true } | undefined;
}

function derive(
  intervention: Intervention,
  notificationCreatedAt: ReadonlyMap<NotificationId, string>,
): DerivedValues {
  const elapsedMinutes = interventionElapsedMinutes(intervention);
  let detection: DerivedValues['detection'];
  if (intervention.notificationId !== undefined) {
    const createdAt = notificationCreatedAt.get(intervention.notificationId);
    const minutes =
      createdAt === undefined
        ? Number.NaN
        : (Date.parse(intervention.startedAt) - Date.parse(createdAt)) / MS_PER_MINUTE;
    detection = minutes >= 0 ? { minutes } : { excluded: true };
  }
  return {
    elapsedMinutes,
    workerHours: (intervention.workerCount * elapsedMinutes) / MINUTES_PER_HOUR,
    workMinutes:
      intervention.waitMinutes === undefined
        ? undefined
        : elapsedMinutes - intervention.waitMinutes,
    detection,
  };
}

function averageOf(total: number, count: number): number | null {
  return count === 0 ? null : total / count;
}

/** 記録の集まりの指標を求める。 */
export function computeInterventionMetrics(
  interventions: readonly Intervention[],
  notificationCreatedAt: ReadonlyMap<NotificationId, string>,
): InterventionMetrics {
  let elapsedTotal = 0;
  let workerHours = 0;
  let workTotal = 0;
  let workCount = 0;
  let detectionTotal = 0;
  let detectionCount = 0;
  let detectionExcluded = 0;
  for (const intervention of interventions) {
    const derived = derive(intervention, notificationCreatedAt);
    elapsedTotal += derived.elapsedMinutes;
    workerHours += derived.workerHours;
    if (derived.workMinutes !== undefined) {
      workTotal += derived.workMinutes;
      workCount += 1;
    }
    if (derived.detection !== undefined) {
      if ('minutes' in derived.detection) {
        detectionTotal += derived.detection.minutes;
        detectionCount += 1;
      } else {
        detectionExcluded += 1;
      }
    }
  }
  return {
    count: interventions.length,
    elapsedMinutes: { total: elapsedTotal, average: averageOf(elapsedTotal, interventions.length) },
    workerHours,
    workMinutes: {
      total: workTotal,
      average: averageOf(workTotal, workCount),
      targetCount: workCount,
    },
    detectionToStart: {
      total: detectionTotal,
      average: averageOf(detectionTotal, detectionCount),
      targetCount: detectionCount,
      excludedCount: detectionExcluded,
    },
  };
}

function groupBy<Key extends string>(
  interventions: readonly Intervention[],
  keyOf: (intervention: Intervention) => Key,
): Map<Key, Intervention[]> {
  const groups = new Map<Key, Intervention[]>();
  for (const intervention of interventions) {
    const key = keyOf(intervention);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [intervention]);
    } else {
      group.push(intervention);
    }
  }
  return groups;
}

export interface InterventionSummaryInput {
  readonly interventions: readonly Intervention[];
  /** 通知の ID → 作成日時（検知から着手までの時間に使う）。 */
  readonly notificationCreatedAt: ReadonlyMap<NotificationId, string>;
  readonly period: InterventionSummaryResponse['period'];
  /** 推移の区間の開始（古い順）。最後の区間は、期間の終わりまで。 */
  readonly bucketStarts: readonly Date[];
}

/** 集計の応答を作る。 */
export function summarizeInterventions(
  input: InterventionSummaryInput,
): InterventionSummaryResponse {
  const { interventions, notificationCreatedAt } = input;
  const metricsOf = (group: readonly Intervention[]): InterventionMetrics =>
    computeInterventionMetrics(group, notificationCreatedAt);

  const byKind = groupBy(interventions, (intervention) => intervention.kind);
  const byWorkType = groupBy(interventions, (intervention) => intervention.workType);
  const byEquipment = groupBy(interventions, (intervention) => intervention.equipmentId);

  // 推移: 開始日時が、区間の開始以後で、次の区間の開始より前の記録（最後の区間は、期間の終わりまで）
  const startMs = input.bucketStarts.map((start) => start.getTime());
  const buckets: Intervention[][] = input.bucketStarts.map(() => []);
  for (const intervention of interventions) {
    const startedMs = Date.parse(intervention.startedAt);
    let index = startMs.length - 1;
    while (index >= 0 && (startMs[index] ?? Number.POSITIVE_INFINITY) > startedMs) {
      index -= 1;
    }
    if (index >= 0) {
      buckets[index]?.push(intervention);
    }
  }

  return {
    period: input.period,
    total: metricsOf(interventions),
    // 定義の順（種別・作業内容）。記録のあるものだけ
    byKind: INTERVENTION_KINDS.flatMap((kind) => {
      const group = byKind.get(kind);
      return group === undefined ? [] : [{ kind, ...metricsOf(group) }];
    }),
    byWorkType: INTERVENTION_WORK_TYPES.flatMap((workType) => {
      const group = byWorkType.get(workType);
      return group === undefined ? [] : [{ workType, ...metricsOf(group) }];
    }),
    // 設備別: 回数の多い順（同じなら設備 ID の昇順）
    byEquipment: [...byEquipment.entries()]
      .map(([equipmentId, group]) => ({ equipmentId, ...metricsOf(group) }))
      .sort(
        (left, right) =>
          right.count - left.count ||
          (left.equipmentId < right.equipmentId
            ? -1
            : left.equipmentId > right.equipmentId
              ? 1
              : 0),
      ),
    trend: input.bucketStarts.map((start, index) => ({
      startsAt: start.toISOString(),
      ...metricsOf(buckets[index] ?? []),
    })),
  };
}
