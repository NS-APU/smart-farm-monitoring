/**
 * GET の応答の ETag のキャッシュ（URL ごと）。次の同じ GET に If-None-Match を付け、304（変化なし）なら前回の本文を使う。
 * ETag は、同じ URL・同じアクセストークンのときだけ使う（別の利用者の応答を使い回さない）。
 */

/** 前回の GET の応答（ETag つき）。 */
export interface CachedResponse {
  /** 保存したときのアクセストークンと同じトークンで送るときだけ、ETag を返す。 */
  etagFor(accessToken: string | undefined): string | undefined;
  /** 前回の本文（304 のときに使う）。 */
  readonly body: unknown;
}

export interface EtagCache {
  lookup(url: string): CachedResponse | undefined;
  store(url: string, accessToken: string | undefined, etag: string, body: unknown): void;
}

/**
 * 保持する URL の上限（最近使った順に残し、超えたら最も古い項目を捨てる）。
 * 1 つの画面の定期取得で、URL が 10 本を超えうることから、余裕を見た仮の値（実測は未確認）。
 */
export const MAX_ETAG_ENTRIES = 100;

export function createEtagCache(): EtagCache {
  // Map は挿入順を保つため、先頭が最も古く使われた項目になる
  const entries = new Map<string, CachedResponse>();
  return {
    lookup(url) {
      const cached = entries.get(url);
      if (cached !== undefined) {
        entries.delete(url);
        entries.set(url, cached);
      }
      return cached;
    },
    store(url, accessToken, etag, body) {
      entries.delete(url);
      entries.set(url, {
        etagFor: (requestToken) => (requestToken === accessToken ? etag : undefined),
        body,
      });
      while (entries.size > MAX_ETAG_ENTRIES) {
        const oldest = entries.keys().next();
        if (oldest.done === true) {
          break;
        }
        entries.delete(oldest.value);
      }
    },
  };
}
