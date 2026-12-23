/**
 * 農業情報基盤の連携先の設定の保管（ADR-0024）。
 * - 接続先（エンドポイントの URL）: 秘密情報として保管する（SecretPort の `federation/endpoint`）。画面に示すため、状態（describe）には含めるが、ログ・エラー・変更履歴には出さない
 * - テナント名・context の URL・有効／無効: 設定の保管（SettingsRepository の `federation.settings`）
 * 設定がなければ、既定（テナント `smart_farm_monitoring`・無効）。
 */

import { validationError } from '@smart-farm/shared/errors';
import {
  DEFAULT_FEDERATION_TENANT,
  FederationEndpointInputSchema,
  FederationSettingsSchema,
  parseFederationEndpoint,
  type FederationEndpoint,
  type FederationSettings,
} from '@smart-farm/shared/schemas/federation-connection';
import type { SecretPort, SecretStatus } from '../ports/secret-port.ts';
import type { SettingsRepository } from '../ports/repositories.ts';

export const FEDERATION_ENDPOINT_SECRET_REFERENCE = 'federation/endpoint';
const SETTINGS_KEY = 'federation.settings';

/** context の URL の既定（このリポジトリの context の、最新のリリースのタグの URL。リリースのたびに、新しいタグへ更新する。手順は、git-workflow.md）。 */
export const DEFAULT_FEDERATION_CONTEXT_URL =
  'https://raw.githubusercontent.com/NS-APU/smart-farm-monitoring/v0.9.0/docs/10_design/data/ngsi-ld-context.jsonld';

const DEFAULT_SETTINGS: FederationSettings = {
  tenant: DEFAULT_FEDERATION_TENANT,
  contextUrl: DEFAULT_FEDERATION_CONTEXT_URL,
  enabled: false,
};

/** 連携に使う接続（接続先と設定がそろったもの）。 */
export interface FederationConnection extends FederationSettings {
  readonly endpoint: FederationEndpoint;
}

export interface FederationConnectionDescription {
  readonly settings: FederationSettings;
  /** 接続先の状態。設定済みなら、URL を含める（画面に示す。ログ・エラー・変更履歴には出さない）。 */
  readonly endpoint: SecretStatus & { readonly url?: string };
}

export interface FederationConnectionStore {
  /** 連携に使う接続。接続先が未設定・読めないときは、undefined（無効のときも、接続は返す）。 */
  get(): Promise<FederationConnection | undefined>;
  /** 画面に示す内容（設定と、接続先の状態・URL）。 */
  describe(): Promise<FederationConnectionDescription>;
  saveSettings(settings: FederationSettings): Promise<void>;
  /** 接続先を保存する。正しくなければ、検証エラー（値は、メッセージに含めない）。 */
  saveEndpoint(url: string): Promise<void>;
}

export function createFederationConnectionStore(deps: {
  readonly settings: SettingsRepository;
  readonly secrets: SecretPort;
}): FederationConnectionStore {
  const { settings, secrets } = deps;

  async function readSettings(): Promise<FederationSettings> {
    const parsed = FederationSettingsSchema.safeParse(await settings.get(SETTINGS_KEY));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  }

  return {
    async get() {
      const value = await secrets.get(FEDERATION_ENDPOINT_SECRET_REFERENCE);
      const endpoint = value === undefined ? undefined : parseFederationEndpoint(value);
      return endpoint === undefined ? undefined : { ...(await readSettings()), endpoint };
    },

    async describe() {
      const [current, endpoint] = await Promise.all([
        readSettings(),
        secrets.status(FEDERATION_ENDPOINT_SECRET_REFERENCE),
      ]);
      // 別の実行環境が更新した直後でも、最新の値を示す（キャッシュを使わない）
      const url = endpoint.configured
        ? await secrets.get(FEDERATION_ENDPOINT_SECRET_REFERENCE, { refresh: true })
        : undefined;
      return {
        settings: current,
        endpoint: { ...endpoint, ...(url === undefined ? {} : { url }) },
      };
    },

    async saveSettings(input) {
      const parsed = FederationSettingsSchema.safeParse(input);
      if (!parsed.success) {
        throw validationError(
          parsed.error.issues.map((issue) => ({
            name: String(issue.path[0] ?? 'settings'),
            message: issue.message,
          })),
        );
      }
      await settings.set(SETTINGS_KEY, parsed.data);
    },

    async saveEndpoint(url) {
      const parsed = FederationEndpointInputSchema.safeParse(url);
      const endpoint = parsed.success ? parseFederationEndpoint(parsed.data) : undefined;
      if (!parsed.success || endpoint === undefined) {
        throw validationError([
          {
            name: 'endpoint',
            message: parsed.success
              ? '接続先を指定してください'
              : (parsed.error.issues[0]?.message ?? ''),
          },
        ]);
      }
      // 保管するのは、検証済みの URL（末尾の / を取り除いた形）
      await secrets.set(FEDERATION_ENDPOINT_SECRET_REFERENCE, normalizedUrl(parsed.data));
    },
  };
}

/** 末尾の `/` を取り除いた URL。 */
function normalizedUrl(url: string): string {
  return url.replace(/\/+$/, '');
}
