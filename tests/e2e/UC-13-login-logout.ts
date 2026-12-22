/**
 * UC-13 ログイン・ログアウトする（SC-01。FR-9.1〜FR-9.3、NFR-5.1）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、ユーザーIDとパスワードでログインする
 *               2. システムが、認証し、利用を許可する
 *               3. 農作業者が、利用を終えたらログアウトする
 *   代替フロー  ・認証に失敗した場合は、エラーを表示する。試行回数が制限を超えた場合は、ログインを受け付けない
 *               ・未認証でアクセスした場合は、ログイン画面へ誘導する
 *               ・セッションの有効期限が切れた場合は、再度ログインを求める
 *   事後条件    認証済みの農作業者が、システムを利用できる。または、ログアウトしている
 *
 * 値の同値分割: 認証情報（正しい・パスワード違い・存在しないユーザー・大文字小文字違い・空・空白）、試行回数の制限
 * （5回の失敗まで・6回目から拒否。境界: 15分、成功でもリセットしない、接続元ごと）、セッション（アクセス30分は自動更新・リフレッシュ7日で期限切れ）、
 * 戻り先（同じサイト内・外部へ誘導するもの）、ログアウト（トークンの無効化・別のタブ・別のブラウザ）。
 * 関連するユースケース: UC-14（登録したユーザーでのログイン）、すべてのユースケースの前提（未認証のアクセス）。
 */

import { expect, test, type Page } from '@playwright/test';
import {
  USER_B,
  accessToken,
  addUser,
  addUserWithTemporaryPassword,
  advanceMinutes,
  alignBrowserClock,
  newUserSession,
  openAs,
  prepareApp,
  logout,
  goToUserMenu,
} from './support/app.ts';
import { E2E_USER } from './support/e2e-user.ts';
import { changePasswordViaUi, loginViaUi, resetBackend } from './support/helpers.ts';
import { shot } from './support/viewpoint-scenarios.ts';

const FAILED_MESSAGE = 'ユーザーIDまたはパスワードが正しくありません。';
// ロック時の文言: 待ち時間は、設定の時間（既定は 15 分）から作る。解除できないときは、管理者に連絡する旨を添える（SC-01-3）
const LOCKED_MESSAGE =
  'ログインに失敗した回数が上限に達しました。15 分ほどしてから、やり直してください。解除できないときは、管理者に連絡してください。';
const EXPIRED_MESSAGE = 'セッションの有効期限が切れました。もう一度ログインしてください';
const FORGOT_MESSAGE = 'パスワードを忘れたときは、管理者に連絡してください';
const PURPOSE_MESSAGE =
  'ロボットとハウスの状態をデータで見える化し、早めの対応を支えるシステムです';

/** 接続元（X-Forwarded-For）を、テストごとに別にする（ログインの試行回数の制限が、ほかのテストに影響しないように）。 */
async function useClient(page: Page, address: string): Promise<void> {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': address });
}

async function submitLogin(page: Page, userId: string, password: string): Promise<void> {
  await page.getByLabel('ユーザーID').fill(userId);
  await page.getByLabel('パスワード').fill(password);
  await page.getByRole('button', { name: 'ログイン' }).click();
}

/** ページの読み込みごとに、`history.replaceState` で移った先（パス・クエリ）を記録する（ログイン後の遷移が、1 か所だけであることの確認）。 */
async function trackHistoryReplacements(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const record: string[] = [];
    Object.defineProperty(window, '__replacements', { value: record });
    const original = window.history.replaceState.bind(window.history);
    window.history.replaceState = (data: unknown, unused: string, url?: string | URL | null) => {
      record.push(String(url));
      original(data, unused, url);
    };
  });
}

async function historyReplacements(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { __replacements: string[] }).__replacements.slice(),
  );
}

test.beforeEach(async ({ request }) => {
  await resetBackend(request, 'NONE');
});

