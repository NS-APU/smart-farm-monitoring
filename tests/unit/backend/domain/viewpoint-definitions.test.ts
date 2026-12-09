/**
 * 観点の定義（判定する指標・ダッシュボードの主要メトリクス・詳細のメトリクス・必須の入力・算出するメトリクスの順序）を、
 * 一覧で固定する（観点の定義の記述を整理しても、定義の内容と順序が変わらないことを確認する）。
 */

import { describe, expect, it } from 'vitest';
import { getMetricMeta } from '@smart-farm/shared/constants/metrics';
import { VIEWPOINT_DEFINITIONS } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';

const EXPECTED = [
  {
    id: 'harvestAccuracy',
    judged: ['marketableFruitRatePercent', 'recognitionAccuracyPercent'],
    dashboard: ['marketableFruitRatePercent', 'recognitionAccuracyPercent'],
    detail: [
      'marketableFruitRatePercent',
      'recognitionAccuracyPercent',
      'missedFruitRatePercent',
      'damagedFruitRatePercent',
    ],
    required: ['harvestCount', 'damagedFruitCount', 'wrongHarvestCount', 'missedFruitCount'],
    metricKeys: [
      'marketableFruitRatePercent',
      'recognitionAccuracyPercent',
      'missedFruitRatePercent',
      'damagedFruitRatePercent',
    ],
  },
  {
    id: 'harvestSpeed',
    judged: ['travelStoppedRatePercent', 'averageSecondsPerFruit'],
    dashboard: ['averageSecondsPerFruit', 'travelStoppedRatePercent'],
    detail: [
      'averageSecondsPerFruit',
      'travelStoppedRatePercent',
      'harvestOperatingHours',
      'travelStoppedHours',
    ],
    required: ['harvestOperatingHours', 'travelStoppedHours', 'harvestCount', 'statusCode'],
    metricKeys: [
      'averageSecondsPerFruit',
      'travelStoppedRatePercent',
      'harvestOperatingHours',
      'travelStoppedHours',
    ],
  },
  {
    id: 'environmentalAdaptability',
    judged: ['temperatureCelsius', 'humidityPercent', 'illuminanceLux', 'co2Ppm'],
    dashboard: ['temperatureCelsius', 'humidityPercent', 'illuminanceLux', 'co2Ppm'],
    detail: ['temperatureCelsius', 'humidityPercent', 'illuminanceLux', 'co2Ppm'],
    required: [],
    metricKeys: ['temperatureCelsius', 'humidityPercent', 'illuminanceLux', 'co2Ppm'],
  },
  {
    id: 'operability',
    judged: ['operationStepCount', 'operationMinutes', 'operationErrorRatePercent'],
    dashboard: ['operationStepCount', 'operationMinutes', 'operationErrorRatePercent'],
    detail: [
      'operationStepCount',
      'operationMinutes',
      'operationErrorRatePercent',
      'operationErrorCount',
    ],
    required: ['operationMinutes', 'operationStepCount', 'operationErrorCount'],
    metricKeys: [
      'operationStepCount',
      'operationMinutes',
      'operationErrorRatePercent',
      'operationErrorCount',
    ],
  },
  {
    id: 'maintainability',
    judged: ['mttrHours'],
    dashboard: ['mttrHours'],
    detail: ['mttrHours', 'failureCount', 'recoveryMinutes'],
    required: ['failureCount', 'recoveryMinutes'],
    metricKeys: ['mttrHours', 'failureCount', 'recoveryMinutes'],
  },
  {
    id: 'costEfficiency',
    judged: [
      'marketableFruitRatePercent',
      'averageSecondsPerFruit',
      'availabilityPercent',
      'economicProductivity',
    ],
    dashboard: [
      'marketableFruitRatePercent',
      'averageSecondsPerFruit',
      'availabilityPercent',
      'economicProductivity',
    ],
    detail: [
      'marketableFruitRatePercent',
      'averageSecondsPerFruit',
      'availabilityPercent',
      'economicProductivity',
      'mtbfHours',
      'mttrHours',
      'harvestRatePerHour',
      'operatingCostYen',
    ],
    required: [
      'harvestCount',
      'harvestOperatingHours',
      'operatingHours',
      'failureCount',
      'recoveryMinutes',
      'damagedFruitCount',
      'wrongHarvestCount',
      'robotCostYenPerHour',
      'laborCostYenPerHour',
      'maintenanceCostYen',
      'electricityCostYen',
    ],
    metricKeys: [
      'marketableFruitRatePercent',
      'averageSecondsPerFruit',
      'availabilityPercent',
      'economicProductivity',
      'mtbfHours',
      'mttrHours',
      'harvestRatePerHour',
      'operatingCostYen',
    ],
  },
  {
    id: 'safety',
    judged: ['emergencyStopPerHour', 'nearMissPerHour'],
    dashboard: ['emergencyStopPerHour', 'nearMissPerHour'],
    detail: ['emergencyStopPerHour', 'nearMissPerHour', 'emergencyStopCount', 'nearMissCount'],
    required: ['emergencyStopCount', 'nearMissCount', 'operatingHours'],
    metricKeys: ['emergencyStopPerHour', 'nearMissPerHour', 'emergencyStopCount', 'nearMissCount'],
  },
  {
    id: 'dataUtilization',
    judged: ['dataCoveragePercent'],
    dashboard: ['dataCoveragePercent'],
    detail: [
      'dataCoveragePercent',
      'robotDataCount',
      'sensorDataCount',
      'manualDataCount',
      'totalDataCount',
    ],
    required: ['totalDataCount'],
    metricKeys: [
      'dataCoveragePercent',
      'robotDataCount',
      'sensorDataCount',
      'manualDataCount',
      'totalDataCount',
    ],
  },
  {
    id: 'durability',
    judged: ['mtbfHours', 'availabilityPercent'],
    dashboard: ['mtbfHours', 'availabilityPercent'],
    detail: ['mtbfHours', 'availabilityPercent', 'mttrHours', 'operatingHours', 'failureCount'],
    required: ['operatingHours', 'recoveryMinutes', 'failureCount'],
    metricKeys: ['mtbfHours', 'availabilityPercent', 'mttrHours', 'operatingHours', 'failureCount'],
  },
  {
    id: 'satisfaction',
    judged: ['overallSatisfaction'],
    dashboard: ['overallSatisfaction'],
    detail: [
      'overallSatisfaction',
      'satisfaction.harvestAccuracy',
      'satisfaction.harvestSpeed',
      'satisfaction.environmentalAdaptability',
      'satisfaction.operability',
      'satisfaction.maintainability',
      'satisfaction.costEfficiency',
      'satisfaction.safety',
      'satisfaction.dataUtilization',
      'satisfaction.durability',
    ],
    required: [
      'satisfaction.harvestAccuracy',
      'satisfaction.harvestSpeed',
      'satisfaction.environmentalAdaptability',
      'satisfaction.operability',
      'satisfaction.maintainability',
      'satisfaction.costEfficiency',
      'satisfaction.safety',
      'satisfaction.dataUtilization',
      'satisfaction.durability',
    ],
    metricKeys: [
      'satisfaction.harvestAccuracy',
      'satisfaction.harvestSpeed',
      'satisfaction.environmentalAdaptability',
      'satisfaction.operability',
      'satisfaction.maintainability',
      'satisfaction.costEfficiency',
      'satisfaction.safety',
      'satisfaction.dataUtilization',
      'satisfaction.durability',
      'overallSatisfaction',
    ],
  },
] as const;

