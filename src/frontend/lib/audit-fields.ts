/**
 * 変更履歴（SC-08）の、変更前後の値の許可リスト（UC-18）。対象の種類（取り込み設定は ID の接頭辞ごと）ごとに、
 * 画面に示してよいキーと、項目名・値の整形を宣言する。**許可リストにないキーの値は、画面に出さない**
 * （将来、記録に機微な値が足されても、出ない側に倒れる）。許可リストにないキーだけが変わったときは、
 * 呼び出し側が、項目名も値も出さずに「表示できない項目も変更されています」とだけ示す（`hasHiddenDifference`）。
 *
 * 許可リストの根拠は、サーバーが記録する内容（認証情報・パスワード・ハッシュ・接続先の値は、記録に含まれない）。
 * 比べ方・印は、`audit-diff.ts`（項目に分ける単位を、ここで宣言する）。
 */

import { getMetricMeta } from '@smart-farm/shared/constants/metrics';
import { findViewpointMeta } from '@smart-farm/shared/constants/viewpoints';
import { describeCriterionRows } from '@smart-farm/shared/criteria-text';
import type { Criterion } from '@smart-farm/shared/schemas/criteria';
import { formatDateTimeJst } from '../components/format.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { isSameValue, recordOf, type AuditField } from './audit-diff.ts';
import { roleDisplayName } from './role-name.ts';
import { userLabel } from './user-label.ts';

const TEXT = MESSAGES.history;
const VALUES = TEXT.fieldValues;

export interface AuditFieldContext {
  /** 設備（ハウスを含む）の現在の名称（設備ID → 名称）。 */
  readonly equipmentNames: ReadonlyMap<string, string>;
  /** ユーザーの現在の名称（ユーザーID → 名称）。ユーザーの一覧を読めないときは、undefined。 */
  readonly userNames?: ReadonlyMap<string, string> | undefined;
}

type Formatter = (value: unknown, context: AuditFieldContext) => string;

interface FieldSpec {
  readonly key: string;
  /** 印の対象にしない項目（版・更新日時・更新者など。表示は残す）。 */
  readonly ignored?: boolean;
  /** 値の整形（なければ、文字・数値をそのまま示す）。 */
  readonly format?: Formatter;
  /** 値を、複数の項目に分ける（判断基準の指標ごと）。分けられなければ、undefined。 */
  readonly expand?: (value: unknown) => AuditField[] | undefined;
}

function labelOf(key: string): string {
  const labels: Readonly<Record<string, string>> = TEXT.fieldLabels;
  return labels[key] ?? key;
}

function plain(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : VALUES.unreadable;
}

const enabledText: Formatter = (value) =>
  typeof value === 'boolean' ? (value ? VALUES.enabled : VALUES.disabled) : plain(value);

const yesNoText: Formatter = (value) =>
  typeof value === 'boolean' ? (value ? VALUES.yes : VALUES.no) : plain(value);

const minutesText: Formatter = (value) =>
  typeof value === 'number' ? VALUES.minutes(value) : plain(value);

const bytesText: Formatter = (value) =>
  typeof value === 'number' ? VALUES.bytes(value) : plain(value);

const dateTimeText: Formatter = (value) =>
  typeof value === 'string' ? formatDateTimeJst(value) : plain(value);

function labelMapText(labels: Readonly<Record<string, string>>): Formatter {
  return (value) => (typeof value === 'string' ? (labels[value] ?? value) : plain(value));
}

const equipmentTypeText = labelMapText(MESSAGES.equipment.typeLabels);

/** 設備（ハウス）の名称。解決できなければ、ID。 */
const equipmentNameText: Formatter = (value, context) =>
  typeof value === 'string' ? (context.equipmentNames.get(value) ?? value) : plain(value);

const viewpointText: Formatter = (value) =>
  typeof value === 'string' ? (findViewpointMeta(value)?.name ?? value) : plain(value);

const roleText: Formatter = (value) =>
  typeof value === 'string' ? (roleDisplayName(value) ?? value) : plain(value);

