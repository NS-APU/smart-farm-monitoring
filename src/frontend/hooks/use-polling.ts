/**
 * 定期的に取得し直すフック。画面の更新は約10秒間隔で、タブが表示されているときだけ行う
 * （FR-6.7、coding-standards.md「フロントエンド」）。タブが非表示から表示に戻ったときは、次の間隔を待たず、すぐに取得し直す。
 * 第 2 引数のオプションで、間隔（intervalMs）と有効・無効（enabled）を指定する。
 * enabled を false にすると、取得しない（最初の取得・reload・定期・タブへ戻ったときのいずれも）。isLoading は false、data は undefined になる。
 * 有効に戻すと、前のデータを見せず、読み込み中から取得し直す。取得を要しない条件（権限がない・入力が足りない）は、取得関数の中ではなく、これで表す。
 * 間隔に null を指定すると、自動の再取得（定期・タブへ戻ったとき）をしない。最初の取得と、reload（手動の更新）だけで取得する
 * （読み取りの量が大きい画面で、読み取りを増やさないため。変更履歴の、対象を絞った表示）。
 * 間隔が null のとき、refetchOnVisible を true にすると、定期の取得はせず、タブが非表示から表示に戻ったときだけ、取得し直す
 * （編集中の入力を更新で壊さないが、サーバー側の変更は、戻ったときに検知したい画面。判断基準の編集）。このとき、失敗が続いても、
 * 戻ったときは常に取得する（間隔を延ばさない）。重なり・応答の順序・中止・リスナーの解除は、数値の間隔と同じ。
 * 数値の間隔のときは、もともとタブへ戻ったときに取得するため、refetchOnVisible は無視する。
 * 取得が連続して失敗したら、次の取得までの間隔を延ばす（10 → 20 → 40 → 60 秒。上限 60 秒）。成功すれば、通常の間隔に戻る。
 * エラーにする規則（連続 3 回の失敗）は、間隔によらない。
 * 応答を待っている要求があるあいだは、定期・タブへ戻ったときの取得を行わない（要求を重ねない）。
 * 要求ごとの連番で、最新でない要求の応答は捨てる（応答の順序が入れ替わっても、古い値に戻らない）。
 * 取得関数には AbortSignal を渡す（使わない取得関数は、引数なしでよい）。取得関数が変わったとき・手動の更新（reload）で取得し直すとき・
 * 画面を離れたとき（アンマウント）に、進行中の要求を中止する。中止された要求の失敗は、画面に出さない。
 * 取得関数（fetcher）が変わったら、読み込み中の状態に戻して、取得し直す。
 * 取得済みのデータがあるときの、更新の一時的な失敗（モバイル回線の切断など）では、データを保持し、
 * 失敗は refreshError で伝える（画面の表示を消さない）。連続して失敗が続いたら、データを破棄してエラーにする。
 */

import { useCallback, useEffect, useState } from 'react';

export const POLLING_INTERVAL_MS = 10_000;
/** データを保持したまま、更新の失敗を許す連続の回数。これに達したら、エラーにする。 */
export const MAX_CONSECUTIVE_REFRESH_FAILURES = 3;

/** 失敗が続いたときの、間隔の上限（ミリ秒）。通常の間隔がこれより長ければ、通常の間隔のまま。 */
export const MAX_BACKOFF_INTERVAL_MS = 60_000;

/** 取得の間隔。連続失敗の回数ごとに倍にし（10 → 20 → 40 → 60 秒）、上限で止める。成功（0 回）で通常の間隔に戻る。 */
function nextDelayMs(intervalMs: number, failureStreak: number): number {
  return Math.min(intervalMs * 2 ** failureStreak, Math.max(intervalMs, MAX_BACKOFF_INTERVAL_MS));
}

export interface PollingState<Data> {
  readonly data: Data | undefined;
  /** データがない状態での取得の失敗（データを保持している間は undefined）。 */
  readonly error: Error | undefined;
  /** データを保持したまま、直近の更新が失敗している場合の原因。成功すれば undefined。 */
  readonly refreshError: Error | undefined;
  /** 取得関数が変わってから、最初の結果が得られるまで true。 */
  readonly isLoading: boolean;
  /** すぐに取得し直す。 */
  readonly reload: () => void;
  /** 取得（成功・失敗）が完了した回数。手動の更新の完了を知るために使う。 */
  readonly version: number;
}

