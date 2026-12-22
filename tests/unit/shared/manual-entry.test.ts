import { describe, expect, it } from 'vitest';
import {
  MANUAL_INPUT_CATEGORIES,
  findItemDefinition,
  itemsOfCategory,
  manualCategoriesOfEquipmentType,
  type ItemDefinition,
} from '../../../src/shared/constants/items.ts';
import {
  FUTURE_TOLERANCE_MINUTES,
  MAX_NOTE_LENGTH,
  OLD_OBSERVED_AT_DAYS,
} from '../../../src/shared/constants/limits.ts';
import { PERIOD_DAYS_OPTIONS } from '../../../src/shared/constants/status.ts';
import {
  ManualEntryInputSchema,
  describeRange,
  findItemValueViolation,
  isOldObservedAt,
  manualItemsOfCategory,
  validateManualEntry,
  type ManualEntryDraft,
} from '../../../src/shared/schemas/manual-entry.ts';

const NOW = new Date('2026-10-09T03:00:00.000Z');

function draft(overrides: Partial<ManualEntryDraft> = {}): ManualEntryDraft {
  return {
    equipmentId: 'ROBOT-01',
    category: 'FAILURE',
    observedAt: '2026-10-09T02:00:00.000Z',
    items: { failureCount: 2 },
    note: '',
    ...overrides,
  };
}

function names(errors: readonly { name: string }[]): string[] {
  return errors.map((error) => error.name);
}

function item(key: string) {
  const found = findItemDefinition(key);
  if (found === undefined) {
    throw new Error(`項目がありません: ${key}`);
  }
  return found;
}

describe('manualItemsOfCategory', () => {
  it('カテゴリの項目のうち、手動入力できる項目だけを返す', () => {
    const keys = manualItemsOfCategory('FAILURE').map((definition) => definition.itemKey);
    expect(keys).toContain('failureCount');
    for (const definition of manualItemsOfCategory('ENVIRONMENT')) {
      expect(definition.origins).toContain('MANUAL');
    }
  });
});

describe('自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10）', () => {
  it('稼働情報の 4 項目と、収穫情報の収穫数・1 果実あたりの収穫時間を、手動入力の項目にする', () => {
    expect(manualItemsOfCategory('OPERATION').map((definition) => definition.itemKey)).toEqual([
      'operatingHours',
      'standbyHours',
      'harvestOperatingHours',
      'travelStoppedHours',
    ]);
    const harvest = manualItemsOfCategory('HARVEST').map((definition) => definition.itemKey);
    expect(harvest).toContain('harvestCount');
    expect(harvest).toContain('harvestSecondsPerFruit');
  });

  it('稼働情報の手動入力は、エラーなしで検証を通る（0 以上の数値）', () => {
    const items = {
      operatingHours: 5.5,
      standbyHours: 1,
      harvestOperatingHours: 4,
      travelStoppedHours: 0,
    };
    expect(validateManualEntry(draft({ category: 'OPERATION', items }), NOW)).toEqual([]);
    expect(
      validateManualEntry(draft({ category: 'OPERATION', items: { operatingHours: -1 } }), NOW),
    ).toEqual([
      { name: 'items.operatingHours', message: '稼働時間は0以上の数値で指定してください。' },
    ]);
  });

  it('収穫数は 0 以上の整数（手動入力）', () => {
    const harvest = (value: number) =>
      validateManualEntry(draft({ category: 'HARVEST', items: { harvestCount: value } }), NOW);
    expect(harvest(0)).toEqual([]);
    expect(harvest(12)).toEqual([]);
    expect(harvest(1.5)).toEqual([
      { name: 'items.harvestCount', message: '収穫数は0以上の整数で指定してください。' },
    ]);
    expect(harvest(-1)).toHaveLength(1);
  });

  describe('1 果実あたりの収穫時間: 手動入力は 0〜1800 秒（データとしては 0〜3,600 秒）', () => {
    const perFruit = (value: number) =>
      validateManualEntry(
        draft({ category: 'HARVEST', items: { harvestSecondsPerFruit: value } }),
        NOW,
      );

    it('説明に、手動入力の範囲を示す', () => {
      expect(describeRange(item('harvestSecondsPerFruit'))).toBe('0以上1800以下の数値');
    });

    it.each([0, 0.1, 1800])('%s 秒は有効（境界を含む）', (value) => {
      expect(perFruit(value)).toEqual([]);
    });

    it.each([-0.1, 1800.1, 3600])('%s 秒は、手動入力の範囲外（範囲を示すエラー）', (value) => {
      expect(perFruit(value)).toEqual([
        {
          name: 'items.harvestSecondsPerFruit',
          message: '1果実あたりの収穫時間は0以上1800以下の数値で指定してください。',
        },
      ]);
    });

    it('データとしての上限（3,600 秒）は、別に保つ（項目の定義）', () => {
      expect(item('harvestSecondsPerFruit')).toMatchObject({ max: 3600, manualMax: 1800 });
    });
  });
});

