/**
 * UC-12 ハウス・ロボット・センサーの構成を管理する（SC-10。FR-2.1〜FR-2.6、NFR-2.4）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、ハウスを登録する
 *               2. 農作業者が、ハウスにロボット・環境センサーを紐づけて登録する
 *               3. システムが、ハウス→ロボット／環境センサーの階層で、構成を保持する
 *               4. 以降のデータ取り込み・表示・連携は、この構成にもとづく
 *   代替フロー  ・構成の変更（追加・変更・削除）も可能とする（削除時の過去データの扱い: 論理削除。データは残り、評価の対象から外れる）
 *               ・同一の識別子を重複して登録しようとした場合は、エラーとする
 *
 * 値の同値分割: 設備の種別（ハウス・ロボット・環境センサー）、設備ID・名称の長さ（空・境界・超過）と文字種、データ上の識別子（なし・あり・重複）、ファイルパス（なし・あり・重複・不正な形式）、取得間隔（既定・1・5・10・15・30・60 分・候補にない値・ハウス）、
 * 削除（ロボット・センサー・ハウス（配下ごと）・確認の取り消し）、権限（変更できる・参照のみ）。
 * 関連するユースケース: UC-08・UC-09（構成にもとづく取り込み）、UC-01（表示の対象）、UC-11（連携）、UC-07（入力の対象）、UC-15。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  GENERAL,
  ROBOT_EXTERNAL_ID,
  SENSOR_EXTERNAL_ID,
  USER_B,
  VIEWER,
  accessToken,
  addUser,
  addUserWithTemporaryPassword,
  advanceMinutes,
  alignBrowserClock,
  api,
  apiOk,
  confirmDialog,
  deleteEquipment,
  finishEquipmentDeletions,
  goToMenu,
  newUserSession,
  openAs,
  prepareApp,
  robotJson,
  runJob,
  sensorJson,
  settlePassword,
  unreadBadge,
  logout,
} from './support/app.ts';
import { placeFile } from './support/http-files.ts';
import { E2E_USER } from './support/e2e-user.ts';
import { expectRelatedStatus, fillEntryForm, saveEntry } from './support/entry.ts';
import { federationRows, logRows, runNow, testEquipmentConnection } from './support/ingestion.ts';
import { hoursAgo, seed, shot } from './support/viewpoint-scenarios.ts';
import {
  locatorOf,
  rowBy,
  itemListQuery,
  openIngestion,
  showIngestionLogs,
  showFederation,
} from './support/pages.ts';

const rows = locatorOf('equipment-row');
const rowOf = rowBy('equipment-row', 'data-equipment-id');
const facilityForm = (page: Page) => page.getByRole('form', { name: 'ハウスを登録' });
/** 開いているダイアログがあれば、Esc で閉じる（ダイアログが開いている間は、背面の操作ができない）。 */
async function closeDialog(page: Page): Promise<void> {
  if (await page.getByRole('dialog').isVisible()) {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
}

/** ハウスの登録は、ダイアログで行う。表の上のボタンで開く。 */
async function openFacilityForm(page: Page): Promise<void> {
  if (await facilityForm(page).isVisible()) {
    return;
  }
  await closeDialog(page);
  await page.getByRole('button', { name: 'ハウスの登録' }).click();
  await expect(facilityForm(page)).toBeVisible();
}

const childForm = (page: Page) => page.getByRole('form', { name: 'ロボット・環境センサーを登録' });
/** ロボット・環境センサーの登録は、ダイアログで行う。表の上のボタンで開く。 */
async function openChildForm(page: Page): Promise<void> {
  if (await childForm(page).isVisible()) {
    return;
  }
  await closeDialog(page);
  await page.getByRole('button', { name: 'ロボット・環境センサーの登録' }).click();
  await expect(childForm(page)).toBeVisible();
}

const notice = locatorOf('equipment-notice');

/** フォームの入力欄（data-field）の並び（設備の登録・修正のダイアログ）。 */
async function fieldNames(form: Locator): Promise<(string | null)[]> {
  return form
    .locator('[data-field]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-field')));
}

/** 入力欄が、縦に 1 列に並んでいる（次の欄が、前の欄の下で、左端がそろう）。 */
async function expectStackedVertically(form: Locator): Promise<void> {
  const boxes = await form.locator('[data-field]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, top: rect.top, bottom: rect.bottom };
    }),
  );
  expect(boxes.length).toBeGreaterThan(1);
  for (let index = 1; index < boxes.length; index += 1) {
    expect(boxes[index]?.top).toBeGreaterThanOrEqual((boxes[index - 1]?.bottom ?? 0) - 1);
    expect(Math.abs((boxes[index]?.left ?? 0) - (boxes[0]?.left ?? 0))).toBeLessThan(1);
  }
}

/** ページが横にスクロールしない（表を含め、画面の幅に収まる）。 */
async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function openEquipment(page: Page, user?: Parameters<typeof openAs>[2]): Promise<void> {
  await alignBrowserClock(page);
  await openAs(page, '/', user);
  await goToMenu(page, 'ハウス・設備');
  await expect(page.getByRole('heading', { name: '設備', level: 1 })).toBeVisible();
}

async function addFacility(page: Page, equipmentId: string, name: string): Promise<void> {
  await openFacilityForm(page);
  await facilityForm(page).getByLabel('設備ID').fill(equipmentId);
  await facilityForm(page).getByLabel('名称').fill(name);
  await facilityForm(page).getByRole('button', { name: '登録する' }).click();
}

async function addChild(
  page: Page,
  values: {
    type: 'ROBOT' | 'SENSOR';
    facility: string;
    id: string;
    name: string;
    externalId?: string;
  },
): Promise<void> {
  await openChildForm(page);
  const form = childForm(page);
  await form.getByLabel('種別').selectOption(values.type);
  await form.getByLabel('親のハウス').selectOption(values.facility);
  await form.getByLabel('設備ID').fill(values.id);
  await form.getByLabel('名称').fill(values.name);
  await form.getByLabel('データ上の識別子').fill(values.externalId ?? '');
  await form.getByRole('button', { name: '登録する' }).click();
}

const connectionDialog = (page: Page) => page.getByTestId('connection-settings');

/** 一覧の行の「接続設定」を開く（ロボット・環境センサーの行。接続の読み込みを待つ）。 */
async function openConnectionDialog(page: Page, equipmentId: string): Promise<void> {
  await rowOf(page, equipmentId).getByTestId(`equipment-connect-${equipmentId}`).click();
  await expect(connectionDialog(page)).toBeVisible();
  await expect(page.getByTestId('equipment-connection-loading')).toHaveCount(0);
}

/** 「接続設定」で、ファイルパス・取得間隔を入力して、「保存」を押す（ファイルパス・取得間隔は、登録・修正のダイアログにはない）。 */
async function saveConnectionSettings(
  page: Page,
  values: { sourceFilePath?: string; intervalMinutes?: number },
): Promise<void> {
  if (values.sourceFilePath !== undefined) {
    await connectionDialog(page).getByLabel('ファイルパス').fill(values.sourceFilePath);
  }
  if (values.intervalMinutes !== undefined) {
    await connectionDialog(page)
      .getByLabel('取得間隔')
      .selectOption(String(values.intervalMinutes));
  }
  await connectionDialog(page).getByRole('button', { name: '保存', exact: true }).click();
}

/** 設備の「接続設定」で、ファイルパス・取得間隔を設定して、保存する（保存すると、ダイアログは閉じる）。 */
async function configureEquipment(
  page: Page,
  equipmentId: string,
  values: { sourceFilePath?: string; intervalMinutes?: number },
): Promise<void> {
  await openConnectionDialog(page, equipmentId);
  await saveConnectionSettings(page, values);
  await expect(notice(page)).toHaveText('接続設定を保存しました。');
  await expect(connectionDialog(page)).toHaveCount(0);
}

