/**
 * セキュリティの強化（レビュー V-001・V-004〜V-009）の結合テスト。
 * 開発用 API の既定無効、ユーザー削除・パスワード再設定時のセッションと Web Push 購読の失効、
 * 接続元の識別（信頼するプロキシの設定）、入力の長さの上限。
 */

import { describe, expect, it } from 'vitest';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { LOGIN_FAILURE_LIMIT } from '../../src/backend/infrastructure/local/local-auth.ts';
import { ORIGIN_SECRET_HEADER } from '../../src/backend/presentation/origin-guard.ts';
import { loginAs, loginRaw } from '../support/auth.ts';
import {
  createTestContext,
  markPasswordChanged,
  TEST_USER,
  type TestContext,
} from '../support/test-context.ts';

const NEW_USER = {
  userId: 'worker-2',
  userName: '作業者2',
  password: 'Dummy-Passw0rd-new',
  role: 'general',
};
const JSON_HEADERS = { 'content-type': 'application/json' };
// CLIENT_IP_HEADER は、オリジン秘密の検証と一緒に使う。CloudFront が付ける秘密のヘッダーを、呼び出しに付ける
const ORIGIN_SECRET = 'dummyOriginSecret0123456789abcdefABCDEF';
const FROM_CDN = { [ORIGIN_SECRET_HEADER]: ORIGIN_SECRET };

async function createWorker(context: TestContext) {
  await context.request('/users', { method: 'POST', body: NEW_USER });
  await markPasswordChanged(context, NEW_USER.userId);
  return loginAs(context, NEW_USER.userId, NEW_USER.password);
}

describe('開発用 API の有効化（V-001・V-143）', () => {
  it('環境変数で明示しなければ、開発用 API を登録しない（ログイン済みでも 404）', async () => {
    const context = await createTestContext({ env: { DEV_API_ENABLED: 'false' } });

    const response = await context.request('/dev/clock');

    expect(response.status).toBe(404);
    expect(context.container.dev).toBeUndefined();
  });

  it('DEV_API_ENABLED=true と明示すると、ローカル・テストでは有効になる', async () => {
    const context = await createTestContext({ env: { DEV_API_ENABLED: 'true' } });

    expect((await context.request('/dev/clock')).status).toBe(200);
  });
});

describe('ユーザー削除・パスワード再設定とセッション（V-004・V-005・V-006）', () => {
  it('ユーザーを削除すると、そのユーザーの Web Push の購読も削除する', async () => {
    const context = await createTestContext({ env: { WEB_PUSH_PUBLIC_KEY: 'dummy-public-key' } });
    const session = await createWorker(context);
    await context.request('/push-subscription', {
      method: 'PUT',
      token: session.accessToken,
      body: { endpoint: 'https://push.example.invalid/worker-2' },
    });
    const subscriptions = context.container.repositories.pushSubscriptions;
    expect(await subscriptions.listByUser(toUserId(NEW_USER.userId))).toHaveLength(1);

    const deleted = await context.request(`/users/${NEW_USER.userId}`, { method: 'DELETE' });

    expect(deleted.status).toBe(204);
    expect(await subscriptions.listByUser(toUserId(NEW_USER.userId))).toEqual([]);
    expect(await subscriptions.listActive()).toEqual([]);
  });

  it('削除したユーザーと同じIDで再登録しても、削除前のアクセス・リフレッシュトークンは使えない', async () => {
    const context = await createTestContext();
    const before = await createWorker(context);
    await context.request(`/users/${NEW_USER.userId}`, { method: 'DELETE' });

    await context.request('/users', { method: 'POST', body: NEW_USER });

    const withOldAccess = await context.request('/equipment', { token: before.accessToken });
    const withOldRefresh = await context.app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ refreshToken: before.refreshToken }),
    });
    expect(withOldAccess.status).toBe(401);
    expect(withOldRefresh.status).toBe(401);
    expect((await loginRaw(context, NEW_USER.userId, NEW_USER.password)).status).toBe(200);
  });

  it('パスワードを再設定すると、発行済みのアクセス・リフレッシュトークンを失効する', async () => {
    const context = await createTestContext();
    const before = await createWorker(context);

    const reset = await context.request(`/users/${NEW_USER.userId}`, {
      method: 'PUT',
      body: { userName: NEW_USER.userName, role: 'general', password: 'Dummy-Passw0rd-reset' },
    });

    expect(reset.status).toBe(200);
    expect((await context.request('/equipment', { token: before.accessToken })).status).toBe(401);
    const refresh = await context.app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ refreshToken: before.refreshToken }),
    });
    expect(refresh.status).toBe(401);
    expect((await loginRaw(context, NEW_USER.userId, NEW_USER.password)).status).toBe(401);
    expect((await loginRaw(context, NEW_USER.userId, 'Dummy-Passw0rd-reset')).status).toBe(200);
  });

  it('パスワードを変えない更新（名称・ロール）では、セッションを失効しない', async () => {
    const context = await createTestContext();
    const before = await createWorker(context);

    await context.request(`/users/${NEW_USER.userId}`, {
      method: 'PUT',
      body: { userName: '改名', role: 'general' },
    });

    expect((await context.request('/equipment', { token: before.accessToken })).status).toBe(200);
  });

  it('自分のパスワードを再設定した場合、操作に使った現在のセッションだけを残し、ほかのセッションは失効する', async () => {
    const context = await createTestContext();
    const current = await loginAs(context, TEST_USER.userId, TEST_USER.password);
    const other = await loginAs(context, TEST_USER.userId, TEST_USER.password);

    const reset = await context.request(`/users/${TEST_USER.userId}`, {
      method: 'PUT',
      token: current.accessToken,
      body: { userName: TEST_USER.userName, role: 'admin', password: 'Dummy-Passw0rd-self' },
    });

    expect(reset.status).toBe(200);
    expect((await context.request('/equipment', { token: current.accessToken })).status).toBe(200);
    expect((await context.request('/equipment', { token: other.accessToken })).status).toBe(401);
  });
});

