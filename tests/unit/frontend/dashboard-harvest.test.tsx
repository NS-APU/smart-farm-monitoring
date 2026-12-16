/**
 * ダッシュボード（SC-02）の「収穫の情報」の帯（ADR-0028 の D-3）の単体テスト。
 * - 帯は、「データの情報」の下、「現在」の上（「状態ごとの観点の数」は、「期間の評価」の帯の先頭に移った）。収穫の情報がない（`harvest` が null）ときは、帯ごと出さない
 * - 「本日の収穫量」「今月の収穫量」の 2 つのタイル。値は 3 桁区切りで大きく、単位「個」は小さく。記録がなければ「—」（0 にしない）
 * - 今月のタイルの下に、今月の見込みを 1 行で示す（出せないときは、理由つきで「—」）
 * - 注記は、タイルの下の 1 か所に、該当するものだけを示す（手動入力・データが古い）
 * - 開閉の状態は、ほかの帯と同じく、画面の更新でも保つ
 * 現在の時刻は、`vi.setSystemTime`（Date だけを差し替える）で固定する（フィクスチャの最終の評価は、2026-10-09T03:00:00Z）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatCount, formatMonthDay } from '../../../src/frontend/components/format.ts';
import { dashboard, harvestInfo, jsonResponse } from '../../support/frontend.ts';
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

const route = (harvest: ReturnType<typeof harvestInfo> | null) => ({
  'GET /dashboard': () => jsonResponse(dashboard({ harvest })),
});

async function harvestBand(): Promise<HTMLDetailsElement> {
  return await screen.findByTestId<HTMLDetailsElement>('band-harvest');
}

/** タイルの、文字（ラベル・値・単位・注記をつないだもの）。 */
function textOf(element: HTMLElement): string {
  return element.textContent.replace(/\s+/g, ' ').trim();
}

describe('表示の整形', () => {
  it('収穫数は、3 桁区切りにする', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(4320)).toBe('4,320');
    expect(formatCount(144400)).toBe('144,400');
  });

  it('日付（YYYY-MM-DD）は、「12/9」の形（月・日。0 を埋めない）にする。解釈できない値は「—」', () => {
    expect(formatMonthDay('2026-12-09')).toBe('12/9');
    expect(formatMonthDay('2026-01-31')).toBe('1/31');
    expect(formatMonthDay('2026/12/09')).toBe('—');
  });
});

