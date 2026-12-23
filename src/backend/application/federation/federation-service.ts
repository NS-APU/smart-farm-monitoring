/**
 * 農業情報基盤との連携のユースケース（UC-11。JB-03。ADR-0004）。
 * 連携対象は連携キュー（アウトボックス）に積み、連携ジョブが非同期に送る。
 * 農業情報基盤の停止中は「保留」にし、他の機能は影響を受けない（FR-8.2, NFR-2.1）。
 * 結果（成功・失敗・保留）は、項目ごとに記録する（FR-8.3）。一部の項目だけが受け付けられなかったときは、その項目だけを失敗にする。復旧後は、送信に成功したら、溜まった保留・失敗の項目の
 * 次の試行を、すぐ（今）に戻して、積んだ順に送る（1 回の成功につき、最大でバッチの件数。ADR-0016 の D-06、ADR-0024 5 章）。
 * 積んでから破棄の期限（設定値。既定 30 日）を過ぎても送れていない項目は、送らずに破棄し（状態「期限切れ」）、
 * 連携のログに記録して、通知する（ADR-0016 の D-06）。期限は、次の試行の日時が来た項目を取り出したときに確かめる。
 * 観測値が多いファイルは、1 項目の大きさの上限（約 400 KB）に収まるよう、複数の項目に分けて積む。
 */

import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { FederationItem, FederationLog } from '@smart-farm/shared/schemas/ingestion';
import { MS_PER_DAY, MS_PER_MINUTE } from '@smart-farm/shared/time';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { errorLogFields } from '../error-fields.ts';
import {
  equipmentFederationPayload,
  equipmentIdsOfPayload,
  splitObservationPayload,
} from '../../domain/federation-payload.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import { FederationUnavailableError, type FederationPort } from '../ports/federation-port.ts';
import type { IdGeneratorPort } from '../ports/id-generator-port.ts';
import type { NotificationService } from '../notification/notification-service.ts';
import type { Logger } from '../ports/logger-port.ts';
import type { EquipmentRepository, FederationRepository } from '../ports/repositories.ts';
import type { AppSettings } from '../settings.ts';
import { OperationTimeoutError, withTimeout } from '../with-timeout.ts';

/** 1 項目の送信の結果（保留・失敗では、記録に残す文言）。 */
interface Outcome {
  readonly result: 'SENT' | 'FAILED' | 'HELD';
  readonly message?: string;
}

export interface FederationRunSummary {
  readonly sent: number;
  readonly failed: number;
  readonly held: number;
  /** 破棄の期限を過ぎて、破棄した項目の数。 */
  readonly expired: number;
}

/** 連携キューに積むデータ（積む項目の元）。 */
export interface FederationEnqueueInput {
  targetType: FederationItem['targetType'];
  targetRef: string;
  payload: Record<string, unknown>;
}

/**
 * 連携キューに積む項目を、作るだけで、書かない（ハウスの決定・項目の識別子の採番・大きいデータの分割は、`enqueue` と同じ）。
 * ほかのデータと、1 回の不可分な書き込みで積みたいとき、その書き込みに渡す。
 */
export interface FederationItemPreparer {
  /** `lookup` は、設備の取得の結果（呼び出し元がすでに設備を読んでいれば、渡して、読み直さない）。 */
  prepare(input: FederationEnqueueInput, lookup?: EquipmentLookup): Promise<FederationItem[]>;
}

/** 設備の取得の結果（見つからない設備は undefined）。ID → 設備。1 回の積む操作の間だけ使い、操作をまたいで保たない。 */
export type EquipmentLookup = Map<string, Equipment | undefined>;

export interface FederationItemPreparerDeps {
  /** 送るデータの設備から、ハウスを決める。 */
  readonly equipment: Pick<EquipmentRepository, 'get'>;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
}

/**
 * 送るデータの設備が属するハウス（ハウス自身はその ID。見つからない設備・設備を特定できないデータは、なし）。
 * 同じ設備は、`lookup` に保った結果を使い、読み直さない（1 つの観測値のデータが複数の項目に分かれても、設備ごとに 1 回）。
 */
async function facilityIdsOf(
  equipment: Pick<EquipmentRepository, 'get'>,
  payload: Record<string, unknown>,
  lookup: EquipmentLookup,
): Promise<string[]> {
  const facilityIds = new Set<string>();
  for (const equipmentId of equipmentIdsOfPayload(payload)) {
    if (!lookup.has(equipmentId)) {
      lookup.set(equipmentId, await equipment.get(toEquipmentId(equipmentId)));
    }
    const found = lookup.get(equipmentId);
    if (found !== undefined) {
      facilityIds.add(found.facilityId ?? found.equipmentId);
    }
  }
  return [...facilityIds];
}

