/**
 * 異常検知・通知のユースケース（UC-05, UC-10, UC-22, UC-24。JB-04）。
 * 通知の作成（重複抑制つき）、一覧・既読、Web Push の配信と再送。
 * 画面内の通知は、通知の保存そのもの（必ず行う）。Web Push の失敗は、評価・取り込み・画面内通知に影響させない。
 */

import {
  findViewpointMeta,
  isKeyViewpoint,
  type ViewpointId,
} from '@smart-farm/shared/constants/viewpoints';
import type {
  EvaluationStatus,
  Horizon,
  NotificationKind,
  ReadState,
} from '@smart-farm/shared/constants/status';
import type { EquipmentId, NotificationId, UserId } from '@smart-farm/shared/schemas/common';
import { AppError } from '@smart-farm/shared/errors';
import {
  MAX_NOTIFICATION_FAILED_EQUIPMENT,
  MAX_NOTIFICATION_MEMOS,
} from '@smart-farm/shared/constants/limits';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type {
  Notification,
  NotificationListResponse,
  NotificationMemo,
  NotificationMemoInput,
  NotificationMemoView,
  NotificationProgress,
  WebPushDelivery,
} from '@smart-farm/shared/schemas/notification';
import { NotificationIdSchema } from '@smart-farm/shared/schemas/common';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import {
  buildFederationExpiredDedupKey,
  buildFederationExpiredMessage,
  buildIngestionFailureDedupKey,
  buildIngestionFailureMessage,
  type IngestionNotificationSituation,
  buildStatusChangeDedupKey,
  buildStatusChangeMessage,
  suppressionWindowStart,
  newIngestionFailureKeys,
  remainingIngestionFailureKeys,
} from '../../domain/notification-rules.ts';
import {
  isWebPushExpired,
  summarizeWebPushDeliveries,
  webPushRetryDelayMinutes,
  webPushTtlSeconds,
} from '../../domain/notification-delivery.ts';
import { buildNotificationProgress } from '../../domain/notification-progress.ts';
import {
  ALL_EQUIPMENT,
  canViewFacility,
  facilityIdsOf,
  type EquipmentScope,
} from '../access/facility-scope.ts';
import type { NotificationRecipients } from '../access/notification-recipients.ts';
import { loadUserNames } from '../auth/user-display-names.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { IdGeneratorPort } from '../ports/id-generator-port.ts';
import type { Logger } from '../ports/logger-port.ts';
import { NotificationDeliveryError, type NotifierPort } from '../ports/notifier-port.ts';
import type {
  EvaluationRepository,
  NotificationListFilter,
  NotificationRepository,
  PushSubscriptionRepository,
  UserRepository,
} from '../ports/repositories.ts';
import type { PushSubscriptionRecord, StatusChangeEntry } from '../ports/records.ts';
import { isDeadlineReached, type Deadline } from '../jobs/deadline.ts';
import type { AppSettings } from '../settings.ts';
import { OperationTimeoutError, withTimeout } from '../with-timeout.ts';

export interface StatusChangeNotificationInput {
  readonly equipment: Equipment;
  readonly viewpointId: ViewpointId;
  readonly status: EvaluationStatus;
  /** どちらの評価で出た通知か。本文に示す。診断メッセージは、その評価のもの。 */
  readonly horizon: Horizon;
  /** 古いデータで判定した「現在」か（`horizon` が「現在」のとき、本文の評価の種類に「古いデータ」を添える）。 */
  readonly basisStale?: boolean | undefined;
  readonly diagnosticMessage: string;
  /** 判断基準の変更の再評価で出た変化か（本文に「判断基準の変更による」を示す）。省略は、通常の変化。 */
  readonly criteriaChange?: boolean | undefined;
}

export interface DeliveryRunSummary {
  readonly notificationsProcessed: number;
  readonly delivered: number;
  readonly failed: number;
}

