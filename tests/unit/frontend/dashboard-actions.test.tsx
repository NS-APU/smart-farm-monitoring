/**
 * ダッシュボード（SC-02）の「推奨アクション」の帯（ADR-0028 の D-2）の単体テスト（画面に組み込んだ状態）。
 * - 位置: 「データの情報」の下・「収穫の情報」の上（「状態の見かた」は廃止）。ほかの帯と同じく開閉でき（既定は開）、画面の更新・期間の切り替えでも、開閉の状態を保つ
 * - 項目: 全観点（10 観点。「現在」を持たない観点は「期間の評価」だけ）のうち異常・注意のものだけ。観点のアイコン・観点名（観点の詳細へのリンク）・状態バッジ・評価のラベル・「対象: 設備名」・
 *   推奨アクションの文だけ（「対応の結果を記録する」は出さない）。並び順は異常 → 注意、同じ状態の中は表示順
 * - 押す操作: 観点名のリンクは項目全体に広がる（疑似要素）。項目のリンクは、観点名の 1 つだけ
 * - 0 件: 帯は残し、1 行（`actions-empty`）。判定できていない観点（全観点が対象）があれば、同じ行の末尾に、観点名を添える
 * 見た目（stretched link の当たり範囲・色・折り返し）は、CSS の検証が要るため、E2E（UC-01）で確かめる。
 * 現在の時刻は、`vi.setSystemTime`（Date だけを差し替える）で固定する（フィクスチャの最終の評価は、2026-10-09T03:00:00Z）。
 */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import { VIEWPOINTS, type ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointCard } from '@smart-farm/shared/schemas/evaluation';
import {
  card,
  currentResult,
  dashboard,
  harvestInfo,
  jsonResponse,
} from '../../support/frontend.ts';
import { renderApp } from '../../support/management-frontend.ts';

const EVALUATED_AT = '2026-10-09T03:00:00.000Z';
const evaluatedMs = Date.parse(EVALUATED_AT);

const KEY_VIEWPOINT_IDS: readonly ViewpointId[] = ['harvestSpeed', 'environmentalAdaptability'];

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState(null, '', '/');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(evaluatedMs + 60 * 1000));
});

afterEach(() => {
  vi.useRealTimers();
});

interface KeyState {
  readonly long?: EvaluationStatus;
  /** 「現在」の状態。null は、「現在」の評価なし。 */
  readonly current?: EvaluationStatus | null;
  readonly longEquipment?: string | null;
  readonly currentEquipment?: string | null;
}

/**
 * 10 観点のカード（表示順）。状態は、観点ごとに指定する（既定は、期間・現在とも正常。「現在」は重点 2 観点だけが持つ）。
 * 推奨アクションの文は、観点と評価（現在・期間）ごとに違う文にする。
 */
function tenCards(
  states: Partial<Record<ViewpointId, KeyState>> = {},
  extra: Partial<Record<ViewpointId, Partial<ViewpointCard>>> = {},
): ViewpointCard[] {
  return VIEWPOINTS.map((viewpoint) => {
    const isKey = KEY_VIEWPOINT_IDS.includes(viewpoint.id);
    const state = states[viewpoint.id] ?? {};
    const long = state.long ?? 'NORMAL';
    const current = isKey ? (state.current === undefined ? 'NORMAL' : state.current) : null;
    return card({
      viewpointId: viewpoint.id,
      name: viewpoint.name,
      status: long,
      statuses: { short: current, long },
      diagnosticMessage: `${viewpoint.name}: 期間の診断`,
      recommendedAction: `${viewpoint.name}の期間の推奨アクション`,
      worstEquipmentName: state.longEquipment ?? null,
      current:
        current === null
          ? null
          : currentResult({
              status: current,
              diagnosticMessage: `${viewpoint.name}: 現在の診断`,
              recommendedAction: `${viewpoint.name}の現在の推奨アクション`,
              worstEquipmentName: state.currentEquipment ?? null,
            }),
      ...extra[viewpoint.id],
    });
  });
}

const route = (body: ReturnType<typeof dashboard>) => ({
  'GET /dashboard': () => jsonResponse(body),
});

