/**
 * 変更履歴（SC-08）の、対象データの表示（UC-18）の単体テスト。対象の種類と ID から、呼び方・名称・補足の ID を求める。
 * 名称の優先順位は、現在の名称 → 履歴の記録にある名称 → ID。
 */

import { describe, expect, it } from 'vitest';
import type { AuditLogListItem } from '../../../src/shared/schemas/audit.ts';
import {
  describeAuditTarget,
  type AuditTargetContext,
} from '../../../src/frontend/lib/audit-target.ts';

const EQUIPMENT_NAMES = new Map([
  ['ROBOT-01', '収穫ロボット1'],
  ['HOUSE-01', '第1ハウス'],
]);

function entry(partial: Partial<AuditLogListItem> & Pick<AuditLogListItem, 'targetId'>) {
  return {
    auditId: 'a-1',
    occurredAt: '2026-11-25T02:00:00.000Z',
    operation: 'UPDATE',
    targetType: 'equipment',
    actor: 'worker-1',
    ...partial,
  } as AuditLogListItem;
}

function context(overrides: Partial<AuditTargetContext> = {}): AuditTargetContext {
  return { equipmentNames: EQUIPMENT_NAMES, items: [], ...overrides };
}

describe('設備: 現在の名称 → 記録の名称 → ID', () => {
  it('現在の名称があれば、それを使い、ID を補足に添える', () => {
    expect(describeAuditTarget('equipment', 'ROBOT-01', context())).toEqual({
      label: '設備',
      name: '収穫ロボット1',
      idNote: 'ROBOT-01',
    });
  });

  it('削除された設備は、履歴の記録の名称（新しい履歴の変更後を優先）で示す', () => {
    const items = [
      entry({
        targetId: 'ROBOT-09',
        occurredAt: '2026-11-01T00:00:00.000Z',
        after: { name: '古い名' },
      }),
      entry({
        targetId: 'ROBOT-09',
        occurredAt: '2026-11-02T00:00:00.000Z',
        operation: 'DELETE',
        before: { name: '削除前の名' },
      }),
    ];

    expect(describeAuditTarget('equipment', 'ROBOT-09', context({ items }))).toEqual({
      label: '設備',
      name: '削除前の名',
      idNote: 'ROBOT-09',
    });
  });

  it('どちらもなければ、ID だけを示す', () => {
    expect(describeAuditTarget('equipment', 'ROBOT-99', context())).toEqual({
      label: '設備',
      idNote: 'ROBOT-99',
    });
  });
});

describe('ユーザー・ステータスコード・閲覧の割り当て・判断基準', () => {
  it('ユーザー: 現在のユーザー名 → 記録の userName → ID', () => {
    const userNames = new Map([['worker-1', '作業者1']]);
    const items = [
      entry({ targetId: 'worker-2', targetType: 'user', before: { userName: '退職者' } }),
    ];

    expect(describeAuditTarget('user', 'worker-1', context({ userNames }))).toMatchObject({
      name: '作業者1',
      idNote: 'worker-1',
    });
    expect(describeAuditTarget('user', 'worker-2', context({ userNames, items }))).toMatchObject({
      name: '退職者',
    });
    expect(describeAuditTarget('user', 'worker-3', context({ userNames }))).toEqual({
      label: 'ユーザー',
      idNote: 'worker-3',
    });
  });

  it('ステータスコード: コード値に、記録の名称を添える。記録がなければ、コード値だけ', () => {
    const items = [
      entry({
        targetId: 'STANDBY',
        targetType: 'status-code',
        after: { code: 'STANDBY', name: '待機中' },
      }),
    ];

    expect(describeAuditTarget('status-code', 'STANDBY', context({ items }))).toEqual({
      label: 'ステータスコード',
      name: '待機中',
      idNote: 'STANDBY',
    });
    expect(describeAuditTarget('status-code', 'OTHER', context())).toEqual({
      label: 'ステータスコード',
      idNote: 'OTHER',
    });
  });

  it('閲覧の割り当て: ハウスの名称。判断基準: 観点名', () => {
    expect(describeAuditTarget('facility-access', 'HOUSE-01', context())).toMatchObject({
      label: '閲覧の割り当て',
      name: '第1ハウス',
    });
    expect(describeAuditTarget('criteria', 'durability', context())).toEqual({
      label: '判断基準',
      name: '耐久性',
      idNote: 'durability',
    });
    expect(describeAuditTarget('criteria', 'no-such-viewpoint', context())).toEqual({
      label: '判断基準',
      idNote: 'no-such-viewpoint',
    });
  });
});

describe('取り込み設定: 対象の ID を、種類ごとに分解する', () => {
  it('設備ごとの接続・認証情報・取り込み用ファイル: 呼び方と設備名（解決できなければ、設備 ID）', () => {
    expect(
      describeAuditTarget('ingestion-settings', 'equipment-connections/ROBOT-01', context()),
    ).toEqual({ label: '設備ごとの接続', name: '収穫ロボット1' });
    expect(
      describeAuditTarget('ingestion-settings', 'credentials/equipment/ROBOT-01', context()),
    ).toEqual({ label: '認証情報', name: '収穫ロボット1' });
    expect(
      describeAuditTarget('ingestion-settings', 'source-file/equipment/SENSOR-9', context()),
    ).toEqual({ label: '取り込み用ファイル', name: 'SENSOR-9' });
  });

  it('連携の設定・接続先', () => {
    expect(describeAuditTarget('ingestion-settings', 'federation/settings', context())).toEqual({
      label: '連携の設定',
    });
    expect(describeAuditTarget('ingestion-settings', 'federation/endpoint', context())).toEqual({
      label: '連携の接続先',
    });
  });

  it('未知の形は、ID のまま示す（設備 ID が空の接頭辞も同じ）', () => {
    expect(describeAuditTarget('ingestion-settings', 'unknown/x', context())).toEqual({
      label: '取り込み設定',
      idNote: 'unknown/x',
    });
    expect(describeAuditTarget('ingestion-settings', 'equipment-connections/', context())).toEqual({
      label: '取り込み設定',
      idNote: 'equipment-connections/',
    });
    expect(describeAuditTarget('something-new', 'x-1', context())).toEqual({
      label: 'something-new',
      idNote: 'x-1',
    });
  });
});

describe('手動入力: 行には ID を示し、チップに示す内容は、計測日時・設備名・項目（新しい履歴を優先）', () => {
  it('履歴の内容から、チップの内容を作る', () => {
    const items = [
      entry({
        targetId: 'e-1',
        targetType: 'manual-entry',
        after: {
          items: { failureCount: 2 },
          observedAt: '2026-10-09T02:00:00.000Z',
          equipmentId: 'ROBOT-01',
        },
      }),
    ];

    const { name, summary, idNote } = describeAuditTarget(
      'manual-entry',
      'e-1',
      context({ items }),
    );

    expect(name).toBeUndefined();
    expect(idNote).toBe('e-1');
    expect(summary).toContain('2026/10/09 11:00');
    expect(summary).toContain('収穫ロボット1');
    expect(summary).toContain('故障回数');
    expect(describeAuditTarget('manual-entry', 'e-2', context())).toEqual({
      label: '手動入力',
      idNote: 'e-2',
    });
  });
});
