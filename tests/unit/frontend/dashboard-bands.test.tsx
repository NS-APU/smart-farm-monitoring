/**
 * ダッシュボード（SC-02）の見出しの帯と開閉、「データの情報」の帯（Issue #603。ADR-0028 の D-2）の単体テスト。
 * - すべての区画に、見出しの帯があり、開閉できる（既定は開。「データの情報」だけ閉）
 * - 開閉の状態は、画面の更新（約 10 秒）・期間の切り替え（画面が作り直される間）でも保ち、再読み込みで既定に戻る（ブラウザには記憶しない）
 * - 「データの情報」の見出し行に、最終のデータ取得（手動のみは最終の手動入力）と最終の評価を 1 行で示し、ヘルプヒントは、開いたときだけ示す
 * - 警告は、帯の外で、帯が閉じていても常に表示する
 * 現在の時刻は、`vi.setSystemTime`（Date だけを差し替える）で固定する（フィクスチャの最終の評価は、2026-10-09T03:00:00Z）。
 */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import { dashboard, jsonResponse } from '../../support/frontend.ts';
import { renderApp } from '../../support/management-frontend.ts';

const EVALUATED_AT = '2026-10-09T03:00:00.000Z';
const evaluatedMs = Date.parse(EVALUATED_AT);

/** 帯の識別子（`band-{id}`）と、見出しの名前。ページ内の並び順どおり（「状態の見かた」は、帯ではなく凡例）。 */
const BANDS = [
  ['data-info', 'データの情報'],
  ['summary', '状態ごとの観点の数'],
  ['status-table', '観点別の状態'],
  ['viewpoints', '観点ごとの診断と推奨アクション'],
] as const;

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState(null, '', '/');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(evaluatedMs + 60 * 1000));
});

afterEach(() => {
  vi.useRealTimers();
});

const route = (body: ReturnType<typeof dashboard> = dashboard()) => ({
  'GET /dashboard': () => jsonResponse(body),
});

async function bandOf(id: string): Promise<HTMLDetailsElement> {
  return await screen.findByTestId<HTMLDetailsElement>(`band-${id}`);
}

/** 帯の見出し（summary）を押して、開閉する。 */
function toggle(band: HTMLElement): void {
  const summary = band.querySelector('summary');
  if (summary === null) {
    throw new Error('テストの前提: 帯には、見出し（summary）がある');
  }
  fireEvent.click(summary);
}

/** 画面の更新（定期の取得と同じ経路。タブが非表示から表示に戻ったとき）を起こし、取得の完了まで待つ。 */
async function pollOnce(count: () => number): Promise<void> {
  const before = count();
  document.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => {
    expect(count()).toBeGreaterThan(before);
  });
}

