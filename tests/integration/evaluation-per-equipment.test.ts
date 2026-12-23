/**
 * 評価の単位: 設備（ロボット・環境センサー）ごとに評価し、ハウスの結果は、配下の設備のうち最も悪い結果にする（D-19。FR-5.3）。
 * 運用面の観点（データ活用度合い・満足度）は、ハウス単位のまま。基本構成（ハウス 1・ロボット 1・センサー 1）では、結果は変わらない。
 * 複数台のロボット・センサーがある構成のテストは、合成データ（実データは使わない）。
 */

import { describe, expect, it } from 'vitest';
import { satisfactionItemKey } from '@smart-farm/shared/constants/items';
import { SATISFACTION_TARGET_VIEWPOINT_IDS } from '@smart-farm/shared/constants/viewpoints';
import { toEquipmentId, toUserId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import { DashboardResponseSchema } from '@smart-farm/shared/schemas/evaluation';
import { generateAutoObservations } from '../../src/backend/infrastructure/local/synthetic-data.ts';
import {
  equipmentSet,
  FACILITY_ID,
  observation,
  ROBOT_ID,
  SENSOR_ID,
} from '../support/builders.ts';
import { createTestContext, TEST_NOW, TEST_USER } from '../support/test-context.ts';

const ROBOT_B_ID = toEquipmentId('ROBOT-T1B');
const SENSOR_B_ID = toEquipmentId('SENSOR-T1B');
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const USER = toUserId(TEST_USER.userId);

const ROBOT_A_NAME = 'テストロボット';
const ROBOT_B_NAME = 'テストロボットB';
const SENSOR_A_NAME = 'テストセンサー';
const SENSOR_B_NAME = 'テストセンサーB';

/** ロボット 2 台・センサー 2 つを、同じハウスに置く（ハウスの登録が先。評価の順序を、登録順に頼らないことを確かめる）。 */
function multiEquipment(): Equipment[] {
  const [facility, robot, sensor] = equipmentSet();
  if (facility === undefined || robot === undefined || sensor === undefined) {
    throw new Error('テストの前提が成り立っていません');
  }
  return [
    facility,
    robot,
    sensor,
    { ...robot, equipmentId: ROBOT_B_ID, name: ROBOT_B_NAME, externalId: 'ROBOT-SAMPLE-01B' },
    { ...sensor, equipmentId: SENSOR_B_ID, name: SENSOR_B_NAME, externalId: 'SENSOR-SAMPLE-01B' },
  ];
}

async function setupMultiple() {
  const context = await createTestContext();
  for (const equipment of multiEquipment()) {
    await context.container.repositories.equipment.save(equipment);
  }
  return context;
}

type Context = Awaited<ReturnType<typeof setupMultiple>>;

const minutesBefore = (minutes: number): string =>
  new Date(TEST_NOW.getTime() - minutes * MINUTE_MS).toISOString();

/** メンテナンス性（最新のステータス・故障回数・復旧時間。「期間の評価」だけを持つ）の入力を、ロボットごとに作る。 */
/** メンテナンス性（故障回数 1 回。MTTR は、復旧に要した時間〔分〕しだい。8 時間以上で異常）の入力。ステータスコードは、判定に使わない。 */
const RECOVERY_NORMAL_MINUTES = 30;
const RECOVERY_ERROR_MINUTES = 600;

function maintainabilityInputs(equipmentId: typeof ROBOT_ID, recoveryMinutes: number) {
  return [
    observation({
      equipmentId,
      itemKey: 'failureCount',
      value: 1,
      source: 'MANUAL',
      observedAt: minutesBefore(120),
    }),
    observation({
      equipmentId,
      itemKey: 'recoveryMinutes',
      value: recoveryMinutes,
      source: 'MANUAL',
      observedAt: minutesBefore(120),
    }),
  ];
}

/**
 * 収穫速度（「現在」は、最新の累積値の比と、最新のステータスコード。ADR-0028 の D-1）の入力を、ロボットごとに作る。
 * 累積値（収穫稼働時間・走行停止時間・収穫数。比は正常）と、ステータスコードは、同じ記録（同じ計測日時）。
 */
function harvestSpeedInputs(equipmentId: typeof ROBOT_ID, statusCode: string, minutes: number) {
  const observedAt = minutesBefore(minutes);
  return [
    observation({ equipmentId, itemKey: 'harvestOperatingHours', value: 1, observedAt }),
    observation({ equipmentId, itemKey: 'travelStoppedHours', value: 0.04, observedAt }),
    observation({ equipmentId, itemKey: 'harvestCount', value: 100, observedAt }),
    observation({ equipmentId, itemKey: 'statusCode', value: statusCode, observedAt }),
  ];
}

function temperature(equipmentId: typeof SENSOR_ID, value: number, minutes: number) {
  return observation({
    equipmentId,
    itemKey: 'temperatureCelsius',
    value,
    observedAt: minutesBefore(minutes),
  });
}

async function latest(
  context: Context,
  equipmentId: typeof ROBOT_ID,
  viewpointId: Parameters<Context['container']['repositories']['evaluations']['getLatest']>[1],
  horizon: 'SHORT' | 'LONG' = 'SHORT',
) {
  return context.container.repositories.evaluations.getLatest(
    equipmentId,
    viewpointId,
    horizon,
    horizon === 'SHORT' ? null : 7,
  );
}

describe('複数台のロボット: ハウスは、最も悪いロボットの結果', () => {
  it('ロボット B が 12:00 に転倒、A が 12:01 に稼働中 → ハウスの短期は「異常」（最新の A だけで、B の転倒を見逃さない）', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...harvestSpeedInputs(ROBOT_B_ID, 'FALLEN', 61),
      ...harvestSpeedInputs(ROBOT_ID, 'RUNNING', 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await latest(context, ROBOT_ID, 'harvestSpeed'))?.status).toBe('NORMAL');
    expect((await latest(context, ROBOT_B_ID, 'harvestSpeed'))?.status).toBe('ERROR');
    const house = await latest(context, FACILITY_ID, 'harvestSpeed');
    expect(house?.status).toBe('ERROR');
    expect(house?.statusDetail).toMatchObject({ code: 'FALLEN', category: 'ERROR' });
    // どの設備が悪いかを、診断メッセージに示す
    expect(house?.diagnosticMessage).toContain(`（${ROBOT_B_NAME}）`);
    expect(house?.diagnosticMessage).not.toContain(`（${ROBOT_A_NAME}）`);
    expect(house?.diagnosticMessage).toContain('ステータス 転倒（姿勢異常）（異常）');
  });

  it('ハウスの結果は、最も悪いロボットの結果と同じ（メトリクス・判定・推奨アクション）。ほかの期間も、期間ごとに最悪を採る', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...maintainabilityInputs(ROBOT_B_ID, RECOVERY_ERROR_MINUTES),
      ...maintainabilityInputs(ROBOT_ID, RECOVERY_NORMAL_MINUTES),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const robotB = await latest(context, ROBOT_B_ID, 'maintainability', 'LONG');
    const house = await latest(context, FACILITY_ID, 'maintainability', 'LONG');
    expect(house).toMatchObject({
      status: robotB?.status,
      metrics: robotB?.metrics,
      indicatorStatuses: robotB?.indicatorStatuses,
      recommendedAction: robotB?.recommendedAction,
      evaluatedFrom: robotB?.evaluatedFrom,
      evaluatedTo: robotB?.evaluatedTo,
    });
    expect(house?.status).toBe('ERROR');
  });

  it('悪いロボットがなければ、診断メッセージの設備名は、正常の判定でも先頭のロボット（複数台のときだけ付く）', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...harvestSpeedInputs(ROBOT_B_ID, 'RUNNING', 61),
      ...harvestSpeedInputs(ROBOT_ID, 'RUNNING', 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await latest(context, FACILITY_ID, 'harvestSpeed');
    expect(house?.status).toBe('NORMAL');
    expect(house?.diagnosticMessage).toContain(`（${ROBOT_A_NAME}）`);
  });

  it('1 台がデータなし（不明）でも、判定できた台の悪化を、ハウスの結果にする', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany(
      harvestSpeedInputs(ROBOT_B_ID, 'FALLEN', 61),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await latest(context, ROBOT_ID, 'harvestSpeed'))?.status).toBe('UNKNOWN');
    const house = await latest(context, FACILITY_ID, 'harvestSpeed');
    expect(house?.status).toBe('ERROR');
    expect(house?.diagnosticMessage).toContain(`（${ROBOT_B_NAME}）`);
  });

  it('すべてのロボットがデータなしなら、ハウスも「不明」（設備名は付けない）', async () => {
    const context = await setupMultiple();

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await latest(context, FACILITY_ID, 'harvestSpeed');
    expect(house?.status).toBe('UNKNOWN');
    expect(house?.diagnosticMessage).not.toContain('（テストロボット');
  });
});

