/**
 * 保存・削除などの操作の実行と状態を持つフック（useSubmit）の単体テスト。
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/frontend/api/client.ts';
import { useSubmit } from '../../../src/frontend/hooks/use-submit.ts';

/** 呼び出し側から、成功・失敗を後で決められる Promise。 */
function deferred<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<Value>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('実行の重なり（useSubmit）', () => {
  it('実行中に run をもう一度呼んでも、2 件目の操作は実行せず、失敗（ok: false）を返す。1 件目が終わるまで busy は true のまま', async () => {
    const { result } = renderHook(() => useSubmit());
    const first = deferred<string>();
    let secondCalls = 0;

    let firstResult: Promise<unknown> = Promise.resolve();
    let secondResult: unknown;
    await act(async () => {
      firstResult = result.current.run(() => first.promise);
      secondResult = await result.current.run(() => {
        secondCalls += 1;
        return Promise.resolve('second');
      });
    });

    expect(secondCalls).toBe(0);
    expect(secondResult).toEqual({ ok: false });
    expect(result.current.busy).toBe(true);

    await act(async () => {
      first.resolve('first');
      await firstResult;
    });
    expect(await firstResult).toEqual({ ok: true, value: 'first' });
    expect(result.current.busy).toBe(false);
  });

  it('無視された呼び出しの失敗は、エラー表示に出ない。終わった後の run は、また実行できる', async () => {
    const { result } = renderHook(() => useSubmit());
    const first = deferred<string>();

    let firstResult: Promise<unknown> = Promise.resolve();
    await act(async () => {
      firstResult = result.current.run(() => first.promise);
      await result.current.run(() =>
        Promise.reject(new ApiError(400, 'VALIDATION_ERROR', '無視された呼び出し')),
      );
    });
    await act(async () => {
      first.resolve('first');
      await firstResult;
    });
    expect(result.current.formMessage).toBeUndefined();

    let again: unknown;
    await act(async () => {
      again = await result.current.run(() => Promise.resolve('again'));
    });
    expect(again).toEqual({ ok: true, value: 'again' });
    expect(result.current.busy).toBe(false);
  });
});
