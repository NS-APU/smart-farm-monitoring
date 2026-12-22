/**
 * 観点の詳細（UC-02・UC-04・UC-21。SC-03・SC-04）、推移（UC-03）、観測値の一覧（元データ。FR-6.4）の結合テスト。
 * Hono アプリ（app.request）から、評価の結果を読む。値は同値分割（正常・注意・異常・不明）と、境界値で選ぶ。
 */

import { describe, expect, it } from 'vitest';
import { satisfactionItemKey } from '../../src/shared/constants/items.ts';
import { SATISFACTION_TARGET_VIEWPOINT_IDS } from '../../src/shared/constants/viewpoints.ts';
import { ErrorResponseSchema } from '../../src/shared/schemas/api.ts';
import {
  DashboardResponseSchema,
  SeriesResponseSchema,
  ViewpointDetailResponseSchema,
} from '../../src/shared/schemas/evaluation.ts';
import { ObservationListResponseSchema } from '../../src/shared/schemas/observation.ts';
import { toEquipmentId, toUserId, type UserId } from '../../src/shared/schemas/common.ts';
import { getDefaultCriteria } from '../../src/shared/constants/default-criteria.ts';
import { CUSTOM_CRITERIA_NOTE } from '../../src/backend/domain/evaluation/messages.ts';
import {
  equipmentSet,
  FACILITY_ID,
  must,
  observation,
  ROBOT_ID,
  SENSOR_ID,
  type ObservationOverrides,
} from '../support/builders.ts';
import { createTestContext, TEST_NOW } from '../support/test-context.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

async function setup() {
  const context = await createTestContext();
  for (const equipment of equipmentSet()) {
    await context.container.repositories.equipment.save(equipment);
  }
  return context;
}

type Context = Awaited<ReturnType<typeof setup>>;

function hoursAgo(hours: number): string {
  return new Date(TEST_NOW.getTime() - hours * HOUR_MS).toISOString();
}

async function seed(context: Context, rows: readonly ObservationOverrides[]): Promise<void> {
  await context.container.repositories.observations.saveMany(rows.map(observation));
  await context.container.evaluationService.evaluateAll('DEV');
}

/** 環境センサーの4指標（正常な値）。温度のみ、引数で変える。 */
function environment(temperature: number, observedAt = hoursAgo(1)): ObservationOverrides[] {
  return [
    { equipmentId: SENSOR_ID, itemKey: 'temperatureCelsius', value: temperature, observedAt },
    { equipmentId: SENSOR_ID, itemKey: 'humidityPercent', value: 60, observedAt },
    { equipmentId: SENSOR_ID, itemKey: 'illuminanceLux', value: 30_000, observedAt },
    { equipmentId: SENSOR_ID, itemKey: 'co2Ppm', value: 900, observedAt },
  ];
}

async function get(context: Context, path: string) {
  const response = await context.request(path);
  return { status: response.status, body: await response.json() };
}

async function detailOf(context: Context, query = '', viewpointId = 'environmentalAdaptability') {
  const { status, body } = await get(context, `/viewpoints/${viewpointId}?${query}`);
  expect(status).toBe(200);
  return ViewpointDetailResponseSchema.parse(body);
}

async function seriesOf(context: Context, query = '', viewpointId = 'environmentalAdaptability') {
  const { status, body } = await get(context, `/viewpoints/${viewpointId}/series?${query}`);
  expect(status).toBe(200);
  return SeriesResponseSchema.parse(body);
}

async function errorCodeOf(context: Context, path: string): Promise<string> {
  const response = await context.request(path);
  return ErrorResponseSchema.parse(await response.json()).error.code;
}

