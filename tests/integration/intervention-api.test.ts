/**
 * 介入記録の API の結合テスト（Hono アプリを `app.request` で呼び出す。UC-25・UC-26。FR-10。ADR-0036）。
 * 記録・修正・削除（論理）・一覧・集計・権限・閲覧範囲・検証・通知との整合・変更履歴。データは合成データ。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import { NotificationIdSchema, toUserId } from '@smart-farm/shared/schemas/common';
import {
  InterventionListResponseSchema,
  InterventionSummaryResponseSchema,
  InterventionViewSchema,
} from '@smart-farm/shared/schemas/intervention-api';
import type { Notification } from '@smart-farm/shared/schemas/notification';
import {
  FACILITY_2_ID,
  FACILITY_ID,
  ROBOT_2_ID,
  ROBOT_ID,
  SENSOR_ID,
  secondHouseSet,
} from '../support/builders.ts';
import { send } from '../support/send.ts';
import {
  addUserAndLogin,
  errorOf,
  markPasswordChanged,
  THREE_ROLES_JSON,
  withEquipment,
  type TestContext,
} from '../support/test-context.ts';

const interventionBody = (overrides: Record<string, unknown> = {}) => ({
  equipmentId: ROBOT_ID,
  startedAt: '2026-10-09T01:00:00.000Z',
  endedAt: '2026-10-09T02:00:00.000Z',
  kind: 'UNPLANNED',
  workType: 'FAILURE_RECOVERY',
  workerCount: 2,
  ...overrides,
});

async function addNotification(
  context: TestContext,
  id: string,
  overrides: Partial<Notification> = {},
): Promise<void> {
  await context.container.repositories.notifications.add({
    notificationId: NotificationIdSchema.parse(id),
    kind: 'STATUS_CHANGE',
    viewpointId: 'safety',
    equipmentId: ROBOT_ID,
    facilityId: FACILITY_ID,
    status: 'ERROR',
    message: `通知 ${id}`,
    createdAt: '2026-10-09T00:30:00.000Z',
    dedupKey: `key-${id}`,
    deliveries: [],
    ...overrides,
  });
}

async function record(context: TestContext, overrides: Record<string, unknown> = {}) {
  const response = await send(context, 'POST', '/interventions', interventionBody(overrides));
  expect(response.status).toBe(201);
  return InterventionViewSchema.parse(await response.json());
}

async function list(context: TestContext, query = '', token?: string) {
  const response = await send(context, 'GET', `/interventions${query}`, undefined, token);
  expect(response.status).toBe(200);
  return InterventionListResponseSchema.parse(await response.json());
}

async function summary(context: TestContext, query = '', token?: string) {
  const response = await send(context, 'GET', `/interventions/summary${query}`, undefined, token);
  expect(response.status).toBe(200);
  return InterventionSummaryResponseSchema.parse(await response.json());
}

describe('介入記録の記録・修正・削除（POST・PUT・DELETE /interventions）', () => {
  it('記録すると、201 で記録を返す。記録者は、応答に含めない', async () => {
    const context = await withEquipment();

    const response = await send(context, 'POST', '/interventions', interventionBody());

    expect(response.status).toBe(201);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      equipmentId: ROBOT_ID,
      kind: 'UNPLANNED',
      workType: 'FAILURE_RECOVERY',
      workerCount: 2,
      isDeleted: false,
    });
    expect(body).not.toHaveProperty('recordedBy');
    expect(typeof body.interventionId).toBe('string');
  });

  it('開始・終了の日時は、ミリ秒つきの標準の形にそろえて保存する', async () => {
    const context = await withEquipment();

    const created = await record(
      context,
      interventionBody({ startedAt: '2026-10-09T01:00:00Z', endedAt: '2026-10-09T02:00:00Z' }),
    );

    expect(created.startedAt).toBe('2026-10-09T01:00:00.000Z');
    expect(created.endedAt).toBe('2026-10-09T02:00:00.000Z');
  });

  it('修正すると、内容を置き換える（関連する通知の解除を含む）。記録者・作成日時は変わらない', async () => {
    const context = await withEquipment();
    await addNotification(context, 'n-1');
    const created = await record(context, { notificationId: 'n-1' });
    expect(created.notificationId).toBe('n-1');

    const response = await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ workerCount: 3, note: '修正' }),
    );

    expect(response.status).toBe(200);
    const updated = InterventionViewSchema.parse(await response.json());
    expect(updated).toMatchObject({ workerCount: 3, note: '修正', createdAt: created.createdAt });
    expect(updated.notificationId).toBeUndefined();
    // 通知に紐づく介入は、解除で、なくなる
    expect((await list(context, '?notificationId=n-1')).items).toEqual([]);
  });

  it('通知なしで記録した介入は、修正で、あとから通知に紐づけられる（通知の設備と同じ設備のとき）。別の設備の通知は 400', async () => {
    const context = await withEquipment();
    await addNotification(context, 'n-1');
    const created = await record(context);

    const mismatch = await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ notificationId: 'n-1', equipmentId: SENSOR_ID }),
    );
    const linked = await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ notificationId: 'n-1' }),
    );

    expect(mismatch.status).toBe(400);
    expect(linked.status).toBe(200);
    expect(InterventionViewSchema.parse(await linked.json()).notificationId).toBe('n-1');
    expect((await list(context, '?notificationId=n-1')).items.map((i) => i.interventionId)).toEqual(
      [created.interventionId],
    );
  });

  it('関連する通知は、修正で、別の通知に付け替えられる', async () => {
    const context = await withEquipment();
    await addNotification(context, 'n-1');
    await addNotification(context, 'n-2');
    const created = await record(context, { notificationId: 'n-1' });

    await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ notificationId: 'n-2' }),
    );

    expect((await list(context, '?notificationId=n-1')).items).toEqual([]);
    expect((await list(context, '?notificationId=n-2')).items.map((i) => i.interventionId)).toEqual(
      [created.interventionId],
    );
  });

  it('削除は、論理削除。一覧・集計・通知別の取得に含めず、再度の修正・削除は 404', async () => {
    const context = await withEquipment();
    await addNotification(context, 'n-1');
    const created = await record(context, { notificationId: 'n-1' });

    const response = await send(context, 'DELETE', `/interventions/${created.interventionId}`);

    expect(response.status).toBe(200);
    expect(InterventionViewSchema.parse(await response.json()).isDeleted).toBe(true);
    expect((await list(context)).items).toEqual([]);
    expect((await list(context, '?notificationId=n-1')).items).toEqual([]);
    expect((await summary(context)).total.count).toBe(0);
    expect((await send(context, 'DELETE', `/interventions/${created.interventionId}`)).status).toBe(
      404,
    );
    expect(
      (await send(context, 'PUT', `/interventions/${created.interventionId}`, interventionBody()))
        .status,
    ).toBe(404);
    // データは残る（論理削除）
    const stored = await context.container.repositories.interventions.get(created.interventionId);
    expect(stored?.isDeleted).toBe(true);
  });

  it('存在しない記録の修正・削除は 404', async () => {
    const context = await withEquipment();

    expect((await send(context, 'PUT', '/interventions/none', interventionBody())).status).toBe(
      404,
    );
    expect((await send(context, 'DELETE', '/interventions/none')).status).toBe(404);
  });
});

describe('入力の検証（400。項目ごとのエラー）', () => {
  it.each([
    ['必須の項目がない', { equipmentId: undefined }, 'equipmentId'],
    ['種別が定義にない', { kind: 'OTHER_KIND' }, 'kind'],
    ['作業人数が 0', { workerCount: 0 }, 'workerCount'],
    ['作業人数が小数', { workerCount: 1.5 }, 'workerCount'],
    ['作業人数が上限（100）を超える', { workerCount: 101 }, 'workerCount'],
    ['待ち時間が負', { waitMinutes: -1 }, 'waitMinutes'],
    ['日時が ISO 8601 でない', { startedAt: 'yesterday' }, 'startedAt'],
    [
      '開始が終了より後',
      { startedAt: '2026-10-09T02:00:00.000Z', endedAt: '2026-10-09T01:00:00.000Z' },
      'endedAt',
    ],
    ['終了が未来', { endedAt: '2026-10-09T04:00:00.000Z' }, 'endedAt'],
    ['開始が未来', { startedAt: '2026-10-09T04:00:00.000Z' }, 'startedAt'],
    ['待ち時間が経過時間（60 分）を超える', { waitMinutes: 61 }, 'waitMinutes'],
    ['作業内容が種別に合わない', { workType: 'INSPECTION' }, 'workType'],
  ])('%s', async (_name, overrides, field) => {
    const context = await withEquipment();

    const response = await send(context, 'POST', '/interventions', interventionBody(overrides));

    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.fields?.map((item) => item.name)).toContain(field);
    expect((await list(context)).items).toEqual([]);
  });

  it('修正でも、同じ検証をする（保存済みの記録は変わらない）', async () => {
    const context = await withEquipment();
    const created = await record(context);

    const response = await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ workerCount: 0 }),
    );

    expect(response.status).toBe(400);
    expect((await list(context)).items[0]?.workerCount).toBe(2);
  });

  it('待ち時間が経過時間と同じ・作業人数が 100 は、受け付ける', async () => {
    const context = await withEquipment();

    const created = await record(context, { waitMinutes: 60, workerCount: 100 });

    expect(created).toMatchObject({ waitMinutes: 60, workerCount: 100 });
  });

  it('存在しない設備（登録されていない設備）への記録は 404', async () => {
    const context = await withEquipment();

    const response = await send(
      context,
      'POST',
      '/interventions',
      interventionBody({ equipmentId: 'NOPE-1' }),
    );

    expect(response.status).toBe(404);
  });
});

describe('関連する通知との整合', () => {
  it('通知の設備と同じ設備なら、記録できる', async () => {
    const context = await withEquipment();
    await addNotification(context, 'n-1');

    const created = await record(context, { notificationId: 'n-1' });

    expect(created.notificationId).toBe('n-1');
  });

  it('通知がなければ 404', async () => {
    const context = await withEquipment();

    const response = await send(
      context,
      'POST',
      '/interventions',
      interventionBody({ notificationId: 'missing' }),
    );

    expect(response.status).toBe(404);
  });

  it('設備が通知の設備と違えば 400（記録・修正とも）', async () => {
    const context = await withEquipment();
    await addNotification(context, 'n-1');
    const created = await record(context);

    const post = await send(
      context,
      'POST',
      '/interventions',
      interventionBody({ equipmentId: SENSOR_ID, notificationId: 'n-1' }),
    );
    const put = await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ equipmentId: SENSOR_ID, notificationId: 'n-1' }),
    );

    for (const response of [post, put]) {
      expect(response.status).toBe(400);
      const error = await errorOf(response);
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.fields?.map((item) => item.name)).toEqual(['equipmentId']);
    }
  });

  it('対象の設備を 1 つに決められない通知（複数の設備にまたがる取り込みの失敗など）には、紐づけられない（400。記録・修正とも）。通知なしの記録は、できる', async () => {
    const context = await withEquipment();
    await addNotification(context, 'n-multi', {
      kind: 'INGESTION_FAILURE',
      viewpointId: undefined as never,
      equipmentId: undefined as never,
      facilityId: undefined as never,
      sourceId: 'robot',
      failedEquipmentIds: [ROBOT_ID, SENSOR_ID],
      failedEquipmentCount: 2,
    });
    const created = await record(context);

    const post = await send(
      context,
      'POST',
      '/interventions',
      interventionBody({ notificationId: 'n-multi' }),
    );
    const put = await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ notificationId: 'n-multi' }),
    );

    for (const response of [post, put]) {
      expect(response.status).toBe(400);
      const error = await errorOf(response);
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.fields?.map((item) => item.name)).toEqual(['notificationId']);
    }
    expect((await list(context)).items).toHaveLength(1);
  });
});

describe('変更履歴（記録・修正・削除。GET /audit-logs?targetType=intervention）', () => {
  it('記録・修正・削除を、対象の種類 intervention で、変更者・変更前後つきで残す', async () => {
    const context = await withEquipment();
    const created = await record(context, { note: '最初' });
    await send(
      context,
      'PUT',
      `/interventions/${created.interventionId}`,
      interventionBody({ note: '修正後' }),
    );
    await send(context, 'DELETE', `/interventions/${created.interventionId}`);

    const response = await send(
      context,
      'GET',
      `/audit-logs?targetType=intervention&targetId=${created.interventionId}&direction=asc`,
    );

    expect(response.status).toBe(200);
    const logs = AuditLogListResponseSchema.parse(await response.json()).items;
    expect(logs.map((entry) => entry.operation)).toEqual(['CREATE', 'UPDATE', 'DELETE']);
    expect(logs.every((entry) => entry.targetType === 'intervention')).toBe(true);
    expect(logs.every((entry) => entry.actor === 'test-user')).toBe(true);
    expect(logs[0]).toMatchObject({ after: { note: '最初', recordedBy: 'test-user' } });
    expect(logs[1]).toMatchObject({
      before: { note: '最初' },
      after: { note: '修正後' },
    });
    expect(logs[2]).toMatchObject({ before: { note: '修正後' } });
  });

  it('検証で拒否した記録は、履歴に残さない', async () => {
    const context = await withEquipment();
    await send(context, 'POST', '/interventions', interventionBody({ workerCount: 0 }));

    const response = await send(context, 'GET', '/audit-logs?targetType=intervention');

    expect(AuditLogListResponseSchema.parse(await response.json()).items).toEqual([]);
  });
});

describe('一覧（GET /interventions）', () => {
  async function seeded() {
    const context = await withEquipment();
    await addNotification(context, 'n-1');
    const first = await record(context, {
      startedAt: '2026-10-09T00:00:00.000Z',
      endedAt: '2026-10-09T00:30:00.000Z',
      kind: 'PLANNED',
      workType: 'INSPECTION',
      equipmentId: SENSOR_ID,
    });
    const second = await record(context, { notificationId: 'n-1' });
    const third = await record(context, {
      startedAt: '2026-10-09T02:00:00.000Z',
      endedAt: '2026-10-09T02:30:00.000Z',
      workType: 'ADJUSTMENT',
      equipmentId: FACILITY_ID,
    });
    return { context, first, second, third };
  }

  it('開始日時の新しい順で返し、記録者は含めない', async () => {
    const { context, first, second, third } = await seeded();

    const body = await list(context);

    expect(body.items.map((item) => item.interventionId)).toEqual([
      third.interventionId,
      second.interventionId,
      first.interventionId,
    ]);
    expect(body.nextCursor).toBeNull();
    expect(JSON.stringify(body)).not.toContain('recordedBy');
  });

  it.each([
    ['設備（ロボット）', `?equipmentId=${ROBOT_ID}`, [1]],
    // ハウスを指定すると、配下のロボット・センサーの記録も含める
    ['設備（ハウス。配下も含める）', `?equipmentId=${FACILITY_ID}`, [2, 1, 0]],
    ['種別', '?kind=PLANNED', [0]],
    ['作業内容', '?workType=ADJUSTMENT', [2]],
    ['通知あり', '?hasNotification=true', [1]],
    ['通知なし', '?hasNotification=false', [2, 0]],
    ['通知（notificationId）', '?notificationId=n-1', [1]],
    ['期間（開始）', '?from=2026-10-09T01:00:00.000Z', [2, 1]],
    ['期間（終了）', '?to=2026-10-09T00:30:00.000Z', [0]],
  ])('絞り込み: %s', async (_name, query, expectedIndexes) => {
    const { context, first, second, third } = await seeded();
    const all = [first, second, third];

    const body = await list(context, query);

    expect(body.items.map((item) => item.interventionId)).toEqual(
      expectedIndexes.map((index) => all[index]?.interventionId),
    );
  });

  it('ページ送り: 件数ごとに、重複・抜けなく読める', async () => {
    const { context, first, second, third } = await seeded();

    const page1 = await list(context, '?limit=2');
    const page2 = await list(
      context,
      `?limit=2&cursor=${encodeURIComponent(page1.nextCursor ?? '')}`,
    );

    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    expect(page2.items.map((item) => item.interventionId)).toEqual([first.interventionId]);
    expect(page2.nextCursor).toBeNull();
    expect([...page1.items, ...page2.items].map((item) => item.interventionId)).toEqual([
      third.interventionId,
      second.interventionId,
      first.interventionId,
    ]);
  });

  it.each([
    ['種別が定義にない', '?kind=NOPE'],
    ['作業内容が定義にない', '?workType=NOPE'],
    ['通知の有無が true・false でない', '?hasNotification=yes'],
    ['期間が逆', '?from=2026-10-09T02:00:00.000Z&to=2026-10-09T01:00:00.000Z'],
    ['件数が範囲外', '?limit=0'],
  ])('不正なクエリは 400: %s', async (_name, query) => {
    const context = await withEquipment();

    const response = await send(context, 'GET', `/interventions${query}`);

    expect(response.status).toBe(400);
  });
});

describe('集計（GET /interventions/summary）', () => {
  /** 時計は 2026-10-09T03:00:00Z（日本時間 12:00）。 */
  async function seeded() {
    const context = await withEquipment();
    await addNotification(context, 'n-early', { createdAt: '2026-10-09T00:30:00.000Z' });
    await addNotification(context, 'n-late', { createdAt: '2026-10-09T02:45:00.000Z' });
    // A: 60 分・2 人・待ち 10 分・通知（作成の 30 分後に着手）
    await record(context, { waitMinutes: 10, notificationId: 'n-early' });
    // B: 30 分・1 人・待ち時間は不明・通知なし
    await record(context, {
      equipmentId: SENSOR_ID,
      kind: 'PLANNED',
      workType: 'INSPECTION',
      workerCount: 1,
      startedAt: '2026-10-09T00:00:00.000Z',
      endedAt: '2026-10-09T00:30:00.000Z',
    });
    // C: 30 分・1 人・待ち 0 分・通知（着手が、通知の作成より前）
    await record(context, {
      workType: 'ADJUSTMENT',
      workerCount: 1,
      waitMinutes: 0,
      notificationId: 'n-late',
      startedAt: '2026-10-09T02:00:00.000Z',
      endedAt: '2026-10-09T02:30:00.000Z',
    });
    // D: 8 日前（7 日の範囲の外。30 日には入る）
    await record(context, {
      kind: 'PLANNED',
      workType: 'CLEANING',
      workerCount: 1,
      startedAt: '2026-10-01T01:00:00.000Z',
      endedAt: '2026-10-01T02:00:00.000Z',
    });
    return context;
  }

  it('回数・経過時間・人時を、記録から集計する（24 時間。1 時間ごとの推移）', async () => {
    const context = await seeded();

    const body = await summary(context, '?period=1');

    expect(body.period).toMatchObject({ days: 1, bucket: 'HOUR' });
    expect(body.total.count).toBe(3);
    expect(body.total.elapsedMinutes).toEqual({ total: 120, average: 40 });
    // 人時 = 作業人数 × 経過時間: (2 × 60 + 1 × 30 + 1 × 30) / 60
    expect(body.total.workerHours).toBe(3);
  });

  it('作業時間は、待ち時間のある記録だけを対象にし、対象の件数を示す（未入力は「不明」で、混ぜない）', async () => {
    const context = await seeded();

    const { total } = await summary(context, '?period=1');

    // A: 60 − 10 = 50、C: 30 − 0 = 30。B は待ち時間が未入力のため、対象外
    expect(total.workMinutes).toEqual({ total: 80, average: 40, targetCount: 2 });
  });

  it('検知から着手までの時間は、通知つきの記録だけ。負の値は除き、除いた件数を示す', async () => {
    const context = await seeded();

    const { total } = await summary(context, '?period=1');

    // A: 通知の作成 00:30 → 開始 01:00 = 30 分。C: 通知の作成 02:45 → 開始 02:00 は負の値で除く
    expect(total.detectionToStart).toEqual({
      total: 30,
      average: 30,
      targetCount: 1,
      excludedCount: 1,
    });
  });

  it('対象の記録がないときの平均は null（0 にしない）', async () => {
    const context = await withEquipment();

    const body = await summary(context, '?period=1');

    expect(body.total.count).toBe(0);
    expect(body.total.elapsedMinutes).toEqual({ total: 0, average: null });
    expect(body.total.workMinutes).toEqual({ total: 0, average: null, targetCount: 0 });
    expect(body.total.detectionToStart.average).toBeNull();
    expect(body.byKind).toEqual([]);
  });

  it('種別・作業内容・設備別の内訳を返す', async () => {
    const context = await seeded();

    const body = await summary(context, '?period=1');

    expect(body.byKind.map((row) => [row.kind, row.count])).toEqual([
      ['UNPLANNED', 2],
      ['PLANNED', 1],
    ]);
    expect(body.byWorkType.map((row) => [row.workType, row.count])).toEqual([
      ['FAILURE_RECOVERY', 1],
      ['ADJUSTMENT', 1],
      ['INSPECTION', 1],
    ]);
    expect(body.byEquipment.map((row) => [row.equipmentId, row.count])).toEqual([
      [ROBOT_ID, 2],
      [SENSOR_ID, 1],
    ]);
    expect(body.byKind[0]?.workerHours).toBe(2.5);
  });

  it('24 時間の推移は 1 時間ごと（24 区間。記録のない区間も含める）。開始日時の区間に数える', async () => {
    const context = await seeded();

    const { trend } = await summary(context, '?period=1');

    expect(trend).toHaveLength(24);
    const counts = Object.fromEntries(trend.map((point) => [point.startsAt, point.count]));
    expect(counts['2026-10-09T00:00:00.000Z']).toBe(1);
    expect(counts['2026-10-09T01:00:00.000Z']).toBe(1);
    expect(counts['2026-10-09T02:00:00.000Z']).toBe(1);
    expect(counts['2026-10-09T03:00:00.000Z']).toBe(0);
    expect(trend.reduce((sum, point) => sum + point.count, 0)).toBe(3);
  });

  it('7 日以上は、日ごと（日本時間の暦日）。期間の外の記録は、含めない', async () => {
    const context = await seeded();

    const week = await summary(context, '?period=7');
    const month = await summary(context, '?period=30');

    expect(week.period.bucket).toBe('DAY');
    expect(week.trend).toHaveLength(7);
    expect(week.total.count).toBe(3);
    // 日本時間の 10/09 0 時 = 10/08 15:00Z が、最後の区間の開始
    expect(week.trend.at(-1)).toMatchObject({ startsAt: '2026-10-08T15:00:00.000Z', count: 3 });
    expect(month.trend).toHaveLength(30);
    expect(month.total.count).toBe(4);
  });

  it('期間の既定は 30 日。選択肢にない期間は 400', async () => {
    const context = await seeded();

    expect((await summary(context)).period.days).toBe(30);
    expect((await send(context, 'GET', '/interventions/summary?period=14')).status).toBe(400);
  });

  it('絞り込み（設備・種別・作業内容・通知の有無）の範囲を集計する', async () => {
    const context = await seeded();

    expect((await summary(context, `?period=30&equipmentId=${SENSOR_ID}`)).total.count).toBe(1);
    expect((await summary(context, `?period=30&equipmentId=${FACILITY_ID}`)).total.count).toBe(4);
    expect((await summary(context, '?period=30&kind=PLANNED')).total.count).toBe(2);
    expect((await summary(context, '?period=30&workType=CLEANING')).total.count).toBe(1);
    expect((await summary(context, '?period=30&hasNotification=true')).total.count).toBe(2);
  });

  it('判定（正常・注意・異常）は返さない', async () => {
    const context = await seeded();

    const text = JSON.stringify(await summary(context));

    expect(text).not.toMatch(/status|NORMAL|WARNING|ERROR/);
  });
});

