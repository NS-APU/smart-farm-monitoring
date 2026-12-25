/**
 * 「人の介入」画面（SC-16。UC-26。FR-10.3〜10.6）の単体・結合テスト（API はスタブ）。
 * 集計の表示（丸め・「不明」・0 件）、内訳・推移、絞り込み（URL・API の条件）、一覧（修正・削除・変更履歴への入口・権限）、
 * 通知での絞り込み、自動では更新しないこと、判定（状態）を示さないこと。データはすべて合成データ。
 */

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  InterventionMetrics,
  InterventionSummaryResponse,
} from '../../../src/shared/schemas/intervention-api.ts';
import { toEquipmentId } from '../../../src/shared/schemas/common.ts';
import { POLLING_INTERVAL_MS } from '../../../src/frontend/hooks/use-polling.ts';
import { jsonResponse } from '../../support/frontend.ts';
import {
  READ_ONLY_LOGIN,
  at,
  callsOf,
  confirmDetailsOf,
  errorBody,
  intervention,
  loginWith,
  notification,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';

const ROBOT = toEquipmentId('ROBOT-01');

function metrics(overrides: Partial<InterventionMetrics> = {}): InterventionMetrics {
  return {
    count: 0,
    elapsedMinutes: { total: 0, average: null },
    workerHours: 0,
    workMinutes: { total: 0, average: null, targetCount: 0 },
    detectionToStart: { total: 0, average: null, targetCount: 0, excludedCount: 0 },
    ...overrides,
  };
}

/** 5 件・経過時間の合計 625 分（平均 125 分）。作業時間は待ち時間のある 3 件だけ。検知から着手は、通知つき 2 件のうち 1 件を除く。 */
const FILLED_TOTAL = metrics({
  count: 5,
  elapsedMinutes: { total: 625, average: 125 },
  workerHours: 21.4999,
  workMinutes: { total: 300, average: 100.4, targetCount: 3 },
  detectionToStart: { total: 59.6, average: 59.6, targetCount: 1, excludedCount: 1 },
});

function summaryOf(
  overrides: Partial<InterventionSummaryResponse> = {},
): InterventionSummaryResponse {
  return {
    period: { days: 30, bucket: 'DAY', from: '2026-09-09T15:00:00.000Z' },
    total: FILLED_TOTAL,
    byKind: [
      { kind: 'UNPLANNED', ...FILLED_TOTAL },
      { kind: 'PLANNED', ...metrics({ count: 1, elapsedMinutes: { total: 30, average: 30 } }) },
    ],
    byWorkType: [{ workType: 'ADJUSTMENT', ...FILLED_TOTAL }],
    byEquipment: [{ equipmentId: ROBOT, ...FILLED_TOTAL }],
    trend: [
      { startsAt: '2026-10-07T15:00:00.000Z', ...metrics({ count: 2, workerHours: 3 }) },
      {
        startsAt: '2026-10-08T15:00:00.000Z',
        ...metrics({ count: 3, elapsedMinutes: { total: 95, average: 31.7 }, workerHours: 4.25 }),
      },
    ],
    ...overrides,
  };
}

const EMPTY_SUMMARY = summaryOf({
  total: metrics(),
  byKind: [],
  byWorkType: [],
  byEquipment: [],
  trend: [{ startsAt: '2026-10-08T15:00:00.000Z', ...metrics() }],
});

/** 一覧と集計のスタブ（記録・修正・削除の結果を反映する）。 */
function interventionRoutes(
  initial: ReturnType<typeof intervention>[] = [intervention()],
  summary = summaryOf(),
) {
  const state = { items: [...initial], summary };
  const routes: Routes = {
    'GET /interventions/summary': () => jsonResponse(state.summary),
    'GET /interventions': () => jsonResponse({ items: state.items, nextCursor: null }),
    'POST /interventions': (request) => {
      const created = intervention({ interventionId: 'i-new', ...(request.body as object) });
      state.items = [created, ...state.items];
      return jsonResponse(created, 201);
    },
    'PUT /interventions/i-1': (request) => {
      const updated = intervention({ ...(request.body as object) });
      state.items = state.items.map((item) => (item.interventionId === 'i-1' ? updated : item));
      return jsonResponse(updated);
    },
    'DELETE /interventions/i-1': () => {
      const deleted = at(state.items, 0);
      state.items = state.items.filter((item) => item.interventionId !== 'i-1');
      return jsonResponse({ ...deleted, isDeleted: true });
    },
  };
  return { state, routes };
}

function metricText(testId: string): string {
  return screen.getByTestId(testId).textContent;
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('集計の表示（丸め・「不明」・値がないとき）', () => {
  it('回数・経過時間（合計・平均）・人時を示す。時間は分・時間の読みやすい単位、人時は小数 1 桁に、表示側で丸める', async () => {
    renderApp('/interventions', interventionRoutes().routes);

    await screen.findByTestId('intervention-metrics');

    expect(metricText('intervention-metric-count')).toContain('5 回');
    // 625 分 = 10 時間 25 分、平均 125 分 = 2 時間 5 分
    expect(metricText('intervention-metric-elapsed')).toContain('10 時間 25 分');
    expect(metricText('intervention-metric-elapsed')).toContain('2 時間 5 分');
    // 21.4999 人時は、小数 1 桁で 21.5
    expect(metricText('intervention-metric-worker-hours')).toContain('21.5 人時');
  });

  it('作業時間は、待ち時間が入力された記録だけの集計で、対象の件数と、「不明」（待ち時間が未入力）の件数を添える。平均 100.4 分は 1 時間 40 分に丸める', async () => {
    renderApp('/interventions', interventionRoutes().routes);

    await screen.findByTestId('intervention-metrics');

    const text = metricText('intervention-metric-work-time');
    expect(text).toContain('1 時間 40 分');
    expect(text).toContain('待ち時間が入力された 3 件が対象です。');
    expect(text).toContain('待ち時間が未入力の 2 件は「不明」として、含めていません。');
    // 作業時間の定義（経過時間 − 待ち時間）を添える
    expect(text).toContain('作業時間は、経過時間（終了日時 − 開始日時）− 待ち時間で求めます。');
  });

  it('検知から着手までの時間は、通知つきの記録だけで、対象の件数と、除いた件数を添える（平均 59.6 分は 1 時間に丸める）', async () => {
    renderApp('/interventions', interventionRoutes().routes);

    await screen.findByTestId('intervention-metrics');

    const text = metricText('intervention-metric-detection');
    expect(text).toContain('1 時間');
    expect(text).toContain('通知つきの 1 件が対象です。');
    expect(text).toContain('開始が通知の作成より前などの 1 件は、除いています。');
  });

  it('値がない（対象 0 件の平均が null）ときは「—」。待ち時間が未入力の件数の注記は、「不明」が 0 件なら出さない', async () => {
    const summary = summaryOf({
      total: metrics({
        count: 2,
        elapsedMinutes: { total: 90, average: 45 },
        workMinutes: { total: 90, average: 45, targetCount: 2 },
      }),
    });
    renderApp('/interventions', interventionRoutes([intervention()], summary).routes);

    await screen.findByTestId('intervention-metrics');

    expect(metricText('intervention-metric-work-time')).toContain(
      '待ち時間が入力された 2 件が対象です。',
    );
    expect(metricText('intervention-metric-work-time')).not.toContain('不明');
    const detection = metricText('intervention-metric-detection');
    expect(detection).toContain('—');
    expect(detection).toContain('通知つきの 0 件が対象です。');
  });
});

describe('内訳・推移（判定しない）', () => {
  it('種別・作業内容・設備ごとの内訳を表で示す（設備は名称。平均には、対象の件数を添える）', async () => {
    renderApp('/interventions', interventionRoutes().routes);

    const byEquipment = await screen.findByTestId('intervention-breakdown-equipment');
    const byKind = screen.getByTestId('intervention-breakdown-kind');
    const byWorkType = screen.getByTestId('intervention-breakdown-work-type');

    expect(within(byEquipment).getByText('収穫ロボット1')).toBeTruthy();
    expect(within(byEquipment).getByText('1 時間 40 分（3 件）')).toBeTruthy();
    expect(
      within(byKind)
        .getAllByTestId('intervention-breakdown-row')
        .map((row) => row.querySelector('th')?.textContent),
    ).toEqual(['計画外', '計画的']);
    expect(within(byWorkType).getByText('異常・注意への調整')).toBeTruthy();
    // 作業時間・検知の平均がない行は「—」
    expect(within(byKind).getAllByText('—').length).toBeGreaterThan(0);
  });

  it('推移は、回数・経過時間・人時の折れ線グラフを、すべて開いた状態で示す。数値の表は示さず、グラフの点を選ぶと値を読める', async () => {
    renderApp('/interventions', interventionRoutes().routes);

    const trend = await screen.findByTestId('intervention-trend');

    for (const id of ['count', 'elapsed', 'workerHours']) {
      expect(within(trend).getByTestId(`intervention-trend-${id}`).hasAttribute('open')).toBe(true);
    }
    expect(trend.textContent).toContain('日ごと');
    expect(within(trend).queryByTestId('intervention-trend-table')).toBeNull();
    expect(within(trend).queryByRole('table')).toBeNull();
    // 最後の区間（2 区間目）の点を選ぶと、値を読める
    const lastValue = (id: string): string => {
      const points = within(within(trend).getByTestId(`intervention-trend-${id}`)).getAllByRole(
        'button',
      );
      expect(points).toHaveLength(2);
      fireEvent.click(at(points, 1));
      return within(within(trend).getByTestId(`intervention-trend-${id}`)).getByTestId(
        'chart-readout',
      ).textContent;
    };
    expect(lastValue('elapsed')).toContain('1 時間 35 分');
    expect(lastValue('workerHours')).toContain('4.3 人時');
  });

  it('グラフは、判定をしない: 判断基準の帯・基準線・状態の行を示さない（点を選ぶと、日時と値だけを示す）', async () => {
    renderApp('/interventions', interventionRoutes().routes);
    const chart = await screen.findByTestId('intervention-trend-count');

    expect(chart.querySelector('.chart-band')).toBeNull();
    expect(chart.querySelector('[data-testid="chart-average-line"]')).toBeNull();
    const points = within(chart).getAllByRole('button');
    expect(points.length).toBeGreaterThan(0);
    fireEvent.click(at(points, 1));

    const readout = within(chart).getByTestId('chart-readout');
    expect(readout.textContent).toContain('日時');
    expect(readout.textContent).toContain('値');
    expect(readout.textContent).not.toContain('状態');
    expect(readout.textContent).not.toContain('判定なし');
    expect(screen.queryByTestId('status-badge')).toBeNull();
  });

  it('期間を「直近 24 時間」にすると、1 時間ごとの推移になる（粒度は API の応答に従う）', async () => {
    const hourly = summaryOf({
      period: { days: 1, bucket: 'HOUR', from: '2026-10-08T04:00:00.000Z' },
      trend: [{ startsAt: '2026-10-08T04:00:00.000Z', ...metrics({ count: 1 }) }],
    });
    renderApp('/interventions?period=1', interventionRoutes([intervention()], hourly).routes);

    const trend = await screen.findByTestId('intervention-trend');

    expect(trend.textContent).toContain('1 時間ごと');
  });
});

describe('記録がないとき・読み込めないとき', () => {
  it('介入記録が 1 件もないときは、その旨と、記録の入口への案内を示す（集計は 0 件、推移は「記録はありません」）', async () => {
    renderApp('/interventions', interventionRoutes([], EMPTY_SUMMARY).routes);

    const empty = await screen.findByTestId('interventions-empty');

    expect(empty.textContent).toContain('直近30日の介入記録は、まだありません。');
    expect(empty.textContent).toContain('このページの「介入を記録」から記録します。');
    expect(within(empty).getByRole('link', { name: '通知一覧へ' }).getAttribute('href')).toBe(
      '/notifications',
    );
    expect(screen.getByRole('button', { name: '介入を記録' })).toBeTruthy();
    expect(metricText('intervention-metric-count')).toContain('0 回');
    expect(metricText('intervention-metric-elapsed')).toContain('—');
    expect(screen.getByTestId('intervention-trend-empty').textContent).toContain(
      'この期間に、介入の記録はありません。',
    );
  });

  it('記録の権限がない利用者には、記録の案内（「介入を記録」から記録します）を添えない', async () => {
    renderApp('/interventions', interventionRoutes([], EMPTY_SUMMARY).routes, {
      login: READ_ONLY_LOGIN,
    });

    const empty = await screen.findByTestId('interventions-empty');

    expect(empty.textContent).toContain('直近30日の介入記録は、まだありません。');
    expect(empty.textContent).not.toContain('記録します。');
  });

  it('条件に合う記録がないときは、「条件に合う介入記録はありません。」を示す', async () => {
    renderApp('/interventions?kind=PLANNED', interventionRoutes([], EMPTY_SUMMARY).routes);

    const empty = await screen.findByTestId('interventions-empty');

    expect(empty.textContent).toBe('条件に合う介入記録はありません。');
  });

  it('集計を読み込めなかったときは、エラーと「再読み込み」を示し、押すと読み直す', async () => {
    let fail = true;
    const { routes } = interventionRoutes();
    const { calls } = renderApp('/interventions', {
      ...routes,
      'GET /interventions/summary': () =>
        fail
          ? errorBody(500, 'INTERNAL', '集計を読み込めませんでした。')
          : jsonResponse(summaryOf()),
    });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('集計を読み込めませんでした。');

    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: '再読み込み' }));

    await screen.findByTestId('intervention-metrics');
    expect(callsOf(calls, 'GET', '/interventions/summary')).toHaveLength(2);
  });
});

