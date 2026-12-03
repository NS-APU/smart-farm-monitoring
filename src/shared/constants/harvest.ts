/**
 * 日ごとの収穫数（ADR-0028 の D-3・D-4。Issue #607）の定数。
 */

/**
 * 保存する日数の窓（今日を含む。JST の暦日）。今月の分（最大 31 日）と、月初の見込みのための前月の 7 日分で、38 日。固定。
 */
export const HARVEST_DAILY_WINDOW_DAYS = 38;

/**
 * 「現在」だけの評価（手動入力の保存の直後）が、再計算して更新する日数（今日を含む。JST の暦日）。
 * 「現在」の評価が読む観測値の日数（`CURRENT_EVALUATION_READ_DAYS`）以内にする（読んだ範囲に収まる日だけを再計算するため）。
 */
export const HARVEST_CURRENT_UPDATE_DAYS = 7;

/** 日ごとの値の取得元。その日に使える手動の収穫数があれば手動、なければ自動（日の中では混ぜない）。 */
export const DAILY_HARVEST_SOURCES = ['AUTO_IMPORT', 'MANUAL'] as const;
export type DailyHarvestSource = (typeof DAILY_HARVEST_SOURCES)[number];

/** 今月の見込みの、日平均に使う日数（昨日までの直近。月をまたいでもよい。ADR-0028 の D-3）。 */
export const HARVEST_FORECAST_WINDOW_DAYS = 7;

/** 今月の見込みを出すために必要な、日平均に使える日数（記録のある日）の下限。これ未満は、見込みを出さない。 */
export const HARVEST_FORECAST_MIN_DAYS = 3;

/**
 * 「収穫の情報」の「本日」のタイルのミニ棒グラフの日数（今日を含む直近の日数。#619 の論点 5）。
 * ダッシュボードの応答の日ごとの系列（`daily`）は、今月の初日と、この日数の最初の日のうち、早いほうから今日まで。
 */
export const HARVEST_CHART_RECENT_DAYS = 7;

/** 今月の見込みを出せない理由。 */
export const HARVEST_FORECAST_UNAVAILABLE_REASONS = ['INSUFFICIENT_DAYS'] as const;
export type HarvestForecastUnavailableReason =
  (typeof HARVEST_FORECAST_UNAVAILABLE_REASONS)[number];
