/**
 * 日ごとの収穫数の保存の形（`src/shared/schemas/harvest.ts`。ADR-0028 の D-4。Issue #607）の単体テスト。
 */

import { describe, expect, it } from 'vitest';
import {
  HARVEST_CHART_RECENT_DAYS,
  HARVEST_DAILY_WINDOW_DAYS,
  HARVEST_FORECAST_MIN_DAYS,
  HARVEST_FORECAST_WINDOW_DAYS,
} from '../../../src/shared/constants/harvest.ts';
import { DashboardResponseSchema } from '../../../src/shared/schemas/evaluation.ts';
import { toEquipmentId } from '../../../src/shared/schemas/common.ts';
import {
  DailyHarvestDaySchema,
  DailyHarvestRecordSchema,
  HarvestInfoSchema,
} from '../../../src/shared/schemas/harvest.ts';
import { addJstDays } from '../../../src/shared/time.ts';
import { dashboard, harvestInfo } from '../../support/frontend.ts';

const ROBOT = toEquipmentId('ROBOT-T1');

describe('日ごとの収穫数（1 日分）のスキーマ', () => {
  it('日付（JST の暦日）・収穫数（0 以上の整数）・取得元（自動・手動）を受け入れる', () => {
    expect(
      DailyHarvestDaySchema.parse({ date: '2026-10-09', count: 0, source: 'AUTO_IMPORT' }),
    ).toEqual({ date: '2026-10-09', count: 0, source: 'AUTO_IMPORT' });
    expect(
      DailyHarvestDaySchema.safeParse({ date: '2026-10-09', count: 12, source: 'MANUAL' }).success,
    ).toBe(true);
  });

  it.each([
    ['日付の形式が違う（時刻つき）', { date: '2026-10-09T00:00:00Z', count: 1, source: 'MANUAL' }],
    ['日付が暦にない', { date: '2026-02-30', count: 1, source: 'MANUAL' }],
    ['収穫数が負', { date: '2026-10-09', count: -1, source: 'MANUAL' }],
    ['収穫数が小数', { date: '2026-10-09', count: 1.5, source: 'MANUAL' }],
    ['取得元が不正', { date: '2026-10-09', count: 1, source: 'SIMULATION' }],
  ])('拒否する: %s', (_name, value) => {
    expect(DailyHarvestDaySchema.safeParse(value).success).toBe(false);
  });
});

