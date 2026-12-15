/**
 * ダッシュボードの操作（対象のハウス・期間・更新）・表示（取得日時・対象期間・状態の表・カード。UC-01・UC-04）、観点の詳細（UC-02・UC-03・UC-04。SC-03）、
 * 満足度の詳細（UC-21。SC-04）の画面の単体テスト。API はスタブ（tests/support）。
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNKNOWN_ACTION } from '@smart-farm/shared/constants/status';
import type { SeriesResponse } from '@smart-farm/shared/schemas/evaluation';
import { App } from '../../../src/frontend/app.tsx';
import { POLLING_INTERVAL_MS } from '../../../src/frontend/hooks/use-polling.ts';
import {
  WORKER_LOGIN,
  card,
  currentResult,
  createFakeFetch,
  createMemorySession,
  dashboard,
  equipmentTree,
  twoFacilityTree,
  errorResponse,
  jsonResponse,
  pinClockToDashboardFixture,
  type FakeHandler,
  type FakeRequest,
} from '../../support/frontend.ts';
import { withBaseRoutes } from '../../support/management-frontend.ts';
import {
  detail,
  diagnosis,
  observationList,
  satisfactionDetail,
  series,
  speedDetail,
} from '../../support/viewpoint-fixtures.ts';
import { toEquipmentId } from '../../../src/shared/schemas/common.ts';
import { getDefaultCriteria } from '../../../src/shared/constants/default-criteria.ts';
import { expectCardLabels } from '../../support/card-table.ts';

interface Scenario {
  readonly dashboard?: (request: FakeRequest) => Response | Promise<Response>;
  readonly detail?: (request: FakeRequest) => Response;
  readonly series?: (request: FakeRequest) => Response | Promise<Response>;
  readonly observations?: (request: FakeRequest) => Response;
  readonly equipment?: (request: FakeRequest) => Response;
}

function handlerOf(scenario: Scenario = {}): FakeHandler {
  // 共通のルート（設備の階層・未読の件数・ステータスコード）に、このテストのルートを重ねる
  const baseRoutes = withBaseRoutes({
    'GET /equipment': scenario.equipment ?? (() => jsonResponse(equipmentTree())),
    'GET /dashboard': scenario.dashboard ?? (() => jsonResponse(dashboard())),
    'GET /observations': scenario.observations ?? (() => jsonResponse(observationList())),
  });
  return (request) => {
    if (request.path.endsWith('/series')) {
      return (scenario.series ?? (() => jsonResponse(series())))(request);
    }
    if (request.path.startsWith('/viewpoints/')) {
      return (scenario.detail ?? (() => jsonResponse(detail())))(request);
    }
    return baseRoutes(request);
  };
}

function renderPath(path: string, scenario: Scenario = {}) {
  window.history.pushState(null, '', path);
  const session = createMemorySession(WORKER_LOGIN);
  const fake = createFakeFetch(handlerOf(scenario));
  const view = render(<App session={session} fetchFn={fake.fetchFn} />);
  return { ...fake, ...view };
}

const detailCalls = (calls: readonly FakeRequest[]) =>
  calls.filter((call) => call.path === '/viewpoints/environmentalAdaptability');

// 評価が更新されていない警告が、フィクスチャの最終の評価に対して、実際の現在の時刻で出ないようにする
pinClockToDashboardFixture();

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

const dashboardCalls = (calls: readonly FakeRequest[]) =>
  calls.filter((call) => call.path === '/dashboard');

/** 「期間の評価」のカード（重点 2 観点は、「現在」のカードにも、同じ名前の見出しがある）。 */
function cardOf(name: string): HTMLElement {
  const element = screen
    .getAllByRole('heading', { name })
    .map((heading) => heading.closest('li'))
    .find((item) => item?.classList.contains('viewpoint-card'));
  if (element === undefined || element === null) {
    throw new Error('テストの前提: カードがある');
  }
  return element;
}

/** 存在を前提とする要素・値を取り出す（なければ、テストを失敗させる）。 */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('テストの前提: 要素がある');
  }
  return value;
}

describe('ダッシュボード: 操作（対象のハウス・期間・更新）', () => {
  it('視点（短期・長期）の切り替えはなく、長期の評価を、選んだ期間で示す。期間は URL のクエリで保持し、切り替えると、そのクエリで取得し直す', async () => {
    const { calls } = renderPath('/?periodDays=30');

    expect(await screen.findByRole('heading', { name: '安全性' })).toBeDefined();
    expect(screen.queryByRole('radio', { name: '短期' })).toBeNull();
    expect(screen.queryByRole('radio', { name: '長期' })).toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>('期間').value).toBe('30');
    const first = dashboardCalls(calls)[0];
    expect(first?.query.get('horizon')).toBe('LONG');
    expect(first?.query.get('periodDays')).toBe('30');

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '90' } });
    await waitFor(() => {
      expect(window.location.search).toBe('?periodDays=90');
    });
    await waitFor(() => {
      expect(dashboardCalls(calls).at(-1)?.query.get('periodDays')).toBe('90');
    });
    expect(
      [...screen.getByLabelText<HTMLSelectElement>('期間').options].map(
        (option) => option.textContent,
      ),
    ).toEqual(['直近 24 時間', '直近7日', '直近30日', '直近60日', '直近90日']);
  });

  it('期間を選んでいないときは、期間を送らず（表示の既定。全観点で 30 日）、期間の選択は、直近30日を示す', async () => {
    const { calls } = renderPath('/');

    await screen.findByRole('heading', { name: '安全性' });

    expect(dashboardCalls(calls)[0]?.query.has('periodDays')).toBe(false);
    expect(dashboardCalls(calls)[0]?.query.get('horizon')).toBe('LONG');
    expect(screen.getByLabelText<HTMLSelectElement>('期間').value).toBe('30');
  });

  it('古い URL の視点（horizon=SHORT）は、使わず、長期で取得する。期間を選ぶと、URL から視点が外れる', async () => {
    const { calls } = renderPath('/?horizon=SHORT&periodDays=30');

    await screen.findByRole('heading', { name: '安全性' });
    expect(dashboardCalls(calls)[0]?.query.get('horizon')).toBe('LONG');
    expect(dashboardCalls(calls)[0]?.query.get('periodDays')).toBe('30');

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '60' } });

    await waitFor(() => {
      expect(window.location.search).toBe('?periodDays=60');
    });
  });

  it('期間を選ぶと、その期間で取得する（満足度も、選んだ期間）', async () => {
    const { calls } = renderPath('/');
    await screen.findByRole('heading', { name: '安全性' });

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '60' } });

    await waitFor(() => {
      expect(dashboardCalls(calls).at(-1)?.query.get('periodDays')).toBe('60');
    });
    // 観点の詳細は、ドロワーで開く（ダッシュボードの URL に、観点と、選んだ期間を付ける）
    expect(within(cardOf('満足度')).getAllByRole('link')[0]?.getAttribute('href')).toBe(
      '/?viewpoint=satisfaction&periodDays=60',
    );
  });

  it('不正なクエリは、既定値（直近30日）として扱う', async () => {
    renderPath('/?horizon=MIDDLE&periodDays=5');

    await screen.findByRole('heading', { name: '安全性' });

    expect(screen.getByLabelText<HTMLSelectElement>('期間').value).toBe('30');
  });

  it('「対象」は、ハウスだけを選べる（ロボット・センサーは、選択肢にない）。選ぶと、そのハウスで取得し直す', async () => {
    const { calls } = renderPath('/', { equipment: () => jsonResponse(twoFacilityTree()) });
    await screen.findByRole('heading', { name: '安全性' });
    const select = screen.getByLabelText<HTMLSelectElement>('対象');
    await waitFor(() => {
      expect(select.options).toHaveLength(2);
    });

    expect([...select.options].map((option) => option.textContent)).toEqual(['ハウス1', 'ハウス2']);
    expect(select.value).toBe('HOUSE-01');
    expect(dashboardCalls(calls)[0]?.query.get('equipmentId')).toBe('HOUSE-01');

    fireEvent.change(select, { target: { value: 'HOUSE-02' } });

    await waitFor(() => {
      expect(dashboardCalls(calls).at(-1)?.query.get('equipmentId')).toBe('HOUSE-02');
    });
    expect(select.value).toBe('HOUSE-02');
    // ヘッダーに、対象の設備の選択はない（ダッシュボードの中にある）
    expect(within(screen.getByRole('banner')).queryByLabelText('対象の設備')).toBeNull();
  });

  it('観点の詳細で、ロボットを選んだあとに、ダッシュボードへ戻ると、そのロボットのハウスを対象にする（ダッシュボードはハウス単位）', async () => {
    const { calls } = renderPath('/viewpoints/environmentalAdaptability', {
      equipment: () => jsonResponse(twoFacilityTree()),
    });
    const select = await screen.findByLabelText<HTMLSelectElement>('対象の設備');
    await waitFor(() => {
      expect(select.options.length).toBeGreaterThan(3);
    });

    fireEvent.change(select, { target: { value: 'ROBOT-02' } });
    fireEvent.click(
      within(await screen.findByRole('navigation', { name: 'パンくず' })).getByRole('link', {
        name: 'ダッシュボード',
      }),
    );

    expect(await screen.findByLabelText<HTMLSelectElement>('対象')).toBeDefined();
    await waitFor(() => {
      expect(dashboardCalls(calls).at(-1)?.query.get('equipmentId')).toBe('HOUSE-02');
    });
    expect(screen.getByLabelText<HTMLSelectElement>('対象').value).toBe('HOUSE-02');

    // 選択は、そのハウスにそろう: カードから開く観点の詳細は、ロボットでなく、ダッシュボードの示すハウスの詳細
    const [cardLink] = within(cardOf('安全性')).getAllByRole('link');
    if (cardLink === undefined) {
      throw new Error('テストの前提: カードのリンクがある');
    }
    fireEvent.click(cardLink);
    const detailSelect = await screen.findByLabelText<HTMLSelectElement>('対象の設備');
    expect(detailSelect.value).toBe('HOUSE-02');
  });

  it('「更新」を押すと、約 10 秒の更新を待たずに、すぐ取得し直す。取得の間は、更新中で、押しても重ねて取得しない', async () => {
    let release: (() => void) | undefined;
    let calls: readonly FakeRequest[] = [];
    let hold = false;
    const view = renderPath('/', {
      dashboard: () => {
        if (!hold) {
          return jsonResponse(dashboard());
        }
        return new Promise<Response>((resolve) => {
          release = () => {
            resolve(jsonResponse(dashboard()));
          };
        });
      },
    });
    calls = view.calls;
    await screen.findByRole('heading', { name: '安全性' });
    const before = dashboardCalls(calls).length;
    const button = screen.getByRole('button', { name: '更新' });
    expect(button.getAttribute('aria-disabled')).toBe('false');
    hold = true;

    fireEvent.click(button);

    await waitFor(() => {
      expect(dashboardCalls(calls)).toHaveLength(before + 1);
    });
    expect(screen.getByRole('button', { name: '更新中…' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: '更新中…' }));
    expect(dashboardCalls(calls)).toHaveLength(before + 1);

    hold = false;
    release?.();

    expect(await screen.findByRole('button', { name: '更新' })).toBeDefined();
    expect(screen.getByRole('button', { name: '更新' }).getAttribute('aria-disabled')).toBe(
      'false',
    );
  });
});

