/**
 * 「収穫の情報」のミニ棒グラフ（`HarvestMiniChart`・`harvest-chart-model.ts`）の単体テスト。
 * - 直近 7 日（今日を含む）と今月（今日まで）の、日ごとの系列の切り出し
 * - 棒: 値のある日だけ棒（記録のない日は棒なし）。0 の日は低い印。今日は、色に加えて、形（枠）とラベル（文字）でも強調する
 * - 読み上げ: グラフの絵は読み上げの対象から外し、日付と数の表（visually-hidden）を持つ
 * - ツールチップ: 1 日分の列にホバー（マウス・ペン）・タップで、その日の収穫数を示す。Esc・外側のタップで閉じる。同時に 1 つ。見た目だけの表示で、キーボードでは開かない
 * 色は、既存のトークンだけ（新しいトークン・色の値の直書きはしない）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  barsOf,
  monthPoints,
  recentPoints,
} from '../../../src/frontend/components/harvest-chart-model.ts';
import { HarvestMiniChart } from '../../../src/frontend/components/harvest-mini-chart.tsx';
import type { HarvestDailyPoint } from '../../../src/shared/schemas/harvest.ts';

const point = (date: string, count: number | null, isManual = false): HarvestDailyPoint => ({
  date,
  count,
  isManual,
});

/** 9/26〜10/9 の 14 日（9 月の 5 日分と、10 月の 9 日分）。 */
const FOURTEEN_DAYS: HarvestDailyPoint[] = Array.from({ length: 14 }, (_, index) => {
  const day = index + 26;
  return point(
    day <= 30 ? `2026-09-${String(day)}` : `2026-10-${String(day - 30).padStart(2, '0')}`,
    (index + 1) * 10,
  );
});

