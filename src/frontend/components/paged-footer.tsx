/**
 * 一覧のページ送り（前へ・次へ・ページ番号・表示範囲）。カーソル方式のページ分割（CursorPaging）と、
 * 次のページのカーソル（なければ null）から、`Pager` を描く。
 */

import type { ReactNode } from 'react';
import type { CursorPaging } from '../hooks/use-cursor-paging.ts';
import { Pager } from './form-controls.tsx';

export interface PagedFooterProps {
  readonly paging: CursorPaging;
  /** 次のページのカーソル（最後のページは null）。 */
  readonly nextCursor: string | null;
  /** 1 ページの件数（表示範囲「21〜30 件目」に使う）。 */
  readonly pageSize: number;
  /** このページの件数（表示範囲に使う）。 */
  readonly itemCount: number;
  /** ページ番号の要素のテスト ID（既存の識別子を保つときに指定する）。 */
  readonly pageTestId?: string;
}

export function PagedFooter(props: PagedFooterProps): ReactNode {
  const { paging, nextCursor } = props;
  return (
    <Pager
      pageNumber={paging.pageNumber}
      hasPrevious={paging.hasPrevious}
      hasNext={nextCursor !== null}
      onPrevious={paging.goPrevious}
      onNext={() => {
        if (nextCursor !== null) {
          paging.goNext(nextCursor);
        }
      }}
      pageSize={props.pageSize}
      itemCount={props.itemCount}
      {...(props.pageTestId === undefined ? {} : { pageTestId: props.pageTestId })}
    />
  );
}
