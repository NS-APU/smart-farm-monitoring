/**
 * データ入力（SC-06）の、スライダーの範囲の目安（項目ごと）。
 * 入力を助ける目安で、保存できる値の範囲ではない（保存の検証は、`items.ts` の最小・最大〔手動入力の上限〕）。
 * 目安を超える値は、数値の欄に入力でき、スライダーの範囲は、その値を含むように広がる（ただし、保存できる上限は超えない）。
 * 数値は、確認の記入をもとに確定した。次の項目だけは、確認待ちで、現状の値のまま（仮の値）:
 * ロボットコスト・人件費（単位が円／時間か円／期間かの確認待ち）、1 果実あたりの収穫時間の最大（手動入力の上限の見直し待ち）。
 * 手動入力できる数値の項目は、すべて、ここに定義する（`entry-ranges.test.ts` が、漏れ・保存できる範囲との食い違いを確認する）。
 */

import type { ThresholdSliderRange } from './criteria-ranges.ts';
import { requireInputStep } from './input-steps.ts';

/** 範囲の目安。刻みは、データ入力と判断基準の編集で共通の定義（`input-steps.ts`）。 */
function range(itemKey: string, min: number, max: number): ThresholdSliderRange {
  return { min, max, step: requireInputStep(itemKey) };
}

const SLIDER_RANGES: Readonly<Record<string, ThresholdSliderRange>> = {
  // 操作情報
  operationMinutes: range('operationMinutes', 0, 120),
  operationStepCount: range('operationStepCount', 0, 100),
  operationErrorCount: range('operationErrorCount', 0, 100),
  // 収穫情報
  harvestCount: range('harvestCount', 0, 10000),
  // 最大は、手動入力の上限（300 秒。`items.ts`）に合わせる。確認の記入は 1800 秒で、上限の見直し待ち（仮の値）
  harvestSecondsPerFruit: range('harvestSecondsPerFruit', 0, 300),
  harvestAttemptCount: range('harvestAttemptCount', 0, 20000),
  harvestSuccessCount: range('harvestSuccessCount', 0, 20000),
  misrecognitionCount: range('misrecognitionCount', 0, 10000),
  damagedFruitCount: range('damagedFruitCount', 0, 10000),
  wrongHarvestCount: range('wrongHarvestCount', 0, 10000),
  missedFruitCount: range('missedFruitCount', 0, 10000),
  // 稼働情報（時間。1 日の範囲）
  operatingHours: range('operatingHours', 0, 24),
  standbyHours: range('standbyHours', 0, 24),
  harvestOperatingHours: range('harvestOperatingHours', 0, 24),
  travelStoppedHours: range('travelStoppedHours', 0, 24),
  // 安全情報
  emergencyStopCount: range('emergencyStopCount', 0, 1000),
  nearMissCount: range('nearMissCount', 0, 1000),
  // コスト情報（ロボットコスト・人件費は、仮の値）
  robotCostYenPerHour: range('robotCostYenPerHour', 0, 10000),
  laborCostYenPerHour: range('laborCostYenPerHour', 0, 5000),
  maintenanceCostYen: range('maintenanceCostYen', 0, 10000000),
  electricityCostYen: range('electricityCostYen', 0, 10000000),
  // 故障情報
  failureCount: range('failureCount', 0, 1000),
  recoveryMinutes: range('recoveryMinutes', 0, 1440),
  // 環境情報
  temperatureCelsius: range('temperatureCelsius', -20, 60),
  humidityPercent: range('humidityPercent', 0, 100),
  illuminanceLux: range('illuminanceLux', 0, 100000),
  co2Ppm: range('co2Ppm', 0, 5000),
};

/** 項目のスライダーの範囲の目安。`step`（`input-steps.ts` の刻み）は、スライダーの目盛りと、数値の欄のステッパー（▲▼・上下キー）の刻み。定めていない項目（ステータスコード・満足度など、数値でないもの）は undefined。 */
export function findEntrySliderRange(itemKey: string): ThresholdSliderRange | undefined {
  return SLIDER_RANGES[itemKey];
}
