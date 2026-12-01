/**
 * 日ごとの収穫数（ロボットごと。ADR-0028 の D-3・D-4。Issue #607）の計算（純粋関数）。
 * 日（JST の暦日）ごとに、その日に使える手動の収穫数があれば手動だけ、なければ自動だけで、累積の値の増分を求める。
 * 1 日の中では、取得元を混ぜない（別のカウンターがつながり、増分が壊れるため）。使える観測値が 1 件もない日は、記録なし（結果に含めない）。
 * 増分の規則（リセットなど）は、評価の累積の規則（`cumulativeIncrement`。D-26）をそのまま使う。
 */

import { HARVEST_DAILY_WINDOW_DAYS } from '@smart-farm/shared/constants/harvest';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { DailyHarvestDay } from '@smart-farm/shared/schemas/harvest';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import { addJstDays, jstDateKey, startOfJstDateKey } from '@smart-farm/shared/time';
import {
  baselineKey,
  createBaselineIndex,
  cumulativeIncrement,
  usableObservedMs,
} from '../evaluation/measures.ts';

const HARVEST_ITEM_KEY = 'harvestCount';

export interface ComputeDailyHarvestInput {
  readonly equipmentId: EquipmentId;
  /** 評価が読んだ観測値（期間内。窓より前の値も、基準に使う）。 */
  readonly observations: readonly Observation[];
  /**
   * 読んだ範囲より前の値（設備・項目ごとの最新の 1 件。取得元は問わない）。
   * 限界: 取得元ごとの基準は、読んだ観測値と、この値だけから求める。読んだ範囲に、ある取得元の値がなく、基準の値が別の取得元のものだったとき、
   * その取得元の基準は 0 になり、その日の値が大きく出うる（評価の累積の値〔`aggregateMeasures`〕と同じ限界）。
   */
  readonly baselineObservations: readonly Observation[];
  readonly now: Date;
  /** 今日を含む、計算する日数。 */
  readonly days: number;
}

/** 計算する範囲の最初の日（今日を含む `days` 日の、最も古い日。YYYY-MM-DD）。 */
export function harvestRangeStart(now: Date, days: number): string {
  return addJstDays(jstDateKey(now), -(days - 1));
}

interface DayPoints {
  readonly auto: { observedMs: number; value: number }[];
  readonly manual: { observedMs: number; value: number }[];
}

/**
 * 今日を含む `days` 日分の、日ごとの収穫数（日付の昇順）。記録のない日は、含めない。
 * 現在より後の計測日時・現在までに受信していない観測値は、使わない（評価と同じ）。
 */
export function computeDailyHarvest(input: ComputeDailyHarvestInput): DailyHarvestDay[] {
  const { equipmentId, now } = input;
  const knownAtMs = now.getTime();
  const rangeStart = harvestRangeStart(now, input.days);
  const candidates = [...input.baselineObservations, ...input.observations].filter(
    (observation) =>
      observation.equipmentId === equipmentId && observation.itemKey === HARVEST_ITEM_KEY,
  );

  const byDate = new Map<string, DayPoints>();
  for (const observation of candidates) {
    const observedMs = usableObservedMs(observation, knownAtMs);
    if (
      observedMs === undefined ||
      Number.isNaN(observedMs) ||
      observedMs > knownAtMs ||
      typeof observation.value !== 'number'
    ) {
      continue;
    }
    const date = jstDateKey(new Date(observedMs));
    if (date < rangeStart) {
      continue;
    }
    let points = byDate.get(date);
    if (points === undefined) {
      points = { auto: [], manual: [] };
      byDate.set(date, points);
    }
    (observation.source === 'MANUAL' ? points.manual : points.auto).push({
      observedMs,
      value: observation.value,
    });
  }

  const baselines = createBaselineIndex(candidates, knownAtMs);
  return [...byDate.keys()].sort().map((date) => {
    const points = byDate.get(date) ?? { auto: [], manual: [] };
    const source = points.manual.length > 0 ? 'MANUAL' : 'AUTO_IMPORT';
    const used = (source === 'MANUAL' ? points.manual : points.auto).toSorted(
      (left, right) => left.observedMs - right.observedMs,
    );
    // 基準は、使う取得元の、日の直前の値だけ（取得元を混ぜない）
    const baseline =
      baselines
        .before(startOfJstDateKey(date).getTime())
        .get(baselineKey({ equipmentId, itemKey: HARVEST_ITEM_KEY, source })) ?? 0;
    return {
      date,
      count: cumulativeIncrement(
        used.map((point) => point.value),
        baseline,
      ),
      source,
    };
  });
}

/**
 * 保存済みの日と、再計算した日を合わせる。再計算の開始日以降は、再計算した日に置き換える（記録がなくなった日は、消える）。
 * それより前の保存済みの日は、そのまま残す。窓（今日を含む 38 日）の外の日は、落とす。
 */
export function mergeDailyHarvestDays(
  existing: readonly DailyHarvestDay[],
  recomputed: readonly DailyHarvestDay[],
  recomputedFromDate: string,
  now: Date,
): DailyHarvestDay[] {
  const windowStart = harvestRangeStart(now, HARVEST_DAILY_WINDOW_DAYS);
  const today = jstDateKey(now);
  return [
    ...existing.filter((day) => day.date < recomputedFromDate),
    ...recomputed.filter((day) => day.date >= recomputedFromDate),
  ]
    .filter((day) => day.date >= windowStart && day.date <= today)
    .sort((left, right) => left.date.localeCompare(right.date));
}
