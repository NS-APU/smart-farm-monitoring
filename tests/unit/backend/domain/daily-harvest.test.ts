/**
 * 日ごとの収穫数の計算（`computeDailyHarvest`）と、保存済みの日との合成（`mergeDailyHarvestDays`）の単体テスト
 * （ADR-0028 の D-3・D-4。Issue #607）。
 * 日ごと（JST の暦日）に、その日に使える手動の収穫数があれば手動だけ、なければ自動だけで、累積の値の増分を求める（取得元を混ぜない）。
 */

import { describe, expect, it } from 'vitest';
import {
  computeDailyHarvest,
  harvestRangeStart,
  mergeDailyHarvestDays,
} from '../../../../src/backend/domain/harvest/daily-harvest.ts';
import { aggregateMeasures } from '../../../../src/backend/domain/evaluation/measures.ts';
import type { DailyHarvestDay } from '../../../../src/shared/schemas/harvest.ts';
import { toEquipmentId } from '../../../../src/shared/schemas/common.ts';
import { ROBOT_ID, observation, statusCodeMap } from '../../../support/builders.ts';

// 日本時間 2026-10-09 12:00（今日 = 2026-10-09。今日の 0 時 = 2026-10-08T15:00:00Z）
const NOW = new Date('2026-10-09T03:00:00Z');
const OTHER_ROBOT_ID = toEquipmentId('ROBOT-T9');

function harvest(
  value: number | string | null,
  observedAt: string,
  options: {
    source?: 'AUTO_IMPORT' | 'MANUAL';
    quality?: 'VALID' | 'LATE' | 'INVALID' | 'MISSING';
    isDeleted?: boolean;
    receivedAt?: string;
    itemKey?: string;
    equipmentId?: typeof ROBOT_ID;
  } = {},
) {
  return observation({
    itemKey: options.itemKey ?? 'harvestCount',
    value,
    observedAt,
    ...(options.source === undefined ? {} : { source: options.source }),
    ...(options.quality === undefined ? {} : { quality: options.quality }),
    ...(options.isDeleted === undefined ? {} : { isDeleted: options.isDeleted }),
    ...(options.receivedAt === undefined ? {} : { receivedAt: options.receivedAt }),
    ...(options.equipmentId === undefined ? {} : { equipmentId: options.equipmentId }),
  });
}

function compute(
  observations: ReturnType<typeof harvest>[],
  options: { baseline?: ReturnType<typeof harvest>[]; days?: number; now?: Date } = {},
) {
  return computeDailyHarvest({
    equipmentId: ROBOT_ID,
    observations,
    baselineObservations: options.baseline ?? [],
    now: options.now ?? NOW,
    days: options.days ?? 38,
  });
}

/** 今日（2026-10-09）だけの結果の、収穫数と取得元。 */
function todayOf(days: readonly DailyHarvestDay[]): DailyHarvestDay | undefined {
  return days.find((day) => day.date === '2026-10-09');
}

