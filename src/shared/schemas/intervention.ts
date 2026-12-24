/**
 * 介入記録（人の介入の、1 件ずつの記録）のスキーマと検証（FR-10。data-dictionary.md 11 章）。
 * 手動入力（観測値）とは別のデータで、評価の観点にしない。経過時間・人時・作業時間などの値は、保存せず、記録から導出する。
 * 検証は、画面と API で共有する（画面は即時のフィードバック、API が正）。
 */

import { z } from 'zod';
import type { FieldError } from '../errors.ts';
import {
  FUTURE_TOLERANCE_MINUTES,
  MAX_INTERVENTION_WORKER_COUNT,
  MAX_NOTE_LENGTH,
} from '../constants/limits.ts';
import { MS_PER_MINUTE } from '../time.ts';
import {
  EquipmentIdSchema,
  IsoDateTimeSchema,
  NotificationIdSchema,
  UserIdSchema,
} from './common.ts';

/** 介入の種別。計画外: 故障の復旧・異常や注意への調整・誤動作の確認やリセット。計画的: 点検・清掃・部品の交換など。 */
export const INTERVENTION_KINDS = ['UNPLANNED', 'PLANNED'] as const;
export type InterventionKind = (typeof INTERVENTION_KINDS)[number];

/** 種別ごとの、作業内容（固定の選択リスト。`OTHER` はどちらにもある。画面から編集しない）。 */
export const INTERVENTION_WORK_TYPES_BY_KIND = {
  UNPLANNED: ['FAILURE_RECOVERY', 'ADJUSTMENT', 'RESET_CHECK', 'OTHER'],
  PLANNED: ['INSPECTION', 'CLEANING', 'PART_REPLACEMENT', 'SETTING_UPDATE', 'CALIBRATION', 'OTHER'],
} as const satisfies Record<InterventionKind, readonly string[]>;

/** すべての作業内容（重複を除く）。 */
export const INTERVENTION_WORK_TYPES = [
  'FAILURE_RECOVERY',
  'ADJUSTMENT',
  'RESET_CHECK',
  'INSPECTION',
  'CLEANING',
  'PART_REPLACEMENT',
  'SETTING_UPDATE',
  'CALIBRATION',
  'OTHER',
] as const;
export type InterventionWorkType = (typeof INTERVENTION_WORK_TYPES)[number];

/** 種別に合う作業内容か。 */
export function isWorkTypeOfKind(kind: InterventionKind, workType: InterventionWorkType): boolean {
  return (INTERVENTION_WORK_TYPES_BY_KIND[kind] as readonly string[]).includes(workType);
}

/**
 * 介入記録の入力（POST・PUT の本文の元）。検証は `validateIntervention`（開始・終了の前後、未来の日時、作業内容と種別の整合、
 * 待ち時間と経過時間の比較）。ここでは、項目の型と範囲を定める。
 */
export const InterventionInputSchema = z.object({
  equipmentId: EquipmentIdSchema,
  startedAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema,
  kind: z.enum(INTERVENTION_KINDS),
  workType: z.enum(INTERVENTION_WORK_TYPES),
  /** 作業に当たった人数（1 以上 100 以下の整数。個人は特定しない。画面の既定は 1）。 */
  workerCount: z
    .number('作業人数は数値で指定してください。')
    .int('作業人数は整数で指定してください。')
    .min(1, '作業人数は 1 以上で指定してください。')
    .max(
      MAX_INTERVENTION_WORKER_COUNT,
      `作業人数は ${String(MAX_INTERVENTION_WORKER_COUNT)} 以下で指定してください。`,
    ),
  /** 移動・部品待ちなどの分数。未入力（なし）は「不明」で、0 とは区別する。 */
  waitMinutes: z
    .number('待ち時間は数値で指定してください。')
    .min(0, '待ち時間は 0 以上で指定してください。')
    .optional(),
  /** 紐づく通知（0〜1 件）。 */
  notificationId: NotificationIdSchema.optional(),
  note: z.string().max(MAX_NOTE_LENGTH).optional(),
});
export type InterventionInput = z.infer<typeof InterventionInputSchema>;

/** 保持している介入記録。記録者は、変更履歴にだけ残し、一覧・集計には出さない。 */
export const InterventionSchema = InterventionInputSchema.extend({
  interventionId: z.string().min(1),
  recordedBy: UserIdSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  isDeleted: z.boolean(),
});
export type Intervention = z.infer<typeof InterventionSchema>;

/** 経過時間（分。終了 − 開始）。日時として読めないときは NaN。 */
export function interventionElapsedMinutes(
  input: Pick<InterventionInput, 'startedAt' | 'endedAt'>,
): number {
  return (Date.parse(input.endedAt) - Date.parse(input.startedAt)) / MS_PER_MINUTE;
}

/**
 * 介入記録の入力の、項目間の検証（スキーマで検証できない条件）。誤りがなければ、空の配列。
 * - 開始 < 終了
 * - 未来の日時は不可（時計のずれの許容は、手動入力の計測日時と同じ `FUTURE_TOLERANCE_MINUTES`）
 * - 作業内容は、種別に合うもの
 * - 待ち時間（あれば）は、経過時間（分）以下
 */
export function validateIntervention(input: InterventionInput, now: Date): FieldError[] {
  const errors: FieldError[] = [];
  const startedMs = Date.parse(input.startedAt);
  const endedMs = Date.parse(input.endedAt);
  const limitMs = now.getTime() + FUTURE_TOLERANCE_MINUTES * MS_PER_MINUTE;

  if (startedMs > limitMs) {
    errors.push({ name: 'startedAt', message: '開始日時に未来の日時は指定できません。' });
  }
  if (endedMs > limitMs) {
    errors.push({ name: 'endedAt', message: '終了日時に未来の日時は指定できません。' });
  }
  if (endedMs <= startedMs) {
    errors.push({ name: 'endedAt', message: '終了日時は、開始日時より後にしてください。' });
  } else if (
    input.waitMinutes !== undefined &&
    input.waitMinutes > interventionElapsedMinutes(input)
  ) {
    errors.push({
      name: 'waitMinutes',
      message: '待ち時間は、経過時間（終了 − 開始）以下で指定してください。',
    });
  }
  if (!isWorkTypeOfKind(input.kind, input.workType)) {
    errors.push({ name: 'workType', message: 'この作業内容は、選んだ種別では指定できません。' });
  }
  return errors;
}
