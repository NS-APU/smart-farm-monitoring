/**
 * 取り込み元の実行順（orderByOldestStart）・設備指定の対象の検査（singleEquipmentScope）・接続テスト（runConnectionTest）の単体テスト。
 * 取り込み元は、最後の開始が古い順（未取得の設備を持つものが最優先、自動取り込みの対象がないものは最後）に並べる。
 */

import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import { runConnectionTest } from '../../../../src/backend/application/ingestion/connection-test.ts';
import { singleEquipmentScope } from '../../../../src/backend/application/ingestion/equipment-scope.ts';
import { orderByOldestStart } from '../../../../src/backend/application/ingestion/source-order.ts';
import { FileSourceFailure } from '../../../../src/backend/application/ports/file-source-port.ts';

const ROBOT: IngestionSource = { sourceId: 'robot', kind: 'ROBOT', profileId: 'robot-json' };
const SENSOR: IngestionSource = { sourceId: 'sensor', kind: 'SENSOR', profileId: 'sensor-json' };

function equipmentOf(id: string, overrides: Partial<Equipment> = {}): Equipment {
  return {
    equipmentId: toEquipmentId(id),
    equipmentType: 'ROBOT',
    name: id,
    sourceFilePath: `/${id}.json`,
    isDeleted: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('orderByOldestStart: 取り込み元の実行順', () => {
  it('最後の開始が古い取り込み元を先にする', async () => {
    const result = await orderByOldestStart([ROBOT, SENSOR], () =>
      Promise.resolve({
        equipment: [equipmentOf('R-1'), equipmentOf('S-1', { equipmentType: 'SENSOR' })],
        states: new Map([
          ['R-1', new Date('2026-01-01T12:00:00.000Z')],
          ['S-1', new Date('2026-01-01T11:00:00.000Z')],
        ]),
      }),
    );
    expect(result.map((source) => source.sourceId)).toEqual(['sensor', 'robot']);
  });

  it('一度も開始していない設備を持つ取り込み元が、最優先。同じなら、元の順', async () => {
    const result = await orderByOldestStart([ROBOT, SENSOR], () =>
      Promise.resolve({
        equipment: [equipmentOf('R-1'), equipmentOf('S-1', { equipmentType: 'SENSOR' })],
        states: new Map(),
      }),
    );
    expect(result.map((source) => source.sourceId)).toEqual(['robot', 'sensor']);
    const second = await orderByOldestStart([ROBOT, SENSOR], () =>
      Promise.resolve({
        equipment: [equipmentOf('R-1'), equipmentOf('S-1', { equipmentType: 'SENSOR' })],
        states: new Map([['R-1', new Date('2026-01-01T12:00:00.000Z')]]),
      }),
    );
    expect(second.map((source) => source.sourceId)).toEqual(['sensor', 'robot']);
  });

  it('自動取り込みの対象の設備（ファイルのパスあり）を持たない取り込み元は、最後にする', async () => {
    const result = await orderByOldestStart([ROBOT, SENSOR], () =>
      Promise.resolve({
        equipment: [
          equipmentOf('R-1', { sourceFilePath: undefined }),
          equipmentOf('S-1', { equipmentType: 'SENSOR' }),
        ],
        states: new Map([['S-1', new Date('2026-01-01T12:00:00.000Z')]]),
      }),
    );
    expect(result.map((source) => source.sourceId)).toEqual(['sensor', 'robot']);
  });

  it('読み出しに失敗したときは、並べ替えず、元の順を返す', async () => {
    const result = await orderByOldestStart([SENSOR, ROBOT], () =>
      Promise.reject(new Error('読めません')),
    );
    expect(result.map((source) => source.sourceId)).toEqual(['sensor', 'robot']);
  });
});

describe('singleEquipmentScope: 設備を指定した取り込みの対象', () => {
  const scope = (equipment: Equipment | undefined, source = ROBOT) =>
    singleEquipmentScope({ get: vi.fn(() => Promise.resolve(equipment)) }, source, 'R-1');

  it('取り込み元と同じ種別で、ファイルのパスがある設備は、その設備だけの集合にする', async () => {
    expect([...(await scope(equipmentOf('R-1')))]).toEqual(['R-1']);
  });

  it('設備がない・削除済みなら、NOT_FOUND', async () => {
    await expect(scope(undefined)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(scope(equipmentOf('R-1', { isDeleted: true }))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('取り込み元と違う種別・ファイルのパスなしは、入力の誤り', async () => {
    await expect(scope(equipmentOf('R-1'), SENSOR)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(scope(equipmentOf('R-1', { sourceFilePath: undefined }))).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});

describe('runConnectionTest: 接続テスト', () => {
  it('成功したら、接続できたと返す', async () => {
    expect(await runConnectionTest(() => Promise.resolve(), 0)).toEqual({
      ok: true,
      message: '接続できました。',
    });
  });

  it('理由が分かる失敗は、理由を示す。それ以外の失敗は、理由なし', async () => {
    const known = await runConnectionTest(
      () => Promise.reject(new FileSourceFailure('CREDENTIALS_MISSING')),
      0,
    );
    expect(known.ok).toBe(false);
    expect(known.message).toMatch(
      /^接続できませんでした（.+）。接続先と認証情報の設定を確認してください。$/,
    );
    const unknown = await runConnectionTest(() => Promise.reject(new Error('内部の詳細')), 0);
    expect(unknown).toEqual({
      ok: false,
      message: '接続できませんでした。接続先と認証情報の設定を確認してください。',
    });
  });

  it('時間切れも、失敗として返す（内部の文言は載せない）', async () => {
    vi.useFakeTimers();
    try {
      const pending = runConnectionTest(() => new Promise<void>(() => undefined), 50);
      await vi.advanceTimersByTimeAsync(60);
      const result = await pending;
      expect(result.ok).toBe(false);
      expect(result.message).not.toContain('ミリ秒');
    } finally {
      vi.useRealTimers();
    }
  });
});
