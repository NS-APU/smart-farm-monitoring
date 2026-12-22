import { describe, expect, it } from 'vitest';
import { toEquipmentId } from '../../../../src/shared/schemas/common.ts';
import type { Equipment } from '../../../../src/shared/schemas/equipment.ts';
import {
  coverageEquipmentOf,
  coverageManualSinceOf,
} from '../../../../src/backend/application/evaluation/scope.ts';
import { equipmentSet, FACILITY_ID, ROBOT_ID, SENSOR_ID } from '../../../support/builders.ts';

const ROBOT_B = toEquipmentId('ROBOT-T9');
// equipmentSet の既定の作成日時
const CREATED = new Date('2026-10-01T00:00:00.000Z');

function setOf(): { facility: Equipment; robot: Equipment; sensor: Equipment } {
  const [facility, robot, sensor] = equipmentSet();
  if (facility === undefined || robot === undefined || sensor === undefined) {
    throw new Error('テストの前提が成り立っていません');
  }
  return { facility, robot, sensor };
}

describe('coverageEquipmentOf: データ連携率を数える設備と、スロットの長さ', () => {
  it('ハウスは、配下のロボット・センサーを、設備ごとの「古い」の基準（既定: 3 分・15 分）で並べる。ハウス自身は含めない', () => {
    const { facility, robot, sensor } = setOf();

    expect(coverageEquipmentOf(facility, [facility, robot, sensor], 3)).toEqual([
      { equipmentId: ROBOT_ID, stream: 'robot', slotMinutes: 3, registeredAt: CREATED },
      { equipmentId: SENSOR_ID, stream: 'sensor', slotMinutes: 15, registeredAt: CREATED },
    ]);
  });

  it('取得間隔を指定した設備は、その間隔 × 倍数（最低 3 分）にする', () => {
    const { facility, robot, sensor } = setOf();
    const slow: Equipment = { ...robot, equipmentId: ROBOT_B, intervalMinutes: 15 };
    const fast: Equipment = { ...sensor, intervalMinutes: 1 };

    expect(coverageEquipmentOf(facility, [facility, slow, fast], 3)).toEqual([
      { equipmentId: ROBOT_B, stream: 'robot', slotMinutes: 45, registeredAt: CREATED },
      { equipmentId: SENSOR_ID, stream: 'sensor', slotMinutes: 3, registeredAt: CREATED },
    ]);
  });

  it('削除済みの配下の設備は、並べない', () => {
    const { facility, robot, sensor } = setOf();

    expect(
      coverageEquipmentOf(facility, [facility, { ...robot, isDeleted: true }, sensor], 3).map(
        (item) => item.equipmentId,
      ),
    ).toEqual([SENSOR_ID]);
  });

  it('自動取り込みを無効にした設備は、並べない（手動入力だけの設備）', () => {
    const { facility, robot, sensor } = setOf();

    expect(
      coverageEquipmentOf(
        facility,
        [facility, { ...robot, autoIngestEnabled: false }, sensor],
        3,
      ).map((item) => item.equipmentId),
    ).toEqual([SENSOR_ID]);
  });

  it('配下の設備がすべて無効のハウスは、空', () => {
    const { facility, robot, sensor } = setOf();

    expect(
      coverageEquipmentOf(
        facility,
        [facility, { ...robot, autoIngestEnabled: false }, { ...sensor, autoIngestEnabled: false }],
        3,
      ),
    ).toEqual([]);
  });

  it('設備を直接選んだときは、その設備だけ。無効なら空', () => {
    const { facility, robot, sensor } = setOf();
    const all = [facility, robot, sensor];

    expect(coverageEquipmentOf(sensor, all, 3)).toEqual([
      { equipmentId: SENSOR_ID, stream: 'sensor', slotMinutes: 15, registeredAt: CREATED },
    ]);
    expect(coverageEquipmentOf({ ...robot, autoIngestEnabled: false }, all, 3)).toEqual([]);
  });

  it('設備のないハウスは空（基準のないハウス自身は、除かれる）', () => {
    const { facility } = setOf();

    expect(coverageEquipmentOf(facility, [facility], 3)).toEqual([]);
    expect(FACILITY_ID).toBe(facility.equipmentId);
  });
});

describe('coverageEquipmentOf: 設備の登録日時', () => {
  it('設備の作成日時を、登録日時として持たせる（設備ごとに別の日時）', () => {
    const { facility, robot, sensor } = setOf();
    const later: Equipment = { ...sensor, createdAt: '2026-10-05T12:00:00.000Z' };

    expect(coverageEquipmentOf(facility, [facility, robot, later], 3)).toEqual([
      { equipmentId: ROBOT_ID, stream: 'robot', slotMinutes: 3, registeredAt: CREATED },
      {
        equipmentId: SENSOR_ID,
        stream: 'sensor',
        slotMinutes: 15,
        registeredAt: new Date('2026-10-05T12:00:00.000Z'),
      },
    ]);
  });
});

describe('coverageManualSinceOf: 手動入力を数え始める下限', () => {
  it('ハウスは、ハウス自身と配下の設備のうち、最も早い登録日時', () => {
    const { facility, robot, sensor } = setOf();
    const early: Equipment = { ...robot, createdAt: '2026-09-20T00:00:00.000Z' };

    expect(coverageManualSinceOf(facility, [facility, early, sensor])).toEqual(
      new Date('2026-09-20T00:00:00.000Z'),
    );
  });

  it('自動取り込みを無効にした設備も含める。削除済みの配下の設備は含めない', () => {
    const { facility, robot, sensor } = setOf();
    const disabled: Equipment = {
      ...robot,
      autoIngestEnabled: false,
      createdAt: '2026-09-25T00:00:00.000Z',
    };
    const deleted: Equipment = {
      ...sensor,
      isDeleted: true,
      createdAt: '2026-09-01T00:00:00.000Z',
    };

    expect(coverageManualSinceOf(facility, [facility, disabled, deleted])).toEqual(
      new Date('2026-09-25T00:00:00.000Z'),
    );
  });

  it('設備を直接選んだときは、その設備の登録日時', () => {
    const { facility, robot } = setOf();

    expect(coverageManualSinceOf(robot, [facility, robot])).toEqual(CREATED);
  });
});
