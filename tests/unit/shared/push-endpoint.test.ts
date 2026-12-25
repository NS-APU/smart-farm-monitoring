/**
 * Web Push の購読の宛先（PushEndpointSchema）の単体テスト。
 * 宛先は https のみで、ホストは公開の FQDN の形に限る（接続の直前の検査は、送信側が行う。ここは構文の検査）。
 */

import { describe, expect, it } from 'vitest';
import { PushEndpointSchema } from '../../../src/shared/schemas/notification.ts';

describe('PushEndpointSchema（Web Push の購読の宛先）', () => {
  it.each([
    ['公開の FQDN', 'https://push.example.test/send/dummy-token'],
    ['クエリつき', 'https://push.example.test/send?token=dummy-token'],
    ['ポートつき', 'https://push.example.test:8443/send/dummy-token'],
    ['サブドメインが深い', 'https://a.b.push.example.test/send/dummy-token'],
    ['国際化ドメイン（punycode になる）', 'https://例え.テスト/send/dummy-token'],
  ])('%s（%s）は、受け付ける', (_name, endpoint) => {
    expect(PushEndpointSchema.safeParse(endpoint).success).toBe(true);
  });

  it.each([
    ['http', 'http://push.example.test/send/dummy-token'],
    ['localhost', 'https://localhost/send'],
    ['*.localhost', 'https://x.localhost/send'],
    ['*.internal', 'https://x.internal/send'],
    ['*.local', 'https://x.local/send'],
    ['ドットのない名前', 'https://push/send'],
    ['IPv4', 'https://192.0.2.10/send'],
    ['ループバックの IPv4', 'https://127.0.0.1/send'],
    ['16 進の IPv4', 'https://0x7f.0.0.1/send'],
    ['10 進の整数の IP', 'https://2130706433/send'],
    ['IPv6', 'https://[2001:db8::1]/send'],
    ['最上位ラベルに数字を含む', 'https://push.t3st/send'],
    ['空のラベル', 'https://a..example.test/send'],
    ['2000 文字を超える', `https://push.example.test/${'a'.repeat(2000)}`],
    ['URL でない', 'not-a-url'],
  ])('%s（%s）は、拒否する', (_name, endpoint) => {
    expect(PushEndpointSchema.safeParse(endpoint).success).toBe(false);
  });
});
