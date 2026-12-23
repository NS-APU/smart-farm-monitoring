/**
 * 一覧を取得できなかったファイルの、設備ごとの失敗（ADR-0026）の単体テスト。
 * 失敗を、ファイルのパスの持ち主（設備）に結びつけ（failuresByEquipment）、通知の理由の文言にする（equipmentFailureReason）。
 */

import { describe, expect, it } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import {
  FileSourceUnavailableError,
  type FileListFailure,
} from '../../../../src/backend/application/ports/file-source-port.ts';
import type { EquipmentIndex } from '../../../../src/backend/domain/ingestion/outcome-tally.ts';
import {
  equipmentFailureReason,
  failuresByEquipment,
} from '../../../../src/backend/application/ingestion/equipment-failures.ts';

const IDS = ['E-1', 'E-2', 'E-3', 'E-4', 'E-5'].map(toEquipmentId);

function indexOf(count: number, withNames = true): EquipmentIndex {
  const used = IDS.slice(0, count);
  return {
    members: withNames
      ? used.map((equipmentId) => ({ equipmentId, name: `設備${equipmentId}` }) as never)
      : [],
    facilityOf: new Map(),
    equipmentByFile: new Map(used.map((id) => [`/${id}.json`, id])),
  };
}

const failureOf = (path: string, message: string): FileListFailure => ({
  path,
  error: new FileSourceUnavailableError(message),
});

describe('failuresByEquipment: 設備ごとの失敗', () => {
  it('ファイルのパスの持ち主の設備に結びつけ、設備 ID の順に並べる', () => {
    const result = failuresByEquipment(
      [failureOf('/E-3.json', '三'), failureOf('/E-1.json', '一')],
      indexOf(3),
    );
    expect([...result.keys()]).toEqual(['E-1', 'E-3']);
    expect(result.get(toEquipmentId('E-1'))?.message).toBe('一');
  });

  it('持ち主のいないパスの失敗は、含めない', () => {
    const result = failuresByEquipment([failureOf('/unknown.json', 'x')], indexOf(2));
    expect(result.size).toBe(0);
  });

  it('失敗がなければ空', () => {
    expect(failuresByEquipment([], indexOf(2)).size).toBe(0);
  });

  it('同じ設備の失敗が重なれば、後のものを残す', () => {
    const result = failuresByEquipment(
      [failureOf('/E-1.json', '先'), failureOf('/E-1.json', '後')],
      indexOf(1),
    );
    expect(result.get(toEquipmentId('E-1'))?.message).toBe('後');
  });
});

describe('equipmentFailureReason: 通知の理由', () => {
  const failures = (count: number) =>
    new Map(IDS.slice(0, count).map((id) => [id, new FileSourceUnavailableError(`理由${id}`)]));

  it('設備の名前と、固定の理由を並べる', () => {
    expect(equipmentFailureReason(failures(2), indexOf(2))).toBe(
      '設備E-1: 理由E-1／設備E-2: 理由E-2',
    );
  });

  it('3 件までは、すべて表示する', () => {
    expect(equipmentFailureReason(failures(3), indexOf(3))).toBe(
      '設備E-1: 理由E-1／設備E-2: 理由E-2／設備E-3: 理由E-3',
    );
  });

  it('3 件を超えた分は、「ほか N 件」にする', () => {
    expect(equipmentFailureReason(failures(5), indexOf(5))).toBe(
      '設備E-1: 理由E-1／設備E-2: 理由E-2／設備E-3: 理由E-3 ほか 2 件',
    );
  });

  it('名前が分からない設備は、設備 ID を表示する', () => {
    expect(equipmentFailureReason(failures(1), indexOf(1, false))).toBe('E-1: 理由E-1');
  });
});
