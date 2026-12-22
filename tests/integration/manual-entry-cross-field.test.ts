/**
 * 手動入力の、項目間の制約の結合テスト（収穫成功回数は、収穫試行回数以下。果実損傷数と誤収穫数の合計は、収穫数以下）。
 * - 新しい入力・修正とも、違反は 400（フィールド: items.harvestSuccessCount）で拒否し、何も保存しない
 * - 同じ入力に両方の項目があるときだけ比べる（片方だけなら、保存済みの値とは比べない）
 */

import { describe, expect, it } from 'vitest';
import { ROBOT_ID } from '../support/builders.ts';
import { errorOf, TEST_NOW, withEquipment, type TestContext } from '../support/test-context.ts';

const OBSERVED_AT = new Date(TEST_NOW.getTime() - 3_600_000).toISOString();
const OTHER_AT = new Date(TEST_NOW.getTime() - 7_200_000).toISOString();
const MESSAGE = '収穫成功回数は、収穫試行回数以下で入力してください。';

function body(items: Record<string, number>, observedAt = OBSERVED_AT) {
  return { equipmentId: ROBOT_ID, category: 'HARVEST', observedAt, items };
}

function post(context: TestContext, payload: Record<string, unknown>) {
  return context.request('/manual-entries', { method: 'POST', body: payload });
}

describe('手動入力の項目間の制約: 収穫成功回数 ≤ 収穫試行回数', () => {
  it('成功回数が試行回数より大きい入力は、400（items.harvestSuccessCount）で拒否し、保存しない', async () => {
    const context = await withEquipment();

    const response = await post(
      context,
      body({ harvestAttemptCount: 10, harvestSuccessCount: 11 }),
    );

    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.fields).toEqual([{ name: 'items.harvestSuccessCount', message: MESSAGE }]);
    expect(
      (await context.container.repositories.manualEntries.list({}, { limit: 10 })).items,
    ).toHaveLength(0);
  });

  it('成功回数が試行回数と同じ・以下なら、保存できる（201）', async () => {
    const context = await withEquipment();

    const same = await post(context, body({ harvestAttemptCount: 10, harvestSuccessCount: 10 }));
    const less = await post(
      context,
      body({ harvestAttemptCount: 10, harvestSuccessCount: 3 }, OTHER_AT),
    );

    expect(same.status).toBe(201);
    expect(less.status).toBe(201);
  });

  it('片方だけの入力は、比べない（保存済みの値とも比べない）', async () => {
    const context = await withEquipment();
    expect((await post(context, body({ harvestAttemptCount: 10 }))).status).toBe(201);

    const only = await post(context, body({ harvestSuccessCount: 50 }, OTHER_AT));

    expect(only.status).toBe(201);
  });

  it('修正でも、同じ制約で拒否する（400）', async () => {
    const context = await withEquipment();
    const created = await post(context, body({ harvestAttemptCount: 10, harvestSuccessCount: 5 }));
    const { entry } = (await created.json()) as { entry: { entryId: string } };

    const response = await context.request(`/manual-entries/${entry.entryId}`, {
      method: 'PUT',
      body: body({ harvestAttemptCount: 10, harvestSuccessCount: 12 }),
    });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields?.map((field) => field.name)).toEqual([
      'items.harvestSuccessCount',
    ]);
  });
});

describe('手動入力の項目間の制約: 果実損傷数 + 誤収穫数 ≤ 収穫数', () => {
  const DAMAGE_MESSAGE = '果実損傷数と誤収穫数の合計は、収穫数以下で入力してください。';

  it('合計が収穫数より大きい入力は、400（items.damagedFruitCount）で拒否し、保存しない', async () => {
    const context = await withEquipment();

    const response = await post(
      context,
      body({ harvestCount: 10, damagedFruitCount: 8, wrongHarvestCount: 9 }),
    );

    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields).toEqual([
      { name: 'items.damagedFruitCount', message: DAMAGE_MESSAGE },
    ]);
    expect(
      (await context.container.repositories.manualEntries.list({}, { limit: 10 })).items,
    ).toHaveLength(0);
  });

  it('合計が収穫数以下なら保存できる（201）。3 つがそろわない入力は、比べない', async () => {
    const context = await withEquipment();

    const ok = await post(
      context,
      body({ harvestCount: 10, damagedFruitCount: 6, wrongHarvestCount: 4 }),
    );
    const partial = await post(context, body({ damagedFruitCount: 50 }, OTHER_AT));

    expect(ok.status).toBe(201);
    expect(partial.status).toBe(201);
  });

  it('修正でも、同じ制約で拒否する（400）', async () => {
    const context = await withEquipment();
    const created = await post(
      context,
      body({ harvestCount: 10, damagedFruitCount: 1, wrongHarvestCount: 1 }),
    );
    const { entry } = (await created.json()) as { entry: { entryId: string } };

    const response = await context.request(`/manual-entries/${entry.entryId}`, {
      method: 'PUT',
      body: body({ harvestCount: 10, damagedFruitCount: 8, wrongHarvestCount: 9 }),
    });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields?.map((field) => field.name)).toEqual([
      'items.damagedFruitCount',
    ]);
  });
});
