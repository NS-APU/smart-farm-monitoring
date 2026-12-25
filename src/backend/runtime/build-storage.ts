/**
 * データの保持（Repository・ログインの試行回数の制限・ジョブの排他）の組み立て。
 * DynamoDB の接続先がなければ、メモリ／ファイルのローカルの実装を使う（ローカル・テスト）。
 */

import { randomBytes } from 'node:crypto';
import { errorLogFields } from '../application/error-fields.ts';
import type { ClockPort } from '../application/ports/clock-port.ts';
import type { Logger } from '../application/ports/logger-port.ts';
import type { Repositories } from '../application/ports/repositories.ts';
import { createDocumentClient } from '../infrastructure/dynamodb/client.ts';
import { createDynamoRepositories } from '../infrastructure/dynamodb/dynamodb-repositories.ts';
import { createJobLock } from '../infrastructure/dynamodb/job-lock.ts';
import type { LoginFailurePolicy } from '../infrastructure/common/auth-policy.ts';
import { deriveKey } from '../infrastructure/common/derive-key.ts';
import { createLoginThrottle } from '../infrastructure/dynamodb/login-throttle.ts';
import { createTables } from '../infrastructure/dynamodb/table-admin.ts';
import { createInMemoryJobLock } from '../infrastructure/local/in-memory-job-lock.ts';
import { createInMemoryLoginThrottle } from '../infrastructure/local/in-memory-login-throttle.ts';
import { createLocalRepositories } from '../infrastructure/local/local-repositories.ts';
import type { LocalStore } from '../infrastructure/local/local-store.ts';
import type { AppConfig, DynamoDbConfig } from './config.ts';
import type { JobLockPort } from '../application/ports/job-lock-port.ts';
import type { LoginThrottlePort } from '../application/ports/login-throttle-port.ts';

/** DynamoDB Local など、別の接続先（ローカルの開発用）に使う、明らかにダミーの認証情報。 */
const LOCAL_DYNAMODB_CREDENTIALS = {
  accessKeyId: 'localdummykey',
  secretAccessKey: 'localdummysecret',
};
const LOCAL_DYNAMODB_REGION = 'ap-northeast-1';

/** データの保持（Repository）。メモリ・ファイルは、ローカルの実装。store は、ローカルの実装だけが持つ。 */
export interface Storage {
  readonly repositories: Repositories;
  readonly store: LocalStore | undefined;
  /** 使う前の準備（DynamoDB Local のテーブルの作成など）。 */
  readonly prepare: () => Promise<void>;
  /** ログインの試行回数の制限。複数の実行環境で共有する必要がある DynamoDB は、DynamoDB に持つ。 */
  readonly loginThrottle: LoginThrottlePort;
  /** ジョブの排他（リース式ロック）。複数の実行環境が、同じジョブを起動しうる DynamoDB は、DynamoDB に持つ。 */
  readonly jobLock: JobLockPort;
}

/**
 * DynamoDB の接続のオプション。別の接続先（DynamoDB Local）のときだけ、ダミーの認証情報を使う。
 * AWS では、実行ロール（手元のコマンドでは、プロファイル）の認証情報。デモデータのコマンド（demo-data-cli.ts）も使う。
 */
export function dynamoClientOptions(dynamodb: DynamoDbConfig) {
  return {
    region:
      dynamodb.region ?? (dynamodb.endpoint === undefined ? undefined : LOCAL_DYNAMODB_REGION),
    endpoint: dynamodb.endpoint,
    credentials: dynamodb.endpoint === undefined ? undefined : LOCAL_DYNAMODB_CREDENTIALS,
  };
}

/** ログインの試行回数の制限の、接続元のハッシュの鍵に使う、用途のラベル（鍵の導出。ADR-0008）。 */
const LOGIN_THROTTLE_KEY_LABEL = 'smart-farm/login-throttle/client-hash/v1';

/**
 * 接続元のハッシュの鍵。オリジンの秘密（API の Lambda が、Secrets Manager から読む。lambda.ts）から、用途のラベルで導く
 * （複数の Lambda の実行環境で、同じ鍵になり、制限を共有する）。
 * 秘密がないとき（ローカル・テスト）は、プロセスごとのランダムな鍵（メモリだけ）にする。この鍵は、複数のプロセスで食い違う
 * ため、AWS の API の Lambda では、使わない（秘密の読み込みは、本番で必須。IaC は、非本番でも、設定する）。
 */
function loginThrottleHashKey(originVerifySecret: string | undefined): Buffer {
  return originVerifySecret === undefined
    ? randomBytes(32)
    : deriveKey(originVerifySecret, LOGIN_THROTTLE_KEY_LABEL);
}

export function buildDynamoStorage(
  dynamodb: DynamoDbConfig,
  clock: ClockPort,
  loginFailurePolicy: LoginFailurePolicy,
  originVerifySecret: string | undefined,
  logger?: Logger,
): Storage {
  const options = dynamoClientOptions(dynamodb);
  const tables = { observations: dynamodb.observationsTable, main: dynamodb.mainTable };
  const client = createDocumentClient(options);
  return {
    repositories: createDynamoRepositories({
      client,
      tables,
      ...(logger === undefined ? {} : { logger }),
    }),
    loginThrottle: createLoginThrottle(
      { client, tables },
      clock,
      loginThrottleHashKey(originVerifySecret),
      loginFailurePolicy,
    ),
    jobLock: createJobLock({ client, tables }, clock),
    store: undefined,
    // AWS のテーブルは、IaC で作る。ローカルの接続先のときだけ、作る（すでにあれば、そのまま使う）
    prepare: () =>
      dynamodb.endpoint === undefined ? Promise.resolve() : createTables(options, tables),
  };
}

export function buildLocalStorage(config: AppConfig, logger: Logger, clock: ClockPort): Storage {
  // 時計を渡し、ログ類の期限切れ（90 日）を、DynamoDB の TTL と同じく、消す
  const { repositories, store } = createLocalRepositories(
    config.persistence === 'file'
      ? {
          clock,
          filePath: config.dataFile,
          onFlushError: (error) => {
            logger.error('データファイルの書き込みに失敗しました。再び書き込みます', {
              ...errorLogFields(error),
            });
          },
        }
      : { clock },
  );
  store.load();
  return {
    repositories,
    store,
    prepare: () => Promise.resolve(),
    loginThrottle: createInMemoryLoginThrottle(clock, config.loginFailurePolicy),
    jobLock: createInMemoryJobLock(clock),
  };
}
