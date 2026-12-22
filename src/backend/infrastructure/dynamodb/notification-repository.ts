/**
 * 通知の Repository（DynamoDB 実装）。通知の既読は、通知と利用者の組ごと（暫定。Q-018）。
 *
 * - 通知: `NOTIF` / `{作成日時}#{通知ID}`（新しい順に Query）。配信が未完了の間だけ、疎な GSI1（`UNDELIVERED`）に載る
 * - ポインタ: `NID#{通知ID}`（通知のソートキー）、`DEDUP#{重複抑制のキー}`（最新の通知のソートキー）。強い整合で引く
 * - 既読: `READ#{利用者}` / `{通知ID}`。通知の総数（`NOTIF_TOTAL`）と、利用者ごとの既読数（`READ#{利用者}`）は、
 *   カウンターで持つ。未読の件数は、その差（全件を数えない）。利用者が作られる前の通知も、未読に数える
 * - ハウスごとのカウンター: ハウスの通知の総数（`NFTOTAL#{ハウス}`）と、利用者ごとの、そのハウスの通知の既読数
 *   （`NFREAD#{ハウス}#{利用者}`）。閲覧範囲が限られる利用者の未読の件数は、割り当てたハウスの、その差の合計（全件を数えない）。
 *   全設備を閲覧できる利用者は、全体のカウンターの差（従来どおり）。通知の `facilityId`（作成時に固定）がない通知は、数えない
 * - 取り込みの失敗の項目（D-38）: `NFAIL#{重複抑制のキー}` / `S`（属性 `keys`。すでに通知した失敗の項目。回復したら削除）。強い整合で引く
 * - 通知の作成日時は、変えない（ソートキーに入っているため、更新では、作成時のソートキーを使う）
 */

import {
  NotificationMemoSchema,
  NotificationSchema,
  type Notification,
} from '@smart-farm/shared/schemas/notification';
import { needsWebPushDelivery } from '../../domain/notification-delivery.ts';
import type {
  NotificationListFilter,
  NotificationRepository,
  NotificationWithReadState,
  Page,
  StatusChangeNotificationTime,
} from '../../application/ports/repositories.ts';
import { decodeKeyCursor, encodeKeyCursor } from './key-cursor.ts';
import { instantKey, timedSortKey, upperBoundOf } from './keys.ts';
import { counterAdd, counterSet, mainAggregate, readCounters } from './main-table.ts';
import {
  batchGetItems,
  deleteItem,
  getItem,
  isTransactionConditionFailed,
  putItem,
  queryAll,
  queryItems,
  queryPages,
  retryOnTransactionConflict,
  transactWrite,
  type Database,
  type Item,
  type TransactItem,
} from './operations.ts';
import { MAIN_INDEX_1 } from './table-schema.ts';

const NOTIFICATION = 'NOTIF';
const UNDELIVERED = 'UNDELIVERED';
const TOTAL_COUNTER = 'NOTIF_TOTAL';
/** 一括既読で、1 回のトランザクションにまとめる通知の数（1 回の上限 100 操作に、カウンターの 2 項目を含めて、収まる）。 */
const READ_CHUNK_SIZE = 25;
/** 通知の一覧で、1 回の Query で読む件数。 */
const LIST_PAGE_SIZE = 100;

const idPartition = (notificationId: string): string => `NID#${notificationId}`;
const dedupPartition = (dedupKey: string): string => `DEDUP#${dedupKey}`;
const failureKeysPartition = (dedupKey: string): string => `NFAIL#${dedupKey}`;
const FAILURE_KEYS_SORT_KEY = 'S';
const readPartition = (userId: string): string => `READ#${userId}`;
const readCounter = (userId: string): string => `READ#${userId}`;
/** ハウスごとのカウンター。 */
const facilityTotalCounter = (facilityId: string): string => `NFTOTAL#${facilityId}`;
const facilityReadCounter = (facilityId: string, userId: string): string =>
  `NFREAD#${facilityId}#${userId}`;
/** 通知のメモ: `NMEMO#{通知ID}` / `{作成日時}#{メモID}`（入力の古い順に Query）。件数は、カウンター `NMEMO#{通知ID}`。 */
const memoPartition = (notificationId: string): string => `NMEMO#${notificationId}`;
const memoCounter = (notificationId: string): string => `NMEMO#${notificationId}`;

