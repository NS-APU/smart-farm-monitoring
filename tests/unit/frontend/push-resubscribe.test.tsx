/**
 * 購読の更新・失効のあとの再購読（画面側）の単体テスト。
 * サービスワーカーが残した「再購読が必要」の印を、画面を開いたときに読み、再購読・サーバーへの登録・古い宛先の置き換えを行う。
 * 印の形式は、サービスワーカー（sw.js）が書くものと同じことを、実際の sw.js を実行して確かめる。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../../src/frontend/api/client.ts';
import type { PushBrowser, PushPermission } from '../../../src/frontend/push/browser-push.ts';
import {
  clearResubscribeMarker,
  completePendingResubscribe,
  readResubscribeMarker,
  type MarkerStorage,
} from '../../../src/frontend/push/push-resubscribe.ts';
import { jsonResponse } from '../../support/frontend.ts';
import { callsOf, noContent, renderApp } from '../../support/management-frontend.ts';

const MARKER_URL = '/push-resubscribe-pending';
const OLD_ENDPOINT = 'https://push.example.invalid/old-1';
const NEW_ENDPOINT = 'https://push.example.invalid/new-1';
const KEYS = { p256dh: 'dummy_p256dh-key', auth: 'dummy_auth-secret' };
const PUBLIC_KEY = 'ZHVtbXktcHVibGljLWtleQ';

/** Cache Storage を模した、メモリ上の保存先（印の URL → 本文。キャッシュ名ごとに分ける）。 */
function memoryStorage(initial?: unknown) {
  const stores = new Map<string, Map<string, string>>();
  const storeOf = (name: string) => {
    const store = stores.get(name) ?? new Map<string, string>();
    stores.set(name, store);
    return store;
  };
  const storage: MarkerStorage & {
    readonly size: () => number;
    readonly set: (body: string) => void;
  } = {
    open: (name) => {
      const store = storeOf(name);
      return Promise.resolve({
        match: (url: string) => {
          const body = store.get(url);
          return Promise.resolve(body === undefined ? undefined : new Response(body));
        },
        put: async (url: string, response: Response) => {
          store.set(url, await response.text());
        },
        delete: (url: string) => Promise.resolve(store.delete(url)),
      });
    },
    size: () => [...stores.values()].reduce((total, store) => total + store.size, 0),
    set: (body) => {
      // どのキャッシュ名でも読めるように、最初に開かれる名前へ入れる代わりに、名前を固定して読む側と合わせる
      storeOf('sfm-push-resubscribe').set(MARKER_URL, body);
    },
  };
  if (initial !== undefined) {
    storage.set(JSON.stringify(initial));
  }
  return storage;
}

function fakePushBrowser(permission: PushPermission = 'granted') {
  const subscribe = vi.fn(() => Promise.resolve({ endpoint: NEW_ENDPOINT, keys: KEYS }));
  const push: PushBrowser = {
    isSupported: () => true,
    needsHomeScreen: () => false,
    permission: () => permission,
    requestPermission: vi.fn(() => Promise.resolve('granted' as const)),
    currentEndpoint: vi.fn(() => Promise.resolve(NEW_ENDPOINT)),
    subscribe,
    unsubscribe: vi.fn(() => Promise.resolve(undefined)),
  };
  return { push, subscribe };
}

function fakeApi(publicKey: string | null = PUBLIC_KEY) {
  const request = vi.fn().mockResolvedValue({ publicKey });
  const command = vi.fn().mockResolvedValue(undefined);
  return { api: { request, command } as unknown as ApiClient, request, command };
}

