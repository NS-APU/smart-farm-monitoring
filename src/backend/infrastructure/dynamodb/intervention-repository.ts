/**
 * 介入記録の Repository（DynamoDB 実装。`Main` テーブルに、新しい種類の項目を足す。テーブル・インデックスは増やさない）。
 *
 * - 一覧・集計（AP-14・AP-16）: `INTV` / `{開始日時}#{介入ID}`。期間はキー条件、設備・種別・作業内容・通知の有無・閲覧範囲は、
 *   読んだ結果に適用する（変更履歴・手動入力と同じ方式。絞り込みの規則は、ローカルの実装と共通）
 * - ID から引くポインタ（取得・保存）: `INTVID#{介入ID}` / `P`。記録の位置（`nsk`）と、通知別の参照の有無（`rnid`）を持つ
 * - 通知別（AP-15）: `INTVN#{通知ID}` / `{開始日時}#{介入ID}`（記録の位置と同じ）。論理削除でない、紐づく記録だけに、参照を持つ
 *
 * 保存は、記録・ポインタ・通知別の参照・連携キューの項目（渡されたとき）を、1 回のトランザクションで更新する。ポインタの条件（読んだ時点の位置・参照の有無）で、
 * 同時の保存と食い違った場合は、読み直して、やり直す。
 */

import { ConcurrencyConflictError } from '@smart-farm/shared/errors';
import type { NotificationId } from '@smart-farm/shared/schemas/common';
import type { FederationItem } from '@smart-farm/shared/schemas/ingestion';
import { InterventionSchema, type Intervention } from '@smart-farm/shared/schemas/intervention';
import type {
  InterventionFilter,
  InterventionRepository,
} from '../../application/ports/repositories.ts';
import {
  compareInterventionsNewestFirst,
  matchesIntervention,
} from '../common/intervention-rules.ts';
import { federationEnqueueOperations } from './ingestion-repositories.ts';
import { instantKey, timedSortKey, upperBoundOf } from './keys.ts';
import { mainAggregate } from './main-table.ts';
import {
  batchGetItems,
  batchWriteItems,
  getItem,
  isTransactionConditionFailed,
  mapConcurrent,
  queryItems,
  retryOnTransactionConflict,
  transactWrite,
  CONCURRENCY,
  type Database,
  type Item,
  type TransactItem,
} from './operations.ts';
import { pageBySortKey } from './sort-key-page.ts';

const INTERVENTION = 'INTV';

const pointerPartition = (interventionId: string): string => `INTVID#${interventionId}`;
const notificationPartition = (notificationId: string): string => `INTVN#${notificationId}`;

/** 同時の保存との食い違いで、読み直してやり直す回数の上限（初回を含む）。 */
const SAVE_MAX_ATTEMPTS = 5;

interface Pointer {
  /** 記録の位置（`INTV` のソートキー）。 */
  readonly nsk: string;
  /** 通知別の参照がある通知の ID（ない場合は、持たない）。 */
  readonly rnid: string | undefined;
}

/** 開始日時の期間を、`INTV` のソートキーの範囲にする。 */
function sortKeyRange(filter: InterventionFilter): {
  readonly lower: string | undefined;
  readonly upper: string | undefined;
} {
  return {
    lower: filter.from === undefined ? undefined : instantKey(filter.from.toISOString()),
    upper: filter.to === undefined ? undefined : upperBoundOf(instantKey(filter.to.toISOString())),
  };
}

