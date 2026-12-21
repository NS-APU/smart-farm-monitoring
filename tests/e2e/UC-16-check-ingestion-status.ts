/**
 * UC-16 取り込み・連携の状況を確認する（SC-11。FR-1.8、FR-8.3、NFR-6.4）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、取り込みのログを開く
 *               2. システムが、取り込みの日時、成功／失敗、取得件数、エラー内容を一覧で表示する
 *               3. 農作業者が、連携の結果（送信済み・失敗・保留）を確認する
 *   代替フロー  失敗や保留が続く場合は、農作業者が、設定の見直し（UC-15）や関係者への確認を行う（システム外）
 *   事後条件    農作業者が、取り込み・連携の状況を把握している
 *
 * 値の同値分割: 取り込みの結果（成功・一部成功・失敗（形式違い）・失敗（接続できない））、取り込み元の絞り込み（すべて・ロボット・環境センサー）、
 * 件数（0件・1ページ・複数ページ）、連携の結果（送信済み・保留・失敗）、連携キューの件数（待機・送信済み・保留・失敗）。
 * 関連するユースケース: UC-08・UC-09（取り込みの記録）、UC-11（連携の記録）、UC-15（設定の見直し）。
 */

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectTableScrollsInFrame } from './support/sort-header.ts';
import {
  GENERAL,
  ROBOT_ID,
  SENSOR_ID,
  VIEWER,
  addUser,
  advanceMinutes,
  alignBrowserClock,
  api,
  apiOk,
  goToMenu,
  openAs,
  prepareApp,
  robotJson,
  runJob,
  sensorJson,
  setMock,
} from './support/app.ts';
import {
  assignFilePath,
  placeFile,
  placeFixture,
  setFileServerMode,
} from './support/http-files.ts';
import {
  equipmentRow,
  federationRows,
  logRows,
  openSource,
  runEquipmentNow,
  sourceCard,
  testEquipmentConnection,
} from './support/ingestion.ts';
import { openConnectionSettings, openIngestion } from './support/pages.ts';
import { NOW, shot } from './support/viewpoint-scenarios.ts';

/** 取り込み状況の画面を開く。 */
async function openStatus(page: Page): Promise<void> {
  await alignBrowserClock(page);
  await openAs(page, '/settings/ingestion');
  await expect(page.getByRole('heading', { name: '取り込み状況', level: 1 })).toBeVisible();
}

/** 取り込みのログの画面を開く。`query` は、絞り込みの条件（URL のクエリ）。 */
async function openLogs(page: Page, query = ''): Promise<void> {
  await alignBrowserClock(page);
  await openAs(page, `/settings/ingestion/logs${query}`);
  await expect(page.getByRole('heading', { name: '取り込みのログ', level: 1 })).toBeVisible();
}

/** 農業情報基盤連携の画面を開く。 */
async function openFederationPage(page: Page): Promise<void> {
  await alignBrowserClock(page);
  await openAs(page, '/settings/ingestion/federation');
  await expect(page.getByRole('heading', { name: '農業情報基盤連携', level: 1 })).toBeVisible();
}

async function runIngestionApi(
  request: Parameters<typeof prepareApp>[0],
  sourceId: 'robot' | 'environment-sensor',
): Promise<void> {
  const response = await api(request, 'POST', `/ingestion/${sourceId}/run`);
  expect(response.status()).toBe(202);
}

/**
 * 新しいデータになるファイルを置く（取り込みのログは、新しいデータがあった実行・失敗だけ残す。空振りは残さない）。
 * 値を変えると、変わった観測値になり、ログが 1 件増える。
 * 同じ名前のファイルを、内容だけ変えて、置き直す（HTTP は、1 設備 = 1 ファイル。同じパスの上書き）。
 */
async function placeNewData(
  request: APIRequestContext,
  sourceId: 'robot' | 'environment-sensor',
  value: number,
): Promise<void> {
  if (sourceId === 'robot') {
    await placeFile(
      request,
      'robot',
      'new.json',
      robotJson({ hoursAgo: 1, fields: { harvestCount: value } }),
    );
    return;
  }
  await placeFile(
    request,
    'environment-sensor',
    'new.json',
    sensorJson({
      hoursAgo: 1,
      temperature: 20 + value,
      humidity: 60,
      illuminance: 30000,
      co2: 900,
    }),
  );
}

const queueCount = (page: Page, status: string) =>
  page.getByTestId(`queue-${status}`).locator('strong');

