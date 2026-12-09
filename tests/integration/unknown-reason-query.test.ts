/**
 * 「不明」の理由（`unknownReason`）と、「現在」の基準の時刻（`basisObservedAt`）・古いデータで判定したか（`basisStale`）を、API
 * （ダッシュボード・観点の詳細）で返す結合テスト（ADR-0028 の D-1）。以前に保存した結果（項目がない）の「不明」は、データ不足として返し、
 * `basisStale` の項目がない「現在」は、古くないもの（false）として返す。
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
 * 「期間の評価」の「不明」は、以前の保存（項目なし）。収穫精度の「現在」は、以前に保存した結果（収穫精度は、「現在」を持たなくなった）。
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

/** 環境適応性の「現在」を、古さの上限を超えた値（本日の記録）で判定した結果（注意。古いデータ）に差し替える。 */
async function setupStale(): Promise<TestContext> {
  const context = await setup();
  await context.container.repositories.evaluations.saveLatest(
    result('environmentalAdaptability', {
      horizon: 'SHORT',
      status: 'CAUTION',
      unknownReason: null,
      metrics: { temperatureCelsius: 30, humidityPercent: null },
      indicatorStatuses: { temperatureCelsius: 'CAUTION' },
      basisObservedAt: OBSERVED_AT,
      basisStale: true,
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
      // 項目がない保存（古くないもの）は、false として返す
      basisStale: false,
    });
  });

  it('古いデータで判定した「現在」: 状態は判定した状態（注意）で、`basisStale` は true。指標の判定の印も付く。状態の合成（悪い方）も、この状態を使う', async () => {
    const dashboard = await dashboardOf(await setupStale());

    const card = dashboard.viewpoints.find(
      (item) => item.viewpointId === 'environmentalAdaptability',
    );
    expect(card?.current).toMatchObject({
      status: 'CAUTION',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
      basisStale: true,
      metrics: { temperatureCelsius: 30 },
      metricStatuses: { temperatureCelsius: 'CAUTION' },
    });
    // 状態の合成（悪い方。通知・連携の基準）は、古いデータの判定も、新しいデータと同じに使う
    expect(card?.status).toBe('CAUTION');
    expect(card?.statuses).toEqual({ short: 'CAUTION', long: 'NORMAL' });
    // 「期間の評価」は、古いデータの項目を持たない
    expect(card).not.toHaveProperty('basisStale');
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
      basisStale: false,
    });
    // 「期間の評価」は、古いデータの項目を持たない
    expect(detail.long).not.toHaveProperty('basisStale');
    const speed = await detailOf(await setup(), 'harvestSpeed');
    expect(speed.short).toMatchObject({ unknownReason: 'BELOW_MIN_COUNT', basisObservedAt: null });
    expect(speed.long).toMatchObject({ unknownReason: 'BELOW_MIN_COUNT' });
  });

  it('古いデータで判定した「現在」: 判定した状態（注意）と、`basisStale`（true）・計測日時を返す。指標の判定も返す', async () => {
    const detail = await detailOf(await setupStale(), 'environmentalAdaptability');

    expect(detail.short).toMatchObject({
      status: 'CAUTION',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
      basisStale: true,
    });
    const temperature = detail.currentMetrics?.find((row) => row.metricId === 'temperatureCelsius');
    expect(temperature).toMatchObject({ value: 30, indicatorStatus: 'CAUTION' });
  });
});
