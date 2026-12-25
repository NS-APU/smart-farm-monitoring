/**
 * シミュレーションの介入記録: シナリオの定義（scenario.ts の `interventions`）から、記録する時刻が来た定義を求め、介入記録の入力に直して、
 * 介入記録のサービス（通常の記録と同じ経路。検証・連携キュー・変更履歴）で記録する。
 * 時刻の扱い（計測日時と同じ方針）: 記録の日時は、**実際の時計**。終了 = 記録した回の時刻、開始 = 終了 − 作業の長さ（シナリオの `to − from`。分）。
 * 値（種別・作業内容・人数・待ち時間）は、シナリオの定義に従う。合成データだけ（実際の作業の記録ではない）。
 */

import type { EquipmentId, NotificationId, UserId } from '@smart-farm/shared/schemas/common';
import {
  validateIntervention,
  type InterventionInput,
} from '@smart-farm/shared/schemas/intervention';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { InterventionService } from '../intervention/intervention-service.ts';
import { DAY_MINUTES, minutesOf, type InterventionDefinition, type Scenario } from './scenario.ts';

/** 記録する時刻が来た定義（何日目のものか、の番号つき）。 */
export interface DueIntervention {
  readonly definition: InterventionDefinition;
  /** シナリオの何日目か（0 から）。 */
  readonly day: number;
}

/**
 * シナリオの時刻が `previousMinute`（含まない）から `minute`（含む）の間に、終了の時刻（`to`）が来た定義。一日を超える実行では、日ごとに 1 回。
 * 最初の回（`previousMinute` = `minute` = 開始）は、何も返さない。再開しても、同じ定義を 2 回記録しない。
 */
export function dueInterventions(
  scenario: Scenario,
  previousMinute: number,
  minute: number,
): DueIntervention[] {
  const definitions = scenario.interventions ?? [];
  if (definitions.length === 0 || minute <= previousMinute) {
    return [];
  }
  const due: DueIntervention[] = [];
  for (
    let day = Math.floor(previousMinute / DAY_MINUTES);
    day <= Math.floor(minute / DAY_MINUTES);
    day += 1
  ) {
    for (const definition of definitions) {
      const endMinute = day * DAY_MINUTES + minutesOf(definition.to);
      if (previousMinute < endMinute && endMinute <= minute) {
        due.push({ definition, day });
      }
    }
  }
  return due;
}

/** 紐づけの候補になる通知（設備が 1 つに決まるもの）。 */
export interface NotificationCandidate {
  readonly notificationId: NotificationId;
  /** 作成日時（ISO 8601）。 */
  readonly createdAt: string;
}

/**
 * 定義を、介入記録の入力に直す（`now` は、記録する時刻）。通知（候補）があるときだけ紐づけ、紐づけると、開始が通知の作成より前にならないようにする
 * （検知から着手までの時間が負にならない）。通知に合わせて開始を遅らせても、経過時間が 0 以下になるときは、紐づけない。
 * 待ち時間は、経過時間を超えないようにする。
 */
export function buildInterventionInput(
  definition: InterventionDefinition,
  equipmentId: EquipmentId,
  now: Date,
  notification?: NotificationCandidate,
): InterventionInput {
  const endedMs = now.getTime();
  let startedMs = endedMs - (minutesOf(definition.to) - minutesOf(definition.from)) * MS_PER_MINUTE;
  let linked: NotificationCandidate | undefined;
  if (definition.notification && notification !== undefined) {
    const createdMs = Date.parse(notification.createdAt);
    const adjustedStart = Math.max(startedMs, createdMs);
    if (adjustedStart < endedMs) {
      startedMs = adjustedStart;
      linked = notification;
    }
  }
  const elapsedMinutes = (endedMs - startedMs) / MS_PER_MINUTE;
  return {
    equipmentId,
    startedAt: new Date(startedMs).toISOString(),
    endedAt: new Date(endedMs).toISOString(),
    kind: definition.kind,
    workType: definition.workType,
    workerCount: definition.workerCount,
    ...(definition.waitMinutes === undefined
      ? {}
      : { waitMinutes: Math.min(definition.waitMinutes, elapsedMinutes) }),
    ...(linked === undefined ? {} : { notificationId: linked.notificationId }),
  };
}

export interface InterventionRecorderCore {
  /** 介入記録を 1 件作る（サービス、または、API）。失敗は、例外で返す。 */
  readonly create: (input: InterventionInput) => Promise<unknown>;
  /** シナリオの設備（種別・順番）の設備 ID。なければ undefined（記録しない）。 */
  readonly equipmentIdOf: (
    kind: 'robot' | 'sensor',
    index: number,
  ) => EquipmentId | undefined | Promise<EquipmentId | undefined>;
  /** 設備の通知のうち、紐づけに使うもの（設備が 1 つに決まる、最新の通知）。なければ undefined。 */
  readonly findNotification: (
    equipmentId: EquipmentId,
  ) => Promise<NotificationCandidate | undefined>;
}

export interface InterventionRecorderDeps extends Omit<InterventionRecorderCore, 'create'> {
  readonly interventions: Pick<InterventionService, 'create'>;
  /** 記録者（合成データのため、シミュレーション用の利用者）。 */
  readonly actor: UserId;
}

export interface InterventionRecordOutcome {
  readonly recorded: boolean;
  /** 通知に紐づけたか。 */
  readonly linked: boolean;
  /** 記録しなかったときの理由（値を含めない）。 */
  readonly reason?: string;
}

/**
 * 記録する時刻が来た定義を、記録する（組み立て・検証・結果の数え方は、サービス経由と API 経由で共通）。
 * 例外は投げず、結果で返す（記録の失敗で、シミュレーション全体を止めない）。
 */
export function createRecorder(core: InterventionRecorderCore) {
  return async (
    definition: InterventionDefinition,
    now: Date,
  ): Promise<InterventionRecordOutcome> => {
    const equipmentId = await core.equipmentIdOf(
      definition.equipment.kind,
      definition.equipment.index,
    );
    if (equipmentId === undefined) {
      return { recorded: false, linked: false, reason: '対象の設備が、登録されていない' };
    }
    try {
      const notification = definition.notification
        ? await core.findNotification(equipmentId)
        : undefined;
      const input = buildInterventionInput(definition, equipmentId, now, notification);
      const errors = validateIntervention(input, now);
      if (errors.length > 0) {
        return { recorded: false, linked: false, reason: '入力の検証に失敗した' };
      }
      await core.create(input);
      return { recorded: true, linked: input.notificationId !== undefined };
    } catch (error) {
      return {
        recorded: false,
        linked: false,
        reason: `記録に失敗した（${error instanceof Error ? error.name : 'unknown'}）`,
      };
    }
  };
}

/** 介入記録のサービスを通して記録する（通常の記録と同じ経路。検証・連携キュー・変更履歴）。 */
export function createInterventionRecorder(deps: InterventionRecorderDeps) {
  return createRecorder({
    create: (input) => deps.interventions.create(input, deps.actor),
    equipmentIdOf: deps.equipmentIdOf,
    findNotification: deps.findNotification,
  });
}
