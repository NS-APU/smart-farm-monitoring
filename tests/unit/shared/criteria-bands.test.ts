/**
 * 判断基準の境界（以上・未満）の単体テスト。
 * 期待するステータスの表（直書き）と、バックエンドの判定（judgeByCriterion）・帯（criterionStatusAt）が一致することを確かめる。
 */

import { describe, expect, it } from 'vitest';
import { judgeByCriterion } from '../../../src/backend/domain/evaluation/grading.ts';
import { criterionBands, criterionStatusAt } from '../../../src/shared/criteria-text.ts';
import type { JudgedStatus } from '../../../src/shared/constants/status.ts';
import type { Criterion } from '../../../src/shared/schemas/criteria.ts';

const upper: Criterion = {
  indicator: 'travelStoppedRatePercent',
  kind: 'UPPER',
  thresholds: { cautionFrom: 5, errorFrom: 10 },
  label: '走行停止率',
};
const lower: Criterion = {
  indicator: 'marketableFruitRatePercent',
  kind: 'LOWER',
  thresholds: { errorBelow: 80, cautionBelow: 90 },
  label: '可販果率',
};
const range: Criterion = {
  indicator: 'temperatureCelsius',
  kind: 'RANGE',
  thresholds: { errorLower: 0, normalLower: 10, normalUpper: 25, errorUpper: 35 },
  label: '温度',
};

const NEG = Number.NEGATIVE_INFINITY;
const POS = Number.POSITIVE_INFINITY;

/** [判断基準, 値, 期待するステータス]（閾値の「ちょうど」・直前・直後、±無限大）。 */
const FINITE_CASES: ReadonlyArray<readonly [string, Criterion, number, JudgedStatus]> = [
  ['上限型', upper, NEG, 'NORMAL'],
  ['上限型', upper, 4.999, 'NORMAL'],
  ['上限型', upper, 5, 'CAUTION'],
  ['上限型', upper, 5.001, 'CAUTION'],
  ['上限型', upper, 9.999, 'CAUTION'],
  ['上限型', upper, 10, 'ERROR'],
  ['上限型', upper, 10.001, 'ERROR'],
  ['上限型', upper, POS, 'ERROR'],
  ['下限型', lower, NEG, 'ERROR'],
  ['下限型', lower, 79.999, 'ERROR'],
  ['下限型', lower, 80, 'CAUTION'],
  ['下限型', lower, 80.001, 'CAUTION'],
  ['下限型', lower, 89.999, 'CAUTION'],
  ['下限型', lower, 90, 'NORMAL'],
  ['下限型', lower, 90.001, 'NORMAL'],
  ['下限型', lower, POS, 'NORMAL'],
  ['範囲型', range, NEG, 'ERROR'],
  ['範囲型', range, -0.001, 'ERROR'],
  ['範囲型', range, 0, 'CAUTION'],
  ['範囲型', range, 0.001, 'CAUTION'],
  ['範囲型', range, 9.999, 'CAUTION'],
  ['範囲型', range, 10, 'NORMAL'],
  ['範囲型', range, 10.001, 'NORMAL'],
  ['範囲型', range, 24.999, 'NORMAL'],
  ['範囲型', range, 25, 'CAUTION'],
  ['範囲型', range, 25.001, 'CAUTION'],
  ['範囲型', range, 34.999, 'CAUTION'],
  ['範囲型', range, 35, 'ERROR'],
  ['範囲型', range, 35.001, 'ERROR'],
  ['範囲型', range, POS, 'ERROR'],
];

describe('判定の境界（以上・未満）', () => {
  it.each(FINITE_CASES)('%s: 値 %j は、%j と判定する', (_name, criterion, value, expected) => {
    expect(judgeByCriterion(criterion, value)).toBe(expected);
  });

  it.each(FINITE_CASES.filter(([, , value]) => value !== POS))(
    '%s: 値 %j の帯のステータスは、判定と一致する',
    (_name, criterion, value, expected) => {
      expect(criterionStatusAt(criterionBands(criterion), value)).toBe(expected);
    },
  );
});

describe('NaN の判定（従来の結果を保つ）', () => {
  it.each([
    ['上限型', upper, 'NORMAL'],
    ['下限型', lower, 'NORMAL'],
    ['範囲型', range, 'CAUTION'],
  ] as const)('%s: NaN は %s と判定する', (_name, criterion, expected) => {
    expect(judgeByCriterion(criterion, Number.NaN)).toBe(expected);
  });
});
