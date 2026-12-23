/**
 * ファイル一覧の取得と再試行（createFileLister）の単体テスト。
 * 間隔を広げた再試行・設備ごとの失敗の再試行・上限と期限による打ち切り・想定外のエラーの扱いを確認する。
 */

import { describe, expect, it, vi } from 'vitest';
import {
  createFileLister,
  type IoPolicy,
} from '../../../../src/backend/application/ingestion/ingestion-service.ts';
import {
  FileSourceUnavailableError,
  type FileMeta,
  type ListFilesOptions,
} from '../../../../src/backend/application/ports/file-source-port.ts';
import type { Logger } from '../../../../src/backend/application/ports/logger-port.ts';

const NOW = new Date('2026-01-01T12:00:00.000Z');
const IO: IoPolicy = { ioTimeoutMs: 0, maxAttempts: 3, retryBaseDelayMs: 100 };

function fileOf(fileId: string, minutesAgo = 0): FileMeta {
  return {
    fileId,
    name: fileId,
    modifiedAt: new Date(NOW.getTime() - minutesAgo * 60_000),
    sizeBytes: 10,
  };
}

type ListStep = (options: ListFilesOptions | undefined) => Promise<FileMeta[]> | FileMeta[];

/** 1 回目・2 回目…の応答を順に返す（足りなければ最後の応答を繰り返す）。待ち（sleep）は、時計を進めるだけ。 */
function setup(steps: ListStep[]) {
  const calls: (ListFilesOptions | undefined)[] = [];
  const sleeps: number[] = [];
  let nowMs = NOW.getTime();
  const listFiles = vi.fn(async (_sourceId: string, options?: ListFilesOptions) => {
    calls.push(options);
    const step = steps[calls.length - 1] ?? steps[steps.length - 1];
    return (await step?.(options)) ?? [];
  });
  const warn = vi.fn();
  const lister = createFileLister({
    fileSource: { listFiles },
    clock: {
      now: () => new Date(nowMs),
      sleep: (ms) => {
        sleeps.push(ms);
        nowMs += ms;
        return Promise.resolve();
      },
    },
    logger: { warn } as unknown as Logger,
  });
  return { lister, calls, sleeps, warn };
}

const unavailable: ListStep = () => {
  throw new FileSourceUnavailableError('接続できません');
};

/** パス `/b` だけが失敗し、`/a` は取得できる応答。 */
const partialFailure: ListStep = (options) => {
  options?.onFailure?.({ path: '/b', error: new FileSourceUnavailableError('停止') });
  return [fileOf('/a', 2)];
};