interface Result<Data> {
  readonly fetcher: unknown;
  readonly data?: Data;
  readonly error?: Error;
  readonly refreshError?: Error;
  /** データを保持したままの、連続した更新の失敗の回数。 */
  readonly failures: number;
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

/** 取得に失敗したときの、次の状態。データを保持できる間は保持する。 */
function afterFailure<Data>(
  previous: Result<Data> | undefined,
  fetcher: unknown,
  error: Error,
): Result<Data> {
  if (
    previous !== undefined &&
    previous.fetcher === fetcher &&
    previous.data !== undefined &&
    previous.failures + 1 < MAX_CONSECUTIVE_REFRESH_FAILURES
  ) {
    return { fetcher, data: previous.data, refreshError: error, failures: previous.failures + 1 };
  }
  return { fetcher, error, failures: 0 };
}

export interface PollingOptions {
  /** 取得の間隔（ミリ秒）。null は、自動の再取得をしない。省略は、約 10 秒。 */
  readonly intervalMs?: number | null;
  /** false なら、取得しない。省略は、有効。 */
  readonly enabled?: boolean;
  /**
   * intervalMs が null のとき、true なら、タブが表示に戻ったときだけ取得し直す（定期の取得はしない）。省略は false。
   * 数値の intervalMs のときは無視する（タブへ戻ったときの取得は、常に行う）。
   */
  readonly refetchOnVisible?: boolean;
}

export function usePolling<Data>(
  fetcher: (signal: AbortSignal) => Promise<Data>,
  options: PollingOptions = {},
): PollingState<Data> {
  const { intervalMs = POLLING_INTERVAL_MS, enabled = true, refetchOnVisible = false } = options;
  const [result, setResult] = useState<Result<Data> | undefined>(undefined);
  const [reloadCount, setReloadCount] = useState(0);
  const [version, setVersion] = useState(0);
  // 有効・無効が切り替わったら、取得済みのデータを捨てる（無効の間はデータを持たず、有効に戻したとき、古い値を見せない）
  const [previousEnabled, setPreviousEnabled] = useState(enabled);
  if (previousEnabled !== enabled) {
    setPreviousEnabled(enabled);
    setResult(undefined);
  }

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let cancelled = false;
    /** 発行した要求の連番。最新より古い要求の応答は捨てる。 */
    let issued = 0;
    /** 応答を待っている要求があるか。あれば、定期・タブへ戻ったときの取得は、重ねて発行しない。 */
    let inFlight = false;
    /** 連続して失敗した回数（間隔を延ばすため。データを破棄する判断の failures とは別）。成功で 0 に戻る。 */
    let failureStreak = 0;
    /** 進行中の要求を中止するためのコントローラー。画面を離れたとき（取得関数の変更・手動の更新を含む）に中止する。 */
    const controller = new AbortController();
    /** 定期の取得を、あと何回飛ばすか（失敗が続いたときに、間隔を延ばす分）。 */
    let ticksToSkip = 0;
    const updateSkip = (): void => {
      ticksToSkip =
        intervalMs === null
          ? 0
          : Math.max(0, Math.round(nextDelayMs(intervalMs, failureStreak) / intervalMs) - 1);
    };
    const load = (): void => {
      if (inFlight) {
        return;
      }
      inFlight = true;
      issued += 1;
      const sequence = issued;
      const isCurrent = (): boolean => !cancelled && sequence === issued;
      fetcher(controller.signal).then(
        (data) => {
          inFlight = false;
          if (isCurrent()) {
            failureStreak = 0;
            setResult({ fetcher, data, failures: 0 });
            setVersion((count) => count + 1);
            updateSkip();
          }
        },
        (error: unknown) => {
          inFlight = false;
          if (isCurrent()) {
            failureStreak += 1;
            setResult((previous) => afterFailure(previous, fetcher, toError(error)));
            setVersion((count) => count + 1);
            updateSkip();
          }
        },
      );
    };
    load();
    // 別のタブから戻ったときに、古い内容を見せ続けないよう、すぐに取得し直す（延びた間隔も待たない）
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        load();
      }
    };
    if (intervalMs === null) {
      // 定期の取得はしない。refetchOnVisible のときだけ、タブへ戻ったときに取得する（ticksToSkip は 0 のままで、失敗が続いても常に取得する）
      if (refetchOnVisible) {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      return () => {
        cancelled = true;
        controller.abort();
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      if (ticksToSkip > 0) {
        ticksToSkip -= 1;
        return;
      }
      load();
    }, intervalMs);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetcher, intervalMs, enabled, refetchOnVisible, reloadCount]);

  const reload = useCallback(() => {
    setReloadCount((count) => count + 1);
  }, []);

  const current = enabled && result?.fetcher === fetcher ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    refreshError: current?.refreshError,
    isLoading: enabled && current === undefined,
    reload,
    version,
  };
}
