/** 取り込みのログ・実行のスキーマ。data-dictionary.md 9.2、FR-1。 */

import { z } from 'zod';
import { EquipmentIdSchema, IsoDateTimeSchema, tolerantEnum } from './common.ts';

export const INGESTION_RESULTS = ['SUCCESS', 'PARTIAL', 'FAILURE'] as const;

/** 取り込みのハウスごとの結果。ハウスに結びつけられた取り込みだけを持つ。 */
export const FacilityIngestionSchema = z.object({
  facilityId: z.string(),
  /** そのハウスのファイルに、取り込めなかったものがあれば FAILURE。 */
  result: z.enum(['SUCCESS', 'FAILURE']),
  recordCount: z.number().int().nonnegative(),
});
export type FacilityIngestion = z.infer<typeof FacilityIngestionSchema>;

export const IngestionLogSchema = z.object({
  logId: z.string(),
  sourceId: z.string(),
  /**
   * ログの設備（ADR-0016 の D-48）。新しいデータがあった設備・ファイルを取り込めなかった設備ごとに、1 件ずつ残す。
   * 設備に結びつかない結果（接続の失敗・どの設備にも結びつかない記録・以前のログ）は、持たない（取り込み元単位のログ）。
   */
  equipmentId: EquipmentIdSchema.optional(),
  startedAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema,
  result: z.enum(INGESTION_RESULTS),
  filesProcessed: z.number().int().nonnegative(),
  recordCount: z.number().int().nonnegative(),
  rejectedCount: z.number().int().nonnegative(),
  /**
   * 削除済みの設備のレコードの数（棄却数に含めない。ADR-0018 の D-28）。取り込み元単位のログにだけ、ある場合に持つ
   * （削除済みの設備のレコードだけの実行は、ログを残さない）。以前のログは、持たない。
   */
  deletedEquipmentCount: z.number().int().positive().optional(),
  attempts: z.number().int().positive(),
  formatProfileVersion: z.string().optional(),
  /** 失敗の内容。秘密情報・内部情報を含めない。 */
  errorMessage: z.string().optional(),
  /**
   * ハウスごとの結果。一般ユーザーに、閲覧できるハウスの分だけを見せるための内訳。
   * ハウスに結びつけられない結果（接続の失敗・設備に結びつかないファイルの失敗）は、持たない。以前のログにも、ない。
   */
  facilities: z.array(FacilityIngestionSchema).optional(),
});
export type IngestionLog = z.infer<typeof IngestionLogSchema>;

/** 一般ユーザーに見せる、ハウスごとの取り込みの記録（1 回の取り込み × 1 ハウス）。接続先・失敗の理由・全体の件数は、含めない。 */
export const FacilityIngestionLogSchema = z.object({
  logId: z.string(),
  facilityId: z.string(),
  sourceId: z.string(),
  occurredAt: IsoDateTimeSchema,
  result: z.enum(['SUCCESS', 'FAILURE']),
  recordCount: z.number().int().nonnegative(),
});
export type FacilityIngestionLog = z.infer<typeof FacilityIngestionLogSchema>;

/** ハウスごとの取り込みの記録の、応答の 1 件（結果は、画面の知らない値を UNKNOWN として読む）。 */
export const FacilityIngestionLogResponseSchema = FacilityIngestionLogSchema.extend({
  result: tolerantEnum(['SUCCESS', 'FAILURE']),
});
export type FacilityIngestionLogResponse = z.infer<typeof FacilityIngestionLogResponseSchema>;

export const FacilityIngestionLogListResponseSchema = z.object({
  items: z.array(FacilityIngestionLogResponseSchema),
  nextCursor: z.string().nullable(),
});
export type FacilityIngestionLogListResponse = z.infer<
  typeof FacilityIngestionLogListResponseSchema
>;

/**
 * 取り込みの即時実行の本文（`POST /ingestion/{sourceId}/run`）。本文は省略できる。
 * `equipmentId` を指定すると、その設備のファイルだけを取り込む。省略すると、取り込み元全体。
 */
export const IngestionRunRequestSchema = z.object({
  equipmentId: EquipmentIdSchema.optional(),
});
export type IngestionRunRequest = z.infer<typeof IngestionRunRequestSchema>;

export const IngestionRunResponseSchema = z.object({
  sourceId: z.string(),
  /** 画面の知らない結果は UNKNOWN（応答専用。版ずれへの耐性）。 */
  result: tolerantEnum(INGESTION_RESULTS),
  filesProcessed: z.number().int().nonnegative(),
  recordCount: z.number().int().nonnegative(),
  rejectedCount: z.number().int().nonnegative(),
  /** 削除済みの設備のレコードの数（棄却数に含めない）。 */
  deletedEquipmentCount: z.number().int().nonnegative().default(0),
  attempts: z.number().int().positive(),
});
export type IngestionRunResponse = z.infer<typeof IngestionRunResponseSchema>;

/**
 * 取り込みのログの、応答の 1 件。結果の列挙は、画面の知らない値を UNKNOWN として読む（版ずれへの耐性）。
 * 保存する記録（IngestionLogSchema）は、閉じた列挙のまま。
 */
export const IngestionLogResponseSchema = IngestionLogSchema.extend({
  result: tolerantEnum(INGESTION_RESULTS),
  facilities: z
    .array(FacilityIngestionSchema.extend({ result: tolerantEnum(['SUCCESS', 'FAILURE']) }))
    .optional(),
});
export type IngestionLogResponse = z.infer<typeof IngestionLogResponseSchema>;

export const IngestionLogListResponseSchema = z.object({
  items: z.array(IngestionLogResponseSchema),
  nextCursor: z.string().nullable(),
});
export type IngestionLogListResponse = z.infer<typeof IngestionLogListResponseSchema>;
