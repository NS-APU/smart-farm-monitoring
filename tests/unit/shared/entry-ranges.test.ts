import { describe, expect, it } from 'vitest';
import { findEntrySliderRange } from '../../../src/shared/constants/entry-ranges.ts';
import { manualMaxOf } from '../../../src/shared/constants/items.ts';
import { MANUAL_INPUT_CATEGORIES, itemsOfCategory } from '../../../src/shared/constants/items.ts';

/**
 * データ入力のスライダーの範囲の目安が、手動入力できる数値の項目をすべて覆い、
 * 保存できる範囲（最小・手動入力の上限）と、食い違わないこと。項目を足したときの、定義の漏れ・ずれを検出する。
 */
describe('データ入力のスライダーの範囲の目安', () => {
  const numeric = MANUAL_INPUT_CATEGORIES.flatMap((category) =>
    itemsOfCategory(category).filter(
      (item) => item.origins.includes('MANUAL') && item.valueType !== 'string',
    ),
  ).filter((item) => item.category !== 'SATISFACTION');

  it('確認の前提: 手動入力できる数値の項目（満足度を除く）が、複数ある', () => {
    expect(numeric.length).toBeGreaterThanOrEqual(20);
  });

  it.each(numeric.map((item) => [item.itemKey, item] as const))(
    '%s: 範囲の目安があり、保存できる範囲に収まる。整数の項目の目盛りは整数',
    (_key, item) => {
      const range = findEntrySliderRange(item.itemKey);

      expect(range, `${item.itemKey} の範囲の目安がありません`).toBeDefined();
      if (range === undefined) {
        return;
      }
      expect(range.min).toBeLessThan(range.max);
      expect(range.step).toBeGreaterThan(0);
      if (item.min !== undefined) {
        expect(range.min).toBeGreaterThanOrEqual(item.min);
      }
      const limit = manualMaxOf(item);
      if (limit !== undefined) {
        expect(range.max).toBeLessThanOrEqual(limit);
      }
      if (item.valueType === 'integer') {
        expect(Number.isInteger(range.step)).toBe(true);
      }
    },
  );

  it('数値でない項目（ステータスコード・満足度）は、範囲の目安を持たない', () => {
    expect(findEntrySliderRange('statusCode')).toBeUndefined();
    expect(findEntrySliderRange('satisfaction.safety')).toBeUndefined();
  });

  it('ステッパーの刻み（ロボット・環境センサーの項目）が、定めた値である', () => {
    const steps = {
      operationMinutes: 1,
      operationStepCount: 1,
      operationErrorCount: 1,
      harvestCount: 1,
      harvestSecondsPerFruit: 0.1,
      harvestAttemptCount: 1,
      harvestSuccessCount: 1,
      damagedFruitCount: 1,
      misrecognitionCount: 1,
      wrongHarvestCount: 1,
      missedFruitCount: 1,
      operatingHours: 0.01,
      standbyHours: 0.01,
      harvestOperatingHours: 0.01,
      travelStoppedHours: 0.01,
      emergencyStopCount: 1,
      nearMissCount: 1,
      robotCostYenPerHour: 100,
      laborCostYenPerHour: 1,
      maintenanceCostYen: 10,
      electricityCostYen: 10,
      failureCount: 1,
      recoveryMinutes: 1,
      temperatureCelsius: 0.1,
      humidityPercent: 0.1,
      illuminanceLux: 10,
      co2Ppm: 10,
    };

    expect(
      Object.fromEntries(
        Object.keys(steps).map((itemKey) => [itemKey, findEntrySliderRange(itemKey)?.step]),
      ),
    ).toEqual(steps);
  });
  it('範囲（最小・最大）が、確認の記入で確定した値である（ロボットコスト・人件費は現状の範囲で確定。メンテナンス費・電気代は、単位を円／時間にそろえ、ロボットコストと同じ上限）', () => {
    const ranges = {
      operationMinutes: [0, 120],
      operationStepCount: [0, 100],
      operationErrorCount: [0, 100],
      harvestCount: [0, 10000],
      harvestSecondsPerFruit: [0, 1800],
      harvestAttemptCount: [0, 20000],
      harvestSuccessCount: [0, 20000],
      misrecognitionCount: [0, 10000],
      damagedFruitCount: [0, 10000],
      wrongHarvestCount: [0, 10000],
      missedFruitCount: [0, 10000],
      operatingHours: [0, 24],
      standbyHours: [0, 24],
      harvestOperatingHours: [0, 24],
      travelStoppedHours: [0, 24],
      emergencyStopCount: [0, 1000],
      nearMissCount: [0, 1000],
      robotCostYenPerHour: [0, 10000],
      laborCostYenPerHour: [0, 5000],
      maintenanceCostYen: [0, 10000],
      electricityCostYen: [0, 10000],
      failureCount: [0, 1000],
      recoveryMinutes: [0, 1440],
      temperatureCelsius: [-20, 60],
      humidityPercent: [0, 100],
      illuminanceLux: [0, 100000],
      co2Ppm: [0, 5000],
    };

    expect(
      Object.fromEntries(
        Object.keys(ranges).map((itemKey) => {
          const range = findEntrySliderRange(itemKey);
          return [itemKey, [range?.min, range?.max]];
        }),
      ),
    ).toEqual(ranges);
  });
});