describe('絞り込み（URL と API の条件）', () => {
  it('集計は、期間（既定 30 日）・設備・種別・作業内容・通知の有無で絞り込み、一覧には、期間の開始日時（開始日時の範囲）を渡す', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-09T03:00:00.000Z'));
    const { calls } = renderApp(
      '/interventions?equipmentId=ROBOT-01&kind=UNPLANNED&workType=ADJUSTMENT&hasNotification=true',
      interventionRoutes().routes,
    );
    await flush();

    const summaryQuery = at(callsOf(calls, 'GET', '/interventions/summary'), 0).query;
    expect(Object.fromEntries(summaryQuery)).toEqual({
      period: '30',
      equipmentId: 'ROBOT-01',
      kind: 'UNPLANNED',
      workType: 'ADJUSTMENT',
      hasNotification: 'true',
    });
    const listQuery = at(callsOf(calls, 'GET', '/interventions'), 0).query;
    // 日本時間の今日（10/09）の 0 時の、29 日前
    expect(Object.fromEntries(listQuery)).toEqual({
      equipmentId: 'ROBOT-01',
      kind: 'UNPLANNED',
      workType: 'ADJUSTMENT',
      hasNotification: 'true',
      from: '2026-09-09T15:00:00.000Z',
      limit: '20',
    });
  });

  it('期間を切り替えると、URL（period）と、集計・一覧の条件に反映する。直近 24 時間は、現在の時の 23 時間前から', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-09T03:20:00.000Z'));
    const { calls } = renderApp('/interventions', interventionRoutes().routes);
    await flush();

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '1' } });
    await flush();

    expect(window.location.search).toBe('?period=1');
    expect(at(callsOf(calls, 'GET', '/interventions/summary'), 1).query.get('period')).toBe('1');
    expect(at(callsOf(calls, 'GET', '/interventions'), 1).query.get('from')).toBe(
      '2026-10-08T04:00:00.000Z',
    );
    // 既定の 30 日に戻すと、URL から外す
    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '30' } });
    await flush();
    expect(window.location.search).toBe('');
  });

  it('種別を選ぶと、作業内容の選択肢が種別に合うものになり、合わなくなった作業内容の条件は外れる。条件のクリアで、初期値に戻る', async () => {
    renderApp('/interventions?workType=INSPECTION', interventionRoutes().routes);
    await screen.findByTestId('intervention-metrics');
    const workType = screen.getByLabelText<HTMLSelectElement>('作業内容');
    expect(workType.value).toBe('INSPECTION');

    fireEvent.change(screen.getByLabelText('種別'), { target: { value: 'UNPLANNED' } });

    await waitFor(() => {
      expect(window.location.search).toBe('?kind=UNPLANNED');
    });
    expect(
      within(screen.getByLabelText('作業内容'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['すべて', '故障の復旧', '異常・注意への調整', '誤動作の確認・リセット', 'その他']);

    fireEvent.click(screen.getByRole('button', { name: '条件のクリア' }));

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
  });

  it('候補にない条件（未知の種別・通知の有無・期間）は、初期値として扱う', async () => {
    const { calls } = renderApp(
      '/interventions?kind=OTHER&hasNotification=maybe&period=45',
      interventionRoutes().routes,
    );

    await screen.findByTestId('intervention-metrics');

    expect(
      Object.fromEntries(at(callsOf(calls, 'GET', '/interventions/summary'), 0).query),
    ).toEqual({ period: '30' });
  });
});

