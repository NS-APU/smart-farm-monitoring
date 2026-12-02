/**
 * SC-02 ダッシュボード（UC-01、UC-04。FR-6.1〜6.3、6.6、6.7）。ハウス単位。
 * 操作: 対象のハウス・期間の選択・手動の更新（常に表示する）。表示: 警告と、見出しの帯の区画（#603・#604。ADR-0028 の D-2）。
 * 区画は、並び順に、「データの情報」の帯（既定は閉。見出し行に、最終のデータ取得・最終の評価を 1 行（分まで）で示し、開くと、更新の仕組みの説明を示す）、
 * 状態の見かた（凡例）、推奨アクション（重点 2 観点のうち、異常・注意のものだけの項目。悪い方の評価の推奨アクションと、対応の結果を記録するリンク。#606）、収穫の情報（本日・今月の収穫量と今月の見込み。ロボットのいないハウスは、帯ごと出さない。#607）、「現在」セクション（重点 2 観点の大きなカード。広い幅で 2 列、900px 以下で 1 列）、
 * 「期間の評価」セクション（先頭に、状態ごとの観点の数の内訳〔ドーナツ＋表。#605〕、続いて 10 観点の小さなカード）。
 * 帯（「データの情報」を除く）の既定は開。開閉の状態は、画面の更新・期間・ハウスの切り替えでも保ち、再読み込みで既定に戻る（ブラウザには記憶しない）。
 * カードは、1 つの評価（「現在」は短期、「期間の評価」は長期）の結果だけから、観点名（詳細へのリンク）・状態のバッジ・主要な指標・
 * （異常・注意のときだけ）診断メッセージと推奨アクション・評価の時刻を示す。古さの上限を超えた「現在」（状態は不明のまま）は、本日の最新の値を、判定の印なしで示し、
 * 指標の一覧の直後に、計測時刻と理由の注記を 1 行示す（#619）。枠の色は、そのカードの評価の状態（短期と長期の「悪い方」への合成は、しない）。
 * 判定の対象期間は、「期間の評価」の見出しに示す（カードごとには示さない。満足度の既定の期間が、ほかと違うことも、見出しで示す）。
 * 評価が更新されていない（最終の評価から 15 分以上）ときは、警告を出す。古い設備があるときは、警告を開くと、設備名・最終の受信日時・基準（分）の一覧を示す
 * （Issue #158）。警告は、帯の外で、帯が閉じていても常に表示する。最終の評価・最終のデータ取得の説明は、「データの情報」の帯の中に置く。
 * 約10秒間隔で最新の評価結果を読み直す（タブの表示中のみ）。視点（短期・長期）の切り替えはない。
 * 状態ごとの観点の数は、「期間の評価」の内訳だけを示す（API の `periodSummary`。「現在」の内訳は設けない。ADR-0028 の D-2）。Issue #355・#356。
 * 期間は、URL のクエリで保持する。カードの観点名を選ぶと、観点の詳細（SC-03。満足度は SC-04）を、右からのドロワーで開く
 * （URL は `/?viewpoint=観点`。ダッシュボードは、描画したまま保つ。Issue #357）。
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  EVALUATION_STALE_MINUTES,
  isEvaluationStale,
} from '@smart-farm/shared/constants/evaluation-schedule';
import { findItemDefinition } from '@smart-farm/shared/constants/items';
import { formatMetricValueParts, STATUS_INDICATOR_ID } from '@smart-farm/shared/constants/metrics';
import { MS_PER_SECOND } from '@smart-farm/shared/time';
import {
  defaultPeriodDays,
  findViewpointMeta,
  KEY_VIEWPOINT_IDS,
  SATISFACTION_DEFAULT_PERIOD_DAYS,
} from '@smart-farm/shared/constants/viewpoints';
import {
  DEFAULT_PERIOD_DAYS,
  isDataShortage,
  STATUS_LABELS,
  type EvaluationStatus,
  type Horizon,
  type PeriodDays,
  type UnknownReason,
} from '@smart-farm/shared/constants/status';
import type { HarvestInfo } from '@smart-farm/shared/schemas/harvest';
import type {
  CurrentResult,
  DashboardResponse,
  MetricValues,
  StatusDetail,
  ViewpointCard,
} from '@smart-farm/shared/schemas/evaluation';
import { getDashboard } from '../api/endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { CollapsiblePanel } from '../components/collapsible-panel.tsx';
import { staleValueNote, staleValueObservedAt } from '../components/current-stale-value.ts';
import { currentBasis } from '../components/current-title.ts';
import { EquipmentSelect } from '../components/equipment-select.tsx';
import {
  formatCount,
  formatDateTimeJst,
  formatDateTimeMinutesJst,
  formatMonthDay,
} from '../components/format.ts';
import {
  HorizonControls,
  periodQueryString,
  readPeriodQuery,
} from '../components/horizon-controls.tsx';
import { Icon, STATUS_ICON, ViewpointIcon } from '../components/icon.tsx';
import { StatusLegend } from '../components/legend.tsx';
import { MetricLabel } from '../components/metric-label.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { RecommendedActions } from '../components/recommended-actions.tsx';
import { RecordResponseLink } from '../components/record-response-link.tsx';
import { StatusBadge } from '../components/status-badge.tsx';
import { StatusBreakdown } from '../components/status-breakdown.tsx';
import { groupNamesByStatus } from '../components/status-breakdown-model.ts';
import { ViewpointDrawer } from '../components/viewpoint-drawer.tsx';
import { usePermission } from '../hooks/use-permission.ts';
import { usePeriodSelection } from '../hooks/use-horizon-selection.ts';
import { POLLING_INTERVAL_MS, usePolling } from '../hooks/use-polling.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS, viewpointDrawerPath } from '../router/paths.ts';
import { Link, navigate, useLocation } from '../router/router.tsx';

/** ダッシュボードの評価の視点。視点の切り替えはなく、長期（選んだ期間）で示す。 */
const DASHBOARD_HORIZON: Horizon = 'LONG';

