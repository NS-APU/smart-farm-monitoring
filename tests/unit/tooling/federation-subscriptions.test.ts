/**
 * 農業情報基盤への QuantumLeap の購読の作成スクリプト（scripts/federation-subscriptions-lib.ts。ADR-0024）の単体テスト:
 * 入力（環境変数・引数）の解析、購読の本文、既存の購読との照合。
 */

import { describe, expect, it } from 'vitest';
import {
  SUBSCRIPTION_ENTITY_TYPES,
  buildSubscriptionBody,
  isSubscriptionActive,
  parseArgs,
  parseSettings,
  planSubscriptions,
  type SubscriptionSettings,
} from '../../../scripts/federation-subscriptions-lib.ts';

const SETTINGS: SubscriptionSettings = {
  tenant: 'dummy_tenant',
  contextUrl: 'https://context.example.invalid/context.jsonld',
  notifyUri: 'http://notify.example.invalid:8668/v2/notify',
};

/** 基盤が返す購読（NGSI-LD の形）。必要な項目だけを上書きする。 */
function existing(
  type: string,
  overrides: {
    readonly uri?: string;
    readonly service?: string;
    readonly context?: unknown;
    readonly status?: string;
    readonly withoutContext?: boolean;
  } = {},
): Record<string, unknown> {
  return {
    id: `urn:ngsi-ld:Subscription:${type}`,
    type: 'Subscription',
    entities: [{ type }],
    status: overrides.status ?? 'active',
    notification: {
      format: 'normalized',
      endpoint: {
        uri: overrides.uri ?? SETTINGS.notifyUri,
        accept: 'application/json',
        receiverInfo: [{ key: 'fiware-service', value: overrides.service ?? SETTINGS.tenant }],
      },
    },
    ...(overrides.withoutContext === true
      ? {}
      : {
          '@context': overrides.context ?? [SETTINGS.contextUrl, 'https://core.example.invalid/'],
        }),
  };
}

const ENV = {
  FEDERATION_ENDPOINT: 'https://platform.example.invalid/api/orion/ngsi-ld/v1/',
  QUANTUMLEAP_NOTIFY_URI: SETTINGS.notifyUri,
  FEDERATION_TENANT: SETTINGS.tenant,
  FEDERATION_CONTEXT_URL: SETTINGS.contextUrl,
};

describe('parseArgs', () => {
  it('引数がなければ、確認だけ（apply は false）', () => {
    expect(parseArgs([])).toEqual({ apply: false });
  });

  it('--apply で、作成する', () => {
    expect(parseArgs(['--apply'])).toEqual({ apply: true });
  });

  it('知らない引数は、エラー', () => {
    expect(() => parseArgs(['--force'])).toThrow('--force');
  });
});

