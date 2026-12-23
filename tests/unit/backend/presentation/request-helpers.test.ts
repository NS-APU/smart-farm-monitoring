/** リクエストの読み取りの補助（接続元のキー・通知 ID）のテスト。 */

import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { AppError } from '@smart-farm/shared/errors';
import type { AppEnv } from '../../../../src/backend/presentation/api-deps.ts';
import {
  clientKeyOf,
  notificationIdOf,
  scopeOfRequest,
} from '../../../../src/backend/presentation/request-helpers.ts';

describe('接続元のキー', () => {
  const deps = { trustedProxyHops: 0, clientIpHeader: 'x-sfm-viewer-ip' };

  async function keyFor(headers: Record<string, string>): Promise<string> {
    const app = new Hono<AppEnv>();
    let key = '';
    app.get('/x', (c) => {
      key = clientKeyOf(c, deps, 'user-a');
      return c.text('ok');
    });
    await app.request('/x', { headers });
    return key;
  }

  it('接続元を取得できれば、正規化した接続元をキーにする', async () => {
    expect(await keyFor({ 'x-sfm-viewer-ip': '2001:db8:1:2::1' })).toBe('2001:db8:1:2::/64');
  });

  it('接続元を取得できなければ、ユーザー ID 単位のキーにする', async () => {
    expect(await keyFor({})).toBe('user-without-address:user-a');
    expect(await keyFor({ 'x-sfm-viewer-ip': 'not-an-ip' })).toBe('user-without-address:user-a');
  });
});

describe('パスの通知 ID', () => {
  async function run(path: string): Promise<{ id?: string; error?: unknown }> {
    const app = new Hono<AppEnv>();
    const result: { id?: string; error?: unknown } = {};
    app.get('/n/:notificationId', (c) => {
      try {
        result.id = notificationIdOf(c);
      } catch (error) {
        result.error = error;
      }
      return c.text('ok');
    });
    await app.request(path);
    return result;
  }

  it('正しい通知 ID は、そのまま返す', async () => {
    expect((await run('/n/NT-001')).id).toBe('NT-001');
  });

  it('長すぎる通知 ID は、入力の検証エラーにする', async () => {
    const { error } = await run(`/n/${'a'.repeat(101)}`);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('VALIDATION_ERROR');
  });
});

describe('リクエストの閲覧範囲', () => {
  const USER = { userId: 'user-a', permissions: [] };

  async function run(handler: (c: Parameters<typeof scopeOfRequest>[0]) => Promise<void>) {
    const app = new Hono<AppEnv>();
    app.use('*', async (c, next) => {
      // 認証は、リクエストごとに、新しい利用者のオブジェクトを返す
      c.set('user', { ...USER } as never);
      await next();
    });
    app.get('/x', async (c) => {
      await handler(c);
      return c.text('ok');
    });
    await app.request('/x');
  }

  it('同じリクエストの中では、閲覧範囲を 1 回だけ求めて、使い回す', async () => {
    const scopeOf = vi.fn().mockResolvedValue({ kind: 'all' });

    await run(async (c) => {
      await scopeOfRequest(c, { facilityScope: { scopeOf } });
      await scopeOfRequest(c, { facilityScope: { scopeOf } });
    });

    expect(scopeOf).toHaveBeenCalledTimes(1);
  });

  it('リクエストをまたいでは、使い回さない（割り当ての変更を、次のリクエストから反映する）', async () => {
    const scopeOf = vi.fn().mockResolvedValue({ kind: 'all' });

    await run((c) => scopeOfRequest(c, { facilityScope: { scopeOf } }).then(() => undefined));
    await run((c) => scopeOfRequest(c, { facilityScope: { scopeOf } }).then(() => undefined));

    expect(scopeOf).toHaveBeenCalledTimes(2);
  });
});
