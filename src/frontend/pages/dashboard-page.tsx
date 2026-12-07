/**
 * SC-02 ダッシュボード（UC-01、UC-04。FR-6.1〜6.3、6.6、6.7）。ハウス単位。
 * 操作: 対象（ハウス）・期間の選択・手動の更新（常に表示する。ハウスを選ぶ欄の名前は「対象」）。表示: 見出しの帯の区画（ADR-0028 の D-2）。
 * 区画は、並び順に、「データの情報」の帯（見出し行〔閉じていても見える〕に、見出し・警告のバッジ・囲みの「最終のデータ取得／最終の評価」〔分まで〕。
 * 開くと、データの状態の通知〔警告 2 種・情報 2 種。コールアウト〕と、最終のデータ取得・最終の評価〔日時と更新の仕組みの説明。コールアウト〕。既定は閉じる〔警告があっても〕。
 * 囲みは、画面幅 600px 未満では隠す。警告のバッジは、隠さない）、
 * 推奨アクション（重点 2 観点のうち、異常・注意のものだけの項目。悪い方の評価の推奨アクション。「対応の結果を記録する」は、観点の詳細で行う）、収穫の情報（本日・今月の収穫量と今月の見込み。ロボットのいないハウスは、帯ごと出さない）、「現在」セクション（重点 2 観点の大きなカード。広い幅で 2 列、900px 以下で 1 列）、
 * 「期間の評価」セクション（先頭に、状態ごとの観点の数の内訳〔ドーナツ＋表。表に、状態の意味の列がある〕、続いて 10 観点の小さなカード。2 列 × 5 行。600px 未満は 1 列）。
 * 「状態の見かた」（凡例）は、廃止した（意味は、内訳の表の「意味」の列）。
 * 帯の既定は開（「データの情報」だけ、警告があっても閉じる。警告は、見出し行のバッジで知らせる）。
 * 開閉の状態は、画面の更新・期間・ハウスの切り替えでも保ち、再読み込みで既定に戻る（ブラウザには記憶しない）。
 * カードは、1 つの評価（「現在」は短期、「期間の評価」は長期）の結果だけから、観点名（詳細へのリンク）・状態のバッジ・主要な指標（ミニカード。指標名と右上のヘルプヒント、判定の印・値・単位）・評価の時刻を示す。
 * 診断メッセージ・推奨アクション・「対応の結果を記録する」は、カードに出さない（異常・注意のカードでも。推奨アクションの帯と、観点の詳細で確認する）。
 * 不明のカードは、理由 1 行と、データ不足のときの案内を示す。古さの上限を超えた「現在」（状態は不明のまま）は、本日の最新の値を、判定の印なしで示し、
 * 指標の一覧の直後に、計測時刻と理由の注記を 1 行示す。枠の色は、そのカードの評価の状態（短期と長期の「悪い方」への合成は、しない）。
 * 判定の対象期間は、「期間の評価」の見出しに示す（カードごとには示さない。満足度の既定の期間が、ほかと違うことも、見出しで示す）。
 * 評価が更新されていない（最終の評価から 15 分以上）ときは、警告を出す。古い設備があるときは、警告を開くと、設備名・最終の受信日時・基準（分）の一覧を示す
 * 。データの状態の通知（警告 2 種・情報 2 種）は、「データの情報」の帯の中に収める（閉じていても分かるよう、警告のバッジを、見出し行に出す）。
 * 約10秒間隔で最新の評価結果を読み直す（タブの表示中のみ）。視点（短期・長期）の切り替えはない。
 * 状態ごとの観点の数は、「期間の評価」の内訳だけを示す（API の `periodSummary`。「現在」の内訳は設けない。ADR-0028 の D-2）。
 * 期間は、URL のクエリで保持する。カードの観点名を選ぶと、観点の詳細（SC-03。満足度は SC-04）を、右からのドロワーで開く
 * （URL は `/?viewpoint=観点`。ダッシュボードは、描画したまま保つ）。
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
import { monthPoints, recentPoints } from '../components/harvest-chart-model.ts';
import { HarvestMiniChart } from '../components/harvest-mini-chart.tsx';
import { Icon, STATUS_ICON, ViewpointIcon, type IconName } from '../components/icon.tsx';
import { MetricCardLabel } from '../components/metric-label.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { RecommendedActions } from '../components/recommended-actions.tsx';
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
 * 主要メトリクスと、判定に使ったステータスコード。どちらもなければ、示さない。各メトリクスは、枠線＋淡い中立の背景の小さなカード（ミニカード）:
 * 上段（dt）に指標名（左）とヘルプヒント（右上）、下段（dd）に判定の印・値（大）・単位（小）（数値と単位は、別の要素）。
 * 判定の印と値の色は状態の色、枠・背景は中立（色だけに頼らない）。カード内で、ミニカードを 2 列の格子にする（狭い幅は 1 列。CSS）。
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
          <div key={metricId} className="metric-card">
            <dt className="metric-card-head">
              <MetricCardLabel metricId={metricId} />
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
        <div className="metric-card">
          <dt className="metric-card-head">
            <MetricCardLabel metricId={STATUS_INDICATOR_ID} />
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

/** カードが示す、1 つの評価（「現在」は短期、「期間の評価」は長期）の結果。別の評価の結果とは、混ぜない（FR-5.6）。 */
interface CardEvaluation {
  readonly status: EvaluationStatus;
  readonly metrics: MetricValues;
  readonly metricStatuses: Readonly<Record<string, EvaluationStatus>>;
  readonly statusDetail: StatusDetail | null;
  /** 不明のときの理由 1 行（診断メッセージ）。カードには、不明のときだけ示す（異常・注意の診断は、示さない）。 */
  readonly diagnosticMessage: string;
  /** 評価の時刻。評価前の観点は null。 */
  readonly evaluatedAt: string | null;
  readonly isCustomCriteria: boolean;
  /** 「不明」の理由。理由がない（以前に保存した結果）は、データ不足として扱う。 */
  readonly unknownReason: UnknownReason | null | undefined;
  /**
   * 古さの上限を超えて、本日の最新の値を、判定の印なしで表示しているときの、その値の計測日時（ISO 8601）。ほかは null
   * （「現在」だけ）。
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
 * 上から、見出し行（アイコン・観点名〔詳細へのリンクは、この 1 つだけ〕・状態のバッジ）→ 基準の小見出し（「現在」だけ）→ 主要な指標（ミニカード）→
 * 評価の時刻・カスタムの判断基準の注記。診断メッセージ・推奨アクション・「対応の結果を記録する」は、示さない。
 * 枠の色は、このカードの評価の状態。不明は、理由 1 行と、データ不足のときだけ案内。
 * `evaluation` が null は、「現在」の評価がまだない重点観点（不明として示す）。
 */
function ViewpointCardView(props: {
  readonly scope: 'current' | 'period';
  readonly card: ViewpointCard;
  readonly path: string;
  readonly evaluation: CardEvaluation | null;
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
        {/* 詳細へのリンクは、題名の 1 つだけ（見出しの一覧から、観点名で移動できる） */}
        <h3>
          <Link to={props.path}>{card.name}</Link>
        </h3>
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
        <EvaluationBody evaluation={evaluation} testId={testId} />
      )}
    </li>
  );
}

