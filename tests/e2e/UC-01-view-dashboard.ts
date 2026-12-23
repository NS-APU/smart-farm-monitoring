/**
 * UC-01 観点別の状態をダッシュボードで確認する（SC-02。FR-5.1〜5.4、FR-6.1〜6.3、6.6、6.7 / NFR-3.3、NFR-3.4）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者がダッシュボードを開く
 *               2. システムが、評価観点ごとの状態とメトリクスの状態を表示する
 *               3. 農作業者が、対象のハウス・ロボット・センサーを選んで状態を確認する
 *   代替フロー  データがまだ取り込まれていない・古い場合は、その旨を表示する
 *
 * 値の同値分割: ステータス（正常・注意・異常・不明）、評価の種類（現在・期間の評価）、期間（直近 24 時間・7・30・60・90日）、
 * 設備の種別（ハウス・ロボット・センサー）、データの状態（なし・古い・新しい・欠損・不正・遅延）、境界値（古いの基準 45分）。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  HOUSE_ID,
  alignBrowserClock,
  apiOk,
  setEquipmentAutoIngest,
  setEquipmentInterval,
} from './support/app.ts';
import { assignPlaceholderPaths } from './support/http-files.ts';
import { gotoAuthenticated, loginViaUi } from './support/helpers.ts';
import {
  dashboardCard as card,
  expectEquipmentFieldIntact,
  expectNoHorizontalScroll,
  openDashboard,
  dashboardCurrent,
  dashboardPeriod,
} from './support/pages.ts';
import {
  MIXED_EXPECTED,
  NOW,
  ROBOT,
  SENSOR,
  VIEWPOINT_ORDER,
  daysAgo,
  environmentData,
  harvestAccuracyData,
  hoursAgo,
  merge,
  mixedScenario,
  prepare,
  runEvaluation,
  seed,
  setClock,
  shot,
} from './support/viewpoint-scenarios.ts';

/** 「データの情報」の帯（既定は閉）を開く。すでに開いていれば、何もしない。 */
async function openDataInfoBand(page: Page): Promise<void> {
  const band = page.getByTestId('band-data-info');
  if ((await band.getAttribute('open')) === null) {
    await band.locator('summary').first().click();
  }
  await expect(band).toHaveAttribute('open', '');
}

/** 状態ごとの観点の数（「期間の評価」の内訳の表の、件数の列）。 */
async function summaryCount(page: Page, status: string): Promise<number> {
  return Number(await page.getByTestId(`breakdown-${status}`).locator('td').first().textContent());
}

test.describe('基本フロー: ダッシュボードを開き、観点ごとの状態とメトリクスを確認する', () => {
  test('4つのステータスが混在するとき、10観点が表示順に並び、観点ごとのステータス・件数・不明の理由・対象期間が表示される。診断メッセージ・推奨アクションは、カードに出さない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());

    await openDashboard(page);

    // 10観点のカードが、表示順（evaluation.md 1章）に並ぶ
    await expect(page.locator('.viewpoint-card')).toHaveCount(10);
    await expect(page.locator('.viewpoint-card h3')).toHaveText(
      VIEWPOINT_ORDER.map(([, name]) => name),
    );
    // 観点ごとのステータス
    for (const [viewpointId] of VIEWPOINT_ORDER) {
      await expect(dashboardPeriod(page, viewpointId).locator('.status-badge')).toContainText(
        MIXED_EXPECTED[viewpointId],
      );
    }
    // ステータスごとの件数（正常2・注意2・異常3・不明3）
    expect(await summaryCount(page, 'NORMAL')).toBe(2);
    expect(await summaryCount(page, 'CAUTION')).toBe(2);
    expect(await summaryCount(page, 'ERROR')).toBe(3);
    expect(await summaryCount(page, 'UNKNOWN')).toBe(3);
    // 診断メッセージ・推奨アクションは、カードに出さない（異常・注意のカードでも。推奨アクションは帯、診断メッセージは観点の詳細で読む）。不明は理由の 1 行だけ。
    const accuracy = dashboardPeriod(page, 'harvestAccuracy');
    await expect(accuracy.locator('.diagnostic')).toHaveCount(0);
    await expect(accuracy.locator('.action')).toHaveCount(0);
    const environment = dashboardPeriod(page, 'environmentalAdaptability');
    await expect(environment.locator('.diagnostic')).toHaveCount(0);
    await expect(environment.locator('.action')).toHaveCount(0);
    await expect(environment).not.toContainText('推奨アクション');
    await expect(environment).not.toContainText('対応の結果を記録する');
    const operability = dashboardPeriod(page, 'operability');
    await expect(operability.locator('.diagnostic')).toContainText(
      'データ不足のため評価できません',
    );
    await expect(operability.locator('.action')).toHaveCount(0);
    // 判定の対象期間は、「期間の評価」の見出しに示し（満足度は、既定の期間が 30 日で違うため、その旨も）、カードごとには示さない
    await expect(page.getByTestId('band-period').getByRole('heading', { level: 2 })).toHaveText(
      '期間の評価（直近30日）',
    );
    await expect(page.locator('.viewpoint-card .evaluated-period')).toHaveCount(0);
    await expect(page.getByTestId('evaluated-period-common')).toHaveCount(0);
    // 詳細へのリンクは、題名の 1 つだけ
    await expect(card(page, 'harvestAccuracy').locator('h3').getByRole('link')).toHaveCount(1);
    // 対象のハウスと、最終の評価日時
    await expect(page.getByLabel(/^対象(?!の)/)).toHaveValue(HOUSE_ID);
    await expect(page.getByTestId('dashboard-meta')).toContainText('最終の評価: 2026/10/09 12:00');
    await shot(page, testInfo, 'dashboard-mixed');
  });

  test('ロボットが複数台のとき、ハウスの結果は、最も悪いロボットの結果になる（正常なロボットがあっても、悪いロボットを見逃さない）。診断メッセージ（観点の詳細）に、どのロボットかが示される（D-19）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'ROBOT-02',
      equipmentType: 'ROBOT',
      name: '収穫ロボット2',
      facilityId: HOUSE_ID,
      externalId: 'ROBOT-SAMPLE-02',
    });
    // ロボット 2 は、復旧に時間がかかった（MTTR 10 時間。異常）。ロボット 1 は、MTTR 1.5 時間（正常）
    const manualAt = hoursAgo(1);
    await seed(request, {
      observations: [
        ...[ROBOT, 'ROBOT-02'].flatMap((equipmentId) => [
          {
            equipmentId,
            itemKey: 'failureCount',
            observedAt: manualAt,
            value: 1,
            source: 'MANUAL' as const,
          },
          {
            equipmentId,
            itemKey: 'recoveryMinutes',
            observedAt: manualAt,
            value: equipmentId === 'ROBOT-02' ? 600 : 90,
            source: 'MANUAL' as const,
          },
        ]),
      ],
    });

    await openDashboard(page);

    const maintainability = dashboardPeriod(page, 'maintainability');
    await expect(maintainability.locator('.status-badge')).toContainText('異常');
    // 診断メッセージは、カードに出さず、観点の詳細（ドロワー）で読む
    await expect(maintainability.locator('.diagnostic')).toHaveCount(0);
    await maintainability.locator('h3').getByRole('link').click();
    const diagnosis = page
      .getByRole('dialog', { name: 'メンテナンス性の詳細' })
      .getByTestId('diagnosis');
    await expect(diagnosis).toContainText('（収穫ロボット2）メンテナンス性: 異常');
    await expect(diagnosis).toContainText('MTTR');
  });

  test('主要メトリクスの値と、メトリクスごとの判定（アイコン・文字・色）が表示される。ステータスコードは名称で表示する', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());

    await openDashboard(page);

    // 収穫精度（正常）: 可販果率 98.7%、認識精度 98.7%
    const accuracy = dashboardPeriod(page, 'harvestAccuracy');
    await expect(accuracy.locator('dd.metric-normal').first()).toContainText('98.7%');
    await expect(accuracy.locator('dt', { hasText: '可販果率' })).toBeVisible();
    await expect(accuracy.locator('dt', { hasText: '認識精度' })).toBeVisible();
    // 収穫速度（注意）: 平均処理時間 64.8秒/果実（注意）、走行停止率 2.0%（正常）。ステータスは、「現在」のカードだけに、名称（収穫中）で出す
    const speed = dashboardPeriod(page, 'harvestSpeed');
    await expect(speed.locator('dd.metric-caution')).toContainText('64.8秒/果実');
    await expect(speed.locator('dd.metric-normal').filter({ hasText: '2.0%' })).toBeVisible();
    await expect(speed.locator('dd', { hasText: '収穫中' })).toHaveCount(0);
    await expect(
      dashboardCurrent(page, 'harvestSpeed').locator('dd', { hasText: '収穫中' }),
    ).toHaveClass(/metric-normal/);
    // 環境適応性（異常）: 温度 40.0℃（異常）、湿度・照度・CO2 は正常
    const environment = dashboardPeriod(page, 'environmentalAdaptability');
    await expect(environment.locator('dd.metric-error')).toContainText('40.0℃');
    await expect(environment.locator('dd.metric-normal')).toHaveCount(3);
    await expect(environment.locator('dd', { hasText: '30000lx' })).toHaveClass(/metric-normal/);
    // 不明の観点: メトリクスは「—」
    await expect(dashboardPeriod(page, 'operability').locator('dd').first()).toHaveText('—');
    await shot(page, testInfo, 'dashboard-metrics');
  });

  test('各メトリクスは、枠線＋淡い中立の背景のミニカード。広い幅では 2 列の格子で、上段に指標名（左）とヘルプヒント（右上）、下段に判定の印・値・単位。ステータス（名前）・単位のない値・「—」でも崩れない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 1280, height: 900 });
    await openDashboard(page);

    // 収穫速度（期間の評価）: 平均処理時間・走行停止率の 2 つ（ステータスは、「現在」だけ）
    await expect(
      dashboardPeriod(page, 'harvestSpeed').locator('dl.metrics > .metric-card'),
    ).toHaveCount(2);
    // 収穫速度（現在）: 平均処理時間・走行停止率・ステータス（名前）の 3 つ → 2 列の格子（2 + 1）
    for (const scope of [dashboardCurrent(page, 'harvestSpeed')]) {
      const minis = scope.locator('dl.metrics > .metric-card');
      await expect(minis).toHaveCount(3);
      const boxes = await minis.evaluateAll((nodes) =>
        nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {
            left: rect.left,
            top: Math.round(rect.top),
            width: rect.width,
            border: style.borderTopWidth,
            background: style.backgroundColor,
          };
        }),
      );
      // 2 列: 1 行目に 2 枚（同じ高さ）、2 行目に 1 枚。幅は同じ
      expect(boxes[0]?.top).toBe(boxes[1]?.top);
      expect(boxes[2]?.top ?? 0).toBeGreaterThan(boxes[0]?.top ?? 0);
      expect(boxes[2]?.left).toBe(boxes[0]?.left);
      expect(Math.abs((boxes[0]?.width ?? 0) - (boxes[1]?.width ?? 1))).toBeLessThan(2);
      for (const box of boxes) {
        expect(box.border).toBe('1px');
        expect(box.background).not.toBe('rgba(0, 0, 0, 0)');
      }
      // 上段: 指標名は左、ヘルプヒントは右上（ミニカードの右端に寄り、上端に近い）。下段（判定の印・値）は、その下
      const first = minis.first();
      const miniBox = await first.boundingBox();
      const nameBox = await first.locator('.metric-card-name').boundingBox();
      const hintBox = await first.getByTestId('help-hint').boundingBox();
      const valueBox = await first.locator('dd').boundingBox();
      expect(nameBox?.x ?? 0).toBeLessThan((miniBox?.x ?? 0) + 24);
      expect(
        (miniBox?.x ?? 0) + (miniBox?.width ?? 0) - ((hintBox?.x ?? 0) + (hintBox?.width ?? 0)),
      ).toBeLessThan(16);
      expect((hintBox?.y ?? 0) - (miniBox?.y ?? 0)).toBeLessThan(16);
      expect(hintBox?.x ?? 0).toBeGreaterThan((nameBox?.x ?? 0) + (nameBox?.width ?? 0) - 1);
      expect(valueBox?.y ?? 0).toBeGreaterThanOrEqual(
        (nameBox?.y ?? 0) + (nameBox?.height ?? 0) - 1,
      );
      // 下段（判定の印と値）は、ミニカードの左右中央に寄る
      const readingCenter = await first.locator('dd').evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const rect = range.getBoundingClientRect();
        return rect.left + rect.width / 2;
      });
      expect(
        Math.abs(readingCenter - ((miniBox?.x ?? 0) + (miniBox?.width ?? 0) / 2)),
      ).toBeLessThan(3);
      // 下段: 判定の印（アイコン）→ 値 → 単位
      await expect(first.locator('dd .metric-mark svg')).toBeVisible();
      await expect(first.locator('dd .metric-number')).toBeVisible();
      await expect(first.locator('dd .metric-unit')).toBeVisible();
    }
    // ステータス（名前）のミニカードも、同じ形（印と名前）。判定の印と値の色は状態の色のまま（枠・背景は中立）
    const status = dashboardCurrent(page, 'harvestSpeed').locator('.metric-card', {
      hasText: '収穫中',
    });
    await expect(status.locator('dd .metric-mark svg')).toBeVisible();
    await expect(status.locator('dd')).toHaveClass(/metric-normal/);
    // 不明の観点の「—」・判定の印のない値も、ミニカードのまま（印はない）
    const empty = dashboardPeriod(page, 'operability').locator('.metric-card').first();
    await expect(empty.locator('dd')).toHaveText('—');
    await expect(empty.locator('.metric-mark')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-metric-cards');
  });

  test('狭い幅（375px）では、ミニカードは 1 列で、ヘルプヒントは右上に残る。ページの幅に収まり、横スクロールが出ない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 375, height: 800 });
    await openDashboard(page);

    for (const scope of [dashboardCurrent(page, 'harvestSpeed')]) {
      const minis = scope.locator('dl.metrics > .metric-card');
      const boxes = await minis.evaluateAll((nodes) =>
        nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: Math.round(rect.top) };
        }),
      );
      expect(boxes).toHaveLength(3);
      expect(new Set(boxes.map((box) => box.top)).size).toBe(3);
      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(375);
      }
      const first = minis.first();
      const miniBox = await first.boundingBox();
      const hintBox = await first.getByTestId('help-hint').boundingBox();
      expect(
        (miniBox?.x ?? 0) + (miniBox?.width ?? 0) - ((hintBox?.x ?? 0) + (hintBox?.width ?? 0)),
      ).toBeLessThan(24);
      expect((hintBox?.y ?? 0) - (miniBox?.y ?? 0)).toBeLessThan(16);
    }
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-metric-cards-375');
  });

  test('観点のカード（「期間の評価」・「現在」）を選ぶと、観点の詳細が、右からのドロワーに開く（選んだ期間を引き継ぐ）。満足度は、満足度の詳細が開く（詳しい確認は、scenario-viewpoint-drawer.ts）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page, '?periodDays=30');

    await card(page, 'environmentalAdaptability').locator('h3').getByRole('link').click();
    await expect(page).toHaveURL(/\/\?viewpoint=environmentalAdaptability&periodDays=30$/);
    const dialog = page.getByRole('dialog', { name: '環境適応性の詳細' });
    await expect(dialog.getByRole('heading', { name: /環境適応性/, level: 2 })).toBeVisible();
    await dialog.getByRole('button', { name: '観点の詳細を閉じる' }).click();
    // 閉じると、ダッシュボードの期間が残る
    await expect(page).toHaveURL(/\/\?periodDays=30$/);

    await card(page, 'satisfaction').locator('h3').getByRole('link').click();
    await expect(page).toHaveURL(/\/\?viewpoint=satisfaction&periodDays=30$/);
    await expect(
      page.getByRole('dialog', { name: '満足度の詳細' }).getByRole('heading', {
        name: '満足度',
        exact: true,
        level: 2,
      }),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // 「現在」のカードの題名からも、同じ詳細が開く
    await dashboardCurrent(page, 'harvestSpeed').getByRole('link', { name: '収穫速度' }).click();
    await expect(page).toHaveURL(/\/\?viewpoint=harvestSpeed&periodDays=30$/);
    await expect(page.getByRole('dialog', { name: '収穫速度の詳細' })).toBeVisible();
  });
});