describe('「収穫の情報」の帯: 位置と開閉', () => {
  it('見出し（h2）「収穫の情報」の帯があり、既定は開いている', async () => {
    renderApp('/', route(harvestInfo()));

    const band = await harvestBand();
    expect(within(band).getByRole('heading', { level: 2, name: '収穫の情報' })).toBeDefined();
    expect(band.open).toBe(true);
  });

  it('「データの情報」の下、「現在」の上に置く（「状態の見かた」は、ない）', async () => {
    renderApp('/', route(harvestInfo()));
    await harvestBand();

    const ids = [
      'dashboard-controls',
      'band-data-info',
      'band-harvest',
      'band-current',
      'band-period',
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

  it('見出し（h2）の並びは、データの情報 → 推奨アクション → 収穫の情報 → 現在 → 期間の評価', async () => {
    renderApp('/', route(harvestInfo()));
    await harvestBand();

    const headings = [...document.querySelectorAll('main h2')].map((heading) =>
      textOf(heading as HTMLElement),
    );
    expect(headings).toEqual([
      'データの情報',
      '推奨アクション',
      '収穫の情報',
      '現在',
      '期間の評価（直近30日）',
    ]);
  });

  it('見出しを押すと、開閉する', async () => {
    renderApp('/', route(harvestInfo()));
    const band = await harvestBand();

    fireEvent.click(must(band.querySelector('summary')));
    await waitFor(() => {
      expect(band.open).toBe(false);
    });
    fireEvent.click(must(band.querySelector('summary')));
    await waitFor(() => {
      expect(band.open).toBe(true);
    });
  });

  it('画面の更新（約 10 秒の再取得）でも、開閉の状態を保つ。収穫の情報は、更新の値になる', async () => {
    let calls = 0;
    renderApp('/', {
      'GET /dashboard': () => {
        calls += 1;
        return jsonResponse(
          dashboard({ harvest: harvestInfo({ todayCount: calls === 1 ? 4320 : 4400 }) }),
        );
      },
    });
    const band = await harvestBand();
    fireEvent.click(must(band.querySelector('summary')));
    await waitFor(() => {
      expect(band.open).toBe(false);
    });

    const before = calls;
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => {
      expect(calls).toBeGreaterThan(before);
    });

    const after = await harvestBand();
    expect(after.open).toBe(false);
    await waitFor(() => {
      expect(textOf(within(after).getByTestId('harvest-today'))).toContain('4,400');
    });
  });

  it('収穫の情報がない（harvest が null。センサー・ロボットのいないハウス）ときは、帯ごと出さない', async () => {
    renderApp('/', route(null));
    await screen.findByTestId('band-current');

    expect(screen.queryByTestId('band-harvest')).toBeNull();
    expect(screen.queryByText('収穫の情報')).toBeNull();
    expect(
      [...document.querySelectorAll('main h2')].map((heading) => textOf(heading as HTMLElement)),
    ).not.toContain('収穫の情報');
  });
});

describe('「収穫の情報」の帯: タイルと見込み', () => {
  it('「本日の収穫量」「今月の収穫量」の 2 つのタイルに、値（3 桁区切り）と単位「個」を、別々の要素で示す', async () => {
    renderApp('/', route(harvestInfo({ todayCount: 4320, monthCount: 38000 })));
    const band = await harvestBand();

    const today = within(band).getByTestId('harvest-today');
    const month = within(band).getByTestId('harvest-month');
    expect(textOf(today)).toContain('本日の収穫量');
    expect(textOf(month)).toContain('今月の収穫量');
    expect(within(today).getByTestId('harvest-today-value').textContent).toBe('4,320');
    expect(within(month).getByTestId('harvest-month-value').textContent).toBe('38,000');
    expect(must(today.querySelector('.harvest-unit')).textContent).toBe('個');
    expect(must(month.querySelector('.harvest-unit')).textContent).toBe('個');
    // 2 つのタイルは、1 つの一覧（横に並べる）に入っている
    expect(today.parentElement).toBe(month.parentElement);
    expect(today.parentElement?.classList.contains('harvest-tiles')).toBe(true);
    // 状態の色（状態の枠・タイル）ではなく、中立（アイコン・グラフは、中立の色）
    expect(band.querySelector('[class*="status-border"], [class*="breakdown-"]')).toBeNull();
  });

  it('今月の見込みを、今月のタイルの中に、1 行で示す（今日のタイルには、ない）', async () => {
    renderApp('/', route(harvestInfo()));
    const band = await harvestBand();

    const forecast = within(within(band).getByTestId('harvest-month')).getByTestId(
      'harvest-forecast',
    );
    expect(textOf(forecast)).toBe('今月の見込み 144,400 個（直近 7 日の日平均が続いた場合）');
    expect(
      within(within(band).getByTestId('harvest-today')).queryByTestId('harvest-forecast'),
    ).toBeNull();
  });

  it('見込みを出せないとき（日平均に使える日が足りない）は、「今月の見込み —（データが足りないため）」', async () => {
    renderApp(
      '/',
      route(harvestInfo({ forecast: null, forecastUnavailable: 'INSUFFICIENT_DAYS' })),
    );

    const forecast = await screen.findByTestId('harvest-forecast');
    expect(textOf(forecast)).toBe('今月の見込み —（データが足りないため）');
  });

  it('記録がなければ、値は「—」（0 にしない）。本日には「本日の記録がありません」を添える', async () => {
    renderApp(
      '/',
      route(
        harvestInfo({
          todayCount: null,
          monthCount: null,
          forecast: null,
          forecastUnavailable: 'INSUFFICIENT_DAYS',
        }),
      ),
    );
    const band = await harvestBand();

    const today = within(band).getByTestId('harvest-today');
    const month = within(band).getByTestId('harvest-month');
    expect(within(today).getByTestId('harvest-today-value').textContent).toBe('—');
    expect(within(month).getByTestId('harvest-month-value').textContent).toBe('—');
    expect(today.querySelector('.harvest-unit')).toBeNull();
    expect(month.querySelector('.harvest-unit')).toBeNull();
    expect(textOf(within(today).getByTestId('harvest-today-empty'))).toBe(
      '本日の記録がありません。',
    );
    expect(textOf(band)).not.toMatch(/(^|\s)0 個/);
  });

  it('今月の記録がなくても（今月は「—」）、見込みが出せるときは、見込みの行を出す（月初）', async () => {
    renderApp(
      '/',
      route(
        harvestInfo({
          todayCount: null,
          monthCount: null,
          forecast: { monthCount: 155000, dailyAverage: 5000, basisDays: 6 },
        }),
      ),
    );
    const band = await harvestBand();

    expect(within(band).getByTestId('harvest-month-value').textContent).toBe('—');
    expect(textOf(within(band).getByTestId('harvest-forecast'))).toBe(
      '今月の見込み 155,000 個（直近 7 日の日平均が続いた場合）',
    );
  });

  it('今日の記録が 0 個なら、「0」と示す（記録なしではない。注記も出さない）', async () => {
    renderApp('/', route(harvestInfo({ todayCount: 0 })));
    const band = await harvestBand();

    const today = within(band).getByTestId('harvest-today');
    expect(within(today).getByTestId('harvest-today-value').textContent).toBe('0');
    expect(within(today).queryByTestId('harvest-today-empty')).toBeNull();
  });

  it('今日の記録がなく、今月の記録がある日は、本日だけ「—」と注記。今月は値を示す', async () => {
    renderApp('/', route(harvestInfo({ todayCount: null, monthCount: 900 })));
    const band = await harvestBand();

    expect(within(band).getByTestId('harvest-today-value').textContent).toBe('—');
    expect(within(band).getByTestId('harvest-today-empty')).toBeDefined();
    expect(within(band).getByTestId('harvest-month-value').textContent).toBe('900');
  });
});

describe('「収穫の情報」の帯: タイルの中の配置（DOM の順は、縦並びでも横並びでも、同じ）', () => {
  it('タイルの中は、見出し → 本体（収穫量の列 → グラフ）の順。収穫量の列は、値（今月は、そのあとに見込み）。本日は、記録がなければ注記が、値のあとに続く', async () => {
    renderApp('/', route(harvestInfo()));
    const band = await harvestBand();

    for (const [tileId, valueId, chartId] of [
      ['harvest-today', 'harvest-today-value', 'harvest-today-chart'],
      ['harvest-month', 'harvest-month-value', 'harvest-month-chart'],
    ] as const) {
      const tile = within(band).getByTestId(tileId);
      expect([...tile.children].map((child) => child.className)).toEqual([
        'harvest-tile-head',
        'harvest-tile-body',
      ]);
      const body = must(tile.querySelector('.harvest-tile-body'));
      expect([...body.children].map((child) => child.className)).toEqual([
        'harvest-tile-figures',
        'harvest-chart',
      ]);
      const figures = must(body.querySelector('.harvest-tile-figures'));
      expect(figures.contains(within(tile).getByTestId(valueId))).toBe(true);
      expect(body.contains(within(tile).getByTestId(chartId))).toBe(true);
      expect(figures.contains(within(tile).getByTestId(chartId))).toBe(false);
    }
    const month = within(band).getByTestId('harvest-month');
    const figures = must(month.querySelector('.harvest-tile-figures'));
    expect(figures.contains(within(month).getByTestId('harvest-forecast'))).toBe(true);
    expect(
      within(month)
        .getByTestId('harvest-month-value')
        .compareDocumentPosition(within(month).getByTestId('harvest-forecast')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('「収穫の情報」の帯: アイコンとミニ棒グラフ', () => {
  const day = (date: string, count: number | null, isManual = false) => ({ date, count, isManual });

  it('本日のタイルと今月のタイルに、それぞれ 1 つ、アイコン（収穫・カレンダー）を、ラベルの隣に示す。アイコンは、読み上げの対象から外す（意味は、ラベルが持つ）', async () => {
    renderApp('/', route(harvestInfo()));
    const band = await harvestBand();

    const today = within(band).getByTestId('harvest-today');
    const month = within(band).getByTestId('harvest-month');
    expect(today.querySelectorAll('.harvest-tile-head svg')).toHaveLength(1);
    expect(month.querySelectorAll('.harvest-tile-head svg')).toHaveLength(1);
    expect(today.querySelector('.harvest-tile-head svg')?.getAttribute('data-icon')).toBe(
      'harvest',
    );
    expect(month.querySelector('.harvest-tile-head svg')?.getAttribute('data-icon')).toBe(
      'calendar',
    );
    expect(today.querySelector('.harvest-tile-head svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(textOf(must(today.querySelector('.harvest-tile-head')))).toBe('本日の収穫量');
    expect(textOf(must(month.querySelector('.harvest-tile-head')))).toBe('今月の収穫量');
  });

  it('本日のタイルは直近 7 日（今日を含む）、今月のタイルは今月の日（今日まで）の棒を示す。今日の棒は、どちらも 1 本', async () => {
    renderApp('/', route(harvestInfo()));
    const band = await harvestBand();

    const week = within(band).getByTestId('harvest-today-chart');
    const monthChart = within(band).getByTestId('harvest-month-chart');
    expect(week.closest('[data-testid="harvest-today"]')).not.toBeNull();
    expect(monthChart.closest('[data-testid="harvest-month"]')).not.toBeNull();
    expect(
      [...week.querySelectorAll('svg rect.harvest-bar')].map((bar) =>
        bar.getAttribute('data-date'),
      ),
    ).toEqual([
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
    expect(monthChart.querySelectorAll('svg rect.harvest-bar')).toHaveLength(9);
    for (const chart of [week, monthChart]) {
      expect(chart.querySelectorAll('rect.harvest-bar-today')).toHaveLength(1);
      expect(chart.querySelector('.harvest-chart-label-today')?.textContent).toContain('今日');
    }
    expect(within(week).getByText('直近 7 日の日ごとの収穫数').tagName).toBe('FIGCAPTION');
    expect(within(monthChart).getByText('今月の日ごとの収穫数').tagName).toBe('FIGCAPTION');
  });

  it('月初（前月にまたがる）: 本日のタイルは前月の日も含めて 7 日、今月のタイルは今月の日だけ。記録のない日は棒がなく、表には「記録なし」', async () => {
    renderApp(
      '/',
      route(
        harvestInfo({
          date: '2026-10-02',
          todayCount: 30,
          monthCount: 80,
          daily: [
            day('2026-09-26', null),
            day('2026-09-27', null),
            day('2026-09-28', 10),
            day('2026-09-29', null),
            day('2026-09-30', null),
            day('2026-10-01', 50),
            day('2026-10-02', 30),
          ],
        }),
      ),
    );
    const band = await harvestBand();

    const dates = (testId: string) =>
      [...within(band).getByTestId(testId).querySelectorAll('svg rect.harvest-bar')].map((bar) =>
        bar.getAttribute('data-date'),
      );
    expect(dates('harvest-today-chart')).toEqual(['2026-09-28', '2026-10-01', '2026-10-02']);
    expect(dates('harvest-month-chart')).toEqual(['2026-10-01', '2026-10-02']);
    expect(
      within(within(band).getByTestId('harvest-today-chart')).getAllByRole('row'),
    ).toHaveLength(1 + 7);
    expect(
      within(within(band).getByTestId('harvest-today-chart')).getAllByText('記録なし'),
    ).toHaveLength(4);
  });

  it('数値の文字の説明（読み上げ用の表）に、日付と数を示す。手動の日は「（手動入力）」。手動の棒は、枠の形でも区別する', async () => {
    renderApp(
      '/',
      route(
        harvestInfo({
          daily: [day('2026-10-08', 4400, true), day('2026-10-09', 4320)],
          manualDates: ['2026-10-08'],
        }),
      ),
    );
    const band = await harvestBand();

    const chart = within(band).getByTestId('harvest-today-chart');
    const table = within(chart).getByRole('table', { name: '直近 7 日の日ごとの収穫数' });
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => [
        textOf(within(row).getByRole('rowheader')),
        textOf(within(row).getByRole('cell')),
      ]);
    expect(rows).toEqual([
      ['10/8', '4,400 個（手動入力）'],
      ['10/9（今日）', '4,320 個'],
    ]);
    expect(chart.querySelectorAll('rect.harvest-bar-manual')).toHaveLength(1);
  });

  it('日ごとの系列がない（以前の応答・記録が 1 日もない）ときは、グラフを出さない。値・アイコン・注記は、そのまま', async () => {
    renderApp('/', route(harvestInfo({ daily: [] })));
    const band = await harvestBand();

    expect(within(band).queryByTestId('harvest-today-chart')).toBeNull();
    expect(within(band).queryByTestId('harvest-month-chart')).toBeNull();
    expect(within(band).getByTestId('harvest-today-value').textContent).toBe('4,320');
    expect(band.querySelectorAll('.harvest-tile-head svg')).toHaveLength(2);
  });

  it('本日の記録がなく（値は「—」）、ほかの日の記録があるとき: 本日の棒はなく、ほかの日の棒を示す（今日のラベルは残る）', async () => {
    renderApp(
      '/',
      route(
        harvestInfo({
          todayCount: null,
          daily: [day('2026-10-07', 20), day('2026-10-08', 40), day('2026-10-09', null)],
        }),
      ),
    );
    const band = await harvestBand();

    const chart = within(band).getByTestId('harvest-today-chart');
    expect(chart.querySelectorAll('rect.harvest-bar')).toHaveLength(2);
    expect(chart.querySelector('rect.harvest-bar-today')).toBeNull();
    expect(chart.querySelector('.harvest-chart-label-today')?.textContent).toBe('今日');
    expect(within(band).getByTestId('harvest-today-value').textContent).toBe('—');
  });

  it('一部のロボットのデータが古いときの注記は、そのまま（グラフにも当てはまる。注記は、タイルの下の 1 か所）', async () => {
    renderApp('/', route(harvestInfo({ robotCount: 2, unavailableRobotCount: 1 })));
    const band = await harvestBand();

    const notes = within(band).getAllByTestId('harvest-notes');
    expect(notes).toHaveLength(1);
    expect(textOf(must(notes[0]))).toBe(
      '※ 2 台中 1 台のデータが古いため、少ない可能性があります。',
    );
    expect(
      must(band.querySelector('.harvest-tiles')).compareDocumentPosition(must(notes[0])) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('「収穫の情報」の帯: 注記', () => {
  it('該当する注記がなければ、注記の欄を出さない', async () => {
    renderApp('/', route(harvestInfo()));
    const band = await harvestBand();

    expect(within(band).queryByTestId('harvest-notes')).toBeNull();
  });

  it('今月に手動入力の日があるとき: 「※ 手動入力の値を含む（12/9 の 1 日分）」', async () => {
    renderApp('/', route(harvestInfo({ manualDates: ['2026-12-09'] })));

    const notes = await screen.findByTestId('harvest-notes');
    expect([...notes.querySelectorAll('li')].map(textOf)).toEqual([
      '※ 手動入力の値を含む（12/9 の 1 日分）',
    ]);
  });

  it('手動入力の日が複数なら、「・」でつないで日数を示す（12/9・12/12 の 2 日分）', async () => {
    renderApp('/', route(harvestInfo({ manualDates: ['2026-12-09', '2026-12-12'] })));

    const notes = await screen.findByTestId('harvest-notes');
    expect(textOf(notes)).toBe('※ 手動入力の値を含む（12/9・12/12 の 2 日分）');
  });

  it('本日が手動入力の値のとき: 「※ 本日は、手動入力の値」', async () => {
    renderApp('/', route(harvestInfo({ todayIsManual: true })));

    const notes = await screen.findByTestId('harvest-notes');
    expect([...notes.querySelectorAll('li')].map(textOf)).toEqual(['※ 本日は、手動入力の値']);
  });

  it('全台が古い・記録なし（M と N が同じ）のときは、データが古い旨の注記を出さない（値の「—」・「本日の記録がありません」で足りる）', async () => {
    renderApp('/', route(harvestInfo({ robotCount: 2, unavailableRobotCount: 2 })));
    const band = await harvestBand();

    expect(within(band).queryByTestId('harvest-notes')).toBeNull();
    expect(textOf(band)).not.toContain('データが古い');
  });

  it('1 台だけのロボットが古い・記録なしのときも、注記を出さない（全台だから）', async () => {
    renderApp(
      '/',
      route(harvestInfo({ robotCount: 1, unavailableRobotCount: 1, todayCount: null })),
    );
    const band = await harvestBand();

    expect(within(band).queryByTestId('harvest-notes')).toBeNull();
  });

  it('全台が古くても、手動入力の注記は出す（手動の注記は、台数に関係しない）', async () => {
    renderApp(
      '/',
      route(
        harvestInfo({
          robotCount: 1,
          unavailableRobotCount: 1,
          todayIsManual: true,
          manualDates: ['2026-10-09'],
        }),
      ),
    );

    const notes = await screen.findByTestId('harvest-notes');
    expect([...notes.querySelectorAll('li')].map(textOf)).toEqual([
      '※ 手動入力の値を含む（10/9 の 1 日分）',
      '※ 本日は、手動入力の値',
    ]);
  });

  it('一部のロボットだけが古い・記録なしのとき（0 < M < N）: 「※ N 台中 M 台のデータが古いため、少ない可能性があります」', async () => {
    renderApp('/', route(harvestInfo({ robotCount: 2, unavailableRobotCount: 1 })));

    const notes = await screen.findByTestId('harvest-notes');
    expect([...notes.querySelectorAll('li')].map(textOf)).toEqual([
      '※ 2 台中 1 台のデータが古いため、少ない可能性があります。',
    ]);
  });

  it('複数の注記は、1 か所（1 つの一覧）に、手動（今月）→ 本日の手動 → データが古い、の順にまとめる', async () => {
    renderApp(
      '/',
      route(
        harvestInfo({
          manualDates: ['2026-10-05', '2026-10-09'],
          todayIsManual: true,
          robotCount: 3,
          unavailableRobotCount: 2,
        }),
      ),
    );
    const band = await harvestBand();

    const notes = within(band).getAllByTestId('harvest-notes');
    expect(notes).toHaveLength(1);
    expect([...must(notes[0]).querySelectorAll('li')].map(textOf)).toEqual([
      '※ 手動入力の値を含む（10/5・10/9 の 2 日分）',
      '※ 本日は、手動入力の値',
      '※ 3 台中 2 台のデータが古いため、少ない可能性があります。',
    ]);
    // 注記は、タイルの下（タイルの一覧の後ろ）
    expect(
      must(band.querySelector('.harvest-tiles')).compareDocumentPosition(must(notes[0])) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('「収穫の情報」の帯: 狭い幅（900px 以下）', () => {
  const css = readFileSync(
    resolve(import.meta.dirname, '../../../src/frontend/styles/app.css'),
    'utf8',
  );

  /** 指定した幅の以下のメディアクエリの中身。 */
  function mediaBlock(query: string): string {
    const start = css.indexOf(query);
    if (start < 0) {
      return '';
    }
    let depth = 0;
    for (let index = css.indexOf('{', start); index < css.length; index += 1) {
      depth += css[index] === '{' ? 1 : css[index] === '}' ? -1 : 0;
      if (depth === 0) {
        return css.slice(start, index + 1);
      }
    }
    return '';
  }

  it('広い幅では、2 つのタイルを横に並べ、900px 以下では、縦（1 列）に積む。横にあふれない', () => {
    expect(css).toMatch(
      /\.harvest-tiles\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    );
    const blocks = [...css.matchAll(/@media \(max-width: 900px\)/g)].map((match) =>
      mediaBlock(css.slice(match.index)),
    );
    expect(
      blocks.some((block) => /\.harvest-tiles\s*\{[^}]*grid-template-columns:\s*1fr\b/.test(block)),
    ).toBe(true);
  });

  it('値の長い数字が折り返せる（タイルの幅を超えない）よう、タイルは minmax(0, 1fr) の列で、値の要素が縮められる', () => {
    expect(css).toMatch(/\.harvest-tile\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.harvest-reading\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  it('タイルの幅が足りるとき（コンテナクエリ。内側の幅 370px 以上 ≒ タイル 約 400px）は、収穫量（左。最小 10rem）とグラフ（右）を、横に並べる。画面幅では切り替えない', () => {
    expect(css).toMatch(/\.harvest-tile\s*\{[^}]*container-type:\s*inline-size/);
    const block = mediaBlock('@container (min-width: 370px)');
    expect(block).toMatch(
      /\.harvest-tile-body\s*\{[^}]*grid-template-columns:\s*minmax\(10rem,\s*2fr\)\s+minmax\(0,\s*3fr\)/,
    );
    // 横並びでは、グラフの上の余白（縦並びでは 8px）を、なくす
    expect(block).toMatch(/\.harvest-tile-body\s*>\s*\.harvest-chart\s*\{[^}]*margin-top:\s*0/);
    // 縦並び（既定）は、DOM の順のまま縦に積む
    expect(css).toMatch(
      /\.harvest-tile-body,\s*\.harvest-tile-figures\s*\{[^}]*flex-direction:\s*column/,
    );
  });

  it('色は、既存のトークンだけで指定する（色の値を、直接は書かない）', () => {
    const harvestRules = [...css.matchAll(/\.harvest-[a-z-]+[^{]*\{[^}]*\}/g)]
      .map((match) => match[0])
      .join('\n');
    expect(harvestRules.length).toBeGreaterThan(0);
    expect(harvestRules).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
});

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('テストの前提: 要素がある');
  }
  return value;
}
