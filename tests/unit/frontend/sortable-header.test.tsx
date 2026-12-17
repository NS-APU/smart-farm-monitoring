/**
 * 一覧の表の共通部品（列ヘッダーでの並べ替え・表の枠）の単体テスト。
 * 各画面への適用は、list-filter-pages.test.tsx。
 */

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ListTableFrame,
  nextSort,
  SortableHeader,
  useWideTable,
} from '../../../src/frontend/components/sortable-header.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

type Key = 'observedAt' | 'category';
type Current = Parameters<typeof nextSort<Key>>[0];

function renderHeader(
  current: Current,
  options: { readonly defaultDirection?: 'asc' | 'desc'; readonly onSort?: () => void } = {},
) {
  const onSort = vi.fn(options.onSort);
  render(
    <table>
      <thead>
        <tr>
          <SortableHeader<Key>
            label="カテゴリ"
            sortKey="category"
            current={current}
            defaultDirection={options.defaultDirection ?? 'asc'}
            onSort={onSort}
          />
        </tr>
      </thead>
    </table>,
  );
  return onSort;
}

describe('nextSort（列ヘッダーを押したときの、次の並べ替え）', () => {
  it('並べ替え中の列を押すと、向きを逆にする（降順 → 昇順、昇順 → 降順）', () => {
    expect(nextSort({ sort: 'observedAt', direction: 'desc' }, 'observedAt', 'desc')).toEqual({
      sort: 'observedAt',
      direction: 'asc',
    });
    expect(nextSort({ sort: 'observedAt', direction: 'asc' }, 'observedAt', 'desc')).toEqual({
      sort: 'observedAt',
      direction: 'desc',
    });
  });

  it('ほかの列を押すと、その列の既定の向きで並べ替える（現在の向きには依存しない）', () => {
    expect(nextSort({ sort: 'observedAt', direction: 'desc' }, 'category', 'asc')).toEqual({
      sort: 'category',
      direction: 'asc',
    });
    expect(nextSort({ sort: 'observedAt', direction: 'asc' }, 'category', 'desc')).toEqual({
      sort: 'category',
      direction: 'desc',
    });
  });
});

describe('SortableHeader', () => {
  it('並べ替え中でない列は、aria-sort が none・名前は「{列}で並べ替える」・矢印は sort-none', () => {
    renderHeader({ sort: 'observedAt', direction: 'desc' });

    const header = screen.getByRole('columnheader');
    expect(header.getAttribute('aria-sort')).toBe('none');
    expect(header.getAttribute('scope')).toBe('col');
    expect(header.getAttribute('data-sort-key')).toBe('category');
    expect(screen.getByRole('button', { name: 'カテゴリで並べ替える' })).toBeTruthy();
    expect(header.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('sort-none');
  });

  it('昇順で並べ替え中の列は、aria-sort が ascending・名前に（昇順）・矢印は sort-asc', () => {
    renderHeader({ sort: 'category', direction: 'asc' });

    const header = screen.getByRole('columnheader');
    expect(header.getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getByRole('button', { name: 'カテゴリで並べ替える（昇順）' })).toBeTruthy();
    expect(header.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('sort-asc');
  });

  it('降順で並べ替え中の列は、aria-sort が descending・名前に（降順）・矢印は sort-desc', () => {
    renderHeader({ sort: 'category', direction: 'desc' });

    const header = screen.getByRole('columnheader');
    expect(header.getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByRole('button', { name: 'カテゴリで並べ替える（降順）' })).toBeTruthy();
    expect(header.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe('sort-desc');
  });

  it('並べ替え中の列を押すと、向きを逆にした並べ替えを渡す', () => {
    const onSort = renderHeader({ sort: 'category', direction: 'asc' });

    fireEvent.click(screen.getByRole('button'));

    expect(onSort).toHaveBeenCalledExactlyOnceWith({ sort: 'category', direction: 'desc' });
  });

  it('ほかの列の並べ替え中に押すと、この列の既定の向きの並べ替えを渡す', () => {
    const onSort = renderHeader(
      { sort: 'observedAt', direction: 'asc' },
      { defaultDirection: 'desc' },
    );

    fireEvent.click(screen.getByRole('button'));

    expect(onSort).toHaveBeenCalledExactlyOnceWith({ sort: 'category', direction: 'desc' });
  });

  it('ボタンはフォーカスでき、type は button（フォームを送信しない）', () => {
    renderHeader({ sort: 'observedAt', direction: 'desc' });

    const button = screen.getByRole<HTMLButtonElement>('button');
    button.focus();

    expect(document.activeElement).toBe(button);
    expect(button.type).toBe('button');
    expect(button.className).toContain('sort-button');
  });

  it('className は、列ヘッダー（th）に付く', () => {
    render(
      <table>
        <thead>
          <tr>
            <SortableHeader<Key>
              label="値"
              sortKey="category"
              current={{ sort: 'observedAt', direction: 'desc' }}
              defaultDirection="desc"
              onSort={vi.fn()}
              className="numeric"
            />
          </tr>
        </thead>
      </table>,
    );

    expect(screen.getByRole('columnheader').className).toBe('numeric');
  });
});

describe('ListTableFrame', () => {
  it('子を、表の枠（table-scroll と list-table-scroll）に入れ、テスト ID を付けられる', () => {
    render(
      <ListTableFrame testId="frame">
        <table data-testid="inner" />
      </ListTableFrame>,
    );

    const frame = screen.getByTestId('frame');
    expect(frame.classList.contains('table-scroll')).toBe(true);
    expect(frame.classList.contains('list-table-scroll')).toBe(true);
    expect(frame.contains(screen.getByTestId('inner'))).toBe(true);
  });
});

describe('useWideTable（PC 画面の幅か）', () => {
  it('matchMedia がない環境は、狭い幅の扱い（false）', () => {
    expect(renderHook(() => useWideTable()).result.current).toBe(false);
  });

  it('(min-width: 901px) に一致すれば true、一致しなければ false', () => {
    const queries: string[] = [];
    vi.stubGlobal('matchMedia', (query: string) => {
      queries.push(query);
      return {
        matches: query === '(min-width: 901px)',
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      };
    });
    expect(renderHook(() => useWideTable()).result.current).toBe(true);
    expect(queries).toContain('(min-width: 901px)');

    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    expect(renderHook(() => useWideTable()).result.current).toBe(false);
  });

  it('画面の幅が変わると（change）、読み直す', () => {
    let matches = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return matches;
      },
      media: query,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));
    const { result } = renderHook(() => useWideTable());
    expect(result.current).toBe(false);

    matches = true;
    act(() => {
      listeners.forEach((listener) => {
        listener();
      });
    });

    expect(result.current).toBe(true);
  });
});

describe('SortableHeader: フォーカスの復帰', () => {
  it('押したあと、一覧を読み直してヘッダーが作り直されても、押した列のボタンにフォーカスが戻る', () => {
    const header = (generation: number) => (
      <table>
        <thead>
          <tr>
            <SortableHeader<Key>
              key={generation}
              label="カテゴリ"
              sortKey="category"
              current={{ sort: 'observedAt', direction: 'desc' }}
              defaultDirection="asc"
              onSort={() => undefined}
            />
          </tr>
        </thead>
      </table>
    );
    const { rerender } = render(header(1));
    fireEvent.click(screen.getByRole('button', { name: 'カテゴリで並べ替える' }));

    rerender(header(2));

    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'カテゴリで並べ替える' }),
    );
  });
});
