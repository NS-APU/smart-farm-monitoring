/**
 * ロボットの健全性の観点（収穫精度・収穫速度・操作性・メンテナンス性・コスト効率・安全性・耐久性）。
 * メトリクスの算出式は docs/10_design/viewpoint/robot-health.md に従う。
 * 閾値は、昨年度の評価部隊が調査し、一般論から推定した値。式は、構想時の定義を採用した暫定の定義（Q-007）。
 */

import { defineViewpoint } from '../definition.ts';
import { divideOrNull, normalizeMetric, percentOrNull } from '../numbers.ts';
import {
  availabilityPercent,
  averageSecondsPerFruit,
  marketableFruitRatePercent,
  mtbfHours,
  mttrHours,
  optionalValue,
  passThrough,
  pickAll,
} from './helpers.ts';

// 収穫精度は、「現在」（短期の評価）を持たない。傷つけた果実数・誤収穫数・取り残し数が、人の入力で、
// ロボット・センサーの連携だけでは決まらないため、「期間の評価」だけで判定する
export const harvestAccuracy = defineViewpoint({
  id: 'harvestAccuracy',
  judgedIndicators: ['marketableFruitRatePercent', 'recognitionAccuracyPercent'],
  usesStatusIndicator: false,
  allowsPartialJudgement: false,
  requiredInputs: ['harvestCount', 'damagedFruitCount', 'wrongHarvestCount', 'missedFruitCount'],
  detailMetrics: [
    'marketableFruitRatePercent',
    'recognitionAccuracyPercent',
    'missedFruitRatePercent',
    'damagedFruitRatePercent',
  ],
  attentionAction: '傷つけや取り残しの原因を現場で確認し、収穫の条件を調整してください',
  computeMetrics(values) {
    const missed = pickAll(values, ['harvestCount', 'missedFruitCount']);
    const damaged = pickAll(values, ['harvestCount', 'damagedFruitCount']);
    const missedRate =
      missed === null
        ? null
        : percentOrNull(missed.missedFruitCount, missed.harvestCount + missed.missedFruitCount);
    return {
      marketableFruitRatePercent: marketableFruitRatePercent(values),
      recognitionAccuracyPercent: missedRate === null ? null : normalizeMetric(100 - missedRate),
      missedFruitRatePercent: missedRate,
      damagedFruitRatePercent:
        damaged === null ? null : percentOrNull(damaged.damagedFruitCount, damaged.harvestCount),
    };
  },
});

export const harvestSpeed = defineViewpoint({
  id: 'harvestSpeed',
  // 比（平均処理時間・走行停止率）は、最新の累積値から求める（増分の比ではない）
  shortWindow: { kind: 'LATEST' },
  judgedIndicators: ['travelStoppedRatePercent', 'averageSecondsPerFruit'],
  // ステータスは、「現在」だけで判定に使う（「期間の評価」では使わない。ADR-0029）
  usesStatusIndicator: true,
  allowsPartialJudgement: false,
  requiredInputs: ['harvestOperatingHours', 'travelStoppedHours', 'harvestCount', 'statusCode'],
  dashboardMetrics: ['averageSecondsPerFruit', 'travelStoppedRatePercent'],
  detailMetrics: [
    'averageSecondsPerFruit',
    'travelStoppedRatePercent',
    'harvestOperatingHours',
    'travelStoppedHours',
  ],
  attentionAction: '走行・収穫が滞っている原因を確認し、復旧・調整してください',
  computeMetrics(values) {
    const stopped = pickAll(values, ['travelStoppedHours', 'harvestOperatingHours']);
    return {
      averageSecondsPerFruit: averageSecondsPerFruit(values),
      travelStoppedRatePercent:
        stopped === null
          ? null
          : percentOrNull(stopped.travelStoppedHours, stopped.harvestOperatingHours),
      ...passThrough(values, ['harvestOperatingHours', 'travelStoppedHours']),
    };
  },
});

// 操作性・メンテナンス性・安全性も、「現在」（短期の評価）を持たない（ADR-0028 の D-1。通知は、期間の評価だけで判定する）
export const operability = defineViewpoint({
  id: 'operability',
  judgedIndicators: ['operationStepCount', 'operationMinutes', 'operationErrorRatePercent'],
  usesStatusIndicator: false,
  allowsPartialJudgement: false,
  requiredInputs: ['operationMinutes', 'operationStepCount', 'operationErrorCount'],
  detailMetrics: [
    'operationStepCount',
    'operationMinutes',
    'operationErrorRatePercent',
    'operationErrorCount',
  ],
  attentionAction: '操作の手順や設定を見直し、ミスしやすい操作がないか確認してください',
  computeMetrics(values) {
    const operation = pickAll(values, ['operationStepCount', 'operationErrorCount']);
    let errorRate: number | null = null;
    if (operation !== null) {
      // 操作ステップ数が 0 の場合のみ、操作エラー率は 0%（evaluation.md 4章の例外）
      errorRate =
        operation.operationStepCount === 0
          ? 0
          : percentOrNull(operation.operationErrorCount, operation.operationStepCount);
    }
    return {
      ...passThrough(values, ['operationStepCount', 'operationMinutes']),
      operationErrorRatePercent: errorRate,
      operationErrorCount: optionalValue(values, 'operationErrorCount'),
    };
  },
});

