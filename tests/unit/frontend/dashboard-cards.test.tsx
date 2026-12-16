/**
 * ダッシュボード（SC-02）の「現在」「期間の評価」セクションと、観点のカード（ADR-0028 の D-1・D-2）の単体テスト。
 * - 「現在」セクション: 重点 2 観点（収穫速度 → 環境適応性。収穫精度は、「現在」を持たない）の大きなカード。「期間の評価」セクション: 10 観点すべての小さなカード（表示順）
 * - カードの枠の色は、そのカードの評価の状態（以前の「悪い方」の合成は、やめた）。バッジの文字・アイコンも示す
 * - カードに、診断メッセージ・推奨アクション・「対応の結果を記録する」は出さない（異常・注意のカードでも）。不明は理由 1 行（データ不足のときだけ案内）
 * - 各メトリクスは、小さなカード（ミニカード。指標名と右上のヘルプヒント、判定の印・値・単位）
 * - 判定の対象期間は、「期間の評価」の見出しに示す（カードごとには示さない）
 * - 観点別の状態の表は、廃止した
 * 現在の時刻は、`vi.setSystemTime`（Date だけを差し替える）で固定する（フィクスチャの最終の評価は、2026-10-09T03:00:00Z）。
 */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import { VIEWPOINTS, type ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointCard } from '@smart-farm/shared/schemas/evaluation';
import { card, currentResult, dashboard, jsonResponse } from '../../support/frontend.ts';
import { renderApp } from '../../support/management-frontend.ts';

const EVALUATED_AT = '2026-10-09T03:00:00.000Z';
const evaluatedMs = Date.parse(EVALUATED_AT);

/** 重点 2 観点（「現在」のカードを持つ観点。表示順）。 */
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

/** 10 観点のカード（表示順）。観点ごとに、上書きを渡せる（指定しない観点は、正常。重点 2 観点は、「現在」も正常）。 */
function tenCards(
  overrides: Partial<Record<ViewpointId, Partial<ViewpointCard>>> = {},
): ViewpointCard[] {
  return VIEWPOINTS.map((viewpoint) => {
    const own = overrides[viewpoint.id] ?? {};
    const isKey = KEY_VIEWPOINT_IDS.includes(viewpoint.id);
    return card({
      viewpointId: viewpoint.id,
      name: viewpoint.name,
      diagnosticMessage: `${viewpoint.name}: 期間の診断`,
      recommendedAction: `${viewpoint.name}の期間の推奨アクション`,
      current: isKey
        ? currentResult({
            diagnosticMessage: `${viewpoint.name}: 現在の診断`,
            recommendedAction: `${viewpoint.name}の現在の推奨アクション`,
          })
        : null,
      ...own,
    });
  });
}

/** 期間の評価の状態を指定したカードの上書き（`statuses.long` と、悪い方の `status` を、そろえる）。 */
function periodStatus(status: EvaluationStatus): Partial<ViewpointCard> {
  return { status, statuses: { short: null, long: status } };
}

/** 存在を前提とする要素を取り出す（なければ、テストを失敗させる）。 */
function must<T>(value: T | null): T {
  if (value === null) {
    throw new Error('テストの前提: 要素がある');
  }
  return value;
}

/** 配列の n 番目の要素を取り出す（なければ、テストを失敗させる）。 */
function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new Error('テストの前提: 要素がある');
  }
  return item;
}

const route = (body: ReturnType<typeof dashboard>) => ({
  'GET /dashboard': () => jsonResponse(body),
});

async function currentCard(id: string): Promise<HTMLElement> {
  return await screen.findByTestId(`current-${id}`);
}

async function periodCard(id: string): Promise<HTMLElement> {
  return await screen.findByTestId(`period-${id}`);
}

