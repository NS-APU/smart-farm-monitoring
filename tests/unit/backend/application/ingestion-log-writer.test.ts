/**
 * 取り込みログの書き出し（createIngestionLogWriter）の単体テスト。
 * ログの形（設備ごと・取り込み元単位・持ち越し・設備ごとの失敗）と、設備ごとの最終の実行の記録を確認する。
 */

import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { IngestionLog, IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import type {
  EquipmentIndex,
  Tally,
} from '../../../../src/backend/domain/ingestion/outcome-tally.ts';
import { createIngestionLogWriter } from '../../../../src/backend/application/ingestion/ingestion-log-writer.ts';
import { FileSourceUnavailableError } from '../../../../src/backend/application/ports/file-source-port.ts';
import type { FormatProfile } from '../../../../src/backend/application/ports/format-profile.ts';
import type { EquipmentRunRecord } from '../../../../src/backend/application/ports/repositories.ts';

const STARTED_AT = new Date('2026-01-01T12:00:00.000Z');
const FINISHED_AT = new Date('2026-01-01T12:00:05.000Z');
const SOURCE: IngestionSource = { sourceId: 'robot', kind: 'ROBOT', profileId: 'robot-json' };
const PROFILE: FormatProfile = {
  profileId: 'robot-json',
  version: '1.0.0',
  status: 'PROVISIONAL',
  versionLabel: 'robot-json@1.0.0(PROVISIONAL)',
  parse: () => ({ record: undefined, rejectedCount: 0 }),
};
const E1 = toEquipmentId('E-1');
const E2 = toEquipmentId('E-2');
const FACILITY = toEquipmentId('F-1');

function tallyOf(overrides: Partial<Tally> = {}): Tally {
  return {
    filesProcessed: 0,
    recordCount: 0,
    rejectedCount: 0,
    failedFiles: 0,
    missingFields: new Set(),
    rejectionReasons: new Map(),
    ...overrides,
  };
}

const INDEX: EquipmentIndex = {
  members: [],
  facilityOf: new Map([[E1, FACILITY]]),
  equipmentByFile: new Map(),
};

function setup() {
  const logs: IngestionLog[] = [];
  const runs: EquipmentRunRecord[][] = [];
  let sequence = 0;
  const addLog = vi.fn((log: IngestionLog) => {
    logs.push(log);
    return Promise.resolve();
  });
  const recordEquipmentRuns = vi.fn((records: readonly EquipmentRunRecord[]) => {
    runs.push([...records]);
    return Promise.resolve();
  });
  const writer = createIngestionLogWriter({
    repositories: { ingestion: { addLog, recordEquipmentRuns } } as never,
    clock: { now: () => FINISHED_AT, sleep: () => Promise.resolve() },
    ids: {
      next: () => {
        sequence += 1;
        return `log-${String(sequence)}`;
      },
    },
  });
  return { writer, logs, runs };
}

function memberOf(id: typeof E1): Equipment {
  return {
    equipmentId: id,
    equipmentType: 'ROBOT',
    name: id,
    isDeleted: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('createIngestionLogWriter: writeLog', () => {
  it('識別子・開始と終了の日時・版を付けて 1 件書く。設備・エラー内容・ハウスがなければ、項目ごと省く', async () => {
    const { writer, logs } = setup();
    await writer.writeLog(SOURCE, PROFILE, STARTED_AT, {
      result: 'SUCCESS',
      filesProcessed: 1,
      recordCount: 3,
      rejectedCount: 0,
      attempts: 2,
      facilities: [],
    });
    expect(logs).toEqual([
      {
        logId: 'log-1',
        sourceId: 'robot',
        startedAt: STARTED_AT.toISOString(),
        finishedAt: FINISHED_AT.toISOString(),
        result: 'SUCCESS',
        filesProcessed: 1,
        recordCount: 3,
        rejectedCount: 0,
        attempts: 2,
        formatProfileVersion: PROFILE.versionLabel,
      },
    ]);
  });

  it('設備・エラー内容・ハウスごとの結果があれば、そのまま残す', async () => {
    const { writer, logs } = setup();
    await writer.writeLog(SOURCE, PROFILE, STARTED_AT, {
      equipmentId: E1,
      result: 'FAILURE',
      filesProcessed: 0,
      recordCount: 0,
      rejectedCount: 0,
      attempts: 1,
      errorMessage: '理由',
      facilities: [{ facilityId: FACILITY, result: 'FAILURE', recordCount: 0 }],
    });
    expect(logs[0]).toMatchObject({
      equipmentId: E1,
      errorMessage: '理由',
      facilities: [{ facilityId: FACILITY, result: 'FAILURE', recordCount: 0 }],
    });
  });
});

describe('createIngestionLogWriter: writeCarryOverLog', () => {
  it('取り込み元単位の一部成功として、持ち越したことを残す。版は、取り込みの定義があるときだけ付ける', async () => {
    const { writer, logs } = setup();
    await writer.writeCarryOverLog(SOURCE, STARTED_AT, PROFILE);
    await writer.writeCarryOverLog(SOURCE, STARTED_AT);
    expect(logs[0]).toMatchObject({
      result: 'PARTIAL',
      filesProcessed: 0,
      attempts: 1,
      errorMessage: '時間の予算の都合で、次回へ持ち越しました',
      formatProfileVersion: PROFILE.versionLabel,
    });
    expect(logs[0]).not.toHaveProperty('equipmentId');
    expect(logs[1]).not.toHaveProperty('formatProfileVersion');
  });
});

describe('createIngestionLogWriter: writeRunLogs', () => {
  it('新しいデータがあった設備・取り込めなかった設備ごとに 1 件。空振りの設備は残さない', async () => {
    const { writer, logs } = setup();
    await writer.writeRunLogs(
      SOURCE,
      PROFILE,
      STARTED_AT,
      1,
      {
        perEquipment: new Map([
          [E1, tallyOf({ filesProcessed: 1, recordCount: 4 })],
          [E2, tallyOf({ filesProcessed: 1 })],
        ]),
        unlinked: tallyOf(),
        unlinkedFacilities: [],
      },
      INDEX,
    );
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      equipmentId: E1,
      result: 'SUCCESS',
      recordCount: 4,
      facilities: [{ facilityId: FACILITY, result: 'SUCCESS', recordCount: 4 }],
    });
  });

  it('失敗したファイルがある設備は、失敗のハウスの結果にする。ハウスが分からない設備は、ハウスの項目を持たない', async () => {
    const { writer, logs } = setup();
    await writer.writeRunLogs(
      SOURCE,
      PROFILE,
      STARTED_AT,
      3,
      {
        perEquipment: new Map([
          [E1, tallyOf({ filesProcessed: 1, failedFiles: 1 })],
          [E2, tallyOf({ filesProcessed: 1, recordCount: 3, rejectedCount: 2 })],
        ]),
        unlinked: tallyOf(),
        unlinkedFacilities: [],
      },
      INDEX,
    );
    expect(logs[0]).toMatchObject({
      equipmentId: E1,
      result: 'FAILURE',
      attempts: 3,
      facilities: [{ facilityId: FACILITY, result: 'FAILURE', recordCount: 0 }],
    });
    expect(logs[1]).toMatchObject({ equipmentId: E2, result: 'PARTIAL', rejectedCount: 2 });
    expect(logs[1]).not.toHaveProperty('facilities');
  });

  it('設備に結びつかない結果は、取り込み元単位で 1 件（失敗したファイルがあれば失敗、なければ一部成功）。なければ書かない', async () => {
    const { writer, logs } = setup();
    const unlinkedFacilities = [
      { facilityId: FACILITY, result: 'FAILURE' as const, recordCount: 0 },
    ];
    const run = (unlinked: Tally) =>
      writer.writeRunLogs(
        SOURCE,
        PROFILE,
        STARTED_AT,
        1,
        { perEquipment: new Map(), unlinked, unlinkedFacilities },
        INDEX,
      );
    await run(tallyOf({ filesProcessed: 1 }));
    expect(logs).toHaveLength(0);
    await run(tallyOf({ filesProcessed: 1, rejectedCount: 1 }));
    await run(tallyOf({ filesProcessed: 1, failedFiles: 1 }));
    expect(logs.map((log) => log.result)).toEqual(['PARTIAL', 'FAILURE']);
    expect(logs[0]).not.toHaveProperty('equipmentId');
    expect(logs[0]).toMatchObject({ recordCount: 0, facilities: unlinkedFacilities });
  });
});

describe('createIngestionLogWriter: recordEquipmentRuns', () => {
  it('設備ごとに、結果と、新しいデータの有無を、1 回の書き込みで記録する', async () => {
    const { writer, runs } = setup();
    await writer.recordEquipmentRuns(
      [memberOf(E1), memberOf(E2)],
      STARTED_AT,
      new Map([[E1, tallyOf({ filesProcessed: 1, recordCount: 2, rejectedCount: 1 })]]),
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual([
      {
        equipmentId: E1,
        startedAt: STARTED_AT,
        finishedAt: FINISHED_AT,
        result: 'PARTIAL',
        dataIngested: true,
      },
      {
        equipmentId: E2,
        startedAt: STARTED_AT,
        finishedAt: FINISHED_AT,
        result: 'SUCCESS',
        dataIngested: false,
      },
    ]);
  });

  it('集計がない（実行そのものの失敗）・一覧を取得できなかった設備は、失敗にする', async () => {
    const { writer, runs } = setup();
    await writer.recordEquipmentRuns([memberOf(E1)], STARTED_AT, undefined);
    await writer.recordEquipmentRuns(
      [memberOf(E1), memberOf(E2)],
      STARTED_AT,
      new Map([[E1, tallyOf({ filesProcessed: 1, recordCount: 5 })]]),
      new Set([E1]),
    );
    expect(runs[0]?.[0]).toMatchObject({ result: 'FAILURE', dataIngested: false });
    expect(runs[1]?.map((run) => [run.result, run.dataIngested])).toEqual([
      ['FAILURE', false],
      ['SUCCESS', false],
    ]);
  });
});

describe('createIngestionLogWriter: writeEquipmentFailureLogs', () => {
  it('設備ごとに、失敗のログを 1 件ずつ。理由は、エラーの文言。ハウスが分かれば、ハウスの結果も付ける', async () => {
    const { writer, logs } = setup();
    await writer.writeEquipmentFailureLogs(
      SOURCE,
      PROFILE,
      STARTED_AT,
      2,
      new Map([
        [E1, new FileSourceUnavailableError('認証に失敗しました')],
        [E2, new FileSourceUnavailableError('応答がありません')],
      ]),
      INDEX,
    );
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({
      equipmentId: E1,
      result: 'FAILURE',
      attempts: 2,
      errorMessage: '認証に失敗しました',
      filesProcessed: 0,
      facilities: [{ facilityId: FACILITY, result: 'FAILURE', recordCount: 0 }],
    });
    expect(logs[1]).toMatchObject({ equipmentId: E2, errorMessage: '応答がありません' });
    expect(logs[1]).not.toHaveProperty('facilities');
  });
});
