/**
 * 「現在」（短期の評価）の基準の結合テスト（ADR-0028 の D-1）。
 * - 「現在」を持つのは、重点 2 観点（収穫速度・環境適応性）だけ。収穫精度・操作性・メンテナンス性・安全性の、以前の保存済みの短期の結果は、
 *   削除せず、読む側で除外する（ハウスの集約・状態の変化の判定。通知に影響しない）
 * - 最新の値の古さの上限は、その設備の「データが古い」の基準（取得間隔 × 設定の倍数、最低 3 分）。計測日時から数える
 * - 古さの上限を超えた値も、本日（JST の 0 時から）の記録なら、使って判定する。古いことは、`basisStale` で結果に残す
 * - 自動取り込みの対象でない設備（手動入力だけ）・ハウス自身の観測値は、24 時間の窓
 */

import { describe, expect, it } from 'vitest';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { EvaluationResult } from '@smart-farm/shared/schemas/evaluation';
import {
  equipmentSet,
  FACILITY_ID,
  observation,
  ROBOT_ID,
  SENSOR_ID,
} from '../support/builders.ts';
import {
  createTestContext,
  TEST_NOW,
  withEquipment,
  withSourceFilePaths,
  type TestContext,
} from '../support/test-context.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

const minutesBefore = (minutes: number): string =>
  new Date(TEST_NOW.getTime() - minutes * MINUTE_MS).toISOString();

/** 以前の評価が保存した、短期の結果（「現在」を持たなくなった観点の分。収穫精度・操作性・メンテナンス性・安全性）。 */
function leftoverShortResult(
  equipmentId: EquipmentId,
  viewpointId: ViewpointId,
  status: EvaluationResult['status'],
): EvaluationResult {
  return {
    equipmentId,
    viewpointId,
    horizon: 'SHORT',
    periodDays: null,
    status,
    metrics: {},
    indicatorStatuses: {},
    statusDetail: null,
    diagnosticMessage: `以前の短期の結果（${viewpointId}）`,
    recommendedAction: '以前の短期の結果',
    criteriaVersion: 'DEFAULT',
    isCustomCriteria: false,
    evaluatedFrom: new Date(TEST_NOW.getTime() - 24 * HOUR_MS).toISOString(),
    evaluatedTo: minutesBefore(1),
    evaluatedAt: minutesBefore(1),
  };
}

async function latestShort(
  context: TestContext,
  equipmentId: EquipmentId,
  viewpointId: ViewpointId,
) {
  return context.container.repositories.evaluations.getLatest(
    equipmentId,
    viewpointId,
    'SHORT',
    null,
  );
}

/** 収穫速度の入力（同じ記録の収穫稼働時間・走行停止時間・収穫数と、ステータスコード）。 */
function harvestSpeedInputs(observedAt: string, source: 'AUTO_IMPORT' | 'MANUAL' = 'AUTO_IMPORT') {
  return [
    observation({ itemKey: 'harvestOperatingHours', value: 10, observedAt, source }),
    observation({ itemKey: 'travelStoppedHours', value: 0.4, observedAt, source }),
    observation({ itemKey: 'harvestCount', value: 1000, observedAt, source }),
    observation({ itemKey: 'statusCode', value: 'RUNNING', observedAt, source }),
  ];
}

const LEFTOVER_VIEWPOINTS = [
  'harvestAccuracy',
  'operability',
  'maintainability',
  'safety',
] as const;

