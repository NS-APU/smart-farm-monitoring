/**
 * 変更履歴の記録の補助。対象の種類ごとに、作成・修正・削除の記録を、同じ形で行う。
 * 作成は変更前を、削除は変更後を、持たない（キーごと保存しない）。
 * 保存・再評価の順序は、呼び出す側のサービスが決める（ここでは固定しない）。
 */

import type { AuditTargetType } from '@smart-farm/shared/schemas/audit';
import type { UserId } from '@smart-farm/shared/schemas/common';
import type { AuditService } from './audit-service.ts';

export interface AuditRecorder {
  /** 作成を記録する（変更前なし）。 */
  created(targetId: string, actor: UserId, after: unknown): Promise<void>;
  /** 修正を記録する。 */
  updated(targetId: string, actor: UserId, before: unknown, after: unknown): Promise<void>;
  /** 削除を記録する（変更後なし）。 */
  deleted(targetId: string, actor: UserId, before: unknown): Promise<void>;
}

export function createAuditRecorder(
  audit: Pick<AuditService, 'record'>,
  targetType: AuditTargetType,
): AuditRecorder {
  return {
    created: (targetId, actor, after) =>
      audit.record({ operation: 'CREATE', targetType, targetId, actor, after }),
    updated: (targetId, actor, before, after) =>
      audit.record({ operation: 'UPDATE', targetType, targetId, actor, before, after }),
    deleted: (targetId, actor, before) =>
      audit.record({ operation: 'DELETE', targetType, targetId, actor, before }),
  };
}
