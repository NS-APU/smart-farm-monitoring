/**
 * 介入記録の API の応答（一覧・登録・修正・削除・集計。FR-10。functional-specification.md 4.1）。
 * 記録者（`recordedBy`）は、応答に含めない（変更履歴にだけ残す。ADR-0036 D-2）。
 * 集計は、判定（正常・注意・異常）を返さない（評価の観点ではない。evaluation.md 9 章）。
 */

import { z } from 'zod';
import { PERIOD_DAYS_OPTIONS } from '../constants/status.ts';
import { EquipmentIdSchema, IsoDateTimeSchema } from './common.ts';
import { INTERVENTION_KINDS, INTERVENTION_WORK_TYPES, InterventionSchema } from './intervention.ts';

/** 応答に出す介入記録（記録者を除く）。 */
export const InterventionViewSchema = InterventionSchema.omit({ recordedBy: true });
export type InterventionView = z.infer<typeof InterventionViewSchema>;

export const InterventionListResponseSchema = z.object({
  items: z.array(InterventionViewSchema),
  nextCursor: z.string().nullable(),
});
export type InterventionListResponse = z.infer<typeof InterventionListResponseSchema>;

/** 集計の期間の選択（日。1 は直近 24 時間）。ダッシュボードの期間（`PERIOD_DAYS_OPTIONS`）と同じ。 */
export const INTERVENTION_SUMMARY_PERIOD_OPTIONS = PERIOD_DAYS_OPTIONS;

/**
 * 集計の指標（全体・内訳の 1 行・推移の 1 区間で共通）。時間は分、人時は時間。値のないもの（対象の記録がない）は null。
 * - 作業時間は、待ち時間が入力された記録だけ（`targetCount`）の集計。未入力は「不明」で、混ぜない
 * - 検知から着手までの時間は、通知つきの記録だけ。開始が通知の作成より前の記録（負の値）は、集計から除き、`excludedCount` に数える
 */
export const InterventionMetricsSchema = z.object({
  /** 回数（記録の件数）。 */
  count: z.number().int().nonnegative(),
  /** 経過時間（終了 − 開始。分）。 */
  elapsedMinutes: z.object({ total: z.number(), average: z.number().nullable() }),
  /** 人時（作業人数 × 経過時間。時間）の合計。 */
  workerHours: z.number(),
  /** 作業時間（経過時間 − 待ち時間。分）。待ち時間のある記録だけが対象。 */
  workMinutes: z.object({
    total: z.number(),
    average: z.number().nullable(),
    targetCount: z.number().int().nonnegative(),
  }),
  /** 検知から着手までの時間（通知の作成 → 開始。分）。通知つきで、負でない記録だけが対象。 */
  detectionToStart: z.object({
    total: z.number(),
    average: z.number().nullable(),
    targetCount: z.number().int().nonnegative(),
    /** 除いた件数（開始が、通知の作成より前の記録。通知の作成日時を読めない記録を含む）。 */
    excludedCount: z.number().int().nonnegative(),
  }),
});
export type InterventionMetrics = z.infer<typeof InterventionMetricsSchema>;

export const InterventionSummaryResponseSchema = z.object({
  period: z.object({
    /** 選んだ期間（日。1 は直近 24 時間）。 */
    days: z.union(INTERVENTION_SUMMARY_PERIOD_OPTIONS.map((days) => z.literal(days))),
    /** 推移の粒度。24 時間は 1 時間ごと（HOUR）、それ以外は日ごと（DAY。日本時間の暦日）。 */
    bucket: z.enum(['HOUR', 'DAY']),
    /** 期間の開始（最初の区間の開始）。 */
    from: IsoDateTimeSchema,
  }),
  total: InterventionMetricsSchema,
  byKind: z.array(InterventionMetricsSchema.extend({ kind: z.enum(INTERVENTION_KINDS) })),
  byWorkType: z.array(
    InterventionMetricsSchema.extend({ workType: z.enum(INTERVENTION_WORK_TYPES) }),
  ),
  byEquipment: z.array(InterventionMetricsSchema.extend({ equipmentId: EquipmentIdSchema })),
  /** 推移（区間の開始の古い順。記録のない区間も、含める）。 */
  trend: z.array(InterventionMetricsSchema.extend({ startsAt: IsoDateTimeSchema })),
});
export type InterventionSummaryResponse = z.infer<typeof InterventionSummaryResponseSchema>;