describe('computeDailyHarvest: 1 日の値（累積の増分）', () => {
  it('その日の増分の合計。日の最初は、日の直前の値（基準）との差', () => {
    const days = compute([
      harvest(100, '2026-10-08T05:00:00Z'),
      harvest(105, '2026-10-09T01:00:00Z'),
      harvest(108, '2026-10-09T02:00:00Z'),
    ]);

    expect(todayOf(days)).toEqual({ date: '2026-10-09', count: 8, source: 'AUTO_IMPORT' });
  });

  it('基準がなければ、0 から数える（最初の日。評価の累積の規則と同じ）', () => {
    const days = compute([harvest(5, '2026-10-09T01:00:00Z'), harvest(8, '2026-10-09T02:00:00Z')]);

    expect(days).toEqual([{ date: '2026-10-09', count: 8, source: 'AUTO_IMPORT' }]);
  });

  it('期間より前の値（baselineObservations）を、基準に使う', () => {
    const days = compute([harvest(15, '2026-10-09T01:00:00Z')], {
      baseline: [harvest(10, '2026-08-01T00:00:00Z')],
    });

    expect(todayOf(days)?.count).toBe(5);
  });

  it('値が減ったら、リセットとみなし、減った時点の値そのものを増分にする（日の中）', () => {
    const days = compute([
      harvest(100, '2026-10-09T00:00:00Z'),
      harvest(110, '2026-10-09T01:00:00Z'),
      harvest(4, '2026-10-09T02:00:00Z'),
      harvest(9, '2026-10-09T02:30:00Z'),
    ]);

    // 基準なし: 100 + 10 + 4（リセット）+ 5
    expect(todayOf(days)?.count).toBe(119);
  });

  it('日付をまたぐリセット: 前日の最後の値より、今日の最初の値が小さければ、今日の最初の値が増分', () => {
    const days = compute([
      harvest(200, '2026-10-08T05:00:00Z'),
      harvest(5, '2026-10-09T01:00:00Z'),
    ]);

    expect(todayOf(days)?.count).toBe(5);
    expect(days.find((day) => day.date === '2026-10-08')?.count).toBe(200);
  });

  it('値が変わらない日は、増分 0 の日として記録する（記録がない日とは区別する）', () => {
    const days = compute([
      harvest(50, '2026-10-07T05:00:00Z'),
      harvest(50, '2026-10-08T05:00:00Z'),
      harvest(50, '2026-10-09T01:00:00Z'),
    ]);

    expect(days).toEqual([
      { date: '2026-10-07', count: 50, source: 'AUTO_IMPORT' },
      { date: '2026-10-08', count: 0, source: 'AUTO_IMPORT' },
      { date: '2026-10-09', count: 0, source: 'AUTO_IMPORT' },
    ]);
  });

  it('記録のない日は、結果に含めない（日付の昇順）', () => {
    const days = compute([
      harvest(10, '2026-10-05T05:00:00Z'),
      harvest(30, '2026-10-09T01:00:00Z'),
    ]);

    expect(days.map((day) => day.date)).toEqual(['2026-10-05', '2026-10-09']);
    expect(days.map((day) => day.count)).toEqual([10, 20]);
  });

  it('観測値が 1 件もなければ、空の配列', () => {
    expect(compute([])).toEqual([]);
  });

  it('日の区切りは日本時間: UTC 14:59:59.999 は前日、UTC 15:00:00 は翌日', () => {
    const days = compute([
      harvest(10, '2026-10-08T14:59:59.999Z'),
      harvest(25, '2026-10-08T15:00:00.000Z'),
    ]);

    expect(days).toEqual([
      { date: '2026-10-08', count: 10, source: 'AUTO_IMPORT' },
      { date: '2026-10-09', count: 15, source: 'AUTO_IMPORT' },
    ]);
  });
});

describe('computeDailyHarvest: 取得元（日ごとに、手動があれば手動。混ぜない）', () => {
  it('同じ日に自動と手動の両方があれば、手動だけを使う（自動の値は、足さない）', () => {
    const days = compute([
      harvest(100, '2026-10-09T00:00:00Z', { source: 'AUTO_IMPORT' }),
      harvest(140, '2026-10-09T02:00:00Z', { source: 'AUTO_IMPORT' }),
      harvest(30, '2026-10-09T01:00:00Z', { source: 'MANUAL' }),
    ]);

    expect(todayOf(days)).toEqual({ date: '2026-10-09', count: 30, source: 'MANUAL' });
  });

  it('日ごとに選ぶ: 手動のある日は手動、ない日は自動', () => {
    const days = compute([
      harvest(10, '2026-10-07T01:00:00Z', { source: 'AUTO_IMPORT' }),
      harvest(20, '2026-10-08T01:00:00Z', { source: 'AUTO_IMPORT' }),
      harvest(7, '2026-10-08T02:00:00Z', { source: 'MANUAL' }),
      harvest(30, '2026-10-09T01:00:00Z', { source: 'AUTO_IMPORT' }),
    ]);

    expect(days).toEqual([
      { date: '2026-10-07', count: 10, source: 'AUTO_IMPORT' },
      { date: '2026-10-08', count: 7, source: 'MANUAL' },
      // 自動の基準は、同じ取得元の前日の値（20）。手動の日の自動の値も、基準になる
      { date: '2026-10-09', count: 10, source: 'AUTO_IMPORT' },
    ]);
  });

  it('基準は、同じ取得元の、日の直前の値（取得元の違う値を、基準にしない）', () => {
    const days = compute([
      harvest(1000, '2026-10-07T01:00:00Z', { source: 'AUTO_IMPORT' }),
      harvest(50, '2026-10-07T02:00:00Z', { source: 'MANUAL' }),
      harvest(60, '2026-10-09T01:00:00Z', { source: 'MANUAL' }),
    ]);

    // 手動の基準は 50（自動の 1000 ではない。1000 を基準にすると、リセットと誤り、60 になる）
    expect(todayOf(days)).toEqual({ date: '2026-10-09', count: 10, source: 'MANUAL' });
  });

  it('手動の値が、日の途中までの累計でも、その日は手動だけで求める（手動の最後の入力より後の自動の分は含まない）', () => {
    const days = compute([
      harvest(0, '2026-10-08T14:00:00Z', { source: 'AUTO_IMPORT' }),
      harvest(5, '2026-10-09T00:00:00Z', { source: 'MANUAL' }),
      harvest(80, '2026-10-09T02:00:00Z', { source: 'AUTO_IMPORT' }),
    ]);

    expect(todayOf(days)).toEqual({ date: '2026-10-09', count: 5, source: 'MANUAL' });
  });

  it('論理削除・品質が使えない手動入力しかない日は、自動を使う（使える観測値だけで、取得元を決める）', () => {
    const days = compute([
      harvest(10, '2026-10-09T00:00:00Z', { source: 'AUTO_IMPORT' }),
      harvest(500, '2026-10-09T01:00:00Z', { source: 'MANUAL', isDeleted: true }),
      harvest(600, '2026-10-09T02:00:00Z', { source: 'MANUAL', quality: 'INVALID' }),
      harvest(null, '2026-10-09T02:30:00Z', { source: 'MANUAL', quality: 'MISSING' }),
    ]);

    expect(todayOf(days)).toEqual({ date: '2026-10-09', count: 10, source: 'AUTO_IMPORT' });
  });
});

