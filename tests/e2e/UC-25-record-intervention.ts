/**
 * UC-25 人の介入を記録する（SC-05 の通知の行から。SC-17 のダイアログ。FR-10.1、FR-10.2）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、通知一覧（UC-22）の通知の「介入を記録」から、記録のダイアログを開く（設備と関連する通知が選ばれる）
 *               2. 農作業者が、開始・終了の日時、種別、作業内容、作業人数、待ち時間（任意）、メモを入力する
 *               3. システムが、入力内容を検証して保存し、記録・変更履歴を残す
 *   代替フロー  入力が不正な場合は、エラーを示して再入力を促す。記録の修正（関連する通知の解除を含む）・削除は、確認つき（論理削除）。
 *               権限がない場合は、記録・修正・削除の操作を出さない
 *   事後条件    介入記録が保存され、通知の行に、紐づく介入として表示される。通知の状態（未読・既読）は変わらない
 *
 * このファイルの範囲: 通知一覧からの記録・修正・削除と、通知の行の、紐づく介入の表示。「人の介入」画面（UC-26）からの記録・修正は、画面の追加後に、
 * 同じダイアログで行う（付け替えの操作と、閲覧範囲外の設備が選べないことの確認も、その画面の E2E で行う）。
 * 値の同値分割: 設備が決まる通知（設備・ハウス）／決まらない通知（取り込みの失敗）、必須の欄（空・入力）、作業人数（0・1・100・101）、待ち時間（未入力・0・経過時間と同じ・
 * 経過時間より長い）、種別（計画外・計画的）と作業内容の組み合わせ、利用者（記録の権限あり・なし）、画面の幅（広い・狭い）。
 */

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  HOUSE_ID,
  SENSOR_ID,
  VIEWER,
  addUser,
  alignBrowserClock,
  apiOk,
  confirmDialog,
  openAs,
  prepareApp,
  unreadBadge,
} from './support/app.ts';
import {
  failIngestion,
  listNotifications,
  seedAbnormalEnvironment,
} from './support/notifications.ts';
import { expectNoHorizontalScroll, locatorOf } from './support/pages.ts';
import { shot } from './support/viewpoint-scenarios.ts';

const rows = locatorOf('notification-row');
const dialogOf = locatorOf('intervention-dialog');

/** 介入記録の応答（API）。 */
interface ApiIntervention {
  readonly interventionId: string;
  readonly equipmentId: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly kind: string;
  readonly workType: string;
  readonly workerCount: number;
  readonly waitMinutes?: number;
  readonly notificationId?: string;
  readonly note?: string;
}

/** 環境センサーの、状態の悪化の通知（設備が決まる通知）を 1 件作り、その通知の識別子を返す。 */
async function prepareSensorNotification(request: APIRequestContext): Promise<string> {
  await prepareApp(request);
  await seedAbnormalEnvironment(request);
  const sensorNotifications = (await listNotifications(request)).filter(
    (item) => item.kind === 'STATUS_CHANGE' && item.equipmentId === SENSOR_ID,
  );
  // 画面の行と対応づけるため、環境センサーの通知は、1 件だけ
  expect(sensorNotifications, '環境センサーの通知').toHaveLength(1);
  return sensorNotifications[0]?.notificationId ?? '';
}

/** 通知に紐づく介入（API）。 */
async function linkedInterventions(
  request: APIRequestContext,
  notificationId: string,
): Promise<ApiIntervention[]> {
  const body = await apiOk<{ items: ApiIntervention[] }>(
    request,
    'GET',
    `/interventions?notificationId=${notificationId}`,
  );
  return body.items;
}

/** 通知に紐づく介入を、API で 1 件記録する（前提の用意）。 */
async function recordViaApi(
  request: APIRequestContext,
  notificationId: string,
  overrides: Partial<Record<string, unknown>> = {},
): Promise<ApiIntervention> {
  return apiOk<ApiIntervention>(request, 'POST', '/interventions', {
    equipmentId: SENSOR_ID,
    startedAt: '2026-10-09T01:00:00.000Z',
    endedAt: '2026-10-09T02:30:00.000Z',
    kind: 'UNPLANNED',
    workType: 'ADJUSTMENT',
    workerCount: 2,
    notificationId,
    ...overrides,
  });
}

/** 通知の一覧を開く（既読状態は「すべて」）。 */
async function openNotifications(page: Page, as?: typeof VIEWER): Promise<void> {
  await alignBrowserClock(page);
  await openAs(page, '/notifications?readState=ALL', as);
  await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
}

