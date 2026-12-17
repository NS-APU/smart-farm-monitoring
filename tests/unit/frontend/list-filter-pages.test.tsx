/**
 * 一覧の共通部品の、各画面への適用（SC-05・SC-07・SC-08・SC-09・SC-11）の単体テスト。
 * 条件のクリアは、URL・API の条件を初期値に戻す。適用中の条件の数と、ページ送りの表示範囲を示す。
 * 部品そのものは、list-filter-parts.test.tsx。
 */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import {
  callsOf,
  manualEntry,
  notification,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 画面の幅を、PC 画面（`(min-width: 901px)` に一致する）にする。jsdom には matchMedia がなく、何もしなければ狭い幅の扱い。 */
function stubWideViewport(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(min-width: 901px)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** 列ヘッダー（data-sort-key）の並べ替えのボタン。 */
function sortButton(sortKey: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    `th[data-sort-key="${sortKey}"] .sort-button`,
  );
  if (button === null) {
    throw new Error(`列ヘッダーのボタンがない: ${sortKey}`);
  }
  return button;
}

function ariaSortOf(sortKey: string): string | null | undefined {
  return document.querySelector(`th[data-sort-key="${sortKey}"]`)?.getAttribute('aria-sort');
}

function sortKeys(): (string | null)[] {
  return Array.from(document.querySelectorAll('th[data-sort-key]')).map((th) =>
    th.getAttribute('data-sort-key'),
  );
}

const entryRoute = (items = [manualEntry()], nextCursor: string | null = null): Routes => ({
  'GET /manual-entries': () => jsonResponse({ items, nextCursor }),
});

describe('入力済みデータ一覧（SC-07）への適用', () => {
  it('設備の絞り込みの選択肢は、ハウスの下にロボット・センサーを字下げし、種別を付ける（SC-07-8）', async () => {
    renderApp('/data-entry/list', entryRoute());
    await screen.findAllByTestId('entry-row');

    const panel = screen.getByRole('region', { name: '検索' });
    const options = within(within(panel).getByLabelText('設備')).getAllByRole('option');

    expect(options.map((option) => option.textContent)).toEqual([
      'すべて',
      'ハウス1',
      '　収穫ロボット1（ロボット）',
      '　環境センサー1（センサー）',
    ]);
  });

  it('キーワードが一致する項目（設備名・カテゴリ・入力者・備考・入力項目の名称と値）を、説明文に示す', async () => {
    renderApp('/data-entry/list', entryRoute());
    await screen.findAllByTestId('entry-row');

    expect(screen.getByTestId('entries-keyword-note').textContent).toBe(
      'キーワードは、設備名・カテゴリ・入力者・備考・入力項目の名称と値から探します。',
    );
  });

  it('適用中の条件の数を示し（絞り込み・並べ替えの、初期値でないもの）、条件のクリアで、すべて初期値に戻る（URL・API の条件）', async () => {
    const { calls } = renderApp(
      '/data-entry/list?q=abc&category=FAILURE&equipmentId=ROBOT-01&sort=category&direction=asc',
      entryRoute(),
    );
    await screen.findAllByTestId('entry-row');

    expect(screen.getByTestId('filter-active-count').textContent).toBe('適用中の条件 5 件');

    fireEvent.click(screen.getByRole('button', { name: '条件のクリア' }));

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/manual-entries').at(-1)?.query;
      expect(last?.get('q')).toBeNull();
      expect(last?.get('category')).toBeNull();
      expect(last?.get('equipmentId')).toBeNull();
      expect(last?.get('sort')).toBe('observedAt');
      expect(last?.get('direction')).toBe('desc');
    });
    expect(screen.queryByTestId('filter-active-count')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('キーワード').value).toBe('');
  });

  it('並べ替えを既定の値に選び直しても、適用中の条件には数えない（URL にクエリが残っても、初期値と同じ）', async () => {
    renderApp('/data-entry/list?sort=observedAt&direction=desc', entryRoute());
    await screen.findAllByTestId('entry-row');

    expect(screen.queryByTestId('filter-active-count')).toBeNull();
  });

  it('ページの表示範囲を示す（1 ページ目: 1〜2 件目。次のページ: 21〜22 件目）', async () => {
    renderApp('/data-entry/list', {
      'GET /manual-entries': (request) =>
        request.query.get('cursor') === 'c-2'
          ? jsonResponse({
              items: [manualEntry({ entryId: 'e-8' }), manualEntry({ entryId: 'e-9' })],
              nextCursor: null,
            })
          : jsonResponse({
              items: [manualEntry(), manualEntry({ entryId: 'e-2' })],
              nextCursor: 'c-2',
            }),
    });
    await screen.findAllByTestId('entry-row');
    expect(screen.getByTestId('pager-range').textContent).toBe('1〜2 件目');

    fireEvent.click(screen.getByRole('button', { name: '次へ' }));

    await waitFor(() => {
      expect(screen.getByTestId('pager-range').textContent).toBe('21〜22 件目');
    });
  });
});

