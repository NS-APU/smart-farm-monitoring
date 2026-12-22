/**
 * 古い計測日時（現在から 90 日より前）の、確認つき保存の結合テスト（POST・PUT /manual-entries）。
 * - 確認済みの指定（confirmOldObservedAt: true）がなければ、428（OLD_OBSERVED_AT_UNCONFIRMED）で拒否し、何も保存しない
 * - 指定があれば保存できる。指定は、保存・監査・連携のデータに残さない（保存の形は変えない）
 * - 修正で、計測日時を変えなければ、古い日時でも、再確認を求めない
 */

import { describe, expect, it } from 'vitest';
import { ROBOT_ID } from '../support/builders.ts';
import { errorOf, TEST_NOW, withEquipment, type TestContext } from '../support/test-context.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number, extraMs = 0) =>
  new Date(TEST_NOW.getTime() - days * DAY_MS + extraMs).toISOString();
const OLD_AT = daysAgo(120);
const RECENT_AT = daysAgo(1);

function body(observedAt: string, count = 3, extra: Record<string, unknown> = {}) {
  return {
    equipmentId: ROBOT_ID,
    category: 'FAILURE',
    observedAt,
    items: { failureCount: count },
    ...extra,
  };
}

function post(context: TestContext, payload: Record<string, unknown>) {
  return context.request('/manual-entries', { method: 'POST', body: payload });
}

function put(context: TestContext, entryId: string, payload: Record<string, unknown>) {
  return context.request(`/manual-entries/${entryId}`, { method: 'PUT', body: payload });
}

async function savedCount(context: TestContext): Promise<number> {
  return (await context.container.repositories.manualEntries.list({}, { limit: 100 })).items.length;
}

describe('古い計測日時（90 日より前）の確認つき保存: 新規（POST）', () => {
  it('確認済みの指定がなければ、428（OLD_OBSERVED_AT_UNCONFIRMED）で拒否し、保存しない', async () => {
    const context = await withEquipment();

    const response = await post(context, body(OLD_AT));

    expect(response.status).toBe(428);
    expect((await errorOf(response)).code).toBe('OLD_OBSERVED_AT_UNCONFIRMED');
    expect(await savedCount(context)).toBe(0);
  });

  it('確認済みの指定が false でも、拒否する（428）', async () => {
    const context = await withEquipment();

    const response = await post(context, body(OLD_AT, 3, { confirmOldObservedAt: false }));

    expect(response.status).toBe(428);
    expect(await savedCount(context)).toBe(0);
  });

  it('確認済みの指定（confirmOldObservedAt: true）があれば、保存できる（201）。指定は、保存した入力・監査に残さない', async () => {
    const context = await withEquipment();

    const response = await post(context, body(OLD_AT, 3, { confirmOldObservedAt: true }));

    expect(response.status).toBe(201);
    const saved = (await response.json()) as { entry: Record<string, unknown> };
    expect(saved.entry.observedAt).toBe(OLD_AT);
    expect(saved.entry).not.toHaveProperty('confirmOldObservedAt');
    const stored = (await context.container.repositories.manualEntries.list({}, { limit: 10 }))
      .items;
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain('confirmOldObservedAt');
    const audit = await context.container.repositories.auditLogs.list({}, { limit: 10 });
    expect(audit.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit.items)).not.toContain('confirmOldObservedAt');
  });

  it('境界: ちょうど 90 日前は、確認なしで保存できる。90 日より 1 ミリ秒でも前は、拒否する', async () => {
    const context = await withEquipment();

    const exactly = await post(context, body(daysAgo(90), 1));
    const justOver = await post(context, body(daysAgo(90, -1), 2));

    expect(exactly.status).toBe(201);
    expect(justOver.status).toBe(428);
  });

  it('90 日以内の日時は、確認なしで保存できる（201）', async () => {
    const context = await withEquipment();

    expect((await post(context, body(RECENT_AT))).status).toBe(201);
  });

  it('確認済みの指定が、真偽値でなければ、400', async () => {
    const context = await withEquipment();

    const response = await post(context, body(OLD_AT, 3, { confirmOldObservedAt: 'yes' }));

    expect(response.status).toBe(400);
    expect(await savedCount(context)).toBe(0);
  });

  it('入力の誤り（400）は、古い日時の確認より先に返す。確認済みの指定があっても、誤りは保存しない', async () => {
    const context = await withEquipment();

    const response = await post(context, body(OLD_AT, -1, { confirmOldObservedAt: true }));

    expect(response.status).toBe(400);
    expect(await savedCount(context)).toBe(0);
  });
});

describe('古い計測日時（90 日より前）の確認つき保存: 修正（PUT）', () => {
  async function createRecent(context: TestContext): Promise<string> {
    const created = await post(context, body(RECENT_AT));
    return ((await created.json()) as { entry: { entryId: string } }).entry.entryId;
  }

  it('計測日時を古い日時に変える修正は、確認済みの指定がなければ、428 で拒否し、元の入力のまま', async () => {
    const context = await withEquipment();
    const entryId = await createRecent(context);

    const response = await put(context, entryId, body(OLD_AT));

    expect(response.status).toBe(428);
    expect((await errorOf(response)).code).toBe('OLD_OBSERVED_AT_UNCONFIRMED');
    const stored = await context.container.repositories.manualEntries.get(entryId);
    expect(stored?.observedAt).toBe(RECENT_AT);
  });

  it('確認済みの指定があれば、古い日時に変える修正を保存できる（200）', async () => {
    const context = await withEquipment();
    const entryId = await createRecent(context);

    const response = await put(context, entryId, body(OLD_AT, 3, { confirmOldObservedAt: true }));

    expect(response.status).toBe(200);
    const stored = await context.container.repositories.manualEntries.get(entryId);
    expect(stored?.observedAt).toBe(OLD_AT);
    expect(JSON.stringify(stored)).not.toContain('confirmOldObservedAt');
  });

  it('計測日時を変えない修正は、すでに古い入力でも、再確認を求めない（200）', async () => {
    const context = await withEquipment();
    const created = await post(context, body(OLD_AT, 3, { confirmOldObservedAt: true }));
    const entryId = ((await created.json()) as { entry: { entryId: string } }).entry.entryId;

    const response = await put(context, entryId, body(OLD_AT, 9));

    expect(response.status).toBe(200);
    const stored = await context.container.repositories.manualEntries.get(entryId);
    expect(stored?.items).toEqual({ failureCount: 9 });
  });

  it('同じ時刻の別の表記（ミリ秒なし）は、計測日時を変えていないものとして扱う', async () => {
    const context = await withEquipment();
    const created = await post(context, body(OLD_AT, 3, { confirmOldObservedAt: true }));
    const entryId = ((await created.json()) as { entry: { entryId: string } }).entry.entryId;

    const response = await put(context, entryId, body(OLD_AT.replace('.000Z', 'Z'), 4));

    expect(response.status).toBe(200);
  });
});
