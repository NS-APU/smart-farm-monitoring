/**
 * 手動入力のスキーマと検証（FR-4.1、FR-4.2、functional-specification.md 3.5〜3.7）。
 * 検証は画面と API で共有する（画面は即時のフィードバック、API が正）。
 * 手動入力は、1回の入力（設備・カテゴリ・計測日時・項目の値・備考）を1件として保持し、
 * 項目ごとの観測値（取得元＝手動入力、入力者）としても保存する。
 */

import { z } from 'zod';
import type { FieldError } from '../errors.ts';
import {
  CATEGORY_LABELS,
  MANUAL_INPUT_CATEGORIES,
  findItemDefinition,
  isValidItemValue,
  itemsOfCategory,
  manualMaxOf,
  type Category,
  type ItemDefinition,
} from '../constants/items.ts';
import {
  FUTURE_TOLERANCE_MINUTES,
  MAX_ITEM_KEY_LENGTH,
  MAX_MANUAL_ENTRY_ITEMS,
  MAX_NOTE_LENGTH,
  OLD_OBSERVED_AT_DAYS,
} from '../constants/limits.ts';
import { EVALUATION_STATUSES } from '../constants/status.ts';
import { MS_PER_DAY, MS_PER_MINUTE } from '../time.ts';
import {
  CategorySchema,
  EVALUATION_WRITE_STATES,
  EquipmentIdSchema,
  IsoDateTimeSchema,
  UserIdSchema,
  ViewpointIdSchema,
} from './common.ts';
import { EvaluationUsageSchema } from './observation.ts';
import { STATUS_CODE_VALUE_MAX_LENGTH } from './status-code.ts';

/** カテゴリごとに、手動入力できる項目（取得元に手動入力を含むもの）。 */
export function manualItemsOfCategory(category: Category): readonly ItemDefinition[] {
  return itemsOfCategory(category).filter((item) => item.origins.includes('MANUAL'));
}

/**
 * 項目の識別子 → 値。数値の項目は数値、ステータスコードは文字列（登録済みのコードの値）。
 * 保存済みの手動入力の読み込み（`ManualEntrySchema`）と応答にも使うため、上限は設けない
 * （上限は、リクエスト用の `ManualEntryRequestItemsSchema` だけ）。
 */
export const ManualEntryItemsSchema = z.record(
  z.string(),
  z.union([
    z.number('値は数値で指定してください。'),
    z.string('値は数値または文字列で指定してください。'),
  ]),
);

/** POST・PUT /manual-entries の入力。 */
export const ManualEntryInputSchema = z.object({
  equipmentId: EquipmentIdSchema,
  category: CategorySchema,
  observedAt: IsoDateTimeSchema,
  /** 項目の識別子 → 値（カテゴリに属する項目のみ）。 */
  items: ManualEntryItemsSchema,
  note: z.string().max(MAX_NOTE_LENGTH).optional(),
});
export type ManualEntryInput = z.infer<typeof ManualEntryInputSchema>;

/**
 * リクエストの `items`。`ManualEntryItemsSchema` に、巨大な入力を拒否する上限（項目数・識別子の長さ・文字列の値の長さ）を足したもの。
 * 項目の識別子・値の中身の検証（カテゴリに属するか・範囲）は、`validateManualEntry` と API が行う。
 */
export const ManualEntryRequestItemsSchema = z
  .record(
    z
      .string()
      .max(
        MAX_ITEM_KEY_LENGTH,
        `項目の識別子は${String(MAX_ITEM_KEY_LENGTH)}文字以内で指定してください。`,
      ),
    z.union([
      z.number('値は数値で指定してください。'),
      z
        .string('値は数値または文字列で指定してください。')
        .max(
          STATUS_CODE_VALUE_MAX_LENGTH,
          `値は${String(STATUS_CODE_VALUE_MAX_LENGTH)}文字以内で指定してください。`,
        ),
    ]),
  )
  .refine((items) => Object.keys(items).length <= MAX_MANUAL_ENTRY_ITEMS, {
    error: `項目は${String(MAX_MANUAL_ENTRY_ITEMS)}件以内で指定してください。`,
  });

