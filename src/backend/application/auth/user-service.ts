/**
 * ユーザー管理のユースケース（UC-14。FR-9.4）。ユーザーID・ユーザー名・パスワード・ロール。
 * パスワードは、資格情報のポート（CredentialPort）に預け、応答・ログ・変更履歴に含めない（FR-9.2）。
 * 預け先は、ローカルならユーザーの記録のハッシュ、Cognito なら Cognito（ADR-0008）。
 * 預け先と、ユーザーの記録（名前・ロール）は、別々に書くため、途中で失敗しても、ログインできる状態や、
 * 残った資格情報で別のユーザーが作られる状態にならない順序で書く（作成: 資格情報 → 記録、削除: 資格情報 → 記録）。
 * ログイン中のユーザー自身は削除できない（誰もログインできなくなることを防ぐ）。
 * ユーザーを削除したら、そのユーザーのセッションと Web Push の購読も削除し、パスワードを再設定したら、
 * そのユーザーのセッションを失効する（削除後も通知が届き続ける・削除前のトークンが再登録で復活する、ことを防ぐ）。
 */

import {
  AppError,
  ConcurrencyConflictError,
  conflictError,
  validationError,
} from '@smart-farm/shared/errors';
import type { UserId } from '@smart-farm/shared/schemas/common';
import type {
  PublicUser,
  UserCreateRequest,
  OwnProfileUpdateRequest,
  UserListResponse,
  UserUpdateRequest,
} from '@smart-farm/shared/schemas/auth';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import type { AuditTargetType } from '@smart-farm/shared/schemas/audit';
import type { AuditService } from '../audit/audit-service.ts';
import type { AuthPort, AuthSession } from '../ports/auth-port.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { CredentialPort } from '../ports/credential-port.ts';
import type { UserRecord } from '../ports/records.ts';
import type {
  FacilityAccessRepository,
  PushSubscriptionRepository,
  UserRepository,
  UserVersionCheck,
} from '../ports/repositories.ts';
import type { AccessPolicy } from './access-policy.ts';

const USER_TARGET_TYPE = 'user' satisfies AuditTargetType;

/**
 * 全セッションの失効のあと、新しいパスワードでログインしても、そのセッションが、失効として扱われることがある
 * （Cognito は、失効と同じ秒に発行したトークンを、失効として扱う。評価環境で確認）。有効になるまで、間を置いて、やり直す。
 */
const NEW_SESSION_RETRY_DELAY_MS = 700;
const NEW_SESSION_MAX_RETRIES = 3;

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/** パスワードの変更の入力（本人。現在のパスワードと、新しいパスワード）。 */
/** パスワードの再設定は済み、セッションの失効に失敗したことを、変更履歴に残す印。 */
const PASSWORD_CHANGED_REVOCATION_FAILED = {
  passwordChanged: true,
  sessionRevocationFailed: true,
} as const;

export interface ChangeOwnPasswordInput {
  readonly currentPassword: string;
  readonly newPassword: string;
}

export interface UserService {
  list(): Promise<UserListResponse>;
  create(input: UserCreateRequest, actor: UserId): Promise<PublicUser>;
  /**
   * ユーザーを更新する。パスワードを再設定した場合は、そのユーザーのセッションを失効する
   * （操作者が自分自身の場合は、操作に使った現在のアクセストークンのセッションだけを残す）。
   */
  update(
    userId: UserId,
    input: UserUpdateRequest,
    actor: UserId,
    options?: { readonly currentAccessToken?: string },
  ): Promise<PublicUser>;
  delete(userId: UserId, actor: UserId): Promise<void>;
  /**
   * 本人が、自分のパスワードを変更する（FR-9.7。D-45）。現在のパスワードの確認（誤りは、ログインの失敗と同じく、接続元ごとの
   * 制限に数える）→ 新しいパスワードの設定 → 「変更が必要」の印を外す → すべてのセッションを失効 → 新しいセッションを返す。
   * 現在のパスワードの誤りは、VALIDATION_ERROR（currentPassword）。新しいパスワードが現在と同じなら、VALIDATION_ERROR（newPassword）。
   */
  changeOwnPassword(
    userId: UserId,
    input: ChangeOwnPasswordInput,
    clientKey: string,
  ): Promise<AuthSession>;
  /**
   * 本人が、自分のユーザー名を変更する（FR-9.7。一般を含む）。ロール・ユーザー ID・パスワードには触れない
   * （ロールの変更は、ユーザー管理〔user:manage〕だけ）。変更の履歴（操作履歴）に、操作者を本人として残す。
   */
  updateOwnProfile(userId: UserId, input: OwnProfileUpdateRequest): Promise<PublicUser>;
}