export interface NotificationService {
  /**
   * 「注意」「異常」への悪化の通知を作る。通知するかの判断（出来事・改善・不明）は、呼び出し側が行う
   * （評価サービス。notification-rules.ts の `isNotifiableStatusChange`）。時間による抑制はしない（再発を通知するため。D-38）。
   */
  notifyStatusChange(input: StatusChangeNotificationInput): Promise<Notification>;
  /**
   * 取り込みの失敗（再試行後）、または、データ取得の停止（situation: 'STOPPED'。新しいデータが届かない）の通知を作る。
   * `failureKeys` は、いま失敗している項目（種類・設備・理由。`ingestionFailureKey`）。すでに通知した項目だけなら、作らず、null を返す
   * （同じ失敗が続く間は、再通知しない。ADR-0019 の D-38）。新しい項目があれば、通知を作り、その項目を記録する。
   * 失敗と停止は、別々に数える。
   */
  notifyIngestionFailure(input: {
    sourceId: string;
    sourceName: string;
    reason: string;
    situation?: IngestionNotificationSituation;
    failureKeys: readonly string[];
    /** 失敗した（停止した）設備。通知に、先頭の 50 件と総数を持たせる（画面が、ハウス・設備の名称を示す）。省略・空は、持たせない */
    equipmentIds?: readonly EquipmentId[];
  }): Promise<Notification | null>;
  /**
   * 回復した失敗の項目を、記録から消す（回復のあとの失敗を、新しい出来事として通知するため。D-38）。
   * `activeKeys` は、いま失敗している項目（消さない）。`covers` は、今回調べた範囲の項目か（省略は、すべて）。
   * 調べた範囲で失敗していない項目を、回復とみなす。記録が変わらなければ、書き込まない。
   */
  clearRecoveredIngestionFailures(input: {
    sourceId: string;
    situation?: IngestionNotificationSituation;
    activeKeys: ReadonlySet<string>;
    covers?: (key: string) => boolean;
  }): Promise<void>;
  /**
   * 連携の期限切れ（破棄の期限を過ぎて、項目を破棄した）の通知を作る。抑制の期間内の重複は作らず、null を返す
   * （抑制の間に破棄した分は、連携のログに残る）。
   */
  notifyFederationExpired(input: { expiryDays: number }): Promise<Notification | null>;
  /**
   * 通知にメモ（自由記述）を追記する（ADR-0019 の D-42。共有・追記のみ）。入力者と日時を記録する。通知がなければ undefined。
   * 農業情報基盤には送らない。変更履歴（監査ログ）にも載せない（メモ自体が、入力者と日時の記録）。
   * 応答には、入力者の表示名（現在のユーザー名。保存しない）を付ける（SC-07-7）。
   */
  addMemo(
    notificationId: NotificationId,
    enteredBy: UserId,
    input: NotificationMemoInput,
    scope?: EquipmentScope,
  ): Promise<NotificationMemoView | undefined>;
  /** 通知のメモ（入力の古い順。全件。入力者の表示名つき）。通知がなければ undefined。 */
  listMemos(
    notificationId: NotificationId,
    scope?: EquipmentScope,
  ): Promise<NotificationMemoView[] | undefined>;
  /**
   * 閲覧範囲（`scope`。省略は、すべての通知）: 一覧・未読の件数・既読・一括既読・メモは、閲覧できるハウスの通知だけ。
   * 範囲外・ハウスに属さない通知（全設備を閲覧できない利用者）は、存在しないものとして扱う。
   */
  list(
    userId: UserId,
    query: {
      kind?: NotificationKind | undefined;
      readState?: ReadState | undefined;
      limit: number;
      cursor?: string | undefined;
    },
    scope?: EquipmentScope,
  ): Promise<NotificationListResponse>;
  /**
   * 未読の件数。範囲（`kind`・`until`）を指定すると、その範囲の件数（一括既読の確認の件数。D-39）。
   * 指定がなければ、すべての未読（ヘッダーの未読数）。
   */
  unreadCount(
    userId: UserId,
    range?: { kind?: NotificationKind | undefined; until?: Date | undefined },
    scope?: EquipmentScope,
  ): Promise<number>;
  /** 既読にする。通知がない（閲覧範囲外を含む）場合は false。 */
  markRead(
    notificationId: NotificationId,
    userId: UserId,
    scope?: EquipmentScope,
  ): Promise<boolean>;
  /** 絞り込みの範囲（`until` 以前に届いた通知だけ）の未読を、すべて既読にする。新しく既読にした件数を返す（ADR-0019 の D-39）。 */
  markAllRead(
    userId: UserId,
    filter: NotificationListFilter,
    scope?: EquipmentScope,
  ): Promise<number>;
  /**
   * 配信が未完了の通知を、Web Push の購読へ配信する（JB-04）。
   * 1 回の実行で配信を試みる通知は、設定の上限まで（購読ごとの配信は、設定の並列数まで同時に行う）。
   * `deadline`（ジョブの時間の予算）に達したら、新しい通知には進まない。残りは、次の周期で、古い順に配信する。
   */
  deliverPending(options?: { readonly deadline?: Deadline }): Promise<DeliveryRunSummary>;
}