test.describe('基本フロー 3: 対象のハウスを選んで状態を確認する。ロボット・センサーの状態は、観点の詳細で確認する', () => {
  test('ダッシュボードはハウス単位: 「対象」は、ハウスだけを選べ、10 観点を示す（ヘッダーに、対象の設備の選択はない）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    await expect(page.locator('.viewpoint-card')).toHaveCount(10);
    const select = page.getByLabel(/^対象(?!の)/);
    await expect(select.locator('option')).toHaveText(['ハウス1']);
    await expect(select).toHaveValue(HOUSE_ID);
    await expect(page.getByRole('banner').getByLabel('対象の設備')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-house');
  });

  test('ロボットは、観点の詳細で「対象の設備」に選んで確認する。ロボットの観点（収穫速度など）は評価し、センサーでは評価しない（この設備では評価しない旨）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await gotoAuthenticated(page, '/viewpoints/harvestSpeed');
    await expect(page.getByRole('heading', { name: /収穫速度/, level: 1 })).toBeVisible();

    await page.getByLabel('対象の設備').selectOption({ label: '　収穫ロボット1（ロボット）' });
    await expect(
      page.getByTestId('diagnosis-period').locator('.diagnosis-block-head .status-badge'),
    ).toContainText('注意');
    await shot(page, testInfo, 'detail-robot');

    await page.getByLabel('対象の設備').selectOption({ label: '　環境センサー1（センサー）' });
    await expect(page.getByTestId('not-applicable')).toBeVisible();
  });

  test('センサーは、観点の詳細で選んで確認する（環境適応性。センサーの観測値だけで評価する）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await gotoAuthenticated(page, '/viewpoints/environmentalAdaptability');

    await page.getByLabel('対象の設備').selectOption({ label: '　環境センサー1（センサー）' });

    await expect(
      page.getByTestId('diagnosis-period').locator('.diagnosis-block-head .status-badge'),
    ).toContainText('異常');
    await shot(page, testInfo, 'detail-sensor');
  });

  test('ロボットを選んだとき、他の設備のデータは評価に使わない（センサーのデータだけがある場合、ロボットの観点は不明）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, environmentData({ temperature: 20 }));
    await gotoAuthenticated(page, '/viewpoints/harvestAccuracy');

    await page.getByLabel('対象の設備').selectOption({ label: '　収穫ロボット1（ロボット）' });

    await expect(
      page.getByTestId('diagnosis-period').locator('.diagnosis-block-head .status-badge'),
    ).toContainText('不明');
  });

  test('詳細で、ロボット・センサーを選んだあと、ダッシュボードへ戻ると、その設備のハウスを対象にする（ダッシュボードはハウス単位）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await gotoAuthenticated(page, '/viewpoints/environmentalAdaptability');
    await page.getByLabel('対象の設備').selectOption({ label: '　環境センサー1（センサー）' });

    await page
      .getByRole('navigation', { name: 'パンくず' })
      .getByRole('link', { name: 'ダッシュボード' })
      .click();

    await expect(page.getByLabel(/^対象(?!の)/)).toHaveValue(HOUSE_ID);
    await expect(page.locator('.viewpoint-card')).toHaveCount(10);
  });
});

test.describe('ステータスの同値分割（正常・注意・異常・不明）', () => {
  const cases = [
    {
      name: '正常',
      status: 'NORMAL',
      temperature: 20,
      expected: '正常',
      iconName: 'status-normal',
      border: 'normal',
    },
    {
      name: '注意',
      status: 'CAUTION',
      temperature: 27,
      expected: '注意',
      iconName: 'status-caution',
      border: 'caution',
    },
    {
      name: '異常',
      status: 'ERROR',
      temperature: 40,
      expected: '異常',
      iconName: 'status-error',
      border: 'error',
    },
  ] as const;

  for (const item of cases) {
    test(`環境適応性が${item.name}（温度 ${String(item.temperature)}℃）のとき、色・アイコン・文字でステータスを示し、件数に反映される`, async ({
      page,
      request,
    }, testInfo) => {
      await prepare(request);
      await seed(request, environmentData({ temperature: item.temperature }));

      await openDashboard(page);

      // 枠の色は、そのカードの評価の状態（この値では、「現在」「期間の評価」とも同じ）
      await expect(card(page, 'environmentalAdaptability')).toHaveClass(
        new RegExp(`status-border-${item.border}`),
      );
      const badge = dashboardPeriod(page, 'environmentalAdaptability').locator('.status-badge');
      await expect(badge).toContainText(item.expected);
      await expect(badge.locator(`[data-icon="${item.iconName}"]`)).toBeVisible();
      await expect(badge).toHaveClass(new RegExp(`status-${item.border}`));
      // 環境適応性だけが評価できる。データ活用度合いは、ロボット・手動入力の取得がないため異常（取得の割合が低い）。他の8観点は不明
      const expectedCounts = { NORMAL: 0, CAUTION: 0, ERROR: 1, UNKNOWN: 8 };
      expectedCounts[item.status] += 1;
      for (const [status, count] of Object.entries(expectedCounts)) {
        expect(await summaryCount(page, status), status).toBe(count);
      }
      await shot(page, testInfo, `dashboard-status-${item.border}`);
    });
  }

  test('不明（評価に必要なデータがない）のとき、データ不足の旨（理由 1 行）と、データ入力・取り込みへの案内を表示する（推奨アクションは、観点の詳細で読む）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, {});

    await openDashboard(page);

    const accuracy = dashboardPeriod(page, 'harvestAccuracy');
    await expect(accuracy.locator('.status-badge')).toContainText('不明');
    await expect(accuracy.locator('.status-badge [data-icon="status-unknown"]')).toBeVisible();
    await expect(accuracy.locator('.diagnostic')).toContainText('データ不足のため評価できません');
    await expect(accuracy.locator('.action')).toHaveCount(0);
    await expect(accuracy.locator('.card-guide')).toHaveCount(0);
    await expect(accuracy.getByRole('link', { name: 'データ入力へ' })).toHaveCount(0);
    await expect(accuracy.getByRole('link', { name: '取り込みへ' })).toHaveCount(0);
    expect(await summaryCount(page, 'UNKNOWN')).toBe(10);
    await shot(page, testInfo, 'dashboard-all-unknown');
  });

  test('「現在」（短期）が異常・「期間の評価」（長期）が注意のとき、カードごとに、それぞれの状態と枠の色を示す（悪い方への合成はしない）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    // 直近24時間の外（2日前）が正常な温度 20℃、直近が異常な温度 40℃ → 短期は異常、長期（既定の 30 日）の平均 30℃ は注意
    await seed(
      request,
      merge(environmentData({ temperature: 20 }, 48), environmentData({ temperature: 40 }, 1)),
    );

    await openDashboard(page);

    await expect(
      dashboardCurrent(page, 'environmentalAdaptability').locator('.status-badge'),
    ).toContainText('異常');
    await expect(
      dashboardPeriod(page, 'environmentalAdaptability').locator('.status-badge'),
    ).toContainText('注意');
    await expect(dashboardCurrent(page, 'environmentalAdaptability')).toHaveClass(
      /status-border-error/,
    );
    await expect(card(page, 'environmentalAdaptability')).toHaveClass(/status-border-caution/);
    // 観点の詳細で、短期（異常）と長期（注意）が、それぞれ別に示される
    await gotoAuthenticated(page, '/viewpoints/environmentalAdaptability');
    await expect(page.getByTestId('diagnosis-current').locator('.status-badge')).toContainText(
      '異常',
    );
    await expect(page.getByTestId('diagnosis-period').locator('.status-badge')).toContainText(
      '注意',
    );
  });
});

test.describe('期間の選択（視点〔短期・長期〕の切り替えはない）', () => {
  test('ダッシュボードは、長期の評価（期間の平均）を示す。視点の切り替えはなく、古い URL の視点（?horizon=SHORT）は、使わない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // 2日前: 温度 20℃、1時間前: 温度 30℃ → 短期（最新）30℃、長期（既定の 30 日の平均）25℃
    await seed(
      request,
      merge(environmentData({ temperature: 20 }, 48), environmentData({ temperature: 30 }, 1)),
    );
    await openDashboard(page);
    const environment = dashboardPeriod(page, 'environmentalAdaptability');
    await expect(environment.locator('dd', { hasText: '25.0℃' })).toBeVisible();
    await expect(page.getByRole('radio', { name: '短期' })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: '長期' })).toHaveCount(0);

    // 古い URL の視点は、使わない（長期の結果を示す。短期評価を持たない旨の注記も出ない）
    await openDashboard(page, '?horizon=SHORT');
    await expect(environment.locator('dd', { hasText: '25.0℃' })).toBeVisible();
    await expect(page.getByText('この観点は短期評価を持たないため')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-long-only');
  });

  test('期間を選ぶと、URL に反映され、再読み込みで保持される（視点は、URL に付かない）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    await page.getByLabel('期間').selectOption({ label: '直近30日' });

    await expect(page).toHaveURL(/\/\?periodDays=30$/);
    await page.reload();
    await expect(page.getByLabel('期間')).toHaveValue('30');
  });

  test('「現在」のカードと「期間の評価」のカードを別々に示す。現在が異常・期間が注意のとき、それぞれの状態を示し、悪い方の合成の注記は出さない。短期評価のない観点は、「現在」のカードがない', async ({
    page,
    request,
  }) => {
    await prepare(request);
    // 2日前: 温度 20℃（正常）、直近: 温度 40℃（異常）→ 現在（短期）は異常、期間（既定の 30 日）の平均 30℃ は注意
    await seed(
      request,
      merge(environmentData({ temperature: 20 }, 48), environmentData({ temperature: 40 }, 1)),
    );

    await openDashboard(page);

    const current = page.getByTestId('current-environmentalAdaptability');
    const period = page.getByTestId('period-environmentalAdaptability');
    await expect(current.locator('.status-badge')).toContainText('異常');
    await expect(current.locator('dd', { hasText: '40.0℃' })).toBeVisible();
    await expect(period.locator('.status-badge')).toContainText('注意');
    await expect(period.locator('dd', { hasText: '30.0℃' })).toBeVisible();
    await expect(
      current.getByTestId('current-environmentalAdaptability-evaluated-at'),
    ).toBeVisible();
    await expect(period.getByTestId('period-environmentalAdaptability-evaluated-at')).toBeVisible();
    // 以前の、悪い方の合成の注記は、ない
    await expect(page.getByTestId('short-worse-environmentalAdaptability')).toHaveCount(0);
    // 「現在」のカードは、重点 2 観点（収穫速度・環境適応性）だけ。短期評価を持たない観点（収穫精度を含む）には、「現在」のカードがない
    await expect(page.getByTestId('current-durability')).toHaveCount(0);
    await expect(page.getByTestId('current-harvestAccuracy')).toHaveCount(0);
    await expect(page.getByTestId('period-durability')).toBeVisible();
    // 枠の色は、カードごとの評価の状態（現在は異常、期間は注意）
    await expect(current).toHaveClass(/status-border-error/);
    await expect(period).toHaveClass(/status-border-caution/);
  });

  test.describe('期間（直近 24 時間・直近7日・30日・60日・90日）で、評価の対象期間とステータスが変わる', () => {
    // 温度: 直近7日=20℃（正常）、7〜30日前=30℃、30〜60日前=44℃、60〜90日前=5℃（6時間ごと）
    // 期間ごとの平均: 直近 24 時間 20（正常）、7日 20（正常）、30日 約27.6（注意）、60日 約35.8（異常）、90日 約25.6（注意）
    const periods = [
      { days: 1, label: '直近 24 時間', status: '正常', from: '2026/10/08 12:00', value: /20\.0℃/ },
      { days: 7, label: '直近7日', status: '正常', from: '2026/10/02 12:00', value: /20\.0℃/ },
      {
        days: 30,
        label: '直近30日',
        status: '注意',
        from: '2026/09/09 12:00',
        value: /27\.\d℃/,
      },
      {
        days: 60,
        label: '直近60日',
        status: '異常',
        from: '2026/08/10 12:00',
        value: /35\.\d℃/,
      },
      {
        days: 90,
        label: '直近90日',
        status: '注意',
        from: '2026/07/11 12:00',
        value: /25\.\d℃/,
      },
    ] as const;

    for (const period of periods) {
      test(`${period.label}: 見出しは「期間の評価（${period.label}）」、判定の対象期間は ${period.from} から、ステータスは${period.status}`, async ({
        page,
        request,
      }, testInfo) => {
        await prepare(request);
        await seed(request, periodScenario());
        await openDashboard(page);

        await page.getByLabel('期間').selectOption({ label: period.label });

        const environment = dashboardPeriod(page, 'environmentalAdaptability');
        await expect(page).toHaveURL(new RegExp(`periodDays=${String(period.days)}$`));
        // 期間を選ぶと、「期間の評価」の見出しが、選んだ期間になる（カードには示さない）
        await expect(page.getByTestId('band-period').getByRole('heading', { level: 2 })).toHaveText(
          `期間の評価（${period.label}）`,
        );
        await expect(environment.locator('.evaluated-period')).toHaveCount(0);
        await expect(environment.locator('.status-badge')).toContainText(period.status);
        await expect(
          environment.locator('dl.metrics > div').filter({ hasText: '温度' }).locator('dd'),
        ).toHaveText(period.value);
        // 判定の対象期間の開始は、観点の詳細（ドロワー）で確認する
        await environment.locator('h3').getByRole('link').click();
        await expect(page.getByTestId('diagnosis-period')).toContainText(
          `判定の対象期間: ${period.from}`,
        );
        await page.keyboard.press('Escape');
        await shot(page, testInfo, `dashboard-period-${String(period.days)}`);
      });
    }
  });
});

