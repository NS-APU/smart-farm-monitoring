/**
 * 手動入力の計測日時（observedAt）の正規化の結合テスト。
 * API に、小数秒のない日時（`…:00Z`）を渡しても、保存の入口でミリ秒つきの標準の形（`…:00.000Z`）にそろえ、
 * 同じ瞬間の自動取り込みの値との手動優先・一覧の並びが、表記の違いに左右されないことを確かめる。
 */

import { describe, expect, it } from 'vitest';
import { ROBOT_ID, observation } from '../support/builders.ts';
import { TEST_NOW, withEquipment } from '../support/test-context.ts';

const BASE = new Date(TEST_NOW.getTime() - 3_600_000);
BASE.setUTCMilliseconds(0);
const NO_MILLIS = BASE.toISOString().replace('.000Z', 'Z');
const WITH_MILLIS = BASE.toISOString();

describe('手動入力 API: 計測日時の表記の正規化', () => {
  it('小数秒のない計測日時は、ミリ秒つきの標準の形で保存する（応答の入力・観測値）', async () => {
    const context = await withEquipment();

    const response = await context.request('/manual-entries', {
      method: 'POST',
      body: {
        equipmentId: ROBOT_ID,
        category: 'HARVEST',
        observedAt: NO_MILLIS,
        items: { harvestCount: 40 },
      },
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as { entry: { observedAt: string } };
    expect(body.entry.observedAt).toBe(WITH_MILLIS);
    const stored = await context.container.repositories.observations.query(
      { equipmentIds: [ROBOT_ID], source: 'MANUAL' },
      { limit: 10 },
    );
    expect(stored.items.map((item) => item.observedAt)).toEqual([WITH_MILLIS]);
  });

  it('修正でも、小数秒のない計測日時は、標準の形で保存する', async () => {
    const context = await withEquipment();
    const created = await context.request('/manual-entries', {
      method: 'POST',
      body: {
        equipmentId: ROBOT_ID,
        category: 'HARVEST',
        observedAt: WITH_MILLIS,
        items: { harvestCount: 40 },
      },
    });
    const { entry } = (await created.json()) as { entry: { entryId: string } };

    const response = await context.request(`/manual-entries/${entry.entryId}`, {
      method: 'PUT',
      body: {
        equipmentId: ROBOT_ID,
        category: 'HARVEST',
        observedAt: NO_MILLIS,
        items: { harvestCount: 41 },
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { entry: { observedAt: string } };
    expect(body.entry.observedAt).toBe(WITH_MILLIS);
  });

  it('自動取り込みの同じ瞬間の値と、手動入力の観測値の計測日時が、同じ文字列になる（手動優先の判定の前提）', async () => {
    const context = await withEquipment();
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: ROBOT_ID,
        itemKey: 'harvestCount',
        value: 20,
        observedAt: WITH_MILLIS,
      }),
    ]);

    await context.request('/manual-entries', {
      method: 'POST',
      body: {
        equipmentId: ROBOT_ID,
        category: 'HARVEST',
        observedAt: NO_MILLIS,
        items: { harvestCount: 40 },
      },
    });

    const stored = await context.container.repositories.observations.query(
      { equipmentIds: [ROBOT_ID], itemKey: 'harvestCount' },
      { limit: 10 },
    );
    expect(new Set(stored.items.map((item) => item.observedAt))).toEqual(new Set([WITH_MILLIS]));
  });
});
