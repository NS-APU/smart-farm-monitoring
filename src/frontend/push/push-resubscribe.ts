/**
 * 購読の更新・失効のあとの再購読（画面側）。
 * サービスワーカー（`public/sw.js`）は、ブラウザが購読を更新・失効させたとき（pushsubscriptionchange）、再購読を試み、
 * 「再購読が必要」の印を Cache Storage に残す。サービスワーカーは、ログインの認証（トークン）を持てないため、
 * サーバーへの登録は、次に画面を開いたとき（ログイン後）に、ここで行う:
 * 公開鍵で購読（すでに購読があれば、その購読が返る）→ サーバーへ登録（PUT）→ 古い宛先の登録を解除 → 印を消す。
 * 印の名前・URL・形式は、sw.js と同じにする（形式を変えるときは、双方を更新する。単体テストで一致を確かめる）。
 */

import { z } from 'zod';
import type { ApiClient } from '../api/client.ts';
import { subscribePush, unsubscribePush } from '../api/management-endpoints.ts';
import { PushPublicKeyResponseSchema } from '@smart-farm/shared/schemas/notification';
import type { PushBrowser } from './browser-push.ts';

const CACHE_NAME = 'sfm-push-resubscribe';
const MARKER_URL = '/push-resubscribe-pending';

/** 印の保存先（Cache Storage の、使う部分だけ）。テストでは、同じ形のオブジェクトを渡す。 */
export interface MarkerStorage {
  open(name: string): Promise<{
    match(url: string): Promise<Response | undefined>;
    put(url: string, response: Response): Promise<void>;
    delete(url: string): Promise<boolean>;
  }>;
}

/** 再購読が必要な印。`oldEndpoint` は、更新・失効した購読の宛先（ブラウザが渡したときだけ）。 */
export interface ResubscribeMarker {
  readonly oldEndpoint?: string;
}

const MarkerSchema = z.object({ oldEndpoint: z.string().optional() });

/** 印を読む。印がなければ（保存先がない場合を含む）undefined。本文が壊れていれば、古い宛先なしの印として扱う。 */
export async function readResubscribeMarker(
  storage: MarkerStorage | undefined,
): Promise<ResubscribeMarker | undefined> {
  if (storage === undefined) {
    return undefined;
  }
  const response = await (await storage.open(CACHE_NAME)).match(MARKER_URL);
  if (response === undefined) {
    return undefined;
  }
  const parsed = MarkerSchema.safeParse(await response.json().catch(() => undefined));
  return parsed.success && parsed.data.oldEndpoint !== undefined
    ? { oldEndpoint: parsed.data.oldEndpoint }
    : {};
}

export async function clearResubscribeMarker(storage: MarkerStorage | undefined): Promise<void> {
  if (storage === undefined) {
    return;
  }
  await (await storage.open(CACHE_NAME)).delete(MARKER_URL);
}

export interface ResubscribeDeps {
  readonly api: ApiClient;
  readonly push: PushBrowser;
  readonly storage: MarkerStorage | undefined;
}

/**
 * 印があれば、再購読して、サーバーの登録を置き換える。再購読を完了したとき true。
 * 印がない・通知の許可がない・サーバーに公開鍵がない場合は false（許可がないときは印を消す。公開鍵がないときは、印を残す）。
 * 購読・登録の失敗は、例外にして、印を残す（次に画面を開いたときに、やり直す）。
 */
export async function completePendingResubscribe(deps: ResubscribeDeps): Promise<boolean> {
  const { api, push, storage } = deps;
  const marker = await readResubscribeMarker(storage);
  if (marker === undefined) {
    return false;
  }
  if (push.permission() !== 'granted') {
    await clearResubscribeMarker(storage);
    return false;
  }
  const { publicKey } = await api.request('/push-public-key', {
    anonymous: true,
    schema: PushPublicKeyResponseSchema,
  });
  if (publicKey === null) {
    return false;
  }
  const subscription = await push.subscribe(publicKey);
  await subscribePush(api, subscription);
  if (marker.oldEndpoint !== undefined && marker.oldEndpoint !== subscription.endpoint) {
    // 古い宛先が残っても、配信の失敗（410 など）で、自動的に無効になるため、解除の失敗は、再購読の失敗にしない
    await unsubscribePush(api, marker.oldEndpoint).catch(() => undefined);
  }
  await clearResubscribeMarker(storage);
  return true;
}
