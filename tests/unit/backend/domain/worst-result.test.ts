import { describe, expect, it } from 'vitest';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { EvaluationResult } from '@smart-farm/shared/schemas/evaluation';
import {
  aggregateWorstResults,
  type MemberResults,
} from '../../../../src/backend/domain/evaluation/worst-result.ts';

const HOUSE = toEquipmentId('HOUSE-W');
const NOW = new Date('2026-10-09T03:00:00Z');

function result(
  equipmentId: string,
  status: EvaluationStatus,
  overrides: Partial<EvaluationResult> = {},
): EvaluationResult {
  return {
    equipmentId: toEquipmentId(equipmentId),
    viewpointId: 'harvestAccuracy',
    horizon: 'SHORT',
    periodDays: null,
    status,
    metrics: { marketableFruitRatePercent: status === 'ERROR' ? 70 : 95 },
    indicatorStatuses: { marketableFruitRatePercent: status },
    statusDetail: null,
    diagnosticMessage: `収穫精度: ${status}（${equipmentId}）`,
    recommendedAction: `行動（${equipmentId}）`,
    criteriaVersion: 'DEFAULT',
    isCustomCriteria: false,
    evaluatedFrom: '2026-10-08T03:00:00.000Z',
    evaluatedTo: '2026-10-09T03:00:00.000Z',
    evaluatedAt: '2026-10-09T02:59:00.000Z',
    ...overrides,
  };
}

function member(name: string, results: EvaluationResult[]): MemberResults {
  return { equipmentName: name, results };
}

function aggregate(members: MemberResults[]) {
  return aggregateWorstResults({ equipmentId: HOUSE, members, evaluatedAt: NOW });
}

describe('ハウスの結果: 配下の設備の最も悪い結果（D-19）', () => {
  it('最も悪い設備の結果を採り、どの設備かを診断メッセージの先頭に示す。メトリクス・推奨アクションも、その設備のもの', () => {
    const [house] = aggregate([
      member('収穫ロボット1', [result('R1', 'NORMAL')]),
      member('収穫ロボット2', [result('R2', 'ERROR')]),
    ]);

    expect(house).toMatchObject({
      equipmentId: HOUSE,
      viewpointId: 'harvestAccuracy',
      horizon: 'SHORT',
      status: 'ERROR',
      metrics: { marketableFruitRatePercent: 70 },
      recommendedAction: '行動（R2）',
      evaluatedAt: NOW.toISOString(),
    });
    expect(house?.diagnosticMessage).toBe('（収穫ロボット2）収穫精度: ERROR（R2）');
  });

  it('異常 > 注意 > 正常の順に、悪い方を採る', () => {
    const [house] = aggregate([
      member('A', [result('A', 'NORMAL')]),
      member('B', [result('B', 'CAUTION')]),
      member('C', [result('C', 'NORMAL')]),
    ]);

    expect(house?.status).toBe('CAUTION');
    expect(house?.diagnosticMessage).toContain('（B）');
  });

  it('「不明」は除いて、最も悪い判定を採る（不明の設備があっても、判定できた設備の悪化を見逃さない）', () => {
    const [house] = aggregate([
      member('A', [result('A', 'UNKNOWN')]),
      member('B', [result('B', 'NORMAL')]),
    ]);

    expect(house?.status).toBe('NORMAL');
    expect(house?.diagnosticMessage).toContain('（B）');
  });

  it('すべて「不明」なら「不明」。設備名は付けない（悪い設備がない）', () => {
    const [house] = aggregate([
      member('A', [result('A', 'UNKNOWN')]),
      member('B', [result('B', 'UNKNOWN')]),
    ]);

    expect(house?.status).toBe('UNKNOWN');
    expect(house?.diagnosticMessage).toBe('収穫精度: UNKNOWN（A）');
  });

  it('同じ悪さの設備が複数あるときは、登録順で先頭の設備を採る', () => {
    const [house] = aggregate([
      member('A', [result('A', 'ERROR')]),
      member('B', [result('B', 'ERROR')]),
    ]);

    expect(house?.recommendedAction).toBe('行動（A）');
    expect(house?.diagnosticMessage).toContain('（A）');
  });

  it('設備が 1 つだけ（1:1:1）なら、その設備の結果と同じ。診断メッセージに設備名を付けない', () => {
    const only = result('R1', 'ERROR');

    const [house] = aggregate([member('収穫ロボット1', [only])]);

    // 設備名の項目は、候補が 1 つなので null（ほかの項目は、その設備の結果と同じ）
    expect(house).toEqual({
      ...only,
      equipmentId: HOUSE,
      evaluatedAt: NOW.toISOString(),
      worstEquipmentName: null,
    });
  });

  it('観点・視点・期間ごとに、別々に最悪を採る（短期はロボット 2、長期の 7 日はロボット 1 が最悪）', () => {
    const results = aggregate([
      member('A', [
        result('A', 'NORMAL'),
        result('A', 'ERROR', { horizon: 'LONG', periodDays: 7 }),
      ]),
      member('B', [
        result('B', 'ERROR'),
        result('B', 'NORMAL', { horizon: 'LONG', periodDays: 7 }),
      ]),
    ]);

    const short = results.find((item) => item.horizon === 'SHORT');
    const long = results.find((item) => item.horizon === 'LONG');
    expect(results).toHaveLength(2);
    expect(short?.diagnosticMessage).toContain('（B）');
    expect(long?.periodDays).toBe(7);
    expect(long?.diagnosticMessage).toContain('（A）');
  });

  it('観点ごとに、その観点の結果を持つ設備だけから採る（センサーは環境適応性だけ）', () => {
    const results = aggregate([
      member('ロボット', [result('R', 'ERROR')]),
      member('センサー', [result('S', 'CAUTION', { viewpointId: 'environmentalAdaptability' })]),
    ]);

    expect(results.map((item) => item.viewpointId).sort()).toEqual([
      'environmentalAdaptability',
      'harvestAccuracy',
    ]);
    // 観点ごとに、その観点の結果を持つ設備が 1 つだけなので、設備名は付けない
    expect(results.find((item) => item.viewpointId === 'harvestAccuracy')?.diagnosticMessage).toBe(
      '収穫精度: ERROR（R）',
    );
  });

  it('配下の設備に結果がなければ、結果を返さない', () => {
    expect(aggregate([])).toEqual([]);
    expect(aggregate([member('A', [])])).toEqual([]);
  });
});

