/**
 * ダッシュボードから開く、観点の詳細の右からのドロワー（Issue #357。UC-01・UC-02。SC-02・SC-03・SC-04）の単体テスト。
 * 開く（「期間の評価」「現在」のカード）・URL（`/?viewpoint=観点`）・閉じる（✕・Esc・背面・戻る）・フォーカス・ダッシュボードの保持・
 * ドロワーの中の操作（期間・視点・対象の設備）を確認する。API はスタブ（tests/support）。
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../src/frontend/app.tsx';
import {
  WORKER_LOGIN,
  createFakeFetch,
  createMemorySession,
  dashboard,
  equipmentTree,
  errorResponse,
  jsonResponse,
  twoFacilityTree,
  type FakeHandler,
  type FakeRequest,
} from '../../support/frontend.ts';
import { withBaseRoutes } from '../../support/management-frontend.ts';
import {
  detail,
  observationList,
  satisfactionDetail,
  series,
} from '../../support/viewpoint-fixtures.ts';

interface Options {
  equipment?: () => Response;
  dashboard?: () => Response;
}

function handler(options: Options = {}): FakeHandler {
  const base = withBaseRoutes({
    'GET /equipment': options.equipment ?? (() => jsonResponse(equipmentTree())),
    'GET /dashboard': options.dashboard ?? (() => jsonResponse(dashboard())),
    'GET /observations': () => jsonResponse(observationList()),
  });
  return (request) => {
    if (request.path.endsWith('/series')) {
      return jsonResponse(series());
    }
    if (request.path === '/viewpoints/satisfaction') {
      return jsonResponse(satisfactionDetail([5, 4, 3, 4, 5, 4, 3, 4, 5]));
    }
    if (request.path.startsWith('/viewpoints/')) {
      return jsonResponse(detail());
    }
    return base(request);
  };
}

function renderPath(path: string, options: Options = {}) {
  window.history.pushState(null, '', path);
  const fake = createFakeFetch(handler(options));
  const view = render(<App session={createMemorySession(WORKER_LOGIN)} fetchFn={fake.fetchFn} />);
  return { ...fake, ...view };
}

const dashboardCalls = (calls: readonly FakeRequest[]) =>
  calls.filter((call) => call.path === '/dashboard');
const detailCalls = (calls: readonly FakeRequest[], id = 'safety') =>
  calls.filter((call) => call.path === `/viewpoints/${id}`);

/** ダッシュボードの、「期間の評価」のカードの題名のリンク（重点 2 観点は、「現在」のカードにも、同じ名前の見出しがある）。 */
function cardLink(name: string): HTMLElement {
  const card = screen
    .getAllByRole('heading', { name, level: 3 })
    .map((heading) => heading.closest('li'))
    .find((item) => item?.classList.contains('viewpoint-card'));
  if (card === undefined || card === null) {
    throw new Error('テストの前提: カードがある');
  }
  const [link] = within(card).getAllByRole('link');
  if (link === undefined) {
    throw new Error('テストの前提: カードのリンクがある');
  }
  return link;
}

