/**
 * UC-15 取り込みを設定し、接続テスト・即時取得を行う（SC-11。FR-1.3〜FR-1.5、FR-1.7、NFR-5.4）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、取り込みの設定（接続先、認証情報、自動取り込みの有効／無効）を入力する（すべて設備ごとの設定。設備の「接続設定」。UC-15 のファイルサーバー接続の E2E）
 *               2. システムが、設定を保存する
 *               3. 農作業者が、接続テストを実行し、結果を確認する（設備の「接続設定」のダイアログ）
 *               4. 農作業者が、必要に応じて、手動で即時に取得する（SC-11。取り込み元のタブを選び、設備の行の「即時取得」、または「すべての設備を即時取得」）
 *   代替フロー  接続テストに失敗した場合は、失敗した旨を表示する（内部情報は表示しない。NFR-5.6）。設定の値が不正な場合は、保存しない
 *   事後条件    取り込みの設定が保存されている。以降の自動取り込み（UC-08、UC-09）に使われる
 *
 * 値の同値分割: 設備ごとの取り込みの設定の変更（API。ファイルパス・取得間隔・自動取り込みの 3 項目。接続は設備ごとのため、取り込み元ごとの設定は持たない。
 * 正常・ハウス・存在しない設備・ファイルパスの重複・自動取り込みが真偽値でない・自動取り込みがない・取得間隔・ファイルパスが不正・廃止した取り込み元ごとの API）、
 * 自動取り込みの有効/無効（設備ごと）、接続テスト（設備ごと。成功・ファイルサーバー停止・接続先が未設定・ファイルのパスなし）、即時取得（成功・一部成功・失敗・二重実行。
 * 取り込み元全体と、設備の行の 1 設備だけ。ファイルのパスがない設備は行の即時取得が使えない）、取り込み元のタブ（選択状態・URL・矢印キー・選んだ取り込み元のカードだけを描画）、
 * 設備ごとの表の列（5 列。ファイルのパス・接続先・認証情報の列はない）と、PC 幅でのスクロール、権限（設定・実行できる・参照のみ）。
 * 関連するユースケース: UC-08・UC-09（設定が自動取り込みに使われる）、UC-16（実行の記録を確認）、UC-24（失敗の通知）。
 */

import { showIngestionStatus, showIngestionLogs } from './support/pages.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  HOUSE_ID,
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
  setEquipmentInterval,
} from './support/app.ts';
import {
  assignFilePath,
  placeFile,
  placeFixture,
  setFileServerMode,
} from './support/http-files.ts';
import {
  SOURCE_NAMES,
  equipmentRow,
  logRows,
  openSource,
  runEquipmentNow,
  runNow,
  sourceCard,
  testEquipmentConnection,
  type SourceId,
} from './support/ingestion.ts';
import { shot } from './support/viewpoint-scenarios.ts';

async function openIngestion(page: Page, user?: Parameters<typeof openAs>[2]): Promise<void> {
  await alignBrowserClock(page);
  await openAs(page, '/', user);
  await goToMenu(page, '取り込み状況');
  await expect(page.getByRole('heading', { name: '取り込み状況', level: 1 })).toBeVisible();
}

/** 設備ごとの表の「自動取り込み」の列（「有効」「無効（手動のみ）」）。 */
const autoCell = (page: Page, equipmentId: string) =>
  page.getByTestId(`equipment-auto-${equipmentId}`);
const result = (page: Page, sourceId: SourceId) => page.getByTestId(`result-${sourceId}`);
/** 設備の行の「最終の実行（結果）」の列（実行した日時と、結果。一度も実行していなければ「まだ実行していません」）。 */
const lastRunCell = (page: Page, equipmentId: string): Locator =>
  equipmentRow(page, equipmentId).locator('td[data-label="最終の実行（結果）"]');
/** 設備の行の「即時取得」（その設備だけを取り込む）。 */
const runButton = (page: Page, equipmentId: string): Locator =>
  page.getByTestId(`equipment-run-button-${equipmentId}`);
/** 取り込み元のタブを選び、その設備の行の「最終の実行（結果）」を確かめる（取り込み元ごとの「最終の実行」の代わり）。 */
async function expectLastRun(
  page: Page,
  sourceId: SourceId,
  equipmentId: string,
  text: string,
): Promise<void> {
  await openSource(page, sourceId);
  await expect(lastRunCell(page, equipmentId)).toContainText(text);
}
const ROBOT_2_ID = 'ROBOT-02';
const ROBOT_2_NAME = '収穫ロボット2';

/** ロボットを 1 台追加し（ROBOT-02）、ROBOT-01 と ROBOT-02 に、別のファイルを置く（合成データ）。 */
async function prepareTwoRobots(request: Parameters<typeof prepareApp>[0]): Promise<void> {
  await apiOk(request, 'POST', '/equipment', {
    equipmentId: ROBOT_2_ID,
    equipmentType: 'ROBOT',
    name: ROBOT_2_NAME,
    facilityId: HOUSE_ID,
    externalId: 'ROBOT-SAMPLE-02',
  });
  await placeFixture(request, 'robot', 'robot/robot-sample-001.json', { equipmentId: ROBOT_ID });
  await placeFile(
    request,
    'robot',
    'second.json',
    robotJson({ hoursAgo: 1, fields: { harvestCount: 5, statusCode: 'HARVESTING' } }),
    { equipmentId: ROBOT_2_ID },
  );
}
const SETTINGS_PATH = (equipmentId: string) => `/ingestion/equipment/${equipmentId}/settings`;

/** 設備の「接続設定」のダイアログで、自動取り込みを無効にして、保存する（取り込み状況の「接続設定」のリンクから開く）。 */
async function disableAutoIngestByDialog(page: Page, equipmentId: string): Promise<void> {
  await page.getByTestId(`equipment-configure-${equipmentId}`).click();
  await expect(page.getByTestId('connection-settings')).toBeVisible();
  await expect(page.getByTestId('equipment-connection-loading')).toHaveCount(0);
  await page.getByTestId('connection-auto-ingest').uncheck();
  await page
    .getByTestId('connection-settings')
    .getByRole('button', { name: '保存', exact: true })
    .click();
  await expect(page.getByTestId('equipment-notice')).toHaveText('接続設定を保存しました。');
}

