/**
 * 取り込みの信頼性（レビュー V-017〜V-020・V-042・V-044・V-046・V-052・V-057・V-058）の結合テスト。
 * 失敗の通知、データ供給の停止の検知、構造の変更・日時の解釈、外部通信のタイムアウト、想定外の例外、ファイルの大きさの上限。
 */

import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId, toUserId, type EquipmentId } from '@smart-farm/shared/schemas/common';
import { createIngestionService } from '../../src/backend/application/ingestion/ingestion-service.ts';
import { createIngestionSettings } from '../../src/backend/application/ingestion/ingestion-settings.ts';
import { NULL_LOGGER } from '../../src/backend/application/ports/logger-port.ts';
import { DEFAULT_APP_SETTINGS } from '../../src/backend/application/settings.ts';
import { createControllableClock } from '../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../src/backend/infrastructure/local/local-repositories.ts';
import { createDefaultFormatProfileRegistry } from '../../src/backend/infrastructure/format-profiles/declarative-profile.ts';
import {
  equipmentSet,
  FACILITY_ID,
  observation,
  ROBOT_2_ID,
  ROBOT_ID,
  SENSOR_ID,
  secondHouseSet,
} from '../support/builders.ts';
import { withHttpFiles, type HttpTestContext } from '../support/http-test-files.ts';
import { TEST_NOW, TEST_USER, type TestContext } from '../support/test-context.ts';
import { STUB_MODIFIED_AT } from '../support/test-constants.ts';

type FileSource = Parameters<typeof createIngestionService>[0]['fileSource'];

const ROBOT_FILE = JSON.stringify({ timestamp: '2026-10-09T01:00:00Z', harvestCount: 12 });

function metaOf(name: string, sizeBytes = 1) {
  return { fileId: name, name, modifiedAt: STUB_MODIFIED_AT, sizeBytes };
}

/** ポートをスタブにした取り込みサービス（外部通信・想定外の例外の検証用）。 */
async function build(
  fileSource: FileSource,
  options: {
    settings?: Partial<typeof DEFAULT_APP_SETTINGS.ingestion>;
    saveManyFails?: boolean;
    /** 連携キューへの投入が、1 回目だけ失敗する。 */
    enqueueFailsOnce?: boolean;
    /** 取り込み済みの記録が、1 回目だけ失敗する。 */
    recordFileFailsOnce?: boolean;
  } = {},
) {
  const { repositories } = createLocalRepositories();
  // 設備は、ファイルのパスで決める（スタブの一覧のファイル名が、設備のファイルのパス）。ロボット 1 台に 'robot.json'、もう 1 台に 'ok.json'
  for (const equipment of equipmentSet()) {
    await repositories.equipment.save(
      equipment.equipmentId === ROBOT_ID
        ? { ...equipment, sourceFilePath: 'robot.json' }
        : equipment,
    );
  }
  const robot = equipmentSet().find((equipment) => equipment.equipmentId === ROBOT_ID);
  if (robot !== undefined) {
    await repositories.equipment.save({
      ...robot,
      equipmentId: toEquipmentId('ROBOT-OK'),
      externalId: 'ROBOT-SAMPLE-OK',
      sourceFilePath: 'ok.json',
    });
  }
  if (options.saveManyFails === true) {
    repositories.observations.saveMany = () => Promise.reject(new TypeError('保存に失敗'));
  }
  if (options.recordFileFailsOnce === true) {
    const original = repositories.ingestion.recordFile.bind(repositories.ingestion);
    let failed = false;
    repositories.ingestion.recordFile = (record) => {
      if (!failed) {
        failed = true;
        return Promise.reject(new TypeError('記録に失敗'));
      }
      return original(record);
    };
  }
  const enqueue = vi.fn().mockResolvedValue(undefined);
  if (options.enqueueFailsOnce === true) {
    enqueue.mockRejectedValueOnce(new TypeError('投入に失敗'));
  }
  const evaluateAffected = vi.fn().mockResolvedValue({});
  const notifyIngestionFailure = vi.fn().mockResolvedValue(null);
  const logs: { message: string; fields: unknown }[] = [];
  const logger = {
    ...NULL_LOGGER,
    error: (message: string, fields?: unknown) => logs.push({ message, fields }),
  };
  const clock = createControllableClock(TEST_NOW);
  const service = createIngestionService({
    repositories,
    ingestionSettings: createIngestionSettings(repositories.settings),
    fileSource,
    profiles: createDefaultFormatProfileRegistry(),
    evaluation: {
      evaluateAll: vi.fn().mockResolvedValue({}),
      evaluateAffected,
      evaluateCurrent: vi.fn().mockResolvedValue({}),
    },
    notifications: {
      notifyStatusChange: vi.fn(),
      notifyIngestionFailure,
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
      enqueue,
      runPending: vi.fn(),
      enqueueAllEquipment: vi.fn(),
    },
    clock,
    ids: createSequentialIdGenerator(),
    settings: { ...DEFAULT_APP_SETTINGS.ingestion, retryBaseDelayMs: 0, ...options.settings },
    logger,
  });
  return { service, repositories, notifyIngestionFailure, logs, clock, enqueue, evaluateAffected };
}

function stubSource(overrides: Partial<FileSource> = {}): FileSource {
  return {
    testEquipment: () => Promise.resolve(),
    listFiles: () => Promise.resolve([metaOf('robot.json')]),
    readFile: () => Promise.resolve(ROBOT_FILE),
    ...overrides,
  };
}

