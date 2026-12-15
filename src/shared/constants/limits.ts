/** 入力の上限・許容値（手動入力の検証と、取り込みの品質判定で共有する）。 */

/** 備考の上限（文字数）。 */
export const MAX_NOTE_LENGTH = 2000;
/** 取り込みの失敗の通知に持たせる、失敗した設備の数の上限（超えた分は、件数だけを持つ）。 */
export const MAX_NOTIFICATION_FAILED_EQUIPMENT = 50;
/** 計測日時が未来側に許される余裕（時計のずれの許容。分）。 */
export const FUTURE_TOLERANCE_MINUTES = 5;
