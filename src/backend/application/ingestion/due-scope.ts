/**
 * 設備ごとの取得間隔の判定（ADR-0016 の D-11）。取得間隔が来た設備を、取り込みの対象にする（副作用なし）。
 */

import { effectiveIntervalMinutes, type Equipment } from '@smart-farm/shared/schemas/equipment';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import { isAutoIngestionTarget } from './auto-target.ts';

/**
 * 設備ごとの取得間隔の判定で、間隔の少し前に起動されても、間隔が来たものとして扱う余裕（ミリ秒）。
 * ジョブ（JB-01）は、1 分ごとに起動するが、起動の時刻は、少しずれる。余裕がないと、1 分の間隔の設備が、2 分に 1 回になる。
 */
export const DUE_TOLERANCE_MS = 5000;

/** 設備の取得間隔（最終の開始から）が来ているか。記録のない設備は、来ている（D-11）。 */
export function isIntervalDue(
  equipment: Pick<Equipment, 'equipmentType' | 'intervalMinutes'>,
  startedAt: Date | undefined,
  nowMs: number,
): boolean {
  if (startedAt === undefined) {
    return true;
  }
  const intervalMinutes = effectiveIntervalMinutes(equipment) ?? 1;
  return nowMs - startedAt.getTime() + DUE_TOLERANCE_MS >= intervalMinutes * MS_PER_MINUTE;
}

/**
 * 取得間隔が来た設備の取り込み（設備ごと）。ファイルのパスを持つ設備（設備ごとに 1 ファイル。ADR-0023）のうち、
 * 取得間隔が来た設備だけ。来ていなければ、undefined（実行しない）。
 */
export function dueScopeOf(
  members: readonly Equipment[],
  states: ReadonlyMap<string, Date>,
  nowMs: number,
): { readonly dueEquipmentIds: ReadonlySet<EquipmentId> } | undefined {
  const due = members.filter(
    (member) =>
      isAutoIngestionTarget(member) && isIntervalDue(member, states.get(member.equipmentId), nowMs),
  );
  return due.length === 0
    ? undefined
    : { dueEquipmentIds: new Set(due.map((item) => item.equipmentId)) };
}
