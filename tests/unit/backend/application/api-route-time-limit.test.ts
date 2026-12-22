/**
 * API の経路（手動の取り込み実行・連携の接続テスト）の時間制限の単体テスト。
 * API の Lambda の上限（29 秒）と、画面の待ち時間の上限（20 秒）より短く収まるよう、
 * 「1 回の通信のタイムアウト × 試行回数 + 再試行の待ち」を検査する。ジョブの経路の設定は、別に持つ。
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../../../../src/backend/application/settings.ts';

/** API の Lambda の上限（ミリ秒。infra の API の Lambda の timeout と同じ 29 秒）。 */
const API_LAMBDA_LIMIT_MS = 29_000;
/** 画面（API クライアント）の待ち時間の上限（ミリ秒。20 秒）。 */
const FRONTEND_REQUEST_LIMIT_MS = 20_000;

/** 再試行の待ちは、試行のたびに 2 倍にする（最後の試行のあとは待たない）。 */
function worstCaseMs(policy: {
  readonly ioTimeoutMs: number;
  readonly maxAttempts: number;
  readonly retryBaseDelayMs: number;
}): number {
  let total = policy.ioTimeoutMs * policy.maxAttempts;
  for (let attempt = 1; attempt < policy.maxAttempts; attempt += 1) {
    total += policy.retryBaseDelayMs * 2 ** (attempt - 1);
  }
  return total;
}

describe('API の経路の時間制限', () => {
  it('手動の取り込み実行の一覧の取得は、最悪でも、画面の上限（20 秒）より短く、Lambda の上限（29 秒）に収まる', () => {
    const worst = worstCaseMs(DEFAULT_APP_SETTINGS.ingestion.manualRun);

    expect(worst).toBeLessThan(FRONTEND_REQUEST_LIMIT_MS);
    expect(worst).toBeLessThan(API_LAMBDA_LIMIT_MS);
  });

  it('連携の接続テストの通信のタイムアウトは、画面の上限（20 秒）より短い', () => {
    expect(DEFAULT_APP_SETTINGS.federation.testTimeoutMs).toBeLessThan(FRONTEND_REQUEST_LIMIT_MS);
    expect(DEFAULT_APP_SETTINGS.federation.testTimeoutMs).toBeLessThan(API_LAMBDA_LIMIT_MS);
  });

  it('ジョブの経路の設定（30 秒・3 回・待ち 1 秒の基準）は、API の経路と別に、変えずに持つ', () => {
    expect(DEFAULT_APP_SETTINGS.ingestion).toMatchObject({
      ioTimeoutMs: 30_000,
      maxAttempts: 3,
      retryBaseDelayMs: 1000,
    });
  });
});
