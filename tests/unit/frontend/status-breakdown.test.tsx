/**
 * 「期間の評価」の内訳（ドーナツ＋表。Issue #605。ADR-0028 の D-2）の部品の単体テスト。
 * - 表: 列「状態（アイコン＋状態名）｜件数｜割合｜意味」、見出し行（th scope）。割合は整数%。0 件の状態も、行は残る。意味は STATUS_MEANINGS（#619 の #4・#12）
 * - ドーナツ: SVG は aria-hidden。0 件の扇形は描かない。全観点が同じ状態のときは完全な輪。不明は斜線で塗る。中央に総数と「観点」
 * - 吹き出し: 該当する観点の名前の一覧だけ（リンクにしない）。0 件は「該当なし」。ホバー（扇形・行。吹き出しの上でも消えない）・
 *   キーボードのフォーカス（Esc で閉じる）・タップ（開閉の切り替え。外側のタップで閉じる）で開く
 * - スクリーンリーダー: 行の説明（aria-describedby）として観点名を読み上げる（吹き出しが閉じていても、読み上げ用のテキストは残る）
 * - 扇形は、Tab の停止点にしない（Tab は、表の行だけ）
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusBreakdown } from '../../../src/frontend/components/status-breakdown.tsx';

const NAMES = {
  NORMAL: ['収穫精度', '操作性', '安全性', 'メンテナンス性', '収穫速度'],
  CAUTION: ['環境適応性', '省力化'],
  ERROR: ['収穫の安定性'],
  UNKNOWN: ['満足度', '導入のしやすさ'],
} as const;

const COUNTS = { NORMAL: 5, CAUTION: 2, ERROR: 1, UNKNOWN: 2 };

function renderBreakdown(
  counts: typeof COUNTS = COUNTS,
  names: Readonly<Record<'NORMAL' | 'CAUTION' | 'ERROR' | 'UNKNOWN', readonly string[]>> = NAMES,
) {
  return render(<StatusBreakdown counts={counts} viewpointNames={names} />);
}

const row = (status: string): HTMLElement => screen.getByTestId(`breakdown-${status}`);
const segment = (status: string): HTMLElement => screen.getByTestId(`breakdown-segment-${status}`);
const popover = (status: string): HTMLElement | null =>
  screen.queryByTestId(`breakdown-popover-${status}`);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('表', () => {
  it('列は「状態｜件数｜割合｜意味」。見出し行があり、列の見出しは th scope="col"、各行の先頭は th scope="row"', () => {
    renderBreakdown();

    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual(['状態', '件数', '割合', '意味']);
    for (const header of headers) {
      expect(header.getAttribute('scope')).toBe('col');
    }
    for (const status of ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN']) {
      const rowHeader = within(row(status)).getByRole('rowheader');
      expect(rowHeader.getAttribute('scope')).toBe('row');
    }
  });

  it('行は、正常 → 注意 → 異常 → 不明の順。状態名・件数・割合（整数%）を示す', () => {
    renderBreakdown();

    const rows = screen.getAllByTestId(/^breakdown-(NORMAL|CAUTION|ERROR|UNKNOWN)$/);
    expect(rows.map((item) => item.getAttribute('data-testid'))).toEqual([
      'breakdown-NORMAL',
      'breakdown-CAUTION',
      'breakdown-ERROR',
      'breakdown-UNKNOWN',
    ]);
    const cells = (status: string) =>
      [...row(status).querySelectorAll('th, td')].map((cell) => cell.textContent.trim());
    expect(cells('NORMAL').slice(0, 3)).toEqual(['正常', '5', '50%']);
    expect(cells('CAUTION').slice(0, 3)).toEqual(['注意', '2', '20%']);
    expect(cells('ERROR').slice(0, 3)).toEqual(['異常', '1', '10%']);
    expect(cells('UNKNOWN').slice(0, 3)).toEqual(['不明', '2', '20%']);
  });

  it('意味の列は、状態ごとの意味（STATUS_MEANINGS）。行に、状態の意味を読める（凡例を開かなくてよい）', () => {
    renderBreakdown();

    const meaning = (status: string) => screen.getByTestId(`breakdown-meaning-${status}`);
    expect(meaning('NORMAL').textContent).toBe('判断基準を満たしています');
    expect(meaning('CAUTION').textContent).toBe(
      '正常ではありませんが、異常ほどではありません。農作業者の確認が望ましい状態です',
    );
    expect(meaning('ERROR').textContent).toBe(
      '判断基準を満たしていません。農作業者の対応が必要です',
    );
    expect(meaning('UNKNOWN').textContent).toBe('評価に必要なデータが足りず、評価できません');
    for (const status of ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN']) {
      expect(row(status).contains(meaning(status))).toBe(true);
      expect(meaning(status).tagName).toBe('TD');
    }
  });

  it('見える見出しは、部品にもない（表の名前は、読み上げ用の caption）', () => {
    renderBreakdown();

    expect(screen.queryByRole('heading')).toBeNull();
    const caption = screen.getByRole('table').querySelector('caption');
    expect(caption?.className).toContain('visually-hidden');
  });

  it('状態は、アイコン＋状態名で示す（色だけに頼らない）', () => {
    renderBreakdown();

    for (const status of ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN']) {
      expect(row(status).querySelector('svg.icon, svg[class*="icon"]')).not.toBeNull();
    }
  });

  it('0 件の状態も、行は残る（0 件・0%）', () => {
    renderBreakdown({ NORMAL: 10, CAUTION: 0, ERROR: 0, UNKNOWN: 0 });

    const cells = within(row('CAUTION')).getAllByRole('cell');
    expect(cells.slice(0, 2).map((cell) => cell.textContent)).toEqual(['0', '0%']);
  });

  it('割合は四捨五入の整数。合計が 100% にならなくてもよい（3 つが 1/3 ずつなら、33%・33%・33%）', () => {
    renderBreakdown(
      { NORMAL: 1, CAUTION: 1, ERROR: 1, UNKNOWN: 0 },
      { NORMAL: ['A'], CAUTION: ['B'], ERROR: ['C'], UNKNOWN: [] },
    );

    expect(within(row('NORMAL')).getAllByRole('cell')[1]?.textContent).toBe('33%');
    expect(within(row('ERROR')).getAllByRole('cell')[1]?.textContent).toBe('33%');
  });

  it('表には、総数を含む名前（読み上げ用）がある', () => {
    renderBreakdown();

    expect(screen.getByRole('table', { name: '状態ごとの観点の数（全 10 観点）' })).toBeDefined();
  });
});

describe('ドーナツ', () => {
  it('SVG は aria-hidden（表が同じ内容を伝える）。扇形は、Tab の停止点にしない', () => {
    renderBreakdown();

    const svg = screen.getByTestId('breakdown-donut');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
    for (const status of ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN']) {
      expect(segment(status).hasAttribute('tabindex')).toBe(false);
    }
    // Tab の停止点は、表の行だけ
    for (const status of ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN']) {
      expect(row(status).getAttribute('tabindex')).toBe('0');
    }
    expect(svg.querySelectorAll('[tabindex]')).toHaveLength(0);
  });

  it('中央に、観点の総数（合計から求める）と、小さく「観点」を示す', () => {
    renderBreakdown();

    const svg = screen.getByTestId('breakdown-donut');
    expect(within(svg).getByTestId('breakdown-total').textContent).toBe('10');
    expect(within(svg).getByTestId('breakdown-total-unit').textContent).toBe('観点');
  });

  it('扇形は、件数のある状態だけ（0 件の扇形は描かない）。ない状態の扇形はない', () => {
    renderBreakdown(
      { NORMAL: 6, CAUTION: 0, ERROR: 0, UNKNOWN: 4 },
      {
        NORMAL: ['A'],
        CAUTION: [],
        ERROR: [],
        UNKNOWN: ['B'],
      },
    );

    expect(screen.queryByTestId('breakdown-segment-CAUTION')).toBeNull();
    expect(screen.queryByTestId('breakdown-segment-ERROR')).toBeNull();
    expect(screen.getByTestId('breakdown-segment-NORMAL')).toBeDefined();
    expect(screen.getByTestId('breakdown-segment-UNKNOWN')).toBeDefined();
  });

  it('全観点が同じ状態のときは、扇形は 1 つ（完全な輪。evenodd で、内側を抜く）', () => {
    renderBreakdown(
      { NORMAL: 10, CAUTION: 0, ERROR: 0, UNKNOWN: 0 },
      {
        NORMAL: ['A'],
        CAUTION: [],
        ERROR: [],
        UNKNOWN: [],
      },
    );

    const segments = screen
      .getByTestId('breakdown-donut')
      .querySelectorAll('[data-testid^="breakdown-segment-"]');
    expect(segments).toHaveLength(1);
    expect(segments[0]?.getAttribute('fill-rule')).toBe('evenodd');
    expect(segments[0]?.getAttribute('d')).not.toContain('NaN');
  });

  it('不明の扇形は、斜線のパターンで塗る（色の差だけに頼らない）。ほかの状態は、パターンを使わない', () => {
    renderBreakdown();

    const unknownFill = segment('UNKNOWN').getAttribute('fill') ?? '';
    const match = /^url\(#(.+)\)$/.exec(unknownFill);
    expect(match).not.toBeNull();
    const pattern = document.getElementById(match?.[1] ?? '');
    expect(pattern?.tagName.toLowerCase()).toBe('pattern');
    expect(pattern?.querySelector('line')).not.toBeNull();
    for (const status of ['NORMAL', 'CAUTION', 'ERROR']) {
      expect(segment(status).getAttribute('fill')).toBeNull();
    }
  });

  it('総数が 0 のときも壊れない（扇形なし・中央は 0）', () => {
    renderBreakdown(
      { NORMAL: 0, CAUTION: 0, ERROR: 0, UNKNOWN: 0 },
      {
        NORMAL: [],
        CAUTION: [],
        ERROR: [],
        UNKNOWN: [],
      },
    );

    expect(screen.getByTestId('breakdown-total').textContent).toBe('0');
    expect(screen.queryByTestId('breakdown-segment-NORMAL')).toBeNull();
  });
});

describe('吹き出し: キーボード（フォーカス）', () => {
  it('はじめは、どの吹き出しも出ていない', () => {
    renderBreakdown();

    for (const status of ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN']) {
      expect(popover(status)).toBeNull();
    }
  });

  it('行にフォーカスすると、その状態の観点名の一覧だけが出る（表示順のまま。リンクにしない）', () => {
    renderBreakdown();

    fireEvent.focus(row('CAUTION'));

    const open = popover('CAUTION');
    expect(open).not.toBeNull();
    expect([...(open?.querySelectorAll('li') ?? [])].map((item) => item.textContent)).toEqual([
      '環境適応性',
      '省力化',
    ]);
    expect(open?.querySelector('a, button')).toBeNull();
    expect(popover('NORMAL')).toBeNull();
    // 一覧だけ（見出し・件数などを足さない）
    expect(open?.textContent).toBe('環境適応性省力化');
  });

  it('0 件の状態は、「該当なし」を示す', () => {
    renderBreakdown(
      { NORMAL: 10, CAUTION: 0, ERROR: 0, UNKNOWN: 0 },
      {
        NORMAL: ['A'],
        CAUTION: [],
        ERROR: [],
        UNKNOWN: [],
      },
    );

    fireEvent.focus(row('ERROR'));

    expect(popover('ERROR')?.textContent).toBe('該当なし');
  });

  it('フォーカスが外れると閉じる。別の行へ移ると、その行の吹き出しだけになる', () => {
    renderBreakdown();
    fireEvent.focus(row('NORMAL'));
    expect(popover('NORMAL')).not.toBeNull();

    fireEvent.blur(row('NORMAL'), { relatedTarget: row('CAUTION') });
    fireEvent.focus(row('CAUTION'));

    expect(popover('NORMAL')).toBeNull();
    expect(popover('CAUTION')).not.toBeNull();

    fireEvent.blur(row('CAUTION'), { relatedTarget: document.body });
    expect(popover('CAUTION')).toBeNull();
  });

  it('Esc で閉じる（フォーカスは、行に残る）。もう一度フォーカスし直すと、また開く', () => {
    renderBreakdown();
    const target = row('ERROR');
    target.focus();
    fireEvent.focus(target);
    expect(popover('ERROR')).not.toBeNull();

    fireEvent.keyDown(target, { key: 'Escape' });

    expect(popover('ERROR')).toBeNull();
    expect(document.activeElement).toBe(target);
    fireEvent.blur(target);
    fireEvent.focus(target);
    expect(popover('ERROR')).not.toBeNull();
  });

  it('Enter・Space で、開閉を切り替えられる', () => {
    renderBreakdown();
    const target = row('NORMAL');

    fireEvent.keyDown(target, { key: 'Enter' });
    expect(popover('NORMAL')).not.toBeNull();
    fireEvent.keyDown(target, { key: ' ' });
    expect(popover('NORMAL')).toBeNull();
    fireEvent.keyDown(target, { key: 'a' });
    expect(popover('NORMAL')).toBeNull();
  });
});

describe('吹き出し: タップ', () => {
  it('行のタップで開き、もう一度タップすると閉じる（開閉の切り替え）', () => {
    renderBreakdown();

    fireEvent.click(row('UNKNOWN'));
    expect(popover('UNKNOWN')).not.toBeNull();

    fireEvent.click(row('UNKNOWN'));
    expect(popover('UNKNOWN')).toBeNull();
  });

  it('別の行をタップすると、そちらに切り替わる', () => {
    renderBreakdown();
    fireEvent.click(row('NORMAL'));

    fireEvent.click(row('ERROR'));

    expect(popover('NORMAL')).toBeNull();
    expect(popover('ERROR')).not.toBeNull();
  });

  it('扇形のタップでも、同じ状態の吹き出しを開閉する', () => {
    renderBreakdown();

    fireEvent.click(segment('CAUTION'));
    expect(popover('CAUTION')).not.toBeNull();

    fireEvent.click(segment('CAUTION'));
    expect(popover('CAUTION')).toBeNull();
  });

  it('外側のタップで閉じる。内側（ドーナツ・表）のタップでは、閉じない', () => {
    renderBreakdown();
    fireEvent.click(row('NORMAL'));

    fireEvent.pointerDown(screen.getByTestId('breakdown-donut'));
    expect(popover('NORMAL')).not.toBeNull();

    fireEvent.pointerDown(document.body);
    expect(popover('NORMAL')).toBeNull();
  });

  it('タッチでは、タップで行にフォーカスが移っても（フォーカスで開く動き）、続くクリックで閉じてしまわない', () => {
    renderBreakdown();
    const target = row('NORMAL');

    // タップの順序: pointerdown → フォーカス → click
    fireEvent.pointerDown(target, { pointerType: 'touch' });
    fireEvent.focus(target);
    expect(popover('NORMAL')).toBeNull();
    fireEvent.click(target);

    expect(popover('NORMAL')).not.toBeNull();
  });

  it('マウスでは、ホバーで開いたあとのクリックで、閉じない（開いたままにする）', () => {
    renderBreakdown();
    const target = row('NORMAL');

    fireEvent.pointerEnter(target, { pointerType: 'mouse' });
    fireEvent.pointerDown(target, { pointerType: 'mouse' });
    fireEvent.focus(target);
    fireEvent.click(target);

    expect(popover('NORMAL')).not.toBeNull();
  });
});

describe('吹き出し: ホバー（マウス）', () => {
  it('行にホバーすると開き、離れると、少し待って閉じる', () => {
    renderBreakdown();

    fireEvent.pointerEnter(row('ERROR'), { pointerType: 'mouse' });
    expect(popover('ERROR')).not.toBeNull();

    fireEvent.pointerLeave(row('ERROR'), { pointerType: 'mouse' });
    // 少し待つ間は、まだ出ている（吹き出しの上へ移れる）
    expect(popover('ERROR')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(popover('ERROR')).toBeNull();
  });

  it('吹き出しの上へ動かしても、消えない（WCAG 1.4.13。ホバーできる）。吹き出しの上から出ると、閉じる', () => {
    renderBreakdown();
    fireEvent.pointerEnter(row('ERROR'), { pointerType: 'mouse' });
    fireEvent.pointerLeave(row('ERROR'), { pointerType: 'mouse' });

    // 行を出て、吹き出しに入る（吹き出しは、行の中にあるため、行の enter が再び起きる）
    fireEvent.pointerEnter(row('ERROR'), { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(popover('ERROR')).not.toBeNull();

    fireEvent.pointerLeave(row('ERROR'), { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(popover('ERROR')).toBeNull();
  });

  it('扇形にホバーすると、同じ状態の吹き出しが開く（同じ内容）。扇形から吹き出しへ動いても、消えない', () => {
    renderBreakdown();

    fireEvent.pointerEnter(segment('CAUTION'), { pointerType: 'mouse' });

    expect(
      [...(popover('CAUTION')?.querySelectorAll('li') ?? [])].map((item) => item.textContent),
    ).toEqual(['環境適応性', '省力化']);

    fireEvent.pointerLeave(segment('CAUTION'), { pointerType: 'mouse' });
    fireEvent.pointerEnter(row('CAUTION'), { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(popover('CAUTION')).not.toBeNull();
  });

  it('扇形にホバーした状態は、表の行も強調し、行にホバーした状態は、扇形も強調する（ほかの扇形は、薄くなる）', () => {
    renderBreakdown();
    const root = screen.getByTestId('breakdown');
    expect(root.hasAttribute('data-active')).toBe(false);

    fireEvent.pointerEnter(segment('ERROR'), { pointerType: 'mouse' });
    expect(row('ERROR').className).toContain('is-active');
    expect(segment('ERROR').getAttribute('class')).toContain('is-active');
    expect(row('NORMAL').className).not.toContain('is-active');
    expect(root.getAttribute('data-active')).toBe('ERROR');

    fireEvent.pointerLeave(segment('ERROR'), { pointerType: 'mouse' });
    fireEvent.pointerEnter(row('UNKNOWN'), { pointerType: 'mouse' });
    expect(segment('UNKNOWN').getAttribute('class')).toContain('is-active');
    expect(segment('ERROR').getAttribute('class')).not.toContain('is-active');
    expect(row('ERROR').className).not.toContain('is-active');
  });

  it('タッチの pointerenter・pointerleave では、開閉しない（タップの click で切り替える）', () => {
    renderBreakdown();

    fireEvent.pointerEnter(row('NORMAL'), { pointerType: 'touch' });
    expect(popover('NORMAL')).toBeNull();

    fireEvent.click(row('NORMAL'));
    fireEvent.pointerLeave(row('NORMAL'), { pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(popover('NORMAL')).not.toBeNull();
  });

  it('Esc で、マウスを動かさなくても閉じる（WCAG 1.4.13。閉じられる）', () => {
    renderBreakdown();
    fireEvent.pointerEnter(row('NORMAL'), { pointerType: 'mouse' });

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(popover('NORMAL')).toBeNull();
  });

  it('開いていないときは、Esc・外側のタップを受け付けない（何も起きない）', () => {
    renderBreakdown();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.pointerDown(document.body);

    expect(popover('NORMAL')).toBeNull();
  });

  it('画面から外れる（アンマウント）と、閉じるための待ちを残さない', () => {
    const view = renderBreakdown();
    fireEvent.pointerEnter(row('NORMAL'), { pointerType: 'mouse' });
    fireEvent.pointerLeave(row('NORMAL'), { pointerType: 'mouse' });

    view.unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('スクリーンリーダー', () => {
  it('行は、観点名の一覧を、説明（aria-describedby）として持つ。吹き出しが閉じていても、読み上げ用のテキストは DOM にある', () => {
    renderBreakdown();

    const describedBy = row('CAUTION').getAttribute('aria-describedby') ?? '';
    const description = document.getElementById(describedBy);
    expect(description?.textContent).toBe('該当する観点: 環境適応性、省力化');
    expect(popover('CAUTION')).toBeNull();
    // 画面には出さない（visually-hidden）。同じ ID が、行ごとに別々
    expect(description?.closest('.visually-hidden')).not.toBeNull();
    const ids = ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN'].map((status) =>
      row(status).getAttribute('aria-describedby'),
    );
    expect(new Set(ids).size).toBe(4);
  });

  it('0 件の行の説明は、「該当なし」', () => {
    renderBreakdown(
      { NORMAL: 10, CAUTION: 0, ERROR: 0, UNKNOWN: 0 },
      {
        NORMAL: ['A'],
        CAUTION: [],
        ERROR: [],
        UNKNOWN: [],
      },
    );

    const id = row('CAUTION').getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(id)?.textContent).toBe('該当なし');
  });

  it('見える吹き出しは、読み上げの対象から外す（説明と二重に読まれないように、aria-hidden）', () => {
    renderBreakdown();

    fireEvent.focus(row('NORMAL'));

    expect(popover('NORMAL')?.getAttribute('aria-hidden')).toBe('true');
  });
});
