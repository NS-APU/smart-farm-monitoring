/**
 * 介入記録の DynamoDB 実装に固有の振る舞い（保存の形・全件の走査を使わないこと・同時の保存）のテスト。
 * 契約（振る舞いの共通部分）は、intervention-repository-contract.test.ts が、ローカルの実装と同じ内容で確かめる。
 */

import { afterAll, describe, expect, it, vi } from 'vitest';
import { NotificationIdSchema, toUserId } from '@smart-farm/shared/schemas/common';
import type { FederationItem } from '@smart-farm/shared/schemas/ingestion';
import type { Intervention } from '@smart-farm/shared/schemas/intervention';
import { createDynamoRepositories } from '../../src/backend/infrastructure/dynamodb/dynamodb-repositories.ts';
import { getItem, queryAll } from '../../src/backend/infrastructure/dynamodb/operations.ts';
import { ROBOT_ID } from '../support/builders.ts';
import {
  createDynamoTestDatabase,
  dropDynamoTestTables,
} from '../support/dynamodb-test-database.ts';

afterAll(dropDynamoTestTables);

const NOTIFICATION_A = NotificationIdSchema.parse('n-a');
const NOTIFICATION_B = NotificationIdSchema.parse('n-b');

function intervention(id: string, overrides: Partial<Intervention> = {}): Intervention {
  return {
    interventionId: id,
    equipmentId: ROBOT_ID,
    startedAt: '2026-10-09T01:00:00Z',
    endedAt: '2026-10-09T02:00:00Z',
    kind: 'UNPLANNED',
    workType: 'FAILURE_RECOVERY',
    workerCount: 1,
    recordedBy: toUserId('user-1'),
    createdAt: '2026-10-09T02:00:00.000Z',
    updatedAt: '2026-10-09T02:00:00.000Z',
    isDeleted: false,
    ...overrides,
  };
}

async function setup() {
  const database = createDynamoTestDatabase();
  await database.ready;
  const db = { client: database.client, tables: database.tables };
  return { db, repositories: createDynamoRepositories(db), client: database.client };
}

