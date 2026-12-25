/**
 * 保存・削除などの操作の実行と状態を持つフック（useSubmit）の単体テスト。
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../src/frontend/api/client.ts';
import { useSubmit } from '../../../src/frontend/hooks/use-submit.ts';
import { MESSAGES } from '../../../src/frontend/i18n/messages.ts';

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

describe('実行の状態とエラーの変換（useSubmit）', () => {
  it('実行中は busy が true、完了後は false に戻る', async () => {
    const { result } = renderHook(() => useSubmit());
    const pending = deferred<string>();
    expect(result.current.busy).toBe(false);

    let running: Promise<unknown> = Promise.resolve();
    await act(async () => {
      running = result.current.run(() => pending.promise);
      await Promise.resolve();
    });
    expect(result.current.busy).toBe(true);

    await act(async () => {
      pending.resolve('done');
      await running;
    });
    expect(result.current.busy).toBe(false);
  });

  it('成功すると、結果の値を返し、エラーは空のまま', async () => {
    const { result } = renderHook(() => useSubmit());

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.run(() => Promise.resolve('value'));
    });

    expect(outcome).toEqual({ ok: true, value: 'value' });
    expect(result.current.formMessage).toBeUndefined();
    expect(result.current.fieldErrors).toEqual({});
    expect(result.current.errorCode).toBeUndefined();
  });

  it('ApiError で失敗すると、項目ごとのエラー・画面全体のメッセージ・エラーの種類を設定し、失敗を返す', async () => {
    const { result } = renderHook(() => useSubmit());

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.run(() =>
        Promise.reject(
          new ApiError(400, 'VALIDATION_ERROR', '入力内容を確認してください。', [
            { name: 'name', message: '名前は必須です。' },
            { name: 'email', message: '形式が正しくありません。' },
          ]),
        ),
      );
    });

    expect(outcome).toEqual({ ok: false });
    expect(result.current.fieldErrors).toEqual({
      name: '名前は必須です。',
      email: '形式が正しくありません。',
    });
    expect(result.current.formMessage).toBe('入力内容を確認してください。');
    expect(result.current.errorCode).toBe('VALIDATION_ERROR');
    expect(result.current.busy).toBe(false);
  });

  it('ApiError 以外で失敗すると、元のエラーの内容を出さず、共通のメッセージにする（エラーの種類はなし）', async () => {
    const { result } = renderHook(() => useSubmit());

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.run(() =>
        Promise.reject(new Error('内部の詳細: dummy-internal-detail')),
      );
    });

    expect(outcome).toEqual({ ok: false });
    expect(result.current.formMessage).toBe(MESSAGES.common.unexpectedError);
    expect(result.current.formMessage).not.toContain('dummy-internal-detail');
    expect(result.current.fieldErrors).toEqual({});
    expect(result.current.errorCode).toBeUndefined();
  });

  it('clearError で、項目ごとのエラー・画面全体のメッセージ・エラーの種類が消える', async () => {
    const { result } = renderHook(() => useSubmit());
    await act(async () => {
      await result.current.run(() =>
        Promise.reject(
          new ApiError(409, 'CONFLICT', '更新が競合しました。', [
            { name: 'name', message: '競合しています。' },
          ]),
        ),
      );
    });
    expect(result.current.errorCode).toBe('CONFLICT');

    act(() => {
      result.current.clearError();
    });

    expect(result.current.fieldErrors).toEqual({});
    expect(result.current.formMessage).toBeUndefined();
    expect(result.current.errorCode).toBeUndefined();
  });

  it('次の run の開始時に、前のエラーが消える', async () => {
    const { result } = renderHook(() => useSubmit());
    await act(async () => {
      await result.current.run(() => Promise.reject(new ApiError(500, 'INTERNAL_ERROR', '失敗')));
    });
    expect(result.current.formMessage).toBe('失敗');

    const pending = deferred<string>();
    let running: Promise<unknown> = Promise.resolve();
    await act(async () => {
      running = result.current.run(() => pending.promise);
      await Promise.resolve();
    });
    expect(result.current.formMessage).toBeUndefined();
    expect(result.current.errorCode).toBeUndefined();

    await act(async () => {
      pending.resolve('ok');
      await running;
    });
  });
});