/**
 * POST・PUT /manual-entries のリクエスト本文。入力に、古い計測日時（90 日より前）の確認済みの指定を加えたもの。
 * 確認済みの指定は、保存しない（保存する入力・変更履歴・連携のデータには含めない）。
 * `items` は、上限つき（リクエストだけ。保存側の `ManualEntrySchema` は、保存済みのデータを読めなくしないため、緩いまま）。
 */
export const ManualEntryRequestSchema = ManualEntryInputSchema.extend({
  items: ManualEntryRequestItemsSchema,
  confirmOldObservedAt: z.boolean('確認済みの指定は、真偽値で指定してください。').optional(),
});
export type ManualEntryRequest = z.infer<typeof ManualEntryRequestSchema>;

/** 保存・修正の、確認済みの指定（ユースケースへ、入力とは別に渡す）。 */
export interface ManualEntrySaveOptions {
  /** 古い計測日時（90 日より前）の保存を、確認済みか。 */
  readonly confirmOldObservedAt?: boolean | undefined;
}

/** 古い計測日時の確認が要る旨のメッセージ（API のエラー）。 */
export const OLD_OBSERVED_AT_UNCONFIRMED_MESSAGE = `計測日時が ${String(OLD_OBSERVED_AT_DAYS)} 日より前です。確認のうえ、もう一度保存してください。`;

/**
 * 計測日時が、現在から 90 日（`OLD_OBSERVED_AT_DAYS`）より前か（ちょうど 90 日前は、古くない）。
 * 日時として読めない値は、false（形式の誤りは、`validateManualEntry` が扱う）。
 */
export function isOldObservedAt(observedAt: string, now: Date): boolean {
  const observedMs = Date.parse(observedAt);
  return (
    !Number.isNaN(observedMs) && observedMs < now.getTime() - OLD_OBSERVED_AT_DAYS * MS_PER_DAY
  );
}

/** 保持している手動入力（1回の入力）。 */
export const ManualEntrySchema = ManualEntryInputSchema.extend({
  entryId: z.string().min(1),
  enteredBy: UserIdSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  isDeleted: z.boolean(),
});
export type ManualEntry = z.infer<typeof ManualEntrySchema>;

/**
 * 入力データ一覧の 1 件（API の応答）。入力者の表示名（`enteredByName`）を、読み取り時に、現在のユーザー名から付ける
 * （保存しない。削除済みの利用者は、項目を出さない。画面は、「ユーザー名（ID）」で表示する。SC-07-7）。
 */
export const ManualEntryListItemSchema = ManualEntrySchema.extend({
  enteredByName: z.string().optional(),
});
export type ManualEntryListItem = z.infer<typeof ManualEntryListItemSchema>;

export const ManualEntryListResponseSchema = z.object({
  items: z.array(ManualEntryListItemSchema),
  nextCursor: z.string().nullable(),
});
export type ManualEntryListResponse = z.infer<typeof ManualEntryListResponseSchema>;

/** 保存後の、関連する観点のステータス（FR-4.1.5）。応答専用。画面の知らないステータス（版ずれ）は、UNKNOWN（不明）として読む。 */
export const ManualEntryViewpointStatusSchema = z.object({
  viewpointId: ViewpointIdSchema,
  name: z.string(),
  /** 短期・長期のうち「不明」を除いた悪い方（通知・連携の基準）。画面は、下の `current`・`period` を、別々に示す。 */
  status: z.enum(EVALUATION_STATUSES).catch('UNKNOWN'),
  /** 「現在」（短期の評価）のステータス。短期を持たない観点、短期の評価がまだない観点は null（FR-5.6）。 */
  current: z.enum(EVALUATION_STATUSES).catch('UNKNOWN').nullable(),
  /** 「期間の評価」（観点の既定の期間の、長期の評価）のステータス。まだなければ null。 */
  period: z.enum(EVALUATION_STATUSES).catch('UNKNOWN').nullable(),
});
export type ManualEntryViewpointStatus = z.infer<typeof ManualEntryViewpointStatusSchema>;

/**
 * 保存の応答の、評価の状態。`DONE`: 保存の前に、全期間の評価を更新した（関連する観点のステータスは、最新）。
 * `CURRENT`: 保存の前に、「現在」（短期の評価）だけを更新した（「期間の評価」は、定期の評価が更新する。反映には、数分かかる）。
 * `DEFERRED`: 評価は、定期の評価が更新する（ステータスは、前回の評価の値。反映には、数分かかる。ADR-0014）。
 * 項目がなければ、`DONE` とみなす。
 */