const AUDIT_ENTRY = {
  auditId: 'a-1',
  occurredAt: '2026-10-09T02:00:00.000Z',
  operation: 'UPDATE',
  targetType: 'manual-entry',
  targetId: 'e-1',
  actor: 'worker-1',
  before: { items: { failureCount: 1 } },
  after: { items: { failureCount: 2 } },
};

describe('変更履歴（SC-08）への適用', () => {
  it('適用中の条件の数を示し、条件のクリアで、すべて初期値に戻る', async () => {
    const { calls } = renderApp(
      '/data-entry/history?operation=UPDATE&targetType=manual-entry&actor=worker-1&from=2026-10-01&direction=asc',
      { 'GET /audit-logs': () => jsonResponse({ items: [AUDIT_ENTRY], nextCursor: null }) },
    );
    await screen.findAllByTestId('audit-row');

    expect(screen.getByTestId('filter-active-count').textContent).toBe('適用中の条件 5 件');

    fireEvent.click(screen.getByRole('button', { name: '条件のクリア' }));

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/audit-logs').at(-1)?.query;
      expect(last?.get('operation')).toBeNull();
      expect(last?.get('targetType')).toBeNull();
      expect(last?.get('actor')).toBeNull();
      expect(last?.get('from')).toBeNull();
      expect(last?.get('direction')).toBe('desc');
    });
  });

  it('ページの表示範囲を示す', async () => {
    renderApp('/data-entry/history', {
      'GET /audit-logs': () => jsonResponse({ items: [AUDIT_ENTRY], nextCursor: 'c-2' }),
    });
    await screen.findAllByTestId('audit-row');

    expect(screen.getByTestId('pager-range').textContent).toBe('1〜1 件目');
  });
});

const OBSERVATION = {
  equipmentId: 'ROBOT-01',
  category: 'ENVIRONMENT',
  itemKey: 'temperatureCelsius',
  observedAt: '2026-10-09T02:00:00.000Z',
  value: 25.5,
  source: 'AUTO_IMPORT',
  quality: 'VALID',
  receivedAt: '2026-10-09T02:01:00.000Z',
  isDeleted: false,
};

describe('計測データ（SC-09）への適用', () => {
  const routes: Routes = {
    'GET /observations': () => jsonResponse({ items: [OBSERVATION], nextCursor: 'c-2' }),
    'GET /observations/measurements': () => jsonResponse({ items: [], nextCursor: null }),
  };

  it('適用中の条件の数を示し、条件のクリアで、すべて初期値（日時順）に戻る', async () => {
    const { calls } = renderApp(
      '/observations?category=ENVIRONMENT&source=MANUAL&equipmentId=ROBOT-01&sort=value&direction=asc&from=2026-10-01&to=2026-10-09',
      routes,
    );
    await screen.findAllByTestId('observation-row');

    expect(screen.getByTestId('filter-active-count').textContent).toBe('適用中の条件 7 件');

    fireEvent.click(screen.getByRole('button', { name: '条件のクリア' }));

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/observations/measurements').length).toBeGreaterThan(0);
    });
    const last = callsOf(calls, 'GET', '/observations/measurements').at(-1)?.query;
    expect(last?.get('category')).toBeNull();
    expect(last?.get('source')).toBeNull();
    expect(last?.get('equipmentId')).toBeNull();
    expect(last?.get('from')).toBeNull();
    expect(last?.get('direction')).toBe('desc');
  });

  it('ページの表示範囲を示す', async () => {
    renderApp('/observations?sort=value&from=2026-10-01&to=2026-10-09', routes);
    await screen.findAllByTestId('observation-row');

    expect(screen.getByTestId('pager-range').textContent).toBe('1〜1 件目');
  });
});

