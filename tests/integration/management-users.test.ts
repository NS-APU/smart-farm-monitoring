/**
 * ユーザー管理の結合テスト（Hono アプリを `app.request` で呼び出す。UC-14）。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import { UserListResponseSchema } from '@smart-farm/shared/schemas/auth';
import { send } from '../support/send.ts';
import { createTestContext, errorOf, markPasswordChanged } from '../support/test-context.ts';

describe('ユーザー管理（UC-14。GET・POST・PUT・DELETE /users）', () => {
  const NEW_USER = {
    userId: 'worker-2',
    userName: '作業者2',
    password: 'Dummy-Passw0rd-new',
    role: 'general',
  };

  it('一覧は、ロールの選択肢つきで、パスワードのハッシュを含めずに返す', async () => {
    const context = await createTestContext();

    const body = UserListResponseSchema.parse(await (await send(context, 'GET', '/users')).json());

    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ userId: 'test-user', role: 'admin' });
    expect(body.items[0]?.lastLoginAt).toBeDefined();
    expect(body.roles).toEqual([
      { roleId: 'admin', name: '管理者' },
      { roleId: 'general', name: '一般' },
    ]);
    expect(JSON.stringify(body)).not.toContain('scrypt');
  });

  it('登録したユーザーは、そのパスワードでログインでき、変更履歴にパスワードを残さない', async () => {
    const context = await createTestContext();

    const response = await send(context, 'POST', '/users', NEW_USER);
    const login = await context.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: NEW_USER.userId, password: NEW_USER.password }),
    });

    expect(response.status).toBe(201);
    expect(login.status).toBe(200);
    const audit = JSON.stringify(await (await send(context, 'GET', '/audit-logs')).json());
    expect(audit).not.toContain(NEW_USER.password);
    expect(audit).not.toContain('scrypt');
  });

  it.each([
    ['ユーザーIDが重複', { ...NEW_USER, userId: 'test-user' }, 409, 'userId'],
    ['ユーザーIDの形式が不正', { ...NEW_USER, userId: 'bad id' }, 400, 'userId'],
    ['ユーザー名が空', { ...NEW_USER, userName: '' }, 400, 'userName'],
    ['パスワードが7文字（境界値）', { ...NEW_USER, password: 'Abcde1x' }, 400, 'password'],
    ['パスワードに数字がない', { ...NEW_USER, password: 'Abcdefghij' }, 400, 'password'],
    ['パスワードに英大文字がない', { ...NEW_USER, password: 'abcdefg1' }, 400, 'password'],
    ['パスワードに英小文字がない', { ...NEW_USER, password: 'ABCDEFG1' }, 400, 'password'],
    ['定義されていないロール', { ...NEW_USER, role: 'boss' }, 400, 'role'],
  ])('不正な登録（%s）は拒否する', async (_name, body, status, field) => {
    const context = await createTestContext();

    const response = await send(context, 'POST', '/users', body);

    expect(response.status).toBe(status);
    expect((await errorOf(response)).fields?.map((item) => item.name)).toContain(field);
  });

  it('パスワードが8文字（境界値）なら登録できる', async () => {
    const context = await createTestContext();

    expect(
      (await send(context, 'POST', '/users', { ...NEW_USER, password: 'Abcdef1x' })).status,
    ).toBe(201);
  });

  it('ユーザー名・ロールを変更でき、パスワードは指定したときだけ変わる', async () => {
    const context = await createTestContext({
      env: {
        ROLE_DEFINITIONS_JSON: JSON.stringify({
          admin: { name: '管理者', permissions: ['user:manage'] },
          general: { name: '一般', permissions: [] },
          viewer: { name: '閲覧者', permissions: [] },
        }),
      },
    });
    await send(context, 'POST', '/users', NEW_USER);
    const loginAs = (password: string) =>
      context.app.request('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: NEW_USER.userId, password }),
      });

    const renamed = await send(context, 'PUT', `/users/${NEW_USER.userId}`, {
      userName: '改名',
      role: 'viewer',
    });
    const repassworded = await send(context, 'PUT', `/users/${NEW_USER.userId}`, {
      userName: '改名',
      role: 'viewer',
      password: 'Dummy-Passw0rd-changed',
    });

    expect(renamed.status).toBe(200);
    expect(repassworded.status).toBe(200);
    expect((await loginAs(NEW_USER.password)).status).toBe(401);
    expect((await loginAs('Dummy-Passw0rd-changed')).status).toBe(200);
  });

  it.each([
    ['ユーザー名が空', { userName: '', role: 'general' }, 400],
    ['定義されていないロール', { userName: 'x', role: 'boss' }, 400],
    ['パスワードが条件を満たさない', { userName: 'x', role: 'general', password: 'short' }, 400],
  ])('変更の検証（%s）', async (_name, body, status) => {
    const context = await createTestContext();
    await send(context, 'POST', '/users', NEW_USER);

    expect((await send(context, 'PUT', `/users/${NEW_USER.userId}`, body)).status).toBe(status);
  });

  it('削除したユーザーは、次のリクエストから使えない。自分自身は削除できない。存在しなければ 404', async () => {
    const context = await createTestContext();
    await send(context, 'POST', '/users', NEW_USER);
    const login = await context.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: NEW_USER.userId, password: NEW_USER.password }),
    });
    const otherToken = ((await login.json()) as { accessToken: string }).accessToken;

    const self = await send(context, 'DELETE', '/users/test-user');
    const deleted = await send(context, 'DELETE', `/users/${NEW_USER.userId}`);
    const missing = await send(context, 'DELETE', `/users/${NEW_USER.userId}`);
    const afterDelete = await send(context, 'GET', '/equipment', undefined, otherToken);
    const missingUpdate = await send(context, 'PUT', '/users/nobody', {
      userName: 'x',
      role: 'general',
    });

    expect(self.status).toBe(409);
    expect(deleted.status).toBe(204);
    expect(missing.status).toBe(404);
    expect(afterDelete.status).toBe(401);
    expect(missingUpdate.status).toBe(404);
  });

  it('登録・変更・削除は、変更履歴に、変更したユーザーとともに残り、パスワード（平文・ハッシュ）は残らない', async () => {
    const context = await createTestContext();
    const password = 'Dummy-Passw0rd-audit';

    await send(context, 'POST', '/users', { ...NEW_USER, password });
    await send(context, 'PUT', `/users/${NEW_USER.userId}`, {
      userName: '改名',
      role: 'general',
      password: 'Dummy-Passw0rd-audit2',
    });
    await send(context, 'DELETE', `/users/${NEW_USER.userId}`);

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=user')).json(),
    );
    expect(audit.items.map((item) => item.operation).sort()).toEqual([
      'CREATE',
      'DELETE',
      'UPDATE',
    ]);
    for (const item of audit.items) {
      expect(item).toMatchObject({
        targetType: 'user',
        targetId: NEW_USER.userId,
        actor: 'test-user',
      });
    }
    const update = audit.items.find((item) => item.operation === 'UPDATE');
    expect(update?.before).toEqual({
      userId: NEW_USER.userId,
      userName: NEW_USER.userName,
      role: 'general',
    });
    expect(update?.after).toEqual({ userId: NEW_USER.userId, userName: '改名', role: 'general' });
    const text = JSON.stringify(audit);
    expect(text).not.toContain('Dummy-Passw0rd');
    expect(text).not.toContain('scrypt');
    expect(text).not.toContain('passwordHash');
  });

  it('ロールを変更すると、そのユーザーの発行済みのトークンにも、次のリクエストから、新しい権限が適用される', async () => {
    const context = await createTestContext({
      env: {
        ROLE_DEFINITIONS_JSON: JSON.stringify({
          admin: { name: '管理者', permissions: ['user:manage'] },
          general: { name: '一般', permissions: [] },
          viewer: { name: '閲覧者', permissions: [] },
        }),
      },
    });
    await send(context, 'POST', '/users', { ...NEW_USER, role: 'admin' });
    await markPasswordChanged(context, NEW_USER.userId);
    const login = await context.app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: NEW_USER.userId, password: NEW_USER.password }),
    });
    const token = ((await login.json()) as { accessToken: string }).accessToken;

    const before = await send(context, 'GET', '/users', undefined, token);
    await send(context, 'PUT', `/users/${NEW_USER.userId}`, {
      userName: '作業者2',
      role: 'viewer',
    });
    const after = await send(context, 'GET', '/users', undefined, token);

    expect(before.status).toBe(200);
    expect(after.status).toBe(403);
  });
});
