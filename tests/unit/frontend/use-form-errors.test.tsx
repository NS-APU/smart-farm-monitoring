/**
 * フォームの項目ごとのエラーの合成（useFormErrors）の単体テスト。
 * 優先順位（画面での検査 < 追加 < サーバー）・setClientErrors での更新・サーバーのエラーが消えたときの戻り。
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useFormErrors } from '../../../src/frontend/hooks/use-form-errors.ts';

describe('項目ごとのエラーの合成（useFormErrors）', () => {
  it('最初は、エラーがない', () => {
    const { result } = renderHook(() => useFormErrors({ fieldErrors: {} }));

    expect(result.current.errors).toEqual({});
    expect(result.current.clientErrors).toEqual({});
  });

  it('setClientErrors で、画面での検査のエラーを更新できる（errors にも clientErrors にも出る）', () => {
    const { result } = renderHook(() => useFormErrors({ fieldErrors: {} }));

    act(() => {
      result.current.setClientErrors({ name: '必須です' });
    });

    expect(result.current.errors).toEqual({ name: '必須です' });
    expect(result.current.clientErrors).toEqual({ name: '必須です' });
  });

  it('同じ項目は、画面での検査 < 追加 < サーバー の順に上書きする。違う項目は、すべて残る', () => {
    const { result } = renderHook(() =>
      useFormErrors(
        { fieldErrors: { a: 'server-a', d: 'server-d' } },
        { a: 'extra-a', b: 'extra-b', e: 'extra-e' },
      ),
    );

    act(() => {
      result.current.setClientErrors({ a: 'client-a', b: 'client-b', c: 'client-c' });
    });

    expect(result.current.errors).toEqual({
      a: 'server-a',
      b: 'extra-b',
      c: 'client-c',
      d: 'server-d',
      e: 'extra-e',
    });
    // 画面での検査のエラーだけは、そのまま（サーバー・追加を含まない）
    expect(result.current.clientErrors).toEqual({ a: 'client-a', b: 'client-b', c: 'client-c' });
  });

  it('サーバーのエラーが消えたら、画面での検査のエラーだけに戻る', () => {
    let serverErrors: Readonly<Record<string, string>> = { name: 'server' };
    const { result, rerender } = renderHook(() => useFormErrors({ fieldErrors: serverErrors }));
    act(() => {
      result.current.setClientErrors({ name: 'client' });
    });
    expect(result.current.errors).toEqual({ name: 'server' });

    serverErrors = {};
    rerender();

    expect(result.current.errors).toEqual({ name: 'client' });
  });
});