function matchesFilter(
  notification: Notification,
  isRead: boolean,
  filter: NotificationListFilter,
): boolean {
  if (filter.kind !== undefined && notification.kind !== filter.kind) {
    return false;
  }
  if (
    filter.facilityIds !== undefined &&
    (notification.facilityId === undefined || !filter.facilityIds.includes(notification.facilityId))
  ) {
    return false;
  }
  if (filter.readState === 'READ' && !isRead) {
    return false;
  }
  return !(filter.readState === 'UNREAD' && isRead);
}

export function createNotificationRepository(db: Database): NotificationRepository {
  const table = db.tables.main;
  const notifications = mainAggregate(db, NotificationSchema);
  const memos = mainAggregate(db, NotificationMemoSchema);

  /** 配信が未完了の通知だけが持つ、GSI1 のキー。 */
  const indexKeys = (notification: Notification, sortKey: string): Item =>
    needsWebPushDelivery(notification) ? { gsi1pk: UNDELIVERED, gsi1sk: sortKey } : {};

  async function pointedSortKey(partition: string): Promise<string | undefined> {
    const pointer = await getItem(db, table, { pk: partition, sk: 'P' });
    return pointer === undefined ? undefined : String(pointer.nsk);
  }

  async function getByPartition(partition: string): Promise<Notification | undefined> {
    const sortKey = await pointedSortKey(partition);
    return sortKey === undefined ? undefined : notifications.get(NOTIFICATION, sortKey);
  }

  /** 既読の記録（利用者 × 通知）の Put。すでに既読なら、条件が成立せず、トランザクション全体が取り消される。 */
  const readPut = (notificationId: string, userId: string, readAt: Date): TransactItem => ({
    Put: {
      TableName: table,
      Item: { pk: readPartition(userId), sk: notificationId, readAt: readAt.toISOString() },
      ConditionExpression: 'attribute_not_exists(pk)',
    },
  });

  /** 通知を既読にする（利用者ごとに、1 回だけ数える）。新しく既読にしたら true。競合は、再試行する。 */
  async function markReadOnce(
    notificationId: string,
    userId: string,
    readAt: Date,
    facilityId: string | undefined,
  ): Promise<boolean> {
    try {
      await retryOnTransactionConflict(() =>
        transactWrite(db, [
          readPut(notificationId, userId, readAt),
          counterAdd(db, readCounter(userId), 1),
          ...(facilityId === undefined
            ? []
            : [counterAdd(db, facilityReadCounter(facilityId, userId), 1)]),
        ]),
      );
      return true;
    } catch (error) {
      if (isTransactionConditionFailed(error)) {
        return false;
      }
      throw error;
    }
  }

  /** 通知のページを、新しい順に読み、利用者ごとの既読を付ける。`until` があれば、その日時以前（ちょうどを含む）だけを読む。 */
  async function* newestFirst(
    userId: string,
    startAfter: Item | undefined,
    until?: Date,
  ): AsyncGenerator<{ readonly sortKey: string; readonly entry: NotificationWithReadState }> {
    for await (const items of queryPages(db, {
      table,
      hashName: 'pk',
      hashValue: NOTIFICATION,
      sortName: 'sk',
      upper: until === undefined ? undefined : upperBoundOf(instantKey(until.toISOString())),
      forward: false,
      pageSize: LIST_PAGE_SIZE,
      consistent: true,
      startAfter,
    })) {
      const parsed = items.map((item) => ({
        sortKey: String(item.sk),
        notification: notifications.parse(item),
      }));
      const reads = new Set(
        (
          await batchGetItems(
            db,
            table,
            parsed.map(({ notification }) => ({
              pk: readPartition(userId),
              sk: notification.notificationId,
            })),
          )
        ).map((read) => String(read.sk)),
      );
      for (const { sortKey, notification } of parsed) {
        yield { sortKey, entry: { notification, isRead: reads.has(notification.notificationId) } };
      }
    }
  }

  /** 絞り込みの範囲（`until` 以前を含む）の、未読の通知（識別子と、ハウス）。既読だけの範囲（`readState=READ`）は、なし。 */
  async function unreadIn(
    userId: string,
    filter: NotificationListFilter,
  ): Promise<{ notificationId: string; facilityId: string | undefined }[]> {
    const unread: { notificationId: string; facilityId: string | undefined }[] = [];
    if (filter.readState === 'READ') {
      return unread;
    }
    for await (const found of newestFirst(userId, undefined, filter.until)) {
      if (!found.entry.isRead && matchesFilter(found.entry.notification, false, filter)) {
        unread.push({
          notificationId: found.entry.notification.notificationId,
          facilityId: found.entry.notification.facilityId,
        });
      }
    }
    return unread;
  }

  /**
   * 同じハウスの通知を、1 回のトランザクションで、まとめて既読にする（カウンターは、件数の分を 1 回で加算する）。
   * 一部がすでに既読のとき（別の操作が先に既読にした）は、取り消されるため、1 件ずつ確かめ直す。新しく既読にした件数を返す。
   */
  async function markReadChunk(
    notificationIds: readonly string[],
    userId: string,
    readAt: Date,
    facilityId: string | undefined,
  ): Promise<number> {
    try {
      await retryOnTransactionConflict(() =>
        transactWrite(db, [
          ...notificationIds.map((notificationId) => readPut(notificationId, userId, readAt)),
          counterAdd(db, readCounter(userId), notificationIds.length),
          ...(facilityId === undefined
            ? []
            : [counterAdd(db, facilityReadCounter(facilityId, userId), notificationIds.length)]),
        ]),
      );
      return notificationIds.length;
    } catch (error) {
      if (!isTransactionConditionFailed(error)) {
        throw error;
      }
      let marked = 0;
      for (const notificationId of notificationIds) {
        if (await markReadOnce(notificationId, userId, readAt, facilityId)) {
          marked += 1;
        }
      }
      return marked;
    }
  }

  /**
   * 新しい通知を追加する（通知・ID のポインタ・カウンター・重複抑制のポインタを、1 回のトランザクションで書く）。
   * `suppressedSince`（ISO 8601）があるときは、重複抑制のポインタに、「同じキーの最新の通知が、これより新しくない」
   * 条件を付ける。条件が成立しなければ、トランザクション全体が取り消され、条件の不成立の例外になる。
   * ポインタの `at`（最新の通知の作成日時）がない旧データは、抑制なしとして扱う。
   */
  async function addNew(notification: Notification, suppressedSince: string | undefined) {
    // 同時の追加がカウンターに競合したときは、読み取りからやり直して、再試行する
    await retryOnTransactionConflict(async () => {
      const sortKey = timedSortKey(notification.createdAt, notification.notificationId);
      const pointer = { nsk: sortKey };
      // 重複抑制のキーの最新は、新しいほうを残す（再試行のたびに、読み直す）
      const latestDedup = await pointedSortKey(dedupPartition(notification.dedupKey));
      const dedupPut: TransactItem = {
        Put: {
          TableName: table,
          Item: {
            pk: dedupPartition(notification.dedupKey),
            sk: 'P',
            ...pointer,
            at: notification.createdAt,
          },
          ...(suppressedSince === undefined
            ? {}
            : {
                ConditionExpression:
                  'attribute_not_exists(pk) OR attribute_not_exists(#at) OR #at <= :since',
                ExpressionAttributeNames: { '#at': 'at' },
                ExpressionAttributeValues: { ':since': suppressedSince },
              }),
        },
      };
      const operations: TransactItem[] = [
        notifications.putOperation(
          NOTIFICATION,
          sortKey,
          notification,
          indexKeys(notification, sortKey),
        ),
        {
          Put: {
            TableName: table,
            Item: { pk: idPartition(notification.notificationId), sk: 'P', ...pointer },
          },
        },
        counterAdd(db, TOTAL_COUNTER, 1),
        ...(notification.facilityId === undefined
          ? []
          : [counterAdd(db, facilityTotalCounter(notification.facilityId), 1)]),
        ...(suppressedSince !== undefined || latestDedup === undefined || latestDedup <= sortKey
          ? [dedupPut]
          : []),
      ];
      await transactWrite(db, operations);
    });
  }

  const repository: NotificationRepository = {
    async rebuildFacilityIndex({ facilityOf, userIds, dryRun }) {
      // 1. 通知を全件読み、ハウスのない通知に、ハウスを補う。ハウスごとの通知の総数を数える
      const facilityByNotification = new Map<string, string>();
      const totals = new Map<string, number>();
      let scanned = 0;
      let assigned = 0;
      for await (const item of queryItems(db, {
        table,
        hashName: 'pk',
        hashValue: NOTIFICATION,
        sortName: 'sk',
        forward: true,
        pageSize: LIST_PAGE_SIZE,
        consistent: true,
      })) {
        const notification = notifications.parse(item);
        scanned += 1;
        const facilityId = notification.facilityId ?? facilityOf(notification);
        if (facilityId === undefined) {
          continue;
        }
        facilityByNotification.set(notification.notificationId, facilityId);
        totals.set(facilityId, (totals.get(facilityId) ?? 0) + 1);
        if (notification.facilityId === undefined) {
          assigned += 1;
          if (!dryRun) {
            await repository.update({ ...notification, facilityId });
          }
        }
      }
      // 2. 利用者ごとの、ハウスごとの既読数（既読の記録から）
      const reads = new Map<string, { facilityId: string; userId: string; count: number }>();
      for (const userId of userIds) {
        for (const read of await queryAll(db, table, readPartition(userId), { consistent: true })) {
          const facilityId = facilityByNotification.get(String(read.sk));
          if (facilityId === undefined) {
            continue;
          }
          const key = facilityReadCounter(facilityId, userId);
          reads.set(key, {
            facilityId,
            userId,
            count: (reads.get(key)?.count ?? 0) + 1,
          });
        }
      }
      // 3. カウンターを、絶対値で書く（通知がない・既読がない組は、0 にする）
      const counters: { name: string; value: number }[] = [];
      for (const [facilityId, total] of totals) {
        counters.push({ name: facilityTotalCounter(facilityId), value: total });
        for (const userId of userIds) {
          const name = facilityReadCounter(facilityId, userId);
          counters.push({ name, value: reads.get(name)?.count ?? 0 });
        }
      }
      if (!dryRun) {
        for (const { name, value } of counters) {
          await counterSet(db, name, value);
        }
      }
      return {
        notifications: scanned,
        assigned,
        counters: counters.length,
        facilities: totals.size,
        users: userIds.length,
      };
    },
    async add(notification) {
      if ((await pointedSortKey(idPartition(notification.notificationId))) !== undefined) {
        // 同じ識別子の通知は、上書きする（件数は増やさない）
        await repository.update(notification);
        return;
      }
      await addNew(notification, undefined);
    },
    async addUnlessSuppressed(notification, suppressedSince) {
      try {
        await addNew(notification, suppressedSince.toISOString());
        return true;
      } catch (error) {
        // 抑制の期間内に、同じキーの通知がある（重複抑制のポインタの条件が不成立）
        if (isTransactionConditionFailed(error)) {
          return false;
        }
        throw error;
      }
    },
    get: (notificationId) => getByPartition(idPartition(notificationId)),
    findLatestByDedupKey: (dedupKey) => getByPartition(dedupPartition(dedupKey)),
    async getIngestionFailureKeys(dedupKey) {
      const item = await getItem(db, table, {
        pk: failureKeysPartition(dedupKey),
        sk: FAILURE_KEYS_SORT_KEY,
      });
      return Array.isArray(item?.keys) ? item.keys.map(String) : [];
    },
    async setIngestionFailureKeys(dedupKey, keys) {
      const key = { pk: failureKeysPartition(dedupKey), sk: FAILURE_KEYS_SORT_KEY };
      if (keys.length === 0) {
        await deleteItem(db, table, key);
      } else {
        await putItem(db, table, { ...key, keys: [...keys] });
      }
    },
    async list(userId, filter, page): Promise<Page<NotificationWithReadState>> {
      const after = decodeKeyCursor(page.cursor, 1)?.[0];
      const collected: { sortKey: string; entry: NotificationWithReadState }[] = [];
      for await (const found of newestFirst(
        userId,
        after === undefined ? undefined : { pk: NOTIFICATION, sk: after },
        filter.until,
      )) {
        if (matchesFilter(found.entry.notification, found.entry.isRead, filter)) {
          collected.push(found);
          if (collected.length > page.limit) {
            break;
          }
        }
      }
      const items = collected.slice(0, page.limit);
      const last = items.at(-1);
      return {
        items: items.map((found) => found.entry),
        nextCursor:
          collected.length > page.limit && last !== undefined
            ? encodeKeyCursor([last.sortKey])
            : null,
      };
    },
    async unreadCount(userId, facilityIds) {
      if (facilityIds === undefined) {
        const counts = await readCounters(db, [TOTAL_COUNTER, readCounter(userId)]);
        return Math.max(
          0,
          (counts.get(TOTAL_COUNTER) ?? 0) - (counts.get(readCounter(userId)) ?? 0),
        );
      }
      if (facilityIds.length === 0) {
        return 0;
      }
      // 閲覧できるハウスごとの、総数と既読数の差の合計（全件を数えない）
      const counts = await readCounters(
        db,
        facilityIds.flatMap((facilityId) => [
          facilityTotalCounter(facilityId),
          facilityReadCounter(facilityId, userId),
        ]),
      );
      return facilityIds.reduce(
        (sum, facilityId) =>
          sum +
          Math.max(
            0,
            (counts.get(facilityTotalCounter(facilityId)) ?? 0) -
              (counts.get(facilityReadCounter(facilityId, userId)) ?? 0),
          ),
        0,
      );
    },
    async markRead(notificationId, userId, readAt) {
      const notification = await getByPartition(idPartition(notificationId));
      if (notification === undefined) {
        return false;
      }
      await markReadOnce(notificationId, userId, readAt, notification.facilityId);
      return true;
    },
    countUnread: async (userId, filter) => (await unreadIn(userId, filter)).length,
    async markAllRead(userId, filter, readAt) {
      const unread = await unreadIn(userId, filter);
      // ハウスごとに、まとめて既読にする。トランザクションは、すべて同じカウンター（利用者の既読数）を更新するため、
      // 並列にせず、順に実行する（並列にすると、同じ項目への同時のトランザクションが競合して取り消される）
      const byFacility = new Map<string | undefined, string[]>();
      for (const { notificationId, facilityId } of unread) {
        byFacility.set(facilityId, [...(byFacility.get(facilityId) ?? []), notificationId]);
      }
      let marked = 0;
      for (const [facilityId, notificationIds] of byFacility) {
        for (let start = 0; start < notificationIds.length; start += READ_CHUNK_SIZE) {
          marked += await markReadChunk(
            notificationIds.slice(start, start + READ_CHUNK_SIZE),
            userId,
            readAt,
            facilityId,
          );
        }
      }
      return marked;
    },
    async update(notification) {
      const sortKey = await pointedSortKey(idPartition(notification.notificationId));
      if (sortKey === undefined) {
        await repository.add(notification);
        return;
      }
      await notifications.put(
        NOTIFICATION,
        sortKey,
        notification,
        indexKeys(notification, sortKey),
      );
    },
    async listStatusChangeTimes(since) {
      // 通知は、1 つのパーティションに、作成日時順（`{日時}#{通知ID}`）で入っている。指定した日時より後（ちょうどは含めない）を、古い順に読む
      const times: StatusChangeNotificationTime[] = [];
      for await (const item of queryItems(db, {
        table,
        hashName: 'pk',
        hashValue: NOTIFICATION,
        sortName: 'sk',
        lower: upperBoundOf(instantKey(since.toISOString())),
        forward: true,
        pageSize: LIST_PAGE_SIZE,
        consistent: true,
      })) {
        const notification = notifications.parse(item);
        if (
          notification.kind === 'STATUS_CHANGE' &&
          notification.equipmentId !== undefined &&
          notification.viewpointId !== undefined
        ) {
          times.push({
            equipmentId: notification.equipmentId,
            viewpointId: notification.viewpointId,
            createdAt: notification.createdAt,
          });
        }
      }
      return times;
    },
    async addMemo(memo) {
      // メモの項目と件数のカウンターを、同時に書く（同時の追記でも、失われない。通知の項目は、書き換えない）
      await transactWrite(db, [
        memos.putOperation(
          memoPartition(memo.notificationId),
          timedSortKey(memo.createdAt, memo.memoId),
          memo,
        ),
        counterAdd(db, memoCounter(memo.notificationId), 1),
      ]);
    },
    async listMemos(notificationId) {
      return (await queryAll(db, table, memoPartition(notificationId), { consistent: true })).map(
        memos.parse,
      );
    },
    async memoCounts(notificationIds) {
      if (notificationIds.length === 0) {
        return new Map();
      }
      const counts = await readCounters(db, notificationIds.map(memoCounter));
      return new Map(notificationIds.map((id) => [id, counts.get(memoCounter(id)) ?? 0]));
    },
    async listUndelivered() {
      const found: Notification[] = [];
      for await (const item of queryItems(db, {
        table,
        index: MAIN_INDEX_1,
        hashName: 'gsi1pk',
        hashValue: UNDELIVERED,
        sortName: 'gsi1sk',
        forward: true,
        pageSize: 1000,
      })) {
        const notification = notifications.parse(item);
        // 索引は、更新のたびに付け替える。念のため、条件を、読み取り側でも確かめる
        if (needsWebPushDelivery(notification)) {
          found.push(notification);
        }
      }
      return found;
    },
  };

  return repository;
}
