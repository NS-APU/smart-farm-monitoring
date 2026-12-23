/**
 * 認証の状態（セッション）と、API クライアントの提供。
 * 未認証のアクセスは、ログイン画面へ誘導する（FR-9.1）。セッションの有効期限が切れた場合は、再ログインを求める
 * （ログイン画面は、期限切れの理由を示す。SC-01-1）。
 */

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { AuthenticatedUser } from '@smart-farm/shared/schemas/auth';
import { createApiClient, type ApiClient, type SessionAccess } from '../api/client.ts';
import { clearBrowserResubscribeMarker } from '../push/push-resubscribe.ts';
import {
  changePassword as changePasswordRequest,
  login as loginRequest,
  logout as logoutRequest,
  updateOwnProfile as updateOwnProfileRequest,
} from '../api/endpoints.ts';

export interface AuthContextValue {
  readonly api: ApiClient;
  /** ログイン中の利用者。未ログインは null。 */
  readonly user: AuthenticatedUser | null;
  /** ログイン中に、セッションを更新できず、未ログインに戻った（期限切れ）。ログイン・ログアウトで、false に戻る。 */
  readonly sessionExpired: boolean;
  readonly login: (userId: string, password: string) => Promise<void>;
  readonly logout: () => Promise<void>;
  /** 本人によるパスワードの変更。成功すると、新しいセッションに替わる（変更が必要な旨も、外れる）。 */
  readonly changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /** 本人によるユーザー名の変更。成功すると、ヘッダーの表示・保存しているセッションのユーザー名も、新しい名前になる。 */
  readonly updateUserName: (userName: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export interface AuthProviderProps {
  readonly session: SessionAccess;
  readonly fetchFn: typeof fetch;
  readonly children: ReactNode;
}

export function AuthProvider(props: AuthProviderProps): ReactNode {
  const { session, fetchFn, children } = props;
  const [user, setUser] = useState<AuthenticatedUser | null>(() => session.get()?.user ?? null);
  const [sessionExpired, setSessionExpired] = useState(false);

  // API クライアントは、fetchFn・session が同じ間は、一度だけ作る。ユーザー・期限切れの状態の更新で作り直すと、
  // api に依存する取得処理が再実行され、全画面が読み込み中に戻り、ETag のキャッシュ・更新中のトークン更新も失われる。
  // コールバックが呼ぶのは set 関数だけで、user・sessionExpired は読まない
  const api = useMemo(
    () =>
      createApiClient({
        fetchFn,
        session,
        // セッションを更新できず、期限切れになった場合は、未ログインの状態に戻す
        onSessionExpired: () => {
          setSessionExpired(true);
          setUser(null);
        },
        // セッションの更新で、サーバーの最新のロール・権限を受け取ったら、メニュー・ボタンの表示にも反映する
        // （内容が同じなら、状態を変えない。不要な再描画を避ける）
        onSessionRefreshed: (refreshed) => {
          setUser((current) =>
            JSON.stringify(current) === JSON.stringify(refreshed.user) ? current : refreshed.user,
          );
        },
      }),
    [fetchFn, session],
  );

  const actions = useMemo<Omit<AuthContextValue, 'api' | 'user' | 'sessionExpired'>>(
    () => ({
      async login(userId, password) {
        const response = await loginRequest(api, userId, password);
        session.set(response);
        setSessionExpired(false);
        setUser(response.user);
      },
      async changePassword(currentPassword, newPassword) {
        const response = await changePasswordRequest(api, currentPassword, newPassword);
        session.set(response);
        setUser(response.user);
      },
      async updateUserName(userName) {
        const updated = await updateOwnProfileRequest(api, userName);
        const current = session.get();
        if (current !== null) {
          session.set({ ...current, user: { ...current.user, userName: updated.userName } });
        }
        setUser((previous) =>
          previous === null ? previous : { ...previous, userName: updated.userName },
        );
      },
      async logout() {
        try {
          await logoutRequest(api);
        } catch {
          // サーバーへ届かなくても、この端末のセッションは破棄する
        }
        // 再購読が必要な印は、端末で 1 つで、利用者に紐づかない。別の利用者へ引き継がない
        await clearBrowserResubscribeMarker();
        session.clear();
        setSessionExpired(false);
        setUser(null);
      },
    }),
    [api, session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ api, user, sessionExpired, ...actions }),
    [api, user, sessionExpired, actions],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (value === undefined) {
    throw new Error('AuthProvider の外では useAuth を使えません');
  }
  return value;
}
