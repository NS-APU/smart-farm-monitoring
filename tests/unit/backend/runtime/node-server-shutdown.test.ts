import { afterEach, describe, expect, it, vi } from 'vitest';
import { NULL_LOGGER } from '../../../../src/backend/application/ports/logger-port.ts';
import { parseConfig } from '../../../../src/backend/runtime/config.ts';
import {
  closeServer,
  SCHEDULER_DRAIN_TIMEOUT_MS,
  startNodeServer,
} from '../../../../src/backend/runtime/node-server.ts';
import { TEST_USER } from '../../../support/test-constants.ts';

const ENV = {
  APP_MODE: 'test',
  LOG_LEVEL: 'error',
  PORT: '0',
  INITIAL_USER_ID: TEST_USER.userId,
  INITIAL_USER_NAME: TEST_USER.userName,
  INITIAL_USER_PASSWORD: TEST_USER.password,
};

function recordingLogger(warnings: string[]) {
  const logger = {
    ...NULL_LOGGER,
    warn: (message: string) => {
      warnings.push(message);
    },
    child: () => logger,
  };
  return logger;
}

describe('Node サーバーの停止処理', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('進行中のジョブの完了を待ってから、サーバーを止める', async () => {
    const server = await startNodeServer(parseConfig(ENV), { logger: NULL_LOGGER });
    const base = `http://127.0.0.1:${String(server.port)}`;
    let release: () => void = () => undefined;
    // 最初のジョブだけを、止めておく（残りのジョブは、すぐ終わる）
    vi.spyOn(server.container.jobRunner, 'run')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => {
              resolve({} as never);
            };
          }),
      )
      .mockResolvedValue({} as never);
    const tick = server.container.scheduler.tick();

    const closing = server.close();
    let closed = false;
    void closing.then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const duringJob = await fetch(`${base}/health`);
    expect(closed).toBe(false);
    release();
    await tick;
    await closing;

    expect(duringJob.status).toBe(200);
    await expect(fetch(`${base}/health`)).rejects.toThrow();
  });

  it('ジョブが上限を超えても終わらなければ、警告のログを出して、停止を続ける', async () => {
    const warnings: string[] = [];
    const server = await startNodeServer(parseConfig(ENV), { logger: recordingLogger(warnings) });
    vi.spyOn(server.container.jobRunner, 'run').mockImplementation(
      () => new Promise(() => undefined),
    );
    void server.container.scheduler.tick();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const closing = server.close();
    await vi.advanceTimersByTimeAsync(SCHEDULER_DRAIN_TIMEOUT_MS);
    vi.useRealTimers();
    await closing;

    expect(warnings).toContain('進行中のジョブの完了を待たずに、停止します');
  });

  it('ジョブが動いていなければ、警告なしで、すぐ停止する', async () => {
    const warnings: string[] = [];
    const server = await startNodeServer(parseConfig(ENV), { logger: recordingLogger(warnings) });

    await server.close();

    expect(warnings).toEqual([]);
  });
});

describe('サーバーを止める処理（closeServer）', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('close のコールバックが上限内に呼ばれれば、成功する。待機中の接続も閉じる', async () => {
    const closeAllConnections = vi.fn();
    const server = {
      close: (callback?: (error?: Error) => void) => {
        callback?.();
        return server as never;
      },
      closeAllConnections,
    };

    await expect(closeServer(server, 1000)).resolves.toBeUndefined();

    expect(closeAllConnections).toHaveBeenCalledTimes(1);
  });

  it('close の失敗は、そのまま reject する', async () => {
    const server = {
      close: (callback?: (error?: Error) => void) => {
        callback?.(new Error('close failed'));
        return server as never;
      },
    };

    await expect(closeServer(server, 1000)).rejects.toThrow('close failed');
  });

  it('close のコールバックが上限内に呼ばれなければ、reject する', async () => {
    vi.useFakeTimers();
    const server = { close: () => server as never };

    const closing = closeServer(server, 10_000);
    const assertion =
      expect(closing).rejects.toThrow('サーバーの停止が、時間内に終わりませんでした');
    await vi.advanceTimersByTimeAsync(10_000);

    await assertion;
  });
});