async function band(): Promise<HTMLDetailsElement> {
  return await screen.findByTestId<HTMLDetailsElement>('band-actions');
}

async function item(viewpointId: ViewpointId): Promise<HTMLElement> {
  return await screen.findByTestId(`action-${viewpointId}`);
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('テストの前提: 要素がある');
  }
  return value;
}

function toggle(target: HTMLElement): void {
  const summary = target.querySelector('summary');
  if (summary === null) {
    throw new Error('テストの前提: 帯には、見出し（summary）がある');
  }
  fireEvent.click(summary);
}

describe('位置と見出し・開閉', () => {
  it('見出しの帯「推奨アクション」（h2）が、「データの情報」の下、「収穫の情報」の上、「現在」の上にある（「状態の見かた」はない）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({ harvestSpeed: { long: 'CAUTION' } }),
          harvest: harvestInfo(),
        }),
      ),
    );
    const actions = await band();

    expect(
      within(actions).getByRole('heading', { level: 2, name: '推奨アクション' }),
    ).toBeDefined();
    expect(screen.queryByTestId('status-legend')).toBeNull();
    const ids = ['band-data-info', 'band-actions', 'band-harvest', 'band-current', 'band-period'];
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

  it('既定は開いていて、見出しを押すと閉じ・開く。中身（項目）は、帯の中にある', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ harvestSpeed: { long: 'ERROR' } }) })));
    const actions = await band();
    expect(actions.open).toBe(true);
    expect(within(actions).getByTestId('action-harvestSpeed')).toBeDefined();

    toggle(actions);
    await waitFor(() => {
      expect(actions.open).toBe(false);
    });
    toggle(actions);
    await waitFor(() => {
      expect(actions.open).toBe(true);
    });
  });

  it('画面の更新（約 10 秒の再取得）でも、開閉の状態を保つ', async () => {
    let calls = 0;
    renderApp('/', {
      'GET /dashboard': () => {
        calls += 1;
        return jsonResponse(
          dashboard({ viewpoints: tenCards({ harvestSpeed: { long: 'ERROR' } }) }),
        );
      },
    });
    const actions = await band();
    toggle(actions);
    await waitFor(() => {
      expect(actions.open).toBe(false);
    });

    const before = calls;
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => {
      expect(calls).toBeGreaterThan(before);
    });

    expect((await band()).open).toBe(false);
  });

  it('期間を切り替えて、画面が作り直される間（読み込み中）をはさんでも、開閉の状態を保つ', async () => {
    let release: (() => void) | undefined;
    renderApp('/', {
      'GET /dashboard': (request) => {
        if (request.query.get('periodDays') !== '30') {
          return jsonResponse(
            dashboard({ viewpoints: tenCards({ harvestSpeed: { long: 'ERROR' } }) }),
          );
        }
        return new Promise<Response>((resolve) => {
          release = () => {
            resolve(jsonResponse(dashboard({ periodDays: 30, viewpoints: tenCards() })));
          };
        });
      },
    });
    const actions = await band();
    toggle(actions);
    await waitFor(() => {
      expect(actions.open).toBe(false);
    });

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '30' } });
    await waitFor(() => {
      expect(screen.queryByTestId('band-actions')).toBeNull();
    });
    release?.();

    expect((await band()).open).toBe(false);
  });
});

