/**
 * 「最新の状況を読み込む」ボタン。ダッシュボードの更新ボタンと同じ見え方（`refresh-button`）で、
 * 読み込み中は、文言を変え、押せなくする（`aria-disabled`・`aria-busy`）。
 */

import type { ReactNode } from 'react';
import { MESSAGES } from '../i18n/messages.ts';
import { Icon } from './icon.tsx';

const TEXT = MESSAGES.ingestion;

export function ReloadButton(props: {
  readonly reloading: boolean;
  readonly onClick: () => void;
  readonly testId: string;
}): ReactNode {
  return (
    <button
      type="button"
      className="refresh-button"
      aria-disabled={props.reloading}
      aria-busy={props.reloading}
      data-testid={props.testId}
      onClick={props.onClick}
    >
      <Icon name="refresh" size={16} />
      {props.reloading ? TEXT.reloading : TEXT.reload}
    </button>
  );
}
