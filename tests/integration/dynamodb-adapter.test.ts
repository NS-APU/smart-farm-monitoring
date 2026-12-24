/**
 * DynamoDB アダプタ固有の振る舞い（ADR-0007）のテスト。契約テスト（repository-contract.test.ts）が確かめない、
 * 時刻の正規化・複数のパーティションの併合・カウンター・読み取りの上限・競合の少ない更新などを、DynamoDB Local で確かめる。
 */

import { afterAll, describe, expect, it, vi } from 'vitest';
import { AppError } from '@smart-farm/shared/errors';
import { NotificationIdSchema, toEquipmentId, toUserId } from '@smart-farm/shared/schemas/common';
import type { Notification } from '@smart-farm/shared/schemas/notification';
import type { ManualEntry } from '@smart-farm/shared/schemas/manual-entry';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import { compareObservations } from '../../src/backend/infrastructure/common/observation-rules.ts';
import type {
  ObservationFilter,
  Repositories,
} from '../../src/backend/application/ports/repositories.ts';
import type { createDocumentClient } from '../../src/backend/infrastructure/dynamodb/client.ts';
import { createDynamoRepositories } from '../../src/backend/infrastructure/dynamodb/dynamodb-repositories.ts';
import {
  createTables,
  deleteTables,
} from '../../src/backend/infrastructure/dynamodb/table-admin.ts';
import {
  getItem,
  queryAll,
  transactWrite,
  type Database,
} from '../../src/backend/infrastructure/dynamodb/operations.ts';
import { encodeKeyCursor } from '../../src/backend/infrastructure/dynamodb/key-cursor.ts';
import { createContainer } from '../../src/backend/runtime/container.ts';
import { parseConfig } from '../../src/backend/runtime/config.ts';
import { observation, ROBOT_ID, SENSOR_ID } from '../support/builders.ts';
import { TEST_NOW } from '../support/test-constants.ts';
import {
  createDynamoTestDatabase,
  dropDynamoTestTables,
  dynamoTestClientOptions,
} from '../support/dynamodb-test-database.ts';

afterAll(dropDynamoTestTables);

async function setup(options: { observationReadLimit?: number } = {}): Promise<Repositories> {
  const database = createDynamoTestDatabase();
  await database.ready;
  return createDynamoRepositories({ client: database.client, tables: database.tables, ...options });
}

const USER = toUserId('user-1');
const OTHER_USER = toUserId('user-2');

function notification(id: string, overrides: Partial<Notification> = {}): Notification {
  return {
    notificationId: NotificationIdSchema.parse(id),
    kind: 'STATUS_CHANGE',
    viewpointId: 'safety',
    equipmentId: ROBOT_ID,
    status: 'ERROR',
    message: `通知 ${id}`,
    createdAt: `2026-10-09T0${id.slice(-1)}:00:00.000Z`,
    dedupKey: `key-${id}`,
    deliveries: [],
    ...overrides,
  };
}

