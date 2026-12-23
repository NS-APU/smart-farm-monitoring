import { describe, expect, it } from 'vitest';
import { LOGIN_FAILURE_LIMIT } from '../../../../src/backend/infrastructure/common/auth-policy.ts';
import { createControllableClock } from '../../../../src/backend/infrastructure/local/clocks.ts';
import { createInMemoryLoginThrottle } from '../../../../src/backend/infrastructure/local/in-memory-login-throttle.ts';

const NOW = new Date('2026-10-09T03:00:00Z');

describe('ログインの試行回数の制限（メモリ実装）', () => {
  it('追跡する接続元の数に上限があり、超えたら、最も古い接続元の失敗の記録を捨てる', async () => {
    const throttle = createInMemoryLoginThrottle(createControllableClock(NOW), undefined, 2);
    for (let attempt = 0; attempt < LOGIN_FAILURE_LIMIT; attempt += 1) {
      await throttle.recordFailure('client-old');
    }
    expect(await throttle.isLocked('client-old')).toBe(true);

    await throttle.recordFailure('client-2');
    await throttle.recordFailure('client-3');

    expect(await throttle.isLocked('client-old')).toBe(false);
  });

  it('制限の時間が過ぎたら、再び試行できる', async () => {
    const clock = createControllableClock(NOW);
    const throttle = createInMemoryLoginThrottle(clock);
    for (let attempt = 0; attempt < LOGIN_FAILURE_LIMIT; attempt += 1) {
      await throttle.recordFailure('client-1');
    }
    expect(await throttle.isLocked('client-1')).toBe(true);

    clock.advance(16 * 60_000);

    expect(await throttle.isLocked('client-1')).toBe(false);
  });
});
