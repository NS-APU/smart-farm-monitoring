/** ログイン後の画面を開いたとき、購読の更新・失効のあとの再購読（push-resubscribe.ts）を、1 回だけ行う。何も表示しない。 */

import { useEffect, type ReactNode } from 'react';
import { useAuth } from '../auth/auth-context.tsx';
import { usePushBrowser } from './push-context.tsx';
import { browserMarkerStorage, completePendingResubscribe } from './push-resubscribe.ts';

export function PushResubscriber(): ReactNode {
  const { api } = useAuth();
  const push = usePushBrowser();
  useEffect(() => {
    // 失敗しても、画面の操作は妨げない（印は残り、次に画面を開いたときに、やり直す）
    completePendingResubscribe({ api, push, storage: browserMarkerStorage() }).catch(
      () => undefined,
    );
  }, [api, push]);
  return null;
}