describe('観点の詳細（UC-02。GET /viewpoints/{id}）', () => {
  it('診断結果・根拠のメトリクスと指標ごとの判定・判断基準・短期と長期の判定の対象期間を、スキーマに合う形で返す', async () => {
    const context = await setup();
    await seed(context, environment(20));

    const detail = await detailOf(context);

    expect(detail).toMatchObject({
      equipmentId: FACILITY_ID,
      viewpointId: 'environmentalAdaptability',
      name: '環境適応性',
      horizon: 'LONG',
      periodDays: 30,
      horizonUsed: 'LONG',
      hasShortHorizon: true,
      status: 'NORMAL',
      isEvaluated: true,
      usesStatusIndicator: false,
      radar: null,
    });
    expect(detail.metrics.map((row) => [row.metricId, row.value, row.indicatorStatus])).toEqual([
      ['temperatureCelsius', 20, 'NORMAL'],
      ['humidityPercent', 60, 'NORMAL'],
      ['illuminanceLux', 30_000, 'NORMAL'],
      ['co2Ppm', 900, 'NORMAL'],
    ]);
    expect(detail.metrics.every((row) => row.isPrimary)).toBe(true);
    expect(detail.criteria).toMatchObject({ isDefault: true, version: 'DEFAULT' });
    expect(detail.criteria.criteria).toHaveLength(4);
    expect(detail.selected).toMatchObject({
      horizon: 'LONG',
      periodDays: 30,
      status: 'NORMAL',
      isCustomCriteria: false,
      evaluatedTo: TEST_NOW.toISOString(),
      evaluatedFrom: new Date(TEST_NOW.getTime() - 30 * DAY_MS).toISOString(),
    });
    expect(detail.selected?.diagnosticMessage).toContain('温度 20.0℃（正常）');
    expect(detail.short).toMatchObject({
      horizon: 'SHORT',
      periodDays: null,
      evaluatedFrom: new Date(TEST_NOW.getTime() - DAY_MS).toISOString(),
    });
    expect(detail.long?.periodDays).toBe(30);
  });

  it.each([
    // 正常・注意・異常の同値クラスの代表値
    [20, 'NORMAL'],
    [27, 'CAUTION'],
    [5, 'CAUTION'],
    [40, 'ERROR'],
    [-5, 'ERROR'],
    // 境界値（10℃以上25℃未満が正常、0℃以上35℃未満が注意以内）
    [10, 'NORMAL'],
    [9.9, 'CAUTION'],
    [24.9, 'NORMAL'],
    [25, 'CAUTION'],
    [34.9, 'CAUTION'],
    [35, 'ERROR'],
    [0, 'CAUTION'],
    [-0.1, 'ERROR'],
  ] as const)('温度 %s℃ なら、環境適応性は %s', async (temperature, expected) => {
    const context = await setup();
    await seed(context, environment(temperature));

    const detail = await detailOf(context);

    expect(detail.status).toBe(expected);
    expect(detail.metrics.find((row) => row.metricId === 'temperatureCelsius')).toMatchObject({
      value: temperature,
      indicatorStatus: expected,
    });
  });

  it('複数の指標は、最も悪い判定を観点のステータスにする（湿度が異常なら、温度が正常でも異常）', async () => {
    const context = await setup();
    await seed(context, [
      ...environment(20).filter((row) => row.itemKey !== 'humidityPercent'),
      { equipmentId: SENSOR_ID, itemKey: 'humidityPercent', value: 95, observedAt: hoursAgo(1) },
    ]);

    const detail = await detailOf(context);

    expect(detail.status).toBe('ERROR');
    expect(detail.metrics.map((row) => row.indicatorStatus)).toEqual([
      'NORMAL',
      'ERROR',
      'NORMAL',
      'NORMAL',
    ]);
  });

  it('一部の指標だけ取得できていれば、取得できた指標だけで判定し、欠けた指標は値なし・判定なしにする', async () => {
    const context = await setup();
    await seed(context, [
      { equipmentId: SENSOR_ID, itemKey: 'temperatureCelsius', value: 27, observedAt: hoursAgo(1) },
    ]);

    const detail = await detailOf(context);

    expect(detail.status).toBe('CAUTION');
    expect(detail.metrics.map((row) => [row.metricId, row.value, row.indicatorStatus])).toEqual([
      ['temperatureCelsius', 27, 'CAUTION'],
      ['humidityPercent', null, 'UNKNOWN'],
      ['illuminanceLux', null, 'UNKNOWN'],
      ['co2Ppm', null, 'UNKNOWN'],
    ]);
  });

  it('評価に必要なデータがなければ、不明とし、データ不足の旨・欠けた項目・取得と入力を確認する推奨アクションを返す', async () => {
    const context = await setup();
    await seed(context, []);

    const detail = await detailOf(context, '', 'harvestAccuracy');

    expect(detail.status).toBe('UNKNOWN');
    expect(detail.isEvaluated).toBe(true);
    expect(detail.selected?.diagnosticMessage).toContain('データ不足のため評価できません');
    expect(detail.selected?.diagnosticMessage).toContain('未取得の項目');
    expect(detail.selected?.recommendedAction).toContain('データの取得・入力を確認');
    expect(detail.metrics.every((row) => row.value === null)).toBe(true);
  });

  it('分母が 0（収穫数 0）の場合は、不明とし、算出できない指標を示す', async () => {
    const context = await setup();
    await seed(context, [
      { equipmentId: ROBOT_ID, itemKey: 'harvestCount', value: 0, observedAt: hoursAgo(1) },
      { equipmentId: ROBOT_ID, itemKey: 'damagedFruitCount', value: 0, observedAt: hoursAgo(1) },
      { equipmentId: ROBOT_ID, itemKey: 'wrongHarvestCount', value: 0, observedAt: hoursAgo(1) },
      { equipmentId: ROBOT_ID, itemKey: 'missedFruitCount', value: 0, observedAt: hoursAgo(1) },
    ]);

    const detail = await detailOf(context, '', 'harvestAccuracy');

    expect(detail.status).toBe('UNKNOWN');
    expect(detail.selected?.diagnosticMessage).toContain('算出できない指標');
  });

  it('評価がまだ保存されていなければ、評価前（isEvaluated=false）として、値のないメトリクスと不明を返す', async () => {
    const context = await setup();

    const detail = await detailOf(context);

    expect(detail).toMatchObject({
      status: 'UNKNOWN',
      isEvaluated: false,
      selected: null,
      short: null,
      long: null,
    });
    expect(detail.metrics.every((row) => row.value === null && row.indicatorStatus === null)).toBe(
      true,
    );
  });

  it('短期視点を指定すると、短期の診断結果・メトリクスを返す（短期は最新の観測値）', async () => {
    const context = await setup();
    await seed(context, [...environment(20, hoursAgo(30)), ...environment(40, hoursAgo(1))]);

    const shortDetail = await detailOf(context, 'horizon=SHORT');
    const longDetail = await detailOf(context, 'horizon=LONG');

    expect(shortDetail).toMatchObject({ horizon: 'SHORT', horizonUsed: 'SHORT' });
    expect(shortDetail.selected?.horizon).toBe('SHORT');
    expect(shortDetail.metrics[0]).toMatchObject({ value: 40, indicatorStatus: 'ERROR' });
    // 長期は平均（7日: 20 と 40 の平均 30）
    expect(longDetail.metrics[0]).toMatchObject({ value: 30, indicatorStatus: 'CAUTION' });
    // 観点のステータスは、短期・長期のうち悪い方（短期が異常）
    expect(longDetail.status).toBe('ERROR');
  });

  it.each(['costEfficiency', 'durability', 'dataUtilization'] as const)(
    '短期評価を持たない観点（%s）は、短期を指定しても長期の結果を返し、短期は null',
    async (viewpointId) => {
      const context = await setup();
      await seed(context, []);

      const detail = await detailOf(context, 'horizon=SHORT', viewpointId);

      expect(detail).toMatchObject({
        hasShortHorizon: false,
        horizon: 'SHORT',
        horizonUsed: 'LONG',
        short: null,
      });
      expect(detail.selected?.horizon).toBe('LONG');
    },
  );

  it.each([1, 7, 30, 60, 90] as const)(
    '長期の期間 %s 日を選ぶと、その期間の結果を返す',
    async (days) => {
      const context = await setup();
      await seed(context, environment(20));

      const detail = await detailOf(context, `periodDays=${String(days)}`);

      expect(detail.periodDays).toBe(days);
      expect(detail.selected?.periodDays).toBe(days);
      expect(detail.selected?.evaluatedFrom).toBe(
        new Date(TEST_NOW.getTime() - days * DAY_MS).toISOString(),
      );
    },
  );

  it('期間によって結果が変わる（直近は正常でも、30日平均は注意）', async () => {
    const context = await setup();
    await seed(context, [
      ...environment(20, hoursAgo(2)),
      ...environment(30, hoursAgo(10 * 24)),
      ...environment(30, hoursAgo(15 * 24)),
      ...environment(30, hoursAgo(20 * 24)),
    ]);

    const week = await detailOf(context, 'periodDays=7');
    const month = await detailOf(context, 'periodDays=30');

    expect(week.metrics[0]).toMatchObject({ value: 20, indicatorStatus: 'NORMAL' });
    expect(month.metrics[0]).toMatchObject({ value: 27.5, indicatorStatus: 'CAUTION' });
  });

  it('ステータスコードで判定する観点（収穫速度の「現在」）は、ステータスコードの名称（カテゴリ名ではなく）を返す。「期間の評価」は、ステータスを返さない', async () => {
    const context = await setup();
    await seed(context, [
      {
        equipmentId: ROBOT_ID,
        itemKey: 'harvestOperatingHours',
        value: 1,
        observedAt: hoursAgo(1),
      },
      {
        equipmentId: ROBOT_ID,
        itemKey: 'travelStoppedHours',
        value: 0.02,
        observedAt: hoursAgo(1),
      },
      { equipmentId: ROBOT_ID, itemKey: 'harvestCount', value: 100, observedAt: hoursAgo(1) },
      {
        equipmentId: ROBOT_ID,
        itemKey: 'statusCode',
        value: 'HARVEST_ERROR',
        observedAt: hoursAgo(1),
      },
    ]);

    const detail = await detailOf(context, '', 'harvestSpeed');

    expect(detail.usesStatusIndicator).toBe(true);
    expect(detail.short?.statusDetail).toEqual({
      code: 'HARVEST_ERROR',
      name: '収穫異常',
      category: 'ERROR',
    });
    expect(detail.short?.diagnosticMessage).toContain('ステータス 収穫異常（異常）');
    // 「期間の評価」は、ステータスを判定にも表示にも使わない（平均処理時間・走行停止率だけで、正常）
    expect(detail.long?.statusDetail).toBeNull();
    expect(detail.long?.diagnosticMessage).not.toContain('ステータス');
    expect(detail.selected?.statusDetail).toBeNull();
    expect(detail.long?.status).toBe('NORMAL');
    // 観点の最終ステータスは、「現在」と「期間の評価」の悪い方
    expect(detail.status).toBe('ERROR');
  });

  it('メンテナンス性・耐久性は、ステータスコードを判定に使わない（詳細は、ステータスを返さない）', async () => {
    const context = await setup();
    await seed(context, [
      { equipmentId: ROBOT_ID, itemKey: 'failureCount', value: 1, observedAt: hoursAgo(1) },
      { equipmentId: ROBOT_ID, itemKey: 'recoveryMinutes', value: 60, observedAt: hoursAgo(1) },
      { equipmentId: ROBOT_ID, itemKey: 'operatingHours', value: 1000, observedAt: hoursAgo(1) },
      { equipmentId: ROBOT_ID, itemKey: 'statusCode', value: 'FALLEN', observedAt: hoursAgo(1) },
    ]);

    for (const viewpointId of ['maintainability', 'durability']) {
      const detail = await detailOf(context, '', viewpointId);

      expect(detail.usesStatusIndicator).toBe(false);
      expect(detail.long?.statusDetail).toBeNull();
      expect(detail.long?.status).toBe('NORMAL');
    }
  });

  it('変更した判断基準による判定は、変更済みの判断基準と、その旨の診断メッセージを返す', async () => {
    const context = await setup();
    const defaults = getDefaultCriteria('environmentalAdaptability');
    await context.container.repositories.criteria.save({
      ...defaults,
      version: 'V2',
      isDefault: false,
      criteria: defaults.criteria.map((criterion) =>
        criterion.indicator === 'temperatureCelsius' && criterion.kind === 'RANGE'
          ? { ...criterion, thresholds: { ...criterion.thresholds, normalUpper: 30 } }
          : criterion,
      ),
    });
    await seed(context, environment(27));

    const detail = await detailOf(context);

    expect(detail.criteria).toMatchObject({ isDefault: false, version: 'V2' });
    expect(detail.status).toBe('NORMAL');
    expect(detail.selected?.isCustomCriteria).toBe(true);
    expect(detail.selected?.diagnosticMessage).toContain(CUSTOM_CRITERIA_NOTE);
  });

  it('ロボットを指定すると、ロボットの観点を返す。その設備では評価しない観点は 404', async () => {
    const context = await setup();
    await seed(context, []);

    const robot = await get(context, `/viewpoints/harvestAccuracy?equipmentId=${ROBOT_ID}`);
    const sensorOnlyEnvironment = await get(
      context,
      `/viewpoints/environmentalAdaptability?equipmentId=${SENSOR_ID}`,
    );

    expect(robot.status).toBe(200);
    expect(sensorOnlyEnvironment.status).toBe(200);
    expect(await errorCodeOf(context, `/viewpoints/harvestAccuracy?equipmentId=${SENSOR_ID}`)).toBe(
      'NOT_FOUND',
    );
    expect(await errorCodeOf(context, `/viewpoints/satisfaction?equipmentId=${ROBOT_ID}`)).toBe(
      'NOT_FOUND',
    );
  });

  it.each([
    ['存在しない観点', '/viewpoints/unknown-viewpoint'],
    ['存在しない設備', '/viewpoints/safety?equipmentId=NOT-EXIST'],
  ])('%s は 404', async (_name, path) => {
    const context = await setup();

    expect(await errorCodeOf(context, path)).toBe('NOT_FOUND');
  });

  it('論理削除した設備は 404。設備が1つもなく、設備の指定もなければ 404', async () => {
    const context = await setup();
    const robot = must(equipmentSet().find((item) => item.equipmentId === ROBOT_ID));
    await context.container.repositories.equipment.save({ ...robot, isDeleted: true });
    const empty = await createTestContext();

    expect(await errorCodeOf(context, `/viewpoints/safety?equipmentId=${ROBOT_ID}`)).toBe(
      'NOT_FOUND',
    );
    expect(await errorCodeOf(empty, '/viewpoints/safety')).toBe('NOT_FOUND');
  });

  it.each(['horizon=MIDDLE', 'periodDays=5', 'periodDays=abc', 'equipmentId=%E6%97%A5%E6%9C%AC'])(
    'クエリが不正（%s）なら 400',
    async (query) => {
      const context = await setup();

      expect(await errorCodeOf(context, `/viewpoints/safety?${query}`)).toBe('VALIDATION_ERROR');
    },
  );
});

