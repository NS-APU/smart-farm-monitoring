/**
 * 農業情報基盤への HTTP の送信（NGSI-LD の upsert。ADR-0024）。
 * 管理者が接続先を設定できるため、ファイルサーバーの接続（http-client.ts。ADR-0022）と同じく、SSRF の対策として、次を守る。
 * - 内部のアドレスには、接続しない。名前は、接続の直前の名前の解決の結果で検査する（DNS リバインディングの対策）
 * - リダイレクトには、従わない
 * - 失敗の理由は、固定の文言にする。接続先・本文を、エラー・ログに出さない（原因の詳細も、残さない）
 * 接続先・名前の解決の検査・タイムアウト・本文の上限は、共通の下位関数（http-client.ts の guardedRequest）が行う。このファイルは、NGSI-LD の指定（ヘッダー・本文の上限）と、失敗の理由の変換だけを持つ。
 * 依存は、追加しない（Node の http・https）。
 */

import { FileSourceFailure } from '../../application/ports/file-source-port.ts';
import { guardedRequest, type HostResolver } from './http-client.ts';

export type NgsiLdTransportFailureReason =
  'UNREACHABLE' | 'TIMEOUT' | 'TLS' | 'CERTIFICATE' | 'ADDRESS_BLOCKED' | 'TOO_LARGE';

const FAILURE_MESSAGES: Readonly<Record<NgsiLdTransportFailureReason, string>> = {
  UNREACHABLE: '農業情報基盤に接続できません',
  TIMEOUT: '農業情報基盤から応答がありません',
  TLS: '農業情報基盤との暗号化通信に失敗しました',
  CERTIFICATE: '農業情報基盤の証明書を確認できません',
  ADDRESS_BLOCKED: '農業情報基盤の接続先に、内部のアドレスは指定できません',
  TOO_LARGE: '農業情報基盤の応答が大きすぎます',
};

/** 送信の失敗（接続できない・時間切れなど）。メッセージは、固定の文言（接続先・本文を含めない）。 */
export class NgsiLdTransportError extends Error {
  readonly reason: NgsiLdTransportFailureReason;

  constructor(reason: NgsiLdTransportFailureReason) {
    super(FAILURE_MESSAGES[reason]);
    this.name = 'NgsiLdTransportError';
    this.reason = reason;
  }
}

export interface NgsiLdRequest {
  readonly protocol: 'HTTP' | 'HTTPS';
  readonly host: string;
  readonly port?: number;
  /** パスとクエリ（例: `/api/orion/ngsi-ld/v1/entityOperations/upsert?options=update`）。 */
  readonly path: string;
  /** 既定は POST（upsert）。GET は、接続の確認（読み取りだけ）に使う。 */
  readonly method?: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  /** POST の本文。GET は、持たない。 */
  readonly body?: string;
  readonly timeoutMs?: number;
  /** 中止の信号。中止されたら、進行中の要求を破棄し、OperationTimeoutError で失敗する。 */
  readonly signal?: AbortSignal | undefined;
}

export interface NgsiLdResponse {
  readonly status: number;
  /** 応答の本文（UTF-8）。 */
  readonly body: string;
}

/** POST（または、GET）を 1 回送り、状態コードと本文を返す。状態コードの良し悪しは、判定しない（呼び出し側が判定する）。 */
export type NgsiLdTransport = (request: NgsiLdRequest) => Promise<NgsiLdResponse>;

/** 応答を待つ時間（ミリ秒）の既定。 */
export const DEFAULT_NGSI_LD_TIMEOUT_MS = 20_000;
/** 読む本文の大きさの上限（バイト）。 */
const MAX_RESPONSE_BYTES = 1024 * 1024;

/** 共通の送信（http-client.ts の guardedRequest）の失敗を、NGSI-LD の失敗の理由に変換する。 */
function reasonOf(error: unknown): NgsiLdTransportFailureReason {
  if (error instanceof FileSourceFailure) {
    const { reason } = error;
    return reason === 'ADDRESS_BLOCKED' ||
      reason === 'TIMEOUT' ||
      reason === 'TLS' ||
      reason === 'CERTIFICATE' ||
      reason === 'TOO_LARGE'
      ? reason
      : 'UNREACHABLE';
  }
  return 'UNREACHABLE';
}

export function createHttpNgsiLdTransport(
  options: {
    /** true なら、内部のアドレスにも接続する（ローカル・テスト用。本番・開発サイトでは、指定しない）。 */
    readonly allowPrivateAddresses?: boolean;
    readonly resolver?: HostResolver;
  } = {},
): NgsiLdTransport {
  return async (request) => {
    const method = request.method ?? 'POST';
    const payload = Buffer.from(request.body ?? '', 'utf8');
    try {
      const response = await guardedRequest({
        protocol: request.protocol,
        host: request.host,
        port: request.port ?? (request.protocol === 'HTTPS' ? 443 : 80),
        method,
        path: request.path,
        headers: {
          'User-Agent': 'smart-farm-monitoring',
          Accept: 'application/json',
          ...request.headers,
          ...(method === 'POST' ? { 'Content-Length': String(payload.length) } : {}),
        },
        ...(method === 'POST' ? { body: payload } : {}),
        timeoutMs: request.timeoutMs ?? DEFAULT_NGSI_LD_TIMEOUT_MS,
        ...(options.allowPrivateAddresses === undefined
          ? {}
          : { allowPrivateAddresses: options.allowPrivateAddresses }),
        resolver: options.resolver,
        signal: request.signal,
        abortLabel: '農業情報基盤への要求',
        readBody: { maxBytes: MAX_RESPONSE_BYTES, when: 'ALWAYS', checkDeclaredLength: false },
        responseErrorReason: 'UNREACHABLE',
      });
      return { status: response.status, body: response.body };
    } catch (error) {
      if (error instanceof FileSourceFailure) {
        throw new NgsiLdTransportError(reasonOf(error));
      }
      throw error;
    }
  };
}