async function openDrawer(name = '安全性'): Promise<HTMLElement> {
  const link = cardLink(name);
  link.focus();
  fireEvent.click(link);
  return screen.findByRole('dialog', { name: `${name}の詳細` });
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

describe('観点の詳細のドロワー: 開く', () => {
  it('カードを選ぶと、観点の詳細が、右からのドロワー（ダイアログ）に開く。URL は、ダッシュボードに観点を付けたもの（ページ遷移はしない）', async () => {
    const { calls } = renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });

    const dialog = await openDrawer();

    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('?viewpoint=safety');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(await within(dialog).findByTestId('diagnosis')).toBeDefined();
    expect(detailCalls(calls)).not.toHaveLength(0);
  });

  it('「現在」のカードの題名を選んでも、同じドロワーが開く。満足度は、満足度の詳細がドロワーに開く', async () => {
    renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });

    fireEvent.click(
      within(screen.getByTestId('current-harvestSpeed')).getByRole('link', { name: '収穫速度' }),
    );
    const speed = await screen.findByRole('dialog', { name: '収穫速度の詳細' });
    expect(window.location.search).toBe('?viewpoint=harvestSpeed');
    fireEvent.click(within(speed).getByRole('button', { name: '観点の詳細を閉じる' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    fireEvent.click(cardLink('満足度'));
    const satisfaction = await screen.findByRole('dialog', { name: '満足度の詳細' });

    expect(window.location.search).toBe('?viewpoint=satisfaction');
    expect(
      await within(satisfaction).findByRole('heading', { level: 2, name: /満足度の詳細/ }),
    ).toBeDefined();
  });

  it('ダッシュボードは、描画したまま保つ（作り直さない）。ドロワーの見出しは h2（ページの h1 は、ダッシュボード）', async () => {
    renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const before = screen.getByTestId('period-safety');

    const dialog = await openDrawer();

    expect(screen.getByTestId('period-safety')).toBe(before);
    expect(screen.getByRole('heading', { level: 1, name: 'ダッシュボード' })).toBeDefined();
    expect(within(dialog).queryByRole('heading', { level: 1 })).toBeNull();
    expect(
      await within(dialog).findByRole('heading', { level: 2, name: /環境適応性/ }),
    ).toBeDefined();
    // パンくずは、出さない（閉じる操作は、ドロワーが持つ）
    expect(within(dialog).queryByRole('navigation', { name: 'パンくず' })).toBeNull();
  });

  it('URL に観点があれば（再読み込み・共有）、最初から開く。知らない観点は、無視する', async () => {
    const first = renderPath('/?viewpoint=satisfaction&periodDays=7');

    expect(await screen.findByRole('dialog', { name: '満足度の詳細' })).toBeDefined();
    first.unmount();

    renderPath('/?viewpoint=unknown');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('開いている間は、本文のスクロールを固定する（drawer-open）。閉じると、外す', async () => {
    renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    expect(document.body.classList.contains('drawer-open')).toBe(false);

    const dialog = await openDrawer();
    expect(document.body.classList.contains('drawer-open')).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: '観点の詳細を閉じる' }));
    await waitFor(() => {
      expect(document.body.classList.contains('drawer-open')).toBe(false);
    });
  });

  it('「ページで開く」は、全画面のページへ移る（視点・期間を引き継ぐ。満足度は、満足度の詳細へ）', async () => {
    const first = renderPath('/?periodDays=60');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const safety = await openDrawer();

    expect(within(safety).getByRole('link', { name: 'ページで開く' }).getAttribute('href')).toBe(
      '/viewpoints/safety?periodDays=60',
    );
    first.unmount();

    renderPath('/?viewpoint=satisfaction&periodDays=60');
    const satisfaction = await screen.findByRole('dialog', { name: '満足度の詳細' });
    expect(
      within(satisfaction).getByRole('link', { name: 'ページで開く' }).getAttribute('href'),
    ).toBe('/satisfaction?periodDays=60');
  });

  it('期間を選んでいないとき、「ページで開く」は、観点の既定の期間（7 日。満足度は 30 日）を付ける', async () => {
    renderPath('/?viewpoint=safety');

    const dialog = await screen.findByRole('dialog', { name: '安全性の詳細' });

    expect(within(dialog).getByRole('link', { name: 'ページで開く' }).getAttribute('href')).toBe(
      '/viewpoints/safety?periodDays=7',
    );
  });
});

describe('観点の詳細のドロワー: 閉じる', () => {
  it.each([
    [
      '✕',
      async (dialog: HTMLElement) => {
        fireEvent.click(within(dialog).getByRole('button', { name: '観点の詳細を閉じる' }));
        await Promise.resolve();
      },
    ],
    [
      'Esc',
      async () => {
        fireEvent.keyDown(document, { key: 'Escape' });
        await Promise.resolve();
      },
    ],
    [
      '背面（スクリーン）',
      async () => {
        const scrim = document.querySelector('.drawer-scrim');
        if (scrim === null) {
          throw new Error('テストの前提: スクリーンがある');
        }
        fireEvent.click(scrim);
        await Promise.resolve();
      },
    ],
  ])(
    '%s で閉じる。URL から観点が外れ、開いたカードのリンクに、フォーカスが戻る。ダッシュボードの期間は、保たれる',
    async (_name, close) => {
      renderPath('/?periodDays=30');
      await screen.findByRole('heading', { name: '安全性', level: 3 });
      const link = cardLink('安全性');
      const dialog = await openDrawer();

      await close(dialog);

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      expect(window.location.search).toBe('?periodDays=30');
      expect(document.activeElement).toBe(link);
    },
  );

  it('ブラウザの「戻る」で閉じる（開くときに、履歴を積むため）', async () => {
    renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    await openDrawer();
    expect(window.location.search).toBe('?viewpoint=safety');

    window.history.back();

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(window.location.search).toBe('');
  });
});

