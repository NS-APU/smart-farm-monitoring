/**
 * メトリクスの推移の折れ線グラフ（SVG。UC-03、FR-6.5）。
 * 背景の帯は、判断基準の区分（正常・注意・異常。色だけに頼らないよう、凡例の文字でも示す）、
 * 破線は期間の値。区間にデータがない（欠損）ところは、線を途切れさせる（0 で代用しない）。
 * 点をタップ（クリック）・フォーカス・ホバー（マウスを載せる）すると、日時・値・状態を、グラフの下に表示する（SC-03-2。`title` だけに頼らない）。ホバーを外すと、選択中の点に戻る。
 * Tab で止まるのは 1 点だけで、矢印キー（←→・↑↓）・Home・End で、前後の点へ移る。
 * ハウスで、配下の設備が複数のときは、設備ごとの線（細い線。線の種類〔実線・破線など〕と点の形で区別し、色だけに頼らない）を重ね、
 * 最悪の設備の系列（`points`）を太線で強調する。選べる点は、最悪の系列だけで、読み出しに、その時点の設備ごとの値を示す（凡例も、線の種類・点の形で示す）。
 */

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { criterionStatusAt, type CriterionBand } from '@smart-farm/shared/criteria-text';
import { STATUS_LABELS } from '@smart-farm/shared/constants/status';
import type {
  EquipmentSeries,
  SeriesPoint,
  SeriesResponse,
} from '@smart-farm/shared/schemas/evaluation';
import { MESSAGES } from '../i18n/messages.ts';
import { formatBucketFullLabel, formatBucketLabel } from './bucket-label.ts';
import {
  computeDomain,
  formatTick,
  labelIndices,
  niceStep,
  niceTicks,
  splitSegments,
  toLinePath,
  type Margin,
  type Point,
} from './chart-geometry.ts';

const WIDTH = 720;
const HEIGHT = 260;
const MAX_X_LABELS = 8;
/** 縦軸の目盛りの文字（12px）の、1文字あたりの幅（概算）。 */
const TICK_CHAR_WIDTH = 7;
/** 目盛りの文字と軸の間隔。 */
const TICK_LABEL_GAP = 8;
/** 目盛りの文字の左の余白。 */
const EDGE_PADDING = 8;

/** 設備ごとの線の種類（線のダッシュ）と点の形。設備の並びの順に使い、足りなければ繰り返す（色だけに頼らない）。 */
const EQUIPMENT_DASHES = ['', '7 4', '2 4', '9 3 2 3', '1 5'] as const;
const EQUIPMENT_MARKERS = ['circle', 'square', 'triangle', 'diamond', 'cross'] as const;
type EquipmentMarker = (typeof EQUIPMENT_MARKERS)[number];
const MARKER_SIZE = 4;

function markerAt(kind: EquipmentMarker, x: number, y: number): ReactNode {
  const r = MARKER_SIZE;
  switch (kind) {
    case 'circle':
      return <circle className="chart-equipment-marker" cx={x} cy={y} r={r - 0.5} />;
    case 'square':
      return (
        <rect
          className="chart-equipment-marker"
          x={x - r + 0.5}
          y={y - r + 0.5}
          width={(r - 0.5) * 2}
          height={(r - 0.5) * 2}
        />
      );
    case 'triangle':
      return (
        <polygon
          className="chart-equipment-marker"
          points={`${String(x)},${String(y - r)} ${String(x + r)},${String(y + r - 1)} ${String(x - r)},${String(y + r - 1)}`}
        />
      );
    case 'diamond':
      return (
        <polygon
          className="chart-equipment-marker"
          points={`${String(x)},${String(y - r)} ${String(x + r)},${String(y)} ${String(x)},${String(y + r)} ${String(x - r)},${String(y)}`}
        />
      );
    case 'cross':
      return (
        <path
          className="chart-equipment-marker chart-equipment-cross"
          d={`M${String(x - r)},${String(y - r)}L${String(x + r)},${String(y + r)}M${String(x - r)},${String(y + r)}L${String(x + r)},${String(y - r)}`}
        />
      );
  }
}