describe('ダッシュボード: 表示', () => {
  it('最終のデータ取得日時と最終の評価日時を、ダッシュボードの中に示す（ヘッダーには、示さない）', async () => {
    renderPath('/');

    await screen.findByRole('heading', { name: '安全性' });

    const meta = screen.getByTestId('dashboard-meta');
    expect(meta.textContent).toContain('最終のデータ取得: 2026/10/09 11:55');
    expect(meta.textContent).not.toContain('11:55:00');
    expect(meta.textContent).toContain('最終の評価: 2026/10/09 12:00');
    expect(meta.textContent).not.toContain('12:00:00');
    expect(within(screen.getByRole('banner')).queryByText(/最終のデータ取得/)).toBeNull();
  });

  it('評価がまだなら、最終の評価日時を示さない', async () => {
    renderPath('/', {
      dashboard: () =>
        new Response(JSON.stringify({ ...dashboard(), evaluatedAt: null }), { status: 200 }),
    });

    await screen.findByRole('heading', { name: '安全性' });

    expect(screen.queryByText(/最終の評価/)).toBeNull();
  });

  it('判定の対象期間は、「期間の評価」の見出しに示す（期間を選んでいないとき: 既定の期間と、満足度の期間）。カードごとには示さない', async () => {
    renderPath('/');

    await screen.findByRole('heading', { name: '安全性' });

    expect(
      within(screen.getByTestId('band-period')).getByRole('heading', { level: 2 }).textContent,
    ).toBe('期間の評価（直近30日）');
    expect(document.querySelectorAll('.viewpoint-card .evaluated-period')).toHaveLength(0);
    expect(screen.queryByTestId('evaluated-period-common')).toBeNull();
  });

  it('期間を選んだとき: 見出しは、選んだ期間だけ（満足度も、選んだ期間で評価するため、「満足度は」を付けない）。カードごとには示さない', async () => {
    renderPath('/?periodDays=30', {
      dashboard: () =>
        jsonResponse(
          dashboard({
            periodDays: 30,
            viewpoints: [
              card(),
              card({ viewpointId: 'satisfaction', name: '満足度', status: 'NORMAL' }),
            ],
          }),
        ),
    });

    await screen.findByRole('heading', { name: '安全性' });

    expect(
      within(screen.getByTestId('band-period')).getByRole('heading', { level: 2 }).textContent,
    ).toBe('期間の評価（直近30日）');
    expect(document.querySelectorAll('.viewpoint-card .evaluated-period')).toHaveLength(0);
  });

  it('評価前の観点（期間がない）や、観点どうしで期間が違うときも、カードごとには示さない。見出しは、選んだ期間（または既定）のまま', async () => {
    renderPath('/', {
      dashboard: () =>
        jsonResponse(
          dashboard({
            viewpoints: [
              card(),
              card({
                viewpointId: 'harvestSpeed',
                name: '収穫速度',
                evaluatedFrom: '2026-10-08T03:00:00.000Z',
              }),
              card({
                viewpointId: 'satisfaction',
                name: '満足度',
                status: 'UNKNOWN',
                statuses: { short: null, long: 'UNKNOWN' },
                metrics: {},
                metricStatuses: {},
                evaluatedFrom: null,
                evaluatedTo: null,
                evaluatedAt: null,
              }),
            ],
          }),
        ),
    });

    await screen.findByRole('heading', { name: '安全性' });

    expect(screen.queryByText(/判定の対象期間/)).toBeNull();
    expect(
      within(screen.getByTestId('band-period')).getByRole('heading', { level: 2 }).textContent,
    ).toBe('期間の評価（直近30日）');
  });

  it('カードの詳細へのリンクは、題名の 1 つだけ（「詳細を見る」の二重のリンクはない）', async () => {
    renderPath('/');

    await screen.findByRole('heading', { name: '安全性' });

    const safety = cardOf('安全性');
    const links = within(safety).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe('安全性');
    expect(
      within(safety)
        .getByRole('heading', { name: '安全性' })
        .contains(links[0] ?? null),
    ).toBe(true);
    expect(screen.queryByText(/詳細を見る/)).toBeNull();
    // 観点別の状態の表は廃止したため、題名のリンクだけ
    expect(screen.getAllByRole('link', { name: '安全性' })).toHaveLength(1);
  });

  it('期間を選んでいないとき、満足度のカードの詳細へのリンクは、期間を付けない（満足度の既定の 30 日で開く）', async () => {
    renderPath('/');

    await screen.findByRole('heading', { name: '満足度' });

    // 不明のカードには、データ入力・取り込みへの案内のリンクもある。観点の詳細へのリンクは、題名の 1 つ
    expect(
      within(cardOf('満足度'))
        .getAllByRole('link', { name: '満足度' })
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/?viewpoint=satisfaction']);
  });

  it('カードのリンクは、観点の詳細のドロワーを開く（ダッシュボードの URL に観点を付ける）。期間は、選んでいるときだけ引き継ぐ', async () => {
    renderPath('/?periodDays=60');

    await screen.findByRole('heading', { name: '安全性' });

    expect(
      within(cardOf('安全性'))
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/?viewpoint=safety&periodDays=60']);
    expect(within(cardOf('満足度')).getAllByRole('link')[0]?.getAttribute('href')).toBe(
      '/?viewpoint=satisfaction&periodDays=60',
    );
  });

  it('メトリクスごとの判定を、アイコンと文字で示す（色だけに頼らない）。ステータスコードの名称も同様', async () => {
    renderPath('/', {
      dashboard: () =>
        jsonResponse(
          dashboard({
            viewpoints: [
              card({
                metrics: { emergencyStopPerHour: 0.03, nearMissPerHour: null },
                metricStatuses: { emergencyStopPerHour: 'CAUTION' },
                statusDetail: { code: 'FALLEN', name: '転倒（姿勢異常）', category: 'ERROR' },
              }),
            ],
          }),
        ),
    });

    await screen.findByRole('heading', { name: '安全性' });
    const element = cardOf('安全性');

    const emergency = within(element).getByText('0.030').closest('dd');
    expect(emergency?.textContent).toContain('0.030回/時間');
    expect(emergency?.className).toContain('metric-caution');
    expect(emergency?.textContent).toContain('注意');
    const nearMiss = within(element).getByText('—').closest('dd');
    expect(nearMiss?.className).toContain('metric-none');
    const status = within(element).getByText('転倒（姿勢異常）').closest('dd');
    expect(status?.className).toContain('metric-error');
    expect(status?.textContent).toContain('異常');
  });

  it('データが未取得なら、その旨と、データ入力・取り込み設定への導線を示す。古い場合は警告。いずれも、取得日時の欄（ダッシュボードの中）に示す', async () => {
    const none = renderPath('/', {
      dashboard: () =>
        jsonResponse(dashboard({ dataFreshness: 'NONE', lastReceivedAt: null, evaluatedAt: null })),
    });

    const notice = (await screen.findByText(/データがまだ取り込まれていません/)).closest('div');
    if (notice === null) {
      throw new Error('テストの前提: 通知がある');
    }
    expect(notice.textContent).toContain('データがまだ取り込まれていません');
    expect(within(notice).getByRole('link', { name: 'データ入力へ' }).getAttribute('href')).toBe(
      '/data-entry',
    );
    expect(within(notice).getByRole('link', { name: '取り込みへ' }).getAttribute('href')).toBe(
      '/settings/ingestion',
    );
    expect(within(screen.getByTestId('dashboard-meta')).getByText('未取得')).toBeDefined();
    none.unmount();

    renderPath('/', { dashboard: () => jsonResponse(dashboard({ dataFreshness: 'STALE' })) });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('データが古くなっています');
    expect(within(screen.getByTestId('dashboard-meta')).getByText('（古い）')).toBeDefined();
  });
});

describe('ダッシュボード: 状態の見せ方', () => {
  it('見出し（h2）は、推奨アクション・現在（重点 2 観点のカード）・期間の評価（先頭に状態ごとの観点の数の内訳、続いて 10 観点のカード。対象期間つき）で、見分けがつく。内訳に、見える見出しはない', async () => {
    renderPath('/');

    await screen.findByRole('heading', { name: '安全性' });

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['データの情報', '推奨アクション', '現在', '期間の評価（直近30日）']);
    expect(screen.queryByRole('heading', { name: '状態ごとの観点の数' })).toBeNull();
  });

  it('観点別の状態の表は、ない。観点ごとの状態は、カードのバッジ（文字とアイコン）で示し、「現在」のカードの後ろに、「期間の評価」（先頭に内訳、続いてカード）が並ぶ', async () => {
    renderPath('/');

    await screen.findByRole('heading', { name: '安全性' });

    expect(screen.queryByTestId('viewpoint-status-table')).toBeNull();
    expect(document.querySelectorAll('table.status-table')).toHaveLength(0);
    // 「期間の評価」の状態
    expect(
      ['safety', 'harvestSpeed', 'satisfaction'].map(
        (id) =>
          screen.getByTestId(`period-${id}`).querySelector('.card-head .status-badge')?.textContent,
      ),
    ).toEqual(['正常', '注意', '不明']);
    // 「現在」のカード、「期間の評価」の内訳、「期間の評価」のカードの順に並ぶ
    const current = screen.getByTestId('current-harvestSpeed');
    const breakdown = screen.getByTestId('breakdown');
    const firstPeriod = screen.getByTestId('period-safety');
    expect(
      current.compareDocumentPosition(breakdown) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      breakdown.compareDocumentPosition(firstPeriod) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('カードは、「現在」（短期の評価。重点 2 観点）と「期間の評価」を、別々のカードで示す。値・状態・評価の時刻は、カードごとの 1 回の評価の結果（診断・推奨アクションは、カードに出さない）。悪い方の合成の注記は、ない', async () => {
    renderPath('/', {
      dashboard: () =>
        jsonResponse(
          dashboard({
            viewpoints: [
              card({
                viewpointId: 'harvestSpeed',
                name: '収穫速度',
                status: 'ERROR',
                statuses: { short: 'ERROR', long: 'NORMAL' },
                diagnosticMessage: '収穫速度: 正常（期間）',
                recommendedAction: '期間の推奨アクション',
                current: currentResult({
                  status: 'ERROR',
                  metrics: { emergencyStopPerHour: 3, nearMissPerHour: null },
                  metricStatuses: { emergencyStopPerHour: 'ERROR' },
                  diagnosticMessage: '収穫速度: 異常（現在）',
                  recommendedAction: '現在の推奨アクション',
                  evaluatedAt: '2026-10-09T03:04:00.000Z',
                }),
              }),
              card({
                viewpointId: 'durability',
                name: '耐久性',
                status: 'NORMAL',
                statuses: { short: null, long: 'NORMAL' },
              }),
            ],
          }),
        ),
    });

    await screen.findByRole('heading', { name: '耐久性' });

    const current = screen.getByTestId('current-harvestSpeed');
    const period = screen.getByTestId('period-harvestSpeed');
    expect(current.querySelector('.card-head .status-badge')?.textContent).toContain('異常');
    expect(current.querySelector('.card-basis')?.textContent).not.toContain('直近24時間');
    // 異常のカードでも、診断メッセージ・推奨アクションは出さない（推奨アクションの帯と、観点の詳細で読む）
    expect(current.textContent).not.toContain('収穫速度: 異常（現在）');
    expect(current.textContent).not.toContain('現在の推奨アクション');
    expect(current.textContent).toContain('3.000回/時間');
    expect(screen.getByTestId('current-harvestSpeed-evaluated-at').textContent).toBe(
      '評価: 2026/10/09 12:04',
    );
    // 「期間の評価」も、数値だけ（診断・推奨アクションは、観点の詳細で読める）
    expect(period.querySelector('.card-head .status-badge')?.textContent).toContain('正常');
    expect(period.textContent).not.toContain('収穫速度: 正常（期間）');
    expect(period.textContent).not.toContain('期間の推奨アクション');
    expect(period.textContent).not.toContain('現在の推奨アクション');
    expect(screen.getByTestId('period-harvestSpeed-evaluated-at').textContent).toBe(
      '評価: 2026/10/09 12:00',
    );
    // 短期の評価を持たない観点は、「現在」のカードがない（「期間の評価」だけ）
    expect(screen.queryByTestId('current-durability')).toBeNull();
    expect(screen.getByTestId('period-durability')).toBeDefined();
    // 以前の「悪い方」の合成の注記は、ない
    expect(screen.queryByTestId('short-worse-harvestSpeed')).toBeNull();
  });

  it('状態ごとの観点の数は、「期間の評価」の内訳だけを示す（「現在」の内訳は、設けない。「現在」の評価が悪くても、期間の評価の件数に混ぜない）', async () => {
    renderPath('/', {
      dashboard: () =>
        jsonResponse(
          dashboard({
            viewpoints: [
              card({
                status: 'ERROR',
                statuses: { short: 'ERROR', long: 'NORMAL' },
                current: currentResult({ status: 'ERROR' }),
              }),
              card({
                viewpointId: 'durability',
                name: '耐久性',
                status: 'NORMAL',
                statuses: { short: null, long: 'NORMAL' },
              }),
            ],
          }),
        ),
    });

    await screen.findByRole('heading', { name: '安全性' });

    const cells = (status: string) =>
      [...screen.getByTestId(`breakdown-${status}`).querySelectorAll('td.breakdown-number')].map(
        (cell) => cell.textContent,
      );
    // 「現在」は異常だが、「期間の評価」は 2 観点とも正常（内訳は、「期間の評価」だけ）
    expect(cells('ERROR')).toEqual(['0', '0%']);
    expect(cells('NORMAL')).toEqual(['2', '100%']);
    expect(screen.getByRole('table', { name: '状態ごとの観点の数（全 2 観点）' })).toBeDefined();
    expect(screen.queryByTestId('summary-current')).toBeNull();
    expect(screen.getAllByTestId('breakdown')).toHaveLength(1);
  });
});

describe('観点の詳細（UC-02・UC-04。SC-03）', () => {
  it('診断結果は、「現在」（短期の評価）と「期間の評価」（長期の評価）の 2 つの欄で、別々に示す。見出しに、悪い方への合成のステータスは付けない', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const diagnosisPanel = await screen.findByTestId('diagnosis');

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('環境適応性');
    const period = within(diagnosisPanel).getByTestId('diagnosis-period');
    expect(period.textContent).toContain('期間の評価（直近7日）');
    expect(period.textContent).toContain('注意');
    expect(within(period).getByTestId('diagnostic-message').textContent).toContain(
      '温度 27.0℃（注意）',
    );
    expect(within(period).getByTestId('recommended-action').textContent).toContain(
      'ハウスの環境を現場で確認し',
    );
    expect(period.textContent).toMatch(
      /判定の対象期間: 2026\/10\/02 12:00:00 〜 2026\/10\/09 12:00:00/,
    );
    expect(period.textContent).toContain('評価: 2026/10/09 12:00:00');
    const current = within(diagnosisPanel).getByTestId('diagnosis-current');
    expect(current.textContent).toContain('現在 ─ 最新の値');
    expect(current.textContent).not.toContain('直近24時間');
    expect(current.textContent).toContain('正常');
    expect(within(current).getByTestId('current-diagnostic-message').textContent).toContain(
      '温度 20.0℃（正常）',
    );
    expect(within(current).getByTestId('current-recommended-action').textContent).toContain(
      '現在の状態を維持し',
    );
    expect(current.textContent).toMatch(
      /判定の対象期間: 2026\/10\/08 12:00:00 〜 2026\/10\/09 12:00:00/,
    );
    expect(within(diagnosisPanel).queryByTestId('unknown-guide')).toBeNull();
    // 視点（短期・長期）の切り替えは、ない
    expect(screen.queryByRole('radio', { name: '短期' })).toBeNull();
    // 対象の設備は、ページの中の選択（以前は、ヘッダー）。選んでいる設備を示す
    expect(screen.getByLabelText<HTMLSelectElement>('対象の設備').value).toBe('HOUSE-01');
  });

  it('「対象の設備」は、ハウス・ロボット・センサーを選べる（ページの中にある。以前は、ヘッダー）。選ぶと、その設備で取得し直す', async () => {
    const { calls } = renderPath('/viewpoints/environmentalAdaptability');
    const select = await screen.findByLabelText<HTMLSelectElement>('対象の設備');
    await waitFor(() => {
      expect(select.options).toHaveLength(3);
    });

    expect([...select.options].map((option) => option.textContent)).toEqual([
      'ハウス1',
      '　収穫ロボット1（ロボット）',
      '　環境センサー1（センサー）',
    ]);
    expect(within(screen.getByRole('banner')).queryByLabelText('対象の設備')).toBeNull();

    fireEvent.change(select, { target: { value: 'SENSOR-01' } });

    await waitFor(() => {
      expect(detailCalls(calls).at(-1)?.query.get('equipmentId')).toBe('SENSOR-01');
    });
    expect(select.value).toBe('SENSOR-01');
  });

  it('設備が 1 つもなければ、「対象の設備」の選択を無効にする', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      equipment: () => jsonResponse({ facilities: [] }),
    });

    const select = await screen.findByLabelText<HTMLSelectElement>('対象の設備');

    await waitFor(() => {
      expect(select.disabled).toBe(true);
    });
  });

  it('根拠のメトリクス: 全メトリクスの値（欠損は「—」）と、指標ごとの判定（判定なしを含む）、主要の印を、「現在」と「期間の評価」の列で別々に表示する', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const basis = await screen.findByTestId('basis');

    const temperature = within(basis).getByTestId('metric-temperatureCelsius');
    expect(temperature.textContent).toContain('温度');
    expect(temperature.textContent).toContain('主要');
    // 水準の指標は、「現在」は直近値、「期間の評価」は平均
    expect(within(temperature).getByTestId('metric-current-temperatureCelsius').textContent).toBe(
      '20.0℃正常',
    );
    expect(within(temperature).getByTestId('metric-period-temperatureCelsius').textContent).toBe(
      '27.0℃注意',
    );
    const illuminance = within(basis).getByTestId('metric-illuminanceLux');
    expect(illuminance.textContent).toContain('—');
    expect(illuminance.textContent).toContain('不明');
    const co2 = within(basis).getByTestId('metric-co2Ppm');
    expect(within(co2).getByTestId('metric-current-co2Ppm').textContent).toContain('880ppm');
    expect(within(co2).getByTestId('metric-period-co2Ppm').textContent).toContain('900ppm');
    expect(co2.textContent).toContain('判定なし');
    // 判定なしは、「現在」の列は「判定なし」、「期間の評価」の列は「—」。「期間の評価」の列は、見出しもセルも中央にそろえる（class）
    expect(
      must(within(co2).getByTestId('metric-current-co2Ppm').querySelector('.metric-cell-judgement'))
        .textContent,
    ).toBe('判定なし');
    expect(
      must(within(co2).getByTestId('metric-period-co2Ppm').querySelector('.metric-cell-judgement'))
        .textContent,
    ).toBe('—');
    expect(
      within(co2).getByTestId('metric-period-co2Ppm').classList.contains('metric-period-column'),
    ).toBe(true);
    expect(
      within(basis).getAllByRole('columnheader').at(-1)?.classList.contains('metric-period-column'),
    ).toBe(true);
    expect(must(temperature.querySelector('th .metric-name-cell')).textContent).toContain('主要');
    // 見出し（アイコンと文字）は、中心をそろえる専用の class を持つ
    expect(
      must(screen.getByRole('heading', { level: 1 }).querySelector('.viewpoint-icon')),
    ).toBeDefined();
    expect(screen.getByRole('heading', { level: 1 }).classList.contains('viewpoint-heading')).toBe(
      true,
    );
    expect(co2.textContent).not.toContain('主要');
    expect(within(basis).queryByTestId('metric-status')).toBeNull();
    // 画面での呼び方（用語集）: 「メトリクス」ではなく「指標」
    expect(within(basis).getByRole('heading', { name: '根拠の指標' })).toBeDefined();
    expect(
      within(basis)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['指標', '現在 ─ 最新の値', '期間の評価（直近7日）']);
    expect(basis.textContent).not.toContain('メトリクス');
  });

  it('根拠のメトリクス: 短期を持たない観点は、「現在」の列がなく、「期間の評価」の列だけ', async () => {
    renderPath('/viewpoints/durability', {
      detail: () =>
        jsonResponse(
          detail({
            viewpointId: 'durability',
            name: '耐久性',
            hasShortHorizon: false,
            short: null,
            currentMetrics: null,
          }),
        ),
    });

    const basis = await screen.findByTestId('basis');

    expect(
      within(basis)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['指標', '期間の評価（直近7日）']);
    expect(within(basis).queryByTestId('metric-current-temperatureCelsius')).toBeNull();
    expect(within(basis).getByTestId('metric-period-temperatureCelsius')).toBeDefined();
  });

  it('判断基準: 指標ごとの条件名と、正常・注意・異常の条件を表示し、既定値であることを示す。編集への導線がある', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const criteria = await screen.findByTestId('criteria');

    expect(within(criteria).getByTestId('criteria-state').textContent).toBe('既定値');
    const temperature = within(criteria).getByTestId('criterion-temperatureCelsius');
    expect(temperature.textContent).toContain('10℃以上25℃未満');
    expect(temperature.textContent).toContain('0℃以上10℃未満、25℃以上35℃未満');
    expect(temperature.textContent).toContain('0℃未満、35℃以上');
    expect(within(criteria).getByTestId('criterion-illuminanceLux').textContent).toContain(
      '20,000lx以上40,000lx未満',
    );
    expect(
      within(criteria).getByRole('link', { name: '判断基準を編集' }).getAttribute('href'),
    ).toBe('/viewpoints/environmentalAdaptability/criteria');
    expect(within(criteria).queryByTestId('criteria-status-note')).toBeNull();
  });

  it('変更した判断基準・ステータスコードで判定する観点: 変更済み（版は示さない）、カスタムの旨、ステータスコードは名称で表示する', async () => {
    renderPath('/viewpoints/harvestSpeed', { detail: () => jsonResponse(speedDetail()) });

    const criteria = await screen.findByTestId('criteria');
    const basis = screen.getByTestId('basis');

    expect(within(criteria).getByTestId('criteria-state').textContent).toBe('変更済み');
    expect(within(criteria).getByTestId('criteria-status-note').textContent).toContain(
      'メニューの「ステータスコード」',
    );
    // ステータスは、「現在」の列だけ。「期間の評価」の列は、判定なし（ADR-0029）
    expect(within(basis).getByTestId('metric-current-status').textContent).toContain('収穫中');
    expect(within(basis).getByTestId('metric-current-status').textContent).toContain('正常');
    expect(within(basis).getByTestId('metric-period-status').textContent).toContain('—');
    expect(
      must(
        within(basis).getByTestId('metric-period-status').querySelector('.metric-cell-judgement'),
      ).textContent,
    ).toBe('—');
    expect(within(basis).getByTestId('metric-period-status').textContent).not.toContain('判定なし');
    expect(within(criteria).getByTestId('criteria-status-note').textContent).toContain(
      '「期間の評価」では使いません',
    );
    expect(screen.getByText('カスタムの判断基準')).toBeDefined();
  });

  it('ステータスコードが未取得なら、「現在」の名称は「—」で判定なし', async () => {
    renderPath('/viewpoints/harvestSpeed', {
      detail: () =>
        jsonResponse(
          speedDetail({
            short: diagnosis({ horizon: 'SHORT', periodDays: null, status: 'UNKNOWN' }),
          }),
        ),
    });

    const cell = await screen.findByTestId('metric-current-status');

    expect(cell.textContent).toContain('—');
    expect(cell.textContent).toContain('判定なし');
  });

  it('評価できない（不明）場合は、データ不足の旨と、データ入力・取り込み状況への導線を表示する（UC-04）', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(
          detail({
            status: 'UNKNOWN',
            long: diagnosis({
              status: 'UNKNOWN',
              diagnosticMessage: '環境適応性: データ不足のため評価できません。未取得の項目: 温度',
              recommendedAction: 'データの取得・入力を確認してください（取り込みの状況、手動入力）',
            }),
          }),
        ),
    });

    const guide = await screen.findByTestId('unknown-guide');

    expect(guide.textContent).toContain('データ不足のため評価できません');
    expect(within(guide).getByRole('link', { name: 'データ入力へ' }).getAttribute('href')).toBe(
      '/data-entry',
    );
    expect(within(guide).getByRole('link', { name: '取り込みへ' })).toBeDefined();
    expect(screen.getByTestId('recommended-action').textContent).toContain(
      'データの取得・入力を確認',
    );
  });

  it('評価がまだなら、評価前である旨を示し、メトリクスは値なしで表示する', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(
          detail({
            isEvaluated: false,
            status: 'UNKNOWN',
            short: null,
            long: null,
            selected: null,
            metrics: detail().metrics.map((row) => ({
              ...row,
              value: null,
              indicatorStatus: null,
            })),
          }),
        ),
    });

    const panel = await screen.findByTestId('diagnosis');

    expect(within(panel).getAllByText(/まだ評価されていません/).length).toBeGreaterThan(0);
    expect(within(panel).getByTestId('diagnosis-period').textContent).toContain(
      'まだ評価されていません',
    );
    expect(within(panel).getByTestId('diagnosis-current').textContent).toContain(
      'まだ評価されていません',
    );
  });

  it('評価前（不明）でも、データの取得・入力を確認する推奨アクションと、データ入力・取り込み状況への導線を表示する（UC-04。ダッシュボードの評価前のカードと同じ推奨アクション）', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(
          detail({
            isEvaluated: false,
            status: 'UNKNOWN',
            short: null,
            long: null,
            selected: null,
          }),
        ),
    });

    const action = await screen.findByTestId('recommended-action');

    expect(action.textContent).toContain(UNKNOWN_ACTION);
    expect(action.textContent).toContain('推奨アクション');
    const guide = screen.getByTestId('unknown-guide');
    expect(within(guide).getByRole('link', { name: 'データ入力へ' }).getAttribute('href')).toBe(
      '/data-entry',
    );
    expect(within(guide).getByRole('link', { name: '取り込みへ' }).getAttribute('href')).toBe(
      '/settings/ingestion',
    );
  });

  it('「現在の評価はありません」に、理由のヘルプヒントを添える（「現在」の評価を持つのは、収穫速度・環境適応性だけ。SC-03-9）', async () => {
    renderPath('/viewpoints/durability', {
      detail: () =>
        jsonResponse(
          detail({
            viewpointId: 'durability',
            name: '耐久性',
            hasShortHorizon: false,
            short: null,
          }),
        ),
    });

    const card = await screen.findByTestId('diagnosis-current');
    expect(card.textContent).toContain('現在の評価はありません');
    // 空の欄の説明は、読み込み中の表示（`role="status"` の `state-view`）ではない（負荷テストが、読み込み中と見なさないため）
    expect(document.querySelector('main [role="status"].state-view')).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: '現在の評価の説明' }));

    const panel = within(card).getByTestId('help-hint-panel');
    expect(panel.textContent).toContain('収穫速度・環境適応性だけ');
    expect(panel.textContent).not.toContain('収穫精度');
    expect(panel.textContent).toContain('期間の評価だけ');
    expect(panel.textContent).not.toContain('直近24時間');
  });

  it('短期評価を持たない観点: 「現在」の欄は「現在の評価はありません」。古い URL の視点（?horizon=SHORT）は使わず、「期間の評価」を示す。推移に、視点の注記は出ない', async () => {
    renderPath('/viewpoints/durability?horizon=SHORT', {
      detail: () =>
        jsonResponse(
          detail({
            viewpointId: 'durability',
            name: '耐久性',
            hasShortHorizon: false,
            short: null,
            currentMetrics: null,
          }),
        ),
      series: () =>
        jsonResponse(
          series({
            viewpointId: 'durability',
            hasShortHorizon: false,
            feedback: { short: null, long: diagnosis() },
          }),
        ),
    });

    const panel = await screen.findByTestId('diagnosis');
    const trend = await screen.findByTestId('trend');

    expect(within(panel).getByTestId('diagnosis-current').textContent).toContain(
      '現在の評価はありません',
    );
    expect(within(panel).getByTestId('diagnosis-period').textContent).toContain('注意');
    // 視点ごとの内容は、診断の欄の 1 箇所だけ（推移の欄に、同じ内容を繰り返さない。SC-03-4）
    expect(within(trend).queryByTestId('feedback-short')).toBeNull();
    expect(within(trend).queryByTestId('no-short-note')).toBeNull();
    expect(screen.queryByText(/短期評価を持たないため/)).toBeNull();
  });

  it('期間を切り替えると、URL のクエリを更新し、詳細・推移を取得し直す（視点の切り替えは、ない。取得は、常に長期の視点）', async () => {
    const { calls } = renderPath('/viewpoints/environmentalAdaptability?periodDays=7');
    await screen.findByTestId('diagnosis');
    expect(screen.queryByRole('radio', { name: '短期' })).toBeNull();
    expect(screen.queryByRole('radio', { name: '長期' })).toBeNull();

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '30' } });
    await waitFor(() => {
      expect(window.location.search).toBe('?periodDays=30');
    });

    await waitFor(() => {
      const last = detailCalls(calls).at(-1);
      expect(last?.query.get('horizon')).toBe('LONG');
      expect(last?.query.get('periodDays')).toBe('30');
      expect(last?.query.get('equipmentId')).toBe('HOUSE-01');
    });
    expect(
      calls
        .filter((call) => call.path.endsWith('/series'))
        .at(-1)
        ?.query.get('periodDays'),
    ).toBe('30');
  });

  it('古い URL の視点（horizon=SHORT）は、使わない（長期で取得する）。期間を選ぶと、URL から外れる', async () => {
    const { calls } = renderPath(
      '/viewpoints/environmentalAdaptability?horizon=SHORT&periodDays=7',
    );
    await screen.findByTestId('diagnosis');

    expect(detailCalls(calls).at(-1)?.query.get('horizon')).toBe('LONG');
    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '90' } });
    await waitFor(() => {
      expect(window.location.search).toBe('?periodDays=90');
    });
  });

  it('ダッシュボードへ戻るリンクは、期間だけを引き継ぐ（視点は、ダッシュボードにない）。期間を選んでいなければ、付けない', async () => {
    const view = renderPath('/viewpoints/environmentalAdaptability?horizon=SHORT&periodDays=30');

    const breadcrumb = await screen.findByRole('navigation', { name: 'パンくず' });
    const link = within(breadcrumb).getByRole('link', { name: 'ダッシュボード' });

    expect(link.getAttribute('href')).toBe('/?periodDays=30');
    view.unmount();

    renderPath('/viewpoints/environmentalAdaptability?horizon=SHORT');
    const second = within(await screen.findByRole('navigation', { name: 'パンくず' })).getByRole(
      'link',
      { name: 'ダッシュボード' },
    );
    expect(second.getAttribute('href')).toBe('/');
  });

  it('選んだ設備では評価しない観点は、その旨と、設備の選び直しを示す', async () => {
    renderPath('/viewpoints/harvestAccuracy', {
      detail: () => errorResponse(404, 'NOT_FOUND', 'この設備では評価しない観点です'),
    });

    const message = await screen.findByTestId('not-applicable');

    expect(message.textContent).toContain('この設備では評価しない観点です');
    expect(message.textContent).toContain('設備を選び直してください');
  });

  it('その他のエラーは、利用者向けのメッセージと、再読み込みを示す', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      detail: () => errorResponse(500, 'INTERNAL_ERROR', 'サーバーでエラーが発生しました'),
    });

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toContain('サーバーでエラーが発生しました');
    expect(within(alert).getByRole('button', { name: '再読み込み' })).toBeDefined();
  });

  it('設備の階層を取得できなければ、エラーを示す', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      equipment: () => errorResponse(500, 'INTERNAL_ERROR', '設備を取得できません'),
    });

    expect((await screen.findByRole('alert')).textContent).toContain('設備を取得できません');
  });

  it('読み込み中は、その旨を示す', () => {
    renderPath('/viewpoints/environmentalAdaptability');

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ダッシュボード');
  });

  it('満足度の観点は、満足度の詳細へ移る', async () => {
    renderPath('/viewpoints/satisfaction', {
      detail: () => jsonResponse(satisfactionDetail([5, 5, 5, 5, 5, 5, 5, 5, 5])),
    });

    expect(await screen.findByRole('heading', { name: /満足度の詳細/ })).toBeDefined();
    expect(window.location.pathname).toBe('/satisfaction');
  });
});

