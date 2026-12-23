/**
 * 手動入力と変更履歴の Repository（DynamoDB 実装）。
 *
 * - 手動入力: `ME` / `{計測日時}#{入力ID}`。入力 ID から引くためのポインタ `MEID#{入力ID}`（計測日時を変えた保存でも、1 件のまま）。
 *   件数は少ない前提で、日時の範囲で読み、絞り込み・並べ替えは、アプリ側（ローカルの実装と同じ規則）で行う
 * - 変更履歴: `AUDIT` / `{日時}#{変更ID}`。期間はキー条件、そのほかの絞り込みは、読んだ結果に適用する
 */

import { randomUUID } from 'node:crypto';
import { AuditLogEntrySchema } from '@smart-farm/shared/schemas/audit';
import { ManualEntrySchema, type ManualEntry } from '@smart-farm/shared/schemas/manual-entry';
import {
  ManualEntryKeyConflictError,
  type AuditLogRepository,
  type ManualEntryRepository,
} from '../../application/ports/repositories.ts';
import { compareManualEntries, matchesManualEntry } from '../common/manual-entry-rules.ts';
import { paginated } from '../common/pagination.ts';
import { instantKey, timedSortKey, upperBoundOf } from './keys.ts';
import { federationEnqueueOperations } from './ingestion-repositories.ts';
import { mainAggregate } from './main-table.ts';
import { manualEntryObservationPuts } from './observation-repository.ts';
import {
  batchWriteItems,
  getItem,
  queryItems,
  retryOnTransactionConflict,
  transactWrite,
  type Database,
  type TransactItem,
} from './operations.ts';
import { pageBySortKey } from './sort-key-page.ts';

const MANUAL_ENTRY = 'ME';
const AUDIT = 'AUDIT';

const pointerPartition = (entryId: string): string => `MEID#${entryId}`;

/** 1 回のトランザクションに入れられる操作の数の上限（DynamoDB の TransactWriteItems）。 */
const TRANSACTION_LIMIT = 100;

/** トランザクションが、指定した位置の操作の条件の不成立（`ConditionalCheckFailed`）で取り消されたか。 */
function cancelledByConditionAt(error: unknown, indexes: ReadonlySet<number>): boolean {
  if ((error as { name?: string }).name !== 'TransactionCanceledException') {
    return false;
  }
  const reasons = (error as { CancellationReasons?: readonly { Code?: string }[] })
    .CancellationReasons;
  return (
    reasons?.some(
      (reason, index) => reason.Code === 'ConditionalCheckFailed' && indexes.has(index),
    ) ?? false
  );
}

