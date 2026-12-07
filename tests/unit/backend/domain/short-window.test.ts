/**
 * 「現在」（短期の評価）の窓の種類（ADR-0028 の D-1。evaluation.md 5 章）。
 * - 収穫速度: 最新の累積値（収穫稼働時間・走行停止時間・収穫数。同じ記録）から求める比と、最新のステータスコード
 * - 環境適応性: 最新の値
 * - 最新の値の古さの上限は、計測日時から数える。上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、24 時間の窓
 * - 古さの上限を超えたときも、本日（JST の 0 時から）の最新の値で判定する（範囲の開始は、「0 時」と「評価時刻から上限だけ前」の早い方）。
 *   古いこと（使った値のどれかの計測日時が、上限を超えている）は、`basisStale` で持つ。状態は、新しい値と同じに判定する
 * - 収穫精度・操作性・メンテナンス性・安全性は、「現在」を持たない
 */

import { describe, expect, it } from 'vitest';
import {
  KEY_VIEWPOINT_IDS,
  SHORT_WINDOW_KIND_BY_VIEWPOINT,
  VIEWPOINT_IDS,
  type ViewpointId,
} from '@smart-farm/shared/constants/viewpoints';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import { getDefaultCriteria } from '../../../../src/shared/constants/default-criteria.ts';
import {
  evaluateScope,
  type EvaluationDraft,
} from '../../../../src/backend/domain/evaluation/scope-evaluator.ts';
import { getViewpointDefinition } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';
import { observation, statusCodeMap } from '../../../support/builders.ts';

/** 日本時間 2026-11-24 12:00。本日の 0 時（日本時間）は、2026-11-23T15:00:00Z。 */
const NOW = new Date('2026-11-24T03:00:00.000Z');
const ROBOT = toEquipmentId('ROBOT-W1');
const SENSOR = toEquipmentId('SENSOR-W1');

const minutesBefore = (minutes: number): string =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString();

function evaluateShort(
  viewpointId: ViewpointId,
  observations: readonly Observation[],
  staleLimitMinutes?: number,
): EvaluationDraft {
  const drafts = evaluateScope({
    observations,
    now: NOW,
    viewpointIds: [viewpointId],
    criteriaOf: getDefaultCriteria,
    statusCodes: statusCodeMap(),
    expectedStreams: { robot: true, sensor: true },
    coverageSlotMinutes: 15,
    horizons: ['SHORT'],
    ...(staleLimitMinutes === undefined ? {} : { shortBasis: { staleLimitMinutes } }),
  });
  const draft = drafts[0];
  if (draft === undefined) {
    throw new Error('テストの前提: 「現在」の結果があります');
  }
  return draft;
}

/** 評価時刻を指定して、「現在」を評価する（日付をまたぐ時刻の検証用）。 */
function evaluateShortAt(
  now: Date,
  viewpointId: ViewpointId,
  observations: readonly Observation[],
  staleLimitMinutes: number,
): EvaluationDraft {
  const draft = evaluateScope({
    observations,
    now,
    viewpointIds: [viewpointId],
    criteriaOf: getDefaultCriteria,
    statusCodes: statusCodeMap(),
    expectedStreams: { robot: true, sensor: true },
    coverageSlotMinutes: 15,
    horizons: ['SHORT'],
    shortBasis: { staleLimitMinutes },
  })[0];
  if (draft === undefined) {
    throw new Error('テストの前提: 「現在」の結果があります');
  }
  return draft;
}

function robot(
  itemKey: string,
  value: number | string,
  observedAt: string,
  source: Observation['source'] = 'AUTO_IMPORT',
): Observation {
  return observation({ equipmentId: ROBOT, itemKey, value, observedAt, source });
}

function sensor(
  itemKey: string,
  value: number,
  observedAt: string,
  source: Observation['source'] = 'AUTO_IMPORT',
): Observation {
  return observation({ equipmentId: SENSOR, itemKey, value, observedAt, source });
}

