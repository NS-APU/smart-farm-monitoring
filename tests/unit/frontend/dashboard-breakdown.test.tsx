/**
 * ダッシュボード（SC-02）の「期間の評価」の先頭の内訳（ドーナツ＋表。Issue #605。ADR-0028 の D-2）の単体テスト（画面に組み込んだ状態）。
 * - ドーナツ＋表（見える見出しはない。表の名前〔読み上げ用〕は「状態ごとの観点の数（全 N 観点）」）。「期間の評価」の帯の先頭（カードの前）。独立した帯・「現在」の内訳は、ない
 * - 表は、状態｜件数｜割合｜意味（STATUS_MEANINGS。「状態の見かた」の代わり。#619 の #4・#11・#12）
 * - 件数は、API の `periodSummary` をそのまま使う（10 観点すべての、それぞれの「期間の評価」の状態）
 * - 吹き出し・読み上げの観点名は、「期間の評価」のカードの並び順（表示順）。ホバー・フォーカスで、その状態の観点名だけが出る
 * - 帯を閉じても、開き直せる。画面の更新（約 10 秒）で、件数が更新される
 * 現在の時刻は、`vi.setSystemTime`（Date だけを差し替える）で固定する（フィクスチャの最終の評価は、2026-10-09T03:00:00Z）。
 */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import { VIEWPOINTS } from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointCard } from '@smart-farm/shared/schemas/evaluation';
import { card, dashboard, jsonResponse } from '../../support/frontend.ts';
import { renderApp } from '../../support/management-frontend.ts';

const EVALUATED_AT = '2026-10-09T03:00:00.000Z';
const evaluatedMs = Date.parse(EVALUATED_AT);

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState(null, '', '/');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(evaluatedMs + 60 * 1000));
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * 10 観点のカード（表示順）。「期間の評価」の状態は、指定した観点だけ変える（既定は正常）。
 * 満足度は、既定が不明（評価前）。
 */
function tenCards(longStatuses: Readonly<Record<string, EvaluationStatus>> = {}): ViewpointCard[] {
  return VIEWPOINTS.map((viewpoint) => {
    const status = longStatuses[viewpoint.id] ?? 'NORMAL';
    return card({
      viewpointId: viewpoint.id,
      name: viewpoint.name,
      status,
      statuses: { short: null, long: status },
    });
  });
}

const route = (body: ReturnType<typeof dashboard>) => ({
  'GET /dashboard': () => jsonResponse(body),
});

async function breakdown(): Promise<HTMLElement> {
  return await screen.findByTestId('breakdown');
}

describe('位置と見出し', () => {
  it('「期間の評価」の帯の先頭（カードの前）に、内訳がある。見える見出し（h3「状態ごとの観点の数」）はなく、表の名前（読み上げ用）は残る。独立した帯は、ない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const root = await breakdown();

    const period = screen.getByTestId('band-period-body');
    expect(period.contains(root)).toBe(true);
    // 内訳（ドーナツ＋表）の中に、見出しはない（カードの観点名は、h3）
    expect(within(root).queryByRole('heading')).toBeNull();
    expect(within(period).queryByRole('heading', { name: '状態ごとの観点の数' })).toBeNull();
    expect(within(period).queryByText('状態ごとの観点の数')).toBeNull();
    expect(document.querySelector('.breakdown-section')).toBeNull();
    // 表の名前（見えない。読み上げ用）は残る
    const caption = must(root.querySelector('table caption'));
    expect(caption.textContent).toBe('状態ごとの観点の数（全 10 観点）');
    expect(caption.className).toContain('visually-hidden');
    expect(
      within(root).getByRole('table', { name: '状態ごとの観点の数（全 10 観点）' }),
    ).toBeDefined();
    // 内訳 → カードの順
    expect(
      root.compareDocumentPosition(screen.getByTestId('period-safety')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // 「期間の評価」の見出しの直下（内訳が、カードの前の最初の要素）
    expect(period.firstElementChild).toBe(root);
    expect(screen.queryByTestId('band-summary')).toBeNull();
  });

  it('表は、状態｜件数｜割合｜意味の 4 列。意味の列に、状態の意味（STATUS_MEANINGS。「状態の見かた」の内容）を、各行に示す', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards({ safety: 'CAUTION' }) })));
    const root = await breakdown();

    const headers = [...root.querySelectorAll('thead th')].map((cell) => cell.textContent);
    expect(headers).toEqual(['状態', '件数', '割合', '意味']);
    const meaning = (status: string) =>
      within(within(root).getByTestId(`breakdown-${status}`)).getByTestId(
        `breakdown-meaning-${status}`,
      );
    expect(meaning('NORMAL').textContent).toBe('判断基準を満たしています');
    expect(meaning('CAUTION').textContent).toBe(
      '正常ではありませんが、異常ほどではありません。農作業者の確認が望ましい状態です',
    );
    expect(meaning('ERROR').textContent).toBe(
      '判断基準を満たしていません。農作業者の対応が必要です',
    );
    expect(meaning('UNKNOWN').textContent).toBe('評価に必要なデータが足りず、評価できません');
    // 行の中の並び: 状態（th）→ 件数 → 割合 → 意味
    const row = within(root).getByTestId('breakdown-NORMAL');
    expect([...row.children].map((cell) => cell.tagName)).toEqual(['TH', 'TD', 'TD', 'TD']);
    expect(row.lastElementChild).toBe(meaning('NORMAL'));
    // 件数・割合の列の取り出しは、これまでどおり（意味の列は、数ではない）
    expect(row.querySelectorAll('td.breakdown-number')).toHaveLength(2);
    expect(row.querySelector('td.breakdown-meaning')).toBe(meaning('NORMAL'));
  });

  it('「状態の見かた」（凡例のボタン・区画）は、ダッシュボードにない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await breakdown();

    expect(screen.queryByRole('button', { name: '状態の見かた' })).toBeNull();
    expect(screen.queryByTestId('status-legend')).toBeNull();
    expect(screen.queryByText('状態の見かた')).toBeNull();
  });

  it('「現在」の内訳は、設けない（現在の帯に、内訳・件数のタイルはない）。以前の summary-* もない', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await breakdown();

    const current = screen.getByTestId('band-current');
    expect(within(current).queryByTestId('breakdown')).toBeNull();
    expect(document.querySelectorAll('[data-testid^="summary-"]')).toHaveLength(0);
    expect(document.querySelectorAll('.summary-tile')).toHaveLength(0);
    expect(screen.getAllByTestId('breakdown')).toHaveLength(1);
  });

  it('「期間の評価」の帯を閉じると、内訳も隠れ、開き直すと、また見える（帯の一部）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const root = await breakdown();
    const period = screen.getByTestId<HTMLDetailsElement>('band-period');
    expect(period.contains(root)).toBe(true);

    fireEvent.click(must(period.querySelector('summary')));
    await waitFor(() => {
      expect(period.open).toBe(false);
    });
    fireEvent.click(must(period.querySelector('summary')));
    await waitFor(() => {
      expect(period.open).toBe(true);
    });
    expect(screen.getByTestId('breakdown')).toBeDefined();
  });
});