describe('ログインの試行回数の制限は、環境変数で変えられる（D-44）', () => {
  const OTHER = { 'x-forwarded-for': '198.51.100.1' };

  it('LOGIN_FAILURE_LIMIT=2・LOGIN_FAILURE_WINDOW_MINUTES=1: 2 回の失敗で拒否（429）し、1 分後に、再び試行できる', async () => {
    const context = await createTestContext({
      env: { LOGIN_FAILURE_LIMIT: '2', LOGIN_FAILURE_WINDOW_MINUTES: '1' },
    });

    expect((await loginRaw(context, TEST_USER.userId, 'Wrong-Passw0rd-x', OTHER)).status).toBe(401);
    expect((await loginRaw(context, TEST_USER.userId, 'Wrong-Passw0rd-x', OTHER)).status).toBe(401);
    const blocked = await loginRaw(context, TEST_USER.userId, TEST_USER.password, OTHER);
    context.clock.advance(60_000 + 1);
    const after = await loginRaw(context, TEST_USER.userId, TEST_USER.password, OTHER);

    expect(blocked.status).toBe(429);
    expect(after.status).toBe(200);
  });

  it('回数を緩める（LOGIN_FAILURE_LIMIT=8）と、既定の 5 回を超えても、拒否しない。8 回で拒否する', async () => {
    const context = await createTestContext({ env: { LOGIN_FAILURE_LIMIT: '8' } });
    for (let count = 0; count < 7; count += 1) {
      expect((await loginRaw(context, TEST_USER.userId, 'Wrong-Passw0rd-x', OTHER)).status).toBe(
        401,
      );
    }

    expect((await loginRaw(context, TEST_USER.userId, 'Wrong-Passw0rd-x', OTHER)).status).toBe(401);

    expect((await loginRaw(context, TEST_USER.userId, TEST_USER.password, OTHER)).status).toBe(429);
  });
});

