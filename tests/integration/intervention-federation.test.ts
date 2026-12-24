/**
 * 介入記録の連携（農業情報基盤へ送る。ADR-0024 7 章）の結合テスト。
 * 登録・修正・削除（論理）のたびに、完全な最新の状態を連携キューに積み、NGSI-LD では型 HumanIntervention を
 * `options=replace` で送る（既存の型は `options=update` のまま）。モックの連携でも、項目を受け取る。
 * 送信は、偽の transport で確かめる（実際の接続先に依存しない）。データは合成データ。
 */

import { describe, expect, it } from 'vitest';
import { createFederationConnectionStore } from '../../src/backend/application/federation/federation-connection-store.ts';
import type {
  NgsiLdRequest,
  NgsiLdTransport,
} from '../../src/backend/infrastructure/http/ngsi-ld-http-transport.ts';
import { toUserId } from '../../src/shared/schemas/common.ts';
import { ROBOT_ID } from '../support/builders.ts';
import { TEST_USER, withEquipment, type TestContext } from '../support/test-context.ts';

const ACTOR = toUserId(TEST_USER.userId);
const DAY_MS = 24 * 60 * 60_000;

function input(overrides: Record<string, unknown> = {}) {
  return {
    equipmentId: ROBOT_ID,
    startedAt: '2026-10-09T01:00:00.000Z',
    endedAt: '2026-10-09T02:00:00.000Z',
    kind: 'UNPLANNED' as const,
    workType: 'FAILURE_RECOVERY' as const,
    workerCount: 2,
    waitMinutes: 10,
    note: '備考の内容（個人の所感）',
    ...overrides,
  };
}

/** 連携キューの、介入記録の項目（積んだ順）。 */
async function queuedInterventions(context: TestContext) {
  const items = await context.container.repositories.federation.listDue(
    new Date('2100-01-01T00:00:00Z'),
    1000,
  );
  return items
    .filter((item) => item.targetType === 'INTERVENTION')
    .sort((left, right) => left.enqueuedAt.localeCompare(right.enqueuedAt));
}

async function setupNgsiLd() {
  const requests: NgsiLdRequest[] = [];
  const transport: NgsiLdTransport = (request) => {
    requests.push(request);
    return Promise.resolve({ status: 204, body: '' });
  };
  const context = await withEquipment({
    env: { FEDERATION_MODE: 'ngsi-ld' },
    federationTransport: transport,
  });
  const store = createFederationConnectionStore({
    settings: context.container.repositories.settings,
    secrets: context.container.secrets,
  });
  await store.saveEndpoint('https://platform.example.test/api/orion/ngsi-ld/v1');
  await store.saveSettings({
    tenant: 'smart_farm_monitoring',
    contextUrl: 'https://example.test/context.jsonld',
    enabled: true,
  });
  return { context, requests };
}

describe('介入記録の連携（連携キュー）', () => {
  it('登録・修正・削除のたびに、介入記録の完全な最新の状態を、連携キューに積む。記録者・メモは含めない', async () => {
    const context = await withEquipment();
    const { interventionService } = context.container;

    const created = await interventionService.create(input(), ACTOR);
    context.clock.advance(60_000);
    await interventionService.update(
      created.interventionId,
      input({ waitMinutes: undefined, workerCount: 3 }),
      ACTOR,
    );
    context.clock.advance(60_000);
    await interventionService.delete(created.interventionId, ACTOR);

    const queued = await queuedInterventions(context);
    expect(queued.map((item) => item.targetRef)).toEqual(
      Array.from({ length: 3 }, () => `intervention#${created.interventionId}`),
    );
    expect(queued.map((item) => item.status)).toEqual(['PENDING', 'PENDING', 'PENDING']);
    expect(queued.map((item) => item.payload)).toEqual([
      expect.objectContaining({ workerCount: 2, waitMinutes: 10, isDeleted: false }),
      expect.not.objectContaining({ waitMinutes: expect.anything() as unknown }),
      expect.objectContaining({ workerCount: 3, isDeleted: true }),
    ]);
    // 修正の後の状態は、待ち時間を持たない（不明に戻した）。完全な状態で、前の値を引き継がない
    expect(queued[1]?.payload).toMatchObject({ workerCount: 3, isDeleted: false });
    const text = JSON.stringify(queued.map((item) => item.payload));
    expect(text).not.toContain('備考の内容');
    expect(text).not.toContain(TEST_USER.userId);
    // 設備からハウスを決める（ハウスごとの連携の記録・閲覧範囲のため）
    expect(queued[0]?.facilityIds).toHaveLength(1);
  });

  it('保存に失敗したときは、連携キューにも積まない', async () => {
    const context = await withEquipment();
    const { interventions } = context.container.repositories;
    interventions.save = () => Promise.reject(new Error('保存の失敗（テスト）'));

    await expect(context.container.interventionService.create(input(), ACTOR)).rejects.toThrow(
      '保存の失敗',
    );

    expect(await queuedInterventions(context)).toEqual([]);
  });

  it('記録の保存と同じ書き込み（save）に、連携キューの項目を渡す（保存のたびに 1 件）', async () => {
    const context = await withEquipment();
    const { interventions } = context.container.repositories;
    const save = interventions.save.bind(interventions);
    const passed: number[] = [];
    interventions.save = (intervention, items) => {
      passed.push(items?.length ?? 0);
      return save(intervention, items);
    };

    const created = await context.container.interventionService.create(input(), ACTOR);
    await context.container.interventionService.delete(created.interventionId, ACTOR);

    expect(passed).toEqual([1, 1]);
  });
});

