/**
 * 判断基準の表示用の変換（画面で、閾値を「条件」として示す。functional-specification.md 3.2）。
 * 境界は「以上」「未満」（evaluation.md 3章）。境界の定義は criteria-bands.ts が持ち、判定（grading.ts）・条件の文言・グラフの帯は、そこの帯から導く。
 */

import { criterionBands, type CriterionBand } from './criteria-bands.ts';
import { getMetricMeta, MISSING_VALUE_TEXT } from './constants/metrics.ts';
import type { JudgedStatus } from './constants/status.ts';
import type { Criterion } from './schemas/criteria.ts';

/** 行の順序（正常・注意・異常）。 */
const ROW_STATUSES: readonly JudgedStatus[] = ['NORMAL', 'CAUTION', 'ERROR'];

export interface CriterionRow {
  readonly status: JudgedStatus;
  /** 区分の条件（例: 「90%以上」）。 */
  readonly condition: string;
}

/** 数値を、3桁区切りで表示する（例: 10000 → 10,000）。非有限値（NaN・Infinity）は「—」。 */
export function formatThreshold(value: number): string {
  if (!Number.isFinite(value)) {
    return MISSING_VALUE_TEXT;
  }
  const [integerPart = '', fractionPart] = String(value).split('.');
  const grouped = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fractionPart === undefined ? grouped : `${grouped}.${fractionPart}`;
}

export interface DescribeOptions {
  /** 閾値の小数の桁数（指定しなければ、そのまま表示する。例: 満足度は 4.0）。 */
  readonly fractionDigits?: number;
}

/** 区分（正常・注意・異常）ごとの条件。帯から作る（同じ区分の帯は「、」でつなぐ）。 */
export function describeCriterionRows(
  criterion: Criterion,
  options: DescribeOptions = {},
): CriterionRow[] {
  const { unit } = getMetricMeta(criterion.indicator);
  const text = (value: number): string =>
    `${options.fractionDigits === undefined ? formatThreshold(value) : value.toFixed(options.fractionDigits)}${unit}`;
  const bands = criterionBands(criterion);
  return ROW_STATUSES.map((status) => ({
    status,
    condition: bands
      .filter((band) => band.status === status)
      .map((band) => describeBand(band, text))
      .join('、'),
  }));
}

function describeBand(band: CriterionBand, text: (value: number) => string): string {
  if (band.from === Number.NEGATIVE_INFINITY) {
    return `${text(band.to)}未満`;
  }
  if (band.to === Number.POSITIVE_INFINITY) {
    return `${text(band.from)}以上`;
  }
  return `${text(band.from)}以上${text(band.to)}未満`;
}

export { criterionBands, criterionStatusAt, type CriterionBand } from './criteria-bands.ts';