describe('接続元の識別（V-007・V-008。ログインの試行回数の制限）', () => {
  async function failLogins(
    context: TestContext,
    userId: string,
    headersOf: (index: number) => Readonly<Record<string, string>>,
  ) {
    for (let index = 0; index < LOGIN_FAILURE_LIMIT; index += 1) {
      expect((await loginRaw(context, userId, 'Wrong-Passw0rd-x', headersOf(index))).status).toBe(
        401,
      );
    }
  }

  it('既定（信頼するプロキシなし）では、X-Forwarded-For を信頼せず、値を変えても制限を回避できない', async () => {
    const context = await createTestContext();

    await failLogins(context, TEST_USER.userId, (index) => ({
      'x-forwarded-for': `198.51.100.${String(index + 1)}`,
    }));

    const blocked = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      'x-forwarded-for': '198.51.100.200',
    });
    expect(blocked.status).toBe(429);
  });

  it('信頼するプロキシが1段のとき、末尾（プロキシが付けた値）を接続元にし、先頭の偽装では回避できない', async () => {
    const context = await createTestContext({ env: { TRUSTED_PROXY_HOPS: '1' } });

    await failLogins(context, TEST_USER.userId, (index) => ({
      'x-forwarded-for': `203.0.113.${String(index + 1)}, 192.0.2.10`,
    }));

    const spoofed = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      'x-forwarded-for': '203.0.113.99, 192.0.2.10',
    });
    const otherClient = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      'x-forwarded-for': '203.0.113.1, 192.0.2.11',
    });
    expect(spoofed.status).toBe(429);
    expect(otherClient.status).toBe(200);
  });

  it('信頼するプロキシの段数より、ヘッダーの値が少ない場合は、ヘッダーを使わない', async () => {
    const context = await createTestContext({ env: { TRUSTED_PROXY_HOPS: '2' } });

    await failLogins(context, TEST_USER.userId, (index) => ({
      'x-forwarded-for': `198.51.100.${String(index + 1)}`,
    }));

    const blocked = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      'x-forwarded-for': '198.51.100.250',
    });
    expect(blocked.status).toBe(429);
  });

  it('接続元のヘッダー（CLIENT_IP_HEADER）を指定したとき、そのヘッダーの IP を接続元にする。X-Forwarded-For が変わっても、回避できない', async () => {
    const context = await createTestContext({
      env: {
        CLIENT_IP_HEADER: 'x-sfm-viewer-ip',
        TRUSTED_PROXY_HOPS: '1',
        ORIGIN_VERIFY_SECRET: ORIGIN_SECRET,
      },
    });

    await failLogins(context, TEST_USER.userId, (index) => ({
      ...FROM_CDN,
      'x-sfm-viewer-ip': '203.0.113.10',
      'x-forwarded-for': `198.51.100.${String(index + 1)}`,
    }));

    const blocked = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      ...FROM_CDN,
      'x-sfm-viewer-ip': '203.0.113.10',
      'x-forwarded-for': '198.51.100.200',
    });
    const otherClient = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      ...FROM_CDN,
      'x-sfm-viewer-ip': '2001:db8::11',
      'x-forwarded-for': '198.51.100.1',
    });
    expect(blocked.status).toBe(429);
    expect(otherClient.status).toBe(200);
  });

  it('接続元が IPv6 のとき、同じ /64 の別のアドレスや表記を使っても、制限を回避できない。別の /64 は、影響を受けない', async () => {
    const context = await createTestContext({
      env: { CLIENT_IP_HEADER: 'x-sfm-viewer-ip', ORIGIN_VERIFY_SECRET: ORIGIN_SECRET },
    });

    await failLogins(context, TEST_USER.userId, (index) => ({
      ...FROM_CDN,
      'x-sfm-viewer-ip': `2001:db8:1:2::${(index + 1).toString(16)}`,
    }));

    const sameSubnet = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      ...FROM_CDN,
      'x-sfm-viewer-ip': '2001:DB8:1:2:abcd:0:0:1',
    });
    const otherSubnet = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      ...FROM_CDN,
      'x-sfm-viewer-ip': '2001:db8:1:3::1',
    });
    expect(sameSubnet.status).toBe(429);
    expect(otherSubnet.status).toBe(200);
  });

  it('接続元のヘッダーの値が IP でないときは、使わず、ユーザーID単位に切り替える（偽の値で、回避できない）', async () => {
    const context = await createTestContext({
      env: { CLIENT_IP_HEADER: 'x-sfm-viewer-ip', ORIGIN_VERIFY_SECRET: ORIGIN_SECRET },
    });

    await failLogins(context, TEST_USER.userId, (index) => ({
      ...FROM_CDN,
      'x-sfm-viewer-ip': `not-an-ip-${String(index)}`,
    }));

    const blocked = await loginRaw(context, TEST_USER.userId, TEST_USER.password, {
      ...FROM_CDN,
      'x-sfm-viewer-ip': 'not-an-ip-other',
    });
    expect(blocked.status).toBe(429);
  });

  it('接続元を取得できない環境では、ユーザーID単位で数え、1人の失敗がほかの利用者のログインを止めない', async () => {
    const context = await createTestContext();
    await context.request('/users', { method: 'POST', body: NEW_USER });

    await failLogins(context, NEW_USER.userId, () => ({}));

    const lockedUser = await loginRaw(context, NEW_USER.userId, NEW_USER.password);
    const otherUser = await loginRaw(context, TEST_USER.userId, TEST_USER.password);
    expect(lockedUser.status).toBe(429);
    expect(otherUser.status).toBe(200);
  });
});

describe('入力の長さの上限（V-009）', () => {
  it('パスワード・リフレッシュトークン・ユーザーIDが長すぎる場合は、検証せずに 400 にする', async () => {
    const context = await createTestContext();

    const longPassword = await loginRaw(context, TEST_USER.userId, 'A'.repeat(129));
    const longUserId = await loginRaw(context, 'a'.repeat(101), TEST_USER.password);
    const longRefresh = await context.app.request('/api/v1/auth/refresh', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ refreshToken: 'x'.repeat(4097) }),
    });

    expect(longPassword.status).toBe(400);
    expect(longUserId.status).toBe(400);
    expect(longRefresh.status).toBe(400);
  });

  it('リフレッシュトークンは、4096 文字まで、検証に進む（Cognito のトークンは、1,000 文字を超える）', async () => {
    const context = await createTestContext();
    const refresh = (refreshToken: string) =>
      context.app.request('/api/v1/auth/refresh', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ refreshToken }),
      });

    const atLimit = await refresh('x'.repeat(4096));
    const overLimit = await refresh('x'.repeat(4097));

    // 上限の内側は、入力の検証を通り、無効なトークンとして拒否される（401）。外側は、検証せずに拒否される（400）
    expect(atLimit.status).toBe(401);
    expect(overLimit.status).toBe(400);
  });

  it('ユーザー登録・再設定のパスワードにも上限がある', async () => {
    const context = await createTestContext();

    const created = await context.request('/users', {
      method: 'POST',
      body: { ...NEW_USER, password: `Aa1${'x'.repeat(130)}` },
    });

    expect(created.status).toBe(400);
  });
});
