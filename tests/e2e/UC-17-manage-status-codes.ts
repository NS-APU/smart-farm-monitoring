/**
 * UC-17 ステータスコードを管理する（SC-12。FR-3.1〜FR-3.4）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、ステータスコードの一覧を参照する
 *               2. 農作業者が、ステータスコードを登録・編集・削除する（コード値、名称、説明、カテゴリ（正常／注意／異常））
 *               3. システムが、入力内容を検証して保存する
 *   代替フロー  ・同じコード値を重複して登録しようとした場合は、エラーとする
 *               ・削除する場合は、確認を求める
 *   事後条件    ステータスコードの定義が保存され、ロボットの状態の判定と、観点の評価（収穫速度・メンテナンス性・耐久性）に使われる
 *
 * 値の同値分割: カテゴリ（正常・注意・異常）、コード値（形式・長さの境界・重複・削除済み）、名称・説明の長さの境界、
 * 操作（登録・編集・削除・確認の取り消し）、評価への影響（カテゴリの変更・削除）、権限（変更できる・参照のみ）。
 * 関連するユースケース: UC-08（ステータスコードの取り込み）・UC-02/UC-01（観点の評価・名称の表示）・UC-10（評価の変化の通知）。
 */

import { expect, test, type Page } from '@playwright/test';
import {
  VIEWER,
  addUser,
  advanceMinutes,
  alignBrowserClock,
  apiOk,
  confirmDialog,
  goToMenu,
  openAs,
  prepareApp,
  robotJson,
} from './support/app.ts';
import { placeFile } from './support/http-files.ts';
import { E2E_USER } from './support/e2e-user.ts';
import { durabilityData, hoursAgo, seed, shot } from './support/viewpoint-scenarios.ts';
import { locatorOf, rowBy, userLabelText } from './support/pages.ts';

const rows = locatorOf('status-code-row');
const rowOf = rowBy('status-code-row', 'data-code');
const addForm = (page: Page) => page.getByTestId('status-code-add');
/** ステータスコードの登録は、ダイアログで行う（Issue #366）。表の上のボタンで開く。 */
async function openAddStatusCode(page: Page): Promise<void> {
  if (await addForm(page).isVisible()) {
    return;
  }
  await page.getByRole('button', { name: 'ステータスコードの登録' }).click();
  await expect(addForm(page)).toBeVisible();
}

const notice = locatorOf('status-codes-notice');

async function openStatusCodes(page: Page, user?: Parameters<typeof openAs>[2]): Promise<void> {
  await alignBrowserClock(page);
  await openAs(page, '/', user);
  await goToMenu(page, 'ステータスコード');
  await expect(page.getByRole('heading', { name: 'ステータスコード', level: 1 })).toBeVisible();
}

async function register(
  page: Page,
  values: { code: string; name: string; category?: string; description?: string },
): Promise<void> {
  await openAddStatusCode(page);
  const form = addForm(page);
  await form.getByLabel('コード値').fill(values.code);
  await form.getByLabel('名称').fill(values.name);
  if (values.category !== undefined) {
    await form.getByLabel('カテゴリ').selectOption(values.category);
  }
  await form.getByLabel('説明').fill(values.description ?? '');
  await form.getByRole('button', { name: '登録する' }).click();
}

