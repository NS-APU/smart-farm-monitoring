/**
 * ダッシュボード（SC-02）の見出しの帯と開閉、「データの情報」の帯（ADR-0028 の D-2）の単体テスト。
 * - すべての区画に、見出しの帯があり、開閉できる（既定は開。「データの情報」だけ、警告があっても閉じる）
 * - 開閉の状態は、画面の更新（約 10 秒）・期間の切り替え（画面が作り直される間）でも保ち、再読み込みで既定に戻る（ブラウザには記憶しない）
 * - 「データの情報」の見出し行に、最終のデータ取得（手動のみは最終の手動入力）と最終の評価を 1 行で示す（画面幅 600px 未満では、囲みを隠す）。
 *   区画の中には、最終のデータ取得・最終の評価を、日時と説明の情報のコールアウトで示す
 * - データの状態の通知（警告 2 種・情報 2 種）は、「データの情報」の区画の中に、コールアウトとして収める。見出し行には、警告ごとのバッジ（情報にはなし。
 *   モバイルでも隠さない）
 * - 警告があっても、既定で閉じる（警告は、バッジで知らせる）。ユーザーの開閉は保つ
 * 現在の時刻は、`vi.setSystemTime`（Date だけを差し替える）で固定する（フィクスチャの最終の評価は、2026-10-09T03:00:00Z）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import { dashboard, jsonResponse } from '../../support/frontend.ts';
import { renderApp } from '../../support/management-frontend.ts';

const EVALUATED_AT = '2026-10-09T03:00:00.000Z';
const evaluatedMs = Date.parse(EVALUATED_AT);

/** 帯の識別子（`band-{id}`）と、見出しの名前。ページ内の並び順どおり（「状態の見かた」は廃止した）。状態ごとの観点の数（内訳）は、「期間の評価」の帯の先頭。 */
const BANDS = [
  ['data-info', 'データの情報'],
  ['actions', '推奨アクション'],
  ['current', '現在'],
  ['period', '期間の評価（直近30日）'],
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
  it('すべての区画（推奨アクション・現在・期間の評価）と「データの情報」に、見出しの帯があり、見出し（h2）の名前で区別できる。状態ごとの観点の数は、独立した帯ではない', async () => {
    renderApp('/', route());

    for (const [id, name] of BANDS) {
      const band = await bandOf(id);
      const heading = within(band).getByRole('heading', { level: 2, name });
      expect(heading.closest('summary')).not.toBeNull();
    }
    expect(screen.queryByTestId('band-summary')).toBeNull();
  });

  it('既定は、警告がなければ、「データの情報」だけが閉じ、ほかの区画は開いている', async () => {
    renderApp('/', route());

    expect((await bandOf('data-info')).open).toBe(false);
    expect((await bandOf('actions')).open).toBe(true);
    expect((await bandOf('current')).open).toBe(true);
    expect((await bandOf('period')).open).toBe(true);
  });

  it('見出しを押すと、開閉する（区画の中身は、帯の中に入っている）', async () => {
    renderApp('/', route());
    const current = await bandOf('current');
    expect(within(current).getByTestId('current-harvestSpeed')).toBeDefined();

    toggle(current);
    await waitFor(() => {
      expect(current.open).toBe(false);
    });
    toggle(current);
    await waitFor(() => {
      expect(current.open).toBe(true);
    });

    const cards = await bandOf('period');
    expect(within(cards).getByTestId('period-safety')).toBeDefined();
    // 状態ごとの観点の数（内訳）は、「期間の評価」の帯の中（先頭）
    expect(within(cards).getByTestId('breakdown')).toBeDefined();
  });

  it('区画の並びは、操作 → データの情報（警告は、その中。帯の外には、ない）→ 推奨アクション → 現在 → 期間の評価（先頭に内訳）。「状態の見かた」は、ない', async () => {
    vi.setSystemTime(new Date(evaluatedMs + 20 * 60 * 1000));
    renderApp('/', route(dashboard({ dataFreshness: 'STALE' })));
    const dataInfo = await bandOf('data-info');
    expect(within(dataInfo).getByTestId('evaluation-stale')).toBeDefined();

    const ids = [
      'dashboard-controls',
      'band-data-info',
      'band-actions',
      'band-current',
      'band-period',
      'breakdown',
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
    toggle(await bandOf('period'));
    await waitFor(() => {
      expect(dataInfo.open).toBe(true);
    });

    await pollOnce(() => calls);

    expect((await bandOf('data-info')).open).toBe(true);
    expect((await bandOf('period')).open).toBe(false);
    expect((await bandOf('current')).open).toBe(true);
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
    toggle(await bandOf('period'));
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
    expect((await bandOf('period')).open).toBe(false);
    expect((await bandOf('current')).open).toBe(true);
  });

  it('再読み込み（画面の作り直し）で、既定に戻る。ブラウザの保存領域には、書かない', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const first = renderApp('/', route());
    toggle(await bandOf('data-info'));
    toggle(await bandOf('current'));
    await waitFor(() => {
      expect(screen.getByTestId<HTMLDetailsElement>('band-data-info').open).toBe(true);
    });
    first.unmount();

    renderApp('/', route());

    expect((await bandOf('data-info')).open).toBe(false);
    expect((await bandOf('current')).open).toBe(true);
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

  it('データが古いとき（STALE）は、最終のデータ取得に「（古い）」を添え（見出し行の囲みにも、区画の中のコールアウトにも）、未取得（NONE）は「未取得」を示す', async () => {
    const stale = renderApp('/', route(dashboard({ dataFreshness: 'STALE' })));
    const staleBand = await screen.findByTestId('band-data-info');
    expect(
      within(within(staleBand).getByTestId('dashboard-meta')).getByText('（古い）'),
    ).toBeDefined();
    expect(
      within(within(staleBand).getByTestId('data-info-note-received')).getByText('（古い）'),
    ).toBeDefined();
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
    expect(
      [...body.querySelectorAll('.data-info-note-title strong')].map((name) => name.textContent),
    ).toEqual(['最終の手動入力', '最終の評価']);
  });

  it('評価がまだなら、最終の評価の説明も出さない', async () => {
    renderApp('/', route(dashboard({ evaluatedAt: null })));
    const body = within(await bandOf('data-info')).getByTestId('band-data-info-body');

    expect(body.textContent).not.toContain('最終の評価');
    expect(body.textContent).toContain('最終のデータ取得');
  });

  it('判定の対象期間は、「データの情報」の帯にも、帯の下にも示さない（「期間の評価」の見出しに示す）', async () => {
    renderApp('/', route());

    const band = await bandOf('data-info');
    expect(band.textContent).not.toContain('判定の対象期間');
    expect(screen.queryByTestId('evaluated-period-common')).toBeNull();
    expect(screen.queryByText(/判定の対象期間/)).toBeNull();
    expect(within(await bandOf('period')).getByRole('heading', { level: 2 }).textContent).toContain(
      '直近30日',
    );
  });
});

const staleEquipment = [
  {
    equipmentId: toEquipmentId('ROBOT-1'),
    name: 'ロボット1',
    lastReceivedAt: '2026-10-09T02:00:00.000Z',
    thresholdMinutes: 3,
  },
];

/** 評価が更新されていない（最終の評価から 15 分以上）時刻にする。 */
function setEvaluationStaleNow(): void {
  vi.setSystemTime(new Date(evaluatedMs + 20 * 60 * 1000));
}

function setNow(offsetSeconds: number): void {
  vi.setSystemTime(new Date(evaluatedMs + offsetSeconds * 1000));
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('テストの前提: 要素がある');
  }
  return value;
}