export interface UserServiceDeps {
  readonly users: UserRepository;
  readonly policy: AccessPolicy;
  /** パスワードの預け先。 */
  readonly credentials: CredentialPort;
  readonly audit: AuditService;
  readonly clock: ClockPort;
  /** セッションの失効・現在のパスワードの確認と新しいセッションの発行（ログイン。AuthPort の一部）。 */
  readonly sessions: Pick<AuthPort, 'login' | 'revokeSessionsOf' | 'verifyAccessToken'>;
  /** 新しいセッションが有効になるのを待つ間隔（ミリ秒）の待ち。既定は、実際の待ち（テストで差し替える）。 */
  readonly delay?: (milliseconds: number) => Promise<void>;
  readonly pushSubscriptions: PushSubscriptionRepository;
  /** ユーザーを削除したときに、閲覧の割り当て（ハウスごと）から外す。 */
  readonly facilityAccess: FacilityAccessRepository;
}

/** パスワードのハッシュ・版を含まない形（変更履歴用）。 */
function toPublicUser(user: UserRecord): PublicUser {
  return {
    userId: user.userId,
    userName: user.userName,
    role: user.role,
    ...omitUndefined({ lastLoginAt: user.lastLoginAt }),
  };
}

/** 記録の版（版のない記録は 0）。 */
function versionOf(user: UserRecord): number {
  return user.version ?? 0;
}

/** 応答用（パスワードのハッシュを含まない。更新で送り返す版を含む）。 */
function toResponseUser(user: UserRecord): PublicUser {
  return { ...toPublicUser(user), version: versionOf(user) };
}

const REFUSE_DEMOTION =
  'ユーザーを管理できる利用者が、1人もいなくなるため、このロールには変更できません。';
const REFUSE_DELETION =
  'ユーザーを管理できる利用者が、1人もいなくなるため、このユーザーは削除できません。';