describe('createFileLister: listFilesWithRetry', () => {
  it('取得できたら、更新日時の古い順（同じなら ID の順）に並べて、再試行しない', async () => {
    const { lister, calls, sleeps } = setup([
      () => [fileOf('b', 1), fileOf('c', 5), fileOf('a', 1)],
    ]);
    const listing = await lister.listFilesWithRetry('robot', undefined, IO);
    expect(listing).toEqual({
      ok: true,
      files: [fileOf('c', 5), fileOf('a', 1), fileOf('b', 1)],
      failures: [],
      attempts: 1,
    });
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it('接続できないときは、間隔を倍にしながら再試行し、取得できたら成功にする', async () => {
    const { lister, sleeps } = setup([unavailable, unavailable, () => [fileOf('a')]]);
    const listing = await lister.listFilesWithRetry('robot', undefined, IO);
    expect(listing).toMatchObject({ ok: true, attempts: 3 });
    expect(sleeps).toEqual([100, 200]);
  });

  it('試行の回数を使い切っても取得できなければ、失敗（最後のエラーと試行回数）にする', async () => {
    const { lister, sleeps } = setup([unavailable]);
    const listing = await lister.listFilesWithRetry('robot', undefined, IO);
    expect(listing).toMatchObject({ ok: false, attempts: 3 });
    expect(listing.ok ? undefined : listing.error).toBeInstanceOf(FileSourceUnavailableError);
    expect(sleeps).toEqual([100, 200]);
  });

  it('一部の設備のパスだけ失敗したときは、失敗したパスだけを再試行し、前の結果に足す', async () => {
    const { lister, calls } = setup([partialFailure, () => [fileOf('/b', 1)]]);
    const listing = await lister.listFilesWithRetry('robot', ['/a', '/b'], IO);
    expect(calls.map((options) => options?.paths)).toEqual([['/a', '/b'], ['/b']]);
    expect(listing).toMatchObject({
      ok: true,
      files: [fileOf('/a', 2), fileOf('/b', 1)],
      failures: [],
      attempts: 2,
    });
  });

  it('再試行しても失敗が続く設備は、失敗として返す（取得できたファイルは残す）', async () => {
    const { lister } = setup([
      partialFailure,
      (options) => {
        options?.onFailure?.({ path: '/b', error: new FileSourceUnavailableError('停止') });
        return [];
      },
    ]);
    const listing = await lister.listFilesWithRetry('robot', ['/a', '/b'], {
      ...IO,
      maxAttempts: 2,
    });
    expect(listing).toMatchObject({ ok: true, attempts: 2 });
    expect(listing.ok && listing.files.map((file) => file.fileId)).toEqual(['/a']);
    expect(listing.ok && listing.failures.map((failure) => failure.path)).toEqual(['/b']);
  });

  it('一部の設備の再試行が、一覧そのものの失敗になったときは、再試行したパスを失敗のままにする', async () => {
    const { lister } = setup([partialFailure, unavailable]);
    const listing = await lister.listFilesWithRetry('robot', ['/a', '/b'], IO);
    expect(listing.ok && listing.failures.map((failure) => failure.path)).toEqual(['/b']);
    expect(listing.ok && listing.files.map((file) => file.fileId)).toEqual(['/a']);
  });

  it('取得できたあとの想定外のエラー（接続の失敗以外）は、全体の失敗として伝える', async () => {
    const { lister } = setup([
      partialFailure,
      () => {
        throw new TypeError('想定外');
      },
    ]);
    const listing = await lister.listFilesWithRetry('robot', ['/a', '/b'], IO);
    expect(listing).toMatchObject({ ok: false, attempts: 2 });
    expect(listing.ok ? undefined : listing.error).toBeInstanceOf(TypeError);
  });

  it('期限に達していれば、一度も試行せずに、失敗（接続できない）にする', async () => {
    const { lister, calls, warn } = setup([() => [fileOf('a')]]);
    const listing = await lister.listFilesWithRetry('robot', undefined, IO, {
      atMs: NOW.getTime(),
    });
    expect(calls).toHaveLength(0);
    expect(listing).toMatchObject({ ok: false, attempts: 0 });
    expect(listing.ok ? undefined : listing.error).toBeInstanceOf(FileSourceUnavailableError);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('期限が再試行の待ちの途中に来たら、そこで再試行をやめる', async () => {
    const { lister, calls } = setup([unavailable]);
    const listing = await lister.listFilesWithRetry('robot', undefined, IO, {
      atMs: NOW.getTime() + 150,
    });
    // 1 回目の失敗 → 100 ミリ秒待つ → 2 回目の失敗 → 200 ミリ秒待つ（期限を過ぎる）→ 打ち切り
    expect(calls).toHaveLength(2);
    expect(listing).toMatchObject({ ok: false, attempts: 2 });
  });

  it('通信の上限（ioTimeoutMs）を超えて応答がなければ、接続できなかったものとして扱う', async () => {
    vi.useFakeTimers();
    try {
      const { lister, calls } = setup([() => new Promise<FileMeta[]>(() => undefined)]);
      const pending = lister.listFilesWithRetry('robot', undefined, {
        ioTimeoutMs: 50,
        maxAttempts: 1,
        retryBaseDelayMs: 0,
      });
      await vi.advanceTimersByTimeAsync(60);
      const listing = await pending;
      expect(calls).toHaveLength(1);
      expect(listing).toMatchObject({ ok: false, attempts: 1 });
      expect(listing.ok ? undefined : listing.error).toBeInstanceOf(FileSourceUnavailableError);
    } finally {
      vi.useRealTimers();
    }
  });
});
