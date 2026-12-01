/**
 * 「現在」（短期の評価）の見出し。観点ごとの基準を示す（ADR-0028 の D-1）。
 * 収穫精度は「本日（0 時〜）」、収穫速度・環境適応性は「最新の値（HH:mm の記録）」（日本時間）。基準のない観点（「現在」を持たない観点）は、「現在」だけ。
 */

import {
  SHORT_WINDOW_KIND_BY_VIEWPOINT,
  type ViewpointId,
} from '@smart-farm/shared/constants/viewpoints';
import { MESSAGES } from '../i18n/messages.ts';
import { formatTimeJst } from './format.ts';

/**
 * 「現在」の基準（「本日（0 時〜）」「最新の値（HH:mm の記録）」）。基準のない観点（「現在」を持たない観点）は、null。
 * ダッシュボードの「現在」のカードの小見出しに、基準だけを示すために使う（見出しの「現在」は、セクションの見出しが示す。#604）。
 * @param basisObservedAt 最新の値で評価する観点の、使った最新の値の計測日時（ない・不明は null か省略。「最新の値」だけを示す）
 */
export function currentBasis(
  viewpointId: ViewpointId,
  basisObservedAt: string | null | undefined,
): string | null {
  const { viewpoint } = MESSAGES;
  switch (SHORT_WINDOW_KIND_BY_VIEWPOINT[viewpointId]) {
    case 'CALENDAR_DAY':
      return viewpoint.currentBasisToday;
    case 'LATEST':
      return viewpoint.currentBasisLatest(
        basisObservedAt === null || basisObservedAt === undefined
          ? null
          : formatTimeJst(basisObservedAt),
      );
    default:
      return null;
  }
}

/** 「現在」の見出し（観点の詳細。基準があれば「現在 ─ 基準」）。引数は `currentBasis` と同じ。 */
export function currentTitle(
  viewpointId: ViewpointId,
  basisObservedAt: string | null | undefined,
): string {
  const basis = currentBasis(viewpointId, basisObservedAt);
  const { viewpoint } = MESSAGES;
  return basis === null ? viewpoint.currentTitle : viewpoint.currentTitleWithBasis(basis);
}