export const MANUAL_ENTRY_EVALUATION_STATES = [...EVALUATION_WRITE_STATES, 'CURRENT'] as const;
export type ManualEntryEvaluationState = (typeof MANUAL_ENTRY_EVALUATION_STATES)[number];

/**
 * 保存・修正の応答の、入力した項目ごとの「評価に使われるか」（D-26。SC-06-5）。
 * 合計（累積）の項目は、評価の期間に、同じ設備・項目の自動取り込みの値があれば、自動だけを使い、手動入力は使われない。
 * - `used`: いずれかの評価の期間（短期視点・長期視点の各期間）で、評価に使われるか
 * - `autoPriorityPeriods`: 自動取り込みの値を使うため、この入力が使われない評価の期間（短期は `periodDays` が null）。なければ空
 */
export const ManualEntryItemUsageSchema = EvaluationUsageSchema.extend({ itemKey: z.string() });
export type ManualEntryItemUsage = z.infer<typeof ManualEntryItemUsageSchema>;

export const ManualEntrySaveResponseSchema = z.object({
  entry: ManualEntrySchema,
  viewpointStatuses: z.array(ManualEntryViewpointStatusSchema),
  evaluation: z.enum(MANUAL_ENTRY_EVALUATION_STATES).optional(),
  /** 入力した項目ごとの「評価に使われるか」（保存・修正。削除の応答にはない。項目がなければ、従来どおり）。 */
  usage: z.array(ManualEntryItemUsageSchema).optional(),
});
export type ManualEntrySaveResponse = z.infer<typeof ManualEntrySaveResponseSchema>;

export interface ManualEntryDraft {
  readonly equipmentId: string;
  readonly category: string;
  /** ISO 8601（UTC）。入力がなければ空の文字列。 */
  readonly observedAt: string;
  /** 項目の識別子 → 値。未入力の項目は含めない。 */
  readonly items: Readonly<Record<string, unknown>>;
  readonly note: string;
}

/** 手動入力の項目の、入力できる値の説明（例: 「0以上の整数」「1以上5以下の整数」。手動入力の上限があれば、それ）。 */
export function describeRange(item: ItemDefinition): string {
  const type = item.valueType === 'integer' ? '整数' : '数値';
  const max = manualMaxOf(item);
  const range =
    item.min !== undefined && max !== undefined
      ? `${String(item.min)}以上${String(max)}以下の`
      : item.min !== undefined
        ? `${String(item.min)}以上の`
        : '';
  return `${range}${type}`;
}

/** 手動入力の項目の値が不正な場合の理由を返す。正しければ null。 */
export function findItemValueViolation(item: ItemDefinition, value: unknown): string | null {
  if (isValidItemValue(item, value, true)) {
    return null;
  }
  // 文字列の項目（ステータスコード）は、登録済みのコードから選ぶ（登録の有無は、API が確かめる）
  return item.valueType === 'string'
    ? `${item.label}は、登録済みのコードから選択してください。`
    : `${item.label}は${describeRange(item)}で指定してください。`;
}

const ATTEMPT_COUNT_KEY = 'harvestAttemptCount';
const SUCCESS_COUNT_KEY = 'harvestSuccessCount';
const HARVEST_COUNT_KEY = 'harvestCount';
const DAMAGED_COUNT_KEY = 'damagedFruitCount';
const WRONG_HARVEST_COUNT_KEY = 'wrongHarvestCount';

/** 項目の値が、項目ごとの検証を通る数値のときだけ、その値を返す（それ以外は undefined）。 */
function validNumberOf(
  items: Readonly<Record<string, unknown>>,
  itemKey: string,
): number | undefined {
  const item = findItemDefinition(itemKey);
  const value = items[itemKey];
  if (
    item === undefined ||
    typeof value !== 'number' ||
    findItemValueViolation(item, value) !== null
  ) {
    return undefined;
  }
  return value;
}

