/** API のエラー処理（共通のエラー応答）のテスト。 */

import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { describe, expect, it } from 'vitest';
import { AppError, type ErrorCode } from '@smart-farm/shared/errors';
import {
  NULL_LOGGER,
  type LogFields,
  type Logger,
} from '../../../../src/backend/application/ports/logger-port.ts';
import {
  buildErrorBody,
  handleError,
  handleNotFound,
} from '../../../../src/backend/presentation/errors.ts';
import { createJsonLogger } from '../../../../src/backend/infrastructure/logging/json-logger.ts';
import type { AppEnv } from '../../../../src/backend/presentation/api-deps.ts';

describe('API のエラー処理', () => {
  function appThatThrows(error: Error) {
    const app = new Hono<AppEnv>();
    app.use('*', async (c, next) => {
      c.set('logger', NULL_LOGGER);
      await next();
    });
    app.onError(handleError);
    app.notFound(handleNotFound);
    app.get('/x', () => {
      throw error;
    });
    return app;
  }

  interface LogEntry {
    readonly level: 'warn' | 'error';
    readonly message: string;
    readonly fields: LogFields | undefined;
  }

  function appThatThrowsWithLogger(error: Error) {
    const entries: LogEntry[] = [];
    const record =
      (level: LogEntry['level']) =>
      (message: string, fields?: LogFields): void => {
        entries.push({ level, message, fields });
      };
    const logger: Logger = {
      ...NULL_LOGGER,
      warn: record('warn'),
      error: record('error'),
    };
    const app = new Hono<AppEnv>();
    app.use('*', async (c, next) => {
      c.set('logger', logger);
      await next();
    });
    app.onError(handleError);
    app.get('/x', () => {
      throw error;
    });
    return { app, entries };
  }

  it.each([
    ['INTERNAL_ERROR', 500],
    ['NOT_IMPLEMENTED', 501],
    ['SERVICE_UNAVAILABLE', 503],
  ] as const satisfies readonly (readonly [ErrorCode, number])[])(
    '5xx 相当のアプリのエラー（%s）は、原因・コード・メソッド・パスをログに残し、応答は変えない',
    async (code, status) => {
      const cause = new Error('テーブルの未処理分が残った');
      const { app, entries } = appThatThrowsWithLogger(
        new AppError(code, '一時的に利用できません。', { cause }),
      );

      const response = await app.request('/x');

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual(buildErrorBody(code, '一時的に利用できません。'));
      expect(entries).toHaveLength(1);
      expect(entries[0]?.level).toBe('error');
      expect(entries[0]?.fields).toMatchObject({
        code,
        method: 'GET',
        path: '/x',
        errorName: 'AppError',
        errorMessage: '一時的に利用できません。',
        errorCause: 'Error: テーブルの未処理分が残った',
      });
      expect(entries[0]?.fields?.errorStack).toEqual(expect.any(String));
    },
  );

  it('5xx 相当のアプリのエラーのログに、クエリ文字列・リクエストヘッダーの値を含めない', async () => {
    const lines: string[] = [];
    const app = new Hono<AppEnv>();
    app.use('*', async (c, next) => {
      c.set('logger', createJsonLogger({ sink: { write: (line) => lines.push(line) } }));
      await next();
    });
    app.onError(handleError);
    app.get('/x', () => {
      throw new AppError('SERVICE_UNAVAILABLE', '一時的に利用できません。');
    });

    await app.request('/x?token=dummy-query-secret', {
      headers: { Authorization: 'Bearer dummy-token' },
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"path":"/x"');
    expect(lines[0]).not.toContain('dummy-query-secret');
    expect(lines[0]).not.toContain('dummy-token');
  });

  it('4xx のアプリのエラーは、ログに残さない', async () => {
    const { app, entries } = appThatThrowsWithLogger(new AppError('NOT_FOUND', 'なし'));

    const response = await app.request('/x');

    expect(response.status).toBe(404);
    expect(entries).toEqual([]);
  });

  it('クライアント起因の HTTP エラー（4xx）は、入力不正（400）にする', async () => {
    const response = await appThatThrows(new HTTPException(404)).request('/x');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(
      buildErrorBody('VALIDATION_ERROR', 'リクエストが正しくありません。'),
    );
  });

  it('サーバー起因の HTTP エラー（5xx）は、想定外のエラーとして扱い、内部情報を返さない', async () => {
    const response = await appThatThrows(
      new HTTPException(503, { message: 'internal detail' }),
    ).request('/x');

    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('internal detail');
  });

  it('項目ごとのエラーは、1件もなければ fields を含めない', () => {
    expect(buildErrorBody('NOT_FOUND', 'なし')).toEqual({
      error: { code: 'NOT_FOUND', message: 'なし' },
    });
    expect(
      buildErrorBody('VALIDATION_ERROR', 'x', [{ name: 'a', message: 'b' }]).error.fields,
    ).toEqual([{ name: 'a', message: 'b' }]);
  });
});
