/**
 * コンテナ（組み立ての結果）と、組み立ての差し替え（テスト用）の型。
 * 組み立ての各部分（build-*.ts）が、container.ts に依存せずに、この型を使えるよう、分けている。
 */

import type { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import type { AccessPolicy } from '../application/auth/access-policy.ts';
import type { EquipmentConnections } from '../application/ingestion/equipment-connections.ts';
import type { IngestionSettings } from '../application/ingestion/ingestion-settings.ts';
import type { EvaluationService } from '../application/evaluation/evaluation-service.ts';
import type { FederationService } from '../application/federation/federation-service.ts';
import type { IdGeneratorPort } from '../application/ports/id-generator-port.ts';
import type { CredentialPort } from '../application/ports/credential-port.ts';
import type { HostedFileStorePort } from '../application/ports/hosted-file-store-port.ts';
import type { JobLockPort } from '../application/ports/job-lock-port.ts';
import type { Logger } from '../application/ports/logger-port.ts';
import type { Repositories } from '../application/ports/repositories.ts';
import type { SecretPort } from '../application/ports/secret-port.ts';
import type { AppSettings } from '../application/settings.ts';
import type { NgsiLdTransport } from '../infrastructure/http/ngsi-ld-http-transport.ts';
import type { ControllableClock } from '../infrastructure/local/clocks.ts';
import type { SsmCommandSender } from '../infrastructure/ssm/ssm-secret.ts';
import type { WebPushSender } from '../infrastructure/web-push/web-push-notifier.ts';
import type { ApiDeps } from '../presentation/api-deps.ts';
import type { AppConfig } from './config.ts';

/** API（提示層）の依存（ApiDeps）に加えて、コンテナが持つ項目。ジョブ・コマンド（CLI）・テストが使う。 */
export interface ContainerExtras {
  readonly config: AppConfig;
  readonly repositories: Repositories;
  /** 資格情報（パスワード）の管理。最初のユーザーを作るコマンドが使う。 */
  readonly credentials: CredentialPort;
  readonly policy: AccessPolicy;
  readonly evaluationService: EvaluationService;
  /** 農業情報基盤との連携（連携キューへの追加・送信）。 */
  readonly federationService: FederationService;
  readonly ingestionSettings: IngestionSettings;
  /** 設備ごとのファイルサーバーの接続（ADR-0026）。 */
  readonly equipmentConnections: EquipmentConnections;
  /** ジョブの排他（EventBridge からの起動。ジョブの Lambda が使う）。 */
  readonly jobLock: JobLockPort;
  /** 秘密情報の保管先（接続先の認証情報・Web Push の秘密鍵。値は、ログ・画面・履歴に出さない）。 */
  readonly secrets: SecretPort;
  /** 画面から置く、取り込み用のファイルの保管先（ADR-0027）。本番で、バケットが未設定のときは、undefined（機能なし）。 */
  readonly hostedFileStore: HostedFileStorePort | undefined;
  /** CloudFront が付ける秘密のヘッダーの値（関数の URL の直接の呼び出しの拒否。未指定は検証しない）。 */
  readonly originVerifySecret: string | undefined;
  /** 初期データ・最初のユーザー・（指定なら）デモデータを用意する。起動時に1度呼ぶ。 */
  initialize(): Promise<void>;
  /** 未保存のデータを書き出し、スケジューラを止める。 */
  close(): void;
}

export type Container = ApiDeps & ContainerExtras;

export interface ContainerOverrides {
  readonly logger?: Logger;
  readonly clock?: ControllableClock;
  readonly ids?: IdGeneratorPort;
  readonly settings?: Partial<AppSettings>;
  /** Cognito のクライアント（テストで、偽のクライアントに差し替える）。 */
  readonly cognitoClient?: Pick<CognitoIdentityProviderClient, 'send'>;
  /** パラメータストアのクライアント（テストで、偽のクライアントに差し替える）。 */
  readonly ssmClient?: SsmCommandSender;
  /** Web Push の送信の関数（テストで、偽物に差し替える。WEB_PUSH_DELIVERY=vapid のとき使う）。 */
  readonly webPushSender?: WebPushSender;
  /** 農業情報基盤への送信（テストで、偽物に差し替える。FEDERATION_MODE=ngsi-ld のとき使う）。 */
  readonly federationTransport?: NgsiLdTransport;
  /** 画面から置くファイルの保管先（テストで、差し替える。null は、保管先が設定されていない状態）。 */
  readonly hostedFileStore?: HostedFileStorePort | null;
}
