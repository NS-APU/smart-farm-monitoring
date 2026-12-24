import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  parseConfig,
  parseLambdaConfig,
} from '../../../../src/backend/runtime/config.ts';

const INITIAL_USER = {
  INITIAL_USER_ID: 'first-user',
  INITIAL_USER_NAME: '最初のユーザー',
  INITIAL_USER_PASSWORD: 'Dummy-Passw0rd-1',
};

const DYNAMODB_TABLES = {
  DYNAMODB_OBSERVATIONS_TABLE: 'dummy-observations',
  DYNAMODB_MAIN_TABLE: 'dummy-main',
};

// 本番（APP_MODE=production）に必要な、DynamoDB・Cognito の設定（ダミー値）
const PRODUCTION_ADAPTERS = {
  PERSISTENCE: 'dynamodb',
  ...DYNAMODB_TABLES,
  AUTH_PROVIDER: 'cognito',
  COGNITO_USER_POOL_ID: 'dummy-pool',
  COGNITO_CLIENT_ID: 'dummy-client',
};

describe('実行設定（環境変数）', () => {
  it('画面から置くファイルの保管先のバケット（HOSTED_FILE_SERVER_BUCKET）は、省略できる。形式が正しくない名前は、エラー', () => {
    expect(parseConfig({}).hostedFileServerBucket).toBeUndefined();
    expect(
      parseConfig({ HOSTED_FILE_SERVER_BUCKET: 'dummy-bucket-1' }).hostedFileServerBucket,
    ).toBe('dummy-bucket-1');
    for (const name of ['ab', 'UPPER-case', '-dummy-bucket', 'dummy_bucket']) {
      expect(() => parseConfig({ HOSTED_FILE_SERVER_BUCKET: name }), name).toThrow(ConfigError);
    }
  });

  it('何も指定しなければ、ローカルの既定値になる（メモリ上のデータ、初期ユーザーなし、スケジューラ無効）', () => {
    const config = parseConfig({});

    expect(config).toMatchObject({
      mode: 'local',
      host: '127.0.0.1',
      port: 8787,
      persistence: 'memory',
      seedMode: 'NONE',
      demoSeedDays: 3,
      evaluationOnWrite: 'sync',
      schedulerEnabled: false,
      defaultIngestionIntervalMinutes: 15,
      staleAfterIntervals: 3,
      logLevel: 'info',
      devApiEnabled: false,
      trustedProxyHops: 0,
    });
    expect(config.initialUser).toBeUndefined();
    expect(Object.keys(config.roles)).toEqual(['admin', 'general']);
  });

  it('PERSISTENCE=dynamodb: テーブル名・接続先・リージョンを読み込む（メモリ・ファイルでは、持たない）', () => {
    const local = parseConfig({
      PERSISTENCE: 'dynamodb',
      ...DYNAMODB_TABLES,
      DYNAMODB_ENDPOINT: 'http://127.0.0.1:18000',
      AWS_REGION: 'ap-northeast-1',
    });
    const aws = parseConfig({ PERSISTENCE: 'dynamodb', ...DYNAMODB_TABLES });

    expect(local.dynamodb).toEqual({
      observationsTable: 'dummy-observations',
      mainTable: 'dummy-main',
      endpoint: 'http://127.0.0.1:18000',
      region: 'ap-northeast-1',
    });
    expect(aws.dynamodb).toEqual({
      observationsTable: 'dummy-observations',
      mainTable: 'dummy-main',
      endpoint: undefined,
      region: undefined,
    });
    expect(parseConfig({ ...DYNAMODB_TABLES }).dynamodb).toBeUndefined();
  });

  it('PERSISTENCE=dynamodb: テーブル名の指定がなければ、設定エラーにする', () => {
    expect(() => parseConfig({ PERSISTENCE: 'dynamodb' })).toThrow(ConfigError);
    expect(() =>
      parseConfig({ PERSISTENCE: 'dynamodb', DYNAMODB_MAIN_TABLE: 'dummy-main' }),
    ).toThrow('DYNAMODB_OBSERVATIONS_TABLE');
    expect(() =>
      parseConfig({ PERSISTENCE: 'dynamodb', DYNAMODB_OBSERVATIONS_TABLE: 'dummy-observations' }),
    ).toThrow('DYNAMODB_MAIN_TABLE');
  });

  it('PERSISTENCE=dynamodb: 開発用 API（リセットで、全データを消す）とは、同時に使えない', () => {
    expect(() =>
      parseConfig({ PERSISTENCE: 'dynamodb', ...DYNAMODB_TABLES, DEV_API_ENABLED: 'true' }),
    ).toThrow('DEV_API_ENABLED');
  });

  it('AUTH_PROVIDER=cognito: ユーザープール・クライアントの ID とリージョンを読み込む。既定は local（Cognito の設定は、持たない）', () => {
    const cognito = parseConfig({
      PERSISTENCE: 'dynamodb',
      ...DYNAMODB_TABLES,
      AUTH_PROVIDER: 'cognito',
      COGNITO_USER_POOL_ID: 'dummy-pool',
      COGNITO_CLIENT_ID: 'dummy-client',
      AWS_REGION: 'ap-northeast-1',
    });

    expect(cognito.cognito).toEqual({
      userPoolId: 'dummy-pool',
      clientId: 'dummy-client',
      region: 'ap-northeast-1',
    });
    expect(parseConfig({}).cognito).toBeUndefined();
    expect(
      parseConfig({ COGNITO_USER_POOL_ID: 'dummy-pool', COGNITO_CLIENT_ID: 'dummy-client' })
        .cognito,
    ).toBeUndefined();
  });

  it('AUTH_PROVIDER=cognito: ID の指定がなければ、設定エラーにする', () => {
    const base = { PERSISTENCE: 'dynamodb', ...DYNAMODB_TABLES, AUTH_PROVIDER: 'cognito' };

    expect(() => parseConfig(base)).toThrow('COGNITO_USER_POOL_ID');
    expect(() => parseConfig({ ...base, COGNITO_USER_POOL_ID: 'dummy-pool' })).toThrow(
      'COGNITO_CLIENT_ID',
    );
    expect(() => parseConfig({ ...base, COGNITO_CLIENT_ID: 'dummy-client' })).toThrow(
      'COGNITO_USER_POOL_ID',
    );
  });

  it('AUTH_PROVIDER=cognito: PERSISTENCE=dynamodb が必要（ユーザーのロールと、ログインの試行回数の制限を、DynamoDB に持つ）', () => {
    expect(() =>
      parseConfig({
        AUTH_PROVIDER: 'cognito',
        COGNITO_USER_POOL_ID: 'dummy-pool',
        COGNITO_CLIENT_ID: 'dummy-client',
      }),
    ).toThrow('PERSISTENCE=dynamodb');
  });

  it('AUTH_PROVIDER=cognito: INITIAL_USER_*（環境変数の初期ユーザー）は、使えない', () => {
    for (const name of ['INITIAL_USER_ID', 'INITIAL_USER_NAME', 'INITIAL_USER_PASSWORD']) {
      expect(() =>
        parseConfig({
          PERSISTENCE: 'dynamodb',
          ...DYNAMODB_TABLES,
          AUTH_PROVIDER: 'cognito',
          COGNITO_USER_POOL_ID: 'dummy-pool',
          COGNITO_CLIENT_ID: 'dummy-client',
          [name]: 'dummy',
        }),
      ).toThrow('INITIAL_USER_*');
    }
  });

  it('不正な AUTH_PROVIDER は、設定エラーにする', () => {
    expect(() => parseConfig({ AUTH_PROVIDER: 'ldap' })).toThrow('AUTH_PROVIDER');
  });

  it('指定した値を読み込む', () => {
    const config = parseConfig({
      APP_MODE: 'test',
      PORT: '9000',
      PERSISTENCE: 'file',
      DATA_FILE: 'x/store.json',
      SEED_MODE: 'DEMO',
      SCHEDULER_ENABLED: 'true',
      SCHEDULER_TICK_SECONDS: '5',
      LOG_LEVEL: 'debug',
      DEFAULT_INGESTION_INTERVAL_MINUTES: '30',
      STALE_AFTER_INTERVALS: '2',
      INGESTION_RETRY_BASE_DELAY_MS: '0',
    });

    expect(config).toMatchObject({
      mode: 'test',
      port: 9000,
      persistence: 'file',
      dataFile: 'x/store.json',
      seedMode: 'DEMO',
      schedulerEnabled: true,
      schedulerTickSeconds: 5,
      logLevel: 'debug',
      defaultIngestionIntervalMinutes: 30,
      staleAfterIntervals: 2,
      ingestionRetryBaseDelayMs: 0,
    });
  });

  it('手動入力の保存の後の評価（EVALUATION_ON_WRITE）は、sync（既定）か deferred。それ以外は設定エラー', () => {
    expect(parseConfig({ EVALUATION_ON_WRITE: 'deferred' }).evaluationOnWrite).toBe('deferred');
    expect(parseConfig({ EVALUATION_ON_WRITE: 'sync' }).evaluationOnWrite).toBe('sync');
    expect(() => parseConfig({ EVALUATION_ON_WRITE: 'async' })).toThrow('EVALUATION_ON_WRITE');
  });

  describe('ログインの失敗の制限（接続元ごと。D-44）', () => {
    it('既定は、失敗 5 回 / 15 分（従来の値）', () => {
      expect(parseConfig({}).loginFailurePolicy).toEqual({ limit: 5, windowMinutes: 15 });
    });

    it('LOGIN_FAILURE_LIMIT・LOGIN_FAILURE_WINDOW_MINUTES で、回数・時間を変えられる（片方だけの指定もできる）', () => {
      expect(
        parseConfig({ LOGIN_FAILURE_LIMIT: '10', LOGIN_FAILURE_WINDOW_MINUTES: '30' })
          .loginFailurePolicy,
      ).toEqual({ limit: 10, windowMinutes: 30 });
      expect(parseConfig({ LOGIN_FAILURE_LIMIT: '8' }).loginFailurePolicy).toEqual({
        limit: 8,
        windowMinutes: 15,
      });
      expect(parseConfig({ LOGIN_FAILURE_WINDOW_MINUTES: '60' }).loginFailurePolicy).toEqual({
        limit: 5,
        windowMinutes: 60,
      });
    });

    it.each([
      ['回数の下限（1）', { LOGIN_FAILURE_LIMIT: '1' }, { limit: 1, windowMinutes: 15 }],
      ['回数の上限（100）', { LOGIN_FAILURE_LIMIT: '100' }, { limit: 100, windowMinutes: 15 }],
      ['時間の下限（1 分）', { LOGIN_FAILURE_WINDOW_MINUTES: '1' }, { limit: 5, windowMinutes: 1 }],
      [
        '時間の上限（1440 分 = 24 時間）',
        { LOGIN_FAILURE_WINDOW_MINUTES: '1440' },
        { limit: 5, windowMinutes: 1440 },
      ],
    ])('境界値: %s は、有効', (_name, env, expected) => {
      expect(parseConfig(env).loginFailurePolicy).toEqual(expected);
    });

    it.each([
      ['回数が 0', 'LOGIN_FAILURE_LIMIT', '0'],
      ['回数が 101（上限の外）', 'LOGIN_FAILURE_LIMIT', '101'],
      ['回数が小数', 'LOGIN_FAILURE_LIMIT', '2.5'],
      ['回数が数値でない', 'LOGIN_FAILURE_LIMIT', 'many'],
      ['時間が 0', 'LOGIN_FAILURE_WINDOW_MINUTES', '0'],
      ['時間が 1441（上限の外）', 'LOGIN_FAILURE_WINDOW_MINUTES', '1441'],
      ['時間が小数', 'LOGIN_FAILURE_WINDOW_MINUTES', '1.5'],
      ['時間が負', 'LOGIN_FAILURE_WINDOW_MINUTES', '-5'],
    ])('範囲外・不正な値は、設定エラー: %s', (_name, variable, value) => {
      expect(() => parseConfig({ [variable]: value })).toThrow(variable);
    });
  });

  describe('連携の破棄の期限（FEDERATION_EXPIRY_DAYS）', () => {
    it('既定は 30 日。環境変数で変えられる', () => {
      expect(parseConfig({}).federationExpiryDays).toBe(30);
      expect(parseConfig({ FEDERATION_EXPIRY_DAYS: '7' }).federationExpiryDays).toBe(7);
    });

    it.each([
      ['下限（1 日）', '1', 1],
      ['上限（365 日）', '365', 365],
    ])('境界値: %s は、有効', (_name, value, expected) => {
      expect(parseConfig({ FEDERATION_EXPIRY_DAYS: value }).federationExpiryDays).toBe(expected);
    });

    it.each([
      ['0 日', '0'],
      ['366 日（上限の外）', '366'],
      ['小数', '1.5'],
      ['数値でない', 'long'],
      ['負', '-1'],
    ])('範囲外・不正な値は、設定エラー: %s', (_name, value) => {
      expect(() => parseConfig({ FEDERATION_EXPIRY_DAYS: value })).toThrow(
        'FEDERATION_EXPIRY_DAYS',
      );
    });
  });

  describe('ファイル単位の失敗の通知（INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED。ADR-0019 の D-37）', () => {
    it('既定は、通知する。false を指定すると、通知しない', () => {
      expect(parseConfig({}).ingestionFileFailureNotificationEnabled).toBe(true);
      expect(
        parseConfig({ INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED: 'false' })
          .ingestionFileFailureNotificationEnabled,
      ).toBe(false);
    });
  });

  describe('取り込みの計測日時の未来の許容（INGESTION_FUTURE_TOLERANCE_MINUTES。ADR-0016 の D-13）', () => {
    it('既定は 5 分。分で指定できる（0〜60）', () => {
      expect(parseConfig({}).ingestionFutureToleranceMinutes).toBe(5);
      expect(
        parseConfig({ INGESTION_FUTURE_TOLERANCE_MINUTES: '10' }).ingestionFutureToleranceMinutes,
      ).toBe(10);
      expect(
        parseConfig({ INGESTION_FUTURE_TOLERANCE_MINUTES: '0' }).ingestionFutureToleranceMinutes,
      ).toBe(0);
      expect(
        parseConfig({ INGESTION_FUTURE_TOLERANCE_MINUTES: '60' }).ingestionFutureToleranceMinutes,
      ).toBe(60);
    });

    it.each([
      ['負', '-1'],
      ['上限（60）超', '61'],
      ['小数', '1.5'],
      ['数値でない', 'long'],
    ])('範囲外・不正な値は、設定エラー: %s', (_name, value) => {
      expect(() => parseConfig({ INGESTION_FUTURE_TOLERANCE_MINUTES: value })).toThrow(
        'INGESTION_FUTURE_TOLERANCE_MINUTES',
      );
    });
  });

  describe('農業情報基盤との連携の方式（FEDERATION_MODE。ADR-0024）', () => {
    it('既定は mock（モック。ローカル・テスト）。ngsi-ld を指定すると、NGSI-LD のアダプタを使う', () => {
      expect(parseConfig({}).federationMode).toBe('mock');
      expect(parseConfig({ FEDERATION_MODE: 'ngsi-ld' }).federationMode).toBe('ngsi-ld');
    });

    it('それ以外の値は、設定エラー', () => {
      expect(() => parseConfig({ FEDERATION_MODE: 'orion' })).toThrow('FEDERATION_MODE');
    });
  });

  describe('Web Push の実配信（WEB_PUSH_DELIVERY・WEB_PUSH_SUBJECT。ADR-0019 の D-36）', () => {
    const VAPID = {
      WEB_PUSH_DELIVERY: 'vapid',
      WEB_PUSH_PUBLIC_KEY: 'dummy-public-key',
      WEB_PUSH_SUBJECT: 'https://monitoring.example.test/',
    };

    it('既定は dummy（実際には送らない）。連絡先は、持たない', () => {
      const config = parseConfig({});

      expect(config.webPushDelivery).toBe('dummy');
      expect(config.webPushSubject).toBeUndefined();
    });

    it('vapid: 公開鍵と、連絡先（https の URL）があれば、実配信にする', () => {
      const config = parseConfig(VAPID);

      expect(config.webPushDelivery).toBe('vapid');
      expect(config.webPushPublicKey).toBe('dummy-public-key');
      expect(config.webPushSubject).toBe('https://monitoring.example.test/');
    });

    it('dummy のまま、公開鍵・連絡先を指定してもよい（購読は、受け付ける。配信は、しない）', () => {
      const config = parseConfig({ ...VAPID, WEB_PUSH_DELIVERY: 'dummy' });

      expect(config.webPushDelivery).toBe('dummy');
      expect(config.webPushPublicKey).toBe('dummy-public-key');
    });

    it.each([
      ['公開鍵がない', { WEB_PUSH_PUBLIC_KEY: undefined }, 'WEB_PUSH_PUBLIC_KEY'],
      ['連絡先がない', { WEB_PUSH_SUBJECT: undefined }, 'WEB_PUSH_SUBJECT'],
    ])('vapid で、%s場合は、設定エラー', (_name, override, variable) => {
      expect(() => parseConfig({ ...VAPID, ...override })).toThrow(ConfigError);
      expect(() => parseConfig({ ...VAPID, ...override })).toThrow(variable);
    });

    it.each(['mailto:person@example.test', 'http://monitoring.example.test/', 'monitoring'])(
      '連絡先は、https の URL のみ（%s は、設定エラー。個人のメールアドレスを、設定に持たない）',
      (subject) => {
        expect(() => parseConfig({ ...VAPID, WEB_PUSH_SUBJECT: subject })).toThrow(ConfigError);
      },
    );

    it('不正な WEB_PUSH_DELIVERY は、設定エラー', () => {
      expect(() => parseConfig({ WEB_PUSH_DELIVERY: 'real' })).toThrow(ConfigError);
    });

    it('Lambda の設定でも、同じ（vapid は、公開鍵・連絡先が必要）', () => {
      const lambda = { APP_MODE: 'local', PERSISTENCE: 'memory' };

      expect(parseLambdaConfig({ ...lambda, ...VAPID }).webPushDelivery).toBe('vapid');
      expect(() => parseLambdaConfig({ ...lambda, WEB_PUSH_DELIVERY: 'vapid' })).toThrow(
        ConfigError,
      );
    });
  });

  describe('ファイルサーバー（HTTP）の内部のアドレスの許可（HTTP_FILE_SOURCE_ALLOW_PRIVATE。ADR-0022）', () => {
    it('既定は、拒否（SSRF の対策）', () => {
      expect(parseConfig({}).httpFileSourceAllowPrivate).toBe(false);
      expect(
        parseConfig({ HTTP_FILE_SOURCE_ALLOW_PRIVATE: 'false' }).httpFileSourceAllowPrivate,
      ).toBe(false);
    });

    it('ローカル・テストでは、true を指定すると、許可する', () => {
      expect(
        parseConfig({ HTTP_FILE_SOURCE_ALLOW_PRIVATE: 'true' }).httpFileSourceAllowPrivate,
      ).toBe(true);
      expect(
        parseConfig({ APP_MODE: 'test', HTTP_FILE_SOURCE_ALLOW_PRIVATE: 'true' })
          .httpFileSourceAllowPrivate,
      ).toBe(true);
    });

    it('本番（APP_MODE=production）では、指定しても、拒否する', () => {
      expect(
        parseConfig({
          APP_MODE: 'production',
          HTTP_FILE_SOURCE_ALLOW_PRIVATE: 'true',
          ...PRODUCTION_ADAPTERS,
        }).httpFileSourceAllowPrivate,
      ).toBe(false);
    });
  });

  describe('秘密情報の保管（CREDENTIAL_STORE・CREDENTIAL_PATH_PREFIX。D-55）', () => {
    it('既定は、メモリ（ローカル・テスト）。接頭辞は、なし', () => {
      expect(parseConfig({}).secrets).toEqual({ provider: 'memory' });
    });

    it('ssm（パラメータストア）は、パスの接頭辞が要る', () => {
      expect(
        parseConfig({ CREDENTIAL_STORE: 'ssm', CREDENTIAL_PATH_PREFIX: '/sfm/development/' })
          .secrets,
      ).toEqual({ provider: 'ssm', pathPrefix: '/sfm/development/' });
      expect(() => parseConfig({ CREDENTIAL_STORE: 'ssm' })).toThrow('CREDENTIAL_PATH_PREFIX');
    });

    it.each([
      ['先頭が / でない', 'sfm/development/'],
      ['末尾が / でない', '/sfm/development'],
      ['大文字', '/SFM/development/'],
      ['空の階層', '/sfm//development/'],
      ['上の階層への移動', '/sfm/../development/'],
      ['空白を含む', '/sfm/dev elopment/'],
    ])('パスの接頭辞が不正なときは、設定エラー: %s', (_name, prefix) => {
      expect(() =>
        parseConfig({ CREDENTIAL_STORE: 'ssm', CREDENTIAL_PATH_PREFIX: prefix }),
      ).toThrow('CREDENTIAL_PATH_PREFIX');
    });

    it('不明な保管先は、設定エラー', () => {
      expect(() => parseConfig({ CREDENTIAL_STORE: 'vault' })).toThrow('CREDENTIAL_STORE');
    });

    it('メモリのときは、接頭辞を指定しても、使わない（設定エラーにしない）', () => {
      expect(parseConfig({ CREDENTIAL_PATH_PREFIX: '/sfm/development/' }).secrets).toEqual({
        provider: 'memory',
      });
    });
  });

  it('デモデータの日数（DEMO_SEED_DAYS）は、1〜31 の整数。範囲外は設定エラー', () => {
    expect(parseConfig({ DEMO_SEED_DAYS: '30' }).demoSeedDays).toBe(30);
    expect(parseConfig({ DEMO_SEED_DAYS: '1' }).demoSeedDays).toBe(1);
    expect(parseConfig({ DEMO_SEED_DAYS: '31' }).demoSeedDays).toBe(31);
    expect(() => parseConfig({ DEMO_SEED_DAYS: '0' })).toThrow('DEMO_SEED_DAYS');
    expect(() => parseConfig({ DEMO_SEED_DAYS: '32' })).toThrow('DEMO_SEED_DAYS');
    expect(() => parseConfig({ DEMO_SEED_DAYS: '1.5' })).toThrow('DEMO_SEED_DAYS');
  });

  it('本番では、開発用 API を無効にする', () => {
    expect(parseConfig({ APP_MODE: 'production', ...PRODUCTION_ADAPTERS }).devApiEnabled).toBe(
      false,
    );
  });

  describe('本番（APP_MODE=production）の必須の設定（ADR-0009）', () => {
    it('DynamoDB と Cognito がそろっていれば、読み込める', () => {
      const config = parseConfig({ APP_MODE: 'production', ...PRODUCTION_ADAPTERS });

      expect(config).toMatchObject({ mode: 'production', persistence: 'dynamodb' });
      expect(config.dynamodb).toBeDefined();
      expect(config.cognito).toBeDefined();
    });

    it.each([
      ['何も指定しない', {}],
      ['認証が Cognito でない', { ...PRODUCTION_ADAPTERS, AUTH_PROVIDER: 'local' }],
      ['データが DynamoDB でない', { ...PRODUCTION_ADAPTERS, PERSISTENCE: 'memory' }],
    ])('%s場合は、設定エラーにする', (_name, adapters) => {
      expect(() => parseConfig({ APP_MODE: 'production', ...adapters })).toThrow(ConfigError);
    });
  });

  describe('Lambda の設定', () => {
    const lambdaEnv = { APP_MODE: 'production', ...PRODUCTION_ADAPTERS };

    it('開発用 API・スケジューラを、指定があっても使えなくする', () => {
      // DynamoDB の設定は、DEV_API_ENABLED そのものを拒否する。上書きは、メモリの設定で確かめる
      const config = parseLambdaConfig({
        APP_MODE: 'test',
        PERSISTENCE: 'memory',
        DEV_API_ENABLED: 'true',
        SCHEDULER_ENABLED: 'true',
      });

      expect(config.devApiEnabled).toBe(false);
      expect(config.schedulerEnabled).toBe(false);
    });

    it('SEED_MODE の指定は、起動のたびにデモデータを投入してしまうため、設定エラーにする', () => {
      expect(() => parseLambdaConfig({ ...lambdaEnv, SEED_MODE: 'DEMO' })).toThrow('SEED_MODE');
    });
  });

  describe('開発用 API の有効化（V-001）', () => {
    it('DEV_API_ENABLED=true と明示したときだけ有効にする（ローカル・テスト）', () => {
      expect(parseConfig({ APP_MODE: 'local' }).devApiEnabled).toBe(false);
      expect(parseConfig({ APP_MODE: 'test' }).devApiEnabled).toBe(false);
      expect(parseConfig({ APP_MODE: 'local', DEV_API_ENABLED: 'true' }).devApiEnabled).toBe(true);
      expect(parseConfig({ APP_MODE: 'test', DEV_API_ENABLED: 'true' }).devApiEnabled).toBe(true);
      expect(parseConfig({ APP_MODE: 'test', DEV_API_ENABLED: 'false' }).devApiEnabled).toBe(false);
    });

    it('本番では、DEV_API_ENABLED=true を、設定エラーにする（本番は DynamoDB 必須で、開発用 API を使えない）', () => {
      expect(() =>
        parseConfig({ APP_MODE: 'production', ...PRODUCTION_ADAPTERS, DEV_API_ENABLED: 'true' }),
      ).toThrow('DEV_API_ENABLED');
    });

    it('真偽値でない指定は、設定エラーにする', () => {
      expect(() => parseConfig({ DEV_API_ENABLED: 'yes' })).toThrow('DEV_API_ENABLED');
    });

    it.each(['0.0.0.0', '::', '192.168.0.10', 'example.test', '::ffff:127.0.0.1', '127.0.0.256'])(
      '開発用 API が有効なとき、ループバック以外の HOST（%s）は、設定エラーにする',
      (host) => {
        expect(() => parseConfig({ DEV_API_ENABLED: 'true', HOST: host })).toThrow(ConfigError);
        expect(() => parseConfig({ DEV_API_ENABLED: 'true', HOST: host })).toThrow('HOST');
        expect(() => parseConfig({ DEV_API_ENABLED: 'true', HOST: host })).toThrow(
          'DEV_API_ENABLED',
        );
      },
    );

    it.each(['127.0.0.1', 'localhost', 'LOCALHOST', '::1', '[::1]', '127.0.0.2'])(
      '開発用 API が有効なとき、ループバックの HOST（%s）は、読み込める',
      (host) => {
        expect(parseConfig({ DEV_API_ENABLED: 'true', HOST: host }).host).toBe(host);
      },
    );

    it('開発用 API が無効なら、HOST は何でもよい（従来どおり）', () => {
      expect(parseConfig({ HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
      expect(parseConfig({ DEV_API_ENABLED: 'false', HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
    });

    it('本番では、HOST が公開用でも、従来どおり DEV_API_ENABLED 未指定なら読み込める', () => {
      expect(
        parseConfig({ APP_MODE: 'production', ...PRODUCTION_ADAPTERS, HOST: '0.0.0.0' }).host,
      ).toBe('0.0.0.0');
    });
  });

  describe('利用者の IP のヘッダー（CLIENT_IP_HEADER）', () => {
    it('既定は指定なし。指定したヘッダー名は、小文字にして読み込む', () => {
      expect(parseConfig({}).clientIpHeader).toBeUndefined();
      expect(
        parseConfig({
          CLIENT_IP_HEADER: 'X-Sfm-Viewer-Ip',
          ORIGIN_VERIFY_SECRET: 'dummyOriginSecret0123456789abcdefABCDEF',
        }).clientIpHeader,
      ).toBe('x-sfm-viewer-ip');
    });

    it.each(['x sfm', 'x-sfm:ip', 'x-sfm\nip'])(
      'ヘッダー名として不正な値（%j）は、設定エラーにする',
      (value) => {
        expect(() => parseConfig({ CLIENT_IP_HEADER: value })).toThrow('CLIENT_IP_HEADER');
      },
    );
  });

  describe('秘密のヘッダーの検証（ORIGIN_VERIFY_SECRET）', () => {
    const SECRET = 'dummyOriginSecret0123456789abcdefABCDEF0123456789';

    it('既定は指定なし（検証しない）。指定した値を、そのまま読み込む', () => {
      expect(parseConfig({}).originVerifySecret).toBeUndefined();
      expect(parseConfig({ ORIGIN_VERIFY_SECRET: SECRET }).originVerifySecret).toBe(SECRET);
    });

    const ARN = 'arn:aws:secretsmanager:ap-northeast-1:111111111111:secret:SfmOriginSecret-AbCdEf';

    it('秘密の保管先の ARN（ORIGIN_VERIFY_ARN。秘密の値ではない）は、既定は指定なし。指定した値を、読み込む。ARN として正しくない値は、設定エラー', () => {
      expect(parseConfig({}).originVerifyArn).toBeUndefined();
      expect(parseConfig({ ORIGIN_VERIFY_ARN: ARN }).originVerifyArn).toBe(ARN);
      for (const value of ['', 'not-an-arn', 'arn:aws:s3:::bucket']) {
        expect(() => parseConfig({ ORIGIN_VERIFY_ARN: value }), value).toThrow('ORIGIN_VERIFY_ARN');
      }
    });

    it('Lambda では、秘密の値を環境変数（ORIGIN_VERIFY_SECRET）で渡せない（ARN で指定する。秘密を、Lambda の設定に持たない）', () => {
      const lambda = { APP_MODE: 'test', PERSISTENCE: 'memory' };

      expect(parseLambdaConfig({ ...lambda, ORIGIN_VERIFY_ARN: ARN }).originVerifyArn).toBe(ARN);
      expect(() => parseLambdaConfig({ ...lambda, ORIGIN_VERIFY_SECRET: SECRET })).toThrow(
        'ORIGIN_VERIFY_ARN',
      );
    });

    it.each([
      'short',
      'has space 0123456789012345678901234567890123',
      'with-dash-0123456789012345678901234567890123',
      '',
    ])(
      '短すぎる・英数字以外を含む・空の値は、設定エラーにする（エラーの内容に、値を含めない）',
      (value) => {
        let message = '';
        try {
          parseConfig({ ORIGIN_VERIFY_SECRET: value });
        } catch (error) {
          message = error instanceof Error ? error.message : '';
        }
        expect(message).toContain('ORIGIN_VERIFY_SECRET');
        if (value !== '') {
          expect(message).not.toContain(value);
        }
      },
    );
  });

  describe('信頼するプロキシの段数（V-007）', () => {
    it('既定は 0（X-Forwarded-For を信頼しない）。指定した段数を読み込む', () => {
      expect(parseConfig({}).trustedProxyHops).toBe(0);
      expect(parseConfig({ TRUSTED_PROXY_HOPS: '2' }).trustedProxyHops).toBe(2);
    });

    it.each(['-1', '11', 'abc', '1.5'])('範囲外・不正な値（%s）は、設定エラーにする', (value) => {
      expect(() => parseConfig({ TRUSTED_PROXY_HOPS: value })).toThrow('TRUSTED_PROXY_HOPS');
    });
  });

  describe('接続元の識別設定の組み合わせ', () => {
    const SECRET = 'dummyOriginSecret0123456789abcdefABCDEF';
    const ARN =
      'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:dummy-origin-secret-AbCdEf';
    const lambdaEnv = { APP_MODE: 'production', ...PRODUCTION_ADAPTERS };

    it('CLIENT_IP_HEADER だけ（オリジン秘密なし）は、設定エラーにする（偽装された接続元で、ログインの制限を回避されるため）', () => {
      expect(() => parseConfig({ CLIENT_IP_HEADER: 'x-sfm-viewer-ip' })).toThrow(
        /CLIENT_IP_HEADER.*ORIGIN_VERIFY_SECRET.*ORIGIN_VERIFY_ARN/,
      );
    });

    it('CLIENT_IP_HEADER は、ORIGIN_VERIFY_SECRET か ORIGIN_VERIFY_ARN があれば、読み込める', () => {
      expect(
        parseConfig({ CLIENT_IP_HEADER: 'x-sfm-viewer-ip', ORIGIN_VERIFY_SECRET: SECRET })
          .clientIpHeader,
      ).toBe('x-sfm-viewer-ip');
      expect(
        parseConfig({ CLIENT_IP_HEADER: 'x-sfm-viewer-ip', ORIGIN_VERIFY_ARN: ARN }).clientIpHeader,
      ).toBe('x-sfm-viewer-ip');
    });

    it('CLIENT_IP_HEADER を指定しなければ、オリジン秘密の有無にかかわらず、従来どおり読み込める', () => {
      expect(parseConfig({}).clientIpHeader).toBeUndefined();
      expect(parseConfig({ ORIGIN_VERIFY_SECRET: SECRET }).originVerifySecret).toBe(SECRET);
      expect(parseConfig({ ORIGIN_VERIFY_ARN: ARN }).originVerifyArn).toBe(ARN);
    });

    it('エラーのメッセージに、秘密の値・ARN を含めない', () => {
      const message = (() => {
        try {
          parseConfig({ CLIENT_IP_HEADER: 'x-sfm-viewer-ip', ORIGIN_VERIFY_SECRET: 'short' });
          return '';
        } catch (error) {
          return error instanceof Error ? error.message : '';
        }
      })();
      expect(message).not.toContain('short');
    });

    it.each(['1', '2', '10'])(
      'Lambda では、TRUSTED_PROXY_HOPS=%s は、設定エラーにする（関数の URL が X-Forwarded-For を切り詰めるため）',
      (value) => {
        expect(() => parseLambdaConfig({ ...lambdaEnv, TRUSTED_PROXY_HOPS: value })).toThrow(
          'TRUSTED_PROXY_HOPS',
        );
      },
    );

    it.each([undefined, '0', ''])(
      'Lambda では、TRUSTED_PROXY_HOPS が未指定・0・空文字（%j）なら、読み込める',
      (value) => {
        const env = value === undefined ? lambdaEnv : { ...lambdaEnv, TRUSTED_PROXY_HOPS: value };
        expect(parseLambdaConfig(env).trustedProxyHops).toBe(0);
      },
    );

    it('Node サーバー（Lambda ではない）の TRUSTED_PROXY_HOPS=1 は、従来どおり読み込める', () => {
      expect(parseConfig({ TRUSTED_PROXY_HOPS: '1' }).trustedProxyHops).toBe(1);
    });

    it('評価環境の API の Lambda の設定（CLIENT_IP_HEADER と ORIGIN_VERIFY_ARN の組・TRUSTED_PROXY_HOPS なし）は、読み込める', () => {
      const config = parseLambdaConfig({
        ...lambdaEnv,
        CLIENT_IP_HEADER: 'x-sfm-viewer-ip',
        ORIGIN_VERIFY_ARN: ARN,
      });
      expect(config.clientIpHeader).toBe('x-sfm-viewer-ip');
      expect(config.trustedProxyHops).toBe(0);
    });

    it('Lambda でも、CLIENT_IP_HEADER だけ（オリジン秘密なし）は、設定エラーにする', () => {
      expect(() =>
        parseLambdaConfig({ ...lambdaEnv, CLIENT_IP_HEADER: 'x-sfm-viewer-ip' }),
      ).toThrow('CLIENT_IP_HEADER');
    });
  });

  describe('数値の環境変数の空文字と範囲', () => {
    const DEFAULTED = [
      ['PORT', 8787, (c: ReturnType<typeof parseConfig>) => c.port],
      ['DEMO_SEED_DAYS', 3, (c: ReturnType<typeof parseConfig>) => c.demoSeedDays],
      ['SCHEDULER_TICK_SECONDS', 30, (c: ReturnType<typeof parseConfig>) => c.schedulerTickSeconds],
      [
        'DEFAULT_INGESTION_INTERVAL_MINUTES',
        15,
        (c: ReturnType<typeof parseConfig>) => c.defaultIngestionIntervalMinutes,
      ],
      ['STALE_AFTER_INTERVALS', 3, (c: ReturnType<typeof parseConfig>) => c.staleAfterIntervals],
      [
        'INGESTION_RETRY_BASE_DELAY_MS',
        1000,
        (c: ReturnType<typeof parseConfig>) => c.ingestionRetryBaseDelayMs,
      ],
      ['TRUSTED_PROXY_HOPS', 0, (c: ReturnType<typeof parseConfig>) => c.trustedProxyHops],
    ] as const;

    it.each(DEFAULTED)(
      '%s は、空文字・空白のみなら、未指定として既定を使う',
      (name, expected, read) => {
        expect(read(parseConfig({ [name]: '' }))).toBe(expected);
        expect(read(parseConfig({ [name]: ' ' }))).toBe(expected);
      },
    );

    it('そのほかの数値の変数も、空文字なら既定を使う', () => {
      const config = parseConfig({
        FEDERATION_EXPIRY_DAYS: '',
        INGESTION_FUTURE_TOLERANCE_MINUTES: '',
        LOGIN_FAILURE_LIMIT: '',
        LOGIN_FAILURE_WINDOW_MINUTES: '',
      });
      const defaults = parseConfig({});

      expect(config.federationExpiryDays).toBe(defaults.federationExpiryDays);
      expect(config.ingestionFutureToleranceMinutes).toBe(defaults.ingestionFutureToleranceMinutes);
      expect(config.loginFailurePolicy).toEqual(defaults.loginFailurePolicy);
    });

    it('明示の 0 は、0 として読む（空文字とは区別する）', () => {
      expect(parseConfig({ PORT: '0' }).port).toBe(0);
      expect(parseConfig({ INGESTION_RETRY_BASE_DELAY_MS: '0' }).ingestionRetryBaseDelayMs).toBe(0);
    });

    it('SCHEDULER_TICK_SECONDS の範囲は 1〜600', () => {
      expect(parseConfig({ SCHEDULER_TICK_SECONDS: '600' }).schedulerTickSeconds).toBe(600);
      expect(() => parseConfig({ SCHEDULER_TICK_SECONDS: '601' })).toThrow(
        'SCHEDULER_TICK_SECONDS',
      );
    });

    it('INGESTION_RETRY_BASE_DELAY_MS の範囲は 0〜60000', () => {
      expect(
        parseConfig({ INGESTION_RETRY_BASE_DELAY_MS: '60000' }).ingestionRetryBaseDelayMs,
      ).toBe(60_000);
      expect(() => parseConfig({ INGESTION_RETRY_BASE_DELAY_MS: '60001' })).toThrow(
        'INGESTION_RETRY_BASE_DELAY_MS',
      );
    });

    it('範囲外のエラーは、変数名だけを示し、値を含めない', () => {
      expect.assertions(2);

      try {
        parseConfig({ SCHEDULER_TICK_SECONDS: '98765' });
      } catch (error) {
        expect((error as Error).message).toContain('SCHEDULER_TICK_SECONDS');
        expect((error as Error).message).not.toContain('98765');
      }
    });
  });

  it.each([
    ['PORT', { PORT: 'abc' }],
    ['PORT', { PORT: '70000' }],
    ['APP_MODE', { APP_MODE: 'staging' }],
    ['DEFAULT_INGESTION_INTERVAL_MINUTES', { DEFAULT_INGESTION_INTERVAL_MINUTES: '7' }],
    ['SCHEDULER_ENABLED', { SCHEDULER_ENABLED: 'yes' }],
    ['LOG_LEVEL', { LOG_LEVEL: 'verbose' }],
  ])('%s が不正なら、設定エラーにして、変数名だけを示す（値は示さない）', (name, env) => {
    expect.assertions(3);

    try {
      parseConfig(env);
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).toContain(name);
      expect((error as Error).message).not.toContain(Object.values(env)[0]);
    }
  });

  describe('最初のユーザー（環境変数の初期ユーザー）', () => {
    it('3つの変数がそろっていれば、既定のロール（管理者）で読み込む', () => {
      expect(parseConfig(INITIAL_USER).initialUser).toEqual({
        userId: 'first-user',
        userName: '最初のユーザー',
        password: 'Dummy-Passw0rd-1',
        role: 'admin',
      });
    });

    it('一部だけの指定は、設定エラーにする', () => {
      expect(() => parseConfig({ INITIAL_USER_ID: 'a' })).toThrow('すべて指定してください');
    });

    it('ユーザーIDの形式・パスワードの条件を満たさなければ、設定エラーにする', () => {
      expect(() => parseConfig({ ...INITIAL_USER, INITIAL_USER_ID: '日本語' })).toThrow(
        'INITIAL_USER_ID',
      );
      expect(() => parseConfig({ ...INITIAL_USER, INITIAL_USER_PASSWORD: 'weak' })).toThrow(
        'パスワードの条件',
      );
    });
  });

  describe('ロール定義（設定でロールと権限を割り当てる）', () => {
    const roles = JSON.stringify({
      admin: { name: '管理者', permissions: ['user:manage'] },
      viewer: { name: '閲覧者', permissions: [] },
    });

    it('JSON で、ロールごとの権限を指定できる', () => {
      expect(parseConfig({ ROLE_DEFINITIONS_JSON: roles }).roles).toEqual({
        admin: { name: '管理者', permissions: ['user:manage'] },
        viewer: { name: '閲覧者', permissions: [] },
      });
    });

    it('初期ユーザーのロールは、指定がなければ最初のロール。指定すれば、そのロール', () => {
      expect(parseConfig({ ...INITIAL_USER, ROLE_DEFINITIONS_JSON: roles }).initialUser?.role).toBe(
        'admin',
      );
      expect(
        parseConfig({ ...INITIAL_USER, ROLE_DEFINITIONS_JSON: roles, INITIAL_USER_ROLE: 'viewer' })
          .initialUser?.role,
      ).toBe('viewer');
    });

    it.each([
      ['JSON として読み取れない', 'not json'],
      ['権限の名前が不正', JSON.stringify({ admin: { name: 'x', permissions: ['everything'] } })],
      ['名称がない', JSON.stringify({ admin: { permissions: [] } })],
    ])('%s ロール定義は、設定エラーにする', (_name, value) => {
      expect(() => parseConfig({ ROLE_DEFINITIONS_JSON: value })).toThrow(ConfigError);
    });

    it('初期ユーザーのロールの既定は、ユーザー管理の権限を持つ最初のロール（記述の順序で、管理できない初期ユーザーにならない。V-011）', () => {
      const reversed = JSON.stringify({
        viewer: { name: '閲覧者', permissions: [] },
        admin: { name: '管理者', permissions: ['user:manage'] },
      });

      expect(
        parseConfig({ ...INITIAL_USER, ROLE_DEFINITIONS_JSON: reversed }).initialUser?.role,
      ).toBe('admin');
    });

    it('ユーザー管理の権限を持つロールがなく、INITIAL_USER_ROLE も指定しなければ、設定エラーにする（V-011）', () => {
      const noManager = JSON.stringify({ viewer: { name: '閲覧者', permissions: [] } });

      expect(() => parseConfig({ ...INITIAL_USER, ROLE_DEFINITIONS_JSON: noManager })).toThrow(
        'INITIAL_USER_ROLE',
      );
      expect(
        parseConfig({
          ...INITIAL_USER,
          ROLE_DEFINITIONS_JSON: noManager,
          INITIAL_USER_ROLE: 'viewer',
        }).initialUser?.role,
      ).toBe('viewer');
    });

    it('初期ユーザーのロールが、ロール定義にない場合は、設定エラーにする', () => {
      expect(() =>
        parseConfig({ ...INITIAL_USER, ROLE_DEFINITIONS_JSON: roles, INITIAL_USER_ROLE: 'none' }),
      ).toThrow('INITIAL_USER_ROLE');
      expect(() => parseConfig({ ...INITIAL_USER, ROLE_DEFINITIONS_JSON: '{}' })).toThrow(
        'INITIAL_USER_ROLE',
      );
    });
  });
});
