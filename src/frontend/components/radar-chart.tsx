/**
 * 満足度のレーダーチャート（SVG。UC-21、FR-6.9）。満足度以外の9観点の 1〜5 スターを、軸ごとに示す。
 * 未入力の軸は、点を打たず、ラベルに「未入力」と示す（0 で代用しない）。多角形は、入力済みの軸だけを結ぶ。
 *
 * 表示の範囲（viewBox）は、チャート本体と、軸のラベルの範囲に合わせて求める（原点＝チャートの中心）。
 * ラベルの範囲は、描画したあとに、ブラウザで実際の文字の大きさを測って求める（フォントによって幅が違うため）。
 * 測れない環境では、文字数からの見積もりを使う。ラベルが切れず、左右・上下の余白が揃い、余計な隙間ができない。
 * 画面の幅が狭い（スマートフォン）ときは、半径を小さくして、ラベルの文字が読める大きさのまま収める。
 * 判断基準（`criterion`）を渡すと、背景に、正常・注意・異常の範囲を、同心の多角形の色で示す。
 * 色だけに頼らないよう、真上の軸の脇に、範囲ごとの名称と条件（例: 「注意 3.0以上4.0未満」）の文字を添える。
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { STATUS_LABELS } from '@smart-farm/shared/constants/status';
import { criterionBands, describeCriterionRows } from '@smart-farm/shared/criteria-text';
import type { Criterion } from '@smart-farm/shared/schemas/criteria';
import { useMediaQuery } from '../hooks/use-media-query.ts';
import { MESSAGES } from '../i18n/messages.ts';
import {
  radarDirections,
  radarLabelLayout,
  radarPoint,
  toPointsAttribute,
  unionRects,
  type Point,
  type Rect,
} from './chart-geometry.ts';

const CENTER: Point = { x: 0, y: 0 };
/** 軸ラベルの文字の大きさ（viewBox の単位）。 */
const LABEL_FONT_SIZE = 14;
const SCALE_FONT_SIZE = 12;
const BAND_LABEL_FONT_SIZE = 11;
/** ラベルを、左右どちらの端に寄せるかの境目（軸の向きの横成分）。 */
const SIDE_THRESHOLD = 0.3;
/** 表示の範囲の外側の余白（viewBox の単位）。 */
const FRAME_PADDING = 8;
/** 画面の幅が狭いと見なす条件（この幅以下で、小さいチャートにする）。 */
export const COMPACT_QUERY = '(max-width: 480px)';

const PROFILES = {
  normal: { radius: 150, offset: 18 },
  compact: { radius: 90, offset: 16 },
} as const;

export interface RadarAxis {
  readonly name: string;
  /** 1〜max。未入力は null。 */
  readonly score: number | null;
}

export interface RadarChartProps {
  readonly axes: readonly RadarAxis[];
  /** 目盛りの最大値（スターの最大）。 */
  readonly max: number;
  /** 背景に示す判断基準（正常・注意・異常の範囲）。なければ、背景は示さない。 */
  readonly criterion?: Criterion | undefined;
}