test.describe('基本フロー: ハウスを登録し、ロボット・環境センサーを紐づけて登録し、階層で保持する', () => {
  test('ハウスを登録 → ロボット・環境センサーを紐づけて登録すると、ハウス → ロボット／センサーの階層で表示する', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);
    await expect(page.getByTestId('equipment-empty')).toHaveText(
      '設備が登録されていません。ハウスを登録してください。',
    );

    // 1. ハウスを登録する
    await addFacility(page, 'HOUSE-A', 'Aハウス');
    await expect(notice(page)).toHaveText('登録しました。');
    await expect(rows(page)).toHaveCount(1);
    // 2. ロボット・環境センサーを紐づけて登録する
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-A',
      id: 'ROBOT-A',
      name: 'A収穫ロボット',
      externalId: 'ROBOT-A-FILE',
    });
    await expect(rowOf(page, 'ROBOT-A')).toBeVisible();
    // ファイルパスは、登録したあと、「接続設定」で設定する
    await configureEquipment(page, 'ROBOT-A', { sourceFilePath: '/data/robot-a.json' });
    await addChild(page, {
      type: 'SENSOR',
      facility: 'HOUSE-A',
      id: 'SENSOR-A',
      name: 'A環境センサー',
      externalId: 'SENSOR-A-FILE',
    });

    // 3. 階層で保持する（ハウス → 配下のロボット・センサーの順）
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0)).toContainText('ハウス');
    await expect(rows(page).nth(0)).toContainText('Aハウス');
    await expect(rows(page).nth(1)).toContainText('ロボット');
    await expect(rows(page).nth(1)).toContainText('ROBOT-A-FILE');
    // ファイルパスは、一覧の列にはない。「接続設定」で確認する
    await expect(rows(page).nth(1)).not.toContainText('/data/robot-a.json');
    await expect(rows(page).nth(2)).toContainText('環境センサー');
    await expect(rows(page).nth(1).locator('td').first()).toHaveClass(/tree-child/);
    await shot(page, testInfo, 'uc12-tree');
    // 画面を読み込み直しても、保持されている
    await page.reload();
    await expect(rows(page)).toHaveCount(3);
    await openConnectionDialog(page, 'ROBOT-A');
    await expect(connectionDialog(page).getByLabel('ファイルパス')).toHaveValue(
      '/data/robot-a.json',
    );
  });

  test('登録した構成は、ダッシュボードの「対象」・観点の詳細とデータ入力の「対象の設備」の選択に反映される', async ({
    page,
    request,
  }) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);
    await addFacility(page, 'HOUSE-A', 'Aハウス');
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-A',
      id: 'ROBOT-A',
      name: 'A収穫ロボット',
    });

    // ダッシュボードは、ハウス単位（対象のハウスは、ハウスだけ）。ロボットは、観点の詳細の「対象の設備」で選ぶ
    await goToMenu(page, 'ダッシュボード');
    await expect(page.getByLabel(/^対象(?!の)/).locator('option')).toHaveText(['Aハウス']);
    await expect(page.getByLabel(/^対象(?!の)/)).toHaveValue('HOUSE-A');
    await expect(page.locator('.viewpoint-card')).toHaveCount(10);
    await page.goto('/viewpoints/harvestSpeed');
    const equipmentSelect = page.getByRole('main').getByLabel('対象の設備');
    await expect(equipmentSelect.locator('option')).toHaveText([
      'Aハウス',
      '　A収穫ロボット（ロボット）',
    ]);
    await equipmentSelect.selectOption('ROBOT-A');
    await expect(page.getByRole('heading', { name: /収穫速度/, level: 1 })).toBeVisible();
    await expect(page.getByTestId('not-applicable')).toHaveCount(0);
    await goToMenu(page, 'データ入力');
    await expect(page.getByRole('main').getByLabel('対象の設備').locator('option')).toHaveText([
      '選択してください',
      'Aハウス',
      '　A収穫ロボット（ロボット）',
    ]);
  });

  test('以降のデータ取り込み・評価は、登録した構成（設備ごとのファイルのパス）にもとづく（UC-08・UC-09 への連携）', async ({
    page,
    request,
  }) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);
    await addFacility(page, 'HOUSE-A', 'Aハウス');
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-A',
      id: 'ROBOT-A',
      name: 'A収穫ロボット',
      externalId: 'ROBOT-A-FILE',
    });
    await expect(rowOf(page, 'ROBOT-A')).toBeVisible();
    await addChild(page, {
      type: 'SENSOR',
      facility: 'HOUSE-A',
      id: 'SENSOR-A',
      name: 'A環境センサー',
      externalId: 'SENSOR-A-FILE',
    });
    // 構成に登録した設備のファイルのパスの設備として、ファイルが取り込まれる（設備ごとに 1 ファイル）
    await placeFile(
      request,
      'robot',
      'a.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 7 } }),
    );
    await placeFile(
      request,
      'environment-sensor',
      'a.json',
      sensorJson({ hoursAgo: 0.5, temperature: 40, humidity: 60, illuminance: 30000, co2: 900 }),
    );

    await runJob(request, 'JB-01');

    await page.goto(`/observations${itemListQuery()}`);
    await expect(
      page.getByTestId('observation-row').filter({ hasText: 'A収穫ロボット' }),
    ).toHaveCount(1);
    await expect(
      page.getByTestId('observation-row').filter({ hasText: 'A環境センサー' }),
    ).toHaveCount(4);
    await page.goto('/');
    await expect(
      page.getByTestId('period-environmentalAdaptability').locator('.status-badge'),
    ).toContainText('異常');
  });

  test('複数のハウス・ロボット・センサーを追加できる（構成は、設定だけで拡張できる）', async ({
    page,
    request,
  }) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);
    await addFacility(page, 'HOUSE-A', 'Aハウス');
    // 登録の完了（入力欄が空に戻り、一覧に行が出る）を待ってから、次の登録を入力する（遅い環境で、入力が消えるため）
    await expect(rowOf(page, 'HOUSE-A')).toBeVisible();
    await addFacility(page, 'HOUSE-B', 'Bハウス');
    await expect(rowOf(page, 'HOUSE-B')).toBeVisible();
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-A',
      id: 'ROBOT-A1',
      name: 'A1ロボット',
    });
    await expect(rowOf(page, 'ROBOT-A1')).toBeVisible();
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-A',
      id: 'ROBOT-A2',
      name: 'A2ロボット',
    });
    await expect(rowOf(page, 'ROBOT-A2')).toBeVisible();
    await addChild(page, {
      type: 'SENSOR',
      facility: 'HOUSE-B',
      id: 'SENSOR-B1',
      name: 'B1センサー',
    });

    await expect(rows(page)).toHaveCount(5);
    // 階層の順序: Aハウス → A1・A2 → Bハウス → B1
    await expect(rows(page).nth(0)).toContainText('Aハウス');
    await expect(rows(page).nth(1)).toContainText('A1ロボット');
    await expect(rows(page).nth(2)).toContainText('A2ロボット');
    await expect(rows(page).nth(3)).toContainText('Bハウス');
    await expect(rows(page).nth(4)).toContainText('B1センサー');
  });
});

test.describe('代替フロー: 同一の識別子を重複して登録しようとした場合は、エラーとする', () => {
  test('登録済みの設備IDは、重複としてエラーにする（ハウス・ロボット・センサーのいずれも。種別をまたいでも）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);

    await addFacility(page, 'HOUSE-01', '重複ハウス');
    await openFacilityForm(page);
    await expect(facilityForm(page).locator('[data-field="equipmentId"] .field-error')).toHaveText(
      '同じ設備IDがすでに登録されています。',
    );
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-01',
      id: 'SENSOR-01',
      name: '重複ロボット',
    });

    await openChildForm(page);
    await expect(childForm(page).locator('[data-field="equipmentId"] .field-error')).toHaveText(
      '同じ設備IDがすでに登録されています。',
    );
    // ロボットの設備ID（ROBOT-01）と、同じ種別（センサー）の中の設備ID（SENSOR-01）も、重複としてエラーにする
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-01',
      id: 'ROBOT-01',
      name: '重複ロボット2',
    });
    await expect(childForm(page).locator('[data-field="equipmentId"] .field-error')).toHaveText(
      '同じ設備IDがすでに登録されています。',
    );
    await addChild(page, {
      type: 'SENSOR',
      facility: 'HOUSE-01',
      id: 'SENSOR-01',
      name: '重複センサー',
    });
    await expect(childForm(page).locator('[data-field="equipmentId"] .field-error')).toHaveText(
      '同じ設備IDがすでに登録されています。',
    );
    await expect(rows(page)).toHaveCount(3);
  });

  test('削除中の設備と同じ設備IDは、エラーにする。削除が終わると、同じ設備IDを再登録できる（D-28）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);
    await deleteEquipment(page, 'SENSOR-01');
    await expect(rowOf(page, 'SENSOR-01')).toHaveCount(0);
    // 削除中の設備は、表の上に示す
    await expect(page.getByTestId('equipment-deletions')).toContainText('環境センサー1');

    await addChild(page, { type: 'SENSOR', facility: 'HOUSE-01', id: 'SENSOR-01', name: '再登録' });

    await openChildForm(page);
    await expect(childForm(page).locator('[data-field="equipmentId"] .field-error')).toHaveText(
      '同じ設備IDの設備を削除しています。削除が終わってから登録してください',
    );

    // 削除（ジョブ）が終わると、同じ設備IDで、登録し直せる
    await finishEquipmentDeletions(request);
    await openEquipment(page);
    await expect(page.getByTestId('equipment-deletions')).toHaveCount(0);
    await addChild(page, { type: 'SENSOR', facility: 'HOUSE-01', id: 'SENSOR-01', name: '再登録' });
    await expect(rowOf(page, 'SENSOR-01')).toContainText('再登録');
  });

  test('データ上の識別子は、同じ種別の設備の中で、重複を登録できない（ロボットとセンサーは、別の種別）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);

    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-01',
      id: 'ROBOT-02',
      name: '2台目',
      externalId: 'ROBOT-SAMPLE-01',
    });
    await openChildForm(page);
    await expect(childForm(page).locator('[data-field="externalId"] .field-error')).toHaveText(
      '同じデータ上の識別子がすでに登録されています。',
    );
    await addChild(page, {
      type: 'SENSOR',
      facility: 'HOUSE-01',
      id: 'SENSOR-02',
      name: '2個目',
      externalId: 'ROBOT-SAMPLE-01',
    });

    await expect(notice(page)).toHaveText('登録しました。');
  });

  test('ファイルパスは、すべての設備の中で（ロボット・センサーの種別を問わず。1 設備 = 1 ファイル）、重複を設定できない。形式が不正なら、設定できない（「接続設定」で設定する）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);
    const pathError = (page: Page) =>
      connectionDialog(page).locator('[data-field="sourceFilePath"] .field-error');
    await addChild(page, { type: 'ROBOT', facility: 'HOUSE-01', id: 'ROBOT-02', name: '2台目' });
    await expect(notice(page)).toHaveText('登録しました。');
    await configureEquipment(page, 'ROBOT-02', { sourceFilePath: '/data/shared.json' });

    await addChild(page, { type: 'ROBOT', facility: 'HOUSE-01', id: 'ROBOT-03', name: '3台目' });
    await expect(notice(page)).toHaveText('登録しました。');
    await openConnectionDialog(page, 'ROBOT-03');
    await saveConnectionSettings(page, { sourceFilePath: 'data/robot-03.json' });
    await expect(pathError(page)).toContainText('/ で始まるファイル 1 つを');
    await expect(connectionDialog(page)).toBeVisible();
    await saveConnectionSettings(page, { sourceFilePath: '/data/shared.json' });
    await expect(pathError(page)).toHaveText('同じファイルパスがすでに登録されています。');
    await expect(connectionDialog(page)).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    await closeDialog(page);
    await expect(rowOf(page, 'ROBOT-03')).not.toContainText('/data/shared.json');
    // 種別が違う（センサー）でも、ほかの設備（ロボット）と同じパスは、設定できない
    await addChild(page, { type: 'SENSOR', facility: 'HOUSE-01', id: 'SENSOR-02', name: '2個目' });
    await expect(notice(page)).toHaveText('登録しました。');
    await openConnectionDialog(page, 'SENSOR-02');
    await saveConnectionSettings(page, { sourceFilePath: '/data/shared.json' });
    await expect(pathError(page)).toHaveText('同じファイルパスがすでに登録されています。');
    await expect(connectionDialog(page)).toBeVisible();
    await closeDialog(page);
    await expect(rowOf(page, 'SENSOR-02')).not.toContainText('/data/shared.json');
  });
});

