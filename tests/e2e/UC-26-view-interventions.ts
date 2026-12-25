/**
 * UC-26 人の介入を一覧・集計で確認する（SC-16「人の介入」。SC-17 のダイアログから、記録・修正。FR-10.3〜10.6）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、メニューの「人の介入」を開く
 *               2. システムが、期間（既定は直近 30 日）の、回数・経過時間・人時・作業時間・検知から着手までの時間、内訳（種別・作業内容・設備別）、推移を示す
 *               3. 農作業者が、期間・設備・種別・作業内容・通知の有無で絞り込み、介入記録の一覧で、個々の作業を確かめる
 *   代替フロー  記録がないときは、その旨と記録の案内を示す。待ち時間が未入力の記録は「不明」として作業時間に混ぜない。権限があれば、一覧から記録・修正・削除し、
 *               変更履歴を参照できる権限があれば、履歴を開ける。判定（正常・注意・異常）はしない
 *   事後条件    集計・一覧は、記録・修正・削除のあとに最新になる（自動では更新しない）
 *
 * このファイルの範囲: 「人の介入」画面の、集計・内訳・推移・一覧・絞り込み・権限・通知からの絞り込み・更新・画面の幅とテーマ。
 * 関連する通知の付け替え（修正ダイアログで、同じ設備の通知を選ぶ操作）は、環境センサーの通知（1 件）で確かめる（紐づけなし → 設備を選び直す → 同じ設備の通知を選ぶ）。
 * 閲覧範囲の外の設備が、一覧・集計に出ないことは、API の結合テストで確認し、この E2E では扱わない。
 * 値の同値分割: 期間（24 時間・7 日・30 日）、記録の件数（0・複数）、待ち時間（未入力・0・値あり）、種別（計画外・計画的）、設備（ロボット・センサー）、
 * 通知（あり・なし）、利用者（記録の権限と変更履歴の権限あり・閲覧者）、画面の幅（広い・狭い）、テーマ（ライト・ダーク）。
 * 時計は、2026-10-09 12:00 JST に固定する。値は、手計算で選ぶ（集計の関数を呼び出して、期待値を作らない）。
 */

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  HOUSE_ID,
  ROBOT_ID,
  SENSOR_ID,
  VIEWER,
  addUser,
  alignBrowserClock,
  apiOk,
  confirmDialog,
  goToMenu,
  openAs,
  prepareApp,
} from './support/app.ts';
import { listNotifications, seedAbnormalEnvironment } from './support/notifications.ts';
import { expectNoHorizontalScroll, locatorOf } from './support/pages.ts';
import { shot } from './support/viewpoint-scenarios.ts';

const rows = locatorOf('intervention-row');
const dialogOf = locatorOf('intervention-dialog');
const metric = (page: Page, name: string) => page.getByTestId(`intervention-metric-${name}`);

/** 介入記録の応答（API）。 */
interface ApiIntervention {
  readonly interventionId: string;
  readonly equipmentId: string;
  readonly workerCount: number;
  readonly notificationId?: string;
}

/**
 * 前提の記録（API で作る）。時計は 2026-10-09 12:00 JST（03:00 UTC）。
 * R1: ロボット・計画外・故障の復旧・90 分・2 人・待ち時間 30 分（作業時間 60 分・人時 3）
 * R2: センサー・計画的・点検・60 分・1 人・待ち時間 未入力（不明。人時 1）
 * R3: ロボット・計画的・清掃・60 分・3 人・待ち時間 0 分（約 19 日前。作業時間 60 分・人時 3）
 */
const R1 = {
  equipmentId: ROBOT_ID,
  startedAt: '2026-10-09T01:00:00.000Z',
  endedAt: '2026-10-09T02:30:00.000Z',
  kind: 'UNPLANNED',
  workType: 'FAILURE_RECOVERY',
  workerCount: 2,
  waitMinutes: 30,
};
const R2 = {
  equipmentId: SENSOR_ID,
  startedAt: '2026-10-09T00:00:00.000Z',
  endedAt: '2026-10-09T01:00:00.000Z',
  kind: 'PLANNED',
  workType: 'INSPECTION',
  workerCount: 1,
};
const R3 = {
  equipmentId: ROBOT_ID,
  startedAt: '2026-09-20T01:00:00.000Z',
  endedAt: '2026-09-20T02:00:00.000Z',
  kind: 'PLANNED',
  workType: 'CLEANING',
  workerCount: 3,
  waitMinutes: 0,
};

