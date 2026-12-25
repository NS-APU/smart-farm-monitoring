/**
 * 設備の一覧表（EquipmentTable）の単体テスト。権限ごとの操作ボタンと操作の列、ハウスと配下の設備の見分け、
 * 各ボタンが対象の設備つきでハンドラを呼ぶことを確かめる（画面全体の動きは equipment-page.test.tsx）。
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import {
  EquipmentTable,
  type EquipmentTableProps,
} from '../../../src/frontend/pages/equipment/equipment-table.tsx';

const HOUSE: Equipment = {
  equipmentId: toEquipmentId('HOUSE-01'),
  equipmentType: 'FACILITY',
  name: 'ハウス1',
  isDeleted: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};
const ROBOT: Equipment = {
  equipmentId: toEquipmentId('ROBOT-01'),
  equipmentType: 'ROBOT',
  name: 'ロボット1',
  facilityId: toEquipmentId('HOUSE-01'),
  externalId: 'R-001',
  isDeleted: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function renderTable(overrides: Partial<EquipmentTableProps> = {}) {
  const handlers = {
    onEdit: vi.fn(),
    onConnect: vi.fn(),
    onAssign: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <EquipmentTable
      items={[HOUSE, ROBOT]}
      canManage={false}
      canAssign={false}
      canReadIngestion={false}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

function rowOf(equipmentId: string): HTMLElement {
  const row = screen
    .getAllByTestId('equipment-row')
    .find((item) => item.getAttribute('data-equipment-id') === equipmentId);
  if (row === undefined) {
    throw new Error(`テストの前提: ${equipmentId} の行がある`);
  }
  return row;
}

const namesIn = (row: HTMLElement) =>
  within(row)
    .queryAllByRole('button')
    .map((button) => button.textContent);

describe('設備の一覧表: 表示と操作の列', () => {
  it('ハウスは tree-parent、配下の設備は tree-child の種別のセルで見分け、識別子がなければ「—」を示す', () => {
    renderTable({ items: [HOUSE, ROBOT] });
    expect(rowOf('HOUSE-01').querySelector('td.tree-parent')).not.toBeNull();
    expect(rowOf('ROBOT-01').querySelector('td.tree-child')).not.toBeNull();
    expect(within(rowOf('ROBOT-01')).getByText('R-001')).toBeDefined();
    expect(within(rowOf('HOUSE-01')).getByText('—')).toBeDefined();
  });

  it('どの権限もなければ、操作の列（見出しとセル）を出さない', () => {
    renderTable();
    expect(screen.queryByRole('columnheader', { name: '操作' })).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('設備を変更する権限だけなら、すべての行に「修正」と「削除」を出し、接続設定・閲覧設定は出さない', () => {
    renderTable({ canManage: true });
    expect(screen.getByRole('columnheader', { name: '操作' })).toBeDefined();
    expect(namesIn(rowOf('HOUSE-01'))).toEqual(['修正', '削除']);
    expect(namesIn(rowOf('ROBOT-01'))).toEqual(['修正', '削除']);
  });

  it('取り込みの参照権限だけなら、ロボット・センサーの行にだけ「接続設定」を出す', () => {
    renderTable({ canReadIngestion: true });
    expect(namesIn(rowOf('HOUSE-01'))).toEqual([]);
    expect(within(rowOf('ROBOT-01')).getByTestId('equipment-connect-ROBOT-01')).toBeDefined();
    expect(screen.getByRole('columnheader', { name: '操作' })).toBeDefined();
  });

  it('ユーザーを管理する権限だけなら、ハウスの行にだけ「閲覧設定」を出す', () => {
    renderTable({ canAssign: true });
    expect(namesIn(rowOf('HOUSE-01'))).toEqual(['閲覧設定']);
    expect(namesIn(rowOf('ROBOT-01'))).toEqual([]);
  });
});

describe('設備の一覧表: ボタンは、対象の設備つきでハンドラを呼ぶ', () => {
  it('修正・削除・接続設定・閲覧設定のそれぞれが、対応するハンドラを、その行の設備で 1 回呼ぶ', () => {
    const handlers = renderTable({ canManage: true, canAssign: true, canReadIngestion: true });
    fireEvent.click(within(rowOf('ROBOT-01')).getByRole('button', { name: '修正' }));
    fireEvent.click(within(rowOf('ROBOT-01')).getByTestId('equipment-connect-ROBOT-01'));
    fireEvent.click(within(rowOf('ROBOT-01')).getByRole('button', { name: '削除' }));
    fireEvent.click(within(rowOf('HOUSE-01')).getByRole('button', { name: '閲覧設定' }));
    expect(handlers.onEdit).toHaveBeenCalledExactlyOnceWith(ROBOT);
    expect(handlers.onConnect).toHaveBeenCalledExactlyOnceWith(ROBOT);
    expect(handlers.onDelete).toHaveBeenCalledExactlyOnceWith(ROBOT);
    expect(handlers.onAssign).toHaveBeenCalledExactlyOnceWith(HOUSE);
  });
});
