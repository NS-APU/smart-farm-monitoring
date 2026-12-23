/**
 * SC-08 変更履歴（UC-18。FR-4.2.3）。入力・変更・削除の履歴（操作種別、対象データ、変更者、変更前後の値、日時）。
 * 操作種別・変更者・対象・期間で絞り込み、日時の並べ替え（新しい順・古い順）とページ分割ができる。
 * 変更履歴を参照する権限（audit:read）が必要。
 * 対象の種類と ID（URL のクエリ `targetType`・`targetId`）を指定して開ける（入力済みデータ・計測データ・判断基準の編集画面からの導線。
 * SC-08-4）。ID は、入力欄を設けず、チップ「対象: …（解除）」で示す。対象を絞った表示は、読み取りの量を抑えるため、
 * 自動では更新せず、手動の「更新」で取り直す（ADR-0007）。
 */

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { checkDateRange } from '@smart-farm/shared/date-range';
import {
  AUDIT_OPERATIONS,
  AUDIT_TARGET_TYPES,
  type AuditLogListItem,
} from '@smart-farm/shared/schemas/audit';
import type { PublicUser } from '@smart-farm/shared/schemas/auth';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { listAuditLogs, listUsers } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { AuditValue } from '../components/audit-value.tsx';
import { Icon } from '../components/icon.tsx';
import { PagedFooter } from '../components/paged-footer.tsx';
import { PermissionNotice } from '../components/form-controls.tsx';
import { formatDateTimeJst } from '../components/format.ts';
import { jstDateToIso } from '../components/jst.ts';
import { FilterPanel, InputFilter, SelectFilter } from '../components/filter-controls.tsx';
import {
  EmptyState,
  ErrorView,
  LoadingView,
  PeriodOrderNotice,
} from '../components/state-views.tsx';
import { ListTableFrame, SortableHeader, useWideTable } from '../components/sortable-header.tsx';
import { useCursorPaging } from '../hooks/use-cursor-paging.ts';
import { describeAuditTarget, targetTypeLabel } from '../lib/audit-target.ts';
import { userLabel } from '../lib/user-label.ts';
import { usePermission } from '../hooks/use-permission.ts';
import { POLLING_INTERVAL_MS, usePolling } from '../hooks/use-polling.ts';
import {
  countActiveConditions,
  readSortDirection,
  useQueryParams,
} from '../hooks/use-query-params.ts';
import { MESSAGES } from '../i18n/messages.ts';

const PAGE_SIZE = 20;
const TEXT = MESSAGES.history;
/** 条件のクリアで、初期値に戻す条件（URL のクエリ）。 */
const CONDITION_NAMES = ['operation', 'targetType', 'targetId', 'actor', 'from', 'to', 'direction'];

/**
 * 変更者の選択肢（「ユーザー名（ID）」）。ユーザーの一覧を読めていない（権限がない・読み込み中）ときは、undefined（入力欄にする）。
 * 絞り込み中の ID が一覧にない（削除済みの利用者。URL で指定）ときは、その ID も選べるようにする。
 */
function actorOptionsOf(
  users: readonly PublicUser[] | undefined,
  actor: string,
): { value: string; label: string }[] | undefined {
  if (users === undefined) {
    return undefined;
  }
  const options = users.map((user) => ({
    value: user.userId,
    label: userLabel(user.userId, user.userName),
  }));
  return actor === '' || options.some((option) => option.value === actor)
    ? options
    : [...options, { value: actor, label: actor }];
}

