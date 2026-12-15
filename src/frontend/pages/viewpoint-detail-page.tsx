/**
 * SC-03 観点の詳細（UC-02・UC-03・UC-04。FR-5、FR-6.4、6.5、6.10）。
 * 診断結果（ステータス・診断メッセージ・推奨アクション・判定の対象期間）、根拠のメトリクス、判断基準、推移、元データを示す。
 * 期間は URL のクエリで保持する。視点（短期・長期）の切り替えはない（「現在」と「期間の評価」を、並べて示す。FR-5.6）。
 * 満足度は、専用の詳細（SC-04）へ移る。
 * 全画面のページ（`/viewpoints/:viewpointId`）と、ダッシュボードの右からのドロワー（`variant="drawer"`）の両方で使う。
 * ドロワーでは、パンくずを出さず（閉じる操作は、ドロワーが持つ）、見出しは h2（ページの h1 は、ダッシュボード）。
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Horizon } from '@smart-farm/shared/constants/status';
import { defaultPeriodDays, findViewpointMeta } from '@smart-farm/shared/constants/viewpoints';
import { ApiError } from '../api/client.ts';
import { getViewpointDetail, getViewpointSeries } from '../api/endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { CriteriaTable } from '../components/criteria-table.tsx';
import { DiagnosisSection } from '../components/diagnosis-section.tsx';
import { EquipmentSelect } from '../components/equipment-select.tsx';
import { HorizonControls } from '../components/horizon-controls.tsx';
import { ViewpointIcon } from '../components/icon.tsx';
import { MetricsTable } from '../components/metrics-table.tsx';
import { NotApplicableNotice } from '../components/not-applicable-notice.tsx';
import { SourceDataSection } from '../components/source-data-section.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { TrendSection } from '../components/trend-section.tsx';
import { usePeriodSelection } from '../hooks/use-horizon-selection.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { Link, navigate } from '../router/router.tsx';

/** 詳細・推移の取得に使う視点。視点の切り替えはなく、長期（選んだ期間）で取得する（「現在」は、同じ応答の短期の欄）。 */
const DETAIL_HORIZON: Horizon = 'LONG';

/** 満足度の詳細（SC-04）へ移る。 */
function RedirectToSatisfaction(): ReactNode {
  useEffect(() => {
    navigate(PATHS.satisfaction, { replace: true });
  }, []);
  return null;
}

export function ViewpointDetailPage(props: { readonly viewpointId: string }): ReactNode {
  if (props.viewpointId === 'satisfaction') {
    return <RedirectToSatisfaction />;
  }
  return <ViewpointDetailView viewpointId={props.viewpointId} />;
}

export function ViewpointDetailView(props: {
  readonly viewpointId: string;
  readonly variant?: 'page' | 'drawer';
}): ReactNode {
  const { viewpointId } = props;
  const isDrawer = props.variant === 'drawer';
  const Heading = isDrawer ? 'h2' : 'h1';
  const { api } = useAuth();
  const { selectedEquipmentId, equipmentError } = useAppState();
  // 推移・元データの欄の開閉（既定は閉。期間・設備を切り替えて、欄が作り直されても、開いたままにする。SC-03-4）
  const [trendOpen, setTrendOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const { periodDays, selectedPeriodDays, setPeriodDays } = usePeriodSelection(
    defaultPeriodDays(viewpointId),
  );

  const fetchDetail = useCallback(async () => {
    if (selectedEquipmentId === undefined) {
      return undefined;
    }
    return getViewpointDetail(api, {
      viewpointId,
      equipmentId: selectedEquipmentId,
      horizon: DETAIL_HORIZON,
      periodDays,
    });
  }, [api, viewpointId, selectedEquipmentId, periodDays]);
  const detail = usePolling(fetchDetail);

  const fetchSeries = useCallback(async () => {
    if (selectedEquipmentId === undefined) {
      return undefined;
    }
    return getViewpointSeries(api, {
      viewpointId,
      equipmentId: selectedEquipmentId,
      horizon: DETAIL_HORIZON,
      periodDays,
    });
  }, [api, viewpointId, selectedEquipmentId, periodDays]);
  const series = usePolling(fetchSeries);

  // ダッシュボードへ戻るときは、期間だけを引き継ぐ（視点は、ダッシュボードにない）。期間を選んでいなければ、選んだことにしない
  const backPath =
    selectedPeriodDays === undefined
      ? PATHS.dashboard
      : `${PATHS.dashboard}?${new URLSearchParams({ periodDays: String(selectedPeriodDays) }).toString()}`;

  const viewpointMeta = findViewpointMeta(viewpointId);
  let content: ReactNode;
  if (equipmentError !== undefined) {
    content = <ErrorView error={equipmentError} />;
  } else if (detail.error instanceof ApiError && detail.error.code === 'NOT_FOUND') {
    // 選んだ設備では評価しない観点（例: センサーでは環境適応性のみ）
    content = <NotApplicableNotice message={detail.error.message} viewpointId={viewpointId} />;
  } else if (detail.error !== undefined) {
    content = <ErrorView error={detail.error} onRetry={detail.reload} />;
  } else if (detail.data === undefined) {
    content = <LoadingView />;
  } else {
    const loaded = detail.data;
    content = (
      <>
        <DiagnosisSection detail={loaded} />
        <MetricsTable detail={loaded} />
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
            series={series.data}
            detail={loaded}
            open={trendOpen}
            onOpenChange={setTrendOpen}
          />
        )}
        <SourceDataSection
          open={sourceOpen}
          onOpenChange={setSourceOpen}
          equipmentId={loaded.equipmentId}
          viewpointId={loaded.viewpointId}
          period={
            loaded.selected === null
              ? null
              : { from: loaded.selected.evaluatedFrom, to: loaded.selected.evaluatedTo }
          }
        />
        <CriteriaTable detail={loaded} />
      </>
    );
  }

  // 選んだ設備で評価しない観点（NOT_FOUND）は、観点の名称を見出しにする（どの観点を開いたか分かるように。V-173）。
  // 読み込み中は、従来どおり
  const isNotApplicable = detail.error instanceof ApiError && detail.error.code === 'NOT_FOUND';
  const heading =
    detail.data?.name ??
    (isNotApplicable ? viewpointMeta?.name : undefined) ??
    MESSAGES.nav.dashboard;
  return (
    <div className="viewpoint-detail">
      {isDrawer ? null : (
        <nav aria-label={MESSAGES.viewpoint.breadcrumb} className="breadcrumb">
          <ol>
            <li>
              <Link to={backPath}>{MESSAGES.viewpoint.backToDashboard}</Link>
            </li>
            <li aria-current="page">{heading}</li>
          </ol>
        </nav>
      )}
      <div className="page-head">
        <Heading className="viewpoint-heading">
          {viewpointMeta === undefined || (detail.data === undefined && !isNotApplicable) ? null : (
            <ViewpointIcon viewpointId={viewpointMeta.id} size={22} />
          )}
          {heading}
        </Heading>
      </div>
      {/* 対象の設備（ハウス・ロボット・センサー）の選択。以前は、ヘッダーにあった */}
      <div className="page-controls">
        <EquipmentSelect label={MESSAGES.layout.equipment} />
        <HorizonControls
          horizon={DETAIL_HORIZON}
          periodDays={periodDays}
          onPeriodChange={setPeriodDays}
        />
      </div>
      {content}
    </div>
  );
}
