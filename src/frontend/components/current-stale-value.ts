/**
 * 「現在」の、古いデータの表示。収穫速度・環境適応性の「現在」は、古さの上限を超えた値も、本日（日本時間の 0 時から）の記録なら、使って判定する
 * （状態は、新しい値と同じに判定する）。使った値のどれかが上限を超えているとき、結果が `basisStale` を持つ。画面は、その値の近くに注記を、
 * 見出し行にタグ「古いデータ」を示す（ADR-0028 の D-1）。
 */

import { MESSAGES } from '../i18n/messages.ts';
import { formatTimeJst } from './format.ts';

export interface CurrentValueSource {
  /** 古いデータで判定したか。項目がない（以前に保存した結果・古いサーバーの応答）は、古くないものとして扱う。 */
  readonly basisStale: boolean | undefined;
  /** 使った最新の値の計測日時（ISO 8601）。 */
  readonly basisObservedAt: string | null | undefined;
}

/**
 * 古いデータで判定しているときの、使った最新の値の計測日時（ISO 8601）。古くないとき・計測日時がないときは null
 * （注記・タグを出さない）。
 */
export function staleValueObservedAt(source: CurrentValueSource): string | null {
  if (
    source.basisStale !== true ||
    source.basisObservedAt === null ||
    source.basisObservedAt === undefined
  ) {
    return null;
  }
  return source.basisObservedAt;
}

/** 古いデータの注記（「この値は 11:00 の記録です（古いデータのため、設備の今の状態と違う可能性があります）」）。計測日時は、日本時間の時刻（分まで）。 */
export function staleValueNote(observedAt: string): string {
  return MESSAGES.viewpoint.currentStaleValueNote(formatTimeJst(observedAt));
}
