/**
 * 推奨アクションの帯（Issue #606。ADR-0028 の D-2。#602 の論点 5）の、項目の選び方（純粋な部分）の単体テスト。
 * 対象は重点 2 観点（収穫速度・環境適応性。収穫精度は、「現在」を持たないため対象外。#619 の論点 1）の異常・注意だけ。
 * 観点ごとに 1 項目で、「現在」と「期間の評価」のうち悪い方（不明を除く。同じ悪さなら「現在」）。
 * 並び順は異常 → 注意、同じ状態の中では表示順。不明の観点（判定できていない観点）は、項目にせず、観点名を別に返す。
 */

import { describe, expect, it } from 'vitest';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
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

/** 重点でない観点のカード（異常でも、項目にしない）。 */
const safetyError = (): ViewpointCard =>
  card({
    viewpointId: 'safety',
    name: '安全性',
    status: 'ERROR',
    statuses: { short: null, long: 'ERROR' },
  });

describe('対象と評価の選び方', () => {
  it('重点 2 観点のうち、異常・注意のものだけを項目にする。正常は項目にしない。重点でない観点は、異常でも項目にしない', () => {
    const { items } = buildRecommendedActions([
      keyCard('harvestSpeed', 'CAUTION', 'NORMAL'),
      keyCard('environmentalAdaptability', 'NORMAL', 'NORMAL'),
      safetyError(),
    ]);

    expect(items.map((item) => item.viewpointId)).toEqual(['harvestSpeed']);
  });

  it('収穫精度は、「期間の評価」が異常でも、項目にしない（重点観点ではない。カードの current が、以前に保存した結果であっても、同じ）。不明にも数えない', () => {
    const accuracy = card({
      viewpointId: 'harvestAccuracy',
      name: '収穫精度',
      status: 'ERROR',
      statuses: { short: 'ERROR', long: 'ERROR' },
      current: currentResult({ status: 'ERROR' }),
    });

    expect(buildRecommendedActions([accuracy])).toEqual({ items: [], unknownNames: [] });
    expect(
      buildRecommendedActions([
        { ...accuracy, status: 'UNKNOWN', statuses: { short: null, long: 'UNKNOWN' } },
        keyCard('harvestSpeed', 'NORMAL', 'NORMAL'),
      ]),
    ).toEqual({ items: [], unknownNames: [] });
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

  it('評価前のカード（期間が不明・現在がない）は、不明の観点', () => {
    const result = buildRecommendedActions([keyCard('environmentalAdaptability', 'UNKNOWN', null)]);

    expect(result.unknownNames).toEqual(['環境適応性']);
  });
});

describe('カードがない観点', () => {
  it('重点 2 観点のカードが渡されなければ、その観点は、項目にも不明にも数えない。カードが 0 件なら、空', () => {
    expect(buildRecommendedActions([])).toEqual({ items: [], unknownNames: [] });
    expect(buildRecommendedActions([safetyError()])).toEqual({ items: [], unknownNames: [] });
  });
});
