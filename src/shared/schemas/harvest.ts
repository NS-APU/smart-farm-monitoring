/** 日ごとの収穫数（ロボットごと）の保存の形のスキーマ。ADR-0028 の D-4、data-model.md の AP-13。 */

import { z } from 'zod';
import { DAILY_HARVEST_SOURCES, HARVEST_DAILY_WINDOW_DAYS } from '../constants/harvest.ts';
import { EquipmentIdSchema, IsoDateTimeSchema } from './common.ts';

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
      { message: '日は、日付の昇順で、重ねずに指定してください' },
    ),
  /** 保存した評価の日時。新しい日時が勝つ（条件つきの書き込み）。 */
  updatedAt: IsoDateTimeSchema,
});
export type DailyHarvestRecord = z.infer<typeof DailyHarvestRecordSchema>;