/** カードの本体: 主要な指標、不明のときの理由・案内、評価の時刻。 */
function EvaluationBody(props: {
  readonly evaluation: CardEvaluation;
  readonly testId: string;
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
      {/* 古さの上限を超えた「現在」: 値の近くに、計測時刻と、状態を判定していない理由（判定の印は付けない） */}
      {evaluation.staleValueObservedAt === null ? null : (
        <p className="card-stale-note" data-testid={`${testId}-stale-note`}>
          {staleValueNote(evaluation.staleValueObservedAt)}
        </p>
      )}
      {/* 診断メッセージ・推奨アクション・「対応の結果を記録する」は、カードに出さない（異常・注意でも。推奨アクションの帯と、観点の詳細で確認する）。
          不明: 理由の 1 行。案内は、データ不足のときだけ（待てば解消する理由には、出さない。ADR-0028 の D-1）。
          古い値の注記を出すときは、注記が理由を伝えるため、理由の 1 行は出さない（値があるのに「取得できていません」と読めないように） */}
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

/**
 * 最終のデータ取得日時の名前と値（ヘッダーから、ダッシュボードの中へ移した）。手動のみの運用（自動取り込みが有効でない）は、
 * 「最終のデータ取得」の代わりに、最終の手動入力。日時は、分まで。
 */
function dataStatusParts(data: DashboardResponse): {
  readonly label: string;
  readonly text: string;
} {
  const isManual = data.dataFreshness === 'MANUAL';
  const text = isManual
    ? data.lastManualInputAt === null
      ? MESSAGES.layout.noManualInput
      : formatDateTimeMinutesJst(data.lastManualInputAt)
    : data.dataFreshness === 'NONE'
      ? MESSAGES.layout.notReceived
      : formatDateTimeMinutesJst(data.lastReceivedAt);
  return {
    label: isManual ? MESSAGES.layout.lastManualInput : MESSAGES.layout.lastReceived,
    text,
  };
}

/** 見出し行の囲みの、最終のデータ取得（手動のみの運用は、最終の手動入力）。 */
function DataStatusText(props: { readonly data: DashboardResponse }): ReactNode {
  const { data } = props;
  const { label, text } = dataStatusParts(data);
  return (
    <span
      className={`data-status data-${data.dataFreshness.toLowerCase()}`}
      data-testid="data-status"
    >
      <span>{label}: </span>
      <span>{text}</span>
      {data.dataFreshness === 'STALE' ? <strong>（{MESSAGES.layout.stale}）</strong> : null}
    </span>
  );
}

/**
 * 「データの情報」の区画の中の、情報のコールアウト（枠・アイコン・背景。警告の色は使わない）。上段に項目名と日時、下段に説明文。
 * 静的な案内のため、`role` は付けない（日時が、画面の更新で変わるたびに、読み上げさせない）。
 */
function DataInfoNote(props: {
  readonly testId: string;
  readonly name: string;
  readonly value: string;
  readonly valueSuffix?: ReactNode;
  readonly hint: string;
}): ReactNode {
  return (
    <div className="notice notice-info" data-testid={props.testId}>
      <Icon name="info" size={18} />
      <p className="data-info-note-title">
        <strong>{props.name}</strong>:{' '}
        <span data-testid={`${props.testId}-value`}>{props.value}</span>
        {props.valueSuffix}
      </p>
      <p>{props.hint}</p>
    </div>
  );
}

/** 最終のデータ取得（手動のみの運用は、最終の手動入力）のコールアウト。画面の更新（10 秒）と、取得間隔の違いを説明する（SC-11-9）。 */
function DataStatusNote(props: { readonly data: DashboardResponse }): ReactNode {
  const { data } = props;
  const isManual = data.dataFreshness === 'MANUAL';
  return (
    <DataInfoNote
      testId="data-info-note-received"
      name={
        isManual
          ? MESSAGES.dashboard.lastManualInputHintName
          : MESSAGES.dashboard.lastReceivedHintName
      }
      value={dataStatusParts(data).text}
      valueSuffix={
        data.dataFreshness === 'STALE' ? <strong>（{MESSAGES.layout.stale}）</strong> : null
      }
      hint={
        isManual
          ? MESSAGES.dashboard.lastManualInputHint
          : MESSAGES.dashboard.lastReceivedHint(POLLING_INTERVAL_MS / MS_PER_SECOND)
      }
    />
  );
}

/** 見出しの帯の識別子。開閉の状態は、`DashboardPage` が持つ（読み込み中に、区画が作り直されても、保つため）。 */
type BandId = 'data-info' | 'actions' | 'harvest' | 'current' | 'period';

type BandOpenState = Readonly<Record<BandId, boolean>>;

/**
 * 開閉の既定。「データの情報」は、警告があっても閉（警告は、見出し行のバッジで知らせる。ADR-0028 の D-2）。ほかの区画は開く。
 */
const DEFAULT_BAND_OPEN: BandOpenState = {
  'data-info': false,
  actions: true,
  harvest: true,
  current: true,
  period: true,
};

/** データの状態の警告（バッジ・コールアウトに使う）。 */
interface DataWarnings {
  /** データが古い（古い設備がある）。 */
  readonly dataStale: boolean;
  /** 評価が更新されていないとき（最終の評価から 15 分以上）は、その日時。ほかは null。 */
  readonly evaluationStaleAt: string | null;
}

/** 評価が更新されていないかは、端末の時計で判定する（サーバーとの時計のずれは、考慮しない）。画面の更新（10 秒ごと）のたびに、判定し直す。 */
function dataWarningsOf(data: DashboardResponse): DataWarnings {
  return {
    dataStale: data.dataFreshness === 'STALE',
    evaluationStaleAt: isEvaluationStale(data.evaluatedAt, new Date()) ? data.evaluatedAt : null,
  };
}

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

/** 見出し行の警告バッジ（アイコン＋短い文言。色だけに頼らない）。 */
function WarningBadge(props: { readonly testId: string; readonly label: string }): ReactNode {
  return (
    <span className="band-badge band-badge-warning" data-testid={props.testId}>
      <Icon name="status-caution" size={14} />
      {props.label}
    </span>
  );
}

/**
 * 「データの情報」の区画の中のコールアウト（枠・アイコン・背景）。警告（データが古い・評価が更新されていない）は警告の色、
 * 情報（手動のみの運用・データが未取得）は情報の色。上から、評価が更新されていない → データが古い → 手動のみの運用 → 未取得
 * → 最終のデータ取得（手動のみの運用は最終の手動入力）→ 最終の評価（評価がまだなければ出さない。日時と説明の情報のコールアウト）。
 * 警告は `role="alert"`、データの状態の情報は `role="status"`、日時と説明のコールアウトは `role` なし。
 */
function DataCallouts(props: {
  readonly data: DashboardResponse;
  readonly warnings: DataWarnings;
}): ReactNode {
  const { data, warnings } = props;
  const { dashboard } = MESSAGES;
  const callouts = [
    warnings.evaluationStaleAt === null ? null : (
      <p
        key="evaluation-stale"
        role="alert"
        className="notice notice-warning"
        data-testid="evaluation-stale"
      >
        <Icon name="status-caution" size={18} />
        {dashboard.evaluationStale(formatDateTimeJst(warnings.evaluationStaleAt))}
      </p>
    ),
    warnings.dataStale ? (
      <div key="freshness-stale" className="notice notice-warning" data-testid="freshness-stale">
        <Icon name="status-caution" size={18} />
        <p role="alert">
          {/* 警告の文と、古い設備の名前は、別の行にする（つながって読めないように。文字としても、空白で区切る） */}
          <span className="stale-message">{dashboard.freshnessStale}</span>
          {data.staleEquipment.length > 0 ? (
            <>
              {' '}
              <span data-testid="stale-equipment" className="stale-equipment-names">
                {dashboard.staleEquipment(
                  data.staleEquipment.slice(0, STALE_NAMES_SHOWN).map((item) => item.name),
                  Math.max(0, data.staleEquipment.length - STALE_NAMES_SHOWN),
                )}
              </span>
            </>
          ) : null}
        </p>
        {data.staleEquipment.length > 0 ? <StaleEquipmentList items={data.staleEquipment} /> : null}
      </div>
    ) : null,
    data.dataFreshness === 'MANUAL' ? (
      <div
        key="freshness-manual"
        role="status"
        className="notice notice-info"
        data-testid="freshness-manual"
      >
        <Icon name="info" size={18} />
        <p>{dashboard.freshnessManual}</p>
        <p className="notice-links">
          <Link to={PATHS.dataEntry}>{dashboard.goDataEntry}</Link>
        </p>
      </div>
    ) : null,
    data.dataFreshness === 'NONE' ? (
      <div
        key="freshness-none"
        role="status"
        className="notice notice-info"
        data-testid="freshness-none"
      >
        <Icon name="info" size={18} />
        <p>{dashboard.freshnessNone}</p>
        <p className="notice-links">
          <Link to={PATHS.dataEntry}>{dashboard.goDataEntry}</Link>
          <Link to={PATHS.settingsIngestion}>{dashboard.goIngestion}</Link>
        </p>
      </div>
    ) : null,
    // 最終のデータ取得（手動のみの運用は最終の手動入力）・最終の評価: 日時と説明。警告・情報の通知の下に置く
    <DataStatusNote key="note-received" data={data} />,
    data.evaluatedAt === null ? null : (
      <DataInfoNote
        key="note-evaluated"
        testId="data-info-note-evaluated"
        name={dashboard.evaluatedAtHintName}
        value={formatDateTimeMinutesJst(data.evaluatedAt)}
        hint={dashboard.evaluatedAtHint(EVALUATION_STALE_MINUTES)}
      />
    ),
  ].filter((callout) => callout !== null);
  return <div className="data-info-callouts">{callouts}</div>;
}

/**
 * 「データの情報」の帯。見出し行（閉じていても見える）に、見出し・警告のバッジ（警告ごと。情報の通知には付けない）・囲みの
 * 「最終のデータ取得（手動のみの運用は、最終の手動入力）／最終の評価」を示す（画面幅 600px 未満では、囲みを隠す。CSS。警告のバッジは、隠さない）。
 * 既定は閉じる（警告があっても）。開くと、上から、データの状態の通知（コールアウト）と、最終のデータ取得・最終の評価（日時と、更新の仕組みの説明の
 * コールアウト）を、本文で示す。
 */
function DataInfoBand(props: {
  readonly data: DashboardResponse;
  readonly control: BandControl;
}): ReactNode {
  const { data } = props;
  const { dashboard } = MESSAGES;
  const warnings = dataWarningsOf(data);
  return (
    <SectionBand
      id="data-info"
      title={dashboard.dataInfo}
      control={props.control}
      summaryExtra={
        <>
          {warnings.dataStale ? (
            <WarningBadge testId="data-info-badge-stale" label={dashboard.dataStaleBadge} />
          ) : null}
          {warnings.evaluationStaleAt === null ? null : (
            <WarningBadge
              testId="data-info-badge-evaluation"
              label={dashboard.evaluationStaleBadge}
            />
          )}
          <span className="band-meta" data-testid="dashboard-meta">
            <DataStatusText data={data} />
            {data.evaluatedAt === null ? null : (
              <>
                <span className="meta-separator" aria-hidden="true">
                  ／
                </span>
                {dashboard.evaluatedAt}: {formatDateTimeMinutesJst(data.evaluatedAt)}
              </>
            )}
          </span>
        </>
      }
    >
      <DataCallouts data={data} warnings={warnings} />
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
  // 全設備を閲覧できない利用者（一般）には、設備の登録ではなく、割り当ての案内を示す
  const canViewAll = usePermission('equipment:view-all');
  const { periodDays, selectedPeriodDays, setPeriodDays } = usePeriodSelection();
  // 帯の開閉の状態（ユーザーが開閉したものだけ。ほかは既定）。読み込み中は、区画が作り直されるため、区画の外（ここ）で持つ。
  // ブラウザには記憶しない（再読み込みで、既定に戻る）
  const [userBandOpen, setUserBandOpen] = useState<Partial<BandOpenState>>({});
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
  const bandOpen: BandOpenState = { ...DEFAULT_BAND_OPEN, ...userBandOpen };
  const bandControl: BandControl = {
    open: bandOpen,
    onOpenChange: (id, open) => {
      // 表示と同じ値の通知（最初の表示で、ブラウザが出す開閉の通知など）は、ユーザーの操作として記録しない
      if (bandOpen[id] !== open) {
        setUserBandOpen((current) => ({ ...current, [id]: open }));
      }
    },
  };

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

/** 古い設備の一覧（開くと、設備名・最終の受信日時・基準〔分〕。ADR-0016 の D-12）。 */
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

/** タイルの見出し（アイコン＋ラベル）。アイコンは、中立の色の飾り（意味は、隣の文字が持つ）。 */
function HarvestTileHead(props: { readonly icon: IconName; readonly label: string }): ReactNode {
  return (
    <div className="harvest-tile-head">
      <span className="harvest-icon">
        <Icon name={props.icon} size={20} />
      </span>
      <span className="harvest-label">{props.label}</span>
    </div>
  );
}

/**
 * 「収穫の情報」の帯の本文。「本日の収穫量」「今月の収穫量」の 2 つのタイル（収穫量は、判定ではないため、状態の色でなく、中立の色）と、
 * 今月の見込み、注記（タイルの下に 1 か所）。各タイルに、アイコンと、ミニ棒グラフ（本日: 直近 7 日の日ごとの収穫数、今月: 今月の日ごとの収穫数。
 * 日ごとの系列〔`daily`〕を持たない以前の応答では、グラフを出さない）。
 */
function HarvestBody(props: { readonly harvest: HarvestInfo }): ReactNode {
  const { dashboard } = MESSAGES;
  const { harvest } = props;
  const notes = harvestNotes(harvest);
  return (
    <>
      <ul className="harvest-tiles">
        <li className="harvest-tile" data-testid="harvest-today">
          <HarvestTileHead icon="harvest" label={dashboard.harvestToday} />
          <div className="harvest-tile-body">
            <div className="harvest-tile-figures">
              <HarvestValue testId="harvest-today-value" count={harvest.todayCount} />
              {harvest.todayCount === null ? (
                <p className="harvest-note-small" data-testid="harvest-today-empty">
                  {dashboard.harvestTodayEmpty}
                </p>
              ) : null}
            </div>
            <HarvestMiniChart
              testId="harvest-today-chart"
              title={dashboard.harvestChartRecentTitle}
              unit={HARVEST_UNIT}
              points={recentPoints(harvest.daily)}
              today={harvest.date}
              labelMode="each"
            />
          </div>
        </li>
        <li className="harvest-tile" data-testid="harvest-month">
          <HarvestTileHead icon="calendar" label={dashboard.harvestMonth} />
          <div className="harvest-tile-body">
            <div className="harvest-tile-figures">
              <HarvestValue testId="harvest-month-value" count={harvest.monthCount} />
              <HarvestForecast harvest={harvest} />
            </div>
            <HarvestMiniChart
              testId="harvest-month-chart"
              title={dashboard.harvestChartMonthTitle}
              unit={HARVEST_UNIT}
              points={monthPoints(harvest.daily, harvest.date)}
              today={harvest.date}
              labelMode="ends"
            />
          </div>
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
      <DataInfoBand data={data} control={bandControl} />

      <SectionBand id="actions" title={MESSAGES.dashboard.actionsTitle} control={bandControl}>
        <RecommendedActions cards={data.viewpoints} selectedPeriodDays={props.selectedPeriodDays} />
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
              evaluation={card.current === null ? null : currentEvaluationOf(card.current)}
            />
          ))}
        </ul>
      </SectionBand>

      <SectionBand
        id="period"
        title={periodSectionTitle(props.selectedPeriodDays)}
        control={bandControl}
      >
        {/* 先頭: 状態ごとの観点の数の内訳（ドーナツ＋表。10 観点の、それぞれの「期間の評価」の状態。見える見出しはない） */}
        <StatusBreakdown counts={data.periodSummary} viewpointNames={breakdownNames} />
        <ul className="viewpoint-cards">
          {cards.map(({ card, path }) => (
            <ViewpointCardView
              key={card.viewpointId}
              scope="period"
              card={card}
              path={path}
              evaluation={periodEvaluationOf(card)}
            />
          ))}
        </ul>
      </SectionBand>
    </>
  );
}
