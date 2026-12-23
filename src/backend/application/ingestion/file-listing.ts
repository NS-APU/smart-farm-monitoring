/**
 * ファイル一覧の取得と、間隔を広げながらの再試行（NFR-4.4。ADR-0026 の、設備ごとの失敗）。
 * 取り込みの流れ（ingestion-service.ts）から、一覧の取得だけを分けたもの。
 */

import { remainingMs, type Deadline } from '../jobs/deadline.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import {
  FileSourceUnavailableError,
  type FileListFailure,
  type FileMeta,
  type FileSourcePort,
  type FileSourceRunScope,
} from '../ports/file-source-port.ts';
import type { Logger } from '../ports/logger-port.ts';
import { OperationTimeoutError, withTimeout } from '../with-timeout.ts';

/** 外部への通信の時間制限・再試行の設定（定期の取り込みと、手動の実行で、別の値を使う）。 */
export interface IoPolicy {
  readonly ioTimeoutMs: number;
  readonly maxAttempts: number;
  readonly retryBaseDelayMs: number;
}

/**
 * ファイル一覧の取得結果（再試行の回数つき）。`failures` は、再試行しても、一覧を取得できなかった設備のファイル（ADR-0026）。
 * 1 つの設備の接続の失敗は、ほかの設備のファイルを止めない。
 */
export type Listing =
  | {
      readonly ok: true;
      readonly files: readonly FileMeta[];
      readonly failures: readonly FileListFailure[];
      readonly attempts: number;
    }
  | { readonly ok: false; readonly error: unknown; readonly attempts: number };

export interface FileListerDeps {
  readonly fileSource: Pick<FileSourcePort, 'listFiles'>;
  readonly clock: ClockPort;
  readonly logger: Logger;
}

export interface FileLister {
  listFilesWithRetry: (
    sourceId: string,
    paths: readonly string[] | undefined,
    io: IoPolicy,
    deadline?: Deadline,
    scope?: FileSourceRunScope,
  ) => Promise<Listing>;
}

export function createFileLister(deps: FileListerDeps): FileLister {
  const { fileSource, clock, logger } = deps;

  /**
   * 接続・一覧の取得を、間隔を広げながら再試行する（NFR-4.4）。
   * 全体に上限を設ける: 1 回の試行は、通信の上限（`ioTimeoutMs`）・全体の上限（通信の上限 × 試行回数。再試行の待ちを含む）・
   * ジョブの期限までの残りの、いちばん短い時間で打ち切る（打ち切ると、ポートに中止を伝え、進行中の通信を破棄させる）。
   * 上限・期限を使い切ったら、再試行しない。
   */
  async function listFilesWithRetry(
    sourceId: string,
    paths: readonly string[] | undefined,
    io: IoPolicy,
    deadline?: Deadline,
    scope?: FileSourceRunScope,
  ): Promise<Listing> {
    const startedAtMs = clock.now().getTime();
    const totalBudgetMs = io.ioTimeoutMs > 0 ? io.ioTimeoutMs * io.maxAttempts : undefined;
    /** 次の試行に使える時間（ミリ秒）。上限がなければ undefined（無制限）。使い切っていれば 0。 */
    const budgetMs = (): number | undefined => {
      const nowMs = clock.now().getTime();
      const candidates = [
        io.ioTimeoutMs > 0 ? io.ioTimeoutMs : undefined,
        totalBudgetMs === undefined ? undefined : totalBudgetMs - (nowMs - startedAtMs),
        remainingMs(deadline, nowMs),
      ].filter((value): value is number => value !== undefined);
      return candidates.length === 0 ? undefined : Math.max(0, Math.min(...candidates));
    };
    let attemptsMade = 0;
    let lastError: unknown;
    // 設備ごとの失敗は、失敗したファイルのパスだけを再試行する（取得できたファイルは、結果に保つ）
    let files: FileMeta[] = [];
    let pending: readonly string[] | undefined = paths;
    let failures = new Map<string, FileSourceUnavailableError>();
    let listedOnce = false;
    for (let attempt = 1; attempt <= io.maxAttempts; attempt += 1) {
      const attemptBudgetMs = budgetMs();
      if (attemptBudgetMs === 0) {
        // 全体の上限・期限を使い切った: これ以上、試行しない
        lastError ??= new FileSourceUnavailableError('ファイルサーバーが応答しません');
        logger.warn('時間の上限に達したため、ファイルの一覧の取得を打ち切りました', {
          sourceId,
          attempt,
        });
        break;
      }
      attemptsMade = attempt;
      const collected = new Map<string, FileSourceUnavailableError>();
      try {
        const listed = await withTimeout(
          (signal) =>
            fileSource.listFiles(sourceId, {
              ...(pending === undefined ? {} : { paths: pending }),
              onFailure: ({ path, error }) => {
                collected.set(path, error);
              },
              signal,
              ...(scope === undefined ? {} : { scope }),
            }),
          attemptBudgetMs ?? 0,
          'ファイルの一覧の取得',
        );
        // 再試行したパスの結果は、前回の結果を置き換える
        const retried = new Set(pending ?? []);
        files = [...files.filter((file) => !retried.has(file.fileId)), ...listed].sort(
          (left, right) =>
            left.modifiedAt.getTime() - right.modifiedAt.getTime() ||
            left.fileId.localeCompare(right.fileId),
        );
        listedOnce = true;
        failures = collected;
        if (collected.size === 0) {
          return { ok: true, files, failures: [], attempts: attempt };
        }
        pending = [...collected.keys()];
        logger.warn('一部のファイルの一覧を取得できませんでした', {
          sourceId,
          attempt,
          failedCount: collected.size,
        });
      } catch (error) {
        // 応答がない（タイムアウト）場合は、接続できなかったものとして扱い、再試行する
        const failure =
          error instanceof OperationTimeoutError
            ? new FileSourceUnavailableError('ファイルサーバーが応答しません', { cause: error })
            : error;
        if (listedOnce && pending !== undefined && failure instanceof FileSourceUnavailableError) {
          // 一部の設備の再試行が、一覧そのものの失敗になった: 再試行したパスは、失敗のまま
          failures = new Map(pending.map((path) => [path, failure]));
        } else if (listedOnce) {
          // 想定外のエラー（バグなど）は、取得できたファイルがあっても、全体の失敗として伝える
          return { ok: false, error: failure, attempts: attempt };
        } else {
          lastError = failure;
        }
        logger.warn('ファイルの一覧の取得に失敗しました', { sourceId, attempt });
      }
      if (attempt < io.maxAttempts) {
        await clock.sleep(io.retryBaseDelayMs * 2 ** (attempt - 1));
      }
    }
    if (!listedOnce) {
      return { ok: false, error: lastError, attempts: attemptsMade };
    }
    return {
      ok: true,
      files,
      failures: [...failures].map(([path, error]) => ({ path, error })),
      attempts: attemptsMade,
    };
  }

  return { listFilesWithRetry };
}
