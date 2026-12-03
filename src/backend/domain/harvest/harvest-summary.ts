/**
 * 収穫の情報の集計（ADR-0028 の D-3。Issue #607）。ロボットごとの日ごとの収穫数（`DailyHarvestRecord`）から、
 * ダッシュボードの「収穫の情報」を求める（純粋関数）。
 * - 本日・今月: 記録のあるロボットの合計。記録が 1 件もなければ null（0 では代用しない。評価と同じ原則）
 * - 今月の見込み: 昨日までの今月の累計 + 今日から月末までの日数（今日を含む）× 直近 7 日（昨日まで）の日平均。
 *   今日の実績は、日の途中で値が揺れないように、見込みに使わない。見込みが今月の実績より小さいときは、実績を見込みとして示す（実績があるときだけ）。
 *   今月の記録がなくても、前月の窓に有効な日が 3 日以上あれば、出す（月初）
 * - 日ごとの系列（`daily`）: ミニ棒グラフ用に、同じ集計から、日ごとの合計を、今月の初日（と直近 7 日の早いほう）から今日まで並べる。記録のない日は null
 * - 日平均: ハウスの日ごとの合計（その日に記録のあるロボットの合計）の平均。記録が 1 台もない日は平均から除き、記録があって 0 の日は 0 として入れる
 */

import {
  HARVEST_CHART_RECENT_DAYS,
  HARVEST_FORECAST_MIN_DAYS,
  HARVEST_FORECAST_WINDOW_DAYS,
} from '@smart-farm/shared/constants/harvest';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type {
  DailyHarvestRecord,
  HarvestDailyPoint,
  HarvestForecast,
  HarvestInfo,
} from '@smart-farm/shared/schemas/harvest';
import { addJstDays, daysInJstMonth, jstDateKey, jstMonthKey } from '@smart-farm/shared/time';

export interface SummarizeHarvestInput {
  /** ロボットごとの日ごとの収穫数（保存のあるロボットだけ）。`robotIds` にないロボットは、使わない。 */
  readonly records: ReadonlyMap<EquipmentId, DailyHarvestRecord>;
  /** 集計の対象のロボット。 */
  readonly robotIds: readonly EquipmentId[];
  /** データが古いロボット（自動取り込みの最終の受信が、基準より古い）。収穫数の合計には含め、台数だけを数える。 */
  readonly staleRobotIds: ReadonlySet<EquipmentId>;
  readonly now: Date;
}

function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

/** ハウスの日ごとの合計（記録のあるロボットの合計）と、その日に手動のロボットがいるか。 */
interface HouseDay {
  count: number;
  hasManual: boolean;
}

function houseDaysOf(
  records: readonly DailyHarvestRecord[],
): ReadonlyMap<string, Readonly<HouseDay>> {
  const byDate = new Map<string, HouseDay>();
  for (const record of records) {
    for (const day of record.days) {
      const houseDay = byDate.get(day.date) ?? { count: 0, hasManual: false };
      houseDay.count += day.count;
      houseDay.hasManual ||= day.source === 'MANUAL';
      byDate.set(day.date, houseDay);
    }
  }
  return byDate;
}

/**
 * 今月の見込み。日平均に使える日が足りないときだけ null。今月の記録が 1 件もなくても（`monthCount` が null）、前月の窓に有効な日があれば出す
 * （昨日までの今月の累計は 0。月初から出せる）。実績との比較は、実績があるときだけ。
 */
function forecastOf(
  houseDays: ReadonlyMap<string, Readonly<HouseDay>>,
  monthCount: number | null,
  now: Date,
): HarvestForecast | null {
  const today = jstDateKey(now);
  const windowStart = addJstDays(today, -HARVEST_FORECAST_WINDOW_DAYS);
  const windowCounts = [...houseDays]
    .filter(([date]) => date >= windowStart && date < today)
    .map(([, houseDay]) => houseDay.count);
  if (windowCounts.length < HARVEST_FORECAST_MIN_DAYS) {
    return null;
  }
  const dailyAverage = sum(windowCounts) / windowCounts.length;
  const monthPrefix = jstMonthKey(now);
  const throughYesterday = sum(
    [...houseDays]
      .filter(([date]) => date.startsWith(monthPrefix) && date < today)
      .map(([, houseDay]) => houseDay.count),
  );
  // 今日から月末までの日数（今日を含む）
  const remainingDays = daysInJstMonth(now) - Number(today.slice(-2)) + 1;
  const projected = Math.round(throughYesterday + remainingDays * dailyAverage);
  return {
    monthCount: monthCount === null ? projected : Math.max(projected, monthCount),
    dailyAverage,
    basisDays: windowCounts.length,
  };
}

/**
 * 日ごとの系列（ミニ棒グラフ用）。今月の初日と、今日から 6 日前（直近 7 日。今日を含む）の早いほうから、今日まで、1 日ずつ。
 * 範囲に記録のある日が 1 日もなければ、空（グラフを出さない）。
 */
function dailySeriesOf(
  houseDays: ReadonlyMap<string, Readonly<HouseDay>>,
  now: Date,
): HarvestDailyPoint[] {
  const today = jstDateKey(now);
  const monthStart = `${jstMonthKey(now)}-01`;
  const recentStart = addJstDays(today, -(HARVEST_CHART_RECENT_DAYS - 1));
  const start = monthStart < recentStart ? monthStart : recentStart;
  const series: HarvestDailyPoint[] = [];
  for (let date = start; date <= today; date = addJstDays(date, 1)) {
    const houseDay = houseDays.get(date);
    series.push({
      date,
      count: houseDay === undefined ? null : houseDay.count,
      isManual: houseDay?.hasManual ?? false,
    });
  }
  return series.some((point) => point.count !== null) ? series : [];
}

export function summarizeHarvest(input: SummarizeHarvestInput): HarvestInfo {
  const { robotIds, staleRobotIds, now } = input;
  const today = jstDateKey(now);
  const monthPrefix = jstMonthKey(now);
  const records = robotIds.flatMap((robotId) => {
    const record = input.records.get(robotId);
    return record === undefined ? [] : [record];
  });
  const houseDays = houseDaysOf(records);

  const todayDay = houseDays.get(today);
  const monthDays = [...houseDays].filter(([date]) => date.startsWith(monthPrefix));
  const monthCount = monthDays.length === 0 ? null : sum(monthDays.map(([, day]) => day.count));
  const forecast = forecastOf(houseDays, monthCount, now);

  return {
    date: today,
    todayCount: todayDay === undefined ? null : todayDay.count,
    todayIsManual: todayDay?.hasManual ?? false,
    monthCount,
    manualDates: monthDays
      .filter(([, day]) => day.hasManual)
      .map(([date]) => date)
      .sort(),
    forecast,
    forecastUnavailable: forecast === null ? 'INSUFFICIENT_DAYS' : null,
    daily: dailySeriesOf(houseDays, now),
    robotCount: robotIds.length,
    unavailableRobotCount: robotIds.filter(
      (robotId) =>
        staleRobotIds.has(robotId) || (input.records.get(robotId)?.days.length ?? 0) === 0,
    ).length,
  };
}
