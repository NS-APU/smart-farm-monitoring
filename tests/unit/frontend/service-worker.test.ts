import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { PushPayloadSchema } from '@smart-farm/shared/schemas/notification';

type Listener = (event: unknown) => void;

/** sw.js を、サービスワーカーの `self` を模した環境で実行し、登録されたイベントの処理を取り出す。 */
function loadServiceWorker(
  extras: {
    readonly fetch?: unknown;
    readonly caches?: unknown;
    readonly subscribe?: unknown;
    /** 開いているウィンドウ（clients.matchAll の結果）。既定は、ウィンドウなし。 */
    readonly windows?: readonly unknown[];
  } = {},
) {
  const source = readFileSync(
    resolve(import.meta.dirname, '../../../src/frontend/public/sw.js'),
    'utf8',
  );
  const listeners = new Map<string, Listener>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn().mockResolvedValue(extras.windows ?? []);
  const fakeSelf = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: { showNotification, pushManager: { subscribe: extras.subscribe } },
    clients: { openWindow, matchAll },
  };
  runInNewContext(source, {
    self: fakeSelf,
    fetch: extras.fetch,
    caches: extras.caches,
    Response,
    URL,
    Uint8Array,
    atob,
  });
  return { listeners, showNotification, openWindow, matchAll };
}

/** 開いているウィンドウ（WindowClient）を模す。 */
function fakeWindow(init: {
  readonly url: string;
  readonly visibilityState?: 'visible' | 'hidden';
  readonly focused?: boolean;
  readonly navigate?: ReturnType<typeof vi.fn>;
  readonly focus?: ReturnType<typeof vi.fn>;
}) {
  const focus = init.focus ?? vi.fn().mockResolvedValue(undefined);
  const navigate = init.navigate ?? vi.fn().mockResolvedValue({ focus });
  return {
    url: init.url,
    visibilityState: init.visibilityState ?? 'visible',
    focused: init.focused ?? false,
    navigate,
    focus,
  };
}

/** notificationclick のイベント。done() は、waitUntil に渡された処理の完了を待つ。 */
function clickEvent() {
  const close = vi.fn();
  const waitUntil = vi.fn();
  return {
    event: { notification: { close }, waitUntil },
    close,
    done: async (): Promise<void> => {
      await (waitUntil.mock.calls[0]?.[0] as Promise<void>);
    },
  };
}

function pushEvent(json: () => unknown) {
  const waitUntil = vi.fn();
  return { event: { data: { json }, waitUntil }, waitUntil };
}

