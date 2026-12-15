/**
 * 自動取り込みの対象の判定（ADR-0016 の D-12。設備ごとの有効・無効は ADR-0031）。設備は、次のすべてを満たすとき、自動取り込みの対象。
 * - ロボット・センサーで、自動取り込みが有効（設備ごとの設定。省略は、有効）
 * - 取得先がある: 設備ごとのファイルパス（`sourceFilePath`。ファイルサーバーは HTTP。ADR-0023）を持つ
 * 対象でない設備（手動のみの運用）は、「古い」「未取得」の警告を出さず、最終の手動入力を示す。
 */

import { isAutoIngestEnabled, type Equipment } from '@smart-farm/shared/schemas/equipment';

export function isAutoIngestionTarget(
  equipment: Pick<Equipment, 'equipmentType' | 'sourceFilePath' | 'autoIngestEnabled'>,
): boolean {
  return (
    equipment.equipmentType !== 'FACILITY' &&
    isAutoIngestEnabled(equipment) &&
    equipment.sourceFilePath !== undefined
  );
}