export interface NotificationServiceDeps {
  readonly notifications: NotificationRepository;
  /** 状態の変化の履歴（通知の経過・回復日時の導出に使う。ADR-0019 の D-42）。 */
  readonly evaluations: Pick<EvaluationRepository, 'listStatusChanges'>;
  readonly pushSubscriptions: PushSubscriptionRepository;
  /** メモの入力者の表示名（現在のユーザー名）の解決に使う（SC-07-7）。 */
  readonly users: Pick<UserRepository, 'list'>;
  /** Web Push の宛先（通知のハウスを閲覧できる利用者）。 */
  readonly recipients: NotificationRecipients;
  readonly webPush: NotifierPort;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
  readonly settings: AppSettings['notification'];
  readonly logger: Logger;
}

/** 通知を、API の一覧の項目にする。 */
function toNotificationItem(
  notification: Notification,
  isRead: boolean,
  memoCount: number,
): NotificationListResponse['items'][number] {
  return {
    notificationId: notification.notificationId,
    kind: notification.kind,
    ...omitUndefined({
      viewpointId: notification.viewpointId,
      equipmentId: notification.equipmentId,
      sourceId: notification.sourceId,
      status: notification.status,
      horizon: notification.horizon,
      failedEquipmentIds: notification.failedEquipmentIds,
      failedEquipmentCount: notification.failedEquipmentCount,
    }),
    message: notification.message,
    createdAt: notification.createdAt,
    readState: isRead ? 'READ' : 'UNREAD',
    memoCount,
  };
}

/** 通知に持たせる、失敗した設備（重複を除き、先頭の上限まで。総数も持つ）。設備がなければ、項目を持たせない。 */
function failedEquipmentFields(
  equipmentIds: readonly EquipmentId[] | undefined,
): Pick<Notification, 'failedEquipmentIds' | 'failedEquipmentCount'> {
  const unique = [...new Set(equipmentIds ?? [])];
  if (unique.length === 0) {
    return {};
  }
  return {
    failedEquipmentIds: unique.slice(0, MAX_NOTIFICATION_FAILED_EQUIPMENT),
    failedEquipmentCount: unique.length,
  };
}

/**
 * 通知の経過・回復日時に使う履歴の評価の種類。「現在」を持つ観点の、評価の種類を持つ通知は、その評価の種類（ADR-0033）。
 * ほか（「現在」を持たない観点・評価の種類を持たない以前の通知）は、undefined（最終ステータスの履歴）。
 */
function historyHorizonOf(
  viewpointId: ViewpointId,
  horizon: Horizon | undefined,
): Horizon | undefined {
  return isKeyViewpoint(viewpointId) ? horizon : undefined;
}