const NEVER = new Promise<never>(() => undefined);

/** 設備の一式を登録し、HTTP のテスト用ファイルサーバーに接続した組み立て。 */
async function setup(env: Record<string, string> = {}): Promise<HttpTestContext> {
  return withHttpFiles({ env });
}

async function notificationsOf(context: TestContext) {
  return (
    await context.container.notificationService.list(toUserId(TEST_USER.userId), { limit: 50 })
  ).items;
}

async function stoppedNotificationsOf(context: TestContext) {
  return (await notificationsOf(context)).filter((item) => item.message.includes('データ取得停止'));
}

describe('取り込み失敗の通知（V-017。FR-7.4）', () => {
  it('形式が仕様と異なるファイルだけの取り込み（失敗）でも、取り込み失敗を通知する', async () => {
    const context = await setup({ INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED: 'true' });
    await context.files.placeFixture('robot', 'robot/robot-sample-003-broken.json');

    const summary = await context.container.ingestionService.runSource('robot');

    expect(summary.result).toBe('FAILURE');
    const notifications = await notificationsOf(context);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ kind: 'INGESTION_FAILURE', sourceId: 'robot' });
    expect(notifications[0]?.message).toContain('形式が仕様と異なる');
  });

  it('既定（設定なし）でも、ファイル単位の失敗（形式違い）を、取り込み失敗として通知する（ADR-0019 の D-37）', async () => {
    const context = await setup();
    await context.files.placeFixture('robot', 'robot/robot-sample-003-broken.json');

    await context.container.ingestionService.runSource('robot');

    const notifications = await notificationsOf(context);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ kind: 'INGESTION_FAILURE', sourceId: 'robot' });
  });

  it('設定（INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED=false）で、ファイル単位の失敗の通知を、オフにできる', async () => {
    const context = await setup({ INGESTION_FILE_FAILURE_NOTIFICATION_ENABLED: 'false' });
    await context.files.placeFixture('robot', 'robot/robot-sample-003-broken.json');

    await context.container.ingestionService.runSource('robot');

    expect(await notificationsOf(context)).toEqual([]);
  });

  it('ファイルを読めなかった場合も、取り込み失敗を通知する（内部情報を含めない）', async () => {
    const { service, notifyIngestionFailure } = await build(
      stubSource({ readFile: () => Promise.reject(new Error('/secret/path: EACCES')) }),
      { settings: { notifyFileFailures: true } },
    );

    await service.runSource('robot');

    expect(notifyIngestionFailure).toHaveBeenCalledTimes(1);
    const input = notifyIngestionFailure.mock.calls[0]?.[0] as { reason: string };
    expect(input.reason).toBe('ファイルを読めませんでした');
    expect(input.reason).not.toContain('secret');
  });

  it('一部のファイルだけ失敗した（PARTIAL の）場合も通知する。すべて成功なら通知しない', async () => {
    const files = [metaOf('ok.json'), metaOf('ng.json')];
    const partial = await build(
      stubSource({
        listFiles: () => Promise.resolve(files),
        readFile: (_sourceId, fileId) =>
          fileId === 'ng.json' ? Promise.reject(new Error('x')) : Promise.resolve(ROBOT_FILE),
      }),
      { settings: { notifyFileFailures: true } },
    );
    const success = await build(stubSource(), { settings: { notifyFileFailures: true } });

    const partialSummary = await partial.service.runSource('robot');
    const successSummary = await success.service.runSource('robot');

    expect(partialSummary.result).toBe('PARTIAL');
    expect(partial.notifyIngestionFailure).toHaveBeenCalledTimes(1);
    expect(successSummary.result).toBe('SUCCESS');
    expect(success.notifyIngestionFailure).not.toHaveBeenCalled();
  });
});

