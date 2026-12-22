/** 通知の Repository（ローカル実装）。通知の既読は、通知と利用者の組ごとに記録する。 */

import { z } from 'zod';
import {
  NotificationMemoSchema,
  NotificationSchema,
  type Notification,
} from '@smart-farm/shared/schemas/notification';
import type {
  NotificationListFilter,
  NotificationRepository,
  StatusChangeNotificationTime,
} from '../../../application/ports/repositories.ts';
import { needsWebPushDelivery } from '../../../domain/notification-delivery.ts';
import type { LocalStore } from '../local-store.ts';
import { paginated, readKey, saverOf } from './collection-helpers.ts';

const NotificationReadSchema = z.object({
  notificationId: z.string(),
  userId: z.string(),
  readAt: z.string(),
});

const IngestionFailureKeysSchema = z.object({
  dedupKey: z.string(),
  keys: z.array(z.string()),
});

function newestFirst<Item extends { createdAt: string }>(left: Item, right: Item): number {
  return right.createdAt.localeCompare(left.createdAt);
}

function matchesNotification(
  notification: Notification,
  isRead: boolean,
  filter: NotificationListFilter,
): boolean {
  if (filter.kind !== undefined && notification.kind !== filter.kind) {
    return false;
  }
  if (filter.until !== undefined && Date.parse(notification.createdAt) > filter.until.getTime()) {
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

export function createNotificationRepository(store: LocalStore): NotificationRepository {
  const notifications = store.collection(
    'notifications',
    NotificationSchema,
    (item) => item.notificationId,
  );
  const notificationReads = store.collection('notificationReads', NotificationReadSchema, (item) =>
    readKey(item.notificationId, item.userId),
  );
  const notificationMemos = store.collection(
    'notificationMemos',
    NotificationMemoSchema,
    (item) => item.memoId,
  );
  const ingestionFailureKeys = store.collection(
    'ingestionFailureKeys',
    IngestionFailureKeysSchema,
    (item) => item.dedupKey,
  );
  const isReadBy = (notification: Notification, userId: string): boolean =>
    notificationReads.get(readKey(notification.notificationId, userId)) !== undefined;

  return {
    add: saverOf(notifications),
    addUnlessSuppressed(notification, suppressedSince) {
      // await を挟まない同期の 1 ブロックで、判定と追加を行う（同時の呼び出しの間に、別の呼び出しが入らない）
      let latest: Notification | undefined;
      for (const item of notifications.values()) {
        if (
          item.dedupKey === notification.dedupKey &&
          (latest === undefined || newestFirst(item, latest) < 0)
        ) {
          latest = item;
        }
      }
      if (latest !== undefined && Date.parse(latest.createdAt) > suppressedSince.getTime()) {
        return Promise.resolve(false);
      }
      notifications.put(notification);
      return Promise.resolve(true);
    },
    rebuildFacilityIndex({ facilityOf, userIds, dryRun }) {
      // ローカルの実装は、ハウスごとのカウンターを持たない（件数は、通知から数える）。ハウスだけを補う
      let assigned = 0;
      const facilities = new Set<string>();
      const all = notifications.values();
      for (const item of all) {
        const facilityId = item.facilityId ?? facilityOf(item);
        if (facilityId !== undefined) {
          facilities.add(facilityId);
        }
        if (item.facilityId === undefined && facilityId !== undefined) {
          assigned += 1;
          if (!dryRun) {
            notifications.put({ ...item, facilityId });
          }
        }
      }
      return Promise.resolve({
        notifications: all.length,
        assigned,
        counters: 0,
        facilities: facilities.size,
        users: userIds.length,
      });
    },
    get: (notificationId) => Promise.resolve(notifications.get(notificationId)),
    findLatestByDedupKey(dedupKey) {
      // 最も新しい1件だけが必要なため、並べ替えず、1回の走査で求める
      let latest: Notification | undefined;
      for (const item of notifications.values()) {
        if (item.dedupKey === dedupKey && (latest === undefined || newestFirst(item, latest) < 0)) {
          latest = item;
        }
      }
      return Promise.resolve(latest);
    },
    getIngestionFailureKeys: (dedupKey) =>
      Promise.resolve(ingestionFailureKeys.get(dedupKey)?.keys ?? []),
    setIngestionFailureKeys(dedupKey, keys) {
      if (keys.length === 0) {
        ingestionFailureKeys.delete(dedupKey);
      } else {
        ingestionFailureKeys.put({ dedupKey, keys: [...keys] });
      }
      return Promise.resolve();
    },
    list(userId, filter, page) {
      const matched = notifications
        .values()
        .filter((item) => matchesNotification(item, isReadBy(item, userId), filter))
        .sort(
          (left, right) =>
            newestFirst(left, right) || left.notificationId.localeCompare(right.notificationId),
        )
        .map((notification) => ({ notification, isRead: isReadBy(notification, userId) }));
      return paginated(matched, page);
    },
    unreadCount: (userId, facilityIds) =>
      Promise.resolve(
        notifications
          .values()
          .filter(
            (item) =>
              !isReadBy(item, userId) &&
              matchesNotification(item, false, facilityIds === undefined ? {} : { facilityIds }),
          ).length,
      ),
    markRead(notificationId, userId, readAt) {
      if (notifications.get(notificationId) === undefined) {
        return Promise.resolve(false);
      }
      if (notificationReads.get(readKey(notificationId, userId)) === undefined) {
        notificationReads.put({ notificationId, userId, readAt: readAt.toISOString() });
      }
      return Promise.resolve(true);
    },
    countUnread: (userId, filter) =>
      Promise.resolve(
        notifications
          .values()
          .filter((item) => !isReadBy(item, userId) && matchesNotification(item, false, filter))
          .length,
      ),
    markAllRead(userId, filter, readAt) {
      let count = 0;
      for (const item of notifications.values()) {
        if (!isReadBy(item, userId) && matchesNotification(item, false, filter)) {
          notificationReads.put({
            notificationId: item.notificationId,
            userId,
            readAt: readAt.toISOString(),
          });
          count += 1;
        }
      }
      return Promise.resolve(count);
    },
    listStatusChangeTimes(since) {
      const times: StatusChangeNotificationTime[] = [];
      for (const item of notifications.values()) {
        if (
          item.kind === 'STATUS_CHANGE' &&
          item.equipmentId !== undefined &&
          item.viewpointId !== undefined &&
          Date.parse(item.createdAt) > since.getTime()
        ) {
          times.push({
            equipmentId: item.equipmentId,
            viewpointId: item.viewpointId,
            createdAt: item.createdAt,
          });
        }
      }
      return Promise.resolve(
        times.sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
      );
    },
    addMemo: saverOf(notificationMemos),
    listMemos: (notificationId) =>
      Promise.resolve(
        notificationMemos
          .values()
          .filter((item) => item.notificationId === notificationId)
          .sort(
            (left, right) =>
              left.createdAt.localeCompare(right.createdAt) ||
              left.memoId.localeCompare(right.memoId),
          ),
      ),
    memoCounts(notificationIds) {
      const counts = new Map(notificationIds.map((id) => [id, 0]));
      for (const item of notificationMemos.values()) {
        const count = counts.get(item.notificationId);
        if (count !== undefined) {
          counts.set(item.notificationId, count + 1);
        }
      }
      return Promise.resolve(counts);
    },
    update: saverOf(notifications),
    listUndelivered: () => Promise.resolve(notifications.values().filter(needsWebPushDelivery)),
  };
}
