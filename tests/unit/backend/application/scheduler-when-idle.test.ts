import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JobResult } from '../../../../src/backend/application/jobs/job-runner.ts';
import { createScheduler } from '../../../../src/backend/application/jobs/scheduler.ts';
import { NULL_LOGGER } from '../../../../src/backend/application/ports/logger-port.ts';
import { createControllableClock } from '../../../../src/backend/infrastructure/local/clocks.ts';
import { TEST_NOW } from '../../../support/test-constants.ts';

const JOB_OK = { jobId: 'JB-04', summary: {} } as unknown as JobResult;

/** 完了を、テストから制御できるジョブ。 */
function deferredRunner() {
  let release: () => void = () => undefined;
  const run = vi.fn(
    () =>
      new Promise<JobResult>((resolve) => {
        release = () => {
          resolve(JOB_OK);
        };
      }),
  );
  return { run, release: () => release() };
}

function setup(run: () => Promise<JobResult>) {
  return createScheduler({
    runner: { run },
    clock: createControllableClock(TEST_NOW),
    plans: [{ jobId: 'JB-04', intervalMinutes: 1 }],
    logger: NULL_LOGGER,
  });
}

describe('スケジューラの whenIdle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('進行中の tick がなければ、すぐ true を返す', async () => {
    const scheduler = setup(() => Promise.resolve(JOB_OK));

    await expect(scheduler.whenIdle(1000)).resolves.toBe(true);
  });

  it('進行中の tick が上限内に完了したら、完了を待って true を返す', async () => {
    const runner = deferredRunner();
    const scheduler = setup(runner.run);
    const tick = scheduler.tick();
    let idle: boolean | undefined;
    const waiting = scheduler.whenIdle(60_000).then((value) => {
      idle = value;
    });

    await Promise.resolve();
    expect(idle).toBeUndefined();
    runner.release();
    await tick;
    await waiting;

    expect(idle).toBe(true);
  });

  it('進行中の tick が上限を超えても完了しなければ、false を返す', async () => {
    vi.useFakeTimers();
    const runner = deferredRunner();
    const scheduler = setup(runner.run);
    void scheduler.tick();
    const waiting = scheduler.whenIdle(5000);

    await vi.advanceTimersByTimeAsync(5000);

    await expect(waiting).resolves.toBe(false);
    runner.release();
  });

  it('待っても、stop と tick の動作は変わらない（停止後も tick を呼べる）', async () => {
    const run = vi.fn().mockResolvedValue(JOB_OK);
    const scheduler = setup(run);

    scheduler.stop();
    await scheduler.whenIdle(1000);
    const executed = await scheduler.tick();

    expect(executed).toEqual(['JB-04']);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
