import { describe, expect, it } from 'vitest';
import type { StatusDetail } from '@smart-farm/shared/schemas/evaluation';
import { getDefaultCriteria } from '../../../../src/shared/constants/default-criteria.ts';
import { evaluateHorizon } from '../../../../src/backend/domain/evaluation/engine.ts';
import {
  buildDiagnosticMessage,
  CUSTOM_CRITERIA_NOTE,
} from '../../../../src/backend/domain/evaluation/messages.ts';
import { getViewpointDefinition } from '../../../../src/backend/domain/evaluation/viewpoints/registry.ts';

const ACCURACY_DETAILS = ['可販果率 75.0%（異常）', '認識精度 92.0%（正常）'] as const;

describe('診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す）', () => {
  it('異常: 最も悪い指標を「原因」として先頭に示し、残りの指標を続ける', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'ERROR',
      reason: '',
      details: ACCURACY_DETAILS,
      detailStatuses: ['ERROR', 'NORMAL'],
      isCustomCriteria: false,
    });

    expect(message).toBe('収穫精度: 異常。原因: 可販果率 75.0%（異常）。認識精度 92.0%（正常）');
  });

  it('注意: 最も悪い指標が、並びの後ろにあっても、原因として先頭に示す', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'CAUTION',
      reason: '',
      details: ['可販果率 95.0%（正常）', '認識精度 85.0%（注意）'],
      detailStatuses: ['NORMAL', 'CAUTION'],
      isCustomCriteria: false,
    });

    expect(message).toBe('収穫精度: 注意。原因: 認識精度 85.0%（注意）。可販果率 95.0%（正常）');
  });

  it('同じ悪さの指標が複数あるときは、すべてを原因として「、」でつなぐ', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'environmentalAdaptability',
      status: 'ERROR',
      reason: '',
      details: [
        '温度 40.0℃（異常）',
        '湿度 60.0%（正常）',
        '照度 60,000lx（異常）',
        'CO2濃度 900ppm（注意）',
      ],
      detailStatuses: ['ERROR', 'NORMAL', 'ERROR', 'CAUTION'],
      isCustomCriteria: false,
    });

    expect(message).toBe(
      '環境適応性: 異常。原因: 温度 40.0℃（異常）、照度 60,000lx（異常）。湿度 60.0%（正常）、CO2濃度 900ppm（注意）',
    );
  });

  it('残りの指標がなければ、原因の文だけにする', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'ERROR',
      reason: '',
      details: ['可販果率 75.0%（異常）'],
      detailStatuses: ['ERROR'],
      isCustomCriteria: false,
    });

    expect(message).toBe('収穫精度: 異常。原因: 可販果率 75.0%（異常）。');
  });

  it('すべての指標が同じ悪さなら、原因にすべてを示し、残りはない', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'ERROR',
      reason: '',
      details: ['可販果率 75.0%（異常）', '認識精度 70.0%（異常）'],
      detailStatuses: ['ERROR', 'ERROR'],
      isCustomCriteria: false,
    });

    expect(message).toBe('収穫精度: 異常。原因: 可販果率 75.0%（異常）、認識精度 70.0%（異常）。');
  });

  it('カスタムの判断基準の注記は、末尾に付ける（残りがあるとき・ないとき）', () => {
    const withRest = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'ERROR',
      reason: '',
      details: ACCURACY_DETAILS,
      detailStatuses: ['ERROR', 'NORMAL'],
      isCustomCriteria: true,
    });
    const withoutRest = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'ERROR',
      reason: '',
      details: ['可販果率 75.0%（異常）'],
      detailStatuses: ['ERROR'],
      isCustomCriteria: true,
    });

    expect(withRest).toBe(
      `収穫精度: 異常。原因: 可販果率 75.0%（異常）。認識精度 92.0%（正常） ${CUSTOM_CRITERIA_NOTE}。`,
    );
    expect(withoutRest).toBe(
      `収穫精度: 異常。原因: 可販果率 75.0%（異常）。 ${CUSTOM_CRITERIA_NOTE}。`,
    );
  });

  it('判定が渡されないときは、これまでどおり、指標を並べるだけにする', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'ERROR',
      reason: '',
      details: ACCURACY_DETAILS,
      isCustomCriteria: false,
    });

    expect(message).toBe('収穫精度: 異常。可販果率 75.0%（異常）、認識精度 92.0%（正常）');
  });

  it('正常は、判定が渡されても、全指標を並べる（原因は示さない）', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'NORMAL',
      reason: '',
      details: ['可販果率 95.0%（正常）', '認識精度 96.0%（正常）'],
      detailStatuses: ['NORMAL', 'NORMAL'],
      isCustomCriteria: false,
    });

    expect(message).toBe('収穫精度: 正常。可販果率 95.0%（正常）、認識精度 96.0%（正常）');
  });

  it('不明は、判定が渡されても、理由を示す（原因は示さない）', () => {
    const message = buildDiagnosticMessage({
      viewpointId: 'harvestAccuracy',
      status: 'UNKNOWN',
      reason: '未取得の項目: 収穫数',
      details: [],
      detailStatuses: [],
      isCustomCriteria: false,
    });

    expect(message).toBe('収穫精度: データ不足のため評価できません。未取得の項目: 収穫数');
  });
});

