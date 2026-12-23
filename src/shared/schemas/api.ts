/** API の共通スキーマ（エラー応答・ページ分割）。functional-specification.md 1.3。 */

import { z } from 'zod';
import {
  checkDateRange,
  DATE_RANGE_INVALID_MESSAGE,
  DATE_RANGE_REVERSED_MESSAGE,
} from '../date-range.ts';
import { MAX_CURSOR_LENGTH } from '../constants/limits.ts';
import { ERROR_CODES } from '../errors.ts';
import { IsoDateTimeSchema } from './common.ts';

export const ErrorResponseSchema = z.object({
  error: z.object({
    /** 画面が知らないコード（版ずれ）は、INTERNAL_ERROR として扱う。 */
    code: z.enum(ERROR_CODES).catch('INTERNAL_ERROR'),
    message: z.string(),
    fields: z.array(z.object({ name: z.string(), message: z.string() })).optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/** 一覧の既定の件数（functional-specification.md 1.2）。 */
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const PageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  /** 不透明なカーソル。巨大な値を、デコードの前に拒否する。 */
  cursor: z.string().max(MAX_CURSOR_LENGTH, 'カーソルが長すぎます。').optional(),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

/** 期間（開始・終了。日時）のクエリの項目。期間つきのクエリは、この項目を足し、`refineDateRange` で前後関係を検証する。 */
export const DateRangeShape = {
  from: IsoDateTimeSchema.optional(),
  to: IsoDateTimeSchema.optional(),
};

/** 開始が終了より後（両方があるときだけ検証）なら、`from`・`to` の両方に、日本語のメッセージの問題を足す。 */
export function refineDateRange(
  range: { readonly from?: string | undefined; readonly to?: string | undefined },
  context: z.core.$RefinementCtx,
): void {
  const problem = checkDateRange(range);
  if (problem !== null) {
    for (const field of ['from', 'to'] as const) {
      context.addIssue({
        code: 'custom',
        path: [field],
        message: problem === 'REVERSED' ? DATE_RANGE_REVERSED_MESSAGE : DATE_RANGE_INVALID_MESSAGE,
      });
    }
  }
}

/** 期間（`from` ≦ `to`）だけのクエリ。 */
export const DateRangeSchema = z.object(DateRangeShape).superRefine(refineDateRange);

export const API_BASE_PATH = '/api/v1';