describe('「現在」セクション（重点 2 観点の大きなカード）', () => {
  it('見出しの帯「現在」に、重点 2 観点のカードが、収穫速度 → 環境適応性の順に並ぶ（収穫精度・ほかの観点のカードはない）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));

    const band = await screen.findByTestId('band-current');
    expect(within(band).getByRole('heading', { level: 2, name: '現在' })).toBeDefined();
    const cards = Array.from(band.querySelectorAll('li.current-card'));
    expect(cards.map((element) => element.getAttribute('data-testid'))).toEqual(
      KEY_VIEWPOINT_IDS.map((id) => `current-${id}`),
    );
    expect(band.querySelectorAll('.viewpoint-card')).toHaveLength(0);
    // 大きなカードの列（広い幅で 2 列）は、「期間の評価」の列と別のクラス
    expect(band.querySelector('ul.current-cards')).not.toBeNull();
    expect(screen.queryByTestId('current-harvestAccuracy')).toBeNull();
  });

  it('API が、収穫精度の「現在」（以前に保存した結果）を返しても、「現在」のカードは作らない（「期間の評価」のカードには、収穫精度が出る）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestAccuracy: {
              current: currentResult({
                status: 'ERROR',
                diagnosticMessage: '収穫精度: 異常（以前の短期の結果）',
              }),
            },
          }),
        }),
      ),
    );

    await screen.findByTestId('band-current');
    expect(screen.queryByTestId('current-harvestAccuracy')).toBeNull();
    expect(screen.queryByText('収穫精度: 異常（以前の短期の結果）')).toBeNull();
    expect(await periodCard('harvestAccuracy')).toBeDefined();
  });

  it('カードの上から、見出し行（アイコン・観点名のリンク・状態のバッジ）→ 基準の小見出し → 主要な指標の順に並び、「重点」のラベルはない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const element = await currentCard('harvestSpeed');

    const head = element.querySelector('.card-head');
    expect(head).not.toBeNull();
    expect(within(head as HTMLElement).getByRole('heading', { level: 3 }).textContent).toBe(
      '収穫速度',
    );
    expect(within(element).getAllByRole('link')).toHaveLength(1);
    expect(within(head as HTMLElement).getByText('正常')).toBeDefined();
    expect(head?.querySelector('.key-label')).toBeNull();
    const basis = within(element).getByTestId('current-harvestSpeed-basis');
    expect(basis.textContent).toBe('最新の値');
    const metrics = element.querySelector('dl.metrics');
    expect(metrics).not.toBeNull();
    // 並び順: 見出し行 → 基準の小見出し → 指標
    expect(head?.compareDocumentPosition(basis)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(basis.compareDocumentPosition(must(metrics))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('基準の小見出しは、「最新の値（HH:mm の記録）」（日本時間。時刻がなければ「最新の値」）。見出し行の外に、「現在 ─」の接頭は付けない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              current: currentResult({ basisObservedAt: '2026-10-09T03:05:00.000Z' }),
            },
            environmentalAdaptability: { current: currentResult({ basisObservedAt: null }) },
          }),
        }),
      ),
    );
    await currentCard('harvestSpeed');

    expect(screen.getByTestId('current-harvestSpeed-basis').textContent).toBe(
      '最新の値（12:05 の記録）',
    );
    expect(screen.getByTestId('current-environmentalAdaptability-basis').textContent).toBe(
      '最新の値',
    );
  });

  it('主要な指標は、値（数値）と単位を別の要素にし（値を大きく、単位・ラベルを小さく）、判定の印をアイコンと文字で値の横に示す。ステータスコードは名前と印', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              current: currentResult({
                metrics: { averageSecondsPerFruit: 72, travelStoppedRatePercent: 2 },
                metricStatuses: { averageSecondsPerFruit: 'CAUTION' },
                statusDetail: { code: 'FALLEN', name: '転倒（姿勢異常）', category: 'ERROR' },
              }),
            },
          }),
        }),
      ),
    );
    const element = await currentCard('harvestSpeed');

    const value = element.querySelector('dd .metric-number');
    expect(value?.textContent).toBe('72.0');
    expect(value?.nextElementSibling?.className).toContain('metric-unit');
    expect(value?.nextElementSibling?.textContent).toBe('秒/果実');
    const dd = value?.closest('dd');
    expect(dd?.className).toContain('metric-caution');
    expect(dd?.textContent).toContain('注意');
    const status = within(element).getByText('転倒（姿勢異常）').closest('dd');
    expect(status?.className).toContain('metric-error');
    expect(status?.textContent).toContain('異常');
  });

  it('各メトリクスは、ミニカード（`div.metric-card`）。上段（dt）に指標名（左）とヘルプヒント（右上）、下段（dd）に判定の印・値・単位。ステータスコードも同じ形', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              current: currentResult({
                metrics: { averageSecondsPerFruit: 72, travelStoppedRatePercent: 2 },
                metricStatuses: { averageSecondsPerFruit: 'CAUTION' },
                statusDetail: { code: 'FALLEN', name: '転倒（姿勢異常）', category: 'ERROR' },
              }),
            },
          }),
        }),
      ),
    );
    const element = await currentCard('harvestSpeed');

    const list = must(element.querySelector('dl.metrics'));
    // ミニカードは、dl の直下。指標 2 つ + ステータスコード 1 つ
    const miniCards = Array.from(list.children);
    expect(miniCards).toHaveLength(3);
    for (const mini of miniCards) {
      expect(mini.tagName).toBe('DIV');
      expect(mini.className).toContain('metric-card');
      // 上段（dt）→ 下段（dd）の順。dt の中は、指標名（span）→ ヘルプヒント（あるときだけ。右端）
      const [head, body] = Array.from(mini.children);
      expect(head?.tagName).toBe('DT');
      expect(head?.className).toContain('metric-card-head');
      expect(head?.firstElementChild?.className).toContain('metric-card-name');
      expect(body?.tagName).toBe('DD');
      expect(mini.children).toHaveLength(2);
    }
    const first = nth(miniCards, 0);
    expect(first.querySelector('.metric-card-name')?.textContent).toBe('平均処理時間');
    // ヘルプヒントは、上段の最後（右上）。下段（値）の中にはない
    const head = must(first.querySelector('dt'));
    expect(head.lastElementChild?.getAttribute('data-testid')).toBe('help-hint');
    expect(first.querySelector('dd [data-testid="help-hint"]')).toBeNull();
    // 判定の印（アイコン）→ 値 → 単位の順
    const body = must(first.querySelector('dd'));
    expect(body.firstElementChild?.className).toContain('metric-mark');
    expect(body.querySelector('.metric-reading')?.textContent).toBe('72.0秒/果実');
    // ステータスコード: 指標名「ステータス」の下段に、印と名前
    const statusMini = nth(miniCards, 2);
    expect(statusMini.querySelector('.metric-card-name')?.textContent).toBe('ステータス');
    expect(statusMini.querySelector('dd .metric-mark')).not.toBeNull();
    expect(statusMini.querySelector('dd .metric-name')?.textContent).toBe('転倒（姿勢異常）');
  });

  it('判定の印のない値（指標の判定がない）・「—」・単位のない値も、同じミニカードで示す（印と単位の要素は作らない）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              current: currentResult({
                metrics: { averageSecondsPerFruit: null, travelStoppedRatePercent: 2 },
                metricStatuses: {},
              }),
            },
          }),
        }),
      ),
    );
    const element = await currentCard('harvestSpeed');

    const miniCards = Array.from(must(element.querySelector('dl.metrics')).children);
    expect(miniCards).toHaveLength(2);
    const empty = nth(miniCards, 0);
    expect(empty.querySelector('.metric-number')?.textContent).toBe('—');
    expect(empty.querySelector('.metric-unit')).toBeNull();
    expect(empty.querySelector('.metric-mark')).toBeNull();
    expect(empty.querySelector('dd')?.className).toContain('metric-none');
  });

  it('「期間の評価」のカードも、同じミニカード（ダッシュボードのカードの両方が対象）。観点の詳細の指標の表は、変えない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const element = await periodCard('safety');

    const miniCards = element.querySelectorAll('dl.metrics > div.metric-card');
    expect(miniCards.length).toBeGreaterThan(0);
    for (const mini of miniCards) {
      expect(mini.querySelector(':scope > dt.metric-card-head > .metric-card-name')).not.toBeNull();
    }
  });

  it('評価の時刻（分まで）と、カスタムの判断基準の注記を、小さな行で示す', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              current: currentResult({
                evaluatedAt: '2026-10-09T03:04:00.000Z',
                isCustomCriteria: true,
              }),
            },
          }),
        }),
      ),
    );
    const element = await currentCard('harvestSpeed');

    expect(within(element).getByTestId('current-harvestSpeed-evaluated-at').textContent).toBe(
      '評価: 2026/10/09 12:04',
    );
    expect(element.querySelector('.custom-criteria')?.textContent).toBe('カスタムの判断基準');
    const plain = await currentCard('environmentalAdaptability');
    expect(plain.querySelector('.custom-criteria')).toBeNull();
  });

  it('「現在」の評価がまだない重点観点（current が null）も、カードを示す。状態は不明で、「まだ評価されていません」を 1 行示す', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ harvestSpeed: { current: null } }) })));
    const element = await currentCard('harvestSpeed');

    expect(within(element).getByText('不明')).toBeDefined();
    expect(element.className).toContain('status-border-unknown');
    expect(within(element).getByText('まだ評価されていません。')).toBeDefined();
    // 評価がないため、診断・推奨アクション・記録のリンクは、ない
    expect(element.querySelector('.action')).toBeNull();
    expect(within(element).queryByText('対応の結果を記録する')).toBeNull();
  });

  it('カードが 1 枚もない重点観点（API が返さない観点）のカードは、作らない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards().filter((item) => item.viewpointId !== 'harvestSpeed'),
        }),
      ),
    );
    await currentCard('environmentalAdaptability');

    expect(screen.queryByTestId('current-harvestSpeed')).toBeNull();
  });
});