test.describe('基本フロー: ステータスコードの一覧を参照し、登録・編集・削除して、保存する', () => {
  test('初期の定義（8件）を、コード値の順に、コード値・名称・カテゴリ・説明で一覧表示する', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);

    await openStatusCodes(page);

    await expect(rows(page)).toHaveCount(8);
    await expect(
      rows(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-code'))),
    ).resolves.toEqual([
      'FALLEN',
      'HARVESTING',
      'HARVEST_ERROR',
      'LOW_BATTERY',
      'RUNNING',
      'RUNNING_ERROR',
      'STANDBY',
      'STOPPED',
    ]);
    await expect(rowOf(page, 'STANDBY')).toContainText('待機中');
    await expect(rowOf(page, 'STANDBY').locator('.status-badge')).toContainText('正常');
    await expect(rowOf(page, 'STOPPED').locator('.status-badge')).toContainText('注意');
    await expect(rowOf(page, 'FALLEN').locator('.status-badge')).toContainText('異常');
    await expect(rowOf(page, 'FALLEN')).toContainText('転倒（姿勢異常）');
    // 8件すべての名称・カテゴリと、説明の列（初期の定義は説明なし）
    const initial: readonly (readonly [code: string, name: string, category: string])[] = [
      ['STANDBY', '待機中', '正常'],
      ['RUNNING', '走行中', '正常'],
      ['HARVESTING', '収穫中', '正常'],
      ['STOPPED', '停止中', '注意'],
      ['LOW_BATTERY', 'バッテリー不足', '注意'],
      ['RUNNING_ERROR', '走行異常', '異常'],
      ['HARVEST_ERROR', '収穫異常', '異常'],
      ['FALLEN', '転倒（姿勢異常）', '異常'],
    ];
    for (const [code, name, category] of initial) {
      await expect(rowOf(page, code)).toContainText(name);
      await expect(rowOf(page, code).locator('.status-badge')).toContainText(category);
      await expect(rowOf(page, code).locator('td').nth(3)).toHaveText('—');
    }
    await shot(page, testInfo, 'uc17-list');
  });

  test('「カテゴリの見かた」の凡例（SC-12-6）は、はじめは閉じている。開くと、正常・注意・異常の意味と対応の目安を示し、もう一度押すと閉じる。コードの説明は、凡例を開いても変わらない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);
    const toggle = page.getByRole('button', { name: 'カテゴリの見かた' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('status-code-legend-body')).toHaveCount(0);

    await toggle.click();

    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const body = page.getByTestId('status-code-legend-body');
    await expect(page.getByTestId('status-code-legend-NORMAL')).toContainText(
      '判断基準を満たしています',
    );
    await expect(page.getByTestId('status-code-legend-CAUTION')).toContainText(
      '農作業者の確認が望ましい',
    );
    await expect(page.getByTestId('status-code-legend-ERROR')).toContainText(
      '農作業者の対応が必要',
    );
    await expect(page.getByTestId('status-code-legend-UNKNOWN')).toHaveCount(0);
    await expect(body).toContainText('収穫速度・メンテナンス性・耐久性');
    // 個々のコードの説明（初期の定義は説明なし）は、この変更では変えない
    await expect(rowOf(page, 'STANDBY').locator('td').nth(3)).toHaveText('—');
    await shot(page, testInfo, 'uc17-legend');

    await toggle.click();
    await expect(body).toHaveCount(0);
  });

  test('登録: コード値・名称・説明・カテゴリを入力して登録すると、一覧に追加される。再読み込みしても保持される', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openStatusCodes(page);

    await register(page, {
      code: 'CHARGING',
      name: '充電中',
      category: 'NORMAL',
      description: '充電ステーションで充電している',
    });

    await expect(notice(page)).toHaveText('登録しました');
    await expect(rows(page)).toHaveCount(9);
    await expect(rowOf(page, 'CHARGING')).toContainText('充電中');
    await expect(rowOf(page, 'CHARGING')).toContainText('充電ステーションで充電している');
    // 登録に成功すると、ダイアログは閉じる。開き直すと、入力欄は空（Issue #366）
    await expect(addForm(page)).toHaveCount(0);
    await openAddStatusCode(page);
    await expect(addForm(page).getByLabel('コード値')).toHaveValue('');
    await page.reload();
    await expect(rowOf(page, 'CHARGING')).toBeVisible();
    await expect(addForm(page)).toHaveCount(0);
  });

  test('編集: 名称・説明・カテゴリを変更できる。コード値は、変更できない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);

    await rowOf(page, 'LOW_BATTERY').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('status-code-edit');
    await expect(edit.getByLabel('コード値')).toHaveCount(0);
    // カテゴリの変更の影響（次の評価から反映・過去の評価は保持・影響する観点）を、カテゴリの欄に示す（#153）
    await expect(edit.locator('[data-field="category"]')).toContainText(
      'カテゴリを変えると、次の評価から反映されます。過去の評価は、そのまま保持します。影響する観点: 収穫速度・メンテナンス性・耐久性',
    );
    await shot(page, testInfo, 'uc17-edit');
    await edit.getByLabel('名称').fill('電池残量わずか');
    await edit.getByLabel('カテゴリ').selectOption('ERROR');
    await edit.getByLabel('説明').fill('電池残量が少ない');
    await edit.getByRole('button', { name: '保存' }).click();

    await expect(notice(page)).toHaveText('修正しました');
    await expect(rowOf(page, 'LOW_BATTERY')).toContainText('電池残量わずか');
    await expect(rowOf(page, 'LOW_BATTERY').locator('.status-badge')).toContainText('異常');
    await expect(rowOf(page, 'LOW_BATTERY')).toContainText('電池残量が少ない');
    await expect(page.getByTestId('status-code-edit')).toHaveCount(0);
  });

  test('編集: キャンセルすると、変更せずに閉じる。説明を空にして保存すると、説明が消える（一覧では「—」）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openStatusCodes(page);

    await rowOf(page, 'STANDBY').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('status-code-edit');
    await edit.getByLabel('名称').fill('保存しない名称');
    await edit.getByRole('button', { name: 'キャンセル' }).click();
    await expect(page.getByTestId('status-code-edit')).toHaveCount(0);
    await expect(rowOf(page, 'STANDBY')).toContainText('待機中');
    await expect(rowOf(page, 'STANDBY')).not.toContainText('保存しない名称');

    await rowOf(page, 'FALLEN').getByRole('button', { name: '修正' }).click();
    await expect(page.getByTestId('status-code-edit').getByLabel('説明')).toHaveValue('');
    await page.getByTestId('status-code-edit').getByLabel('説明').fill('転倒して起き上がれない');
    await page.getByTestId('status-code-edit').getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました');
    await expect(rowOf(page, 'FALLEN')).toContainText('転倒して起き上がれない');

    await rowOf(page, 'FALLEN').getByRole('button', { name: '修正' }).click();
    await page.getByTestId('status-code-edit').getByLabel('説明').fill('');
    await page.getByTestId('status-code-edit').getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました');
    await expect(rowOf(page, 'FALLEN').locator('td').nth(3)).toHaveText('—');
    await expect(rowOf(page, 'FALLEN')).toContainText('転倒（姿勢異常）');
  });

  test('削除: 確認を求め、削除すると、一覧から外れる。確認でキャンセルすると、削除しない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);

    await rowOf(page, 'STOPPED').getByRole('button', { name: '削除' }).click();
    await expect(page.getByTestId('confirm-dialog')).toContainText(
      'ステータスコードを削除しますか',
    );
    // 対象（コード値・名称）と、影響の静的な説明（次の評価から反映・過去の評価は保持・影響する観点）を示す（#153）
    await expect(page.getByTestId('confirm-dialog')).toContainText('STOPPED');
    await expect(page.getByTestId('confirm-dialog')).toContainText('停止中');
    await expect(page.getByTestId('confirm-dialog')).toContainText('次の評価から反映されます');
    await expect(page.getByTestId('confirm-dialog')).toContainText(
      '過去の評価は、そのまま保持します',
    );
    await expect(page.getByTestId('confirm-dialog')).toContainText(
      '影響する観点: 収穫速度・メンテナンス性・耐久性',
    );
    await shot(page, testInfo, 'uc17-confirm');
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'キャンセル' }).click();
    await expect(rowOf(page, 'STOPPED')).toHaveCount(1);
    await rowOf(page, 'STOPPED').getByRole('button', { name: '削除' }).click();
    await confirmDialog(page, '削除');

    await expect(notice(page)).toHaveText('削除しました');
    await expect(rowOf(page, 'STOPPED')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(7);
  });

  test('削除済みのコード値を、もう一度登録すると、削除が取り消され、定義が更新される', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openStatusCodes(page);
    await rowOf(page, 'STOPPED').getByRole('button', { name: '削除' }).click();
    await confirmDialog(page, '削除');
    await expect(rowOf(page, 'STOPPED')).toHaveCount(0);

    await register(page, { code: 'STOPPED', name: '停止（再登録）', category: 'ERROR' });

    await expect(notice(page)).toHaveText('登録しました');
    await expect(rowOf(page, 'STOPPED')).toContainText('停止（再登録）');
    await expect(rowOf(page, 'STOPPED').locator('.status-badge')).toContainText('異常');
  });
});

