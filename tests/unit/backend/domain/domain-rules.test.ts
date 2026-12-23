import { describe, expect, it } from 'vitest';
import { VIEWPOINT_IDS } from '@smart-farm/shared/constants/viewpoints';
import { FUTURE_TOLERANCE_MINUTES } from '@smart-farm/shared/constants/limits';
import { CriterionSchema } from '@smart-farm/shared/schemas/criteria';
import {
  getDefaultCriteria,
  DEFAULT_CRITERIA_VERSION,
} from '../../../../src/shared/constants/default-criteria.ts';
import {
  evaluateScope,
  SHORT_HORIZON_HOURS,
} from '../../../../src/backend/domain/evaluation/scope-evaluator.ts';
import { getViewpointDefinition } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';
import {
  DEFAULT_FUTURE_TOLERANCE_MINUTES,
  DEFAULT_LATE_AFTER_MINUTES,
  classifyValue,
} from '../../../../src/backend/domain/observation-quality.ts';
import {
  DEFAULT_SUPPRESSION_MINUTES,
  buildIngestionFailureDedupKey,
  buildIngestionFailureMessage,
  buildStatusChangeDedupKey,
  buildStatusChangeMessage,
  isStatusChangeNotificationUnit,
  isWithinSuppression,
  suppressionWindowStart,
  selectStatusChangeHorizon,
} from '../../../../src/backend/domain/notification-rules.ts';
import { observation, observations, statusCodeMap } from '../../../support/builders.ts';

describe('判断基準の既定値', () => {
  it.each(VIEWPOINT_IDS)('%s: すべての条件が、閾値の大小関係の検証を通る', (viewpointId) => {
    const defaults = getDefaultCriteria(viewpointId);

    expect(defaults.isDefault).toBe(true);
    expect(defaults.version).toBe(DEFAULT_CRITERIA_VERSION);
    for (const criterion of defaults.criteria) {
      expect(CriterionSchema.safeParse(criterion).success).toBe(true);
    }
  });

  it.each(VIEWPOINT_IDS)('%s: 判定する指標すべてに、条件がある', (viewpointId) => {
    const definition = getViewpointDefinition(viewpointId);
    const indicators = getDefaultCriteria(viewpointId).criteria.map(
      (criterion) => criterion.indicator,
    );

    expect([...indicators].sort()).toEqual([...definition.judgedIndicators].sort());
  });

  it('既定値を書き換えても、次に取得する既定値には影響しない', () => {
    const first = getDefaultCriteria('safety');
    first.criteria.pop();

    expect(getDefaultCriteria('safety').criteria).toHaveLength(2);
  });
});

describe('評価の単位の全観点の評価', () => {
  const NOW = new Date('2026-10-09T03:00:00Z');

  function evaluate(viewpointIds: readonly (typeof VIEWPOINT_IDS)[number][]) {
    return evaluateScope({
      observations: observations(
        { temperatureCelsius: 20 },
        { observedAt: '2026-10-09T02:00:00Z' },
      ),
      now: NOW,
      viewpointIds,
      criteriaOf: getDefaultCriteria,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: true },
      coverageSlotMinutes: 15,
    });
  }

  it('短期評価を持つ観点は、短期1件と長期5件（当日・7・30・60・90日）を作る', () => {
    const drafts = evaluate(['environmentalAdaptability']);

    expect(drafts.map((draft) => [draft.horizon, draft.periodDays])).toEqual([
      ['SHORT', null],
      ['LONG', 1],
      ['LONG', 7],
      ['LONG', 30],
      ['LONG', 60],
      ['LONG', 90],
    ]);
  });

  it('短期評価を持たない観点は、長期のみ作る', () => {
    const drafts = evaluate(['satisfaction']);

    expect(drafts.map((draft) => draft.horizon)).toEqual(['LONG', 'LONG', 'LONG', 'LONG', 'LONG']);
  });

  it('評価の対象期間と、判断基準の版を結果に残す', () => {
    const [shortDraft, dayDraft] = evaluate(['environmentalAdaptability']);

    expect(shortDraft?.evaluatedTo).toEqual(NOW);
    expect(shortDraft?.evaluatedFrom.getTime()).toBe(
      NOW.getTime() - SHORT_HORIZON_HOURS * 3_600_000,
    );
    expect(dayDraft?.evaluatedFrom.getTime()).toBe(NOW.getTime() - 24 * 3_600_000);
    expect(shortDraft?.criteriaVersion).toBe(DEFAULT_CRITERIA_VERSION);
    expect(shortDraft?.isCustomCriteria).toBe(false);
    expect(shortDraft?.evaluation.status).toBe('NORMAL');
  });
});

