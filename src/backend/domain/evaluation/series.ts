/**
 * メトリクスの推移（時系列。FR-6.5、UC-03）の算出（純粋関数）。
 * 期間を区間（バケット）に区切り、区間ごとに、評価と同じ集計・算出式でメトリクスを求める。
 * - 短期視点・当日: 直近24時間の1時間ごと（短期の集計＝状態値は最新）。直近7日以上: 日本時間の日ごと（長期の集計）
 * - 区間にデータがない・算出できないメトリクスは、欠損（null）。0 で代用しない
 * - 期間の値は、診断と同じ集計・算出式を、推移の期間の全体（最初の区間の開始から評価時刻まで）に当てた値（D-25。区間の値の平均ではない）
 * - 累積の項目（収穫数・稼働時間など）の区間の値は、区間内の増分の合計。基準は、前の区間までの最後の値（なければ、期間の前の値。D-26）
 * - 累積の項目の取得元（自動を優先。D-26）は、区間ごとではなく、推移の期間の全体で、設備・項目ごとに決める（区間ごとに取得元が変わらない）
 * - 判断基準を渡すと、区間ごと・期間の全体の、観点のステータス（評価と同じ判定。`evaluateHorizon`）も返す。
 *   ハウスの推移が、配下の設備のうち最も悪いものを採る（`worst-series.ts`）ための材料
 */

import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import type { Horizon, PeriodDays } from '@smart-farm/shared/constants/status';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import type { ViewpointCriteria } from '@smart-farm/shared/schemas/criteria';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import type { SeriesMetric } from '@smart-farm/shared/schemas/evaluation';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { Measures, ViewpointDefinition } from './definition.ts';
import { evaluateHorizon } from './engine.ts';
import {
  aggregateMeasures,
  autoCumulativeKeysIn,
  latestBaselineObservations,
  type CoverageEquipment,
  type ExpectedStreams,
} from './measures.ts';

/** 短期・当日の推移の区間の数（24時間）。 */
const HOURLY_BUCKET_COUNT = 24;

export type SeriesBucket = 'HOUR' | 'DAY';

export interface BucketPlan {
  readonly bucket: SeriesBucket;
  /** 各区間の開始（古い順）。最後の区間は、評価時刻を含む区間（途中まで）。 */
  readonly starts: readonly Date[];
}

/** 視点・期間に応じた区間を決める。 */
export function planBuckets(
  now: Date,
  horizon: Horizon,
  periodDays: PeriodDays | null,
  timeZoneOffsetMinutes: number,
): BucketPlan {
  const nowMs = now.getTime();
  if (horizon === 'SHORT' || periodDays === 1) {
    const currentStart = Math.floor(nowMs / MS_PER_HOUR) * MS_PER_HOUR;
    return {
      bucket: 'HOUR',
      starts: Array.from(
        { length: HOURLY_BUCKET_COUNT },
        (_, index) => new Date(currentStart - (HOURLY_BUCKET_COUNT - 1 - index) * MS_PER_HOUR),
      ),
    };
  }
  const days = periodDays ?? 1;
  const offsetMs = timeZoneOffsetMinutes * MS_PER_MINUTE;
  const todayStart = Math.floor((nowMs + offsetMs) / MS_PER_DAY) * MS_PER_DAY - offsetMs;
  return {
    bucket: 'DAY',
    starts: Array.from(
      { length: days },
      (_, index) => new Date(todayStart - (days - 1 - index) * MS_PER_DAY),
    ),
  };
}

export interface SeriesInput {
  readonly definition: ViewpointDefinition;
  /** 評価の単位の観測値（区間の全体を含む）。 */
  readonly observations: readonly Observation[];
  /** 累積の項目の基準にする、最初の区間より前の観測値（設備・項目ごとの、直前の値。D-26）。 */
  readonly priorObservations?: readonly Observation[];
  readonly now: Date;
  readonly horizon: Horizon;
  readonly periodDays: PeriodDays | null;
  readonly statusCodes: ReadonlyMap<string, StatusCodeDefinition>;
  readonly expectedStreams: ExpectedStreams;
  readonly coverageSlotMinutes: number;
  /** データ活用度合いを、設備ごとの間隔で数える設備（`AggregationInput.coverageEquipment`）。 */
  readonly coverageEquipment?: readonly CoverageEquipment[];
  /** 手動入力のスロットを数え始める下限（`AggregationInput.coverageManualSince`）。 */
  readonly coverageManualSince?: Date;
  readonly timeZoneOffsetMinutes: number;
  /** 判定に使う判断基準。省略すると、ステータス（`bucketStatuses`・`periodStatus`）は求めず、すべて「不明」。 */
  readonly criteria?: ViewpointCriteria;
}

