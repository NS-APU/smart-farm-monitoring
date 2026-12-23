/**
 * アプリケーション共通のエラー型。
 * API の応答（{ error: { code, message, fields } }）に対応する。
 * message には内部情報（スタックトレース、パス、SQL、設定値）を含めない（security.md）。
 */

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  /** 管理者が決めたパスワードの変更が済むまで、ほかの操作ができない（403。D-45）。 */
  'PASSWORD_CHANGE_REQUIRED',
  'NOT_FOUND',
  'CONFLICT',
  /** 版の確認（If-Match）が必要な更新に、その指定がない（428。判断基準の更新など）。 */
  'PRECONDITION_REQUIRED',
  /** 手動入力の計測日時が古い（90 日より前）のに、確認済みの指定がない（428。確認のうえ、指定して、もう一度保存する）。 */
  'OLD_OBSERVED_AT_UNCONFIRMED',
  'RATE_LIMITED',
  'NOT_IMPLEMENTED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface FieldError {
  readonly name: string;
  readonly message: string;
}

export interface AppErrorOptions {
  readonly fields?: readonly FieldError[];
  readonly cause?: unknown;
}

/** 入力の検証エラー（VALIDATION_ERROR）の共通のメッセージ。項目ごとの内容は fields に持つ。 */
export const VALIDATION_ERROR_MESSAGE = '入力内容に誤りがあります。';

/** 想定できるエラー（入力不正、認証・認可、競合など）。想定外のエラー（バグ）は通常の Error のまま扱う。 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fields: readonly FieldError[];

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.fields = options.fields ?? [];
  }
}

/** 版つきの更新が、ほかの更新と競合した（読んだあとに、別の更新が入った）ときの、共通のメッセージ。 */
export const CONCURRENCY_CONFLICT_MESSAGE = '他の管理者が変更しました。読み込み直してください。';

/**
 * 同時の更新との競合（CONFLICT。HTTP は 409）。読み出したときの版と、書くときの版が違う、または、同じ変更の中で
 * 確認した別の記録（最後の管理者の保護の証人）が変わった。画面は、読み込み直して、やり直す。
 */
export class ConcurrencyConflictError extends AppError {
  constructor(message: string = CONCURRENCY_CONFLICT_MESSAGE) {
    super('CONFLICT', message);
    this.name = 'ConcurrencyConflictError';
  }
}

/** 型の絞り込み。現在は、テストでのみ使う（本番のコードは、`instanceof AppError` で判定する）。 */
export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

/** 入力の検証エラー（VALIDATION_ERROR）。 */
export function validationError(fields: readonly FieldError[]): AppError {
  return new AppError('VALIDATION_ERROR', VALIDATION_ERROR_MESSAGE, { fields });
}

/** 登録済みの値との重複（CONFLICT）。メッセージは、全体と項目の両方に同じ文を使う。 */
export function conflictError(fieldName: string, message: string): AppError {
  return new AppError('CONFLICT', message, { fields: [{ name: fieldName, message }] });
}
