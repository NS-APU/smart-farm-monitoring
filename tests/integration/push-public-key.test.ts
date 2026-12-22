/**
 * Web Push の公開鍵の取得（GET /push-public-key。認証なし）の結合テスト。
 * サービスワーカーが、購読の更新・失効のあとに、認証なしで再購読するために使う。返すのは、公開してよい値（VAPID の公開鍵）だけ。
 */

import { describe, expect, it } from 'vitest';
import { PushPublicKeyResponseSchema } from '@smart-farm/shared/schemas/notification';
import { createTestContext } from '../support/test-context.ts';

describe('Web Push の公開鍵の取得（GET /push-public-key）', () => {
  it('認証なしで、設定の公開鍵を返す', async () => {
    const context = await createTestContext({
      env: { WEB_PUSH_PUBLIC_KEY: 'dummy-web-push-public-key' },
    });

    const response = await context.app.request('/api/v1/push-public-key');

    expect(response.status).toBe(200);
    expect(PushPublicKeyResponseSchema.parse(await response.json())).toEqual({
      publicKey: 'dummy-web-push-public-key',
    });
  });

  it('公開鍵が設定されていなければ、null を返す', async () => {
    const context = await createTestContext();

    const response = await context.app.request('/api/v1/push-public-key');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ publicKey: null });
  });
});
