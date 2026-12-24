/**
 * 人の介入（SC-16）の、集計の表示: 全体の指標（回数・経過時間・人時・作業時間・検知から着手までの時間）、内訳（種別・作業内容・設備別）、
 * 推移のグラフ。**正常・注意・異常の判定はしない**（状態の色・判定の印・基準線は使わない。グラフは中立の色）。
 * 値は、API の値（平均・人時は丸めていない）を、表示側で丸める（intervention-format.ts）。
 * - 作業時間は、待ち時間が入力された記録だけの集計。対象の件数と、「不明」（待ち時間が未入力）の件数を添える
 * - 検知から着手までの時間は、通知つきの記録だけ。対象の件数と、除いた件数を添える
 */

import type { ReactNode } from 'react';
import type { SeriesPoint } from '@smart-farm/shared/schemas/evaluation';
import type {
  InterventionMetrics,
  InterventionSummaryResponse,
} from '@smart-farm/shared/schemas/intervention-api';
import { MESSAGES } from '../i18n/messages.ts';
import { formatBucketFullLabel } from './bucket-label.ts';
import {
  formatAverageMinutes,
  formatInterventionCount,
  formatMinutes,
  formatWorkerHours,
} from './intervention-format.ts';
import { LineChart } from './line-chart.tsx';

const TEXT = MESSAGES.interventions;

/** 指標の 1 つ分の枠（見出し・値の行・注記）。 */
function Metric(props: {
  readonly testId: string;
  readonly label: string;
  readonly lines: readonly { readonly label?: string; readonly value: string }[];
  readonly hint?: string;
}): ReactNode {
  return (
    <div className="intervention-metric" data-testid={props.testId}>
      <dt>{props.label}</dt>
      <dd>
        {props.lines.map((line) => (
          <p key={line.label ?? line.value} className="intervention-metric-line">
            {line.label === undefined ? null : (
              <span className="intervention-metric-label">{line.label}</span>
            )}
            <strong className="intervention-metric-value">{line.value}</strong>
          </p>
        ))}
        {props.hint === undefined ? null : (
          <span className="intervention-metric-hint">{props.hint}</span>
        )}
      </dd>
    </div>
  );
}

/** 全体の指標。 */
export function InterventionMetricList(props: { readonly total: InterventionMetrics }): ReactNode {
  const { total } = props;
  return (
    <dl className="intervention-metrics" data-testid="intervention-metrics">
      <Metric
        testId="intervention-metric-count"
        label={TEXT.count}
        lines={[{ value: formatInterventionCount(total.count) }]}
      />
      <Metric
        testId="intervention-metric-elapsed"
        label={TEXT.elapsed}
        lines={[
          { label: TEXT.elapsedTotal, value: formatMinutes(total.elapsedMinutes.total) },
          { label: TEXT.elapsedAverage, value: formatAverageMinutes(total.elapsedMinutes.average) },
        ]}
      />
      <Metric
        testId="intervention-metric-worker-hours"
        label={TEXT.workerHours}
        lines={[{ value: formatWorkerHours(total.workerHours) }]}
        hint={TEXT.workerHoursHint}
      />
      <Metric
        testId="intervention-metric-work-time"
        label={TEXT.workTime}
        lines={[
          {
            label: TEXT.elapsedTotal,
            value:
              total.workMinutes.targetCount === 0
                ? MESSAGES.common.missingValue
                : formatMinutes(total.workMinutes.total),
          },
          { label: TEXT.elapsedAverage, value: formatAverageMinutes(total.workMinutes.average) },
        ]}
        hint={TEXT.workTimeHint(
          total.workMinutes.targetCount,
          total.count - total.workMinutes.targetCount,
        )}
      />
      <Metric
        testId="intervention-metric-detection"
        label={TEXT.detection}
        lines={[
          {
            label: TEXT.detectionAverage,
            value: formatAverageMinutes(total.detectionToStart.average),
          },
        ]}
        hint={TEXT.detectionHint(
          total.detectionToStart.targetCount,
          total.detectionToStart.excludedCount,
        )}
      />
    </dl>
  );
}

