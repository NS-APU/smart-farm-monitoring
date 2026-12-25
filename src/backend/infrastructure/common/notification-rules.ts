/**
 * 通知の絞り込み・並べ替えの規則（ローカル実装と DynamoDB 実装で共通）。
 * 同じ規則を、両方のアダプタが使い、契約テスト（tests/integration/repository-contract.test.ts）で同じ結果を保証する。
 */

import type { Notification } from '@smart-farm/shared/schemas/notification';
import type { NotificationListFilter } from '../../application/ports/repositories.ts';

/**
 * 絞り込み: 種別・設備・作成日時の上限（`until` 以前。ちょうどを含む）・閲覧できるハウス・既読状態。
 * `isRead` は、一覧を見る利用者にとっての既読。
 */
export function matchesNotification(
  notification: Notification,
  isRead: boolean,
  filter: NotificationListFilter,
): boolean {
  if (filter.kind !== undefined && notification.kind !== filter.kind) {
    return false;
  }
  if (filter.equipmentId !== undefined && notification.equipmentId !== filter.equipmentId) {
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

/**
 * 新しい順の比較: 作成日時の降順。同じ作成日時は、通知 ID の降順
 * （DynamoDB のソートキー `{作成日時}#{通知ID}` を降順に読む順と同じ）。
 */
export function compareNotificationsNewestFirst(
  left: Pick<Notification, 'createdAt' | 'notificationId'>,
  right: Pick<Notification, 'createdAt' | 'notificationId'>,
): number {
  return (
    right.createdAt.localeCompare(left.createdAt) ||
    right.notificationId.localeCompare(left.notificationId)
  );
}

/** 候補のうち、最も新しい 1 件（同じ作成日時は、通知 ID が大きい方）。候補がなければ undefined。 */
export function latestNotification<Item extends Pick<Notification, 'createdAt' | 'notificationId'>>(
  candidates: Iterable<Item>,
): Item | undefined {
  let latest: Item | undefined;
  for (const item of candidates) {
    if (latest === undefined || compareNotificationsNewestFirst(item, latest) < 0) {
      latest = item;
    }
  }
  return latest;
}