test.describe('基本フロー: ログインし、利用し、ログアウトする', () => {
  test('未認証でアクセスするとログイン画面へ誘導され、認証に成功するとダッシュボードが表示され、ログアウトで戻る', async ({
    page,
  }, testInfo) => {
    // 1. 未認証のアクセスは、ログイン画面へ誘導する
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\?next=%2F$/);
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await shot(page, testInfo, 'uc13-login');

    // 2. 認証に失敗したら、原因を特定できないメッセージを表示する
    await loginViaUi(page, 'Wrong-Passw0rd');
    await expect(page.getByRole('alert')).toHaveText(FAILED_MESSAGE);
    await shot(page, testInfo, 'uc13-failed');

    // 3. 認証に成功したら、ダッシュボードを表示する
    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    await expect(page.getByText(E2E_USER.userName)).toBeVisible();
    await shot(page, testInfo, 'uc13-logged-in');

    // 4. 再読み込みしても、ログインが保持される
    await page.reload();
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

    // 5. ログアウトすると、ログイン画面へ戻り、保護された画面へ直接アクセスできない
    await logout(page);
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await page.goto('/notifications');
    await expect(page).toHaveURL(/\/login\?next=%2Fnotifications$/);
  });

  test('パスワードの入力欄は、入力内容を表示しない。ログインの前後で、パスワードが URL に現れない。Enter キーでも送信できる', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByLabel('パスワード')).toHaveAttribute('type', 'password');

    await page.getByLabel('ユーザーID').fill(E2E_USER.userId);
    await page.getByLabel('パスワード').fill(E2E_USER.password);
    expect(page.url()).not.toContain(E2E_USER.password);
    await page.getByLabel('パスワード').press('Enter');

    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    expect(page.url()).not.toContain(E2E_USER.password);
  });

  test('ログイン画面を開くと、ユーザーIDの欄にフォーカスがある。パスワードは、既定で非表示で、表示切替で、表示・非表示を切り替えられる（SC-01-4）', async ({
    page,
  }) => {
    await page.goto('/login');

    await expect(page.getByLabel('ユーザーID')).toBeFocused();
    const password = page.getByLabel('パスワード');
    const toggle = page.getByRole('button', { name: '入力した文字を表示' });
    await expect(password).toHaveAttribute('type', 'password');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await password.fill(E2E_USER.password);

    await toggle.click();

    await expect(password).toHaveAttribute('type', 'text');
    await expect(password).toHaveValue(E2E_USER.password);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    // 切替は、送信しない（ログイン画面のまま。パスワードも URL に出ない）
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    expect(page.url()).not.toContain(E2E_USER.password);

    await toggle.click();

    await expect(password).toHaveAttribute('type', 'password');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    // 表示にしたあとでも、そのまま、ログインできる
    await toggle.click();
    await page.getByLabel('ユーザーID').fill(E2E_USER.userId);
    await page.getByRole('button', { name: 'ログイン' }).click();
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  });

  test('ログイン画面は、システムの目的を 1 行で示し、パスワードを忘れたときは管理者に連絡する旨を示す。連絡先の具体的な名前・メールアドレス・電話番号は、書かない（SC-01-2・SC-01-5）', async ({
    page,
  }) => {
    await page.goto('/login');

    await expect(page.getByText(PURPOSE_MESSAGE)).toBeVisible();
    await expect(page.getByText(FORGOT_MESSAGE)).toBeVisible();
    const text = (await page.locator('main').textContent()) ?? '';
    expect(text).not.toMatch(/@|\d{2,4}-\d{2,4}-\d{3,4}/);
  });

  test('PC 幅でも、システムの目的の説明文は、短い行を残さずに折り返し、ログインの枠は、画面の縦の中心にある', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/login');
    await expect(page.getByText(PURPOSE_MESSAGE)).toBeVisible();

    // 行ごとの幅（同じ縦位置の矩形をまとめる）。最も短い行が、最も長い行の 6 割以上
    const lineWidths = await page.getByText(PURPOSE_MESSAGE).evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const lines = new Map<number, { left: number; right: number }>();
      for (const rect of range.getClientRects()) {
        const top = Math.round(rect.top);
        const line = lines.get(top);
        lines.set(top, {
          left: Math.min(line?.left ?? rect.left, rect.left),
          right: Math.max(line?.right ?? rect.right, rect.right),
        });
      }
      return [...lines.values()].map((line) => line.right - line.left);
    });
    expect(lineWidths.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...lineWidths) / Math.max(...lineWidths)).toBeGreaterThanOrEqual(0.6);

    const form = await page.locator('.login-form').boundingBox();
    expect(form).not.toBeNull();
    const center = (form?.y ?? 0) + (form?.height ?? 0) / 2;
    expect(Math.abs(center - 400)).toBeLessThanOrEqual(2);
  });

  test('ログイン済みで、ログイン画面を開くと、ダッシュボードへ移る', async ({ page }) => {
    await page.goto('/');
    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

    await page.goto('/login');

    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('ログイン中のユーザー名を、ヘッダーに表示する', async ({ page }) => {
    await page.goto('/');
    await loginViaUi(page);

    await expect(page.getByTestId('user-name')).toHaveText(E2E_USER.userName);
  });

  test('スマートフォン幅（375px）でも、パスワードの表示切替のボタンは、画面の幅に収まり、指で押せる大きさ（44px 以上）である', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/login');

    const toggle = await page.getByRole('button', { name: '入力した文字を表示' }).boundingBox();
    const password = await page.getByLabel('パスワード').boundingBox();

    expect(toggle).not.toBeNull();
    expect(password).not.toBeNull();
    expect((toggle?.x ?? 0) + (toggle?.width ?? 0)).toBeLessThanOrEqual(375);
    expect(toggle?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(toggle?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(password?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test('スマートフォン幅（375px）でも、ログイン画面は、横にはみ出さず、入力欄とボタンが画面の幅に収まり、ログインできる', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/login');

    await shot(page, testInfo, 'uc13-login-narrow');
    const box = await page.getByLabel('ユーザーID').boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x ?? 0).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    const button = await page.getByRole('button', { name: 'ログイン' }).boundingBox();
    expect(button?.x ?? 0).toBeGreaterThanOrEqual(0);
    expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(375);
    await loginViaUi(page);

    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    await shot(page, testInfo, 'uc13-logged-in-narrow');
  });
});

test.describe('代替フロー: 認証に失敗した場合は、原因を特定できないエラーを表示する（認証情報の同値分割）', () => {
  const failures: readonly { name: string; userId: string; password: string }[] = [
    { name: 'パスワードが違う', userId: E2E_USER.userId, password: 'Wrong-Passw0rd' },
    { name: '存在しないユーザー', userId: 'nobody', password: E2E_USER.password },
    {
      name: 'ユーザーIDの大文字小文字が違う（区別する）',
      userId: 'E2E-USER',
      password: E2E_USER.password,
    },
    {
      name: 'パスワードの大文字小文字が違う（区別する）',
      userId: E2E_USER.userId,
      password: E2E_USER.password.toUpperCase(),
    },
    {
      name: 'ユーザーIDの前後に空白がある',
      userId: ` ${E2E_USER.userId} `,
      password: E2E_USER.password,
    },
    { name: 'ユーザーIDが空白のみ', userId: '   ', password: E2E_USER.password },
    {
      name: 'ユーザーIDに記号を含む（形式が不正）',
      userId: "e2e-user'--",
      password: E2E_USER.password,
    },
  ];

  for (const [index, item] of failures.entries()) {
    test(`${item.name}: ユーザーIDの存在を推測させない、同じメッセージを表示し、ログインしない`, async ({
      page,
    }) => {
      await useClient(page, `203.0.113.${String(10 + index)}`);
      await page.goto('/login');

      await submitLogin(page, item.userId, item.password);

      await expect(page.getByRole('alert')).toHaveText(FAILED_MESSAGE);
      await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
      await expect(page.getByRole('banner')).toHaveCount(0);
    });
  }

  test('ユーザーID・パスワードが未入力なら、項目ごとのエラーを表示し、送信しない', async ({
    page,
  }) => {
    await page.goto('/login');

    await page.getByRole('button', { name: 'ログイン' }).click();

    await expect(page.getByText('ユーザーIDを入力してください。')).toBeVisible();
    await expect(page.getByText('パスワードを入力してください。')).toBeVisible();
    await expect(page.getByLabel('ユーザーID')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toHaveCount(0);
    // 片方だけ入力すると、もう片方のエラーだけが残る
    await page.getByLabel('ユーザーID').fill(E2E_USER.userId);
    await page.getByRole('button', { name: 'ログイン' }).click();
    await expect(page.getByText('ユーザーIDを入力してください。')).toHaveCount(0);
    await expect(page.getByText('パスワードを入力してください。')).toBeVisible();
  });

  test('失敗した後に、正しい認証情報でログインできる（エラー表示は消える）', async ({ page }) => {
    await useClient(page, '203.0.113.30');
    await page.goto('/login');
    await submitLogin(page, E2E_USER.userId, 'Wrong-Passw0rd');
    await expect(page.getByRole('alert')).toBeVisible();

    await submitLogin(page, E2E_USER.userId, E2E_USER.password);

    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  });
});

test.describe('代替フロー: 試行回数が制限（失敗5回 / 15分 / 接続元）を超えた場合は、ログインを受け付けない', () => {
  async function failTimes(page: Page, times: number): Promise<void> {
    for (let index = 0; index < times; index += 1) {
      await submitLogin(page, E2E_USER.userId, 'Wrong-Passw0rd');
      await expect(page.getByRole('alert')).toHaveText(FAILED_MESSAGE);
    }
  }

  test('失敗が5回までは、通常のエラー。6回目は、正しい認証情報でも、受け付けず、その旨を表示する', async ({
    page,
  }, testInfo) => {
    await useClient(page, '203.0.113.40');
    await page.goto('/login');
    await failTimes(page, 5);

    await submitLogin(page, E2E_USER.userId, E2E_USER.password);

    await expect(page.getByRole('alert')).toHaveText(LOCKED_MESSAGE);
    await expect(page.getByRole('banner')).toHaveCount(0);
    await shot(page, testInfo, 'uc13-locked');
  });

  test('失敗が4回なら、制限に達しない（境界）。正しいパスワードで、ログインできる', async ({
    page,
  }) => {
    await useClient(page, '203.0.113.41');
    await page.goto('/login');
    await failTimes(page, 4);

    await submitLogin(page, E2E_USER.userId, E2E_USER.password);

    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  });

  test('制限は、15分で解ける（14分後は、まだ拒否。15分後は、受け付ける）', async ({
    page,
    request,
  }) => {
    await prepareApp(request, { equipment: false });
    await useClient(page, '203.0.113.42');
    await page.goto('/login');
    await failTimes(page, 5);
    await advanceMinutes(request, 14);
    await submitLogin(page, E2E_USER.userId, E2E_USER.password);
    await expect(page.getByRole('alert')).toHaveText(LOCKED_MESSAGE);

    await advanceMinutes(request, 1);
    await submitLogin(page, E2E_USER.userId, E2E_USER.password);

    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  });

  test('成功しても、失敗の回数はリセットされない（4回失敗 → 成功 → ログアウト → 1回失敗で、制限される）', async ({
    page,
  }) => {
    await useClient(page, '203.0.113.43');
    await page.goto('/login');
    await failTimes(page, 4);
    await submitLogin(page, E2E_USER.userId, E2E_USER.password);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    await logout(page);
    await failTimes(page, 1);

    await submitLogin(page, E2E_USER.userId, E2E_USER.password);

    await expect(page.getByRole('alert')).toHaveText(LOCKED_MESSAGE);
    await expect(page.getByRole('banner')).toHaveCount(0);
  });

  test('制限は、接続元ごと（ある接続元が制限されても、別の接続元は、ログインできる）', async ({
    page,
    browser,
  }, testInfo) => {
    await useClient(page, '203.0.113.44');
    await page.goto('/login');
    await failTimes(page, 5);
    await submitLogin(page, E2E_USER.userId, E2E_USER.password);
    await expect(page.getByRole('alert')).toHaveText(LOCKED_MESSAGE);

    const other = await newUserSession(browser, testInfo, 'other-client');
    await useClient(other.page, '203.0.113.45');
    await other.page.goto('/login');
    await submitLogin(other.page, E2E_USER.userId, E2E_USER.password);

    await expect(other.page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    await other.context.close();
  });
});

test.describe('代替フロー: 未認証でアクセスした場合は、ログイン画面へ誘導する（戻り先）', () => {
  test('保護された画面（クエリつき）へのアクセスは、ログイン画面へ誘導され、ログイン後に、元の画面（クエリを含む）へ戻る', async ({
    page,
  }) => {
    await page.goto('/notifications?kind=INGESTION_FAILURE&readState=UNREAD');
    await expect(page).toHaveURL(
      /\/login\?next=%2Fnotifications%3Fkind%3DINGESTION_FAILURE%26readState%3DUNREAD$/,
    );

    await loginViaUi(page);

    await expect(page).toHaveURL(/\/notifications\?kind=INGESTION_FAILURE&readState=UNREAD$/);
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
  });

  test('保護された画面（クエリなし）へのアクセスは、ログイン後に、その画面へ戻り、ダッシュボードを経由しない', async ({
    page,
  }) => {
    await trackHistoryReplacements(page);
    await page.goto('/notifications');
    await expect(page).toHaveURL(/\/login\?next=%2Fnotifications$/);

    await loginViaUi(page);

    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/notifications');
    // ログイン画面からの移動は、戻り先への 1 回だけ（誘導のときの 1 回は、ログインの前）
    expect(await historyReplacements(page)).toEqual([
      '/login?next=%2Fnotifications',
      '/notifications',
    ]);
  });

  /** ブラウザの解釈で、別のオリジンや、ログイン画面になりうる値。バックスラッシュは、1 文字。 */
  const backslash = String.fromCharCode(92);
  const unsafe: readonly { name: string; next: string }[] = [
    { name: '別のサイト（https://…）', next: 'https://evil.example/phish' },
    { name: 'プロトコル相対（//…）', next: '//evil.example/phish' },
    { name: 'スキームなしの相対パス', next: 'evil' },
    { name: '空', next: '' },
    { name: 'バックスラッシュ（/ + バックスラッシュ + …）', next: `/${backslash}evil.example` },
    {
      name: 'バックスラッシュ 2 つ',
      next: `/${backslash}${backslash}evil.example`,
    },
    { name: 'タブを挟んだプロトコル相対（/ + タブ + /…）', next: '/\t/evil.example' },
    { name: 'ログイン画面（/login）', next: '/login' },
    { name: 'ログイン画面（クエリつき）', next: '/login?next=%2Fnotifications' },
  ];

  for (const item of unsafe) {
    test(`戻り先が${item.name}の場合は、外部へ誘導せず、ダッシュボードへ移る`, async ({
      page,
      baseURL,
    }) => {
      await trackHistoryReplacements(page);
      await page.goto(`/login?next=${encodeURIComponent(item.next)}`);

      await loginViaUi(page);

      await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
      // 同じサイトにとどまっていること。サイトの origin は、設定（dev-ports.ts）から決まる baseURL を使う
      expect(new URL(page.url()).origin).toBe(baseURL);
      expect(new URL(page.url()).pathname).toBe('/');
      // ログイン済みなのに、エラーを表示しない
      await expect(page.getByRole('alert')).toHaveCount(0);
      // ログイン後の移動は、ダッシュボードへの 1 回だけ（別のオリジンになりうる値で、移ろうとしない）
      expect(await historyReplacements(page)).toEqual(['/']);
    });
  }

  test('ログイン済みでログイン画面を開くと、ダッシュボードへ、1 回だけ移る（戻り先があれば、そこへ）', async ({
    page,
  }) => {
    await page.goto('/login');
    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

    // 戻り先がなければ、ダッシュボードへ
    await trackHistoryReplacements(page);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    expect(await historyReplacements(page)).toEqual(['/']);
    await expect(page.getByRole('alert')).toHaveCount(0);

    // 戻り先があれば、そこへ
    await page.goto('/login?next=%2Fnotifications');
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/notifications');
    expect(await historyReplacements(page)).toEqual(['/notifications']);

    // 戻り先が安全でなければ、ダッシュボードへ（エラーを表示しない）
    await page.goto(`/login?next=${encodeURIComponent(`/${backslash}evil.example`)}`);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    expect(await historyReplacements(page)).toEqual(['/']);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('すべての保護された画面は、未認証だと、ログイン画面へ誘導する', async ({ page }) => {
    for (const path of [
      '/',
      '/notifications',
      '/data-entry',
      '/data-entry/list',
      '/data-entry/history',
      '/observations',
      '/settings/equipment',
      '/settings/ingestion',
      '/settings/ingestion/logs',
      '/settings/ingestion/federation',
      '/settings/status-codes',
      '/settings/users',
      '/satisfaction',
      '/viewpoints/safety',
      '/viewpoints/safety/criteria',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
      await expect(page).toHaveURL(/\/login\?next=/);
    }
  });
});

test.describe('代替フロー: セッションの有効期限が切れた場合は、再度ログインを求める', () => {
  test('アクセストークン（30分）の期限が切れても、リフレッシュトークン（7日）で、自動で更新され、ログインし直さずに使い続けられる', async ({
    page,
    request,
  }) => {
    await prepareApp(request, { equipment: false });
    await alignBrowserClock(page);
    await openAs(page, '/');
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

    await advanceMinutes(request, 31);
    await page.getByRole('link', { name: /^未読の通知/ }).click();

    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
    await expect(page.getByTestId('notifications-empty')).toBeVisible();
  });

  test('リフレッシュトークン（7日）の期限が切れたら、ログイン画面へ戻り、ログイン後に、元の画面へ戻る', async ({
    page,
    request,
  }) => {
    await prepareApp(request, { equipment: false });
    await alignBrowserClock(page);
    await openAs(page, '/');
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

    await advanceMinutes(request, 7 * 24 * 60 + 1);
    await page.getByRole('link', { name: /^未読の通知/ }).click();

    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    // 期限切れで戻されたときは、戻り先（next）に加えて、理由（reason=expired）が付き、その旨を示す（SC-01-1）
    await expect(page).toHaveURL(/\/login\?next=%2Fnotifications&reason=expired$/);
    await expect(page.getByText(EXPIRED_MESSAGE)).toBeVisible();
    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
    // ログインしたあとは、理由の印は残らない
    expect(new URL(page.url()).search).toBe('');
  });

  test('期限切れで戻されたあと、ログイン画面を再読み込みしても、理由を示し続ける。ログイン後にログアウトしたときは、示さない（SC-01-1）', async ({
    page,
    request,
  }) => {
    await prepareApp(request, { equipment: false });
    await alignBrowserClock(page);
    await openAs(page, '/');
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    await advanceMinutes(request, 7 * 24 * 60 + 1);
    await page.getByRole('link', { name: /^未読の通知/ }).click();
    await expect(page.getByText(EXPIRED_MESSAGE)).toBeVisible();

    await page.reload();

    await expect(page.getByText(EXPIRED_MESSAGE)).toBeVisible();
    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();
    await logout(page);
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await expect(page.getByText(EXPIRED_MESSAGE)).toHaveCount(0);
    expect(page.url()).not.toContain('reason=');
  });

  test('最初の訪問（未認証で、保護された画面・ログイン画面を開く）と、ログアウトのあとは、期限切れの理由を示さない。許可しない理由の印は、無視する（SC-01-1）', async ({
    page,
  }) => {
    await page.goto('/notifications');
    await expect(page).toHaveURL(/\/login\?next=%2Fnotifications$/);
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await expect(page.getByText(EXPIRED_MESSAGE)).toHaveCount(0);

    await page.goto('/login?reason=unknown');
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await expect(page.getByText(EXPIRED_MESSAGE)).toHaveCount(0);

    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    await logout(page);
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await expect(page.getByText(EXPIRED_MESSAGE)).toHaveCount(0);
  });
});

test.describe('ログアウト: セッションを破棄する', () => {
  test('ログアウトすると、アクセストークンが無効になる（古いトークンで、API を呼べない）。この端末のセッションも消える', async ({
    page,
    request,
  }) => {
    await page.goto('/');
    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
    const token = await page.evaluate(() => {
      const raw = window.sessionStorage.getItem('smart-farm.session');
      return (JSON.parse(raw ?? '{}') as { accessToken?: string }).accessToken ?? '';
    });
    expect(token).not.toBe('');
    const before = await request.get('/api/v1/equipment', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(before.status()).toBe(200);

    await logout(page);

    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    const after = await request.get('/api/v1/equipment', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(after.status()).toBe(401);
    expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);
  });

  test('ログアウトした後に、ブラウザの「戻る」で、保護された画面へ戻ろうとしても、ログイン画面へ誘導する', async ({
    page,
  }) => {
    await page.goto('/');
    await loginViaUi(page);
    await page.getByRole('link', { name: /^未読の通知/ }).click();
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toBeVisible();

    await logout(page);
    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await page.goBack();

    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await expect(page.getByRole('heading', { name: '通知', level: 1 })).toHaveCount(0);
    await expect(page.getByRole('banner')).toHaveCount(0);
  });

  test('セッションは、タブごと（別のタブでは、ログインが必要）。別のタブを開いても、元のタブのセッションは保たれる', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await loginViaUi(page);
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

    const tab = await context.newPage();
    await tab.goto('/');

    await expect(tab.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  });

  test('複数の利用者（A・B）が、別のブラウザで、それぞれログインでき、Aがログアウトしても、Bのセッションは続く', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    await addUser(request, USER_B);
    await page.goto('/');
    await loginViaUi(page);
    const b = await newUserSession(browser, testInfo, 'user-b');
    await b.page.goto('/');
    await loginViaUi(b.page, USER_B.password, USER_B.userId);
    await expect(page.getByTestId('user-name')).toHaveText(E2E_USER.userName);
    await expect(b.page.getByTestId('user-name')).toHaveText(USER_B.userName);

    await logout(page);

    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
    await b.page.reload();
    await expect(b.page.getByTestId('user-name')).toHaveText(USER_B.userName);
    await b.context.close();
  });
});

test.describe('管理者が決めたパスワードは、一時のもの。本人が最初のログインで変更する（D-45。FR-9.4・FR-9.7）', () => {
  const TEMPORARY = USER_B.password;
  const OWN = 'Own-Passw0rd-1';
  const heading = (page: Page) => page.getByRole('heading', { name: 'パスワードの変更', level: 1 });

  /** 管理者が登録した直後（一時のパスワード）の、利用者 B で、ログイン画面からログインする。 */
  async function loginAsNewUser(page: Page, password: string = TEMPORARY): Promise<void> {
    await page.goto('/login');
    await loginViaUi(page, password, USER_B.userId);
  }

  test('最初のログインで、パスワードの変更の画面だけを表示する。ほかの画面を直接開いても、同じ。変更すると、使える。管理者が決めたパスワードは、使えなくなる', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await addUserWithTemporaryPassword(request, USER_B);

    await loginAsNewUser(page);
    await expect(heading(page)).toBeVisible();
    await expect(page.getByTestId('password-change-required')).toContainText(
      '管理者が決めたパスワードは、一時のものです',
    );
    // メニュー・ヘッダーは、出さない。ほかの画面を、URL で開いても、変更の画面のまま
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'メニュー' })).toHaveCount(0);
    await page.goto('/data-entry');
    await expect(heading(page)).toBeVisible();
    await shot(page, testInfo, 'uc13-password-change-forced');

    await changePasswordViaUi(page, TEMPORARY, OWN);

    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'データ入力', level: 1 })).toBeVisible();
    // ログアウトして、管理者が決めたパスワードでは、ログインできない。本人が決めたパスワードで、変更を求められずに、ログインできる
    await logout(page);
    await loginAsNewUser(page, TEMPORARY);
    await expect(page.getByRole('alert')).toHaveText(FAILED_MESSAGE);
    await loginAsNewUser(page, OWN);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(heading(page)).toHaveCount(0);
  });

  test('パスワードの変更の画面の 3 つの欄（現在・新しい・確認）に、表示切替がある。既定は非表示で、欄ごとに切り替わる（SC-01-4）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await addUserWithTemporaryPassword(request, USER_B);
    await loginAsNewUser(page);
    await expect(heading(page)).toBeVisible();
    const current = page.getByLabel('現在のパスワード');
    const next = page.getByLabel('新しいパスワード', { exact: true });
    const confirm = page.getByLabel('新しいパスワード（確認）');
    const toggles = page.getByRole('button', { name: '入力した文字を表示' });
    await expect(toggles).toHaveCount(3);
    for (const field of [current, next, confirm]) {
      await expect(field).toHaveAttribute('type', 'password');
    }

    await toggles.nth(1).click();

    await expect(current).toHaveAttribute('type', 'password');
    await expect(next).toHaveAttribute('type', 'text');
    await expect(confirm).toHaveAttribute('type', 'password');
    // 表示にしたままでも、変更できる
    await changePasswordViaUi(page, TEMPORARY, OWN);
    await expect(page.getByRole('banner')).toBeVisible();
  });

  test('変更が必要な間は、サーバーも、パスワードの変更・ログアウト以外の API を拒否する（403。PASSWORD_CHANGE_REQUIRED）。変更すると、使える', async ({
    request,
  }) => {
    await prepareApp(request);
    await addUserWithTemporaryPassword(request, USER_B);
    const token = await accessToken(request, USER_B);

    const blocked = await request.get('/api/v1/equipment', {
      headers: { authorization: `Bearer ${token}` },
    });
    const changed = await request.post('/api/v1/auth/password', {
      data: { currentPassword: TEMPORARY, newPassword: OWN },
      headers: { authorization: `Bearer ${token}` },
    });
    const newToken = ((await changed.json()) as { accessToken: string }).accessToken;
    const allowed = await request.get('/api/v1/equipment', {
      headers: { authorization: `Bearer ${newToken}` },
    });

    expect(blocked.status()).toBe(403);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe(
      'PASSWORD_CHANGE_REQUIRED',
    );
    expect(changed.status()).toBe(200);
    expect(allowed.status()).toBe(200);
  });

  test('入力の誤りは、項目ごとに示す（現在のパスワードが違う・条件を満たさない・確認が違う・現在と同じ）。変更は、されない', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await addUserWithTemporaryPassword(request, USER_B);
    await loginAsNewUser(page);
    await expect(heading(page)).toBeVisible();

    await changePasswordViaUi(page, 'Wrong-Passw0rd-1', OWN);
    await expect(page.locator('[data-field="currentPassword"] .field-error')).toHaveText(
      '現在のパスワードが正しくありません。',
    );

    await changePasswordViaUi(page, TEMPORARY, 'short');
    await expect(page.locator('[data-field="newPassword"] .field-error')).toContainText(
      'パスワードは8文字以上',
    );

    await page.getByLabel('現在のパスワード').fill(TEMPORARY);
    await page.getByLabel('新しいパスワード', { exact: true }).fill(OWN);
    await page.getByLabel('新しいパスワード（確認）').fill('Other-Passw0rd-1');
    await page.getByRole('button', { name: 'パスワードを変更する' }).click();
    await expect(page.locator('[data-field="confirmPassword"] .field-error')).toHaveText(
      '新しいパスワード（確認）が一致しません。',
    );

    await changePasswordViaUi(page, TEMPORARY, TEMPORARY);
    await expect(page.locator('[data-field="newPassword"] .field-error')).toHaveText(
      '新しいパスワードは、現在のパスワードと違うものにしてください。',
    );
    // 変更されていない: 管理者が決めたパスワードで、ログインできる
    await expect(heading(page)).toBeVisible();
  });

  test('変更が必要な画面から、ログアウトできる（変更せずに、ログイン画面へ戻る）', async ({
    page,
    request,
  }) => {
    await prepareApp(request);
    await addUserWithTemporaryPassword(request, USER_B);
    await loginAsNewUser(page);

    await page.getByRole('button', { name: 'ログアウト' }).click();

    await expect(page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible();
  });

  test('スマートフォン幅（375px）でも、変更の画面は、横にはみ出さず、入力欄とボタンが画面の幅に収まる', async ({
    page,
    request,
  }, testInfo) => {
    await prepareApp(request);
    await addUserWithTemporaryPassword(request, USER_B);
    await page.setViewportSize({ width: 375, height: 667 });

    await loginAsNewUser(page);

    await expect(heading(page)).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const box = await page.getByRole('button', { name: 'パスワードを変更する' }).boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    await shot(page, testInfo, 'uc13-password-change-375');
  });

  test('変更が必要でない利用者も、ヘッダーの「パスワードの変更」から、自分のパスワードを変えられる。変更すると、ほかの端末のセッションは、失効する', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    await prepareApp(request);
    await addUser(request, USER_B);
    await alignBrowserClock(page);
    await openAs(page, '/', USER_B);
    const otherDevice = await newUserSession(browser, testInfo, 'other-device');
    await openAs(otherDevice.page, '/', USER_B);

    await goToUserMenu(page, 'パスワードの変更');
    await expect(page.getByRole('dialog', { name: 'パスワードの変更' })).toBeVisible();
    // 強制の案内は、出さない
    await expect(page.getByTestId('password-change-required')).toHaveCount(0);
    await changePasswordViaUi(page, TEMPORARY, OWN);

    // この端末は、新しいセッションで、結果を示す（画面は、ダッシュボードのまま）
    await expect(page.getByTestId('password-change-done')).toHaveText('パスワードを変更しました。');
    await expect(page.getByRole('heading', { name: 'ダッシュボード', level: 1 })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('password-change-result')).toHaveCount(0);
    // ほかの端末は、次の操作（または、約 10 秒の更新）で、ログイン画面へ戻る
    await otherDevice.page.getByRole('link', { name: /^未読の通知/ }).click();
    await expect(otherDevice.page.getByRole('heading', { name: 'ログイン', level: 2 })).toBeVisible(
      {
        timeout: 20_000,
      },
    );
    await otherDevice.context.close();
  });
});
