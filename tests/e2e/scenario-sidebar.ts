/**
 * シナリオ: ☰ とタイトルと、サイドメニューの開閉・アイコンの列。
 * - タイトル「Greenhouse Monitor」（ダッシュボードへのリンク）は、ヘッダーの左に置く。☰（メニューの開閉）は、広い幅では、サイドメニューの列の先頭
 *   （ヘッダーと同じ高さ）に、狭い幅では、ヘッダーの左（タイトルの前）に置く
 * - 広い幅: サイドメニューは、既定で開いている。☰ または、開いているときの右端の閉じるボタン（←|）で閉じると、アイコンだけの細い列になる（☰ とアイコンが残る。文字は、読み上げ・ツールチップに残す）。
 *   閉じた状態は、保存しない（再読み込みで、開く）
 * - 新しい項目: 「データ入力」の次の「入力済みデータ一覧」、「設定」の「変更履歴」（変更履歴を参照できる権限がある利用者だけ）
 * - 狭い幅（900px 以下）: ☰ で、引き出しを開く。引き出しは、画面の高さまで届く（スマートフォンでも、メニューの下に、本文が見えない）
 * - サイドメニューの「設定」のアイコンは、歯車
 *
 * 確認できないこと（E2E の限界）: 実機のブラウザのアドレスバーの出入りに、引き出しの高さが追従すること（`100dvh`）。
 */

import { expect, test, type Page } from '@playwright/test';
import { openAs, prepareApp } from './support/app.ts';
import { shot } from './support/viewpoint-scenarios.ts';

/** ☰（広い幅は、サイドメニューの列の先頭。狭い幅は、ヘッダー）。 */
function toggle(page: Page) {
  return page.getByRole('button', { name: 'メニューの開閉' });
}

/** タイトル（ヘッダーの左）。 */
function title(page: Page) {
  return page.getByRole('link', { name: 'Greenhouse Monitor' });
}

/** 文字が、見えない（画面の外へ、1px に縮めて隠している。読み上げ・ツールチップには、残る）。 */
async function expectLabelsHidden(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        (await page.locator('#app-sidebar .nav-label').first().boundingBox())?.width ?? 99,
    )
    .toBeLessThanOrEqual(1);
}

function sidebar(page: Page) {
  return page.getByRole('navigation', { name: 'メニュー' });
}

