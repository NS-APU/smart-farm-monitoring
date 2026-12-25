/**
 * HTTP のファイルサーバーへのリクエスト（ADR-0022・ADR-0023）。接続テスト・一覧（メタデータ）・取得が共通で使う。
 *
 * 管理者が接続先を設定できるため、SSRF の対策として、次を守る。
 * - 内部のアドレス（address-guard.ts）には、接続しない。名前は、接続の直前の名前の解決の結果で検査する（DNS リバインディングの対策）
 * - リダイレクトには、従わない（内部のアドレスへ誘導されないように）
 * - 失敗の理由は、固定の文言にする。接続先・ファイルパス・認証情報を、エラー・ログに出さない（原因の詳細も、残さない）
 * これらは、共通の下位関数 guardedRequest が行う（NGSI-LD の送信 ngsi-ld-http-transport.ts も使う）。sendHttpRequest は、ファイル取得の指定を組み立てる薄いラッパー。
 */

import { lookup as dnsLookup, type LookupAddress, type LookupAllOptions } from 'node:dns';
import http, { type IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import {
  defaultHttpPort,
  type HttpFileServerConnection,
} from '@smart-farm/shared/schemas/ingestion';
import {
  FileSourceFailure,
  type FileSourceFailureReason,
} from '../../application/ports/file-source-port.ts';
import { abortedError } from '../../application/with-timeout.ts';
import { isBlockedConnectionHost, isBlockedIpAddress } from './address-guard.ts';

/** 応答を待つ時間（ミリ秒）。 */
export const DEFAULT_PROBE_TIMEOUT_MS = 10_000;

/** 名前の解決（テストでは、差し替える）。`dns.lookup` の、全件を返す形。 */
export type HostResolver = (
  hostname: string,
  options: LookupAllOptions,
  callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

/** リクエストの共通の指定（接続先・認証のヘッダー・接続の制御）。 */
export interface HttpTarget {
  readonly connection: HttpFileServerConnection;
  /** ファイルのパス（設備ごと。ADR-0023）。 */
  readonly path: string;
  /** 認証のヘッダー（値は、秘密情報から組み立てたもの）。 */
  readonly headers: Readonly<Record<string, string>>;
  /** true なら、内部のアドレスにも接続する（ローカル・テスト用。本番・開発サイトでは、指定しない）。 */
  readonly allowPrivateAddresses?: boolean;
  readonly timeoutMs?: number;
  readonly resolver?: HostResolver;
  /** 中止の信号。中止されたら、進行中の要求を破棄し、OperationTimeoutError で失敗する（時間切れのあとも、通信が続かないようにする）。 */
  readonly signal?: AbortSignal | undefined;
}

export interface HttpResponseInfo {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  /** `maxBytes` を指定したときだけ、本文（UTF-8）。 */
  readonly body: string;
}

const CERTIFICATE_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_UNTRUSTED',
  'HOSTNAME_MISMATCH',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/** ネットワークのエラーを、利用者に見せる理由に分類する。エラーの内容そのものは、使わない。 */
export function classifyNetworkError(error: unknown): FileSourceFailureReason {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (CERTIFICATE_CODES.has(code)) {
    return 'CERTIFICATE';
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
    return 'TIMEOUT';
  }
  if (code === 'EPROTO' || code.startsWith('ERR_SSL_') || code.startsWith('ERR_TLS_')) {
    return 'TLS';
  }
  return 'UNREACHABLE';
}

/** 名前の解決の結果を、すべて検査する。1 つでも内部のアドレスがあれば、拒否する。 */
export function createGuardedLookup(resolver: HostResolver): LookupFunction {
  return (hostname, options, callback) => {
    resolver(
      hostname,
      { all: true, family: options.family, hints: options.hints },
      (error, addresses) => {
        if (error !== null) {
          callback(error, '', 4);
          return;
        }
        const first = addresses[0];
        if (first === undefined || addresses.some((entry) => isBlockedIpAddress(entry.address))) {
          callback(new FileSourceFailure('ADDRESS_BLOCKED'), '', 4);
          return;
        }
        if (options.all === true) {
          callback(null, addresses);
          return;
        }
        callback(null, first.address, first.family);
      },
    );
  };
}

/** 状態コードを、失敗の理由に分類する。成功（2xx と、空のファイルへの Range の 416）は、undefined。 */
export function reasonOfStatus(status: number): FileSourceFailureReason | undefined {
  if ((status >= 200 && status < 300) || status === 416) {
    return undefined;
  }
  if (status >= 300 && status < 400) {
    return 'REDIRECT';
  }
  if (status === 401 || status === 403) {
    return 'AUTH_FAILED';
  }
  if (status === 404 || status === 410) {
    return 'NOT_FOUND';
  }
  return status >= 500 ? 'SERVER_ERROR' : 'UNEXPECTED_RESPONSE';
}

export interface RequestOptions {
  readonly method: 'HEAD' | 'GET';
  /** リクエストに付ける、追加のヘッダー（Range など）。 */
  readonly extraHeaders?: Readonly<Record<string, string>>;
  /** 指定すると、成功（2xx）の本文を、この大きさまで読む。超えたら、TOO_LARGE。指定しなければ、本文を読まない。 */
  readonly maxBytes?: number;
}

/** 本文の読み方。省略した `GuardedRequest.readBody` は、本文を読まない。 */
export interface GuardedBodyOptions {
  /** 読む本文の大きさの上限（バイト）。超えたら、TOO_LARGE。 */
  readonly maxBytes: number;
  /** 'SUCCESS' は 2xx のときだけ、'ALWAYS' は状態コードを問わず読む。 */
  readonly when: 'SUCCESS' | 'ALWAYS';
  /** true なら、`Content-Length` が上限を超えるとき、本文を読まずに TOO_LARGE にする。 */
  readonly checkDeclaredLength: boolean;
}

/** 接続の検査・タイムアウト・本文の上限つきの、HTTP の送信の指定。ヘッダー・既定のポートは、呼び出し側が決めて渡す。 */
export interface GuardedRequest {
  readonly protocol: 'HTTP' | 'HTTPS';
  /** 角括弧つきの IPv6 でもよい。 */
  readonly host: string;
  readonly port: number;
  readonly method: 'HEAD' | 'GET' | 'POST';
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Buffer;
  readonly timeoutMs: number;
  readonly allowPrivateAddresses?: boolean;
  readonly resolver?: HostResolver | undefined;
  readonly signal?: AbortSignal | undefined;
  /** 中止されたときのエラーの文言に使う、要求の名前。 */
  readonly abortLabel: string;
  readonly readBody?: GuardedBodyOptions;
  /** 応答の `error` イベントの扱い。'CLASSIFY' は classifyNetworkError で分類、'UNREACHABLE' は常に UNREACHABLE。 */
  readonly responseErrorReason: 'CLASSIFY' | 'UNREACHABLE';
}

/**
 * SSRF の対策（接続先・名前の解決の検査、リダイレクトに従わない）・タイムアウト・本文の上限を守って、リクエストを 1 回送る共通の下位関数。
 * ファイルの取得（sendHttpRequest）と NGSI-LD の送信は、これを呼ぶ。失敗は FileSourceFailure（`signal` の中止は OperationTimeoutError）。
 */
export async function guardedRequest(request: GuardedRequest): Promise<HttpResponseInfo> {
  const allowPrivate = request.allowPrivateAddresses === true;
  const hostname = request.host.startsWith('[') ? request.host.slice(1, -1) : request.host;
  if (!allowPrivate && isBlockedConnectionHost(request.host)) {
    throw new FileSourceFailure('ADDRESS_BLOCKED');
  }
  // IP アドレスの直接の指定は、名前の解決がないため、上で検査済み。名前は、接続の直前に、解決の結果を検査する
  const lookup =
    allowPrivate || isIP(hostname) !== 0
      ? undefined
      : createGuardedLookup(request.resolver ?? dnsLookup);
  const { signal, readBody } = request;
  if (signal?.aborted === true) {
    throw abortedError(request.abortLabel);
  }

  return new Promise<HttpResponseInfo>((resolve, reject) => {
    const transport = request.protocol === 'HTTPS' ? https : http;
    let settled = false;
    const onAbort = (): void => {
      finish(() => {
        reject(abortedError(request.abortLabel));
      });
      outgoing.destroy();
    };
    const finish = (action: () => void): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        action();
      }
    };
    const fail = (error: unknown): void => {
      finish(() => {
        reject(
          error instanceof FileSourceFailure
            ? error
            : new FileSourceFailure(classifyNetworkError(error)),
        );
      });
    };
    const outgoing = transport.request(
      {
        method: request.method,
        hostname,
        port: request.port,
        path: request.path,
        headers: request.headers,
        agent: false,
        ...(lookup === undefined ? {} : { lookup }),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const readsBody =
          readBody !== undefined && (readBody.when === 'ALWAYS' || (status >= 200 && status < 300));
        if (readBody === undefined || !readsBody) {
          response.destroy();
          finish(() => {
            resolve({ status, headers: response.headers, body: '' });
          });
          return;
        }
        const { maxBytes } = readBody;
        const declared = Number(response.headers['content-length']);
        if (readBody.checkDeclaredLength && Number.isFinite(declared) && declared > maxBytes) {
          response.destroy();
          outgoing.destroy();
          fail(new FileSourceFailure('TOO_LARGE'));
          return;
        }
        const chunks: Buffer[] = [];
        let received = 0;
        response.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > maxBytes) {
            response.destroy();
            outgoing.destroy();
            fail(new FileSourceFailure('TOO_LARGE'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          finish(() => {
            resolve({
              status,
              headers: response.headers,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        });
        // 本文を読み終える前に、接続が切れた（応答が打ち切られた）場合（読み終えたあとの close は、finish が済んでいるため、無視される）
        response.on('error', (error) => {
          fail(
            request.responseErrorReason === 'CLASSIFY'
              ? error
              : new FileSourceFailure('UNREACHABLE'),
          );
        });
        response.on('close', () => {
          fail(new FileSourceFailure('UNREACHABLE'));
        });
      },
    );
    const timer = setTimeout(() => {
      finish(() => {
        reject(new FileSourceFailure('TIMEOUT'));
      });
      outgoing.destroy();
    }, request.timeoutMs);
    outgoing.on('error', fail);
    signal?.addEventListener('abort', onAbort, { once: true });
    if (request.body === undefined) {
      outgoing.end();
    } else {
      outgoing.end(request.body);
    }
  });
}

/**
 * リクエストを 1 回送り、状態コード・ヘッダー（・本文）を返す。状態コードの良し悪しは、判定しない（呼び出し側が、reasonOfStatus で判定する）。
 * 失敗（接続できない・時間切れ・内部のアドレス・本文が大きすぎる）は、FileSourceFailure。
 * `signal` が中止されたら、要求を破棄（`request.destroy()`）し、OperationTimeoutError で失敗する。
 */
export async function sendHttpRequest(
  target: HttpTarget,
  options: RequestOptions,
): Promise<HttpResponseInfo> {
  const { connection } = target;
  if (target.signal?.aborted === true) {
    throw abortedError('ファイルサーバーへの要求');
  }
  return guardedRequest({
    protocol: connection.protocol,
    host: connection.host,
    port: connection.port ?? defaultHttpPort(connection.protocol),
    method: options.method,
    path: target.path,
    headers: {
      'User-Agent': 'smart-farm-monitoring',
      Accept: '*/*',
      ...target.headers,
      ...options.extraHeaders,
    },
    timeoutMs: target.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS,
    ...(target.allowPrivateAddresses === undefined
      ? {}
      : { allowPrivateAddresses: target.allowPrivateAddresses }),
    resolver: target.resolver,
    signal: target.signal,
    abortLabel: 'ファイルサーバーへの要求',
    ...(options.maxBytes === undefined
      ? {}
      : {
          readBody: { maxBytes: options.maxBytes, when: 'SUCCESS', checkDeclaredLength: true },
        }),
    responseErrorReason: 'CLASSIFY',
  });
}