test.describe('設備ごとの取得間隔（ADR-0016 の D-11）', () => {
  const intervalSelect = (page: Page) => connectionDialog(page).getByLabel('取得間隔');
  const closeConnection = async (page: Page) => {
    await closeDialog(page);
    await expect(connectionDialog(page)).toHaveCount(0);
  };

  test('一覧には、取得間隔の列がない。「接続設定」で、設定・変更・既定に戻せる。登録・修正のダイアログ・ハウスには、項目がない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openEquipment(page);
    await expect(page.getByRole('columnheader', { name: '取得間隔' })).toHaveCount(0);

    // 未設定は、既定（種別ごとの既定の間隔を使う）
    await openConnectionDialog(page, 'ROBOT-01');
    await expect(intervalSelect(page)).toHaveValue('');
    await expect(intervalSelect(page).locator('option:checked')).toHaveText(
      '既定（ロボット 1 分・環境センサー 5 分）',
    );
    await closeConnection(page);

    // 登録のダイアログには、取得間隔の項目がない。登録したあと、「接続設定」で指定する
    await openChildForm(page);
    await expect(childForm(page).getByLabel('取得間隔')).toHaveCount(0);
    await closeDialog(page);
    await addChild(page, {
      type: 'SENSOR',
      facility: 'HOUSE-01',
      id: 'SENSOR-02',
      name: '2個目のセンサー',
    });
    await expect(notice(page)).toHaveText('登録しました。');
    await openConnectionDialog(page, 'SENSOR-02');
    await expect(intervalSelect(page)).toHaveValue('');
    await closeConnection(page);
    await configureEquipment(page, 'SENSOR-02', { intervalMinutes: 15 });
    await openConnectionDialog(page, 'SENSOR-02');
    await expect(intervalSelect(page)).toHaveValue('15');
    await closeConnection(page);

    // 「接続設定」で、変更し、既定に戻す
    await openConnectionDialog(page, 'ROBOT-01');
    await expect(intervalSelect(page)).toHaveValue('');
    await intervalSelect(page).selectOption('30');
    await shot(page, testInfo, 'uc12-interval-edit');
    await connectionDialog(page).getByRole('button', { name: '保存', exact: true }).click();
    await expect(notice(page)).toHaveText('接続設定を保存しました。');

    await openConnectionDialog(page, 'ROBOT-01');
    await expect(intervalSelect(page)).toHaveValue('30');
    await intervalSelect(page).selectOption('');
    await connectionDialog(page).getByRole('button', { name: '保存', exact: true }).click();
    await expect(notice(page)).toHaveText('接続設定を保存しました。');
    await openConnectionDialog(page, 'ROBOT-01');
    await expect(intervalSelect(page)).toHaveValue('');
    await closeConnection(page);

    // 設備の修正のダイアログには、取得間隔の項目がない。ハウスには、「接続設定」もない
    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    await expect(page.getByTestId('equipment-edit').getByLabel('取得間隔')).toHaveCount(0);
    await closeDialog(page);
    await expect(page.getByTestId('equipment-connect-HOUSE-01')).toHaveCount(0);
    await rowOf(page, 'HOUSE-01').getByRole('button', { name: '修正' }).click();
    await expect(page.getByTestId('equipment-edit').getByLabel('取得間隔')).toHaveCount(0);
  });

  test('サーバー側でも、候補にない取得間隔（6 時間・日次など）は、拒否する（400）。ハウスにも指定できない', async ({
    request,
  }) => {
    await prepareApp(request);
    const update = (equipmentId: string, body: Record<string, unknown>) =>
      api(request, 'PUT', `/equipment/${equipmentId}`, body);

    const sixHours = await update('ROBOT-01', {
      name: 'ロボット',
      facilityId: 'HOUSE-01',
      intervalMinutes: 360,
    });
    const house = await update('HOUSE-01', { name: 'ハウス', intervalMinutes: 5 });
    const valid = await update('ROBOT-01', {
      name: 'ロボット',
      facilityId: 'HOUSE-01',
      intervalMinutes: 10,
    });

    expect(sixHours.status()).toBe(400);
    expect(house.status()).toBe(400);
    expect(valid.status()).toBe(200);
  });
});

test.describe('入力の検証（設備ID・名称・親のハウス）', () => {
  const invalidIds: readonly { name: string; id: string; message: string }[] = [
    { name: '空', id: '', message: '設備IDは必須です。' },
    {
      name: '空白を含む',
      id: 'HOUSE A',
      message: '英数字・ハイフン・アンダースコアのみ使えます（先頭は英数字）。',
    },
    {
      name: '先頭が記号',
      id: '-HOUSE',
      message: '英数字・ハイフン・アンダースコアのみ使えます（先頭は英数字）。',
    },
    {
      name: '日本語',
      id: 'ハウス',
      message: '英数字・ハイフン・アンダースコアのみ使えます（先頭は英数字）。',
    },
    {
      name: '101文字（境界の外）',
      id: `H${'a'.repeat(100)}`,
      message: '設備IDは100文字以内で指定してください。',
    },
  ];

  for (const item of invalidIds) {
    test(`設備IDが${item.name}: エラーを表示し、登録しない`, async ({ page, request }) => {
      await prepareApp(request, { equipment: false });
      await openEquipment(page);

      await addFacility(page, item.id, 'ハウス');

      await expect(
        facilityForm(page).locator('[data-field="equipmentId"] .field-error'),
      ).toHaveText(item.message);
      await expect(rows(page)).toHaveCount(0);
    });
  }

  test('設備IDが100文字（境界）なら、登録できる', async ({ page, request }) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);

    await addFacility(page, `H${'a'.repeat(99)}`, 'ハウス');

    await expect(notice(page)).toHaveText('登録しました。');
  });

  const invalidNames: readonly { name: string; value: string }[] = [
    { name: '空', value: '' },
    { name: '空白のみ', value: '   ' },
    { name: '201文字（境界の外）', value: 'あ'.repeat(201) },
  ];

  for (const item of invalidNames) {
    test(`名称が${item.name}: エラーを表示し、登録しない`, async ({ page, request }) => {
      await prepareApp(request, { equipment: false });
      await openEquipment(page);

      await addFacility(page, 'HOUSE-A', item.value);

      await openFacilityForm(page);
      await expect(facilityForm(page).locator('[data-field="name"] .field-error')).toBeVisible();
      await expect(rows(page)).toHaveCount(0);
    });
  }

  test('名称が200文字（境界）なら、登録できる', async ({ page, request }) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);

    await addFacility(page, 'HOUSE-A', 'あ'.repeat(200));

    await expect(notice(page)).toHaveText('登録しました。');
  });

  test('ロボット・センサーは、親のハウスが必須（ハウスを選ばないと、登録できない）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);
    await openChildForm(page);
    const form = childForm(page);
    await form.getByLabel('設備ID').fill('ROBOT-02');
    await form.getByLabel('名称').fill('2台目');

    await form.getByRole('button', { name: '登録する' }).click();

    await expect(form.locator('[data-field="facilityId"] .field-error')).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
  });

  test('エラーを直して、もう一度登録できる', async ({ page, request }, testInfo) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);
    await addFacility(page, 'HOUSE A', 'Aハウス');
    await expect(
      facilityForm(page).locator('[data-field="equipmentId"] .field-error'),
    ).toBeVisible();
    await shot(page, testInfo, 'uc12-validation');

    await addFacility(page, 'HOUSE-A', 'Aハウス');

    await expect(notice(page)).toHaveText('登録しました。');
    await expect(facilityForm(page).locator('.field-error')).toHaveCount(0);
  });
});

