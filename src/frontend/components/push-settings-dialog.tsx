/**
 * SC-15 通知の設定のダイアログ（UC-23。FR-7.2）。ヘッダーのユーザーメニューから開く。Web Push 通知の有効化（ブラウザの許可を求め、購読を登録）と解除。
 * 有効／無効を示す。ブラウザが未対応・許可されていない場合は、その旨と、画面内の通知のみとなることを示す。
 * iPhone・iPad の Safari のタブで開いているときは、ホーム画面に追加して開き直すよう案内する（SC-15-8）。
 * 購読がサーバーで無効にされたときは、その旨を示す（SC-15-6）。有効なときは、この端末へのテスト通知を送れる（SC-15-2）。
 * 設定は、ログイン中の利用者の、この端末が対象（暫定。ADR-0019）。
 */

import { useCallback, useState, type ReactNode } from 'react';
import { ApiError } from '../api/client.ts';
import {
  getPushStatus,
  sendTestPush,
  subscribePush,
  unsubscribePush,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { FormError } from './form-controls.tsx';
import { ErrorView, LoadingView } from './state-views.tsx';
import { usePolling } from '../hooks/use-polling.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { usePushBrowser } from '../push/push-context.tsx';
import { clearBrowserResubscribeMarker } from '../push/push-resubscribe.ts';
import type { PushPermission } from '../push/browser-push.ts';
import { Icon } from './icon.tsx';
import { ResultNotice } from './result-notice.tsx';
import { Modal } from './modal.tsx';

const TEXT = MESSAGES.push;

export function PushSettingsDialog(props: { readonly onClose: () => void }): ReactNode {
  const { api } = useAuth();
  const push = usePushBrowser();
  // この端末の購読の状態（端末ごとに、有効・無効が異なる）。端末が購読していなければ（宛先がなければ）、無効
  const fetchStatus = useCallback(async () => {
    const endpoint = await push.currentEndpoint().catch(() => undefined);
    const status = await getPushStatus(api, endpoint);
    return { ...status, endpoint, isSubscribed: endpoint !== undefined && status.isSubscribed };
  }, [api, push]);
  // 購読の状態は、ほかのタブでの操作がない限り、この画面の操作でしか変わらない。定期の取得はせず、開いたときと操作後（reload）だけ取得する
  const { data, error, reload } = usePolling(fetchStatus, { intervalMs: null });
  const submit = useSubmit();
  const [permission, setPermission] = useState<PushPermission>(() => push.permission());
  const [done, setDone] = useState<string | undefined>(undefined);

  async function enable(publicKey: string): Promise<void> {
    setDone(undefined);
    const result = await submit.run(async () => {
      const granted = await push.requestPermission();
      setPermission(granted);
      if (granted !== 'granted') {
        return false;
      }
      // ブラウザの機能の失敗（購読できない等）は、内部の情報を含まない案内にする
      const subscription = await push.subscribe(publicKey).catch(() => {
        throw new ApiError(0, 'INTERNAL_ERROR', TEXT.failed);
      });
      await subscribePush(api, subscription);
      await clearBrowserResubscribeMarker();
      return true;
    });
    if (result.ok && result.value) {
      setDone(TEXT.enabledDone);
      reload();
    }
  }

  async function disable(): Promise<void> {
    setDone(undefined);
    const result = await submit.run(async () => {
      await unsubscribePush(api, await push.unsubscribe());
      await clearBrowserResubscribeMarker();
    });
    if (result.ok) {
      setDone(TEXT.disabledDone);
      reload();
    }
  }

  async function sendTest(endpoint: string): Promise<void> {
    setDone(undefined);
    const result = await submit.run(async () => {
      await sendTestPush(api, endpoint);
    });
    if (result.ok) {
      setDone(TEXT.testSent);
    } else {
      // 購読が無効だった（409）ときなどは、状態を取り直して、「無効になりました」を示す
      reload();
    }
  }

  let body: ReactNode;
  if (error !== undefined) {
    body = <ErrorView error={error} onRetry={reload} />;
  } else if (data === undefined) {
    body = <LoadingView />;
  } else {
    const limitation = !push.isSupported()
      ? push.needsHomeScreen()
        ? TEXT.unsupportedHomeScreen
        : TEXT.unsupported
      : !data.isAvailable
        ? TEXT.unavailable
        : permission === 'denied'
          ? TEXT.denied
          : undefined;
    const publicKey = data.publicKey;
    const { endpoint } = data;
    body = (
      <>
        <p className="push-state" data-testid="push-state">
          <span>{TEXT.state}: </span>
          <strong className={data.isSubscribed ? 'push-on' : 'push-off'}>
            {data.isSubscribed ? TEXT.enabled : TEXT.disabled}
          </strong>
        </p>
        {data.isInvalidated && !data.isSubscribed ? (
          <p className="notice notice-warning" role="status" data-testid="push-invalidated">
            <Icon name="status-caution" size={18} />
            {TEXT.invalidated}
          </p>
        ) : null}
        {limitation === undefined ? (
          data.isSubscribed ? null : (
            <p className="muted">{TEXT.permissionRequest}</p>
          )
        ) : (
          <p className="notice notice-warning" role="status" data-testid="push-limitation">
            <Icon name="status-caution" size={18} />
            {limitation}
          </p>
        )}
        <div className="form-actions">
          {data.isSubscribed ? (
            <>
              {endpoint === undefined ? null : (
                <button
                  type="button"
                  disabled={submit.busy}
                  onClick={() => {
                    void sendTest(endpoint);
                  }}
                >
                  {submit.busy ? TEXT.sendingTest : TEXT.sendTest}
                </button>
              )}
              <button
                type="button"
                className="button-secondary"
                disabled={submit.busy}
                onClick={() => {
                  void disable();
                }}
              >
                {TEXT.disable}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={submit.busy || limitation !== undefined || publicKey === null}
              onClick={() => {
                if (publicKey !== null) {
                  void enable(publicKey);
                }
              }}
            >
              {submit.busy ? TEXT.enabling : TEXT.enable}
            </button>
          )}
        </div>
        <FormError message={submit.formMessage} />
        <ResultNotice message={done} testId="push-done" />
      </>
    );
  }

  return (
    <Modal title={TEXT.title} testId="push-settings-dialog" onClose={props.onClose}>
      <p className="muted">{TEXT.lead}</p>
      <section aria-label={TEXT.state}>
        {body}
        <p className="muted">{TEXT.scopeNote}</p>
      </section>
    </Modal>
  );
}
