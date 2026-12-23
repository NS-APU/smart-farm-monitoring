/**
 * デモデータの投入（SEED_MODE=DEMO）。デモの設備と、合成データ（観測値）を入れて、評価する。
 */

import type { ClockPort } from '../application/ports/clock-port.ts';
import type { AppSettings } from '../application/settings.ts';
import {
  DEMO_ROBOT_ID,
  DEMO_SENSOR_ID,
  buildDemoEquipment,
  generateAutoObservations,
  generateManualObservations,
} from '../infrastructure/local/synthetic-data.ts';
import { MS_PER_DAY, MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { Adapters } from './build-adapters.ts';
import type { Services } from './build-services.ts';

const DEMO_SEED = 20_261_009;
/** デモの温度の基準（℃）。環境適応性が「注意」になり、通知の例が得られる。 */
const DEMO_TEMPERATURE_BASE_CELSIUS = 26;

/** デモの設備と、合成データ（観測値）を入れ、評価する。設備がすでにあれば、何もしない。 */
export async function seedDemoData(
  { repositories }: Adapters,
  { evaluationService }: Services,
  settings: AppSettings,
  clock: ClockPort,
  days: number,
): Promise<void> {
  if ((await repositories.equipment.list({ includeDeleted: true })).length > 0) {
    return;
  }
  const now = clock.now();
  const from = new Date(now.getTime() - days * MS_PER_DAY);
  // 設備の登録は、合成データの期間の開始（データ活用度合いは、登録日時から数える）
  for (const equipment of buildDemoEquipment(from)) {
    await repositories.equipment.save(equipment);
  }
  await repositories.observations.saveMany([
    ...generateAutoObservations({
      robotId: DEMO_ROBOT_ID,
      sensorId: DEMO_SENSOR_ID,
      from,
      to: now,
      intervalMinutes: settings.defaultIngestionIntervalMinutes,
      seed: DEMO_SEED,
      temperatureBaseCelsius: DEMO_TEMPERATURE_BASE_CELSIUS,
    }),
    ...generateManualObservations({
      robotId: DEMO_ROBOT_ID,
      at: new Date(now.getTime() - 30 * MS_PER_MINUTE),
      enteredBy: undefined,
    }),
  ]);
  await evaluationService.evaluateAll('SEED');
}