test.describe('代替フロー: 構成の変更（修正・削除）', () => {
  test('名称・データ上の識別子を修正できる（ファイルパスは、「接続設定」で設定する）。設備IDは読み取り専用で、種別は変更できない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openEquipment(page);

    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('equipment-edit');
    await expect(page.getByRole('dialog')).toHaveAccessibleName('ロボットの修正');
    // 設備ID は、読み取り専用で示す（変更できない）。種別の入力はない
    await expect(edit.getByLabel('設備ID')).toHaveValue('ROBOT-01');
    await expect(edit.getByLabel('設備ID')).not.toBeEditable();
    await expect(edit.getByLabel('種別')).toHaveCount(0);
    await shot(page, testInfo, 'uc12-edit');
    await edit.getByLabel('名称').fill('改名したロボット');
    await edit.getByLabel('データ上の識別子').fill('ROBOT-FILE-9');
    await expect(edit.getByLabel('ファイルパス')).toHaveCount(0);
    await edit.getByRole('button', { name: '保存' }).click();

    await expect(notice(page)).toHaveText('修正しました。');
    await expect(rowOf(page, 'ROBOT-01')).toContainText('改名したロボット');
    await expect(rowOf(page, 'ROBOT-01')).toContainText('ROBOT-FILE-9');
    await expect(page.getByTestId('equipment-edit')).toHaveCount(0);
    await configureEquipment(page, 'ROBOT-01', { sourceFilePath: '/data/robot-01.json' });
    // 修正は、設定済みのファイルパスを変えない
    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    await page.getByTestId('equipment-edit').getByLabel('名称').fill('もう一度改名したロボット');
    await page.getByTestId('equipment-edit').getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました。');
    await openConnectionDialog(page, 'ROBOT-01');
    await expect(connectionDialog(page).getByLabel('ファイルパス')).toHaveValue(
      '/data/robot-01.json',
    );
    await closeDialog(page);
    // 観点の詳細の「対象の設備」にも反映される
    await page.goto('/viewpoints/harvestSpeed');
    await expect(page.getByRole('main').getByLabel('対象の設備')).toContainText('改名したロボット');
  });

  test('ロボットを別のハウスへ移せる（親のハウスの変更。確認のダイアログで確定する）', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openEquipment(page);
    await addFacility(page, 'HOUSE-B', 'Bハウス');
    await expect(notice(page)).toHaveText('登録しました。');

    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('equipment-edit');
    await edit.getByLabel('親のハウス').selectOption('HOUSE-B');
    await edit.getByRole('button', { name: '保存' }).click();
    // 保存の前に、影響を示す確認を挟む（修正のダイアログの前面に出る）
    const confirm = page.getByTestId('confirm-dialog');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('親のハウスをハウス1からBハウスに変えます');
    await shot(page, testInfo, 'uc12-parent-change-confirm');
    await confirmDialog(page, '親のハウスを変更して保存');

    await expect(notice(page)).toHaveText('修正しました。');
    // 階層: ハウス1 の直下にセンサー、Bハウス の直下にロボット（ハウスの並びは、登録の順）
    const order = await rows(page).evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-equipment-id')),
    );
    expect(order).toHaveLength(4);
    expect(order.indexOf('SENSOR-01')).toBe(order.indexOf('HOUSE-01') + 1);
    expect(order.indexOf('ROBOT-01')).toBe(order.indexOf('HOUSE-B') + 1);
  });

  test('親のハウスを変えるときの確認（SC-10-7）: 変更前・変更後のハウスの名称と、影響（割り当て・評価・通知・過去の評価）を示す。キャンセルすると、保存せず、修正のダイアログに戻る', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);
    await addFacility(page, 'HOUSE-B', 'Bハウス');
    await expect(notice(page)).toHaveText('登録しました。');

    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('equipment-edit');
    await edit.getByLabel('親のハウス').selectOption('HOUSE-B');
    await edit.getByRole('button', { name: '保存' }).click();

    const confirm = page.getByTestId('confirm-dialog');
    await expect(confirm.getByRole('heading')).toHaveText('親のハウスを変更しますか');
    await expect(confirm.locator('.dialog-details')).toContainText('収穫ロボット1');
    await expect(confirm.locator('.dialog-details')).toContainText('ハウス1');
    await expect(confirm.locator('.dialog-details')).toContainText('Bハウス');
    await expect(confirm).toContainText('閲覧できる利用者（割り当て）と、ハウスの評価が変わります');
    await expect(confirm.locator('.dialog-notes li')).toHaveText([
      'この設備のデータは、新しいハウスの配下のものとして評価されます。',
      '通知と過去の評価は、元のハウスのまま残ります。',
    ]);
    await expect(confirm).not.toContainText('HOUSE-B');
    await confirm.getByRole('button', { name: 'キャンセル' }).click();

    await expect(confirm).toHaveCount(0);
    await expect(page.getByTestId('equipment-edit')).toBeVisible();
    await expect(edit.getByLabel('親のハウス')).toHaveValue('HOUSE-B');
    await expect(notice(page)).toHaveCount(0);
    // 保存していない: 階層は、そのまま（ハウス1 の直下に、ロボットとセンサー）
    await edit.getByRole('button', { name: 'キャンセル' }).click();
    const order = await rows(page).evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-equipment-id')),
    );
    expect(order.indexOf('ROBOT-01')).toBe(order.indexOf('HOUSE-01') + 1);
    expect(order.indexOf('SENSOR-01')).toBe(order.indexOf('HOUSE-01') + 2);
  });

  test('親のハウスを変えない修正（名称だけ）は、確認を出さずに保存する（SC-10-7）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);

    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('equipment-edit');
    await edit.getByLabel('名称').fill('名称だけ変えたロボット');
    await edit.getByRole('button', { name: '保存' }).click();

    await expect(notice(page)).toHaveText('修正しました。');
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(rowOf(page, 'ROBOT-01')).toContainText('名称だけ変えたロボット');
  });

  test('修正の入力が不正なら（名称が空）、エラーを表示する。キャンセルで、修正をやめられる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);
    await rowOf(page, 'HOUSE-01').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('equipment-edit');
    await edit.getByLabel('名称').fill('');

    await edit.getByRole('button', { name: '保存' }).click();
    await expect(edit.locator('[data-field="name"] .field-error')).toBeVisible();
    await edit.getByRole('button', { name: 'キャンセル' }).click();

    await expect(page.getByTestId('equipment-edit')).toHaveCount(0);
    await expect(rowOf(page, 'HOUSE-01')).toContainText('ハウス1');
  });

  test('ロボットを削除すると（確認を求める）、一覧・観点の詳細の「対象の設備」から外れ、評価の対象から外れる。設備のデータも、削除される（D-28）', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await seed(request, {
      observations: [
        { equipmentId: 'ROBOT-01', itemKey: 'harvestCount', value: 5, observedAt: hoursAgo(1) },
      ],
    });
    await openEquipment(page);

    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '削除' }).click();
    await expect(page.getByTestId('confirm-dialog').getByRole('heading')).toHaveText(
      'ロボットの削除',
    );
    // タイトルは、登録・修正のダイアログと同じく、ダイアログのヘッダー（タイトルの行）に置く
    await expect(
      page.getByTestId('confirm-dialog').locator('.dialog-head').getByRole('heading'),
    ).toHaveText('ロボットの削除');
    await expect(page.getByTestId('confirm-question')).toHaveText('ロボットを削除しますか？');
    await expect(page.getByTestId('confirm-dialog')).toContainText('観測値・手動入力・評価結果');
    await expect(page.getByTestId('confirm-dialog')).toContainText(
      '農業情報基盤に送信済みのデータは、削除されません',
    );
    // ロボットの名前を入力するまで、削除できない
    const confirmButton = page
      .getByTestId('confirm-dialog')
      .getByRole('button', { name: '削除', exact: true });
    await expect(confirmButton).toBeDisabled();
    await page.getByTestId('confirm-typed-input').fill('収穫ロボット');
    await expect(confirmButton).toBeDisabled();
    await page.getByTestId('confirm-typed-input').fill('収穫ロボット1');
    await expect(confirmButton).toBeEnabled();
    await shot(page, testInfo, 'uc12-confirm');
    await confirmDialog(page, '削除');

    await expect(notice(page)).toHaveText(
      '削除を始めました。データの削除には、数分かかることがあります。',
    );
    await expect(rowOf(page, 'ROBOT-01')).toHaveCount(0);
    await page.goto('/viewpoints/harvestSpeed');
    await expect(page.getByRole('main').getByLabel('対象の設備')).not.toContainText(
      '収穫ロボット1',
    );
    // 設備のデータは、削除中から、計測データの一覧に出ない。削除（ジョブ）が終わっても、出ない
    await page.goto(`/observations${itemListQuery()}`);
    await expect(page.getByTestId('observation-row').filter({ hasText: 'ROBOT-01' })).toHaveCount(
      0,
    );
    await finishEquipmentDeletions(request);
    await page.reload();
    await expect(page.getByTestId('observation-row').filter({ hasText: 'ROBOT-01' })).toHaveCount(
      0,
    );
    // 削除した設備のダッシュボードは、開けない
    const response = await apiOk<{ facilities: { children: unknown[] }[] }>(
      request,
      'GET',
      '/equipment',
    );
    expect(response.facilities[0]?.children).toHaveLength(1);
    const dashboard = await api(request, 'GET', '/dashboard?equipmentId=ROBOT-01');
    expect(dashboard.status()).toBe(404);
  });

  test('確認でキャンセルすると、削除しない', async ({ page, request }) => {
    await prepareApp(request);
    await openEquipment(page);
    await rowOf(page, 'SENSOR-01').getByRole('button', { name: '削除' }).click();

    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'キャンセル' }).click();

    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(rowOf(page, 'SENSOR-01')).toHaveCount(1);
  });

  test('削除の確認は、設備の種別ごとに、タイトル・問いかけ・名前の入力の案内を切り替え、上から、タイトル → 問いかけ → 影響の説明 → 名前の入力 → ボタンの順に並ぶ。名前が違うと削除できず、削除しない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);
    const dialog = page.getByTestId('confirm-dialog');
    const cases = [
      { id: 'ROBOT-01', name: '収穫ロボット1', kind: 'ロボット' },
      { id: 'SENSOR-01', name: '環境センサー1', kind: '環境センサー' },
      { id: 'HOUSE-01', name: 'ハウス1', kind: 'ハウス' },
    ];
    for (const { id, name, kind } of cases) {
      await rowOf(page, id).getByRole('button', { name: '削除' }).click();
      await expect(dialog.getByRole('heading')).toHaveText(`${kind}の削除`);
      await expect(page.getByTestId('confirm-question')).toHaveText(`${kind}を削除しますか？`);
      const typed = page.getByTestId('confirm-typed-input');
      await expect(
        dialog.getByLabel(`確認のため、削除する${kind}の名前を入力してください`),
      ).toBeVisible();
      const tops = await Promise.all(
        [
          dialog.getByRole('heading'),
          page.getByTestId('confirm-question'),
          dialog.locator('.dialog-notes'),
          typed,
          dialog.getByRole('button', { name: '削除', exact: true }),
        ].map(async (target) => (await target.boundingBox())?.y ?? Number.NaN),
      );
      expect([...tops].sort((a, b) => a - b)).toEqual(tops);
      // 名前が違うと、削除できない。取り消すと、削除しない
      await typed.fill(`${name}（違う）`);
      await expect(dialog.getByRole('button', { name: '削除', exact: true })).toBeDisabled();
      await dialog.getByRole('button', { name: 'キャンセル' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(rowOf(page, id)).toHaveCount(1);
    }
  });

  test('キーボードで削除を開くと、確認のキャンセルに、フォーカスの枠（3px の実線）が見える。Esc で閉じ、フォーカスは削除のボタンへ戻る', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openEquipment(page);
    const opener = rowOf(page, 'SENSOR-01').getByRole('button', { name: '削除' });
    await opener.focus();

    await page.keyboard.press('Enter');

    const dialog = page.getByTestId('confirm-dialog');
    const cancel = dialog.getByRole('button', { name: 'キャンセル' });
    await expect(cancel).toBeFocused();
    await expect(cancel).toHaveCSS('outline-style', 'solid');
    await expect(cancel).toHaveCSS('outline-width', '3px');
    await shot(page, testInfo, 'uc12-confirm-keyboard-focus');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(rowOf(page, 'SENSOR-01')).toHaveCount(1);
  });

  test('ハウスを削除すると、配下のロボット・センサーも削除する。確認の文言で、その旨を示し、ハウスの名前を入力して確認する（D-28）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);

    await rowOf(page, 'HOUSE-01').getByRole('button', { name: '削除' }).click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toContainText('配下のロボット・環境センサー');
    await expect(dialog).toContainText('元に戻せません');
    await expect(dialog.getByRole('heading')).toHaveText('ハウスの削除');
    await expect(page.getByTestId('confirm-question')).toHaveText('ハウスを削除しますか？');
    await expect(dialog).toContainText('農業情報基盤に送信済みのデータは、削除されません');
    // ハウスの名前を入力するまで、削除できない
    const confirm = dialog.getByRole('button', { name: '削除', exact: true });
    await expect(confirm).toBeDisabled();
    await page.getByTestId('confirm-typed-input').fill('ハウス1');
    await expect(confirm).toBeEnabled();
    await confirmDialog(page, '削除');

    await expect(notice(page)).toHaveText(
      '削除を始めました。データの削除には、数分かかることがあります。',
    );
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByTestId('equipment-empty')).toBeVisible();
    // ダッシュボード・データ入力は、設備がない旨を示す
    await goToMenu(page, 'データ入力');
    await expect(page.getByTestId('no-equipment')).toBeVisible();
  });

  test('削除したロボットのファイルは、取り込みの対象から外れる（ファイルのパスで設備を決めるため、取得しない）。ほかのロボットのファイルは、取り込む', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 2 つ目のロボット（HTTP は、1 設備 = 1 ファイル。複数のファイルは、複数のロボットに言い換える）
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'ROBOT-02',
      equipmentType: 'ROBOT',
      name: '収穫ロボット2',
      facilityId: 'HOUSE-01',
      externalId: 'ROBOT-SAMPLE-02',
    });
    // どちらのロボットにも、ファイルを置いてから、ROBOT-01 を削除する
    await placeFile(
      request,
      'robot',
      'deleted-robot.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 7 } }),
    );
    await placeFile(
      request,
      'robot',
      'second-robot.json',
      robotJson({ hoursAgo: 0.4, fields: { harvestCount: 3 } }),
      { equipmentId: 'ROBOT-02' },
    );
    await openEquipment(page);
    await deleteEquipment(page, 'ROBOT-01');
    await expect(rowOf(page, 'ROBOT-01')).toHaveCount(0);

    await goToMenu(page, '取り込み状況');
    // 削除したロボットのファイルは、取得しない（ファイル 1 件だけ）
    await expect(await runNow(page, 'robot')).toContainText(
      'ファイル 1 件、取り込み 1 件、読み取れなかった記録 0 件',
    );
    await page.goto(`/observations${itemListQuery()}`);
    await expect(page.getByTestId('observation-row').filter({ hasText: 'ROBOT-01' })).toHaveCount(
      0,
    );
    await expect(
      page.getByTestId('observation-row').filter({ hasText: '収穫ロボット2' }),
    ).toContainText('3個');
  });

  test('データ上の識別子を修正しても、取り込みには影響しない（ファイルは、ファイルのパスの設備として取り込まれる。識別子で照合しない）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 2 つ目のロボット（HTTP は、1 設備 = 1 ファイル。複数のファイルは、複数のロボットに言い換える）
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'ROBOT-02',
      equipmentType: 'ROBOT',
      name: '収穫ロボット2',
      facilityId: 'HOUSE-01',
      externalId: 'ROBOT-SAMPLE-02',
    });
    await openEquipment(page);
    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    await page.getByTestId('equipment-edit').getByLabel('データ上の識別子').fill('ROBOT-FILE-9');
    await page.getByTestId('equipment-edit').getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました。');

    await placeFile(
      request,
      'robot',
      'first.json',
      robotJson({ hoursAgo: 0.5, fields: { harvestCount: 7 } }),
    );
    await placeFile(
      request,
      'robot',
      'second.json',
      robotJson({ hoursAgo: 0.4, fields: { harvestCount: 3 } }),
      { equipmentId: 'ROBOT-02' },
    );
    await runJob(request, 'JB-01');

    await goToMenu(page, '取り込み状況');
    // どちらのファイルも、そのファイルのパスの設備のログ（ファイル 1・取得 1・読み取れなかった 0）
    await showIngestionLogs(page);
    const robotLogs = logRows(page).filter({ hasText: 'ロボット' });
    await expect(robotLogs).toHaveCount(2);
    for (const log of await robotLogs.all()) {
      await expect(log.locator('.log-result')).toHaveText('成功');
      await expect(log.locator('td').nth(4)).toHaveText('1');
      await expect(log.locator('td').nth(5)).toHaveText('1');
      await expect(log.locator('td').nth(6)).toHaveText('0');
    }
    await page.goto(`/observations${itemListQuery()}`);
    await expect(
      page.getByTestId('observation-row').filter({ hasText: '収穫ロボット1' }),
    ).toContainText('7個');
    await expect(
      page.getByTestId('observation-row').filter({ hasText: '収穫ロボット2' }),
    ).toContainText('3個');
  });
});

