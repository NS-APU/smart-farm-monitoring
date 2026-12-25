/**
 * パスワード再設定の途中失敗。
 * パスワードの再設定は済み、セッションの失効だけが失敗したとき、利用者には、パスワードが変更済みであることを伝え、
 * 変更履歴には、途中の失敗（パスワードは変更済み・失効に失敗）を残す。
 */

import { describe, expect, it } from 'vitest';
import { AppError } from '@smart-farm/shared/errors';
import { toUserId } from '@smart-farm/shared/schemas/common';
import {
  createAccessPolicy,
  DEFAULT_ROLE_CONFIG,
} from '../../../../src/backend/application/auth/access-policy.ts';
import { createUserService } from '../../../../src/backend/application/auth/user-service.ts';
import { createAuditService } from '../../../../src/backend/application/audit/audit-service.ts';
import { NULL_LOGGER } from '../../../../src/backend/application/ports/logger-port.ts';
import type { AuthSession } from '../../../../src/backend/application/ports/auth-port.ts';
import { createControllableClock } from '../../../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../../../src/backend/infrastructure/local/local-repositories.ts';

const NOW = new Date('2026-10-09T03:00:00.000Z');
const ADMIN = toUserId('admin-1');
const MEMBER = toUserId('member-1');
const CURRENT = 'Dummy-Passw0rd-cur';
const NEXT = 'Dummy-Passw0rd-new';

function sessionOf(token: string): AuthSession {
  return {
    accessToken: token,
    refreshToken: `refresh-${token}`,
    accessTokenExpiresAt: new Date(NOW.getTime() + 1_800_000),
    refreshTokenExpiresAt: new Date(NOW.getTime() + 604_800_000),
    principal: { userId: MEMBER, userName: '利用者', role: 'general', mustChangePassword: false },
  };
}

/** セッションの失効（revokeSessionsOf）が、必ず失敗する構成。 */
async function build() {
  const clock = createControllableClock(NOW);
  clock.freeze(NOW);
  const { repositories } = createLocalRepositories();
  for (const [userId, role] of [
    [ADMIN, 'admin'],
    [MEMBER, 'general'],
  ] as const) {
    await repositories.users.save({
      userId,
      userName: userId,
      role,
      mustChangePassword: false,
      createdAt: NOW.toISOString(),
    });
  }
  const resetCalls: string[] = [];
  const audit = createAuditService({
    auditLogs: repositories.auditLogs,
    users: repositories.users,
    clock,
    ids: createSequentialIdGenerator('audit'),
    logger: NULL_LOGGER,
  });
  const service = createUserService({
    users: repositories.users,
    policy: createAccessPolicy(DEFAULT_ROLE_CONFIG),
    credentials: {
      register: () => Promise.resolve({}),
      reset(userId) {
        resetCalls.push(userId);
        return Promise.resolve({});
      },
      remove: () => Promise.resolve(),
    },
    audit,
    clock,
    sessions: {
      login: (credentials) =>
        credentials.password === CURRENT
          ? Promise.resolve(sessionOf('current'))
          : Promise.resolve(sessionOf('new')),
      revokeSessionsOf: () => Promise.reject(new Error('cognito unavailable')),
      verifyAccessToken: () => Promise.resolve(sessionOf('new').principal),
    },
    pushSubscriptions: repositories.pushSubscriptions,
    facilityAccess: repositories.facilityAccess,
  });
  return { service, users: repositories.users, audit, resetCalls };
}

async function expectPasswordChangedError(promise: Promise<unknown>): Promise<void> {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe('SERVICE_UNAVAILABLE');
  expect((error as AppError).message).toContain('パスワードは変更済み');
  expect((error as AppError).message).toContain('もう一度');
  // 内部のエラーの内容は、メッセージに含めない
  expect((error as AppError).message).not.toContain('cognito');
}

describe('パスワード再設定で、セッションの失効だけが失敗したとき', () => {
  it('管理者による再設定: パスワードは変更済みである旨のエラーを返し、変更履歴に、途中の失敗を残す', async () => {
    const { service, users, audit, resetCalls } = await build();

    await expectPasswordChangedError(
      service.update(MEMBER, { userName: '利用者', role: 'general', password: NEXT }, ADMIN),
    );

    expect(resetCalls).toEqual([MEMBER]);
    // 記録は、再設定の結果（変更が必要な旨）を反映している
    expect((await users.get(MEMBER))?.mustChangePassword).toBe(true);
    const entries = (await audit.list({ operation: 'UPDATE', limit: 10 })).items;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.actor).toBe(ADMIN);
    expect(entries[0]?.after).toMatchObject({
      userId: MEMBER,
      passwordChanged: true,
      sessionRevocationFailed: true,
    });
  });

  it('管理者による再設定: パスワードを変えない更新では、履歴に、途中の失敗を含めない', async () => {
    const { service, audit } = await build();
    await service.update(MEMBER, { userName: '改名後', role: 'general' }, ADMIN);

    const entry = (await audit.list({ operation: 'UPDATE', limit: 10 })).items[0];
    expect(entry?.after).not.toHaveProperty('sessionRevocationFailed');
  });

  it('本人によるパスワード変更: パスワードは変更済みである旨のエラーを返し、変更履歴に、途中の失敗を残す', async () => {
    const { service, users, audit } = await build();

    await expectPasswordChangedError(
      service.changeOwnPassword(
        MEMBER,
        { currentPassword: CURRENT, newPassword: NEXT },
        'client-a',
      ),
    );

    expect((await users.get(MEMBER))?.mustChangePassword).toBe(false);
    const entries = (await audit.list({ operation: 'UPDATE', limit: 10 })).items;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.actor).toBe(MEMBER);
    expect(entries[0]?.after).toMatchObject({
      passwordChanged: true,
      sessionRevocationFailed: true,
    });
  });
});