describe('通知で絞り込んだ表示（通知の行の「人の介入で見る」から）', () => {
  it('通知に紐づくすべての介入を示す（期間・ページ送りの指定なし）。通知で絞り込んでいる旨と、解除を示し、集計は通知で絞り込まない', async () => {
    const { calls } = renderApp(
      '/interventions?notificationId=n-1',
      interventionRoutes([intervention({ notificationId: 'n-1' as never })]).routes,
    );

    await screen.findByTestId('intervention-row');

    const listQuery = at(callsOf(calls, 'GET', '/interventions'), 0).query;
    expect(Object.fromEntries(listQuery)).toEqual({ notificationId: 'n-1' });
    expect(at(callsOf(calls, 'GET', '/interventions/summary'), 0).query.has('notificationId')).toBe(
      false,
    );
    expect(screen.getByTestId('intervention-notification-chip')).toBeTruthy();
    expect(screen.getByTestId('intervention-notification-note').textContent).toContain(
      '集計は、通知では絞り込まず',
    );
    // ページ送りは出さない（通知に紐づく介入は、すべて返す）
    expect(screen.queryByRole('button', { name: '次へ' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '通知の絞り込みを解除する' }));

    await waitFor(() => {
      expect(screen.queryByTestId('intervention-notification-chip')).toBeNull();
    });
    expect(window.location.search).toBe('');
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/interventions').some((call) => call.query.has('from'))).toBe(
        true,
      );
    });
  });
});