describe('複数のセンサー: ハウスの環境適応性は、最も悪いセンサーの結果', () => {
  it('センサー 1 が 40℃、1 分後にセンサー 2 が 22℃ → ハウスは「異常」。短期も、長期の平均も、混ぜない', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      temperature(SENSOR_ID, 40, 61),
      temperature(SENSOR_B_ID, 22, 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await latest(context, SENSOR_ID, 'environmentalAdaptability'))?.status).toBe('ERROR');
    expect((await latest(context, SENSOR_B_ID, 'environmentalAdaptability'))?.status).toBe(
      'NORMAL',
    );
    const shortTerm = await latest(context, FACILITY_ID, 'environmentalAdaptability');
    expect(shortTerm).toMatchObject({ status: 'ERROR', metrics: { temperatureCelsius: 40 } });
    expect(shortTerm?.diagnosticMessage).toContain(`（${SENSOR_A_NAME}）`);
    // 長期（7 日）: 平均 (40 + 22) ÷ 2 = 31℃（注意）にならず、センサー 1 の平均 40℃（異常）
    const longTerm = await latest(context, FACILITY_ID, 'environmentalAdaptability', 'LONG');
    expect(longTerm).toMatchObject({ status: 'ERROR', metrics: { temperatureCelsius: 40 } });
  });

  it('センサーごとの結果は、そのセンサーの観測値だけで評価する（ほかのセンサーの値を混ぜない）', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      temperature(SENSOR_ID, 40, 61),
      temperature(SENSOR_B_ID, 22, 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect(
      (await latest(context, SENSOR_B_ID, 'environmentalAdaptability', 'LONG'))?.metrics,
    ).toMatchObject({
      temperatureCelsius: 22,
    });
  });
});

