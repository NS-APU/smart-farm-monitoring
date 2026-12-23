/**
 * 取り込みログ・連携ログの絞り込み・並べ替えの規則（ローカル実装と DynamoDB 実装で共通）。
 * 同じ規則を、両方のアダプタが使い、契約テスト（tests/integration/repository-contract.test.ts）で同じ結果を保証する。
 */

import type { IngestionLogFilter } from '../../application/ports/repositories.ts';

/** 結果の絞り込み: 成功は SUCCESS。失敗は、FAILURE と、一部成功（PARTIAL）。指定がなければ、すべて。 */
export function matchesIngestionResult(
  result: 'SUCCESS' | 'PARTIAL' | 'FAILURE',
  wanted: IngestionLogFilter['result'],
): boolean {
  if (wanted === undefined) {
    return true;
  }
  return wanted === 'SUCCESS' ? result === 'SUCCESS' : result !== 'SUCCESS';
}

/** ハウス別の記録の並び: 新しい順（同じ日時は、ログ・ハウスの識別子の降順。DynamoDB のソートキーと同じ順）。 */
export function compareFacilityLogsNewestFirst(
  left: { readonly occurredAt: string; readonly logId: string; readonly facilityId: string },
  right: { readonly occurredAt: string; readonly logId: string; readonly facilityId: string },
): number {
  return (
    right.occurredAt.localeCompare(left.occurredAt) ||
    right.logId.localeCompare(left.logId) ||
    right.facilityId.localeCompare(left.facilityId)
  );
}
