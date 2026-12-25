/** 複数のハンドラで共通に使う、クエリ・本文のスキーマ（検証内容・既定値・エラーの形式を1か所に置く）。 */

import { z } from 'zod';
import { SORT_DIRECTIONS } from '@smart-farm/shared/constants/sorting';
import { PushEndpointSchema } from '@smart-farm/shared/schemas/notification';
import {
  EquipmentIdSchema,
  HorizonSchema,
  NotificationKindSchema,
  PeriodDaysSchema,
  ReadStateSchema,
} from '@smart-farm/shared/schemas/common';

/**
 * ダッシュボード・観点の詳細のクエリ: 設備（省略時は最初のハウス）、視点（短期・長期）、長期の期間。
 * 期間を省略すると、表示の既定の期間（全観点で 30 日。defaultPeriodDays）で評価した結果を返す。
 */
export const HorizonQuerySchema = z.object({
  equipmentId: EquipmentIdSchema.optional(),
  horizon: HorizonSchema.default('LONG'),
  periodDays: z.coerce.number().pipe(PeriodDaysSchema).optional(),
});

/** 通知の絞り込み（一覧のクエリと、一括既読の本文で共通）。 */
export const NotificationFilterSchema = z.object({
  kind: NotificationKindSchema.optional(),
  readState: ReadStateSchema.optional(),
});

/** 通知の一覧（GET /notifications）の絞り込み: 一括既読と共通の条件に、設備（その設備の通知だけ）を足す。 */
export const NotificationListFilterSchema = NotificationFilterSchema.extend({
  equipmentId: EquipmentIdSchema.optional(),
});

/** Web Push の端末（endpoint）の指定。購読の状況の問い合わせ（POST /push-subscription/status）と、解除（DELETE）の本文で共通。 */
export const EndpointOnlySchema = z.object({ endpoint: PushEndpointSchema.optional() });

/** 並び順の向き（既定は新しい順）。 */
export const SortDirectionSchema = z.enum(SORT_DIRECTIONS).default('desc');

/**
 * 観測値の一覧（GET /observations・GET /observations/measurements）の「問題あり」の絞り込み（SC-09-3）。
 * `true`・`false` の文字列だけ（それ以外は、入力不正）。省略は undefined。
 * true なら、有効でない観測値（欠損・遅延・不正）だけ。期間（31 日以内）が必須（読んだ後に絞るため。ADR-0007）。
 */
export const ProblemOnlyQuerySchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

/**
 * `true`・`false` の文字列だけ（それ以外は、入力不正）。省略は undefined。
 * true なら、計測データの一覧の、合計の項目の手動入力の行に、「評価に使われるか」（`usage`）を付ける（SC-09-4）。
 * 設備・項目の組ごとに、自動取り込みの観測値を 1 件読むため、必要な画面だけが指定する。
 */
export const IncludeUsageQuerySchema = ProblemOnlyQuerySchema;

/** 日時（ISO 8601 の文字列）を Date にする。省略は undefined のまま。 */
export function toOptionalDate(iso: string | undefined): Date | undefined {
  return iso === undefined ? undefined : new Date(iso);
}