describe('観点の詳細: 推移（UC-03）', () => {
  it('主要メトリクスはグラフを開いて表示し、それ以外は閉じておく。期間の平均値を併記する', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const trend = await screen.findByTestId('trend');

    const temperature = within(trend).getByTestId('trend-temperatureCelsius');
    expect(temperature.getAttribute('open')).not.toBeNull();
    expect(
      within(temperature).getByTestId('trend-average-temperatureCelsius').textContent,
    ).toContain('期間の平均値: 23.5℃');
    expect(temperature.querySelector('svg.line-chart')).not.toBeNull();
    // 帯・平均線を描く
    expect(temperature.querySelectorAll('rect.chart-band').length).toBeGreaterThan(0);
    expect(temperature.querySelector('[data-testid="chart-average-line"]')).not.toBeNull();
    const co2 = within(trend).getByTestId('trend-co2Ppm');
    expect(co2.getAttribute('open')).toBeNull();
    expect(co2.querySelector('svg.line-chart')).not.toBeNull();
    expect(within(trend).getByText(/日ごと/)).toBeDefined();
  });

  it('データのない指標は、グラフの代わりに、データがない旨と、平均値は「—」', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const humidity = await screen.findByTestId('trend-humidityPercent');

    expect(humidity.textContent).toContain('この期間のデータがありません');
    expect(humidity.querySelector('svg')).toBeNull();
    expect(within(humidity).getByTestId('trend-average-humidityPercent').textContent).toContain(
      '—',
    );
  });

  it('判断基準のない指標（メトリクス）は、背景の帯なしで描く。1時間ごとの推移も描く', async () => {
    const hourly = Array.from({ length: 24 }, (_, index) => ({
      at: new Date(Date.parse('2026-10-08T04:00:00.000Z') + index * 3_600_000).toISOString(),
      value: index === 10 ? 50 : null,
    }));
    renderPath('/viewpoints/harvestSpeed?horizon=SHORT', {
      detail: () => jsonResponse(speedDetail()),
      series: () =>
        jsonResponse(
          series({
            viewpointId: 'harvestSpeed',
            horizon: 'SHORT',
            horizonUsed: 'SHORT',
            periodDays: null,
            bucket: 'HOUR',
            metrics: [
              { metricId: 'harvestOperatingHours', isPrimary: false, points: hourly, average: 50 },
            ],
          }),
        ),
    });

    const trend = await screen.findByTestId('trend');
    const metric = within(trend).getByTestId('trend-harvestOperatingHours');

    expect(metric.querySelectorAll('rect.chart-band')).toHaveLength(0);
    expect(metric.querySelectorAll('circle.chart-dot')).toHaveLength(1);
    expect(within(trend).getByText(/1時間ごと/)).toBeDefined();
  });

  it('ステータスの推移: 期間の開始時点と、期間内の変化を、時系列で表示する', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const history = await screen.findByTestId('status-history');

    const items = within(history).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('期間の開始時点');
    expect(items[0]?.textContent).toContain('正常');
    expect(items[1]?.textContent).toContain('2026/10/06 12:00:00');
    expect(items[1]?.textContent).toContain('注意');
    const segments = history.querySelectorAll('.status-segment');
    expect([...segments].map((segment) => segment.textContent)).toEqual(['正常', '注意']);
  });

  it.each<[SeriesResponse['statusHistory'], string, number]>([
    [{ initial: null, changes: [] }, 'この期間に記録されたステータスの変化はありません', 0],
    [{ initial: 'ERROR', changes: [] }, '期間の開始時点', 1],
    [
      { initial: null, changes: [{ changedAt: '2026-10-08T03:00:00.000Z', status: 'ERROR' }] },
      '2026/10/08 12:00:00',
      1,
    ],
  ])('ステータスの推移（%j）の表示', async (statusHistory, expectedText, segmentCount) => {
    renderPath('/viewpoints/environmentalAdaptability', {
      series: () => jsonResponse(series({ statusHistory })),
    });

    const history = await screen.findByTestId('status-history');

    expect(history.textContent).toContain(expectedText);
    expect(history.querySelectorAll('.status-segment')).toHaveLength(segmentCount);
  });

  it.each<[string, SeriesResponse['statusHistory']]>([
    [
      '期間の開始時点のステータスがない（変化が、期間の終わり近くだけ）',
      {
        initial: null,
        changes: [
          { changedAt: '2026-10-09T02:58:00.000Z', status: 'CAUTION' },
          { changedAt: '2026-10-09T02:59:00.000Z', status: 'NORMAL' },
        ],
      },
    ],
    [
      '期間の開始時点のステータスがある',
      {
        initial: 'NORMAL',
        changes: [{ changedAt: '2026-10-06T03:00:00.000Z', status: 'CAUTION' }],
      },
    ],
  ])(
    'ステータスの推移の帯は、区間の比率に応じて、帯の全幅を使う（%s）',
    async (_name, statusHistory) => {
      renderPath('/viewpoints/environmentalAdaptability', {
        series: () => jsonResponse(series({ statusHistory })),
      });

      const history = await screen.findByTestId('status-history');

      const grows = [...history.querySelectorAll<HTMLElement>('.status-segment')].map((segment) =>
        Number(segment.style.flexGrow),
      );
      expect(grows.reduce((sum, grow) => sum + grow, 0)).toBeCloseTo(1, 5);
    },
  );

  it('診断の欄に、「現在」と「期間の評価」の診断メッセージ・推奨アクションを、別々に表示する（フィードバックの欄は、1 つにまとめた。SC-03-4）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');
    const diagnosisPanel = await screen.findByTestId('diagnosis');
    const trend = await screen.findByTestId('trend');

    const current = within(diagnosisPanel).getByTestId('diagnosis-current');
    expect(current.textContent).toContain('正常');
    expect(current.textContent).toContain('診断メッセージ');
    expect(current.textContent).toContain('推奨アクション');
    expect(current.textContent).toContain('判定の対象期間');
    expect(within(diagnosisPanel).getByTestId('diagnosis-period').textContent).toContain('注意');
    expect(within(diagnosisPanel).getByTestId('diagnosis-period').textContent).toContain(
      '温度 27.0℃（注意）',
    );
    expect(screen.queryByText('視点ごとのフィードバック')).toBeNull();
    expect(within(trend).queryByTestId('feedback-short')).toBeNull();
    expect(within(trend).queryByTestId('feedback-long')).toBeNull();
  });

  it('未評価の欄は、その旨を示す', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      detail: () => jsonResponse(detail({ short: null, long: null })),
    });

    const panel = await screen.findByTestId('diagnosis');

    expect(within(panel).getByTestId('diagnosis-current').textContent).toContain(
      'まだ評価されていません',
    );
    expect(within(panel).getByTestId('diagnosis-period').textContent).toContain(
      'まだ評価されていません',
    );
  });

  it('観点の詳細の構成は、上から、診断・根拠の指標・推移・元データ・判断基準（SC-03-4）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');
    await screen.findByTestId('trend');
    await screen.findByTestId('source-data');

    const ids = ['diagnosis', 'basis', 'trend', 'source-data', 'criteria'];
    const nodes = ids.map((id) => screen.getByTestId(id));
    for (let index = 1; index < nodes.length; index += 1) {
      const previous = must(nodes[index - 1]);
      const current = must(nodes[index]);
      expect(previous.compareDocumentPosition(current) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it('推移と元データは、折りたたみ（既定は閉）。見出しを押すと開き、もう一度押すと閉じる（SC-03-4）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const trend = await screen.findByTestId('trend');
    const source = await screen.findByTestId('source-data');

    for (const panel of [trend, source]) {
      expect(panel.tagName).toBe('DETAILS');
      expect((panel as HTMLDetailsElement).open).toBe(false);
      const summary = must(panel.querySelector('summary'));
      expect(summary.querySelector('h2')).not.toBeNull();
      fireEvent.click(summary);
      expect((panel as HTMLDetailsElement).open).toBe(true);
      fireEvent.click(summary);
      expect((panel as HTMLDetailsElement).open).toBe(false);
    }
    expect(trend.querySelector('summary h2')?.textContent).toBe('推移');
    expect(source.querySelector('summary h2')?.textContent).toBe('元データ');
  });

  it('開いた推移の欄は、期間を切り替えて、読み込み直しても、開いたままにする（SC-03-4）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');
    const trend = await screen.findByTestId('trend');
    fireEvent.click(must(trend.querySelector('summary')));
    await waitFor(() => {
      expect(screen.getByTestId<HTMLDetailsElement>('trend').open).toBe(true);
    });

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '30' } });

    await waitFor(() => {
      expect(window.location.search).toContain('periodDays=30');
    });
    const again = await screen.findByTestId('trend');
    expect((again as HTMLDetailsElement).open).toBe(true);
  });

  it('グラフの下に、値の表を、見える折りたたみ（既定は閉）で示す。日時・値・状態の列がある（SC-03-2）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const trend = await screen.findByTestId('trend');
    const values = within(trend).getByTestId('trend-values-temperatureCelsius');

    expect(values.tagName).toBe('DETAILS');
    expect((values as HTMLDetailsElement).open).toBe(false);
    expect(values.closest('.visually-hidden')).toBeNull();
    expect(values.querySelector('summary')?.textContent).toBe('値の表');
    const table = within(values).getByTestId('trend-table-temperatureCelsius');
    expect(table.closest('.visually-hidden')).toBeNull();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['日時', '温度（℃）', '状態']);
    // 20℃は正常、欠損は「—」、26℃は注意
    const rows = within(table).getAllByRole('row');
    expect(rows[1]?.textContent).toContain('正常');
    expect(rows[3]?.textContent).toContain('—');
    expect(rows[7]?.textContent).toContain('注意');
  });

  it('グラフの点を選ぶと、日時・値・状態を、グラフの下に表示する（SC-03-2）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const temperature = await screen.findByTestId('trend-temperatureCelsius');
    const readout = within(temperature).getByTestId('chart-readout');
    expect(readout.textContent).toContain('点を選ぶと');

    fireEvent.click(must(temperature.querySelectorAll('g.chart-point')[0]));

    expect(readout.textContent).toContain('2026/10/03');
    expect(readout.textContent).toContain('20.0℃');
    expect(readout.textContent).toContain('正常');
  });

  it('推移の説明を、画面に出す: ステータスの推移は最終ステータスの履歴で期間を変えても同じ／背景の帯は現在の基準（SC-03-3。D-24・D-25）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const history = await screen.findByTestId('status-history');
    const trend = await screen.findByTestId('trend');

    const note = within(history).getByTestId('status-history-note').textContent;
    expect(note).toContain('最終ステータス');
    expect(note).toContain('期間を変えても、同じです');
    expect(within(trend).getByTestId('chart-band-note').textContent).toContain(
      '背景の帯は、現在の基準',
    );
  });

  it('ステータスの帯の両端に、開始・終了の日時を表示する（SC-03-3）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');

    const history = await screen.findByTestId('status-history');

    expect(within(history).getByTestId('status-timeline-from').textContent).toBe(
      '2026/10/03 00:00:00',
    );
    expect(within(history).getByTestId('status-timeline-to').textContent).toBe(
      '2026/10/09 12:00:00',
    );
  });

  it('推移の取得に失敗しても、詳細は表示し、推移の欄にエラーと再読み込みを示す', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      series: () => errorResponse(500, 'INTERNAL_ERROR', '推移を取得できません'),
    });

    await screen.findByTestId('diagnosis');
    const alerts = await screen.findAllByRole('alert');

    expect(alerts.some((alert) => alert.textContent.includes('推移を取得できません'))).toBe(true);
    expect(screen.getByTestId('basis')).toBeDefined();
  });

  it('推移を読み込んでいる間は、読み込み中を示す', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      // 応答が返らない（読み込み中のまま）
      series: () => new Promise<Response>(() => undefined),
    });

    await screen.findByTestId('diagnosis');

    expect(screen.queryByTestId('trend')).toBeNull();
  });
});

