/**
 * 介入記録のユースケース（UC-25・UC-26。FR-10。ADR-0036）。
 * 入力 → 検証 → 保存 → 変更履歴。修正・削除は、論理削除を基本とする。権限・閲覧範囲・変更履歴は、手動入力と同じ扱い。
 * 介入記録は、評価の入力にしない（保存・修正・削除で、評価・通知を更新しない）。
 * 記録者は、変更履歴にだけ残し、応答（一覧・集計）には含めない。
 * 登録・修正・削除のたびに、介入記録の最新の状態を、記録の保存と同じ不可分な書き込みで、連携キューに積む
 * （農業情報基盤へ送る。記録者・メモは含めない。削除は、削除済みの状態で送る。ADR-0024 7 章）。
 */

import { DEFAULT_PERIOD_DAYS, type PeriodDays } from '@smart-farm/shared/constants/status';
import { AppError, validationError } from '@smart-farm/shared/errors';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import type { AuditTargetType } from '@smart-farm/shared/schemas/audit';
import type { EquipmentId, NotificationId, UserId } from '@smart-farm/shared/schemas/common';
import {
  validateIntervention,
  type Intervention,
  type InterventionInput,
  type InterventionKind,
  type InterventionWorkType,
} from '@smart-farm/shared/schemas/intervention';
import {
  InterventionViewSchema,
  type InterventionListResponse,
  type InterventionSummaryResponse,
  type InterventionView,
} from '@smart-farm/shared/schemas/intervention-api';
import { JST_OFFSET_MINUTES } from '@smart-farm/shared/time';
import { interventionFederationPayload } from '../../domain/federation-payload.ts';
import { planBuckets } from '../../domain/evaluation/series.ts';
import { summarizeInterventions } from '../../domain/intervention-summary.ts';
import {
  ALL_EQUIPMENT,
  canViewEquipment,
  canViewFacility,
  type EquipmentScope,
} from '../access/facility-scope.ts';
import { createAuditRecorder } from '../audit/audit-recorder.ts';
import type { AuditService } from '../audit/audit-service.ts';
import {
  EQUIPMENT_NOT_FOUND_MESSAGE,
  requireActiveEquipment,
} from '../equipment/require-active-equipment.ts';
import { resolveEvaluationScope } from '../evaluation/scope.ts';
import type { FederationItemPreparer } from '../federation/federation-service.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { IdGeneratorPort } from '../ports/id-generator-port.ts';
import type { InterventionFilter, Repositories } from '../ports/repositories.ts';

const INTERVENTION_TARGET_TYPE = 'intervention' satisfies AuditTargetType;
const INTERVENTION_NOT_FOUND_MESSAGE = '介入記録が見つかりません。';
const NOTIFICATION_NOT_FOUND_MESSAGE = '通知が見つかりません。';
/** 通知の作成日時を、同時に読む件数（集計）。 */
const NOTIFICATION_READ_CHUNK = 25;

/** 一覧・集計の絞り込み（共通）。 */
export interface InterventionCommonQuery {
  /** 設備（ハウスを指定すると、配下のロボット・センサーを含む）。 */
  readonly equipmentId?: EquipmentId | undefined;
  readonly kind?: InterventionKind | undefined;
  readonly workType?: InterventionWorkType | undefined;
  /** true なら、通知つきの記録だけ。false なら、通知のない記録だけ。 */
  readonly hasNotification?: boolean | undefined;
  /** 閲覧範囲（省略は全設備）。 */
  readonly scope?: EquipmentScope | undefined;
}

export interface InterventionListQuery extends InterventionCommonQuery {
  /** 紐づく通知。指定すると、その通知に紐づく記録をすべて返す（ページ送りなし）。 */
  readonly notificationId?: NotificationId | undefined;
  readonly from?: Date | undefined;
  readonly to?: Date | undefined;
  readonly limit: number;
  readonly cursor?: string | undefined;
}

export interface InterventionSummaryQuery extends InterventionCommonQuery {
  /** 期間（日。1 は直近 24 時間）。省略は、既定の期間。 */
  readonly periodDays?: PeriodDays | undefined;
}

