/**
 * SC-05 通知一覧（UC-05、UC-22。FR-7.5、FR-7.6）。通知の一覧（新しい順）、種別・既読状態での絞り込み（既読状態の既定は、未読）、
 * 個別・一括の既読化（一括は、画面に読み込んだ時点までの未読に限り、件数つきの確認をする。ADR-0019 の D-39）。通知から、対象の観点の詳細（ダッシュボード上のドロワー。SC-03）または取り込みの状況（SC-11）へ移る
 * （SC-05-6。ドロワーを開くとき、ダッシュボードの対象のハウスを、通知のハウスにする。通知時点の判定は再現しない。経過で示す）。
 * 約 10 秒の再取得で届いた新しい通知は、自動では加えず、「新着あり（N 件）」を示す（押すと更新する。操作中に、行が下へずれないように。SC-05-10）。
 * 通知ごとに、回復日時と、開閉できる欄（経過・メモ。共有・追記のみ）を示す（ADR-0019 の D-42）。
 * 状態は、未読・既読の2つのみ（対応状況の管理・承認はない。Q-018）。
 */

import { useCallback, useState, type ReactNode } from 'react';
import {
  NOTIFICATION_KINDS,
  READ_STATES,
  type NotificationKind,
  type ReadState,
} from '@smart-farm/shared/constants/status';
import { findViewpointMeta } from '@smart-farm/shared/constants/viewpoints';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { InterventionView } from '@smart-farm/shared/schemas/intervention-api';
import type { NotificationItem, ReadAllRequest } from '@smart-farm/shared/schemas/notification';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import {
  countUnreadNotifications,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useAppState } from '../components/app-state.tsx';
import { ConfirmDialog, FormError } from '../components/form-controls.tsx';
import {
  InterventionDeleteDialog,
  InterventionDialog,
} from '../components/intervention-dialog.tsx';
import { NotificationInterventions } from '../components/notification-interventions.tsx';
import { PagedFooter } from '../components/paged-footer.tsx';
import { NotificationDetails, NotificationRecovery } from '../components/notification-details.tsx';
import { formatDateTimeJst } from '../components/format.ts';
import { FilterPanel, SelectFilter } from '../components/filter-controls.tsx';
import { EmptyState, ErrorView, LoadingView } from '../components/state-views.tsx';
import { StatusBadge } from '../components/status-badge.tsx';
import { notifyUnreadChanged } from '../lib/unread-events.ts';
import { ListTableFrame } from '../components/sortable-header.tsx';
import { useCursorPaging } from '../hooks/use-cursor-paging.ts';
import { useHoldNewItems } from '../hooks/use-hold-new-items.ts';
import { usePolling } from '../hooks/use-polling.ts';
import { countActiveConditions, useQueryParams } from '../hooks/use-query-params.ts';
import { usePermission } from '../hooks/use-permission.ts';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS, viewpointDrawerPath } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { ResultNotice } from '../components/result-notice.tsx';
import { PAGE_SIZES } from '../config.ts';

const TEXT = MESSAGES.notifications;
const INTERVENTION_TEXT = MESSAGES.intervention;
/** 条件のクリアで、初期値に戻す条件（URL のクエリ）。 */
const CONDITION_NAMES = ['kind', 'readState'];
/** 既読状態の絞り込みで、「すべて」を示す URL のクエリの値（クエリがないときの既定は、未読）。 */
const READ_STATE_ALL = 'ALL';
/** 既読状態の既定（URL のクエリにないとき）。 */
const DEFAULT_READ_STATE: ReadState = 'UNREAD';

/** 取り込みの失敗の通知で、示す設備・ハウスの数（先頭から。超えた分は、「ほか N 件」）。 */
const FAILED_SHOWN = 3;

/** 先頭の数件の名称と、ほかの件数（「A、B、C ほか N 件」）。 */
function namesWithRest(names: readonly string[], total: number): string {
  const shown = names.slice(0, FAILED_SHOWN);
  const rest = total - shown.length;
  const text = shown.join('、');
  return rest > 0 ? `${text} ${TEXT.othersCount(rest)}` : text;
}

