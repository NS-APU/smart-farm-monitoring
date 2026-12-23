/**
 * 一覧のページ送り（PagedFooter）の単体テスト。
 * 次へ（カーソルがあれば goNext をそのカーソルで呼ぶ。なければ無効）・前へ・ページ番号・表示範囲・ページ番号のテスト ID。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PagedFooter } from '../../../src/frontend/components/paged-footer.tsx';
import type { CursorPaging } from '../../../src/frontend/hooks/use-cursor-paging.ts';

function pagingOf(overrides: Partial<CursorPaging> = {}): CursorPaging {
  return {
    cursor: undefined,
    pageNumber: 1,
    hasPrevious: false,
    goNext: vi.fn(),
    goPrevious: vi.fn(),
    ...overrides,
  };
}

describe('ページ送り（PagedFooter）', () => {
  it('次へを押すと、次のページのカーソルで goNext を呼ぶ', () => {
    const paging = pagingOf();
    render(<PagedFooter paging={paging} nextCursor="cursor-2" pageSize={20} itemCount={20} />);

    fireEvent.click(screen.getByRole('button', { name: '次へ' }));

    expect(paging.goNext).toHaveBeenCalledTimes(1);
    expect(paging.goNext).toHaveBeenCalledWith('cursor-2');
  });

  it('次のページがない（nextCursor が null）ときは、次へが無効で、何も呼ばない', () => {
    const paging = pagingOf();
    render(<PagedFooter paging={paging} nextCursor={null} pageSize={20} itemCount={7} />);

    const next = screen.getByRole<HTMLButtonElement>('button', { name: '次へ' });
    expect(next.disabled).toBe(true);
    fireEvent.click(next);
    expect(paging.goNext).not.toHaveBeenCalled();
  });

  it('前へは、前のページがあれば有効で、押すと goPrevious を呼ぶ。先頭のページでは無効', () => {
    const paging = pagingOf({ pageNumber: 2, hasPrevious: true });
    const { unmount } = render(
      <PagedFooter paging={paging} nextCursor={null} pageSize={20} itemCount={5} />,
    );
    const previous = screen.getByRole<HTMLButtonElement>('button', { name: '前へ' });
    expect(previous.disabled).toBe(false);
    fireEvent.click(previous);
    expect(paging.goPrevious).toHaveBeenCalledTimes(1);
    unmount();

    render(<PagedFooter paging={pagingOf()} nextCursor="c" pageSize={20} itemCount={20} />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '前へ' }).disabled).toBe(true);
  });

  it('ページ番号と、表示範囲（2 ページ目・20 件 → 21〜40 件目）を示す', () => {
    const paging = pagingOf({ pageNumber: 2, hasPrevious: true });
    render(<PagedFooter paging={paging} nextCursor="c" pageSize={20} itemCount={20} />);

    expect(screen.getByTestId('pager-page').textContent).toBe('2');
    expect(screen.getByTestId('pager-range').textContent).toBe('21〜40 件目');
  });

  it('0 件のときは、表示範囲を示さない', () => {
    render(<PagedFooter paging={pagingOf()} nextCursor={null} pageSize={20} itemCount={0} />);

    expect(screen.queryByTestId('pager-range')).toBeNull();
  });

  it('pageTestId を指定すると、ページ番号の要素のテスト ID になる', () => {
    render(
      <PagedFooter
        paging={pagingOf()}
        nextCursor={null}
        pageSize={20}
        itemCount={1}
        pageTestId="custom-page"
      />,
    );

    expect(screen.getByTestId('custom-page').textContent).toBe('1');
    expect(screen.queryByTestId('pager-page')).toBeNull();
  });
});
