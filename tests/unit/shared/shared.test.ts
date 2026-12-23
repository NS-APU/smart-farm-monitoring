import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  ITEM_CATALOG,
  findItemDefinition,
  isValidItemValue,
  itemsOfCategory,
  satisfactionItemKey,
} from '@smart-farm/shared/constants/items';
import {
  formatMetricValue,
  formatMetricValueParts,
  getMetricMeta,
  MISSING_VALUE_TEXT,
} from '@smart-farm/shared/constants/metrics';
import {
  DEFAULT_PERIOD_DAYS,
  PERIOD_DAYS_OPTIONS,
  STATUS_BASIS_PERIOD_DAYS,
} from '@smart-farm/shared/constants/status';
import {
  KEY_VIEWPOINT_IDS,
  VIEWPOINTS,
  VIEWPOINT_IDS,
  defaultPeriodDays,
  statusPeriodDays,
  findViewpointMeta,
  viewpointsForEquipmentType,
} from '@smart-farm/shared/constants/viewpoints';
import { AppError, isAppError } from '@smart-farm/shared/errors';
import {
  AuthenticatedUserSchema,
  ChangePasswordRequestSchema,
  PASSWORD_MIN_LENGTH,
  PasswordSchema,
  findPasswordPolicyViolation,
} from '@smart-farm/shared/schemas/auth';
import { toEquipmentId, toUserId } from '@smart-farm/shared/schemas/common';
import {
  CriterionSchema,
  findThresholdOrderViolation,
  validateCriteriaInput,
} from '@smart-farm/shared/schemas/criteria';
import { EquipmentSchema } from '@smart-farm/shared/schemas/equipment';
import { observationKey } from '@smart-farm/shared/schemas/observation';
import { PageQuerySchema } from '@smart-farm/shared/schemas/api';

describe('観点の定義', () => {
  it('10観点を、表示順（収穫精度 → … → 満足度）で持つ', () => {
    expect(VIEWPOINTS.map((viewpoint) => viewpoint.name)).toEqual([
      '収穫精度',
      '収穫速度',
      '環境適応性',
      '操作性',
      'メンテナンス性',
      'コスト効率',
      '安全性',
      'データ活用度合い',
      '耐久性',
      '満足度',
    ]);
  });

  it('設備の種別ごとに、評価する観点を決める', () => {
    expect(viewpointsForEquipmentType('FACILITY')).toHaveLength(10);
    expect(viewpointsForEquipmentType('ROBOT').map((viewpoint) => viewpoint.id)).toEqual([
      'harvestAccuracy',
      'harvestSpeed',
      'operability',
      'maintainability',
      'costEfficiency',
      'safety',
      'durability',
    ]);
    expect(viewpointsForEquipmentType('SENSOR').map((viewpoint) => viewpoint.id)).toEqual([
      'environmentalAdaptability',
    ]);
  });

  it('観点の識別子から観点を引く。存在しなければ undefined', () => {
    expect(findViewpointMeta('safety')?.name).toBe('安全性');
    expect(findViewpointMeta('nothing')).toBeUndefined();
  });
});

describe('重点 2 観点（ダッシュボードの「現在」のカード）', () => {
  it('収穫速度・環境適応性の 2 つで、表示順に並ぶ（収穫精度は、「現在」を持たない）', () => {
    expect(KEY_VIEWPOINT_IDS).toEqual(['harvestSpeed', 'environmentalAdaptability']);
  });
});

describe('表示の既定の長期の期間（期間を選ばないときの表示。全観点で 30 日）', () => {
  it('満足度も、ほかの観点も、30 日', () => {
    expect(defaultPeriodDays('satisfaction')).toBe(30);
    for (const viewpointId of VIEWPOINT_IDS.filter((id) => id !== 'satisfaction')) {
      expect(defaultPeriodDays(viewpointId)).toBe(DEFAULT_PERIOD_DAYS);
    }
    expect(DEFAULT_PERIOD_DAYS).toBe(30);
  });

  it('既定の期間は、選べる長期の期間のいずれか。知らない観点は、共通の既定', () => {
    for (const viewpointId of VIEWPOINT_IDS) {
      expect(PERIOD_DAYS_OPTIONS).toContain(defaultPeriodDays(viewpointId));
    }
    expect(defaultPeriodDays('noSuchViewpoint')).toBe(DEFAULT_PERIOD_DAYS);
  });
});