describe('運用面の観点は、ハウス単位のまま', () => {
  it('データ活用度合いは、ハウスの結果だけ（ロボット・センサーにはない）。配下の設備のデータを、まとめて数える', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...harvestSpeedInputs(ROBOT_B_ID, 'RUNNING', 61),
      temperature(SENSOR_ID, 22, 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await latest(context, FACILITY_ID, 'dataUtilization', 'LONG');
    expect(house?.metrics.robotDataCount).toBeGreaterThan(0);
    expect(house?.metrics.sensorDataCount).toBeGreaterThan(0);
    expect(house?.diagnosticMessage).not.toContain('（テスト');
    expect(await latest(context, ROBOT_ID, 'dataUtilization', 'LONG')).toBeUndefined();
    expect(await latest(context, SENSOR_ID, 'dataUtilization', 'LONG')).toBeUndefined();
  });

  it('満足度は、ハウスの入力だけから評価する（設備の結果の最悪にはしない）', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany(
      SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId) =>
        observation({
          equipmentId: FACILITY_ID,
          itemKey: satisfactionItemKey(viewpointId),
          value: 5,
          source: 'MANUAL',
          observedAt: minutesBefore(60),
        }),
      ),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await context.container.repositories.evaluations.getLatest(
      FACILITY_ID,
      'satisfaction',
      'LONG',
      30,
    );
    expect(house?.status).toBe('NORMAL');
    expect(house?.diagnosticMessage).not.toContain('（テスト');
  });
});