describe('「現在」を持つ観点は、重点 2 観点だけ', () => {
  it('収穫速度・環境適応性だけが、「現在」を持つ', () => {
    const ids = [
      'harvestAccuracy',
      'harvestSpeed',
      'environmentalAdaptability',
      'operability',
      'maintainability',
      'costEfficiency',
      'safety',
      'dataUtilization',
      'durability',
      'satisfaction',
    ] as const;
    expect(ids.filter((id) => getViewpointDefinition(id).hasShortHorizon)).toEqual([
      'harvestSpeed',
      'environmentalAdaptability',
    ]);
  });

  it('画面が「現在」の見出しの基準に使う、観点ごとの窓の種類（共有の定数）は、観点の定義の窓の種類と一致する', () => {
    for (const viewpointId of VIEWPOINT_IDS) {
      expect(SHORT_WINDOW_KIND_BY_VIEWPOINT[viewpointId]).toBe(
        getViewpointDefinition(viewpointId).shortWindow?.kind,
      );
    }
  });

  it('重点観点（KEY_VIEWPOINT_IDS）は、「現在」を持つ観点の定義から導かれ、収穫速度・環境適応性の 2 観点になる', () => {
    expect(KEY_VIEWPOINT_IDS).toEqual(['harvestSpeed', 'environmentalAdaptability']);
  });

  it('操作性・メンテナンス性・安全性は、観測値があっても、「現在」の結果を作らない（長期だけ）', () => {
    const drafts = evaluateScope({
      observations: [
        robot('operationMinutes', 9, minutesBefore(30)),
        robot('operationStepCount', 4, minutesBefore(30)),
        robot('operationErrorCount', 0, minutesBefore(30)),
        robot('statusCode', 'RUNNING', minutesBefore(30)),
        robot('failureCount', 1, minutesBefore(30)),
        robot('recoveryMinutes', 0, minutesBefore(30)),
        robot('emergencyStopCount', 0, minutesBefore(30)),
        robot('nearMissCount', 0, minutesBefore(30)),
        robot('operatingHours', 100, minutesBefore(30)),
      ],
      now: NOW,
      viewpointIds: ['operability', 'maintainability', 'safety'],
      criteriaOf: getDefaultCriteria,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: false },
      coverageSlotMinutes: 15,
    });

    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts.every((draft) => draft.horizon === 'LONG')).toBe(true);
  });
});

describe('収穫精度: 「現在」を持たない（期間の評価だけ）', () => {
  /** 本日の収穫の観測値（30 個以上。以前の仕組みなら、評価できた量）。 */
  function today(count: number): Observation[] {
    return [
      robot('harvestCount', 500, '2026-11-23T14:00:00.000Z'),
      robot('harvestCount', 500 + count, minutesBefore(10)),
      robot('damagedFruitCount', 0, minutesBefore(10)),
      robot('wrongHarvestCount', 0, minutesBefore(10)),
      robot('missedFruitCount', 0, minutesBefore(10)),
    ];
  }

  it('観測値が十分にあっても、「現在」（短期）の結果を作らない', () => {
    const drafts = evaluateScope({
      observations: today(40),
      now: NOW,
      viewpointIds: ['harvestAccuracy'],
      criteriaOf: getDefaultCriteria,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: false },
      coverageSlotMinutes: 15,
      horizons: ['SHORT'],
    });

    expect(drafts).toEqual([]);
  });

  it('全視点の評価でも、長期（期間の評価）の結果だけを作る', () => {
    const drafts = evaluateScope({
      observations: today(40),
      now: NOW,
      viewpointIds: ['harvestAccuracy'],
      criteriaOf: getDefaultCriteria,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: false },
      coverageSlotMinutes: 15,
    });

    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts.every((draft) => draft.horizon === 'LONG')).toBe(true);
  });

  it('長期（期間の評価）には、最低件数を設けない（収穫数が少なくても、判定する）', () => {
    const drafts = evaluateScope({
      observations: today(10),
      now: NOW,
      viewpointIds: ['harvestAccuracy'],
      criteriaOf: getDefaultCriteria,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: false },
      coverageSlotMinutes: 15,
      horizons: ['LONG'],
    });

    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts.every((draft) => draft.evaluation.status === 'NORMAL')).toBe(true);
  });
});

