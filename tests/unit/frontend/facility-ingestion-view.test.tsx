import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import {
  READ_ONLY_LOGIN,
  callsOf,
  errorBody,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';

/**
 * 取り込み・連携のハウス別の記録（一般ユーザー向け。ADR-0013）。
 * 取り込みの参照権限（ingestion:read）がない利用者に、閲覧できるハウスの分だけを見せる。
 * 設定・接続先・認証情報・失敗の理由・全体の件数・連携キューの件数は、表示しない（取得もしない）。
 */

function ingestionEntry(overrides: Record<string, unknown> = {}) {
  return {
    logId: 'i-1',
    facilityId: 'HOUSE-01',
    sourceId: 'robot',
    occurredAt: '2026-10-09T02:00:00.000Z',
    result: 'SUCCESS',
    recordCount: 12,
    ...overrides,
  };
}

function federationEntry(overrides: Record<string, unknown> = {}) {
  return {
    logId: 'f-1',
    facilityId: 'HOUSE-01',
    occurredAt: '2026-10-09T02:00:00.000Z',
    result: 'SENT',
    itemCount: 4,
    ...overrides,
  };
}

function facilityRoutes(extra: Routes = {}): Routes {
  return {
    'GET /ingestion/facility-logs': () =>
      jsonResponse({
        items: [
          ingestionEntry(),
          ingestionEntry({ logId: 'i-2', result: 'FAILURE', recordCount: 0, sourceId: 'unknown' }),
        ],
        nextCursor: null,
      }),
    'GET /federation/facility-logs': () =>
      jsonResponse({
        items: [federationEntry(), federationEntry({ logId: 'f-2', result: 'HELD', itemCount: 1 })],
        nextCursor: null,
      }),
    ...extra,
  };
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

const LOGS_PATH = '/settings/ingestion/logs';
const FEDERATION_PATH = '/settings/ingestion/federation';

describe('取り込み・連携のハウス別の記録（一般ユーザー向け。取り込みのログ・農業情報基盤連携の画面）', () => {
  it('取り込みの参照権限がなければ、取り込みのログの画面に、ハウス別の取り込みの記録を表示する。ハウス名・取り込み元・結果・件数を示す', async () => {
    renderApp(LOGS_PATH, facilityRoutes(), { login: READ_ONLY_LOGIN });

    const rows = await screen.findAllByTestId('facility-ingestion-row');

    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('ハウス1');
    expect(rows[0]?.textContent).toContain('ロボットデータ');
    expect(rows[0]?.textContent).toContain('成功');
    expect(rows[0]?.textContent).toContain('12');
    expect(rows[0]?.getAttribute('data-result')).toBe('SUCCESS');
    // 取り込み元の名前が未定義でも、そのまま示す
    expect(rows[1]?.textContent).toContain('unknown');
    expect(rows[1]?.textContent).toContain('失敗');
    // 連携の記録は、農業情報基盤連携の画面
    expect(screen.queryByTestId('facility-federation-row')).toBeNull();
  });

  it('取り込みの参照権限がなければ、農業情報基盤連携の画面に、ハウス別の連携の記録を表示する', async () => {
    renderApp(FEDERATION_PATH, facilityRoutes(), { login: READ_ONLY_LOGIN });

    const federationRows = await screen.findAllByTestId('facility-federation-row');

    expect(federationRows).toHaveLength(2);
    expect(federationRows[0]?.textContent).toContain('ハウス1');
    expect(federationRows[0]?.textContent).toContain('送信済み');
    expect(federationRows[0]?.textContent).not.toContain('成功');
    expect(federationRows[1]?.textContent).toContain('保留');
    expect(screen.queryByTestId('facility-ingestion-row')).toBeNull();
  });

  it('ハウス別の記録の結果が、画面の知らない値でも、解析に失敗せず、「不明」と表示する（取り込み・連携とも）', async () => {
    const routes = facilityRoutes({
      'GET /ingestion/facility-logs': () =>
        jsonResponse({ items: [ingestionEntry({ result: 'NEW_RESULT' })], nextCursor: null }),
      'GET /federation/facility-logs': () =>
        jsonResponse({ items: [federationEntry({ result: 'NEW_RESULT' })], nextCursor: null }),
    });
    const logs = renderApp(LOGS_PATH, routes, { login: READ_ONLY_LOGIN });
    const [ingestionRow] = await screen.findAllByTestId('facility-ingestion-row');
    expect(ingestionRow?.getAttribute('data-result')).toBe('UNKNOWN');
    expect(ingestionRow?.textContent).toContain('不明');
    logs.unmount();

    window.history.pushState(null, '', '/');
    renderApp(FEDERATION_PATH, routes, { login: READ_ONLY_LOGIN });
    const [federationRow] = await screen.findAllByTestId('facility-federation-row');
    expect(federationRow?.textContent).toContain('不明');
  });

  it('失敗の行にも、設備のファイルのパス・設備の識別子・失敗の理由は、示さない（ハウス名・取り込み元・結果だけ）', async () => {
    renderApp(LOGS_PATH, facilityRoutes(), { login: READ_ONLY_LOGIN });

    const rows = await screen.findAllByTestId('facility-ingestion-row');

    const failure = rows[1];
    expect(failure?.getAttribute('data-result')).toBe('FAILURE');
    expect(failure?.textContent).toContain('ハウス1');
    expect(failure?.textContent).not.toContain('ファイルのパス');
    expect(failure?.textContent).not.toContain('削除済みの設備');
    expect(screen.queryByTestId('ingestion-log-path')).toBeNull();
  });

  it('管理用の取り込みの設定・ログ・連携のログ・認証情報・連携キューの件数は、取得も表示もしない', async () => {
    const { calls } = renderApp(LOGS_PATH, facilityRoutes(), {
      login: READ_ONLY_LOGIN,
    });

    await screen.findAllByTestId('facility-ingestion-row');

    expect(calls.filter((call) => call.path.startsWith('/ingestion/settings'))).toEqual([]);
    expect(callsOf(calls, 'GET', '/ingestion/logs')).toEqual([]);
    expect(callsOf(calls, 'GET', '/federation/logs')).toEqual([]);
    expect(screen.queryByTestId('source-robot')).toBeNull();
    expect(screen.queryByTestId('federation-queue')).toBeNull();
    expect(screen.queryByText('認証情報', { exact: false })).toBeNull();
  });

  it('記録がなければ、割り当てたハウスに記録がない旨を示す（取り込みのログ・農業情報基盤連携の、それぞれの画面）', async () => {
    const routes = facilityRoutes({
      'GET /ingestion/facility-logs': () => jsonResponse({ items: [], nextCursor: null }),
      'GET /federation/facility-logs': () => jsonResponse({ items: [], nextCursor: null }),
    });
    const logs = renderApp(LOGS_PATH, routes, { login: READ_ONLY_LOGIN });
    expect((await screen.findByTestId('facility-ingestion-empty')).textContent).toBe(
      '閲覧できるハウスの取り込みの記録はありません。',
    );
    logs.unmount();

    window.history.pushState(null, '', '/');
    renderApp(FEDERATION_PATH, routes, { login: READ_ONLY_LOGIN });
    expect((await screen.findByTestId('facility-federation-empty')).textContent).toBe(
      '閲覧できるハウスの連携の記録はありません。',
    );
  });

  it('続きがあれば、ページで次の記録を取得する', async () => {
    const { calls } = renderApp(
      LOGS_PATH,
      facilityRoutes({
        'GET /ingestion/facility-logs': (request) =>
          jsonResponse(
            request.query.get('cursor') === 'c-1'
              ? { items: [ingestionEntry({ logId: 'i-9', recordCount: 99 })], nextCursor: null }
              : { items: [ingestionEntry()], nextCursor: 'c-1' },
          ),
      }),
      { login: READ_ONLY_LOGIN },
    );
    await screen.findAllByTestId('facility-ingestion-row');

    const panel = screen.getByTestId('facility-ingestion');
    fireEvent.click(within(panel).getByRole('button', { name: '次へ' }));

    await waitFor(() => {
      expect(screen.getAllByTestId('facility-ingestion-row')[0]?.textContent).toContain('99');
    });
    expect(
      callsOf(calls, 'GET', '/ingestion/facility-logs').some(
        (call) => call.query.get('cursor') === 'c-1',
      ),
    ).toBe(true);
  });

  it('取得に失敗したら、エラーを示して、再試行できる', async () => {
    let failing = true;
    renderApp(
      LOGS_PATH,
      facilityRoutes({
        'GET /ingestion/facility-logs': () =>
          failing
            ? errorBody(500, 'INTERNAL_ERROR', 'サーバーで問題が発生しました')
            : jsonResponse({ items: [ingestionEntry()], nextCursor: null }),
      }),
      { login: READ_ONLY_LOGIN },
    );
    const panel = await screen.findByTestId('facility-ingestion');
    const retry = await within(panel).findByRole('button', { name: '再読み込み' });

    failing = false;
    fireEvent.click(retry);

    expect((await screen.findAllByTestId('facility-ingestion-row')).length).toBe(1);
  });

  it.each([
    ['取り込みのログ', LOGS_PATH, 'GET /ingestion/facility-logs', 'facility-ingestion'],
    ['農業情報基盤連携', FEDERATION_PATH, 'GET /federation/facility-logs', 'facility-federation'],
  ])(
    '%s（一般ユーザー向け）: 「最新の状況を読み込む」は、読み込み中を示して押せなくし、終わったら、読み込んだ時刻を示す',
    async (_name, path, route, testId) => {
      let hold = false;
      let finish: (response: Response) => void = () => undefined;
      const { calls } = renderApp(
        path,
        facilityRoutes({
          [route]: () =>
            hold
              ? new Promise<Response>((resolve) => {
                  finish = resolve;
                })
              : jsonResponse({ items: [], nextCursor: null }),
        }),
        { login: READ_ONLY_LOGIN },
      );
      await screen.findByTestId(testId);
      const apiPath = route.replace('GET ', '');
      await waitFor(() => {
        expect(callsOf(calls, 'GET', apiPath).length).toBeGreaterThan(0);
      });
      const before = callsOf(calls, 'GET', apiPath).length;

      hold = true;
      fireEvent.click(screen.getByTestId(`${testId}-reload`));
      const busy = await screen.findByRole('button', { name: '読み込み中…' });
      expect(busy.getAttribute('aria-busy')).toBe('true');
      expect(busy.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(busy);
      expect(callsOf(calls, 'GET', apiPath).length).toBe(before + 1);

      hold = false;
      finish(jsonResponse({ items: [], nextCursor: null }));
      const notice = await screen.findByTestId(`${testId}-reload-result`);
      expect(notice.getAttribute('role')).toBe('status');
      expect(notice.textContent).toMatch(
        /^最新の状況を読み込みました（時刻 \d{2}:\d{2}:\d{2}）。$/,
      );
    },
  );

  it('取り込み・連携のハウス別の記録の表も、データ行をスクロールする枠（ヘッダー固定）に入れる', async () => {
    const logs = renderApp(LOGS_PATH, facilityRoutes(), { login: READ_ONLY_LOGIN });
    const logRows = await screen.findAllByTestId('facility-ingestion-row');
    expect(logRows[0]?.closest('.list-table-scroll')).not.toBeNull();
    logs.unmount();

    renderApp(FEDERATION_PATH, facilityRoutes(), { login: READ_ONLY_LOGIN });
    const federationRows = await screen.findAllByTestId('facility-federation-row');
    expect(federationRows[0]?.closest('.list-table-scroll')).not.toBeNull();
  });
});