describe('parseSettings', () => {
  it('環境変数から、設定と接続先を読む（接続先の末尾の / は取り除く）', () => {
    const parsed = parseSettings(ENV);
    expect(parsed.settings).toEqual(SETTINGS);
    expect(parsed.baseUrl).toBe('https://platform.example.invalid/api/orion/ngsi-ld/v1');
  });

  it('テナントと context の URL を省略すると、本システムの既定を使う', () => {
    const parsed = parseSettings({
      FEDERATION_ENDPOINT: ENV.FEDERATION_ENDPOINT,
      QUANTUMLEAP_NOTIFY_URI: ENV.QUANTUMLEAP_NOTIFY_URI,
    });
    expect(parsed.settings.tenant).toBe('smart_farm_monitoring');
    expect(parsed.settings.contextUrl).toContain('ngsi-ld-context.jsonld');
  });

  it.each(['FEDERATION_ENDPOINT', 'QUANTUMLEAP_NOTIFY_URI'])(
    '%s が未設定なら、変数名を示すエラー',
    (name) => {
      expect(() => parseSettings({ ...ENV, [name]: undefined })).toThrow(name);
    },
  );

  it('URL が不正なら、値を含まないエラー', () => {
    const bad = 'ftp://secret-host.example.invalid';
    let message = '';
    try {
      parseSettings({ ...ENV, QUANTUMLEAP_NOTIFY_URI: bad });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('QUANTUMLEAP_NOTIFY_URI');
    expect(message).not.toContain('secret-host');
  });

  it('テナント名が不正なら、エラー', () => {
    expect(() => parseSettings({ ...ENV, FEDERATION_TENANT: 'Bad-Tenant' })).toThrow(
      'FEDERATION_TENANT',
    );
  });
});

describe('buildSubscriptionBody', () => {
  it('型ごとに、QuantumLeap への購読の本文を作る', () => {
    expect(buildSubscriptionBody('EquipmentObserved', SETTINGS)).toEqual({
      description: 'EquipmentObserved を QuantumLeap へ',
      type: 'Subscription',
      entities: [{ type: 'EquipmentObserved' }],
      notification: {
        format: 'normalized',
        endpoint: {
          uri: SETTINGS.notifyUri,
          accept: 'application/json',
          receiverInfo: [{ key: 'fiware-service', value: SETTINGS.tenant }],
        },
      },
      '@context': SETTINGS.contextUrl,
    });
  });

  it('watchedAttributes・attributes は、書かない（すべての属性を対象にする）', () => {
    const body = buildSubscriptionBody('ViewpointEvaluation', SETTINGS);
    expect(body).not.toHaveProperty('watchedAttributes');
    expect(body.notification).not.toHaveProperty('attributes');
  });

  it('対象の型は、3 つ', () => {
    expect(SUBSCRIPTION_ENTITY_TYPES).toEqual([
      'IndoorEnvironmentObserved',
      'EquipmentObserved',
      'ViewpointEvaluation',
    ]);
  });
});

describe('planSubscriptions', () => {
  it('購読が 1 件もなければ、3 型とも作る', () => {
    expect(planSubscriptions([], SETTINGS)).toEqual(
      SUBSCRIPTION_ENTITY_TYPES.map((type) => ({ type, action: 'create', differences: [] })),
    );
  });

  it('型・通知先・テナント・context が同じなら、作らない', () => {
    const plans = planSubscriptions([existing('EquipmentObserved')], SETTINGS);
    expect(plans.find((plan) => plan.type === 'EquipmentObserved')).toEqual({
      type: 'EquipmentObserved',
      action: 'exists',
      differences: [],
    });
    expect(plans.filter((plan) => plan.action === 'create')).toHaveLength(2);
  });

  it('型が展開された形（URI の末尾）でも、同じ型として扱う', () => {
    const plans = planSubscriptions(
      [existing('https://vocab.example.invalid/ns/EquipmentObserved')],
      SETTINGS,
    );
    expect(plans.find((plan) => plan.type === 'EquipmentObserved')?.action).toBe('exists');
  });

  it('通知先が違えば、衝突として、違う項目の名前だけを示す（値は含めない）', () => {
    const plans = planSubscriptions(
      [existing('EquipmentObserved', { uri: 'http://other.example.invalid/notify' })],
      SETTINGS,
    );
    const plan = plans.find((item) => item.type === 'EquipmentObserved');
    expect(plan).toEqual({
      type: 'EquipmentObserved',
      action: 'conflict',
      differences: ['notification.endpoint.uri'],
    });
    expect(JSON.stringify(plans)).not.toContain('other.example');
  });

  it('テナント（fiware-service）が違えば、衝突', () => {
    const plan = planSubscriptions(
      [existing('ViewpointEvaluation', { service: 'other_tenant' })],
      SETTINGS,
    ).find((item) => item.type === 'ViewpointEvaluation');
    expect(plan).toMatchObject({ action: 'conflict', differences: ['fiware-service'] });
  });

  it('context が違えば、衝突（配列に、設定の context が含まれていれば、同じ）', () => {
    const plan = planSubscriptions(
      [existing('IndoorEnvironmentObserved', { context: 'https://other.example.invalid/c' })],
      SETTINGS,
    ).find((item) => item.type === 'IndoorEnvironmentObserved');
    expect(plan).toMatchObject({ action: 'conflict', differences: ['@context'] });
  });

  it('応答に @context がなければ、context は、照合に含めない', () => {
    const plan = planSubscriptions(
      [existing('EquipmentObserved', { withoutContext: true })],
      SETTINGS,
    ).find((item) => item.type === 'EquipmentObserved');
    expect(plan?.action).toBe('exists');
  });

  it('同じ型に、同じ購読と違う購読があれば、同じものを優先して、作らない', () => {
    const plan = planSubscriptions(
      [
        existing('EquipmentObserved', { uri: 'http://other.example.invalid/n' }),
        existing('EquipmentObserved'),
      ],
      SETTINGS,
    ).find((item) => item.type === 'EquipmentObserved');
    expect(plan?.action).toBe('exists');
  });

  it('配列でない応答・購読でない要素は、無視する（購読なしとして扱う）', () => {
    expect(planSubscriptions({ error: 'x' }, SETTINGS).every((p) => p.action === 'create')).toBe(
      true,
    );
    expect(planSubscriptions([null, 1, { type: 'Other' }], SETTINGS)).toHaveLength(3);
  });
});

describe('isSubscriptionActive', () => {
  it('同じ購読が active なら true', () => {
    expect(
      isSubscriptionActive([existing('EquipmentObserved')], 'EquipmentObserved', SETTINGS),
    ).toBe(true);
  });

  it('active でない（paused・expired など）なら false', () => {
    expect(
      isSubscriptionActive(
        [existing('EquipmentObserved', { status: 'paused' })],
        'EquipmentObserved',
        SETTINGS,
      ),
    ).toBe(false);
  });

  it('購読がなければ false', () => {
    expect(isSubscriptionActive([], 'EquipmentObserved', SETTINGS)).toBe(false);
  });
});