describe('通知一覧（SC-05）への適用', () => {
  it('適用中の条件の数を示し、条件のクリアで、種別・既読状態が初期値に戻る', async () => {
    const { calls } = renderApp('/notifications?kind=STATUS_CHANGE&readState=UNREAD', {
      'GET /notifications': () =>
        jsonResponse({
          items: [notification()],
          nextCursor: 'c-2',
          asOf: '2026-10-09T03:00:00.000Z',
        }),
    });
    await screen.findAllByTestId('notification-row');

    // 既読状態の初期値は「未読」。初期値と違う条件（種別）だけを数える
    expect(screen.getByTestId('filter-active-count').textContent).toBe('適用中の条件 1 件');
    expect(screen.getByTestId('pager-range').textContent).toBe('1〜1 件目');

    fireEvent.click(screen.getByRole('button', { name: '条件のクリア' }));

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/notifications').at(-1)?.query;
      expect(last?.get('kind')).toBeNull();
      expect(last?.get('readState')).toBe('UNREAD');
    });
  });

  it('既読にする操作（絞り込みの範囲・すべて）は、絞り込みの枠の中のまま（条件のクリアと並ぶ）', async () => {
    renderApp('/notifications', {
      'GET /notifications': () =>
        jsonResponse({
          items: [notification()],
          nextCursor: null,
          asOf: '2026-10-09T03:00:00.000Z',
        }),
    });
    await screen.findAllByTestId('notification-row');

    const panel = screen.getByRole('region', { name: '絞り込み' });
    expect(within(panel).getByRole('button', { name: 'すべての通知を既読にする' })).toBeDefined();
    expect(within(panel).getByRole('button', { name: '条件のクリア' })).toBeDefined();
  });
});

const INGESTION_SETTINGS = {
  sources: [
    {
      sourceId: 'robot',
      kind: 'ROBOT',
      profileId: 'robot-v1',
      formatProfile: { versionLabel: 'v0.1', status: 'PROVISIONAL' },
      lastStartedAt: null,
      lastSuccessAt: null,
      equipment: [
        {
          equipmentId: 'ROBOT-1',
          name: '収穫ロボット1',
          autoIngestEnabled: true,
          lastStartedAt: null,
          lastResult: null,
          lastSuccessAt: null,
          lastDataAt: null,
        },
      ],
      isRunning: false,
    },
  ],
};

const INGESTION_LOG = {
  logId: 'l-1',
  sourceId: 'robot',
  equipmentId: 'ROBOT-1',
  startedAt: '2026-10-09T02:00:00.000Z',
  finishedAt: '2026-10-09T02:00:05.000Z',
  result: 'SUCCESS',
  filesProcessed: 2,
  recordCount: 10,
  rejectedCount: 1,
  attempts: 1,
};

describe('取り込み・連携のログ（SC-11）への適用', () => {
  const routes: Routes = {
    'GET /ingestion/settings': () => jsonResponse(INGESTION_SETTINGS),
    'GET /ingestion/logs': () => jsonResponse({ items: [INGESTION_LOG], nextCursor: 'c-2' }),
    'GET /federation/logs': () =>
      jsonResponse({
        items: [],
        nextCursor: null,
        queue: { PENDING: 0, SENT: 0, FAILED: 0, HELD: 0, EXPIRED: 0 },
      }),
  };

  it('適用中の条件の数を示し、条件のクリアで、ログの条件（設備・結果・期間）だけが初期値に戻る（ほかのクエリは残す）', async () => {
    const { calls } = renderApp(
      '/settings/ingestion/logs?equipment=ROBOT-1&result=FAILURE&from=2026-10-01&to=2026-10-09&keep=1',
      routes,
    );
    const section = await screen.findByTestId('ingestion-logs');
    await within(section).findAllByTestId('ingestion-log-row');

    expect(within(section).getByTestId('filter-active-count').textContent).toBe(
      '適用中の条件 4 件',
    );

    fireEvent.click(within(section).getByRole('button', { name: '条件のクリア' }));

    await waitFor(() => {
      expect(window.location.search).toBe('?keep=1');
    });
    await waitFor(() => {
      const last = callsOf(calls, 'GET', '/ingestion/logs').at(-1)?.query;
      expect(last?.get('equipmentId')).toBeNull();
      expect(last?.get('result')).toBeNull();
      expect(last?.get('from')).toBeNull();
      expect(last?.get('to')).toBeNull();
    });
  });

  it('ログの設備の絞り込みは、取り込み元ごとの設備の名称のまま。ページの表示範囲を示す', async () => {
    renderApp('/settings/ingestion/logs', routes);
    const section = await screen.findByTestId('ingestion-logs');
    await within(section).findAllByTestId('ingestion-log-row');

    expect(within(section).getByTestId('pager-range').textContent).toBe('1〜1 件目');
    expect(within(section).queryByTestId('filter-active-count')).toBeNull();
  });
});

