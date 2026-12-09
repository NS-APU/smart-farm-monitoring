/**
 * 計測データ（SC-09）のキーワード検索・値/カテゴリの順の並べ替えを指定している間は、自動で更新せず、手動の「更新」で取り直す
 * （読んだ後に絞るため、読み取りが多い。ADR-0007）の単体テスト。「問題あり」の絞り込みは、observations-problem-filter.test.tsx。
 */

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POLLING_INTERVAL_MS } from '../../../src/frontend/hooks/use-polling.ts';
import type { Measurement, Observation } from '../../../src/shared/schemas/observation.ts';
import { jsonResponse } from '../../support/frontend.ts';
import { callsOf, renderApp, type Routes } from '../../support/management-frontend.ts';

const PERIOD = 'from=2026-10-01&to=2026-10-09';

function observation(overrides: Partial<Observation> = {}): Observation {
  return {
    equipmentId: 'ROBOT-01' as Observation['equipmentId'],
    category: 'ENVIRONMENT',
    itemKey: 'temperatureCelsius',
    observedAt: '2026-10-09T02:00:00.000Z',
    value: 25.5,
    source: 'AUTO_IMPORT',
    quality: 'VALID',
    receivedAt: '2026-10-09T02:01:00.000Z',
    isDeleted: false,
    ...overrides,
  };
}

const MEASUREMENT: Measurement = {
  equipmentId: 'ROBOT-01' as Measurement['equipmentId'],
  observedAt: '2026-10-09T02:00:00.000Z',
  source: 'AUTO_IMPORT',
  receivedAt: '2026-10-09T02:01:00.000Z',
  items: [observation()],
};

const routes: Routes = {
  'GET /observations/measurements': () => jsonResponse({ items: [MEASUREMENT], nextCursor: null }),
  'GET /observations': () => jsonResponse({ items: [observation()], nextCursor: null }),
};

beforeEach(() => {
  window.history.pushState(null, '', '/');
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

describe('キーワード・値/カテゴリの順の並べ替えを指定している間は、自動で更新せず、手動の「更新」で取り直す', () => {
  it.each([
    ['キーワード', `q=温度&${PERIOD}`, '/observations/measurements', 'measurement-row'],
    ['値の順の並べ替え', `sort=value&${PERIOD}`, '/observations', 'observation-row'],
    ['カテゴリの順の並べ替え', `sort=category&${PERIOD}`, '/observations', 'observation-row'],
  ])(
    '%s: 定期の取得も、タブへ戻ったときの取得もしない。「更新」を押すと、取り直す。自動で更新しない旨を示す',
    async (_name, search, path, rowTestId) => {
      const { calls } = renderApp(`/observations?${search}`, routes);
      await screen.findAllByTestId(rowTestId);
      const count = () => callsOf(calls, 'GET', path).length;
      const initial = count();

      await tick(POLLING_INTERVAL_MS * 6);
      expect(count()).toBe(initial);

      fireEvent(document, new Event('visibilitychange'));
      await tick(0);
      expect(count()).toBe(initial);

      fireEvent.click(screen.getByRole('button', { name: '更新' }));
      await waitFor(() => {
        expect(count()).toBe(initial + 1);
      });
      expect(screen.getByTestId('observations-manual-refresh-note').textContent).toContain(
        '自動では更新',
      );
    },
  );

  it('空白だけのキーワードは、指定していない扱い（定期に取得し、「更新」のボタンも示さない）', async () => {
    const { calls } = renderApp(`/observations?q=%20%20`, routes);
    await screen.findAllByTestId('measurement-row');
    const count = () => callsOf(calls, 'GET', '/observations/measurements').length;
    const initial = count();

    await tick(POLLING_INTERVAL_MS * 2);

    await waitFor(() => {
      expect(count()).toBeGreaterThan(initial);
    });
    expect(screen.queryByRole('button', { name: '更新' })).toBeNull();
    expect(screen.queryByTestId('observations-manual-refresh-note')).toBeNull();
  });

  it('期間・カテゴリ・設備・取得元の絞り込みと、日時順の並べ替えの向きだけなら、これまでどおり、定期に取得する', async () => {
    const { calls } = renderApp(
      `/observations?category=ENVIRONMENT&source=AUTO_IMPORT&direction=asc&${PERIOD}`,
      routes,
    );
    await screen.findAllByTestId('measurement-row');
    const count = () => callsOf(calls, 'GET', '/observations/measurements').length;
    const initial = count();

    await tick(POLLING_INTERVAL_MS * 2);

    await waitFor(() => {
      expect(count()).toBeGreaterThan(initial);
    });
    expect(screen.queryByRole('button', { name: '更新' })).toBeNull();
  });

  it('指定したあとに外す（条件のクリア）と、手動の「更新」は消え、定期の取得に戻る', async () => {
    const { calls } = renderApp(`/observations?q=温度&${PERIOD}`, routes);
    await screen.findAllByTestId('measurement-row');
    const count = () => callsOf(calls, 'GET', '/observations/measurements').length;

    fireEvent.click(screen.getByRole('button', { name: '条件のクリア' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '更新' })).toBeNull();
    });
    const afterClear = count();
    await tick(POLLING_INTERVAL_MS * 2);

    await waitFor(() => {
      expect(count()).toBeGreaterThan(afterClear);
    });
  });
});