describe('観点の詳細の「現在」の指標（FR-5.6）', () => {
  /** 温度: 直近の値は 40℃（異常）、その前の 4 回は 20℃。期間（7 日）の平均は 24℃（正常）。 */
  async function seedSpike(context: Context): Promise<void> {
    await seed(context, [
      ...[2, 3, 4, 5].flatMap((hours) => environment(20, hoursAgo(hours))),
      ...environment(40, hoursAgo(1)),
    ]);
  }

  it('「現在」（短期の評価）の指標・指標の判定を、「期間」の指標とは別に返す（水準の指標は、「現在」は直近値、「期間」は平均）', async () => {
    const context = await setup();
    await seedSpike(context);

    const detail = await detailOf(context);

    const temperature = (rows: typeof detail.metrics | null) =>
      rows?.find((row) => row.metricId === 'temperatureCelsius');
    expect(temperature(detail.metrics)).toMatchObject({ value: 24, indicatorStatus: 'NORMAL' });
    expect(temperature(detail.currentMetrics)).toMatchObject({
      value: 40,
      indicatorStatus: 'ERROR',
    });
    // 「現在」の指標は、期間の指標と、同じ行（定義の順・主要か）
    expect(detail.currentMetrics?.map((row) => row.metricId)).toEqual(
      detail.metrics.map((row) => row.metricId),
    );
    expect(detail.short?.status).toBe('ERROR');
    expect(detail.long?.status).toBe('NORMAL');
  });

  it('短期を持たない観点（コスト効率）と、評価前の観点は、「現在」の指標がない（null）', async () => {
    const context = await setup();
    const before = await detailOf(context);
    await seedSpike(context);

    const costEfficiency = await detailOf(context, '', 'costEfficiency');

    expect(before.currentMetrics).toBeNull();
    expect(costEfficiency.hasShortHorizon).toBe(false);
    expect(costEfficiency.currentMetrics).toBeNull();
  });

  it('視点（horizon）を指定しても、「現在」の指標は、同じ（視点の切り替えは、画面にない。API は後方互換）', async () => {
    const context = await setup();
    await seedSpike(context);

    const long = await detailOf(context);
    const short = await detailOf(context, 'horizon=SHORT');

    expect(short.currentMetrics).toEqual(long.currentMetrics);
  });
});

describe('満足度の詳細（UC-21。GET /viewpoints/satisfaction）', () => {
  const WORKER_A = toUserId('worker-a');
  const WORKER_B = toUserId('worker-b');

  function stars(
    scores: readonly number[],
    observedAt = hoursAgo(1),
    enteredBy?: UserId,
  ): ObservationOverrides[] {
    return SATISFACTION_TARGET_VIEWPOINT_IDS.flatMap((viewpointId, index) => {
      const score = scores[index];
      return score === undefined
        ? []
        : [
            {
              equipmentId: FACILITY_ID,
              itemKey: satisfactionItemKey(viewpointId),
              value: score,
              observedAt,
              source: 'MANUAL' as const,
              ...(enteredBy === undefined ? {} : { enteredBy }),
            },
          ];
    });
  }

  it('9観点の満足度を軸ごとに返し、総合満足度（平均。小数第1位）を判定する', async () => {
    const context = await setup();
    await seed(context, stars([5, 4, 3, 4, 5, 4, 3, 4, 5]));

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.radar).toHaveLength(9);
    expect(detail.radar?.map((point) => point.score)).toEqual([5, 4, 3, 4, 5, 4, 3, 4, 5]);
    expect(detail.radar?.[0]).toEqual({
      viewpointId: 'harvestAccuracy',
      name: '収穫精度',
      score: 5,
    });
    expect(detail.hasShortHorizon).toBe(false);
    // (5+4+3+4+5+4+3+4+5) / 9 = 4.111...
    expect(detail.metrics.find((row) => row.metricId === 'overallSatisfaction')).toMatchObject({
      value: 4.1,
      indicatorStatus: 'NORMAL',
    });
    expect(detail.status).toBe('NORMAL');
  });

  it.each([
    // 総合満足度 = 合計 ÷ 9（小数第1位）。4.0以上 正常／3.0以上 注意／3.0未満 異常
    [[5, 5, 5, 5, 5, 5, 5, 5, 5], 5, 'NORMAL'],
    [[4, 4, 4, 4, 4, 4, 4, 4, 4], 4, 'NORMAL'],
    [[4, 4, 4, 4, 4, 4, 4, 4, 3], 3.9, 'CAUTION'],
    [[3, 3, 3, 3, 3, 3, 3, 3, 3], 3, 'CAUTION'],
    [[3, 3, 3, 3, 3, 3, 3, 3, 2], 2.9, 'ERROR'],
    [[1, 1, 1, 1, 1, 1, 1, 1, 1], 1, 'ERROR'],
  ] as const)('満足度 %j なら、総合満足度 %s で %s', async (scores, overall, expected) => {
    const context = await setup();
    await seed(context, stars(scores));

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.metrics.find((row) => row.metricId === 'overallSatisfaction')?.value).toBe(
      overall,
    );
    expect(detail.status).toBe(expected);
  });

  it('9観点のいずれかが未入力なら、不明とし、入力済みの軸の値と未入力の軸（null）を返す', async () => {
    const context = await setup();
    await seed(context, stars([5, 4, 3, 4, 5, 4, 3, 4]));

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.status).toBe('UNKNOWN');
    expect(detail.radar?.map((point) => point.score)).toEqual([5, 4, 3, 4, 5, 4, 3, 4, null]);
    expect(detail.selected?.diagnosticMessage).toContain('データ不足のため評価できません');
  });

  it('満足度が1つも入力されていなければ、不明で、すべての軸が未入力', async () => {
    const context = await setup();
    await seed(context, []);

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.status).toBe('UNKNOWN');
    expect(detail.radar?.every((point) => point.score === null)).toBe(true);
  });

  it('評価前でも、レーダーチャートの軸（未入力）を返す', async () => {
    const context = await setup();

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.isEvaluated).toBe(false);
    expect(detail.radar).toHaveLength(9);
  });

  it('期間を選ぶと、その期間に入力した人の満足度の平均で判定する', async () => {
    const context = await setup();
    await seed(context, [
      ...stars([5, 5, 5, 5, 5, 5, 5, 5, 5], hoursAgo(1), WORKER_A),
      ...stars([1, 1, 1, 1, 1, 1, 1, 1, 1], hoursAgo(10 * 24), WORKER_B),
    ]);

    const week = await detailOf(context, 'periodDays=7', 'satisfaction');
    const month = await detailOf(context, 'periodDays=30', 'satisfaction');

    expect(week.radar?.[0]?.score).toBe(5);
    expect(week.status).toBe('NORMAL');
    expect(month.radar?.[0]?.score).toBe(3);
    expect(month.status).toBe('CAUTION');
  });
});

describe('満足度の既定の期間は 30 日（D-18）。期間を選べば、選んだ期間で評価する', () => {
  /** 20 日前の、9 観点すべて 5 の満足度（7 日の期間の外。30 日の期間の中）。 */
  function oldSatisfaction(): ObservationOverrides[] {
    return SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId) => ({
      equipmentId: FACILITY_ID,
      itemKey: satisfactionItemKey(viewpointId),
      value: 5,
      observedAt: hoursAgo(20 * 24),
      source: 'MANUAL' as const,
    }));
  }

  it('観点の詳細: 期間を選ばないと、30 日で評価する（20 日前の入力が、評価に入る）', async () => {
    const context = await setup();
    await seed(context, oldSatisfaction());

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.periodDays).toBe(30);
    expect(detail.status).toBe('NORMAL');
    expect(detail.radar?.every((point) => point.score === 5)).toBe(true);
    expect(detail.long?.periodDays).toBe(30);
  });

  it.each([
    [1, 'UNKNOWN'],
    [7, 'UNKNOWN'],
    [30, 'NORMAL'],
    [60, 'NORMAL'],
    [90, 'NORMAL'],
  ] as const)(
    '観点の詳細: 期間（%s 日）を選ぶと、その期間で評価する（20 日前の入力は、期間による）→ %s',
    async (periodDays, expected) => {
      const context = await setup();
      await seed(context, oldSatisfaction());

      const detail = await detailOf(context, `periodDays=${String(periodDays)}`, 'satisfaction');

      expect(detail.periodDays).toBe(periodDays);
      expect(detail.status).toBe(expected);
    },
  );

  it('観点の詳細: 満足度以外の観点も、期間を選ばないと、表示の既定の 30 日で評価する。7 日を選べば、7 日で評価する', async () => {
    const context = await setup();
    await seed(context, environment(20, hoursAgo(20 * 24)));

    const unspecified = await detailOf(context, '', 'environmentalAdaptability');
    const week = await detailOf(context, 'periodDays=7', 'environmentalAdaptability');

    expect(unspecified.periodDays).toBe(30);
    expect(unspecified.status).toBe('NORMAL');
    expect(week.periodDays).toBe(7);
    expect(week.status).toBe('UNKNOWN');
  });

  it('推移: 満足度は、期間を選ばないと、30 日（日ごと 30 区間）。期間を選べば、その期間', async () => {
    const context = await setup();
    await seed(context, oldSatisfaction());

    const unspecified = await seriesOf(context, '', 'satisfaction');
    const week = await seriesOf(context, 'periodDays=7', 'satisfaction');

    expect(unspecified.periodDays).toBe(30);
    expect(unspecified.metrics[0]?.points).toHaveLength(30);
    expect(week.periodDays).toBe(7);
    expect(week.metrics[0]?.points).toHaveLength(7);
  });

  it('ダッシュボード: 期間を選ばないと、満足度のカードも、ほかのカードも、表示の既定の 30 日で評価する', async () => {
    const context = await setup();
    await seed(context, [...oldSatisfaction(), ...environment(20, hoursAgo(20 * 24))]);

    const dashboard = DashboardResponseSchema.parse((await get(context, '/dashboard')).body);

    const cardOf = (viewpointId: string) =>
      dashboard.viewpoints.find((card) => card.viewpointId === viewpointId);
    expect(dashboard.periodDays).toBe(30);
    expect(cardOf('satisfaction')?.status).toBe('NORMAL');
    expect(cardOf('environmentalAdaptability')?.status).toBe('NORMAL');
  });

  it.each([
    [7, 'UNKNOWN', 'UNKNOWN'],
    [30, 'NORMAL', 'NORMAL'],
  ] as const)(
    'ダッシュボード: 期間（%s 日）を選ぶと、すべてのカードを、その期間で評価する（満足度 %s・環境適応性 %s）',
    async (periodDays, satisfaction, environmental) => {
      const context = await setup();
      await seed(context, [...oldSatisfaction(), ...environment(20, hoursAgo(20 * 24))]);

      const dashboard = DashboardResponseSchema.parse(
        (await get(context, `/dashboard?periodDays=${String(periodDays)}`)).body,
      );

      const cardOf = (viewpointId: string) =>
        dashboard.viewpoints.find((card) => card.viewpointId === viewpointId);
      expect(dashboard.periodDays).toBe(periodDays);
      expect(cardOf('satisfaction')?.status).toBe(satisfaction);
      expect(cardOf('environmentalAdaptability')?.status).toBe(environmental);
    },
  );
});

