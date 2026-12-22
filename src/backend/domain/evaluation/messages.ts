/**
 * 診断メッセージと推奨アクションの文言（純粋関数）。
 * 文言は暫定（Q-010。推奨アクションの内容・提示ルールが未確定）。評価結果ごとに、
 * 判定の根拠となったメトリクスを示す（RQ-009）。変更した判断基準による判定には、その旨を示す（FR-5.8）。
 */

import {
  STATUS_LABELS,
  UNKNOWN_ACTION,
  UNKNOWN_WAIT_ACTION,
  type EvaluationStatus,
  type JudgedStatus,
  type UnknownReason,
} from '@smart-farm/shared/constants/status';
import { findViewpointMeta, type ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointDefinition } from './definition.ts';

export { UNKNOWN_ACTION, UNKNOWN_WAIT_ACTION };
export const CUSTOM_CRITERIA_NOTE = 'カスタムの判断基準による判定です';
const NORMAL_ACTION = '現在の状態を維持し、引き続き推移を確認してください';

export interface DiagnosticMessageInput {
  readonly viewpointId: ViewpointId;
  readonly status: EvaluationStatus;
  /** 「不明」の理由（「不明」以外では使わない）。 */
  readonly reason: string;
  /** 「不明」の理由の種類。待てば解消する理由（累積が 0 で比が算出できないなど）では、「データ不足」とは言わない。省略は、データ不足。 */
  readonly unknownReason?: UnknownReason;
  /** 判定の根拠（指標ごとの値と判定）。 */
  readonly details: readonly string[];
  /**
   * `details` と同じ順の、指標ごとの判定。渡すと、「注意」「異常」のメッセージは、最も悪い指標（メッセージの状態と同じ判定の指標）を、
   * 「原因」として先頭に示す（D-17）。省略（または `details` と件数が違う）は、`details` を並べるだけ。
   */
  readonly detailStatuses?: readonly JudgedStatus[];
  /** 判定できなかった指標（部分判定で、ほかの指標の「注意」「異常」を採ったときに、診断メッセージに添える）。省略は、なし。 */
  readonly undetermined?: readonly string[];
  readonly isCustomCriteria: boolean;
}

export function buildDiagnosticMessage(input: DiagnosticMessageInput): string {
  const name = findViewpointMeta(input.viewpointId)?.name ?? input.viewpointId;
  const note = input.isCustomCriteria ? ` ${CUSTOM_CRITERIA_NOTE}。` : '';
  if (input.status === 'UNKNOWN') {
    const lead =
      input.unknownReason === 'BELOW_MIN_COUNT'
        ? '現時点では評価できません'
        : 'データ不足のため評価できません';
    return `${name}: ${lead}。${input.reason}${note}`;
  }
  const label = STATUS_LABELS[input.status];
  const causes = causeFirst(input);
  const undetermined =
    input.undetermined === undefined || input.undetermined.length === 0
      ? []
      : [`判定できなかった指標: ${input.undetermined.join('、')}`];
  if (causes === null) {
    return `${name}: ${label}。${[...input.details, ...undetermined].join('、')}${note}`;
  }
  const rest = [...causes.rest, ...undetermined].join('、');
  return `${name}: ${label}。原因: ${causes.causes.join('、')}。${rest}${note}`;
}

/** 「注意」「異常」で、判定が渡されたときだけ、原因（メッセージの状態と同じ判定の指標）と残りの指標に分ける。 */
function causeFirst(input: DiagnosticMessageInput): { causes: string[]; rest: string[] } | null {
  const { status, details, detailStatuses } = input;
  if (status !== 'CAUTION' && status !== 'ERROR') {
    return null;
  }
  if (detailStatuses?.length !== details.length) {
    return null;
  }
  const causes = details.filter((_, index) => detailStatuses[index] === status);
  if (causes.length === 0) {
    return null;
  }
  return { causes, rest: details.filter((_, index) => detailStatuses[index] !== status) };
}

export function buildRecommendedAction(
  definition: ViewpointDefinition,
  status: EvaluationStatus,
  /** 「不明」の理由の種類。待てば解消する理由では、確認を促さない。省略は、データ不足。 */
  unknownReason?: UnknownReason,
): string {
  switch (status) {
    case 'UNKNOWN':
      return unknownReason === 'BELOW_MIN_COUNT' ? UNKNOWN_WAIT_ACTION : UNKNOWN_ACTION;
    case 'NORMAL':
      return NORMAL_ACTION;
    case 'CAUTION':
      return `確認が望ましい状態です。${definition.attentionAction}`;
    case 'ERROR':
      return `対応が必要な状態です。${definition.attentionAction}`;
  }
}