describe('権限', () => {
  const rolesEnv = { ROLE_DEFINITIONS_JSON: THREE_ROLES_JSON, INITIAL_USER_ROLE: 'admin' };

  it('記録・修正・削除は manual-entry:write が要る（ない利用者は 403）。一覧・集計は、ログインしていれば読める', async () => {
    const context = await withEquipment({ env: rolesEnv });
    const created = await record(context);
    const viewer = await addUserAndLogin(context, { userId: 'viewer-1', role: 'viewer' });
    await markPasswordChanged(context, 'viewer-1');

    for (const [method, path, body] of [
      ['POST', '/interventions', interventionBody()],
      ['PUT', `/interventions/${created.interventionId}`, interventionBody()],
      ['DELETE', `/interventions/${created.interventionId}`, undefined],
    ] as const) {
      expect((await send(context, method, path, body, viewer)).status).toBe(403);
    }
    expect(
      await context.container.repositories.interventions.get(created.interventionId),
    ).toMatchObject({ isDeleted: false, workerCount: 2 });
    // 閲覧者は全設備を閲覧する権限もないため、読める記録は、割り当てた設備の分だけ（ここでは、なし）
    expect((await list(context, '', viewer)).items).toEqual([]);
    expect((await send(context, 'GET', '/interventions/summary', undefined, viewer)).status).toBe(
      200,
    );
  });

  it('未ログインは 401', async () => {
    const context = await withEquipment();

    const response = await context.app.request('/api/v1/interventions');

    expect(response.status).toBe(401);
  });
});