describe('日ごとの収穫数（ロボット 1 台分）のスキーマ', () => {
  const day = (date: string) => ({ date, count: 3, source: 'AUTO_IMPORT' as const });

  it('日付の昇順の配列と更新日時を受け入れる。記録のない日は、持たない（空の配列も可）', () => {
    expect(
      DailyHarvestRecordSchema.safeParse({
        equipmentId: ROBOT,
        days: [day('2026-10-07'), day('2026-10-09')],
        updatedAt: '2026-10-09T03:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      DailyHarvestRecordSchema.safeParse({
        equipmentId: ROBOT,
        days: [],
        updatedAt: '2026-10-09T03:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('日付が昇順でない・同じ日が重複する配列は、拒否する', () => {
    const base = { equipmentId: ROBOT, updatedAt: '2026-10-09T03:00:00.000Z' };
    expect(
      DailyHarvestRecordSchema.safeParse({ ...base, days: [day('2026-10-09'), day('2026-10-07')] })
        .success,
    ).toBe(false);
    expect(
      DailyHarvestRecordSchema.safeParse({ ...base, days: [day('2026-10-09'), day('2026-10-09')] })
        .success,
    ).toBe(false);
  });

  it('窓（38 日）を超える日数は、拒否する', () => {
    const base = { equipmentId: ROBOT, updatedAt: '2026-10-09T03:00:00.000Z' };
    const within = Array.from({ length: HARVEST_DAILY_WINDOW_DAYS }, (_, index) =>
      day(addJstDays('2026-09-01', index)),
    );
    const over = Array.from({ length: HARVEST_DAILY_WINDOW_DAYS + 1 }, (_, index) =>
      day(addJstDays('2026-09-01', index)),
    );
    expect(DailyHarvestRecordSchema.safeParse({ ...base, days: within }).success).toBe(true);
    expect(DailyHarvestRecordSchema.safeParse({ ...base, days: over }).success).toBe(false);
  });

  it('更新日時が ISO 8601（UTC）でなければ、拒否する', () => {
    expect(
      DailyHarvestRecordSchema.safeParse({
        equipmentId: ROBOT,
        days: [],
        updatedAt: '2026-10-09 12:00:00',
      }).success,
    ).toBe(false);
  });
});

describe('窓の定数', () => {
  it('今日を含む 38 日（今月の分と、月初の見込みのための前月の 7 日分。ADR-0028 の D-4）', () => {
    expect(HARVEST_DAILY_WINDOW_DAYS).toBe(38);
  });
});

describe('収穫の情報（ダッシュボードの応答）のスキーマ', () => {
  it('本日・今月の収穫数・手動の日・見込み・台数を受け入れる。記録がない値は null', () => {
    expect(HarvestInfoSchema.parse(harvestInfo())).toEqual(harvestInfo());
    const empty = harvestInfo({
      todayCount: null,
      monthCount: null,
      forecast: null,
      forecastUnavailable: 'INSUFFICIENT_DAYS',
    });
    expect(HarvestInfoSchema.parse(empty)).toEqual(empty);
  });

  it.each([
    ['日付の形式が違う', { date: '2026/10/09' }],
    ['収穫数が負', { todayCount: -1 }],
    ['収穫数が小数', { monthCount: 1.5 }],
    ['手動の日の形式が違う', { manualDates: ['12/9'] }],
    ['見込みを出せない理由が不正', { forecastUnavailable: 'UNKNOWN' }],
    ['見込みの日数が 0', { forecast: { monthCount: 1, dailyAverage: 1, basisDays: 0 } }],
    ['台数が負', { unavailableRobotCount: -1 }],
    ['日ごとの系列の日付の形式が違う', { daily: [{ date: '10/9', count: 1, isManual: false }] }],
    ['日ごとの系列の収穫数が負', { daily: [{ date: '2026-10-09', count: -1, isManual: false }] }],
    [
      '日ごとの系列の収穫数が小数',
      { daily: [{ date: '2026-10-09', count: 0.5, isManual: false }] },
    ],
    ['日ごとの系列に、手動の印がない', { daily: [{ date: '2026-10-09', count: 1 }] }],
  ])('拒否する: %s', (_name, override) => {
    expect(HarvestInfoSchema.safeParse({ ...harvestInfo(), ...override }).success).toBe(false);
  });

  it('見込みの定数: 昨日までの直近 7 日の日平均で、使える日が 3 日未満なら出さない（ADR-0028 の D-3）', () => {
    expect(HARVEST_FORECAST_WINDOW_DAYS).toBe(7);
    expect(HARVEST_FORECAST_MIN_DAYS).toBe(3);
  });

  it('日ごとの系列（daily）は、日付・収穫数（記録のない日は null）・手動の日の印を持つ。持たない応答（以前の応答）は、空の配列として読む（後方互換）', () => {
    const series = [
      { date: '2026-10-08', count: null, isManual: false },
      { date: '2026-10-09', count: 0, isManual: true },
    ];
    expect(HarvestInfoSchema.parse(harvestInfo({ daily: series })).daily).toEqual(series);

    const legacy: Record<string, unknown> = { ...harvestInfo() };
    delete legacy.daily;
    expect(HarvestInfoSchema.parse(legacy).daily).toEqual([]);
    const legacyDashboard: Record<string, unknown> = { ...dashboard({ harvest: harvestInfo() }) };
    legacyDashboard.harvest = legacy;
    expect(DashboardResponseSchema.parse(legacyDashboard).harvest?.daily).toEqual([]);
  });

  it('本日のタイルの棒グラフの日数は 7 日（今日を含む）', () => {
    expect(HARVEST_CHART_RECENT_DAYS).toBe(7);
  });

  it('ダッシュボードの応答に、収穫の情報を持てる。以前の応答（持たない）は、null として読む（後方互換）', () => {
    const withHarvest = DashboardResponseSchema.parse(dashboard({ harvest: harvestInfo() }));
    expect(withHarvest.harvest).toEqual(harvestInfo());

    const legacy: Record<string, unknown> = { ...dashboard() };
    delete legacy.harvest;
    expect(DashboardResponseSchema.parse(legacy).harvest).toBeNull();
    expect(DashboardResponseSchema.parse({ ...legacy, harvest: null }).harvest).toBeNull();
  });
});
