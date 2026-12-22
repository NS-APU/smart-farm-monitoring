/**
 * 取り込み設定・状況、連携の状況のハンドラ（UC-15、UC-16。SC-11）。
 * 薄く保つ: 入力の検証 → ユースケースの呼び出し → 応答。
 */

import { z } from 'zod';
import { DateRangeShape, PageQuerySchema, refineDateRange } from '@smart-farm/shared/schemas/api';
import { EquipmentIdSchema } from '@smart-farm/shared/schemas/common';
import { EquipmentIngestionSettingsUpdateSchema } from '@smart-farm/shared/schemas/equipment';
import { FederationSettingsUpdateRequestSchema } from '@smart-farm/shared/schemas/federation-connection';
import {
  EquipmentConnectionUpdateSchema,
  IngestionCredentialsInputSchema,
  IngestionRunRequestSchema,
} from '@smart-farm/shared/schemas/ingestion';
import type { ApiDeps } from './api-deps.ts';
import { actorOf, pathParam, scopeOfRequest } from './request-helpers.ts';
import { parseInput, parseJsonBody, parseOptionalJsonBody, parseQuery } from './request-parsing.ts';
import type { RouteHandler } from './route-types.ts';

/** 取り込みログの絞り込み。結果: SUCCESS＝成功、FAILURE＝失敗（一部成功を含む）。期間: 開始日時（両端を含む）。 */
const IngestionLogQuerySchema = PageQuerySchema.extend({
  sourceId: z.string().min(1).max(100).optional(),
  equipmentId: z.string().min(1).max(100).optional(),
  result: z.enum(['SUCCESS', 'FAILURE']).optional(),
  ...DateRangeShape,
}).superRefine(refineDateRange);

export function createIngestionHandlers(deps: ApiDeps): Readonly<Record<string, RouteHandler>> {
  return {
    async 'GET /ingestion/settings'(c) {
      return c.json(await deps.ingestionAdminService.describe());
    },
    // 設備ごとの取り込みの設定（ファイルパス・取得間隔・自動取り込みの有効／無効。ADR-0031）
    async 'PUT /ingestion/equipment/:equipmentId/settings'(c) {
      const equipmentId = parseInput(EquipmentIdSchema, pathParam(c, 'equipmentId'));
      const input = await parseJsonBody(c, EquipmentIngestionSettingsUpdateSchema);
      return c.json(
        await deps.equipmentService.updateIngestionSettings(equipmentId, input, actorOf(c)),
      );
    },
    // 設備ごとの接続（ADR-0026）
    async 'PUT /ingestion/equipment/:equipmentId/connection'(c) {
      const equipmentId = parseInput(EquipmentIdSchema, pathParam(c, 'equipmentId'));
      const input = await parseJsonBody(c, EquipmentConnectionUpdateSchema);
      return c.json(
        await deps.ingestionAdminService.setEquipmentConnection(
          equipmentId,
          input.connection,
          actorOf(c),
        ),
      );
    },
    async 'DELETE /ingestion/equipment/:equipmentId/connection'(c) {
      const equipmentId = parseInput(EquipmentIdSchema, pathParam(c, 'equipmentId'));
      return c.json(
        await deps.ingestionAdminService.clearEquipmentConnection(equipmentId, actorOf(c)),
      );
    },
    async 'PUT /ingestion/equipment/:equipmentId/credentials'(c) {
      const equipmentId = parseInput(EquipmentIdSchema, pathParam(c, 'equipmentId'));
      const input = await parseJsonBody(c, IngestionCredentialsInputSchema);
      return c.json(
        await deps.ingestionAdminService.setEquipmentCredentials(equipmentId, input, actorOf(c)),
      );
    },
    async 'POST /ingestion/equipment/:equipmentId/test'(c) {
      const equipmentId = parseInput(EquipmentIdSchema, pathParam(c, 'equipmentId'));
      return c.json(await deps.ingestionAdminService.testEquipmentConnection(equipmentId));
    },
    // 画面から、設備ごとの取り込み用のファイルを置く（ADR-0027）。本文は、ファイルそのもの（JSON のテキスト）
    async 'POST /ingestion/equipment/:equipmentId/source-file/check'(c) {
      const equipmentId = parseInput(EquipmentIdSchema, pathParam(c, 'equipmentId'));
      return c.json(
        await deps.ingestionAdminService.checkSourceFile(equipmentId, await c.req.text()),
      );
    },
    async 'PUT /ingestion/equipment/:equipmentId/source-file'(c) {
      const equipmentId = parseInput(EquipmentIdSchema, pathParam(c, 'equipmentId'));
      return c.json(
        await deps.ingestionAdminService.placeSourceFile(
          equipmentId,
          await c.req.text(),
          actorOf(c),
        ),
      );
    },
    async 'POST /ingestion/:sourceId/run'(c) {
      // ローカルでは、実行を待って、結果の概要を返す（本番は非同期に実行し、結果は取り込みログで確認する）
      // 本文は省略できる（省略: 取り込み元全体。`equipmentId` を指定: その設備だけ）
      const input = await parseOptionalJsonBody(c, IngestionRunRequestSchema);
      return c.json(
        await deps.ingestionService.runSource(pathParam(c, 'sourceId'), {
          ...(input.equipmentId === undefined ? {} : { equipmentId: input.equipmentId }),
          // API の Lambda の上限（29 秒）に収まるよう、短い通信の上限・再試行なしの設定で実行する
          route: 'manual',
        }),
        202,
      );
    },
    async 'GET /ingestion/logs'(c) {
      const query = parseQuery(c, IngestionLogQuerySchema);
      return c.json(
        await deps.ingestionAdminService.listLogs({
          ...query,
          from: query.from === undefined ? undefined : new Date(query.from),
          to: query.to === undefined ? undefined : new Date(query.to),
        }),
      );
    },
    // 連携先の設定（接続先の URL は、取得の応答に含める。ログ・変更履歴には出さない。ADR-0024）
    async 'GET /federation/settings'(c) {
      return c.json(await deps.federationAdminService.describe());
    },
    async 'PUT /federation/settings'(c) {
      const input = await parseJsonBody(c, FederationSettingsUpdateRequestSchema);
      return c.json(await deps.federationAdminService.update(input, actorOf(c)));
    },
    async 'POST /federation/test'(c) {
      return c.json(await deps.federationAdminService.test());
    },
    async 'GET /federation/logs'(c) {
      const query = parseQuery(c, PageQuerySchema);
      return c.json(await deps.ingestionAdminService.listFederationLogs(query));
    },
    // ハウス別の記録（一般ユーザー向け。閲覧できるハウスの分だけ）
    async 'GET /ingestion/facility-logs'(c) {
      const query = parseQuery(c, PageQuerySchema);
      return c.json(
        await deps.facilityLogService.listIngestionLogs(await scopeOfRequest(c, deps), query),
      );
    },
    async 'GET /federation/facility-logs'(c) {
      const query = parseQuery(c, PageQuerySchema);
      return c.json(
        await deps.facilityLogService.listFederationLogs(await scopeOfRequest(c, deps), query),
      );
    },
  };
}
