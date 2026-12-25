/**
 * SC-16 人の介入（UC-26。FR-10.3〜10.6）。復旧・調整・点検などの作業の、集計（回数・経過時間・人時・作業時間・検知から着手までの時間）・
 * 内訳（種別・作業内容・設備別）・推移のグラフと、介入記録の一覧（修正・削除・変更履歴への入口）を示す。
 * **正常・注意・異常の判定はしない**（状態の色・判定の印・基準線は使わない）。
 * - 閲覧は、ログインしている全員（設備の閲覧範囲は、API が適用する）。記録・修正・削除は、`manual-entry:write` を持つ利用者だけ。
 *   変更履歴への入口は、変更履歴を参照できる権限（`audit:read`）があるときだけ
 * - **自動では更新しない**。取得するのは、画面を開いたとき・期間や絞り込みを変えたとき・記録／修正／削除の直後・「更新」を押したとき
 * - 一覧は、開始日時の新しい順（並べ替えの操作はない。API が、この順だけ）。期間は、集計と同じ区間（`interventionPeriodStart`）
 * - 通知で絞り込んだとき（通知の行の、紐づく介入から）は、通知に紐づくすべての介入を示す（期間は指定しない）。集計は、通知では絞り込めない
 * 条件は、URL のクエリに反映する（再読み込みで保持）。
 */

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { PERIOD_DAYS_OPTIONS, DEFAULT_PERIOD_DAYS } from '@smart-farm/shared/constants/status';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import {
  INTERVENTION_KINDS,
  INTERVENTION_WORK_TYPES,
  INTERVENTION_WORK_TYPES_BY_KIND,
  interventionElapsedMinutes,
  type InterventionWorkType,
} from '@smart-farm/shared/schemas/intervention';
import type { InterventionView } from '@smart-farm/shared/schemas/intervention-api';
import { getInterventionSummary, listInterventions } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { FilterPanel, SelectFilter } from '../components/filter-controls.tsx';
import { FormError } from '../components/form-controls.tsx';
import { formatDateTimeJst } from '../components/format.ts';
import { Icon } from '../components/icon.tsx';
import {
  InterventionDeleteDialog,
  InterventionDialog,
} from '../components/intervention-dialog.tsx';
import { formatMinutes } from '../components/intervention-format.ts';
import { interventionPeriodStart } from '../components/intervention-period.ts';
import {
  InterventionBreakdown,
  InterventionMetricList,
  InterventionTrend,
} from '../components/intervention-summary.tsx';
import { equipmentOptionLabel } from '../components/equipment-options.ts';
import { PagedFooter } from '../components/paged-footer.tsx';
import { ResultNotice } from '../components/result-notice.tsx';
import { ListTableFrame } from '../components/sortable-header.tsx';
import { EmptyState, ErrorView, LoadingView } from '../components/state-views.tsx';
import { useCursorPaging } from '../hooks/use-cursor-paging.ts';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { countActiveConditions, useQueryParams } from '../hooks/use-query-params.ts';
import { useReloadFeedback } from '../hooks/use-reload-feedback.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { PAGE_SIZES } from '../config.ts';

const TEXT = MESSAGES.interventions;
const DIALOG_TEXT = MESSAGES.intervention;
/** 条件のクリアで、初期値に戻す条件（URL のクエリ）。 */
const CONDITION_NAMES = [
  'period',
  'equipmentId',
  'kind',
  'workType',
  'hasNotification',
  'notificationId',
];

/** 開いている記録・修正のダイアログ。 */
type DialogState =
  { readonly mode: 'record' } | { readonly mode: 'edit'; readonly intervention: InterventionView };

/** 作業時間の表示（経過時間 − 待ち時間。待ち時間が未入力なら「不明」）。 */
function workTimeText(intervention: InterventionView): string {
  if (intervention.waitMinutes === undefined) {
    return TEXT.unknown;
  }
  return formatMinutes(interventionElapsedMinutes(intervention) - intervention.waitMinutes);
}