describe('閲覧範囲（割り当てたハウスと配下の設備だけ。範囲外は存在しないものとして扱う）', () => {
  async function setup() {
    const context = await withEquipment();
    for (const equipment of secondHouseSet()) {
      await context.container.repositories.equipment.save(equipment);
    }
    const assigned = await addUserAndLogin(context, { userId: 'assigned', role: 'general' });
    const nobody = await addUserAndLogin(context, { userId: 'nobody', role: 'general' });
    await markPasswordChanged(context, 'assigned');
    await markPasswordChanged(context, 'nobody');
    await context.container.repositories.facilityAccess.save({
      facilityId: FACILITY_ID,
      userIds: [toUserId('assigned')],
    });
    await addNotification(context, 'n-in');
    await addNotification(context, 'n-out', {
      equipmentId: ROBOT_2_ID,
      facilityId: FACILITY_2_ID,
    });
    const inside = await record(context, { notificationId: 'n-in' });
    const outside = await record(context, { equipmentId: ROBOT_2_ID, notificationId: 'n-out' });
    return { context, assigned, nobody, inside, outside };
  }

  it('一覧・集計は、範囲内の設備の記録だけ（割り当てがなければ、何も返さない）。管理者は全設備', async () => {
    const { context, assigned, nobody, inside } = await setup();

    expect((await list(context)).items).toHaveLength(2);
    expect((await list(context, '', assigned)).items.map((item) => item.interventionId)).toEqual([
      inside.interventionId,
    ]);
    expect((await list(context, '', nobody)).items).toEqual([]);
    expect((await summary(context, '', assigned)).total.count).toBe(1);
    expect(
      (await summary(context, '', assigned)).byEquipment.map((row) => row.equipmentId),
    ).toEqual([ROBOT_ID]);
    expect((await summary(context, '', nobody)).total.count).toBe(0);
  });

  it('範囲外の設備・通知の指定は 404（一覧の絞り込み・記録）', async () => {
    const { context, assigned } = await setup();

    expect(
      (await send(context, 'GET', `/interventions?equipmentId=${ROBOT_2_ID}`, undefined, assigned))
        .status,
    ).toBe(404);
    expect(
      (
        await send(
          context,
          'GET',
          `/interventions/summary?equipmentId=${FACILITY_2_ID}`,
          undefined,
          assigned,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await send(
          context,
          'POST',
          '/interventions',
          interventionBody({ equipmentId: ROBOT_2_ID }),
          assigned,
        )
      ).status,
    ).toBe(404);
    // 範囲外の通知は、存在しないもの（設備は範囲内でも）
    expect(
      (
        await send(
          context,
          'POST',
          '/interventions',
          interventionBody({ notificationId: 'n-out' }),
          assigned,
        )
      ).status,
    ).toBe(404);
  });

  it('範囲外の記録の修正・削除・範囲外の設備への付け替えは 404。記録は変わらない', async () => {
    const { context, assigned, inside, outside } = await setup();

    expect(
      (
        await send(
          context,
          'PUT',
          `/interventions/${outside.interventionId}`,
          interventionBody({ equipmentId: ROBOT_2_ID }),
          assigned,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await send(
          context,
          'DELETE',
          `/interventions/${outside.interventionId}`,
          undefined,
          assigned,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await send(
          context,
          'PUT',
          `/interventions/${inside.interventionId}`,
          interventionBody({ equipmentId: ROBOT_2_ID }),
          assigned,
        )
      ).status,
    ).toBe(404);
    expect(
      (await context.container.repositories.interventions.get(outside.interventionId))?.isDeleted,
    ).toBe(false);
    expect(
      (await context.container.repositories.interventions.get(inside.interventionId))?.equipmentId,
    ).toBe(ROBOT_ID);
  });

  it('範囲内の記録は、他の人が記録したものも、修正・削除できる', async () => {
    const { context, assigned, inside } = await setup();

    const put = await send(
      context,
      'PUT',
      `/interventions/${inside.interventionId}`,
      interventionBody({ workerCount: 4, notificationId: 'n-in' }),
      assigned,
    );
    const del = await send(
      context,
      'DELETE',
      `/interventions/${inside.interventionId}`,
      undefined,
      assigned,
    );

    expect(put.status).toBe(200);
    expect(del.status).toBe(200);
    // 記録者は、元の記録者のまま（変更履歴の変更者は、修正した人）
    const stored = await context.container.repositories.interventions.get(inside.interventionId);
    expect(stored?.recordedBy).toBe('test-user');
  });

  it('取り込みの失敗などの、ハウスに属さない通知は、範囲が限られた利用者には存在しないもの（404）', async () => {
    const { context, assigned } = await setup();
    await addNotification(context, 'n-multi', {
      kind: 'INGESTION_FAILURE',
      equipmentId: undefined as never,
      facilityId: undefined as never,
    });

    const response = await send(
      context,
      'POST',
      '/interventions',
      interventionBody({ notificationId: 'n-multi' }),
      assigned,
    );

    expect(response.status).toBe(404);
  });

  it('割り当てたハウスを equipmentId に指定すると、配下の設備の記録だけが含まれる（一覧・集計）', async () => {
    const { context, assigned, inside } = await setup();
    const sensor = await record(context, { equipmentId: SENSOR_ID });

    const body = await list(context, `?equipmentId=${FACILITY_ID}`, assigned);
    const total = await summary(context, `?equipmentId=${FACILITY_ID}`, assigned);

    expect(body.items.map((item) => item.interventionId).sort()).toEqual(
      [inside.interventionId, sensor.interventionId].sort(),
    );
    expect(total.total.count).toBe(2);
    expect(total.byEquipment.map((row) => row.equipmentId).sort()).toEqual([ROBOT_ID, SENSOR_ID]);
  });

  it('割り当てのないハウスを equipmentId に指定すると 404（一覧・集計）', async () => {
    const { context, assigned } = await setup();

    for (const path of ['/interventions', '/interventions/summary']) {
      const response = await send(
        context,
        'GET',
        `${path}?equipmentId=${FACILITY_2_ID}`,
        undefined,
        assigned,
      );
      expect(response.status).toBe(404);
    }
  });

  it('割り当てたハウスの配下でも、論理削除した記録は、ハウスを指定した一覧・集計に含まれない', async () => {
    const { context, assigned, inside } = await setup();
    const removed = await record(context, { equipmentId: SENSOR_ID });
    await send(context, 'DELETE', `/interventions/${removed.interventionId}`);

    const body = await list(context, `?equipmentId=${FACILITY_ID}`, assigned);
    const total = await summary(context, `?equipmentId=${FACILITY_ID}`, assigned);

    expect(body.items.map((item) => item.interventionId)).toEqual([inside.interventionId]);
    expect(total.total.count).toBe(1);
  });
});