describe('describeRange（入力できる値の説明）', () => {
  it('下限だけの整数・数値、下限と上限のある整数を説明する', () => {
    expect(describeRange(item('operationStepCount'))).toBe('0以上の整数');
    expect(describeRange(item('operationMinutes'))).toBe('0以上の数値');
    expect(describeRange({ ...item('operationStepCount'), min: 1, max: 5 })).toBe(
      '1以上5以下の整数',
    );
  });

  it('環境情報の項目は、データとして許容する範囲（上限・下限）を説明する（D-10）', () => {
    expect(describeRange(item('temperatureCelsius'))).toBe('-50以上100以下の数値');
    expect(describeRange(item('humidityPercent'))).toBe('0以上100以下の数値');
    expect(describeRange(item('illuminanceLux'))).toBe('0以上200000以下の数値');
    expect(describeRange(item('co2Ppm'))).toBe('0以上10000以下の数値');
  });

  it('範囲がなければ、型だけを説明する', () => {
    const full = item('operationStepCount');
    const withoutMin: ItemDefinition = {
      itemKey: full.itemKey,
      category: full.category,
      label: full.label,
      unit: full.unit,
      valueType: full.valueType,
      aggregation: full.aggregation,
      origins: full.origins,
    };
    expect(describeRange(withoutMin)).toBe('整数');
    expect(describeRange({ ...withoutMin, valueType: 'number' })).toBe('数値');
  });
});

describe('findItemValueViolation', () => {
  it('正しい値は null。不正な値は、項目名と値の説明を含む理由を返す', () => {
    expect(findItemValueViolation(item('operationStepCount'), 3)).toBeNull();
    expect(findItemValueViolation(item('operationStepCount'), -1)).toBe(
      '操作ステップ数は0以上の整数で指定してください。',
    );
    expect(findItemValueViolation(item('operationStepCount'), 1.5)).not.toBeNull();
  });
});

