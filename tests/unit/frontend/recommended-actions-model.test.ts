/**
 * 推奨アクションの帯（ADR-0028 の D-2）の、項目の選び方（純粋な部分）の単体テスト。
 * 対象は全観点（10 観点。「現在」を持たない観点は、「期間の評価」だけ）の異常・注意。
 * 観点ごとに 1 項目で、「現在」と「期間の評価」のうち悪い方（不明を除く。同じ悪さなら「現在」）。
 * 並び順は異常 → 注意、同じ状態の中では表示順（観点の表示順）。不明の観点（判定できていない観点）は、全観点を対象に、項目にせず、観点名を別に返す。
 */

import { describe, expect, it } from 'vitest';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import { VIEWPOINT_IDS, VIEWPOINTS } from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointCard } from '@smart-farm/shared/schemas/evaluation';
import { buildRecommendedActions } from '../../../src/frontend/components/recommended-actions-model.ts';
import { card, currentResult } from '../../support/frontend.ts';

const NAMES = {
  harvestSpeed: '収穫速度',
  environmentalAdaptability: '環境適応性',
} as const;

/**
 * 重点 2 観点のカード。`long`（期間の評価）と `current`（現在。null は、評価なし）を指定する。
 * 推奨アクションは、どちらの評価のものか分かるように、評価ごとに違う文にする。
 */
function keyCard(
  viewpointId: keyof typeof NAMES,
  long: EvaluationStatus,
  current: EvaluationStatus | null,
  names: { readonly long?: string | null; readonly current?: string | null } = {},
): ViewpointCard {
  return card({
    viewpointId,
    name: NAMES[viewpointId],
    status: long,
    statuses: { short: current, long },
    recommendedAction: `${NAMES[viewpointId]}・期間の推奨アクション`,
    worstEquipmentName: names.long ?? null,
    current:
      current === null
        ? null
        : currentResult({
            status: current,
            recommendedAction: `${NAMES[viewpointId]}・現在の推奨アクション`,
            worstEquipmentName: names.current ?? null,
          }),
  });
}

/** 「現在」を持たない観点のカード（期間の評価が異常）。 */
const safetyError = (): ViewpointCard =>
  card({
    viewpointId: 'safety',
    name: '安全性',
    status: 'ERROR',
    statuses: { short: null, long: 'ERROR' },
  });

describe('対象と評価の選び方', () => {
  it('異常・注意の観点だけを項目にする。正常は項目にしない。「現在」を持たない観点（安全性など）も、異常なら項目にする', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'CAUTION', 'NORMAL'),
      keyCard('environmentalAdaptability', 'NORMAL', 'NORMAL'),
      safetyError(),
    ]);

    expect(items.map((item) => item.viewpointId)).toEqual(['safety', 'harvestSpeed']);
  });

  it('「現在」を持たない観点（収穫精度・満足度など）は、「期間の評価」が異常・注意なら、項目になる（評価は「期間の評価」）', () => {
    const accuracy = card({
      viewpointId: 'harvestAccuracy',
      name: '収穫精度',
      status: 'ERROR',
      statuses: { short: 'ERROR', long: 'ERROR' },
      recommendedAction: '収穫精度・期間の推奨アクション',
      current: null,
    });
    const satisfaction = card({
      viewpointId: 'satisfaction',
      name: '満足度',
      status: 'CAUTION',
      statuses: { short: null, long: 'CAUTION' },
      recommendedAction: '満足度・期間の推奨アクション',
    });

    const { items } = buildRecommendedActions([satisfaction, accuracy]);

    expect(items).toMatchObject([
      {
        viewpointId: 'harvestAccuracy',
        name: '収穫精度',
        status: 'ERROR',
        scope: 'period',
        recommendedAction: '収穫精度・期間の推奨アクション',
      },
      {
        viewpointId: 'satisfaction',
        name: '満足度',
        status: 'CAUTION',
        scope: 'period',
        recommendedAction: '満足度・期間の推奨アクション',
      },
    ]);
  });

  it('「現在」と「期間の評価」のうち、悪い方を選ぶ（異常 > 注意）。項目の状態・評価・推奨アクションは、選んだ評価のもの', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'CAUTION', 'ERROR'),
      keyCard('environmentalAdaptability', 'ERROR', 'CAUTION'),
    ]);

    expect(items).toMatchObject([
      {
        viewpointId: 'harvestSpeed',
        status: 'ERROR',
        scope: 'current',
        recommendedAction: '収穫速度・現在の推奨アクション',
      },
      {
        viewpointId: 'environmentalAdaptability',
        status: 'ERROR',
        scope: 'period',
        recommendedAction: '環境適応性・期間の推奨アクション',
      },
    ]);
  });

  it('同じ悪さなら、「現在」を選ぶ（異常どうしも、注意どうしも）', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'ERROR', 'ERROR'),
      keyCard('environmentalAdaptability', 'CAUTION', 'CAUTION'),
    ]);

    expect(items.map((item) => [item.status, item.scope])).toEqual([
      ['ERROR', 'current'],
      ['CAUTION', 'current'],
    ]);
  });

  it('「不明」は、比べる対象から除く（不明の「現在」があっても、注意の「期間の評価」を選ぶ。逆も同じ）', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'CAUTION', 'UNKNOWN'),
      keyCard('environmentalAdaptability', 'UNKNOWN', 'ERROR'),
    ]);

    expect(items.map((item) => [item.viewpointId, item.status, item.scope])).toEqual([
      ['environmentalAdaptability', 'ERROR', 'current'],
      ['harvestSpeed', 'CAUTION', 'period'],
    ]);
  });

  it('「現在」がない（null）観点は、「期間の評価」だけで選ぶ。どちらも正常なら、項目にしない', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'ERROR', null),
      keyCard('environmentalAdaptability', 'NORMAL', 'NORMAL'),
    ]);

    expect(items.map((item) => [item.viewpointId, item.scope])).toEqual([
      ['harvestSpeed', 'period'],
    ]);
  });

  it('観点名は、カードの名前。1 つの観点につき、項目は 1 つ（現在・期間の両方が異常でも）', () => {
    const { items } = buildRecommendedActions([keyCard('harvestSpeed', 'ERROR', 'ERROR')]);

    expect(items).toHaveLength(1);
    expect(items[0]?.name).toBe('収穫速度');
  });
});