describe('観点の詳細: 元データ（UC-02）', () => {
  it('分析に使ったデータの一覧: 計測日時・設備・項目・値（単位つき）・取得元・状態を表示する', async () => {
    const { calls } = renderPath('/viewpoints/environmentalAdaptability');

    const source = await screen.findByTestId('source-data');
    await within(source).findByText('27.5℃');

    const rows = within(source).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(5);
    expect(rows[0]?.textContent).toContain('2026/10/09 11:00:00');
    expect(rows[0]?.textContent).toContain('環境センサー1');
    expect(rows[0]?.textContent).toContain('温度（環境情報）');
    expect(rows[0]?.textContent).toContain('自動取り込み');
    expect(rows[0]?.textContent).toContain('有効');
    // ステータスコードは名称。欠損は「—」。単位は項目カタログから。設備・項目が不明でも、識別子で表示する
    expect(rows[1]?.textContent).toContain('収穫中');
    expect(rows[1]?.textContent).toContain('収穫ロボット1');
    expect(rows[2]?.textContent).toContain('—');
    expect(rows[2]?.textContent).toContain('手動入力');
    expect(rows[2]?.textContent).toContain('欠損');
    expect(rows[3]?.textContent).toContain('30,000lx');
    expect(rows[3]?.textContent).toContain('遅延');
    expect(rows[4]?.textContent).toContain('GONE-01');
    expect(rows[4]?.textContent).toContain('customUnknownItem');
    expect(rows[4]?.textContent).toContain('UNDEFINED_CODE');
    expect(rows[4]?.textContent).toContain('不正');
    // 診断の対象期間・設備・観点で取得する
    const request = calls.find((call) => call.path === '/observations');
    expect(request?.query.get('equipmentId')).toBe('HOUSE-01');
    expect(request?.query.get('viewpointId')).toBe('environmentalAdaptability');
    expect(request?.query.get('from')).toBe('2026-10-02T03:00:00.000Z');
    expect(request?.query.get('to')).toBe('2026-10-09T03:00:00.000Z');
    expect(request?.query.get('sort')).toBe('observedAt');
    expect(request?.query.get('direction')).toBe('desc');
    expect(request?.query.get('limit')).toBe('10');
    expect(request?.query.has('q')).toBe(false);
    expect(
      within(source).getByRole('link', { name: '計測データ一覧へ' }).getAttribute('href'),
    ).toBe('/observations');
  });

  it('評価がまだなら、期間で絞り込まずに取得する', async () => {
    const { calls } = renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(detail({ isEvaluated: false, selected: null, short: null, long: null })),
    });

    await screen.findByTestId('source-data');

    await waitFor(() => {
      expect(calls.some((call) => call.path === '/observations')).toBe(true);
    });
    const request = calls.find((call) => call.path === '/observations');
    expect(request?.query.has('from')).toBe(false);
    expect(request?.query.has('to')).toBe(false);
  });

  it('キーワード・並べ替え・向きを変えると、その条件で取得し直す（先頭のページから）。空白だけのキーワードは送らない', async () => {
    const { calls } = renderPath('/viewpoints/environmentalAdaptability');
    const source = await screen.findByTestId('source-data');
    await within(source).findByText('27.5℃');
    const observationCalls = () => calls.filter((call) => call.path === '/observations');

    fireEvent.change(within(source).getByLabelText('キーワード'), { target: { value: '  温度 ' } });
    await waitFor(() => {
      expect(observationCalls().at(-1)?.query.get('q')).toBe('温度');
    });
    fireEvent.change(within(source).getByLabelText('キーワード'), { target: { value: '   ' } });
    await waitFor(() => {
      expect(observationCalls().at(-1)?.query.has('q')).toBe(false);
    });
    fireEvent.change(within(source).getByLabelText('並べ替え', { selector: 'select' }), {
      target: { value: 'value' },
    });
    await waitFor(() => {
      expect(observationCalls().at(-1)?.query.get('sort')).toBe('value');
    });
    fireEvent.change(within(source).getByLabelText('並べ替えの向き'), { target: { value: 'asc' } });
    await waitFor(() => {
      expect(observationCalls().at(-1)?.query.get('direction')).toBe('asc');
    });
    fireEvent.change(within(source).getByLabelText('並べ替えの向き'), {
      target: { value: 'desc' },
    });
    await waitFor(() => {
      expect(observationCalls().at(-1)?.query.get('direction')).toBe('desc');
    });
    fireEvent.change(within(source).getByLabelText('並べ替え', { selector: 'select' }), {
      target: { value: 'unknown-key' },
    });
    // 一覧にない並べ替えの指定は、無視する（直前の条件のまま）
    expect(observationCalls().at(-1)?.query.get('sort')).toBe('value');
  });

  describe('並べ替え（値・カテゴリ）・キーワード検索の期間は、診断期間の終了から 31 日以内', () => {
    const ninetyDays = () => {
      const long = diagnosis({ evaluatedFrom: '2026-07-11T03:00:00.000Z', periodDays: 90 });
      return jsonResponse(detail({ long, selected: long, periodDays: 90 }));
    };
    const observationCalls = (calls: { path: string; query: URLSearchParams }[]) =>
      calls.filter((call) => call.path === '/observations');

    it('診断期間が 31 日を超えるとき、既定（日時順・キーワードなし）は、診断期間の全体で取得し、案内は出さない', async () => {
      const { calls } = renderPath('/viewpoints/environmentalAdaptability', { detail: ninetyDays });
      const source = await screen.findByTestId('source-data');
      await within(source).findByText('27.5℃');

      expect(observationCalls(calls)[0]?.query.get('from')).toBe('2026-07-11T03:00:00.000Z');
      expect(observationCalls(calls)[0]?.query.get('to')).toBe('2026-10-09T03:00:00.000Z');
      expect(within(source).queryByTestId('source-data-period-note')).toBeNull();
    });

    it.each([
      ['値の順', 'sort'],
      ['キーワード', 'keyword'],
    ])(
      '診断期間が 31 日を超えるとき、%s を使うと、終了から 31 日分に絞って取得し、その旨を示す。戻すと、診断期間の全体に戻る',
      async (_name, kind) => {
        const { calls } = renderPath('/viewpoints/environmentalAdaptability', {
          detail: ninetyDays,
        });
        const source = await screen.findByTestId('source-data');
        await within(source).findByText('27.5℃');

        if (kind === 'sort') {
          fireEvent.change(within(source).getByLabelText('並べ替え', { selector: 'select' }), {
            target: { value: 'value' },
          });
        } else {
          fireEvent.change(within(source).getByLabelText('キーワード'), {
            target: { value: '温度' },
          });
        }

        await waitFor(() => {
          expect(observationCalls(calls).at(-1)?.query.get('from')).toBe(
            '2026-09-08T03:00:00.000Z',
          );
        });
        expect(observationCalls(calls).at(-1)?.query.get('to')).toBe('2026-10-09T03:00:00.000Z');
        expect(within(source).getByTestId('source-data-period-note').textContent).toBe(
          '並べ替え・検索の対象は、診断期間のうち、終了日時から 31 日分です',
        );

        if (kind === 'sort') {
          fireEvent.change(within(source).getByLabelText('並べ替え', { selector: 'select' }), {
            target: { value: 'observedAt' },
          });
        } else {
          fireEvent.change(within(source).getByLabelText('キーワード'), { target: { value: '' } });
        }
        await waitFor(() => {
          expect(observationCalls(calls).at(-1)?.query.get('from')).toBe(
            '2026-07-11T03:00:00.000Z',
          );
        });
        expect(within(source).queryByTestId('source-data-period-note')).toBeNull();
      },
    );

    it('診断期間が 31 日以内なら、並べ替え・キーワードを使っても、診断期間のまま取得し、案内は出さない', async () => {
      const { calls } = renderPath('/viewpoints/environmentalAdaptability');
      const source = await screen.findByTestId('source-data');
      await within(source).findByText('27.5℃');

      fireEvent.change(within(source).getByLabelText('並べ替え', { selector: 'select' }), {
        target: { value: 'value' },
      });

      await waitFor(() => {
        expect(observationCalls(calls).at(-1)?.query.get('sort')).toBe('value');
      });
      expect(observationCalls(calls).at(-1)?.query.get('from')).toBe('2026-10-02T03:00:00.000Z');
      expect(within(source).queryByTestId('source-data-period-note')).toBeNull();
    });

    it('評価がまだなく、診断期間がないときは、キーワード・値・カテゴリの順を使えない（案内を示す）。日時順は使える', async () => {
      const { calls } = renderPath('/viewpoints/environmentalAdaptability', {
        detail: () =>
          jsonResponse(detail({ isEvaluated: false, selected: null, short: null, long: null })),
      });
      const source = await screen.findByTestId('source-data');
      await waitFor(() => {
        expect(observationCalls(calls)).not.toHaveLength(0);
      });

      expect(within(source).getByLabelText<HTMLInputElement>('キーワード').disabled).toBe(true);
      expect(
        within(source).getByLabelText<HTMLSelectElement>('並べ替え', { selector: 'select' })
          .disabled,
      ).toBe(true);
      expect(within(source).getByTestId('source-data-period-guidance').textContent).toBe(
        '診断（評価）がまだないため、並べ替え・キーワード検索は使えません',
      );
      expect(observationCalls(calls).every((call) => call.query.get('sort') === 'observedAt')).toBe(
        true,
      );
    });
  });

  it('ページ分割: 次へ・前へで、カーソルを進め・戻す。先頭では前へ、最後では次へを無効にする', async () => {
    const { calls } = renderPath('/viewpoints/environmentalAdaptability', {
      observations: (request) =>
        jsonResponse(
          observationList({
            nextCursor: request.query.get('cursor') === null ? 'cursor-2' : null,
          }),
        ),
    });
    const source = await screen.findByTestId('source-data');
    await within(source).findByText('27.5℃');
    const previous = within(source).getByRole<HTMLButtonElement>('button', { name: '前へ' });
    const next = within(source).getByRole<HTMLButtonElement>('button', { name: '次へ' });
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    expect(within(source).getByTestId('source-data-page').textContent).toBe('1');

    fireEvent.click(next);
    await waitFor(() => {
      expect(within(source).getByTestId('source-data-page').textContent).toBe('2');
    });
    await waitFor(() => {
      expect(
        calls
          .filter((call) => call.path === '/observations')
          .at(-1)
          ?.query.get('cursor'),
      ).toBe('cursor-2');
    });
    await within(source).findByText('27.5℃');
    expect(within(source).getByRole<HTMLButtonElement>('button', { name: '次へ' }).disabled).toBe(
      true,
    );

    fireEvent.click(within(source).getByRole('button', { name: '前へ' }));
    await waitFor(() => {
      expect(within(source).getByTestId('source-data-page').textContent).toBe('1');
    });
  });

  it('該当するデータがなければ、その旨を示す', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      observations: () => jsonResponse(observationList({ items: [] })),
    });

    const source = await screen.findByTestId('source-data');

    expect((await within(source).findByTestId('source-data-empty')).textContent).toContain(
      '該当するデータがありません',
    );
  });

  it('取得に失敗したら、エラーと再読み込みを示し、再読み込みで取得し直す', async () => {
    let failing = true;
    const { calls } = renderPath('/viewpoints/environmentalAdaptability', {
      observations: () =>
        failing
          ? errorResponse(500, 'INTERNAL_ERROR', '元データを取得できません')
          : jsonResponse(observationList()),
    });
    const source = await screen.findByTestId('source-data');
    const alert = await within(source).findByRole('alert');
    expect(alert.textContent).toContain('元データを取得できません');

    failing = false;
    fireEvent.click(within(alert).getByRole('button', { name: '再読み込み' }));

    await within(source).findByText('27.5℃');
    expect(calls.filter((call) => call.path === '/observations').length).toBeGreaterThan(1);
  });
});

