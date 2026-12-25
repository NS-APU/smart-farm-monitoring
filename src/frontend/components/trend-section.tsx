/**
 * 観点の詳細: 推移（UC-03。FR-5.6、FR-6.5、FR-6.10）。メトリクスの時系列グラフ（指標ごとに開閉できる）と期間の値、
 * 観点の評価の推移（最終ステータスの履歴。指標のグラフと同じ、開閉できるパネルで、グラフの並びの末尾）を示す。値の表・ステータスの変化の一覧は、グラフ・帯から読み取れるため、示さない。欄全体も、折りたたみ（既定は閉。SC-03-4）。
 * 評価の推移の帯は、区間ごとのボタン。ホバー・クリック・フォーカス・矢印キー（←→・Home・End）・前後のボタンで、帯の下の読み出しに、期間とステータスを示す。
 * 視点（短期・長期）ごとの診断メッセージ・推奨アクションは、診断の欄（diagnosis-section.tsx）に、1 箇所だけ示す。
 */

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { formatMetricValue, getMetricMeta } from '@smart-farm/shared/constants/metrics';
import {
  EVALUATION_STATUSES,
  STATUS_LABELS,
  type EvaluationStatus,
} from '@smart-farm/shared/constants/status';
import { criterionBands } from '@smart-farm/shared/criteria-text';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import type {
  SeriesMetric,
  SeriesResponse,
  ViewpointDetailResponse,
} from '@smart-farm/shared/schemas/evaluation';
import { MESSAGES } from '../i18n/messages.ts';
import { CollapsiblePanel, type PanelOpenProps } from './collapsible-panel.tsx';
import { formatDateTimeJst } from './format.ts';
import { LineChart } from './line-chart.tsx';
import { StatusBadge } from './status-badge.tsx';

function MetricTrend(props: {
  readonly metric: SeriesMetric;
  readonly series: SeriesResponse;
  readonly detail: ViewpointDetailResponse;
}): ReactNode {
  const { metric, series, detail } = props;
  const meta = getMetricMeta(metric.metricId);
  const hasData = metric.points.some((point) => point.value !== null);
  const criterion = detail.criteria.criteria.find((item) => item.indicator === metric.metricId);
  const bands = criterion === undefined ? [] : criterionBands(criterion);
  return (
    <details
      className="trend-metric"
      open={metric.isPrimary}
      data-testid={`trend-${metric.metricId}`}
    >
      <summary>
        <span className="trend-title">{meta.label}</span>
        <span className="trend-average" data-testid={`trend-average-${metric.metricId}`}>
          {MESSAGES.viewpoint.trendAverage}: {formatMetricValue(metric.metricId, metric.average)}
        </span>
      </summary>
      {hasData ? (
        <LineChart
          title={meta.label}
          unit={meta.unit}
          points={metric.points}
          bucket={series.bucket}
          bands={bands}
          average={metric.average}
          equipmentSeries={metric.equipmentSeries}
          formatValue={(value) => formatMetricValue(metric.metricId, value)}
        />
      ) : (
        <p className="muted trend-empty">{MESSAGES.viewpoint.trendNoData}</p>
      )}
    </details>
  );
}

interface Segment {
  readonly status: EvaluationStatus;
  readonly from: number;
  readonly to: number;
}

/** 期間の開始時点のステータスと、期間内の変化から、ステータスが続いた区間を作る。 */
function buildSegments(
  history: SeriesResponse['statusHistory'],
  from: string,
  to: string,
): Segment[] {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  const points: { status: EvaluationStatus; at: number }[] = [
    ...(history.initial === null ? [] : [{ status: history.initial, at: fromMs }]),
    ...history.changes.map((change) => ({
      status: change.status,
      at: Date.parse(change.changedAt),
    })),
  ];
  return points.map((point, index) => ({
    status: point.status,
    from: point.at,
    to: points[index + 1]?.at ?? toMs,
  }));
}