/**
 * 観点の詳細へのパス。満足度は、専用の詳細（SC-04）へ。満足度は、期間を選んでいなければ、期間を付けない
 * （満足度の既定の 30 日で開く）。
 */
export function viewpointPath(
  viewpointId: string,
  periodDays: PeriodDays,
  selectedPeriodDays: PeriodDays | undefined,
): string {
  if (viewpointId !== 'satisfaction') {
    return `${PATHS.viewpoint(viewpointId)}?${periodQueryString(periodDays)}`;
  }
  return selectedPeriodDays === undefined
    ? PATHS.satisfaction
    : `${PATHS.satisfaction}?${new URLSearchParams({ periodDays: String(selectedPeriodDays) }).toString()}`;
}

/**
 * 「期間の評価」の見出し（判定の対象期間つき。カードごとには示さない）。期間を選んでいないときは、既定の期間と、満足度の期間（既定が違うため）。
 * 期間を選んだときは、満足度も、選んだ期間で評価するため、選んだ期間だけ。
 */
export function periodSectionTitle(selectedPeriodDays: PeriodDays | undefined): string {
  const { dashboard } = MESSAGES;
  if (selectedPeriodDays !== undefined) {
    return dashboard.periodTitleWithPeriod(dashboard.periodDays[selectedPeriodDays]);
  }
  return dashboard.periodTitleWithSatisfaction(
    dashboard.periodDays[DEFAULT_PERIOD_DAYS],
    dashboard.periodDays[SATISFACTION_DEFAULT_PERIOD_DAYS],
  );
}

function MetricMark(props: { readonly status: EvaluationStatus | undefined }): ReactNode {
  if (props.status === undefined) {
    return null;
  }
  return (
    <span className="metric-mark" title={STATUS_LABELS[props.status]}>
      <Icon name={STATUS_ICON[props.status]} size={15} />
      <span className="visually-hidden">{STATUS_LABELS[props.status]}</span>
    </span>
  );
}

/**
 * 主要メトリクスと、判定に使ったステータスコード。どちらもなければ、示さない。値を大きく、単位とラベルを小さく示す
 * （数値と単位は、別の要素。#604）。
 */
function MetricList(props: {
  readonly metrics: MetricValues;
  readonly metricStatuses: Readonly<Record<string, EvaluationStatus>>;
  readonly statusDetail: StatusDetail | null;
}): ReactNode {
  const metrics = Object.entries(props.metrics);
  if (metrics.length === 0 && props.statusDetail === null) {
    return null;
  }
  return (
    <dl className="metrics">
      {metrics.map(([metricId, value]) => {
        const { number, unit } = formatMetricValueParts(metricId, value);
        return (
          <div key={metricId}>
            <dt>
              <MetricLabel metricId={metricId} />
            </dt>
            <dd
              className={`metric-value metric-${props.metricStatuses[metricId]?.toLowerCase() ?? 'none'}`}
            >
              <MetricMark status={props.metricStatuses[metricId]} />
              <span className="metric-reading">
                <span className="metric-number">{number}</span>
                {unit === '' ? null : <span className="metric-unit">{unit}</span>}
              </span>
            </dd>
          </div>
        );
      })}
      {props.statusDetail === null ? null : (
        <div>
          <dt>
            <MetricLabel metricId={STATUS_INDICATOR_ID} />
          </dt>
          <dd className={`metric-value metric-${props.statusDetail.category.toLowerCase()}`}>
            <MetricMark status={props.statusDetail.category} />
            <span className="metric-name">{props.statusDetail.name}</span>
          </dd>
        </div>
      )}
    </dl>
  );
}