describe('満足度の詳細（UC-21。SC-04）', () => {
  const FULL = [5, 4, 3, 4, 5, 4, 3, 4, 5];

  it('総合満足度・判定・判断基準（4.0以上 正常 など）・レーダーチャート・観点ごとのスターを表示する', async () => {
    renderPath('/satisfaction', { detail: () => jsonResponse(satisfactionDetail(FULL)) });

    const overall = await screen.findByTestId('overall');

    expect(within(overall).getByTestId('overall-score').textContent).toBe('4.1');
    expect(within(overall).getAllByText('正常').length).toBeGreaterThan(0);
    const criteria = within(overall).getByRole('list', { name: '判断基準' });
    expect(criteria.textContent).toContain('4.0以上');
    expect(criteria.textContent).toContain('3.0以上4.0未満');
    expect(criteria.textContent).toContain('3.0未満');
    expect(within(overall).queryByTestId('satisfaction-missing')).toBeNull();

    const radar = screen.getByTestId('radar');
    expect(radar.querySelector('svg.radar-chart')).not.toBeNull();
    expect(radar.querySelectorAll('circle.radar-dot')).toHaveLength(9);
    // 画面での呼び方（用語集）: 表の列見出しは「指標」「値」（「メトリクス」と書かない）
    expect(
      within(radar)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['指標', '値']);
    expect(radar.textContent).not.toContain('メトリクス');
    expect(within(radar).getByTestId('score-harvestAccuracy').textContent).toContain('★★★★★');
    expect(within(radar).getByTestId('score-environmentalAdaptability').textContent).toContain(
      '★★★☆☆',
    );
    expect(
      within(radar)
        .getByTestId('score-harvestAccuracy')
        .querySelector('[role="img"]')
        ?.getAttribute('aria-label'),
    ).toBe('5 / 5');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('満足度の詳細');
    expect(screen.getByRole('heading', { level: 1 }).classList.contains('viewpoint-heading')).toBe(
      true,
    );
    expect(
      screen.getByRole('heading', { level: 1 }).querySelector('.viewpoint-icon'),
    ).not.toBeNull();
  });

  it('総合満足度の判断基準の状態（既定値）と、判断基準の編集への入口を示す。入口は、満足度の判断基準の編集（他の観点と同じ画面）へ', async () => {
    renderPath('/satisfaction', { detail: () => jsonResponse(satisfactionDetail(FULL)) });

    const overall = await screen.findByTestId('overall');

    expect(within(overall).getByTestId('criteria-state').textContent).toBe('既定値');
    expect(within(overall).getByRole('link', { name: '判断基準を編集' }).getAttribute('href')).toBe(
      '/viewpoints/satisfaction/criteria',
    );
  });

  it('総合満足度の判断基準を変更しているときは、変更済み（版は示さない）と示し、変更後の閾値を、判断基準の一覧に示す', async () => {
    const changed = {
      ...getDefaultCriteria('satisfaction'),
      version: 'V3',
      isDefault: false,
      criteria: [
        {
          indicator: 'overallSatisfaction',
          kind: 'LOWER' as const,
          label: '総合満足度',
          thresholds: { errorBelow: 2.5, cautionBelow: 3.5 },
        },
      ],
    };
    renderPath('/satisfaction', {
      detail: () => jsonResponse(satisfactionDetail(FULL, { criteria: changed })),
    });

    const overall = await screen.findByTestId('overall');

    expect(within(overall).getByTestId('criteria-state').textContent).toBe('変更済み');
    const criteria = within(overall).getByRole('list', { name: '判断基準' });
    expect(criteria.textContent).toContain('3.5以上');
    expect(criteria.textContent).toContain('2.5以上3.5未満');
    expect(criteria.textContent).toContain('2.5未満');
  });

  it('9観点のいずれかが未入力なら、不明とし、未入力の観点を挙げて、データ入力へ促す', async () => {
    renderPath('/satisfaction', {
      detail: () => jsonResponse(satisfactionDetail([5, 4, 3, null, 5, 4, 3, 4, null])),
    });

    const missing = await screen.findByTestId('satisfaction-missing');

    expect(missing.textContent).toContain('未入力の観点があります: 操作性、耐久性');
    // 一部の観点だけの入力が残っているとき（以前の入力。新しい入力は 9 観点が必須）: 修正か、新しい入力を促す
    expect(missing.textContent).toContain('以前の、一部の観点だけの入力が残っている');
    expect(missing.textContent).toContain(
      '以前の入力を修正して、または新しく、9観点すべてを入力してください',
    );
    expect(missing.textContent).not.toContain('期間内に、満足度の入力がありません');
    expect(within(missing).getByRole('link', { name: 'データ入力へ' }).getAttribute('href')).toBe(
      '/data-entry',
    );
    expect(screen.getByTestId('overall-score').textContent).toBe('—');
    expect(within(screen.getByTestId('overall')).getAllByText('不明').length).toBeGreaterThan(0);
    expect(screen.getByTestId('score-operability').textContent).toContain('未入力');
    expect(screen.getByTestId('radar').querySelectorAll('circle.radar-dot')).toHaveLength(7);
  });

  it('評価がまだなら、その旨を示す', async () => {
    renderPath('/satisfaction', {
      detail: () =>
        jsonResponse(
          satisfactionDetail([null, null, null, null, null, null, null, null, null], {
            isEvaluated: false,
            selected: null,
            long: null,
          }),
        ),
    });

    const overall = await screen.findByTestId('overall');

    expect(overall.textContent).toContain('まだ評価されていません');
    expect(screen.getByTestId('satisfaction-missing').textContent).toContain(
      '期間内に、満足度の入力がありません',
    );
  });

  it('期間内に、入力が 1 件もない（9観点すべてが未入力）なら、期間内に入力がない旨と、月に 1 回の入力の目安・期間を長くする案内を示し、9観点の一覧は示さない', async () => {
    renderPath('/satisfaction', {
      detail: () =>
        jsonResponse(satisfactionDetail([null, null, null, null, null, null, null, null, null])),
    });

    const missing = await screen.findByTestId('satisfaction-missing');

    expect(missing.textContent).toContain('期間内に、満足度の入力がありません');
    expect(missing.textContent).toContain('評価は「不明」です');
    expect(missing.textContent).toContain('月に 1 回を目安に、9観点すべてを入力してください');
    expect(missing.textContent).toContain('期間を長くすると');
    expect(missing.textContent).not.toContain('収穫精度');
    expect(missing.textContent).not.toContain('未入力の観点があります');
    expect(within(missing).getByRole('link', { name: 'データ入力へ' }).getAttribute('href')).toBe(
      '/data-entry',
    );
    expect(screen.getByTestId('score-harvestAccuracy').textContent).toContain('未入力');
  });

  it('期間を選んでいないときは、満足度の既定の期間（30 日）で取得し、期間の選択も 30 日を示す', async () => {
    const { calls } = renderPath('/satisfaction', {
      detail: () => jsonResponse(satisfactionDetail(FULL)),
    });
    await screen.findByTestId('overall');

    expect(screen.getByLabelText<HTMLSelectElement>('期間').value).toBe('30');
    expect(
      calls.find((call) => call.path === '/viewpoints/satisfaction')?.query.get('periodDays'),
    ).toBe('30');
  });

  it('期間を選ぶと（30 日以外も）、他の観点と同じ期間（直近 24 時間・7・30・60・90 日）から選べ、選んだ期間で取得する', async () => {
    const { calls } = renderPath('/satisfaction', {
      detail: () => jsonResponse(satisfactionDetail(FULL)),
    });
    await screen.findByTestId('overall');

    expect(
      [...screen.getByLabelText<HTMLSelectElement>('期間').options].map((option) => option.value),
    ).toEqual(['1', '7', '30', '60', '90']);
    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '7' } });

    await waitFor(() => {
      expect(window.location.search).toBe('?periodDays=7');
    });
    await waitFor(() => {
      const last = calls.filter((call) => call.path === '/viewpoints/satisfaction').at(-1);
      expect(last?.query.get('periodDays')).toBe('7');
    });
    expect(screen.getByLabelText<HTMLSelectElement>('期間').value).toBe('7');
  });

  it('URL に期間があれば（7 日など）、その期間で取得する', async () => {
    const { calls } = renderPath('/satisfaction?periodDays=7', {
      detail: () => jsonResponse(satisfactionDetail(FULL)),
    });
    await screen.findByTestId('overall');

    expect(screen.getByLabelText<HTMLSelectElement>('期間').value).toBe('7');
    expect(
      calls.find((call) => call.path === '/viewpoints/satisfaction')?.query.get('periodDays'),
    ).toBe('7');
  });

  it('期間を選ぶと、その期間で取得し直す。URL のクエリで保持する', async () => {
    const { calls } = renderPath('/satisfaction?periodDays=30', {
      detail: () => jsonResponse(satisfactionDetail(FULL)),
    });
    await screen.findByTestId('overall');

    expect(screen.getByLabelText<HTMLSelectElement>('期間').value).toBe('30');
    expect(screen.queryByRole('radio', { name: '短期' })).toBeNull();
    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '90' } });

    await waitFor(() => {
      expect(window.location.search).toBe('?periodDays=90');
    });
    await waitFor(() => {
      const last = calls.filter((call) => call.path === '/viewpoints/satisfaction').at(-1);
      expect(last?.query.get('periodDays')).toBe('90');
      expect(last?.query.get('horizon')).toBe('LONG');
    });
  });

  it('「対象の設備」を、満足度の詳細の中で選べる（ページの中にある）', async () => {
    renderPath('/satisfaction');
    const select = await screen.findByLabelText<HTMLSelectElement>('対象の設備');
    await waitFor(() => {
      expect(select.options).toHaveLength(3);
    });

    expect(select.value).toBe('HOUSE-01');
    expect(within(screen.getByRole('banner')).queryByLabelText('対象の設備')).toBeNull();
  });

  it('満足度を評価しない設備（ロボット）を選んだ場合は、その旨と、設備の選び直しを示す', async () => {
    renderPath('/satisfaction', {
      detail: () => errorResponse(404, 'NOT_FOUND', 'この設備では評価しない観点です'),
    });

    const message = await screen.findByTestId('not-applicable');

    expect(message.textContent).toContain('この設備では評価しない観点です');
    expect(message.textContent).toContain('設備を選び直してください');
  });

  it('その他のエラーは、エラーと再読み込みを示す。設備の階層のエラーも同様', async () => {
    const failed = renderPath('/satisfaction', {
      detail: () => errorResponse(500, 'INTERNAL_ERROR', '満足度を取得できません'),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('満足度を取得できません');
    failed.unmount();

    renderPath('/satisfaction', {
      equipment: () => errorResponse(500, 'INTERNAL_ERROR', '設備を取得できません'),
    });
    expect((await screen.findByRole('alert')).textContent).toContain('設備を取得できません');
  });

  it('読み込み中は、見出しのみを示す', () => {
    renderPath('/satisfaction');

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('満足度の詳細');
  });
});

