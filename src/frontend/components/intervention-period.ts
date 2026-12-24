/**
 * 人の介入（SC-16）の、期間の開始日時。集計の API（`GET /interventions/summary`）が使う、最初の区間の開始と同じ規則で求める
 * （一覧の API には、期間の指定が、開始日時の範囲〔`from`〕しかないため）。
 * - 直近 24 時間（1 日）: 現在の時（00 分）の 23 時間前。1 時間ごと
 * - それ以外: 日本時間の今日の 0 時の、（日数 − 1）日前。日ごと
 * ブラウザと API の時計のずれは、考えない（ずれがあれば、区間の端の 1 件が、集計と一覧で食い違いうる）。
 */

import { MS_PER_DAY, MS_PER_HOUR, startOfJstDay } from '@smart-farm/shared/time';

/** 直近 24 時間の、区間の数（1 時間ごと）。 */
const HOURLY_BUCKET_COUNT = 24;

export function interventionPeriodStart(now: Date, days: number): Date {
  if (days === 1) {
    const currentHour = Math.floor(now.getTime() / MS_PER_HOUR) * MS_PER_HOUR;
    return new Date(currentHour - (HOURLY_BUCKET_COUNT - 1) * MS_PER_HOUR);
  }
  return new Date(startOfJstDay(now).getTime() - (days - 1) * MS_PER_DAY);
}
