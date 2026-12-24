/**
 * 画面遷移のあとに、スクロールを先頭に戻し、本文（`#main`）へフォーカスを移す。
 * キーボード・スクリーンリーダーの利用者が、遷移前の位置・フォーカスを引きずらないようにする。
 * 動かすのは、パス名が変わる遷移（リンク・`navigate`）のときだけ。初回の表示・クエリだけの変更
 * （ドロワー・絞り込み・ページ送り）・置き換え（リダイレクト）・ブラウザの戻る/進むでは、動かさない。
 */

import { useEffect } from 'react';
import { consumeFocusAfterNavigation, useLocation } from '../router/router.tsx';

export function useNavigationFocus(): void {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!consumeFocusAfterNavigation()) {
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [pathname]);
}
