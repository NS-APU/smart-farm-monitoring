/**
 * 入力済みデータの管理の結合テスト（Hono アプリを `app.request` で呼び出す。UC-18）。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import { toUserId } from '@smart-farm/shared/schemas/common';
import {
  ManualEntryListResponseSchema,
  ManualEntrySaveResponseSchema,
} from '@smart-farm/shared/schemas/manual-entry';
import { FACILITY_ID, ROBOT_ID } from '../support/builders.ts';
import { send } from '../support/send.ts';
import {
  OBSERVED_AT,
  entryBody,
  satisfactionItems,
  satisfactionItemsExcept,
  createEntry,
} from '../support/manual-entry-fixtures.ts';
import { errorOf, TEST_NOW, withEquipment, type TestContext } from '../support/test-context.ts';

describe('入力済みデータの管理（UC-18。GET・PUT・DELETE /manual-entries、GET /audit-logs）', () => {
  async function threeEntries(context: TestContext) {
    const first = await createEntry(
      context,
      entryBody({
        observedAt: '2026-10-09T01:00:00.000Z',
        items: { operationStepCount: 4 },
        note: '朝の作業',
      }),
    );
    const second = await createEntry(
      context,
      entryBody({
        category: 'FAILURE',
        observedAt: '2026-10-09T02:00:00.000Z',
        items: { failureCount: 1, recoveryMinutes: 90 },
      }),
    );
    const third = await createEntry(
      context,
      entryBody({
        equipmentId: FACILITY_ID,
        category: 'SATISFACTION',
        observedAt: '2026-10-09T02:30:00.000Z',
        items: satisfactionItems({ 'satisfaction.safety': 3 }),
      }),
    );
    return { first, second, third };
  }

  async function list(context: TestContext, query = '') {
    const response = await send(context, 'GET', `/manual-entries${query}`);
    expect(response.status).toBe(200);
    return ManualEntryListResponseSchema.parse(await response.json());
  }

  it('一覧は、計測日時の新しい順（既定）で返し、論理削除したものは含めない', async () => {
    const context = await withEquipment();
    const { second } = await threeEntries(context);
    await send(context, 'DELETE', `/manual-entries/${second.entry.entryId}`);

    const body = await list(context);

    expect(body.items.map((item) => item.category)).toEqual(['SATISFACTION', 'OPERABILITY']);
    expect(body.nextCursor).toBeNull();
  });

  it.each([
    ['カテゴリ', '?category=FAILURE', ['FAILURE']],
    // ハウスを指定すると、配下のロボット・センサーの入力も含める（計測データと同じ）
    [
      '設備（ハウス。配下も含める）',
      `?equipmentId=${FACILITY_ID}`,
      ['SATISFACTION', 'FAILURE', 'OPERABILITY'],
    ],
    ['設備（ロボット）', `?equipmentId=${ROBOT_ID}`, ['FAILURE', 'OPERABILITY']],
    ['期間（開始）', '?from=2026-10-09T02:00:00.000Z', ['SATISFACTION', 'FAILURE']],
    ['期間（終了）', '?to=2026-10-09T01:30:00.000Z', ['OPERABILITY']],
    [
      '期間（開始と終了。両端を含む）',
      '?from=2026-10-09T01:00:00.000Z&to=2026-10-09T02:00:00.000Z',
      ['FAILURE', 'OPERABILITY'],
    ],
    ['キーワード（備考）', `?q=${encodeURIComponent('朝の')}`, ['OPERABILITY']],
    ['キーワード（項目名）', `?q=${encodeURIComponent('復旧に要')}`, ['FAILURE']],
    ['キーワード（値と単位）', `?q=${encodeURIComponent('90分')}`, ['FAILURE']],
    [
      'キーワード（入力者。大文字小文字を区別しない）',
      '?q=TEST-USER',
      ['SATISFACTION', 'FAILURE', 'OPERABILITY'],
    ],
    ['キーワード（設備名）', `?q=${encodeURIComponent('テストハウス')}`, ['SATISFACTION']],
    ['キーワード（カテゴリ名）', `?q=${encodeURIComponent('故障情報')}`, ['FAILURE']],
    ['該当なし', '?q=zzzz', []],
  ])('絞り込み: %s', async (_name, query, categories) => {
    const context = await withEquipment();
    await threeEntries(context);

    const body = await list(context, query);

    expect(body.items.map((item) => item.category)).toEqual(categories);
  });

  it.each([
    [
      '計測日時の昇順',
      '?sort=observedAt&direction=asc',
      ['OPERABILITY', 'FAILURE', 'SATISFACTION'],
    ],
    ['カテゴリの昇順', '?sort=category&direction=asc', ['FAILURE', 'OPERABILITY', 'SATISFACTION']],
    ['カテゴリの降順', '?sort=category&direction=desc', ['SATISFACTION', 'OPERABILITY', 'FAILURE']],
    [
      '入力者の昇順（同じ入力者は計測日時の新しい順）',
      '?sort=enteredBy&direction=asc',
      ['SATISFACTION', 'FAILURE', 'OPERABILITY'],
    ],
  ])('並べ替え: %s', async (_name, query, categories) => {
    const context = await withEquipment();
    await threeEntries(context);

    const body = await list(context, query);

    expect(body.items.map((item) => item.category)).toEqual(categories);
  });

  it('ページ分割: limit ごとに nextCursor を返し、最後のページは null。不正なカーソルは 400', async () => {
    const context = await withEquipment();
    await threeEntries(context);

    const first = await list(context, '?limit=2');
    const second = await list(context, `?limit=2&cursor=${first.nextCursor ?? ''}`);
    const invalid = await send(context, 'GET', '/manual-entries?cursor=bad');

    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(invalid.status).toBe(400);
  });

  it('修正すると、観測値も修正後の内容になり、評価を更新し、変更履歴に前後を残す', async () => {
    const context = await withEquipment();
    const { entry } = await createEntry(
      context,
      entryBody({ items: { operationStepCount: 12 }, observedAt: OBSERVED_AT }),
    );

    const response = await send(
      context,
      'PUT',
      `/manual-entries/${entry.entryId}`,
      entryBody({
        observedAt: '2026-10-09T01:30:00.000Z',
        items: { operationMinutes: 8 },
        note: '訂正',
      }),
    );

    expect(response.status).toBe(200);
    const saved = ManualEntrySaveResponseSchema.parse(await response.json());
    expect(saved.entry).toMatchObject({
      entryId: entry.entryId,
      enteredBy: 'test-user',
      note: '訂正',
      createdAt: entry.createdAt,
    });
    const observations = await context.container.repositories.observations.findForEvaluation(
      [ROBOT_ID],
      new Date('2026-10-01T00:00:00Z'),
      TEST_NOW,
    );
    expect(observations.map((item) => item.itemKey)).toEqual(['operationMinutes']);
    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?operation=UPDATE')).json(),
    );
    expect(audit.items).toHaveLength(1);
    expect(audit.items[0]).toMatchObject({
      targetType: 'manual-entry',
      targetId: entry.entryId,
      actor: 'test-user',
    });
    expect(audit.items[0]?.before).toMatchObject({ items: { operationStepCount: 12 } });
    expect(audit.items[0]?.after).toMatchObject({ items: { operationMinutes: 8 } });
  });

  it('満足度の修正も、9観点が揃った状態を保つ（一部の観点だけにする修正は 400。元の入力は変わらない）', async () => {
    const context = await withEquipment();
    const { third } = await threeEntries(context);
    const partial = satisfactionItemsExcept('satisfaction.safety');
    const path = `/manual-entries/${third.entry.entryId}`;
    const body = entryBody({
      equipmentId: FACILITY_ID,
      category: 'SATISFACTION',
      observedAt: '2026-10-09T02:30:00.000Z',
    });

    const rejected = await send(context, 'PUT', path, { ...body, items: partial });
    const accepted = await send(context, 'PUT', path, {
      ...body,
      items: satisfactionItems({ 'satisfaction.safety': 5 }),
    });

    expect(rejected.status).toBe(400);
    expect((await errorOf(rejected)).fields?.map((item) => item.name)).toEqual([
      'items.satisfaction.safety',
    ]);
    expect(accepted.status).toBe(200);
    const [stored] = (await list(context, '?category=SATISFACTION')).items;
    expect(stored?.items['satisfaction.safety']).toBe(5);
  });

  it('既存の、一部の観点だけの満足度の入力は、そのまま残る。修正するときは、9観点を揃える', async () => {
    const context = await withEquipment();
    const legacy = {
      entryId: 'legacy-partial',
      equipmentId: FACILITY_ID,
      category: 'SATISFACTION' as const,
      observedAt: '2026-10-09T02:30:00.000Z',
      items: { 'satisfaction.safety': 3 },
      enteredBy: toUserId('test-user'),
      createdAt: '2026-10-09T02:31:00.000Z',
      updatedAt: '2026-10-09T02:31:00.000Z',
      isDeleted: false,
    };
    await context.container.repositories.manualEntries.save(legacy);

    const listed = await list(context, '?category=SATISFACTION');
    const partialEdit = await send(
      context,
      'PUT',
      '/manual-entries/legacy-partial',
      entryBody({
        equipmentId: FACILITY_ID,
        category: 'SATISFACTION',
        observedAt: legacy.observedAt,
        items: { 'satisfaction.safety': 4 },
      }),
    );

    expect(listed.items.map((item) => item.entryId)).toEqual(['legacy-partial']);
    expect(partialEdit.status).toBe(400);
  });

  it('同じ内容のまま修正しても、自分自身とは競合しない。他の入力と重なる修正は 409', async () => {
    const context = await withEquipment();
    const first = await createEntry(context, entryBody({ items: { operationMinutes: 5 } }));
    await createEntry(
      context,
      entryBody({ observedAt: '2026-10-09T01:00:00.000Z', items: { operationMinutes: 7 } }),
    );

    const same = await send(
      context,
      'PUT',
      `/manual-entries/${first.entry.entryId}`,
      entryBody({ items: { operationMinutes: 6 } }),
    );
    const overlapping = await send(
      context,
      'PUT',
      `/manual-entries/${first.entry.entryId}`,
      entryBody({ observedAt: '2026-10-09T01:00:00.000Z', items: { operationMinutes: 6 } }),
    );

    expect(same.status).toBe(200);
    expect(overlapping.status).toBe(409);
    expect((await errorOf(overlapping)).fields?.map((item) => item.name)).toContain(
      'items.operationMinutes',
    );
  });

  it('修正の入力が不正なら 400。存在しない・削除済みの入力の修正・削除は 404', async () => {
    const context = await withEquipment();
    const { entry } = await createEntry(context);
    await send(context, 'DELETE', `/manual-entries/${entry.entryId}`);

    const invalid = await send(
      context,
      'PUT',
      `/manual-entries/${entry.entryId}`,
      entryBody({ items: {} }),
    );
    const updateDeleted = await send(
      context,
      'PUT',
      `/manual-entries/${entry.entryId}`,
      entryBody(),
    );
    const deleteTwice = await send(context, 'DELETE', `/manual-entries/${entry.entryId}`);
    const missing = await send(context, 'DELETE', '/manual-entries/none');

    // 削除済みは、検証より先に、存在を確認する
    expect(invalid.status).toBe(404);
    expect(updateDeleted.status).toBe(404);
    expect(deleteTwice.status).toBe(404);
    expect(missing.status).toBe(404);
  });

  it('修正の入力が不正なら（存在する入力の場合）400、設備が存在しなければ 404', async () => {
    const context = await withEquipment();
    const { entry } = await createEntry(context);

    const invalid = await send(
      context,
      'PUT',
      `/manual-entries/${entry.entryId}`,
      entryBody({ items: { operationMinutes: -5 } }),
    );
    const noEquipment = await send(
      context,
      'PUT',
      `/manual-entries/${entry.entryId}`,
      entryBody({ equipmentId: 'NOPE-1' as never }),
    );

    expect(invalid.status).toBe(400);
    expect(noEquipment.status).toBe(404);
  });

  it('削除すると、観測値も集計から外れ、評価を更新し、変更履歴に削除前の内容を残す', async () => {
    const context = await withEquipment();
    const { entry } = await createEntry(
      context,
      entryBody({ items: { operationStepCount: 12, operationMinutes: 35 } }),
    );

    const response = await send(context, 'DELETE', `/manual-entries/${entry.entryId}`);

    // 保存・修正と同じ形（評価の状態・関連観点のステータス）を返す。entry は、削除済みの入力
    expect(response.status).toBe(200);
    const body = ManualEntrySaveResponseSchema.parse(await response.json());
    expect(body.entry).toMatchObject({ entryId: entry.entryId, isDeleted: true });
    expect(body.evaluation).toBe('DONE');
    expect(body.viewpointStatuses).toContainEqual(
      expect.objectContaining({ viewpointId: 'operability', status: 'UNKNOWN' }),
    );
    const observations = await context.container.repositories.observations.findForEvaluation(
      [ROBOT_ID],
      new Date('2026-10-01T00:00:00Z'),
      TEST_NOW,
    );
    expect(observations).toEqual([]);
    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?operation=DELETE')).json(),
    );
    expect(audit.items[0]?.before).toMatchObject({ entryId: entry.entryId });
    expect(audit.items[0]?.after).toBeUndefined();
    const dashboard = (await (await send(context, 'GET', '/dashboard')).json()) as {
      viewpoints: { viewpointId: string; status: string }[];
    };
    expect(dashboard.viewpoints.find((item) => item.viewpointId === 'operability')?.status).toBe(
      'UNKNOWN',
    );
  });
});
