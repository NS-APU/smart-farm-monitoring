/** 期間（開始日・終了日）の前後関係の検証。開始日が終了日より後なら、案内を示し、一覧の API を呼ばない（各一覧の画面）。 */

import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import { callsOf, renderApp, type Routes } from '../../support/management-frontend.ts';

const MESSAGE = '開始日は、終了日以前にしてください。';
const REVERSED = 'from=2026-10-09&to=2026-10-01';
const SAME_DAY = 'from=2026-10-09&to=2026-10-09';

const emptyPage = () => jsonResponse({ items: [], nextCursor: null });

const PAGES: readonly (readonly [string, string, string, Routes])[] = [
  ['計測データ（日時順）', '/observations', '/observations/measurements', {}],
  ['計測データ（項目ごと）', '/observations?sort=value', '/observations', {}],
  ['入力済みデータ一覧', '/data-entry/list', '/manual-entries', {}],
  ['変更履歴', '/data-entry/history', '/audit-logs', {}],
  ['取り込みのログ', '/settings/ingestion/logs', '/ingestion/logs', {}],
];

function routesOf(listPath: string): Routes {
  return {
    [`GET ${listPath}`]: emptyPage,
    'GET /ingestion/settings': () => jsonResponse({ sources: [] }),
    'GET /federation/logs': () =>
      jsonResponse({
        items: [],
        nextCursor: null,
        queue: { PENDING: 0, SENT: 0, FAILED: 0, HELD: 0, EXPIRED: 0 },
      }),
  };
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

describe('期間の前後関係（開始日 ≦ 終了日）', () => {
  it.each(PAGES)(
    '%s: 開始日が終了日より後なら、案内を示し、一覧の API を呼ばない',
    async (_name, path, listPath) => {
      const separator = path.includes('?') ? '&' : '?';
      const { calls } = renderApp(`${path}${separator}${REVERSED}`, routesOf(listPath));

      const notice = await screen.findByTestId('period-order-notice');

      expect(notice.textContent).toBe(MESSAGE);
      expect(callsOf(calls, 'GET', listPath)).toHaveLength(0);
    },
  );

  it.each(PAGES)(
    '%s: 同じ日・片方だけの指定は、案内を出さず、一覧を取得する',
    async (_name, path, listPath) => {
      const separator = path.includes('?') ? '&' : '?';
      const { calls } = renderApp(`${path}${separator}${SAME_DAY}`, routesOf(listPath));

      await screen.findAllByRole('heading');

      expect(screen.queryByTestId('period-order-notice')).toBeNull();
      await waitFor(() => {
        expect(callsOf(calls, 'GET', listPath).length).toBeGreaterThan(0);
      });
    },
  );
});
