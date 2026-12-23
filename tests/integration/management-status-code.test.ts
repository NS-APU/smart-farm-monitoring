/**
 * ステータスコードの結合テスト（Hono アプリを `app.request` で呼び出す。UC-17）。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import { StatusCodeDefinitionSchema } from '@smart-farm/shared/schemas/status-code';
import { observation } from '../support/builders.ts';
import { send } from '../support/send.ts';
import { createTestContext, errorOf, withEquipment } from '../support/test-context.ts';

describe('ステータスコード（UC-17。POST・PUT・DELETE /status-codes）', () => {
  const NEW_CODE = {
    code: 'CHARGING',
    name: '充電中',
    category: 'NORMAL',
    description: '充電している',
  };

  it('登録・編集・削除（論理削除）ができ、コード値順の一覧に反映される', async () => {
    const context = await createTestContext();

    const created = await send(context, 'POST', '/status-codes', NEW_CODE);
    const updated = await send(context, 'PUT', '/status-codes/CHARGING', {
      name: '充電待ち',
      category: 'CAUTION',
    });
    const listed = (await (await send(context, 'GET', '/status-codes')).json()) as {
      items: { code: string; name: string }[];
    };
    const deleted = await send(context, 'DELETE', '/status-codes/CHARGING');
    const after = (await (await send(context, 'GET', '/status-codes')).json()) as {
      items: { code: string }[];
    };

    expect(created.status).toBe(201);
    expect(StatusCodeDefinitionSchema.parse(await created.json())).toMatchObject({
      code: 'CHARGING',
      description: '充電している',
    });
    expect(updated.status).toBe(200);
    expect(StatusCodeDefinitionSchema.parse(await updated.json()).description).toBeUndefined();
    expect(listed.items.map((item) => item.code)).toEqual([
      'CHARGING',
      'FALLEN',
      'HARVESTING',
      'HARVEST_ERROR',
      'LOW_BATTERY',
      'RUNNING',
      'RUNNING_ERROR',
      'STANDBY',
      'STOPPED',
    ]);
    expect(listed.items[0]?.name).toBe('充電待ち');
    expect(deleted.status).toBe(200);
    expect(after.items.some((item) => item.code === 'CHARGING')).toBe(false);
  });

  it.each([
    ['コード値が重複', { ...NEW_CODE, code: 'STANDBY' }, 409, 'code'],
    ['コード値が小文字', { ...NEW_CODE, code: 'charging' }, 400, 'code'],
    ['コード値が空', { ...NEW_CODE, code: '' }, 400, 'code'],
    ['名称が空', { ...NEW_CODE, name: ' ' }, 400, 'name'],
    ['名称が長すぎる', { ...NEW_CODE, name: 'あ'.repeat(101) }, 400, 'name'],
    ['カテゴリが不正（不明は選べない）', { ...NEW_CODE, category: 'UNKNOWN' }, 400, 'category'],
    ['説明が長すぎる', { ...NEW_CODE, description: 'あ'.repeat(501) }, 400, 'description'],
  ])('不正な登録（%s）は拒否する', async (_name, body, status, field) => {
    const context = await createTestContext();

    const response = await send(context, 'POST', '/status-codes', body);

    expect(response.status).toBe(status);
    expect((await errorOf(response)).fields?.map((item) => item.name)).toContain(field);
  });

  it('削除済みのコード値を登録し直すと、削除を取り消して、定義を更新する', async () => {
    const context = await createTestContext();
    await send(context, 'DELETE', '/status-codes/STOPPED');

    const response = await send(context, 'POST', '/status-codes', {
      code: 'STOPPED',
      name: '停止（再登録）',
      category: 'ERROR',
    });

    expect(response.status).toBe(201);
    const stored = await context.container.repositories.statusCodes.get('STOPPED');
    expect(stored).toMatchObject({ name: '停止（再登録）', category: 'ERROR', isDeleted: false });
  });

  it('存在しない・削除済みの編集・削除は 404。編集の入力が不正なら 400', async () => {
    const context = await createTestContext();
    await send(context, 'DELETE', '/status-codes/STOPPED');

    expect(
      (await send(context, 'PUT', '/status-codes/NONE', { name: 'x', category: 'NORMAL' })).status,
    ).toBe(404);
    expect(
      (await send(context, 'PUT', '/status-codes/STOPPED', { name: 'x', category: 'NORMAL' }))
        .status,
    ).toBe(404);
    expect((await send(context, 'DELETE', '/status-codes/STOPPED')).status).toBe(404);
    expect(
      (await send(context, 'PUT', '/status-codes/STANDBY', { name: '', category: 'NORMAL' }))
        .status,
    ).toBe(400);
  });

  it('カテゴリを変更すると、観点の判定に反映される（待機中: 正常 → 異常で、収穫速度の「現在」が異常）', async () => {
    const context = await withEquipment();
    await context.container.repositories.observations.saveMany([
      observation({ itemKey: 'statusCode', value: 'STANDBY' }),
      observation({ itemKey: 'harvestOperatingHours', value: 1 }),
      observation({ itemKey: 'travelStoppedHours', value: 0.02 }),
      observation({ itemKey: 'harvestCount', value: 100 }),
    ]);
    await context.container.evaluationService.evaluateAll('DEV');
    const statusOf = async () =>
      (
        (await (await send(context, 'GET', '/dashboard')).json()) as {
          viewpoints: { viewpointId: string; status: string }[];
        }
      ).viewpoints.find((item) => item.viewpointId === 'harvestSpeed')?.status;
    expect(await statusOf()).toBe('NORMAL');

    await send(context, 'PUT', '/status-codes/STANDBY', { name: '待機中', category: 'ERROR' });

    expect(await statusOf()).toBe('ERROR');
  });

  it('評価が失敗しても、定義の保存は成功する', async () => {
    const context = await createTestContext();
    context.container.evaluationService.evaluateAll = () => Promise.reject(new Error('評価の失敗'));

    expect((await send(context, 'POST', '/status-codes', NEW_CODE)).status).toBe(201);
  });

  it('登録・編集・削除は、変更履歴に、操作者・変更前後の定義を残す。入力が不正で保存しなかった操作は残さない', async () => {
    const context = await createTestContext();
    await send(context, 'POST', '/status-codes', NEW_CODE);
    context.clock.advance(60_000);
    await send(context, 'PUT', '/status-codes/CHARGING', { name: '充電待ち', category: 'CAUTION' });
    context.clock.advance(60_000);
    await send(context, 'DELETE', '/status-codes/CHARGING');
    await send(context, 'POST', '/status-codes', { ...NEW_CODE, code: 'STANDBY' });
    await send(context, 'DELETE', '/status-codes/NOT_DEFINED');

    const logs = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=status-code&direction=asc')).json(),
    );

    expect(logs.items.map((item) => [item.operation, item.targetId, item.actor])).toEqual([
      ['CREATE', 'CHARGING', 'test-user'],
      ['UPDATE', 'CHARGING', 'test-user'],
      ['DELETE', 'CHARGING', 'test-user'],
    ]);
    expect(logs.items[0]?.before).toBeUndefined();
    expect(logs.items[0]?.after).toMatchObject({ name: '充電中', category: 'NORMAL' });
    expect(logs.items[1]?.before).toMatchObject({ name: '充電中', category: 'NORMAL' });
    expect(logs.items[1]?.after).toMatchObject({ name: '充電待ち', category: 'CAUTION' });
    expect(logs.items[2]?.before).toMatchObject({ name: '充電待ち', isDeleted: false });
    expect(logs.items[2]?.after).toBeUndefined();
  });
});