/** 環境センサーの通知の行（設備の列が「環境センサー1」）。 */
const sensorRow = (page: Page) => rows(page).filter({ hasText: '（環境センサー1）' }).first();

/** 通知の行の「介入を記録」を押して、ダイアログを開く。 */
async function openRecordDialog(page: Page): Promise<void> {
  await sensorRow(page).getByRole('button', { name: '介入を記録' }).click();
  await expect(dialogOf(page)).toBeVisible();
}

/** ダイアログの必須の欄を入力する（開始・終了は、時計の固定した日時〔2026-10-09 12:00〕より前）。 */
async function fillRequired(page: Page): Promise<void> {
  const dialog = dialogOf(page);
  await dialog.getByLabel('開始日時（日本時間）').fill('2026-10-09T10:00');
  await dialog.getByLabel('終了日時（日本時間）').fill('2026-10-09T11:30');
  await dialog.getByLabel('種別').selectOption('UNPLANNED');
  await dialog.getByLabel('作業内容').selectOption('ADJUSTMENT');
}

const fieldError = (page: Page, name: string) =>
  dialogOf(page).locator(`[data-field="${name}"] .field-error`);

test.describe('基本フロー: 通知の行から、介入を記録する', () => {
  test('「介入を記録」を押すと、設備と関連する通知が選ばれた状態でダイアログが開き（開始は空欄、終了はいま、作業人数は 1）、記録すると、通知の行に、紐づく介入が表示される。通知は未読のまま', async ({
    page,
    request,
  }, testInfo) => {
    const notificationId = await prepareSensorNotification(request);
    await openNotifications(page);
    const unreadBefore = await unreadBadge(page).innerText();

    // 1. 通知の「介入を記録」から、ダイアログを開く
    await openRecordDialog(page);
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: '介入を記録' })).toBeVisible();
    // 設備は、通知の設備に固定（選択欄ではない）。関連する通知が示される
    await expect(dialog.getByTestId('intervention-equipment')).toContainText('環境センサー1');
    await expect(dialog.getByRole('combobox', { name: /設備/ })).toHaveCount(0);
    await expect(dialog.getByTestId('intervention-notification')).toContainText('環境適応性');
    // 開始は空欄（必ず入力させる）。終了は、いま（時計を固定した日時）。作業人数は 1。種別は未選択
    await expect(dialog.getByLabel('開始日時（日本時間）')).toHaveValue('');
    await expect(dialog.getByLabel('終了日時（日本時間）')).toHaveValue('2026-10-09T12:00');
    await expect(dialog.getByLabel('作業人数（人）')).toHaveValue('1');
    await expect(dialog.getByLabel('種別')).toHaveValue('');
    // 最初のフォーカスは、開始日時（空の必須の欄）
    await expect(dialog.getByLabel('開始日時（日本時間）')).toBeFocused();
    await shot(page, testInfo, 'uc25-dialog');

    // 2. 入力する
    await fillRequired(page);
    await expect(dialog.getByText('経過時間: 1 時間 30 分')).toBeVisible();
    await dialog.getByLabel('作業人数（人）').fill('2');
    await dialog.getByLabel('待ち時間（分）').fill('15');
    await dialog.getByLabel('メモ').fill('センサーの設定を調整した');

    // 3. 保存する
    await dialog.getByRole('button', { name: '記録する' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('interventions-notice')).toContainText('介入を記録しました。');
    const row = sensorRow(page);
    await expect(row.getByTestId('notification-interventions-linked')).toContainText(
      'この通知に紐づく介入（1 件）',
    );
    const item = row.getByTestId('notification-intervention');
    await expect(item).toContainText('計画外・異常・注意への調整');
    await expect(item).toContainText('1 時間 30 分');
    await expect(item).toContainText('2 人');
    // 保存の内容（API）。通知の状態（未読・既読）は変わらない
    const [saved, ...rest] = await linkedInterventions(request, notificationId);
    expect(rest).toHaveLength(0);
    expect(saved).toMatchObject({
      equipmentId: SENSOR_ID,
      startedAt: '2026-10-09T01:00:00.000Z',
      endedAt: '2026-10-09T02:30:00.000Z',
      kind: 'UNPLANNED',
      workType: 'ADJUSTMENT',
      workerCount: 2,
      waitMinutes: 15,
      notificationId,
      note: 'センサーの設定を調整した',
    });
    await expect(row).toHaveAttribute('data-read-state', 'UNREAD');
    await expect(unreadBadge(page)).toHaveText(unreadBefore);
    await shot(page, testInfo, 'uc25-recorded');
  });

  test('待ち時間は、空欄なら「不明」として保存し（0 と区別する）、0 を入力すれば 0 として保存する', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    await openNotifications(page);

    // 空欄: 待ち時間を保存しない（不明）
    await openRecordDialog(page);
    await fillRequired(page);
    await dialogOf(page).getByRole('button', { name: '記録する' }).click();
    await expect(dialogOf(page)).toBeHidden();
    // 0 分: 0 として保存する
    await openRecordDialog(page);
    await fillRequired(page);
    await dialogOf(page).getByLabel('待ち時間（分）').fill('0');
    await dialogOf(page).getByRole('button', { name: '記録する' }).click();
    await expect(dialogOf(page)).toBeHidden();

    await expect(sensorRow(page).getByTestId('notification-intervention')).toHaveCount(2);
    const saved = await linkedInterventions(request, notificationId);
    expect(saved.map((item) => item.waitMinutes).sort()).toEqual([0, undefined]);
  });

  test('種別を切り替えると、作業内容の選択肢が、種別に合うものに変わる（計画外・計画的。どちらも「その他」を含む）', async ({
    page,
    request,
  }) => {
    await prepareSensorNotification(request);
    await openNotifications(page);
    await openRecordDialog(page);
    const dialog = dialogOf(page);
    const options = () => dialog.getByLabel('作業内容').locator('option').allTextContents();

    // 種別が未選択の間は、作業内容を選べない
    await expect(dialog.getByLabel('作業内容')).toBeDisabled();
    await dialog.getByLabel('種別').selectOption('UNPLANNED');
    await expect(options()).resolves.toEqual([
      '選択してください',
      '故障の復旧',
      '異常・注意への調整',
      '誤動作の確認・リセット',
      'その他',
    ]);
    await dialog.getByLabel('作業内容').selectOption('FAILURE_RECOVERY');
    await dialog.getByLabel('種別').selectOption('PLANNED');

    await expect(options()).resolves.toEqual([
      '選択してください',
      '点検',
      '清掃',
      '部品の交換',
      '設定・ソフトの更新',
      '調整・校正',
      'その他',
    ]);
    // 種別に合わなくなった作業内容は、空に戻る
    await expect(dialog.getByLabel('作業内容')).toHaveValue('');
  });

  test('設備が決まらない通知（取り込みの失敗）には、「介入を記録」を出さない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await failIngestion(request, ['robot']);
    await openNotifications(page);

    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('データ取得失敗');
    await expect(page.getByRole('button', { name: '介入を記録' })).toHaveCount(0);
    await expect(page.getByTestId('notification-interventions')).toHaveCount(0);
  });

  test('ハウスの通知（設備がハウス）にも、「介入を記録」を出し、設備はハウスに固定される', async ({
    page,
    request,
  }) => {
    await prepareSensorNotification(request);
    await openNotifications(page);
    const houseRow = rows(page).filter({ hasText: 'データ活用度合い' }).first();

    await houseRow.getByRole('button', { name: '介入を記録' }).click();

    await expect(dialogOf(page).getByTestId('intervention-equipment')).toContainText('ハウス1');
  });
});

