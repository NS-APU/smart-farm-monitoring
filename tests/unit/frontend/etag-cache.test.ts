/** GET の ETag のキャッシュ（最近使った順の上限つき）の単体テスト。 */

import { describe, expect, it } from 'vitest';
import { createEtagCache, MAX_ETAG_ENTRIES } from '../../../src/frontend/api/etag-cache.ts';

describe('createEtagCache', () => {
  it('同じアクセストークンのときだけ ETag を返し、本文を保持する', () => {
    const cache = createEtagCache();
    cache.store('/a', 'token-1', '"v1"', { value: 1 });

    const cached = cache.lookup('/a');
    expect(cached?.etagFor('token-1')).toBe('"v1"');
    expect(cached?.etagFor('token-2')).toBeUndefined();
    expect(cached?.etagFor(undefined)).toBeUndefined();
    expect(cached?.body).toEqual({ value: 1 });
    expect(cache.lookup('/missing')).toBeUndefined();
  });

  it('上限を超えて保存すると、最も古い項目から捨てる', () => {
    const cache = createEtagCache();
    for (let index = 0; index <= MAX_ETAG_ENTRIES; index += 1) {
      cache.store(`/url/${String(index)}`, 'token', `"v${String(index)}"`, index);
    }

    expect(cache.lookup('/url/0')).toBeUndefined();
    expect(cache.lookup('/url/1')).toBeDefined();
    expect(cache.lookup(`/url/${String(MAX_ETAG_ENTRIES)}`)).toBeDefined();
  });

  it('参照した項目は最近使ったものとして残り、参照しなかった古い項目が先に捨てられる', () => {
    const cache = createEtagCache();
    for (let index = 0; index < MAX_ETAG_ENTRIES; index += 1) {
      cache.store(`/url/${String(index)}`, 'token', `"v${String(index)}"`, index);
    }
    expect(cache.lookup('/url/0')).toBeDefined();
    cache.store('/url/new', 'token', '"new"', 'new');

    expect(cache.lookup('/url/0')).toBeDefined();
    expect(cache.lookup('/url/1')).toBeUndefined();
  });

  it('同じ URL を保存し直しても、項目は増えない', () => {
    const cache = createEtagCache();
    for (let index = 0; index < MAX_ETAG_ENTRIES * 2; index += 1) {
      cache.store('/same', 'token', `"v${String(index)}"`, index);
    }
    cache.store('/other', 'token', '"o"', 'o');

    expect(cache.lookup('/same')?.etagFor('token')).toBe(`"v${String(MAX_ETAG_ENTRIES * 2 - 1)}"`);
    expect(cache.lookup('/other')).toBeDefined();
  });
});
