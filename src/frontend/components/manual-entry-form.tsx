/**
 * 手動入力のフォーム（SC-06 の入力、SC-07 の修正。FR-4.1、FR-4.2.2）。
 * 対象の設備・カテゴリ・計測日時（日本時間）を必須とし、カテゴリを選ぶと、そのカテゴリの項目だけを表示する。
 * 入力は、API と同じ検証（shared）で、保存の前に確認する（API が正）。保存後は、関連観点のステータスを返す。
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import {
  CATEGORY_LABELS,
  MANUAL_INPUT_CATEGORIES,
  SATISFACTION_MAX_STARS,
  manualCategoriesOfEquipmentType,
  type Category,
  type ItemDefinition,
} from '@smart-farm/shared/constants/items';
import { CATEGORY_HELP, findItemHelp } from '@smart-farm/shared/constants/item-help';
import {
  ManualEntryInputSchema,
  describeRange,
  manualItemsOfCategory,
  validateManualEntry,
  type ManualEntry,
  type ManualEntryInput,
  type ManualEntrySaveResponse,
} from '@smart-farm/shared/schemas/manual-entry';
import { ApiError } from '../api/client.ts';
import { getStatusCodes } from '../api/endpoints.ts';
import { createManualEntry, updateManualEntry } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { usePolling } from '../hooks/use-polling.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { useAppState } from './app-state.tsx';
import { equipmentOptionLabel } from './equipment-options.ts';
import {
  ALL_CATEGORY,
  enteredItemsOf,
  mergeSaveResponses,
  validateBulkEntry,
} from './bulk-entry.ts';
import { ConfirmDialog, Field, FormError } from './form-controls.tsx';
import { isoToJstDateTimeInput, jstDateTimeToIso } from './jst.ts';
import { notifyUnreadChanged } from './unread-events.ts';
import { Icon } from './icon.tsx';
import { EntryValueInput } from './entry-value-input.tsx';
import { StarRating } from './star-rating.tsx';

const TEXT = MESSAGES.entry;
const REMEMBER_KEY = 'smart-farm:last-entry-target';

interface Remembered {
  readonly equipmentId: string;
}

/**
 * 直前に入力した設備を記憶する（入力の負担を減らす）。カテゴリは記憶しない（新規の入力の既定は、いつも「すべて」）。
 * 以前に保存した、カテゴリを含む記憶は、設備だけを読む。保存できない環境では、何もしない。
 */
function readRemembered(): Remembered | undefined {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(REMEMBER_KEY) ?? 'null');
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'equipmentId' in parsed &&
      typeof parsed.equipmentId === 'string'
    ) {
      return { equipmentId: parsed.equipmentId };
    }
  } catch {
    // 記憶は便宜のため、読めなくても、入力に支障はない
  }
  return undefined;
}

function writeRemembered(value: Remembered): void {
  try {
    window.localStorage.setItem(REMEMBER_KEY, JSON.stringify(value));
  } catch {
    // 記憶は便宜のため、保存できなくても、入力に支障はない
  }
}

