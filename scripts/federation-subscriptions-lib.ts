/**
 * `pnpm federation:subscriptions`（federation-subscriptions.ts）の、入力の解析・購読の本文・既存の購読との照合（ADR-0024）。
 * 単体テスト（tests/unit/tooling/）のため、実行部（基盤への要求）と分ける。
 * 接続先・通知先の値は、メッセージに含めない（変数名・項目名だけを示す）。
 */

import { DEFAULT_FEDERATION_CONTEXT_URL } from '../src/backend/application/federation/federation-connection-store.ts';
import {
  DEFAULT_FEDERATION_TENANT,
  FederationContextUrlSchema,
  FederationTenantSchema,
  parseFederationEndpoint,
} from '../src/shared/schemas/federation-connection.ts';

/** QuantumLeap へ購読する NGSI-LD のエンティティの型（ADR-0024 の 6 章）。 */
export const SUBSCRIPTION_ENTITY_TYPES = [
  'IndoorEnvironmentObserved',
  'EquipmentObserved',
  'ViewpointEvaluation',
] as const;
export type SubscriptionEntityType = (typeof SUBSCRIPTION_ENTITY_TYPES)[number];

export interface SubscriptionSettings {
  /** `NGSILD-Tenant` と、通知先の `fiware-service` の、両方に使う値。 */
  readonly tenant: string;
  readonly contextUrl: string;
  /** Orion-LD から届く、QuantumLeap の通知先（`.../v2/notify`）。 */
  readonly notifyUri: string;
}

export interface Options {
  /** false のときは、確認だけ（基盤の読み取りだけ）。 */
  readonly apply: boolean;
}

/** `--apply` だけを受け付ける。 */
export function parseArgs(argv: readonly string[]): Options {
  let apply = false;
  for (const arg of argv) {
    if (arg === '--apply') {
      apply = true;
    } else {
      throw new Error(`知らない引数です: ${arg}（使えるのは --apply だけです）`);
    }
  }
  return { apply };
}

/** 環境変数の値（前後の空白を除く）。未設定・空なら undefined。 */
function optionalEnv(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function requiredEnv(env: Readonly<Record<string, string | undefined>>, name: string): string {
  const value = optionalEnv(env, name);
  if (value === undefined) {
    throw new Error(`環境変数 ${name} を設定してください`);
  }
  return value;
}

/** 環境変数から、設定と、基盤の NGSI-LD の接続先（末尾の / を除いた URL）を読む。 */
export function parseSettings(env: Readonly<Record<string, string | undefined>>): {
  readonly settings: SubscriptionSettings;
  readonly baseUrl: string;
} {
  const baseUrl = requiredEnv(env, 'FEDERATION_ENDPOINT').replace(/\/+$/, '');
  if (parseFederationEndpoint(baseUrl) === undefined) {
    throw new Error('環境変数 FEDERATION_ENDPOINT は、http または https の URL で指定してください');
  }
  const notifyUri = requiredEnv(env, 'QUANTUMLEAP_NOTIFY_URI');
  if (parseFederationEndpoint(notifyUri) === undefined) {
    throw new Error(
      '環境変数 QUANTUMLEAP_NOTIFY_URI は、http または https の URL で指定してください',
    );
  }
  const tenant = FederationTenantSchema.safeParse(
    optionalEnv(env, 'FEDERATION_TENANT') ?? DEFAULT_FEDERATION_TENANT,
  );
  if (!tenant.success) {
    throw new Error(
      '環境変数 FEDERATION_TENANT は、英小文字で始まる、英小文字・数字・_ の 64 文字以内で指定してください',
    );
  }
  const contextUrl = FederationContextUrlSchema.safeParse(
    optionalEnv(env, 'FEDERATION_CONTEXT_URL') ?? DEFAULT_FEDERATION_CONTEXT_URL,
  );
  if (!contextUrl.success) {
    throw new Error(
      '環境変数 FEDERATION_CONTEXT_URL は、http または https の URL で指定してください',
    );
  }
  return {
    settings: { tenant: tenant.data, contextUrl: contextUrl.data, notifyUri },
    baseUrl,
  };
}

/** 購読の本文（`Content-Type: application/ld+json`。`@context` は、本体に書く）。 */
export function buildSubscriptionBody(
  type: SubscriptionEntityType,
  settings: SubscriptionSettings,
) {
  return {
    description: `${type} を QuantumLeap へ`,
    type: 'Subscription',
    entities: [{ type }],
    notification: {
      format: 'normalized',
      endpoint: {
        uri: settings.notifyUri,
        accept: 'application/json',
        receiverInfo: [{ key: 'fiware-service', value: settings.tenant }],
      },
    },
    '@context': settings.contextUrl,
  };
}

export interface SubscriptionPlan {
  readonly type: SubscriptionEntityType;
  /** exists: 同じ購読がある／create: 作る／conflict: 同じ型で内容が違う購読がある（変更しない）。 */
  readonly action: 'exists' | 'create' | 'conflict';
  /** conflict のとき、違う項目の名前（値は、含めない）。 */
  readonly differences: readonly string[];
}

/** 基盤の応答（JSON）のうち、照合に使う項目だけを、名前つきで読むための型。 */
type JsonObject = Partial<
  Record<
    | 'type'
    | 'entities'
    | 'notification'
    | 'endpoint'
    | 'uri'
    | 'receiverInfo'
    | 'key'
    | 'value'
    | 'status'
    | '@context',
    unknown
  >
>;

function asRecord(value: unknown): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
}

