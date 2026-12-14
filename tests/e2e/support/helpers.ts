import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { LoginResponseSchema } from '../../../src/shared/schemas/auth.ts';
import { E2E_USER } from './e2e-user.ts';

/** 画面からログインする（ログイン画面が表示されていること）。 */
export async function loginViaUi(
  page: Page,
  password: string = E2E_USER.password,
  userId: string = E2E_USER.userId,
): Promise<void> {
  await page.getByLabel('ユーザーID').fill(userId);
  await page.getByLabel('パスワード').fill(password);
  await page.getByRole('button', { name: 'ログイン' }).click();
  // 押した位置に、マウスが残ると、ログイン後の画面の同じ位置の要素（グラフの棒など）に、ホバーが掛かる。画面の端へ退かす
  await page.mouse.move(0, 0);
}

/** パスワードの変更の画面で、現在のパスワードと、新しいパスワード（確認も同じ）を入力して、変更する。 */
export async function changePasswordViaUi(
  page: Page,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await page.getByLabel('現在のパスワード').fill(currentPassword);
  await page.getByLabel('新しいパスワード', { exact: true }).fill(newPassword);
  await page.getByLabel('新しいパスワード（確認）').fill(newPassword);
  await page.getByRole('button', { name: 'パスワードを変更する' }).click();
}

/**
 * 指定のパスを開く。未認証でログイン画面へ誘導された場合のみ、ログインする（すでにログインしていれば、そのまま）。
 * 1つのテストの中で、複数の画面を続けて開くときに使う。
 */
export async function gotoAuthenticated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  const userIdField = page.getByLabel('ユーザーID');
  await Promise.race([userIdField.waitFor(), page.getByRole('banner').waitFor()]);
  if (await userIdField.isVisible()) {
    await loginViaUi(page);
  }
}

/**
 * バックエンドのデータをリセットし、初期データ（と、指定ならデモデータ）を入れ直す（開発用 API。ローカル・テストのみ）。
 * 初期ユーザーは作り直される。
 */
export async function resetBackend(
  request: APIRequestContext,
  seed: 'NONE' | 'DEMO',
): Promise<void> {
  const login = await request.post('/api/v1/auth/login', {
    data: { userId: E2E_USER.userId, password: E2E_USER.password },
  });
  expect(login.ok()).toBe(true);
  const { accessToken } = LoginResponseSchema.parse(await login.json());
  const reset = await request.post('/api/v1/dev/reset', {
    data: { seed },
    headers: { authorization: `Bearer ${accessToken}` },
  });
  expect(reset.status()).toBe(204);
}

/**
 * 観点の詳細の、折りたたみの欄（推移 `trend`・元データ `source-data`。SC-03-4。既定は閉）を開く。すでに開いていれば、何もしない。
 * 欄の見出し（summary）を押して開き、開いたことを確認する。
 */
export async function expandPanel(page: Page, testId: 'trend' | 'source-data'): Promise<Locator> {
  const panel = page.getByTestId(testId);
  await expect(panel).toBeVisible();
  if ((await panel.getAttribute('open')) === null) {
    await panel.locator('summary').first().click();
  }
  await expect(panel).toHaveAttribute('open', '');
  return panel;
}
