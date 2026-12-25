/**
 * 通知・手動入力・設定・管理系の画面（SC-05〜SC-15）の単体テストの補助: API のスタブ（ルートごとのハンドラ）、
 * 応答のデータ（合成データ）、画面の描画。データはすべて合成データ（実データは使わない）。
 */

import { render } from '@testing-library/react';
import { createElement } from 'react';
import type { LoginResponse } from '../../src/shared/schemas/auth.ts';
import { toEquipmentId, toUserId } from '../../src/shared/schemas/common.ts';
import type { InterventionView } from '../../src/shared/schemas/intervention-api.ts';
import type { ManualEntryListItem } from '../../src/shared/schemas/manual-entry.ts';
import type { NotificationItem } from '../../src/shared/schemas/notification.ts';
import { PERMISSIONS } from '../../src/shared/constants/permissions.ts';
import { App } from '../../src/frontend/app.tsx';
import type { PushBrowser } from '../../src/frontend/push/browser-push.ts';
import {
  createFakeFetch,
  createMemorySession,
  equipmentTree,
  jsonResponse,
  WORKER_LOGIN,
  type FakeHandler,
  type FakeRequest,
} from './frontend.ts';
import { STATUS_CODES_RESPONSE } from './viewpoint-fixtures.ts';

export type RouteHandler = (request: FakeRequest) => Response | Promise<Response> | undefined;
/** `METHOD /path` → ハンドラ。 */
export type Routes = Readonly<Record<string, RouteHandler>>;

/** 全権限を持つ利用者（農作業者）。 */
export const FULL_LOGIN: LoginResponse = {
  ...WORKER_LOGIN,
  user: { ...WORKER_LOGIN.user, permissions: [...PERMISSIONS] },
};

/** 権限のない利用者（閲覧者）。 */
export const READ_ONLY_LOGIN: LoginResponse = {
  ...FULL_LOGIN,
  user: { ...FULL_LOGIN.user, userName: '閲覧者B', role: 'viewer', permissions: [] },
};

/** 一部の権限だけを持つ利用者。 */
export function loginWith(permissions: LoginResponse['user']['permissions']): LoginResponse {
  return { ...FULL_LOGIN, user: { ...FULL_LOGIN.user, permissions } };
}

/** 共通のルート（設備の階層・未読の件数・ステータスコード）に、テストごとのルートを重ねる。 */
export function withBaseRoutes(routes: Routes = {}): FakeHandler {
  const base: Routes = {
    'GET /equipment': () => jsonResponse(equipmentTree()),
    // 削除中の設備（SC-10。D-28）。テストごとに上書きしなければ、0 件
    'GET /equipment/deletions': () => jsonResponse({ items: [] }),
    'GET /notifications/unread-count': () => jsonResponse({ unreadCount: 0 }),
    // 通知に紐づく介入（SC-05）。テストごとに上書きしなければ、0 件
    'GET /interventions': () => jsonResponse({ items: [], nextCursor: null }),
    'GET /status-codes': () => jsonResponse(STATUS_CODES_RESPONSE),
    // 未登録のコード値（SC-12-5）。テストごとに上書きしなければ、0 件
    'GET /status-codes/unregistered': () => jsonResponse({ items: [] }),
    // 連携先の設定（SC-11）。テストごとに上書きしなければ、モックの環境・未設定
    'GET /federation/settings': () =>
      jsonResponse({
        mode: 'mock',
        settings: {
          tenant: 'smart_farm_monitoring',
          contextUrl: 'https://example.test/context.jsonld',
          enabled: false,
        },
        endpoint: { configured: false },
      }),
  };
  return (request) => {
    const key = `${request.method} ${request.path}`;
    return (routes[key] ?? base[key])?.(request);
  };
}

export interface RenderOptions {
  readonly login?: LoginResponse;
  readonly pushBrowser?: PushBrowser;
}

