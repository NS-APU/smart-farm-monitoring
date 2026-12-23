/** ユーザーと Web Push の購読の Repository（DynamoDB 実装）。少量のため、パーティションの全件を読む。 */

import { ConcurrencyConflictError } from '@smart-farm/shared/errors';
import {
  FacilityAccessRecordSchema,
  PushSubscriptionRecordSchema,
  UserRecordSchema,
} from '../../application/ports/records.ts';
import type {
  FacilityAccessRepository,
  PushSubscriptionRepository,
  UserRepository,
  UserVersionCheck,
} from '../../application/ports/repositories.ts';
import { mainAggregate } from './main-table.ts';
import {
  batchWriteItems,
  isTransactionConditionFailed,
  isTransactionConflict,
  putItemIf,
  retryOnTransactionConflict,
  transactWrite,
  updateItemIf,
  type Database,
  type TransactItem,
} from './operations.ts';

const USER = 'USER';
const PUSH = 'PUSH';
const FACILITY_ACCESS = 'FACACC';

export function createUserRepository(db: Database): UserRepository {
  const users = mainAggregate(db, UserRecordSchema);
  return {
    get: (userId) => users.get(USER, userId),
    async list() {
      return (await users.list(USER)).sort((left, right) =>
        left.userId.localeCompare(right.userId),
      );
    },
    save: (user) => users.put(USER, user.userId, user),
    async recordLogin(userId, lastLoginAt) {
      // lastLoginAt だけを更新する。ユーザーがなければ、何もしない（条件つきの更新。なくても作らない）
      await updateItemIf(db, db.tables.main, {
        key: { pk: USER, sk: userId },
        update: 'SET #d.#a = :at',
        condition: 'attribute_exists(pk)',
        names: { '#d': 'data', '#a': 'lastLoginAt' },
        values: { ':at': lastLoginAt },
      });
    },
    delete: (userId) => users.remove(USER, userId),
    async update(user, expectedVersion, witness) {
      const saved = { ...user, version: expectedVersion + 1 };
      await writeGuarded(
        db,
        [
          {
            Put: {
              TableName: db.tables.main,
              Item: { pk: USER, sk: user.userId, data: saved },
              ...versionGuard('target', expectedVersion),
            },
          },
        ],
        witness,
      );
      return saved;
    },
    async remove(userId, expectedVersion, witness) {
      await writeGuarded(
        db,
        [
          {
            Delete: {
              TableName: db.tables.main,
              Key: { pk: USER, sk: userId },
              ...versionGuard('target', expectedVersion),
            },
          },
        ],
        witness,
      );
    },
  };
}

/**
 * 記録があり、版（`data.version`。ない記録は 0）が一致する、という条件（ConditionExpression と、その属性名・値）。
 * 1 つの項目に付ける条件ごとに、`prefix` で、名前・値の記号を分ける。
 */
function versionGuard(
  prefix: string,
  version: number,
): {
  ConditionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<string, unknown>;
} {
  const names = { [`#${prefix}d`]: 'data', [`#${prefix}v`]: 'version' };
  const current = `#${prefix}d.#${prefix}v`;
  const matches =
    version === 0
      ? `(attribute_not_exists(${current}) OR ${current} = :${prefix}v)`
      : `${current} = :${prefix}v`;
  return {
    ConditionExpression: `attribute_exists(pk) AND ${matches}`,
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: { [`:${prefix}v`]: version },
  };
}

/**
 * 対象の書き込み（版が一致するときだけ）と、証人の ConditionCheck（証人の版が、読んだときのまま）を、1 つのトランザクションで行う。
 * どちらかの条件を満たさなければ、どちらも書かず、競合（`ConcurrencyConflictError`）を投げる。同じ項目への別のトランザクションと
 * 重なって取り消されたら、待ってやり直す（やり直すと、条件が、先に終わった側の結果で判定される）。
 */
async function writeGuarded(
  db: Database,
  writes: readonly TransactItem[],
  witness: UserVersionCheck | undefined,
): Promise<void> {
  const items: TransactItem[] = [...writes];
  if (witness !== undefined) {
    items.push({
      ConditionCheck: {
        TableName: db.tables.main,
        Key: { pk: USER, sk: witness.userId },
        ...versionGuard('witness', witness.version),
      },
    });
  }
  try {
    await retryOnTransactionConflict(() => transactWrite(db, items));
  } catch (error) {
    if (isTransactionConditionFailed(error) || isTransactionConflict(error)) {
      throw new ConcurrencyConflictError();
    }
    throw error;
  }
}

export function createFacilityAccessRepository(db: Database): FacilityAccessRepository {
  const access = mainAggregate(db, FacilityAccessRecordSchema);
  return {
    get: (facilityId) => access.get(FACILITY_ACCESS, facilityId),
    async list() {
      return (await access.list(FACILITY_ACCESS)).sort((left, right) =>
        left.facilityId.localeCompare(right.facilityId),
      );
    },
    save: (record) => access.put(FACILITY_ACCESS, record.facilityId, record),
    async saveIf(record, expectedVersion) {
      const next = { ...record, version: expectedVersion + 1 };
      const saved = await putItemIf(
        db,
        db.tables.main,
        { pk: FACILITY_ACCESS, sk: record.facilityId, data: next },
        {
          // 版のない既存の記録は、版 0 として扱う（移行不要）
          expression:
            expectedVersion === 0
              ? 'attribute_not_exists(pk) OR attribute_not_exists(#d.#v) OR #d.#v = :expected'
              : '#d.#v = :expected',
          names: { '#d': 'data', '#v': 'version' },
          values: { ':expected': expectedVersion },
        },
      );
      if (!saved) {
        throw new ConcurrencyConflictError();
      }
    },
    delete: (facilityId) => access.remove(FACILITY_ACCESS, facilityId),
  };
}

export function createPushSubscriptionRepository(db: Database): PushSubscriptionRepository {
  const subscriptions = mainAggregate(db, PushSubscriptionRecordSchema);
  return {
    save: (subscription) => subscriptions.put(PUSH, subscription.subscriptionId, subscription),
    async listActive() {
      return (await subscriptions.list(PUSH)).filter((item) => item.isActive);
    },
    async listByUser(userId) {
      return (await subscriptions.list(PUSH))
        .filter((item) => item.userId === userId)
        .sort((left, right) => left.subscriptionId.localeCompare(right.subscriptionId));
    },
    delete: (subscriptionId) => subscriptions.remove(PUSH, subscriptionId),
    async deactivate(subscriptionId) {
      // 購読がなければ、何もしない（条件つきの更新。なくても作らない）
      await updateItemIf(db, db.tables.main, {
        key: { pk: PUSH, sk: subscriptionId },
        update: 'SET #d.#a = :inactive',
        condition: 'attribute_exists(pk)',
        names: { '#d': 'data', '#a': 'isActive' },
        values: { ':inactive': false },
      });
    },
    async deleteByUser(userId) {
      const owned = (await subscriptions.list(PUSH)).filter((item) => item.userId === userId);
      await batchWriteItems(
        db,
        db.tables.main,
        owned.map((item) => ({ delete: { pk: PUSH, sk: item.subscriptionId } })),
      );
    },
  };
}
