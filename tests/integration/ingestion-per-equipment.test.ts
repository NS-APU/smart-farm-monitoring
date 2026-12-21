/**
 * 設備ごとの取得間隔での取り込み（ADR-0016 の D-11）の結合テスト。
 * 取り込みのジョブ（JB-01。1 分ごとに起動）が、設備ごとに、「最終の開始から、その設備の取得間隔が過ぎたか」を判定し、
 * 間隔が来た設備のファイルだけを取り込む（HTTP は、設備ごとのファイル）。未設定の間隔は、種別ごとの既定（ロボット 1 分・センサー 5 分）。
 */

import { describe, expect, it, vi } from 'vitest';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import { createIngestionService } from '../../src/backend/application/ingestion/ingestion-service.ts';
import { createIngestionSettings } from '../../src/backend/application/ingestion/ingestion-settings.ts';
import {
  FileSourceUnavailableError,
  type FileSourcePort,
} from '../../src/backend/application/ports/file-source-port.ts';
import {
  FormatError,
  type FormatProfile,
} from '../../src/backend/application/ports/format-profile.ts';
import { NULL_LOGGER } from '../../src/backend/application/ports/logger-port.ts';
import { DEFAULT_APP_SETTINGS } from '../../src/backend/application/settings.ts';
import { createControllableClock } from '../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../src/backend/infrastructure/local/local-repositories.ts';
import {
  equipmentSet,
  FACILITY_ID,
  ROBOT_2_ID,
  ROBOT_ID,
  SENSOR_ID,
  secondHouseSet,
} from '../support/builders.ts';
import { STUB_MODIFIED_AT } from '../support/test-constants.ts';
import { TEST_NOW } from '../support/test-context.ts';

const MS = 1000;
const MINUTE = 60 * MS;

const ROBOT_1_FILE = '/robots/robot-1.json';
const ROBOT_2_FILE = '/robots/robot-2.json';
const SENSOR_1_FILE = '/sensors/sensor-1.json';

interface ListCall {
  readonly sourceId: string;
  readonly paths: readonly string[] | undefined;
}

/**
 * 取り込みサービス。ファイルソースは、一覧の問い合わせ（取り込み元・ファイルパスの指定）を記録するスタブ。
 * 設備: ロボット 1（間隔の指定なし = 既定 1 分）・ロボット 2（5 分）・センサー 1（指定なし = 既定 5 分）。
 */
