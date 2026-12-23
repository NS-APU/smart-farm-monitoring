/**
 * 設備の対応表（loadEquipmentIndex）の単体テスト。
 * 取り込み元と同じ種別・削除されていない設備だけを対象に、ハウスの決め方と、ファイルのパスの持ち主を確認する。
 */

import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import { loadEquipmentIndex } from '../../../../src/backend/application/ingestion/ingestion-service.ts';

const ROBOT_SOURCE: IngestionSource = { sourceId: 'robot', kind: 'ROBOT', profileId: 'robot-json' };

function equipmentOf(id: string, overrides: Partial<Equipment> = {}): Equipment {
  return {
    equipmentId: toEquipmentId(id),
    equipmentType: 'ROBOT',
    name: id,
    isDeleted: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function load(list: Equipment[], source = ROBOT_SOURCE) {
  const listEquipment = vi.fn(() => Promise.resolve(list));
  return {
    listEquipment,
    result: loadEquipmentIndex({ list: listEquipment }, source),
  };
}

describe('loadEquipmentIndex: 設備の対応表', () => {
  it('取り込み元と同じ種別で、削除されていない設備だけを対象にする（削除済みも読んだうえで除く）', async () => {
    const { result, listEquipment } = load([
      equipmentOf('R-1'),
      equipmentOf('R-2', { isDeleted: true }),
      equipmentOf('S-1', { equipmentType: 'SENSOR' }),
    ]);
    const index = await result;
    expect(index.members.map((member) => member.equipmentId)).toEqual(['R-1']);
    expect(listEquipment).toHaveBeenCalledWith({ includeDeleted: true });
  });

  it('センサーの取り込み元では、センサーだけを対象にする', async () => {
    const { result } = load([equipmentOf('R-1'), equipmentOf('S-1', { equipmentType: 'SENSOR' })], {
      sourceId: 'sensor',
      kind: 'SENSOR',
      profileId: 'sensor-json',
    });
    expect((await result).members.map((member) => member.equipmentId)).toEqual(['S-1']);
  });

  it('ハウスは、親のハウスがあればそれ、なければ設備自身', async () => {
    const { result } = load([
      equipmentOf('R-1', { facilityId: toEquipmentId('F-1') }),
      equipmentOf('R-2'),
    ]);
    const { facilityOf } = await result;
    expect(facilityOf.get(toEquipmentId('R-1'))).toBe('F-1');
    expect(facilityOf.get(toEquipmentId('R-2'))).toBe('R-2');
  });

  it('設備 ID の順に見て、同じパスを共有する設備は、先の設備を持ち主にする。パスのない設備は、含めない', async () => {
    const { result } = load([
      equipmentOf('R-2', { sourceFilePath: '/shared.json' }),
      equipmentOf('R-1', { sourceFilePath: '/shared.json' }),
      equipmentOf('R-3'),
      equipmentOf('R-4', { sourceFilePath: '/own.json' }),
    ]);
    const index = await result;
    expect(index.members.map((member) => member.equipmentId)).toEqual(['R-1', 'R-2', 'R-3', 'R-4']);
    expect([...index.equipmentByFile]).toEqual([
      ['/shared.json', 'R-1'],
      ['/own.json', 'R-4'],
    ]);
  });
});
