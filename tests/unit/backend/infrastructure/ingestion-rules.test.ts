import { describe, expect, it } from 'vitest';
import {
  compareFacilityLogsNewestFirst,
  matchesIngestionResult,
} from '../../../../src/backend/infrastructure/common/ingestion-rules.ts';

describe('matchesIngestionResult', () => {
  it('指定がなければ、すべての結果に一致する', () => {
    for (const result of ['SUCCESS', 'PARTIAL', 'FAILURE'] as const) {
      expect(matchesIngestionResult(result, undefined)).toBe(true);
    }
  });

  it('成功は SUCCESS だけ。失敗は FAILURE と一部成功（PARTIAL）', () => {
    expect(matchesIngestionResult('SUCCESS', 'SUCCESS')).toBe(true);
    expect(matchesIngestionResult('PARTIAL', 'SUCCESS')).toBe(false);
    expect(matchesIngestionResult('FAILURE', 'SUCCESS')).toBe(false);
    expect(matchesIngestionResult('SUCCESS', 'FAILURE')).toBe(false);
    expect(matchesIngestionResult('PARTIAL', 'FAILURE')).toBe(true);
    expect(matchesIngestionResult('FAILURE', 'FAILURE')).toBe(true);
  });
});

describe('compareFacilityLogsNewestFirst', () => {
  it('日時の降順、同じ日時はログ ID の降順、さらに同じならハウスの降順に並べる', () => {
    const entry = (occurredAt: string, logId: string, facilityId: string) => ({
      occurredAt,
      logId,
      facilityId,
    });
    const items = [
      entry('2026-10-09T01:00:00.000Z', 'l-a', 'house-a'),
      entry('2026-10-09T01:00:00.000Z', 'l-b', 'house-a'),
      entry('2026-10-09T01:00:00.000Z', 'l-b', 'house-b'),
      entry('2026-10-09T02:00:00.000Z', 'l-a', 'house-a'),
    ];
    expect(
      items
        .sort(compareFacilityLogsNewestFirst)
        .map((item) => `${item.occurredAt.slice(11, 13)}/${item.logId}/${item.facilityId}`),
    ).toEqual(['02/l-a/house-a', '01/l-b/house-b', '01/l-b/house-a', '01/l-a/house-a']);
  });
});
