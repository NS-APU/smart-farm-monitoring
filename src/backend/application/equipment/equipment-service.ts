/**
 * 設備管理のユースケース（UC-12。FR-2）。ハウス → ロボット／センサーの階層を保持する。
 * 登録・変更・削除は、変更履歴に記録し、評価に反映する（評価の単位が変わるため）。
 * 設備を削除すると、設備は、すぐに削除済みになり（画面・評価・取り込みから外れる）、設備のデータは、ジョブ（JB-05）が削除する
 * （equipment-deletion-service.ts。D-28）。ハウスは、配下のロボット・センサーも削除する。
 */

import { conflictError, validationError } from '@smart-farm/shared/errors';
import type {
  EquipmentId,
  EvaluationWriteResponse,
  EvaluationWriteState,
  UserId,
} from '@smart-farm/shared/schemas/common';
import type {
  Equipment,
  EquipmentCreateRequest,
  EquipmentIngestionSettingsUpdate,
  EquipmentSaveResponse,
  EquipmentTreeResponse,
  EquipmentUpdateRequest,
} from '@smart-farm/shared/schemas/equipment';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import type { AuditTargetType } from '@smart-farm/shared/schemas/audit';
import { equipmentFederationPayload } from '../../domain/federation-payload.ts';
import type { AuditService } from '../audit/audit-service.ts';
import type { FederationService } from '../federation/federation-service.ts';
import type { EquipmentConnections } from '../ingestion/equipment-connections.ts';
import type { EquipmentDeletionService } from './equipment-deletion-service.ts';
import { requireActiveEquipment } from './require-active-equipment.ts';
import type { EvaluationService } from '../evaluation/evaluation-service.ts';
import type { EvaluationOnWrite } from '../evaluation/evaluation-on-write.ts';
import { reevaluateAllOnWrite } from '../evaluation/reevaluate-safely.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { Logger } from '../ports/logger-port.ts';
import type { EquipmentRepository, SettingsRepository } from '../ports/repositories.ts';
import { recordDeletedExternalIds } from './deleted-external-ids.ts';

const EQUIPMENT_TARGET_TYPE = 'equipment' satisfies AuditTargetType;

export interface EquipmentService {
  /** ハウス → ロボット／センサーの階層（論理削除を除く）。 */
  getTree(): Promise<EquipmentTreeResponse>;
  /** 登録する。応答に、評価の状態を含める（`deferred` では `DEFERRED`。ADR-0014）。 */
  create(input: EquipmentCreateRequest, actor: UserId): Promise<EquipmentSaveResponse>;
  update(
    equipmentId: EquipmentId,
    input: EquipmentUpdateRequest,
    actor: UserId,
  ): Promise<EquipmentSaveResponse>;
  /**
   * 設備ごとの取り込みの設定（ファイルパス・取得間隔・自動取り込みの有効／無効）を、まとめて置き換える（接続設定のダイアログ。ADR-0031）。
   * ロボット・センサーだけ（ハウスは検証エラー）。名前・ハウスなどは変えず、連携には積まない。
   */
  updateIngestionSettings(
    equipmentId: EquipmentId,
    input: EquipmentIngestionSettingsUpdate,
    actor: UserId,
  ): Promise<EquipmentSaveResponse>;
  /**
   * 削除する（ハウスは、配下も）。設備を削除済みにして、データの削除を、ジョブへ依頼する。存在しない（削除済みを含む）場合は NOT_FOUND。
   * 評価の状態を返す。
   */
  delete(equipmentId: EquipmentId, actor: UserId): Promise<EvaluationWriteResponse>;
}

export interface EquipmentServiceDeps {
  readonly equipment: EquipmentRepository;
  /** 削除した設備のデータ上の識別子を残す。 */
  readonly settings: SettingsRepository;
  /** 設備の名前・ID を、連携キューに積む（登録・修正のとき。ADR-0024）。 */
  readonly federation: Pick<FederationService, 'enqueue'>;
  /** 設備のデータの削除を依頼する（D-28）。 */
  readonly deletion: Pick<EquipmentDeletionService, 'request' | 'isDeleting'>;
  /** 設備を削除したとき、その設備ごとの接続を削除する（ADR-0026。省略は、何もしない）。 */
  readonly equipmentConnections?: Pick<EquipmentConnections, 'remove'>;
  readonly audit: AuditService;
  readonly evaluation: EvaluationService;
  /** 変更の後の評価を、応答の前に行うか（`deferred` は、定期の評価〔JB-02〕に任せる。ADR-0014）。 */
  readonly evaluationOnWrite: EvaluationOnWrite;
  readonly clock: ClockPort;
  readonly logger: Logger;
}

function byCreation(left: Equipment, right: Equipment): number {
  return (
    left.createdAt.localeCompare(right.createdAt) ||
    left.equipmentId.localeCompare(right.equipmentId)
  );
}