/**
 * 閲覧範囲（`scope`。省略は全設備）: 範囲外の設備への記録・範囲外の設備の記録の修正・削除・範囲外の設備への付け替えは、存在しないもの
 * （NOT_FOUND）。一覧・集計は、範囲内の設備の記録だけ。範囲内の記録は、他人の記録にも、修正・削除できる（ADR-0036 D-5）。
 * 通知を指定するときは、設備は通知の設備と同じ（違えば VALIDATION_ERROR）。通知がない・範囲外の通知は NOT_FOUND。
 * 対象の設備を 1 つに決められない通知（複数の設備にまたがる取り込みの失敗・連携の期限切れなど）には、紐づけられない（VALIDATION_ERROR）。
 */
export interface InterventionService {
  create(
    input: InterventionInput,
    actor: UserId,
    scope?: EquipmentScope,
  ): Promise<InterventionView>;
  update(
    interventionId: string,
    input: InterventionInput,
    actor: UserId,
    scope?: EquipmentScope,
  ): Promise<InterventionView>;
  /** 論理削除する。存在しない（削除済みを含む）場合は NOT_FOUND。応答は、削除済みの記録。 */
  delete(interventionId: string, actor: UserId, scope?: EquipmentScope): Promise<InterventionView>;
  list(query: InterventionListQuery): Promise<InterventionListResponse>;
  summary(query: InterventionSummaryQuery): Promise<InterventionSummaryResponse>;
}

export interface InterventionServiceDeps {
  readonly repositories: Pick<Repositories, 'interventions' | 'equipment' | 'notifications'>;
  readonly audit: AuditService;
  /** 連携キューに積む項目を作る（記録と、1 回の不可分な書き込みで保存するため。書くのは、記録の保存）。 */
  readonly federationItems: FederationItemPreparer;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
}

/** 応答に出す形（記録者を除く）。 */
export function toInterventionView(intervention: Intervention): InterventionView {
  // スキーマが、記録者（定義にない項目）を落とす
  return InterventionViewSchema.parse(intervention);
}