describe('件数と観点名', () => {
  it('件数・割合は、API の periodSummary（10 観点の、それぞれの「期間の評価」の状態）。中央は総数 10', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({
            safety: 'CAUTION',
            satisfaction: 'UNKNOWN',
            operability: 'UNKNOWN',
            durability: 'ERROR',
          }),
        }),
      ),
    );
    const root = await breakdown();

    const cells = (status: string) =>
      [
        ...within(root).getByTestId(`breakdown-${status}`).querySelectorAll('td.breakdown-number'),
      ].map((cell) => cell.textContent);
    expect(cells('NORMAL')).toEqual(['6', '60%']);
    expect(cells('CAUTION')).toEqual(['1', '10%']);
    expect(cells('ERROR')).toEqual(['1', '10%']);
    expect(cells('UNKNOWN')).toEqual(['2', '20%']);
    expect(within(root).getByTestId('breakdown-total').textContent).toBe('10');
  });

  it('観点名の一覧は、「期間の評価」のカードの並び順（表示順）。行にフォーカスすると、その状態の観点名だけが出る', async () => {
    renderApp(
      '/',
      route(
        dashboard({
          viewpoints: tenCards({ durability: 'CAUTION', safety: 'CAUTION', operability: 'ERROR' }),
        }),
      ),
    );
    await breakdown();

    fireEvent.focus(screen.getByTestId('breakdown-CAUTION'));

    const names = [...screen.getByTestId('breakdown-popover-CAUTION').querySelectorAll('li')].map(
      (item) => item.textContent,
    );
    // 観点の表示順（安全性 → 耐久性）。指定した順（耐久性が先）ではない
    expect(names).toEqual(['安全性', '耐久性']);
    expect(screen.queryByTestId('breakdown-popover-ERROR')).toBeNull();
    // カードの並び順（観点の表示順）と同じ
    const cardNames = [...document.querySelectorAll('.viewpoint-cards .card-head h3')].map(
      (heading) => heading.textContent,
    );
    expect(cardNames.filter((name) => names.includes(name))).toEqual(names);
  });

  it('該当のない状態は、「該当なし」（吹き出し・読み上げの説明）', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    await breakdown();

    fireEvent.focus(screen.getByTestId('breakdown-ERROR'));

    expect(screen.getByTestId('breakdown-popover-ERROR').textContent).toBe('該当なし');
    const id = screen.getByTestId('breakdown-ERROR').getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(id)?.textContent).toBe('該当なし');
  });

  it('全観点が同じ状態（すべて正常）のときは、完全な輪 1 つ', async () => {
    renderApp('/', route(dashboard({ viewpoints: tenCards() })));
    const root = await breakdown();

    expect(root.querySelectorAll('[data-testid^="breakdown-segment-"]')).toHaveLength(1);
    expect(within(root).getByTestId('breakdown-segment-NORMAL').getAttribute('fill-rule')).toBe(
      'evenodd',
    );
  });

  it('画面の更新（約 10 秒の再取得）で、件数が更新される', async () => {
    let calls = 0;
    renderApp('/', {
      'GET /dashboard': () => {
        calls += 1;
        return jsonResponse(
          dashboard({
            viewpoints: tenCards(calls === 1 ? {} : { safety: 'ERROR' }),
          }),
        );
      },
    });
    const first = await breakdown();
    expect(within(first).getByTestId('breakdown-ERROR').textContent).toContain('0');

    const before = calls;
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => {
      expect(calls).toBeGreaterThan(before);
    });

    await waitFor(() => {
      const cells = [
        ...screen.getByTestId('breakdown-ERROR').querySelectorAll('td.breakdown-number'),
      ];
      expect(cells.map((cell) => cell.textContent)).toEqual(['1', '10%']);
    });
  });
});

/** 存在を前提とする要素を取り出す（なければ、テストを失敗させる）。 */
function must<T>(value: T | null): T {
  if (value === null) {
    throw new Error('テストの前提: 要素がある');
  }
  return value;
}