test.describe('基本フロー: 設備ごとの設定を入力・保存し、接続テストと即時取得を行う', () => {
  test('取り込み元（ロボットデータ・環境センサーデータ）ごとに、タブを選ぶと、設備ごとの自動取り込みと状況の表を表示する。取り込み元ごとの最終の実行・解釈に使っている仕様・有効／無効・接続・認証情報の入力欄はない（設備の「接続設定」で入力する）', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openIngestion(page);

    await expect(page.getByTestId('ingestion-connection-lead')).toContainText(
      '接続は設備ごとに設定します',
    );
    for (const [sourceId, equipmentId] of [
      ['robot', ROBOT_ID],
      ['environment-sensor', SENSOR_ID],
    ] as const) {
      // 取り込み元は、タブで切り替える。選んだ取り込み元のカードだけを表示する
      await openSource(page, sourceId);
      const card = sourceCard(page, sourceId);
      await expect(card.getByRole('heading', { name: SOURCE_NAMES[sourceId] })).toBeVisible();
      // 取得間隔・自動取り込みの有効／無効は、設備ごとの設定（「接続設定」）。この画面には、入力欄・保存の操作を出さず、案内を示す
      await expect(card.getByLabel('取得間隔')).toHaveCount(0);
      await expect(card.getByLabel('自動取り込みを有効にする')).toHaveCount(0);
      await expect(card.getByRole('button', { name: '設定を保存' })).toHaveCount(0);
      await expect(page.getByTestId(`enabled-impact-${sourceId}`)).toHaveCount(0);
      await expect(page.getByTestId(`interval-moved-${sourceId}`)).toHaveText(
        'ファイルパス・取得間隔・自動取り込みの有効／無効は、設備ごとの「接続設定」で設定します。',
      );
      await expect(autoCell(page, equipmentId)).toHaveText('有効');
      await expect(page.getByTestId(`equipment-configure-${equipmentId}`)).toHaveText('接続設定');
      // 取り込み元のカードには、最終の実行も、解釈に使っている仕様も出さない。最終の実行は、設備の行の「最終の実行（結果）」の列で示す
      // （旧: 取り込み元ごとの「最終の実行」が「まだ実行していません」であること。設備の行で、同じことを確かめる）
      await expect(card.getByTestId(`last-started-${sourceId}`)).toHaveCount(0);
      await expect(card).not.toContainText('解釈に使っている仕様');
      await expect(card).not.toContainText('@1.0.0');
      await expect(lastRunCell(page, equipmentId)).toHaveText('まだ実行していません');
      // 設備ごとの表: ファイルのパスも接続も、まだない設備（「ファイルのパス未設定」を示す。接続先・認証情報の列は、表にない）
      await expect(equipmentRow(page, equipmentId)).toBeVisible();
      await expect(page.getByTestId(`equipment-nopath-${equipmentId}`)).toBeVisible();
      await expect(page.getByTestId(`equipment-target-${equipmentId}`)).toHaveCount(0);
      await expect(page.getByTestId(`equipment-credentials-${equipmentId}`)).toHaveCount(0);
      // 接続の入力欄と、認証情報（パスワード・秘密鍵）を入力・表示する欄は、この画面にはない。接続の出どころを示す表示もない（接続は設備ごとだけ）
      await expect(page.getByTestId(`equipment-origin-${equipmentId}`)).toHaveCount(0);
      await expect(page.getByTestId(`shared-connection-notice-${sourceId}`)).toHaveCount(0);
      await expect(card.getByLabel('ホスト名')).toHaveCount(0);
      await expect(card.locator('input[type="password"]')).toHaveCount(0);
    }
    await expect(page.getByText('認証情報は、画面に表示しません')).toBeVisible();
    await shot(page, testInfo, 'uc15-settings');
  });

  test('設備の「接続設定」で、自動取り込みの有効／無効を変更して保存すると、設定が保存され、再読み込みしても保持される。もう一方の設備は変わらない。外したときの影響を説明する', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openIngestion(page);

    // 1. 設定を入力する（「接続設定」のダイアログ。外したときの影響は、「？」の説明）
    await page.getByTestId(`equipment-configure-${ROBOT_ID}`).click();
    const dialog = page.getByTestId('connection-settings');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('connection-auto-ingest')).toBeChecked();
    await dialog.getByRole('button', { name: '自動取り込みを有効にするの説明' }).click();
    await expect(dialog).toContainText('外すと、この設備は手動のみの運用になり');
    await expect(dialog).toContainText('ダッシュボードの「データが古い」の警告も出なくなります');
    await page.getByTestId('connection-auto-ingest').uncheck();
    // 2. 保存する
    await dialog.getByRole('button', { name: '保存', exact: true }).click();

    await expect(page.getByTestId('equipment-notice')).toHaveText('接続設定を保存しました。');
    await expect(dialog).toHaveCount(0);
    // ロボットのタブ（既定）と、環境センサーのタブで、それぞれの設備の列を確認する（取り込み元は、タブで切り替える）
    await page.goto('/settings/ingestion');
    await expect(autoCell(page, ROBOT_ID)).toHaveText('無効（手動のみ）');
    await openSource(page, 'environment-sensor');
    await expect(autoCell(page, SENSOR_ID)).toHaveText('有効');
    await page.reload();
    await expect(autoCell(page, SENSOR_ID)).toHaveText('有効');
    await openSource(page, 'robot');
    await expect(autoCell(page, ROBOT_ID)).toHaveText('無効（手動のみ）');
  });

  test('接続テストに成功すると、「接続できました」を表示する（設備の「接続設定」のダイアログ）。続けて、取り込み状況の「すべての設備を即時取得」で、取り込む', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await openIngestion(page);

    // 3. 接続テストを実行し、結果を確認する
    const tested = await testEquipmentConnection(page, ROBOT_ID);
    await expect(tested).toHaveText('接続できました。');
    await expect(tested).toHaveClass(/form-success/);

    // 4. 取り込み状況へ戻り、手動で即時に取得する
    await openIngestion(page);
    const ran = await runNow(page, 'robot');
    await expect(ran).toContainText('取得しました（成功）');
    await expect(ran).toContainText('ファイル 1 件、取り込み 7 件、読み取れなかった記録 0 件');
    // 設備ごとの表: 最終の実行の結果・最後にデータが取れた日時
    await expect(page.getByTestId(`equipment-result-${ROBOT_ID}`)).toHaveText('成功');
    await expect(page.getByTestId(`equipment-data-${ROBOT_ID}`)).toHaveText('2026/10/09 12:00:00');
    await shot(page, testInfo, 'uc15-run');
  });
});

