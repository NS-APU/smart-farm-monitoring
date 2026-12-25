/**
 * メトリクスの推移（UC-03）の算出（純粋関数）の単体テスト: 区間の決め方、区間ごとの集計、平均、欠損の扱い。
 * 観点の元データの項目（FR-6.4）も、ここで確認する。
 */

import { describe, expect, it } from 'vitest';
import { findItemDefinition } from '../../../../src/shared/constants/items.ts';
import { JST_OFFSET_MINUTES } from '../../../../src/shared/time.ts';
import {
  computeMetricSeries,
  planBuckets,
} from '../../../../src/backend/domain/evaluation/series.ts';
import { getViewpointDefinition } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';
import { viewpointSourceItemKeys } from '../../../../src/backend/domain/evaluation/viewpoints/source-items.ts';
import { VIEWPOINT_DEFINITIONS } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';
import { observation, SENSOR_ID } from '../../../support/builders.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** 2026-10-09 12:00 JST（03:00Z）。 */
const NOW = new Date('2026-10-09T03:00:00.000Z');

describe('区間の決め方（planBuckets）', () => {
  it('短期は、評価時刻を含む1時間を最後にした、24区間（1時間ごと）', () => {
    const plan = planBuckets(
      new Date('2026-10-09T03:30:00.000Z'),
      'SHORT',
      null,
      JST_OFFSET_MINUTES,
    );

    expect(plan.bucket).toBe('HOUR');
    expect(plan.starts).toHaveLength(24);
    expect(plan.starts.at(-1)?.toISOString()).toBe('2026-10-09T03:00:00.000Z');
    expect(plan.starts[0]?.toISOString()).toBe('2026-10-08T04:00:00.000Z');
  });

  it('長期の当日（1日）も、1時間ごとの24区間', () => {
    const plan = planBuckets(NOW, 'LONG', 1, JST_OFFSET_MINUTES);

    expect(plan.bucket).toBe('HOUR');
    expect(plan.starts).toHaveLength(24);
  });

  it.each([7, 30, 60, 90] as const)(
    '長期の直近%s日は、日本時間の日ごとの区間（最後は今日）',
    (days) => {
      const plan = planBuckets(NOW, 'LONG', days, JST_OFFSET_MINUTES);

      expect(plan.bucket).toBe('DAY');
      expect(plan.starts).toHaveLength(days);
      // 今日（2026-10-09 JST）の開始 = 2026-10-08T15:00Z
      expect(plan.starts.at(-1)?.toISOString()).toBe('2026-10-08T15:00:00.000Z');
      expect(plan.starts[0]?.getTime()).toBe(
        Date.parse('2026-10-08T15:00:00.000Z') - (days - 1) * DAY_MS,
      );
    },
  );

  it('日本時間 0:00 ちょうどは、新しい日の開始。その1ミリ秒前は前の日', () => {
    const atMidnight = planBuckets(
      new Date('2026-10-08T15:00:00.000Z'),
      'LONG',
      7,
      JST_OFFSET_MINUTES,
    );
    const beforeMidnight = planBuckets(
      new Date('2026-10-08T14:59:59.999Z'),
      'LONG',
      7,
      JST_OFFSET_MINUTES,
    );

    expect(atMidnight.starts.at(-1)?.toISOString()).toBe('2026-10-08T15:00:00.000Z');
    expect(beforeMidnight.starts.at(-1)?.toISOString()).toBe('2026-10-07T15:00:00.000Z');
  });

  it('期間の指定がない長期は、1日として扱う', () => {
    const plan = planBuckets(NOW, 'LONG', null, JST_OFFSET_MINUTES);

    expect(plan.bucket).toBe('DAY');
    expect(plan.starts).toHaveLength(1);
  });
});