describe('並び順', () => {
  it('異常 → 注意の順。同じ状態の中では、表示順（収穫速度 → 環境適応性）。カードの渡された順に依らない', () => {
    const sameStatus = buildRecommendedActions([
      keyCard('environmentalAdaptability', 'CAUTION', 'NORMAL'),
      keyCard('harvestSpeed', 'CAUTION', 'NORMAL'),
    ]);
    const mixed = buildRecommendedActions([
      keyCard('harvestSpeed', 'CAUTION', 'NORMAL'),
      keyCard('environmentalAdaptability', 'ERROR', 'NORMAL'),
    ]);

    expect(sameStatus.items.map((item) => [item.viewpointId, item.status])).toEqual([
      ['harvestSpeed', 'CAUTION'],
      ['environmentalAdaptability', 'CAUTION'],
    ]);
    expect(mixed.items.map((item) => [item.viewpointId, item.status])).toEqual([
      ['environmentalAdaptability', 'ERROR'],
      ['harvestSpeed', 'CAUTION'],
    ]);
  });

  it('件数の上限は設けない（2 観点とも異常なら、2 項目。表示順）', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'ERROR', 'ERROR'),
      keyCard('environmentalAdaptability', 'ERROR', 'ERROR'),
    ]);

    expect(items.map((item) => item.viewpointId)).toEqual([
      'harvestSpeed',
      'environmentalAdaptability',
    ]);
  });
});

describe('全観点', () => {
  /** 10 観点すべてのカード（`long` と、「現在」を持つ観点の `current` を、同じ状態にする）。 */
  const allCards = (status: EvaluationStatus): ViewpointCard[] =>
    VIEWPOINTS.map((viewpoint) =>
      card({
        viewpointId: viewpoint.id,
        name: viewpoint.name,
        status,
        statuses: { short: null, long: status },
        current: null,
      }),
    );

  it('10 観点すべてが異常なら、10 項目になる（上限なし）。並びは観点の表示順。カードの渡された順に依らない', () => {
    const { items } = buildRecommendedActions(allCards('ERROR').toReversed());

    expect(items.map((item) => item.viewpointId)).toEqual(VIEWPOINT_IDS);
  });

  it('異常 → 注意 → 表示順。注意の観点が表示順で先でも、異常が先に並ぶ', () => {
    const { items } = buildRecommendedActions([
      card({
        viewpointId: 'harvestAccuracy',
        name: '収穫精度',
        status: 'CAUTION',
        statuses: { short: null, long: 'CAUTION' },
      }),
      card({
        viewpointId: 'satisfaction',
        name: '満足度',
        status: 'ERROR',
        statuses: { short: null, long: 'ERROR' },
      }),
      card({
        viewpointId: 'safety',
        name: '安全性',
        status: 'CAUTION',
        statuses: { short: null, long: 'CAUTION' },
      }),
      card({
        viewpointId: 'operability',
        name: '操作性',
        status: 'ERROR',
        statuses: { short: null, long: 'ERROR' },
      }),
    ]);

    expect(items.map((item) => [item.viewpointId, item.status])).toEqual([
      ['operability', 'ERROR'],
      ['satisfaction', 'ERROR'],
      ['harvestAccuracy', 'CAUTION'],
      ['safety', 'CAUTION'],
    ]);
  });

  it('10 観点すべてが正常なら、項目も不明もない。すべて不明なら、10 観点の名前を表示順に返す', () => {
    expect(buildRecommendedActions(allCards('NORMAL'))).toEqual({ items: [], unknownNames: [] });
    expect(buildRecommendedActions(allCards('UNKNOWN').toReversed())).toEqual({
      items: [],
      unknownNames: VIEWPOINTS.map((viewpoint) => viewpoint.name),
    });
  });
});