describe('基本構成（ハウス 1・ロボット 1・センサー 1）では、結果は変わらない', () => {
  it('ハウスの結果は、ロボット・センサーの結果と同じ（診断メッセージに設備名を付けない）', async () => {
    const context = await createTestContext();
    for (const equipment of equipmentSet()) {
      await context.container.repositories.equipment.save(equipment);
    }
    await context.container.repositories.observations.saveMany(
      generateAutoObservations({
        robotId: ROBOT_ID,
        sensorId: SENSOR_ID,
        from: new Date(TEST_NOW.getTime() - 2 * HOUR_MS),
        to: TEST_NOW,
        intervalMinutes: 15,
        seed: 1,
      }),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    const { evaluations } = context.container.repositories;
    const facilityResults = await evaluations.listLatest(FACILITY_ID);
    const memberResults = [
      ...(await evaluations.listLatest(ROBOT_ID)),
      ...(await evaluations.listLatest(SENSOR_ID)),
    ];
    // ロボットの 7 観点と環境適応性は、ハウスの結果が、設備の結果と同じ（「現在」を持つ観点は、短期 + 長期 5 期間）
    expect(memberResults.length).toBeGreaterThan(0);
    for (const member of memberResults) {
      const house = facilityResults.find(
        (item) =>
          item.viewpointId === member.viewpointId &&
          item.horizon === member.horizon &&
          item.periodDays === member.periodDays,
      );
      expect(house, `${member.viewpointId}/${member.horizon}/${String(member.periodDays)}`).toEqual(
        {
          ...member,
          equipmentId: FACILITY_ID,
          // 候補が 1 つ（基本構成）のため、悪い設備の名前は null。ほかの項目は、設備の結果と同じ
          worstEquipmentName: null,
        },
      );
    }
    // 運用面の観点（データ活用度合い・満足度）は、ハウスだけ（「現在」は重点 2 観点だけ: 短期 2 + 長期 10 観点 × 5 期間）
    expect(facilityResults.length).toBe(52);
  });
});

describe('評価の実行順と、一部の設備だけの評価', () => {
  it('一部の設備だけを評価するとき、ハウスは、評価しない設備の保存済みの最新の結果も使う', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...harvestSpeedInputs(ROBOT_B_ID, 'FALLEN', 61),
      ...harvestSpeedInputs(ROBOT_ID, 'RUNNING', 60),
    ]);
    await context.container.evaluationService.evaluateAll('DEV');
    // ロボット A のデータだけが更新される（B は評価しない）
    context.clock.advance(10 * MINUTE_MS);
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: ROBOT_ID,
        itemKey: 'statusCode',
        value: 'STANDBY',
        observedAt: minutesBefore(-5),
      }),
    ]);

    const summary = await context.container.evaluationService.evaluateAffected('INGESTION', [
      ROBOT_ID,
    ]);

    expect(summary.equipmentEvaluated).toBe(2);
    const house = await latest(context, FACILITY_ID, 'harvestSpeed');
    expect(house?.status).toBe('ERROR');
    expect(house?.diagnosticMessage).toContain(`（${ROBOT_B_NAME}）`);
  });

  it('保存済みの結果がまだない設備（評価の前）しかないハウスは、ハウス自身の観測値で評価する（従来と同じ）', async () => {
    const context = await setupMultiple();

    await context.container.evaluationService.evaluateAffected('INGESTION', [FACILITY_ID]);

    const house = await latest(context, FACILITY_ID, 'harvestSpeed');
    expect(house?.status).toBe('UNKNOWN');
    expect(await context.container.repositories.evaluations.listLatest(FACILITY_ID)).toHaveLength(
      52,
    );
  });

  it('ハウスの状態の変化は、集約した結果で検知し、履歴に記録する。通知は、ハウスには出さず、悪い設備（ロボット B）に出す（D-19 の論点 3）', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...maintainabilityInputs(ROBOT_B_ID, RECOVERY_ERROR_MINUTES),
      ...maintainabilityInputs(ROBOT_ID, RECOVERY_NORMAL_MINUTES),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const { evaluations, notifications } = context.container.repositories;
    expect((await evaluations.getLastStatusChange(FACILITY_ID, 'maintainability'))?.status).toBe(
      'ERROR',
    );
    expect((await evaluations.getLastStatusChange(ROBOT_ID, 'maintainability'))?.status).toBe(
      'NORMAL',
    );
    const items = (await notifications.list(USER, {}, { limit: 100 })).items.map(
      (entry) => entry.notification,
    );
    const maintainability = items.filter((item) => item.viewpointId === 'maintainability');
    // 通知は、悪い設備（ロボット B）の 1 件だけ。ハウスの通知は出さない（同じ事象の二重の通知をなくす）
    expect(maintainability.map((item) => item.equipmentId)).toEqual([ROBOT_B_ID]);
    expect(maintainability[0]?.message).toContain(`メンテナンス性（${ROBOT_B_NAME}）`);
  });
});