describe('項目の内容', () => {
  it('異常・注意の観点だけが項目になる（`action-<観点 ID>`）。正常の観点は、項目にならない。「現在」を持たない観点（収穫精度・安全性・満足度など）も、異常・注意なら項目になる', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards(
            {
              harvestSpeed: { long: 'CAUTION' },
              environmentalAdaptability: { current: 'ERROR' },
              harvestAccuracy: { long: 'ERROR' },
              satisfaction: { long: 'CAUTION' },
              // 正常の観点（操作性）は、項目にならない
              operability: { long: 'NORMAL' },
            },
            { safety: { status: 'ERROR', statuses: { short: null, long: 'ERROR' } } },
          ),
        }),
      ),
    );
    const actions = await band();

    const list = within(actions).getByRole('list');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((element) => element.getAttribute('data-testid')),
    ).toEqual([
      'action-harvestAccuracy',
      'action-environmentalAdaptability',
      'action-safety',
      'action-harvestSpeed',
      'action-satisfaction',
    ]);
    expect(screen.queryByTestId('action-operability')).toBeNull();
    expect(screen.queryByTestId('actions-empty')).toBeNull();
  });

  it('満足度の異常は、評価は「期間の評価」で、満足度の推奨アクションの文と観点の詳細へのリンクを持つ項目になる', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ satisfaction: { long: 'ERROR' } }) })));

    const satisfaction = await item('satisfaction');
    expect(satisfaction.className).toContain('status-border-error');
    expect(must(satisfaction.querySelector('.action-item-scope')).textContent).toBe('期間の評価');
    expect(must(satisfaction.querySelector('.action-item-text')).textContent).toBe(
      '満足度の期間の推奨アクション',
    );
    expect(
      within(satisfaction).getByRole('link', { name: '満足度' }).getAttribute('href'),
    ).toContain('satisfaction');
  });

  it('1 行目: 観点のアイコン・観点名・状態バッジ（文字とアイコン）・評価のラベル。2 行目: 推奨アクションの文（「推奨アクション:」の前置きなし）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({ harvestSpeed: { long: 'CAUTION', current: 'ERROR' } }),
        }),
      ),
    );
    const element = await item('harvestSpeed');

    expect(element.querySelector('[data-icon="viewpoint-harvestSpeed"]')).not.toBeNull();
    expect(within(element).getByRole('link', { name: '収穫速度' })).toBeDefined();
    const badge = element.querySelector('.status-badge');
    expect(badge?.textContent).toBe('異常');
    expect(badge?.querySelector('svg')).not.toBeNull();
    // 悪い方（現在: 異常）の評価。ラベルは文字
    expect(within(element).getByText('現在')).toBeDefined();
    expect(within(element).queryByText('期間の評価')).toBeNull();
    const text = within(element).getByText('収穫速度の現在の推奨アクション');
    expect(text.textContent).toBe('収穫速度の現在の推奨アクション');
    expect(element.textContent).not.toContain('推奨アクション:');
    expect(element.textContent).not.toContain('期間の推奨アクション');
  });

  it('1 行目の並びは、状態バッジ → 観点のアイコン → 観点名 → 評価のラベル → 「対象: 設備名」。評価のラベルは、「主要」と同じ丸いタグ（`.tag`）で、「現在」「期間の評価」とも同じ見た目', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: { long: 'CAUTION', current: 'ERROR', currentEquipment: 'ロボット1' },
            environmentalAdaptability: { long: 'ERROR', current: 'NORMAL' },
          }),
        }),
      ),
    );
    const speed = await item('harvestSpeed');
    const head = must(speed.querySelector('.action-item-head'));
    const parts = [
      must(head.querySelector('.status-badge')),
      must(head.querySelector('[data-icon="viewpoint-harvestSpeed"]')),
      within(head as HTMLElement).getByRole('link', { name: '収穫速度' }),
      must(head.querySelector('.action-item-scope')),
      must(head.querySelector('.action-item-target')),
    ];
    for (const [index, part] of parts.entries()) {
      const next = parts[index + 1];
      if (next !== undefined) {
        expect(
          part.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
          `${String(index)} の後ろに ${String(index + 1)}`,
        ).toBeTruthy();
      }
    }
    // 状態バッジが、先頭の要素
    expect(head.firstElementChild).toBe(parts[0]);

    // 評価のラベルは、丸いタグ。「現在」（収穫速度）も「期間の評価」（環境適応性）も、同じクラス
    const currentTag = must(speed.querySelector('.action-item-scope'));
    expect(currentTag.classList.contains('tag')).toBe(true);
    expect(currentTag.textContent).toBe('現在');
    const environment = await item('environmentalAdaptability');
    const periodTag = must(environment.querySelector('.action-item-scope'));
    expect(periodTag.classList.contains('tag')).toBe(true);
    expect(periodTag.textContent).toBe('期間の評価');
    expect(periodTag.className).toBe(currentTag.className);
  });

  it('古いデータで判定した「現在」の項目には、評価のラベルのあとに、タグ「古いデータ」を添える。新しい「現在」・「期間の評価」の項目には、付けない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards(
            {
              harvestSpeed: { long: 'NORMAL', current: 'CAUTION' },
              environmentalAdaptability: { long: 'ERROR', current: 'NORMAL' },
            },
            {
              harvestSpeed: {
                current: currentResult({
                  status: 'CAUTION',
                  recommendedAction: '収穫速度の現在の推奨アクション',
                  basisStale: true,
                  basisObservedAt: '2026-10-09T02:00:00.000Z',
                }),
              },
            },
          ),
        }),
      ),
    );

    const stale = await item('harvestSpeed');
    const tag = within(stale).getByTestId('action-harvestSpeed-stale-tag');
    expect(tag.textContent).toBe('古いデータ');
    expect(tag.classList.contains('tag')).toBe(true);
    const head = must(stale.querySelector('.action-item-head'));
    // 評価のラベルのあとに続く
    expect(
      must(head.querySelector('.action-item-scope')).compareDocumentPosition(tag) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // 「期間の評価」の項目には、付けない
    const period = await item('environmentalAdaptability');
    expect(within(period).queryByTestId('action-environmentalAdaptability-stale-tag')).toBeNull();
    expect(within(period).getByText('期間の評価')).toBeDefined();
  });

  it('「期間の評価」のほうが悪いときは、期間の評価のラベルと推奨アクション。同じ悪さなら、「現在」', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            environmentalAdaptability: { long: 'ERROR', current: 'CAUTION' },
            harvestSpeed: { long: 'CAUTION', current: 'CAUTION' },
          }),
        }),
      ),
    );

    const environment = await item('environmentalAdaptability');
    expect(within(environment).getByText('期間の評価')).toBeDefined();
    expect(within(environment).getByText('環境適応性の期間の推奨アクション')).toBeDefined();
    expect(environment.querySelector('.status-badge')?.textContent).toBe('異常');
    const speed = await item('harvestSpeed');
    expect(within(speed).getByText('現在')).toBeDefined();
    expect(within(speed).getByText('収穫速度の現在の推奨アクション')).toBeDefined();
    expect(speed.querySelector('.status-badge')?.textContent).toBe('注意');
  });

  it('「不明」の評価は選ばない（不明の「現在」があっても、注意の「期間の評価」を示す）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({ harvestSpeed: { long: 'CAUTION', current: 'UNKNOWN' } }),
        }),
      ),
    );
    const element = await item('harvestSpeed');

    expect(within(element).getByText('期間の評価')).toBeDefined();
    expect(element.querySelector('.status-badge')?.textContent).toBe('注意');
  });

  it('「対象: 設備名」は、設備名があるときだけ。選んだ評価の設備名（現在は current、期間は card）を示す', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              long: 'CAUTION',
              current: 'ERROR',
              currentEquipment: '収穫ロボット2',
              longEquipment: '収穫ロボット1',
            },
            environmentalAdaptability: {
              long: 'ERROR',
              current: 'CAUTION',
              currentEquipment: '収穫ロボット2',
              longEquipment: '収穫ロボット1',
            },
          }),
        }),
      ),
    );

    expect((await item('harvestSpeed')).textContent).toContain('対象: 収穫ロボット2');
    const environment = await item('environmentalAdaptability');
    expect(environment.textContent).toContain('対象: 収穫ロボット1');
    expect(environment.textContent).not.toContain('収穫ロボット2');
  });

  it('設備名の項目がない（古いサーバーの応答。undefined）ときも、壊れず、「対象」を示さない', async () => {
    const cards = tenCards({ harvestSpeed: { long: 'CAUTION' } });
    const target = cards.find((item) => item.viewpointId === 'harvestSpeed');
    if (target === undefined) {
      throw new Error('テストの前提');
    }
    delete target.worstEquipmentName;
    if (target.current !== null) {
      delete target.current.worstEquipmentName;
    }
    renderApp('/', route(dashboard({ viewpoints: cards })));

    expect((await item('harvestSpeed')).textContent).not.toContain('対象:');
  });

  it('10 観点すべてが異常なら、10 項目が出る（上限なし。表示順）', async () => {
    const all = Object.fromEntries(
      VIEWPOINTS.map((viewpoint) => [viewpoint.id, { long: 'ERROR' as const }]),
    );
    renderApp('/', route(dashboard({ viewpoints: tenCards(all) })));
    const actions = await band();

    expect(
      within(actions)
        .getAllByRole('listitem')
        .map((element) => element.getAttribute('data-testid')),
    ).toEqual(VIEWPOINTS.map((viewpoint) => `action-${viewpoint.id}`));
  });

  it('並び順: 異常 → 注意。2 観点とも出る（上限なし）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: { long: 'CAUTION' },
            environmentalAdaptability: { long: 'ERROR' },
          }),
        }),
      ),
    );
    const actions = await band();

    expect(
      within(actions)
        .getAllByRole('listitem')
        .map((element) => element.getAttribute('data-testid')),
    ).toEqual(['action-environmentalAdaptability', 'action-harvestSpeed']);
  });

  it('並び順: 同じ状態の中は、表示順（収穫速度 → 環境適応性）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: { long: 'CAUTION' },
            environmentalAdaptability: { long: 'CAUTION' },
          }),
        }),
      ),
    );
    const actions = await band();

    expect(
      within(actions)
        .getAllByRole('listitem')
        .map((element) => element.getAttribute('data-testid')),
    ).toEqual(['action-harvestSpeed', 'action-environmentalAdaptability']);
  });
});