describe('設備名', () => {
  it('選んだ評価の設備名を持つ（現在は current の、期間は card の）。選ばなかった評価の設備名は、使わない', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'CAUTION', 'ERROR', { current: 'ロボット2', long: 'ロボット1' }),
      keyCard('environmentalAdaptability', 'ERROR', 'CAUTION', {
        current: 'ロボット2',
        long: 'ロボット1',
      }),
    ]);

    expect(items.map((item) => [item.scope, item.equipmentName])).toEqual([
      ['current', 'ロボット2'],
      ['period', 'ロボット1'],
    ]);
  });

  it('設備名がない（null・項目がない・空の文字）ときは、null', () => {
    const omitted: ViewpointCard = keyCard('harvestSpeed', 'ERROR', null);
    delete omitted.worstEquipmentName;
    const empty = keyCard('environmentalAdaptability', 'ERROR', null, { long: '' });

    const { items } = buildRecommendedActions([omitted, empty]);

    expect(items.map((item) => item.equipmentName)).toEqual([null, null]);
  });
});

describe('判定できていない観点（不明）', () => {
  it('「期間の評価」が不明で、「現在」が不明または評価なし（null）の観点の名前を、表示順に返す（項目にはしない）', () => {
    const result = buildRecommendedActions([
      keyCard('harvestSpeed', 'UNKNOWN', 'UNKNOWN'),
      keyCard('environmentalAdaptability', 'UNKNOWN', null),
    ]);

    expect(result.items).toEqual([]);
    expect(result.unknownNames).toEqual(['収穫速度', '環境適応性']);
  });

  it('どちらかが正常なら、不明の観点に数えない（正常な観点は、添えない）。異常・注意の観点も、数えない', () => {
    const result = buildRecommendedActions([
      keyCard('harvestSpeed', 'UNKNOWN', 'NORMAL'),
      keyCard('environmentalAdaptability', 'UNKNOWN', 'CAUTION'),
    ]);

    expect(result.unknownNames).toEqual([]);
    expect(result.items.map((item) => item.viewpointId)).toEqual(['environmentalAdaptability']);
  });

  it('項目があっても、不明の観点名は、返す（画面は、0 件のときだけ添える）', () => {
    const result = buildRecommendedActions([
      keyCard('harvestSpeed', 'ERROR', 'NORMAL'),
      keyCard('environmentalAdaptability', 'UNKNOWN', null),
    ]);

    expect(result.items).toHaveLength(1);
    expect(result.unknownNames).toEqual(['環境適応性']);
  });

  it('「現在」を持たない観点（満足度など）も、「期間の評価」が不明なら、不明の観点に数える。正常・注意なら、数えない', () => {
    const viewpoint = (
      viewpointId: 'satisfaction' | 'dataUtilization' | 'harvestAccuracy',
      name: string,
      long: EvaluationStatus,
    ): ViewpointCard =>
      card({ viewpointId, name, status: long, statuses: { short: null, long }, current: null });

    const result = buildRecommendedActions([
      viewpoint('harvestAccuracy', '収穫精度', 'UNKNOWN'),
      viewpoint('dataUtilization', 'データ活用度合い', 'NORMAL'),
      viewpoint('satisfaction', '満足度', 'UNKNOWN'),
    ]);

    expect(result.items).toEqual([]);
    expect(result.unknownNames).toEqual(['収穫精度', '満足度']);
  });

  it('評価前のカード（期間が不明・現在がない）は、不明の観点', () => {
    const result = buildRecommendedActions([keyCard('environmentalAdaptability', 'UNKNOWN', null)]);

    expect(result.unknownNames).toEqual(['環境適応性']);
  });
});

describe('カードがない観点', () => {
  it('カードが渡されなかった観点は、項目にも不明にも数えない。カードが 0 件なら、空', () => {
    expect(buildRecommendedActions([])).toEqual({ items: [], unknownNames: [] });
    expect(buildRecommendedActions([safetyError()]).unknownNames).toEqual([]);
  });
});
