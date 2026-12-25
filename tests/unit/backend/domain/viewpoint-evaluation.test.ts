import { describe, expect, it } from 'vitest';
import type { EvaluationStatus, Horizon } from '@smart-farm/shared/constants/status';
import { satisfactionItemKey } from '@smart-farm/shared/constants/items';
import {
  SATISFACTION_TARGET_VIEWPOINT_IDS,
  VIEWPOINT_IDS,
  type ViewpointId,
} from '@smart-farm/shared/constants/viewpoints';
import type { StatusDetail } from '@smart-farm/shared/schemas/evaluation';
import { getDefaultCriteria } from '../../../../src/shared/constants/default-criteria.ts';
import {
  evaluateHorizon,
  rejudgeStatus,
} from '../../../../src/backend/domain/evaluation/engine.ts';
import {
  CUSTOM_CRITERIA_NOTE,
  UNKNOWN_ACTION,
  UNKNOWN_WAIT_ACTION,
} from '../../../../src/backend/domain/evaluation/messages.ts';
import {
  getViewpointDefinition,
  VIEWPOINT_DEFINITIONS,
} from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';

const NORMAL_STATUS: StatusDetail = { code: 'HARVESTING', name: '収穫中', category: 'NORMAL' };
const CAUTION_STATUS: StatusDetail = { code: 'STOPPED', name: '停止中', category: 'CAUTION' };
const ERROR_STATUS: StatusDetail = { code: 'FALLEN', name: '転倒（姿勢異常）', category: 'ERROR' };

function evaluate(
  viewpointId: ViewpointId,
  values: Record<string, number>,
  status: StatusDetail | null = null,
  horizon?: Horizon,
) {
  return evaluateHorizon({
    definition: getViewpointDefinition(viewpointId),
    measures: { values, status },
    criteria: getDefaultCriteria(viewpointId),
    ...(horizon === undefined ? {} : { horizon }),
  });
}

interface Case {
  readonly name: string;
  readonly viewpointId: ViewpointId;
  readonly values: Readonly<Record<string, number | undefined>>;
  readonly status?: StatusDetail | null;
  /** 省略は、長期（「期間の評価」）。ステータスコードは、短期（「現在」）だけで判定に使う（ADR-0029）。 */
  readonly horizon?: Horizon;
  readonly expected: EvaluationStatus;
}

const ACCURACY_BASE = {
  harvestCount: 100,
  damagedFruitCount: 5,
  wrongHarvestCount: 5,
  missedFruitCount: 5,
};
const SPEED_BASE = { harvestOperatingHours: 1, travelStoppedHours: 0.04, harvestCount: 100 };
// 操作ステップ数は 1 作業あたりの平均、操作ステップ数の合計は、期間内の合計（1 件の入力なら、同じ値）
const OPERABILITY_BASE = {
  operationMinutes: 9,
  operationStepCount: 4,
  operationStepCountSum: 4,
  operationErrorCount: 0,
};
const MAINTAINABILITY_BASE = { failureCount: 2, recoveryMinutes: 0 };
const COST_BASE = {
  harvestCount: 120,
  harvestOperatingHours: 1,
  operatingHours: 2,
  failureCount: 0,
  recoveryMinutes: 0,
  damagedFruitCount: 0,
  wrongHarvestCount: 0,
  robotCostYenPerHour: 25,
  laborCostYenPerHour: 25,
  maintenanceCostYen: 0,
  electricityCostYen: 0,
};
const SAFETY_BASE = { emergencyStopCount: 0, nearMissCount: 0, operatingHours: 100 };
const DURABILITY_BASE = { operatingHours: 1000, failureCount: 1, recoveryMinutes: 60 };
const SATISFACTION_BASE = Object.fromEntries(
  SATISFACTION_TARGET_VIEWPOINT_IDS.map((id) => [satisfactionItemKey(id), 4]),
);

