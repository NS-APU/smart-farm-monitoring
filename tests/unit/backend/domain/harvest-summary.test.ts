/**
 * 収穫の情報の集計（`summarizeHarvest`。ADR-0028 の D-3。Issue #607）の単体テスト。
 * ロボットごとの日ごとの収穫数から、本日・今月の収穫数、手動入力の日、今月の見込み（昨日までの今月の累計 +
 * 今日から月末までの日数 × 直近 7 日〔昨日まで〕の日平均）、記録がない・古いロボットの台数を求める。記録がないときは、0 でなく null。
 */

import { describe, expect, it } from 'vitest';
import { summarizeHarvest } from '../../../../src/backend/domain/harvest/harvest-summary.ts';
import { toEquipmentId, type EquipmentId } from '../../../../src/shared/schemas/common.ts';
import type {
  DailyHarvestDay,
  DailyHarvestRecord,
} from '../../../../src/shared/schemas/harvest.ts';

// 日本時間 2026-10-09 12:00（今日 = 2026-10-09。10 月は 31 日なので、今日から月末まで 23 日）
const NOW = new Date('2026-10-09T03:00:00Z');
const R1 = toEquipmentId('ROBOT-T1');
const R2 = toEquipmentId('ROBOT-T2');
const R3 = toEquipmentId('ROBOT-T3');

function day(
  date: string,
  count: number,
  source: DailyHarvestDay['source'] = 'AUTO_IMPORT',
): DailyHarvestDay {
  return { date, count, source };
}

function record(equipmentId: EquipmentId, days: readonly DailyHarvestDay[]): DailyHarvestRecord {
  return { equipmentId, days: [...days], updatedAt: NOW.toISOString() };
}

/** 10 月の指定した日（1〜）。 */
const oct = (dayOfMonth: number): string => `2026-10-${String(dayOfMonth).padStart(2, '0')}`;

/** 10 月の連続した日（from〜to）に、同じ収穫数を並べる。 */
function octDays(from: number, to: number, count: number): DailyHarvestDay[] {
  return Array.from({ length: to - from + 1 }, (_, index) => day(oct(from + index), count));
}

function summarize(
  records: readonly DailyHarvestRecord[],
  options: {
    robotIds?: readonly EquipmentId[];
    stale?: readonly EquipmentId[];
    now?: Date;
  } = {},
) {
  return summarizeHarvest({
    records: new Map(records.map((item) => [item.equipmentId, item])),
    robotIds: options.robotIds ?? records.map((item) => item.equipmentId),
    staleRobotIds: new Set(options.stale ?? []),
    now: options.now ?? NOW,
  });
}

describe('summarizeHarvest: 本日・今月の収穫数', () => {
  it('今日の記録があるロボットの合計を本日、今月の記録がある日の合計を今月とする（今日を含む）', () => {
    const info = summarize([
      record(R1, [...octDays(2, 8, 100), day(oct(9), 40)]),
      record(R2, [day(oct(8), 10), day(oct(9), 5)]),
    ]);

    expect(info).toMatchObject({
      date: '2026-10-09',
      todayCount: 45,
      todayIsManual: false,
      monthCount: 700 + 40 + 10 + 5,
      robotCount: 2,
      unavailableRobotCount: 0,
    });
  });

  it('今日の収穫数が 0 の記録は、0（記録なしの null とは区別する）', () => {
    const info = summarize([record(R1, [day(oct(8), 3), day(oct(9), 0)])]);

    expect(info.todayCount).toBe(0);
    expect(info.monthCount).toBe(3);
  });

  it('今日の記録が 1 台もなければ本日は null。今月は、記録がある日の合計', () => {
    const info = summarize([record(R1, [day(oct(7), 20), day(oct(8), 30)])]);

    expect(info.todayCount).toBeNull();
    expect(info.todayIsManual).toBe(false);
    expect(info.monthCount).toBe(50);
  });

  it('今月の記録が 1 件もなければ、本日も今月も null（前月の記録だけでは、今月にしない）', () => {
    const info = summarize([record(R1, [day('2026-09-29', 20), day('2026-09-30', 30)])]);

    expect(info.todayCount).toBeNull();
    expect(info.monthCount).toBeNull();
    expect(info.manualDates).toEqual([]);
  });

  it('保存の対象のロボット以外（ハウスから外れたロボット）の記録は、数えない', () => {
    const info = summarize([record(R1, [day(oct(9), 7)]), record(R2, [day(oct(9), 100)])], {
      robotIds: [R1],
    });

    expect(info).toMatchObject({ todayCount: 7, monthCount: 7, robotCount: 1 });
  });

  it('記録が 1 件もない（保存の項目がない・日の配列が空）とき、すべて null で、見込みも出さない', () => {
    const info = summarize([record(R2, [])], { robotIds: [R1, R2] });

    expect(info).toEqual({
      date: '2026-10-09',
      todayCount: null,
      todayIsManual: false,
      monthCount: null,
      manualDates: [],
      forecast: null,
      forecastUnavailable: 'INSUFFICIENT_DAYS',
      daily: [],
      robotCount: 2,
      unavailableRobotCount: 2,
    });
  });
});

