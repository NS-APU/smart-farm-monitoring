/**
 * AWS SDK のクライアント（Cognito・SSM・S3・Secrets Manager）の、タイムアウトと試行回数の共通の設定。
 * DynamoDB（`dynamodb/client.ts`）と同じ形で、値だけ、Lambda ごとに引数で渡す。
 *
 * AWS SDK の既定は、リクエストタイムアウトなしで、詰まると Lambda のタイムアウトまで待つ。
 * 1 回の呼び出しの最悪の待ち時間 = 試行回数 × (接続 + リクエスト)（再試行の待ちは数百ミリ秒で、含めない）。
 * 値は仮定で、実測していない（これらの呼び出しは、通常、数十〜数百ミリ秒）。
 */

export interface AwsClientTimeouts {
  readonly connectionTimeoutMs: number;
  readonly requestTimeoutMs: number;
  readonly maxAttempts: number;
}

/**
 * API の Lambda（タイムアウト 29 秒）の、SSM・S3（画面からのファイルの保存。本文は 1 MiB 以下）・Secrets Manager。
 * 最悪 3 × (2 + 5) = 21 秒。接続は、コールドスタートの最初の接続で失敗しにくいよう、2 秒より短くしない。
 */
export const API_AWS_CLIENT_TIMEOUTS: AwsClientTimeouts = {
  connectionTimeoutMs: 2_000,
  requestTimeoutMs: 5_000,
  maxAttempts: 3,
};

/**
 * API の Lambda の Cognito。1 リクエストで 2 回呼ぶ経路（認証の `GetUser` ＋ 管理操作）があるため、試行回数を 2 回にする。
 * 1 回あたり最悪 2 × (2 + 5) = 14 秒、2 回で 28 秒（29 秒未満）。
 */
export const API_COGNITO_CLIENT_TIMEOUTS: AwsClientTimeouts = {
  connectionTimeoutMs: 2_000,
  requestTimeoutMs: 5_000,
  maxAttempts: 2,
};

/**
 * ファイルサーバーの Lambda（タイムアウト 10 秒）の S3・SSM。1 回の呼び出しの最悪は 1 × (1 + 3) = 4 秒。
 * 1 回の処理で SSM（トークン）→ S3 の順に呼ぶため、2 回の合計 8 秒を 10 秒の枠に収める。そのため、SDK の再試行はしない
 * （一時的な失敗は、呼び出し元の取り込みが、次の周期で再取得する想定。未確認）。
 */
export const FILE_SERVER_AWS_CLIENT_TIMEOUTS: AwsClientTimeouts = {
  connectionTimeoutMs: 1_000,
  requestTimeoutMs: 3_000,
  maxAttempts: 1,
};

/** 1 回の呼び出しの最悪の待ち時間（ミリ秒）。 */
export function worstCaseWaitMs(timeouts: AwsClientTimeouts): number {
  return timeouts.maxAttempts * (timeouts.connectionTimeoutMs + timeouts.requestTimeoutMs);
}

/** AWS SDK のクライアントの設定に展開する（`new S3Client({ ...createAwsClientConfig(t), region })`）。 */
export function createAwsClientConfig(timeouts: AwsClientTimeouts): {
  readonly requestHandler: {
    connectionTimeout: number;
    requestTimeout: number;
    throwOnRequestTimeout: true;
  };
  readonly maxAttempts: number;
} {
  return {
    requestHandler: {
      connectionTimeout: timeouts.connectionTimeoutMs,
      requestTimeout: timeouts.requestTimeoutMs,
      // 指定しないと、リクエストタイムアウトを超えても、警告を出すだけで、待ち続ける（SDK の仕様）
      throwOnRequestTimeout: true,
    },
    maxAttempts: timeouts.maxAttempts,
  };
}