test.describe('基本フロー: 取り込みのログを開き、日時・成功／失敗・取得件数・エラー内容を確認する', () => {
  test('取り込みのログを新しい順に一覧表示し、日時・取り込み元・結果・ファイル数・取得件数・読み取れなかった数・エラー内容を示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await placeFixture(request, 'environment-sensor', 'environment-sensor/sensor-sample-001.json');
    await runIngestionApi(request, 'robot');
    await advanceMinutes(request, 15);
    await runIngestionApi(request, 'environment-sensor');

    await openLogs(page);

    const logs = page.getByTestId('ingestion-logs');
    await expect(logs.getByRole('columnheader')).toHaveText([
      '日時',
      '取り込み元',
      '設備',
      '結果',
      'ファイル数',
      '取得件数',
      '読み取れなかった数',
      '削除済みの設備',
      'エラー内容',
      '取得したデータ',
    ]);
    await expect(logRows(page)).toHaveCount(2);
    // 新しい順: 環境センサー（15分後）→ ロボット
    await expect(logRows(page).nth(0)).toContainText('2026/10/09 12:15:00');
    await expect(logRows(page).nth(0)).toContainText('環境センサーデータ');
    await expect(logRows(page).nth(0)).toContainText('一部成功');
    await expect(logRows(page).nth(0).locator('td').nth(5)).toHaveText('3');
    await expect(logRows(page).nth(0).locator('td').nth(6)).toHaveText('1');
    await expect(logRows(page).nth(1)).toContainText('ロボットデータ');
    await expect(logRows(page).nth(1)).toContainText('成功');
    await expect(logRows(page).nth(1).locator('td').nth(4)).toHaveText('1');
    await expect(logRows(page).nth(1).locator('td').nth(5)).toHaveText('7');
    await expect(logRows(page).nth(1).locator('td').nth(8)).toHaveText('—');
    await shot(page, testInfo, 'uc16-logs');
    // 取り込み元ごとの最終の実行は、取り込み元のカードではなく、設備の行の「最終の実行（結果）」で確かめる（取り込み元はタブで切り替える）。
    // 最終の実行の日時・結果と、最後にデータが取れた日時（「最終の成功」は、廃止）。取り込み状況の画面
    await openStatus(page);
    await expect(
      equipmentRow(page, ROBOT_ID).locator('td[data-label="最終の実行（結果）"]'),
    ).toContainText('2026/10/09 12:00:00');
    await expect(page.getByTestId(`equipment-result-${ROBOT_ID}`)).toHaveText('成功');
    await expect(page.getByTestId(`equipment-data-${ROBOT_ID}`)).toHaveText('2026/10/09 12:00:00');
    await expect(sourceCard(page, 'robot').getByText('最終の成功')).toHaveCount(0);
    await openSource(page, 'environment-sensor');
    await expect(
      equipmentRow(page, SENSOR_ID).locator('td[data-label="最終の実行（結果）"]'),
    ).toContainText('2026/10/09 12:15:00');
    await expect(page.getByTestId(`equipment-result-${SENSOR_ID}`)).toHaveText('一部成功');
    await expect(page.getByTestId(`equipment-data-${SENSOR_ID}`)).toHaveText('2026/10/09 12:15:00');
  });

  test('取り込みのログ・連携の記録がなければ、その旨を、それぞれの画面に表示する（連携は、連携キューの件数〔待機〕も）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);

    await openLogs(page);
    await expect(page.getByTestId('ingestion-logs-empty')).toHaveText(
      '取り込みのログはありません。',
    );

    await openFederationPage(page);
    await expect(page.getByTestId('federation-logs-empty')).toHaveText('連携の記録はありません。');
    await expect(queueCount(page, 'PENDING')).toHaveText('0');
  });

  test('各画面の「最新の状況を読み込む」で、ログ・連携の記録を読み直す', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await openLogs(page);
    await expect(logRows(page)).toHaveCount(0);

    await runIngestionApi(request, 'robot');
    await runJob(request, 'JB-03');
    await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
    await expect(logRows(page)).toHaveCount(1);

    await openFederationPage(page);
    await expect(federationRows(page)).toHaveCount(1);
    await runIngestionApi(request, 'robot');
    await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
    await expect(federationRows(page).first()).toBeVisible();
  });

  test('画面を開いたままでも、一定の間隔で、取り込みのログを読み直す（再読み込みせずに、新しい取り込みが20秒以内に反映される）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openLogs(page);
    await expect(logRows(page)).toHaveCount(0);

    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await runIngestionApi(request, 'robot');

    await expect(logRows(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(logRows(page).first()).toContainText('ロボットデータ');
  });

  test('参照のみの利用者（閲覧者）も、取り込みのログと連携の記録を確認できる（設定の操作は表示しない）', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await addUser(request, VIEWER);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await runIngestionApi(request, 'robot');
    await runJob(request, 'JB-03');
    await alignBrowserClock(page);

    await openAs(page, '/settings/ingestion/logs', VIEWER);

    await expect(page.getByRole('heading', { name: '取り込みのログ', level: 1 })).toBeVisible();
    await expect(logRows(page)).toHaveCount(1);
    await expect(logRows(page).first().locator('.log-result')).toHaveText('成功');
    await page.goto('/settings/ingestion/federation');
    await expect(page.getByRole('heading', { name: '農業情報基盤連携', level: 1 })).toBeVisible();
    await expect(federationRows(page)).toHaveCount(1);
    await expect(federationRows(page).first().locator('.log-result')).toHaveText('送信済み');
    // 取り込み状況は、設定の操作を表示しない（参照のみ）
    await page.goto('/settings/ingestion');
    await expect(page.getByRole('heading', { name: '取り込み状況', level: 1 })).toBeVisible();
    await expect(page.getByTestId('permission-notice')).toBeVisible();
    await expect(page.getByRole('button', { name: /即時取得/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /接続テスト/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '設定を保存' })).toHaveCount(0);
    await shot(page, testInfo, 'uc16-viewer');
  });
});

test.describe('取り込みの結果の同値分割（成功・一部成功・失敗）', () => {
  const partitions: readonly {
    name: string;
    sourceId: 'robot' | 'environment-sensor';
    fixture: string;
    result: string;
    files: string;
    records: string;
    rejected: string;
    error: string;
  }[] = [
    {
      name: '成功（正常なロボットデータ）',
      sourceId: 'robot',
      fixture: 'robot/robot-sample-001.json',
      result: '成功',
      files: '1',
      records: '7',
      rejected: '0',
      error: '—',
    },
    {
      name: '一部成功（一部の記録が不正なロボットデータ）',
      sourceId: 'robot',
      fixture: 'robot/robot-sample-002-partial.json',
      result: '一部成功',
      files: '1',
      records: '3',
      rejected: '3',
      error:
        '取り込めなかった記録: 値が不正 2件、値がない 1件。設定した項目がファイルに見つかりません: harvestSecondsPerFruit',
    },
    {
      name: '失敗（形式違い: 壊れた JSON）',
      sourceId: 'robot',
      fixture: 'robot/robot-sample-003-broken.json',
      result: '失敗',
      files: '1',
      records: '0',
      rejected: '1',
      error: '1件のファイルを取り込めませんでした',
    },
    {
      name: '失敗（形式違い: 構造の違う JSON）',
      sourceId: 'environment-sensor',
      fixture: 'environment-sensor/sensor-sample-003-bad-structure.json',
      result: '失敗',
      files: '1',
      records: '0',
      rejected: '1',
      error: '1件のファイルを取り込めませんでした',
    },
    {
      name: '一部成功（不正な値を含む JSON）',
      sourceId: 'environment-sensor',
      fixture: 'environment-sensor/sensor-sample-002-invalid.json',
      result: '一部成功',
      files: '1',
      records: '2',
      rejected: '2',
      error: '取り込めなかった記録: 値が不正 2件',
    },
  ];

  for (const item of partitions) {
    test(`${item.name}: ログに、結果・件数・エラー内容を記録する`, async ({ page, request }) => {
      await prepareApp(request);
      await placeFixture(request, item.sourceId, item.fixture);
      await runIngestionApi(request, item.sourceId);

      await openLogs(page);

      const row = logRows(page).first();
      await expect(row.locator('.log-result')).toHaveText(item.result);
      await expect(row.locator('td').nth(4)).toHaveText(item.files);
      await expect(row.locator('td').nth(5)).toHaveText(item.records);
      await expect(row.locator('td').nth(6)).toHaveText(item.rejected);
      await expect(row.locator('td').nth(8)).toHaveText(item.error);
    });
  }

  test('失敗（ファイルサーバーに接続できない）: エラー内容に、接続できなかった旨を示す（内部情報は含めない）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await setFileServerMode(request, 'DOWN');
    await runIngestionApi(request, 'robot');

    await openLogs(page);

    const row = logRows(page).first();
    await expect(row.locator('.log-result')).toHaveText('失敗');
    await expect(row.locator('td').nth(8)).toHaveText('ファイルサーバーに接続できませんでした');
    await expect(row).not.toContainText('test-result');
    // 設備ごとの表（取り込み状況の画面）: 接続できなかった設備の最終の実行は失敗。データは、まだ取れていない
    await openStatus(page);
    await expect(page.getByTestId(`equipment-result-${ROBOT_ID}`)).toHaveText('失敗');
    await expect(page.getByTestId(`equipment-data-${ROBOT_ID}`)).toHaveText('—');
  });
});

