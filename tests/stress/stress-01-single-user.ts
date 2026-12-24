/**
 * 負荷テスト（単独利用）: 大量データ（1年分・約60万件の観測値ほか。scale.ts）の状態で、ユースケース（UC-01〜UC-26）の
 * すべての利用者の操作を、ブラウザ（Playwright）で順に行い、各操作の応答時間・次の操作が可能になるまでの時間を、
 * 記録する（recorder.ts → test-result/stresstest.result.log）。許容時間は limits.ts（NFR-3.x）。
 *
 * UI を持たないユースケース（UC-08〜UC-11・UC-24）は、E2E と同じ方式（即時取得・開発用 API のジョブの起動・モックの操作。test-spec/e2e/）で
 * 起動し、結果が画面に表れるまでの時間を測る。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { CATEGORY_LABELS } from '@smart-farm/shared/constants/items';
import { VIEWPOINTS } from '@smart-farm/shared/constants/viewpoints';
import { stubPush } from '../e2e/support/push.ts';
import { sortTo } from '../e2e/support/sort-header.ts';
import {
  putSeededFiles,
  seededUnits,
  setFileServerMode,
  useHttpFiles,
} from './support/http-files.ts';
import type { LimitKey } from './support/limits.ts';
import { measure, measureRefresh, trackApi, type ActionSteps } from './support/recorder.ts';
import { STRESS_USER } from './support/scale.ts';
import {
  api,
  expectDashboardShown,
  expectDetailShown,
  fillLogin,
  jstInput,
  loadingView,
  mainArea,
  nextObservedAt,
  runJob,
  screenshot,
  setMock,
} from './support/ui.ts';

const USER = STRESS_USER.userId;
const HOUSE_1 = '負荷試験ハウス1';
const ROBOT_NAME = '負荷試験ロボット1-1';
/** 即時取得・定期取り込みで置くファイルの規模（設備ごとに 1 ファイル。シードのロボット・センサーの台数。1 ファイルは、その時点のスナップショット 1 つ）。 */
const FILES = { count: seededUnits().length };

/** 一覧の各行（テスト ID）。 */
const rowsOf = (page: Page, testId: string): Locator => page.getByTestId(testId);

/** 一覧のすべての行が、指定の文言を含む（絞り込みの結果に、入れ替わった）。 */
async function expectEveryRowContains(rows: Locator, text: string): Promise<void> {
  await expect
    .poll(async () => {
      const texts = await rows.allTextContents();
      return texts.length > 0 && texts.every((item) => item.includes(text));
    })
    .toBe(true);
}

/** 一覧の表示が完了している（読み込み中の表示がなく、1行目が表示されている）。 */
async function expectListShown(page: Page, rowTestId: string): Promise<void> {
  await expect(loadingView(page)).toHaveCount(0);
  await expect(rowsOf(page, rowTestId).first()).toBeVisible();
}

function dateInput(daysAgo: number): string {
  return jstInput(new Date(Date.now() - daysAgo * 86_400_000)).slice(0, 10);
}