describe('古いデータで判定した「現在」: 注記とタグ「古いデータ」を示す（判定は、新しい値と同じ）', () => {
  const STALE_NOTE =
    'この値は 11:00 の記録です（古いデータのため、設備の今の状態と違う可能性があります）。';

  /** 古いデータで判定した「現在」: 状態は判定した状態（注意）。値は、本日の最新の記録（11:00 JST）。判定の印も付く。 */
  function staleCurrent(overrides: Parameters<typeof currentResult>[0] = {}) {
    return currentResult({
      status: 'CAUTION',
      metrics: { averageSecondsPerFruit: 36, travelStoppedRatePercent: 4 },
      metricStatuses: { averageSecondsPerFruit: 'CAUTION' },
      basisObservedAt: '2026-10-09T02:00:00.000Z',
      basisStale: true,
      ...overrides,
    });
  }

  it('判定した状態と判定の印を示し、見出し行（状態バッジの隣）にタグ「古いデータ」、値の近く（指標の一覧の直後）に計測時刻と古いデータである旨の注記を示す', async () => {
    renderApp(
      '/',
      route(dashboard({ viewpoints: tenCards({ harvestSpeed: { current: staleCurrent() } }) })),
    );
    const element = await currentCard('harvestSpeed');

    // 状態は、判定した状態（注意）。判定の印も付く
    expect(must(element.querySelector('.status-badge')).textContent).toBe('注意');
    expect(element.className).toContain('status-border-caution');
    expect(element.querySelectorAll('.metric-mark')).toHaveLength(1);
    // タグ「古いデータ」: 見出し行の中、状態バッジの隣（文字のタグ。`.tag`）
    const tag = within(element).getByTestId('current-harvestSpeed-stale-tag');
    expect(tag.textContent).toBe('古いデータ');
    expect(tag.classList.contains('tag')).toBe(true);
    const head = must(element.querySelector('.card-head'));
    expect(head.contains(tag)).toBe(true);
    expect(
      must(head.querySelector('.status-badge')).compareDocumentPosition(tag) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // 注記: 指標の一覧の直後
    const note = within(element).getByTestId('current-harvestSpeed-stale-note');
    expect(note.textContent).toBe(STALE_NOTE);
    const metrics = must(element.querySelector('dl.metrics'));
    expect(metrics.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // 小見出しにも、使った記録の時刻を示す（これまでどおり）
    expect(screen.getByTestId('current-harvestSpeed-basis').textContent).toBe(
      '最新の値（11:00 の記録）',
    );
  });

  it('古くない「現在」（項目がない以前の保存・false）には、注記もタグも示さない。判定の印は、これまでどおり', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: { current: staleCurrent({ basisStale: false }) },
            environmentalAdaptability: {
              current: currentResult({
                metrics: { temperatureCelsius: 22 },
                metricStatuses: { temperatureCelsius: 'NORMAL' },
                basisObservedAt: '2026-10-09T02:59:00.000Z',
              }),
            },
          }),
        }),
      ),
    );

    for (const id of ['harvestSpeed', 'environmentalAdaptability'] as const) {
      const element = await currentCard(id);
      expect(within(element).queryByTestId(`current-${id}-stale-note`)).toBeNull();
      expect(within(element).queryByTestId(`current-${id}-stale-tag`)).toBeNull();
    }
    expect(
      (await currentCard('environmentalAdaptability')).querySelectorAll('.metric-mark'),
    ).toHaveLength(1);
  });

  it('値がない「不明」（本日の記録がない）には、注記もタグも示さない。不明の理由の 1 行だけで、データ入力・取り込みの案内（メッセージとリンク）は示さない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              current: currentResult({
                status: 'UNKNOWN',
                metrics: { averageSecondsPerFruit: null, travelStoppedRatePercent: null },
                metricStatuses: {},
                diagnosticMessage: '収穫速度: データ不足のため評価できません。',
                unknownReason: 'DATA_SHORTAGE',
                basisObservedAt: null,
                basisStale: false,
              }),
            },
          }),
        }),
      ),
    );
    const element = await currentCard('harvestSpeed');

    expect(within(element).queryByTestId('current-harvestSpeed-stale-note')).toBeNull();
    expect(within(element).queryByTestId('current-harvestSpeed-stale-tag')).toBeNull();
    expect(element.querySelectorAll('dd .metric-number')[0]?.textContent).toBe('—');
    expect(must(element.querySelector('.diagnostic')).textContent).toContain(
      'データ不足のため評価できません',
    );
    expect(element.querySelector('.card-guide')).toBeNull();
    expect(element.textContent).not.toContain('データ入力・取り込みを確認する');
    expect(within(element).queryByRole('link', { name: 'データ入力へ' })).toBeNull();
    expect(within(element).queryByRole('link', { name: '取り込みへ' })).toBeNull();
  });

  it('「現在」の評価がまだない重点観点のカードにも、データ入力・取り込みの案内は示さない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ harvestSpeed: { current: null } }) })));
    const element = await currentCard('harvestSpeed');

    expect(element.querySelector('.diagnostic')?.textContent).toBe('まだ評価されていません。');
    expect(element.querySelector('.card-guide')).toBeNull();
    expect(within(element).queryByRole('link', { name: 'データ入力へ' })).toBeNull();
  });

  it('「期間の評価」のカードには、注記もタグも示さない（「現在」だけ）', async () => {
    renderApp(
      '/',
      route(dashboard({ viewpoints: tenCards({ harvestSpeed: { current: staleCurrent() } }) })),
    );
    await currentCard('harvestSpeed');

    expect(screen.queryByTestId('period-harvestSpeed-stale-note')).toBeNull();
    expect(screen.queryByTestId('period-harvestSpeed-stale-tag')).toBeNull();
    expect(document.querySelectorAll('.card-stale-note')).toHaveLength(1);
    // タグは、「現在」のカードの見出し行にだけある（「期間の評価」の帯には、ない。推奨アクションの帯の項目にも、別に付く）
    expect(
      must(await screen.findByTestId('band-current')).querySelectorAll('.stale-data-tag'),
    ).toHaveLength(1);
    expect(
      must(await screen.findByTestId('band-period')).querySelectorAll('.stale-data-tag'),
    ).toHaveLength(0);
  });
});

