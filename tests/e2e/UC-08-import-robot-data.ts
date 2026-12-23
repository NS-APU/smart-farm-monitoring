/**
 * UC-08 ロボットデータを自動で取り込む（SC-11 の即時取得、確認は SC-09・SC-02・SC-11。FR-1.1、FR-1.3、FR-1.6、FR-1.9〜FR-1.12）。
 * UI を持たないユースケースのため、画面（SC-11 の即時取得）と、開発用 API（ジョブの起動・時計・モックの停止）で、
 * 取り込みを起動し、結果を、SC-09（計測データ）・SC-02（評価の更新）・SC-11（取り込みのログ）で確認する（test-spec/e2e/UC-08-import-robot-data.md）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. システムが、ファイルサーバー上の新しいロボットデータを検知する
 *               2. システムが、ファイルを読み込み、内容を検証する
 *               3. システムが、ロボットとハウスに対応づけて保存する
 *               4. システムが、評価（メトリクス・診断）を更新する
 *   代替フロー  ・ファイルが読めない、形式・項目が仕様と異なる場合は、エラーとして記録し、取り込みを継続する
 *               ・接続できない場合は、再試行する。再試行しても失敗した場合は、通知する（UC-24）。取り込みの失敗が他のユースケースを妨げない
 *               ・取り込みの成否は、ログとして記録する（UC-16）
 *               ・同じファイルを重複して取り込まない
 *
 * 値の同値分割: ファイルの内容（正常・一部の項目が不正・欠損・形式違い・旧構造・遅延・未来の計測日時・
 * 複数のロボット（別のハウス。設備ごとに 1 ファイル））、ステータスコード
 * （正常・注意・異常のカテゴリ、未定義）、起動の経路（即時取得・定期（JB-01）・スケジューラ）、同じファイルの再取り込み
 * （同じ内容・名前を変えた同じ内容・同じ名前で内容が変わった）、接続（成功・停止）。
 * 関連するユースケース: UC-15（設定）・UC-16（ログ）・UC-20（SC-09 で確認）・UC-01（評価）・UC-24（失敗の通知）・UC-11（連携）。
 */

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  HOUSE_ID,
  ROBOT_EXTERNAL_ID,
  ROBOT_ID,
  advanceMinutes,
  alignBrowserClock,
  api,
  apiOk,
  openAs,
  prepareApp,
  robotJson,
  runJob,
  sensorJson,
  setEquipmentInterval,
  unreadBadge,
} from './support/app.ts';
import {
  assignFilePath,
  fileServerRequests,
  placeFile,
  placeFixture,
  saveEquipmentConnection,
  setFileServerMode,
} from './support/http-files.ts';
import { startHttpFileServer, type HttpFileServer } from '../support/http-file-server.ts';
import { listNotifications } from './support/notifications.ts';
import { logRows, runIngestionJob, runNow } from './support/ingestion.ts';
import { shot } from './support/viewpoint-scenarios.ts';
import {
  openIngestion,
  openObservationsPage as openObservations,
  itemListQuery,
  showIngestionStatus,
  showIngestionLogs,
} from './support/pages.ts';

const observationRows = (page: Page) => page.getByTestId('observation-row');

async function dashboardStatus(page: Page, viewpointId: string): Promise<string> {
  await page.goto('/');
  const badge = page.getByTestId(`period-${viewpointId}`).locator('.status-badge');
  await expect(badge).toBeVisible();
  return (await badge.textContent())?.replace(/[^正常注意異常不明]/g, '') ?? '';
}

/** 収穫速度の評価に必要な、15分前の記録（スナップショット 1 つ。収穫数 10 / 収穫稼働時間 0.1h = 36秒/果実、走行停止率 2%）。 */
function speedRecord(statusCode: string) {
  return {
    hoursAgo: 0.25,
    fields: {
      harvestCount: 10,
      harvestSecondsPerFruit: 36,
      operatingHours: 0.25,
      standbyHours: 0.01,
      harvestOperatingHours: 0.1,
      travelStoppedHours: 0.002,
      statusCode,
    },
  };
}

/** ロボットを、ハウス 1 に 1 つ追加する（HTTP は、1 設備 = 1 ファイル。複数のファイルは、複数のロボットに言い換える）。 */
async function addRobot(
  request: APIRequestContext,
  equipmentId: string,
  externalId: string,
): Promise<void> {
  await apiOk(request, 'POST', '/equipment', {
    equipmentId,
    equipmentType: 'ROBOT',
    name: `収穫ロボット（${equipmentId}）`,
    facilityId: HOUSE_ID,
    externalId,
  });
}