describe('収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分）', () => {
  const LIMIT = 3;

  /** 同じ記録（同じ計測日時）の、収穫稼働時間・走行停止時間・収穫数。 */
  function record(
    observedAt: string,
    values: { harvestOperatingHours?: number; travelStoppedHours?: number; harvestCount?: number },
    source: Observation['source'] = 'AUTO_IMPORT',
  ): Observation[] {
    return Object.entries(values).map(([itemKey, value]) =>
      robot(itemKey, value, observedAt, source),
    );
  }

  it('比は、最新の累積値から求める（増分ではない）。平均処理時間 = 収穫稼働時間 × 3600 ÷ 収穫数', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(30), {
          harvestOperatingHours: 1,
          travelStoppedHours: 0.1,
          harvestCount: 100,
        }),
        ...record(minutesBefore(1), {
          harvestOperatingHours: 10,
          travelStoppedHours: 0.4,
          harvestCount: 1000,
        }),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: 36,
      travelStoppedRatePercent: 4,
    });
    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(1));
  });

  it('最新の記録に欠けがあれば、その前の、そろった記録（上限の内）を使う', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(2), {
          harvestOperatingHours: 10,
          travelStoppedHours: 0.4,
          harvestCount: 1000,
        }),
        // 最新の記録は、収穫数だけ（収穫稼働時間・走行停止時間がない）。3 つを別の記録から混ぜない
        ...record(minutesBefore(1), { harvestCount: 2000 }),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: 36,
      travelStoppedRatePercent: 4,
    });
    expect(draft.evaluation.status).toBe('NORMAL');
  });

  it('そろった記録が、古さの上限を超えていても、本日の記録なら、判定する（古いデータとして、`basisStale` を持つ）', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(4), {
          harvestOperatingHours: 10,
          travelStoppedHours: 0.4,
          harvestCount: 1000,
        }),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    // 古くても、本日の最新の記録で判定する。ステータスコード（1 分前）は新しいが、累積の記録（4 分前）は上限を超えている
    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.evaluation.indicatorStatuses).not.toEqual({});
    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: 36,
      travelStoppedRatePercent: 4,
    });
    expect(draft.basisStale).toBe(true);
    // 取得時刻は、使った値のうち最も新しい計測日時（ステータスコードも、観点の入力）のまま。古いかどうかは、最も古い値（累積の記録）で決める
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(1));
  });

  it('古さの上限ちょうどの記録は、古くない（境界）。上限を 1 ミリ秒でも超えたら、古いデータ。どちらも判定する', () => {
    const complete = {
      harvestOperatingHours: 10,
      travelStoppedHours: 0.4,
      harvestCount: 1000,
    };
    const atLimit = evaluateShort(
      'harvestSpeed',
      [...record(minutesBefore(LIMIT), complete), robot('statusCode', 'RUNNING', minutesBefore(1))],
      LIMIT,
    );
    const overLimit = evaluateShort(
      'harvestSpeed',
      [
        ...record(new Date(NOW.getTime() - LIMIT * 60_000 - 1).toISOString(), complete),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(atLimit.evaluation.status).toBe('NORMAL');
    expect(atLimit.basisStale).toBe(false);
    expect(overLimit.evaluation.status).toBe('NORMAL');
    expect(overLimit.basisStale).toBe(true);
  });

  it('ステータスコードが、古さの上限を超えていれば、累積値が新しくても、古いデータ（ステータスコードも、使った値に含める）。判定はする', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(1), {
          harvestOperatingHours: 10,
          travelStoppedHours: 0.4,
          harvestCount: 1000,
        }),
        robot('statusCode', 'RUNNING', minutesBefore(10)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.evaluation.statusDetail).toMatchObject({ code: 'RUNNING' });
    expect(draft.basisStale).toBe(true);
  });

  it('累積値の比は、自動だけを使う（新しい手動入力の記録を、混ぜない）。手動だけでは、「不明」', () => {
    const manualOnly = evaluateShort(
      'harvestSpeed',
      [
        ...record(
          minutesBefore(1),
          { harvestOperatingHours: 10, travelStoppedHours: 0.4, harvestCount: 1000 },
          'MANUAL',
        ),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );
    const autoAndManual = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(2), {
          harvestOperatingHours: 10,
          travelStoppedHours: 0.4,
          harvestCount: 1000,
        }),
        ...record(
          minutesBefore(1),
          { harvestOperatingHours: 99, travelStoppedHours: 9, harvestCount: 10 },
          'MANUAL',
        ),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(manualOnly.evaluation.status).toBe('UNKNOWN');
    expect(manualOnly.evaluation.unknownReason).toBe('DATA_SHORTAGE');
    expect(autoAndManual.evaluation.metrics).toMatchObject({ averageSecondsPerFruit: 36 });
  });

  it('ステータスコードは、自動と手動のうち、新しい方を使う', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(2), {
          harvestOperatingHours: 10,
          travelStoppedHours: 0.4,
          harvestCount: 1000,
        }),
        robot('statusCode', 'RUNNING', minutesBefore(2)),
        robot('statusCode', 'FALLEN', minutesBefore(1), 'MANUAL'),
      ],
      LIMIT,
    );

    expect(draft.evaluation.status).toBe('ERROR');
    expect(draft.evaluation.statusDetail).toMatchObject({ code: 'FALLEN' });
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(1));
  });

  it('累積の分母が 0（収穫数が 0）なら、「不明」（待てば解消する）', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(1), {
          harvestOperatingHours: 10,
          travelStoppedHours: 0.4,
          harvestCount: 0,
        }),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('BELOW_MIN_COUNT');
    expect(draft.evaluation.diagnosticMessage).not.toContain('データ不足');
  });

  it('累積の分母が 0（収穫稼働時間が 0）でも、「不明」（待てば解消する）', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(1), {
          harvestOperatingHours: 0,
          travelStoppedHours: 0,
          harvestCount: 10,
        }),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('BELOW_MIN_COUNT');
  });

  it('停止率が高ければ、最新の累積値の比で、異常になる', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...record(minutesBefore(1), {
          harvestOperatingHours: 10,
          travelStoppedHours: 5,
          harvestCount: 1000,
        }),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.metrics).toMatchObject({ travelStoppedRatePercent: 50 });
    expect(draft.evaluation.status).toBe('ERROR');
  });

  it('上限が決まらない設備（手動入力だけ）は、24 時間の窓の中の、最新の記録を使う。24 時間より前の記録は、使わない', () => {
    const complete = { harvestOperatingHours: 10, travelStoppedHours: 0.4, harvestCount: 1000 };
    const within = evaluateShort('harvestSpeed', [
      ...record(minutesBefore(5 * 60), complete, 'MANUAL'),
      robot('statusCode', 'RUNNING', minutesBefore(5 * 60), 'MANUAL'),
    ]);
    const outside = evaluateShort('harvestSpeed', [
      ...record(minutesBefore(25 * 60), complete, 'MANUAL'),
      robot('statusCode', 'RUNNING', minutesBefore(25 * 60), 'MANUAL'),
    ]);

    expect(within.evaluation.status).toBe('NORMAL');
    expect(within.evaluation.metrics).toMatchObject({ averageSecondsPerFruit: 36 });
    expect(outside.evaluation.status).toBe('UNKNOWN');
  });
});

