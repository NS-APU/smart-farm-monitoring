/**
 * 変更履歴（SC-08）の、対象データの表示（UC-18）。対象の種類と ID から、画面に示す呼び方と名称を求める純粋な関数。
 *
 * 名称の優先順位: (1) 画面の状態の現在の名称（設備名・観点名・ユーザー名）、(2) その履歴の変更前後の記録にある名称
 * （削除された設備・ユーザー・ステータスコードでも示せる）、(3) どちらもなければ ID。
 * 取り込み設定の ID（`equipment-connections/<設備ID>` など）は、種類ごとに分解する。解決できなければ、ID のまま示す。
 */

import { findItemDefinition } from '@smart-farm/shared/constants/items';
import { findViewpointMeta } from '@smart-farm/shared/constants/viewpoints';
import type { AuditLogListItem } from '@smart-farm/shared/schemas/audit';
import { formatDateTimeMinutesJst } from '../components/format.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { recordOf } from './audit-diff.ts';

const TEXT = MESSAGES.history;

export interface AuditTargetContext {
  /** 設備（ハウスを含む）の現在の名称（設備ID → 名称）。 */
  readonly equipmentNames: ReadonlyMap<string, string>;
  /** ユーザーの現在の名称（ユーザーID → 名称）。ユーザーの一覧を読めないときは、undefined。 */
  readonly userNames?: ReadonlyMap<string, string> | undefined;
  /** 画面に出ている履歴（記録にある名称・手動入力の内容を引く）。 */
  readonly items: readonly AuditLogListItem[];
}

export interface AuditTargetDescription {
  /** 対象の種類（または取り込み設定の種類）の呼び方。 */
  readonly label: string;
  /** 名称。解決できなければ undefined。 */
  readonly name?: string;
  /** 名称に添える ID（意味を持つもの。名称が解決できないときは、ID をここに示す）。 */
  readonly idNote?: string;
  /** チップに示す、対象の内容（手動入力の、計測日時・設備名・項目。一覧の行には、示さない）。 */
  readonly summary?: string;
}

/** 対象の種類の表示名。未知の種類は、そのまま表示する。 */
export function targetTypeLabel(targetType: string): string {
  const labels: Readonly<Record<string, string>> = TEXT.targetTypeLabels;
  return labels[targetType] ?? targetType;
}

/** その対象の履歴の、変更前後の記録（新しい履歴を優先。変更後 → 変更前の順）。 */
function recordsOf(
  targetId: string,
  items: readonly AuditLogListItem[],
): Record<string, unknown>[] {
  return items
    .filter((entry) => entry.targetId === targetId)
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
    .flatMap((entry) => [entry.after, entry.before])
    .map(recordOf)
    .filter((record) => record !== undefined);
}

/** 記録の、文字列のフィールドの値（新しい記録を優先）。 */
function recordedText(
  targetId: string,
  items: readonly AuditLogListItem[],
  key: string,
): string | undefined {
  for (const record of recordsOf(targetId, items)) {
    const value = record[key];
    if (typeof value === 'string' && value !== '') {
      return value;
    }
  }
  return undefined;
}

/** 手動入力の名称（計測日時・設備名・項目）。履歴の変更前後の内容から。 */
function manualEntryName(
  targetId: string,
  items: readonly AuditLogListItem[],
  equipmentNames: ReadonlyMap<string, string>,
): string | undefined {
  for (const record of recordsOf(targetId, items)) {
    const itemRecord = recordOf(record.items);
    if (itemRecord === undefined) {
      continue;
    }
    const { observedAt, equipmentId } = record;
    const parts = [
      typeof observedAt === 'string' ? formatDateTimeMinutesJst(observedAt) : undefined,
      typeof equipmentId === 'string'
        ? (equipmentNames.get(equipmentId) ?? equipmentId)
        : undefined,
      Object.keys(itemRecord)
        .map((itemKey) => findItemDefinition(itemKey)?.label ?? itemKey)
        .join('・'),
    ].filter((part) => part !== undefined && part !== '');
    if (parts.length > 0) {
      return parts.join(' / ');
    }
  }
  return undefined;
}

const EQUIPMENT_CONNECTION_PREFIX = 'equipment-connections/';
const CREDENTIALS_PREFIX = 'credentials/equipment/';
const SOURCE_FILE_PREFIX = 'source-file/equipment/';

function ingestionTarget(targetId: string, context: AuditTargetContext): AuditTargetDescription {
  const byEquipment: readonly (readonly [string, string])[] = [
    [EQUIPMENT_CONNECTION_PREFIX, TEXT.targetKinds.equipmentConnection],
    [CREDENTIALS_PREFIX, TEXT.targetKinds.credentials],
    [SOURCE_FILE_PREFIX, TEXT.targetKinds.sourceFile],
  ];
  for (const [prefix, label] of byEquipment) {
    const equipmentId = targetId.startsWith(prefix) ? targetId.slice(prefix.length) : '';
    if (equipmentId !== '') {
      return { label, name: context.equipmentNames.get(equipmentId) ?? equipmentId };
    }
  }
  if (targetId === 'federation/settings') {
    return { label: TEXT.targetKinds.federationSettings };
  }
  if (targetId === 'federation/endpoint') {
    return { label: TEXT.targetKinds.federationEndpoint };
  }
  return { label: targetTypeLabel('ingestion-settings'), idNote: targetId };
}

/** 対象の ID を、種類ごとに分解して、画面の呼び方・名称・補足の ID にする。 */
export function describeAuditTarget(
  targetType: string,
  targetId: string,
  context: AuditTargetContext,
): AuditTargetDescription {
  const label = targetTypeLabel(targetType);
  switch (targetType) {
    case 'manual-entry': {
      const name = manualEntryName(targetId, context.items, context.equipmentNames);
      return name === undefined
        ? { label, idNote: targetId }
        : { label, idNote: targetId, summary: name };
    }
    case 'criteria': {
      const name = findViewpointMeta(targetId)?.name;
      return name === undefined ? { label, idNote: targetId } : { label, name, idNote: targetId };
    }
    case 'equipment':
    case 'facility-access': {
      const name =
        context.equipmentNames.get(targetId) ??
        (targetType === 'equipment' ? recordedText(targetId, context.items, 'name') : undefined);
      return name === undefined ? { label, idNote: targetId } : { label, name, idNote: targetId };
    }
    case 'status-code': {
      const name = recordedText(targetId, context.items, 'name');
      return name === undefined ? { label, idNote: targetId } : { label, name, idNote: targetId };
    }
    case 'user': {
      const name =
        context.userNames?.get(targetId) ?? recordedText(targetId, context.items, 'userName');
      return name === undefined ? { label, idNote: targetId } : { label, name, idNote: targetId };
    }
    case 'ingestion-settings':
      return ingestionTarget(targetId, context);
    default:
      return { label, idNote: targetId };
  }
}