/** 期間ごとに、環境適応性の温度が変わるデータ（直近7日 20℃ → 7〜30日前 30℃ → 30〜60日前 44℃ → 60〜90日前 5℃）。 */
function periodScenario() {
  const series = (from: number, to: number, value: number) => ({
    equipmentId: SENSOR,
    itemKey: 'temperatureCelsius',
    from: daysAgo(from),
    to: daysAgo(to),
    intervalMinutes: 360,
    value,
  });
  return {
    series: [series(90, 60, 5), series(60, 30, 44), series(30, 7, 30), series(7, 0.05, 20)],
  };
}

test.describe('代替フロー: データがまだ取り込まれていない・古い場合は、その旨を表示する', () => {
  test('設備の登録から基準の長さが経ったあと、データが1件もないとき、データ活用度合いは 0% の「異常」（登録直後は不明）', async ({
    page,
    request,
  }) => {
    // 登録は 1 時間前（ロボット 3 分・センサー 15 分の基準を、どちらも超えている）。観測値はない
    await prepare(request, { equipmentRegisteredAt: new Date(NOW.getTime() - 60 * 60_000) });
    // 観測値がないと、保存・取り込みによる評価が走らないため、定期の評価（JB-02）で評価する
    await runEvaluation(request);

    await openDashboard(page);

    await expect(dashboardPeriod(page, 'dataUtilization').locator('.status-badge')).toContainText(
      '異常',
    );
    // 取得できたデータがないのは、データ活用度合いだけ。ほかの観点は、データがなく「不明」
    await expect(dashboardPeriod(page, 'harvestSpeed').locator('.status-badge')).toContainText(
      '不明',
    );
  });

  test('データが1件もない（未取得）とき、その旨と、データ入力・取り込み設定への導線を表示し、観点は、データ不足の「不明」', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // 自動取り込みの運用（ファイルのパスを持つ設備がある。ADR-0023）にする
    await assignPlaceholderPaths(request);

    await openDashboard(page);

    // 未取得（情報の通知）は、「データの情報」の帯の中のコールアウト。警告ではないため、帯は既定で閉じ、バッジもない
    await expect(page.getByTestId('band-data-info')).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('band-data-info').locator('.band-badge')).toHaveCount(0);
    await openDataInfoBand(page);
    const notice = page.getByTestId('freshness-none');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(
      'データがまだ取り込まれていません。データ入力または取り込み設定を確認してください',
    );
    await expect(notice).toHaveClass(/notice-info/);
    await expect(page.getByTestId('data-status').getByText('最終のデータ取得:')).toBeVisible();
    // 区画の中のコールアウトにも、項目名と日時（未取得）を示す
    await expect(page.getByTestId('data-info-note-received')).toContainText(
      '最終のデータ取得: 未取得',
    );
    await expect(page.getByTestId('data-status')).toContainText('未取得');
    await expect(dashboardPeriod(page, 'harvestAccuracy').locator('.diagnostic')).toContainText(
      // 設備にファイルのパスを設定した時点で、評価が 1 回行われる（データがないため、不明）
      'データ不足のため評価できません。未取得の項目: 収穫数、果実損傷数、誤収穫数、取り残し数',
    );
    expect(await summaryCount(page, 'UNKNOWN')).toBe(10);
    await shot(page, testInfo, 'dashboard-none');

    // 導線: データ入力・取り込み設定
    await notice.getByRole('link', { name: 'データ入力へ' }).click();
    await expect(page).toHaveURL(/\/data-entry$/);
    await page.goBack();
    // 戻ると、帯の開閉は、既定（閉）に戻る
    await openDataInfoBand(page);
    await page.getByTestId('freshness-none').getByRole('link', { name: '取り込みへ' }).click();
    await expect(page).toHaveURL(/\/settings\/ingestion$/);
  });

  test('設備が1つも登録されていなければ、その旨と、設備の登録への導線を表示する', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request, { equipment: false });

    await page.goto('/');
    await loginViaUi(page);

    await expect(page.getByText('設備が登録されていません。設備を登録してください')).toBeVisible();
    // 設備がなければ、対象のハウスの選択でなく、設備の登録の案内を示す
    await expect(page.getByLabel(/^対象(?!の)/)).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-no-equipment');
    await page.locator('main').getByRole('link', { name: '設備' }).click();
    await expect(page).toHaveURL(/\/settings\/equipment$/);
    await shot(page, testInfo, 'dashboard-no-equipment-link');
  });

  // 「古い」の基準: 最終のデータ取得（受信）から、取得間隔（設備ごとの設定。ここでは 15分）× 3 = 45分を超えたら古い（境界値 45分・46分）
  const freshness = [
    { minutes: 0, stale: false },
    { minutes: 44, stale: false },
    { minutes: 45, stale: false },
    { minutes: 46, stale: true },
    { minutes: 600, stale: true },
  ] as const;

  for (const item of freshness) {
    test(`最終のデータ取得が ${String(item.minutes)} 分前なら、${item.stale ? '古い旨の警告を表示する' : '警告を表示しない'}`, async ({
      page,
      request,
    }, testInfo) => {
      await prepare(request);
      // 自動取り込みの運用（ファイルのパスを持つ設備がある。ADR-0023）にする
      await assignPlaceholderPaths(request);
      // 取得間隔は、設備ごとの設定（既定は、ロボット 1 分・センサー 5 分）。この検証は、15 分にする
      await setEquipmentInterval(request, ROBOT, 15);
      await setEquipmentInterval(request, SENSOR, 15);
      await seed(request, {
        observations: [
          {
            equipmentId: SENSOR,
            itemKey: 'temperatureCelsius',
            value: 20,
            observedAt: new Date(NOW.getTime() - item.minutes * 60_000).toISOString(),
          },
        ],
      });

      await openDashboard(page);

      const warning = page.getByRole('alert').filter({ hasText: 'データが古くなっています' });
      if (item.stale) {
        // 警告は、「データの情報」の帯の中。警告があっても、既定は閉じるため、見出し行のバッジで知らせる。帯を開くと、警告が見える
        await expect(page.getByTestId('band-data-info')).not.toHaveAttribute('open', '');
        await expect(warning).toBeHidden();
        await expect(page.getByTestId('band-data-info').locator('summary').first()).toContainText(
          '古いデータあり',
        );
        await expect(page.getByTestId('data-status')).toContainText('（古い）');
        await openDataInfoBand(page);
        await expect(warning).toBeVisible();
      } else {
        await expect(warning).toHaveCount(0);
        await expect(page.getByTestId('band-data-info')).not.toHaveAttribute('open', '');
        await expect(page.getByTestId('data-info-badge-stale')).toHaveCount(0);
        await expect(page.getByTestId('data-status')).not.toContainText('古い');
      }
      await expect(page.getByTestId('data-status')).toContainText('最終のデータ取得');
      if (item.minutes === 46 || item.minutes === 0) {
        await shot(page, testInfo, `dashboard-freshness-${String(item.minutes)}min`);
      }
    });
  }
});

test.describe('設備ごとの「古い」の基準（取得間隔 × 3、最低 3 分）', () => {
  test('ハウスは、配下のいずれかの設備が古ければ警告し、古い設備の名前を示す。基準は、設備の取得間隔で変わる（取得間隔を変えて「更新」すると、警告が消える）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // 自動取り込みの運用（ファイルのパスを持つ設備がある。ADR-0023）にする
    await assignPlaceholderPaths(request);
    // 既定の取得間隔（ロボット 1 分 → 3 分・センサー 5 分 → 15 分）。どちらも、10 分前に受け取った
    const tenMinutesAgo = new Date(NOW.getTime() - 10 * 60_000).toISOString();
    await seed(request, {
      observations: [
        { equipmentId: ROBOT, itemKey: 'harvestCount', value: 1, observedAt: tenMinutesAgo },
        {
          equipmentId: SENSOR,
          itemKey: 'temperatureCelsius',
          value: 20,
          observedAt: tenMinutesAgo,
        },
      ],
    });

    await openDashboard(page);

    // 警告は、「データの情報」の帯の中（既定は閉じ。見出し行のバッジで知らせる）。開いて確かめる
    await expect(page.getByTestId('data-info-badge-stale')).toBeVisible();
    await openDataInfoBand(page);
    const warning = page.getByRole('alert').filter({ hasText: 'データが古くなっています' });
    await expect(warning).toBeVisible();
    await expect(page.getByTestId('stale-equipment')).toContainText('収穫ロボット1');
    await expect(page.getByTestId('stale-equipment')).not.toContainText('環境センサー1');
    // 警告の文と、古い設備の名前は、別の行（つながって見えない）
    const messageBox = await warning.locator('.stale-message').boundingBox();
    const namesBox = await page.getByTestId('stale-equipment').boundingBox();
    expect(namesBox?.y ?? 0).toBeGreaterThanOrEqual(
      (messageBox?.y ?? 0) + (messageBox?.height ?? 0) - 1,
    );
    // 警告の文は先頭の設備名だけ。開くと、設備名・最終の受信日時・基準（分）の一覧を示す（ADR-0016 の D-12）
    const details = page.getByTestId('stale-equipment-details');
    await expect(details).not.toHaveAttribute('open', '');
    await details.getByText('古い設備の一覧（1 件）').click();
    await expect(details).toHaveAttribute('open', '');
    await expect(details.getByRole('columnheader')).toHaveText([
      '設備名',
      '最終の受信日時',
      '基準（分）',
    ]);
    const robotRow = details.getByRole('row').filter({ hasText: '収穫ロボット1' });
    await expect(robotRow.getByRole('cell')).toHaveText(['2026/10/09 11:50:00', '3 分']);
    await expect(details.getByRole('row').filter({ hasText: '環境センサー1' })).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-stale-equipment');

    // ロボットの取得間隔を 5 分にすると、基準は 15 分になり、10 分前のデータは、古くない（「更新」で、すぐ読み直す）
    await setEquipmentInterval(request, ROBOT, 5);
    await page.getByRole('button', { name: '更新' }).click();
    await expect(warning).toHaveCount(0);
    await expect(page.getByTestId('data-status')).toContainText('最終のデータ取得');
    await expect(page.getByTestId('data-status')).not.toContainText('古い');
  });
});

test.describe('古いデータで判定した「現在」: 本日の最新の値で判定し、注記とタグ「古いデータ」を示す', () => {
  test('センサーの最新の値が、古さの上限（15 分）を超えても、本日の記録なら、判定する。見出し行にタグ「古いデータ」、値の近くに計測時刻と古いデータである旨の注記を示す。「期間の評価」のカードには、ない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await assignPlaceholderPaths(request);
    // 20 分前（日本時間 11:40）の温度。センサーの上限は 15 分（既定の取得間隔 5 分 × 3）
    const twentyMinutesAgo = new Date(NOW.getTime() - 20 * 60_000).toISOString();
    await seed(request, {
      observations: [
        {
          equipmentId: SENSOR,
          itemKey: 'temperatureCelsius',
          value: 20,
          observedAt: twentyMinutesAgo,
        },
      ],
    });

    await openDashboard(page);

    const current = dashboardCurrent(page, 'environmentalAdaptability');
    // 古くても、判定する（20.0℃ は正常）。判定の印も付く
    await expect(current.locator('.status-badge')).toContainText('正常');
    await expect(current).toHaveClass(/status-border-normal/);
    await expect(current.locator('dd', { hasText: '20.0℃' })).toBeVisible();
    await expect(current.locator('dd', { hasText: '20.0℃' }).locator('.metric-mark')).toHaveCount(
      1,
    );
    // 見出し行（状態バッジの隣）に、タグ「古いデータ」。値の近くに、計測時刻と古いデータである旨
    await expect(current.getByTestId('current-environmentalAdaptability-stale-tag')).toHaveText(
      '古いデータ',
    );
    await expect(current.getByTestId('current-environmentalAdaptability-stale-note')).toHaveText(
      'この値は 11:40 の記録です（古いデータのため、設備の今の状態と違う可能性があります）。',
    );
    await expect(current.getByTestId('current-environmentalAdaptability-basis')).toHaveText(
      '最新の値（11:40 の記録）',
    );
    // 状態は不明ではないので、不明の理由 1 行・案内はない
    await expect(current.locator('.diagnostic')).toHaveCount(0);
    await expect(current.locator('.card-guide')).toHaveCount(0);
    // 「期間の評価」のカードには、注記もタグもない
    await expect(page.getByTestId('period-environmentalAdaptability-stale-note')).toHaveCount(0);
    await expect(page.getByTestId('period-environmentalAdaptability-stale-tag')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-current-stale-value');
  });

  test('古い値が異常な値なら、「現在」は異常。推奨アクションの帯の項目と、観点の詳細の「現在」の欄に、タグ「古いデータ」を示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await assignPlaceholderPaths(request);
    const twentyMinutesAgo = new Date(NOW.getTime() - 20 * 60_000).toISOString();
    await seed(request, {
      observations: [
        {
          equipmentId: SENSOR,
          itemKey: 'temperatureCelsius',
          value: 45,
          observedAt: twentyMinutesAgo,
        },
      ],
    });

    await openDashboard(page);

    await expect(
      dashboardCurrent(page, 'environmentalAdaptability').locator('.status-badge'),
    ).toContainText('異常');
    // 推奨アクションの帯の項目: 評価のラベルのあとに、タグ「古いデータ」
    const item = page.getByTestId('action-environmentalAdaptability');
    await expect(item.locator('.action-item-scope')).toHaveText('現在');
    await expect(item.getByTestId('action-environmentalAdaptability-stale-tag')).toHaveText(
      '古いデータ',
    );
    // 観点の詳細（ドロワー）の「現在」の欄: 見出しにタグ、注記
    await item.getByRole('link', { name: '環境適応性' }).click();
    const diagnosis = page.getByTestId('diagnosis-current');
    await expect(diagnosis.getByTestId('diagnosis-current-stale-tag')).toHaveText('古いデータ');
    await expect(diagnosis.getByTestId('current-stale-note')).toContainText(
      'この値は 11:40 の記録です（古いデータのため',
    );
    await shot(page, testInfo, 'dashboard-current-stale-error');
  });

  test('本日の記録がない（昨日の記録だけ）ときは、「不明」。値は「—」で、注記もタグもない。不明の理由 1 行と案内を示す', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await assignPlaceholderPaths(request);
    // 昨日の 23:00（日本時間）。本日の 0 時より前
    const yesterday = new Date(NOW.getTime() - 13 * 60 * 60_000).toISOString();
    await seed(request, {
      observations: [
        { equipmentId: SENSOR, itemKey: 'temperatureCelsius', value: 20, observedAt: yesterday },
      ],
    });

    await openDashboard(page);

    const current = dashboardCurrent(page, 'environmentalAdaptability');
    await expect(current.locator('.status-badge')).toContainText('不明');
    await expect(current.getByTestId('current-environmentalAdaptability-stale-note')).toHaveCount(
      0,
    );
    await expect(current.getByTestId('current-environmentalAdaptability-stale-tag')).toHaveCount(0);
    await expect(current.locator('dd .metric-number').first()).toHaveText('—');
    await expect(current.locator('.diagnostic')).toContainText('データ不足のため評価できません');
    // 「現在」の不明には、データ入力・取り込みの案内（メッセージとリンク）は出さない
    await expect(current.locator('.card-guide')).toHaveCount(0);
    await expect(current.getByRole('link', { name: 'データ入力へ' })).toHaveCount(0);
    await expect(current.getByRole('link', { name: '取り込みへ' })).toHaveCount(0);
  });
});

