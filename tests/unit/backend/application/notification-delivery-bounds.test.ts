/**
 * Web Push の配信ジョブ（JB-04）の上限の単体テスト。
 * 1 回の実行で配信を試みる通知の件数の上限・ジョブの期限・購読ごとの配信の並列数の上限を確かめる。
 * 上限・期限で残した通知は、欠落せず、次の実行で、古い順に配信される。
 */

import { describe, expect, it } from 'vitest';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { createDeadline } from '../../../../src/backend/application/jobs/deadline.ts';
import { createNotificationService } from '../../../../src/backend/application/notification/notification-service.ts';
import type { NotifierPort } from '../../../../src/backend/application/ports/notifier-port.ts';
import { DEFAULT_APP_SETTINGS } from '../../../../src/backend/application/settings.ts';
import { createControllableClock } from '../../../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../../../src/backend/infrastructure/local/local-repositories.ts';
import { NULL_LOGGER } from '../../../../src/backend/application/ports/logger-port.ts';
import { TEST_NOW } from '../../../support/test-context.ts';

const USER = toUserId('user-1');

interface SetupOptions {
  readonly subscriptionCount?: number;
  readonly batchLimit?: number;
  readonly concurrency?: number;
  readonly deliver?: () => Promise<void>;
}

async function setup(options: SetupOptions = {}) {
  const { repositories } = createLocalRepositories();
  const clock = createControllableClock(TEST_NOW);
  const delivered: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const webPush: NotifierPort = {
    async deliver(notification, subscription) {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await options.deliver?.();
      inFlight -= 1;
      delivered.push(`${notification.notificationId}:${subscription.subscriptionId}`);
      return 'DELIVERED';
    },
    deliverTest: () => Promise.resolve('DELIVERED'),
  };
  const service = createNotificationService({
    notifications: repositories.notifications,
    evaluations: repositories.evaluations,
    pushSubscriptions: repositories.pushSubscriptions,
    users: repositories.users,
    recipients: { recipientsOf: () => Promise.resolve(new Set([USER])) },
    webPush,
    clock,
    ids: createSequentialIdGenerator(),
    settings: {
      ...DEFAULT_APP_SETTINGS.notification,
      deliveryBatchLimit:
        options.batchLimit ?? DEFAULT_APP_SETTINGS.notification.deliveryBatchLimit,
      deliveryConcurrency:
        options.concurrency ?? DEFAULT_APP_SETTINGS.notification.deliveryConcurrency,
    },
    logger: NULL_LOGGER,
  });
  for (let index = 0; index < (options.subscriptionCount ?? 1); index += 1) {
    await repositories.pushSubscriptions.save({
      subscriptionId: `sub-${String(index)}`,
      userId: USER,
      endpoint: `https://push.example.invalid/${String(index)}`,
      isActive: true,
      createdAt: TEST_NOW.toISOString(),
    });
  }
  let seq = 0;
  const notify = async (): Promise<string> => {
    clock.freeze(new Date(TEST_NOW.getTime() + (seq += 1) * 1000));
    const created = await service.notifyIngestionFailure({
      sourceId: 'robot',
      sourceName: 'ロボットデータ',
      reason: '接続できません',
      failureKeys: [`K:${String(seq)}`],
    });
    return created?.notificationId ?? '';
  };
  return {
    service,
    clock,
    delivered,
    notify,
    maxInFlight: () => maxInFlight,
    repositories,
  };
}

describe('配信ジョブの上限（JB-04）', () => {
  it('配信を試みる通知の件数の上限を超えた分は、次の実行に回し、何回かの実行で、すべて 1 回ずつ配信する（欠落・重複なし）', async () => {
    const { service, notify, delivered } = await setup({ batchLimit: 2 });
    const ids = [await notify(), await notify(), await notify(), await notify(), await notify()];

    const first = await service.deliverPending();
    expect(first).toEqual({ notificationsProcessed: 2, delivered: 2, failed: 0 });
    expect(delivered.map((item) => item.split(':')[0])).toEqual(ids.slice(0, 2));

    expect(await service.deliverPending()).toMatchObject({
      notificationsProcessed: 2,
      delivered: 2,
    });
    expect(await service.deliverPending()).toMatchObject({
      notificationsProcessed: 1,
      delivered: 1,
    });
    expect(await service.deliverPending()).toMatchObject({ notificationsProcessed: 0 });
    expect(delivered.map((item) => item.split(':')[0])).toEqual(ids);
  });

  it('ジョブの期限に達していたら、配信せずに終わる（通知は残り、期限のない次の実行で配信する）', async () => {
    const { service, notify, clock, delivered } = await setup();
    await notify();
    await notify();
    const now = clock.now().getTime();

    // 期限まで、配信 1 回のタイムアウト（既定 30 秒）に満たない
    const summary = await service.deliverPending({ deadline: createDeadline(now, 20_000, 0) });
    expect(summary).toEqual({ notificationsProcessed: 0, delivered: 0, failed: 0 });
    expect(delivered).toHaveLength(0);

    expect(await service.deliverPending()).toMatchObject({
      notificationsProcessed: 2,
      delivered: 2,
    });
  });

  it('期限に余裕があれば、すべて配信する', async () => {
    const { service, notify, clock } = await setup();
    await notify();
    const now = clock.now().getTime();

    const summary = await service.deliverPending({
      deadline: createDeadline(now, 290_000, 10_000),
    });

    expect(summary).toMatchObject({ notificationsProcessed: 1, delivered: 1 });
  });

  it('再送を待っている通知（次の試行の前）は、件数の上限に数えない。新しい通知の配信が、止まらない', async () => {
    const { service, notify, repositories, delivered } = await setup({ batchLimit: 1 });
    const waiting = await notify();
    const notification = await repositories.notifications.get(waiting as never);
    if (notification === undefined) {
      throw new Error('通知が見つかりません');
    }
    await repositories.notifications.update({
      ...notification,
      webPushDeliveries: [
        {
          subscriptionId: 'sub-0',
          result: 'FAILURE',
          attempts: 1,
          updatedAt: TEST_NOW.toISOString(),
          nextAttemptAt: new Date(TEST_NOW.getTime() + 3_600_000).toISOString(),
        },
      ],
    });
    const fresh = await notify();

    const summary = await service.deliverPending();

    expect(summary).toMatchObject({ notificationsProcessed: 2, delivered: 1 });
    expect(delivered).toEqual([`${fresh}:sub-0`]);
  });

  it('1 つの通知の購読ごとの配信は、並列（上限つき）。すべての購読に、1 回ずつ配信する', async () => {
    const { service, notify, maxInFlight, delivered } = await setup({
      subscriptionCount: 7,
      concurrency: 3,
      deliver: () => new Promise((resolve) => setTimeout(resolve, 5)),
    });
    await notify();

    const summary = await service.deliverPending();

    expect(summary).toMatchObject({ notificationsProcessed: 1, delivered: 7, failed: 0 });
    expect(new Set(delivered).size).toBe(7);
    expect(maxInFlight()).toBe(3);
  });
});