async function record(
  request: APIRequestContext,
  body: Record<string, unknown>,
): Promise<ApiIntervention> {
  return apiOk<ApiIntervention>(request, 'POST', '/interventions', body);
}

async function listAll(request: APIRequestContext): Promise<ApiIntervention[]> {
  return (await apiOk<{ items: ApiIntervention[] }>(request, 'GET', '/interventions')).items;
}

/** 前提のデータを用意して、「人の介入」を開く。 */
async function openInterventions(
  page: Page,
  request: APIRequestContext,
  options: { readonly seed?: readonly Record<string, unknown>[]; readonly query?: string } = {},
  as?: typeof VIEWER,
): Promise<void> {
  await prepareApp(request);
  for (const body of options.seed ?? [R1, R2, R3]) {
    await record(request, body);
  }
  await alignBrowserClock(page);
  await openAs(page, `/interventions${options.query ?? ''}`, as);
  await expect(page.getByRole('heading', { name: '人の介入', level: 1 })).toBeVisible();
}

test.describe('基本フロー: メニューから「人の介入」を開き、集計・内訳・推移・一覧を確かめる', () => {
  test('メニューの「計測データ」の次に「人の介入」がある。開くと、既定の直近 30 日の、回数・経過時間・人時・作業時間（不明の件数つき）を示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    for (const body of [R1, R2, R3]) {
      await record(request, body);
    }
    await alignBrowserClock(page);
    await openAs(page, '/');

    // 1. メニューから開く（「計測データ」の次の項目）
    const items = page
      .getByRole('navigation', { name: 'メニュー' })
      .locator(':scope > ul > li.nav-item > a');
    await expect(items).toHaveText([
      'ダッシュボード',
      'データ入力',
      '入力済みデータ一覧',
      '計測データ',
      '人の介入',
    ]);
    await goToMenu(page, '人の介入');
    await expect(page).toHaveURL(/\/interventions$/);
    await expect(page.getByRole('heading', { name: '人の介入', level: 1 })).toBeVisible();
    await expect(page).toHaveTitle('人の介入 - Greenhouse Monitor');

    // 2. 集計（R1・R2・R3 の 3 件）。経過時間の合計 210 分、平均 70 分、人時 3 + 1 + 3 = 7
    await expect(metric(page, 'count')).toContainText('3 回');
    await expect(metric(page, 'elapsed')).toContainText('3 時間 30 分');
    await expect(metric(page, 'elapsed')).toContainText('1 時間 10 分');
    await expect(metric(page, 'worker-hours')).toContainText('7 人時');
    // 作業時間は、待ち時間のある R1・R3 だけ（60 + 60 = 120 分、平均 60 分）。R2 は「不明」
    await expect(metric(page, 'work-time')).toContainText('2 時間');
    await expect(metric(page, 'work-time')).toContainText('待ち時間が入力された 2 件が対象です。');
    await expect(metric(page, 'work-time')).toContainText(
      '待ち時間が未入力の 1 件は「不明」として、含めていません。',
    );
    // 検知から着手までの時間は、通知つきの記録だけ（通知つきの記録がないため、値は「—」）
    await expect(metric(page, 'detection')).toContainText('—');
    await expect(metric(page, 'detection')).toContainText('通知つきの 0 件が対象です。');

    // 内訳（種別・作業内容・設備別）
    await expect(
      page.getByTestId('intervention-breakdown-kind').getByTestId('intervention-breakdown-row'),
    ).toHaveCount(2);
    await expect(page.getByTestId('intervention-breakdown-kind')).toContainText('計画外');
    await expect(page.getByTestId('intervention-breakdown-kind')).toContainText('計画的');
    await expect(
      page
        .getByTestId('intervention-breakdown-work-type')
        .getByTestId('intervention-breakdown-row'),
    ).toHaveCount(3);
    const byEquipment = page.getByTestId('intervention-breakdown-equipment');
    await expect(byEquipment).toContainText('収穫ロボット1');
    await expect(byEquipment).toContainText('環境センサー1');

    // 一覧: 開始日時の新しい順（R1 → R2 → R3）。記録者は示さない
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0)).toContainText('故障の復旧');
    await expect(rows(page).nth(1)).toContainText('点検');
    await expect(rows(page).nth(2)).toContainText('清掃');
    await expect(rows(page).nth(1)).toContainText('不明');
    await expect(page.getByRole('columnheader', { name: /記録者/ })).toHaveCount(0);
    await shot(page, testInfo, 'uc26-overview');
  });

  test('推移は、回数・経過時間・人時のグラフを、すべて開いた状態で示す。グラフは、判定をしない（点を選ぶと、日時と値だけを示し、状態・基準線・色の帯はない）', async ({
    page,
    request,
  }, testInfo) => {
    await openInterventions(page, request);

    const chart = page.getByTestId('intervention-trend-count');
    await expect(chart).toBeVisible();
    await expect(page.getByTestId('intervention-trend')).toContainText('日ごと');
    await expect(chart.locator('.chart-band')).toHaveCount(0);
    await expect(chart.getByTestId('chart-average-line')).toHaveCount(0);
    await chart.locator('g.chart-point').last().click();
    const readout = chart.getByTestId('chart-readout');
    await expect(readout).toContainText('日時');
    await expect(readout).toContainText('値');
    await expect(readout).not.toContainText('状態');
    // 回数のグラフは、30 日分の区間（点）
    await expect(chart.locator('g.chart-point')).toHaveCount(30);
    // 経過時間・人時のグラフも、はじめから開いている
    for (const id of ['elapsed', 'workerHours']) {
      await expect(
        page.getByTestId(`intervention-trend-${id}`).locator('svg.line-chart'),
      ).toBeVisible();
    }
    // 数値の表は、示さない
    await expect(page.getByTestId('intervention-trend-table')).toHaveCount(0);
    await shot(page, testInfo, 'uc26-trend');
  });
});