test.describe('カテゴリ（正常・注意・異常）の同値分割', () => {
  const categories: readonly { value: string; label: string }[] = [
    { value: 'NORMAL', label: '正常' },
    { value: 'CAUTION', label: '注意' },
    { value: 'ERROR', label: '異常' },
  ];

  for (const category of categories) {
    test(`カテゴリ「${category.label}」で登録できる（選択肢は、正常・注意・異常の3つのみ。「不明」は選べない）`, async ({
      page,
      request,
    }) => {
      await prepareApp(request);
      await openStatusCodes(page);
      await openAddStatusCode(page);
      await expect(addForm(page).getByLabel('カテゴリ').locator('option')).toHaveText([
        '正常',
        '注意',
        '異常',
      ]);

      await register(page, {
        code: `CODE_${category.value}`,
        name: `名称${category.label}`,
        category: category.value,
      });

      await expect(rowOf(page, `CODE_${category.value}`).locator('.status-badge')).toContainText(
        category.label,
      );
    });
  }
});

test.describe('代替フロー: 入力が不正な場合は、保存しない（同じコード値の重複はエラー）', () => {
  test('登録済みのコード値は、重複としてエラーにする', async ({ page, request }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);

    await register(page, { code: 'STANDBY', name: '重複' });

    await openAddStatusCode(page);
    await expect(addForm(page).locator('[data-field="code"] .field-error')).toHaveText(
      '同じコード値がすでに登録されています',
    );
    await expect(rows(page)).toHaveCount(8);
    await shot(page, testInfo, 'uc17-duplicate');
  });

  const invalidCodes: readonly { name: string; code: string; message: string }[] = [
    { name: '空', code: '', message: 'コード値は必須です' },
    {
      name: '小文字',
      code: 'charging',
      message: 'コード値は英大文字・数字・アンダースコアで指定してください',
    },
    {
      name: '数字から始まる',
      code: '1ABC',
      message: 'コード値は英大文字・数字・アンダースコアで指定してください',
    },
    {
      name: 'ハイフンを含む',
      code: 'A-B',
      message: 'コード値は英大文字・数字・アンダースコアで指定してください',
    },
    {
      name: '日本語',
      code: '充電',
      message: 'コード値は英大文字・数字・アンダースコアで指定してください',
    },
    {
      name: '101文字（境界の外）',
      code: `A${'B'.repeat(100)}`,
      message: 'コード値は100文字以内で指定してください',
    },
  ];

  for (const item of invalidCodes) {
    test(`コード値が${item.name}: エラーを表示し、登録しない`, async ({ page, request }) => {
      await prepareApp(request);
      await openStatusCodes(page);

      await register(page, { code: item.code, name: '名称' });

      await openAddStatusCode(page);
      await expect(addForm(page).locator('[data-field="code"] .field-error')).toHaveText(
        item.message,
      );
      await expect(rows(page)).toHaveCount(8);
    });
  }

  test('コード値が100文字（境界）・名称が100文字（境界）・説明が500文字（境界）なら、登録できる', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);

    await register(page, {
      code: `A${'B'.repeat(99)}`,
      name: 'あ'.repeat(100),
      description: 'い'.repeat(500),
    });

    await expect(notice(page)).toHaveText('登録しました');
    // 最大の長さでも、表が崩れない（列が極端に細くならない・横にはみ出さない・行が極端に高くならない）こと
    const row = rowOf(page, `A${'B'.repeat(99)}`);
    const widths = await row
      .locator('td')
      .evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().width));
    for (const width of widths.slice(0, 4)) {
      expect(width).toBeGreaterThanOrEqual(100);
    }
    expect((await row.boundingBox())?.height ?? Number.POSITIVE_INFINITY).toBeLessThan(1000);
    const scroll = page.locator('.table-scroll');
    await expect(scroll.evaluate((node) => node.scrollWidth <= node.clientWidth)).resolves.toBe(
      true,
    );
    await shot(page, testInfo, 'uc17-boundary');
  });

  const invalidTexts: readonly {
    name: string;
    name_: string;
    description: string;
    field: string;
    message: string;
  }[] = [
    { name: '名称が空', name_: '', description: '', field: 'name', message: '名称は必須です' },
    {
      name: '名称が空白のみ',
      name_: '   ',
      description: '',
      field: 'name',
      message: '名称は必須です',
    },
    {
      name: '名称が101文字',
      name_: 'あ'.repeat(101),
      description: '',
      field: 'name',
      message: '名称は100文字以内で指定してください',
    },
    {
      name: '説明が501文字',
      name_: '名称',
      description: 'い'.repeat(501),
      field: 'description',
      message: '説明は500文字以内で指定してください',
    },
  ];

  for (const item of invalidTexts) {
    test(`${item.name}: エラーを表示し、登録しない`, async ({ page, request }) => {
      await prepareApp(request);
      await openStatusCodes(page);

      await register(page, { code: 'NEW_CODE', name: item.name_, description: item.description });

      await expect(
        addForm(page).locator(`[data-field="${item.field}"] .field-error`),
      ).toBeVisible();
      await expect(addForm(page).locator(`[data-field="${item.field}"] .field-error`)).toHaveText(
        item.message,
      );
      await expect(rows(page)).toHaveCount(8);
    });
  }

  test('編集の入力が不正（名称が空）なら、エラーを表示し、保存しない。エラーを直して保存できる', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);
    await rowOf(page, 'RUNNING').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('status-code-edit');
    await edit.getByLabel('名称').fill('');
    await edit.getByRole('button', { name: '保存' }).click();
    await expect(edit.locator('[data-field="name"] .field-error')).toBeVisible();
    await shot(page, testInfo, 'uc17-validation');

    await edit.getByLabel('名称').fill('走行');
    await edit.getByRole('button', { name: '保存' }).click();

    await expect(notice(page)).toHaveText('修正しました');
    await expect(rowOf(page, 'RUNNING')).toContainText('走行');
  });
});