test.describe('一覧とダイアログの構成（SC-10。列・題名・入力欄の並び）', () => {
  test('一覧の列は、種別・設備ID・名称・データ上の識別子・操作だけ（ファイルパス・取得間隔・閲覧できるユーザーの列はない）。操作は、ハウスが 修正・閲覧設定・削除、ロボット・環境センサーが 修正・接続設定・削除', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openEquipment(page);

    await expect(page.getByRole('columnheader')).toHaveText([
      '種別',
      '設備ID',
      '名称',
      'データ上の識別子',
      '操作',
    ]);
    for (const name of ['ファイルパス', '取得間隔', '閲覧できるユーザー']) {
      await expect(page.getByRole('columnheader', { name })).toHaveCount(0);
    }
    await expect(rows(page)).toHaveCount(3);
    for (const row of await rows(page).all()) {
      await expect(row.locator('td')).toHaveCount(5);
    }
    await expect(rowOf(page, 'HOUSE-01').locator('.row-actions button')).toHaveText([
      '修正',
      '閲覧設定',
      '削除',
    ]);
    await expect(rowOf(page, 'ROBOT-01').locator('.row-actions button')).toHaveText([
      '修正',
      '接続設定',
      '削除',
    ]);
    await expect(rowOf(page, 'SENSOR-01').locator('.row-actions button')).toHaveText([
      '修正',
      '接続設定',
      '削除',
    ]);
  });

  for (const viewport of [
    { label: 'デスクトップ', width: 1280, height: 800 },
    { label: 'タブレット', width: 768, height: 1024 },
    { label: 'スマートフォン', width: 375, height: 667 },
  ]) {
    test(`${viewport.label}の幅（${String(viewport.width)}px）でも、一覧は、列が減って、横にスクロールしない`, async ({
      page,
      request,
    }, testInfo) => {
      await prepareApp(request);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openEquipment(page);
      await expect(rows(page)).toHaveCount(3);

      await expectNoHorizontalScroll(page);
      const wrapper = page.locator('.table-scroll').first();
      const overflow = await wrapper.evaluate((node) => node.scrollWidth - node.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await shot(page, testInfo, `uc12-columns-${String(viewport.width)}`);
    });
  }

  test('登録のダイアログの題名は、ハウスが「ハウスの登録」、ロボット・環境センサーが「ロボット・環境センサーの登録」。入力欄は、縦に並ぶ（ハウス: 設備ID・名称。ロボット・環境センサー: 種別・親のハウス・設備ID・名称・データ上の識別子）', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openEquipment(page);

    await openFacilityForm(page);
    await expect(page.getByRole('dialog')).toHaveAccessibleName('ハウスの登録');
    await expect(page.getByTestId('equipment-add-dialog')).toBeVisible();
    expect(await fieldNames(facilityForm(page))).toEqual(['equipmentId', 'name']);
    await expectStackedVertically(facilityForm(page));
    await closeDialog(page);

    await openChildForm(page);
    await expect(page.getByRole('dialog')).toHaveAccessibleName('ロボット・環境センサーの登録');
    expect(await fieldNames(childForm(page))).toEqual([
      'equipmentType',
      'facilityId',
      'equipmentId',
      'name',
      'externalId',
    ]);
    await expectStackedVertically(childForm(page));
    await shot(page, testInfo, 'uc12-add-dialog');
  });

  test('修正のダイアログの題名は、種別ごとに「ハウスの修正」「ロボットの修正」「環境センサーの修正」。入力欄は、縦に並び、設備IDは読み取り専用。ハウスには、データ上の識別子の欄がない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openEquipment(page);
    const edit = page.getByTestId('equipment-edit');

    for (const { id, title } of [
      { id: 'ROBOT-01', title: 'ロボットの修正' },
      { id: 'SENSOR-01', title: '環境センサーの修正' },
    ]) {
      await rowOf(page, id).getByRole('button', { name: '修正' }).click();
      await expect(page.getByRole('dialog')).toHaveAccessibleName(title);
      expect(await fieldNames(edit)).toEqual(['facilityId', 'equipmentId', 'name', 'externalId']);
      await expectStackedVertically(edit);
      await expect(edit.getByLabel('設備ID')).toHaveValue(id);
      await expect(edit.getByLabel('設備ID')).not.toBeEditable();
      await expect(edit.getByLabel('データ上の識別子')).toBeEditable();
      if (id === 'ROBOT-01') {
        await shot(page, testInfo, 'uc12-edit-dialog');
      }
      await closeDialog(page);
    }

    await rowOf(page, 'HOUSE-01').getByRole('button', { name: '修正' }).click();
    await expect(page.getByRole('dialog')).toHaveAccessibleName('ハウスの修正');
    expect(await fieldNames(edit)).toEqual(['equipmentId', 'name']);
    await expectStackedVertically(edit);
    await expect(edit.getByLabel('設備ID')).toHaveValue('HOUSE-01');
    await expect(edit.getByLabel('設備ID')).not.toBeEditable();
    await expect(edit.getByLabel('データ上の識別子')).toHaveCount(0);
    await expect(edit.getByLabel('親のハウス')).toHaveCount(0);
  });
});

