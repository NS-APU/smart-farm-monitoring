/**
 * 日本時間（JST。UTC+9 固定）の暦日のキー・日数の補助関数（`src/shared/time.ts`）の単体テスト。
 * 日ごとの収穫数（ADR-0028 の D-3・D-4。Issue #607）が、暦日・暦月の区切りに使う。
 */

import { describe, expect, it } from 'vitest';
import {
  addJstDays,
  daysInJstMonth,
  jstDateKey,
  jstMonthKey,
  startOfJstDateKey,
} from '../../../src/shared/time.ts';

describe('jstDateKey: 日本時間の暦日のキー（YYYY-MM-DD）', () => {
  it('UTC では前日でも、日本時間で日付が変わっていれば、翌日のキーになる（UTC 15:00 = JST 0:00）', () => {
    expect(jstDateKey(new Date('2026-10-08T14:59:59.999Z'))).toBe('2026-10-08');
    expect(jstDateKey(new Date('2026-10-08T15:00:00.000Z'))).toBe('2026-10-09');
  });

  it('日本時間の昼は、UTC と同じ日', () => {
    expect(jstDateKey(new Date('2026-10-09T03:00:00Z'))).toBe('2026-10-09');
  });

  it('月・年をまたぐ（UTC 12/31 15:00 = JST 1/1 0:00）', () => {
    expect(jstDateKey(new Date('2026-12-31T14:59:59.999Z'))).toBe('2026-12-31');
    expect(jstDateKey(new Date('2026-12-31T15:00:00.000Z'))).toBe('2027-01-01');
  });
});

describe('jstMonthKey: 日本時間の暦月のキー（YYYY-MM）', () => {
  it('UTC では月末でも、日本時間で翌月なら、翌月のキー', () => {
    expect(jstMonthKey(new Date('2026-10-31T14:59:59.999Z'))).toBe('2026-10');
    expect(jstMonthKey(new Date('2026-10-31T15:00:00.000Z'))).toBe('2026-11');
  });
});

describe('addJstDays: 暦日のキーに、日数を足す・引く', () => {
  it.each([
    ['2026-10-09', 0, '2026-10-09'],
    ['2026-10-09', 1, '2026-10-10'],
    ['2026-10-09', -37, '2026-09-02'],
    ['2026-10-31', 1, '2026-11-01'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2028-02-29', 1, '2028-03-01'],
    ['2026-02-28', 1, '2026-03-01'],
  ])('%s に %i 日 → %s', (key, days, expected) => {
    expect(addJstDays(key, days)).toBe(expected);
  });
});

describe('startOfJstDateKey: 暦日のキーの 0 時（日本時間。UTC の瞬間）', () => {
  it('日本時間の 0 時は、UTC の前日 15:00', () => {
    expect(startOfJstDateKey('2026-10-09').toISOString()).toBe('2026-10-08T15:00:00.000Z');
  });

  it('jstDateKey の逆（0 時のキーは、同じ日）', () => {
    expect(jstDateKey(startOfJstDateKey('2026-12-01'))).toBe('2026-12-01');
  });
});

describe('daysInJstMonth: 日本時間の暦月の日数', () => {
  it.each([
    ['2026-10-09T03:00:00Z', 31],
    ['2026-11-15T03:00:00Z', 30],
    ['2026-02-10T03:00:00Z', 28],
    ['2028-02-10T03:00:00Z', 29],
  ])('%s → %i 日', (instant, expected) => {
    expect(daysInJstMonth(new Date(instant))).toBe(expected);
  });

  it('UTC では 10 月末でも、日本時間で 11 月なら、11 月の日数（30 日）', () => {
    expect(daysInJstMonth(new Date('2026-10-31T15:00:00Z'))).toBe(30);
  });
});
