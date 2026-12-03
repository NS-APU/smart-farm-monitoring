/**
 * 「収穫の情報」のミニ棒グラフ（自前の SVG。#619 の論点 5）。日ごとの収穫数を、1 日 1 本の棒で示す。
 * - 値のある日だけ棒。記録のない日は、棒なし（欠け）。0 の日は、低い枠だけの印（0 として示す）
 * - 収穫量は判定ではないため、棒は中立の色。今日は、色（濃い塗り）に加えて、枠と、ラベル「今日」でも強調する。手動入力の日は、枠の破線で区別する
 * - 絵（SVG）は読み上げの対象から外し、日付と数の表（visually-hidden）を、読み上げ用の説明として持つ
 * 幅は、タイルの幅いっぱい（`preserveAspectRatio="none"`。棒の間隔・幅は、幅に合わせて伸び縮みする）。ラベルは、SVG の外（HTML）に置く。
 */

import type { ReactNode } from 'react';
import type { HarvestDailyPoint } from '@smart-farm/shared/schemas/harvest';
import { MESSAGES } from '../i18n/messages.ts';
import { formatCount, formatMonthDay } from './format.ts';
import { barsOf, type ChartBar } from './harvest-chart-model.ts';

/** 1 日分の幅（SVG の座標。棒の幅は、この中の BAR_WIDTH で、残りが間隔）。 */
const SLOT_WIDTH = 10;
const BAR_WIDTH = 6;
const BAR_OFFSET = (SLOT_WIDTH - BAR_WIDTH) / 2;
const CHART_HEIGHT = 40;
/** 棒の最大の高さ（上に、今日の枠線の余白を残す）。 */
const MAX_BAR_HEIGHT = CHART_HEIGHT - 3;
/** 1 日分の、描画の幅の上限（px）。日数が少ないとき（月初など）に、棒が横に広がりすぎないようにする。 */
const MAX_SLOT_PX = 52;
/** 描画の幅の下限（px）。1 日だけのとき、ラベル（今日 月/日）が収まるように。 */
const MIN_PLOT_PX = 120;
/** 値のある日の、棒の最小の高さ（最大に比べて小さくても、見えるように）。 */
const MIN_BAR_HEIGHT = 3;
/** 0 の日の印の高さ。 */
const ZERO_BAR_HEIGHT = 2;

export interface HarvestMiniChartProps {
  readonly testId: string;
  /** 図の説明（見える題名。読み上げ用の表の名前も、同じ）。 */
  readonly title: string;
  readonly unit: string;
  readonly points: readonly HarvestDailyPoint[];
  /** 今日（YYYY-MM-DD）。 */
  readonly today: string;
  /** `each`: 1 日ごとに日（1〜31）。`ends`: 最初の日と、今日だけ。 */
  readonly labelMode: 'each' | 'ends';
}

function barClassName(bar: ChartBar): string {
  return [
    'harvest-bar',
    bar.isToday ? 'harvest-bar-today' : '',
    bar.count === 0 ? 'harvest-bar-zero' : '',
    bar.isManual ? 'harvest-bar-manual' : '',
  ]
    .filter((name) => name !== '')
    .join(' ');
}

function barHeight(ratio: number): number {
  return ratio === 0 ? ZERO_BAR_HEIGHT : Math.max(MIN_BAR_HEIGHT, MAX_BAR_HEIGHT * ratio);
}

function dayOfMonth(dateKey: string): string {
  return formatMonthDay(dateKey).split('/')[1] ?? MESSAGES.common.missingValue;
}

/** 読み上げ用の表の、1 日分の数の文字。 */
function countText(bar: ChartBar, unit: string): string {
  const { dashboard } = MESSAGES;
  if (bar.count === null) {
    return dashboard.harvestChartMissing;
  }
  return `${formatCount(bar.count)} ${unit}${bar.isManual ? dashboard.harvestChartManual : ''}`;
}

function Labels(props: {
  readonly bars: readonly ChartBar[];
  readonly labelMode: 'each' | 'ends';
}): ReactNode {
  const { bars, labelMode } = props;
  const { dashboard } = MESSAGES;
  const first = bars[0];
  if (labelMode === 'ends') {
    const today = bars.find((bar) => bar.isToday);
    // 1 日だけ（月の初日）のときは、最初の日と今日が同じため、今日だけを示す
    return (
      <div className="harvest-chart-labels harvest-chart-labels-ends" aria-hidden="true">
        {first === undefined || first === today ? null : <span>{formatMonthDay(first.date)}</span>}
        {today === undefined ? null : (
          <span className="harvest-chart-label-today">
            {dashboard.harvestChartToday} {formatMonthDay(today.date)}
          </span>
        )}
      </div>
    );
  }
  return (
    <div
      className="harvest-chart-labels harvest-chart-labels-each"
      style={{ gridTemplateColumns: `repeat(${String(bars.length)}, minmax(0, 1fr))` }}
      aria-hidden="true"
    >
      {bars.map((bar) => (
        <span key={bar.date} className={bar.isToday ? 'harvest-chart-label-today' : undefined}>
          {bar.isToday ? dashboard.harvestChartToday : dayOfMonth(bar.date)}
        </span>
      ))}
    </div>
  );
}

export function HarvestMiniChart(props: HarvestMiniChartProps): ReactNode {
  const { dashboard } = MESSAGES;
  const bars = barsOf(props.points, props.today);
  if (bars.length === 0) {
    return null;
  }
  return (
    <figure className="harvest-chart" data-testid={props.testId}>
      <figcaption className="harvest-chart-title">{props.title}</figcaption>
      <div
        className="harvest-chart-plot"
        style={{ maxWidth: Math.max(MIN_PLOT_PX, bars.length * MAX_SLOT_PX) }}
      >
        <svg
          viewBox={`0 0 ${String(bars.length * SLOT_WIDTH)} ${String(CHART_HEIGHT)}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <line
            className="harvest-chart-baseline"
            x1="0"
            x2={bars.length * SLOT_WIDTH}
            y1={CHART_HEIGHT}
            y2={CHART_HEIGHT}
            vectorEffect="non-scaling-stroke"
          />
          {bars.map((bar, index) => {
            if (bar.ratio === null) {
              return null;
            }
            const height = barHeight(bar.ratio);
            return (
              <rect
                key={bar.date}
                className={barClassName(bar)}
                data-date={bar.date}
                x={index * SLOT_WIDTH + BAR_OFFSET}
                y={CHART_HEIGHT - height}
                width={BAR_WIDTH}
                height={height}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        <Labels bars={bars} labelMode={props.labelMode} />
      </div>
      <div className="visually-hidden">
        <table aria-label={props.title}>
          <thead>
            <tr>
              <th scope="col">{dashboard.harvestChartDate}</th>
              <th scope="col">{dashboard.harvestChartCount}</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((bar) => (
              <tr key={bar.date}>
                <th scope="row">
                  {formatMonthDay(bar.date)}
                  {bar.isToday ? `（${dashboard.harvestChartToday}）` : ''}
                </th>
                <td>{countText(bar, props.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
