/**
 * UC-02 診断結果と根拠のメトリクスを確認する（SC-03。FR-5.2、FR-5.5、FR-6.4 / NFR-7.2）。
 *
 * ユースケースシナリオ（use-cases.md）:
 *   基本フロー  1. 農作業者が、評価観点を選ぶ
 *               2. システムが、その観点の診断結果と、根拠となるメトリクスを表示する
 *               3. 農作業者が、メトリクスの良否を確認する
 *   代替フロー  メトリクスの算出に必要なデータが欠けている場合は、診断できない旨と欠けている項目を表示する
 *
 * 値の同値分割: 観点（10観点）× ステータス（正常・注意・異常・不明）、閾値の境界値（上限型・下限型・範囲型）、
 * 複数指標（最も悪い判定）、一部の指標のみ、算出不能（分母 0）、ステータスコード（名称）、視点（短期・長期）と期間、
 * 設備の種別。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { expandPanel, gotoAuthenticated, loginViaUi } from './support/helpers.ts';
import {
  ROBOT,
  costEfficiencyData,
  dataUtilizationData,
  durabilityData,
  environmentData,
  harvestAccuracyBoundary,
  harvestAccuracyData,
  harvestSpeedData,
  hoursAgo,
  maintainabilityData,
  merge,
  mixedScenario,
  operabilityData,
  prepare,
  safetyData,
  seed,
  shot,
  travelStoppedBoundary,
  type Level,
  type SeedBody,
} from './support/viewpoint-scenarios.ts';

async function openDetail(page: Page, viewpointId: string, query = ''): Promise<void> {
  await gotoAuthenticated(page, `/viewpoints/${viewpointId}${query}`);
  await expect(page.getByTestId('diagnosis')).toBeVisible();
}

/**
 * 根拠のメトリクスの1行（値と判定）を確認する。既定は「期間の評価」の列。`scope: 'current'` は「現在」（短期の評価）の列。
 */
async function expectMetric(
  page: Page,
  metricId: string,
  expected: { value: string | RegExp; judgement: string },
  scope: 'current' | 'period' = 'period',
): Promise<void> {
  const cell = page.getByTestId(`metric-${scope}-${metricId}`);
  await expect(cell).toBeVisible();
  await expect(cell.locator('.metric-cell-value')).toHaveText(expected.value);
  await expect(cell.locator('.metric-cell-judgement')).toContainText(expected.judgement);
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
/** 「期間の評価」の欄の状態のバッジ。 */
const badge = (page: Page) =>
  page.getByTestId('diagnosis-period').locator('.diagnosis-block-head .status-badge');
/** 「現在」（短期の評価）の欄の状態のバッジ。 */
const currentBadge = (page: Page) =>
  page.getByTestId('diagnosis-current').locator('.diagnosis-block-head .status-badge');

test.describe('基本フロー: 評価観点を選び、診断結果と根拠のメトリクスを確認する', () => {
  test('ダッシュボードで観点を選ぶと、診断結果・根拠のメトリクス・判断基準・推移が表示される。元データの欄はない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.goto('/');
    await loginViaUi(page);

    // 1. 評価観点を選ぶ（環境適応性: 異常）
    await page
      .getByTestId('period-environmentalAdaptability')
      .locator('h3')
      .getByRole('link')
      .click();

    // ダッシュボードの上の右からのドロワーに開く。ここでは、全画面のページで、内容を確認する
    await expect(page.getByRole('dialog', { name: /環境適応性/ })).toBeVisible();
    await page.getByRole('dialog').getByRole('link', { name: 'ページで開く' }).click();
    await expect(page).toHaveURL(/\/viewpoints\/environmentalAdaptability/);

    // 2. その観点の診断結果と、根拠となるメトリクスを表示する
    await expect(heading(page)).toContainText('環境適応性');
    await expect(badge(page)).toContainText('異常');
    await expect(
      page.getByRole('main').getByLabel('対象の設備').locator('option:checked'),
    ).toContainText('ハウス1');
    await expect(badge(page)).toContainText('異常');
    await expect(page.getByTestId('diagnostic-message')).toContainText(
      '環境適応性: 異常。原因: 温度 40.0℃（異常）。',
    );
    await expect(page.getByTestId('recommended-action')).toContainText('対応が必要な状態です');
    await expect(
      page
        .getByTestId('diagnosis-period')
        .getByText('判定の対象期間: 2026/09/09 12:00:00 〜 2026/10/09 12:00:00'),
    ).toBeVisible();
    // 3. メトリクスの良否を確認する（値と、指標ごとの判定）
    await expectMetric(page, 'temperatureCelsius', { value: '40.0℃', judgement: '異常' });
    await expectMetric(page, 'humidityPercent', { value: '60.0%', judgement: '正常' });
    await expectMetric(page, 'illuminanceLux', { value: '30000lx', judgement: '正常' });
    await expectMetric(page, 'co2Ppm', { value: '900ppm', judgement: '正常' });
    // 判断基準・推移の各欄。元データの欄はない（計測データの画面で読める）
    await expect(page.getByTestId('criteria')).toBeVisible();
    await expect(page.getByTestId('trend')).toBeVisible();
    await expect(page.getByTestId('source-data')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '元データ' })).toHaveCount(0);
    await shot(page, testInfo, 'detail-environment-error');

    // ダッシュボードへ戻れる
    await page
      .getByRole('navigation', { name: 'パンくず' })
      .getByRole('link', { name: 'ダッシュボード' })
      .click();
    await expect(page.getByRole('heading', { name: 'ダッシュボード', level: 1 })).toBeVisible();
  });

  test('観点の詳細は、上から、診断・根拠の指標・推移・判断基準の順。推移は、折りたたみ（既定は閉）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, environmentData({ temperature: 40 }, 1));

    await openDetail(page, 'environmentalAdaptability');

    const order = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid]')]
        .map((element) => element.getAttribute('data-testid') ?? '')
        .filter((id) => ['diagnosis', 'basis', 'trend', 'source-data', 'criteria'].includes(id)),
    );
    expect(order).toEqual(['diagnosis', 'basis', 'trend', 'criteria']);
    await expect(page.getByTestId('trend')).not.toHaveAttribute('open', '');
    await expandPanel(page, 'trend');
    await page.getByTestId('trend').locator('summary').first().click();
    await expect(page.getByTestId('trend')).not.toHaveAttribute('open', '');
    // 同じ内容（視点ごとの判定とフィードバック）は、1 箇所だけ
    await expect(page.getByTestId('diagnosis-current')).toContainText('診断メッセージ');
    await expect(page.getByTestId('diagnosis-current')).toContainText('推奨アクション');
    await expect(page.getByText('視点ごとのフィードバック')).toHaveCount(0);
  });

  test('「現在」（短期の評価）と「期間の評価」（長期の評価）を並べて表示し、それぞれの判定の対象期間・評価の時刻を示す。悪い方への合成は示さない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    // 2日前は正常（20℃）、直近は異常（40℃）→ 短期は異常、長期（既定の 30 日の平均 30℃）は注意
    await seed(
      request,
      merge(environmentData({ temperature: 20 }, 48), environmentData({ temperature: 40 }, 1)),
    );

    await openDetail(page, 'environmentalAdaptability');

    const short = page.getByTestId('diagnosis-current');
    const long = page.getByTestId('diagnosis-period');
    await expect(short).toContainText('現在 ─ 最新の値');
    await expect(short).toContainText('異常');
    await expect(short).toContainText('判定の対象期間: 2026/10/08 12:00:00 〜 2026/10/09 12:00:00');
    await expect(long).toContainText('期間の評価（直近30日）');
    await expect(long).toContainText('注意');
    await expect(long).toContainText('判定の対象期間: 2026/09/09 12:00:00 〜 2026/10/09 12:00:00');
    await expect(short).toContainText('評価: 2026/10/09 12:00:00');
    await expect(long).toContainText('評価: 2026/10/09 12:00:00');
    // 見出しは、観点名だけ（短期・長期の悪い方への合成のステータスは、示さない）
    await expect(heading(page)).not.toContainText('異常');
    await expect(currentBadge(page)).toContainText('異常');
    await expect(badge(page)).toContainText('注意');
    // 異常・注意のときも、「対応の結果を記録する」のリンクは出さない
    await expect(
      page.getByTestId('diagnosis').getByRole('link', { name: '対応の結果を記録する' }),
    ).toHaveCount(0);
    await shot(page, testInfo, 'detail-horizons');
  });
});

