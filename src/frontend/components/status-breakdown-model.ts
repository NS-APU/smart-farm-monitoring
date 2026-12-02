/**
 * 「期間の評価」の内訳（ドーナツ＋表。Issue #605。ADR-0028 の D-2）の、純粋な部分: 総数・割合・扇形の角度と形・観点名の仕分け。
 * 描画（SVG・表・吹き出し）は status-breakdown.tsx。グラフのライブラリは使わない（依存を増やさない）。
 */

import { EVALUATION_STATUSES, type EvaluationStatus } from '@smart-farm/shared/constants/status';
import type { StatusCounts } from '@smart-farm/shared/schemas/evaluation';

/** ドーナツの描画領域（viewBox は 0〜DONUT_SIZE の正方形）。表示の直径は、CSS で約 160px にする。 */
export const DONUT_SIZE = 160;
export const DONUT_CENTER = DONUT_SIZE / 2;
/** 外径・内径。外側に、区切り線（扇形の枠線）の半分の余白を残す。 */
export const DONUT_OUTER_RADIUS = 76;
export const DONUT_INNER_RADIUS = 48;

const DEGREES_PER_TURN = 360;
const DEGREES_PER_HALF_TURN = 180;
const PERCENT = 100;
/** path の座標の小数の桁数（文字列を安定させる）。 */
const COORDINATE_DIGITS = 3;

/** 観点の総数（4 つの状態の件数の合計）。 */
export function totalOf(counts: StatusCounts): number {
  return EVALUATION_STATUSES.reduce((sum, status) => sum + counts[status], 0);
}

/** 割合（整数の%。四捨五入）。合計が 100% にならなくてもよい。総数が 0 のときは 0%。 */
export function percentOf(count: number, total: number): number {
  return total === 0 ? 0 : Math.round((count / total) * PERCENT);
}

/** 1 つの扇形。角度は、12 時を 0 度として時計回り。 */
export interface DonutSegment {
  readonly status: EvaluationStatus;
  readonly count: number;
  readonly startDegrees: number;
  readonly endDegrees: number;
  /** 全観点が同じ状態（完全な輪）。塗りつぶしの規則は evenodd にする。 */
  readonly isFullRing: boolean;
  /** SVG の path の d。 */
  readonly path: string;
}

function round(value: number): number {
  const factor = 10 ** COORDINATE_DIGITS;
  // `+ 0` は、-0 を 0 にする
  return Math.round(value * factor) / factor + 0;
}

/** 中心から、半径 radius・角度 degrees（12 時から時計回り）の点。 */
function pointAt(radius: number, degrees: number): string {
  const radians = (degrees * Math.PI) / DEGREES_PER_HALF_TURN;
  return `${round(DONUT_CENTER + radius * Math.sin(radians))} ${round(DONUT_CENTER - radius * Math.cos(radians))}`;
}

/** 扇形（輪の一部）の path。半円以下は large-arc が 0、半円を超えると 1。 */
function sectorPath(startDegrees: number, endDegrees: number): string {
  const large = endDegrees - startDegrees > DEGREES_PER_HALF_TURN ? 1 : 0;
  const outer = DONUT_OUTER_RADIUS;
  const inner = DONUT_INNER_RADIUS;
  return [
    `M ${pointAt(outer, startDegrees)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${pointAt(outer, endDegrees)}`,
    `L ${pointAt(inner, endDegrees)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${pointAt(inner, startDegrees)}`,
    'Z',
  ].join(' ');
}

/** 完全な輪の path。始点と終点が同じ円弧は描けないため、外周・内周を、それぞれ半円 2 つで描く。 */
function fullRingPath(): string {
  const outer = DONUT_OUTER_RADIUS;
  const inner = DONUT_INNER_RADIUS;
  return [
    `M ${pointAt(outer, 0)}`,
    `A ${outer} ${outer} 0 1 1 ${pointAt(outer, DEGREES_PER_HALF_TURN)}`,
    `A ${outer} ${outer} 0 1 1 ${pointAt(outer, 0)}`,
    'Z',
    `M ${pointAt(inner, 0)}`,
    `A ${inner} ${inner} 0 1 0 ${pointAt(inner, DEGREES_PER_HALF_TURN)}`,
    `A ${inner} ${inner} 0 1 0 ${pointAt(inner, 0)}`,
    'Z',
  ].join(' ');
}

/**
 * ドーナツの扇形。12 時から時計回りに、正常 → 注意 → 異常 → 不明の順（`EVALUATION_STATUSES`）。
 * 0 件の状態は、扇形を作らない。最後の扇形の終わりは、丸めの誤差を残さず、ちょうど 360 度にする。
 */
export function donutSegments(counts: StatusCounts): readonly DonutSegment[] {
  const total = totalOf(counts);
  const present = EVALUATION_STATUSES.filter((status) => counts[status] > 0);
  let accumulated = 0;
  return present.map((status, index) => {
    const startDegrees = (accumulated / total) * DEGREES_PER_TURN;
    accumulated += counts[status];
    const isLast = index === present.length - 1;
    const endDegrees = isLast ? DEGREES_PER_TURN : (accumulated / total) * DEGREES_PER_TURN;
    const isFullRing = present.length === 1;
    return {
      status,
      count: counts[status],
      startDegrees,
      endDegrees,
      isFullRing,
      path: isFullRing ? fullRingPath() : sectorPath(startDegrees, endDegrees),
    };
  });
}

/** 状態ごとの観点の名前。渡された順（「期間の評価」のカードの表示順）のまま。 */
export function groupNamesByStatus(
  viewpoints: readonly { readonly name: string; readonly status: EvaluationStatus }[],
): Readonly<Record<EvaluationStatus, readonly string[]>> {
  const grouped: Record<EvaluationStatus, string[]> = {
    NORMAL: [],
    CAUTION: [],
    ERROR: [],
    UNKNOWN: [],
  };
  for (const viewpoint of viewpoints) {
    grouped[viewpoint.status].push(viewpoint.name);
  }
  return grouped;
}