describe('データ供給の停止の検知（V-018。無音の停止）', () => {
  const INTERVAL_MINUTES = 15;
  const THRESHOLD_MINUTES = INTERVAL_MINUTES * DEFAULT_APP_SETTINGS.staleAfterIntervals;

  async function ingestOnce(context: HttpTestContext) {
    // 取得間隔は、設備ごとの設定。停止の基準は、その種別の設備の最長の取得間隔 × 倍数
    const robot = await context.container.repositories.equipment.get(ROBOT_ID);
    if (robot === undefined) {
      throw new Error('テストの前提');
    }
    await context.container.repositories.equipment.save({
      ...robot,
      intervalMinutes: INTERVAL_MINUTES,
    });
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');
    await context.container.ingestionService.runSource('robot');
  }

  it('新しいデータの取り込みが、取得間隔×基準の倍数を超えて止まったら、データ取得の停止を通知する', async () => {
    const context = await setup();
    await ingestOnce(context);

    context.clock.advance((THRESHOLD_MINUTES + 1) * 60_000);
    await context.container.ingestionService.runDueSources();

    const stopped = (await notificationsOf(context)).filter((item) =>
      item.message.includes('データ取得停止'),
    );
    expect(stopped).toHaveLength(1);
    expect(stopped[0]).toMatchObject({
      kind: 'INGESTION_FAILURE',
      sourceId: 'robot',
      // 停止した設備を持つ
      failedEquipmentIds: [ROBOT_ID],
      failedEquipmentCount: 1,
    });
    expect(stopped[0]?.message).toContain('ロボットデータ');
  });

  it('基準の期間内は通知しない。同じ停止が続く間は、時間がたっても、繰り返し通知しない（D-38）', async () => {
    const context = await setup();
    await ingestOnce(context);

    context.clock.advance((THRESHOLD_MINUTES - 1) * 60_000);
    await context.container.ingestionService.runDueSources();
    expect(
      (await notificationsOf(context)).filter((item) => item.message.includes('データ取得停止')),
    ).toHaveLength(0);

    context.clock.advance(2 * 60_000);
    await context.container.ingestionService.runDueSources();
    context.clock.advance(20 * 60_000);
    await context.container.ingestionService.runDueSources();
    context.clock.advance(61 * 60_000);
    await context.container.ingestionService.runDueSources();
    context.clock.advance(24 * 60 * 60_000);
    await context.container.ingestionService.runDueSources();
    expect(
      (await notificationsOf(context)).filter((item) => item.message.includes('データ取得停止')),
    ).toHaveLength(1);
  });

  it('新しいデータが届いて回復したあと、再び止まったら、新しい出来事として通知する', async () => {
    const context = await setup();
    await ingestOnce(context);
    context.clock.advance((THRESHOLD_MINUTES + 1) * 60_000);
    await context.container.ingestionService.runDueSources();
    expect(await stoppedNotificationsOf(context)).toHaveLength(1);

    // 新しいデータが届く（ファイルの内容が変わる）。回復を確認して、再び止まる
    await context.files.placeFile(
      'robot',
      'robot-sample-001.json',
      JSON.stringify({ timestamp: context.clock.now().toISOString(), harvestCount: 13 }),
      { modifiedAt: context.clock.now() },
    );
    context.clock.advance(INTERVAL_MINUTES * 60_000);
    await context.container.ingestionService.runDueSources();
    expect(await stoppedNotificationsOf(context)).toHaveLength(1);
    context.clock.advance((THRESHOLD_MINUTES + 1) * 60_000);
    await context.container.ingestionService.runDueSources();
    expect(await stoppedNotificationsOf(context)).toHaveLength(2);
    context.clock.advance(20 * 60_000);
    await context.container.ingestionService.runDueSources();
    expect(await stoppedNotificationsOf(context)).toHaveLength(2);
  });

  it('一度もデータを取り込んでいない取り込み元（未取得）は、通知しない', async () => {
    const context = await setup();

    context.clock.advance(7 * 24 * 60 * 60_000);
    await context.container.ingestionService.runDueSources();

    expect(await notificationsOf(context)).toEqual([]);
  });

  it('環境変数で、停止の通知を無効にできる', async () => {
    const context = await setup({ INGESTION_STOP_NOTIFICATION_ENABLED: 'false' });
    await ingestOnce(context);

    context.clock.advance((THRESHOLD_MINUTES + 1) * 60_000);
    await context.container.ingestionService.runDueSources();

    expect(await stoppedNotificationsOf(context)).toEqual([]);
  });

  it('自動取り込みを無効にした設備は、停止していても通知しない', async () => {
    const context = await setup();
    await ingestOnce(context);
    const equipment = context.container.repositories.equipment;
    for (const item of await equipment.list()) {
      if (item.equipmentType !== 'FACILITY') {
        await equipment.save({ ...item, autoIngestEnabled: false });
      }
    }

    context.clock.advance((THRESHOLD_MINUTES + 1) * 60_000);
    await context.container.ingestionService.runDueSources();

    expect(await stoppedNotificationsOf(context)).toEqual([]);
  });
});