const CASES: readonly Case[] = [
  // 収穫精度（可販果率・認識精度のうち悪い方）
  {
    name: '収穫精度: 可販果率が90%ちょうどなら正常',
    viewpointId: 'harvestAccuracy',
    values: ACCURACY_BASE,
    expected: 'NORMAL',
  },
  {
    name: '収穫精度: 可販果率が90%未満なら注意',
    viewpointId: 'harvestAccuracy',
    values: { ...ACCURACY_BASE, damagedFruitCount: 6 },
    expected: 'CAUTION',
  },
  {
    name: '収穫精度: 可販果率が80%ちょうどなら注意',
    viewpointId: 'harvestAccuracy',
    values: { ...ACCURACY_BASE, damagedFruitCount: 10, wrongHarvestCount: 10 },
    expected: 'CAUTION',
  },
  {
    name: '収穫精度: 可販果率が80%未満なら異常',
    viewpointId: 'harvestAccuracy',
    values: { ...ACCURACY_BASE, damagedFruitCount: 15, wrongHarvestCount: 6 },
    expected: 'ERROR',
  },
  {
    name: '収穫精度: 認識精度が悪ければ、可販果率が正常でも注意',
    viewpointId: 'harvestAccuracy',
    values: { ...ACCURACY_BASE, missedFruitCount: 20 },
    expected: 'CAUTION',
  },
  {
    name: '収穫精度: 取り残し数が未取得なら不明',
    viewpointId: 'harvestAccuracy',
    values: { harvestCount: 100, damagedFruitCount: 0, wrongHarvestCount: 0 },
    expected: 'UNKNOWN',
  },
  {
    name: '収穫精度: 収穫数が0でも、取り残しがあれば、認識精度（0%）は判定でき、異常（可販果率は判定できない）',
    viewpointId: 'harvestAccuracy',
    values: { ...ACCURACY_BASE, harvestCount: 0 },
    expected: 'ERROR',
  },
  {
    name: '収穫精度: 収穫数も取り残し数も0なら、2 指標とも算出できず不明',
    viewpointId: 'harvestAccuracy',
    values: { ...ACCURACY_BASE, harvestCount: 0, missedFruitCount: 0 },
    expected: 'UNKNOWN',
  },
  // 収穫速度（走行停止率・平均処理時間・ステータスのうち最も悪いもの）
  {
    name: '収穫速度: すべて正常なら正常',
    viewpointId: 'harvestSpeed',
    values: SPEED_BASE,
    status: NORMAL_STATUS,
    expected: 'NORMAL',
  },
  {
    name: '収穫速度: 走行停止率が5%ちょうどなら注意',
    viewpointId: 'harvestSpeed',
    values: { ...SPEED_BASE, travelStoppedHours: 0.05 },
    status: NORMAL_STATUS,
    expected: 'CAUTION',
  },
  {
    name: '収穫速度: 走行停止率が10%以上なら異常',
    viewpointId: 'harvestSpeed',
    values: { ...SPEED_BASE, travelStoppedHours: 0.1 },
    status: NORMAL_STATUS,
    expected: 'ERROR',
  },
  {
    name: '収穫速度: 平均処理時間が60秒ちょうどなら注意',
    viewpointId: 'harvestSpeed',
    values: { ...SPEED_BASE, harvestCount: 60 },
    status: NORMAL_STATUS,
    expected: 'CAUTION',
  },
  {
    name: '収穫速度: 平均処理時間が120秒以上なら異常',
    viewpointId: 'harvestSpeed',
    values: { ...SPEED_BASE, harvestCount: 30 },
    status: NORMAL_STATUS,
    expected: 'ERROR',
  },
  {
    name: '収穫速度の「現在」: ステータスが注意なら、メトリクスが正常でも注意',
    viewpointId: 'harvestSpeed',
    values: SPEED_BASE,
    status: CAUTION_STATUS,
    horizon: 'SHORT',
    expected: 'CAUTION',
  },
  {
    name: '収穫速度の「現在」: ステータスが異常なら、メトリクスが正常でも異常',
    viewpointId: 'harvestSpeed',
    values: SPEED_BASE,
    status: ERROR_STATUS,
    horizon: 'SHORT',
    expected: 'ERROR',
  },
  {
    name: '収穫速度の「現在」: ステータスが未取得なら不明',
    viewpointId: 'harvestSpeed',
    values: SPEED_BASE,
    status: null,
    horizon: 'SHORT',
    expected: 'UNKNOWN',
  },
  {
    name: '収穫速度の「期間の評価」: ステータスが異常でも、平均処理時間・走行停止率だけで判定して正常',
    viewpointId: 'harvestSpeed',
    values: SPEED_BASE,
    status: ERROR_STATUS,
    horizon: 'LONG',
    expected: 'NORMAL',
  },
  {
    name: '収穫速度の「期間の評価」: ステータスが未取得でも、ほかの値が揃えば判定する',
    viewpointId: 'harvestSpeed',
    values: SPEED_BASE,
    status: null,
    horizon: 'LONG',
    expected: 'NORMAL',
  },
  {
    name: '収穫速度: 収穫稼働時間が0なら不明',
    viewpointId: 'harvestSpeed',
    values: { ...SPEED_BASE, harvestOperatingHours: 0 },
    status: NORMAL_STATUS,
    expected: 'UNKNOWN',
  },
  // 環境適応性（取得できた指標だけで判定）
  {
    name: '環境適応性: 4指標がすべて正常範囲なら正常',
    viewpointId: 'environmentalAdaptability',
    values: { temperatureCelsius: 20, humidityPercent: 60, illuminanceLux: 30000, co2Ppm: 900 },
    expected: 'NORMAL',
  },
  {
    name: '環境適応性: 温度1指標だけで判定する',
    viewpointId: 'environmentalAdaptability',
    values: { temperatureCelsius: 20 },
    expected: 'NORMAL',
  },
  {
    name: '環境適応性: 温度が25℃ちょうどなら注意',
    viewpointId: 'environmentalAdaptability',
    values: { temperatureCelsius: 25 },
    expected: 'CAUTION',
  },
  {
    name: '環境適応性: 湿度が90%以上なら異常',
    viewpointId: 'environmentalAdaptability',
    values: { temperatureCelsius: 20, humidityPercent: 90 },
    expected: 'ERROR',
  },
  {
    name: '環境適応性: CO2濃度が800ppm未満なら注意',
    viewpointId: 'environmentalAdaptability',
    values: { co2Ppm: 799 },
    expected: 'CAUTION',
  },
  {
    name: '環境適応性: 4指標すべて未取得なら不明',
    viewpointId: 'environmentalAdaptability',
    values: {},
    expected: 'UNKNOWN',
  },
  // 操作性
  {
    name: '操作性: すべて正常なら正常',
    viewpointId: 'operability',
    values: OPERABILITY_BASE,
    expected: 'NORMAL',
  },
  {
    name: '操作性: 操作ステップ数が0のとき、操作エラー率は0%で正常',
    viewpointId: 'operability',
    values: {
      operationMinutes: 0,
      operationStepCount: 0,
      operationStepCountSum: 0,
      operationErrorCount: 0,
    },
    expected: 'NORMAL',
  },
  {
    name: '操作性: 操作ステップ数が5回ちょうどなら注意',
    viewpointId: 'operability',
    values: { ...OPERABILITY_BASE, operationStepCount: 5, operationStepCountSum: 5 },
    expected: 'CAUTION',
  },
  {
    name: '操作性: 操作時間が10分ちょうどなら注意',
    viewpointId: 'operability',
    values: { ...OPERABILITY_BASE, operationMinutes: 10 },
    expected: 'CAUTION',
  },
  {
    name: '操作性: 操作エラー率が30%以上なら異常',
    viewpointId: 'operability',
    values: {
      operationMinutes: 1,
      operationStepCount: 9,
      operationStepCountSum: 9,
      operationErrorCount: 3,
    },
    expected: 'ERROR',
  },
  {
    name: '操作性: 操作時間が未取得なら不明',
    viewpointId: 'operability',
    values: { operationStepCount: 1, operationStepCountSum: 1, operationErrorCount: 0 },
    expected: 'UNKNOWN',
  },
  // メンテナンス性（MTTR は分から時間へ換算）
  {
    name: 'メンテナンス性: 故障回数が0ならMTTRは0で正常',
    viewpointId: 'maintainability',
    values: { failureCount: 0, recoveryMinutes: 0 },
    expected: 'NORMAL',
  },
  {
    name: 'メンテナンス性: MTTRが4時間未満なら正常',
    viewpointId: 'maintainability',
    values: { ...MAINTAINABILITY_BASE, recoveryMinutes: 479 },
    expected: 'NORMAL',
  },
  {
    name: 'メンテナンス性: MTTRが4時間ちょうどなら注意',
    viewpointId: 'maintainability',
    values: { ...MAINTAINABILITY_BASE, recoveryMinutes: 480 },
    expected: 'CAUTION',
  },
  {
    name: 'メンテナンス性: MTTRが8時間以上なら異常',
    viewpointId: 'maintainability',
    values: { ...MAINTAINABILITY_BASE, recoveryMinutes: 960 },
    expected: 'ERROR',
  },
  {
    name: 'メンテナンス性: ステータスが異常でも、MTTR だけで判定して正常',
    viewpointId: 'maintainability',
    values: MAINTAINABILITY_BASE,
    status: ERROR_STATUS,
    expected: 'NORMAL',
  },
  {
    name: 'メンテナンス性: ステータスが未取得でも、ほかの値が揃えば判定する',
    viewpointId: 'maintainability',
    values: MAINTAINABILITY_BASE,
    status: null,
    expected: 'NORMAL',
  },
  {
    name: 'メンテナンス性: 故障回数が未取得なら不明',
    viewpointId: 'maintainability',
    values: { recoveryMinutes: 0 },
    expected: 'UNKNOWN',
  },
  // コスト効率
  {
    name: 'コスト効率: 経済生産性が低くても、判定の指標が正常なら正常（経済生産性は判定に使わない）',
    viewpointId: 'costEfficiency',
    values: {
      ...COST_BASE,
      robotCostYenPerHour: 10000,
      laborCostYenPerHour: 5000,
      maintenanceCostYen: 5000,
      electricityCostYen: 5000,
    },
    expected: 'NORMAL',
  },
  {
    name: 'コスト効率: 稼働率が低ければ異常',
    viewpointId: 'costEfficiency',
    values: { ...COST_BASE, failureCount: 1, recoveryMinutes: 60 },
    expected: 'ERROR',
  },
  {
    name: 'コスト効率: 稼働時間が0なら不明',
    viewpointId: 'costEfficiency',
    values: { ...COST_BASE, operatingHours: 0 },
    expected: 'UNKNOWN',
  },
  {
    name: 'コスト効率: 運用コストの合計が0でも、判定できる（経済生産性は算出できないが、判定に使わない）',
    viewpointId: 'costEfficiency',
    values: { ...COST_BASE, robotCostYenPerHour: 0, laborCostYenPerHour: 0 },
    expected: 'NORMAL',
  },
  {
    name: 'コスト効率: 入力が1つでも未取得なら不明',
    viewpointId: 'costEfficiency',
    values: { ...COST_BASE, electricityCostYen: undefined },
    expected: 'UNKNOWN',
  },
  // 安全性
  {
    name: '安全性: 緊急停止もヒヤリハットもなければ正常',
    viewpointId: 'safety',
    values: SAFETY_BASE,
    expected: 'NORMAL',
  },
  {
    name: '安全性: 緊急停止頻度が1回/100稼働時間ちょうどなら注意',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, emergencyStopCount: 1 },
    expected: 'CAUTION',
  },
  {
    name: '安全性: 緊急停止頻度が5回/100稼働時間以上なら異常',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, emergencyStopCount: 5 },
    expected: 'ERROR',
  },
  {
    name: '安全性: ヒヤリハット頻度が5回/100稼働時間ちょうどなら注意',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, nearMissCount: 5 },
    expected: 'CAUTION',
  },
  {
    name: '安全性: ヒヤリハット頻度が20回/100稼働時間以上なら異常',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, nearMissCount: 20 },
    expected: 'ERROR',
  },
  {
    name: '安全性: 稼働時間が0で、緊急停止も、ヒヤリハットも0回なら不明',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, operatingHours: 0 },
    expected: 'UNKNOWN',
  },
  {
    name: '安全性: 稼働時間が0で、緊急停止が1回以上なら異常',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, emergencyStopCount: 1, operatingHours: 0 },
    expected: 'ERROR',
  },
  {
    name: '安全性: 稼働時間が0で、ヒヤリハットが1回以上なら異常',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, nearMissCount: 1, operatingHours: 0 },
    expected: 'ERROR',
  },
  {
    name: '安全性: 稼働時間が0でなければ、回数が1以上でも、頻度で判定する（10時間に1回は10回/100稼働時間で異常）',
    viewpointId: 'safety',
    values: { ...SAFETY_BASE, emergencyStopCount: 1, operatingHours: 10 },
    expected: 'ERROR',
  },
  {
    name: '安全性: 稼働時間が0でも、回数が未取得なら不明',
    viewpointId: 'safety',
    values: { emergencyStopCount: 1, operatingHours: 0 },
    expected: 'UNKNOWN',
  },
  // データ活用度合い
  {
    name: 'データ活用度合い: データ連携率が90%ちょうどなら正常',
    viewpointId: 'dataUtilization',
    values: { robotDataCount: 90, sensorDataCount: 90, manualDataCount: 0, totalDataCount: 200 },
    expected: 'NORMAL',
  },
  {
    name: 'データ活用度合い: データ連携率が90%未満なら注意',
    viewpointId: 'dataUtilization',
    values: { robotDataCount: 90, sensorDataCount: 89, manualDataCount: 0, totalDataCount: 200 },
    expected: 'CAUTION',
  },
  {
    name: 'データ活用度合い: データ連携率が70%ちょうどなら注意',
    viewpointId: 'dataUtilization',
    values: { robotDataCount: 70, sensorDataCount: 70, manualDataCount: 0, totalDataCount: 200 },
    expected: 'CAUTION',
  },
  {
    name: 'データ活用度合い: データ連携率が70%未満なら異常',
    viewpointId: 'dataUtilization',
    values: { robotDataCount: 70, sensorDataCount: 69, manualDataCount: 0, totalDataCount: 200 },
    expected: 'ERROR',
  },
  {
    name: 'データ活用度合い: 全データ数が0なら不明',
    viewpointId: 'dataUtilization',
    values: { robotDataCount: 0, sensorDataCount: 0, manualDataCount: 0, totalDataCount: 0 },
    expected: 'UNKNOWN',
  },
  {
    name: 'データ活用度合い: 全データ数が未取得なら不明',
    viewpointId: 'dataUtilization',
    values: {},
    expected: 'UNKNOWN',
  },
  // 耐久性
  {
    name: '耐久性: MTBFが500時間以上・稼働率95%以上なら正常',
    viewpointId: 'durability',
    values: DURABILITY_BASE,
    expected: 'NORMAL',
  },
  {
    name: '耐久性: 故障回数が0ならMTBFは稼働時間（500時間ちょうどで正常）',
    viewpointId: 'durability',
    values: { operatingHours: 500, failureCount: 0, recoveryMinutes: 0 },
    expected: 'NORMAL',
  },
  {
    name: '耐久性: MTBFが500時間未満なら注意',
    viewpointId: 'durability',
    values: { ...DURABILITY_BASE, operatingHours: 499 },
    expected: 'CAUTION',
  },
  {
    name: '耐久性: MTBFが100時間未満なら異常',
    viewpointId: 'durability',
    values: { ...DURABILITY_BASE, operatingHours: 99 },
    expected: 'ERROR',
  },
  {
    name: '耐久性: ステータスが注意でも、MTBF・稼働率だけで判定して正常',
    viewpointId: 'durability',
    values: DURABILITY_BASE,
    status: CAUTION_STATUS,
    expected: 'NORMAL',
  },
  {
    name: '耐久性: ステータスが未取得でも、ほかの値が揃えば判定する',
    viewpointId: 'durability',
    values: DURABILITY_BASE,
    status: null,
    expected: 'NORMAL',
  },
  {
    name: '耐久性: 稼働時間も故障回数も0なら稼働率を算出できず不明',
    viewpointId: 'durability',
    values: { operatingHours: 0, failureCount: 0, recoveryMinutes: 0 },
    expected: 'UNKNOWN',
  },
  // 満足度（総合満足度は小数第1位に丸める）
  {
    name: '満足度: 総合満足度が4.0なら正常',
    viewpointId: 'satisfaction',
    values: SATISFACTION_BASE,
    expected: 'NORMAL',
  },
  {
    name: '満足度: 総合満足度が3.9なら注意',
    viewpointId: 'satisfaction',
    values: { ...SATISFACTION_BASE, [satisfactionItemKey('safety')]: 3 },
    expected: 'CAUTION',
  },
  {
    name: '満足度: 総合満足度が3.0ちょうどなら注意',
    viewpointId: 'satisfaction',
    values: Object.fromEntries(Object.keys(SATISFACTION_BASE).map((key) => [key, 3])),
    expected: 'CAUTION',
  },
  {
    name: '満足度: 総合満足度が3.0未満なら異常',
    viewpointId: 'satisfaction',
    values: {
      ...Object.fromEntries(Object.keys(SATISFACTION_BASE).map((key) => [key, 3])),
      [satisfactionItemKey('safety')]: 1,
    },
    expected: 'ERROR',
  },
  {
    name: '満足度: 9観点のいずれかが未入力なら不明',
    viewpointId: 'satisfaction',
    values: { ...SATISFACTION_BASE, [satisfactionItemKey('safety')]: undefined },
    expected: 'UNKNOWN',
  },
];

