/**
 * 折りたたみの欄。見出し（h2）を押すと、開閉する。
 * - 観点の詳細の、推移・元データ（SC-03-4）: 既定は閉じる（`variant` なし）
 * - ダッシュボードの区画（SC-02。#603）: 見出しの帯（`variant="band"`）。背景色つきの帯の全体が、開閉の操作になる。
 *   見出し行に、閉じていても見える内容（`summaryExtra`）を添えられる（押せる部品は置かない。summary の中だから）
 * `<details>` を使うため、キーボード（Tab で届き、Enter・Space で開閉）・読み上げ（開閉の状態）に、標準で対応する。
 * 開閉の状態を、親が持つ（`open`・`onOpenChange`）と、期間・設備を切り替えて、欄が作り直されても、開いたままになる。
 * 親が持たなければ、ブラウザが持つ。全画面のページとドロワーで、同じ。
 */

import type { ReactNode } from 'react';

/** 折りたたみの欄の、開閉の状態（親が持つとき）。 */
export interface PanelOpenProps {
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
}

export function CollapsiblePanel(
  props: PanelOpenProps & {
    readonly testId: string;
    readonly headingId: string;
    readonly title: string;
    readonly children: ReactNode;
    /** 見出しの帯（ダッシュボードの区画）にするか。既定は、枠つきの欄。 */
    readonly variant?: 'band';
    /** 見出しの帯の見出し行に添える、閉じていても見える内容。 */
    readonly summaryExtra?: ReactNode;
  },
): ReactNode {
  const { onOpenChange } = props;
  const className = props.variant === 'band' ? 'section-band' : 'panel collapsible-panel';
  return (
    <details
      className={className}
      data-testid={props.testId}
      open={props.open}
      onToggle={(event) => {
        onOpenChange?.(event.currentTarget.open);
      }}
    >
      <summary>
        <h2 id={props.headingId}>{props.title}</h2>
        {props.summaryExtra === undefined ? null : (
          <span className="section-band-extra">{props.summaryExtra}</span>
        )}
      </summary>
      <div className="collapsible-body" data-testid={`${props.testId}-body`}>
        {props.children}
      </div>
    </details>
  );
}
