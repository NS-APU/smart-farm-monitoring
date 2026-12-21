/**
 * 一覧の共通部品の単体テスト。
 * - 絞り込みの枠（FilterPanel）: 適用中の条件の数・条件のクリア・狭い幅での折りたたみ
 * - 入力欄（InputFilter）: 文字の入力は、入力が止まってから反映する（デバウンス）。日本語の変換中は反映しない。日付は即時に反映する
 * - ページ送り（Pager）の表示範囲（「21〜40 件目」。総件数・総ページは出さない）
 * - 設備の選択肢の表示（ハウスの下にロボット・センサーを字下げし、種別を付ける。SC-06-8・SC-07-8）
 * 各画面への適用は、list-filter-pages.test.tsx。
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { equipmentOptionLabel } from '../../../src/frontend/components/equipment-options.ts';
import { FilterPanel, InputFilter } from '../../../src/frontend/components/filter-controls.tsx';
import { Pager } from '../../../src/frontend/components/form-controls.tsx';
import { renderApp } from '../../support/management-frontend.ts';

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

function pagerProps(overrides: Partial<Parameters<typeof Pager>[0]> = {}) {
  return {
    pageNumber: 1,
    hasPrevious: false,
    hasNext: true,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    ...overrides,
  };
}

describe('入力欄（InputFilter）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function input(): HTMLInputElement {
    return screen.getByLabelText<HTMLInputElement>('キーワード');
  }

  it('文字の入力を続けている間は反映せず、入力が止まってから、最後の値で 1 回だけ onChange を呼ぶ', () => {
    const onChange = vi.fn();
    render(<InputFilter label="キーワード" type="search" value="" onChange={onChange} />);

    fireEvent.change(input(), { target: { value: 'a' } });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.change(input(), { target: { value: 'ab' } });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.change(input(), { target: { value: 'abc' } });

    expect(input().value).toBe('abc');
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('abc');
  });

  it('日本語の変換中（未確定）は反映せず、確定したら、反映する', () => {
    const onChange = vi.fn();
    render(<InputFilter label="キーワード" value="" onChange={onChange} />);

    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: 'お' } });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(input(), { target: { value: '温度' } });
    fireEvent.compositionEnd(input(), { target: { value: '温度' } });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('温度');
  });

  it('入力欄を離れても（ほかの操作の途中で一覧を読み込み直さないよう）、待ってから反映する', () => {
    const onChange = vi.fn();
    render(<InputFilter label="キーワード" value="" onChange={onChange} />);

    fireEvent.change(input(), { target: { value: 'abc' } });
    fireEvent.blur(input());

    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('abc');
  });

  it('外から value が変わったとき（条件のクリア・戻る操作）は、入力欄に反映し、入力中の反映は取り消す', () => {
    const onChange = vi.fn();
    const { rerender } = render(<InputFilter label="キーワード" value="abc" onChange={onChange} />);
    expect(input().value).toBe('abc');

    fireEvent.change(input(), { target: { value: 'abcd' } });
    rerender(<InputFilter label="キーワード" value="" onChange={onChange} />);

    expect(input().value).toBe('');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('反映した値が、value として戻ってきても、入力の続きを巻き戻さない', () => {
    const onChange = vi.fn();
    const { rerender } = render(<InputFilter label="キーワード" value="" onChange={onChange} />);

    fireEvent.change(input(), { target: { value: 'ab' } });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.change(input(), { target: { value: 'abc' } });
    rerender(<InputFilter label="キーワード" value="ab" onChange={onChange} />);

    expect(input().value).toBe('abc');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onChange).toHaveBeenLastCalledWith('abc');
  });

  it('日付は、待たずに、すぐ反映する', () => {
    const onChange = vi.fn();
    render(<InputFilter label="キーワード" type="date" value="" onChange={onChange} />);

    fireEvent.change(input(), { target: { value: '2026-10-01' } });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('2026-10-01');
  });
});

describe('絞り込みの枠（FilterPanel）', () => {
  it('適用中の条件がなければ、条件の数を示さず、条件のクリアは選べない', () => {
    render(
      <FilterPanel activeCount={0} onClear={vi.fn()}>
        <p>項目</p>
      </FilterPanel>,
    );

    expect(screen.queryByTestId('filter-active-count')).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '条件のクリア' }).disabled).toBe(
      true,
    );
  });

  it('適用中の条件があれば、その数を示し、条件のクリアで onClear を呼ぶ', () => {
    const onClear = vi.fn();
    render(
      <FilterPanel activeCount={3} onClear={onClear}>
        <p>項目</p>
      </FilterPanel>,
    );

    expect(screen.getByTestId('filter-active-count').textContent).toBe('適用中の条件 3 件');
    const clear = screen.getByRole<HTMLButtonElement>('button', { name: '条件のクリア' });
    expect(clear.disabled).toBe(false);
    fireEvent.click(clear);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('開閉のボタンは、閉じた状態から始まり、押すと、開く（aria-expanded・名前・枠の印が変わる）。項目は、閉じていても DOM に残る', () => {
    const { container } = render(
      <FilterPanel activeCount={0} onClear={vi.fn()}>
        <label>
          キーワード
          <input />
        </label>
      </FilterPanel>,
    );
    const toggle = screen.getByRole('button', { name: '絞り込みを開く' });
    const body = container.querySelector<HTMLElement>('.filter-body');

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe(body?.id);
    expect(container.querySelector('.filter-panel')?.getAttribute('data-open')).toBe('false');
    expect(screen.getByLabelText('キーワード')).toBeDefined();

    fireEvent.click(toggle);

    const opened = screen.getByRole('button', { name: '絞り込みを閉じる' });
    expect(opened.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.filter-panel')?.getAttribute('data-open')).toBe('true');

    fireEvent.click(opened);
    expect(screen.getByRole('button', { name: '絞り込みを開く' })).toBeDefined();
  });

  it('項目の入れ物は、絞り込みの並び（filter-bar）のまま', () => {
    const { container } = render(
      <FilterPanel activeCount={0} onClear={vi.fn()}>
        <p>項目</p>
      </FilterPanel>,
    );

    expect(container.querySelector('.filter-bar.filter-body')?.textContent).toBe('項目');
  });
});

describe('ページ送り（Pager）の表示範囲', () => {
  it('ページの大きさと、このページの件数があれば、「21〜40 件目」の形で示す（2 ページ目・20 件）', () => {
    render(<Pager {...pagerProps({ pageNumber: 2, pageSize: 20, itemCount: 20 })} />);

    expect(screen.getByTestId('pager-range').textContent).toBe('21〜40 件目');
  });

  it('最後のページは、このページの件数までを示す（3 ページ目・7 件 → 41〜47 件目）', () => {
    render(
      <Pager {...pagerProps({ pageNumber: 3, pageSize: 20, itemCount: 7, hasNext: false })} />,
    );

    expect(screen.getByTestId('pager-range').textContent).toBe('41〜47 件目');
  });

  it('1 件だけのときも、「1〜1 件目」の形で示す', () => {
    render(<Pager {...pagerProps({ pageSize: 20, itemCount: 1, hasNext: false })} />);

    expect(screen.getByTestId('pager-range').textContent).toBe('1〜1 件目');
  });

  it('このページが 0 件、またはページの大きさ・件数を渡さないときは、範囲を示さない。総件数・総ページも示さない', () => {
    const { rerender, container } = render(<Pager {...pagerProps()} />);
    expect(screen.queryByTestId('pager-range')).toBeNull();

    rerender(<Pager {...pagerProps({ pageSize: 20, itemCount: 0 })} />);
    expect(screen.queryByTestId('pager-range')).toBeNull();

    rerender(<Pager {...pagerProps({ pageNumber: 2, pageSize: 20, itemCount: 20 })} />);
    expect(container.textContent).not.toMatch(/総|全 ?\d+ ?件|\/ ?\d+/);
  });

  it('ページの番号の要素（既存のテスト ID）と、前へ・次へは、そのまま', () => {
    render(<Pager {...pagerProps({ pageNumber: 2, pageSize: 20, itemCount: 20 })} />);

    expect(screen.getByTestId('pager-page').textContent).toBe('2');
    expect(screen.getByRole('button', { name: '前へ' })).toBeDefined();
    expect(screen.getByRole('button', { name: '次へ' })).toBeDefined();
  });
});

describe('設備の選択肢の表示（equipmentOptionLabel。SC-06-8・SC-07-8）', () => {
  const base = { name: '名前' };

  it('ハウスは、名称のまま（階層の先頭）', () => {
    expect(equipmentOptionLabel({ ...base, equipmentType: 'FACILITY' })).toBe('名前');
  });

  it('ロボット・センサーは、字下げし、種別（ロボット・センサー）を付ける。同名の設備を区別できる', () => {
    expect(equipmentOptionLabel({ ...base, equipmentType: 'ROBOT' })).toBe('　名前（ロボット）');
    expect(equipmentOptionLabel({ ...base, equipmentType: 'SENSOR' })).toBe('　名前（センサー）');
  });
});

describe('データ入力のフォーム（SC-06）への適用', () => {
  it('データ入力のフォームの設備の選択肢にも、種別を付ける（SC-06-8）', async () => {
    renderApp('/data-entry', {});
    const select = await screen.findByLabelText<HTMLSelectElement>('設備', { exact: false });

    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      '選択してください',
      'ハウス1',
      '　収穫ロボット1（ロボット）',
      '　環境センサー1（センサー）',
    ]);
  });
});