describe('観点ごとの評価（viewpoint/ の判断基準）', () => {
  it.each(CASES)('$name', ({ viewpointId, values, status, horizon, expected }) => {
    // 未取得を表す undefined は、キーごと取り除く（取得できていない項目は、キーを持たない）
    const present: Record<string, number> = {};
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined) {
        present[key] = value;
      }
    }

    const result = evaluate(viewpointId, present, status ?? null, horizon);

    expect(result.status).toBe(expected);
  });

  it('10観点すべてに評価の定義がある', () => {
    expect(VIEWPOINT_DEFINITIONS.map((definition) => definition.id)).toEqual([...VIEWPOINT_IDS]);
  });

  it('短期評価（「現在」）を持つ観点は、重点 2 観点だけ。ほかの 8 観点は、持たない（ADR-0028 の D-1）', () => {
    const withoutShort = VIEWPOINT_DEFINITIONS.filter(
      (definition) => !definition.hasShortHorizon,
    ).map((definition) => definition.id);

    expect(withoutShort).toEqual([
      'harvestAccuracy',
      'operability',
      'maintainability',
      'costEfficiency',
      'safety',
      'dataUtilization',
      'durability',
      'satisfaction',
    ]);
  });
});

describe('メトリクスの算出', () => {
  it('収穫精度のメトリクスを、viewpoint/ の算出式どおりに算出する', () => {
    const result = evaluate('harvestAccuracy', {
      harvestCount: 100,
      damagedFruitCount: 4,
      wrongHarvestCount: 6,
      missedFruitCount: 25,
    });

    expect(result.metrics).toMatchObject({
      marketableFruitRatePercent: 90,
      missedFruitRatePercent: 20,
      recognitionAccuracyPercent: 80,
      damagedFruitRatePercent: 4,
    });
  });

  it('ステータスコードを判定に使わない観点は、ステータスを結果に含めない', () => {
    const accuracy = evaluate('harvestAccuracy', ACCURACY_BASE, NORMAL_STATUS);
    const unknown = evaluate('harvestAccuracy', {}, NORMAL_STATUS);

    expect(accuracy.statusDetail).toBeNull();
    expect(unknown.statusDetail).toBeNull();
  });

  it('収穫速度の平均処理時間と走行停止率を算出する。ステータスは、「現在」の結果だけに含める', () => {
    const values = { harvestOperatingHours: 2, travelStoppedHours: 0.1, harvestCount: 120 };

    const current = evaluate('harvestSpeed', values, NORMAL_STATUS, 'SHORT');
    const period = evaluate('harvestSpeed', values, NORMAL_STATUS, 'LONG');

    expect(current.metrics).toMatchObject({
      averageSecondsPerFruit: 60,
      travelStoppedRatePercent: 5,
    });
    expect(current.statusDetail).toEqual(NORMAL_STATUS);
    expect(period.metrics).toMatchObject({
      averageSecondsPerFruit: 60,
      travelStoppedRatePercent: 5,
    });
    expect(period.statusDetail).toBeNull();
    expect(period.indicatorStatuses).not.toHaveProperty('status');
  });

  it('メンテナンス性・耐久性は、ステータスを結果に含めない（ADR-0029）', () => {
    const maintainability = evaluate('maintainability', MAINTAINABILITY_BASE, ERROR_STATUS, 'LONG');
    const durability = evaluate('durability', DURABILITY_BASE, ERROR_STATUS, 'LONG');

    expect(maintainability.statusDetail).toBeNull();
    expect(maintainability.indicatorStatuses).not.toHaveProperty('status');
    expect(durability.statusDetail).toBeNull();
    expect(durability.indicatorStatuses).not.toHaveProperty('status');
  });

  it('コスト効率のMTBF・MTTR・稼働率・運用コスト（円/時間の合計）を算出する', () => {
    const result = evaluate('costEfficiency', {
      ...COST_BASE,
      failureCount: 2,
      recoveryMinutes: 240,
      operatingHours: 10,
      maintenanceCostYen: 100,
      electricityCostYen: 50,
    });

    expect(result.metrics).toMatchObject({
      mtbfHours: 5,
      mttrHours: 2,
      availabilityPercent: 71.428571,
      operatingCostYen: 200,
      harvestRatePerHour: 120,
    });
  });

  it('運用コストは、4つの費用（円/時間）の合計で、稼働時間を掛けない', () => {
    const shortHours = evaluate('costEfficiency', { ...COST_BASE, operatingHours: 2 });
    const longHours = evaluate('costEfficiency', { ...COST_BASE, operatingHours: 20 });

    expect(shortHours.metrics.operatingCostYen).toBe(50);
    expect(longHours.metrics.operatingCostYen).toBe(50);
  });

  it('経済生産性は、（可販果率 × 収穫速度 × 稼働率）÷ 運用コスト（円/時間）で、参考として算出する', () => {
    const result = evaluate('costEfficiency', {
      ...COST_BASE,
      damagedFruitCount: 12,
      maintenanceCostYen: 30,
      electricityCostYen: 20,
    });

    // 可販果率 90%・収穫速度 120 個/時間・稼働率 100%・運用コスト 100 円/時間
    expect(result.metrics.economicProductivity).toBe(1.08);
  });

  it('経済生産性は、判定の指標に含まれず、結果の指標ごとの判定にも出ない', () => {
    const result = evaluate('costEfficiency', COST_BASE);

    expect(result.metrics.economicProductivity).toBe(2.4);
    expect(result.indicatorStatuses).not.toHaveProperty('economicProductivity');
  });

  it('判断基準に経済生産性が残っていても（以前に保存した値）、無視して判定する', () => {
    const defaults = getDefaultCriteria('costEfficiency');
    const withStale = {
      ...defaults,
      criteria: [
        ...defaults.criteria,
        {
          indicator: 'economicProductivity',
          kind: 'LOWER' as const,
          label: '経済生産性',
          thresholds: { cautionBelow: 100, errorBelow: 90 },
        },
      ],
    };

    const result = evaluateHorizon({
      definition: getViewpointDefinition('costEfficiency'),
      measures: { values: COST_BASE, status: null },
      criteria: withStale,
    });

    expect(result.status).toBe('NORMAL');
    expect(result.indicatorStatuses).not.toHaveProperty('economicProductivity');
  });

  it('満足度の総合は、9観点の平均を小数第1位に丸める', () => {
    const values = {
      ...SATISFACTION_BASE,
      [satisfactionItemKey('safety')]: 5,
      [satisfactionItemKey('durability')]: 3,
    };

    const result = evaluate('satisfaction', values);

    expect(result.metrics.overallSatisfaction).toBe(4);
    expect(result.metrics[satisfactionItemKey('safety')]).toBe(5);
  });

  it('未取得の項目から作るメトリクスは、0 ではなく null にする', () => {
    const result = evaluate('safety', { emergencyStopCount: 1 });

    expect(result.metrics.emergencyStopPerHour).toBeNull();
    expect(result.metrics.emergencyStopCount).toBe(1);
  });
});