describe('満足度の集計: 入力者ごとの最新の平均（1 人 1 票。D-18）', () => {
  const WORKER_A = toUserId('worker-a');
  const WORKER_B = toUserId('worker-b');

  function entry(score: number, observedAt: string, enteredBy: UserId): ObservationOverrides[] {
    return SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId) => ({
      equipmentId: FACILITY_ID,
      itemKey: satisfactionItemKey(viewpointId),
      value: score,
      observedAt,
      source: 'MANUAL' as const,
      enteredBy,
    }));
  }

  it('同じ入力者が複数回入力したときは、最新の入力だけを使う', async () => {
    const context = await setup();
    await seed(context, [...entry(5, hoursAgo(5), WORKER_A), ...entry(2, hoursAgo(1), WORKER_A)]);

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.radar?.every((point) => point.score === 2)).toBe(true);
    expect(detail.metrics.find((row) => row.metricId === 'overallSatisfaction')).toMatchObject({
      value: 2,
      indicatorStatus: 'ERROR',
    });
    expect(detail.status).toBe('ERROR');
  });

  it('入力の回数が違う入力者は、1 人 1 票で平均する（入力の多い人の意見が重くならない）', async () => {
    const context = await setup();
    // A は 5 を 4 回、B は 1 を 1 回。全入力の平均なら 4.2（正常）、1 人 1 票なら 3（注意）
    await seed(context, [
      ...entry(5, hoursAgo(5), WORKER_A),
      ...entry(5, hoursAgo(4), WORKER_A),
      ...entry(5, hoursAgo(3), WORKER_A),
      ...entry(5, hoursAgo(2), WORKER_A),
      ...entry(1, hoursAgo(1), WORKER_B),
    ]);

    const detail = await detailOf(context, '', 'satisfaction');

    expect(detail.radar?.[0]?.score).toBe(3);
    expect(detail.metrics.find((row) => row.metricId === 'overallSatisfaction')?.value).toBe(3);
    expect(detail.status).toBe('CAUTION');
  });

  it('期間を選ぶと、その期間に入力した人だけで集計する（期間内に入力のない人は含まれない）', async () => {
    const context = await setup();
    await seed(context, [
      ...entry(5, hoursAgo(5 * 24), WORKER_A),
      ...entry(1, hoursAgo(20 * 24), WORKER_B),
      ...entry(3, hoursAgo(10 * 24), WORKER_B),
    ]);

    const week = await detailOf(context, 'periodDays=7', 'satisfaction');
    const month = await detailOf(context, 'periodDays=30', 'satisfaction');

    // 7 日: A だけ。30 日: A の 5 と、B の最新（10 日前の 3）→ 4
    expect(week.radar?.[0]?.score).toBe(5);
    expect(month.radar?.[0]?.score).toBe(4);
  });
});