test.describe('環境適応性: ステータスの同値分割と、閾値の境界値（範囲型）', () => {
  const equivalence: readonly { temperature: number; status: string; note: string }[] = [
    { temperature: 20, status: '正常', note: '範囲の中' },
    { temperature: 27, status: '注意', note: '正常の上側の外' },
    { temperature: 5, status: '注意', note: '正常の下側の外' },
    { temperature: 40, status: '異常', note: '異常の上側' },
    { temperature: -5, status: '異常', note: '異常の下側' },
  ];
  for (const item of equivalence) {
    test(`温度 ${String(item.temperature)}℃（${item.note}）は、${item.status}`, async ({
      page,
      request,
    }, testInfo) => {
      await prepare(request);
      await seed(request, environmentData({ temperature: item.temperature }));

      await openDetail(page, 'environmentalAdaptability');

      await expect(badge(page)).toContainText(item.status);
      await expectMetric(page, 'temperatureCelsius', {
        value: `${item.temperature.toFixed(1)}℃`,
        judgement: item.status,
      });
      if (item.status === '正常') {
        // 正常の診断メッセージは、根拠の指標を並べるだけのため、示さない
        await expect(page.getByTestId('diagnostic-message')).toHaveCount(0);
      } else {
        await expect(page.getByTestId('diagnostic-message')).toContainText(
          `原因: 温度 ${item.temperature.toFixed(1)}℃（${item.status}）`,
        );
      }
      await shot(page, testInfo, `detail-environment-${item.status}-${String(item.temperature)}`);
    });
  }

  // 温度の判断基準: 10℃以上25℃未満 正常／0℃以上10℃未満・25℃以上35℃未満 注意／0℃未満・35℃以上 異常
  const boundaries: readonly [number, string][] = [
    [10, '正常'],
    [9.9, '注意'],
    [24.9, '正常'],
    [25, '注意'],
    [34.9, '注意'],
    [35, '異常'],
    [0, '注意'],
    [-0.1, '異常'],
  ];
  for (const [temperature, status] of boundaries) {
    test(`境界値: 温度 ${String(temperature)}℃ は、${status}`, async ({ page, request }) => {
      await prepare(request);
      await seed(request, environmentData({ temperature }));

      await openDetail(page, 'environmentalAdaptability');

      await expect(badge(page)).toContainText(status);
      await expectMetric(page, 'temperatureCelsius', {
        value: `${temperature.toFixed(1)}℃`,
        judgement: status,
      });
    });
  }

  test('複数の指標は、最も悪い判定が観点のステータスになる（湿度が異常なら、温度が正常でも異常）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, environmentData({ temperature: 20, humidity: 95 }));

    await openDetail(page, 'environmentalAdaptability');

    await expect(badge(page)).toContainText('異常');
    await expectMetric(page, 'temperatureCelsius', { value: '20.0℃', judgement: '正常' });
    await expectMetric(page, 'humidityPercent', { value: '95.0%', judgement: '異常' });
    await expectMetric(page, 'illuminanceLux', { value: '30000lx', judgement: '正常' });
  });

  test('湿度・照度・CO2濃度も、閾値で判定する（湿度 35% 注意、照度 15,000lx 注意、CO2 3,000ppm 異常）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(
      request,
      environmentData({ temperature: 20, humidity: 35, illuminance: 15_000, co2: 3_000 }),
    );

    await openDetail(page, 'environmentalAdaptability');

    await expectMetric(page, 'humidityPercent', { value: '35.0%', judgement: '注意' });
    await expectMetric(page, 'illuminanceLux', { value: '15000lx', judgement: '注意' });
    await expectMetric(page, 'co2Ppm', { value: '3000ppm', judgement: '異常' });
    await expect(badge(page)).toContainText('異常');
  });

  test('一部の指標だけ取得できているとき、取得できた指標だけで判定し、欠けた指標は値「—」・判定「不明」で示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(
      request,
      environmentData({ temperature: 27, humidity: null, illuminance: null, co2: 900 }),
    );

    await openDetail(page, 'environmentalAdaptability');

    await expect(badge(page)).toContainText('注意');
    await expectMetric(page, 'temperatureCelsius', { value: '27.0℃', judgement: '注意' });
    await expectMetric(page, 'humidityPercent', { value: '—', judgement: '不明' });
    await expectMetric(page, 'illuminanceLux', { value: '—', judgement: '不明' });
    await expectMetric(page, 'co2Ppm', { value: '900ppm', judgement: '正常' });
    await shot(page, testInfo, 'detail-environment-partial');
  });
});