export function createEquipmentService(deps: EquipmentServiceDeps): EquipmentService {
  const { equipment: repository, audit, evaluation, evaluationOnWrite, clock, logger } = deps;
  const settingsRepository = deps.settings;

  /** 設備の名前・ID を、連携キューに積む（D-35）。削除のときは、積まない（基盤のデータは、削除しない。D-28）。 */
  const enqueueFederation = (equipment: Equipment): Promise<void> =>
    deps.federation.enqueue({
      targetType: 'EQUIPMENT',
      targetRef: `equipment#${equipment.equipmentId}`,
      payload: equipmentFederationPayload(equipment, clock.now().toISOString()),
    });

  const findActive = (equipmentId: EquipmentId): Promise<Equipment> =>
    requireActiveEquipment(repository, equipmentId);

  /** 親のハウスが、登録済み（削除されていない）のハウスであることを確認する。 */
  async function assertFacility(facilityId: EquipmentId): Promise<void> {
    const facility = await repository.get(facilityId);
    if (facility?.equipmentType !== 'FACILITY' || facility.isDeleted) {
      throw validationError([{ name: 'facilityId', message: '親のハウスが見つかりません。' }]);
    }
  }

  /** データ上の識別子（externalId）は、同じ種別の設備の中で一意。取り込みの照合には使わない（設備は、ファイルのパスで決める）。 */
  async function assertExternalIdUnique(
    equipmentType: Equipment['equipmentType'],
    externalId: string | undefined,
    ownId: EquipmentId | undefined,
  ): Promise<void> {
    if (externalId === undefined) {
      return;
    }
    const duplicated = (await repository.list()).some(
      (other) =>
        other.equipmentType === equipmentType &&
        other.externalId === externalId &&
        other.equipmentId !== ownId,
    );
    if (duplicated) {
      throw conflictError('externalId', '同じデータ上の識別子がすでに登録されています。');
    }
  }

  /**
   * ファイルのパス（sourceFilePath）は、すべての設備（ロボット・センサーの種別を問わず）の中で一意
   * （1 設備 = 1 ファイル。ファイルの中に設備の識別子を持たず、パスで設備を決めるため。ADR-0023）。削除済みは、一覧に含まれないため、数えない。
   */
  async function assertSourceFilePathUnique(
    sourceFilePath: string | undefined,
    ownId: EquipmentId | undefined,
  ): Promise<void> {
    if (sourceFilePath === undefined) {
      return;
    }
    const duplicated = (await repository.list()).some(
      (other) => other.sourceFilePath === sourceFilePath && other.equipmentId !== ownId,
    );
    if (duplicated) {
      throw conflictError('sourceFilePath', '同じファイルパスがすでに登録されています。');
    }
  }

  /** 評価の更新（`deferred` では、しない）。失敗しても、設備の保存の結果には影響させない。 */
  const reevaluate = (): Promise<EvaluationWriteState> =>
    reevaluateAllOnWrite(
      evaluationOnWrite,
      evaluation,
      logger,
      'EQUIPMENT_CHANGE',
      '設備の変更後の評価に失敗しました',
    );

  return {
    async getTree() {
      const all = await repository.list();
      const facilities = all.filter((item) => item.equipmentType === 'FACILITY').sort(byCreation);
      return {
        facilities: facilities.map((facility) => ({
          facility,
          children: all.filter((item) => item.facilityId === facility.equipmentId).sort(byCreation),
        })),
      };
    },

    async create(input, actor) {
      // 登録中の設備と、削除中（データの削除が終わっていない）の設備と同じ識別子は、重複として扱う。削除が終わった設備の識別子は、再登録できる（D-28）
      if (await deps.deletion.isDeleting(input.equipmentId)) {
        throw conflictError(
          'equipmentId',
          '同じ設備IDの設備を削除しています。削除が終わってから登録してください',
        );
      }
      if ((await repository.get(input.equipmentId)) !== undefined) {
        throw conflictError('equipmentId', '同じ設備IDがすでに登録されています。');
      }
      if (input.facilityId !== undefined) {
        await assertFacility(input.facilityId);
      }
      await assertExternalIdUnique(input.equipmentType, input.externalId, undefined);
      await assertSourceFilePathUnique(input.sourceFilePath, undefined);
      const created: Equipment = {
        equipmentId: input.equipmentId,
        equipmentType: input.equipmentType,
        name: input.name,
        ...omitUndefined({
          facilityId: input.facilityId,
          externalId: input.externalId,
          sourceFilePath: input.sourceFilePath,
          intervalMinutes: input.intervalMinutes,
          autoIngestEnabled: input.autoIngestEnabled,
        }),
        isDeleted: false,
        createdAt: clock.now().toISOString(),
      };
      await repository.save(created);
      await audit.record({
        operation: 'CREATE',
        targetType: EQUIPMENT_TARGET_TYPE,
        targetId: created.equipmentId,
        actor,
        after: created,
      });
      await enqueueFederation(created);
      return { ...created, evaluation: await reevaluate() };
    },

    async update(equipmentId, input, actor) {
      const before = await findActive(equipmentId);
      if (before.equipmentType === 'FACILITY' && input.facilityId !== undefined) {
        throw validationError([{ name: 'facilityId', message: 'ハウスは親を持てません。' }]);
      }
      if (before.equipmentType === 'FACILITY' && input.sourceFilePath !== undefined) {
        throw validationError([
          {
            name: 'sourceFilePath',
            message: 'ファイルパスは、ロボット・センサーだけに指定できます。',
          },
        ]);
      }
      if (before.equipmentType === 'FACILITY' && input.intervalMinutes !== undefined) {
        throw validationError([
          {
            name: 'intervalMinutes',
            message: '取得間隔は、ロボット・センサーだけに指定できます。',
          },
        ]);
      }
      if (before.equipmentType === 'FACILITY' && input.autoIngestEnabled !== undefined) {
        throw validationError([
          {
            name: 'autoIngestEnabled',
            message: '自動取り込みの設定は、ロボット・センサーだけに指定できます。',
          },
        ]);
      }
      const facilityId =
        before.equipmentType === 'FACILITY' ? undefined : (input.facilityId ?? before.facilityId);
      if (facilityId !== undefined) {
        await assertFacility(facilityId);
      }
      await assertExternalIdUnique(before.equipmentType, input.externalId, equipmentId);
      await assertSourceFilePathUnique(input.sourceFilePath, equipmentId);
      const updated: Equipment = {
        equipmentId: before.equipmentId,
        equipmentType: before.equipmentType,
        name: input.name,
        ...omitUndefined({
          facilityId,
          externalId: input.externalId,
          sourceFilePath: input.sourceFilePath,
          intervalMinutes: input.intervalMinutes,
          // 省略は、いまの設定のまま
          autoIngestEnabled: input.autoIngestEnabled ?? before.autoIngestEnabled,
        }),
        isDeleted: false,
        createdAt: before.createdAt,
      };
      await repository.save(updated);
      await audit.record({
        operation: 'UPDATE',
        targetType: EQUIPMENT_TARGET_TYPE,
        targetId: equipmentId,
        actor,
        before,
        after: updated,
      });
      // 名称・ハウスが変わったときだけ、連携する（取得間隔・ファイルパスなど、連携しない項目だけの修正では、積まない）
      if (updated.name !== before.name || updated.facilityId !== before.facilityId) {
        await enqueueFederation(updated);
      }
      return { ...updated, evaluation: await reevaluate() };
    },

    async updateIngestionSettings(equipmentId, input, actor) {
      const before = await findActive(equipmentId);
      if (before.equipmentType === 'FACILITY') {
        throw validationError([
          {
            name: 'equipmentId',
            message: '取り込みの設定は、ロボット・センサーだけに設定できます。',
          },
        ]);
      }
      await assertSourceFilePathUnique(input.sourceFilePath, equipmentId);
      const updated: Equipment = {
        equipmentId: before.equipmentId,
        equipmentType: before.equipmentType,
        name: before.name,
        ...omitUndefined({
          facilityId: before.facilityId,
          externalId: before.externalId,
          sourceFilePath: input.sourceFilePath,
          intervalMinutes: input.intervalMinutes,
        }),
        autoIngestEnabled: input.autoIngestEnabled,
        isDeleted: false,
        createdAt: before.createdAt,
      };
      await repository.save(updated);
      await audit.record({
        operation: 'UPDATE',
        targetType: EQUIPMENT_TARGET_TYPE,
        targetId: equipmentId,
        actor,
        before,
        after: updated,
      });
      return { ...updated, evaluation: await reevaluate() };
    },

    async delete(equipmentId, actor) {
      const target = await findActive(equipmentId);
      const children =
        target.equipmentType === 'FACILITY'
          ? (await repository.list()).filter((item) => item.facilityId === equipmentId)
          : [];
      // 取り込みで、削除済みの設備のレコードを、別に数えるため、データ上の識別子を残す（設備の記録が消えても、判定できる）
      await recordDeletedExternalIds(settingsRepository, [target, ...children], clock.now());
      for (const equipment of [target, ...children]) {
        await repository.save({ ...equipment, isDeleted: true });
        // 設備ごとの接続も、削除する（認証情報は、データの削除のジョブが、削除する。D-28）
        await deps.equipmentConnections?.remove(equipment.equipmentId);
        await audit.record({
          operation: 'DELETE',
          targetType: EQUIPMENT_TARGET_TYPE,
          targetId: equipment.equipmentId,
          actor,
          before: equipment,
        });
      }
      // 設備のデータの削除は、ジョブ（JB-05）が行う（削除が終わるまで、設備の記録は、削除済みで残る）
      await deps.deletion.request(target, children, actor);
      return { evaluation: await reevaluate() };
    },
  };
}
