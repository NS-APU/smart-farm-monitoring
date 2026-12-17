/**
 * タブ（共通の部品）。一度に 1 つの内容だけを示し、タブで切り替える。
 * アクセシブルなタブ: `role="tablist"`・`role="tab"`・`aria-selected`・`role="tabpanel"`。
 * 選んでいるタブだけがタブ順（`tabIndex=0`）に入り、左右の矢印キーで前後のタブへ移る（端は反対側へ。Home・End は先頭・末尾）。
 * 矢印キーで移ったタブは、すぐに選ぶ（フォーカスと選択が連動する）。
 * 選んでいるタブの管理（状態・URL への保持）は、呼び出し側が行う（`selectedId`・`onSelect`）。
 */

import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem {
  readonly id: string;
  readonly label: string;
}

export interface TabsProps {
  readonly tabs: readonly TabItem[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
  /** タブの一覧の名前（スクリーンリーダー向け）。 */
  readonly label: string;
  /** 要素の `id`・`data-testid` の接頭辞（同じ画面に複数のタブを置くときに区別する）。 */
  readonly idPrefix: string;
  /** 選んでいるタブの内容。 */
  readonly children: ReactNode;
}

export function tabElementId(idPrefix: string, tabId: string): string {
  return `${idPrefix}-tab-${tabId}`;
}

export function tabPanelId(idPrefix: string, tabId: string): string {
  return `${idPrefix}-panel-${tabId}`;
}

export function Tabs(props: TabsProps): ReactNode {
  const { tabs, selectedId, idPrefix } = props;
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  function move(index: number): void {
    const target = tabs[(index + tabs.length) % tabs.length];
    if (target === undefined) {
      return;
    }
    props.onSelect(target.id);
    buttons.current.get(target.id)?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        move(index + 1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        move(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        move(0);
        break;
      case 'End':
        event.preventDefault();
        move(tabs.length - 1);
        break;
      default:
        break;
    }
  }

  return (
    <div>
      <div role="tablist" aria-label={props.label} className="tab-list">
        {tabs.map((tab, index) => {
          const selected = tab.id === selectedId;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                if (element === null) {
                  buttons.current.delete(tab.id);
                } else {
                  buttons.current.set(tab.id, element);
                }
              }}
              type="button"
              role="tab"
              id={tabElementId(idPrefix, tab.id)}
              className="tab-button"
              aria-selected={selected}
              aria-controls={selected ? tabPanelId(idPrefix, tab.id) : undefined}
              tabIndex={selected ? 0 : -1}
              data-testid={`${idPrefix}-tab-${tab.id}`}
              onClick={() => {
                props.onSelect(tab.id);
              }}
              onKeyDown={(event) => {
                handleKeyDown(event, index);
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={tabPanelId(idPrefix, selectedId)}
        aria-labelledby={tabElementId(idPrefix, selectedId)}
        data-testid={`${idPrefix}-panel`}
      >
        {props.children}
      </div>
    </div>
  );
}