test.describe('代替フロー: 必要なデータが欠けている場合は、診断できない旨と欠けている項目を表示する', () => {
  test('データがない（不明）とき、データ不足の旨・欠けている項目・推奨アクションを表示し、データ入力・取り込みへの導線は出さない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, {});

    await openDetail(page, 'harvestAccuracy');

    await expect(badge(page)).toContainText('不明');
    await expect(page.getByTestId('diagnostic-message')).toContainText(
      'データ不足のため評価できません',
    );
    await expect(page.getByTestId('diagnostic-message')).toContainText(
      '未取得の項目: 収穫数、果実損傷数、誤収穫数、取り残し数',
    );
    await expect(page.getByTestId('recommended-action')).toContainText(
      'データの取得・入力を確認してください',
    );
    // データ入力・取り込みの設定への導線は、出さない（サイドバーから移る）
    await expect(page.getByTestId('unknown-guide')).toHaveCount(0);
    await expect(
      page.getByTestId('diagnosis').getByRole('link', { name: 'データ入力へ' }),
    ).toHaveCount(0);
    await expect(
      page.getByTestId('diagnosis').getByRole('link', { name: '取り込みへ' }),
    ).toHaveCount(0);
    // メトリクスは、すべて値なし（「—」）
    for (const metricId of [
      'marketableFruitRatePercent',
      'recognitionAccuracyPercent',
      'missedFruitRatePercent',
      'damagedFruitRatePercent',
    ]) {
      await expect(
        page.getByTestId(`metric-period-${metricId}`).locator('.metric-cell-value'),
      ).toHaveText('—');
    }
    await shot(page, testInfo, 'detail-unknown-missing');
  });

  test('一部の入力だけ欠けている（取り残し数がない）とき、欠けている項目名だけを示す', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, {
      series: [],
      observations: [
        { equipmentId: ROBOT, itemKey: 'harvestCount', value: 100, observedAt: hoursAgo(1) },
        {
          equipmentId: ROBOT,
          itemKey: 'damagedFruitCount',
          value: 1,
          observedAt: hoursAgo(1),
          source: 'MANUAL',
        },
        {
          equipmentId: ROBOT,
          itemKey: 'wrongHarvestCount',
          value: 1,
          observedAt: hoursAgo(1),
          source: 'MANUAL',
        },
      ],
    });

    await openDetail(page, 'harvestAccuracy');

    await expect(badge(page)).toContainText('不明');
    await expect(page.getByTestId('diagnostic-message')).toContainText('未取得の項目: 取り残し数');
    await expect(page.getByTestId('diagnostic-message')).not.toContainText('収穫数、');
  });

  test('分母が 0（収穫数 0）のとき、算出できない旨を示し、不明にする（0 で代用しない）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, {
      observations: [
        { equipmentId: ROBOT, itemKey: 'harvestCount', value: 0, observedAt: hoursAgo(1) },
        {
          equipmentId: ROBOT,
          itemKey: 'damagedFruitCount',
          value: 0,
          observedAt: hoursAgo(1),
          source: 'MANUAL',
        },
        {
          equipmentId: ROBOT,
          itemKey: 'wrongHarvestCount',
          value: 0,
          observedAt: hoursAgo(1),
          source: 'MANUAL',
        },
        {
          equipmentId: ROBOT,
          itemKey: 'missedFruitCount',
          value: 0,
          observedAt: hoursAgo(1),
          source: 'MANUAL',
        },
      ],
    });

    await openDetail(page, 'harvestAccuracy');

    await expect(badge(page)).toContainText('不明');
    await expect(page.getByTestId('diagnostic-message')).toContainText('算出できない指標');
    await expect(
      page.getByTestId('metric-period-marketableFruitRatePercent').locator('.metric-cell-value'),
    ).toHaveText('—');
  });

  test('評価がまだ行われていない（データの取り込み・入力の前）とき、評価前である旨を示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);

    await page.goto('/viewpoints/harvestAccuracy');
    await loginViaUi(page);

    await expect(page.getByTestId('diagnosis')).toContainText('まだ評価されていません');
    await expect(page.getByTestId('diagnosis-period')).toContainText('まだ評価されていません');
    await shot(page, testInfo, 'detail-not-evaluated');
  });

  test('選んだ設備では評価しない観点は、その旨を示し、設備の選び直しで表示できる（センサー: 環境適応性のみ）', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, environmentData());

    await openDetail(page, 'harvestAccuracy');
    await page.getByLabel('対象の設備').selectOption({ label: '　環境センサー1（センサー）' });

    await expect(page.getByTestId('not-applicable')).toContainText(
      'この設備では評価しない観点です。',
    );
    // エラーの見た目（role=alert）ではなく、案内（role=status）。ハウスの評価である旨と、ハウスへの切り替えを示す
    await expect(page.getByTestId('not-applicable')).toHaveAttribute('role', 'status');
    await expect(page.getByTestId('not-applicable')).toContainText(
      'この観点（収穫精度）は、ロボットとハウスで評価します（センサーでは評価しません）',
    );
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await shot(page, testInfo, 'detail-not-applicable');

    await page.getByLabel('対象の設備').selectOption({ label: '　収穫ロボット1（ロボット）' });
    await expect(page.getByTestId('diagnosis')).toBeVisible();
    await expect(
      page.getByRole('main').getByLabel('対象の設備').locator('option:checked'),
    ).toContainText('収穫ロボット1');
  });

  test('評価しない設備の案内の「ハウスを表示」で、親のハウスに切り替えて、観点の詳細を表示できる', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, environmentData());

    await openDetail(page, 'harvestAccuracy');
    await page.getByLabel('対象の設備').selectOption({ label: '　環境センサー1（センサー）' });
    await expect(page.getByTestId('not-applicable')).toBeVisible();

    await page
      .getByTestId('not-applicable')
      .getByRole('button', { name: /^ハウス「.+」を表示$/ })
      .click();

    await expect(page.getByTestId('not-applicable')).toHaveCount(0);
    await expect(page.getByTestId('diagnosis')).toBeVisible();
    await expect(
      page.getByRole('main').getByLabel('対象の設備').locator('option:checked'),
    ).not.toContainText('環境センサー1');
  });

  test('センサーを選んだ環境適応性は、そのセンサーの観測値だけで診断する', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, environmentData({ temperature: 27 }));

    await openDetail(page, 'environmentalAdaptability');
    await page.getByLabel('対象の設備').selectOption({ label: '　環境センサー1（センサー）' });

    await expect(
      page.getByRole('main').getByLabel('対象の設備').locator('option:checked'),
    ).toContainText('環境センサー1');
    await expect(badge(page)).toContainText('注意');
    await expectMetric(page, 'temperatureCelsius', { value: '27.0℃', judgement: '注意' });
  });
});

