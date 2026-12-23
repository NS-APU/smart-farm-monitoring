/**
 * 連携キューに積むときの、設備の取得の往復の削減の単体テスト。
 * 同じ設備は 1 回だけ取得し、全設備を積むときは、読んだ設備を使って、設備ごとの取得をしない。
 * 結果（項目に付くハウス）は、変えない。
 */

import { describe, expect, it } from 'vitest';
import { createFederationService } from '../../../../src/backend/application/federation/federation-service.ts';
import { NULL_LOGGER } from '../../../../src/backend/application/ports/logger-port.ts';
import { DEFAULT_APP_SETTINGS } from '../../../../src/backend/application/settings.ts';
import { createControllableClock } from '../../../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../../../src/backend/infrastructure/local/local-repositories.ts';
import { equipmentSet, ROBOT_ID } from '../../../support/builders.ts';
import { TEST_NOW } from '../../../support/test-context.ts';

async function setup() {
  const { repositories } = createLocalRepositories();
  const items = equipmentSet();
  for (const item of items) {
    await repositories.equipment.save(item);
  }
  const calls = { get: 0, list: 0 };
  const service = createFederationService({
    federation: repositories.federation,
    equipment: {
      get: (equipmentId) => {
        calls.get += 1;
        return repositories.equipment.get(equipmentId);
      },
      list: (options) => {
        calls.list += 1;
        return repositories.equipment.list(options);
      },
    },
    notifications: { notifyFederationExpired: () => Promise.resolve(null) },
    port: { send: () => Promise.resolve({ failedItems: new Map() }) },
    clock: createControllableClock(TEST_NOW),
    ids: createSequentialIdGenerator(),
    settings: DEFAULT_APP_SETTINGS.federation,
    logger: NULL_LOGGER,
  });
  return { repositories, service, calls, count: items.length };
}

describe('連携に積むときの設備の取得', () => {
  it('同じ設備の観測値は、1 回の取得で、ハウスを決める（観測値が複数あっても、設備ごとに 1 回）', async () => {
    const { repositories, service, calls } = await setup();

    await service.enqueue({
      targetType: 'OBSERVATION',
      targetRef: 'robot#a.json',
      payload: {
        observations: [
          { equipmentId: ROBOT_ID, itemKey: 'a' },
          { equipmentId: ROBOT_ID, itemKey: 'b' },
        ],
      },
    });

    expect(calls.get).toBe(1);
    const [item] = await repositories.federation.listDue(new Date(TEST_NOW.getTime() + 1000), 10);
    expect(item?.facilityIds?.length).toBeGreaterThan(0);
  });

  it('全設備を積むときは、読んだ設備を使い、設備ごとの取得をしない。設備を取り出す呼び出しは分割代入でも動く', async () => {
    const { repositories, service, calls, count } = await setup();
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 分割代入しても動くこと（this に依存しないこと）の確認
    const { enqueueAllEquipment } = service;

    const enqueued = await enqueueAllEquipment();

    expect(enqueued).toBe(count);
    expect(calls).toEqual({ get: 0, list: 1 });
    const due = await repositories.federation.listDue(new Date(TEST_NOW.getTime() + 1000), 100);
    expect(due).toHaveLength(count);
  });
});
