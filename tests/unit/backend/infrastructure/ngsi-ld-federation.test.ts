/**
 * 農業情報基盤への連携のアダプタ（NGSI-LD の upsert。ADR-0024）の単体テスト。
 * 送信は、差し替えた transport で確かめる（実際の接続先に依存しない）。
 */

import { describe, expect, it, vi } from 'vitest';
import {
  FederationRejectedError,
  FederationUnavailableError,
  type FederationConnection,
} from '../../../../src/backend/application/ports/federation-port.ts';
import {
  NgsiLdTransportError,
  type NgsiLdRequest,
  type NgsiLdResponse,
  type NgsiLdTransport,
} from '../../../../src/backend/infrastructure/http/ngsi-ld-http-transport.ts';
import {
  createNgsiLdFederation,
  probeNgsiLd,
} from '../../../../src/backend/infrastructure/http/ngsi-ld-federation.ts';
import type { FederationItem } from '../../../../src/shared/schemas/ingestion.ts';
import type { Observation } from '../../../../src/shared/schemas/observation.ts';
import { equipmentSet, observation, ROBOT_ID, SENSOR_ID } from '../../../support/builders.ts';

const CONNECTION: FederationConnection = {
  endpoint: { protocol: 'HTTPS', host: 'platform.example.test', basePath: '/api/orion/ngsi-ld/v1' },
  tenant: 'smart_farm_monitoring',
  contextUrl: 'https://example.test/context.jsonld',
  enabled: true,
};

function item(observations: readonly Observation[], federationItemId = 'item-1'): FederationItem {
  return {
    federationItemId,
    targetType: 'OBSERVATION',
    targetRef: `environment-sensor#${federationItemId}`,
    payload: { sourceId: 'environment-sensor', fileId: federationItemId, observations },
    status: 'PENDING',
    attempts: 0,
    enqueuedAt: '2026-10-09T02:00:00.000Z',
    updatedAt: '2026-10-09T02:00:00.000Z',
    nextAttemptAt: '2026-10-09T02:00:00.000Z',
  };
}

const SENSOR_OBSERVATIONS = [
  observation({ equipmentId: SENSOR_ID, itemKey: 'temperatureCelsius', value: 27.5 }),
  observation({ equipmentId: SENSOR_ID, itemKey: 'humidityPercent', value: 60 }),
];

function build(
  respond: (request: NgsiLdRequest) => NgsiLdResponse | Promise<NgsiLdResponse> = () => ({
    status: 204,
    body: '',
  }),
  connection: FederationConnection | undefined = CONNECTION,
  configured = true,
) {
  const requests: NgsiLdRequest[] = [];
  const transport: NgsiLdTransport = async (request) => {
    requests.push(request);
    return respond(request);
  };
  const list = vi.fn().mockResolvedValue(equipmentSet());
  const port = createNgsiLdFederation({
    connection: () => Promise.resolve(configured ? connection : undefined),
    transport,
    equipment: { list },
  });
  return { port, requests, list };
}

function interventionItem(
  federationItemId: string,
  overrides: Record<string, unknown> = {},
): FederationItem {
  return {
    ...item([], federationItemId),
    targetType: 'INTERVENTION',
    targetRef: `intervention#${federationItemId}`,
    payload: {
      interventionId: federationItemId,
      equipmentId: ROBOT_ID,
      startedAt: '2026-10-09T01:00:00.000Z',
      endedAt: '2026-10-09T02:00:00.000Z',
      kind: 'UNPLANNED',
      workType: 'FAILURE_RECOVERY',
      workerCount: 1,
      isDeleted: false,
      changedAt: '2026-10-09T03:00:00.000Z',
      ...overrides,
    },
  };
}