interface LevelCase {
  readonly level: Level;
  readonly status: string;
  readonly metrics: readonly [string, string | RegExp, string][];
}

/** 観点ごとの、ステータス（正常・注意・異常）の同値クラスと、そのときの根拠のメトリクス（値・判定）。判断基準からの手計算。 */
const VIEWPOINT_CASES: readonly {
  readonly viewpointId: string;
  readonly name: string;
  readonly data: (level: Level) => SeedBody;
  readonly cases: readonly LevelCase[];
}[] = [
  {
    viewpointId: 'harvestAccuracy',
    name: '収穫精度',
    data: harvestAccuracyData,
    cases: [
      {
        level: 'NORMAL',
        status: '正常',
        metrics: [
          ['marketableFruitRatePercent', '98.7%', '正常'],
          ['recognitionAccuracyPercent', '98.7%', '正常'],
          ['missedFruitRatePercent', '1.3%', '—'],
          ['damagedFruitRatePercent', '0.9%', '—'],
        ],
      },
      {
        level: 'CAUTION',
        status: '注意',
        metrics: [
          ['marketableFruitRatePercent', '89.6%', '注意'],
          ['recognitionAccuracyPercent', '98.7%', '正常'],
        ],
      },
      {
        level: 'ERROR',
        status: '異常',
        metrics: [
          ['marketableFruitRatePercent', '78.3%', '異常'],
          ['recognitionAccuracyPercent', '98.7%', '正常'],
        ],
      },
    ],
  },
  {
    viewpointId: 'harvestSpeed',
    name: '収穫速度',
    data: harvestSpeedData,
    cases: [
      {
        level: 'NORMAL',
        status: '正常',
        metrics: [
          ['averageSecondsPerFruit', '36.0秒/果実', '正常'],
          ['travelStoppedRatePercent', '2.0%', '正常'],
        ],
      },
      {
        level: 'CAUTION',
        status: '注意',
        metrics: [
          ['averageSecondsPerFruit', '64.8秒/果実', '注意'],
          ['travelStoppedRatePercent', '2.0%', '正常'],
        ],
      },
      {
        level: 'ERROR',
        status: '異常',
        metrics: [
          ['averageSecondsPerFruit', '144.0秒/果実', '異常'],
          ['travelStoppedRatePercent', '2.0%', '正常'],
        ],
      },
    ],
  },
  {
    viewpointId: 'operability',
    name: '操作性',
    data: operabilityData,
    cases: [
      {
        level: 'NORMAL',
        status: '正常',
        metrics: [
          ['operationStepCount', '4.0回/作業', '正常'],
          ['operationMinutes', '8.0分/作業', '正常'],
          ['operationErrorRatePercent', '0.0%', '正常'],
        ],
      },
      {
        level: 'CAUTION',
        status: '注意',
        metrics: [
          ['operationStepCount', '7.0回/作業', '注意'],
          ['operationMinutes', '15.0分/作業', '注意'],
          ['operationErrorRatePercent', '14.3%', '注意'],
        ],
      },
      {
        level: 'ERROR',
        status: '異常',
        metrics: [
          ['operationStepCount', '12.0回/作業', '異常'],
          ['operationMinutes', '35.0分/作業', '異常'],
          ['operationErrorRatePercent', '41.7%', '異常'],
        ],
      },
    ],
  },
  {
    viewpointId: 'maintainability',
    name: 'メンテナンス性',
    data: (level) => maintainabilityData(level),
    cases: [
      { level: 'NORMAL', status: '正常', metrics: [['mttrHours', '1.50時間', '正常']] },
      { level: 'CAUTION', status: '注意', metrics: [['mttrHours', '5.00時間', '注意']] },
      { level: 'ERROR', status: '異常', metrics: [['mttrHours', '10.00時間', '異常']] },
    ],
  },
  {
    viewpointId: 'costEfficiency',
    name: 'コスト効率',
    data: () => costEfficiencyData(),
    cases: [
      {
        level: 'ERROR',
        status: '異常',
        metrics: [
          ['marketableFruitRatePercent', '98.7%', '正常'],
          ['averageSecondsPerFruit', '36.0秒/果実', '正常'],
          ['availabilityPercent', '88.5%', '異常'],
          ['economicProductivity', '0.05', '—'],
          ['operatingCostYen', '1750円/時間', '—'],
        ],
      },
    ],
  },
  {
    viewpointId: 'safety',
    name: '安全性',
    data: safetyData,
    cases: [
      {
        level: 'NORMAL',
        status: '正常',
        metrics: [
          ['emergencyStopPerHour', '0.0回/100稼働時間', '正常'],
          ['nearMissPerHour', '0.0回/100稼働時間', '正常'],
        ],
      },
      {
        level: 'CAUTION',
        status: '注意',
        metrics: [
          ['emergencyStopPerHour', '4.3回/100稼働時間', '注意'],
          ['nearMissPerHour', '0.0回/100稼働時間', '正常'],
        ],
      },
      {
        level: 'ERROR',
        status: '異常',
        metrics: [
          ['emergencyStopPerHour', '8.7回/100稼働時間', '異常'],
          ['nearMissPerHour', '0.0回/100稼働時間', '正常'],
        ],
      },
    ],
  },
  {
    viewpointId: 'dataUtilization',
    name: 'データ活用度合い',
    data: dataUtilizationData,
    cases: [
      { level: 'NORMAL', status: '正常', metrics: [['dataCoveragePercent', /^9\d\.\d%$/, '正常']] },
      {
        level: 'CAUTION',
        status: '注意',
        metrics: [['dataCoveragePercent', /^7\d\.\d%$/, '注意']],
      },
      { level: 'ERROR', status: '異常', metrics: [['dataCoveragePercent', /^4\d\.\d%$/, '異常']] },
    ],
  },
  {
    viewpointId: 'durability',
    name: '耐久性',
    data: (level) => durabilityData(level),
    cases: [
      {
        level: 'NORMAL',
        status: '正常',
        metrics: [
          ['mtbfHours', '600.3時間', '正常'],
          ['availabilityPercent', '99.8%', '正常'],
        ],
      },
      {
        level: 'CAUTION',
        status: '注意',
        metrics: [
          ['mtbfHours', '299.0時間', '注意'],
          ['availabilityPercent', '99.7%', '正常'],
        ],
      },
      {
        level: 'ERROR',
        status: '異常',
        metrics: [
          ['mtbfHours', '23.0時間', '異常'],
          ['availabilityPercent', '95.8%', '正常'],
        ],
      },
    ],
  },
];