describe('介入の一覧', () => {
  it('開始日時・設備・種別・作業内容・作業人数・経過時間・待ち時間・作業時間・関連する通知・メモを示す。待ち時間が未入力なら、待ち時間・作業時間は「不明」。記録者は示さない', async () => {
    const items = [
      intervention({
        interventionId: 'i-1',
        equipmentId: ROBOT,
        waitMinutes: 30,
        notificationId: 'n-1' as never,
        note: 'ケーブルを交換した',
      }),
      intervention({ interventionId: 'i-2', equipmentId: ROBOT }),
    ];
    renderApp('/interventions', interventionRoutes(items).routes);

    const rows = await screen.findAllByTestId('intervention-row');

    const first = at(rows, 0).textContent;
    expect(first).toContain('2026/10/09 10:00:00');
    expect(first).toContain('収穫ロボット1');
    expect(first).toContain('計画外');
    expect(first).toContain('異常・注意への調整');
    expect(first).toContain('2 人');
    // 経過 1 時間 30 分・待ち時間 30 分 → 作業時間 1 時間
    expect(first).toContain('1 時間 30 分');
    expect(first).toContain('30 分');
    expect(first).toContain('1 時間');
    expect(first).toContain('ケーブルを交換した');
    expect(
      within(at(rows, 0)).getByRole('link', { name: '通知一覧で見る' }).getAttribute('href'),
    ).toBe('/notifications');
    const second = at(rows, 1);
    expect(within(second).getAllByText('不明')).toHaveLength(2);
    expect(within(second).getByText('なし')).toBeTruthy();
    expect(screen.queryByText('recordedBy')).toBeNull();
    expect(screen.queryByText('worker-1')).toBeNull();
  });

  it('記録の権限があれば、「介入を記録」・修正・削除を出す。変更履歴を参照できる権限があれば、「履歴」を、対象を指定して開くリンクにする', async () => {
    renderApp('/interventions', interventionRoutes().routes);

    const row = await screen.findByTestId('intervention-row');

    expect(screen.getByRole('button', { name: '介入を記録' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: '修正' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: '削除' })).toBeTruthy();
    expect(within(row).getByRole('link', { name: '履歴' }).getAttribute('href')).toBe(
      '/data-entry/history?targetType=intervention&targetId=i-1',
    );
  });

  it('変更履歴の入口は、変更履歴を参照できる権限（管理者）がある利用者だけ。記録の権限だけなら、修正・削除は出すが、履歴は出さない', async () => {
    renderApp('/interventions', interventionRoutes().routes, {
      login: loginWith(['manual-entry:write']),
    });

    const row = await screen.findByTestId('intervention-row');

    expect(within(row).getByRole('button', { name: '修正' })).toBeTruthy();
    expect(within(row).queryByRole('link', { name: '履歴' })).toBeNull();
  });

  it('変更履歴を参照できる権限だけなら、「履歴」だけを出す（記録・修正・削除は出さない）', async () => {
    renderApp('/interventions', interventionRoutes().routes, {
      login: loginWith(['audit:read']),
    });

    const row = await screen.findByTestId('intervention-row');

    expect(within(row).getByRole('link', { name: '履歴' })).toBeTruthy();
    expect(within(row).queryByRole('button', { name: '修正' })).toBeNull();
    expect(screen.queryByRole('button', { name: '介入を記録' })).toBeNull();
  });

  it('権限のない利用者（閲覧者）にも、集計・一覧は見せる。記録・修正・削除・履歴の操作は、出さない（操作の列もない）', async () => {
    renderApp('/interventions', interventionRoutes().routes, { login: READ_ONLY_LOGIN });

    const row = await screen.findByTestId('intervention-row');

    expect(screen.getByTestId('intervention-metrics')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '介入を記録' })).toBeNull();
    expect(within(row).queryByRole('button')).toBeNull();
    expect(within(row).queryByRole('link', { name: '履歴' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: '操作' })).toBeNull();
  });
});

