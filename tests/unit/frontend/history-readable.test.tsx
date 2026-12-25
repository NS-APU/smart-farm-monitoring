/**
 * 変更履歴（SC-08）の、対象データの名称表示と、変更前後の値の許可リスト表示（UC-18）。
 * 設備・ステータスコードなどを名称で示し、変更前後は、種類ごとの許可リストの項目を、項目名と整形後の値で示す。
 * 許可リストにないキーの値は出さず、それだけが変わったときは、「表示できない項目も変更されています」とだけ示す。
 */

import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import { at, renderApp } from '../../support/management-frontend.ts';

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

const BASE = {
  auditId: 'a-1',
  occurredAt: '2026-11-25T02:00:00.000Z',
  operation: 'UPDATE',
  actor: 'worker-1',
};

async function renderRows(
  items: readonly Record<string, unknown>[],
  extra: Parameters<typeof renderApp>[1] = {},
): Promise<HTMLElement[]> {
  renderApp('/data-entry/history', {
    'GET /audit-logs': () => jsonResponse({ items, nextCursor: null }),
    ...extra,
  });
  return await screen.findAllByTestId('audit-row');
}

function cellOf(row: HTMLElement, index: number): HTMLElement {
  return at(Array.from(row.querySelectorAll('td')), index);
}

describe('対象データ: 名称で示し、ID を補足に添える', () => {
  it('設備は設備名（ID を補足）。削除済みの設備は、記録の名称。ステータスコードは記録の名称', async () => {
    const rows = await renderRows([
      { ...BASE, auditId: 'a', targetType: 'equipment', targetId: 'ROBOT-01' },
      {
        ...BASE,
        auditId: 'b',
        targetType: 'equipment',
        targetId: 'ROBOT-77',
        operation: 'DELETE',
        before: { name: '撤去したロボット' },
      },
      {
        ...BASE,
        auditId: 'c',
        targetType: 'status-code',
        targetId: 'STANDBY',
        before: { code: 'STANDBY', name: '待機中' },
      },
    ]);

    expect(cellOf(at(rows, 0), 2).textContent).toBe('設備（収穫ロボット1）（ROBOT-01）');
    expect(cellOf(at(rows, 1), 2).textContent).toBe('設備（撤去したロボット）（ROBOT-77）');
    expect(cellOf(at(rows, 2), 2).textContent).toBe('ステータスコード（待機中）（STANDBY）');
  });

  it('取り込み設定の ID は、そのまま出さず、設備名・呼び方に分解する', async () => {
    const rows = await renderRows([
      {
        ...BASE,
        auditId: 'a',
        targetType: 'ingestion-settings',
        targetId: 'equipment-connections/ROBOT-01',
      },
      {
        ...BASE,
        auditId: 'b',
        targetType: 'ingestion-settings',
        targetId: 'federation/settings',
      },
    ]);

    expect(cellOf(at(rows, 0), 2).textContent).toBe('設備ごとの接続（収穫ロボット1）');
    expect(cellOf(at(rows, 1), 2).textContent).toBe('連携の設定');
    expect(rows[0]?.textContent).not.toContain('equipment-connections/');
  });

  it('ユーザーの一覧を読めるときは、記録の名称ではなく、現在のユーザー名で示す', async () => {
    const rows = await renderRows(
      [
        {
          ...BASE,
          targetType: 'user',
          targetId: 'worker-1',
          before: { userId: 'worker-1', userName: '旧名' },
        },
      ],
      {
        'GET /users': () =>
          jsonResponse({
            items: [{ userId: 'worker-1', userName: '現在の名', role: 'general' }],
            roles: [],
          }),
      },
    );

    await screen.findByText('（現在の名）');
    expect(cellOf(at(rows, 0), 2).textContent).toBe('ユーザー（現在の名）（worker-1）');
  });
});