test.describe('代替フロー: 入力が不正な場合は、エラーを示して再入力を促す', () => {
  test('必須の欄が空のまま記録すると、項目ごとにエラーを示し、最初のエラーの項目へフォーカスを移す。保存しない', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    await openNotifications(page);
    await openRecordDialog(page);
    const dialog = dialogOf(page);
    await dialog.getByLabel('作業人数（人）').fill('');

    await dialog.getByRole('button', { name: '記録する' }).click();

    await expect(fieldError(page, 'startedAt')).toContainText('開始日時を入力してください。');
    await expect(fieldError(page, 'kind')).toContainText('種別を選択してください。');
    await expect(fieldError(page, 'workType')).toContainText('作業内容を選択してください。');
    await expect(fieldError(page, 'workerCount')).toContainText('作業人数を入力してください。');
    await expect(dialog.getByRole('alert')).toContainText('入力内容に誤りがあります（4件）。');
    await expect(dialog.getByLabel('開始日時（日本時間）')).toBeFocused();
    await expect(dialog).toBeVisible();
    expect(await linkedInterventions(request, notificationId)).toHaveLength(0);
  });

  test('終了が開始より前・未来の日時・作業人数の範囲外（0・101）・待ち時間が経過時間より長い場合は、項目ごとにエラーを示す', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    await openNotifications(page);
    await openRecordDialog(page);
    const dialog = dialogOf(page);
    await fillRequired(page);

    // 終了が開始より前
    await dialog.getByLabel('終了日時（日本時間）').fill('2026-10-09T09:00');
    await dialog.getByRole('button', { name: '記録する' }).click();
    await expect(fieldError(page, 'endedAt')).toContainText(
      '終了日時は、開始日時より後にしてください。',
    );
    // 未来の日時（時計の固定した日時 12:00 より後。許容の 5 分を超える）
    await dialog.getByLabel('開始日時（日本時間）').fill('2026-10-09T12:30');
    await dialog.getByLabel('終了日時（日本時間）').fill('2026-10-09T13:00');
    await dialog.getByRole('button', { name: '記録する' }).click();
    await expect(fieldError(page, 'startedAt')).toContainText(
      '開始日時に未来の日時は指定できません。',
    );
    await expect(fieldError(page, 'endedAt')).toContainText(
      '終了日時に未来の日時は指定できません。',
    );
    // 作業人数: 0 と 101
    await dialog.getByLabel('開始日時（日本時間）').fill('2026-10-09T10:00');
    await dialog.getByLabel('終了日時（日本時間）').fill('2026-10-09T11:30');
    await dialog.getByLabel('作業人数（人）').fill('0');
    await dialog.getByRole('button', { name: '記録する' }).click();
    await expect(fieldError(page, 'workerCount')).toContainText(
      '作業人数は 1 以上で指定してください。',
    );
    await dialog.getByLabel('作業人数（人）').fill('101');
    await dialog.getByRole('button', { name: '記録する' }).click();
    await expect(fieldError(page, 'workerCount')).toContainText(
      '作業人数は 100 以下で指定してください。',
    );
    // 待ち時間が、経過時間（90 分）より長い
    await dialog.getByLabel('作業人数（人）').fill('1');
    await dialog.getByLabel('待ち時間（分）').fill('91');
    await dialog.getByRole('button', { name: '記録する' }).click();
    await expect(fieldError(page, 'waitMinutes')).toContainText(
      '待ち時間は、経過時間（終了 − 開始）以下で指定してください。',
    );
    expect(await linkedInterventions(request, notificationId)).toHaveLength(0);

    // 境界: 作業人数 100・待ち時間 = 経過時間（90 分）は、保存できる
    await dialog.getByLabel('作業人数（人）').fill('100');
    await dialog.getByLabel('待ち時間（分）').fill('90');
    await dialog.getByRole('button', { name: '記録する' }).click();
    await expect(dialog).toBeHidden();
    const [saved] = await linkedInterventions(request, notificationId);
    expect(saved).toMatchObject({ workerCount: 100, waitMinutes: 90 });
  });
});