interface BreakdownRow {
  readonly key: string;
  readonly name: string;
  readonly metrics: InterventionMetrics;
}

/** 内訳の表（種別・作業内容・設備のどれか）。回数・経過時間・人時・作業時間（平均）・検知から着手まで（平均）。狭い幅は、カード表示。 */
function BreakdownTable(props: {
  readonly testId: string;
  readonly title: string;
  readonly nameHeader: string;
  readonly rows: readonly BreakdownRow[];
}): ReactNode {
  return (
    <section className="intervention-breakdown" data-testid={props.testId}>
      <h3>{props.title}</h3>
      {props.rows.length === 0 ? (
        <p className="muted">{TEXT.breakdownEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table card-table">
            <thead>
              <tr>
                <th scope="col">{props.nameHeader}</th>
                <th scope="col">{TEXT.breakdownCount}</th>
                <th scope="col">{TEXT.breakdownElapsedTotal}</th>
                <th scope="col">{TEXT.breakdownElapsedAverage}</th>
                <th scope="col">{TEXT.breakdownWorkerHours}</th>
                <th scope="col">{TEXT.breakdownWorkTime}</th>
                <th scope="col">{TEXT.breakdownDetection}</th>
              </tr>
            </thead>
            <tbody>
              {props.rows.map((row) => (
                <tr key={row.key} data-testid="intervention-breakdown-row">
                  <th scope="row" data-label={props.nameHeader}>
                    {row.name}
                  </th>
                  <td data-label={TEXT.breakdownCount}>
                    {formatInterventionCount(row.metrics.count)}
                  </td>
                  <td data-label={TEXT.breakdownElapsedTotal}>
                    {formatMinutes(row.metrics.elapsedMinutes.total)}
                  </td>
                  <td data-label={TEXT.breakdownElapsedAverage}>
                    {formatAverageMinutes(row.metrics.elapsedMinutes.average)}
                  </td>
                  <td data-label={TEXT.breakdownWorkerHours}>
                    {formatWorkerHours(row.metrics.workerHours)}
                  </td>
                  <td data-label={TEXT.breakdownWorkTime}>
                    {row.metrics.workMinutes.average === null
                      ? MESSAGES.common.missingValue
                      : TEXT.breakdownWithTarget(
                          formatAverageMinutes(row.metrics.workMinutes.average),
                          row.metrics.workMinutes.targetCount,
                        )}
                  </td>
                  <td data-label={TEXT.breakdownDetection}>
                    {row.metrics.detectionToStart.average === null
                      ? MESSAGES.common.missingValue
                      : TEXT.breakdownWithTarget(
                          formatAverageMinutes(row.metrics.detectionToStart.average),
                          row.metrics.detectionToStart.targetCount,
                        )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** 内訳（種別・作業内容・設備別）。設備の名称は、画面が持つ設備の一覧から引く（なければ設備 ID）。 */
export function InterventionBreakdown(props: {
  readonly summary: InterventionSummaryResponse;
  readonly equipmentNames: ReadonlyMap<string, string>;
}): ReactNode {
  const { summary, equipmentNames } = props;
  return (
    <div className="intervention-breakdowns">
      <BreakdownTable
        testId="intervention-breakdown-kind"
        title={TEXT.breakdownByKind}
        nameHeader={TEXT.breakdownName.kind}
        rows={summary.byKind.map((item) => ({
          key: item.kind,
          name: MESSAGES.intervention.kindLabels[item.kind],
          metrics: item,
        }))}
      />
      <BreakdownTable
        testId="intervention-breakdown-work-type"
        title={TEXT.breakdownByWorkType}
        nameHeader={TEXT.breakdownName.workType}
        rows={summary.byWorkType.map((item) => ({
          key: item.workType,
          name: MESSAGES.intervention.workTypeLabels[item.workType],
          metrics: item,
        }))}
      />
      <BreakdownTable
        testId="intervention-breakdown-equipment"
        title={TEXT.breakdownByEquipment}
        nameHeader={TEXT.breakdownName.equipment}
        rows={summary.byEquipment.map((item) => ({
          key: item.equipmentId,
          name: equipmentNames.get(item.equipmentId) ?? item.equipmentId,
          metrics: item,
        }))}
      />
    </div>
  );
}

type TrendMetricId = keyof typeof TEXT.trendMetrics;

interface TrendMetricDefinition {
  readonly id: TrendMetricId;
  readonly value: (metrics: InterventionMetrics) => number;
  readonly format: (value: number) => string;
}

const TREND_METRICS: readonly TrendMetricDefinition[] = [
  { id: 'count', value: (metrics) => metrics.count, format: (value) => String(Math.round(value)) },
  {
    id: 'elapsed',
    value: (metrics) => metrics.elapsedMinutes.total,
    format: formatMinutes,
  },
  { id: 'workerHours', value: (metrics) => metrics.workerHours, format: formatWorkerHours },
];

/**
 * 推移（回数・経過時間・人時）。指標ごとに開閉できる折れ線グラフと、数値の表（グラフの代替）。
 * 区間は、API が決める（24 時間は 1 時間ごと、それ以外は日ごと）。判断基準の帯・期間の値の線・状態の表示は、出さない。
 */
export function InterventionTrend(props: {
  readonly summary: InterventionSummaryResponse;
}): ReactNode {
  const { summary } = props;
  const { bucket } = summary.period;
  const hasRecords = summary.total.count > 0;
  if (!hasRecords) {
    return (
      <p className="muted" data-testid="intervention-trend-empty">
        {TEXT.trendNoData}
      </p>
    );
  }
  return (
    <div className="intervention-trend" data-testid="intervention-trend">
      <p className="muted">{TEXT.trendLead(TEXT.trendBucket[bucket])}</p>
      {TREND_METRICS.map((metric) => {
        const label = TEXT.trendMetrics[metric.id];
        const points: SeriesPoint[] = summary.trend.map((item) => ({
          at: item.startsAt,
          value: metric.value(item),
        }));
        return (
          <details
            key={metric.id}
            className="trend-metric"
            open={metric.id === 'count'}
            data-testid={`intervention-trend-${metric.id}`}
          >
            <summary>
              <span className="trend-title">{label}</span>
            </summary>
            <LineChart
              title={label}
              unit=""
              points={points}
              bucket={bucket}
              bands={[]}
              average={null}
              showStatus={false}
              readoutHint={TEXT.trendReadoutHint}
              formatValue={metric.format}
            />
          </details>
        );
      })}
      <details className="trend-metric" data-testid="intervention-trend-table">
        <summary>
          <span className="trend-title">{TEXT.trendTable}</span>
        </summary>
        <table className="data-table card-table">
          <thead>
            <tr>
              <th scope="col">{TEXT.trendTableTime}</th>
              <th scope="col">{TEXT.trendMetrics.count}</th>
              <th scope="col">{TEXT.trendMetrics.elapsed}</th>
              <th scope="col">{TEXT.trendMetrics.workerHours}</th>
            </tr>
          </thead>
          <tbody>
            {summary.trend.map((item) => (
              <tr key={item.startsAt}>
                <th scope="row" data-label={TEXT.trendTableTime}>
                  {formatBucketFullLabel(item.startsAt, bucket)}
                </th>
                <td data-label={TEXT.trendMetrics.count}>{String(item.count)}</td>
                <td data-label={TEXT.trendMetrics.elapsed}>
                  {formatMinutes(item.elapsedMinutes.total)}
                </td>
                <td data-label={TEXT.trendMetrics.workerHours}>
                  {formatWorkerHours(item.workerHours)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
