/**
 * 未読の通知の件数のフック（useUnreadCount）の単体テスト。取得と、合図（notifyUnreadChanged）による読み直し。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notifyUnreadChanged } from '../../../src/frontend/components/unread-events.ts';
import { useUnreadCount } from '../../../src/frontend/hooks/use-unread-count.ts';

const mocks = vi.hoisted(() => ({
  getUnreadCount: vi.fn<() => Promise<{ unreadCount: number }>>(),
  api: {},
}));

vi.mock('../../../src/frontend/api/endpoints.ts', () => ({
  getUnreadCount: mocks.getUnreadCount,
}));
vi.mock('../../../src/frontend/auth/auth-context.tsx', () => ({
  useAuth: () => ({ api: mocks.api }),
}));

beforeEach(() => {
  mocks.getUnreadCount.mockReset();
});

describe('未読の件数（useUnreadCount）', () => {
  it('取得できるまでは undefined（0 件とは区別）、取得後は件数を返す', async () => {
    mocks.getUnreadCount.mockResolvedValue({ unreadCount: 4 });
    const { result } = renderHook(() => useUnreadCount());
    expect(result.current.count).toBeUndefined();
    await waitFor(() => {
      expect(result.current.count).toBe(4);
    });
  });

  it('0 件は、0 として返す', async () => {
    mocks.getUnreadCount.mockResolvedValue({ unreadCount: 0 });
    const { result } = renderHook(() => useUnreadCount());
    await waitFor(() => {
      expect(result.current.count).toBe(0);
    });
  });

  it('合図（notifyUnreadChanged）で、定期の更新を待たずに読み直す。アンマウント後は読み直さない', async () => {
    mocks.getUnreadCount.mockResolvedValue({ unreadCount: 1 });
    const { result, unmount } = renderHook(() => useUnreadCount());
    await waitFor(() => {
      expect(result.current.count).toBe(1);
    });
    mocks.getUnreadCount.mockResolvedValue({ unreadCount: 0 });
    act(() => {
      notifyUnreadChanged();
    });
    await waitFor(() => {
      expect(result.current.count).toBe(0);
    });
    const calls = mocks.getUnreadCount.mock.calls.length;
    unmount();
    notifyUnreadChanged();
    expect(mocks.getUnreadCount.mock.calls.length).toBe(calls);
  });
});