export function EntryHistoryPage(): ReactNode {
  const { api } = useAuth();
  const canRead = usePermission('audit:read');
  const { equipmentNames } = useAppState();
  const query = useQueryParams();
  const operation = AUDIT_OPERATIONS.find((value) => value === query.get('operation')) ?? '';
  const targetType = AUDIT_TARGET_TYPES.find((value) => value === query.get('targetType')) ?? '';
  // 対象の ID は、種類とあわせて指定したときだけ使う（種類のない ID は、無視する）
  const targetId = query.get('targetId').trim();
  const hasTarget = targetType !== '' && targetId !== '';
  const actor = query.get('actor').trim();
  const from = query.get('from');
  const to = query.get('to');
  const direction = readSortDirection(query);
  // PC 画面は、列ヘッダー（日時）で並べ替える（狭い幅は、一覧の上の選択）
  const wide = useWideTable();
  const paging = useCursorPaging(
    [operation, targetType, targetId, actor, from, to, direction].join('|'),
  );

  const activeCount = countActiveConditions([
    operation !== '',
    targetType !== '',
    hasTarget,
    actor !== '',
    from !== '',
    to !== '',
    direction !== 'desc',
  ]);

  const { cursor } = paging;
  const fromIso = jstDateToIso(from, 'start');
  const toIso = jstDateToIso(to, 'end');
  // 開始日が終了日より後のときは、案内を示し、API を呼ばない
  const periodReversed =
    checkDateRange({ from: fromIso ?? undefined, to: toIso ?? undefined }) !== null;
  const fetchPage = useCallback(async () => {
    if (!canRead || periodReversed) {
      return undefined;
    }
    return listAuditLogs(api, {
      ...(operation === '' ? {} : { operation }),
      ...(targetType === '' ? {} : { targetType }),
      ...(hasTarget ? { targetId } : {}),
      ...(actor === '' ? {} : { actor }),
      ...(fromIso === null ? {} : { from: fromIso }),
      ...(toIso === null ? {} : { to: toIso }),
      direction,
      limit: PAGE_SIZE,
      ...omitUndefined({ cursor }),
    });
  }, [
    api,
    canRead,
    periodReversed,
    operation,
    targetType,
    targetId,
    hasTarget,
    actor,
    fromIso,
    toIso,
    direction,
    cursor,
  ]);
  // 変更者の選択肢。ユーザーの一覧を読む権限（user:manage）があるときだけ、一覧から選ぶ（一度だけ読む）。ないときは、ID を入力する
  const canListUsers = usePermission('user:manage');
  const fetchUsers = useCallback(
    async () => (canListUsers ? listUsers(api) : undefined),
    [api, canListUsers],
  );
  const { data: userList } = usePolling(fetchUsers, null);
  const actorOptions = actorOptionsOf(userList?.items, actor);
  // 対象を絞った表示は、期間内の履歴を読んだ後に絞るため（読み取りが多い）、自動では更新しない（手動の「更新」）
  const { data, error, reload, version } = usePolling(
    fetchPage,
    hasTarget ? null : POLLING_INTERVAL_MS,
  );
  const [refreshFrom, setRefreshFrom] = useState<number | null>(null);
  const refreshing = refreshFrom !== null && refreshFrom === version;
  const refresh = (): void => {
    if (!refreshing) {
      setRefreshFrom(version);
      reload();
    }
  };
  // 名称の解決（設備名・ユーザー名）。ユーザーの一覧を読めないときは、履歴の記録にある名称・ID を使う
  const userNames = useMemo(
    () =>
      userList === undefined
        ? undefined
        : new Map(userList.items.map((user) => [user.userId, user.userName])),
    [userList],
  );
  const items = data?.items ?? [];
  const targetDescription = hasTarget
    ? describeAuditTarget(targetType, targetId, { equipmentNames, userNames, items })
    : undefined;
  const targetName = targetDescription?.name ?? targetDescription?.summary;

  function row(entry: AuditLogListItem): ReactNode {
    const target = describeAuditTarget(entry.targetType, entry.targetId, {
      equipmentNames,
      userNames,
      items,
    });
    const valueProps = {
      targetType: entry.targetType,
      targetId: entry.targetId,
      context: { equipmentNames, userNames },
    };
    return (
      <tr key={entry.auditId} data-testid="audit-row">
        <td data-label={TEXT.occurredAt}>
          <time dateTime={entry.occurredAt}>{formatDateTimeJst(entry.occurredAt)}</time>
        </td>
        <td data-label={TEXT.operation}>{TEXT.operationLabels[entry.operation]}</td>
        <td data-label={TEXT.target}>
          {target.label}
          {target.name === undefined ? null : <span>（{target.name}）</span>}
          {target.idNote === undefined ? null : (
            <span className="muted category-note">（{target.idNote}）</span>
          )}
        </td>
        <td data-label={TEXT.actor}>{userLabel(entry.actor, entry.actorName)}</td>
        <td data-label={TEXT.before}>
          <AuditValue
            {...valueProps}
            value={entry.before}
            counterpart={entry.after}
            side="before"
          />
        </td>
        <td data-label={TEXT.after}>
          <AuditValue {...valueProps} value={entry.after} counterpart={entry.before} side="after" />
        </td>
      </tr>
    );
  }

  let body: ReactNode;
  if (!canRead) {
    body = <PermissionNotice message={TEXT.noPermission} />;
  } else if (periodReversed) {
    body = <PeriodOrderNotice />;
  } else if (error !== undefined) {
    body = <ErrorView error={error} onRetry={reload} />;
  } else if (data === undefined) {
    body = <LoadingView />;
  } else if (data.items.length === 0) {
    body = (
      <EmptyState testId="audit-empty">
        <p>{TEXT.empty}</p>
      </EmptyState>
    );
  } else {
    body = (
      <>
        <ListTableFrame>
          <table className="data-table card-table audit-table">
            <thead>
              <tr>
                {wide ? (
                  <SortableHeader
                    label={TEXT.occurredAt}
                    sortKey="occurredAt"
                    current={{ sort: 'occurredAt', direction }}
                    defaultDirection="desc"
                    onSort={(next) => {
                      query.set({ direction: next.direction });
                    }}
                  />
                ) : (
                  <th scope="col">{TEXT.occurredAt}</th>
                )}
                <th scope="col">{TEXT.operation}</th>
                <th scope="col">{TEXT.target}</th>
                <th scope="col">{TEXT.actor}</th>
                <th scope="col">{TEXT.before}</th>
                <th scope="col">{TEXT.after}</th>
              </tr>
            </thead>
            <tbody>{data.items.map(row)}</tbody>
          </table>
        </ListTableFrame>
        <PagedFooter
          paging={paging}
          nextCursor={data.nextCursor}
          pageSize={PAGE_SIZE}
          itemCount={data.items.length}
        />
      </>
    );
  }

  return (
    <div className="entry-history-page">
      <div className="page-head">
        <h1>{TEXT.title}</h1>
      </div>
      <p className="muted">{TEXT.lead}</p>
      {canRead ? (
        <section className="panel" aria-label={MESSAGES.form.search}>
          <FilterPanel
            activeCount={activeCount}
            onClear={() => {
              query.clear(CONDITION_NAMES);
            }}
          >
            <SelectFilter
              label={TEXT.operation}
              value={operation}
              withAll
              options={AUDIT_OPERATIONS.map((value) => ({
                value,
                label: TEXT.operationLabels[value],
              }))}
              onChange={(value) => {
                query.set({ operation: value });
              }}
            />
            <SelectFilter
              label={TEXT.targetType}
              value={targetType}
              withAll
              options={AUDIT_TARGET_TYPES.map((value) => ({
                value,
                label: TEXT.targetTypeLabels[value],
              }))}
              onChange={(value) => {
                query.set({ targetType: value });
              }}
            />
            {actorOptions === undefined ? (
              <InputFilter
                label={TEXT.actor}
                value={query.get('actor')}
                onChange={(value) => {
                  query.set({ actor: value });
                }}
              />
            ) : (
              <SelectFilter
                label={TEXT.actor}
                value={actor}
                withAll
                options={actorOptions}
                onChange={(value) => {
                  query.set({ actor: value });
                }}
              />
            )}
            <InputFilter
              label={MESSAGES.form.from}
              type="date"
              value={from}
              onChange={(value) => {
                query.set({ from: value });
              }}
            />
            <InputFilter
              label={MESSAGES.form.to}
              type="date"
              value={to}
              onChange={(value) => {
                query.set({ to: value });
              }}
            />
            {wide ? null : (
              <SelectFilter
                label={MESSAGES.form.sort}
                value={direction}
                options={[
                  { value: 'desc', label: MESSAGES.form.newestFirst },
                  { value: 'asc', label: MESSAGES.form.oldestFirst },
                ]}
                onChange={(value) => {
                  query.set({ direction: value });
                }}
              />
            )}
          </FilterPanel>
          {hasTarget ? (
            <>
              <div className="filter-chips">
                <span className="filter-chip" data-testid="audit-target-chip">
                  <span>
                    {TEXT.targetType}: {targetTypeLabel(targetType)}
                    {targetName === undefined ? '' : `（${targetName}）`}
                  </span>
                  <button
                    type="button"
                    className="button-secondary"
                    aria-label={TEXT.clearTargetLabel}
                    onClick={() => {
                      query.set({ targetId: undefined });
                    }}
                  >
                    {TEXT.clearTarget}
                  </button>
                </span>
                <button
                  type="button"
                  className="refresh-button"
                  aria-disabled={refreshing}
                  aria-busy={refreshing}
                  onClick={refresh}
                >
                  <Icon name="refresh" size={16} />
                  {refreshing ? TEXT.refreshing : TEXT.refresh}
                </button>
              </div>
              <p className="muted" data-testid="audit-manual-refresh-note">
                {TEXT.manualRefreshNote}
              </p>
            </>
          ) : null}
        </section>
      ) : null}
      <section className="panel" aria-label={TEXT.title}>
        {body}
      </section>
    </div>
  );
}