test.describe('基本フロー: 新しいロボットデータを検知し、検証して、ロボットとハウスに対応づけて保存し、評価を更新する', () => {
  test('ファイルサーバーに置いたロボットデータを取り込むと、計測データ（自動取り込み・有効）に保存され、ログに記録され、評価（収穫速度）が更新される', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    // 取り込み前: 評価の元データがないため、収穫速度は「不明」
    await alignBrowserClock(page);
    await openAs(page, '/');
    await expect(page.getByTestId('period-harvestSpeed').locator('.status-badge')).toContainText(
      '不明',
    );
    // 1. 新しいロボットデータが、ファイルサーバー上に配置される
    await placeFile(
      request,
      'robot',
      'robot-2026-10-09.json',
      robotJson(speedRecord('HARVESTING')),
    );

    // 2〜3. 検知・読み込み・検証・保存（SC-11 の即時取得）
    await page.goto('/settings/ingestion');
    const result = await runNow(page, 'robot');
    await expect(result).toContainText('取得しました（成功）');
    await expect(result).toContainText('ファイル 1 件、取り込み 7 件、読み取れなかった記録 0 件');
    // 取り込みの成否は、ログに記録される（取り込み元・成功・ファイル数・取り込み件数・読み取れなかった記録の数。UC-16）
    await showIngestionLogs(page);
    const log = logRows(page).first();
    await expect(log).toHaveAttribute('data-result', 'SUCCESS');
    await expect(log).toContainText('ロボットデータ');
    await expect(log.locator('td').nth(4)).toHaveText('1');
    await expect(log.locator('td').nth(5)).toHaveText('7');
    await expect(log.locator('td').nth(6)).toHaveText('0');
    await shot(page, testInfo, 'uc08-ingestion');

    // ログから、取得したデータ（計測データの一覧）へ移れる。自動取り込み・実行の日付で絞られ、1 回の計測ごとに示す
    await log.getByRole('link', { name: '一覧で見る' }).click();
    await expect(page).toHaveURL(
      /\/observations\?source=AUTO_IMPORT&equipmentId=[A-Za-z0-9-]+&from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/,
    );
    await expect(page.getByLabel('取得元')).toHaveValue('AUTO_IMPORT');
    await expect(page.getByTestId('measurement-row').first()).toBeVisible();
    await openIngestion(page);

    // 3. ロボットに対応づけて保存されている（SC-09）
    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(7);
    for (const row of await observationRows(page).all()) {
      await expect(row).toContainText('収穫ロボット1');
      await expect(row).toContainText('自動取り込み');
      await expect(row.locator('.quality')).toHaveText('有効');
    }
    await expect(observationRows(page).filter({ hasText: '収穫数' }).first()).toContainText('10個');
    await expect(
      observationRows(page).filter({ hasText: 'ステータスコード' }).first(),
    ).toContainText('収穫中');
    await shot(page, testInfo, 'uc08-observations');

    // 4. 評価が更新される（ハウスの収穫速度: 36秒/果実・走行停止率 2% → 正常）
    expect(await dashboardStatus(page, 'harvestSpeed')).toBe('正常');
    await expect(page.getByTestId('period-harvestSpeed')).toContainText('36.0秒/果実');
  });

  test('ロボットのファイルは、設備ごとのファイルのパスで、登録されたロボットと、そのロボットが属するハウスに対応づけて保存される（複数のハウス・ロボット）', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    // 別のハウスと、そのハウスのロボットを登録する（UC-12。事前条件: 取り込み対象のロボットが、登録されている）
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'HOUSE-02',
      equipmentType: 'FACILITY',
      name: 'ハウス2',
    });
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'ROBOT-02',
      equipmentType: 'ROBOT',
      name: '収穫ロボット2',
      facilityId: 'HOUSE-02',
      externalId: 'ROBOT-SAMPLE-02',
    });
    await placeFile(
      request,
      'robot',
      'robot-01.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 10 } }),
    );
    await placeFile(
      request,
      'robot',
      'robot-02.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 30 } }),
      { equipmentId: 'ROBOT-02' },
    );
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');

    await expect(await runNow(page, 'robot')).toContainText(
      'ファイル 2 件、取り込み 2 件、読み取れなかった記録 0 件',
    );

    // ロボットごとに、そのロボットのファイルの記録だけが、保存されている
    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(2);
    await expect(observationRows(page).filter({ hasText: '収穫ロボット1' })).toHaveCount(1);
    await expect(observationRows(page).filter({ hasText: '収穫ロボット2' })).toHaveCount(1);
    // ハウスで絞り込むと、そのハウスに属するロボットの記録だけが出る
    await page.getByLabel('設備', { exact: true }).selectOption(HOUSE_ID);
    await expect(observationRows(page)).toHaveCount(1);
    await expect(observationRows(page).first()).toContainText('収穫ロボット1');
    await expect(observationRows(page).first()).toContainText('10個');
    await page.getByLabel('設備', { exact: true }).selectOption('HOUSE-02');
    await expect(observationRows(page)).toHaveCount(1);
    await expect(observationRows(page).filter({ hasText: '収穫ロボット2' })).toHaveCount(1);
    await expect(observationRows(page).first()).toContainText('30個');
    await shot(page, testInfo, 'uc08-by-house');
    // API（設備IDでの絞り込み）でも、同じ結果になる
    for (const [equipmentId, count] of [
      [ROBOT_ID, 1],
      ['ROBOT-02', 1],
      ['SENSOR-01', 0],
    ] as const) {
      const body = await apiOk<{ items: { equipmentId: string }[] }>(
        request,
        'GET',
        `/observations?equipmentId=${equipmentId}&limit=100`,
      );
      expect(body.items).toHaveLength(count);
      expect(body.items.every((item) => item.equipmentId === equipmentId)).toBe(true);
    }
  });

  test('ステータスコードのカテゴリに応じて、収穫速度の「現在」の評価が変わる（注意のコード: 注意、異常のコード: 異常）', async ({
    page,
    request,
  }) => {
    for (const item of [
      { code: 'STOPPED', status: '注意' },
      { code: 'HARVEST_ERROR', status: '異常' },
    ]) {
      await prepareApp(request);
      await placeFile(request, 'robot', 'robot.json', robotJson(speedRecord(item.code)));
      await apiOk(request, 'POST', '/ingestion/robot/run');
      await alignBrowserClock(page);
      await openAs(page, '/');

      // ステータスは、「現在」の評価で使う（「期間の評価」では使わない）
      await expect(page.getByTestId('current-harvestSpeed').locator('.status-badge')).toContainText(
        item.status,
      );
    }
  });

  test('定期の取り込み（JB-01）でも、同じように取り込まれる。取得間隔（設備ごとの設定。15分）が過ぎるまでは、実行しない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 取得間隔は、設備ごとの設定（既定は、ロボット 1 分）。この検証は、15 分にする
    await setEquipmentInterval(request, ROBOT_ID, 15);
    await placeFile(request, 'robot', 'robot.json', robotJson(speedRecord('RUNNING')));

    await runJob(request, 'JB-01');
    // 同じパスを、新しいデータで置き直す（HTTP は、1 設備 = 1 ファイル）
    await placeFile(
      request,
      'robot',
      'robot.json',
      robotJson({ hoursAgo: 0.1, fields: { harvestCount: 3 } }),
    );
    await advanceMinutes(request, 5);
    await runJob(request, 'JB-01');
    await openIngestion(page);
    // 取得間隔の途中（5分後）は、新しいデータを取り込まない
    await showIngestionLogs(page);
    await expect(logRows(page).filter({ hasText: 'ロボットデータ' })).toHaveCount(1);
    await advanceMinutes(request, 11);
    await runJob(request, 'JB-01');

    await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
    await expect(logRows(page).filter({ hasText: 'ロボットデータ' })).toHaveCount(2);
    await openObservations(page);
    await expect(observationRows(page).filter({ hasText: '収穫数' })).toHaveCount(2);
  });

  test('スケジューラ（時計を進めて tick）でも取り込まれる（取り込み・評価・連携・通知の配信を、間隔ごとに実行する）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 取得間隔は、設備ごとの設定。ロボットは、15 分にする
    await setEquipmentInterval(request, ROBOT_ID, 15);
    await placeFile(request, 'robot', 'a.json', robotJson(speedRecord('RUNNING')));

    const first = await apiOk<{ executed: string[] }>(request, 'POST', '/dev/scheduler/tick', {});
    await advanceMinutes(request, 1);
    const second = await apiOk<{ executed: string[] }>(request, 'POST', '/dev/scheduler/tick', {});

    // 取り込みのジョブ（JB-01）は、1分ごとに起動するが、設備ごとの取得間隔（15分に設定）が来たときだけ、取り込む
    expect(first.executed).toEqual(expect.arrayContaining(['JB-01', 'JB-02', 'JB-03', 'JB-04']));
    expect(second.executed).toContain('JB-01');
    await openIngestion(page);
    await showIngestionLogs(page);
    await expect(logRows(page).filter({ hasText: 'ロボットデータ' })).toHaveCount(1);
    // 取り込まれたデータが、計測データに現れる
    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(7);
  });
});

