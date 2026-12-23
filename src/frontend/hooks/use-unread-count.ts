/**
 * 未読の通知の件数（ヘッダーのバッジ）。定期的に取得し、通知を既読にした直後などの合図（`notifyUnreadChanged`）でも読み直す。
 * 件数が分からない間（読み込み前・取得の失敗が続いたあと）は undefined。0 件（未読なし）とは区別する。
 */

import { useCallback, useEffect } from 'react';
import { getUnreadCount } from '../api/endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { subscribeUnreadChanged } from '../components/unread-events.ts';
import { usePolling } from './use-polling.ts';

export interface UnreadCount {
  readonly count: number | undefined;
  /** すぐに読み直す。 */
  readonly reload: () => void;
}

export function useUnreadCount(): UnreadCount {
  const { api } = useAuth();
  const fetchUnread = useCallback((signal: AbortSignal) => getUnreadCount(api, signal), [api]);
  const { data, reload } = usePolling(fetchUnread);
  // 通知を既読にした直後は、約10秒の更新を待たずに、件数を読み直す
  useEffect(() => subscribeUnreadChanged(reload), [reload]);
  return { count: data?.unreadCount, reload };
}