test.describe('失敗の行に、設備名と、その設備のファイルのパスを示す（管理者のみ。SC-11-6 の残り）', () => {
  const BROKEN_PATH = '/robot/robot-sample-003-broken.json';

  test('失敗の行に、設備名と、設備のファイルのパス（現在の設定）を示す。接続先のホスト名は示さない。成功の行には、ファイルのパスを示さない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await placeNewData(request, 'robot', 1);
    await runIngestionApi(request, 'robot');
    await placeFixture(request, 'robot', 'robot/robot-sample-003-broken.json', { reassign: true });
    await advanceMinutes(request, 15);
    await runIngestionApi(request, 'robot');

    await openLogs(page);

    const failure = logRows(page).filter({ has: page.locator('.log-result-failure') });
    await expect(failure).toHaveCount(1);
    const equipmentCell = failure.locator('td').nth(2);
    await expect(equipmentCell).toContainText('収穫ロボット1');
    await expect(failure.getByTestId('ingestion-log-path')).toHaveText(
      `ファイルのパス（現在の設定）: ${BROKEN_PATH}`,
    );
    await expect(failure).not.toContainText('127.0.0.1');
    // 成功の行は、設備名だけ
    const success = logRows(page).filter({ has: page.locator('.log-result-success') });
    await expect(success.locator('td').nth(2)).toHaveText('収穫ロボット1');
    await expect(success.getByTestId('ingestion-log-path')).toHaveCount(0);
    await shot(page, testInfo, 'uc16-failure-file-path');
  });

  test('設備のファイルのパスを変えると、失敗の行は、現在のファイルのパスを示す。設備を削除すると、「（削除済みの設備）」と示す（識別子・ファイルのパスは示さない）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-003-broken.json');
    await runIngestionApi(request, 'robot');
    await openLogs(page);
    const failure = logRows(page).first();
    await expect(failure.getByTestId('ingestion-log-path')).toHaveText(
      `ファイルのパス（現在の設定）: ${BROKEN_PATH}`,
    );

    await assignFilePath(request, ROBOT_ID, '/robot/moved.json');
    await page.reload();
    await expect(logRows(page).first().getByTestId('ingestion-log-path')).toHaveText(
      'ファイルのパス（現在の設定）: /robot/moved.json',
    );

    await apiOk(request, 'DELETE', `/equipment/${ROBOT_ID}`);
    await page.reload();
    const deleted = logRows(page).first().locator('td').nth(2);
    await expect(deleted).toHaveText('（削除済みの設備）');
    await expect(logRows(page).first()).not.toContainText(ROBOT_ID);
    await expect(page.getByTestId('ingestion-log-path')).toHaveCount(0);
  });

  test('一般ユーザーには、失敗の行にも、設備のファイルのパス・失敗の理由は示さない（閲覧できるハウスの名前・結果だけ）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-003-broken.json');
    await runIngestionApi(request, 'robot');
    await addUser(request, GENERAL);
    await apiOk(request, 'PUT', '/facility-access/HOUSE-01', { userIds: [GENERAL.userId] });
    await alignBrowserClock(page);
    await openAs(page, '/settings/ingestion', GENERAL);

    const failure = page.getByTestId('facility-ingestion-row').first();
    await expect(failure).toContainText('ハウス1');
    await expect(failure).toContainText('失敗');
    await expect(page.getByTestId('facility-ingestion')).not.toContainText(BROKEN_PATH);
    await expect(page.getByTestId('facility-ingestion')).not.toContainText('ファイルのパス');
    await expect(page.getByTestId('ingestion-log-path')).toHaveCount(0);
  });
});