describe('評価の単位の評価: 累積の項目の期間の値（D-26）', () => {
  const NOW = new Date('2026-10-09T03:00:00Z');
  const DAY = 86_400_000;
  const operating = (value: number, msBefore: number) =>
    observation({
      itemKey: 'operatingHours',
      value,
      observedAt: new Date(NOW.getTime() - msBefore).toISOString(),
    });

  function operatingByPeriod(
    observationList: ReturnType<typeof operating>[],
    baselineObservations?: ReturnType<typeof operating>[],
  ): Record<string, number | null | undefined> {
    const drafts = evaluateScope({
      observations: observationList,
      ...(baselineObservations === undefined ? {} : { baselineObservations }),
      now: NOW,
      viewpointIds: ['durability'],
      criteriaOf: getDefaultCriteria,
      statusCodes: statusCodeMap(),
      expectedStreams: { robot: true, sensor: false },
      coverageSlotMinutes: 15,
    });
    return Object.fromEntries(
      drafts.map((draft) => [String(draft.periodDays), draft.evaluation.metrics.operatingHours]),
    );
  }

  it('各期間の値は、その期間の直前の値を基準にした、増分の合計にする（期間より前の値は、基準に使う）', () => {
    const periods = operatingByPeriod([
      operating(100, 10 * DAY),
      operating(130, 3 * DAY),
      operating(150, 3_600_000),
    ]);

    // 当日: 基準は 3 日前の 130 → 20。7 日: 基準は 10 日前の 100 → 30 + 20。30・60・90 日: 基準なし（0 から）→ 100 + 30 + 20
    expect(periods).toMatchObject({ '1': 20, '7': 50, '30': 150, '60': 150, '90': 150 });
  });

  it('期間ごとに、取得元を決める（当日は自動なし→手動、7 日以上は自動あり→自動）。手動の基準は、手動の値から選ぶ', () => {
    const at = (msBefore: number) => new Date(NOW.getTime() - msBefore).toISOString();
    const auto = (value: number, msBefore: number) =>
      observation({ itemKey: 'operatingHours', value, observedAt: at(msBefore) });
    const manual = (value: number, msBefore: number) =>
      observation({
        itemKey: 'operatingHours',
        value,
        source: 'MANUAL',
        observedAt: at(msBefore),
      });

    const periods = operatingByPeriod([
      auto(1000, 3 * DAY + 6 * 3_600_000),
      auto(1500, 3 * DAY),
      manual(300, 2 * 3_600_000),
      manual(450, 3_600_000),
    ]);

    // 当日: 自動なし → 手動だけ（基準なし）→ 450。7・30・60・90 日: 自動あり → 自動だけ → 1,500（手動は使わない）
    expect(periods).toMatchObject({ '1': 450, '7': 1500, '30': 1500, '60': 1500, '90': 1500 });
  });

  it('読んだ範囲より前の値（baselineObservations）も、期間の基準に使う', () => {
    const periods = operatingByPeriod(
      [operating(130, 3 * DAY), operating(150, 3_600_000)],
      [operating(100, 100 * DAY)],
    );

    expect(periods).toMatchObject({ '1': 20, '7': 50, '30': 50, '60': 50, '90': 50 });
  });
});

