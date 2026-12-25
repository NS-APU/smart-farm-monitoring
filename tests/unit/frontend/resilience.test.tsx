/**
 * フロントエンドの耐障害性（レビュー V-059・V-060・V-061・V-063・V-116・V-167）のテスト。
 * API クライアントの JSON でない応答・タイムアウト、ポーリングの一時的な失敗、エラーバウンダリ、権限の表示の更新。
 */

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { toEquipmentId, toUserId } from '../../../src/shared/schemas/common.ts';
import { App } from '../../../src/frontend/app.tsx';
import { withBaseRoutes } from '../../support/management-frontend.ts';
import { ApiError, createApiClient, type ApiClient } from '../../../src/frontend/api/client.ts';
import {
  getDashboard,
  getUnreadCount,
  getViewpointDetail,
  getViewpointSeries,
} from '../../../src/frontend/api/endpoints.ts';
import {
  listNotifications,
  runIngestion,
  testFederation,
} from '../../../src/frontend/api/management-endpoints.ts';
import { AuthProvider, useAuth } from '../../../src/frontend/auth/auth-context.tsx';
import { ErrorBoundary } from '../../../src/frontend/components/error-boundary.tsx';
import { POLLING_INTERVAL_MS, usePolling } from '../../../src/frontend/hooks/use-polling.ts';
import { Routes, matchPath, navigate } from '../../../src/frontend/router/router.tsx';
import {
  WORKER_LOGIN,
  dashboard,
  equipmentTree,
  createFakeFetch,
  createMemorySession,
  errorResponse,
  jsonResponse,
} from '../../support/frontend.ts';

const ItemSchema = z.object({ value: z.number() });

describe('API クライアント: JSON でない応答（V-059）', () => {
  it('200 の本文が JSON でなければ、構文エラーではなく、ApiError（INVALID_RESPONSE）にする', async () => {
    const { fetchFn } = createFakeFetch(
      () => new Response('<html>Bad Gateway</html>', { status: 200 }),
    );
    const api = createApiClient({
      fetchFn,
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
    });

    await expect(api.request('/items', { schema: ItemSchema })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INVALID_RESPONSE',
    });
  });

  it('更新（refresh）の応答が JSON でなければ、更新の失敗として扱い、再ログインを求める', async () => {
    const onSessionExpired = vi.fn();
    const session = createMemorySession(WORKER_LOGIN);
    const { fetchFn } = createFakeFetch((request) =>
      request.path === '/auth/refresh'
        ? new Response('not json', { status: 200 })
        : errorResponse(401, 'UNAUTHENTICATED', '期限切れ'),
    );
    const api = createApiClient({ fetchFn, session, onSessionExpired });

    await expect(api.request('/items', { schema: ItemSchema })).rejects.toBeInstanceOf(ApiError);

    expect(session.current).toBeNull();
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });
});