describe('観測値（DynamoDB）', () => {
  it('計測日時は、ミリ秒の有無にかかわらず、同じ時刻なら同じキー。保存したときの文字列を返す', async () => {
    const { observations } = await setup();
    const withoutMs = observation({
      itemKey: 'harvestCount',
      value: 1,
      observedAt: '2026-10-09T02:00:00Z',
    });
    await observations.saveMany([withoutMs]);

    const first = await observations.query({}, { limit: 10 });
    await observations.saveMany([
      { ...withoutMs, observedAt: '2026-10-09T02:00:00.000Z', value: 2 },
    ]);
    const second = await observations.query({}, { limit: 10 });

    expect(first.items.map((item) => item.observedAt)).toEqual(['2026-10-09T02:00:00Z']);
    expect(second.items.map((item) => [item.observedAt, item.value])).toEqual([
      ['2026-10-09T02:00:00.000Z', 2],
    ]);
    expect(
      (
        await observations.findByKey(
          ROBOT_ID,
          'harvestCount',
          '2026-10-09T02:00:00Z',
          'AUTO_IMPORT',
        )
      )?.value,
    ).toBe(2);
  });

  it('正規化していない計測日時でも、カーソルでページを送れる', async () => {
    const { observations } = await setup();
    await observations.saveMany(
      [1, 2, 3].map((minute) =>
        observation({
          itemKey: 'harvestCount',
          value: minute,
          observedAt: `2026-10-09T02:0${minute}:00Z`,
        }),
      ),
    );

    const seen: number[] = [];
    let cursor: string | undefined;
    do {
      const page = await observations.query(
        {},
        { limit: 1, cursor },
        { key: 'observedAt', direction: 'asc' },
      );
      seen.push(...page.items.map((item) => Number(item.value)));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);

    expect(seen).toEqual([1, 2, 3]);
  });

  it('カテゴリは、項目カタログにない項目・カタログと違う値でも、そのまま保存し、絞り込める', async () => {
    const { observations } = await setup();
    const base = observation({ itemKey: 'harvestCount', value: 1 });
    await observations.saveMany([
      { ...base, itemKey: 'unknownItem', category: 'SAFETY' },
      { ...base, observedAt: '2026-10-09T03:00:00.000Z', category: 'COST' },
    ]);

    const safety = await observations.query({ category: 'SAFETY' }, { limit: 10 });
    const cost = await observations.query({ category: 'COST' }, { limit: 10 });
    const harvest = await observations.query({ category: 'HARVEST' }, { limit: 10 });

    expect(safety.items.map((item) => item.itemKey)).toEqual(['unknownItem']);
    // カタログ（収穫量 = HARVEST）と違うカテゴリで保存した値は、カタログのカテゴリの絞り込みでは、見つからない
    expect(cost.items).toEqual([]);
    expect(harvest.items).toEqual([]);
    expect(
      (
        await observations.findByKey(
          ROBOT_ID,
          'harvestCount',
          '2026-10-09T03:00:00.000Z',
          'AUTO_IMPORT',
        )
      )?.category,
    ).toBe('COST');
  });

  describe('計測日時の順の一覧（複数のパーティションの併合）', () => {
    const times = [
      '2026-10-09T01:00:00.000Z',
      '2026-10-09T02:00:00.000Z',
      '2026-10-09T03:00:00.000Z',
      '2026-10-09T04:00:00.000Z',
    ];
    const targets = [
      { equipmentId: ROBOT_ID, itemKey: 'harvestCount' },
      { equipmentId: ROBOT_ID, itemKey: 'operatingHours' },
      { equipmentId: ROBOT_ID, itemKey: 'failureCount' },
      { equipmentId: SENSOR_ID, itemKey: 'temperatureCelsius' },
    ];

    /** 同じ計測日時のものが、複数のパーティション・取得元にまたがる、合成データ。 */
    function dataset(): Observation[] {
      return targets.flatMap((target, targetIndex) =>
        times.flatMap((observedAt, timeIndex) => {
          const base = observation({ ...target, value: targetIndex * 10 + timeIndex, observedAt });
          return [
            base,
            ...(timeIndex % 2 === 0
              ? [{ ...base, source: 'MANUAL' as const, value: base.value as number }]
              : []),
            ...(timeIndex === 3 ? [{ ...base, isDeleted: true, source: 'MANUAL' as const }] : []),
          ];
        }),
      );
    }

    const filters: readonly [string, ObservationFilter][] = [
      ['条件なし', {}],
      ['手動入力（疎なインデックス）', { source: 'MANUAL' }],
      ['自動取り込み', { source: 'AUTO_IMPORT' }],
      ['カテゴリ', { category: 'HARVEST' }],
      ['設備', { equipmentIds: [SENSOR_ID] }],
      ['項目', { itemKeys: ['operatingHours', 'temperatureCelsius'] }],
      ['期間', { from: new Date(times[1] ?? ''), to: new Date(times[2] ?? '') }],
      ['論理削除を含める', { includeDeleted: true }],
    ];

    it.each(filters)(
      '%s: どの件数でページを送っても、ローカルの実装と同じ順序（昇順・降順）で、すべて返る',
      async (_name, filter) => {
        const { observations } = await setup();
        const all = dataset();
        await observations.saveMany(all);
        const matches = (item: Observation): boolean =>
          (filter.includeDeleted === true || !item.isDeleted) &&
          (filter.source === undefined || item.source === filter.source) &&
          (filter.category === undefined || item.category === filter.category) &&
          (filter.equipmentIds === undefined || filter.equipmentIds.includes(item.equipmentId)) &&
          (filter.itemKeys === undefined || filter.itemKeys.includes(item.itemKey)) &&
          (filter.from === undefined || item.observedAt >= filter.from.toISOString()) &&
          (filter.to === undefined || item.observedAt <= filter.to.toISOString());

        for (const direction of ['asc', 'desc'] as const) {
          const expected = all.filter(matches).sort(compareObservations('observedAt', direction));
          for (const limit of [1, 3, 100]) {
            const returned: Observation[] = [];
            let cursor: string | undefined;
            do {
              const page = await observations.query(
                filter,
                { limit, cursor },
                { key: 'observedAt', direction },
              );
              returned.push(...page.items);
              cursor = page.nextCursor ?? undefined;
            } while (cursor !== undefined);
            expect(returned).toEqual(expected);
          }
        }
      },
    );

    it('値・カテゴリの順は、条件に合う観測値を読み、アプリ側で並べ替える（ページ送りも同じ）', async () => {
      const { observations } = await setup();
      const all = dataset();
      await observations.saveMany(all);

      for (const key of ['value', 'category'] as const) {
        const expected = all
          .filter((item) => !item.isDeleted)
          .sort(compareObservations(key, 'desc'));
        const returned: Observation[] = [];
        let cursor: string | undefined;
        do {
          const page = await observations.query(
            {},
            { limit: 4, cursor },
            { key, direction: 'desc' },
          );
          returned.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor !== undefined);
        expect(returned).toEqual(expected);
      }
    });

    it('値・カテゴリの順で、不正なカーソルは、読む前に、入力不正にする', async () => {
      const { observations } = await setup();

      await expect(
        observations.query({}, { limit: 4, cursor: '!!' }, { key: 'value', direction: 'asc' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('計測日時の順で、不正なカーソル（形式・取得元・日時）は、入力不正にする', async () => {
      const { observations } = await setup();
      const encode = (parts: readonly string[]): string =>
        Buffer.from(JSON.stringify(parts)).toString('base64url');

      for (const cursor of [
        encode(['a', 'b']),
        encode([ROBOT_ID, 'harvestCount', '2026-10-09T01:00:00.000Z', 'OTHER']),
        encode([ROBOT_ID, 'harvestCount', 'not-a-date', 'MANUAL']),
      ]) {
        await expect(observations.query({}, { limit: 4, cursor })).rejects.toThrow(AppError);
      }
    });
  });

  it('範囲が空（開始が終了より後）なら、何も返さない', async () => {
    const { observations } = await setup();
    await observations.saveMany([observation({ itemKey: 'harvestCount', value: 1 })]);
    const later = new Date('2026-10-10T00:00:00.000Z');
    const earlier = new Date('2026-10-08T00:00:00.000Z');

    expect((await observations.query({ from: later, to: earlier }, { limit: 10 })).items).toEqual(
      [],
    );
    expect(await observations.findForEvaluation([ROBOT_ID], later, earlier)).toEqual([]);
  });

  it('読む観測値が上限を超えたら、期間を絞り込むよう、入力不正にする（評価の入力は、上限なし）', async () => {
    const { observations } = await setup({ observationReadLimit: 3 });
    await observations.saveMany(
      [1, 2, 3, 4, 5].map((hour) =>
        observation({
          itemKey: 'harvestCount',
          value: hour,
          observedAt: `2026-10-09T0${hour}:00:00.000Z`,
        }),
      ),
    );

    await expect(observations.query({}, { limit: 100 })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(
      observations.query({}, { limit: 100 }, { key: 'value', direction: 'asc' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(
      await observations.findForEvaluation(
        [ROBOT_ID],
        new Date('2026-10-09T00:00:00.000Z'),
        new Date('2026-10-09T23:00:00.000Z'),
      ),
    ).toHaveLength(5);
    expect((await observations.query({}, { limit: 1 })).items).toHaveLength(1);
  });

  it('「問題あり」の絞り込みも、読んだ件数（絞る前）が上限を超えたら、問題ありが少なくても、期間を絞り込むよう案内して、入力不正にする（SC-09-3）', async () => {
    const { observations } = await setup({ observationReadLimit: 3 });
    await observations.saveMany(
      [1, 2, 3, 4, 5].map((hour) =>
        observation({
          itemKey: 'harvestCount',
          value: hour,
          quality: hour === 2 ? 'MISSING' : 'VALID',
          observedAt: `2026-10-09T0${hour}:00:00.000Z`,
        }),
      ),
    );

    await expect(observations.query({ problemOnly: true }, { limit: 100 })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.stringContaining('期間を絞り込んでください。') as string,
    });
    // 期間を狭めれば（読む件数が上限以内なら）、問題ありだけを返す
    const narrowed = await observations.query(
      {
        problemOnly: true,
        from: new Date('2026-10-09T01:00:00.000Z'),
        to: new Date('2026-10-09T03:00:00.000Z'),
      },
      { limit: 100 },
    );
    expect(narrowed.items.map((item) => item.quality)).toEqual(['MISSING']);
  });

  it('最終の受信日時: 自動取り込み（論理削除・手動入力を除く）と全体を、別に持ち、古い値で戻さない', async () => {
    const { observations } = await setup();
    const at = (hour: string) => `2026-10-09T${hour}:00:00.000Z`;
    await observations.saveMany([
      observation({ itemKey: 'harvestCount', value: 1, receivedAt: at('10') }),
      observation({ itemKey: 'failureCount', value: 1, source: 'MANUAL', receivedAt: at('11') }),
      observation({ itemKey: 'operatingHours', value: 1, isDeleted: true, receivedAt: at('12') }),
    ]);
    await observations.saveMany([
      observation({
        itemKey: 'harvestCount',
        value: 2,
        observedAt: '2026-10-09T01:00:00.000Z',
        receivedAt: at('09'),
      }),
    ]);

    expect(await observations.latestReceivedAt([ROBOT_ID], { autoImportOnly: true })).toEqual(
      new Date(at('10')),
    );
    expect(await observations.latestReceivedAt([ROBOT_ID])).toEqual(new Date(at('12')));
    expect(await observations.latestReceivedAt([])).toBeNull();
    expect(await observations.latestReceivedAt([SENSOR_ID])).toBeNull();
    // 自動取り込みが、論理削除だけの設備は、null
    await observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 1,
        isDeleted: true,
      }),
    ]);
    expect(await observations.latestReceivedAt([SENSOR_ID], { autoImportOnly: true })).toBeNull();
    expect(await observations.latestReceivedAt(undefined, { autoImportOnly: true })).toEqual(
      new Date(at('10')),
    );
  });

  it('保存: 空は何もしない。25 件を超えても保存でき、同じ一意キーは、あとのものを残す', async () => {
    const { observations } = await setup();
    const many = Array.from({ length: 60 }, (_, index) =>
      observation({
        itemKey: 'harvestCount',
        value: index,
        observedAt: new Date(Date.UTC(2026, 9, 9, 0, index)).toISOString(),
      }),
    );

    await observations.saveMany([]);
    await observations.saveMany([...many, { ...many[0], value: 999 } as Observation]);

    const page = await observations.query(
      {},
      { limit: 100 },
      { key: 'observedAt', direction: 'asc' },
    );
    expect(page.items).toHaveLength(60);
    expect(page.items[0]?.value).toBe(999);
  });

  it('解釈できない計測日時の検索は、見つからない。知らない設備の絞り込みは、空', async () => {
    const { observations } = await setup();
    await observations.saveMany([observation({ itemKey: 'harvestCount', value: 1 })]);

    expect(
      await observations.findByKey(ROBOT_ID, 'harvestCount', 'x', 'AUTO_IMPORT'),
    ).toBeUndefined();
    expect((await observations.query({ equipmentIds: [SENSOR_ID] }, { limit: 10 })).items).toEqual(
      [],
    );
  });
});

/**
 * 実際の DynamoDB と同じように、進行中のトランザクションと同じ項目に触れる別のトランザクションを、
 * `TransactionConflict`（`TransactionCanceledException`）で取り消すクライアント（DynamoDB Local は、これを再現しない）。
 * `failNext(count)` を呼ぶと、そのあとのトランザクションを、count 回、競合で取り消す（一時的な競合の再現）。
 */
type DocumentClient = ReturnType<typeof createDocumentClient>;

interface TransactCommand {
  readonly input: {
    readonly TransactItems?: readonly {
      readonly Update?: { readonly Key?: Record<string, unknown> };
      readonly Put?: { readonly Item?: Record<string, unknown> };
      readonly Delete?: { readonly Key?: Record<string, unknown> };
    }[];
  };
}

const isTransactCommand = (command: unknown): command is TransactCommand =>
  (command as { constructor?: { name?: string } }).constructor?.name === 'TransactWriteCommand';

/**
 * 指定したキー（`pk#sk`）の書き込みを、失敗させる（単独の Put も、トランザクションの中の Put も）。
 * 書き込みの途中で、一時的な失敗が起きたときの、残る状態を再現する。
 */
function withFailingWrites(
  client: DocumentClient,
  shouldFail: (key: string) => boolean,
): { readonly client: DocumentClient; readonly transactionSizes: () => number[] } {
  const sizes: number[] = [];
  const keyOf = (item: Record<string, unknown> | undefined): string =>
    `${String(item?.pk)}#${String(item?.sk)}`;
  const wrapped = new Proxy(client, {
    get(target, property, receiver) {
      if (property !== 'send') {
        const value = Reflect.get(target, property, receiver) as unknown;
        return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
      }
      return (command: unknown) => {
        const input = (command as { input?: Record<string, unknown> }).input ?? {};
        let keys: string[];
        if (isTransactCommand(command)) {
          keys = (command.input.TransactItems ?? []).map((item) => keyOf(item.Put?.Item));
          sizes.push(keys.length);
        } else {
          keys = [keyOf(input.Item as Record<string, unknown> | undefined)];
        }
        if (keys.some(shouldFail)) {
          return Promise.reject(
            Object.assign(new Error('一時的な書き込みの失敗'), { name: 'InternalServerError' }),
          );
        }
        return (target.send as (input: unknown) => Promise<unknown>)(command);
      };
    },
  });
  return { client: wrapped, transactionSizes: () => sizes };
}

function withTransactionConflicts(client: DocumentClient): {
  readonly client: DocumentClient;
  readonly transactions: () => number;
  readonly failNext: (count: number) => void;
} {
  const inFlight = new Map<string, number>();
  let remainingFailures = 0;
  let transactions = 0;
  const keysOf = (command: TransactCommand): string[] =>
    (command.input.TransactItems ?? []).map((item) => {
      const key = item.Update?.Key ?? item.Put?.Item ?? item.Delete?.Key ?? {};
      return `${String(key.pk)}#${String(key.sk)}`;
    });
  const conflict = (): Error =>
    Object.assign(new Error('Transaction cancelled, please refer cancellation reasons'), {
      name: 'TransactionCanceledException',
      CancellationReasons: [{ Code: 'TransactionConflict' }, { Code: 'None' }],
    });
  const wrapped = new Proxy(client, {
    get(target, property, receiver) {
      if (property !== 'send') {
        const value = Reflect.get(target, property, receiver) as unknown;
        return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
      }
      return async (command: unknown) => {
        if (!isTransactCommand(command)) {
          return (target.send as (input: unknown) => Promise<unknown>)(command);
        }
        const keys = keysOf(command);
        transactions += 1;
        if (remainingFailures > 0) {
          remainingFailures -= 1;
          throw conflict();
        }
        if (keys.some((key) => (inFlight.get(key) ?? 0) > 0)) {
          throw conflict();
        }
        for (const key of keys) {
          inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
        }
        try {
          // 実際の通信の時間（重なり合う時間）を作る
          await new Promise((resolve) => setTimeout(resolve, 2));
          return await (target.send as (input: unknown) => Promise<unknown>)(command);
        } finally {
          for (const key of keys) {
            inFlight.set(key, (inFlight.get(key) ?? 1) - 1);
          }
        }
      };
    },
  });
  return {
    client: wrapped,
    transactions: () => transactions,
    failNext: (count) => {
      remainingFailures = count;
    },
  };
}

describe('通知（DynamoDB）', () => {
  it('同じ識別子の通知を追加すると、上書きする（件数は増えない）。なければ、更新は追加になる', async () => {
    const { notifications } = await setup();

    await notifications.add(notification('n-1'));
    await notifications.add(notification('n-1', { message: '修正後' }));
    await notifications.update(notification('n-2'));

    const all = await notifications.list(USER, {}, { limit: 10 });
    expect(
      all.items.map((entry) => [entry.notification.notificationId, entry.notification.message]),
    ).toEqual([
      ['n-2', '通知 n-2'],
      ['n-1', '修正後'],
    ]);
    expect(await notifications.unreadCount(USER)).toBe(2);
  });

  it('カーソルでページを送れる。絞り込みで埋まらないページも、続きを探して埋める。不正なカーソルは入力不正', async () => {
    const { notifications } = await setup();
    for (const index of [1, 2, 3, 4, 5, 6]) {
      await notifications.add(
        notification(`n-${index}`, {
          kind: index % 2 === 0 ? 'INGESTION_FAILURE' : 'STATUS_CHANGE',
        }),
      );
    }
    const ids = async (filter: Parameters<typeof notifications.list>[1], limit: number) => {
      const returned: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await notifications.list(USER, filter, { limit, cursor });
        returned.push(...page.items.map((entry) => entry.notification.notificationId));
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return returned;
    };

    expect(await ids({}, 2)).toEqual(['n-6', 'n-5', 'n-4', 'n-3', 'n-2', 'n-1']);
    expect(await ids({ kind: 'INGESTION_FAILURE' }, 1)).toEqual(['n-6', 'n-4', 'n-2']);
    await expect(notifications.list(USER, {}, { limit: 2, cursor: '!!' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('重複抑制のキーは、あとから、古い通知を追加しても、最新の通知を指したまま', async () => {
    const { notifications } = await setup();

    await notifications.add(notification('n-3', { dedupKey: 'same' }));
    await notifications.add(notification('n-1', { dedupKey: 'same' }));

    expect((await notifications.findLatestByDedupKey('same'))?.notificationId).toBe('n-3');
  });

  it('既読にしても、2 回目は数えない。既読済みの絞り込み（READ）の一括は、0 件', async () => {
    const { notifications } = await setup();
    await notifications.add(notification('n-1'));
    await notifications.add(notification('n-2'));
    const id = NotificationIdSchema.parse('n-1');

    expect(await notifications.markRead(id, USER, TEST_NOW)).toBe(true);
    expect(await notifications.markRead(id, USER, TEST_NOW)).toBe(true);

    expect(await notifications.unreadCount(USER)).toBe(1);
    expect(await notifications.markAllRead(USER, { readState: 'READ' }, TEST_NOW)).toBe(0);
    expect(await notifications.markAllRead(OTHER_USER, {}, TEST_NOW)).toBe(2);
    expect(await notifications.unreadCount(OTHER_USER)).toBe(0);
  });

  describe('既読の同時のトランザクションの競合（TransactionConflict）', () => {
    async function conflictingSetup() {
      const database = createDynamoTestDatabase();
      await database.ready;
      const conflicting = withTransactionConflicts(database.client);
      const { notifications } = createDynamoRepositories({
        client: conflicting.client,
        tables: database.tables,
      });
      return {
        notifications,
        transactions: conflicting.transactions,
        failNext: conflicting.failNext,
      };
    }

    it('一括既読は、同じカウンターへの同時のトランザクションの競合でも、エラーにならず、すべて既読にする。件数・カウンターが合う', async () => {
      const { notifications } = await conflictingSetup();
      const houses = ['HOUSE-1', 'HOUSE-2'].map((id) => toEquipmentId(id));
      for (let index = 1; index <= 60; index += 1) {
        await notifications.add(
          notification(`n-${String(index)}`, {
            facilityId: houses[index % 2],
            createdAt: new Date(Date.UTC(2026, 9, 9, 1, index)).toISOString(),
          }),
        );
      }

      const marked = await notifications.markAllRead(USER, {}, TEST_NOW);

      expect(marked).toBe(60);
      expect(await notifications.unreadCount(USER)).toBe(0);
      expect(await notifications.unreadCount(USER, houses)).toBe(0);
      expect(await notifications.unreadCount(OTHER_USER)).toBe(60);
      expect(await notifications.countUnread(USER, {})).toBe(0);
    });

    it('一括既読は、通知ごとではなく、まとめて書く（トランザクションの数が、通知の件数より、ずっと少ない）', async () => {
      const { notifications, transactions } = await conflictingSetup();
      for (let index = 1; index <= 60; index += 1) {
        await notifications.add(
          notification(`n-${String(index)}`, {
            createdAt: new Date(Date.UTC(2026, 9, 9, 1, index)).toISOString(),
          }),
        );
      }
      const before = transactions();

      await notifications.markAllRead(USER, {}, TEST_NOW);

      expect(transactions() - before).toBeLessThanOrEqual(6);
    });

    it('一時的な競合は、再試行して、既読にする（1 件の既読・一括既読）。競合が続くときは、エラーにする', async () => {
      const single = await conflictingSetup();
      await single.notifications.add(notification('n-1'));
      single.failNext(2);
      const id = NotificationIdSchema.parse('n-1');

      expect(await single.notifications.markRead(id, USER, TEST_NOW)).toBe(true);
      expect(await single.notifications.unreadCount(USER)).toBe(0);

      const bulk = await conflictingSetup();
      await bulk.notifications.add(notification('n-1'));
      await bulk.notifications.add(notification('n-2'));
      bulk.failNext(2);
      expect(await bulk.notifications.markAllRead(USER, {}, TEST_NOW)).toBe(2);
      expect(await bulk.notifications.unreadCount(USER)).toBe(0);

      const stuck = await conflictingSetup();
      await stuck.notifications.add(notification('n-1'));
      stuck.failNext(1000);
      await expect(stuck.notifications.markAllRead(USER, {}, TEST_NOW)).rejects.toMatchObject({
        name: 'TransactionCanceledException',
      });
    });

    it('通知の追加は、一時的な競合を再試行して追加する（カウンターは 1 件分だけ）。競合が続くときは、エラーにして、何も書かない', async () => {
      const house = toEquipmentId('HOUSE-1');
      const retried = await conflictingSetup();
      retried.failNext(2);

      await retried.notifications.add(notification('n-1', { facilityId: house }));

      expect(await retried.notifications.get(NotificationIdSchema.parse('n-1'))).toBeDefined();
      expect(await retried.notifications.unreadCount(USER)).toBe(1);
      expect(await retried.notifications.unreadCount(USER, [house])).toBe(1);

      const stuck = await conflictingSetup();
      stuck.failNext(1000);
      await expect(
        stuck.notifications.add(notification('n-1', { facilityId: house })),
      ).rejects.toMatchObject({ name: 'TransactionCanceledException' });
      stuck.failNext(0);
      expect(await stuck.notifications.get(NotificationIdSchema.parse('n-1'))).toBeUndefined();
      expect(await stuck.notifications.unreadCount(USER)).toBe(0);
    });

    it('一括既読の途中で、同じ利用者が別に既読にした通知があっても、二重に数えない', async () => {
      const { notifications } = await conflictingSetup();
      for (let index = 1; index <= 30; index += 1) {
        await notifications.add(
          notification(`n-${String(index)}`, {
            createdAt: new Date(Date.UTC(2026, 9, 9, 1, index)).toISOString(),
          }),
        );
      }
      const unread = await notifications.countUnread(USER, {});
      // 一括の対象を決めたあとで、別の操作が、1 件を既読にする（二重のタブなど）を、同じ流れで再現する
      const first = notifications.markAllRead(USER, {}, TEST_NOW);
      const second = notifications.markAllRead(USER, {}, TEST_NOW);
      const results = await Promise.all([first, second]);

      expect(unread).toBe(30);
      expect(results[0] + results[1]).toBe(30);
      expect(await notifications.unreadCount(USER)).toBe(0);
    });
  });

  it('配信の状態が変わると、未完了の一覧に、載る・載らなくなる', async () => {
    const { notifications } = await setup();
    const delivery = (result: 'PENDING' | 'SUCCESS' | 'FAILURE', attempts: number) => [
      { channel: 'WEB_PUSH' as const, result, attempts, updatedAt: '2026-10-09T00:00:00.000Z' },
      {
        channel: 'IN_APP' as const,
        result: 'SUCCESS' as const,
        attempts: 1,
        updatedAt: '2026-10-09T00:00:00.000Z',
      },
    ];
    await notifications.add(notification('n-1', { deliveries: delivery('SUCCESS', 1) }));

    expect(await notifications.listUndelivered()).toEqual([]);
    await notifications.update(notification('n-1', { deliveries: delivery('PENDING', 0) }));
    expect((await notifications.listUndelivered()).map((item) => item.notificationId)).toEqual([
      'n-1',
    ]);
    // 以前の形式の失敗（購読ごとの状態がない）は、載る。断念して終了した失敗（購読ごとの状態がある）は、載らなくなる
    await notifications.update(notification('n-1', { deliveries: delivery('FAILURE', 1) }));
    expect((await notifications.listUndelivered()).map((item) => item.notificationId)).toEqual([
      'n-1',
    ]);
    await notifications.update(
      notification('n-1', {
        deliveries: delivery('FAILURE', 7),
        webPushDeliveries: [
          {
            subscriptionId: 's-1',
            result: 'ABANDONED',
            attempts: 7,
            updatedAt: '2026-10-09T00:00:00.000Z',
          },
        ],
      }),
    );
    expect(await notifications.listUndelivered()).toEqual([]);
  });
});

describe('連携（DynamoDB）', () => {
  const item = (
    id: string,
    status: 'PENDING' | 'SENT' | 'FAILED' | 'HELD',
    minute: number,
    nextAttemptAt = '2026-10-09T00:00:00.000Z',
  ) => ({
    federationItemId: id,
    targetType: 'EVALUATION' as const,
    targetRef: id,
    payload: { nested: { values: [1, 2] } },
    status,
    attempts: 0,
    enqueuedAt: `2026-10-09T00:${String(minute).padStart(2, '0')}:00.000Z`,
    updatedAt: '2026-10-09T00:00:00.000Z',
    nextAttemptAt,
  });

  it('状態が変わるたびに、状態ごとの件数を更新する。同じ状態の更新は、件数を変えない', async () => {
    const { federation } = await setup();

    await federation.enqueue(item('f-1', 'PENDING', 1));
    await federation.enqueue(item('f-2', 'PENDING', 2));
    await federation.update({ ...item('f-1', 'FAILED', 1), attempts: 1 });
    await federation.update({ ...item('f-1', 'FAILED', 1), attempts: 2 });
    await federation.update(item('f-2', 'SENT', 2));

    expect(await federation.countByStatus()).toEqual({
      PENDING: 0,
      SENT: 1,
      FAILED: 1,
      HELD: 0,
      EXPIRED: 0,
    });
  });

  it('送信してよい項目は、読む 1 回の件数より多くても、積んだ順に、上限の件数だけ返す', async () => {
    const { federation } = await setup();
    for (let minute = 0; minute < 40; minute += 1) {
      await federation.enqueue(item(`f-${String(minute).padStart(2, '0')}`, 'PENDING', minute));
    }

    const due = await federation.listDue(new Date('2026-10-09T01:00:00.000Z'), 30);

    expect(due.map((entry) => entry.federationItemId)).toEqual(
      Array.from({ length: 30 }, (_, minute) => `f-${String(minute).padStart(2, '0')}`),
    );
  });

  it('次の試行の日時が先の項目は、読まない（送信してよい項目・戻す項目の取り出しが、溜まった件数に比例しない）', async () => {
    const database = createDynamoTestDatabase();
    await database.ready;
    const { federation } = createDynamoRepositories({
      client: database.client,
      tables: database.tables,
    });
    const future = '2026-10-09T09:00:00.000Z';
    for (let minute = 0; minute < 30; minute += 1) {
      await federation.enqueue({
        ...item(`h-${String(minute).padStart(2, '0')}`, 'HELD', minute, future),
        attempts: 1,
      });
    }
    await federation.enqueue(item('p-1', 'PENDING', 40));
    const now = new Date('2026-10-09T01:00:00.000Z');
    const send = vi.spyOn(database.client, 'send');

    const due = await federation.listDue(now, 10);
    const waiting = await federation.listWaiting(now, 5);

    // 取り出しで読んだ件数（Query の結果）。期限が来ていない 30 件を、読み飛ばさずに読んでいれば、この件数を超える
    const readItems = (
      await Promise.all(send.mock.results.map((result) => result.value as unknown))
    )
      .map((output) => (output as { Items?: unknown[] }).Items?.length ?? 0)
      .reduce((total, count) => total + count, 0);
    expect(due.map((entry) => entry.federationItemId)).toEqual(['p-1']);
    expect(waiting.map((entry) => entry.federationItemId)).toEqual([
      'h-00',
      'h-01',
      'h-02',
      'h-03',
      'h-04',
    ]);
    expect(readItems).toBeLessThanOrEqual(1 + 5);
  });

  it('連携ログは、カーソルでページを送れる（新しい順）', async () => {
    const { federation } = await setup();
    for (const hour of [1, 2, 3]) {
      await federation.addLog({
        logId: `l-${hour}`,
        occurredAt: `2026-10-09T0${hour}:00:00.000Z`,
        result: 'SENT',
        itemCount: 1,
      });
    }

    const first = await federation.listLogs({ limit: 2 });
    const second = await federation.listLogs({ limit: 2, cursor: first.nextCursor ?? undefined });

    expect(first.items.map((entry) => entry.logId)).toEqual(['l-3', 'l-2']);
    expect(second.items.map((entry) => entry.logId)).toEqual(['l-1']);
    expect(second.nextCursor).toBeNull();
  });

  it('連携ログは、ハウス別の記録の書き込みが失敗したら、ログ本体も残さない', async () => {
    const database = createDynamoTestDatabase();
    await database.ready;
    const db = { client: database.client, tables: database.tables };
    const failing = withFailingWrites(database.client, (key) => key.startsWith('FLOGF#HOUSE-B'));
    const { federation } = createDynamoRepositories({ ...db, client: failing.client });

    await expect(
      federation.addLog({
        logId: 'l-1',
        occurredAt: '2026-10-09T01:00:00.000Z',
        result: 'SENT',
        itemCount: 2,
        facilities: [
          { facilityId: 'HOUSE-A', itemCount: 1 },
          { facilityId: 'HOUSE-B', itemCount: 1 },
        ],
      }),
    ).rejects.toThrow();

    expect(await queryAll(db, db.tables.main, 'FLOG')).toEqual([]);
    expect(await queryAll(db, db.tables.main, 'FLOGF#HOUSE-A')).toEqual([]);
  });

  describe('保存期間（TTL。90 日。ADR-0018 の D-30）', () => {
    const NINETY_DAYS_SECONDS = 90 * 24 * 60 * 60;
    const seconds = (iso: string): number => Date.parse(iso) / 1000;

    it('連携ログ・ハウス別の連携の記録に、ログの日時の 90 日後の TTL を付ける', async () => {
      const database = createDynamoTestDatabase();
      await database.ready;
      const db = { client: database.client, tables: database.tables };
      const { federation } = createDynamoRepositories(db);
      const occurredAt = '2026-10-09T01:00:00.000Z';

      await federation.addLog({
        logId: 'l-1',
        occurredAt,
        result: 'SENT',
        itemCount: 3,
        facilities: [{ facilityId: 'HOUSE-T1', itemCount: 3 }],
      });

      const expected = seconds(occurredAt) + NINETY_DAYS_SECONDS;
      const logs = await queryAll(db, db.tables.main, 'FLOG');
      const facilityLogs = await queryAll(db, db.tables.main, 'FLOGF#HOUSE-T1');
      expect(logs.map((entry) => entry.ttl)).toEqual([expected]);
      expect(facilityLogs.map((entry) => entry.ttl)).toEqual([expected]);
    });

    it('送信済みの連携項目だけに、送信済みになった時点（更新日時）の 90 日後の TTL を付ける。送信していない項目には付けない', async () => {
      const database = createDynamoTestDatabase();
      await database.ready;
      const db = { client: database.client, tables: database.tables };
      const { federation } = createDynamoRepositories(db);
      const sentAt = '2026-10-10T00:00:00.000Z';

      await federation.enqueue(item('f-1', 'PENDING', 1));
      await federation.update({ ...item('f-1', 'SENT', 1), updatedAt: sentAt });
      await federation.enqueue(item('f-2', 'FAILED', 2));
      await federation.enqueue(item('f-3', 'HELD', 3));

      const stored = new Map(
        (await queryAll(db, db.tables.main, 'FED')).map((entry) => [String(entry.sk), entry.ttl]),
      );
      expect(stored.get('f-1')).toBe(seconds(sentAt) + NINETY_DAYS_SECONDS);
      expect(stored.get('f-2')).toBeUndefined();
      expect(stored.get('f-3')).toBeUndefined();
    });

    it('取り込みログ（設備ごと・設備なし）・ハウス別の取り込みの記録に、ログの開始日時の 90 日後の TTL を付ける。取り込み元・設備の一覧には付けない', async () => {
      const database = createDynamoTestDatabase();
      await database.ready;
      const db = { client: database.client, tables: database.tables };
      const { ingestion } = createDynamoRepositories(db);
      const startedAt = '2026-10-09T01:00:00.000Z';
      const base = {
        sourceId: 'robot',
        startedAt,
        finishedAt: startedAt,
        result: 'SUCCESS' as const,
        filesProcessed: 1,
        recordCount: 1,
        rejectedCount: 0,
        attempts: 1,
      };

      await ingestion.addLog({
        ...base,
        logId: 'l-1',
        equipmentId: toEquipmentId('ROBOT-T1'),
        facilities: [{ facilityId: 'HOUSE-T1', result: 'SUCCESS', recordCount: 1 }],
      });
      await ingestion.addLog({ ...base, logId: 'l-2' });

      const expected = seconds(startedAt) + NINETY_DAYS_SECONDS;
      expect(
        (await queryAll(db, db.tables.main, 'ILOGE#ROBOT-T1')).map((entry) => entry.ttl),
      ).toEqual([expected]);
      expect(
        (await queryAll(db, db.tables.main, 'ILOGF#HOUSE-T1')).map((entry) => entry.ttl),
      ).toEqual([expected]);
      expect((await queryAll(db, db.tables.main, 'ILOG#robot')).map((entry) => entry.ttl)).toEqual([
        expected,
      ]);
      expect((await queryAll(db, db.tables.main, 'ILOGSRC')).map((entry) => entry.ttl)).toEqual([
        undefined,
      ]);
    });
  });
});

describe('取り込み（DynamoDB）', () => {
  const log = (logId: string, sourceId: string, startedAt: string, recordCount = 1) => ({
    logId,
    sourceId,
    startedAt,
    finishedAt: startedAt,
    result: 'SUCCESS' as const,
    filesProcessed: 1,
    recordCount,
    rejectedCount: 0,
    attempts: 1,
  });

  it('取り込み済みファイルの記録は、ファイルごとに 1 件だけ持つ（版が変わっても、項目が増えない）', async () => {
    const database = createDynamoTestDatabase();
    await database.ready;
    const { ingestion } = createDynamoRepositories({
      client: database.client,
      tables: database.tables,
    });
    const base = { sourceId: 'robot', fetchedAt: '2026-10-09T01:00:00.000Z', recordCount: 1 };
    for (const hash of ['h1', 'h2', 'h3']) {
      await ingestion.recordFile({
        ...base,
        fileId: 'a.json',
        contentHash: hash,
        result: 'SUCCESS',
      });
    }
    await ingestion.recordFile({ ...base, fileId: 'b.json', contentHash: 'h3', result: 'FAILURE' });

    const items = await queryAll(
      { client: database.client, tables: database.tables },
      database.tables.main,
      'SRC#robot',
    );

    expect(items).toHaveLength(2);
    expect((await ingestion.findIngestedFile('robot', 'a.json', 'h3'))?.fileId).toBe('a.json');
    expect(await ingestion.findIngestedFile('robot', 'a.json', 'h1')).toBeUndefined();
    expect(await ingestion.findIngestedFile('robot', 'c.json', 'h3')).toBeUndefined();
  });

  it('取り込み元の最終の開始日時は、古い日時で戻らない。設備ごとの最終の実行は、設備ごとの 1 件を、古い実行で戻さずに上書きする', async () => {
    const { ingestion } = await setup();

    await ingestion.recordSourceStarted('robot', new Date('2026-10-09T02:00:00.000Z'));
    await ingestion.recordSourceStarted('robot', new Date('2026-10-09T01:00:00.000Z'));
    const run = (minute: number, result: 'SUCCESS' | 'FAILURE', dataIngested: boolean) => ({
      equipmentId: 'ROBOT-T1',
      startedAt: new Date(`2026-10-09T02:0${String(minute)}:00.000Z`),
      finishedAt: new Date(`2026-10-09T02:0${String(minute)}:30.000Z`),
      result,
      dataIngested,
    });
    await ingestion.recordEquipmentRuns([run(4, 'SUCCESS', true)]);
    await ingestion.recordEquipmentRuns([run(2, 'FAILURE', false)]);
    await ingestion.recordEquipmentRuns([run(6, 'FAILURE', false)]);

    expect(await ingestion.lastStartedAt('robot')).toEqual(new Date('2026-10-09T02:00:00.000Z'));
    expect((await ingestion.listEquipmentRuns()).get('ROBOT-T1')).toEqual({
      startedAt: new Date('2026-10-09T02:06:00.000Z'),
      finishedAt: new Date('2026-10-09T02:06:30.000Z'),
      result: 'FAILURE',
      lastSucceededAt: new Date('2026-10-09T02:04:30.000Z'),
      lastDataAt: new Date('2026-10-09T02:04:30.000Z'),
    });
  });

  it('設備ごとのログは、設備ごとのパーティションに持ち、設備のないログ（取り込み元単位）と合わせて、新しい順にページを送れる。取り込み元で絞り込める', async () => {
    const { ingestion } = await setup();
    const withEquipment = (
      logId: string,
      sourceId: string,
      startedAt: string,
      equipmentId?: string,
    ) => ({
      ...log(logId, sourceId, startedAt),
      ...(equipmentId === undefined ? {} : { equipmentId: toEquipmentId(equipmentId) }),
    });
    // 設備ごとの最終の実行（設備のパーティションの一覧の元）を、先に記録する
    const started = new Date('2026-10-09T00:00:00.000Z');
    await ingestion.recordEquipmentRuns(
      ['ROBOT-T1', 'ROBOT-T2', 'SENSOR-T1'].map((equipmentId) => ({
        equipmentId,
        startedAt: started,
        finishedAt: started,
        result: 'SUCCESS' as const,
        dataIngested: false,
      })),
    );
    await ingestion.addLog(withEquipment('l-1', 'robot', '2026-10-09T01:00:00.000Z', 'ROBOT-T1'));
    await ingestion.addLog(withEquipment('l-2', 'robot', '2026-10-09T02:00:00.000Z', 'ROBOT-T2'));
    await ingestion.addLog(withEquipment('l-3', 'sensor', '2026-10-09T03:00:00.000Z', 'SENSOR-T1'));
    await ingestion.addLog(withEquipment('l-4', 'robot', '2026-10-09T04:00:00.000Z'));
    await ingestion.addLog(withEquipment('l-5', 'sensor', '2026-10-09T05:00:00.000Z', 'SENSOR-T1'));

    const first = await ingestion.listLogs({}, { limit: 3 });
    const second = await ingestion.listLogs(
      {},
      { limit: 3, cursor: first.nextCursor ?? undefined },
    );
    const robot = await ingestion.listLogs({ sourceId: 'robot' }, { limit: 10 });

    expect(first.items.map((entry) => entry.logId)).toEqual(['l-5', 'l-4', 'l-3']);
    expect(second.items.map((entry) => entry.logId)).toEqual(['l-2', 'l-1']);
    expect(second.nextCursor).toBeNull();
    expect(robot.items.map((entry) => [entry.logId, entry.equipmentId])).toEqual([
      ['l-4', undefined],
      ['l-2', 'ROBOT-T2'],
      ['l-1', 'ROBOT-T1'],
    ]);
  });

  it('取り込みログは、取り込み元をまたいで、カーソルでページを送れる（新しい順）。取り込み元で絞ってもページを送れる', async () => {
    const { ingestion } = await setup();
    await ingestion.addLog(log('l-1', 'robot', '2026-10-09T01:00:00.000Z'));
    await ingestion.addLog(log('l-2', 'sensor', '2026-10-09T02:00:00.000Z'));
    await ingestion.addLog(log('l-3', 'robot', '2026-10-09T03:00:00.000Z'));
    await ingestion.addLog(log('l-4', 'sensor', '2026-10-09T04:00:00.000Z'));

    const first = await ingestion.listLogs({}, { limit: 3 });
    const second = await ingestion.listLogs(
      {},
      { limit: 3, cursor: first.nextCursor ?? undefined },
    );
    const robotFirst = await ingestion.listLogs({ sourceId: 'robot' }, { limit: 1 });
    const robotSecond = await ingestion.listLogs(
      { sourceId: 'robot' },
      { limit: 1, cursor: robotFirst.nextCursor ?? undefined },
    );

    expect(first.items.map((entry) => entry.logId)).toEqual(['l-4', 'l-3', 'l-2']);
    expect(second.items.map((entry) => entry.logId)).toEqual(['l-1']);
    expect(robotFirst.items.map((entry) => entry.logId)).toEqual(['l-3']);
    expect(robotSecond.items.map((entry) => entry.logId)).toEqual(['l-1']);
    expect(robotSecond.nextCursor).toBeNull();
  });

  it('取り込みログは、期間の範囲の外を指すカーソル（上端より後・下端より前）を、入力不正にする（設備を指定した場合）', async () => {
    const { ingestion } = await setup();
    const equipmentId = toEquipmentId('ROBOT-T1');
    for (const hour of [1, 2, 3, 4, 5]) {
      await ingestion.addLog({
        ...log(`l-${hour}`, 'robot', `2026-10-09T0${hour}:00:00.000Z`),
        equipmentId,
      });
    }
    const filter = {
      equipment: { equipmentId, sourceId: 'robot' },
      from: new Date('2026-10-09T02:00:00.000Z'),
      to: new Date('2026-10-09T04:00:00.000Z'),
    };

    for (const outside of ['2026-10-09T05:00:00.000Z#l-5', '2026-10-09T01:00:00.000Z#l-1']) {
      await expect(
        ingestion.listLogs(filter, { limit: 2, cursor: encodeKeyCursor([outside]) }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    const inside = await ingestion.listLogs(filter, {
      limit: 2,
      cursor: encodeKeyCursor(['2026-10-09T03:00:00.000Z#l-3']),
    });
    expect(inside.items.map((entry) => entry.logId)).toEqual(['l-2']);
  });

  describe('取り込みログの書き込みの失敗（ログ本体・ハウス別の記録・登録を、一緒に書く）', () => {
    const logOf = (logId: string, extra: Record<string, unknown> = {}) => ({
      logId,
      sourceId: 'robot',
      startedAt: '2026-10-09T01:00:00.000Z',
      finishedAt: '2026-10-09T01:00:00.000Z',
      result: 'SUCCESS' as const,
      filesProcessed: 1,
      recordCount: 1,
      rejectedCount: 0,
      attempts: 1,
      ...extra,
    });
    const facilities = (count: number) =>
      Array.from({ length: count }, (_unused, index) => ({
        facilityId: `HOUSE-${String(index).padStart(3, '0')}`,
        result: 'SUCCESS' as const,
        recordCount: 1,
      }));

    async function failingSetup(shouldFail: (key: string) => boolean) {
      const database = createDynamoTestDatabase();
      await database.ready;
      const db = { client: database.client, tables: database.tables };
      const failing = withFailingWrites(database.client, shouldFail);
      const { ingestion } = createDynamoRepositories({ ...db, client: failing.client });
      return { ingestion, db, transactionSizes: failing.transactionSizes };
    }
    const partitionSize = async (db: Database, pk: string) =>
      (await queryAll(db, db.tables.main, pk)).length;

    it('取り込み元のログで、ハウス別の記録の書き込みが失敗したら、ログ本体も登録も残さない（エラーを返す）', async () => {
      const { ingestion, db } = await failingSetup((key) => key.startsWith('ILOGF#HOUSE-002'));

      await expect(ingestion.addLog(logOf('l-1', { facilities: facilities(3) }))).rejects.toThrow();

      expect(await partitionSize(db, 'ILOG#robot')).toBe(0);
      expect(await partitionSize(db, 'ILOGF#HOUSE-000')).toBe(0);
      expect(await partitionSize(db, 'ILOGSRC')).toBe(0);
    });

    it('取り込み元のログで、登録の書き込みが失敗したら、ログ本体もハウス別の記録も残さない', async () => {
      const { ingestion, db } = await failingSetup((key) => key.startsWith('ILOGSRC#'));

      await expect(ingestion.addLog(logOf('l-1', { facilities: facilities(1) }))).rejects.toThrow();

      expect(await partitionSize(db, 'ILOG#robot')).toBe(0);
      expect(await partitionSize(db, 'ILOGF#HOUSE-000')).toBe(0);
      expect((await ingestion.listLogs({}, { limit: 10 })).items).toEqual([]);
    });

    it('設備のログで、設備の登録の書き込みが失敗したら、ログ本体もハウス別の記録も残さない', async () => {
      const { ingestion, db } = await failingSetup((key) => key.startsWith('ILOGEQ#'));

      await expect(
        ingestion.addLog(
          logOf('l-1', { equipmentId: toEquipmentId('ROBOT-T1'), facilities: facilities(1) }),
        ),
      ).rejects.toThrow();

      expect(await partitionSize(db, 'ILOGE#ROBOT-T1')).toBe(0);
      expect(await partitionSize(db, 'ILOGF#HOUSE-000')).toBe(0);
    });

    it('成功すれば、ログ本体・ハウス別の記録・登録が、1 回のトランザクションで書かれ、一覧・ハウス別・設備ごとのどれにも出る', async () => {
      const { ingestion, transactionSizes } = await failingSetup(() => false);

      await ingestion.addLog(logOf('l-1', { facilities: facilities(2) }));
      await ingestion.addLog(
        logOf('l-2', {
          startedAt: '2026-10-09T02:00:00.000Z',
          equipmentId: toEquipmentId('ROBOT-T1'),
          facilities: facilities(1),
        }),
      );

      expect(transactionSizes()).toEqual([4, 3]);
      expect(
        (await ingestion.listLogs({}, { limit: 10 })).items.map((entry) => entry.logId),
      ).toEqual(['l-2', 'l-1']);
      expect(
        (await ingestion.listFacilityLogs(['HOUSE-000'], { limit: 10 })).items.map(
          (entry) => entry.logId,
        ),
      ).toEqual(['l-2', 'l-1']);
    });

    it('同じハウスが 2 回あっても、エラーにならず、ハウス別の記録は 1 件（あとの内容）', async () => {
      const { ingestion } = await failingSetup(() => false);

      await ingestion.addLog(
        logOf('l-1', {
          facilities: [
            { facilityId: 'HOUSE-A', result: 'SUCCESS', recordCount: 1 },
            { facilityId: 'HOUSE-A', result: 'FAILURE', recordCount: 2 },
          ],
        }),
      );

      const stored = (await ingestion.listFacilityLogs(['HOUSE-A'], { limit: 10 })).items;
      expect(stored.map((entry) => [entry.result, entry.recordCount])).toEqual([['FAILURE', 2]]);
    });

    it('ハウスが 98 件（トランザクションの上限 100 件から、ログ本体と登録を引いた件数）なら、1 回のトランザクションで書く', async () => {
      const { ingestion, db, transactionSizes } = await failingSetup(() => false);

      await ingestion.addLog(logOf('l-1', { facilities: facilities(98) }));

      expect(transactionSizes()).toEqual([100]);
      expect(await partitionSize(db, 'ILOG#robot')).toBe(1);
    });

    it('ハウスが 98 件を超えるときは、ログ本体・登録・ハウス別の記録の先頭 98 件を先に書き、残りを続けて書く。すべてのハウス別の記録が残る', async () => {
      const { ingestion, db, transactionSizes } = await failingSetup(() => false);

      await ingestion.addLog(logOf('l-1', { facilities: facilities(250) }));

      expect(transactionSizes()).toEqual([100, 100, 52]);
      const stored = await ingestion.listFacilityLogs(
        facilities(250).map((entry) => entry.facilityId),
        { limit: 500 },
      );
      expect(stored.items).toHaveLength(250);
      expect(await partitionSize(db, 'ILOGSRC')).toBe(1);
    });

    it('ハウスが 98 件を超えて、続きの書き込みが失敗しても、ログ本体と登録は残り、一覧から欠けない', async () => {
      const { ingestion } = await failingSetup((key) => key.startsWith('ILOGF#HOUSE-120'));

      await expect(
        ingestion.addLog(logOf('l-1', { facilities: facilities(150) })),
      ).rejects.toThrow();

      expect(
        (await ingestion.listLogs({}, { limit: 10 })).items.map((entry) => entry.logId),
      ).toEqual(['l-1']);
    });
  });
});

describe('変更履歴・手動入力（DynamoDB）', () => {
  it('変更履歴は、絞り込みの結果で、ページを送れる。範囲が空なら、何も返さない', async () => {
    const { auditLogs } = await setup();
    for (const hour of [1, 2, 3, 4, 5]) {
      await auditLogs.add({
        auditId: `a-${hour}`,
        operation: 'UPDATE',
        actor: hour % 2 === 0 ? OTHER_USER : USER,
        occurredAt: `2026-10-09T0${hour}:00:00.000Z`,
        targetType: 'manual-entry',
        targetId: 'e-1',
      });
    }
    const ids = async (direction: 'asc' | 'desc') => {
      const returned: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await auditLogs.list({ actor: USER, direction }, { limit: 2, cursor });
        returned.push(...page.items.map((entry) => entry.auditId));
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return returned;
    };

    expect(await ids('desc')).toEqual(['a-5', 'a-3', 'a-1']);
    expect(await ids('asc')).toEqual(['a-1', 'a-3', 'a-5']);
    // 対象の ID: 読んだ後に絞る。対象の履歴が少なくても、ページを送れる
    await auditLogs.add({
      auditId: 'a-6',
      operation: 'DELETE',
      actor: USER,
      occurredAt: '2026-10-09T06:00:00.000Z',
      targetType: 'manual-entry',
      targetId: 'e-2',
    });
    const byTarget = await auditLogs.list({ targetId: 'e-2' }, { limit: 1 });
    expect(byTarget.items.map((entry) => entry.auditId)).toEqual(['a-6']);
    expect(byTarget.nextCursor).toBeNull();
    const firstByTarget = await auditLogs.list(
      { targetType: 'manual-entry', targetId: 'e-1' },
      { limit: 2 },
    );
    expect(firstByTarget.items.map((entry) => entry.auditId)).toEqual(['a-5', 'a-4']);
    expect(firstByTarget.nextCursor).not.toBeNull();
    expect((await auditLogs.list({ targetId: 'none' }, { limit: 5 })).items).toEqual([]);
    expect(
      (
        await auditLogs.list(
          { from: new Date('2026-10-09T05:00:00.000Z'), to: new Date('2026-10-09T01:00:00.000Z') },
          { limit: 5 },
        )
      ).items,
    ).toEqual([]);
  });

  it('変更履歴は、期間の範囲の外を指すカーソル（上端より後・下端より前）を、入力不正にする。範囲の中のカーソルは使える', async () => {
    const { auditLogs } = await setup();
    for (const hour of [1, 2, 3, 4, 5]) {
      await auditLogs.add({
        auditId: `a-${hour}`,
        operation: 'UPDATE',
        actor: USER,
        occurredAt: `2026-10-09T0${hour}:00:00.000Z`,
        targetType: 'manual-entry',
        targetId: 'e-1',
      });
    }
    const filter = {
      from: new Date('2026-10-09T02:00:00.000Z'),
      to: new Date('2026-10-09T04:00:00.000Z'),
      direction: 'desc' as const,
    };

    for (const outside of ['2026-10-09T05:00:00.000Z#a-5', '2026-10-09T01:00:00.000Z#a-1']) {
      await expect(
        auditLogs.list(filter, { limit: 2, cursor: encodeKeyCursor([outside]) }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    const inside = await auditLogs.list(filter, {
      limit: 2,
      cursor: encodeKeyCursor(['2026-10-09T03:00:00.000Z#a-3']),
    });
    expect(inside.items.map((entry) => entry.auditId)).toEqual(['a-2']);
  });

  it('手動入力は、計測日時を変えて保存しても、1 件のまま（古い位置を残さない）', async () => {
    const { manualEntries } = await setup();
    const entry = {
      entryId: 'e-1',
      equipmentId: ROBOT_ID,
      category: 'OPERABILITY' as const,
      observedAt: '2026-10-09T01:00:00.000Z',
      items: { operationMinutes: 5 },
      enteredBy: USER,
      createdAt: '2026-10-09T01:00:00.000Z',
      updatedAt: '2026-10-09T01:00:00.000Z',
      isDeleted: false,
    };

    await manualEntries.save(entry);
    await manualEntries.save({ ...entry, observedAt: '2026-10-09T05:00:00.000Z' });
    await manualEntries.save({ ...entry, observedAt: '2026-10-09T05:00:00.000Z', note: 'メモ' });

    const all = await manualEntries.list({}, { limit: 10 });
    expect(all.items.map((item) => [item.entryId, item.observedAt, item.note])).toEqual([
      ['e-1', '2026-10-09T05:00:00.000Z', 'メモ'],
    ]);
    expect((await manualEntries.get('e-1'))?.observedAt).toBe('2026-10-09T05:00:00.000Z');
    expect(
      (await manualEntries.list({ to: new Date('2026-10-09T02:00:00.000Z') }, { limit: 10 })).items,
    ).toEqual([]);
  });
});

describe('手動入力の不可分な書き込み（DynamoDB。commitWrite）', () => {
  const AT = '2026-10-09T01:00:00.000Z';
  const entryOf = (entryId: string): ManualEntry => ({
    entryId,
    equipmentId: ROBOT_ID,
    category: 'OPERABILITY',
    observedAt: AT,
    items: { operationMinutes: 5 },
    enteredBy: USER,
    createdAt: AT,
    updatedAt: AT,
    isDeleted: false,
  });
  const observationOf = (entryId: string, itemKey: string): Observation => ({
    ...observation({ itemKey: 'operationMinutes', value: 5, observedAt: AT, source: 'MANUAL' }),
    itemKey,
    manualEntryId: entryId,
  });
  async function dbSetup() {
    const database = createDynamoTestDatabase();
    await database.ready;
    const db: Database = { client: database.client, tables: database.tables };
    return { db, repositories: createDynamoRepositories(db) };
  }
  const registryKeys = async (db: Database): Promise<string[]> => {
    const item = await getItem(db, db.tables.main, { pk: 'OBSREG', sk: ROBOT_ID });
    return item === undefined ? [] : [...(item.ik as Set<string>)];
  };

  it('トランザクションの上限（100 件）を超える書き込みは、RangeError で拒否し、一覧・最終の受信日時を進めない', async () => {
    const { db, repositories } = await dbSetup();

    await expect(
      repositories.manualEntries.commitWrite({
        entry: entryOf('e-1'),
        observations: Array.from({ length: 101 }, (_unused, index) =>
          observationOf('e-1', `item${String(index)}`),
        ),
        federationItems: [],
      }),
    ).rejects.toBeInstanceOf(RangeError);

    expect(await registryKeys(db)).toEqual([]);
    expect(await repositories.observations.latestReceivedAt([ROBOT_ID])).toBeNull();
    expect(await repositories.manualEntries.get('e-1')).toBeUndefined();
  });

  it('一意キーが、ほかの入力と重なる書き込みは、拒否し、一覧・最終の受信日時を進めない', async () => {
    const { db, repositories } = await dbSetup();
    await repositories.manualEntries.commitWrite({
      entry: entryOf('e-1'),
      observations: [observationOf('e-1', 'operationMinutes')],
      federationItems: [],
    });

    await expect(
      repositories.manualEntries.commitWrite({
        entry: entryOf('e-2'),
        observations: [
          observationOf('e-2', 'operationStepCount'),
          observationOf('e-2', 'operationMinutes'),
        ],
        federationItems: [],
      }),
    ).rejects.toMatchObject({ name: 'ManualEntryKeyConflictError' });

    expect(await registryKeys(db)).toEqual(['operationMinutes']);
  });

  it('同じ ClientRequestToken・同じ内容の再送は、二重に書かず成功する（応答だけが失われた再送）。別のトークンなら、条件の不成立になる', async () => {
    const { db } = await dbSetup();
    const put = [
      {
        Put: {
          TableName: db.tables.main,
          Item: { pk: 'TOKEN-TEST', sk: 'A', n: 1 },
          ConditionExpression: 'attribute_not_exists(pk)',
        },
      },
    ];

    await transactWrite(db, put, 'token-test-0001');
    await transactWrite(db, put, 'token-test-0001');
    await expect(transactWrite(db, put, 'token-test-0002')).rejects.toMatchObject({
      name: 'TransactionCanceledException',
    });
  });
});

describe('テーブルの作成・組み立て（DynamoDB）', () => {
  it('テーブルの作成は、すでにあれば、そのまま使う。消すのは、なくても失敗しない', async () => {
    const options = dynamoTestClientOptions();
    const tables = { observations: 'testtablesadminobs', main: 'testtablesadminmain' };

    await createTables(options, tables);
    await createTables(options, tables);

    await expect(deleteTables(options, [tables])).resolves.toBeUndefined();
    await expect(deleteTables(options, [tables])).resolves.toBeUndefined();
  });

  it('PERSISTENCE=dynamodb（接続先を指定）: 起動時にテーブルを作り、初期データを用意する', async () => {
    const options = dynamoTestClientOptions();
    const tables = { observations: 'testcontainerobs', main: 'testcontainermain' };
    const config = parseConfig({
      APP_MODE: 'test',
      PERSISTENCE: 'dynamodb',
      DYNAMODB_OBSERVATIONS_TABLE: tables.observations,
      DYNAMODB_MAIN_TABLE: tables.main,
      DYNAMODB_ENDPOINT: options.endpoint,
      INITIAL_USER_ID: 'first-user',
      INITIAL_USER_NAME: '最初のユーザー',
      INITIAL_USER_PASSWORD: 'Dummy-Passw0rd-1',
    });
    const container = createContainer(config);

    try {
      await container.initialize();
      await container.initialize();

      expect(await container.repositories.statusCodes.list()).toHaveLength(8);
      expect(await container.repositories.users.list()).toHaveLength(1);
      expect(container.dev).toBeUndefined();
    } finally {
      container.close();
      await deleteTables(options, [tables]);
    }
  });
});
