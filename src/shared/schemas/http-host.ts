/**
 * http・https の接続先（ホスト・URL）の構文の検査（共有）。
 * ファイルサーバー・農業情報基盤の連携先・Web Push の宛先が、同じ判定を使う。
 * ここは、構文だけを検査する。内部のアドレス（プライベート・リンクローカルなど）の拒否は、バックエンドの
 * address-guard が、保存のときと、接続の直前（名前の解決の結果）に行う（ALLOW_PRIVATE の設定とも関わるため）。
 * 共有のコードは、フロントエンドとバックエンドの両方で使うため、`node:net`・`URL` クラスに頼らない。
 */

const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function isIpv4Text(text: string): boolean {
  const parts = text.split('.');
  return (
    parts.length === 4 && parts.every((part) => /^[0-9]{1,3}$/.test(part) && Number(part) <= 255)
  );
}

/** ホスト: ドメイン名（FQDN・短い名前）・IPv4・[IPv6]。スキーム・ポート・パス・認証情報は含められない。 */
export function isValidHost(host: string): boolean {
  if (host.startsWith('[')) {
    return (
      host.endsWith(']') &&
      /^[0-9a-f:.]{2,45}$/.test(host.slice(1, -1)) &&
      host.split(':').length >= 3
    );
  }
  if (host.length === 0 || host.length > 253) {
    return false;
  }
  const labels = host.split('.');
  if (!labels.every((label) => DNS_LABEL.test(label))) {
    return false;
  }
  // 数字だけの名前は、IPv4 として正しいものだけ（256.1.1.1・2130706433 などを避ける）
  return labels.every((label) => /^[0-9]+$/.test(label)) ? isIpv4Text(host) : true;
}

const MAX_URL_LENGTH = 2048;

/** ホストは、候補として切り出すだけにする（正しさは isValidHost が判定する。`@` などを含む認証情報つきの URL は、候補にならない）。 */
const HTTP_URL = /^(https?):\/\/(\[[0-9A-Fa-f:.]+\]|[^\s/?#:@[\]]+)(?::(\d{1,5}))?(\/[^\s?#]*)?$/i;

export interface ParsedHttpUrl {
  readonly protocol: 'HTTP' | 'HTTPS';
  /** 小文字にしたホスト。 */
  readonly host: string;
  readonly port?: number;
  readonly path: string;
}

/**
 * http・https の URL を、認証情報・クエリ・フラグメント・空白を含まない形で読む。正しくなければ undefined。
 * （`URL` クラスに頼らず、形を直接に検査する。）
 */
export function parseHttpUrl(value: string): ParsedHttpUrl | undefined {
  if (value === '' || value.length > MAX_URL_LENGTH) {
    return undefined;
  }
  const match = HTTP_URL.exec(value);
  if (match === null) {
    return undefined;
  }
  const [, scheme = '', host = '', portText, path = ''] = match;
  const lowerHost = host.toLowerCase();
  if (!isValidHost(lowerHost)) {
    return undefined;
  }
  const port = portText === undefined ? undefined : Number(portText);
  if (port !== undefined && (port < 1 || port > 65_535)) {
    return undefined;
  }
  return {
    protocol: scheme.toLowerCase() === 'https' ? 'HTTPS' : 'HTTP',
    host: lowerHost,
    ...(port === undefined ? {} : { port }),
    path,
  };
}

/** 内部の名前として拒否するホスト名（完全一致）。 */
export const INTERNAL_HOST_NAMES: ReadonlySet<string> = new Set([
  'localhost',
  'broadcasthost',
  'ip6-localhost',
  'ip6-loopback',
  'ip6-allnodes',
  'ip6-allrouters',
]);

/** 内部の名前として拒否するホスト名の、末尾（ドメイン）。 */
export const INTERNAL_HOST_SUFFIXES: readonly string[] = [
  '.localhost',
  '.internal',
  '.local',
  '.lan',
  '.home.arpa',
  '.intranet',
];

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 公開の FQDN の形（URL の hostname。小文字・punycode 化されている前提。zod の `z.url({ hostname })` に渡す）。
 * 253 文字以内・2 ラベル以上・各ラベルが DNS ラベル・最上位ラベル（TLD）が英字の 2〜63 文字または punycode（xn--）で、
 * 内部の名前でないこと。IPv4・数字だけ・16 進の表記（0x7f.0.0.1）・短い名前は、公開の FQDN ではない
 * （数字を含む TLD は、IP アドレスの表記と紛らわしいため、不可）。
 */
export const PUBLIC_FQDN_HOSTNAME = new RegExp(
  [
    '^(?=.{1,253}$)',
    `(?!(?:${[...INTERNAL_HOST_NAMES].map(escapeRegExp).join('|')})$)`,
    `(?!.*(?:${INTERNAL_HOST_SUFFIXES.map(escapeRegExp).join('|')})$)`,
    '(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+',
    '(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$',
  ].join(''),
);

/** 公開の FQDN の形か（PUBLIC_FQDN_HOSTNAME と同じ判定）。 */
export function isPublicFqdn(hostname: string): boolean {
  return PUBLIC_FQDN_HOSTNAME.test(hostname);
}