describe('判断基準の表の、狭い幅のカード（SC-03）', () => {
  it('各セルが、同じ列の見出しを、カードの項目名（data-label）として持つ（指標の名前は、行の見出しで、題名になる）', async () => {
    renderPath('/viewpoints/environmentalAdaptability');
    await screen.findByTestId('criteria');

    expectCardLabels(within(screen.getByTestId('criteria')).getByRole('table'));
  });
});

describe('対応の結果を記録する導線（SC-02-10。UC-06）', () => {
  const RECORD = '対応の結果を記録する';

  it('ダッシュボードのカード・推奨アクションの帯には出ない（観点の詳細に残る）。どの状態のカードにも、データ入力へのリンクの「対応の結果を記録する」はない', async () => {
    renderPath('/', {
      dashboard: () =>
        jsonResponse(
          dashboard({
            viewpoints: [
              card(),
              card({ viewpointId: 'harvestSpeed', name: '収穫速度', status: 'CAUTION' }),
              card({ viewpointId: 'durability', name: '耐久性', status: 'ERROR' }),
              card({
                viewpointId: 'satisfaction',
                name: '満足度',
                status: 'UNKNOWN',
                evaluatedFrom: null,
                evaluatedTo: null,
              }),
            ],
          }),
        ),
    });
    await screen.findByRole('heading', { name: '安全性' });

    expect(screen.queryAllByRole('link', { name: RECORD })).toHaveLength(0);
    expect(screen.queryByText(RECORD)).toBeNull();
    // 異常・注意のカードからは、観点名のリンク（観点の詳細へ）で、記録の導線に入る
    expect(
      within(screen.getByTestId('period-harvestSpeed'))
        .getByRole('link', { name: '収穫速度' })
        .getAttribute('href'),
    ).toBe('/?viewpoint=harvestSpeed');
  });

  it('観点の詳細: 注意・異常のとき、診断結果に出る（評価した設備を指定する）。正常のとき出さない。不明のときは、既存の案内（データ入力へ）だけで、重複して出さない', async () => {
    const caution = renderPath('/viewpoints/environmentalAdaptability');
    const diagnosisSection = await screen.findByTestId('diagnosis');
    expect(within(diagnosisSection).getByRole('link', { name: RECORD }).getAttribute('href')).toBe(
      '/data-entry?equipmentId=HOUSE-01',
    );
    caution.unmount();

    const normal = renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(detail({ status: 'NORMAL', selected: diagnosis({ status: 'NORMAL' }) })),
    });
    await screen.findByTestId('diagnosis');
    expect(screen.queryByRole('link', { name: RECORD })).toBeNull();
    normal.unmount();

    renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(
          detail({
            status: 'UNKNOWN',
            isEvaluated: false,
            selected: null,
            short: null,
            long: null,
          }),
        ),
    });
    const unknown = await screen.findByTestId('diagnosis');
    expect(within(unknown).getByTestId('unknown-guide')).toBeDefined();
    expect(within(unknown).queryByRole('link', { name: RECORD })).toBeNull();
  });

  it('ドロワーの中の観点の詳細にも出る。ロボットを選んでいれば、そのロボットを指定する', async () => {
    renderPath('/?viewpoint=environmentalAdaptability', {
      detail: () => jsonResponse(detail({ equipmentId: toEquipmentId('ROBOT-01') })),
    });

    const dialog = await screen.findByRole('dialog');
    const link = await within(dialog).findByRole('link', { name: RECORD });

    expect(link.getAttribute('href')).toBe('/data-entry?equipmentId=ROBOT-01');
  });

  it('満足度の詳細: 総合満足度が注意・異常のとき出る。正常のとき出さない', async () => {
    const low = renderPath('/satisfaction', {
      detail: () => jsonResponse(satisfactionDetail([3, 3, 3, 3, 3, 3, 3, 3, 3])),
    });
    expect((await screen.findByRole('link', { name: RECORD })).getAttribute('href')).toBe(
      '/data-entry?equipmentId=HOUSE-01',
    );
    low.unmount();

    renderPath('/satisfaction', {
      detail: () => jsonResponse(satisfactionDetail([5, 5, 5, 5, 5, 5, 5, 5, 5])),
    });
    await screen.findByTestId('overall');
    expect(screen.queryByRole('link', { name: RECORD })).toBeNull();
  });
});

