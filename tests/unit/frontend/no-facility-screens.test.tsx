/**
 * 閲覧できるハウスがないとき（ハウスの割り当てのない一般ユーザー・設備が未登録の管理者）の、
 * 観点の詳細・満足度以外の画面の表示の単体テスト。どの画面も、「読み込み中」のまま止まらず、
 * エラーにならず、各画面の空の表示（または、ハウスがないことの案内）を示す。API はスタブ（tests/support）。
 */

import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import {
  FULL_LOGIN,
  READ_ONLY_LOGIN,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';
import type { LoginResponse } from '../../../src/shared/schemas/auth.ts';

const AS_OF = '2026-10-09T03:00:00.000Z';
const QUEUE = { PENDING: 0, SENT: 0, FAILED: 0, HELD: 0, EXPIRED: 0 };

const EMPTY_PAGE = () => jsonResponse({ items: [], nextCursor: null });

/** ハウスが 0 件で、各画面の一覧は 0 件を返す API。 */
const ROUTES: Routes = {
  'GET /equipment': () => jsonResponse({ facilities: [] }),
  'GET /notifications': () => jsonResponse({ items: [], nextCursor: null, asOf: AS_OF }),
  'GET /manual-entries': EMPTY_PAGE,
  'GET /audit-logs': EMPTY_PAGE,
  'GET /observations/measurements': EMPTY_PAGE,
  'GET /observations': EMPTY_PAGE,
  // 取り込み元は、設備の有無によらず返る（設備の一覧だけが空）
  'GET /ingestion/settings': () =>
    jsonResponse({
      sources: [
        {
          sourceId: 'robot',
          kind: 'ROBOT',
          profileId: 'robot-v1',
          formatProfile: { versionLabel: 'v0.1', status: 'PROVISIONAL' },
          lastStartedAt: null,
          lastSuccessAt: null,
          equipment: [],
          isRunning: false,
        },
      ],
    }),
  'GET /ingestion/logs': EMPTY_PAGE,
  'GET /ingestion/facility-logs': EMPTY_PAGE,
  'GET /federation/facility-logs': () =>
    jsonResponse({ items: [], nextCursor: null, queue: QUEUE }),
  'GET /federation/logs': () => jsonResponse({ items: [], nextCursor: null, queue: QUEUE }),
};

const SCREENS: readonly (readonly [string, string, LoginResponse, string])[] = [
  ['通知の一覧（管理者）', '/notifications', FULL_LOGIN, 'notifications-empty'],
  ['通知の一覧（一般ユーザー）', '/notifications', READ_ONLY_LOGIN, 'notifications-empty'],
  ['入力済みデータ（管理者）', '/data-entry/list', FULL_LOGIN, 'entries-empty'],
  ['入力済みデータ（一般ユーザー）', '/data-entry/list', READ_ONLY_LOGIN, 'entries-empty'],
  ['変更履歴（管理者）', '/data-entry/history', FULL_LOGIN, 'audit-empty'],
  ['計測データ（管理者）', '/observations', FULL_LOGIN, 'observations-empty'],
  ['計測データ（一般ユーザー）', '/observations', READ_ONLY_LOGIN, 'observations-empty'],
  ['設備管理（管理者）', '/settings/equipment', FULL_LOGIN, 'equipment-empty'],
  ['設備管理（一般ユーザー）', '/settings/equipment', READ_ONLY_LOGIN, 'equipment-empty'],
  ['取り込みのログ（管理者）', '/settings/ingestion/logs', FULL_LOGIN, 'ingestion-logs-empty'],
  [
    '取り込みのログ（一般ユーザー）',
    '/settings/ingestion/logs',
    READ_ONLY_LOGIN,
    'facility-ingestion-empty',
  ],
  [
    '農業情報基盤連携（管理者）',
    '/settings/ingestion/federation',
    FULL_LOGIN,
    'federation-logs-empty',
  ],
  [
    '農業情報基盤連携（一般ユーザー）',
    '/settings/ingestion/federation',
    READ_ONLY_LOGIN,
    'facility-federation-empty',
  ],
];

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

describe('閲覧できるハウスがないときの、各画面の表示', () => {
  it.each(SCREENS)(
    '%s: 「読み込み中」のまま止まらず、エラーにならず、空の表示を示す',
    async (_name, path, login, emptyTestId) => {
      renderApp(path, ROUTES, { login });

      expect(await screen.findByTestId(emptyTestId)).toBeDefined();
      expect(screen.queryByText('読み込み中…')).toBeNull();
      expect(screen.queryByText('再読み込み')).toBeNull();
    },
  );

  it('取り込み状況（管理者）: 「読み込み中」のまま止まらず、取り込み元の一覧を示す', async () => {
    renderApp('/settings/ingestion', ROUTES, { login: FULL_LOGIN });

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '取り込み状況' })).toBeDefined();
      expect(screen.queryByText('読み込み中…')).toBeNull();
    });
    expect(screen.queryByText('再読み込み')).toBeNull();
  });
});
