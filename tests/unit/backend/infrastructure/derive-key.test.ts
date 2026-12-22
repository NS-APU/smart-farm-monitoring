/**
 * 秘密から、用途ごとの鍵を導く関数（deriveKey）の単体テスト。
 */

import { describe, expect, it } from 'vitest';
import { deriveKey } from '../../../../src/backend/infrastructure/common/derive-key.ts';

const SECRET = 'dummyOriginSecretAAAAAAAAAAAAAAAAAAAAAAAA';

describe('deriveKey', () => {
  it('同じ秘密・同じラベルなら、同じ鍵になる（複数の実行環境が、同じ鍵を持つ）', () => {
    expect(deriveKey(SECRET, 'label-a').equals(deriveKey(SECRET, 'label-a'))).toBe(true);
  });

  it('ラベルが違えば、鍵が違う（用途ごとに、鍵を分ける）', () => {
    expect(deriveKey(SECRET, 'label-a').equals(deriveKey(SECRET, 'label-b'))).toBe(false);
  });

  it('秘密が違えば、鍵が違う', () => {
    expect(deriveKey(SECRET, 'label-a').equals(deriveKey(`${SECRET}x`, 'label-a'))).toBe(false);
  });

  it('秘密そのものを、鍵にしない。鍵は、32 バイト', () => {
    const key = deriveKey(SECRET, 'label-a');

    expect(key).toHaveLength(32);
    expect(key.equals(Buffer.from(SECRET))).toBe(false);
  });
});
