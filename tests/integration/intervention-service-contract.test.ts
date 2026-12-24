/**
 * 介入記録のサービス（記録・修正・削除・一覧・集計）を、実装ごと（メモリ・ファイル永続化・DynamoDB）の Repository で動かす契約テスト。
 * API の結合テスト（intervention-api.test.ts）は、メモリ上で振る舞いを細かく確かめる。ここでは、ローカルと AWS（DynamoDB Local）の
 * 両方で、同じ結果になること（通知の付け替え・解除、論理削除、閲覧範囲、集計）を確かめる。データは合成データ。
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { AppError } from '@smart-farm/shared/errors';
import { NotificationIdSchema, toUserId } from '@smart-farm/shared/schemas/common';
import type { InterventionInput } from '@smart-farm/shared/schemas/intervention';
import type { Notification } from '@smart-farm/shared/schemas/notification';
import type { EquipmentScope } from '../../src/backend/application/access/facility-scope.ts';
import { createAuditService } from '../../src/backend/application/audit/audit-service.ts';
import { createFederationItemPreparer } from '../../src/backend/application/federation/federation-service.ts';
import { createInterventionService } from '../../src/backend/application/intervention/intervention-service.ts';
import { NULL_LOGGER } from '../../src/backend/application/ports/logger-port.ts';
import type { Repositories } from '../../src/backend/application/ports/repositories.ts';
import { createControllableClock } from '../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../src/backend/infrastructure/local/local-repositories.ts';
import {
  equipmentSet,
  FACILITY_ID,
  ROBOT_ID,
  SENSOR_ID,
  secondHouseSet,
  ROBOT_2_ID,
} from '../support/builders.ts';
import {
  createDynamoRepositoriesForTest,
  dropDynamoTestTables,
} from '../support/dynamodb-test-database.ts';
import { TEST_NOW } from '../support/test-constants.ts';

const FACTORIES: readonly { readonly name: string; readonly create: () => Repositories }[] = [
  { name: 'メモリ', create: () => createLocalRepositories().repositories },
  {
    name: 'ファイル永続化',
    create: () =>
      createLocalRepositories({
        filePath: join(mkdtempSync(join(tmpdir(), 'smart-farm-intv-svc-')), 'store.json'),
        flushDelayMs: 0,
      }).repositories,
  },
  { name: 'DynamoDB', create: () => createDynamoRepositoriesForTest() },
];

afterAll(dropDynamoTestTables);

const ACTOR = toUserId('user-1');

function input(overrides: Partial<InterventionInput> = {}): InterventionInput {
  return {
    equipmentId: ROBOT_ID,
    startedAt: '2026-10-09T01:00:00.000Z',
    endedAt: '2026-10-09T02:00:00.000Z',
    kind: 'UNPLANNED',
    workType: 'FAILURE_RECOVERY',
    workerCount: 2,
    ...overrides,
  };
}

function notification(id: string, overrides: Partial<Notification> = {}): Notification {
  return {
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
  };
}

async function setup(create: () => Repositories) {
  const repositories = create();
  for (const equipment of [...equipmentSet(), ...secondHouseSet()]) {
    await repositories.equipment.save(equipment);
  }
  const clock = createControllableClock(TEST_NOW);
  const ids = createSequentialIdGenerator('intv');
  const audit = createAuditService({
    auditLogs: repositories.auditLogs,
    users: repositories.users,
    clock,
    ids: createSequentialIdGenerator('audit'),
    logger: NULL_LOGGER,
  });
  const service = createInterventionService({
    repositories,
    audit,
    federationItems: createFederationItemPreparer({
      equipment: repositories.equipment,
      clock,
      ids: createSequentialIdGenerator('fed'),
    }),
    clock,
    ids,
  });
  return { repositories, service, audit };
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) {
      return error.code;
    }
    throw error;
  }
  return 'OK';
}

/** ハウス 1（HOUSE-T1。配下のロボット・センサー）だけを閲覧できる範囲。 */
const HOUSE_1_SCOPE: EquipmentScope = {
  kind: 'limited',
  facilityIds: new Set([FACILITY_ID]),
  equipmentIds: new Set([FACILITY_ID, ROBOT_ID, SENSOR_ID]),
};

