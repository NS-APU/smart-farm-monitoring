import { describe, expect, it } from 'vitest';
import { findThresholdSliderRange } from '../../../../src/shared/constants/criteria-ranges.ts';
import { VIEWPOINT_IDS } from '../../../../src/shared/constants/viewpoints.ts';
import { getDefaultCriteria } from '../../../../src/shared/constants/default-criteria.ts';

/**
 * 判断基準の編集（SC-13）のスライダーの範囲の目安が、すべての既定の判断基準の指標を覆い、
 * 既定の閾値が範囲に収まること。新しい指標・既定値を足したときに、範囲の定義の漏れ・ずれに気づくための確認。
 */
describe('スライダーの範囲の目安は、すべての既定の判断基準を覆う', () => {
  const cases = VIEWPOINT_IDS.flatMap((viewpointId) =>
    getDefaultCriteria(viewpointId).criteria.map(
      (criterion) =>
        [viewpointId, criterion.indicator, Object.values(criterion.thresholds)] as const,
    ),
  );

  it('既定の判断基準の指標は、観点をまたいで、重複を除いて 1 つ以上ある（確認の前提）', () => {
    expect(new Set(cases.map(([, indicator]) => indicator)).size).toBeGreaterThanOrEqual(19);
  });

  it.each(cases)(
    '%s の %s: 範囲があり、既定の閾値が、範囲に収まる',
    (_viewpointId, indicator, values) => {
      const range = findThresholdSliderRange(indicator);

      expect(range, `${indicator} の範囲の目安がありません`).toBeDefined();
      if (range === undefined) {
        return;
      }
      expect(range.min).toBeLessThan(range.max);
      expect(range.step).toBeGreaterThan(0);
      for (const value of values) {
        expect(value).toBeGreaterThanOrEqual(range.min);
        expect(value).toBeLessThanOrEqual(range.max);
      }
    },
  );

  it('範囲の目安がない指標は、undefined を返す', () => {
    expect(findThresholdSliderRange('unknownMetric')).toBeUndefined();
  });
  it('範囲（最小・最大・目盛り）が、確認の記入で確定した値である（緊急停止頻度・ヒヤリハット頻度・経済生産性・総合満足度・温度の範囲は、確認待ちで現状の値）', () => {
    const ranges = {
      averageSecondsPerFruit: { min: 0, max: 1800, step: 0.1 },
      mttrHours: { min: 0, max: 48, step: 0.01 },
      mtbfHours: { min: 0, max: 10000, step: 1 },
      operationStepCount: { min: 0, max: 100, step: 1 },
      operationMinutes: { min: 0, max: 120, step: 1 },
      emergencyStopPerHour: { min: 0, max: 0.2, step: 0.001 },
      nearMissPerHour: { min: 0, max: 1, step: 0.01 },
      economicProductivity: { min: 0, max: 3, step: 0.1 },
      overallSatisfaction: { min: 1, max: 5, step: 0.1 },
      temperatureCelsius: { min: -10, max: 50, step: 0.1 },
      illuminanceLux: { min: 0, max: 100000, step: 10 },
      co2Ppm: { min: 0, max: 5000, step: 10 },
    };

    for (const [indicator, expected] of Object.entries(ranges)) {
      expect(findThresholdSliderRange(indicator), indicator).toEqual(expected);
    }
  });
});
