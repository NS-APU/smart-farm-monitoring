/** 期間（開始・終了）の前後関係の判定と、API のクエリの検証（DateRangeSchema）の単体テスト。 */

import { describe, expect, it } from 'vitest';
import { checkDateRange, DATE_RANGE_REVERSED_MESSAGE } from '@smart-farm/shared/date-range';
import { DateRangeSchema } from '@smart-farm/shared/schemas/api';

const FROM = '2026-10-01T00:00:00.000Z';
const LATER = '2026-10-02T00:00:00.000Z';

describe('checkDateRange（期間の前後関係の判定）', () => {
  it('開始が終了以前なら、問題なし（同じ日時も有効）', () => {
    expect(checkDateRange({ from: FROM, to: LATER })).toBeNull();
    expect(checkDateRange({ from: FROM, to: FROM })).toBeNull();
  });

  it('開始が終了より後なら、REVERSED（1 ミリ秒でも後なら）', () => {
    expect(checkDateRange({ from: LATER, to: FROM })).toBe('REVERSED');
    expect(checkDateRange({ from: '2026-10-01T00:00:00.001Z', to: FROM })).toBe('REVERSED');
  });

  it('片方だけ、または、どちらもなければ、検証しない（問題なし）', () => {
    expect(checkDateRange({})).toBeNull();
    expect(checkDateRange({ from: LATER })).toBeNull();
    expect(checkDateRange({ to: FROM })).toBeNull();
  });

  it('不正な日時は、INVALID', () => {
    expect(checkDateRange({ from: 'invalid', to: FROM })).toBe('INVALID');
  });
});

describe('DateRangeSchema（API のクエリの期間）', () => {
  it('開始 ≦ 終了、片方だけ、どちらもなしは、受け付ける', () => {
    expect(DateRangeSchema.safeParse({ from: FROM, to: LATER }).success).toBe(true);
    expect(DateRangeSchema.safeParse({ from: FROM }).success).toBe(true);
    expect(DateRangeSchema.safeParse({}).success).toBe(true);
  });

  it('開始が終了より後なら、from・to のパスつきで、日本語のメッセージを返す', () => {
    const result = DateRangeSchema.safeParse({ from: LATER, to: FROM });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['from', DATE_RANGE_REVERSED_MESSAGE],
      ['to', DATE_RANGE_REVERSED_MESSAGE],
    ]);
  });
});
