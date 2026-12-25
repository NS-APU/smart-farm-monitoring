/**
 * 共通のレイアウト（サイドメニュー + 上部のバー）の単体テスト。
 * 狭い幅（900px 以下）では、メニューを、☰ で開閉する引き出しにする（ui-design-guidelines.md 8 章）。
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoginResponse } from '@smart-farm/shared/schemas/auth';
import { App } from '../../../src/frontend/app.tsx';
import {
  WORKER_LOGIN,
  createFakeFetch,
  createMemorySession,
  dashboard,
  equipmentTree,
  errorResponse,
  jsonResponse,
} from '../../support/frontend.ts';
import { withBaseRoutes } from '../../support/management-frontend.ts';

/** 画面の幅が、狭い（matches = true）・広い（false）ことにする。 */
function stubViewport(narrow: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** 管理者（変更履歴を参照できる権限を含む）。 */
const ADMIN_LOGIN: LoginResponse = {
  ...WORKER_LOGIN,
  user: { ...WORKER_LOGIN.user, permissions: [...WORKER_LOGIN.user.permissions, 'audit:read'] },
};

function renderApp(
  unread: number | (() => Response | Promise<Response>) = 0,
  login: LoginResponse = ADMIN_LOGIN,
) {
  const routes = withBaseRoutes({
    'GET /equipment': () => jsonResponse(equipmentTree()),
    'GET /dashboard': () => jsonResponse(dashboard()),
    'GET /notifications/unread-count':
      typeof unread === 'number' ? () => jsonResponse({ unreadCount: unread }) : unread,
    'GET /notifications': () =>
      jsonResponse({ items: [], nextCursor: null, asOf: '2026-10-09T01:00:00.000Z' }),
  });
  const { fetchFn } = createFakeFetch(routes);
  return render(<App session={createMemorySession(login)} fetchFn={fetchFn} />);
}

/** 要素が存在することを確かめて、その要素を返す（存在しなければ、テストを失敗させる）。 */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('テストの前提: 要素がある');
  }
  return value;
}

const FOCUSABLE = 'a[href], button:not([disabled]), summary, select:not([disabled])';

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.classList.remove('menu-open');
});