test.describe('代替フロー: 同じファイルを重複して取り込まない', () => {
  test('同じファイルを、もう一度取得しても、取り込まない。名前を変えた同じ内容のファイルは、別のファイルとして読むが、同じ値は保存しない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    const content = robotJson(speedRecord('RUNNING'));
    await placeFile(request, 'robot', 'a.json', content);
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');
    await expect(await runNow(page, 'robot')).toContainText('ファイル 1 件、取り込み 7 件');

    // 同じファイル → 取り込まない
    await expect(await runNow(page, 'robot')).toContainText('ファイル 0 件、取り込み 0 件');
    // 設備のファイルのパスを別のパスに修正し、同じ内容 → 別のファイル（パス）として読むが、同じ値（同じ計測日時・同じ値）は、触らない（取り込み 0 件）
    await placeFile(request, 'robot', 'copy-of-a.json', content, { reassign: true });
    await expect(await runNow(page, 'robot')).toContainText('ファイル 1 件、取り込み 0 件');

    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(7);
  });

  test('同じ名前で、内容が変わったファイルは、新しい版として取り込む（同じ一意キーは、二重に数えず、上書きする）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFile(
      request,
      'robot',
      'a.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 10 } }),
    );
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');
    await runNow(page, 'robot');
    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(1);
    await expect(observationRows(page).first()).toContainText('10個');

    // 同じ時刻の値が、訂正されたファイル（同じ名前）
    await placeFile(
      request,
      'robot',
      'a.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 12 } }),
    );
    await page.goto('/settings/ingestion');
    await expect(await runNow(page, 'robot')).toContainText('ファイル 1 件、取り込み 1 件');

    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(1);
    await expect(observationRows(page).first()).toContainText('12個');
  });

  test('新しいファイルだけを取り込む（取り込み済みのファイルはそのまま。追加されたファイルのみ）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFile(
      request,
      'robot',
      'a.json',
      robotJson({ hoursAgo: 1, fields: { harvestCount: 1 } }),
    );
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');
    await runNow(page, 'robot');
    // 追加のファイルは、2 つ目のロボット（HTTP は、1 設備 = 1 ファイル）
    await addRobot(request, 'ROBOT-02', 'ROBOT-SAMPLE-02');
    await placeFile(
      request,
      'robot',
      'b.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 2 } }),
      { equipmentId: 'ROBOT-02' },
    );

    const result = await runNow(page, 'robot');

    await expect(result).toContainText('ファイル 1 件、取り込み 1 件');
    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(2);
  });
});