describe('評価の診断メッセージ（評価エンジンが、指標ごとの判定を渡す）', () => {
  const STOPPED: StatusDetail = { code: 'STOPPED', name: '停止中', category: 'CAUTION' };
  const FALLEN: StatusDetail = { code: 'FALLEN', name: '転倒（姿勢異常）', category: 'ERROR' };
  const SPEED = { harvestOperatingHours: 1, travelStoppedHours: 0.04, harvestCount: 100 };

  function evaluate(
    viewpointId: Parameters<typeof getViewpointDefinition>[0],
    values: Record<string, number>,
    status: StatusDetail | null = null,
    horizon?: 'SHORT' | 'LONG',
  ) {
    return evaluateHorizon({
      definition: getViewpointDefinition(viewpointId),
      measures: { values, status },
      criteria: getDefaultCriteria(viewpointId),
      ...(horizon === undefined ? {} : { horizon }),
    });
  }

  it('収穫精度が異常のとき、可販果率（異常）を原因として先頭に示し、認識精度を残りに示す', () => {
    const result = evaluate('harvestAccuracy', {
      harvestCount: 100,
      damagedFruitCount: 15,
      wrongHarvestCount: 10,
      missedFruitCount: 8,
    });

    expect(result.status).toBe('ERROR');
    expect(result.diagnosticMessage).toMatch(
      /^収穫精度: 異常。原因: 可販果率 75\.0%（異常）。認識精度 /,
    );
  });

  it('環境適応性が注意のとき、注意の指標を原因として先頭に示す（残りは、その後ろ）', () => {
    const result = evaluate('environmentalAdaptability', {
      temperatureCelsius: 30,
      humidityPercent: 60,
      illuminanceLux: 30000,
      co2Ppm: 900,
    });

    expect(result.status).toBe('CAUTION');
    expect(result.diagnosticMessage).toBe(
      '環境適応性: 注意。原因: 温度 30.0℃（注意）。湿度 60.0%（正常）、照度 30000lx（正常）、CO2濃度 900ppm（正常）',
    );
  });

  it('環境適応性が異常のとき、異常の指標だけを原因に示す（注意の指標は、残りに回す）', () => {
    const result = evaluate('environmentalAdaptability', {
      temperatureCelsius: 40,
      humidityPercent: 85,
      illuminanceLux: 30000,
      co2Ppm: 900,
    });

    expect(result.status).toBe('ERROR');
    expect(result.diagnosticMessage).toBe(
      '環境適応性: 異常。原因: 温度 40.0℃（異常）。湿度 85.0%（注意）、照度 30000lx（正常）、CO2濃度 900ppm（正常）',
    );
  });

  it('ステータスコードの指標が最も悪いとき、「ステータス {名称}（{カテゴリ}）」を原因として先頭に示す（異常・注意）', () => {
    const error = evaluate('harvestSpeed', SPEED, FALLEN, 'SHORT');
    const caution = evaluate('harvestSpeed', SPEED, STOPPED, 'SHORT');

    expect(error.diagnosticMessage).toMatch(
      /^収穫速度: 異常。原因: ステータス 転倒（姿勢異常）（異常）。/,
    );
    expect(caution.diagnosticMessage).toMatch(/^収穫速度: 注意。原因: ステータス 停止中（注意）。/);
  });

  it('変更した判断基準による判定には、原因のあとに、注記を付ける', () => {
    const result = evaluateHorizon({
      definition: getViewpointDefinition('environmentalAdaptability'),
      measures: {
        values: { temperatureCelsius: 40, humidityPercent: 60, illuminanceLux: 30000, co2Ppm: 900 },
        status: null,
      },
      criteria: {
        ...getDefaultCriteria('environmentalAdaptability'),
        isDefault: false,
        version: 'v2',
      },
    });

    expect(result.diagnosticMessage).toBe(
      `環境適応性: 異常。原因: 温度 40.0℃（異常）。湿度 60.0%（正常）、照度 30000lx（正常）、CO2濃度 900ppm（正常） ${CUSTOM_CRITERIA_NOTE}。`,
    );
  });

  it('正常のメッセージは、全指標を並べる。不明のメッセージは、理由を示す（原因は示さない）', () => {
    const normal = evaluate('environmentalAdaptability', {
      temperatureCelsius: 20,
      humidityPercent: 60,
      illuminanceLux: 30000,
      co2Ppm: 900,
    });
    const unknown = evaluate('harvestAccuracy', {});

    expect(normal.diagnosticMessage).toBe(
      '環境適応性: 正常。温度 20.0℃（正常）、湿度 60.0%（正常）、照度 30000lx（正常）、CO2濃度 900ppm（正常）',
    );
    expect(unknown.diagnosticMessage).toContain('データ不足のため評価できません');
    expect(unknown.diagnosticMessage).not.toContain('原因:');
  });
});