describe('区間ごとのメトリクス（computeMetricSeries）', () => {
  const environmental = getViewpointDefinition('environmentalAdaptability');
  const base = {
    definition: environmental,
    now: NOW,
    statusCodes: new Map(),
    expectedStreams: { robot: false, sensor: true },
    coverageSlotMinutes: 15,
    timeZoneOffsetMinutes: JST_OFFSET_MINUTES,
  };

  function temperature(value: number | null, hoursBefore: number, extra = {}) {
    return observation({
      equipmentId: SENSOR_ID,
      itemKey: 'temperatureCelsius',
      value,
      observedAt: new Date(NOW.getTime() - hoursBefore * HOUR_MS).toISOString(),
      ...extra,
    });
  }

  it('観測値を区間に振り分け、区間にデータがなければ欠損（null）。短期の期間の値は、診断と同じ集計（状態値は最新）', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'SHORT',
      periodDays: null,
      observations: [temperature(10, 1), temperature(15, 0.75), temperature(40, 5)],
    });

    const metric = result.metrics.find((item) => item.metricId === 'temperatureCelsius');
    expect(result.bucket).toBe('HOUR');
    // 同じ区間（02:00Z〜03:00Z）の 10 と 15 は、短期の集計（状態値は最新）で 15
    expect(metric?.points.filter((point) => point.value !== null)).toEqual([
      { at: '2026-10-08T22:00:00.000Z', value: 40 },
      { at: '2026-10-09T02:00:00.000Z', value: 15 },
    ]);
    // 期間の値は、区間の値の平均（27.5）ではなく、期間の全体の、短期の集計（状態値は最新）
    expect(metric?.average).toBe(15);
    expect(metric?.isPrimary).toBe(true);
    expect(result.from.toISOString()).toBe('2026-10-08T04:00:00.000Z');
  });

  it('長期（日ごと）の状態値は、区間内の平均', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [temperature(10, 1), temperature(20, 2), temperature(30, 30)],
    });

    const metric = result.metrics.find((item) => item.metricId === 'temperatureCelsius');
    expect(metric?.points.at(-1)).toEqual({ at: '2026-10-08T15:00:00.000Z', value: 15 });
    expect(metric?.points.at(-2)).toEqual({ at: '2026-10-07T15:00:00.000Z', value: 30 });
  });

  it('期間の外（前・後）の観測値は使わない', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'SHORT',
      periodDays: null,
      observations: [temperature(99, 30), temperature(98, -1)],
    });

    expect(
      result.metrics.every((metric) => metric.points.every((point) => point.value === null)),
    ).toBe(true);
    expect(result.metrics.every((metric) => metric.average === null)).toBe(true);
  });

  it('観測値が1件もなくても、区間の数だけ欠損の点を返す（0 で代用しない）', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 30,
      observations: [],
    });

    expect(result.metrics).toHaveLength(environmental.detailMetrics.length);
    expect(result.metrics[0]?.points).toHaveLength(30);
    expect(result.metrics[0]?.points.every((point) => point.value === null)).toBe(true);
  });

  it('割合の指標の期間の値は、日ごとの値の平均ではなく、期間の全体に算出式を当てた値（診断の値と同じ）', () => {
    const result = computeMetricSeries({
      ...base,
      definition: getViewpointDefinition('harvestAccuracy'),
      expectedStreams: { robot: true, sensor: false },
      horizon: 'LONG',
      periodDays: 7,
      observations: [
        // 1 日目: 収穫数 100・傷つけ 5（可販果率 95）。2 日目: 収穫数 +900・傷つけ なし（可販果率 100）
        observation({
          itemKey: 'harvestCount',
          value: 100,
          observedAt: '2026-10-07T01:00:00.000Z',
        }),
        observation({
          itemKey: 'damagedFruitCount',
          value: 5,
          observedAt: '2026-10-07T01:00:00.000Z',
        }),
        observation({
          itemKey: 'wrongHarvestCount',
          value: 0,
          observedAt: '2026-10-07T01:00:00.000Z',
        }),
        observation({
          itemKey: 'harvestCount',
          value: 1000,
          observedAt: '2026-10-08T01:00:00.000Z',
        }),
        observation({
          itemKey: 'damagedFruitCount',
          value: 0,
          observedAt: '2026-10-08T01:00:00.000Z',
        }),
        observation({
          itemKey: 'wrongHarvestCount',
          value: 0,
          observedAt: '2026-10-08T01:00:00.000Z',
        }),
      ],
    });

    const metric = result.metrics.find((item) => item.metricId === 'marketableFruitRatePercent');
    expect(
      metric?.points.filter((point) => point.value !== null).map((point) => point.value),
    ).toEqual([95, 100]);
    // 日ごとの平均は 97.5。期間の全体は、収穫数 1000・損失 5 で 99.5
    expect(metric?.average).toBe(99.5);
  });

  it('長期の状態値の期間の値は、期間の全体の平均（日ごとの平均の平均ではない）', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [
        temperature(10, 49),
        temperature(10, 48.5),
        temperature(10, 48.25),
        temperature(30, 1),
      ],
    });

    const metric = result.metrics.find((item) => item.metricId === 'temperatureCelsius');
    // 日ごとの平均は 10 と 30（平均 20）。期間の全体の平均は (10 × 3 + 30) ÷ 4
    expect(metric?.average).toBe(15);
  });

  it('割合の指標は、区間に、分子・分母の両方がなければ欠損', () => {
    const result = computeMetricSeries({
      ...base,
      definition: getViewpointDefinition('harvestAccuracy'),
      expectedStreams: { robot: true, sensor: false },
      horizon: 'SHORT',
      periodDays: null,
      observations: [
        observation({
          itemKey: 'harvestCount',
          value: 100,
          observedAt: '2026-10-09T02:10:00.000Z',
        }),
        // 同じ区間（02:00Z）に、分子の項目がないため、可販果率は算出できない
        observation({ itemKey: 'harvestCount', value: 50, observedAt: '2026-10-09T01:10:00.000Z' }),
        observation({
          itemKey: 'damagedFruitCount',
          value: 1,
          observedAt: '2026-10-09T01:20:00.000Z',
        }),
        observation({
          itemKey: 'wrongHarvestCount',
          value: 1,
          observedAt: '2026-10-09T01:30:00.000Z',
        }),
      ],
    });

    const metric = result.metrics.find((item) => item.metricId === 'marketableFruitRatePercent');
    expect(metric?.points.filter((point) => point.value !== null)).toEqual([
      { at: '2026-10-09T01:00:00.000Z', value: 96 },
    ]);
  });
});