test.describe('代替フロー: 設定の値が不正な場合は、保存しない（設備ごとの設定は、ファイルパス・取得間隔・自動取り込みの 3 項目。API で確かめる）', () => {
  /** 設備ごとの取り込みの設定（ファイルパス・取得間隔・自動取り込み）。 */
  async function currentEquipment(request: Parameters<typeof prepareApp>[0]): Promise<
    {
      sourceId: string;
      equipmentId: string;
      sourceFilePath?: string;
      intervalMinutes?: number;
      autoIngestEnabled: boolean;
    }[]
  > {
    const settings = await apiOk<{
      sources: {
        sourceId: string;
        equipment: {
          equipmentId: string;
          sourceFilePath?: string;
          intervalMinutes?: number;
          autoIngestEnabled: boolean;
        }[];
      }[];
    }>(request, 'GET', '/ingestion/settings');
    return settings.sources.flatMap((source) =>
      source.equipment.map(
        ({ equipmentId, sourceFilePath, intervalMinutes, autoIngestEnabled }) => ({
          sourceId: source.sourceId,
          equipmentId,
          ...(sourceFilePath === undefined ? {} : { sourceFilePath }),
          ...(intervalMinutes === undefined ? {} : { intervalMinutes }),
          autoIngestEnabled,
        }),
      ),
    );
  }

  const invalid: readonly {
    name: string;
    body: unknown;
    field: string;
  }[] = [
    {
      name: '自動取り込みが真偽値でない',
      body: { autoIngestEnabled: 'false' },
      field: 'autoIngestEnabled',
    },
    {
      name: '自動取り込みがない',
      body: { sourceFilePath: '/robot/a.json' },
      field: 'autoIngestEnabled',
    },
    {
      name: '取得間隔が選択肢にない',
      body: { intervalMinutes: 7, autoIngestEnabled: true },
      field: 'intervalMinutes',
    },
    {
      name: 'ファイルパスが「/」で始まらない',
      body: { sourceFilePath: 'robot/a.json', autoIngestEnabled: true },
      field: 'sourceFilePath',
    },
  ];

  for (const item of invalid) {
    test(`${item.name}: 項目のエラーを返し、保存しない`, async ({ request }) => {
      await prepareApp(request);
      const before = await currentEquipment(request);

      const response = await api(request, 'PUT', SETTINGS_PATH(ROBOT_ID), item.body);

      expect(response.status()).toBe(400);
      const body = (await response.json()) as {
        error: { code: string; fields: { name: string; message: string }[] };
      };
      expect(body.error.code).toBe('VALIDATION_ERROR');
      expect(body.error.fields.map((field) => field.name)).toContain(item.field);
      expect(await currentEquipment(request)).toEqual(before);
    });
  }

  test('ハウスには、設定できない（400）。存在しない設備は、404', async ({ request }) => {
    await prepareApp(request);

    const house = await api(request, 'PUT', SETTINGS_PATH(HOUSE_ID), { autoIngestEnabled: false });
    const missing = await api(request, 'PUT', SETTINGS_PATH('NO-SUCH-EQUIPMENT'), {
      autoIngestEnabled: false,
    });

    expect(house.status()).toBe(400);
    expect(missing.status()).toBe(404);
  });

  test('ほかの設備が使っているファイルパスは、競合（409）として拒否し、保存しない', async ({
    request,
  }) => {
    await prepareApp(request);
    await assignFilePath(request, SENSOR_ID, '/data/shared-name.json');
    const before = await currentEquipment(request);

    const response = await api(request, 'PUT', SETTINGS_PATH(ROBOT_ID), {
      sourceFilePath: '/data/shared-name.json',
      autoIngestEnabled: true,
    });

    expect(response.status()).toBe(409);
    expect(await currentEquipment(request)).toEqual(before);
  });

  test('取り込み元ごとの設定（PUT /ingestion/settings）は、廃止した（404）。取り込み元の応答には、有効／無効の項目がなく、設備ごとに自動取り込みを持つ。接続・接続先の参照名の項目もない', async ({
    request,
  }) => {
    await prepareApp(request);

    const removed = await api(request, 'PUT', '/ingestion/settings', {
      sources: [{ sourceId: 'robot', isEnabled: false }],
    });
    const settings = await apiOk<{
      sources: ({ sourceId: string; equipment: Record<string, unknown>[] } & Record<
        string,
        unknown
      >)[];
    }>(request, 'GET', '/ingestion/settings');

    expect(removed.status()).toBe(404);
    expect(settings.sources.length).toBeGreaterThan(0);
    for (const source of settings.sources) {
      expect(source).not.toHaveProperty('isEnabled');
      expect(source).not.toHaveProperty('connectionRef');
      expect(source).not.toHaveProperty('connection');
      expect(source).not.toHaveProperty('credentials');
      expect(source.equipment.length).toBeGreaterThan(0);
      for (const equipment of source.equipment) {
        expect(equipment).toMatchObject({ autoIngestEnabled: true });
      }
    }
  });

  test('設備ごとの設定は、3 項目をまとめて置き換える（省略したファイルパス・取得間隔は、持たない・既定に戻る）。もう一方の設備は変わらない', async ({
    request,
  }) => {
    await prepareApp(request);
    await apiOk(request, 'PUT', SETTINGS_PATH(ROBOT_ID), {
      sourceFilePath: '/data/robot/latest.json',
      intervalMinutes: 60,
      autoIngestEnabled: false,
    });
    expect(await currentEquipment(request)).toEqual([
      {
        sourceId: 'robot',
        equipmentId: ROBOT_ID,
        sourceFilePath: '/data/robot/latest.json',
        intervalMinutes: 60,
        autoIngestEnabled: false,
      },
      { sourceId: 'environment-sensor', equipmentId: SENSOR_ID, autoIngestEnabled: true },
    ]);

    await apiOk(request, 'PUT', SETTINGS_PATH(ROBOT_ID), { autoIngestEnabled: true });

    expect(await currentEquipment(request)).toEqual([
      { sourceId: 'robot', equipmentId: ROBOT_ID, autoIngestEnabled: true },
      { sourceId: 'environment-sensor', equipmentId: SENSOR_ID, autoIngestEnabled: true },
    ]);
  });

  test('設備の修正（PUT /equipment/:id）は、自動取り込みを省略すると、いまの設定のまま。指定すると、変える', async ({
    request,
  }) => {
    await prepareApp(request);
    await apiOk(request, 'PUT', SETTINGS_PATH(ROBOT_ID), { autoIngestEnabled: false });

    await apiOk(request, 'PUT', `/equipment/${ROBOT_ID}`, {
      name: '改名ロボット',
      facilityId: HOUSE_ID,
    });
    const kept = (await currentEquipment(request)).find((item) => item.equipmentId === ROBOT_ID);
    await apiOk(request, 'PUT', `/equipment/${ROBOT_ID}`, {
      name: '改名ロボット',
      facilityId: HOUSE_ID,
      autoIngestEnabled: true,
    });
    const changed = (await currentEquipment(request)).find((item) => item.equipmentId === ROBOT_ID);

    expect(kept?.autoIngestEnabled).toBe(false);
    expect(changed?.autoIngestEnabled).toBe(true);
  });

  test('画面の「接続設定」の保存は、その設備の設定だけを保存する。もう一方の設備は変わらない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openIngestion(page);

    await disableAutoIngestByDialog(page, ROBOT_ID);

    expect(await currentEquipment(request)).toEqual([
      { sourceId: 'robot', equipmentId: ROBOT_ID, autoIngestEnabled: false },
      { sourceId: 'environment-sensor', equipmentId: SENSOR_ID, autoIngestEnabled: true },
    ]);
  });
});