test.describe('閲覧設定（ハウスごとの閲覧の割り当て）。ADR-0013。FR-9.8。ハウス側から、一般ユーザーを個別に割り当てる', () => {
  const panel = (page: Page) => page.getByTestId('facility-access');

  test('管理者が、ハウスの行から、閲覧できる一般ユーザーを割り当てると、その一般ユーザーは、そのハウスだけを閲覧できる。外すと、すぐに見えなくなる', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    await prepareApp(request);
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
    });
    await addUser(request, GENERAL);
    await openEquipment(page);

    // 一覧には、閲覧できるユーザーの列はない。ハウスの行にだけ、「閲覧設定」の操作がある（ロボットの行にはない）
    await expect(page.getByRole('columnheader', { name: '閲覧できるユーザー' })).toHaveCount(0);
    await expect(rowOf(page, 'HOUSE-02')).not.toContainText(GENERAL.userName);
    await expect(rowOf(page, 'ROBOT-01').getByRole('button', { name: '閲覧設定' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '閲覧の割り当て' })).toHaveCount(0);

    // ハウス2 の「閲覧設定」で、一般ユーザーを選んで、保存する
    await rowOf(page, 'HOUSE-02').getByRole('button', { name: '閲覧設定' }).click();
    // ダイアログの題名は「閲覧設定」。先頭に、対象のハウスの名前を示す。ユーザーの一覧の表（閲覧・ユーザーID・ユーザー名）がある
    await expect(page.getByRole('dialog')).toHaveAccessibleName('閲覧設定');
    await expect(panel(page).getByTestId('facility-access-target')).toHaveText('ハウス: ハウス2');
    await expect(panel(page).getByRole('columnheader')).toHaveText([
      '閲覧',
      'ユーザーID',
      'ユーザー名',
    ]);
    await expect(
      panel(page).getByTestId('facility-access-row').filter({ hasText: GENERAL.userId }),
    ).toContainText(GENERAL.userName);
    const save = panel(page).getByRole('button', { name: '割り当てを保存' });
    await expect(save).toBeDisabled();
    await panel(page)
      .getByRole('checkbox', { name: `${GENERAL.userName}が閲覧できる` })
      .check();
    await shot(page, testInfo, 'uc12-facility-access');
    await save.click();
    await expect(notice(page)).toHaveText('「ハウス2」の閲覧の割り当てを保存しました。');
    // 保存した割り当ては、「閲覧設定」を開き直すと、チェックされている（ハウス1 は、割り当てなし）
    await page.reload();
    await rowOf(page, 'HOUSE-02').getByRole('button', { name: '閲覧設定' }).click();
    await expect(
      panel(page).getByRole('checkbox', { name: `${GENERAL.userName}が閲覧できる` }),
    ).toBeChecked();
    await closeDialog(page);
    await rowOf(page, 'HOUSE-01').getByRole('button', { name: '閲覧設定' }).click();
    await expect(panel(page).getByTestId('facility-access-target')).toHaveText('ハウス: ハウス1');
    await expect(
      panel(page).getByRole('checkbox', { name: `${GENERAL.userName}が閲覧できる` }),
    ).not.toBeChecked();
    await closeDialog(page);

    // 一般ユーザー（別のブラウザ）: 設備の選択は、ハウス2（と配下）だけ。ハウス1 は、存在しないものとして扱う（404）
    const general = await newUserSession(browser, testInfo, 'general');
    await openAs(general.page, '/', GENERAL);
    const houses = general.page.getByLabel(/^対象(?!の)/);
    await expect(houses).toContainText('ハウス2');
    await expect(houses).not.toContainText('ハウス1');
    await general.page.goto('/viewpoints/harvestSpeed');
    const select = general.page.getByRole('main').getByLabel('対象の設備');
    await expect(select).toContainText('ハウス2');
    await expect(select).toContainText('収穫ロボット2');
    await expect(select).not.toContainText('ハウス1');
    await expect(select).not.toContainText('収穫ロボット1');
    const token = await accessToken(request, GENERAL);
    const status = async (path: string) =>
      (
        await request.fetch(`/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } })
      ).status();
    expect(await status('/dashboard?equipmentId=HOUSE-01')).toBe(404);
    expect(await status('/dashboard?equipmentId=HOUSE-02')).toBe(200);
    expect(await status('/observations?equipmentId=ROBOT-01')).toBe(404);

    // 割り当てを外すと、すぐに（次のリクエストから）見えなくなる
    await rowOf(page, 'HOUSE-02').getByRole('button', { name: '閲覧設定' }).click();
    await panel(page)
      .getByRole('checkbox', { name: `${GENERAL.userName}が閲覧できる` })
      .uncheck();
    await panel(page).getByRole('button', { name: '割り当てを保存' }).click();
    await expect(notice(page)).toHaveText('「ハウス2」の閲覧の割り当てを保存しました。');
    expect(await status('/dashboard?equipmentId=HOUSE-02')).toBe(404);
    await general.context.close();
  });

  test('閲覧設定の先頭に、対象のハウス名を示す。ユーザーが多いときは、表の部分だけが、最大の高さの枠でスクロールし、保存・閉じるのボタンは、枠の外で見えたままになる', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    for (let index = 1; index <= 25; index += 1) {
      const suffix = String(index).padStart(2, '0');
      await addUserWithTemporaryPassword(request, {
        userId: `e2e-many-${suffix}`,
        userName: `多数のユーザー${suffix}`,
        password: GENERAL.password,
        role: 'general',
      });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await openEquipment(page);

    await rowOf(page, 'HOUSE-01').getByRole('button', { name: '閲覧設定' }).click();
    await expect(page.getByTestId('facility-access-dialog')).toBeVisible();
    await expect(panel(page).getByTestId('facility-access-target')).toHaveText('ハウス: ハウス1');
    const scroll = panel(page).locator('.access-scroll');
    await expect(scroll.getByTestId('facility-access-row')).toHaveCount(25);
    const metrics = await scroll.evaluate((node) => ({
      client: node.clientHeight,
      scroll: node.scrollHeight,
      viewport: window.innerHeight,
    }));
    // 表は、枠より高く（スクロールできる）、枠は、画面の半分以下
    expect(metrics.scroll).toBeGreaterThan(metrics.client);
    expect(metrics.client).toBeLessThanOrEqual(metrics.viewport / 2 + 1);
    expect(metrics.client).toBeLessThanOrEqual(420);
    // 保存・閉じるのボタンは、スクロールせずに見える
    await expect(panel(page).getByRole('button', { name: '割り当てを保存' })).toBeInViewport();
    await expect(panel(page).getByRole('button', { name: '閉じる' })).toBeInViewport();
    await shot(page, testInfo, 'uc12-facility-access-many');
    // 枠の末尾のユーザーは、枠をスクロールすると、選べる
    const last = scroll.getByRole('checkbox', { name: '多数のユーザー25が閲覧できる' });
    await last.scrollIntoViewIfNeeded();
    await last.check();
    await panel(page).getByRole('button', { name: '割り当てを保存' }).click();
    await expect(notice(page)).toHaveText('「ハウス1」の閲覧の割り当てを保存しました。');
  });
});

test.describe('権限: 設備を変更する権限のない利用者（閲覧者）は、参照のみ', () => {
  test('閲覧者には、登録・修正・削除の操作を表示せず、構成を参照できる。サーバー側でも拒否する', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await addUser(request, VIEWER);

    await openEquipment(page, VIEWER);

    await expect(page.getByTestId('permission-notice')).toHaveText(
      '設備を変更する権限がありません。参照のみできます。',
    );
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByRole('button', { name: '修正' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '削除' })).toHaveCount(0);
    // 閲覧設定（ユーザーを管理する権限が要る）の操作も、表示しない
    await expect(page.getByRole('button', { name: '閲覧設定' })).toHaveCount(0);
    // 登録のボタンも、フォームも、ない
    await expect(page.getByRole('button', { name: 'ハウスの登録' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ロボット・環境センサーの登録' })).toHaveCount(0);
    await expect(facilityForm(page)).toHaveCount(0);
    await shot(page, testInfo, 'uc12-readonly');
    const login = await request.post('/api/v1/auth/login', {
      data: { userId: VIEWER.userId, password: VIEWER.password },
    });
    const { accessToken } = (await login.json()) as { accessToken: string };
    const denied = await request.fetch('/api/v1/equipment/ROBOT-01', {
      method: 'DELETE',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(denied.status()).toBe(403);
  });
});

test.describe('シナリオ: 構成の登録から、取り込み・確認・復旧の記録・連携までの運用の一連（UC-13 → UC-14 → UC-12 → UC-15 → UC-08・09 → UC-01 → UC-10 → UC-05 → UC-02・04 → UC-06 → UC-18 → UC-11・16 → UC-22 → UC-13）', () => {
  test('ログイン → 利用者・構成の登録 → 取り込みの設定 → 取り込み → 状態の確認 → 異常の通知 → 復旧の記録 → 連携 → 別の利用者の既読 → ログアウトまで、続けて行える', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    // 前提: 設備のない状態（設備が 1 件もない）
    await prepareApp(request, { equipment: false });
    await alignBrowserClock(page);

    // UC-13: ログインする
    await openAs(page, '/');
    await expect(page.getByText(E2E_USER.userName)).toBeVisible();

    // UC-14: 別の利用者（農作業者B）を登録する
    await goToMenu(page, 'ユーザー');
    // ユーザーの登録は、ダイアログで行う
    await page.getByRole('button', { name: 'ユーザーの登録' }).click();
    const userForm = page.getByTestId('user-add');
    await userForm.getByLabel('ユーザーID').fill(USER_B.userId);
    await userForm.getByLabel('ユーザー名').fill(USER_B.userName);
    await userForm.getByLabel(/^パスワード(?!の確認)/).fill(USER_B.password);
    await userForm.getByLabel('パスワードの確認').fill(USER_B.password);
    await userForm.getByLabel('ロール').selectOption(USER_B.role);
    await userForm.getByRole('button', { name: '登録する' }).click();
    await expect(page.getByTestId('users-notice')).toHaveText('登録しました。');
    await expect(page.getByTestId('user-row').filter({ hasText: USER_B.userId })).toBeVisible();
    // 管理者が決めたパスワードは、一時のもの（D-45）。利用者Bが、パスワードの変更を済ませた状態にして、続ける
    await settlePassword(request, USER_B);

    // UC-12: ハウス・ロボット・環境センサーを登録する（データ上の識別子で、ファイルの内容と対応づける）
    await goToMenu(page, 'ハウス・設備');
    await addFacility(page, 'HOUSE-01', 'ハウス1');
    await expect(notice(page)).toHaveText('登録しました。');
    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-01',
      id: 'ROBOT-01',
      name: '収穫ロボット1',
      externalId: ROBOT_EXTERNAL_ID,
    });
    await expect(rowOf(page, 'ROBOT-01')).toBeVisible();
    await addChild(page, {
      type: 'SENSOR',
      facility: 'HOUSE-01',
      id: 'SENSOR-01',
      name: '環境センサー1',
      externalId: SENSOR_EXTERNAL_ID,
    });
    await expect(rows(page)).toHaveCount(3);
    await shot(page, testInfo, 'uc12-scenario-equipment');

    // UC-15: 取り込みの設定を確認し、設備の接続テストを行う（ファイルのパス・接続を設定していない設備は、接続できない旨を示す）
    await goToMenu(page, '取り込み状況');
    await expect(page.getByTestId('source-robot')).toBeVisible();
    // （接続テストは、設備の「接続設定」のダイアログで行う。終わったら、取り込み状況へ戻る）
    await expect(await testEquipmentConnection(page, 'ROBOT-01')).toContainText('接続');
    await openIngestion(page);

    // UC-08・UC-09: ファイルサーバーのファイルを、「すべての設備を即時取得」で取り込む（環境センサーは、異常な温度）
    await placeFile(
      request,
      'robot',
      'robot.json',
      robotJson({
        hoursAgo: 1,
        fields: { harvestCount: 10, operatingHours: 0.25, statusCode: 'HARVESTING' },
      }),
    );
    await placeFile(
      request,
      'environment-sensor',
      'sensor.json',
      sensorJson({ hoursAgo: 0.5, temperature: 40, humidity: 60, illuminance: 30000, co2: 900 }),
    );
    await expect(await runNow(page, 'robot')).toContainText('取得しました（成功）');
    await expect(await runNow(page, 'environment-sensor')).toContainText('取得しました（成功）');
    await showIngestionLogs(page);
    await expect(logRows(page)).toHaveCount(2);

    // UC-01: ダッシュボードで、観点の状態を確認する（環境適応性は異常）
    await goToMenu(page, 'ダッシュボード');
    await expect(page.getByTestId('period-environmentalAdaptability')).toContainText('異常');
    await shot(page, testInfo, 'uc12-scenario-dashboard');

    // UC-10・UC-05: 異常の通知（ヘッダーの未読の件数）から、通知の一覧を開く
    await expect(unreadBadge(page)).not.toHaveText('0');
    const unread = Number(await unreadBadge(page).textContent());
    await page.getByRole('link', { name: /未読の通知/ }).click();
    const alert = page
      .getByTestId('notification-row')
      .filter({ hasText: '環境適応性' })
      .filter({ hasText: '環境センサー1' })
      .filter({ hasText: '［現在' });
    await expect(alert).toContainText('異常');

    // UC-02・UC-04: 通知から観点の詳細（ダッシュボード上のドロワー）を開き、診断と推奨アクションを確認する（開くと、その通知は既読になる）
    await alert.getByRole('link', { name: '詳細を確認' }).click();
    const drawer = page.getByRole('dialog', { name: '環境適応性の詳細' });
    await expect(drawer.getByRole('heading', { name: '環境適応性', level: 2 })).toBeVisible();
    await expect(page.getByTestId('recommended-action')).toBeVisible();
    await expect(unreadBadge(page)).toHaveText(String(unread - 1));
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // UC-06: 復旧の対応を記録する（ロボットの故障情報）。保存すると、関連する観点のステータスを示す
    await goToMenu(page, 'データ入力');
    await fillEntryForm(page, {
      equipment: 'ROBOT-01',
      category: 'FAILURE',
      observedAt: '2026-10-09T11:30',
      items: { 故障回数: '1', 復旧に要した時間: '30' },
      note: '通信ケーブルを交換した',
    });
    await saveEntry(page);
    await expect(page.getByTestId('entry-result')).toBeVisible();
    // 耐久性: MTBF ＝ 稼働時間 0.25 時間 ÷ 故障 1 回 ＝ 0.25 時間（100 時間未満）→ 異常（robot-health.md）
    await expectRelatedStatus(page, 'durability', '異常');

    // UC-18: 入力済みデータの一覧で、記録を確認し、修正する。変更履歴に、登録・編集が残る
    await page.getByRole('link', { name: '入力済みデータの一覧へ' }).first().click();
    await expect(page.getByTestId('entry-row')).toHaveCount(1);
    await expect(page.getByTestId('entry-row')).toContainText('通信ケーブルを交換した');
    await page.getByRole('button', { name: '修正' }).click();
    await page
      .getByTestId('entry-edit')
      .getByLabel('備考（所感・補足情報）')
      .fill('通信ケーブルとコネクタを交換した');
    await page.getByTestId('entry-edit').getByRole('button', { name: '保存' }).click();
    await expect(page.getByTestId('entries-notice').getByRole('heading')).toHaveText(
      '修正しました',
    );
    await page
      .getByRole('navigation', { name: 'メニュー' })
      .getByRole('link', { name: '変更履歴', exact: true })
      .click();
    await expect(page.getByTestId('audit-row').filter({ hasText: '手動入力' })).toHaveCount(2);

    // UC-11・UC-16: 連携を実行し、連携の状況（送信済み・キューの件数）を確認する
    await advanceMinutes(request, 6);
    await runJob(request, 'JB-03');
    await goToMenu(page, '取り込み状況');
    await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
    await showFederation(page);
    await expect(federationRows(page).first().locator('.log-result')).toHaveText('送信済み');
    await expect(page.getByTestId('queue-HELD')).toContainText('0');
    await shot(page, testInfo, 'uc12-scenario-federation');

    // UC-22: 別の利用者（B）は、同じ通知を、自分の未読として見る（Aが読んだ1件も、Bには未読）。既読にしても、Aの既読は変わらない
    await page.reload();
    await expect(unreadBadge(page)).not.toHaveText('0');
    const unreadForA = Number(await unreadBadge(page).textContent());
    const b = await newUserSession(browser, testInfo, 'user-b');
    await openAs(b.page, '/notifications', USER_B);
    await expect(unreadBadge(b.page)).toHaveText(String(unreadForA + 1));
    await b.page.getByRole('button', { name: 'すべての通知を既読にする' }).click();
    await confirmDialog(b.page, '既読にする');
    await expect(unreadBadge(b.page)).toHaveText('0');
    await page.reload();
    await expect(unreadBadge(page)).toHaveText(String(unreadForA));
    await b.context.close();

    // UC-13: ログアウトする
    await logout(page);
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
  });
});

test.describe('設備の登録の案内（SC-10-5・SC-10-9）', () => {
  test('SC-10-5: 設備IDに使える文字の説明を、ハウス・ロボット・環境センサーの登録のダイアログに示す。ファイルのパス・取得間隔・接続は、登録のあとに「接続設定」で設定する旨も示す。修正のダイアログには、設備IDの入力も説明もない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openEquipment(page);

    await openFacilityForm(page);
    const rule = page.getByTestId('equipment-id-rule');
    await expect(rule).toContainText(
      '設備IDに使える文字は、英数字・ハイフン（-）・アンダースコア（_）',
    );
    await expect(rule).toContainText('先頭は英数字、100 文字以内');
    await expect(rule).toContainText('登録後は、変更できません');
    await closeDialog(page);

    await openChildForm(page);
    await expect(rule).toContainText('英数字・ハイフン（-）・アンダースコア（_）');
    // ファイルのパス・取得間隔・接続は、登録のあとに「接続設定」で設定する旨を示す（ファイルのパスの案内は、「接続設定」にある）
    await expect(page.getByTestId('equipment-connection-after-register')).toHaveText(
      'ファイルパス・取得間隔・接続は、登録したあと、一覧の「接続設定」で設定します。',
    );
    await expect(page.getByTestId('equipment-file-path-guide')).toHaveCount(0);
    await shot(page, testInfo, 'uc12-register-guide');
    await closeDialog(page);

    // 修正: 設備IDは変更できない（入力も、説明もない）。ファイルのパスの案内は、修正にはない（「接続設定」にある）
    await rowOf(page, 'ROBOT-01').getByRole('button', { name: '修正' }).click();
    await expect(page.getByTestId('equipment-edit')).toBeVisible();
    await expect(page.getByTestId('equipment-id-rule')).toHaveCount(0);
    await expect(page.getByTestId('equipment-file-path-guide')).toHaveCount(0);
    await closeDialog(page);
    // 「接続設定」: ロボットには、ファイルのパスの案内を示す
    await openConnectionDialog(page, 'ROBOT-01');
    await expect(page.getByTestId('equipment-file-path-guide')).toContainText(
      'ファイルのパスを設定すると、取り込みの対象になります',
    );
    await closeDialog(page);
    await rowOf(page, 'HOUSE-01').getByRole('button', { name: '修正' }).click();
    await expect(page.getByTestId('equipment-edit')).toBeVisible();
    await expect(page.getByTestId('equipment-id-rule')).toHaveCount(0);
    await expect(page.getByTestId('equipment-file-path-guide')).toHaveCount(0);
    await expect(page.getByTestId('equipment-connection')).toHaveCount(0);
  });

  test('SC-10-9: ハウスを登録すると、続けてロボット・環境センサーを登録する案内を示し、ボタンで登録のダイアログを開ける。ロボット・環境センサーを登録すると、データ入力へ進む案内を示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);
    await expect(page.getByTestId('equipment-next-step')).toHaveCount(0);

    await addFacility(page, 'HOUSE-A', 'Aハウス');

    await expect(notice(page)).toHaveText('登録しました。');
    const next = page.getByTestId('equipment-next-step');
    await expect(next).toContainText(
      'ハウスを登録しました。続けて、ロボット・環境センサーを登録できます',
    );
    await shot(page, testInfo, 'uc12-next-after-facility');
    await page.getByTestId('equipment-next-register-child').click();
    await expect(childForm(page)).toBeVisible();
    await expect(next).toHaveCount(0);

    await addChild(page, {
      type: 'ROBOT',
      facility: 'HOUSE-A',
      id: 'ROBOT-A',
      name: 'A収穫ロボット',
    });

    await expect(notice(page)).toHaveText('登録しました。');
    await expect(next).toContainText('ロボット・環境センサーを登録しました');
    await expect(next).toContainText(
      '自動取り込みは、一覧の「接続設定」で、ファイルパス・取得間隔・接続を設定します。手動入力でも、データを追加できます',
    );
    await expect(page.getByTestId('equipment-next-register-child')).toHaveCount(0);
    await shot(page, testInfo, 'uc12-next-after-child');
    await page.getByTestId('equipment-next-data-entry').click();
    await expect(page).toHaveURL(/\/data-entry$/);
  });

  test('次の案内は、登録のダイアログを開くと消える', async ({ page, request }) => {
    await prepareApp(request, { equipment: false });
    await openEquipment(page);
    await addFacility(page, 'HOUSE-A', 'Aハウス');
    await expect(page.getByTestId('equipment-next-step')).toBeVisible();

    await openChildForm(page);
    await expect(page.getByTestId('equipment-next-step')).toHaveCount(0);
  });
});
