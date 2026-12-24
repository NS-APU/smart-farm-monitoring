/**
 * ステータスコード一覧の取得。使う部品が表示されている間だけ、約1分ごとに取得し直す。
 * ステータスコードの管理（SC-12）での変更を、約1分で反映する。
 */

import { useCallback } from 'react';
import { getStatusCodes } from '../api/endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { usePolling, type PollingState } from './use-polling.ts';

export const STATUS_CODE_REFRESH_MS = 60_000;

type StatusCodeList = Awaited<ReturnType<typeof getStatusCodes>>;

export function useStatusCodes(): PollingState<StatusCodeList> {
  const { api } = useAuth();
  const fetchStatusCodes = useCallback(() => getStatusCodes(api), [api]);
  return usePolling(fetchStatusCodes, { intervalMs: STATUS_CODE_REFRESH_MS });
}
