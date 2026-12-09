/**
 * 「収穫の情報」のミニ棒グラフ（自前の SVG）。日ごとの収穫数を、1 日 1 本の棒で示す。
 * - 値のある日だけ棒。記録のない日は、棒なし（欠け）。0 の日は、低い枠だけの印（0 として示す）
 * - 収穫量は判定ではないため、棒は中立の色。今日は、色（濃い塗り）に加えて、枠と、ラベル「今日」でも強調する。手動入力の日は、枠の破線で区別する
 * - 絵（SVG）は読み上げの対象から外し、日付と数の表（visually-hidden）を、読み上げ用の説明として持つ
 * - ツールチップ: 1 日分の縦の列（棒の上の空白、記録のない日を含む）にホバー（マウス・ペン）・タップで、その日の日付と収穫数を示す。
 *   マウスは、離れると少し待って閉じる（ツールチップの上へ動いても消えない。クリックでは閉じない）。タッチは、タップで開閉を切り替える。
 *   Esc・外側のタップで閉じる。開くのは同時に 1 つ（2 種のグラフの間でも）。見た目だけの表示（読み上げは表。二重にしない）で、キーボードでは開かない（Tab の停止点を置かない）
 * 幅は、タイルの幅いっぱい（`preserveAspectRatio="none"`。棒の間隔・幅は、幅に合わせて伸び縮みする）。ラベルは、SVG の外（HTML）に置く。
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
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
/** マウスが、列・ツールチップから離れてから、ツールチップを閉じるまでの待ち（ツールチップの上へ動けるように）。 */
const CLOSE_DELAY_MS = 200;
/** ツールチップを開いたことを、ほかのグラフへ知らせる（開くのは同時に 1 つ）。 */
const OPEN_EVENT = 'harvest-chart-open';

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

/** ホバーで開閉する入力（マウス・ペン）か。タッチは、タップ（click）で切り替える。 */
function isHoverPointer(pointerType: string | null): boolean {
  return pointerType === 'mouse' || pointerType === 'pen';
}

function barClassName(bar: ChartBar, isActive: boolean): string {
  return [
    'harvest-bar',
    isActive ? 'is-active' : '',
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

/** 1 日分の日付の文字（表・ツールチップ）。今日は「（今日）」を添える。 */
function dateText(bar: ChartBar): string {
  return `${formatMonthDay(bar.date)}${bar.isToday ? `（${MESSAGES.dashboard.harvestChartToday}）` : ''}`;
}

/** 1 日分の数の文字（表・ツールチップ）。 */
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
  const chartId = useId();

  /** ツールチップを開いている日（同時に 1 つ。棒・列の強調も、これに従う）。 */
  const [openDate, setOpenDate] = useState<string | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 直近の押下の入力の種類。タッチのタップと、マウスのクリックで、click の扱いを分ける。 */
  const pointerType = useRef<string | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  const open = useCallback(
    (date: string) => {
      cancelClose();
      setOpenDate(date);
      document.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: chartId }));
    },
    [cancelClose, chartId],
  );
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setOpenDate(null);
    }, CLOSE_DELAY_MS);
  }, [cancelClose]);

  useEffect(() => cancelClose, [cancelClose]);

  // 開いている間だけ、Esc（マウスを動かさなくても閉じられる）・外側のタップ・ほかのグラフが開いたときに閉じる
  const isOpen = openDate !== null;
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpenDate(null);
      }
    };
    const onPointerDown = (event: globalThis.PointerEvent): void => {
      if (!(event.target instanceof Node) || plotRef.current?.contains(event.target) !== true) {
        setOpenDate(null);
      }
    };
    const onOtherOpen = (event: Event): void => {
      if (event instanceof CustomEvent && event.detail !== chartId) {
        setOpenDate(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener(OPEN_EVENT, onOtherOpen);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener(OPEN_EVENT, onOtherOpen);
    };
  }, [isOpen, chartId]);

  if (bars.length === 0) {
    return null;
  }

  /** 列の操作: ホバー（マウス・ペン）・タップ・クリック。 */
  const columnHandlers = (date: string) => ({
    onPointerEnter: (event: PointerEvent): void => {
      if (isHoverPointer(event.pointerType)) {
        open(date);
      }
    },
    onPointerDown: (event: PointerEvent): void => {
      pointerType.current = event.pointerType;
    },
    onClick: (): void => {
      const type = pointerType.current;
      pointerType.current = null;
      // マウスは、ホバーで開いているため、クリックでは閉じない。タッチ（と、ポインターを経ない操作）は、同じ列なら閉じ、別の列なら移る
      if (isHoverPointer(type) || openDate !== date) {
        open(date);
      } else {
        setOpenDate(null);
      }
    },
  });

  const openIndex = bars.findIndex((bar) => bar.date === openDate);
  const openBar = bars[openIndex];
  /** ツールチップの位置（列の中心の、グラフの幅に対する割合）。この割合の分だけ、ツールチップ自身を左へずらすと、端の列は、端にそろう。 */
  const anchor = Math.round(((openIndex + 0.5) / bars.length) * 10000) / 100;
  return (
    <figure className="harvest-chart" data-testid={props.testId}>
      <figcaption className="harvest-chart-title">{props.title}</figcaption>
      <div
        className="harvest-chart-plot"
        style={{ maxWidth: Math.max(MIN_PLOT_PX, bars.length * MAX_SLOT_PX) }}
        ref={plotRef}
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
                className={barClassName(bar, bar.date === openDate)}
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
        {/* 1 日分の縦の列（見た目だけの操作の層。読み上げは、下の表。Tab の停止点にしない）。ツールチップも、この層の中に置く（列からツールチップへ動いても、層からは出ない） */}
        <div
          className="harvest-chart-hits"
          style={{ gridTemplateColumns: `repeat(${String(bars.length)}, minmax(0, 1fr))` }}
          aria-hidden="true"
          onPointerEnter={(event) => {
            if (isHoverPointer(event.pointerType)) {
              cancelClose();
            }
          }}
          onPointerLeave={(event) => {
            if (isHoverPointer(event.pointerType)) {
              scheduleClose();
            }
          }}
        >
          {bars.map((bar) => (
            <div
              key={bar.date}
              className={`harvest-chart-hit${bar.date === openDate ? ' is-active' : ''}`}
              data-testid={`${props.testId}-day-${bar.date}`}
              data-date={bar.date}
              {...columnHandlers(bar.date)}
            />
          ))}
          {openBar === undefined ? null : (
            <div
              className="harvest-chart-tooltip"
              data-testid={`${props.testId}-tooltip`}
              style={{
                left: `${String(anchor)}%`,
                transform: `translateX(-${String(anchor)}%)`,
              }}
            >
              <span className="harvest-chart-tooltip-date">{dateText(openBar)}</span>
              <span className="harvest-chart-tooltip-count">{countText(openBar, props.unit)}</span>
            </div>
          )}
        </div>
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
                <th scope="row">{dateText(bar)}</th>
                <td>{countText(bar, props.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