export function createFederationItemPreparer(
  deps: FederationItemPreparerDeps,
): FederationItemPreparer {
  const { equipment, clock, ids } = deps;
  return {
    async prepare(input, lookup = new Map()) {
      const now = clock.now().toISOString();
      const prepared: FederationItem[] = [];
      // 観測値が多いファイルは、1 項目の大きさの上限（約 400 KB）を超えないよう、複数の項目に分ける
      for (const part of splitObservationPayload(input.targetRef, input.payload)) {
        const facilityIds = await facilityIdsOf(equipment, part.payload, lookup);
        prepared.push({
          federationItemId: ids.next(),
          targetType: input.targetType,
          targetRef: part.targetRef,
          payload: part.payload,
          status: 'PENDING',
          attempts: 0,
          enqueuedAt: now,
          updatedAt: now,
          nextAttemptAt: now,
          ...(facilityIds.length > 0 ? { facilityIds } : {}),
        });
      }
      return prepared;
    },
  };
}

export interface FederationService {
  enqueue(input: FederationEnqueueInput): Promise<void>;
  /** 送信してよい項目を、まとめて送る（JB-03）。 */
  runPending(): Promise<FederationRunSummary>;
  /**
   * 設備（削除済みを除く）の名前・ID を、すべて連携キューに積む（連携を設定した初回。ADR-0024）。
   * 設備の登録・修正のときは、設備のサービスが、その設備だけを積む。積んだ件数を返す。
   */
  enqueueAllEquipment(): Promise<number>;
}

export interface FederationServiceDeps {
  readonly federation: FederationRepository;
  /** 送るデータの設備から、ハウスを決める。 */
  readonly equipment: Pick<EquipmentRepository, 'get' | 'list'>;
  readonly notifications: Pick<NotificationService, 'notifyFederationExpired'>;
  readonly port: FederationPort;
  readonly clock: ClockPort;
  readonly ids: IdGeneratorPort;
  readonly settings: AppSettings['federation'];
  readonly logger: Logger;
}

