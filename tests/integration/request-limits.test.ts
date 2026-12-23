/**
 * リクエストの入力の上限の結合テスト。巨大な入力を、API の入口で 400（VALIDATION_ERROR）にする。
 * - POST・PUT /manual-entries: 項目数の上限（50 件）
 * - 一覧のカーソル: 1000 文字まで
 */

import { describe, expect, it } from 'vitest';
import { ROBOT_ID } from '../support/builders.ts';
import { errorOf, withEquipment } from '../support/test-context.ts';

function body(items: Record<string, number>) {
  return {
    equipmentId: ROBOT_ID,
    category: 'FAILURE',
    observedAt: '2026-10-09T03:00:00.000Z',
    items,
  };
}

const itemsOfCount = (count: number): Record<string, number> =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`item${String(index)}`, 1]));

describe('リクエストの入力の上限', () => {
  it('手動入力の項目が 51 件なら、400（VALIDATION_ERROR）。fields に items を含み、何も保存しない', async () => {
    const context = await withEquipment();

    const response = await context.request('/manual-entries', {
      method: 'POST',
      body: body(itemsOfCount(51)),
    });

    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.fields?.map((field) => field.name)).toContain('items');
    const saved = await context.container.repositories.manualEntries.list({}, { limit: 10 });
    expect(saved.items).toHaveLength(0);
  });

  it('手動入力の項目が 50 件でも、項目の検証（カテゴリに属さない項目）で 400 になる（上限の検査は通る）', async () => {
    const context = await withEquipment();

    const response = await context.request('/manual-entries', {
      method: 'POST',
      body: body(itemsOfCount(50)),
    });

    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.fields?.map((field) => field.name)).not.toContain('items');
  });

  it('修正（PUT）も、項目が 51 件なら 400', async () => {
    const context = await withEquipment();

    const response = await context.request('/manual-entries/entry-1', {
      method: 'PUT',
      body: body(itemsOfCount(51)),
    });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
  });

  it('カーソルが 1001 文字なら 400（VALIDATION_ERROR）', async () => {
    const context = await withEquipment();

    const response = await context.request(`/manual-entries?cursor=${'a'.repeat(1001)}`);

    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
  });
});
