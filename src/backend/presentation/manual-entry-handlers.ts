/**
 * 手動入力・変更履歴のハンドラ（UC-06、UC-07、UC-18。SC-06〜SC-08）。
 * 薄く保つ: 入力の検証 → ユースケースの呼び出し → 応答。
 */

import type { Context } from 'hono';
import { z } from 'zod';
import { MANUAL_ENTRY_SORT_KEYS } from '@smart-farm/shared/constants/sorting';
import { DateRangeShape, PageQuerySchema, refineDateRange } from '@smart-farm/shared/schemas/api';
import { AUDIT_OPERATIONS, AUDIT_TARGET_TYPES } from '@smart-farm/shared/schemas/audit';
import { CategorySchema, EquipmentIdSchema, UserIdSchema } from '@smart-farm/shared/schemas/common';
import { ManualEntryRequestSchema } from '@smart-farm/shared/schemas/manual-entry';
import type { ApiDeps, AppEnv } from './api-deps.ts';
import { SortDirectionSchema, toOptionalDate } from './query-schemas.ts';
import { actorOf, pathParam, scopeOfRequest } from './request-helpers.ts';
import { parseJsonBody, parseQuery } from './request-parsing.ts';
import type { RouteHandler } from './route-types.ts';

const ManualEntryListQuerySchema = PageQuerySchema.extend({
  /** キーワード（全入力項目・入力者などの部分一致）。 */
  q: z.string().max(100).optional(),
  category: CategorySchema.optional(),
  equipmentId: EquipmentIdSchema.optional(),
  ...DateRangeShape,
  sort: z.enum(MANUAL_ENTRY_SORT_KEYS).default('observedAt'),
  direction: SortDirectionSchema,
}).superRefine(refineDateRange);

const AuditLogQuerySchema = PageQuerySchema.extend({
  operation: z.enum(AUDIT_OPERATIONS).optional(),
  actor: UserIdSchema.optional(),
  targetType: z.enum(AUDIT_TARGET_TYPES).optional(),
  /** 対象の ID（その対象の履歴だけを返す）。 */
  targetId: z.string().min(1).max(200).optional(),
  ...DateRangeShape,
  direction: SortDirectionSchema,
}).superRefine(refineDateRange);

const entryIdOf = (c: Context<AppEnv>): string =>
  pathParam(c, 'entryId', '入力データが見つかりません。');

export function createManualEntryHandlers(deps: ApiDeps): Readonly<Record<string, RouteHandler>> {
  return {
    async 'POST /manual-entries'(c) {
      const { confirmOldObservedAt, ...input } = await parseJsonBody(c, ManualEntryRequestSchema);
      return c.json(
        await deps.manualEntryService.create(input, actorOf(c), await scopeOfRequest(c, deps), {
          confirmOldObservedAt,
        }),
        201,
      );
    },

    async 'GET /manual-entries'(c) {
      const query = parseQuery(c, ManualEntryListQuerySchema);
      return c.json(
        await deps.manualEntryService.list({
          keyword: query.q,
          category: query.category,
          equipmentId: query.equipmentId,
          scope: await scopeOfRequest(c, deps),
          from: toOptionalDate(query.from),
          to: toOptionalDate(query.to),
          sort: query.sort,
          direction: query.direction,
          limit: query.limit,
          cursor: query.cursor,
        }),
      );
    },

    async 'PUT /manual-entries/:entryId'(c) {
      const { confirmOldObservedAt, ...input } = await parseJsonBody(c, ManualEntryRequestSchema);
      return c.json(
        await deps.manualEntryService.update(
          entryIdOf(c),
          input,
          actorOf(c),
          await scopeOfRequest(c, deps),
          { confirmOldObservedAt },
        ),
      );
    },

    async 'DELETE /manual-entries/:entryId'(c) {
      return c.json(
        await deps.manualEntryService.delete(
          entryIdOf(c),
          actorOf(c),
          await scopeOfRequest(c, deps),
        ),
      );
    },

    async 'GET /audit-logs'(c) {
      const query = parseQuery(c, AuditLogQuerySchema);
      return c.json(
        await deps.auditService.list({
          operation: query.operation,
          actor: query.actor,
          targetType: query.targetType,
          targetId: query.targetId,
          from: toOptionalDate(query.from),
          to: toOptionalDate(query.to),
          direction: query.direction,
          limit: query.limit,
          cursor: query.cursor,
        }),
      );
    },
  };
}
