/**
 * 設備の検証の共通部（親・ファイルパス・取得間隔・自動取り込みの 4 規則）の単体テスト。
 * 設備のスキーマと、設備の作成の入力のスキーマで、同じ結果になることを確かめる。
 */

import { describe, expect, it } from 'vitest';
import {
  EquipmentCreateRequestSchema,
  EquipmentIntervalSchema,
  EquipmentSchema,
} from '../../../src/shared/schemas/equipment.ts';

const BASE = { name: '設備', equipmentId: 'EQ-1' } as const;
const STORED = { isDeleted: false, createdAt: '2026-01-01T00:00:00.000Z' } as const;

interface Schema {
  readonly safeParse: (value: unknown) => {
    readonly success: boolean;
    readonly error?: { readonly issues: readonly { message: string; path: PropertyKey[] }[] };
  };
}
const SCHEMAS: readonly (readonly [string, Schema, Record<string, unknown>])[] = [
  ['EquipmentSchema', EquipmentSchema, STORED],
  ['EquipmentCreateRequestSchema', EquipmentCreateRequestSchema, {}],
];

describe.each(SCHEMAS)('設備の検証の共通部（%s）', (_name, schema, extra) => {
  const parse = (value: Record<string, unknown>) =>
    schema.safeParse({ ...BASE, ...extra, ...value });

  it.each([
    ['ハウス（子の項目なし）', { equipmentType: 'FACILITY' }],
    [
      'ロボット（すべての項目）',
      {
        equipmentType: 'ROBOT',
        facilityId: 'HOUSE-1',
        sourceFilePath: '/a.json',
        intervalMinutes: 5,
        autoIngestEnabled: false,
      },
    ],
    ['センサー（子の項目なし）', { equipmentType: 'SENSOR', facilityId: 'HOUSE-1' }],
  ])('%s は、有効', (_label, value) => {
    expect(parse(value).success).toBe(true);
  });

  it.each([
    [
      'ロボットの親なし',
      { equipmentType: 'ROBOT' },
      'ロボット・センサーは親のハウスが必須で、ハウスは親を持てません。',
      'facilityId',
    ],
    [
      'ハウスの親あり',
      { equipmentType: 'FACILITY', facilityId: 'HOUSE-2' },
      'ロボット・センサーは親のハウスが必須で、ハウスは親を持てません。',
      'facilityId',
    ],
    [
      'ハウスのファイルパス',
      { equipmentType: 'FACILITY', sourceFilePath: '/a.json' },
      'ファイルパスは、ロボット・センサーだけに指定できます。',
      'sourceFilePath',
    ],
    [
      'ハウスの取得間隔',
      { equipmentType: 'FACILITY', intervalMinutes: 5 },
      '取得間隔は、ロボット・センサーだけに指定できます。',
      'intervalMinutes',
    ],
    [
      'ハウスの自動取り込み',
      { equipmentType: 'FACILITY', autoIngestEnabled: true },
      '自動取り込みの設定は、ロボット・センサーだけに指定できます。',
      'autoIngestEnabled',
    ],
  ])('%s は、無効（文言と path が一定）', (_label, value, message, path) => {
    const result = parse(value);
    expect(result.success).toBe(false);
    const issue = result.error?.issues.find((i) => i.message === message);
    expect(issue?.path).toEqual([path]);
  });
});

describe('取得間隔のスキーマ', () => {
  it('候補以外のエラー文言は、候補の一覧から作られる', () => {
    const result = EquipmentIntervalSchema.safeParse(7);
    expect(result.error?.issues[0]?.message).toBe(
      '取得間隔は、1・5・10・15・30・60 分から選んでください。',
    );
  });
});
