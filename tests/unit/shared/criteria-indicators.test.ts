import { describe, expect, it } from 'vitest';
import { getDefaultCriteria } from '@smart-farm/shared/constants/default-criteria';
import { OVERALL_SATISFACTION_METRIC_ID } from '@smart-farm/shared/constants/metrics';
import { VIEWPOINT_IDS } from '@smart-farm/shared/constants/viewpoints';
import { findIndicatorViolations } from '@smart-farm/shared/criteria-indicators';

const VIEWPOINT = VIEWPOINT_IDS[0];

describe('判断基準の指標の構成の検証（観点の既定値と同じ構成）', () => {
  it('既定値と同じ構成は、違反なし', () => {
    const criteria = getDefaultCriteria(VIEWPOINT).criteria;

    expect(findIndicatorViolations(VIEWPOINT, { criteria })).toEqual([]);
  });

  it('満足度の既定の判断基準は、総合満足度の指標名で定義されている', () => {
    const indicators = getDefaultCriteria('satisfaction').criteria.map((item) => item.indicator);

    expect(indicators).toEqual([OVERALL_SATISFACTION_METRIC_ID]);
  });

  it('この観点にない指標は、その位置の指標のエラーを返す', () => {
    const criteria = [...getDefaultCriteria(VIEWPOINT).criteria];
    const first = criteria[0];
    if (first === undefined) {
      throw new Error('既定値がない');
    }
    criteria[0] = { ...first, indicator: 'notInThisViewpoint' };

    const violations = findIndicatorViolations(VIEWPOINT, { criteria });

    expect(violations[0]?.name).toBe('criteria.0.indicator');
  });

  it('同じ指標の重複は、重複のエラーを返す', () => {
    const criteria = getDefaultCriteria(VIEWPOINT).criteria;
    const first = criteria[0];
    if (first === undefined) {
      throw new Error('既定値がない');
    }

    const violations = findIndicatorViolations(VIEWPOINT, { criteria: [...criteria, first] });

    expect(violations.some((violation) => violation.message.includes('重複'))).toBe(true);
  });

  it('指標の不足は、不足の指標を示すエラーを返す', () => {
    const criteria = getDefaultCriteria(VIEWPOINT).criteria.slice(1);

    const violations = findIndicatorViolations(VIEWPOINT, { criteria });

    expect(violations).toHaveLength(1);
    expect(violations[0]?.name).toBe('criteria');
    expect(violations[0]?.message).toContain('不足');
  });
});
