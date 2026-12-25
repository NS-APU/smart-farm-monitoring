/**
 * API クライアント。`/api/v1` を呼び出し、応答をスキーマで検証する（境界での検証。coding-standards.md）。
 * - 認証トークン（Bearer）を付ける。401 の場合は、リフレッシュトークンで1度だけ更新して再試行する
 * - エラー応答（共通形式）を ApiError に変換する
 * - 応答に ETag があれば、次の同じ GET に If-None-Match を付ける。304（変化なし）なら、前回の本文を使う
 *   （約10秒間隔の読み直しを、小さな応答にする。functional-specification.md 3.1）
 * - 版つき更新（判断基準。SC-13-1）: 読み込んだときの ETag を、更新の If-Match に付ける（requestWithEtag・ifMatch）
 */

import type { z } from 'zod';
import { API_BASE_PATH, ErrorResponseSchema } from '@smart-farm/shared/schemas/api';
import { LoginResponseSchema, type LoginResponse } from '@smart-farm/shared/schemas/auth';
import type { ErrorCode, FieldError } from '@smart-farm/shared/errors';
import { MESSAGES } from '../i18n/messages.ts';
import { createEtagCache } from './etag-cache.ts';

/** サーバーのエラー応答、または通信の失敗。 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR' | 'TIMEOUT' | 'INVALID_RESPONSE';
  readonly fields: readonly FieldError[];

  constructor(
    status: number,
    code: ApiError['code'],
    message: string,
    fields: readonly FieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export interface SessionAccess {
  get(): LoginResponse | null;
  set(session: LoginResponse): void;
  clear(): void;
}

/** 1回の通信の待ち時間の上限（ミリ秒）の既定。応答がなければ、中止して、通信エラーにする。 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;

/** 本文を持たない状態（`Response` の本文に、文字列を渡せない）。 */
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

export interface ApiClientOptions {
  readonly fetchFn: typeof fetch;
  readonly session: SessionAccess;
  /** セッションを更新できず、再ログインが必要になったときに呼ぶ。 */
  readonly onSessionExpired: () => void;
  /** セッションを更新（リフレッシュ）できたときに呼ぶ。サーバーの最新のロール・権限を、画面の表示へ反映する。 */
  readonly onSessionRefreshed?: (session: LoginResponse) => void;
  /** 1回の通信の待ち時間の上限（ミリ秒）。省略すると 20 秒。 */
  readonly timeoutMs?: number;
}

export interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly query?: Readonly<Record<string, string | number | undefined>>;
  readonly body?: unknown;
  /**
   * 文字列を、そのまま本文にして送る（`Content-Type: application/json`。JSON.stringify しない）。ファイルの内容そのものを送る API
   * （取り込み用のファイルを置く操作）に使う。`body` と同時には指定しない。
   */
  readonly textBody?: string;
  /** 認証トークンを付けない（ログイン・更新）。 */
  readonly anonymous?: boolean;
  /** 更新の条件（読み込んだ時点の版〔ETag〕）。現在の版と一致しなければ、サーバーは 409 を返す。 */
  readonly ifMatch?: string;
  /** この要求の待ち時間の上限（ミリ秒。応答の本文を読み終えるまで）。省略すると、クライアント全体の設定（既定 20 秒）。 */
  readonly timeoutMs?: number;
  /** 呼び出し側から通信を中止するための signal（画面を離れたときなど）。内部の待ち時間の上限の中止と、どちらでも中止される。 */
  readonly signal?: AbortSignal;
}

/** 応答の本文と、その版（ETag。応答になければ undefined）。 */
export interface VersionedResponse<Data> {
  readonly data: Data;
  readonly etag: string | undefined;
}

export interface ApiClient {
  /** 応答の本文（JSON）を、スキーマで検証して返す。 */
  request<Schema extends z.ZodType>(
    path: string,
    options: RequestOptions & { readonly schema: Schema },
  ): Promise<z.infer<Schema>>;
  /** request と同じ。応答の ETag も返す（更新の If-Match に使う版）。 */
  requestWithEtag<Schema extends z.ZodType>(
    path: string,
    options: RequestOptions & { readonly schema: Schema },
  ): Promise<VersionedResponse<z.infer<Schema>>>;
  /** 応答の本文がない（204）操作。 */
  command(path: string, options?: RequestOptions): Promise<void>;
}

