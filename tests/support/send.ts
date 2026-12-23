/** 結合テスト用の API 呼び出しの補助（認証つきで `/api/v1` を呼ぶ）。 */

import type { TestContext } from './test-context.ts';

/** テスト用の管理者（既定）のトークン、または `token` で指定したトークンで API を呼ぶ。 */
export function send(
  context: TestContext,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
) {
  return context.request(path, {
    method,
    ...(body === undefined ? {} : { body }),
    ...(token === undefined ? {} : { token }),
  });
}
