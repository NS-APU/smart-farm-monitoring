/**
 * スケジューラ（ジョブ層。architecture.md 3.2）。
 * 本番は EventBridge が Lambda を起動する。ローカルでは、このスケジューラが時計（ClockPort）に基づいて
 * 実行すべきジョブを判定する。`tick()` を手動・テストから呼び出せる（時計を固定・進行して検証できる）。
 * ジョブの失敗は、他のジョブに影響させない（P-3）。
 * 限界: ジョブは、タイムアウトの後も走り続けうる（処理に中止を促すだけで、強制はできない）。ローカルでは、ロックなしで実行するため、
 * まれに、次の周期のジョブと重複しうる（本番の Lambda は、ジョブ側のリース式ロックで排他する）。ローカルでの検証に限った制約。
 */

import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { ClockPort } from '../ports/clock-port.ts';
import { errorLogFields } from '../error-fields.ts';
import type { Logger } from '../ports/logger-port.ts';
import { withTimeout } from '../with-timeout.ts';
import type { JobId, JobRunner } from './job-runner.ts';
import type { SchedulePlan } from './job-schedule.ts';

// 既定の実行間隔は、IaC（EventBridge のスケジュール）と共有するため、job-schedule.ts に置く
export { DEFAULT_SCHEDULE, type SchedulePlan } from './job-schedule.ts';

export interface Scheduler {
  /** 実行すべきジョブ（前回の実行から間隔が過ぎたもの）を実行し、実行したジョブの識別子を返す。 */
  tick(): Promise<JobId[]>;
  /** 各ジョブの「前回の実行」を忘れる（開発用のリセット。次の tick で、全ジョブを実行する）。 */
  reset(): void;
  /** 実時間の間隔で tick を繰り返す（ローカルのサーバー用）。 */
  start(tickIntervalMs: number): void;
  stop(): void;
  /**
   * 進行中の `tick` の完了を、最大 `timeoutMs` ミリ秒まで待つ。完了した（または進行中でない）なら true、上限を超えたら false。
   * 停止処理が、実行中のジョブを待ってからデータを書き出すために使う。待ちは、`stop` ・`tick` の動作を変えない。
   */
  whenIdle(timeoutMs: number): Promise<boolean>;
}

/** 1つのジョブの最大の実行時間（ミリ秒）の既定。超えたら、失敗として記録し、次のジョブへ進む。 */
export const DEFAULT_JOB_TIMEOUT_MS = 10 * 60_000;

export interface SchedulerDeps {
  readonly runner: JobRunner;
  readonly clock: ClockPort;
  readonly plans: readonly SchedulePlan[];
  readonly logger: Logger;
  /**
   * 1つのジョブの最大の実行時間（ミリ秒）。応答しない外部通信などでジョブが終わらなくても、スケジューラ全体
   * （評価・連携・通知の配信）が止まり続けないようにする。省略すると既定（10分）。0 以下なら、設けない。
   */
  readonly jobTimeoutMs?: number;
}

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const jobTimeoutMs = deps.jobTimeoutMs ?? DEFAULT_JOB_TIMEOUT_MS;
  const lastRunAt = new Map<JobId, number>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let ticking = false;
  let current: Promise<unknown> | undefined;

  function tick(): Promise<JobId[]> {
    if (ticking) {
      return Promise.resolve([]);
    }
    ticking = true;
    const running = runDueJobs();
    current = running;
    const clear = (): void => {
      if (current === running) {
        current = undefined;
      }
    };
    running.then(clear, clear);
    return running;
  }

  async function runDueJobs(): Promise<JobId[]> {
    const executed: JobId[] = [];
    try {
      for (const plan of deps.plans) {
        const nowMs = deps.clock.now().getTime();
        const last = lastRunAt.get(plan.jobId);
        if (last !== undefined && nowMs - last < plan.intervalMinutes * MS_PER_MINUTE) {
          continue;
        }
        lastRunAt.set(plan.jobId, nowMs);
        executed.push(plan.jobId);
        try {
          await withTimeout(
            () => deps.runner.run(plan.jobId),
            jobTimeoutMs,
            `ジョブ ${plan.jobId}`,
          );
        } catch (error) {
          deps.logger.error('ジョブの実行に失敗しました', {
            jobId: plan.jobId,
            ...errorLogFields(error),
          });
        }
      }
    } finally {
      ticking = false;
    }
    return executed;
  }

  return {
    tick,
    reset() {
      lastRunAt.clear();
    },
    start(tickIntervalMs) {
      if (timer !== undefined) {
        return;
      }
      timer = setInterval(() => {
        void tick();
      }, tickIntervalMs);
      timer.unref();
    },
    stop() {
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    async whenIdle(timeoutMs) {
      const running = current;
      if (running === undefined) {
        return true;
      }
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<false>((resolve) => {
        timeoutTimer = setTimeout(() => {
          resolve(false);
        }, timeoutMs);
        timeoutTimer.unref();
      });
      try {
        return await Promise.race([
          running.then(
            () => true as const,
            () => true as const,
          ),
          timedOut,
        ]);
      } finally {
        clearTimeout(timeoutTimer);
      }
    },
  };
}