test.describe('代替フロー: 形式・項目が仕様と異なる場合は、エラーとして記録し、取り込みを継続する', () => {
  test('形式違いのファイルと正常なファイルが混在しても、正常なファイルは取り込む（一部成功）。形式違いのファイルは、記録して、再び取り込まない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-003-broken.json');
    // 形式違いのファイルは ROBOT-01、正常なファイルは、2 つ目のロボット（HTTP は、1 設備 = 1 ファイル）
    await addRobot(request, 'ROBOT-02', 'ROBOT-SAMPLE-02');
    await placeFile(request, 'robot', 'good.json', robotJson(speedRecord('RUNNING')), {
      equipmentId: 'ROBOT-02',
    });
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');

    const first = await runNow(page, 'robot');
    await expect(first).toContainText('取得しました（一部成功）');
    await expect(first).toContainText('ファイル 2 件、取り込み 7 件');
    // 取り込めなかったファイル（設備に結びつかない）は、取り込み元単位のログ。取り込めたファイルは、設備のログ
    await showIngestionLogs(page);
    await expect(
      logRows(page).filter({ hasText: '1件のファイルを取り込めませんでした' }),
    ).toHaveCount(1);
    await expect(logRows(page)).toHaveCount(2);
    await showIngestionStatus(page);
    const second = await runNow(page, 'robot');

    await expect(second).toContainText('ファイル 0 件');
    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(7);
  });

  test('一部の項目が不正（範囲外・未定義のステータスコード）・欠損なファイルは、不正な値を「不正」「欠損」として保持する', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-002-partial.json');
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');

    const result = await runNow(page, 'robot');

    await expect(result).toContainText('取得しました（一部成功）');
    await expect(result).toContainText('取り込み 3 件、読み取れなかった記録 3 件');
    await openObservations(page);
    const invalid = observationRows(page).filter({ has: page.locator('.quality-invalid') });
    const missing = observationRows(page).filter({ has: page.locator('.quality-missing') });
    await expect(invalid).toHaveCount(2);
    await expect(invalid.filter({ hasText: '収穫数' })).toContainText('-3');
    await expect(invalid.filter({ hasText: 'ステータスコード' })).toContainText('UNDEFINED_CODE');
    await expect(missing).toHaveCount(1);
    await expect(missing.first()).toContainText('待機時間');
    await expect(missing.first()).toContainText('—');
    await shot(page, testInfo, 'uc08-invalid-values');
  });

  test('計測日時が、受信日時（現在）より未来の記録は「不正」にする（時計のずれの許容 5 分以内は、有効）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 設備ごとに 1 ファイル: 1 時間先の記録（ROBOT-01）と、3 分先の記録（2 つ目のロボット）
    await placeFile(
      request,
      'robot',
      'future.json',
      robotJson({ hoursAgo: -1, fields: { harvestCount: 7 } }),
    );
    await addRobot(request, 'ROBOT-02', 'ROBOT-SAMPLE-02');
    await placeFile(
      request,
      'robot',
      'future-near.json',
      robotJson({ hoursAgo: -0.05, fields: { harvestCount: 8 } }),
      { equipmentId: 'ROBOT-02' },
    );
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');

    const result = await runNow(page, 'robot');

    await expect(result).toContainText('取得しました（一部成功）');
    await expect(result).toContainText('取り込み 1 件、読み取れなかった記録 1 件');
    await openObservations(page);
    await expect(observationRows(page)).toHaveCount(2);
    const invalid = observationRows(page).filter({ has: page.locator('.quality-invalid') });
    await expect(invalid).toHaveCount(1);
    await expect(invalid.first()).toContainText('7個');
    const valid = observationRows(page).filter({ has: page.locator('.quality-valid') });
    await expect(valid).toHaveCount(1);
    await expect(valid.first()).toContainText('8個');
  });

  test('旧構造（機体ID robotId + 記録の配列 records）のファイルは、読まない（形式違いとして失敗にし、保存しない）。設備は、ファイルのパスで決める', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFile(
      request,
      'robot',
      'old-structure.json',
      JSON.stringify({
        robotId: ROBOT_EXTERNAL_ID,
        records: [{ timestamp: '2026-10-09T02:30:00Z', harvestCount: 5 }],
      }),
    );
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion');

    const result = await runNow(page, 'robot');

    await expect(result).toContainText('取得しました（失敗）');
    await expect(result).toContainText('取り込み 0 件');
    await openObservations(page);
    await expect(page.getByTestId('observations-empty')).toBeVisible();
  });

  const formats: readonly { name: string; content: string; summary: string }[] = [
    { name: '空のファイル', content: '', summary: '取得しました（失敗）' },
    {
      name: 'JSON でないテキスト',
      content: 'robotId=ROBOT-SAMPLE-01',
      summary: '取得しました（失敗）',
    },
    {
      name: '計測日時も項目もない JSON',
      content: JSON.stringify({ robotId: ROBOT_EXTERNAL_ID }),
      summary: '取得しました（失敗）',
    },
    {
      name: '項目名が仕様と異なる JSON（計測日時はある）',
      content: JSON.stringify({ timestamp: '2026-10-09T02:30:00Z', harvest_total: 1 }),
      summary: '取得しました（失敗）',
    },
  ];

  for (const item of formats) {
    test(`ファイルの形式: ${item.name}は「${item.summary.replace('取得しました', '')}」として記録し、他のファイルの取り込みを妨げない`, async ({
      page,
      request,
    }) => {
      await prepareApp(request);
      await placeFile(request, 'robot', 'x.json', item.content);
      await alignBrowserClock(page);
      await openAs(page, '/settings/ingestion');

      const result = await runNow(page, 'robot');

      await expect(result).toContainText(item.summary);
      // 続けて、正常なファイル（2 つ目のロボット。HTTP は、1 設備 = 1 ファイル）を取り込める
      await addRobot(request, 'ROBOT-02', 'ROBOT-SAMPLE-02');
      await placeFile(request, 'robot', 'good.json', robotJson(speedRecord('RUNNING')), {
        equipmentId: 'ROBOT-02',
      });
      await expect(await runNow(page, 'robot')).toContainText('取り込み 7 件');
    });
  }
});

