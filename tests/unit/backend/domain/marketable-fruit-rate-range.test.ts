/**
 * 可販果率の範囲外（0〜100% の外）は、算出できない（null。不正）として扱う。
 * 損傷数・誤収穫数の合計が収穫数を上回る入力（複数の入力にまたがる矛盾を含む）で、負の率を、そのまま判定に使わない。
 * 評価（`evaluateHorizon`）と、保存済みの結果の再判定（`rejudgeStatus`）で、同じ結果になる。
 */

import { describe, expect, it } from 'vitest';
import { getDefaultCriteria } from '../../../../src/shared/constants/default-criteria.ts';
import {
  evaluateHorizon,
  rejudgeStatus,
} from '../../../../src/backend/domain/evaluation/engine.ts';
import {
  isMarketableFruitRateOutOfRange,
  marketableFruitRatePercent,
} from '../../../../src/backend/domain/evaluation/viewpoints/helpers.ts';
import { getViewpointDefinition } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';

const OUT_OF_RANGE_MESSAGE =
  '可販果率が範囲外のため算出できません。損傷・誤収穫・収穫数の入力を確認してください。';

const ACCURACY_VALUES = {
  harvestCount: 10,
  damagedFruitCount: 8,
  wrongHarvestCount: 9,
  missedFruitCount: 0,
};
const COST_VALUES = {
  harvestCount: 120,
  harvestOperatingHours: 1,
  operatingHours: 2,
  failureCount: 0,
  recoveryMinutes: 0,
  damagedFruitCount: 100,
  wrongHarvestCount: 100,
  robotCostYenPerHour: 25,
  laborCostYenPerHour: 25,
  maintenanceCostYen: 0,
  electricityCostYen: 0,
};

describe('可販果率の算出（範囲外は算出できない）', () => {
  it('損傷数 + 誤収穫数が収穫数を上回り、率が 0% を下回るときは、算出できない（null）', () => {
    const values = { harvestCount: 10, damagedFruitCount: 8, wrongHarvestCount: 9 };

    expect(marketableFruitRatePercent(values)).toBeNull();
    expect(isMarketableFruitRateOutOfRange(values)).toBe(true);
  });

  it('境界（0% ちょうど・100%）は、有効', () => {
    expect(
      marketableFruitRatePercent({ harvestCount: 10, damagedFruitCount: 6, wrongHarvestCount: 4 }),
    ).toBe(0);
    expect(
      marketableFruitRatePercent({ harvestCount: 10, damagedFruitCount: 0, wrongHarvestCount: 0 }),
    ).toBe(100);
    expect(
      isMarketableFruitRateOutOfRange({
        harvestCount: 10,
        damagedFruitCount: 6,
        wrongHarvestCount: 4,
      }),
    ).toBe(false);
  });

  it('入力が欠けている・収穫数が 0 のときは、範囲外ではなく、算出できない（範囲外ではない）', () => {
    expect(marketableFruitRatePercent({ harvestCount: 10, damagedFruitCount: 1 })).toBeNull();
    expect(isMarketableFruitRateOutOfRange({ harvestCount: 10, damagedFruitCount: 1 })).toBe(false);
    const zero = { harvestCount: 0, damagedFruitCount: 1, wrongHarvestCount: 1 };
    expect(marketableFruitRatePercent(zero)).toBeNull();
    expect(isMarketableFruitRateOutOfRange(zero)).toBe(false);
  });
});

describe('可販果率が範囲外のときの評価と再判定', () => {
  function evaluate(
    viewpointId: 'harvestAccuracy' | 'costEfficiency',
    values: Record<string, number>,
  ) {
    return evaluateHorizon({
      definition: getViewpointDefinition(viewpointId),
      measures: { values, status: null },
      criteria: getDefaultCriteria(viewpointId),
      horizon: 'LONG',
    });
  }

  it('収穫精度: 可販果率を算出できず（null）、異常・注意に倒さない。診断メッセージに、範囲外の理由と入力の確認を示す', () => {
    const result = evaluate('harvestAccuracy', ACCURACY_VALUES);

    expect(result.metrics.marketableFruitRatePercent).toBeNull();
    expect(result.status).toBe('UNKNOWN');
    expect(result.indicatorStatuses.marketableFruitRatePercent).toBe('UNKNOWN');
    expect(result.diagnosticMessage).toContain('算出できない指標: 可販果率');
    expect(result.diagnosticMessage).toContain(OUT_OF_RANGE_MESSAGE);
    expect(result.diagnosticMessage).not.toContain('収穫数や稼働時間が 0 などのため');
  });

  it('コスト効率: 同じく、可販果率は算出できず、範囲外の理由を示す', () => {
    const result = evaluate('costEfficiency', COST_VALUES);

    expect(result.metrics.marketableFruitRatePercent).toBeNull();
    expect(result.status).toBe('UNKNOWN');
    expect(result.diagnosticMessage).toContain(OUT_OF_RANGE_MESSAGE);
  });

  it('範囲内なら、従来どおり判定する（異常の率は、異常のまま）', () => {
    const result = evaluate('harvestAccuracy', {
      harvestCount: 100,
      damagedFruitCount: 15,
      wrongHarvestCount: 10,
      missedFruitCount: 8,
    });

    expect(result.metrics.marketableFruitRatePercent).toBe(75);
    expect(result.status).toBe('ERROR');
    expect(result.diagnosticMessage).not.toContain('範囲外');
  });

  it('収穫数が 0 の算出不能には、範囲外の理由を付けない（従来の理由のまま）', () => {
    const result = evaluate('harvestAccuracy', {
      harvestCount: 0,
      damagedFruitCount: 1,
      wrongHarvestCount: 1,
      missedFruitCount: 0,
    });

    expect(result.diagnosticMessage).toContain('収穫数や稼働時間が 0 などのため');
    expect(result.diagnosticMessage).not.toContain('範囲外');
  });

  it('保存済みの結果の再判定（判断基準の影響のプレビュー）も、同じ結果（不明のまま）', () => {
    for (const viewpointId of ['harvestAccuracy', 'costEfficiency'] as const) {
      const values = viewpointId === 'harvestAccuracy' ? ACCURACY_VALUES : COST_VALUES;
      const evaluated = evaluate(viewpointId, values);

      const rejudged = rejudgeStatus({
        definition: getViewpointDefinition(viewpointId),
        horizon: 'LONG',
        status: evaluated.status,
        metrics: evaluated.metrics,
        indicatorStatuses: evaluated.indicatorStatuses,
        statusDetail: null,
        criteria: getDefaultCriteria(viewpointId),
      });

      expect(rejudged).toBe(evaluated.status);
    }
  });

  it('保存済みのメトリクスが、範囲外の率（null になっていない古い結果）でも、再判定は、評価と同じ判定を当てる', () => {
    // 修正前に保存された、負の率の結果。「不明」でない結果は、判断基準を当て直す（従来の動作を変えない）
    const rejudged = rejudgeStatus({
      definition: getViewpointDefinition('harvestAccuracy'),
      horizon: 'LONG',
      status: 'ERROR',
      metrics: { marketableFruitRatePercent: -70, recognitionAccuracyPercent: 95 },
      indicatorStatuses: {
        marketableFruitRatePercent: 'ERROR',
        recognitionAccuracyPercent: 'NORMAL',
      },
      statusDetail: null,
      criteria: getDefaultCriteria('harvestAccuracy'),
    });

    expect(rejudged).toBe('ERROR');
  });
});