describe('validateManualEntry（手動入力の検証）', () => {
  describe('項目間の制約: 収穫成功回数は、収穫試行回数以下', () => {
    const MESSAGE = '収穫成功回数は、収穫試行回数以下で入力してください。';
    const harvest = (items: Record<string, unknown>) =>
      validateManualEntry(draft({ category: 'HARVEST', items }), NOW);

    it('成功回数が試行回数以下なら、エラーなし（同じ値も可）', () => {
      expect(harvest({ harvestAttemptCount: 100, harvestSuccessCount: 95 })).toEqual([]);
      expect(harvest({ harvestAttemptCount: 100, harvestSuccessCount: 100 })).toEqual([]);
      expect(harvest({ harvestAttemptCount: 0, harvestSuccessCount: 0 })).toEqual([]);
    });

    it('成功回数が試行回数より大きければ、収穫成功回数の欄にエラーを返す', () => {
      expect(harvest({ harvestAttemptCount: 100, harvestSuccessCount: 101 })).toEqual([
        { name: 'items.harvestSuccessCount', message: MESSAGE },
      ]);
    });

    it('片方だけの入力は、比べない', () => {
      expect(harvest({ harvestSuccessCount: 500 })).toEqual([]);
      expect(harvest({ harvestAttemptCount: 0 })).toEqual([]);
    });

    it('収穫数など、他の項目とは比べない', () => {
      expect(
        harvest({ harvestCount: 1, harvestSuccessCount: 50, harvestAttemptCount: 60 }),
      ).toEqual([]);
    });

    it('値が不正（整数でない・負の値・数値でない）なら、項目ごとの誤りだけを返し、項目間の誤りは重ねない', () => {
      const outOfRange = harvest({ harvestAttemptCount: 1, harvestSuccessCount: 2.5 });
      expect(outOfRange.map((error) => error.name)).toEqual(['items.harvestSuccessCount']);
      expect(outOfRange[0]?.message).not.toBe(MESSAGE);
      const notNumber = harvest({ harvestAttemptCount: 'abc', harvestSuccessCount: 5 });
      expect(notNumber.map((error) => error.name)).toEqual(['items.harvestAttemptCount']);
      const negative = harvest({ harvestAttemptCount: -1, harvestSuccessCount: 5 });
      expect(negative.map((error) => error.name)).toEqual(['items.harvestAttemptCount']);
    });
  });

  it('正しい入力は、エラーなし', () => {
    expect(validateManualEntry(draft(), NOW)).toEqual([]);
  });

  it('必須の項目（設備・カテゴリ・計測日時・項目の値）が空なら、それぞれのエラーを返す', () => {
    const errors = validateManualEntry(
      draft({ equipmentId: ' ', category: '', observedAt: '', items: {} }),
      NOW,
    );
    expect(names(errors).sort()).toEqual(['category', 'equipmentId', 'items', 'observedAt']);
  });

  it('手動入力できないカテゴリ（不明な値）は、エラー', () => {
    expect(validateManualEntry(draft({ category: 'UNKNOWN', items: {} }), NOW)).toContainEqual({
      name: 'category',
      message: 'このカテゴリは手動で入力できません。',
    });
    expect(
      names(validateManualEntry(draft({ category: 'UNKNOWN', items: { failureCount: 1 } }), NOW)),
    ).toContain('category');
  });

  describe('ステータスコード（文字列の項目。ステータスのカテゴリ）', () => {
    const status = (value: unknown) =>
      validateManualEntry(draft({ category: 'STATUS', items: { statusCode: value } }), NOW);

    it('ステータスのカテゴリで、ステータスコードを、文字列で入力できる', () => {
      expect(manualItemsOfCategory('STATUS').map((definition) => definition.itemKey)).toEqual([
        'statusCode',
      ]);
      expect(status('RUNNING')).toEqual([]);
    });

    it.each([
      ['数値', 5],
      ['空の文字列', ''],
    ])('文字列でない・空のコード（%s）は、選択を求めるエラー', (_name, value) => {
      expect(status(value)).toEqual([
        {
          name: 'items.statusCode',
          message: 'ステータスコードは、登録済みのコードから選択してください。',
        },
      ]);
    });

    it('数値の項目に、文字列は指定できない（範囲を示すエラー）', () => {
      expect(validateManualEntry(draft({ items: { failureCount: 'abc' } }), NOW)).toEqual([
        { name: 'items.failureCount', message: '故障回数は0以上の整数で指定してください。' },
      ]);
    });

    it('入力のスキーマは、数値と文字列を受け付ける（それ以外は受け付けない）', () => {
      const parse = (items: unknown) =>
        ManualEntryInputSchema.safeParse({
          equipmentId: 'ROBOT-01',
          category: 'STATUS',
          observedAt: '2026-10-09T02:00:00.000Z',
          items,
        }).success;
      expect(parse({ statusCode: 'RUNNING' })).toBe(true);
      expect(parse({ failureCount: 2 })).toBe(true);
      expect(parse({ statusCode: true })).toBe(false);
      expect(parse({ statusCode: null })).toBe(false);
    });
  });

  it('計測日時: 形式が不正ならエラー。未来は許容（5分）を超えるとエラーで、許容の範囲内なら有効', () => {
    expect(validateManualEntry(draft({ observedAt: 'invalid' }), NOW)).toContainEqual({
      name: 'observedAt',
      message: '計測日時の形式が正しくありません。',
    });
    const limit = new Date(NOW.getTime() + FUTURE_TOLERANCE_MINUTES * 60_000);
    expect(validateManualEntry(draft({ observedAt: limit.toISOString() }), NOW)).toEqual([]);
    const over = new Date(limit.getTime() + 1);
    expect(validateManualEntry(draft({ observedAt: over.toISOString() }), NOW)).toContainEqual({
      name: 'observedAt',
      message: '計測日時に未来の日時は指定できません。',
    });
  });

  it('項目: カテゴリに含まれない項目・存在しない項目は、エラー。カテゴリが不明な場合は、項目を指定できない旨', () => {
    const wrongCategory = validateManualEntry(draft({ items: { operationStepCount: 1 } }), NOW);
    expect(wrongCategory).toContainEqual({
      name: 'items.operationStepCount',
      message: 'この項目は「故障情報」に含まれません。',
    });
    const unknownItem = validateManualEntry(draft({ items: { noSuchItem: 1 } }), NOW);
    expect(names(unknownItem)).toEqual(['items.noSuchItem']);
    const noCategory = validateManualEntry(
      draft({ category: '', items: { failureCount: 1 } }),
      NOW,
    );
    expect(noCategory).toContainEqual({
      name: 'items.failureCount',
      message: '項目を指定できません。',
    });
  });

  it('項目の値が、型・範囲に合わなければ、項目ごとにエラー', () => {
    const errors = validateManualEntry(draft({ items: { failureCount: -1 } }), NOW);
    expect(names(errors)).toEqual(['items.failureCount']);
    expect(validateManualEntry(draft({ items: { failureCount: 'abc' } }), NOW)).toHaveLength(1);
  });

  describe('環境情報の値の範囲（D-10。範囲外は保存できない。境界値は有効）', () => {
    const environment = (items: Record<string, number>) =>
      validateManualEntry(draft({ category: 'ENVIRONMENT', items }), NOW);

    it.each([
      ['temperatureCelsius', -50, 100],
      ['humidityPercent', 0, 100],
      ['illuminanceLux', 0, 200_000],
      ['co2Ppm', 0, 10_000],
    ] as const)('%s: 下限（%d）・上限（%d）は有効', (key, min, max) => {
      expect(environment({ [key]: min })).toEqual([]);
      expect(environment({ [key]: max })).toEqual([]);
    });

    it.each([
      ['temperatureCelsius', -50.1, '温度は-50以上100以下の数値で指定してください。'],
      ['temperatureCelsius', 100.1, '温度は-50以上100以下の数値で指定してください。'],
      ['illuminanceLux', -1, '照度は0以上200000以下の数値で指定してください。'],
      ['illuminanceLux', 200_001, '照度は0以上200000以下の数値で指定してください。'],
      ['co2Ppm', -1, 'CO2濃度は0以上10000以下の数値で指定してください。'],
      ['co2Ppm', 10_001, 'CO2濃度は0以上10000以下の数値で指定してください。'],
    ] as const)('%s: 範囲外の値（%d）は、範囲を示すエラー', (key, value, message) => {
      expect(environment({ [key]: value })).toEqual([{ name: `items.${key}`, message }]);
    });
  });

  describe('満足度（D-18: 9観点すべてが必須）', () => {
    const allKeys = itemsOfCategory('SATISFACTION').map((definition) => definition.itemKey);
    const fullItems = Object.fromEntries(allKeys.map((key) => [key, 4]));

    it('9観点がすべて揃っていれば、エラーなし', () => {
      expect(
        validateManualEntry(draft({ category: 'SATISFACTION', items: fullItems }), NOW),
      ).toEqual([]);
    });

    it('一部の観点だけの入力は、入力のない観点ごとに、選択を求めるエラー', () => {
      const partial = Object.fromEntries(
        Object.entries(fullItems).filter(([key]) => key !== 'satisfaction.safety'),
      );
      expect(validateManualEntry(draft({ category: 'SATISFACTION', items: partial }), NOW)).toEqual(
        [{ name: 'items.satisfaction.safety', message: '満足度（安全性）を選択してください。' }],
      );
    });

    it('観点が1つも入力されていなければ、9観点すべてのエラーと、項目のエラー', () => {
      const errors = validateManualEntry(draft({ category: 'SATISFACTION', items: {} }), NOW);
      expect(names(errors).sort()).toEqual(
        ['items', ...allKeys.map((key) => `items.${key}`)].sort(),
      );
    });

    it('揃っていても、範囲外の値（0・6）は、その観点のエラー', () => {
      const errors = validateManualEntry(
        draft({
          category: 'SATISFACTION',
          items: { ...fullItems, 'satisfaction.safety': 0, 'satisfaction.durability': 6 },
        }),
        NOW,
      );
      expect(names(errors)).toEqual(['items.satisfaction.safety', 'items.satisfaction.durability']);
    });

    it('満足度以外のカテゴリには、全項目の必須を課さない', () => {
      expect(
        validateManualEntry(draft({ category: 'FAILURE', items: { failureCount: 1 } }), NOW),
      ).toEqual([]);
    });
  });

  it('備考: 上限の文字数まで有効。超えるとエラー', () => {
    expect(validateManualEntry(draft({ note: 'あ'.repeat(MAX_NOTE_LENGTH) }), NOW)).toEqual([]);
    expect(
      validateManualEntry(draft({ note: 'あ'.repeat(MAX_NOTE_LENGTH + 1) }), NOW),
    ).toContainEqual({ name: 'note', message: '備考は2000文字以内で入力してください。' });
  });
});

