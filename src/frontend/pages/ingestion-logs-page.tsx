/**
 * SC-11-2 取り込みのログ（UC-15、UC-16。FR-1.4〜1.8）。取り込みの実行のログ（設備・結果・期間で絞り込み。条件は URL に反映）。
 * 取り込みの参照権限（ingestion:read）がない利用者（一般）には、閲覧できるハウスの、取り込みの記録だけを示す
 * （設定・接続先・失敗の理由・全体の件数は、取得も表示もしない。ADR-0013）。
 */

import { useCallback, type ReactNode } from 'react';
import {
  type IngestionLogResponse,
  type IngestionLogListResponse,
} from '@smart-farm/shared/schemas/ingestion';
import { checkDateRange } from '@smart-farm/shared/date-range';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { listIngestionLogs, getIngestionSettings } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { FilterPanel, InputFilter, SelectFilter } from '../components/filter-controls.tsx';
import { Pager } from '../components/form-controls.tsx';
import { ReloadButton } from '../components/reload-button.tsx';
import { ResultNotice } from '../components/result-notice.tsx';
import { formatDateTimeJst } from '../components/format.ts';
import { isoToJstDateTimeInput, jstDateToIso } from '../components/jst.ts';
import { ListTableFrame } from '../components/sortable-header.tsx';
import { ErrorView, LoadingView, PeriodOrderNotice } from '../components/state-views.tsx';
import { useCursorPaging, type CursorPaging } from '../hooks/use-cursor-paging.ts';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useReloadFeedback } from '../hooks/use-reload-feedback.ts';
import { countActiveConditions, useQueryParams } from '../hooks/use-query-params.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { Link } from '../router/router.tsx';

import { sourceName } from '../lib/ingestion-source-name.ts';
import { FacilityIngestionLogsView } from './facility-ingestion-view.tsx';

const TEXT = MESSAGES.ingestion;
/** 一覧の 1 ページの件数（共通の一覧のルール。ADR-0016 の D-48）。 */
const LOG_PAGE_SIZE = 20;
/** ログの条件のクリアで、初期値に戻す条件（URL のクエリ。ほかのクエリは残す）。 */
const LOG_CONDITION_NAMES = ['equipment', 'result', 'from', 'to'];

/** ログの設備の表示用の情報（名前・ファイルのパス）。 */
interface LogEquipment {
  readonly name: string;
  readonly sourceFilePath: string | undefined;
}

/**
 * ログの設備の列。設備に結びつかないログは「—」。失敗の行には、設備名の下に、その設備のファイルのパスを示す
 * （管理者の画面だけ。接続先のホスト名・認証情報は示さない。ログにはパスの記録がないため、設備の現在の設定を示す）。
 * 設備の一覧にない設備は「（削除済みの設備）」（識別子・パスは示さない）。一覧を取得するまでは、識別子のまま。
 */
function EquipmentCell(props: {
  readonly log: IngestionLogResponse;
  readonly equipment: ReadonlyMap<string, LogEquipment> | undefined;
}): ReactNode {
  const { log, equipment } = props;
  if (log.equipmentId === undefined) {
    return MESSAGES.common.missingValue;
  }
  if (equipment === undefined) {
    return log.equipmentId;
  }
  const found = equipment.get(log.equipmentId);
  if (found === undefined) {
    return TEXT.logEquipmentDeleted;
  }
  if (log.result !== 'FAILURE') {
    return found.name;
  }
  return (
    <div className="cell-stack">
      <span>{found.name}</span>
      <span className="muted log-file-path" data-testid="ingestion-log-path">
        {found.sourceFilePath === undefined
          ? TEXT.logFilePathNone
          : TEXT.logFilePath(found.sourceFilePath)}
      </span>
    </div>
  );
}

