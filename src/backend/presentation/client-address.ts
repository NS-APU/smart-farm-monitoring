/**
 * 接続元の識別（ログインの試行回数の制限に使う）。
 * - `X-Forwarded-For` は、クライアントが自由に付けられるため、既定では信頼しない。
 *   信頼するプロキシの段数（`TRUSTED_PROXY_HOPS`）を指定した場合だけ、末尾から数えた値（信頼するプロキシが付けた値）を使う
 *   （先頭の値は、クライアントの申告のため使わない。V-007）。
 * - 関数の URL は、`X-Forwarded-For` を最初の 1 つ（クライアントが付けられる値）に切り詰めるため、CloudFront を経由する構成では、
 *   段数で識別できない。代わりに、CloudFront の Function が利用者の IP を入れるヘッダー（`CLIENT_IP_HEADER`）を使う。
 *   値は、IP として正しいときだけ使う（CloudFront を経由しない呼び出しでは、クライアントが値を付けられる）。
 * - 接続元は、実行形態ごとに取り方が異なる: Node サーバーは、接続情報（conninfo）、Lambda は、イベントの `sourceIp`。
 *   取得できない場合は undefined（呼び出し側が、ユーザーID単位に切り替える。V-008）。
 * - 接続元は、制限のキーにするため、正規化して返す（IPv6 は /64 単位。IPv4 射影アドレスは IPv4。ADR-0010）。
 */

import { isIP } from 'node:net';
import type { Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { z } from 'zod';
import type { AppEnv } from './api-deps.ts';

/** Lambda（関数の URL・HTTP API。ペイロード形式 2.0 と、REST API の 1.0）のイベントの接続元。 */
const LambdaEnvSchema = z.object({
  event: z.object({
    requestContext: z.object({
      http: z.object({ sourceIp: z.string().min(1) }).optional(),
      identity: z.object({ sourceIp: z.string().min(1) }).optional(),
    }),
  }),
});

/** IPv6 の 1 区画（16 進 1〜4 桁）の値。正しくなければ undefined。 */
function hextetOf(text: string): number | undefined {
  return /^[0-9a-f]{1,4}$/i.test(text) ? Number.parseInt(text, 16) : undefined;
}

/** IPv6 の文字列を、8 つの区画（各 16 ビット）にする。末尾の IPv4 の表記（ドット区切り）も展開する。正しくなければ undefined。 */
function ipv6GroupsOf(address: string): number[] | undefined {
  const [headText = '', tailText, ...rest] = address.split('::');
  if (rest.length > 0) {
    return undefined;
  }
  const expand = (text: string): number[] | undefined => {
    if (text === '') {
      return [];
    }
    const groups: number[] = [];
    const items = text.split(':');
    for (const [index, item] of items.entries()) {
      if (item.includes('.')) {
        // IPv4 の表記は、末尾だけに置ける
        if (index !== items.length - 1 || isIP(item) !== 4) {
          return undefined;
        }
        const [a = 0, b = 0, c = 0, d = 0] = item.split('.').map(Number);
        groups.push((a << 8) | b, (c << 8) | d);
        continue;
      }
      const group = hextetOf(item);
      if (group === undefined) {
        return undefined;
      }
      groups.push(group);
    }
    return groups;
  };
  const head = expand(headText);
  const tail = tailText === undefined ? [] : expand(tailText);
  if (head === undefined || tail === undefined) {
    return undefined;
  }
  if (tailText === undefined) {
    return head.length === 8 ? head : undefined;
  }
  const missing = 8 - head.length - tail.length;
  // `::` は、1 つ以上の 0 の区画を表す
  return missing >= 1 ? [...head, ...new Array<number>(missing).fill(0), ...tail] : undefined;
}

/** 区画の並びを、IPv6 の正規の形（小文字・ゼロの先頭を省略・最長のゼロの連続を `::` に）にする。 */
function formatIpv6(groups: readonly number[]): string {
  let bestStart = -1;
  let bestLength = 0;
  for (let start = 0; start < groups.length; start += 1) {
    let length = 0;
    while (start + length < groups.length && groups[start + length] === 0) {
      length += 1;
    }
    if (length > bestLength) {
      bestStart = start;
      bestLength = length;
    }
  }
  const text = (items: readonly number[]) => items.map((group) => group.toString(16)).join(':');
  // ゼロが 1 区画だけの場合は、RFC 5952 に従い、`::` にしない
  return bestLength < 2
    ? text(groups)
    : `${text(groups.slice(0, bestStart))}::${text(groups.slice(bestStart + bestLength))}`;
}

/**
 * 接続元の IP を、ログインの試行回数の制限のキーにできる形に正規化する。
 * - IPv4 は、変えない。
 * - IPv6 は、/64 のプレフィックス単位にする（同じ /64 の別のアドレスは、同じ結果。表記ゆれも揃える）。例: `2001:db8:1:2::/64`。
 *   1 つの回線には /64 以上が割り当てられるのが通常で、アドレスを変えて制限を回避されないため。
 * - IPv4 射影アドレス（`::ffff:a.b.c.d`）は、IPv4 に戻す。
 * - ゾーン ID（`%eth0` など）は、外す。
 * IP として正しくない値は、undefined。
 */
export function normalizeClientAddress(address: string): string | undefined {
  const version = isIP(address);
  if (version === 0) {
    return undefined;
  }
  if (version === 4) {
    return address;
  }
  const groups = ipv6GroupsOf(address.replace(/%.*$/, ''));
  if (groups === undefined) {
    return undefined;
  }
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const [high = 0, low = 0] = groups.slice(6);
    return `${String(high >> 8)}.${String(high & 0xff)}.${String(low >> 8)}.${String(low & 0xff)}`;
  }
  return `${formatIpv6([...groups.slice(0, 4), 0, 0, 0, 0])}/64`;
}

