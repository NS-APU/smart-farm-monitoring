/**
 * ステータスコードのハンドラ（UC-17。SC-12）。一覧の取得（GET /status-codes）は handlers.ts にある。
 * 薄く保つ: 入力の検証 → ユースケースの呼び出し → 応答。
 */

import {
  StatusCodeCreateRequestSchema,
  StatusCodeValueSchema,
  StatusCodeUpdateRequestSchema,
} from '@smart-farm/shared/schemas/status-code';
import type { Context } from 'hono';
import { z } from 'zod';
import type { ApiDeps, AppEnv } from './api-deps.ts';
import { actorOf, pathParam } from './request-helpers.ts';
import { parseInput, parseJsonBody } from './request-parsing.ts';
import type { RouteHandler } from './route-types.ts';

/** パスのコード値。登録できる形式（英大文字で始まる。100 文字以内）でなければ 400（POST の本文と同じ検証）。 */
function codeOf(c: Context<AppEnv>): string {
  // フィールド名を `code` にするため、オブジェクトで検証する
  return parseInput(z.object({ code: StatusCodeValueSchema }), { code: pathParam(c, 'code') }).code;
}

export function createStatusCodeHandlers(deps: ApiDeps): Readonly<Record<string, RouteHandler>> {
  return {
    async 'GET /status-codes/unregistered'(c) {
      return c.json(await deps.statusCodeService.listUnregistered());
    },
    async 'POST /status-codes'(c) {
      const input = await parseJsonBody(c, StatusCodeCreateRequestSchema);
      return c.json(await deps.statusCodeService.create(input, actorOf(c)), 201);
    },
    async 'PUT /status-codes/:code'(c) {
      const input = await parseJsonBody(c, StatusCodeUpdateRequestSchema);
      return c.json(await deps.statusCodeService.update(codeOf(c), input, actorOf(c)));
    },
    async 'DELETE /status-codes/:code'(c) {
      // 評価の状態を返す（200。`DEFERRED` は、評価が定期の評価に任されること。ADR-0014）
      return c.json(await deps.statusCodeService.delete(codeOf(c), actorOf(c)));
    },
  };
}