describe('系列の切り出し', () => {
  it('本日のタイル: 直近 7 日（今日を含む）。系列の末尾の 7 日', () => {
    expect(recentPoints(FOURTEEN_DAYS).map((item) => item.date)).toEqual([
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
  });

  it('系列が 7 日に満たなければ、あるだけ返す', () => {
    expect(recentPoints([point('2026-10-09', 1)])).toHaveLength(1);
    expect(recentPoints([])).toEqual([]);
  });

  it('今月のタイル: 今日の月（YYYY-MM）の日だけ。前月の日は含めない', () => {
    const dates = monthPoints(FOURTEEN_DAYS, '2026-10-09').map((item) => item.date);
    expect(dates[0]).toBe('2026-10-01');
    expect(dates).toHaveLength(9);
    expect(dates.at(-1)).toBe('2026-10-09');
  });
});

describe('棒の高さ（barsOf）', () => {
  it('最大の値を 1 として、割合で返す。記録のない日（null）は、棒なし（null）。0 は 0', () => {
    const bars = barsOf(
      [point('2026-10-07', 50), point('2026-10-08', null), point('2026-10-09', 0)],
      '2026-10-09',
    );

    expect(bars.map((bar) => bar.ratio)).toEqual([1, null, 0]);
    expect(bars.map((bar) => bar.isToday)).toEqual([false, false, true]);
  });

  it('値が 2 つなら、大きさの比のまま（100 と 50 で、1 と 0.5）', () => {
    const bars = barsOf([point('2026-10-08', 100), point('2026-10-09', 50)], '2026-10-09');
    expect(bars.map((bar) => bar.ratio)).toEqual([1, 0.5]);
  });

  it('すべて 0・すべて null でも、割り算で壊れない（NaN にならない）', () => {
    expect(barsOf([point('2026-10-08', 0), point('2026-10-09', 0)], '2026-10-09')).toMatchObject([
      { ratio: 0 },
      { ratio: 0 },
    ]);
    expect(barsOf([point('2026-10-09', null)], '2026-10-09')[0]?.ratio).toBeNull();
  });
});

describe('ミニ棒グラフの表示', () => {
  const week = recentPoints(FOURTEEN_DAYS);

  function renderChart(
    points: readonly HarvestDailyPoint[],
    options: { today?: string; labelMode?: 'each' | 'ends' } = {},
  ): HTMLElement {
    const { container } = render(
      <HarvestMiniChart
        testId="chart"
        title="直近 7 日の日ごとの収穫数"
        unit="個"
        points={points}
        today={options.today ?? '2026-10-09'}
        labelMode={options.labelMode ?? 'each'}
      />,
    );
    const chart = container.querySelector<HTMLElement>('[data-testid="chart"]');
    if (chart === null) {
      throw new Error('テストの前提: グラフがある');
    }
    return chart;
  }

  it('見出し（図の説明）と、棒の SVG を持つ。SVG は、読み上げの対象から外す（装飾。意味は、表と文字が持つ）', () => {
    const chart = renderChart(week);

    expect(chart.tagName).toBe('FIGURE');
    expect(within(chart).getByText('直近 7 日の日ごとの収穫数').tagName).toBe('FIGCAPTION');
    const svg = chart.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(chart.querySelectorAll('svg rect.harvest-bar')).toHaveLength(7);
  });

  it('記録のない日（null）は棒なし。0 の日は、低い印（harvest-bar-zero）。値のある日は、値に比例した高さの棒', () => {
    const chart = renderChart([
      point('2026-10-05', 100),
      point('2026-10-06', null),
      point('2026-10-07', 0),
      point('2026-10-08', 50),
      point('2026-10-09', 25),
    ]);

    const bars = [...chart.querySelectorAll('svg rect.harvest-bar')];
    // 棒は、記録のある日（4 日）だけ。null の日（10/6）には、ない
    expect(bars.map((bar) => bar.getAttribute('data-date'))).toEqual([
      '2026-10-05',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
    const height = (date: string): number =>
      Number(bars.find((bar) => bar.getAttribute('data-date') === date)?.getAttribute('height'));
    expect(height('2026-10-05')).toBeGreaterThan(height('2026-10-08'));
    expect(height('2026-10-08') / height('2026-10-05')).toBeCloseTo(0.5, 1);
    expect(height('2026-10-09') / height('2026-10-05')).toBeCloseTo(0.25, 1);
    expect(height('2026-10-07')).toBeGreaterThan(0);
    expect(height('2026-10-07')).toBeLessThan(height('2026-10-09'));
    const zero = bars.find((bar) => bar.getAttribute('data-date') === '2026-10-07');
    expect(zero?.classList.contains('harvest-bar-zero')).toBe(true);
    expect(bars.filter((bar) => bar.classList.contains('harvest-bar-zero'))).toHaveLength(1);
  });

  it('今日の棒は、色（harvest-bar-today）に加えて、ラベル「今日」でも強調する（色だけに頼らない）', () => {
    const chart = renderChart(week);

    const todayBars = chart.querySelectorAll('svg rect.harvest-bar-today');
    expect(todayBars).toHaveLength(1);
    expect(todayBars[0]?.getAttribute('data-date')).toBe('2026-10-09');
    const labels = chart.querySelector('.harvest-chart-labels');
    expect(labels?.textContent).toContain('今日');
    expect(chart.querySelector('.harvest-chart-label-today')?.textContent).toBe('今日');
    // 今日以外には、「今日」がない
    expect((labels?.textContent.match(/今日/g) ?? []).length).toBe(1);
  });

  it('各日のラベル（labelMode="each"）は、日（1〜31）。ラベルの数は、日の数に等しい', () => {
    const chart = renderChart(week, { labelMode: 'each' });

    const labels = [...chart.querySelectorAll('.harvest-chart-labels > span')].map(
      (label) => label.textContent,
    );
    expect(labels).toEqual(['3', '4', '5', '6', '7', '8', '今日']);
  });

  it('両端のラベル（labelMode="ends"）は、最初の日（月/日）と、今日（今日 月/日）だけ', () => {
    const month = monthPoints(FOURTEEN_DAYS, '2026-10-09');
    const chart = renderChart(month, { labelMode: 'ends' });

    const labels = [...chart.querySelectorAll('.harvest-chart-labels > span')].map(
      (label) => label.textContent,
    );
    expect(labels).toEqual(['10/1', '今日 10/9']);
    expect(chart.querySelectorAll('svg rect.harvest-bar')).toHaveLength(9);
  });

  it('両端のラベルは、1 日だけ（月の初日）のとき、「今日 月/日」だけ。幅の上限は、日数に応じて付ける（棒が広がりすぎない）', () => {
    const chart = renderChart([point('2026-10-01', 1500)], {
      today: '2026-10-01',
      labelMode: 'ends',
    });

    expect(
      [...chart.querySelectorAll('.harvest-chart-labels > span')].map((label) => label.textContent),
    ).toEqual(['今日 10/1']);
    const plot = chart.querySelector<HTMLElement>('.harvest-chart-plot');
    const week = renderChart(FOURTEEN_DAYS.slice(-7)).querySelector<HTMLElement>(
      '.harvest-chart-plot',
    );
    expect(Number.parseInt(plot?.style.maxWidth ?? '0', 10)).toBeGreaterThan(0);
    expect(Number.parseInt(plot?.style.maxWidth ?? '0', 10)).toBeLessThan(
      Number.parseInt(week?.style.maxWidth ?? '0', 10),
    );
  });

  it('数値の文字の説明（visually-hidden の表）を持つ: 日付と数。記録なし・手動入力・今日も、文字で示す', () => {
    const chart = renderChart([
      point('2026-10-06', 4320),
      point('2026-10-07', null),
      point('2026-10-08', 0, true),
      point('2026-10-09', 120),
    ]);

    const table = within(chart).getByRole('table', { name: '直近 7 日の日ごとの収穫数' });
    expect(table.closest('.visually-hidden')).not.toBeNull();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['日付', '収穫数']);
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => [
        within(row).getByRole('rowheader').textContent,
        within(row).getByRole('cell').textContent,
      ]);
    expect(rows).toEqual([
      ['10/6', '4,320 個'],
      ['10/7', '記録なし'],
      ['10/8', '0 個（手動入力）'],
      ['10/9（今日）', '120 個'],
    ]);
  });

  it('手動の日の棒は、色以外（枠の形。harvest-bar-manual）でも区別できる', () => {
    const chart = renderChart([point('2026-10-08', 10, true), point('2026-10-09', 20)]);

    const manual = chart.querySelectorAll('svg rect.harvest-bar-manual');
    expect(manual).toHaveLength(1);
    expect(manual[0]?.getAttribute('data-date')).toBe('2026-10-08');
  });

  it('点が 0 件なら、何も描かない', () => {
    const { container } = render(
      <HarvestMiniChart
        testId="chart"
        title="t"
        unit="個"
        points={[]}
        today="2026-10-09"
        labelMode="each"
      />,
    );
    expect(container.querySelector('[data-testid="chart"]')).toBeNull();
  });
});

describe('ツールチップ（日ごとの収穫数）', () => {
  const POINTS: HarvestDailyPoint[] = [
    point('2026-10-06', 4320),
    point('2026-10-07', null),
    point('2026-10-08', 0, true),
    point('2026-10-09', 1234, true),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderChart(
    points: readonly HarvestDailyPoint[] = POINTS,
    testId = 'chart',
  ): { chart: HTMLElement; unmount: () => void } {
    const view = render(
      <HarvestMiniChart
        testId={testId}
        title="直近 7 日の日ごとの収穫数"
        unit="個"
        points={points}
        today="2026-10-09"
        labelMode="each"
      />,
    );
    return { chart: screen.getByTestId(testId), unmount: view.unmount };
  }

  const column = (date: string, testId = 'chart'): HTMLElement =>
    screen.getByTestId(`${testId}-day-${date}`);
  const layerOf = (date: string): HTMLElement => {
    const layer = column(date).parentElement;
    if (layer === null) {
      throw new Error('テストの前提: 列は、層の中にある');
    }
    return layer;
  };
  const tooltip = (testId = 'chart'): HTMLElement | null =>
    screen.queryByTestId(`${testId}-tooltip`);
  const wait = (ms: number): void => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };

  it('1 日分の列が、日の数だけある。記録のない日・0 の日の列も、対象になる。見た目だけの表示で、読み上げ・Tab の対象にしない', () => {
    const { chart } = renderChart();

    const columns = [...chart.querySelectorAll('.harvest-chart-hit')];
    expect(columns.map((item) => item.getAttribute('data-date'))).toEqual([
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
    expect(layerOf('2026-10-06').getAttribute('aria-hidden')).toBe('true');
    for (const item of columns) {
      expect(item.hasAttribute('tabindex')).toBe(false);
      expect(item.tagName).toBe('DIV');
    }
  });

  it('マウスで列にホバーすると、日付と、数（単位つき）を示す。閉じているときは出ない', () => {
    renderChart();
    expect(tooltip()).toBeNull();

    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });

    const open = tooltip();
    expect(open?.querySelector('.harvest-chart-tooltip-date')?.textContent).toBe('10/6');
    expect(open?.querySelector('.harvest-chart-tooltip-count')?.textContent).toBe('4,320 個');
  });

  it('記録のない日は「記録なし」。0 の日は「0 個」。手動入力の日は「（手動入力）」。今日は「（今日）」（表と同じ文言）', () => {
    renderChart();

    fireEvent.pointerEnter(column('2026-10-07'), { pointerType: 'mouse' });
    expect(tooltip()?.textContent).toBe('10/7記録なし');

    fireEvent.pointerEnter(column('2026-10-08'), { pointerType: 'mouse' });
    expect(tooltip()?.querySelector('.harvest-chart-tooltip-count')?.textContent).toBe(
      '0 個（手動入力）',
    );

    fireEvent.pointerEnter(column('2026-10-09'), { pointerType: 'mouse' });
    expect(tooltip()?.querySelector('.harvest-chart-tooltip-date')?.textContent).toBe(
      '10/9（今日）',
    );
    expect(tooltip()?.querySelector('.harvest-chart-tooltip-count')?.textContent).toBe(
      '1,234 個（手動入力）',
    );
  });

  it('ツールチップは、読み上げの対象から外す（読み上げは、表のまま。二重にならない）', () => {
    const { chart } = renderChart();
    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });

    expect(tooltip()?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(within(chart).getAllByRole('table')).toHaveLength(1);
    expect(within(chart).queryByRole('tooltip')).toBeNull();
  });

  it('列にホバーした日の棒と列を強調する（ほかの日は、強調しない）。記録のない日は、列だけ', () => {
    const { chart } = renderChart();

    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });
    expect(column('2026-10-06').classList.contains('is-active')).toBe(true);
    expect(
      chart.querySelector('rect[data-date="2026-10-06"]')?.classList.contains('is-active'),
    ).toBe(true);
    expect(column('2026-10-08').classList.contains('is-active')).toBe(false);
    expect(chart.querySelectorAll('rect.is-active')).toHaveLength(1);

    fireEvent.pointerEnter(column('2026-10-07'), { pointerType: 'mouse' });
    expect(column('2026-10-07').classList.contains('is-active')).toBe(true);
    expect(chart.querySelectorAll('rect.is-active')).toHaveLength(0);
  });

  it('列から離れると、少し待って閉じる。待つ間に、ツールチップ（グラフの層の中）へ動いても、消えない', () => {
    const { chart } = renderChart();
    const layer = layerOf('2026-10-06');
    fireEvent.pointerEnter(layer, { pointerType: 'mouse' });
    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });

    fireEvent.pointerLeave(layer, { pointerType: 'mouse' });
    expect(tooltip()).not.toBeNull();
    // 待つ間に、ツールチップの上へ入る（ツールチップは、層の中にあるため、層の enter が再び起きる）
    fireEvent.pointerEnter(layer, { pointerType: 'mouse' });
    wait(500);
    expect(tooltip()).not.toBeNull();

    fireEvent.pointerLeave(layer, { pointerType: 'mouse' });
    wait(500);
    expect(tooltip()).toBeNull();
    expect(chart.querySelectorAll('.is-active')).toHaveLength(0);
  });

  it('隣の列へ動くと、待たずに、その日に切り替わる（同時に 1 つ）', () => {
    renderChart();
    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });

    fireEvent.pointerEnter(column('2026-10-07'), { pointerType: 'mouse' });

    expect(screen.getAllByTestId('chart-tooltip')).toHaveLength(1);
    expect(tooltip()?.textContent).toBe('10/7記録なし');
  });

  it('マウスでは、ホバーで開いたあとのクリックで、閉じない（開いたままにする）', () => {
    renderChart();
    const target = column('2026-10-06');

    fireEvent.pointerEnter(target, { pointerType: 'mouse' });
    fireEvent.pointerDown(target, { pointerType: 'mouse' });
    fireEvent.click(target);

    expect(tooltip()).not.toBeNull();
  });

  it('タッチ: pointerenter では開かず、タップで開く。同じ列をもう一度タップで閉じる。別の列のタップで、そちらに移る', () => {
    renderChart();
    const first = column('2026-10-06');
    const second = column('2026-10-09');

    fireEvent.pointerEnter(first, { pointerType: 'touch' });
    expect(tooltip()).toBeNull();

    fireEvent.pointerDown(first, { pointerType: 'touch' });
    fireEvent.click(first);
    expect(tooltip()?.textContent).toContain('10/6');

    fireEvent.pointerDown(second, { pointerType: 'touch' });
    fireEvent.click(second);
    expect(tooltip()?.textContent).toContain('10/9');

    fireEvent.pointerDown(second, { pointerType: 'touch' });
    fireEvent.click(second);
    expect(tooltip()).toBeNull();
  });

  it('タッチの pointerleave では、閉じない（タップで切り替える）', () => {
    renderChart();
    const first = column('2026-10-06');
    fireEvent.pointerDown(first, { pointerType: 'touch' });
    fireEvent.click(first);

    fireEvent.pointerLeave(layerOf('2026-10-06'), { pointerType: 'touch' });
    wait(500);

    expect(tooltip()).not.toBeNull();
  });

  it('Esc で、マウスを動かさなくても閉じる。外側のタップでも閉じる。グラフの中のタップでは、閉じない', () => {
    renderChart();
    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(tooltip()).toBeNull();

    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });
    fireEvent.pointerDown(column('2026-10-07'), { pointerType: 'touch' });
    expect(tooltip()).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(tooltip()).toBeNull();
  });

  it('開いていないときは、Esc・外側のタップを受け付けない（何も起きない）', () => {
    renderChart();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.pointerDown(document.body);

    expect(tooltip()).toBeNull();
  });

  it('2 つのグラフで、開くのは同時に 1 つ（あとから開いたほうだけ）', () => {
    render(
      <>
        <HarvestMiniChart
          testId="week"
          title="直近 7 日の日ごとの収穫数"
          unit="個"
          points={POINTS}
          today="2026-10-09"
          labelMode="each"
        />
        <HarvestMiniChart
          testId="month"
          title="今月の日ごとの収穫数"
          unit="個"
          points={POINTS}
          today="2026-10-09"
          labelMode="ends"
        />
      </>,
    );

    fireEvent.pointerEnter(column('2026-10-06', 'week'), { pointerType: 'mouse' });
    expect(tooltip('week')).not.toBeNull();

    fireEvent.pointerEnter(column('2026-10-08', 'month'), { pointerType: 'mouse' });

    expect(tooltip('week')).toBeNull();
    expect(tooltip('month')).not.toBeNull();
  });

  it('ツールチップは、その列の位置に合わせて出す。端の列は、グラフの外へはみ出さないよう、端にそろえる（位置の割合と、ずらす割合が同じ）', () => {
    renderChart();
    const leftOf = (date: string): number => {
      fireEvent.pointerEnter(column(date), { pointerType: 'mouse' });
      return Number.parseFloat(tooltip()?.style.left ?? '');
    };

    const first = leftOf('2026-10-06');
    const transform = tooltip()?.style.transform;
    const last = leftOf('2026-10-09');

    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(last);
    expect(last).toBeLessThan(100);
    expect(transform).toBe(`translateX(-${String(first)}%)`);
  });

  it('画面から外れる（アンマウント）と、閉じるための待ちを残さない', () => {
    const { unmount } = renderChart();
    const layer = layerOf('2026-10-06');
    fireEvent.pointerEnter(column('2026-10-06'), { pointerType: 'mouse' });
    fireEvent.pointerLeave(layer, { pointerType: 'mouse' });

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('スタイル（色・狭い幅）', () => {
  const css = readFileSync(
    resolve(import.meta.dirname, '../../../src/frontend/styles/app.css'),
    'utf8',
  );

  it('棒・ラベル・アイコンの色は、既存のトークンだけで指定する（色の値を、直接は書かない。新しいトークンも足さない）', () => {
    const rules = [...css.matchAll(/\.harvest-(?:bar|chart|icon|spark)[a-z-]*[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join('\n');
    expect(rules.length).toBeGreaterThan(0);
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
    expect(css.match(/^\s*--harvest[a-z-]*:/gm)).toBeNull();
  });

  it('棒の色は中立（状態の色 --status-* を使わない。収穫量は判定ではない）', () => {
    const rules = [...css.matchAll(/\.harvest-(?:bar|chart|icon)[a-z-]*[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join('\n');
    expect(rules).not.toMatch(/--status-/);
  });

  it('グラフは、タイルの幅いっぱいに広がり、はみ出さない（幅 100%・min-width: 0）', () => {
    expect(css).toMatch(/\.harvest-chart\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.harvest-chart svg\s*\{[^}]*width:\s*100%/);
  });
});