test.describe('代替フロー: 接続できない場合は、再試行し、失敗を記録する。取り込みの失敗が他のユースケースを妨げない', () => {
  test('ファイルサーバーが停止していると、再試行しても失敗し、ログにエラーを記録する。ダッシュボード・手動入力・通知の画面は、通常どおり使える', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await setFileServerMode(request, 'DOWN');
    await alignBrowserClock(page);
    // 定期の取り込み（ジョブ）は、再試行しても失敗した（試行回数は、3回）
    await runIngestionJob(request, 'robot');
    const logs = await apiOk<{ items: { attempts: number }[] }>(request, 'GET', '/ingestion/logs');
    expect(logs.items[0]?.attempts).toBe(3);
    await openAs(page, '/settings/ingestion');

    const result = await runNow(page, 'robot');

    await expect(result).toContainText('取得しました（失敗）');
    await showIngestionLogs(page);
    await expect(logRows(page).first()).toContainText('ファイルサーバーに接続できませんでした');
    // 他の機能への影響がない
    await page.goto('/');
    await expect(page.getByTestId('period-harvestSpeed')).toBeVisible();
    await page.goto('/data-entry');
    await expect(page.getByRole('heading', { name: 'データ入力', level: 1 })).toBeVisible();
    await page.goto('/notifications');
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
    // 復旧後は、取り込める
    await setFileServerMode(request, 'UP');
    await placeFile(request, 'robot', 'a.json', robotJson(speedRecord('RUNNING')));
    await page.goto('/settings/ingestion');
    await expect(await runNow(page, 'robot')).toContainText('取り込み 7 件');
  });

  test('手動の取り込み（API の経路）は、ファイルサーバーが停止していると、再試行せず、1 回で失敗を返す（試行回数は 1）。待ち時間で時計を進めない', async ({
    request,
  }) => {
    await prepareApp(request);
    await setFileServerMode(request, 'DOWN');
    await placeFile(request, 'robot', 'a.json', robotJson(speedRecord('RUNNING')));
    const before = await apiOk<{ now: string }>(request, 'GET', '/dev/clock');

    const response = await api(request, 'POST', '/ingestion/robot/run');

    expect(await response.json()).toMatchObject({
      result: 'FAILURE',
      filesProcessed: 0,
      recordCount: 0,
      attempts: 1,
    });
    const after = await apiOk<{ now: string }>(request, 'GET', '/dev/clock');
    expect(Date.parse(after.now)).toBe(Date.parse(before.now));
  });

  test('再試行しても失敗した場合は、取り込み失敗の通知を作り（UC-24）、ログに失敗を記録する。置いてあったファイルは、復旧後の取り込みで取り込まれる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await setFileServerMode(request, 'DOWN');
    await placeFile(request, 'robot', 'a.json', robotJson(speedRecord('RUNNING')));

    // 定期の取り込み（ジョブ）は、再試行（最大3回）しても失敗 → 結果として FAILURE になる
    expect(await runIngestionJob(request, 'robot')).toMatchObject({
      result: 'FAILURE',
      filesProcessed: 0,
      recordCount: 0,
      attempts: 3,
    });
    await alignBrowserClock(page);
    await openAs(page, '/');
    await expect(unreadBadge(page)).toHaveText('1');
    await page.goto('/notifications');
    const notification = page.getByTestId('notification-row').filter({ hasText: 'データ取得失敗' });
    await expect(notification).toHaveCount(1);
    await expect(notification).toContainText('ロボットデータ');
    await expect(notification).toContainText('ファイルサーバーに接続できませんでした');

    // 復旧後の取り込みで、置いてあったファイルが取り込まれる（失敗した間も、ファイルは取り込み済みにならない）
    await setFileServerMode(request, 'UP');
    await page.goto('/settings/ingestion');
    await expect(await runNow(page, 'robot')).toContainText('取り込み 7 件');
    await showIngestionLogs(page);
    await expect(logRows(page).filter({ hasText: 'ロボットデータ' })).toHaveCount(2);
    await expect(logRows(page).first()).toHaveAttribute('data-result', 'SUCCESS');
    await expect(logRows(page).nth(1)).toHaveAttribute('data-result', 'FAILURE');
  });

  test('定期の取り込み（JB-01）で、ロボットのファイルが形式違いでも、環境センサーの取り込みは実行される（取り込み元ごとに独立）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-003-broken.json');
    await placeFile(
      request,
      'environment-sensor',
      'sensor.json',
      sensorJson({ hoursAgo: 0.5, temperature: 20, humidity: 60, illuminance: 30000, co2: 800 }),
    );

    await runJob(request, 'JB-01');

    await openIngestion(page);
    await showIngestionLogs(page);
    await expect(logRows(page).filter({ hasText: 'ロボットデータ' }).first()).toHaveAttribute(
      'data-result',
      'FAILURE',
    );
    await expect(logRows(page).filter({ hasText: '環境センサーデータ' }).first()).toHaveAttribute(
      'data-result',
      'SUCCESS',
    );
  });
});