/** 凡例の見本（線の種類と点の形）。 */
function LegendSwatch(props: {
  readonly dash: string;
  readonly marker: EquipmentMarker | null;
  readonly worst: boolean;
}): ReactNode {
  return (
    <svg className="chart-legend-swatch" viewBox="0 0 32 12" width={32} height={12} aria-hidden>
      <line
        className={props.worst ? 'chart-line chart-line-worst' : 'chart-equipment-line'}
        x1={1}
        x2={31}
        y1={6}
        y2={6}
        {...(props.dash === '' ? {} : { strokeDasharray: props.dash })}
      />
      {props.marker === null ? null : markerAt(props.marker, 16, 6)}
    </svg>
  );
}

export interface LineChartProps {
  /** メトリクスの名前（グラフの説明に使う）。 */
  readonly title: string;
  readonly unit: string;
  readonly points: readonly SeriesPoint[];
  readonly bucket: SeriesResponse['bucket'];
  /** 判断基準の区分の範囲（背景の帯）。判断基準のない指標は空。 */
  readonly bands: readonly CriterionBand[];
  readonly average: number | null;
  /** ハウスで、配下の設備が複数のときの、設備ごとの系列。空（既定）なら、`points` の 1 本だけを描く。 */
  readonly equipmentSeries?: readonly EquipmentSeries[];
  /** 値の表示（点の説明）に使う整形。 */
  readonly formatValue: (value: number) => string;
  /**
   * 読み出しに「状態」（判断基準の区分）を示すか。既定は true。判定をしないグラフ（人の介入の推移）は、false にして、
   * 状態の行を出さない（判断基準の帯・期間の値の線も、渡さない）。
   */
  readonly showStatus?: boolean;
  /** 点を選ぶ前の、読み出しの案内。既定は、状態を含む案内。 */
  readonly readoutHint?: string;
}