describe('最終ステータス（通知・連携・変化の記録の基準）の長期の期間（表示の既定とは別。ADR-0028）', () => {
  it('満足度は 30 日。ほかの観点は 7 日（表示の既定の 30 日とは、別）', () => {
    expect(statusPeriodDays('satisfaction')).toBe(30);
    for (const viewpointId of VIEWPOINT_IDS.filter((id) => id !== 'satisfaction')) {
      expect(statusPeriodDays(viewpointId)).toBe(STATUS_BASIS_PERIOD_DAYS);
    }
    expect(STATUS_BASIS_PERIOD_DAYS).toBe(7);
    expect(STATUS_BASIS_PERIOD_DAYS).not.toBe(DEFAULT_PERIOD_DAYS);
  });

  it('基準の期間は、選べる長期の期間のいずれか（評価のジョブが、毎回その期間の結果を作る）。知らない観点は、共通の 7 日', () => {
    for (const viewpointId of VIEWPOINT_IDS) {
      expect(PERIOD_DAYS_OPTIONS).toContain(statusPeriodDays(viewpointId));
    }
    expect(statusPeriodDays('noSuchViewpoint')).toBe(STATUS_BASIS_PERIOD_DAYS);
  });
});

describe('データ項目のカタログ', () => {
  it('項目の識別子は重複しない', () => {
    const keys = ITEM_CATALOG.map((item) => item.itemKey);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('すべてのカテゴリに、項目がある', () => {
    for (const category of CATEGORIES) {
      expect(itemsOfCategory(category).length).toBeGreaterThan(0);
    }
  });

  it('満足度の項目は、満足度以外の9観点に対して持つ', () => {
    expect(itemsOfCategory('SATISFACTION')).toHaveLength(9);
    expect(findItemDefinition(satisfactionItemKey('safety'))).toMatchObject({
      min: 1,
      max: 5,
      valueType: 'integer',
    });
  });

  it('項目が見つからなければ undefined', () => {
    expect(findItemDefinition('nothing')).toBeUndefined();
  });

  it.each([
    ['harvestCount', 0, true],
    ['harvestCount', 3, true],
    ['harvestCount', -1, false],
    ['harvestCount', 2.5, false],
    ['humidityPercent', 100, true],
    ['humidityPercent', 100.5, false],
    ['temperatureCelsius', -5.5, true],
    ['temperatureCelsius', Number.NaN, false],
    ['temperatureCelsius', '20', false],
    ['statusCode', 'RUNNING', true],
    ['statusCode', '', false],
    ['statusCode', 1, false],
    [satisfactionItemKey('safety'), 5, true],
    [satisfactionItemKey('safety'), 0, false],
    [satisfactionItemKey('safety'), 6, false],
  ] as const)('%s に %s を入力すると、有効かどうかは %s', (itemKey, value, expected) => {
    const item = findItemDefinition(itemKey);
    if (item === undefined) {
      throw new Error('テストの前提: 項目がカタログにある');
    }

    expect(isValidItemValue(item, value)).toBe(expected);
  });
});

describe('メトリクスの表示', () => {
  it('単位つきで、定義された桁数に整形する', () => {
    expect(formatMetricValue('marketableFruitRatePercent', 90)).toBe('90.0%');
    expect(formatMetricValue('economicProductivity', 1.234)).toBe('1.23');
    expect(formatMetricValue('harvestCount', 12)).toBe('12個');
  });

  it('欠損は「—」で表示する', () => {
    expect(formatMetricValue('mttrHours', null)).toBe(MISSING_VALUE_TEXT);
    expect(formatMetricValue('mttrHours', undefined)).toBe(MISSING_VALUE_TEXT);
  });

  it('非有限値（NaN・Infinity）は欠損と同じ「—」で表示する', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(formatMetricValue('marketableFruitRatePercent', value)).toBe(MISSING_VALUE_TEXT);
      expect(formatMetricValueParts('marketableFruitRatePercent', value)).toEqual({
        number: MISSING_VALUE_TEXT,
        unit: '',
      });
    }
  });

  it('数値と単位に分けて整形できる（画面が、数値を大きく、単位を小さく示すため）。つなぐと、整形した文字列と同じ。欠損は、単位なしの「—」', () => {
    expect(formatMetricValueParts('marketableFruitRatePercent', 90)).toEqual({
      number: '90.0',
      unit: '%',
    });
    expect(formatMetricValueParts('economicProductivity', 1.234)).toEqual({
      number: '1.23',
      unit: '',
    });
    expect(formatMetricValueParts('mttrHours', null)).toEqual({
      number: MISSING_VALUE_TEXT,
      unit: '',
    });
    for (const [metricId, value] of [
      ['harvestCount', 12],
      ['marketableFruitRatePercent', 90],
      ['mttrHours', undefined],
    ] as const) {
      const { number, unit } = formatMetricValueParts(metricId, value);
      expect(`${number}${unit}`).toBe(formatMetricValue(metricId, value));
    }
  });

  it('定義にない識別子は、識別子をそのままラベルにする', () => {
    expect(getMetricMeta('totallyUnknown')).toEqual({
      label: 'totallyUnknown',
      unit: '',
      fractionDigits: 1,
    });
  });

  it('小数の項目は、カタログの単位から補う', () => {
    expect(getMetricMeta('temperatureCelsius')).toMatchObject({
      label: '温度',
      unit: '℃',
      fractionDigits: 1,
    });
  });
});

