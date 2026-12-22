/** 接続元の識別（正規化）のテスト。 */

import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { AppEnv } from '../../../../src/backend/presentation/api-deps.ts';
import {
  clientAddressOf,
  normalizeClientAddress,
} from '../../../../src/backend/presentation/client-address.ts';

describe('接続元の正規化', () => {
  it('IPv4 は、変えない', () => {
    expect(normalizeClientAddress('203.0.113.10')).toBe('203.0.113.10');
  });

  it('同じ /64 の別のアドレスは、同じ結果になる', () => {
    const first = normalizeClientAddress('2001:db8:1:2::1');
    expect(normalizeClientAddress('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(first);
    expect(normalizeClientAddress('2001:db8:1:2:ffff:ffff:ffff:ffff')).toBe(first);
  });

  it('異なる /64 は、別の結果になる', () => {
    expect(normalizeClientAddress('2001:db8:1:2::1')).not.toBe(
      normalizeClientAddress('2001:db8:1:3::1'),
    );
    expect(normalizeClientAddress('2001:db8:1:2::1')).not.toBe(
      normalizeClientAddress('2001:db9:1:2::1'),
    );
  });

  it.each([
    ['大文字・小文字', '2001:DB8:A:B::1', '2001:db8:a:b::1'],
    ['ゼロの省略', '2001:0db8:000a:000b:0:0:0:1', '2001:db8:a:b::1'],
    ['`::` の位置', '2001:db8:a:b:0:0:0:0', '2001:db8:a:b::'],
    ['`::` を使わない完全な表記', '2001:db8:a:b:1:2:3:4', '2001:db8:a:b::5'],
  ])('表記ゆれ（%s）は、同じ結果になる', (_name, address, equivalent) => {
    expect(normalizeClientAddress(address)).toBe(normalizeClientAddress(equivalent));
  });

  it('/64 の結果は、IPv6 の正規の形（ゼロの連続を `::` に）の /64 で表す', () => {
    expect(normalizeClientAddress('2001:DB8:0:0:0:0:0:1')).toBe('2001:db8::/64');
    expect(normalizeClientAddress('2001:db8:0:1:5::9')).toBe('2001:db8:0:1::/64');
    expect(normalizeClientAddress('::1')).toBe('::/64');
  });

  it.each([
    ['10 進の表記', '::ffff:192.0.2.1', '192.0.2.1'],
    ['16 進の表記', '::ffff:c000:201', '192.0.2.1'],
    ['大文字', '::FFFF:192.0.2.1', '192.0.2.1'],
    ['ゼロを展開した表記', '0:0:0:0:0:ffff:c000:0201', '192.0.2.1'],
  ])('IPv4 射影アドレス（%s）は、IPv4 に戻す', (_name, address, expected) => {
    expect(normalizeClientAddress(address)).toBe(expected);
  });

  it('IPv4 射影アドレスは、IPv4 の同じアドレスと、同じ結果になる', () => {
    expect(normalizeClientAddress('::ffff:203.0.113.10')).toBe(
      normalizeClientAddress('203.0.113.10'),
    );
  });

  it('IPv4 を埋め込んだ IPv6（射影以外）は、/64 でまとめる', () => {
    expect(normalizeClientAddress('64:ff9b::192.0.2.1')).toBe('64:ff9b::/64');
  });

  it('ゾーン ID は、外して正規化する', () => {
    expect(normalizeClientAddress('fe80::1%eth0')).toBe(normalizeClientAddress('fe80::2'));
  });

  it.each([
    ['空', ''],
    ['IP でない文字列', 'not-an-ip'],
    ['ポート付き', '203.0.113.10:8080'],
    ['区画が多すぎる', '1:2:3:4:5:6:7:8:9'],
    ['`::` が 2 つ', '1::2::3'],
    ['長すぎる区画', '12345::1'],
    ['範囲外の IPv4', '256.0.0.1'],
    ['空のゾーン ID', 'fe80::1%'],
  ])('IP として正しくない値（%s）は、使わない', (_name, address) => {
    expect(normalizeClientAddress(address)).toBeUndefined();
  });
});

describe('接続元の決定（ヘッダー）', () => {
  async function addressFor(headers: Record<string, string>): Promise<string | undefined> {
    const app = new Hono<AppEnv>();
    let address: string | undefined;
    app.get('/x', (c) => {
      address = clientAddressOf(c, 0, 'x-sfm-viewer-ip');
      return c.text('ok');
    });
    await app.request('/x', { headers });
    return address;
  }

  it('接続元のヘッダーの IPv6 は、/64 にまとめる', async () => {
    const first = await addressFor({ 'x-sfm-viewer-ip': '2001:db8:1:2::1' });
    const second = await addressFor({ 'x-sfm-viewer-ip': '2001:DB8:1:2:0:0:0:ffff' });
    expect(first).toBe('2001:db8:1:2::/64');
    expect(second).toBe(first);
  });

  it('接続元のヘッダーの IPv4 射影アドレスは、IPv4 に戻す', async () => {
    expect(await addressFor({ 'x-sfm-viewer-ip': '::ffff:192.0.2.1' })).toBe('192.0.2.1');
  });

  it('接続元のヘッダーが IP でなければ、使わない', async () => {
    expect(await addressFor({ 'x-sfm-viewer-ip': 'not-an-ip' })).toBeUndefined();
  });
});

describe('接続元の決定（Lambda のイベント・転送ヘッダー）', () => {
  async function addressFor(options: {
    readonly trustedProxyHops: number;
    readonly headers?: Record<string, string>;
    readonly env?: unknown;
  }): Promise<string | undefined> {
    const app = new Hono<AppEnv>();
    let address: string | undefined;
    app.get('/x', (c) => {
      address = clientAddressOf(c, options.trustedProxyHops, 'x-sfm-viewer-ip');
      return c.text('ok');
    });
    await app.request('/x', { headers: options.headers ?? {} }, options.env);
    return address;
  }

  it('Lambda のイベントの接続元（REST API の形）も、正規化して使う', async () => {
    const env = { event: { requestContext: { identity: { sourceIp: '2001:db8:1:2::9' } } } };
    expect(await addressFor({ trustedProxyHops: 0, env })).toBe('2001:db8:1:2::/64');
  });

  it('Lambda のイベントの接続元（HTTP API の形）も、正規化して使う', async () => {
    const env = { event: { requestContext: { http: { sourceIp: '::ffff:192.0.2.7' } } } };
    expect(await addressFor({ trustedProxyHops: 0, env })).toBe('192.0.2.7');
  });

  it('信頼するプロキシの段数を指定しても、転送ヘッダーがなければ、ほかの取得元を使う', async () => {
    const env = { event: { requestContext: { http: { sourceIp: '192.0.2.8' } } } };
    expect(await addressFor({ trustedProxyHops: 1, env })).toBe('192.0.2.8');
  });

  it('信頼するプロキシの段数の分だけ、末尾から数えた転送ヘッダーの値を、正規化して使う', async () => {
    const headers = { 'x-forwarded-for': '198.51.100.1, 2001:db8:3:4::5' };
    expect(await addressFor({ trustedProxyHops: 1, headers })).toBe('2001:db8:3:4::/64');
  });
});
