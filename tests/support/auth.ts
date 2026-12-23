/** 結合テスト用のログインの補助。ログイン API 自体を検査するテストは、リクエストの形が検査対象のため、直接呼ぶ。 */

import { LoginResponseSchema } from '../../src/shared/schemas/auth.ts';
import type { TestContext } from './test-context.ts';

/** ログインし、生の応答（ステータス・ヘッダーの検査用）を返す。 */
export function loginRaw(
  context: TestContext,
  userId: string,
  password: string,
  headers: Readonly<Record<string, string>> = {},
) {
  return context.app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ userId, password }),
  });
}

/** ログインできることを前提に、ログインの応答を返す（200 でなければ、テストの前提の失敗とする）。 */
export async function loginAs(context: TestContext, userId: string, password: string) {
  const response = await loginRaw(context, userId, password);
  if (response.status !== 200) {
    throw new Error('テストの前提: ログインできる');
  }
  return LoginResponseSchema.parse(await response.json());
}