test.describe('広い幅（1280px）: サイドメニューの開閉', () => {
  test.beforeEach(async ({ page, request }) => {
    await prepareApp(request);
    await page.setViewportSize({ width: 1280, height: 720 });
    await openAs(page, '/');
  });

  test('既定では開いている。☰ で閉じると、アイコンだけの細い列になり（☰ とアイコンが残り、文字は見えない）、本文が広がる。もう一度押すと、開く。開いているときの右端の「サイドバーを閉じる」（←|）でも閉じ、閉じている間は出ない', async ({
    page,
  }) => {
    // 本文（main）には、最大幅があるため、本文の外側（ヘッダーと本文を含む、サイドメニューの右の領域）の幅で、広がりを確かめる
    const body = page.locator('.app-body');
    await expect(sidebar(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('link', { name: 'ハウス・設備' })).toBeVisible();
    await expect(page.locator('#app-sidebar .nav-label').first()).toBeVisible();
    const openWidth = (await body.boundingBox())?.width ?? 0;
    const openSidebar = (await page.locator('#app-sidebar').boundingBox())?.width ?? 0;

    await toggle(page).click();

    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    // 閉じても、細い列として残る: ☰ とアイコンは見え、文字は見えない（名前は、読み上げ・ツールチップに残す）
    await expect(sidebar(page)).toBeVisible();
    await expect(toggle(page)).toBeVisible();
    await expectLabelsHidden(page);
    await expect(page.getByRole('link', { name: 'ハウス・設備' })).toHaveAttribute(
      'title',
      'ハウス・設備',
    );
    await expect(page.getByRole('link', { name: 'ハウス・設備' }).locator('svg')).toBeVisible();
    await expect
      .poll(async () => (await page.locator('#app-sidebar').boundingBox())?.width ?? 0)
      .toBeLessThan(80);
    await expect
      .poll(async () => (await body.boundingBox())?.width ?? 0)
      .toBeGreaterThan(openWidth + (openSidebar - 80) - 5);
    // 細い列でも、タイトルは、ヘッダーに残る。Tab は、☰ の次が、メニューの先頭の項目
    await expect(title(page)).toBeVisible();
    await toggle(page).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'ダッシュボード' })).toBeFocused();

    await toggle(page).click();

    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#app-sidebar .nav-label').first()).toBeVisible();
    await expect(title(page)).toBeVisible();
    await expect
      .poll(async () => (await body.boundingBox())?.width ?? 0)
      .toBeLessThan(openWidth + 5);

    // 開いているときだけ、列の先頭の右端に、閉じるボタン（←|）がある。押すと閉じ、☰ にフォーカスが戻る
    const collapse = page.getByRole('button', { name: 'サイドバーを閉じる' });
    const top = page.locator('#app-sidebar .sidebar-top');
    await expect(collapse).toBeVisible();
    const topBox = await top.boundingBox();
    const collapseBox = await collapse.boundingBox();
    expect((collapseBox?.x ?? 0) + (collapseBox?.width ?? 0)).toBeGreaterThan(
      (topBox?.x ?? 0) + (topBox?.width ?? 0) - 24,
    );
    await collapse.click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page)).toBeFocused();
    await expectLabelsHidden(page);
    await expect(collapse).toHaveCount(0);
    await toggle(page).click();
    await expect(collapse).toBeVisible();
  });

  test('閉じた状態は、保存しない: 再読み込みすると、開いた状態に戻る。閉じたまま画面を移動しても、閉じたまま', async ({
    page,
  }) => {
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');

    await page.getByRole('link', { name: /^未読の通知/ }).click();
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expectLabelsHidden(page);

    await page.reload();

    await expect(page.getByRole('banner')).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#app-sidebar .nav-label').first()).toBeVisible();
  });

  test('タイトルは、ヘッダーの左にあり、ダッシュボードへのリンク（サイドメニューは、開閉しない）。サイドメニューの列の先頭には、☰ と閉じるボタンだけを置く', async ({
    page,
  }) => {
    await page.goto('/observations');
    await expect(page.getByRole('heading', { name: '計測データ', level: 1 })).toBeVisible();
    await expect(title(page)).toHaveAttribute('href', '/');
    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Greenhouse Monitor' }),
    ).toBeVisible();
    const top = page.locator('#app-sidebar .sidebar-top');
    await expect(top.getByRole('link')).toHaveCount(0);
    await expect(top.getByRole('button', { name: 'メニューの開閉' })).toBeVisible();
    await expect(top.getByRole('button', { name: 'サイドバーを閉じる' })).toBeVisible();
    // ☰ の行は、ヘッダーと同じ高さ（上端・下端がそろう）
    const topBox = await top.boundingBox();
    const header = await page.getByRole('banner').boundingBox();
    expect(topBox?.y ?? -1).toBeCloseTo(header?.y ?? -2, 0);
    expect((topBox?.y ?? 0) + (topBox?.height ?? 0)).toBeCloseTo(
      (header?.y ?? 0) + (header?.height ?? 0),
      0,
    );

    await title(page).click();

    await expect(page.getByRole('heading', { name: 'ダッシュボード', level: 1 })).toBeVisible();
    await expect(sidebar(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page).toHaveTitle('ダッシュボード - Greenhouse Monitor');
  });

  test('メニューの並び: ダッシュボード・データ入力・入力済みデータ一覧・計測データ・人の介入・設定（設定の中は、ハウス・設備・取り込み・ステータスコード・ユーザー・変更履歴）', async ({
    page,
  }) => {
    await expect(sidebar(page).locator(':scope > ul > li.nav-item > a')).toHaveText([
      'ダッシュボード',
      'データ入力',
      '入力済みデータ一覧',
      '計測データ',
      '人の介入',
    ]);
    await expect(sidebar(page).locator('details a')).toHaveText([
      'ハウス・設備',
      '取り込み状況',
      '取り込みのログ',
      '農業情報基盤連携',
      'ユーザー',
      '変更履歴',
    ]);
    await sidebar(page).getByRole('link', { name: '入力済みデータ一覧' }).click();
    await expect(page).toHaveURL(/\/data-entry\/list$/);
    await sidebar(page).getByRole('link', { name: '変更履歴' }).click();
    await expect(page).toHaveURL(/\/data-entry\/history$/);
  });

  test('現在地の強調（aria-current）は、パスの前方一致で、メニューの 1 項目だけ。ダッシュボードは、完全一致のみ（SC-COM-4）', async ({
    page,
  }) => {
    const current = sidebar(page).locator('[aria-current="page"]');
    // ダッシュボード（/）で、ダッシュボードだけ
    await expect(current).toHaveText(['ダッシュボード']);

    for (const [path, label] of [
      ['/data-entry', 'データ入力'],
      ['/data-entry/list', '入力済みデータ一覧'],
      ['/data-entry/history', '変更履歴'],
      ['/observations', '計測データ'],
      ['/interventions', '人の介入'],
      ['/settings/equipment', 'ハウス・設備'],
      ['/settings/ingestion', '取り込み状況'],
      ['/settings/ingestion/logs', '取り込みのログ'],
      ['/settings/ingestion/federation', '農業情報基盤連携'],
      ['/settings/users', 'ユーザー'],
    ] as const) {
      await page.goto(path);
      await expect(current, `${path} で強調する項目`).toHaveText([label]);
    }

    // メニューにない画面（観点の詳細）では、ダッシュボードを含め、どの項目も強調しない
    await page.goto('/viewpoints/safety');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(current).toHaveCount(0);
  });

  test('サイドメニューの「設定」のアイコンは、歯車（太陽に似た絵柄ではない）', async ({ page }) => {
    const icon = sidebar(page).locator('summary svg').first();

    await expect(icon.locator('circle')).toHaveCount(1);
    expect(
      ((await icon.locator('path').getAttribute('d')) ?? '').split('L').length,
    ).toBeGreaterThan(24);
    await expect(icon).toBeVisible();
  });
});

