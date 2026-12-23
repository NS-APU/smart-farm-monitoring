/**
 * ダイアログ・引き出しの中で、Tab の移動を閉じ込める（循環させる）ための共通の処理。
 * イベントを受ける場所（`document` か要素か）・Esc・最初のフォーカス・フォーカスの復帰は、各部品が担う。
 */

/** フォーカスを受けられる要素（Tab の循環の範囲を決める）。 */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Tab の処理に必要な、キーボードイベントの最小の形（React のイベントでも、ネイティブのイベントでもよい）。 */
export interface TabKeyEvent {
  readonly key: string;
  readonly shiftKey: boolean;
  preventDefault: () => void;
}

export interface CycleFocusOptions {
  /** true なら、フォーカスがコンテナの外にあるとき、先頭の要素へ移す。 */
  readonly outsideToFirst?: boolean;
}

/** コンテナの中の、フォーカスを受けられる要素（文書の順）。 */
export function focusableIn(container: ParentNode): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

/**
 * Tab・Shift+Tab を、コンテナの中で循環させる（末尾の次は先頭、先頭の前は末尾）。
 * Tab 以外のキー・コンテナなし・フォーカスを受けられる要素が 0 個のときは、何もしない。
 */
export function cycleFocusOnTab(
  event: TabKeyEvent,
  container: HTMLElement | null,
  options: CycleFocusOptions = {},
): void {
  if (event.key !== 'Tab' || container === null) {
    return;
  }
  const items = focusableIn(container);
  const first = items.at(0);
  const last = items.at(-1);
  if (first === undefined || last === undefined) {
    return;
  }
  if (options.outsideToFirst === true && !container.contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
