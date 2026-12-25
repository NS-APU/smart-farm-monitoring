/**
 * 介入記録の Repository の契約テスト。ポート（application/ports/repositories.ts の `InterventionRepository`）の振る舞いを、
 * 実装ごと（メモリ・ファイル永続化・DynamoDB）に検証する。
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { NotificationIdSchema, toEquipmentId, toUserId } from '@smart-farm/shared/schemas/common';
import type { Intervention } from '@smart-farm/shared/schemas/intervention';
import type { Repositories } from '../../src/backend/application/ports/repositories.ts';
import { createLocalRepositories } from '../../src/backend/infrastructure/local/local-repositories.ts';
import { FACILITY_ID, ROBOT_ID, SENSOR_ID } from '../support/builders.ts';
import {
  createDynamoRepositoriesForTest,
  dropDynamoTestTables,
} from '../support/dynamodb-test-database.ts';

interface Subject {
  readonly repositories: Repositories;
}

const FACTORIES: readonly { readonly name: string; readonly create: () => Subject }[] = [
  {
    name: 'メモリ',
    create: () => ({ repositories: createLocalRepositories().repositories }),
  },
  {
    name: 'ファイル永続化',
    create() {
      const filePath = join(mkdtempSync(join(tmpdir(), 'smart-farm-intv-')), 'store.json');
      return { repositories: createLocalRepositories({ filePath, flushDelayMs: 0 }).repositories };
    },
  },
  {
    name: 'DynamoDB',
    create: () => ({ repositories: createDynamoRepositoriesForTest() }),
  },
];

afterAll(dropDynamoTestTables);

const USER = toUserId('user-1');
const NOTIFICATION_A = NotificationIdSchema.parse('n-a');
const NOTIFICATION_B = NotificationIdSchema.parse('n-b');
const NOTIFICATION_UNUSED = NotificationIdSchema.parse('n-unused');

function intervention(id: string, overrides: Partial<Intervention> = {}): Intervention {
  return {
    interventionId: id,
    equipmentId: ROBOT_ID,
    startedAt: '2026-10-09T01:00:00.000Z',
    endedAt: '2026-10-09T02:00:00.000Z',
    kind: 'UNPLANNED',
    workType: 'FAILURE_RECOVERY',
    workerCount: 1,
    recordedBy: USER,
    createdAt: '2026-10-09T02:00:00.000Z',
    updatedAt: '2026-10-09T02:00:00.000Z',
    isDeleted: false,
    ...overrides,
  };
}

describe.each(FACTORIES)('介入記録の Repository の契約（$name）', ({ create }) => {
  /** 開始日時の順: i-4（4 時）> i-3（3 時）> i-2（2 時）> i-1（1 時）。i-5 は論理削除。 */
  async function populated() {
    const { repositories } = create();
    const { interventions } = repositories;
    await interventions.save(intervention('i-1'));
    await interventions.save(
      intervention('i-2', {
        startedAt: '2026-10-09T02:00:00.000Z',
        endedAt: '2026-10-09T03:00:00.000Z',
        kind: 'PLANNED',
        workType: 'INSPECTION',
        notificationId: NOTIFICATION_A,
      }),
    );
    await interventions.save(
      intervention('i-3', {
        equipmentId: SENSOR_ID,
        startedAt: '2026-10-09T03:00:00.000Z',
        endedAt: '2026-10-09T04:00:00.000Z',
        kind: 'PLANNED',
        workType: 'CLEANING',
      }),
    );
    await interventions.save(
      intervention('i-4', {
        equipmentId: FACILITY_ID,
        startedAt: '2026-10-09T04:00:00.000Z',
        endedAt: '2026-10-09T05:00:00.000Z',
        workType: 'ADJUSTMENT',
        notificationId: NOTIFICATION_B,
      }),
    );
    await interventions.save(
      intervention('i-5', { startedAt: '2026-10-09T05:00:00.000Z', isDeleted: true }),
    );
    return repositories;
  }

  const idsOf = (items: readonly Intervention[]) => items.map((item) => item.interventionId);
  const listIds = async (
    repositories: Repositories,
    filter: Parameters<Repositories['interventions']['list']>[0],
  ) => idsOf((await repositories.interventions.list(filter, { limit: 10 })).items);

  describe('保存・取得・一覧', () => {
    it('保存・取得でき、一覧は、論理削除を除き、開始日時の新しい順で返す。同じ識別子は上書きする', async () => {
      const repositories = await populated();
      await repositories.interventions.save(intervention('i-1', { note: '修正後' }));

      expect(await listIds(repositories, {})).toEqual(['i-4', 'i-3', 'i-2', 'i-1']);
      expect((await repositories.interventions.get('i-1'))?.note).toBe('修正後');
      expect((await repositories.interventions.get('i-5'))?.isDeleted).toBe(true);
      expect(await repositories.interventions.get('none')).toBeUndefined();
    });

    it('開始日時が同じ記録は、識別子の新しい順に並べる', async () => {
      const { repositories } = create();
      for (const id of ['i-a', 'i-c', 'i-b']) {
        await repositories.interventions.save(intervention(id));
      }

      expect(await listIds(repositories, {})).toEqual(['i-c', 'i-b', 'i-a']);
    });

    it('開始日時の表記（UTC のミリ秒の有無）が違っても、日時の順に並べる', async () => {
      const { repositories } = create();
      await repositories.interventions.save(
        intervention('i-late', {
          startedAt: '2026-10-09T01:00:00Z',
          endedAt: '2026-10-09T02:00:00Z',
        }),
      );
      await repositories.interventions.save(
        intervention('i-early', { startedAt: '2026-10-09T00:59:59.500Z' }),
      );

      expect(await listIds(repositories, {})).toEqual(['i-late', 'i-early']);
    });

    it('ページ送り: 件数ごとに、重複・抜けなく、新しい順で読める', async () => {
      const repositories = await populated();
      const first = await repositories.interventions.list({}, { limit: 3 });
      expect(idsOf(first.items)).toEqual(['i-4', 'i-3', 'i-2']);
      expect(first.nextCursor).not.toBeNull();

      const second = await repositories.interventions.list(
        {},
        { limit: 3, cursor: first.nextCursor ?? undefined },
      );
      expect(idsOf(second.items)).toEqual(['i-1']);
      expect(second.nextCursor).toBeNull();
    });
  });

  describe('絞り込み', () => {
    it('設備・種別・作業内容・通知の有無で絞り込める', async () => {
      const repositories = await populated();

      expect(await listIds(repositories, { equipmentId: SENSOR_ID })).toEqual(['i-3']);
      expect(await listIds(repositories, { kind: 'PLANNED' })).toEqual(['i-3', 'i-2']);
      expect(await listIds(repositories, { workType: 'ADJUSTMENT' })).toEqual(['i-4']);
      expect(await listIds(repositories, { hasNotification: true })).toEqual(['i-4', 'i-2']);
      expect(await listIds(repositories, { hasNotification: false })).toEqual(['i-3', 'i-1']);
      expect(await listIds(repositories, { kind: 'PLANNED', hasNotification: true })).toEqual([
        'i-2',
      ]);
    });

    it('期間は、開始日時で絞り込む（両端を含む）', async () => {
      const repositories = await populated();

      expect(
        await listIds(repositories, {
          from: new Date('2026-10-09T02:00:00.000Z'),
          to: new Date('2026-10-09T03:00:00.000Z'),
        }),
      ).toEqual(['i-3', 'i-2']);
      expect(await listIds(repositories, { from: new Date('2026-10-09T03:00:00.001Z') })).toEqual([
        'i-4',
      ]);
      expect(await listIds(repositories, { to: new Date('2026-10-09T01:59:59.999Z') })).toEqual([
        'i-1',
      ]);
    });

    it('閲覧範囲（設備の ID の集合）で絞り込める。指定がなければ制限せず、空の集合は何も返さない', async () => {
      const repositories = await populated();

      expect(await listIds(repositories, { equipmentIds: [ROBOT_ID, FACILITY_ID] })).toEqual([
        'i-4',
        'i-2',
        'i-1',
      ]);
      expect(await listIds(repositories, { equipmentIds: [] })).toEqual([]);
      expect(
        await listIds(repositories, { equipmentIds: [SENSOR_ID], equipmentId: ROBOT_ID }),
      ).toEqual([]);
    });

    it('絞り込みの結果も、ページ送りできる（先頭のページが、条件に合う記録だけで埋まる）', async () => {
      const repositories = await populated();
      const first = await repositories.interventions.list(
        { equipmentIds: [ROBOT_ID] },
        { limit: 1 },
      );

      expect(idsOf(first.items)).toEqual(['i-2']);
      const second = await repositories.interventions.list(
        { equipmentIds: [ROBOT_ID] },
        { limit: 1, cursor: first.nextCursor ?? undefined },
      );
      expect(idsOf(second.items)).toEqual(['i-1']);
      expect(second.nextCursor).toBeNull();
    });
  });

  describe('集計のための読み取り（listAll）', () => {
    it('期間・設備の範囲の記録を、論理削除を除き、一覧と同じ並びで、すべて返す', async () => {
      const repositories = await populated();

      expect(idsOf(await repositories.interventions.listAll({}))).toEqual([
        'i-4',
        'i-3',
        'i-2',
        'i-1',
      ]);
      expect(
        idsOf(
          await repositories.interventions.listAll({
            from: new Date('2026-10-09T02:00:00.000Z'),
            to: new Date('2026-10-09T03:00:00.000Z'),
            equipmentIds: [ROBOT_ID, SENSOR_ID],
          }),
        ),
      ).toEqual(['i-3', 'i-2']);
    });

    it('1 ページ（1,000 件）を超える範囲も、すべて読む', async () => {
      const { repositories } = create();
      const count = 1005;
      const saves = Array.from({ length: count }, (_, index) =>
        intervention(`bulk-${String(index).padStart(4, '0')}`, {
          startedAt: new Date(Date.UTC(2026, 9, 1, 0, index)).toISOString(),
        }),
      );
      for (let from = 0; from < saves.length; from += 20) {
        await Promise.all(
          saves.slice(from, from + 20).map((item) => repositories.interventions.save(item)),
        );
      }

      const all = await repositories.interventions.listAll({});

      expect(all).toHaveLength(count);
      expect(all[0]?.interventionId).toBe('bulk-1004');
      expect(all.at(-1)?.interventionId).toBe('bulk-0000');
    }, 60_000);
  });

  describe('開始日時の変更・論理削除', () => {
    it('開始日時を変えて保存しても、1 件のまま（古い位置に残らず、新しい位置で並ぶ）', async () => {
      const repositories = await populated();
      await repositories.interventions.save(
        intervention('i-1', {
          startedAt: '2026-10-09T06:00:00.000Z',
          endedAt: '2026-10-09T07:00:00.000Z',
        }),
      );

      expect(await listIds(repositories, {})).toEqual(['i-1', 'i-4', 'i-3', 'i-2']);
      expect((await repositories.interventions.get('i-1'))?.startedAt).toBe(
        '2026-10-09T06:00:00.000Z',
      );
    });

    it('論理削除した記録は、一覧・集計から除き、取得では返す（削除済みの印つき）', async () => {
      const repositories = await populated();
      await repositories.interventions.save(intervention('i-2', { isDeleted: true }));

      expect(await listIds(repositories, {})).toEqual(['i-4', 'i-3', 'i-1']);
      expect(idsOf(await repositories.interventions.listAll({}))).toEqual(['i-4', 'i-3', 'i-1']);
      expect((await repositories.interventions.get('i-2'))?.isDeleted).toBe(true);
    });
  });

  describe('通知ごとの記録（listByNotifications）', () => {
    const byNotification = async (
      repositories: Repositories,
      notificationIds = [NOTIFICATION_A, NOTIFICATION_B, NOTIFICATION_UNUSED],
    ) => {
      const result = await repositories.interventions.listByNotifications(notificationIds);
      return Object.fromEntries([...result].map(([key, value]) => [key, idsOf(value)]));
    };

    it('通知ごとに、紐づく記録を、開始日時の新しい順で返す。紐づきのない通知は、空', async () => {
      const repositories = await populated();
      await repositories.interventions.save(
        intervention('i-6', {
          startedAt: '2026-10-09T08:00:00.000Z',
          endedAt: '2026-10-09T09:00:00.000Z',
          notificationId: NOTIFICATION_A,
        }),
      );

      expect(await byNotification(repositories)).toEqual({
        'n-a': ['i-6', 'i-2'],
        'n-b': ['i-4'],
        'n-unused': [],
      });
    });

    it('通知を付け替えると、古い通知からは外れ、新しい通知に付く', async () => {
      const repositories = await populated();
      await repositories.interventions.save(
        intervention('i-2', { notificationId: NOTIFICATION_B }),
      );

      expect(await byNotification(repositories)).toEqual({
        'n-a': [],
        'n-b': ['i-4', 'i-2'],
        'n-unused': [],
      });
    });

    it('通知の紐づきを解除すると、通知ごとの記録から外れる（記録は、一覧に残る）', async () => {
      const repositories = await populated();
      await repositories.interventions.save(
        intervention('i-2', {
          kind: 'PLANNED',
          workType: 'INSPECTION',
          startedAt: '2026-10-09T02:00:00.000Z',
          endedAt: '2026-10-09T03:00:00.000Z',
        }),
      );

      expect((await byNotification(repositories))['n-a']).toEqual([]);
      expect(await listIds(repositories, { hasNotification: false })).toContain('i-2');
    });

    it('論理削除すると、通知ごとの記録から外れる', async () => {
      const repositories = await populated();
      await repositories.interventions.save(
        intervention('i-4', {
          equipmentId: FACILITY_ID,
          startedAt: '2026-10-09T04:00:00.000Z',
          workType: 'ADJUSTMENT',
          notificationId: NOTIFICATION_B,
          isDeleted: true,
        }),
      );

      expect((await byNotification(repositories))['n-b']).toEqual([]);
    });

    it('通知つきの記録の開始日時を変えても、通知ごとの記録に、1 件のまま残る', async () => {
      const repositories = await populated();
      await repositories.interventions.save(
        intervention('i-2', {
          kind: 'PLANNED',
          workType: 'INSPECTION',
          startedAt: '2026-10-09T09:00:00.000Z',
          endedAt: '2026-10-09T10:00:00.000Z',
          notificationId: NOTIFICATION_A,
        }),
      );

      const result = await repositories.interventions.listByNotifications([NOTIFICATION_A]);
      expect(result.get(NOTIFICATION_A)?.map((item) => item.startedAt)).toEqual([
        '2026-10-09T09:00:00.000Z',
      ]);
    });

    it('開始日時の変更と、通知の付け替えを、同時に行っても、古い参照は残らない', async () => {
      const repositories = await populated();
      await repositories.interventions.save(
        intervention('i-2', {
          kind: 'PLANNED',
          workType: 'INSPECTION',
          startedAt: '2026-10-09T09:00:00.000Z',
          endedAt: '2026-10-09T10:00:00.000Z',
          notificationId: NOTIFICATION_B,
        }),
      );

      expect(await byNotification(repositories)).toEqual({
        'n-a': [],
        'n-b': ['i-2', 'i-4'],
        'n-unused': [],
      });
    });
  });

  describe('設備の削除（deleteByEquipment）', () => {
    it('設備の記録（論理削除済みも）だけを、すべて削除し、削除した ID を返す。ほかの設備の記録は残す', async () => {
      const repositories = await populated();

      const removed = await repositories.interventions.deleteByEquipment(ROBOT_ID);

      expect(removed.sort()).toEqual(['i-1', 'i-2', 'i-5']);
      expect(await listIds(repositories, {})).toEqual(['i-4', 'i-3']);
      expect(await repositories.interventions.get('i-1')).toBeUndefined();
      expect(await repositories.interventions.get('i-5')).toBeUndefined();
      expect((await repositories.interventions.get('i-3'))?.equipmentId).toBe(SENSOR_ID);
    });

    it('通知ごとの記録からも、削除した記録を外す', async () => {
      const repositories = await populated();

      await repositories.interventions.deleteByEquipment(ROBOT_ID);

      const result = await repositories.interventions.listByNotifications([
        NOTIFICATION_A,
        NOTIFICATION_B,
      ]);
      expect(result.get(NOTIFICATION_A)).toEqual([]);
      expect(idsOf(result.get(NOTIFICATION_B) ?? [])).toEqual(['i-4']);
    });

    it('記録のない設備は、何も削除せず、空の配列を返す', async () => {
      const repositories = await populated();

      expect(await repositories.interventions.deleteByEquipment(toEquipmentId('NONE-01'))).toEqual(
        [],
      );
      expect(await listIds(repositories, {})).toHaveLength(4);
    });
  });
});
