/**
 * ダッシュボードの応答に、悪い設備の名前（`worstEquipmentName`）を載せる結合テスト（Issue #606。推奨アクションの帯の「対象: 設備名」）。
 * カードの値は「期間」（長期の結果）から、`current` の値は「現在」（短期の結果）から取る。結果が持たない（以前の保存）・評価前のカードは null。
 */

import { describe, expect, it } from 'vitest';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import {
  DashboardResponseSchema,
  type EvaluationResult,
} from '@smart-farm/shared/schemas/evaluation';
import { FACILITY_ID } from '../support/builders.ts';
import { TEST_NOW, withEquipment, type TestContext } from '../support/test-context.ts';

const MINUTE_MS = 60_000;
const EVALUATED_AT = new Date(TEST_NOW.getTime() - MINUTE_MS).toISOString();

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
 * 保存済みの結果（手で作る）。収穫速度: 「現在」「期間」とも設備名あり（別の名前）。環境適応性: 「現在」は名前なし（null）、「期間」は以前の保存（項目なし）。
 * 収穫精度は、「期間」の結果と、以前に保存した「現在」の結果（収穫精度は、「現在」を持たなくなった。#619 の論点 1。読む側が無視する）。
 */
async function setup(): Promise<TestContext> {
  const context = await withEquipment();
  const { evaluations } = context.container.repositories;
  await evaluations.saveLatest(
    result('harvestAccuracy', {
      horizon: 'SHORT',
      status: 'ERROR',
      worstEquipmentName: '収穫ロボット2',
    }),
  );
  await evaluations.saveLatest(
    result('harvestAccuracy', {
      horizon: 'LONG',
      status: 'CAUTION',
      worstEquipmentName: '収穫ロボット1',
    }),
  );
  await evaluations.saveLatest(
    result('harvestSpeed', {
      horizon: 'SHORT',
      status: 'CAUTION',
      worstEquipmentName: '収穫ロボット2',
    }),
  );
  await evaluations.saveLatest(
    result('harvestSpeed', {
      horizon: 'LONG',
      status: 'ERROR',
      worstEquipmentName: '収穫ロボット1',
    }),
  );
  await evaluations.saveLatest(
    result('environmentalAdaptability', {
      horizon: 'SHORT',
      status: 'CAUTION',
      worstEquipmentName: null,
    }),
  );
  await evaluations.saveLatest(
    result('environmentalAdaptability', { horizon: 'LONG', status: 'NORMAL' }),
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

describe('ダッシュボード: 悪い設備の名前（#606）', () => {
  it('カードには「期間」（長期の結果）の設備名、current には「現在」（短期の結果）の設備名を返す', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestSpeed');
    expect(card?.worstEquipmentName).toBe('収穫ロボット1');
    expect(card?.current?.worstEquipmentName).toBe('収穫ロボット2');
  });

  it('以前に保存した、収穫精度の「現在」（短期）の結果は、無視する（current は null。カードは、「期間」の結果）', async () => {
    const dashboard = await dashboardOf(await setup());

    const accuracy = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestAccuracy');
    expect(accuracy?.current).toBeNull();
    expect(accuracy?.statuses).toEqual({ short: null, long: 'CAUTION' });
    expect(accuracy?.worstEquipmentName).toBe('収穫ロボット1');
    // 内訳（現在の件数）にも、数えない
    expect(dashboard.currentSummary.ERROR).toBe(0);
  });

  it('結果が設備名を持たない（null・以前の保存で項目がない）ときは、null を返す。短期の結果がないカードの current は null', async () => {
    const dashboard = await dashboardOf(await setup());

    const environment = dashboard.viewpoints.find(
      (item) => item.viewpointId === 'environmentalAdaptability',
    );
    expect(environment?.worstEquipmentName).toBeNull();
    expect(environment?.current?.worstEquipmentName).toBeNull();
    const accuracy = dashboard.viewpoints.find((item) => item.viewpointId === 'harvestAccuracy');
    expect(accuracy?.current).toBeNull();
    const durability = dashboard.viewpoints.find((item) => item.viewpointId === 'durability');
    expect(durability?.current).toBeNull();
  });

  it('評価前のカード（NOT_EVALUATED）は、null', async () => {
    const dashboard = await dashboardOf(await setup());

    const card = dashboard.viewpoints.find((item) => item.viewpointId === 'safety');
    expect(card).toMatchObject({ status: 'UNKNOWN', worstEquipmentName: null, current: null });
  });
});
