/**
 * 数値の入力の刻み（ステップ）の定義。データ入力（SC-06。項目ごと）と、判断基準の編集（SC-13。指標ごと）が、同じ定義を使う。
 * 刻みは、スライダーの 1 目盛りと、数値の欄のステッパー（上下の矢印・上下キー）の増減幅で、入力の補助（刻みの倍数でない値も入力できる。保存の検証は変わらない）。
 * 同じ項目（データ入力の項目と、同じ値を表す判断基準の指標）は、同じ刻みにする（例: 湿度・照度・CO2 濃度・操作時間・操作ステップ数・平均処理時間〔収穫時間〕）。
 * 範囲の目安（最小・最大）は、`entry-ranges.ts`・`criteria-ranges.ts` に、画面ごとに定義する。
 * 刻みの値は、確認の記入をもとに確定した。次の項目だけは、確認待ちで、現状の値のまま（仮の値）:
 * 判断基準の温度（`criteriaTemperatureCelsius`。データ入力の温度とは別の刻み）、緊急停止頻度、ヒヤリハット頻度、経済生産性、総合満足度、ロボットコスト、人件費。
 * 判断基準だけの指標の刻みは、既存の表示の小数桁数（`metrics.ts`）と、既定の閾値（`default-criteria.ts`）の桁から決めた。
 */

const STEPS = {
  // データ入力の項目と、判断基準の指標で共通
  operationMinutes: 1,
  operationStepCount: 1,
  /** データ入力の「1 果実あたりの収穫時間」と、判断基準の「平均処理時間」。 */
  secondsPerFruit: 0.1,
  humidityPercent: 0.1,
  illuminanceLux: 10,
  co2Ppm: 10,
  // データ入力の温度（確定）
  temperatureCelsius: 0.1,
  // 判断基準の温度（仮の値。確認待ちで、現状の値のまま）
  criteriaTemperatureCelsius: 0.5,
  // データ入力だけの項目
  operationErrorCount: 1,
  harvestCount: 1,
  harvestAttemptCount: 1,
  harvestSuccessCount: 1,
  misrecognitionCount: 1,
  damagedFruitCount: 1,
  wrongHarvestCount: 1,
  missedFruitCount: 1,
  operatingHours: 0.01,
  standbyHours: 0.01,
  harvestOperatingHours: 0.01,
  travelStoppedHours: 0.01,
  emergencyStopCount: 1,
  nearMissCount: 1,
  // ロボットコスト・人件費は、仮の値（単位の確認待ちで、現状の値のまま）
  robotCostYenPerHour: 100,
  laborCostYenPerHour: 1,
  maintenanceCostYen: 1000,
  electricityCostYen: 100,
  failureCount: 1,
  recoveryMinutes: 1,
  // 判断基準だけの指標（既定の閾値が整数の率〔%〕は 1。小数の閾値の指標は、既定の閾値の最小の桁）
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
  // 緊急停止頻度・ヒヤリハット頻度・経済生産性・総合満足度は、仮の値（確認待ちで、現状の値のまま）
  emergencyStopPerHour: 0.001,
  nearMissPerHour: 0.01,
  economicProductivity: 0.1,
  overallSatisfaction: 0.1,
} as const satisfies Readonly<Record<string, number>>;

/** データ入力の項目キー・判断基準の指標が、別の名前で同じ刻みを使うもの（キー → STEPS のキー）。 */
const ALIASES: Readonly<Record<string, keyof typeof STEPS>> = {
  harvestSecondsPerFruit: 'secondsPerFruit',
  averageSecondsPerFruit: 'secondsPerFruit',
};

/** 項目（データ入力）または指標（判断基準）の刻み。定めていないものは undefined。 */
export function findInputStep(key: string): number | undefined {
  const stepKey = ALIASES[key] ?? key;
  return Object.hasOwn(STEPS, stepKey) ? STEPS[stepKey as keyof typeof STEPS] : undefined;
}

/** 刻みを定めたキーの一覧（テスト用。別名を含む）。 */
export function inputStepKeys(): readonly string[] {
  return [...Object.keys(STEPS), ...Object.keys(ALIASES)];
}

/** 範囲の定義用: 刻みが未定義なら、定義の漏れとして、すぐに気づけるよう例外にする。 */
export function requireInputStep(key: string): number {
  const step = findInputStep(key);
  if (step === undefined) {
    throw new Error(`入力の刻みが定義されていません: ${key}`);
  }
  return step;
}