/** カードが示す、1 つの評価（「現在」は短期、「期間の評価」は長期）の結果。別の評価の結果とは、混ぜない（FR-5.6。#591）。 */
interface CardEvaluation {
  readonly status: EvaluationStatus;
  readonly metrics: MetricValues;
  readonly metricStatuses: Readonly<Record<string, EvaluationStatus>>;
  readonly statusDetail: StatusDetail | null;
  readonly diagnosticMessage: string;
  readonly recommendedAction: string;
  /** 評価の時刻。評価前の観点は null。 */
  readonly evaluatedAt: string | null;
  readonly isCustomCriteria: boolean;
  /** 「不明」の理由。理由がない（以前に保存した結果）は、データ不足として扱う。 */
  readonly unknownReason: UnknownReason | null | undefined;
  /**
   * 古さの上限を超えて、本日の最新の値を、判定の印なしで表示しているときの、その値の計測日時（ISO 8601）。ほかは null
   * （「現在」だけ。#619 の論点 7）。
   */
  readonly staleValueObservedAt: string | null;
}

function periodEvaluationOf(card: ViewpointCard): CardEvaluation {
  return {
    status: card.statuses.long,
    metrics: card.metrics,
    metricStatuses: card.metricStatuses,
    statusDetail: card.statusDetail,
    diagnosticMessage: card.diagnosticMessage,
    recommendedAction: card.recommendedAction,
    evaluatedAt: card.evaluatedAt,
    isCustomCriteria: card.isCustomCriteria,
    unknownReason: card.unknownReason,
    staleValueObservedAt: null,
  };
}

function currentEvaluationOf(current: CurrentResult): CardEvaluation {
  return {
    status: current.status,
    metrics: current.metrics,
    metricStatuses: current.metricStatuses,
    statusDetail: current.statusDetail,
    diagnosticMessage: current.diagnosticMessage,
    recommendedAction: current.recommendedAction,
    evaluatedAt: current.evaluatedAt,
    isCustomCriteria: current.isCustomCriteria,
    unknownReason: current.unknownReason,
    staleValueObservedAt: staleValueObservedAt({
      status: current.status,
      unknownReason: current.unknownReason,
      basisObservedAt: current.basisObservedAt,
      values: Object.values(current.metrics),
    }),
  };
}

/** 不明（データ不足）のカードの案内。データの入力・取り込みを確認する導線（観点の詳細の案内と、同じ行き先）。 */
function UnknownCardGuide(): ReactNode {
  return (
    <p className="card-guide">
      <span>{MESSAGES.dashboard.unknownGuide}</span>
      <Link to={PATHS.dataEntry}>{MESSAGES.dashboard.goDataEntry}</Link>
      <Link to={PATHS.settingsIngestion}>{MESSAGES.dashboard.goIngestion}</Link>
    </p>
  );
}

/**
 * 観点のカード。「現在」（`scope="current"`。重点 2 観点。大きなカード）と「期間の評価」（`scope="period"`。10 観点。小さなカード）で、同じ形。
 * 上から、見出し行（アイコン・観点名〔詳細へのリンクは、この 1 つだけ〕・「重点」ラベル・状態のバッジ）→ 基準の小見出し（「現在」だけ）→ 主要な指標 →
 * 異常・注意のときだけ、診断メッセージ・推奨アクション・「対応の結果を記録する」→ 評価の時刻・カスタムの判断基準の注記。
 * 枠の色は、このカードの評価の状態。正常は数値だけ。不明は、理由 1 行と、データ不足のときだけ案内。
 * `evaluation` が null は、「現在」の評価がまだない重点観点（不明として示す）。
 */
function ViewpointCardView(props: {
  readonly scope: 'current' | 'period';
  readonly card: ViewpointCard;
  readonly path: string;
  /** 対象のハウス（「対応の結果を記録する」の対象の設備）。 */
  readonly equipmentId: string;
  readonly evaluation: CardEvaluation | null;
  /** 「期間の評価」の、重点観点のカードに、「重点」のラベルを付けるか（「現在」のカードとの対応を、文字で示す）。 */
  readonly showKeyLabel: boolean;
}): ReactNode {
  const { scope, card, evaluation } = props;
  const testId = `${scope}-${card.viewpointId}`;
  const status = evaluation?.status ?? 'UNKNOWN';
  return (
    <li
      className={`result-card ${scope === 'current' ? 'current-card' : 'viewpoint-card'} status-border-${status.toLowerCase()}`}
      data-testid={testId}
    >
      <div className="card-head">
        <ViewpointIcon viewpointId={card.viewpointId} />
        {/* 詳細へのリンクは、題名の 1 つだけ（見出しの一覧から、観点名で移動できる。Issue #160） */}
        <h3>
          <Link to={props.path}>{card.name}</Link>
        </h3>
        {props.showKeyLabel ? (
          <span className="key-label">{MESSAGES.dashboard.keyViewpoint}</span>
        ) : null}
        <StatusBadge status={status} />
      </div>
      {scope === 'current' ? (
        <p className="card-basis" data-testid={`${testId}-basis`}>
          {currentBasis(card.viewpointId, card.current?.basisObservedAt)}
        </p>
      ) : null}
      {evaluation === null ? (
        <>
          <p className="diagnostic">{MESSAGES.dashboard.currentNotEvaluated}</p>
          <UnknownCardGuide />
        </>
      ) : (
        <EvaluationBody evaluation={evaluation} testId={testId} equipmentId={props.equipmentId} />
      )}
    </li>
  );
}

