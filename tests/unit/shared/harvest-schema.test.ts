/**
 * 日ごとの収穫数の保存の形（`src/shared/schemas/harvest.ts`。ADR-0028 の D-4。Issue #607）の単体テスト。
 */

import { describe, expect, it } from 'vitest';
import { HARVEST_DAILY_WINDOW_DAYS } from '../../../src/shared/constants/harvest.ts';
import { toEquipmentId } from '../../../src/shared/schemas/common.ts';
import {
  DailyHarvestDaySchema,
  DailyHarvestRecordSchema,
} from '../../../src/shared/schemas/harvest.ts';
import { addJstDays } from '../../../src/shared/time.ts';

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