describe('ハウスの「不明」の理由の集約（ADR-0028 の D-1）', () => {
  const unknown = (
    equipmentId: string,
    unknownReason: EvaluationResult['unknownReason'],
  ): EvaluationResult => result(equipmentId, 'UNKNOWN', { unknownReason });

  it('配下がすべて「不明」で、データ不足が 1 つでもあれば、データ不足（その設備の結果を採る）', () => {
    const [house] = aggregate([
      member('A', [unknown('A', 'BELOW_MIN_COUNT')]),
      member('B', [unknown('B', 'DATA_SHORTAGE')]),
    ]);

    expect(house?.status).toBe('UNKNOWN');
    expect(house?.unknownReason).toBe('DATA_SHORTAGE');
    expect(house?.diagnosticMessage).toBe('収穫精度: UNKNOWN（B）');
  });

  it('配下がすべて「不明」で、データ不足がなければ、待てば解消する理由', () => {
    const [house] = aggregate([
      member('A', [unknown('A', 'BELOW_MIN_COUNT')]),
      member('B', [unknown('B', 'BELOW_MIN_COUNT')]),
    ]);

    expect(house?.unknownReason).toBe('BELOW_MIN_COUNT');
    expect(house?.diagnosticMessage).toBe('収穫精度: UNKNOWN（A）');
  });

  it('理由を持たない古い保存済みの「不明」は、データ不足として扱う（古いメッセージは「データ不足のため」）', () => {
    const [house] = aggregate([
      member('A', [unknown('A', 'BELOW_MIN_COUNT')]),
      member('B', [unknown('B', undefined)]),
    ]);

    expect(house?.diagnosticMessage).toBe('収穫精度: UNKNOWN（B）');
  });

  it('待てば解消する理由の設備は、「不明」として、最も悪い結果の選択から除く（判定できた設備を採る）', () => {
    const [house] = aggregate([
      member('A', [unknown('A', 'BELOW_MIN_COUNT')]),
      member('B', [result('B', 'ERROR')]),
    ]);

    expect(house?.status).toBe('ERROR');
    expect(house?.unknownReason ?? null).toBeNull();
    expect(house?.diagnosticMessage).toContain('（B）');
  });
});

