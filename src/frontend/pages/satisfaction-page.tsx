/**
 * SC-04 満足度（UC-21。FR-6.9）。ほかの観点の詳細（SC-03）と同じ、診断結果・根拠の指標・推移・判断基準の 4 つのパネルで示す。
 * - 診断結果: 期間の評価（ステータス・診断メッセージ・推奨アクション・判定の対象期間・評価日時）。「現在」の欄はない（短期評価を持たない）
 * - 根拠の指標: 総合満足度（9観点の平均。小数第1位）と、各観点の満足度（1〜5スター）のレーダーチャート・表。
 *   レーダーチャートの背景に、判断基準の正常・注意・異常の範囲を示す。9観点のいずれかが未入力の場合は「不明」とし、データ入力への導線を示す
 * - 推移: 総合満足度の推移と評価の推移（観点の詳細と同じ部品）
 * - 判断基準: 総合満足度の判断基準と、編集（SC-13）への入口
 * 案内の文言は、実態に合わせて 2 つ: 期間内に入力が 1 件もない場合と、一部の観点だけの以前の入力が残っている場合。
 * 見出しには、評価（ステータス）を示さない。
 */

import { useCallback, useState, type ReactNode } from 'react';
import type { PeriodDays } from '@smart-farm/shared/constants/status';
import { SATISFACTION_MAX_STARS } from '@smart-farm/shared/constants/items';
import { SATISFACTION_DEFAULT_PERIOD_DAYS } from '@smart-farm/shared/constants/viewpoints';
import {
  OVERALL_SATISFACTION_METRIC_ID,
  formatMetricValue,
} from '@smart-farm/shared/constants/metrics';
import type {
  SeriesResponse,
  ViewpointDetailResponse,
} from '@smart-farm/shared/schemas/evaluation';
import { ApiError } from '../api/client.ts';
import { getViewpointDetail, getViewpointSeries } from '../api/endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { CriteriaTable } from '../components/criteria-table.tsx';
import { DiagnosisSection } from '../components/diagnosis-section.tsx';
import { EquipmentSelect } from '../components/equipment-select.tsx';
import { HorizonControls } from '../components/horizon-controls.tsx';
import { Icon, ViewpointIcon } from '../components/icon.tsx';
import { NoFacilityNotice } from '../components/no-facility-notice.tsx';
import { NotApplicableNotice } from '../components/not-applicable-notice.tsx';
import { RadarChart } from '../components/radar-chart.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { StatusBadge } from '../components/status-badge.tsx';
import { TrendSection } from '../components/trend-section.tsx';
import { usePeriodSelection } from '../hooks/use-horizon-selection.ts';
import { usePolling, type PollingState } from '../hooks/use-polling.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS, viewpointDrawerPath } from '../router/paths.ts';
import { Link } from '../router/router.tsx';

function Stars(props: { readonly score: number | null }): ReactNode {
  if (props.score === null) {
    return <span className="muted">{MESSAGES.satisfaction.notEntered}</span>;
  }
  // 期間内に複数回入力された場合は、平均（小数）になる。スターは、四捨五入した数で示し、平均の値を添える
  const filled = Math.min(SATISFACTION_MAX_STARS, Math.max(0, Math.round(props.score)));
  return (
    <span
      className="stars"
      role="img"
      aria-label={`${String(props.score)} / ${String(SATISFACTION_MAX_STARS)}`}
    >
      {'★'.repeat(filled)}
      {'☆'.repeat(SATISFACTION_MAX_STARS - filled)}
      {Number.isInteger(props.score) ? null : (
        <span className="stars-value muted">（{props.score.toFixed(1)}）</span>
      )}
    </span>
  );
}