describe('判断基準の検証', () => {
  const valid = {
    criteria: [
      {
        indicator: 'mttrHours',
        kind: 'UPPER',
        thresholds: { cautionFrom: 5, errorFrom: 10 },
        label: '条件',
      },
    ],
  };

  it('正しい判断基準は、エラーなし', () => {
    expect(validateCriteriaInput(valid)).toEqual([]);
  });

  it.each([
    [
      '上限型: 注意開始値と異常開始値が同じ',
      { kind: 'UPPER', thresholds: { cautionFrom: 10, errorFrom: 10 } },
    ],
    [
      '上限型: 注意開始値が異常開始値より大きい',
      { kind: 'UPPER', thresholds: { cautionFrom: 11, errorFrom: 10 } },
    ],
    [
      '下限型: 異常下限が注意下限以上',
      { kind: 'LOWER', thresholds: { errorBelow: 90, cautionBelow: 80 } },
    ],
    [
      '範囲型: 正常下限が正常上限以上',
      {
        kind: 'RANGE',
        thresholds: { errorLower: 0, normalLower: 30, normalUpper: 20, errorUpper: 40 },
      },
    ],
    [
      '範囲型: 異常下限が正常下限以上',
      {
        kind: 'RANGE',
        thresholds: { errorLower: 10, normalLower: 10, normalUpper: 20, errorUpper: 40 },
      },
    ],
    [
      '範囲型: 正常上限が異常上限以上',
      {
        kind: 'RANGE',
        thresholds: { errorLower: 0, normalLower: 10, normalUpper: 40, errorUpper: 40 },
      },
    ],
  ])('%s は保存できない', (_name, override) => {
    const errors = validateCriteriaInput({
      criteria: [{ indicator: 'mttrHours', label: '条件', ...override }],
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]?.name).toBe('criteria.0.thresholds');
  });

  it('範囲型の正しい組み合わせは保存できる', () => {
    const criterion = {
      indicator: 'a',
      kind: 'RANGE',
      thresholds: { errorLower: 0, normalLower: 10, normalUpper: 25, errorUpper: 35 },
      label: '温度',
    };

    expect(CriterionSchema.safeParse(criterion).success).toBe(true);
    expect(
      findThresholdOrderViolation({
        ...criterion,
        kind: 'RANGE',
        thresholds: criterion.thresholds,
      }),
    ).toBeNull();
  });

  it('数値でない閾値は保存できない', () => {
    const errors = validateCriteriaInput({
      criteria: [
        {
          indicator: 'mttrHours',
          kind: 'UPPER',
          thresholds: { cautionFrom: 'x', errorFrom: 10 },
          label: '条件',
        },
      ],
    });

    expect(errors[0]).toMatchObject({
      name: 'criteria.0.thresholds.cautionFrom',
      message: '閾値は数値で指定してください。',
    });
  });

  it('条件名が空欄または200文字超なら保存できない', () => {
    const withLabel = (label: string) => ({
      criteria: [
        {
          indicator: 'mttrHours',
          kind: 'UPPER',
          thresholds: { cautionFrom: 1, errorFrom: 2 },
          label,
        },
      ],
    });

    expect(validateCriteriaInput(withLabel('   '))[0]?.name).toBe('criteria.0.label');
    expect(validateCriteriaInput(withLabel('あ'.repeat(201)))[0]?.name).toBe('criteria.0.label');
    expect(validateCriteriaInput(withLabel('あ'.repeat(200)))).toEqual([]);
  });

  it('条件が0件、または20件を超えるときは保存できない', () => {
    const criterion = valid.criteria[0];

    expect(validateCriteriaInput({ criteria: [] })[0]?.name).toBe('criteria');
    expect(
      validateCriteriaInput({ criteria: Array.from({ length: 20 }, () => criterion) }),
    ).toEqual([]);
    expect(
      validateCriteriaInput({ criteria: Array.from({ length: 21 }, () => criterion) })[0]?.name,
    ).toBe('criteria');
  });
});

describe('パスワードの条件', () => {
  it.each([
    ['Abcdef1', false],
    ['Abcdefg1', true],
    ['abcdefg1', false],
    ['ABCDEFG1', false],
    ['Abcdefgh', false],
    ['', false],
  ] as const)('%s は、条件を満たすかどうか: %s', (password, expected) => {
    expect(findPasswordPolicyViolation(password) === null).toBe(expected);
    expect(PasswordSchema.safeParse(password).success).toBe(expected);
  });

  it(`最低${String(PASSWORD_MIN_LENGTH)}文字を求める`, () => {
    expect(findPasswordPolicyViolation('Ab1')).toContain(String(PASSWORD_MIN_LENGTH));
  });
});

