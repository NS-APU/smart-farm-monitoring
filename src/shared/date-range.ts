/**
 * 期間（開始・終了）の前後関係の規則。API の入力検証と、画面の案内で、同じ判定を使う。
 * 開始・終了の両方があるときだけ検証する（片方だけの指定は、前後関係の問題にしない）。
 */

/** 期間の前後関係の問題: REVERSED = 開始が終了より後／INVALID = 日時として読めない。問題がなければ null。 */
export type DateRangeProblem = 'REVERSED' | 'INVALID';

/** 開始が終了より後のときの、API のメッセージ（画面の案内は、別の文言。画面のメッセージ定義にある）。 */
export const DATE_RANGE_REVERSED_MESSAGE = '期間の開始は、終了以前にしてください。';

/** 日時として読めないときの、API のメッセージ。 */
export const DATE_RANGE_INVALID_MESSAGE = '期間の日時が正しくありません。';

export function checkDateRange(period: {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}): DateRangeProblem | null {
  if (period.from === undefined || period.to === undefined) {
    return null;
  }
  const length = Date.parse(period.to) - Date.parse(period.from);
  if (Number.isNaN(length)) {
    return 'INVALID';
  }
  return length < 0 ? 'REVERSED' : null;
}
