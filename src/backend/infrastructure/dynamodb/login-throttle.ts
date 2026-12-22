/**
 * ログインの試行回数の制限の DynamoDB 実装（LoginThrottlePort。FR-9.2）。Lambda の複数の実行環境で、制限を共有する。
 *
 * 接続元（IP アドレスに由来する値）は、鍵つきのハッシュ（HMAC-SHA256）にして、キーにする（個人に結びつく値を、そのまま保存しない。
 * IPv4 のアドレスは、総当たりで、元に戻せるため、鍵なしのハッシュにしない）。鍵は、呼び出し側が渡す（複数の実行環境で、同じ鍵）。
 * 項目: `LOGINFAIL` / `{接続元のハッシュ}`、`count` = 時間内の失敗の回数、`windowEndsAt` = 時間の終わり（エポックミリ秒。
 * 時間は、時間内の最初の失敗から、制限の時間）、`ttl` = 記録が不要になる時刻（エポック秒。TTL の設定で、自動で消える。
 * 読み取りでも、時間を過ぎたものは、数えない）。
 * 失敗の記録は、時間の経過だけで消える（ログインの成功で、消さない）。
 * 失敗の記録は、UpdateItem（ADD と条件式）で、原子的に数える。同じ接続元から、同時に失敗が重なっても、数え漏れない。
 */

import { createHmac } from 'node:crypto';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { ClockPort } from '../../application/ports/clock-port.ts';
import type { LoginThrottlePort } from '../../application/ports/login-throttle-port.ts';
import { DEFAULT_LOGIN_FAILURE_POLICY, type LoginFailurePolicy } from '../common/auth-policy.ts';
import { getItem, putItemIf, updateItemIf, type Database } from './operations.ts';

const PARTITION = 'LOGINFAIL';
/** 時間の切り替えと同時に、別の要求が新しい時間を作った場合に、数え直す回数の上限。 */
const MAX_ATTEMPTS = 5;

export function createLoginThrottle(
  db: Database,
  clock: ClockPort,
  /** 接続元のハッシュの鍵（HMAC の鍵）。 */
  hashKey: string | Uint8Array,
  policy: LoginFailurePolicy = DEFAULT_LOGIN_FAILURE_POLICY,
): LoginThrottlePort {
  const table = db.tables.main;
  const windowMs = policy.windowMinutes * MS_PER_MINUTE;

  function sortKeyOf(clientKey: string): string {
    return createHmac('sha256', hashKey).update(clientKey).digest('hex');
  }

  /** 制限の時間内の失敗の回数。 */
  async function recentFailureCount(sortKey: string): Promise<number> {
    const item = await getItem(db, table, { pk: PARTITION, sk: sortKey });
    const count: unknown = item?.count;
    const windowEndsAt: unknown = item?.windowEndsAt;
    return typeof count === 'number' &&
      typeof windowEndsAt === 'number' &&
      windowEndsAt > clock.now().getTime()
      ? count
      : 0;
  }

  return {
    async isLocked(clientKey) {
      return (await recentFailureCount(sortKeyOf(clientKey))) >= policy.limit;
    },
    async recordFailure(clientKey) {
      const key = { pk: PARTITION, sk: sortKeyOf(clientKey) };
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const nowMs = clock.now().getTime();
        const windowEndsAt = nowMs + windowMs;
        const ttl = Math.ceil(windowEndsAt / 1000);
        // 時間内なら、回数を足す（時間の終わりは、変えない）
        const counted = await updateItemIf(db, table, {
          key,
          update: 'ADD #count :one',
          condition: '#windowEndsAt > :now',
          names: { '#count': 'count', '#windowEndsAt': 'windowEndsAt' },
          values: { ':one': 1, ':now': nowMs },
        });
        if (counted) {
          return;
        }
        // 記録がない・時間を過ぎた（古い形の記録を含む）なら、新しい時間を始める。同時に、別の要求が始めていたら、数え直す
        const started = await putItemIf(
          db,
          table,
          { ...key, count: 1, windowEndsAt, ttl },
          {
            expression: 'attribute_not_exists(#windowEndsAt) OR #windowEndsAt <= :now',
            names: { '#windowEndsAt': 'windowEndsAt' },
            values: { ':now': nowMs },
          },
        );
        if (started) {
          return;
        }
      }
      throw new Error('ログインの失敗を記録できませんでした（同時の更新が続きました）');
    },
  };
}