test.describe('評価の鮮度の警告（評価の間隔 5 分 × 3 = 15 分。SC-02-6）', () => {
  test('評価が止まって（サーバーの時計が進んでも、評価の定期実行が動かない）15 分たつと、警告を出す。14 分では出さない。評価が動けば、警告は消える', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());

    // 14 分後（サーバーとブラウザの時計を進める。評価の定期実行は、動かさない）: 警告なし
    const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    await setClock(request, after(14));
    await openDashboard(page, '', after(14));
    await expect(page.getByTestId('dashboard-meta')).toContainText('最終の評価: 2026/10/09 12:00');
    await expect(page.getByTestId('evaluation-stale')).toHaveCount(0);

    // 15 分後: 警告（最終の評価の日時を示す）
    await setClock(request, after(15));
    await alignBrowserClock(page, after(15));
    await page.getByRole('button', { name: '更新' }).click();
    const warning = page.getByTestId('evaluation-stale');
    await expect(warning).toContainText(
      '評価が更新されていません（最終の評価: 2026/10/09 12:00:00）',
    );
    // 画面を開いたあとに出た警告では、「データの情報」の帯は、閉じたまま。見出し行のバッジで分かる。帯を開くと、警告が見える
    const band = page.getByTestId('band-data-info');
    await expect(band).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('data-info-badge-evaluation')).toHaveText(
      '評価が更新されていない',
    );
    await expect(warning).toBeHidden();
    await openDataInfoBand(page);
    await expect(warning).toBeVisible();
    await shot(page, testInfo, 'dashboard-evaluation-stale');

    // 評価が動く（定期の評価 JB-02）と、最終の評価が更新され、警告は消える
    await runEvaluation(request);
    await page.getByRole('button', { name: '更新' }).click();
    await expect(page.getByTestId('dashboard-meta')).toContainText('最終の評価: 2026/10/09 12:15');
    await expect(warning).toHaveCount(0);
    await expect(page.getByTestId('data-info-badge-evaluation')).toHaveCount(0);
  });

  test('「データの情報」の帯を開くと、「最終の評価」「最終のデータ取得」の説明（反映の遅れ・画面の更新と取得間隔の違い）を、本文で示す', async ({
    page,
    request,
  }) => {
    await prepare(request);
    // 自動取り込みの運用（ファイルのパスを持つ設備がある。ADR-0023）にする（手動のみの運用では、「最終の手動入力」の説明になる）
    await assignPlaceholderPaths(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    // 説明は、「データの情報」の帯の中のコールアウト（日時と説明）にある。閉じている間は見えず、開くと見える。「?」のボタンは、ない
    // （この設定では、データが古いという警告があっても、帯は既定で閉じる）
    const evaluated = page.getByTestId('data-info-note-evaluated');
    const received = page.getByTestId('data-info-note-received');
    await expect(page.getByTestId('band-data-info')).not.toHaveAttribute('open', '');
    await expect(evaluated).toBeHidden();
    await expect(received).toBeHidden();
    await openDataInfoBand(page);
    await expect(evaluated).toBeVisible();
    await expect(evaluated).toContainText('最大 5 分');
    await expect(received).toContainText('10 秒ごとに更新');
    await expect(received).toContainText('取得間隔ごと');
    await expect(page.getByTestId('band-data-info').getByRole('button')).toHaveCount(0);
  });
});

test.describe('手動のみの運用（自動取り込みが有効でない間）', () => {
  test('取り込み設定で、ロボット・センサーの自動取り込みを無効にすると、「古い」「未取得」の警告を出さず、ヘッダーに「最終の手動入力」を示す。自動取り込みを有効に戻すと、従来どおり', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // 自動取り込みの運用（ファイルのパスを持つ設備がある。ADR-0023）にする
    await assignPlaceholderPaths(request);
    // 手動入力のデータ（30 分前に入力）と、古い自動取り込みのデータ
    const at = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
    await seed(request, {
      observations: [
        { equipmentId: SENSOR, itemKey: 'temperatureCelsius', value: 20, observedAt: at(600) },
        {
          equipmentId: SENSOR,
          itemKey: 'temperatureCelsius',
          value: 21,
          observedAt: at(30),
          source: 'MANUAL',
        },
      ],
    });
    // 自動取り込みの有効／無効は、設備ごとの設定（ロボット・環境センサーの両方を切り替える）
    const setEnabled = async (autoIngestEnabled: boolean): Promise<void> => {
      for (const equipmentId of [ROBOT, SENSOR]) {
        await setEquipmentAutoIngest(request, equipmentId, autoIngestEnabled);
      }
    };

    // 自動取り込みが有効（既定）: 自動取り込みのデータが古いため、警告する（帯は既定で閉じ、見出し行のバッジで知らせる。開くと、警告が見える）
    await openDashboard(page);
    await expect(page.getByTestId('data-info-badge-stale')).toBeVisible();
    await openDataInfoBand(page);
    await expect(
      page.getByRole('alert').filter({ hasText: 'データが古くなっています' }),
    ).toBeVisible();

    // 手動のみの運用（自動取り込みを無効）: 警告せず、最終の手動入力を示す
    await setEnabled(false);
    await openDashboard(page);
    // 情報の通知は、「データの情報」の帯の中（警告ではないため、既定は閉。バッジもない）
    await expect(page.getByTestId('band-data-info')).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('band-data-info').locator('.band-badge')).toHaveCount(0);
    await openDataInfoBand(page);
    await expect(page.getByTestId('freshness-manual')).toBeVisible();
    await expect(page.getByTestId('freshness-manual')).toContainText('自動取り込みが有効でない');
    await expect(
      page.getByRole('alert').filter({ hasText: 'データが古くなっています' }),
    ).toHaveCount(0);
    await expect(page.getByText('データがまだ取り込まれていません')).toHaveCount(0);
    await expect(page.getByTestId('data-status')).toContainText('最終の手動入力');
    await expect(page.getByTestId('data-status')).toContainText('2026/10/09 11:30');
    await expect(page.getByTestId('data-status')).not.toContainText('古い');
    await expect(page.getByTestId('data-status')).not.toContainText('未取得');
    await shot(page, testInfo, 'dashboard-manual-only');

    // 自動取り込みを有効に戻すと、従来どおり
    await setEnabled(true);
    await openDashboard(page);
    await expect(page.getByTestId('freshness-manual')).toHaveCount(0);
    await openDataInfoBand(page);
    await expect(
      page.getByRole('alert').filter({ hasText: 'データが古くなっています' }),
    ).toBeVisible();
    await expect(page.getByTestId('data-status')).toContainText('最終のデータ取得');
  });
});

test.describe('データの欠損・不正・遅延', () => {
  test('一部のデータだけがある（センサーのみ・ロボットのみ）とき、取得できた観点だけを評価し、他は不明にする', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, harvestAccuracyData('CAUTION'));

    await openDashboard(page);

    await expect(dashboardPeriod(page, 'harvestAccuracy').locator('.status-badge')).toContainText(
      '注意',
    );
    await expect(
      dashboardPeriod(page, 'environmentalAdaptability').locator('.status-badge'),
    ).toContainText('不明');
    expect(await summaryCount(page, 'CAUTION')).toBe(1);

    // センサーのデータだけがあるとき: 環境適応性だけを評価し、ロボットの観点は不明にする
    await prepare(request);
    await seed(request, environmentData({ temperature: 27 }));

    await openDashboard(page);

    await expect(
      dashboardPeriod(page, 'environmentalAdaptability').locator('.status-badge'),
    ).toContainText('注意');
    await expect(dashboardPeriod(page, 'harvestAccuracy').locator('.status-badge')).toContainText(
      '不明',
    );
    expect(await summaryCount(page, 'CAUTION')).toBe(1);
  });

  test('環境の一部の指標だけ取得できているとき、取得できた指標だけで判定し、欠けた指標のメトリクスは「—」にする', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(
      request,
      environmentData({ temperature: 27, humidity: null, illuminance: null, co2: null }),
    );

    await openDashboard(page);

    const environment = dashboardPeriod(page, 'environmentalAdaptability');
    await expect(environment.locator('.status-badge')).toContainText('注意');
    await expect(environment.locator('dd', { hasText: '—' })).toHaveCount(3);
    await expect(environment.locator('dd.metric-caution')).toContainText('27.0℃');
  });

  test('不正な値（品質 INVALID）・欠損（MISSING）は評価に使わない。遅延（LATE）の値は使う', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, {
      observations: [
        {
          equipmentId: SENSOR,
          itemKey: 'temperatureCelsius',
          value: 99,
          observedAt: hoursAgo(2),
          quality: 'INVALID',
        },
        {
          equipmentId: SENSOR,
          itemKey: 'humidityPercent',
          value: null,
          observedAt: hoursAgo(2),
          quality: 'MISSING',
        },
        {
          equipmentId: SENSOR,
          itemKey: 'illuminanceLux',
          value: 30_000,
          observedAt: hoursAgo(3),
          receivedAt: hoursAgo(1),
          quality: 'LATE',
        },
      ],
    });

    await openDashboard(page);

    const environment = dashboardPeriod(page, 'environmentalAdaptability');
    // 使えるのは、遅延の照度（正常）だけ
    await expect(environment.locator('.status-badge')).toContainText('正常');
    await expect(environment.locator('dd', { hasText: '30000lx' })).toBeVisible();
    await expect(environment.getByText('99.0℃')).toHaveCount(0);
    await expect(environment.locator('dd', { hasText: '—' })).toHaveCount(3);
  });
});

test.describe('更新（FR-6.7）', () => {
  test('約10秒間隔で、最新の評価結果を読み直す（再読み込みせずに、状態の変化が反映される）', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(60_000);
    await prepare(request);
    await seed(request, environmentData({ temperature: 20 }));
    await openDashboard(page);
    const environment = dashboardCurrent(page, 'environmentalAdaptability');
    await expect(environment.locator('.status-badge')).toContainText('正常');
    await shot(page, testInfo, 'dashboard-before-refresh');

    // 別の経路（取り込み・手動入力）でデータが変わり、評価が更新される
    await seed(request, environmentData({ temperature: 40 }, 0.5));

    await expect(environment.locator('.status-badge')).toContainText('異常', { timeout: 20_000 });
    await shot(page, testInfo, 'dashboard-after-refresh');
  });

  test('変化がなければ、読み直しの応答は小さな応答（304）になり、表示はそのまま保たれる。変化があれば、200 で新しい内容に変わる', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(90_000);
    await prepare(request);
    await seed(request, environmentData({ temperature: 20 }));
    const statuses: number[] = [];
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/v1/dashboard') {
        statuses.push(response.status());
      }
    });
    await openDashboard(page);
    const environment = dashboardCurrent(page, 'environmentalAdaptability');
    await expect(environment.locator('.status-badge')).toContainText('正常');

    // 約10秒後の読み直し（1回目は 200、変化がなければ 2回目は 304）
    await expect.poll(() => statuses.length, { timeout: 25_000 }).toBeGreaterThanOrEqual(2);
    expect(statuses.slice(0, 2)).toEqual([200, 304]);
    await expect(environment.locator('.status-badge')).toContainText('正常');
    await expect(page.locator('.viewpoint-card')).toHaveCount(10);
    await shot(page, testInfo, 'dashboard-not-modified');

    // 評価が変わると、次の読み直しは 200 になり、画面が変わる
    await seed(request, environmentData({ temperature: 40 }, 0.5));
    await expect(environment.locator('.status-badge')).toContainText('異常', { timeout: 25_000 });
    expect(statuses).toContain(200);
    expect(statuses.at(-1)).toBe(200);
  });

  test('評価の更新（定期の評価。JB-02）の後も、保存済みの評価結果を表示する', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await runEvaluation(request);

    await openDashboard(page);

    expect(await summaryCount(page, 'NORMAL')).toBe(2);
    expect(await summaryCount(page, 'ERROR')).toBe(3);
  });
});

test.describe('性能（NFR-3.4）', () => {
  test('ダッシュボードの初期表示（再読み込みから、10観点のカードの表示まで）が3秒以内に完了する', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    const startedAt = Date.now();
    await page.reload();
    await expect(page.locator('.viewpoint-card')).toHaveCount(10);

    expect(Date.now() - startedAt).toBeLessThan(3000);
  });
});

test.describe('画面の表示（レイアウト）', () => {
  test('タブレット幅（768px）でも、横スクロールや要素の重なりなく表示できる', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 768, height: 1024 });

    await openDashboard(page);

    await expect(page.locator('.viewpoint-card')).toHaveCount(10);
    await shot(page, testInfo, 'dashboard-tablet');
  });
});

test.describe('手動の更新', () => {
  test('「更新」を押すと、約 10 秒の自動更新を待たずに、最新の評価結果を読み直す', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, environmentData({ temperature: 20 }, 3));
    await openDashboard(page);
    const badge = dashboardCurrent(page, 'environmentalAdaptability').locator('.status-badge');
    await expect(badge).toContainText('正常');

    // 評価結果だけを更新する（画面は、次の自動更新まで、読み直さない）
    await seed(request, environmentData({ temperature: 40 }, 1));
    await runEvaluation(request);
    await page.getByRole('button', { name: '更新' }).click();

    await expect(badge).toContainText('異常');
    await expect(page.getByRole('button', { name: '更新' })).toHaveAttribute(
      'aria-disabled',
      'false',
    );
  });
});