/** 古い設備の有無を、データの新しさ（STALE）に合わせたダッシュボードの応答。 */
function withFreshness(freshness: 'FRESH' | 'STALE'): ReturnType<typeof dashboard> {
  return dashboard({
    dataFreshness: freshness,
    staleEquipment: freshness === 'STALE' ? staleEquipment : [],
  });
}

describe('データの状態の通知は、「データの情報」の区画の中に、コールアウトとして収める', () => {
  it('データが古い警告・評価が更新されていない警告は、帯の中（本文）にあり、帯の外にはない。role="alert" は、そのまま。古い設備の一覧は、警告の中にある', async () => {
    setEvaluationStaleNow();
    renderApp('/', route(withFreshness('STALE')));

    const band = await bandOf('data-info');
    const body = within(band).getByTestId('band-data-info-body');
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);
    for (const alert of alerts) {
      expect(body.contains(alert)).toBe(true);
    }
    expect(body.contains(screen.getByTestId('evaluation-stale'))).toBe(true);
    expect(screen.getByTestId('evaluation-stale').getAttribute('role')).toBe('alert');
    expect(screen.getByTestId('evaluation-stale').textContent).toContain(
      '評価が更新されていません',
    );
    expect(body.contains(screen.getByTestId('stale-equipment'))).toBe(true);
    expect(body.contains(screen.getByTestId('stale-equipment-details'))).toBe(true);
    // 帯の外には、データの状態の通知がない
    const outside = [
      ...document.querySelectorAll('main [role="alert"], main [role="status"]'),
    ].filter((element) => !band.contains(element));
    expect(outside).toEqual([]);
  });

  it('警告 2 種は、警告の色（notice-warning）のコールアウト（枠・アイコン・背景）。情報 2 種は、情報の色（notice-info）のコールアウト', async () => {
    setEvaluationStaleNow();
    const warn = renderApp('/', route(withFreshness('STALE')));
    const band = await bandOf('data-info');
    const callouts = [...band.querySelectorAll('.data-info-callouts > .notice')];
    // 警告 2 種のあとに、最終のデータ取得・最終の評価の情報のコールアウト（日時と説明）が続く
    expect(callouts.map((callout) => callout.className)).toEqual([
      'notice notice-warning',
      'notice notice-warning',
      'notice notice-info',
      'notice notice-info',
    ]);
    for (const callout of callouts.slice(0, 2)) {
      expect(callout.querySelector('svg[data-icon="status-caution"]')).not.toBeNull();
    }
    for (const callout of callouts.slice(2)) {
      expect(callout.querySelector('svg[data-icon="info"]')).not.toBeNull();
    }
    warn.unmount();

    setNow(60);
    const manual = renderApp(
      '/',
      route(dashboard({ dataFreshness: 'MANUAL', lastReceivedAt: null })),
    );
    const manualCallout = within(await bandOf('data-info')).getByTestId('freshness-manual');
    expect(manualCallout.className).toBe('notice notice-info');
    expect(manualCallout.getAttribute('role')).toBe('status');
    expect(manualCallout.querySelector('svg[data-icon="info"]')).not.toBeNull();
    expect(manualCallout.textContent).toContain('自動取り込みが有効でない');
    expect(within(manualCallout).getByRole('link', { name: 'データ入力へ' })).toBeDefined();
    manual.unmount();

    renderApp('/', route(dashboard({ dataFreshness: 'NONE', lastReceivedAt: null })));
    const none = within(await bandOf('data-info')).getByTestId('freshness-none');
    expect(none.className).toBe('notice notice-info');
    expect(none.getAttribute('role')).toBe('status');
    expect(none.textContent).toContain('データがまだ取り込まれていません');
    expect(within(none).getByRole('link', { name: 'データ入力へ' })).toBeDefined();
    expect(within(none).getByRole('link', { name: '取り込みへ' })).toBeDefined();
  });

  it('区画の本文は、上から、警告 → 情報の通知、最終のデータ取得、最終の評価の順（すべて、同じコールアウトの欄の中）。古い一覧表の `dl`（項目名と説明文）は、ない', async () => {
    setEvaluationStaleNow();
    renderApp('/', route(withFreshness('STALE')));
    const body = within(await bandOf('data-info')).getByTestId('band-data-info-body');

    const callouts = must(body.querySelector('.data-info-callouts'));
    expect([...callouts.children].map((callout) => callout.getAttribute('data-testid'))).toEqual([
      'evaluation-stale',
      'freshness-stale',
      'data-info-note-received',
      'data-info-note-evaluated',
    ]);
    expect(body.querySelector('dl')).toBeNull();
  });

  it('通知がなければ、最終のデータ取得・最終の評価のコールアウトだけを出す（警告・情報の通知は、ない）', async () => {
    renderApp('/', route());
    const body = within(await bandOf('data-info')).getByTestId('band-data-info-body');

    const callouts = must(body.querySelector('.data-info-callouts'));
    expect([...callouts.children].map((callout) => callout.getAttribute('data-testid'))).toEqual([
      'data-info-note-received',
      'data-info-note-evaluated',
    ]);
  });

  it('最終のデータ取得・最終の評価は、項目名と日時（上段）と説明（下段）の、情報のコールアウト。role は付けない（画面の更新で、読み上げさせない）', async () => {
    renderApp('/', route());
    const body = within(await bandOf('data-info')).getByTestId('band-data-info-body');

    const received = within(body).getByTestId('data-info-note-received');
    expect(received.className).toBe('notice notice-info');
    expect(received.getAttribute('role')).toBeNull();
    expect(received.querySelector('svg[data-icon="info"]')).not.toBeNull();
    expect(received.querySelector('.data-info-note-title strong')?.textContent).toBe(
      '最終のデータ取得',
    );
    expect(within(received).getByTestId('data-info-note-received-value').textContent).toBe(
      '2026/10/09 11:55',
    );
    expect(received.textContent).toContain('10 秒ごとに更新');

    const evaluated = within(body).getByTestId('data-info-note-evaluated');
    expect(evaluated.className).toBe('notice notice-info');
    expect(evaluated.getAttribute('role')).toBeNull();
    expect(evaluated.querySelector('.data-info-note-title strong')?.textContent).toBe('最終の評価');
    expect(within(evaluated).getByTestId('data-info-note-evaluated-value').textContent).toBe(
      '2026/10/09 12:00',
    );
    expect(evaluated.textContent).toContain('最大 5 分');
  });

  it('日時は、手動のみの運用では最終の手動入力（まだなければ「まだありません」）、未取得では「未取得」。評価がまだなければ、最終の評価は出さない', async () => {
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
    const manualBody = within(await bandOf('data-info')).getByTestId('band-data-info-body');
    expect(within(manualBody).getByTestId('data-info-note-received-value').textContent).toBe(
      '2026/10/09 11:30',
    );
    manual.unmount();

    const manualEmpty = renderApp(
      '/',
      route(dashboard({ dataFreshness: 'MANUAL', lastReceivedAt: null })),
    );
    expect(
      within(within(await bandOf('data-info')).getByTestId('band-data-info-body')).getByTestId(
        'data-info-note-received-value',
      ).textContent,
    ).toBe('まだありません');
    manualEmpty.unmount();

    const none = renderApp(
      '/',
      route(dashboard({ dataFreshness: 'NONE', lastReceivedAt: null, evaluatedAt: null })),
    );
    const noneBody = within(await bandOf('data-info')).getByTestId('band-data-info-body');
    expect(within(noneBody).getByTestId('data-info-note-received-value').textContent).toBe(
      '未取得',
    );
    expect(within(noneBody).queryByTestId('data-info-note-evaluated')).toBeNull();
    none.unmount();
  });

  it('データが古い警告は、警告の文と、古い設備の名前を、別の行（別の要素）にして、つなげて読めないようにする', async () => {
    setNow(60);
    renderApp('/', route(withFreshness('STALE')));
    const names = await screen.findByTestId('stale-equipment');
    const alert = must(names.closest('[role="alert"]'));

    // 警告の文（「…確認してください」）の要素と、設備の名前（「古い設備: …」）の要素は、別
    const message = must(alert.querySelector('.stale-message'));
    expect(message.textContent).toBe(
      'データが古くなっています。取り込みの状況を確認してください。',
    );
    expect(message.contains(names)).toBe(false);
    expect(names.classList.contains('stale-equipment-names')).toBe(true);
    // 文字としても、区切りの空白がある（「ください古い設備」と、つながらない）
    expect(alert.textContent).toContain('確認してください。 古い設備: 「ロボット1」');
    expect(alert.textContent).not.toContain('確認してください古い設備');
  });
});