function LogTable(props: {
  readonly data: IngestionLogListResponse;
  readonly paging: CursorPaging;
  /**
   * 設備の識別子 → 名前・ファイルのパス（設備の状況の応答から。現在の設定）。応答を取得するまでは、undefined。
   * 一覧にない設備は、削除済みの設備として示す。
   */
  readonly equipment: ReadonlyMap<string, LogEquipment> | undefined;
}): ReactNode {
  const { data, paging, equipment } = props;
  if (data.items.length === 0) {
    return (
      <p className="state-view" data-testid="ingestion-logs-empty">
        {TEXT.logEmpty}
      </p>
    );
  }
  return (
    <>
      <ListTableFrame>
        <table className="data-table log-table">
          <thead>
            <tr>
              <th scope="col">{TEXT.logStarted}</th>
              <th scope="col">{TEXT.logSource}</th>
              <th scope="col">{TEXT.logEquipment}</th>
              <th scope="col">{TEXT.logResult}</th>
              <th scope="col" className="numeric">
                {TEXT.logFiles}
              </th>
              <th scope="col" className="numeric">
                {TEXT.logRecords}
              </th>
              <th scope="col" className="numeric">
                {TEXT.logRejected}
              </th>
              <th scope="col" className="numeric">
                {TEXT.logDeleted}
              </th>
              <th scope="col">{TEXT.logError}</th>
              <th scope="col">{TEXT.logData}</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((log) => (
              <tr key={log.logId} data-testid="ingestion-log-row" data-result={log.result}>
                <td data-label={TEXT.logStarted}>
                  <time dateTime={log.startedAt}>{formatDateTimeJst(log.startedAt)}</time>
                </td>
                <td data-label={TEXT.logSource}>{sourceName(log.sourceId)}</td>
                <td data-label={TEXT.logEquipment}>
                  <EquipmentCell log={log} equipment={equipment} />
                </td>
                <td data-label={TEXT.logResult}>
                  <span className={`log-result log-result-${log.result.toLowerCase()}`}>
                    {TEXT.runResultLabels[log.result]}
                  </span>
                </td>
                <td className="numeric" data-label={TEXT.logFiles}>
                  {log.filesProcessed}
                </td>
                <td className="numeric" data-label={TEXT.logRecords}>
                  {log.recordCount}
                </td>
                <td className="numeric" data-label={TEXT.logRejected}>
                  {log.rejectedCount}
                </td>
                <td className="numeric" data-label={TEXT.logDeleted}>
                  {log.deletedEquipmentCount ?? MESSAGES.common.missingValue}
                </td>
                <td data-label={TEXT.logError}>
                  {log.errorMessage ?? MESSAGES.common.missingValue}
                </td>
                <td data-label={TEXT.logData}>
                  {log.recordCount === 0 ? (
                    MESSAGES.common.missingValue
                  ) : (
                    <Link to={loggedDataPath(log)}>{TEXT.logDataLink}</Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListTableFrame>
      <Pager
        pageNumber={paging.pageNumber}
        hasPrevious={paging.hasPrevious}
        hasNext={data.nextCursor !== null}
        onPrevious={paging.goPrevious}
        onNext={() => {
          if (data.nextCursor !== null) {
            paging.goNext(data.nextCursor);
          }
        }}
        pageSize={LOG_PAGE_SIZE}
        itemCount={data.items.length}
      />
    </>
  );
}

/**
 * 取り込みのログから、取得したデータ（計測データの一覧）へのリンク。設備（あれば）・自動取り込み・
 * 実行の期間（日本時間の日付）で絞る。一覧は日付単位の絞り込みのため、同じ日の、ほかの取り込みのデータも含む。
 */
function loggedDataPath(log: IngestionLogResponse): string {
  const jstDate = (iso: string): string => isoToJstDateTimeInput(iso).slice(0, 10);
  const params = new URLSearchParams({ source: 'AUTO_IMPORT' });
  if (log.equipmentId !== undefined) {
    params.set('equipmentId', log.equipmentId);
  }
  params.set('from', jstDate(log.startedAt));
  params.set('to', jstDate(log.finishedAt));
  return `${PATHS.observations}?${params.toString()}`;
}

export function IngestionLogsPage(): ReactNode {
  return usePermission('ingestion:read') ? <IngestionLogsContent /> : <FacilityIngestionLogsView />;
}

function IngestionLogsContent(): ReactNode {
  const { api } = useAuth();
  const query = useQueryParams();
  // ログの絞り込み（設備・結果・期間〔日本時間の日付〕。条件は URL に反映する）
  const logEquipment = query.get('equipment');
  const logResultFilter = query.get('result');
  const logFrom = query.get('from');
  const logTo = query.get('to');

  // 設備の選択肢・名前・ファイルのパスは、取り込み元ごとの設備（設定・状況の応答）から作る
  const fetchSettings = useCallback(() => getIngestionSettings(api), [api]);
  const settings = usePolling(fetchSettings);

  const logPaging = useCursorPaging(
    ['log', logEquipment, logResultFilter, logFrom, logTo].join('|'),
  );
  const { cursor: logCursor } = logPaging;
  const logFromIso = jstDateToIso(logFrom, 'start');
  const logToIso = jstDateToIso(logTo, 'end');
  const logActiveCount = countActiveConditions([
    logEquipment !== '',
    logResultFilter !== '',
    logFrom !== '',
    logTo !== '',
  ]);
  // 開始日が終了日より後のときは、案内を示し、API を呼ばない
  const logPeriodReversed =
    checkDateRange({ from: logFromIso ?? undefined, to: logToIso ?? undefined }) !== null;
  const fetchLogs = useCallback(
    () =>
      logPeriodReversed
        ? Promise.resolve({ items: [], nextCursor: null })
        : listIngestionLogs(api, {
            ...(logEquipment === '' ? {} : { equipmentId: logEquipment }),
            ...(logResultFilter === 'SUCCESS' || logResultFilter === 'FAILURE'
              ? { result: logResultFilter }
              : {}),
            ...(logFromIso === null ? {} : { from: logFromIso }),
            ...(logToIso === null ? {} : { to: logToIso }),
            limit: LOG_PAGE_SIZE,
            ...omitUndefined({ cursor: logCursor }),
          }),
    [api, logPeriodReversed, logEquipment, logResultFilter, logFromIso, logToIso, logCursor],
  );
  const logs = usePolling(fetchLogs);

  const reload = useReloadFeedback([settings, logs]);

  const equipmentInfo =
    settings.data === undefined
      ? undefined
      : new Map<string, LogEquipment>(
          settings.data.sources.flatMap((source) =>
            source.equipment.map(
              (item) =>
                [
                  item.equipmentId,
                  { name: item.name, sourceFilePath: item.sourceFilePath },
                ] as const,
            ),
          ),
        );
  const equipmentOptions = [...(equipmentInfo ?? [])].map(([value, item]) => ({
    value,
    label: item.name,
  }));

  return (
    <div className="ingestion-page">
      <div className="page-head">
        <h1>{TEXT.logsTitle}</h1>
        <p className="page-meta">
          <ReloadButton
            reloading={reload.reloading}
            onClick={reload.onReload}
            testId="ingestion-logs-reload"
          />
        </p>
      </div>
      <ResultNotice
        message={reload.notice?.text}
        ok={reload.notice?.ok}
        testId="ingestion-logs-reload-result"
      />
      <p className="muted">{TEXT.logsLead}</p>

      <div data-testid="ingestion-logs">
        <section className="panel" aria-label={MESSAGES.form.search}>
          <FilterPanel
            activeCount={logActiveCount}
            onClear={() => {
              query.clear(LOG_CONDITION_NAMES);
            }}
          >
            <SelectFilter
              label={TEXT.logEquipment}
              value={logEquipment}
              withAll
              options={equipmentOptions}
              onChange={(value) => {
                query.set({ equipment: value });
              }}
            />
            <SelectFilter
              label={TEXT.logResult}
              value={logResultFilter}
              withAll
              options={[
                { value: 'SUCCESS', label: TEXT.logResultFilterLabels.SUCCESS },
                { value: 'FAILURE', label: TEXT.logResultFilterLabels.FAILURE },
              ]}
              onChange={(value) => {
                query.set({ result: value });
              }}
            />
            <InputFilter
              label={MESSAGES.form.from}
              type="date"
              value={logFrom}
              onChange={(value) => {
                query.set({ from: value });
              }}
            />
            <InputFilter
              label={MESSAGES.form.to}
              type="date"
              value={logTo}
              onChange={(value) => {
                query.set({ to: value });
              }}
            />
          </FilterPanel>
        </section>
        <section className="panel" aria-label={TEXT.logsTitle}>
          {logPeriodReversed ? (
            <PeriodOrderNotice />
          ) : logs.error !== undefined ? (
            <ErrorView error={logs.error} onRetry={logs.reload} />
          ) : logs.data === undefined ? (
            <LoadingView />
          ) : (
            <LogTable data={logs.data} paging={logPaging} equipment={equipmentInfo} />
          )}
        </section>
      </div>
    </div>
  );
}
