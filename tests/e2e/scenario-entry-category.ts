/**
 * シナリオ: 手動入力のカテゴリは、対象の設備（ハウス・ロボット・環境センサー）の種別に合うものだけ選べる。
 *
 *   ハウス: 満足度情報だけ／ロボット: 環境情報・満足度情報以外／環境センサー: 環境情報だけ
 *   カテゴリの既定は「すべて」（対象の種別のすべてのカテゴリを、区画に分けて一括で入力する。入力のあるカテゴリごとに保存する）。
 *   対象を変えて、カテゴリが選べなくなるときは、カテゴリを「すべて」に戻し、入力値を空にして案内する。API も、合わない組み合わせを拒否する。
 *   既存の入力（合わない組み合わせ）を修正する場合は、結合テスト（manual-entry-category-by-equipment.test.ts）で確認する
 *   （E2E は、画面・API から、合わない組み合わせの入力を作れないため）。
 */

import { expect, test, type Page } from '@playwright/test';
import {
  HOUSE_ID,
  ROBOT_ID,
  SENSOR_ID,
  alignBrowserClock,
  api,
  openAs,
  prepareApp,
} from './support/app.ts';
import { fillEntryForm, mainArea, saveEntry } from './support/entry.ts';
import { seed, shot } from './support/viewpoint-scenarios.ts';

const categoryField = (page: Page) => mainArea(page).getByLabel('カテゴリ');

async function categoryOptions(page: Page): Promise<string[]> {
  const options = await categoryField(page).locator('option').allTextContents();
  return options.filter((text) => text !== '選択してください');
}

/** 「すべて」の入力欄の、カテゴリごとの区画の見出し。 */
async function sectionTitles(page: Page): Promise<string[]> {
  return await page
    .getByTestId('entry-items')
    .locator('fieldset.entry-items > legend')
    .allTextContents();
}

test.describe('画面: 対象の設備を選ぶと、その種別に合うカテゴリだけ選べる', () => {
  test.beforeEach(async ({ request }) => {
    await prepareApp(request);
    await seed(request, {});
  });

  test('ハウスは満足度情報だけ、ロボットは環境情報・満足度情報以外、環境センサーは環境情報だけ', async ({
    page,
  }, testInfo) => {
    await alignBrowserClock(page);
    await openAs(page, '/data-entry');
    const equipment = mainArea(page).getByLabel('対象の設備');

    await equipment.selectOption(HOUSE_ID);
    expect(await categoryOptions(page)).toEqual(['すべて', '満足度情報']);

    await equipment.selectOption(ROBOT_ID);
    expect(await categoryOptions(page)).toEqual([
      'すべて',
      '操作情報',
      '収穫情報',
      '稼働情報',
      'ステータス',
      '安全情報',
      'コスト情報',
      '故障情報',
    ]);

    await equipment.selectOption(SENSOR_ID);
    expect(await categoryOptions(page)).toEqual(['すべて', '環境情報']);
    await shot(page, testInfo, 'entry-category-sensor');
  });

  test('対象の設備を選ぶまでは、カテゴリを選べない。先に設備を選ぶ旨を案内する', async ({
    page,
  }) => {
    await alignBrowserClock(page);
    await openAs(page, '/data-entry');

    await mainArea(page).getByLabel('対象の設備').selectOption('');

    await expect(categoryField(page)).toBeDisabled();
    await expect(mainArea(page)).toContainText('先に、対象の設備を選んでください');
    await mainArea(page).getByLabel('対象の設備').selectOption(ROBOT_ID);
    await expect(categoryField(page)).toBeEnabled();
  });

  test('対象を変えて、選んでいたカテゴリが選べなくなるときは、カテゴリを「すべて」に戻し、入力した値を空にして、案内する。選び直して入力できる', async ({
    page,
  }, testInfo) => {
    await alignBrowserClock(page);
    await openAs(page, '/data-entry');
    await fillEntryForm(page, {
      equipment: ROBOT_ID,
      category: 'FAILURE',
      items: { 故障回数: '3' },
    });

    await mainArea(page).getByLabel('対象の設備').selectOption(SENSOR_ID);

    await expect(categoryField(page)).toHaveValue('ALL');
    expect(await sectionTitles(page)).toEqual(['環境情報']);
    await expect(mainArea(page)).toContainText('カテゴリを「すべて」に戻し、入力値を空にしました');
    await shot(page, testInfo, 'entry-category-cleared');

    // カテゴリを選び直して、入力できる（空にした値は戻らない）
    await fillEntryForm(page, { category: 'ENVIRONMENT', items: { 温度: '22' } });
    await expect(mainArea(page)).not.toContainText('入力値を空にしました');
    await saveEntry(page);
    await expect(page.getByTestId('entry-result')).toBeVisible();
  });

  test('各対象の、合うカテゴリで、保存できる（ハウス: 満足度、ロボット: 故障、センサー: 環境）', async ({
    page,
  }) => {
    await alignBrowserClock(page);
    await openAs(page, '/data-entry');

    await fillEntryForm(page, {
      equipment: ROBOT_ID,
      category: 'FAILURE',
      items: { 故障回数: '1' },
    });
    await saveEntry(page);
    await expect(page.getByTestId('entry-result')).toBeVisible();

    await fillEntryForm(page, {
      equipment: SENSOR_ID,
      category: 'ENVIRONMENT',
      items: { 温度: '23' },
    });
    await saveEntry(page);
    await expect(page.getByTestId('entry-result')).toBeVisible();
  });
});