describe('見出しの帯と開閉', () => {
  it('今ある区画（状態ごとの観点の数・観点別の状態・観点ごとの診断と推奨アクション）と「データの情報」に、見出しの帯があり、見出し（h2）の名前で区別できる', async () => {
    renderApp('/', route());

    for (const [id, name] of BANDS) {
      const band = await bandOf(id);
      const heading = within(band).getByRole('heading', { level: 2, name });
      expect(heading.closest('summary')).not.toBeNull();
    }
  });

  it('既定は、「データの情報」だけが閉じ、ほかの区画は開いている', async () => {
    renderApp('/', route());

    expect((await bandOf('data-info')).open).toBe(false);
    expect((await bandOf('summary')).open).toBe(true);
    expect((await bandOf('status-table')).open).toBe(true);
    expect((await bandOf('viewpoints')).open).toBe(true);
  });

  it('見出しを押すと、開閉する（区画の中身は、帯の中に入っている）', async () => {
    renderApp('/', route());
    const table = await bandOf('status-table');
    expect(within(table).getByTestId('viewpoint-status-table')).toBeDefined();

    toggle(table);
    await waitFor(() => {
      expect(table.open).toBe(false);
    });
    toggle(table);
    await waitFor(() => {
      expect(table.open).toBe(true);
    });

    const cards = await bandOf('viewpoints');
    expect(within(cards).getByTestId('card-safety')).toBeDefined();
    expect(within(await bandOf('summary')).getByTestId('summary-period')).toBeDefined();
  });

  it('区画の並びは、操作 → 警告 → データの情報 → 状態の見かた → 状態ごとの観点の数 → 観点別の状態 → 観点ごとの診断と推奨アクション', async () => {
    vi.setSystemTime(new Date(evaluatedMs + 20 * 60 * 1000));
    renderApp('/', route(dashboard({ dataFreshness: 'STALE' })));
    await bandOf('data-info');

    const ids = [
      'dashboard-controls',
      'evaluation-stale',
      'band-data-info',
      'status-legend',
      'band-summary',
      'band-status-table',
      'band-viewpoints',
    ];
    const elements = ids.map((id) => screen.getByTestId(id));
    for (const [index, element] of elements.entries()) {
      const next = elements[index + 1];
      if (next !== undefined) {
        expect(
          element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
          `${ids[index] ?? ''} の後ろに ${ids[index + 1] ?? ''}`,
        ).toBeTruthy();
      }
    }
  });
});

describe('開閉の状態を保つ（ブラウザには記憶しない）', () => {
  it('画面の更新（約 10 秒の再取得）では、開閉の状態を保つ', async () => {
    let calls = 0;
    renderApp('/', {
      'GET /dashboard': () => {
        calls += 1;
        return jsonResponse(dashboard());
      },
    });
    const dataInfo = await bandOf('data-info');
    toggle(dataInfo);
    toggle(await bandOf('summary'));
    await waitFor(() => {
      expect(dataInfo.open).toBe(true);
    });

    await pollOnce(() => calls);

    expect((await bandOf('data-info')).open).toBe(true);
    expect((await bandOf('summary')).open).toBe(false);
    expect((await bandOf('status-table')).open).toBe(true);
  });

  it('期間を切り替えて、画面が作り直される間（読み込み中）をはさんでも、開閉の状態を保つ', async () => {
    let release: (() => void) | undefined;
    renderApp('/', {
      'GET /dashboard': (request) => {
        if (request.query.get('periodDays') !== '30') {
          return jsonResponse(dashboard());
        }
        return new Promise<Response>((resolve) => {
          release = () => {
            resolve(jsonResponse(dashboard({ periodDays: 30 })));
          };
        });
      },
    });
    const dataInfo = await bandOf('data-info');
    toggle(dataInfo);
    toggle(await bandOf('viewpoints'));
    await waitFor(() => {
      expect(dataInfo.open).toBe(true);
    });

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '30' } });
    // 読み込み中は、帯が作り直される（帯がない）。それでも、状態は、帯の外で持つ
    await waitFor(() => {
      expect(screen.queryByTestId('band-data-info')).toBeNull();
    });
    release?.();

    expect((await bandOf('data-info')).open).toBe(true);
    expect((await bandOf('viewpoints')).open).toBe(false);
    expect((await bandOf('summary')).open).toBe(true);
  });

  it('再読み込み（画面の作り直し）で、既定に戻る。ブラウザの保存領域には、書かない', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const first = renderApp('/', route());
    toggle(await bandOf('data-info'));
    toggle(await bandOf('summary'));
    await waitFor(() => {
      expect(screen.getByTestId<HTMLDetailsElement>('band-data-info').open).toBe(true);
    });
    first.unmount();

    renderApp('/', route());

    expect((await bandOf('data-info')).open).toBe(false);
    expect((await bandOf('summary')).open).toBe(true);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    setItem.mockRestore();
  });
});

