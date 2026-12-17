import { describe, expect, it } from 'vitest';
import { findThresholdSliderRange } from '../../../src/shared/constants/criteria-ranges.ts';
import { findEntrySliderRange } from '../../../src/shared/constants/entry-ranges.ts';
import {
  findInputStep,
  inputStepKeys,
  requireInputStep,
} from '../../../src/shared/constants/input-steps.ts';
import { VIEWPOINT_IDS } from '../../../src/shared/constants/viewpoints.ts';
import { getDefaultCriteria } from '../../../src/shared/constants/default-criteria.ts';

/**
 * 数値の入力の刻みの共有の定義。データ入力と判断基準の編集が同じ定義を使い、同じ項目は同じ刻みになること。
 */
describe('数値の入力の刻みの共有の定義', () => {
  it('同じ項目（データ入力の項目と、同じ値を表す判断基準の指標）は、同じ刻みである', () => {
    // 温度は、判断基準の範囲が確認待ち（現状の刻みのまま）のため、対象に含めない
    const pairs = [
      ['humidityPercent', 'humidityPercent'],
      ['illuminanceLux', 'illuminanceLux'],
      ['co2Ppm', 'co2Ppm'],
      ['operationMinutes', 'operationMinutes'],
      ['operationStepCount', 'operationStepCount'],
      ['harvestSecondsPerFruit', 'averageSecondsPerFruit'],
    ] as const;

    for (const [itemKey, indicator] of pairs) {
      const entry = findEntrySliderRange(itemKey)?.step;
      const criteria = findThresholdSliderRange(indicator)?.step;
      expect(entry, itemKey).toBeDefined();
      expect(criteria, indicator).toBe(entry);
      expect(findInputStep(itemKey)).toBe(entry);
      expect(findInputStep(indicator)).toBe(entry);
    }
  });

  it('データ入力・判断基準の編集の範囲の刻みは、すべて、共有の定義と同じ（判断基準の温度は、確認待ちの別の定義）', () => {
    for (const key of inputStepKeys()) {
      const criteriaStepKey = key === 'temperatureCelsius' ? 'criteriaTemperatureCelsius' : key;
      const entry = findEntrySliderRange(key);
      if (entry !== undefined) {
        expect(entry.step, key).toBe(findInputStep(key));
      }
      const criteria = findThresholdSliderRange(key);
      if (criteria !== undefined) {
        expect(criteria.step, key).toBe(findInputStep(criteriaStepKey));
      }
    }
  });

  it('既定の判断基準の指標は、すべて、刻みが定義され、既定の閾値は刻みの桁で表せる', () => {
    for (const viewpointId of VIEWPOINT_IDS) {
      for (const criterion of getDefaultCriteria(viewpointId).criteria) {
        const step = findThresholdSliderRange(criterion.indicator)?.step;
        expect(findInputStep(criterion.indicator), criterion.indicator).toBeDefined();
        expect(step, criterion.indicator).toBeDefined();
        if (step === undefined) {
          continue;
        }
        const decimals = String(step).split('.')[1]?.length ?? 0;
        for (const value of Object.values(criterion.thresholds)) {
          const text = String(value);
          const valueDecimals = text.split('.')[1]?.length ?? 0;
          expect(valueDecimals, `${criterion.indicator}: ${text}`).toBeLessThanOrEqual(decimals);
        }
      }
    }
  });

  it('判断基準だけの指標の刻み（根拠: 表示の小数桁数・既定の閾値の桁）が、定めた値である', () => {
    const steps = {
      marketableFruitRatePercent: 1,
      missedFruitRatePercent: 1,
      recognitionAccuracyPercent: 1,
      damagedFruitRatePercent: 1,
      travelStoppedRatePercent: 1,
      operationErrorRatePercent: 1,
      availabilityPercent: 1,
      dataCoveragePercent: 1,
      mttrHours: 0.01,
      mtbfHours: 1,
      emergencyStopPerHour: 0.001,
      nearMissPerHour: 0.01,
      economicProductivity: 0.1,
      overallSatisfaction: 0.1,
    };

    expect(Object.fromEntries(Object.keys(steps).map((key) => [key, findInputStep(key)]))).toEqual(
      steps,
    );
  });

  it('定義のないキーは undefined。範囲の定義用の requireInputStep は、例外にする（定義の漏れに気づく）', () => {
    expect(findInputStep('unknownMetric')).toBeUndefined();
    expect(findInputStep('toString')).toBeUndefined();
    expect(() => requireInputStep('unknownMetric')).toThrow('unknownMetric');
  });
  it('判断基準の温度の刻みは、確認待ちで 0.5 のまま。データ入力の温度は 0.1', () => {
    expect(findThresholdSliderRange('temperatureCelsius')?.step).toBe(0.5);
    expect(findEntrySliderRange('temperatureCelsius')?.step).toBe(0.1);
  });
});