function buildUrl(path: string, query: RequestOptions['query']): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }
  const queryString = search.toString();
  return `${API_BASE_PATH}${path}${queryString === '' ? '' : `?${queryString}`}`;
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const parsed = ErrorResponseSchema.safeParse(await response.json());
    if (parsed.success) {
      const { code, message, fields } = parsed.data.error;
      return new ApiError(response.status, code, message, fields ?? []);
    }
  } catch {
    // 本文が JSON でない場合は、汎用のエラーにする
  }
  return new ApiError(response.status, 'INTERNAL_ERROR', MESSAGES.common.unexpectedError);
}

/** 応答の本文を JSON として読む。JSON でない（プロキシの HTML のエラーページ・空の本文など）場合は undefined。 */
async function readJsonOrUndefined(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const etagCache = createEtagCache();

  async function send(
    path: string,
    requestOptions: RequestOptions,
    accessToken: string | undefined,
    etag?: string,
  ): Promise<Response> {
    const headers = new Headers({ accept: 'application/json' });
    if (accessToken !== undefined) {
      headers.set('authorization', `Bearer ${accessToken}`);
    }
    if (etag !== undefined) {
      headers.set('if-none-match', etag);
    }
    if (requestOptions.body !== undefined || requestOptions.textBody !== undefined) {
      headers.set('content-type', 'application/json');
    }
    if (requestOptions.ifMatch !== undefined) {
      headers.set('if-match', requestOptions.ifMatch);
    }
    // 応答のないサーバーで、画面が読み込み中のまま止まらないよう、待ち時間に上限を設ける（V-060）。
    // 上限は、送信から本文を読み終えるまで（ヘッダーのあとに本文が止まっても、時間切れにする）
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        controller.abort();
      },
      requestOptions.timeoutMs ?? options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    );
    // 呼び出し側の signal の中止を、内部のコントローラーへ連結する
    if (requestOptions.signal?.aborted === true) {
      controller.abort();
    } else {
      requestOptions.signal?.addEventListener('abort', () => controller.abort(), { once: true });
    }
    const aborted = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => {
          // 呼び出し側が中止したときは、時間切れではなく、通信の失敗として扱う
          reject(
            requestOptions.signal?.aborted === true
              ? new ApiError(0, 'NETWORK_ERROR', MESSAGES.common.networkError)
              : new ApiError(0, 'TIMEOUT', MESSAGES.common.timeoutError),
          );
        },
        { once: true },
      );
    });
    const exchange = async (): Promise<Response> => {
      const response = await options.fetchFn(buildUrl(path, requestOptions.query), {
        method: requestOptions.method ?? 'GET',
        headers,
        signal: controller.signal,
        ...(requestOptions.textBody !== undefined
          ? { body: requestOptions.textBody }
          : requestOptions.body === undefined
            ? {}
            : { body: JSON.stringify(requestOptions.body) }),
      });
      // 本文を、時間制限の中で、すべて読む（本文のない状態の応答は、そのまま返す）
      if (NULL_BODY_STATUSES.has(response.status)) {
        return response;
      }
      const text = await response.text();
      return new Response(text, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    };
    try {
      return await Promise.race([exchange(), aborted]);
    } catch (error) {
      throw error instanceof ApiError
        ? error
        : new ApiError(0, 'NETWORK_ERROR', MESSAGES.common.networkError);
    } finally {
      clearTimeout(timer);
    }
  }

  /** リフレッシュトークンでセッションを更新する。成功すれば true。 */
  async function refreshSession(): Promise<boolean> {
    const current = options.session.get();
    if (current === null) {
      return false;
    }
    const response = await send(
      '/auth/refresh',
      { method: 'POST', body: { refreshToken: current.refreshToken }, anonymous: true },
      undefined,
    );
    const parsed = response.ok
      ? LoginResponseSchema.safeParse(await readJsonOrUndefined(response))
      : undefined;
    if (parsed?.success !== true) {
      return false;
    }
    options.session.set(parsed.data);
    options.onSessionRefreshed?.(parsed.data);
    return true;
  }

  /**
   * セッションの更新は、同時に1つだけ行う。アクセストークンの期限が切れたとき、複数の読み込み（約10秒の更新）が
   * 同時に 401 になるため、それぞれが更新すると、使用済みのリフレッシュトークンで失敗し、ログアウトになってしまう。
   */
  let pendingRefresh: Promise<boolean> | undefined;
  function refreshSessionOnce(): Promise<boolean> {
    pendingRefresh ??= refreshSession().finally(() => {
      pendingRefresh = undefined;
    });
    return pendingRefresh;
  }

  /** 認証つきで送る。401 は、セッションを更新して、1度だけ再試行する。エラー応答は ApiError にする。 */
  async function execute(
    path: string,
    requestOptions: RequestOptions,
    cachedFor?: (accessToken: string | undefined) => string | undefined,
  ): Promise<Response> {
    const accessToken =
      requestOptions.anonymous === true ? undefined : options.session.get()?.accessToken;
    let response = await send(path, requestOptions, accessToken, cachedFor?.(accessToken));
    if (response.status === 401 && requestOptions.anonymous !== true && accessToken !== undefined) {
      // ほかの要求が、すでにセッションを更新していたら（現在のトークンが、この要求に使ったトークンと違う）、更新しない。
      // 更新を重ねると、サーバーが、直前に発行したトークンを無効にし、そのトークンで再試行している要求が、401 になる。
      // 更新が終わったあとに、遅れて 401 が届く場合に起きる。
      const latestToken = options.session.get()?.accessToken;
      const alreadyRefreshed = latestToken !== undefined && latestToken !== accessToken;
      if (alreadyRefreshed || (await refreshSessionOnce())) {
        const refreshedToken = options.session.get()?.accessToken;
        response = await send(path, requestOptions, refreshedToken, cachedFor?.(refreshedToken));
      } else {
        options.session.clear();
        options.onSessionExpired();
      }
    }
    if (!response.ok && response.status !== 304) {
      throw await toApiError(response);
    }
    return response;
  }

  async function requestVersioned<Schema extends z.ZodType>(
    path: string,
    requestOptions: RequestOptions & { readonly schema: Schema },
  ): Promise<VersionedResponse<z.infer<Schema>>> {
    const isGet = (requestOptions.method ?? 'GET') === 'GET';
    const url = buildUrl(path, requestOptions.query);
    const cached = isGet ? etagCache.lookup(url) : undefined;
    // 更新したトークンで再試行するときも、そのトークンで、前回の ETag を使えるかを判断する
    const response = await execute(path, requestOptions, (accessToken) =>
      cached?.etagFor(accessToken),
    );
    let body: unknown;
    if (response.status === 304) {
      // 変化なし。If-None-Match を付けたときだけ返るので、前回の本文がある
      body = cached?.body;
    } else {
      body = await readJsonOrUndefined(response);
      if (body === undefined) {
        // JSON でない本文（配信経路の障害など）は、構文エラーではなく、不正な応答として扱う
        throw new ApiError(response.status, 'INVALID_RESPONSE', MESSAGES.common.unexpectedError);
      }
      const etag = response.headers.get('etag');
      if (isGet && etag !== null) {
        etagCache.store(url, options.session.get()?.accessToken, etag, body);
      }
    }
    const parsed = requestOptions.schema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(response.status, 'INVALID_RESPONSE', MESSAGES.common.unexpectedError);
    }
    // 304 の応答に ETag がなければ、条件つきで送った前回の ETag が、現在の版
    const etag =
      response.headers.get('etag') ?? cached?.etagFor(options.session.get()?.accessToken);
    return { data: parsed.data, etag };
  }

  return {
    async request(path, requestOptions) {
      return (await requestVersioned(path, requestOptions)).data;
    },
    requestWithEtag: requestVersioned,
    async command(path, requestOptions = {}) {
      await execute(path, requestOptions);
    },
  };
}