test.describe('代替フロー: 接続テストに失敗した場合は、失敗した旨を表示する（内部情報は表示しない）', () => {
  test('ファイルサーバーが停止していると、失敗した旨と、確認の案内を表示し、パスなどの内部情報を含めない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await setFileServerMode(request, 'DOWN');
    await openIngestion(page);

    const tested = await testEquipmentConnection(page, ROBOT_ID);

    // HTTP の停止は、理由がわかる失敗として、理由が括弧書きで付く
    await expect(tested).toHaveText(
      '接続できませんでした（ファイルサーバーに接続できません）。接続先と認証情報の設定を確認してください。',
    );
    await expect(tested).toHaveClass(/form-error/);
    await expect(tested).not.toContainText('127.0.0.1');
    await expect(tested).not.toContainText('/robot/');
    await shot(page, testInfo, 'uc15-test-failed');
  });

  test('接続先が未設定の設備は、接続テストで、設定を促す旨を表示する（内部情報は含めない）。ファイルのパスがない設備は、その旨を表示する', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 環境センサーは、ファイルのパスだけを設定する（接続は、設定しない）。ロボットは、何も設定しない
    await assignFilePath(request, SENSOR_ID, '/environment-sensor/unconnected.json');
    await openIngestion(page);

    const unconnected = await testEquipmentConnection(page, SENSOR_ID);

    await expect(unconnected).toHaveText(
      '接続できませんでした（接続先が設定されていません）。接続先と認証情報の設定を確認してください。',
    );
    await expect(unconnected).toHaveClass(/form-error/);
    await expect(unconnected).not.toContainText('/environment-sensor/');
    const noPath = await testEquipmentConnection(page, ROBOT_ID);
    await expect(noPath).toContainText('ファイルパスが設定された設備がありません');
    await expect(noPath).toHaveClass(/form-error/);
  });

  test('停止が復旧すると、接続テストに成功する', async ({ page, request }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await setFileServerMode(request, 'DOWN');
    await openIngestion(page);
    await expect(await testEquipmentConnection(page, ROBOT_ID)).toHaveClass(/form-error/);

    await setFileServerMode(request, 'UP');
    const tested = await testEquipmentConnection(page, ROBOT_ID);

    await expect(tested).toHaveText('接続できました。');
  });
});