describe('満足度の表の観点名のリンク（SC-04-4。UC-21）', () => {
  const FULL = [5, 4, 3, 4, 5, 4, 3, 4, 5];

  it('表の観点名が、その観点の詳細（ダッシュボードのドロワー）へのリンクになる。レーダーの軸は、リンクにしない', async () => {
    renderPath('/satisfaction', { detail: () => jsonResponse(satisfactionDetail(FULL)) });
    const radar = await screen.findByTestId('radar');

    const row = within(radar).getByTestId('score-harvestAccuracy');
    expect(within(row).getByRole('link', { name: '収穫精度' }).getAttribute('href')).toBe(
      '/?viewpoint=harvestAccuracy',
    );
    expect(within(radar).getAllByRole('link')).toHaveLength(9);
    expect(radar.querySelector('svg.radar-chart a')).toBeNull();
  });

  it('選んだ期間を引き継ぐ。押すと、ダッシュボードに、その観点のドロワーが開く', async () => {
    renderPath('/satisfaction?periodDays=60', {
      detail: () => jsonResponse(satisfactionDetail(FULL)),
    });
    const radar = await screen.findByTestId('radar');
    const link = within(within(radar).getByTestId('score-safety')).getByRole('link', {
      name: '安全性',
    });
    expect(link.getAttribute('href')).toBe('/?viewpoint=safety&periodDays=60');

    fireEvent.click(link);

    expect(await screen.findByRole('dialog', { name: '安全性の詳細' })).toBeDefined();
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('?viewpoint=safety&periodDays=60');
  });
});

describe('観点の詳細: 「現在」の欄の見出しは、観点ごとの基準を示す（ADR-0028 の D-1）', () => {
  // 2026-10-09T03:05:00Z = 日本時間 12:05
  const OBSERVED_AT = '2026-10-09T03:05:00.000Z';

  function detailOfViewpoint(
    viewpointId: 'harvestSpeed' | 'environmentalAdaptability',
    name: string,
    basisObservedAt?: string | null,
  ) {
    const base = detail();
    return detail({
      viewpointId,
      name,
      short:
        base.short === null
          ? null
          : { ...base.short, ...(basisObservedAt === undefined ? {} : { basisObservedAt }) },
    });
  }

  it('収穫精度は、「現在」を持たない。「現在」の欄は「現在の評価はありません」。根拠の指標の表に、「現在」の列がない', async () => {
    renderPath('/viewpoints/harvestAccuracy', {
      detail: () =>
        jsonResponse(
          detail({
            viewpointId: 'harvestAccuracy',
            name: '収穫精度',
            hasShortHorizon: false,
            short: null,
            currentMetrics: null,
          }),
        ),
    });

    const current = await screen.findByTestId('diagnosis-current');

    expect(current.textContent).toContain('現在の評価はありません');
    expect(current.querySelector('h3')?.textContent).toBe('現在');
    expect(current.textContent).not.toContain('本日');
    const headers = within(screen.getByTestId('basis'))
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual(['指標', '期間の評価（直近7日）']);
  });

  it('収穫速度は「現在 ─ 最新の値（12:05 の記録）」（最新の値の計測日時を、日本時間で示す）。診断の欄・根拠の指標の列の両方', async () => {
    renderPath('/viewpoints/harvestSpeed', {
      detail: () => jsonResponse(detailOfViewpoint('harvestSpeed', '収穫速度', OBSERVED_AT)),
    });

    const current = await screen.findByTestId('diagnosis-current');

    expect(current.textContent).toContain('現在 ─ 最新の値（12:05 の記録）');
    expect(
      within(screen.getByTestId('basis'))
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toContain('現在 ─ 最新の値（12:05 の記録）');
  });

  it('環境適応性も「現在 ─ 最新の値（12:05 の記録）」。計測日時がなければ（null・以前の保存）、「現在 ─ 最新の値」だけ', async () => {
    const withTime = renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(detailOfViewpoint('environmentalAdaptability', '環境適応性', OBSERVED_AT)),
    });
    expect((await screen.findByTestId('diagnosis-current')).textContent).toContain(
      '現在 ─ 最新の値（12:05 の記録）',
    );
    withTime.unmount();

    const withNull = renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse(detailOfViewpoint('environmentalAdaptability', '環境適応性', null)),
    });
    const current = await screen.findByTestId('diagnosis-current');
    expect(current.textContent).toContain('現在 ─ 最新の値');
    expect(current.textContent).not.toContain('の記録');
    withNull.unmount();

    renderPath('/viewpoints/environmentalAdaptability');
    expect((await screen.findByTestId('diagnosis-current')).textContent).toContain(
      '現在 ─ 最新の値',
    );
  });

  it('収穫速度の「現在」の欄だけ、最新の累積値であることを、1 行で添える（累積の基準は、提供元に確認中）', async () => {
    const speed = renderPath('/viewpoints/harvestSpeed', {
      detail: () => jsonResponse(detailOfViewpoint('harvestSpeed', '収穫速度', OBSERVED_AT)),
    });
    const current = await screen.findByTestId('diagnosis-current');

    expect(within(current).getByTestId('current-cumulative-note').textContent).toBe(
      '最新の累積値です（累積の基準は、提供元に確認中）',
    );
    expect(screen.getByTestId('diagnosis-period').textContent).not.toContain('最新の累積値です');
    speed.unmount();

    renderPath('/viewpoints/environmentalAdaptability');
    await screen.findByTestId('diagnosis-current');
    expect(screen.queryByTestId('current-cumulative-note')).toBeNull();
  });

  it('「現在」を持たない観点の欄は、基準を付けない「現在」', async () => {
    renderPath('/viewpoints/durability', {
      detail: () =>
        jsonResponse(
          detail({
            viewpointId: 'durability',
            name: '耐久性',
            hasShortHorizon: false,
            short: null,
            currentMetrics: null,
          }),
        ),
    });

    const current = await screen.findByTestId('diagnosis-current');

    expect(current.querySelector('h3')?.textContent).toBe('現在');
  });
});