/** カードの本体: 主要な指標、状態に応じた診断・案内、評価の時刻。 */
function EvaluationBody(props: {
  readonly evaluation: CardEvaluation;
  readonly testId: string;
  readonly equipmentId: string;
}): ReactNode {
  const { evaluation, testId } = props;
  const { status } = evaluation;
  return (
    <>
      <MetricList
        metrics={evaluation.metrics}
        metricStatuses={evaluation.metricStatuses}
        statusDetail={evaluation.statusDetail}
      />
      {/* 古さの上限を超えた「現在」: 値の近くに、計測時刻と、状態を判定していない理由（判定の印は付けない。#619 の論点 7） */}
      {evaluation.staleValueObservedAt === null ? null : (
        <p className="card-stale-note" data-testid={`${testId}-stale-note`}>
          {staleValueNote(evaluation.staleValueObservedAt)}
        </p>
      )}
      {/* 診断メッセージ（原因）・推奨アクションは、異常・注意のカードにだけ。正常は数値だけ（正常のときの文は、観点の詳細で読める） */}
      {status === 'ERROR' || status === 'CAUTION' ? (
        <>
          <p className="diagnostic">{evaluation.diagnosticMessage}</p>
          <p className="action">
            <strong>{MESSAGES.dashboard.recommendedAction}: </strong>
            {evaluation.recommendedAction}
          </p>
          <RecordResponseLink status={status} equipmentId={props.equipmentId} />
        </>
      ) : null}
      {/* 不明: 理由の 1 行。案内は、データ不足のときだけ（待てば解消する理由には、出さない。ADR-0028 の D-1）。
          古い値の注記を出すときは、注記が理由を伝えるため、理由の 1 行は出さない（値があるのに「取得できていません」と読めないように。#619 の論点 8） */}
      {status === 'UNKNOWN' ? (
        <>
          {evaluation.staleValueObservedAt === null ? (
            <p className="diagnostic">{evaluation.diagnosticMessage}</p>
          ) : null}
          {isDataShortage(evaluation.unknownReason) ? <UnknownCardGuide /> : null}
        </>
      ) : null}
      {evaluation.evaluatedAt === null ? null : (
        <p className="evaluated-at" data-testid={`${testId}-evaluated-at`}>
          {MESSAGES.dashboard.cardEvaluatedAt}: {formatDateTimeMinutesJst(evaluation.evaluatedAt)}
        </p>
      )}
      {evaluation.isCustomCriteria ? (
        <p className="custom-criteria">{MESSAGES.dashboard.customCriteria}</p>
      ) : null}
    </>
  );
}

/** 最終のデータ取得日時（ヘッダーから、ダッシュボードの中へ移した。Issue #355）。手動のみの運用は、最終の手動入力。日時は、分まで（Issue #160）。 */
function DataStatusText(props: { readonly data: DashboardResponse }): ReactNode {
  const { data } = props;
  // 手動のみの運用（自動取り込みが有効でない）は、「最終のデータ取得」の代わりに、「最終の手動入力」を示す（Issue #202）
  const isManual = data.dataFreshness === 'MANUAL';
  const text = isManual
    ? data.lastManualInputAt === null
      ? MESSAGES.layout.noManualInput
      : formatDateTimeMinutesJst(data.lastManualInputAt)
    : data.dataFreshness === 'NONE'
      ? MESSAGES.layout.notReceived
      : formatDateTimeMinutesJst(data.lastReceivedAt);
  return (
    <span
      className={`data-status data-${data.dataFreshness.toLowerCase()}`}
      data-testid="data-status"
    >
      <span>{isManual ? MESSAGES.layout.lastManualInput : MESSAGES.layout.lastReceived}: </span>
      <span>{text}</span>
      {data.dataFreshness === 'STALE' ? <strong>（{MESSAGES.layout.stale}）</strong> : null}
    </span>
  );
}

/** 最終のデータ取得（手動のみの運用は、最終の手動入力）の説明。画面の更新（10 秒）と、取得間隔の違いを説明する（SC-11-9）。 */
function DataStatusNote(props: { readonly data: DashboardResponse }): ReactNode {
  const isManual = props.data.dataFreshness === 'MANUAL';
  return (
    <div data-testid="data-info-note-received">
      <dt>
        {isManual
          ? MESSAGES.dashboard.lastManualInputHintName
          : MESSAGES.dashboard.lastReceivedHintName}
      </dt>
      <dd>
        {isManual
          ? MESSAGES.dashboard.lastManualInputHint
          : MESSAGES.dashboard.lastReceivedHint(POLLING_INTERVAL_MS / MS_PER_SECOND)}
      </dd>
    </div>
  );
}

