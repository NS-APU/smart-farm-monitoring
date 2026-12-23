/**
 * http・https の接続先（ホスト・URL）の構文の検査の単体テスト。
 * ファイルサーバー・農業情報基盤の連携先・Web Push の宛先が、同じ判定を使う。内部のアドレスの拒否は、バックエンドの address-guard。
 */

import { describe, expect, it } from 'vitest';
import {
  isPublicFqdn,
  isValidHost,
  parseHttpUrl,
  PUBLIC_FQDN_HOSTNAME,
} from '../../../src/shared/schemas/http-host.ts';

describe('isValidHost（ホスト）', () => {
  it.each([
    ['FQDN', 'files.example.test'],
    ['短い名前', 'fileserver'],
    ['localhost', 'localhost'],
    ['IPv4', '192.0.2.10'],
    ['IPv6', '[2001:db8::1]'],
    ['ハイフンを含むラベル', 'a-b.example.test'],
    ['punycode', 'xn--n8jok5ay5dzabd5bym9f0cm5685rrjetr6pdxa.example.test'],
    // 構文だけの検査のため、16 進の表記は形としては有効（内部アドレスの拒否は address-guard と公開 FQDN の検査）
    ['16 進の表記（形のみ）', '0x7f.0.0.1'],
  ])('%s（%s）は、有効', (_name, host) => {
    expect(isValidHost(host)).toBe(true);
  });

  it.each([
    ['空', ''],
    ['空のラベル', 'a..b'],
    ['先頭がハイフン', '-a.example'],
    ['末尾がハイフン', 'a-.example'],
    ['末尾のドット', 'a.example.'],
    ['256 以上を含む IPv4', '256.1.1.1'],
    ['10 進の整数の IP', '2130706433'],
    ['ラベルが 64 文字', `${'a'.repeat(64)}.example`],
    [
      '253 文字を超える',
      `${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(20)}`,
    ],
    ['ポートつき', 'files.example.test:8080'],
    ['パスつき', 'files.example.test/a'],
    ['アンダースコア', 'a_b.example'],
    ['大文字', 'Files.Example.Test'],
    ['IPv6 の角括弧なし', '2001:db8::1'],
    ['IPv6 でない角括弧', '[abc]'],
  ])('%s（%s）は、無効', (_name, host) => {
    expect(isValidHost(host)).toBe(false);
  });
});

describe('parseHttpUrl（http・https の URL）', () => {
  it('プロトコル・ホスト（小文字）・ポート・パスに分ける', () => {
    expect(parseHttpUrl('HTTPS://Files.Example.Test:8443/a/b')).toEqual({
      protocol: 'HTTPS',
      host: 'files.example.test',
      port: 8443,
      path: '/a/b',
    });
  });

  it('ポート・パスなしも、受け付ける', () => {
    expect(parseHttpUrl('http://files.example.test')).toEqual({
      protocol: 'HTTP',
      host: 'files.example.test',
      path: '',
    });
  });

  it.each([
    ['IPv4', 'http://192.0.2.10/v1', '192.0.2.10'],
    ['IPv6', 'http://[2001:db8::1]:1026/v1', '[2001:db8::1]'],
    ['短い名前', 'http://fileserver/v1', 'fileserver'],
  ])('ホストが %s でも、受け付ける', (_name, value, host) => {
    expect(parseHttpUrl(value)?.host).toBe(host);
  });

  it.each([
    ['空', ''],
    ['スキームがない', 'files.example.test/v1'],
    ['http・https 以外', 'ftp://files.example.test/v1'],
    ['認証情報つき', 'https://user:dummy-pass@files.example.test/v1'],
    ['ユーザー名だけ', 'https://user@files.example.test/v1'],
    ['クエリつき', 'https://files.example.test/v1?a=1'],
    ['フラグメントつき', 'https://files.example.test/v1#top'],
    ['ホストがない', 'https:///v1'],
    ['空白を含む', 'https://files.example.test/v 1'],
    ['ポートが 0', 'https://files.example.test:0/v1'],
    ['ポートが 65536', 'https://files.example.test:65536/v1'],
    ['空のラベル', 'https://a..b/'],
    ['先頭がハイフン', 'https://-a.example/'],
    ['256 以上を含む IPv4', 'https://256.1.1.1/'],
    ['10 進の整数の IP', 'https://2130706433/'],
    ['IPv6 でない角括弧', 'https://[abc]/'],
    ['末尾のドット', 'https://files.example.test./v1'],
    ['2048 文字を超える', `https://files.example.test/${'a'.repeat(2100)}`],
  ])('不正な URL（%s）は、undefined', (_name, value) => {
    expect(parseHttpUrl(value)).toBeUndefined();
  });
});

describe('isPublicFqdn（公開の FQDN の形）', () => {
  it.each([
    ['FQDN', 'fcm.example.test'],
    ['サブドメインが深い', 'a.b.c.example.test'],
    ['ハイフンを含むラベル', 'a-b.example.test'],
    ['数字を含むラベル', 'push2.example.test'],
    ['punycode のラベル', 'xn--r8jz45g.example.test'],
    ['punycode の最上位ラベル', 'xn--r8jz45g.xn--zckzah'],
  ])('%s（%s）は、公開の FQDN', (_name, hostname) => {
    expect(isPublicFqdn(hostname)).toBe(true);
    expect(PUBLIC_FQDN_HOSTNAME.test(hostname)).toBe(true);
  });

  it.each([
    ['空', ''],
    ['短い名前（ドットなし）', 'fileserver'],
    ['localhost', 'localhost'],
    ['*.localhost', 'x.localhost'],
    ['*.internal', 'x.internal'],
    ['*.local', 'x.local'],
    ['*.lan', 'x.lan'],
    ['*.home.arpa', 'x.home.arpa'],
    ['*.intranet', 'x.intranet'],
    ['IPv4', '192.0.2.10'],
    ['ループバックの IPv4', '127.0.0.1'],
    ['数字だけ', '2130706433'],
    ['16 進の表記', '0x7f.0.0.1'],
    ['最上位ラベルが数字', 'example.123'],
    ['最上位ラベルに数字を含む', 'example.t3st'],
    ['最上位ラベルが 1 文字', 'example.a'],
    ['空のラベル', 'a..example.test'],
    ['先頭がハイフン', '-a.example.test'],
    ['末尾のドット', 'fcm.example.test.'],
    ['アンダースコア', 'a_b.example.test'],
    ['ラベルが 64 文字', `${'a'.repeat(64)}.example.test`],
    [
      '253 文字を超える',
      `${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.example.test`,
    ],
    ['IPv6', '[2001:db8::1]'],
  ])('%s（%s）は、公開の FQDN ではない', (_name, hostname) => {
    expect(isPublicFqdn(hostname)).toBe(false);
    expect(PUBLIC_FQDN_HOSTNAME.test(hostname)).toBe(false);
  });
});
