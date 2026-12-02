/**
 * ハウスの結果: 配下の設備（ロボット・環境センサー）の結果のうち、最も悪いもの（D-19。FR-5.3、evaluation.md 1 章）。純粋関数。
 * 観点・視点（短期・長期）・期間ごとに、配下の設備の結果から、「不明」を除いた最も悪い判定を採る（悪い順は 異常 → 注意 → 正常。
 * 同じ悪さの設備が複数あるときは、登録順で先頭）。すべて「不明」なら「不明」で、「不明」の理由は、データ不足が 1 つでもあれば、データ不足
 * （なければ、待てば解消する）。メトリクス・推奨アクションは、採った設備の結果から採る（「不明」の結果が、表示用の値を持つときも、同じ）。
 * どの設備が悪いかを、診断メッセージの先頭に示し、同じ規則で、設備名の項目（`worstEquipmentName`。#606）にも持たせる
 * （設備が複数のときだけ。1 つだけなら、その設備の結果と同じにする。設備名の項目は null）。
 */

import {
  STATUS_SEVERITY,
  type Horizon,
  type PeriodDays,
} from '@smart-farm/shared/constants/status';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { EvaluationResult } from '@smart-farm/shared/schemas/evaluation';

/** 配下の設備 1 つの、名称と、保存済みの評価結果。 */
export interface MemberResults {
  readonly equipmentName: string;
  readonly results: readonly EvaluationResult[];
}

export interface AggregateWorstInput {
  /** 結果を保存するハウス。 */
  readonly equipmentId: EquipmentId;
  /** 配下の設備（登録順）。 */
  readonly members: readonly MemberResults[];
  readonly evaluatedAt: Date;
}

interface Candidate {
  readonly equipmentName: string;
  readonly result: EvaluationResult;
}

/** 診断メッセージの先頭に付ける、悪い設備の示し方。 */
function withEquipmentName(equipmentName: string, message: string): string {
  return `（${equipmentName}）${message}`;
}

function groupKey(viewpointId: ViewpointId, horizon: Horizon, periodDays: PeriodDays | null) {
  return `${viewpointId}|${horizon}|${String(periodDays)}`;
}

function pickWorst(candidates: readonly Candidate[]): Candidate | undefined {
  let worst: Candidate | undefined;
  let worstSeverity = 0;
  for (const candidate of candidates) {
    const { status } = candidate.result;
    // 「不明」は除く。同じ悪さのときは、先に現れた（登録順で先頭の）設備を残す
    if (status !== 'UNKNOWN' && STATUS_SEVERITY[status] > worstSeverity) {
      worst = candidate;
      worstSeverity = STATUS_SEVERITY[status];
    }
  }
  return worst;
}

/**
 * すべて「不明」のときに採る結果。データ不足の設備が 1 つでもあれば、その設備（理由の種類を持たない、以前に保存した「不明」も、
 * データ不足として扱う）。なければ、先頭の設備。
 * データ不足の設備のうち、古さの上限を超えた「現在」が、表示用に、本日の最新の値（取得時刻 `basisObservedAt`）を持つ設備があれば、
 * 取得時刻が最も新しい設備（同じ時刻は、登録順で先頭）。なければ、先頭の設備（#619 の論点 7。値のある設備の値を、ハウスの「現在」に示すため）。
 */
function pickUnknown(candidates: readonly Candidate[]): Candidate | undefined {
  const dataShortage = candidates.filter(
    ({ result }) => result.unknownReason !== 'BELOW_MIN_COUNT',
  );
  if (dataShortage.length === 0) {
    return candidates[0];
  }
  let chosen = dataShortage[0];
  let newestObservedMs = Number.NEGATIVE_INFINITY;
  for (const candidate of dataShortage) {
    const observedAt = candidate.result.basisObservedAt;
    const observedMs =
      observedAt === null || observedAt === undefined ? Number.NaN : Date.parse(observedAt);
    if (observedMs > newestObservedMs) {
      chosen = candidate;
      newestObservedMs = observedMs;
    }
  }
  return chosen;
}

/** 配下の設備の結果から、ハウスの結果（観点・視点・期間ごと）を求める。設備に結果がない観点は、含めない。 */
export function aggregateWorstResults(input: AggregateWorstInput): EvaluationResult[] {
  const groups = new Map<string, Candidate[]>();
  for (const member of input.members) {
    for (const result of member.results) {
      const key = groupKey(result.viewpointId, result.horizon, result.periodDays);
      const candidate = { equipmentName: member.equipmentName, result };
      const group = groups.get(key);
      if (group === undefined) {
        groups.set(key, [candidate]);
      } else {
        group.push(candidate);
      }
    }
  }

  const aggregated: EvaluationResult[] = [];
  for (const candidates of groups.values()) {
    const worst = pickWorst(candidates);
    // すべて「不明」なら、データ不足の設備の結果、なければ先頭の設備の結果（「不明」の理由）。悪い設備がないため、設備名は付けない
    const chosen = worst ?? pickUnknown(candidates);
    if (chosen === undefined) {
      continue;
    }
    const showName = worst !== undefined && candidates.length > 1;
    aggregated.push({
      ...chosen.result,
      equipmentId: input.equipmentId,
      diagnosticMessage: showName
        ? withEquipmentName(chosen.equipmentName, chosen.result.diagnosticMessage)
        : chosen.result.diagnosticMessage,
      // 画面（推奨アクションの帯）が「対象: 設備名」を示すための、独立した項目。診断メッセージの先頭の（設備名）と、同じ規則
      worstEquipmentName: showName ? chosen.equipmentName : null,
      evaluatedAt: input.evaluatedAt.toISOString(),
    });
  }
  return aggregated;
}