describe('押す操作', () => {
  it('観点名のリンクは、観点の詳細（ドロワー）へ。カードと同じ行き先（期間を選んでいれば、期間つき）', async () => {
    renderApp(
      '/?periodDays=30',
      route(
        dashboard({ periodDays: 30, viewpoints: tenCards({ harvestSpeed: { long: 'ERROR' } }) }),
      ),
    );
    const element = await item('harvestSpeed');

    const link = within(element).getByRole('link', { name: '収穫速度' });
    expect(link.getAttribute('href')).toBe('/?viewpoint=harvestSpeed&periodDays=30');
    fireEvent.click(link);
    await waitFor(() => {
      expect(window.location.search).toContain('viewpoint=harvestSpeed');
    });
  });

  it('「対応の結果を記録する」は、項目にない。項目のリンクは、観点名の 1 つだけ（リンクの入れ子もない）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ harvestSpeed: { long: 'ERROR' } }) })));
    const element = await item('harvestSpeed');

    expect(within(element).queryByRole('link', { name: '対応の結果を記録する' })).toBeNull();
    expect(within(element).queryByText(/対応の結果を記録する/)).toBeNull();
    expect(element.querySelector('.action-item-record')).toBeNull();
    expect(element.querySelector('a[href^="/data-entry"]')).toBeNull();
    expect(element.querySelectorAll('a a')).toHaveLength(0);
    // 項目全体を押せるようにするのは、観点名のリンクの疑似要素（CSS。リンク自体は、観点名の 1 つ）
    expect(within(element).getAllByRole('link')).toHaveLength(1);
  });

  it('項目の中身は、1 行目（アイコン・観点名・状態バッジ・評価のラベル・設備名）と、推奨アクションの文だけ', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ harvestSpeed: { long: 'ERROR' } }) })));
    const element = await item('harvestSpeed');

    expect([...element.children].map((child) => child.className)).toEqual([
      'action-item-head',
      'action-item-text',
    ]);
  });

  it('Tab の順（DOM の順）は、観点名の順。項目をまたいでも、項目ごとに観点名のリンクだけ', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: { long: 'ERROR' },
            environmentalAdaptability: { long: 'CAUTION' },
          }),
        }),
      ),
    );
    const actions = await band();

    const links = within(actions)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(links).toEqual(['収穫速度', '環境適応性']);
  });

  it('項目の左の線・塗りは、状態の色の既存のクラス（status-border-*）。異常・注意の項目に付く', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: { long: 'ERROR' },
            environmentalAdaptability: { long: 'CAUTION' },
          }),
        }),
      ),
    );

    expect((await item('harvestSpeed')).className).toContain('status-border-error');
    expect((await item('environmentalAdaptability')).className).toContain('status-border-caution');
  });
});

