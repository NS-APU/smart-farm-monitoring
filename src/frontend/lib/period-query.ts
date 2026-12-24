/** 期間の選択を、URL のクエリから読む（フックと画面が、共通で使う）。 */

import { PERIOD_DAYS_OPTIONS, type PeriodDays } from '@smart-farm/shared/constants/status';

/** URL のクエリから、選んだ期間だけを読む（不正な値・指定なしは undefined）。 */
export function readPeriodQuery(search: URLSearchParams): PeriodDays | undefined {
  return PERIOD_DAYS_OPTIONS.find((days) => days === Number(search.get('periodDays')));
}