test('単独利用: 大量データの状態で、全ユースケースの操作の応答時間を計測する', async ({
  page,
  request,
}) => {
  trackApi(page);
  // Web Push のブラウザの機能（購読・許可）は、スタブにする（UC-23）。ページの読み込みの前に呼ぶ
  await stubPush(page);
  const m = (
    uc: string,
    action: string,
    screen: string,
    limit: LimitKey,
    steps: ActionSteps,
  ): Promise<unknown> => measure(page, { uc, action, screen, limit, user: USER }, steps);
  const banner = page.getByRole('banner');
  const menu = (name: string) =>
    page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name, exact: true });
  // 観点の詳細は、ダッシュボードの上の右からのドロワーに開く。ダッシュボードへ戻るのは、ドロワーを閉じる操作
  const drawerClose = () =>
    page.getByRole('dialog').getByRole('button', { name: '観点の詳細を閉じる' });
  const backToDashboard = (): Promise<unknown> =>
    m(
      'UC-01',
      'ダッシュボードへ戻る（観点の詳細のドロワーを閉じる）',
      'ダッシュボード（SC-02）',
      'dashboardInitial',
      {
        act: () => drawerClose().click(),
        respond: async () => {
          await expect(page.getByRole('dialog')).toHaveCount(0);
          await expectDashboardShown(page);
        },
      },
    );

  // ---------------------------------------------------------------------------------------------
  // UC-13 ログイン
  // ---------------------------------------------------------------------------------------------
  await m('UC-13', 'ログイン画面を開く', 'ログイン（SC-01）', 'screen', {
    act: () => page.goto('/login'),
    respond: () => expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible(),
  });
  await fillLogin(page, USER);
  await m(
    'UC-13',
    'ユーザーID・パスワードを入力して「ログイン」を押す',
    'ログイン（SC-01）→ ダッシュボード（SC-02）',
    'dashboardInitial',
    {
      act: () => page.getByRole('button', { name: 'ログイン' }).click(),
      respond: () => expectDashboardShown(page),
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-01 ダッシュボード
  // ---------------------------------------------------------------------------------------------
  await m(
    'UC-01',
    'ダッシュボードを開く（画面の再読み込み）',
    'ダッシュボード（SC-02）',
    'dashboardInitial',
    {
      act: () => page.reload(),
      respond: () => expectDashboardShown(page, HOUSE_1),
    },
  );
  await screenshot(page, '01-dashboard-house1');
  // 対象のハウス（ダッシュボードはハウス単位。ロボット・センサーは、観点の詳細の「対象の設備」で選ぶ）
  const switchHouse = async (id: string, name: string, what: string): Promise<void> => {
    await m(
      'UC-01',
      `対象のハウスを${what}に切り替える`,
      'ダッシュボード（SC-02）',
      'dashboardInitial',
      {
        act: () => page.getByLabel(/^対象(?!の)/).selectOption(id),
        respond: () => expectDashboardShown(page, name),
      },
    );
  };
  await switchHouse('HOUSE-02', '負荷試験ハウス2', 'ハウス2（ロボット2台・センサー2台）');
  await screenshot(page, '02-dashboard-house2');
  await switchHouse('HOUSE-03', '負荷試験ハウス3', 'ハウス3');
  await switchHouse('HOUSE-01', HOUSE_1, 'ハウス1');
  await m('UC-01', '「更新」を押す（手動の更新）', 'ダッシュボード（SC-02）', 'dashboardInitial', {
    act: () => page.getByRole('button', { name: '更新' }).click(),
    respond: () => expectDashboardShown(page),
  });
  for (const label of ['直近 24 時間', '直近30日', '直近60日', '直近90日', '直近7日']) {
    await m(
      'UC-01',
      `期間を「${label}」に切り替える`,
      'ダッシュボード（SC-02）',
      'dashboardInitial',
      {
        act: () => page.getByLabel('期間').last().selectOption({ label }),
        respond: () => expectDashboardShown(page),
      },
    );
  }
  // NFR-3.3 約10秒ごとの自動更新
  await measureRefresh(
    page,
    {
      uc: 'UC-01',
      action: '画面の自動更新（約10秒ごと。ダッシュボードの再取得）',
      screen: 'ダッシュボード（SC-02）',
      limit: 'refresh',
      user: USER,
    },
    '/dashboard',
  );

  // ---------------------------------------------------------------------------------------------
  // UC-02・UC-04 観点の詳細（診断結果・根拠のメトリクス・推奨アクション）
  // ---------------------------------------------------------------------------------------------
  for (const viewpoint of VIEWPOINTS.filter((item) => item.id !== 'satisfaction')) {
    await m('UC-02', `観点「${viewpoint.name}」の詳細を開く`, '観点の詳細（SC-03）', 'screen', {
      act: () =>
        page.getByTestId(`period-${viewpoint.id}`).getByRole('heading').getByRole('link').click(),
      respond: () => expectDetailShown(page),
    });
    if (viewpoint.id === 'environmentalAdaptability') {
      await screenshot(page, '04-detail-environment');
    }
    await backToDashboard();
  }
  await m(
    'UC-04',
    '注意・異常の観点の推奨アクションを確認する（カードの題名のリンク）',
    '観点の詳細（SC-03）',
    'screen',
    {
      act: () =>
        page
          .locator('.viewpoint-card.status-border-error, .viewpoint-card.status-border-caution')
          .first()
          .getByRole('heading')
          .getByRole('link')
          .click(),
      respond: async () => {
        await expectDetailShown(page);
        await expect(page.getByTestId('recommended-action').first()).toBeVisible();
      },
    },
  );
  await backToDashboard();

  // ---------------------------------------------------------------------------------------------
  // UC-03 推移（環境適応性の詳細で、期間・視点を切り替える）
  // ---------------------------------------------------------------------------------------------
  await m(
    'UC-02',
    '観点「環境適応性」の詳細を開く（推移の確認）',
    '観点の詳細（SC-03）',
    'screen',
    {
      act: () =>
        page
          .getByTestId('period-environmentalAdaptability')
          .getByRole('heading')
          .getByRole('link')
          .click(),
      respond: () => expectDetailShown(page),
    },
  );
  for (const [label, bucket] of [
    ['直近30日', '日ごと'],
    ['直近60日', '日ごと'],
    ['直近90日', '日ごと'],
    ['直近 24 時間', '1時間ごと'],
    ['直近7日', '日ごと'],
  ] as const) {
    await m('UC-03', `推移の期間を「${label}」に切り替える`, '観点の詳細・推移（SC-03）', 'trend', {
      act: () => page.getByLabel('期間').last().selectOption({ label }),
      respond: async () => {
        await expectDetailShown(page);
        await expect(page.getByTestId('trend')).toContainText(`（${bucket}）`);
      },
    });
    if (label === '直近30日') {
      await screenshot(page, '05-trend-30days');
    }
  }
  // 視点（短期・長期）の切り替えは、ない。「現在」（短期の評価）は、診断の欄に、常に並んで示される
  await m(
    'UC-03',
    '「現在」と「期間の評価」を並べて確認する',
    '観点の詳細・推移（SC-03）',
    'trend',
    {
      act: () => expect(page.getByTestId('diagnosis-current')).toBeVisible(),
      respond: () => expectDetailShown(page),
    },
  );
  await backToDashboard();

  // 他の設備の観点の詳細（ロボット・センサー）: 観点の詳細を開いてから、「対象の設備」に選ぶ
  await m('UC-02', '観点「耐久性」の詳細を開く', '観点の詳細（SC-03）', 'screen', {
    act: () => page.getByTestId('period-durability').getByRole('heading').getByRole('link').click(),
    respond: () => expectDetailShown(page),
  });
  await m(
    'UC-02',
    '対象の設備を「ロボット」に切り替える（観点「耐久性」の詳細）',
    '観点の詳細（SC-03）',
    'screen',
    {
      act: () => page.getByLabel('対象の設備').selectOption('ROBOT-01'),
      respond: () => expectDetailShown(page),
    },
  );
  await backToDashboard();
  await m('UC-02', '観点「環境適応性」の詳細を開く', '観点の詳細（SC-03）', 'screen', {
    act: () =>
      page
        .getByTestId('period-environmentalAdaptability')
        .getByRole('heading')
        .getByRole('link')
        .click(),
    respond: () => expectDetailShown(page),
  });
  await m(
    'UC-02',
    '対象の設備を「センサー」に切り替える（観点「環境適応性」の詳細）',
    '観点の詳細（SC-03）',
    'screen',
    {
      act: () => page.getByLabel('対象の設備').selectOption('SENSOR-01'),
      respond: () => expectDetailShown(page),
    },
  );
  await backToDashboard();
  // ダッシュボードは、選択を、センサーのハウスにそろえる（ハウス1）
  await expectDashboardShown(page, HOUSE_1);

  // ---------------------------------------------------------------------------------------------
  // UC-21 満足度（レーダーチャート）
  // ---------------------------------------------------------------------------------------------
  const satisfactionShown = async (): Promise<void> => {
    await expect(loadingView(page)).toHaveCount(0);
    await expect(page.getByTestId('overall')).toBeVisible();
    await expect(page.getByTestId('radar')).toBeVisible();
  };
  await m(
    'UC-21',
    'ダッシュボードの「満足度」を選び、満足度の詳細を開く',
    '満足度（SC-04）',
    'screen',
    {
      act: () =>
        page.getByTestId('period-satisfaction').getByRole('heading').getByRole('link').click(),
      respond: satisfactionShown,
    },
  );
  await screenshot(page, '06-satisfaction');
  for (const label of ['直近30日', '直近90日']) {
    await m('UC-21', `長期の期間を「${label}」に切り替える`, '満足度（SC-04）', 'screen', {
      act: () => page.getByLabel('期間').last().selectOption({ label }),
      respond: satisfactionShown,
    });
  }
  // 満足度の詳細のドロワーを閉じる（次は、メニューで移る。ドロワーを開いたままでは、メニューを押せない）
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await m(
    'UC-01',
    'メニューから「ダッシュボード」を開く',
    'ダッシュボード（SC-02）',
    'dashboardInitial',
    {
      act: () => menu('ダッシュボード').click(),
      respond: () => expectDashboardShown(page),
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-20 計測データ（約60万件）の一覧
  // ---------------------------------------------------------------------------------------------
  // 日時順（既定）は、1 回の計測ごとの行（measurement-row）。値・カテゴリの順は、項目ごとの行（observation-row）
  const measurementRows = rowsOf(page, 'measurement-row');
  await m('UC-20', 'メニューから「計測データ」を開く', '計測データ（SC-09）', 'screen', {
    act: () => menu('計測データ').click(),
    respond: async () => {
      await expect(page.getByRole('heading', { name: '計測データ', level: 1 })).toBeVisible();
      await expectListShown(page, 'measurement-row');
    },
  });
  await screenshot(page, '07-observations');
  await m('UC-20', 'カテゴリ「環境情報」で絞り込む', '計測データ（SC-09）', 'screen', {
    act: () => page.getByLabel('カテゴリ', { exact: true }).selectOption('ENVIRONMENT'),
    respond: () => expectEveryRowContains(measurementRows, CATEGORY_LABELS.ENVIRONMENT),
  });
  await m('UC-20', '取得元「手動入力」で絞り込む', '計測データ（SC-09）', 'screen', {
    act: () => page.getByLabel('取得元').selectOption('MANUAL'),
    respond: () => expectEveryRowContains(measurementRows, '手動入力'),
  });
  await m('UC-20', '取得元・カテゴリの絞り込みを解除する', '計測データ（SC-09）', 'screen', {
    act: async () => {
      await page.getByLabel('取得元').selectOption('');
      await page.getByLabel('カテゴリ', { exact: true }).selectOption('');
    },
    respond: () => expectListShown(page, 'measurement-row'),
  });
  await m('UC-20', '設備「ハウス2」で絞り込む', '計測データ（SC-09）', 'screen', {
    act: () => page.getByLabel('設備', { exact: true }).selectOption('ROBOT-02-1'),
    respond: () => expectEveryRowContains(measurementRows, '負荷試験ロボット2-1'),
  });
  await m('UC-20', '設備の絞り込みを解除する', '計測データ（SC-09）', 'screen', {
    act: () => page.getByLabel('設備', { exact: true }).selectOption(''),
    respond: () => expectListShown(page, 'measurement-row'),
  });
  await m('UC-20', '期間（直近30日）で絞り込む', '計測データ（SC-09）', 'screen', {
    act: async () => {
      await page.getByLabel('期間（開始日）').fill(dateInput(30));
      await page.getByLabel('期間（終了日）').fill(dateInput(0));
    },
    respond: () => expectListShown(page, 'measurement-row'),
  });
  await m('UC-20', 'キーワード「温度」で検索する', '計測データ（SC-09）', 'screen', {
    act: () => page.getByLabel('キーワード').fill('温度'),
    respond: () => expectEveryRowContains(measurementRows, '温度'),
  });
  await m('UC-20', 'キーワードを消して、検索を解除する', '計測データ（SC-09）', 'screen', {
    act: () => page.getByLabel('キーワード').fill(''),
    respond: () => expectListShown(page, 'measurement-row'),
  });
  await m('UC-20', '値の昇順で並べ替える', '計測データ（SC-09）', 'screen', {
    act: async () => {
      // 値の列は、項目ごとの一覧（カテゴリ順）の列ヘッダーにある
      await sortTo(page, 'category', 'asc');
      await sortTo(page, 'value', 'asc');
    },
    respond: () => expectListShown(page, 'observation-row'),
  });
  await m('UC-20', 'カテゴリ順に並べ替える', '計測データ（SC-09）', 'screen', {
    act: () => sortTo(page, 'category', 'asc'),
    respond: () => expectListShown(page, 'observation-row'),
  });
  await m('UC-20', '日時の新しい順に戻す', '計測データ（SC-09）', 'screen', {
    act: async () => {
      await sortTo(page, 'observedAt', 'desc');
    },
    respond: () => expectListShown(page, 'measurement-row'),
  });
  // 値・カテゴリの順の並べ替えと、キーワード検索は、期間（31 日以内）が必須のため、ここまで、直近 30 日の期間を指定したまま計測した
  await m('UC-20', '期間の絞り込みを解除する', '計測データ（SC-09）', 'screen', {
    act: async () => {
      await page.getByLabel('期間（開始日）').fill('');
      await page.getByLabel('期間（終了日）').fill('');
    },
    respond: () => expectListShown(page, 'measurement-row'),
  });
  for (const [action, button, expected] of [
    ['次のページを開く（2ページ目）', '次へ', '2'],
    ['次のページを開く（3ページ目）', '次へ', '3'],
    ['前のページへ戻る', '前へ', '2'],
  ] as const) {
    await m('UC-20', action, '計測データ（SC-09）', 'screen', {
      act: () => page.getByRole('button', { name: button }).click(),
      respond: async () => {
        await expect(page.getByTestId('pager-page')).toHaveText(expected);
        await expectListShown(page, 'measurement-row');
      },
    });
  }

  // ---------------------------------------------------------------------------------------------
  // UC-06・UC-07 復旧対応・取得できないデータの手動入力
  // ---------------------------------------------------------------------------------------------
  const form = mainArea(page);
  const entryResult = page.getByTestId('entry-result');
  await m('UC-06', 'メニューから「データ入力」を開く', 'データ入力（SC-06）', 'screen', {
    act: () => menu('データ入力').click(),
    respond: async () => {
      await expect(page.getByRole('heading', { name: 'データ入力', level: 1 })).toBeVisible();
      await expect(form.getByLabel('対象の設備')).toBeVisible();
    },
  });
  await form.getByLabel('対象の設備').selectOption('ROBOT-01');
  await form.getByLabel('カテゴリ').selectOption('FAILURE');
  await form.getByLabel('計測日時（日本時間）').fill(nextObservedAt());
  await form.getByTestId('entry-items').getByRole('textbox', { name: '故障回数' }).fill('1');
  await form
    .getByTestId('entry-items')
    .getByRole('textbox', { name: '復旧に要した時間' })
    .fill('90');
  await form.getByLabel('備考（所感・補足情報）').fill('負荷試験: 走行モーターの異常を復旧した');
  await m(
    'UC-06',
    '復旧対応の結果（故障回数・復旧時間・備考）を入力して「保存する」を押す',
    'データ入力（SC-06）',
    'operation',
    {
      act: () => form.getByRole('button', { name: '保存する' }).click(),
      respond: async () => {
        await expect(entryResult).toContainText('保存しました');
        await expect(page.getByTestId('related-maintainability')).toBeVisible();
      },
    },
  );
  await screenshot(page, '08-data-entry-saved');
  await form.getByLabel('対象の設備').selectOption('SENSOR-01');
  await form.getByLabel('カテゴリ').selectOption('ENVIRONMENT');
  await form.getByLabel('計測日時（日本時間）').fill(nextObservedAt());
  await form.getByTestId('entry-items').getByRole('textbox', { name: '温度' }).fill('23');
  await form.getByTestId('entry-items').getByRole('textbox', { name: '湿度' }).fill('60');
  await m(
    'UC-07',
    '自動取得できない環境の値（温度・湿度）を入力して「保存する」を押す',
    'データ入力（SC-06）',
    'operation',
    {
      act: () => form.getByRole('button', { name: '保存する' }).click(),
      respond: async () => {
        await expect(entryResult).toContainText('保存しました');
        await expect(page.getByTestId('related-environmentalAdaptability')).toBeVisible();
      },
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-10 異常・注意を検知して通知する（手動入力の保存 → 通知。定期のジョブ JB-02・配信 JB-04）
  // ---------------------------------------------------------------------------------------------
  // 新しい異常の通知は、正常が一定時間（15 分）続いたあとの悪化（新しい出来事）のときだけ作られる（ADR-0019 の D-38）。
  // 直前の手順（UC-07）で、状態は正常になっている。短い行き来（同じ出来事）で通知が作られないよう、サーバーの時計を進める
  const recurrence = await api(request, USER, 'POST', '/dev/clock/advance', { minutes: 16 });
  expect(recurrence.ok()).toBe(true);
  await form.getByLabel('対象の設備').selectOption('SENSOR-01');
  await form.getByLabel('カテゴリ').selectOption('ENVIRONMENT');
  // 異常な値は、最も新しい計測日時（現在の分）で入力する（短期の評価は、最新の値を使う）
  await form.getByLabel('計測日時（日本時間）').fill(jstInput(new Date()));
  await form.getByTestId('entry-items').getByRole('textbox', { name: '温度' }).fill('40');
  await form.getByTestId('entry-items').getByRole('textbox', { name: '湿度' }).fill('60');
  await m(
    'UC-10',
    '異常な値（温度 40℃）を入力して保存し、評価の更新・通知を起こす',
    'データ入力（SC-06）',
    'operation',
    {
      act: () => form.getByRole('button', { name: '保存する' }).click(),
      respond: async () => {
        await expect(entryResult).toContainText('保存しました');
        await expect(page.getByTestId('related-environmentalAdaptability')).toContainText('異常');
      },
    },
  );
  await m(
    'UC-10',
    'ヘッダーの未読件数から通知の一覧を開き、新しい異常の通知を確認する',
    '通知（SC-05）',
    'screen',
    {
      act: () => page.getByRole('link', { name: /^未読の通知/ }).click(),
      respond: async () => {
        await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
        await expect(rowsOf(page, 'notification-row').first()).toContainText('環境適応性');
        await expect(rowsOf(page, 'notification-row').first()).toContainText('異常');
      },
    },
  );
  await screenshot(page, '09-notifications-after-abnormal');
  await m(
    'UC-10',
    '評価の定期実行（JB-02）を起動し、ダッシュボードで結果を確認する',
    'ダッシュボード（SC-02）',
    'job',
    {
      act: async () => `JB-02 の実行 ${String(await runJob(request, USER, 'JB-02'))} ms`,
      respond: async () => {
        await menu('ダッシュボード').click();
        await expectDashboardShown(page);
      },
    },
  );
  await m(
    'UC-10',
    '通知の配信（JB-04）を起動し、通知の一覧で結果を確認する',
    '通知（SC-05）',
    'job',
    {
      act: async () => `JB-04 の実行 ${String(await runJob(request, USER, 'JB-04'))} ms`,
      respond: async () => {
        await page.getByRole('link', { name: /^未読の通知/ }).click();
        await expectListShown(page, 'notification-row');
      },
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-18 入力済みデータ（約5,000件）の一覧・修正・削除・変更履歴
  // ---------------------------------------------------------------------------------------------
  const entryRows = rowsOf(page, 'entry-row');
  // 修正・削除の結果（評価の更新の表示つき）の、見出し（D-27）
  const entryNotice = page.getByTestId('entries-notice').getByRole('heading');
  await m('UC-18', 'メニューの「入力済みデータ一覧」を開く', '入力済みデータ（SC-07）', 'screen', {
    act: async () => {
      await menu('入力済みデータ一覧').click();
    },
    respond: async () => {
      await expect(page.getByRole('heading', { name: '入力済みデータ', level: 1 })).toBeVisible();
      await expectListShown(page, 'entry-row');
    },
  });
  await screenshot(page, '10-entry-list');
  await m('UC-18', 'キーワード「負荷試験」で検索する', '入力済みデータ（SC-07）', 'screen', {
    act: () => page.getByLabel('キーワード').fill('負荷試験'),
    respond: () => expectEveryRowContains(entryRows, '負荷試験'),
  });
  await m('UC-18', 'キーワードを消す', '入力済みデータ（SC-07）', 'screen', {
    act: () => page.getByLabel('キーワード').fill(''),
    respond: () => expectListShown(page, 'entry-row'),
  });
  await m('UC-18', 'カテゴリ「故障情報」で絞り込む', '入力済みデータ（SC-07）', 'screen', {
    act: () => page.getByLabel('カテゴリ', { exact: true }).selectOption('FAILURE'),
    respond: () => expectEveryRowContains(entryRows, CATEGORY_LABELS.FAILURE),
  });
  await m('UC-18', 'カテゴリの絞り込みを解除する', '入力済みデータ（SC-07）', 'screen', {
    act: () => page.getByLabel('カテゴリ', { exact: true }).selectOption(''),
    respond: () => expectListShown(page, 'entry-row'),
  });
  await m('UC-18', '設備「ロボット」で絞り込む', '入力済みデータ（SC-07）', 'screen', {
    act: () => page.getByLabel('設備', { exact: true }).selectOption('ROBOT-01'),
    respond: () => expectEveryRowContains(entryRows, ROBOT_NAME),
  });
  await m('UC-18', '設備の絞り込みを解除する', '入力済みデータ（SC-07）', 'screen', {
    act: () => page.getByLabel('設備', { exact: true }).selectOption(''),
    respond: () => expectListShown(page, 'entry-row'),
  });
  await m('UC-18', '計測日時の期間（直近30日）で絞り込む', '入力済みデータ（SC-07）', 'screen', {
    act: async () => {
      await page.getByLabel('期間（開始日）').fill(dateInput(30));
      await page.getByLabel('期間（終了日）').fill(dateInput(0));
    },
    respond: () => expectListShown(page, 'entry-row'),
  });
  await m('UC-18', '期間の絞り込みを解除する', '入力済みデータ（SC-07）', 'screen', {
    act: async () => {
      await page.getByLabel('期間（開始日）').fill('');
      await page.getByLabel('期間（終了日）').fill('');
    },
    respond: () => expectListShown(page, 'entry-row'),
  });
  await m('UC-18', 'カテゴリの昇順に並べ替える', '入力済みデータ（SC-07）', 'screen', {
    act: async () => {
      await sortTo(page, 'category', 'asc');
    },
    respond: () => expectListShown(page, 'entry-row'),
  });
  await m('UC-18', '入力者の順に並べ替える', '入力済みデータ（SC-07）', 'screen', {
    act: () => sortTo(page, 'enteredBy', 'asc'),
    respond: () => expectListShown(page, 'entry-row'),
  });
  await m('UC-18', '計測日時の新しい順に戻す', '入力済みデータ（SC-07）', 'screen', {
    act: async () => {
      await sortTo(page, 'observedAt', 'desc');
    },
    respond: () => expectListShown(page, 'entry-row'),
  });
  for (const [action, button, expected] of [
    ['次のページを開く', '次へ', '2'],
    ['前のページへ戻る', '前へ', '1'],
  ] as const) {
    await m('UC-18', action, '入力済みデータ（SC-07）', 'screen', {
      act: () => page.getByRole('button', { name: button }).click(),
      respond: async () => {
        await expect(page.getByTestId('pager-page')).toHaveText(expected);
        await expectListShown(page, 'entry-row');
      },
    });
  }
  const editor = page.getByTestId('entry-edit');
  await m(
    'UC-18',
    '先頭の入力（異常な温度の入力）の「修正」を押す',
    '入力済みデータ（SC-07）',
    'screen',
    {
      act: () => entryRows.first().getByRole('button', { name: '修正' }).click(),
      respond: () => expect(editor).toBeVisible(),
    },
  );
  await editor.getByTestId('entry-items').getByRole('textbox', { name: '温度' }).fill('24');
  await m(
    'UC-18',
    '温度を修正して「保存」を押す（評価の更新を含む）',
    '入力済みデータ（SC-07）',
    'operation',
    {
      act: () => editor.getByRole('button', { name: '保存', exact: true }).click(),
      respond: async () => {
        await expect(entryNotice).toHaveText('修正しました');
        await expect(editor).toHaveCount(0);
      },
    },
  );
  await m(
    'UC-18',
    '2番目の入力の「削除」を押し、確認で削除する',
    '入力済みデータ（SC-07）',
    'operation',
    {
      act: async () => {
        await entryRows.nth(1).getByRole('button', { name: '削除' }).click();
        await page
          .getByTestId('confirm-dialog')
          .getByRole('button', { name: '削除', exact: true })
          .click();
      },
      respond: async () => {
        await expect(entryNotice).toHaveText('削除しました');
        await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
      },
    },
  );
  await m(
    'UC-18',
    'メニューの「変更履歴」から変更履歴（約5,000件）を開く',
    '変更履歴（SC-08）',
    'screen',
    {
      act: () => menu('変更履歴').click(),
      respond: async () => {
        await expect(page.getByRole('heading', { name: '変更履歴', level: 1 })).toBeVisible();
        await expectListShown(page, 'audit-row');
      },
    },
  );
  await screenshot(page, '11-audit-history');
  await m('UC-18', '操作種別「削除」で絞り込む', '変更履歴（SC-08）', 'screen', {
    act: () => page.getByLabel('操作種別').selectOption('DELETE'),
    respond: () => expectEveryRowContains(rowsOf(page, 'audit-row'), '削除'),
  });
  await m('UC-18', '変更者「stress-user-03」で絞り込む', '変更履歴（SC-08）', 'screen', {
    act: async () => {
      await page.getByLabel('操作種別').selectOption('');
      await page.getByLabel('変更者').selectOption('stress-user-03');
    },
    respond: () => expectEveryRowContains(rowsOf(page, 'audit-row'), 'stress-user-03'),
  });
  await m('UC-18', '絞り込みを解除し、次のページを開く', '変更履歴（SC-08）', 'screen', {
    act: async () => {
      await page.getByLabel('変更者').selectOption('');
      await page.getByRole('button', { name: '次へ' }).click();
    },
    respond: async () => {
      await expect(page.getByTestId('pager-page')).toHaveText('2');
      await expectListShown(page, 'audit-row');
    },
  });

  // ---------------------------------------------------------------------------------------------
  // UC-19 判断基準の編集（環境適応性）
  // ---------------------------------------------------------------------------------------------
  await menu('ダッシュボード').click();
  await expectDashboardShown(page);
  await page
    .getByTestId('period-environmentalAdaptability')
    .getByRole('heading')
    .getByRole('link')
    .click();
  await expectDetailShown(page);
  await m('UC-19', '観点の詳細から「判断基準を編集」を開く', '判断基準の編集（SC-13）', 'screen', {
    act: () => page.getByRole('link', { name: '判断基準を編集' }).click(),
    respond: async () => {
      await expect(page.getByRole('heading', { name: /判断基準の編集/, level: 1 })).toBeVisible();
      await expect(page.getByTestId('criterion-edit-temperatureCelsius')).toBeVisible();
    },
  });
  await page
    .getByTestId('criterion-edit-temperatureCelsius')
    .getByLabel('正常上限（未満で正常）')
    .fill('26');
  await m(
    'UC-19',
    '温度の閾値を変更して「保存する」を押す（評価の更新を含む）',
    '判断基準の編集（SC-13）',
    'operation',
    {
      act: () => page.getByRole('button', { name: '保存する' }).click(),
      respond: () =>
        expect(page.getByTestId('criteria-notice')).toHaveText(
          '保存しました。現在の評価を更新しました。',
        ),
    },
  );
  await m('UC-19', '「既定値へ戻す」を押し、確認で戻す', '判断基準の編集（SC-13）', 'operation', {
    act: async () => {
      await page.getByRole('button', { name: '既定値へ戻す' }).click();
      await page
        .getByTestId('confirm-dialog')
        .getByRole('button', { name: '既定値へ戻す', exact: true })
        .click();
    },
    respond: () => expect(page.getByTestId('criteria-notice')).toHaveText('既定値へ戻しました。'),
  });
  await menu('ダッシュボード').click();
  await expectDashboardShown(page);

  // ---------------------------------------------------------------------------------------------
  // UC-15・UC-16・UC-08・UC-09・UC-11・UC-24 取り込み・連携（即時取得・定期取り込み・連携・失敗の通知）
  // ---------------------------------------------------------------------------------------------
  const sourceCard = (id: 'robot' | 'environment-sensor') => page.getByTestId(`source-${id}`);
  const result = (id: 'robot' | 'environment-sensor') => page.getByTestId(`result-${id}`);
  /** 取り込み元のタブを選ぶ（選んだ取り込み元のカードだけが表示される）。 */
  const selectSource = async (id: 'robot' | 'environment-sensor'): Promise<void> => {
    const name = id === 'robot' ? 'ロボットデータ' : '環境センサーデータ';
    await page.getByRole('tab', { name }).click();
    await expect(sourceCard(id)).toBeVisible();
  };
  const runAllButton = (id: 'robot' | 'environment-sensor') =>
    sourceCard(id).getByRole('button', { name: 'すべての設備を即時取得', exact: true });
  const logRows = rowsOf(page, 'ingestion-log-row');
  const ingestionShown = async (): Promise<void> => {
    await expect(page.getByRole('heading', { name: '取り込み状況', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'ロボットデータ' })).toBeVisible();
    await expect(page.getByRole('tab', { name: '環境センサーデータ' })).toBeVisible();
    await expect(sourceCard('robot')).toBeVisible();
  };
  /** 取り込みのログの画面（メニューから）。 */
  const logsShown = async (): Promise<void> => {
    await expect(page.getByRole('heading', { name: '取り込みのログ', level: 1 })).toBeVisible();
    await expectListShown(page, 'ingestion-log-row');
  };
  /** 農業情報基盤連携の画面（メニューから）。 */
  const federationShown = async (): Promise<void> => {
    await expect(page.getByRole('heading', { name: '農業情報基盤連携', level: 1 })).toBeVisible();
    await expect(rowsOf(page, 'federation-log-row').first()).toBeVisible();
    await expect(page.getByTestId('federation-queue')).toBeVisible();
  };
  // ファイルサーバー（HTTP。設備ごとに 1 ファイル）。ファイルのパスを持つ設備だけが取得の対象のため、接続テストの前に、ファイルを置く
  const fileServer = await useHttpFiles();
  await putSeededFiles(request, USER, 'robot', {
    startIndex: 0,
  });
  await putSeededFiles(request, USER, 'environment-sensor', {
    startIndex: 0,
  });
  await m('UC-16', 'メニューから「取り込み状況」を開く', '取り込み（SC-11）', 'screen', {
    act: () => menu('取り込み状況').click(),
    respond: ingestionShown,
  });
  await screenshot(page, '12-ingestion');
  await m('UC-16', 'メニューから「取り込みのログ」を開く', '取り込みのログ（SC-11）', 'screen', {
    act: () => menu('取り込みのログ').click(),
    respond: logsShown,
  });
  await m(
    'UC-11',
    'メニューから「農業情報基盤連携」を開く',
    '農業情報基盤連携（SC-11）',
    'screen',
    {
      act: () => menu('農業情報基盤連携').click(),
      respond: federationShown,
    },
  );
  await menu('取り込み状況').click();
  await ingestionShown();
  // 取得間隔・自動取り込み・接続は、設備ごとの設定。設備ごとの表の「接続設定」を開き、自動取り込みの有効／無効（変えずに）の保存を押す。
  // シードの最初のロボットで行う
  const firstRobotId = seededUnits()[0]?.robot.equipmentId ?? '';
  // 「接続設定」の保存は、設備のいまの値（ファイルパス・取得間隔）を送る。ファイルのパスは API で設定したため、設備の一覧を読み直してから開く
  await page.reload();
  await ingestionShown();
  await m(
    'UC-15',
    'ロボット 1 台の「接続設定」を押す（設備ごとの表）',
    '取り込み（SC-11）→ 接続設定のダイアログ（SC-10）',
    'screen',
    {
      act: () => page.getByTestId(`equipment-configure-${firstRobotId}`).click(),
      // 接続設定のダイアログは、接続の読み込み（取り込みの取得）まで含めて、表示できたとする
      respond: async () => {
        await expect(page.getByTestId('connection-settings')).toBeVisible();
        await expect(page.getByTestId('equipment-connection-loading')).toHaveCount(0);
      },
    },
  );
  await m('UC-15', '「接続設定」の「保存」を押す（ロボット）', '接続設定（SC-10）', 'operation', {
    act: () =>
      page
        .getByTestId('connection-settings')
        .getByRole('button', { name: '保存', exact: true })
        .click(),
    respond: () =>
      expect(page.getByTestId('equipment-notice')).toHaveText('接続設定を保存しました。'),
  });
  await menu('取り込み状況').click();
  await ingestionShown();
  // 接続テストは、設備の「接続設定」ダイアログの「接続テスト」だけ（設備ごとの表には、接続テストのボタンはない）。
  // 計測の対象は、設備ごとの表のボタンから、ダイアログのボタンに変わった（ダイアログを開く操作は、計測に含めない）。しきい値（operation）は同じ
  await page.getByTestId(`equipment-configure-${firstRobotId}`).click();
  await expect(page.getByTestId('connection-settings')).toBeVisible();
  await expect(page.getByTestId('equipment-connection-loading')).toHaveCount(0);
  await m(
    'UC-15',
    'ロボット 1 台の「接続設定」ダイアログで「接続テスト」を押す',
    '接続設定のダイアログ（SC-10）',
    'operation',
    {
      act: () => page.getByTestId('equipment-connection-test').click(),
      respond: () => expect(page.getByTestId('equipment-connection-result')).toBeVisible(),
    },
  );
  await page.keyboard.press('Escape');
  await menu('取り込み状況').click();
  await ingestionShown();

  // UC-08・UC-09 即時取得（ファイルサーバーにファイルを置き、画面の「即時取得」を押す）
  await m(
    'UC-08',
    `ロボットのデータ（${String(FILES.count)} ファイル）を「すべての設備を即時取得」する`,
    '取り込み（SC-11）',
    'job',
    {
      act: () => runAllButton('robot').click(),
      respond: () => expect(result('robot')).toContainText(`ファイル ${String(FILES.count)} 件`),
    },
  );
  // 設備の行の「即時取得」（その設備だけ。ファイルは取り込み済みのため、取り込み済みの判定のみ）
  await m(
    'UC-08',
    'ロボット 1 台の行の「即時取得」を押す（その設備だけ）',
    '取り込み（SC-11）',
    'job',
    {
      act: () => page.getByTestId(`equipment-run-button-${firstRobotId}`).click(),
      respond: () => expect(result('robot')).toBeVisible(),
    },
  );
  await m(
    'UC-09',
    `環境センサーのデータ（${String(FILES.count)} ファイル）を「すべての設備を即時取得」する`,
    '取り込み（SC-11）',
    'job',
    {
      act: async () => {
        await selectSource('environment-sensor');
        await runAllButton('environment-sensor').click();
      },
      respond: () =>
        expect(result('environment-sensor')).toContainText(`ファイル ${String(FILES.count)} 件`),
    },
  );
  await m('UC-08', '取り込んだデータを「計測データ」で確認する', '計測データ（SC-09）', 'screen', {
    act: () => menu('計測データ').click(),
    respond: () => expectListShown(page, 'measurement-row'),
  });
  await m(
    'UC-08',
    '取り込みの結果が、ダッシュボードの評価に反映されている',
    'ダッシュボード（SC-02）',
    'dashboardInitial',
    {
      act: () => menu('ダッシュボード').click(),
      respond: () => expectDashboardShown(page),
    },
  );

  // UC-08・UC-09 定期取り込み（JB-01）: 設備ごとの取得間隔（既定: ロボット 1 分・センサー 5 分）が過ぎたことにして、ジョブを起動する
  await menu('取り込み状況').click();
  await ingestionShown();
  await menu('取り込みのログ').click();
  await logsShown();
  await putSeededFiles(request, USER, 'robot', {
    startIndex: 100,
  });
  await putSeededFiles(request, USER, 'environment-sensor', {
    startIndex: 100,
  });
  const advanced = await api(request, USER, 'POST', '/dev/clock/advance', { minutes: 6 });
  expect(advanced.ok()).toBe(true);
  const firstLog = (await logRows.first().textContent()) ?? '';
  await m(
    'UC-08',
    '定期取り込み（JB-01）を起動し、取り込みのログで結果を確認する',
    '取り込み（SC-11）',
    'job',
    {
      act: async () => `JB-01 の実行 ${String(await runJob(request, USER, 'JB-01'))} ms`,
      respond: async () => {
        await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
        await expect(logRows.first()).not.toHaveText(firstLog);
      },
    },
  );

  // UC-16 取り込みのログ・連携の状況の絞り込み・ページ送り
  const logs = page.getByTestId('ingestion-logs');
  await m('UC-16', '取り込みのログを、設備（ロボット）で絞り込む', '取り込み（SC-11）', 'screen', {
    // 取り込み元の選択は、設備の選択に変わった。設備の絞り込みは、その設備の取り込み元の失敗も含む
    act: () => logs.getByLabel('設備', { exact: true }).selectOption('ROBOT-01'),
    respond: async () => {
      await expect(loadingView(page)).toHaveCount(0);
      await expectEveryRowContains(logRows, 'ロボット');
    },
  });
  await m('UC-16', '取り込みのログの、次のページを開く', '取り込み（SC-11）', 'screen', {
    act: () => logs.getByRole('button', { name: '次へ' }).click(),
    respond: async () => {
      await expect(logs.getByTestId('pager-page')).toHaveText('2');
      await expect(loadingView(page)).toHaveCount(0);
    },
  });
  await m('UC-16', '取り込みのログの絞り込みを解除する', '取り込み（SC-11）', 'screen', {
    act: () => logs.getByLabel('設備', { exact: true }).selectOption(''),
    respond: () => expectListShown(page, 'ingestion-log-row'),
  });
  await menu('農業情報基盤連携').click();
  await federationShown();
  const federation = page.getByTestId('federation-section');
  await m('UC-16', '連携の結果の、次のページを開く', '取り込み（SC-11）', 'screen', {
    act: () => federation.getByRole('button', { name: '次へ' }).click(),
    respond: async () => {
      await expect(federation.getByTestId('pager-page')).toHaveText('2');
      await expect(loadingView(page)).toHaveCount(0);
    },
  });

  // UC-11 農業情報基盤への連携（ジョブ JB-03）。停止中は保留になり、復旧後に送る
  await m(
    'UC-11',
    '連携（JB-03）を起動し、連携の状況で結果を確認する',
    '取り込み（SC-11）',
    'job',
    {
      act: async () => `JB-03 の実行 ${String(await runJob(request, USER, 'JB-03'))} ms`,
      respond: async () => {
        await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
        await expect(page.getByTestId('federation-queue')).toBeVisible();
        await expect(loadingView(page)).toHaveCount(0);
      },
    },
  );
  await setMock(request, USER, 'federation', 'DOWN');
  await m(
    'UC-11',
    '農業情報基盤の停止中に連携（JB-03）を起動し、保留を確認する',
    '取り込み（SC-11）',
    'job',
    {
      act: async () => `JB-03 の実行 ${String(await runJob(request, USER, 'JB-03'))} ms`,
      respond: async () => {
        await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
        await expect(page.getByTestId('queue-HELD')).toBeVisible();
        await expect(loadingView(page)).toHaveCount(0);
      },
    },
  );
  await setMock(request, USER, 'federation', 'UP');
  await m(
    'UC-11',
    '農業情報基盤の復旧後に連携（JB-03）を起動し、保留分の送信を確認する',
    '取り込み（SC-11）',
    'job',
    {
      act: async () => `JB-03 の実行 ${String(await runJob(request, USER, 'JB-03'))} ms`,
      respond: async () => {
        await page.getByRole('button', { name: '最新の状況を読み込む' }).click();
        await expect(page.getByTestId('queue-SENT')).toBeVisible();
        await expect(loadingView(page)).toHaveCount(0);
      },
    },
  );

  // UC-24 取り込み失敗の通知（ファイルサーバーの停止 → 即時取得 → 通知）。即時取得は、取り込み状況の画面
  await menu('取り込み状況').click();
  await ingestionShown();
  await setFileServerMode('DOWN');
  await m(
    'UC-24',
    'ファイルサーバーの停止中に「すべての設備を即時取得」を押す（再試行のあと失敗）',
    '取り込み（SC-11）',
    'job',
    {
      act: () => runAllButton('robot').click(),
      respond: () => expect(result('robot')).toContainText('失敗'),
    },
  );
  await setFileServerMode('UP');
  await m('UC-24', '取り込み失敗の通知を、通知の一覧で確認する', '通知（SC-05）', 'screen', {
    act: () => page.getByRole('link', { name: /^未読の通知/ }).click(),
    respond: async () => {
      await expect(rowsOf(page, 'notification-row').first()).toContainText('データ取得失敗');
      await expectListShown(page, 'notification-row');
    },
  });

  // ---------------------------------------------------------------------------------------------
  // UC-05・UC-22 通知（約5,000件）の一覧・絞り込み・既読
  // ---------------------------------------------------------------------------------------------
  const notificationRows = rowsOf(page, 'notification-row');
  await screenshot(page, '13-notifications');
  await m('UC-22', '種別「状態の悪化」で絞り込む', '通知（SC-05）', 'screen', {
    act: () => page.getByLabel('種別').selectOption('STATUS_CHANGE'),
    respond: () => expectEveryRowContains(notificationRows, '状態の悪化'),
  });
  await m(
    'UC-05',
    '通知の「詳細を確認」を押し、異常の対象の観点の詳細を開く',
    '観点の詳細（SC-03）',
    'screen',
    {
      act: () => notificationRows.first().getByRole('link', { name: '詳細を確認' }).click(),
      respond: () => expectDetailShown(page),
    },
  );
  // 通知の「詳細を確認」は、ダッシュボード上のドロワーで開く（SC-05-6）。メニューへ移る前に、閉じる
  await page.keyboard.press('Escape');
  await m('UC-22', '通知の一覧に戻る（メニュー）', '通知（SC-05）', 'screen', {
    act: () => page.getByRole('link', { name: /^未読の通知/ }).click(),
    respond: () => expectListShown(page, 'notification-row'),
  });
  await m('UC-22', '種別「データ取得失敗」で絞り込む', '通知（SC-05）', 'screen', {
    act: async () => {
      await page.getByLabel('種別').selectOption('');
      await page.getByLabel('種別').selectOption('INGESTION_FAILURE');
    },
    respond: () => expectEveryRowContains(notificationRows, 'データ取得失敗'),
  });
  await m(
    'UC-05',
    '通知の「取り込みの状況を確認」を押し、取り込みの状況を開く',
    '取り込み（SC-11）',
    'screen',
    {
      act: () =>
        notificationRows.first().getByRole('link', { name: '取り込みの状況を確認' }).click(),
      respond: ingestionShown,
    },
  );
  await page.getByRole('link', { name: /^未読の通知/ }).click();
  await expectListShown(page, 'notification-row');
  await m('UC-22', '既読状態「未読」で絞り込む', '通知（SC-05）', 'screen', {
    act: async () => {
      await page.getByLabel('既読状態').selectOption('ALL');
      await page.getByLabel('既読状態').selectOption('UNREAD');
    },
    respond: () => expectEveryRowContains(notificationRows, '未読'),
  });
  for (const [action, button, expected] of [
    ['次のページを開く', '次へ', '2'],
    ['前のページへ戻る', '前へ', '1'],
  ] as const) {
    await m('UC-22', action, '通知（SC-05）', 'screen', {
      act: () => page.getByRole('button', { name: button }).click(),
      respond: async () => {
        await expect(page.getByTestId('pager-page')).toHaveText(expected);
        await expectListShown(page, 'notification-row');
      },
    });
  }
  // 未読が 100 件以上のとき、バッジは「99+」のまま変わらないため、実際の件数を持つ、リンクの名前（「未読の通知: N件」）で確かめる
  const unreadLink = page.getByRole('link', { name: /^未読の通知/ });
  const unreadBefore = (await unreadLink.getAttribute('aria-label')) ?? '';
  await m('UC-22', '先頭の通知の「既読にする」を押す', '通知（SC-05）', 'operation', {
    act: () => notificationRows.first().getByRole('button', { name: '既読にする' }).click(),
    respond: () => expect(unreadLink).not.toHaveAttribute('aria-label', unreadBefore),
  });
  await m('UC-22', '絞り込みの範囲（未読）を、まとめて既読にする', '通知（SC-05）', 'operation', {
    act: async () => {
      await page.getByRole('button', { name: '絞り込みの範囲を既読にする' }).click();
      await page.getByTestId('confirm-dialog').getByRole('button', { name: '既読にする' }).click();
    },
    respond: () => expect(page.getByTestId('unread-count')).toHaveText('0'),
  });
  await m(
    'UC-22',
    '絞り込みを解除し、「すべての通知を既読にする」を押す',
    '通知（SC-05）',
    'operation',
    {
      act: async () => {
        await page.getByLabel('既読状態').selectOption('ALL');
        // 直前の操作で、未読はなくなっているため、確認は開かず、既読にする通知がない旨が示される（D-39）
        await page.getByRole('button', { name: 'すべての通知を既読にする' }).click();
      },
      respond: async () => {
        await expect(page.getByTestId('notifications-notice')).toContainText(
          '既読にする未読の通知はありません',
        );
        await expect(page.getByTestId('unread-count')).toHaveText('0');
        await expectListShown(page, 'notification-row');
      },
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-25 通知の行からの、人の介入の記録・修正・削除（紐づく介入の表示を含む）
  // ---------------------------------------------------------------------------------------------
  const interventionDialog = page.getByTestId('intervention-dialog');
  const interventionNotice = page.getByTestId('interventions-notice');
  await page.getByLabel('種別').selectOption('STATUS_CHANGE');
  await expectEveryRowContains(notificationRows, '状態の悪化');
  // 設備が 1 つに決まる通知（「介入を記録」を出す行）の先頭。紐づく介入の表示は、行ごとの読み込み（通知の一覧の表示に含まれる）
  const interventionTarget = notificationRows
    .filter({ has: page.getByTestId('notification-intervention-record') })
    .first();
  await expect(interventionTarget).toBeVisible();
  await m(
    'UC-25',
    '通知の「介入を記録」を押し、ダイアログを開く',
    '介入の記録（SC-17）',
    'screen',
    {
      act: () => interventionTarget.getByRole('button', { name: '介入を記録' }).click(),
      respond: () => expect(interventionDialog).toBeVisible(),
    },
  );
  // 保存の前に、紐づく介入の件数を控える（ダイアログを開いた時点で、読み込みは終わっている）
  const linkedBefore = await interventionTarget.getByTestId('notification-intervention').count();
  await interventionDialog
    .getByLabel('開始日時（日本時間）')
    .fill(jstInput(new Date(Date.now() - 2 * 3_600_000)));
  await interventionDialog
    .getByLabel('終了日時（日本時間）')
    .fill(jstInput(new Date(Date.now() - 3_600_000)));
  await interventionDialog.getByLabel('種別').selectOption('UNPLANNED');
  await interventionDialog.getByLabel('作業内容').selectOption('ADJUSTMENT');
  // 作業人数 7 人は、合成データ（1〜4 人）にないため、記録した介入を、行の中で見分けられる
  await interventionDialog.getByLabel('作業人数（人）').fill('7');
  await interventionDialog.getByLabel('待ち時間（分）').fill('15');
  await m(
    'UC-25',
    '介入を入力して「記録する」を押し、通知の行に紐づく介入を表示する',
    '通知（SC-05）',
    'operation',
    {
      act: () => interventionDialog.getByRole('button', { name: '記録する' }).click(),
      respond: async () => {
        await expect(interventionDialog).toHaveCount(0);
        await expect(interventionNotice).toContainText('介入を記録しました。');
        await expect(interventionTarget.getByTestId('notification-intervention')).toHaveCount(
          linkedBefore + 1,
        );
      },
    },
  );
  const recordedItem = interventionTarget
    .getByTestId('notification-intervention')
    .filter({ hasText: '7 人' });
  await m(
    'UC-25',
    '紐づく介入の「修正」を押し、ダイアログを開く',
    '介入の記録（SC-17）',
    'screen',
    {
      act: () => recordedItem.getByRole('button', { name: '修正' }).click(),
      respond: () =>
        expect(interventionDialog.getByRole('heading', { name: '介入記録の修正' })).toBeVisible(),
    },
  );
  await interventionDialog.getByLabel('作業人数（人）').fill('8');
  await m('UC-25', '作業人数を修正して「保存」を押す', '通知（SC-05）', 'operation', {
    act: () => interventionDialog.getByRole('button', { name: '保存', exact: true }).click(),
    respond: async () => {
      await expect(interventionDialog).toHaveCount(0);
      await expect(interventionNotice).toContainText('介入記録を修正しました。');
      await expect(
        interventionTarget.getByTestId('notification-intervention').filter({ hasText: '8 人' }),
      ).toHaveCount(1);
    },
  });
  await m('UC-25', '紐づく介入の「削除」を押し、確認で削除する', '通知（SC-05）', 'operation', {
    act: async () => {
      await interventionTarget
        .getByTestId('notification-intervention')
        .filter({ hasText: '8 人' })
        .getByRole('button', { name: '削除' })
        .click();
      await page
        .getByTestId('confirm-dialog')
        .getByRole('button', { name: '削除', exact: true })
        .click();
    },
    respond: async () => {
      await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
      await expect(interventionNotice).toContainText('介入記録を削除しました。');
      await expect(interventionTarget.getByTestId('notification-intervention')).toHaveCount(
        linkedBefore,
      );
    },
  });

  // ---------------------------------------------------------------------------------------------
  // UC-26 「人の介入」画面（介入記録 約3,650件）の集計・一覧・絞り込み
  // ---------------------------------------------------------------------------------------------
  const interventionRows = rowsOf(page, 'intervention-row');
  /** 集計（回数）と一覧の先頭の行が表示され、読み込み中の表示がない。 */
  const expectInterventionsShown = async (): Promise<void> => {
    await expect(loadingView(page)).toHaveCount(0);
    await expect(page.getByTestId('intervention-metric-count')).toBeVisible();
    await expect(interventionRows.first()).toBeVisible();
  };
  const interventionScreen = '人の介入（SC-16）';
  await m(
    'UC-26',
    'メニューの「人の介入」を開く（直近30日の集計・一覧）',
    interventionScreen,
    'screen',
    {
      act: () => menu('人の介入').click(),
      respond: async () => {
        await expect(page.getByRole('heading', { name: '人の介入', level: 1 })).toBeVisible();
        await expectInterventionsShown();
      },
    },
  );
  await screenshot(page, '15-interventions');
  await m('UC-26', '期間を「直近90日」に切り替える', interventionScreen, 'screen', {
    act: () => page.getByLabel('期間', { exact: true }).selectOption('90'),
    respond: async () => {
      await expect(page).toHaveURL(/period=90/);
      await expectInterventionsShown();
    },
  });
  for (const [action, button, expected] of [
    ['一覧の次のページを開く', '次へ', '2'],
    ['一覧の前のページへ戻る', '前へ', '1'],
  ] as const) {
    await m('UC-26', action, interventionScreen, 'screen', {
      act: () => page.getByRole('button', { name: button }).click(),
      respond: async () => {
        await expect(page.getByTestId('pager-page')).toHaveText(expected);
        await expectInterventionsShown();
      },
    });
  }
  await m('UC-26', '種別「計画外」で絞り込む', interventionScreen, 'screen', {
    act: () => page.getByLabel('種別', { exact: true }).selectOption('UNPLANNED'),
    respond: () => expectEveryRowContains(interventionRows, '計画外'),
  });
  await m('UC-26', '作業内容「故障の復旧」で絞り込む', interventionScreen, 'screen', {
    act: () => page.getByLabel('作業内容').selectOption('FAILURE_RECOVERY'),
    respond: () => expectEveryRowContains(interventionRows, '故障の復旧'),
  });
  await m('UC-26', '条件のクリアで、初期の条件へ戻す', interventionScreen, 'screen', {
    act: () => page.getByRole('button', { name: '条件のクリア' }).click(),
    respond: async () => {
      await expect(page).not.toHaveURL(/period=90/);
      await expectInterventionsShown();
    },
  });
  await m('UC-26', '設備「ロボット」で絞り込む', interventionScreen, 'screen', {
    act: () => page.getByLabel('設備', { exact: true }).selectOption('ROBOT-01'),
    respond: () => expectEveryRowContains(interventionRows, ROBOT_NAME),
  });
  await m('UC-26', '通知の有無「あり」で絞り込む', interventionScreen, 'screen', {
    act: () => page.getByLabel('通知の有無').selectOption('true'),
    respond: async () => {
      await expect(page).toHaveURL(/hasNotification=true/);
      await expectInterventionsShown();
    },
  });
  await m(
    'UC-26',
    '条件のクリアで、初期の条件へ戻す（設備・通知の有無）',
    interventionScreen,
    'screen',
    {
      act: () => page.getByRole('button', { name: '条件のクリア' }).click(),
      respond: async () => {
        await expect(page).not.toHaveURL(/hasNotification=true/);
        await expectInterventionsShown();
      },
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-12 設備の登録・編集・削除（設備の変更は、評価の更新を伴う）
  // ---------------------------------------------------------------------------------------------
  const equipmentRows = rowsOf(page, 'equipment-row');
  const equipmentNotice = page.getByTestId('equipment-notice');
  const facilityForm = page.getByRole('form', { name: 'ハウスを登録' });
  const childForm = page.getByRole('form', { name: 'ロボット・環境センサーを登録' });
  await m('UC-12', 'メニューから「設備」を開く', '設備（SC-10）', 'screen', {
    act: () => menu('ハウス・設備').click(),
    respond: async () => {
      await expect(page.getByRole('heading', { name: '設備', level: 1 })).toBeVisible();
      await expectListShown(page, 'equipment-row');
    },
  });
  await screenshot(page, '14-equipment');
  // 登録は、表の上のボタンで開くダイアログで行う（成功すると閉じる）。ボタンを押す操作は、計測しない
  await page.getByRole('button', { name: 'ハウスの登録' }).click();
  await facilityForm.getByLabel('設備ID').fill('HOUSE-ADDED');
  await facilityForm.getByLabel('名称').fill('負荷試験の追加ハウス');
  await m(
    'UC-12',
    'ハウスを登録する（設備ID・名称を入力して「登録する」）',
    '設備（SC-10）',
    'operation',
    {
      act: () => facilityForm.getByRole('button', { name: '登録する' }).click(),
      respond: () => expect(equipmentNotice).toHaveText('登録しました。'),
    },
  );
  for (const [type, id, name, externalId] of [
    ['ROBOT', 'ROBOT-ADDED', '負荷試験の追加ロボット', 'ROBOT-ADDED-FILE'],
    ['SENSOR', 'SENSOR-ADDED', '負荷試験の追加センサー', 'SENSOR-ADDED-FILE'],
  ] as const) {
    await page.getByRole('button', { name: 'ロボット・環境センサーの登録' }).click();
    await childForm.getByLabel('種別').selectOption(type);
    await childForm.getByLabel('親のハウス').selectOption('HOUSE-ADDED');
    await childForm.getByLabel('設備ID').fill(id);
    await childForm.getByLabel('名称').fill(name);
    await childForm.getByLabel('データ上の識別子').fill(externalId);
    await m(
      'UC-12',
      `${type === 'ROBOT' ? 'ロボット' : '環境センサー'}をハウスに紐づけて登録する`,
      '設備（SC-10）',
      'operation',
      {
        act: () => childForm.getByRole('button', { name: '登録する' }).click(),
        respond: async () => {
          await expect(equipmentRows.filter({ hasText: id })).toBeVisible();
        },
      },
    );
  }
  await m('UC-12', '追加したロボットの「修正」を押す', '設備（SC-10）', 'screen', {
    act: () =>
      equipmentRows
        .filter({ hasText: 'ROBOT-ADDED' })
        .getByRole('button', { name: '修正' })
        .click(),
    respond: () => expect(page.getByTestId('equipment-edit')).toBeVisible(),
  });
  await page.getByTestId('equipment-edit').getByLabel('名称').fill('負荷試験の追加ロボット（改）');
  await m('UC-12', 'ロボットの名称を変更して「保存」を押す', '設備（SC-10）', 'operation', {
    act: () => page.getByTestId('equipment-edit').getByRole('button', { name: '保存' }).click(),
    respond: () => expect(equipmentNotice).toHaveText('修正しました。'),
  });
  // 設備ごとの接続: 「接続設定」のダイアログで、取り込みの設定と、接続（ホスト名・ポート）を入力して保存する（取り込みの設定を保存してから、接続を保存する）
  await m('UC-12', '追加したロボットの「接続設定」を押す', '設備（SC-10）', 'screen', {
    act: () => page.getByTestId('equipment-connect-ROBOT-ADDED').click(),
    // 接続設定のダイアログは、接続の読み込み（取り込みの取得）まで含めて、表示できたとする
    respond: async () => {
      await expect(page.getByTestId('connection-settings')).toBeVisible();
      await expect(page.getByTestId('equipment-connection')).toBeVisible();
      await expect(page.getByTestId('equipment-connection-loading')).toHaveCount(0);
    },
  });
  const connectionBox = page.getByTestId('equipment-connection');
  await connectionBox.getByLabel('プロトコル').selectOption('HTTP');
  await connectionBox.getByLabel('ホスト名').fill('127.0.0.1');
  await connectionBox.getByLabel('ポート番号').fill(String(fileServer.port));
  await m(
    'UC-12',
    'ロボットの接続（ホスト名・ポート）を入力して「接続設定」の「保存」を押す（取り込みの設定と接続の保存）',
    '設備（SC-10）',
    'operation',
    {
      act: () =>
        page
          .getByTestId('connection-settings')
          .getByRole('button', { name: '保存', exact: true })
          .click(),
      respond: () => expect(equipmentNotice).toHaveText('接続設定を保存しました。'),
    },
  );
  await m(
    'UC-12',
    '追加したハウス（配下のロボット・センサーを含む）の「削除」を押し、確認で削除する',
    '設備（SC-10）',
    'operation',
    {
      act: async () => {
        await equipmentRows
          .filter({ hasText: 'HOUSE-ADDED' })
          .first()
          .getByRole('button', { name: '削除' })
          .click();
        // ハウスは、名前を入力して確認する（D-28）
        await page.getByTestId('confirm-typed-input').fill('負荷試験の追加ハウス');
        await page
          .getByTestId('confirm-dialog')
          .getByRole('button', { name: '削除', exact: true })
          .click();
      },
      respond: async () => {
        await expect(equipmentNotice).toHaveText(
          '削除を始めました。データの削除には、数分かかることがあります。',
        );
        await expect(equipmentRows.filter({ hasText: 'ROBOT-ADDED' })).toHaveCount(0);
      },
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-17 ステータスコード（約300件）の登録・編集・削除
  // ---------------------------------------------------------------------------------------------
  const codeRows = rowsOf(page, 'status-code-row');
  const codeNotice = page.getByTestId('status-codes-notice');
  const codeAdd = page.getByTestId('status-code-add');
  await m(
    'UC-17',
    '収穫速度の判断基準の編集を開く（ステータスコードの区画）',
    'ステータスコード（SC-12）',
    'screen',
    {
      act: () => page.goto('/viewpoints/harvestSpeed/criteria'),
      respond: async () => {
        await expect(page.getByTestId('status-codes-section')).toBeVisible();
        await expectListShown(page, 'status-code-row');
      },
    },
  );
  await screenshot(page, '15-status-codes');
  await page.getByRole('button', { name: 'ステータスコードの登録' }).click();
  await codeAdd.getByLabel('コード値').fill('STRESS_NEW_CODE');
  await codeAdd.getByLabel('名称').fill('負荷試験の追加コード');
  await codeAdd.getByLabel('カテゴリ').selectOption('CAUTION');
  await codeAdd.getByLabel('説明').fill('負荷試験で登録したコード');
  await m(
    'UC-17',
    'ステータスコードを登録する（「登録する」）',
    'ステータスコード（SC-12）',
    'operation',
    {
      act: () => codeAdd.getByRole('button', { name: '登録する' }).click(),
      respond: () => expect(codeNotice).toHaveText('登録しました。'),
    },
  );
  await m('UC-17', '登録したコードの「修正」を押す', 'ステータスコード（SC-12）', 'screen', {
    act: () =>
      page
        .locator('[data-testid="status-code-row"][data-code="STRESS_NEW_CODE"]')
        .getByRole('button', { name: '修正' })
        .click(),
    respond: () => expect(page.getByTestId('status-code-edit')).toBeVisible(),
  });
  await page.getByTestId('status-code-edit').getByLabel('名称').fill('負荷試験の追加コード（改）');
  await page.getByTestId('status-code-edit').getByLabel('カテゴリ').selectOption('ERROR');
  await m(
    'UC-17',
    '名称・カテゴリを変更して「保存」を押す',
    'ステータスコード（SC-12）',
    'operation',
    {
      act: () => page.getByTestId('status-code-edit').getByRole('button', { name: '保存' }).click(),
      respond: () => expect(codeNotice).toHaveText('修正しました。'),
    },
  );
  await m(
    'UC-17',
    '登録したコードの「削除」を押し、確認で削除する',
    'ステータスコード（SC-12）',
    'operation',
    {
      act: async () => {
        await page
          .locator('[data-testid="status-code-row"][data-code="STRESS_NEW_CODE"]')
          .getByRole('button', { name: '削除' })
          .click();
        await page
          .getByTestId('confirm-dialog')
          .getByRole('button', { name: '削除', exact: true })
          .click();
      },
      respond: async () => {
        await expect(codeNotice).toHaveText('削除しました。');
        await expect(codeRows.filter({ hasText: 'STRESS_NEW_CODE' })).toHaveCount(0);
      },
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-14 ユーザー管理
  // ---------------------------------------------------------------------------------------------
  const userRows = rowsOf(page, 'user-row');
  const userNotice = page.getByTestId('users-notice');
  const userAdd = page.getByTestId('user-add');
  await m(
    'UC-14',
    'メニューから「ユーザー」を開く（最終ログイン日時を確認）',
    'ユーザー（SC-14）',
    'screen',
    {
      act: () => menu('ユーザー').click(),
      respond: async () => {
        await expect(page.getByRole('heading', { name: 'ユーザー', level: 1 })).toBeVisible();
        await expectListShown(page, 'user-row');
      },
    },
  );
  await screenshot(page, '16-users');
  await page.getByRole('button', { name: 'ユーザーの登録' }).click();
  await userAdd.getByLabel('ユーザーID').fill('stress-added-user');
  await userAdd.getByLabel('ユーザー名').fill('負荷試験の追加ユーザー');
  await userAdd.getByLabel(/^パスワード(?!の確認)/).fill('Dummy-Passw0rd-added1');
  await userAdd.getByLabel('パスワードの確認').fill('Dummy-Passw0rd-added1');
  await m(
    'UC-14',
    'ユーザーを登録する（ユーザーID・ユーザー名・パスワードを入力して「登録する」）',
    'ユーザー（SC-14）',
    'operation',
    {
      act: () => userAdd.getByRole('button', { name: '登録する' }).click(),
      respond: () => expect(userNotice).toHaveText('登録しました。'),
    },
  );
  const addedRow = page.locator('[data-testid="user-row"][data-user-id="stress-added-user"]');
  await m('UC-14', '登録したユーザーの「修正」を押す', 'ユーザー（SC-14）', 'screen', {
    act: () => addedRow.getByRole('button', { name: '修正' }).click(),
    respond: () => expect(page.getByTestId('user-edit')).toBeVisible(),
  });
  await page.getByTestId('user-edit').getByLabel('ユーザー名').fill('負荷試験の追加ユーザー（改）');
  await m('UC-14', 'ユーザー名を変更して「保存」を押す', 'ユーザー（SC-14）', 'operation', {
    act: () => page.getByTestId('user-edit').getByRole('button', { name: '保存' }).click(),
    respond: () => expect(userNotice).toHaveText('修正しました。'),
  });
  await m(
    'UC-14',
    '登録したユーザーの「削除」を押し、確認で削除する',
    'ユーザー（SC-14）',
    'operation',
    {
      act: async () => {
        await addedRow.getByRole('button', { name: '削除' }).click();
        await page
          .getByTestId('confirm-dialog')
          .getByRole('button', { name: '削除', exact: true })
          .click();
      },
      respond: async () => {
        await expect(userNotice).toHaveText('削除しました。');
        await expect(userRows.filter({ hasText: 'stress-added-user' })).toHaveCount(0);
      },
    },
  );

  // ---------------------------------------------------------------------------------------------
  // UC-23 Web Push 通知の設定
  // ---------------------------------------------------------------------------------------------
  // ユーザーメニューを開く操作は、計測しない（計測するのは、項目を選んでから、画面が応答するまで）
  await banner.getByRole('button', { name: /^ログイン中のユーザー/ }).click();
  await m('UC-23', 'ユーザーメニューから「通知の設定」を開く', '通知の設定（SC-15）', 'screen', {
    act: () => page.getByRole('menuitem', { name: '通知の設定', exact: true }).click(),
    respond: async () => {
      await expect(page.getByRole('dialog', { name: '通知の設定' })).toBeVisible();
      await expect(page.getByTestId('push-state')).toBeVisible();
    },
  });
  await m(
    'UC-23',
    '「有効にする」を押し、Web Push 通知を有効にする',
    '通知の設定（SC-15）',
    'operation',
    {
      act: () => page.getByRole('button', { name: '有効にする' }).click(),
      respond: () => expect(page.getByTestId('push-done')).toBeVisible(),
    },
  );
  await m(
    'UC-23',
    '「解除する」を押し、Web Push 通知を解除する',
    '通知の設定（SC-15）',
    'operation',
    {
      act: () => page.getByRole('button', { name: '解除する' }).click(),
      respond: () => expect(page.getByTestId('push-done')).toContainText('解除'),
    },
  );
  // 通知の設定のダイアログを閉じる（開いている間は、背面のヘッダーを操作できない）
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '通知の設定' })).toHaveCount(0);

  // ---------------------------------------------------------------------------------------------
  // UC-13 ログアウト
  // ---------------------------------------------------------------------------------------------
  await banner.getByRole('button', { name: /^ログイン中のユーザー/ }).click();
  await m('UC-13', 'ユーザーメニューの「ログアウト」を選ぶ', 'ログイン（SC-01）', 'screen', {
    act: () => page.getByRole('menuitem', { name: 'ログアウト', exact: true }).click(),
    respond: () => expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible(),
  });
});