describe('観点の詳細: 古いデータで判定した「現在」の、注記とタグ「古いデータ」', () => {
  // 2026-10-09T03:05:00Z = 日本時間 12:05
  const OBSERVED_AT = '2026-10-09T03:05:00.000Z';

  function staleDetail(overrides: Parameters<typeof diagnosis>[0] = {}) {
    return detail({
      short: diagnosis({
        horizon: 'SHORT',
        periodDays: null,
        status: 'CAUTION',
        unknownReason: null,
        basisObservedAt: OBSERVED_AT,
        basisStale: true,
        ...overrides,
      }),
      // 値は、本日の最新の値。古いデータでも、指標の判定を示す
      currentMetrics: [
        { metricId: 'temperatureCelsius', value: 30, indicatorStatus: 'CAUTION', isPrimary: true },
        { metricId: 'humidityPercent', value: 58, indicatorStatus: 'NORMAL', isPrimary: true },
        { metricId: 'illuminanceLux', value: null, indicatorStatus: null, isPrimary: true },
        { metricId: 'co2Ppm', value: 880, indicatorStatus: null, isPrimary: false },
      ],
    });
  }

  it('古いデータで判定した「現在」: 見出しにタグ「古いデータ」（状態バッジの隣）、欄の注記に計測時刻と古いデータである旨を示す。根拠の指標の表の「現在」の列には、値と判定が出る', async () => {
    renderPath('/viewpoints/environmentalAdaptability', {
      detail: () => jsonResponse(staleDetail()),
    });

    const current = await screen.findByTestId('diagnosis-current');

    expect(within(current).getByTestId('current-stale-note').textContent).toBe(
      'この値は 12:05 の記録です（古いデータのため、設備の今の状態と違う可能性があります）',
    );
    const tag = within(current).getByTestId('diagnosis-current-stale-tag');
    expect(tag.textContent).toBe('古いデータ');
    expect(tag.classList.contains('tag')).toBe(true);
    const head = must(current.querySelector('.diagnosis-block-head'));
    expect(head.contains(tag)).toBe(true);
    expect(
      must(head.querySelector('.status-badge')).compareDocumentPosition(tag) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // 「期間の評価」の欄には、注記もタグもない
    expect(screen.queryByTestId('diagnosis-period')?.textContent).not.toContain('この値は');
    expect(screen.queryByTestId('diagnosis-period-stale-tag')).toBeNull();
    const cell = screen.getByTestId('metric-current-temperatureCelsius');
    expect(cell.textContent).toContain('30.0');
    expect(cell.textContent).not.toContain('判定なし');
  });

  it('古くない「現在」（false・以前の保存で項目がない）・値がない「不明」には、注記もタグも示さない', async () => {
    const fresh = renderPath('/viewpoints/environmentalAdaptability', {
      detail: () => jsonResponse(staleDetail({ basisStale: false })),
    });
    await screen.findByTestId('diagnosis-current');
    expect(screen.queryByTestId('current-stale-note')).toBeNull();
    expect(screen.queryByTestId('diagnosis-current-stale-tag')).toBeNull();
    fresh.unmount();

    const allNull = renderPath('/viewpoints/environmentalAdaptability', {
      detail: () =>
        jsonResponse({
          ...staleDetail({
            status: 'UNKNOWN',
            unknownReason: 'DATA_SHORTAGE',
            basisObservedAt: null,
            basisStale: false,
          }),
          currentMetrics: [
            { metricId: 'temperatureCelsius', value: null, indicatorStatus: null, isPrimary: true },
          ],
        }),
    });
    await screen.findByTestId('diagnosis-current');
    expect(screen.queryByTestId('current-stale-note')).toBeNull();
    expect(screen.queryByTestId('diagnosis-current-stale-tag')).toBeNull();
    allNull.unmount();

    renderPath('/viewpoints/environmentalAdaptability');
    await screen.findByTestId('diagnosis-current');
    expect(screen.queryByTestId('current-stale-note')).toBeNull();
    expect(screen.queryByTestId('diagnosis-current-stale-tag')).toBeNull();
  });
});

describe('観点の詳細: データ入力・取り込みへの案内は、データ不足のときだけ出す（ADR-0028 の D-1）', () => {
  const BELOW = '収穫速度: 現時点では評価できません。算出できない指標: 平均処理時間';

  function shortUnknown(unknownReason?: 'DATA_SHORTAGE' | 'BELOW_MIN_COUNT') {
    return diagnosis({
      horizon: 'SHORT',
      periodDays: null,
      status: 'UNKNOWN',
      ...(unknownReason === undefined ? {} : { unknownReason }),
    });
  }

  it('「現在」が件数不足（待てば解消する）の「不明」なら、案内は出さず、理由（診断メッセージ）を示す', async () => {
    renderPath('/viewpoints/harvestSpeed', {
      detail: () =>
        jsonResponse(
          detail({
            viewpointId: 'harvestSpeed',
            name: '収穫速度',
            status: 'NORMAL',
            short: { ...shortUnknown('BELOW_MIN_COUNT'), diagnosticMessage: BELOW },
            long: diagnosis({ status: 'NORMAL' }),
          }),
        ),
    });

    const current = await screen.findByTestId('diagnosis-current');

    expect(within(current).getByTestId('current-diagnostic-message').textContent).toContain(BELOW);
    expect(screen.queryByTestId('unknown-guide')).toBeNull();
  });

  it('データ不足の「不明」（理由がデータ不足・項目がない以前の保存）なら、案内を出す', async () => {
    const shortage = renderPath('/viewpoints/harvestSpeed', {
      detail: () => jsonResponse(detail({ short: shortUnknown('DATA_SHORTAGE') })),
    });
    expect(await screen.findByTestId('unknown-guide')).toBeDefined();
    shortage.unmount();

    renderPath('/viewpoints/harvestSpeed', {
      detail: () => jsonResponse(detail({ short: shortUnknown() })),
    });
    expect(await screen.findByTestId('unknown-guide')).toBeDefined();
  });

  it('「期間の評価」も件数不足の「不明」なら、案内は出さない。「期間の評価」がデータ不足なら、「現在」が件数不足でも、案内を出す', async () => {
    const belowBoth = renderPath('/viewpoints/harvestSpeed', {
      detail: () =>
        jsonResponse(
          detail({
            short: shortUnknown('BELOW_MIN_COUNT'),
            long: diagnosis({ status: 'UNKNOWN', unknownReason: 'BELOW_MIN_COUNT' }),
          }),
        ),
    });
    await screen.findByTestId('diagnosis');
    expect(screen.queryByTestId('unknown-guide')).toBeNull();
    belowBoth.unmount();

    renderPath('/viewpoints/harvestSpeed', {
      detail: () =>
        jsonResponse(
          detail({
            short: shortUnknown('BELOW_MIN_COUNT'),
            long: diagnosis({ status: 'UNKNOWN', unknownReason: 'DATA_SHORTAGE' }),
          }),
        ),
    });
    expect(await screen.findByTestId('unknown-guide')).toBeDefined();
  });
});

describe('ダッシュボード: 「現在」の見出し', () => {
  it('「現在」のカードの小見出しは、最新の値の記録時刻だけを示す。重点 2 観点以外（収穫精度を含む）は、「現在」のカードを作らない。「直近24時間」は出さない', async () => {
    renderPath('/', {
      dashboard: () =>
        jsonResponse(
          dashboard({
            viewpoints: [
              card({
                viewpointId: 'harvestAccuracy',
                name: '収穫精度',
                current: currentResult({ basisObservedAt: null }),
              }),
              card({
                viewpointId: 'harvestSpeed',
                name: '収穫速度',
                current: currentResult({ basisObservedAt: '2026-10-09T03:05:00.000Z' }),
              }),
              card({ current: currentResult() }),
            ],
          }),
        ),
    });

    await screen.findByTestId('current-harvestSpeed');

    const basis = (testId: string) => screen.getByTestId(`${testId}-basis`).textContent;
    expect(basis('current-harvestSpeed')).toBe('最新の値（12:05 の記録）');
    expect(screen.queryByTestId('current-harvestAccuracy')).toBeNull();
    expect(screen.queryByTestId('current-safety')).toBeNull();
    expect(document.body.textContent).not.toContain('直近24時間');
  });
});

describe('観点の詳細: 元データは、キーワード・値/カテゴリの順の並べ替えを指定している間、自動で更新せず、手動の「更新」で取り直す', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function tick(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  const observationCalls = (calls: readonly FakeRequest[]) =>
    calls.filter((call) => call.path === '/observations');

  async function renderSource() {
    const view = renderPath('/viewpoints/environmentalAdaptability');
    const source = await screen.findByTestId('source-data');
    await within(source).findByText('27.5℃');
    return { ...view, source };
  }

  it('既定（日時順・キーワードなし）は、これまでどおり、定期に取得する。「更新」のボタンは示さない', async () => {
    const { calls, source } = await renderSource();
    const initial = observationCalls(calls).length;

    await tick(POLLING_INTERVAL_MS * 2);

    await waitFor(() => {
      expect(observationCalls(calls).length).toBeGreaterThan(initial);
    });
    expect(within(source).queryByRole('button', { name: '更新' })).toBeNull();
    expect(within(source).queryByTestId('source-data-manual-refresh-note')).toBeNull();
  });

  it.each([
    ['キーワード', 'キーワード', '温度'],
    ['値の順の並べ替え', '並べ替え', 'value'],
    ['カテゴリの順の並べ替え', '並べ替え', 'category'],
  ])(
    '%s: 定期の取得も、タブへ戻ったときの取得もしない。「更新」を押すと、取り直す。自動で更新しない旨を示す',
    async (_name, label, value) => {
      const { calls, source } = await renderSource();

      fireEvent.change(within(source).getByLabelText(label, { selector: 'input, select' }), {
        target: { value },
      });
      await waitFor(() => {
        expect(within(source).getByRole('button', { name: '更新' })).toBeDefined();
      });
      await tick(0);
      const afterChange = observationCalls(calls).length;

      await tick(POLLING_INTERVAL_MS * 6);
      expect(observationCalls(calls)).toHaveLength(afterChange);

      fireEvent(document, new Event('visibilitychange'));
      await tick(0);
      expect(observationCalls(calls)).toHaveLength(afterChange);

      fireEvent.click(within(source).getByRole('button', { name: '更新' }));
      await waitFor(() => {
        expect(observationCalls(calls)).toHaveLength(afterChange + 1);
      });
      expect(within(source).getByTestId('source-data-manual-refresh-note').textContent).toContain(
        '自動では更新',
      );
    },
  );

  it('指定を外す（キーワードを空にする・日時順に戻す）と、手動の「更新」は消え、定期の取得に戻る', async () => {
    const { calls, source } = await renderSource();
    fireEvent.change(within(source).getByLabelText('キーワード'), { target: { value: '温度' } });
    await waitFor(() => {
      expect(within(source).getByRole('button', { name: '更新' })).toBeDefined();
    });

    fireEvent.change(within(source).getByLabelText('キーワード'), { target: { value: '  ' } });
    await waitFor(() => {
      expect(within(source).queryByRole('button', { name: '更新' })).toBeNull();
    });
    const afterClear = observationCalls(calls).length;
    await tick(POLLING_INTERVAL_MS * 2);

    await waitFor(() => {
      expect(observationCalls(calls).length).toBeGreaterThan(afterClear);
    });
  });

  it('並べ替えの向きだけを変えても、定期の取得のまま（日時順なら、読み取りは増えない）', async () => {
    const { calls, source } = await renderSource();

    fireEvent.change(within(source).getByLabelText('並べ替えの向き'), {
      target: { value: 'asc' },
    });
    await waitFor(() => {
      expect(observationCalls(calls).at(-1)?.query.get('direction')).toBe('asc');
    });
    const afterChange = observationCalls(calls).length;
    await tick(POLLING_INTERVAL_MS * 2);

    await waitFor(() => {
      expect(observationCalls(calls).length).toBeGreaterThan(afterChange);
    });
    expect(within(source).queryByRole('button', { name: '更新' })).toBeNull();
  });
});
