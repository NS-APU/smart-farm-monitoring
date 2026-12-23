/**
 * パース結果から観測値への変換（取り込みの 1 ファイル分。副作用なし）。
 * 品質の判定の基準（遅れ・未来の許容）は、引数で受け取る。
 */

import { findItemDefinition } from '@smart-farm/shared/constants/items';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import { classifyValue, isRejectedQuality } from '../../domain/observation-quality.ts';
import {
  countRejection,
  type RejectionCounts,
  type RejectionKind,
} from '../../domain/ingestion/outcome-tally.ts';
import type { FormatProfile } from '../ports/format-profile.ts';
import type { AppSettings } from '../settings.ts';

type StatusCodeMap = ReadonlyMap<string, StatusCodeDefinition>;

/** パース結果を、観測値に変換する（副作用なし）。`rules` は、品質判定の基準（settings の 2 つの値）。 */
export function toObservations(
  profile: FormatProfile,
  fileId: string,
  content: string,
  equipmentId: EquipmentId | undefined,
  statusCodes: StatusCodeMap,
  receivedAt: Date,
  rules: Pick<AppSettings['ingestion'], 'lateAfterMinutes' | 'futureToleranceMinutes'>,
): {
  observations: Observation[];
  rejectedCount: number;
  unlinkedRejected: number;
  itemRejected: Map<EquipmentId, number>;
  missingFields: readonly string[];
  unlinkedReasons: RejectionCounts;
  unknownItemCount: number;
} {
  const parsed = profile.parse(content);
  const missingFields = parsed.missingFields ?? [];
  const unlinkedReasons = new Map<RejectionKind, number>();
  countRejection(unlinkedReasons, 'UNREADABLE_TIMESTAMP', parsed.rejectedCount);
  let unknownItemCount = 0;
  const observations: Observation[] = [];
  let rejectedCount = parsed.rejectedCount;
  let unlinkedRejected = parsed.rejectedCount;
  const itemRejected = new Map<EquipmentId, number>();
  const { record } = parsed;
  if (record !== undefined) {
    const observedAtMs = Date.parse(record.observedAt);
    if (equipmentId === undefined || Number.isNaN(observedAtMs)) {
      rejectedCount += 1;
      unlinkedRejected += 1;
      countRejection(
        unlinkedReasons,
        equipmentId === undefined ? 'UNLINKED' : 'UNREADABLE_TIMESTAMP',
      );
      return {
        observations,
        rejectedCount,
        unlinkedRejected,
        itemRejected,
        missingFields,
        unlinkedReasons,
        unknownItemCount,
      };
    }
    const observedAt = new Date(observedAtMs);
    for (const [itemKey, rawValue] of Object.entries(record.fields)) {
      const item = findItemDefinition(itemKey);
      if (item === undefined) {
        rejectedCount += 1;
        itemRejected.set(equipmentId, (itemRejected.get(equipmentId) ?? 0) + 1);
        unknownItemCount += 1;
        continue;
      }
      const verdict = classifyValue(itemKey, rawValue, {
        observedAt,
        receivedAt,
        lateAfterMinutes: rules.lateAfterMinutes,
        futureToleranceMinutes: rules.futureToleranceMinutes,
        statusCodes,
      });
      if (isRejectedQuality(verdict.quality)) {
        rejectedCount += 1;
      }
      const keepsRawValue = typeof rawValue === 'number' || typeof rawValue === 'string';
      observations.push({
        equipmentId,
        category: item.category,
        itemKey,
        observedAt: observedAt.toISOString(),
        value: verdict.quality !== 'MISSING' && keepsRawValue ? rawValue : null,
        source: 'AUTO_IMPORT',
        quality: verdict.quality,
        receivedAt: receivedAt.toISOString(),
        sourceFileId: fileId,
        formatProfileVersion: profile.versionLabel,
        isDeleted: false,
      });
    }
  }
  return {
    observations,
    rejectedCount,
    unlinkedRejected,
    itemRejected,
    missingFields,
    unlinkedReasons,
    unknownItemCount,
  };
}