describe('通知の単位は、設備（D-19 の論点 3）', () => {
  async function notificationItems(context: Context) {
    const { items } = await context.container.repositories.notifications.list(
      USER,
      {},
      { limit: 100 },
    );
    return items.map((entry) => entry.notification);
  }

  it('複数台で、ロボット B だけが異常のとき、通知はロボット B の 1 件。本文に、設備名と観点名が、1 回ずつ入る', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...maintainabilityInputs(ROBOT_B_ID, RECOVERY_ERROR_MINUTES),
      ...maintainabilityInputs(ROBOT_ID, RECOVERY_NORMAL_MINUTES),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const items = (await notificationItems(context)).filter(
      (item) => item.viewpointId === 'maintainability',
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ equipmentId: ROBOT_B_ID, status: 'ERROR' });
    expect(items[0]?.message).toContain(`【異常】メンテナンス性（${ROBOT_B_NAME}）［期間の評価］:`);
    // ハウスの集約の診断メッセージ（先頭に「（設備名）」が付く）は、通知に使わない
    expect(items[0]?.message).not.toContain(`: （${ROBOT_B_NAME}）`);
  });

  it('複数のセンサーで、センサー B だけが 40℃（異常）のとき、環境適応性の通知は、センサー B の「現在」と「期間の評価」の 1 件ずつ（ハウスの通知は出ない。ADR-0033）', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      temperature(SENSOR_B_ID, 40, 30),
      temperature(SENSOR_ID, 22, 29),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const items = (await notificationItems(context)).filter(
      (item) => item.viewpointId === 'environmentalAdaptability',
    );
    expect(items.map((item) => [item.equipmentId, item.horizon]).sort()).toEqual([
      [SENSOR_B_ID, 'LONG'],
      [SENSOR_B_ID, 'SHORT'],
    ]);
    expect(items[0]?.message).toContain(`環境適応性（${SENSOR_B_NAME}）`);
  });

  it('基本構成（1:1:1）で、センサーが異常のとき、環境適応性の通知は、センサーの「現在」と「期間の評価」の 1 件ずつ（ハウスの通知は出ない。ADR-0033）', async () => {
    const context = await createTestContext();
    for (const equipment of equipmentSet()) {
      await context.container.repositories.equipment.save(equipment);
    }
    await context.container.repositories.observations.saveMany([temperature(SENSOR_ID, 45, 30)]);

    await context.container.evaluationService.evaluateAll('DEV');

    const items = (await notificationItems(context)).filter(
      (item) => item.viewpointId === 'environmentalAdaptability',
    );
    expect(items.map((item) => [item.equipmentId, item.horizon]).sort()).toEqual([
      [SENSOR_ID, 'LONG'],
      [SENSOR_ID, 'SHORT'],
    ]);
  });

  it('運用面の観点（データ活用度合い・満足度）は、ハウスの結果そのものを通知する', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany(
      SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId) =>
        observation({
          equipmentId: FACILITY_ID,
          itemKey: satisfactionItemKey(viewpointId),
          value: 1,
          observedAt: minutesBefore(60),
          source: 'MANUAL',
        }),
      ),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    const items = await notificationItems(context);
    const satisfaction = items.filter((item) => item.viewpointId === 'satisfaction');
    expect(satisfaction).toHaveLength(1);
    expect(satisfaction[0]).toMatchObject({ equipmentId: FACILITY_ID, status: 'ERROR' });
    // ロボットのデータがなく取得の割合が低いため、データ活用度合い（ハウス単位）も通知される
    const utilization = items.filter((item) => item.viewpointId === 'dataUtilization');
    expect(utilization.map((item) => item.equipmentId)).toEqual([FACILITY_ID]);
  });

  it('通知しないハウスの変化も、状態の変化の履歴と連携キューには、ハウスの分を積む', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([temperature(SENSOR_B_ID, 40, 30)]);

    await context.container.evaluationService.evaluateAll('DEV');

    const { evaluations, federation } = context.container.repositories;
    const houseHistory = await evaluations.listStatusChanges(
      FACILITY_ID,
      'environmentalAdaptability',
    );
    expect(houseHistory.map((entry) => entry.status)).toEqual(['ERROR']);
    const queued = await federation.listDue(new Date(TEST_NOW.getTime() + HOUR_MS), 1000);
    expect(
      queued.find((item) => item.targetRef === `${FACILITY_ID}#environmentalAdaptability`)?.payload,
    ).toMatchObject({ status: 'ERROR' });
    expect(
      queued.find((item) => item.targetRef === `${SENSOR_B_ID}#environmentalAdaptability`)?.payload,
    ).toMatchObject({ status: 'ERROR' });
  });

  it('D-38 の抑制は、設備ごとに動く: 短い行き来（正常が 15 分未満）は通知せず、正常が 15 分以上続いたあとの悪化は、ロボット B の 2 件目の通知になる', async () => {
    const context = await setupMultiple();
    // 故障回数・復旧時間（手動入力）を、先に入れておく（復旧時間は、同じ日時の値を上書きして、正常と異常を切り替える）
    await context.container.repositories.observations.saveMany(
      maintainabilityInputs(ROBOT_B_ID, RECOVERY_NORMAL_MINUTES),
    );
    const evaluateAfter = async (minutes: number, recoveryMinutes: number) => {
      context.clock.advance(minutes * MINUTE_MS);
      await context.container.repositories.observations.saveMany([
        observation({
          equipmentId: ROBOT_B_ID,
          itemKey: 'recoveryMinutes',
          value: recoveryMinutes,
          source: 'MANUAL',
          observedAt: minutesBefore(120),
        }),
      ]);
      await context.container.evaluationService.evaluateAll('DEV');
    };
    const maintainabilityNotifications = async (equipmentId: typeof ROBOT_ID) =>
      (await notificationItems(context)).filter(
        (item) => item.viewpointId === 'maintainability' && item.equipmentId === equipmentId,
      );

    await evaluateAfter(0, RECOVERY_ERROR_MINUTES);
    await evaluateAfter(5, RECOVERY_NORMAL_MINUTES);
    await evaluateAfter(5, RECOVERY_ERROR_MINUTES);
    // 正常は 5 分だけ続いた（短い行き来）。同じ出来事として、通知しない
    expect(await maintainabilityNotifications(ROBOT_B_ID)).toHaveLength(1);

    await evaluateAfter(5, RECOVERY_NORMAL_MINUTES);
    await evaluateAfter(20, RECOVERY_ERROR_MINUTES);
    // 正常が 20 分続いたあとの悪化は、新しい出来事
    expect(await maintainabilityNotifications(ROBOT_B_ID)).toHaveLength(2);
    expect(await maintainabilityNotifications(FACILITY_ID)).toHaveLength(0);
  });
});