describe('共通のレイアウト', () => {
  it('メニューは、本文より前にあり、「通知」の項目と件数の印は、メニュー（nav）にない（通知は、ヘッダーから開く）', async () => {
    renderApp(3);
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });
    await screen.findByRole('heading', { name: '安全性' });

    // メニューの中のリンクは、8 つの項目だけ（「入力済みデータ一覧」「変更履歴」を含む。「ステータスコード」は、収穫速度の判断基準の編集の中へ移した。「通知の設定」は、ユーザーメニューへ移した）（名前は、文字のみ）。「通知」はない
    expect(within(menu).getAllByRole('link')).toHaveLength(11);
    expect(within(menu).queryByRole('link', { name: '通知' })).toBeNull();
    expect(menu.querySelector('.nav-badge')).toBeNull();
    const main = must(document.getElementById('main'));
    expect(menu.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ヘッダーの通知のアイコンに、未読の件数のバッジ（読み上げの対象外）を重ね、リンクの名前は、実際の件数を示す', async () => {
    renderApp(3);
    await screen.findByRole('heading', { name: '安全性' });

    const link = await screen.findByRole('link', { name: '未読の通知: 3件' });
    expect(link.getAttribute('href')).toBe('/notifications');
    const badge = within(link).getByTestId('unread-count');
    await waitFor(() => {
      expect(badge.textContent).toBe('3');
    });
    expect(badge.hasAttribute('hidden')).toBe(false);
    expect(badge.getAttribute('aria-hidden')).toBe('true');
  });

  it('未読が 0 件のときは、バッジを表示せず（ベルだけ）、リンクの名前は 0 件を示す', async () => {
    renderApp(0);
    await screen.findByRole('heading', { name: '安全性' });

    const link = await screen.findByRole('link', { name: '未読の通知: 0件' });
    const badge = within(link).getByTestId('unread-count');
    expect(badge.hasAttribute('hidden')).toBe(true);
    expect(badge.textContent).toBe('0');
  });

  it.each([
    [99, '99'],
    [100, '99+'],
    [105, '99+'],
  ])(
    '未読が %i 件のとき、バッジの表示は「%s」（リンクの名前は、実際の件数）',
    async (unread, shown) => {
      renderApp(unread);
      await screen.findByRole('heading', { name: '安全性' });

      const link = await screen.findByRole('link', { name: `未読の通知: ${String(unread)}件` });
      await waitFor(() => {
        expect(within(link).getByTestId('unread-count').textContent).toBe(shown);
      });
    },
  );

  it('未読の件数を読み込む前は、バッジを「—」にし、リンクの名前は、取得できないことを示す（0 件と区別する）', async () => {
    renderApp(() => new Promise<Response>(() => undefined));

    const link = await screen.findByRole('link', { name: '未読の通知: 取得できません' });
    const badge = within(link).getByTestId('unread-count');
    expect(badge.textContent).toBe('—');
    expect(badge.hasAttribute('hidden')).toBe(false);
    expect(badge.getAttribute('aria-hidden')).toBe('true');
  });

  it('未読の件数の取得に失敗したときは、バッジを「—」にし、リンクの名前は、取得できないことを示す（0 件と区別する）', async () => {
    renderApp(() => errorResponse(500, 'INTERNAL', '内部エラー'));

    const link = await screen.findByRole('link', { name: '未読の通知: 取得できません' });
    expect(within(link).getByTestId('unread-count').textContent).toBe('—');
    expect(screen.queryByRole('link', { name: '未読の通知: 0件' })).toBeNull();
  });

  it('取得に成功したあとの更新の失敗は、連続 2 回までは、直前の件数を保ち、3 回続いたら「取得できません」にする。成功すれば、件数に戻る', async () => {
    let healthy = true;
    let calls = 0;
    renderApp(() => {
      calls += 1;
      return healthy
        ? jsonResponse({ unreadCount: 2 })
        : errorResponse(500, 'INTERNAL', '内部エラー');
    });
    await screen.findByRole('link', { name: '未読の通知: 2件' });

    /** タブが表示に戻ったことにして、取得し直させ、その取得の完了を待つ。 */
    const refresh = async (): Promise<void> => {
      const before = calls;
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => {
        expect(calls).toBeGreaterThan(before);
      });
    };
    healthy = false;
    await refresh();
    await refresh();
    expect(screen.getByRole('link', { name: '未読の通知: 2件' })).toBeTruthy();
    await refresh();
    await screen.findByRole('link', { name: '未読の通知: 取得できません' });

    healthy = true;
    await refresh();
    await screen.findByRole('link', { name: '未読の通知: 2件' });
  });

  it('通知の画面にいる間は、ヘッダーの通知のリンクが、現在の画面を示す（メニューに「通知」がないため）', async () => {
    renderApp(2);
    const link = await screen.findByRole('link', { name: '未読の通知: 2件' });
    expect(link.getAttribute('aria-current')).toBeNull();

    fireEvent.click(link);

    await screen.findByRole('heading', { name: '通知' });
    expect(link.getAttribute('aria-current')).toBe('page');
  });

  it('ヘッダーの右端は、ユーザーメニュー（テーマの切り替えも、その中）。テーマだけのボタンは、置かない', async () => {
    renderApp(1);
    const header = await screen.findByRole('banner');

    const user = await within(header).findByRole('button', { name: /^ログイン中のユーザー/ });
    const notifications = within(header).getByRole('link', { name: /^未読の通知/ });

    expect(within(header).queryByRole('button', { name: /^テーマ/ })).toBeNull();
    // 通知のアイコンの後ろ（右端）にある
    expect(
      notifications.compareDocumentPosition(user) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('「設定」は、開閉できるまとまりで、既定では開いている。中は、設定の 6 項目（取り込み状況・取り込みのログ・農業情報基盤連携・変更履歴を含む。「通知の設定」は、ヘッダーのユーザーメニューへ移した）', async () => {
    renderApp();
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    const group = menu.querySelector('details');
    expect(group?.open).toBe(true);
    expect(group?.querySelector('summary')?.textContent).toBe('設定');
    expect(Array.from(group?.querySelectorAll('a') ?? []).map((link) => link.textContent)).toEqual([
      'ハウス・設備',
      '取り込み状況',
      '取り込みのログ',
      '農業情報基盤連携',
      'ユーザー',
      '変更履歴',
    ]);
  });

  it('一般（手動入力の権限だけ）には、権限のない「ユーザー」を表示しない。「取り込みのログ」「農業情報基盤連携」は、閲覧できるハウスの記録として表示する（「取り込み状況」は、取り込みの参照権限がないため、表示しない）', async () => {
    renderApp(0, {
      ...WORKER_LOGIN,
      user: { ...WORKER_LOGIN.user, permissions: ['manual-entry:write'] },
    });
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    const group = menu.querySelector('details');
    expect(Array.from(group?.querySelectorAll('a') ?? []).map((link) => link.textContent)).toEqual([
      'ハウス・設備',
      '取り込みのログ',
      '農業情報基盤連携',
    ]);
  });

  it('現在の画面の項目に、aria-current を付ける', async () => {
    renderApp();
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    expect(menu.querySelector('[aria-current="page"]')?.textContent).toBe('ダッシュボード');
  });

  // 現在地の強調は、パスの前方一致（SC-COM-4）。強調される項目は、常に 1 つだけ（ダッシュボード `/` は、完全一致のみ）
  it.each([
    ['/data-entry', 'データ入力'],
    ['/data-entry/list', '入力済みデータ一覧'],
    ['/data-entry/history', '変更履歴'],
    ['/observations', '計測データ'],
    ['/interventions', '人の介入'],
    ['/settings/equipment', 'ハウス・設備'],
    ['/settings/ingestion', '取り込み状況'],
    ['/settings/ingestion/logs', '取り込みのログ'],
    ['/settings/ingestion/federation', '農業情報基盤連携'],
    ['/settings/users', 'ユーザー'],
    ['/', 'ダッシュボード'],
  ])('%s では、メニューの「%s」だけを、現在の画面として強調する', async (path, label) => {
    window.history.pushState(null, '', path);
    renderApp();
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    const current = Array.from(menu.querySelectorAll('[aria-current="page"]'));
    expect(current.map((item) => item.textContent)).toEqual([label]);
  });

  it.each(['/viewpoints/safety', '/satisfaction', '/settings/push', '/notifications'])(
    'メニューにない画面（%s）では、ダッシュボードを含め、どの項目も強調しない（ダッシュボードは、完全一致のみ）',
    async (path) => {
      window.history.pushState(null, '', path);
      renderApp();
      const menu = await screen.findByRole('navigation', { name: 'メニュー' });

      expect(menu.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
    },
  );

  it('パスの前方一致は、区切り（/）の単位で行う（/data-entry-x は、データ入力にしない）', async () => {
    window.history.pushState(null, '', '/data-entry-x');
    renderApp();
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    expect(menu.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  });
});

describe('狭い幅の、メニューの引き出し', () => {
  it('開く操作（☰）を持ち、開いたとき、aria-expanded が変わり、フォーカスが引き出しの中に移る', async () => {
    stubViewport(true);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const toggle = screen.getByRole('button', { name: 'メニューの開閉' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('app-sidebar');

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    });
    const sidebar = must(document.getElementById('app-sidebar'));
    expect(sidebar.contains(document.activeElement)).toBe(true);
    expect(document.querySelector('.app-shell')?.classList.contains('menu-is-open')).toBe(true);
    expect(document.body.classList.contains('menu-open')).toBe(true);
  });

  it('Esc で閉じ、フォーカスを ☰ に戻す', async () => {
    stubViewport(true);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const toggle = screen.getByRole('button', { name: 'メニューの開閉' });
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    });

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });
    expect(document.activeElement).toBe(toggle);
    expect(document.body.classList.contains('menu-open')).toBe(false);
  });

  it('閉じるボタンと、引き出しの外（本文を覆う面）を押しても閉じ、フォーカスを ☰ に戻す', async () => {
    stubViewport(true);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const toggle = screen.getByRole('button', { name: 'メニューの開閉' });

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'メニューを閉じる' }));
    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    });
    fireEvent.click(must(document.querySelector('.menu-scrim')));
    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('メニューの項目を選んで画面を移動すると、引き出しを閉じる', async () => {
    stubViewport(true);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const toggle = screen.getByRole('button', { name: 'メニューの開閉' });
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    });

    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'メニュー' })).getByRole('link', {
        name: '計測データ',
      }),
    );

    await waitFor(() => {
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('Tab の移動を、引き出しの中に閉じ込める（最後の次は最初、最初の前は最後）', async () => {
    stubViewport(true);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    fireEvent.click(screen.getByRole('button', { name: 'メニューの開閉' }));
    const sidebar = must(document.getElementById('app-sidebar'));
    await waitFor(() => {
      expect(sidebar.contains(document.activeElement)).toBe(true);
    });
    const items = Array.from(sidebar.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = must(items.at(0));
    const last = must(items.at(-1));

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('広い幅では、引き出しの操作（フォーカスの移動・Esc の処理・本文を覆う面）を行わない', async () => {
    stubViewport(false);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const toggle = screen.getByRole('button', { name: 'メニューの開閉' });

    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: 'Escape' });

    // 広い幅は、引き出しの状態（menu-is-open・本文のスクロールの固定）を出さない。Esc では、閉じも開きもしない
    expect(document.querySelector('.app-shell')?.classList.contains('menu-is-open')).toBe(false);
    expect(document.body.classList.contains('menu-open')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('広い幅の、サイドメニューの開閉', () => {
  it('既定では開いている。☰ を押すと閉じ（本文が全幅になる）、もう一度押すと開く', async () => {
    stubViewport(false);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const toggle = screen.getByRole('button', { name: 'メニューの開閉' });
    const sidebar = must(document.getElementById('app-sidebar'));
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe('app-sidebar');
    expect(sidebar.hidden).toBe(false);

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    // 閉じても、アイコンの列として、残る（hidden にしない。文字は、CSS で隠し、読み上げ・ツールチップには、残す）
    expect(sidebar.hidden).toBe(false);
    expect(within(sidebar).getByRole('link', { name: 'ダッシュボード' })).toBeDefined();
    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      true,
    );

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(sidebar.hidden).toBe(false);
    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      false,
    );
  });

  it('閉じた状態は、保存しない（画面を作り直す〔再読み込みを模す〕と、開いた状態に戻る）', async () => {
    stubViewport(false);
    const first = renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    fireEvent.click(screen.getByRole('button', { name: 'メニューの開閉' }));
    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      true,
    );
    first.unmount();

    renderApp();
    await screen.findByRole('heading', { name: '安全性' });

    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      false,
    );
    expect(
      screen.getByRole('button', { name: 'メニューの開閉' }).getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('閉じていても、画面を移動すると開いたまま・閉じたままを保つ（移動で、勝手に開閉しない）', async () => {
    stubViewport(false);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    fireEvent.click(screen.getByRole('button', { name: 'メニューの開閉' }));

    fireEvent.click(await screen.findByRole('link', { name: /^未読の通知/ }));
    await screen.findByRole('heading', { name: '通知' });

    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      true,
    );
  });
});

describe('メニューの項目', () => {
  it('「データ入力」の次に、「入力済みデータ一覧」が並び、「計測データ」の次に「人の介入」が並ぶ（ダッシュボード・データ入力・入力済みデータ一覧・計測データ・人の介入・設定）。それぞれ、既存のページを開く', async () => {
    renderApp();
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    const topLevel = Array.from(menu.querySelectorAll(':scope > ul > li.nav-item a'));
    expect(topLevel.map((link) => link.textContent)).toEqual([
      'ダッシュボード',
      'データ入力',
      '入力済みデータ一覧',
      '計測データ',
      '人の介入',
    ]);
    expect(topLevel.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/data-entry',
      '/data-entry/list',
      '/observations',
      '/interventions',
    ]);
    expect(within(menu).getByRole('link', { name: '変更履歴' }).getAttribute('href')).toBe(
      '/data-entry/history',
    );
  });

  it('「変更履歴」は、変更履歴を参照できる権限（管理者）がある利用者だけに表示する', async () => {
    renderApp(0, {
      ...WORKER_LOGIN,
      user: { ...WORKER_LOGIN.user, permissions: ['manual-entry:write'] },
    });
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    expect(within(menu).queryByRole('link', { name: '変更履歴' })).toBeNull();
    expect(within(menu).getByRole('link', { name: '入力済みデータ一覧' })).toBeDefined();
  });
});

describe('広い幅: サイドメニューを閉じたときの、アイコンの列', () => {
  it('閉じると、「設定」は、開閉しない見出し（アイコン）になり、項目が、下に並ぶ。項目は、名前（読み上げ・ツールチップ）を持つ', async () => {
    stubViewport(false);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });
    expect(menu.querySelector('details')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'メニューの開閉' }));

    expect(menu.querySelector('details')).toBeNull();
    expect(menu.querySelector('.nav-rail-heading')?.getAttribute('title')).toBe('設定');
    const links = within(menu).getAllByRole('link');
    expect(links).toHaveLength(11);
    for (const link of links) {
      expect(link.getAttribute('title')).toBe(link.textContent);
    }
    expect(within(menu).getByRole('link', { name: 'ハウス・設備' })).toBeDefined();
  });

  it('狭い幅では、アイコンの列にしない（引き出しのまま。「設定」は、開閉できるまとまり）', async () => {
    stubViewport(true);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    expect(menu.querySelector('details')).not.toBeNull();
    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      false,
    );
  });
});