export interface ManualEntryFormProps {
  /** 修正する入力。なければ、新規の入力。 */
  readonly entry?: ManualEntry | undefined;
  /**
   * リンクで明示された対象の設備（「対応の結果を記録する」から。SC-02-10）。新規の入力で、一覧にある設備のときだけ、
   * 直前に入力した設備より優先して、初期値にする。
   */
  readonly initialEquipmentId?: string | undefined;
  readonly onSaved: (response: ManualEntrySaveResponse) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** スターで選んだ値（文字列で保持）。未選択なら undefined。 */
function starValue(text: string | undefined): number | undefined {
  const value = Number(text);
  return text === undefined || text === '' || Number.isNaN(value) ? undefined : value;
}

function categoryOf(value: string): Category | undefined {
  return MANUAL_INPUT_CATEGORIES.find((candidate) => candidate === value);
}

/** 古い計測日時（90 日より前）の確認が要るという、API のエラーか（確認のうえ、確認済みの指定を付けて再送する）。 */
function isOldObservedAtUnconfirmed(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'OLD_OBSERVED_AT_UNCONFIRMED';
}

/** 「すべて」の保存で、カテゴリごとの結果（保存済み／失敗と理由）。 */
type BulkOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

const STATUS_CODE_REFRESH_MS = 60_000;

/**
 * 文字列の項目（ステータスコード）の入力欄。登録済み（削除していない）のコードから、名称（コード）で選ぶ。
 * この欄を表示している間だけ、ステータスコードの一覧を取得する。修正で、すでに登録のないコードが入っているときは、その値も選択肢に残す（保存のとき、API が拒否する）。
 */
function StatusCodeField(props: {
  readonly item: ItemDefinition;
  readonly value: string;
  readonly error: string | undefined;
  readonly onChange: (value: string) => void;
}): ReactNode {
  const { api } = useAuth();
  const fetchStatusCodes = useCallback(() => getStatusCodes(api), [api]);
  const statusCodes = usePolling(fetchStatusCodes, STATUS_CODE_REFRESH_MS);
  const registered = (statusCodes.data?.items ?? []).filter((definition) => !definition.isDeleted);
  const missing =
    props.value !== '' && !registered.some((definition) => definition.code === props.value);
  return (
    <Field
      label={props.item.label}
      name={`items.${props.item.itemKey}`}
      error={props.error}
      hint={TEXT.statusCodeHint}
      help={findItemHelp(props.item.itemKey)}
    >
      {(control) => (
        <select
          {...control}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          <option value="">{TEXT.selectPlaceholder}</option>
          {registered.map((definition) => (
            <option key={definition.code} value={definition.code}>
              {`${definition.name}（${definition.code}）`}
            </option>
          ))}
          {missing ? (
            <option value={props.value}>{`${props.value}${TEXT.statusCodeDeletedOption}`}</option>
          ) : null}
        </select>
      )}
    </Field>
  );
}

export function ManualEntryForm(props: ManualEntryFormProps): ReactNode {
  const { entry, initialEquipmentId } = props;
  const { api } = useAuth();
  const { equipmentList, selectedEquipmentId } = useAppState();
  const submit = useSubmit();

  const [remembered] = useState(() => (entry === undefined ? readRemembered() : undefined));
  const [equipmentId, setEquipmentId] = useState(
    entry?.equipmentId ??
      (equipmentList.some((item) => item.equipmentId === initialEquipmentId)
        ? initialEquipmentId
        : undefined) ??
      remembered?.equipmentId ??
      selectedEquipmentId ??
      '',
  );
  const [chosenCategory, setCategory] = useState<string>(entry?.category ?? '');
  // 対象の設備を変えて、カテゴリを空にしたときの案内（カテゴリを選ぶと消える）
  const [categoryCleared, setCategoryCleared] = useState(false);
  const [observedAt, setObservedAt] = useState(() =>
    isoToJstDateTimeInput(entry?.observedAt ?? new Date().toISOString()),
  );
  const [values, setValues] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(
      Object.entries(entry?.items ?? {}).map(([itemKey, value]) => [itemKey, String(value)]),
    ),
  );
  const [note, setNote] = useState(entry?.note ?? '');
  const [clientErrors, setClientErrors] = useState<Readonly<Record<string, string>>>({});
  // 「すべて」の保存の途中経過: カテゴリごとの結果、保存済みのカテゴリ（入力欄から外す）、その応答、失敗の項目のエラー・メッセージ
  const [bulkOutcomes, setBulkOutcomes] = useState<
    Readonly<Partial<Record<Category, BulkOutcome>>>
  >({});
  const [savedCategories, setSavedCategories] = useState<readonly Category[]>([]);
  const [savedResponses, setSavedResponses] = useState<readonly ManualEntrySaveResponse[]>([]);
  const [bulkFieldErrors, setBulkFieldErrors] = useState<Readonly<Record<string, string>>>({});
  const [bulkMessage, setBulkMessage] = useState<string | undefined>(undefined);
  // 古い計測日時（90 日より前）の確認のダイアログを、示しているか
  const [confirmingOld, setConfirmingOld] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // 検証に失敗するたびに増やし、最初のエラーの項目へフォーカスを移す（V-150）
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(() => {
    if (focusRequest > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [focusRequest]);

  // 選べるカテゴリは、対象の設備の種別で決まる。修正では、その入力のカテゴリも残す（対象を変えない間）
  function selectableCategoriesOf(targetId: string): readonly Category[] | undefined {
    const type = equipmentList.find((item) => item.equipmentId === targetId)?.equipmentType;
    if (type === undefined) {
      return undefined;
    }
    const allowed = manualCategoriesOfEquipmentType(type);
    const legacy =
      entry?.equipmentId === targetId && !allowed.includes(entry.category) ? [entry.category] : [];
    return [...allowed, ...legacy];
  }
  const selectableCategories = selectableCategoriesOf(equipmentId);
  // 新規の入力は、設備を選ぶと、カテゴリの既定は「すべて」。記憶したカテゴリが、設備の一覧を読み込んだあとに、
  // 選べないと分かったときも、「すべて」にする（修正では、空として扱う）
  const category =
    selectableCategories === undefined
      ? entry === undefined
        ? ''
        : chosenCategory
      : selectableCategories.some((candidate) => candidate === chosenCategory)
        ? chosenCategory
        : entry === undefined
          ? ALL_CATEGORY
          : '';
  const isAll = category === ALL_CATEGORY;

  const selectedCategory = categoryOf(category);
  const items = selectedCategory === undefined ? [] : manualItemsOfCategory(selectedCategory);
  // 「すべて」で入力するカテゴリ（保存済みのカテゴリは、入力欄から外す）
  const bulkCategories = isAll
    ? (selectableCategories ?? []).filter((value) => !savedCategories.includes(value))
    : [];
  const errors = { ...clientErrors, ...bulkFieldErrors, ...submit.fieldErrors };
  const equipmentOptions = equipmentList.map((item) => ({
    id: item.equipmentId,
    label: equipmentOptionLabel(item),
  }));

  /** 「すべて」の保存の途中経過を、消す（対象・計測日時・カテゴリを変えたとき。保存済みのカテゴリを、再び入力できるようにする）。 */
  function resetBulk(): void {
    setBulkOutcomes({});
    setSavedCategories([]);
    setSavedResponses([]);
    setBulkFieldErrors({});
    setBulkMessage(undefined);
  }

  function clear(): void {
    setValues({});
    setNote('');
    setClientErrors({});
    resetBulk();
    submit.clearError();
  }

  /** 「すべて」の保存: 全カテゴリを検証し、入力のあるカテゴリごとに、同じ計測日時で、順に保存する。 */
  async function handleBulkSubmit(confirmOld: boolean): Promise<void> {
    const iso = jstDateTimeToIso(observedAt);
    const { errors: found, drafts } = validateBulkEntry({
      equipmentId,
      categories: bulkCategories,
      observedAt: observedAt === '' ? '' : (iso ?? 'invalid'),
      values,
      note,
      now: new Date(),
    });
    const targets: ManualEntryInput[] = [];
    for (const draft of drafts) {
      const parsed = ManualEntryInputSchema.safeParse({
        equipmentId,
        category: draft.category,
        observedAt: iso,
        items: draft.items,
        ...(note.trim() === '' ? {} : { note }),
      });
      if (parsed.success) {
        targets.push(parsed.data);
      }
    }
    // 1 つでも不正なら、何も送らず、項目ごとにエラーを示す
    if (found.length > 0 || targets.length !== drafts.length) {
      setClientErrors(Object.fromEntries(found.map((item) => [item.name, item.message])));
      setFocusRequest((count) => count + 1);
      return;
    }
    setClientErrors({});
    setBulkFieldErrors({});
    setBulkMessage(undefined);
    // 失敗したカテゴリで止めず、残りも続けて送る
    // 最初のカテゴリの保存で、古い計測日時の確認を求められたか（計測日時は、全カテゴリで共通のため、残りは送らない）
    const oldConfirm = { needed: false };
    const run = await submit.run(async () => {
      const results: (
        | { readonly category: Category; readonly response: ManualEntrySaveResponse }
        | { readonly category: Category; readonly error: unknown }
      )[] = [];
      for (const draft of drafts) {
        const target = targets.find((candidate) => candidate.category === draft.category);
        if (target === undefined) {
          continue;
        }
        try {
          results.push({
            category: draft.category,
            response: await createManualEntry(api, target, { confirmOldObservedAt: confirmOld }),
          });
        } catch (caught) {
          if (results.length === 0 && isOldObservedAtUnconfirmed(caught)) {
            oldConfirm.needed = true;
            break;
          }
          results.push({ category: draft.category, error: caught });
        }
      }
      return results;
    });
    if (!run.ok) {
      return;
    }
    if (oldConfirm.needed) {
      setConfirmingOld(true);
      return;
    }
    const outcomes: Partial<Record<Category, BulkOutcome>> = { ...bulkOutcomes };
    const fieldErrors: Record<string, string> = {};
    const savedNow: Category[] = [];
    const responsesNow: ManualEntrySaveResponse[] = [];
    for (const result of run.value) {
      if ('response' in result) {
        outcomes[result.category] = { ok: true };
        savedNow.push(result.category);
        responsesNow.push(result.response);
      } else if (result.error instanceof ApiError) {
        outcomes[result.category] = { ok: false, message: result.error.message };
        for (const field of result.error.fields) {
          fieldErrors[field.name] = field.message;
        }
      } else {
        outcomes[result.category] = { ok: false, message: MESSAGES.common.unexpectedError };
      }
    }
    const allResponses = [...savedResponses, ...responsesNow];
    const merged = mergeSaveResponses(allResponses);
    if (savedNow.length > 0) {
      // 保存後の評価で、通知が作られることがある（ヘッダーの未読の件数を、すぐに読み直す）
      notifyUnreadChanged();
      writeRemembered({ equipmentId });
    }
    if (savedNow.length === run.value.length) {
      // すべて成功: これまでの保存の成功と同じ扱い（フォームを空にして、結果を示す）
      clear();
      if (merged !== undefined) {
        props.onSaved(merged);
      }
      return;
    }
    // 一部が失敗: 保存済みのカテゴリは、入力欄から外し（再送すると重複になる）、失敗したカテゴリだけ残す
    const savedItemKeys = new Set(
      savedNow.flatMap((value) => manualItemsOfCategory(value).map((item) => item.itemKey)),
    );
    setValues(
      Object.fromEntries(Object.entries(values).filter(([key]) => !savedItemKeys.has(key))),
    );
    setSavedCategories([...savedCategories, ...savedNow]);
    setSavedResponses(allResponses);
    setBulkOutcomes(outcomes);
    setBulkFieldErrors(fieldErrors);
    setBulkMessage(
      savedNow.length === 0 && savedCategories.length === 0
        ? TEXT.bulkAllFailed
        : TEXT.bulkPartialFailed,
    );
    setFocusRequest((count) => count + 1);
    if (merged !== undefined && savedNow.length > 0) {
      props.onSaved(merged);
    }
  }

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    await save(false);
  }

  /**
   * 検証して、保存する。`confirmOld`: 古い計測日時（90 日より前）の確認済みの指定を付けて送る。
   * API が確認を求めたら（OLD_OBSERVED_AT_UNCONFIRMED）、確認のダイアログを示す（「保存する」で、確認済みにして、もう一度保存する）。
   */
  async function save(confirmOld: boolean): Promise<void> {
    if (isAll && entry === undefined) {
      await handleBulkSubmit(confirmOld);
      return;
    }
    const enteredItems = enteredItemsOf(items, values);
    const iso = jstDateTimeToIso(observedAt);
    const found = validateManualEntry(
      {
        equipmentId,
        category,
        observedAt: observedAt === '' ? '' : (iso ?? 'invalid'),
        items: enteredItems,
        note,
      },
      new Date(),
    );
    const parsed = ManualEntryInputSchema.safeParse({
      equipmentId,
      category,
      observedAt: iso,
      items: enteredItems,
      ...(note.trim() === '' ? {} : { note }),
    });
    if (found.length > 0 || !parsed.success) {
      setClientErrors(Object.fromEntries(found.map((item) => [item.name, item.message])));
      setFocusRequest((count) => count + 1);
      return;
    }
    setClientErrors({});
    const target = parsed.data;
    const options = { confirmOldObservedAt: confirmOld };
    const result = await submit.run(async () => {
      try {
        return await (entry === undefined
          ? createManualEntry(api, target, options)
          : updateManualEntry(api, entry.entryId, target, options));
      } catch (caught) {
        if (isOldObservedAtUnconfirmed(caught)) {
          return 'NEEDS_OLD_CONFIRM' as const;
        }
        throw caught;
      }
    });
    if (!result.ok) {
      return;
    }
    if (result.value === 'NEEDS_OLD_CONFIRM') {
      setConfirmingOld(true);
      return;
    }
    // 保存後の評価で、通知が作られることがある（ヘッダーの未読の件数を、すぐに読み直す）
    notifyUnreadChanged();
    if (entry === undefined) {
      writeRemembered({ equipmentId });
      clear();
    }
    props.onSaved(result.value);
  }

  /** カテゴリ 1 つ分の入力欄（満足度は、スターで選ぶ。D-18）。 */
  function renderItemFields(target: Category): ReactNode {
    const targetItems = manualItemsOfCategory(target);
    // 満足度の 9 観点は、広い幅では、3 つずつ（3 列）、狭い幅では、1 列に並べる
    return (
      <div className={target === 'SATISFACTION' ? 'satisfaction-grid-frame' : undefined}>
        <div className="form-grid">
          {targetItems.map((item) =>
            target === 'SATISFACTION' ? (
              <StarRating
                key={item.itemKey}
                label={item.entryLabel ?? item.label}
                name={`items.${item.itemKey}`}
                max={SATISFACTION_MAX_STARS}
                value={starValue(values[item.itemKey])}
                error={errors[`items.${item.itemKey}`]}
                onChange={(stars) => {
                  setValues({ ...values, [item.itemKey]: String(stars) });
                }}
              />
            ) : item.valueType === 'string' ? (
              <StatusCodeField
                key={item.itemKey}
                item={item}
                value={values[item.itemKey] ?? ''}
                error={errors[`items.${item.itemKey}`]}
                onChange={(value) => {
                  setValues({ ...values, [item.itemKey]: value });
                }}
              />
            ) : (
              <Field
                key={item.itemKey}
                label={item.unit === '' ? item.label : `${item.label}（${item.unit}）`}
                name={`items.${item.itemKey}`}
                error={errors[`items.${item.itemKey}`]}
                hint={
                  item.entryNote === undefined
                    ? describeRange(item)
                    : `${describeRange(item)}。${item.entryNote}`
                }
                help={findItemHelp(item.itemKey)}
              >
                {(control) => (
                  <EntryValueInput
                    control={control}
                    item={item}
                    text={values[item.itemKey] ?? ''}
                    onChange={(text) => {
                      setValues({ ...values, [item.itemKey]: text });
                    }}
                  />
                )}
              </Field>
            ),
          )}
        </div>
      </div>
    );
  }

  const itemsError =
    errors.items === undefined ? null : (
      <div data-field="items">
        <p className="field-error">
          <Icon name="status-error" size={14} />
          {errors.items}
        </p>
      </div>
    );
  const bulkResultCategories = (selectableCategories ?? []).filter(
    (value) => bulkOutcomes[value] !== undefined,
  );

  return (
    <form
      ref={formRef}
      className="entry-form"
      noValidate
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <div className="form-grid">
        <Field label={TEXT.equipment} name="equipmentId" error={errors.equipmentId} required>
          {(control) => (
            <select
              {...control}
              value={equipmentId}
              onChange={(event) => {
                const next = event.target.value;
                setEquipmentId(next);
                resetBulk();
                const nextCategories = selectableCategoriesOf(next);
                if (isAll) {
                  // 「すべて」のまま、設備の種別が変わる（カテゴリの構成が変わる）ときは、入力値を空にする
                  if (nextCategories?.join() !== selectableCategories?.join()) {
                    setValues({});
                  }
                } else if (nextCategories?.some((value) => value === category) === false) {
                  // 対象を変えて、選べないカテゴリになるときは、カテゴリを空（新規の入力は「すべて」）にして、入力値を空にし、案内する
                  setCategory(entry === undefined ? ALL_CATEGORY : '');
                  setValues({});
                  setCategoryCleared(true);
                }
              }}
            >
              <option value="">{TEXT.selectPlaceholder}</option>
              {equipmentOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={TEXT.category}
          name="category"
          error={errors.category}
          hint={
            selectableCategories === undefined
              ? TEXT.categoryHintNoEquipment
              : categoryCleared
                ? entry === undefined
                  ? TEXT.categoryResetToAll
                  : TEXT.categoryCleared
                : isAll
                  ? TEXT.categoryAllHint
                  : undefined
          }
          help={{
            help: TEXT.categoryHelp,
            terms: (selectableCategories ?? []).map((value) => ({
              term: CATEGORY_LABELS[value],
              description: CATEGORY_HELP[value],
            })),
          }}
          required
        >
          {(control) => (
            <select
              {...control}
              value={category}
              disabled={selectableCategories === undefined}
              onChange={(event) => {
                setCategory(event.target.value);
                setValues({});
                setCategoryCleared(false);
                resetBulk();
              }}
            >
              {entry === undefined && selectableCategories !== undefined ? (
                <option value={ALL_CATEGORY}>{TEXT.categoryAll}</option>
              ) : (
                <option value="">{TEXT.selectPlaceholder}</option>
              )}
              {(selectableCategories ?? []).map((value) => (
                <option key={value} value={value}>
                  {CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={TEXT.observedAt}
          name="observedAt"
          error={errors.observedAt}
          help={{ help: TEXT.observedAtHelp }}
          required
        >
          {(control) => (
            <input
              {...control}
              type="datetime-local"
              value={observedAt}
              onChange={(event) => {
                setObservedAt(event.target.value);
                resetBulk();
              }}
            />
          )}
        </Field>
      </div>

      {isAll ? (
        <div className="entry-bulk" data-testid="entry-items">
          <p className="muted">{TEXT.itemsHintAll}</p>
          {itemsError}
          {bulkResultCategories.length === 0 ? null : (
            <div className="entry-bulk-result" role="status" data-testid="bulk-result">
              <h2>{TEXT.bulkResultTitle}</h2>
              <ul>
                {bulkResultCategories.map((value) => {
                  const outcome = bulkOutcomes[value];
                  return (
                    <li key={value} data-testid={`bulk-result-${value}`}>
                      <Icon
                        name={outcome?.ok === true ? 'status-normal' : 'status-error'}
                        size={14}
                      />
                      {CATEGORY_LABELS[value]}:{' '}
                      {outcome?.ok === true
                        ? TEXT.bulkSaved
                        : TEXT.bulkFailed(outcome?.message ?? '')}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {bulkCategories.map((value) => (
            <fieldset key={value} className="entry-items" data-testid={`entry-category-${value}`}>
              <legend>{CATEGORY_LABELS[value]}</legend>
              {value === 'SATISFACTION' ? (
                <p className="muted">{TEXT.itemsHintSatisfaction}</p>
              ) : null}
              {renderItemFields(value)}
            </fieldset>
          ))}
        </div>
      ) : selectedCategory === undefined ? null : (
        <fieldset className="entry-items" data-testid="entry-items">
          <legend>
            {TEXT.items}（{CATEGORY_LABELS[selectedCategory]}）
          </legend>
          <p className="muted">
            {selectedCategory === 'SATISFACTION' ? TEXT.itemsHintSatisfaction : TEXT.itemsHint}
          </p>
          {itemsError}
          {renderItemFields(selectedCategory)}
        </fieldset>
      )}

      <Field
        label={TEXT.note}
        name="note"
        error={errors.note}
        hint={isAll ? TEXT.noteHintAll : undefined}
        help={{ help: TEXT.noteHelp }}
      >
        {(control) => (
          <textarea
            {...control}
            rows={3}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        )}
      </Field>

      {/* 入力の検証に失敗したことを、スクリーンリーダーにも知らせる（フォーカスは、最初のエラーの項目へ移る。V-150） */}
      <FormError
        message={
          Object.keys(clientErrors).length > 0
            ? MESSAGES.form.errorSummary(Object.keys(clientErrors).length)
            : (bulkMessage ?? submit.formMessage)
        }
      />
      <div className="form-actions">
        <button type="submit" disabled={submit.busy}>
          {submit.busy
            ? MESSAGES.form.saving
            : entry === undefined
              ? TEXT.save
              : MESSAGES.form.save}
        </button>
        {entry === undefined ? (
          <button type="button" className="button-secondary" onClick={clear}>
            {MESSAGES.form.clear}
          </button>
        ) : (
          <button type="button" className="button-secondary" onClick={props.onCancel}>
            {MESSAGES.form.cancel}
          </button>
        )}
      </div>
      {confirmingOld ? (
        <ConfirmDialog
          title={TEXT.oldObservedAtTitle}
          message={TEXT.oldObservedAtMessage(observedAt.replace('T', ' '))}
          confirmLabel={TEXT.oldObservedAtConfirm}
          cancelLabel={TEXT.oldObservedAtBack}
          confirmTone="default"
          busy={submit.busy}
          onConfirm={() => {
            setConfirmingOld(false);
            void save(true);
          }}
          onCancel={() => {
            setConfirmingOld(false);
          }}
        />
      ) : null}
    </form>
  );
}
