/**
 * アダプタ（ポートの実装）の組み立て。設定に応じて、ストレージ・認証・秘密情報の保管先・Web Push・農業情報基盤・
 * ファイルの保管先・開発用のモックを選ぶ。
 */

import { createAccessPolicy } from '../application/auth/access-policy.ts';
import type { ClockPort } from '../application/ports/clock-port.ts';
import type { Logger } from '../application/ports/logger-port.ts';
import type { AppSettings } from '../application/settings.ts';
import { S3Client } from '@aws-sdk/client-s3';
import { SSMClient } from '@aws-sdk/client-ssm';
import { createDefaultFormatProfileRegistry } from '../infrastructure/format-profiles/declarative-profile.ts';
import { createDummyWebPush } from '../infrastructure/local/dummy-web-push.ts';
import {
  API_AWS_CLIENT_TIMEOUTS,
  createAwsClientConfig,
} from '../infrastructure/aws-client-config.ts';
import { createFaultController } from '../infrastructure/local/faults.ts';
import { createMemorySecretPort } from '../infrastructure/local/env-secret.ts';
import { createSsmSecretPort } from '../infrastructure/ssm/ssm-secret.ts';
import { createS3HostedFileStore } from '../infrastructure/s3/s3-hosted-file-store.ts';
import { createMemoryHostedFileStore } from '../infrastructure/local/memory-hosted-file-store.ts';
import type { HostedFileStorePort } from '../application/ports/hosted-file-store-port.ts';
import { createLibrarySender } from '../infrastructure/web-push/library-sender.ts';
import { createWebPushNotifier } from '../infrastructure/web-push/web-push-notifier.ts';
import type { NotifierPort } from '../application/ports/notifier-port.ts';
import type { SecretPort } from '../application/ports/secret-port.ts';
import { createMockFederation } from '../infrastructure/local/mock-federation.ts';
import { createNgsiLdFederation } from '../infrastructure/http/ngsi-ld-federation.ts';
import { createHttpNgsiLdTransport } from '../infrastructure/http/ngsi-ld-http-transport.ts';
import { createFederationConnectionStore } from '../application/federation/federation-connection-store.ts';
import type { FederationPort } from '../application/ports/federation-port.ts';
import type { AppConfig } from './config.ts';
import type { ContainerOverrides } from './container-types.ts';
import { buildDynamoStorage, buildLocalStorage } from './build-storage.ts';
import { buildIdentity } from './build-identity.ts';

/** アダプタ（ポートの実装）: Repository、秘密情報の保管先、Web Push、農業情報基盤、ファイルの保管先、開発用のモック、認証。設定に応じて選ぶ。 */
export function buildAdapters(
  config: AppConfig,
  settings: AppSettings,
  clock: ClockPort,
  logger: Logger,
  overrides: ContainerOverrides,
) {
  const storage =
    config.dynamodb === undefined
      ? buildLocalStorage(config, logger, clock)
      : buildDynamoStorage(
          config.dynamodb,
          clock,
          config.loginFailurePolicy,
          config.originVerifySecret,
          logger,
        );
  const { repositories, store, prepare } = storage;

  const faults = {
    federation: createFaultController(),
    webPush: createFaultController(),
  };
  const mocks = {
    federation: createMockFederation({ faults: faults.federation, clock }),
    webPush: createDummyWebPush({ faults: faults.webPush }),
  };
  // 秘密情報の保管先: パラメータストア（本番・開発サイト）、または、メモリ（ローカル・テスト）。使う場所は、HTTP の取り込み・認証情報の登録・Web Push など
  // メモリの保管先は、開発用のリセットで消すため、変数に持つ（パラメータストアのときは、使わない）
  const memorySecrets = createMemorySecretPort();
  const secrets: SecretPort =
    config.secrets.provider === 'ssm' && config.secrets.pathPrefix !== undefined
      ? createSsmSecretPort({
          client:
            overrides.ssmClient ?? new SSMClient(createAwsClientConfig(API_AWS_CLIENT_TIMEOUTS)),
          pathPrefix: config.secrets.pathPrefix,
          logger,
        })
      : memorySecrets;
  // Web Push の配信: vapid なら、プッシュサービスへ実際に送る（秘密鍵は、秘密情報から読む）。それ以外は、ダミー（記録だけ）
  const webPush: NotifierPort =
    config.webPushDelivery === 'vapid' &&
    config.webPushPublicKey !== undefined &&
    config.webPushSubject !== undefined
      ? createWebPushNotifier({
          secrets,
          publicKey: config.webPushPublicKey,
          subject: config.webPushSubject,
          send: overrides.webPushSender ?? createLibrarySender(),
          logger,
        })
      : mocks.webPush;
  const policy = createAccessPolicy(config.roles);
  const { auth, credentials } = buildIdentity(config, storage, clock, overrides);
  // 取り込みの解釈の仕様（FormatProfile）は、不変のため、取り込みと設定の参照で共有する
  const profiles = createDefaultFormatProfileRegistry();
  // 農業情報基盤への連携: FEDERATION_MODE=ngsi-ld のとき、NGSI-LD のアダプタ（接続先・テナント・context は、設定から読む。ADR-0024）。
  // 既定は、モック（ローカル・テスト）。アダプタでは、接続先が未設定のあいだ、連携は保留になる（モックのように、受け取ったことにしない）
  const federationConnection = createFederationConnectionStore({
    settings: repositories.settings,
    secrets,
  });
  const federationTransport =
    overrides.federationTransport ??
    createHttpNgsiLdTransport({ allowPrivateAddresses: config.httpFileSourceAllowPrivate });
  // 画面から置くファイルの保管先: バケットがあれば S3、なければ、本番は機能なし・それ以外はメモリ。テストの差し替えが優先
  const hostedFileStore: HostedFileStorePort | undefined =
    overrides.hostedFileStore === null
      ? undefined
      : (overrides.hostedFileStore ??
        (config.hostedFileServerBucket !== undefined
          ? createS3HostedFileStore({
              client: new S3Client(createAwsClientConfig(API_AWS_CLIENT_TIMEOUTS)),
              bucket: config.hostedFileServerBucket,
            })
          : config.mode === 'production'
            ? undefined
            : createMemoryHostedFileStore(clock)));
  const federationPort: FederationPort =
    config.federationMode === 'ngsi-ld'
      ? createNgsiLdFederation({
          connection: () => federationConnection.get(),
          transport: federationTransport,
          equipment: repositories.equipment,
          timeoutMs: settings.federation.ioTimeoutMs,
        })
      : mocks.federation;
  return {
    repositories,
    store,
    prepare,
    jobLock: storage.jobLock,
    faults,
    mocks,
    memorySecrets,
    federationPort,
    federationTransport,
    federationConnection,
    webPush,
    secrets,
    hostedFileStore,
    policy,
    auth,
    credentials,
    profiles,
  };
}

export type Adapters = ReturnType<typeof buildAdapters>;