describe('NGSI-LD のアダプタ（FederationPort）', () => {
  it('upsert（options=update）に、設備ごとのエンティティを POST する。テナント・context・内容の形式のヘッダーを付ける', async () => {
    const { port, requests, list } = build();

    await port.send([item(SENSOR_OBSERVATIONS)]);

    expect(list).toHaveBeenCalledWith({ includeDeleted: true });
    expect(requests).toHaveLength(1);
    const request = requests[0];
    expect(request).toMatchObject({
      protocol: 'HTTPS',
      host: 'platform.example.test',
      path: '/api/orion/ngsi-ld/v1/entityOperations/upsert?options=update',
    });
    expect(request?.headers).toMatchObject({
      'Content-Type': 'application/json',
      'NGSILD-Tenant': 'smart_farm_monitoring',
      Link: '<https://example.test/context.jsonld>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"',
    });
    const body = JSON.parse(request?.body ?? '[]') as Record<string, unknown>[];
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({
      id: `urn:ngsi-ld:IndoorEnvironmentObserved:${SENSOR_ID}`,
      type: 'IndoorEnvironmentObserved',
      // 設備の種別（センサー）を、設備の記録から引いて、refDevice を付ける
      refDevice: { type: 'Relationship', object: `urn:ngsi-ld:EnvironmentSensor:${SENSOR_ID}` },
    });
  });

  it('ポートの指定は、そのまま使う。基準のパスがなくても、動く', async () => {
    const { port, requests } = build(undefined, {
      ...CONNECTION,
      endpoint: { protocol: 'HTTP', host: 'platform.example.test', port: 1026, basePath: '' },
    });

    await port.send([item(SENSOR_OBSERVATIONS)]);

    expect(requests[0]).toMatchObject({
      protocol: 'HTTP',
      port: 1026,
      path: '/entityOperations/upsert?options=update',
    });
  });

  it('複数の項目をまとめて送る。同じエンティティの複数の時刻は、古い順の別の要求にする', async () => {
    const { port, requests } = build();
    const earlier = observation({
      equipmentId: SENSOR_ID,
      itemKey: 'temperatureCelsius',
      value: 20,
      observedAt: '2026-10-09T02:00:00.000Z',
    });
    const later = observation({
      equipmentId: SENSOR_ID,
      itemKey: 'temperatureCelsius',
      value: 21,
      observedAt: '2026-10-09T02:05:00.000Z',
    });

    await port.send([item([later], 'item-2'), item([earlier], 'item-1')]);

    expect(requests).toHaveLength(2);
    const values = requests.map(
      (request) =>
        (JSON.parse(request.body ?? '[]') as { temperature: { value: number } }[])[0]?.temperature
          .value,
    );
    expect(values).toEqual([20, 21]);
  });

  it('送るものがない項目（不正・欠損のみ）は、要求を送らず、成功にする', async () => {
    const { port, requests } = build();

    await port.send([
      item([
        observation({
          equipmentId: SENSOR_ID,
          itemKey: 'temperatureCelsius',
          value: null,
          quality: 'MISSING',
        }),
      ]),
    ]);

    expect(requests).toHaveLength(0);
  });

  it('連携先が未設定・無効のときは、送らずに、利用できない（保留）として扱う', async () => {
    const unset = build(undefined, CONNECTION, false);
    const disabled = build(undefined, { ...CONNECTION, enabled: false });

    await expect(unset.port.send([item(SENSOR_OBSERVATIONS)])).rejects.toBeInstanceOf(
      FederationUnavailableError,
    );
    await expect(disabled.port.send([item(SENSOR_OBSERVATIONS)])).rejects.toBeInstanceOf(
      FederationUnavailableError,
    );
    expect(unset.requests).toHaveLength(0);
    expect(disabled.requests).toHaveLength(0);
  });

  it.each([200, 201, 204])('状態コード %s は、成功', async (status) => {
    const { port } = build(() => ({ status, body: '' }));

    await expect(port.send([item(SENSOR_OBSERVATIONS)])).resolves.toEqual({
      failedItems: new Map(),
    });
  });

  it('207 で、エラーがなければ成功。エラーがあれば、失敗（受け付けなかった）にする', async () => {
    const ok = build(() => ({ status: 207, body: '{"success":["a"],"errors":[]}' }));
    const failed = build(() => ({
      status: 207,
      body: '{"success":[],"errors":[{"entityId":"a","error":{"title":"Bad"}}]}',
    }));

    await expect(ok.port.send([item(SENSOR_OBSERVATIONS)])).resolves.toEqual({
      failedItems: new Map(),
    });
    await expect(failed.port.send([item(SENSOR_OBSERVATIONS)])).rejects.toBeInstanceOf(
      FederationRejectedError,
    );
  });

  describe('207 で、一部のエンティティだけが失敗したとき', () => {
    const SENSOR_ENTITY = `urn:ngsi-ld:IndoorEnvironmentObserved:${SENSOR_ID}`;
    const robotItem = () =>
      item(
        [observation({ equipmentId: ROBOT_ID, itemKey: 'harvestCount', value: 10 })],
        'item-robot',
      );
    const sensorItem = () => item(SENSOR_OBSERVATIONS, 'item-sensor');
    const partial = (entityId: unknown) => () => ({
      status: 207,
      body: JSON.stringify({ success: [], errors: [{ entityId, error: { title: 'Bad' } }] }),
    });

    it('失敗した識別子の項目だけを失敗にし、ほかの項目は成功にする', async () => {
      const { port } = build(partial(SENSOR_ENTITY));

      const result = await port.send([sensorItem(), robotItem()]);

      expect([...result.failedItems.keys()]).toEqual(['item-sensor']);
      expect(result.failedItems.get('item-sensor')?.outcome).toBe('FAILED');
    });

    it('失敗の文言に、識別子・応答の本文を含めない', async () => {
      const { port } = build(partial(SENSOR_ENTITY));

      const result = await port.send([sensorItem(), robotItem()]);

      const message = result.failedItems.get('item-sensor')?.message ?? '';
      expect(message).toContain('207');
      expect(message).not.toContain(SENSOR_ID);
      expect(message).not.toContain('Bad');
    });

    it('1 つの項目の複数のエンティティの一部が失敗しても、その項目を失敗にする', async () => {
      const { port } = build(partial(SENSOR_ENTITY));
      const both = item(
        [
          ...SENSOR_OBSERVATIONS,
          observation({ equipmentId: ROBOT_ID, itemKey: 'harvestCount', value: 10 }),
        ],
        'item-both',
      );

      const result = await port.send([both]);

      expect([...result.failedItems.keys()]).toEqual(['item-both']);
    });

    it.each([
      ['識別子が文字列でない', partial(42)],
      ['識別子がない', () => ({ status: 207, body: '{"errors":[{"error":{"title":"Bad"}}]}' })],
      ['送っていない識別子', partial('urn:ngsi-ld:Other:unknown')],
    ])(
      '%s ときは、安全側で、全体を失敗（FederationRejectedError）にする',
      async (_name, respond) => {
        const { port } = build(respond);

        await expect(port.send([sensorItem(), robotItem()])).rejects.toBeInstanceOf(
          FederationRejectedError,
        );
      },
    );

    it('要求を分けて送るとき、成功した要求の項目は成功のまま、207 で失敗した要求の項目だけを失敗にする', async () => {
      const first = observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 20,
        observedAt: '2026-10-09T02:00:00.000Z',
      });
      const second = observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 21,
        observedAt: '2026-10-09T02:05:00.000Z',
      });
      let count = 0;
      const { port, requests } = build(() => {
        count += 1;
        return count === 2 ? partial(SENSOR_ENTITY)() : { status: 204, body: '' };
      });

      const result = await port.send([item([first], 'item-1'), item([second], 'item-2')]);

      expect(requests).toHaveLength(2);
      expect([...result.failedItems.keys()]).toEqual(['item-2']);
    });
  });

  it('途中の要求の全体が失敗したら、送信済みの要求の項目は成功のまま、残りの項目だけを保留にする', async () => {
    let count = 0;
    const { port } = build(() => {
      count += 1;
      return { status: count === 2 ? 503 : 204, body: '' };
    });
    const at = (minutes: number, value: number) =>
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value,
        observedAt: `2026-10-09T02:0${String(minutes)}:00.000Z`,
      });

    const result = await port.send([
      item([at(0, 20)], 'item-1'),
      item([at(5, 21)], 'item-2'),
      item([at(9, 22)], 'item-3'),
    ]);

    expect([...result.failedItems.entries()].map(([id, failure]) => [id, failure.outcome])).toEqual(
      [
        ['item-2', 'HELD'],
        ['item-3', 'HELD'],
      ],
    );
  });

  it.each([400, 404, 415, 422, 302])(
    '状態コード %s は、失敗（受け付けなかった）',
    async (status) => {
      const { port } = build(() => ({ status, body: '{"detail":"dummy-body-detail"}' }));

      await expect(port.send([item(SENSOR_OBSERVATIONS)])).rejects.toBeInstanceOf(
        FederationRejectedError,
      );
    },
  );

  it.each([408, 429, 500, 502, 503, 504])(
    '状態コード %s は、利用できない（保留。あとで再試行する）',
    async (status) => {
      const { port } = build(() => ({ status, body: '' }));

      await expect(port.send([item(SENSOR_OBSERVATIONS)])).rejects.toBeInstanceOf(
        FederationUnavailableError,
      );
    },
  );

  it.each([
    ['UNREACHABLE', FederationUnavailableError],
    ['TIMEOUT', FederationUnavailableError],
    ['ADDRESS_BLOCKED', FederationRejectedError],
    ['TLS', FederationUnavailableError],
    ['CERTIFICATE', FederationUnavailableError],
    ['TOO_LARGE', FederationRejectedError],
  ] as const)('送信の失敗 %s の扱い（証明書・TLS の失敗は、保留）', async (reason, expected) => {
    const { port } = build(() => {
      throw new NgsiLdTransportError(reason);
    });

    await expect(port.send([item(SENSOR_OBSERVATIONS)])).rejects.toBeInstanceOf(expected);
  });

  it('途中の要求で、証明書・TLS の失敗が起きたら、送信済みの項目は成功のまま、残りの項目だけを保留にする', async () => {
    let count = 0;
    const { port } = build(() => {
      count += 1;
      if (count === 2) {
        throw new NgsiLdTransportError('CERTIFICATE');
      }
      return { status: 204, body: '' };
    });
    const at = (minutes: number) =>
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 20,
        observedAt: `2026-10-09T02:0${String(minutes)}:00.000Z`,
      });

    const result = await port.send([item([at(0)], 'item-1'), item([at(5)], 'item-2')]);

    expect([...result.failedItems.entries()].map(([id, failure]) => [id, failure.outcome])).toEqual(
      [['item-2', 'HELD']],
    );
  });

  it('失敗の文言に、接続先・応答の本文・データを含めない', async () => {
    const { port } = build(() => ({ status: 400, body: '{"detail":"dummy-body-detail"}' }));

    try {
      await port.send([item(SENSOR_OBSERVATIONS)]);
      expect.unreachable();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      expect(message).not.toContain('platform.example.test');
      expect(message).not.toContain('dummy-body-detail');
      expect(message).not.toContain('temperature');
    }
  });

  it('途中の要求が失敗したら、そこで止めて、その項目を保留にする（前の要求は、送信済み。再送は、冪等）', async () => {
    let count = 0;
    const { port, requests } = build(() => {
      count += 1;
      return { status: count === 2 ? 503 : 204, body: '' };
    });
    const first = observation({
      equipmentId: SENSOR_ID,
      itemKey: 'temperatureCelsius',
      value: 20,
      observedAt: '2026-10-09T02:00:00.000Z',
    });
    const second = observation({
      equipmentId: SENSOR_ID,
      itemKey: 'temperatureCelsius',
      value: 21,
      observedAt: '2026-10-09T02:05:00.000Z',
    });
    const third = observation({
      equipmentId: SENSOR_ID,
      itemKey: 'temperatureCelsius',
      value: 22,
      observedAt: '2026-10-09T02:10:00.000Z',
    });

    const result = await port.send([item([first, second, third], 'item-1')]);

    expect(result.failedItems.get('item-1')?.outcome).toBe('HELD');
    expect(requests).toHaveLength(2);
  });
});