test.describe('観点ごとの診断結果と根拠のメトリクス（正常・注意・異常）', () => {
  for (const viewpoint of VIEWPOINT_CASES) {
    for (const item of viewpoint.cases) {
      test(`${viewpoint.name}が${item.status}のとき、診断結果と根拠のメトリクス（値・指標ごとの判定）を表示する`, async ({
        page,
        request,
      }, testInfo) => {
        await prepare(request);
        await seed(request, viewpoint.data(item.level));

        await openDetail(page, viewpoint.viewpointId);

        await expect(heading(page)).toContainText(viewpoint.name);
        await expect(badge(page)).toContainText(item.status);
        if (item.status === '正常') {
          // 正常の診断メッセージは、根拠の指標を並べるだけのため、示さない
          await expect(page.getByTestId('diagnostic-message')).toHaveCount(0);
        } else {
          await expect(page.getByTestId('diagnostic-message')).toContainText(
            `${viewpoint.name}: ${item.status}。原因: `,
          );
        }
        for (const [metricId, value, judgement] of item.metrics) {
          await expectMetric(page, metricId, { value, judgement });
        }
        await shot(page, testInfo, `detail-${viewpoint.viewpointId}-${item.level.toLowerCase()}`);
      });
    }
  }
});

test.describe('閾値の境界値（下限型・上限型）', () => {
  // 可販果率の判断基準（下限型）: 90%以上 正常／80%以上90%未満 注意／80%未満 異常。収穫数 100 に対する、損傷 + 誤収穫
  const lower: readonly { damaged: number; wrong: number; rate: string; status: string }[] = [
    { damaged: 6, wrong: 4, rate: '90.0%', status: '正常' },
    { damaged: 6, wrong: 5, rate: '89.0%', status: '注意' },
    { damaged: 12, wrong: 8, rate: '80.0%', status: '注意' },
    { damaged: 12, wrong: 9, rate: '79.0%', status: '異常' },
  ];
  for (const item of lower) {
    test(`可販果率 ${item.rate}（損傷 ${String(item.damaged)} + 誤収穫 ${String(item.wrong)} / 収穫 100）は、${item.status}`, async ({
      page,
      request,
    }) => {
      await prepare(request);
      await seed(request, harvestAccuracyBoundary(item.damaged, item.wrong));

      await openDetail(page, 'harvestAccuracy');

      await expectMetric(page, 'marketableFruitRatePercent', {
        value: item.rate,
        judgement: item.status,
      });
    });
  }

  // 走行停止率の判断基準（上限型）: 5%未満 正常／5%以上10%未満 注意／10%以上 異常。収穫稼働時間 1h に対する走行停止時間
  const upper: readonly { stopped: number; rate: string; status: string }[] = [
    { stopped: 0.049, rate: '4.9%', status: '正常' },
    { stopped: 0.05, rate: '5.0%', status: '注意' },
    { stopped: 0.099, rate: '9.9%', status: '注意' },
    { stopped: 0.1, rate: '10.0%', status: '異常' },
  ];
  for (const item of upper) {
    test(`走行停止率 ${item.rate} は、${item.status}`, async ({ page, request }) => {
      await prepare(request);
      await seed(request, travelStoppedBoundary(item.stopped));

      await openDetail(page, 'harvestSpeed');

      await expectMetric(page, 'travelStoppedRatePercent', {
        value: item.rate,
        judgement: item.status,
      });
    });
  }
});

