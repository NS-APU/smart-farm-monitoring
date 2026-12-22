import { describe, expect, it } from 'vitest';
import {
  isoToJstDateTimeInput,
  jstDateTimeToIso,
  jstDateToIso,
} from '../../../src/frontend/components/jst.ts';

describe('日本時間の日付・日時の変換', () => {
  it('日本時間の日付の、開始・終了を、UTC の日時にする', () => {
    expect(jstDateToIso('2026-10-09', 'start')).toBe('2026-10-08T15:00:00.000Z');
    expect(jstDateToIso('2026-10-09', 'end')).toBe('2026-10-09T14:59:59.999Z');
  });

  it('形式が不正な日付・存在しない日付（13 月）は、null', () => {
    expect(jstDateToIso('2026/10/09', 'start')).toBeNull();
    expect(jstDateToIso('', 'end')).toBeNull();
    expect(jstDateToIso('2026-13-45', 'start')).toBeNull();
  });

  it('月に存在しない日付（2 月 31 日・4 月 31 日）は、次の月に繰り上げず、null', () => {
    expect(jstDateToIso('2026-02-31', 'start')).toBeNull();
    expect(jstDateToIso('2026-02-31', 'end')).toBeNull();
    expect(jstDateToIso('2026-04-31', 'start')).toBeNull();
    expect(jstDateToIso('2026-00-10', 'start')).toBeNull();
    expect(jstDateToIso('2026-10-00', 'end')).toBeNull();
  });

  it('うるう日は、うるう年だけ有効（2026-02-29 は null・2028-02-29 は有効）', () => {
    expect(jstDateToIso('2026-02-29', 'start')).toBeNull();
    expect(jstDateToIso('2028-02-29', 'start')).toBe('2028-02-28T15:00:00.000Z');
    expect(jstDateToIso('2028-02-29', 'end')).toBe('2028-02-29T14:59:59.999Z');
  });

  it('月末・年末の境目（終了は 23:59:59.999）は、そのまま UTC にする', () => {
    expect(jstDateToIso('2026-10-31', 'end')).toBe('2026-10-31T14:59:59.999Z');
    expect(jstDateToIso('2026-12-31', 'end')).toBe('2026-12-31T14:59:59.999Z');
    expect(jstDateToIso('2026-01-01', 'start')).toBe('2025-12-31T15:00:00.000Z');
  });

  it('日本時間の日時の入力を、UTC の日時にする。形式が不正・存在しない日時は null', () => {
    expect(jstDateTimeToIso('2026-10-09T12:34')).toBe('2026-10-09T03:34:00.000Z');
    expect(jstDateTimeToIso('2026-10-09 12:34')).toBeNull();
    expect(jstDateTimeToIso('2026-13-45T25:61')).toBeNull();
  });

  it('UTC の日時を、日本時間の日時の入力の形式にする（日付をまたぐ・0 時・23 時 59 分）', () => {
    expect(isoToJstDateTimeInput('2026-10-09T03:34:00.000Z')).toBe('2026-10-09T12:34');
    expect(isoToJstDateTimeInput('2026-10-09T15:00:00.000Z')).toBe('2026-10-10T00:00');
    expect(isoToJstDateTimeInput('2026-10-09T14:59:00.000Z')).toBe('2026-10-09T23:59');
  });
});