describe('通知の規則', () => {
  it('通知の単位は、設備（ロボット・センサー）。ハウスは、運用面の観点（データ活用度合い・満足度）だけ通知する（D-19 の論点 3）', () => {
    // 設備（ロボット・センサー）の結果は、観点によらず通知の単位
    expect(isStatusChangeNotificationUnit('ROBOT', 'safety')).toBe(true);
    expect(isStatusChangeNotificationUnit('SENSOR', 'environmentalAdaptability')).toBe(true);
    // ハウスの、ロボットの観点・環境適応性は、配下の設備の集約のため、通知しない
    expect(isStatusChangeNotificationUnit('FACILITY', 'harvestAccuracy')).toBe(false);
    expect(isStatusChangeNotificationUnit('FACILITY', 'environmentalAdaptability')).toBe(false);
    // 運用面の観点は、ハウス単位の評価で、ハウスの結果そのものを通知する
    expect(isStatusChangeNotificationUnit('FACILITY', 'dataUtilization')).toBe(true);
    expect(isStatusChangeNotificationUnit('FACILITY', 'satisfaction')).toBe(true);
  });

  it('重複抑制のキーは、観点・対象・ステータスから作る', () => {
    expect(buildStatusChangeDedupKey('safety', 'ROBOT-1', 'ERROR')).toBe(
      'STATUS_CHANGE#safety#ROBOT-1#ERROR',
    );
    expect(buildIngestionFailureDedupKey('robot')).toBe('INGESTION_FAILURE#robot');
  });

  it('抑制の期間内は重複とみなし、期間が過ぎたら通知する', () => {
    const now = new Date('2026-10-09T03:00:00Z');

    expect(isWithinSuppression(null, now, DEFAULT_SUPPRESSION_MINUTES)).toBe(false);
    expect(isWithinSuppression(new Date('2026-10-09T02:01:00Z'), now, 60)).toBe(true);
    expect(isWithinSuppression(new Date('2026-10-09T02:00:00Z'), now, 60)).toBe(false);
  });

  it('抑制の期間の開始時刻は、いまから期間を引いた時刻で、ちょうど同じ時刻の通知は期間の外になる', () => {
    const now = new Date('2026-10-09T03:00:00Z');
    const start = suppressionWindowStart(now, 60);

    expect(start.toISOString()).toBe('2026-10-09T02:00:00.000Z');
    expect(isWithinSuppression(start, now, 60)).toBe(false);
    expect(isWithinSuppression(new Date(start.getTime() + 1), now, 60)).toBe(true);
  });

  it('通知には、ステータス・観点名・対象の設備・評価の種類・診断メッセージを含める。評価の種類は、設備名のあと（本文の先頭近く）に置く', () => {
    const message = buildStatusChangeMessage({
      viewpointName: '安全性',
      equipmentName: '収穫ロボット1',
      status: 'ERROR',
      horizon: 'LONG',
      diagnosticMessage: '安全性: 異常。',
    });

    expect(message).toBe('【異常】安全性（収穫ロボット1）［期間の評価］: 安全性: 異常。');
    expect(buildIngestionFailureMessage('robot', '接続できません')).toBe(
      '【データ取得失敗】robot: 接続できません',
    );
  });

  it('「現在」の評価で出た通知は、評価の種類を「現在」と示す', () => {
    const message = buildStatusChangeMessage({
      viewpointName: '収穫精度',
      equipmentName: '収穫ロボット1',
      status: 'CAUTION',
      horizon: 'SHORT',
      diagnosticMessage: '収穫精度: 注意。',
    });

    expect(message).toBe('【注意】収穫精度（収穫ロボット1）［現在］: 収穫精度: 注意。');
  });

  it('古いデータで判定した「現在」で出た通知は、評価の種類の欄に「古いデータ」を添える（評価の種類と同じ位置。本文の先頭近く）。「期間の評価」・古くない「現在」は、今のまま', () => {
    const base = {
      viewpointName: '収穫速度',
      equipmentName: '収穫ロボット1',
      status: 'CAUTION',
      diagnosticMessage: '収穫速度: 注意。',
    } as const;

    expect(buildStatusChangeMessage({ ...base, horizon: 'SHORT', basisStale: true })).toBe(
      '【注意】収穫速度（収穫ロボット1）［現在・古いデータ］: 収穫速度: 注意。',
    );
    expect(buildStatusChangeMessage({ ...base, horizon: 'SHORT', basisStale: false })).toBe(
      '【注意】収穫速度（収穫ロボット1）［現在］: 収穫速度: 注意。',
    );
    expect(buildStatusChangeMessage({ ...base, horizon: 'SHORT' })).toBe(
      '【注意】収穫速度（収穫ロボット1）［現在］: 収穫速度: 注意。',
    );
    // 「期間の評価」の通知には、付けない（古いデータは、「現在」だけの概念）
    expect(buildStatusChangeMessage({ ...base, horizon: 'LONG', basisStale: true })).toBe(
      '【注意】収穫速度（収穫ロボット1）［期間の評価］: 収穫速度: 注意。',
    );
  });

  it('判断基準の変更による変化の通知は、評価の種類のあとに「判断基準の変更による」を示す。通常の変化には示さない', () => {
    const base = {
      viewpointName: '収穫速度',
      equipmentName: '収穫ロボット1',
      status: 'CAUTION',
      diagnosticMessage: '収穫速度: 注意。',
    } as const;

    expect(buildStatusChangeMessage({ ...base, horizon: 'SHORT', criteriaChange: true })).toBe(
      '【注意】収穫速度（収穫ロボット1）［現在］（判断基準の変更による）: 収穫速度: 注意。',
    );
    expect(
      buildStatusChangeMessage({
        ...base,
        horizon: 'SHORT',
        basisStale: true,
        criteriaChange: true,
      }),
    ).toBe(
      '【注意】収穫速度（収穫ロボット1）［現在・古いデータ］（判断基準の変更による）: 収穫速度: 注意。',
    );
    expect(buildStatusChangeMessage({ ...base, horizon: 'LONG', criteriaChange: false })).toBe(
      '【注意】収穫速度（収穫ロボット1）［期間の評価］: 収穫速度: 注意。',
    );
  });

  describe('通知の評価の種類の選び方（ADR-0028 の D-1）', () => {
    it('「現在」だけが、通知するステータスなら、「現在」', () => {
      expect(selectStatusChangeHorizon('ERROR', 'ERROR')).toBe('SHORT');
    });

    it('「期間の評価」だけが、通知するステータスなら、「期間の評価」（「現在」が、より良い・不明のとき）', () => {
      expect(selectStatusChangeHorizon('ERROR', 'NORMAL')).toBe('LONG');
      expect(selectStatusChangeHorizon('CAUTION', 'UNKNOWN')).toBe('LONG');
    });

    it('「現在」と「期間の評価」が同じ悪さのときは、「現在」を選ぶ（推奨アクションの帯と同じ）', () => {
      expect(selectStatusChangeHorizon('CAUTION', 'CAUTION')).toBe('SHORT');
    });

    it('「現在」を持たない観点（短期の結果がない）は、常に「期間の評価」', () => {
      expect(selectStatusChangeHorizon('ERROR', null)).toBe('LONG');
    });
  });
});