describe('ヘッダーの ☰ とタイトル', () => {
  it('広い幅: ☰（メニューの開閉）は、サイドメニューの列の先頭に、タイトル（ダッシュボードへのリンク）は、ヘッダーの左に置く', async () => {
    stubViewport(false);
    renderApp();
    const header = await screen.findByRole('banner');
    await screen.findByRole('heading', { name: '安全性' });
    const top = must(document.querySelector<HTMLElement>('#app-sidebar .sidebar-top'));

    const toggle = within(top).getByRole('button', { name: 'メニューの開閉' });
    const title = within(header).getByRole('link', { name: 'Greenhouse Monitor' });

    expect(toggle).toBeDefined();
    expect(title.getAttribute('href')).toBe('/');
    expect(within(top).queryByRole('link', { name: 'Greenhouse Monitor' })).toBeNull();
    expect(within(header).queryByRole('button', { name: 'メニューの開閉' })).toBeNull();
    // タイトルは、サイドメニューの列が閉じていても（アイコンの列でも）、ヘッダーに残る
    fireEvent.click(toggle);
    expect(within(header).getByRole('link', { name: 'Greenhouse Monitor' })).toBeDefined();
  });

  it('狭い幅: ヘッダーの左に、☰ とタイトルを、この順に置く。サイドメニュー（引き出し）の中に、タイトルはない', async () => {
    stubViewport(true);
    renderApp();
    const header = await screen.findByRole('banner');
    await screen.findByRole('heading', { name: '安全性' });

    const toggle = within(header).getByRole('button', { name: 'メニューの開閉' });
    const title = within(header).getByRole('link', { name: 'Greenhouse Monitor' });

    expect(title.getAttribute('href')).toBe('/');
    expect(toggle.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const sidebar = must(document.getElementById('app-sidebar'));
    expect(within(sidebar).queryByRole('link', { name: 'Greenhouse Monitor' })).toBeNull();
    expect(sidebar.querySelector('.sidebar-top')).toBeNull();
  });

  it('タイトルは、正式名と略称（GM。モバイルで表示。読み上げの対象外）の両方を持ち、リンクの名前は、正式名', async () => {
    stubViewport(true);
    renderApp();
    const header = await screen.findByRole('banner');
    const title = within(header).getByRole('link', { name: 'Greenhouse Monitor' });

    expect(title.getAttribute('aria-label')).toBe('Greenhouse Monitor');
    expect(title.querySelector('.app-title-full')?.textContent).toBe('Greenhouse Monitor');
    const short = title.querySelector('.app-title-short');
    expect(short?.textContent).toBe('GM');
    expect(short?.getAttribute('aria-hidden')).toBe('true');
  });

  it('タイトルを押すと、ダッシュボードへ移る（サイドメニューは、開閉しない）', async () => {
    stubViewport(false);
    window.history.pushState(null, '', '/observations');
    renderApp();
    const title = await screen.findByRole('link', { name: 'Greenhouse Monitor' });

    fireEvent.click(title);

    expect(await screen.findByRole('heading', { name: '安全性' })).toBeDefined();
    expect(window.location.pathname).toBe('/');
    expect(must(document.getElementById('app-sidebar')).hidden).toBe(false);
  });
});

describe('サイドメニューの「設定」のアイコン', () => {
  it('歯車にする（以前の、太陽に似た絵柄ではない。テーマの「ライト」の太陽と区別できる）', async () => {
    renderApp();
    const menu = await screen.findByRole('navigation', { name: 'メニュー' });

    const icon = must(menu.querySelector('summary svg'));

    expect(icon.innerHTML).not.toContain('M12 3v3M12 18v3');
    // 歯車の外形（歯のある多角形）と、中心の円
    expect(icon.querySelectorAll('circle')).toHaveLength(1);
    expect(icon.querySelector('path')?.getAttribute('d')?.split('L').length).toBeGreaterThan(24);
  });
});

describe('広い幅の、サイドバーの閉じるボタン（←|）', () => {
  it('開いているとき、サイドメニューの列の先頭に、「サイドバーを閉じる」のボタンがある。押すと閉じ、☰ にフォーカスが戻り、ボタンは消える', async () => {
    stubViewport(false);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const top = must(document.querySelector<HTMLElement>('#app-sidebar .sidebar-top'));
    const toggle = within(top).getByRole('button', { name: 'メニューの開閉' });
    const collapse = within(top).getByRole('button', { name: 'サイドバーを閉じる' });
    expect(collapse.getAttribute('aria-controls')).toBe('app-sidebar');
    // ☰ の次（右端）に置く。アイコンは装飾（名前は、ボタンの名前）
    expect(toggle.nextElementSibling).toBe(collapse);
    expect(collapse.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(collapse);

    expect(document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed')).toBe(
      true,
    );
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    expect(within(top).queryByRole('button', { name: 'サイドバーを閉じる' })).toBeNull();
  });

  it('閉じている（アイコンの列）ときは出さず、☰ で開くと、再び出る', async () => {
    stubViewport(false);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });
    const toggle = screen.getByRole('button', { name: 'メニューの開閉' });

    fireEvent.click(toggle);
    expect(screen.queryByRole('button', { name: 'サイドバーを閉じる' })).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'サイドバーを閉じる' })).toBeDefined();
  });

  it('狭い幅では、出さない（引き出しは、従来どおり「メニューを閉じる」と、☰・Esc で閉じる）', async () => {
    stubViewport(true);
    renderApp();
    await screen.findByRole('heading', { name: '安全性' });

    expect(screen.queryByRole('button', { name: 'サイドバーを閉じる' })).toBeNull();
    expect(screen.getByRole('button', { name: 'メニューを閉じる' })).toBeDefined();
  });
});