test.describe('期間の切り替え', () => {
  test('直近 7 日にすると、約 19 日前の記録（R3）が集計・一覧から外れる。直近 24 時間は、1 時間ごとの推移になる。URL に期間を保つ', async ({
    page,
    request,
  }) => {
    await openInterventions(page, request);
    await expect(metric(page, 'count')).toContainText('3 回');

    await page.getByLabel('期間', { exact: true }).selectOption('7');

    await expect(page).toHaveURL(/period=7/);
    await expect(metric(page, 'count')).toContainText('2 回');
    await expect(metric(page, 'worker-hours')).toContainText('4 人時');
    await expect(rows(page)).toHaveCount(2);

    await page.getByLabel('期間', { exact: true }).selectOption('1');

    await expect(page).toHaveURL(/period=1/);
    await expect(metric(page, 'count')).toContainText('2 回');
    await expect(page.getByTestId('intervention-trend')).toContainText('1 時間ごと');
    // 1 時間ごとの 24 区間（点）
    await expect(page.getByTestId('intervention-trend-count').locator('g.chart-point')).toHaveCount(
      24,
    );

    // 既定の 30 日に戻すと、URL から期間を外す
    await page.getByLabel('期間', { exact: true }).selectOption('30');
    await expect(page).not.toHaveURL(/period=/);
    await expect(metric(page, 'count')).toContainText('3 回');
  });
});