async function build(
  options: {
    intervals?: boolean;
    /** ファイルの置き換え（パス → 内容の設備の識別子。`+` で区切ると、1 つのファイルに複数の設備）。省略は、既定の 3 ファイル。 */
    files?: Record<string, string>;
    /** 記録の項目の値（既定は、収穫数 2）。不正な値を試すとき。 */
    fields?: Record<string, number | string | null>;
    /** 形式が仕様と異なる（解釈できない）ファイルのパス。 */
    brokenFiles?: readonly string[];
  } = {},
) {
  const { repositories } = createLocalRepositories();
  const clock = createControllableClock(TEST_NOW);
  const listCalls: ListCall[] = [];
  /** true の間は、ファイルの一覧の取得が、接続できずに失敗する。 */
  const control = { listFails: false, listDelayMs: 0 };
  const files: Record<string, string> = options.files ?? {
    [ROBOT_1_FILE]: 'OK',
    [ROBOT_2_FILE]: 'OK',
    [SENSOR_1_FILE]: 'OK',
  };
  const fileSource: FileSourcePort = {
    testEquipment: () => Promise.resolve(),
    listFiles: async (sourceId, listOptions) => {
      listCalls.push({ sourceId, paths: listOptions?.paths });
      if (control.listDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, control.listDelayMs));
      }
      if (control.listFails) {
        throw new FileSourceUnavailableError('接続できません');
      }
      const names = listOptions?.paths ?? Object.keys(files);
      return names
        .filter((name) => name in files)
        .map((name) => ({ fileId: name, name, modifiedAt: STUB_MODIFIED_AT, sizeBytes: 1 }));
    },
    // 内容は、時刻ごとに変える（同じ内容は、取り込み済みとして、読み飛ばすため）
    readFile: (_sourceId, fileId) =>
      Promise.resolve(
        `${files[fileId] ?? ''}@${options.brokenFiles?.includes(fileId) === true ? `broken:${fileId}:` : ''}${String(clock.now().getTime())}`,
      ),
  };
  const profile: FormatProfile = {
    profileId: 'robot-json',
    version: 'test',
    status: 'PROVISIONAL',
    versionLabel: 'robot-json@test(PROVISIONAL)',
    parse: (content) => {
      const [names = '', marker = ''] = content.split('@');
      if (options.brokenFiles?.some((broken) => marker.startsWith(`broken:${broken}`))) {
        throw new FormatError('形式が仕様と異なります');
      }
      // 計測日時のないファイル（読み取れなかった記録）
      if (names === 'NO-TIMESTAMP') {
        return { record: undefined, rejectedCount: 1 };
      }
      return {
        record: {
          observedAt: '2026-10-09T01:00:00Z',
          fields: options.fields ?? { harvestCount: 2 },
        },
        rejectedCount: 0,
      };
    },
  };
  const ingestionSettings = createIngestionSettings(repositories.settings);
  const equipment: Equipment[] = [...equipmentSet(), ...secondHouseSet()].map((item) => {
    const extra: Partial<Equipment> =
      item.equipmentId === ROBOT_ID
        ? { sourceFilePath: ROBOT_1_FILE }
        : item.equipmentId === ROBOT_2_ID
          ? { sourceFilePath: ROBOT_2_FILE, intervalMinutes: 5 }
          : item.equipmentId === 'SENSOR-T1'
            ? { sourceFilePath: SENSOR_1_FILE }
            : {};
    return { ...item, ...extra };
  });
  for (const item of equipment) {
    await repositories.equipment.save(item);
  }
  const service = createIngestionService({
    repositories,
    ingestionSettings,
    fileSource,
    profiles: { get: () => profile },
    evaluation: {
      evaluateAll: vi.fn().mockResolvedValue({}),
      evaluateAffected: vi.fn().mockResolvedValue({}),
      evaluateCurrent: vi.fn().mockResolvedValue({}),
    },
    notifications: {
      notifyStatusChange: vi.fn(),
      notifyIngestionFailure: vi.fn().mockResolvedValue(null),
      clearRecoveredIngestionFailures: vi.fn().mockResolvedValue(undefined),
      notifyFederationExpired: vi.fn(),
      list: vi.fn(),
      unreadCount: vi.fn(),
      markRead: vi.fn(),
      markAllRead: vi.fn(),
      addMemo: vi.fn(),
      listMemos: vi.fn(),
      deliverPending: vi.fn(),
    },
    federation: {
      enqueue: vi.fn().mockResolvedValue(undefined),
      runPending: vi.fn(),
      enqueueAllEquipment: vi.fn(),
    },
    clock,
    ids: createSequentialIdGenerator(),
    settings: {
      ...DEFAULT_APP_SETTINGS.ingestion,
      retryBaseDelayMs: 0,
      stopNotificationEnabled: false,
    },
    logger: NULL_LOGGER,
  });
  /** 時刻を進めて、ジョブを実行し、その実行で問い合わせたファイルの一覧（取り込み元ごと）を返す。 */
  async function runAfter(milliseconds: number) {
    clock.advance(milliseconds);
    const before = listCalls.length;
    const summaries = await service.runDueSources();
    return {
      sources: summaries.map((summary) => summary.sourceId).sort(),
      calls: listCalls.slice(before),
    };
  }
  return { service, repositories, clock, listCalls, runAfter, control };
}

const pathsOf = (calls: readonly ListCall[], sourceId: string): string[] | undefined =>
  calls
    .find((call) => call.sourceId === sourceId)
    ?.paths?.slice()
    .sort();