describe('区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26）', () => {
  const durability = getViewpointDefinition('durability');
  const base = {
    definition: durability,
    now: NOW,
    statusCodes: new Map(),
    expectedStreams: { robot: true, sensor: false },
    coverageSlotMinutes: 15,
    timeZoneOffsetMinutes: JST_OFFSET_MINUTES,
  };

  function operating(value: number, observedAt: string) {
    return observation({ itemKey: 'operatingHours', value, observedAt });
  }

  function operatingPoints(result: ReturnType<typeof computeMetricSeries>) {
    return result.metrics
      .find((item) => item.metricId === 'operatingHours')
      ?.points.filter((point) => point.value !== null);
  }

  it('区間の値は、前の区間の最後の値を基準にした増分（累積の値の全体を、区間の値にしない）。値が減ったら、リセット', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [
        operating(6, '2026-10-07T01:00:00.000Z'),
        operating(10, '2026-10-08T01:00:00.000Z'),
        operating(4, '2026-10-09T01:00:00.000Z'),
      ],
    });

    expect(operatingPoints(result)).toEqual([
      { at: '2026-10-06T15:00:00.000Z', value: 6 },
      { at: '2026-10-07T15:00:00.000Z', value: 4 },
      { at: '2026-10-08T15:00:00.000Z', value: 4 },
    ]);
  });

  it('累積の項目の期間の値は、期間の全体の増分（区間の値の平均ではなく、合計）', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [
        operating(6, '2026-10-07T01:00:00.000Z'),
        operating(10, '2026-10-08T01:00:00.000Z'),
        operating(4, '2026-10-09T01:00:00.000Z'),
      ],
    });

    // 区間の値は 6・4・4（平均は約 4.67）。期間の全体: 0→6→10、リセットして 4 で、増分の合計 14
    expect(result.metrics.find((item) => item.metricId === 'operatingHours')?.average).toBe(14);
  });

  it('データのない区間をまたいでも、基準は、その前の最後の値（空の区間は、欠損のまま）', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [
        operating(6, '2026-10-07T01:00:00.000Z'),
        operating(20, '2026-10-09T01:00:00.000Z'),
      ],
    });

    expect(operatingPoints(result)).toEqual([
      { at: '2026-10-06T15:00:00.000Z', value: 6 },
      { at: '2026-10-08T15:00:00.000Z', value: 14 },
    ]);
  });

  it('期間の前の値（priorObservations）を、最初の区間の基準にする', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 1,
      priorObservations: [operating(100, '2026-10-01T00:00:00.000Z')],
      observations: [
        operating(103, '2026-10-08T05:00:00.000Z'),
        operating(110, '2026-10-08T06:00:00.000Z'),
      ],
    });

    expect(operatingPoints(result)).toEqual([
      { at: '2026-10-08T05:00:00.000Z', value: 3 },
      { at: '2026-10-08T06:00:00.000Z', value: 7 },
    ]);
  });

  it('取得元は、推移の期間の全体で決める。自動があれば、手動だけの区間は、欠損のまま（手動で補わない）', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [
        operating(6, '2026-10-07T01:00:00.000Z'),
        observation({
          itemKey: 'operatingHours',
          value: 20,
          source: 'MANUAL',
          observedAt: '2026-10-08T01:00:00.000Z',
        }),
      ],
    });

    expect(operatingPoints(result)).toEqual([{ at: '2026-10-06T15:00:00.000Z', value: 6 }]);
  });

  it('期間の全体に自動がなければ、手動だけで、増分を求める', () => {
    const manual = (value: number, observedAt: string) =>
      observation({ itemKey: 'operatingHours', value, source: 'MANUAL', observedAt });
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [manual(6, '2026-10-07T01:00:00.000Z'), manual(10, '2026-10-08T01:00:00.000Z')],
    });

    expect(operatingPoints(result)).toEqual([
      { at: '2026-10-06T15:00:00.000Z', value: 6 },
      { at: '2026-10-07T15:00:00.000Z', value: 4 },
    ]);
  });

  it('区間をまたぐ基準も、取得元ごとに引き継ぐ（間の手動入力は、自動の基準にならない）', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 7,
      observations: [
        operating(100, '2026-10-06T01:00:00.000Z'),
        observation({
          itemKey: 'operatingHours',
          value: 5000,
          source: 'MANUAL',
          observedAt: '2026-10-07T01:00:00.000Z',
        }),
        operating(160, '2026-10-08T01:00:00.000Z'),
      ],
    });

    // 手動の 5,000 を基準にすると、160 は、リセットとみなされ、160 になる。自動だけなら、100 → 160 の 60
    expect(operatingPoints(result)).toEqual([
      { at: '2026-10-05T15:00:00.000Z', value: 100 },
      { at: '2026-10-07T15:00:00.000Z', value: 60 },
    ]);
  });

  it('期間の前の値がなければ、0 から始まるとみなす', () => {
    const result = computeMetricSeries({
      ...base,
      horizon: 'LONG',
      periodDays: 1,
      observations: [operating(3, '2026-10-08T05:00:00.000Z')],
    });

    expect(operatingPoints(result)).toEqual([{ at: '2026-10-08T05:00:00.000Z', value: 3 }]);
  });
});

describe('観点の元データの項目（viewpointSourceItemKeys）', () => {
  it('観点の入力のうち、項目カタログにある項目を返す（環境適応性は、判定する環境の4項目）', () => {
    expect(viewpointSourceItemKeys(getViewpointDefinition('environmentalAdaptability'))).toEqual([
      'temperatureCelsius',
      'humidityPercent',
      'illuminanceLux',
      'co2Ppm',
    ]);
    expect(viewpointSourceItemKeys(getViewpointDefinition('harvestSpeed'))).toEqual([
      'harvestOperatingHours',
      'travelStoppedHours',
      'harvestCount',
      'statusCode',
    ]);
  });

  it('入力が集計値のみの観点（データ活用度合い）は、すべての観測値が対象（null）', () => {
    expect(viewpointSourceItemKeys(getViewpointDefinition('dataUtilization'))).toBeNull();
  });

  it('すべての観点の元データの項目は、項目カタログにある', () => {
    for (const definition of VIEWPOINT_DEFINITIONS) {
      const keys = viewpointSourceItemKeys(definition);
      if (keys !== null) {
        expect(keys.length).toBeGreaterThan(0);
        expect(keys.every((key) => findItemDefinition(key) !== undefined)).toBe(true);
      }
    }
  });
});