/**
 * 取り込みの失敗（停止）の通知の、失敗した設備の名称とハウスの名称。
 * 設備の一覧にない設備（削除・閲覧範囲外）は、名称・ID を示さず、「ほか N 件」に数える。設備の情報がない通知（以前の通知）は、undefined。
 */
function failedEquipmentDisplay(
  item: NotificationItem,
  equipmentList: readonly Equipment[],
  equipmentNames: ReadonlyMap<string, string>,
): { readonly equipment: string; readonly houses: string } | undefined {
  const ids = item.failedEquipmentIds;
  if (ids === undefined || ids.length === 0) {
    return undefined;
  }
  const found = ids.flatMap((id) => {
    const equipment = equipmentList.find((candidate) => candidate.equipmentId === id);
    return equipment === undefined ? [] : [equipment];
  });
  if (found.length === 0) {
    return undefined;
  }
  const houseIds = [
    ...new Set(found.map((equipment) => equipment.facilityId ?? equipment.equipmentId)),
  ];
  const houseNames = houseIds.map((id) => equipmentNames.get(id) ?? id);
  return {
    equipment: namesWithRest(
      found.map((equipment) => equipment.name),
      item.failedEquipmentCount ?? ids.length,
    ),
    houses: namesWithRest(houseNames, houseNames.length),
  };
}

/**
 * 通知の「対象」と「設備」の表示。
 * - 対象: ハウスの名称（設備の通知は、親のハウス。ハウスの通知は、そのハウス）。取り込み失敗などは、取り込み元の名称
 * - 設備: ロボット・環境センサーの名称。ハウスの通知・設備のない通知は「—」
 * 削除などで、設備の一覧にない設備は、対象を「—」、設備を設備 ID で示す。
 */
function targetAndEquipment(
  item: NotificationItem,
  equipmentList: readonly Equipment[],
  equipmentNames: ReadonlyMap<string, string>,
): { readonly target: string; readonly equipment: string; readonly houses?: string } {
  const none = MESSAGES.common.missingValue;
  if (item.equipmentId === undefined) {
    const failed = failedEquipmentDisplay(item, equipmentList, equipmentNames);
    const sourceNames: Readonly<Record<string, string>> = MESSAGES.ingestion.sourceNames;
    const source =
      (item.sourceId === undefined ? undefined : sourceNames[item.sourceId]) ?? item.sourceId;
    if (failed !== undefined) {
      return { target: source ?? none, equipment: failed.equipment, houses: failed.houses };
    }
    return { target: source ?? none, equipment: none };
  }
  const found = equipmentList.find((candidate) => candidate.equipmentId === item.equipmentId);
  if (found === undefined) {
    return { target: none, equipment: item.equipmentId };
  }
  if (found.equipmentType === 'FACILITY') {
    return { target: found.name, equipment: none };
  }
  // ロボット・環境センサーは、親のハウスを持つ（持たないデータは、対象を「—」にする）。ハウスの名称が分からなければ、ハウスの ID
  const facilityId = found.facilityId ?? none;
  return { target: equipmentNames.get(facilityId) ?? facilityId, equipment: found.name };
}

/**
 * 観点のドロワーを開くとき、選ぶ設備（ダッシュボードの対象のハウスは、選んだ設備が属するハウスになる）。
 * 通知の設備が、通知のハウス（作成時に固定した facilityId）の配下（またはそのハウス自身）なら、その設備。
 * 設備が、別のハウスへ移った・階層にない（削除した）ときは、通知のハウス。通知のハウスがなければ（古い記録など）、通知の設備。
 */
export function drawerTargetEquipmentId(
  item: NotificationItem,
  equipmentList: readonly Equipment[],
): EquipmentId | undefined {
  const { equipmentId, facilityId } = item;
  if (facilityId === undefined) {
    return equipmentId;
  }
  const found = equipmentList.find((candidate) => candidate.equipmentId === equipmentId);
  const belongs = found !== undefined && (found.facilityId ?? found.equipmentId) === facilityId;
  return belongs ? equipmentId : facilityId;
}