/** 閲覧できるユーザー（名称。解決できなければ、ID）。 */
const userListText: Formatter = (value, context) => {
  if (!Array.isArray(value)) {
    return plain(value);
  }
  if (value.length === 0) {
    return VALUES.none;
  }
  return value
    .map((userId: unknown) =>
      typeof userId === 'string' ? (context.userNames?.get(userId) ?? userId) : VALUES.unreadable,
    )
    .join(VALUES.listSeparator);
};

/** 更新者（「ユーザー名（ID）」。名称を解決できなければ、ID）。 */
const userLabelText: Formatter = (value, context) =>
  typeof value === 'string' ? userLabel(value, context.userNames?.get(value)) : plain(value);

/** 判断基準の指標ごとの条件（正常・注意・異常）。 */
function criterionText(criterion: Criterion): string {
  const statusLabels: Readonly<Record<string, string>> = MESSAGES.statusCodes.categoryLabels;
  return describeCriterionRows(criterion)
    .filter((row) => row.condition !== '')
    .map((row) => `${statusLabels[row.status] ?? row.status}: ${row.condition}`)
    .join(VALUES.conditionSeparator);
}

function isCriterion(value: unknown): value is Criterion {
  const record = recordOf(value);
  const thresholds = recordOf(record?.thresholds);
  return (
    typeof record?.indicator === 'string' &&
    (record.kind === 'UPPER' || record.kind === 'LOWER' || record.kind === 'RANGE') &&
    thresholds !== undefined &&
    Object.values(thresholds).every((threshold) => typeof threshold === 'number')
  );
}

/** 判断基準の条件の配列を、指標ごとの項目にする（指標が重なる・形が違うなら、分けない）。 */
function expandCriteria(value: unknown): AuditField[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isCriterion)) {
    return undefined;
  }
  const indicators = new Set(value.map((criterion) => criterion.indicator));
  if (indicators.size !== value.length) {
    return undefined;
  }
  return value.map((criterion) => ({
    key: `criteria[${criterion.indicator}]`,
    label: getMetricMeta(criterion.indicator).label,
    // 比べる対象は、要素全体（条件名だけが変わったときも、「変更」の印を付ける。条件の文は、閾値から導く）
    value: criterion,
    text: criterionText(criterion),
  }));
}

const EQUIPMENT_SPECS: readonly FieldSpec[] = [
  { key: 'equipmentId' },
  { key: 'equipmentType', format: equipmentTypeText },
  { key: 'name' },
  { key: 'facilityId', format: equipmentNameText },
  { key: 'externalId' },
  { key: 'sourceFilePath' },
  { key: 'intervalMinutes', format: minutesText },
  { key: 'autoIngestEnabled', format: enabledText },
  { key: 'isDeleted', format: yesNoText },
  { key: 'createdAt', format: dateTimeText },
];

const STATUS_CODE_SPECS: readonly FieldSpec[] = [
  { key: 'code' },
  { key: 'name' },
  { key: 'category', format: labelMapText(MESSAGES.statusCodes.categoryLabels) },
  { key: 'description' },
  { key: 'isDeleted', format: yesNoText },
];

const USER_SPECS: readonly FieldSpec[] = [
  { key: 'userId' },
  { key: 'userName' },
  { key: 'role', format: roleText },
  { key: 'lastLoginAt', format: dateTimeText },
  { key: 'passwordChanged', format: yesNoText },
  { key: 'sessionRevocationFailed', format: yesNoText },
];

const FACILITY_ACCESS_SPECS: readonly FieldSpec[] = [
  { key: 'facilityId', format: equipmentNameText },
  { key: 'userIds', format: userListText },
];

const CRITERIA_SPECS: readonly FieldSpec[] = [
  { key: 'viewpointId', format: viewpointText },
  { key: 'criteria', expand: expandCriteria },
  { key: 'version', ignored: true },
  { key: 'isDefault', ignored: true, format: yesNoText },
  { key: 'updatedAt', ignored: true, format: dateTimeText },
  { key: 'updatedBy', ignored: true, format: userLabelText },
];

const CONNECTION_SPECS: readonly FieldSpec[] = [
  { key: 'type', format: equipmentTypeText },
  { key: 'protocol', format: labelMapText(MESSAGES.equipment.connection.protocolLabels) },
  { key: 'host' },
  { key: 'port' },
  { key: 'authMethod', format: labelMapText(MESSAGES.equipment.connection.authMethodLabels) },
  { key: 'apiKeyHeaderName' },
];