test.describe('区画の見出しと、観点のカードの構成', () => {
  test('見出し（h2）は、データの情報・推奨アクション・収穫の情報・現在・期間の評価（対象期間つき）で、見分けがつく。状態ごとの観点の数の内訳には、見える見出しがない（表の名前は読み上げ用）。観点別の状態の表は、ない。10 観点の状態は、カードのバッジで示す。「重点」ラベルはない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    await expect(page.locator('main h2')).toHaveText([
      'データの情報',
      '推奨アクション',
      '収穫の情報',
      '現在',
      '期間の評価（直近30日）',
    ]);
    // 内訳には、見える見出し（h3「状態ごとの観点の数」）がない。表の名前（読み上げ用）は残る
    await expect(page.getByTestId('breakdown').getByRole('heading')).toHaveCount(0);
    await expect(page.getByText('状態ごとの観点の数', { exact: true })).toHaveCount(0);
    await expect(
      page
        .getByTestId('breakdown')
        .getByRole('table', { name: '状態ごとの観点の数（全 10 観点）' }),
    ).toBeVisible();
    await expect(page.getByTestId('band-summary')).toHaveCount(0);
    await expect(page.getByTestId('viewpoint-status-table')).toHaveCount(0);
    await expect(page.locator('.viewpoint-card')).toHaveCount(10);
    for (const [viewpointId] of VIEWPOINT_ORDER) {
      await expect(dashboardPeriod(page, viewpointId).locator('.status-badge')).toContainText(
        MIXED_EXPECTED[viewpointId],
      );
    }
    // 「現在」のカード（重点 2 観点）、「期間の評価」の内訳、「期間の評価」のカード（10 観点）の順に並ぶ
    await expect(page.locator('.current-card h3')).toHaveText(['収穫速度', '環境適応性']);
    const current = await page.locator('.current-card').first().boundingBox();
    const breakdown = await page.getByTestId('breakdown').boundingBox();
    const firstCard = await page.locator('.viewpoint-card').first().boundingBox();
    expect(breakdown?.y ?? 0).toBeGreaterThan((current?.y ?? 0) + (current?.height ?? 0) - 1);
    expect(firstCard?.y ?? 0).toBeGreaterThan((breakdown?.y ?? 0) + (breakdown?.height ?? 0) - 1);
    // 「重点」のラベルは、どのカードにもない
    await expect(page.locator('.key-label')).toHaveCount(0);
    await expect(page.locator('.viewpoint-card', { hasText: '重点' })).toHaveCount(0);
    await expect(page.locator('.current-card', { hasText: '重点' })).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-cards');
  });

  test('広い幅では、「現在」は 2 列、「期間の評価」は 2 列 × 5 行（行ごとに左から右へ、表示順）。900px 以下では、「現在」は 1 列で、「期間の評価」は 2 列のまま。600px 未満では、「期間の評価」も 1 列', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);

    const currentTops = await page
      .locator('.current-card')
      .evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().top)));
    // 「現在」は 2 枚が、同じ行に、ほぼ同じ幅で並ぶ
    expect(currentTops).toHaveLength(2);
    expect(new Set(currentTops).size).toBe(1);
    const currentWidths = await page
      .locator('.current-card')
      .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().width));
    expect(Math.abs((currentWidths[0] ?? 0) - (currentWidths[1] ?? 1))).toBeLessThan(2);
    const periodBoxes = await page.locator('.viewpoint-card').evaluateAll((cards) =>
      cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return { top: Math.round(rect.top), left: Math.round(rect.left), width: rect.width };
      }),
    );
    // 2 列 × 5 行に固定（行ごとに、左から右へ。DOM の順 = 表示順）
    expect(periodBoxes).toHaveLength(10);
    expect(new Set(periodBoxes.map((box) => box.left)).size).toBe(2);
    expect(new Set(periodBoxes.map((box) => box.top)).size).toBe(5);
    for (const row of [0, 1, 2, 3, 4]) {
      const left = periodBoxes[row * 2];
      const right = periodBoxes[row * 2 + 1];
      expect(left?.top).toBe(right?.top);
      expect(left?.left ?? 0).toBeLessThan(right?.left ?? 0);
      if (row > 0) {
        expect(left?.top ?? 0).toBeGreaterThan(periodBoxes[(row - 1) * 2]?.top ?? 0);
      }
      expect(Math.abs((left?.width ?? 0) - (right?.width ?? 1))).toBeLessThan(2);
    }

    // 900px 以下では、「現在」は 1 列（2 枚が縦に並ぶ）。「期間の評価」は 2 列のまま
    await page.setViewportSize({ width: 900, height: 800 });
    const narrowTops = await page
      .locator('.current-card')
      .evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().top)));
    expect(new Set(narrowTops).size).toBe(2);
    const narrowPeriod = await page
      .locator('.viewpoint-card')
      .evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().top)));
    expect(new Set(narrowPeriod).size).toBe(5);

    // 600px 未満では、「期間の評価」も 1 列
    await page.setViewportSize({ width: 599, height: 800 });
    const phonePeriod = await page
      .locator('.viewpoint-card')
      .evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().top)));
    expect(new Set(phonePeriod).size).toBe(10);
  });

  test('スマートフォン幅（375px）では、カードは 1 列で、ページの幅に収まり、横スクロールが出ない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 375, height: 800 });
    await openDashboard(page);

    for (const selector of ['.current-card', '.viewpoint-card']) {
      const boxes = await page.locator(selector).evaluateAll((cards) =>
        cards.map((card) => {
          const rect = card.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: Math.round(rect.top) };
        }),
      );
      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(375);
      }
      expect(new Set(boxes.map((box) => box.top)).size).toBe(boxes.length);
    }
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-cards-375');
  });
});

for (const viewport of [
  { name: 'デスクトップ幅（1280px）', width: 1280, height: 720 },
  { name: 'タブレット幅（768px）', width: 768, height: 1024 },
  { name: 'スマートフォン幅（375px）', width: 375, height: 800 },
]) {
  test(`長い設備名（200 文字）のハウスでも、「対象」・期間・更新が、ページの幅に収まり、ラベルが潰れない（${viewport.name}）`, async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'HOUSE-LONG',
      equipmentType: 'FACILITY',
      name: 'ハウス'.repeat(67).slice(0, 200),
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openDashboard(page);

    await page.getByLabel(/^対象(?!の)/).selectOption('HOUSE-LONG');

    await expect(page.getByLabel(/^対象(?!の)/)).toHaveValue('HOUSE-LONG');
    await expectEquipmentFieldIntact(page);
    await expectNoHorizontalScroll(page);
    const controls = await page
      .locator('.page-controls > *')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()));
    for (const rect of controls) {
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(viewport.width);
    }
    await shot(page, testInfo, `dashboard-long-name-${String(viewport.width)}`);
  });
}

test.describe('ヘルプヒントと状態の意味（SC-02-7。凡例は、内訳の表の「意味」の列へ移した）', () => {
  test('「状態の見かた」（凡例のボタン・区画）は、ない。状態の意味は、「期間の評価」の内訳の表の「意味」の列に、はじめから出ている', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    await expect(page.getByRole('button', { name: '状態の見かた' })).toHaveCount(0);
    await expect(page.getByTestId('status-legend')).toHaveCount(0);
    const meaning = (status: string) => page.getByTestId(`breakdown-meaning-${status}`);
    await expect(meaning('NORMAL')).toHaveText('判断基準を満たしています。');
    await expect(meaning('CAUTION')).toContainText('農作業者の確認が望ましい');
    await expect(meaning('ERROR')).toContainText('農作業者の対応が必要');
    await expect(meaning('UNKNOWN')).toHaveText('評価に必要なデータが足りず、評価できません。');
  });

  test('指標名の「?」を押すと説明が開き、Esc・外側のクリックで閉じる。キーボード（Enter）でも開ける', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);
    const speed = dashboardPeriod(page, 'harvestSpeed');
    const hint = speed.getByRole('button', { name: '走行停止率の説明' });
    await expect(hint).toHaveAttribute('aria-expanded', 'false');

    await hint.click();

    await expect(hint).toHaveAttribute('aria-expanded', 'true');
    await expect(speed.getByRole('note')).toContainText('走行が止まっていた時間の割合');

    await page.keyboard.press('Escape');
    await expect(hint).toHaveAttribute('aria-expanded', 'false');
    await expect(hint).toBeFocused();

    // キーボードだけで開く（Enter）
    await page.keyboard.press('Enter');
    await expect(hint).toHaveAttribute('aria-expanded', 'true');

    // 外側を押すと閉じる
    await page.getByRole('heading', { name: 'ダッシュボード', level: 1 }).click();
    await expect(hint).toHaveAttribute('aria-expanded', 'false');
  });

  test('スマートフォン幅（375px）でも、説明が画面の幅に収まり、横にスクロールしない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 375, height: 800 });
    await openDashboard(page);

    await dashboardPeriod(page, 'harvestSpeed')
      .getByRole('button', { name: '走行停止率の説明' })
      .click();

    const panel = dashboardPeriod(page, 'harvestSpeed').getByRole('note');
    await expect(panel).toBeVisible();
    const rect = await panel.evaluate((node) => node.getBoundingClientRect());
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(375);
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-help-hint-375');
  });
});

test.describe('見出しの帯と開閉、「データの情報」の帯（ADR-0028 の D-2）', () => {
  const bandIds = ['data-info', 'actions', 'current', 'period'] as const;

  test('既定は、「データの情報」だけ閉じ、ほかの区画は開いている。見出し行（最終のデータ取得・最終の評価）は、閉じていても見える', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    for (const id of bandIds) {
      const band = page.getByTestId(`band-${id}`);
      await expect(band.locator('summary')).toBeVisible();
      if (id === 'data-info') {
        await expect(band).not.toHaveAttribute('open', '');
      } else {
        await expect(band).toHaveAttribute('open', '');
      }
    }
    const line = page.getByTestId('dashboard-meta');
    await expect(line).toBeVisible();
    await expect(line).toContainText('最終の評価: 2026/10/09 12:00');
    // 日時は、分まで（秒は示さない）
    await expect(line).not.toContainText('12:00:00');
    // 判定の対象期間は、「期間の評価」の見出しに示す（帯の下の 1 行は、ない）
    await expect(page.getByTestId('evaluated-period-common')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-bands-default');
  });

  test('見出しをクリック・キーボード（Enter・Space）で開閉でき、画面の更新（手動）・期間の切り替えでも、開閉の状態を保つ。再読み込みで、既定に戻る', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);
    const dataInfo = page.getByTestId('band-data-info');
    const current = page.getByTestId('band-current');

    // クリックで開く
    await dataInfo.locator('summary').click();
    await expect(dataInfo).toHaveAttribute('open', '');
    await expect(page.getByTestId('band-data-info-body')).toBeVisible();
    // キーボード: Enter で閉じ、Space で開く
    await current.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(current).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('current-harvestSpeed')).toBeHidden();
    await page.keyboard.press('Space');
    await expect(current).toHaveAttribute('open', '');
    await page.keyboard.press('Enter');
    await expect(current).not.toHaveAttribute('open', '');

    // 手動の更新・期間の切り替えでも、保つ
    await page.getByRole('button', { name: '更新' }).click();
    await page.getByLabel('期間').selectOption({ label: '直近30日' });
    await expect(page).toHaveURL(/periodDays=30$/);
    await expect(page.getByTestId('band-period').getByRole('heading', { level: 2 })).toHaveText(
      '期間の評価（直近30日）',
    );
    await expect(dataInfo).toHaveAttribute('open', '');
    await expect(current).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('band-period')).toHaveAttribute('open', '');

    // 再読み込みで、既定に戻る（ブラウザには記憶しない）
    await page.reload();
    await expect(page.getByTestId('band-data-info')).not.toHaveAttribute('open', '');
    await expect(page.getByTestId('band-current')).toHaveAttribute('open', '');
  });

  test('警告（評価が更新されていない）があっても、「データの情報」の帯は、既定で閉じ、見出し行に、バッジと、囲みの最終のデータ取得・最終の評価が出る。開くと、警告は帯の中のコールアウト（枠・アイコン・背景）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    // 評価が止まって 15 分たつ（評価が更新されていない警告）
    const later = new Date(NOW.getTime() + 15 * 60_000);
    await setClock(request, later);
    await openDashboard(page, '', later);

    const band = page.getByTestId('band-data-info');
    await expect(band).not.toHaveAttribute('open', '');
    const warning = page.getByTestId('evaluation-stale');
    await expect(warning).toBeHidden();
    await expect(
      band.locator('summary').first().getByTestId('data-info-badge-evaluation'),
    ).toBeVisible();
    await openDataInfoBand(page);
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAttribute('role', 'alert');
    // 警告は、帯の中（本文）にあり、帯の外（上）にはない
    await expect(
      band.getByTestId('band-data-info-body').getByTestId('evaluation-stale'),
    ).toBeVisible();
    // コールアウト: 枠・アイコン・警告の背景
    await expect(warning.locator('svg')).toBeVisible();
    expect(await warning.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe(
      '1px',
    );
    const background = await warning.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    // 見出し行: 見出し・バッジ（アイコン＋文言）・囲みの最終のデータ取得／最終の評価
    const summary = band.locator('summary').first();
    await expect(summary.getByRole('heading', { level: 2, name: 'データの情報' })).toBeVisible();
    const badge = summary.getByTestId('data-info-badge-evaluation');
    await expect(badge).toHaveText('評価が更新されていない');
    await expect(badge.locator('svg')).toBeVisible();
    await expect(summary.getByTestId('data-info-badge-stale')).toHaveCount(0);
    const meta = summary.getByTestId('dashboard-meta');
    await expect(meta).toContainText('最終の評価: 2026/10/09 12:00');
    expect(await meta.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('1px');
    // 警告の下に、最終のデータ取得・最終の評価のコールアウト（日時と、更新の仕組みの説明）
    const noteBox = await page.getByTestId('data-info-note-received').boundingBox();
    const warningBox = await warning.boundingBox();
    expect(noteBox?.y ?? 0).toBeGreaterThanOrEqual(
      (warningBox?.y ?? 0) + (warningBox?.height ?? 0),
    );
    await shot(page, testInfo, 'dashboard-bands-warning');
  });

  test('警告が 2 種そろうとき（データが古い・評価が更新されていない）、バッジは 2 つ。コールアウトも 2 つ（古い設備の一覧つき）で、帯の中にある', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await assignPlaceholderPaths(request);
    await seed(request, mixedScenario());
    const later = new Date(NOW.getTime() + 60 * 60_000);
    await setClock(request, later);
    await openDashboard(page, '', later);

    const band = page.getByTestId('band-data-info');
    await expect(band).not.toHaveAttribute('open', '');
    await expect(band.locator('summary .band-badge')).toHaveText([
      '古いデータあり',
      '評価が更新されていない',
    ]);
    await openDataInfoBand(page);
    await expect(band.locator('.data-info-callouts > .notice-warning')).toHaveCount(2);
    await expect(band.locator('.data-info-callouts [role="alert"]')).toHaveCount(2);
    await expect(band.getByTestId('stale-equipment-details')).toBeVisible();
    // 帯の外には、警告がない
    await expect(page.locator('main [role="alert"]')).toHaveCount(2);
    await shot(page, testInfo, 'dashboard-bands-warnings-both');
  });

  test('見出し行の囲み（最終のデータ取得／最終の評価）は、警告がなくても、帯が閉じていても見える', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    const band = page.getByTestId('band-data-info');
    await expect(band).not.toHaveAttribute('open', '');
    await expect(band.locator('summary .band-badge')).toHaveCount(0);
    const meta = page.getByTestId('dashboard-meta');
    await expect(meta).toBeVisible();
    expect(await meta.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('1px');
  });

  test('画面幅 600px 未満では、見出し行の囲み（最終のデータ取得・最終の評価）を隠し、600px 以上では見せる。警告のバッジは、隠さない。区画を開くと、日時は、コールアウトで見える', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await assignPlaceholderPaths(request);
    await seed(request, mixedScenario());
    // データが古い・評価が更新されていない（警告 2 種）にする
    const later = new Date(NOW.getTime() + 60 * 60_000);
    await setClock(request, later);
    await openDashboard(page, '', later);
    const meta = page.getByTestId('dashboard-meta');
    const band = page.getByTestId('band-data-info');

    await page.setViewportSize({ width: 600, height: 800 });
    await expect(meta).toBeVisible();

    await page.setViewportSize({ width: 599, height: 800 });
    await expect(meta).toBeHidden();
    // 警告のバッジは、隠さない（閉じたまま、警告に気づく手段）
    await expect(band).not.toHaveAttribute('open', '');
    await expect(band.locator('summary .band-badge')).toHaveText([
      '古いデータあり',
      '評価が更新されていない',
    ]);
    await expect(band.locator('summary .band-badge').first()).toBeVisible();

    await page.setViewportSize({ width: 375, height: 800 });
    await expect(meta).toBeHidden();
    await expect(band.locator('summary .band-badge').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    // 開くと、日時は、コールアウトで見える（見出し行の囲みを隠しても、日時が分かる）
    await openDataInfoBand(page);
    await expect(page.getByTestId('data-info-note-received-value')).toBeVisible();
    await expect(page.getByTestId('data-info-note-evaluated-value')).toHaveText('2026/10/09 12:00');
    await expect(page.getByTestId('data-info-note-evaluated')).toHaveClass(/notice-info/);
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-data-info-375');

    // 広い幅に戻ると、囲みは見える
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(meta).toBeVisible();
  });

  test('スマートフォン幅（375px）でも、帯の見出し行が、ページの幅に収まり、横スクロールが出ない（開いたときも）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 375, height: 800 });
    await openDashboard(page);
    await openDataInfoBand(page);

    for (const id of bandIds) {
      const box = await page.getByTestId(`band-${id}`).boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    }
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-bands-375');
  });
});