describe('診断メッセージと推奨アクション', () => {
  it('不明のときは、データ不足の旨・未取得の項目・取得または入力を確認する推奨アクションを示す', () => {
    const result = evaluate('safety', { emergencyStopCount: 1 });

    expect(result.status).toBe('UNKNOWN');
    expect(result.diagnosticMessage).toContain('データ不足のため評価できません');
    expect(result.diagnosticMessage).toContain('ヒヤリハット件数');
    expect(result.recommendedAction).toBe(UNKNOWN_ACTION);
  });

  it('不明の理由が算出不能（分母が0）のときは、その指標名を示す', () => {
    const result = evaluate('safety', { ...SAFETY_BASE, operatingHours: 0 });

    expect(result.diagnosticMessage).toContain('算出できない指標');
    expect(result.diagnosticMessage).toContain('緊急停止頻度');
  });

  it('稼働時間が0で回数が1以上のときは、異常とし、頻度は算出できないまま、回数と理由を診断メッセージに示す', () => {
    const result = evaluate('safety', {
      emergencyStopCount: 2,
      nearMissCount: 1,
      operatingHours: 0,
    });

    expect(result.status).toBe('ERROR');
    expect(result.unknownReason).toBeNull();
    expect(result.metrics.emergencyStopPerHour).toBeNull();
    expect(result.metrics.nearMissPerHour).toBeNull();
    expect(result.metrics.emergencyStopCount).toBe(2);
    expect(result.metrics.nearMissCount).toBe(1);
    expect(result.indicatorStatuses).toEqual({
      emergencyStopPerHour: 'ERROR',
      nearMissPerHour: 'ERROR',
    });
    expect(result.diagnosticMessage).toContain('安全性: 異常');
    expect(result.diagnosticMessage).toContain('稼働時間が 0 のため頻度は算出できません');
    expect(result.diagnosticMessage).toContain('緊急停止 2 回');
    expect(result.diagnosticMessage).toContain('ヒヤリハット 1 回');
    expect(result.diagnosticMessage).not.toContain('算出できない指標');
    expect(result.recommendedAction).toContain('対応が必要');
    expect(result.recommendedAction).toContain('現場で安全を確認');
  });

  it('正常のときも、診断メッセージと推奨アクションを付ける', () => {
    const result = evaluate('safety', SAFETY_BASE);

    expect(result.diagnosticMessage).toContain('安全性: 正常');
    expect(result.diagnosticMessage).toContain('緊急停止頻度 0.0回/100稼働時間（正常）');
    expect(result.recommendedAction).toContain('維持');
  });

  it('注意・異常のときは、観点ごとの推奨アクションを付ける', () => {
    const caution = evaluate('safety', { ...SAFETY_BASE, emergencyStopCount: 1 });
    const error = evaluate('safety', { ...SAFETY_BASE, emergencyStopCount: 5 });

    expect(caution.recommendedAction).toContain('確認が望ましい');
    expect(error.recommendedAction).toContain('対応が必要');
    expect(error.recommendedAction).toContain('現場で安全を確認');
  });

  it('ステータスコードの判定は、カテゴリ名ではなく名称で示す（収穫速度の「現在」）', () => {
    const current = evaluate('harvestSpeed', SPEED_BASE, CAUTION_STATUS, 'SHORT');
    const period = evaluate('harvestSpeed', SPEED_BASE, CAUTION_STATUS, 'LONG');

    expect(current.diagnosticMessage).toContain('ステータス 停止中（注意）');
    expect(period.diagnosticMessage).not.toContain('ステータス');
  });

  it('変更した判断基準による判定には、その旨を示す', () => {
    const custom = { ...getDefaultCriteria('safety'), isDefault: false, version: 'v2' };

    const result = evaluateHorizon({
      definition: getViewpointDefinition('safety'),
      measures: { values: SAFETY_BASE, status: null },
      criteria: custom,
    });

    expect(result.diagnosticMessage).toContain(CUSTOM_CRITERIA_NOTE);
  });

  it('不明の判定でも、変更した判断基準による判定である旨を示す', () => {
    const custom = { ...getDefaultCriteria('safety'), isDefault: false, version: 'v2' };

    const result = evaluateHorizon({
      definition: getViewpointDefinition('safety'),
      measures: { values: {}, status: null },
      criteria: custom,
    });

    expect(result.diagnosticMessage).toContain(CUSTOM_CRITERIA_NOTE);
  });

  it('判断基準に指標の条件がなければ、判断基準が未設定として不明にする', () => {
    const criteria = { ...getDefaultCriteria('safety'), criteria: [] };

    const result = evaluateHorizon({
      definition: getViewpointDefinition('safety'),
      measures: { values: SAFETY_BASE, status: null },
      criteria,
    });

    expect(result.status).toBe('UNKNOWN');
    expect(result.diagnosticMessage).toContain('判断基準が未設定');
  });

  it('判断基準の閾値を変更すると、判定が変わる', () => {
    const base = getDefaultCriteria('safety');
    const stricter = {
      ...base,
      isDefault: false,
      criteria: base.criteria.map((criterion) =>
        criterion.indicator === 'emergencyStopPerHour' && criterion.kind === 'UPPER'
          ? { ...criterion, thresholds: { cautionFrom: 0.1, errorFrom: 0.2 } }
          : criterion,
      ),
    };

    const result = evaluateHorizon({
      definition: getViewpointDefinition('safety'),
      measures: { values: { ...SAFETY_BASE, emergencyStopCount: 1 }, status: null },
      criteria: stricter,
    });

    expect(result.status).toBe('ERROR');
  });
});

