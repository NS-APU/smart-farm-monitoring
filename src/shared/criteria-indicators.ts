/**
 * 判断基準の指標の構成の検証（FR-5.7）。画面（保存前の事前検証）と API（保存・影響のプレビュー）で共有する。
 *
 * 指標の構成は、観点の既定値と同じ（指標の追加・削除・重複はできない）。
 * ステータス（ステータスコードのカテゴリ）で判定する指標は、ここでは編集できない。
 */

import type { FieldError } from './errors.ts';
import { getDefaultCriteria } from './constants/default-criteria.ts';
import type { ViewpointId } from './constants/viewpoints.ts';
import type { CriteriaUpdateRequest } from './schemas/criteria.ts';

export function findIndicatorViolations(
  viewpointId: ViewpointId,
  input: CriteriaUpdateRequest,
): FieldError[] {
  const expected = getDefaultCriteria(viewpointId).criteria.map((criterion) => criterion.indicator);
  const violations: FieldError[] = [];
  const seen = new Set<string>();
  input.criteria.forEach((criterion, index) => {
    if (!expected.includes(criterion.indicator)) {
      violations.push({
        name: `criteria.${String(index)}.indicator`,
        message: 'この観点で編集できない指標です（ステータスコードで判定する指標を含む）。',
      });
    } else if (seen.has(criterion.indicator)) {
      violations.push({
        name: `criteria.${String(index)}.indicator`,
        message: '同じ指標の条件が重複しています。',
      });
    }
    seen.add(criterion.indicator);
  });
  const missing = expected.filter((indicator) => !seen.has(indicator));
  if (violations.length === 0 && missing.length > 0) {
    violations.push({
      name: 'criteria',
      message: `すべての指標の条件を指定してください（不足: ${missing.join('、')}）。`,
    });
  }
  return violations;
}