describe('データ供給の停止の検知: 設備ごとの基準（ADR-0016 の D-12）', () => {
  const minutesAgo = (context: TestContext, minutes: number) =>
    new Date(context.clock.now().getTime() - minutes * 60_000).toISOString();

  /**
   * 設備のデータを、「分前に受け取った」ことにして保存する（自動取り込み）。HTTP では、設備ごとのファイルのパスがある設備だけが、
   * 自動取り込みの対象（停止の通知の対象）なので、既定で、パスを設定する（ファイルは置かない。置かれていないファイルは、取り込みの対象外）。
   * `hasFilePath: false` は、パスのない設備（手動のみの運用）。
   */
  async function receive(
    context: HttpTestContext,
    equipmentId: EquipmentId,
    minutes: number,
    { hasFilePath = true }: { hasFilePath?: boolean } = {},
  ): Promise<void> {
    if (hasFilePath) {
      await context.files.assignPath(equipmentId, `/stop-check/${equipmentId}.json`);
    }
    await context.container.repositories.observations.saveMany([
      observation({
        equipmentId,
        itemKey: 'harvestCount',
        value: 1,
        observedAt: minutesAgo(context, minutes),
      }),
    ]);
  }

  async function withSecondRobot(): Promise<HttpTestContext> {
    const context = await setup();
    for (const equipment of secondHouseSet()) {
      await context.container.repositories.equipment.save(equipment);
    }
    return context;
  }

  it('設備ごとの基準（その設備の取得間隔 × 3、最低 3 分）で判定する。既定のロボット 1 分は、3 分を超えたら通知する（取り込み元の最長の間隔に引きずられない）', async () => {
    const context = await setup();
    await receive(context, ROBOT_ID, 4);

    await context.container.ingestionService.runDueSources();

    const stopped = await stoppedNotificationsOf(context);
    expect(stopped).toHaveLength(1);
    expect(stopped[0]).toMatchObject({ kind: 'INGESTION_FAILURE', sourceId: 'robot' });
    expect(stopped[0]?.message).toContain('テストロボット');
  });

  it('自動取り込みの対象でない設備（HTTP で、設備ごとのファイルパスがない）は、取り込み元が有効でも、停止を通知しない（手動のみの運用）。ファイルパスがあれば、通知する', async () => {
    const context = await setup();
    await receive(context, ROBOT_ID, 10, { hasFilePath: false });

    await context.container.ingestionService.runDueSources();
    const withoutPath = await stoppedNotificationsOf(context);
    const robot = await context.container.repositories.equipment.get(ROBOT_ID);
    if (robot === undefined) {
      throw new Error('テストの前提');
    }
    await context.container.repositories.equipment.save({
      ...robot,
      sourceFilePath: '/robots/robot-1.json',
    });
    await context.container.ingestionService.runDueSources();

    expect(withoutPath).toEqual([]);
    expect(await stoppedNotificationsOf(context)).toHaveLength(1);
  });

  it('最低 3 分: 3 分までは通知しない（境界）', async () => {
    const context = await setup();
    await receive(context, ROBOT_ID, 3);

    await context.container.ingestionService.runDueSources();

    expect(await stoppedNotificationsOf(context)).toEqual([]);
  });

  it('設備の取得間隔を長くすると、その設備の基準が延びる（ロボットを 30 分にすると、89 分は通知せず、91 分は通知する）', async () => {
    const context = await setup();
    const robot = await context.container.repositories.equipment.get(ROBOT_ID);
    if (robot === undefined) {
      throw new Error('テストの前提');
    }
    await context.container.repositories.equipment.save({ ...robot, intervalMinutes: 30 });
    await receive(context, ROBOT_ID, 89);
    await context.container.ingestionService.runDueSources();
    const before = await stoppedNotificationsOf(context);
    context.clock.advance(2 * 60_000);

    await context.container.ingestionService.runDueSources();

    expect(before).toEqual([]);
    expect(await stoppedNotificationsOf(context)).toHaveLength(1);
  });

  it('同じ種別の別の設備が新しくても、止まった設備は通知する（取り込み元の最終ではなく、設備ごと）', async () => {
    const context = await withSecondRobot();
    await receive(context, ROBOT_ID, 10);
    await receive(context, ROBOT_2_ID, 1);

    await context.container.ingestionService.runDueSources();

    const stopped = await stoppedNotificationsOf(context);
    expect(stopped).toHaveLength(1);
    expect(stopped[0]?.message).toContain('テストロボット');
    expect(stopped[0]?.message).not.toContain('テストロボット2');
  });

  it('止まった設備が複数でも、取り込み元ごとに 1 件にまとめる（設備の名前を、すべて含める）', async () => {
    const context = await withSecondRobot();
    await receive(context, ROBOT_ID, 10);
    await receive(context, ROBOT_2_ID, 10);

    await context.container.ingestionService.runDueSources();

    const stopped = await stoppedNotificationsOf(context);
    expect(stopped).toHaveLength(1);
    expect(stopped[0]?.message).toContain('テストロボット');
    expect(stopped[0]?.message).toContain('テストロボット2');
  });

  it('止まった設備が 4 つ以上なら、先頭の 3 つの名前と「ほか N 件」にする', async () => {
    const context = await setup();
    for (const index of [1, 2, 3, 4]) {
      const equipmentId = toEquipmentId(`ROBOT-X${String(index)}`);
      await context.container.repositories.equipment.save({
        equipmentId,
        equipmentType: 'ROBOT',
        name: `ロボットX${String(index)}`,
        facilityId: FACILITY_ID,
        isDeleted: false,
        createdAt: '2026-10-01T00:00:00.000Z',
      });
      await receive(context, equipmentId, 10);
    }

    await context.container.ingestionService.runDueSources();

    const stopped = await stoppedNotificationsOf(context);
    expect(stopped).toHaveLength(1);
    expect(stopped[0]?.message).toContain('ロボットX1');
    expect(stopped[0]?.message).toContain('ロボットX3');
    expect(stopped[0]?.message).not.toContain('ロボットX4');
    expect(stopped[0]?.message).toContain('ほか 1 件');
  });

  it('種別が違う設備は、それぞれの取り込み元で判定する（センサー 5 分は、15 分まで通知しない）', async () => {
    const context = await setup();
    await receive(context, SENSOR_ID, 10);

    await context.container.ingestionService.runDueSources();
    const early = await stoppedNotificationsOf(context);
    context.clock.advance(6 * 60_000);
    await context.container.ingestionService.runDueSources();

    expect(early).toEqual([]);
    const stopped = await stoppedNotificationsOf(context);
    expect(stopped).toHaveLength(1);
    expect(stopped[0]).toMatchObject({ sourceId: 'environment-sensor' });
  });
});

