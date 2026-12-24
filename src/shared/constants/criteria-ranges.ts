/**
 * 判断基準の編集（SC-13）の、スライダーの範囲の目安（指標ごと）。
 * 閾値の入力を助ける目安で、保存できる値の範囲ではない（保存の検証は、`schemas/criteria.ts`。率〔%〕だけ 0〜100）。
 * 範囲外の値は、数値の欄に入力でき、スライダーの範囲は、その値を含むように広げる。
 * 数値は、確認の記入をもとに確定した。次の指標だけは、仮の値（既定の閾値の約 4 倍を目安に、単位〔回/100稼働時間〕に合わせた）: 緊急停止頻度・ヒヤリハット頻度。
 */

import { OVERALL_SATISFACTION_METRIC_ID } from './metrics.ts';
import { requireInputStep } from './input-steps.ts';

export interface ThresholdSliderRange {
  readonly min: number;
  readonly max: number;
  /** スライダーの 1 目盛り。 */
  readonly step: number;
}

/** 範囲の目安。刻みは、データ入力と判断基準の編集で共通の定義（`input-steps.ts`）。 */
function range(
  indicator: string,
  min: number,
  max: number,
  stepKey: string = indicator,
): ThresholdSliderRange {
  return { min, max, step: requireInputStep(stepKey) };
}

const SLIDER_RANGES: Readonly<Record<string, ThresholdSliderRange>> = {
  // 率（%）: 0〜100（保存の検証と同じ）
  marketableFruitRatePercent: range('marketableFruitRatePercent', 0, 100),
  missedFruitRatePercent: range('missedFruitRatePercent', 0, 100),
  recognitionAccuracyPercent: range('recognitionAccuracyPercent', 0, 100),
  damagedFruitRatePercent: range('damagedFruitRatePercent', 0, 100),
  travelStoppedRatePercent: range('travelStoppedRatePercent', 0, 100),
  operationErrorRatePercent: range('operationErrorRatePercent', 0, 100),
  availabilityPercent: range('availabilityPercent', 0, 100),
  dataCoveragePercent: range('dataCoveragePercent', 0, 100),
  humidityPercent: range('humidityPercent', 0, 100),
  // 時間・回数・頻度（緊急停止頻度・ヒヤリハット頻度〔回/100稼働時間〕は、仮の値）
  averageSecondsPerFruit: range('averageSecondsPerFruit', 0, 1800),
  mttrHours: range('mttrHours', 0, 48),
  mtbfHours: range('mtbfHours', 0, 10000),
  operationStepCount: range('operationStepCount', 0, 100),
  operationMinutes: range('operationMinutes', 0, 120),
  emergencyStopPerHour: range('emergencyStopPerHour', 0, 20),
  nearMissPerHour: range('nearMissPerHour', 0, 100),
  // 経済生産性・満足度
  economicProductivity: range('economicProductivity', 0, 3),
  [OVERALL_SATISFACTION_METRIC_ID]: range(OVERALL_SATISFACTION_METRIC_ID, 1, 5),
  // 環境の値
  temperatureCelsius: range('temperatureCelsius', -10, 50),
  illuminanceLux: range('illuminanceLux', 0, 100000),
  co2Ppm: range('co2Ppm', 0, 5000),
};

/** 指標のスライダーの範囲の目安。定めていない指標は undefined（画面は、現在の閾値から決める）。 */
export function findThresholdSliderRange(indicator: string): ThresholdSliderRange | undefined {
  return SLIDER_RANGES[indicator];
}
