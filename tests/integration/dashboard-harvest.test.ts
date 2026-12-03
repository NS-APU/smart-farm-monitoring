/**
 * ダッシュボードの応答の「収穫の情報」（`harvest`。ADR-0028 の D-3。Issue #607 段階 B）の結合テスト。
 * 選んだハウスの配下のロボット（ロボットを選んだときは、そのロボット）の、日ごとの収穫数（保存済み）から求める。
 * センサー・ロボットのいないハウスは null。手動のみの運用（`dataFreshness` が MANUAL）の戻り値にも、同じ値を持つ。
 * 評価・集計は、この呼び出しで行わず、保存済みの値を 1 回で読む（NFR-3.4）。
 */

import { describe, expect, it, vi } from 'vitest';
import { DashboardResponseSchema } from '@smart-farm/shared/schemas/evaluation';
import { toEquipmentId, type EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { DailyHarvestDay, HarvestInfo } from '@smart-farm/shared/schemas/harvest';
import { MS_PER_HOUR } from '@smart-farm/shared/time';
import {
  FACILITY_ID,
  must,
  observation,
  ROBOT_ID,
  SENSOR_ID,
  secondHouseSet,
  FACILITY_2_ID,
  SENSOR_2_ID,
} from '../support/builders.ts';
import {
  TEST_NOW,
  withEquipment,
  withSourceFilePaths,
  type TestContext,
  type TestContextOptions,
} from '../support/test-context.ts';

// TEST_NOW は、日本時間 2026-10-09 12:00（今日 = 2026-10-09。10 月は 31 日）
const ROBOT_B_ID = toEquipmentId('ROBOT-T9');

const day = (
  date: string,
  count: number,
  source: DailyHarvestDay['source'] = 'AUTO_IMPORT',
): DailyHarvestDay => ({ date, count, source });

/** 10 月の連続した日（from〜to）に、同じ収穫数を並べる。 */
const octDays = (from: number, to: number, count: number): DailyHarvestDay[] =>
  Array.from({ length: to - from + 1 }, (_, index) =>
    day(`2026-10-${String(from + index).padStart(2, '0')}`, count),
  );

async function saveHarvest(
  context: TestContext,
  equipmentId: EquipmentId,
  days: readonly DailyHarvestDay[],
  at: Date = TEST_NOW,
): Promise<void> {
  await context.container.repositories.evaluations.saveDailyHarvest({
    equipmentId,
    days: [...days],
    updatedAt: at.toISOString(),
  });
}

/** 同じハウスの 2 台目のロボットを登録する。 */
async function addSecondRobot(context: TestContext): Promise<void> {
  const robot: Equipment = {
    equipmentId: ROBOT_B_ID,
    equipmentType: 'ROBOT',
    name: 'テストロボット9',
    facilityId: FACILITY_ID,
    externalId: 'ROBOT-SAMPLE-09',
    isDeleted: false,
    createdAt: '2026-10-01T00:00:00.000Z',
  };
  await context.container.repositories.equipment.save(robot);
}

/** 応答の収穫の情報（null でないこと）。 */
function harvestOf(body: { readonly harvest: HarvestInfo | null }): HarvestInfo {
  if (body.harvest === null) {
    throw new Error('テストの前提: 収穫の情報がある');
  }
  return body.harvest;
}

const get = (context: TestContext, equipmentId: EquipmentId = FACILITY_ID) =>
  context.container.dashboardQuery.get({ equipmentId, horizon: 'LONG', periodDays: 7 });

async function setup(options: TestContextOptions = {}): Promise<TestContext> {
  return await withEquipment(options);
}

describe('ハウスを選んだとき: 配下のロボットの合計', () => {
  it('配下のロボットの、今日・今月の収穫数と見込み、台数を返す', async () => {
    const context = await setup();
    await addSecondRobot(context);
    await saveHarvest(context, ROBOT_ID, [...octDays(2, 8, 100), day('2026-10-09', 40)]);
    await saveHarvest(context, ROBOT_B_ID, [day('2026-10-09', 5)]);

    const { harvest } = await get(context);

    expect(harvest).toEqual({
      date: '2026-10-09',
      todayCount: 45,
      todayIsManual: false,
      monthCount: 745,
      manualDates: [],
      forecast: { monthCount: 3000, dailyAverage: 100, basisDays: 7 },
      forecastUnavailable: null,
      // 日ごとの系列: 今月の初日（10/1。記録なしは null）から今日まで。ハウスの合計
      daily: [
        ...Array.from({ length: 8 }, (_, index) => ({
          date: `2026-10-0${String(index + 1)}`,
          count: index === 0 ? null : 100,
          isManual: false,
        })),
        { date: '2026-10-09', count: 45, isManual: false },
      ],
      robotCount: 2,
      // ロボット 2 台とも、自動取り込みの対象ではなく（手動のみの運用）、記録がある
      unavailableRobotCount: 0,
    });
  });

  it('記録がまだないロボットは、台数に数える（少ない可能性の注記の対象）。ほかのロボットの記録は、合計する', async () => {
    const context = await setup();
    await addSecondRobot(context);
    await saveHarvest(context, ROBOT_ID, [day('2026-10-09', 12)]);

    const { harvest } = await get(context);

    expect(harvest).toMatchObject({
      todayCount: 12,
      monthCount: 12,
      robotCount: 2,
      unavailableRobotCount: 1,
    });
  });

  it('記録がまったくなければ、値はすべて null（0 ではない）。応答は、帯を出す（null でなく、台数つき）', async () => {
    const context = await setup();

    const { harvest } = await get(context);

    expect(harvest).toEqual({
      date: '2026-10-09',
      todayCount: null,
      todayIsManual: false,
      monthCount: null,
      manualDates: [],
      forecast: null,
      forecastUnavailable: 'INSUFFICIENT_DAYS',
      // 記録が 1 日もないときは、系列は空（グラフを出さない）
      daily: [],
      robotCount: 1,
      unavailableRobotCount: 1,
    });
  });

  it('日ごとの系列は、本日・今月と同じ集計（合計・手動の日）で、応答のスキーマを通る。以前の応答（系列なし）も読める', async () => {
    const context = await setup();
    await addSecondRobot(context);
    await saveHarvest(context, ROBOT_ID, [
      day('2026-10-07', 10),
      day('2026-10-08', 20, 'MANUAL'),
      day('2026-10-09', 30),
    ]);
    await saveHarvest(context, ROBOT_B_ID, [day('2026-10-08', 5), day('2026-10-09', 1)]);

    const response = await get(context);
    const parsed = DashboardResponseSchema.parse(JSON.parse(JSON.stringify(response)));
    const daily = harvestOf(parsed).daily;

    expect(daily.slice(-3)).toEqual([
      { date: '2026-10-07', count: 10, isManual: false },
      { date: '2026-10-08', count: 25, isManual: true },
      { date: '2026-10-09', count: 31, isManual: false },
    ]);
    expect(daily.reduce((total, point) => total + (point.count ?? 0), 0)).toBe(
      harvestOf(parsed).monthCount,
    );
    expect(harvestOf(parsed).manualDates).toEqual(['2026-10-08']);

    // 系列を持たない以前の応答は、空の配列として読む
    const legacy = JSON.parse(JSON.stringify(response)) as { harvest: Record<string, unknown> };
    delete legacy.harvest.daily;
    expect(harvestOf(DashboardResponseSchema.parse(legacy)).daily).toEqual([]);
  });

  it('手動入力の日（今月）と、本日が手動かを返す', async () => {
    const context = await setup();
    await saveHarvest(context, ROBOT_ID, [
      day('2026-10-05', 30, 'MANUAL'),
      day('2026-10-08', 20),
      day('2026-10-09', 8, 'MANUAL'),
    ]);

    const { harvest } = await get(context);

    expect(harvest).toMatchObject({
      todayCount: 8,
      todayIsManual: true,
      monthCount: 58,
      manualDates: ['2026-10-05', '2026-10-09'],
    });
  });

  it('論理削除されたロボットと、ほかのハウスのロボットの記録は、合計に入れない', async () => {
    const context = await setup();
    await addSecondRobot(context);
    await context.container.repositories.equipment.save({
      ...must(await context.container.repositories.equipment.get(ROBOT_B_ID)),
      isDeleted: true,
    });
    for (const equipment of secondHouseSet()) {
      await context.container.repositories.equipment.save(equipment);
    }
    await saveHarvest(context, ROBOT_ID, [day('2026-10-09', 10)]);
    await saveHarvest(context, ROBOT_B_ID, [day('2026-10-09', 1000)]);
    await saveHarvest(context, toEquipmentId('ROBOT-T2'), [day('2026-10-09', 2000)]);

    const { harvest } = await get(context);

    expect(harvest).toMatchObject({ todayCount: 10, robotCount: 1 });
  });
});

describe('ロボット・センサー・ロボットのいないハウス', () => {
  it('ロボットを選んだときは、そのロボットだけの値（台数は 1）', async () => {
    const context = await setup();
    await addSecondRobot(context);
    await saveHarvest(context, ROBOT_ID, [day('2026-10-09', 40)]);
    await saveHarvest(context, ROBOT_B_ID, [day('2026-10-09', 5)]);

    const { harvest } = await get(context, ROBOT_ID);

    expect(harvest).toMatchObject({ todayCount: 40, monthCount: 40, robotCount: 1 });
  });

  it('センサーを選んだときは null', async () => {
    const context = await setup();
    await saveHarvest(context, ROBOT_ID, [day('2026-10-09', 40)]);

    expect((await get(context, SENSOR_ID)).harvest).toBeNull();
  });

  it('ロボットが 1 台もないハウス（センサーだけ・ロボットがすべて削除済み）は null', async () => {
    const context = await setup();
    for (const equipment of secondHouseSet()) {
      if (equipment.equipmentType !== 'ROBOT') {
        await context.container.repositories.equipment.save(equipment);
      }
    }
    await context.container.repositories.equipment.save({
      ...must(await context.container.repositories.equipment.get(ROBOT_ID)),
      isDeleted: true,
    });

    expect((await get(context, FACILITY_2_ID)).harvest).toBeNull();
    expect((await get(context, FACILITY_ID)).harvest).toBeNull();
    // センサーだけのハウスでも、ほかの設備を選べば応答する（取り違えない）
    expect((await get(context, SENSOR_2_ID)).harvest).toBeNull();
  });
});

describe('データの新しさ（古いロボット）', () => {
  it('自動取り込みの最終の受信が古いロボットは、台数に数える。収穫数は、合計に含める', async () => {
    const context = await setup();
    await withSourceFilePaths(context);
    await addSecondRobot(context);
    await context.container.repositories.equipment.save({
      ...must(await context.container.repositories.equipment.get(ROBOT_B_ID)),
      sourceFilePath: '/robot/ROBOT-T9.json',
    });
    const old = new Date(TEST_NOW.getTime() - 3 * MS_PER_HOUR).toISOString();
    const recent = new Date(TEST_NOW.getTime() - 60_000).toISOString();
    await context.container.repositories.observations.saveMany([
      // ROBOT_ID: 古い。ROBOT_B_ID・センサー: 新しい
      observation({ equipmentId: ROBOT_ID, itemKey: 'harvestCount', value: 3, observedAt: old }),
      observation({
        equipmentId: ROBOT_B_ID,
        itemKey: 'harvestCount',
        value: 3,
        observedAt: recent,
      }),
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 20,
        observedAt: recent,
      }),
    ]);
    await saveHarvest(context, ROBOT_ID, [day('2026-10-09', 3)]);
    await saveHarvest(context, ROBOT_B_ID, [day('2026-10-09', 4)]);

    const house = await get(context);

    expect(house.dataFreshness).toBe('STALE');
    expect(house.staleEquipment.map((item) => item.equipmentId)).toEqual([ROBOT_ID]);
    expect(house.harvest).toMatchObject({
      todayCount: 7,
      robotCount: 2,
      unavailableRobotCount: 1,
    });
  });

  it('古いロボットが、ロボットの記録も持たないときは、1 台として数える（重ねない）', async () => {
    const context = await setup();
    await withSourceFilePaths(context);
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: ROBOT_ID,
        itemKey: 'harvestCount',
        value: 3,
        observedAt: new Date(TEST_NOW.getTime() - 3 * MS_PER_HOUR).toISOString(),
      }),
    ]);

    const house = await get(context);

    expect(house.dataFreshness).toBe('STALE');
    expect(house.harvest).toMatchObject({ robotCount: 1, unavailableRobotCount: 1 });
  });

  it('手動のみの運用（MANUAL）でも、同じ値を持つ。古さは判定せず、記録のないロボットだけを数える', async () => {
    const context = await setup();
    await addSecondRobot(context);
    await saveHarvest(context, ROBOT_ID, [day('2026-10-09', 12, 'MANUAL')]);

    const house = await get(context);

    expect(house.dataFreshness).toBe('MANUAL');
    expect(house.harvest).toMatchObject({
      todayCount: 12,
      todayIsManual: true,
      robotCount: 2,
      unavailableRobotCount: 1,
    });
  });
});