describe.each(FACTORIES)('介入記録のサービス（$name の Repository）', ({ create }) => {
  it('記録すると、一覧・通知別の取得・集計に現れる。記録者は応答に含めず、変更履歴に残す', async () => {
    const { repositories, service, audit } = await setup(create);
    await repositories.notifications.add(notification('n-1'));

    const created = await service.create(
      input({ notificationId: NotificationIdSchema.parse('n-1'), waitMinutes: 10 }),
      ACTOR,
    );

    expect(created).not.toHaveProperty('recordedBy');
    const listed = await service.list({ limit: 10 });
    expect(listed.items.map((item) => item.interventionId)).toEqual([created.interventionId]);
    const linked = await service.list({
      limit: 10,
      notificationId: NotificationIdSchema.parse('n-1'),
    });
    expect(linked.items.map((item) => item.interventionId)).toEqual([created.interventionId]);
    const summary = await service.summary({ periodDays: 1 });
    expect(summary.total.count).toBe(1);
    expect(summary.total.workMinutes).toEqual({ total: 50, average: 50, targetCount: 1 });
    expect(summary.total.detectionToStart).toMatchObject({ average: 30, targetCount: 1 });
    expect(summary.total.workerHours).toBe(2);
    const logs = await audit.list({ targetType: 'intervention', limit: 10 });
    expect(logs.items.map((entry) => [entry.operation, entry.actor])).toEqual([['CREATE', ACTOR]]);
  });

  it('修正で、通知を付け替え・解除できる。通知別の取得が、食い違わない', async () => {
    const { repositories, service } = await setup(create);
    await repositories.notifications.add(notification('n-1'));
    await repositories.notifications.add(notification('n-2'));
    const n1 = NotificationIdSchema.parse('n-1');
    const n2 = NotificationIdSchema.parse('n-2');
    const created = await service.create(input({ notificationId: n1 }), ACTOR);
    const idsOf = async (id: typeof n1) =>
      (await service.list({ limit: 10, notificationId: id })).items.map((i) => i.interventionId);

    await service.update(created.interventionId, input({ notificationId: n2 }), ACTOR);
    expect(await idsOf(n1)).toEqual([]);
    expect(await idsOf(n2)).toEqual([created.interventionId]);

    await service.update(created.interventionId, input(), ACTOR);
    expect(await idsOf(n2)).toEqual([]);
    expect((await service.list({ limit: 10, hasNotification: false })).items).toHaveLength(1);
  });

  it('論理削除すると、一覧・通知別・集計から外れ、記録は残る。再度の修正・削除は NOT_FOUND', async () => {
    const { repositories, service } = await setup(create);
    await repositories.notifications.add(notification('n-1'));
    const n1 = NotificationIdSchema.parse('n-1');
    const created = await service.create(input({ notificationId: n1 }), ACTOR);

    const deleted = await service.delete(created.interventionId, ACTOR);

    expect(deleted.isDeleted).toBe(true);
    expect((await service.list({ limit: 10 })).items).toEqual([]);
    expect((await service.list({ limit: 10, notificationId: n1 })).items).toEqual([]);
    expect((await service.summary({ periodDays: 1 })).total.count).toBe(0);
    expect((await repositories.interventions.get(created.interventionId))?.isDeleted).toBe(true);
    expect(await codeOf(service.delete(created.interventionId, ACTOR))).toBe('NOT_FOUND');
    expect(await codeOf(service.update(created.interventionId, input(), ACTOR))).toBe('NOT_FOUND');
  });

  it('登録・修正・削除のたびに、完全な最新の状態を、連携キューに積む（記録者・メモは含めない。待ち時間を不明に戻すと、持たない）', async () => {
    const { repositories, service } = await setup(create);
    const queued = async () =>
      (await repositories.federation.listDue(new Date('2100-01-01T00:00:00Z'), 100))
        .filter((item) => item.targetType === 'INTERVENTION')
        .sort((left, right) => left.federationItemId.localeCompare(right.federationItemId));

    const created = await service.create(
      input({ waitMinutes: 10, note: 'dummy-note-text' }),
      ACTOR,
    );
    await service.update(created.interventionId, input({ workerCount: 3 }), ACTOR);
    await service.delete(created.interventionId, ACTOR);

    const items = await queued();
    expect(items.map((item) => item.targetRef)).toEqual(
      Array.from({ length: 3 }, () => `intervention#${created.interventionId}`),
    );
    expect(items.map((item) => item.status)).toEqual(['PENDING', 'PENDING', 'PENDING']);
    expect(items[0]?.payload).toMatchObject({ workerCount: 2, waitMinutes: 10, isDeleted: false });
    expect(items[1]?.payload).toMatchObject({ workerCount: 3, isDeleted: false });
    expect(items[1]?.payload).not.toHaveProperty('waitMinutes');
    expect(items[2]?.payload).toMatchObject({ isDeleted: true });
    expect(JSON.stringify(items.map((item) => item.payload))).not.toContain('dummy-note-text');
    expect(JSON.stringify(items.map((item) => item.payload))).not.toContain('user-1');
    expect(await repositories.federation.countByStatus()).toMatchObject({ PENDING: 3 });
  });

  it('通知との整合: 通知がない・範囲外は NOT_FOUND、設備が違う・設備を決められない通知は VALIDATION_ERROR', async () => {
    const { repositories, service } = await setup(create);
    await repositories.notifications.add(notification('n-1'));
    await repositories.notifications.add(
      notification('n-2', { equipmentId: ROBOT_2_ID, facilityId: FACILITY_ID }),
    );
    // 取り込みの失敗の通知（設備・ハウスを持たない。複数の設備にまたがりうる）
    await repositories.notifications.add({
      notificationId: NotificationIdSchema.parse('n-multi'),
      kind: 'INGESTION_FAILURE',
      sourceId: 'robot',
      failedEquipmentIds: [ROBOT_ID, SENSOR_ID],
      failedEquipmentCount: 2,
      message: '取り込みに失敗しました',
      createdAt: '2026-10-09T00:30:00.000Z',
      dedupKey: 'key-n-multi',
      deliveries: [],
    });
    const withNotification = (id: string, equipmentId = ROBOT_ID) =>
      input({ equipmentId, notificationId: NotificationIdSchema.parse(id) });

    expect(await codeOf(service.create(withNotification('missing'), ACTOR))).toBe('NOT_FOUND');
    expect(await codeOf(service.create(withNotification('n-1', SENSOR_ID), ACTOR))).toBe(
      'VALIDATION_ERROR',
    );
    expect(await codeOf(service.create(withNotification('n-multi'), ACTOR))).toBe(
      'VALIDATION_ERROR',
    );
    // 範囲が限られた利用者には、ハウスに属さない通知は、存在しない
    expect(await codeOf(service.create(withNotification('n-multi'), ACTOR, HOUSE_1_SCOPE))).toBe(
      'NOT_FOUND',
    );
    expect(await codeOf(service.create(withNotification('n-1'), ACTOR, HOUSE_1_SCOPE))).toBe('OK');
    expect((await service.list({ limit: 10 })).items).toHaveLength(1);
  });

  it('閲覧範囲: 一覧・集計は範囲内の設備の記録だけ。範囲外の設備の指定・記録の修正・削除は NOT_FOUND', async () => {
    const { service } = await setup(create);
    const inside = await service.create(input(), ACTOR);
    const outside = await service.create(input({ equipmentId: ROBOT_2_ID }), ACTOR);

    expect(
      (await service.list({ limit: 10, scope: HOUSE_1_SCOPE })).items.map((i) => i.interventionId),
    ).toEqual([inside.interventionId]);
    expect((await service.list({ limit: 10 })).items).toHaveLength(2);
    expect((await service.summary({ periodDays: 1, scope: HOUSE_1_SCOPE })).total.count).toBe(1);
    expect(
      await codeOf(service.list({ limit: 10, scope: HOUSE_1_SCOPE, equipmentId: ROBOT_2_ID })),
    ).toBe('NOT_FOUND');
    expect(await codeOf(service.delete(outside.interventionId, ACTOR, HOUSE_1_SCOPE))).toBe(
      'NOT_FOUND',
    );
    expect(
      await codeOf(service.update(outside.interventionId, input(), ACTOR, HOUSE_1_SCOPE)),
    ).toBe('NOT_FOUND');
    expect(
      await codeOf(
        service.update(
          inside.interventionId,
          input({ equipmentId: ROBOT_2_ID }),
          ACTOR,
          HOUSE_1_SCOPE,
        ),
      ),
    ).toBe('NOT_FOUND');
  });

  it('ハウスを指定すると、配下の設備の記録を含める。削除中の設備の記録は、含めない', async () => {
    const { repositories, service } = await setup(create);
    await service.create(input(), ACTOR);
    await service.create(input({ equipmentId: SENSOR_ID }), ACTOR);
    await service.create(input({ equipmentId: ROBOT_2_ID }), ACTOR);

    expect((await service.list({ limit: 10, equipmentId: FACILITY_ID })).items).toHaveLength(2);
    expect((await service.summary({ periodDays: 1, equipmentId: FACILITY_ID })).total.count).toBe(
      2,
    );

    const robot2 = await repositories.equipment.get(ROBOT_2_ID);
    if (robot2 === undefined) {
      throw new Error('テストの前提');
    }
    await repositories.equipment.save({ ...robot2, isDeleted: true });
    expect((await service.list({ limit: 10 })).items).toHaveLength(2);
    expect((await service.summary({ periodDays: 1 })).total.count).toBe(2);
  });

  it('集計: 待ち時間の不明は作業時間に混ぜず、検知から着手までの負の値は除いて件数を示す', async () => {
    const { repositories, service } = await setup(create);
    await repositories.notifications.add(notification('n-early'));
    await repositories.notifications.add(
      notification('n-late', { createdAt: '2026-10-09T02:45:00.000Z' }),
    );
    await service.create(
      input({ waitMinutes: 10, notificationId: NotificationIdSchema.parse('n-early') }),
      ACTOR,
    );
    await service.create(
      input({
        workerCount: 1,
        startedAt: '2026-10-09T00:00:00.000Z',
        endedAt: '2026-10-09T00:30:00.000Z',
      }),
      ACTOR,
    );
    await service.create(
      input({
        workerCount: 1,
        waitMinutes: 0,
        startedAt: '2026-10-09T02:00:00.000Z',
        endedAt: '2026-10-09T02:30:00.000Z',
        notificationId: NotificationIdSchema.parse('n-late'),
      }),
      ACTOR,
    );

    const { total, trend } = await service.summary({ periodDays: 1 });

    expect(total.count).toBe(3);
    expect(total.workerHours).toBe(3);
    expect(total.workMinutes).toEqual({ total: 80, average: 40, targetCount: 2 });
    expect(total.detectionToStart).toEqual({
      total: 30,
      average: 30,
      targetCount: 1,
      excludedCount: 1,
    });
    expect(trend).toHaveLength(24);
    expect(trend.reduce((sum, point) => sum + point.count, 0)).toBe(3);
  });
});