const CREDENTIALS_SPECS: readonly FieldSpec[] = [
  { key: 'credentialsUpdated', format: yesNoText },
  { key: 'authMethod', format: labelMapText(MESSAGES.equipment.connection.authMethodLabels) },
];

const SOURCE_FILE_SPECS: readonly FieldSpec[] = [
  { key: 'size', format: bytesText },
  { key: 'observedAt', format: dateTimeText },
];

const FEDERATION_SETTINGS_SPECS: readonly FieldSpec[] = [
  { key: 'tenant' },
  { key: 'contextUrl' },
  { key: 'enabled', format: enabledText },
  { key: 'equipmentEnqueued' },
];

const FEDERATION_ENDPOINT_SPECS: readonly FieldSpec[] = [
  { key: 'endpointUpdated', format: yesNoText },
];

/** 取り込み設定の、対象の ID の接頭辞ごとの許可リスト。 */
function ingestionSpecsOf(targetId: string): readonly FieldSpec[] | undefined {
  if (targetId.startsWith('equipment-connections/')) {
    return CONNECTION_SPECS;
  }
  if (targetId.startsWith('credentials/equipment/')) {
    return CREDENTIALS_SPECS;
  }
  if (targetId.startsWith('source-file/equipment/')) {
    return SOURCE_FILE_SPECS;
  }
  if (targetId === 'federation/settings') {
    return FEDERATION_SETTINGS_SPECS;
  }
  if (targetId === 'federation/endpoint') {
    return FEDERATION_ENDPOINT_SPECS;
  }
  return undefined;
}

/**
 * 対象の許可リスト。許可リストのない種類（手動入力は、別の表示。未知の種類・形の取り込み設定）は、undefined
 * （すべてのキーを、許可リストにないものとして扱う）。
 */
function specsOf(targetType: string, targetId: string): readonly FieldSpec[] | undefined {
  switch (targetType) {
    case 'equipment':
      return EQUIPMENT_SPECS;
    case 'status-code':
      return STATUS_CODE_SPECS;
    case 'user':
      return USER_SPECS;
    case 'facility-access':
      return FACILITY_ACCESS_SPECS;
    case 'criteria':
      return CRITERIA_SPECS;
    case 'ingestion-settings':
      return ingestionSpecsOf(targetId);
    default:
      return undefined;
  }
}

/** 値の、許可リストにあるキーの値（項目）と、許可リストにないキーの値（出さない。比べるためだけに使う）。 */
export interface ReadableAuditValue {
  readonly fields: AuditField[];
  /** 許可リストにないキーだけの値。記録の形でなければ（配列・文字など）、値全体。 */
  readonly hidden: unknown;
}

function fieldOf(spec: FieldSpec, value: unknown, context: AuditFieldContext): AuditField[] {
  const expanded = spec.expand?.(value);
  if (expanded !== undefined) {
    return expanded;
  }
  return [
    {
      key: spec.key,
      label: labelOf(spec.key),
      value,
      text: (spec.format ?? plain)(value, context),
      ignored: spec.ignored === true,
    },
  ];
}

/** 変更前後の値を、許可リストのキーの項目（許可リストの順）と、許可リストにない値に分ける。 */
export function readableAuditValue(
  targetType: string,
  targetId: string,
  value: unknown,
  context: AuditFieldContext,
): ReadableAuditValue {
  const specs = specsOf(targetType, targetId);
  const record = recordOf(value);
  if (specs === undefined || record === undefined) {
    return { fields: [], hidden: value };
  }
  const allowed = new Set(specs.map((spec) => spec.key));
  const fields = specs.flatMap((spec) => {
    const fieldValue = record[spec.key];
    return fieldValue === undefined ? [] : fieldOf(spec, fieldValue, context);
  });
  const hidden = Object.fromEntries(Object.entries(record).filter(([key]) => !allowed.has(key)));
  return { fields, hidden };
}

/** 許可リストにない部分が、変更前後で違うか（`undefined` の値は、ないものとして比べる）。 */
export function hasHiddenDifference(
  before: ReadableAuditValue,
  after: ReadableAuditValue,
): boolean {
  return !isSameValue(before.hidden, after.hidden);
}
