/**
 * 一覧の条件を URL のクエリで持つフック（useQueryParams）の単体テスト。
 */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useQueryParams } from '../../../src/frontend/hooks/use-query-params.ts';

beforeEach(() => {
  window.history.pushState(null, '', '/list');
});

describe('条件の更新（useQueryParams）', () => {
  it('同じ描画の間に set を続けて呼んでも、後の更新が、前の更新を消さない', () => {
    const { result } = renderHook(() => useQueryParams());

    act(() => {
      result.current.set({ q: 'abc' });
      result.current.set({ sort: 'category' });
    });

    const search = new URLSearchParams(window.location.search);
    expect(search.get('q')).toBe('abc');
    expect(search.get('sort')).toBe('category');
  });

  it('古い set（前の描画のもの）を呼んでも、そのときの URL のほかの条件を消さない', () => {
    const { result } = renderHook(() => useQueryParams());
    const stale = result.current.set;

    act(() => {
      result.current.set({ sort: 'category' });
    });
    act(() => {
      stale({ q: 'abc' });
    });

    const search = new URLSearchParams(window.location.search);
    expect(search.get('q')).toBe('abc');
    expect(search.get('sort')).toBe('category');
  });
});
