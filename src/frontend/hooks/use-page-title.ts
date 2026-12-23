/**
 * 画面のタイトル（ブラウザのタブ・履歴・スクリーンリーダー）を、本文（`#main`）の見出し（h1）に合わせる（V-154）。
 * 見出しは、データの読み込み後に変わる画面（観点の名称など）があるため、本文の変化を監視する。
 * ただし、見出しに関係する変化（見出しの中の変化・見出しの追加・削除）があったときだけ読み直し、
 * 読み取った結果が現在のタイトルと同じなら、書き込まない（ポーリングによる表の更新などでは、何もしない）。
 */

import { useEffect } from 'react';
import { MESSAGES } from '../i18n/messages.ts';
import { useLocation } from '../router/router.tsx';

/** 見出しの直下の文字（状態のバッジなどの子要素の文字は含めない）。なければ、見出し全体の文字。 */
function readTitle(main: HTMLElement): string {
  const heading = main.querySelector('h1');
  const text = Array.from(heading?.childNodes ?? [])
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .trim();
  const title = text === '' ? (heading?.textContent ?? '').trim() : text;
  return title === '' ? MESSAGES.appName : `${title} - ${MESSAGES.appName}`;
}

function isHeadingNode(node: Node): boolean {
  return node instanceof Element && (node.matches('h1') || node.querySelector('h1') !== null);
}

/** 変化が、見出しに関係するか（変化の対象が見出しの中、または、追加・削除された節点が見出しを含む）。 */
function affectsHeading(record: MutationRecord): boolean {
  const target = record.target instanceof Element ? record.target : record.target.parentElement;
  if (target?.closest('h1')) {
    return true;
  }
  return (
    Array.from(record.addedNodes).some(isHeadingNode) ||
    Array.from(record.removedNodes).some(isHeadingNode)
  );
}

export function usePageTitle(): void {
  const { pathname } = useLocation();
  useEffect(() => {
    const main = document.getElementById('main');
    if (main === null) {
      return undefined;
    }
    const update = (): void => {
      const title = readTitle(main);
      if (document.title !== title) {
        document.title = title;
      }
    };
    update();
    const observer = new MutationObserver((records) => {
      if (records.some(affectsHeading)) {
        update();
      }
    });
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
    };
  }, [pathname]);
}