describe('観点の定義の内容', () => {
  it('観点は、表示順に10観点ある', () => {
    expect(VIEWPOINT_DEFINITIONS.map((definition) => definition.id)).toEqual(
      EXPECTED.map((expected) => expected.id),
    );
  });

  for (const expected of EXPECTED) {
    it(`${expected.id}: 判定する指標・主要メトリクス・詳細のメトリクス・必須の入力が、順序を含めて定義どおりである`, () => {
      const definition = VIEWPOINT_DEFINITIONS.find((candidate) => candidate.id === expected.id);
      expect(definition?.judgedIndicators).toEqual(expected.judged);
      expect(definition?.dashboardMetrics).toEqual(expected.dashboard);
      expect(definition?.detailMetrics).toEqual(expected.detail);
      expect(definition?.requiredInputs).toEqual(expected.required);
    });

    it(`${expected.id}: 算出するメトリクスのキーの並びが、定義どおりである`, () => {
      const definition = VIEWPOINT_DEFINITIONS.find((candidate) => candidate.id === expected.id);
      expect(Object.keys(definition?.computeMetrics({}) ?? {})).toEqual(expected.metricKeys);
    });
  }
});

describe('ステータスコードのカテゴリを判定に使う観点（ADR-0029）', () => {
  it('収穫速度だけが使い、「現在」（短期の評価）を持つ。メンテナンス性・耐久性は、使わない', () => {
    const using = VIEWPOINT_DEFINITIONS.filter((definition) => definition.usesStatusIndicator);

    expect(using.map((definition) => definition.id)).toEqual(['harvestSpeed']);
    expect(using.every((definition) => definition.hasShortHorizon)).toBe(true);
  });

  it('ステータスコードを必須の入力に持つのは、ステータスを使う観点だけ', () => {
    const requiring = VIEWPOINT_DEFINITIONS.filter((definition) =>
      definition.requiredInputs.includes('statusCode'),
    );

    expect(requiring.map((definition) => definition.id)).toEqual(['harvestSpeed']);
  });
});

/** ひらがな・カタカナ・漢字のいずれかを含む。 */
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

describe('メトリクスの表示名', () => {
  it('画面に表示するメトリクス（判定の指標・ダッシュボード・詳細）の表示名は、すべて日本語を含む（英語の識別子名のまま表示しない）', () => {
    const metricIds = new Set(
      VIEWPOINT_DEFINITIONS.flatMap((definition) => [
        ...definition.judgedIndicators,
        ...definition.dashboardMetrics,
        ...definition.detailMetrics,
      ]),
    );

    const englishOnly = [...metricIds].filter(
      (metricId) => !JAPANESE.test(getMetricMeta(metricId).label),
    );

    expect(englishOnly).toEqual([]);
  });
});