describe('NGSI-LD の接続の確認（probeNgsiLd）', () => {
  function probeWith(respond: (request: NgsiLdRequest) => NgsiLdResponse) {
    const requests: NgsiLdRequest[] = [];
    const transport: NgsiLdTransport = (request) => {
      requests.push(request);
      return Promise.resolve(respond(request));
    };
    return { requests, run: () => probeNgsiLd(CONNECTION, transport) };
  }

  it('テナント・context つきで、読み取り（GET /entities?type=Greenhouse&limit=1）だけを送る（書き込みは、しない）', async () => {
    const { requests, run } = probeWith(() => ({ status: 200, body: '[]' }));

    const result = await run();

    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: 'GET',
      protocol: 'HTTPS',
      host: 'platform.example.test',
      path: '/api/orion/ngsi-ld/v1/entities?type=Greenhouse&limit=1',
    });
    expect(requests[0]?.headers).toMatchObject({
      'NGSILD-Tenant': 'smart_farm_monitoring',
      Link: '<https://example.test/context.jsonld>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"',
    });
    expect(requests[0]?.body).toBeUndefined();
  });

  it.each([
    [404, false],
    [400, false],
    [503, false],
  ])('状態コード %s は、成功ではない（理由だけを示し、本文・接続先を含めない）', async (status) => {
    const { run } = probeWith(() => ({ status, body: '{"detail":"dummy-body-detail"}' }));

    const result = await run();

    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('dummy-body-detail');
    expect(result.message).not.toContain('platform.example.test');
    expect(result.message).toContain(String(status));
  });

  it.each(['UNREACHABLE', 'TIMEOUT', 'ADDRESS_BLOCKED', 'TLS', 'CERTIFICATE'] as const)(
    '送信の失敗 %s は、固定の文言で示す（接続先を含めない）',
    async (reason) => {
      const transport: NgsiLdTransport = () => {
        throw new NgsiLdTransportError(reason);
      };

      const result = await probeNgsiLd(CONNECTION, transport);

      expect(result.ok).toBe(false);
      expect(result.message).toBe(new NgsiLdTransportError(reason).message);
    },
  );
});

