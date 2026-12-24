import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 再送の待ち時間は、実際には待たない（待ち時間を、倍にする再送を、速く検証するため）
const sleepCalls: number[] = [];
vi.mock('node:timers/promises', () => ({
  setTimeout: (milliseconds: number) => {
    sleepCalls.push(milliseconds);
    return Promise.resolve();
  },
}));

import { AppError } from '../../../../../src/shared/errors.ts';
import {
  batchGetItems,
  batchWriteItems,
  isConditionalCheckFailed,
  isTransactionConditionFailed,
  mapConcurrent,
  queryPages,
  updateItemIf,
  type Database,
} from '../../../../../src/backend/infrastructure/dynamodb/operations.ts';

interface SentCommand {
  readonly input: Record<string, unknown>;
}

/** 返す結果を、順に決める、偽のクライアント（実際の DynamoDB を使わない）。 */
function fakeDatabase(
  responses: readonly unknown[],
  logger?: Database['logger'],
): { db: Database; sent: SentCommand[] } {
  const sent: SentCommand[] = [];
  let index = 0;
  const client = {
    send: (command: SentCommand) => {
      sent.push(command);
      const response = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return response instanceof Error ? Promise.reject(response) : Promise.resolve(response);
    },
  };
  return {
    db: {
      client: client as unknown as Database['client'],
      tables: { observations: 'o', main: 'm' },
      ...(logger === undefined ? {} : { logger }),
    },
    sent,
  };
}

function namedError(name: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(name), { name, ...extra });
}

describe('DynamoDB の操作（エラーの判定）', () => {
  it('条件つきの書き込みの失敗を判定する', () => {
    expect(isConditionalCheckFailed(namedError('ConditionalCheckFailedException'))).toBe(true);
    expect(isConditionalCheckFailed(namedError('ValidationException'))).toBe(false);
    expect(isConditionalCheckFailed('x')).toBe(false);
    expect(isConditionalCheckFailed(null)).toBe(false);
  });

  it('トランザクションの取り消しは、条件を満たさない項目があるときだけ、条件の失敗とする', () => {
    const cancelled = (codes: string[]) =>
      namedError('TransactionCanceledException', {
        CancellationReasons: codes.map((Code) => ({ Code })),
      });

    expect(isTransactionConditionFailed(cancelled(['None', 'ConditionalCheckFailed']))).toBe(true);
    expect(isTransactionConditionFailed(cancelled(['None', 'ThrottlingError']))).toBe(false);
    expect(isTransactionConditionFailed(namedError('TransactionCanceledException'))).toBe(false);
    expect(isTransactionConditionFailed(namedError('ValidationException'))).toBe(false);
  });
});

describe('DynamoDB の操作（条件つきの更新）', () => {
  const input = { key: { pk: 'a', sk: 'b' }, update: 'SET x = :v', condition: 'x < :v' };

  it('条件を満たせば true、満たさなければ false（何もしない）', async () => {
    expect(await updateItemIf(fakeDatabase([{}]).db, 'm', input)).toBe(true);
    expect(
      await updateItemIf(
        fakeDatabase([namedError('ConditionalCheckFailedException')]).db,
        'm',
        input,
      ),
    ).toBe(false);
  });

  it('条件の失敗以外のエラーは、そのまま投げる', async () => {
    await expect(
      updateItemIf(
        fakeDatabase([namedError('ProvisionedThroughputExceededException')]).db,
        'm',
        input,
      ),
    ).rejects.toThrow('ProvisionedThroughputExceededException');
  });
});

