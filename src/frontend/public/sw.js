/*
 * サービスワーカー（Web Push の受信。FR-7.2）。サーバーから push を受け取ったら、通知を表示する。
 * 通知を選ぶと、通知の画面（/notifications）を開く。開いているウィンドウがあれば、それを通知の画面へ移動して前面に出し、なければ新しく開く。
 * push の本文の形式は、`src/shared/schemas/notification.ts` の PushPayloadSchema（title・message・notificationId）。
 * このファイルは、TypeScript でなく、ビルドを通さずに配信するため、スキーマを import できない。形式を変えるときは、双方を更新する。
 */

/** push の本文（JSON）を読む。本文がない・JSON でない・オブジェクトでない場合は、空として扱い、既定の文言で通知を表示する。 */
function readPayload(event) {
  try {
    const data = event.data ? event.data.json() : null;
    return data !== null && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

self.addEventListener('push', (event) => {
  const data = readPayload(event);
  event.waitUntil(
    self.registration.showNotification(
      typeof data.title === 'string' ? data.title : 'Greenhouse Monitor',
      {
        body: typeof data.message === 'string' ? data.message : '新しい通知があります',
        tag: typeof data.notificationId === 'string' ? data.notificationId : undefined,
        icon: '/icon-192.png',
        badge: '/badge-72.png',
      },
    ),
  );
});

const NOTIFICATIONS_PATH = '/notifications';

/** 使うウィンドウを 1 つ選ぶ。フォーカス中、表示中、先頭の順。 */
function pickWindow(windows) {
  return (
    windows.find((client) => client.focused) ??
    windows.find((client) => client.visibilityState === 'visible') ??
    windows[0]
  );
}

/** 失敗（拒否を含む）を、例外にしない。通知を選んだ操作を、失敗で止めないため。 */
async function focusQuietly(client) {
  try {
    await client.focus();
  } catch {
    // 前面に出せなくても、できることがない
  }
}

/**
 * 通知を選んだときの動き。開いているウィンドウがあれば、それを使い、なければ新しく開く。
 * 注意: 使うウィンドウが通知の画面でなければ、移動する。そのウィンドウで入力途中の内容は、失われうる（承認済みの仕様）。
 * navigate は、このサービスワーカーが制御していないウィンドウでは拒否される。その場合は、移動せず、前面に出すだけにする。
 */
async function openNotifications() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const target = pickWindow(windows);
  if (target === undefined) {
    return self.clients.openWindow(NOTIFICATIONS_PATH);
  }
  if (new URL(target.url).pathname === NOTIFICATIONS_PATH) {
    return focusQuietly(target);
  }
  try {
    const navigated = await target.navigate(NOTIFICATIONS_PATH);
    return focusQuietly(navigated ?? target);
  } catch {
    return focusQuietly(target);
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openNotifications());
});

/*
 * 購読の更新・失効（pushsubscriptionchange）。ブラウザが購読を更新・失効させたとき、再購読して、画面に引き継ぐ。
 * サービスワーカーは、ログインの認証（トークン。画面のタブの sessionStorage にある）を持てないため、サーバーへの登録（PUT）は、
 * 次に画面を開いたときに、画面が行う。ここでは、(1) 公開鍵（認証なしの GET）で再購読し、(2) 「再購読が必要」の印を、Cache Storage に残す。
 * 印の名前・URL・形式は、`src/frontend/push/push-resubscribe.ts` と同じにする（形式を変えるときは、双方を更新する）。
 */
const RESUBSCRIBE_CACHE_NAME = 'sfm-push-resubscribe';
const RESUBSCRIBE_MARKER_URL = '/push-resubscribe-pending';
// API の公開鍵の取得（`/api/v1` は、`src/shared/schemas/api.ts` の API_BASE_PATH と同じ）
const PUBLIC_KEY_URL = '/api/v1/push-public-key';

/** 公開鍵（base64url）を、購読の鍵（バイト列）にする。`src/frontend/push/browser-push.ts` の decodePublicKey と同じ処理。 */
function decodePublicKey(publicKey) {
  const padded = publicKey
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(publicKey.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** サーバーの公開鍵（VAPID）を取る。取れない・未設定なら null。 */
async function fetchPublicKey() {
  const response = await fetch(PUBLIC_KEY_URL);
  if (!response.ok) {
    return null;
  }
  const body = await response.json();
  return typeof body.publicKey === 'string' ? body.publicKey : null;
}

/** 再購読が必要な印を残す。古い宛先（わかれば）は、画面が、サーバーの登録を置き換えるときに使う。 */
async function markResubscribePending(oldEndpoint) {
  const cache = await caches.open(RESUBSCRIBE_CACHE_NAME);
  await cache.put(
    RESUBSCRIBE_MARKER_URL,
    new Response(JSON.stringify(oldEndpoint === undefined ? {} : { oldEndpoint }), {
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

async function handleSubscriptionChange(event) {
  const oldEndpoint =
    event.oldSubscription && typeof event.oldSubscription.endpoint === 'string'
      ? event.oldSubscription.endpoint
      : undefined;
  try {
    // ブラウザが新しい購読を渡した場合は、再購読しない（画面が、現在の購読を登録する）
    if (!event.newSubscription) {
      const publicKey = await fetchPublicKey();
      if (publicKey !== null) {
        await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodePublicKey(publicKey),
        });
      }
    }
  } catch {
    // 再購読できなくても、印は残す（次に画面を開いたときに、画面が再購読する）
  }
  try {
    await markResubscribePending(oldEndpoint);
  } catch {
    // 印を残せない場合は、できることがない（設定ダイアログの「無効になりました」の案内に任せる）
  }
}

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(handleSubscriptionChange(event));
});