describe('「不明」の理由の種類（ADR-0028 の D-1）', () => {
  it('必要な項目が未取得なら、データ不足', () => {
    const result = evaluate('safety', { emergencyStopCount: 1 });

    expect(result.unknownReason).toBe('DATA_SHORTAGE');
  });

  it('観測値が 1 つも取得できていなければ、データ不足', () => {
    const result = evaluate('environmentalAdaptability', {});

    expect(result.status).toBe('UNKNOWN');
    expect(result.unknownReason).toBe('DATA_SHORTAGE');
  });

  it('判断基準が未設定なら、データ不足（これまでの診断メッセージは「データ不足のため」）', () => {
    const result = evaluateHorizon({
      definition: getViewpointDefinition('safety'),
      measures: { values: SAFETY_BASE, status: null },
      criteria: { ...getDefaultCriteria('safety'), criteria: [] },
    });

    expect(result.unknownReason).toBe('DATA_SHORTAGE');
  });

  describe('分母が 0 で算出できないとき', () => {
    const evaluateSafetyWithoutDenominator = (horizon?: 'SHORT' | 'LONG') =>
      evaluateHorizon({
        definition: getViewpointDefinition('safety'),
        measures: { values: { ...SAFETY_BASE, operatingHours: 0 }, status: null },
        criteria: getDefaultCriteria('safety'),
        ...(horizon === undefined ? {} : { horizon }),
      });

    it('短期（「現在」）は、待てば解消する（累積のリセットの直後など）。診断メッセージは、データ不足とは言わない', () => {
      const result = evaluateSafetyWithoutDenominator('SHORT');

      expect(result.status).toBe('UNKNOWN');
      expect(result.unknownReason).toBe('BELOW_MIN_COUNT');
      expect(result.diagnosticMessage).not.toContain('データ不足');
      expect(result.diagnosticMessage).toContain('算出できない指標');
      // データの入力・取り込みでは解消しないため、確認を促さない
      expect(result.recommendedAction).toBe(UNKNOWN_WAIT_ACTION);
    });

    it('長期、または視点を指定しないときは、データ不足（これまでの診断メッセージのまま）', () => {
      for (const horizon of ['LONG', undefined] as const) {
        const result = evaluateSafetyWithoutDenominator(horizon);

        expect(result.status).toBe('UNKNOWN');
        expect(result.unknownReason).toBe('DATA_SHORTAGE');
        expect(result.diagnosticMessage).toContain('データ不足のため評価できません');
      }
    });
  });

  it('「不明」以外の結果は、理由を持たない（null）', () => {
    expect(evaluate('safety', SAFETY_BASE).unknownReason).toBeNull();
  });
});

