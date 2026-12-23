/**
 * 農業情報基盤の連携先の設定（接続先・テナント名・context の URL。ADR-0024）の検証の単体テスト。
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FEDERATION_TENANT,
  FederationSettingsResponseSchema,
  FederationSettingsSchema,
  FederationSettingsUpdateRequestSchema,
  FederationTestResponseSchema,
  parseFederationEndpoint,
} from '../../../src/shared/schemas/federation-connection.ts';

describe('parseFederationEndpoint（接続先の URL）', () => {
  it('https の URL を、プロトコル・ホスト・ポート・基準のパスに分ける（末尾の / は取り除く）', () => {
    expect(parseFederationEndpoint('https://platform.example.test/api/orion/ngsi-ld/v1/')).toEqual({
      protocol: 'HTTPS',
      host: 'platform.example.test',
      basePath: '/api/orion/ngsi-ld/v1',
    });
  });

  it('http・ポートの指定・パスなしも、受け付ける', () => {
    expect(parseFederationEndpoint('http://platform.example.test:1026')).toEqual({
      protocol: 'HTTP',
      host: 'platform.example.test',
      port: 1026,
      basePath: '',
    });
  });

  it.each([
    ['IPv4', 'http://192.0.2.10:1026/v1', '192.0.2.10'],
    ['IPv6', 'http://[2001:db8::1]/v1', '[2001:db8::1]'],
    ['短い名前', 'http://platform/v1', 'platform'],
    ['大文字（小文字にする）', 'https://Platform.Example.Test/v1', 'platform.example.test'],
  ])('ホストが %s でも、受け付ける', (_name, value, host) => {
    expect(parseFederationEndpoint(value)?.host).toBe(host);
  });

  it.each([
    ['空', ''],
    ['スキームがない', 'platform.example.test/v1'],
    ['http・https 以外', 'ftp://platform.example.test/v1'],
    ['認証情報つき', 'https://user:dummy-pass@platform.example.test/v1'],
    ['クエリつき', 'https://platform.example.test/v1?a=1'],
    ['フラグメントつき', 'https://platform.example.test/v1#top'],
    ['ホストがない', 'https:///v1'],
    ['空白を含む', 'https://platform.example.test/v 1'],
    ['長すぎる', `https://platform.example.test/${'a'.repeat(2100)}`],
    ['ホストの空のラベル', 'https://a..b/'],
    ['ホストの先頭がハイフン', 'https://-a.example/'],
    ['ホストが 256 以上を含む IPv4', 'https://256.1.1.1/'],
    ['ホストが 10 進の整数の IP', 'https://2130706433/'],
    ['ホストが IPv6 でない角括弧', 'https://[abc]/'],
  ])('不正な URL（%s）は、undefined', (_name, value) => {
    expect(parseFederationEndpoint(value)).toBeUndefined();
  });
});

describe('FederationSettingsSchema（テナント名・context の URL・有効／無効）', () => {
  it('既定のテナント名は smart_farm_monitoring', () => {
    expect(DEFAULT_FEDERATION_TENANT).toBe('smart_farm_monitoring');
  });

  it('正しい設定を受け付ける', () => {
    const parsed = FederationSettingsSchema.safeParse({
      tenant: 'smart_farm_monitoring',
      contextUrl: 'https://raw.githubusercontent.com/example/repo/develop/context.jsonld',
      enabled: true,
    });
    expect(parsed.success).toBe(true);
  });

  it.each([
    ['テナントが大文字', { tenant: 'Smart', contextUrl: 'https://example.test/c.jsonld' }],
    ['テナントが数字で始まる', { tenant: '1abc', contextUrl: 'https://example.test/c.jsonld' }],
    ['テナントが空', { tenant: '', contextUrl: 'https://example.test/c.jsonld' }],
    ['テナントが長すぎる', { tenant: 'a'.repeat(65), contextUrl: 'https://example.test/c.jsonld' }],
    ['context が URL でない', { tenant: 'abc', contextUrl: 'not-a-url' }],
    ['context が http・https 以外', { tenant: 'abc', contextUrl: 'file:///etc/passwd' }],
    ['context に認証情報', { tenant: 'abc', contextUrl: 'https://u:p@example.test/c.jsonld' }],
  ])('不正な設定（%s）は、拒否する', (_name, override) => {
    expect(FederationSettingsSchema.safeParse({ enabled: true, ...override }).success).toBe(false);
  });
});

describe('連携先の設定の更新・応答のスキーマ（SC-11。ADR-0024）', () => {
  const settings = {
    tenant: 'smart_farm_monitoring',
    contextUrl: 'https://example.test/context.jsonld',
    enabled: true,
  };

  it('更新の要求: 設定と、接続先（省略できる。省略は、保存済みの接続先を保つ）', () => {
    expect(FederationSettingsUpdateRequestSchema.safeParse({ settings }).success).toBe(true);
    expect(
      FederationSettingsUpdateRequestSchema.safeParse({
        settings,
        endpoint: 'https://platform.example.test/v1',
      }).success,
    ).toBe(true);
  });

  it('不正な接続先・設定の更新は、拒否する', () => {
    expect(
      FederationSettingsUpdateRequestSchema.safeParse({ settings, endpoint: 'not-a-url' }).success,
    ).toBe(false);
    expect(
      FederationSettingsUpdateRequestSchema.safeParse({
        settings: { ...settings, tenant: 'Bad' },
      }).success,
    ).toBe(false);
  });

  it('応答は、方式・設定・接続先の状態（設定済みなら、URL を含む）', () => {
    const parsed = FederationSettingsResponseSchema.parse({
      mode: 'ngsi-ld',
      settings,
      endpoint: {
        configured: true,
        url: 'https://dummy.example.test/v1',
        updatedAt: '2026-11-13T00:00:00.000Z',
      },
    });

    expect(parsed.endpoint).toEqual({
      configured: true,
      url: 'https://dummy.example.test/v1',
      updatedAt: '2026-11-13T00:00:00.000Z',
    });
  });

  it('応答の接続先は、未設定なら、URL を持たない', () => {
    const parsed = FederationSettingsResponseSchema.parse({
      mode: 'ngsi-ld',
      settings,
      endpoint: { configured: false },
    });

    expect(Object.keys(parsed.endpoint)).not.toContain('url');
  });

  it('接続の確認の応答は、成否とメッセージ', () => {
    expect(
      FederationTestResponseSchema.safeParse({ ok: true, message: '接続できました' }).success,
    ).toBe(true);
  });
});