/** チャート本体（最も外側の多角形）の範囲。 */
function outlineRect(count: number, radius: number): Rect {
  if (count === 0) {
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }
  const points = radarDirections(count).map((direction) =>
    radarPoint(direction, 1, 1, CENTER, radius),
  );
  return {
    left: Math.min(...points.map((point) => point.x)),
    right: Math.max(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    bottom: Math.max(...points.map((point) => point.y)),
  };
}

export function RadarChart(props: RadarChartProps): ReactNode {
  const { axes, max, criterion } = props;
  const compact = useMediaQuery(COMPACT_QUERY);
  const { radius, offset } = compact ? PROFILES.compact : PROFILES.normal;
  const svgRef = useRef<SVGSVGElement>(null);
  /** ブラウザで測った、チャート本体とラベルの範囲。測れない環境では、null（見積もりを使う）。 */
  const [measured, setMeasured] = useState<Rect | null>(null);
  const directions = radarDirections(axes.length);
  const rings = Array.from({ length: max }, (_, index) => index + 1);
  // 判断基準の範囲: 外側から順に重ねて描く（内側の範囲が、外側の上に重なる）。値の範囲を、0〜max に収める
  const bands =
    criterion === undefined
      ? []
      : criterionBands(criterion)
          .map((band) => ({
            ...band,
            from: Math.max(band.from, 0),
            to: Math.min(band.to, max),
          }))
          .filter((band) => band.to > band.from)
          .sort((a, b) => b.to - a.to);
  const bandConditions =
    criterion === undefined ? [] : describeCriterionRows(criterion, { fractionDigits: 1 });
  const missingNote = `（${MESSAGES.satisfaction.notEntered}）`;

  const entered = axes.flatMap((axis, index) => {
    const direction = directions[index];
    return axis.score === null || direction === undefined
      ? []
      : [radarPoint(direction, axis.score, max, CENTER, radius)];
  });

  // 描画したあとに、ラベルの実際の範囲を測る（再計算は、軸の内容・画面の幅が変わったときだけ。
  // 定期取得で axes が同じ内容の新しい配列になっても、測り直さない）
  const axesKey = JSON.stringify(axes.map((axis) => [axis.name, axis.score]));
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (svg === null || typeof svg.getBBox !== 'function') {
      return;
    }
    const boxes = [...svg.querySelectorAll<SVGTextElement>('text.radar-label')].map((text) => {
      const box = text.getBBox();
      return { left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height };
    });
    setMeasured(unionRects([...boxes, outlineRect(axes.length, radius)]));
    // 軸の内容は、配列の同一性ではなく axesKey で見る（再取得のたびに測り直さない）
  }, [axesKey, axes.length, radius]);

  const labels = axes.flatMap((axis, index) => {
    const direction = directions[index];
    return direction === undefined
      ? []
      : [
          {
            axis,
            layout: radarLabelLayout(
              direction,
              axis.score === null ? [axis.name, missingNote] : [axis.name],
              { radius, offset, fontSize: LABEL_FONT_SIZE, sideThreshold: SIDE_THRESHOLD },
            ),
          },
        ];
  });
  const frame =
    measured ??
    unionRects([...labels.map(({ layout }) => layout.rect), outlineRect(axes.length, radius)]);
  const viewBox = [
    frame.left - FRAME_PADDING,
    frame.top - FRAME_PADDING,
    frame.right - frame.left + 2 * FRAME_PADDING,
    frame.bottom - frame.top + 2 * FRAME_PADDING,
  ]
    .map((value) => value.toFixed(1))
    .join(' ');

  return (
    <svg
      ref={svgRef}
      className="radar-chart"
      viewBox={viewBox}
      role="img"
      aria-label={MESSAGES.satisfaction.radarLabel(entered.length)}
    >
      {bands.map((band) => (
        <polygon
          key={`${band.status}-${String(band.from)}`}
          className={`radar-band radar-band-${band.status.toLowerCase()}`}
          points={toPointsAttribute(
            directions.map((direction) => radarPoint(direction, band.to, max, CENTER, radius)),
          )}
        />
      ))}
      {rings.map((ring) => (
        <polygon
          key={ring}
          className="radar-ring"
          points={toPointsAttribute(
            directions.map((direction) => radarPoint(direction, ring, max, CENTER, radius)),
          )}
        />
      ))}
      {directions.map((direction, index) => (
        <line
          key={axes[index]?.name}
          className="radar-axis"
          x1={CENTER.x}
          y1={CENTER.y}
          x2={CENTER.x + direction.x * radius}
          y2={CENTER.y + direction.y * radius}
        />
      ))}
      {rings.map((ring) => (
        <text
          key={ring}
          className="radar-scale"
          fontSize={SCALE_FONT_SIZE}
          x={CENTER.x + 6}
          y={CENTER.y - (radius * ring) / max}
          dy="-0.2em"
        >
          {ring}
        </text>
      ))}

      {/* 範囲の名称と条件（色だけに頼らない）。真上の軸の左に、範囲の中ほどの高さで置く */}
      {bands.map((band) => {
        const condition = bandConditions.find((row) => row.status === band.status)?.condition;
        return (
          <text
            key={`label-${band.status}-${String(band.from)}`}
            className="radar-band-label"
            data-testid={`radar-band-${band.status.toLowerCase()}`}
            fontSize={BAND_LABEL_FONT_SIZE}
            x={CENTER.x - 6}
            y={CENTER.y - (radius * (band.from + band.to)) / 2 / max}
            textAnchor="end"
            dy="0.32em"
          >
            {STATUS_LABELS[band.status]} {condition}
          </text>
        );
      })}

      {entered.length >= 3 ? (
        <polygon className="radar-area" points={toPointsAttribute(entered)} />
      ) : null}
      {entered.length === 2 ? (
        <polyline className="radar-area" points={toPointsAttribute(entered)} />
      ) : null}
      {axes.map((axis, index) => {
        const direction = directions[index];
        if (axis.score === null || direction === undefined) {
          return null;
        }
        const point = radarPoint(direction, axis.score, max, CENTER, radius);
        return (
          <circle key={axis.name} className="radar-dot" cx={point.x} cy={point.y} r={4}>
            <title>{`${axis.name}: ${String(axis.score)}`}</title>
          </circle>
        );
      })}

      {labels.map(({ axis, layout }) => (
        <text
          key={axis.name}
          className={axis.score === null ? 'radar-label radar-label-missing' : 'radar-label'}
          fontSize={LABEL_FONT_SIZE}
          x={layout.x}
          y={layout.y}
          textAnchor={layout.anchor}
        >
          {axis.name}
          {axis.score === null ? (
            <tspan x={layout.x} y={layout.secondY}>
              {missingNote}
            </tspan>
          ) : null}
        </text>
      ))}
    </svg>
  );
}
