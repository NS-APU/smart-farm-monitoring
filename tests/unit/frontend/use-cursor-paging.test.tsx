/**
 * カーソルによるページ分割のフック（useCursorPaging）の単体テスト。
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCursorPaging } from '../../../src/frontend/hooks/use-cursor-paging.ts';

describe('ページ送り（useCursorPaging）', () => {
  it('初期状態は、先頭のページ（カーソルなし・ページ番号 1・前のページなし）', () => {
    const { result } = renderHook(() => useCursorPaging('a'));

    expect(result.current.cursor).toBeUndefined();
    expect(result.current.pageNumber).toBe(1);
    expect(result.current.hasPrevious).toBe(false);
  });

  it('goNext で、次のカーソルのページに進み、前のページができる', () => {
    const { result } = renderHook(() => useCursorPaging('a'));

    act(() => {
      result.current.goNext('c2');
    });

    expect(result.current.cursor).toBe('c2');
    expect(result.current.pageNumber).toBe(2);
    expect(result.current.hasPrevious).toBe(true);
  });

  it('goPrevious で、1 つ前のページに戻り、さらに戻ると先頭のページになる', () => {
    const { result } = renderHook(() => useCursorPaging('a'));
    act(() => {
      result.current.goNext('c2');
    });
    act(() => {
      result.current.goNext('c3');
    });
    expect(result.current.pageNumber).toBe(3);

    act(() => {
      result.current.goPrevious();
    });
    expect(result.current.cursor).toBe('c2');
    expect(result.current.pageNumber).toBe(2);
    expect(result.current.hasPrevious).toBe(true);

    act(() => {
      result.current.goPrevious();
    });
    expect(result.current.cursor).toBeUndefined();
    expect(result.current.pageNumber).toBe(1);
    expect(result.current.hasPrevious).toBe(false);
  });

  it('戻ったあとの goNext は、カーソルを積み直す（戻った先から進み直せる）', () => {
    const { result } = renderHook(() => useCursorPaging('a'));
    act(() => {
      result.current.goNext('c2');
    });
    act(() => {
      result.current.goNext('c3');
    });
    act(() => {
      result.current.goPrevious();
    });

    act(() => {
      result.current.goNext('c4');
    });
    expect(result.current.cursor).toBe('c4');
    expect(result.current.pageNumber).toBe(3);

    act(() => {
      result.current.goPrevious();
    });
    expect(result.current.cursor).toBe('c2');
    expect(result.current.pageNumber).toBe(2);
  });

  it('resetKey が変わると先頭のページに戻る。同じ resetKey のままの再描画では、変わらない', () => {
    const { result, rerender } = renderHook(({ resetKey }) => useCursorPaging(resetKey), {
      initialProps: { resetKey: 'a' },
    });
    act(() => {
      result.current.goNext('c2');
    });

    rerender({ resetKey: 'a' });
    expect(result.current.cursor).toBe('c2');
    expect(result.current.pageNumber).toBe(2);

    rerender({ resetKey: 'b' });
    expect(result.current.cursor).toBeUndefined();
    expect(result.current.pageNumber).toBe(1);
    expect(result.current.hasPrevious).toBe(false);
  });

  it('resetKey が変わったあとの goNext は、新しい条件の先頭のページから進む', () => {
    const { result, rerender } = renderHook(({ resetKey }) => useCursorPaging(resetKey), {
      initialProps: { resetKey: 'a' },
    });
    act(() => {
      result.current.goNext('c2');
    });
    rerender({ resetKey: 'b' });

    act(() => {
      result.current.goNext('d2');
    });

    expect(result.current.cursor).toBe('d2');
    expect(result.current.pageNumber).toBe(2);
  });
});
