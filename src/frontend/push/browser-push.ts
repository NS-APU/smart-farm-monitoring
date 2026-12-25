/**
 * ブラウザの Web Push（サービスワーカー・Push API・Notification API）の呼び出しを、1か所にまとめる（FR-7.2）。
 * 画面は、この窓口（PushBrowser）だけを使う。テストでは、差し替える。
 * 購読の宛先（endpoint）は、サーバーへ登録する。実際の配信は、サーバー（ポート NotifierPort）が行う。
 */

export type PushPermission = NotificationPermission | 'unsupported';

/** ブラウザの購読の内容。`keys` は、p256dh・auth の両方があるときだけ。 */
export interface PushSubscriptionDetails {
  readonly endpoint: string;
  readonly keys?: { readonly p256dh: string; readonly auth: string };
}

export interface PushBrowser {
  /** このブラウザが、Web Push（サービスワーカー・Push API・通知）に対応しているか。 */
  isSupported(): boolean;
  /**
   * 未対応の理由が、「iPhone・iPad の Safari のタブで開いている（ホーム画面に追加したアプリではない）」ことか（SC-15-8。ADR-0019 の D-41）。
   * true なら、画面は、「ホーム画面に追加して、アイコンから開き直してください」と案内する。対応しているときは false。
   */
  needsHomeScreen(): boolean;
  /** 通知の許可の状態。未対応なら 'unsupported'。 */
  permission(): PushPermission;
  /** 通知の許可を求める（ブラウザの確認が表示される）。 */
  requestPermission(): Promise<PushPermission>;
  /** この端末（ブラウザ）の購読の宛先。購読していない・未対応なら undefined。 */
  currentEndpoint(): Promise<string | undefined>;
  /**
   * サービスワーカーを登録し、購読して、宛先（endpoint）と暗号鍵（p256dh・auth）を返す。
   * 鍵は、サーバーが、本文つきで配信するために使う。ブラウザが返さなければ、鍵なし（本文なしで配信される）。
   */
  subscribe(publicKey: string): Promise<PushSubscriptionDetails>;
  /** 購読を解除する。解除した購読の宛先を返す（購読がなければ undefined）。 */
  unsubscribe(): Promise<string | undefined>;
}

/** ブラウザの機能の窓口。テストでは、同じ形のオブジェクトを渡す。 */
export interface BrowserEnvironment {
  readonly navigator: {
    /** 端末の判定（iPhone・iPad の Safari か）に使う。 */
    readonly userAgent?: string;
    readonly platform?: string;
    readonly maxTouchPoints?: number;
    /** iOS で、ホーム画面に追加したアプリとして開いているとき true（iOS だけの非標準のプロパティ）。 */
    readonly standalone?: boolean;
    readonly serviceWorker?: {
      register(scriptUrl: string): Promise<unknown>;
      readonly ready: Promise<{
        readonly pushManager: {
          subscribe(options: {
            userVisibleOnly: boolean;
            applicationServerKey: Uint8Array<ArrayBuffer>;
          }): Promise<{
            readonly endpoint: string;
            unsubscribe(): Promise<boolean>;
            toJSON(): { endpoint?: string; keys?: Record<string, string> };
          }>;
          getSubscription(): Promise<{
            readonly endpoint: string;
            unsubscribe(): Promise<boolean>;
          } | null>;
        };
      }>;
    };
  };
  readonly Notification?: {
    readonly permission: NotificationPermission;
    requestPermission(): Promise<NotificationPermission>;
  };
  readonly PushManager?: unknown;
  /** 表示モード（display-mode: standalone）の判定に使う。 */
  matchMedia?(query: string): { readonly matches: boolean };
}

/** Safari 以外のブラウザ（iOS では、Safari と同じエンジンで動く）を示す、User-Agent の印。 */
const NON_SAFARI_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|Chrome|Android/;

