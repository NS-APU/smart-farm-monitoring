/**
 * データ取得の停止の検知と通知（V-018。無音の停止の検知。ADR-0016 の D-12、ADR-0019 の D-38）。
 */

import { MIN_STALE_THRESHOLD_MINUTES } from '@smart-farm/shared/constants/status';
import { staleThresholdMinutesOf, type Equipment } from '@smart-farm/shared/schemas/equipment';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import { ingestionFailureKey } from '../../domain/notification-rules.ts';
import type { NotificationService } from '../notification/notification-service.ts';
import type { Logger } from '../ports/logger-port.ts';
import type { Repositories } from '../ports/repositories.ts';
import { errorLogFields } from '../error-fields.ts';
import type { AppSettings } from '../settings.ts';
import { isAutoIngestionTarget } from './auto-target.ts';
import type { FailureNotifier } from './ingestion-failure-notifier.ts';
import { sourceDisplayName, type IngestionSettings } from './ingestion-settings.ts';

/** 通知に載せる設備の名前の数（それを超えた分は、「ほか N 件」）。 */
const STOPPED_NAMES_SHOWN = 3;

/** 止まった設備の名前（先頭の 3 つ。残りは「ほか N 件」）。 */
function stoppedEquipmentNames(stopped: readonly Equipment[]): string {
  const shown = stopped.slice(0, STOPPED_NAMES_SHOWN).map((item) => `「${item.name}」`);
  const rest = stopped.length - shown.length;
  return rest > 0 ? `${shown.join('')}ほか ${String(rest)} 件` : shown.join('');
}
export interface StopDetectorDeps {
  readonly repositories: Pick<Repositories, 'equipment' | 'observations'>;
  readonly ingestionSettings: IngestionSettings;
  readonly notifications: NotificationService;
  readonly settings: Pick<
    AppSettings['ingestion'],
    'stopNotificationEnabled' | 'stopAfterIntervals'
  >;
  readonly failureNotifier: FailureNotifier;
  readonly logger: Logger;
}

export function createStopDetector(
  deps: StopDetectorDeps,
): (now: Date, equipmentRead?: Promise<Equipment[]>) => Promise<void> {
  const { repositories, ingestionSettings, notifications, settings, failureNotifier, logger } =
    deps;

  /**
   * 新しいデータが届かなくなった設備を、「データ取得の停止」として通知する（V-018。無音の停止の検知）。
   * 取り込みは、ファイルが0件でも成功になるため、設備ごとの基準（その設備の取得間隔 × 基準の倍数、最低 3 分。
   * ADR-0016 の D-12）を超えて、新しいデータ（自動取り込みの受信）がない設備を、停止とみなす。一度もデータを取り込んでいない
   * 設備（未取得）は、対象外。通知は、取り込み元ごとに 1 件で、止まった設備の名前をまとめる（重複の抑制は、取り込み元ごと）。
   * 暫定仕様（ADR-0016 の D-12、ADR-0019 の D-38）。環境変数 INGESTION_STOP_NOTIFICATION_ENABLED で、無効にできる。
   * `equipmentRead` は、取り込みの判定で、すでに読み始めた設備の一覧（読めなかった失敗は、取り込みの失敗として、伝え済み）。
   */
  async function notifyStoppedSources(
    now: Date,
    equipmentRead?: Promise<Equipment[]>,
  ): Promise<void> {
    if (!settings.stopNotificationEnabled) {
      return;
    }
    let equipment: Equipment[];
    try {
      equipment = await (equipmentRead ?? repositories.equipment.list());
    } catch (error) {
      if (equipmentRead === undefined) {
        throw error;
      }
      return;
    }
    // 自動取り込みの対象でない設備（取得先がない・自動取り込みが無効。手動のみの運用）は、対象にしない
    const targets = equipment.filter((item) => !item.isDeleted && isAutoIngestionTarget(item));
    const receivedAt = await repositories.observations.receivedAtByEquipment(
      targets.map((item) => item.equipmentId),
      { autoImportOnly: true },
    );
    for (const source of await ingestionSettings.listSources()) {
      const stopped = targets
        .filter((item) => {
          const received = receivedAt.get(item.equipmentId);
          const thresholdMinutes = staleThresholdMinutesOf(item, settings.stopAfterIntervals);
          return (
            item.equipmentType === source.kind &&
            received !== undefined &&
            thresholdMinutes !== undefined &&
            now.getTime() - received.getTime() > thresholdMinutes * MS_PER_MINUTE
          );
        })
        .sort((left, right) => left.equipmentId.localeCompare(right.equipmentId));
      // 停止している設備の項目。いま停止していない設備の項目は、回復（新しいデータが届いた）とみなして消す（D-38）
      const activeKeys = new Set(
        stopped.map((item) => ingestionFailureKey.stoppedEquipment(item.equipmentId)),
      );
      if (stopped.length > 0) {
        try {
          await notifications.notifyIngestionFailure({
            sourceId: source.sourceId,
            sourceName: sourceDisplayName(source.sourceId),
            reason: `${stoppedEquipmentNames(stopped)}で、設備ごとの基準（取得間隔 × ${String(settings.stopAfterIntervals)}、最低 ${String(MIN_STALE_THRESHOLD_MINUTES)} 分）を超えて、新しいデータが届いていません。ロボット・センサーとファイルの出力を確認してください`,
            situation: 'STOPPED',
            failureKeys: [...activeKeys],
            equipmentIds: stopped.map((item) => item.equipmentId),
          });
        } catch (error) {
          logger.error('データ取得の停止の通知に失敗しました', {
            sourceId: source.sourceId,
            ...errorLogFields(error),
          });
        }
      }
      await failureNotifier.clearRecoveredFailuresSafely(source, activeKeys, () => true, 'STOPPED');
    }
  }

  return notifyStoppedSources;
}