export function createFederationService(deps: FederationServiceDeps): FederationService {
  const { federation, equipment, notifications, port, clock, ids, settings, logger } = deps;
  const preparer = createFederationItemPreparer({ equipment, clock, ids });

  /**
   * 連携キューに積む。`lookup` は、設備の取得の結果（呼び出し元がすでに設備を読んでいれば、渡して、読み直さない）。
   * 公開の `enqueue` と `enqueueAllEquipment` の両方から使う（`this` に依存しない）。
   */
  async function enqueueItems(
    input: Parameters<FederationService['enqueue']>[0],
    lookup: EquipmentLookup = new Map(),
  ): Promise<void> {
    for (const item of await preparer.prepare(input, lookup)) {
      await federation.enqueue(item);
    }
  }

  /** 項目の、ハウスごとの数（ハウスを持たない項目は、数えない）。ハウスの ID の順。 */
  function facilityCountsOf(
    items: readonly FederationItem[],
  ): NonNullable<FederationLog['facilities']> {
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const facilityId of item.facilityIds ?? []) {
        counts.set(facilityId, (counts.get(facilityId) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([facilityId, itemCount]) => ({ facilityId, itemCount }));
  }

  /** ハウスの内訳が 1 つ以上あるときだけ、ログに付ける。 */
  function withFacilities(items: readonly FederationItem[]): Pick<FederationLog, 'facilities'> {
    const facilities = facilityCountsOf(items);
    return facilities.length > 0 ? { facilities } : {};
  }

  function nextAttemptAfter(now: Date, attempts: number): string {
    // 間隔を広げながら再試行する（停止が長い場合に負荷・ログを増やさない。architecture.md 5.3）
    const delayMinutes = Math.min(
      settings.retryMaxDelayMinutes,
      settings.retryBaseDelayMinutes * 2 ** Math.max(0, attempts - 1),
    );
    return new Date(now.getTime() + delayMinutes * MS_PER_MINUTE).toISOString();
  }

  /** 積んでから、破棄の期限を過ぎているか（ちょうど期限の日数は、過ぎていない）。 */
  function isExpired(item: FederationItem, now: Date): boolean {
    return now.getTime() - Date.parse(item.enqueuedAt) > settings.expiryDays * MS_PER_DAY;
  }

  /**
   * 期限を過ぎた項目を、破棄する（状態「期限切れ」。内容（payload）は消す）。連携のログに「期限切れ」で記録して、通知する。
   * 通知の失敗は、連携の処理に影響させない。破棄した件数を返す。
   */
  async function discardExpired(
    expiredItems: readonly FederationItem[],
    now: Date,
  ): Promise<number> {
    if (expiredItems.length === 0) {
      return 0;
    }
    const occurredAt = now.toISOString();
    const message = `連携の期限（${String(settings.expiryDays)} 日）を過ぎた項目を、破棄しました`;
    for (const item of expiredItems) {
      await federation.update({
        ...item,
        status: 'EXPIRED',
        payload: {},
        updatedAt: occurredAt,
        result: message,
      });
    }
    await federation.addLog({
      logId: ids.next(),
      occurredAt,
      result: 'EXPIRED',
      itemCount: expiredItems.length,
      message,
      ...withFacilities(expiredItems),
    });
    logger.warn(message, { itemCount: expiredItems.length, result: 'EXPIRED' });
    try {
      await notifications.notifyFederationExpired({ expiryDays: settings.expiryDays });
    } catch (error) {
      logger.warn('連携の期限切れの通知を作れませんでした', { ...errorLogFields(error) });
    }
    return expiredItems.length;
  }

  /**
   * 送信に成功したら、溜まった保留・失敗の項目の次の試行を、今に戻す（古い順に、バッチの件数まで。試行の回数は変えない）。
   * 今回の実行で送れなかった項目（excluded）は、戻さない（再試行の間隔を保つ。次の試行の日時が近いため、先頭に来る）。
   */
  async function releaseWaiting(now: Date, excluded: ReadonlySet<string>): Promise<void> {
    const listed = await federation.listWaiting(now, settings.batchSize + excluded.size);
    const waiting = listed
      .filter((item) => !excluded.has(item.federationItemId))
      .slice(0, settings.batchSize);
    const nextAttemptAt = now.toISOString();
    for (const item of waiting) {
      await federation.update({ ...item, nextAttemptAt });
    }
  }

  return {
    async enqueue(input) {
      await enqueueItems(input);
    },

    async enqueueAllEquipment() {
      const active = await equipment.list();
      // 読んだ設備を渡して、設備ごとの取得（往復）を省く
      const lookup: EquipmentLookup = new Map(active.map((item) => [item.equipmentId, item]));
      for (const item of active) {
        await enqueueItems(
          {
            targetType: 'EQUIPMENT',
            targetRef: `equipment#${item.equipmentId}`,
            payload: equipmentFederationPayload(item, clock.now().toISOString()),
          },
          lookup,
        );
      }
      return active.length;
    },

    async runPending() {
      const now = clock.now();
      const listed = await federation.listDue(now, settings.batchSize);
      const expired = await discardExpired(
        listed.filter((item) => isExpired(item, now)),
        now,
      );
      const due = listed.filter((item) => !isExpired(item, now));
      if (due.length === 0) {
        return { sent: 0, failed: 0, held: 0, expired };
      }

      const updatedAt = now.toISOString();
      // 項目ごとの結果。バッチ全体の失敗（例外）は、全項目に同じ結果を付ける
      const outcomes = new Map<string, Outcome>();
      try {
        const sendResult = await withTimeout(
          (signal) => port.send(due, { signal }),
          settings.ioTimeoutMs,
          '農業情報基盤への送信',
        );
        for (const item of due) {
          const failure = sendResult.failedItems.get(item.federationItemId);
          outcomes.set(
            item.federationItemId,
            failure === undefined
              ? { result: 'SENT' }
              : { result: failure.outcome, ...omitUndefined({ message: failure.message }) },
          );
        }
      } catch (error) {
        // 応答がない（タイムアウト）場合は、農業情報基盤が利用できないものとして、保留する
        const whole: Outcome =
          error instanceof FederationUnavailableError || error instanceof OperationTimeoutError
            ? { result: 'HELD', message: '農業情報基盤が利用できないため、連携を保留しました' }
            : { result: 'FAILED', message: '農業情報基盤への連携に失敗しました' };
        for (const item of due) {
          outcomes.set(item.federationItemId, whole);
        }
      }

      const groups: Record<Outcome['result'], FederationItem[]> = {
        SENT: [],
        FAILED: [],
        HELD: [],
      };
      const groupMessages: Partial<Record<Outcome['result'], string>> = {};
      for (const item of due) {
        const outcome = outcomes.get(item.federationItemId) ?? { result: 'SENT' as const };
        groups[outcome.result].push(item);
        if (outcome.message !== undefined) {
          groupMessages[outcome.result] ??= outcome.message;
        }
        const attempts = outcome.result === 'SENT' ? item.attempts : item.attempts + 1;
        const updated: FederationItem = {
          ...item,
          status: outcome.result,
          attempts,
          updatedAt,
          nextAttemptAt:
            outcome.result === 'SENT' ? item.nextAttemptAt : nextAttemptAfter(now, attempts),
          ...omitUndefined({ result: outcome.message }),
        };
        await federation.update(updated);
      }
      // 連携のログは、結果ごとに 1 件（全件が同じ結果なら、1 件）
      for (const result of ['SENT', 'FAILED', 'HELD'] as const) {
        const group = groups[result];
        if (group.length === 0) {
          continue;
        }
        const message = groupMessages[result];
        await federation.addLog({
          logId: ids.next(),
          occurredAt: updatedAt,
          result,
          itemCount: group.length,
          ...omitUndefined({ message }),
          ...withFacilities(group),
        });
        if (result !== 'SENT') {
          logger.warn(message ?? '農業情報基盤への連携が、一部の項目で成功しませんでした', {
            itemCount: group.length,
            result,
          });
        }
      }
      // 1 件でも送れたら、基盤は利用できる。溜まった項目を戻す（今回、送れなかった項目は、戻さない）
      if (groups.SENT.length > 0) {
        await releaseWaiting(
          now,
          new Set([...groups.FAILED, ...groups.HELD].map((item) => item.federationItemId)),
        );
      }
      return {
        sent: groups.SENT.length,
        failed: groups.FAILED.length,
        held: groups.HELD.length,
        expired,
      };
    },
  };
}
