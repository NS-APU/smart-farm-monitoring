/**
 * ステータスコード一覧のフック（useStatusCodes）と名称の表（useStatusNames）の単体テスト。
 * 60 秒ごとの取得と、データが変わらない限り同じ Map の参照を返すこと。
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStatusCodes } from '../../../src/frontend/hooks/use-status-codes.ts';
import { useStatusNames } from '../../../src/frontend/hooks/use-status-names.ts';

interface StatusCodeItem {
  readonly code: string;
  readonly name: string;
  readonly isDeleted: boolean;
}

const mocks = vi.hoisted(() => ({
  getStatusCodes: vi.fn<() => Promise<{ items: StatusCodeItem[] }>>(),
  api: {},
}));

vi.mock('../../../src/frontend/api/endpoints.ts', () => ({
  getStatusCodes: mocks.getStatusCodes,
}));
vi.mock('../../../src/frontend/auth/auth-context.tsx', () => ({
  useAuth: () => ({ api: mocks.api }),
}));

const HARVESTING: StatusCodeItem = { code: 'HARVESTING', name: '収穫中', isDeleted: false };
const IDLE: StatusCodeItem = { code: 'IDLE', name: '待機中', isDeleted: false };

async function flush(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.getStatusCodes.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ステータスコード一覧の取得（useStatusCodes）', () => {
  it('表示した直後に取得し、60 秒ごとに取得し直す', async () => {
    mocks.getStatusCodes.mockResolvedValue({ items: [HARVESTING] });
    const { result } = renderHook(() => useStatusCodes());
    await flush();
    expect(mocks.getStatusCodes).toHaveBeenCalledTimes(1);
    expect(result.current.data?.items).toEqual([HARVESTING]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_000);
    });
    expect(mocks.getStatusCodes).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(mocks.getStatusCodes).toHaveBeenCalledTimes(2);
  });

  it('アンマウント後は取得しない', async () => {
    mocks.getStatusCodes.mockResolvedValue({ items: [HARVESTING] });
    const { unmount } = renderHook(() => useStatusCodes());
    await flush();
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(mocks.getStatusCodes).toHaveBeenCalledTimes(1);
  });
});

describe('ステータスコードの名称の表（useStatusNames）', () => {
  it('コード値から名称を引ける。取得前は空', async () => {
    mocks.getStatusCodes.mockResolvedValue({ items: [HARVESTING, IDLE] });
    const { result } = renderHook(() => useStatusNames());
    expect(result.current.size).toBe(0);
    await flush();
    expect(result.current.get('HARVESTING')).toBe('収穫中');
    expect(result.current.get('IDLE')).toBe('待機中');
  });

  it('データが変わらない再描画では、同じ Map の参照を返す', async () => {
    mocks.getStatusCodes.mockResolvedValue({ items: [HARVESTING] });
    const { result, rerender } = renderHook(() => useStatusNames());
    await flush();
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it('取得し直しで内容が変われば、新しい Map を返す', async () => {
    mocks.getStatusCodes.mockResolvedValue({ items: [HARVESTING] });
    const { result } = renderHook(() => useStatusNames());
    await flush();
    const first = result.current;
    mocks.getStatusCodes.mockResolvedValue({ items: [HARVESTING, IDLE] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(result.current).not.toBe(first);
    expect(result.current.get('IDLE')).toBe('待機中');
  });
});