describe('summarizeHarvest: 手動入力の日', () => {
  it('今月で、1 台でも取得元が手動の日を、昇順に返す（前月の手動は含めない）。重ねない', () => {
    const info = summarize([
      record(
        R1,
        [
          day('2026-09-30', 10, 'MANUAL'),
          day(oct(7), 10, 'MANUAL'),
          day(oct(5), 10, 'MANUAL'),
        ].sort((left, right) => left.date.localeCompare(right.date)),
      ),
      record(R2, [day(oct(5), 10, 'MANUAL'), day(oct(6), 10)]),
    ]);

    expect(info.manualDates).toEqual([oct(5), oct(7)]);
  });

  it('今日の値に手動の日が含まれるとき、todayIsManual は true（今日の記録がある 1 台でも手動なら）', () => {
    const info = summarize([record(R1, [day(oct(9), 4)]), record(R2, [day(oct(9), 6, 'MANUAL')])]);

    expect(info.todayIsManual).toBe(true);
    expect(info.manualDates).toEqual([oct(9)]);
  });

  it('今日の記録がなければ、前の日が手動でも todayIsManual は false', () => {
    const info = summarize([record(R1, [day(oct(8), 4, 'MANUAL')])]);

    expect(info.todayIsManual).toBe(false);
    expect(info.manualDates).toEqual([oct(8)]);
  });
});

