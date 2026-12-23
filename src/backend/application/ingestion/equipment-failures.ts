/**
 * 一覧を取得できなかったファイルの、設備ごとの失敗（ADR-0026）。失敗を、ファイルのパスの持ち主（設備）に結びつけ、通知の理由の文言にする（副作用なし）。
 */

import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { EquipmentIndex } from '../../domain/ingestion/outcome-tally.ts';
import type { FileListFailure, FileSourceUnavailableError } from '../ports/file-source-port.ts';

/** 設備ごとの失敗の通知に載せる設備の数（それを超えた分は、「ほか N 件」）。 */
export const FAILED_EQUIPMENT_SHOWN = 3;

/**
 * 一覧を取得できなかったファイルの、設備ごとの失敗（設備 ID の順）。ファイルのパスの持ち主（設備）に、結びつける。
 * 持ち主がいないパスは、含めない。
 */
export function failuresByEquipment(
  failures: readonly FileListFailure[],
  equipmentIndex: EquipmentIndex,
): Map<EquipmentId, FileSourceUnavailableError> {
  const byEquipment = new Map<EquipmentId, FileSourceUnavailableError>();
  for (const failure of failures) {
    const equipmentId = equipmentIndex.equipmentByFile.get(failure.path);
    if (equipmentId !== undefined) {
      byEquipment.set(equipmentId, failure.error);
    }
  }
  return new Map([...byEquipment].sort(([left], [right]) => left.localeCompare(right)));
}

/** 設備ごとの失敗の通知の理由（設備の名前と、固定の理由。先頭の 3 件と、ほか N 件。接続先・パスを含めない）。 */
export function equipmentFailureReason(
  failures: ReadonlyMap<EquipmentId, FileSourceUnavailableError>,
  equipmentIndex: EquipmentIndex,
): string {
  const names = new Map(equipmentIndex.members.map((item) => [item.equipmentId, item.name]));
  const entries = [...failures].map(
    ([equipmentId, error]) => `${names.get(equipmentId) ?? equipmentId}: ${error.message}`,
  );
  const shown = entries.slice(0, FAILED_EQUIPMENT_SHOWN).join('／');
  const rest = entries.length - FAILED_EQUIPMENT_SHOWN;
  return rest > 0 ? `${shown} ほか ${String(rest)} 件` : shown;
}
