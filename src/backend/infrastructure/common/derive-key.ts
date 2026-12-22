/**
 * 秘密から、用途ごとの鍵を導く（HMAC-SHA256。鍵 = 秘密、メッセージ = 用途のラベル）。
 * 1 つの秘密を、複数の用途で使うとき、用途ごとにラベルを変えて、鍵を分ける（秘密そのものを、鍵にしない）。
 * 同じ秘密・同じラベルなら、複数の実行環境で、同じ鍵になる。
 */

import { createHmac } from 'node:crypto';

export function deriveKey(secret: string, label: string): Buffer {
  return createHmac('sha256', secret).update(label).digest();
}