for (const viewport of [
  { name: 'デスクトップ幅（1280px）', width: 1280, height: 720, narrow: false },
  { name: 'タブレット幅（768px）', width: 768, height: 1024, narrow: true },
  { name: 'スマートフォン幅（375px）', width: 375, height: 667, narrow: true },
  { name: '高さの低いスマートフォン（375×420）', width: 375, height: 420, narrow: true },
]) {
  test.describe(`ヘッダーの ☰ とタイトル・サイドメニュー: ${viewport.name}`, () => {
    test('☰ とタイトルが、この順に、1 行で並び（広い幅は、サイドメニューの列の先頭。狭い幅は、ヘッダーの左）、ページの幅に収まり、他の要素と重ならない', async ({
      page,
      request,
    }, testInfo) => {
      await prepareApp(request);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openAs(page, '/');

      const toggleBox = await toggle(page).boundingBox();
      const titleBox = await title(page).boundingBox();
      expect(toggleBox?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((titleBox?.x ?? 0) + (titleBox?.width ?? 0)).toBeLessThanOrEqual(viewport.width);
      expect(titleBox?.x ?? 0).toBeGreaterThan((toggleBox?.x ?? 0) + (toggleBox?.width ?? 0) - 1);
      expect(
        Math.abs((titleBox?.y ?? 0) - (toggleBox?.y ?? 100)),
        '☰ とタイトルが、同じ行',
      ).toBeLessThan(20);
      // 599px 以下（モバイル）の題名は、略称（名前は、正式名のまま）
      await expect(title(page)).toContainText(viewport.width <= 599 ? 'GM' : 'Greenhouse Monitor');

      // ヘッダーの要素どうしが、重ならない
      const rects = await page
        .locator('.app-header-row > *')
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()));
      for (const [index, rect] of rects.entries()) {
        for (const other of rects.slice(index + 1)) {
          const overlapWidth = Math.min(rect.right, other.right) - Math.max(rect.left, other.left);
          const overlapHeight = Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top);
          expect(overlapWidth > 1 && overlapHeight > 1, 'ヘッダーの要素が重なる').toBe(false);
        }
      }

      await shot(
        page,
        testInfo,
        `sidebar-header-${String(viewport.width)}x${String(viewport.height)}`,
      );
    });

    if (viewport.narrow) {
      test('☰ で、引き出しを開くと、引き出しは、画面の高さまで届く（上端から下端まで）。閉じるボタン・Esc・外側で閉じる', async ({
        page,
        request,
      }, testInfo) => {
        await prepareApp(request);
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await openAs(page, '/');
        await expect(sidebar(page)).toBeHidden();

        await toggle(page).click();

        const drawer = page.locator('#app-sidebar');
        await expect(drawer).toBeVisible();
        await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
        // 開く動き（0.2 秒）の終わりまで、位置が期待値になるのを待つ
        await expect
          .poll(async () => (await drawer.boundingBox())?.y ?? -1, { message: '引き出しの上端' })
          .toBeCloseTo(0, 0);
        await expect
          .poll(
            async () => {
              const box = await drawer.boundingBox();
              return (box?.y ?? 0) + (box?.height ?? 0);
            },
            { message: '引き出しの下端が、画面の下端' },
          )
          .toBeCloseTo(viewport.height, 0);
        await expect
          .poll(async () => (await drawer.boundingBox())?.x ?? -1, { message: '引き出しの左端' })
          .toBeCloseTo(0, 0);
        await shot(
          page,
          testInfo,
          `sidebar-drawer-${String(viewport.width)}x${String(viewport.height)}`,
        );

        await page.getByRole('button', { name: 'メニューを閉じる' }).click();
        await expect(drawer).toBeHidden();
        await toggle(page).click();
        await expect(drawer).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        await toggle(page).click();
        await expect(drawer).toBeVisible();
        await page.mouse.click(viewport.width - 5, viewport.height / 2);
        await expect(drawer).toBeHidden();
      });
    }
  });
}
