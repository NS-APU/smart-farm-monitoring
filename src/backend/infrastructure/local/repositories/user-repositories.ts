/** ユーザーと Web Push の購読の Repository（ローカル実装）。 */

import { ConcurrencyConflictError } from '@smart-farm/shared/errors';
import {
  FacilityAccessRecordSchema,
  PushSubscriptionRecordSchema,
  UserRecordSchema,
} from '../../../application/ports/records.ts';
import type {
  FacilityAccessRepository,
  PushSubscriptionRepository,
  UserRepository,
} from '../../../application/ports/repositories.ts';
import type { LocalStore } from '../local-store.ts';
import { deleterOf, saverOf } from './collection-helpers.ts';

export function createUserRepository(store: LocalStore): UserRepository {
  const users = store.collection('users', UserRecordSchema, (item) => item.userId);
  return {
    get: (userId) => Promise.resolve(users.get(userId)),
    list: () =>
      Promise.resolve(
        users.values().sort((left, right) => left.userId.localeCompare(right.userId)),
      ),
    save: saverOf(users),
    recordLogin(userId, lastLoginAt) {
      // await を挟まない、同期の 1 ブロック（読んでから書くまでに、ほかの更新が入らない）
      const current = users.get(userId);
      if (current !== undefined) {
        users.put({ ...current, lastLoginAt });
      }
      return Promise.resolve();
    },
    delete: deleterOf(users),
  };
}

export function createFacilityAccessRepository(store: LocalStore): FacilityAccessRepository {
  const access = store.collection(
    'facilityAccess',
    FacilityAccessRecordSchema,
    (item) => item.facilityId,
  );
  return {
    get: (facilityId) => Promise.resolve(access.get(facilityId)),
    list: () =>
      Promise.resolve(
        access.values().sort((left, right) => left.facilityId.localeCompare(right.facilityId)),
      ),
    save: saverOf(access),
    // 同期の 1 ブロック（await を挟まない）で、確認と書き込みを行う。同時の呼び出しでも、片方だけが成功する
    saveIf(record, expectedVersion) {
      if ((access.get(record.facilityId)?.version ?? 0) !== expectedVersion) {
        return Promise.reject(new ConcurrencyConflictError());
      }
      access.put({ ...record, version: expectedVersion + 1 });
      return Promise.resolve();
    },
    delete: deleterOf(access),
  };
}

export function createPushSubscriptionRepository(store: LocalStore): PushSubscriptionRepository {
  const pushSubscriptions = store.collection(
    'pushSubscriptions',
    PushSubscriptionRecordSchema,
    (item) => item.subscriptionId,
  );
  return {
    save: saverOf(pushSubscriptions),
    listActive: () => Promise.resolve(pushSubscriptions.values().filter((item) => item.isActive)),
    listByUser: (userId) =>
      Promise.resolve(
        pushSubscriptions
          .values()
          .filter((item) => item.userId === userId)
          .sort((left, right) => left.subscriptionId.localeCompare(right.subscriptionId)),
      ),
    delete: deleterOf(pushSubscriptions),
    deactivate(subscriptionId) {
      const subscription = pushSubscriptions.get(subscriptionId);
      if (subscription !== undefined) {
        pushSubscriptions.put({ ...subscription, isActive: false });
      }
      return Promise.resolve();
    },
    deleteByUser(userId) {
      for (const subscription of pushSubscriptions.values()) {
        if (subscription.userId === userId) {
          pushSubscriptions.delete(subscription.subscriptionId);
        }
      }
      return Promise.resolve();
    },
  };
}