describe('接続方式 HTTP（設備ごとのファイル）', () => {
  it('初回は、取り込みの記録がない設備を、すべて取り込む。以後は、設備ごとの間隔が来た設備のファイルだけを取り込む', async () => {
    const { runAfter } = await build();

    const first = await runAfter(0);
    const after1 = await runAfter(MINUTE);
    const after2 = await runAfter(MINUTE);
    const after5 = await runAfter(3 * MINUTE);

    // 初回: ロボット 2 台・センサー 1 台のファイルを、すべて
    expect(first.sources).toEqual(['environment-sensor', 'robot']);
    expect(pathsOf(first.calls, 'robot')).toEqual([ROBOT_1_FILE, ROBOT_2_FILE]);
    expect(pathsOf(first.calls, 'environment-sensor')).toEqual([SENSOR_1_FILE]);
    // 1 分後: ロボット 1（既定 1 分）のファイルだけ。センサー（5 分）は、取り込み元ごと、動かさない
    expect(after1.sources).toEqual(['robot']);
    expect(pathsOf(after1.calls, 'robot')).toEqual([ROBOT_1_FILE]);
    expect(after2.sources).toEqual(['robot']);
    expect(pathsOf(after2.calls, 'robot')).toEqual([ROBOT_1_FILE]);
    // 5 分後: ロボット 1（前回から 3 分以上）・ロボット 2（5 分）・センサー（5 分）が、すべて来る
    expect(after5.sources).toEqual(['environment-sensor', 'robot']);
    expect(pathsOf(after5.calls, 'robot')).toEqual([ROBOT_1_FILE, ROBOT_2_FILE]);
    expect(pathsOf(after5.calls, 'environment-sensor')).toEqual([SENSOR_1_FILE]);
  });

  it('間隔が来ていない設備のファイルは、一覧の問い合わせにも含めない。どの設備も来ていない取り込み元は、問い合わせない', async () => {
    const { runAfter } = await build();
    await runAfter(0);

    const after30s = await runAfter(30 * MS);

    expect(after30s.sources).toEqual([]);
    expect(after30s.calls).toEqual([]);
  });

  it('起動のずれを許す: 間隔の 5 秒前までに起動されても、間隔が来たものとして扱う。それより早ければ、扱わない', async () => {
    const { runAfter } = await build();
    await runAfter(0);

    const early = await runAfter(54 * MS);
    const slightlyEarly = await runAfter(2 * MS); // 前回の起動（初回）から 56 秒
    const tooEarly = await runAfter(54 * MS); // 前回の起動から 54 秒

    expect(early.sources).toEqual([]);
    expect(slightlyEarly.sources).toEqual(['robot']);
    expect(tooEarly.sources).toEqual([]);
  });

  it('取得間隔を変えると、次の判定から、反映される（設備ごとの設定 intervalMinutes）', async () => {
    const { runAfter, repositories } = await build();
    const robot = await repositories.equipment.get(ROBOT_ID);
    if (robot === undefined) {
      throw new Error('テストの前提');
    }
    await runAfter(0);
    await repositories.equipment.save({ ...robot, intervalMinutes: 30 });

    const after5 = await runAfter(5 * MINUTE);
    const after30 = await runAfter(25 * MINUTE);

    // 5 分後: ロボット 1 は、30 分に変えたため、来ていない。ロボット 2（5 分）・センサー（5 分）は、来ている
    expect(pathsOf(after5.calls, 'robot')).toEqual([ROBOT_2_FILE]);
    expect(pathsOf(after30.calls, 'robot')).toContain(ROBOT_1_FILE);
  });

  it('ファイルパスのない設備・削除済みの設備は、取り込まない（取り込みの記録も、更新しない）', async () => {
    const { runAfter, repositories } = await build();
    const robot2 = await repositories.equipment.get(ROBOT_2_ID);
    if (robot2 === undefined) {
      throw new Error('テストの前提');
    }
    await repositories.equipment.save({ ...robot2, sourceFilePath: undefined });
    const robot1 = await repositories.equipment.get(ROBOT_ID);
    if (robot1 === undefined) {
      throw new Error('テストの前提');
    }
    await repositories.equipment.save({ ...robot1, isDeleted: true });

    const first = await runAfter(0);

    // ロボットのファイルは、どちらも対象外（パスなし・削除済み）。ロボットの取り込み元は、動かさない
    expect(first.sources).toEqual(['environment-sensor']);
    const states = await repositories.ingestion.listEquipmentRuns();
    expect([...states.keys()]).toEqual(['SENSOR-T1']);
  });

  it('接続できなかった場合も、開始の日時を更新する（間隔が来るまで、再試行しない）', async () => {
    const { runAfter, control, repositories } = await build();
    control.listFails = true;

    const failed = await runAfter(0);
    const retryTooSoon = await runAfter(30 * MS);
    control.listFails = false;
    const retry = await runAfter(30 * MS);

    expect(failed.sources).toEqual(['environment-sensor', 'robot']);
    expect((await repositories.ingestion.listEquipmentRuns()).size).toBe(3);
    expect(retryTooSoon.sources).toEqual([]);
    expect(retry.sources).toEqual(['robot']);
  });

  it('即時取得（runSource）は、間隔に関係なく、その取り込み元のすべての設備を取り込み、開始の日時を更新する。そのあとの、定期の実行は、間隔が来るまで、動かない', async () => {
    const { service, runAfter, listCalls, repositories } = await build({});

    await service.runSource('robot');
    const states = await repositories.ingestion.listEquipmentRuns();
    const immediately = await runAfter(0);

    // 手動: ファイルパスの指定なし（すべての設備のファイル）
    expect(listCalls[0]).toEqual({ sourceId: 'robot', paths: undefined });
    expect([...states.keys()].sort()).toEqual(['ROBOT-T1', 'ROBOT-T2']);
    // 定期: ロボットは、いま取り込んだため、来ていない。センサーは、まだ取り込んでいないため、動く
    expect(immediately.sources).toEqual(['environment-sensor']);
  });

  it('自動取り込みを無効にした設備は、動かさず、その設備の記録も、更新しない', async () => {
    const { runAfter, repositories } = await build();
    for (const item of await repositories.equipment.list()) {
      if (item.equipmentType === 'SENSOR') {
        await repositories.equipment.save({ ...item, autoIngestEnabled: false });
      }
    }

    const first = await runAfter(0);

    expect(first.sources).toEqual(['robot']);
    expect([...(await repositories.ingestion.listEquipmentRuns()).keys()].sort()).toEqual([
      'ROBOT-T1',
      'ROBOT-T2',
    ]);
  });
});