test.describe('代替フロー: 記録の修正・削除（通知の行から）', () => {
  test('修正すると、内容を更新して通知の行に反映する。修正でも、通知との紐づけは保たれる', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    const created = await recordViaApi(request, notificationId, { note: '調整した' });
    await openNotifications(page);
    const row = sensorRow(page);

    await row.getByRole('button', { name: '修正' }).click();

    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: '介入記録の修正' })).toBeVisible();
    await expect(dialog.getByLabel('開始日時（日本時間）')).toHaveValue('2026-10-09T10:00');
    await expect(dialog.getByLabel('終了日時（日本時間）')).toHaveValue('2026-10-09T11:30');
    await expect(dialog.getByLabel('作業人数（人）')).toHaveValue('2');
    await expect(dialog.getByLabel('メモ')).toHaveValue('調整した');
    await dialog.getByLabel('作業人数（人）').fill('3');
    await dialog.getByRole('button', { name: '保存' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('interventions-notice')).toContainText(
      '介入記録を修正しました。',
    );
    await expect(row.getByTestId('notification-intervention')).toContainText('3 人');
    const [saved] = await linkedInterventions(request, notificationId);
    expect(saved).toMatchObject({
      interventionId: created.interventionId,
      workerCount: 3,
      notificationId,
    });
  });

  test('修正で、通知との紐づけを解除すると、設備を選び直せ、通知の行から、その介入が消える', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    const created = await recordViaApi(request, notificationId);
    await openNotifications(page);
    await sensorRow(page).getByRole('button', { name: '修正' }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByTestId('intervention-equipment')).toBeVisible();

    await dialog.getByLabel('関連する通知').selectOption({ label: '紐づけなし' });
    // 設備を選び直せる（ハウスの下に、ロボット・センサー）
    await dialog.getByLabel('設備').selectOption(HOUSE_ID);
    await dialog.getByRole('button', { name: '保存' }).click();

    await expect(dialog).toBeHidden();
    await expect(sensorRow(page).getByTestId('notification-intervention')).toHaveCount(0);
    expect(await linkedInterventions(request, notificationId)).toHaveLength(0);
    const all = await apiOk<{ items: ApiIntervention[] }>(request, 'GET', '/interventions');
    const unlinked = all.items.find((item) => item.interventionId === created.interventionId);
    expect(unlinked?.equipmentId).toBe(HOUSE_ID);
    expect(unlinked).not.toHaveProperty('notificationId');
  });

  test('削除は、確認（設備・開始日時・種別・作業内容）を求める。キャンセルすれば削除せず、確認すれば、通知の行から消える', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    await recordViaApi(request, notificationId);
    await openNotifications(page);
    const row = sensorRow(page);

    await row.getByRole('button', { name: '削除' }).click();

    const confirm = page.getByTestId('confirm-dialog');
    await expect(confirm).toContainText('環境センサー1');
    await expect(confirm).toContainText('計画外');
    await expect(confirm).toContainText('異常・注意への調整');
    await confirm.getByRole('button', { name: 'キャンセル' }).click();
    await expect(confirm).toBeHidden();
    expect(await linkedInterventions(request, notificationId)).toHaveLength(1);

    await row.getByRole('button', { name: '削除' }).click();
    await confirmDialog(page, '削除');

    await expect(page.getByTestId('interventions-notice')).toContainText(
      '介入記録を削除しました。',
    );
    await expect(row.getByTestId('notification-intervention')).toHaveCount(0);
    expect(await linkedInterventions(request, notificationId)).toHaveLength(0);
  });
});