/** 根拠の指標のパネル: 総合満足度と、観点別の満足度（レーダーチャート・表）。 */
function SatisfactionBasis(props: {
  readonly detail: ViewpointDetailResponse;
  /** 選んだ期間（観点の詳細へのリンクに引き継ぐ。選んでいなければ undefined）。 */
  readonly selectedPeriodDays: PeriodDays | undefined;
}): ReactNode {
  const { detail, selectedPeriodDays } = props;
  const overall =
    detail.metrics.find((row) => row.metricId === OVERALL_SATISFACTION_METRIC_ID)?.value ?? null;
  const axes = detail.radar ?? [];
  const missing = axes.filter((axis) => axis.score === null);
  // 9観点すべてが未入力: 期間内に、入力が 1 件もない。一部だけ未入力: 一部の観点だけの以前の入力が、最新の入力として残っている
  const noInput = missing.length === axes.length;
  const criterion = detail.criteria.criteria.find(
    (item) => item.indicator === OVERALL_SATISFACTION_METRIC_ID,
  );

  return (
    <section className="panel" aria-labelledby="basis-heading" data-testid="basis">
      <h2 id="basis-heading">{MESSAGES.viewpoint.basis}</h2>
      <div data-testid="overall">
        <h3>{MESSAGES.satisfaction.overall}</h3>
        <div className="overall">
          <p className="overall-score" data-testid="overall-score">
            {formatMetricValue(OVERALL_SATISFACTION_METRIC_ID, overall)}
          </p>
          <StatusBadge status={detail.status} />
          <p className="muted">{MESSAGES.satisfaction.overallNote}</p>
        </div>
        {missing.length > 0 ? (
          <div className="notice notice-warning" role="status" data-testid="satisfaction-missing">
            <Icon name="status-caution" size={18} />
            {noInput ? (
              <p>
                <strong>{MESSAGES.satisfaction.noInputTitle}</strong>
              </p>
            ) : (
              <p>
                <strong>{MESSAGES.satisfaction.missingTitle}</strong>:{' '}
                {missing.map((axis) => axis.name).join('、')}
              </p>
            )}
            <p>{noInput ? MESSAGES.satisfaction.noInputLead : MESSAGES.satisfaction.missingLead}</p>
            <p className="notice-links">
              <Link to={PATHS.dataEntry}>{MESSAGES.satisfaction.goDataEntry}</Link>
            </p>
          </div>
        ) : null}
      </div>

      <div className="satisfaction-radar" data-testid="radar">
        <h3>{MESSAGES.satisfaction.radar}</h3>
        <p className="muted" data-testid="radar-band-note">
          {MESSAGES.satisfaction.radarBandNote}
        </p>
        <div className="radar-layout">
          <RadarChart axes={axes} max={SATISFACTION_MAX_STARS} criterion={criterion} />
          <table className="data-table score-table">
            <caption>
              {MESSAGES.satisfaction.scores}（{MESSAGES.satisfaction.scale}）
            </caption>
            <thead>
              <tr>
                <th scope="col">{MESSAGES.viewpoint.metric}</th>
                <th scope="col">{MESSAGES.viewpoint.value}</th>
              </tr>
            </thead>
            <tbody>
              {axes.map((axis) => (
                <tr key={axis.viewpointId} data-testid={`score-${axis.viewpointId}`}>
                  <th scope="row">
                    {/* 観点名は、その観点の詳細（ダッシュボードのドロワー）へのリンク（SC-04-4）。レーダーの軸は、リンクにしない */}
                    <Link to={viewpointDrawerPath(axis.viewpointId, selectedPeriodDays)}>
                      {axis.name}
                    </Link>
                  </th>
                  <td>
                    <Stars score={axis.score} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/** 推移のパネルに示す指標は、総合満足度だけ（観点ごとの満足度は、推移に示さない）。 */
function overallOnly(series: SeriesResponse): SeriesResponse {
  return {
    ...series,
    metrics: series.metrics.filter((metric) => metric.metricId === OVERALL_SATISFACTION_METRIC_ID),
  };
}

function SatisfactionContent(props: {
  readonly detail: ViewpointDetailResponse;
  readonly series: PollingState<SeriesResponse | undefined>;
  /** 選んだ期間（観点の詳細へのリンクに引き継ぐ。選んでいなければ undefined）。 */
  readonly selectedPeriodDays: PeriodDays | undefined;
}): ReactNode {
  const { detail, series, selectedPeriodDays } = props;
  // 推移のパネルの開閉（既定は閉。期間・設備を切り替えて、パネルが作り直されても、開いたままにする）
  const [trendOpen, setTrendOpen] = useState(false);
  return (
    <>
      <DiagnosisSection detail={detail} />
      <SatisfactionBasis detail={detail} selectedPeriodDays={selectedPeriodDays} />
      {series.data === undefined ? (
        <section className="panel">
          {series.error === undefined ? (
            <LoadingView />
          ) : (
            <ErrorView error={series.error} onRetry={series.reload} />
          )}
        </section>
      ) : (
        <TrendSection
          series={overallOnly(series.data)}
          detail={detail}
          open={trendOpen}
          onOpenChange={setTrendOpen}
        />
      )}
      <CriteriaTable detail={detail} fractionDigits={1} />
    </>
  );
}

export function SatisfactionPage(): ReactNode {
  return <SatisfactionView />;
}

/**
 * 満足度の本体。全画面のページ（`/satisfaction`）と、ダッシュボードの右からのドロワー（`variant="drawer"`）の両方で使う。
 * ドロワーでは、見出しは h2（ページの h1 は、ダッシュボード）。
 */
export function SatisfactionView(props: { readonly variant?: 'page' | 'drawer' }): ReactNode {
  const Heading = props.variant === 'drawer' ? 'h2' : 'h1';
  const { api } = useAuth();
  const { selectedEquipmentId, equipmentError, equipmentTree } = useAppState();
  // 期間を選んでいなければ、満足度の既定の期間（30 日）。選べば、他の観点と同じ長期の期間
  const { periodDays, selectedPeriodDays, setPeriodDays } = usePeriodSelection(
    SATISFACTION_DEFAULT_PERIOD_DAYS,
  );

  const fetchDetail = useCallback(
    async (signal: AbortSignal) => {
      if (selectedEquipmentId === undefined) {
        return undefined;
      }
      return getViewpointDetail(
        api,
        {
          viewpointId: 'satisfaction',
          equipmentId: selectedEquipmentId,
          horizon: 'LONG',
          periodDays,
        },
        signal,
      );
    },
    [api, selectedEquipmentId, periodDays],
  );
  const { data, error, reload } = usePolling(fetchDetail);

  const fetchSeries = useCallback(
    async (signal: AbortSignal) => {
      if (selectedEquipmentId === undefined) {
        return undefined;
      }
      return getViewpointSeries(
        api,
        {
          viewpointId: 'satisfaction',
          equipmentId: selectedEquipmentId,
          horizon: 'LONG',
          periodDays,
        },
        signal,
      );
    },
    [api, selectedEquipmentId, periodDays],
  );
  const series = usePolling(fetchSeries);

  let content: ReactNode;
  if (equipmentError !== undefined) {
    content = <ErrorView error={equipmentError} />;
  } else if (equipmentTree !== undefined && selectedEquipmentId === undefined) {
    // 閲覧できるハウスがない（取得は発生しない）。読み込み中のまま止めず、案内を示す
    content = <NoFacilityNotice />;
  } else if (error instanceof ApiError && error.code === 'NOT_FOUND') {
    content = <NotApplicableNotice message={error.message} viewpointId="satisfaction" />;
  } else if (error !== undefined) {
    content = <ErrorView error={error} onRetry={reload} />;
  } else if (data === undefined) {
    content = <LoadingView />;
  } else {
    content = (
      <SatisfactionContent detail={data} series={series} selectedPeriodDays={selectedPeriodDays} />
    );
  }

  return (
    <div className="satisfaction">
      <div className="page-head">
        <Heading className="viewpoint-heading">
          <ViewpointIcon viewpointId="satisfaction" size={22} />
          {MESSAGES.satisfaction.title}
        </Heading>
      </div>
      {/* 対象の設備（ハウス・ロボット・センサー）の選択。以前は、ヘッダーにあった */}
      <div className="page-controls">
        <EquipmentSelect label={MESSAGES.layout.equipment} />
        <HorizonControls horizon="LONG" periodDays={periodDays} onPeriodChange={setPeriodDays} />
      </div>
      {content}
    </div>
  );
}