test.describe('遅延したデータ（計測から受信まで60分を超える）の扱い', () => {
  test('受信が遅れたデータは「遅延」として保持し、評価には使う', async ({ page, request }) => {
    await prepareApp(request);
    // 計測は3時間前、受信は現在（3時間遅れ）
    await placeFile(
      request,
      'robot',
      'late.json',
      robotJson({ ...speedRecord('RUNNING'), hoursAgo: 3 }),
    );
    await apiOk(request, 'POST', '/ingestion/robot/run');
    await alignBrowserClock(page);
    await openAs(page, `/observations${itemListQuery()}`);

    await expect(observationRows(page).first().locator('.quality')).toHaveText('遅延');
    expect(await dashboardStatus(page, 'harvestSpeed')).toBe('正常');
  });
});

test.describe('API でも確認する（取り込みの結果）', () => {
  test('即時取得の応答は、実行を待って、結果の概要（成功・ファイル数・取り込み件数）を返し、計測データの API に反映される', async ({
    request,
  }) => {
    await prepareApp(request);
    await placeFile(request, 'robot', 'a.json', robotJson(speedRecord('RUNNING')));

    const response = await api(request, 'POST', '/ingestion/robot/run');

    expect(response.status()).toBe(202);
    expect(await response.json()).toMatchObject({
      sourceId: 'robot',
      result: 'SUCCESS',
      filesProcessed: 1,
      recordCount: 7,
      rejectedCount: 0,
    });
    const observations = await apiOk<{ items: unknown[] }>(
      request,
      'GET',
      '/observations?source=AUTO_IMPORT&limit=100',
    );
    expect(observations.items).toHaveLength(7);
  });
});

