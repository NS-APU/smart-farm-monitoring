/**
 * 判断基準の編集のユースケース（UC-19。FR-5.7、FR-5.8）。
 * 変更はシステム全体に適用し、変更済みであることを識別できるようにする（版・変更者・日時）。
 * 変更後は、現在の評価を更新する。過去の評価は、再計算せず保持する（暫定。dev_spec.md 4章 No.10）。
 * 変更の履歴（変更者・前後）は、変更履歴に残す。
 * 応答には、最終変更者の表示名（現在のユーザー名。保存しない）を付ける（SC-07-7）。
 */

import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { ConcurrencyConflictError, validationError } from '@smart-farm/shared/errors';
import type { EvaluationWriteState, UserId } from '@smart-farm/shared/schemas/common';
import type {
  CriteriaSaveResponse,
  CriteriaUpdateRequest,
  CriteriaView,
  ViewpointCriteria,
} from '@smart-farm/shared/schemas/criteria';
import type { AuditTargetType } from '@smart-farm/shared/schemas/audit';
import { getDefaultCriteria } from '@smart-farm/shared/constants/default-criteria';
import { findIndicatorViolations } from '@smart-farm/shared/criteria-indicators';
import { getViewpointDefinition } from '../../domain/evaluation/viewpoints/registry.ts';
import type { AuditService } from '../audit/audit-service.ts';
import { loadUserNames } from '../auth/user-display-names.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { Logger } from '../ports/logger-port.ts';
import type { CriteriaRepository, UserRepository } from '../ports/repositories.ts';
import type { CriteriaService } from './criteria-service.ts';
import type { EvaluationOnWrite } from './evaluation-on-write.ts';
import type { EvaluationService } from './evaluation-service.ts';
import { reevaluateAllOnWrite } from './reevaluate-safely.ts';

const CRITERIA_TARGET_TYPE = 'criteria' satisfies AuditTargetType;
const CUSTOM_VERSION_PATTERN = /^CUSTOM-(\d+)$/;

export interface CriteriaAdminService {
  /** 現在有効な判断基準（変更後があればそれ、なければ既定値）。 */
  get(viewpointId: ViewpointId): Promise<CriteriaView>;
  /** 更新する。応答に、評価の状態を含める（`deferred` では `DEFERRED`。ADR-0014）。 */
  update(
    viewpointId: ViewpointId,
    input: CriteriaUpdateRequest,
    actor: UserId,
    expectedVersion?: string,
  ): Promise<CriteriaSaveResponse>;
  /** 既定値へ戻す。応答に、評価の状態を含める。 */
  reset(
    viewpointId: ViewpointId,
    actor: UserId,
    expectedVersion?: string,
  ): Promise<CriteriaSaveResponse>;
}

export interface CriteriaAdminServiceDeps {
  readonly criteriaService: CriteriaService;
  readonly criteriaRepository: CriteriaRepository;
  /** 最終変更者の表示名（現在のユーザー名）の解決に使う。 */
  readonly users: Pick<UserRepository, 'list'>;
  readonly audit: AuditService;
  readonly evaluation: EvaluationService;
  /** 変更の後の評価を、応答の前に行うか（`deferred` は、定期の評価〔JB-02〕に任せる。ADR-0014）。 */
  readonly evaluationOnWrite: EvaluationOnWrite;
  readonly clock: ClockPort;
  readonly logger: Logger;
}

function nextVersion(current: string): string {
  const matched = CUSTOM_VERSION_PATTERN.exec(current);
  return `CUSTOM-${String(matched?.[1] === undefined ? 1 : Number(matched[1]) + 1)}`;
}

/** 保存済みの版（既定値のまま、保存がないときは、undefined）。保存の条件に使う。 */
function savedVersionOf(effective: ViewpointCriteria): string | undefined {
  return effective.isDefault ? undefined : effective.version;
}

/** 画面が読んだ版（If-Match の確認で使った版）と、いまの版が違えば、競合（409）。 */
function assertVersion(effective: ViewpointCriteria, expectedVersion: string | undefined): void {
  if (expectedVersion !== undefined && expectedVersion !== effective.version) {
    throw new ConcurrencyConflictError();
  }
}

export function createCriteriaAdminService(deps: CriteriaAdminServiceDeps): CriteriaAdminService {
  const {
    criteriaService,
    criteriaRepository,
    users,
    audit,
    evaluation,
    evaluationOnWrite,
    clock,
    logger,
  } = deps;

  /** 評価の更新（`deferred` では、しない）。失敗しても、判断基準の保存の結果には影響させない。 */
  const reevaluate = (): Promise<EvaluationWriteState> =>
    reevaluateAllOnWrite(
      evaluationOnWrite,
      evaluation,
      logger,
      'CRITERIA_CHANGE',
      '判断基準の変更後の評価に失敗しました',
    );

  /**
   * 応答には、ステータスコードでも判定する観点か（その指標は編集できない）と、最終変更者の表示名を加える。
   * 最終変更者がいない（既定値）ときは、利用者の一覧を読まない。削除済みの利用者は、表示名を出さない。
   */
  async function toView(value: ViewpointCriteria): Promise<CriteriaView> {
    const updatedByName =
      value.updatedBy === undefined ? undefined : (await loadUserNames(users))(value.updatedBy);
    return {
      ...value,
      usesStatusIndicator: getViewpointDefinition(value.viewpointId).usesStatusIndicator,
      ...omitUndefined({ updatedByName }),
    };
  }

  return {
    async get(viewpointId) {
      return toView(await criteriaService.getEffective(viewpointId));
    },

    async update(viewpointId, input, actor, expectedVersion) {
      const violations = findIndicatorViolations(viewpointId, input);
      if (violations.length > 0) {
        throw validationError(violations);
      }
      const before = await criteriaService.getEffective(viewpointId);
      assertVersion(before, expectedVersion);
      const updated: ViewpointCriteria = {
        viewpointId,
        criteria: input.criteria,
        version: nextVersion(before.version),
        isDefault: false,
        updatedAt: clock.now().toISOString(),
        updatedBy: actor,
      };
      // 読んだ版のままのときだけ保存する（同時の更新が入っていれば、409）
      await criteriaRepository.saveIf(updated, savedVersionOf(before));
      await audit.record({
        operation: 'UPDATE',
        targetType: CRITERIA_TARGET_TYPE,
        targetId: viewpointId,
        actor,
        before,
        after: updated,
      });
      const evaluationState = await reevaluate();
      return { ...(await toView(updated)), evaluation: evaluationState };
    },

    async reset(viewpointId, actor, expectedVersion) {
      const before = await criteriaService.getEffective(viewpointId);
      assertVersion(before, expectedVersion);
      await criteriaRepository.deleteIf(viewpointId, savedVersionOf(before));
      const restored = getDefaultCriteria(viewpointId);
      await audit.record({
        operation: 'UPDATE',
        targetType: CRITERIA_TARGET_TYPE,
        targetId: viewpointId,
        actor,
        before,
        after: restored,
      });
      const evaluationState = await reevaluate();
      return { ...(await toView(restored)), evaluation: evaluationState };
    },
  };
}