/**
 * iPhone・iPad の Safari か。iPadOS 13 以降の Safari は、既定で、User-Agent が Mac を名乗る（platform も MacIntel）ため、
 * タッチの点数（Mac は 0、iPad は 5）でも見分ける。
 */
function isIosSafari(navigatorLike: BrowserEnvironment['navigator']): boolean {
  const userAgent = navigatorLike.userAgent ?? '';
  const isIosDevice =
    /iPhone|iPad|iPod/.test(userAgent) ||
    (navigatorLike.platform === 'MacIntel' && (navigatorLike.maxTouchPoints ?? 0) > 1);
  return isIosDevice && userAgent.includes('Safari/') && !NON_SAFARI_BROWSER.test(userAgent);
}

/** ホーム画面に追加したアプリとして開いているか（iOS の navigator.standalone、または display-mode: standalone）。 */
function isStandalone(env: BrowserEnvironment): boolean {
  return (
    env.navigator.standalone === true ||
    env.matchMedia?.('(display-mode: standalone)').matches === true
  );
}

const SERVICE_WORKER_URL = '/sw.js';

/** 公開鍵（base64url）を、購読の鍵（バイト列）にする。 */
export function decodePublicKey(publicKey: string): Uint8Array<ArrayBuffer> {
  const padded = publicKey
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(publicKey.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** サービスワーカーの準備を待つ時間の上限（ミリ秒）。 */
export const SERVICE_WORKER_READY_TIMEOUT_MS = 10_000;

export function createBrowserPush(env: BrowserEnvironment): PushBrowser {
  function supported(): boolean {
    return (
      env.navigator.serviceWorker !== undefined &&
      env.PushManager !== undefined &&
      env.Notification !== undefined
    );
  }

  async function prepareRegistration() {
    const worker = env.navigator.serviceWorker;
    if (worker === undefined) {
      throw new Error('サービスワーカーに対応していません');
    }
    await worker.register(SERVICE_WORKER_URL);
    // 有効なサービスワーカーがない環境では、ready は、拒否されず、保留のままになる。画面が読み込み中のまま止まらないよう、上限を設ける（V-062）
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('サービスワーカーの準備が完了しませんでした'));
      }, SERVICE_WORKER_READY_TIMEOUT_MS);
    });
    try {
      return await Promise.race([worker.ready, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  // 準備（register ＋ ready の待ち）は、1 度だけ行う。成功した結果を使い回し、失敗（上限を超えた・未対応）は残さず、次の呼び出しでやり直す
  let registrationPromise: ReturnType<typeof prepareRegistration> | undefined;
  function readyRegistration() {
    if (registrationPromise === undefined) {
      const attempt = prepareRegistration();
      registrationPromise = attempt;
      attempt.catch(() => {
        if (registrationPromise === attempt) {
          registrationPromise = undefined;
        }
      });
    }
    return registrationPromise;
  }

  return {
    isSupported: supported,

    needsHomeScreen() {
      return !supported() && isIosSafari(env.navigator) && !isStandalone(env);
    },

    permission() {
      return supported() ? (env.Notification?.permission ?? 'unsupported') : 'unsupported';
    },

    async requestPermission() {
      if (!supported() || env.Notification === undefined) {
        return 'unsupported';
      }
      return env.Notification.requestPermission();
    },

    async currentEndpoint() {
      if (!supported()) {
        return undefined;
      }
      const registration = await readyRegistration();
      return (await registration.pushManager.getSubscription())?.endpoint;
    },

    async subscribe(publicKey) {
      const registration = await readyRegistration();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodePublicKey(publicKey),
      });
      const { p256dh, auth } = subscription.toJSON().keys ?? {};
      return {
        endpoint: subscription.endpoint,
        ...(p256dh === undefined || auth === undefined ? {} : { keys: { p256dh, auth } }),
      };
    },

    async unsubscribe() {
      const registration = await readyRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription === null) {
        return undefined;
      }
      await subscription.unsubscribe();
      return subscription.endpoint;
    },
  };
}
