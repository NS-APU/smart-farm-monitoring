/** 認証・ユーザーのスキーマ。FR-9、functional-specification.md 3.13・3.14。 */

import { z } from 'zod';
import { MAX_ROLE_ID_LENGTH } from '../constants/limits.ts';
import { PERMISSIONS, type Permission } from '../constants/permissions.ts';
import { IsoDateTimeSchema, UserIdSchema } from './common.ts';

/** パスワードの条件: 8文字以上で、英大文字・英小文字・数字を含む（FR-9.2）。 */
export const PASSWORD_MIN_LENGTH = 8;
/** 長すぎる入力で、ハッシュの計算・メモリを消費させないための上限（V-009）。 */
export const PASSWORD_MAX_LENGTH = 128;
/**
 * リフレッシュトークンの上限（V-009。巨大な入力を、検証せずに拒否する）。ローカル認証のトークンは 43 文字程度だが、
 * Cognito のリフレッシュトークンは 1,000 文字を超える（長さは固定ではない）ため、余裕を持たせる。
 */
export const REFRESH_TOKEN_MAX_LENGTH = 4096;

export function findPasswordPolicyViolation(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `パスワードは${PASSWORD_MIN_LENGTH}文字以上で指定してください。`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `パスワードは${PASSWORD_MAX_LENGTH}文字以内で指定してください。`;
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'パスワードは英大文字・英小文字・数字を含めてください。';
  }
  return null;
}

export const PasswordSchema = z.string().superRefine((password, context) => {
  const violation = findPasswordPolicyViolation(password);
  if (violation !== null) {
    context.addIssue({ code: 'custom', message: violation });
  }
});

export const LoginRequestSchema = z.object({
  userId: z.string().min(1, 'ユーザーIDを入力してください。').max(100, 'ユーザーIDが長すぎます。'),
  password: z
    .string()
    .min(1, 'パスワードを入力してください。')
    .max(PASSWORD_MAX_LENGTH, 'パスワードが長すぎます。'),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(1).max(REFRESH_TOKEN_MAX_LENGTH),
});
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

/** POST /auth/password: 本人によるパスワードの変更（FR-9.7）。現在のパスワードを入力する。 */
export const ChangePasswordRequestSchema = z.object({
  currentPassword: z
    .string()
    .min(1, '現在のパスワードを入力してください。')
    .max(PASSWORD_MAX_LENGTH, 'パスワードが長すぎます。'),
  newPassword: PasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** 認証済みの利用者（権限はロールの設定から導出する）。 */
export const AuthenticatedUserSchema = z.object({
  userId: UserIdSchema,
  userName: z.string(),
  role: z.string(),
  /**
   * 応答の読み取り用。画面が知らない権限（権限を追加したリリースの直後の、古い画面のタブ）を受け取っても、応答全体の
   * 解析を失敗させず、既知の権限だけに絞る（知らない権限は、持っていないものとして扱う）。サーバーは、このスキーマで入力を
   * 検証しない（型だけを使う）。
   */
  permissions: z.array(z.string()).transform((values) => values.filter(isPermission)),
  /**
   * 管理者が決めたパスワードを、本人が、まだ変更していない（D-45）。true の間は、パスワードの変更・ログアウト以外の
   * API は、拒否される（PASSWORD_CHANGE_REQUIRED）。画面は、パスワードの変更の画面へ誘導する。
   */
  mustChangePassword: z.boolean().default(false),
});
export type AuthenticatedUser = z.infer<typeof AuthenticatedUserSchema>;

export const LoginResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  accessTokenExpiresAt: IsoDateTimeSchema,
  refreshTokenExpiresAt: IsoDateTimeSchema,
  user: AuthenticatedUserSchema,
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

/** パスワードのハッシュを含まない、公開用のユーザー情報。 */
export const PublicUserSchema = z.object({
  userId: UserIdSchema,
  userName: z.string(),
  role: z.string(),
  lastLoginAt: IsoDateTimeSchema.optional(),
  /** 更新の版。更新（`PUT /users/{userId}`）で、読み出したときの値を送り返す（同時の更新との競合の検出）。 */
  version: z.number().int().min(0).optional(),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

const UserNameSchema = z
  .string()
  .trim()
  .min(1, 'ユーザー名は必須です。')
  .max(200, 'ユーザー名は200文字以内で指定してください。');
/** ロール ID。長さだけを検査し、定義済みのロールとの照合は、サービスが行う。 */
const RoleIdSchema = z
  .string()
  .min(1, 'ロールを選択してください。')
  .max(MAX_ROLE_ID_LENGTH, `ロールは${String(MAX_ROLE_ID_LENGTH)}文字以内で指定してください。`);

/** ユーザー管理の入力（FR-9.4。functional-specification.md 3.13）。 */
export const UserCreateRequestSchema = z.object({
  userId: UserIdSchema,
  userName: UserNameSchema,
  password: PasswordSchema,
  role: RoleIdSchema,
});
export type UserCreateRequest = z.infer<typeof UserCreateRequestSchema>;

/** PUT /users/{userId}。パスワードは、変更する場合のみ指定する。 */
export const UserUpdateRequestSchema = z.object({
  userName: UserNameSchema,
  password: PasswordSchema.optional(),
  role: RoleIdSchema,
  /** 読み出したときの版（`PublicUser.version`）。記録の版と違えば、409。省略すると、サーバーが読んだ版で、更新する。 */
  version: z.number().int().min(0).optional(),
});
export type UserUpdateRequest = z.infer<typeof UserUpdateRequestSchema>;

/**
 * PUT /auth/profile（自身のユーザー情報の編集。FR-9.7）。ユーザー名だけを受け付ける。
 * ロール・ユーザー ID は、変えられない（送られても、読み捨てる）。パスワードは、POST /auth/password で変える。
 */
export const OwnProfileUpdateRequestSchema = z.object({ userName: UserNameSchema });
export type OwnProfileUpdateRequest = z.infer<typeof OwnProfileUpdateRequestSchema>;

export const RoleOptionSchema = z.object({ roleId: z.string(), name: z.string() });

export const UserListResponseSchema = z.object({
  items: z.array(PublicUserSchema),
  roles: z.array(RoleOptionSchema),
});
export type UserListResponse = z.infer<typeof UserListResponseSchema>;