describe('見出し行の警告バッジ（アイコン＋短い文言。警告ごと。情報の通知には、付けない）', () => {
  it('データが古いとき、「古いデータあり」のバッジを、見出し行（summary の中）に出す', async () => {
    renderApp('/', route(withFreshness('STALE')));

    const band = await bandOf('data-info');
    const badge = within(band).getByTestId('data-info-badge-stale');
    expect(badge.closest('summary')).not.toBeNull();
    expect(badge.textContent).toBe('古いデータあり');
    expect(badge.querySelector('svg[data-icon="status-caution"]')).not.toBeNull();
    expect(within(band).queryByTestId('data-info-badge-evaluation')).toBeNull();
  });

  it('評価が更新されていないとき、「評価が更新されていない」のバッジを出す。両方の警告があれば、2 つ出す', async () => {
    setEvaluationStaleNow();
    const evaluation = renderApp('/', route());
    const band = await bandOf('data-info');
    const badge = within(band).getByTestId('data-info-badge-evaluation');
    expect(badge.closest('summary')).not.toBeNull();
    expect(badge.textContent).toBe('評価が更新されていない');
    expect(badge.querySelector('svg[data-icon="status-caution"]')).not.toBeNull();
    expect(within(band).queryByTestId('data-info-badge-stale')).toBeNull();
    evaluation.unmount();

    renderApp('/', route(withFreshness('STALE')));
    const both = await bandOf('data-info');
    expect(within(both).getByTestId('data-info-badge-stale')).toBeDefined();
    expect(within(both).getByTestId('data-info-badge-evaluation')).toBeDefined();
  });

  it('手動のみの運用・データが未取得（情報の通知）には、バッジを付けない。警告がなければ、バッジはない', async () => {
    const manual = renderApp(
      '/',
      route(dashboard({ dataFreshness: 'MANUAL', lastReceivedAt: null })),
    );
    let band = await bandOf('data-info');
    expect(band.querySelector('.band-badge')).toBeNull();
    manual.unmount();

    const none = renderApp('/', route(dashboard({ dataFreshness: 'NONE', lastReceivedAt: null })));
    band = await bandOf('data-info');
    expect(band.querySelector('.band-badge')).toBeNull();
    none.unmount();

    renderApp('/', route());
    band = await bandOf('data-info');
    expect(band.querySelector('.band-badge')).toBeNull();
  });
});