describe('「現在」を持たない観点（収穫精度・操作性・メンテナンス性・安全性）の、保存済みの短期の結果は、読む側で除外する', () => {
  async function setupWithLeftovers() {
    const context = await withEquipment();
    await context.container.evaluationService.evaluateAll('DEV');
    for (const viewpointId of LEFTOVER_VIEWPOINTS) {
      await context.container.repositories.evaluations.saveLatest(
        leftoverShortResult(ROBOT_ID, viewpointId, 'ERROR'),
      );
    }
    return context;
  }

  it('評価（すべての設備）は、「現在」を持たない観点の短期の結果を、作らない', async () => {
    const context = await withEquipment();

    await context.container.evaluationService.evaluateAll('DEV');

    for (const viewpointId of LEFTOVER_VIEWPOINTS) {
      expect(await latestShort(context, ROBOT_ID, viewpointId)).toBeUndefined();
      expect(await latestShort(context, FACILITY_ID, viewpointId)).toBeUndefined();
    }
    expect(await latestShort(context, ROBOT_ID, 'harvestSpeed')).toBeDefined();
  });

  it('ハウスの評価は、配下の設備の残った短期の結果を、集約しない（ハウスに、短期の結果ができない）', async () => {
    const context = await setupWithLeftovers();

    await context.container.evaluationService.evaluateAffected('DEV', [FACILITY_ID]);

    for (const viewpointId of LEFTOVER_VIEWPOINTS) {
      expect(await latestShort(context, FACILITY_ID, viewpointId)).toBeUndefined();
      expect(
        await context.container.repositories.evaluations.getLatest(
          FACILITY_ID,
          viewpointId,
          'LONG',
          7,
        ),
      ).toBeDefined();
    }
  });

  it('残った短期の結果が「異常」でも、状態の変化（通知・連携の基準）は、期間の評価だけで決まる', async () => {
    const context = await setupWithLeftovers();

    await context.container.evaluationService.evaluateAffected('DEV', [FACILITY_ID]);

    for (const viewpointId of LEFTOVER_VIEWPOINTS) {
      const history = await context.container.repositories.evaluations.listStatusChanges(
        FACILITY_ID,
        viewpointId,
      );
      expect(history.some((change) => change.status === 'ERROR')).toBe(false);
    }
  });

  it('残った短期の結果が「異常」でも、通知は作らない（設備の評価も、期間の評価だけで判定する）', async () => {
    const context = await setupWithLeftovers();

    await context.container.evaluationService.evaluateAll('SCHEDULED');

    const robotHistory = await Promise.all(
      LEFTOVER_VIEWPOINTS.map((viewpointId) =>
        context.container.repositories.evaluations.listStatusChanges(ROBOT_ID, viewpointId),
      ),
    );
    expect(robotHistory.flat().some((change) => change.status === 'ERROR')).toBe(false);
  });

  it('「現在」だけの評価（手動入力の保存の直後）も、残った短期の結果を、ハウスに集約しない。重点 2 観点の短期だけを作る', async () => {
    const context = await setupWithLeftovers();

    await context.container.evaluationService.evaluateCurrent('MANUAL_ENTRY', [ROBOT_ID]);

    for (const viewpointId of LEFTOVER_VIEWPOINTS) {
      expect(await latestShort(context, FACILITY_ID, viewpointId)).toBeUndefined();
    }
    const robotShortViewpoints = (
      await context.container.repositories.evaluations.listLatest(ROBOT_ID)
    )
      .filter(
        (result) =>
          result.horizon === 'SHORT' &&
          !LEFTOVER_VIEWPOINTS.some((id) => id === result.viewpointId),
      )
      .map((result) => result.viewpointId)
      .sort();
    expect(robotShortViewpoints).toEqual(['harvestSpeed']);
    // 設備の評価の結果にも、残った短期の結果を含めない（「現在」の評価は、重点 2 観点だけ）
    const house = await context.container.repositories.evaluations.listLatest(FACILITY_ID);
    expect(
      house
        .filter((result) => result.horizon === 'SHORT')
        .map((result) => result.viewpointId)
        .sort(),
    ).toEqual(['environmentalAdaptability', 'harvestSpeed']);
  });

  it('設備の削除（deleteByEquipment）は、残った短期の結果も、消す（残った結果で、失敗しない）', async () => {
    const context = await setupWithLeftovers();

    await context.container.repositories.evaluations.deleteByEquipment(ROBOT_ID);

    for (const viewpointId of LEFTOVER_VIEWPOINTS) {
      expect(await latestShort(context, ROBOT_ID, viewpointId)).toBeUndefined();
    }
    expect(await context.container.repositories.evaluations.listLatest(ROBOT_ID)).toEqual([]);
  });
});