export function createManualEntryRepository(db: Database): ManualEntryRepository {
  const table = db.tables.main;
  const entries = mainAggregate(db, ManualEntrySchema);

  async function pointedSortKey(entryId: string): Promise<string | undefined> {
    const pointer = await getItem(db, table, { pk: pointerPartition(entryId), sk: 'P' });
    return pointer === undefined ? undefined : String(pointer.nsk);
  }

  /** 入力の保存の操作（入力本体・ID から引くポインタ・計測日時が変わったときの古い位置の削除）。 */
  async function saveOperations(entry: ManualEntry): Promise<TransactItem[]> {
    const sortKey = timedSortKey(entry.observedAt, entry.entryId);
    const previous = await pointedSortKey(entry.entryId);
    const operations: TransactItem[] = [
      entries.putOperation(MANUAL_ENTRY, sortKey, entry),
      {
        Put: {
          TableName: table,
          Item: { pk: pointerPartition(entry.entryId), sk: 'P', nsk: sortKey },
        },
      },
    ];
    if (previous !== undefined && previous !== sortKey) {
      // 計測日時が変わったときは、古い位置の項目を消す
      operations.push({ Delete: { TableName: table, Key: { pk: MANUAL_ENTRY, sk: previous } } });
    }
    return operations;
  }

  return {
    async get(entryId) {
      const sortKey = await pointedSortKey(entryId);
      return sortKey === undefined ? undefined : entries.get(MANUAL_ENTRY, sortKey);
    },
    async save(entry) {
      await transactWrite(db, await saveOperations(entry));
    },
    async commitWrite(write) {
      const { entry } = write;
      const own = await saveOperations(entry);
      const observations = manualEntryObservationPuts(db, entry.entryId, write.observations);
      const operations = [
        ...own,
        ...observations.operations,
        ...federationEnqueueOperations(db, write.federationItems),
      ];
      // 拒否する書き込みでは、一覧・最終の受信日時の先行更新を行わない（先に、上限と一意キーを確認する）
      if (operations.length > TRANSACTION_LIMIT) {
        // 分割すると、原子性が崩れるため、拒否する（通常は、約 25 件に収まる）
        throw new RangeError(
          `手動入力の書き込みが、トランザクションの上限（${String(TRANSACTION_LIMIT)} 件）を超えています`,
        );
      }
      for (const key of observations.liveKeys) {
        const found = await getItem(db, db.tables.observations, key);
        if (found !== undefined && found.d !== true && found.m !== entry.entryId) {
          throw new ManualEntryKeyConflictError();
        }
      }
      await observations.register();
      // 観測値の Put の位置は、入力の操作の後ろ
      const guarded = new Set(observations.guardedIndexes.map((index) => own.length + index));
      try {
        // 書き込みごとに 1 つのトークン（SDK の自動の再試行は、同じ入力を再送するため、応答だけが失われても二重に書かれない）。
        // 競合の再試行（取り消された後の再実行）は、新しいトークンで行う
        await retryOnTransactionConflict(() => transactWrite(db, operations, randomUUID()));
      } catch (error) {
        if (cancelledByConditionAt(error, guarded)) {
          throw new ManualEntryKeyConflictError();
        }
        throw error;
      }
    },
    async deleteByEquipment(equipmentId) {
      // 手動入力は、全設備で 1 つのパーティションのため、全件を読んで、設備で絞る（件数は少ない前提）
      const removed: { entryId: string; sortKey: string }[] = [];
      for await (const item of queryItems(db, {
        table,
        hashName: 'pk',
        hashValue: MANUAL_ENTRY,
        sortName: 'sk',
        forward: true,
        pageSize: 1000,
        consistent: true,
      })) {
        const entry = entries.parse(item);
        if (entry.equipmentId === equipmentId) {
          removed.push({ entryId: entry.entryId, sortKey: String(item.sk) });
        }
      }
      await batchWriteItems(
        db,
        table,
        removed.flatMap((entry) => [
          { delete: { pk: MANUAL_ENTRY, sk: entry.sortKey } },
          { delete: { pk: pointerPartition(entry.entryId), sk: 'P' } },
        ]),
      );
      return removed.map((entry) => entry.entryId);
    },
    async list(filter, page, sort = { key: 'observedAt', direction: 'desc' }) {
      const matched: ManualEntry[] = [];
      for await (const item of queryItems(db, {
        table,
        hashName: 'pk',
        hashValue: MANUAL_ENTRY,
        sortName: 'sk',
        lower: filter.from === undefined ? undefined : instantKey(filter.from.toISOString()),
        upper:
          filter.to === undefined ? undefined : upperBoundOf(instantKey(filter.to.toISOString())),
        forward: true,
        pageSize: 1000,
        consistent: true,
      })) {
        const entry = entries.parse(item);
        if (matchesManualEntry(entry, filter)) {
          matched.push(entry);
        }
      }
      return paginated(matched.sort(compareManualEntries(sort.key, sort.direction)), page);
    },
  };
}

export function createAuditLogRepository(db: Database): AuditLogRepository {
  const entries = mainAggregate(db, AuditLogEntrySchema);
  return {
    add: (entry) => entries.put(AUDIT, timedSortKey(entry.occurredAt, entry.auditId), entry),
    async deleteByTargets(targetType, targetIds) {
      // 索引はなく、全件を読んで絞る（変更履歴は、期限なしで増えるが、設備の削除のときだけ）
      const ids = new Set(targetIds);
      const keys: { pk: string; sk: string }[] = [];
      if (ids.size > 0) {
        for await (const item of queryItems(db, {
          table: db.tables.main,
          hashName: 'pk',
          hashValue: AUDIT,
          sortName: 'sk',
          forward: true,
          pageSize: 1000,
          consistent: true,
        })) {
          const entry = entries.parse(item);
          if (entry.targetType === targetType && ids.has(entry.targetId)) {
            keys.push({ pk: AUDIT, sk: String(item.sk) });
          }
        }
      }
      await batchWriteItems(
        db,
        db.tables.main,
        keys.map((key) => ({ delete: key })),
      );
      return keys.length;
    },
    async list(filter, page) {
      const result = await pageBySortKey(db, {
        partitions: [AUDIT],
        forward: filter.direction === 'asc',
        limit: page.limit,
        cursor: page.cursor,
        lower: filter.from === undefined ? undefined : instantKey(filter.from.toISOString()),
        upper:
          filter.to === undefined ? undefined : upperBoundOf(instantKey(filter.to.toISOString())),
        accept(item) {
          const entry = entries.parse(item);
          return (
            (filter.operation === undefined || entry.operation === filter.operation) &&
            (filter.actor === undefined || entry.actor === filter.actor) &&
            (filter.targetType === undefined || entry.targetType === filter.targetType) &&
            (filter.targetId === undefined || entry.targetId === filter.targetId)
          );
        },
      });
      return { items: result.items.map(entries.parse), nextCursor: result.nextCursor };
    },
  };
}
