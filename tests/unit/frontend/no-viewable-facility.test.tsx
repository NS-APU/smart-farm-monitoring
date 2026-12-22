/**
 * 閲覧できるハウスがないとき（ハウスの割り当てのない一般ユーザー・設備が未登録の管理者）の、観点の詳細・満足度の案内の単体テスト。
 * 「読み込み中」のまま止まらず、ダッシュボードと同じ案内（設備の登録・割り当てなし）を示す。API はスタブ（tests/support）。
 */

import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../src/frontend/app.tsx';
import { AuthProvider } from '../../../src/frontend/auth/auth-context.tsx';
import { AppStateProvider } from '../../../src/frontend/components/app-state.tsx';
import { SatisfactionView } from '../../../src/frontend/pages/satisfaction-page.tsx';
import { ViewpointDetailView } from '../../../src/frontend/pages/viewpoint-detail-page.tsx';
import {
  VIEWER_LOGIN,
  WORKER_LOGIN,
  createFakeFetch,
  createMemorySession,
  dashboard,
  equipmentTree,
  jsonResponse,
  type FakeRequest,
} from '../../support/frontend.ts';
import type { LoginResponse } from '../../../src/shared/schemas/auth.ts';
import { withBaseRoutes } from '../../support/management-frontend.ts';

const NO_EQUIPMENT = '設備が登録されていません。設備を登録してください。';
const NO_VIEWABLE = '閲覧できるハウスが割り当てられていません。管理者に連絡してください。';

function handlerOf(facilitiesEmpty: boolean) {
  const base = withBaseRoutes({
    'GET /equipment': () => jsonResponse(facilitiesEmpty ? { facilities: [] } : equipmentTree()),
    'GET /dashboard': () => jsonResponse(dashboard()),
  });
  return (request: FakeRequest) => base(request);
}

function renderPage(path: string, login: LoginResponse, facilitiesEmpty = true) {
  window.history.pushState(null, '', path);
  const fake = createFakeFetch(handlerOf(facilitiesEmpty));
  render(<App session={createMemorySession(login)} fetchFn={fake.fetchFn} />);
  return fake;
}

function renderDrawerBody(
  body: 'detail' | 'satisfaction',
  login: LoginResponse,
  facilitiesEmpty = true,
) {
  const fake = createFakeFetch(handlerOf(facilitiesEmpty));
  render(
    <AuthProvider session={createMemorySession(login)} fetchFn={fake.fetchFn}>
      <AppStateProvider>
        {body === 'satisfaction' ? (
          <SatisfactionView variant="drawer" />
        ) : (
          <ViewpointDetailView viewpointId="safety" variant="drawer" />
        )}
      </AppStateProvider>
    </AuthProvider>,
  );
  return fake;
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

describe.each([
  ['観点の詳細（ページ）', '/viewpoints/safety'],
  ['満足度の詳細（ページ）', '/satisfaction'],
])('閲覧できるハウスがないとき: %s', (_name, path) => {
  it('管理者（全ハウスの閲覧）には、「読み込み中」でなく、設備の登録の案内と、設備管理への導線を示す', async () => {
    renderPage(path, WORKER_LOGIN);

    expect(await screen.findByText(NO_EQUIPMENT)).toBeDefined();
    expect(screen.queryByText('読み込み中…')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'ハウス・設備' }).at(-1)?.getAttribute('href')).toBe(
      '/settings/equipment',
    );
  });

  it('ハウスの割り当てのない一般ユーザーには、割り当てなしの案内を示す', async () => {
    renderPage(path, VIEWER_LOGIN);

    expect(await screen.findByText(NO_VIEWABLE)).toBeDefined();
    expect(screen.queryByText(NO_EQUIPMENT)).toBeNull();
    expect(screen.queryByText('読み込み中…')).toBeNull();
  });

  it('設備の一覧を読み込む間は、案内でなく「読み込み中」を示す', () => {
    renderPage(path, VIEWER_LOGIN);

    expect(screen.queryByText(NO_VIEWABLE)).toBeNull();
    expect(screen.queryByText(NO_EQUIPMENT)).toBeNull();
  });

  it('ハウスが 1 つ以上あれば、案内を示さない', async () => {
    renderPage(path, WORKER_LOGIN, false);

    await waitFor(() => {
      expect(screen.getAllByRole('combobox').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(NO_EQUIPMENT)).toBeNull();
    expect(screen.queryByText(NO_VIEWABLE)).toBeNull();
  });
});

describe.each([
  ['観点の詳細（ドロワー）', 'detail'],
  ['満足度の詳細（ドロワー）', 'satisfaction'],
] as const)('閲覧できるハウスがないとき: %s', (_name, body) => {
  it('管理者には、設備の登録の案内を示す', async () => {
    renderDrawerBody(body, WORKER_LOGIN);

    expect(await screen.findByText(NO_EQUIPMENT)).toBeDefined();
    expect(screen.queryByText('読み込み中…')).toBeNull();
  });

  it('ハウスの割り当てのない一般ユーザーには、割り当てなしの案内を示す', async () => {
    renderDrawerBody(body, VIEWER_LOGIN);

    expect(await screen.findByText(NO_VIEWABLE)).toBeDefined();
    expect(screen.queryByText('読み込み中…')).toBeNull();
  });
});