test.describe('ステータスコードで判定する観点（収穫速度の「現在」）: カテゴリ名ではなく、名称で表示する', () => {
  const codes: readonly { code: string; name: string; status: string }[] = [
    { code: 'HARVESTING', name: '収穫中', status: '正常' },
    { code: 'STOPPED', name: '停止中', status: '注意' },
    { code: 'HARVEST_ERROR', name: '収穫異常', status: '異常' },
    { code: 'FALLEN', name: '転倒（姿勢異常）', status: '異常' },
  ];
  for (const item of codes) {
    test(`収穫速度: ステータスコード ${item.code} は、「現在」で、名称「${item.name}」で表示し、判定は${item.status}。「期間の評価」では、使わない`, async ({
      page,
      request,
    }, testInfo) => {
      await prepare(request);
      await seed(request, harvestSpeedData('NORMAL', item.code));

      await openDetail(page, 'harvestSpeed');

      const current = page.getByTestId('metric-current-status');
      await expect(current.locator('.metric-cell-value')).toHaveText(item.name);
      await expect(current.locator('.metric-cell-judgement')).toContainText(item.status);
      await expect(currentBadge(page)).toContainText(item.status);
      if (item.status === '正常') {
        // 正常の診断メッセージは、根拠の指標を並べるだけのため、示さない
        await expect(page.getByTestId('current-diagnostic-message')).toHaveCount(0);
      } else {
        await expect(page.getByTestId('current-diagnostic-message')).toContainText(
          `原因: ステータス ${item.name}（${item.status}）`,
        );
      }
      // 「期間の評価」は、ステータスを使わない（平均処理時間・走行停止率だけで、正常）
      const period = page.getByTestId('metric-period-status');
      await expect(period.locator('.metric-cell-value')).toHaveText('—');
      await expect(period.locator('.metric-cell-judgement')).toHaveText('—');
      await expect(badge(page)).toContainText('正常');
      // 正常の診断メッセージは、示さない（根拠の指標を並べるだけ。「期間の評価」は、ステータスを使わない）
      await expect(page.getByTestId('diagnostic-message')).toHaveCount(0);
      await expect(page.getByTestId('criteria-status-note')).toContainText(
        'メニューの「ステータスコード」',
      );
      if (item.code === 'HARVEST_ERROR') {
        await shot(page, testInfo, 'detail-status-code');
      }
    });
  }

  test('メンテナンス性・耐久性は、ステータスコードを、判定にも表示にも使わない（転倒でも、MTTR・MTBF・稼働率だけで判定する）', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(
      request,
      merge(maintainabilityData('NORMAL', 'FALLEN'), durabilityData('NORMAL', 'FALLEN')),
    );

    for (const viewpointId of ['maintainability', 'durability']) {
      await openDetail(page, viewpointId);

      await expect(page.getByTestId('metric-status')).toHaveCount(0);
      await expect(badge(page)).toContainText('正常');
      // 正常の診断メッセージは、示さない（根拠の指標を並べるだけ）
      await expect(page.getByTestId('diagnostic-message')).toHaveCount(0);
      await expect(page.getByTestId('criteria-status-note')).toHaveCount(0);
    }
  });

  test('ステータスコードが未取得のとき、「現在」は不明（名称は「—」・判定なし）。「期間の評価」は、ほかの値で判定する', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, {
      series: [],
      observations: [
        { equipmentId: ROBOT, itemKey: 'harvestCount', value: 100, observedAt: hoursAgo(1) },
        { equipmentId: ROBOT, itemKey: 'harvestOperatingHours', value: 1, observedAt: hoursAgo(1) },
        { equipmentId: ROBOT, itemKey: 'travelStoppedHours', value: 0.01, observedAt: hoursAgo(1) },
      ],
    });

    await openDetail(page, 'harvestSpeed');

    await expect(currentBadge(page)).toContainText('不明');
    await expect(page.getByTestId('current-diagnostic-message')).toContainText(
      '未取得の項目: ステータス',
    );
    await expect(
      page.getByTestId('metric-current-status').locator('.metric-cell-value'),
    ).toHaveText('—');
    await expect(
      page.getByTestId('metric-current-status').locator('.metric-cell-judgement'),
    ).toContainText('判定なし');
    await expect(badge(page)).toContainText('正常');
  });
});

test.describe('メトリクスの良否の直感的な表示（NFR-7.2。色・アイコン・文字）', () => {
  const cases = [
    { status: '正常', iconName: 'status-normal', klass: 'normal', temperature: 20 },
    { status: '注意', iconName: 'status-caution', klass: 'caution', temperature: 27 },
    { status: '異常', iconName: 'status-error', klass: 'error', temperature: 40 },
  ] as const;
  for (const item of cases) {
    test(`温度 ${String(item.temperature)}℃（${item.status}）のとき、診断の枠・見出し・メトリクスの判定が、色・アイコン・文字の3つで${item.status}と分かる`, async ({
      page,
      request,
    }, testInfo) => {
      await prepare(request);
      await seed(request, environmentData({ temperature: item.temperature }));

      await openDetail(page, 'environmentalAdaptability');

      // 診断結果の枠（色）、見出し・診断のバッジ（色・アイコン・文字）
      await expect(page.getByTestId('diagnosis-period')).toHaveClass(
        new RegExp(`diagnosis-${item.klass}(\\s|$)`),
      );
      for (const target of [badge(page), currentBadge(page)]) {
        await expect(target).toHaveClass(new RegExp(`status-${item.klass}(\\s|$)`));
        await expect(target.locator(`[data-icon="${item.iconName}"]`)).toBeVisible();
        await expect(target).toContainText(item.status);
      }
      // 指標ごとの判定（温度）も、同じ3つで示す
      const judgement = page
        .getByTestId('metric-period-temperatureCelsius')
        .locator('.metric-cell-judgement')
        .locator('.status-badge');
      await expect(judgement).toHaveClass(new RegExp(`status-${item.klass}(\\s|$)`));
      await expect(judgement.locator(`[data-icon="${item.iconName}"]`)).toBeVisible();
      await expect(judgement).toContainText(item.status);
      await shot(page, testInfo, `detail-visual-${item.klass}`);
    });
  }

  test('不明（欠けた指標）は、「?」のアイコンと文字「不明」で示し、評価できた指標の判定とは区別できる', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, environmentData({ temperature: 27, humidity: null }));

    await openDetail(page, 'environmentalAdaptability');

    const unknown = page
      .getByTestId('metric-period-humidityPercent')
      .locator('.metric-cell-judgement')
      .locator('.status-badge');
    await expect(unknown).toHaveClass(/status-unknown(\s|$)/);
    await expect(unknown.locator('[data-icon="status-unknown"]')).toBeVisible();
    await expect(unknown).toContainText('不明');
    const caution = page
      .getByTestId('metric-period-temperatureCelsius')
      .locator('.metric-cell-judgement')
      .locator('.status-badge');
    await expect(caution).toHaveClass(/status-caution(\s|$)/);
    await expect(caution).not.toHaveClass(/status-unknown/);
  });

  test('評価できない観点（不明）の診断の枠・見出しのバッジも、「?」のアイコンと文字「不明」で示す', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, {});

    await openDetail(page, 'harvestAccuracy');

    await expect(badge(page)).toHaveClass(/status-unknown(\s|$)/);
    await expect(badge(page).locator('[data-icon="status-unknown"]')).toBeVisible();
    await expect(badge(page)).toContainText('不明');
    await expect(page.getByTestId('diagnosis-period')).toHaveClass(/diagnosis-unknown(\s|$)/);
  });
});

