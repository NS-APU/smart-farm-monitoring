import { describe, expect, it } from 'vitest';
import {
  formatAverageMinutes,
  formatInterventionCount,
  formatMinutes,
  formatWorkerHours,
} from '../../../src/frontend/components/intervention-format.ts';
import { interventionPeriodStart } from '../../../src/frontend/components/intervention-period.ts';

describe('時間（分）の表示（分単位に四捨五入し、時間と分で示す）', () => {
  it.each([
    [0, '0 分'],
    [0.4, '0 分'],
    [0.5, '1 分'],
    [45, '45 分'],
    [59.6, '1 時間'],
    [60, '1 時間'],
    [90, '1 時間 30 分'],
    [125.4, '2 時間 5 分'],
    // 日の単位は使わない（合計が長くなっても、時間と分）
    [24 * 60 + 30, '24 時間 30 分'],
    [-5, '0 分'],
  ])('%s 分は「%s」', (minutes, expected) => {
    expect(formatMinutes(minutes)).toBe(expected);
  });

  it('平均は、値がない（null。対象 0 件）とき「—」。値があれば、時間と同じ丸め', () => {
    expect(formatAverageMinutes(null)).toBe('—');
    expect(formatAverageMinutes(100.4)).toBe('1 時間 40 分');
  });
});

describe('人時の表示（小数 1 桁に四捨五入。末尾の 0 は省く）', () => {
  it.each([
    [0, '0 人時'],
    [3, '3 人時'],
    [3.04, '3 人時'],
    [3.25, '3.3 人時'],
    [21.4999, '21.5 人時'],
    [100.96, '101 人時'],
  ])('%s 時間は「%s」', (hours, expected) => {
    expect(formatWorkerHours(hours)).toBe(expected);
  });
});

describe('回数の表示', () => {
  it('「N 回」の形にする', () => {
    expect(formatInterventionCount(0)).toBe('0 回');
    expect(formatInterventionCount(12)).toBe('12 回');
  });
});

describe('一覧の期間の開始（集計の最初の区間と同じ規則）', () => {
  it('直近 24 時間は、現在の時（00 分）の 23 時間前', () => {
    expect(interventionPeriodStart(new Date('2026-10-09T03:20:45.000Z'), 1).toISOString()).toBe(
      '2026-10-08T04:00:00.000Z',
    );
  });

  it.each([
    [7, '2026-10-02T15:00:00.000Z'],
    [30, '2026-09-09T15:00:00.000Z'],
    [90, '2026-07-11T15:00:00.000Z'],
  ])('%s 日は、日本時間の今日の 0 時の、（日数 − 1）日前', (days, expected) => {
    // 2026-10-09 12:20 JST
    expect(interventionPeriodStart(new Date('2026-10-09T03:20:00.000Z'), days).toISOString()).toBe(
      expected,
    );
  });

  it('日本時間の日付の境界: 15:00 UTC（日本時間の 0:00）からは、翌日の暦日として数える', () => {
    expect(interventionPeriodStart(new Date('2026-10-09T15:00:00.000Z'), 7).toISOString()).toBe(
      '2026-10-03T15:00:00.000Z',
    );
    expect(interventionPeriodStart(new Date('2026-10-09T14:59:59.000Z'), 7).toISOString()).toBe(
      '2026-10-02T15:00:00.000Z',
    );
  });
});