describe('ハウスの結果の悪い設備の名前', () => {
  it('複数のロボットのうち悪いロボットの名前を、ハウスの結果に持たせ、ダッシュボードの応答（API）で、「現在」にも返す。ロボット自身の結果には持たせない', async () => {
    const context = await setupMultiple();
    await context.container.repositories.observations.saveMany([
      ...harvestSpeedInputs(ROBOT_B_ID, 'FALLEN', 61),
      ...harvestSpeedInputs(ROBOT_ID, 'RUNNING', 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await latest(context, FACILITY_ID, 'harvestSpeed'))?.worstEquipmentName).toBe(
      ROBOT_B_NAME,
    );
    // 設備自身の結果は、項目を持たない（省略は null として扱う）
    expect(
      (await latest(context, ROBOT_B_ID, 'harvestSpeed'))?.worstEquipmentName ?? null,
    ).toBeNull();
    const response = await context.request(
      `/dashboard?equipmentId=${FACILITY_ID}&horizon=LONG&periodDays=7`,
    );
    const body = DashboardResponseSchema.parse(await response.json());
    const card = body.viewpoints.find((item) => item.viewpointId === 'harvestSpeed');
    expect(card?.current?.worstEquipmentName).toBe(ROBOT_B_NAME);
  });

  it('すべてのロボットがデータなしで「不明」なら、設備名を持たせない（null）', async () => {
    const context = await setupMultiple();

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await latest(context, FACILITY_ID, 'harvestSpeed'))?.worstEquipmentName).toBeNull();
  });
});

