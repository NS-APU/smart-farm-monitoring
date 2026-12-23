/**
 * 保存の後の評価の更新。失敗しても、保存した結果には影響させない（失敗はログに残す）。
 * 設備・ステータスコード・判断基準・手動入力の各サービスが共通で使う。
 */

import type { EquipmentId, EvaluationWriteState } from '@smart-farm/shared/schemas/common';
import type { ManualEntryEvaluationState } from '@smart-farm/shared/schemas/manual-entry';
import { errorLogFields } from '../error-fields.ts';
import type { Logger } from '../ports/logger-port.ts';
import { evaluationWriteStateOf, type EvaluationOnWrite } from './evaluation-on-write.ts';
import type { EvaluationService, EvaluationTrigger } from './evaluation-service.ts';

export async function reevaluateSafely(
  evaluation: Pick<EvaluationService, 'evaluateAll' | 'evaluateAffected'>,
  logger: Logger,
  trigger: EvaluationTrigger,
  failureMessage: string,
  /** データが変わった設備。指定すると、その設備と、それを含むハウスだけを評価する。省略すると、全設備。 */
  affected?: readonly EquipmentId[],
): Promise<void> {
  try {
    if (affected === undefined) {
      await evaluation.evaluateAll(trigger);
    } else {
      await evaluation.evaluateAffected(trigger, affected);
    }
  } catch (error) {
    logger.error(failureMessage, { ...errorLogFields(error) });
  }
}

/**
 * 設備・ステータスコード・判断基準の変更の後に、全設備の評価を更新する（ADR-0014）。
 * `deferred` では、評価を実行せず、定期の評価（JB-02）に任せる。応答の評価の状態を返す。
 */
export async function reevaluateAllOnWrite(
  evaluationOnWrite: EvaluationOnWrite,
  evaluation: Pick<EvaluationService, 'evaluateAll' | 'evaluateAffected'>,
  logger: Logger,
  trigger: EvaluationTrigger,
  failureMessage: string,
): Promise<EvaluationWriteState> {
  if (evaluationOnWrite === 'sync') {
    await reevaluateSafely(evaluation, logger, trigger, failureMessage);
  }
  return evaluationWriteStateOf(evaluationOnWrite);
}

/**
 * 手動入力の保存・修正・削除の後に、影響した設備の評価を更新する（ADR-0014）。応答の評価の状態を返す。
 * `sync`: 影響した設備と、それを含むハウスの全期間を評価する（`DONE`）。
 * `deferred`: 「現在」（短期の評価）だけを、直近 7 日の観測値で評価する（`CURRENT`）。全期間の評価は、データが増えると、応答が遅くなるため、
 * しない（「期間の評価」・状態の変化の処理は、定期の評価が行う）。「現在」の評価に失敗したときは、`DEFERRED`。
 * いずれも、失敗しても、保存の結果には影響させない（失敗はログに残す）。
 */
export async function reevaluateAffectedOnWrite(
  evaluationOnWrite: EvaluationOnWrite,
  evaluation: Pick<EvaluationService, 'evaluateAll' | 'evaluateAffected' | 'evaluateCurrent'>,
  logger: Logger,
  trigger: EvaluationTrigger,
  messages: { readonly failure: string; readonly currentFailure: string },
  affected: readonly EquipmentId[],
): Promise<ManualEntryEvaluationState> {
  if (evaluationOnWrite === 'deferred') {
    try {
      await evaluation.evaluateCurrent(trigger, affected);
      return 'CURRENT';
    } catch (error) {
      logger.error(messages.currentFailure, { ...errorLogFields(error) });
      return 'DEFERRED';
    }
  }
  await reevaluateSafely(evaluation, logger, trigger, messages.failure, affected);
  return evaluationWriteStateOf(evaluationOnWrite);
}
