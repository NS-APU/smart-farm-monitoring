import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import {
  API_AWS_CLIENT_TIMEOUTS,
  API_COGNITO_CLIENT_TIMEOUTS,
  createAwsClientConfig,
  FILE_SERVER_AWS_CLIENT_TIMEOUTS,
  worstCaseWaitMs,
} from '../../../../src/backend/infrastructure/aws-client-config.ts';

// AWS SDK は、src/backend の依存のため、そこから解決する（型は、必要な部分だけ、ここで定義する）
interface SdkClient {
  config: { requestHandler: unknown; maxAttempts: () => Promise<number> };
  send: (command: unknown) => Promise<unknown>;
}
type SdkClientConstructor = new (config: object) => SdkClient;
const requireFromBackend = createRequire(
  new URL('../../../../src/backend/package.json', import.meta.url),
);
const S3Client = (requireFromBackend('@aws-sdk/client-s3') as { S3Client: SdkClientConstructor })
  .S3Client;
const { SSMClient, GetParameterCommand } = requireFromBackend('@aws-sdk/client-ssm') as {
  SSMClient: SdkClientConstructor;
  GetParameterCommand: new (input: object) => unknown;
};
const CognitoIdentityProviderClient = (
  requireFromBackend('@aws-sdk/client-cognito-identity-provider') as {
    CognitoIdentityProviderClient: SdkClientConstructor;
  }
).CognitoIdentityProviderClient;

// Lambda のタイムアウトは、infra のスタックの定義から読む（スタックのファイルを import すると、型の検査に CDK の型が混ざるため、テキストとして読む。値の複製を避ける）
function readInfraSource(fileName: string): string {
  return readFileSync(new URL(`../../../../infra/lib/${fileName}`, import.meta.url), 'utf8');
}
const apiLambdaTimeoutSeconds = Number(
  /ApiFunction'[\s\S]*?timeout: Duration\.seconds\((\d+)\)/.exec(
    readInfraSource('evaluation-stack.ts'),
  )?.[1],
);
const fileServerTimeoutSeconds = Number(
  /FILE_SERVER_TIMEOUT_SECONDS = (\d+)/.exec(readInfraSource('file-server-stack.ts'))?.[1],
);
const API_LAMBDA_TIMEOUT_MS = apiLambdaTimeoutSeconds * 1000;
// API の 1 リクエストで、Cognito を呼ぶ最大の回数（認証の GetUser ＋ 管理操作）
const MAX_COGNITO_CALLS_PER_REQUEST = 2;

async function readHandlerConfig(client: SdkClient): Promise<{
  connectionTimeout?: number;
  requestTimeout?: number;
  throwOnRequestTimeout?: boolean;
  maxAttempts: number;
}> {
  const handler = client.config.requestHandler as {
    configProvider: Promise<{
      connectionTimeout?: number;
      requestTimeout?: number;
      throwOnRequestTimeout?: boolean;
    }>;
  };
  return { ...(await handler.configProvider), maxAttempts: await client.config.maxAttempts() };
}