describe('記録・修正・削除（SC-17 のダイアログ・確認の再利用）', () => {
  it('「介入を記録」で記録すると、結果を示し、集計と一覧を読み直す', async () => {
    const { routes } = interventionRoutes();
    const { calls } = renderApp('/interventions', routes);
    await screen.findByTestId('intervention-row');

    fireEvent.click(screen.getByRole('button', { name: '介入を記録' }));
    const dialog = await screen.findByTestId('intervention-dialog');
    fireEvent.change(within(dialog).getByLabelText('設備', { exact: false }), {
      target: { value: 'ROBOT-01' },
    });
    fireEvent.change(within(dialog).getByLabelText('種別', { exact: false }), {
      target: { value: 'UNPLANNED' },
    });
    fireEvent.change(within(dialog).getByLabelText('開始日時', { exact: false }), {
      target: { value: '2026-10-09T10:00' },
    });
    fireEvent.change(within(dialog).getByLabelText('終了日時', { exact: false }), {
      target: { value: '2026-10-09T11:30' },
    });
    fireEvent.change(within(dialog).getByLabelText('作業内容', { exact: false }), {
      target: { value: 'ADJUSTMENT' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '記録する' }));

    await screen.findByTestId('interventions-notice');
    expect(screen.getByTestId('interventions-notice').textContent).toContain(
      '介入を記録しました。',
    );
    expect(callsOf(calls, 'POST', '/interventions')).toHaveLength(1);
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/interventions/summary')).toHaveLength(2);
      expect(callsOf(calls, 'GET', '/interventions')).toHaveLength(2);
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('intervention-row')).toHaveLength(2);
    });
  });

  it('修正すると、結果を示し、集計と一覧を読み直す（修正の本文に、作業人数の変更が入る）', async () => {
    const { calls } = renderApp('/interventions', interventionRoutes().routes);
    const row = await screen.findByTestId('intervention-row');

    fireEvent.click(within(row).getByRole('button', { name: '修正' }));
    const dialog = await screen.findByTestId('intervention-dialog');
    fireEvent.change(within(dialog).getByLabelText('作業人数', { exact: false }), {
      target: { value: '3' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByTestId('interventions-notice').textContent).toContain(
        '介入記録を修正しました。',
      );
    });
    expect(at(callsOf(calls, 'PUT', '/interventions/i-1'), 0).body).toMatchObject({
      workerCount: 3,
    });
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/interventions/summary')).toHaveLength(2);
    });
  });

  it('通知に紐づいていない記録の修正でも、「関連する通知」を選べる。同じ設備の通知を選んで保存すると、本文に通知が入り、設備は通知の設備に固定される', async () => {
    const target = notification({ notificationId: 'n-9' as never });
    const other = notification({ notificationId: 'n-8' as never, equipmentId: ROBOT });
    const { calls } = renderApp('/interventions', {
      ...interventionRoutes().routes,
      'GET /notifications': (request) =>
        jsonResponse({
          items: [target, other].filter(
            (item) => item.equipmentId === request.query.get('equipmentId'),
          ),
          nextCursor: null,
          asOf: '2026-10-09T03:00:00.000Z',
        }),
    });
    const row = await screen.findByTestId('intervention-row');

    fireEvent.click(within(row).getByRole('button', { name: '修正' }));
    const dialog = await screen.findByTestId('intervention-dialog');
    const select = within(dialog).getByLabelText('関連する通知', { exact: false });
    // 設備（記録の設備）の通知が、はじめから読み込まれる。いまは、紐づけなし
    await waitFor(() => {
      expect(within(select).getAllByRole('option')).toHaveLength(2);
    });
    expect((select as HTMLSelectElement).value).toBe('');
    expect(callsOf(calls, 'GET', '/notifications')[0]?.query.get('equipmentId')).toBe('HOUSE-01');
    fireEvent.change(select, { target: { value: 'n-9' } });

    expect(within(dialog).queryByRole('combobox', { name: /設備/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).toMatchObject({
        equipmentId: 'HOUSE-01',
        notificationId: 'n-9',
      });
    });
  });

  it('通知に紐づいていない記録の修正で、通知を選ばなければ、通知なしのまま保存できる', async () => {
    const { calls } = renderApp('/interventions', {
      ...interventionRoutes().routes,
      'GET /notifications': () =>
        jsonResponse({ items: [], nextCursor: null, asOf: '2026-10-09T03:00:00.000Z' }),
    });
    const row = await screen.findByTestId('intervention-row');

    fireEvent.click(within(row).getByRole('button', { name: '修正' }));
    const dialog = await screen.findByTestId('intervention-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/interventions/i-1')).toHaveLength(1);
    });
    expect(callsOf(calls, 'PUT', '/interventions/i-1')[0]?.body).not.toHaveProperty(
      'notificationId',
    );
  });

  it('削除は、確認（設備・開始日時・種別・作業内容）を求める。確認すると削除して、集計と一覧を読み直す', async () => {
    const { calls } = renderApp('/interventions', interventionRoutes().routes);
    const row = await screen.findByTestId('intervention-row');

    fireEvent.click(within(row).getByRole('button', { name: '削除' }));
    const confirm = await screen.findByTestId('confirm-dialog');

    expect(confirmDetailsOf(confirm)).toEqual({
      設備: 'ハウス1',
      開始日時: '2026/10/09 10:00:00',
      種別: '計画外',
      作業内容: '異常・注意への調整',
    });
    expect(callsOf(calls, 'DELETE', '/interventions/i-1')).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: '削除' }));

    await waitFor(() => {
      expect(screen.getByTestId('interventions-notice').textContent).toContain(
        '介入記録を削除しました。',
      );
    });
    expect(callsOf(calls, 'DELETE', '/interventions/i-1')).toHaveLength(1);
    await waitFor(() => {
      expect(screen.queryByTestId('intervention-row')).toBeNull();
    });
  });
});

