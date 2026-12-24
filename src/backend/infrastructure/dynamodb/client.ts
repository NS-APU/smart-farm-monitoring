/** DynamoDB のクライアントの作成。AWS では、Lambda の実行ロールの認証情報とリージョンを使う（何も指定しない）。 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/**
 * タイムアウトと試行回数（SDK の既定は、ソケットのタイムアウトなし・DynamoDB は最大 10 回の試行で、詰まると Lambda の
 * タイムアウトまで待つ）。DynamoDB の 1 回の呼び出しは、通常ミリ秒〜数十ミリ秒。
 * 1 回の呼び出しの最悪の待ち時間 = 試行回数 × (接続 + リクエスト) = 3 × 7 秒 = 21 秒（再試行の待ちは数百ミリ秒）。
 * API の Lambda のタイムアウト（29 秒）に収まる。ジョブの Lambda（300 秒）には、余裕がある。
 */
export const DYNAMODB_CONNECTION_TIMEOUT_MS = 2_000;
export const DYNAMODB_REQUEST_TIMEOUT_MS = 5_000;
export const DYNAMODB_MAX_ATTEMPTS = 3;

export interface DocumentClientOptions {
  readonly region?: string | undefined;
  /** DynamoDB Local など、別のエンドポイント（テスト・ローカルの開発用）。 */
  readonly endpoint?: string | undefined;
  /** 明示する認証情報（DynamoDB Local の、ダミーの値など）。AWS では、指定しない。 */
  readonly credentials?:
    { readonly accessKeyId: string; readonly secretAccessKey: string } | undefined;
}

export function createDocumentClient(options: DocumentClientOptions = {}): DynamoDBDocumentClient {
  const client = new DynamoDBClient({
    requestHandler: {
      connectionTimeout: DYNAMODB_CONNECTION_TIMEOUT_MS,
      requestTimeout: DYNAMODB_REQUEST_TIMEOUT_MS,
      // 指定しないと、リクエストタイムアウトを超えても、警告を出すだけで待ち続ける（SDK の仕様）
      throwOnRequestTimeout: true,
    },
    maxAttempts: DYNAMODB_MAX_ATTEMPTS,
    ...(options.region === undefined ? {} : { region: options.region }),
    ...(options.endpoint === undefined ? {} : { endpoint: options.endpoint }),
    ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
  });
  // 値が undefined の属性は、保存しない（省略できる項目）
  return DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
}
