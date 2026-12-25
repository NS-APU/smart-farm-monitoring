import { describe, expect, it } from 'vitest';
import {
  enteredItemsOf,
  mergeSaveResponses,
  validateBulkEntry,
} from '../../../src/frontend/components/bulk-entry.ts';
import { itemsOfCategory, type Category } from '../../../src/shared/constants/items.ts';
import { manualEntry } from '../../support/management-frontend.ts';

const NOW = new Date('2026-10-09T05:00:00.000Z');
const AT = '2026-10-09T02:00:00.000Z';
const ROBOT = ['OPERABILITY', 'FAILURE'] as const;

function validate(
  values: Record<string, string>,
  categories: readonly Category[] = ROBOT,
  note = '',
) {
  return validateBulkEntry({
    equipmentId: 'ROBOT-01',
    categories,
    observedAt: AT,
    values,
    note,
    now: NOW,
  });
}

describe('一括入力（すべて）の検証と整理', () => {
  it('収穫情報の成功回数が試行回数より大きければ、収穫成功回数の欄のエラーを返す（項目間の制約）', () => {
    const over = validate({ harvestAttemptCount: '10', harvestSuccessCount: '11' }, [
      'OPERABILITY',
      'HARVEST',
    ]);
    expect(over.errors).toEqual([
      {
        name: 'items.harvestSuccessCount',
        message: '収穫成功回数は、収穫試行回数以下で入力してください。',
      },
    ]);
    const same = validate({ harvestAttemptCount: '10', harvestSuccessCount: '10' }, [
      'OPERABILITY',
      'HARVEST',
    ]);
    expect(same.errors).toEqual([]);
  });

  it('入力のあるカテゴリだけを、表示順に、保存の対象にする（入力のないカテゴリは含めない）', () => {
    const { errors, drafts } = validate({ failureCount: '2', operationMinutes: '30' });
    expect(errors).toEqual([]);
    expect(drafts).toEqual([
      { category: 'OPERABILITY', items: { operationMinutes: 30 } },
      { category: 'FAILURE', items: { failureCount: 2 } },
    ]);
    expect(validate({ failureCount: '2' }).drafts.map((draft) => draft.category)).toEqual([
      'FAILURE',
    ]);
  });

  it('入力が 1 つもなければ、「1つ以上の項目を入力してください」だけを返す（満足度の必須の項目は、出さない）', () => {
    expect(validate({}).errors).toEqual([
      { name: 'items', message: '1つ以上の項目を入力してください。' },
    ]);
    expect(validate({}, ['SATISFACTION'] as never).errors.map((error) => error.name)).toEqual([
      'items',
    ]);
  });

  it('どれか 1 つのカテゴリが不正なら、その項目のエラーを返す。共通の誤り（計測日時）は、1 つにまとめる', () => {
    const result = validateBulkEntry({
      equipmentId: 'ROBOT-01',
      categories: ROBOT,
      observedAt: '',
      values: { failureCount: '2', operationMinutes: '-1' },
      note: '',
      now: NOW,
    });
    expect(result.errors.map((error) => error.name).sort()).toEqual([
      'items.operationMinutes',
      'observedAt',
    ]);
  });

  it('満足度は、1 つでも入力したら、9観点すべてが必要', () => {
    const first = itemsOfCategory('SATISFACTION')[0]?.itemKey ?? '';
    const result = validate({ [first]: '3' }, ['SATISFACTION'] as never);
    expect(result.errors).toHaveLength(8);
  });

  it('入力欄の文字列を、数値にする（全角の数字も読む。読めない値は、文字列のまま）。カテゴリに属さない項目は、含めない', () => {
    const items = itemsOfCategory('FAILURE');
    expect(
      enteredItemsOf(items, { failureCount: '１２', recoveryMinutes: 'abc', other: '1' }),
    ).toEqual({
      failureCount: 12,
      recoveryMinutes: 'abc',
    });
  });

  it('保存の応答をまとめる: 関連する観点は、重複を 1 つにして、あとの応答を優先する。評価の状態は、更新の少ないもの', () => {
    const status = (viewpointId: string, period: 'NORMAL' | 'CAUTION') => ({
      viewpointId: viewpointId as never,
      name: viewpointId,
      status: period,
      current: null,
      period,
    });
    const merged = mergeSaveResponses([
      { entry: manualEntry(), viewpointStatuses: [status('a', 'NORMAL'), status('b', 'NORMAL')] },
      {
        entry: manualEntry({ entryId: 'e-2' }),
        viewpointStatuses: [status('b', 'CAUTION')],
        evaluation: 'DEFERRED',
      },
    ]);
    expect(merged?.entry.entryId).toBe('e-2');
    expect(merged?.viewpointStatuses.map((item) => [item.viewpointId, item.period])).toEqual([
      ['a', 'NORMAL'],
      ['b', 'CAUTION'],
    ]);
    expect(merged?.evaluation).toBe('DEFERRED');
    expect(mergeSaveResponses([])).toBeUndefined();
  });
});
