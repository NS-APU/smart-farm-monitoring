/**
 * 介入記録のハンドラ（UC-25・UC-26。SC-05・SC-16・SC-17）。
 * 薄く保つ: 入力の検証 → ユースケースの呼び出し → 応答。変更履歴の閲覧は、`GET /audit-logs`（targetType=intervention）。
 */

import type { Context } from 'hono';
import { z } from 'zod';
import { DateRangeShape, PageQuerySchema, refineDateRange } from '@smart-farm/shared/schemas/api';
import {
  EquipmentIdSchema,
  NotificationIdSchema,
  PeriodDaysSchema,
} from '@smart-farm/shared/schemas/common';
import {
  INTERVENTION_KINDS,
  INTERVENTION_WORK_TYPES,
  InterventionInputSchema,
} from '@smart-farm/shared/schemas/intervention';
import type { ApiDeps, AppEnv } from './api-deps.ts';
import { ProblemOnlyQuerySchema, toOptionalDate } from './query-schemas.ts';
import { actorOf, pathParam, scopeOfRequest } from './request-helpers.ts';
import { parseJsonBody, parseQuery } from './request-parsing.ts';
import type { RouteHandler } from './route-types.ts';

/** 一覧・集計の、共通の絞り込み。`hasNotification` は、`true`・`false` の文字列だけ（それ以外は、入力不正）。 */
const CommonFilterShape = {
  equipmentId: EquipmentIdSchema.optional(),
  kind: z.enum(INTERVENTION_KINDS).optional(),
  workType: z.enum(INTERVENTION_WORK_TYPES).optional(),
  hasNotification: ProblemOnlyQuerySchema,
};

const InterventionListQuerySchema = PageQuerySchema.extend({
  ...CommonFilterShape,
  notificationId: NotificationIdSchema.optional(),
  ...DateRangeShape,
}).superRefine(refineDateRange);

const InterventionSummaryQuerySchema = z.object({
  ...CommonFilterShape,
  /** 期間（日。1 は直近 24 時間）。 */
  period: z.coerce.number().pipe(PeriodDaysSchema).optional(),
});

const interventionIdOf = (c: Context<AppEnv>): string =>
  pathParam(c, 'interventionId', '介入記録が見つかりません。');

export function createInterventionHandlers(deps: ApiDeps): Readonly<Record<string, RouteHandler>> {
  return {
    async 'POST /interventions'(c) {
      const input = await parseJsonBody(c, InterventionInputSchema);
      return c.json(
        await deps.interventionService.create(input, actorOf(c), await scopeOfRequest(c, deps)),
        201,
      );
    },

    async 'GET /interventions'(c) {
      const query = parseQuery(c, InterventionListQuerySchema);
      return c.json(
        await deps.interventionService.list({
          equipmentId: query.equipmentId,
          kind: query.kind,
          workType: query.workType,
          hasNotification: query.hasNotification,
          notificationId: query.notificationId,
          scope: await scopeOfRequest(c, deps),
          from: toOptionalDate(query.from),
          to: toOptionalDate(query.to),
          limit: query.limit,
          cursor: query.cursor,
        }),
      );
    },

    async 'GET /interventions/summary'(c) {
      const query = parseQuery(c, InterventionSummaryQuerySchema);
      return c.json(
        await deps.interventionService.summary({
          equipmentId: query.equipmentId,
          kind: query.kind,
          workType: query.workType,
          hasNotification: query.hasNotification,
          periodDays: query.period,
          scope: await scopeOfRequest(c, deps),
        }),
      );
    },

    async 'PUT /interventions/:interventionId'(c) {
      const input = await parseJsonBody(c, InterventionInputSchema);
      return c.json(
        await deps.interventionService.update(
          interventionIdOf(c),
          input,
          actorOf(c),
          await scopeOfRequest(c, deps),
        ),
      );
    },

    async 'DELETE /interventions/:interventionId'(c) {
      return c.json(
        await deps.interventionService.delete(
          interventionIdOf(c),
          actorOf(c),
          await scopeOfRequest(c, deps),
        ),
      );
    },
  };
}