describe('見出し行: 見出しと、囲みの「最終のデータ取得 ／ 最終の評価」', () => {
  it('最終のデータ取得・最終の評価は、見出しの隣の囲み（band-meta）の中。囲みは、見出しと同じ見出し行にある', async () => {
    renderApp('/', route());
    const band = await bandOf('data-info');

    const meta = within(band).getByTestId('dashboard-meta');
    expect(meta.classList.contains('band-meta')).toBe(true);
    const summary = must(band.querySelector('summary'));
    expect(summary.contains(meta)).toBe(true);
    expect(summary.querySelector('h2')?.textContent).toBe('データの情報');
    expect(meta.textContent).toContain('最終のデータ取得');
    expect(meta.textContent).toContain('最終の評価');
  });

  it('囲みは枠線と淡い中立の背景、コールアウトは枠線を、既存のトークンで指定する（色の値を、直接は書かない）', () => {
    const css = readFileSync(
      resolve(import.meta.dirname, '../../../src/frontend/styles/viewpoints.css'),
      'utf8',
    );
    const meta = /\.band-meta\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(meta).toMatch(/border:\s*1px solid var\(--color-/);
    expect(meta).toMatch(/background:\s*var\(--color-surface/);
    expect(meta).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
    const callouts = [...css.matchAll(/\.data-info-callouts[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join('\n');
    expect(callouts).toMatch(/border:\s*1px solid var\(--/);
    expect(callouts).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
});

describe('「データの情報」の既定の開閉: 警告があっても、閉じる（警告は、見出し行のバッジで知らせる）', () => {
  it('警告（データが古い・評価が更新されていない）があっても、既定は閉じる。バッジは、閉じた状態でも見出し行にある', async () => {
    const stale = renderApp('/', route(withFreshness('STALE')));
    const staleBand = await bandOf('data-info');
    expect(staleBand.open).toBe(false);
    expect(
      within(staleBand).getByTestId('data-info-badge-stale').closest('summary'),
    ).not.toBeNull();
    stale.unmount();

    setEvaluationStaleNow();
    const evaluation = renderApp('/', route());
    const evaluationBand = await bandOf('data-info');
    expect(evaluationBand.open).toBe(false);
    expect(
      within(evaluationBand).getByTestId('data-info-badge-evaluation').closest('summary'),
    ).not.toBeNull();
    evaluation.unmount();

    setNow(60);
    renderApp('/', route());
    expect((await bandOf('data-info')).open).toBe(false);
  });

  it('情報の通知（手動のみの運用・未取得）だけのときも、閉じたまま（帯を開くと見える）', async () => {
    const manual = renderApp(
      '/',
      route(dashboard({ dataFreshness: 'MANUAL', lastReceivedAt: null })),
    );
    const manualBand = await bandOf('data-info');
    expect(manualBand.open).toBe(false);
    expect(within(manualBand).getByTestId('freshness-manual')).toBeDefined();
    manual.unmount();

    renderApp('/', route(dashboard({ dataFreshness: 'NONE', lastReceivedAt: null })));
    const noneBand = await bandOf('data-info');
    expect(noneBand.open).toBe(false);
    expect(within(noneBand).getByTestId('freshness-none')).toBeDefined();
  });

  it('警告が、自動更新で後から出ても、閉じたまま（バッジで分かる）', async () => {
    let calls = 0;
    let freshness: 'FRESH' | 'STALE' = 'FRESH';
    renderApp('/', {
      'GET /dashboard': () => {
        calls += 1;
        return jsonResponse(withFreshness(freshness));
      },
    });
    const band = await bandOf('data-info');
    expect(band.open).toBe(false);
    expect(within(band).queryByTestId('data-info-badge-stale')).toBeNull();

    freshness = 'STALE';
    await pollOnce(() => calls);

    await waitFor(() => {
      expect(
        within(screen.getByTestId('band-data-info')).getByTestId('data-info-badge-stale'),
      ).toBeDefined();
    });
    expect((await bandOf('data-info')).open).toBe(false);
  });

  it('ユーザーが開いたら、警告が出ても、警告がなくなっても、開いたまま。閉じたら、閉じたまま', async () => {
    let calls = 0;
    let freshness: 'FRESH' | 'STALE' = 'FRESH';
    renderApp('/', {
      'GET /dashboard': () => {
        calls += 1;
        return jsonResponse(withFreshness(freshness));
      },
    });
    const band = await bandOf('data-info');
    toggle(band);
    await waitFor(() => {
      expect(band.open).toBe(true);
    });

    freshness = 'STALE';
    await pollOnce(() => calls);
    expect((await bandOf('data-info')).open).toBe(true);
    freshness = 'FRESH';
    await pollOnce(() => calls);
    expect((await bandOf('data-info')).open).toBe(true);

    toggle(await bandOf('data-info'));
    await waitFor(() => {
      expect(screen.getByTestId<HTMLDetailsElement>('band-data-info').open).toBe(false);
    });
    freshness = 'STALE';
    await pollOnce(() => calls);
    expect((await bandOf('data-info')).open).toBe(false);
  });

  it('期間の切り替え（画面が作り直される間）をはさんでも、閉じたまま（警告のあるデータが来ても）', async () => {
    let release: (() => void) | undefined;
    renderApp('/', {
      'GET /dashboard': (request) => {
        if (request.query.get('periodDays') !== '30') {
          return jsonResponse(withFreshness('FRESH'));
        }
        return new Promise<Response>((resolve) => {
          release = () => {
            resolve(jsonResponse(withFreshness('STALE')));
          };
        });
      },
    });
    expect((await bandOf('data-info')).open).toBe(false);

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '30' } });
    await waitFor(() => {
      expect(screen.queryByTestId('band-data-info')).toBeNull();
    });
    release?.();

    const after = await bandOf('data-info');
    expect(within(after).getByTestId('data-info-badge-stale')).toBeDefined();
    expect(after.open).toBe(false);
  });
});

describe('画面幅 600px 未満（スマートフォン相当）の見出し行（CSS。jsdom は、メディアクエリを評価しないため、CSS の記述を確かめる）', () => {
  const css = readFileSync(
    resolve(import.meta.dirname, '../../../src/frontend/styles/viewpoints.css'),
    'utf8',
  );

  /** `@media (max-width: 599px)` のブロックの中身（波かっこの対応で切り出す）。 */
  function mediaBlock(source: string, query: string): string {
    const start = source.indexOf(query);
    if (start < 0) {
      return '';
    }
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let index = open; index < source.length; index += 1) {
      if (source[index] === '{') {
        depth += 1;
      } else if (source[index] === '}') {
        depth -= 1;
        if (depth === 0) {
          return source.slice(open + 1, index);
        }
      }
    }
    return '';
  }

  it('囲み（最終のデータ取得・最終の評価）は、600px 未満で隠す。警告のバッジは、隠さない', () => {
    const narrow = mediaBlock(css, '@media (max-width: 599px)');
    expect(narrow).toMatch(/\.band-meta\s*\{[^}]*display:\s*none/);
    expect(narrow).not.toContain('.band-badge');
    // 900px の境界では隠さない（900px 以下は、サイドバーが引き出しになり、本文が広い）
    expect(css).not.toMatch(/@media \(max-width: 900px\)\s*\{[^@]*\.band-meta/);
  });
});

describe('操作は、帯の外に、常に表示する', () => {
  it('対象・期間・更新は、帯の外に、常に表示する', async () => {
    renderApp('/', route());

    const band = await bandOf('data-info');
    for (const control of [
      screen.getByLabelText('対象'),
      screen.getByLabelText('期間'),
      screen.getByRole('button', { name: '更新' }),
    ]) {
      expect(band.contains(control)).toBe(false);
    }
  });

  it('ハウスを選ぶ欄の名前（ラベル・読み上げ名）は「対象」（「対象のハウス」ではない）', async () => {
    renderApp('/', route());
    await bandOf('data-info');

    const select = screen.getByLabelText<HTMLSelectElement>('対象');
    expect(select.tagName).toBe('SELECT');
    expect(screen.queryByLabelText('対象のハウス')).toBeNull();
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
