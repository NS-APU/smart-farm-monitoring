/**
 * 介入記録の絞り込み・並びの規則（ローカル実装と DynamoDB 実装で共通）。
 */

import { compareIsoInstants } from '@smart-farm/shared/time';
import type { Intervention } from '@smart-farm/shared/schemas/intervention';
import type { InterventionFilter } from '../../application/ports/repositories.ts';

/** 論理削除でなく、絞り込みに合うか。期間は、開始日時で判定する（両端を含む）。 */
export function matchesIntervention(
  intervention: Intervention,
  filter: InterventionFilter,
): boolean {
  const fromIso = filter.from?.toISOString();
  const toIso = filter.to?.toISOString();
  return (
    !intervention.isDeleted &&
    (filter.equipmentId === undefined || intervention.equipmentId === filter.equipmentId) &&
    (filter.equipmentIds === undefined || filter.equipmentIds.includes(intervention.equipmentId)) &&
    (filter.kind === undefined || intervention.kind === filter.kind) &&
    (filter.workType === undefined || intervention.workType === filter.workType) &&
    (filter.hasNotification === undefined ||
      (intervention.notificationId !== undefined) === filter.hasNotification) &&
    (fromIso === undefined || compareIsoInstants(intervention.startedAt, fromIso) >= 0) &&
    (toIso === undefined || compareIsoInstants(intervention.startedAt, toIso) <= 0)
  );
}

/** 開始日時の新しい順（同じ日時は、ID の新しい順）。DynamoDB の、ソートキー（`{開始日時}#{ID}`）の降順と同じ並び。 */
export function compareInterventionsNewestFirst(left: Intervention, right: Intervention): number {
  return (
    compareIsoInstants(right.startedAt, left.startedAt) ||
    (right.interventionId < left.interventionId
      ? -1
      : right.interventionId > left.interventionId
        ? 1
        : 0)
  );
}