describe('取り込んだ値の品質の判定', () => {
  const observedAt = new Date('2026-10-09T02:00:00Z');
  const context = {
    observedAt,
    receivedAt: new Date('2026-10-09T02:05:00Z'),
    lateAfterMinutes: DEFAULT_LATE_AFTER_MINUTES,
    futureToleranceMinutes: DEFAULT_FUTURE_TOLERANCE_MINUTES,
    statusCodes: statusCodeMap(),
  };

  it('範囲内の値は有効にする', () => {
    expect(classifyValue('humidityPercent', 55, context)).toEqual({ quality: 'VALID' });
    expect(classifyValue('humidityPercent', 0, context)).toEqual({ quality: 'VALID' });
    expect(classifyValue('humidityPercent', 100, context)).toEqual({ quality: 'VALID' });
    expect(classifyValue('statusCode', 'RUNNING', context)).toEqual({ quality: 'VALID' });
  });

  it('1 果実あたりの収穫時間は、データとしては 3,600 秒まで有効（手動入力の上限 1800 秒より広い）', () => {
    expect(classifyValue('harvestSecondsPerFruit', 301, context)).toEqual({ quality: 'VALID' });
    expect(classifyValue('harvestSecondsPerFruit', 3600, context)).toEqual({ quality: 'VALID' });
  });

  it.each([
    ['温度の下限', 'temperatureCelsius', -50],
    ['温度の上限', 'temperatureCelsius', 100],
    ['照度の下限', 'illuminanceLux', 0],
    ['照度の上限', 'illuminanceLux', 200_000],
    ['CO2 濃度の下限', 'co2Ppm', 0],
    ['CO2 濃度の上限', 'co2Ppm', 10_000],
    ['1 果実あたりの収穫時間の下限', 'harvestSecondsPerFruit', 0],
    ['1 果実あたりの収穫時間の上限', 'harvestSecondsPerFruit', 3600],
  ] as const)('範囲の境界値（%s）は有効にする（D-10）', (_name, itemKey, value) => {
    expect(classifyValue(itemKey, value, context)).toEqual({ quality: 'VALID' });
  });

  it('値がなければ欠損にする（0 で代用しない）', () => {
    expect(classifyValue('humidityPercent', null, context)).toEqual({ quality: 'MISSING' });
    expect(classifyValue('humidityPercent', undefined, context)).toEqual({ quality: 'MISSING' });
  });

  it.each([
    ['湿度が範囲外（100超）', 'humidityPercent', 100.1],
    ['湿度が範囲外（0未満）', 'humidityPercent', -0.1],
    ['整数の項目に小数', 'harvestCount', 1.5],
    ['数値の項目に文字列', 'temperatureCelsius', 'abc'],
    ['数値の項目に無限大', 'temperatureCelsius', Number.POSITIVE_INFINITY],
    ['ステータスコードに数値', 'statusCode', 5],
    ['定義にないステータスコード', 'statusCode', 'NOT_DEFINED'],
    ['温度が範囲外（−50 未満）', 'temperatureCelsius', -50.1],
    ['温度が範囲外（100 超）', 'temperatureCelsius', 100.1],
    ['照度が範囲外（0 未満）', 'illuminanceLux', -1],
    ['照度が範囲外（200,000 超）', 'illuminanceLux', 200_001],
    ['CO2 濃度が範囲外（0 未満）', 'co2Ppm', -1],
    ['CO2 濃度が範囲外（10,000 超）', 'co2Ppm', 10_001],
    ['1 果実あたりの収穫時間が範囲外（0 未満）', 'harvestSecondsPerFruit', -0.1],
    ['1 果実あたりの収穫時間が範囲外（3,600 秒超）', 'harvestSecondsPerFruit', 3600.1],
  ] as const)('%s は不正にする', (_name, itemKey, value) => {
    expect(classifyValue(itemKey, value, context).quality).toBe('INVALID');
  });

  it('カタログにない項目は不正にして、理由を返す', () => {
    expect(classifyValue('unknownItem', 1, context)).toMatchObject({
      quality: 'INVALID',
      reason: expect.stringContaining('unknownItem'),
    });
  });

  it('計測日時が受信日時より未来（時計のずれの許容を超える）なら不正にする', () => {
    const future = { ...context, observedAt: new Date('2026-10-09T02:30:00Z') };
    const slightlyFuture = { ...context, observedAt: new Date('2026-10-09T02:08:00Z') };

    expect(classifyValue('humidityPercent', 50, future)).toMatchObject({ quality: 'INVALID' });
    expect(classifyValue('humidityPercent', 50, slightlyFuture).quality).toBe('VALID');
  });

  it('未来の許容は、設定値で変えられる（既定 5 分。ちょうどは許容。D-13）', () => {
    const fiveMinutesAhead = { ...context, observedAt: new Date('2026-10-09T02:10:00Z') };
    const sixMinutesAhead = { ...context, observedAt: new Date('2026-10-09T02:11:00Z') };

    expect(classifyValue('humidityPercent', 50, fiveMinutesAhead).quality).toBe('VALID');
    expect(classifyValue('humidityPercent', 50, sixMinutesAhead).quality).toBe('INVALID');
    expect(
      classifyValue('humidityPercent', 50, { ...sixMinutesAhead, futureToleranceMinutes: 10 })
        .quality,
    ).toBe('VALID');
    expect(
      classifyValue('humidityPercent', 50, { ...fiveMinutesAhead, futureToleranceMinutes: 0 })
        .quality,
    ).toBe('INVALID');
  });

  it('受信が計測から基準の時間より遅れたら遅延にする（ちょうどは遅延ではない）', () => {
    const justOnTime = { ...context, receivedAt: new Date(observedAt.getTime() + 60 * 60_000) };
    const late = { ...context, receivedAt: new Date(observedAt.getTime() + 60 * 60_000 + 1000) };

    expect(classifyValue('humidityPercent', 50, justOnTime).quality).toBe('VALID');
    expect(classifyValue('humidityPercent', 50, late).quality).toBe('LATE');
  });

  it('観測値のテスト用の生成関数は、カタログにない項目を拒否する', () => {
    expect(() => observation({ itemKey: 'notInCatalog', value: 1 })).toThrow('カタログにない項目');
  });

  it('計測日時が不正（日時として読めない）なら、有効な値でも不正にする', () => {
    const invalidDate = { ...context, observedAt: new Date('invalid') };

    expect(classifyValue('humidityPercent', 50, invalidDate)).toEqual({
      quality: 'INVALID',
      reason: '計測日時が不正です',
    });
  });

  it('計測日時が不正なら、値がなくても、欠損ではなく不正にする', () => {
    const invalidDate = { ...context, observedAt: new Date('invalid') };

    expect(classifyValue('humidityPercent', null, invalidDate)).toEqual({
      quality: 'INVALID',
      reason: '計測日時が不正です',
    });
  });

  it('カタログにない項目は、計測日時が不正でも、項目の理由を返す（判定の優先順位）', () => {
    const invalidDate = { ...context, observedAt: new Date('invalid') };

    expect(classifyValue('unknownItem', 1, invalidDate)).toMatchObject({
      quality: 'INVALID',
      reason: expect.stringContaining('未定義の項目です'),
    });
  });

  it('未来の許容の既定は、取り込みと手動入力で同じ値（定義は 1 か所）', () => {
    expect(DEFAULT_FUTURE_TOLERANCE_MINUTES).toBe(FUTURE_TOLERANCE_MINUTES);
  });
});