describe('構造の変更の検出（V-019）', () => {
  it('項目名がすべて変わり、1つも読み取れないファイルは、形式違いとして失敗にする（0件の成功にしない）', async () => {
    const context = await setup();
    await context.files.placeFile(
      'robot',
      'renamed.json',
      JSON.stringify({ timestamp: '2026-10-09T01:00:00Z', harvest_total: 12, state: 'RUNNING' }),
    );

    const summary = await context.container.ingestionService.runSource('robot');

    expect(summary).toMatchObject({ result: 'FAILURE', recordCount: 0 });
    const logs = await context.container.repositories.ingestion.listLogs({}, { limit: 5 });
    expect(logs.items[0]?.errorMessage).toContain('取り込めませんでした');
  });

  it('項目名が変わった JSON も、形式違いとして失敗にする', async () => {
    const context = await setup();
    await context.files.placeFile(
      'environment-sensor',
      'renamed.json',
      JSON.stringify({ timestamp: '2026-10-09T01:00:00Z', temp: 20, humid: 50 }),
    );

    const summary = await context.container.ingestionService.runSource('environment-sensor');

    expect(summary.result).toBe('FAILURE');
  });
});

describe('計測日時の解釈（V-020）', () => {
  it('タイムゾーンのない日時は、実行環境のタイムゾーン（TZ）に関係なく、日本時間として解釈する', async () => {
    const original = process.env.TZ;
    const observedAtUnder = async (timeZone: string) => {
      process.env.TZ = timeZone;
      const context = await setup();
      await context.files.placeFile(
        'robot',
        'local-time.json',
        JSON.stringify({ timestamp: '2026-10-09T10:00:00', harvestCount: 12 }),
      );
      await context.container.ingestionService.runSource('robot');
      const saved = await context.container.repositories.observations.query(
        { equipmentIds: [ROBOT_ID], includeDeleted: true },
        { limit: 10 },
      );
      return saved.items.map((item) => item.observedAt);
    };
    try {
      const underUtc = await observedAtUnder('UTC');
      const underTokyo = await observedAtUnder('Asia/Tokyo');

      expect(underUtc).toEqual(['2026-10-09T01:00:00.000Z']);
      expect(underTokyo).toEqual(underUtc);
    } finally {
      if (original === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = original;
      }
    }
  });
});

describe('外部通信のタイムアウト（V-042）', () => {
  it('手動の取り込み実行（API の経路）は、応答しない接続先を、API の経路の上限で打ち切り、再試行せずに失敗を返す', async () => {
    const { service, repositories } = await build(stubSource({ listFiles: () => NEVER }), {
      // ジョブの経路は、再試行する設定のまま。API の経路だけ、短い上限・再試行なし
      settings: {
        ioTimeoutMs: 5_000,
        maxAttempts: 3,
        manualRun: { ioTimeoutMs: 20, maxAttempts: 1, retryBaseDelayMs: 0 },
      },
    });
    const startedAt = Date.now();

    const summary = await service.runSource('robot', { route: 'manual' });

    expect(summary).toMatchObject({ result: 'FAILURE', attempts: 1 });
    expect(Date.now() - startedAt).toBeLessThan(2_000);
    const logs = await repositories.ingestion.listLogs({}, { limit: 5 });
    expect(logs.items[0]?.errorMessage).toBe('ファイルサーバーに接続できませんでした');
  });

  it('手動の取り込み実行で、応答しない設備が複数あっても、一覧の取得は 1 回の上限で打ち切る', async () => {
    let listCalls = 0;
    const { service } = await build(
      stubSource({
        listFiles: () => {
          listCalls += 1;
          return NEVER;
        },
      }),
      {
        settings: {
          manualRun: { ioTimeoutMs: 20, maxAttempts: 1, retryBaseDelayMs: 0 },
        },
      },
    );
    const startedAt = Date.now();

    await service.runSource('robot', { route: 'manual' });

    expect(listCalls).toBe(1);
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });

  it('ファイル一覧の取得が応答しない場合も、タイムアウトして失敗として記録・通知する（再試行のあと）', async () => {
    const { service, notifyIngestionFailure, repositories } = await build(
      stubSource({ listFiles: () => NEVER }),
      { settings: { ioTimeoutMs: 20, maxAttempts: 2 } },
    );

    const summary = await service.runSource('robot');

    expect(summary).toMatchObject({ result: 'FAILURE', attempts: 2 });
    expect(notifyIngestionFailure).toHaveBeenCalledTimes(1);
    const logs = await repositories.ingestion.listLogs({}, { limit: 5 });
    expect(logs.items[0]?.errorMessage).toBe('ファイルサーバーに接続できませんでした');
  });

  it('一覧の取得が時間切れになったら、その試行の通信の中止を、ポートに伝える（時間切れのあとも、通信が続かない）', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const { service } = await build(
      stubSource({
        listFiles: (_sourceId, options) => {
          signals.push(options?.signal);
          return NEVER;
        },
      }),
      { settings: { ioTimeoutMs: 20, maxAttempts: 2 } },
    );

    await service.runSource('robot');

    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal?.aborted === true)).toBe(true);
  });

  it('一覧の取得の全体の上限（通信の時間 × 試行回数。再試行の待ちを含む）に達したら、再試行しない', async () => {
    let listCalls = 0;
    const { service } = await build(
      stubSource({
        listFiles: () => {
          listCalls += 1;
          return NEVER;
        },
      }),
      // 全体の上限は 20 × 3 = 60 ミリ秒。1 回目のあと、再試行の待ち（固定した時計の上で 1 秒）で、上限を超える
      { settings: { ioTimeoutMs: 20, maxAttempts: 3, retryBaseDelayMs: 1_000 } },
    );

    const summary = await service.runSource('robot');

    expect(listCalls).toBe(1);
    expect(summary).toMatchObject({ result: 'FAILURE' });
  });

  it('ジョブの期限が近いときは、1 回の通信の上限より短い、期限までの残りで、一覧の取得を打ち切り、再試行しない', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const holder: { clock?: ReturnType<typeof createControllableClock> } = {};
    const { service, clock } = await build(
      stubSource({
        listFiles: (sourceId, options) => {
          if (sourceId !== 'robot') {
            return Promise.resolve([]);
          }
          signals.push(options?.signal);
          // 実際に時間が過ぎたことを、固定した時計に反映する（打ち切りの時点で、期限を過ぎる）
          options?.signal?.addEventListener('abort', () => {
            holder.clock?.advance(100);
          });
          return NEVER;
        },
      }),
      { settings: { ioTimeoutMs: 30_000, maxAttempts: 3, retryBaseDelayMs: 0 } },
    );
    holder.clock = clock;
    const startedAt = Date.now();

    await service.runDueSources({ deadline: { atMs: clock.now().getTime() + 50 } });

    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });

  it('ファイルの読み取りが応答しない場合は、そのファイルを失敗として扱い、次のファイルを処理する', async () => {
    const { service, notifyIngestionFailure } = await build(
      stubSource({
        listFiles: () => Promise.resolve([metaOf('hang.json'), metaOf('ok.json')]),
        readFile: (_sourceId, fileId) =>
          fileId === 'hang.json' ? NEVER : Promise.resolve(ROBOT_FILE),
      }),
      { settings: { ioTimeoutMs: 20, notifyFileFailures: true } },
    );

    const summary = await service.runSource('robot');

    expect(summary).toMatchObject({ result: 'PARTIAL', filesProcessed: 2 });
    expect(notifyIngestionFailure).toHaveBeenCalledTimes(1);
  });
});