/** 見出しの帯の識別子。開閉の状態は、`DashboardPage` が持つ（読み込み中に、区画が作り直されても、保つため）。 */
type BandId = 'data-info' | 'actions' | 'harvest' | 'current' | 'period';

type BandOpenState = Readonly<Record<BandId, boolean>>;

/** 開閉の既定。「データの情報」だけ閉じ、ほかの区画は開く。 */
const DEFAULT_BAND_OPEN: BandOpenState = {
  'data-info': false,
  actions: true,
  harvest: true,
  current: true,
  period: true,
};

/** 帯の開閉の状態と、変更の通知。 */
interface BandControl {
  readonly open: BandOpenState;
  readonly onOpenChange: (id: BandId, open: boolean) => void;
}

/** ダッシュボードの区画の、見出しの帯。開閉の状態は、`control` が持つ。 */
function SectionBand(props: {
  readonly id: BandId;
  readonly title: string;
  readonly control: BandControl;
  readonly summaryExtra?: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  const { id, control } = props;
  return (
    <CollapsiblePanel
      variant="band"
      testId={`band-${id}`}
      headingId={`band-${id}-heading`}
      title={props.title}
      open={control.open[id]}
      onOpenChange={(open) => {
        control.onOpenChange(id, open);
      }}
      summaryExtra={props.summaryExtra}
    >
      {props.children}
    </CollapsiblePanel>
  );
}

/**
 * 「データの情報」の帯。見出し行（閉じていても見える）に、最終のデータ取得（手動のみの運用は、最終の手動入力）と最終の評価を、1 行で示す。
 * 開くと、更新の仕組みの説明を、本文で示す（「?」のボタンではない）。警告（データが古い・評価が更新されていない）は、帯の外に置く（`DashboardContent`）。
 */
function DataInfoBand(props: {
  readonly data: DashboardResponse;
  readonly control: BandControl;
}): ReactNode {
  const { data } = props;
  return (
    <SectionBand
      id="data-info"
      title={MESSAGES.dashboard.dataInfo}
      control={props.control}
      summaryExtra={
        <span className="band-meta" data-testid="dashboard-meta">
          <DataStatusText data={data} />
          {data.evaluatedAt === null ? null : (
            <>
              <span className="meta-separator" aria-hidden="true">
                ／
              </span>
              {MESSAGES.dashboard.evaluatedAt}: {formatDateTimeMinutesJst(data.evaluatedAt)}
            </>
          )}
        </span>
      }
    >
      <dl className="data-info-notes">
        <DataStatusNote data={data} />
        {data.evaluatedAt === null ? null : (
          <div data-testid="data-info-note-evaluated">
            <dt>{MESSAGES.dashboard.evaluatedAtHintName}</dt>
            <dd>{MESSAGES.dashboard.evaluatedAtHint(EVALUATION_STALE_MINUTES)}</dd>
          </div>
        )}
      </dl>
    </SectionBand>
  );
}

export function DashboardPage(): ReactNode {
  const { api } = useAuth();
  const {
    selectedEquipmentId,
    selectedFacilityId,
    selectEquipment,
    equipmentTree,
    equipmentError,
  } = useAppState();
  // 全設備を閲覧できない利用者（一般）には、設備の登録ではなく、割り当ての案内を示す（Issue #330）
  const canViewAll = usePermission('equipment:view-all');
  const { periodDays, selectedPeriodDays, setPeriodDays } = usePeriodSelection();
  // 帯の開閉の状態。読み込み中は、区画が作り直されるため、区画の外（ここ）で持つ。ブラウザには記憶しない（再読み込みで、既定に戻る）
  const [bandOpen, setBandOpen] = useState<BandOpenState>(DEFAULT_BAND_OPEN);
  const bandControl: BandControl = {
    open: bandOpen,
    onOpenChange: (id, open) => {
      setBandOpen((current) => (current[id] === open ? current : { ...current, [id]: open }));
    },
  };
  // 観点の詳細のドロワー: URL の `viewpoint`（知らない観点は、無視する）
  const { pathname, search } = useLocation();
  const viewpointParam = search.get('viewpoint');
  const drawerViewpointId =
    viewpointParam !== null && findViewpointMeta(viewpointParam) !== undefined
      ? viewpointParam
      : undefined;
  const closeDrawer = useCallback(() => {
    // 期間（ドロワーの中で変えたものを含む）は、保ち、ドロワーのクエリ（観点・視点）だけを外す
    const next = new URLSearchParams(window.location.search);
    next.delete('viewpoint');
    next.delete('horizon');
    const query = next.toString();
    navigate(query === '' ? pathname : `${pathname}?${query}`, { replace: true });
  }, [pathname]);

  const fetchDashboard = useCallback(async () => {
    if (selectedFacilityId === undefined) {
      return undefined;
    }
    // 期間は、選んだときだけ送る（選んでいなければ、観点ごとの既定の期間。満足度は 30 日、ほかは 7 日）
    return getDashboard(api, {
      equipmentId: selectedFacilityId,
      horizon: DASHBOARD_HORIZON,
      periodDays: selectedPeriodDays,
    });
  }, [api, selectedFacilityId, selectedPeriodDays]);
  const { data, error, refreshError, reload, version } = usePolling(fetchDashboard);

  // ダッシュボードはハウス単位。観点の詳細で、ロボット・センサーを選んでから戻ったときは、選択を、そのハウスにそろえる
  // （カードから開く観点の詳細が、ダッシュボードの示すハウスの詳細になる）
  // ドロワーを開いている間は、そろえない（ドロワーの中で、ロボット・センサーを選べるように）。閉じたときに、そろえる
  const drawerOpen = drawerViewpointId !== undefined;
  useEffect(() => {
    if (
      !drawerOpen &&
      selectedFacilityId !== undefined &&
      selectedEquipmentId !== selectedFacilityId
    ) {
      selectEquipment(selectedFacilityId);
    }
  }, [drawerOpen, selectedEquipmentId, selectedFacilityId, selectEquipment]);

  // 手動の更新: 押した時点の取得の回数を覚え、取得が完了する（回数が変わる）まで、更新中にする
  const [refreshFrom, setRefreshFrom] = useState<number | null>(null);
  const refreshing = refreshFrom !== null && refreshFrom === version;
  const refresh = (): void => {
    if (!refreshing) {
      setRefreshFrom(version);
      reload();
    }
  };

  if (equipmentError !== undefined) {
    return <ErrorView error={equipmentError} />;
  }
  if (equipmentTree === undefined) {
    return <LoadingView />;
  }
  if (selectedFacilityId === undefined) {
    return (
      <section>
        <h1>{MESSAGES.dashboard.title}</h1>
        <div role="status" className="notice notice-info">
          <Icon name="info" size={18} />
          {canViewAll ? (
            <>
              <p>{MESSAGES.dashboard.noEquipment}</p>
              <p className="notice-links">
                <Link to={PATHS.settingsEquipment}>{MESSAGES.nav.equipment}</Link>
              </p>
            </>
          ) : (
            <p>{MESSAGES.dashboard.noViewableFacility}</p>
          )}
        </div>
      </section>
    );
  }

  let content: ReactNode;
  if (error !== undefined) {
    content = <ErrorView error={error} onRetry={reload} />;
  } else if (data === undefined) {
    content = <LoadingView />;
  } else {
    // 更新に一時的に失敗しても、取得済みの内容を消さず、古い内容であることを知らせる（V-061）
    content = (
      <>
        {refreshError === undefined ? null : (
          <p role="status" className="notice notice-warning" data-testid="stale-data-notice">
            <Icon name="status-caution" size={18} />
            {MESSAGES.common.staleData}
          </p>
        )}
        <DashboardContent
          data={data}
          selectedPeriodDays={selectedPeriodDays}
          bandControl={bandControl}
        />
      </>
    );
  }

  // 期間を切り替えて取得し直している間も、切り替えの操作は表示したままにする
  return (
    <section className="dashboard">
      <div className="page-head">
        <h1>{MESSAGES.dashboard.title}</h1>
      </div>
      <div className="page-controls" data-testid="dashboard-controls">
        <EquipmentSelect label={MESSAGES.dashboard.targetFacility} facilitiesOnly />
        <HorizonControls
          horizon={DASHBOARD_HORIZON}
          periodDays={periodDays}
          periodLabel={MESSAGES.dashboard.periodShort}
          onPeriodChange={setPeriodDays}
        />
        <button
          type="button"
          className="refresh-button"
          aria-disabled={refreshing}
          aria-busy={refreshing}
          onClick={refresh}
        >
          <Icon name="refresh" size={16} />
          {refreshing ? MESSAGES.dashboard.refreshing : MESSAGES.dashboard.refresh}
        </button>
      </div>
      {content}
      {drawerViewpointId === undefined ? null : (
        <ViewpointDrawer
          viewpointId={drawerViewpointId}
          pagePath={viewpointPath(
            drawerViewpointId,
            readPeriodQuery(search) ?? defaultPeriodDays(drawerViewpointId),
            readPeriodQuery(search),
          )}
          viewpointIds={data?.viewpoints.map((card) => card.viewpointId) ?? []}
          selectedPeriodDays={readPeriodQuery(search)}
          onClose={closeDrawer}
        />
      )}
    </section>
  );
}

/** 警告に示す、古い設備の名前の数（それを超えた分は、「ほか N 件」）。 */
const STALE_NAMES_SHOWN = 3;

/** 古い設備の一覧（開くと、設備名・最終の受信日時・基準〔分〕。Issue #158。ADR-0016 の D-12）。 */
function StaleEquipmentList(props: {
  readonly items: DashboardResponse['staleEquipment'];
}): ReactNode {
  return (
    <details className="stale-equipment-list" data-testid="stale-equipment-details">
      <summary>{MESSAGES.dashboard.staleEquipmentList(props.items.length)}</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">{MESSAGES.dashboard.staleEquipmentName}</th>
            <th scope="col">{MESSAGES.dashboard.staleEquipmentLastReceived}</th>
            <th scope="col">{MESSAGES.dashboard.staleEquipmentThreshold}</th>
          </tr>
        </thead>
        <tbody>
          {props.items.map((item) => (
            <tr key={item.equipmentId}>
              <th scope="row">{item.name}</th>
              <td>{formatDateTimeJst(item.lastReceivedAt)}</td>
              <td>{MESSAGES.dashboard.staleEquipmentMinutes(item.thresholdMinutes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** 収穫量の単位（収穫数の項目の定義の単位。個）。 */
const HARVEST_UNIT = findItemDefinition('harvestCount')?.unit ?? '';

/** 収穫量のタイルの値。記録がなければ「—」（0 では代用しない。単位も示さない）。 */
function HarvestValue(props: {
  readonly testId: string;
  readonly count: number | null;
}): ReactNode {
  return (
    <span className="harvest-reading">
      <span className="harvest-number" data-testid={props.testId}>
        {props.count === null ? MESSAGES.common.missingValue : formatCount(props.count)}
      </span>
      {props.count === null ? null : <span className="harvest-unit">{HARVEST_UNIT}</span>}
    </span>
  );
}

/** 今月の見込み（今月のタイルの下の 1 行）。出せないときは、理由つきで「—」。 */
function HarvestForecast(props: { readonly harvest: HarvestInfo }): ReactNode {
  const { dashboard } = MESSAGES;
  const { forecast } = props.harvest;
  return (
    <p className="harvest-forecast" data-testid="harvest-forecast">
      {dashboard.harvestForecastLabel}{' '}
      {forecast === null ? (
        <>
          {MESSAGES.common.missingValue}
          {dashboard.harvestForecastUnavailable}
        </>
      ) : (
        <>
          <strong className="harvest-forecast-value">{formatCount(forecast.monthCount)}</strong>{' '}
          {HARVEST_UNIT}
          {dashboard.harvestForecastBasis}
        </>
      )}
    </p>
  );
}

/** 注記（該当するものだけ。なければ null）。手動入力の日（今月）→ 本日が手動 → データが古い・記録のないロボット。 */
function harvestNotes(harvest: HarvestInfo): string[] {
  const { dashboard } = MESSAGES;
  return [
    harvest.manualDates.length > 0
      ? dashboard.harvestNoteManualMonth(harvest.manualDates.map(formatMonthDay))
      : undefined,
    harvest.todayIsManual ? dashboard.harvestNoteManualToday : undefined,
    // 一部のロボットだけ（全台は、値の「—」・「本日の記録がありません」で足りる。「少ない」ではないため）
    harvest.unavailableRobotCount > 0 && harvest.unavailableRobotCount < harvest.robotCount
      ? dashboard.harvestNoteStale(harvest.robotCount, harvest.unavailableRobotCount)
      : undefined,
  ].filter((note): note is string => note !== undefined);
}

/**
 * 「収穫の情報」の帯の本文。「本日の収穫量」「今月の収穫量」の 2 つのタイル（収穫量は、判定ではないため、状態の色でなく、中立の色。
 * アイコンなし）と、今月の見込み、注記（タイルの下に 1 か所）。
 */
function HarvestBody(props: { readonly harvest: HarvestInfo }): ReactNode {
  const { dashboard } = MESSAGES;
  const { harvest } = props;
  const notes = harvestNotes(harvest);
  return (
    <>
      <ul className="harvest-tiles">
        <li className="harvest-tile" data-testid="harvest-today">
          <span className="harvest-label">{dashboard.harvestToday}</span>
          <HarvestValue testId="harvest-today-value" count={harvest.todayCount} />
          {harvest.todayCount === null ? (
            <p className="harvest-note-small" data-testid="harvest-today-empty">
              {dashboard.harvestTodayEmpty}
            </p>
          ) : null}
        </li>
        <li className="harvest-tile" data-testid="harvest-month">
          <span className="harvest-label">{dashboard.harvestMonth}</span>
          <HarvestValue testId="harvest-month-value" count={harvest.monthCount} />
          <HarvestForecast harvest={harvest} />
        </li>
      </ul>
      {notes.length === 0 ? null : (
        <ul className="harvest-notes" data-testid="harvest-notes">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function DashboardContent(props: {
  readonly data: DashboardResponse;
  readonly selectedPeriodDays: PeriodDays | undefined;
  readonly bandControl: BandControl;
}): ReactNode {
  const { data, bandControl } = props;
  // 評価が更新されていないとき（最終の評価から 15 分以上）は、その日時。画面の更新（10 秒ごと）のたびに、判定し直す。
  // 現在は、端末の時計（サーバーとの時計のずれは、考慮しない）
  const staleEvaluatedAt = isEvaluationStale(data.evaluatedAt, new Date())
    ? data.evaluatedAt
    : null;
  const cards = data.viewpoints.map((card) => ({
    card,
    path: viewpointDrawerPath(card.viewpointId, props.selectedPeriodDays),
  }));
  // 「現在」セクション: 重点 2 観点（表示順）。「現在」の評価がまだない観点も、不明のカードで示す
  const keyCards = KEY_VIEWPOINT_IDS.flatMap((viewpointId) =>
    cards.filter(({ card }) => card.viewpointId === viewpointId),
  );
  // 内訳の吹き出し・読み上げの観点名: 「期間の評価」のカードと同じ順（表示順）、同じ状態（`statuses.long`）
  const breakdownNames = groupNamesByStatus(
    cards.map(({ card }) => ({ name: card.name, status: card.statuses.long })),
  );
  return (
    <>
      {staleEvaluatedAt === null ? null : (
        <p role="alert" className="notice notice-warning" data-testid="evaluation-stale">
          <Icon name="status-caution" size={18} />
          {MESSAGES.dashboard.evaluationStale(formatDateTimeJst(staleEvaluatedAt))}
        </p>
      )}
      {data.dataFreshness === 'STALE' ? (
        <div className="notice notice-warning">
          <Icon name="status-caution" size={18} />
          <p role="alert">
            {MESSAGES.dashboard.freshnessStale}
            {data.staleEquipment.length > 0 ? (
              <span data-testid="stale-equipment">
                {MESSAGES.dashboard.staleEquipment(
                  data.staleEquipment.slice(0, STALE_NAMES_SHOWN).map((item) => item.name),
                  Math.max(0, data.staleEquipment.length - STALE_NAMES_SHOWN),
                )}
              </span>
            ) : null}
          </p>
          {data.staleEquipment.length > 0 ? (
            <StaleEquipmentList items={data.staleEquipment} />
          ) : null}
        </div>
      ) : null}
      {data.dataFreshness === 'MANUAL' ? (
        <div role="status" className="notice notice-info" data-testid="freshness-manual">
          <Icon name="info" size={18} />
          <p>{MESSAGES.dashboard.freshnessManual}</p>
          <p className="notice-links">
            <Link to={PATHS.dataEntry}>{MESSAGES.dashboard.goDataEntry}</Link>
          </p>
        </div>
      ) : null}
      {data.dataFreshness === 'NONE' ? (
        <div role="status" className="notice notice-info">
          <Icon name="info" size={18} />
          <p>{MESSAGES.dashboard.freshnessNone}</p>
          <p className="notice-links">
            <Link to={PATHS.dataEntry}>{MESSAGES.dashboard.goDataEntry}</Link>
            <Link to={PATHS.settingsIngestion}>{MESSAGES.dashboard.goIngestion}</Link>
          </p>
        </div>
      ) : null}

      <DataInfoBand data={data} control={bandControl} />

      <StatusLegend />

      <SectionBand id="actions" title={MESSAGES.dashboard.actionsTitle} control={bandControl}>
        <RecommendedActions
          cards={data.viewpoints}
          equipmentId={data.equipmentId}
          selectedPeriodDays={props.selectedPeriodDays}
        />
      </SectionBand>

      {data.harvest === null ? null : (
        <SectionBand id="harvest" title={MESSAGES.dashboard.harvestInfo} control={bandControl}>
          <HarvestBody harvest={data.harvest} />
        </SectionBand>
      )}

      <SectionBand id="current" title={MESSAGES.dashboard.currentTitle} control={bandControl}>
        <ul className="current-cards">
          {keyCards.map(({ card, path }) => (
            <ViewpointCardView
              key={card.viewpointId}
              scope="current"
              card={card}
              path={path}
              equipmentId={data.equipmentId}
              evaluation={card.current === null ? null : currentEvaluationOf(card.current)}
              showKeyLabel={false}
            />
          ))}
        </ul>
      </SectionBand>

      <SectionBand
        id="period"
        title={periodSectionTitle(props.selectedPeriodDays)}
        control={bandControl}
      >
        {/* 先頭: 状態ごとの観点の数の内訳（ドーナツ＋表。10 観点の、それぞれの「期間の評価」の状態。#605） */}
        <div className="breakdown-section">
          <h3>{MESSAGES.dashboard.breakdownTitle}</h3>
          <StatusBreakdown counts={data.periodSummary} viewpointNames={breakdownNames} />
        </div>
        <ul className="viewpoint-cards">
          {cards.map(({ card, path }) => (
            <ViewpointCardView
              key={card.viewpointId}
              scope="period"
              card={card}
              path={path}
              equipmentId={data.equipmentId}
              evaluation={periodEvaluationOf(card)}
              showKeyLabel={KEY_VIEWPOINT_IDS.includes(card.viewpointId)}
            />
          ))}
        </ul>
      </SectionBand>
    </>
  );
}
