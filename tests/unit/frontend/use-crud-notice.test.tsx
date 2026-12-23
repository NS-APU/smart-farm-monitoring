/**
 * 一覧の管理画面の、編集・削除の対象と結果のメッセージの状態（useCrudNotice）の単体テスト。
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCrudNotice } from '../../../src/frontend/hooks/use-crud-notice.ts';

interface Item {
  readonly id: string;
}

const ITEM_A: Item = { id: 'a' };
const ITEM_B: Item = { id: 'b' };

describe('編集・削除と結果のメッセージ（useCrudNotice）', () => {
  it('最初は、編集・削除の対象も、メッセージもない', () => {
    const { result } = renderHook(() => useCrudNotice<Item>());

    expect(result.current.editing).toBeUndefined();
    expect(result.current.deleting).toBeUndefined();
    expect(result.current.notice).toBeUndefined();
  });

  it('edit は、前のメッセージを消して、編集の対象を設定する。closeEditing で閉じる', () => {
    const { result } = renderHook(() => useCrudNotice<Item>());
    act(() => {
      result.current.setNotice('前の結果');
    });

    act(() => {
      result.current.edit(ITEM_A);
    });
    expect(result.current.editing).toBe(ITEM_A);
    expect(result.current.notice).toBeUndefined();

    act(() => {
      result.current.closeEditing();
    });
    expect(result.current.editing).toBeUndefined();
  });

  it('remove は、前のメッセージを消して、削除の対象を設定する。closeDeleting で閉じる', () => {
    const { result } = renderHook(() => useCrudNotice<Item>());
    act(() => {
      result.current.setNotice('前の結果');
    });

    act(() => {
      result.current.remove(ITEM_B);
    });
    expect(result.current.deleting).toBe(ITEM_B);
    expect(result.current.notice).toBeUndefined();

    act(() => {
      result.current.closeDeleting();
    });
    expect(result.current.deleting).toBeUndefined();
  });

  it('finish は、編集を閉じて、メッセージを設定する（削除の対象には触れない）', () => {
    const { result } = renderHook(() => useCrudNotice<Item>());
    act(() => {
      result.current.edit(ITEM_A);
    });
    act(() => {
      result.current.remove(ITEM_B);
    });

    act(() => {
      result.current.finish('保存しました');
    });

    expect(result.current.editing).toBeUndefined();
    expect(result.current.notice).toBe('保存しました');
    expect(result.current.deleting).toBe(ITEM_B);
  });

  it('clearNotice は、メッセージだけを消す。setNotice で、メッセージを設定・消去できる', () => {
    const { result } = renderHook(() => useCrudNotice<Item>());
    act(() => {
      result.current.edit(ITEM_A);
    });
    act(() => {
      result.current.setNotice('結果');
    });
    expect(result.current.notice).toBe('結果');

    act(() => {
      result.current.clearNotice();
    });
    expect(result.current.notice).toBeUndefined();
    expect(result.current.editing).toBe(ITEM_A);

    act(() => {
      result.current.setNotice('結果');
    });
    act(() => {
      result.current.setNotice(undefined);
    });
    expect(result.current.notice).toBeUndefined();
  });
});
