/**
 * 「現在」（短期の評価）の窓の種類（Issue #608・#619。ADR-0028 の D-1。evaluation.md 5 章）。
 * - 収穫速度: 最新の累積値（収穫稼働時間・走行停止時間・収穫数。同じ記録）から求める比と、最新のステータスコード
 * - 環境適応性: 最新の値
 * - 最新の値の古さの上限は、計測日時から数える。上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、24 時間の窓
 * - 古さの上限を超えたときは、状態は「不明」のまま、本日（JST の 0 時から）の最新の値を、表示用に返す（#619 の論点 7）
 * - 収穫精度・操作性・メンテナンス性・安全性は、「現在」を持たない（#619 の論点 1）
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

describe('収穫精度: 「現在」を持たない（期間の評価だけ。#619 の論点 1）', () => {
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

  it('そろった記録が、古さの上限を超えていれば、「不明」（データ不足）', () => {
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

    // 状態は「不明」のまま（古い値で、正常と判定しない）。値は、本日の最新の記録を、表示用に返す（#619 の論点 7）
    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('DATA_SHORTAGE');
    expect(draft.evaluation.indicatorStatuses).toEqual({});
    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: 36,
      travelStoppedRatePercent: 4,
    });
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(4));
  });

  it('古さの上限ちょうどの記録は、使う（境界）。上限を 1 秒でも超えたら、使わない', () => {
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
        ...record(new Date(NOW.getTime() - LIMIT * 60_000 - 1000).toISOString(), complete),
        robot('statusCode', 'RUNNING', minutesBefore(1)),
      ],
      LIMIT,
    );

    expect(atLimit.evaluation.status).toBe('NORMAL');
    expect(overLimit.evaluation.status).toBe('UNKNOWN');
    expect(overLimit.evaluation.indicatorStatuses).toEqual({});
  });

  it('ステータスコードが、古さの上限を超えていれば、累積値が新しくても、「不明」（データ不足）', () => {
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

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('DATA_SHORTAGE');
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

  it('上限を超えた値は、使わない。使える値が 1 つもなければ、「不明」（データ不足）', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, minutesBefore(16))],
      LIMIT,
    );

    // 状態は「不明」のまま。値は、本日の最新の記録を、表示用に返す（#619 の論点 7）
    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('DATA_SHORTAGE');
    expect(draft.evaluation.metrics).toMatchObject({ temperatureCelsius: 22 });
    expect(draft.evaluation.indicatorStatuses).toEqual({});
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(16));
  });

  it('一部の項目だけ上限の内なら、その項目だけで判定する（取れた指標だけの判定は、これまでどおり）', () => {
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
      humidityPercent: null,
    });
    expect(draft.evaluation.status).toBe('NORMAL');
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
    expect(staleManual.evaluation.status).toBe('UNKNOWN');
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

describe('古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値を、表示用に返す（#619 の論点 7）', () => {
  const COMPLETE = { harvestOperatingHours: 10, travelStoppedHours: 0.4, harvestCount: 1000 };

  function cumulativeRecord(observedAt: string, values: Record<string, number>): Observation[] {
    return Object.entries(values).map(([itemKey, value]) => robot(itemKey, value, observedAt));
  }

  it('収穫速度: 古い記録の値を、メトリクスに入れる。状態は「不明」（データ不足）のまま、判定の印は付けない', () => {
    const draft = evaluateShort(
      'harvestSpeed',
      [
        ...cumulativeRecord(minutesBefore(3 * 60), COMPLETE),
        robot('statusCode', 'RUNNING', minutesBefore(3 * 60)),
      ],
      3,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('DATA_SHORTAGE');
    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: 36,
      travelStoppedRatePercent: 4,
    });
    expect(draft.evaluation.indicatorStatuses).toEqual({});
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(3 * 60));
    // 評価の窓（古さの上限）は、変えない
    expect(draft.evaluatedFrom.toISOString()).toBe(minutesBefore(3));
  });

  it('収穫速度: 本日の記録のうち、最も新しいものの値を使う', () => {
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
  });

  it('収穫速度: 古い値が異常な値でも、判定しない（「不明」のまま。通知・内訳・帯が使う状態は、変わらない）', () => {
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

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.metrics).toMatchObject({ travelStoppedRatePercent: 50 });
    expect(draft.evaluation.indicatorStatuses).toEqual({});
  });

  it('収穫速度: 本日の記録がなければ（昨日の記録だけ）、値は null、取得時刻も null（今までどおり）', () => {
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
    expect(draft.evaluation.metrics).toMatchObject({
      averageSecondsPerFruit: null,
      travelStoppedRatePercent: null,
    });
    expect(draft.basisObservedAt).toBeNull();
  });

  it('環境適応性: 項目ごとに、本日の最新の値を表示する。状態は「不明」のまま、判定の印は付けない', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 99, minutesBefore(2 * 60)),
        sensor('humidityPercent', 60, minutesBefore(60)),
      ],
      15,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.unknownReason).toBe('DATA_SHORTAGE');
    expect(draft.evaluation.metrics).toMatchObject({
      temperatureCelsius: 99,
      humidityPercent: 60,
      illuminanceLux: null,
    });
    expect(draft.evaluation.indicatorStatuses).toEqual({});
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(60));
  });

  it('環境適応性: 本日の記録がなければ、値は null、取得時刻も null', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, minutesBefore(13 * 60))],
      15,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.metrics.temperatureCelsius).toBeNull();
    expect(draft.basisObservedAt).toBeNull();
  });

  it('上限の内の値があって、判定できるときは、これまでどおり（本日のさらに新しい値で置き換えない）', () => {
    const draft = evaluateShort(
      'environmentalAdaptability',
      [
        sensor('temperatureCelsius', 22, minutesBefore(5)),
        sensor('humidityPercent', 99, minutesBefore(2 * 60)),
      ],
      15,
    );

    expect(draft.evaluation.status).toBe('NORMAL');
    expect(draft.evaluation.metrics).toMatchObject({
      temperatureCelsius: 22,
      humidityPercent: null,
    });
    expect(draft.basisObservedAt?.toISOString()).toBe(minutesBefore(5));
  });

  it('上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、今のまま（24 時間の窓。窓の外の値は、表示しない）', () => {
    const draft = evaluateShort('environmentalAdaptability', [
      sensor('temperatureCelsius', 22, minutesBefore(13 * 60), 'MANUAL'),
      sensor('temperatureCelsius', 23, minutesBefore(25 * 60), 'MANUAL'),
    ]);

    // 13 時間前（昨日 23:00）は、24 時間の窓の中のため、これまでどおり、評価に使う
    expect(draft.evaluation.status).toBe('NORMAL');
    const outside = evaluateShort('environmentalAdaptability', [
      sensor('temperatureCelsius', 23, minutesBefore(25 * 60), 'MANUAL'),
    ]);
    expect(outside.evaluation.status).toBe('UNKNOWN');
    expect(outside.evaluation.metrics.temperatureCelsius).toBeNull();
    expect(outside.basisObservedAt).toBeNull();
  });

  it('評価の窓が、本日の 0 時より前から始まるとき（上限が長い設備）は、窓の外に、本日の記録はないため、今までどおり', () => {
    // 上限 13 時間 → 窓の開始は昨日 23:00（日本時間）。窓の中に記録がなければ、本日の記録もない
    const draft = evaluateShort(
      'environmentalAdaptability',
      [sensor('temperatureCelsius', 22, minutesBefore(14 * 60))],
      13 * 60,
    );

    expect(draft.evaluation.status).toBe('UNKNOWN');
    expect(draft.evaluation.metrics.temperatureCelsius).toBeNull();
    expect(draft.basisObservedAt).toBeNull();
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