function nodeAddressOf(c: Context<AppEnv>): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    // 接続情報を持たない実行環境（テスト、Lambda など）
    return undefined;
  }
}

function lambdaAddressOf(c: Context<AppEnv>): string | undefined {
  const parsed = LambdaEnvSchema.safeParse(c.env);
  if (!parsed.success) {
    return undefined;
  }
  const { http, identity } = parsed.data.event.requestContext;
  return http?.sourceIp ?? identity?.sourceIp;
}

/** X-Forwarded-For の末尾から数えて、trustedProxyHops 番目の値。値の数が足りなければ undefined。 */
function forwardedAddressOf(c: Context<AppEnv>, trustedProxyHops: number): string | undefined {
  if (trustedProxyHops <= 0) {
    return undefined;
  }
  const entries = (c.req.header('x-forwarded-for') ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  return entries.length >= trustedProxyHops
    ? entries[entries.length - trustedProxyHops]
    : undefined;
}

/** 指定したヘッダーの値（正規化済み）。IP として正しくなければ undefined。 */
function headerAddressOf(c: Context<AppEnv>, headerName: string | undefined): string | undefined {
  if (headerName === undefined) {
    return undefined;
  }
  const value = c.req.header(headerName)?.trim();
  return value === undefined ? undefined : normalizeClientAddress(value);
}

/** 接続元（正規化済み。`normalizeClientAddress`）。取得できない、または IP として正しくなければ undefined。 */
export function clientAddressOf(
  c: Context<AppEnv>,
  trustedProxyHops: number,
  clientIpHeader?: string,
): string | undefined {
  const headerAddress = headerAddressOf(c, clientIpHeader);
  if (headerAddress !== undefined) {
    return headerAddress;
  }
  const address = forwardedAddressOf(c, trustedProxyHops) ?? nodeAddressOf(c) ?? lambdaAddressOf(c);
  return address === undefined ? undefined : normalizeClientAddress(address);
}
