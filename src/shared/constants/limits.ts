/** 入力の上限・許容値（手動入力の検証と、取り込みの品質判定で共有する）。 */

import { PERIOD_DAYS_OPTIONS } from './status.ts';

/** 備考の上限（文字数）。 */
export const MAX_NOTE_LENGTH = 2000;
/**
 * リクエストの入力の上限（API の入口でだけ検査する。保存・応答用のスキーマは、保存済みのデータを読めなくしないため、緩いまま）。
 * 手動入力の項目数: 手動入力できる項目は、カテゴリごとに最大 18 件。余裕を見て 50 件。
 */
export const MAX_MANUAL_ENTRY_ITEMS = 50;
/** 手動入力の項目の識別子の長さ（文字数）。 */
export const MAX_ITEM_KEY_LENGTH = 100;
/** 一覧のカーソルの長さ（文字数）。キー型のカーソル（最長の観測値の 4 要素）が、収まる長さ。 */
export const MAX_CURSOR_LENGTH = 1000;
/** 通知 1 件あたりのメモの件数（追記の目安の上限。同時の追記で、数件超えうる）。 */
export const MAX_NOTIFICATION_MEMOS = 200;
/**
 * 介入記録の作業人数の上限（人）。現実に超えない見込みの値（仮定）。誤入力（桁違いなど）で、人時の集計をゆがめないための上限。
 * 見直しの条件: 運用で、足りなくなったとき。
 */
export const MAX_INTERVENTION_WORKER_COUNT = 100;
/** ロール ID の長さ（文字数）。 */
export const MAX_ROLE_ID_LENGTH = 100;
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
