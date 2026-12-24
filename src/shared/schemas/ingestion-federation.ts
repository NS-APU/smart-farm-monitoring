/** 連携のキュー・ログのスキーマ。data-dictionary.md 10.1、FR-8。 */

import { z } from 'zod';
import {
  FEDERATION_RESULTS,
  FEDERATION_STATUSES,
  type FederationStatus,
} from '../constants/status.ts';
import { IsoDateTimeSchema, tolerantEnum } from './common.ts';

export const FederationItemSchema = z.object({
  federationItemId: z.string(),
  /** 観測値・評価結果・設備（名前・ID）・介入記録（ADR-0024）。以前の項目に、設備・介入記録はない。 */
  targetType: z.enum(['OBSERVATION', 'EVALUATION', 'EQUIPMENT', 'INTERVENTION']),
  targetRef: z.string(),
  /** 送るデータのスナップショット（連携キュー。ADR-0004）。 */
  payload: z.record(z.string(), z.unknown()),
  status: z.enum(FEDERATION_STATUSES),
  attempts: z.number().int().nonnegative(),
  result: z.string().optional(),
  enqueuedAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  /** 次に送信を試みてよい日時（再試行の間隔を広げるため）。 */
  nextAttemptAt: IsoDateTimeSchema,
  /** 送るデータの設備が属するハウス（積むときに決める）。以前の項目には、ない。 */
  facilityIds: z.array(z.string()).optional(),
});
export type FederationItem = z.infer<typeof FederationItemSchema>;

export const FederationLogSchema = z.object({
  logId: z.string(),
  occurredAt: IsoDateTimeSchema,
  /** 成功（SENT）／失敗（FAILED）／保留（HELD）／期限切れ（EXPIRED。破棄の期限を過ぎて破棄した）。FR-8.3。 */
  result: z.enum(FEDERATION_RESULTS),
  itemCount: z.number().int().nonnegative(),
  message: z.string().optional(),
  /** ハウスごとの項目数（一般ユーザーに、閲覧できるハウスの分だけを見せるための内訳）。以前のログには、ない。 */
  facilities: z
    .array(z.object({ facilityId: z.string(), itemCount: z.number().int().nonnegative() }))
    .optional(),
});
export type FederationLog = z.infer<typeof FederationLogSchema>;

/** 一般ユーザーに見せる、ハウスごとの連携の記録（1 回の連携 × 1 ハウス）。失敗の理由・キューの件数は、含めない。 */
export const FacilityFederationLogSchema = z.object({
  logId: z.string(),
  facilityId: z.string(),
  occurredAt: IsoDateTimeSchema,
  result: z.enum(FEDERATION_RESULTS),
  itemCount: z.number().int().nonnegative(),
});
export type FacilityFederationLog = z.infer<typeof FacilityFederationLogSchema>;

/** ハウスごとの連携の記録の、応答の 1 件（結果は、画面の知らない値を UNKNOWN として読む）。 */
export const FacilityFederationLogResponseSchema = FacilityFederationLogSchema.extend({
  result: tolerantEnum(FEDERATION_RESULTS),
});
export type FacilityFederationLogResponse = z.infer<typeof FacilityFederationLogResponseSchema>;

export const FacilityFederationLogListResponseSchema = z.object({
  items: z.array(FacilityFederationLogResponseSchema),
  nextCursor: z.string().nullable(),
});
export type FacilityFederationLogListResponse = z.infer<
  typeof FacilityFederationLogListResponseSchema
>;

const QueueCountSchema = z.number().int().nonnegative();

/** 連携の状況: 結果の記録（新しい順）と、連携キューの状態ごとの件数。 */
/** 連携のログの、応答の 1 件（結果は、画面の知らない値を UNKNOWN として読む）。 */
export const FederationLogResponseSchema = FederationLogSchema.extend({
  result: tolerantEnum(FEDERATION_RESULTS),
});
export type FederationLogResponse = z.infer<typeof FederationLogResponseSchema>;

export const FederationLogListResponseSchema = z.object({
  items: z.array(FederationLogResponseSchema),
  nextCursor: z.string().nullable(),
  queue: z.object({
    PENDING: QueueCountSchema,
    SENT: QueueCountSchema,
    FAILED: QueueCountSchema,
    HELD: QueueCountSchema,
    EXPIRED: QueueCountSchema,
  } satisfies Record<FederationStatus, typeof QueueCountSchema>),
});
export type FederationLogListResponse = z.infer<typeof FederationLogListResponseSchema>;
