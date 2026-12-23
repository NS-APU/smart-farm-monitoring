import { describe, expect, it } from 'vitest';
import {
  MAX_CURSOR_LENGTH,
  MAX_ITEM_KEY_LENGTH,
  MAX_MANUAL_ENTRY_ITEMS,
  MAX_ROLE_ID_LENGTH,
} from '../../../src/shared/constants/limits.ts';
import { PageQuerySchema } from '../../../src/shared/schemas/api.ts';
import {
  UserCreateRequestSchema,
  UserUpdateRequestSchema,
} from '../../../src/shared/schemas/auth.ts';
import { FacilityAccessUpdateRequestSchema } from '../../../src/shared/schemas/facility-access.ts';
import {
  ManualEntryRequestSchema,
  ManualEntrySchema,
} from '../../../src/shared/schemas/manual-entry.ts';
import { STATUS_CODE_VALUE_MAX_LENGTH } from '../../../src/shared/schemas/status-code.ts';

function requestOf(items: Record<string, number | string>): unknown {
  return {
    equipmentId: 'ROBOT-01',
    category: 'FAILURE',
    observedAt: '2026-10-09T03:00:00.000Z',
    items,
  };
}

function itemsOfCount(count: number): Record<string, number> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`item${String(index)}`, 1]),
  );
}

describe('リクエスト用スキーマの上限', () => {
  it('手動入力のリクエスト: 項目数は 50 件まで', () => {
    expect(
      ManualEntryRequestSchema.safeParse(requestOf(itemsOfCount(MAX_MANUAL_ENTRY_ITEMS))).success,
    ).toBe(true);
    expect(
      ManualEntryRequestSchema.safeParse(requestOf(itemsOfCount(MAX_MANUAL_ENTRY_ITEMS + 1)))
        .success,
    ).toBe(false);
  });

  it('手動入力のリクエスト: 項目の識別子は 100 文字まで', () => {
    const key = (length: number): string => 'a'.repeat(length);
    expect(
      ManualEntryRequestSchema.safeParse(requestOf({ [key(MAX_ITEM_KEY_LENGTH)]: 1 })).success,
    ).toBe(true);
    expect(
      ManualEntryRequestSchema.safeParse(requestOf({ [key(MAX_ITEM_KEY_LENGTH + 1)]: 1 })).success,
    ).toBe(false);
  });

  it('手動入力のリクエスト: 文字列の値は 100 文字まで', () => {
    const value = (length: number): string => 'x'.repeat(length);
    expect(
      ManualEntryRequestSchema.safeParse(requestOf({ code: value(STATUS_CODE_VALUE_MAX_LENGTH) }))
        .success,
    ).toBe(true);
    expect(
      ManualEntryRequestSchema.safeParse(
        requestOf({ code: value(STATUS_CODE_VALUE_MAX_LENGTH + 1) }),
      ).success,
    ).toBe(false);
  });

  it('保存済みの手動入力の読み込みは、上限を超える形も読める（保存側は緩い）', () => {
    const stored = {
      ...(requestOf(itemsOfCount(MAX_MANUAL_ENTRY_ITEMS + 1)) as object),
      entryId: 'entry-1',
      enteredBy: 'user-1',
      createdAt: '2026-10-09T03:00:00.000Z',
      updatedAt: '2026-10-09T03:00:00.000Z',
      isDeleted: false,
    };
    expect(ManualEntrySchema.safeParse(stored).success).toBe(true);
  });

  it('カーソルは 1000 文字まで', () => {
    expect(PageQuerySchema.safeParse({ cursor: 'a'.repeat(MAX_CURSOR_LENGTH) }).success).toBe(true);
    expect(PageQuerySchema.safeParse({ cursor: 'a'.repeat(MAX_CURSOR_LENGTH + 1) }).success).toBe(
      false,
    );
  });

  it('正常なカーソルの最大の長さは、上限に収まる（観測値の 4 要素。各要素は最長）', () => {
    const longest = ['a'.repeat(100), 'a'.repeat(100), '2026-10-09T03:00:00.000Z', 'MANUAL'];
    const encoded = Buffer.from(JSON.stringify(longest), 'utf8').toString('base64url');
    expect(encoded.length).toBeLessThanOrEqual(MAX_CURSOR_LENGTH);
  });

  it('ロール ID は 100 文字まで（作成・更新）', () => {
    const user = { userId: 'u1', userName: 'n', password: 'Password-1234567' };
    const ok = 'r'.repeat(MAX_ROLE_ID_LENGTH);
    const ng = 'r'.repeat(MAX_ROLE_ID_LENGTH + 1);
    expect(UserCreateRequestSchema.safeParse({ ...user, role: ok }).success).toBe(true);
    expect(UserCreateRequestSchema.safeParse({ ...user, role: ng }).success).toBe(false);
    expect(UserUpdateRequestSchema.safeParse({ userName: 'n', role: ok }).success).toBe(true);
    expect(UserUpdateRequestSchema.safeParse({ userName: 'n', role: ng }).success).toBe(false);
  });

  it('閲覧の割り当て: userIds の重複を除く（順序は初出のまま）。件数の上限は除く前の件数', () => {
    expect(
      FacilityAccessUpdateRequestSchema.parse({ userIds: ['b', 'a', 'b', 'a'] }).userIds,
    ).toEqual(['b', 'a']);
    const many = Array.from({ length: 1001 }, (_, index) => `u${String(index)}`);
    expect(FacilityAccessUpdateRequestSchema.safeParse({ userIds: many }).success).toBe(false);
    expect(
      FacilityAccessUpdateRequestSchema.safeParse({ userIds: many.slice(0, 1000) }).success,
    ).toBe(true);
  });
});