test.describe('ログの絞り込み（設備・結果・期間）と、ページ分割（20件ごと）', () => {
  test('設備・結果・期間（日本時間の日付）で絞り込める。条件は URL に反映され、再読み込みで保持される。設備を選ぶと、その設備の取り込み元の、設備に結びつかない失敗（接続できない）も示す', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeNewData(request, 'robot', 1);
    await runIngestionApi(request, 'robot');
    await placeNewData(request, 'environment-sensor', 1);
    await runIngestionApi(request, 'environment-sensor');
    await placeNewData(request, 'environment-sensor', 2);
    await runIngestionApi(request, 'environment-sensor');
    // ファイルサーバーに接続できない失敗は、設備に結びつかない（ロボットの取り込み元単位のログ）
    await setFileServerMode(request, 'DOWN');
    await runIngestionApi(request, 'robot');
    await openLogs(page);
    await expect(logRows(page)).toHaveCount(4);
    const logs = page.getByTestId('ingestion-logs');
    const equipment = logs.getByLabel('設備', { exact: true });

    // 設備: センサーのログ 2 件。ロボットのログ 1 件 + ロボットの取り込み元の失敗 1 件
    await equipment.selectOption({ label: '環境センサー1' });
    await expect(logRows(page)).toHaveCount(2);
    await expect(page).toHaveURL(/equipment=SENSOR-01/);
    await equipment.selectOption({ label: '収穫ロボット1' });
    await expect(logRows(page)).toHaveCount(2);
    // 結果: 失敗（接続できない 1 件）。成功（設備のログ 1 件）
    await logs.getByLabel('結果', { exact: true }).selectOption('FAILURE');
    await expect(logRows(page)).toHaveCount(1);
    await expect(logRows(page).first()).toContainText('ファイルサーバーに接続できませんでした');
    await expect(page).toHaveURL(/result=FAILURE/);
    await logs.getByLabel('結果', { exact: true }).selectOption('SUCCESS');
    await expect(logRows(page)).toHaveCount(1);
    await expect(logRows(page).first().locator('td').nth(2)).toHaveText('収穫ロボット1');
    await page.reload();
    await expect(equipment).toHaveValue('ROBOT-01');
    await expect(logs.getByLabel('結果', { exact: true })).toHaveValue('SUCCESS');
    await expect(logRows(page)).toHaveCount(1);

    // 期間（日本時間の日付。ログは、すべて 2026/10/09）
    await logs.getByLabel('結果', { exact: true }).selectOption('');
    await equipment.selectOption('');
    await logs.getByLabel('期間（開始日）').fill('2026-10-09');
    await logs.getByLabel('期間（終了日）').fill('2026-10-09');
    await expect(logRows(page)).toHaveCount(4);
    // 開始日が終了日より後なら、案内を示し、一覧は示さない（空の表示ではない）
    await logs.getByLabel('期間（開始日）').fill('2026-10-10');
    await expect(page.getByTestId('period-order-notice')).toHaveText(
      '開始日は、終了日以前にしてください。',
    );
    await expect(logRows(page)).toHaveCount(0);
    await expect(page.getByTestId('ingestion-logs-empty')).toHaveCount(0);
    // 開始日を直すと、案内は消え、一覧が戻る
    await logs.getByLabel('期間（開始日）').fill('2026-10-09');
    await expect(page.getByTestId('period-order-notice')).toHaveCount(0);
    await expect(logRows(page)).toHaveCount(4);
    // ログのない期間（開始日 ≦ 終了日）は、空の表示
    await logs.getByLabel('期間（終了日）').fill('2026-10-10');
    await expect(logRows(page)).toHaveCount(4);
    await logs.getByLabel('期間（開始日）').fill('2026-10-10');
    await expect(page.getByTestId('ingestion-logs-empty')).toBeVisible();
    await logs.getByLabel('期間（開始日）').fill('');
    await logs.getByLabel('期間（終了日）').fill('2026-10-08');
    await expect(page.getByTestId('ingestion-logs-empty')).toBeVisible();
    await expect(page).toHaveURL(/to=2026-10-08/);
  });

  test('適用中の条件の数を示し、条件のクリアで、ログの条件（設備・結果・期間）をすべて初期値に戻す（SC-07-3）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeNewData(request, 'robot', 1);
    await runIngestionApi(request, 'robot');
    await placeNewData(request, 'environment-sensor', 1);
    await runIngestionApi(request, 'environment-sensor');
    await openLogs(page);
    const logs = page.getByTestId('ingestion-logs');
    await expect(logRows(page)).toHaveCount(2);
    await expect(logs.getByTestId('filter-active-count')).toHaveCount(0);

    await logs.getByLabel('設備', { exact: true }).selectOption({ label: '環境センサー1' });
    await logs.getByLabel('結果', { exact: true }).selectOption('SUCCESS');
    await logs.getByLabel('期間（開始日）').fill('2026-10-09');

    await expect(logs.getByTestId('filter-active-count')).toHaveText('適用中の条件 3 件');
    await expect(logRows(page)).toHaveCount(1);

    await logs.getByRole('button', { name: '条件のクリア' }).click();

    await expect(logRows(page)).toHaveCount(2);
    await expect(logs.getByLabel('設備', { exact: true })).toHaveValue('');
    await expect(logs.getByLabel('結果', { exact: true })).toHaveValue('');
    await expect(logs.getByLabel('期間（開始日）')).toHaveValue('');
    await expect(logs.getByTestId('filter-active-count')).toHaveCount(0);
    await expect(page).not.toHaveURL(/equipment=|result=|from=/);
  });

  test('21件のログは、1ページ目に20件、2ページ目に1件を表示し、前後のページへ移動できる', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    for (let index = 0; index < 21; index += 1) {
      await placeNewData(request, 'robot', index + 1);
      await runIngestionApi(request, 'robot');
    }
    await openLogs(page);
    const logs = page.getByTestId('ingestion-logs');
    await expect(logRows(page)).toHaveCount(20);
    // 絞り込みと表は、別のパネル。PC 画面は、表のデータ行が枠の中でスクロールし、ヘッダー行は固定される（並べ替えの操作はない）
    await expect(logs.getByRole('region', { name: '検索' })).toBeVisible();
    await expect(logs.getByRole('region', { name: '取り込みのログ' })).toBeVisible();
    await expectTableScrollsInFrame(page);
    await expect(logs.locator('th .sort-button')).toHaveCount(0);
    await expect(logs.getByRole('button', { name: '前へ' })).toBeDisabled();
    await expect(logs.getByTestId('pager-range')).toHaveText('1〜20 件目');
    await shot(page, testInfo, 'uc16-page-1');

    await logs.getByRole('button', { name: '次へ' }).click();

    await expect(logRows(page)).toHaveCount(1);
    await expect(logs.getByTestId('pager-page')).toHaveText('2');
    await expect(logs.getByTestId('pager-range')).toHaveText('21〜21 件目');
    await expect(logs.getByRole('button', { name: '次へ' })).toBeDisabled();
    await logs.getByRole('button', { name: '前へ' }).click();
    await expect(logRows(page)).toHaveCount(20);
  });

  test('絞り込みの条件を変えると、1ページ目に戻る（2ページ目で絞り込んでも、2ページ目の位置を引き継がない）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    for (let index = 0; index < 21; index += 1) {
      await placeNewData(request, 'robot', index + 1);
      await runIngestionApi(request, 'robot');
    }
    await placeNewData(request, 'environment-sensor', 1);
    await runIngestionApi(request, 'environment-sensor');
    await openLogs(page);
    const logs = page.getByTestId('ingestion-logs');
    await logs.getByRole('button', { name: '次へ' }).click();
    await expect(logs.getByTestId('pager-page')).toHaveText('2');
    await expect(logRows(page)).toHaveCount(2);

    await logs.getByLabel('設備', { exact: true }).selectOption({ label: '環境センサー1' });

    await expect(logRows(page)).toHaveCount(1);
    await expect(logs.getByTestId('pager-page')).toHaveText('1');
    await expect(logRows(page).first()).toContainText('環境センサーデータ');
  });
});

test.describe('設備ごとの最終の実行（空振りは、ログに残さない）', () => {
  test('新しいデータがない実行は、ログを増やさず、設備ごとの最終の実行（日時・結果）だけを更新する。最後にデータが取れた日時は、そのまま', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeNewData(request, 'robot', 1);
    await runIngestionApi(request, 'robot');
    await advanceMinutes(request, 5);
    // 新しいファイルがない（空振り）
    await runIngestionApi(request, 'robot');

    await openLogs(page);
    await expect(logRows(page)).toHaveCount(1);

    await openStatus(page);
    const robot = page.getByTestId('equipment-run-ROBOT-01');
    await expect(robot).toContainText('収穫ロボット1');
    // 設備ごとの表は、列が増えたため、列の位置ではなく、列の見出し（data-label）で引く
    await expect(robot.locator('td[data-label="最終の実行（結果）"]')).toContainText(
      '2026/10/09 12:05:00',
    );
    await expect(page.getByTestId('equipment-result-ROBOT-01')).toHaveText('成功');
    await expect(robot.locator('td[data-label="最後にデータが取れた日時"]')).toHaveText(
      '2026/10/09 12:00:00',
    );
    await openSource(page, 'environment-sensor');
    await expect(
      page.getByTestId('equipment-run-SENSOR-01').locator('td[data-label="最終の実行（結果）"]'),
    ).toHaveText('まだ実行していません');
  });
});

