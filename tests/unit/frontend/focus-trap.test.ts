/**
 * Tab の循環（フォーカストラップ）の共通処理（lib/focus-trap.ts）の単体テスト。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FOCUSABLE_SELECTOR,
  cycleFocusOnTab,
  focusableIn,
} from '../../../src/frontend/lib/focus-trap.ts';

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error('テストの前提: 要素がある');
  }
  return element;
}

function setup(html: string): { container: HTMLElement; outside: HTMLElement } {
  document.body.innerHTML = `<button id="outside">外</button><div id="box">${html}</div>`;
  return { container: byId('box'), outside: byId('outside') };
}

function tabEvent(shiftKey = false, key = 'Tab') {
  return { key, shiftKey, preventDefault: vi.fn() };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('フォーカスを受けられる要素（FOCUSABLE_SELECTOR・focusableIn）', () => {
  it('無効なボタン・tabindex="-1" は含まず、summary・tabindex="0"・リンク・入力欄は含む', () => {
    const { container } = setup(
      '<a href="/x" id="a"></a><button id="b1" disabled></button><button id="b2"></button>' +
        '<div tabindex="-1" id="t1"></div><div tabindex="0" id="t2"></div>' +
        '<details><summary id="s"></summary></details><input id="i" /><input id="i2" disabled />' +
        '<select id="se"></select><textarea id="ta"></textarea><a id="nohref"></a>',
    );
    expect(focusableIn(container).map((element) => element.id)).toEqual([
      'a',
      'b2',
      't2',
      's',
      'i',
      'se',
      'ta',
    ]);
    expect(FOCUSABLE_SELECTOR).toContain('summary');
  });
});

describe('Tab の循環（cycleFocusOnTab）', () => {
  const HTML = '<button id="first"></button><button id="mid"></button><button id="last"></button>';

  it('末尾で Tab を押すと、先頭へ移る', () => {
    const { container } = setup(HTML);
    byId('last').focus();
    const event = tabEvent();
    cycleFocusOnTab(event, container);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(byId('first'));
  });

  it('先頭で Shift+Tab を押すと、末尾へ移る', () => {
    const { container } = setup(HTML);
    byId('first').focus();
    const event = tabEvent(true);
    cycleFocusOnTab(event, container);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(byId('last'));
  });

  it('途中では、何もしない（ブラウザの移動に任せる）', () => {
    const { container } = setup(HTML);
    byId('mid').focus();
    const event = tabEvent();
    cycleFocusOnTab(event, container);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(byId('mid'));
  });

  it('Tab 以外のキーでは、何もしない', () => {
    const { container } = setup(HTML);
    byId('last').focus();
    const event = tabEvent(false, 'Enter');
    cycleFocusOnTab(event, container);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(byId('last'));
  });

  it('コンテナがない（null）ときは、何もしない', () => {
    setup(HTML);
    const event = tabEvent();
    cycleFocusOnTab(event, null);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('フォーカスを受けられる要素が 0 個なら、何もしない（outsideToFirst でも）', () => {
    const { container, outside } = setup('<span>文字だけ</span>');
    outside.focus();
    const event = tabEvent();
    cycleFocusOnTab(event, container, { outsideToFirst: true });
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(outside);
  });

  it('フォーカスがコンテナの外にあるとき: outsideToFirst が真なら先頭へ移し、偽（既定）なら何もしない', () => {
    const { container, outside } = setup(HTML);
    outside.focus();
    const ignored = tabEvent();
    cycleFocusOnTab(ignored, container);
    expect(ignored.preventDefault).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(outside);

    const moved = tabEvent(true);
    cycleFocusOnTab(moved, container, { outsideToFirst: true });
    expect(moved.preventDefault).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(byId('first'));
  });

  it('要素が 1 個のときは、Tab も Shift+Tab も、その要素に留まる', () => {
    const { container } = setup('<button id="only"></button>');
    byId('only').focus();
    const forward = tabEvent();
    cycleFocusOnTab(forward, container);
    const backward = tabEvent(true);
    cycleFocusOnTab(backward, container);
    expect(forward.preventDefault).toHaveBeenCalledOnce();
    expect(backward.preventDefault).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(byId('only'));
  });
});