describe('読み取りと応答の形', () => {
  it('保存済みの日ごとの収穫数を、対象のロボットについて 1 回だけ読む（この呼び出しで、集計し直さない）', async () => {
    const context = await setup();
    await addSecondRobot(context);
    const list = vi.spyOn(context.container.repositories.evaluations, 'listDailyHarvest');

    await get(context);

    expect(list).toHaveBeenCalledTimes(1);
    expect([...(list.mock.calls[0]?.[0] ?? [])].sort()).toEqual([ROBOT_ID, ROBOT_B_ID].sort());
  });

  it('センサーを選んだときは、読まない', async () => {
    const context = await setup();
    const list = vi.spyOn(context.container.repositories.evaluations, 'listDailyHarvest');

    await get(context, SENSOR_ID);

    expect(list).not.toHaveBeenCalled();
  });

  it('月の境目: 翌月の 1 日は、前月の記録を、見込みの日平均に使い、今月は 1 日分から始まる', async () => {
    const context = await setup({ now: new Date('2026-11-01T03:00:00Z') });
    await saveHarvest(
      context,
      ROBOT_ID,
      [day('2026-10-29', 20), day('2026-10-30', 20), day('2026-10-31', 20), day('2026-11-01', 7)],
      new Date('2026-11-01T03:00:00Z'),
    );

    const { harvest } = await get(context);

    expect(harvest).toMatchObject({
      date: '2026-11-01',
      todayCount: 7,
      monthCount: 7,
      // 昨日まで 0 + 11 月（30 日）× 日平均 20
      forecast: { monthCount: 600, dailyAverage: 20, basisDays: 3 },
    });
  });

  it('月初（12/1）に今月の記録がまだなくても、前月の窓（11/24〜11/30）に記録のある日が 3 日以上あれば、見込みを出す', async () => {
    const at = new Date('2026-12-01T03:00:00Z');
    const context = await setup({ now: at });
    await saveHarvest(
      context,
      ROBOT_ID,
      [24, 25, 26, 28, 29, 30].map((dayOfMonth) => day(`2026-11-${String(dayOfMonth)}`, 5000)),
      at,
    );

    const { harvest } = await get(context);

    expect(harvest).toMatchObject({
      date: '2026-12-01',
      todayCount: null,
      monthCount: null,
      forecast: { monthCount: 155000, dailyAverage: 5000, basisDays: 6 },
      forecastUnavailable: null,
    });
  });

  it('HTTP の応答（GET /dashboard）にも、`harvest` を含め、スキーマに合う', async () => {
    const context = await setup();
    await saveHarvest(context, ROBOT_ID, [day('2026-10-09', 9)]);

    const body = DashboardResponseSchema.parse(await (await context.request('/dashboard')).json());

    expect(body.harvest).toMatchObject({ todayCount: 9, monthCount: 9, robotCount: 1 });
  });
});