describe('データ連携率のスロットは、設備ごとの基準', () => {
  it('データ連携率のスロットは、設備ごとの「古い」の基準。評価・詳細・推移の全データ数が一致する', async () => {
    // 取得間隔: ロボット A は既定（1 分 → 基準 3 分）、ロボット B は 15 分（45 分）、センサー A は既定（5 分 → 15 分）、センサー B は 60 分（180 分）
    const context = await createTestContext();
    const [facility, robot, sensor] = equipmentSet();
    if (facility === undefined || robot === undefined || sensor === undefined) {
      throw new Error('テストの前提が成り立っていません');
    }
    const equipments: Equipment[] = [
      facility,
      robot,
      sensor,
      { ...robot, equipmentId: ROBOT_B_ID, name: ROBOT_B_NAME, intervalMinutes: 15 },
      { ...sensor, equipmentId: SENSOR_B_ID, name: SENSOR_B_NAME, intervalMinutes: 60 },
    ];
    for (const equipment of equipments) {
      await context.container.repositories.equipment.save({
        ...equipment,
        createdAt: minutesBefore(240),
      });
    }
    // 設備の登録は 240 分前（数え始め）。期間 240 分: 3 分 → 80 個、45 分 → 6 個、15 分 → 16 個、180 分 → 2 個。手動入力は 1 個
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: ROBOT_ID,
        itemKey: 'harvestCount',
        value: 1,
        observedAt: minutesBefore(60),
      }),
      observation({
        equipmentId: ROBOT_ID,
        itemKey: 'harvestCount',
        value: 1,
        observedAt: minutesBefore(30),
      }),
      observation({
        equipmentId: ROBOT_B_ID,
        itemKey: 'harvestCount',
        value: 1,
        observedAt: minutesBefore(50),
      }),
      temperature(SENSOR_ID, 22, 40),
      temperature(SENSOR_B_ID, 22, 20),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const expected = 80 + 6 + 16 + 2 + 1;
    const house = await latest(context, FACILITY_ID, 'dataUtilization', 'LONG');
    expect(house?.metrics).toMatchObject({
      robotDataCount: 2 + 1,
      sensorDataCount: 1 + 1,
      totalDataCount: expected,
    });
    const detail = (await (
      await context.request(
        `/viewpoints/dataUtilization?equipmentId=${FACILITY_ID}&horizon=LONG&periodDays=7`,
      )
    ).json()) as { metrics: { metricId: string; value: number | null }[] };
    expect(detail.metrics.find((metric) => metric.metricId === 'totalDataCount')?.value).toBe(
      expected,
    );
    const series = (await (
      await context.request(
        `/viewpoints/dataUtilization/series?equipmentId=${FACILITY_ID}&horizon=LONG&periodDays=7`,
      )
    ).json()) as { metrics: { metricId: string; average: number | null }[] };
    expect(series.metrics.find((metric) => metric.metricId === 'totalDataCount')?.average).toBe(
      expected,
    );
  });

  it('自動取り込みを無効にした設備は、全データ数に数えない（有効な設備だけを合算する）', async () => {
    const context = await createTestContext();
    const [facility, robot, sensor] = equipmentSet();
    if (facility === undefined || robot === undefined || sensor === undefined) {
      throw new Error('テストの前提が成り立っていません');
    }
    const robotB: Equipment = {
      ...robot,
      equipmentId: ROBOT_B_ID,
      name: ROBOT_B_NAME,
      autoIngestEnabled: false,
    };
    for (const equipment of [facility, robot, sensor, robotB]) {
      await context.container.repositories.equipment.save({
        ...equipment,
        createdAt: minutesBefore(60),
      });
    }
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: ROBOT_ID,
        itemKey: 'harvestCount',
        value: 1,
        observedAt: minutesBefore(60),
      }),
      temperature(SENSOR_ID, 22, 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    // 登録は 60 分前。期間 60 分: 有効なロボット（3 分）20 個 + センサー（15 分）4 個 + 手動 1 個。無効のロボット B は、数えない
    const house = await latest(context, FACILITY_ID, 'dataUtilization', 'LONG');
    expect(house?.metrics).toMatchObject({ totalDataCount: 20 + 4 + 1 });
  });

  it('配下の設備がすべて無効のハウスは、全データ数が手動入力の分だけ', async () => {
    const context = await createTestContext();
    const [facility, robot, sensor] = equipmentSet();
    if (facility === undefined || robot === undefined || sensor === undefined) {
      throw new Error('テストの前提が成り立っていません');
    }
    for (const equipment of [
      facility,
      { ...robot, autoIngestEnabled: false },
      { ...sensor, autoIngestEnabled: false },
    ]) {
      await context.container.repositories.equipment.save({
        ...equipment,
        createdAt: minutesBefore(60),
      });
    }
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: ROBOT_ID,
        itemKey: 'failureCount',
        value: 0,
        source: 'MANUAL',
        observedAt: minutesBefore(60),
      }),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await latest(context, FACILITY_ID, 'dataUtilization', 'LONG');
    expect(house?.metrics).toMatchObject({
      robotDataCount: 0,
      sensorDataCount: 0,
      manualDataCount: 1,
      totalDataCount: 1,
    });
  });
});