test.describe('即時取得（手動で即時に取得する）の同値分割', () => {
  test('正常なファイル: 成功。同じファイルは、もう一度取得しても、取り込まない（ファイル 0 件）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await openIngestion(page);

    const first = await runNow(page, 'robot');
    await expect(first).toContainText('取得しました（成功）');
    await expect(first).toContainText('ファイル 1 件');
    const second = await runNow(page, 'robot');
    await expect(second).toContainText('取得しました（成功）');
    await expect(second).toContainText('ファイル 0 件、取り込み 0 件');
  });

  test('一部の記録が不正なファイル: 一部成功（読み取れなかった記録がある旨を表示する）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-002-partial.json');
    await openIngestion(page);

    const ran = await runNow(page, 'robot');

    await expect(ran).toContainText('取得しました（一部成功）');
    await expect(ran).not.toContainText('読み取れなかった記録 0 件');
  });

  test('形式が違うファイル（壊れた JSON）: 失敗。失敗の内容を、ログで確認できる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-003-broken.json');
    await openIngestion(page);

    const ran = await runNow(page, 'robot');

    await expect(ran).toContainText('取得しました（失敗）');
    await expect(ran).toHaveClass(/form-error/);
    await showIngestionLogs(page);
    await expect(logRows(page).first()).toContainText('失敗');
    await expect(logRows(page).first()).toContainText('1件のファイルを取り込めませんでした');
  });

  test('環境センサー（JSON）も、即時取得できる', async ({ page, request }) => {
    await prepareApp(request);
    await placeFixture(request, 'environment-sensor', 'environment-sensor/sensor-sample-001.json');
    await openIngestion(page);

    const ran = await runNow(page, 'environment-sensor');

    // 3行目の温度が空（欠損）のため、一部成功
    await expect(ran).toContainText('取得しました（一部成功）');
    await expect(ran).toContainText('ファイル 1 件、取り込み 3 件、読み取れなかった記録 1 件');
  });

  test('ファイルがない取り込み元でも、即時取得は成功する（ファイル 0 件・取り込み 0 件）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openIngestion(page);

    const ran = await runNow(page, 'robot');

    await expect(ran).toContainText('取得しました（成功）');
    await expect(ran).toContainText('ファイル 0 件、取り込み 0 件');
  });

  test('ファイルサーバーが停止していると、取得できず、失敗を表示し、取り込みのログに記録する', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await setFileServerMode(request, 'DOWN');
    await openIngestion(page);

    const ran = await runNow(page, 'robot');

    await expect(ran).toContainText('取得しました（失敗）');
    await showIngestionLogs(page);
    await expect(logRows(page).first()).toContainText('ファイルサーバーに接続できませんでした');
  });

  test('実行中は、二重実行を防ぐ（「すべての設備を即時取得」の実行中に、もう一度即時取得を要求すると、競合として拒否する）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    // 遅延を再現するため、時計を実時間で進め、ファイルサーバーの応答を遅らせる
    await apiOk(request, 'PUT', '/dev/clock', { mode: 'RUNNING' });
    await setFileServerMode(request, 'SLOW', 1500);
    await openIngestion(page);
    await sourceCard(page, 'robot').getByRole('button', { name: 'すべての設備を即時取得' }).click();
    // 実行中は、画面のボタンが使えない。「取得中」の表示は、「すべての設備を即時取得」のボタンだけに出す
    const running = sourceCard(page, 'robot').getByRole('button', { name: '取得中…' });
    await expect(running).toBeDisabled();
    // 設備の行の「即時取得」も、実行中は使えない（行のボタンは、「取得中」を示さない）
    await expect(runButton(page, ROBOT_ID)).toBeDisabled();
    await expect(runButton(page, ROBOT_ID)).toHaveText('即時取得');

    const duplicated = await api(request, 'POST', '/ingestion/robot/run');
    // もう一方の取り込み元は、実行できる（競合しない）。画面では、結果が出てから、そのタブのボタンが使えることを確かめる
    const other = await api(request, 'POST', '/ingestion/environment-sensor/run');

    expect(duplicated.status()).toBe(409);
    expect(await duplicated.json()).toMatchObject({
      error: { code: 'CONFLICT', message: '取り込みを実行中です。' },
    });
    expect(other.status()).not.toBe(409);
    await expect(result(page, 'robot')).toContainText('取得しました', { timeout: 15_000 });
    await openSource(page, 'environment-sensor');
    await expect(
      sourceCard(page, 'environment-sensor').getByRole('button', {
        name: 'すべての設備を即時取得',
      }),
    ).toBeEnabled();
  });

  test('設備の行の「即時取得」の実行中は、その行のボタンに「取得中…」を示して二重に押せず、「すべての設備を即時取得」も使えない。実行中に、同じ取り込み元の即時取得を要求すると、競合として拒否する', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await apiOk(request, 'PUT', '/dev/clock', { mode: 'RUNNING' });
    await setFileServerMode(request, 'SLOW', 1500);
    await openIngestion(page);

    await runButton(page, ROBOT_ID).click();

    await expect(runButton(page, ROBOT_ID)).toHaveText('取得中…');
    await expect(runButton(page, ROBOT_ID)).toHaveAttribute('aria-busy', 'true');
    await expect(runButton(page, ROBOT_ID)).toBeDisabled();
    await expect(
      sourceCard(page, 'robot').getByRole('button', { name: 'すべての設備を即時取得' }),
    ).toBeDisabled();
    const duplicated = await api(request, 'POST', '/ingestion/robot/run', {
      equipmentId: ROBOT_ID,
    });
    expect(duplicated.status()).toBe(409);
    expect(await duplicated.json()).toMatchObject({
      error: { code: 'CONFLICT', message: '取り込みを実行中です。' },
    });
    await expect(result(page, 'robot')).toContainText('収穫ロボット1を取得しました', {
      timeout: 15_000,
    });
    await expect(runButton(page, ROBOT_ID)).toHaveText('即時取得');
    await expect(runButton(page, ROBOT_ID)).toHaveAttribute('aria-busy', 'false');
    await expect(runButton(page, ROBOT_ID)).toBeEnabled();
  });
});