describe('介入記録の DynamoDB 実装', () => {
  it('Main テーブルに、記録（INTV）・ID のポインタ・通知別の参照を、開始日時（UTC・ミリ秒つきに正規化）のキーで持つ', async () => {
    const { db, repositories } = await setup();
    await repositories.interventions.save(intervention('i-1', { notificationId: NOTIFICATION_A }));

    const sortKey = '2026-10-09T01:00:00.000Z#i-1';
    expect((await queryAll(db, db.tables.main, 'INTV')).map((item) => item.sk)).toEqual([sortKey]);
    expect(await getItem(db, db.tables.main, { pk: 'INTVID#i-1', sk: 'P' })).toEqual({
      pk: 'INTVID#i-1',
      sk: 'P',
      nsk: sortKey,
      rnid: 'n-a',
    });
    expect(await getItem(db, db.tables.main, { pk: 'INTVN#n-a', sk: sortKey })).toEqual({
      pk: 'INTVN#n-a',
      sk: sortKey,
      iid: 'i-1',
    });
  });

  it('通知なしの記録・論理削除した記録は、通知別の参照を持たない。付け替えると、古い参照を消す', async () => {
    const { db, repositories } = await setup();
    const sortKey = '2026-10-09T01:00:00.000Z#i-1';
    await repositories.interventions.save(intervention('i-1'));
    expect(await queryAll(db, db.tables.main, 'INTVN#n-a')).toEqual([]);

    await repositories.interventions.save(intervention('i-1', { notificationId: NOTIFICATION_A }));
    await repositories.interventions.save(intervention('i-1', { notificationId: NOTIFICATION_B }));
    expect(await queryAll(db, db.tables.main, 'INTVN#n-a')).toEqual([]);
    expect((await queryAll(db, db.tables.main, 'INTVN#n-b')).map((item) => item.sk)).toEqual([
      sortKey,
    ]);

    await repositories.interventions.save(
      intervention('i-1', { notificationId: NOTIFICATION_B, isDeleted: true }),
    );
    expect(await queryAll(db, db.tables.main, 'INTVN#n-b')).toEqual([]);
    expect(await getItem(db, db.tables.main, { pk: 'INTVID#i-1', sk: 'P' })).not.toHaveProperty(
      'rnid',
    );
  });

  it('設備の削除は、記録・ポインタ・通知別の参照を、すべて消す', async () => {
    const { db, repositories } = await setup();
    await repositories.interventions.save(intervention('i-1', { notificationId: NOTIFICATION_A }));
    await repositories.interventions.save(
      intervention('i-2', { startedAt: '2026-10-09T03:00:00.000Z', isDeleted: true }),
    );

    await repositories.interventions.deleteByEquipment(ROBOT_ID);

    for (const pk of ['INTV', 'INTVN#n-a']) {
      expect(await queryAll(db, db.tables.main, pk)).toEqual([]);
    }
    for (const id of ['i-1', 'i-2']) {
      expect(await getItem(db, db.tables.main, { pk: `INTVID#${id}`, sk: 'P' })).toBeUndefined();
    }
  });

  it('全件の走査（Scan）を使わない（取得・保存・一覧・集計・通知別・設備の削除）', async () => {
    const { repositories, client } = await setup();
    const send = vi.spyOn(client, 'send');

    await repositories.interventions.save(intervention('i-1', { notificationId: NOTIFICATION_A }));
    await repositories.interventions.get('i-1');
    await repositories.interventions.list({ equipmentIds: [ROBOT_ID] }, { limit: 5 });
    await repositories.interventions.listAll({ from: new Date('2026-10-01T00:00:00.000Z') });
    await repositories.interventions.listByNotifications([NOTIFICATION_A]);
    await repositories.interventions.deleteByEquipment(ROBOT_ID);

    const commands = send.mock.calls.map(([command]) => (command as object).constructor.name);
    expect(commands.length).toBeGreaterThan(0);
    expect(commands).not.toContain('ScanCommand');
  });

  it('期間を指定した一覧・集計は、期間の外の記録を読まない（キー条件で範囲を絞る）', async () => {
    const { repositories, client } = await setup();
    for (let day = 1; day <= 5; day += 1) {
      await repositories.interventions.save(
        intervention(`i-${String(day)}`, {
          startedAt: `2026-10-0${String(day)}T01:00:00.000Z`,
          endedAt: `2026-10-0${String(day)}T02:00:00.000Z`,
        }),
      );
    }
    const send = vi.spyOn(client, 'send');

    const found = await repositories.interventions.listAll({
      from: new Date('2026-10-02T00:00:00.000Z'),
      to: new Date('2026-10-03T23:59:59.999Z'),
    });

    const scanned = (await Promise.all(send.mock.results.map((result) => result.value as unknown)))
      .map((output) => (output as { Items?: unknown[] }).Items?.length ?? 0)
      .reduce((total, count) => total + count, 0);
    expect(found.map((item) => item.interventionId)).toEqual(['i-3', 'i-2']);
    expect(scanned).toBe(2);
  });

  it('同じ記録への同時の保存（通知の付け替え）でも、記録と通知別の参照が食い違わない', async () => {
    const { db, repositories } = await setup();
    await repositories.interventions.save(intervention('i-1', { notificationId: NOTIFICATION_A }));

    await Promise.all([
      repositories.interventions.save(intervention('i-1', { notificationId: NOTIFICATION_B })),
      repositories.interventions.save(
        intervention('i-1', { notificationId: NOTIFICATION_A, note: '別の修正' }),
      ),
    ]);

    const stored = await repositories.interventions.get('i-1');
    const references = [
      ...(await queryAll(db, db.tables.main, 'INTVN#n-a')),
      ...(await queryAll(db, db.tables.main, 'INTVN#n-b')),
    ];
    expect(references).toHaveLength(1);
    expect(references[0]?.pk).toBe(`INTVN#${stored?.notificationId ?? ''}`);
    expect(await queryAll(db, db.tables.main, 'INTV')).toHaveLength(1);
  });

  it('新しい記録の同時の保存（同じ ID）でも、1 件のまま', async () => {
    const { db, repositories } = await setup();

    await Promise.all(
      [NOTIFICATION_A, NOTIFICATION_B].map((notificationId) =>
        repositories.interventions.save(intervention('i-1', { notificationId })),
      ),
    );

    const stored = await repositories.interventions.get('i-1');
    expect(await queryAll(db, db.tables.main, 'INTV')).toHaveLength(1);
    const references = [
      ...(await queryAll(db, db.tables.main, 'INTVN#n-a')),
      ...(await queryAll(db, db.tables.main, 'INTVN#n-b')),
    ];
    expect(references.map((item) => item.pk)).toEqual([`INTVN#${stored?.notificationId ?? ''}`]);
  });

  it('連携キューの項目を渡すと、記録と同じ書き込み（1 回のトランザクション）で、キューに積む。積めなければ、記録も保存しない', async () => {
    const { repositories } = await setup();
    const queued = (id: string): FederationItem => ({
      federationItemId: id,
      targetType: 'INTERVENTION',
      targetRef: `intervention#${id}`,
      payload: { interventionId: id },
      status: 'PENDING',
      attempts: 0,
      enqueuedAt: '2026-10-09T02:00:00.000Z',
      updatedAt: '2026-10-09T02:00:00.000Z',
      nextAttemptAt: '2026-10-09T02:00:00.000Z',
    });
    await repositories.interventions.save(intervention('i-1'), [queued('f-1')]);

    // 同じ項目の ID がすでにあると、キューへの追加が拒否され、記録の保存も、取り消される
    await expect(
      repositories.interventions.save(intervention('i-2'), [queued('f-1')]),
    ).rejects.toThrow();

    expect(await repositories.interventions.get('i-1')).toBeDefined();
    expect(await repositories.interventions.get('i-2')).toBeUndefined();
    const due = await repositories.federation.listDue(new Date('2100-01-01T00:00:00Z'), 100);
    expect(due.map((item) => item.federationItemId)).toEqual(['f-1']);
    expect(await repositories.federation.countByStatus()).toMatchObject({ PENDING: 1 });
  });
});