export function createInterventionService(deps: InterventionServiceDeps): InterventionService {
  const { repositories, audit, clock, ids, federationItems: federationItemPreparer } = deps;
  const auditLog = createAuditRecorder(audit, INTERVENTION_TARGET_TYPE);

  function assertInScope(scope: EquipmentScope, equipmentId: EquipmentId): void {
    if (!canViewEquipment(scope, equipmentId)) {
      throw new AppError('NOT_FOUND', EQUIPMENT_NOT_FOUND_MESSAGE);
    }
  }

  /** 入力の、項目間の検証（型・範囲は、入口のスキーマで検証済み）。 */
  function assertValid(input: InterventionInput): void {
    const fields = validateIntervention(input, clock.now());
    if (fields.length > 0) {
      throw validationError(fields);
    }
  }

  /**
   * 開始・終了の日時を、ミリ秒つきの標準の形（`toISOString()`）にそろえる（保存・並び・期間の判定は、日時の文字列の順で扱うため）。
   * 検証の後に呼ぶ。
   */
  function withNormalizedTimes(input: InterventionInput): InterventionInput {
    return {
      ...input,
      startedAt: new Date(input.startedAt).toISOString(),
      endedAt: new Date(input.endedAt).toISOString(),
    };
  }

  /** 記録の保存（連携キューに積む項目も、同じ不可分な書き込みで保存する）。 */
  async function commitIntervention(intervention: Intervention): Promise<void> {
    const federationItems = await federationItemPreparer.prepare({
      targetType: 'INTERVENTION',
      targetRef: `intervention#${intervention.interventionId}`,
      payload: interventionFederationPayload(intervention),
    });
    await repositories.interventions.save(intervention, federationItems);
  }

  /** 関連する通知の確認（なければ、何もしない）。通知の設備と、記録の設備は、同じでなければならない。 */
  async function assertNotificationFits(
    input: InterventionInput,
    scope: EquipmentScope,
  ): Promise<void> {
    if (input.notificationId === undefined) {
      return;
    }
    const notification = await repositories.notifications.get(input.notificationId);
    // 範囲外の通知は、存在しないものとして扱う
    if (notification === undefined || !canViewFacility(scope, notification.facilityId)) {
      throw new AppError('NOT_FOUND', NOTIFICATION_NOT_FOUND_MESSAGE);
    }
    // 対象の設備を 1 つに決められない通知（複数の設備にまたがる取り込みの失敗・連携の期限切れなど）には、紐づけない
    if (notification.equipmentId === undefined) {
      throw validationError([
        {
          name: 'notificationId',
          message:
            'この通知には、介入を紐づけられません（対象の設備を 1 つに決められない通知です）。',
        },
      ]);
    }
    if (notification.equipmentId !== input.equipmentId) {
      throw validationError([
        { name: 'equipmentId', message: '設備は、関連する通知の設備と同じにしてください。' },
      ]);
    }
  }

  /** 記録の取得。範囲外の設備・削除済みの記録・削除中の設備の記録は、存在しないものとして扱う（設備の有無を漏らさない）。 */
  async function findIntervention(
    interventionId: string,
    scope: EquipmentScope,
  ): Promise<Intervention> {
    const found = await repositories.interventions.get(interventionId);
    if (found === undefined || found.isDeleted || !canViewEquipment(scope, found.equipmentId)) {
      throw new AppError('NOT_FOUND', INTERVENTION_NOT_FOUND_MESSAGE);
    }
    const equipment = await repositories.equipment.get(found.equipmentId);
    if (equipment === undefined || equipment.isDeleted) {
      throw new AppError('NOT_FOUND', INTERVENTION_NOT_FOUND_MESSAGE);
    }
    return found;
  }

  /**
   * 絞り込みの設備（閲覧範囲・指定した設備〔ハウスは配下を含む〕・削除されていない設備）。
   * 全設備が対象で、絞り込みがなければ、undefined（制限しない）。
   */
  async function targetEquipmentIds(
    query: InterventionCommonQuery,
  ): Promise<readonly EquipmentId[] | undefined> {
    const scope = query.scope ?? ALL_EQUIPMENT;
    if (query.equipmentId !== undefined) {
      assertInScope(scope, query.equipmentId);
    }
    const all = await repositories.equipment.list({ includeDeleted: true });
    const active = all.filter((equipment) => !equipment.isDeleted);
    if (scope.kind === 'all' && query.equipmentId === undefined && active.length === all.length) {
      return undefined;
    }
    const target =
      query.equipmentId === undefined
        ? undefined
        : all.find((equipment) => equipment.equipmentId === query.equipmentId);
    const targetIds =
      query.equipmentId === undefined
        ? undefined
        : new Set<EquipmentId>(
            target === undefined
              ? [query.equipmentId]
              : resolveEvaluationScope(target, all).equipmentIds,
          );
    return active
      .map((equipment) => equipment.equipmentId)
      .filter(
        (equipmentId) =>
          canViewEquipment(scope, equipmentId) &&
          (targetIds === undefined || targetIds.has(equipmentId)),
      );
  }

  function commonFilter(
    query: InterventionCommonQuery,
    equipmentIds: readonly EquipmentId[] | undefined,
  ): InterventionFilter {
    return omitUndefined({
      equipmentIds,
      kind: query.kind,
      workType: query.workType,
      hasNotification: query.hasNotification,
    });
  }

  /** 通知の作成日時（検知から着手までの時間）。読めない通知（削除済みなど）は、含めない。 */
  async function notificationCreatedAtOf(
    interventions: readonly Intervention[],
  ): Promise<Map<NotificationId, string>> {
    const notificationIds = [
      ...new Set(
        interventions.flatMap((intervention) =>
          intervention.notificationId === undefined ? [] : [intervention.notificationId],
        ),
      ),
    ];
    const createdAt = new Map<NotificationId, string>();
    for (let index = 0; index < notificationIds.length; index += NOTIFICATION_READ_CHUNK) {
      const chunk = notificationIds.slice(index, index + NOTIFICATION_READ_CHUNK);
      const found = await Promise.all(chunk.map((id) => repositories.notifications.get(id)));
      for (const notification of found) {
        if (notification !== undefined) {
          createdAt.set(notification.notificationId, notification.createdAt);
        }
      }
    }
    return createdAt;
  }

  return {
    async create(rawInput, actor, scope = ALL_EQUIPMENT) {
      assertValid(rawInput);
      const input = withNormalizedTimes(rawInput);
      assertInScope(scope, input.equipmentId);
      await requireActiveEquipment(repositories.equipment, input.equipmentId);
      await assertNotificationFits(input, scope);

      const now = clock.now().toISOString();
      const intervention: Intervention = {
        ...input,
        interventionId: ids.next(),
        recordedBy: actor,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
      };
      await commitIntervention(intervention);
      await auditLog.created(intervention.interventionId, actor, intervention);
      return toInterventionView(intervention);
    },

    async update(interventionId, rawInput, actor, scope = ALL_EQUIPMENT) {
      const before = await findIntervention(interventionId, scope);
      assertValid(rawInput);
      const input = withNormalizedTimes(rawInput);
      assertInScope(scope, input.equipmentId);
      await requireActiveEquipment(repositories.equipment, input.equipmentId);
      await assertNotificationFits(input, scope);

      // 記録者・作成日時は、変えない（他の人が、修正してもよい）
      const intervention: Intervention = {
        ...input,
        interventionId,
        recordedBy: before.recordedBy,
        createdAt: before.createdAt,
        updatedAt: clock.now().toISOString(),
        isDeleted: false,
      };
      await commitIntervention(intervention);
      await auditLog.updated(interventionId, actor, before, intervention);
      return toInterventionView(intervention);
    },

    async delete(interventionId, actor, scope = ALL_EQUIPMENT) {
      const before = await findIntervention(interventionId, scope);
      const deleted: Intervention = {
        ...before,
        isDeleted: true,
        updatedAt: clock.now().toISOString(),
      };
      await commitIntervention(deleted);
      await auditLog.deleted(interventionId, actor, before);
      return toInterventionView(deleted);
    },

    async list(query) {
      const equipmentIds = await targetEquipmentIds(query);
      const filter: InterventionFilter = {
        ...commonFilter(query, equipmentIds),
        ...omitUndefined({ from: query.from, to: query.to }),
      };
      if (query.notificationId !== undefined) {
        // 通知に紐づく記録（通知の行の表示。件数は、わずか）。すべて返す
        const linked =
          (await repositories.interventions.listByNotifications([query.notificationId])).get(
            query.notificationId,
          ) ?? [];
        const allowed = equipmentIds === undefined ? undefined : new Set(equipmentIds);
        const items = linked.filter(
          (intervention) =>
            !intervention.isDeleted &&
            (allowed === undefined || allowed.has(intervention.equipmentId)) &&
            (query.kind === undefined || intervention.kind === query.kind) &&
            (query.workType === undefined || intervention.workType === query.workType) &&
            (query.from === undefined ||
              Date.parse(intervention.startedAt) >= query.from.getTime()) &&
            (query.to === undefined || Date.parse(intervention.startedAt) <= query.to.getTime()),
        );
        return { items: items.map(toInterventionView), nextCursor: null };
      }
      const page = await repositories.interventions.list(filter, {
        limit: query.limit,
        cursor: query.cursor,
      });
      return { items: page.items.map(toInterventionView), nextCursor: page.nextCursor };
    },

    async summary(query) {
      const periodDays = query.periodDays ?? DEFAULT_PERIOD_DAYS;
      const equipmentIds = await targetEquipmentIds(query);
      // 推移の区間は、ダッシュボードの推移と同じ（24 時間は 1 時間ごと、それ以外は日本時間の暦日ごと）
      const plan = planBuckets(clock.now(), 'LONG', periodDays, JST_OFFSET_MINUTES);
      const from = plan.starts[0] ?? clock.now();
      const interventions = await repositories.interventions.listAll({
        ...commonFilter(query, equipmentIds),
        from,
      });
      return summarizeInterventions({
        interventions,
        notificationCreatedAt: await notificationCreatedAtOf(interventions),
        period: { days: periodDays, bucket: plan.bucket, from: from.toISOString() },
        bucketStarts: plan.starts,
      });
    },
  };
}
