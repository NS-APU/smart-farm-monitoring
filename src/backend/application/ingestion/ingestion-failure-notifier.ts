/**
 * 取り込みの失敗の通知と、回復した項目の消去（UC-24。D-38）。
 * 通知・消去の失敗は、取り込みの結果に影響させず、ログに残す。取り込みの流れと、停止検知の両方が使う。
 */

import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import type { NotificationService } from '../notification/notification-service.ts';
import type { Logger } from '../ports/logger-port.ts';
import { errorLogFields } from '../error-fields.ts';
import { sourceDisplayName } from './ingestion-settings.ts';

export interface FailureNotifier {
  readonly notifyFailureSafely: (
    source: IngestionSource,
    reason: string,
    failureKeys: readonly string[],
    equipmentIds?: readonly EquipmentId[],
  ) => Promise<void>;
  readonly clearRecoveredFailuresSafely: (
    source: IngestionSource,
    activeKeys: ReadonlySet<string>,
    covers: (key: string) => boolean,
    situation?: 'FAILURE' | 'STOPPED',
  ) => Promise<void>;
}

/** 取り込みの失敗の通知と、回復した項目の消去（どちらも、失敗を取り込みの結果に影響させない）。 */
export function createFailureNotifier(deps: {
  readonly notifications: NotificationService;
  readonly logger: Logger;
}): FailureNotifier {
  const { notifications, logger } = deps;

  /**
   * 取り込み失敗を通知する。通知の失敗は、取り込みの結果に影響させない（ログに残す）。
   * `failureKeys` は、いま失敗している項目（同じ項目が続く間は、再通知しない。D-38）。
   * `equipmentIds` は、失敗した設備（通知に持たせ、画面が、ハウス・設備の名称を示す）。取り込み元全体の失敗は、取得の対象だった設備。
   */
  async function notifyFailureSafely(
    source: IngestionSource,
    reason: string,
    failureKeys: readonly string[],
    equipmentIds: readonly EquipmentId[] = [],
  ): Promise<void> {
    try {
      await notifications.notifyIngestionFailure({
        sourceId: source.sourceId,
        sourceName: sourceDisplayName(source.sourceId),
        reason,
        failureKeys,
        equipmentIds,
      });
    } catch (error) {
      logger.error('取り込み失敗の通知に失敗しました', {
        sourceId: source.sourceId,
        ...errorLogFields(error),
      });
    }
  }

  /** 回復した失敗の項目を、記録から消す（回復のあとの失敗を、新しい出来事として通知するため）。失敗は、取り込みの結果に影響させない。 */
  async function clearRecoveredFailuresSafely(
    source: IngestionSource,
    activeKeys: ReadonlySet<string>,
    covers: (key: string) => boolean,
    situation: 'FAILURE' | 'STOPPED' = 'FAILURE',
  ): Promise<void> {
    try {
      await notifications.clearRecoveredIngestionFailures({
        sourceId: source.sourceId,
        situation,
        activeKeys,
        covers,
      });
    } catch (error) {
      logger.error('回復した取り込み失敗の記録の更新に失敗しました', {
        sourceId: source.sourceId,
        ...errorLogFields(error),
      });
    }
  }

  return { notifyFailureSafely, clearRecoveredFailuresSafely };
}
