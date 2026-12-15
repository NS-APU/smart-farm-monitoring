/**
 * E2E の補助（一覧の表の列ヘッダーでの並べ替え。PC 画面〔900px を超える幅〕）。
 * 列ヘッダー（`th[data-sort-key]`）の中のボタンを押して並べ替え、`aria-sort` で結果を確かめる。
 */

import { expect, type Locator, type Page } from '@playwright/test';

export type SortDirectionName = 'asc' | 'desc';

const ARIA_SORT: Record<SortDirectionName, string> = { asc: 'ascending', desc: 'descending' };

/** 並べ替えのキー（`data-sort-key`）の列ヘッダー。 */
export function sortHeader(page: Page, key: string): Locator {
  return page.locator(`th[data-sort-key="${key}"]`);
}

/** 列ヘッダーのボタン。 */
export function sortHeaderButton(page: Page, key: string): Locator {
  return sortHeader(page, key).getByRole('button');
}

/**
 * 列ヘッダーのボタンを押して、そのキーの、指定の向きで並べ替える（すでにその状態なら、何もしない）。
 * 押すたびに、並べ替え中の列は向きが逆になり、ほかの列は、その列の既定の向きになる。
 */
export async function sortTo(page: Page, key: string, direction: SortDirectionName): Promise<void> {
  const header = sortHeader(page, key);
  const wanted = ARIA_SORT[direction];
  const before = await header.getAttribute('aria-sort');
  if (before === wanted) {
    return;
  }
  await header.getByRole('button').click();
  await expect(header).not.toHaveAttribute('aria-sort', before ?? 'none');
  if ((await header.getAttribute('aria-sort')) !== wanted) {
    await header.getByRole('button').click();
  }
  await expect(header).toHaveAttribute('aria-sort', wanted);
}

/** 一覧の表の枠（PC 画面。データ行が枠の中でスクロールし、ヘッダー行は固定する）。 */
export function listTableFrame(page: Page): Locator {
  return page.locator('.list-table-scroll');
}

/**
 * PC 画面（900px を超える幅）で、一覧の表が、枠の中でスクロールし、ヘッダー行が固定されることを確かめる。
 * データ行が、枠の高さを超える量あること。枠の高さは、画面の高さの 70% 以下。枠を下までスクロールしても、
 * ヘッダー行は、枠の上端に見え、最後の行まで見える。ページ全体は、横にスクロールしない。
 */
export async function expectTableScrollsInFrame(page: Page): Promise<void> {
  const frame = listTableFrame(page);
  await expect(frame).toBeVisible();
  const header = frame.locator('thead th').first();
  const metrics = await frame.evaluate((node) => ({
    overflowY: getComputedStyle(node).overflowY,
    scrollHeight: node.scrollHeight,
    clientHeight: node.clientHeight,
    viewportHeight: window.innerHeight,
    maxHeight: getComputedStyle(node).maxHeight,
  }));
  expect(metrics.overflowY).toBe('auto');
  expect(metrics.scrollHeight, 'データ行が、枠の高さを超える').toBeGreaterThan(
    metrics.clientHeight,
  );
  expect(metrics.clientHeight, `枠の最大の高さ ${metrics.maxHeight}`).toBeLessThanOrEqual(
    metrics.viewportHeight * 0.7 + 1,
  );

  // 枠の中では、ヘッダー行の位置（枠の上端からの距離）が、スクロールしても変わらない
  const offset = async (): Promise<number> => {
    const frameBox = await frame.boundingBox();
    const headerBox = await header.boundingBox();
    return (headerBox?.y ?? Number.NaN) - (frameBox?.y ?? Number.NaN);
  };
  const before = await offset();
  expect(before).toBeLessThanOrEqual(3);
  await frame.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  expect(await frame.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect.poll(offset).toBeCloseTo(before, 0);
  // 最後の行まで、枠の中に見える
  const lastRowBottom = await frame
    .locator('tbody tr')
    .last()
    .evaluate((node) => node.getBoundingClientRect().bottom);
  const frameBottom = await frame.evaluate((node) => node.getBoundingClientRect().bottom);
  expect(lastRowBottom).toBeLessThanOrEqual(frameBottom + 1);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

/**
 * 表の見出し（`selector` の列ヘッダー）の文字が、折り返さず 1 行であることを確かめる。
 * 並べ替えのボタンの高さ（タッチの操作のための最小の高さ）を含めず、見出しの文字そのものの高さで見る。
 */
export async function expectHeadersOneLine(page: Page, selector: string): Promise<void> {
  const lines = await page.locator(selector).evaluateAll((cells) =>
    cells.map((cell) => {
      const label = cell.querySelector('.sort-button span') ?? cell;
      const range = document.createRange();
      range.selectNodeContents(label);
      const lineHeight = Number.parseFloat(getComputedStyle(cell).lineHeight);
      return range.getBoundingClientRect().height / lineHeight;
    }),
  );
  expect(Math.max(...lines), `見出しの行数 ${String(lines)}`).toBeLessThan(1.5);
}