test.describe('根拠のメトリクス・判断基準', () => {
  test('ダッシュボードに出さないメトリクスも含めて、全メトリクスを表示し、主要メトリクスに印を付ける', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, harvestAccuracyData('NORMAL'));

    await openDetail(page, 'harvestAccuracy');

    const rows = page.getByTestId('basis').locator('tbody tr');
    await expect(rows).toHaveCount(4);
    // 主要メトリクス（ダッシュボードに表示）は、可販果率・認識精度
    await expect(page.getByTestId('metric-marketableFruitRatePercent')).toContainText('主要');
    await expect(page.getByTestId('metric-recognitionAccuracyPercent')).toContainText('主要');
    await expect(page.getByTestId('metric-missedFruitRatePercent')).not.toContainText('主要');
    await expect(page.getByTestId('metric-damagedFruitRatePercent')).not.toContainText('主要');
    await shot(page, testInfo, 'detail-basis');
  });

  test('判断基準: 指標ごとの条件名と、正常・注意・異常の条件（下限型・上限型・範囲型）を表示し、既定値であることを示す', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, {});

    await openDetail(page, 'harvestAccuracy');
    const accuracy = page.getByTestId('criterion-marketableFruitRatePercent');
    await expect(page.getByTestId('criteria-state')).toHaveText('既定値');
    await expect(accuracy).toContainText('可販果率');
    await expect(accuracy.locator('td').nth(1)).toHaveText('90%以上');
    await expect(accuracy.locator('td').nth(2)).toHaveText('80%以上90%未満');
    await expect(accuracy.locator('td').nth(3)).toHaveText('80%未満');

    await openDetail(page, 'harvestSpeed');
    const stopped = page.getByTestId('criterion-travelStoppedRatePercent');
    await expect(stopped.locator('td').nth(1)).toHaveText('5%未満');
    await expect(stopped.locator('td').nth(2)).toHaveText('5%以上10%未満');
    await expect(stopped.locator('td').nth(3)).toHaveText('10%以上');

    await openDetail(page, 'environmentalAdaptability');
    const temperature = page.getByTestId('criterion-temperatureCelsius');
    await expect(temperature.locator('td').nth(1)).toHaveText('10℃以上25℃未満');
    await expect(temperature.locator('td').nth(2)).toHaveText('0℃以上10℃未満、25℃以上35℃未満');
    await expect(temperature.locator('td').nth(3)).toHaveText('0℃未満、35℃以上');
    await expect(page.getByTestId('criterion-illuminanceLux').locator('td').nth(1)).toHaveText(
      '20,000lx以上40,000lx未満',
    );
    await expect(page.getByTestId('criterion-co2Ppm').locator('td').nth(1)).toHaveText(
      '800ppm以上1,000ppm未満',
    );
    await shot(page, testInfo, 'detail-criteria');

    // 判断基準の編集（SC-13）への導線
    await page.getByTestId('criteria').getByRole('link', { name: '判断基準を編集' }).click();
    await expect(page).toHaveURL(/\/viewpoints\/environmentalAdaptability\/criteria$/);
  });
});

test.describe('期間の選択と、「現在」「期間の評価」（視点の切り替えは、ない）', () => {
  test('「現在」は最新の観測値、「期間の評価」は期間の平均で診断する。指標の表に、2 つの列を並べる。視点の切り替えは、ない', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(
      request,
      merge(environmentData({ temperature: 20 }, 48), environmentData({ temperature: 30 }, 1)),
    );
    await openDetail(page, 'environmentalAdaptability');

    // 期間の評価（7 日の平均 25℃）と、現在（最新の 30℃）
    await expectMetric(page, 'temperatureCelsius', { value: '25.0℃', judgement: '注意' });
    await expectMetric(
      page,
      'temperatureCelsius',
      { value: '30.0℃', judgement: '注意' },
      'current',
    );
    await expect(page.getByRole('radio', { name: '短期' })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: '長期' })).toHaveCount(0);
    await expect(page.getByTestId('diagnosis-current')).toContainText('現在 ─ 最新の値');
    await expect(
      page
        .getByTestId('diagnosis-current')
        .getByText('判定の対象期間: 2026/10/08 12:00:00 〜 2026/10/09 12:00:00'),
    ).toBeVisible();
    // 期間を選んでいないため、URL に期間は付かない
    await expect(page).not.toHaveURL(/periodDays|horizon/);
  });

  test('期間を選ぶと、その期間の平均で診断する（直近 24 時間・7・30日で、正常 → 注意に変わる）。「現在」は、期間によらず、最新の値', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(
      request,
      merge(
        environmentData({ temperature: 20 }, 2),
        environmentData({ temperature: 30 }, 10 * 24),
        environmentData({ temperature: 30 }, 15 * 24),
        environmentData({ temperature: 30 }, 20 * 24),
      ),
    );
    await openDetail(page, 'environmentalAdaptability', '?periodDays=1');
    await expectMetric(page, 'temperatureCelsius', { value: '20.0℃', judgement: '正常' });
    await expect(page.getByTestId('diagnosis-period')).toContainText('期間の評価（直近 24 時間）');

    await page.getByLabel('期間').selectOption({ label: '直近7日' });
    await expectMetric(page, 'temperatureCelsius', { value: '20.0℃', judgement: '正常' });

    await page.getByLabel('期間').selectOption({ label: '直近30日' });
    await expect(page).toHaveURL(/periodDays=30$/);
    await expectMetric(page, 'temperatureCelsius', { value: '27.5℃', judgement: '注意' });
    await expect(page.getByTestId('diagnosis-period')).toContainText('期間の評価（直近30日）');
    await expect(badge(page)).toContainText('注意');
    // 「現在」は、直近 24 時間の最新の値（20℃）のまま
    await expectMetric(
      page,
      'temperatureCelsius',
      { value: '20.0℃', judgement: '正常' },
      'current',
    );
    await expect(currentBadge(page)).toContainText('正常');
  });

  test('「現在」の評価を持たない観点（耐久性）は、「現在」の欄を出さない。「期間の評価」だけを表示する。古い URL の視点（?horizon=SHORT）は、使わない', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, durabilityData('NORMAL'));

    await openDetail(page, 'durability', '?horizon=SHORT&periodDays=7');

    await expect(page.getByTestId('diagnosis-current')).toHaveCount(0);
    await expect(page.getByText('現在の評価はありません')).toHaveCount(0);
    await expect(page.getByTestId('diagnosis-period')).toContainText('期間の評価（直近7日）');
    await expect(page.getByText(/短期評価を持たないため/)).toHaveCount(0);
    await expectMetric(page, 'mtbfHours', { value: '600.3時間', judgement: '正常' });
    // 指標の表は、「期間の評価」の列だけ
    await expect(page.getByTestId('metric-current-mtbfHours')).toHaveCount(0);
    await shot(page, testInfo, 'detail-no-short-horizon');
  });
});