/** 評価の推移の帯（区間ごとのボタン）と、読み出し・凡例。 */
function StatusHistory(props: {
  readonly series: SeriesResponse;
  /** 「現在」の評価を持つ観点か（持つ観点は、最終ステータスが、「現在」と「期間の評価」の悪い方）。 */
  readonly hasShortHorizon: boolean;
}): ReactNode {
  const { series } = props;
  const { statusHistory } = series;
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const segmentRefs = useRef(new Map<number, HTMLButtonElement>());
  const segments = buildSegments(statusHistory, series.from, series.to);
  // 区間の長さ（短すぎる区間も、最小の幅を持つ）の比率で、帯の全幅を分ける。
  // 期間の開始時点のステータスがなく、変化が期間の終わり近くだけの場合も、帯が縮まない（flex-grow の合計が 1 未満だと、残りの幅が余る）
  const weighted = segments.map((segment) => ({
    segment,
    weight: Math.max(segment.to - segment.from, MS_PER_MINUTE),
  }));
  const totalMs = weighted.reduce((sum, item) => sum + item.weight, 0);
  const lastIndex = segments.length - 1;
  // 期間を変えて区間が減ったときは、選択・ホバーを外す
  const current = selected !== null && selected <= lastIndex ? selected : null;
  const hover = hovered !== null && hovered <= lastIndex ? hovered : null;
  // 読み出しは、ホバー中の区間（なければ、選択中の区間）。入口（Tab で止まる区間）は、選択中、なければ最後の区間
  const shown = hover ?? current;
  const shownSegment = shown === null ? undefined : segments[shown];
  const tabbable = current ?? lastIndex;
  const endText = (index: number): string => {
    const segment = segments[index];
    return index === lastIndex || segment === undefined
      ? MESSAGES.viewpoint.statusHistoryNow
      : formatDateTimeJst(new Date(segment.to).toISOString());
  };
  // キー・ボタンで選んだ区間を示す（ポインターが別の区間の上に残っていても、ホバーより優先する）。ボタンは、フォーカスを動かさない（続けて押せる）
  const moveTo = (index: number, focus: boolean): void => {
    if (index >= 0 && index <= lastIndex) {
      setHovered(null);
      setSelected(index);
      if (focus) {
        segmentRefs.current.get(index)?.focus();
      }
    }
  };
  const onSegmentKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const targets: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: lastIndex,
    };
    const target = targets[event.key];
    if (target !== undefined) {
      event.preventDefault();
      moveTo(target, true);
    }
  };
  return (
    <details className="trend-metric" open data-testid="status-history">
      <summary>
        <span className="trend-title">{MESSAGES.viewpoint.statusHistory}</span>
      </summary>
      <p className="muted" data-testid="status-history-note">
        {MESSAGES.viewpoint.statusHistoryNote}
      </p>
      {props.hasShortHorizon ? (
        <p className="muted" data-testid="status-history-note-current">
          {MESSAGES.viewpoint.statusHistoryNoteCurrent}
        </p>
      ) : null}
      {segments.length === 0 ? (
        <p className="muted">{MESSAGES.viewpoint.statusHistoryNone}</p>
      ) : (
        <>
          <div
            className="status-timeline"
            role="group"
            aria-label={MESSAGES.viewpoint.statusHistoryGroupLabel(segments.length)}
          >
            {weighted.map(({ segment, weight }, index) => (
              <button
                key={`${String(segment.from)}-${String(index)}`}
                ref={(element) => {
                  if (element === null) {
                    segmentRefs.current.delete(index);
                  } else {
                    segmentRefs.current.set(index, element);
                  }
                }}
                type="button"
                className={`status-segment status-${segment.status.toLowerCase()}`}
                style={{ flexGrow: weight / totalMs }}
                tabIndex={index === tabbable ? 0 : -1}
                aria-label={MESSAGES.viewpoint.statusSegmentLabel(
                  formatDateTimeJst(new Date(segment.from).toISOString()),
                  endText(index),
                  STATUS_LABELS[segment.status],
                )}
                aria-pressed={current === index}
                onClick={() => {
                  setSelected(index);
                }}
                onFocus={() => {
                  setSelected(index);
                }}
                onKeyDown={(event) => {
                  onSegmentKeyDown(event, index);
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
                <span className="status-segment-label">{STATUS_LABELS[segment.status]}</span>
              </button>
            ))}
          </div>
          {/* 帯の両端の日時（帯は、期間の開始から終了まで） */}
          <div className="status-timeline-range">
            <time dateTime={series.from} data-testid="status-timeline-from">
              {formatDateTimeJst(series.from)}
            </time>
            <time dateTime={series.to} data-testid="status-timeline-to">
              {formatDateTimeJst(series.to)}
            </time>
          </div>
          {/* 読み出し（指標のグラフと同じ形）。前後のボタンは、指で選びにくい短い区間のため */}
          <div className="status-readout">
            <button
              type="button"
              className="button-secondary"
              data-testid="status-history-previous"
              disabled={current === 0}
              onClick={() => {
                moveTo(current === null ? lastIndex : current - 1, false);
              }}
            >
              {MESSAGES.viewpoint.statusHistoryPrevious}
            </button>
            <div className="chart-readout" data-testid="status-history-readout" aria-live="polite">
              {shownSegment === undefined || shown === null ? (
                <p className="muted">{MESSAGES.viewpoint.statusHistoryReadoutHint}</p>
              ) : (
                <dl>
                  <div>
                    <dt>{MESSAGES.viewpoint.statusHistoryReadoutPeriod}</dt>
                    <dd>
                      {formatDateTimeJst(new Date(shownSegment.from).toISOString())} 〜{' '}
                      {endText(shown)}
                    </dd>
                  </div>
                  <div>
                    <dt>{MESSAGES.viewpoint.statusHistoryReadoutStatus}</dt>
                    <dd>{STATUS_LABELS[shownSegment.status]}</dd>
                  </div>
                </dl>
              )}
            </div>
            <button
              type="button"
              className="button-secondary"
              data-testid="status-history-next"
              disabled={current === lastIndex}
              onClick={() => {
                moveTo(current === null ? 0 : current + 1, false);
              }}
            >
              {MESSAGES.viewpoint.statusHistoryNext}
            </button>
          </div>
          {/* 凡例（色だけに頼らない。バッジは、アイコン・塗り方・文字でも示す） */}
          <div
            className="status-history-legend"
            role="group"
            aria-label={MESSAGES.viewpoint.statusHistoryLegend}
            data-testid="status-history-legend"
          >
            {EVALUATION_STATUSES.map((status) => (
              <StatusBadge key={status} status={status} />
            ))}
          </div>
        </>
      )}
    </details>
  );
}

export function TrendSection(
  props: PanelOpenProps & {
    readonly series: SeriesResponse;
    readonly detail: ViewpointDetailResponse;
  },
): ReactNode {
  const { series, detail } = props;
  return (
    <CollapsiblePanel
      testId="trend"
      headingId="trend-heading"
      title={MESSAGES.viewpoint.trend}
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      <p className="muted">
        {MESSAGES.viewpoint.trendPeriod}: {formatDateTimeJst(series.from)} 〜{' '}
        {formatDateTimeJst(series.to)}（
        {series.bucket === 'HOUR' ? MESSAGES.viewpoint.trendHourly : MESSAGES.viewpoint.trendDaily}
        ）
      </p>
      <p className="muted">{MESSAGES.viewpoint.chartLegend}</p>
      <p className="muted" data-testid="chart-band-note">
        {MESSAGES.viewpoint.chartBandNote}
      </p>
      {series.metrics.some((metric) => metric.equipmentSeries.length > 0) ? (
        <p className="muted" data-testid="chart-equipment-note">
          {MESSAGES.viewpoint.chartEquipmentNote}
        </p>
      ) : null}
      <div className="trend-list">
        {series.metrics.map((metric) => (
          <MetricTrend key={metric.metricId} metric={metric} series={series} detail={detail} />
        ))}
        {/* 評価の推移は、指標のグラフと同じ並びの末尾（間隔が、ほかの指標と同じになる） */}
        <StatusHistory series={series} hasShortHorizon={detail.hasShortHorizon} />
      </div>
    </CollapsiblePanel>
  );
}
