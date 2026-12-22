/**
 * Web Push の公開鍵のハンドラ（UC-23。SC-15）。認証なし（PUBLIC）。公開してよい値（VAPID の公開鍵）だけを返す。
 * サービスワーカーが、購読の更新・失効のあとに、認証なしで再購読するために使う。
 */

import type { ApiDeps } from './api-deps.ts';
import type { RouteHandler } from './route-types.ts';

export function createPushPublicKeyHandlers(deps: ApiDeps): Readonly<Record<string, RouteHandler>> {
  return {
    'GET /push-public-key'(c) {
      return Promise.resolve(c.json({ publicKey: deps.pushSubscriptionService.getPublicKey() }));
    },
  };
}
