/**
 * 判断基準のハンドラ（UC-19。SC-13）。
 * 薄く保つ: 入力の検証 → ユースケースの呼び出し → 応答。
 */

import { CriteriaUpdateRequestSchema } from '@smart-farm/shared/schemas/criteria';
import type { ApiDeps } from './api-deps.ts';
import { assertIfMatch, jsonWithEtag } from './etag.ts';
import { actorOf, scopeOfRequest, viewpointIdOf } from './request-helpers.ts';
import { parseJsonBody } from './request-parsing.ts';
import type { RouteHandler } from './route-types.ts';

export function createCriteriaHandlers(deps: ApiDeps): Readonly<Record<string, RouteHandler>> {
  return {
    async 'GET /viewpoints/:viewpointId/criteria'(c) {
      // 版（ETag）は、更新・既定値へ戻す操作の If-Match に使う（同時編集の検出。SC-13-1）
      return jsonWithEtag(c, await deps.criteriaAdminService.get(viewpointIdOf(c)));
    },
    async 'PUT /viewpoints/:viewpointId/criteria'(c) {
      const viewpointId = viewpointIdOf(c);
      const current = await deps.criteriaAdminService.get(viewpointId);
      assertIfMatch(c, current);
      const input = await parseJsonBody(c, CriteriaUpdateRequestSchema);
      // 確認した版のままのときだけ保存する（確認から保存までに、ほかの更新が入れば、409）
      return c.json(
        await deps.criteriaAdminService.update(viewpointId, input, actorOf(c), current.version),
      );
    },
    async 'POST /viewpoints/:viewpointId/criteria/preview'(c) {
      // 入力途中の閾値の影響（保存しない）。保存と同じ入力・検証・権限。閲覧できる設備だけが対象
      const viewpointId = viewpointIdOf(c);
      const input = await parseJsonBody(c, CriteriaUpdateRequestSchema);
      return c.json(
        await deps.criteriaPreviewService.preview(
          viewpointId,
          input,
          await scopeOfRequest(c, deps),
        ),
      );
    },
    async 'POST /viewpoints/:viewpointId/criteria/reset'(c) {
      const viewpointId = viewpointIdOf(c);
      const current = await deps.criteriaAdminService.get(viewpointId);
      assertIfMatch(c, current);
      return c.json(
        await deps.criteriaAdminService.reset(viewpointId, actorOf(c), current.version),
      );
    },
  };
}