describe('画面側の再購読（completePendingResubscribe）', () => {
  it('印がなければ、何もしない', async () => {
    const { api, request, command } = fakeApi();
    const { push, subscribe } = fakePushBrowser();

    const result = await completePendingResubscribe({ api, push, storage: memoryStorage() });

    expect(result).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(command).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('印があれば、公開鍵で購読して登録し、古い宛先を解除して、印を消す', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api, request, command } = fakeApi();
    const { push, subscribe } = fakePushBrowser();

    const result = await completePendingResubscribe({ api, push, storage });

    expect(result).toBe(true);
    expect(request).toHaveBeenCalledWith(
      '/push-public-key',
      expect.objectContaining({ anonymous: true }),
    );
    expect(subscribe).toHaveBeenCalledWith(PUBLIC_KEY);
    expect(command).toHaveBeenNthCalledWith(1, '/push-subscription', {
      method: 'PUT',
      body: { endpoint: NEW_ENDPOINT, keys: KEYS },
    });
    expect(command).toHaveBeenNthCalledWith(2, '/push-subscription', {
      method: 'DELETE',
      body: { endpoint: OLD_ENDPOINT },
    });
    expect(storage.size()).toBe(0);
  });

  it.each([
    ['古い宛先が新しい宛先と同じ', { oldEndpoint: NEW_ENDPOINT }],
    ['古い宛先が不明', {}],
  ])('%s: 解除せず、登録だけを行う', async (_name, marker) => {
    const { api, command } = fakeApi();

    await completePendingResubscribe({
      api,
      push: fakePushBrowser().push,
      storage: memoryStorage(marker),
    });

    expect(command).toHaveBeenCalledTimes(1);
    expect(command).toHaveBeenCalledWith(
      '/push-subscription',
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('古い宛先の解除に失敗しても、再購読は成功として、印を消す（古い宛先は、配信の失敗で、自動的に無効になる）', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api, command } = fakeApi();
    command.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('boom'));

    const result = await completePendingResubscribe({ api, push: fakePushBrowser().push, storage });

    expect(result).toBe(true);
    expect(storage.size()).toBe(0);
  });

  it('通知の許可がなくなっていれば、再購読せず、印を消す', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api, request } = fakeApi();
    const { push, subscribe } = fakePushBrowser('denied');

    const result = await completePendingResubscribe({ api, push, storage });

    expect(result).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(storage.size()).toBe(0);
  });

  it('サーバーに公開鍵がなければ、再購読せず、印を残す（次に開いたときに、やり直す）', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api } = fakeApi(null);
    const { push, subscribe } = fakePushBrowser();

    const result = await completePendingResubscribe({ api, push, storage });

    expect(result).toBe(false);
    expect(subscribe).not.toHaveBeenCalled();
    expect(storage.size()).toBe(1);
  });

  it('登録に失敗したら、例外を返し、印を残す（次に開いたときに、やり直す）', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api, command } = fakeApi();
    command.mockRejectedValueOnce(new Error('server down'));

    await expect(
      completePendingResubscribe({ api, push: fakePushBrowser().push, storage }),
    ).rejects.toThrow('server down');

    expect(storage.size()).toBe(1);
  });

  it('処理中に、サービスワーカーが新しい印を書いたときは、その印を消さない', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api } = fakeApi();
    const { push, subscribe } = fakePushBrowser();
    subscribe.mockImplementationOnce(() => {
      storage.set(JSON.stringify({ oldEndpoint: NEW_ENDPOINT }));
      return Promise.resolve({ endpoint: NEW_ENDPOINT, keys: KEYS });
    });

    await completePendingResubscribe({ api, push, storage });

    expect(await readResubscribeMarker(storage)).toEqual({ oldEndpoint: NEW_ENDPOINT });
  });

  it('既存の購読の鍵が違い、購読が InvalidStateError で失敗したときは、登録せず、印を消す（開くたびに失敗を繰り返さない）', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api, command } = fakeApi();
    const { push, subscribe } = fakePushBrowser();
    subscribe.mockRejectedValueOnce(new DOMException('different key', 'InvalidStateError'));

    const result = await completePendingResubscribe({ api, push, storage });

    expect(result).toBe(false);
    expect(command).not.toHaveBeenCalled();
    expect(storage.size()).toBe(0);
  });

  it('購読が InvalidStateError 以外で失敗したときは、例外を返し、印を残す', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    const { api } = fakeApi();
    const { push, subscribe } = fakePushBrowser();
    subscribe.mockRejectedValueOnce(new Error('network'));

    await expect(completePendingResubscribe({ api, push, storage })).rejects.toThrow('network');

    expect(storage.size()).toBe(1);
  });

  it.each([
    ['JSON でない', 'not json'],
    ['オブジェクトでない', '[]'],
    ['古い宛先が文字列でない', '{"oldEndpoint":5}'],
  ])('印の本文が壊れていても（%s）、古い宛先なしの印として読む', async (_name, body) => {
    const storage = memoryStorage();
    storage.set(body);

    expect(await readResubscribeMarker(storage)).toEqual({});
  });

  it('印の保存先がない（未対応の環境）なら、印はなく、消す操作も何もしない', async () => {
    expect(await readResubscribeMarker(undefined)).toBeUndefined();
    await expect(clearResubscribeMarker(undefined)).resolves.toBeUndefined();
  });

  it('サービスワーカー（sw.js）が残す印を、読める（名前・URL・形式が一致する）', async () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../../src/frontend/public/sw.js'),
      'utf8',
    );
    const stored = new Map<string, Map<string, string>>();
    const caches = {
      open: (name: string) => {
        const store = stored.get(name) ?? new Map<string, string>();
        stored.set(name, store);
        return Promise.resolve({
          put: async (url: string, response: Response) => {
            store.set(url, await response.text());
          },
          match: (url: string) => {
            const body = store.get(url);
            return Promise.resolve(body === undefined ? undefined : new Response(body));
          },
          delete: () => Promise.resolve(true),
        });
      },
    };
    const listeners = new Map<string, (event: unknown) => void>();
    runInNewContext(source, {
      self: {
        addEventListener: (type: string, listener: (event: unknown) => void) =>
          listeners.set(type, listener),
        registration: {},
      },
      fetch: () => Promise.resolve(Response.json({ publicKey: null })),
      caches,
      Response,
    });
    const waitUntil = vi.fn();
    listeners.get('pushsubscriptionchange')?.({
      oldSubscription: { endpoint: OLD_ENDPOINT },
      newSubscription: null,
      waitUntil,
    });
    await (waitUntil.mock.calls[0]?.[0] as Promise<void>);

    expect(await readResubscribeMarker(caches)).toEqual({ oldEndpoint: OLD_ENDPOINT });
  });
});