describe('「期間の評価」セクション（10 観点の小さなカード）', () => {
  it('見出しの帯「期間の評価」に、10 観点のカードが、表示順に並ぶ', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));

    const band = await screen.findByTestId('band-period');
    const cards = Array.from(band.querySelectorAll('li.viewpoint-card'));
    expect(cards.map((element) => element.getAttribute('data-testid'))).toEqual(
      VIEWPOINTS.map((viewpoint) => `period-${viewpoint.id}`),
    );
    expect(band.querySelectorAll('li.current-card')).toHaveLength(0);
    expect(band.querySelector('ul.viewpoint-cards')).not.toBeNull();
  });

  it('「重点」のラベルは、どのカードにもない（「期間の評価」の重点 2 観点のカードにも付けない）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-period');

    expect(document.querySelectorAll('.key-label')).toHaveLength(0);
    for (const id of KEY_VIEWPOINT_IDS) {
      expect(within(await periodCard(id)).queryByText('重点')).toBeNull();
      expect(within(await currentCard(id)).queryByText('重点')).toBeNull();
    }
    expect(within(await periodCard('safety')).queryByText('重点')).toBeNull();
  });

  it('基準の小見出しは、「期間の評価」のカードには、ない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-period');

    expect(screen.queryByTestId('period-harvestSpeed-basis')).toBeNull();
    expect(document.querySelectorAll('.viewpoint-card .card-basis')).toHaveLength(0);
  });

  it('カードの上から、見出し行（アイコン・観点名のリンク・状態のバッジ）→ 主要な指標 → 評価の時刻（分まで）。観点名のリンクは、詳細のドロワーを開く 1 つだけ', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const element = await periodCard('safety');

    const links = within(element).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('/?viewpoint=safety');
    expect(
      within(element)
        .getByRole('heading', { level: 3 })
        .contains(links[0] ?? null),
    ).toBe(true);
    expect(element.querySelector('.card-head .status-badge')?.textContent).toContain('正常');
    expect(element.querySelector('dl.metrics')).not.toBeNull();
    expect(within(element).getByTestId('period-safety-evaluated-at').textContent).toBe(
      '評価: 2026/10/09 12:00',
    );
  });

  it('カードごとに、判定の対象期間は示さない（見出しに示す）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-period');

    expect(document.querySelectorAll('.evaluated-period')).toHaveLength(0);
    expect(screen.queryByTestId('evaluated-period-common')).toBeNull();
    expect(screen.queryByText(/判定の対象期間/)).toBeNull();
  });
});