describe('観点の詳細のドロワー: フォーカスと、ドロワーの中の操作', () => {
  it('開くと、閉じるボタンにフォーカスがある。Tab の移動は、ドロワーの中に閉じ込める（最後の次は最初、最初の前は最後）', async () => {
    renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const dialog = await openDrawer();
    const close = within(dialog).getByRole('button', { name: '観点の詳細を閉じる' });
    await waitFor(() => {
      expect(document.activeElement).toBe(close);
    });
    await within(dialog).findByTestId('diagnosis');
    const items = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), summary',
      ),
    );
    const first = items.at(0);
    const last = items.at(-1);

    last?.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first?.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('Tab 以外のキーは、何もしない。フォーカスが、ドロワーの外にあるときの Tab は、ドロワーの最初の要素へ移す', async () => {
    renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const dialog = await openDrawer();
    const close = within(dialog).getByRole('button', { name: '観点の詳細を閉じる' });
    await waitFor(() => {
      expect(document.activeElement).toBe(close);
    });
    await within(dialog).findByTestId('diagnosis');

    fireEvent.keyDown(document, { key: 'a' });
    expect(document.activeElement).toBe(close);

    // 背面（ドロワーの外）に、フォーカスがあるとき
    document.body.focus();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('ドロワーの中で、期間を切り替えても、ドロワーは開いたまま（URL の観点を保つ）。期間は、ダッシュボードの期間でもある', async () => {
    const { calls } = renderPath('/');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const dialog = await openDrawer();
    await within(dialog).findByTestId('diagnosis');

    fireEvent.change(within(dialog).getByLabelText('期間'), { target: { value: '30' } });

    await waitFor(() => {
      expect(window.location.search).toBe('?periodDays=30&viewpoint=safety');
    });
    expect(screen.getByRole('dialog', { name: '安全性の詳細' })).toBeDefined();
    await waitFor(() => {
      expect(dashboardCalls(calls).at(-1)?.query.get('periodDays')).toBe('30');
      expect(detailCalls(calls).at(-1)?.query.get('periodDays')).toBe('30');
    });

    // 視点（短期・長期）の切り替えは、ない。取得は、常に長期の視点
    expect(within(dialog).queryByRole('radio', { name: '短期' })).toBeNull();
    expect(detailCalls(calls).at(-1)?.query.get('horizon')).toBe('LONG');
    expect(screen.getByRole('dialog', { name: '安全性の詳細' })).toBeDefined();

    // 閉じると、ドロワーのクエリは外れ、期間だけが残る
    fireEvent.click(within(dialog).getByRole('button', { name: '観点の詳細を閉じる' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(window.location.search).toBe('?periodDays=30');
  });

  it('ドロワーの中で、ロボットを選んでも、選択は、ハウスに戻されない。閉じると、そのハウスにそろう', async () => {
    const { calls } = renderPath('/', { equipment: () => jsonResponse(twoFacilityTree()) });
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const dialog = await openDrawer();
    const select = within(dialog).getByLabelText<HTMLSelectElement>('対象の設備');
    await waitFor(() => {
      expect(select.options.length).toBeGreaterThan(3);
    });

    fireEvent.change(select, { target: { value: 'ROBOT-02' } });

    await waitFor(() => {
      expect(detailCalls(calls).at(-1)?.query.get('equipmentId')).toBe('ROBOT-02');
    });
    // 背面のダッシュボードは、そのロボットのハウスのまま（ハウス単位）。選択は、ロボットのまま
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(select.value).toBe('ROBOT-02');

    fireEvent.click(within(dialog).getByRole('button', { name: '観点の詳細を閉じる' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLSelectElement>('対象のハウス').value).toBe('HOUSE-02');
    });
    // 次に、別のカードを開くと、ロボットでなく、ハウスの詳細になる
    const reopened = await openDrawer('収穫速度');
    expect(within(reopened).getByLabelText<HTMLSelectElement>('対象の設備').value).toBe('HOUSE-02');
  });
});

describe('全画面のページ（従来どおり）', () => {
  it('直接 URL（/viewpoints/…）は、ドロワーでなく、全画面のページ（パンくず・h1）で開く', async () => {
    renderPath('/viewpoints/safety');

    expect(await screen.findByRole('heading', { level: 1, name: /環境適応性/ })).toBeDefined();
    expect(screen.getByRole('navigation', { name: 'パンくず' })).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('観点の詳細のドロワー: 前の観点・次の観点（SC-03-6。UC-02）', () => {
  // ダッシュボードの観点の並び（フィクスチャ）: 安全性 → 収穫速度 → 満足度

  it('次の観点を押すと、ドロワーの観点が切り替わる（URL の観点を更新。期間は保つ。履歴は積まず、「戻る」で閉じる）', async () => {
    renderPath('/?periodDays=30');
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const dialog = await openDrawer('安全性');
    const historyLength = window.history.length;

    fireEvent.click(within(dialog).getByRole('button', { name: '次の観点' }));

    expect(await screen.findByRole('dialog', { name: '収穫速度の詳細' })).toBeDefined();
    expect(window.location.search).toBe('?viewpoint=harvestSpeed&periodDays=30');
    expect(window.history.length).toBe(historyLength);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '前の観点' }));
    expect(await screen.findByRole('dialog', { name: '安全性の詳細' })).toBeDefined();
    expect(window.location.search).toBe('?viewpoint=safety&periodDays=30');
  });

  it('次の観点が満足度のときは、満足度の詳細に切り替わる', async () => {
    renderPath('/?viewpoint=harvestSpeed');
    const dialog = await screen.findByRole('dialog', { name: '収穫速度の詳細' });

    fireEvent.click(await within(dialog).findByRole('button', { name: '次の観点' }));

    const satisfaction = await screen.findByRole('dialog', { name: '満足度の詳細' });
    expect(
      await within(satisfaction).findByRole('heading', { level: 2, name: /満足度の詳細/ }),
    ).toBeDefined();
    expect(window.location.search).toBe('?viewpoint=satisfaction');
  });

  it('最初の観点では「前の観点」、最後の観点では「次の観点」を無効にする（押しても動かない）', async () => {
    const first = renderPath('/?viewpoint=safety');
    const top = await screen.findByRole('dialog', { name: '安全性の詳細' });
    await within(top).findByTestId('diagnosis');
    expect(
      (await within(top).findByRole('button', { name: '前の観点' })).getAttribute('aria-disabled'),
    ).toBe('true');
    expect(
      (await within(top).findByRole('button', { name: '次の観点' })).getAttribute('aria-disabled'),
    ).toBe('false');
    fireEvent.click(await within(top).findByRole('button', { name: '前の観点' }));
    expect(window.location.search).toBe('?viewpoint=safety');
    first.unmount();

    renderPath('/?viewpoint=satisfaction');
    const bottom = await screen.findByRole('dialog', { name: '満足度の詳細' });
    expect(
      (await within(bottom).findByRole('button', { name: '次の観点' })).getAttribute(
        'aria-disabled',
      ),
    ).toBe('true');
    expect(
      (await within(bottom).findByRole('button', { name: '前の観点' })).getAttribute(
        'aria-disabled',
      ),
    ).toBe('false');
    fireEvent.click(await within(bottom).findByRole('button', { name: '次の観点' }));
    expect(window.location.search).toBe('?viewpoint=satisfaction');
  });

  it('切り替えても、対象の設備の選択は保つ（ロボットを選んだまま、次の観点へ）', async () => {
    const { calls } = renderPath('/', { equipment: () => jsonResponse(twoFacilityTree()) });
    await screen.findByRole('heading', { name: '安全性', level: 3 });
    const dialog = await openDrawer('安全性');
    const select = within(dialog).getByLabelText<HTMLSelectElement>('対象の設備');
    await waitFor(() => {
      expect(select.options.length).toBeGreaterThan(3);
    });
    fireEvent.change(select, { target: { value: 'ROBOT-02' } });
    await waitFor(() => {
      expect(detailCalls(calls).at(-1)?.query.get('equipmentId')).toBe('ROBOT-02');
    });

    fireEvent.click(within(dialog).getByRole('button', { name: '次の観点' }));

    await screen.findByRole('dialog', { name: '収穫速度の詳細' });
    await waitFor(() => {
      expect(detailCalls(calls, 'harvestSpeed').at(-1)?.query.get('equipmentId')).toBe('ROBOT-02');
    });
    expect(
      within(screen.getByRole('dialog')).getByLabelText<HTMLSelectElement>('対象の設備').value,
    ).toBe('ROBOT-02');
  });

  it('観点の並びが分からない間（ダッシュボードの読み込み中）は、前後の観点を出さない', async () => {
    renderPath('/?viewpoint=safety', {
      dashboard: () => errorResponse(500, 'INTERNAL_ERROR', '取得できません'),
    });
    const dialog = await screen.findByRole('dialog', { name: '安全性の詳細' });

    expect(within(dialog).queryByRole('button', { name: '前の観点' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: '次の観点' })).toBeNull();
  });

  it('全画面のページには、前後の観点を出さない（ドロワーだけ）', async () => {
    renderPath('/viewpoints/safety');
    await screen.findByRole('heading', { level: 1, name: /環境適応性/ });

    expect(screen.queryByRole('button', { name: '次の観点' })).toBeNull();
  });
});
