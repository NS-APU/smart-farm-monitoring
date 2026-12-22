/**
 * 連携キューの 1 項目の大きさ（ADR-0016 の D-06）の結合テスト。
 * DynamoDB の 1 項目の上限（約 400 KB）を超える観測値（1 つのファイル分）は、複数の項目に分けて積む。
 */

import { afterAll, describe, expect, it } from 'vitest';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import { createFederationService } from '../../src/backend/application/federation/federation-service.ts';
import { NULL_LOGGER } from '../../src/backend/application/ports/logger-port.ts';
import type { FederationItem } from '@smart-farm/shared/schemas/ingestion';
import { DEFAULT_APP_SETTINGS } from '../../src/backend/application/settings.ts';
import { createControllableClock } from '../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../src/backend/infrastructure/local/ids.ts';
import { createDynamoRepositories } from '../../src/backend/infrastructure/dynamodb/dynamodb-repositories.ts';
import { createLocalRepositories } from '../../src/backend/infrastructure/local/local-repositories.ts';
import { ROBOT_ID } from '../support/builders.ts';
import {
  createDynamoTestDatabase,
  dropDynamoTestTables,
} from '../support/dynamodb-test-database.ts';
import { withHttpFiles } from '../support/http-test-files.ts';
import { TEST_NOW } from '../support/test-context.ts';

afterAll(dropDynamoTestTables);

/** 実際の取り込みの観測値と同じ形（1 件が、JSON で約 300 バイト）。 */
function observations(count: number): Observation[] {
  return Array.from({ length: count }, (_, index) => ({
    equipmentId: ROBOT_ID,
    category: 'OPERATION',
    itemKey: 'batteryLevel',
    observedAt: new Date(Date.UTC(2026, 9, 9, 3, 0, 0) + index * 1000).toISOString(),
    value: 87.5 + index / 1000,
    source: 'AUTO_IMPORT',
    quality: 'VALID',
    receivedAt: '2026-10-09T03:00:05.000Z',
    sourceFileId: '4f1c2d3e-aaaa-bbbb-cccc-1234567890ab',
    formatProfileVersion: 'v1',
    isDeleted: false,
  }));
}

function serviceWith(federation: Parameters<typeof createFederationService>[0]['federation']) {
  const sent: FederationItem[] = [];
  const service = createFederationService({
    federation,
    equipment: { get: () => Promise.resolve(undefined), list: () => Promise.resolve([]) },
    notifications: { notifyFederationExpired: () => Promise.resolve(null) },
    port: {
      send: (items) => {
        sent.push(...items);
        return Promise.resolve({ failedItems: new Map() });
      },
    },
    clock: createControllableClock(TEST_NOW),
    ids: createSequentialIdGenerator(),
    settings: DEFAULT_APP_SETTINGS.federation,
    logger: NULL_LOGGER,
  });
  return { service, sent };
}

const enqueueFile = (service: ReturnType<typeof serviceWith>['service'], count: number) =>
  service.enqueue({
    targetType: 'OBSERVATION',
    targetRef: 'robot#big.json',
    payload: { sourceId: 'robot', fileId: 'big.json', observations: observations(count) },
  });

describe('連携キューの 1 項目の大きさ', () => {
  it('DynamoDB の 1 項目の上限（約 400 KB）を超える観測値（3,500 件。約 1 MB）も、複数の項目に分けて、積める', async () => {
    const database = createDynamoTestDatabase();
    await database.ready;
    const { federation } = createDynamoRepositories({
      client: database.client,
      tables: database.tables,
    });
    const { service, sent } = serviceWith(federation);

    await enqueueFile(service, 3500);

    expect(await federation.countByStatus()).toMatchObject({ PENDING: 4 });
    const summary = await service.runPending();
    expect(summary).toMatchObject({ sent: 4, failed: 0, held: 0 });
    expect(sent.map((item) => item.targetRef)).toEqual([
      'robot#big.json#part-1-of-4',
      'robot#big.json#part-2-of-4',
      'robot#big.json#part-3-of-4',
      'robot#big.json#part-4-of-4',
    ]);
    const total = sent.flatMap((item) => item.payload.observations as unknown[]);
    expect(total).toHaveLength(3500);
    expect(new Set(sent.map((item) => item.federationItemId)).size).toBe(4);
  });

  it('上限以下の件数（1,000 件）は、分割せず、1 項目で、これまでと同じ参照・内容で積む', async () => {
    const { repositories } = createLocalRepositories();
    const { service, sent } = serviceWith(repositories.federation);

    await enqueueFile(service, 1000);
    await service.runPending();

    expect(sent).toHaveLength(1);
    expect(sent[0]?.targetRef).toBe('robot#big.json');
    expect(sent[0]?.payload).not.toHaveProperty('part');
  });

  it('取り込み: 環境センサーのファイル（その時点のスナップショット 1 つ。4 項目）は、1 つの項目として積み、農業情報基盤へ、すべての観測値を送る（分割は、1 つのファイルの観測値が上限を超えるときだけ。設備ごとに 1 ファイルのため、取り込みでは起きない）', async () => {
    const context = await withHttpFiles();
    await context.files.placeFile(
      'environment-sensor',
      'big.json',
      JSON.stringify({
        timestamp: new Date(TEST_NOW.getTime() - 60_000).toISOString(),
        temperature: 25,
        humidity: 60,
        illuminance: 30000,
        co2: 900,
      }),
    );

    const ingestion = await context.container.ingestionService.runSource('environment-sensor');
    const queue = await context.container.repositories.federation.countByStatus();
    await context.container.jobRunner.run('JB-03');

    expect(ingestion).toMatchObject({ result: 'SUCCESS', recordCount: 4 });
    // HTTP のファイルの識別子（fileId）は、設備ごとのファイルのパス（/<取り込み元>/<名前>）。分割しない（part の印がない）
    const received = context.container.dev?.mocks.federation.received() ?? [];
    const sent = received.filter((item) =>
      item.targetRef.startsWith('environment-sensor#/environment-sensor/big.json'),
    );
    expect(sent.map((item) => item.targetRef)).toEqual([
      'environment-sensor#/environment-sensor/big.json',
    ]);
    expect((sent[0]?.payload.observations as unknown[]).length).toBe(4);
    expect(queue.PENDING).toBeGreaterThanOrEqual(1);
    expect(await context.container.repositories.federation.countByStatus()).toMatchObject({
      PENDING: 0,
      FAILED: 0,
      HELD: 0,
    });
  });
});
