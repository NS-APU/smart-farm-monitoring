/**
 * パスワードのハッシュ化（Node 標準の scrypt）。平文のパスワードを保存・ログ出力しない（FR-9.2）。
 * 暗号の仕組みは自作せず、標準ライブラリの実績のあるアルゴリズムを使う（coding-standards.md）。
 * 形式: `scrypt$<salt（16進数）>$<ハッシュ（16進数）>`。
 *
 * ローカル（開発・テスト）専用。本番（AWS）の認証は Cognito が行い、この実装は使わない。
 * 制約（ローカル専用のため、現状のまま許容している）:
 * - scrypt のパラメータ（N・r・p）は形式に保存せず、Node の既定値を使う。Node の既定値が変わると、
 *   保存済みのハッシュは検証できなくなる。
 * - 同期処理（`scryptSync`）のため、検証の間はイベントループを止める。
 * 本番で使うことになった場合は、形式にパラメータを含め（例: `scrypt$N=…,r=…,p=…$salt$hash`）、
 * 非同期（`crypto.scrypt`）にする。
 */

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SALT_BYTES = 16;
const KEY_BYTES = 64;
const FORMAT_PREFIX = 'scrypt';

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const derived = scryptSync(password, salt, KEY_BYTES);
  return `${FORMAT_PREFIX}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, passwordHash: string): boolean {
  const [prefix, saltHex, hashHex] = passwordHash.split('$');
  if (prefix !== FORMAT_PREFIX || saltHex === undefined || hashHex === undefined) {
    return false;
  }
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== KEY_BYTES) {
    return false;
  }
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), KEY_BYTES);
  return timingSafeEqual(actual, expected);
}
