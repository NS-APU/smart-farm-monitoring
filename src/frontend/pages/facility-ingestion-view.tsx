/**
 * SC-11-2・SC-11-3 取り込みのログ・農業情報基盤連携（一般ユーザー向け。ADR-0013。FR-9.8）。取り込みの参照権限（ingestion:read）がない利用者に、
 * 閲覧できるハウスの、取り込み・農業情報基盤への連携の記録（日時・ハウス・結果・件数）だけを、それぞれの画面で示す。
 * 取り込みの設定・接続先・認証情報・失敗の理由・全体の件数・連携キューの件数は、取得も表示もしない（管理者の画面で確認する）。
 */

import { useCallback, type ReactNode } from 'react';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import type {
  FacilityFederationLogListResponse,
  FacilityIngestionLogListResponse,
} from '@smart-farm/shared/schemas/ingestion';
import {
  listFacilityFederationLogs,
  listFacilityIngestionLogs,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { Pager } from '../components/form-controls.tsx';
import { ReloadButton } from '../components/reload-button.tsx';
import { ResultNotice } from '../components/result-notice.tsx';
import { formatDateTimeJst } from '../components/format.ts';
import { ListTableFrame } from '../components/sortable-header.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { useCursorPaging, type CursorPaging } from '../hooks/use-cursor-paging.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useReloadFeedback } from '../hooks/use-reload-feedback.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { sourceName } from '../lib/ingestion-source-name.ts';

const TEXT = MESSAGES.ingestion;
const VIEW = TEXT.facilityView;
const LOG_PAGE_SIZE = 10;

function ResultLabel(props: { readonly result: string; readonly label: string }): ReactNode {
  return (
    <span className={`log-result log-result-${props.result.toLowerCase()}`}>{props.label}</span>
  );
}

function PagerOf(props: {
  readonly paging: CursorPaging;
  readonly nextCursor: string | null;
  /** このページの件数（表示範囲「21〜30 件目」に使う）。 */
  readonly itemCount: number;
}): ReactNode {
  const { paging, nextCursor } = props;
  return (
    <Pager
      pageNumber={paging.pageNumber}
      hasPrevious={paging.hasPrevious}
      hasNext={nextCursor !== null}
      onPrevious={paging.goPrevious}
      onNext={() => {
        if (nextCursor !== null) {
          paging.goNext(nextCursor);
        }
      }}
      pageSize={LOG_PAGE_SIZE}
      itemCount={props.itemCount}
    />
  );
}