export function InterventionsPage(): ReactNode {
  const { api } = useAuth();
  const { equipmentList, equipmentNames } = useAppState();
  const canWrite = usePermission('manual-entry:write');
  const canReadAudit = usePermission('audit:read');
  const showActions = canWrite || canReadAudit;
  const query = useQueryParams();
  const [dialog, setDialog] = useState<DialogState | undefined>(undefined);
  const [deleting, setDeleting] = useState<InterventionView | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | undefined>(undefined);

  // 条件（URL のクエリ）。候補にない値は、初期値として扱う
  const period =
    PERIOD_DAYS_OPTIONS.find((days) => String(days) === query.get('period')) ?? DEFAULT_PERIOD_DAYS;
  const equipmentIdParam = query.get('equipmentId');
  // 設備の一覧は、読み込み前は空（その間は、URL の値のまま。一覧が読み込まれてから、一覧にない設備〔削除・閲覧範囲外〕は外す）
  const equipmentId =
    equipmentList.length === 0 ||
    equipmentList.some((item) => item.equipmentId === equipmentIdParam)
      ? equipmentIdParam
      : '';
  const kind = INTERVENTION_KINDS.find((value) => value === query.get('kind'));
  const workType = INTERVENTION_WORK_TYPES.find((value) => value === query.get('workType'));
  const hasNotification = (['true', 'false'] as const).find(
    (value) => value === query.get('hasNotification'),
  );
  const notificationId = query.get('notificationId');

  const activeCount = countActiveConditions([
    period !== DEFAULT_PERIOD_DAYS,
    equipmentId !== '',
    kind !== undefined,
    workType !== undefined,
    hasNotification !== undefined,
    notificationId !== '',
  ]);
  // 記録・修正・削除の直後は、先頭のページに戻す（削除で最終ページが空になることもあるため）
  const [mutationStamp, setMutationStamp] = useState(0);
  const paging = useCursorPaging(
    [period, equipmentId, kind, workType, hasNotification, notificationId, mutationStamp].join('|'),
  );
  const { cursor } = paging;

  // 絞り込みの条件（集計・一覧に共通。通知は、一覧だけ）
  const filterParams = useMemo(
    () => ({
      ...(equipmentId === '' ? {} : { equipmentId }),
      ...(kind === undefined ? {} : { kind }),
      ...(workType === undefined ? {} : { workType }),
      ...(hasNotification === undefined ? {} : { hasNotification }),
    }),
    [equipmentId, kind, workType, hasNotification],
  );
  const summaryParams = useMemo(() => ({ period, ...filterParams }), [period, filterParams]);
  const fetchSummary = useCallback(
    (signal: AbortSignal) => getInterventionSummary(api, summaryParams, signal),
    [api, summaryParams],
  );
  // 自動の再取得はしない（最初の取得・条件の変更・「更新」・記録／修正／削除の直後だけ）
  const summary = usePolling(fetchSummary, { intervalMs: null });

  // 一覧の期間の開始（集計の最初の区間と同じ）。期間の変更・取得し直し（reloadStamp の変更）のたびに、現在の時刻から求め直す
  const [reloadStamp, setReloadStamp] = useState(0);
  const anchorKey = `${String(period)}|${String(reloadStamp)}`;
  const [anchor, setAnchor] = useState(() => ({ key: anchorKey, now: new Date() }));
  if (anchor.key !== anchorKey) {
    setAnchor({ key: anchorKey, now: new Date() });
  }
  const periodFrom = useMemo(
    () => interventionPeriodStart(anchor.now, period).toISOString(),
    [anchor, period],
  );
  const fetchList = useCallback(
    (signal: AbortSignal) =>
      listInterventions(
        api,
        {
          ...filterParams,
          ...(notificationId === ''
            ? { from: periodFrom, limit: PAGE_SIZES.list, ...omitUndefined({ cursor }) }
            : { notificationId }),
        },
        signal,
      ),
    [api, filterParams, notificationId, periodFrom, cursor],
  );
  const list = usePolling(fetchList, { intervalMs: null });

  /** 集計・一覧を読み直す（記録・修正・削除の直後、「更新」）。 */
  const { reload: reloadListFetch } = list;
  const reloadList = useCallback(() => {
    // 期間の開始を、現在の時刻から求め直し（時が変わっていれば、取得し直しになる）、取得し直す（同じ描画で 1 回の取得にまとまる）
    setReloadStamp((count) => count + 1);
    reloadListFetch();
  }, [reloadListFetch]);
  const reloadFeedback = useReloadFeedback([
    summary,
    {
      reload: reloadList,
      version: list.version,
      error: list.error,
      refreshError: list.refreshError,
    },
  ]);
  function reloadAll(): void {
    setMutationStamp((count) => count + 1);
    summary.reload();
    reloadList();
  }

  const workTypeOptions = (
    kind === undefined ? INTERVENTION_WORK_TYPES : INTERVENTION_WORK_TYPES_BY_KIND[kind]
  ) satisfies readonly InterventionWorkType[];

  let listBody: ReactNode;
  if (list.error !== undefined) {
    listBody = <ErrorView error={list.error} onRetry={list.reload} />;
  } else if (list.data === undefined) {
    listBody = <LoadingView />;
  } else if (list.data.items.length === 0) {
    listBody =
      activeCount > 0 ? (
        <EmptyState testId="interventions-empty">
          <p>{TEXT.emptyFiltered}</p>
        </EmptyState>
      ) : (
        <EmptyState testId="interventions-empty">
          <p>{TEXT.emptyNone(MESSAGES.dashboard.periodDays[period])}</p>
          {canWrite ? <p>{TEXT.emptyRecordHint}</p> : null}
          <Link to={PATHS.notifications}>{TEXT.emptyToNotifications}</Link>
        </EmptyState>
      );
  } else {
    listBody = (
      <>
        <ListTableFrame>
          <table className="data-table card-table intervention-table">
            <thead>
              <tr>
                <th scope="col">{TEXT.startedAt}</th>
                <th scope="col">{TEXT.equipmentColumn}</th>
                <th scope="col">{TEXT.kindColumn}</th>
                <th scope="col">{TEXT.workTypeColumn}</th>
                <th scope="col">{TEXT.workerCount}</th>
                <th scope="col">{TEXT.elapsedColumn}</th>
                <th scope="col">{TEXT.waitMinutes}</th>
                <th scope="col">{TEXT.workTimeColumn}</th>
                <th scope="col">{TEXT.notification}</th>
                <th scope="col">{TEXT.note}</th>
                {showActions ? <th scope="col">{TEXT.actions}</th> : null}
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((item) => (
                <tr key={item.interventionId} data-testid="intervention-row">
                  <td data-label={TEXT.startedAt}>
                    <time dateTime={item.startedAt}>{formatDateTimeJst(item.startedAt)}</time>
                  </td>
                  <td data-label={TEXT.equipmentColumn}>
                    {equipmentNames.get(item.equipmentId) ?? item.equipmentId}
                  </td>
                  <td data-label={TEXT.kindColumn}>{DIALOG_TEXT.kindLabels[item.kind]}</td>
                  <td data-label={TEXT.workTypeColumn}>
                    {DIALOG_TEXT.workTypeLabels[item.workType]}
                  </td>
                  <td data-label={TEXT.workerCount}>{TEXT.workerCountValue(item.workerCount)}</td>
                  <td data-label={TEXT.elapsedColumn}>
                    {formatMinutes(interventionElapsedMinutes(item))}
                  </td>
                  <td data-label={TEXT.waitMinutes}>
                    {item.waitMinutes === undefined
                      ? TEXT.unknown
                      : formatMinutes(item.waitMinutes)}
                  </td>
                  <td data-label={TEXT.workTimeColumn}>{workTimeText(item)}</td>
                  <td data-label={TEXT.notification}>
                    {item.notificationId === undefined ? (
                      TEXT.noNotification
                    ) : (
                      <Link to={PATHS.notifications}>{TEXT.notificationLink}</Link>
                    )}
                  </td>
                  <td data-label={TEXT.note}>
                    {item.note === undefined ? (
                      MESSAGES.common.missingValue
                    ) : (
                      <div className="entry-note">{item.note}</div>
                    )}
                  </td>
                  {showActions ? (
                    <td data-label={TEXT.actions}>
                      <div className="row-actions">
                        {canWrite ? (
                          <>
                            <button
                              type="button"
                              className="button-secondary"
                              onClick={() => {
                                setNotice(undefined);
                                setFailure(undefined);
                                setDialog({ mode: 'edit', intervention: item });
                              }}
                            >
                              {DIALOG_TEXT.edit}
                            </button>
                            <button
                              type="button"
                              className="button-danger-outline"
                              onClick={() => {
                                setNotice(undefined);
                                setFailure(undefined);
                                setDeleting(item);
                              }}
                            >
                              {DIALOG_TEXT.delete}
                            </button>
                          </>
                        ) : null}
                        {canReadAudit ? (
                          <Link to={PATHS.historyOf('intervention', item.interventionId)}>
                            {TEXT.history}
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </ListTableFrame>
        {notificationId === '' ? (
          <PagedFooter
            paging={paging}
            nextCursor={list.data.nextCursor}
            pageSize={PAGE_SIZES.list}
            itemCount={list.data.items.length}
          />
        ) : null}
      </>
    );
  }

  return (
    <div className="interventions-page">
      <div className="page-head">
        <h1>{TEXT.title}</h1>
        <div className="page-head-actions">
          {canWrite ? (
            <button
              type="button"
              data-testid="intervention-page-record"
              onClick={() => {
                setNotice(undefined);
                setFailure(undefined);
                setDialog({ mode: 'record' });
              }}
            >
              {DIALOG_TEXT.record}
            </button>
          ) : null}
          <button
            type="button"
            className="refresh-button"
            data-testid="interventions-refresh"
            aria-disabled={reloadFeedback.reloading}
            aria-busy={reloadFeedback.reloading}
            onClick={reloadFeedback.onReload}
          >
            <Icon name="refresh" size={16} />
            {reloadFeedback.reloading ? TEXT.refreshing : TEXT.refresh}
          </button>
        </div>
      </div>
      <p className="muted">{TEXT.lead}</p>
      <p className="muted" data-testid="interventions-manual-refresh-note">
        {TEXT.manualRefreshNote}
      </p>
      {reloadFeedback.notice === undefined ? null : (
        <ResultNotice
          message={reloadFeedback.notice.text}
          ok={reloadFeedback.notice.ok}
          testId="interventions-reload-notice"
        />
      )}

      <section className="panel" aria-label={MESSAGES.form.search}>
        <FilterPanel
          activeCount={activeCount}
          onClear={() => {
            query.clear(CONDITION_NAMES);
          }}
        >
          <SelectFilter
            label={TEXT.period}
            value={String(period)}
            options={PERIOD_DAYS_OPTIONS.map((days) => ({
              value: String(days),
              label: MESSAGES.dashboard.periodDays[days],
            }))}
            onChange={(value) => {
              query.set({ period: value === String(DEFAULT_PERIOD_DAYS) ? undefined : value });
            }}
          />
          <SelectFilter
            label={TEXT.equipment}
            value={equipmentId}
            withAll
            options={equipmentList.map((item) => ({
              value: item.equipmentId,
              label: equipmentOptionLabel(item),
            }))}
            onChange={(value) => {
              query.set({ equipmentId: value });
            }}
          />
          <SelectFilter
            label={TEXT.kind}
            value={kind ?? ''}
            withAll
            options={INTERVENTION_KINDS.map((value) => ({
              value,
              label: DIALOG_TEXT.kindLabels[value],
            }))}
            onChange={(value) => {
              // 作業内容は、種別に合うものだけ。合わなくなったら、外す
              const nextKind = INTERVENTION_KINDS.find((item) => item === value);
              const keepWorkType =
                workType !== undefined &&
                (nextKind === undefined ||
                  (
                    INTERVENTION_WORK_TYPES_BY_KIND[nextKind] as readonly InterventionWorkType[]
                  ).includes(workType));
              query.set({ kind: value, ...(keepWorkType ? {} : { workType: undefined }) });
            }}
          />
          <SelectFilter
            label={TEXT.workType}
            value={workType ?? ''}
            withAll
            options={workTypeOptions.map((value) => ({
              value,
              label: DIALOG_TEXT.workTypeLabels[value],
            }))}
            onChange={(value) => {
              query.set({ workType: value });
            }}
          />
          <SelectFilter
            label={TEXT.hasNotification}
            value={hasNotification ?? ''}
            withAll
            options={[
              { value: 'true', label: TEXT.hasNotificationOptions.true },
              { value: 'false', label: TEXT.hasNotificationOptions.false },
            ]}
            onChange={(value) => {
              query.set({ hasNotification: value });
            }}
          />
        </FilterPanel>
        {notificationId === '' ? null : (
          <>
            <div className="filter-chips">
              <span className="filter-chip" data-testid="intervention-notification-chip">
                <span>
                  {TEXT.notificationChip}: {TEXT.notificationChipText}
                </span>
                <button
                  type="button"
                  className="button-secondary"
                  aria-label={TEXT.clearNotificationLabel}
                  onClick={() => {
                    query.set({ notificationId: undefined });
                  }}
                >
                  {TEXT.clearNotification}
                </button>
              </span>
            </div>
            <p className="muted" data-testid="intervention-notification-note">
              {TEXT.notificationFilterNote}
            </p>
          </>
        )}
      </section>

      <ResultNotice message={notice} testId="interventions-notice" />
      <FormError message={failure} />

      <section className="panel" aria-labelledby="interventions-summary-title">
        <h2 id="interventions-summary-title">{TEXT.summaryTitle}</h2>
        <p className="muted">{TEXT.summaryHint(MESSAGES.dashboard.periodDays[period])}</p>
        {summary.error !== undefined ? (
          <ErrorView error={summary.error} onRetry={summary.reload} />
        ) : summary.data === undefined ? (
          <LoadingView />
        ) : (
          <InterventionMetricList total={summary.data.total} />
        )}
      </section>

      {summary.data === undefined ? null : (
        <>
          <section className="panel" aria-labelledby="interventions-breakdown-title">
            <h2 id="interventions-breakdown-title">{TEXT.breakdownTitle}</h2>
            <InterventionBreakdown summary={summary.data} equipmentNames={equipmentNames} />
          </section>
          <section className="panel" aria-labelledby="interventions-trend-title">
            <h2 id="interventions-trend-title">{TEXT.trendTitle}</h2>
            <InterventionTrend summary={summary.data} />
          </section>
        </>
      )}

      <section className="panel" aria-labelledby="interventions-list-title">
        <h2 id="interventions-list-title">{TEXT.listTitle}</h2>
        <p className="muted">{TEXT.listNote}</p>
        {listBody}
      </section>

      {dialog === undefined ? null : (
        <InterventionDialog
          intervention={dialog.mode === 'edit' ? dialog.intervention : undefined}
          initialEquipmentId={equipmentId === '' ? undefined : equipmentId}
          onSaved={(_saved, mode) => {
            setDialog(undefined);
            setNotice(mode === 'created' ? DIALOG_TEXT.recorded : DIALOG_TEXT.updated);
            reloadAll();
          }}
          onClose={() => {
            setDialog(undefined);
          }}
        />
      )}
      {deleting === undefined ? null : (
        <InterventionDeleteDialog
          intervention={deleting}
          onDeleted={() => {
            setDeleting(undefined);
            setNotice(DIALOG_TEXT.deleted);
            reloadAll();
          }}
          onFailed={(message, status) => {
            setDeleting(undefined);
            setFailure(message);
            if (status === 404) {
              // すでに削除された（他の人が削除した・閲覧範囲の外）。一覧を読み直す
              reloadAll();
            }
          }}
          onCancel={() => {
            setDeleting(undefined);
          }}
        />
      )}
    </div>
  );
}
