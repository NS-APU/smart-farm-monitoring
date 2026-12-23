/**
 * 設備ごとの取得間隔の判定（ADR-0016 の D-11）の単体テスト。
 * 取得間隔は、設備の最終の開始から数える。記録のない設備は、間隔が来ている。
 * 定期の起動の時刻のずれ（5 秒）は、間隔が来たものとして扱う。自動取り込みの対象でない設備は、実行の対象にしない。
 */

import { describe, expect, it } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import {
  DUE_TOLERANCE_MS,
  dueScopeOf,
  isIntervalDue,
} from '../../../../src/backend/application/ingestion/ingestion-service.ts';

const MINUTE = 60_000;
const NOW = Date.parse('2026-01-01T12:00:00.000Z');

describe('isIntervalDue: 取得間隔が来ているか', () => {
  const robot10 = { equipmentType: 'ROBOT', intervalMinutes: 10 } as const;

  it('最終の開始の記録がなければ、来ている', () => {
    expect(isIntervalDue(robot10, undefined, NOW)).toBe(true);
  });

  it('間隔に満たなければ、来ていない', () => {
    expect(isIntervalDue(robot10, new Date(NOW - 9 * MINUTE), NOW)).toBe(false);
  });

  it('間隔の許容（5 秒）の境界: 5 秒前までは来ているとし、それより前は来ていない', () => {
    expect(DUE_TOLERANCE_MS).toBe(5000);
    expect(isIntervalDue(robot10, new Date(NOW - 10 * MINUTE + 5000), NOW)).toBe(true);
    expect(isIntervalDue(robot10, new Date(NOW - 10 * MINUTE + 5001), NOW)).toBe(false);
  });

  it('間隔を過ぎていれば、来ている', () => {
    expect(isIntervalDue(robot10, new Date(NOW - 30 * MINUTE), NOW)).toBe(true);
  });

  it('取得間隔の未設定は、種別の既定（ロボット 1 分・センサー 5 分）で判定する', () => {
    const robot = { equipmentType: 'ROBOT' } as const;
    const sensor = { equipmentType: 'SENSOR' } as const;
    const twoMinutesAgo = new Date(NOW - 2 * MINUTE);
    expect(isIntervalDue(robot, twoMinutesAgo, NOW)).toBe(true);
    expect(isIntervalDue(sensor, twoMinutesAgo, NOW)).toBe(false);
  });

  it('間隔のないハウスは、1 分として判定する', () => {
    const facility = { equipmentType: 'FACILITY' } as const;
    expect(isIntervalDue(facility, new Date(NOW - 30_000), NOW)).toBe(false);
    expect(isIntervalDue(facility, new Date(NOW - MINUTE), NOW)).toBe(true);
  });
});

describe('dueScopeOf: 取得間隔が来た設備', () => {
  type Member = Parameters<typeof dueScopeOf>[0][number];
  const member = (id: string, overrides: Partial<Member> = {}): Member =>
    ({
      equipmentId: toEquipmentId(id),
      equipmentType: 'ROBOT',
      intervalMinutes: 10,
      sourceFilePath: `/${id}.json`,
      ...overrides,
    }) as Member;

  it('間隔が来た設備だけの識別子を返す', () => {
    const members = [member('R-1'), member('R-2')];
    const states = new Map([
      ['R-1', new Date(NOW - 20 * MINUTE)],
      ['R-2', new Date(NOW - 1 * MINUTE)],
    ]);
    expect(dueScopeOf(members, states, NOW)?.dueEquipmentIds).toEqual(new Set(['R-1']));
  });

  it('記録のない設備は、来ているとして含める', () => {
    expect(dueScopeOf([member('R-1')], new Map(), NOW)?.dueEquipmentIds).toEqual(new Set(['R-1']));
  });

  it('間隔が来た設備がなければ、undefined（実行しない）', () => {
    const states = new Map([['R-1', new Date(NOW - MINUTE)]]);
    expect(dueScopeOf([member('R-1')], states, NOW)).toBeUndefined();
    expect(dueScopeOf([], new Map(), NOW)).toBeUndefined();
  });

  it('自動取り込みの対象でない設備（無効・ファイルパスなし・ハウス）は、間隔が来ていても含めない', () => {
    const members = [
      member('R-1', { autoIngestEnabled: false }),
      member('R-2', { sourceFilePath: undefined }),
      member('F-1', { equipmentType: 'FACILITY' }),
      member('R-3'),
    ];
    expect(dueScopeOf(members, new Map(), NOW)?.dueEquipmentIds).toEqual(new Set(['R-3']));
  });
});