describe('NGSI-LD のアダプタ: 介入記録の送り方（options=replace）', () => {
  it('介入記録は options=replace で送る。型の異なるエンティティは、方式ごとに、別の要求にする', async () => {
    const { port, requests } = build();

    await port.send([item(SENSOR_OBSERVATIONS), interventionItem('intv-1')]);

    expect(requests.map((request) => request.path).sort()).toEqual([
      '/api/orion/ngsi-ld/v1/entityOperations/upsert?options=replace',
      '/api/orion/ngsi-ld/v1/entityOperations/upsert?options=update',
    ]);
    const typesByMode = Object.fromEntries(
      requests.map((request) => [
        request.path.split('options=')[1],
        (JSON.parse(request.body ?? '[]') as { type: string }[]).map((entity) => entity.type),
      ]),
    );
    expect(typesByMode).toEqual({
      update: ['IndoorEnvironmentObserved'],
      replace: ['HumanIntervention'],
    });
  });

  it('既存の型だけの送信は、options=update のまま。介入記録だけの送信は、replace の 1 回だけ', async () => {
    const { port, requests } = build();

    await port.send([item(SENSOR_OBSERVATIONS)]);
    await port.send([interventionItem('intv-1')]);

    expect(requests.map((request) => request.path.split('options=')[1])).toEqual([
      'update',
      'replace',
    ]);
  });

  it('同じ介入記録の複数の状態は、古い順の別の要求にし、いずれも replace で送る', async () => {
    const { port, requests } = build();

    await port.send([
      interventionItem('intv-1', { changedAt: '2026-10-09T04:00:00.000Z', isDeleted: true }),
      interventionItem('intv-1', { changedAt: '2026-10-09T03:00:00.000Z' }),
    ]);

    expect(requests).toHaveLength(2);
    expect(requests.every((request) => request.path.endsWith('options=replace'))).toBe(true);
    const deleted = requests.map(
      (request) =>
        (JSON.parse(request.body ?? '[]') as { deleted: { value: boolean } }[])[0]?.deleted.value,
    );
    expect(deleted).toEqual([false, true]);
  });

  it('207 で、介入記録だけが失敗したときは、その項目だけを失敗にする（update の項目は成功のまま）', async () => {
    const { port } = build((request) =>
      request.path.endsWith('options=replace')
        ? {
            status: 207,
            body: JSON.stringify({
              errors: [{ entityId: 'urn:ngsi-ld:HumanIntervention:intv-1' }],
            }),
          }
        : { status: 204, body: '' },
    );

    const result = await port.send([
      item(SENSOR_OBSERVATIONS, 'obs-1'),
      interventionItem('intv-1'),
    ]);

    expect([...result.failedItems.keys()]).toEqual(['intv-1']);
  });
});

