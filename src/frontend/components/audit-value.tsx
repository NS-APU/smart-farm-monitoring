/**
 * 変更履歴（SC-08）の、変更前後の値の表示（UC-18）。手動入力は、項目と値（単位つき）と、計測日時・設備・カテゴリ・備考。
 * その他は、種類ごとの許可リスト（`lib/audit-fields.ts`）の項目だけを、項目名と整形後の値で示す（内容を開いて確認する。
 * 許可リストにない項目の値は出さない）。変更前後の両方があるとき（編集）は、**全項目を残したまま**、値が変わった項目に「変更」、
 * 追加された項目に「追加」、なくなった項目に「なし」の印（文字つきのタグ。太字・枠線は CSS。色だけに頼らない）を付ける
 * （SC-08-5。比べ方の規則は `lib/audit-diff.ts`）。登録（変更前なし）・削除（変更後なし）には、印を付けない。
 */

import type { ReactNode } from 'react';
import { CATEGORY_LABELS, findItemDefinition } from '@smart-farm/shared/constants/items';
import { formatThreshold } from '@smart-farm/shared/criteria-text';
import {
  diffFields,
  recordOf,
  type AuditField,
  type DiffMark,
  type FieldDiff,
} from '../lib/audit-diff.ts';
import {
  hasHiddenDifference,
  readableAuditValue,
  type AuditFieldContext,
  type ReadableAuditValue,
} from '../lib/audit-fields.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { formatDateTimeJst } from './format.ts';

const TEXT = MESSAGES.history;

/** 手動入力の、項目の値以外の内容（計測日時・設備・カテゴリ・備考）。修正で、これらだけが変わった場合も、履歴で分かるようにする。 */
function entryMetaOf(record: Readonly<Record<string, unknown>>): AuditField[] {
  const { observedAt, equipmentId, category, note } = record;
  const meta: AuditField[] = [];
  if (typeof observedAt === 'string') {
    meta.push({
      key: 'meta:observedAt',
      label: TEXT.metaObservedAt,
      value: observedAt,
      text: formatDateTimeJst(observedAt),
    });
  }
  if (typeof equipmentId === 'string') {
    meta.push({
      key: 'meta:equipmentId',
      label: TEXT.metaEquipment,
      value: equipmentId,
      text: equipmentId,
    });
  }
  if (typeof category === 'string') {
    const labels: Readonly<Record<string, string>> = CATEGORY_LABELS;
    meta.push({
      key: 'meta:category',
      label: TEXT.metaCategory,
      value: category,
      text: labels[category] ?? category,
    });
  }
  // 空の備考は、表示しない（ないものとして、比べる）
  if (typeof note === 'string' && note !== '') {
    meta.push({ key: 'meta:note', label: TEXT.metaNote, value: note, text: note });
  }
  return meta;
}

/** 手動入力の、項目ごとの値（単位つき）。 */
function entryItemsOf(items: Readonly<Record<string, unknown>>): AuditField[] {
  return Object.entries(items).map(([itemKey, value]) => {
    const item = findItemDefinition(itemKey);
    return {
      key: `item:${itemKey}`,
      label: item?.label ?? itemKey,
      value,
      text: `${typeof value === 'number' ? formatThreshold(value) : String(value)}${item?.unit ?? ''}`,
    };
  });
}

/** 手動入力の内容（項目と、項目以外）。項目の値がなければ（記録の形が違う）、undefined。 */
function entryFieldsOf(
  value: unknown,
): { readonly items: AuditField[]; readonly meta: AuditField[] } | undefined {
  const record = recordOf(value);
  const items = recordOf(record?.items);
  return record === undefined || items === undefined
    ? undefined
    : { items: entryItemsOf(items), meta: entryMetaOf(record) };
}

/** 変更点の印（文字つきのタグ。太字・枠線は CSS。色だけに頼らない）。 */
function DiffMarkTag(props: { readonly kind: DiffMark }): ReactNode {
  return <span className={`diff-mark diff-mark-${props.kind}`}>{TEXT.diffMarks[props.kind]}</span>;
}

/** 閉じた状態でも見える、変わった項目名の 1 行（変更後の側）。 */
function changeSummaryOf(diff: FieldDiff, hiddenChanged: boolean): string {
  const parts = [
    diff.changedLabels.length > 0 ? TEXT.summaryChanged(diff.changedLabels) : '',
    diff.addedLabels.length > 0 ? TEXT.summaryAdded(diff.addedLabels) : '',
    diff.vanishedLabels.length > 0 ? TEXT.summaryRemoved(diff.vanishedLabels) : '',
    hiddenChanged ? TEXT.hiddenChanged : '',
  ].filter((part) => part !== '');
  return parts.length === 0 ? TEXT.noChanges : parts.join(TEXT.summarySeparator);
}

type Side = 'before' | 'after';