/** 型が展開された形（`https://.../EquipmentObserved`）でも、末尾の名前で照合する。 */
function matchesType(entityType: unknown, type: string): boolean {
  return (
    typeof entityType === 'string' &&
    (entityType === type || entityType.endsWith(`/${type}`) || entityType.endsWith(`#${type}`))
  );
}

function coversType(subscription: JsonObject, type: string): boolean {
  const { entities } = subscription;
  return (
    Array.isArray(entities) && entities.some((entity) => matchesType(asRecord(entity)?.type, type))
  );
}

/** 既存の購読と設定の違い（項目の名前）。応答に `@context` がなければ、context は照合しない。 */
function differencesOf(
  subscription: JsonObject,
  settings: SubscriptionSettings,
): readonly string[] {
  const endpoint = asRecord(asRecord(subscription.notification)?.endpoint);
  const differences: string[] = [];
  if (endpoint?.uri !== settings.notifyUri) {
    differences.push('notification.endpoint.uri');
  }
  const receiverInfo = endpoint?.receiverInfo;
  const service = Array.isArray(receiverInfo)
    ? receiverInfo.map(asRecord).find((item) => item?.key === 'fiware-service')
    : undefined;
  if (service?.value !== settings.tenant) {
    differences.push('fiware-service');
  }
  const context = subscription['@context'];
  if (context !== undefined) {
    const urls = Array.isArray(context) ? context : [context];
    if (!urls.includes(settings.contextUrl)) {
      differences.push('@context');
    }
  }
  return differences;
}

/** `GET /subscriptions/` の応答から、型ごとに、作るか・既にあるか・衝突かを決める。 */
export function planSubscriptions(
  existing: unknown,
  settings: SubscriptionSettings,
): readonly SubscriptionPlan[] {
  const subscriptions = (Array.isArray(existing) ? existing : [])
    .map(asRecord)
    .filter((item): item is JsonObject => item !== undefined);
  return SUBSCRIPTION_ENTITY_TYPES.map((type): SubscriptionPlan => {
    const sameType = subscriptions.filter((item) => coversType(item, type));
    const differences = sameType.map((item) => differencesOf(item, settings));
    if (differences.some((names) => names.length === 0)) {
      return { type, action: 'exists', differences: [] };
    }
    const first = differences[0];
    return first === undefined
      ? { type, action: 'create', differences: [] }
      : { type, action: 'conflict', differences: first };
  });
}

/** 設定と同じ購読が、`active` かどうか（作成後の確認）。 */
export function isSubscriptionActive(
  existing: unknown,
  type: SubscriptionEntityType,
  settings: SubscriptionSettings,
): boolean {
  return (Array.isArray(existing) ? existing : []).some((item) => {
    const subscription = asRecord(item);
    return (
      subscription !== undefined &&
      coversType(subscription, type) &&
      differencesOf(subscription, settings).length === 0 &&
      subscription.status === 'active'
    );
  });
}
