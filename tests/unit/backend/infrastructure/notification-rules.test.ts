import { describe, expect, it } from 'vitest';
import { NotificationIdSchema, toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Notification } from '@smart-farm/shared/schemas/notification';
import {
  compareNotificationsNewestFirst,
  latestNotification,
  matchesNotification,
} from '../../../../src/backend/infrastructure/common/notification-rules.ts';

function notification(id: string, overrides: Partial<Notification> = {}): Notification {
  return {
    notificationId: NotificationIdSchema.parse(id),
    kind: 'STATUS_CHANGE',
    viewpointId: 'safety',
    status: 'ERROR',
    message: `通知 ${id}`,
    createdAt: '2026-10-09T01:00:00.000Z',
    dedupKey: `key-${id}`,
    deliveries: [],
    ...overrides,
  };
}

describe('matchesNotification', () => {
  const HOUSE_1 = toEquipmentId('HOUSE-1');
  const HOUSE_2 = toEquipmentId('HOUSE-2');

  it('条件がなければ、すべて一致する', () => {
    expect(matchesNotification(notification('n-1'), false, {})).toBe(true);
  });

  it('種別が違えば、一致しない', () => {
    expect(matchesNotification(notification('n-1'), false, { kind: 'INGESTION_FAILURE' })).toBe(
      false,
    );
    expect(matchesNotification(notification('n-1'), false, { kind: 'STATUS_CHANGE' })).toBe(true);
  });

  it('until は、作成日時がちょうど同じなら含み、1 ミリ秒でも後なら含めない', () => {
    const item = notification('n-1', { createdAt: '2026-10-09T01:00:00.000Z' });
    expect(matchesNotification(item, false, { until: new Date('2026-10-09T01:00:00.000Z') })).toBe(
      true,
    );
    expect(matchesNotification(item, false, { until: new Date('2026-10-09T00:59:59.999Z') })).toBe(
      false,
    );
  });

  it('ハウスの指定は、そのハウスの通知だけを含み、ハウスのない通知・空の指定は含めない', () => {
    const inHouse = notification('n-1', { facilityId: HOUSE_1 });
    expect(matchesNotification(inHouse, false, { facilityIds: [HOUSE_1, HOUSE_2] })).toBe(true);
    expect(matchesNotification(inHouse, false, { facilityIds: [HOUSE_2] })).toBe(false);
    expect(matchesNotification(inHouse, false, { facilityIds: [] })).toBe(false);
    expect(matchesNotification(notification('n-2'), false, { facilityIds: [HOUSE_1] })).toBe(false);
  });

  it('既読状態で絞り込める', () => {
    const item = notification('n-1');
    expect(matchesNotification(item, true, { readState: 'READ' })).toBe(true);
    expect(matchesNotification(item, false, { readState: 'READ' })).toBe(false);
    expect(matchesNotification(item, false, { readState: 'UNREAD' })).toBe(true);
    expect(matchesNotification(item, true, { readState: 'UNREAD' })).toBe(false);
  });
});

describe('compareNotificationsNewestFirst', () => {
  it('作成日時の降順に並べ、同じ作成日時は通知 ID の降順に並べる', () => {
    const items = [
      notification('n-a', { createdAt: '2026-10-09T01:00:00.000Z' }),
      notification('n-c', { createdAt: '2026-10-09T01:00:00.000Z' }),
      notification('n-z', { createdAt: '2026-10-09T00:00:00.000Z' }),
      notification('n-b', { createdAt: '2026-10-09T02:00:00.000Z' }),
    ];
    expect(items.sort(compareNotificationsNewestFirst).map((item) => item.notificationId)).toEqual([
      'n-b',
      'n-c',
      'n-a',
      'n-z',
    ]);
  });
});

describe('latestNotification', () => {
  it('候補がなければ undefined', () => {
    expect(latestNotification<Notification>([])).toBeUndefined();
  });

  it('最も新しい 1 件を返す。同じ作成日時は、通知 ID が大きい方（並びの順に依らない）', () => {
    const older = notification('n-z', { createdAt: '2026-10-09T00:00:00.000Z' });
    const smaller = notification('n-a');
    const larger = notification('n-b');
    expect(latestNotification([older, smaller, larger])?.notificationId).toBe('n-b');
    expect(latestNotification([larger, smaller, older])?.notificationId).toBe('n-b');
  });
});