test.describe('「収穫の情報」の帯（ADR-0028 の D-3）', () => {
  /** 5 日分の収穫数（日ごとの値は、3 日以上あれば、今月の見込みを出せる）。値そのものは、確かめない。 */
  const fiveDays = {
    series: [
      {
        equipmentId: ROBOT,
        itemKey: 'harvestCount',
        from: daysAgo(5),
        to: hoursAgo(1),
        intervalMinutes: 60,
        value: 10,
      },
    ],
  };

  test('記録のあるロボットがいるとき、本日・今月の収穫量のタイルと、今月の見込みが出る。「データの情報」「推奨アクション」の下・「現在」の上に置かれる。見出しで開閉できる', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, fiveDays);
    await openDashboard(page);

    const band = page.getByTestId('band-harvest');
    await expect(band.getByRole('heading', { level: 2, name: '収穫の情報' })).toBeVisible();
    await expect(band).toHaveAttribute('open', '');
    const today = band.getByTestId('harvest-today');
    const month = band.getByTestId('harvest-month');
    await expect(today).toContainText('本日の収穫量');
    await expect(month).toContainText('今月の収穫量');
    await expect(band.getByTestId('harvest-today-value')).toHaveText(/^[\d,]+$/);
    await expect(band.getByTestId('harvest-month-value')).toHaveText(/^[\d,]+$/);
    await expect(month.getByTestId('harvest-forecast')).toHaveText(
      /^今月の見込み [\d,]+ 個（直近 7 日の日平均が続いた場合）$/,
    );
    // 「推奨アクション」の下、「現在」の上（「状態の見かた」は、ない）
    const actions = await page.getByTestId('band-actions').boundingBox();
    const bandBox = await band.boundingBox();
    const currentBand = await page.getByTestId('band-current').boundingBox();
    expect(bandBox?.y ?? 0).toBeGreaterThanOrEqual((actions?.y ?? 0) + (actions?.height ?? 0) - 1);
    expect(currentBand?.y ?? 0).toBeGreaterThanOrEqual(
      (bandBox?.y ?? 0) + (bandBox?.height ?? 0) - 1,
    );
    await shot(page, testInfo, 'dashboard-harvest');

    // 見出しを押すと、閉じる・開く
    await band.locator('summary').click();
    await expect(band).not.toHaveAttribute('open', '');
    await expect(today).toBeHidden();
    await band.locator('summary').click();
    await expect(band).toHaveAttribute('open', '');
    await expect(today).toBeVisible();
  });

  test('記録がまだないとき、値は「—」（0 ではない）で、本日には記録がない旨が出る。見込みは、データが足りない旨', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await openDashboard(page);

    const band = page.getByTestId('band-harvest');
    await expect(band.getByTestId('harvest-today-value')).toHaveText('—');
    await expect(band.getByTestId('harvest-month-value')).toHaveText('—');
    await expect(band.getByTestId('harvest-today-empty')).toHaveText('本日の記録がありません。');
    await expect(band.getByTestId('harvest-forecast')).toHaveText(
      '今月の見込み —（データが足りないため）',
    );
    // 記録が 1 日もないときは、ミニ棒グラフを出さない（アイコンは出る）
    await expect(band.getByTestId('harvest-today-chart')).toHaveCount(0);
    await expect(band.getByTestId('harvest-month-chart')).toHaveCount(0);
    await expect(band.locator('.harvest-tile-head svg')).toHaveCount(2);
  });

  test('各タイルに、アイコンと、ミニ棒グラフ（本日: 直近 7 日、今月: 今月の日。今日まで）が出る。今日の棒は、色に加えて、ラベル「今日」でも強調され、数値の文字の説明（表）がある', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, fiveDays);
    await openDashboard(page);

    const band = page.getByTestId('band-harvest');
    await expect(band.getByTestId('harvest-today').locator('.harvest-tile-head svg')).toBeVisible();
    await expect(band.getByTestId('harvest-month').locator('.harvest-tile-head svg')).toBeVisible();

    const week = band.getByTestId('harvest-today-chart');
    const monthChart = band.getByTestId('harvest-month-chart');
    await expect(week).toBeVisible();
    await expect(monthChart).toBeVisible();
    await expect(week.getByText('直近 7 日の日ごとの収穫数').first()).toBeVisible();
    await expect(monthChart.getByText('今月の日ごとの収穫数').first()).toBeVisible();
    // 記録のある日だけ棒（5 日分のデータ。10/4〜10/9 の 6 日）。今日の棒は 1 本で、ラベル「今日」がある
    await expect(week.locator('svg rect.harvest-bar')).toHaveCount(6);
    await expect(monthChart.locator('svg rect.harvest-bar')).toHaveCount(6);
    for (const chart of [week, monthChart]) {
      await expect(chart.locator('rect.harvest-bar-today')).toHaveCount(1);
      await expect(chart.locator('.harvest-chart-label-today')).toContainText('今日');
    }
    await expect(week.locator('.harvest-chart-labels > span')).toHaveText([
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '今日',
    ]);
    await expect(monthChart.locator('.harvest-chart-labels > span')).toHaveText([
      '10/1',
      '今日 10/9',
    ]);
    // 数値の文字の説明（読み上げ用の表）: 日付と数。記録のない日は「記録なし」
    const weekTable = week.getByRole('table', { name: '直近 7 日の日ごとの収穫数' });
    await expect(weekTable.getByRole('row')).toHaveCount(1 + 7);
    await expect(weekTable.getByRole('row').nth(1)).toContainText('10/3');
    await expect(weekTable.getByRole('row').nth(1)).toContainText('記録なし');
    await expect(weekTable.getByRole('row').last()).toContainText('10/9（今日）');
    await expect(weekTable.getByRole('row').last()).toContainText('個');
    await expect(
      monthChart.getByRole('table', { name: '今月の日ごとの収穫数' }).getByRole('row'),
    ).toHaveCount(1 + 9);
    // 棒は、タイルの中に収まる
    for (const [chart, tile] of [
      [week, band.getByTestId('harvest-today')],
      [monthChart, band.getByTestId('harvest-month')],
    ] as const) {
      const tileBox = await tile.boundingBox();
      const svgBox = await chart.locator('svg').boundingBox();
      expect(svgBox?.x ?? -1).toBeGreaterThanOrEqual(tileBox?.x ?? 0);
      expect((svgBox?.x ?? 0) + (svgBox?.width ?? 0)).toBeLessThanOrEqual(
        (tileBox?.x ?? 0) + (tileBox?.width ?? 0),
      );
    }
    await shot(page, testInfo, 'dashboard-harvest-chart');

    // ダークテーマでも、棒・ラベルが読める（色の値は、トークン）
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(week.locator('rect.harvest-bar-today')).toBeVisible();
    await shot(page, testInfo, 'dashboard-harvest-chart-dark');
  });

  test('スマートフォン幅（375px）でも、ミニ棒グラフとラベルが、タイルの幅に収まり、横スクロールが出ない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, fiveDays);
    await page.setViewportSize({ width: 375, height: 800 });
    await openDashboard(page);

    for (const [chartId, tileId] of [
      ['harvest-today-chart', 'harvest-today'],
      ['harvest-month-chart', 'harvest-month'],
    ] as const) {
      const tile = await page.getByTestId(tileId).boundingBox();
      const labels = page.getByTestId(chartId).locator('.harvest-chart-labels > span');
      for (let index = 0; index < (await labels.count()); index += 1) {
        const box = await labels.nth(index).boundingBox();
        expect(box?.x ?? -1).toBeGreaterThanOrEqual((tile?.x ?? 0) - 1);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
          (tile?.x ?? 0) + (tile?.width ?? 0) + 1,
        );
      }
    }
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-harvest-chart-375');
  });

  test('スマートフォン幅（375px）では、2 つのタイルが縦に並び、ページの幅に収まって、横スクロールが出ない。広い幅では、横に並ぶ', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, fiveDays);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);
    const today = page.getByTestId('harvest-today');
    const month = page.getByTestId('harvest-month');
    const wideToday = await today.boundingBox();
    const wideMonth = await month.boundingBox();
    expect(Math.round(wideToday?.y ?? -1)).toBe(Math.round(wideMonth?.y ?? -2));
    expect(wideMonth?.x ?? 0).toBeGreaterThan(wideToday?.x ?? 0);

    await page.setViewportSize({ width: 375, height: 800 });
    const narrowToday = await today.boundingBox();
    const narrowMonth = await month.boundingBox();
    expect(narrowMonth?.y ?? 0).toBeGreaterThan(
      (narrowToday?.y ?? 0) + (narrowToday?.height ?? 0) - 1,
    );
    for (const box of [narrowToday, narrowMonth]) {
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    }
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-harvest-375');
  });

  test('タイルの幅が足りるとき（約 400px 以上）は、収穫量とグラフを横に並べ、足りないときは縦に並べる。画面幅ではなく、タイル自身の幅で切り替わる（コンテナクエリ）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, fiveDays);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDashboard(page);

    /** タイルの中の、収穫量とグラフの並び。グラフが、収穫量の右にあれば横、下にあれば縦。タイルの外にはみ出さない。 */
    const arrangement = async (kind: 'today' | 'month'): Promise<'horizontal' | 'vertical'> => {
      const tile = page.getByTestId(`harvest-${kind}`);
      const tileBox = await tile.boundingBox();
      const valueBox = await tile.getByTestId(`harvest-${kind}-value`).boundingBox();
      const chartBox = await tile.getByTestId(`harvest-${kind}-chart`).boundingBox();
      if (tileBox === null || valueBox === null || chartBox === null) {
        throw new Error('テストの前提: タイル・値・グラフが表示されている');
      }
      expect(
        chartBox.x + chartBox.width,
        `${kind}: グラフがタイルの右端を超えない`,
      ).toBeLessThanOrEqual(tileBox.x + tileBox.width + 1);
      return chartBox.x >= valueBox.x + valueBox.width - 1 ? 'horizontal' : 'vertical';
    };

    // 広い幅（1280px）: タイルは横に 2 つ。タイルの幅は約 490px で、収穫量とグラフが横に並ぶ
    expect(await arrangement('today')).toBe('horizontal');
    expect(await arrangement('month')).toBe('horizontal');
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-harvest-layout-1280');

    // サイドメニューが出ている狭めの幅（1000px）: タイルは横に 2 つのまま、幅が約 350px のため、縦に並ぶ
    await page.setViewportSize({ width: 1000, height: 800 });
    expect(await arrangement('today')).toBe('vertical');
    expect(await arrangement('month')).toBe('vertical');
    await expectNoHorizontalScroll(page);

    // 900px 以下: タイルが縦 1 列（幅いっぱい）になるため、タイルの幅が足りて、再び横に並ぶ
    await page.setViewportSize({ width: 900, height: 800 });
    expect(await arrangement('today')).toBe('horizontal');
    expect(await arrangement('month')).toBe('horizontal');
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-harvest-layout-900');

    // スマートフォン幅（375px）: 縦
    await page.setViewportSize({ width: 375, height: 800 });
    expect(await arrangement('today')).toBe('vertical');
    expect(await arrangement('month')).toBe('vertical');
    await expectNoHorizontalScroll(page);
  });
});

/**
 * 扇形（輪の一部）の中の、実際に当たる点（要素の左上からの位置）。外接する四角形の中心は、輪の穴になることがあるため、格子で探す。
 * 隣の扇形との境界（区切り線）を避けるため、当たる点のうち、中央に近い点を選ぶ。
 */
async function pointInsideSegment(page: Page, status: string): Promise<{ x: number; y: number }> {
  const segment = page.getByTestId(`breakdown-segment-${status}`);
  // 固定のヘッダーの下に隠れないよう、画面の中央へスクロールする（「必要なときだけ」では、ヘッダーの下に残ることがある）
  await segment.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
  });
  const point = await segment.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const steps = 40;
    const hits: { x: number; y: number }[] = [];
    for (let row = 1; row < steps; row += 1) {
      for (let column = 1; column < steps; column += 1) {
        const x = rect.left + (rect.width * column) / steps;
        const y = rect.top + (rect.height * row) / steps;
        if (document.elementFromPoint(x, y) === element) {
          hits.push({ x: x - rect.left, y: y - rect.top });
        }
      }
    }
    return hits[Math.floor(hits.length / 2)] ?? null;
  });
  expect(point, `${status} の扇形の中の点`).not.toBeNull();
  return point ?? { x: 0, y: 0 };
}

