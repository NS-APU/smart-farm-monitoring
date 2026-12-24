/**
 * 変更履歴（FR-4.2.3、NFR-5.7）。入力・変更・削除の操作を記録し、操作種別・変更者・期間で絞り込んで参照する。
 * 記録する対象: 手動入力、判断基準、設備、ステータスコード、ユーザー、取り込み設定。
 * 一覧の応答には、変更者の表示名（現在のユーザー名。保存しない）を付ける（SC-07-7）。
 */

import type { SortDirection } from '@smart-farm/shared/constants/sorting';
import type {
  AuditLogEntry,
  AuditLogListItem,
  AuditLogListResponse,
  AuditTargetType,
} from '@smart-farm/shared/schemas/audit';
import type { UserId } from '@smart-farm/shared/schemas/common';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { errorLogFields } from '../error-fields.ts';
import type { Logger } from '../ports/logger-port.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { IdGeneratorPort } from '../ports/id-generator-port.ts';
import { loadUserNames } from '../auth/user-display-names.ts';
import type { AuditLogRepository, UserRepository } from '../ports/repositories.ts';

export interface AuditRecordInput {
  readonly operation: AuditLogEntry['operation'];
  readonly targetType: AuditTargetType;
  readonly targetId: string;
  readonly actor: UserId;
  readonly before?: unknown;
  readonly after?: unknown;
}

export interface AuditListQuery {
  readonly operation?: AuditLogEntry['operation'] | undefined;
  readonly actor?: UserId | undefined;
  readonly targetType?: string | undefined;
  readonly targetId?: string | undefined;
  readonly from?: Date | undefined;
  readonly to?: Date | undefined;
  readonly direction?: SortDirection | undefined;
  readonly limit: number;
  readonly cursor?: string | undefined;
}

export interface AuditService {
  /**
   * 変更履歴を記録する。記録に失敗しても、例外を投げない（失敗はログ（error）に残す）。
   * 操作そのものの結果（保存済み）を、記録の失敗で変えないため（ADR-0035）。
   */
  record(input: AuditRecordInput): Promise<void>;
  list(query: AuditListQuery): Promise<AuditLogListResponse>;
}

export function createAuditService(deps: {
  auditLogs: AuditLogRepository;
  /** 変更者の表示名（現在のユーザー名）の解決に使う。 */
  users: Pick<UserRepository, 'list'>;
  clock: ClockPort;
  ids: IdGeneratorPort;
  logger: Logger;
}): AuditService {
  return {
    async record(input) {
      try {
        await deps.auditLogs.add({
          auditId: deps.ids.next(),
          occurredAt: deps.clock.now().toISOString(),
          operation: input.operation,
          targetType: input.targetType,
          targetId: input.targetId,
          actor: input.actor,
          ...omitUndefined({
            before: input.before,
            after: input.after,
          }),
        });
      } catch (error) {
        // 変更前後の値（利用者のデータ）は、ログに出さない
        deps.logger.error('変更履歴の記録に失敗しました。操作そのものは完了しています', {
          operation: input.operation,
          targetType: input.targetType,
          targetId: input.targetId,
          ...errorLogFields(error),
        });
      }
    },

    async list(query) {
      const page = await deps.auditLogs.list(
        omitUndefined({
          operation: query.operation,
          actor: query.actor,
          targetType: query.targetType,
          targetId: query.targetId,
          from: query.from,
          to: query.to,
          direction: query.direction,
        }),
        { limit: query.limit, cursor: query.cursor },
      );
      const nameOf = page.items.length === 0 ? undefined : await loadUserNames(deps.users);
      const items: AuditLogListItem[] = page.items.map((entry) => ({
        ...entry,
        ...omitUndefined({ actorName: nameOf?.(entry.actor) }),
      }));
      return { items, nextCursor: page.nextCursor };
    },
  };
}