export const maintainability = defineViewpoint({
  id: 'maintainability',
  judgedIndicators: ['mttrHours'],
  usesStatusIndicator: false,
  allowsPartialJudgement: false,
  requiredInputs: ['failureCount', 'recoveryMinutes'],
  detailMetrics: ['mttrHours', 'failureCount', 'recoveryMinutes'],
  attentionAction: '復旧し、故障回数と復旧に要した時間を記録してください',
  computeMetrics(values) {
    return {
      mttrHours: mttrHours(values),
      ...passThrough(values, ['failureCount', 'recoveryMinutes']),
    };
  },
});

/** 100 稼働時間あたりの回数（回数 ÷ 稼働時間 × 100）。稼働時間が 0 の場合は null（不明）。 */
function perHundredHoursOrNull(count: number, operatingHours: number): number | null {
  if (operatingHours === 0) {
    return null;
  }
  return normalizeMetric((count / operatingHours) * 100);
}

/** 運用コスト（円）。暫定: (ロボットコスト + 人件費)（円/時間）× 稼働時間 + メンテナンス費 + 電気代。 */
function operatingCostYen(values: Readonly<Record<string, number>>): number | null {
  const picked = pickAll(values, [
    'robotCostYenPerHour',
    'laborCostYenPerHour',
    'operatingHours',
    'maintenanceCostYen',
    'electricityCostYen',
  ]);
  if (picked === null) {
    return null;
  }
  return normalizeMetric(
    (picked.robotCostYenPerHour + picked.laborCostYenPerHour) * picked.operatingHours +
      picked.maintenanceCostYen +
      picked.electricityCostYen,
  );
}

export const costEfficiency = defineViewpoint({
  id: 'costEfficiency',
  // MTBF・稼働率は長い期間の指標のため、短期評価（shortWindow）を持たない
  judgedIndicators: [
    'marketableFruitRatePercent',
    'averageSecondsPerFruit',
    'availabilityPercent',
    'economicProductivity',
  ],
  usesStatusIndicator: false,
  allowsPartialJudgement: false,
  requiredInputs: [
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
  detailMetrics: [
    'marketableFruitRatePercent',
    'averageSecondsPerFruit',
    'availabilityPercent',
    'economicProductivity',
    'mtbfHours',
    'mttrHours',
    'harvestRatePerHour',
    'operatingCostYen',
  ],
  attentionAction: '稼働状況と費用を見直してください',
  computeMetrics(values) {
    const operatingHours = values.operatingHours;
    // 稼働時間が 0 の場合は「不明」（robot-health.md 5章）
    const mtbf = operatingHours === 0 ? null : mtbfHours(values);
    const mttr = mttrHours(values);
    const availability = availabilityPercent(mtbf, mttr);
    const harvest = pickAll(values, ['harvestCount', 'harvestOperatingHours']);
    const harvestRatePerHour =
      harvest === null ? null : divideOrNull(harvest.harvestCount, harvest.harvestOperatingHours);
    const marketable = marketableFruitRatePercent(values);
    const cost = operatingCostYen(values);
    let economicProductivity: number | null = null;
    if (
      marketable !== null &&
      harvestRatePerHour !== null &&
      availability !== null &&
      cost !== null &&
      cost !== 0
    ) {
      economicProductivity = normalizeMetric(
        ((marketable / 100) * harvestRatePerHour * (availability / 100)) / cost,
      );
    }
    return {
      marketableFruitRatePercent: marketable,
      averageSecondsPerFruit: averageSecondsPerFruit(values),
      availabilityPercent: availability,
      economicProductivity,
      mtbfHours: mtbf,
      mttrHours: mttr,
      harvestRatePerHour,
      operatingCostYen: cost,
    };
  },
});

export const safety = defineViewpoint({
  id: 'safety',
  judgedIndicators: ['emergencyStopPerHour', 'nearMissPerHour'],
  usesStatusIndicator: false,
  allowsPartialJudgement: false,
  requiredInputs: ['emergencyStopCount', 'nearMissCount', 'operatingHours'],
  detailMetrics: ['emergencyStopPerHour', 'nearMissPerHour', 'emergencyStopCount', 'nearMissCount'],
  attentionAction: '現場で安全を確認し、緊急停止・ヒヤリハットの原因を確認してください',
  computeMetrics(values) {
    const emergency = pickAll(values, ['emergencyStopCount', 'operatingHours']);
    const nearMiss = pickAll(values, ['nearMissCount', 'operatingHours']);
    return {
      emergencyStopPerHour:
        emergency === null
          ? null
          : perHundredHoursOrNull(emergency.emergencyStopCount, emergency.operatingHours),
      nearMissPerHour:
        nearMiss === null
          ? null
          : perHundredHoursOrNull(nearMiss.nearMissCount, nearMiss.operatingHours),
      ...passThrough(values, ['emergencyStopCount', 'nearMissCount']),
    };
  },
});

export const durability = defineViewpoint({
  id: 'durability',
  // MTBF・稼働率は長い期間の指標のため、短期評価（shortWindow）を持たない
  judgedIndicators: ['mtbfHours', 'availabilityPercent'],
  usesStatusIndicator: false,
  allowsPartialJudgement: false,
  requiredInputs: ['operatingHours', 'recoveryMinutes', 'failureCount'],
  detailMetrics: [
    'mtbfHours',
    'availabilityPercent',
    'mttrHours',
    'operatingHours',
    'failureCount',
  ],
  attentionAction: '故障の傾向を確認し、保守を判断してください',
  computeMetrics(values) {
    const mtbf = mtbfHours(values);
    const mttr = mttrHours(values);
    return {
      mtbfHours: mtbf,
      availabilityPercent: availabilityPercent(mtbf, mttr),
      mttrHours: mttr,
      ...passThrough(values, ['operatingHours', 'failureCount']),
    };
  },
});
