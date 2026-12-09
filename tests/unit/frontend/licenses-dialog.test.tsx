/**
 * ライセンスのダイアログ（components/licenses-dialog.tsx）の、読み込みに失敗したときの単体テスト。
 * 一覧の表示・開閉・閉じ方は、user-menu.test.tsx（ユーザーメニューの「ライセンス」）が確認する。
 */

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LicensesDialog } from '../../../src/frontend/components/licenses-dialog.tsx';

vi.mock('../../../src/frontend/third-party-licenses.json', () => {
  throw new Error('読み込みの失敗（テスト用）');
});

describe('LicensesDialog: 読み込みの失敗', () => {
  it('ライセンスの情報を読み込めないときは、ダイアログの中に、案内を示す（画面全体は、壊さない）', async () => {
    render(<LicensesDialog onClose={() => undefined} />);

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toContain('ライセンスの情報を読み込めませんでした');
    expect(screen.getByRole('dialog', { name: 'ライセンス' })).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