test.describe('絞り込み', () => {
  test('種別・設備・通知の有無で絞り込むと、集計と一覧が絞られる。条件のクリアで、初期値に戻る', async ({
    page,
    request,
  }) => {
    await openInterventions(page, request);

    await page.getByLabel('種別', { exact: true }).selectOption('PLANNED');
    await expect(page).toHaveURL(/kind=PLANNED/);
    await expect(metric(page, 'count')).toContainText('2 回');
    await expect(rows(page)).toHaveCount(2);

    // 作業内容の選択肢は、種別に合うものだけ（計画的）
    await expect(page.getByLabel('作業内容').locator('option')).toHaveText([
      'すべて',
      '点検',
      '清掃',
      '部品の交換',
      '設定・ソフトの更新',
      '調整・校正',
      'その他',
    ]);

    await page.getByLabel('設備', { exact: true }).selectOption(ROBOT_ID);
    await expect(metric(page, 'count')).toContainText('1 回');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('清掃');
    await expect(page.getByText('適用中の条件 2 件')).toBeVisible();

    // 通知の有無: 通知つきの記録はない
    await page.getByLabel('通知の有無').selectOption('true');
    await expect(page.getByTestId('interventions-empty')).toHaveText(
      '条件に合う介入記録はありません。',
    );
    await expect(metric(page, 'count')).toContainText('0 回');

    await page.getByRole('button', { name: '条件のクリア' }).click();
    await expect(page).not.toHaveURL(/kind=|equipmentId=|hasNotification=/);
    await expect(metric(page, 'count')).toContainText('3 回');
    await expect(rows(page)).toHaveCount(3);
  });

  test('ハウスを選ぶと、配下のロボット・センサーの記録を含める', async ({ page, request }) => {
    await openInterventions(page, request);

    await page.getByLabel('設備', { exact: true }).selectOption(HOUSE_ID);

    await expect(metric(page, 'count')).toContainText('3 回');
    await expect(rows(page)).toHaveCount(3);
  });
});

test.describe('代替フロー: 記録がないとき', () => {
  test('介入記録が 1 件もないときは、その旨と、通知一覧・「介入を記録」の案内を示す。集計は 0 回・平均は「—」', async ({
    page,
    request,
  }, testInfo) => {
    await openInterventions(page, request, { seed: [] });

    const empty = page.getByTestId('interventions-empty');
    await expect(empty).toContainText('直近30日の介入記録は、まだありません。');
    await expect(empty.getByRole('link', { name: '通知一覧へ' })).toBeVisible();
    await expect(page.getByRole('button', { name: '介入を記録' })).toBeVisible();
    await expect(metric(page, 'count')).toContainText('0 回');
    await expect(metric(page, 'elapsed')).toContainText('—');
    await expect(page.getByTestId('intervention-trend-empty')).toContainText(
      'この期間に、介入の記録はありません。',
    );
    await shot(page, testInfo, 'uc26-empty');
  });
});

test.describe('代替フロー: 一覧から記録・修正・削除する（記録の権限がある利用者）', () => {
  test('「介入を記録」で記録すると、集計と一覧に反映する', async ({ page, request }) => {
    await openInterventions(page, request, { seed: [R1] });
    await expect(metric(page, 'count')).toContainText('1 回');

    await page.getByRole('button', { name: '介入を記録' }).click();
    const dialog = dialogOf(page);
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('設備').selectOption(SENSOR_ID);
    await dialog.getByLabel('開始日時（日本時間）').fill('2026-10-09T11:00');
    await dialog.getByLabel('終了日時（日本時間）').fill('2026-10-09T11:30');
    await dialog.getByLabel('種別').selectOption('PLANNED');
    await dialog.getByLabel('作業内容').selectOption('CALIBRATION');
    await dialog.getByRole('button', { name: '記録する' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('interventions-notice')).toContainText('介入を記録しました。');
    await expect(metric(page, 'count')).toContainText('2 回');
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toContainText('調整・校正');
    expect(await listAll(request)).toHaveLength(2);
  });

  test('修正すると、集計・一覧が更新される（作業人数 2 → 3 で、人時が 3 → 4.5）。削除は、確認（設備・開始日時・種別・作業内容）を求め、確認すると、集計・一覧から外れる', async ({
    page,
    request,
  }) => {
    await openInterventions(page, request, { seed: [R1, R2] });
    await expect(metric(page, 'worker-hours')).toContainText('4 人時');

    // 修正（R1 の作業人数を 3 にする）
    await rows(page).nth(0).getByRole('button', { name: '修正' }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: '介入記録の修正' })).toBeVisible();
    await expect(dialog.getByLabel('作業人数（人）')).toHaveValue('2');
    await dialog.getByLabel('作業人数（人）').fill('3');
    await dialog.getByRole('button', { name: '保存' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('interventions-notice')).toContainText(
      '介入記録を修正しました。',
    );
    // 人時: 3 人 × 1.5 時間 + 1 人 × 1 時間 = 5.5
    await expect(metric(page, 'worker-hours')).toContainText('5.5 人時');
    await expect(rows(page).nth(0)).toContainText('3 人');

    // 削除（R2）。キャンセルすれば削除しない
    await rows(page).nth(1).getByRole('button', { name: '削除' }).click();
    const confirm = page.getByTestId('confirm-dialog');
    await expect(confirm).toContainText('環境センサー1');
    await expect(confirm).toContainText('計画的');
    await expect(confirm).toContainText('点検');
    await confirm.getByRole('button', { name: 'キャンセル' }).click();
    await expect(confirm).toBeHidden();
    expect(await listAll(request)).toHaveLength(2);

    await rows(page).nth(1).getByRole('button', { name: '削除' }).click();
    await confirmDialog(page, '削除');

    await expect(page.getByTestId('interventions-notice')).toContainText(
      '介入記録を削除しました。',
    );
    await expect(metric(page, 'count')).toContainText('1 回');
    await expect(rows(page)).toHaveCount(1);
    expect(await listAll(request)).toHaveLength(1);
  });
});

