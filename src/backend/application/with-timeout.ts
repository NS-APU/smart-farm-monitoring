/**
 * 外部との通信（ファイルサーバー・農業情報基盤・Web Push）に、タイムアウトを設ける（coding-standards.md「エラーハンドリング」）。
 * 応答しない通信が、取り込み・連携・通知の処理全体（スケジューラ）を止め続けないようにする。
 * 時間の計測には、実際のタイマーを使う（ClockPort の sleep は、テストで待たずに進むため、タイムアウトに使えない）。
 * タイムアウトしたら、`AbortSignal` を中止し、処理（ポートの呼び出し）に、通信の中止を促す。信号を受け取るポートの実装
 * （HTTP のアダプタなど）は、進行中の要求を破棄する。信号を使わない処理は、走り続けるため、結果は、捨てる。
 */

import { namedErrorClass } from './named-error.ts';

/** 指定の時間内に、完了しなかった。 */
export class OperationTimeoutError extends namedErrorClass('OperationTimeoutError') {}

/**
 * 中止の信号で、処理が打ち切られたことを示すエラー（`OperationTimeoutError`）。
 * 信号を受け取るポートの実装が、中止されたときに投げる（`AbortError` などの実行環境のエラーを、外に出さない）。
 */
export function abortedError(description: string): OperationTimeoutError {
  return new OperationTimeoutError(`${description}が、時間切れで中止されました`);
}

/**
 * 処理を実行し、timeoutMs を超えて完了しなければ OperationTimeoutError で失敗させ、処理に渡した信号を中止する。
 * timeoutMs が 0 以下なら、タイムアウトを設けない（信号は、中止されない）。
 */
export function withTimeout<Result>(
  operation: (signal: AbortSignal) => Promise<Result>,
  timeoutMs: number,
  description: string,
): Promise<Result> {
  const controller = new AbortController();
  if (timeoutMs <= 0) {
    return operation(controller.signal);
  }
  return new Promise<Result>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new OperationTimeoutError(
          `${description}が、${String(timeoutMs)}ミリ秒以内に完了しませんでした`,
        ),
      );
      // 結果を捨てたあとも、通信が続かないように、中止を促す
      controller.abort();
    }, timeoutMs);
    // 待機中のタイマーで、プロセスの終了を妨げない
    timer.unref();
    operation(controller.signal).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