export function createInterventionRepository(db: Database): InterventionRepository {
  const table = db.tables.main;
  const records = mainAggregate(db, InterventionSchema);

  async function readPointer(interventionId: string): Promise<Pointer | undefined> {
    const item = await getItem(db, table, { pk: pointerPartition(interventionId), sk: 'P' });
    return item === undefined
      ? undefined
      : { nsk: String(item.nsk), rnid: typeof item.rnid === 'string' ? item.rnid : undefined };
  }

  /** ポインタの書き込みの条件: ない、または、読んだ時点の位置・参照のまま。 */
  function pointerCondition(
    previous: Pointer | undefined,
  ): Partial<NonNullable<TransactItem['Put']>> {
    if (previous === undefined) {
      return { ConditionExpression: 'attribute_not_exists(pk)' };
    }
    return previous.rnid === undefined
      ? {
          ConditionExpression: '#nsk = :nsk AND attribute_not_exists(#rnid)',
          ExpressionAttributeNames: { '#nsk': 'nsk', '#rnid': 'rnid' },
          ExpressionAttributeValues: { ':nsk': previous.nsk },
        }
      : {
          ConditionExpression: '#nsk = :nsk AND #rnid = :rnid',
          ExpressionAttributeNames: { '#nsk': 'nsk', '#rnid': 'rnid' },
          ExpressionAttributeValues: { ':nsk': previous.nsk, ':rnid': previous.rnid },
        };
  }

  function saveOperations(
    intervention: Intervention,
    previous: Pointer | undefined,
    federationItems: readonly FederationItem[],
  ): TransactItem[] {
    const sortKey = timedSortKey(intervention.startedAt, intervention.interventionId);
    // 通知別の参照は、論理削除でない、通知つきの記録だけが持つ
    const wantedRef = intervention.isDeleted ? undefined : intervention.notificationId;
    const pointer: Item = {
      pk: pointerPartition(intervention.interventionId),
      sk: 'P',
      nsk: sortKey,
      ...(wantedRef === undefined ? {} : { rnid: wantedRef }),
    };
    const operations: TransactItem[] = [
      records.putOperation(INTERVENTION, sortKey, intervention),
      { Put: { TableName: table, Item: pointer, ...pointerCondition(previous) } },
    ];
    if (previous !== undefined && previous.nsk !== sortKey) {
      // 開始日時が変わったときは、古い位置の記録を消す
      operations.push({
        Delete: { TableName: table, Key: { pk: INTERVENTION, sk: previous.nsk } },
      });
    }
    if (previous?.rnid !== undefined && (previous.rnid !== wantedRef || previous.nsk !== sortKey)) {
      // 通知の付け替え・解除・論理削除、または位置の変更で、古い参照を消す
      operations.push({
        Delete: {
          TableName: table,
          Key: { pk: notificationPartition(previous.rnid), sk: previous.nsk },
        },
      });
    }
    if (wantedRef !== undefined) {
      operations.push({
        Put: {
          TableName: table,
          Item: {
            pk: notificationPartition(wantedRef),
            sk: sortKey,
            iid: intervention.interventionId,
          },
        },
      });
    }
    // 連携キューの項目は、記録と同じトランザクションで積む（どちらかだけが残らない。ADR-0004）
    operations.push(...federationEnqueueOperations(db, federationItems));
    return operations;
  }

  return {
    async get(interventionId) {
      const pointer = await readPointer(interventionId);
      return pointer === undefined ? undefined : records.get(INTERVENTION, pointer.nsk);
    },
    async save(intervention, federationItems = []) {
      for (let attempt = 1; ; attempt += 1) {
        const operations = saveOperations(
          intervention,
          await readPointer(intervention.interventionId),
          federationItems,
        );
        try {
          await retryOnTransactionConflict(() => transactWrite(db, operations));
          return;
        } catch (error) {
          if (!isTransactionConditionFailed(error)) {
            throw error;
          }
          if (attempt >= SAVE_MAX_ATTEMPTS) {
            throw new ConcurrencyConflictError();
          }
        }
      }
    },
    async list(filter, page) {
      const result = await pageBySortKey(db, {
        partitions: [INTERVENTION],
        forward: false,
        limit: page.limit,
        cursor: page.cursor,
        ...sortKeyRange(filter),
        accept: (item) => matchesIntervention(records.parse(item), filter),
      });
      return { items: result.items.map(records.parse), nextCursor: result.nextCursor };
    },
    async listAll(filter) {
      const all: Intervention[] = [];
      for await (const item of queryItems(db, {
        table,
        hashName: 'pk',
        hashValue: INTERVENTION,
        sortName: 'sk',
        ...sortKeyRange(filter),
        forward: false,
        pageSize: 1000,
        consistent: true,
      })) {
        const intervention = records.parse(item);
        if (matchesIntervention(intervention, filter)) {
          all.push(intervention);
        }
      }
      return all;
    },
    async listByNotifications(notificationIds) {
      const unique = [...new Set(notificationIds)];
      const sortKeys = await mapConcurrent(unique, CONCURRENCY, async (notificationId) => {
        const keys: string[] = [];
        for await (const item of queryItems(db, {
          table,
          hashName: 'pk',
          hashValue: notificationPartition(notificationId),
          sortName: 'sk',
          forward: false,
          pageSize: 1000,
          consistent: true,
        })) {
          keys.push(String(item.sk));
        }
        return keys;
      });
      const items = await batchGetItems(
        db,
        table,
        sortKeys.flat().map((sk) => ({ pk: INTERVENTION, sk })),
      );
      const found = new Map(items.map((item) => [String(item.sk), records.parse(item)]));
      const result = new Map<NotificationId, Intervention[]>();
      unique.forEach((notificationId, index) => {
        result.set(
          notificationId,
          (sortKeys[index] ?? [])
            .map((sk) => found.get(sk))
            .filter((item): item is Intervention => item !== undefined && !item.isDeleted)
            .sort(compareInterventionsNewestFirst),
        );
      });
      return result;
    },
    async deleteByEquipment(equipmentId) {
      // 介入記録は、全設備で 1 つのパーティションのため、全件を読んで、設備で絞る（設備の削除のときだけ）
      const removed: { intervention: Intervention; sortKey: string }[] = [];
      for await (const item of queryItems(db, {
        table,
        hashName: 'pk',
        hashValue: INTERVENTION,
        sortName: 'sk',
        forward: true,
        pageSize: 1000,
        consistent: true,
      })) {
        const intervention = records.parse(item);
        if (intervention.equipmentId === equipmentId) {
          removed.push({ intervention, sortKey: String(item.sk) });
        }
      }
      await batchWriteItems(
        db,
        table,
        removed.flatMap(({ intervention, sortKey }) => [
          { delete: { pk: INTERVENTION, sk: sortKey } },
          { delete: { pk: pointerPartition(intervention.interventionId), sk: 'P' } },
          ...(intervention.notificationId === undefined
            ? []
            : [
                { delete: { pk: notificationPartition(intervention.notificationId), sk: sortKey } },
              ]),
        ]),
      );
      return removed.map(({ intervention }) => intervention.interventionId);
    },
  };
}
