import { describe, expect, it } from 'vitest';
import { toEquipmentId } from '../../../../src/shared/schemas/common.ts';
import type { Equipment } from '../../../../src/shared/schemas/equipment.ts';
import { memberEquipmentOf } from '../../../../src/backend/application/evaluation/scope.ts';
import { equipmentSet } from '../../../support/builders.ts';

function setOf(): { facility: Equipment; robot: Equipment } {
  const [facility, robot] = equipmentSet();
  if (facility === undefined || robot === undefined) {
    throw new Error('テストの前提が成り立っていません');
  }
  return { facility, robot };
}

function robotOf(base: Equipment, id: string, createdAt: string): Equipment {
  return { ...base, equipmentId: toEquipmentId(id), name: id, createdAt };
}

const idsOf = (items: readonly Equipment[]): string[] => items.map((item) => item.equipmentId);

describe('memberEquipmentOf: 配下の設備は、作成日時順（同じなら ID の昇順）', () => {
  it('一覧の順や ID の昇順ではなく、作成日時の早い順に並べる', () => {
    const { facility, robot } = setOf();
    const early = robotOf(robot, 'z-robot', '2026-09-01T00:00:00.000Z');
    const late = robotOf(robot, 'a-robot', '2026-09-02T00:00:00.000Z');

    expect(idsOf(memberEquipmentOf(facility, [facility, late, early]))).toEqual([
      'z-robot',
      'a-robot',
    ]);
    expect(idsOf(memberEquipmentOf(facility, [facility, early, late]))).toEqual([
      'z-robot',
      'a-robot',
    ]);
  });

  it('作成日時が同じときは、ID の昇順', () => {
    const { facility, robot } = setOf();
    const second = robotOf(robot, 'b-robot', '2026-09-01T00:00:00.000Z');
    const first = robotOf(robot, 'a-robot', '2026-09-01T00:00:00.000Z');

    expect(idsOf(memberEquipmentOf(facility, [facility, second, first]))).toEqual([
      'a-robot',
      'b-robot',
    ]);
  });

  it('渡した一覧の順は、変えない', () => {
    const { facility, robot } = setOf();
    const early = robotOf(robot, 'z-robot', '2026-09-01T00:00:00.000Z');
    const late = robotOf(robot, 'a-robot', '2026-09-02T00:00:00.000Z');
    const all = [facility, late, early];

    memberEquipmentOf(facility, all);

    expect(idsOf(all)).toEqual([facility.equipmentId, 'a-robot', 'z-robot']);
  });
});