describe('自動では更新しない', () => {
  it('一定時間が過ぎても、タブへ戻っても、再取得しない。「更新」を押したときだけ、集計と一覧を読み直す', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-09T03:00:00.000Z'));
    const { calls } = renderApp('/interventions', interventionRoutes().routes);
    await flush();
    expect(callsOf(calls, 'GET', '/interventions/summary')).toHaveLength(1);
    expect(callsOf(calls, 'GET', '/interventions')).toHaveLength(1);

    await flush(POLLING_INTERVAL_MS * 6);
    document.dispatchEvent(new Event('visibilitychange'));
    await flush(POLLING_INTERVAL_MS);

    expect(callsOf(calls, 'GET', '/interventions/summary')).toHaveLength(1);
    expect(callsOf(calls, 'GET', '/interventions')).toHaveLength(1);
    expect(screen.getByTestId('interventions-manual-refresh-note').textContent).toContain(
      '自動では更新しません。',
    );

    fireEvent.click(screen.getByTestId('interventions-refresh'));
    await flush();

    expect(callsOf(calls, 'GET', '/interventions/summary')).toHaveLength(2);
    expect(callsOf(calls, 'GET', '/interventions')).toHaveLength(2);
    expect(screen.getByTestId('interventions-reload-notice')).toBeTruthy();
  });
});