describe('判定の対象期間は、「期間の評価」の見出しに示す', () => {
  it('期間を選んでいないとき: 既定の期間（直近7日）と、満足度の期間（直近30日）を示す', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));

    const band = await screen.findByTestId('band-period');
    expect(within(band).getByRole('heading', { level: 2 }).textContent).toBe(
      '期間の評価（直近30日）',
    );
  });

  it('期間を選んだとき: 選んだ期間だけを示す（満足度も、選んだ期間で評価するため、「満足度は」を付けない）', async () => {
    renderApp('/?periodDays=60', route(dashboard({ viewpoints: tenCards(), periodDays: 60 })));

    const band = await screen.findByTestId('band-period');
    expect(within(band).getByRole('heading', { level: 2 }).textContent).toBe(
      '期間の評価（直近60日）',
    );
  });

  it('期間に「直近 24 時間」（内部の値は 1 日）を選んだときは、「直近 24 時間」と示す。満足度が選んだ期間と同じ 30 日でも、同じ形（選んだ期間だけ）', async () => {
    const day = renderApp('/?periodDays=1', route(dashboard({ viewpoints: tenCards() })));
    expect(
      within(await screen.findByTestId('band-period')).getByRole('heading', { level: 2 })
        .textContent,
    ).toBe('期間の評価（直近 24 時間）');
    day.unmount();

    renderApp('/?periodDays=30', route(dashboard({ viewpoints: tenCards() })));
    expect(
      within(await screen.findByTestId('band-period')).getByRole('heading', { level: 2 })
        .textContent,
    ).toBe('期間の評価（直近30日）');
  });

  it('期間を切り替えると、見出しが変わる', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-period');

    fireEvent.change(screen.getByLabelText('期間'), { target: { value: '90' } });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('band-period')).getByRole('heading', { level: 2 }).textContent,
      ).toBe('期間の評価（直近90日）');
    });
  });
});