test.describe('即時取得: 設備の行は、その設備だけ。「すべての設備を即時取得」は、取り込み元全体', () => {
  test('設備の行の「即時取得」は、その設備だけを取り込む。結果の文に設備名を示し、ほかの設備の最終の実行は変わらない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await prepareTwoRobots(request);
    await openIngestion(page);
    await expect(runButton(page, ROBOT_2_ID)).toHaveAccessibleName(`${ROBOT_2_NAME}を即時取得`);
    await expect(runButton(page, ROBOT_2_ID)).toBeEnabled();

    const ran = await runEquipmentNow(page, 'robot', ROBOT_2_ID);

    await expect(ran).toContainText(`${ROBOT_2_NAME}を取得しました（成功）`);
    await expect(ran).toContainText('ファイル 1 件');
    await expect(lastRunCell(page, ROBOT_2_ID)).toContainText('2026/10/09 12:00:00');
    await expect(page.getByTestId(`equipment-result-${ROBOT_2_ID}`)).toHaveText('成功');
    // ほかの設備（ROBOT-01）は、取り込んでいない（最終の実行は、そのまま）
    await expect(lastRunCell(page, ROBOT_ID)).toHaveText('まだ実行していません');
    await expect(page.getByTestId(`equipment-result-${ROBOT_ID}`)).toHaveCount(0);
    await expect(page.getByTestId(`equipment-data-${ROBOT_ID}`)).toHaveText('—');

    // もう一方の設備の行の「即時取得」は、その設備のファイルを取り込む（先に取り込んだ設備は、取り込み直さない）
    const second = await runEquipmentNow(page, 'robot', ROBOT_ID);
    await expect(second).toContainText('収穫ロボット1を取得しました（成功）');
    await expect(second).toContainText('ファイル 1 件、取り込み 7 件');
    await expect(page.getByTestId(`equipment-data-${ROBOT_ID}`)).toHaveText('2026/10/09 12:00:00');
  });

  test('設備の行の「即時取得」は、ファイルのパスがない設備では使えない（ボタンは無効で、理由を title と近くの文で示す）。ファイルのパスを設定すると使える', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openIngestion(page);

    const button = runButton(page, ROBOT_ID);
    await expect(button).toBeDisabled();
    await expect(button).toHaveText('即時取得');
    await expect(button).toHaveAccessibleName('収穫ロボット1を即時取得');
    await expect(button).toHaveAttribute('title', /^ファイルのパスが設定されていません。/);
    await expect(page.getByTestId(`equipment-nopath-${ROBOT_ID}`)).toHaveText(
      'ファイルのパス未設定',
    );

    await assignFilePath(request, ROBOT_ID, '/robot/enabled.json');
    await page.reload();

    await expect(runButton(page, ROBOT_ID)).toBeEnabled();
    await expect(runButton(page, ROBOT_ID)).not.toHaveAttribute('title', /.+/);
    await expect(page.getByTestId(`equipment-nopath-${ROBOT_ID}`)).toHaveCount(0);
  });

  test('「すべての設備を即時取得」は、取り込み元のすべての設備を取り込む（設備の行の「即時取得」とは別のボタン）。別の取り込み元は、取り込まない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await prepareTwoRobots(request);
    await openIngestion(page);
    await expect(
      sourceCard(page, 'robot').getByRole('button', {
        name: 'すべての設備を即時取得',
        exact: true,
      }),
    ).toHaveCount(1);

    const ran = await runNow(page, 'robot');

    // 取り込み元全体の結果の文には、設備名を含めない
    await expect(ran).toContainText('取得しました（成功）');
    await expect(ran).not.toContainText('を取得しました');
    await expect(ran).toContainText('ファイル 2 件');
    for (const equipmentId of [ROBOT_ID, ROBOT_2_ID]) {
      await expect(lastRunCell(page, equipmentId)).toContainText('2026/10/09 12:00:00');
      await expect(page.getByTestId(`equipment-result-${equipmentId}`)).toHaveText('成功');
    }
    // 別の取り込み元（環境センサー）の設備は、取り込んでいない
    await expectLastRun(page, 'environment-sensor', SENSOR_ID, 'まだ実行していません');
  });
});

test.describe('取り込み元のタブ: 選んだ取り込み元のカードだけを表示する', () => {
  const tab = (page: Page, sourceId: SourceId) =>
    page.getByRole('tab', { name: SOURCE_NAMES[sourceId] });

  test('既定は、ロボットのタブ。タブを選ぶと、選択状態・URL の source・表示するカードが変わり、別の取り込み元のカード・設備の行は、画面にない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openIngestion(page);

    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect(tab(page, 'robot')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'environment-sensor')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('source-tab-robot')).toBeVisible();
    await expect(sourceCard(page, 'robot')).toBeVisible();
    await expect(sourceCard(page, 'environment-sensor')).toHaveCount(0);
    await expect(equipmentRow(page, ROBOT_ID)).toBeVisible();
    await expect(equipmentRow(page, SENSOR_ID)).toHaveCount(0);

    await tab(page, 'environment-sensor').click();

    await expect(tab(page, 'environment-sensor')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'robot')).toHaveAttribute('aria-selected', 'false');
    await expect(page).toHaveURL(/[?&]source=environment-sensor(&|$)/);
    await expect(sourceCard(page, 'environment-sensor')).toBeVisible();
    await expect(sourceCard(page, 'robot')).toHaveCount(0);
    await expect(equipmentRow(page, SENSOR_ID)).toBeVisible();
    await expect(equipmentRow(page, ROBOT_ID)).toHaveCount(0);
    // 選んだタブは、再読み込みしても保持する
    await page.reload();
    await expect(tab(page, 'environment-sensor')).toHaveAttribute('aria-selected', 'true');
    await expect(sourceCard(page, 'environment-sensor')).toBeVisible();
  });

  test('URL の source で、開くタブを指定できる。取り込み元にない値は、ロボットのタブになる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openIngestion(page);

    await page.goto('/settings/ingestion?source=environment-sensor');
    await expect(tab(page, 'environment-sensor')).toHaveAttribute('aria-selected', 'true');
    await expect(sourceCard(page, 'environment-sensor')).toBeVisible();
    await expect(sourceCard(page, 'robot')).toHaveCount(0);

    await page.goto('/settings/ingestion?source=no-such-source');
    await expect(tab(page, 'robot')).toHaveAttribute('aria-selected', 'true');
    await expect(sourceCard(page, 'robot')).toBeVisible();
    await expect(sourceCard(page, 'environment-sensor')).toHaveCount(0);
  });

  test('矢印キー（左右・Home・End）で、タブを移れる。移ると、選択・フォーカス・URL が追従し、選んでいないタブは、Tab キーの順に入らない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openIngestion(page);
    await expect(tab(page, 'robot')).toHaveAttribute('tabindex', '0');
    await expect(tab(page, 'environment-sensor')).toHaveAttribute('tabindex', '-1');

    await tab(page, 'robot').focus();
    await page.keyboard.press('ArrowRight');

    await expect(tab(page, 'environment-sensor')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'environment-sensor')).toBeFocused();
    await expect(tab(page, 'environment-sensor')).toHaveAttribute('tabindex', '0');
    await expect(tab(page, 'robot')).toHaveAttribute('tabindex', '-1');
    await expect(page).toHaveURL(/[?&]source=environment-sensor(&|$)/);
    await expect(sourceCard(page, 'robot')).toHaveCount(0);

    await page.keyboard.press('ArrowLeft');
    await expect(tab(page, 'robot')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'robot')).toBeFocused();
    await expect(page).toHaveURL(/[?&]source=robot(&|$)/);
    await expect(sourceCard(page, 'robot')).toBeVisible();
    await expect(sourceCard(page, 'environment-sensor')).toHaveCount(0);

    await page.keyboard.press('End');
    await expect(tab(page, 'environment-sensor')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'environment-sensor')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(tab(page, 'robot')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'robot')).toBeFocused();
  });
});