describe('画面の見出し', () => {
  it('見出し（h1）は「人の介入」。正常・注意・異常の判定はしない旨を示し、状態のバッジ・色を使わない', async () => {
    renderApp('/interventions', interventionRoutes().routes);

    await screen.findByTestId('intervention-metrics');

    expect(screen.getByRole('heading', { level: 1, name: '人の介入' })).toBeTruthy();
    expect(document.querySelector('[class*="status-"]')).toBeNull();
    expect(
      screen.getByText(
        '復旧・調整・点検などの作業の、回数・時間・内容を示します。正常・注意・異常の判定はしません。',
      ),
    ).toBeTruthy();
  });
});

describe('作業時間の合計（対象 0 件）', () => {
  it('待ち時間が入力された記録が 0 件のときは、作業時間の合計・平均とも「—」にする（0 分と示さない）', async () => {
    const summary = summaryOf({
      total: metrics({ count: 2, elapsedMinutes: { total: 90, average: 45 } }),
    });
    renderApp('/interventions', interventionRoutes([intervention()], summary).routes);

    await screen.findByTestId('intervention-metrics');

    const text = metricText('intervention-metric-work-time');
    expect(text).not.toContain('0 分');
    expect(text.match(/—/g)).toHaveLength(2);
  });
});

describe('ページ送りと、取得の順序', () => {
  /** カーソルで 2 ページに分かれた一覧のスタブ。 */
  function pagedRoutes() {
    const page1 = [intervention({ interventionId: 'i-1' })];
    const page2 = [intervention({ interventionId: 'i-2', workType: 'CLEANING', kind: 'PLANNED' })];
    const state = { page2Items: page2 };
    const routes: Routes = {
      'GET /interventions/summary': () => jsonResponse(summaryOf()),
      'GET /interventions': (request) =>
        request.query.get('cursor') === 'c2'
          ? jsonResponse({ items: state.page2Items, nextCursor: null })
          : jsonResponse({ items: page1, nextCursor: 'c2' }),
      'DELETE /interventions/i-2': () => {
        state.page2Items = [];
        return jsonResponse({ ...at(page2, 0), isDeleted: true });
      },
    };
    return { routes };
  }

  const rowCount = (): number => screen.queryAllByTestId('intervention-row').length;

  it('「次へ」で次のページ（カーソル）を取得し、「前へ」で戻る', async () => {
    const { calls } = renderApp('/interventions', pagedRoutes().routes);
    await screen.findByTestId('intervention-row');

    fireEvent.click(screen.getByRole('button', { name: '次へ' }));

    await waitFor(() => {
      expect(screen.getByTestId('intervention-row').textContent).toContain('清掃');
    });
    expect(callsOf(calls, 'GET', '/interventions').at(-1)?.query.get('cursor')).toBe('c2');

    fireEvent.click(screen.getByRole('button', { name: '前へ' }));

    await waitFor(() => {
      expect(screen.getByTestId('intervention-row').textContent).toContain('異常・注意への調整');
    });
  });

  it('2 ページ目で絞り込みの条件を変えると、先頭のページに戻る（カーソルを付けない）', async () => {
    const { calls } = renderApp('/interventions', pagedRoutes().routes);
    await screen.findByTestId('intervention-row');
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => {
      expect(screen.getByTestId('intervention-row').textContent).toContain('清掃');
    });

    fireEvent.change(screen.getByLabelText('種別'), { target: { value: 'PLANNED' } });

    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/interventions').at(-1);
      expect(last?.query.get('kind')).toBe('PLANNED');
      expect(last?.query.has('cursor')).toBe(false);
    });
  });

  it('2 ページ目の記録を削除して、最終ページが空になっても、先頭のページに戻って示す', async () => {
    const { calls } = renderApp('/interventions', pagedRoutes().routes);
    await screen.findByTestId('intervention-row');
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    await waitFor(() => {
      expect(screen.getByTestId('intervention-row').textContent).toContain('清掃');
    });

    fireEvent.click(
      within(screen.getByTestId('intervention-row')).getByRole('button', { name: '削除' }),
    );
    const confirm = await screen.findByTestId('confirm-dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: '削除' }));

    await waitFor(() => {
      expect(screen.getByTestId('intervention-row').textContent).toContain('異常・注意への調整');
    });
    expect(rowCount()).toBe(1);
    expect(callsOf(calls, 'GET', '/interventions').at(-1)?.query.has('cursor')).toBe(false);
  });

  it('古い要求の応答が、新しい要求の応答を上書きしない（期間を続けて変え、先の応答が後から届く）', async () => {
    let releaseFirst: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const { routes } = interventionRoutes([intervention({ interventionId: 'i-1' })]);
    renderApp('/interventions', {
      ...routes,
      'GET /interventions/summary': async (request) => {
        if (request.query.get('period') === '30') {
          return jsonResponse(summaryOf());
        }
        if (request.query.get('period') === '7') {
          await slow;
          return jsonResponse(summaryOf({ total: metrics({ count: 77 }) }));
        }
        return jsonResponse(summaryOf({ total: metrics({ count: 1 }) }));
      },
    });
    await screen.findByTestId('intervention-metrics');

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '1' } });
    await waitFor(() => {
      expect(metricText('intervention-metric-count')).toContain('1 回');
    });
    await act(async () => {
      releaseFirst();
      await Promise.resolve();
    });

    expect(metricText('intervention-metric-count')).toContain('1 回');
    expect(metricText('intervention-metric-count')).not.toContain('77');
  });
});