/**
 * 手動入力の入力内容を検証し、項目ごとのエラーを返す（空配列なら有効）。
 * - 必須: 設備・カテゴリ・計測日時（FR-4.1.1）。1つ以上の項目の値
 * - 手動入力できるカテゴリ、カテゴリに属する項目のみ
 * - 値の型・範囲（FR-4.1.3）。計測日時は、未来（許容 5 分）を許さない
 * - 項目間の制約: 収穫成功回数は、収穫試行回数以下。果実損傷数と誤収穫数の合計は、収穫数以下
 *   （同じ入力に、比べる値がすべてあるときだけ比べる）
 */
export function validateManualEntry(draft: ManualEntryDraft, now: Date): FieldError[] {
  const errors: FieldError[] = [];
  if (draft.equipmentId.trim() === '') {
    errors.push({ name: 'equipmentId', message: '対象の設備を選択してください。' });
  }

  const category = MANUAL_INPUT_CATEGORIES.find((candidate) => candidate === draft.category);
  if (draft.category === '') {
    errors.push({ name: 'category', message: 'カテゴリを選択してください。' });
  } else if (category === undefined) {
    errors.push({ name: 'category', message: 'このカテゴリは手動で入力できません。' });
  }

  if (draft.observedAt === '') {
    errors.push({ name: 'observedAt', message: '計測日時を入力してください。' });
  } else {
    const observedMs = Date.parse(draft.observedAt);
    if (Number.isNaN(observedMs)) {
      errors.push({ name: 'observedAt', message: '計測日時の形式が正しくありません。' });
    } else if (observedMs > now.getTime() + FUTURE_TOLERANCE_MINUTES * MS_PER_MINUTE) {
      errors.push({ name: 'observedAt', message: '計測日時に未来の日時は指定できません。' });
    }
  }

  const entries = Object.entries(draft.items);
  if (entries.length === 0) {
    errors.push({ name: 'items', message: '1つ以上の項目を入力してください。' });
  }
  const allowed = category === undefined ? undefined : manualItemsOfCategory(category);
  for (const [itemKey, value] of entries) {
    const item = findItemDefinition(itemKey);
    if (
      item === undefined ||
      allowed?.some((candidate) => candidate.itemKey === itemKey) !== true
    ) {
      errors.push({
        name: `items.${itemKey}`,
        message:
          category === undefined
            ? '項目を指定できません。'
            : `この項目は「${CATEGORY_LABELS[category]}」に含まれません。`,
      });
      continue;
    }
    const violation = findItemValueViolation(item, value);
    if (violation !== null) {
      errors.push({ name: `items.${itemKey}`, message: violation });
    }
  }

  // 項目間の制約: 同じ入力に両方の値があり、どちらも有効な数値のときだけ比べる（保存済みの値とは比べない）
  const attempt = validNumberOf(draft.items, ATTEMPT_COUNT_KEY);
  const success = validNumberOf(draft.items, SUCCESS_COUNT_KEY);
  if (attempt !== undefined && success !== undefined && success > attempt) {
    errors.push({
      name: `items.${SUCCESS_COUNT_KEY}`,
      message: '収穫成功回数は、収穫試行回数以下で入力してください。',
    });
  }
  const harvested = validNumberOf(draft.items, HARVEST_COUNT_KEY);
  const damaged = validNumberOf(draft.items, DAMAGED_COUNT_KEY);
  const wrong = validNumberOf(draft.items, WRONG_HARVEST_COUNT_KEY);
  if (
    harvested !== undefined &&
    damaged !== undefined &&
    wrong !== undefined &&
    damaged + wrong > harvested
  ) {
    errors.push({
      name: `items.${DAMAGED_COUNT_KEY}`,
      message: '果実損傷数と誤収穫数の合計は、収穫数以下で入力してください。',
    });
  }

  if (category === 'SATISFACTION') {
    // 満足度は、9観点すべてを揃えて保存する（一部だけの入力を、そもそも保存させない。D-18）
    for (const item of allowed ?? []) {
      if (!(item.itemKey in draft.items)) {
        errors.push({
          name: `items.${item.itemKey}`,
          message: `${item.label}を選択してください。`,
        });
      }
    }
  }

  if (draft.note.length > MAX_NOTE_LENGTH) {
    errors.push({
      name: 'note',
      message: `備考は${String(MAX_NOTE_LENGTH)}文字以内で入力してください。`,
    });
  }
  return errors;
}