describe('ハウスの「不明」の結果: 古い値の表示', () => {
  /** 古さの上限を超えた「現在」: 状態は「不明」（データ不足）。値は、本日の最新の記録（表示用）。判定の印はない。 */
  const stale = (equipmentId: string, observedAt: string | null, value: number | null) =>
    result(equipmentId, 'UNKNOWN', {
      viewpointId: 'harvestSpeed',
      unknownReason: 'DATA_SHORTAGE',
      metrics: { averageSecondsPerFruit: value },
      indicatorStatuses: {},
      basisObservedAt: observedAt,
    });

  it('すべて「不明」のとき、選んだ設備の結果の値（表示用）と取得時刻を、そのまま持つ。判定の印は付けない', () => {
    const [house] = aggregate([member('A', [stale('A', '2026-10-09T01:00:00.000Z', 36)])]);

    expect(house).toMatchObject({
      status: 'UNKNOWN',
      metrics: { averageSecondsPerFruit: 36 },
      indicatorStatuses: {},
      basisObservedAt: '2026-10-09T01:00:00.000Z',
      worstEquipmentName: null,
    });
  });

  it('データ不足の設備が複数あるとき、表示用の値（取得時刻）がある設備のうち、最も新しいものを採る。値がある設備がなければ、先頭', () => {
    const withValues = aggregate([
      member('A', [stale('A', null, null)]),
      member('B', [stale('B', '2026-10-09T00:00:00.000Z', 40)]),
      member('C', [stale('C', '2026-10-09T01:30:00.000Z', 36)]),
    ]);
    const withoutValues = aggregate([
      member('A', [stale('A', null, null)]),
      member('B', [stale('B', null, null)]),
    ]);

    expect(withValues[0]).toMatchObject({
      metrics: { averageSecondsPerFruit: 36 },
      basisObservedAt: '2026-10-09T01:30:00.000Z',
    });
    expect(withValues[0]?.diagnosticMessage).toContain('（C）');
    expect(withoutValues[0]?.diagnosticMessage).toContain('（A）');
  });

  it('待てば解消する理由の設備は、表示用の値があっても、データ不足の設備より後（データ不足を先に採る）', () => {
    const [house] = aggregate([
      member('A', [
        result('A', 'UNKNOWN', {
          viewpointId: 'harvestSpeed',
          unknownReason: 'BELOW_MIN_COUNT',
          basisObservedAt: '2026-10-09T02:00:00.000Z',
        }),
      ]),
      member('B', [stale('B', null, null)]),
    ]);

    expect(house?.unknownReason).toBe('DATA_SHORTAGE');
    expect(house?.diagnosticMessage).toContain('（B）');
  });

  it('判定できた設備があれば、表示用の値を持つ「不明」の設備ではなく、判定できた設備を採る', () => {
    const [house] = aggregate([
      member('A', [stale('A', '2026-10-09T01:00:00.000Z', 36)]),
      member('B', [
        result('B', 'NORMAL', {
          viewpointId: 'harvestSpeed',
          basisObservedAt: '2026-10-09T02:55:00.000Z',
        }),
      ]),
    ]);

    expect(house?.status).toBe('NORMAL');
    expect(house?.basisObservedAt).toBe('2026-10-09T02:55:00.000Z');
  });
});