describe('0 件のとき', () => {
  it('帯は残し、アイコン付きの 1 行「対応が必要な観点はありません」を示す（項目はない）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const actions = await band();

    const empty = within(actions).getByTestId('actions-empty');
    expect(empty.textContent).toBe('対応が必要な観点はありません。');
    expect(empty.querySelector('[data-icon="check"]')).not.toBeNull();
    expect(within(actions).queryAllByRole('listitem')).toHaveLength(0);
    expect(
      within(actions).getByRole('heading', { level: 2, name: '推奨アクション' }),
    ).toBeDefined();
  });

  it('判定できていない観点（期間・現在とも不明、または評価前。「現在」を持たない観点は、期間が不明）があれば、同じ 1 行の末尾に、観点名を「・」でつないで添える', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: { long: 'UNKNOWN', current: 'UNKNOWN' },
            environmentalAdaptability: { long: 'UNKNOWN', current: null },
            // 「現在」を持たない観点も、期間の評価が不明なら、添える（表示順）
            harvestAccuracy: { long: 'UNKNOWN' },
            satisfaction: { long: 'UNKNOWN' },
          }),
        }),
      ),
    );

    const empty = await screen.findByTestId('actions-empty');
    expect(empty.textContent).toBe(
      '対応が必要な観点はありません（判定できていない観点: 収穫精度・収穫速度・環境適応性・満足度）。',
    );
    // 不明の観点があるときは、「問題なし」を思わせるチェックでなく、中立の情報のアイコン
    expect(empty.querySelector('[data-icon="info"]')).not.toBeNull();
    expect(empty.querySelector('[data-icon="check"]')).toBeNull();
    expect(screen.queryByTestId('action-harvestSpeed')).toBeNull();
  });

  it('正常な観点は、添えない。正常と不明が混ざるときは、不明の観点だけ', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({ environmentalAdaptability: { long: 'UNKNOWN', current: null } }),
        }),
      ),
    );

    const empty = await screen.findByTestId('actions-empty');
    expect(empty.textContent).toBe(
      '対応が必要な観点はありません（判定できていない観点: 環境適応性）。',
    );
  });

  it('項目があるときは、0 件の行も、不明の観点の添え書きも出さない（不明の観点は、項目にしない）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            environmentalAdaptability: { long: 'ERROR' },
            harvestSpeed: { long: 'UNKNOWN', current: null },
          }),
        }),
      ),
    );
    const actions = await band();

    expect(within(actions).queryByTestId('actions-empty')).toBeNull();
    expect(actions.textContent).not.toContain('判定できていない観点');
    expect(within(actions).queryByTestId('action-harvestSpeed')).toBeNull();
  });
});

describe('「現在」「期間の評価」のカードには、推奨アクションを出さない（推奨アクションは、帯と観点の詳細で読む）', () => {
  it('帯の項目の推奨アクションの文は、カードの中にはない（異常のカードでも）', async () => {
    renderApp(
      '/',
      route(
        dashboard({ viewpoints: tenCards({ harvestSpeed: { long: 'ERROR', current: 'ERROR' } }) }),
      ),
    );
    await band();

    const text = '収穫速度の現在の推奨アクション';
    expect(within(screen.getByTestId('band-actions')).getByText(text)).toBeDefined();
    expect(within(screen.getByTestId('current-harvestSpeed')).queryByText(text)).toBeNull();
    expect(
      within(screen.getByTestId('period-harvestSpeed')).queryByText(
        '収穫速度の期間の推奨アクション',
      ),
    ).toBeNull();
    // 帯の外には、推奨アクションの文がない（帯だけが示す）
    expect(screen.getAllByText(text)).toHaveLength(1);
  });
});