/** 配列の各要素を、同時に最大 `limit` 件まで処理する。結果は、入力と同じ順序。 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index] as T);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker()),
  );
  return results;
}

export function createNotificationService(deps: NotificationServiceDeps): NotificationService {
  const {
    notifications,
    evaluations,
    pushSubscriptions,
    users,
    recipients,
    webPush,
    clock,
    ids,
    settings,
    logger,
  } = deps;

  /** 通知を閲覧できるか（範囲外・ハウスなしは、全設備を閲覧できない利用者には、存在しない）。 */
  async function findVisible(
    notificationId: NotificationId,
    scope: EquipmentScope,
  ): Promise<Notification | undefined> {
    const notification = await notifications.get(notificationId);
    return notification !== undefined && canViewFacility(scope, notification.facilityId)
      ? notification
      : undefined;
  }

  /** 通知の内容を作る（保存はしない）。 */
  function build(
    fields: Omit<Notification, 'notificationId' | 'createdAt' | 'deliveries'>,
  ): Notification {
    const createdAt = clock.now().toISOString();
    return {
      ...fields,
      notificationId: NotificationIdSchema.parse(ids.next()),
      createdAt,
      deliveries: [
        { channel: 'IN_APP', result: 'SUCCESS', attempts: 1, updatedAt: createdAt },
        { channel: 'WEB_PUSH', result: 'PENDING', attempts: 0, updatedAt: createdAt },
      ],
    };
  }

  /** 通知を作って保存する（抑制の判断はしない）。 */
  async function create(
    fields: Omit<Notification, 'notificationId' | 'createdAt' | 'deliveries'>,
  ): Promise<Notification> {
    const notification = build(fields);
    await notifications.add(notification);
    logger.info('通知を作成しました', { kind: notification.kind, dedupKey: notification.dedupKey });
    return notification;
  }

  /**
   * 通知を作る。同じ鍵の通知が、抑制の期間内にあれば、作らず null を返す（連携の期限切れ。D-38。取り込みの失敗・停止は、失敗の項目で判定する）。
   * 判定と作成は、リポジトリが、鍵ごとに原子的に行う（手動の評価とジョブが重なっても、重複しない）。
   */
  async function createIfNotSuppressed(
    fields: Omit<Notification, 'notificationId' | 'createdAt' | 'deliveries'>,
  ): Promise<Notification | null> {
    const notification = build(fields);
    const added = await notifications.addUnlessSuppressed(
      notification,
      suppressionWindowStart(new Date(notification.createdAt), settings.suppressionMinutes),
    );
    if (!added) {
      return null;
    }
    logger.info('通知を作成しました', { kind: notification.kind, dedupKey: notification.dedupKey });
    return notification;
  }

  /** 購読 1 件への、1 回の配信。結果を、購読ごとの状態にして返す（購読が無効なら、購読を無効にして、断念する）。 */
  async function attemptDelivery(
    notification: Notification,
    entry: WebPushDelivery,
    subscription: PushSubscriptionRecord,
    now: Date,
  ): Promise<{ entry: WebPushDelivery; outcome: 'DELIVERED' | 'FAILED' | 'GONE' | 'ABANDONED' }> {
    const attempts = entry.attempts + 1;
    const updatedAt = now.toISOString();
    try {
      const outcome = await withTimeout(
        () =>
          webPush.deliver(notification, subscription, {
            ttlSeconds: webPushTtlSeconds(
              notification.createdAt,
              now,
              settings.webPushExpiryMinutes,
            ),
          }),
        settings.ioTimeoutMs,
        'Web Push の配信',
      );
      if (outcome === 'SUBSCRIPTION_GONE') {
        await pushSubscriptions.deactivate(subscription.subscriptionId);
        return {
          entry: {
            subscriptionId: entry.subscriptionId,
            result: 'ABANDONED',
            attempts,
            updatedAt,
            errorMessage: '購読が無効になりました',
          },
          outcome: 'GONE',
        };
      }
      return {
        entry: { subscriptionId: entry.subscriptionId, result: 'SUCCESS', attempts, updatedAt },
        outcome: 'DELIVERED',
      };
    } catch (error) {
      const errorMessage =
        error instanceof NotificationDeliveryError
          ? error.message
          : error instanceof OperationTimeoutError
            ? '配信がタイムアウトしました'
            : '配信に失敗しました';
      // 理由（HTTP の状態コード・設定の不足など）は、運用で原因を切り分けるために残す。メッセージは、秘密情報・宛先を含まない
      logger.warn('Web Push の配信に失敗しました', {
        notificationId: notification.notificationId,
        attempts,
        reason: errorMessage,
      });
      if (error instanceof NotificationDeliveryError && !error.retryable) {
        // 再送しても成功しない失敗（本文が大きすぎる等）は、その購読の配信を断念する。購読は無効にしない
        return {
          entry: {
            subscriptionId: entry.subscriptionId,
            result: 'ABANDONED',
            attempts,
            updatedAt,
            errorMessage,
          },
          outcome: 'ABANDONED',
        };
      }
      const delayMinutes = webPushRetryDelayMinutes(
        attempts,
        settings.webPushRetryBaseMinutes,
        settings.webPushRetryMaxMinutes,
      );
      return {
        entry: {
          subscriptionId: entry.subscriptionId,
          result: 'FAILURE',
          attempts,
          nextAttemptAt: new Date(now.getTime() + delayMinutes * MS_PER_MINUTE).toISOString(),
          updatedAt,
          errorMessage,
        },
        outcome: 'FAILED',
      };
    }
  }

  const abandon = (entry: WebPushDelivery, errorMessage: string, now: Date): WebPushDelivery => ({
    subscriptionId: entry.subscriptionId,
    result: 'ABANDONED',
    attempts: entry.attempts,
    updatedAt: now.toISOString(),
    errorMessage,
  });

  /**
   * ページ内の状態変化の通知の、経過・回復日時を導出する（ADR-0019 の D-42。新しい保存はない）。
   * 同じ観点・設備の次の通知は、ページより新しい通知も含めて探す（ページ内で最も古い通知より新しい、状態変化の通知を、1 回で読む）。
   * 「現在」を持つ観点の、評価の種類を持つ通知は、その評価の種類の履歴と、同じ評価の種類の次の通知までで求める（ADR-0033）。
   * ほかの通知（「現在」を持たない観点・以前の通知）は、最終ステータスの履歴で求める。
   * 状態の変化の履歴は、観点・設備（・評価の種類）の組ごとに、1 回だけ読む。
   */
  async function progressOfPage(
    page: readonly Notification[],
  ): Promise<ReadonlyMap<string, NotificationProgress | null>> {
    const targets = page.filter(
      (notification) =>
        notification.kind === 'STATUS_CHANGE' &&
        notification.equipmentId !== undefined &&
        notification.viewpointId !== undefined,
    );
    const result = new Map<string, NotificationProgress | null>();
    if (targets.length === 0) {
      return result;
    }
    const oldest = Math.min(...targets.map((notification) => Date.parse(notification.createdAt)));
    const newer = await notifications.listStatusChangeTimes(new Date(oldest));
    const pairKey = (equipmentId: string, viewpointId: string, horizon: Horizon | undefined) =>
      `${equipmentId}#${viewpointId}#${horizon ?? ''}`;
    const histories = new Map<string, Promise<StatusChangeEntry[]>>();
    const now = clock.now();
    await Promise.all(
      targets.map(async (notification) => {
        const equipmentId = notification.equipmentId;
        const viewpointId = notification.viewpointId;
        if (equipmentId === undefined || viewpointId === undefined) {
          return;
        }
        const horizon = historyHorizonOf(viewpointId, notification.horizon);
        const key = pairKey(equipmentId, viewpointId, horizon);
        let history = histories.get(key);
        if (history === undefined) {
          history = evaluations.listStatusChanges(equipmentId, viewpointId, horizon);
          histories.set(key, history);
        }
        // 同じ観点・設備（・評価の種類）の、次の通知（この通知より新しい通知のうち、最も古いもの）
        const createdAt = Date.parse(notification.createdAt);
        const next = newer.find(
          (time) =>
            time.equipmentId === equipmentId &&
            time.viewpointId === viewpointId &&
            (horizon === undefined || time.horizon === horizon) &&
            Date.parse(time.createdAt) > createdAt,
        );
        result.set(
          notification.notificationId,
          buildNotificationProgress({
            history: await history,
            notifiedAt: new Date(createdAt),
            nextNotifiedAt: next === undefined ? null : new Date(next.createdAt),
            now,
          }),
        );
      }),
    );
    return result;
  }

  return {
    notifyStatusChange(input) {
      const viewpointName = findViewpointMeta(input.viewpointId)?.name ?? input.viewpointId;
      return create({
        kind: 'STATUS_CHANGE',
        viewpointId: input.viewpointId,
        equipmentId: input.equipment.equipmentId,
        // 閲覧範囲のハウス（作成時に固定する。ハウス自身は、その ID）
        facilityId: input.equipment.facilityId ?? input.equipment.equipmentId,
        status: input.status,
        // 経過・回復日時を、この評価の履歴から求めるため（ADR-0033）
        horizon: input.horizon,
        message: buildStatusChangeMessage({
          viewpointName,
          equipmentName: input.equipment.name,
          status: input.status,
          horizon: input.horizon,
          basisStale: input.basisStale,
          diagnosticMessage: input.diagnosticMessage,
          criteriaChange: input.criteriaChange,
        }),
        dedupKey: buildStatusChangeDedupKey(
          input.viewpointId,
          input.equipment.equipmentId,
          input.status,
        ),
      });
    },

    async notifyIngestionFailure(input) {
      const dedupKey = buildIngestionFailureDedupKey(input.sourceId, input.situation);
      const known = await notifications.getIngestionFailureKeys(dedupKey);
      const added = newIngestionFailureKeys(known, input.failureKeys);
      if (added.length === 0) {
        return null;
      }
      const created = await create({
        kind: 'INGESTION_FAILURE',
        sourceId: input.sourceId,
        ...failedEquipmentFields(input.equipmentIds),
        message: buildIngestionFailureMessage(input.sourceName, input.reason, input.situation),
        dedupKey,
      });
      // 通知を作ってから、項目を記録する（通知の作成に失敗したら、記録せず、次の実行で、同じ失敗として再試行する）
      await notifications.setIngestionFailureKeys(dedupKey, [...known, ...added]);
      return created;
    },

    async clearRecoveredIngestionFailures(input) {
      const dedupKey = buildIngestionFailureDedupKey(input.sourceId, input.situation);
      const known = await notifications.getIngestionFailureKeys(dedupKey);
      if (known.length === 0) {
        return;
      }
      const remaining = remainingIngestionFailureKeys(
        known,
        input.activeKeys,
        input.covers ?? (() => true),
      );
      if (remaining.length !== known.length) {
        await notifications.setIngestionFailureKeys(dedupKey, remaining);
      }
    },

    notifyFederationExpired(input) {
      return createIfNotSuppressed({
        kind: 'FEDERATION_EXPIRED',
        message: buildFederationExpiredMessage(input.expiryDays),
        dedupKey: buildFederationExpiredDedupKey(),
      });
    },

    async list(userId, query, scope = ALL_EQUIPMENT) {
      const filter: NotificationListFilter = omitUndefined({
        kind: query.kind,
        readState: query.readState,
        facilityIds: facilityIdsOf(scope),
      });
      const page = await notifications.list(userId, filter, {
        limit: query.limit,
        cursor: query.cursor,
      });
      const progress = await progressOfPage(page.items.map(({ notification }) => notification));
      // メモの件数は、ページ内の通知を、まとめて読む（1 回）
      const memoCounts = await notifications.memoCounts(
        page.items.map(({ notification }) => notification.notificationId),
      );
      return {
        items: page.items.map(({ notification, isRead }) => ({
          ...toNotificationItem(
            notification,
            isRead,
            memoCounts.get(notification.notificationId) ?? 0,
          ),
          ...(progress.has(notification.notificationId)
            ? { progress: progress.get(notification.notificationId) ?? null }
            : {}),
        })),
        nextCursor: page.nextCursor,
        asOf: clock.now().toISOString(),
      };
    },

    async addMemo(notificationId, enteredBy, input, scope = ALL_EQUIPMENT) {
      if ((await findVisible(notificationId, scope)) === undefined) {
        return undefined;
      }
      // 件数の上限（目安）。件数の取得と追記は、原子的ではないため、同時の追記で、数件超えうる
      const existingCount =
        (await notifications.memoCounts([notificationId])).get(notificationId) ?? 0;
      if (existingCount >= MAX_NOTIFICATION_MEMOS) {
        throw new AppError(
          'VALIDATION_ERROR',
          `この通知のメモは${String(MAX_NOTIFICATION_MEMOS)}件までです。`,
        );
      }
      // 表示名は、保存の前に引く（引けずに失敗しても、保存済みのメモに対して、エラーを返さないため）
      const enteredByName = (await loadUserNames(users))(enteredBy);
      const memo: NotificationMemo = {
        memoId: ids.next(),
        notificationId,
        enteredBy,
        body: input.body,
        createdAt: clock.now().toISOString(),
      };
      await notifications.addMemo(memo);
      logger.info('通知のメモを追記しました', { notificationId });
      return { ...memo, ...omitUndefined({ enteredByName }) };
    },

    async listMemos(notificationId, scope = ALL_EQUIPMENT) {
      if ((await findVisible(notificationId, scope)) === undefined) {
        return undefined;
      }
      const memos = await notifications.listMemos(notificationId);
      // 入力者の表示名（現在のユーザー名）。メモがないときは、利用者の一覧を読まない
      const nameOf = memos.length === 0 ? undefined : await loadUserNames(users);
      return memos.map((memo) => ({
        ...memo,
        ...omitUndefined({ enteredByName: nameOf?.(memo.enteredBy) }),
      }));
    },

    unreadCount(userId, range, scope = ALL_EQUIPMENT) {
      const facilityIds = facilityIdsOf(scope);
      if (range === undefined || (range.kind === undefined && range.until === undefined)) {
        return notifications.unreadCount(userId, facilityIds);
      }
      return notifications.countUnread(
        userId,
        omitUndefined({ kind: range.kind, until: range.until, facilityIds }),
      );
    },
    async markRead(notificationId, userId, scope = ALL_EQUIPMENT) {
      if ((await findVisible(notificationId, scope)) === undefined) {
        return false;
      }
      return notifications.markRead(notificationId, userId, clock.now());
    },
    markAllRead: (userId, filter, scope = ALL_EQUIPMENT) =>
      notifications.markAllRead(
        userId,
        omitUndefined({ ...filter, facilityIds: facilityIdsOf(scope) }),
        clock.now(),
      ),

    async deliverPending(options) {
      // 古い通知から配信する（上限・期限で残した通知が、次の周期で先頭になる）
      const pending = [...(await notifications.listUndelivered())].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );
      const deadline = options?.deadline;
      let delivered = 0;
      let failed = 0;
      let processed = 0;
      // 配信を試みた通知の数（待機中・断念だけの通知は、数えない。待機中の通知が先頭に溜まっても、新しい通知が止まらないように）
      let attempted = 0;
      // 購読は、1回の実行につき1度だけ取得する。配信で無効になった購読（SUBSCRIPTION_GONE）は、以降の通知の配信先から除く
      let subscriptions = await pushSubscriptions.listActive();
      for (const notification of pending) {
        const now = clock.now();
        // 配信 1 回の最長（タイムアウト）の間に、期限を過ぎる見込みなら、新しい通知には進まない
        if (
          attempted >= settings.deliveryBatchLimit ||
          isDeadlineReached(deadline, now.getTime() + settings.ioTimeoutMs)
        ) {
          break;
        }
        processed += 1;
        const legacyWebPush = notification.deliveries.find(
          (delivery) => delivery.channel === 'WEB_PUSH',
        );
        // 配信の対象は、最初の配信の実行時点の、有効な購読。購読ごとの状態を持たない以前の形式の失敗は、配信せずに、終了させる
        const isLegacyFailure =
          notification.webPushDeliveries === undefined && legacyWebPush?.result === 'FAILURE';
        // 配信の宛先は、通知のハウスを閲覧できる利用者の購読だけ（ハウスに属さない通知は、全設備を閲覧できる利用者だけ）
        const allowed =
          notification.webPushDeliveries === undefined && !isLegacyFailure
            ? await recipients.recipientsOf(notification.facilityId)
            : undefined;
        const current: readonly WebPushDelivery[] =
          notification.webPushDeliveries ??
          (isLegacyFailure
            ? []
            : subscriptions
                .filter((subscription) => allowed?.has(subscription.userId) === true)
                .map((subscription) => ({
                  subscriptionId: subscription.subscriptionId,
                  result: 'PENDING' as const,
                  attempts: 0,
                  updatedAt: now.toISOString(),
                })));
        const expired = isWebPushExpired(
          notification.createdAt,
          now,
          settings.webPushExpiryMinutes,
        );
        const active = new Map(
          subscriptions.map((subscription) => [subscription.subscriptionId, subscription]),
        );
        const updated: WebPushDelivery[] = [];
        const tasks: {
          index: number;
          entry: WebPushDelivery;
          subscription: PushSubscriptionRecord;
        }[] = [];
        for (const entry of current) {
          if (entry.result === 'SUCCESS' || entry.result === 'ABANDONED') {
            updated.push(entry);
            continue;
          }
          const subscription = active.get(entry.subscriptionId);
          if (expired) {
            updated.push(
              abandon(
                entry,
                `配信の期限（${String(settings.webPushExpiryMinutes)} 分）を過ぎたため、断念しました`,
                now,
              ),
            );
          } else if (subscription === undefined) {
            updated.push(abandon(entry, '購読が無効になりました', now));
          } else if (
            entry.result === 'FAILURE' &&
            Date.parse(entry.nextAttemptAt ?? '') > now.getTime()
          ) {
            // 次の試行の日時の前は、再送しない
            updated.push(entry);
          } else {
            // 配信は、購読ごとに、並列（上限つき）で行う。結果は、元の位置に入れる
            tasks.push({ index: updated.length, entry, subscription });
            updated.push(entry);
          }
        }
        if (tasks.length > 0) {
          attempted += 1;
          const attempts = await mapWithConcurrency(
            tasks,
            settings.deliveryConcurrency,
            ({ entry, subscription }) => attemptDelivery(notification, entry, subscription, now),
          );
          attempts.forEach((attempt, taskIndex) => {
            const task = tasks[taskIndex];
            if (task === undefined) {
              return;
            }
            updated[task.index] = attempt.entry;
            if (attempt.outcome === 'DELIVERED') {
              delivered += 1;
            } else if (attempt.outcome === 'FAILED' || attempt.outcome === 'ABANDONED') {
              // 再送しない断念（413 など）も、配信の失敗として数える。購読が無効になった GONE は、失敗に数えない
              failed += 1;
            } else {
              subscriptions = subscriptions.filter(
                (item) => item.subscriptionId !== task.entry.subscriptionId,
              );
            }
          });
        }
        // まとめの状態（画面内の通知は、別。配信が未完了の間は PENDING）。以前の形式の失敗は、失敗のまま終了させる
        const summary = isLegacyFailure
          ? { result: 'FAILURE' as const, attempts: legacyWebPush.attempts }
          : summarizeWebPushDeliveries(updated);
        await notifications.update({
          ...notification,
          webPushDeliveries: updated,
          deliveries: [
            ...notification.deliveries.filter((delivery) => delivery.channel !== 'WEB_PUSH'),
            {
              channel: 'WEB_PUSH',
              result: summary.result,
              attempts: summary.attempts,
              updatedAt: now.toISOString(),
              ...omitUndefined({
                errorMessage: isLegacyFailure ? legacyWebPush.errorMessage : summary.errorMessage,
              }),
            },
          ],
        });
      }
      if (processed < pending.length) {
        // 上限・期限で残した通知は、次の周期で配信する（欠落ではない）
        logger.info('配信を次の周期に回した通知があります', {
          deferred: pending.length - processed,
          processed,
        });
      }
      return { notificationsProcessed: processed, delivered, failed };
    },
  };
}
