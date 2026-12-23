/**
 * 共通のスキーマ（識別子・日時・列挙値）。
 * スキーマと型は1つの定義から導出する（coding-standards.md「型とデータ」）。
 */

import { z } from 'zod';
import {
  EQUIPMENT_TYPES,
  EVALUATION_STATUSES,
  HORIZONS,
  JUDGED_STATUSES,
  NOTIFICATION_KINDS,
  OBSERVATION_QUALITIES,
  OBSERVATION_SOURCES,
  PERIOD_DAYS_OPTIONS,
  READ_STATES,
  UNKNOWN_REASONS,
} from '../constants/status.ts';
import { CATEGORIES } from '../constants/items.ts';
import { VIEWPOINT_IDS } from '../constants/viewpoints.ts';

/** 時刻は UTC の ISO 8601（末尾 Z）で保存・受け渡しする（data-dictionary.md 1章）。 */
export const IsoDateTimeSchema = z.iso.datetime({
  error: '日時は ISO 8601（UTC）で指定してください。',
});
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const IDENTIFIER_MESSAGE = '英数字・ハイフン・アンダースコアのみ使えます（先頭は英数字）。';

/** 種類ごとに型で区別する識別子（ブランド型）。 */
export const EquipmentIdSchema = z
  .string()
  .min(1, '設備IDは必須です。')
  .max(100, '設備IDは100文字以内で指定してください。')
  .regex(IDENTIFIER_PATTERN, IDENTIFIER_MESSAGE)
  .brand<'EquipmentId'>();
export type EquipmentId = z.infer<typeof EquipmentIdSchema>;

export const UserIdSchema = z
  .string()
  .min(1, 'ユーザーIDは必須です。')
  .max(100, 'ユーザーIDは100文字以内で指定してください。')
  .regex(IDENTIFIER_PATTERN, IDENTIFIER_MESSAGE)
  .brand<'UserId'>();
export type UserId = z.infer<typeof UserIdSchema>;

export const NotificationIdSchema = z.string().min(1).max(100).brand<'NotificationId'>();
export type NotificationId = z.infer<typeof NotificationIdSchema>;

/** 応答の列挙値のうち、画面が知らない値（版ずれ）を表す値。ラベルは「不明」。 */
export const UNKNOWN_VALUE = 'UNKNOWN';
export type UnknownValue = typeof UNKNOWN_VALUE;

/**
 * 応答専用の、未知の値を許す列挙。画面の知らない値は UNKNOWN として読み、応答全体の解析を失敗させない。
 * 要求の検証・保存する記録のスキーマには使わない（不正な値が黙って通るため）。型は、既知の値 | 'UNKNOWN'。
 */
export function tolerantEnum<const T extends readonly [string, ...string[]]>(values: T) {
  const withUnknown: readonly [...T, UnknownValue] = [...values, UNKNOWN_VALUE];
  return z.enum(withUnknown).catch(UNKNOWN_VALUE);
}

export const ViewpointIdSchema = z.enum(VIEWPOINT_IDS);
export const EvaluationStatusSchema = z.enum(EVALUATION_STATUSES);
export const UnknownReasonSchema = z.enum(UNKNOWN_REASONS);
export const JudgedStatusSchema = z.enum(JUDGED_STATUSES);
export const HorizonSchema = z.enum(HORIZONS);
/** 長期視点の期間（日）。PERIOD_DAYS_OPTIONS から導出する。 */
export const PeriodDaysSchema = z.union(PERIOD_DAYS_OPTIONS.map((days) => z.literal(days)));
export const EquipmentTypeSchema = z.enum(EQUIPMENT_TYPES);
export const CategorySchema = z.enum(CATEGORIES);
export const ObservationSourceSchema = z.enum(OBSERVATION_SOURCES);
export const ObservationQualitySchema = z.enum(OBSERVATION_QUALITIES);
export const NotificationKindSchema = z.enum(NOTIFICATION_KINDS);
export const ReadStateSchema = z.enum(READ_STATES);

/** 境界（API・ファイル・環境変数）で受けた未検証の値から、識別子の型を作る。 */
export function toEquipmentId(value: string): EquipmentId {
  return EquipmentIdSchema.parse(value);
}

export function toUserId(value: string): UserId {
  return UserIdSchema.parse(value);
}

/**
 * 保存・変更の応答の、評価の状態（ADR-0014）。`DONE`: 応答の前に評価を更新した。
 * `DEFERRED`: 評価は、定期の評価（JB-02）が更新する（反映には、数分かかる）。項目がなければ、`DONE` とみなす。
 */
export const EVALUATION_WRITE_STATES = ['DONE', 'DEFERRED'] as const;
export const EvaluationWriteStateSchema = z.enum(EVALUATION_WRITE_STATES);
export type EvaluationWriteState = z.infer<typeof EvaluationWriteStateSchema>;

/** 評価の状態だけを持つ応答（設備・ステータスコードの削除。DELETE。200）。 */
export const EvaluationWriteResponseSchema = z.object({
  evaluation: EvaluationWriteStateSchema.optional(),
});
export type EvaluationWriteResponse = z.infer<typeof EvaluationWriteResponseSchema>;
