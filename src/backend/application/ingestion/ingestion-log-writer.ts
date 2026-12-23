/**
 * 取り込みログの書き出しと、設備ごとの最終の実行の記録（ADR-0016 の D-48）。
 * 取り込みの流れ（ingestion-service.ts）から、ログの形の組み立てと書き込みを分けたもの。
 */

import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type {
  FacilityIngestion,
  IngestionLog,
  IngestionSource,
} from '@smart-farm/shared/schemas/ingestion';
import {
  decideResult,
  tallyErrorMessage,
  type attributeOutcomes,
  type EquipmentIndex,
  type Tally,
} from '../../domain/ingestion/outcome-tally.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { FileSourceUnavailableError } from '../ports/file-source-port.ts';
import type { FormatProfile } from '../ports/format-profile.ts';
import type { IdGeneratorPort } from '../ports/id-generator-port.ts';
import type { Repositories } from '../ports/repositories.ts';

/** 時間の予算（期限）に達して、処理できなかった取り込み元・ファイルを、次回へ持ち越したときの、取り込みログの文言。 */
const CARRY_OVER_MESSAGE = '時間の予算の都合で、次回へ持ち越しました';

/** 取り込みの結果のログ 1 件の内容（ログの識別子・日時・取り込みの版は、書き出し側で付ける）。 */
export interface RunLogOutcome {
  readonly result: IngestionLog['result'];
  readonly filesProcessed: number;
  readonly recordCount: number;
  readonly rejectedCount: number;
  readonly attempts: number;
  readonly errorMessage?: string;
  readonly facilities?: readonly FacilityIngestion[];
  /** ログの設備（設備ごとのログ）。なければ、取り込み元単位のログ。 */
  readonly equipmentId?: EquipmentId;
}

export interface IngestionLogWriterDeps {
  readonly repositories: Pick<Repositories, 'ingestion'>;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
}

export interface IngestionLogWriter {
  writeLog: (
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    outcome: RunLogOutcome,
  ) => Promise<void>;
  writeCarryOverLog: (
    source: IngestionSource,
    startedAt: Date,
    profile?: FormatProfile,
  ) => Promise<void>;
  writeRunLogs: (
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    attempts: number,
    attribution: ReturnType<typeof attributeOutcomes>,
    equipmentIndex: EquipmentIndex,
  ) => Promise<void>;
  recordEquipmentRuns: (
    members: readonly Equipment[],
    startedAt: Date,
    perEquipment: ReadonlyMap<EquipmentId, Tally> | undefined,
    failedEquipmentIds?: ReadonlySet<EquipmentId>,
  ) => Promise<void>;
  writeEquipmentFailureLogs: (
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    attempts: number,
    failures: ReadonlyMap<EquipmentId, FileSourceUnavailableError>,
    equipmentIndex: EquipmentIndex,
  ) => Promise<void>;
}

