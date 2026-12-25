/**
 * 認証の状態（ユーザー・セッション）の更新で、API クライアントを作り直さないことの単体テスト。
 * 作り直すと、api に依存する取得処理が再実行され、全画面が一度「読み込み中」に戻る。
 */

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useCallback, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AuthProvider, useAuth } from '../../../src/frontend/auth/auth-context.tsx';
import { usePolling } from '../../../src/frontend/hooks/use-polling.ts';
import {
  WORKER_LOGIN,
  createFakeFetch,
  createMemorySession,
  errorResponse,
  jsonResponse,
} from '../../support/frontend.ts';

const ItemSchema = z.object({ value: z.number() });

function setup(handler: Parameters<typeof createFakeFetch>[0]) {
  const { fetchFn } = createFakeFetch(handler);
  const session = createMemorySession(WORKER_LOGIN);
  const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
    <AuthProvider session={session} fetchFn={fetchFn}>
      {children}
    </AuthProvider>
  );
  return { wrapper, session };
}

describe('認証の更新と API クライアントの参照', () => {
  it('ユーザー名を変更しても、api の参照は変わらず、ユーザーの表示は更新される', async () => {
    const { wrapper, session } = setup((request) =>
      request.path === '/auth/profile'
        ? jsonResponse({ ...WORKER_LOGIN.user, userName: '新しい名前' })
        : jsonResponse({ value: 1 }),
    );
    const { result } = renderHook(() => useAuth(), { wrapper });
    const apiBefore = result.current.api;

    await act(async () => {
      await result.current.updateUserName('新しい名前');
    });

    expect(result.current.user?.userName).toBe('新しい名前');
    expect(session.get()?.user.userName).toBe('新しい名前');
    expect(result.current.api).toBe(apiBefore);
  });

  it('ログイン・ログアウトでも、api の参照は変わらない', async () => {
    const { wrapper } = setup((request) =>
      request.path === '/auth/login' ? jsonResponse(WORKER_LOGIN) : jsonResponse({}),
    );
    const { result } = renderHook(() => useAuth(), { wrapper });
    const apiBefore = result.current.api;

    await act(async () => {
      await result.current.logout();
    });
    expect(result.current.user).toBeNull();
    expect(result.current.api).toBe(apiBefore);

    await act(async () => {
      await result.current.login('worker-1', 'dummy-password');
    });
    expect(result.current.user).not.toBeNull();
    expect(result.current.api).toBe(apiBefore);
  });

  it('期限切れで未ログインに戻っても、api の参照は変わらない', async () => {
    const { wrapper } = setup((request) =>
      request.path === '/auth/refresh'
        ? errorResponse(401, 'UNAUTHENTICATED', '期限切れ')
        : errorResponse(401, 'UNAUTHENTICATED', '期限切れ'),
    );
    const { result } = renderHook(() => useAuth(), { wrapper });
    const apiBefore = result.current.api;

    await act(async () => {
      await result.current.api.request('/items', { schema: ItemSchema }).catch(() => undefined);
    });

    expect(result.current.sessionExpired).toBe(true);
    expect(result.current.api).toBe(apiBefore);
  });

  it('ユーザー名を変更しても、api に依存する取得は、再実行されず、読み込み中に戻らない', async () => {
    const fetcherCalls = vi.fn();
    const { wrapper } = setup((request) =>
      request.path === '/auth/profile'
        ? jsonResponse({ ...WORKER_LOGIN.user, userName: '新しい名前' })
        : jsonResponse({ value: 1 }),
    );
    function Probe(): ReactNode {
      const { api, user, updateUserName } = useAuth();
      const fetcher = useCallback(async () => {
        fetcherCalls();
        return api.request('/items', { schema: ItemSchema });
      }, [api]);
      const { isLoading } = usePolling(fetcher);
      return (
        <div>
          <p data-testid="loading">{String(isLoading)}</p>
          <p data-testid="user-name">{user?.userName ?? ''}</p>
          <button
            type="button"
            onClick={() => {
              void updateUserName('新しい名前');
            }}
          >
            変更
          </button>
        </div>
      );
    }
    render(<Probe />, { wrapper });
    await vi.waitFor(() => {
      expect(screen.getByTestId('loading').textContent).toBe('false');
    });
    const callsBefore = fetcherCalls.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: '変更' }));
    await vi.waitFor(() => {
      expect(screen.getByTestId('user-name').textContent).toBe('新しい名前');
    });

    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(fetcherCalls.mock.calls.length).toBe(callsBefore);
  });
});
