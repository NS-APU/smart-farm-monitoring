/**
 * 保存済みの評価結果から、観点ごとの結果を選ぶ規則（ダッシュボード・観点の詳細で共通）。
 * 短期は期間を持たず（periodDays が null）、長期は選択した期間の結果を使う。
 */

import type { Horizon, PeriodDays, UnknownReason } from '@smart-farm/shared/constants/status';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { EvaluationResult } from '@smart-farm/shared/schemas/evaluation';
import type { ViewpointDefinition } from '../../domain/evaluation/definition.ts';

export function findResult(
  results: readonly EvaluationResult[],
  viewpointId: ViewpointId,
  horizon: Horizon,
  periodDays: PeriodDays | null,
): EvaluationResult | undefined {
  return results.find(
    (result) =>
      result.viewpointId === viewpointId &&
      result.horizon === horizon &&
      result.periodDays === periodDays,
  );
}

/** 観点の短期・長期（選択した期間）の最新の結果。短期を持たない観点の短期は undefined。 */
export function findHorizonResults(
  results: readonly EvaluationResult[],
  definition: Pick<ViewpointDefinition, 'id' | 'hasShortHorizon'>,
  periodDays: PeriodDays,
): {
  readonly shortResult: EvaluationResult | undefined;
  readonly longResult: EvaluationResult | undefined;
} {
  return {
    shortResult: definition.hasShortHorizon
      ? findResult(results, definition.id, 'SHORT', null)
      : undefined,
    longResult: findResult(results, definition.id, 'LONG', periodDays),
  };
}

/** 画面に示す結果。短期を選び、かつ短期の結果がある場合だけ短期、それ以外は長期。 */
export function selectDisplayedResult<Long extends EvaluationResult | undefined>(
  horizon: Horizon,
  shortResult: EvaluationResult | undefined,
  longResult: Long,
): { readonly display: EvaluationResult | Long; readonly horizonUsed: Horizon } {
  const useShort = horizon === 'SHORT' && shortResult !== undefined;
  return useShort
    ? { display: shortResult, horizonUsed: 'SHORT' }
    : { display: longResult, horizonUsed: 'LONG' };
}

/**
 * 結果の「不明」の理由と、「現在」の基準の時刻（API の応答に付ける）。「不明」以外の理由は null。
 * 「不明」で、理由がない結果（以前に保存した結果）は、データ不足として返す（ADR-0028 の D-1）。
 */
export function unknownReasonFields(
  result: Pick<EvaluationResult, 'status' | 'unknownReason' | 'basisObservedAt'>,
): {
  readonly unknownReason: UnknownReason | null;
  readonly basisObservedAt: string | null;
} {
  return {
    unknownReason: result.status === 'UNKNOWN' ? (result.unknownReason ?? 'DATA_SHORTAGE') : null,
    basisObservedAt: result.basisObservedAt ?? null,
  };
}

/** 結果が、古いデータで判定したか（API の応答に付ける）。項目がない結果（以前に保存した結果）は、古くないものとして false。 */
export function basisStaleOf(result: Pick<EvaluationResult, 'basisStale'>): boolean {
  return result.basisStale === true;
}

/** 結果が持つ、悪い設備の名前（API の応答に付ける）。項目がない結果（以前に保存した結果）は null。 */
export function worstEquipmentNameOf(
  result: Pick<EvaluationResult, 'worstEquipmentName'>,
): string | null {
  return result.worstEquipmentName ?? null;
}
