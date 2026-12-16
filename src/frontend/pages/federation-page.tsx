/**
 * SC-11-3 農業情報基盤連携（UC-11。FR-8.3）。農業情報基盤への連携の設定（連携先。ボタンから開くダイアログ）と、連携の状況（送信済み・失敗・保留・期限切れの件数と、連携のログ）。
 * 取り込みの参照権限（ingestion:read）がない利用者（一般）には、閲覧できるハウスの、連携の記録だけを示す（ADR-0013）。
 */

import { useCallback, useState, type ReactNode } from 'react';
import { type FederationLogListResponse } from '@smart-farm/shared/schemas/ingestion';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { listFederationLogs } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import {
  FederationSettingsDialog,
  type OperationResult,
} from '../components/federation-settings-panel.tsx';
import { Pager } from '../components/form-controls.tsx';
import { ReloadButton } from '../components/reload-button.tsx';
import { formatDateTimeJst } from '../components/format.ts';
import { HelpHint } from '../components/help-hint.tsx';
import { ResultNotice } from '../components/result-notice.tsx';
import { ListTableFrame } from '../components/sortable-header.tsx';
import { ErrorView, LoadingView } from '../components/state-views.tsx';
import { useCursorPaging, type CursorPaging } from '../hooks/use-cursor-paging.ts';
import { usePermission } from '../hooks/use-permission.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { useReloadFeedback } from '../hooks/use-reload-feedback.ts';
import { MESSAGES } from '../i18n/messages.ts';

import { FacilityFederationView } from './facility-ingestion-view.tsx';

const TEXT = MESSAGES.ingestion;
/** 一覧の 1 ページの件数（共通の一覧のルール。ADR-0016 の D-48）。 */
const LOG_PAGE_SIZE = 20;

function FederationTable(props: {
  readonly data: FederationLogListResponse;
  readonly paging: CursorPaging;
}): ReactNode {
  const { data, paging } = props;
  return (
    <>
      <ul className="queue-counts" aria-label={TEXT.queue} data-testid="federation-queue">
        {(['PENDING', 'SENT', 'FAILED', 'HELD', 'EXPIRED'] as const).map((status) => (
          <li key={status} data-testid={`queue-${status}`}>
            <span>{TEXT.queueLabels[status]}</span>
            <HelpHint name={TEXT.queueLabels[status]} help={TEXT.queueHelp[status]} />
            <strong>{data.queue[status]}</strong>
          </li>
        ))}
      </ul>
      {data.items.length === 0 ? (
        <p className="state-view" data-testid="federation-logs-empty">
          {TEXT.federationEmpty}
        </p>
      ) : (
        <>
          <ListTableFrame>
            <table className="data-table log-table">
              <thead>
                <tr>
                  <th scope="col">{TEXT.federationOccurred}</th>
                  <th scope="col">{TEXT.federationResult}</th>
                  <th scope="col" className="numeric">
                    {TEXT.federationCount}
                  </th>
                  <th scope="col">{TEXT.federationMessage}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((log) => (
                  <tr key={log.logId} data-testid="federation-log-row" data-result={log.result}>
                    <td data-label={TEXT.federationOccurred}>
                      <time dateTime={log.occurredAt}>{formatDateTimeJst(log.occurredAt)}</time>
                    </td>
                    <td data-label={TEXT.federationResult}>
                      <span className={`log-result log-result-${log.result.toLowerCase()}`}>
                        {TEXT.federationResultLabels[log.result]}
                      </span>
                    </td>
                    <td className="numeric" data-label={TEXT.federationCount}>
                      {log.itemCount}
                    </td>
                    <td data-label={TEXT.federationMessage}>
                      {log.message ?? MESSAGES.common.missingValue}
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
      )}
    </>
  );
}

export function FederationPage(): ReactNode {
  return usePermission('ingestion:read') ? <FederationContent /> : <FacilityFederationView />;
}

function FederationContent(): ReactNode {
  const { api } = useAuth();
  const federationPaging = useCursorPaging('federation');
  const { cursor: federationCursor } = federationPaging;
  const fetchFederation = useCallback(
    () =>
      listFederationLogs(api, {
        limit: LOG_PAGE_SIZE,
        ...omitUndefined({ cursor: federationCursor }),
      }),
    [api, federationCursor],
  );
  const federation = usePolling(fetchFederation);
  const reload = useReloadFeedback([federation]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 連携先の設定の保存の結果（ダイアログを閉じたあと、ページに示す）
  const [saved, setSaved] = useState<OperationResult | undefined>(undefined);

  return (
    <div className="ingestion-page">
      <div className="page-head">
        <h1>{TEXT.federationTitle}</h1>
        <p className="page-meta page-meta-actions">
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setSaved(undefined);
              setSettingsOpen(true);
            }}
          >
            {TEXT.federationSettings.open}
          </button>
          <ReloadButton
            reloading={reload.reloading}
            onClick={reload.onReload}
            testId="federation-reload"
          />
        </p>
      </div>
      <ResultNotice
        message={reload.notice?.text}
        ok={reload.notice?.ok}
        testId="federation-reload-result"
      />
      <ResultNotice message={saved?.text} testId="federation-settings-result" />
      <section className="panel" aria-label={TEXT.federationTitle} data-testid="federation-section">
        <p className="muted">{TEXT.federationLead}</p>
        {federation.error !== undefined ? (
          <ErrorView error={federation.error} onRetry={federation.reload} />
        ) : federation.data === undefined ? (
          <LoadingView />
        ) : (
          <FederationTable data={federation.data} paging={federationPaging} />
        )}
      </section>
      {settingsOpen ? (
        <FederationSettingsDialog
          onClose={() => {
            setSettingsOpen(false);
          }}
          onSaved={(result) => {
            setSettingsOpen(false);
            setSaved(result);
          }}
        />
      ) : null}
    </div>
  );
}