test.describe('代替フロー: 修正で、関連する通知を付け替える', () => {
  test('通知に紐づく記録の修正で、選択肢は「紐づけなし」と同じ設備の通知。紐づけなしにして設備を選び直し、同じ設備の通知を選ぶと、その通知へ付け替わる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await seedAbnormalEnvironment(request);
    const notificationId =
      (await listNotifications(request)).find(
        (item) => item.kind === 'STATUS_CHANGE' && item.equipmentId === SENSOR_ID,
      )?.notificationId ?? '';
    expect(notificationId, '環境センサーの通知').not.toBe('');
    await record(request, { ...R2, notificationId });
    await alignBrowserClock(page);
    await openAs(page, '/interventions');
    await expect(rows(page)).toHaveCount(1);

    await rows(page).first().getByRole('button', { name: '修正' }).click();
    const dialog = dialogOf(page);
    const notification = dialog.getByLabel('関連する通知');
    // 選択肢: 紐づけなしと、環境センサーの通知。いまは、その通知が選ばれ、設備は固定
    await expect(notification.locator('option')).toHaveCount(2);
    await expect(notification.locator('option').first()).toHaveText('紐づけなし');
    await expect(notification.locator('option').nth(1)).toContainText('環境適応性');
    await expect(notification).toHaveValue(notificationId);
    await expect(dialog.getByTestId('intervention-equipment')).toBeVisible();

    // 紐づけなし → 設備を選び直せる。選択肢は、選んだ設備の通知（ハウスには、データ活用度合いの通知がある）
    const all = await listNotifications(request);
    const countOf = (equipmentId: string) =>
      all.filter((item) => item.equipmentId === equipmentId).length;
    expect(countOf(ROBOT_ID), 'ロボットの通知').toBe(0);
    await notification.selectOption({ label: '紐づけなし' });
    await dialog.getByLabel('設備').selectOption(HOUSE_ID);
    await expect(notification.locator('option')).toHaveCount(1 + countOf(HOUSE_ID));
    // 通知のない設備では、選択肢は、紐づけなしだけ
    await dialog.getByLabel('設備').selectOption(ROBOT_ID);
    await expect(notification.locator('option')).toHaveCount(1);
    // 同じ設備（環境センサー）の通知を選ぶと、設備は通知の設備に固定される
    await dialog.getByLabel('設備').selectOption(SENSOR_ID);
    await expect(notification.locator('option')).toHaveCount(2);
    await notification.selectOption(notificationId);
    await expect(dialog.getByTestId('intervention-equipment')).toBeVisible();
    await dialog.getByRole('button', { name: '保存' }).click();

    await expect(dialog).toBeHidden();
    const saved = (await listAll(request))[0];
    expect(saved?.notificationId).toBe(notificationId);
    expect(saved?.equipmentId).toBe(SENSOR_ID);
  });
});

