/**
 * 評価の単位（決定。ADR-0017 の D-19。FR-5.3）。
 * - ロボット／センサー: その設備の観測値のみで評価する（ロボットはロボットの観点、センサーは環境適応性）
 * - ハウス: ロボットの観点・環境適応性は、配下の設備の最も悪い結果（`domain/evaluation/worst-result.ts`）。
 *   運用面の観点（データ活用度合い・満足度）は、ハウスと配下のロボット・センサーの観測値で評価する（ここで求める範囲）
 */

import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import {
  isAutoIngestEnabled,
  staleThresholdMinutesOf,
  type Equipment,
} from '@smart-farm/shared/schemas/equipment';
import { byCreation } from '../../domain/equipment-order.ts';
import type { CoverageEquipment, ExpectedStreams } from '../../domain/evaluation/measures.ts';

export interface EvaluationScope {
  readonly equipment: Equipment;
  readonly equipmentIds: readonly EquipmentId[];
  readonly expectedStreams: ExpectedStreams;
}

/** ハウスの配下の設備（削除されていないロボット・センサー）。登録順（作成日時順。同じなら ID の昇順）。ハウス以外は、空。 */
export function memberEquipmentOf(
  equipment: Equipment,
  allEquipment: readonly Equipment[],
): Equipment[] {
  return equipment.equipmentType !== 'FACILITY'
    ? []
    : allEquipment
        .filter(
          (candidate) => !candidate.isDeleted && candidate.facilityId === equipment.equipmentId,
        )
        .sort(byCreation);
}

export function resolveEvaluationScope(
  equipment: Equipment,
  allEquipment: readonly Equipment[],
): EvaluationScope {
  if (equipment.equipmentType === 'FACILITY') {
    const children = memberEquipmentOf(equipment, allEquipment);
    return {
      equipment,
      equipmentIds: [equipment.equipmentId, ...children.map((child) => child.equipmentId)],
      expectedStreams: {
        robot: children.some((child) => child.equipmentType === 'ROBOT'),
        sensor: children.some((child) => child.equipmentType === 'SENSOR'),
      },
    };
  }
  return {
    equipment,
    equipmentIds: [equipment.equipmentId],
    expectedStreams: {
      robot: equipment.equipmentType === 'ROBOT',
      sensor: equipment.equipmentType === 'SENSOR',
    },
  };
}

/**
 * データ活用度合い（データ連携率）を数える設備と、スロットの長さ。評価の範囲（`resolveEvaluationScope`）のロボット・環境センサーを 1 台ずつ並べ、
 * スロットは、その設備の「データが古い」の基準（取得間隔 × 倍数、最低 3 分。`staleThresholdMinutesOf`）にする。
 * ハウスは、配下の設備（削除されていないもの）が対象。ハウス自身は基準を持たないので含めない。
 * 自動取り込みを無効にした設備（手動入力だけの設備）は、「データが古い」の判定と同じく、対象にしない（設備を直接選んだ場合も、空になる）。
 */
export function coverageEquipmentOf(
  equipment: Equipment,
  allEquipment: readonly Equipment[],
  staleAfterIntervals: number,
): CoverageEquipment[] {
  const targets =
    equipment.equipmentType === 'FACILITY'
      ? memberEquipmentOf(equipment, allEquipment)
      : [equipment];
  return targets.flatMap((target) => {
    const slotMinutes = staleThresholdMinutesOf(target, staleAfterIntervals);
    if (
      slotMinutes === undefined ||
      target.equipmentType === 'FACILITY' ||
      !isAutoIngestEnabled(target)
    ) {
      return [];
    }
    return [
      {
        equipmentId: target.equipmentId,
        stream: target.equipmentType === 'ROBOT' ? ('robot' as const) : ('sensor' as const),
        slotMinutes,
        registeredAt: new Date(target.createdAt),
      },
    ];
  });
}

/**
 * 手動入力のスロットを数え始める下限。評価の範囲（`resolveEvaluationScope`）の設備（ハウスは、ハウス自身と配下の設備）のうち、最も早い登録日時。
 * 自動取り込みを無効にした設備も含める（手動入力は、設備によらず入力できるため）。
 */
export function coverageManualSinceOf(
  equipment: Equipment,
  allEquipment: readonly Equipment[],
): Date {
  const times = [equipment, ...memberEquipmentOf(equipment, allEquipment)].map((item) =>
    new Date(item.createdAt).getTime(),
  );
  return new Date(Math.min(...times));
}