describe('DynamoDB の操作（Query）', () => {
  const options = {
    table: 'm',
    hashName: 'pk',
    hashValue: 'p',
    sortName: 'sk',
    forward: true,
    pageSize: 10,
  };

  it('下端が上端より大きければ、読まない（範囲が空。DynamoDB は、このまま送ると、エラーにする）', async () => {
    const { db, sent } = fakeDatabase([{ Items: [{ sk: 'x' }] }]);

    const pages: unknown[] = [];
    for await (const page of queryPages(db, { ...options, lower: 'b', upper: 'a' })) {
      pages.push(page);
    }

    expect(pages).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it('続きがあれば、読み続ける。空のページは、返さない', async () => {
    const { db, sent } = fakeDatabase([
      { Items: [{ sk: '1' }], LastEvaluatedKey: { pk: 'p', sk: '1' } },
      { Items: [], LastEvaluatedKey: { pk: 'p', sk: '1' } },
      { Items: [{ sk: '2' }] },
    ]);

    const pages: unknown[] = [];
    for await (const page of queryPages(db, { ...options, lower: 'a' })) {
      pages.push(page);
    }

    expect(pages).toEqual([[{ sk: '1' }], [{ sk: '2' }]]);
    expect(sent).toHaveLength(3);
    expect(sent[1]?.input).toMatchObject({ ExclusiveStartKey: { pk: 'p', sk: '1' } });
  });
});

describe('DynamoDB の操作（まとめての取得・書き込み）', () => {
  it('取得: 100 件ずつに分け、処理されなかったキーは、再び読む', async () => {
    const keys = Array.from({ length: 150 }, (_, index) => ({ pk: 'p', sk: String(index) }));
    const { db, sent } = fakeDatabase([
      { Responses: { m: [{ sk: 'a' }] }, UnprocessedKeys: { m: { Keys: [{ pk: 'p', sk: 'x' }] } } },
      { Responses: { m: [{ sk: 'b' }] } },
      { Responses: { m: [{ sk: 'c' }] } },
    ]);

    const found = await batchGetItems(db, 'm', keys);

    expect(found).toEqual([{ sk: 'a' }, { sk: 'b' }, { sk: 'c' }]);
    expect(sent).toHaveLength(3);
  });

  it('取得: 同じキーが複数あっても、1 回だけ読む（キーの重複は、DynamoDB が、エラーにする）', async () => {
    const { db, sent } = fakeDatabase([{ Responses: { m: [{ sk: '1' }, { sk: '2' }] } }]);

    await batchGetItems(db, 'm', [
      { pk: 'p', sk: '1' },
      { sk: '2', pk: 'p' },
      { pk: 'p', sk: '1' },
    ]);

    const request = sent[0]?.input.RequestItems as { m: { Keys: unknown[] } };
    expect(request.m.Keys).toEqual([
      { pk: 'p', sk: '1' },
      { sk: '2', pk: 'p' },
    ]);
  });

  it('取得: 応答が空（テーブルの項目なし）でも、空を返す', async () => {
    expect(await batchGetItems(fakeDatabase([{}]).db, 'm', [{ pk: 'p', sk: '1' }])).toEqual([]);
  });

  it('取得: 処理されない状態が続けば、上限の回数で、サービス利用不可（SERVICE_UNAVAILABLE）にする', async () => {
    const { db } = fakeDatabase([{ UnprocessedKeys: { m: { Keys: [{ pk: 'p', sk: '1' }] } } }]);

    await expect(batchGetItems(db, 'm', [{ pk: 'p', sk: '1' }])).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('書き込み: 25 件ずつに分け、処理されなかった分は、再び書く', async () => {
    const requests = Array.from({ length: 30 }, (_, index) => ({
      put: { pk: 'p', sk: String(index) },
    }));
    const { db, sent } = fakeDatabase([
      { UnprocessedItems: { m: [{ PutRequest: { Item: { pk: 'p', sk: '0' } } }] } },
      {},
      {},
    ]);

    await batchWriteItems(db, 'm', [...requests, { delete: { pk: 'p', sk: 'gone' } }]);

    // 31 件 → 2 回（25 件・6 件）+ 処理されなかった 1 件の再送
    expect(sent).toHaveLength(3);
  });

  it('書き込み: 処理されない状態が続けば、サービス利用不可（SERVICE_UNAVAILABLE）にする', async () => {
    const { db } = fakeDatabase([
      { UnprocessedItems: { m: [{ PutRequest: { Item: { pk: 'p', sk: '0' } } }] } },
    ]);

    const failure = batchWriteItems(db, 'm', [{ put: { pk: 'p', sk: '0' } }]);

    await expect(failure).rejects.toThrow(AppError);
    await expect(failure).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });
});

describe('並列数を制限した処理', () => {
  it('結果は、入力と同じ順。同時に動かす数は、上限まで', async () => {
    let running = 0;
    let peak = 0;

    const results = await mapConcurrent([1, 2, 3, 4, 5, 6], 2, async (value) => {
      running += 1;
      peak = Math.max(peak, running);
      await Promise.resolve();
      await Promise.resolve();
      running -= 1;
      return value * 10;
    });

    expect(results).toEqual([10, 20, 30, 40, 50, 60]);
    expect(peak).toBe(2);
    expect(await mapConcurrent([], 4, (value: number) => Promise.resolve(value))).toEqual([]);
  });

  it('1 つが失敗したら、新しい項目の処理は始めず、最初のエラーを投げる', async () => {
    const started: number[] = [];

    await expect(
      mapConcurrent([1, 2, 3, 4, 5, 6], 2, async (value) => {
        started.push(value);
        await Promise.resolve();
        if (value === 2) {
          throw new Error('failed');
        }
        await Promise.resolve();
        return value;
      }),
    ).rejects.toThrow('failed');

    expect(started).toEqual([1, 2]);
  });
});

function fakeLogger() {
  return { warn: vi.fn(), error: vi.fn() };
}

describe('DynamoDB の操作（再送の待ち時間とログ）', () => {
  beforeEach(() => {
    sleepCalls.length = 0;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const unprocessedWrite = {
    UnprocessedItems: { m: [{ PutRequest: { Item: { pk: 'p', sk: '0' } } }] },
  };

  it('待ち時間は、フルジッター（0 以上、25ms × 2^回数 未満の乱数）にする', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { db } = fakeDatabase([unprocessedWrite, unprocessedWrite, unprocessedWrite, {}]);

    await batchWriteItems(db, 'm', [{ put: { pk: 'p', sk: '0' } }]);

    // 回数 1・2・3 の上限は 50・100・200ms。乱数 0.5 → その半分
    expect(sleepCalls).toEqual([25, 50, 100]);
  });

  it('待ち時間の乱数が 0 に近いときも、負にならず、上限を超えない', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    const { db } = fakeDatabase([unprocessedWrite, {}]);

    await batchWriteItems(db, 'm', [{ put: { pk: 'p', sk: '0' } }]);

    expect(sleepCalls[0]).toBeGreaterThanOrEqual(0);
    expect(sleepCalls[0]).toBeLessThan(50);
  });

  it('書き込み: 再送が 3 回目以降に入ったら、警告のログを出す（1・2 回目は出さない）', async () => {
    const logger = fakeLogger();
    const { db } = fakeDatabase([unprocessedWrite, unprocessedWrite, unprocessedWrite, {}], logger);

    await batchWriteItems(db, 'm', [{ put: { pk: 'p', sk: '0' } }]);

    // 再送は 3 回（1・2・3 回目）。警告は、3 回目だけ
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        operation: 'BatchWriteItem',
        table: 'm',
        attempt: 3,
        unprocessed: 1,
      }),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('"sk"');
  });

  it('書き込み: 再送を使い切ったら、エラーのログを出して、サービス利用不可にする', async () => {
    const logger = fakeLogger();
    const { db } = fakeDatabase([unprocessedWrite], logger);

    await expect(batchWriteItems(db, 'm', [{ put: { pk: 'p', sk: '0' } }])).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });

    expect(logger.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ operation: 'BatchWriteItem', table: 'm', unprocessed: 1 }),
    );
  });

  it('取得: 再送が 3 回目以降に入ったら警告、使い切ったらエラーのログを出す', async () => {
    const logger = fakeLogger();
    const { db } = fakeDatabase(
      [{ UnprocessedKeys: { m: { Keys: [{ pk: 'p', sk: '1' }] } } }],
      logger,
    );

    await expect(batchGetItems(db, 'm', [{ pk: 'p', sk: '1' }])).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });

    expect(logger.warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ operation: 'BatchGetItem', table: 'm', unprocessed: 1 }),
    );
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('ロガーがなくても、再送できる', async () => {
    const { db } = fakeDatabase([unprocessedWrite, unprocessedWrite, unprocessedWrite, {}]);

    await expect(
      batchWriteItems(db, 'm', [{ put: { pk: 'p', sk: '0' } }]),
    ).resolves.toBeUndefined();
  });
});
