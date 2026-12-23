/** 日ごとの収穫数（ロボットごと）の保存の形のスキーマ。ADR-0028 の D-4、data-model.md の AP-13。 */

import { z } from 'zod';
import {
  DAILY_HARVEST_SOURCES,
  HARVEST_DAILY_WINDOW_DAYS,
  HARVEST_FORECAST_UNAVAILABLE_REASONS,
} from '../constants/harvest.ts';
import { EquipmentIdSchema, IsoDateTimeSchema, tolerantEnum } from './common.ts';

/** 1 日分。日付は JST の暦日（YYYY-MM-DD）。記録のない日は、持たない（収穫数 0 の日とは区別する）。 */
export const DailyHarvestDaySchema = z.object({
  date: z.iso.date(),
  count: z.number().int().nonnegative(),
  source: z.enum(DAILY_HARVEST_SOURCES),
});
export type DailyHarvestDay = z.infer<typeof DailyHarvestDaySchema>;

/** ロボット 1 台分（Main テーブルの 1 項目）。日は、日付の昇順で、同じ日を重ねて持たない。 */
export const DailyHarvestRecordSchema = z.object({
  equipmentId: EquipmentIdSchema,
  days: z
    .array(DailyHarvestDaySchema)
    .max(HARVEST_DAILY_WINDOW_DAYS)
    .refine(
      (days) => days.every((day, index) => index === 0 || (days[index - 1]?.date ?? '') < day.date),
      { error: '日は、日付の昇順で、重ねずに指定してください。' },
    ),
  /** 保存した評価の日時。新しい日時が勝つ（条件つきの書き込み）。 */
  updatedAt: IsoDateTimeSchema,
});
export type DailyHarvestRecord = z.infer<typeof DailyHarvestRecordSchema>;

/**
 * 日ごとの系列の 1 日分（ミニ棒グラフ）。ハウスの合計（その日に記録のあるロボットの合計）。
 * 本日・今月と同じ集計で、日ごとに手動入力を優先した値（ロボットごとの日ごとの値。ADR-0028 の D-4）の合計。
 */
export const HarvestDailyPointSchema = z.object({
  /** JST の暦日（YYYY-MM-DD）。 */
  date: z.iso.date(),
  /** その日の収穫数の合計。その日に記録のあるロボットが 1 台もなければ null（欠け。0 とは区別する）。 */
  count: z.number().int().nonnegative().nullable(),
  /** その日の値に、手動入力が含まれるか（1 台でも、その日の取得元が手動）。 */
  isManual: z.boolean(),
});
export type HarvestDailyPoint = z.infer<typeof HarvestDailyPointSchema>;

/** 今月の見込み（直近 7 日〔昨日まで〕の日平均が続いた場合）。 */
export const HarvestForecastSchema = z.object({
  /** 今月の見込みの収穫数（四捨五入。今月の実績より小さいときは、実績）。 */
  monthCount: z.number().int().nonnegative(),
  /** 日平均（ハウスの日ごとの合計の平均。記録のある日だけ）。 */
  dailyAverage: z.number().nonnegative(),
  /** 日平均に使った日数（記録のある日）。 */
  basisDays: z.number().int().positive(),
});
export type HarvestForecast = z.infer<typeof HarvestForecastSchema>;

/**
 * ダッシュボードの「収穫の情報」（ADR-0028 の D-3）。選んだハウス（ロボットを選んだときは、そのロボット）の、
 * 配下のロボットの日ごとの収穫数から求める。記録がないときは null（0 では代用しない）。注記の文章は、画面の辞書で組み立てる。
 */
export const HarvestInfoSchema = z.object({
  /** 今日（JST の暦日。YYYY-MM-DD）。 */
  date: z.iso.date(),
  /** 本日の収穫数（今日の記録があるロボットの合計）。記録のあるロボットが 1 台もなければ null。 */
  todayCount: z.number().int().nonnegative().nullable(),
  /** 本日の値に、手動入力の日が含まれるか（1 台でも、今日の取得元が手動）。 */
  todayIsManual: z.boolean(),
  /** 今月の収穫数（今日を含む。月の記録がある日の合計）。月の記録が 1 件もなければ null。 */
  monthCount: z.number().int().nonnegative().nullable(),
  /** 今月のうち、手動入力の値を含む日（昇順。YYYY-MM-DD）。 */
  manualDates: z.array(z.iso.date()),
  forecast: HarvestForecastSchema.nullable(),
  /** 見込みを出せない理由。出せているときは null。画面の知らない理由は UNKNOWN（応答専用。版ずれへの耐性）。 */
  forecastUnavailable: tolerantEnum(HARVEST_FORECAST_UNAVAILABLE_REASONS).nullable(),
  /**
   * 日ごとの系列（日付の昇順）。今月の初日と、今日から 6 日前（直近 7 日）の早いほうから、今日まで。最大 31 件。
   * 範囲に記録が 1 日もなければ空。以前の応答（持たない）も、空として読む（画面は、棒グラフを出さない）。
   */
  daily: z.array(HarvestDailyPointSchema).default([]),
  /** 対象のロボットの台数。 */
  robotCount: z.number().int().nonnegative(),
  /** データが古い、または記録がないロボットの台数（少なく出ている可能性がある台数）。 */
  unavailableRobotCount: z.number().int().nonnegative(),
});
export type HarvestInfo = z.infer<typeof HarvestInfoSchema>;
