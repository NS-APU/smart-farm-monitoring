/**
 * 取り込み設定の結合テスト（Hono アプリを `app.request` で呼び出す。UC-15、16）。
 */

import { describe, expect, it, vi } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import {
  FederationLogListResponseSchema,
  IngestionLogListResponseSchema,
  IngestionRunResponseSchema,
  IngestionSettingsResponseSchema,
} from '@smart-farm/shared/schemas/ingestion';
import { FACILITY_ID, ROBOT_ID, SENSOR_ID } from '../support/builders.ts';
import { send } from '../support/send.ts';
import { errorOf, TEST_NOW, withEquipment, type TestContext } from '../support/test-context.ts';
import { withHttpFiles, type HttpTestContext } from '../support/http-test-files.ts';

describe('取り込み（UC-15、UC-16）', () => {
  async function settings(context: TestContext) {
    return IngestionSettingsResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/settings')).json(),
    );
  }

  it('取り込み元の設定と状況（解釈に使う仕様の版・状態、最終の取得）を返す。認証情報の値は含めない', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');
    await send(context, 'POST', '/ingestion/robot/run');

    const body = await settings(context);

    expect(body.sources.map((source) => source.sourceId)).toEqual(['robot', 'environment-sensor']);
    const robot = body.sources[0];
    expect(robot).toMatchObject({
      isRunning: false,
      formatProfile: { versionLabel: 'robot-json@1.0.0(CONFIRMED)', status: 'CONFIRMED' },
      lastStartedAt: TEST_NOW.toISOString(),
      lastSuccessAt: TEST_NOW.toISOString(),
    });
    expect(body.sources[1]).toMatchObject({ lastStartedAt: null, lastSuccessAt: null });
  });

  it('ロボット・環境センサーの形式定義は、ともに「確定」（版 1.0.0）と返す', async () => {
    const context = await withHttpFiles();

    const body = await settings(context);

    expect(body.sources.map((source) => [source.sourceId, source.formatProfile])).toEqual([
      ['robot', { versionLabel: 'robot-json@1.0.0(CONFIRMED)', status: 'CONFIRMED' }],
      [
        'environment-sensor',
        { versionLabel: 'environment-sensor-json@1.0.0(CONFIRMED)', status: 'CONFIRMED' },
      ],
    ]);
  });

  it('最終の実行・最終の成功は、設備ごとの最終の実行から求める。ログに残らない空振りでも更新し、失敗では、最終の成功を更新しない', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');
    await send(context, 'POST', '/ingestion/robot/run');
    context.clock.advance(60_000);
    // 新しいデータのない実行（ログには残らない）
    await send(context, 'POST', '/ingestion/robot/run');
    const empty = (await settings(context)).sources[0];
    context.clock.advance(60_000);
    context.files.faults.set({ mode: 'DOWN' });
    await send(context, 'POST', '/ingestion/robot/run');
    const failed = (await settings(context)).sources[0];

    expect(empty?.lastStartedAt).toBe(new Date(TEST_NOW.getTime() + 60_000).toISOString());
    expect(empty?.lastSuccessAt).toBe(new Date(TEST_NOW.getTime() + 60_000).toISOString());
    expect(failed?.lastStartedAt).toBe(new Date(TEST_NOW.getTime() + 120_000).toISOString());
    expect(failed?.lastSuccessAt).toBe(new Date(TEST_NOW.getTime() + 60_000).toISOString());
  });

  it('設備ごとの取り込みの設定（ファイルパス・取得間隔・自動取り込み）を保存し、変更履歴に残す。取り込みの設定の応答に、設備ごとの値が出る', async () => {
    const context = await withEquipment();

    const response = await send(context, 'PUT', `/ingestion/equipment/${ROBOT_ID}/settings`, {
      sourceFilePath: '/robots/changed.json',
      intervalMinutes: 30,
      autoIngestEnabled: false,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      equipmentId: ROBOT_ID,
      sourceFilePath: '/robots/changed.json',
      intervalMinutes: 30,
      autoIngestEnabled: false,
    });
    const robot = (await settings(context)).sources[0]?.equipment.find(
      (item) => item.equipmentId === ROBOT_ID,
    );
    expect(robot).toMatchObject({
      sourceFilePath: '/robots/changed.json',
      intervalMinutes: 30,
      autoIngestEnabled: false,
    });
    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=equipment')).json(),
    );
    expect(audit.items.some((item) => item.targetId === ROBOT_ID)).toBe(true);
  });

  it('設備ごとの取り込みの設定の変更履歴に、変更前・変更後の内容を記録する', async () => {
    const context = await withEquipment();
    await send(context, 'PUT', `/ingestion/equipment/${ROBOT_ID}/settings`, {
      sourceFilePath: '/robots/changed.json',
      intervalMinutes: 30,
      autoIngestEnabled: false,
    });

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=equipment')).json(),
    );

    expect(audit.items).toHaveLength(1);
    expect(audit.items[0]).toMatchObject({
      operation: 'UPDATE',
      targetId: ROBOT_ID,
      actor: 'test-user',
      before: { equipmentId: ROBOT_ID, name: 'テストロボット' },
      after: {
        equipmentId: ROBOT_ID,
        sourceFilePath: '/robots/changed.json',
        intervalMinutes: 30,
        autoIngestEnabled: false,
      },
    });
  });

  it('取り込みの設定の応答に、取り込み元ごとの有効／無効（isEnabled）は、ない。設備は、省略のとき自動取り込みが有効', async () => {
    const context = await withEquipment();

    const body = await settings(context);

    for (const source of body.sources) {
      expect(source).not.toHaveProperty('isEnabled');
    }
    expect(
      body.sources.flatMap((source) => source.equipment.map((item) => item.autoIngestEnabled)),
    ).not.toContain(false);
  });

  it('設備ごとの取り込みの設定は、省略した項目を、持たない・既定に戻す（置き換え）。名前・ハウスは、変えない', async () => {
    const context = await withEquipment();
    await send(context, 'PUT', `/ingestion/equipment/${ROBOT_ID}/settings`, {
      sourceFilePath: '/robots/changed.json',
      intervalMinutes: 30,
      autoIngestEnabled: false,
    });

    const response = await send(context, 'PUT', `/ingestion/equipment/${ROBOT_ID}/settings`, {
      autoIngestEnabled: true,
    });

    expect(response.status).toBe(200);
    const saved = await response.json();
    expect(saved).toMatchObject({ equipmentId: ROBOT_ID, autoIngestEnabled: true });
    expect(saved).not.toHaveProperty('sourceFilePath');
    expect(saved).not.toHaveProperty('intervalMinutes');
  });

  it.each([
    ['自動取り込みの指定がない', { sourceFilePath: '/robots/x.json' }, 'autoIngestEnabled'],
    ['取得間隔が候補にない', { intervalMinutes: 7, autoIngestEnabled: true }, 'intervalMinutes'],
  ])('設備ごとの取り込みの設定: %s は、保存しない（400）', async (_name, body, field) => {
    const context = await withEquipment();

    const response = await send(context, 'PUT', `/ingestion/equipment/${ROBOT_ID}/settings`, body);

    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields?.map((item) => item.name)).toContain(field);
  });

  it('設備ごとの取り込みの設定: ハウスは、検証エラー（400）。存在しない設備は、404', async () => {
    const context = await withEquipment();

    const facility = await send(context, 'PUT', `/ingestion/equipment/${FACILITY_ID}/settings`, {
      autoIngestEnabled: true,
    });
    const missing = await send(context, 'PUT', '/ingestion/equipment/NO-SUCH/settings', {
      autoIngestEnabled: true,
    });

    expect(facility.status).toBe(400);
    expect(missing.status).toBe(404);
  });

  it('設備ごとの取り込みの設定: ほかの設備と同じファイルパスは、保存しない（409）', async () => {
    const context = await withEquipment();
    await send(context, 'PUT', `/ingestion/equipment/${SENSOR_ID}/settings`, {
      sourceFilePath: '/sensors/shared.json',
      autoIngestEnabled: true,
    });

    const response = await send(context, 'PUT', `/ingestion/equipment/${ROBOT_ID}/settings`, {
      sourceFilePath: '/sensors/shared.json',
      autoIngestEnabled: true,
    });

    expect(response.status).toBe(409);
  });

  it('接続テスト（設備ごと）: 接続できれば成功、ファイルサーバーが停止していれば、内部情報を含まない失敗を返す', async () => {
    const context = await withHttpFiles();
    await context.files.placeFile('robot', 'placeholder.txt', 'x');

    const ok = await send(context, 'POST', `/ingestion/equipment/${ROBOT_ID}/test`);
    context.files.faults.set({ mode: 'DOWN' });
    const failed = await send(context, 'POST', `/ingestion/equipment/${ROBOT_ID}/test`);
    const unknown = await send(context, 'POST', '/ingestion/equipment/ROBOT-NONE/test');

    expect(await ok.json()).toEqual({ ok: true, message: '接続できました。' });
    const failure = (await failed.json()) as { ok: boolean; message: string };
    expect(failure.ok).toBe(false);
    expect(failure.message).not.toContain('127.0.0.1');
    expect(failure.message).not.toContain(String(context.files.server.port));
    expect(failure.message).not.toContain('/robot/placeholder.txt');
    expect(unknown.status).toBe(404);
  });

  /** 新しいデータになるファイルを置く（取り込みログは、新しいデータがあった実行だけ残す）。同じパスの上書きで、値を変えると、変わった観測値になる（HTTP は 1 設備 = 1 ファイル）。 */
  async function placeNewRobotData(context: HttpTestContext, harvestCount: number): Promise<void> {
    await context.files.placeFile(
      'robot',
      'robot.json',
      JSON.stringify({ timestamp: '2026-10-09T01:00:00Z', harvestCount }),
    );
  }
  async function placeNewSensorData(context: HttpTestContext, temperature: number): Promise<void> {
    await context.files.placeFile(
      'environment-sensor',
      'sensor.json',
      JSON.stringify({ timestamp: '2026-10-09T01:00:00Z', temperature }),
    );
  }

  it('即時取得は、API の経路（短い通信の上限・再試行なし）の指定で、取り込みを実行する', async () => {
    const context = await withHttpFiles();
    const runSource = vi.spyOn(context.container.ingestionService, 'runSource');

    await send(context, 'POST', '/ingestion/robot/run');

    expect(runSource).toHaveBeenCalledWith('robot', expect.objectContaining({ route: 'manual' }));
  });

  it('即時取得（設備を指定）: 本文の equipmentId の設備だけを取り込む。本文なしと空の本文は、取り込み元全体。見つからない設備は 404、種別が違う設備は 400（項目 equipmentId）、不正な本文は 400', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');

    const unknown = await send(context, 'POST', '/ingestion/robot/run', { equipmentId: 'NO-SUCH' });
    const wrongKind = await send(context, 'POST', '/ingestion/robot/run', {
      equipmentId: SENSOR_ID,
    });
    const facility = await send(context, 'POST', '/ingestion/robot/run', {
      equipmentId: FACILITY_ID,
    });
    const invalid = await send(context, 'POST', '/ingestion/robot/run', { equipmentId: 1 });
    const empty = await send(context, 'POST', '/ingestion/robot/run', {});

    expect(unknown.status).toBe(404);
    expect(wrongKind.status).toBe(400);
    expect(facility.status).toBe(400);
    expect(invalid.status).toBe(400);
    expect((await errorOf(wrongKind)).fields).toMatchObject([{ name: 'equipmentId' }]);
    expect(empty.status).toBe(202);
  });

  it('即時取得: 取り込んだ件数を返し、ログに記録する。同じファイルは、2回目は取り込まない（新しいデータがなければ、ログに残さない）', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');

    const first = await send(context, 'POST', '/ingestion/robot/run');
    const second = await send(context, 'POST', '/ingestion/robot/run');
    const unknown = await send(context, 'POST', '/ingestion/unknown/run');

    expect(first.status).toBe(202);
    expect(IngestionRunResponseSchema.parse(await first.json())).toMatchObject({
      result: 'SUCCESS',
      filesProcessed: 1,
    });
    expect(IngestionRunResponseSchema.parse(await second.json())).toMatchObject({
      filesProcessed: 0,
      recordCount: 0,
    });
    expect(unknown.status).toBe(404);
    const logs = IngestionLogListResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/logs')).json(),
    );
    // 1 回目（新しいデータあり）だけ。2 回目（新しいデータなし）は、残さない（ADR-0016 の D-48）
    expect(logs.items).toHaveLength(1);
    expect(logs.items[0]).toMatchObject({ sourceId: 'robot', equipmentId: 'ROBOT-T1' });
  });

  it('取り込みログは、取り込み元で絞り込め、新しい順に、ページ分割して返す', async () => {
    const context = await withHttpFiles();
    await placeNewRobotData(context, 1);
    await send(context, 'POST', '/ingestion/robot/run');
    context.clock.advance(60_000);
    await placeNewSensorData(context, 20);
    await send(context, 'POST', '/ingestion/environment-sensor/run');
    context.clock.advance(60_000);
    await placeNewRobotData(context, 2);
    await send(context, 'POST', '/ingestion/robot/run');

    const all = IngestionLogListResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/logs')).json(),
    );
    const robotOnly = IngestionLogListResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/logs?sourceId=robot')).json(),
    );
    const paged = IngestionLogListResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/logs?limit=2')).json(),
    );

    expect(all.items).toHaveLength(3);
    expect(robotOnly.items.map((item) => item.sourceId)).toEqual(['robot', 'robot']);
    expect(paged.items).toHaveLength(2);
    expect(paged.nextCursor).not.toBeNull();
  });

  it('連携の状況: 結果の記録（新しい順）と、連携キューの状態ごとの件数を返す', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');
    await send(context, 'POST', '/ingestion/robot/run');
    context.container.dev?.faults.federation.set({ mode: 'DOWN' });
    await context.container.jobRunner.run('JB-03');
    context.container.dev?.faults.federation.set({ mode: 'UP' });
    context.clock.advance(6 * 60_000);
    await context.container.jobRunner.run('JB-03');

    const body = FederationLogListResponseSchema.parse(
      await (await send(context, 'GET', '/federation/logs')).json(),
    );

    expect(body.items.map((item) => item.result)).toEqual(['SENT', 'HELD']);
    expect(body.queue.SENT).toBeGreaterThan(0);
    expect(body.queue.HELD).toBe(0);
    expect(body.nextCursor).toBeNull();
  });

  it('連携の状況: 農業情報基盤が受け付けない場合は「失敗」、停止中は「保留」を、キューの件数とともに返す', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');
    await send(context, 'POST', '/ingestion/robot/run');
    context.container.dev?.faults.federation.set({ mode: 'REJECT' });
    await context.container.jobRunner.run('JB-03');

    const rejected = FederationLogListResponseSchema.parse(
      await (await send(context, 'GET', '/federation/logs')).json(),
    );

    expect(rejected.items.map((item) => item.result)).toEqual(['FAILED']);
    expect(rejected.items[0]?.message).toBe('農業情報基盤への連携に失敗しました');
    expect(rejected.queue.FAILED).toBeGreaterThan(0);
    expect(rejected.queue.SENT).toBe(0);
  });

  it('連携の状況: 結果の記録は、limit ごとにページ分割して、新しい順に返す', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');
    await send(context, 'POST', '/ingestion/robot/run');
    context.container.dev?.faults.federation.set({ mode: 'DOWN' });
    for (let count = 0; count < 3; count += 1) {
      context.clock.advance(721 * 60_000);
      await context.container.jobRunner.run('JB-03');
    }

    const first = FederationLogListResponseSchema.parse(
      await (await send(context, 'GET', '/federation/logs?limit=2')).json(),
    );
    const second = FederationLogListResponseSchema.parse(
      await (
        await send(context, 'GET', `/federation/logs?limit=2&cursor=${first.nextCursor ?? ''}`)
      ).json(),
    );

    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    expect(first.items[0]?.occurredAt.localeCompare(first.items[1]?.occurredAt ?? '')).toBe(1);
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    // どのページも、キューの件数は同じ
    expect(second.queue).toEqual(first.queue);
  });

  it('取り込みログ: 該当する取り込み元がなければ、空の一覧を返す。ページ分割は、取り込み元の絞り込みと併用できる', async () => {
    const context = await withHttpFiles();
    for (let count = 0; count < 3; count += 1) {
      await placeNewRobotData(context, count + 1);
      await send(context, 'POST', '/ingestion/robot/run');
      context.clock.advance(60_000);
    }
    await placeNewSensorData(context, 20);
    await send(context, 'POST', '/ingestion/environment-sensor/run');

    const none = IngestionLogListResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/logs?sourceId=unknown')).json(),
    );
    const first = IngestionLogListResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/logs?sourceId=robot&limit=2')).json(),
    );
    const second = IngestionLogListResponseSchema.parse(
      await (
        await send(
          context,
          'GET',
          `/ingestion/logs?sourceId=robot&limit=2&cursor=${first.nextCursor ?? ''}`,
        )
      ).json(),
    );

    expect(none).toEqual({ items: [], nextCursor: null });
    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((item) => item.sourceId))).toEqual(
      new Set(['robot']),
    );
  });

  describe('取り込みログの絞り込み（設備・結果・期間。ADR-0016 の D-48）', () => {
    const logsOf = async (context: TestContext, query: string) =>
      IngestionLogListResponseSchema.parse(
        await (await send(context, 'GET', `/ingestion/logs${query}`)).json(),
      ).items;

    /** ロボット（成功 → 接続の失敗〔設備に結びつかない〕）と、環境センサー（成功）のログを作る。 */
    async function seedLogs() {
      const context = await withHttpFiles();
      await placeNewRobotData(context, 1);
      await send(context, 'POST', '/ingestion/robot/run');
      context.clock.advance(60_000);
      await placeNewSensorData(context, 20);
      await send(context, 'POST', '/ingestion/environment-sensor/run');
      context.clock.advance(60_000);
      context.files.faults.set({ mode: 'DOWN' });
      await send(context, 'POST', '/ingestion/robot/run');
      context.files.faults.set({ mode: 'UP' });
      return context;
    }

    it('設備で絞り込むと、その設備のログと、その設備の取り込み元の、設備に結びつかないログ（接続の失敗）を返す', async () => {
      const context = await seedLogs();

      const robot = await logsOf(context, `?equipmentId=${ROBOT_ID}`);
      const sensor = await logsOf(context, `?equipmentId=${SENSOR_ID}`);

      expect(robot.map((log) => [log.sourceId, log.equipmentId, log.result])).toEqual([
        ['robot', undefined, 'FAILURE'],
        ['robot', ROBOT_ID, 'SUCCESS'],
      ]);
      expect(sensor.map((log) => [log.sourceId, log.equipmentId, log.result])).toEqual([
        ['environment-sensor', SENSOR_ID, 'SUCCESS'],
      ]);
    });

    it('結果で絞り込める（成功／失敗）。期間（日時。両端を含む）でも、絞り込める。組み合わせられる', async () => {
      const context = await seedLogs();
      const base = TEST_NOW.getTime();

      const success = await logsOf(context, '?result=SUCCESS');
      const failure = await logsOf(context, '?result=FAILURE');
      const period = await logsOf(
        context,
        `?from=${new Date(base + 60_000).toISOString()}&to=${new Date(base + 60_000).toISOString()}`,
      );
      const combined = await logsOf(
        context,
        `?equipmentId=${ROBOT_ID}&result=SUCCESS&to=${new Date(base).toISOString()}`,
      );

      expect(success.map((log) => log.result)).toEqual(['SUCCESS', 'SUCCESS']);
      expect(failure.map((log) => log.result)).toEqual(['FAILURE']);
      expect(period.map((log) => log.sourceId)).toEqual(['environment-sensor']);
      expect(combined.map((log) => [log.equipmentId, log.result])).toEqual([[ROBOT_ID, 'SUCCESS']]);
    });

    it('登録のない設備は、空の一覧（設備に結びつかないログも含めない）。条件が不正なら、400', async () => {
      const context = await seedLogs();

      expect(await logsOf(context, '?equipmentId=NO-SUCH-EQUIPMENT')).toEqual([]);
      for (const query of ['?result=PARTIAL', '?result=ALL', '?from=2026-10-09', '?to=yesterday']) {
        expect((await send(context, 'GET', `/ingestion/logs${query}`)).status).toBe(400);
      }
    });

    it('取り込みに、設備ごとの最終の実行（開始・結果・最後の成功・最後にデータが取れた日時）を含める。一度も実行していない設備は、なし', async () => {
      const context = await seedLogs();

      const [robot, sensor] = (await settings(context)).sources;

      const robotRun = robot?.equipment.find((item) => item.equipmentId === ROBOT_ID);
      expect(robotRun).toMatchObject({
        name: expect.any(String),
        lastResult: 'FAILURE',
        lastStartedAt: new Date(TEST_NOW.getTime() + 120_000).toISOString(),
        lastSuccessAt: TEST_NOW.toISOString(),
        lastDataAt: TEST_NOW.toISOString(),
      });
      expect(sensor?.equipment.map((item) => item.equipmentId)).toEqual([SENSOR_ID]);
      expect(sensor?.equipment[0]).toMatchObject({ lastResult: 'SUCCESS' });
    });
  });

  it('取り込みログ: 失敗した取り込みは、失敗の内容（内部情報なし）を記録して返す。成功は、失敗の内容を持たない', async () => {
    const context = await withHttpFiles();
    await context.files.placeFixture('robot', 'robot/robot-sample-001.json');
    await send(context, 'POST', '/ingestion/robot/run');
    context.clock.advance(60_000);
    context.files.faults.set({ mode: 'DOWN' });
    await send(context, 'POST', '/ingestion/robot/run');

    const logs = IngestionLogListResponseSchema.parse(
      await (await send(context, 'GET', '/ingestion/logs')).json(),
    );

    expect(logs.items.map((item) => item.result)).toEqual(['FAILURE', 'SUCCESS']);
    expect(logs.items[0]?.errorMessage).toBe('ファイルサーバーに接続できませんでした');
    expect(logs.items[0]?.errorMessage).not.toContain('127.0.0.1');
    expect(logs.items[0]?.errorMessage).not.toContain(String(context.files.server.port));
    expect(logs.items[0]?.errorMessage).not.toContain('/robot/robot-sample-001.json');
    expect(logs.items[1]?.errorMessage).toBeUndefined();
    expect(logs.items[1]?.recordCount).toBe(7);
  });

  it.each([
    ['/ingestion/logs?limit=0'],
    ['/ingestion/logs?limit=101'],
    ['/ingestion/logs?cursor=%21%21'],
    ['/ingestion/logs?sourceId='],
    ['/federation/logs?limit=0'],
    ['/federation/logs?limit=101'],
    ['/federation/logs?cursor=%21%21'],
  ])('ログの一覧のクエリが不正（%s）なら 400', async (path) => {
    const context = await withEquipment();

    const response = await send(context, 'GET', path);

    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe('VALIDATION_ERROR');
  });
});