export function LineChart(props: LineChartProps): ReactNode {
  const { points, bands, average } = props;
  const equipmentSeries = props.equipmentSeries ?? [];
  const hasEquipmentSeries = equipmentSeries.length > 0;
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const pointRefs = useRef(new Map<number, SVGGElement>());
  const values = points.flatMap((point) => (point.value === null ? [] : [point.value]));
  // 縦軸の範囲は、設備ごとの値も含める
  const domainValues = [
    ...values,
    ...equipmentSeries.flatMap((item) =>
      item.points.flatMap((point) => (point.value === null ? [] : [point.value])),
    ),
  ];
  const domain = computeDomain(domainValues);
  const step = niceStep(domain.max - domain.min, 4);
  const ticks = niceTicks(domain, 4);
  const tickLabels = ticks.map((tick) => formatTick(tick, step));
  // 左の余白は、縦軸の目盛りの文字の幅に合わせる（グラフが、左右に偏らず、余計な隙間もできない）
  const longestTick = Math.max(...tickLabels.map((label) => label.length));
  const MARGIN: Margin = {
    top: 16,
    right: 24,
    bottom: 34,
    left: longestTick * TICK_CHAR_WIDTH + TICK_LABEL_GAP + EDGE_PADDING,
  };
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;

  const xOf = (index: number): number =>
    MARGIN.left + (points.length <= 1 ? plotWidth / 2 : (plotWidth * index) / (points.length - 1));
  const yOf = (value: number): number =>
    MARGIN.top + plotHeight * (1 - (value - domain.min) / (domain.max - domain.min));

  const plotted: (Point | null)[] = points.map((point, index) =>
    point.value === null ? null : { x: xOf(index), y: yOf(point.value) },
  );
  const segments = splitSegments(points.map((point) => point.value));

  // 値のある点だけを、選べる（矢印キーの移動も、欠損の区間は飛ばす）
  const selectable = points.flatMap((point, index) => (point.value === null ? [] : [index]));
  const tabbable = selected ?? selectable.at(-1);
  const moveTo = (index: number | undefined): void => {
    if (index !== undefined) {
      // キーで選んだ点を示す（ポインターが別の点の上に残っていても、ホバーより優先する）
      setHovered(null);
      setSelected(index);
      pointRefs.current.get(index)?.focus();
    }
  };
  const onPointKeyDown = (event: KeyboardEvent<SVGGElement>, index: number): void => {
    const position = selectable.indexOf(index);
    const targets: Record<string, number | undefined> = {
      ArrowRight: selectable[position + 1],
      ArrowDown: selectable[position + 1],
      ArrowLeft: selectable[position - 1],
      ArrowUp: selectable[position - 1],
      Home: selectable[0],
      End: selectable.at(-1),
    };
    if (event.key in targets) {
      event.preventDefault();
      moveTo(targets[event.key]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelected(index);
    }
  };

  // 読み出しは、ホバー中の点（なければ、選択中の点）
  const shown = hovered ?? selected;
  const selectedPoint = shown === null ? undefined : points[shown];
  const selectedValue = selectedPoint?.value ?? null;
  const selectedStatus = selectedValue === null ? null : criterionStatusAt(bands, selectedValue);
  const showStatus = props.showStatus ?? true;

  return (
    <>
      <svg
        className="line-chart"
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        role="group"
        aria-label={MESSAGES.viewpoint.lineChartLabel(props.title, values.length)}
      >
        {bands
          .filter((band) => band.to > domain.min && band.from < domain.max)
          .map((band) => {
            const top = yOf(Math.min(band.to, domain.max));
            const bottom = yOf(Math.max(band.from, domain.min));
            return (
              <rect
                key={`${band.status}-${String(band.from)}`}
                className={`chart-band chart-band-${band.status.toLowerCase()}`}
                x={MARGIN.left}
                y={top}
                width={plotWidth}
                height={bottom - top}
              />
            );
          })}

        {ticks.map((tick, tickIndex) => (
          <g key={tick}>
            <line
              className="chart-grid"
              x1={MARGIN.left}
              x2={WIDTH - MARGIN.right}
              y1={yOf(tick)}
              y2={yOf(tick)}
            />
            <text
              className="chart-axis-text"
              x={MARGIN.left - TICK_LABEL_GAP}
              y={yOf(tick)}
              textAnchor="end"
              dy="0.32em"
            >
              {tickLabels[tickIndex]}
            </text>
          </g>
        ))}

        {labelIndices(points.length, MAX_X_LABELS).map((index) => (
          <text
            key={points[index]?.at}
            className="chart-axis-text"
            x={xOf(index)}
            y={HEIGHT - MARGIN.bottom + 20}
            textAnchor="middle"
          >
            {formatBucketLabel(points[index]?.at ?? '', props.bucket)}
          </text>
        ))}
        <line
          className="chart-axis"
          x1={MARGIN.left}
          x2={WIDTH - MARGIN.right}
          y1={HEIGHT - MARGIN.bottom}
          y2={HEIGHT - MARGIN.bottom}
        />

        {average === null ? null : (
          <line
            className="chart-average"
            data-testid="chart-average-line"
            x1={MARGIN.left}
            x2={WIDTH - MARGIN.right}
            y1={yOf(average)}
            y2={yOf(average)}
          />
        )}

        {equipmentSeries.map((item, itemIndex) => {
          const dash = EQUIPMENT_DASHES[itemIndex % EQUIPMENT_DASHES.length] ?? '';
          const marker = EQUIPMENT_MARKERS[itemIndex % EQUIPMENT_MARKERS.length] ?? 'circle';
          const itemPlotted = item.points.map((point, index) =>
            point.value === null ? null : { x: xOf(index), y: yOf(point.value) },
          );
          return (
            <g
              key={item.equipmentId}
              className="chart-equipment"
              data-testid={`chart-equipment-${item.equipmentId}`}
              aria-hidden
            >
              {splitSegments(item.points.map((point) => point.value)).map((segment) => {
                const segmentPoints = segment.flatMap((index) => {
                  const point = itemPlotted[index];
                  return point === null || point === undefined ? [] : [point];
                });
                return segmentPoints.length > 1 ? (
                  <path
                    key={segment[0]}
                    className="chart-equipment-line"
                    d={toLinePath(segmentPoints)}
                    {...(dash === '' ? {} : { strokeDasharray: dash })}
                  />
                ) : null;
              })}
              {itemPlotted.map((point, index) =>
                point === null ? null : (
                  <g key={item.points[index]?.at}>{markerAt(marker, point.x, point.y)}</g>
                ),
              )}
            </g>
          );
        })}

        {segments.map((segment) => {
          const segmentPoints = segment.flatMap((index) => {
            const point = plotted[index];
            return point === null || point === undefined ? [] : [point];
          });
          return segmentPoints.length > 1 ? (
            <path
              key={segment[0]}
              className={hasEquipmentSeries ? 'chart-line chart-line-worst' : 'chart-line'}
              d={toLinePath(segmentPoints)}
            />
          ) : null;
        })}

        {plotted.map((point, index) => {
          const source = points[index];
          if (point === null || source?.value === null || source === undefined) {
            return null;
          }
          const label = MESSAGES.viewpoint.chartPointLabel(
            formatBucketLabel(source.at, props.bucket),
            props.formatValue(source.value),
          );
          return (
            <g
              key={source.at}
              ref={(element) => {
                if (element === null) {
                  pointRefs.current.delete(index);
                } else {
                  pointRefs.current.set(index, element);
                }
              }}
              className="chart-point"
              role="button"
              tabIndex={index === tabbable ? 0 : -1}
              aria-label={label}
              aria-pressed={selected === index}
              onClick={() => {
                setSelected(index);
              }}
              onFocus={() => {
                setSelected(index);
              }}
              onKeyDown={(event) => {
                onPointKeyDown(event, index);
              }}
              onPointerEnter={(event) => {
                // タッチは、ホバーがない（指を離したあとも、ホバーが残らないようにする）
                if (event.pointerType !== 'touch') {
                  setHovered(index);
                }
              }}
              onPointerLeave={() => {
                setHovered(null);
              }}
            >
              {/* 指で押しやすいよう、見えない大きな当たりを重ねる */}
              <circle className="chart-hit" cx={point.x} cy={point.y} r={12} />
              <circle className="chart-dot" cx={point.x} cy={point.y} r={3.5}>
                <title>{label}</title>
              </circle>
            </g>
          );
        })}
      </svg>
      <div className="chart-readout" data-testid="chart-readout" aria-live="polite">
        {selectedPoint === undefined || selectedValue === null ? (
          <p className="muted">{props.readoutHint ?? MESSAGES.viewpoint.chartReadoutHint}</p>
        ) : (
          <dl>
            <div>
              <dt>{MESSAGES.viewpoint.chartReadoutTime}</dt>
              <dd>{formatBucketFullLabel(selectedPoint.at, props.bucket)}</dd>
            </div>
            <div>
              <dt>{MESSAGES.viewpoint.chartReadoutValue}</dt>
              <dd>{props.formatValue(selectedValue)}</dd>
            </div>
            {showStatus ? (
              <div>
                <dt>{MESSAGES.viewpoint.chartReadoutStatus}</dt>
                <dd>
                  {selectedStatus === null
                    ? MESSAGES.viewpoint.noJudgement
                    : STATUS_LABELS[selectedStatus]}
                </dd>
              </div>
            ) : null}
          </dl>
        )}
        {hasEquipmentSeries && shown !== null && selectedValue !== null ? (
          <ul className="chart-readout-equipment" data-testid="chart-readout-equipment">
            {equipmentSeries.map((item) => {
              const itemPoint = item.points[shown];
              return (
                <li key={item.equipmentId}>
                  <span>{item.equipmentName}</span>{' '}
                  <strong>
                    {itemPoint === undefined || itemPoint.value === null
                      ? MESSAGES.viewpoint.chartEquipmentNoValue
                      : props.formatValue(itemPoint.value)}
                  </strong>
                  {itemPoint?.isWorst === true ? (
                    <span className="chart-readout-worst">
                      （{MESSAGES.viewpoint.chartEquipmentWorst}）
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      {hasEquipmentSeries ? (
        <ul
          className="chart-equipment-legend"
          data-testid="chart-equipment-legend"
          aria-label={MESSAGES.viewpoint.chartEquipmentLegend}
        >
          <li>
            <LegendSwatch dash="" marker={null} worst />
            <span>{MESSAGES.viewpoint.chartEquipmentWorstLine}</span>
          </li>
          {equipmentSeries.map((item, itemIndex) => (
            <li key={item.equipmentId}>
              <LegendSwatch
                dash={EQUIPMENT_DASHES[itemIndex % EQUIPMENT_DASHES.length] ?? ''}
                marker={EQUIPMENT_MARKERS[itemIndex % EQUIPMENT_MARKERS.length] ?? 'circle'}
                worst={false}
              />
              <span>{item.equipmentName}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