describe('取り込みログは、設備ごと。空振りは残さず、設備ごとの最終の実行を持つ（ADR-0016 の D-48）', () => {
  const logsOf = async (repositories: Awaited<ReturnType<typeof build>>['repositories']) =>
    (await repositories.ingestion.listLogs({}, { limit: 50 })).items;

  it('新しいデータがあった設備ごとに、ログを 1 件ずつ残す（設備・取り込み元・件数・結果・ハウス）', async () => {
    const { runAfter, repositories } = await build();

    await runAfter(0);

    const logs = (await logsOf(repositories)).sort((left, right) =>
      String(left.equipmentId).localeCompare(String(right.equipmentId)),
    );
    expect(logs.map((log) => [log.equipmentId, log.sourceId, log.result, log.recordCount])).toEqual(
      [
        ['ROBOT-T1', 'robot', 'SUCCESS', 1],
        ['ROBOT-T2', 'robot', 'SUCCESS', 1],
        ['SENSOR-T1', 'environment-sensor', 'SUCCESS', 1],
      ],
    );
    expect(logs[0]).toMatchObject({
      filesProcessed: 1,
      rejectedCount: 0,
      facilities: [{ result: 'SUCCESS', recordCount: 1 }],
    });
  });

  it('空振り（新しいデータがない成功）は、ログに残さない。設備ごとの最終の実行（開始・終了・結果）は、更新し、最後にデータが取れた日時は、そのまま', async () => {
    const { runAfter, repositories } = await build();
    await runAfter(0);
    const firstLogs = (await logsOf(repositories)).length;

    // 1 分後: ロボット 1（既定 1 分）が動く。ファイルの内容は変わったが、観測値（同じ計測日時・同じ値）は同じ
    await runAfter(MINUTE);

    expect(await logsOf(repositories)).toHaveLength(firstLogs);
    const state = (await repositories.ingestion.listEquipmentRuns()).get('ROBOT-T1');
    expect(state?.startedAt.toISOString()).toBe(
      new Date(TEST_NOW.getTime() + MINUTE).toISOString(),
    );
    expect(state?.result).toBe('SUCCESS');
    expect(state?.lastDataAt?.toISOString()).toBe(TEST_NOW.toISOString());
  });

  it('接続できない失敗は、設備に結びつかないため、取り込み元ごとに 1 件（設備の指定なし）。設備ごとの最終の実行は、失敗にする', async () => {
    const { runAfter, control, repositories } = await build();
    control.listFails = true;

    await runAfter(0);

    const logs = await logsOf(repositories);
    expect(logs.map((log) => [log.sourceId, log.equipmentId, log.result]).sort()).toEqual([
      ['environment-sensor', undefined, 'FAILURE'],
      ['robot', undefined, 'FAILURE'],
    ]);
    const states = await repositories.ingestion.listEquipmentRuns();
    expect([...states.values()].map((state) => state.result)).toEqual([
      'FAILURE',
      'FAILURE',
      'FAILURE',
    ]);
    expect(states.get('ROBOT-T1')?.lastSucceededAt).toBeNull();
  });

  it('設備のファイルが形式違いなら、その設備のログ（失敗）を残す。ほかの設備は、成功のログ', async () => {
    const { runAfter, repositories } = await build({
      brokenFiles: [ROBOT_2_FILE],
    });

    await runAfter(0);

    const logs = await logsOf(repositories);
    const robot2 = logs.find((log) => log.equipmentId === ROBOT_2_ID);
    expect(robot2).toMatchObject({ result: 'FAILURE', sourceId: 'robot', recordCount: 0 });
    expect(robot2?.errorMessage).toContain('1件のファイル');
    expect(logs.find((log) => log.equipmentId === ROBOT_ID)?.result).toBe('SUCCESS');
    expect((await repositories.ingestion.listEquipmentRuns()).get('ROBOT-T2')?.result).toBe(
      'FAILURE',
    );
    expect((await repositories.ingestion.listEquipmentRuns()).get('ROBOT-T1')?.result).toBe(
      'SUCCESS',
    );
  });

  it('設備のファイルが、読み取れなかった記録（計測日時がない）のときは、棄却として、そのファイルの設備のログ（失敗）に数える。取り込み元単位のログは、残さない', async () => {
    const { runAfter, repositories } = await build({
      files: { [ROBOT_1_FILE]: 'NO-TIMESTAMP' },
    });

    await runAfter(0);

    const robotLogs = (await logsOf(repositories)).filter((log) => log.sourceId === 'robot');
    expect(robotLogs).toHaveLength(1);
    expect(robotLogs[0]).toMatchObject({
      equipmentId: ROBOT_ID,
      result: 'FAILURE',
      recordCount: 0,
      rejectedCount: 1,
    });
  });

  it('取り込めなかった不正な値は、その設備のログに数える。同じ不正な値が続いても（新しく保存した観測値がない）、ログを増やさない', async () => {
    const { runAfter, repositories } = await build({
      files: { [ROBOT_1_FILE]: 'OK' },
      // 収穫数に小数（整数の項目）は、不正
      fields: { harvestCount: 1.5 },
    });

    await runAfter(0);
    const first = await logsOf(repositories);
    await runAfter(MINUTE);
    const second = await logsOf(repositories);

    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      equipmentId: ROBOT_ID,
      recordCount: 0,
      rejectedCount: 1,
      result: 'FAILURE',
    });
    expect(second).toHaveLength(1);
  });
});