describe('summarizeHarvest: 今月の見込み', () => {
  it('昨日までの今月の累計 + 今日から月末までの日数（今日を含む）× 直近 7 日の日平均。今日の実績は使わない', () => {
    const info = summarize([record(R1, [...octDays(2, 8, 100), day(oct(9), 40)])]);

    // 昨日まで 700 + 23 日 × 100
    expect(info.forecast).toEqual({ monthCount: 3000, dailyAverage: 100, basisDays: 7 });
    expect(info.forecastUnavailable).toBeNull();
  });

  it('日平均の窓は、昨日までの 7 日（今日の 7 日前〜昨日）。今日と、8 日前以前の日は、平均に入れない', () => {
    const info = summarize([
      record(R1, [
        day(oct(1), 9999), // 8 日前（窓の外）
        ...octDays(2, 8, 100),
        day(oct(9), 40), // 今日（平均に使わない）
      ]),
    ]);

    expect(info.forecast?.dailyAverage).toBe(100);
    expect(info.forecast?.basisDays).toBe(7);
    // 累計は、窓の外の日（10/1）も含む今月の累計（昨日まで）
    expect(info.forecast?.monthCount).toBe(9999 + 700 + 23 * 100);
  });

  it('月初は、窓が前月にまたがり、昨日までの今月の累計は 0（前月の分は、累計に入れない）', () => {
    const info = summarize(
      [
        record(R1, [
          ...Array.from({ length: 7 }, (_, index) => day(`2026-09-${String(24 + index)}`, 50)),
          day(oct(1), 10),
        ]),
      ],
      { now: new Date('2026-10-01T03:00:00Z') },
    );

    expect(info).toMatchObject({ todayCount: 10, monthCount: 10 });
    // 9/24〜9/30 の 7 日 × 50。今日（10/1）から月末まで 31 日
    expect(info.forecast).toEqual({ monthCount: 31 * 50, dailyAverage: 50, basisDays: 7 });
  });

  it('月の境目（前月の 30 日の月の翌月）でも、月末までの日数は、今月の日数で数える', () => {
    // 2026-11-01 12:00 JST。11 月は 30 日
    const info = summarize(
      [
        record(R1, [
          day('2026-10-29', 20),
          day('2026-10-30', 20),
          day('2026-10-31', 20),
          day('2026-11-01', 1),
        ]),
      ],
      { now: new Date('2026-11-01T03:00:00Z') },
    );

    expect(info.forecast).toEqual({ monthCount: 30 * 20, dailyAverage: 20, basisDays: 3 });
  });

  it('使える日（記録のある日）が 3 日未満なら、見込みは出さない（理由つき）', () => {
    const info = summarize([record(R1, [day(oct(7), 100), day(oct(8), 100), day(oct(9), 10)])]);

    expect(info.forecast).toBeNull();
    expect(info.forecastUnavailable).toBe('INSUFFICIENT_DAYS');
    expect(info.monthCount).toBe(210);
  });

  it('ちょうど 3 日あれば、見込みを出す（使った日数は 3）', () => {
    const info = summarize([record(R1, [day(oct(6), 90), day(oct(7), 120), day(oct(8), 120)])]);

    expect(info.forecast).toEqual({ monthCount: 330 + 23 * 110, dailyAverage: 110, basisDays: 3 });
  });

  it('記録のない日は平均から除き、記録があって 0 の日は 0 として平均に入れる', () => {
    const info = summarize([
      record(R1, [day(oct(3), 100), day(oct(5), 100), day(oct(6), 0), day(oct(8), 200)]),
    ]);

    // 使える日は 10/3・10/5・10/6・10/8 の 4 日。(100 + 100 + 0 + 200) ÷ 4
    expect(info.forecast).toMatchObject({ dailyAverage: 100, basisDays: 4 });
  });

  it('複数のロボットは、ハウスの日ごとの合計の平均。1 台でも記録がある日は使える日（台ごとに使える日が違ってもよい）', () => {
    const info = summarize([
      record(R1, [day(oct(3), 100), day(oct(4), 100), day(oct(5), 100)]),
      record(R2, [day(oct(5), 50), day(oct(6), 50), day(oct(7), 50)]),
    ]);

    // ハウスの日ごと: 10/3=100、10/4=100、10/5=150、10/6=50、10/7=50 の 5 日。合計 450 ÷ 5 = 90
    expect(info.forecast).toMatchObject({ dailyAverage: 90, basisDays: 5 });
    // 昨日までの累計 450 + 23 × 90
    expect(info.forecast?.monthCount).toBe(450 + 23 * 90);
  });

  it('見込みが今月の実績（今日を含む）より小さいときは、実績を見込みとして示す', () => {
    const info = summarize([record(R1, [...octDays(2, 8, 100), day(oct(9), 5000)])]);

    // 見込み 700 + 2300 = 3000 < 実績 5700
    expect(info.monthCount).toBe(5700);
    expect(info.forecast).toEqual({ monthCount: 5700, dailyAverage: 100, basisDays: 7 });
  });

  it('見込みは、四捨五入した整数にする（日平均は、そのまま）', () => {
    const info = summarize([record(R1, [day(oct(6), 1), day(oct(7), 1), day(oct(8), 2)])]);

    // 平均 4/3。昨日までの累計 4 + 23 × 4/3 = 34.67
    expect(info.forecast?.dailyAverage).toBeCloseTo(4 / 3, 10);
    expect(info.forecast?.monthCount).toBe(35);
  });

  it('今月の記録が 1 件もなくても、前月の窓に有効な日が 3 日以上あれば、見込みを出す（昨日までの今月の累計は 0。月初から出せる）', () => {
    // 12/1 に見る: 前月の直近 7 日（11/24〜11/30）のうち記録のある日が 6 日（11/27 は記録なし）で、合計 30,000 個（日平均 5,000 個）
    const info = summarize(
      [
        record(
          R1,
          [24, 25, 26, 28, 29, 30].map((dayOfMonth) => day(`2026-11-${String(dayOfMonth)}`, 5000)),
        ),
      ],
      { now: new Date('2026-12-01T03:00:00Z') },
    );

    expect(info.todayCount).toBeNull();
    expect(info.monthCount).toBeNull();
    // 0 + 31 日 × 5,000
    expect(info.forecast).toEqual({ monthCount: 155000, dailyAverage: 5000, basisDays: 6 });
    expect(info.forecastUnavailable).toBeNull();
  });

  it('今月の記録がなく、前月の窓の有効な日が 2 日なら、見込みは出さない（有効な日が 3 日未満のときだけ出せない）', () => {
    const info = summarize([record(R1, [day('2026-11-29', 5000), day('2026-11-30', 5000)])], {
      now: new Date('2026-12-01T03:00:00Z'),
    });

    expect(info.monthCount).toBeNull();
    expect(info.forecast).toBeNull();
    expect(info.forecastUnavailable).toBe('INSUFFICIENT_DAYS');
  });

  it('月初に今日の記録がまだなく、今月の記録もない（10/1）とき、前月 7 日分から見込みを出す。実績との比較はしない（実績がない）', () => {
    const info = summarize(
      [
        record(
          R1,
          Array.from({ length: 7 }, (_, index) => day(`2026-09-${String(24 + index)}`, 50)),
        ),
      ],
      { now: new Date('2026-10-01T03:00:00Z') },
    );

    expect(info.monthCount).toBeNull();
    expect(info.forecast).toEqual({ monthCount: 31 * 50, dailyAverage: 50, basisDays: 7 });
  });
});