describe('パスワードの変更の入力・認証済みの利用者（D-45）', () => {
  it('パスワードの変更: 現在のパスワードは必須（128 文字まで）。新しいパスワードは、パスワードの条件を満たすこと', () => {
    const valid = { currentPassword: 'Dummy-Passw0rd-1', newPassword: 'Abcdefg1' };

    expect(ChangePasswordRequestSchema.safeParse(valid).success).toBe(true);
    expect(ChangePasswordRequestSchema.safeParse({ ...valid, currentPassword: '' }).success).toBe(
      false,
    );
    expect(
      ChangePasswordRequestSchema.safeParse({ ...valid, currentPassword: 'a'.repeat(129) }).success,
    ).toBe(false);
    expect(
      ChangePasswordRequestSchema.safeParse({ ...valid, newPassword: 'abcdefg1' }).success,
    ).toBe(false);
    expect(ChangePasswordRequestSchema.safeParse({ currentPassword: 'x' }).success).toBe(false);
  });

  it('認証済みの利用者: 変更が必要な旨（mustChangePassword）の指定がなければ false（この項目ができる前の、保存済みのセッション）', () => {
    const user = { userId: 'u-1', userName: 'U', role: 'worker', permissions: [] };

    expect(AuthenticatedUserSchema.parse(user).mustChangePassword).toBe(false);
    expect(
      AuthenticatedUserSchema.parse({ ...user, mustChangePassword: true }).mustChangePassword,
    ).toBe(true);
  });
});

describe('設備・識別子・観測値のスキーマ', () => {
  const base = {
    equipmentId: 'ROBOT-1',
    name: 'ロボット',
    isDeleted: false,
    createdAt: '2026-10-01T00:00:00Z',
  };

  it('ロボット・センサーは親のハウスが必須で、ハウスは親を持てない', () => {
    expect(EquipmentSchema.safeParse({ ...base, equipmentType: 'ROBOT' }).success).toBe(false);
    expect(
      EquipmentSchema.safeParse({ ...base, equipmentType: 'ROBOT', facilityId: 'HOUSE-1' }).success,
    ).toBe(true);
    expect(EquipmentSchema.safeParse({ ...base, equipmentType: 'FACILITY' }).success).toBe(true);
    expect(
      EquipmentSchema.safeParse({ ...base, equipmentType: 'FACILITY', facilityId: 'HOUSE-1' })
        .success,
    ).toBe(false);
  });

  it('名称は必須で、前後の空白は除く', () => {
    expect(
      EquipmentSchema.safeParse({ ...base, equipmentType: 'FACILITY', name: '  ' }).success,
    ).toBe(false);
    expect(
      EquipmentSchema.parse({ ...base, equipmentType: 'FACILITY', name: ' ハウス ' }).name,
    ).toBe('ハウス');
  });

  it('識別子は、英数字・ハイフン・アンダースコアのみで、先頭は英数字', () => {
    expect(toEquipmentId('HOUSE_01-a')).toBe('HOUSE_01-a');
    expect(() => toEquipmentId('-bad')).toThrow();
    expect(() => toEquipmentId('日本語')).toThrow();
    expect(() => toUserId('')).toThrow();
  });

  it('観測値の一意キーは、設備・項目・計測日時・取得元から作る', () => {
    expect(
      observationKey({
        equipmentId: toEquipmentId('ROBOT-1'),
        itemKey: 'harvestCount',
        observedAt: '2026-10-09T01:00:00.000Z',
        source: 'MANUAL',
      }),
    ).toBe('ROBOT-1#harvestCount#2026-10-09T01:00:00.000Z#MANUAL');
  });
});

describe('エラー型とページ分割', () => {
  it('AppError は、コード・メッセージ・項目ごとのエラー・原因を持つ', () => {
    const cause = new Error('原因');
    const error = new AppError('VALIDATION_ERROR', '入力が不正です', {
      fields: [{ name: 'a', message: 'b' }],
      cause,
    });

    expect(error).toBeInstanceOf(Error);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(new Error('x'))).toBe(false);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.fields).toEqual([{ name: 'a', message: 'b' }]);
    expect(error.cause).toBe(cause);
    expect(new AppError('NOT_FOUND', 'なし').fields).toEqual([]);
  });

  it('ページ分割の既定は20件で、1〜100件に制限する', () => {
    expect(PageQuerySchema.parse({}).limit).toBe(20);
    expect(PageQuerySchema.parse({ limit: '50' }).limit).toBe(50);
    expect(PageQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(PageQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });
});