test.describe('基本フロー 3: 連携の結果（送信済み・失敗・保留）を確認する', () => {
  /** 新しいデータのファイルを取り込んで、連携キューに積む（同じパスのファイルを、`value` の違う内容で、置き直す。HTTP は、1 設備 = 1 ファイル）。 */
  async function enqueueNewData(
    request: Parameters<typeof prepareApp>[0],
    value: number,
  ): Promise<void> {
    await placeFile(
      request,
      'robot',
      'new.json',
      robotJson({ hoursAgo: 1, fields: { harvestCount: value } }),
    );
    await runIngestionApi(request, 'robot');
  }

  test('連携が成功すると、「送信済み」を記録し、連携キューの送信済みの件数が増える', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await enqueueNewData(request, 5);
    await runJob(request, 'JB-03');

    await openFederationPage(page);

    await expect(federationRows(page)).toHaveCount(1);
    await expect(federationRows(page).first().locator('.log-result')).toHaveText('送信済み');
    await expect(queueCount(page, 'SENT')).not.toHaveText('0');
    await expect(queueCount(page, 'PENDING')).toHaveText('0');
    await expect(queueCount(page, 'HELD')).toHaveText('0');
    await shot(page, testInfo, 'uc16-federation-sent');
  });

  test('農業情報基盤が停止していると、「保留」を記録し、連携キューの保留の件数を示す。取り込みのログは、通常どおり記録する', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await setMock(request, 'federation', 'DOWN');
    await enqueueNewData(request, 5);
    await runJob(request, 'JB-03');

    await openFederationPage(page);

    await expect(federationRows(page).first().locator('.log-result')).toHaveText('保留');
    await expect(federationRows(page).first()).toContainText(
      '農業情報基盤が利用できないため、連携を保留しました',
    );
    await expect(queueCount(page, 'HELD')).not.toHaveText('0');
    await expect(queueCount(page, 'SENT')).toHaveText('0');
    // 連携の説明に、保留になる場合（停止中・接続先が未設定・無効）と、復旧後に送ること・期限を示す（SC-11-10）
    await expect(page.getByTestId('federation-section')).toContainText(
      '農業情報基盤が停止中、または接続先が未設定・無効のときも、保留になります',
    );
    await expect(page.getByTestId('federation-section')).toContainText('期限（既定 30 日）');
    await shot(page, testInfo, 'uc16-federation-held');
    // 取り込みのログは、通常どおり記録する（取り込みのログの画面）
    await openLogs(page);
    await expect(logRows(page).first().locator('.log-result')).toHaveText('成功');
  });

  test('農業情報基盤が受け付けないと、「失敗」を記録し、連携キューの失敗の件数を示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await setMock(request, 'federation', 'REJECT');
    await enqueueNewData(request, 5);
    await runJob(request, 'JB-03');

    await openFederationPage(page);

    await expect(federationRows(page).first().locator('.log-result')).toHaveText('失敗');
    await expect(federationRows(page).first()).toContainText('農業情報基盤への連携に失敗しました');
    await expect(queueCount(page, 'FAILED')).not.toHaveText('0');
    await shot(page, testInfo, 'uc16-federation-failed');
  });

  test('保留が続いた後、復旧すると、保留していた項目をすべて送り、「送信済み」を記録する（保留の件数は 0 になる）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await setMock(request, 'federation', 'DOWN');
    await enqueueNewData(request, 5);
    await runJob(request, 'JB-03');
    await advanceMinutes(request, 6);
    await runJob(request, 'JB-03');
    await setMock(request, 'federation', 'UP');
    await advanceMinutes(request, 11);

    await runJob(request, 'JB-03');

    await openFederationPage(page);
    await expect(federationRows(page)).toHaveCount(3);
    await expect(federationRows(page).nth(0).locator('.log-result')).toHaveText('送信済み');
    await expect(federationRows(page).nth(1).locator('.log-result')).toHaveText('保留');
    await expect(federationRows(page).nth(2).locator('.log-result')).toHaveText('保留');
    await expect(queueCount(page, 'HELD')).toHaveText('0');
    await expect(queueCount(page, 'SENT')).not.toHaveText('0');
  });

  test('連携の記録が21件あると、1ページ目に20件、2ページ目に1件を表示する（1ページ 20 件）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await setMock(request, 'federation', 'DOWN');
    for (let index = 0; index < 21; index += 1) {
      // 連携の記録は、送る項目があるときだけ作られる。項目を積み、再試行の間隔（最大12時間）を過ぎてから、送る
      await enqueueNewData(request, 10 + index);
      await advanceMinutes(request, 721);
      await runJob(request, 'JB-03');
    }

    await openFederationPage(page);

    const section = page.getByTestId('federation-section');
    await expect(federationRows(page)).toHaveCount(20);
    // PC 画面は、連携の結果の表のデータ行が枠の中でスクロールし、ヘッダー行は固定される
    await expectTableScrollsInFrame(page);
    await section.getByRole('button', { name: '次へ' }).click();
    await expect(federationRows(page)).toHaveCount(1);
    await expect(section.getByTestId('pager-page')).toHaveText('2');
  });
});

test.describe('代替フロー: 失敗や保留が続く場合は、設定の見直し（UC-15）へ進める', () => {
  test('取り込み・連携の状況の画面から、設備ごとの「接続設定」（SC-10 のダイアログ）へのリンクで、自動取り込みの有効／無効・接続を見直せる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await setFileServerMode(request, 'DOWN');
    await runIngestionApi(request, 'robot');
    await openLogs(page);
    await expect(logRows(page).first().locator('.log-result')).toHaveText('失敗');
    await openStatus(page);

    // 取り込み元のカードには、自動取り込みの有効／無効の操作はない（設備ごとの「接続設定」で見直す。リンクの名前に、設備名を含む）
    await expect(sourceCard(page, 'robot').getByLabel('自動取り込みを有効にする')).toHaveCount(0);
    await expect(page.getByTestId(`equipment-auto-${ROBOT_ID}`)).toHaveText('有効');
    await expect(page.getByRole('link', { name: '収穫ロボット1の接続設定' })).toBeVisible();
    await page.getByTestId(`equipment-configure-${ROBOT_ID}`).click();
    await expect(page).toHaveURL(/\/settings\/equipment\?connect=ROBOT-01$/);
    await expect(page.getByTestId('equipment-connection')).toBeVisible();
    await expect(page.getByTestId('connection-auto-ingest')).toBeChecked();
    await page.getByTestId('connection-auto-ingest').uncheck();
    await page
      .getByTestId('connection-settings')
      .getByRole('button', { name: '保存', exact: true })
      .click();

    await expect(page.getByTestId('equipment-notice')).toHaveText('接続設定を保存しました。');
    await goToMenu(page, '取り込み状況');
    await page.reload();
    await expect(page.getByTestId(`equipment-auto-${ROBOT_ID}`)).toHaveText('無効（手動のみ）');
    await openSource(page, 'environment-sensor');
    await expect(page.getByTestId(`equipment-auto-${SENSOR_ID}`)).toHaveText('有効');
  });

  test('メニューの「取り込み状況」「取り込みのログ」「農業情報基盤連携」から、それぞれの画面を開ける', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await alignBrowserClock(page);
    await openAs(page, '/');

    await goToMenu(page, '取り込み状況');
    await expect(page).toHaveURL(/\/settings\/ingestion$/);
    await expect(page.getByTestId('source-robot')).toBeVisible();

    await goToMenu(page, '取り込みのログ');
    await expect(page).toHaveURL(/\/settings\/ingestion\/logs$/);
    await expect(page.getByTestId('ingestion-logs')).toBeVisible();

    await goToMenu(page, '農業情報基盤連携');
    await expect(page).toHaveURL(/\/settings\/ingestion\/federation$/);
    await expect(page.getByTestId('federation-section')).toBeVisible();
  });
});