describe('一覧の表の列ヘッダーでの並べ替え（PC 画面）', () => {
  const observationRoutes: Routes = {
    'GET /observations': () => jsonResponse({ items: [OBSERVATION], nextCursor: null }),
    'GET /observations/measurements': () =>
      jsonResponse({
        items: [
          {
            equipmentId: 'ROBOT-01',
            observedAt: '2026-10-09T02:00:00.000Z',
            source: 'AUTO_IMPORT',
            receivedAt: '2026-10-09T02:01:00.000Z',
            items: [OBSERVATION],
          },
        ],
        nextCursor: null,
      }),
  };
  const historyRoutes: Routes = {
    'GET /audit-logs': () => jsonResponse({ items: [AUDIT_ENTRY], nextCursor: null }),
  };

  describe('入力済みデータ一覧', () => {
    it('PC 画面: 並べ替えの選択は出さず、計測日時・カテゴリ・入力者の列ヘッダーにだけボタンを出す', async () => {
      stubWideViewport();
      renderApp('/data-entry/list', entryRoute());
      await screen.findAllByTestId('entry-row');

      expect(screen.queryByLabelText('並べ替え')).toBeNull();
      expect(screen.queryByLabelText('並べ替えの向き')).toBeNull();
      expect(sortKeys()).toEqual(['observedAt', 'category', 'enteredBy']);
      expect(document.querySelectorAll('.entry-table .sort-button')).toHaveLength(3);
    });

    it('PC 画面: 既定は計測日時の降順（aria-sort・ボタンの名前）。ほかの列は none', async () => {
      stubWideViewport();
      renderApp('/data-entry/list', entryRoute());
      await screen.findAllByTestId('entry-row');

      expect(ariaSortOf('observedAt')).toBe('descending');
      expect(ariaSortOf('category')).toBe('none');
      expect(ariaSortOf('enteredBy')).toBe('none');
      expect(sortButton('observedAt').getAttribute('aria-label')).toBe(
        '計測日時で並べ替える（降順）',
      );
    });

    it('PC 画面: 別の列を押すと、その列の既定の向きで並べ替え（URL・API の sort・direction）、同じ列を押すと向きが逆になる', async () => {
      stubWideViewport();
      const { calls } = renderApp('/data-entry/list', entryRoute());
      await screen.findAllByTestId('entry-row');

      fireEvent.click(sortButton('category'));

      await waitFor(() => {
        const last = callsOf(calls, 'GET', '/manual-entries').at(-1)?.query;
        expect(last?.get('sort')).toBe('category');
        expect(last?.get('direction')).toBe('asc');
      });
      const params = new URLSearchParams(window.location.search);
      expect(params.get('sort')).toBe('category');
      expect(params.get('direction')).toBe('asc');
      await waitFor(() => {
        expect(ariaSortOf('category')).toBe('ascending');
      });
      expect(ariaSortOf('observedAt')).toBe('none');

      fireEvent.click(sortButton('category'));

      await waitFor(() => {
        const last = callsOf(calls, 'GET', '/manual-entries').at(-1)?.query;
        expect(last?.get('sort')).toBe('category');
        expect(last?.get('direction')).toBe('desc');
      });
      await waitFor(() => {
        expect(ariaSortOf('category')).toBe('descending');
      });
    });

    it('PC 画面: 入力者の列は昇順から。計測日時の列は降順から始まり、もう一度押すと昇順になる', async () => {
      stubWideViewport();
      const { calls } = renderApp('/data-entry/list', entryRoute());
      await screen.findAllByTestId('entry-row');

      fireEvent.click(sortButton('enteredBy'));
      await waitFor(() => {
        const last = callsOf(calls, 'GET', '/manual-entries').at(-1)?.query;
        expect(last?.get('sort')).toBe('enteredBy');
        expect(last?.get('direction')).toBe('asc');
      });

      fireEvent.click(sortButton('observedAt'));
      await waitFor(() => {
        const last = callsOf(calls, 'GET', '/manual-entries').at(-1)?.query;
        expect(last?.get('sort')).toBe('observedAt');
        expect(last?.get('direction')).toBe('desc');
      });
      fireEvent.click(sortButton('observedAt'));
      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/manual-entries').at(-1)?.query.get('direction')).toBe('asc');
      });
    });

    it('PC 画面: 表は、表の枠（list-table-scroll）の中にある', async () => {
      stubWideViewport();
      renderApp('/data-entry/list', entryRoute());
      await screen.findAllByTestId('entry-row');

      const frame = document.querySelector('.list-table-scroll');
      expect(frame?.classList.contains('table-scroll')).toBe(true);
      expect(frame?.querySelector('table.entry-table')).not.toBeNull();
    });

    it('狭い幅: 並べ替えの選択を出し、列ヘッダーにボタンを出さない（表の枠は同じ）', async () => {
      renderApp('/data-entry/list', entryRoute());
      await screen.findAllByTestId('entry-row');

      expect(screen.getByLabelText('並べ替え')).toBeTruthy();
      expect(screen.getByLabelText('並べ替えの向き')).toBeTruthy();
      expect(document.querySelectorAll('.sort-button')).toHaveLength(0);
      expect(sortKeys()).toEqual([]);
      expect(document.querySelector('.list-table-scroll table.entry-table')).not.toBeNull();
    });
  });

  describe('変更履歴', () => {
    it('PC 画面: 並べ替えの選択は出さず、日時の列だけにボタンを出す。向きは aria-sort で示す', async () => {
      stubWideViewport();
      renderApp('/data-entry/history', historyRoutes);
      await screen.findAllByTestId('audit-row');

      expect(screen.queryByLabelText('並べ替え')).toBeNull();
      expect(sortKeys()).toEqual(['occurredAt']);
      expect(document.querySelectorAll('.audit-table .sort-button')).toHaveLength(1);
      expect(ariaSortOf('occurredAt')).toBe('descending');
    });

    it('PC 画面: 日時の列を押すと、向きだけを切り替え（direction。sort は付けない）、API を取得し直す', async () => {
      stubWideViewport();
      const { calls } = renderApp('/data-entry/history', historyRoutes);
      await screen.findAllByTestId('audit-row');

      fireEvent.click(sortButton('occurredAt'));

      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/audit-logs').at(-1)?.query.get('direction')).toBe('asc');
      });
      const params = new URLSearchParams(window.location.search);
      expect(params.get('direction')).toBe('asc');
      expect(params.get('sort')).toBeNull();
      await waitFor(() => {
        expect(ariaSortOf('occurredAt')).toBe('ascending');
      });

      fireEvent.click(sortButton('occurredAt'));

      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/audit-logs').at(-1)?.query.get('direction')).toBe('desc');
      });
    });

    it('PC 画面: 表は、表の枠（list-table-scroll）の中にある', async () => {
      stubWideViewport();
      renderApp('/data-entry/history', historyRoutes);
      await screen.findAllByTestId('audit-row');

      expect(document.querySelector('.list-table-scroll table.audit-table')).not.toBeNull();
    });

    it('狭い幅: 並べ替えの選択を出し、列ヘッダーにボタンを出さない', async () => {
      renderApp('/data-entry/history', historyRoutes);
      await screen.findAllByTestId('audit-row');

      expect(screen.getByLabelText('並べ替え')).toBeTruthy();
      expect(document.querySelectorAll('.sort-button')).toHaveLength(0);
      expect(document.querySelector('.list-table-scroll table.audit-table')).not.toBeNull();
    });
  });

  describe('計測データ', () => {
    const PERIOD = 'from=2026-10-01&to=2026-10-09';

    it('PC 画面（計測単位）: 並べ替えの選択は出さず、日時・カテゴリの列にボタンを出す。日時が降順（aria-sort）', async () => {
      stubWideViewport();
      renderApp(`/observations?${PERIOD}`, observationRoutes);
      await screen.findAllByTestId('measurement-row');

      expect(screen.queryByLabelText('並べ替え')).toBeNull();
      expect(screen.queryByLabelText('並べ替えの向き')).toBeNull();
      expect(sortKeys()).toEqual(['observedAt', 'category']);
      expect(ariaSortOf('observedAt')).toBe('descending');
      expect(ariaSortOf('category')).toBe('none');
      expect(document.querySelector('.list-table-scroll table.measurement-table')).not.toBeNull();
    });

    it('PC 画面（計測単位）: カテゴリの列を押すと、項目ごとの一覧（sort=category・昇順）に切り替わり、API のクエリに反映される', async () => {
      stubWideViewport();
      const { calls } = renderApp(`/observations?${PERIOD}`, observationRoutes);
      await screen.findAllByTestId('measurement-row');

      fireEvent.click(sortButton('category'));

      await screen.findAllByTestId('observation-row');
      const last = callsOf(calls, 'GET', '/observations').at(-1)?.query;
      expect(last?.get('sort')).toBe('category');
      expect(last?.get('direction')).toBe('asc');
      expect(ariaSortOf('category')).toBe('ascending');
    });

    it('PC 画面（項目ごと）: 日時・カテゴリ・値の列にボタンを出す。値の列を押すと降順から、もう一度押すと昇順になる', async () => {
      stubWideViewport();
      const { calls } = renderApp(`/observations?sort=category&${PERIOD}`, observationRoutes);
      await screen.findAllByTestId('observation-row');

      expect(sortKeys()).toEqual(['observedAt', 'category', 'value']);
      expect(document.querySelector('th[data-sort-key="value"]')?.className).toBe('numeric');
      expect(document.querySelector('.list-table-scroll table.observation-table')).not.toBeNull();

      fireEvent.click(sortButton('value'));
      await waitFor(() => {
        const last = callsOf(calls, 'GET', '/observations').at(-1)?.query;
        expect(last?.get('sort')).toBe('value');
        expect(last?.get('direction')).toBe('desc');
      });
      await waitFor(() => {
        expect(ariaSortOf('value')).toBe('descending');
      });

      fireEvent.click(sortButton('value'));
      await waitFor(() => {
        expect(callsOf(calls, 'GET', '/observations').at(-1)?.query.get('direction')).toBe('asc');
      });
      await waitFor(() => {
        expect(ariaSortOf('value')).toBe('ascending');
      });
    });

    it('狭い幅: 並べ替えの選択を出し、列ヘッダーにボタンを出さない（計測単位・項目ごとのどちらも）', async () => {
      const first = renderApp(`/observations?${PERIOD}`, observationRoutes);
      await screen.findAllByTestId('measurement-row');
      expect(screen.getByLabelText('並べ替え')).toBeTruthy();
      expect(screen.getByLabelText('並べ替えの向き')).toBeTruthy();
      expect(document.querySelectorAll('.sort-button')).toHaveLength(0);
      first.unmount();

      renderApp(`/observations?sort=value&${PERIOD}`, observationRoutes);
      await screen.findAllByTestId('observation-row');
      expect(screen.getByLabelText('並べ替え')).toBeTruthy();
      expect(document.querySelectorAll('.sort-button')).toHaveLength(0);
      expect(document.querySelector('th.numeric')).not.toBeNull();
    });
  });

  describe('通知一覧', () => {
    const notificationRoutes: Routes = {
      'GET /notifications': () =>
        jsonResponse({
          items: [notification()],
          nextCursor: null,
          asOf: '2026-10-09T03:00:00.000Z',
        }),
    };

    it('PC 画面: 並べ替えのボタンは出さず、表は、表の枠（list-table-scroll）の中にある', async () => {
      stubWideViewport();
      renderApp('/notifications', notificationRoutes);
      await screen.findAllByTestId('notification-row');

      expect(document.querySelectorAll('.sort-button')).toHaveLength(0);
      expect(sortKeys()).toEqual([]);
      expect(document.querySelector('.list-table-scroll table.notification-table')).not.toBeNull();
    });

    it('狭い幅: 並べ替えのボタンはなく、表の枠は同じ', async () => {
      renderApp('/notifications', notificationRoutes);
      await screen.findAllByTestId('notification-row');

      expect(document.querySelectorAll('.sort-button')).toHaveLength(0);
      expect(document.querySelector('.list-table-scroll table.notification-table')).not.toBeNull();
    });
  });
});

describe('通知一覧（SC-05）の既読状態の既定', () => {
  it('既読状態を「すべて」にすると、条件の数に含め、条件のクリアで、初期値（未読）に戻る', async () => {
    const { calls } = renderApp('/notifications?readState=ALL', {
      'GET /notifications': () =>
        jsonResponse({
          items: [notification()],
          nextCursor: null,
          asOf: '2026-10-09T03:00:00.000Z',
        }),
    });
    await screen.findAllByTestId('notification-row');

    expect(screen.getByTestId('filter-active-count').textContent).toBe('適用中の条件 1 件');
    expect(callsOf(calls, 'GET', '/notifications')[0]?.query.get('readState')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '条件のクリア' }));

    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/notifications').at(-1)?.query.get('readState')).toBe('UNREAD');
    });
  });
});
