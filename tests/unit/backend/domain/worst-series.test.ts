/**
 * ハウスの推移（設備ごとの集計。D-19）の単体テスト: 区間ごと・期間の値ごとに、判定後のステータスで最悪の設備を選ぶ。
 * 選び方は、ハウスの評価の結果（worst-result.test.ts）と同じ規則（「不明」を除く・同じ悪さは登録順で先頭）。
 */

import { describe, expect, it } from 'vitest';
import type { EvaluationStatus } from '../../../../src/shared/constants/status.ts';
import { getDefaultCriteria } from '../../../../src/shared/constants/default-criteria.ts';
import { toEquipmentId } from '../../../../src/shared/schemas/common.ts';
import type { SeriesMetric } from '../../../../src/shared/schemas/evaluation.ts';
import {
  computeMetricSeries,
  type SeriesResult,
} from '../../../../src/backend/domain/evaluation/series.ts';
import {
  aggregateWorstSeries,
  pickWorstIndex,
} from '../../../../src/backend/domain/evaluation/worst-series.ts';
import { getViewpointDefinition } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';
import { JST_OFFSET_MINUTES } from '../../../../src/shared/time.ts';
import { observation, SENSOR_ID } from '../../../support/builders.ts';

const AT = ['2026-10-08T15:00:00.000Z', '2026-10-09T15:00:00.000Z'];

function member(
  id: string,
  values: readonly (number | null)[],
  statuses: readonly EvaluationStatus[],
  periodValue: number | null,
  periodStatus: EvaluationStatus,
) {
  const metric: SeriesMetric = {
    metricId: 'temperatureCelsius',
    isPrimary: true,
    points: values.map((value, index) => ({ at: AT[index] ?? '', value })),
    average: periodValue,
    equipmentSeries: [],
  };
  const result: SeriesResult = {
    bucket: 'DAY',
    from: new Date(AT[0] ?? ''),
    metrics: [metric],
    bucketStatuses: statuses,
    periodStatus,
  };
  return { equipmentId: toEquipmentId(id), equipmentName: `設備${id}`, result };
}

describe('最悪の位置の選び方（pickWorstIndex）', () => {
  it('「不明」を除いて、最も悪い位置。同じ悪さは先頭', () => {
    expect(pickWorstIndex(['NORMAL', 'ERROR', 'CAUTION'])).toBe(1);
    expect(pickWorstIndex(['CAUTION', 'CAUTION', 'NORMAL'])).toBe(0);
    expect(pickWorstIndex(['UNKNOWN', 'NORMAL', 'UNKNOWN'])).toBe(1);
  });

  it('すべて「不明」なら、先頭', () => {
    expect(pickWorstIndex(['UNKNOWN', 'UNKNOWN'])).toBe(0);
  });
});

describe('配下の設備の推移から、ハウスの推移を求める（aggregateWorstSeries）', () => {
  it('区間ごとに、最悪の設備の値を採る。期間の値も、期間のステータスで最悪の設備の値', () => {
    const [metric] = aggregateWorstSeries([
      member('A', [40, 22], ['ERROR', 'NORMAL'], 31, 'ERROR'),
      member('B', [22, 40], ['NORMAL', 'ERROR'], 31, 'ERROR'),
    ]);

    expect(metric?.points.map((point) => point.value)).toEqual([40, 40]);
    expect(metric?.average).toBe(31);
    expect(
      metric?.equipmentSeries.map((item) => item.points.map((point) => point.isWorst)),
    ).toEqual([
      [true, false],
      [false, true],
    ]);
    // 期間の値は、同じ悪さなので、登録順で先頭の設備
    expect(metric?.equipmentSeries.map((item) => item.isWorstOfPeriod)).toEqual([true, false]);
  });

  it('「不明」の設備は、ほかの設備が判定できる区間では選ばない。すべて「不明」の区間は、先頭の設備の値', () => {
    const [metric] = aggregateWorstSeries([
      member('A', [50, 20], ['UNKNOWN', 'UNKNOWN'], null, 'UNKNOWN'),
      member('B', [22, 21], ['NORMAL', 'UNKNOWN'], 22, 'NORMAL'),
    ]);

    expect(metric?.points.map((point) => point.value)).toEqual([22, 20]);
    expect(metric?.average).toBe(22);
  });

  it('設備が 1 つだけなら、その設備の系列と同じで、設備ごとの系列は空', () => {
    const [metric] = aggregateWorstSeries([
      member('A', [40, null], ['ERROR', 'UNKNOWN'], 40, 'ERROR'),
    ]);

    expect(metric?.points.map((point) => point.value)).toEqual([40, null]);
    expect(metric?.average).toBe(40);
    expect(metric?.equipmentSeries).toEqual([]);
  });

  it('設備がなければ、空', () => {
    expect(aggregateWorstSeries([])).toEqual([]);
  });
});

describe('推移の区間ごとのステータス（computeMetricSeries の criteria）', () => {
  const NOW = new Date('2026-10-09T03:00:00.000Z');
  const definition = getViewpointDefinition('environmentalAdaptability');

  function run(withCriteria: boolean) {
    const at = '2026-10-09T02:00:00.000Z';
    const rows = [
      ['temperatureCelsius', 40],
      ['humidityPercent', 60],
      ['illuminanceLux', 30_000],
      ['co2Ppm', 900],
    ] as const;
    return computeMetricSeries({
      definition,
      observations: rows.map(([itemKey, value]) =>
        observation({ equipmentId: SENSOR_ID, itemKey, value, observedAt: at }),
      ),
      now: NOW,
      horizon: 'LONG',
      periodDays: 7,
      statusCodes: new Map(),
      expectedStreams: { robot: false, sensor: true },
      coverageSlotMinutes: 5,
      timeZoneOffsetMinutes: JST_OFFSET_MINUTES,
      ...(withCriteria ? { criteria: getDefaultCriteria('environmentalAdaptability') } : {}),
    });
  }

  it('判断基準を渡すと、評価と同じ判定で、区間ごと（データのない区間は不明）と期間のステータスを返す', () => {
    const result = run(true);

    expect(result.bucketStatuses).toEqual([
      'UNKNOWN',
      'UNKNOWN',
      'UNKNOWN',
      'UNKNOWN',
      'UNKNOWN',
      'UNKNOWN',
      'ERROR',
    ]);
    expect(result.periodStatus).toBe('ERROR');
  });

  it('判断基準を渡さなければ、すべて「不明」', () => {
    const result = run(false);

    expect(result.bucketStatuses.every((status) => status === 'UNKNOWN')).toBe(true);
    expect(result.periodStatus).toBe('UNKNOWN');
  });
});