test.describe('事後条件: ステータスコードの定義は、観点の評価に使われる（カテゴリの変更・削除・名称の表示）', () => {
  /** ロボットのデータ: 待機中（STANDBY）で、故障 1 回・復旧 60 分（MTTR 1時間。正常）。 */
  async function maintainabilityData(request: Parameters<typeof prepareApp>[0]): Promise<void> {
    await seed(request, {
      observations: [
        {
          equipmentId: 'ROBOT-01',
          itemKey: 'statusCode',
          value: 'STANDBY',
          observedAt: hoursAgo(1),
        },
        {
          equipmentId: 'ROBOT-01',
          itemKey: 'failureCount',
          value: 1,
          observedAt: hoursAgo(1),
          source: 'MANUAL',
        },
        {
          equipmentId: 'ROBOT-01',
          itemKey: 'recoveryMinutes',
          value: 60,
          observedAt: hoursAgo(1),
          source: 'MANUAL',
        },
      ],
    });
  }

  const dashboardBadge = (page: Page) =>
    page.getByTestId('period-maintainability').locator('.status-badge');

  test('カテゴリを「正常」→「異常」に変更すると、そのコードを使う観点（メンテナンス性）の評価が、異常に変わる（評価に反映される）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await maintainabilityData(request);
    await openStatusCodes(page);
    await page.goto('/');
    await expect(dashboardBadge(page)).toContainText('正常');
    await goToMenu(page, 'ステータスコード');

    await rowOf(page, 'STANDBY').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('status-code-edit');
    await edit.getByLabel('カテゴリ').selectOption('ERROR');
    await edit.getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました');

    await goToMenu(page, 'ダッシュボード');
    await expect(dashboardBadge(page)).toContainText('異常');
  });

  test('カテゴリを「正常」→「異常」に変更すると、耐久性（長期視点。期間内の最も悪いカテゴリ）の評価も、異常に変わる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    // 稼働時間 600 時間・故障 1 回（MTBF 600 時間。正常）、ステータスは待機中（STANDBY）
    await seed(request, durabilityData('NORMAL', 'STANDBY'));
    await openStatusCodes(page);
    await page.goto('/');
    const durability = page.getByTestId('period-durability').locator('.status-badge');
    await expect(durability).toContainText('正常');
    await goToMenu(page, 'ステータスコード');

    await rowOf(page, 'STANDBY').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('status-code-edit');
    await edit.getByLabel('カテゴリ').selectOption('ERROR');
    await edit.getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました');

    await goToMenu(page, 'ダッシュボード');
    await expect(durability).toContainText('異常');
    await page.goto('/viewpoints/durability');
    await expect(page.getByTestId('diagnostic-message')).toContainText('ステータス 待機中（異常）');
  });

  test('登録・編集・削除は、変更履歴に残る（操作・コード値・操作した利用者・変更前後の定義）', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);
    await register(page, { code: 'CHARGING', name: '充電中', category: 'NORMAL' });
    await expect(notice(page)).toHaveText('登録しました');
    // 履歴は日時の順に並ぶため、操作の間は、時計を進める
    await advanceMinutes(request, 1);
    await rowOf(page, 'CHARGING').getByRole('button', { name: '修正' }).click();
    await page.getByTestId('status-code-edit').getByLabel('カテゴリ').selectOption('CAUTION');
    await page.getByTestId('status-code-edit').getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました');
    await advanceMinutes(request, 1);
    await rowOf(page, 'CHARGING').getByRole('button', { name: '削除' }).click();
    await confirmDialog(page, '削除');
    await expect(notice(page)).toHaveText('削除しました');

    await page.goto('/data-entry/history?targetType=status-code');

    const audit = page.getByTestId('audit-row');
    await expect(audit).toHaveCount(3);
    for (const [index, operation] of ['削除', '編集', '登録'].entries()) {
      const row = audit.nth(index);
      await expect(row).toContainText(operation);
      await expect(row).toContainText('ステータスコード');
      await expect(row).toContainText('（CHARGING）');
      await expect(row).toContainText(userLabelText(E2E_USER));
    }
    // 変更前後の定義（列: 日時・操作・対象・操作者・変更前・変更後）。ない側は「—」
    await expect(audit.nth(0).locator('td').nth(4)).toContainText('"category": "CAUTION"');
    await expect(audit.nth(0).locator('td').nth(5)).toHaveText('—');
    await expect(audit.nth(1).locator('td').nth(4)).toContainText('"category": "NORMAL"');
    await expect(audit.nth(1).locator('td').nth(5)).toContainText('"category": "CAUTION"');
    await expect(audit.nth(2).locator('td').nth(4)).toHaveText('—');
    await expect(audit.nth(2).locator('td').nth(5)).toContainText('"category": "NORMAL"');
    // 内容を開いた状態を、画像で確認する
    for (const summary of await page.locator('[data-testid="audit-row"] summary').all()) {
      await summary.click();
    }
    await shot(page, testInfo, 'uc17-history');
  });

  test('名称を変更すると、観点の詳細（ステータスのメトリクス）の表示名が、変わる', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await maintainabilityData(request);
    await openStatusCodes(page);
    await rowOf(page, 'STANDBY').getByRole('button', { name: '修正' }).click();
    const edit = page.getByTestId('status-code-edit');
    await edit.getByLabel('名称').fill('待機（充電待ち）');
    await edit.getByRole('button', { name: '保存' }).click();
    await expect(notice(page)).toHaveText('修正しました');

    await page.goto('/viewpoints/maintainability');

    await expect(page.getByTestId('metric-period-status').locator('.metric-cell-value')).toHaveText(
      '待機（充電待ち）',
    );
  });

  test('コードを削除すると、そのコード値のデータは「不正な値」として扱われ、評価に使われない（メンテナンス性は、不明になる）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await maintainabilityData(request);
    await openStatusCodes(page);
    await rowOf(page, 'STANDBY').getByRole('button', { name: '削除' }).click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('不正な値');
    await confirmDialog(page, '削除');
    await expect(notice(page)).toHaveText('削除しました');

    await goToMenu(page, 'ダッシュボード');

    await expect(dashboardBadge(page)).toContainText('不明');
  });

  test('登録したコードを使うデータを取り込むと、そのカテゴリで評価される（UC-08 への連携。注意のコード → 収穫速度が注意）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await openStatusCodes(page);
    await register(page, { code: 'CHARGING_WAIT', name: '充電待ち', category: 'CAUTION' });
    await expect(notice(page)).toHaveText('登録しました');
    const fields = {
      harvestCount: 10,
      harvestSecondsPerFruit: 36,
      operatingHours: 0.25,
      harvestOperatingHours: 0.1,
      travelStoppedHours: 0.002,
      statusCode: 'CHARGING_WAIT',
    };
    await placeFile(request, 'robot', 'a.json', robotJson({ hoursAgo: 0.25, fields }));
    await apiOk(request, 'POST', '/ingestion/robot/run');

    await goToMenu(page, 'ダッシュボード');

    await expect(page.getByTestId('period-harvestSpeed').locator('.status-badge')).toContainText(
      '注意',
    );
    await expect(page.getByTestId('period-harvestSpeed')).toContainText('充電待ち');
  });
});