describe('環境適応性: 最新の値（古さの上限は、センサーの例で 15 分）', () => {
  const LIMIT = 15;

  it('上限の内の最新の値で判定する。基準値の範囲の中なら正常', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 40, minutesBefore(60 * 3)),
        sensor('temperatureCelsius', 22, minutesBefore(5)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.metrics).toMatchObject({ temperatureCelsius: 22 });
    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(5));
  });

  it('上限を超えた値も、本日の記録なら、判定する（古いデータ）。本日の値が 1 つもなければ、「不明」（データ不足）', () => {
    const stale = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, minutesBefore(16))],
      LIMIT,
    );

    expect(stale.evaluation.status).toBe('NORMAL');
    expect(stale.evaluation.metrics).toMatchObject({ temperatureCelsius: 22 });
    expect(stale.basisObservedAt?.toISOString()).toBe(minutesBefore(16));
    expect(stale.basisStale).toBe(true);

    // 昨日（本日の 0 時より前）の値だけ: 範囲の外。「不明」
    const none = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, minutesBefore(13 * 60))],
      LIMIT,
    );
    expect(none.evaluation.status).toBe('UNKNOWN');
    expect(none.evaluation.unknownReason).toBe('DATA_SHORTAGE');
    expect(none.basisStale).toBe(false);
  });

  it('一部の項目だけ上限の内でも、本日の最新の値は、項目ごとに使って判定する。使った値のどれかが上限を超えていれば、古いデータ（新しい項目に隠れない）', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 22, minutesBefore(5)),
        sensor('humidityPercent', 99, minutesBefore(20)),
      ],
      LIMIT,
    );

    expect(draft.evaluation.metrics).toMatchObject({
      temperatureCelsius: 22,
      humidityPercent: 99,
    });
    expect(draft.evaluation.status).not.toBe('NORMAL');
    expect(draft.basisStale).toBe(true);
    // 取得時刻は、使った値のうち最も新しい計測日時（新しい温度）。古いかどうかは、最も古い値で決める
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(5));
  });

  it('自動と手動のうち、新しい方の値を使う（古さの上限は、同じ）', () => {
    const newerManual = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 22, minutesBefore(10)),
        sensor('temperatureCelsius', 23, minutesBefore(2), 'MANUAL'),
      ],
      LIMIT,
    );
    const staleManual = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 23, minutesBefore(20), 'MANUAL')],
      LIMIT,
    );

    expect(newerManual.evaluation.metrics).toMatchObject({ temperatureCelsius: 23 });
    expect(newerManual.basisStale).toBe(false);
    // 古い手動の値も、本日のものなら判定する（古いデータ。取得元は問わない）
    expect(staleManual.evaluation.status).toBe('NORMAL');
    expect(staleManual.basisStale).toBe(true);
  });

  it('上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、24 時間の窓の中の、最新の値を使う', () => {
    const within = evaluateShort('environmentalAdaptability', [
      sensor('temperatureCelsius', 22, minutesBefore(60 * 20), 'MANUAL'),
    ]);
    const outside = evaluateShort('environmentalAdaptability', [
      sensor('temperatureCelsius', 22, minutesBefore(60 * 25), 'MANUAL'),
    ]);

    expect(within.evaluation.metrics).toMatchObject({ temperatureCelsius: 22 });
    expect(within.evaluation.status).toBe('NORMAL');
    expect(outside.evaluation.status).toBe('UNKNOWN');
  });
});

