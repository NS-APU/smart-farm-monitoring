/** 入力の上限・許容値（手動入力の検証と、取り込みの品質判定で共有する）。 */

import { PERIOD_DAYS_OPTIONS } from './status.ts';

/** 備考の上限（文字数）。 */
export const MAX_NOTE_LENGTH = 2000;
/** 取り込みの失敗の通知に持たせる、失敗した設備の数の上限（超えた分は、件数だけを持つ）。 */
export const MAX_NOTIFICATION_FAILED_EQUIPMENT = 50;
/**
 * 計測日時が未来側に許される余裕（時計のずれの許容。分）。
 * 手動入力は固定。取り込みは設定で変えられる（既定はこの値）。
 */
export const FUTURE_TOLERANCE_MINUTES = 5;
/**
 * 手動入力の計測日時が、現在からこの日数より前なら、古い日時（確認のうえで保存する）。評価の期間の最大値と同じ
 * （これより前の日時は、どの期間の評価にも入らず、ダッシュボードや観点の詳細に反映されない）。
 */
export const OLD_OBSERVED_AT_DAYS = Math.max(...PERIOD_DAYS_OPTIONS);