describe('カードの内容（状態ごと）', () => {
  it('異常・注意のカードにも、診断メッセージ・推奨アクション・「対応の結果を記録する」は出さない（「現在」「期間の評価」の両方）。メトリクス・評価の時刻は残る', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              ...periodStatus('CAUTION'),
              current: currentResult({
                status: 'ERROR',
                diagnosticMessage: '収穫速度: 異常（現在の原因）',
                recommendedAction: '現在の対応を行う',
              }),
              diagnosticMessage: '収穫速度: 注意（期間の原因）',
              recommendedAction: '期間の対応を行う',
            },
            safety: periodStatus('ERROR'),
          }),
        }),
      ),
    );

    const cards = [
      await currentCard('harvestSpeed'),
      await periodCard('harvestSpeed'),
      await periodCard('safety'),
    ];
    for (const element of cards) {
      const id = element.getAttribute('data-testid') ?? '';
      expect(element.querySelector('.diagnostic'), id).toBeNull();
      expect(element.querySelector('.action'), id).toBeNull();
      expect(within(element).queryByText(/推奨アクション/), id).toBeNull();
      expect(within(element).queryByText(/対応の結果を記録する/), id).toBeNull();
      expect(element.querySelector('a[href^="/data-entry"]'), id).toBeNull();
      // 診断・推奨アクションの文も、カードにはない
      expect(element.textContent, id).not.toContain('の原因');
      expect(element.textContent, id).not.toContain('の対応を行う');
      // 残るもの: 観点名のリンク 1 つ・状態のバッジ・メトリクス・評価の時刻
      expect(within(element).getAllByRole('link'), id).toHaveLength(1);
      expect(element.querySelector('.status-badge'), id).not.toBeNull();
      expect(element.querySelector('dl.metrics'), id).not.toBeNull();
      expect(element.querySelector('.evaluated-at'), id).not.toBeNull();
    }
    expect(within(await currentCard('harvestSpeed')).getByText('異常')).toBeDefined();
    expect(within(await periodCard('safety')).getByText('異常')).toBeDefined();
  });

  it('異常・注意でも、カスタムの判断基準の注記は残る', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            safety: { ...periodStatus('ERROR'), isCustomCriteria: true },
          }),
        }),
      ),
    );

    expect((await periodCard('safety')).querySelector('.custom-criteria')?.textContent).toBe(
      'カスタムの判断基準',
    );
  });

  it('正常のカードは、数値だけ（診断メッセージ・推奨アクション・記録のリンク・案内は、ない）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-period');

    for (const element of document.querySelectorAll('li.viewpoint-card, li.current-card')) {
      expect(
        element.querySelector('.diagnostic'),
        element.getAttribute('data-testid') ?? '',
      ).toBeNull();
      expect(element.querySelector('.action')).toBeNull();
      expect(within(element as HTMLElement).queryByText('対応の結果を記録する')).toBeNull();
      expect(element.querySelector('.card-guide')).toBeNull();
      expect(element.querySelector('dl.metrics')).not.toBeNull();
    }
  });

  it('不明のカード（データ不足）: 理由を 1 行だけ示し、データ入力・取り込みへの案内（データ入力と取り込みのリンク）は示さない。推奨アクション・記録のリンクはない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            durability: {
              ...periodStatus('UNKNOWN'),
              metrics: {},
              metricStatuses: {},
              diagnosticMessage: '耐久性: 評価に必要なデータが足りません',
              unknownReason: 'DATA_SHORTAGE',
            },
          }),
        }),
      ),
    );
    const element = await periodCard('durability');

    expect(element.className).toContain('status-border-unknown');
    expect(element.querySelector('.diagnostic')?.textContent).toBe(
      '耐久性: 評価に必要なデータが足りません',
    );
    expect(element.querySelector('.action')).toBeNull();
    expect(within(element).queryByText('対応の結果を記録する')).toBeNull();
    expect(element.querySelector('.card-guide')).toBeNull();
    expect(element.textContent).not.toContain('データ入力・取り込みを確認する');
    expect(within(element).queryByRole('link', { name: 'データ入力へ' })).toBeNull();
    expect(within(element).queryByRole('link', { name: '取り込みへ' })).toBeNull();
  });

  it('不明のカードで、理由がないとき（以前に保存した結果）も、案内は示さない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            durability: { ...periodStatus('UNKNOWN'), metrics: {}, metricStatuses: {} },
          }),
        }),
      ),
    );

    expect((await periodCard('durability')).querySelector('.card-guide')).toBeNull();
  });

  it('不明のカード（待てば解消する理由 BELOW_MIN_COUNT。累積が 0 で比が算出できない）: 理由の 1 行だけで、案内は示さない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            harvestSpeed: {
              current: currentResult({
                status: 'UNKNOWN',
                metrics: {},
                metricStatuses: {},
                diagnosticMessage:
                  '収穫速度: 現時点では評価できません。算出できない指標: 平均処理時間',
                unknownReason: 'BELOW_MIN_COUNT',
              }),
            },
          }),
        }),
      ),
    );
    const element = await currentCard('harvestSpeed');

    expect(element.querySelector('.diagnostic')?.textContent).toBe(
      '収穫速度: 現時点では評価できません。算出できない指標: 平均処理時間',
    );
    expect(element.querySelector('.card-guide')).toBeNull();
    expect(within(element).queryByRole('link', { name: 'データ入力へ' })).toBeNull();
  });

  it('評価前の観点（期間の評価がまだ。評価の時刻なし）は、不明で、診断メッセージを理由として示し、評価の時刻は示さない', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            satisfaction: {
              ...periodStatus('UNKNOWN'),
              metrics: {},
              metricStatuses: {},
              diagnosticMessage: '評価がまだ行われていません',
              evaluatedFrom: null,
              evaluatedTo: null,
              evaluatedAt: null,
            },
          }),
        }),
      ),
    );
    const element = await periodCard('satisfaction');

    expect(element.querySelector('.diagnostic')?.textContent).toBe('評価がまだ行われていません');
    expect(within(element).queryByTestId('period-satisfaction-evaluated-at')).toBeNull();
    expect(element.querySelector('.card-guide')).toBeNull();
  });
});