describe('サービスワーカー（push の受信。V-064・V-127）', () => {
  it('本文（title・message・notificationId）の形式は、共有のスキーマ（PushPayloadSchema）と一致する', () => {
    const { listeners, showNotification } = loadServiceWorker();
    const payload = PushPayloadSchema.parse({
      title: '異常を検知しました',
      message: '【異常】収穫精度（ハウス1）',
      notificationId: 'n-1',
    });

    listeners.get('push')?.(pushEvent(() => payload).event);

    expect(showNotification).toHaveBeenCalledWith('異常を検知しました', {
      body: '【異常】収穫精度（ハウス1）',
      tag: 'n-1',
      icon: '/icon-192.png',
      badge: '/badge-72.png',
    });
  });

  it.each([
    [
      'JSON でない本文（例外）',
      () => {
        throw new SyntaxError('Unexpected token');
      },
    ],
    ['オブジェクトでない本文', () => 'plain text'],
    ['null の本文', () => null],
    ['型が違うキー', () => ({ title: 1, message: ['a'], notificationId: 5 })],
  ])('%s: 例外にせず、既定の文言で通知を表示する（通知を失わない）', (_name, json) => {
    const { listeners, showNotification } = loadServiceWorker();
    const { event, waitUntil } = pushEvent(json);

    expect(() => listeners.get('push')?.(event)).not.toThrow();

    expect(showNotification).toHaveBeenCalledWith('Greenhouse Monitor', {
      body: '新しい通知があります',
      tag: undefined,
      icon: '/icon-192.png',
      badge: '/badge-72.png',
    });
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });

  it('本文がない push も、既定の文言で表示する', () => {
    const { listeners, showNotification } = loadServiceWorker();
    const waitUntil = vi.fn();

    listeners.get('push')?.({ data: null, waitUntil });

    expect(showNotification).toHaveBeenCalledTimes(1);
  });

  it('通知を選ぶと、ウィンドウがなければ、通知を閉じて、通知の画面を新しく開く', async () => {
    const { listeners, openWindow, matchAll } = loadServiceWorker();
    const { event, close, done } = clickEvent();

    listeners.get('notificationclick')?.(event);
    await done();

    expect(close).toHaveBeenCalled();
    expect(matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(openWindow).toHaveBeenCalledWith('/notifications');
  });

  it('既存のウィンドウがあれば、新しく開かず、そのウィンドウを通知の画面へ移動して、前面に出す', async () => {
    const existing = fakeWindow({ url: 'https://app.example.invalid/' });
    const { listeners, openWindow } = loadServiceWorker({ windows: [existing] });
    const { event, close, done } = clickEvent();

    listeners.get('notificationclick')?.(event);
    await done();

    expect(close).toHaveBeenCalled();
    expect(existing.navigate).toHaveBeenCalledWith('/notifications');
    expect(existing.focus).toHaveBeenCalledTimes(1);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('すでに通知の画面なら、移動せず、前面に出すだけ', async () => {
    const existing = fakeWindow({ url: 'https://app.example.invalid/notifications' });
    const { listeners, openWindow } = loadServiceWorker({ windows: [existing] });
    const { event, done } = clickEvent();

    listeners.get('notificationclick')?.(event);
    await done();

    expect(existing.navigate).not.toHaveBeenCalled();
    expect(existing.focus).toHaveBeenCalledTimes(1);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('移動が拒否されたら（サービスワーカーが制御していないウィンドウ）、例外にせず、前面に出すだけ。新しく開かない', async () => {
    const existing = fakeWindow({
      url: 'https://app.example.invalid/',
      navigate: vi.fn().mockRejectedValue(new TypeError('not controlled')),
    });
    const { listeners, openWindow } = loadServiceWorker({ windows: [existing] });
    const { event, done } = clickEvent();

    listeners.get('notificationclick')?.(event);

    await expect(done()).resolves.toBeUndefined();
    expect(existing.focus).toHaveBeenCalledTimes(1);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('前面に出す処理が失敗しても、例外にしない', async () => {
    const existing = fakeWindow({
      url: 'https://app.example.invalid/',
      focus: vi.fn().mockRejectedValue(new Error('denied')),
    });
    const { listeners } = loadServiceWorker({ windows: [existing] });
    const { event, done } = clickEvent();

    listeners.get('notificationclick')?.(event);

    await expect(done()).resolves.toBeUndefined();
  });

  it('複数のウィンドウがあれば、フォーカス中、表示中、先頭の順に選ぶ', async () => {
    const hidden = fakeWindow({ url: 'https://app.example.invalid/a', visibilityState: 'hidden' });
    const hidden2 = fakeWindow({ url: 'https://app.example.invalid/d', visibilityState: 'hidden' });
    const visible = fakeWindow({ url: 'https://app.example.invalid/b' });
    const focused = fakeWindow({ url: 'https://app.example.invalid/c', focused: true });
    const cases = [
      { windows: [hidden, visible, focused], chosen: focused },
      { windows: [hidden, visible], chosen: visible },
      { windows: [hidden, hidden2], chosen: hidden },
    ];

    for (const { windows, chosen } of cases) {
      const { listeners } = loadServiceWorker({ windows });
      const { event, done } = clickEvent();
      listeners.get('notificationclick')?.(event);
      await done();
      expect(chosen.focus).toHaveBeenCalled();
      for (const other of windows.filter((candidate) => candidate !== chosen)) {
        expect(other.focus).not.toHaveBeenCalled();
      }
      for (const each of windows) {
        each.focus.mockClear();
      }
    }
  });
});

/** Cache Storage を模した、メモリ上の保存先（キャッシュ名 → URL → 本文）。 */
function fakeCaches() {
  const stores = new Map<string, Map<string, string>>();
  return {
    stores,
    open: (name: string) => {
      const store = stores.get(name) ?? new Map<string, string>();
      stores.set(name, store);
      return Promise.resolve({
        put: async (url: string, response: Response) => {
          store.set(url, await response.text());
        },
      });
    },
  };
}

const PUBLIC_KEY = 'ZHVtbXktcHVibGljLWtleQ';
const OLD_ENDPOINT = 'https://push.example.invalid/old-1';

function changeEvent(init: { oldEndpoint?: string; hasNew?: boolean } = {}) {
  const waitUntil = vi.fn();
  return {
    event: {
      oldSubscription: init.oldEndpoint === undefined ? null : { endpoint: init.oldEndpoint },
      newSubscription:
        init.hasNew === true ? { endpoint: 'https://push.example.invalid/new-1' } : null,
      waitUntil,
    },
    waitUntil,
  };
}

async function runChange(
  event: ReturnType<typeof changeEvent>,
  listeners: Map<string, Listener>,
): Promise<void> {
  listeners.get('pushsubscriptionchange')?.(event.event);
  await (event.waitUntil.mock.calls[0]?.[0] as Promise<void>);
}

describe('サービスワーカー（購読の更新・失効。pushsubscriptionchange）', () => {
  it('公開鍵を API から取り、再購読して、再購読が必要な印（古い宛先つき）を残す', async () => {
    const caches = fakeCaches();
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ publicKey: PUBLIC_KEY }));
    const subscribe = vi.fn().mockResolvedValue({});
    const { listeners } = loadServiceWorker({ fetch: fetchFn, caches, subscribe });

    await runChange(changeEvent({ oldEndpoint: OLD_ENDPOINT }), listeners);

    expect(fetchFn).toHaveBeenCalledWith('/api/v1/push-public-key');
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: expect.any(Uint8Array),
    });
    const markers = [...caches.stores.values()].flatMap((store) => [...store.values()]);
    expect(markers.map((body) => JSON.parse(body) as unknown)).toEqual([
      { oldEndpoint: OLD_ENDPOINT },
    ]);
  });

  it('ブラウザが新しい購読を渡したときは、再購読せず、印だけを残す', async () => {
    const caches = fakeCaches();
    const fetchFn = vi.fn();
    const subscribe = vi.fn();
    const { listeners } = loadServiceWorker({ fetch: fetchFn, caches, subscribe });

    await runChange(changeEvent({ oldEndpoint: OLD_ENDPOINT, hasNew: true }), listeners);

    expect(fetchFn).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect([...caches.stores.values()].flatMap((store) => [...store.values()])).toHaveLength(1);
  });

  it.each([
    ['公開鍵の取得が失敗（通信エラー）', () => Promise.reject(new TypeError('network'))],
    [
      '公開鍵の取得が失敗（HTTP エラー）',
      () => Promise.resolve(new Response('x', { status: 503 })),
    ],
    ['公開鍵が未設定（null）', () => Promise.resolve(Response.json({ publicKey: null }))],
  ])(
    '%s: 再購読せず、例外にせず、印を残す（次に画面を開いたときに、画面が再購読する）',
    async (_name, respond) => {
      const caches = fakeCaches();
      const subscribe = vi.fn();
      const { listeners } = loadServiceWorker({ fetch: vi.fn(respond), caches, subscribe });

      await expect(runChange(changeEvent(), listeners)).resolves.toBeUndefined();

      expect(subscribe).not.toHaveBeenCalled();
      const markers = [...caches.stores.values()].flatMap((store) => [...store.values()]);
      expect(markers.map((body) => JSON.parse(body) as unknown)).toEqual([{}]);
    },
  );

  it('再購読（subscribe）が失敗しても、例外にせず、印を残す', async () => {
    const caches = fakeCaches();
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ publicKey: PUBLIC_KEY }));
    const subscribe = vi.fn().mockRejectedValue(new Error('denied'));
    const { listeners } = loadServiceWorker({ fetch: fetchFn, caches, subscribe });

    await expect(
      runChange(changeEvent({ oldEndpoint: OLD_ENDPOINT }), listeners),
    ).resolves.toBeUndefined();

    expect([...caches.stores.values()].flatMap((store) => [...store.values()])).toHaveLength(1);
  });

  it('印を書けなくても、例外にしない', async () => {
    const caches = { open: () => Promise.reject(new Error('quota')) };
    const { listeners } = loadServiceWorker({
      fetch: vi.fn().mockResolvedValue(Response.json({ publicKey: null })),
      caches,
    });

    await expect(runChange(changeEvent(), listeners)).resolves.toBeUndefined();
  });
});