test.describe('「期間の評価」の内訳（ドーナツ＋表。ADR-0028 の D-2）', () => {
  test('4 つの状態が混在するとき（正常 2・注意 2・異常 3・不明 3）、ドーナツと表に、件数・割合・総数が出る。不明の扇形だけ、斜線で塗る', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    const breakdown = page.getByTestId('breakdown');
    await expect(breakdown).toBeVisible();
    // 見える見出し（「状態ごとの観点の数」）は、ない。表の名前（読み上げ用）は残る
    await expect(page.getByText('状態ごとの観点の数', { exact: true })).toHaveCount(0);
    await expect(
      breakdown.getByRole('table', { name: '状態ごとの観点の数（全 10 観点）' }),
    ).toBeVisible();
    await expect(breakdown.getByRole('columnheader')).toHaveText(['状態', '件数', '割合', '意味']);
    const expected = [
      ['NORMAL', '正常', '2', '20%', '判断基準を満たしています。'],
      [
        'CAUTION',
        '注意',
        '2',
        '20%',
        '正常ではありませんが、異常ほどではありません。農作業者の確認が望ましい状態です。',
      ],
      ['ERROR', '異常', '3', '30%', '判断基準を満たしていません。農作業者の対応が必要です。'],
      ['UNKNOWN', '不明', '3', '30%', '評価に必要なデータが足りず、評価できません。'],
    ] as const;
    for (const [status, label, count, share, meaning] of expected) {
      const row = page.getByTestId(`breakdown-${status}`);
      await expect(row.locator('th')).toHaveText(label);
      await expect(row.locator('td')).toHaveText([count, share, meaning]);
      await expect(row.locator('th svg.icon')).toBeVisible();
    }
    // ドーナツ: 中央に総数と「観点」。SVG は読み上げの対象外。不明だけ斜線のパターン
    await expect(page.getByTestId('breakdown-donut')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByTestId('breakdown-total')).toHaveText('10');
    await expect(page.getByTestId('breakdown-total-unit')).toHaveText('観点');
    await expect(breakdown.locator('[data-testid^="breakdown-segment-"]')).toHaveCount(4);
    await expect(page.getByTestId('breakdown-segment-UNKNOWN')).toHaveAttribute('fill', /^url\(#/);
    await expect(page.getByTestId('breakdown-segment-NORMAL')).not.toHaveAttribute('fill', /.+/);
    // 吹き出しは、はじめは出ていない
    await expect(page.locator('[data-testid^="breakdown-popover-"]')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-breakdown');
  });

  test('キーボード: Tab の停止点は、表の行だけ（扇形は、停止点ではない）。行にフォーカスすると、その状態の観点名だけが吹き出しに出て、Esc で閉じる', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    // 扇形は、フォーカスできない
    await expect(page.getByTestId('breakdown-donut').locator('[tabindex]')).toHaveCount(0);
    await expect(page.getByTestId('breakdown-UNKNOWN')).toHaveAttribute('tabindex', '0');

    await page.getByTestId('breakdown-NORMAL').focus();
    await expect(page.getByTestId('breakdown-popover-NORMAL').locator('li')).toHaveText([
      '収穫精度',
      'メンテナンス性',
    ]);
    // Tab で、次の行（注意）へ。前の吹き出しは閉じ、リンクではない（一覧だけ）
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('breakdown-CAUTION')).toBeFocused();
    await expect(page.locator('[data-testid^="breakdown-popover-"]')).toHaveCount(1);
    await expect(page.getByTestId('breakdown-popover-CAUTION').locator('li')).toHaveText([
      '収穫速度',
      '安全性',
    ]);
    await expect(page.getByTestId('breakdown-popover-CAUTION').locator('a, button')).toHaveCount(0);
    // Esc で閉じる（フォーカスは、行に残る）
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('breakdown-popover-CAUTION')).toHaveCount(0);
    await expect(page.getByTestId('breakdown-CAUTION')).toBeFocused();
    // 行の説明（読み上げ用）は、閉じていても、観点名を持つ
    const describedBy = await page
      .getByTestId('breakdown-UNKNOWN')
      .getAttribute('aria-describedby');
    await expect(page.locator(`[id="${describedBy ?? ''}"]`)).toHaveText(
      '該当する観点: 操作性、コスト効率、満足度',
    );
  });

  test('データがなく、10 観点とも不明のとき: 0 件の状態も、行は残り、吹き出しは「該当なし」。全観点が同じ状態のため、完全な輪 1 つ', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await openDashboard(page);

    await expect(page.getByTestId('breakdown-total')).toHaveText('10');
    await expect(page.getByTestId('breakdown-UNKNOWN').locator('td.breakdown-number')).toHaveText([
      '10',
      '100%',
    ]);
    for (const status of ['NORMAL', 'CAUTION', 'ERROR']) {
      await expect(
        page.getByTestId(`breakdown-${status}`).locator('td.breakdown-number'),
      ).toHaveText(['0', '0%']);
      await expect(page.getByTestId(`breakdown-segment-${status}`)).toHaveCount(0);
    }
    await expect(page.locator('[data-testid^="breakdown-segment-"]')).toHaveCount(1);
    await expect(page.getByTestId('breakdown-segment-UNKNOWN')).toHaveAttribute(
      'fill-rule',
      'evenodd',
    );
    await page.getByTestId('breakdown-ERROR').focus();
    await expect(page.getByTestId('breakdown-popover-ERROR')).toHaveText('該当なし');
  });

  test('マウス: 扇形にホバーすると、同じ状態の吹き出しが開き、行も強調される。吹き出しの上へ動かしても消えず、離れると消える', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    await page
      .getByTestId('breakdown-segment-ERROR')
      .hover({ position: await pointInsideSegment(page, 'ERROR') });

    const popover = page.getByTestId('breakdown-popover-ERROR');
    await expect(popover.locator('li')).toHaveText(['環境適応性', 'データ活用度合い', '耐久性']);
    await expect(page.getByTestId('breakdown-ERROR')).toHaveClass(/is-active/);
    await expect(page.getByTestId('breakdown-segment-ERROR')).toHaveClass(/is-active/);
    await expect(page.getByTestId('breakdown')).toHaveAttribute('data-active', 'ERROR');

    // 吹き出しの上へ動かしても、消えない（WCAG 1.4.13）
    await popover.hover();
    await page.waitForTimeout(600);
    await expect(popover).toBeVisible();

    // 離れると、消える
    await page.mouse.move(0, 0);
    await expect(popover).toHaveCount(0);
    await expect(page.getByTestId('breakdown')).not.toHaveAttribute('data-active', /.+/);

    // 行にホバーしても、同じ吹き出しで、扇形も強調される。Esc で（マウスを動かさずに）閉じる
    await page.getByTestId('breakdown-CAUTION').hover();
    await expect(page.getByTestId('breakdown-segment-CAUTION')).toHaveClass(/is-active/);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('breakdown-popover-CAUTION')).toHaveCount(0);
  });

  test('広い幅（1280px）では、ドーナツが左・表が右。直径は約 160px', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 1280, height: 900 });
    await openDashboard(page);

    const donut = await page.getByTestId('breakdown-donut').boundingBox();
    const table = await page.locator('.breakdown-table').boundingBox();
    expect(Math.round(donut?.width ?? 0)).toBe(160);
    expect(Math.round(donut?.height ?? 0)).toBe(160);
    expect(table?.x ?? 0).toBeGreaterThan((donut?.x ?? 0) + (donut?.width ?? 0) - 1);
    // 表は、残りの幅いっぱいに広がる（右側に、余白が残らない）。意味の列は、折り返さずに読める幅
    const root = await page.getByTestId('breakdown').boundingBox();
    const rightGap = (root?.x ?? 0) + (root?.width ?? 0) - ((table?.x ?? 0) + (table?.width ?? 0));
    expect(rightGap).toBeLessThanOrEqual(17);
    expect(table?.width ?? 0).toBeGreaterThan(600);
    await page.getByTestId('breakdown-ERROR').focus();
    await expect(page.getByTestId('breakdown-popover-ERROR')).toBeVisible();
    await shot(page, testInfo, 'dashboard-breakdown-1280');
  });

  for (const width of [900, 375]) {
    test(`狭い幅（${String(width)}px）では、ドーナツが上・表が下の縦並びで、横スクロールが出ない。吹き出しは、行の下に出て、画面からはみ出さない`, async ({
      page,
      request,
    }, testInfo) => {
      await prepare(request);
      await seed(request, mixedScenario());
      await page.setViewportSize({ width, height: 900 });
      await openDashboard(page);

      const donut = await page.getByTestId('breakdown-donut').boundingBox();
      const table = await page.locator('.breakdown-table').boundingBox();
      expect(table?.y ?? 0).toBeGreaterThan((donut?.y ?? 0) + (donut?.height ?? 0) - 1);
      expect(table?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((table?.x ?? 0) + (table?.width ?? 0)).toBeLessThanOrEqual(width);
      await expectNoHorizontalScroll(page);
      // 意味の列は、折り返して、画面の中で読める（切れない・はみ出さない）
      for (const status of ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN']) {
        const meaning = await page.getByTestId(`breakdown-meaning-${status}`).boundingBox();
        expect(meaning?.width ?? 0).toBeGreaterThan(60);
        expect(meaning?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((meaning?.x ?? 0) + (meaning?.width ?? 0)).toBeLessThanOrEqual(width);
      }

      // 行をクリック（タップ）して開く。吹き出しは、行の下で、画面の中
      const row = page.getByTestId('breakdown-UNKNOWN');
      await row.click();
      const popover = page.getByTestId('breakdown-popover-UNKNOWN');
      await expect(popover).toBeVisible();
      const rowBox = await row.boundingBox();
      const box = await popover.boundingBox();
      expect(box?.y ?? 0).toBeGreaterThanOrEqual((rowBox?.y ?? 0) + (rowBox?.height ?? 0) - 1);
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      await expectNoHorizontalScroll(page);
      await shot(page, testInfo, `dashboard-breakdown-${String(width)}`);
    });
  }
});

test.describe('「期間の評価」の内訳: タッチ操作（タップ）', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 900 } });

  test('行のタップで開き、もう一度で閉じる。扇形のタップでも開く。外側のタップで閉じる', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);

    const row = page.getByTestId('breakdown-UNKNOWN');
    const popover = page.getByTestId('breakdown-popover-UNKNOWN');
    await row.tap();
    await expect(popover).toBeVisible();
    await row.tap();
    await expect(popover).toHaveCount(0);

    await page
      .getByTestId('breakdown-segment-ERROR')
      .tap({ position: await pointInsideSegment(page, 'ERROR') });
    await expect(page.getByTestId('breakdown-popover-ERROR')).toBeVisible();

    await page.getByRole('heading', { level: 1 }).tap();
    await expect(page.locator('[data-testid^="breakdown-popover-"]')).toHaveCount(0);
  });
});