describe('変更前後の値: 許可リストの項目を、項目名と整形後の値で示す', () => {
  const equipment = {
    equipmentId: 'ROBOT-01',
    equipmentType: 'ROBOT',
    name: '収穫ロボット1',
    facilityId: 'HOUSE-01',
    intervalMinutes: 1,
    isDeleted: false,
  };

  it('値を整形して示し、変わった項目に印と要約。JSON の文字列は出さない', async () => {
    const rows = await renderRows([
      {
        ...BASE,
        targetType: 'equipment',
        targetId: 'ROBOT-01',
        before: equipment,
        after: { ...equipment, intervalMinutes: 10 },
      },
    ]);
    const row = at(rows, 0);
    const after = cellOf(row, 5);

    expect(after.querySelector('.audit-changes')?.textContent).toBe('変更: 取得間隔');
    const field = Array.from(after.querySelectorAll('.audit-field')).find((candidate) =>
      candidate.textContent.includes('取得間隔'),
    );
    expect(field?.textContent).toContain('取得間隔: 10 分');
    expect(field?.querySelector('.diff-mark')?.textContent).toBe('変更');
    expect(after.textContent).toContain('種別: ロボット');
    expect(after.textContent).toContain('削除済み: いいえ');
    expect(after.querySelector('.audit-json')).toBeNull();
    expect(after.textContent).not.toContain('"intervalMinutes"');
  });

  it('許可リストにないキーの値は、どこにも出ない。それだけが変わったときは、その旨を 1 行だけ示す', async () => {
    const rows = await renderRows([
      {
        ...BASE,
        targetType: 'equipment',
        targetId: 'ROBOT-01',
        before: { ...equipment, secretKey: 'dummy-secret-before' },
        after: { ...equipment, secretKey: 'dummy-secret-after' },
      },
    ]);
    const row = at(rows, 0);

    const text = row.textContent;

    expect(text).not.toContain('dummy-secret');
    expect(text).not.toContain('secretKey');
    expect(cellOf(row, 5).querySelector('.audit-changes')?.textContent).toBe(
      '表示できない項目も変更されています',
    );
    expect(cellOf(row, 4).querySelector('.audit-changes')).toBeNull();
  });

  it('許可リストのキーだけの変更では、「表示できない項目」の行は出ない', async () => {
    const rows = await renderRows([
      {
        ...BASE,
        targetType: 'equipment',
        targetId: 'ROBOT-01',
        before: { ...equipment, secretKey: 'dummy-same' },
        after: { ...equipment, name: '別名', secretKey: 'dummy-same' },
      },
    ]);
    const row = at(rows, 0);

    expect(cellOf(row, 5).querySelector('.audit-changes')?.textContent).toBe('変更: 名称');
  });

  it('登録・削除（片側だけ）も、許可リストの項目で示す。許可リストにない種類は、値を出さない', async () => {
    const rows = await renderRows([
      {
        ...BASE,
        auditId: 'a',
        operation: 'CREATE',
        targetType: 'ingestion-settings',
        targetId: 'credentials/equipment/ROBOT-01',
        after: { credentialsUpdated: true, authMethod: 'BASIC', password: 'dummy-password' },
      },
      {
        ...BASE,
        auditId: 'b',
        operation: 'DELETE',
        targetType: 'something-new',
        targetId: 'x-1',
        before: { token: 'dummy-token' },
      },
    ]);

    const created = cellOf(at(rows, 0), 5);
    expect(created.textContent).toContain('認証情報の更新: はい');
    expect(created.textContent).toContain('認証方式: Basic 認証（ユーザー名・パスワード）');
    expect(created.querySelector('.diff-mark')).toBeNull();
    expect(created.querySelector('.audit-changes')).toBeNull();
    expect(at(rows, 0).textContent).not.toContain('dummy-password');
    expect(at(rows, 1).textContent).not.toContain('dummy-token');
    expect(cellOf(at(rows, 1), 4).textContent).toBe('表示できる項目がありません。');
  });
});