test.describe('設備ごとの表: 列は 5 つ。PC 幅では、データ行を枠の中でスクロールする', () => {
  for (const [sourceId, equipmentId] of [
    ['robot', ROBOT_ID],
    ['environment-sensor', SENSOR_ID],
  ] as const) {
    test(`${SOURCE_NAMES[sourceId]}: 列は、設備・自動取り込み・最終の実行（結果）・最後にデータが取れた日時・操作の 5 つだけ。ファイルのパス・接続先・認証情報は出ない。横にスクロールしない`, async ({
      page,
      request,
    }, testInfo) => {
      await prepareApp(request);
      await assignFilePath(request, equipmentId, `/${sourceId}/columns.json`);
      await openIngestion(page);
      await openSource(page, sourceId);

      const table = page.getByTestId(`equipment-table-${sourceId}`);
      await expect(table).toBeVisible();
      await expect(table).toHaveClass(/list-table-scroll/);
      await expect(table.getByRole('columnheader')).toHaveText([
        '設備',
        '自動取り込み',
        '最終の実行（結果）',
        '最後にデータが取れた日時',
        '操作',
      ]);
      for (const removed of ['ファイルのパス', '接続先', '認証情報']) {
        await expect(table.getByRole('columnheader', { name: removed })).toHaveCount(0);
      }
      // 設定済みのファイルのパスも、表には出ない（「接続設定」で確かめる）
      await expect(table).not.toContainText(`/${sourceId}/columns.json`);
      await expect(page.getByTestId(`equipment-path-${equipmentId}`)).toHaveCount(0);
      await expect(page.getByTestId(`equipment-target-${equipmentId}`)).toHaveCount(0);
      await expect(page.getByTestId(`equipment-credentials-${equipmentId}`)).toHaveCount(0);

      // PC 幅（901px 以上）: 枠の中でスクロールできる設定（最大の高さ・縦のスクロール）で、ヘッダー行は固定する。列が減り、横にスクロールしない
      const metrics = await table.evaluate((node) => ({
        overflowY: getComputedStyle(node).overflowY,
        clientHeight: node.clientHeight,
        viewportHeight: window.innerHeight,
        headerPosition: getComputedStyle(node.querySelector('thead th') ?? node).position,
        tableOverflows: node.scrollWidth > node.clientWidth,
        pageOverflows: document.documentElement.scrollWidth > window.innerWidth,
      }));
      expect(page.viewportSize()?.width).toBeGreaterThan(900);
      expect(metrics.overflowY).toBe('auto');
      expect(metrics.clientHeight).toBeLessThanOrEqual(metrics.viewportHeight * 0.7 + 1);
      expect(metrics.headerPosition).toBe('sticky');
      expect(metrics.tableOverflows).toBe(false);
      expect(metrics.pageOverflows).toBe(false);
      await shot(page, testInfo, `uc15-table-${sourceId}`);
    });
  }
});

test.describe('設定は、自動取り込み（UC-08・UC-09）に使われる（取得間隔・有効／無効）', () => {
  test('設備の取得間隔を1時間にすると、定期の取り込み（JB-01）は、1時間が過ぎるまで、その設備を再び取り込まない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 取得間隔は、設備ごとの設定。ロボットを 1 時間にする（環境センサーは、既定の 5 分）
    await setEquipmentInterval(request, ROBOT_ID, 60);
    // 定期の取り込みの対象は、ファイルのパスを持つ設備（ADR-0023）。ロボット・環境センサーに、ファイルを置く
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await placeFixture(request, 'environment-sensor', 'environment-sensor/sensor-sample-001.json');
    await openIngestion(page);

    // 新しいデータがない実行は、取り込みのログに残さないため、設備の行の「最終の実行（結果）」で、実行したかを確かめる
    await runJob(request, 'JB-01');
    await advanceMinutes(request, 30);
    await runJob(request, 'JB-01');
    await openIngestion(page);
    // 30 分後: ロボット（1 時間）は、実行しない（最初の実行のまま）。既定（5 分）のままの環境センサーは、実行する
    await expectLastRun(page, 'robot', ROBOT_ID, '2026/10/09 12:00:00');
    await expectLastRun(page, 'environment-sensor', SENSOR_ID, '2026/10/09 12:30:00');
    await advanceMinutes(request, 31);
    await runJob(request, 'JB-01');

    await openIngestion(page);
    // 61 分後: ロボットも、実行する
    await expectLastRun(page, 'robot', ROBOT_ID, '2026/10/09 13:01:00');
    await expectLastRun(page, 'environment-sensor', SENSOR_ID, '2026/10/09 13:01:00');
  });

  test('自動取り込みを無効にした設備は、定期の取り込みで実行しない（即時取得は、できる）。ほかの設備は、実行する', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 定期の取り込みの対象は、ファイルのパスを持つ設備（ADR-0023）。環境センサーに、ファイルを置く
    await placeFixture(request, 'environment-sensor', 'environment-sensor/sensor-sample-001.json');
    await openIngestion(page);
    await disableAutoIngestByDialog(page, ROBOT_ID);
    await openIngestion(page);
    await expect(autoCell(page, ROBOT_ID)).toHaveText('無効（手動のみ）');

    await runJob(request, 'JB-01');

    // 無効にした設備は、実行しない。有効な設備は、実行する（環境センサーのファイルを取り込む）
    await openIngestion(page);
    await expectLastRun(page, 'robot', ROBOT_ID, 'まだ実行していません');
    await expectLastRun(page, 'environment-sensor', SENSOR_ID, '2026/10/09 12:00:00');
    await showIngestionLogs(page);
    await expect(logRows(page).filter({ hasText: 'ロボットデータ' })).toHaveCount(0);
    await expect(logRows(page).filter({ hasText: '環境センサーデータ' })).toHaveCount(1);
    await placeFixture(request, 'robot', 'robot/robot-sample-001.json');
    await showIngestionStatus(page);
    await runNow(page, 'robot');
    await showIngestionLogs(page);
    await expect(logRows(page).filter({ hasText: 'ロボットデータ' })).toHaveCount(1);
  });
});

