/**
 * 判断基準の編集（SC-13）の、スライダーの範囲の目安（指標ごと）。
 * 閾値の入力を助ける目安で、保存できる値の範囲ではない（保存の検証は、`schemas/criteria.ts`。率〔%〕だけ 0〜100）。
 * 範囲外の値は、数値の欄に入力でき、スライダーの範囲は、その値を含むように広げる。
 * 数値は、確認の記入をもとに確定した。次の指標だけは、確認待ちで、現状の値のまま（仮の値）:
 * 緊急停止頻度・ヒヤリハット頻度（単位の見直し待ち）、経済生産性・総合満足度・温度（記入の確認待ち）。
 */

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
  // 時間・回数・頻度（緊急停止頻度・ヒヤリハット頻度は、仮の値）
  averageSecondsPerFruit: range('averageSecondsPerFruit', 0, 1800),
  mttrHours: range('mttrHours', 0, 48),
  mtbfHours: range('mtbfHours', 0, 10000),
  operationStepCount: range('operationStepCount', 0, 100),
  operationMinutes: range('operationMinutes', 0, 120),
  emergencyStopPerHour: range('emergencyStopPerHour', 0, 0.2),
  nearMissPerHour: range('nearMissPerHour', 0, 1),
  // 経済生産性・満足度（仮の値）
  economicProductivity: range('economicProductivity', 0, 3),
  overallSatisfaction: range('overallSatisfaction', 1, 5),
  // 環境の値（温度は、仮の値。刻みも、データ入力の温度とは別）
  temperatureCelsius: range('temperatureCelsius', -10, 50, 'criteriaTemperatureCelsius'),
  illuminanceLux: range('illuminanceLux', 0, 100000),
  co2Ppm: range('co2Ppm', 0, 5000),
};

/** 指標のスライダーの範囲の目安。定めていない指標は undefined（画面は、現在の閾値から決める）。 */
export function findThresholdSliderRange(indicator: string): ThresholdSliderRange | undefined {
  return SLIDER_RANGES[indicator];
}