test.describe('推奨アクションの帯（ADR-0028 の D-2。「対応の結果を記録する」を外し、カードの診断・推奨アクションを帯に集約）', () => {
  /** 帯の項目の、推奨アクションの文（前置きなし）。 */
  const actionText = (page: Page, viewpointId: string) =>
    page.getByTestId(`action-${viewpointId}`).locator('.action-item-text');

  test('異常・注意の観点だけが（重点観点でなくても）、異常 → 注意 → 表示順に項目になる。「データの情報」の下・「収穫の情報」「現在」の上。項目は、選んだ評価（現在・期間）の推奨アクションと、状態・ラベルを持つ。「対応の結果を記録する」は、ない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // 収穫精度＝正常、収穫速度＝注意、環境適応性＝異常（現在・期間とも）、安全性＝注意、データ活用度合い＝異常、耐久性＝異常（そのほかは、正常または不明）
    await seed(request, mixedScenario());
    await openDashboard(page);

    const band = page.getByTestId('band-actions');
    await expect(band.getByRole('heading', { level: 2, name: '推奨アクション' })).toBeVisible();
    await expect(band).toHaveAttribute('open', '');
    await expect(band.getByRole('listitem')).toHaveCount(5);
    // 並び順: 異常（環境適応性・データ活用度合い・耐久性。表示順）→ 注意（収穫速度・安全性。表示順）。正常の収穫精度・メンテナンス性は、項目にならない
    expect(
      await band
        .getByRole('listitem')
        .evaluateAll((items) => items.map((item) => item.getAttribute('data-testid'))),
    ).toEqual([
      'action-environmentalAdaptability',
      'action-dataUtilization',
      'action-durability',
      'action-harvestSpeed',
      'action-safety',
    ]);
    await expect(page.getByTestId('action-harvestAccuracy')).toHaveCount(0);
    await expect(page.getByTestId('actions-empty')).toHaveCount(0);

    // 異常の項目: 現在も期間も異常なので「現在」。推奨アクションは、観点の詳細の「現在」の文と同じ。左の線・塗りは、状態の色のクラス
    const environment = page.getByTestId('action-environmentalAdaptability');
    await expect(environment.locator('.status-badge')).toContainText('異常');
    await expect(environment.locator('.action-item-scope')).toHaveText('現在');
    // 1 行目の並び: 状態バッジ → アイコン → 観点名 → 評価のラベル（丸いタグ）
    const head = environment.locator('.action-item-head');
    await expect(head.locator(':scope > *').first()).toHaveClass(/status-badge/);
    await expect(environment.locator('.action-item-scope')).toHaveClass(/\btag\b/);
    const lefts = await Promise.all(
      [
        '.status-badge',
        'svg[data-icon^="viewpoint-"]',
        '.action-item-link',
        '.action-item-scope',
      ].map(async (selector) => (await head.locator(selector).first().boundingBox())?.x ?? -1),
    );
    expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
    expect(lefts.every((left) => left >= 0)).toBe(true);
    await expect(environment).toHaveClass(/status-border-error/);
    await expect(environment).not.toContainText('推奨アクション:');
    const environmentText =
      (await actionText(page, 'environmentalAdaptability').textContent()) ?? '';
    expect(environmentText).toContain('対応が必要な状態です。');
    // 項目に、「対応の結果を記録する」はない（観点の詳細に残る）。項目のリンクは、観点名の 1 つだけ
    await expect(band.getByRole('link', { name: '対応の結果を記録する' })).toHaveCount(0);
    await expect(environment.getByRole('link')).toHaveCount(1);
    // カードには、推奨アクション・診断メッセージを出さない
    await expect(
      dashboardCurrent(page, 'environmentalAdaptability').locator('.action'),
    ).toHaveCount(0);
    await expect(dashboardPeriod(page, 'environmentalAdaptability').locator('.action')).toHaveCount(
      0,
    );
    // 注意の項目
    const speed = page.getByTestId('action-harvestSpeed');
    await expect(speed.locator('.status-badge')).toContainText('注意');
    await expect(speed).toHaveClass(/status-border-caution/);
    // 設備が 1 つだけの観点は、「対象: 設備名」を示さない
    await expect(band).not.toContainText('対象:');

    // 位置: 「データの情報」の下、「現在」の上（「状態の見かた」は、ない）
    const dataInfo = await page.getByTestId('band-data-info').boundingBox();
    const bandBox = await band.boundingBox();
    const currentBand = await page.getByTestId('band-current').boundingBox();
    expect(bandBox?.y ?? 0).toBeGreaterThanOrEqual(
      (dataInfo?.y ?? 0) + (dataInfo?.height ?? 0) - 1,
    );
    expect(currentBand?.y ?? 0).toBeGreaterThanOrEqual(
      (bandBox?.y ?? 0) + (bandBox?.height ?? 0) - 1,
    );
    await shot(page, testInfo, 'dashboard-actions');
  });

  test('「現在」が正常で「期間の評価」が注意のときは、「期間の評価」の項目になる。現在が異常で期間が注意のときは、「現在」（悪い方）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    // 2日前: 36℃、直近: 20℃ → 現在は正常、期間（既定の 30 日）の平均 28℃ は注意
    await seed(
      request,
      merge(environmentData({ temperature: 36 }, 48), environmentData({ temperature: 20 }, 1)),
    );
    await openDashboard(page);

    const item = page.getByTestId('action-environmentalAdaptability');
    await expect(
      dashboardCurrent(page, 'environmentalAdaptability').locator('.status-badge'),
    ).toContainText('正常');
    await expect(item.locator('.status-badge')).toContainText('注意');
    await expect(item.locator('.action-item-scope')).toHaveText('期間の評価');
    // 推奨アクションは、注意の文（観点の詳細の「期間の評価」の文と同じ）
    const periodText = (await actionText(page, 'environmentalAdaptability').textContent()) ?? '';
    expect(periodText).toContain('確認が望ましい状態です。');
    await item.getByRole('link', { name: '環境適応性' }).click();
    await expect(page.getByTestId('recommended-action')).toContainText(periodText);
    await page.keyboard.press('Escape');

    // 2日前: 20℃、直近: 40℃ → 現在は異常、期間は注意（悪い方の「現在」）
    await prepare(request);
    await seed(
      request,
      merge(environmentData({ temperature: 20 }, 48), environmentData({ temperature: 40 }, 1)),
    );
    await openDashboard(page);

    await expect(item.locator('.status-badge')).toContainText('異常');
    await expect(item.locator('.action-item-scope')).toHaveText('現在');
    const currentText = (await actionText(page, 'environmentalAdaptability').textContent()) ?? '';
    expect(currentText).toContain('対応が必要な状態です。');
    await item.getByRole('link', { name: '環境適応性' }).click();
    await expect(page.getByTestId('current-recommended-action')).toContainText(currentText);
  });

  test('ロボットが複数台のとき、悪いロボットの名前を、「対象: 収穫ロボット2」と示す（診断メッセージの先頭の設備名は、観点の詳細で読む）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await apiOk(request, 'POST', '/equipment', {
      equipmentId: 'ROBOT-02',
      equipmentType: 'ROBOT',
      name: '収穫ロボット2',
      facilityId: HOUSE_ID,
      externalId: 'ROBOT-SAMPLE-02',
    });
    // ロボット 2 が転倒し、その 1 分後に、ロボット 1 が収穫中（累積値の比は、どちらも正常）
    const cumulative = (equipmentId: string, observedAt: string, statusCode: string) => [
      { equipmentId, itemKey: 'harvestOperatingHours', observedAt, value: 1 },
      { equipmentId, itemKey: 'travelStoppedHours', observedAt, value: 0.04 },
      { equipmentId, itemKey: 'harvestCount', observedAt, value: 100 },
      { equipmentId, itemKey: 'statusCode', observedAt, value: statusCode },
    ];
    await seed(request, {
      observations: [
        ...cumulative('ROBOT-02', hoursAgo(1.02), 'FALLEN'),
        ...cumulative(ROBOT, hoursAgo(1), 'HARVESTING'),
      ],
    });
    await openDashboard(page);

    const item = page.getByTestId('action-harvestSpeed');
    await expect(item.locator('.status-badge')).toContainText('異常');
    await expect(item.locator('.action-item-target')).toHaveText('対象: 収穫ロボット2');
    // 診断メッセージは、カードに出さず、観点の詳細（ドロワー）で読む
    await expect(dashboardCurrent(page, 'harvestSpeed').locator('.diagnostic')).toHaveCount(0);
    await item.getByRole('link', { name: '収穫速度' }).click();
    await expect(
      page.getByRole('dialog', { name: '収穫速度の詳細' }).getByTestId('diagnosis'),
    ).toContainText('（収穫ロボット2）');
    await page.keyboard.press('Escape');
    await shot(page, testInfo, 'dashboard-actions-equipment');
  });

  test('項目のどこを押しても、観点の詳細（ドロワー）が開く。項目のリンクは、観点名の 1 つだけ（「対応の結果を記録する」は、観点の詳細で行う）。Tab の順は、観点名 → 次の項目の観点名', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page, '?periodDays=30');
    const item = page.getByTestId('action-environmentalAdaptability');
    const box = await item.boundingBox();
    expect(box).not.toBeNull();

    // 項目の、文字のない余白（右上の角）を押しても、観点名のリンクが押される
    await item.click({ position: { x: (box?.width ?? 0) - 6, y: 6 } });
    await expect(page).toHaveURL(/\/\?viewpoint=environmentalAdaptability&periodDays=30$/);
    await expect(page.getByRole('dialog', { name: '環境適応性の詳細' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/\?periodDays=30$/);

    // 推奨アクションの文を押しても、同じ
    // （文字の上は、観点名のリンクの疑似要素が覆っている。Playwright の click は、覆われた要素を押さないため、座標で押す）
    const textBox = await actionText(page, 'harvestSpeed').boundingBox();
    await page.mouse.click(
      (textBox?.x ?? 0) + (textBox?.width ?? 0) / 2,
      (textBox?.y ?? 0) + (textBox?.height ?? 0) / 2,
    );
    await expect(page).toHaveURL(/\/\?viewpoint=harvestSpeed&periodDays=30$/);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/\?periodDays=30$/);

    // Tab の順: 帯の見出し → 観点名 → 次の項目の観点名（項目に、観点名のほかのリンクはない）
    await expect(item.getByRole('link')).toHaveCount(1);
    await page.getByTestId('band-actions').locator('summary').focus();
    await page.keyboard.press('Tab');
    await expect(item.getByRole('link', { name: '環境適応性' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      page.getByTestId('action-dataUtilization').getByRole('link', { name: 'データ活用度合い' }),
    ).toBeFocused();
    // 帯の中に、データ入力へのリンク（「対応の結果を記録する」）はない
    await expect(
      page.getByTestId('band-actions').getByRole('link', { name: '対応の結果を記録する' }),
    ).toHaveCount(0);
    await expect(page.getByTestId('band-actions').locator('a[href^="/data-entry"]')).toHaveCount(0);
  });

  test('開閉できる。画面の更新・期間の切り替えでも、開閉の状態を保つ。再読み込みで、既定（開）に戻る', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);
    const band = page.getByTestId('band-actions');
    const item = page.getByTestId('action-environmentalAdaptability');

    await band.locator('summary').click();
    await expect(band).not.toHaveAttribute('open', '');
    await expect(item).toBeHidden();
    await page.getByRole('button', { name: '更新' }).click();
    await page.getByLabel('期間').selectOption({ label: '直近30日' });
    await expect(page).toHaveURL(/periodDays=30$/);
    await expect(band).not.toHaveAttribute('open', '');
    await band.locator('summary').click();
    await expect(band).toHaveAttribute('open', '');
    await expect(item).toBeVisible();

    await band.locator('summary').click();
    await page.reload();
    await expect(page.getByTestId('band-actions')).toHaveAttribute('open', '');
  });

  test('異常・注意の観点がないとき（0 件）は、帯を残し、「対応が必要な観点はありません」で始まる 1 行を示す（項目はない）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // データがなく、全観点が不明（異常・注意の観点がない）。0 件で、不明の観点がない状態は、単体テストで確かめる
    await seed(request, {});
    await openDashboard(page);

    const empty = page.getByTestId('actions-empty');
    await expect(page.getByTestId('band-actions').getByRole('heading', { level: 2 })).toHaveText(
      '推奨アクション',
    );
    await expect(empty).toHaveText(/^対応が必要な観点はありません/);
    await expect(empty).toContainText('判定できていない観点');
    await expect(empty.locator('svg')).toBeVisible();
    await expect(page.getByTestId('band-actions').getByRole('listitem')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-actions-empty');
  });

  test('0 件で、判定できていない観点（不明）があるときは、同じ行の末尾に、全観点のうちの不明の観点名を、表示順に添える。不明の観点は、項目にしない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // データがなく、10 観点すべてが不明
    await seed(request, {});
    await openDashboard(page);

    await expect(page.getByTestId('actions-empty')).toHaveText(
      '対応が必要な観点はありません（判定できていない観点: 収穫精度・収穫速度・環境適応性・操作性・メンテナンス性・コスト効率・安全性・データ活用度合い・耐久性・満足度）。',
    );
    await expect(page.getByTestId('band-actions').getByRole('listitem')).toHaveCount(0);
    await shot(page, testInfo, 'dashboard-actions-empty-unknown');
  });

  test('スマートフォン幅（375px）では、項目（1 行目と推奨アクションの文）が、ページの幅に収まって、横スクロールが出ない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await openDashboard(page);
    const item = page.getByTestId('action-environmentalAdaptability');

    await page.setViewportSize({ width: 375, height: 800 });
    await expect(item).toBeVisible();

    const narrowHead = await item.locator('.action-item-head').boundingBox();
    const narrowText = await actionText(page, 'environmentalAdaptability').boundingBox();
    const narrowItem = await item.boundingBox();
    // 推奨アクションの文は、1 行目の下
    expect(narrowText?.y ?? 0).toBeGreaterThanOrEqual(
      (narrowHead?.y ?? 0) + (narrowHead?.height ?? 0) - 1,
    );
    for (const box of [narrowItem, narrowHead, narrowText]) {
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    }
    await expectNoHorizontalScroll(page);
    await shot(page, testInfo, 'dashboard-actions-375');
  });
});

test.describe('「収穫の情報」のグラフ: ツールチップ（日ごとの収穫数）', () => {
  /** 5 日分の収穫数。直近 7 日のうち、最初の 2 日（10/3・10/4）は記録がない。値そのものは、確かめない。 */
  const fiveDays = {
    series: [
      {
        equipmentId: ROBOT,
        itemKey: 'harvestCount',
        from: daysAgo(5),
        to: hoursAgo(1),
        intervalMinutes: 60,
        value: 10,
      },
    ],
  };
  const weekDay = (page: Page, date: string): Locator =>
    page.getByTestId(`harvest-today-chart-day-${date}`);
  const monthDay = (page: Page, date: string): Locator =>
    page.getByTestId(`harvest-month-chart-day-${date}`);

  test('マウス: 列にホバーすると、その日の収穫数が出る（棒のない日の列でも）。今日は「（今日）」。別のグラフの列へ動くと、そちらだけが開く。Esc で閉じる', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, fiveDays);
    await openDashboard(page);

    const weekTooltip = page.getByTestId('harvest-today-chart-tooltip');
    const monthTooltip = page.getByTestId('harvest-month-chart-tooltip');
    await expect(weekTooltip).toHaveCount(0);

    // 記録のない日（棒がない）も、列の中央にホバーすれば出る
    await weekDay(page, '2026-10-03').hover();
    await expect(weekTooltip).toBeVisible();
    await expect(weekTooltip).toHaveText('10/3記録なし');

    await weekDay(page, '2026-10-09').hover();
    await expect(weekTooltip.locator('.harvest-chart-tooltip-date')).toHaveText('10/9（今日）');
    await expect(weekTooltip.locator('.harvest-chart-tooltip-count')).toContainText('個');
    // ツールチップは、画面の中に収まる
    const box = await weekTooltip.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1280);
    await shot(page, testInfo, 'dashboard-harvest-tooltip');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(weekTooltip).toBeVisible();
    await shot(page, testInfo, 'dashboard-harvest-tooltip-dark');
    await page.emulateMedia({ colorScheme: 'light' });

    // 今月のグラフの列へ動くと、直近 7 日のグラフのツールチップは閉じる（同時に 1 つ）
    await monthDay(page, '2026-10-09').hover();
    await expect(monthTooltip).toBeVisible();
    await expect(weekTooltip).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(monthTooltip).toHaveCount(0);
  });

  test('キーボードでは開かない: 列は Tab の停止点ではなく、読み上げ用の表は、そのまま（ツールチップは、読み上げの対象にならない）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, fiveDays);
    await openDashboard(page);

    const week = page.getByTestId('harvest-today-chart');
    await expect(week.locator('.harvest-chart-hit[tabindex]')).toHaveCount(0);
    await weekDay(page, '2026-10-09').hover();
    const tooltip = page.getByTestId('harvest-today-chart-tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator('xpath=ancestor-or-self::*[@aria-hidden="true"]')).not.toHaveCount(
      0,
    );
    await expect(
      week.getByRole('table', { name: '直近 7 日の日ごとの収穫数' }).getByRole('row'),
    ).toHaveCount(1 + 7);
  });
});

test.describe('「収穫の情報」のグラフ: ツールチップ（タッチ操作）', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 900 } });

  test('列のタップで開き、同じ列をもう一度タップで閉じる。別の列のタップで移る。外側のタップで閉じる。狭い幅でも、画面の中に収まる', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, {
      series: [
        {
          equipmentId: ROBOT,
          itemKey: 'harvestCount',
          from: daysAgo(5),
          to: hoursAgo(1),
          intervalMinutes: 60,
          value: 10,
        },
      ],
    });
    await openDashboard(page);

    const tooltip = page.getByTestId('harvest-today-chart-tooltip');
    const first = page.getByTestId('harvest-today-chart-day-2026-10-03');
    const today = page.getByTestId('harvest-today-chart-day-2026-10-09');

    await first.tap();
    await expect(tooltip).toHaveText('10/3記録なし');
    await today.tap();
    await expect(tooltip.locator('.harvest-chart-tooltip-date')).toHaveText('10/9（今日）');
    const box = await tooltip.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    await expectNoHorizontalScroll(page);

    await today.tap();
    await expect(tooltip).toHaveCount(0);

    await first.tap();
    await expect(tooltip).toBeVisible();
    await page.getByRole('heading', { level: 1 }).tap();
    await expect(tooltip).toHaveCount(0);

    // スクリーンショットは、最後に撮る（全体の撮影で、レイアウトが変わると、ブラウザが、前のマウスの位置で、ホバーを再計算して、別の日を開くことがあるため）
    await today.tap();
    await expect(tooltip).toBeVisible();
    await shot(page, testInfo, 'dashboard-harvest-tooltip-375');
  });
});