test.describe('代替フロー: 通知なしの記録に、あとから通知を紐づける', () => {
  test('通知なしの記録の修正でも、「関連する通知」で同じ設備の通知を選べる。選んで保存すると紐づき、設備は通知の設備に固定される', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await seedAbnormalEnvironment(request);
    const notificationId =
      (await listNotifications(request)).find(
        (item) => item.kind === 'STATUS_CHANGE' && item.equipmentId === SENSOR_ID,
      )?.notificationId ?? '';
    expect(notificationId, '環境センサーの通知').not.toBe('');
    await record(request, R2);
    await alignBrowserClock(page);
    await openAs(page, '/interventions');
    await expect(rows(page)).toHaveCount(1);

    await rows(page).first().getByRole('button', { name: '修正' }).click();
    const dialog = dialogOf(page);
    const notification = dialog.getByLabel('関連する通知');
    // 記録の設備（環境センサー）の通知が、はじめから選択肢にある。いまは、紐づけなし
    await expect(notification.locator('option')).toHaveCount(2);
    await expect(notification).toHaveValue('');
    await notification.selectOption(notificationId);
    await expect(dialog.getByTestId('intervention-equipment')).toBeVisible();
    await dialog.getByRole('button', { name: '保存' }).click();

    await expect(dialog).toBeHidden();
    const saved = (await listAll(request))[0];
    expect(saved?.notificationId).toBe(notificationId);
    expect(saved?.equipmentId).toBe(SENSOR_ID);
  });
});

test.describe('代替フロー: 権限と変更履歴への入口', () => {
  test('変更履歴を参照できる権限（管理者）があれば、各行に「履歴」を出し、押すと、変更履歴を、介入記録を対象にして開く', async ({
    page,
    request,
  }) => {
    await openInterventions(page, request, { seed: [R1] });
    const created = (await listAll(request))[0];

    await rows(page).first().getByRole('link', { name: '履歴' }).click();

    await expect(page).toHaveURL(
      new RegExp(
        `/data-entry/history\\?targetType=intervention&targetId=${created?.interventionId ?? ''}`,
      ),
    );
    await expect(page.getByTestId('audit-target-chip')).toContainText('人の介入');
  });

  test('閲覧者（記録・変更履歴の権限なし）にも、集計・一覧は見せる。「介入を記録」・修正・削除・履歴は出さない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await record(request, R1);
    await addUser(request, VIEWER);
    await alignBrowserClock(page);
    await openAs(page, '/interventions', VIEWER);

    await expect(metric(page, 'count')).toContainText('1 回');
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: '介入を記録' })).toHaveCount(0);
    await expect(rows(page).first().getByRole('button')).toHaveCount(0);
    await expect(rows(page).first().getByRole('link', { name: '履歴' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: '操作' })).toHaveCount(0);
  });
});

test.describe('通知の行から「人の介入」へ移る', () => {
  test('通知の行の、紐づく介入の「「人の介入」で見る」から、その通知で絞り込んだ表示を開く。解除すると、すべての記録を示す', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await seedAbnormalEnvironment(request);
    const sensorNotification = (await listNotifications(request)).filter(
      (item) => item.kind === 'STATUS_CHANGE' && item.equipmentId === SENSOR_ID,
    );
    expect(sensorNotification, '環境センサーの通知').toHaveLength(1);
    const notificationId = sensorNotification[0]?.notificationId ?? '';
    await record(request, { ...R2, notificationId });
    await record(request, R1);
    await alignBrowserClock(page);
    await openAs(page, '/notifications?readState=ALL');
    const row = page
      .getByTestId('notification-row')
      .filter({ hasText: '（環境センサー1）' })
      .first();

    await row.getByTestId('notification-interventions-open').click();

    await expect(page).toHaveURL(new RegExp(`/interventions\\?notificationId=${notificationId}`));
    await expect(page.getByTestId('intervention-notification-chip')).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('点検');
    // 通知つきの記録があるため、検知から着手までの時間の対象の件数が示される
    await expect(page.getByTestId('intervention-notification-note')).toContainText(
      '集計は、通知では絞り込まず',
    );

    await page.getByRole('button', { name: '通知の絞り込みを解除する' }).click();

    await expect(page.getByTestId('intervention-notification-chip')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    await expect(page).not.toHaveURL(/notificationId=/);
  });
});

