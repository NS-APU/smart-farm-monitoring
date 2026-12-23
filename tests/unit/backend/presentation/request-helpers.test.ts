/** リクエストの読み取りの補助（接続元のキー・通知 ID）のテスト。 */

import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { AppError } from '@smart-farm/shared/errors';
import type { AppEnv } from '../../../../src/backend/presentation/api-deps.ts';
import {
  clientKeyOf,
  notificationIdOf,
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