describe('computeDailyHarvest: 使う観測値', () => {
  it('品質が LATE の観測値は使う。INVALID・MISSING・論理削除・欠損・文字列は使わない', () => {
    const days = compute([
      harvest(10, '2026-10-09T00:00:00Z', { quality: 'LATE' }),
      harvest(500, '2026-10-09T00:10:00Z', { quality: 'INVALID' }),
      harvest(null, '2026-10-09T00:20:00Z', { quality: 'MISSING' }),
      harvest(700, '2026-10-09T00:30:00Z', { isDeleted: true }),
      harvest('abc', '2026-10-09T00:40:00Z'),
      harvest(15, '2026-10-09T01:00:00Z'),
    ]);

    expect(todayOf(days)?.count).toBe(15);
  });

  it('使える観測値が 1 件もない日は、記録なし（使えない値だけの日は、0 の日にしない）', () => {
    const days = compute([
      harvest(700, '2026-10-09T00:30:00Z', { isDeleted: true }),
      harvest(500, '2026-10-09T00:10:00Z', { quality: 'INVALID' }),
    ]);

    expect(days).toEqual([]);
  });

  it('現在より後の計測日時・現在までに受信していない観測値は、使わない', () => {
    const days = compute([
      harvest(10, '2026-10-09T01:00:00Z'),
      harvest(99, '2026-10-09T03:00:00.001Z'),
      harvest(77, '2026-10-09T02:00:00Z', { receivedAt: '2026-10-09T03:00:00.001Z' }),
    ]);

    expect(todayOf(days)?.count).toBe(10);
  });

  it('現在ちょうどの計測日時・受信日時は使う', () => {
    const days = compute([harvest(10, '2026-10-09T03:00:00Z')]);

    expect(todayOf(days)?.count).toBe(10);
  });

  it('収穫数以外の項目、別の設備の観測値は、使わない', () => {
    const days = compute([
      harvest(900, '2026-10-09T01:00:00Z', { itemKey: 'damagedFruitCount' }),
      harvest(800, '2026-10-09T01:00:00Z', { equipmentId: OTHER_ROBOT_ID }),
      harvest(10, '2026-10-09T01:30:00Z'),
    ]);

    expect(todayOf(days)?.count).toBe(10);
  });

  it('基準にも、使えない観測値（論理削除・品質）を使わない', () => {
    const days = compute([harvest(15, '2026-10-09T01:00:00Z')], {
      baseline: [
        harvest(14, '2026-09-01T00:00:00Z', { isDeleted: true }),
        harvest(13, '2026-08-01T00:00:00Z'),
      ],
    });

    // 論理削除の 14 でなく、使える 13 が基準
    expect(todayOf(days)?.count).toBe(2);
  });
});

describe('computeDailyHarvest: 窓（今日を含む days 日）', () => {
  it('days = 38 は、今日の 37 日前から今日まで。それより前の日は、結果に含めない（基準には使う）', () => {
    const days = compute([
      harvest(100, '2026-08-31T05:00:00Z'), // 窓の 2 日前（2026-09-01 の前日）
      harvest(130, '2026-09-02T05:00:00Z'), // 窓の最初の日（今日の 37 日前）
      harvest(150, '2026-09-03T05:00:00Z'),
    ]);

    expect(days).toEqual([
      // 基準は、窓より前の 100（読んだ観測値の中の値）
      { date: '2026-09-02', count: 30, source: 'AUTO_IMPORT' },
      { date: '2026-09-03', count: 20, source: 'AUTO_IMPORT' },
    ]);
  });

  it('days = 7 は、今日の 6 日前から今日まで', () => {
    const days = compute(
      [
        harvest(10, '2026-10-02T05:00:00Z'), // 7 日前（窓の外）
        harvest(20, '2026-10-03T05:00:00Z'), // 6 日前（窓の最初の日）
        harvest(35, '2026-10-09T01:00:00Z'),
      ],
      { days: 7 },
    );

    expect(days).toEqual([
      { date: '2026-10-03', count: 10, source: 'AUTO_IMPORT' },
      { date: '2026-10-09', count: 15, source: 'AUTO_IMPORT' },
    ]);
  });

  it('harvestRangeStart: 今日（JST）から days - 1 日前の暦日', () => {
    expect(harvestRangeStart(NOW, 38)).toBe('2026-09-02');
    expect(harvestRangeStart(NOW, 7)).toBe('2026-10-03');
    expect(harvestRangeStart(NOW, 1)).toBe('2026-10-09');
    // UTC では 10-09 でも、日本時間で 10-10 の 0 時以降なら、今日は 10-10
    expect(harvestRangeStart(new Date('2026-10-09T15:00:00Z'), 7)).toBe('2026-10-04');
  });
});