test.describe('権限: 変更する権限のない利用者（閲覧者）は、参照のみ', () => {
  test('閲覧者には、登録・編集・削除の操作を表示せず、一覧を参照できる。サーバー側でも拒否する', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await addUser(request, VIEWER);

    await openStatusCodes(page, VIEWER);

    await expect(page.getByTestId('permission-notice')).toHaveText(
      'ステータスコードを変更する権限がありません。参照のみできます',
    );
    await expect(rows(page)).toHaveCount(8);
    await expect(page.getByRole('button', { name: '修正' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '削除' })).toHaveCount(0);
    // 登録のボタンも、フォームも、ない（Issue #366）
    await expect(page.getByRole('button', { name: 'ステータスコードの登録' })).toHaveCount(0);
    await expect(addForm(page)).toHaveCount(0);
    // 凡例は、参照のみの利用者も開ける
    await page.getByRole('button', { name: 'カテゴリの見かた' }).click();
    await expect(page.getByTestId('status-code-legend-body')).toBeVisible();
    await shot(page, testInfo, 'uc17-readonly');
    const login = await request.post('/api/v1/auth/login', {
      data: { userId: VIEWER.userId, password: VIEWER.password },
    });
    const { accessToken } = (await login.json()) as { accessToken: string };
    const denied = await request.fetch('/api/v1/status-codes/STANDBY', {
      method: 'DELETE',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(denied.status()).toBe(403);
  });
});

/**
 * ロボットのデータを、記録ごとに、ファイル（同じパスの上書き）を置いて、取り込む（1 つのファイルは、その時点のスナップショット 1 つ。
 * 履歴は、取得を繰り返して積み上げる）。
 */
async function ingestRobotRecords(
  request: Parameters<typeof prepareApp>[0],
  records: readonly { hoursAgo: number; fields: Record<string, number | string | null> }[],
): Promise<void> {
  for (const record of records) {
    await placeFile(request, 'robot', 'a.json', robotJson(record));
    await apiOk(request, 'POST', '/ingestion/robot/run');
  }
}

test.describe('未登録のコード値（SC-12-5。UC-08 の取り込みの結果を、API で確認する。画面は、次の describe。Issue #158）', () => {
  interface UnregisteredItem {
    code: string;
    count: number;
    lastSeenAt: string;
    isRegistrable: boolean;
    suggestedCode?: string;
  }
  const unregistered = async (request: Parameters<typeof prepareApp>[0]) =>
    (await apiOk<{ items: UnregisteredItem[] }>(request, 'GET', '/status-codes/unregistered'))
      .items;

  test('定義にないコード値を取り込むと、コード値・件数・最終の日時・登録できる形式か・初期値の案を返す（件数の多い順）。登録済みのコード値は、除く。登録すると一覧から消え、削除すると戻る', async ({
    request,
  }) => {
    await prepareApp(request);
    expect(await unregistered(request)).toEqual([]);
    const base = {
      harvestCount: 10,
      harvestSecondsPerFruit: 36,
      operatingHours: 0.25,
      harvestOperatingHours: 0.1,
      travelStoppedHours: 0.002,
    };
    await ingestRobotRecords(request, [
      { hoursAgo: 0.75, fields: { ...base, statusCode: 'low battery' } },
      { hoursAgo: 0.5, fields: { ...base, statusCode: 'UNKNOWN_MODE' } },
      { hoursAgo: 0.25, fields: { ...base, statusCode: 'UNKNOWN_MODE' } },
      // 登録済みのコード値は、記録しない
      { hoursAgo: 0.2, fields: { ...base, statusCode: 'RUNNING' } },
    ]);

    const first = await unregistered(request);

    expect(first.map((item) => item.code)).toEqual(['UNKNOWN_MODE', 'low battery']);
    expect(first[0]).toMatchObject({
      code: 'UNKNOWN_MODE',
      count: 2,
      isRegistrable: true,
      suggestedCode: 'UNKNOWN_MODE',
    });
    expect(first[1]).toMatchObject({
      code: 'low battery',
      count: 1,
      isRegistrable: false,
      suggestedCode: 'LOW_BATTERY',
    });
    expect(Number.isNaN(Date.parse(first[0]?.lastSeenAt ?? ''))).toBe(false);

    // 登録すると、一覧から消える。削除すると、戻る（記録は、消さない）
    await apiOk(request, 'POST', '/status-codes', {
      code: 'UNKNOWN_MODE',
      name: '不明なモード',
      category: 'CAUTION',
    });
    expect((await unregistered(request)).map((item) => item.code)).toEqual(['low battery']);
    await apiOk(request, 'DELETE', '/status-codes/UNKNOWN_MODE');
    expect((await unregistered(request)).map((item) => item.code)).toEqual([
      'UNKNOWN_MODE',
      'low battery',
    ]);
  });

  test('変更する権限のない利用者（閲覧者）は、403。サーバー側で拒否する', async ({ request }) => {
    await prepareApp(request);
    await addUser(request, VIEWER);
    const login = await request.post('/api/v1/auth/login', {
      data: { userId: VIEWER.userId, password: VIEWER.password },
    });
    const { accessToken } = (await login.json()) as { accessToken: string };

    const denied = await request.fetch('/api/v1/status-codes/unregistered', {
      headers: { authorization: `Bearer ${accessToken}` },
    });

    expect(denied.status()).toBe(403);
  });
});

test.describe('未登録のコード値の画面（SC-12-5。UC-08 の取り込みの結果を、ステータスコードの画面で確認し、登録する。Issue #158）', () => {
  const panel = locatorOf('unregistered-codes');
  const unregisteredRows = locatorOf('unregistered-row');
  const unregisteredRowOf = rowBy('unregistered-row', 'data-code');

  const base = {
    harvestCount: 10,
    harvestSecondsPerFruit: 36,
    operatingHours: 0.25,
    harvestOperatingHours: 0.1,
    travelStoppedHours: 0.002,
  };
  /** 定義にないコード値（UNKNOWN_MODE 2 件・low charge 1 件・日本語 1 件）を、ロボットのデータとして取り込む。 */
  async function ingestUnregistered(request: Parameters<typeof prepareApp>[0]): Promise<void> {
    await ingestRobotRecords(request, [
      { hoursAgo: 0.75, fields: { ...base, statusCode: 'low charge' } },
      { hoursAgo: 0.5, fields: { ...base, statusCode: 'UNKNOWN_MODE' } },
      { hoursAgo: 0.25, fields: { ...base, statusCode: 'UNKNOWN_MODE' } },
      { hoursAgo: 0.2, fields: { ...base, statusCode: '充電異常' } },
      // 登録済みのコード値は、一覧に出ない
      { hoursAgo: 0.1, fields: { ...base, statusCode: 'RUNNING' } },
    ]);
  }

  test('0 件なら、空の状態を示す。取り込みのあと、自動では更新されず、「更新」で、件数の多い順に表示する。登録できない形式の値には、理由を示し、登録のボタンは出さない', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await openStatusCodes(page);
    await expect(page.getByTestId('unregistered-codes-empty')).toContainText(
      '未登録のコード値はありません',
    );
    await expect(panel(page)).toContainText('登録した後に取り込むデータから');
    await expect(panel(page)).toContainText('評価し直しません');
    await expect(panel(page)).toContainText('自動では更新しません');

    await ingestUnregistered(request);
    // 自動では、更新されない
    await expect(unregisteredRows(page)).toHaveCount(0);
    await panel(page).getByRole('button', { name: '更新' }).click();

    await expect(unregisteredRows(page)).toHaveCount(3);
    await expect(
      unregisteredRows(page).evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-code')),
      ),
    ).resolves.toEqual(['UNKNOWN_MODE', 'low charge', '充電異常']);
    await expect(unregisteredRowOf(page, 'UNKNOWN_MODE')).toContainText('2 件');
    await expect(
      unregisteredRowOf(page, 'UNKNOWN_MODE').getByRole('button', { name: '登録' }),
    ).toBeVisible();
    // 登録できない形式: 理由を示し、登録のボタンは出さない。案があれば、形式の例を示す
    await expect(unregisteredRowOf(page, 'low charge')).toContainText('登録できない形式');
    await expect(unregisteredRowOf(page, 'low charge')).toContainText(
      '「LOW_CHARGE」のような形式なら、登録できます',
    );
    await expect(
      unregisteredRowOf(page, 'low charge').getByRole('button', { name: '登録' }),
    ).toHaveCount(0);
    await expect(unregisteredRowOf(page, '充電異常')).toContainText('登録できない形式');
    await expect(
      unregisteredRowOf(page, '充電異常').getByRole('button', { name: '登録' }),
    ).toHaveCount(0);
    await shot(page, testInfo, 'uc17-unregistered');
  });

  test('「登録」でダイアログが開き、コード値は初期値になる。名称を入れて登録すると、定義の表に加わり、一覧から消える。削除すると、一覧に戻る', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await ingestUnregistered(request);
    await openStatusCodes(page);
    await expect(unregisteredRows(page)).toHaveCount(3);

    await unregisteredRowOf(page, 'UNKNOWN_MODE').getByRole('button', { name: '登録' }).click();
    await expect(page.getByRole('dialog')).toHaveAccessibleName('ステータスコードを登録');
    await expect(addForm(page).getByLabel('コード値')).toHaveValue('UNKNOWN_MODE');
    await expect(page.getByTestId('status-code-add-note')).toContainText('UNKNOWN_MODE');
    await expect(page.getByTestId('status-code-add-note')).toContainText(
      '登録した後に取り込むデータから',
    );
    await shot(page, testInfo, 'uc17-unregistered-register');
    await addForm(page).getByLabel('名称').fill('不明なモード');
    await addForm(page).getByLabel('カテゴリ').selectOption('CAUTION');
    await addForm(page).getByRole('button', { name: '登録する' }).click();

    await expect(notice(page)).toHaveText('登録しました');
    await expect(rowOf(page, 'UNKNOWN_MODE')).toContainText('不明なモード');
    await expect(unregisteredRows(page)).toHaveCount(2);
    await expect(unregisteredRowOf(page, 'UNKNOWN_MODE')).toHaveCount(0);

    // 登録したコードを削除すると、一覧に戻る（記録は、消えていない）
    await rowOf(page, 'UNKNOWN_MODE').getByRole('button', { name: '削除' }).click();
    await confirmDialog(page, '削除');
    await expect(notice(page)).toHaveText('削除しました');
    await expect(unregisteredRowOf(page, 'UNKNOWN_MODE')).toBeVisible();
  });

  test('変更する権限のない利用者（閲覧者）には、一覧を表示しない', async ({ page, request }) => {
    await prepareApp(request);
    await addUser(request, VIEWER);
    await ingestUnregistered(request);

    await openStatusCodes(page, VIEWER);

    await expect(rows(page)).toHaveCount(8);
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByText('未登録のコード値')).toHaveCount(0);
  });
});