describe('「データの情報」の帯', () => {
  it('見出し行に、最終のデータ取得と最終の評価を、1 行で示す（閉じていても見える。日時は、分まで。秒は示さない）', async () => {
    renderApp('/', route());

    const band = await bandOf('data-info');
    expect(band.open).toBe(false);
    const line = within(band).getByTestId('dashboard-meta');
    expect(line.closest('summary')).not.toBeNull();
    expect(line.textContent).toContain('最終のデータ取得: 2026/10/09 11:55');
    expect(line.textContent).toContain('最終の評価: 2026/10/09 12:00');
    expect(line.textContent).not.toContain('12:00:00');
    expect(line.textContent).not.toContain('11:55:00');
    expect(within(line).queryByRole('button')).toBeNull();
  });

  it('データが古いとき（STALE）は、最終のデータ取得に「（古い）」を添え、未取得（NONE）は「未取得」を示す', async () => {
    const stale = renderApp('/', route(dashboard({ dataFreshness: 'STALE' })));
    expect(within(await screen.findByTestId('band-data-info')).getByText('（古い）')).toBeDefined();
    stale.unmount();

    renderApp('/', route(dashboard({ dataFreshness: 'NONE', lastReceivedAt: null })));
    const line = within(await screen.findByTestId('band-data-info')).getByTestId('dashboard-meta');
    expect(line.textContent).toContain('最終のデータ取得: 未取得');
  });

  it('手動のみの運用は、「最終の手動入力」を示す（まだなければ「まだありません」）', async () => {
    const manual = renderApp(
      '/',
      route(
        dashboard({
          dataFreshness: 'MANUAL',
          lastReceivedAt: null,
          lastManualInputAt: '2026-10-09T02:30:00.000Z',
        }),
      ),
    );
    const line = within(await screen.findByTestId('band-data-info')).getByTestId('dashboard-meta');
    expect(line.textContent).toContain('最終の手動入力: 2026/10/09 11:30');
    expect(line.textContent).not.toContain('最終のデータ取得');
    manual.unmount();

    renderApp('/', route(dashboard({ dataFreshness: 'MANUAL', lastReceivedAt: null })));
    const empty = within(await screen.findByTestId('band-data-info')).getByTestId('dashboard-meta');
    expect(empty.textContent).toContain('最終の手動入力: まだありません');
  });

  it('評価がまだなら、最終の評価を示さない', async () => {
    renderApp('/', route(dashboard({ evaluatedAt: null })));

    const line = within(await screen.findByTestId('band-data-info')).getByTestId('dashboard-meta');
    expect(line.textContent).not.toContain('最終の評価');
  });

  it('更新の仕組みの説明は、本文として、帯の中身（開いたときだけ見える部分）にだけある。見出し行（閉じていても見える）には、ない。「?」のボタンは、ない', async () => {
    renderApp('/', route());
    const band = await bandOf('data-info');

    // 閉じている間は、中身は見えない（details の開閉。jsdom は、閉じた中身を隠さないため、開閉の状態で確かめる）
    expect(band.open).toBe(false);
    const body = within(band).getByTestId('band-data-info-body');
    expect(within(band).queryAllByRole('button')).toHaveLength(0);
    const line = within(band).getByTestId('dashboard-meta');
    expect(line.textContent).not.toContain('秒ごとに更新');
    expect(line.textContent).not.toContain('5 分ごと');

    expect(body.textContent).toContain('最終のデータ取得');
    expect(body.textContent).toContain('10 秒ごとに更新');
    expect(body.textContent).toContain('取得間隔ごと');
    expect(body.textContent).toContain('自動取り込みを有効にする');
    expect(body.textContent).toContain('最終の評価');
    expect(body.textContent).toContain('5 分ごと');
    expect(body.textContent).toContain('最大 5 分');
    expect(body.textContent).toContain('15 分以上');
    expect(body.closest('details')).toBe(band);

    // 帯を開くと、見える
    toggle(band);
    await waitFor(() => {
      expect(band.open).toBe(true);
    });
  });

  it('手動のみの運用では、説明は「最終の手動入力」の説明になる（取得間隔の説明は出さない）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          dataFreshness: 'MANUAL',
          lastReceivedAt: null,
          lastManualInputAt: '2026-10-09T02:30:00.000Z',
        }),
      ),
    );
    const body = within(await bandOf('data-info')).getByTestId('band-data-info-body');

    expect(body.textContent).toContain('最終の手動入力');
    expect(body.textContent).toContain('手動のみの運用');
    expect(body.textContent).not.toContain('取得間隔ごと');
    expect([...body.querySelectorAll('dt')].map((term) => term.textContent)).toEqual([
      '最終の手動入力',
      '最終の評価',
    ]);
  });

  it('評価がまだなら、最終の評価の説明も出さない', async () => {
    renderApp('/', route(dashboard({ evaluatedAt: null })));
    const body = within(await bandOf('data-info')).getByTestId('band-data-info-body');

    expect(body.textContent).not.toContain('最終の評価');
    expect(body.textContent).toContain('最終のデータ取得');
  });

  it('判定の対象期間は、帯の外（帯の直下の 1 行）に、これまでどおり示す（帯が閉じていても見える。#604 で、期間の評価の見出しへ移すまでの暫定）', async () => {
    renderApp('/', route());

    const band = await bandOf('data-info');
    const period = screen.getByTestId('evaluated-period-common');
    expect(band.contains(period)).toBe(false);
    expect(period.textContent).toContain('判定の対象期間: 2026/10/02 12:00 〜 2026/10/09 12:00');
    expect(band.compareDocumentPosition(period) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      period.compareDocumentPosition(screen.getByTestId('status-legend')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('警告は、帯の外で、常に表示する', () => {
  it('データが古い警告・評価が更新されていない警告は、「データの情報」の帯が閉じていても表示され、帯の中にない。古い設備の一覧は、警告の中にある', async () => {
    vi.setSystemTime(new Date(evaluatedMs + 20 * 60 * 1000));
    renderApp(
      '/',
      route(
        dashboard({
          dataFreshness: 'STALE',
          staleEquipment: [
            {
              equipmentId: toEquipmentId('ROBOT-1'),
              name: 'ロボット1',
              lastReceivedAt: '2026-10-09T02:00:00.000Z',
              thresholdMinutes: 3,
            },
          ],
        }),
      ),
    );

    const band = await bandOf('data-info');
    expect(band.open).toBe(false);
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);
    for (const alert of alerts) {
      expect(band.contains(alert)).toBe(false);
      expect(alert.closest('details')).toBeNull();
    }
    const list = screen.getByTestId('stale-equipment-details');
    expect(band.contains(list)).toBe(false);
    expect(screen.getByTestId('evaluation-stale').textContent).toContain(
      '評価が更新されていません',
    );
    for (const alert of alerts) {
      expect(alert.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('対象のハウス・期間・更新は、帯の外に、常に表示する', async () => {
    renderApp('/', route());

    const band = await bandOf('data-info');
    for (const control of [
      screen.getByLabelText('対象のハウス'),
      screen.getByLabelText('期間'),
      screen.getByRole('button', { name: '更新' }),
    ]) {
      expect(band.contains(control)).toBe(false);
    }
  });
});

describe('期間の選択肢の呼び名', () => {
  it('「当日」を「直近 24 時間」に改称する（内部の値は 1 日のまま）', async () => {
    renderApp('/', route());
    await bandOf('data-info');

    const select = screen.getByLabelText<HTMLSelectElement>('期間');
    expect([...select.options].map((option) => option.textContent)).toEqual([
      '直近 24 時間',
      '直近7日',
      '直近30日',
      '直近60日',
      '直近90日',
    ]);
    expect([...select.options].map((option) => option.value)).toEqual(['1', '7', '30', '60', '90']);
  });
});