export interface AuditValueProps {
  readonly targetType: string;
  /** 対象の ID（取り込み設定は、ID の接頭辞ごとに、許可リストが違う）。 */
  readonly targetId: string;
  /** 名称の解決（設備名・ユーザー名）。 */
  readonly context: AuditFieldContext;
  readonly value: unknown;
  /** 反対側（変更前の側なら変更後、変更後の側なら変更前）の値。両方があるときだけ、変更点の印を付ける。 */
  readonly counterpart?: unknown;
  readonly side?: Side;
}

function ManualEntryValue(props: {
  readonly own: NonNullable<ReturnType<typeof entryFieldsOf>>;
  readonly other: ReturnType<typeof entryFieldsOf>;
  readonly side: Side;
}): ReactNode {
  const { own, other, side } = props;
  const diff =
    other === undefined
      ? undefined
      : diffFields(side, [...own.items, ...own.meta], [...other.items, ...other.meta]);
  const markOf = (field: AuditField): ReactNode => {
    const kind = diff?.marks.get(field.key);
    return kind === undefined ? null : <DiffMarkTag kind={kind} />;
  };
  const vanishedOf = (prefix: string): AuditField[] =>
    (diff?.vanished ?? []).filter((field) => field.key.startsWith(prefix));
  const meta = [...own.meta, ...vanishedOf('meta:')];
  return (
    <div>
      <ul className="entry-values">
        {own.items.map((field) => (
          <li key={field.key}>
            {field.label}: <strong>{field.text}</strong>
            {markOf(field)}
          </li>
        ))}
        {vanishedOf('item:').map((field) => (
          <li key={field.key}>
            {field.label}: <DiffMarkTag kind="removed" />
          </li>
        ))}
      </ul>
      {meta.length === 0 ? null : (
        <dl className="audit-meta">
          {meta.map((field) => (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd className={field.key === 'meta:note' ? 'entry-note' : undefined}>
                {diff?.vanished.includes(field) === true ? (
                  <DiffMarkTag kind="removed" />
                ) : (
                  <>
                    {field.text}
                    {markOf(field)}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

const NO_DIFF: FieldDiff = {
  marks: new Map(),
  vanished: [],
  changedLabels: [],
  addedLabels: [],
  vanishedLabels: [],
};

/** 許可リストの項目の表示（項目名と整形後の値）。変更前後を比べるときは、印と、変わった項目名の要約を付ける。 */
function ReadableValue(props: {
  readonly own: ReadableAuditValue;
  readonly other: ReadableAuditValue | undefined;
  readonly side: Side;
}): ReactNode {
  const { own, other, side } = props;
  const diff = other === undefined ? NO_DIFF : diffFields(side, own.fields, other.fields);
  const showSummary = side === 'after' && other !== undefined;
  const hiddenChanged = other !== undefined && hasHiddenDifference(other, own);
  const hasFields = own.fields.length > 0 || diff.vanished.length > 0;
  return (
    <div>
      {showSummary ? <p className="audit-changes">{changeSummaryOf(diff, hiddenChanged)}</p> : null}
      {hasFields ? (
        <details>
          <summary>{TEXT.showDetail}</summary>
          {own.fields.map((field) => {
            const kind = diff.marks.get(field.key);
            return (
              <div key={field.key} className="audit-field">
                <p className="audit-field-head">
                  {field.label}: <strong>{field.text}</strong>
                  {kind === undefined ? null : <DiffMarkTag kind={kind} />}
                </p>
              </div>
            );
          })}
          {diff.vanished.map((field) => (
            <div key={field.key} className="audit-field">
              <p className="audit-field-head">
                {field.label}: <DiffMarkTag kind="removed" />
              </p>
            </div>
          ))}
        </details>
      ) : showSummary ? null : (
        <span className="muted">{TEXT.noReadableFields}</span>
      )}
    </div>
  );
}

/**
 * 変更前後の値の表示。手動入力は、項目と値（単位つき）。その他は、種類ごとの許可リストの項目だけを、項目名と整形後の値で示す
 * （内容を開いて確認できる。許可リストにない項目の値は、出さない）。
 */
export function AuditValue(props: AuditValueProps): ReactNode {
  if (props.value === undefined) {
    return <span className="muted">{MESSAGES.common.missingValue}</span>;
  }
  const { side } = props;
  const compare = side !== undefined && props.counterpart !== undefined;
  if (props.targetType === 'manual-entry') {
    const own = entryFieldsOf(props.value);
    if (own !== undefined) {
      return (
        <ManualEntryValue
          own={own}
          other={compare ? entryFieldsOf(props.counterpart) : undefined}
          side={side ?? 'after'}
        />
      );
    }
    return (
      <details>
        <summary>{TEXT.showDetail}</summary>
        <pre className="audit-json">{JSON.stringify(props.value, null, 2)}</pre>
      </details>
    );
  }
  const read = (value: unknown): ReadableAuditValue =>
    readableAuditValue(props.targetType, props.targetId, value, props.context);
  return (
    <ReadableValue
      own={read(props.value)}
      other={compare ? read(props.counterpart) : undefined}
      side={side ?? 'after'}
    />
  );
}