export interface SeriesResult {
  readonly bucket: SeriesBucket;
  /** 推移の期間の開始（最初の区間の開始）。終了は評価時刻。 */
  readonly from: Date;
  readonly metrics: SeriesMetric[];
  /** 区間ごとの観点のステータス（`metrics` の点と同じ順。評価と同じ判定。判断基準を渡さなければ、すべて「不明」）。 */
  readonly bucketStatuses: readonly EvaluationStatus[];
  /** 期間の全体のステータス（`metrics` の期間の値の判定）。 */
  readonly periodStatus: EvaluationStatus;
}

/** 集計から、観点のステータスを求める（評価と同じ判定。判断基準がなければ「不明」）。 */
function statusOf(input: SeriesInput, measures: Measures): EvaluationStatus {
  return input.criteria === undefined
    ? 'UNKNOWN'
    : evaluateHorizon({
        definition: input.definition,
        measures,
        criteria: input.criteria,
        horizon: input.horizon,
      }).status;
}

export function computeMetricSeries(input: SeriesInput): SeriesResult {
  const { definition, now } = input;
  const plan = planBuckets(now, input.horizon, input.periodDays, input.timeZoneOffsetMinutes);
  const unitMs = plan.bucket === 'HOUR' ? MS_PER_HOUR : MS_PER_DAY;
  const firstStartMs = plan.starts[0]?.getTime() ?? now.getTime();

  // 観測値を、区間ごとに振り分ける（区間ごとに全件を走査しない）
  const groups: Observation[][] = plan.starts.map(() => []);
  for (const observation of input.observations) {
    const index = Math.floor((Date.parse(observation.observedAt) - firstStartMs) / unitMs);
    groups[index]?.push(observation);
  }

  // 累積の項目の取得元（自動があれば自動）は、推移の期間の全体で決める（D-26）
  const autoCumulativeKeys = autoCumulativeKeysIn(input.observations, new Date(firstStartMs), now);

  // 累積の項目の基準: 区間ごとに、前の区間までの最後の値を引き継ぐ（区間ごとに、過去の全件を走査しない）
  let baselines: readonly Observation[] = input.priorObservations ?? [];
  const bucketStatuses: EvaluationStatus[] = [];
  const metricValues = plan.starts.map((start, index) => {
    const isLast = index === plan.starts.length - 1;
    const to = isLast ? now : new Date(start.getTime() + unitMs - 1);
    const bucketObservations = groups[index] ?? [];
    const measures = aggregateMeasures({
      observations: bucketObservations,
      priorObservations: baselines,
      autoCumulativeKeys,
      horizon: input.horizon,
      from: start,
      to,
      // 区間の終了より後に受信した値（遅延）も、現在までに受信済みなら、その区間の値として使う
      knownAt: now,
      statusCodes: input.statusCodes,
      expectedStreams: input.expectedStreams,
      coverageSlotMinutes: input.coverageSlotMinutes,
      ...omitUndefined({
        coverageEquipment: input.coverageEquipment,
        coverageManualSince: input.coverageManualSince,
      }),
    });
    baselines = latestBaselineObservations(
      [...baselines, ...bucketObservations],
      start.getTime() + unitMs,
      now.getTime(),
    );
    bucketStatuses.push(statusOf(input, measures));
    return definition.computeMetrics(measures.values);
  });

  // 期間の値: 期間の全体を 1 つの区間として、区間ごとと同じ集計・算出式で求める（診断の値と同じ算出式。D-25）
  const periodMeasures = aggregateMeasures({
    observations: input.observations,
    priorObservations: input.priorObservations ?? [],
    autoCumulativeKeys: autoCumulativeKeys,
    horizon: input.horizon,
    from: new Date(firstStartMs),
    to: now,
    knownAt: now,
    statusCodes: input.statusCodes,
    expectedStreams: input.expectedStreams,
    coverageSlotMinutes: input.coverageSlotMinutes,
    ...omitUndefined({
      coverageEquipment: input.coverageEquipment,
      coverageManualSince: input.coverageManualSince,
    }),
  });
  const periodValues = definition.computeMetrics(periodMeasures.values);

  const metrics = definition.detailMetrics.map((metricId): SeriesMetric => {
    const values = metricValues.map((computed) => computed[metricId] ?? null);
    return {
      metricId,
      isPrimary: definition.dashboardMetrics.includes(metricId),
      points: plan.starts.map((start, index) => ({
        at: start.toISOString(),
        value: values[index] ?? null,
      })),
      average: periodValues[metricId] ?? null,
      equipmentSeries: [],
    };
  });
  return {
    bucket: plan.bucket,
    from: new Date(firstStartMs),
    metrics,
    bucketStatuses,
    periodStatus: statusOf(input, periodMeasures),
  };
}
