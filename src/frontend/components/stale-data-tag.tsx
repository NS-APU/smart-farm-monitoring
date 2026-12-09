/**
 * 古いデータで判定した「現在」に付ける、丸いタグ「古いデータ」（ADR-0028 の D-1）。観点の詳細の指標の表の「主要」と同じ丸いタグ（`.tag`）。
 * 文字のタグのため、色だけに頼らない。カードの見出し行（状態バッジの隣）・観点の詳細の「現在」の見出し・推奨アクションの項目に付ける。
 */

import type { ReactNode } from 'react';
import { MESSAGES } from '../i18n/messages.ts';

export function StaleDataTag(props: { readonly testId?: string | undefined }): ReactNode {
  return (
    <span className="tag stale-data-tag" data-testid={props.testId}>
      {MESSAGES.dashboard.staleDataTag}
    </span>
  );
}