test.describe('画面: カテゴリ「すべて」（一括入力）', () => {
  test.beforeEach(async ({ request }) => {
    await prepareApp(request);
    await seed(request, {});
  });

  test('設備を選ぶと、カテゴリの既定は「すべて」。ロボットは、7 カテゴリの区画に分けて示す', async ({
    page,
  }, testInfo) => {
    await alignBrowserClock(page);
    await openAs(page, '/data-entry');

    await mainArea(page).getByLabel('対象の設備').selectOption(ROBOT_ID);

    await expect(categoryField(page)).toHaveValue('ALL');
    expect(await sectionTitles(page)).toEqual([
      '操作情報',
      '収穫情報',
      '稼働情報',
      'ステータス',
      '安全情報',
      'コスト情報',
      '故障情報',
    ]);
    await shot(page, testInfo, 'entry-category-all');
  });

  test('入力のあるカテゴリごとに、同じ計測日時で保存する。入力のないカテゴリは保存しない。備考は、各記録に付く', async ({
    page,
    request,
  }) => {
    await alignBrowserClock(page);
    await openAs(page, '/data-entry');
    await fillEntryForm(page, {
      equipment: ROBOT_ID,
      observedAt: '2026-10-09T11:00',
      items: { 操作時間: '30', 故障回数: '2' },
      note: '一括入力の試験',
    });

    await saveEntry(page);

    await expect(page.getByTestId('entry-result')).toBeVisible();
    const list = (await (await api(request, 'GET', '/manual-entries')).json()) as {
      items: { category: string; observedAt: string; note?: string }[];
    };
    expect(list.items.map((item) => item.category).sort()).toEqual(['FAILURE', 'OPERABILITY']);
    expect(new Set(list.items.map((item) => item.observedAt)).size).toBe(1);
    expect(list.items.map((item) => item.note)).toEqual(['一括入力の試験', '一括入力の試験']);
    // 保存後は、フォームを空にして、「すべて」のまま
    await expect(categoryField(page)).toHaveValue('ALL');
  });

  test('1 つでも不正なら、何も保存せず、項目ごとにエラーを示す', async ({ page, request }) => {
    await alignBrowserClock(page);
    await openAs(page, '/data-entry');
    await fillEntryForm(page, {
      equipment: ROBOT_ID,
      items: { 操作時間: '-1', 故障回数: '2' },
    });

    await saveEntry(page);

    await expect(
      mainArea(page).locator('[data-field="items.operationMinutes"] .field-error'),
    ).toBeVisible();
    await expect(page.getByTestId('entry-result')).toHaveCount(0);
    const list = (await (await api(request, 'GET', '/manual-entries')).json()) as {
      items: unknown[];
    };
    expect(list.items).toHaveLength(0);
  });
});

test.describe('API: 合わない組み合わせは、400（category）で拒否し、保存しない', () => {
  test.beforeEach(async ({ request }) => {
    await prepareApp(request);
  });

  const observedAt = '2026-10-09T02:00:00.000Z';
  const cases = [
    ['ハウス', HOUSE_ID, 'FAILURE', { failureCount: 1 }],
    ['ロボット', ROBOT_ID, 'ENVIRONMENT', { temperatureCelsius: 25 }],
    ['環境センサー', SENSOR_ID, 'FAILURE', { failureCount: 1 }],
  ] as const;

  for (const [name, equipmentId, category, items] of cases) {
    test(`${name} に ${category}`, async ({ request }) => {
      const response = await api(request, 'POST', '/manual-entries', {
        equipmentId,
        category,
        observedAt,
        items,
      });

      expect(response.status()).toBe(400);
      const body = (await response.json()) as { error: { fields?: { name: string }[] } };
      expect(body.error.fields?.map((field) => field.name)).toEqual(['category']);
      const list = (await (await api(request, 'GET', '/manual-entries')).json()) as {
        items: unknown[];
      };
      expect(list.items).toHaveLength(0);
    });
  }
});