describe('API クライアント: タイムアウト（V-060）', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('応答がなければ、指定の時間のあとに、リクエストを中止し、時間切れ（TIMEOUT）にする', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const fetchFn = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal !== undefined && signal !== null) {
            signals.push(signal);
            signal.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'AbortError'));
            });
          }
        }),
    );
    const api = createApiClient({
      fetchFn,
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
      timeoutMs: 5000,
    });

    const request = api.request('/items', { schema: ItemSchema });
    const expectation = expect(request).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(5000);

    await expectation;
    expect(signals[0]?.aborted).toBe(true);
  });

  /** ヘッダーは届くが、本文が止まる応答（`signal` は見ない）。 */
  function stalledBodyFetch() {
    return vi.fn(() =>
      Promise.resolve(
        new Response(new ReadableStream({ start: () => undefined }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
  }

  it('応答のヘッダーが届いても、本文が止まれば、指定の時間のあとに、時間切れ（TIMEOUT）にする', async () => {
    vi.useFakeTimers();
    const api = createApiClient({
      fetchFn: stalledBodyFetch(),
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
      timeoutMs: 5000,
    });

    const request = api.request('/items', { schema: ItemSchema });
    const expectation = expect(request).rejects.toMatchObject({ status: 0, code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(5000);

    await expectation;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('エラー応答の本文が止まっても、時間切れ（TIMEOUT）にする', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(() =>
      Promise.resolve(
        new Response(new ReadableStream({ start: () => undefined }), { status: 500 }),
      ),
    );
    const api = createApiClient({
      fetchFn,
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
      timeoutMs: 5000,
    });

    const expectation = expect(api.command('/items', { method: 'POST' })).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(5000);

    await expectation;
  });

  it('時間切れは、通信エラー（NETWORK_ERROR）と文言が異なる', async () => {
    vi.useFakeTimers();
    const timeoutApi = createApiClient({
      fetchFn: stalledBodyFetch(),
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
      timeoutMs: 1000,
    });
    const networkApi = createApiClient({
      fetchFn: vi.fn().mockRejectedValue(new TypeError('fetch failed')),
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
      timeoutMs: 1000,
    });

    const timeout = timeoutApi.request('/items', { schema: ItemSchema }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);
    const network = await networkApi
      .request('/items', { schema: ItemSchema })
      .catch((e: unknown) => e);

    expect(await timeout).toMatchObject({ code: 'TIMEOUT' });
    expect(network).toMatchObject({ code: 'NETWORK_ERROR' });
    expect(((await timeout) as ApiError).message).not.toBe((network as ApiError).message);
  });

  it('要求ごとの timeoutMs は、クライアント全体の設定より優先し、指定のない要求は、全体の設定のままにする', async () => {
    vi.useFakeTimers();
    const api = createApiClient({
      fetchFn: stalledBodyFetch(),
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
      timeoutMs: 5000,
    });
    let longSettled = false;
    const long = api
      .request('/items', { schema: ItemSchema, timeoutMs: 30_000 })
      .catch((e: unknown) => {
        longSettled = true;
        return e;
      });
    const short = api.request('/items', { schema: ItemSchema }).catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(5000);
    expect(await short).toMatchObject({ code: 'TIMEOUT' });
    expect(longSettled).toBe(false);

    await vi.advanceTimersByTimeAsync(25_000);
    expect(await long).toMatchObject({ code: 'TIMEOUT' });
  });

  it('即時取得は 30 秒、連携の接続テストは 15 秒を、要求の待ち時間の上限として指定する', () => {
    const timeouts: (number | undefined)[] = [];
    const api = {
      request: vi.fn((_path: string, options: { readonly timeoutMs?: number }) => {
        timeouts.push(options.timeoutMs);
        return new Promise(() => undefined);
      }),
    } as unknown as ApiClient;

    void runIngestion(api, 'source-1');
    void testFederation(api);

    expect(timeouts).toEqual([30_000, 15_000]);
  });

  it('時間内に応答があれば、タイマーを解除する（中止しない）', async () => {
    vi.useFakeTimers();
    const { fetchFn } = createFakeFetch(() => jsonResponse({ value: 1 }));
    const api = createApiClient({
      fetchFn,
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
      timeoutMs: 5000,
    });

    const result = await api.request('/items', { schema: ItemSchema });

    expect(result).toEqual({ value: 1 });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('API クライアント: 呼び出し側の中止（signal）', () => {
  /** 中止されると、AbortError で失敗する fetch（応答は返さない）。渡された signal を記録する。 */
  function createAbortableFetch() {
    const signals: AbortSignal[] = [];
    const fetchFn = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal !== undefined && signal !== null) {
            signals.push(signal);
            if (signal.aborted) {
              reject(new DOMException('aborted', 'AbortError'));
            }
            signal.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'AbortError'));
            });
          }
        }),
    );
    return { fetchFn, signals };
  }

  function createClient(fetchFn: typeof fetch) {
    return createApiClient({
      fetchFn,
      session: createMemorySession(WORKER_LOGIN),
      onSessionExpired: vi.fn(),
    });
  }

  it('呼び出し側の signal を中止すると、通信を中止し、通信エラー（NETWORK_ERROR）にする', async () => {
    const { fetchFn, signals } = createAbortableFetch();
    const caller = new AbortController();
    const request = createClient(fetchFn).request('/items', {
      schema: ItemSchema,
      signal: caller.signal,
    });
    const expectation = expect(request).rejects.toMatchObject({ code: 'NETWORK_ERROR' });

    caller.abort();

    await expectation;
    expect(signals[0]?.aborted).toBe(true);
  });

  it('呼び出し側の signal が、すでに中止されていれば、そのまま中止して、通信エラー（NETWORK_ERROR）にする', async () => {
    const { fetchFn, signals } = createAbortableFetch();
    const caller = new AbortController();
    caller.abort();

    await expect(
      createClient(fetchFn).request('/items', { schema: ItemSchema, signal: caller.signal }),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' });

    expect(signals[0]?.aborted).toBe(true);
  });

  it('signal を渡さなければ、これまでどおり、中止されない', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse({ value: 1 }));

    const result = await createClient(fetchFn).request('/items', { schema: ItemSchema });

    expect(result).toEqual({ value: 1 });
  });

  it('頻繁に呼ぶ取得（ダッシュボード・未読件数・観点の詳細と推移・通知一覧）は、渡された signal で中止できる', async () => {
    const { fetchFn, signals } = createAbortableFetch();
    const api = createClient(fetchFn);
    const caller = new AbortController();
    const params = {
      viewpointId: 'availability',
      equipmentId: toEquipmentId('house-1'),
      horizon: 'SHORT' as const,
      periodDays: 7 as const,
    };
    const requests = [
      getDashboard(
        api,
        { equipmentId: params.equipmentId, horizon: params.horizon },
        caller.signal,
      ),
      getUnreadCount(api, caller.signal),
      getViewpointDetail(api, params, caller.signal),
      getViewpointSeries(api, params, caller.signal),
      listNotifications(api, { limit: 20 }, caller.signal),
    ].map((request) => request.catch((error: unknown) => error));

    caller.abort();
    const outcomes = await Promise.all(requests);

    expect(signals).toHaveLength(5);
    for (const outcome of outcomes) {
      expect(outcome).toMatchObject({ code: 'NETWORK_ERROR' });
    }
  });
});