describe('カードの枠の色は、そのカードの評価の状態', () => {
  it('「現在」と「期間の評価」のカードは、それぞれの評価の状態の枠のクラスを持つ（悪い方の合成は、使わない）', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            // 悪い方（status）は異常だが、期間の評価は正常、現在は注意
            harvestSpeed: {
              status: 'ERROR',
              statuses: { short: 'CAUTION', long: 'NORMAL' },
              current: currentResult({ status: 'CAUTION' }),
            },
            safety: periodStatus('ERROR'),
            durability: periodStatus('UNKNOWN'),
            maintainability: periodStatus('CAUTION'),
          }),
        }),
      ),
    );

    expect((await currentCard('harvestSpeed')).className).toContain('status-border-caution');
    expect((await periodCard('harvestSpeed')).className).toContain('status-border-normal');
    expect((await periodCard('harvestSpeed')).className).not.toContain('status-border-error');
    expect((await periodCard('safety')).className).toContain('status-border-error');
    expect((await periodCard('durability')).className).toContain('status-border-unknown');
    expect((await periodCard('maintainability')).className).toContain('status-border-caution');
    expect((await currentCard('environmentalAdaptability')).className).toContain(
      'status-border-normal',
    );
  });

  it('色だけに頼らない: どのカードも、状態のバッジ（文字とアイコン）を持つ', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ safety: periodStatus('ERROR') }) })));
    await screen.findByTestId('band-period');

    for (const element of document.querySelectorAll('li.viewpoint-card, li.current-card')) {
      const badge = element.querySelector('.card-head .status-badge');
      expect(badge, element.getAttribute('data-testid') ?? '').not.toBeNull();
      expect(badge?.textContent.trim().length).toBeGreaterThan(0);
      expect(badge?.querySelector('svg')).not.toBeNull();
    }
  });
});

