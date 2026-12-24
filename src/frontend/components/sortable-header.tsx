/**
 * 一覧の表の列ヘッダーでの並べ替え（PC 画面。900px を超える幅）。ヘッダーのボタンを押すと、その列で並べ替える。
 * 並べ替え中の列を押すと、向きを逆にする。ほかの列を押すと、その列の既定の向き（`defaultDirection`）で並べ替える。
 * 並べ替え中の列は、`aria-sort` と矢印で示す（色だけに頼らない）。
 * 狭い幅（900px 以下）は、表がカード表示になり、ヘッダーが見えないため、一覧の上の並べ替えの選択を使う（`useWideTable`）。
 */

import { useEffect, useRef, type ReactNode } from 'react';
import type { SortDirection } from '@smart-farm/shared/constants/sorting';
import { useMediaQuery } from '../hooks/use-media-query.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { Icon } from './icon.tsx';

/** 表がカード表示にならない幅（`.card-table` の境界。viewpoints.css）。 */
export const WIDE_TABLE_QUERY = '(min-width: 901px)';

/** 表を、列ヘッダーの並べ替え・データ行のスクロールで使う幅か（PC 画面）。 */
export function useWideTable(): boolean {
  return useMediaQuery(WIDE_TABLE_QUERY);
}

/**
 * 直前に押した列ヘッダー（並べ替えの項目）。並べ替えると、一覧を読み直す間、表が読み込み中の表示に替わり、ヘッダーが作り直される。
 * 作り直されたヘッダーが、この項目のものなら、フォーカスを戻す（キーボードで続けて操作できるように）。
 */
let pendingFocusKey: string | undefined;

/** 列ヘッダーを押したときの、次の並べ替え。 */
export function nextSort<Key extends string>(
  current: { readonly sort: Key; readonly direction: SortDirection },
  key: Key,
  defaultDirection: SortDirection,
): { readonly sort: Key; readonly direction: SortDirection } {
  if (current.sort === key) {
    return { sort: key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
  }
  return { sort: key, direction: defaultDirection };
}

export interface SortableHeaderProps<Key extends string> {
  readonly label: string;
  readonly sortKey: Key;
  /** 並べ替え中の項目と向き。 */
  readonly current: { readonly sort: Key; readonly direction: SortDirection };
  /** この列を押したとき、その列で並べ替えるときの向き（日時は新しい順、ほかは昇順など）。 */
  readonly defaultDirection: SortDirection;
  readonly onSort: (next: { readonly sort: Key; readonly direction: SortDirection }) => void;
  readonly className?: string;
}

export function SortableHeader<Key extends string>(props: SortableHeaderProps<Key>): ReactNode {
  const active = props.current.sort === props.sortKey;
  const direction = props.current.direction;
  const next = nextSort(props.current, props.sortKey, props.defaultDirection);
  const text = MESSAGES.form;
  const buttonRef = useRef<HTMLButtonElement>(null);
  // ヘッダーが作り直されたとき、直前に押した列なら、フォーカスを戻す
  useEffect(() => {
    if (pendingFocusKey === props.sortKey) {
      pendingFocusKey = undefined;
      buttonRef.current?.focus();
    }
  }, [props.sortKey]);
  return (
    <th
      scope="col"
      className={props.className}
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      data-sort-key={props.sortKey}
    >
      <button
        ref={buttonRef}
        type="button"
        className="sort-button"
        aria-label={text.sortByLabel(
          props.label,
          active ? (direction === 'asc' ? text.directionAsc : text.directionDesc) : undefined,
        )}
        onClick={() => {
          pendingFocusKey = props.sortKey;
          props.onSort(next);
        }}
      >
        <span>{props.label}</span>
        <Icon
          name={active ? (direction === 'asc' ? 'sort-asc' : 'sort-desc') : 'sort-none'}
          size={14}
        />
      </button>
    </th>
  );
}

/**
 * 一覧の表の枠。PC 画面（900px を超える幅）では、データ行を枠の中でスクロールし、ヘッダー行は固定する（CSS）。
 * 狭い幅は、これまでどおり、ページ全体のスクロール（表は、カード表示）。
 */
export function ListTableFrame(props: {
  readonly children: ReactNode;
  readonly testId?: string;
}): ReactNode {
  return (
    <div className="table-scroll list-table-scroll" data-testid={props.testId}>
      {props.children}
    </div>
  );
}