describe('定期的な取得: 一時的な失敗（V-061）と、タブの再表示（V-167）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it('取得済みのデータがあれば、更新の失敗でも、データを保持し、失敗は refreshError で伝える。次の成功で復帰する', async () => {
    const fetcher = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('最初のデータ')
      .mockRejectedValueOnce(new Error('一時的な切断'))
      .mockResolvedValue('回復したデータ');
    const { result } = renderHook(() => usePolling(fetcher));
    await advance(0);
    expect(result.current).toMatchObject({ data: '最初のデータ', error: undefined });

    await advance(POLLING_INTERVAL_MS);

    expect(result.current.data).toBe('最初のデータ');
    expect(result.current.error).toBeUndefined();
    expect(result.current.refreshError?.message).toBe('一時的な切断');

    // 失敗のあとは、間隔が延びる（20 秒）
    await advance(20_000);

    expect(result.current).toMatchObject({ data: '回復したデータ', refreshError: undefined });
  });

  it('連続して3回失敗したら、データを破棄して、エラーにする', async () => {
    const fetcher = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('データ')
      .mockRejectedValue(new Error('切断'));
    const { result } = renderHook(() => usePolling(fetcher));
    await advance(0);

    // 失敗のたびに間隔が延びる（10 → 20 → 40 秒）が、3 回目の失敗でエラーにする規則は変わらない
    await advance(POLLING_INTERVAL_MS);
    await advance(20_000);
    expect(result.current.data).toBe('データ');
    await advance(40_000);

    expect(result.current.data).toBeUndefined();
    expect(result.current.error?.message).toBe('切断');
  });

  it('最初の取得の失敗は、従来どおり、エラーにする（保持するデータがない）', async () => {
    const fetcher = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('失敗'));
    const { result } = renderHook(() => usePolling(fetcher));

    await advance(0);

    expect(result.current).toMatchObject({ data: undefined, refreshError: undefined });
    expect(result.current.error?.message).toBe('失敗');
  });

  it('タブが非表示から表示に戻ったら、次の間隔を待たず、すぐに取得し直す', async () => {
    const fetcher = vi.fn<() => Promise<string>>().mockResolvedValue('x');
    renderHook(() => usePolling(fetcher));
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    // 非表示になる（取得しない）
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(0);

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('アンマウント後は、タブの再表示のイベントに反応しない', async () => {
    const fetcher = vi.fn<() => Promise<string>>().mockResolvedValue('x');
    const { unmount } = renderHook(() => usePolling(fetcher));
    await advance(0);

    unmount();
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(0);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('定期的な取得: 要求の重なり・応答の順序・中止', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  /** 呼ばれるたびに、応答を手動で返せる取得関数を作る。 */
  function createDeferredFetcher() {
    const resolvers: ((value: string) => void)[] = [];
    const fetcher = vi.fn<() => Promise<string>>(
      () =>
        new Promise<string>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    return { fetcher, resolvers };
  }

  it('前の要求が未完了のあいだは、次の周期になっても、重ねて取得しない', async () => {
    const { fetcher } = createDeferredFetcher();
    renderHook(() => usePolling(fetcher));

    await advance(POLLING_INTERVAL_MS * 3);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('前の要求が未完了のあいだは、タブが表示に戻っても、重ねて取得しない', async () => {
    const { fetcher } = createDeferredFetcher();
    renderHook(() => usePolling(fetcher));
    await advance(0);

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(0);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('取得関数へ signal を渡し、アンマウントで中止する', async () => {
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<string>(() => undefined);
    });
    const { unmount } = renderHook(() => usePolling(fetcher));
    await advance(0);
    expect(signals[0]?.aborted).toBe(false);

    unmount();

    expect(signals[0]?.aborted).toBe(true);
  });

  it('手動の更新（reload）で、進行中の要求を中止して、取得し直す', async () => {
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<string>(() => undefined);
    });
    const { result } = renderHook(() => usePolling(fetcher));
    await advance(0);

    act(() => {
      result.current.reload();
    });
    await advance(0);

    expect(signals).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
  });

  it('中止された要求の失敗は、画面に出さない（取得関数が変わったときも）', async () => {
    const fetcherOf = (label: string) => (signal: AbortSignal) =>
      new Promise<string>((resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new Error(`${label} は中止`));
        });
        if (label === 'b') {
          resolve('B');
        }
      });
    const first = fetcherOf('a');
    const second = fetcherOf('b');
    const { result, rerender } = renderHook(({ fetcher }) => usePolling(fetcher), {
      initialProps: { fetcher: first },
    });
    await advance(0);

    rerender({ fetcher: second });
    await advance(0);

    expect(result.current).toMatchObject({ data: 'B', error: undefined });
  });

  it('応答が返ったあとは、次の周期で、再び取得する', async () => {
    const { fetcher, resolvers } = createDeferredFetcher();
    renderHook(() => usePolling(fetcher));
    await advance(POLLING_INTERVAL_MS);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvers[0]?.('v0');
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(POLLING_INTERVAL_MS);

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('応答の順序が入れ替わっても、古い要求の応答で、新しい値を上書きしない', async () => {
    const { fetcher, resolvers } = createDeferredFetcher();
    const { result } = renderHook(() => usePolling(fetcher));
    await advance(POLLING_INTERVAL_MS * 2);

    // 新しく発行された要求ほど先に、応答を返す
    await act(async () => {
      for (let index = resolvers.length - 1; index >= 0; index -= 1) {
        resolvers[index]?.(`v${index}`);
      }
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.data).toBe(`v${resolvers.length - 1}`);
  });

  it('手動の更新（reload）の前の要求の応答は、捨てる', async () => {
    const { fetcher, resolvers } = createDeferredFetcher();
    const { result } = renderHook(() => usePolling(fetcher));
    await advance(0);

    act(() => {
      result.current.reload();
    });
    await advance(0);
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[1]?.('NEW');
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      resolvers[0]?.('OLD');
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.data).toBe('NEW');
  });
});

describe('定期的な取得: 連続失敗での間隔の延長', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it('失敗が続くと、間隔を 10 → 20 → 40 → 60 秒と延ばし、60 秒を上限にする', async () => {
    const fetcher = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('切断'));
    renderHook(() => usePolling(fetcher));
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // 1 回目の失敗のあと: 20 秒後
    await advance(19_999);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetcher).toHaveBeenCalledTimes(2);

    // 2 回目の失敗のあと: 40 秒後
    await advance(39_999);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(fetcher).toHaveBeenCalledTimes(3);

    // 3 回目の失敗のあと: 60 秒後
    await advance(59_999);
    expect(fetcher).toHaveBeenCalledTimes(3);
    await advance(1);
    expect(fetcher).toHaveBeenCalledTimes(4);

    // 4 回目以降も、60 秒のまま
    await advance(60_000);
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it('成功すると、間隔を 10 秒に戻す', async () => {
    const fetcher = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('切断'))
      .mockRejectedValueOnce(new Error('切断'))
      .mockResolvedValue('回復');
    const { result } = renderHook(() => usePolling(fetcher));
    await advance(0);
    await advance(20_000);
    await advance(40_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(result.current.data).toBe('回復');

    await advance(POLLING_INTERVAL_MS);

    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('タブが表示に戻ったときは、延びた間隔を待たず、すぐに取得し直す', async () => {
    const fetcher = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('切断'));
    renderHook(() => usePolling(fetcher));
    await advance(0);
    expect(fetcher).toHaveBeenCalledTimes(1);

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(0);

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('間隔を null にしたときは、失敗が続いても、自動で取得し直さない', async () => {
    const fetcher = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('切断'));
    renderHook(() => usePolling(fetcher, { intervalMs: null }));

    await advance(10 * 60_000);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('ルーター・エラーバウンダリ（V-063）', () => {
  beforeEach(() => {
    window.history.pushState(null, '', '/');
  });

  it('不正なパーセント符号を含む URL は、例外にせず、一致なし（null）にする', () => {
    expect(matchPath('/viewpoints/:viewpointId', '/viewpoints/%E0%A4%A')).toBeNull();
    expect(matchPath('/viewpoints/:viewpointId', '/viewpoints/%E6%97%A5')).toEqual({
      viewpointId: '日',
    });
  });

  it('不正な URL を開いても、フォールバック（NotFound）を表示し、アプリ全体が白紙にならない', () => {
    window.history.pushState(null, '', '/items/%E0%A4%A');
    render(
      <Routes
        routes={[{ path: '/items/:id', render: () => <p>項目</p> }]}
        fallback={<p>見つかりません</p>}
      />,
    );

    expect(screen.getByText('見つかりません')).toBeDefined();
  });

  function Broken(): ReactNode {
    throw new Error('描画の失敗');
  }

  it('描画で例外が起きても、「画面を表示できませんでした」と、ダッシュボードへの導線を表示する', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert').textContent).toContain('画面を表示できませんでした');
    expect(screen.getByRole('link', { name: 'ダッシュボードへ戻る' }).getAttribute('href')).toBe(
      '/',
    );
    consoleError.mockRestore();
  });

  it('導線から移動すると、エラーを解除して、通常の画面を表示する', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let broken = true;
    function Maybe(): ReactNode {
      if (broken) {
        throw new Error('描画の失敗');
      }
      return <p>通常の画面</p>;
    }
    render(
      <ErrorBoundary>
        <Maybe />
      </ErrorBoundary>,
    );
    broken = false;

    act(() => {
      navigate('/other');
    });

    expect(screen.getByText('通常の画面')).toBeDefined();
    consoleError.mockRestore();
  });

  it('例外がなければ、そのまま子を表示する', () => {
    render(
      <ErrorBoundary>
        <p>正常</p>
      </ErrorBoundary>,
    );

    expect(screen.getByText('正常')).toBeDefined();
  });
});

describe('権限の表示の更新（V-116）', () => {
  function Probe(): ReactNode {
    const { user, api } = useAuth();
    return (
      <div>
        <p data-testid="role">{user?.role ?? 'none'}</p>
        <p data-testid="permissions">{user?.permissions.join(',') ?? ''}</p>
        <button
          type="button"
          onClick={() => {
            void api.request('/items', { schema: ItemSchema });
          }}
        >
          読み込む
        </button>
      </div>
    );
  }

  it('セッションの更新（401 → refresh）で、新しいロール・権限を受け取ったら、画面の権限の表示も更新する', async () => {
    const renewed = {
      ...WORKER_LOGIN,
      accessToken: 'access-token-2',
      refreshToken: 'refresh-token-2',
      user: { ...WORKER_LOGIN.user, userId: toUserId('worker-1'), role: 'viewer', permissions: [] },
    };
    let attempt = 0;
    const { fetchFn } = createFakeFetch((request) => {
      if (request.path === '/auth/refresh') {
        return jsonResponse(renewed);
      }
      attempt += 1;
      return attempt === 1
        ? errorResponse(401, 'UNAUTHENTICATED', '期限切れ')
        : jsonResponse({ value: 1 });
    });
    render(
      <AuthProvider session={createMemorySession(WORKER_LOGIN)} fetchFn={fetchFn}>
        <Probe />
      </AuthProvider>,
    );
    expect(screen.getByTestId('role').textContent).toBe('worker');

    fireEvent.click(screen.getByRole('button', { name: '読み込む' }));

    await vi.waitFor(() => {
      expect(screen.getByTestId('role').textContent).toBe('viewer');
    });
    expect(screen.getByTestId('permissions').textContent).toBe('');
  });
});

describe('ダッシュボード: 更新の一時的な失敗（V-061）', () => {
  it('取得済みのカードを表示したまま、「最新の情報を取得できませんでした」の帯を表示する。回復すれば消える', async () => {
    window.history.pushState(null, '', '/');
    let failing = false;
    const routes = withBaseRoutes({
      'GET /equipment': () => jsonResponse(equipmentTree()),
      'GET /dashboard': () =>
        failing ? errorResponse(500, 'INTERNAL_ERROR', '一時的な障害') : jsonResponse(dashboard()),
    });
    const { fetchFn } = createFakeFetch(routes);
    render(<App session={createMemorySession(WORKER_LOGIN)} fetchFn={fetchFn} />);
    expect(await screen.findByRole('heading', { name: '安全性' })).toBeDefined();
    expect(screen.queryByTestId('stale-data-notice')).toBeNull();

    failing = true;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect((await screen.findByTestId('stale-data-notice')).textContent).toContain(
      '最新の情報を取得できませんでした',
    );
    expect(screen.getByRole('heading', { name: '安全性' })).toBeDefined();

    failing = false;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await vi.waitFor(() => {
      expect(screen.queryByTestId('stale-data-notice')).toBeNull();
    });
  });
});
