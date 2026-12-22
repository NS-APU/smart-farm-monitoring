/**
 * ジョブの時間の予算（期限）の単体テスト。期限の計算と、「通信の上限 × 試行回数 × 取り込み元の数」が、
 * ジョブ Lambda のタイムアウトに収まる関係を検査する。収まらない場合（ファイルが多い・応答しない設備が多い）は、期限の仕組みで救う。
 */

import { describe, expect, it } from 'vitest';
import {
  createDeadline,
  isDeadlineReached,
  remainingMs,
} from '../../../../src/backend/application/jobs/deadline.ts';
import {
  JOB_DEADLINE_MARGIN_MS,
  JOB_LAMBDA_TIMEOUT_SECONDS,
  JOB_LEASE_MS,
} from '../../../../src/backend/application/jobs/job-schedule.ts';
import { DEFAULT_APP_SETTINGS } from '../../../../src/backend/application/settings.ts';
import { createIngestionSettings } from '../../../../src/backend/application/ingestion/ingestion-settings.ts';
import { createLocalRepositories } from '../../../../src/backend/infrastructure/local/local-repositories.ts';

/** ジョブ Lambda のタイムアウト（ミリ秒）。infra の値（evaluation-stack.test.ts が、テンプレートの Timeout と照合する）と同じ 300 秒。 */
const JOB_LAMBDA_TIMEOUT_MS = 300_000;

/** 1 つの取り込み元の、一覧の取得の最悪の所要時間。再試行の待ちは、試行のたびに 2 倍にする（最後の試行のあとは待たない）。 */
function worstListingMs(policy: {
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

describe('ジョブの期限', () => {
  it('期限は、残り時間から、安全の余裕を引いた時刻。期限の時刻に達したら、達したと判定する', () => {
    const deadline = createDeadline(1_000, 60_000, 10_000);

    expect(deadline).toEqual({ atMs: 51_000 });
    expect(isDeadlineReached(deadline, 50_999)).toBe(false);
    expect(isDeadlineReached(deadline, 51_000)).toBe(true);
  });

  it('期限がなければ（ローカル・手動の実行・テスト）、達しない。残り時間は無制限（undefined）', () => {
    expect(isDeadlineReached(undefined, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(remainingMs(undefined, 0)).toBeUndefined();
  });

  it('期限までの残り時間は、0 以上（期限を過ぎたら 0。通信の中止の信号の期限に使える）', () => {
    const deadline = { atMs: 5_000 };

    expect(remainingMs(deadline, 1_000)).toBe(4_000);
    expect(remainingMs(deadline, 9_000)).toBe(0);
  });

  it('残り時間が余裕より短ければ、作った時点で、期限に達している', () => {
    expect(isDeadlineReached(createDeadline(0, 5_000, 10_000), 0)).toBe(true);
  });
});

describe('ジョブの時間の関係（通信の上限 × 試行回数 × 取り込み元の数 < タイムアウト）', () => {
  it('ジョブ Lambda のタイムアウトは 300 秒。ロックの期限は、タイムアウトより長い', () => {
    expect(JOB_LAMBDA_TIMEOUT_SECONDS * 1000).toBe(JOB_LAMBDA_TIMEOUT_MS);
    expect(JOB_LEASE_MS).toBeGreaterThan(JOB_LAMBDA_TIMEOUT_MS);
  });

  it('既定の取り込み元のすべてが、一覧の取得で、最悪の時間（上限 × 試行回数 + 再試行の待ち）を使っても、期限（タイムアウト - 余裕）に収まる', async () => {
    const sources = await createIngestionSettings(
      createLocalRepositories().repositories.settings,
    ).listSources();
    const sourceCount = sources.length;

    const worst = worstListingMs(DEFAULT_APP_SETTINGS.ingestion) * sourceCount;

    expect(sourceCount).toBeGreaterThan(0);
    expect(worst).toBeLessThan(JOB_LAMBDA_TIMEOUT_MS - JOB_DEADLINE_MARGIN_MS);
  });

  it('ファイルの読み取り（1 回の上限 30 秒）まで含めると、取り込み元の数・ファイルの数しだいで、タイムアウトを超えうる。その場合は、期限が救う（余裕は、タイムアウトより十分短い）', () => {
    const readLimitMs = DEFAULT_APP_SETTINGS.ingestion.ioTimeoutMs;
    const filesToExceed = Math.ceil(JOB_LAMBDA_TIMEOUT_MS / readLimitMs);

    // 読み取りが応答しないファイルが、上限の数だけあれば、期限なしでは、タイムアウトに届く
    expect(filesToExceed * readLimitMs).toBeGreaterThanOrEqual(JOB_LAMBDA_TIMEOUT_MS);
    // 期限の余裕が、タイムアウトを食いつぶさない（期限が、実行の開始より前にならない）
    expect(JOB_DEADLINE_MARGIN_MS).toBeGreaterThan(0);
    expect(JOB_DEADLINE_MARGIN_MS).toBeLessThan(JOB_LAMBDA_TIMEOUT_MS / 10);
  });
});