export function createUserService(deps: UserServiceDeps): UserService {
  const { users, policy, credentials, audit, clock, sessions, pushSubscriptions, facilityAccess } =
    deps;
  const delay = deps.delay ?? wait;

  function assertKnownRole(role: string): void {
    if (!policy.isKnownRole(role)) {
      throw validationError([{ name: 'role', message: '定義されていないロールです。' }]);
    }
  }

  /**
   * ユーザー管理の権限を持つ利用者が、1人も残らなくなる変更（最後の管理者の、権限のないロールへの変更・削除）の、証人を選ぶ。
   * 残る管理者が 1 人もいなければ、拒否する。画面からは回復できなくなる（初期ユーザーの作成は、ユーザーが0人のときだけ）ため（V-010）。
   * 証人は、書き込みと同じ不可分な操作の中で、「読んだときのまま」（同時に、降格・削除されていない）ことを確かめる。
   * 2 人の管理者が、同時に互いを変更しても、証人の確認で、どちらか一方だけが成功する（両方が、「他にいる」と判断して、0 人にならない）。
   * 操作者が、残る管理者なら、操作者を優先する（操作者が降格・削除されていれば、書き込みは、競合になる）。
   */
  async function selectManagerWitness(
    excludedUserId: UserId,
    refusal: string,
    preferred?: UserId,
  ): Promise<UserVersionCheck> {
    const others = (await users.list()).filter(
      (user) => user.userId !== excludedUserId && policy.can(user.role, 'user:manage'),
    );
    const witness = others.find((user) => user.userId === preferred) ?? others[0];
    if (witness === undefined) {
      throw new AppError('CONFLICT', refusal);
    }
    return { userId: witness.userId, version: versionOf(witness) };
  }
  /**
   * 新しいパスワードで、ログインして、有効なセッションを返す。失効として扱われたら（直前の全セッションの失効と同じ秒の発行）、
   * 間を置いて、やり直す。やり直しても有効にならなければ、パスワードは変更済みのため、ログインし直す旨を伝える。
   */
  async function issueSession(
    userId: UserId,
    password: string,
    clientKey: string,
  ): Promise<AuthSession> {
    for (let retry = 0; retry <= NEW_SESSION_MAX_RETRIES; retry += 1) {
      const session = await sessions.login({ userId, password }, clientKey);
      if ((await sessions.verifyAccessToken(session.accessToken)) !== null) {
        return session;
      }
      if (retry < NEW_SESSION_MAX_RETRIES) {
        await delay(NEW_SESSION_RETRY_DELAY_MS);
      }
    }
    throw new AppError(
      'UNAUTHENTICATED',
      'パスワードを変更しました。新しいパスワードで、ログインし直してください。',
    );
  }

  /**
   * パスワードの再設定のあとの、セッションの失効。再設定は済んでいるため、失効に失敗しても、再設定は戻さない（順序は、再設定 → 失効）。
   * 失敗したら、利用者に返すエラー（パスワードは変更済み・もう一度行う旨）を返す。呼び出し側が、途中の失敗を変更履歴に残してから、投げる。
   * 同じ操作を、もう一度行えば、再設定も失効も、やり直せる。
   */
  async function revokeSessionsAfterPasswordReset(
    userId: UserId,
    options: Parameters<typeof sessions.revokeSessionsOf>[1] = {},
  ): Promise<AppError | undefined> {
    try {
      await sessions.revokeSessionsOf(userId, options);
      return undefined;
    } catch (error) {
      return new AppError(
        'SERVICE_UNAVAILABLE',
        'パスワードは変更済みですが、ほかの端末のログインを終了できませんでした。同じ操作を、もう一度行ってください。',
        { cause: error },
      );
    }
  }

  async function findUser(userId: UserId): Promise<UserRecord> {
    const found = await users.get(userId);
    if (found === undefined) {
      throw new AppError('NOT_FOUND', 'ユーザーが見つかりません。');
    }
    return found;
  }

  return {
    async list() {
      return {
        items: (await users.list()).map(toResponseUser),
        roles: [...policy.roleOptions()],
      };
    },

    async create(input, actor) {
      assertKnownRole(input.role);
      if ((await users.get(input.userId)) !== undefined) {
        throw conflictError('userId', '同じユーザーIDがすでに登録されています。');
      }
      const stored = await credentials.register(input.userId, input.password);
      const created: UserRecord = {
        userId: input.userId,
        userName: input.userName,
        role: input.role,
        ...stored,
        // 管理者が決めたパスワードは、一時のもの。本人が、最初のログインで、変更する（D-45）
        mustChangePassword: true,
        createdAt: clock.now().toISOString(),
      };
      try {
        await users.save(created);
      } catch (error) {
        // 記録を書けなかったら、預けた資格情報を戻す（記録のない資格情報を、残さない）。戻せなくても、元のエラーを返す
        await credentials.remove(created.userId).catch(() => undefined);
        throw error;
      }
      await audit.record({
        operation: 'CREATE',
        targetType: USER_TARGET_TYPE,
        targetId: created.userId,
        actor,
        after: toPublicUser(created),
      });
      return toResponseUser(created);
    },

    async update(userId, input, actor, options = {}) {
      const before = await findUser(userId);
      assertKnownRole(input.role);
      if (input.version !== undefined && input.version !== versionOf(before)) {
        // 画面が読んだあとに、別の更新が入った（パスワードの再設定などの、書き込みの前に、確かめる）
        throw new ConcurrencyConflictError();
      }
      const witness = policy.can(input.role, 'user:manage')
        ? undefined
        : await selectManagerWitness(userId, REFUSE_DEMOTION, actor);
      const stored =
        input.password === undefined ? {} : await credentials.reset(userId, input.password);
      const updated: UserRecord = {
        ...before,
        userName: input.userName,
        role: input.role,
        ...stored,
        // 管理者が、他の利用者のパスワードを再設定したら、再設定したパスワードも、一時のもの（D-45）。
        // 自分自身のパスワードは、自分で決めたため、強制しない
        ...(input.password !== undefined && userId !== actor ? { mustChangePassword: true } : {}),
      };
      const saved = await users.update(updated, versionOf(before), witness);
      const revocationFailure =
        input.password === undefined
          ? undefined
          : await revokeSessionsAfterPasswordReset(
              userId,
              userId === actor && options.currentAccessToken !== undefined
                ? { keepAccessToken: options.currentAccessToken }
                : {},
            );
      await audit.record({
        operation: 'UPDATE',
        targetType: USER_TARGET_TYPE,
        targetId: userId,
        actor,
        before: toPublicUser(before),
        after:
          revocationFailure === undefined
            ? toPublicUser(saved)
            : { ...toPublicUser(saved), ...PASSWORD_CHANGED_REVOCATION_FAILED },
      });
      if (revocationFailure !== undefined) {
        throw revocationFailure;
      }
      return toResponseUser(saved);
    },

    async updateOwnProfile(userId, input) {
      const before = await findUser(userId);
      const updated: UserRecord = { ...before, userName: input.userName };
      // 版つき（同時に、管理者が、ロールなどを変更していたら、それを、古い値で戻さない）
      const saved = await users.update(updated, versionOf(before));
      await audit.record({
        operation: 'UPDATE',
        targetType: USER_TARGET_TYPE,
        targetId: userId,
        actor: userId,
        before: toPublicUser(before),
        after: toPublicUser(saved),
      });
      return toResponseUser(saved);
    },

    async changeOwnPassword(userId, input, clientKey) {
      if (input.newPassword === input.currentPassword) {
        throw validationError([
          {
            name: 'newPassword',
            message: '新しいパスワードは、現在のパスワードと違うものにしてください。',
          },
        ]);
      }
      // 現在のパスワードの確認は、ログインと同じ手順（失敗は、接続元ごとの制限に数える）
      try {
        await sessions.login({ userId, password: input.currentPassword }, clientKey);
      } catch (error) {
        if (error instanceof AppError && error.code === 'UNAUTHENTICATED') {
          throw validationError([
            { name: 'currentPassword', message: '現在のパスワードが正しくありません。' },
          ]);
        }
        throw error;
      }
      const before = await findUser(userId);
      const stored = await credentials.reset(userId, input.newPassword);
      const updated: UserRecord = { ...before, ...stored, mustChangePassword: false };
      await users.save(updated);
      // 確認に使ったセッションを含め、すべてのセッションを失効し、新しいパスワードで、新しいセッションを作る
      // （Cognito は、端末ごとにセッションを選べないため、実装によらず、同じ動きにする）
      const revocationFailure = await revokeSessionsAfterPasswordReset(userId);
      // 失効に失敗したときは、新しいセッションを作らず、途中の失敗を残して、パスワードは変更済みの旨を返す
      const session =
        revocationFailure ?? (await issueSession(userId, input.newPassword, clientKey));
      await audit.record({
        operation: 'UPDATE',
        targetType: USER_TARGET_TYPE,
        targetId: userId,
        actor: userId,
        before: toPublicUser(before),
        // パスワード・ハッシュは、残さない。変更したことだけを示す
        after: {
          ...toPublicUser(updated),
          passwordChanged: true,
          ...(revocationFailure === undefined ? {} : PASSWORD_CHANGED_REVOCATION_FAILED),
        },
      });
      if (session instanceof AppError) {
        throw session;
      }
      return session;
    },

    async delete(userId, actor) {
      const before = await findUser(userId);
      if (userId === actor) {
        throw new AppError('CONFLICT', 'ログイン中のユーザー自身は削除できません。');
      }
      // 最後の管理者を消さない（残る管理者を、証人にする。証人が、同時に、降格・削除されたら、競合）
      const witness = policy.can(before.role, 'user:manage')
        ? await selectManagerWitness(userId, REFUSE_DELETION, actor)
        : undefined;
      // 資格情報を先に消す（記録だけが消え、資格情報が残る状態にしない。失敗したら、記録は残り、やり直せる）。
      // 記録の削除は、版つき（読んだあとに、別の更新が入っていたら、競合。資格情報は消えたままだが、記録は残るため、
      // 読み込み直して、もう一度削除できる）
      await credentials.remove(userId);
      await users.remove(userId, versionOf(before), witness);
      await sessions.revokeSessionsOf(userId);
      await pushSubscriptions.deleteByUser(userId);
      for (const record of await facilityAccess.list()) {
        if (record.userIds.includes(userId)) {
          await facilityAccess.save({
            ...record,
            userIds: record.userIds.filter((assigned) => assigned !== userId),
            // 版を進める（読んだ版で変更中の、閲覧割り当ての更新が、この変更を黙って消さないように）
            version: (record.version ?? 0) + 1,
          });
        }
      }
      await audit.record({
        operation: 'DELETE',
        targetType: USER_TARGET_TYPE,
        targetId: userId,
        actor,
        before: toPublicUser(before),
      });
    },
  };
}