describe('対象の設備の種別ごとの、手動入力のカテゴリ', () => {
  it('ハウスは満足度情報だけ、環境センサーは環境情報だけ、ロボットは、環境情報・満足度情報以外（手動入力のカテゴリの順）', () => {
    expect(manualCategoriesOfEquipmentType('FACILITY')).toEqual(['SATISFACTION']);
    expect(manualCategoriesOfEquipmentType('SENSOR')).toEqual(['ENVIRONMENT']);
    expect(manualCategoriesOfEquipmentType('ROBOT')).toEqual([
      'OPERABILITY',
      'HARVEST',
      'OPERATION',
      'STATUS',
      'SAFETY',
      'COST',
      'FAILURE',
    ]);
  });

  it('手動入力のカテゴリは、どれも、いずれかの種別で選べる。1 つのカテゴリは、1 つの種別だけ', () => {
    const types = ['FACILITY', 'ROBOT', 'SENSOR'] as const;
    for (const category of MANUAL_INPUT_CATEGORIES) {
      const owners = types.filter((type) =>
        manualCategoriesOfEquipmentType(type).includes(category),
      );
      expect(owners, category).toHaveLength(1);
    }
  });
});

describe('validateManualEntry: 項目間の制約（果実損傷数 + 誤収穫数は、収穫数以下）', () => {
  const MESSAGE = '果実損傷数と誤収穫数の合計は、収穫数以下で入力してください。';
  const harvest = (items: Record<string, unknown>) =>
    validateManualEntry(draft({ category: 'HARVEST', items }), NOW);

  it('合計が収穫数以下なら、エラーなし（同じ値も可）', () => {
    expect(harvest({ harvestCount: 10, damagedFruitCount: 3, wrongHarvestCount: 2 })).toEqual([]);
    expect(harvest({ harvestCount: 10, damagedFruitCount: 6, wrongHarvestCount: 4 })).toEqual([]);
    expect(harvest({ harvestCount: 0, damagedFruitCount: 0, wrongHarvestCount: 0 })).toEqual([]);
  });

  it('合計が収穫数より大きければ、果実損傷数の欄にエラーを返す', () => {
    expect(harvest({ harvestCount: 10, damagedFruitCount: 8, wrongHarvestCount: 9 })).toEqual([
      { name: 'items.damagedFruitCount', message: MESSAGE },
    ]);
    expect(harvest({ harvestCount: 10, damagedFruitCount: 6, wrongHarvestCount: 5 })).toEqual([
      { name: 'items.damagedFruitCount', message: MESSAGE },
    ]);
  });

  it('3 つの値がそろわない入力は、比べない', () => {
    expect(harvest({ damagedFruitCount: 8, wrongHarvestCount: 9 })).toEqual([]);
    expect(harvest({ harvestCount: 10, damagedFruitCount: 80 })).toEqual([]);
    expect(harvest({ harvestCount: 10, wrongHarvestCount: 80 })).toEqual([]);
  });

  it('値が不正（整数でない・負の値・数値でない）なら、項目ごとの誤りだけを返し、項目間の誤りは重ねない', () => {
    const notInteger = harvest({ harvestCount: 10, damagedFruitCount: 2.5, wrongHarvestCount: 9 });
    expect(names(notInteger)).toEqual(['items.damagedFruitCount']);
    expect(notInteger[0]?.message).not.toBe(MESSAGE);
    const notNumber = harvest({ harvestCount: 'abc', damagedFruitCount: 8, wrongHarvestCount: 9 });
    expect(names(notNumber)).toEqual(['items.harvestCount']);
    const negative = harvest({ harvestCount: 10, damagedFruitCount: 20, wrongHarvestCount: -1 });
    expect(names(negative)).toEqual(['items.wrongHarvestCount']);
  });

  it('成功回数と試行回数の制約にも同時に違反すれば、両方を返す', () => {
    expect(
      names(
        harvest({
          harvestAttemptCount: 5,
          harvestSuccessCount: 50,
          harvestCount: 10,
          damagedFruitCount: 8,
          wrongHarvestCount: 9,
        }),
      ),
    ).toEqual(['items.harvestSuccessCount', 'items.damagedFruitCount']);
  });
});