test.describe('ハウス別の記録（一般ユーザー向け。ADR-0013。FR-9.8）', () => {
  test('一般ユーザーには、割り当てたハウスの取り込み・連携の記録だけを示す。設定・接続先・失敗の理由・連携キューの件数は、示さない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'HOUSE-02',
      equipmentType: 'FACILITY',
      name: 'ハウス2',
    });
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await runIngestionApi(request, 'robot');
    await runJob(request, 'JB-03');
    await addUser(request, GENERAL);
    await apiOk(request, 'PUT', '/facility-access/HOUSE-01', { userIds: [GENERAL.userId] });
    await alignBrowserClock(page);
    await openAs(page, '/', GENERAL);

    // メニューには、取り込み状況（取り込みの参照権限が必要）はなく、取り込みのログ・農業情報基盤連携だけがある
    await expect(
      page
        .getByRole('navigation', { name: 'メニュー' })
        .getByRole('link', { name: '取り込み状況' }),
    ).toHaveCount(0);
    await goToMenu(page, '取り込みのログ');

    await expect(page).toHaveURL(/\/settings\/ingestion\/logs$/);
    await expect(page.getByRole('heading', { name: '取り込みのログ', level: 1 })).toBeVisible();
    const ingestion = page.getByTestId('facility-ingestion-row');
    await expect(ingestion.first()).toContainText('ハウス1');
    await expect(ingestion.first()).toContainText('ロボットデータ');
    await expect(ingestion.first()).toContainText('成功');
    await shot(page, testInfo, 'uc16-facility-logs');
    await goToMenu(page, '農業情報基盤連携');
    await expect(page).toHaveURL(/\/settings\/ingestion\/federation$/);
    await expect(page.getByRole('heading', { name: '農業情報基盤連携', level: 1 })).toBeVisible();
    await expect(page.getByTestId('facility-federation-row').first()).toContainText('ハウス1');
    // 管理者向けの内容（設定・接続先・認証情報・エラー内容・連携キューの件数）は、示さない
    await expect(page.getByTestId('source-robot')).toHaveCount(0);
    await expect(page.getByTestId('federation-queue')).toHaveCount(0);
    await expect(page.getByTestId('ingestion-logs')).toHaveCount(0);
    await expect(page.getByText('認証情報')).toHaveCount(0);

    // 割り当てを別のハウスに変えると、記録は示さない（すぐに反映される）
    await apiOk(request, 'PUT', '/facility-access/HOUSE-01', { userIds: [] });
    await apiOk(request, 'PUT', '/facility-access/HOUSE-02', { userIds: [GENERAL.userId] });
    await page.reload();
    // 連携は、ハウス 2 の評価の分だけ（ハウス 1 の記録は、示さない）
    await expect(page.getByTestId('facility-federation-row').first()).toContainText('ハウス2');
    await expect(page.getByTestId('facility-federation').getByText('ハウス1')).toHaveCount(0);
    await goToMenu(page, '取り込みのログ');
    await expect(page.getByTestId('facility-ingestion-empty')).toHaveText(
      '閲覧できるハウスの取り込みの記録はありません。',
    );
  });
});

