/**
 * 変更履歴（SC-08）の、変更前後の値の許可リスト（UC-18）の単体テスト。許可リストにあるキーは項目名と整形後の値になり、
 * 許可リストにないキー（機微な値を含む）の値は、どこにも出ない。許可リストにないキーだけが変わったことは、検出できる。
 */

import { describe, expect, it } from 'vitest';
import {
  hasHiddenDifference,
  readableAuditValue,
  type AuditFieldContext,
} from '../../../src/frontend/lib/audit-fields.ts';
import { getDefaultCriteria } from '../../../src/shared/constants/default-criteria.ts';

const CONTEXT: AuditFieldContext = {
  equipmentNames: new Map([['HOUSE-01', '第1ハウス']]),
  userNames: new Map([
    ['u1', '作業者1'],
    ['u2', '作業者2'],
  ]),
};

function read(targetType: string, targetId: string, value: unknown) {
  return readableAuditValue(targetType, targetId, value, CONTEXT);
}

function textsOf(targetType: string, targetId: string, value: unknown): Record<string, string> {
  return Object.fromEntries(
    read(targetType, targetId, value).fields.map((field) => [field.label, field.text]),
  );
}

describe('許可リストのキー: 項目名と整形後の値', () => {
  it('設備: 種別・親のハウス・取得間隔・自動取り込み・削除済み・登録日時（日本時間）', () => {
    expect(
      textsOf('equipment', 'ROBOT-01', {
        equipmentId: 'ROBOT-01',
        equipmentType: 'ROBOT',
        name: '収穫ロボット1',
        facilityId: 'HOUSE-01',
        intervalMinutes: 10,
        autoIngestEnabled: true,
        isDeleted: false,
        createdAt: '2026-11-01T00:00:00.000Z',
      }),
    ).toEqual({
      設備ID: 'ROBOT-01',
      種別: 'ロボット',
      名称: '収穫ロボット1',
      親のハウス: '第1ハウス',
      取得間隔: '10 分',
      自動取り込み: '有効',
      削除済み: 'いいえ',
      登録日時: '2026/11/01 09:00:00',
    });
  });

  it('ステータスコード: カテゴリは表示名', () => {
    expect(
      textsOf('status-code', 'CHARGING', {
        code: 'CHARGING',
        name: '充電中',
        category: 'CAUTION',
        isDeleted: true,
      }),
    ).toEqual({ コード値: 'CHARGING', 名称: '充電中', カテゴリ: '注意', 削除済み: 'はい' });
  });

  it('ユーザー: ロールは表示名、パスワードの変更は「はい」', () => {
    expect(
      textsOf('user', 'u1', {
        userId: 'u1',
        userName: '作業者1',
        role: 'admin',
        passwordChanged: true,
      }),
    ).toEqual({
      ユーザーID: 'u1',
      ユーザー名: '作業者1',
      ロール: '管理者',
      パスワードの変更: 'はい',
    });
  });

  it('閲覧の割り当て: ハウスとユーザーは名称（解決できなければ ID）。空は「なし」', () => {
    expect(
      textsOf('facility-access', 'HOUSE-01', { facilityId: 'HOUSE-01', userIds: ['u1', 'u9'] }),
    ).toEqual({ 親のハウス: '第1ハウス', 閲覧できるユーザー: '作業者1、u9' });
    expect(textsOf('facility-access', 'HOUSE-02', { facilityId: 'HOUSE-02', userIds: [] })).toEqual(
      { 親のハウス: 'HOUSE-02', 閲覧できるユーザー: 'なし' },
    );
  });

  it('取り込み設定: ID の接頭辞ごとの許可リスト（接続・認証情報・取り込み用ファイル・連携の設定・接続先）', () => {
    expect(
      textsOf('ingestion-settings', 'equipment-connections/ROBOT-01', {
        type: 'ROBOT',
        protocol: 'HTTPS',
        host: 'files.example.invalid',
        port: 8443,
        authMethod: 'API_KEY',
        apiKeyHeaderName: 'X-API-Key',
      }),
    ).toEqual({
      種別: 'ロボット',
      プロトコル: 'HTTPS（推奨）',
      ホスト名: 'files.example.invalid',
      ポート番号: '8443',
      認証方式: 'API キー',
      'API キーのヘッダー名': 'X-API-Key',
    });
    expect(
      textsOf('ingestion-settings', 'credentials/equipment/ROBOT-01', {
        credentialsUpdated: true,
        authMethod: 'BASIC',
      }),
    ).toEqual({ 認証情報の更新: 'はい', 認証方式: 'Basic 認証（ユーザー名・パスワード）' });
    expect(
      textsOf('ingestion-settings', 'source-file/equipment/ROBOT-01', {
        size: 1234,
        observedAt: '2026-11-01T00:00:00.000Z',
      }),
    ).toEqual({ ファイルサイズ: '1234 バイト', ファイルの更新日時: '2026/11/01 09:00:00' });
    expect(
      textsOf('ingestion-settings', 'federation/settings', {
        tenant: 't1',
        contextUrl: 'https://context.example.invalid/c.jsonld',
        enabled: false,
        equipmentEnqueued: 3,
      }),
    ).toEqual({
      テナント名: 't1',
      コンテキストのURL: 'https://context.example.invalid/c.jsonld',
      '連携の有効・無効': '無効',
      連携の対象にした設備の数: '3',
    });
    expect(textsOf('ingestion-settings', 'federation/endpoint', { endpointUpdated: true })).toEqual(
      { 接続先の更新: 'はい' },
    );
  });

  it('判断基準: 指標ごとの条件の文（既存の条件の言い方）。版・更新者などは、印の対象にしない', () => {
    const defaults = getDefaultCriteria('harvestAccuracy');
    const result = read('criteria', 'harvestAccuracy', {
      ...defaults,
      version: 'CUSTOM-1',
      isDefault: false,
      updatedAt: '2026-11-25T02:00:00.000Z',
      updatedBy: 'u1',
    });

    const byKey = new Map(result.fields.map((field) => [field.key, field]));

    expect(byKey.get('viewpointId')?.text).toBe('収穫精度');
    expect(byKey.get('viewpointId')?.ignored).toBe(false);
    const [first] = defaults.criteria;
    expect(byKey.get(`criteria[${first?.indicator ?? ''}]`)?.text).toMatch(
      /^正常: .*以上 \/ 注意: /,
    );
    expect(byKey.get('version')?.ignored).toBe(true);
    expect(byKey.get('updatedBy')?.text).toBe('作業者1（u1）');
    expect(byKey.get('isDefault')?.text).toBe('いいえ');
  });

  it('値の形が違うときは、値を出さずに「表示できない値」。形の違う判断基準も同じ', () => {
    expect(textsOf('equipment', 'R', { name: { nested: 'x' } })).toEqual({
      名称: '（表示できない値）',
    });
    expect(textsOf('criteria', 'harvestAccuracy', { criteria: [{ indicator: 1 }] })).toEqual({
      criteria: '（表示できない値）',
    });
  });
});