describe('介入記録の連携（NGSI-LD の送信）', () => {
  it('HumanIntervention を、options=replace で送る。記録者・メモは送らない', async () => {
    const { context, requests } = await setupNgsiLd();
    const created = await context.container.interventionService.create(input(), ACTOR);
    // 既存の型のエンティティ（手動入力の観測値）も、同じ送信に含める
    await context.container.manualEntryService.create(
      {
        equipmentId: ROBOT_ID,
        category: 'FAILURE',
        observedAt: '2026-10-09T02:00:00.000Z',
        items: { failureCount: 2 },
      },
      ACTOR,
    );
    context.clock.advance(DAY_MS);

    await context.container.jobRunner.run('JB-03');

    const replaced = requests.filter((request) => request.path.endsWith('options=replace'));
    expect(replaced).toHaveLength(1);
    const entities = JSON.parse(replaced[0]?.body ?? '[]') as Record<string, unknown>[];
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      id: `urn:ngsi-ld:HumanIntervention:${created.interventionId}`,
      type: 'HumanIntervention',
      refEquipment: { type: 'Relationship', object: `urn:ngsi-ld:HarvestRobot:${ROBOT_ID}` },
      workerCount: { type: 'Property', value: 2, unitCode: 'C62' },
      waitMinutes: { type: 'Property', value: 10, unitCode: 'MIN' },
      deleted: { type: 'Property', value: false },
    });
    const text = replaced[0]?.body ?? '';
    expect(text).not.toContain('備考の内容');
    expect(text).not.toContain(TEST_USER.userId);
    // 既存の型（設備のエンティティ・評価など）は、options=update のまま
    const others = requests.filter((request) => !request.path.endsWith('options=replace'));
    expect(others.length).toBeGreaterThan(0);
    for (const request of others) {
      expect(request.path).toBe('/api/orion/ngsi-ld/v1/entityOperations/upsert?options=update');
      expect(request.body).not.toContain('HumanIntervention');
    }
  });

  it('修正・削除も、同じエンティティの識別子で、古い順に replace で送る。待ち時間を未入力に戻すと、属性を送らない。削除は deleted: true', async () => {
    const { context, requests } = await setupNgsiLd();
    const { interventionService } = context.container;
    const created = await interventionService.create(input(), ACTOR);
    context.clock.advance(60_000);
    await interventionService.update(
      created.interventionId,
      input({ waitMinutes: undefined }),
      ACTOR,
    );
    context.clock.advance(60_000);
    await interventionService.delete(created.interventionId, ACTOR);
    context.clock.advance(DAY_MS);

    await context.container.jobRunner.run('JB-03');

    const sent = requests
      .filter((request) => request.path.endsWith('options=replace'))
      .flatMap((request) => JSON.parse(request.body ?? '[]') as Record<string, unknown>[]);
    expect(sent.map((entity) => entity.id)).toEqual(
      Array.from({ length: 3 }, () => `urn:ngsi-ld:HumanIntervention:${created.interventionId}`),
    );
    expect(sent.map((entity) => 'waitMinutes' in entity)).toEqual([true, false, false]);
    expect(sent.map((entity) => (entity.deleted as { value: boolean }).value)).toEqual([
      false,
      false,
      true,
    ]);
  });
});

describe('介入記録の連携（モックの連携）', () => {
  it('FEDERATION_MODE を指定しなければ、モックが、介入記録の項目を受け取る', async () => {
    const context = await withEquipment();
    const created = await context.container.interventionService.create(input(), ACTOR);

    await context.container.jobRunner.run('JB-03');

    const received = context.container.dev?.mocks.federation
      .received()
      .filter((item) => item.targetType === 'INTERVENTION');
    expect(received).toHaveLength(1);
    expect(received?.[0]).toMatchObject({
      targetRef: `intervention#${created.interventionId}`,
      status: 'PENDING',
    });
    expect(
      (await context.container.repositories.federation.listLogs({ limit: 10 })).items[0],
    ).toMatchObject({ result: 'SENT' });
  });
});