/** 指定したパスで、アプリを描画する。 */
export function renderApp(path: string, routes: Routes = {}, options: RenderOptions = {}) {
  window.history.pushState(null, '', path);
  const session = createMemorySession(options.login ?? FULL_LOGIN);
  const fake = createFakeFetch(withBaseRoutes(routes));
  const view = render(
    createElement(App, {
      session,
      fetchFn: fake.fetchFn,
      ...(options.pushBrowser === undefined ? {} : { pushBrowser: options.pushBrowser }),
    }),
  );
  return { ...fake, ...view };
}

/** 呼び出しの記録から、指定のメソッド・パスの呼び出しだけを返す。 */
export function callsOf(
  calls: readonly FakeRequest[],
  method: string,
  path: string,
): readonly FakeRequest[] {
  return calls.filter((call) => call.method === method && call.path === path);
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export function notification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    notificationId: 'n-1' as NotificationItem['notificationId'],
    kind: 'STATUS_CHANGE',
    viewpointId: 'environmentalAdaptability',
    equipmentId: toEquipmentId('HOUSE-01'),
    status: 'ERROR',
    message: '【異常】環境適応性（ハウス1）: 環境適応性: 異常。原因: 温度 40.0℃（異常）。',
    createdAt: '2026-10-09T02:00:00.000Z',
    readState: 'UNREAD',
    memoCount: 0,
    ...overrides,
  };
}

export function intervention(overrides: Partial<InterventionView> = {}): InterventionView {
  return {
    interventionId: 'i-1',
    equipmentId: toEquipmentId('HOUSE-01'),
    startedAt: '2026-10-09T01:00:00.000Z',
    endedAt: '2026-10-09T02:30:00.000Z',
    kind: 'UNPLANNED',
    workType: 'ADJUSTMENT',
    workerCount: 2,
    createdAt: '2026-10-09T02:35:00.000Z',
    updatedAt: '2026-10-09T02:35:00.000Z',
    isDeleted: false,
    ...overrides,
  };
}

export function manualEntry(overrides: Partial<ManualEntryListItem> = {}): ManualEntryListItem {
  return {
    entryId: 'e-1',
    equipmentId: toEquipmentId('ROBOT-01'),
    category: 'FAILURE',
    observedAt: '2026-10-09T02:00:00.000Z',
    items: { failureCount: 2, recoveryMinutes: 90 },
    note: 'ケーブルを交換した',
    enteredBy: toUserId('worker-1'),
    createdAt: '2026-10-09T02:05:00.000Z',
    updatedAt: '2026-10-09T02:05:00.000Z',
    isDeleted: false,
    ...overrides,
  };
}

export function errorBody(
  status: number,
  code: string,
  message: string,
  fields: { name: string; message: string }[] = [],
): Response {
  return jsonResponse(
    { error: { code, message, ...(fields.length > 0 ? { fields } : {}) } },
    status,
  );
}

/** DOM の要素を取り出す。なければ、前提が崩れているため、テストを失敗させる。 */
export function requireElement<Target extends Element>(element: Target | null): Target {
  if (element === null) {
    throw new Error('テストの前提: 要素がある');
  }
  return element;
}

/** 配列の指定の位置の要素を返す。なければ、テストの前提が崩れているため、エラーにする。 */
export function at<Item>(items: readonly Item[], index: number): Item {
  const item = items[index];
  if (item === undefined) {
    throw new Error(`テストの前提: ${String(index)} 番目の要素がある`);
  }
  return item;
}

/** 確認のダイアログの「対象の項目」（ラベル → 値）を読む。対象の項目がなければ、空。 */
export function confirmDetailsOf(dialog: HTMLElement): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Array.from(dialog.querySelectorAll('.dialog-details > div')).map((row) => [
      row.querySelector('dt')?.textContent ?? '',
      row.querySelector('dd')?.textContent ?? '',
    ]),
  );
}

/** 確認のダイアログの「影響の説明」（注記）を、並びのまま読む。なければ、空。 */
export function confirmNotesOf(dialog: HTMLElement): readonly string[] {
  return Array.from(dialog.querySelectorAll('.dialog-notes > li')).map((item) => item.textContent);
}
