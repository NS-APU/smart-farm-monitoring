import { describe, expect, it } from 'vitest';

import {
  createDocumentClient,
  DYNAMODB_CONNECTION_TIMEOUT_MS,
  DYNAMODB_MAX_ATTEMPTS,
  DYNAMODB_REQUEST_TIMEOUT_MS,
} from '../../../../../src/backend/infrastructure/dynamodb/client.ts';

describe('DynamoDB のクライアントの作成', () => {
  it('接続・リクエストのタイムアウトと、試行回数を明示する', async () => {
    const config = createDocumentClient({ region: 'dummy-region-1' }).config;
    const handler = config.requestHandler as unknown as {
      configProvider: Promise<{
        connectionTimeout?: number;
        requestTimeout?: number;
        throwOnRequestTimeout?: boolean;
      }>;
    };

    const handlerConfig = await handler.configProvider;
    expect(handlerConfig.connectionTimeout).toBe(DYNAMODB_CONNECTION_TIMEOUT_MS);
    expect(handlerConfig.requestTimeout).toBe(DYNAMODB_REQUEST_TIMEOUT_MS);
    // 指定しないと、リクエストタイムアウトを超えても、待ち続ける（SDK の仕様）
    expect(handlerConfig.throwOnRequestTimeout).toBe(true);
    expect(await config.maxAttempts()).toBe(DYNAMODB_MAX_ATTEMPTS);
  });

  it('API の Lambda のタイムアウト（29 秒）に、最悪の待ち時間が収まる', () => {
    const worstCaseMs =
      DYNAMODB_MAX_ATTEMPTS * (DYNAMODB_CONNECTION_TIMEOUT_MS + DYNAMODB_REQUEST_TIMEOUT_MS);
    expect(worstCaseMs).toBeLessThan(29_000);
  });
});
