/**
 * 認証（誰か）と、資格情報（パスワード）の管理の組み立て。
 * ローカル・テストは、アプリ内の認証、Cognito の設定があれば、Amazon Cognito（ADR-0008）。
 */

import type { ClockPort } from '../application/ports/clock-port.ts';
import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { createCognitoIdentity } from '../infrastructure/cognito/cognito-identity.ts';
import {
  API_COGNITO_CLIENT_TIMEOUTS,
  createAwsClientConfig,
} from '../infrastructure/aws-client-config.ts';
import type { LoginFailurePolicy } from '../infrastructure/common/auth-policy.ts';
import { createLocalAuth } from '../infrastructure/local/local-auth.ts';
import { createLocalCredentials } from '../infrastructure/local/local-credentials.ts';
import { hashPassword } from '../infrastructure/local/password-hasher.ts';
import type { AppConfig, CognitoConfig } from './config.ts';
import type { AuthPort } from '../application/ports/auth-port.ts';
import type { CredentialPort } from '../application/ports/credential-port.ts';
import type { ContainerOverrides } from './container-types.ts';
import type { Storage } from './build-storage.ts';

/** 認証（誰か）と、資格情報（パスワード）の管理。ローカルは、アプリ内の認証、Cognito は、Amazon Cognito（ADR-0008）。 */
export interface Identity {
  readonly auth: AuthPort;
  readonly credentials: CredentialPort;
}

function buildCognitoIdentity(
  cognito: CognitoConfig,
  storage: Storage,
  clock: ClockPort,
  overrides: ContainerOverrides,
  loginFailurePolicy: LoginFailurePolicy,
): Identity {
  return createCognitoIdentity({
    client:
      overrides.cognitoClient ??
      new CognitoIdentityProviderClient({
        ...createAwsClientConfig(API_COGNITO_CLIENT_TIMEOUTS),
        ...(cognito.region === undefined ? {} : { region: cognito.region }),
      }),
    userPoolId: cognito.userPoolId,
    clientId: cognito.clientId,
    users: storage.repositories.users,
    clock,
    throttle: storage.loginThrottle,
    loginFailurePolicy,
  });
}

/** 認証と資格情報の組み立て。Cognito の設定があれば Cognito、なければ、アプリ内の認証（ローカル・テスト）。 */
export function buildIdentity(
  config: AppConfig,
  storage: Storage,
  clock: ClockPort,
  overrides: ContainerOverrides,
): Identity {
  if (config.cognito !== undefined) {
    return buildCognitoIdentity(
      config.cognito,
      storage,
      clock,
      overrides,
      config.loginFailurePolicy,
    );
  }
  return {
    auth: createLocalAuth({
      users: storage.repositories.users,
      clock,
      loginFailurePolicy: config.loginFailurePolicy,
    }),
    credentials: createLocalCredentials({ hash: hashPassword }),
  };
}