describe('最新の値の古さの上限（その設備の「データが古い」の基準。計測日時から数える）', () => {
  async function setupAutoTargets(env?: Record<string, string>) {
    const context = await withEquipment(env === undefined ? {} : { env });
    await withSourceFilePaths(context);
    return context;
  }

  it('ロボット（既定 1 分間隔 × 3 = 3 分）: 上限の内の最新の累積値・ステータスコードで、収穫速度を評価する', async () => {
    const context = await setupAutoTargets();
    await context.container.repositories.observations.saveMany(
      harvestSpeedInputs(minutesBefore(2)),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    const result = await latestShort(context, ROBOT_ID, 'harvestSpeed');
    expect(result?.status).toBe('NORMAL');
    expect(result?.metrics).toMatchObject({ averageSecondsPerFruit: 36 });
    expect(result?.unknownReason ?? null).toBeNull();
    // 使った記録の計測日時を、結果に残す（画面が、取得時刻を示す）
    expect(result?.basisObservedAt).toBe(minutesBefore(2));
    // 上限の内: 古いデータではない
    expect(result?.basisStale).toBe(false);
  });

  it('ロボット: 上限（3 分）を超えた値も、本日の記録なら、使って判定する。保存した結果に、古いデータとして残る', async () => {
    const context = await setupAutoTargets();
    await context.container.repositories.observations.saveMany(
      harvestSpeedInputs(minutesBefore(4)),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    const result = await latestShort(context, ROBOT_ID, 'harvestSpeed');
    expect(result).toMatchObject({ status: 'NORMAL', basisStale: true });
    expect(result?.unknownReason ?? null).toBeNull();
    expect(result?.metrics).toMatchObject({ averageSecondsPerFruit: 36 });
    expect(result?.indicatorStatuses).not.toEqual({});
    expect(result?.basisObservedAt).toBe(minutesBefore(4));
    // 期間の評価（長期）は、古いデータの項目を持たない
    const long = await context.container.repositories.evaluations.getLatest(
      ROBOT_ID,
      'harvestSpeed',
      'LONG',
      7,
    );
    expect(long?.status).not.toBe('UNKNOWN');
    expect(long?.basisStale).toBeUndefined();
  });

  it('ハウスの「現在」は、配下のロボットの結果から求める。古いロボットの判定も、古いデータとして引き継ぐ', async () => {
    const context = await setupAutoTargets();
    await context.container.repositories.observations.saveMany(
      harvestSpeedInputs(minutesBefore(4)),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    expect(await latestShort(context, FACILITY_ID, 'harvestSpeed')).toMatchObject({
      status: 'NORMAL',
      basisStale: true,
      metrics: { averageSecondsPerFruit: 36 },
      basisObservedAt: minutesBefore(4),
    });
  });

  it('上限を超えた値が異常な値なら、「現在」も異常と判定する（古いデータ）。期間の評価も、異常のまま', async () => {
    const context = await setupAutoTargets();
    await context.container.repositories.observations.saveMany([
      observation({ itemKey: 'harvestOperatingHours', value: 10, observedAt: minutesBefore(30) }),
      observation({ itemKey: 'travelStoppedHours', value: 8, observedAt: minutesBefore(30) }),
      observation({ itemKey: 'harvestCount', value: 1000, observedAt: minutesBefore(30) }),
      observation({ itemKey: 'statusCode', value: 'FALLEN', observedAt: minutesBefore(30) }),
    ]);

    await context.container.evaluationService.evaluateAll('SCHEDULED');

    const short = await latestShort(context, ROBOT_ID, 'harvestSpeed');
    expect(short).toMatchObject({ status: 'ERROR', basisStale: true });
    expect(short?.metrics).toMatchObject({ travelStoppedRatePercent: 80 });
    expect(
      (
        await context.container.repositories.evaluations.getLatest(
          ROBOT_ID,
          'harvestSpeed',
          'LONG',
          7,
        )
      )?.status,
    ).toBe('ERROR');
  });

  it('本日の記録がない（昨日の記録だけ）なら、「不明」。値は null、取得時刻も null。古いデータではない', async () => {
    const context = await setupAutoTargets();
    // 昨日 23:00（日本時間）。本日の 0 時より前
    await context.container.repositories.observations.saveMany(
      harvestSpeedInputs(minutesBefore(13 * 60)),
    );

    await context.container.evaluationService.evaluateAll('DEV');

    const result = await latestShort(context, ROBOT_ID, 'harvestSpeed');
    expect(result).toMatchObject({ status: 'UNKNOWN', unknownReason: 'DATA_SHORTAGE' });
    expect(result?.metrics).toMatchObject({
      averageSecondsPerFruit: null,
      travelStoppedRatePercent: null,
    });
    expect(result?.basisObservedAt ?? null).toBeNull();
    expect(result?.basisStale).toBe(false);
  });

  it('環境センサー（既定 5 分間隔 × 3 = 15 分）: 15 分以内の最新の値は、古くない。15 分を超えた値は、古いデータ（どちらも判定する）', async () => {
    const fresh = await setupAutoTargets();
    await fresh.container.repositories.observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        observedAt: minutesBefore(14),
      }),
    ]);
    const stale = await setupAutoTargets();
    await stale.container.repositories.observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        observedAt: minutesBefore(16),
      }),
    ]);

    await fresh.container.evaluationService.evaluateAll('DEV');
    await stale.container.evaluationService.evaluateAll('DEV');

    expect(await latestShort(fresh, SENSOR_ID, 'environmentalAdaptability')).toMatchObject({
      status: 'NORMAL',
      basisStale: false,
    });
    expect(await latestShort(stale, SENSOR_ID, 'environmentalAdaptability')).toMatchObject({
      status: 'NORMAL',
      basisStale: true,
    });
  });

  it('設定の倍数（STALE_AFTER_INTERVALS）に従う。倍数を 10 にすると、センサーの上限は 50 分（40 分は古くない・51 分は古い）', async () => {
    const within = await setupAutoTargets({ STALE_AFTER_INTERVALS: '10' });
    await within.container.repositories.observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        observedAt: minutesBefore(40),
      }),
    ]);
    const over = await setupAutoTargets({ STALE_AFTER_INTERVALS: '10' });
    await over.container.repositories.observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        observedAt: minutesBefore(51),
      }),
    ]);

    await within.container.evaluationService.evaluateAll('DEV');
    await over.container.evaluationService.evaluateAll('DEV');

    expect(await latestShort(within, SENSOR_ID, 'environmentalAdaptability')).toMatchObject({
      status: 'NORMAL',
      basisStale: false,
    });
    expect(await latestShort(over, SENSOR_ID, 'environmentalAdaptability')).toMatchObject({
      status: 'NORMAL',
      basisStale: true,
    });
  });

  it('設備ごとの取得間隔に従う。センサーを 15 分間隔にすると、上限は 45 分', async () => {
    const context = await setupAutoTargets();
    const sensor = (await context.container.repositories.equipment.list()).find(
      (equipment) => equipment.equipmentId === SENSOR_ID,
    );
    if (sensor === undefined) {
      throw new Error('テストの前提: センサーがあります');
    }
    await context.container.repositories.equipment.save({ ...sensor, intervalMinutes: 15 });
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        observedAt: minutesBefore(44),
      }),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    // 44 分前は、上限（45 分）の内: 古くない
    expect(await latestShort(context, SENSOR_ID, 'environmentalAdaptability')).toMatchObject({
      status: 'NORMAL',
      basisStale: false,
    });
  });

  it('手動入力だけの設備（取得先がない）は、24 時間の窓の中の最新の値を使う。古いデータにはならない', async () => {
    const context = await withEquipment();
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        source: 'MANUAL',
        observedAt: minutesBefore(5 * 60),
      }),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect(await latestShort(context, SENSOR_ID, 'environmentalAdaptability')).toMatchObject({
      status: 'NORMAL',
      basisStale: false,
    });
  });

  it('設備の自動取り込みが無効なら、取得先があっても、手動入力だけの運用と同じ（24 時間の窓）', async () => {
    const context = await setupAutoTargets();
    const equipment = context.container.repositories.equipment;
    for (const item of await equipment.list()) {
      if (item.equipmentType !== 'FACILITY') {
        await equipment.save({ ...item, autoIngestEnabled: false });
      }
    }
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        observedAt: minutesBefore(5 * 60),
      }),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await latestShort(context, SENSOR_ID, 'environmentalAdaptability'))?.status).toBe(
      'NORMAL',
    );
  });

  it('配下に設備がなく、ハウス自身の観測値で評価するときは、24 時間の窓（上限を設けない）', async () => {
    const context = await createTestContext();
    const facility = equipmentSet().find((equipment) => equipment.equipmentId === FACILITY_ID);
    if (facility === undefined) {
      throw new Error('テストの前提: ハウスがあります');
    }
    await context.container.repositories.equipment.save(facility);
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId: FACILITY_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        source: 'MANUAL',
        observedAt: minutesBefore(5 * 60),
      }),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await latestShort(context, FACILITY_ID, 'environmentalAdaptability'))?.status).toBe(
      'NORMAL',
    );
  });
});
