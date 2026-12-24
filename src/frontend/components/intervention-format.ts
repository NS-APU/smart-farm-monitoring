/**
 * 人の介入（SC-16）の、集計の値の表示。API は、平均・人時を丸めずに返すため、表示側で丸める。
 * - 時間（分）: 分単位に四捨五入し、「1 時間 30 分」「45 分」の形にする（日の単位は使わない。合計が長くなっても、時間と分で示す）。0 は「0 分」
 * - 人時: 小数 1 桁に四捨五入し、末尾の 0 は省く（「3 人時」「3.3 人時」）
 * - 値がない（対象 0 件の平均。null）は、「—」
 */

import { MINUTES_PER_HOUR } from '@smart-farm/shared/time';
import { MESSAGES } from '../i18n/messages.ts';

const WORKER_HOURS_DIGITS = 1;

/** 時間（分）を、分単位に丸めて「1 時間 30 分」の形にする。負の値は 0 にする。 */
export function formatMinutes(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const hours = Math.floor(rounded / MINUTES_PER_HOUR);
  const rest = rounded % MINUTES_PER_HOUR;
  if (hours === 0) {
    return MESSAGES.common.elapsedMinutes(rest);
  }
  return rest === 0
    ? MESSAGES.common.elapsedHours(hours)
    : MESSAGES.common.elapsedHoursMinutes(hours, rest);
}

/** 平均の時間（分）。対象がなく、値がない（null）ときは「—」。 */
export function formatAverageMinutes(minutes: number | null): string {
  return minutes === null ? MESSAGES.common.missingValue : formatMinutes(minutes);
}

/** 人時（時間）を、「3 人時」「3.3 人時」の形にする（小数 1 桁）。 */
export function formatWorkerHours(hours: number): string {
  return MESSAGES.interventions.workerHoursValue(
    String(Number(Math.max(0, hours).toFixed(WORKER_HOURS_DIGITS))),
  );
}

/** 回数を「12 回」の形にする。 */
export function formatInterventionCount(count: number): string {
  return MESSAGES.interventions.countValue(count);
}