describe('推移（UC-03。GET /viewpoints/{id}/series）', () => {
  it('短期は、直近24時間の1時間ごと（24区間）。観測値のない区間は欠損（null）で、期間の平均は値のある区間の平均', async () => {
    const context = await setup();
    await seed(context, [
      ...environment(20, hoursAgo(1)),
      ...environment(30, hoursAgo(5)),
      ...environment(10, hoursAgo(20)),
    ]);

    const series = await seriesOf(context, 'horizon=SHORT');

    expect(series).toMatchObject({
      equipmentId: FACILITY_ID,
      horizon: 'SHORT',
      horizonUsed: 'SHORT',
      periodDays: null,
      bucket: 'HOUR',
      hasShortHorizon: true,
      to: TEST_NOW.toISOString(),
    });
    const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
    expect(temperature?.points).toHaveLength(24);
    expect(temperature?.points.filter((point) => point.value !== null)).toHaveLength(3);
    expect(temperature?.average).toBe(20);
    expect(temperature?.isPrimary).toBe(true);
    // 区間は1時間ごと（古い順）で、最後は評価時刻を含む1時間（12:00 JST 台）
    expect(temperature?.points.at(-1)?.at).toBe('2026-10-09T03:00:00.000Z');
    expect(temperature?.points[0]?.at).toBe('2026-10-08T04:00:00.000Z');
    expect(series.from).toBe('2026-10-08T04:00:00.000Z');
  });

  it('直近7日は、日本時間の日ごと（7区間。最後は今日）。日の境界（日本時間 0:00）の値は、新しい日に入る', async () => {
    const context = await setup();
    await seed(context, [
      // 2026-10-09 00:00 JST = 2026-10-08T15:00Z（今日の最初）
      ...environment(30, '2026-10-08T15:00:00.000Z'),
      // その1ミリ秒前は、前日
      ...environment(10, '2026-10-08T14:59:59.999Z'),
    ]);

    const series = await seriesOf(context, 'periodDays=7');

    expect(series).toMatchObject({ bucket: 'DAY', horizonUsed: 'LONG', periodDays: 7 });
    const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
    expect(temperature?.points.map((point) => point.at)).toEqual([
      '2026-10-02T15:00:00.000Z',
      '2026-10-03T15:00:00.000Z',
      '2026-10-04T15:00:00.000Z',
      '2026-10-05T15:00:00.000Z',
      '2026-10-06T15:00:00.000Z',
      '2026-10-07T15:00:00.000Z',
      '2026-10-08T15:00:00.000Z',
    ]);
    expect(temperature?.points.map((point) => point.value)).toEqual([
      null,
      null,
      null,
      null,
      null,
      10,
      30,
    ]);
    expect(temperature?.average).toBe(20);
  });

  it.each([
    [1, 'HOUR', 24],
    [7, 'DAY', 7],
    [30, 'DAY', 30],
    [60, 'DAY', 60],
    [90, 'DAY', 90],
  ] as const)('期間 %s 日の推移は、%s 単位で %s 区間', async (days, bucket, count) => {
    const context = await setup();
    await seed(context, environment(20));

    const series = await seriesOf(context, `periodDays=${String(days)}`);

    expect(series.bucket).toBe(bucket);
    expect(series.metrics[0]?.points).toHaveLength(count);
    expect(series.periodDays).toBe(days);
  });

  it('データが1件もなければ、すべての区間が欠損で、平均も null（0 で代用しない）', async () => {
    const context = await setup();
    await seed(context, []);

    const series = await seriesOf(context);

    expect(series.metrics.every((metric) => metric.average === null)).toBe(true);
    expect(
      series.metrics.every((metric) => metric.points.every((point) => point.value === null)),
    ).toBe(true);
  });

  it('欠損・不正な値は使わず、遅延した値（受信が区間の後）は、受信済みなら、計測の区間に入れる。未受信の値は使わない', async () => {
    const context = await setup();
    await seed(context, [
      { equipmentId: SENSOR_ID, itemKey: 'temperatureCelsius', value: 21, observedAt: hoursAgo(3) },
      {
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 22,
        observedAt: hoursAgo(5),
        receivedAt: hoursAgo(2),
        quality: 'LATE',
      },
      {
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 99,
        observedAt: hoursAgo(7),
        quality: 'INVALID',
      },
      {
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: null,
        observedAt: hoursAgo(9),
        quality: 'MISSING',
      },
      {
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 50,
        observedAt: hoursAgo(11),
        receivedAt: new Date(TEST_NOW.getTime() + HOUR_MS).toISOString(),
      },
    ]);

    const series = await seriesOf(context, 'horizon=SHORT');

    const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
    expect(
      temperature?.points.filter((point) => point.value !== null).map((point) => point.value),
    ).toEqual([22, 21]);
  });

  it('割合のメトリクスは、区間ごとに、評価と同じ算出式で求める（収穫精度: 可販果率）', async () => {
    const context = await setup();
    const at = hoursAgo(2);
    await seed(context, [
      { equipmentId: ROBOT_ID, itemKey: 'harvestCount', value: 100, observedAt: at },
      { equipmentId: ROBOT_ID, itemKey: 'damagedFruitCount', value: 4, observedAt: at },
      { equipmentId: ROBOT_ID, itemKey: 'wrongHarvestCount', value: 1, observedAt: at },
      { equipmentId: ROBOT_ID, itemKey: 'missedFruitCount', value: 0, observedAt: at },
    ]);

    // 収穫精度は、「現在」（短期）を持たない。直近 24 時間（長期）の、1 時間ごとの推移
    const series = await seriesOf(context, 'horizon=LONG&periodDays=1', 'harvestAccuracy');

    const rate = series.metrics.find((metric) => metric.metricId === 'marketableFruitRatePercent');
    expect(rate?.points.filter((point) => point.value !== null)).toEqual([
      { at: '2026-10-09T01:00:00.000Z', value: 95 },
    ]);
    expect(rate?.average).toBe(95);
    expect(series.metrics.map((metric) => metric.metricId)).toEqual([
      'marketableFruitRatePercent',
      'recognitionAccuracyPercent',
      'missedFruitRatePercent',
      'damagedFruitRatePercent',
    ]);
  });

  it.each([
    'harvestAccuracy',
    'costEfficiency',
    'durability',
    'satisfaction',
    'dataUtilization',
  ] as const)(
    '短期評価を持たない観点（%s）は、短期を指定しても長期の推移（日ごと）を返し、短期のフィードバックは null',
    async (viewpointId) => {
      const context = await setup();
      await seed(context, []);

      const series = await seriesOf(context, 'horizon=SHORT&periodDays=30', viewpointId);

      expect(series).toMatchObject({
        horizon: 'SHORT',
        horizonUsed: 'LONG',
        hasShortHorizon: false,
        periodDays: 30,
        bucket: 'DAY',
      });
      expect(series.feedback.short).toBeNull();
      expect(series.feedback.long?.periodDays).toBe(30);
    },
  );

  it('視点ごとのフィードバック（最新の診断メッセージ・推奨アクション）を、短期・長期で返す', async () => {
    const context = await setup();
    await seed(context, environment(40));

    const series = await seriesOf(context);

    expect(series.feedback.short).toMatchObject({ horizon: 'SHORT', status: 'ERROR' });
    expect(series.feedback.long).toMatchObject({
      horizon: 'LONG',
      periodDays: 30,
      status: 'ERROR',
    });
    expect(series.feedback.long?.recommendedAction).toContain('対応が必要な状態です');
  });

  it('評価前は、フィードバックが null で、評価の推移も空', async () => {
    const context = await setup();

    const series = await seriesOf(context);

    expect(series.feedback).toEqual({ short: null, long: null });
    expect(series.statusHistory).toEqual({ initial: null, changes: [] });
  });

  it('評価の推移は、期間の開始時点のステータスと、期間内の変化を、古い順に返す', async () => {
    const context = await setup();
    // 20日前: 正常、5日前: 注意（27℃）、1日前: 異常（40℃）に変わる
    context.clock.set(new Date(TEST_NOW.getTime() - 20 * DAY_MS));
    await seed(context, environment(20, hoursAgo(20 * 24 + 1)));
    context.clock.set(new Date(TEST_NOW.getTime() - 5 * DAY_MS));
    await seed(context, environment(27, hoursAgo(5 * 24 + 1)));
    context.clock.set(new Date(TEST_NOW.getTime() - 1 * DAY_MS));
    await seed(context, environment(40, hoursAgo(1 * 24 + 1)));
    context.clock.set(TEST_NOW);

    const month = await seriesOf(context, 'periodDays=30');
    const week = await seriesOf(context, 'periodDays=7');

    // 30日の期間: 開始前の変化はなく、3回の変化が期間内
    expect(month.statusHistory.initial).toBeNull();
    expect(month.statusHistory.changes.map((change) => change.status)).toEqual([
      'NORMAL',
      'CAUTION',
      'ERROR',
    ]);
    // 7日の期間: 期間の開始時点は「正常」（20日前の変化）。期間内は 注意 → 異常
    expect(week.statusHistory.initial).toBe('NORMAL');
    expect(week.statusHistory.changes.map((change) => change.status)).toEqual(['CAUTION', 'ERROR']);
  });

  it('その設備では評価しない観点・存在しない観点・不正なクエリは、詳細と同じエラー', async () => {
    const context = await setup();

    expect(
      await errorCodeOf(context, `/viewpoints/harvestAccuracy/series?equipmentId=${SENSOR_ID}`),
    ).toBe('NOT_FOUND');
    expect(await errorCodeOf(context, '/viewpoints/unknown/series')).toBe('NOT_FOUND');
    expect(await errorCodeOf(context, '/viewpoints/safety/series?periodDays=3')).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('センサーを指定すると、センサーの観測値だけで、環境適応性の推移を返す', async () => {
    const context = await setup();
    await seed(context, [
      ...environment(20),
      {
        equipmentId: toEquipmentId('OTHER-EQUIPMENT'),
        itemKey: 'temperatureCelsius',
        value: 99,
        observedAt: hoursAgo(1),
      },
    ]);

    const series = await seriesOf(context, `equipmentId=${SENSOR_ID}&periodDays=7`);

    expect(series.equipmentId).toBe(SENSOR_ID);
    expect(series.metrics[0]?.average).toBe(20);
    // 設備を選んだときは、設備ごとの系列を持たない
    expect(series.metrics.every((metric) => metric.equipmentSeries.length === 0)).toBe(true);
  });

  describe('ハウスの推移は、設備ごとに集計し、最悪の設備の系列を採る（評価と同じ。D-19）', () => {
    const SENSOR_B_ID = toEquipmentId('SENSOR-T1B');

    /** ハウスの配下に、2 つ目の環境センサーを足す（登録の順は、センサー A のあと）。 */
    async function addSecondSensor(context: Context): Promise<void> {
      await context.container.repositories.equipment.save({
        equipmentId: SENSOR_B_ID,
        equipmentType: 'SENSOR',
        name: 'テストセンサーB',
        facilityId: FACILITY_ID,
        externalId: 'SENSOR-SAMPLE-02',
        isDeleted: false,
        createdAt: '2026-10-01T00:00:01.000Z',
      });
    }

    function environmentOf(
      equipmentId: typeof SENSOR_ID,
      temperature: number,
      observedAt = hoursAgo(1),
    ): ObservationOverrides[] {
      return environment(temperature, observedAt).map((row) => ({ ...row, equipmentId }));
    }

    it('センサー A=40（異常）・B=22（正常）なら、推移の値・期間の値は、最悪の A の 40。ハウスの診断の値と一致する（まとめた 31 にならない）', async () => {
      const context = await setup();
      await addSecondSensor(context);
      await seed(context, [...environmentOf(SENSOR_ID, 40), ...environmentOf(SENSOR_B_ID, 22)]);

      const detail = await detailOf(context, 'periodDays=7');
      const series = await seriesOf(context, 'periodDays=7');

      const rowOf = detail.metrics.find((row) => row.metricId === 'temperatureCelsius');
      const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
      expect(rowOf?.value).toBe(40);
      expect(temperature?.average).toBe(40);
      expect(temperature?.points.at(-1)?.value).toBe(40);
      // 設備ごとの系列: 登録順。最悪の A に印が付く
      expect(temperature?.equipmentSeries.map((item) => item.equipmentId)).toEqual([
        SENSOR_ID,
        SENSOR_B_ID,
      ]);
      expect(temperature?.equipmentSeries.map((item) => item.average)).toEqual([40, 22]);
      expect(temperature?.equipmentSeries.map((item) => item.isWorstOfPeriod)).toEqual([
        true,
        false,
      ]);
      expect(temperature?.equipmentSeries.map((item) => item.points.at(-1)?.isWorst)).toEqual([
        true,
        false,
      ]);
    });

    it('最悪の設備は、区間ごとに決める（日によって、悪い設備が入れ替わる）。同じ悪さのときは、登録順で先頭', async () => {
      const context = await setup();
      await addSecondSensor(context);
      await seed(context, [
        // 昨日（日本時間）: A=22（正常）・B=40（異常）→ B
        ...environmentOf(SENSOR_ID, 22, hoursAgo(20)),
        ...environmentOf(SENSOR_B_ID, 40, hoursAgo(20)),
        // 今日: どちらも注意（A=30・B=31）→ 同じ悪さなので A（登録順で先頭）
        ...environmentOf(SENSOR_ID, 30),
        ...environmentOf(SENSOR_B_ID, 31),
      ]);

      const series = await seriesOf(context, 'periodDays=7');

      const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
      expect(temperature?.points.slice(-2).map((point) => point.value)).toEqual([40, 30]);
    });

    it('累積系の「合計」の指標（収穫数）も、ハウス合計にせず、最悪のロボットの系列を採る', async () => {
      const context = await setup();
      const secondRobot = toEquipmentId('ROBOT-T1B');
      await context.container.repositories.equipment.save({
        equipmentId: secondRobot,
        equipmentType: 'ROBOT',
        name: 'テストロボットB',
        facilityId: FACILITY_ID,
        externalId: 'ROBOT-SAMPLE-02',
        isDeleted: false,
        createdAt: '2026-10-01T00:00:01.000Z',
      });
      const harvest = (equipmentId: typeof ROBOT_ID, lost: number): ObservationOverrides[] => [
        { equipmentId, itemKey: 'harvestCount', value: 100, observedAt: hoursAgo(1) },
        { equipmentId, itemKey: 'damagedFruitCount', value: lost, observedAt: hoursAgo(1) },
        { equipmentId, itemKey: 'wrongHarvestCount', value: 0, observedAt: hoursAgo(1) },
        { equipmentId, itemKey: 'missedFruitCount', value: 0, observedAt: hoursAgo(1) },
      ];
      // 可販果率: A=95（損失 5）・B=60（損失 40）
      await seed(context, [...harvest(ROBOT_ID, 5), ...harvest(secondRobot, 40)]);

      const series = await seriesOf(context, 'periodDays=7', 'harvestAccuracy');
      const detail = await detailOf(context, 'periodDays=7', 'harvestAccuracy');

      const rate = series.metrics.find(
        (metric) => metric.metricId === 'marketableFruitRatePercent',
      );
      const detailRate = detail.metrics.find(
        (row) => row.metricId === 'marketableFruitRatePercent',
      );
      expect(rate?.average).toBe(detailRate?.value);
      expect(rate?.average).toBe(60);
      expect(rate?.equipmentSeries.map((item) => item.average)).toEqual([95, 60]);
    });

    it('応答は、設備ごとの系列（equipmentSeries）を含めて、スキーマに合う。1 台以下のときの空の配列も、スキーマに合う', async () => {
      const context = await setup();
      await addSecondSensor(context);
      await seed(context, [...environmentOf(SENSOR_ID, 40), ...environmentOf(SENSOR_B_ID, 22)]);

      const multiple = await get(
        context,
        '/viewpoints/environmentalAdaptability/series?periodDays=7',
      );
      const single = await get(
        context,
        `/viewpoints/environmentalAdaptability/series?periodDays=7&equipmentId=${SENSOR_ID}`,
      );

      const multipleParsed = SeriesResponseSchema.safeParse(multiple.body);
      expect(multipleParsed.success).toBe(true);
      expect(multipleParsed.data?.metrics[0]?.equipmentSeries).toHaveLength(2);
      const singleParsed = SeriesResponseSchema.safeParse(single.body);
      expect(singleParsed.success).toBe(true);
      expect(singleParsed.data?.metrics[0]?.equipmentSeries).toEqual([]);
    });

    it('3 台のとき、最悪の設備は区間ごとに入れ替わる。同じ悪さ（全員正常）は、登録順で先頭', async () => {
      const context = await setup();
      await addSecondSensor(context);
      const sensorC = toEquipmentId('SENSOR-T1C');
      await context.container.repositories.equipment.save({
        equipmentId: sensorC,
        equipmentType: 'SENSOR',
        name: 'テストセンサーC',
        facilityId: FACILITY_ID,
        externalId: 'SENSOR-SAMPLE-03',
        isDeleted: false,
        createdAt: '2026-10-01T00:00:02.000Z',
      });
      await seed(context, [
        // 一昨日: 全員 正常（A=21・B=22・C=23）→ 同じ悪さなので A
        ...environmentOf(SENSOR_ID, 21, hoursAgo(44)),
        ...environmentOf(SENSOR_B_ID, 22, hoursAgo(44)),
        ...environmentOf(sensorC, 23, hoursAgo(44)),
        // 昨日: A=22（正常）・B=30（注意）・C=40（異常）→ C
        ...environmentOf(SENSOR_ID, 22, hoursAgo(20)),
        ...environmentOf(SENSOR_B_ID, 30, hoursAgo(20)),
        ...environmentOf(sensorC, 40, hoursAgo(20)),
        // 今日: A=30・B=31（注意）・C=22（正常）→ 注意が同じ悪さの A
        ...environmentOf(SENSOR_ID, 30),
        ...environmentOf(SENSOR_B_ID, 31),
        ...environmentOf(sensorC, 22),
      ]);

      const series = await seriesOf(context, 'periodDays=7');

      const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
      expect(temperature?.points.slice(-3).map((point) => point.value)).toEqual([21, 40, 30]);
      expect(temperature?.equipmentSeries).toHaveLength(3);
      const worstOf = (index: number) =>
        temperature?.equipmentSeries.map((item) => item.points.at(index)?.isWorst);
      expect(worstOf(-3)).toEqual([true, false, false]);
      expect(worstOf(-2)).toEqual([false, false, true]);
      expect(worstOf(-1)).toEqual([true, false, false]);
    });

    it('同じ悪さのときは、作成日時が早い設備の系列を採る（ID の昇順や、一覧の順ではない）', async () => {
      const context = await setup();
      const sensorOf = (id: string, name: string, createdAt: string) => ({
        equipmentId: toEquipmentId(id),
        equipmentType: 'SENSOR' as const,
        name,
        facilityId: FACILITY_ID,
        externalId: `${id}-EXTERNAL`,
        isDeleted: false,
        createdAt,
      });
      const late = sensorOf('SENSOR-A-LATE', 'テストセンサー後', '2026-09-02T00:00:00.000Z');
      const early = sensorOf('SENSOR-Z-EARLY', 'テストセンサー先', '2026-09-01T00:00:00.000Z');
      // 作成日時の遅い設備を先に登録する（ID の昇順では A が先、作成日時順では Z が先）
      await context.container.repositories.equipment.save(late);
      await context.container.repositories.equipment.save(early);
      await seed(context, [
        ...environmentOf(late.equipmentId, 31),
        ...environmentOf(early.equipmentId, 30),
      ]);

      const series = await seriesOf(context, 'periodDays=7');

      const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
      expect(temperature?.points.at(-1)?.value).toBe(30);
      expect(temperature?.average).toBe(30);
      const worst = temperature?.equipmentSeries.find((item) => item.isWorstOfPeriod);
      expect(worst?.equipmentId).toBe(early.equipmentId);
    });

    it('一方が「不明」（データなし）の区間は、判定できる設備の値を採る', async () => {
      const context = await setup();
      await addSecondSensor(context);
      await seed(context, [
        // 昨日: B だけにデータがある（A は不明）→ B の 22
        ...environmentOf(SENSOR_B_ID, 22, hoursAgo(20)),
        // 今日: A=40（異常）・B=22（正常）→ A
        ...environmentOf(SENSOR_ID, 40),
        ...environmentOf(SENSOR_B_ID, 22),
      ]);

      const series = await seriesOf(context, 'periodDays=7');

      const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
      expect(temperature?.points.slice(-2).map((point) => point.value)).toEqual([22, 40]);
      expect(temperature?.equipmentSeries[0]?.points.slice(-2).map((point) => point.value)).toEqual(
        [null, 40],
      );
    });

    it.each([
      ['ロボット', ROBOT_ID, 'harvestAccuracy'],
      ['センサー', SENSOR_ID, 'environmentalAdaptability'],
    ] as const)(
      '%sを直接選んだときは、設備ごとの系列が空',
      async (_label, equipmentId, viewpointId) => {
        const context = await setup();
        await addSecondSensor(context);
        await seed(context, [...environmentOf(SENSOR_ID, 40), ...environmentOf(SENSOR_B_ID, 22)]);

        const series = await seriesOf(
          context,
          `equipmentId=${equipmentId}&periodDays=7`,
          viewpointId,
        );

        expect(series.equipmentId).toBe(equipmentId);
        expect(series.metrics.length).toBeGreaterThan(0);
        expect(series.metrics.every((metric) => metric.equipmentSeries.length === 0)).toBe(true);
      },
    );

    it('短期（SHORT）の推移も、複数台のとき、最悪の設備の系列を採る', async () => {
      const context = await setup();
      await addSecondSensor(context);
      await seed(context, [...environmentOf(SENSOR_ID, 40), ...environmentOf(SENSOR_B_ID, 22)]);

      const series = await seriesOf(context, 'horizon=SHORT');

      expect(series.horizonUsed).toBe('SHORT');
      const temperature = series.metrics.find((metric) => metric.metricId === 'temperatureCelsius');
      expect(temperature?.points).toHaveLength(24);
      expect(
        temperature?.points.filter((point) => point.value !== null).map((p) => p.value),
      ).toEqual([40]);
      expect(temperature?.average).toBe(40);
      expect(temperature?.equipmentSeries.map((item) => item.isWorstOfPeriod)).toEqual([
        true,
        false,
      ]);
    });

    it('配下の設備が 1 つだけなら、設備ごとの系列は返さない（ハウスの系列は、その設備の値）', async () => {
      const context = await setup();
      await seed(context, environment(20));

      const series = await seriesOf(context, 'periodDays=7');

      expect(series.metrics.every((metric) => metric.equipmentSeries.length === 0)).toBe(true);
      expect(series.metrics[0]?.average).toBe(20);
    });
  });
});

describe('ダッシュボードのメトリクスごとの判定（UC-01。FR-6.2）', () => {
  it('主要メトリクスごとの判定（metricStatuses）を返し、評価前のカードは空', async () => {
    const context = await setup();
    const before = DashboardResponseSchema.parse((await get(context, '/dashboard')).body);
    await seed(context, [...environment(27).filter((row) => row.itemKey !== 'co2Ppm')]);

    const after = DashboardResponseSchema.parse((await get(context, '/dashboard')).body);

    expect(before.viewpoints.every((card) => Object.keys(card.metricStatuses).length === 0)).toBe(
      true,
    );
    const card = after.viewpoints.find((item) => item.viewpointId === 'environmentalAdaptability');
    expect(card?.metricStatuses).toEqual({
      temperatureCelsius: 'CAUTION',
      humidityPercent: 'NORMAL',
      illuminanceLux: 'NORMAL',
      co2Ppm: 'UNKNOWN',
    });
  });
});

describe('ダッシュボードの「現在」と「期間」（FR-5.6）', () => {
  /** 温度: 直近の値は 40℃（異常）、その前の 4 回は 20℃。期間（7 日）の平均は 24℃（正常）。 */
  async function seedSpike(context: Context): Promise<void> {
    await seed(context, [
      ...[2, 3, 4, 5].flatMap((hours) => environment(20, hoursAgo(hours))),
      ...environment(40, hoursAgo(1)),
    ]);
  }

  it('短期を持つ観点のカードは、「現在」（短期の評価。直近の値）と「期間」（選んだ期間の評価。平均）を、別々に返す', async () => {
    const context = await setup();
    await seedSpike(context);

    const dashboard = DashboardResponseSchema.parse((await get(context, '/dashboard')).body);

    const card = dashboard.viewpoints.find(
      (item) => item.viewpointId === 'environmentalAdaptability',
    );
    expect(card?.current).toMatchObject({
      status: 'ERROR',
      metrics: { temperatureCelsius: 40 },
      metricStatuses: { temperatureCelsius: 'ERROR' },
    });
    expect(card?.statuses.long).toBe('NORMAL');
    expect(card?.metrics.temperatureCelsius).toBe(24);
    expect(card?.current?.diagnosticMessage).toContain('温度');
    expect(card?.current?.recommendedAction).not.toBe('');
    // 「現在」の判定の範囲は、直近 24 時間
    expect(
      Date.parse(card?.current?.evaluatedTo ?? '') - Date.parse(card?.current?.evaluatedFrom ?? ''),
    ).toBe(DAY_MS);
    // 評価の時刻は、「現在」と「期間」で別に持つ
    expect(card?.current?.evaluatedAt).toBe(TEST_NOW.toISOString());
    expect(card?.evaluatedAt).toBe(TEST_NOW.toISOString());
  });

  it('短期を持たない観点（コスト効率）は、「現在」がない（null）。評価前のカードも、「現在」・評価日時がない', async () => {
    const context = await setup();
    const before = DashboardResponseSchema.parse((await get(context, '/dashboard')).body);
    await seedSpike(context);

    const after = DashboardResponseSchema.parse((await get(context, '/dashboard')).body);

    expect(
      before.viewpoints.every((card) => card.current === null && card.evaluatedAt === null),
    ).toBe(true);
    const costEfficiency = after.viewpoints.find((item) => item.viewpointId === 'costEfficiency');
    expect(costEfficiency?.current).toBeNull();
    expect(costEfficiency?.evaluatedAt).not.toBeNull();
  });

  it('観点の数は、「現在」と「期間」を、別々に数える（混ぜない）。短期を持たない観点は、「現在」の数に含めない', async () => {
    const context = await setup();
    await seedSpike(context);

    const dashboard = DashboardResponseSchema.parse((await get(context, '/dashboard')).body);

    const total = (counts: Record<string, number>) =>
      Object.values(counts).reduce((sum, count) => sum + count, 0);
    const countOf = (status: string, statuses: readonly string[]) =>
      statuses.filter((item) => item === status).length;
    const environmental = dashboard.viewpoints.find(
      (card) => card.viewpointId === 'environmentalAdaptability',
    );
    // 環境適応性は、「現在」は異常（直近 40℃）、「期間」は正常（平均 24℃）。それぞれの数に、それぞれの結果が入る
    expect([environmental?.current?.status, environmental?.statuses.long]).toEqual([
      'ERROR',
      'NORMAL',
    ]);
    expect(dashboard.currentSummary.ERROR).toBe(
      countOf(
        'ERROR',
        dashboard.viewpoints.flatMap((card) =>
          card.current === null ? [] : [card.current.status],
        ),
      ),
    );
    expect(dashboard.periodSummary.ERROR).toBe(
      countOf(
        'ERROR',
        dashboard.viewpoints.map((card) => card.statuses.long),
      ),
    );
    expect(dashboard.currentSummary.ERROR).toBeGreaterThanOrEqual(1);
    expect(total(dashboard.currentSummary)).toBe(
      dashboard.viewpoints.filter((card) => card.current !== null).length,
    );
    expect(total(dashboard.periodSummary)).toBe(dashboard.viewpoints.length);
    // 従来の「悪い方」の合成の件数（通知・連携の基準）は、そのまま
    expect(dashboard.summary.ERROR).toBe(
      dashboard.viewpoints.filter((card) => card.status === 'ERROR').length,
    );
  });
});

describe('観測値の一覧（元データ。GET /observations）', () => {
  async function withData() {
    const context = await setup();
    await seed(context, [
      ...environment(20, hoursAgo(1)),
      { equipmentId: ROBOT_ID, itemKey: 'harvestCount', value: 100, observedAt: hoursAgo(2) },
      {
        equipmentId: ROBOT_ID,
        itemKey: 'damagedFruitCount',
        value: 3,
        observedAt: hoursAgo(3),
        source: 'MANUAL',
      },
      {
        equipmentId: ROBOT_ID,
        itemKey: 'statusCode',
        value: 'HARVESTING',
        observedAt: hoursAgo(4),
      },
      {
        equipmentId: ROBOT_ID,
        itemKey: 'operatingHours',
        value: 1,
        observedAt: hoursAgo(5),
        quality: 'LATE',
      },
    ]);
    return context;
  }

  async function list(context: Context, query = '') {
    const { status, body } = await get(context, `/observations?${query}`);
    expect(status).toBe(200);
    return ObservationListResponseSchema.parse(body);
  }

  /** 値・カテゴリの順、キーワード検索で必須の期間（31 日以内）。データ（1〜5 時間前）を含む 7 日間。 */
  const PERIOD = `from=${encodeURIComponent(hoursAgo(7 * 24))}&to=${encodeURIComponent(hoursAgo(0))}`;

  it('設備を省略すると全設備、ハウスは配下のロボット・センサーを含み、ロボットはそのロボットのみ。新しい順', async () => {
    const context = await withData();

    const all = await list(context);
    const house = await list(context, `equipmentId=${FACILITY_ID}`);
    const robot = await list(context, `equipmentId=${ROBOT_ID}`);

    expect(all.items).toHaveLength(8);
    expect(house.items).toHaveLength(8);
    expect(robot.items).toHaveLength(4);
    expect(robot.items.every((item) => item.equipmentId === ROBOT_ID)).toBe(true);
    const times = all.items.map((item) => item.observedAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it('観点を指定すると、その観点の元データの項目だけを返す（環境適応性は環境の4項目、収穫精度は収穫の項目）', async () => {
    const context = await withData();

    const environmentRows = await list(context, 'viewpointId=environmentalAdaptability');
    const accuracyRows = await list(context, `viewpointId=harvestAccuracy&equipmentId=${ROBOT_ID}`);
    const dataUtilizationRows = await list(context, 'viewpointId=dataUtilization');

    expect(new Set(environmentRows.items.map((item) => item.itemKey))).toEqual(
      new Set(['temperatureCelsius', 'humidityPercent', 'illuminanceLux', 'co2Ppm']),
    );
    expect(new Set(accuracyRows.items.map((item) => item.itemKey))).toEqual(
      new Set(['harvestCount', 'damagedFruitCount']),
    );
    // 入力が集計値のみの観点（データ活用度合い）は、すべての観測値
    expect(dataUtilizationRows.items).toHaveLength(8);
  });

  it('カテゴリ・項目・取得元・期間で絞り込める（期間は両端を含む）', async () => {
    const context = await withData();

    expect((await list(context, 'category=ENVIRONMENT')).items).toHaveLength(4);
    expect((await list(context, 'itemKey=harvestCount')).items).toHaveLength(1);
    expect((await list(context, 'source=MANUAL')).items.map((item) => item.itemKey)).toEqual([
      'damagedFruitCount',
    ]);
    const ranged = await list(
      context,
      `from=${encodeURIComponent(hoursAgo(3))}&to=${encodeURIComponent(hoursAgo(2))}`,
    );
    expect(ranged.items.map((item) => item.itemKey).sort()).toEqual([
      'damagedFruitCount',
      'harvestCount',
    ]);
  });

  it.each([
    ['項目の表示名', '収穫数', ['harvestCount']],
    [
      'カテゴリの表示名',
      '環境情報',
      ['co2Ppm', 'humidityPercent', 'illuminanceLux', 'temperatureCelsius'],
    ],
    [
      '設備の名称',
      'テストセンサー',
      ['co2Ppm', 'humidityPercent', 'illuminanceLux', 'temperatureCelsius'],
    ],
    ['取得元の表示名', '手動', ['damagedFruitCount']],
    ['状態の表示名', '遅延', ['operatingHours']],
    ['値', '30000', ['illuminanceLux']],
    ['ステータスコードの名称', '収穫中', ['statusCode']],
    ['大文字・小文字を区別しない項目名', 'TEMPERATURECELSIUS', ['temperatureCelsius']],
  ])('キーワード（%s）で検索できる', async (_name, keyword, expectedItems) => {
    const context = await withData();

    const result = await list(context, `q=${encodeURIComponent(keyword)}&${PERIOD}`);

    expect(result.items.map((item) => item.itemKey).sort()).toEqual([...expectedItems].sort());
  });

  it('キーワードに一致するデータがなければ、空の一覧を返す。空白だけのキーワードは、絞り込まない', async () => {
    const context = await withData();

    expect(
      (await list(context, `q=%E5%AD%98%E5%9C%A8%E3%81%97%E3%81%AA%E3%81%84&${PERIOD}`)).items,
    ).toEqual([]);
    expect((await list(context, 'q=%20%20')).items).toHaveLength(8);
  });

  it.each([
    ['observedAt', 'asc', 'operatingHours'],
    // 同じ計測日時は、一意キーの順（項目名の昇順）で並べる
    ['observedAt', 'desc', 'co2Ppm'],
    ['value', 'desc', 'illuminanceLux'],
    ['value', 'asc', 'statusCode'],
    ['category', 'asc', 'co2Ppm'],
  ] as const)('並べ替え（%s・%s）の先頭は %s', async (sort, direction, firstItem) => {
    const context = await withData();

    const result = await list(
      context,
      sort === 'observedAt'
        ? `sort=${sort}&direction=${direction}`
        : `sort=${sort}&direction=${direction}&${PERIOD}`,
    );

    expect(result.items[0]?.itemKey).toBe(firstItem);
  });

  describe('並べ替え（値・カテゴリ）・キーワード検索は、期間（31 日以内）が必須', () => {
    const start = '2020-01-01T00:00:00.000Z';
    const end = (days: number, extraMs = 0) =>
      new Date(Date.parse(start) + days * 86_400_000 + extraMs).toISOString();
    const period = (to: string) => `from=${encodeURIComponent(start)}&to=${encodeURIComponent(to)}`;

    async function fieldsOf(context: Context, query: string) {
      const { status, body } = await get(context, `/observations?${query}`);
      expect(status).toBe(400);
      const error = (body as { error: { code: string; fields?: { name: string }[] } }).error;
      expect(error.code).toBe('VALIDATION_ERROR');
      return (error.fields ?? []).map((field) => field.name).sort();
    }

    it.each([
      ['値の順', 'sort=value'],
      ['カテゴリの順', 'sort=category'],
      ['キーワード', 'q=%E5%8F%8E%E7%A9%AB'],
    ])('%s で、期間（from・to）がなければ、400（項目ごとのエラーつき）', async (_name, query) => {
      const context = await withData();

      expect(await fieldsOf(context, query)).toEqual(['from', 'to']);
    });

    it('片方だけでも、400（指定していない方の項目のエラー）', async () => {
      const context = await withData();

      expect(await fieldsOf(context, `sort=value&from=${encodeURIComponent(start)}`)).toEqual([
        'to',
      ]);
      expect(await fieldsOf(context, `q=x&to=${encodeURIComponent(start)}`)).toEqual(['from']);
    });

    it('境界: ちょうど 31 日は、受け付ける。31 日と 1 ミリ秒は、400', async () => {
      const context = await withData();

      await list(context, `sort=value&${period(end(31))}`);
      expect(await fieldsOf(context, `sort=value&${period(end(31, 1))}`)).toEqual(['from', 'to']);
      expect(await fieldsOf(context, `q=x&${period(end(32))}`)).toEqual(['from', 'to']);
    });

    it('計測日時の順（既定）は、期間がなくても、全期間をページで送れる。空白だけのキーワードも、期間は不要', async () => {
      const context = await withData();

      expect((await list(context)).items).toHaveLength(8);
      expect((await list(context, 'sort=observedAt&direction=asc')).items).toHaveLength(8);
      expect((await list(context, 'q=%20%20')).items).toHaveLength(8);
      // 期間が 31 日を超えても、計測日時の順なら、受け付ける
      expect((await list(context, period(end(90)))).items).toHaveLength(0);
    });
  });

  describe('「問題あり」（有効でない: 欠損・遅延・不正）の絞り込みは、期間（31 日以内）が必須（SC-09-3）', () => {
    const start = '2020-01-01T00:00:00.000Z';
    const end = (days: number, extraMs = 0) =>
      new Date(Date.parse(start) + days * 86_400_000 + extraMs).toISOString();

    it('期間（from・to）がなければ、400（項目ごとのエラーつき）。片方だけでも、指定していない方の項目', async () => {
      const context = await withData();

      const none = await get(context, '/observations?problemOnly=true');
      const half = await get(
        context,
        `/observations?problemOnly=true&from=${encodeURIComponent(start)}`,
      );

      for (const [response, names] of [
        [none, ['from', 'to']],
        [half, ['to']],
      ] as const) {
        expect(response.status).toBe(400);
        const error = (response.body as { error: { code: string; fields?: { name: string }[] } })
          .error;
        expect(error.code).toBe('VALIDATION_ERROR');
        expect((error.fields ?? []).map((field) => field.name).sort()).toEqual(names);
      }
      // 期間がないときの案内は、「問題あり」の絞り込みを示す
      expect(JSON.stringify(none.body)).toContain('「問題あり」の絞り込みは、期間（31 日以内）');
    });

    it('境界: ちょうど 31 日は、受け付ける。31 日と 1 ミリ秒は、400', async () => {
      const context = await withData();
      const period = (to: string) =>
        `from=${encodeURIComponent(start)}&to=${encodeURIComponent(to)}`;

      await list(context, `problemOnly=true&${period(end(31))}`);
      const tooLong = await get(context, `/observations?problemOnly=true&${period(end(31, 1))}`);

      expect(tooLong.status).toBe(400);
    });

    it('「問題あり」の観測値だけを返す（遅延を含む）。指定しない・false なら、期間は不要で、すべて返す', async () => {
      const context = await withData();

      const problem = await list(context, `problemOnly=true&${PERIOD}`);
      const off = await list(context, 'problemOnly=false');
      const none = await list(context);
      const withCategory = await list(context, `problemOnly=true&category=HARVEST&${PERIOD}`);

      expect(problem.items.map((item) => [item.itemKey, item.quality])).toEqual([
        ['operatingHours', 'LATE'],
      ]);
      expect(off.items).toHaveLength(8);
      expect(none.items).toHaveLength(8);
      expect(withCategory.items).toEqual([]);
    });

    it('値の順の並べ替えとも組み合わせられる。不正な値（true・false 以外）は、400', async () => {
      const context = await withData();

      const sorted = await list(context, `problemOnly=true&sort=value&${PERIOD}`);
      const invalid = await get(context, `/observations?problemOnly=yes&${PERIOD}`);

      expect(sorted.items.map((item) => item.itemKey)).toEqual(['operatingHours']);
      expect(invalid.status).toBe(400);
    });
  });

  it('ページ分割（limit・cursor）で、全件を重複なく返す。不正なカーソルは 400', async () => {
    const context = await withData();

    const first = await list(context, 'limit=3');
    const second = await list(context, `limit=3&cursor=${first.nextCursor ?? ''}`);
    const third = await list(context, `limit=3&cursor=${second.nextCursor ?? ''}`);

    expect([first.items.length, second.items.length, third.items.length]).toEqual([3, 3, 2]);
    expect(first.nextCursor).not.toBeNull();
    expect(third.nextCursor).toBeNull();
    const keys = [...first.items, ...second.items, ...third.items].map(
      (item) => `${item.equipmentId}#${item.itemKey}`,
    );
    expect(new Set(keys).size).toBe(8);
    expect(await errorCodeOf(context, '/observations?cursor=not-a-cursor')).toBe(
      'VALIDATION_ERROR',
    );
  });

  it.each([
    ['存在しない設備', '/observations?equipmentId=NOT-EXIST', 'NOT_FOUND'],
    ['存在しない観点', '/observations?viewpointId=unknown', 'NOT_FOUND'],
    ['不正なカテゴリ', '/observations?category=UNKNOWN', 'VALIDATION_ERROR'],
    ['不正な日時', '/observations?from=yesterday', 'VALIDATION_ERROR'],
    ['不正な並べ替え', '/observations?sort=name', 'VALIDATION_ERROR'],
    ['範囲外の件数', '/observations?limit=0', 'VALIDATION_ERROR'],
  ])('%s は %s', async (_name, path, code) => {
    const context = await withData();

    expect(await errorCodeOf(context, path)).toBe(code);
  });

  it('論理削除した観測値は返さない', async () => {
    const context = await setup();
    await seed(context, [
      ...environment(20),
      {
        equipmentId: SENSOR_ID,
        itemKey: 'temperatureCelsius',
        value: 1,
        observedAt: hoursAgo(9),
        isDeleted: true,
      },
    ]);

    expect((await list(context, 'itemKey=temperatureCelsius')).items).toHaveLength(1);
  });
});