test.describe('古い画面の部品が取得できない場合（デプロイのあとに、古い画面を使い続けているとき。Issue #323）', () => {
  test('画面の部品の取得に失敗すると、1 回だけ自動で再読み込みし、続けて失敗するときは、「新しい版に更新されました」と、再読み込みのボタンを示す。取得できるようになれば、再読み込みで、画面が開く', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    let blocked = true;
    let attempts = 0;
    // ステータスコードの画面の部品（遅延読み込み）の取得を、失敗させる（削除済みのファイルを取得しようとする状況の再現）
    // URL は、開発サーバーでは `status-codes-page.tsx`、本番ビルドでは `status-codes-page-<ハッシュ>.js`（Issue #519）
    await page.route(/status-codes-page(?:\.tsx|-[\w-]+\.js)/, async (route) => {
      attempts += 1;
      if (blocked) {
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await alignBrowserClock(page);
    await openAs(page, '/');

    await goToMenu(page, 'ステータスコード');

    // 失敗 → 自動で 1 回、再読み込み → 再び失敗 → 案内とボタン（繰り返さない）
    // 案内は、最初の失敗でも、再読み込みの前に、一瞬表示される。再読み込みのあとの取得（2 回目）まで待つ。待たないと、
    // 遅い環境（CI）で、取得の許可（下の blocked = false）が再読み込みより先になり、再読み込みのあとに、画面が開いてしまう
    const alert = page.getByRole('alert').filter({ hasText: '新しい版に更新されました' });
    await expect.poll(() => attempts).toBeGreaterThanOrEqual(2);
    await expect(alert).toBeVisible();
    await expect(page.getByText('画面を表示できませんでした')).toHaveCount(0);
    await shot(page, test.info(), 'uc17-stale-chunk');

    // 取得できるようになったあと（新しい版が配信された状態）は、ボタンで再読み込みすると、画面が開く
    blocked = false;
    const before = attempts;
    await alert.getByRole('button', { name: '再読み込み' }).click();
    await expect(page.getByRole('heading', { name: 'ステータスコード', level: 1 })).toBeVisible();
    expect(attempts).toBeGreaterThan(before);
  });
});
