/**
 * 推奨アクションの帯（ADR-0028 の D-2）の、項目の選び方（純粋な部分）。描画は recommended-actions.tsx。
 * 対象は、全観点（`VIEWPOINT_IDS` の 10 観点）のうち、異常・注意のものだけ。観点ごとに 1 項目で、「現在」（短期の評価）と「期間の評価」
 * （長期の評価）のうち、悪い方の評価（異常 > 注意。「不明」は除く。同じ悪さなら「現在」）の、推奨アクションと設備名を示す。
 * 「現在」を持たない観点は、「期間の評価」だけで選ぶ。
 * 並び順は、異常 → 注意。同じ状態の中では、表示順（観点の表示順）。件数の上限は設けない（最大 10 項目）。
 */

import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import { VIEWPOINT_IDS } from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointCard } from '@smart-farm/shared/schemas/evaluation';

/** 項目になる状態（異常・注意）。 */
export type ActionStatus = Extract<EvaluationStatus, 'ERROR' | 'CAUTION'>;

/** 項目が示す評価: 「現在」（短期）または「期間の評価」（長期）。 */
export type ActionScope = 'current' | 'period';

export interface RecommendedActionItem {
  readonly viewpointId: ViewpointCard['viewpointId'];
  readonly name: string;
  readonly status: ActionStatus;
  readonly scope: ActionScope;
  readonly recommendedAction: string;
  /** 対象の設備名（悪い設備。設備が複数のときだけ）。ないときは null。 */
  readonly equipmentName: string | null;
  /** 古いデータで判定した「現在」の項目か（項目に、タグ「古いデータ」を添える）。「期間の評価」の項目は false。 */
  readonly isStale: boolean;
}

export interface RecommendedActionsModel {
  /** 項目（異常 → 注意。同じ状態の中は表示順）。 */
  readonly items: readonly RecommendedActionItem[];
  /** 判定できていない観点の名前（表示順。全観点が対象）。「期間の評価」・「現在」の両方が不明（「現在」がない・評価前を含む）。 */
  readonly unknownNames: readonly string[];
}

/** 項目になる評価の候補（状態が不明・正常のものも含む）。 */
interface Candidate {
  readonly scope: ActionScope;
  readonly status: EvaluationStatus;
  readonly recommendedAction: string;
  readonly worstEquipmentName: string | null | undefined;
  /** 古いデータで判定した「現在」か（「期間の評価」は false）。 */
  readonly isStale: boolean;
}

/** 悪さの順位（大きいほど悪い）。項目になるのは、異常・注意だけ。 */
const ACTION_SEVERITY: Readonly<Record<ActionStatus, number>> = { CAUTION: 1, ERROR: 2 };

function isActionStatus(status: EvaluationStatus): status is ActionStatus {
  return status === 'ERROR' || status === 'CAUTION';
}

/** 観点の評価の候補。「現在」を先に置く（同じ悪さなら、先に置いた「現在」を選ぶため）。「現在」がなければ、「期間の評価」だけ。 */
function candidatesOf(card: ViewpointCard): readonly Candidate[] {
  const period: Candidate = {
    scope: 'period',
    status: card.statuses.long,
    recommendedAction: card.recommendedAction,
    worstEquipmentName: card.worstEquipmentName,
    isStale: false,
  };
  if (card.current === null) {
    return [period];
  }
  return [
    {
      scope: 'current',
      status: card.current.status,
      recommendedAction: card.current.recommendedAction,
      worstEquipmentName: card.current.worstEquipmentName,
      isStale: card.current.basisStale === true,
    },
    period,
  ];
}

/** 異常・注意の候補のうち、最も悪いもの（同じ悪さは、先の候補）。なければ undefined。 */
function pickWorstCandidate(
  candidates: readonly Candidate[],
): (Candidate & { readonly status: ActionStatus }) | undefined {
  let worst: (Candidate & { readonly status: ActionStatus }) | undefined;
  for (const candidate of candidates) {
    const { status } = candidate;
    if (
      isActionStatus(status) &&
      (worst === undefined || ACTION_SEVERITY[status] > ACTION_SEVERITY[worst.status])
    ) {
      worst = { ...candidate, status };
    }
  }
  return worst;
}

/** 設備名。ない（null・項目がない・空）ときは null。 */
function equipmentNameOf(name: string | null | undefined): string | null {
  return name === undefined || name === null || name === '' ? null : name;
}

/**
 * 推奨アクションの項目と、判定できていない観点の名前を求める。`cards` は、ダッシュボードの全カード（順不同でよい）。
 * カードがない観点は、項目にも、不明にも数えない。
 */
export function buildRecommendedActions(cards: readonly ViewpointCard[]): RecommendedActionsModel {
  const items: RecommendedActionItem[] = [];
  const unknownNames: string[] = [];
  for (const viewpointId of VIEWPOINT_IDS) {
    const card = cards.find((item) => item.viewpointId === viewpointId);
    if (card === undefined) {
      continue;
    }
    const candidates = candidatesOf(card);
    const worst = pickWorstCandidate(candidates);
    if (worst !== undefined) {
      items.push({
        viewpointId,
        name: card.name,
        status: worst.status,
        scope: worst.scope,
        recommendedAction: worst.recommendedAction,
        equipmentName: equipmentNameOf(worst.worstEquipmentName),
        isStale: worst.isStale,
      });
    } else if (candidates.every((candidate) => candidate.status === 'UNKNOWN')) {
      // 「現在」がない（評価前を含む）観点は、「期間の評価」だけが不明であれば、判定できていない
      unknownNames.push(card.name);
    }
  }
  // 異常 → 注意。同じ状態の中は、表示順（観点の表示順に積んだ順を保つ。Array#sort は安定）
  const sorted = items.toSorted(
    (left, right) => ACTION_SEVERITY[right.status] - ACTION_SEVERITY[left.status],
  );
  return { items: sorted, unknownNames };
}