describe('想定外の例外（V-046）', () => {
  it('ファイルの保存で想定外の例外が起きたら、原因のログと、失敗の取り込みログ・通知を残してから、呼び出し元へ伝える', async () => {
    const { service, notifyIngestionFailure, repositories, logs } = await build(stubSource(), {
      saveManyFails: true,
    });

    await expect(service.runSource('robot')).rejects.toThrow(TypeError);

    expect(notifyIngestionFailure).toHaveBeenCalledTimes(1);
    const savedLogs = (await repositories.ingestion.listLogs({}, { limit: 5 })).items;
    expect(savedLogs).toHaveLength(1);
    expect(savedLogs[0]).toMatchObject({
      result: 'FAILURE',
      errorMessage: 'ファイルの取り込み中にエラーが発生しました',
    });
    expect(logs[0]).toMatchObject({
      message: 'ファイルの取り込みに失敗しました',
      fields: { sourceId: 'robot', fileId: 'robot.json', errorName: 'TypeError' },
    });
  });
});

describe('ファイルの大きさの上限（V-057）', () => {
  it('上限を超えるファイルは、読まずに失敗として扱い、通知する。上限以下のファイルは取り込む', async () => {
    const readFile = vi.fn().mockResolvedValue(ROBOT_FILE);
    const { service, notifyIngestionFailure } = await build(
      stubSource({
        listFiles: () => Promise.resolve([metaOf('huge.json', 101), metaOf('ok.json', 100)]),
        readFile,
      }),
      { settings: { maxFileBytes: 100, notifyFileFailures: true } },
    );

    const summary = await service.runSource('robot');

    expect(summary).toMatchObject({ result: 'PARTIAL', filesProcessed: 2 });
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(readFile).toHaveBeenCalledWith('robot', 'ok.json', {
      signal: expect.any(AbortSignal),
      scope: expect.anything(),
    });
    const input = notifyIngestionFailure.mock.calls[0]?.[0] as { reason: string };
    expect(input.reason).toBe('ファイルが大きすぎるため、読み込めませんでした');
  });
});

describe('複数の取り込み元の失敗（V-058）', () => {
  it('複数の取り込み元で想定外のエラーが起きたら、すべてをまとめて（AggregateError）呼び出し元へ伝える', async () => {
    // 一覧の取得の失敗は、失敗の結果として扱われるため、想定外のエラーは、設備の一覧の取得で起こす
    const failing = await build(stubSource());
    failing.repositories.equipment.list = () => Promise.reject(new RangeError('設備の取得に失敗'));

    await expect(failing.service.runDueSources()).rejects.toMatchObject({
      name: 'AggregateError',
      errors: [expect.any(RangeError), expect.any(RangeError)],
    });
  });

  it('設備と取り込み状態の両方の読み出しが失敗しても、未処理の拒否にならず、取り込み元ごとの失敗として伝わる', async () => {
    const failing = await build(stubSource());
    failing.repositories.equipment.list = () => Promise.reject(new RangeError('設備の取得に失敗'));
    failing.repositories.ingestion.listEquipmentRuns = () =>
      Promise.reject(new RangeError('取り込み状態の取得に失敗'));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      await expect(failing.service.runDueSources()).rejects.toMatchObject({
        name: 'AggregateError',
        errors: [expect.any(RangeError), expect.any(RangeError)],
      });
      // 未処理の拒否は、マイクロタスクが空になった後に通知されるため、少し待ってから数える
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }

    expect(unhandled).toEqual([]);
    expect(failing.logs.filter((entry) => entry.message === '取り込みに失敗しました')).toHaveLength(
      2,
    );
  });
});

