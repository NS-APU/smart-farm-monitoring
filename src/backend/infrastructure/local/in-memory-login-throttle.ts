/**
 * ログインの試行回数の制限のメモリ実装（LoginThrottlePort）。1 つのプロセスの中だけで、制限を持つ
 * （ローカル・テスト用。Lambda のように、複数の実行環境で共有する必要があるときは、DynamoDB の実装を使う）。
 */

import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { ClockPort } from '../../application/ports/clock-port.ts';
import type { LoginThrottlePort } from '../../application/ports/login-throttle-port.ts';
import { DEFAULT_LOGIN_FAILURE_POLICY, type LoginFailurePolicy } from '../common/auth-policy.ts';

/** 失敗の記録を保持する接続元の数の上限。超えたら、古い順に捨てる（キーの偽装によるメモリの消費を防ぐ）。 */
export const DEFAULT_MAX_TRACKED_CLIENTS = 10_000;

export function createInMemoryLoginThrottle(
  clock: ClockPort,
  policy: LoginFailurePolicy = DEFAULT_LOGIN_FAILURE_POLICY,
  maxTrackedClients: number = DEFAULT_MAX_TRACKED_CLIENTS,
): LoginThrottlePort {
  const failures = new Map<string, number[]>();

  function recent(clientKey: string): number[] {
    const threshold = clock.now().getTime() - policy.windowMinutes * MS_PER_MINUTE;
    const kept = (failures.get(clientKey) ?? []).filter((at) => at > threshold);
    if (kept.length === 0) {
      failures.delete(clientKey);
    } else {
      failures.set(clientKey, kept);
    }
    return kept;
  }

  return {
    isLocked: (clientKey) => Promise.resolve(recent(clientKey).length >= policy.limit),
    recordFailure(clientKey) {
      const kept = recent(clientKey);
      // Map は挿入順のため、先頭が最も古い接続元
      failures.delete(clientKey);
      failures.set(clientKey, [...kept, clock.now().getTime()]);
      while (failures.size > maxTrackedClients) {
        const oldest = failures.keys().next();
        if (oldest.done === true) {
          break;
        }
        failures.delete(oldest.value);
      }
      return Promise.resolve();
    },
  };
}