describe('許可リストにないキー: 値は、どこにも出ない', () => {
  const secrets = {
    password: 'dummy-password',
    token: 'dummy-token',
    passwordHash: 'dummy-hash',
    futureKey: 'dummy-future-value',
  };

  it.each([
    ['equipment', 'ROBOT-01', { name: '収穫ロボット1' }],
    ['status-code', 'X', { code: 'X' }],
    ['user', 'u1', { userId: 'u1' }],
    ['facility-access', 'HOUSE-01', { facilityId: 'HOUSE-01' }],
    ['criteria', 'harvestAccuracy', { viewpointId: 'harvestAccuracy' }],
    ['ingestion-settings', 'equipment-connections/ROBOT-01', { host: 'h.example.invalid' }],
    ['ingestion-settings', 'credentials/equipment/ROBOT-01', { authMethod: 'BASIC' }],
    ['ingestion-settings', 'federation/endpoint', { endpointUpdated: true }],
  ])('%s（%s）: 項目に出ない', (targetType, targetId, allowed) => {
    const result = read(targetType, targetId, { ...allowed, ...secrets });

    const shown = JSON.stringify(result.fields);

    for (const secret of Object.values(secrets)) {
      expect(shown).not.toContain(secret);
    }
    expect(result.hidden).toEqual(secrets);
    expect(result.fields.length).toBeGreaterThan(0);
  });

  it('許可リストのない種類・形（未知の種類・未知の接頭辞・記録でない値）は、すべて出さない', () => {
    expect(read('something-new', 'x', { name: 'a' }).fields).toEqual([]);
    expect(read('ingestion-settings', 'unknown/x', { host: 'h' }).fields).toEqual([]);
    expect(read('equipment', 'x', ['a', 'b']).fields).toEqual([]);
    expect(read('equipment', 'x', 'text').fields).toEqual([]);
  });
});

describe('許可リストにないキーだけが変わったか', () => {
  const base = { name: '収穫ロボット1', futureKey: 'a' };

  it('許可リストにないキーが変わったら、true（項目名も値も使わない）', () => {
    const before = read('equipment', 'ROBOT-01', base);

    expect(
      hasHiddenDifference(before, read('equipment', 'ROBOT-01', { ...base, futureKey: 'b' })),
    ).toBe(true);
    expect(hasHiddenDifference(before, read('equipment', 'ROBOT-01', { name: base.name }))).toBe(
      true,
    );
  });

  it('許可リストのキーだけの変更・変更なしは、false', () => {
    const before = read('equipment', 'ROBOT-01', base);

    expect(
      hasHiddenDifference(before, read('equipment', 'ROBOT-01', { ...base, name: '別名' })),
    ).toBe(false);
    expect(hasHiddenDifference(before, read('equipment', 'ROBOT-01', { ...base }))).toBe(false);
  });

  it('許可リストのない種類は、値全体を比べる', () => {
    expect(
      hasHiddenDifference(
        read('something-new', 'x', { a: 1 }),
        read('something-new', 'x', { a: 2 }),
      ),
    ).toBe(true);
    expect(
      hasHiddenDifference(
        read('something-new', 'x', { a: 1 }),
        read('something-new', 'x', { a: 1 }),
      ),
    ).toBe(false);
  });
});
