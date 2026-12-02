/**
 * 「不明」の理由（`unknownReason`）と、「現在」の基準の時刻（`basisObservedAt`）を、API（ダッシュボード・観点の詳細）で返す結合テスト
 * （Issue #608。ADR-0028 の D-1）。以前に保存した結果（項目がない）の「不明」は、データ不足として返す。
 */

import { describe, expect, it } from 'vitest';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import {
  DashboardResponseSchema,
  ViewpointDetailResponseSchema,
  type EvaluationResult,
} from '@smart-farm/shared/schemas/evaluation';
import { FACILITY_ID } from '../support/builders.ts';
import { TEST_NOW, withEquipment, type TestContext } from '../support/test-context.ts';

const MINUTE_MS = 60_000;
const EVALUATED_AT = new Date(TEST_NOW.getTime() - MINUTE_MS).toISOString();
const OBSERVED_AT = new Date(TEST_NOW.getTime() - 2 * MINUTE_MS).toISOString();

function result(
  viewpointId: ViewpointId,
  overrides: Partial<EvaluationResult> & Pick<EvaluationResult, 'horizon' | 'status'>,
): EvaluationResult {
  return {
    equipmentId: FACILITY_ID,
    viewpointId,
    periodDays: overrides.horizon === 'LONG' ? 7 : null,
    metrics: {},
    indicatorStatuses: {},
    statusDetail: null,
    diagnosticMessage: `${viewpointId}の診断`,
    recommendedAction: `${viewpointId}の推奨アクション`,
    criteriaVersion: 'DEFAULT',
    isCustomCriteria: false,
    evaluatedFrom: new Date(TEST_NOW.getTime() - 24 * 60 * MINUTE_MS).toISOString(),
    evaluatedTo: EVALUATED_AT,
    evaluatedAt: EVALUATED_AT,
    ...overrides,
  };
}

/**
 * 保存済みの結果（手で作る）。収穫速度の「現在」は待てば解消する理由（累積が 0 で比が算出できない）、環境適応性の「現在」は最新の値、
 * 「期間の評価」の「不明」は、以前の保存（項目なし）。収穫精度の「現在」は、以前に保存した結果（収穫精度は、「現在」を持たなくなった。#619 の論点 1）。
 */
async function setup(): Promise<TestContext> {
  const context = await withEquipment();
  const { evaluations } = context.container.repositories;
  await evaluations.saveLatest(
    result('harvestAccuracy', {
      horizon: 'SHORT',
      status: 'UNKNOWN',
      unknownReason: 'BELOW_MIN_COUNT',
      basisObservedAt: null,
    }),
  );
  await evaluations.saveLatest(result('harvestAccuracy', { horizon: 'LONG', status: 'UNKNOWN' }));
  await evaluations.saveLatest(
    result('harvestSpeed', {
      horizon: 'SHORT',
      status: 'UNKNOWN',
      unknownReason: 'BELOW_MIN_COUNT',
      basisObservedAt: null,
    }),
  );
  await evaluations.saveLatest(
    result('environmentalAdaptability', {
      horizon: 'SHORT',
      status: 'NORMAL',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
    }),
  );
  await evaluations.saveLatest(
    result('environmentalAdaptability', { horizon: 'LONG', status: 'NORMAL', unknownReason: null }),
  );
  await evaluations.saveLatest(
    result('harvestSpeed', {
      horizon: 'LONG',
      status: 'UNKNOWN',
      unknownReason: 'BELOW_MIN_COUNT',
    }),
  );
  await evaluations.saveLatest(
    result('operability', { horizon: 'LONG', status: 'NORMAL', unknownReason: null }),
  );
  return context;
}

/** 環境適応性の「現在」を、古さの上限を超えて、本日の最新の値を表示用に返した結果（状態は不明のまま。判定の印はない。#619 の論点 7）に差し替える。 */
async function setupStale(): Promise<TestContext> {
  const context = await setup();
  await context.container.repositories.evaluations.saveLatest(
    result('environmentalAdaptability', {
      horizon: 'SHORT',
      status: 'UNKNOWN',
      unknownReason: 'DATA_SHORTAGE',
      metrics: { temperatureCelsius: 20, humidityPercent: null },
      indicatorStatuses: {},
      basisObservedAt: OBSERVED_AT,
    }),
  );
  return context;
}

async function dashboardOf(context: TestContext) {
  const response = await context.request(
    `/dashboard?equipmentId=${FACILITY_ID}&horizon=LONG&periodDays=7`,
  );
  expect(response.status).toBe(200);
  return DashboardResponseSchema.parse(await response.json());
}

async function detailOf(context: TestContext, viewpointId: ViewpointId) {
  const response = await context.request(
    `/viewpoints/${viewpointId}?equipmentId=${FACILITY_ID}&horizon=LONG&periodDays=7`,
  );
  expect(response.status).toBe(200);
  return ViewpointDetailResponseSchema.parse(await response.json());
}

