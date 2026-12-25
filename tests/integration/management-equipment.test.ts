/**
 * 設備管理の結合テスト（Hono アプリを `app.request` で呼び出す。UC-12）。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import { EquipmentSchema } from '@smart-farm/shared/schemas/equipment';
import { observation, FACILITY_ID, ROBOT_ID, SENSOR_ID } from '../support/builders.ts';
import { send } from '../support/send.ts';
import { createTestContext, errorOf, withEquipment } from '../support/test-context.ts';

describe('設備管理（UC-12。POST・PUT・DELETE /equipment）', () => {
  const NEW_FACILITY = { equipmentId: 'HOUSE-N1', equipmentType: 'FACILITY', name: '新しいハウス' };

  it('ハウス・ロボット・センサーを登録し、階層で返す。変更履歴に残す', async () => {
    const context = await createTestContext();

    const facility = await send(context, 'POST', '/equipment', NEW_FACILITY);
    const robot = await send(context, 'POST', '/equipment', {
      equipmentId: 'ROBOT-N1',
      equipmentType: 'ROBOT',
      name: '新しいロボット',
      facilityId: 'HOUSE-N1',
      externalId: 'ROBOT-FILE-1',
    });
    const sensor = await send(context, 'POST', '/equipment', {
      equipmentId: 'SENSOR-N1',
      equipmentType: 'SENSOR',
      name: '新しいセンサー',
      facilityId: 'HOUSE-N1',
    });

    expect([facility.status, robot.status, sensor.status]).toEqual([201, 201, 201]);
    EquipmentSchema.parse(await robot.json());
    const tree = (await (await send(context, 'GET', '/equipment')).json()) as {
      facilities: { facility: { name: string }; children: { name: string }[] }[];
    };
    expect(tree.facilities).toHaveLength(1);
    expect(tree.facilities[0]?.children.map((child) => child.name)).toEqual([
      '新しいロボット',
      '新しいセンサー',
    ]);
    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=equipment')).json(),
    );
    expect(audit.items).toHaveLength(3);
  });

  it('登録の変更履歴に、操作・対象・変更者と、登録後の内容（登録前は持たない）を記録する', async () => {
    const context = await createTestContext();
    await send(context, 'POST', '/equipment', NEW_FACILITY);

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=equipment')).json(),
    );

    expect(audit.items).toHaveLength(1);
    expect(audit.items[0]).toMatchObject({
      operation: 'CREATE',
      targetType: 'equipment',
      targetId: 'HOUSE-N1',
      actor: 'test-user',
      after: { equipmentId: 'HOUSE-N1', equipmentType: 'FACILITY', name: '新しいハウス' },
    });
    expect(audit.items[0]?.after).toMatchObject({ isDeleted: false });
    expect(audit.items[0]?.before).toBeUndefined();
  });

  it.each([
    ['設備IDが重複', { ...NEW_FACILITY, equipmentId: 'HOUSE-T1' }, 409, 'equipmentId'],
    ['設備IDの形式が不正', { ...NEW_FACILITY, equipmentId: 'bad id!' }, 400, 'equipmentId'],
    ['名称が空', { ...NEW_FACILITY, name: '  ' }, 400, 'name'],
    ['名称が長すぎる', { ...NEW_FACILITY, name: 'あ'.repeat(201) }, 400, 'name'],
    [
      'ロボットに親のハウスがない',
      { equipmentId: 'R-1', equipmentType: 'ROBOT', name: 'ロボット' },
      400,
      'facilityId',
    ],
    ['ハウスに親がある', { ...NEW_FACILITY, facilityId: 'HOUSE-T1' }, 400, 'facilityId'],
    [
      '親のハウスが存在しない',
      { equipmentId: 'R-1', equipmentType: 'ROBOT', name: 'ロボット', facilityId: 'NONE-1' },
      400,
      'facilityId',
    ],
    [
      '親がハウスではない',
      { equipmentId: 'R-1', equipmentType: 'ROBOT', name: 'ロボット', facilityId: 'ROBOT-T1' },
      400,
      'facilityId',
    ],
    [
      'データ上の識別子が重複（同じ種別）',
      {
        equipmentId: 'R-2',
        equipmentType: 'ROBOT',
        name: 'ロボット',
        facilityId: 'HOUSE-T1',
        externalId: 'ROBOT-SAMPLE-01',
      },
      409,
      'externalId',
    ],
  ])('不正な登録（%s）は拒否する', async (_name, body, status, field) => {
    const context = await withEquipment();

    const response = await send(context, 'POST', '/equipment', body);

    expect(response.status).toBe(status);
    expect((await errorOf(response)).fields?.map((item) => item.name)).toContain(field);
  });

  it('削除済みの設備と同じ設備IDも、重複として拒否する。データ上の識別子は、別の種別なら重複しない', async () => {
    const context = await withEquipment();
    await send(context, 'DELETE', `/equipment/${SENSOR_ID}`);

    const duplicated = await send(context, 'POST', '/equipment', {
      equipmentId: SENSOR_ID,
      equipmentType: 'SENSOR',
      name: '再登録',
      facilityId: FACILITY_ID,
    });
    const otherType = await send(context, 'POST', '/equipment', {
      equipmentId: 'SENSOR-N9',
      equipmentType: 'SENSOR',
      name: '別種別',
      facilityId: FACILITY_ID,
      externalId: 'ROBOT-SAMPLE-01',
    });

    expect(duplicated.status).toBe(409);
    expect(otherType.status).toBe(201);
  });

  it('名称・データ上の識別子・親のハウスを変更できる。設備IDと種別は変更できない', async () => {
    const context = await withEquipment();
    await send(context, 'POST', '/equipment', NEW_FACILITY);

    const moved = await send(context, 'PUT', `/equipment/${ROBOT_ID}`, {
      name: '移したロボット',
      facilityId: 'HOUSE-N1',
      externalId: 'ROBOT-FILE-2',
    });
    const renamed = await send(context, 'PUT', `/equipment/${FACILITY_ID}`, { name: '新名称' });
    const keepsParent = await send(context, 'PUT', `/equipment/${SENSOR_ID}`, {
      name: 'センサー改',
    });

    expect(moved.status).toBe(200);
    expect(EquipmentSchema.parse(await moved.json())).toMatchObject({
      equipmentId: ROBOT_ID,
      equipmentType: 'ROBOT',
      facilityId: 'HOUSE-N1',
      externalId: 'ROBOT-FILE-2',
    });
    expect(renamed.status).toBe(200);
    const keptBody = EquipmentSchema.parse(await keepsParent.json());
    expect(keptBody).toMatchObject({
      name: 'センサー改',
      facilityId: FACILITY_ID,
    });
    expect(keptBody.externalId).toBeUndefined();
  });

  it('変更の変更履歴に、変更前・変更後の内容を記録する', async () => {
    const context = await withEquipment();
    await send(context, 'PUT', `/equipment/${ROBOT_ID}`, { name: '改名したロボット' });

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=equipment')).json(),
    );

    expect(audit.items).toHaveLength(1);
    expect(audit.items[0]).toMatchObject({
      operation: 'UPDATE',
      targetType: 'equipment',
      targetId: ROBOT_ID,
      actor: 'test-user',
      before: { equipmentId: ROBOT_ID, name: 'テストロボット', isDeleted: false },
      after: { equipmentId: ROBOT_ID, name: '改名したロボット', isDeleted: false },
    });
  });

  it.each([
    ['名称が空', `/equipment/${ROBOT_ID}`, { name: '' }, 400],
    ['ハウスに親を指定', `/equipment/${FACILITY_ID}`, { name: 'x', facilityId: 'HOUSE-T1' }, 400],
    ['親が存在しない', `/equipment/${ROBOT_ID}`, { name: 'x', facilityId: 'NONE-1' }, 400],
    [
      '自分自身と同じデータ上の識別子（重複しない）',
      `/equipment/${ROBOT_ID}`,
      { name: 'x', externalId: 'ROBOT-SAMPLE-01' },
      200,
    ],
    ['存在しない設備', '/equipment/NONE-1', { name: 'x' }, 404],
  ])('変更の検証（%s）', async (_name, path, body, status) => {
    const context = await withEquipment();

    const response = await send(context, 'PUT', path, body);

    expect(response.status).toBe(status);
  });

  it('他の設備と同じデータ上の識別子には変更できない', async () => {
    const context = await withEquipment();
    await send(context, 'POST', '/equipment', {
      equipmentId: 'R-2',
      equipmentType: 'ROBOT',
      name: 'ロボット2',
      facilityId: FACILITY_ID,
      externalId: 'ROBOT-FILE-9',
    });

    const response = await send(context, 'PUT', `/equipment/${ROBOT_ID}`, {
      name: 'x',
      externalId: 'ROBOT-FILE-9',
    });

    expect(response.status).toBe(409);
  });

  it('ロボットを削除すると（論理削除）、一覧から外れ、ハウスの評価の対象から外れる。データは残る', async () => {
    const context = await withEquipment();
    await context.container.repositories.observations.saveMany([
      observation({ itemKey: 'operationStepCount', value: 12 }),
    ]);
    await context.container.evaluationService.evaluateAll('DEV');

    const response = await send(context, 'DELETE', `/equipment/${ROBOT_ID}`);

    expect(response.status).toBe(200);
    const stored = await context.container.repositories.equipment.get(ROBOT_ID);
    expect(stored?.isDeleted).toBe(true);
    const tree = (await (await send(context, 'GET', '/equipment')).json()) as {
      facilities: { children: unknown[] }[];
    };
    expect(tree.facilities[0]?.children).toHaveLength(1);
    expect((await send(context, 'GET', `/dashboard?equipmentId=${ROBOT_ID}`)).status).toBe(404);
  });

  it('ハウスを削除すると、配下のロボット・センサーも削除する', async () => {
    const context = await withEquipment();

    const response = await send(context, 'DELETE', `/equipment/${FACILITY_ID}`);

    expect(response.status).toBe(200);
    expect(await (await send(context, 'GET', '/equipment')).json()).toEqual({ facilities: [] });
    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?operation=DELETE')).json(),
    );
    expect(audit.items).toHaveLength(3);
  });

  it('削除の変更履歴は、削除する設備ごとに、削除前の内容を記録する（削除後の内容は持たない）', async () => {
    const context = await withEquipment();
    await send(context, 'DELETE', `/equipment/${FACILITY_ID}`);

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?operation=DELETE&direction=asc')).json(),
    );

    expect(audit.items.map((item) => [item.targetType, item.targetId, item.actor])).toEqual([
      ['equipment', FACILITY_ID, 'test-user'],
      ['equipment', ROBOT_ID, 'test-user'],
      ['equipment', SENSOR_ID, 'test-user'],
    ]);
    expect(audit.items[0]?.before).toMatchObject({ equipmentId: FACILITY_ID, isDeleted: false });
    expect(audit.items[1]?.before).toMatchObject({ equipmentId: ROBOT_ID, isDeleted: false });
    expect(audit.items[2]?.before).toMatchObject({ equipmentId: SENSOR_ID, isDeleted: false });
    for (const item of audit.items) {
      expect(item.after).toBeUndefined();
    }
  });

  it('存在しない・削除済みの設備の削除は 404', async () => {
    const context = await withEquipment();
    await send(context, 'DELETE', `/equipment/${SENSOR_ID}`);

    expect((await send(context, 'DELETE', `/equipment/${SENSOR_ID}`)).status).toBe(404);
    expect((await send(context, 'DELETE', '/equipment/NONE-1')).status).toBe(404);
  });

  it('評価が失敗しても、設備の保存は成功する', async () => {
    const context = await createTestContext();
    context.container.evaluationService.evaluateAll = () => Promise.reject(new Error('評価の失敗'));

    expect((await send(context, 'POST', '/equipment', NEW_FACILITY)).status).toBe(201);
  });
});