describe('古い計測日時（90 日より前）の判定', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const at = (days: number, extraMs = 0) =>
    new Date(NOW.getTime() - days * DAY_MS + extraMs).toISOString();

  it('基準の日数は、評価の期間の選択肢の最大値と同じ（90 日）', () => {
    expect(OLD_OBSERVED_AT_DAYS).toBe(Math.max(...PERIOD_DAYS_OPTIONS));
    expect(OLD_OBSERVED_AT_DAYS).toBe(90);
  });

  it('90 日より前（1 ミリ秒でも）は古い。ちょうど 90 日・それより新しい日時は、古くない', () => {
    expect(isOldObservedAt(at(90, -1), NOW)).toBe(true);
    expect(isOldObservedAt(at(91), NOW)).toBe(true);
    expect(isOldObservedAt(at(90), NOW)).toBe(false);
    expect(isOldObservedAt(at(30), NOW)).toBe(false);
    expect(isOldObservedAt(NOW.toISOString(), NOW)).toBe(false);
  });

  it('日時として読めない値は、古いとは判定しない（形式の検証が別に扱う）', () => {
    expect(isOldObservedAt('invalid', NOW)).toBe(false);
    expect(isOldObservedAt('', NOW)).toBe(false);
  });

  it('入力の検証（validateManualEntry）は、古い日時を、エラーにしない（確認のうえで保存できる）', () => {
    expect(validateManualEntry(draft({ observedAt: at(400) }), NOW)).toEqual([]);
  });
});