describe('古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`）', () => {
  const COMPLETE = { harvestOperatingHours: 10, travelStoppedHours: 0.4, harvestCount: 1000 };

  function cumulativeRecord(observedAt: string, values: Record<string, number>): Observation[] {
    return Object.entries(values).map(([itemKey, value]) => robot(itemKey, value, observedAt));
  }

  it('収穫速度: 古い記録（3 時間前）でも、本日の記録なら、判定する。古いデータとして持つ。評価の窓は、本日の 0 時から', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...cumulativeRecord(minutesBefore(3 * 60), COMPLETE),
        robot('statusCode', 'RUNNING', minutesBefore(3 * 60)),
      ],
      3,
    );

    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: 36,
      travelStoppedRatePercent: 4,
    });
    expect(draft.evaluation.indicatorStatuses).not.toEqual({});
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(3 * 60));
    expect(draft.basisStale).toBe(true);
    // 評価の窓の開始は、「本日の 0 時（日本時間。2026-11-23T15:00:00Z）」と「評価時刻から上限（3 分）だけ前」の早い方 = 本日の 0 時
    expect(draft.evaluatedFrom.toISOString()).toBe('2026-11-23T15:00:00.000Z');
  });

  it('収穫速度: 本日の記録のうち、最も新しいものの値で判定する', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...cumulativeRecord(minutesBefore(5 * 60), {
          harvestOperatingHours: 1,
          travelStoppedHours: 0.1,
          harvestCount: 100,
        }),
        ...cumulativeRecord(minutesBefore(2 * 60), COMPLETE),
      ],
      3,
    );

    expect(draft.evaluation.metrics).toMatchObject({ averageSecondsPerFruit: 36 });
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(2 * 60));
    expect(draft.basisStale).toBe(true);
  });

  it('収穫速度: 古い値が異常な値なら、異常と判定する（古い値でも、新しい値と同じに判定する。古いデータとして持つ）', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...cumulativeRecord(minutesBefore(2 * 60), {
          harvestOperatingHours: 10,
          travelStoppedHours: 5,
          harvestCount: 1000,
        }),
        robot('statusCode', 'FALLEN', minutesBefore(2 * 60)),
      ],
      3,
    );

    expect(draft.evaluation.status).toBe('ERROR');
    expect(draft.evaluation.metrics).toMatchObject({ travelStoppedRatePercent: 50 });
    expect(draft.basisStale).toBe(true);
  });

  it('収穫速度: 本日の記録がなければ（昨日の記録だけ）、「不明」（データ不足）。値は null、取得時刻も null。古いデータではない', () => {
    // 昨日 23:00（日本時間）。本日の 0 時より前
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...cumulativeRecord(minutesBefore(13 * 60), COMPLETE),
        robot('statusCode', 'RUNNING', minutesBefore(13 * 60)),
      ],
      3,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('DATA_SHORTAGE');
    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: null,
      travelStoppedRatePercent: null,
    });
    expect(draft.basisObservedAt).toBeNull();
    expect(draft.basisStale).toBe(false);
  });

  it('環境適応性: 項目ごとに、本日の最新の値で判定する。古い値（温度 99）が異常なら、異常（古いデータ）', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 99, minutesBefore(2 * 60)),
        sensor('humidityPercent', 60, minutesBefore(60)),
      ],
      15,
    );

    expect(draft.evaluation.status).toBe('ERROR');
    expect(draft.evaluation.metrics).toMatchObject({
      temperatureCelsius: 99,
      humidityPercent: 60,
      illuminanceLux: null,
    });
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(60));
    expect(draft.basisStale).toBe(true);
  });

  it('環境適応性: 本日の記録がなければ、「不明」。値は null、取得時刻も null', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, minutesBefore(13 * 60))],
      15,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.metrics.temperatureCelsius).toBeNull();
    expect(draft.basisObservedAt).toBeNull();
    expect(draft.basisStale).toBe(false);
  });

  it('使った値の、新しい項目が、古い項目を隠さない: 古いかどうかは、最も古い値で決める（取得時刻は、最も新しい値のまま）', () => {
    const mixed = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 22, minutesBefore(5)),
        sensor('humidityPercent', 60, minutesBefore(2 * 60)),
      ],
      15,
    );
    const allFresh = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 22, minutesBefore(5)),
        sensor('humidityPercent', 60, minutesBefore(10)),
      ],
      15,
    );

    expect(mixed.basisStale).toBe(true);
    expect(mixed.basisObservedAt?.toISOString()).toBe(minutesBefore(5));
    expect(allFresh.basisStale).toBe(false);
  });

  it('新しいデータ（すべて上限の内）の結果は、古いデータの導入の前と同じ（状態・指標・診断・取得時刻。古いデータではない）', () => {
    // 評価の窓の開始（evaluatedFrom）は、本日の 0 時と上限の早い方になるため、導入の前の「評価時刻から上限だけ前」と違う（値の範囲は、新しいデータには影響しない）
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 40, minutesBefore(60 * 3)),
        sensor('temperatureCelsius', 22, minutesBefore(5)),
        sensor('humidityPercent', 60, minutesBefore(5)),
      ],
      15,
    );

    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.evaluation.metrics).toMatchObject({ temperatureCelsius: 22, humidityPercent: 60 });
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(5));
    expect(draft.basisStale).toBe(false);
  });

  it('上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、今のまま（24 時間の窓。窓の外の値は、使わない）。古いデータにはならない', () => {
    const draft = evaluateShort('environmentalAdaptability', [
      sensor('temperatureCelsius', 22, minutesBefore(13 * 60), 'MANUAL'),
      sensor('temperatureCelsius', 23, minutesBefore(25 * 60), 'MANUAL'),
    ]);

    // 13 時間前（昨日 23:00）は、24 時間の窓の中のため、これまでどおり、評価に使う
    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.basisStale).toBe(false);
    const outside = evaluateShort('environmentalAdaptability', [
      sensor('temperatureCelsius', 23, minutesBefore(25 * 60), 'MANUAL'),
    ]);
    expect(outside.evaluation.status).toBe('UNKNOWN');
    expect(outside.evaluation.metrics.temperatureCelsius).toBeNull();
    expect(outside.basisObservedAt).toBeNull();
    expect(outside.basisStale).toBe(false);
  });

  it('評価の窓が、本日の 0 時より前から始まるとき（上限が長い設備）は、「評価時刻から上限だけ前」から始まる。その外の記録は、使わない', () => {
    // 上限 13 時間 → 窓の開始は昨日 23:00（日本時間）。14 時間前の記録は、窓の外
    const draft = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, minutesBefore(14 * 60))],
      13 * 60,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.metrics.temperatureCelsius).toBeNull();
    expect(draft.basisObservedAt).toBeNull();
    expect(draft.evaluatedFrom.toISOString()).toBe(minutesBefore(13 * 60));
  });

  it('0 時の直前の、新しい値（上限の内）は、0 時を境に消えない: 窓の開始は、「0 時」と「上限だけ前」の早い方', () => {
    // 日本時間 2026-11-24 00:05（= 2026-11-23T15:05:00Z）。上限 30 分。23:50（15 分前）の値は、昨日だが、上限の内
    const justAfterMidnight = new Date('2026-11-23T15:05:00.000Z');
    const observedAt = '2026-11-23T14:50:00.000Z';
    const draft = evaluateShortAt(
      justAfterMidnight,
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, observedAt)],
      30,
    );

    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.evaluation.metrics).toMatchObject({ temperatureCelsius: 22 });
    expect(draft.basisStale).toBe(false);
    expect(draft.evaluatedFrom.toISOString()).toBe('2026-11-23T14:35:00.000Z');

    // 上限（30 分）を超えた、昨日の値（23:30。35 分前）は、窓の外。0 時を過ぎて、本日の値がなければ、「不明」に戻る
    const stopped = evaluateShortAt(
      justAfterMidnight,
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, '2026-11-23T14:30:00.000Z')],
      30,
    );
    expect(stopped.evaluation.status).toBe('UNKNOWN');
  });
});