test.describe('自動では更新しない', () => {
  test('ほかの人が記録しても、画面は、「更新」を押すまで変わらない。押すと、集計・一覧が最新になる', async ({
    page,
    request,
  }) => {
    await openInterventions(page, request, { seed: [R1] });
    await expect(metric(page, 'count')).toContainText('1 回');
    await expect(page.getByTestId('interventions-manual-refresh-note')).toContainText(
      '自動では更新しません。',
    );

    // 別の経路（API）で記録する。画面は、再取得しないため、件数は変わらない（自動の再取得の間隔は、単体テストで確認する）
    await record(request, R2);
    await expect(metric(page, 'count')).toContainText('1 回');
    await expect(rows(page)).toHaveCount(1);

    await page.getByTestId('interventions-refresh').click();

    await expect(metric(page, 'count')).toContainText('2 回');
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId('interventions-reload-notice')).toBeVisible();
  });
});

test.describe('画面の幅とテーマ', () => {
  test('狭い画面（スマートフォン）でも、横にスクロールせず、集計・内訳・推移を縦に並べ、一覧は 1 件ごとのカードで、修正・削除を操作できる', async ({
    page,
    request,
  }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await openInterventions(page, request);

    await expect(metric(page, 'count')).toContainText('3 回');
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'uc26-mobile-top');
    const first = rows(page).first();
    await first.scrollIntoViewIfNeeded();
    await expect(first.getByRole('button', { name: '修正' })).toBeVisible();
    await expect(first.getByRole('button', { name: '削除' })).toBeVisible();
    await expect(first.getByRole('link', { name: '履歴' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'uc26-mobile-list');

    // グラフの点を選べる（凡例・ラベルが、狭い幅でも読める）
    await page.getByTestId('intervention-trend-count').scrollIntoViewIfNeeded();
    await page.getByTestId('intervention-trend-count').locator('g.chart-point').last().click();
    await expect(
      page.getByTestId('intervention-trend-count').getByTestId('chart-readout'),
    ).toContainText('値');
    await expectNoHorizontalScroll(page);
  });

  test('広い画面（PC）では、集計の指標（回数・経過時間・人時・作業時間・検知から着手まで）を、横 1 列に並べる', async ({
    page,
    request,
  }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openInterventions(page, request);

    const names = ['count', 'elapsed', 'worker-hours', 'work-time', 'detection'];
    const boxes = [];
    for (const name of names) {
      await expect(metric(page, name)).toBeVisible();
      boxes.push(await metric(page, name).boundingBox());
    }
    // 上端がそろい（同じ行）、左から順に、重ならずに並ぶ
    for (const [index, box] of boxes.entries()) {
      expect(box, names[index]).not.toBeNull();
      expect(Math.abs((box?.y ?? 0) - (boxes[0]?.y ?? 0)), names[index]).toBeLessThan(2);
      if (index > 0) {
        expect(box?.x ?? 0, names[index]).toBeGreaterThanOrEqual(
          (boxes[index - 1]?.x ?? 0) + (boxes[index - 1]?.width ?? 0) - 1,
        );
      }
    }
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'uc26-wide-metrics');
  });

  test('1100px 幅（サイドバーを開いた狭い PC）では、集計の指標を折り返して並べ、横にスクロールしない', async ({
    page,
    request,
  }, testInfo) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await openInterventions(page, request);

    const names = ['count', 'elapsed', 'worker-hours', 'work-time', 'detection'];
    const tops = new Set<number>();
    for (const name of names) {
      await expect(metric(page, name)).toBeVisible();
      tops.add(Math.round((await metric(page, name).boundingBox())?.y ?? 0));
    }
    // 1 列には並ばない（折り返して、2 行以上）
    expect(tops.size).toBeGreaterThan(1);
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'uc26-1100-metrics');
  });

  test('ダークテーマでも、集計・グラフ・一覧を表示できる', async ({ page, request }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openInterventions(page, request);

    await expect(metric(page, 'count')).toContainText('3 回');
    await shot(page, testInfo, 'uc26-dark');
    await page.getByTestId('intervention-trend-count').scrollIntoViewIfNeeded();
    await shot(page, testInfo, 'uc26-dark-trend');
  });
});