describe('取り込みの順序（連携キューへの投入 → 観測値の保存 → 取り込み済みの記録）', () => {
  type Repositories = Awaited<ReturnType<typeof build>>['repositories'];

  async function isIngested(repositories: Repositories): Promise<boolean> {
    const hash = createHash('sha256').update(ROBOT_FILE).digest('hex');
    return (
      (await repositories.ingestion.findIngestedFile('robot', 'robot.json', hash)) !== undefined
    );
  }

  async function savedCount(repositories: Repositories): Promise<number> {
    const observations = await repositories.observations.findForEvaluation(
      [ROBOT_ID],
      new Date('2026-01-01T00:00:00Z'),
      new Date('2027-01-01T00:00:00Z'),
    );
    return observations.length;
  }

  it('連携キューへの投入が失敗したら、観測値も取り込み済みの記録も残さない。次回、再び取り込み、投入・取り込み済みの記録・評価まで進む', async () => {
    const { service, repositories, notifyIngestionFailure, enqueue, evaluateAffected } =
      await build(stubSource(), { enqueueFailsOnce: true });

    await expect(service.runSource('robot')).rejects.toThrow(TypeError);

    expect(notifyIngestionFailure).toHaveBeenCalledTimes(1);
    expect(await savedCount(repositories)).toBe(0);
    expect(await isIngested(repositories)).toBe(false);
    expect(evaluateAffected).not.toHaveBeenCalled();

    const second = await service.runSource('robot');

    expect(second.result).toBe('SUCCESS');
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(await savedCount(repositories)).toBeGreaterThan(0);
    expect(await isIngested(repositories)).toBe(true);
    expect(evaluateAffected).toHaveBeenCalledTimes(1);
  });

  it('観測値の保存が失敗したら、投入は済み、取り込み済みの記録は残さない（次回、再び投入する。重複は受け手が吸収する）', async () => {
    const { service, repositories, enqueue } = await build(stubSource(), { saveManyFails: true });

    await expect(service.runSource('robot')).rejects.toThrow(TypeError);

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await isIngested(repositories)).toBe(false);
  });

  it('取り込み済みの記録が失敗したら、投入・保存は済んでいる。次回、観測値は変更なしで、投入は積まれない', async () => {
    const { service, repositories, enqueue } = await build(stubSource(), {
      recordFileFailsOnce: true,
    });

    await expect(service.runSource('robot')).rejects.toThrow(TypeError);

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await savedCount(repositories)).toBeGreaterThan(0);
    expect(await isIngested(repositories)).toBe(false);

    const second = await service.runSource('robot');

    expect(second.result).toBe('SUCCESS');
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await isIngested(repositories)).toBe(true);
  });
});

