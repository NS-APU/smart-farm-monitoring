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

/** 保存済みの結果（手で作る）。収穫精度の「現在」は件数不足、収穫速度の「現在」は最新の値、「期間の評価」の「不明」は、以前の保存（項目なし）。 */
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
      status: 'NORMAL',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
    }),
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
  it('「現在」に、「不明」の理由（件数不足）を返す。基準の時刻は、使った値がないので null', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestAccuracy');
    expect(card?.current).toMatchObject({
      status: 'UNKNOWN',
      unknownReason: 'BELOW_MIN_COUNT',
      basisObservedAt: null,
    });
  });

  it('「現在」に、使った最新の値の計測日時を返す。「不明」でなければ、理由は null', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestSpeed');
    expect(card?.current).toMatchObject({
      status: 'NORMAL',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
    });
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

    expect(detail.short).toMatchObject({ unknownReason: 'BELOW_MIN_COUNT', basisObservedAt: null });
    expect(detail.long).toMatchObject({ unknownReason: 'DATA_SHORTAGE', basisObservedAt: null });
    expect(detail.selected).toMatchObject({ unknownReason: 'DATA_SHORTAGE' });
  });

  it('「現在」の基準の時刻（最新の値の計測日時）と、「不明」でない結果の理由（null）を返す', async () => {
    const detail = await detailOf(await setup(), 'harvestSpeed');

    expect(detail.short).toMatchObject({
      status: 'NORMAL',
      unknownReason: null,
      basisObservedAt: OBSERVED_AT,
    });
    expect(detail.long).toMatchObject({ unknownReason: 'BELOW_MIN_COUNT' });
  });
});
