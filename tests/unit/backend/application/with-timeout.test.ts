/**
 * withTimeout の単体テスト。時間切れで、処理に渡した中止の信号を中止する（通信を破棄させるため）。
 */

import { describe, expect, it } from 'vitest';
import {
  abortedError,
  OperationTimeoutError,
  withTimeout,
} from '../../../../src/backend/application/with-timeout.ts';

describe('withTimeout', () => {
  it('時間内に完了したら、値を返し、信号は中止しない', async () => {
    let received: AbortSignal | undefined;

    const value = await withTimeout(
      (signal) => {
        received = signal;
        return Promise.resolve('ok');
      },
      1_000,
      'テスト',
    );

    expect(value).toBe('ok');
    expect(received?.aborted).toBe(false);
  });

  it('時間切れで、OperationTimeoutError で失敗し、処理に渡した信号を中止する', async () => {
    let received: AbortSignal | undefined;

    await expect(
      withTimeout(
        (signal) => {
          received = signal;
          return new Promise<never>(() => undefined);
        },
        20,
        'テスト',
      ),
    ).rejects.toBeInstanceOf(OperationTimeoutError);

    expect(received?.aborted).toBe(true);
  });

  it('信号を受け取らない処理も、これまでどおり、使える', async () => {
    await expect(withTimeout(() => Promise.resolve(1), 1_000, 'テスト')).resolves.toBe(1);
  });

  it('時間制限なし（0 以下）は、時間切れにならず、信号も中止されない', async () => {
    let received: AbortSignal | undefined;

    await withTimeout(
      (signal) => {
        received = signal;
        return new Promise<void>((resolve) => setTimeout(resolve, 30));
      },
      0,
      'テスト',
    );

    expect(received?.aborted).toBe(false);
  });

  it('中止された処理が、あとから失敗しても、未処理の拒否にならない', async () => {
    const outcome = withTimeout(
      (signal) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(abortedError('テスト'));
          });
        }),
      20,
      'テスト',
    );

    await expect(outcome).rejects.toBeInstanceOf(OperationTimeoutError);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
});
