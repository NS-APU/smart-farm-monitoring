/**
 * データ入力の「すべて」（一括入力）の計算: 入力した値の整理、全カテゴリの事前検証、保存した応答のまとめ。
 * 画面は、入力のあるカテゴリごとに、同じ計測日時で、順に保存する（API は、1 カテゴリずつ）。
 */

import type { FieldError } from '@smart-farm/shared/errors';
import {
  manualItemsOfCategory,
  validateManualEntry,
  type ManualEntryItemUsage,
  type ManualEntrySaveResponse,
  type ManualEntryViewpointStatus,
} from '@smart-farm/shared/schemas/manual-entry';
import type { Category, ItemDefinition } from '@smart-farm/shared/constants/items';
import { normalizeNumberText } from './number-text.ts';

/** カテゴリの選択肢「すべて」の値（カテゴリのコードとは重ならない）。 */
export const ALL_CATEGORY = 'ALL';

/**
 * 入力欄の文字列を、API に送る値にする。空の項目は含めず、カテゴリに属さない項目も含めない。
 * 数値の項目は、全角の数字・記号も数値として読み、読めなければ、文字列のまま（検証で、エラーにする）。
 */
export function enteredItemsOf(
  items: readonly ItemDefinition[],
  values: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const entered: Record<string, unknown> = {};
  for (const [itemKey, text] of Object.entries(values)) {
    const definition = items.find((item) => item.itemKey === itemKey);
    if (definition !== undefined && text.trim() !== '') {
      if (definition.valueType === 'string') {
        // 文字列の項目（ステータスコード）は、選んだコードの値のまま送る
        entered[itemKey] = text.trim();
      } else {
        const number = Number(normalizeNumberText(text));
        entered[itemKey] = Number.isNaN(number) ? text : number;
      }
    }
  }
  return entered;
}

export interface BulkCategoryDraft {
  readonly category: Category;
  readonly items: Readonly<Record<string, unknown>>;
}

export interface BulkValidation {
  readonly errors: readonly FieldError[];
  /** 入力のあるカテゴリ（表示順）。入力のないカテゴリは含めない（送らない）。 */
  readonly drafts: readonly BulkCategoryDraft[];
}

/**
 * 「すべて」の入力を、全カテゴリ分、保存の前に検証する。1 つでも不正なら、errors に、項目ごとのエラーを返す。
 * 入力のないカテゴリは、検証しない（満足度の 9 観点の必須も、そのカテゴリに 1 つでも入力したときだけ）。
 * 入力が 1 つもなければ、「1つ以上の項目を入力してください」（items）。
 */
export function validateBulkEntry(input: {
  readonly equipmentId: string;
  readonly categories: readonly Category[];
  readonly observedAt: string;
  readonly values: Readonly<Record<string, string>>;
  readonly note: string;
  readonly now: Date;
}): BulkValidation {
  const drafts: BulkCategoryDraft[] = [];
  for (const category of input.categories) {
    const items = enteredItemsOf(manualItemsOfCategory(category), input.values);
    if (Object.keys(items).length > 0) {
      drafts.push({ category, items });
    }
  }
  const errors = new Map<string, FieldError>();
  const first = input.categories[0];
  if (drafts.length === 0) {
    // 入力が 1 つもない。共通の項目（設備・計測日時・備考）の誤りと、項目の入力を促すエラーだけ返す
    const found = validateManualEntry(
      {
        equipmentId: input.equipmentId,
        category: first ?? '',
        observedAt: input.observedAt,
        items: {},
        note: input.note,
      },
      input.now,
    );
    for (const error of found) {
      if (!error.name.startsWith('items.')) {
        errors.set(error.name, error);
      }
    }
  }
  for (const draft of drafts) {
    for (const error of validateManualEntry(
      {
        equipmentId: input.equipmentId,
        category: draft.category,
        observedAt: input.observedAt,
        items: draft.items,
        note: input.note,
      },
      input.now,
    )) {
      // 共通の項目（設備・計測日時・備考）の誤りは、カテゴリごとに重複するため、1 つにまとめる
      if (!errors.has(error.name)) {
        errors.set(error.name, error);
      }
    }
  }
  return { errors: [...errors.values()], drafts };
}

/** 評価の状態の、更新の少ない順（まとめた表示は、最も更新の少ない状態の説明にする）。 */
const EVALUATION_RANK = { DEFERRED: 0, CURRENT: 1, DONE: 2 } as const;

/**
 * カテゴリごとの保存の応答を、1 つにまとめる（関連する観点のステータスは、重複を 1 つにして、あとの応答を優先する。
 * 評価の状態は、最も更新の少ないもの。評価に使われない項目の説明は、項目ごとに 1 つ）。応答がなければ undefined。
 */
export function mergeSaveResponses(
  responses: readonly ManualEntrySaveResponse[],
): ManualEntrySaveResponse | undefined {
  const last = responses.at(-1);
  if (last === undefined) {
    return undefined;
  }
  const statuses = new Map<string, ManualEntryViewpointStatus>();
  const usages = new Map<string, ManualEntryItemUsage>();
  let evaluation: ManualEntrySaveResponse['evaluation'];
  let rank: number = EVALUATION_RANK.DONE;
  for (const response of responses) {
    for (const status of response.viewpointStatuses) {
      statuses.set(status.viewpointId, status);
    }
    for (const usage of response.usage ?? []) {
      usages.set(usage.itemKey, usage);
    }
    const state = response.evaluation ?? 'DONE';
    if (EVALUATION_RANK[state] < rank) {
      rank = EVALUATION_RANK[state];
      evaluation = state;
    }
  }
  return {
    entry: last.entry,
    viewpointStatuses: [...statuses.values()],
    ...(evaluation === undefined ? {} : { evaluation }),
    ...(usages.size === 0 ? {} : { usage: [...usages.values()] }),
  };
}