describe('データ連携率は、登録からの期間を数える（観測値が 1 件もなくても）', () => {
  async function setupRegistered(registeredMinutesBefore: number) {
    const context = await createTestContext();
    for (const equipment of equipmentSet(minutesBefore(registeredMinutesBefore))) {
      await context.container.repositories.equipment.save(equipment);
    }
    return context;
  }

  it('観測値が 1 件もなくても、登録から基準の長さが経っていれば、取得数 0 で算出する。評価・詳細・推移の全データ数が一致する', async () => {
    // 登録は 60 分前。ロボット（3 分）20 個 + センサー（15 分）4 個 + 手動入力 1 個
    const context = await setupRegistered(60);

    await context.container.evaluationService.evaluateAll('DEV');

    const expected = 20 + 4 + 1;
    const house = await latest(context, FACILITY_ID, 'dataUtilization', 'LONG');
    expect(house?.status).toBe('ERROR');
    expect(house?.metrics).toMatchObject({
      robotDataCount: 0,
      sensorDataCount: 0,
      totalDataCount: expected,
    });
    const detail = (await (
      await context.request(
        `/viewpoints/dataUtilization?equipmentId=${FACILITY_ID}&horizon=LONG&periodDays=7`,
      )
    ).json()) as { metrics: { metricId: string; value: number | null }[] };
    expect(detail.metrics.find((metric) => metric.metricId === 'totalDataCount')?.value).toBe(
      expected,
    );
    const series = (await (
      await context.request(
        `/viewpoints/dataUtilization/series?equipmentId=${FACILITY_ID}&horizon=LONG&periodDays=7`,
      )
    ).json()) as { metrics: { metricId: string; average: number | null }[] };
    expect(series.metrics.find((metric) => metric.metricId === 'totalDataCount')?.average).toBe(
      expected,
    );
  });

  it('登録から基準の長さが経っていなければ、観測値がなくても、不明のまま（登録直後の誤通知を避ける）', async () => {
    const context = await setupRegistered(2);

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await latest(context, FACILITY_ID, 'dataUtilization', 'LONG');
    expect(house?.status).toBe('UNKNOWN');
    expect(house?.metrics.totalDataCount ?? null).toBeNull();
  });
});

describe('同じ悪さの設備は、作成日時が早い設備を採る（ID の昇順や、一覧の順ではない）', () => {
  const EARLY_ID = toEquipmentId('SENSOR-Z-EARLY');
  const LATE_ID = toEquipmentId('SENSOR-A-LATE');
  const EARLY_NAME = 'テストセンサー先に登録';
  const LATE_NAME = 'テストセンサー後に登録';

  /** ID の昇順（A が先）と、作成日時順（Z が先）を食い違わせる。登録も、作成日時の遅い設備が先。 */
  async function setupTie() {
    const context = await createTestContext();
    const [facility, , sensor] = equipmentSet();
    if (facility === undefined || sensor === undefined) {
      throw new Error('テストの前提が成り立っていません');
    }
    const repository = context.container.repositories.equipment;
    await repository.save(facility);
    await repository.save({
      ...sensor,
      equipmentId: LATE_ID,
      name: LATE_NAME,
      externalId: 'SENSOR-SAMPLE-LATE',
      createdAt: '2026-09-02T00:00:00.000Z',
    });
    await repository.save({
      ...sensor,
      equipmentId: EARLY_ID,
      name: EARLY_NAME,
      externalId: 'SENSOR-SAMPLE-EARLY',
      createdAt: '2026-09-01T00:00:00.000Z',
    });
    return context;
  }

  it('どちらも「注意」（30℃・31℃）のとき、ハウスの結果は、作成日時が早いセンサーの値と名前', async () => {
    const context = await setupTie();
    await context.container.repositories.observations.saveMany([
      temperature(LATE_ID, 31, 60),
      temperature(EARLY_ID, 30, 61),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await latest(context, FACILITY_ID, 'environmentalAdaptability');
    expect(house).toMatchObject({
      status: 'CAUTION',
      metrics: { temperatureCelsius: 30 },
      worstEquipmentName: EARLY_NAME,
    });
    expect(house?.diagnosticMessage).toContain(`（${EARLY_NAME}）`);
  });

  it('作成日時が同じなら、ID の昇順で先頭のセンサー', async () => {
    const context = await createTestContext();
    const [facility, , sensor] = equipmentSet();
    if (facility === undefined || sensor === undefined) {
      throw new Error('テストの前提が成り立っていません');
    }
    const repository = context.container.repositories.equipment;
    await repository.save(facility);
    await repository.save({ ...sensor, equipmentId: EARLY_ID, name: EARLY_NAME });
    await repository.save({ ...sensor, equipmentId: LATE_ID, name: LATE_NAME });
    await context.container.repositories.observations.saveMany([
      temperature(EARLY_ID, 30, 61),
      temperature(LATE_ID, 31, 60),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    const house = await latest(context, FACILITY_ID, 'environmentalAdaptability');
    expect(house?.worstEquipmentName).toBe(LATE_NAME);
  });
});