test.describe('設備ごとの接続: 1 つのファイルサーバーの停止が、ほかの設備の取り込みを止めない（ADR-0026）', () => {
  /** 2 つ目のロボットが接続する、別のファイルサーバー（テストのプロセスの中）。 */
  let second: HttpFileServer;

  test.beforeAll(async () => {
    second = await startHttpFileServer();
  });

  test.afterAll(async () => {
    await second.close();
  });

  const SECOND_PATH = '/robot/second.json';
  const SECOND_ROBOT_NAME = '収穫ロボット（ROBOT-02）';
  const equipmentResult = (page: Page, equipmentId: string) =>
    page.getByTestId(`equipment-result-${equipmentId}`);
  const equipmentData = (page: Page, equipmentId: string) =>
    page.getByTestId(`equipment-data-${equipmentId}`);

  /** ロボット 2 台: ROBOT-01 は、通常のテスト用サーバー、ROBOT-02 は、別のサーバーに接続する（それぞれ、自分のファイルを持つ）。 */
  async function prepareTwoServers(request: APIRequestContext): Promise<void> {
    await prepareApp(request);
    second.reset();
    await placeFile(
      request,
      'robot',
      'first.json',
      robotJson({ hoursAgo: 1, fields: { harvestCount: 12, statusCode: 'HARVESTING' } }),
    );
    await addRobot(request, 'ROBOT-02', 'ROBOT-SAMPLE-02');
    await assignFilePath(request, 'ROBOT-02', SECOND_PATH);
    await saveEquipmentConnection(request, 'ROBOT-02', second.port);
    second.put(
      SECOND_PATH,
      robotJson({ hoursAgo: 1, fields: { harvestCount: 7, statusCode: 'RUNNING' } }),
    );
  }

  test('一方のサーバーが停止していても、もう一方の設備のファイルは取り込まれる（一部成功）。SC-11 の設備ごとの表で、失敗した設備は失敗、成功した設備は成功。再試行は、失敗した設備のファイルだけにする', async ({
    page,
    request,
  }, testInfo) => {
    await prepareTwoServers(request);
    second.faults.set({ mode: 'DOWN' });

    // 定期の取り込み（ジョブ）。取り込めた設備があるため、一部成功。ROBOT-01 のファイルは、取り込まれる
    expect(await runIngestionJob(request, 'robot')).toMatchObject({
      result: 'PARTIAL',
      filesProcessed: 1,
      recordCount: 2,
    });
    await openIngestion(page);
    await expect(equipmentResult(page, 'ROBOT-01')).toHaveText('成功');
    await expect(equipmentResult(page, 'ROBOT-02')).toHaveText('失敗');
    await expect(equipmentData(page, 'ROBOT-01')).toHaveText('2026/10/09 12:00:00');
    await expect(equipmentData(page, 'ROBOT-02')).toHaveText('—');
    // 失敗の設備のログは、設備ごと。理由（エラー内容の欄）は、固定の文言（接続先・ファイルのパスを含まない）。
    // 行には、設備のファイルのパス（現在の設定）を、設備の列に示す。接続先のホスト名は、行のどこにも示さない
    await showIngestionLogs(page);
    const failure = logRows(page).filter({ hasText: SECOND_ROBOT_NAME });
    await expect(failure).toHaveCount(1);
    await expect(failure).toHaveAttribute('data-result', 'FAILURE');
    await expect(failure).toContainText('ファイルサーバーに接続できません');
    await expect(failure).not.toContainText('127.0.0.1');
    await expect(failure.locator('td').nth(8)).not.toContainText(SECOND_PATH);
    await expect(failure.getByTestId('ingestion-log-path')).toHaveText(
      `ファイルのパス（現在の設定）: ${SECOND_PATH}`,
    );
    await expect(logRows(page).filter({ hasText: '収穫ロボット1' }).first()).toHaveAttribute(
      'data-result',
      'SUCCESS',
    );
    // 再試行（最大 3 回）は、失敗した設備のファイルだけ。成功した設備のファイルは、取り直さない
    const logs = await apiOk<{ items: { equipmentId?: string; attempts: number }[] }>(
      request,
      'GET',
      '/ingestion/logs',
    );
    expect(logs.items.find((item) => item.equipmentId === 'ROBOT-02')?.attempts).toBe(3);
    expect(second.requests.filter((item) => item.method === 'HEAD')).toHaveLength(3);
    const firstRequests = await fileServerRequests();
    expect(firstRequests.filter((item) => item.path === '/robot/first.json')).toEqual([
      { method: 'HEAD', path: '/robot/first.json' },
      { method: 'GET', path: '/robot/first.json' },
    ]);
    // ROBOT-01 のデータだけが、取り込み済みになる
    const observations = await apiOk<{ items: { equipmentId: string }[] }>(
      request,
      'GET',
      '/observations?source=AUTO_IMPORT&limit=100',
    );
    expect(new Set(observations.items.map((item) => item.equipmentId))).toEqual(
      new Set(['ROBOT-01']),
    );
    await shot(page, testInfo, 'uc08-isolated-failure');
  });

  test('失敗の通知は、取り込み元ごとに 1 件。失敗した設備の名前と、固定の理由を示す。停止が復旧したあとの取り込みで、止まっていた設備のファイルも取り込まれ、最終の実行は成功になる', async ({
    page,
    request,
  }) => {
    await prepareTwoServers(request);
    second.faults.set({ mode: 'DOWN' });
    await openIngestion(page);
    await runNow(page, 'robot');

    const failures = (await listNotifications(request)).filter(
      (item) => item.kind === 'INGESTION_FAILURE' && item.sourceId === 'robot',
    );
    expect(failures).toHaveLength(1);
    expect(failures[0]?.message).toContain(SECOND_ROBOT_NAME);
    expect(failures[0]?.message).toContain('ファイルサーバーに接続できません');
    expect(failures[0]?.message).not.toContain('収穫ロボット1');
    expect(failures[0]?.message).not.toContain('127.0.0.1');

    second.faults.set({ mode: 'UP' });
    const recovered = await runNow(page, 'robot');

    await expect(recovered).toContainText('取得しました（成功）');
    await expect(recovered).toContainText('ファイル 1 件、取り込み 2 件');
    await expect(equipmentResult(page, 'ROBOT-02')).toHaveText('成功');
    await expect(equipmentData(page, 'ROBOT-02')).toHaveText('2026/10/09 12:00:00');
    const observations = await apiOk<{ items: { equipmentId: string }[] }>(
      request,
      'GET',
      '/observations?source=AUTO_IMPORT&limit=100',
    );
    expect(new Set(observations.items.map((item) => item.equipmentId))).toEqual(
      new Set(['ROBOT-01', 'ROBOT-02']),
    );
  });

  test('すべての設備のサーバーが停止していると、取り込み元の失敗（失敗）になる', async ({
    page,
    request,
  }) => {
    await prepareTwoServers(request);
    second.faults.set({ mode: 'DOWN' });
    await setFileServerMode(request, 'DOWN');
    await openIngestion(page);

    const ran = await runNow(page, 'robot');

    await expect(ran).toContainText('取得しました（失敗）');
    await expect(equipmentResult(page, 'ROBOT-01')).toHaveText('失敗');
    await expect(equipmentResult(page, 'ROBOT-02')).toHaveText('失敗');
  });
});
