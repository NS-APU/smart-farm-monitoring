/**
 * 設備ごとの自動取り込みの有効・無効（ADR-0031）の結合テスト。
 * ロボット・センサーごとに持つ。省略は、有効。ハウスは持てない。設備の修正（PUT /equipment）で省略したときは、いまの設定のまま。
 * 変更履歴に残す。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import { EquipmentSchema } from '@smart-farm/shared/schemas/equipment';
import { createTestContext, errorOf, type TestContext } from '../support/test-context.ts';

function send(context: TestContext, method: string, path: string, body?: unknown) {
  return context.request(path, { method, ...(body === undefined ? {} : { body }) });
}

const HOUSE = { equipmentId: 'HOUSE-A1', equipmentType: 'FACILITY', name: 'ハウス' };

async function setup(): Promise<TestContext> {
  const context = await createTestContext();
  expect((await send(context, 'POST', '/equipment', HOUSE)).status).toBe(201);
  return context;
}

function child(equipmentType: 'ROBOT' | 'SENSOR', id: string, extra: Record<string, unknown> = {}) {
  return { equipmentId: id, equipmentType, name: id, facilityId: 'HOUSE-A1', ...extra };
}

describe('登録', () => {
  it.each([true, false])(
    '自動取り込み（%s）を指定して、ロボット・センサーを登録できる。応答に含まれる',
    async (enabled) => {
      const context = await setup();

      const robot = await send(
        context,
        'POST',
        '/equipment',
        child('ROBOT', 'ROBOT-A1', { autoIngestEnabled: enabled }),
      );

      expect(robot.status).toBe(201);
      expect(EquipmentSchema.parse(await robot.json()).autoIngestEnabled).toBe(enabled);
    },
  );

  it('省略すると、持たない（有効として扱う）', async () => {
    const context = await setup();

    const robot = await send(context, 'POST', '/equipment', child('ROBOT', 'ROBOT-A1'));

    expect(robot.status).toBe(201);
    expect(EquipmentSchema.parse(await robot.json()).autoIngestEnabled).toBeUndefined();
  });

  it('ハウスには、指定できない（400）', async () => {
    const context = await createTestContext();

    const response = await send(context, 'POST', '/equipment', {
      ...HOUSE,
      autoIngestEnabled: false,
    });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields?.map((item) => item.name)).toContain(
      'autoIngestEnabled',
    );
  });
});

describe('設備の修正（PUT /equipment/{id}）', () => {
  const update = (context: TestContext, extra: Record<string, unknown>) =>
    send(context, 'PUT', '/equipment/ROBOT-A1', { name: 'ロボット', ...extra });

  it('自動取り込みを省略すると、いまの設定のまま（既定には戻さない）', async () => {
    const context = await setup();
    await send(
      context,
      'POST',
      '/equipment',
      child('ROBOT', 'ROBOT-A1', { autoIngestEnabled: false }),
    );

    const response = await update(context, {});

    expect(response.status).toBe(200);
    expect(EquipmentSchema.parse(await response.json()).autoIngestEnabled).toBe(false);
  });

  it('指定すると、変更できる', async () => {
    const context = await setup();
    await send(
      context,
      'POST',
      '/equipment',
      child('ROBOT', 'ROBOT-A1', { autoIngestEnabled: false }),
    );

    const response = await update(context, { autoIngestEnabled: true });

    expect(EquipmentSchema.parse(await response.json()).autoIngestEnabled).toBe(true);
  });

  it('ハウスには、指定できない（400）', async () => {
    const context = await setup();

    const response = await send(context, 'PUT', '/equipment/HOUSE-A1', {
      name: 'ハウス',
      autoIngestEnabled: false,
    });

    expect(response.status).toBe(400);
  });
});

describe('変更履歴', () => {
  it('取り込みの設定の変更で、自動取り込みの前後の値を残す', async () => {
    const context = await setup();
    await send(context, 'POST', '/equipment', child('ROBOT', 'ROBOT-A1'));

    await send(context, 'PUT', '/ingestion/equipment/ROBOT-A1/settings', {
      autoIngestEnabled: false,
    });

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=equipment')).json(),
    );
    const updated = audit.items.find(
      (item) => item.targetId === 'ROBOT-A1' && item.operation === 'UPDATE',
    );
    expect(JSON.stringify(updated?.after)).toContain('"autoIngestEnabled":false');
  });
});
