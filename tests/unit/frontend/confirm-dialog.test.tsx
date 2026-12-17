/**
 * 確認のダイアログ（ConfirmDialog）の、対象の項目（ラベルと値）と、影響の説明（注記）の単体テスト。
 * フォーカス・キーボード操作は、accessibility.test.tsx。
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConfirmDialog } from '../../../src/frontend/components/form-controls.tsx';
import {
  confirmDetailsOf,
  confirmNotesOf,
  requireElement,
} from '../../support/management-frontend.ts';

const BASE = {
  title: '削除しますか',
  message: '元に戻す操作はありません',
  confirmLabel: '削除',
  onConfirm: () => undefined,
  onCancel: () => undefined,
} as const;

describe('確認のダイアログ: 対象の項目と影響の説明', () => {
  it('対象の項目（ラベルと値）を、渡した順に、定義リスト（dt・dd）で示す', () => {
    render(
      <ConfirmDialog
        {...BASE}
        details={[
          { label: 'コード値', value: 'CHARGING' },
          { label: '名称', value: '充電中' },
        ]}
      />,
    );

    const dialog = screen.getByRole('alertdialog');
    expect(confirmDetailsOf(dialog)).toEqual({ コード値: 'CHARGING', 名称: '充電中' });
    expect(Array.from(dialog.querySelectorAll('dt')).map((node) => node.textContent)).toEqual([
      'コード値',
      '名称',
    ]);
  });

  it('影響の説明（注記）を、渡した順に、箇条書きで示す。説明（message）は、そのまま残る', () => {
    render(
      <ConfirmDialog {...BASE} notes={['次の評価から反映されます', '過去の評価は保持します']} />,
    );

    const dialog = screen.getByRole('alertdialog');
    expect(confirmNotesOf(dialog)).toEqual(['次の評価から反映されます', '過去の評価は保持します']);
    expect(within(dialog).getByText('元に戻す操作はありません')).toBeDefined();
  });

  it('対象の項目・注記を渡さない（または空）と、対象の項目も注記も表示しない（既存の使い方は、変わらない）', () => {
    const { rerender } = render(<ConfirmDialog {...BASE} />);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.querySelector('.dialog-details')).toBeNull();
    expect(dialog.querySelector('.dialog-notes')).toBeNull();

    rerender(<ConfirmDialog {...BASE} details={[]} notes={[]} />);
    expect(dialog.querySelector('.dialog-details')).toBeNull();
    expect(dialog.querySelector('.dialog-notes')).toBeNull();
  });

  it('対象の項目・注記があっても、取り消し側（キャンセル）が先に並び、確認のボタンは、確認の文言で押せる', () => {
    render(
      <ConfirmDialog
        {...BASE}
        details={[{ label: '名称', value: '充電中' }]}
        notes={['次の評価から反映されます']}
      />,
    );

    const buttons = within(screen.getByRole('alertdialog')).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['キャンセル', '削除']);
  });
});

describe('確認のダイアログ: ヘッダー', () => {
  it('タイトルは、本文とは別のヘッダー（dialog-head）に置き、ダイアログの名前になる。ヘッダーに閉じるボタンは置かない', () => {
    render(<ConfirmDialog {...BASE} question="削除しますか？" />);

    const dialog = screen.getByRole('alertdialog', { name: '削除しますか' });
    const head = requireElement(dialog.querySelector<HTMLElement>('.dialog-head'));
    expect(within(head).getByRole('heading', { name: '削除しますか' })).toBeDefined();
    expect(within(head).queryAllByRole('button')).toHaveLength(0);
    // 本文（問いかけ・説明・ボタン）は、ヘッダーの外
    const body = requireElement(dialog.querySelector<HTMLElement>('.dialog-body'));
    expect(head.contains(body)).toBe(false);
    expect(within(body).getByTestId('confirm-question')).toBeDefined();
    expect(within(body).getAllByRole('button')).toHaveLength(2);
    expect(within(body).queryByRole('heading')).toBeNull();
  });
});

describe('確認のダイアログ: 問いかけ（question）', () => {
  it('問いかけを渡すと、タイトルの下（対象の項目・説明より前）に示す', () => {
    render(
      <ConfirmDialog
        {...BASE}
        question="ハウスを削除しますか？"
        details={[{ label: '名称', value: '第1ハウス' }]}
      />,
    );

    const dialog = screen.getByRole('alertdialog');
    const question = within(dialog).getByTestId('confirm-question');
    expect(question.textContent).toBe('ハウスを削除しますか？');
    const heading = within(dialog).getByRole('heading', { name: '削除しますか' });
    const follows = (before: Element, after: Element): boolean =>
      (before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(heading, question)).toBe(true);
    expect(follows(question, requireElement(dialog.querySelector('.dialog-details')))).toBe(true);
    expect(follows(question, within(dialog).getByText('元に戻す操作はありません'))).toBe(true);
  });

  it('問いかけを渡さなければ、問いかけは出さない（既存の使い方は、変わらない）', () => {
    render(<ConfirmDialog {...BASE} />);

    expect(screen.queryByTestId('confirm-question')).toBeNull();
  });
});

describe('確認のダイアログ: 名前を入力して確認する（D-28）', () => {
  const CONFIRMATION = {
    label: '確認のため、ハウスの名前を入力してください',
    expected: '第1ハウス',
  };
  const type = (input: HTMLElement, value: string): void => {
    fireEvent.change(input, { target: { value } });
  };

  it('入力欄が空のあいだは、確認のボタンを押せない。名前が一致すると、押せて、確認の操作が呼ばれる', () => {
    const confirmed: string[] = [];
    render(
      <ConfirmDialog
        {...BASE}
        typedConfirmation={CONFIRMATION}
        onConfirm={() => confirmed.push('ok')}
      />,
    );
    const confirm = screen.getByRole('button', { name: '削除' });
    const input = screen.getByLabelText(CONFIRMATION.label);

    expect(confirm).toHaveProperty('disabled', true);
    type(input, '第1ハウ');
    expect(confirm).toHaveProperty('disabled', true);
    fireEvent.click(confirm);
    expect(confirmed).toEqual([]);

    type(input, '第1ハウス');
    expect(confirm).toHaveProperty('disabled', false);
    fireEvent.click(confirm);
    expect(confirmed).toEqual(['ok']);
  });

  it('前後の空白は無視して比べる。名前の途中の違い（全角と半角など）は、一致しない', () => {
    render(<ConfirmDialog {...BASE} typedConfirmation={CONFIRMATION} />);
    const confirm = screen.getByRole('button', { name: '削除' });
    const input = screen.getByLabelText(CONFIRMATION.label);

    type(input, '  第1ハウス ');
    expect(confirm).toHaveProperty('disabled', false);

    type(input, '第１ハウス');
    expect(confirm).toHaveProperty('disabled', true);
  });

  it('処理中（busy）は、名前が一致していても、確認のボタンを押せない', () => {
    render(<ConfirmDialog {...BASE} busy typedConfirmation={CONFIRMATION} />);

    type(screen.getByLabelText(CONFIRMATION.label), '第1ハウス');

    expect(screen.getByRole('button', { name: '削除' })).toHaveProperty('disabled', true);
  });

  it('入力欄を渡さない使い方（既存）は、確認のボタンを、すぐ押せる。入力欄は、出ない', () => {
    render(<ConfirmDialog {...BASE} />);

    expect(screen.getByRole('button', { name: '削除' })).toHaveProperty('disabled', false);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