test.describe('設備ごとの接続と状況の表（SC-11。ADR-0026）', () => {
  interface SettingsResponse {
    sources: {
      sourceId: string;
      equipment: { equipmentId: string; staleThresholdMinutes?: number }[];
    }[];
  }

  /** 設備ごとの、「停止中」の基準（分。サーバーが返す、ダッシュボードの「データが古い」と同じ基準）。 */
  async function thresholdOf(
    request: APIRequestContext,
    sourceId: string,
    equipmentId: string,
  ): Promise<number> {
    const settings = await apiOk<SettingsResponse>(request, 'GET', '/ingestion/settings');
    const threshold = settings.sources
      .find((source) => source.sourceId === sourceId)
      ?.equipment.find((item) => item.equipmentId === equipmentId)?.staleThresholdMinutes;
    if (threshold === undefined) {
      throw new Error(`テストの前提: 停止中の基準がある: ${equipmentId}`);
    }
    return threshold;
  }

  /** 設備の接続を、API で保存する（HTTP。ポートは、指定）。 */
  async function connect(
    request: APIRequestContext,
    equipmentId: string,
    port: number,
    authMethod: 'NONE' | 'BASIC' = 'NONE',
  ): Promise<void> {
    await apiOk(request, 'PUT', `/ingestion/equipment/${equipmentId}/connection`, {
      connection: { type: 'HTTP', protocol: 'HTTP', host: '127.0.0.1', port, authMethod },
    });
  }

  interface ConnectionSettingsResponse {
    sources: {
      sourceId: string;
      equipment: {
        equipmentId: string;
        sourceFilePath?: string;
        connection?: { host: string; port: number; authMethod: string };
        credentials: { state: string };
      }[];
    }[];
  }

  test('設備ごとの表は、設備・自動取り込み・最終の実行（結果）・最後にデータが取れた日時・操作の 5 列だけ。ファイルのパス・接続先・認証情報の列はなく、PC 幅では、表の枠に横スクロールが出ない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await assignFilePath(request, ROBOT_ID, '/robot/status.json');
    await connect(request, ROBOT_ID, 18080, 'BASIC');
    await assignFilePath(request, SENSOR_ID, '/environment-sensor/status.json');
    await page.setViewportSize({ width: 1280, height: 720 });

    await openStatus(page);

    for (const sourceId of ['robot', 'environment-sensor'] as const) {
      await openSource(page, sourceId);
      const frame = page.getByTestId(`equipment-table-${sourceId}`);
      await expect(frame).toHaveClass(/list-table-scroll/);
      await expect(frame.getByRole('columnheader')).toHaveText([
        '設備',
        '自動取り込み',
        '最終の実行（結果）',
        '最後にデータが取れた日時',
        '操作',
      ]);
      // 設定の内容（ファイルのパス・接続先・認証情報）は、列に出さない（設備の「接続設定」のダイアログと API で確かめる）
      for (const label of ['ファイルのパス', '接続先', '認証情報']) {
        await expect(frame.getByRole('columnheader', { name: label })).toHaveCount(0);
      }
      await expect(page.getByTestId(/^equipment-(path|target|credentials|origin)-/)).toHaveCount(0);
      // 列が 5 つなので、PC 幅（1280px）では、枠に横スクロールが出ない。データ行は、枠の中でスクロールできる（ヘッダー行は固定）
      const metrics = await frame.evaluate((node) => ({
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
        overflowY: getComputedStyle(node).overflowY,
        clientHeight: node.clientHeight,
        viewportHeight: window.innerHeight,
      }));
      expect(metrics.scrollWidth, '表の枠は、横にスクロールしない').toBeLessThanOrEqual(
        metrics.clientWidth + 1,
      );
      expect(metrics.overflowY).toBe('auto');
      expect(metrics.clientHeight).toBeLessThanOrEqual(metrics.viewportHeight * 0.7 + 1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
    await openSource(page, 'robot');
    await expect(equipmentRow(page, ROBOT_ID)).toContainText('収穫ロボット1');
    await shot(page, testInfo, 'uc16-equipment-table');
  });

  test('設備のファイルのパス・接続先・認証情報の状態は、API と設備の「接続設定」のダイアログで確かめる（認証情報の値は示さない）。接続のない設備は、接続が未設定である旨を示す', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // ロボット: 設備ごとの接続（Basic 認証。認証情報は未設定）。センサー: ファイルのパスだけ（接続は未設定）
    await assignFilePath(request, ROBOT_ID, '/robot/status.json');
    await connect(request, ROBOT_ID, 18080, 'BASIC');
    await assignFilePath(request, SENSOR_ID, '/environment-sensor/status.json');

    // API: 設備ごとのファイルのパス・接続先（ホスト名・ポート・認証方式）・認証情報の状態
    const settings = await apiOk<ConnectionSettingsResponse>(request, 'GET', '/ingestion/settings');
    const findItem = (sourceId: string, equipmentId: string) =>
      settings.sources
        .find((source) => source.sourceId === sourceId)
        ?.equipment.find((item) => item.equipmentId === equipmentId);
    const robot = findItem('robot', ROBOT_ID);
    expect(robot?.sourceFilePath).toBe('/robot/status.json');
    expect(robot?.connection).toMatchObject({
      host: '127.0.0.1',
      port: 18080,
      authMethod: 'BASIC',
    });
    expect(robot?.credentials.state).toBe('NOT_CONFIGURED');
    expect(JSON.stringify(robot)).not.toMatch(/password|secret/i);
    // 接続のない設備は、接続先なし・認証情報「不要」
    const sensor = findItem('environment-sensor', SENSOR_ID);
    expect(sensor?.sourceFilePath).toBe('/environment-sensor/status.json');
    expect(sensor?.connection).toBeUndefined();
    expect(sensor?.credentials.state).toBe('NOT_REQUIRED');

    // ダイアログ: 接続先と認証情報の状態
    await openConnectionSettings(page, ROBOT_ID);
    const connection = page.getByTestId('equipment-connection');
    await expect(connection.getByLabel('ホスト名')).toHaveValue('127.0.0.1');
    await expect(connection.getByLabel('ポート番号')).toHaveValue('18080');
    await expect(page.getByTestId('equipment-credentials-status')).toHaveText('状態: 未設定');
    await openConnectionSettings(page, SENSOR_ID);
    await expect(page.getByTestId('equipment-connection-unset')).toBeVisible();
  });

  test('ファイルのパスを持たない設備は、「ファイルのパス未設定」を示し、「即時取得」を押せなくする。設備を削除して 0 台になった取り込み元は、その旨を示す', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openStatus(page);
    await expect(page.getByTestId(`equipment-nopath-${ROBOT_ID}`)).toHaveText(
      'ファイルのパス未設定',
    );
    // ファイルのパスがない設備の「即時取得」は、押せない
    await expect(page.getByTestId(`equipment-run-button-${ROBOT_ID}`)).toBeDisabled();
    await expect(page.getByTestId('equipment-empty-robot')).toHaveCount(0);

    await apiOk(request, 'DELETE', `/equipment/${ROBOT_ID}`);
    await page.reload();

    await expect(page.getByTestId('equipment-empty-robot')).toHaveText(
      '取り込みの対象の設備（ロボット・環境センサー）が登録されていません。',
    );
    await openSource(page, 'environment-sensor');
    await expect(equipmentRow(page, SENSOR_ID)).toBeVisible();
  });

  test('最後にデータが取れてから、設備ごとの基準（ダッシュボードの「データが古い」と同じ）を超えると、「停止中」を示す。データがまだない設備・自動取り込みを無効にした設備は、示さない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await placeNewData(request, 'robot', 1);
    await runIngestionApi(request, 'robot');
    const threshold = await thresholdOf(request, 'robot', ROBOT_ID);
    const lastData = NOW.getTime();

    // 基準の手前（基準の 1 分前）: 停止中ではない
    await alignBrowserClock(page, new Date(lastData + (threshold - 1) * 60_000));
    await openAs(page, '/settings/ingestion');
    await expect(equipmentRow(page, ROBOT_ID)).toBeVisible();
    await expect(page.getByTestId(`equipment-data-${ROBOT_ID}`)).toHaveText('2026/10/09 12:00:00');
    await expect(page.getByTestId(`equipment-stopped-${ROBOT_ID}`)).toHaveCount(0);

    // 基準を超える（基準の 1 分後）: 停止中。データがまだないセンサーは、示さない
    await alignBrowserClock(page, new Date(lastData + (threshold + 1) * 60_000));
    await page.reload();
    await expect(page.getByTestId(`equipment-stopped-${ROBOT_ID}`)).toHaveText('停止中');
    await expect(page.getByTestId(`equipment-stopped-${ROBOT_ID}`)).toHaveAttribute(
      'title',
      new RegExp(`基準（${String(threshold)} 分）を超えています`),
    );
    await openSource(page, 'environment-sensor');
    await expect(equipmentRow(page, SENSOR_ID)).toBeVisible();
    await expect(page.getByTestId(`equipment-stopped-${SENSOR_ID}`)).toHaveCount(0);
    await openSource(page, 'robot');
    await shot(page, testInfo, 'uc16-equipment-stopped');

    // 自動取り込みを無効にした設備は、停止中を判定しない（手動の運用。ダッシュボードの警告と同じ）。設備ごとの「接続設定」で外す
    await page.getByTestId(`equipment-configure-${ROBOT_ID}`).click();
    await expect(page.getByTestId('equipment-connection-loading')).toHaveCount(0);
    await page.getByTestId('connection-auto-ingest').uncheck();
    await page
      .getByTestId('connection-settings')
      .getByRole('button', { name: '保存', exact: true })
      .click();
    await expect(page.getByTestId('equipment-notice')).toHaveText('接続設定を保存しました。');
    await goToMenu(page, '取り込み状況');
    await expect(page.getByTestId(`equipment-auto-${ROBOT_ID}`)).toHaveText('無効（手動のみ）');
    await expect(page.getByTestId(`equipment-stopped-${ROBOT_ID}`)).toHaveCount(0);
  });

  test('「接続テスト」は、設備の「接続設定」のダイアログだけにある（設備ごとの表にはない）。表の「接続設定」は、そのダイアログへのリンク。ダイアログの接続テストは、その設備だけを確かめる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeNewData(request, 'robot', 1);
    await placeNewData(request, 'environment-sensor', 1);
    await openStatus(page);

    // 設備ごとの表には、接続テストのボタン・結果がない（どちらのタブにも）
    await expect(page.getByRole('button', { name: /接続テスト/ })).toHaveCount(0);
    await expect(page.getByTestId(/^equipment-test(-result)?-/)).toHaveCount(0);
    await openSource(page, 'environment-sensor');
    await expect(page.getByRole('button', { name: /接続テスト/ })).toHaveCount(0);
    await expect(page.getByTestId(/^equipment-test(-result)?-/)).toHaveCount(0);
    await expect(page.getByTestId(`equipment-configure-${SENSOR_ID}`)).toHaveAttribute(
      'href',
      `/settings/equipment?connect=${SENSOR_ID}`,
    );

    // 設備の「接続設定」のダイアログで、その設備の接続テストを行う
    const robotResult = await testEquipmentConnection(page, ROBOT_ID);

    await expect(robotResult).toHaveText('接続できました。');
    await expect(page.getByTestId('connection-settings-target')).toContainText(ROBOT_ID);
    // 取り込み状況へ戻っても、表には、接続テストの結果を示さない
    await openIngestion(page);
    await expect(page.getByTestId('equipment-connection-result')).toHaveCount(0);
    await expect(page.getByTestId(/^equipment-test(-result)?-/)).toHaveCount(0);
  });

  test('設備の行の「即時取得」は、その設備だけを取り込み、結果は、そのタブの結果の通知に示す', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeNewData(request, 'robot', 1);
    await openStatus(page);
    const button = page.getByTestId(`equipment-run-button-${ROBOT_ID}`);
    await expect(button).toHaveText('即時取得');
    await expect(button).toHaveAccessibleName('収穫ロボット1を即時取得');

    const result = await runEquipmentNow(page, 'robot', ROBOT_ID);

    await expect(result).toContainText('収穫ロボット1を取得しました（成功）');
    await expect(page.getByTestId(`equipment-result-${ROBOT_ID}`)).toHaveText('成功');
  });

  test('「最新の状況を読み込む」は、読み込み中を示し、終わると、読み込んだ時刻を通知する', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openStatus(page);
    const reload = page.getByTestId('ingestion-reload');
    const notice = page.getByTestId('ingestion-reload-result');
    await expect(notice).toHaveCount(0);

    // 読み込みを遅らせて、押している間の表示（読み込み中・操作できない）を確かめる
    await page.route('**/ingestion/settings', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    await reload.click();
    await expect(reload).toHaveAttribute('aria-busy', 'true');
    await expect(reload).toHaveAttribute('aria-disabled', 'true');
    await expect(reload).toContainText('読み込み中…');

    await expect(notice).toHaveAttribute('role', 'status');
    await expect(notice).toHaveText(/^最新の状況を読み込みました（時刻 \d{2}:\d{2}:\d{2}）。$/);
    await expect(reload).toHaveAttribute('aria-busy', 'false');
    await expect(reload).toContainText('最新の状況を読み込む');
    await page.unroute('**/ingestion/settings');
  });

  test('取り込みのログ・農業情報基盤連携の「最新の状況を読み込む」も、読み込み中を示し、終わると、読み込んだ時刻を通知する', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    const screens = [
      { open: openLogs, api: '**/ingestion/logs*', prefix: 'ingestion-logs' },
      { open: openFederationPage, api: '**/federation/logs*', prefix: 'federation' },
    ] as const;
    for (const screen of screens) {
      await screen.open(page);
      const reload = page.getByTestId(`${screen.prefix}-reload`);
      const notice = page.getByTestId(`${screen.prefix}-reload-result`);
      await expect(notice).toHaveCount(0);

      // 読み込みを遅らせて、押している間の表示（読み込み中・操作できない）を確かめる
      await page.route(screen.api, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 800));
        await route.continue();
      });
      await reload.click();
      await expect(reload).toHaveAttribute('aria-busy', 'true');
      await expect(reload).toHaveAttribute('aria-disabled', 'true');
      await expect(reload).toContainText('読み込み中…');

      await expect(notice).toHaveAttribute('role', 'status');
      await expect(notice).toHaveText(/^最新の状況を読み込みました（時刻 \d{2}:\d{2}:\d{2}）。$/);
      await expect(reload).toHaveAttribute('aria-busy', 'false');
      await expect(reload).toContainText('最新の状況を読み込む');
      await page.unroute(screen.api);
    }
  });
});

test.describe('連携キューの状態の説明（SC-11-3）', () => {
  test('連携キューの各状態（待機・送信済み・失敗・保留・期限切れ）の横のヘルプヒントで、説明を読める', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openFederationPage(page);

    const expected: readonly (readonly [string, string, string])[] = [
      ['PENDING', '待機', 'まだ農業情報基盤へ送っていない'],
      ['SENT', '送信済み（累計）', '90 日で消えた分も含む'],
      ['FAILED', '失敗', '受け付けなかった'],
      ['HELD', '保留', '接続先が未設定・無効'],
      ['EXPIRED', '期限切れ', '破棄の期限（既定 30 日）'],
    ];
    for (const [status, label, text] of expected) {
      const item = page.getByTestId(`queue-${status}`);
      await item.getByRole('button', { name: `${label}の説明` }).click();
      await expect(item.getByTestId('help-hint-panel')).toContainText(text);
      await page.keyboard.press('Escape');
      await expect(item.getByTestId('help-hint-panel')).toHaveCount(0);
    }
  });
});
