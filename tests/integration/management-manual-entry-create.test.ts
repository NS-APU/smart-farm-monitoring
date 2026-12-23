/**
 * 手動入力の登録の結合テスト（Hono アプリを `app.request` で呼び出す。UC-06、07）。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import {
  ManualEntryListResponseSchema,
  ManualEntrySaveResponseSchema,
  type ManualEntryInput,
} from '@smart-farm/shared/schemas/manual-entry';
import { NotificationListResponseSchema } from '@smart-farm/shared/schemas/notification';
import { SATISFACTION_TARGET_VIEWPOINT_IDS } from '@smart-farm/shared/constants/viewpoints';
import { FACILITY_ID, ROBOT_ID, SENSOR_ID } from '../support/builders.ts';
import { send } from '../support/send.ts';
import {
  OBSERVED_AT,
  entryBody,
  satisfactionItems,
  satisfactionItemsExcept,
  createEntry,
} from '../support/manual-entry-fixtures.ts';
import { errorOf, TEST_NOW, withEquipment } from '../support/test-context.ts';

describe('手動入力の登録（UC-06、UC-07。POST /manual-entries）', () => {
  it('正しい入力を保存し、入力者・取得元（手動入力）・評価後の関連観点のステータスを返す', async () => {
    const context = await withEquipment();

    const saved = await createEntry(context, entryBody({ note: '現場で確認した' }));

    expect(saved.entry).toMatchObject({
      equipmentId: ROBOT_ID,
      category: 'OPERABILITY',
      enteredBy: 'test-user',
      note: '現場で確認した',
      isDeleted: false,
    });
    const observations = await context.container.repositories.observations.findForEvaluation(
      [ROBOT_ID],
      new Date('2026-10-01T00:00:00Z'),
      TEST_NOW,
    );
    expect(observations).toHaveLength(3);
    expect(observations.every((item) => item.source === 'MANUAL')).toBe(true);
    expect(observations.every((item) => item.manualEntryId === saved.entry.entryId)).toBe(true);
    expect(observations.every((item) => item.enteredBy === 'test-user')).toBe(true);
    expect(saved.viewpointStatuses.map((item) => item.viewpointId)).toContain('operability');
    expect(
      saved.viewpointStatuses.find((item) => item.viewpointId === 'operability'),
    ).toMatchObject({ name: '操作性', status: 'NORMAL' });
  });

  it('登録の変更履歴に、操作・対象・入力者と、登録後の内容を記録する（登録前は持たない）', async () => {
    const context = await withEquipment();
    const saved = await createEntry(context, entryBody({ note: '履歴の確認' }));

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?operation=CREATE')).json(),
    );

    expect(audit.items).toHaveLength(1);
    expect(audit.items[0]).toMatchObject({
      targetType: 'manual-entry',
      targetId: saved.entry.entryId,
      actor: 'test-user',
      after: { entryId: saved.entry.entryId, equipmentId: ROBOT_ID, note: '履歴の確認' },
    });
    expect(audit.items[0]?.before).toBeUndefined();
  });

  it('注意・異常になる値を保存すると、通知を作成し、ステータスに反映する（UC-10）', async () => {
    const context = await withEquipment();

    const saved = await createEntry(
      context,
      entryBody({
        items: { operationStepCount: 12, operationMinutes: 35, operationErrorCount: 2 },
      }),
    );

    expect(saved.viewpointStatuses.find((item) => item.viewpointId === 'operability')?.status).toBe(
      'ERROR',
    );
    const notifications = NotificationListResponseSchema.parse(
      await (await send(context, 'GET', '/notifications')).json(),
    );
    // 操作性の異常と、データ活用度合い（入口の取得が少ない）の通知が作られる
    expect(notifications.items.find((item) => item.viewpointId === 'operability')).toMatchObject({
      kind: 'STATUS_CHANGE',
      status: 'ERROR',
      readState: 'UNREAD',
    });
  });

  it('ハウスへの入力（満足度）は、ハウスの観点のステータスを返す', async () => {
    const context = await withEquipment();

    const saved = await createEntry(
      context,
      entryBody({
        equipmentId: FACILITY_ID,
        category: 'SATISFACTION',
        items: satisfactionItems({ 'satisfaction.harvestAccuracy': 5 }),
      }),
    );

    expect(saved.viewpointStatuses.map((item) => item.viewpointId)).toEqual([
      'dataUtilization',
      'satisfaction',
    ]);
  });

  it('満足度の保存後に返す、関連観点のステータスは、満足度の既定の期間（30 日）で評価した値', async () => {
    const context = await withEquipment();

    // 20 日前の入力（7 日の期間の外。30 日の期間の中）
    const saved = await createEntry(
      context,
      entryBody({
        equipmentId: FACILITY_ID,
        category: 'SATISFACTION',
        observedAt: '2026-09-19T02:00:00.000Z',
        items: Object.fromEntries(
          SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId) => [
            `satisfaction.${viewpointId}`,
            5,
          ]),
        ),
      }),
    );

    expect(
      saved.viewpointStatuses.find((item) => item.viewpointId === 'satisfaction'),
    ).toMatchObject({ name: '満足度', status: 'NORMAL' });
  });

  it.each([
    ['計測日時が未入力（形式が不正）', { observedAt: 'not-a-date' }, 400, 'observedAt'],
    [
      '未来の計測日時（許容の 5 分を超える）',
      { observedAt: '2026-10-09T03:06:00.000Z' },
      400,
      'observedAt',
    ],
    ['カテゴリが存在しない', { category: 'UNKNOWN' }, 400, 'category'],
    [
      '1 果実あたりの収穫時間が、手動入力の上限（1800 秒）を超える',
      { category: 'HARVEST', items: { harvestSecondsPerFruit: 1800.1 } },
      400,
      'items.harvestSecondsPerFruit',
    ],
    ['項目が空', { items: {} }, 400, 'items'],
    [
      'カテゴリに属さない項目',
      { items: { temperatureCelsius: 20 } },
      400,
      'items.temperatureCelsius',
    ],
    [
      '整数でない値（操作ステップ数 1.5）',
      { items: { operationStepCount: 1.5 } },
      400,
      'items.operationStepCount',
    ],
    [
      '範囲外の値（操作時間 -1）',
      { items: { operationMinutes: -1 } },
      400,
      'items.operationMinutes',
    ],
    ['数値でない値', { items: { operationMinutes: '5' } }, 400, 'items.operationMinutes'],
    ['備考が長すぎる', { note: 'あ'.repeat(2001) }, 400, 'note'],
  ] as const)(
    '不正な入力（%s）は、項目ごとのエラーで拒否する',
    async (_name, override, status, field) => {
      const context = await withEquipment();

      const response = await send(context, 'POST', '/manual-entries', {
        ...entryBody(),
        ...override,
      });

      expect(response.status).toBe(status);
      const error = await errorOf(response);
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.fields?.map((item) => item.name)).toContain(field);
    },
  );

  it.each([
    ['計測日時ちょうど現在 + 5分（許容の境界）', '2026-10-09T03:05:00.000Z', 201],
    ['現在の時刻', '2026-10-09T03:00:00.000Z', 201],
  ])('計測日時の境界値: %s', async (_name, observedAt, status) => {
    const context = await withEquipment();

    const response = await send(context, 'POST', '/manual-entries', entryBody({ observedAt }));

    expect(response.status).toBe(status);
  });

  it('自動取り込みの項目（稼働情報の 4 項目・収穫数・1 果実あたりの収穫時間）を、手動で入力して保存できる。手動入力として保持し、境界値（1800 秒）も保存できる', async () => {
    const context = await withEquipment();

    const operation = await createEntry(
      context,
      entryBody({
        category: 'OPERATION',
        items: {
          operatingHours: 5.5,
          standbyHours: 1,
          harvestOperatingHours: 4,
          travelStoppedHours: 0,
        },
      }),
    );
    const harvest = await createEntry(
      context,
      entryBody({
        category: 'HARVEST',
        items: { harvestCount: 120, harvestSecondsPerFruit: 1800 },
      }),
    );

    expect(operation.entry.category).toBe('OPERATION');
    expect(harvest.entry.items).toEqual({ harvestCount: 120, harvestSecondsPerFruit: 1800 });
    const stored = (
      await context.container.repositories.observations.query(
        { equipmentIds: [ROBOT_ID] },
        { limit: 50 },
      )
    ).items;
    expect(
      stored
        .filter((item) => item.source === 'MANUAL')
        .map((item) => item.itemKey)
        .sort(),
    ).toEqual([
      'harvestCount',
      'harvestOperatingHours',
      'harvestSecondsPerFruit',
      'operatingHours',
      'standbyHours',
      'travelStoppedHours',
    ]);
    expect(stored.every((item) => item.quality === 'VALID')).toBe(true);
  });

  describe('ステータスコード（文字列の項目）の手動入力（ステータスのカテゴリ）', () => {
    const statusBody = (code: unknown, overrides: Partial<ManualEntryInput> = {}) =>
      entryBody({
        category: 'STATUS',
        items: { statusCode: code } as ManualEntryInput['items'],
        ...overrides,
      });

    it('登録済みのコードを、手動で入力して保存できる。観測値は、文字列の値の手動入力として保持する', async () => {
      const context = await withEquipment();

      const saved = await createEntry(context, statusBody('RUNNING_ERROR'));

      expect(saved.entry).toMatchObject({
        category: 'STATUS',
        items: { statusCode: 'RUNNING_ERROR' },
      });
      const stored = (
        await context.container.repositories.observations.query(
          { equipmentIds: [ROBOT_ID] },
          { limit: 10 },
        )
      ).items;
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({
        itemKey: 'statusCode',
        value: 'RUNNING_ERROR',
        source: 'MANUAL',
        quality: 'VALID',
        category: 'STATUS',
      });
    });

    it('登録のないコードは、項目のエラーで拒否する（何も保存しない）', async () => {
      const context = await withEquipment();

      const response = await send(context, 'POST', '/manual-entries', statusBody('NOT_REGISTERED'));

      expect(response.status).toBe(400);
      const error = await errorOf(response);
      expect(error.fields).toContainEqual({
        name: 'items.statusCode',
        message: 'ステータスコードは、登録済み（削除していない）のコードから選択してください。',
      });
      expect(
        (
          await context.container.repositories.observations.query(
            { equipmentIds: [ROBOT_ID] },
            { limit: 10 },
          )
        ).items,
      ).toHaveLength(0);
    });

    it('削除済みのコードは、入力できない（新規・修正とも）。数値・空の文字列も、拒否する', async () => {
      const context = await withEquipment();
      const saved = await createEntry(context, statusBody('STANDBY'));
      await send(context, 'DELETE', '/status-codes/STOPPED');

      const created = await send(context, 'POST', '/manual-entries', statusBody('STOPPED'));
      const updated = await send(
        context,
        'PUT',
        `/manual-entries/${saved.entry.entryId}`,
        statusBody('STOPPED'),
      );

      expect(created.status).toBe(400);
      expect(updated.status).toBe(400);
      for (const value of [5, '']) {
        const response = await send(context, 'POST', '/manual-entries', statusBody(value));
        expect(response.status).toBe(400);
        expect((await errorOf(response)).fields?.map((field) => field.name)).toContain(
          'items.statusCode',
        );
      }
    });

    it('修正で、別の登録済みのコードに変えられる。一覧・キーワード検索は、コードの文字列で引ける', async () => {
      const context = await withEquipment();
      const saved = await createEntry(context, statusBody('STANDBY'));

      const updated = await send(
        context,
        'PUT',
        `/manual-entries/${saved.entry.entryId}`,
        statusBody('LOW_BATTERY'),
      );

      expect(updated.status).toBe(200);
      const listed = ManualEntryListResponseSchema.parse(
        await (await send(context, 'GET', '/manual-entries?q=low_battery')).json(),
      );
      expect(listed.items.map((entry) => entry.items)).toEqual([{ statusCode: 'LOW_BATTERY' }]);
    });

    it('手動入力のコードは、評価に使われる（異常のコードを入力すると、ステータスの観点が「異常」になる）', async () => {
      const context = await withEquipment();

      const saved = await createEntry(context, statusBody('RUNNING_ERROR'));

      expect(saved.viewpointStatuses.length).toBeGreaterThan(0);
      expect(saved.viewpointStatuses.some((item) => item.status === 'ERROR')).toBe(true);
    });
  });

  it('満足度は 1〜5 の整数（境界値: 0 は不正、1 と 5 は正常、6 は不正）', async () => {
    const context = await withEquipment();
    const attempt = async (value: number) =>
      (
        await send(context, 'POST', '/manual-entries', {
          equipmentId: FACILITY_ID,
          category: 'SATISFACTION',
          observedAt: OBSERVED_AT,
          items: satisfactionItems({ 'satisfaction.harvestSpeed': value }),
        })
      ).status;

    expect(await attempt(0)).toBe(400);
    expect(await attempt(6)).toBe(400);
    expect(await attempt(1)).toBe(201);
    // 同じ設備・項目・計測日時の2回目は、競合
    expect(await attempt(5)).toBe(409);
  });

  it('満足度は、9観点が揃わないと保存できない（一部の観点だけの入力は 400。何も保存しない）', async () => {
    const context = await withEquipment();
    const partial = satisfactionItemsExcept('satisfaction.safety');

    const response = await send(
      context,
      'POST',
      '/manual-entries',
      entryBody({ equipmentId: FACILITY_ID, category: 'SATISFACTION', items: partial }),
    );

    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.fields?.map((item) => item.name)).toEqual(['items.satisfaction.safety']);
    const saved = await context.container.repositories.observations.findForEvaluation(
      [FACILITY_ID],
      new Date('2026-10-01T00:00:00Z'),
      TEST_NOW,
    );
    expect(saved).toHaveLength(0);
  });

  it('存在しない設備・削除済みの設備は 404', async () => {
    const context = await withEquipment();
    await send(context, 'DELETE', `/equipment/${SENSOR_ID}`);

    const missing = await send(
      context,
      'POST',
      '/manual-entries',
      entryBody({ equipmentId: 'NOPE-1' as never }),
    );
    const deleted = await send(
      context,
      'POST',
      '/manual-entries',
      entryBody({
        equipmentId: SENSOR_ID,
        category: 'ENVIRONMENT',
        items: { temperatureCelsius: 20 },
      }),
    );

    expect(missing.status).toBe(404);
    expect(deleted.status).toBe(404);
  });

  it('本文が JSON でない・必須項目がない場合は 400', async () => {
    const context = await withEquipment();

    const response = await send(context, 'POST', '/manual-entries', { category: 'OPERABILITY' });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields?.map((item) => item.name)).toContain('equipmentId');
  });

  it('保存・修正・削除のたびに、人手入力データ（生データ）を、農業情報基盤への連携キューに積む', async () => {
    const context = await withEquipment();
    const queued = async () =>
      (
        await context.container.repositories.federation.listDue(
          new Date('2027-01-01T00:00:00Z'),
          100,
        )
      )
        .filter((item) => item.targetRef.startsWith('manual-entry#'))
        .map((item) => item.payload as { observations: { itemKey: string; isDeleted: boolean }[] });

    const { entry } = await createEntry(context);
    const afterCreate = await queued();
    await send(
      context,
      'PUT',
      `/manual-entries/${entry.entryId}`,
      entryBody({ items: { operationMinutes: 9 } }),
    );
    await send(context, 'DELETE', `/manual-entries/${entry.entryId}`);
    const afterDelete = await queued();

    expect(afterCreate).toHaveLength(1);
    expect(afterCreate[0]?.observations).toHaveLength(3);
    expect(afterCreate[0]?.observations.every((item) => !item.isDeleted)).toBe(true);
    expect(afterDelete).toHaveLength(3);
    // 削除は、削除済みの観測値として送る
    expect(afterDelete[2]?.observations.every((item) => item.isDeleted)).toBe(true);
  });

  it('評価が失敗しても、入力の保存は成功する', async () => {
    const context = await withEquipment();
    context.container.evaluationService.evaluateAffected = () =>
      Promise.reject(new Error('評価の失敗'));

    const response = await send(context, 'POST', '/manual-entries', entryBody());

    expect(response.status).toBe(201);
    expect(ManualEntrySaveResponseSchema.parse(await response.json()).viewpointStatuses).toEqual(
      [],
    );
  });
});
