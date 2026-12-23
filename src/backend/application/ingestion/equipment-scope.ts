/**
 * 設備を指定した取り込みの対象の検査（設備ごとの即時取得）。
 */

import { AppError, validationError } from '@smart-farm/shared/errors';
import { toEquipmentId, type EquipmentId } from '@smart-farm/shared/schemas/common';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import type { Repositories } from '../ports/repositories.ts';

/** 設備を指定した実行の対象を検査し、取り込む設備の集合にする。 */
export async function singleEquipmentScope(
  equipmentRepository: Pick<Repositories['equipment'], 'get'>,
  source: IngestionSource,
  equipmentId: string,
): Promise<ReadonlySet<EquipmentId>> {
  const equipment = await equipmentRepository.get(toEquipmentId(equipmentId));
  if (equipment === undefined || equipment.isDeleted) {
    throw new AppError('NOT_FOUND', '設備が見つかりません。');
  }
  if (equipment.equipmentType !== source.kind) {
    throw validationError([
      { name: 'equipmentId', message: 'この取り込み元の設備ではありません。' },
    ]);
  }
  if (equipment.sourceFilePath === undefined) {
    throw validationError([
      { name: 'equipmentId', message: 'ファイルのパスが設定されていません。' },
    ]);
  }
  return new Set([equipment.equipmentId]);
}
