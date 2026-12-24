/** 画面遷移でのスクロールの先頭戻しと本文（#main）へのフォーカス移動（useNavigationFocus）の単体テスト。 */

import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNavigationFocus } from '../../../src/frontend/hooks/use-navigation-focus.ts';
import { Link, navigate } from '../../../src/frontend/router/router.tsx';

function Host(): ReactNode {
  useNavigationFocus();
  return (
    <>
      <Link to="/next">次へ</Link>
      <button type="button">操作</button>
      <main id="main" tabIndex={-1}>
        本文
      </main>
    </>
  );
}

describe('useNavigationFocus', () => {
  let scrollTo: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.history.replaceState(null, '', '/start');
    scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('初回の表示では、スクロールもフォーカスの移動もしない', () => {
    render(<Host />);

    expect(scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(document.getElementById('main'));
  });

  it('パス名が変わる遷移では、スクロールを先頭に戻し、#main にフォーカスを移す', () => {
    render(<Host />);

    act(() => {
      navigate('/next');
    });

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(document.getElementById('main'));
  });

  it('リンクのクリックによる遷移でも、#main にフォーカスを移す', () => {
    render(<Host />);

    act(() => {
      screen.getByRole('link', { name: '次へ' }).click();
    });

    expect(window.location.pathname).toBe('/next');
    expect(document.activeElement).toBe(document.getElementById('main'));
  });

  it('クエリだけの変更では、動かさない', () => {
    render(<Host />);
    screen.getByRole('button', { name: '操作' }).focus();

    act(() => {
      navigate('/start?page=2');
    });

    expect(scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '操作' }));
  });

  it('置き換え（リダイレクト）では、動かさない', () => {
    render(<Host />);
    screen.getByRole('button', { name: '操作' }).focus();

    act(() => {
      navigate('/next', { replace: true });
    });

    expect(scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '操作' }));
  });

  it('ブラウザの戻る・進む（popstate）では、動かさない（本文の描画前に立った印も下ろす）', () => {
    navigate('/next');

    window.dispatchEvent(new PopStateEvent('popstate'));
    render(<Host />);

    expect(scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(document.getElementById('main'));
  });

  it('ログイン直後の遷移でも動く（本文の描画前に立った印を、描画（マウント）したときに消費する）', () => {
    navigate('/next');

    render(<Host />);

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(document.getElementById('main'));
  });

  it('連続した遷移で、パス名が変わらない遷移が、先に立てた印を消さない', () => {
    navigate('/next');
    navigate('/next?page=2');

    render(<Host />);

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(document.getElementById('main'));
  });
});
