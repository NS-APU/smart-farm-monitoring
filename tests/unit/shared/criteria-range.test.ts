import { describe, expect, it } from 'vitest';
import {
  CriteriaUpdateRequestSchema,
  CriterionSchema,
  findThresholdRangeViolation,
  validateCriteriaInput,
} from '@smart-farm/shared/schemas/criteria';

const upper = (indicator: string, cautionFrom: number, errorFrom: number) => ({
  indicator,
  kind: 'UPPER' as const,
  thresholds: { cautionFrom, errorFrom },
  label: '条件',
});
const lower = (indicator: string, errorBelow: number, cautionBelow: number) => ({
  indicator,
  kind: 'LOWER' as const,
  thresholds: { errorBelow, cautionBelow },
  label: '条件',
});

describe('判断基準の閾値の範囲（V-028）', () => {
  it('率（%）の指標の閾値は、0〜100 の範囲で、保存できる（境界を含む）', () => {
    expect(CriterionSchema.safeParse(lower('marketableFruitRatePercent', 0, 100)).success).toBe(
      true,
    );
    expect(CriterionSchema.safeParse(upper('missedFruitRatePercent', 5, 10)).success).toBe(true);
  });

  it.each([
    ['異常下限が負（常に異常にならない）', lower('marketableFruitRatePercent', -10, 80)],
    ['上限が 100 を超える', upper('missedFruitRatePercent', 5, 150)],
    ['湿度（%）の上限が 100 を超える', upper('humidityPercent', 80, 150)],
  ])('%s基準は、保存できない（範囲の理由を返す）', (_name, criterion) => {
    const result = CriterionSchema.safeParse(criterion);

    expect(result.success).toBe(false);
    expect(findThresholdRangeViolation(criterion)).toContain('0〜100');
  });

  it('率以外の指標（時間・環境の値）は、範囲を検証しない。大小関係の検証は、従来どおり', () => {
    expect(CriterionSchema.safeParse(upper('mttrHours', 2, 500)).success).toBe(true);
    expect(CriterionSchema.safeParse(upper('temperatureCelsius', 35, 45)).success).toBe(true);
    expect(CriterionSchema.safeParse(upper('mttrHours', 5, 2)).success).toBe(false);
  });
});

describe('判断基準の保存時の検証: 率以外の指標の下限・未知の指標', () => {
  const request = (criterion: unknown) => ({ criteria: [criterion] });

  it.each([
    ['時間（MTTR）', upper('mttrHours', -1, 5)],
    ['秒/果実（平均処理時間）', upper('averageSecondsPerFruit', -5, 10)],
    ['円（運用コスト）', upper('operatingCostYen', -100, 500)],
    ['回/100稼働時間（緊急停止頻度）', upper('emergencyStopPerHour', -0.1, 0.5)],
    ['個/時間（収穫速度）', lower('harvestRatePerHour', -1, 10)],
    ['件（ロボットデータ取得数）', lower('robotDataCount', -2, 5)],
    ['経済生産性', lower('economicProductivity', -1, 1)],
    ['照度', lower('illuminanceLux', -10, 100)],
    ['CO2 濃度', lower('co2Ppm', -10, 300)],
  ])('%sの閾値が負の基準は、保存の入力として拒否する（0 以上の理由を返す）', (_name, criterion) => {
    const errors = validateCriteriaInput(request(criterion));

    expect(errors).toHaveLength(1);
    expect(errors[0]?.name).toBe('criteria.0.thresholds');
    expect(errors[0]?.message).toContain('0 以上');
  });

  it('下限の 0 は保存できる。温度は負の閾値を許す', () => {
    expect(validateCriteriaInput(request(upper('mttrHours', 0, 5)))).toEqual([]);
    expect(validateCriteriaInput(request(lower('temperatureCelsius', -5, 5)))).toEqual([]);
  });

  it('未知の指標（指標のメタ情報にも項目カタログにもない識別子）は、保存の入力として拒否する', () => {
    const errors = validateCriteriaInput(request(upper('unknownIndicator', 1, 2)));

    expect(errors).toHaveLength(1);
    expect(errors[0]?.name).toBe('criteria.0.indicator');
  });

  it('保存済みの判断基準の読み出し用のスキーマ（CriterionSchema）は、負の閾値・未知の指標を拒否しない', () => {
    expect(CriterionSchema.safeParse(upper('mttrHours', -1, 5)).success).toBe(true);
    expect(CriterionSchema.safeParse(upper('unknownIndicator', 1, 2)).success).toBe(true);
    expect(CriteriaUpdateRequestSchema.safeParse(request(upper('mttrHours', -1, 5))).success).toBe(
      false,
    );
  });
});