export function createIngestionLogWriter(deps: IngestionLogWriterDeps): IngestionLogWriter {
  const { repositories, clock, ids } = deps;

  /** 取り込みの結果のログを書く（1回の実行につき1件）。 */
  async function writeLog(
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    outcome: RunLogOutcome,
  ): Promise<void> {
    await repositories.ingestion.addLog({
      logId: ids.next(),
      sourceId: source.sourceId,
      ...(outcome.equipmentId === undefined ? {} : { equipmentId: outcome.equipmentId }),
      startedAt: startedAt.toISOString(),
      finishedAt: clock.now().toISOString(),
      result: outcome.result,
      filesProcessed: outcome.filesProcessed,
      recordCount: outcome.recordCount,
      rejectedCount: outcome.rejectedCount,
      attempts: outcome.attempts,
      formatProfileVersion: profile.versionLabel,
      ...omitUndefined({ errorMessage: outcome.errorMessage }),
      ...(outcome.facilities !== undefined && outcome.facilities.length > 0
        ? { facilities: [...outcome.facilities] }
        : {}),
    });
  }

  /** 時間の予算（期限）に達して、処理できなかった分を、次回へ持ち越したことを、取り込みログ（取り込み元単位）に残す。 */
  async function writeCarryOverLog(
    source: IngestionSource,
    startedAt: Date,
    profile?: FormatProfile,
  ): Promise<void> {
    await repositories.ingestion.addLog({
      logId: ids.next(),
      sourceId: source.sourceId,
      startedAt: startedAt.toISOString(),
      finishedAt: clock.now().toISOString(),
      result: 'PARTIAL',
      filesProcessed: 0,
      recordCount: 0,
      rejectedCount: 0,
      attempts: 1,
      ...(profile === undefined ? {} : { formatProfileVersion: profile.versionLabel }),
      errorMessage: CARRY_OVER_MESSAGE,
    });
  }

  /**
   * 取り込みのログを書く（ADR-0016 の D-48）。新しいデータがあった設備・取り込めなかった設備ごとに、1 件ずつ。
   * 設備に結びつかない結果（取り込めなかった記録・ファイル）は、取り込み元単位で、1 件。空振り（新しいデータがない成功）は、残さない。
   */
  async function writeRunLogs(
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    attempts: number,
    attribution: ReturnType<typeof attributeOutcomes>,
    equipmentIndex: EquipmentIndex,
  ): Promise<void> {
    for (const [equipmentId, tally] of attribution.perEquipment) {
      if (tally.recordCount === 0 && tally.rejectedCount === 0 && tally.failedFiles === 0) {
        continue;
      }
      const facilityId = equipmentIndex.facilityOf.get(equipmentId);
      await writeLog(source, profile, startedAt, {
        equipmentId,
        result: decideResult(tally),
        filesProcessed: tally.filesProcessed,
        recordCount: tally.recordCount,
        rejectedCount: tally.rejectedCount,
        attempts,
        ...omitUndefined({ errorMessage: tallyErrorMessage(tally) }),
        ...(facilityId === undefined
          ? {}
          : {
              facilities: [
                {
                  facilityId,
                  result: tally.failedFiles > 0 ? 'FAILURE' : 'SUCCESS',
                  recordCount: tally.recordCount,
                },
              ],
            }),
      });
    }
    const { unlinked } = attribution;
    if (unlinked.rejectedCount > 0 || unlinked.failedFiles > 0) {
      await writeLog(source, profile, startedAt, {
        // 取り込めなかったファイルがあれば、失敗。取り込めなかった記録だけなら、一部成功
        result: unlinked.failedFiles > 0 ? 'FAILURE' : 'PARTIAL',
        filesProcessed: unlinked.filesProcessed,
        recordCount: 0,
        rejectedCount: unlinked.rejectedCount,
        attempts,
        ...omitUndefined({ errorMessage: tallyErrorMessage(unlinked) }),
        facilities: attribution.unlinkedFacilities,
      });
    }
  }

  /**
   * 設備ごとの最終の実行を記録する（1 回の実行につき、設備ごとに 1 回の書き込み）。`perEquipment` がなければ、失敗。
   * 設備が 1 つもない取り込み元は、取り込み元ごとの開始日時を、実行の開始のときに記録している。
   */
  async function recordEquipmentRuns(
    members: readonly Equipment[],
    startedAt: Date,
    perEquipment: ReadonlyMap<EquipmentId, Tally> | undefined,
    /** 接続・認証などで、ファイルの一覧を取得できなかった設備。最終の実行は、失敗にする。 */
    failedEquipmentIds: ReadonlySet<EquipmentId> = new Set(),
  ): Promise<void> {
    const finishedAt = clock.now();
    await repositories.ingestion.recordEquipmentRuns(
      members.map((member) => {
        const tally = perEquipment?.get(member.equipmentId);
        const failed = perEquipment === undefined || failedEquipmentIds.has(member.equipmentId);
        return {
          equipmentId: member.equipmentId,
          startedAt,
          finishedAt,
          result: failed ? 'FAILURE' : tally === undefined ? 'SUCCESS' : decideResult(tally),
          dataIngested: !failed && tally !== undefined && tally.recordCount > 0,
        };
      }),
    );
  }

  /**
   * 設備ごとの失敗のログを書く（設備ごとのログ。ADR-0016 の D-48）。理由は、固定の文言（接続先・パス・認証情報を含まない）。
   * 設備の接続の失敗は、同じ取り込み元の、ほかの設備の取り込みを止めない。
   */
  async function writeEquipmentFailureLogs(
    source: IngestionSource,
    profile: FormatProfile,
    startedAt: Date,
    attempts: number,
    failures: ReadonlyMap<EquipmentId, FileSourceUnavailableError>,
    equipmentIndex: EquipmentIndex,
  ): Promise<void> {
    for (const [equipmentId, error] of failures) {
      const facilityId = equipmentIndex.facilityOf.get(equipmentId);
      await writeLog(source, profile, startedAt, {
        equipmentId,
        result: 'FAILURE',
        filesProcessed: 0,
        recordCount: 0,
        rejectedCount: 0,
        attempts,
        errorMessage: error.message,
        ...(facilityId === undefined
          ? {}
          : { facilities: [{ facilityId, result: 'FAILURE', recordCount: 0 }] }),
      });
    }
  }

  return {
    writeLog,
    writeCarryOverLog,
    writeRunLogs,
    recordEquipmentRuns,
    writeEquipmentFailureLogs,
  };
}
