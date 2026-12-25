/**
 * 未読が増えたときだけ知らせる文言のフック（useCountAnnouncement）の単体テスト（V-182）。
 */

import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCountAnnouncement } from '../../../src/frontend/hooks/use-count-announcement.ts';
import { MESSAGES } from '../../../src/frontend/i18n/messages.ts';

function setup(initial: number | undefined) {
  return renderHook(({ count }: { count: number | undefined }) => useCountAnnouncement(count), {
    initialProps: { count: initial },
  });
}

describe('未読が増えたときの読み上げ文言（useCountAnnouncement）', () => {
  it('最初の件数・0 件・件数が分からない間は、知らせない', () => {
    expect(setup(3).result.current).toBe('');
    expect(setup(0).result.current).toBe('');
    expect(setup(undefined).result.current).toBe('');
  });

  it('前回より増えたときだけ、増えた後の件数で知らせる。減ったときは、空にする', () => {
    const { result, rerender } = setup(1);
    rerender({ count: 3 });
    expect(result.current).toBe(MESSAGES.common.newNotifications(3));
    rerender({ count: 2 });
    expect(result.current).toBe('');
    rerender({ count: 2 });
    expect(result.current).toBe('');
  });

  it('件数が分からない間は直前の件数を保ち、復帰したとき増えていれば知らせる', () => {
    const { result, rerender } = setup(2);
    rerender({ count: undefined });
    expect(result.current).toBe('');
    rerender({ count: 2 });
    expect(result.current).toBe('');
    rerender({ count: undefined });
    rerender({ count: 4 });
    expect(result.current).toBe(MESSAGES.common.newNotifications(4));
  });
});