describe('ダッシュボード: 「不明」の理由と、「現在」の基準の時刻', () => {
  it('「現在」に、「不明」の理由（待てば解消する）を返す。基準の時刻は、使った値がないので null', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestSpeed');
    expect(card?.current).toMatchObject({
      status: 'UNKNOWN',
      unknownReason: 'BELOW_MIN_COUNT',
      basisObservedAt: null,
    });
  });

  it('以前に保存した、収穫精度の「現在」の結果（件数不足の「不明」）は、無視する（current は null）', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestAccuracy');
    expect(card?.current).toBeNull();
    expect(card?.statuses.short).toBeNull();
  });

  it('「現在」に、使った最新の値の計測日時を返す。「不明」でなければ、理由は null', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find(
      (item) => item.viewpointId === 'environmentalAdaptability',
    );
    expect(card?.current).toMatchObject({
      status: 'NORMAL',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
    });
  });

  it('古さの上限を超えた「現在」: 状態は「不明」（データ不足）のまま、表示用の値（判定の印なし）と、その計測日時を返す。通知・内訳が使う状態は、「不明」のまま', async () => {
    const dashboard = await dashboardOf(await setupStale());

    const card = dashboard.viewpoints.find(
      (item) => item.viewpointId === 'environmentalAdaptability',
    );
    expect(card?.current).toMatchObject({
      status: 'UNKNOWN',
      unknownReason: 'DATA_SHORTAGE',
      basisObservedAt: OBSERVED_AT,
      metrics: { temperatureCelsius: 20 },
      metricStatuses: {},
    });
    // 「期間の評価」の判定・状態の合成（不明を除く悪い方）は、変わらない
    expect(card?.status).toBe('NORMAL');
    expect(card?.statuses).toEqual({ short: 'UNKNOWN', long: 'NORMAL' });
    expect(dashboard.currentSummary.UNKNOWN).toBeGreaterThan(0);
  });

  it('「期間の評価」の区画に、理由を返す。以前の保存（項目がない）の「不明」は、データ不足', async () => {
    const dashboard = await dashboardOf(await setup());

    const accuracy = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestAccuracy');
    expect(accuracy).toMatchObject({ unknownReason: 'DATA_SHORTAGE', basisObservedAt: null });
    const speed = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestSpeed');
    expect(speed).toMatchObject({ unknownReason: 'BELOW_MIN_COUNT' });
    const operability = dashboard.viewpoints.find((item) => item.viewpointId === 'operability');
    expect(operability).toMatchObject({ status: 'NORMAL', unknownReason: null });
  });

  it('まだ評価していない観点の「不明」は、データ不足', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find((item) => item.viewpointId === 'safety');
    expect(card).toMatchObject({ status: 'UNKNOWN', unknownReason: 'DATA_SHORTAGE' });
  });
});

describe('観点の詳細: 「不明」の理由と、「現在」の基準の時刻', () => {
  it('診断の「現在」「期間の評価」に、理由と基準の時刻を返す（以前の保存の「不明」は、データ不足）', async () => {
    const detail = await detailOf(await setup(), 'harvestAccuracy');

    // 収穫精度は、「現在」を持たない。以前に保存した「現在」の結果は、使わない
    expect(detail.hasShortHorizon).toBe(false);
    expect(detail.short).toBeNull();
    expect(detail.currentMetrics).toBeNull();
    expect(detail.long).toMatchObject({ unknownReason: 'DATA_SHORTAGE', basisObservedAt: null });
    expect(detail.selected).toMatchObject({ unknownReason: 'DATA_SHORTAGE' });
  });

  it('「現在」の基準の時刻（最新の値の計測日時）と、「不明」でない結果の理由（null）を返す', async () => {
    const detail = await detailOf(await setup(), 'environmentalAdaptability');

    expect(detail.short).toMatchObject({
      status: 'NORMAL',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
    });
    const speed = await detailOf(await setup(), 'harvestSpeed');
    expect(speed.short).toMatchObject({ unknownReason: 'BELOW_MIN_COUNT', basisObservedAt: null });
    expect(speed.long).toMatchObject({ unknownReason: 'BELOW_MIN_COUNT' });
  });

  it('古さの上限を超えた「現在」: 表示用の値と計測日時を返す。指標の判定は null（判定の印なし）で、状態は「不明」', async () => {
    const detail = await detailOf(await setupStale(), 'environmentalAdaptability');

    expect(detail.short).toMatchObject({
      status: 'UNKNOWN',
      unknownReason: 'DATA_SHORTAGE',
      basisObservedAt: OBSERVED_AT,
    });
    const temperature = detail.currentMetrics?.find((row) => row.metricId === 'temperatureCelsius');
    expect(temperature).toMatchObject({ value: 20, indicatorStatus: null });
  });
});
