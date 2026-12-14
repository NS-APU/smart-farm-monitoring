/**
 * シナリオ: ヘッダーの固定表示・題名の略称・配置。
 * - スクロールしても、ヘッダーは、画面の上に固定される（広い幅・狭い幅とも）
 * - 狭い幅（モバイル。599px 以下）の題名は、略称「GM」。名前（読み上げ）は、正式名「Greenhouse Monitor」のまま。広い幅は、正式名
 * - 通知とユーザーは、ヘッダーの右に寄る（題名・☰ は左）
 */

import { expect, test, type Page } from '@playwright/test';
import { openAs, prepareApp } from './support/app.ts';
import { shot } from './support/viewpoint-scenarios.ts';

const header = (page: Page) => page.getByRole('banner');
const title = (page: Page) => header(page).getByRole('link', { name: 'Greenhouse Monitor' });

/** 本文を、いちばん下までスクロールして、ヘッダーの上端と、画面の上端の差を返す。 */
async function headerTopAfterScroll(page: Page): Promise<number> {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  return (await header(page).boundingBox())?.y ?? Number.NaN;
}

for (const viewport of [
  { name: 'デスクトップ幅（1280px）', width: 1280, height: 400 },
  { name: 'スマートフォン幅（375px）', width: 375, height: 400 },
]) {
  test(`ヘッダーは、スクロールしても、画面の上に固定される: ${viewport.name}`, async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openAs(page, '/');
    await expect(header(page)).toBeVisible();

    expect(await headerTopAfterScroll(page)).toBe(0);
    await expect(header(page).getByRole('link', { name: /未読の通知/ })).toBeInViewport();
    // 広い幅は、サイドメニューの列（☰）も、固定される
    await expect(page.getByRole('button', { name: 'メニューの開閉' })).toBeInViewport();
    await shot(page, testInfo, `header-sticky-${String(viewport.width)}`);
  });
}

test('固定のヘッダーに、フォーカスした要素・ページ内リンクの移動先が隠れないよう、スクロールの余白が、ヘッダーの高さ以上ある', async ({
  page,
  request,
}) => {
  await prepareApp(request);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 700 });
    await openAs(page, '/');
    await expect(header(page)).toBeVisible();

    const padding = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
    );
    const headerHeight = (await header(page).boundingBox())?.height ?? Number.POSITIVE_INFINITY;
    expect(padding).toBeGreaterThanOrEqual(headerHeight);
  }
});

test('広い幅では、題名は正式名で、ヘッダーの左にある。通知とユーザーは、ヘッダーの右に寄る', async ({
  page,
  request,
}) => {
  await prepareApp(request);
  await page.setViewportSize({ width: 1280, height: 720 });
  await openAs(page, '/');

  const brand = header(page).getByRole('link', { name: 'Greenhouse Monitor' });
  await expect(brand.locator('.app-title-full')).toBeVisible();
  await expect(brand.locator('.app-title-full')).toHaveText('Greenhouse Monitor');
  await expect(brand.locator('.app-title-short')).toBeHidden();
  const user = (await header(page).locator('.user-menu').boundingBox())?.x ?? 0;
  const userRight = user + ((await header(page).locator('.user-menu').boundingBox())?.width ?? 0);
  const notification = await header(page).locator('.header-unread').boundingBox();
  // 題名は、ヘッダーの左（サイドメニューの列の右隣）。右端は、ヘッダーの右の余白（40px 以内）まで寄る。通知は、ユーザーの左。ヘッダーの左半分には、置かない
  expect((await brand.boundingBox())?.x ?? 9999).toBeLessThan(320);
  expect(1280 - userRight).toBeLessThan(40);
  expect((notification?.x ?? 0) + (notification?.width ?? 0)).toBeLessThanOrEqual(user);
  expect(notification?.x ?? 0).toBeGreaterThan(640);
});

test('スマートフォン幅（599px 以下）では、題名は略称「GM」。名前（読み上げ）は、正式名のまま', async ({
  page,
  request,
}, testInfo) => {
  await prepareApp(request);
  await page.setViewportSize({ width: 375, height: 667 });
  await openAs(page, '/');

  await expect(title(page)).toBeVisible();
  await expect(title(page)).toHaveAttribute('aria-label', 'Greenhouse Monitor');
  await expect(title(page).locator('.app-title-short')).toBeVisible();
  await expect(title(page).locator('.app-title-short')).toHaveText('GM');
  await expect(title(page).locator('.app-title-full')).toBeHidden();
  await shot(page, testInfo, 'header-short-title-375');

  // 600px 以上は、正式名に戻る（境界）
  await page.setViewportSize({ width: 600, height: 667 });
  await expect(title(page).locator('.app-title-full')).toBeVisible();
  await expect(title(page).locator('.app-title-short')).toBeHidden();
});
