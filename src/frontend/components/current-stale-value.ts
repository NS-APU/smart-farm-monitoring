/**
 * 「現在」の、古い値の表示（#619 の論点 7）。収穫速度・環境適応性の「現在」は、最新の値の計測が古さの上限を超えたとき、
 * 状態は「不明」のまま、本日（日本時間の 0 時から）の最新の値を、表示用に返す（判定の印は付けない）。画面は、その値の近くに、
 * 計測時刻と、状態を判定していない理由を示す。
 */

import {
  isDataShortage,
  type EvaluationStatus,
  type UnknownReason,
} from '@smart-farm/shared/constants/status';
import { MESSAGES } from '../i18n/messages.ts';
import { formatTimeJst } from './format.ts';

export interface CurrentValueSource {
  readonly status: EvaluationStatus;
  readonly unknownReason: UnknownReason | null | undefined;
  /** 使った最新の値の計測日時（ISO 8601）。 */
  readonly basisObservedAt: string | null | undefined;
  /** 表示している値（欠損は null）。 */
  readonly values: readonly (number | null)[];
}

/**
 * 古い値を表示しているときの、その値の計測日時（ISO 8601）。表示していないときは null。
 * 「不明」（データ不足）で、値があり、計測日時があるときだけ、古い値の表示とする
 * （評価できている結果・待てば解消する理由の「不明」は、対象外）。
 */
export function staleValueObservedAt(source: CurrentValueSource): string | null {
  if (
    source.status !== 'UNKNOWN' ||
    !isDataShortage(source.unknownReason) ||
    source.basisObservedAt === null ||
    source.basisObservedAt === undefined ||
    source.values.every((value) => value === null)
  ) {
    return null;
  }
  return source.basisObservedAt;
}

/** 古い値の注記（「この値は 11:00 の記録です（古いため、状態は判定していません）」）。計測日時は、日本時間の時刻（分まで）。 */
export function staleValueNote(observedAt: string): string {
  return MESSAGES.viewpoint.currentStaleValueNote(formatTimeJst(observedAt));
}
