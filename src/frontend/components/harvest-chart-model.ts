/**
 * 「収穫の情報」のミニ棒グラフのモデル（純粋関数。#619 の論点 5）。描画は harvest-mini-chart.tsx。
 * ダッシュボードの応答の日ごとの系列（`harvest.daily`）から、「本日」のタイル（直近 7 日）と「今月」のタイル（今月の日）の系列を切り出し、
 * 棒の高さ（最大を 1 とした割合）を求める。
 */

import { HARVEST_CHART_RECENT_DAYS } from '@smart-farm/shared/constants/harvest';
import type { HarvestDailyPoint } from '@smart-farm/shared/schemas/harvest';

/** 「YYYY-MM」の長さ。 */
const MONTH_KEY_LENGTH = 'YYYY-MM'.length;

/** 本日のタイル: 直近 7 日（今日を含む）。系列は、今日までの連続した日で、7 日以上あるため、末尾の 7 日。 */
export function recentPoints(daily: readonly HarvestDailyPoint[]): HarvestDailyPoint[] {
  return daily.slice(-HARVEST_CHART_RECENT_DAYS);
}

/** 今月のタイル: 今日と同じ月の日だけ（前月の日は含めない）。 */
export function monthPoints(
  daily: readonly HarvestDailyPoint[],
  today: string,
): HarvestDailyPoint[] {
  const monthKey = today.slice(0, MONTH_KEY_LENGTH);
  return daily.filter((point) => point.date.startsWith(monthKey));
}

/** 棒 1 本分。`ratio` は、系列の最大を 1 とした高さの割合。記録のない日は null（棒なし）。0 の日は 0（低い印）。 */
export interface ChartBar {
  readonly date: string;
  readonly count: number | null;
  readonly isManual: boolean;
  readonly isToday: boolean;
  readonly ratio: number | null;
}

export function barsOf(points: readonly HarvestDailyPoint[], today: string): ChartBar[] {
  const max = Math.max(0, ...points.map((point) => point.count ?? 0));
  return points.map((point) => ({
    date: point.date,
    count: point.count,
    isManual: point.isManual,
    isToday: point.date === today,
    ratio: point.count === null ? null : max === 0 ? 0 : point.count / max,
  }));
}