function IngestionTable(props: {
  readonly data: FacilityIngestionLogListResponse;
  readonly paging: CursorPaging;
  readonly facilityName: (facilityId: string) => string;
}): ReactNode {
  const { data, paging, facilityName } = props;
  if (data.items.length === 0) {
    return (
      <p className="state-view" data-testid="facility-ingestion-empty">
        {VIEW.ingestionEmpty}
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
              <th scope="col">{VIEW.facility}</th>
              <th scope="col">{TEXT.logSource}</th>
              <th scope="col">{TEXT.logResult}</th>
              <th scope="col" className="numeric">
                {TEXT.logRecords}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((entry) => (
              <tr
                key={`${entry.logId}|${entry.facilityId}`}
                data-testid="facility-ingestion-row"
                data-result={entry.result}
              >
                <td data-label={TEXT.logStarted}>
                  <time dateTime={entry.occurredAt}>{formatDateTimeJst(entry.occurredAt)}</time>
                </td>
                <td data-label={VIEW.facility}>{facilityName(entry.facilityId)}</td>
                <td data-label={TEXT.logSource}>{sourceName(entry.sourceId)}</td>
                <td data-label={TEXT.logResult}>
                  <ResultLabel result={entry.result} label={VIEW.resultLabels[entry.result]} />
                </td>
                <td className="numeric" data-label={TEXT.logRecords}>
                  {entry.recordCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListTableFrame>
      <PagerOf paging={paging} nextCursor={data.nextCursor} itemCount={data.items.length} />
    </>
  );
}

function FederationTable(props: {
  readonly data: FacilityFederationLogListResponse;
  readonly paging: CursorPaging;
  readonly facilityName: (facilityId: string) => string;
}): ReactNode {
  const { data, paging, facilityName } = props;
  if (data.items.length === 0) {
    return (
      <p className="state-view" data-testid="facility-federation-empty">
        {VIEW.federationEmpty}
      </p>
    );
  }
  return (
    <>
      <ListTableFrame>
        <table className="data-table log-table">
          <thead>
            <tr>
              <th scope="col">{TEXT.federationOccurred}</th>
              <th scope="col">{VIEW.facility}</th>
              <th scope="col">{TEXT.federationResult}</th>
              <th scope="col" className="numeric">
                {TEXT.federationCount}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((entry) => (
              <tr
                key={`${entry.logId}|${entry.facilityId}`}
                data-testid="facility-federation-row"
                data-result={entry.result}
              >
                <td data-label={TEXT.federationOccurred}>
                  <time dateTime={entry.occurredAt}>{formatDateTimeJst(entry.occurredAt)}</time>
                </td>
                <td data-label={VIEW.facility}>{facilityName(entry.facilityId)}</td>
                <td data-label={TEXT.federationResult}>
                  <ResultLabel
                    result={entry.result}
                    label={TEXT.federationResultLabels[entry.result]}
                  />
                </td>
                <td className="numeric" data-label={TEXT.federationCount}>
                  {entry.itemCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListTableFrame>
      <PagerOf paging={paging} nextCursor={data.nextCursor} itemCount={data.items.length} />
    </>
  );
}

/** 取り込みのログ（一般ユーザー向け）。閲覧できるハウスの、取り込みの記録。 */
export function FacilityIngestionLogsView(): ReactNode {
  const { api } = useAuth();
  const { equipmentNames } = useAppState();
  const facilityName = useCallback(
    (facilityId: string) => equipmentNames.get(facilityId) ?? facilityId,
    [equipmentNames],
  );

  const ingestionPaging = useCursorPaging('facility-ingestion');
  const { cursor: ingestionCursor } = ingestionPaging;
  const fetchIngestion = useCallback(
    () =>
      listFacilityIngestionLogs(api, {
        limit: LOG_PAGE_SIZE,
        ...omitUndefined({ cursor: ingestionCursor }),
      }),
    [api, ingestionCursor],
  );
  const ingestion = usePolling(fetchIngestion);
  const reload = useReloadFeedback([ingestion]);

  return (
    <div className="ingestion-page">
      <div className="page-head">
        <h1>{TEXT.logsTitle}</h1>
        <p className="page-meta">
          <ReloadButton
            reloading={reload.reloading}
            onClick={reload.onReload}
            testId="facility-ingestion-reload"
          />
        </p>
      </div>
      <ResultNotice
        message={reload.notice?.text}
        ok={reload.notice?.ok}
        testId="facility-ingestion-reload-result"
      />
      <p className="muted">{VIEW.logsLead}</p>

      <section className="panel" aria-label={TEXT.logsTitle} data-testid="facility-ingestion">
        {ingestion.error !== undefined ? (
          <ErrorView error={ingestion.error} onRetry={ingestion.reload} />
        ) : ingestion.data === undefined ? (
          <LoadingView />
        ) : (
          <IngestionTable
            data={ingestion.data}
            paging={ingestionPaging}
            facilityName={facilityName}
          />
        )}
      </section>
    </div>
  );
}

/** 農業情報基盤連携（一般ユーザー向け）。閲覧できるハウスの、連携の記録。 */
export function FacilityFederationView(): ReactNode {
  const { api } = useAuth();
  const { equipmentNames } = useAppState();
  const facilityName = useCallback(
    (facilityId: string) => equipmentNames.get(facilityId) ?? facilityId,
    [equipmentNames],
  );

  const federationPaging = useCursorPaging('facility-federation');
  const { cursor: federationCursor } = federationPaging;
  const fetchFederation = useCallback(
    () =>
      listFacilityFederationLogs(api, {
        limit: LOG_PAGE_SIZE,
        ...omitUndefined({ cursor: federationCursor }),
      }),
    [api, federationCursor],
  );
  const federation = usePolling(fetchFederation);
  const reload = useReloadFeedback([federation]);

  return (
    <div className="ingestion-page">
      <div className="page-head">
        <h1>{TEXT.federationTitle}</h1>
        <p className="page-meta">
          <ReloadButton
            reloading={reload.reloading}
            onClick={reload.onReload}
            testId="facility-federation-reload"
          />
        </p>
      </div>
      <ResultNotice
        message={reload.notice?.text}
        ok={reload.notice?.ok}
        testId="facility-federation-reload-result"
      />
      <p className="muted">{VIEW.federationLead}</p>

      <section
        className="panel"
        aria-label={TEXT.federationTitle}
        data-testid="facility-federation"
      >
        {federation.error !== undefined ? (
          <ErrorView error={federation.error} onRetry={federation.reload} />
        ) : federation.data === undefined ? (
          <LoadingView />
        ) : (
          <FederationTable
            data={federation.data}
            paging={federationPaging}
            facilityName={facilityName}
          />
        )}
      </section>
    </div>
  );
}