describe('summarizeHarvest: 少なく出ている可能性のあるロボットの台数', () => {
  it('古い台・記録がない台（保存の項目がない・日が空）を、重ねずに数える', () => {
    const info = summarize([record(R1, [day(oct(9), 5)]), record(R3, [])], {
      robotIds: [R1, R2, R3],
      stale: [R1],
    });

    // R1 は古い、R2 は保存の項目がない、R3 は日が空
    expect(info.robotCount).toBe(3);
    expect(info.unavailableRobotCount).toBe(3);
  });

  it('古くて記録もない台は、1 台として数える。新しく記録のある台は、数えない', () => {
    const info = summarize([record(R1, [day(oct(9), 5)]), record(R2, [day(oct(9), 5)])], {
      robotIds: [R1, R2, R3],
      stale: [R3],
    });

    expect(info.unavailableRobotCount).toBe(1);
  });

  it('古い台の収穫数も、合計には含める（古いことは、注記で示す）', () => {
    const info = summarize([record(R1, [day(oct(9), 5)])], { stale: [R1] });

    expect(info.todayCount).toBe(5);
    expect(info.unavailableRobotCount).toBe(1);
  });

  it('対象のロボットが 0 台なら、台数はどちらも 0（記録も null）', () => {
    const info = summarize([], { robotIds: [] });

    expect(info).toMatchObject({
      robotCount: 0,
      unavailableRobotCount: 0,
      todayCount: null,
      monthCount: null,
    });
  });
});