describe('画面を開いたときの再購読（ログイン後の画面）', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('印があれば、自動で、新しい購読をサーバーへ登録し、古い宛先を解除する', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    vi.stubGlobal('caches', storage);

    const { calls } = renderApp(
      '/',
      {
        'GET /push-public-key': () => jsonResponse({ publicKey: PUBLIC_KEY }),
        'PUT /push-subscription': () => noContent(),
        'DELETE /push-subscription': () => noContent(),
      },
      { pushBrowser: fakePushBrowser().push },
    );

    await waitFor(() => {
      expect(callsOf(calls, 'DELETE', '/push-subscription')).toHaveLength(1);
    });
    expect(callsOf(calls, 'PUT', '/push-subscription')[0]?.body).toEqual({
      endpoint: NEW_ENDPOINT,
      keys: KEYS,
    });
    expect(callsOf(calls, 'DELETE', '/push-subscription')[0]?.body).toEqual({
      endpoint: OLD_ENDPOINT,
    });
    await waitFor(() => {
      expect(storage.size()).toBe(0);
    });
  });

  it('印がなければ、購読の API を呼ばない', async () => {
    vi.stubGlobal('caches', memoryStorage());

    const { calls } = renderApp('/', {}, { pushBrowser: fakePushBrowser().push });

    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/equipment').length).toBeGreaterThan(0);
    });
    expect(calls.filter((call) => call.path.startsWith('/push-'))).toHaveLength(0);
  });

  it('再購読に失敗しても、画面は壊れず、印は残る', async () => {
    const storage = memoryStorage({ oldEndpoint: OLD_ENDPOINT });
    vi.stubGlobal('caches', storage);

    const { calls } = renderApp(
      '/',
      {
        'GET /push-public-key': () => jsonResponse({ publicKey: PUBLIC_KEY }),
        'PUT /push-subscription': () => new Response(null, { status: 500 }),
      },
      { pushBrowser: fakePushBrowser().push },
    );

    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/push-subscription')).toHaveLength(1);
    });
    expect(storage.size()).toBe(1);
  });
});

describe('通知の設定・ログアウトでの印の扱い', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const STATUS = {
    isAvailable: true,
    publicKey: PUBLIC_KEY,
    isSubscribed: true,
    isInvalidated: false,
  };

  async function openPushSettings(routes: Parameters<typeof renderApp>[1]) {
    const rendered = renderApp('/', routes, { pushBrowser: fakePushBrowser().push });
    fireEvent.click(await screen.findByRole('button', { name: /^ログイン中のユーザー/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '通知の設定' }));
    await screen.findByRole('dialog', { name: '通知の設定' });
    return rendered;
  }

  it('「通知の設定」で解除すると、再購読が必要な印を消す（次に開いたときに、黙って再購読しない）', async () => {
    const storage = memoryStorage();
    vi.stubGlobal('caches', storage);
    await openPushSettings({
      'POST /push-subscription/status': () => jsonResponse(STATUS),
      'DELETE /push-subscription': () => noContent(),
    });
    storage.set(JSON.stringify({ oldEndpoint: OLD_ENDPOINT }));

    fireEvent.click(await screen.findByRole('button', { name: '解除する' }));

    await screen.findByTestId('push-done');
    expect(storage.size()).toBe(0);
  });

  it('「通知の設定」で有効にすると、再購読が必要な印を消す', async () => {
    const storage = memoryStorage();
    vi.stubGlobal('caches', storage);
    await openPushSettings({
      'POST /push-subscription/status': () => jsonResponse({ ...STATUS, isSubscribed: false }),
      'PUT /push-subscription': () => noContent(),
    });
    storage.set(JSON.stringify({ oldEndpoint: OLD_ENDPOINT }));

    fireEvent.click(await screen.findByRole('button', { name: '有効にする' }));

    await screen.findByTestId('push-done');
    expect(storage.size()).toBe(0);
  });

  it('ログアウトすると、再購読が必要な印を消す（別の利用者へ引き継がない）', async () => {
    const storage = memoryStorage();
    vi.stubGlobal('caches', storage);
    const { calls } = renderApp(
      '/',
      { 'POST /auth/logout': () => noContent() },
      { pushBrowser: fakePushBrowser().push },
    );
    await screen.findByText('農作業者A');
    storage.set(JSON.stringify({ oldEndpoint: OLD_ENDPOINT }));

    fireEvent.click(screen.getByRole('button', { name: /^ログイン中のユーザー/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'ログアウト' }));

    await screen.findByRole('heading', { name: 'ログイン', level: 2 });
    expect(calls.some((call) => call.path === '/auth/logout')).toBe(true);
    expect(storage.size()).toBe(0);
  });
});