describe('取得時刻（最新の値で使った値のうち、最も新しい計測日時）は、観点が使う項目だけで決める', () => {
  it('環境適応性: 観点が使わない項目（ステータスコード・ほかの水準の項目）の新しい値は、取得時刻に含めない', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 22, minutesBefore(5)),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
        robot('harvestSecondsPerFruit', 30, minutesBefore(1)),
      ],
      15,
    );

    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(5));
  });

  it('環境適応性: 項目ごとに最新の値を使い、取得時刻は、使った値のうち最も新しい計測日時', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 22, minutesBefore(9)),
        sensor('temperatureCelsius', 23, minutesBefore(6)),
        sensor('humidityPercent', 60, minutesBefore(2)),
      ],
      15,
    );

    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(2));
  });

  it('収穫速度: ほかの観点の項目の新しい値は、取得時刻に含めない', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        robot('harvestOperatingHours', 10, minutesBefore(2)),
        robot('travelStoppedHours', 0.4, minutesBefore(2)),
        robot('harvestCount', 1000, minutesBefore(2)),
        robot('statusCode', 'RUNNING', minutesBefore(2)),
        robot('harvestSecondsPerFruit', 30, minutesBefore(1)),
      ],
      3,
    );

    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(2));
  });
});

describe('窓の違う観点を、同じ評価で一緒に評価しても、互いに影響しない', () => {
  it('収穫速度（最新の累積値）・環境適応性（最新の値）の結果が、単独で評価したときと同じ', () => {
    const observations = [
      robot('harvestCount', 1000, minutesBefore(1)),
      robot('harvestOperatingHours', 10, minutesBefore(1)),
      robot('travelStoppedHours', 0.4, minutesBefore(1)),
      robot('statusCode', 'RUNNING', minutesBefore(1)),
      sensor('temperatureCelsius', 22, minutesBefore(1)),
    ];
    const together = evaluateScope({
      observations,
      now: NOW,
      viewpointIds: ['harvestSpeed', 'environmentalAdaptability'],
      criteriaOf: getDefaultCriteria,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: true },
      coverageSlotMinutes: 15,
      horizons: ['SHORT'],
      shortBasis: { staleLimitMinutes: 3 },
    });

    for (const viewpointId of ['harvestSpeed', 'environmentalAdaptability'] as const) {
      const alone = evaluateShort(viewpointId, observations, 3);
      expect(together.find((draft) => draft.viewpointId === viewpointId)).toEqual(alone);
    }
    expect(together.map((draft) => draft.evaluation.status)).toEqual(['NORMAL', 'NORMAL']);
  });
});
