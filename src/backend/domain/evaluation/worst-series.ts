/**
 * ハウスの推移: 配下の設備ごとの推移から、最も悪い設備の系列を採る（D-19。FR-5.3、evaluation.md 1 章）。純粋関数。
 * ハウスの評価の結果（`worst-result.ts`）と同じ規則で、区間（時点）ごと、期間の値ごとに、観点のステータス（判定後。評価と同じ判定）で、
 * 最悪の設備を選ぶ: 「不明」は除き、悪い順は 異常 → 注意 → 正常。同じ悪さの設備が複数あるときは、登録順で先頭。
 * すべて「不明」の区間は、登録順で先頭の設備の値を採る（「不明」の設備の中で、優先する設備の規則は設けない）。
 * 最悪の設備は、区間ごとに 1 つ決め、その区間のすべてのメトリクスで、同じ設備の値を採る（メトリクスごとには選ばない）。
 * 設備ごとの系列（`equipmentSeries`）は、配下の設備が 2 つ以上のときだけ返す（1 つだけなら、ハウスの系列と同じため、空）。
 * 累積系の「合計」の指標も同じ（設備ごとの線。ハウス合計の線は作らない）。
 */

import { STATUS_SEVERITY, type EvaluationStatus } from '@smart-farm/shared/constants/status';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { SeriesMetric } from '@smart-farm/shared/schemas/evaluation';
import type { SeriesResult } from './series.ts';

/** 配下の設備 1 つの、名称と、推移（登録順に並べる）。 */
export interface MemberSeries {
  readonly equipmentId: EquipmentId;
  readonly equipmentName: string;
  readonly result: SeriesResult;
}

/**
 * ステータスの並びから、最悪の位置を選ぶ（`worst-result.ts` の `pickWorst` と同じ規則。位置は登録順）。
 * 「不明」を除いて最も悪いもの（同じ悪さは先頭）。すべて「不明」なら、先頭（0）。
 */
export function pickWorstIndex(statuses: readonly EvaluationStatus[]): number {
  let worstIndex = -1;
  let worstSeverity = 0;
  statuses.forEach((status, index) => {
    if (status !== 'UNKNOWN' && STATUS_SEVERITY[status] > worstSeverity) {
      worstIndex = index;
      worstSeverity = STATUS_SEVERITY[status];
    }
  });
  return worstIndex === -1 ? 0 : worstIndex;
}

/** 配下の設備の推移から、ハウスの推移のメトリクス（最悪の設備の系列と、設備ごとの系列）を求める。設備は、登録順。 */
export function aggregateWorstSeries(members: readonly MemberSeries[]): SeriesMetric[] {
  const first = members[0];
  if (first === undefined) {
    return [];
  }
  const bucketCount = first.result.bucketStatuses.length;
  // 区間ごとの最悪の設備の位置
  const worstOfBucket = Array.from({ length: bucketCount }, (_, bucketIndex) =>
    pickWorstIndex(members.map((member) => member.result.bucketStatuses[bucketIndex] ?? 'UNKNOWN')),
  );
  const worstOfPeriod = pickWorstIndex(members.map((member) => member.result.periodStatus));
  const showEquipmentSeries = members.length > 1;

  return first.result.metrics.map((metric, metricIndex): SeriesMetric => {
    const metricOf = (memberIndex: number): SeriesMetric | undefined =>
      members[memberIndex]?.result.metrics[metricIndex];
    return {
      metricId: metric.metricId,
      isPrimary: metric.isPrimary,
      points: metric.points.map((point, bucketIndex) => ({
        at: point.at,
        value: metricOf(worstOfBucket[bucketIndex] ?? 0)?.points[bucketIndex]?.value ?? null,
      })),
      average: metricOf(worstOfPeriod)?.average ?? null,
      equipmentSeries: showEquipmentSeries
        ? members.map((member, memberIndex) => ({
            equipmentId: member.equipmentId,
            equipmentName: member.equipmentName,
            points: (metricOf(memberIndex)?.points ?? []).map((point, bucketIndex) => ({
              ...point,
              isWorst: worstOfBucket[bucketIndex] === memberIndex,
            })),
            average: metricOf(memberIndex)?.average ?? null,
            isWorstOfPeriod: worstOfPeriod === memberIndex,
          }))
        : [],
    };
  });
}
