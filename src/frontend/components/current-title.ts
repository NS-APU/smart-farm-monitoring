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
 * @param basisObservedAt 最新の値で評価する観点の、使った最新の値の計測日時（ない・不明は null か省略。「最新の値」だけを示す）
 */
export function currentTitle(
  viewpointId: ViewpointId,
  basisObservedAt: string | null | undefined,
): string {
  const { viewpoint } = MESSAGES;
  switch (SHORT_WINDOW_KIND_BY_VIEWPOINT[viewpointId]) {
    case 'CALENDAR_DAY':
      return viewpoint.currentTitleWithBasis(viewpoint.currentBasisToday);
    case 'LATEST':
      return viewpoint.currentTitleWithBasis(
        viewpoint.currentBasisLatest(
          basisObservedAt === null || basisObservedAt === undefined
            ? null
            : formatTimeJst(basisObservedAt),
        ),
      );
    default:
      return viewpoint.currentTitle;
  }
}