describe('NGSI-LD のアダプタ: update と replace が混在するときの、要求の全体の失敗', () => {
  const replaceFails = (status: number) => (request: NgsiLdRequest) =>
    request.path.endsWith('options=replace') ? { status, body: '' } : { status: 204, body: '' };

  it('replace の要求が 4xx で全体失敗: 先に送った update の項目は送信済みのまま、介入記録の項目だけを失敗にする', async () => {
    const { port, requests } = build(replaceFails(400));

    const result = await port.send([
      item(SENSOR_OBSERVATIONS, 'obs-1'),
      interventionItem('intv-1'),
    ]);

    expect(requests).toHaveLength(2);
    expect([...result.failedItems]).toEqual([
      ['intv-1', expect.objectContaining({ outcome: 'FAILED' })],
    ]);
  });

  it('replace の要求が 5xx・接続の失敗で全体失敗: 介入記録の項目だけを保留（HELD）にする', async () => {
    for (const respond of [
      replaceFails(503),
      (request: NgsiLdRequest): NgsiLdResponse => {
        if (request.path.endsWith('options=replace')) {
          throw new NgsiLdTransportError('UNREACHABLE');
        }
        return { status: 204, body: '' };
      },
    ]) {
      const { port } = build(respond);

      const result = await port.send([
        item(SENSOR_OBSERVATIONS, 'obs-1'),
        interventionItem('intv-1'),
      ]);

      expect([...result.failedItems]).toEqual([
        ['intv-1', expect.objectContaining({ outcome: 'HELD' })],
      ]);
    }
  });

  it('介入記録だけの送信（最初の要求）が全体失敗したら、バッチ全体の失敗（例外）にする', async () => {
    const rejected = build(replaceFails(400));
    const unavailable = build(replaceFails(503));

    await expect(rejected.port.send([interventionItem('intv-1')])).rejects.toBeInstanceOf(
      FederationRejectedError,
    );
    await expect(unavailable.port.send([interventionItem('intv-1')])).rejects.toBeInstanceOf(
      FederationUnavailableError,
    );
  });
});
