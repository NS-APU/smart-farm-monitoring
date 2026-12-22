/**
 * ジョブの時間の予算（期限）。Lambda の残り時間から、後始末・ログの書き込みの余裕を引いた時刻を、期限として持つ（ADR-0011）。
 * 時刻（エポックのミリ秒）だけを持つ小さな値にして、処理の切り替え前の確認（`isDeadlineReached`）と、
 * 通信の中止の信号の期限（`remainingMs`）の両方に使えるようにする。依存を持たない（IaC・テストから読める）。
 */

export interface Deadline {
  /** 期限の時刻（エポックのミリ秒）。この時刻に達したら、新しい処理に進まない。 */
  readonly atMs: number;
}

/**
 * 残り時間（ミリ秒）から、期限を作る。`marginMs` は、期限のあとの後始末（取り込みログ・実行の記録・ロックの解放）の余裕。
 * 残り時間が余裕より短いときは、作った時点で、期限に達している。
 */
export function createDeadline(nowMs: number, remainingMs: number, marginMs: number): Deadline {
  return { atMs: nowMs + remainingMs - marginMs };
}

/** 期限に達したか。期限がなければ（ローカル・手動の実行・テスト）、達しない。 */
export function isDeadlineReached(deadline: Deadline | undefined, nowMs: number): boolean {
  return deadline !== undefined && nowMs >= deadline.atMs;
}

/** 期限までの残り時間（ミリ秒。0 以上）。期限がなければ undefined（無制限）。 */
export function remainingMs(deadline: Deadline | undefined, nowMs: number): number | undefined {
  return deadline === undefined ? undefined : Math.max(0, deadline.atMs - nowMs);
}