test.describe('画面の表示（レイアウト）', () => {
  test('タブレット幅（768px）でも、横スクロールや要素の重なりなく、全欄を表示できる', async ({
    page,
    request,
  }, testInfo) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 768, height: 1024 });

    await openDetail(page, 'harvestSpeed');
    // 推移は、折りたたみ（既定は閉）。開いた状態の配置も確認する
    await expandPanel(page, 'trend');

    // 診断・根拠のメトリクス・判断基準・推移の各欄が表示される
    for (const section of ['diagnosis', 'basis', 'criteria', 'trend']) {
      await expect(page.getByTestId(section)).toBeVisible();
    }
    await shot(page, testInfo, 'detail-tablet');
  });
});

test.describe('見出しと根拠の指標の表の見た目（位置・揃え）', () => {
  /** 要素の中身（文字）の矩形の、縦・横の中心。 */
  async function contentCenter(
    locator: Locator,
  ): Promise<{ readonly x: number; readonly y: number }> {
    return await locator.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
  }

  async function boxCenter(locator: Locator): Promise<{ readonly x: number; readonly y: number }> {
    const box = await locator.boundingBox();
    if (box === null) {
      throw new Error('要素の位置を取得できない');
    }
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  for (const [path, name] of [
    ['/viewpoints/harvestSpeed', '観点の詳細'],
    ['/satisfaction', '満足度'],
  ] as const) {
    test(`${name}の見出し: アイコンと文字の中心の縦の位置が、そろっている`, async ({
      page,
      request,
    }) => {
      await prepare(request);
      await seed(request, mixedScenario());

      await gotoAuthenticated(page, path);
      const head = page.getByRole('heading', { level: 1 });
      const icon = head.locator('.viewpoint-icon');
      await expect(icon).toBeVisible();

      const iconCenter = await boxCenter(icon);
      const textCenter = await head.evaluate((node) => {
        const range = document.createRange();
        const text = [...node.childNodes].find(
          (child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '',
        );
        if (text === undefined) {
          throw new Error('見出しの文字がない');
        }
        range.selectNodeContents(text);
        const rect = range.getBoundingClientRect();
        return rect.top + rect.height / 2;
      });
      expect(Math.abs(iconCenter.y - textCenter)).toBeLessThanOrEqual(2);
    });
  }

  test('根拠の指標の表: 行の中の要素（指標名・現在・期間の評価）の中心が、行の縦の中心にそろい、「期間の評価」の列は、中央にそろう', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());

    await openDetail(page, 'harvestSpeed');

    const rows = page.getByTestId('basis').locator('tbody tr');
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    for (let index = 0; index < count; index += 1) {
      const row = rows.nth(index);
      const rowCenter = await boxCenter(row);
      // 指標名は、見えるまとまり（読み上げ用の隠し文字を含まない）の中心。値・判定のセルは、文字の中心
      const centers = [
        await boxCenter(row.locator('th .metric-name-cell')),
        ...(await Promise.all((await row.locator('td').all()).map((cell) => contentCenter(cell)))),
      ];
      for (const center of centers) {
        expect(
          Math.abs(center.y - rowCenter.y),
          `${String(index + 1)} 行目の縦の中心`,
        ).toBeLessThanOrEqual(2);
      }
      // 「現在」「期間の評価」の列（値の列）は、値も、判定も、列の中央にそろい、判定が上、値が下に並ぶ
      for (const cell of await row.locator('td').all()) {
        const cellCenter = await boxCenter(cell);
        for (const part of ['.metric-cell-value', '.metric-cell-judgement']) {
          const center = await contentCenter(cell.locator(part));
          expect(
            Math.abs(center.x - cellCenter.x),
            `${String(index + 1)} 行目 ${part}`,
          ).toBeLessThanOrEqual(2);
        }
        const judgementCenter = await contentCenter(cell.locator('.metric-cell-judgement'));
        const valueCenter = await contentCenter(cell.locator('.metric-cell-value'));
        expect(valueCenter.y, `${String(index + 1)} 行目: 判定の下に値`).toBeGreaterThan(
          judgementCenter.y,
        );
      }
    }
    // 見出しも、列の中央にそろう
    const headerCells = await page.getByTestId('basis').locator('thead th').all();
    const bodyCells = await rows.first().locator('td').all();
    expect(headerCells).toHaveLength(bodyCells.length + 1);
    for (const [position, bodyCell] of bodyCells.entries()) {
      const header = headerCells[position + 1];
      if (header === undefined) {
        throw new Error('見出しのセルがない');
      }
      const headerCenter = await contentCenter(header);
      const columnCenter = await boxCenter(bodyCell);
      expect(Math.abs(headerCenter.x - columnCenter.x)).toBeLessThanOrEqual(2);
    }
  });

  test('狭い幅（スマートフォン）でも、「現在」「期間の評価」の列は、中央にそろい、根拠の指標の表が、横にはみ出さない', async ({
    page,
    request,
  }) => {
    await prepare(request);
    await seed(request, mixedScenario());
    await page.setViewportSize({ width: 375, height: 800 });

    await openDetail(page, 'harvestSpeed');

    const basis = page.getByTestId('basis');
    await expect(basis).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const cell of await basis.locator('tbody tr').first().locator('td').all()) {
      const cellCenter = await boxCenter(cell);
      const valueCenter = await contentCenter(cell.locator('.metric-cell-value'));
      expect(Math.abs(valueCenter.x - cellCenter.x)).toBeLessThanOrEqual(2);
    }
  });
});
