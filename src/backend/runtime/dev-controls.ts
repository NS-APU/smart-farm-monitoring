/**
 * 開発用の操作（時計・モックの停止・リセット・観測値の用意）の組み立て。ローカル・テストのみ。
 */

import type { SeedMode } from '../application/seed/seed-modes.ts';
import type { ControllableClock } from '../infrastructure/local/clocks.ts';
import { buildDemoEquipment } from '../infrastructure/local/synthetic-data.ts';
import type { DevApiDeps } from '../presentation/api-deps.ts';
import type { Adapters } from './build-adapters.ts';
import type { Services } from './build-services.ts';

/** 開発用の操作（時計・モックの停止・リセット・観測値の用意）。ローカル・テストのみ。 */
export function buildDevControls(
  adapters: Adapters,
  services: Services,
  clock: ControllableClock,
  initialize: (seedMode: SeedMode) => Promise<void>,
): DevApiDeps {
  const { repositories, store, faults, mocks } = adapters;
  const { scheduler, evaluationService } = services;
  return {
    clock,
    faults,
    mocks,
    async reset(seedMode, equipmentCreatedAt) {
      store?.clear();
      scheduler.reset();
      mocks.federation.reset();
      mocks.webPush.reset();
      // 連携先の接続先など、メモリの秘密情報も、初期の状態に戻す（設定の保管は、データのリセットで戻る）
      adapters.memorySecrets.clear();
      faults.federation.reset();
      faults.webPush.reset();
      clock.unfreeze();
      clock.set(new Date());
      await initialize(seedMode === 'EQUIPMENT' ? 'NONE' : seedMode);
      if (seedMode === 'EQUIPMENT') {
        for (const equipment of buildDemoEquipment(equipmentCreatedAt ?? clock.now())) {
          await repositories.equipment.save(equipment);
        }
      }
    },
    async seedObservations(observations, evaluate, registerFrom) {
      await repositories.observations.saveMany(observations);
      if (registerFrom !== undefined) {
        // 設備の登録日時を、指定の日時まで早める（すでに早ければ、そのまま）
        for (const equipment of await repositories.equipment.list({ includeDeleted: true })) {
          if (new Date(equipment.createdAt).getTime() > registerFrom.getTime()) {
            await repositories.equipment.save({
              ...equipment,
              createdAt: registerFrom.toISOString(),
            });
          }
        }
      }
      if (evaluate) {
        await evaluationService.evaluateAll('DEV');
      }
      return observations.length;
    },
  };
}