describe('ハウスの結果: 古いデータ（`basisStale`）は、採った設備の値を引き継ぐ', () => {
  it('最も悪い設備が古いデータで判定されていれば、ハウスの結果も古いデータ（新しい設備の正常に、隠さない）', () => {
    const [house] = aggregate([
      member('収穫ロボット1', [result('R1', 'NORMAL', { basisStale: false })]),
      member('収穫ロボット2', [result('R2', 'CAUTION', { basisStale: true })]),
    ]);

    expect(house).toMatchObject({ status: 'CAUTION', basisStale: true });
    expect(house?.worstEquipmentName).toBe('収穫ロボット2');
  });

  it('最も悪い設備が新しいデータなら、古い設備があっても、ハウスの結果は古くない', () => {
    const [house] = aggregate([
      member('収穫ロボット1', [result('R1', 'ERROR', { basisStale: false })]),
      member('収穫ロボット2', [result('R2', 'CAUTION', { basisStale: true })]),
    ]);

    expect(house).toMatchObject({ status: 'ERROR', basisStale: false });
  });

  it('項目を持たない結果（以前に保存した結果・「期間の評価」）は、項目を持たないまま（古くないものとして扱う）', () => {
    const [house] = aggregate([
      member('収穫ロボット1', [result('R1', 'NORMAL')]),
      member('収穫ロボット2', [result('R2', 'CAUTION')]),
    ]);

    expect(house?.basisStale).toBeUndefined();
  });
});

describe('ハウスの結果: 悪い設備の名前（`worstEquipmentName`）', () => {
  it('悪い設備を選び、候補が複数のとき、その設備名を持たせる。診断メッセージの先頭の（設備名）も、そのまま残す', () => {
    const [house] = aggregate([
      member('収穫ロボット1', [result('R1', 'NORMAL')]),
      member('収穫ロボット2', [result('R2', 'ERROR')]),
    ]);

    expect(house?.worstEquipmentName).toBe('収穫ロボット2');
    expect(house?.diagnosticMessage).toBe('（収穫ロボット2）収穫精度: ERROR（R2）');
  });

  it('正常が最も悪い（異常・注意がない）ときも、悪い設備を選んでいるので、設備名を持たせる', () => {
    const [house] = aggregate([
      member('A', [result('A', 'UNKNOWN')]),
      member('B', [result('B', 'NORMAL')]),
    ]);

    expect(house?.worstEquipmentName).toBe('B');
  });

  it('同じ悪さの設備が複数あるときは、登録順で先頭の設備の名前', () => {
    const [house] = aggregate([
      member('A', [result('A', 'CAUTION')]),
      member('B', [result('B', 'CAUTION')]),
    ]);

    expect(house?.worstEquipmentName).toBe('A');
  });

  it('すべて「不明」のときは、悪い設備がないので null（診断メッセージにも設備名を付けない）', () => {
    const [house] = aggregate([
      member('A', [result('A', 'UNKNOWN')]),
      member('B', [result('B', 'UNKNOWN')]),
    ]);

    expect(house?.worstEquipmentName).toBeNull();
    expect(house?.diagnosticMessage).toBe('収穫精度: UNKNOWN（A）');
  });

  it('その観点の候補が 1 つだけ（設備が 1 つ、または、その観点の結果を持つ設備が 1 つ）のときは、null', () => {
    const [single] = aggregate([member('収穫ロボット1', [result('R1', 'ERROR')])]);
    expect(single?.worstEquipmentName).toBeNull();

    const results = aggregate([
      member('ロボット', [result('R', 'ERROR')]),
      member('センサー', [result('S', 'CAUTION', { viewpointId: 'environmentalAdaptability' })]),
    ]);
    expect(results.map((item) => item.worstEquipmentName)).toEqual([null, null]);
  });

  it('配下の設備の結果が持っていた設備名（以前の値）を、そのまま引き継がない', () => {
    const [house] = aggregate([
      member('A', [result('A', 'ERROR', { worstEquipmentName: '古い値' })]),
    ]);

    expect(house?.worstEquipmentName).toBeNull();
  });

  it('観点・視点・期間ごとに、別々の設備名を持たせる', () => {
    const results = aggregate([
      member('A', [
        result('A', 'NORMAL'),
        result('A', 'ERROR', { horizon: 'LONG', periodDays: 7 }),
      ]),
      member('B', [
        result('B', 'ERROR'),
        result('B', 'NORMAL', { horizon: 'LONG', periodDays: 7 }),
      ]),
    ]);

    expect(results.find((item) => item.horizon === 'SHORT')?.worstEquipmentName).toBe('B');
    expect(results.find((item) => item.horizon === 'LONG')?.worstEquipmentName).toBe('A');
  });
});