describe('一部の指標が判定できないときの判定（全観点の部分判定）', () => {
  // 収穫数 0 で平均処理時間が算出できない。走行停止率は算出できる
  const speedValues = (travelStoppedHours: number) => ({
    harvestOperatingHours: 1,
    travelStoppedHours,
    harvestCount: 0,
  });

  it('判定できた指標が異常なら、判定できない指標があっても異常とし、判定できなかった指標を診断メッセージに添える', () => {
    for (const horizon of ['SHORT', 'LONG'] as const) {
      const result = evaluate('harvestSpeed', speedValues(0.9), NORMAL_STATUS, horizon);

      expect(result.status).toBe('ERROR');
      expect(result.unknownReason).toBeNull();
      expect(result.indicatorStatuses.travelStoppedRatePercent).toBe('ERROR');
      expect(result.indicatorStatuses.averageSecondsPerFruit).toBe('UNKNOWN');
      expect(result.diagnosticMessage).toContain('収穫速度: 異常');
      expect(result.diagnosticMessage).toContain('原因: 走行停止率');
      expect(result.diagnosticMessage).toContain('判定できなかった指標: 平均処理時間');
      expect(result.recommendedAction).toContain('対応が必要');
    }
  });

  it('判定できた指標が注意なら、注意とする', () => {
    for (const horizon of ['SHORT', 'LONG'] as const) {
      const result = evaluate('harvestSpeed', speedValues(0.07), NORMAL_STATUS, horizon);

      expect(result.status).toBe('CAUTION');
      expect(result.diagnosticMessage).toContain('判定できなかった指標: 平均処理時間');
    }
  });

  it('判定できた指標がすべて正常で、判定できない指標が残るときは、不明のまま（理由の種類は、短期は待てば解消・長期はデータ不足）', () => {
    const shortResult = evaluate('harvestSpeed', speedValues(0.04), NORMAL_STATUS, 'SHORT');
    const longResult = evaluate('harvestSpeed', speedValues(0.04), NORMAL_STATUS, 'LONG');

    expect(shortResult.status).toBe('UNKNOWN');
    expect(shortResult.unknownReason).toBe('BELOW_MIN_COUNT');
    expect(shortResult.diagnosticMessage).toContain('算出できない指標: 平均処理時間');
    expect(longResult.status).toBe('UNKNOWN');
    expect(longResult.unknownReason).toBe('DATA_SHORTAGE');
  });

  it('判定できた指標が 1 つもないときは、不明', () => {
    const result = evaluate(
      'harvestSpeed',
      { harvestOperatingHours: 0, travelStoppedHours: 0, harvestCount: 0 },
      null,
      'LONG',
    );

    expect(result.status).toBe('UNKNOWN');
    expect(result.diagnosticMessage).toContain('算出できない指標: 走行停止率、平均処理時間');
  });

  it('ステータスコードが異常なら、累積がすべて 0 で指標が算出できなくても、異常とする（「現在」だけ）', () => {
    const zero = { harvestOperatingHours: 0, travelStoppedHours: 0, harvestCount: 0 };

    const shortResult = evaluate('harvestSpeed', zero, ERROR_STATUS, 'SHORT');
    const longResult = evaluate('harvestSpeed', zero, ERROR_STATUS, 'LONG');

    expect(shortResult.status).toBe('ERROR');
    expect(shortResult.diagnosticMessage).toContain('ステータス 転倒（姿勢異常）（異常）');
    expect(longResult.status).toBe('UNKNOWN');
  });

  it('ステータスコードが正常で、指標がすべて算出できないときは、不明', () => {
    const zero = { harvestOperatingHours: 0, travelStoppedHours: 0, harvestCount: 0 };

    expect(evaluate('harvestSpeed', zero, NORMAL_STATUS, 'SHORT').status).toBe('UNKNOWN');
  });

  it('判断基準が未設定の指標があるときは、ほかの指標が異常でも、不明のまま', () => {
    const defaults = getDefaultCriteria('harvestSpeed');
    const result = evaluateHorizon({
      definition: getViewpointDefinition('harvestSpeed'),
      measures: { values: { ...SPEED_BASE, travelStoppedHours: 0.9 }, status: NORMAL_STATUS },
      criteria: {
        ...defaults,
        criteria: defaults.criteria.filter((c) => c.indicator !== 'averageSecondsPerFruit'),
      },
      horizon: 'SHORT',
    });

    expect(result.status).toBe('UNKNOWN');
    expect(result.diagnosticMessage).toContain('判断基準が未設定の指標: 平均処理時間');
  });

  it('コスト効率: 稼働率が算出できなくても、可販果率が異常なら、異常とする', () => {
    const result = evaluate('costEfficiency', {
      ...COST_BASE,
      operatingHours: 0,
      damagedFruitCount: 30,
    });

    expect(result.status).toBe('ERROR');
    expect(result.indicatorStatuses.availabilityPercent).toBe('UNKNOWN');
    expect(result.diagnosticMessage).toContain('判定できなかった指標: 稼働率');
  });

  it('コスト効率: 稼働率が算出できず、ほかの指標が正常なら、不明', () => {
    const result = evaluate('costEfficiency', { ...COST_BASE, operatingHours: 0 });

    expect(result.status).toBe('UNKNOWN');
  });

  it('耐久性: 稼働時間が 0 でも、故障が 1 回以上なら、MTBF は 0 時間で異常（記録された故障を見逃さない）', () => {
    const result = evaluate('durability', {
      operatingHours: 0,
      failureCount: 2,
      recoveryMinutes: 60,
    });

    expect(result.metrics.mtbfHours).toBe(0);
    expect(result.status).toBe('ERROR');
  });

  it('耐久性: 稼働時間が 0 で故障も 0 回のとき、MTBF は 0 ではなく算出できない（null）。稼働時間が 0 でなければ、故障回数 0 の MTBF は稼働時間', () => {
    const idle = evaluate('durability', { operatingHours: 0, failureCount: 0, recoveryMinutes: 0 });
    const running = evaluate('durability', {
      operatingHours: 1000,
      failureCount: 0,
      recoveryMinutes: 0,
    });

    expect(idle.metrics.mtbfHours).toBeNull();
    expect(idle.metrics.availabilityPercent).toBeNull();
    expect(idle.status).toBe('UNKNOWN');
    expect(running.metrics.mtbfHours).toBe(1000);
  });

  it('環境適応性は、取得できた指標だけで判定する（すべて正常なら正常。診断メッセージに、判定できなかった指標は添えない）', () => {
    const result = evaluate('environmentalAdaptability', { temperatureCelsius: 20 });

    expect(result.status).toBe('NORMAL');
    expect(result.diagnosticMessage).not.toContain('判定できなかった指標');
  });

  it('判定できない指標があっても、異常の判定を、保存済みの結果の再判定（rejudgeStatus）と同じにする', () => {
    const definition = getViewpointDefinition('harvestSpeed');
    const criteria = getDefaultCriteria('harvestSpeed');
    const evaluated = evaluate('harvestSpeed', speedValues(0.9), NORMAL_STATUS, 'SHORT');

    expect(
      rejudgeStatus({
        definition,
        horizon: 'SHORT',
        status: evaluated.status,
        metrics: evaluated.metrics,
        statusDetail: evaluated.statusDetail,
        indicatorStatuses: evaluated.indicatorStatuses,
        criteria,
      }),
    ).toBe('ERROR');
  });
});