describe('summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ。#619 の論点 5）', () => {
  it('今月の初日と、今日から 6 日前の早いほうから今日まで、日付の昇順に、1 日ずつ並べる（月の途中: 今月の初日から）', () => {
    const info = summarize([record(R1, [day(oct(2), 10), day(oct(9), 40)])]);

    expect(info.daily.map((point) => point.date)).toEqual(
      Array.from({ length: 9 }, (_, index) => oct(index + 1)),
    );
  });

  it('月の後半は、今日から 6 日前（直近 7 日。今日を含む）からではなく、今月の初日から今日まで（最大 31 件）', () => {
    const info = summarize([record(R1, [day('2026-10-30', 10), day('2026-10-31', 4)])], {
      now: new Date('2026-10-31T03:00:00Z'),
    });

    expect(info.daily).toHaveLength(31);
    expect(info.daily[0]?.date).toBe('2026-10-01');
    expect(info.daily.at(-1)?.date).toBe('2026-10-31');
  });

  it('月初は、前月にまたがって、直近 7 日（今日を含む）まで返す（今日が 10/2 なら 9/26〜10/2）', () => {
    const info = summarize([record(R1, [day('2026-09-28', 10), day(oct(1), 7), day(oct(2), 3)])], {
      now: new Date('2026-10-02T03:00:00Z'),
    });

    expect(info.daily.map((point) => point.date)).toEqual([
      '2026-09-26',
      '2026-09-27',
      '2026-09-28',
      '2026-09-29',
      '2026-09-30',
      oct(1),
      oct(2),
    ]);
    expect(info.daily.map((point) => point.count)).toEqual([null, null, 10, null, null, 7, 3]);
  });

  it('月の初日（今日が 10/1）は、前月の 6 日前から今日まで（7 件）', () => {
    const info = summarize([record(R1, [day(oct(1), 5)])], {
      now: new Date('2026-10-01T03:00:00Z'),
    });

    expect(info.daily).toHaveLength(7);
    expect(info.daily[0]?.date).toBe('2026-09-25');
    expect(info.daily.at(-1)).toEqual({ date: oct(1), count: 5, isManual: false });
  });

  it('日の値は、ハウスの合計（その日に記録のあるロボットの合計）。本日・今月と同じ集計', () => {
    const info = summarize([
      record(R1, [day(oct(7), 100), day(oct(8), 50), day(oct(9), 40)]),
      record(R2, [day(oct(8), 10), day(oct(9), 5)]),
    ]);

    const byDate = new Map(info.daily.map((point) => [point.date, point.count]));
    expect(byDate.get(oct(7))).toBe(100);
    expect(byDate.get(oct(8))).toBe(60);
    expect(byDate.get(oct(9))).toBe(45);
    expect(byDate.get(oct(9))).toBe(info.todayCount);
    const monthTotal = info.daily
      .filter((point) => point.date.startsWith('2026-10'))
      .reduce((total, point) => total + (point.count ?? 0), 0);
    expect(monthTotal).toBe(info.monthCount);
  });

  it('記録のない日は、0 でなく null（欠け）。記録があって 0 の日は 0', () => {
    const info = summarize([record(R1, [day(oct(5), 0), day(oct(8), 12)])]);

    const byDate = new Map(info.daily.map((point) => [point.date, point.count]));
    expect(byDate.get(oct(4))).toBeNull();
    expect(byDate.get(oct(5))).toBe(0);
    expect(byDate.get(oct(6))).toBeNull();
    expect(byDate.get(oct(8))).toBe(12);
    expect(byDate.get(oct(9))).toBeNull();
  });

  it('その日に 1 台でも取得元が手動なら、isManual は true（手動の日。ほかの日は false）', () => {
    const info = summarize([
      record(R1, [day(oct(7), 10), day(oct(8), 10)]),
      record(R2, [day(oct(8), 5, 'MANUAL')]),
    ]);

    const manual = new Map(info.daily.map((point) => [point.date, point.isManual]));
    expect(manual.get(oct(7))).toBe(false);
    expect(manual.get(oct(8))).toBe(true);
    expect(manual.get(oct(9))).toBe(false);
    // 記録のない日は、手動でもない
    expect(manual.get(oct(3))).toBe(false);
  });

  it('今月の手動の日（manualDates）と、系列の isManual が、今月の範囲で一致する', () => {
    const info = summarize([record(R1, [day(oct(3), 1, 'MANUAL'), day(oct(6), 2, 'MANUAL')])]);

    expect(
      info.daily
        .filter((point) => point.isManual && point.date.startsWith('2026-10'))
        .map((point) => point.date),
    ).toEqual(info.manualDates);
  });

  it('保存の対象のロボット以外の記録は、系列にも含めない', () => {
    const info = summarize([record(R1, [day(oct(9), 7)]), record(R2, [day(oct(9), 100)])], {
      robotIds: [R1],
    });

    expect(info.daily.at(-1)).toEqual({ date: oct(9), count: 7, isManual: false });
  });

  it('範囲の中に記録が 1 日もなければ、空の配列（棒グラフを出さない）。範囲の外（古い日）の記録は、系列に出さない', () => {
    expect(summarize([record(R2, [])], { robotIds: [R1, R2] }).daily).toEqual([]);
    expect(summarize([], { robotIds: [] }).daily).toEqual([]);
    const old = summarize([record(R1, [day('2026-09-10', 9)])]);
    expect(old.daily).toEqual([]);
  });

  it('記録のある日が、窓（38 日）の中の前月にだけあっても、範囲（今月の初日と 6 日前の早いほう）の外は含めない', () => {
    const info = summarize([record(R1, [day('2026-09-20', 9), day(oct(9), 1)])]);

    expect(info.daily.map((point) => point.date)).not.toContain('2026-09-20');
    expect(info.daily).toHaveLength(9);
  });
});