describe('computeDailyHarvest: 評価の累積の規則との一致', () => {
  it('自動だけの 1 日の値は、評価（aggregateMeasures）の、同じ期間の増分の合計と一致する', () => {
    const rows = [
      harvest(100, '2026-10-08T05:00:00Z'),
      harvest(120, '2026-10-09T00:00:00Z'),
      harvest(3, '2026-10-09T01:00:00Z'),
      harvest(11, '2026-10-09T02:00:00Z'),
    ];
    const start = new Date('2026-10-08T15:00:00Z');
    const measures = aggregateMeasures({
      observations: rows.filter((row) => Date.parse(row.observedAt) >= start.getTime()),
      priorObservations: rows.filter((row) => Date.parse(row.observedAt) < start.getTime()),
      horizon: 'LONG',
      from: start,
      to: NOW,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: false },
      coverageSlotMinutes: 15,
    });

    expect(todayOf(compute(rows))?.count).toBe(measures.values.harvestCount);
  });
});

describe('mergeDailyHarvestDays: 保存済みの日と、再計算した日の合成', () => {
  const day = (date: string, count: number, source: DailyHarvestDay['source'] = 'AUTO_IMPORT') => ({
    date,
    count,
    source,
  });

  it('再計算の開始日以降は、再計算した値に置き換える。それより前の保存済みの日は残す', () => {
    const merged = mergeDailyHarvestDays(
      [day('2026-10-01', 1), day('2026-10-02', 2), day('2026-10-03', 3), day('2026-10-09', 9)],
      [day('2026-10-03', 30), day('2026-10-08', 80)],
      '2026-10-03',
      NOW,
    );

    expect(merged).toEqual([
      day('2026-10-01', 1),
      day('2026-10-02', 2),
      day('2026-10-03', 30),
      day('2026-10-08', 80),
    ]);
  });

  it('再計算の範囲で、記録がなくなった日（論理削除など）は、消える', () => {
    const merged = mergeDailyHarvestDays(
      [day('2026-10-05', 5), day('2026-10-08', 8), day('2026-10-09', 9)],
      [day('2026-10-09', 90)],
      '2026-10-06',
      NOW,
    );

    expect(merged).toEqual([day('2026-10-05', 5), day('2026-10-09', 90)]);
  });

  it('取得元も、再計算した値に置き換わる（自動 → 手動）', () => {
    const merged = mergeDailyHarvestDays(
      [day('2026-10-09', 9, 'AUTO_IMPORT')],
      [day('2026-10-09', 4, 'MANUAL')],
      '2026-10-09',
      NOW,
    );

    expect(merged).toEqual([day('2026-10-09', 4, 'MANUAL')]);
  });

  it('窓（今日を含む 38 日）の外の日は、落とす（古い日・今日より後の日）', () => {
    const merged = mergeDailyHarvestDays(
      [day('2026-09-01', 1), day('2026-09-02', 2), day('2026-10-10', 10)],
      [day('2026-10-09', 9)],
      '2026-10-03',
      NOW,
    );

    // 窓は、2026-09-02〜2026-10-09
    expect(merged).toEqual([day('2026-09-02', 2), day('2026-10-09', 9)]);
  });

  it('保存済みがなければ、再計算した日だけ', () => {
    expect(mergeDailyHarvestDays([], [day('2026-10-09', 9)], '2026-10-03', NOW)).toEqual([
      day('2026-10-09', 9),
    ]);
  });

  it('引数の配列を書き換えない', () => {
    const existing = [day('2026-10-01', 1)];
    const recomputed = [day('2026-10-09', 9)];

    mergeDailyHarvestDays(existing, recomputed, '2026-10-03', NOW);

    expect(existing).toEqual([day('2026-10-01', 1)]);
    expect(recomputed).toEqual([day('2026-10-09', 9)]);
  });
});