describe('区画の構成と見出しの帯', () => {
  it('観点別の状態の帯・表は、ない。判定の対象期間の 1 行（帯の下）もない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-current');

    expect(screen.queryByTestId('band-status-table')).toBeNull();
    expect(screen.queryByTestId('viewpoint-status-table')).toBeNull();
    expect(screen.queryByTestId('band-viewpoints')).toBeNull();
    expect(screen.queryByText('観点別の状態')).toBeNull();
    expect(document.querySelectorAll('table.status-table')).toHaveLength(0);
    expect(screen.queryByTestId('evaluated-period-common')).toBeNull();
  });

  it('見出し（h2）は、データの情報 → 推奨アクション → 現在 → 期間の評価（対象期間つき）の順。「期間の評価」の先頭の内訳には、見える見出し（h3「状態ごとの観点の数」）はない。表の名前（読み上げ用）は残る', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-current');

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['データの情報', '推奨アクション', '現在', '期間の評価（直近30日）']);
    const period = screen.getByTestId('band-period');
    expect(
      within(period).queryByRole('heading', { level: 3, name: '状態ごとの観点の数' }),
    ).toBeNull();
    expect(
      within(period).getByRole('table', { name: '状態ごとの観点の数（全 10 観点）' }),
    ).toBeDefined();
  });

  it('区画の並びは、操作 → データの情報 → 推奨アクション → 現在 → 期間の評価（先頭に状態ごとの観点の数の内訳 → 10 観点のカード）。「状態の見かた」（凡例）は、ない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-current');

    const ids = [
      'dashboard-controls',
      'band-data-info',
      'band-actions',
      'band-current',
      'band-period',
      'breakdown',
      'period-safety',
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
    expect(screen.queryByTestId('status-legend')).toBeNull();
    expect(screen.queryByRole('button', { name: '状態の見かた' })).toBeNull();
  });

  it('「現在」「期間の評価」の帯は、既定で開いていて、見出しを押して開閉できる（カードは、帯の中にある）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const current = await screen.findByTestId<HTMLDetailsElement>('band-current');
    const period = await screen.findByTestId<HTMLDetailsElement>('band-period');
    expect(current.open).toBe(true);
    expect(period.open).toBe(true);
    expect(within(current).getByTestId('current-harvestSpeed')).toBeDefined();
    expect(within(period).getByTestId('period-safety')).toBeDefined();

    const summary = current.querySelector('summary');
    expect(summary).not.toBeNull();
    fireEvent.click(must(summary));
    await waitFor(() => {
      expect(current.open).toBe(false);
    });
    expect(period.open).toBe(true);
  });

  it('開閉の状態は、画面の更新（約 10 秒の再取得）でも保つ', async () => {
    let calls = 0;
    renderApp('/', {
      'GET /dashboard': () => {
        calls += 1;
        return jsonResponse(dashboard({ viewpoints: tenCards() }));
      },
    });
    const period = await screen.findByTestId<HTMLDetailsElement>('band-period');
    fireEvent.click(must(period.querySelector('summary')));
    await waitFor(() => {
      expect(period.open).toBe(false);
    });

    const before = calls;
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => {
      expect(calls).toBeGreaterThan(before);
    });

    expect((await screen.findByTestId<HTMLDetailsElement>('band-period')).open).toBe(false);
    expect((await screen.findByTestId<HTMLDetailsElement>('band-current')).open).toBe(true);
  });

  it('キーボードの順は、DOM の順（「現在」のカード → 「期間の評価」のカード。観点名のリンクの順）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await screen.findByTestId('band-current');

    const hrefs = screen
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
      .filter((href) => href?.startsWith('/?viewpoint=') === true);
    expect(hrefs.slice(0, 2)).toEqual(KEY_VIEWPOINT_IDS.map((id) => `/?viewpoint=${id}`));
    expect(hrefs.slice(2)).toEqual(VIEWPOINTS.map((viewpoint) => `/?viewpoint=${viewpoint.id}`));
  });
});