describe('AWS クライアントの共通の設定', () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
  });

  it('Lambda のタイムアウトの値を、infra の定義から読めている（API は 29 秒・ファイルサーバーは 10 秒）', () => {
    expect(apiLambdaTimeoutSeconds).toBe(29);
    expect(fileServerTimeoutSeconds).toBe(10);
  });

  it('接続・リクエストのタイムアウトと試行回数を、クライアントに適用する', async () => {
    const client = new S3Client({
      region: 'dummy-region-1',
      ...createAwsClientConfig(API_AWS_CLIENT_TIMEOUTS),
    });
    const config = await readHandlerConfig(client);
    expect(config.connectionTimeout).toBe(API_AWS_CLIENT_TIMEOUTS.connectionTimeoutMs);
    expect(config.requestTimeout).toBe(API_AWS_CLIENT_TIMEOUTS.requestTimeoutMs);
    expect(config.throwOnRequestTimeout).toBe(true);
    expect(config.maxAttempts).toBe(API_AWS_CLIENT_TIMEOUTS.maxAttempts);
  });

  it('引数の値（ファイルサーバーの Lambda 用）を、そのまま適用する', async () => {
    const client = new SSMClient({
      region: 'dummy-region-1',
      ...createAwsClientConfig(FILE_SERVER_AWS_CLIENT_TIMEOUTS),
    });
    const config = await readHandlerConfig(client);
    expect(config.connectionTimeout).toBe(FILE_SERVER_AWS_CLIENT_TIMEOUTS.connectionTimeoutMs);
    expect(config.requestTimeout).toBe(FILE_SERVER_AWS_CLIENT_TIMEOUTS.requestTimeoutMs);
    expect(config.maxAttempts).toBe(FILE_SERVER_AWS_CLIENT_TIMEOUTS.maxAttempts);
  });

  it('接続タイムアウトは、コールドスタートの最初の接続で失敗しにくいよう、2 秒未満にしない（ファイルサーバー以外）', () => {
    expect(API_AWS_CLIENT_TIMEOUTS.connectionTimeoutMs).toBeGreaterThanOrEqual(2_000);
    expect(API_COGNITO_CLIENT_TIMEOUTS.connectionTimeoutMs).toBeGreaterThanOrEqual(2_000);
  });

  it('API の Lambda（29 秒）に、SSM・S3・Secrets Manager の最悪の待ち時間が収まる', () => {
    expect(worstCaseWaitMs(API_AWS_CLIENT_TIMEOUTS)).toBeLessThan(API_LAMBDA_TIMEOUT_MS);
  });

  it('API の Lambda（29 秒）に、1 リクエストで Cognito を 2 回呼ぶ経路の、最悪の合計が収まる', () => {
    expect(
      MAX_COGNITO_CALLS_PER_REQUEST * worstCaseWaitMs(API_COGNITO_CLIENT_TIMEOUTS),
    ).toBeLessThan(API_LAMBDA_TIMEOUT_MS);
  });

  it('ファイルサーバーの Lambda のタイムアウトに、1 回の処理で SSM と S3 を続けて呼ぶ、最悪の合計が収まる', () => {
    // 1 回の処理で、SSM（トークン）→ S3 の順に呼ぶ
    expect(2 * worstCaseWaitMs(FILE_SERVER_AWS_CLIENT_TIMEOUTS)).toBeLessThan(
      fileServerTimeoutSeconds * 1000,
    );
  });

  it('応答しない相手には、リクエストタイムアウトで失敗する（再試行しても、無限に待たない）', async () => {
    // 接続は受け付けるが、何も返さないサーバー
    const sockets: { destroy: () => void }[] = [];
    const server = createServer((socket) => {
      sockets.push(socket);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('listen failed');

    const client = new SSMClient({
      region: 'dummy-region-1',
      endpoint: `http://127.0.0.1:${address.port}`,
      credentials: { accessKeyId: 'dummy-access-key', secretAccessKey: 'dummy-secret-key' },
      ...createAwsClientConfig({ connectionTimeoutMs: 500, requestTimeoutMs: 300, maxAttempts: 1 }),
    });
    const startedAt = Date.now();
    await expect(client.send(new GetParameterCommand({ Name: 'dummy-name' }))).rejects.toThrow();
    const elapsedMs = Date.now() - startedAt;
    expect(elapsedMs).toBeLessThan(2_000);
    for (const socket of sockets) socket.destroy();
  });

  it('Cognito のクライアントにも、同じ形の設定を適用できる', async () => {
    const client = new CognitoIdentityProviderClient({
      region: 'dummy-region-1',
      ...createAwsClientConfig(API_COGNITO_CLIENT_TIMEOUTS),
    });
    expect((await readHandlerConfig(client)).maxAttempts).toBe(
      API_COGNITO_CLIENT_TIMEOUTS.maxAttempts,
    );
  });
});
