/**
 * HTTP の送信の共通の下位関数（guardedRequest。ADR-0022・ADR-0024）の、オプションごとの単体テスト。
 * 手元（127.0.0.1）の HTTP サーバーに、実際に接続して確かめる（内部のアドレスは、通常は拒否するため、allowPrivateAddresses を指定する）。
 * 内部のアドレスの拒否・タイムアウト・リダイレクトに従わないことは、呼び出し側（ファイル取得・NGSI-LD）のテストで確かめる。
 */

import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  guardedRequest,
  type GuardedRequest,
} from '../../../../src/backend/infrastructure/http/http-client.ts';

let server: http.Server | undefined;

async function startServer(
  handler: (request: http.IncomingMessage, response: http.ServerResponse, body: string) => void,
): Promise<{ port: number; bodies: string[] }> {
  const bodies: string[] = [];
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      bodies.push(body);
      handler(request, response, body);
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, bodies };
}

afterEach(async () => {
  vi.restoreAllMocks();
  const current = server;
  server = undefined;
  if (current !== undefined) {
    current.closeAllConnections();
    await new Promise<void>((resolve) => current.close(() => resolve()));
  }
});

function request(port: number, overrides: Partial<GuardedRequest> = {}): GuardedRequest {
  return {
    protocol: 'HTTP',
    host: '127.0.0.1',
    port,
    method: 'GET',
    path: '/file',
    headers: {},
    timeoutMs: 2000,
    allowPrivateAddresses: true,
    abortLabel: 'テストの要求',
    responseErrorReason: 'CLASSIFY',
    ...overrides,
  };
}

describe('guardedRequest の本文の読み方', () => {
  it('readBody を省略すると、本文を読まない（状態コードとヘッダーだけを返す）', async () => {
    const { port } = await startServer((_request, response) => {
      response.writeHead(200, { 'X-Test': 'value' });
      response.end('body');
    });

    const result = await guardedRequest(request(port));

    expect(result.status).toBe(200);
    expect(result.headers['x-test']).toBe('value');
    expect(result.body).toBe('');
  });

  it("when: 'SUCCESS' は、2xx のときだけ本文を読み、404 では本文が空", async () => {
    const { port } = await startServer((incoming, response) => {
      response.writeHead(incoming.url === '/missing' ? 404 : 200);
      response.end('body');
    });
    const readBody = { maxBytes: 1024, when: 'SUCCESS', checkDeclaredLength: true } as const;

    expect((await guardedRequest(request(port, { readBody }))).body).toBe('body');
    const missing = await guardedRequest(request(port, { path: '/missing', readBody }));
    expect(missing).toMatchObject({ status: 404, body: '' });
  });

  it("when: 'ALWAYS' は、404 でも本文を読む", async () => {
    const { port } = await startServer((_request, response) => {
      response.writeHead(404);
      response.end('not found body');
    });

    const result = await guardedRequest(
      request(port, { readBody: { maxBytes: 1024, when: 'ALWAYS', checkDeclaredLength: false } }),
    );

    expect(result).toMatchObject({ status: 404, body: 'not found body' });
  });

  it('checkDeclaredLength が true のとき、Content-Length が上限を超えれば、本文を読まずに TOO_LARGE', async () => {
    const { port } = await startServer((_request, response) => {
      response.writeHead(200, { 'Content-Length': '2048' });
      // 本文は、宣言の途中まで（事前検査がなければ、上限を超える前に、接続が切れて UNREACHABLE になる）
      response.write('x'.repeat(10));
      setTimeout(() => response.destroy(), 20);
    });

    await expect(
      guardedRequest(
        request(port, { readBody: { maxBytes: 1024, when: 'SUCCESS', checkDeclaredLength: true } }),
      ),
    ).rejects.toMatchObject({ reason: 'TOO_LARGE' });
  });

  it('checkDeclaredLength が false のとき、Content-Length の事前検査をしない（実際に読んだ大きさで判定する）', async () => {
    const { port } = await startServer((_request, response) => {
      response.writeHead(200, { 'Content-Length': '2048' });
      response.write('x'.repeat(10));
      setTimeout(() => response.destroy(), 20);
    });

    await expect(
      guardedRequest(
        request(port, { readBody: { maxBytes: 1024, when: 'ALWAYS', checkDeclaredLength: false } }),
      ),
    ).rejects.toMatchObject({ reason: 'UNREACHABLE' });
  });

  it('実際に読んだ本文が上限を超えれば、TOO_LARGE', async () => {
    const { port } = await startServer((_request, response) => {
      response.writeHead(200);
      response.end('x'.repeat(4096));
    });

    await expect(
      guardedRequest(
        request(port, { readBody: { maxBytes: 1024, when: 'ALWAYS', checkDeclaredLength: false } }),
      ),
    ).rejects.toMatchObject({ reason: 'TOO_LARGE' });
  });
});

describe('guardedRequest の送信', () => {
  it('POST の本文が、そのまま届く', async () => {
    const { port, bodies } = await startServer((_request, response) => {
      response.writeHead(200);
      response.end('ok');
    });
    const payload = Buffer.from('{"name":"日本語"}', 'utf8');

    const result = await guardedRequest(
      request(port, {
        method: 'POST',
        headers: { 'Content-Length': String(payload.length) },
        body: payload,
        readBody: { maxBytes: 1024, when: 'ALWAYS', checkDeclaredLength: false },
      }),
    );

    expect(result.body).toBe('ok');
    expect(bodies).toEqual(['{"name":"日本語"}']);
  });
});

describe('guardedRequest の応答のエラーの扱い', () => {
  /** 応答の本文を読んでいる途中に、指定のコードの error が起きる、偽の http.request。 */
  function stubResponseError(code: string): void {
    const fakeResponse = Object.assign(new EventEmitter(), {
      statusCode: 200,
      headers: {},
      destroy: () => undefined,
    });
    let onResponse: ((response: unknown) => void) | undefined;
    const fakeRequest = Object.assign(new EventEmitter(), {
      destroy: () => undefined,
      end: () => {
        queueMicrotask(() => {
          onResponse?.(fakeResponse);
          fakeResponse.emit('error', Object.assign(new Error('stub'), { code }));
        });
      },
    });
    vi.spyOn(http, 'request').mockImplementation(((
      _options: unknown,
      responseCallback: (response: unknown) => void,
    ) => {
      onResponse = responseCallback;
      return fakeRequest;
    }) as unknown as typeof http.request);
  }

  const readBody = { maxBytes: 1024, when: 'ALWAYS', checkDeclaredLength: false } as const;

  it("responseErrorReason が 'CLASSIFY' のとき、応答の error を分類する（ETIMEDOUT は TIMEOUT）", async () => {
    stubResponseError('ETIMEDOUT');

    await expect(
      guardedRequest(request(1, { readBody, responseErrorReason: 'CLASSIFY' })),
    ).rejects.toMatchObject({ reason: 'TIMEOUT' });
  });

  it("responseErrorReason が 'UNREACHABLE' のとき、応答の error は、常に UNREACHABLE", async () => {
    stubResponseError('ETIMEDOUT');

    await expect(
      guardedRequest(request(1, { readBody, responseErrorReason: 'UNREACHABLE' })),
    ).rejects.toMatchObject({ reason: 'UNREACHABLE' });
  });
});