test.describe('権限: 設定・実行する権限のない利用者（閲覧者）は、参照のみ', () => {
  test('閲覧者には、設定の保存・接続テスト・即時取得（設備の行・すべての設備）の操作を表示せず、入力欄を変更できない。サーバー側でも拒否する', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await addUser(request, VIEWER);

    await openIngestion(page, VIEWER);

    await expect(page.getByTestId('permission-notice')).toHaveText(
      '取り込みを設定・実行する権限がありません。参照のみできます。',
    );
    await expect(sourceCard(page, 'robot').getByRole('button', { name: '設定を保存' })).toHaveCount(
      0,
    );
    await expect(page.getByTestId(`equipment-test-${ROBOT_ID}`)).toHaveCount(0);
    // 「即時取得」（「すべての設備を即時取得」と、設備の行の「<設備名>を即時取得」の、どちらも）は、実行の権限がないと、出ない（どちらのタブも）
    for (const sourceId of ['robot', 'environment-sensor'] as const) {
      await openSource(page, sourceId);
      await expect(
        sourceCard(page, sourceId).getByRole('button', { name: '即時取得' }),
      ).toHaveCount(0);
      await expect(
        sourceCard(page, sourceId).getByRole('button', { name: 'すべての設備を即時取得' }),
      ).toHaveCount(0);
      await expect(page.locator('[data-testid^="equipment-run-button-"]')).toHaveCount(0);
      await expect(page.locator('[data-testid^="equipment-nopath-"]')).toHaveCount(0);
    }
    await openSource(page, 'robot');
    // 「接続設定」へのリンクは、取り込みを参照できる利用者に出す（設備ごとの表は、参照できる）。開くと、参照のみ（入力は読み取り専用で、保存の操作はない）
    await expect(equipmentRow(page, ROBOT_ID)).toBeVisible();
    await expect(autoCell(page, ROBOT_ID)).toHaveText('有効');
    const link = page.getByTestId(`equipment-configure-${ROBOT_ID}`);
    await expect(link).toHaveAttribute('href', `/settings/equipment?connect=${ROBOT_ID}`);
    await link.click();
    const dialog = page.getByTestId('connection-settings');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('equipment-connection-loading')).toHaveCount(0);
    await expect(page.getByTestId('connection-auto-ingest')).toBeDisabled();
    await expect(dialog.getByLabel('ファイルパス')).toHaveJSProperty('readOnly', true);
    await expect(dialog.getByLabel('取得間隔')).toBeDisabled();
    await expect(dialog.getByLabel('ホスト名')).toHaveJSProperty('readOnly', true);
    await expect(dialog.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '閉じる' })).toBeVisible();
    await shot(page, testInfo, 'uc15-readonly');
    const login = await request.post('/api/v1/auth/login', {
      data: { userId: VIEWER.userId, password: VIEWER.password },
    });
    const { accessToken } = (await login.json()) as { accessToken: string };
    const denied = await request.fetch(`/api/v1${SETTINGS_PATH(ROBOT_ID)}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${accessToken}` },
      data: { autoIngestEnabled: false },
    });
    expect(denied.status()).toBe(403);
    // 即時取得（取り込み元全体・設備だけ）・設備ごとの接続テスト・接続・認証情報の登録も、サーバー側で拒否する
    for (const attempt of [
      { path: '/ingestion/robot/run', data: undefined },
      { path: '/ingestion/robot/run', data: { equipmentId: ROBOT_ID } },
      { path: `/ingestion/equipment/${ROBOT_ID}/test`, data: undefined },
    ]) {
      const refused = await request.fetch(`/api/v1${attempt.path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}` },
        ...(attempt.data === undefined ? {} : { data: attempt.data }),
      });
      expect(refused.status()).toBe(403);
    }
    const connection = {
      type: 'HTTP',
      protocol: 'HTTP',
      host: '127.0.0.1',
      port: 8080,
      authMethod: 'NONE',
    };
    for (const attempt of [
      { method: 'PUT', path: `/ingestion/equipment/${ROBOT_ID}/connection`, data: { connection } },
      { method: 'DELETE', path: `/ingestion/equipment/${ROBOT_ID}/connection`, data: undefined },
      {
        method: 'PUT',
        path: `/ingestion/equipment/${ROBOT_ID}/credentials`,
        data: { authMethod: 'BEARER', token: 'dummy-token' },
      },
    ]) {
      const refused = await request.fetch(`/api/v1${attempt.path}`, {
        method: attempt.method,
        headers: { authorization: `Bearer ${accessToken}` },
        ...(attempt.data === undefined ? {} : { data: attempt.data }),
      });
      expect(refused.status()).toBe(403);
    }
  });
});
