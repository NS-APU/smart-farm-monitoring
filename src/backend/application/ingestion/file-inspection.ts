/**
 * 取り込み用ファイルの検査（SC-11 の、ファイルの確認。保存はしない）。
 * 取り込みと同じ形式の定義・変換（toObservations）で読み、読めない理由と、欠損・不正の項目の警告を返す。
 */

import { findItemDefinition } from '@smart-farm/shared/constants/items';
import { AppError } from '@smart-farm/shared/errors';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { SourceFileInspection } from '@smart-farm/shared/schemas/ingestion';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import { isRejectedQuality } from '../../domain/observation-quality.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import { FormatError, type FormatProfileRegistry } from '../ports/format-profile.ts';
import type { AppSettings } from '../settings.ts';
import type { IngestionSettings } from './ingestion-settings.ts';
import { toObservations } from './observation-mapper.ts';

export interface FileInspectorDeps {
  readonly ingestionSettings: Pick<IngestionSettings, 'listSources'>;
  readonly profiles: FormatProfileRegistry;
  readonly clock: ClockPort;
  readonly settings: Pick<AppSettings['ingestion'], 'lateAfterMinutes' | 'futureToleranceMinutes'>;
  /** ステータスコードの定義（削除済みを含む）を読む。 */
  readonly loadStatusCodes: () => Promise<ReadonlyMap<string, StatusCodeDefinition>>;
}

export type FileInspector = (
  sourceId: string,
  equipmentId: EquipmentId,
  content: string,
) => Promise<SourceFileInspection>;

export function createFileInspector(deps: FileInspectorDeps): FileInspector {
  const { ingestionSettings, profiles, clock, settings, loadStatusCodes } = deps;

  return async (sourceId, equipmentId, content) => {
    const source = (await ingestionSettings.listSources()).find(
      (candidate) => candidate.sourceId === sourceId,
    );
    const profile = source === undefined ? undefined : profiles.get(source.profileId);
    if (profile === undefined) {
      throw new AppError('INTERNAL_ERROR', '取り込みの設定に誤りがあります。');
    }
    const base = {
      formatLabel: profile.versionLabel,
      size: Buffer.byteLength(content, 'utf8'),
      itemCount: 0,
      warnings: [] as string[],
    };
    const unreadable = (problem: string): SourceFileInspection => ({
      ...base,
      ok: false,
      problems: [problem],
    });
    if (content.trim() === '') {
      return unreadable('ファイルが空です');
    }
    let parsed;
    try {
      parsed = profile.parse(content);
    } catch (error) {
      if (error instanceof FormatError) {
        return unreadable(
          `ファイルの形式が、取り込みの仕様（${profile.versionLabel}）と異なります`,
        );
      }
      throw error;
    }
    const observedAtMs =
      parsed.record === undefined ? Number.NaN : Date.parse(parsed.record.observedAt);
    if (Number.isNaN(observedAtMs)) {
      return unreadable('計測日時が読み取れません');
    }
    const { observations } = toObservations(
      profile,
      'inspection',
      content,
      equipmentId,
      await loadStatusCodes(),
      clock.now(),
      settings,
    );
    const warnings = observations.flatMap((observation) => {
      const label = findItemDefinition(observation.itemKey)?.label ?? observation.itemKey;
      if (observation.quality === 'MISSING') {
        return [`${label}: 値がないため、取り込みでは「欠損」として扱われます`];
      }
      return isRejectedQuality(observation.quality)
        ? [
            `${label}: 値が範囲外・数値でない・未登録のコード値などのため、取り込みでは「不正」として扱われます`,
          ]
        : [];
    });
    return {
      ...base,
      ok: true,
      observedAt: new Date(observedAtMs).toISOString(),
      itemCount: observations.length,
      problems: [],
      warnings,
    };
  };
}
