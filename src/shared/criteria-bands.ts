/**
 * 判断基準の区分（帯）。境界は「以上」「未満」（evaluation.md 3章）で、その定義はこのファイルだけが持つ。
 * 判定（バックエンドの grading.ts）・条件の文言・グラフの帯は、すべてここの帯から導く。
 */

import type { JudgedStatus } from './constants/status.ts';
import type { Criterion } from './schemas/criteria.ts';

/** 判断基準の区分の範囲 [from, to)。下限なし・上限なしは無限大で示す。 */
export interface CriterionBand {
  readonly status: JudgedStatus;
  readonly from: number;
  readonly to: number;
}

/** 判断基準の区分を、数直線上の範囲にする（グラフの背景の帯。判定・条件の文言の元）。 */
export function criterionBands(criterion: Criterion): CriterionBand[] {
  switch (criterion.kind) {
    case 'UPPER': {
      const { cautionFrom, errorFrom } = criterion.thresholds;
      return [
        { status: 'NORMAL', from: Number.NEGATIVE_INFINITY, to: cautionFrom },
        { status: 'CAUTION', from: cautionFrom, to: errorFrom },
        { status: 'ERROR', from: errorFrom, to: Number.POSITIVE_INFINITY },
      ];
    }
    case 'LOWER': {
      const { errorBelow, cautionBelow } = criterion.thresholds;
      return [
        { status: 'ERROR', from: Number.NEGATIVE_INFINITY, to: errorBelow },
        { status: 'CAUTION', from: errorBelow, to: cautionBelow },
        { status: 'NORMAL', from: cautionBelow, to: Number.POSITIVE_INFINITY },
      ];
    }
    case 'RANGE': {
      const { errorLower, normalLower, normalUpper, errorUpper } = criterion.thresholds;
      return [
        { status: 'ERROR', from: Number.NEGATIVE_INFINITY, to: errorLower },
        { status: 'CAUTION', from: errorLower, to: normalLower },
        { status: 'NORMAL', from: normalLower, to: normalUpper },
        { status: 'CAUTION', from: normalUpper, to: errorUpper },
        { status: 'ERROR', from: errorUpper, to: Number.POSITIVE_INFINITY },
      ];
    }
  }
}

/**
 * 値が入る区分のステータス（判定・グラフの点の状態）。区分がなければ（判断基準のない指標、または NaN）null。
 * 範囲は、下限を含み、上限を含まない（以上・未満）。上限なし（+∞）の区分は、値が +∞ のときも含める。
 */
export function criterionStatusAt(
  bands: readonly CriterionBand[],
  value: number,
): JudgedStatus | null {
  return (
    bands.find(
      (band) =>
        value >= band.from &&
        (value < band.to || (band.to === Number.POSITIVE_INFINITY && value === band.to)),
    )?.status ?? null
  );
}