describe('ジョブの時間の予算（期限）', () => {
  const CARRY_OVER_MESSAGE = '時間の予算の都合で、次回へ持ち越しました';
  const BUDGET_MS = 100_000;

  /** ロボット（robot.json・ok.json の 2 台）とセンサー（sensor.json）を、ファイルの取得の呼び出し順を記録して組み立てる。 */
  async function buildBudget(
    options: {
      /** ロボットの一覧の取得で、進める時間（ミリ秒）。 */
      listAdvanceMs?: number;
      /** 一覧の先頭のファイル（ok.json）の読み取りで、進める時間（ミリ秒）。 */
      readAdvanceMs?: number;
      /** 一覧の末尾のファイル（robot.json）の読み取りで、進める時間（ミリ秒）。ロボットの処理を終えたあとに、期限を使い切る。 */
      lastReadAdvanceMs?: number;
    } = {},
  ) {
    const calls: string[] = [];
    const holder: { clock?: { advance(ms: number): void } } = {};
    const fileSource: FileSource = {
      testEquipment: () => Promise.resolve(),
      listFiles: (sourceId, listOptions) => {
        calls.push(`list:${sourceId}`);
        if (sourceId === 'robot') {
          holder.clock?.advance(options.listAdvanceMs ?? 0);
          return Promise.resolve(
            (listOptions?.paths ?? ['robot.json', 'ok.json']).map((path) => metaOf(path)),
          );
        }
        return Promise.resolve([metaOf('sensor.json')]);
      },
      readFile: (_sourceId, fileId) => {
        calls.push(`read:${fileId}`);
        if (fileId === 'ok.json') {
          holder.clock?.advance(options.readAdvanceMs ?? 0);
        }
        if (fileId === 'robot.json') {
          holder.clock?.advance(options.lastReadAdvanceMs ?? 0);
        }
        return Promise.resolve(ROBOT_FILE);
      },
    };
    const built = await build(fileSource);
    holder.clock = built.clock;
    const sensor = equipmentSet().find((equipment) => equipment.equipmentId === SENSOR_ID);
    if (sensor === undefined) {
      throw new Error('テストの前提');
    }
    await built.repositories.equipment.save({ ...sensor, sourceFilePath: 'sensor.json' });
    const deadline = { atMs: built.clock.now().getTime() + BUDGET_MS };
    return { ...built, calls, deadline };
  }

  async function logsOf(repositories: Awaited<ReturnType<typeof buildBudget>>['repositories']) {
    return (await repositories.ingestion.listLogs({}, { limit: 20 })).items;
  }

  it('期限がなければ、これまでどおり、すべての取り込み元を処理する（先の取り込み元が時間を使っても、持ち越さない）', async () => {
    const { service, calls, repositories } = await buildBudget({ listAdvanceMs: 10 * BUDGET_MS });

    const summaries = await service.runDueSources();

    expect(summaries.map((summary) => summary.sourceId).sort()).toEqual([
      'environment-sensor',
      'robot',
    ]);
    expect(calls).toContain('list:environment-sensor');
    expect(
      (await logsOf(repositories)).some((log) => log.errorMessage === CARRY_OVER_MESSAGE),
    ).toBe(false);
  });

  it('先の取り込み元が期限を使い切ったら、後の取り込み元には進まず、取り込みログに「持ち越し」を残す。設備の最終の実行は記録しない', async () => {
    const { service, calls, repositories, deadline } = await buildBudget({
      listAdvanceMs: 2 * BUDGET_MS,
    });

    const summaries = await service.runDueSources({ deadline });

    expect(calls).not.toContain('list:environment-sensor');
    expect(summaries.find((summary) => summary.sourceId === 'environment-sensor')).toMatchObject({
      result: 'PARTIAL',
      filesProcessed: 0,
      recordCount: 0,
    });
    const carried = (await logsOf(repositories)).filter(
      (log) => log.sourceId === 'environment-sensor',
    );
    expect(carried).toHaveLength(1);
    expect(carried[0]).toMatchObject({
      result: 'PARTIAL',
      filesProcessed: 0,
      errorMessage: CARRY_OVER_MESSAGE,
    });
    // 次回も、間隔を待たずに、処理の対象になる（持ち越した設備は、実行したことにしない）
    expect((await repositories.ingestion.listEquipmentRuns()).has(SENSOR_ID)).toBe(false);
  });

  it('持ち越した取り込み元は、次の実行（期限に余裕がある）で、最初に処理される', async () => {
    const { service, calls, deadline } = await buildBudget({ lastReadAdvanceMs: 2 * BUDGET_MS });
    await service.runDueSources({ deadline });
    calls.length = 0;

    const summaries = await service.runDueSources();

    expect(summaries.map((summary) => summary.sourceId)).toContain('environment-sensor');
    expect(calls[0]).toBe('list:environment-sensor');
  });

  it('1 つの取り込み元の途中で期限に達したら、残りのファイルは処理せず、持ち越しとして記録する。処理したファイルの設備だけ、最終の実行を記録する', async () => {
    const { service, calls, repositories, deadline } = await buildBudget({
      readAdvanceMs: 2 * BUDGET_MS,
    });

    const summaries = await service.runDueSources({ deadline });

    // 'ok.json' を読んだあとに期限に達し、'robot.json' は読まない
    expect(calls.filter((call) => call.startsWith('read:'))).toEqual(['read:ok.json']);
    expect(summaries.find((summary) => summary.sourceId === 'robot')).toMatchObject({
      result: 'PARTIAL',
      filesProcessed: 1,
    });
    const robotLogs = (await logsOf(repositories)).filter(
      (log) => log.sourceId === 'robot' && log.errorMessage === CARRY_OVER_MESSAGE,
    );
    expect(robotLogs).toHaveLength(1);
    const runs = await repositories.ingestion.listEquipmentRuns();
    expect(runs.has(toEquipmentId('ROBOT-OK'))).toBe(true);
    expect(runs.has(ROBOT_ID)).toBe(false);
  });

  it('取り込み元は、最後に取り込みを始めた日時が古い順に処理する（一度も取り込んでいない取り込み元が最優先）', async () => {
    const { service, calls, repositories, clock } = await buildBudget();
    const now = clock.now();
    // ロボット（2 台）は、新しく取り込み済み。センサーは、一度も取り込んでいない
    await repositories.ingestion.recordEquipmentRuns(
      [ROBOT_ID, toEquipmentId('ROBOT-OK')].map((equipmentId) => ({
        equipmentId,
        startedAt: new Date(now.getTime() - 5 * 60_000),
        finishedAt: new Date(now.getTime() - 5 * 60_000),
        result: 'SUCCESS' as const,
        dataIngested: true,
      })),
    );

    await service.runDueSources();

    expect(calls.filter((call) => call.startsWith('list:'))).toEqual([
      'list:environment-sensor',
      'list:robot',
    ]);
  });

  it('取り込み元の順序は、最後の開始が古い取り込み元が先（既定の順序のロボットより、センサーの開始が古ければ、センサーが先）', async () => {
    const { service, calls, repositories, clock } = await buildBudget();
    const now = clock.now();
    const runAt = (equipmentId: EquipmentId, minutesAgo: number) => ({
      equipmentId,
      startedAt: new Date(now.getTime() - minutesAgo * 60_000),
      finishedAt: new Date(now.getTime() - minutesAgo * 60_000),
      result: 'SUCCESS' as const,
      dataIngested: true,
    });
    await repositories.ingestion.recordEquipmentRuns([
      runAt(ROBOT_ID, 30),
      runAt(toEquipmentId('ROBOT-OK'), 30),
      runAt(SENSOR_ID, 60),
    ]);

    await service.runDueSources();

    expect(calls.filter((call) => call.startsWith('list:'))).toEqual([
      'list:environment-sensor',
      'list:robot',
    ]);
  });
});