describe('設備を指定した即時取得（runSource の equipmentId）', () => {
  const logsOf = async (repositories: Awaited<ReturnType<typeof build>>['repositories']) =>
    (await repositories.ingestion.listLogs({}, { limit: 50 })).items;

  it('指定した設備のファイルだけを取り込む: 一覧の問い合わせはその設備のファイルだけ。ほかの設備は、取り込まず、取り込みの記録・ログも作らない', async () => {
    const { service, listCalls, repositories } = await build();

    const summary = await service.runSource('robot', { equipmentId: ROBOT_ID });

    expect(summary).toMatchObject({ sourceId: 'robot', result: 'SUCCESS', filesProcessed: 1 });
    expect(listCalls).toEqual([{ sourceId: 'robot', paths: [ROBOT_1_FILE] }]);
    expect([...(await repositories.ingestion.listEquipmentRuns()).keys()]).toEqual([ROBOT_ID]);
    expect((await logsOf(repositories)).map((log) => log.equipmentId)).toEqual([ROBOT_ID]);
  });

  it('指定した設備の取得間隔が来ていなくても、取り込む。その設備の開始の日時を更新するため、定期の実行は、間隔が来るまで、その設備を動かさない', async () => {
    const { service, runAfter, repositories } = await build();
    await runAfter(0);

    await service.runSource('robot', { equipmentId: ROBOT_2_ID });

    const state = (await repositories.ingestion.listEquipmentRuns()).get(ROBOT_2_ID);
    expect(state?.startedAt.toISOString()).toBe(TEST_NOW.toISOString());
    const next = await runAfter(MINUTE);
    expect(pathsOf(next.calls, 'robot')).toEqual([ROBOT_1_FILE]);
  });

  it('指定がなければ、これまでどおり、取り込み元の、すべての設備のファイルを取り込む（ファイルのパスの指定なし）', async () => {
    const { service, listCalls, repositories } = await build();

    await service.runSource('robot', {});

    expect(listCalls).toEqual([{ sourceId: 'robot', paths: undefined }]);
    expect([...(await repositories.ingestion.listEquipmentRuns()).keys()].sort()).toEqual([
      ROBOT_ID,
      ROBOT_2_ID,
    ]);
  });

  it('設備が見つからない（存在しない・削除済み）ときは、NOT_FOUND。取り込まない', async () => {
    const { service, listCalls, repositories } = await build();
    const robot = await repositories.equipment.get(ROBOT_2_ID);
    if (robot === undefined) {
      throw new Error('設備がありません');
    }
    await repositories.equipment.save({ ...robot, isDeleted: true });

    await expect(service.runSource('robot', { equipmentId: 'NO-SUCH' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.runSource('robot', { equipmentId: ROBOT_2_ID })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(listCalls).toEqual([]);
  });

  it('その取り込み元の種別の設備でない（センサー・ハウス）ときは、検証エラー（項目 equipmentId）。取り込まない', async () => {
    const { service, listCalls } = await build();

    for (const equipmentId of [SENSOR_ID, FACILITY_ID]) {
      await expect(service.runSource('robot', { equipmentId })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        fields: [{ name: 'equipmentId' }],
      });
    }
    expect(listCalls).toEqual([]);
  });

  it('ファイルのパスがない設備は、検証エラー（項目 equipmentId。「ファイルのパスが設定されていません」）。取り込まない', async () => {
    const { service, listCalls, repositories } = await build();
    const robot = await repositories.equipment.get(ROBOT_2_ID);
    if (robot === undefined) {
      throw new Error('設備がありません');
    }
    const withoutPath: Equipment = { ...robot };
    delete withoutPath.sourceFilePath;
    await repositories.equipment.save(withoutPath);

    await expect(service.runSource('robot', { equipmentId: ROBOT_2_ID })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: [{ name: 'equipmentId', message: 'ファイルのパスが設定されていません。' }],
    });
    expect(listCalls).toEqual([]);
  });

  it('二重実行: 設備を指定しても、同じ取り込み元の実行は、同時に 1 つだけ（もう一方は CONFLICT）。実行が終われば、また実行できる', async () => {
    const { service, control } = await build();
    control.listDelayMs = 20;

    const results = await Promise.allSettled([
      service.runSource('robot', { equipmentId: ROBOT_ID }),
      service.runSource('robot', { equipmentId: ROBOT_2_ID }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toMatchObject({ code: 'CONFLICT' });
    control.listDelayMs = 0;
    await expect(service.runSource('robot', { equipmentId: ROBOT_ID })).resolves.toMatchObject({
      sourceId: 'robot',
    });
  });

  describe('取り込めなかった記録の理由の種類を、取り込みログのエラー内容に、種類ごとの件数で残す（値は含めない）', () => {
    it('計測日時が読めない記録は、「計測日時が読めない」', async () => {
      const { runAfter, repositories } = await build({ files: { [ROBOT_1_FILE]: 'NO-TIMESTAMP' } });

      await runAfter(0);

      const log = (await logsOf(repositories)).find((item) => item.sourceId === 'robot');
      expect(log?.errorMessage).toBe('取り込めなかった記録: 計測日時が読めない 1件');
    });

    it('不正な値は「値が不正」。値そのものは含めない', async () => {
      const { runAfter, repositories } = await build({
        files: { [ROBOT_1_FILE]: 'OK' },
        fields: { harvestCount: 1.5 },
      });

      await runAfter(0);

      const log = (await logsOf(repositories)).find((item) => item.sourceId === 'robot');
      expect(log?.errorMessage).toBe('取り込めなかった記録: 値が不正 1件');
      expect(log?.errorMessage).not.toContain('1.5');
    });

    it('値がない（null）項目は「値がない」', async () => {
      const { runAfter, repositories } = await build({
        files: { [ROBOT_1_FILE]: 'OK' },
        fields: { harvestCount: null },
      });

      await runAfter(0);

      const log = (await logsOf(repositories)).find((item) => item.sourceId === 'robot');
      expect(log?.errorMessage).toBe('取り込めなかった記録: 値がない 1件');
    });

    it('項目の定義にない項目は「定義にない項目」。項目名も含めない', async () => {
      const { runAfter, repositories } = await build({
        files: { [ROBOT_1_FILE]: 'OK' },
        fields: { harvestCount: 2, notDefinedItem: 1 },
      });

      await runAfter(0);

      const log = (await logsOf(repositories)).find((item) => item.sourceId === 'robot');
      expect(log?.errorMessage).toBe('取り込めなかった記録: 定義にない項目 1件');
      expect(log?.result).toBe('PARTIAL');
    });
  });
});
