/**
 * 設備の対応表（取り込み元の種別と同じ種別の設備のうち、削除されていないもの）の読み出し。
 */

import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import type { EquipmentIndex } from '../../domain/ingestion/outcome-tally.ts';
import type { Repositories } from '../ports/repositories.ts';

/** 設備の対応表（取り込み元の種別と同じ種別の設備のみ）。 */
export async function loadEquipmentIndex(
  equipmentRepository: Pick<Repositories['equipment'], 'list'>,
  source: IngestionSource,
): Promise<EquipmentIndex> {
  // 取り込み元の種別（ROBOT・SENSOR）は、対応する設備の種別と同じ文字列
  const equipmentType: Equipment['equipmentType'] = source.kind;
  const facilityOf = new Map<EquipmentId, string>();
  const equipmentByFile = new Map<string, EquipmentId>();
  const members: Equipment[] = [];
  // 設備 ID の順に見る（パスの共有が、過去のデータに残っていても、持ち主が決まるように。登録では、重複を許さない）
  const list = [...(await equipmentRepository.list({ includeDeleted: true }))].sort((left, right) =>
    left.equipmentId.localeCompare(right.equipmentId),
  );
  for (const equipment of list) {
    // 削除済みの設備は、取得の対象にしない（ファイルのパスで設備を決めるため、削除した設備のファイルは、読まない）
    if (equipment.equipmentType !== equipmentType || equipment.isDeleted) {
      continue;
    }
    members.push(equipment);
    // 通知と同じく、閲覧範囲のハウスは、親のハウス（なければ設備自身）
    facilityOf.set(equipment.equipmentId, equipment.facilityId ?? equipment.equipmentId);
    if (equipment.sourceFilePath !== undefined && !equipmentByFile.has(equipment.sourceFilePath)) {
      equipmentByFile.set(equipment.sourceFilePath, equipment.equipmentId);
    }
  }
  return { members, facilityOf, equipmentByFile };
}