test.describe('代替フロー: 権限がない場合は、記録・修正・削除の操作を出さない', () => {
  test('記録の権限がない閲覧者には、「介入を記録」・修正・削除を出さず、紐づく介入は、読める', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    await recordViaApi(request, notificationId);
    await addUser(request, VIEWER);
    await openNotifications(page, VIEWER);
    const row = sensorRow(page);

    await expect(row.getByTestId('notification-intervention')).toHaveCount(1);
    await expect(page.getByRole('button', { name: '介入を記録' })).toHaveCount(0);
    await expect(row.getByRole('button', { name: '修正' })).toHaveCount(0);
    await expect(row.getByRole('button', { name: '削除' })).toHaveCount(0);
  });
});

test.describe('ダイアログの操作と画面の幅', () => {
  test('Esc で閉じる（保存しない）。閉じたら、開いたボタンへフォーカスが戻る。Tab はダイアログの中を循環する', async ({
    page,
    request,
  }) => {
    const notificationId = await prepareSensorNotification(request);
    await openNotifications(page);
    const opener = sensorRow(page).getByRole('button', { name: '介入を記録' });

    await opener.click();
    await expect(dialogOf(page)).toBeVisible();
    // ダイアログの外へフォーカスが出ない（最後のボタンから Tab で、先頭へ戻る）
    await dialogOf(page).getByRole('button', { name: 'キャンセル' }).focus();
    await page.keyboard.press('Tab');
    await expect(dialogOf(page).getByRole('button', { name: '閉じる' })).toBeFocused();
    await page.keyboard.press('Escape');

    await expect(dialogOf(page)).toBeHidden();
    await expect(opener).toBeFocused();
    expect(await linkedInterventions(request, notificationId)).toHaveLength(0);
  });

  test('狭い画面（スマートフォン）でも、通知の行から、横にスクロールせず、介入を記録できる', async ({
    page,
    request,
  }, testInfo) => {
    const notificationId = await prepareSensorNotification(request);
    await page.setViewportSize({ width: 375, height: 800 });
    await openNotifications(page);
    await expect(sensorRow(page).getByRole('button', { name: '介入を記録' })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await openRecordDialog(page);
    const dialog = dialogOf(page);
    await fillRequired(page);
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'uc25-dialog-mobile');
    await dialog.getByRole('button', { name: '記録する' }).click();

    await expect(dialog).toBeHidden();
    await expect(sensorRow(page).getByTestId('notification-intervention')).toHaveCount(1);
    await expectNoHorizontalScroll(page);
    expect(await linkedInterventions(request, notificationId)).toHaveLength(1);
    await shot(page, testInfo, 'uc25-recorded-mobile');
  });

  test('ダークテーマでも、ダイアログと通知の行の介入を表示できる', async ({
    page,
    request,
  }, testInfo) => {
    const notificationId = await prepareSensorNotification(request);
    await recordViaApi(request, notificationId);
    await page.emulateMedia({ colorScheme: 'dark' });
    await openNotifications(page);
    await shot(page, testInfo, 'uc25-linked-dark');

    await openRecordDialog(page);

    await expect(dialogOf(page)).toBeVisible();
    await shot(page, testInfo, 'uc25-dialog-dark');
  });
});