/** 介入のダイアログに渡す、通知の情報（設備は、通知の設備に固定する）。設備が決まらない通知は、記録の入口を出さないため、渡さない。 */
function notificationContextOf(item: NotificationItem) {
  return item.equipmentId === undefined
    ? undefined
    : { notificationId: item.notificationId, equipmentId: item.equipmentId, label: item.message };
}

/** 確認待ちの一括既読: 確認で示した件数と、実行する範囲（読み込んだ時点まで）。 */
interface PendingMark {
  readonly count: number;
  readonly request: ReadAllRequest;
}

/** 開いている介入のダイアログ（記録: 通知から。修正: 通知に紐づく記録）。 */
type InterventionDialogState =
  | { readonly mode: 'record'; readonly item: NotificationItem }
  | {
      readonly mode: 'edit';
      readonly item: NotificationItem;
      readonly intervention: InterventionView;
    };

export function NotificationsPage(): ReactNode {
  const { api } = useAuth();
  const { equipmentList, equipmentNames, selectEquipment } = useAppState();
  const query = useQueryParams();
  const kind = NOTIFICATION_KINDS.find((candidate) => candidate === query.get('kind')) ?? '';
  // 既読状態: クエリがない・不正な値のときは、未読。「すべて」は ALL（絞り込みなし）
  const readStateValue =
    query.get('readState') === READ_STATE_ALL
      ? READ_STATE_ALL
      : (READ_STATES.find((candidate) => candidate === query.get('readState')) ??
        DEFAULT_READ_STATE);
  const readState: ReadState | '' = readStateValue === READ_STATE_ALL ? '' : readStateValue;
  const paging = useCursorPaging(`${kind}|${readState}`);
  const submit = useSubmit();
  const [pending, setPending] = useState<PendingMark | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  // 介入の記録・修正・削除（SC-17）。通知の状態（未読・既読）は変えない
  const canWriteIntervention = usePermission('manual-entry:write');
  const [interventionDialog, setInterventionDialog] = useState<InterventionDialogState | undefined>(
    undefined,
  );
  const [interventionDeleting, setInterventionDeleting] = useState<
    { readonly item: NotificationItem; readonly intervention: InterventionView } | undefined
  >(undefined);
  const [interventionNotice, setInterventionNotice] = useState<string | undefined>(undefined);
  const [interventionFailure, setInterventionFailure] = useState<string | undefined>(undefined);
  // 通知ごとの、紐づく介入を読み直す版（記録・修正・削除のあとに、その通知の分だけ進める）
  const [interventionVersions, setInterventionVersions] = useState<
    Readonly<Record<string, number>>
  >({});

  function bumpInterventions(notificationId: string): void {
    setInterventionVersions((previous) => ({
      ...previous,
      [notificationId]: (previous[notificationId] ?? 0) + 1,
    }));
  }

  const { cursor } = paging;
  const fetchPage = useCallback(
    (signal: AbortSignal) =>
      listNotifications(
        api,
        {
          ...(kind === '' ? {} : { kind }),
          ...(readState === '' ? {} : { readState }),
          limit: PAGE_SIZES.list,
          ...omitUndefined({ cursor }),
        },
        signal,
      ),
    [api, kind, readState, cursor],
  );
  const polling = usePolling(fetchPage);
  const { error, reload } = polling;
  // 再取得で届いた新しい通知は、自動では加えない（押すと、加える）。自分の操作のあとは、加えて更新する
  const {
    shown: data,
    newCount,
    showNew,
    refresh,
  } = useHoldNewItems(
    polling.data,
    `${kind}|${readState}|${cursor ?? ''}`,
    (item: NotificationItem) => item.notificationId,
    polling,
  );

  async function markRead(notification: NotificationItem): Promise<void> {
    const result = await submit.run(() => markNotificationRead(api, notification.notificationId));
    if (result.ok) {
      notifyUnreadChanged();
      refresh();
    }
  }

  /**
   * 一括既読の確認: 画面に読み込んだ時点（asOf）までの、範囲の未読の件数を示す。0 件なら、確認せず、その旨だけを示す。
   * 確認の件数と、実行する範囲（読み込んだ時点まで）は、同じにする（確認したあとに届いた通知は、既読にしない）。
   */
  async function requestMarkMany(scope: {
    kind?: NotificationKind;
    readState?: ReadState;
  }): Promise<void> {
    if (data === undefined) {
      return;
    }
    setNotice(undefined);
    const until = data.asOf;
    // 既読だけの範囲は、既読にする対象がない（サーバーへ問い合わせない）
    if (scope.readState === 'READ') {
      setNotice(TEXT.nothingToMark);
      return;
    }
    const counted = await submit.run(() =>
      countUnreadNotifications(api, {
        ...(scope.kind === undefined ? {} : { kind: scope.kind }),
        until,
      }),
    );
    if (!counted.ok) {
      return;
    }
    if (counted.value.unreadCount === 0) {
      setNotice(TEXT.nothingToMark);
      return;
    }
    setPending({ count: counted.value.unreadCount, request: { ...scope, until } });
  }

  async function confirmMarkMany(target: PendingMark): Promise<void> {
    const result = await submit.run(() => markAllNotificationsRead(api, target.request));
    setPending(undefined);
    if (result.ok) {
      setNotice(TEXT.markedNotice(result.value.markedCount));
      notifyUnreadChanged();
      refresh();
    }
  }

  /**
   * 通知を選ぶと、通知を既読にして、対象の画面へ移る（移動は、リンクが行う）。
   * 修飾キーつきのクリック（新しいタブで開く）でも、既読化と設備の選択は行う（開く操作として扱う）。
   * 設備の選択は、メモリ上の状態のため、新しいタブには引き継がれず、ドロワーは、既定の設備で開く（URL に設備を持たない設計の限界）。
   */
  function open(notification: NotificationItem): void {
    const target = drawerTargetEquipmentId(notification, equipmentList);
    if (target !== undefined) {
      selectEquipment(target);
    }
    if (notification.readState === 'UNREAD') {
      void markNotificationRead(api, notification.notificationId).then(
        () => {
          notifyUnreadChanged();
        },
        // 既読化の失敗は通知しない: 遷移の直後で、通知を出す場所がない。失敗すると、その通知は未読のままで、データは失われない
        () => undefined,
      );
    }
  }

  const hasFilter = kind !== '' || readState !== '';
  // 条件の数は、初期値（種別: すべて、既読状態: 未読）と違うものだけを数える
  const activeCount = countActiveConditions([kind !== '', readState !== DEFAULT_READ_STATE]);
  let emptyText: string = TEXT.empty;
  if (kind !== '' || readState === 'READ') {
    emptyText = TEXT.emptyFiltered;
  } else if (readState === 'UNREAD') {
    emptyText = TEXT.emptyUnread;
  }
  let body: ReactNode;
  if (error !== undefined) {
    body = <ErrorView error={error} onRetry={reload} />;
  } else if (data === undefined) {
    body = <LoadingView />;
  } else if (data.items.length === 0) {
    body = (
      <EmptyState testId="notifications-empty">
        <p>{emptyText}</p>
      </EmptyState>
    );
  } else {
    body = (
      <>
        <ListTableFrame>
          <table className="data-table notification-table">
            <thead>
              <tr>
                <th scope="col">{TEXT.createdAt}</th>
                <th scope="col">{TEXT.kind}</th>
                <th scope="col">{TEXT.viewpoint}</th>
                <th scope="col">{TEXT.target}</th>
                <th scope="col">{TEXT.equipment}</th>
                <th scope="col">{TEXT.status}</th>
                <th scope="col">{TEXT.message}</th>
                <th scope="col">{TEXT.state}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const display = targetAndEquipment(item, equipmentList, equipmentNames);
                return (
                  <tr
                    key={item.notificationId}
                    data-testid="notification-row"
                    data-read-state={item.readState}
                    className={item.readState === 'UNREAD' ? 'row-unread' : undefined}
                  >
                    <td data-label={TEXT.createdAt}>
                      <time dateTime={item.createdAt}>{formatDateTimeJst(item.createdAt)}</time>
                    </td>
                    <td data-label={TEXT.kind}>{TEXT.kindLabels[item.kind]}</td>
                    <td data-label={TEXT.viewpoint}>
                      {item.viewpointId === undefined
                        ? MESSAGES.common.missingValue
                        : (findViewpointMeta(item.viewpointId)?.name ?? item.viewpointId)}
                    </td>
                    <td data-label={TEXT.target}>
                      <div>{display.target}</div>
                      {display.houses === undefined ? null : (
                        <div data-testid="notification-houses">{display.houses}</div>
                      )}
                    </td>
                    <td data-label={TEXT.equipment} data-testid="notification-equipment">
                      {display.equipment}
                    </td>
                    <td data-label={TEXT.status}>
                      {item.status === undefined ? (
                        MESSAGES.common.missingValue
                      ) : (
                        <StatusBadge status={item.status} />
                      )}
                    </td>
                    <td className="notification-message" data-label={TEXT.message}>
                      <p>{item.message}</p>
                      <NotificationRecovery item={item} />
                      <NotificationDetails item={item} onMemoAdded={reload} />
                      <NotificationInterventions
                        item={item}
                        equipmentKnown={equipmentList.some(
                          (equipment) => equipment.equipmentId === item.equipmentId,
                        )}
                        // 設備が 1 つに決まる通知（設備があり、設備の一覧にある）だけ、記録の入口を出す
                        canRecord={
                          canWriteIntervention &&
                          equipmentList.some(
                            (equipment) => equipment.equipmentId === item.equipmentId,
                          )
                        }
                        canEdit={canWriteIntervention}
                        version={interventionVersions[item.notificationId] ?? 0}
                        onRecord={() => {
                          setInterventionNotice(undefined);
                          setInterventionFailure(undefined);
                          setInterventionDialog({ mode: 'record', item });
                        }}
                        onEdit={(intervention) => {
                          setInterventionNotice(undefined);
                          setInterventionFailure(undefined);
                          setInterventionDialog({ mode: 'edit', item, intervention });
                        }}
                        onDelete={(intervention) => {
                          setInterventionNotice(undefined);
                          setInterventionFailure(undefined);
                          setInterventionDeleting({ item, intervention });
                        }}
                      />
                      {item.kind === 'STATUS_CHANGE' && item.viewpointId !== undefined ? (
                        <Link
                          to={viewpointDrawerPath(item.viewpointId, undefined)}
                          onClick={() => {
                            open(item);
                          }}
                        >
                          {TEXT.open}
                        </Link>
                      ) : (
                        <Link
                          to={PATHS.settingsIngestion}
                          onClick={() => {
                            open(item);
                          }}
                        >
                          {TEXT.openIngestion}
                        </Link>
                      )}
                    </td>
                    <td data-label={TEXT.state}>
                      <div className="notification-state">
                        <span className={`read-state read-state-${item.readState.toLowerCase()}`}>
                          {TEXT.readLabels[item.readState]}
                        </span>
                        {item.readState === 'UNREAD' ? (
                          <button
                            type="button"
                            className="button-secondary"
                            disabled={submit.busy}
                            onClick={() => {
                              void markRead(item);
                            }}
                          >
                            {TEXT.markRead}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ListTableFrame>
        <PagedFooter
          paging={paging}
          nextCursor={data.nextCursor}
          pageSize={PAGE_SIZES.list}
          itemCount={data.items.length}
        />
      </>
    );
  }

  return (
    <div className="notifications-page">
      <div className="page-head">
        <h1>{TEXT.title}</h1>
      </div>
      <p className="muted">{TEXT.lead}</p>
      <section className="panel" aria-label={MESSAGES.form.filter}>
        <FilterPanel
          activeCount={activeCount}
          onClear={() => {
            query.clear(CONDITION_NAMES);
          }}
        >
          <SelectFilter
            label={TEXT.kind}
            value={kind}
            withAll
            options={NOTIFICATION_KINDS.map((value) => ({
              value,
              label: TEXT.kindLabels[value],
            }))}
            onChange={(value) => {
              query.set({ kind: value });
            }}
          />
          <SelectFilter
            label={TEXT.readState}
            value={readStateValue}
            options={[
              { value: READ_STATE_ALL, label: MESSAGES.form.all },
              ...READ_STATES.map((value) => ({ value, label: TEXT.readLabels[value] })),
            ]}
            onChange={(value) => {
              // 既定（未読）はクエリに残さない。「すべて」は ALL で示す
              query.set({ readState: value === DEFAULT_READ_STATE ? undefined : value });
            }}
          />
        </FilterPanel>
        {/* 既読にする操作は、絞り込みではなく操作のため、狭い幅で項目を折りたたんでも、隠さない */}
        <div className="filter-actions">
          <button
            type="button"
            className="button-secondary"
            disabled={submit.busy || data === undefined || !hasFilter}
            onClick={() => {
              void requestMarkMany({
                ...(kind === '' ? {} : { kind }),
                ...(readState === '' ? {} : { readState }),
              });
            }}
          >
            {TEXT.markFilteredRead}
          </button>
          <button
            type="button"
            disabled={submit.busy || data === undefined}
            onClick={() => {
              void requestMarkMany({});
            }}
          >
            {TEXT.markAllRead}
          </button>
        </div>
        <div className="notification-action-results">
          <FormError message={submit.formMessage} />
          <ResultNotice message={notice} testId="notifications-notice" />
          <ResultNotice message={interventionNotice} testId="interventions-notice" />
          <FormError message={interventionFailure} />
        </div>
      </section>
      <section className="panel" aria-label={TEXT.title}>
        {newCount === 0 ? null : (
          <p role="status" className="notice notice-info" data-testid="notifications-new">
            <button type="button" className="button-secondary" onClick={showNew}>
              {TEXT.newArrivals(newCount)}
            </button>
          </p>
        )}
        {body}
      </section>
      {interventionDialog === undefined ? null : (
        <InterventionDialog
          // 通知を選んだ記録は、設備を通知の設備に固定する
          notification={notificationContextOf(interventionDialog.item)}
          intervention={
            interventionDialog.mode === 'edit' ? interventionDialog.intervention : undefined
          }
          onSaved={(saved, mode) => {
            const { item } = interventionDialog;
            setInterventionDialog(undefined);
            setInterventionNotice(
              mode === 'created' ? INTERVENTION_TEXT.recorded : INTERVENTION_TEXT.updated,
            );
            bumpInterventions(item.notificationId);
            // 修正で、別の通知へ付け替えたときは、付け替え先の通知の行も読み直す
            if (
              saved.notificationId !== undefined &&
              saved.notificationId !== item.notificationId
            ) {
              bumpInterventions(saved.notificationId);
            }
          }}
          onClose={() => {
            setInterventionDialog(undefined);
          }}
        />
      )}
      {interventionDeleting === undefined ? null : (
        <InterventionDeleteDialog
          intervention={interventionDeleting.intervention}
          onDeleted={() => {
            const { item } = interventionDeleting;
            setInterventionDeleting(undefined);
            setInterventionNotice(INTERVENTION_TEXT.deleted);
            bumpInterventions(item.notificationId);
          }}
          onFailed={(message, status) => {
            const { item } = interventionDeleting;
            setInterventionDeleting(undefined);
            setInterventionFailure(message);
            // 他の人が先に削除したとき（404）も、その通知の行を読み直す
            if (status === 404) {
              bumpInterventions(item.notificationId);
            }
          }}
          onCancel={() => {
            setInterventionDeleting(undefined);
          }}
        />
      )}
      {pending === undefined ? null : (
        <ConfirmDialog
          title={TEXT.confirmMarkTitle}
          message={TEXT.confirmMarkMessage(pending.count)}
          confirmLabel={TEXT.markRead}
          busy={submit.busy}
          onConfirm={() => {
            void confirmMarkMany(pending);
          }}
          onCancel={() => {
            setPending(undefined);
          }}
        />
      )}
    </div>
  );
}
