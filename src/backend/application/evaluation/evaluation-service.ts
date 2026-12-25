/**
 * 評価・診断のユースケース（JB-02。FR-5、architecture.md 7章）。
 * 観測値を読み、純粋関数の評価エンジンで判定し、評価結果を保存する。
 * 状態の変化（「注意」「異常」への遷移）を検知して通知につなげ、連携キューに積む。
 * 評価の契機（EVALUATION_TRIGGERS）: 取り込み・手動入力の保存後、設備・ステータスコード・判断基準の変更後、
 * 定期（データ途絶の確認）、初期データの投入後、開発用 API からの再評価。
 */

import {
  HARVEST_CURRENT_UPDATE_DAYS,
  HARVEST_DAILY_WINDOW_DAYS,
} from '@smart-farm/shared/constants/harvest';
import { CUMULATIVE_ITEM_KEYS } from '@smart-farm/shared/constants/items';
import {
  isKeyViewpoint,
  statusPeriodDays,
  viewpointsForEquipmentType,
  type ViewpointId,
} from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointCriteria } from '@smart-farm/shared/schemas/criteria';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import { HORIZONS, PERIOD_DAYS_OPTIONS, type Horizon } from '@smart-farm/shared/constants/status';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import { staleThresholdMinutesOf, type Equipment } from '@smart-farm/shared/schemas/equipment';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import type { EvaluationResult } from '@smart-farm/shared/schemas/evaluation';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { MS_PER_DAY, toIsoOrNull } from '@smart-farm/shared/time';
import { combineHorizonStatuses } from '../../domain/evaluation/grading.ts';
import {
  CURRENT_EVALUATION_READ_DAYS,
  evaluateScope,
  type EvaluationDraft,
  type ShortBasis,
} from '../../domain/evaluation/scope-evaluator.ts';
import { getViewpointDefinition } from '../../domain/evaluation/viewpoints/registry.ts';
import {
  computeDailyHarvest,
  harvestRangeStart,
  mergeDailyHarvestDays,
} from '../../domain/harvest/daily-harvest.ts';
import { aggregateWorstResults } from '../../domain/evaluation/worst-result.ts';
import {
  isNotifiableStatusChange,
  isStatusChangeNotificationUnit,
} from '../../domain/notification-rules.ts';
import { isAutoIngestionTarget } from '../ingestion/auto-target.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import { errorLogFields } from '../error-fields.ts';
import type { Logger } from '../ports/logger-port.ts';
import type { Repositories } from '../ports/repositories.ts';
import type { AppSettings } from '../settings.ts';
import type { FederationService } from '../federation/federation-service.ts';
import type { NotificationService } from '../notification/notification-service.ts';
import type { CriteriaService } from './criteria-service.ts';
import {
  coverageEquipmentOf,
  coverageManualSinceOf,
  memberEquipmentOf,
  resolveEvaluationScope,
} from './scope.ts';

/**
 * 評価は、CPU を使う処理のため、設備ごとの区切りで、イベントループへ制御を戻す。受信した通信（ほかの利用者の参照・保存）を
 * 評価の合間に処理でき、評価の開始の直前に届いた保存の要求は、同じ回の評価にまとまる。
 */
const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const LONGEST_PERIOD_DAYS = Math.max(...PERIOD_DAYS_OPTIONS);

/** 評価を実行した契機。ログ（trigger）に残す。 */
export const EVALUATION_TRIGGERS = [
  'INGESTION',
  'MANUAL_ENTRY',
  'EQUIPMENT_CHANGE',
  'STATUS_CODE_CHANGE',
  'CRITERIA_CHANGE',
  'SCHEDULED',
  'SEED',
  'DEV',
] as const;
export type EvaluationTrigger = (typeof EVALUATION_TRIGGERS)[number];

/** 状態の変化の処理の段階（失敗の原因の切り分けのため、ログに残す）。 */
type StatusChangeStage = 'NOTIFICATION' | 'FEDERATION' | 'RECORD';

/** 状態の変化の処理の失敗に、設備の中の観点と段階を添える（呼び出し元へは、元のエラーを伝える）。 */
class StatusChangeStageError extends Error {
  readonly viewpointId: ViewpointId;
  readonly stage: StatusChangeStage;
  /** 評価の種類ごとの変化の処理（ADR-0033）で失敗したときの、評価の種類。最終ステータスの処理では、なし。 */
  readonly horizon: Horizon | undefined;
  readonly original: unknown;

  constructor(
    viewpointId: ViewpointId,
    stage: StatusChangeStage,
    original: unknown,
    horizon?: Horizon,
  ) {
    super('状態の変化の処理に失敗しました', { cause: original });
    this.viewpointId = viewpointId;
    this.stage = stage;
    this.horizon = horizon;
    this.original = original;
  }
}

export interface EvaluationRunSummary {
  readonly equipmentEvaluated: number;
  readonly resultsSaved: number;
  readonly statusChanges: number;
  readonly notificationsCreated: number;
}

export interface EvaluationService {
  /**
   * すべての設備を評価し、結果を保存する。契機（trigger）はログに残す。
   * 評価は、同時に1つだけ実行する（通知・連携の重複を防ぐ）。実行中に重なった要求は、実行が終わってから、
   * 1回にまとめて実行する（その間の変更も反映される）。1つの設備の評価が失敗しても、残りの設備を評価し、
   * すべての設備の評価のあとに、最初の失敗を呼び出し元へ伝える（失敗した設備は、すべてログに残す）。
   */
  evaluateAll(trigger: EvaluationTrigger): Promise<EvaluationRunSummary>;
  /**
   * 指定した設備と、その設備を含むハウス（ロボット・センサーの観測値は、ハウスの評価にも使う）だけを評価する。
   * 手動入力・取り込みの保存後に、データが変わった設備だけを評価して、保存の応答を速くする（ほかの設備の評価は、
   * 定期の評価 JB-02 が更新する）。実行中に重なった要求は、全設備の評価も含めて、1回にまとめる。
   */
  evaluateAffected(
    trigger: EvaluationTrigger,
    equipmentIds: readonly EquipmentId[],
  ): Promise<EvaluationRunSummary>;
  /**
   * 指定した設備と、その設備を含むハウスの、「現在」（短期の評価）だけを評価し、短期の結果だけを保存する。
   * 手動入力の保存の直後（AWS の `EVALUATION_ON_WRITE=deferred`）に、同期して実行する。読む観測値は、直近 7 日分（定期の評価は 90 日分）。
   * 長期の結果（「期間の評価」）は、触らない（定期の評価が更新する）。状態の変化の処理（通知・連携・変化の記録）は、行わない
   * （同じ回の長期の結果を起点にするため。定期の評価に任せる）。結果の保存は、評価の日時が新しいときだけ（古い評価が、新しい結果を上書きしない）。
   * 実行中に重なった要求は、1 回にまとめる（全期間の評価〔`evaluateAll`・`evaluateAffected`〕とは、別の鎖）。
   */
  evaluateCurrent(
    trigger: EvaluationTrigger,
    equipmentIds: readonly EquipmentId[],
  ): Promise<EvaluationRunSummary>;
}

export interface EvaluationServiceDeps {
  readonly repositories: Pick<
    Repositories,
    'equipment' | 'observations' | 'statusCodes' | 'evaluations'
  >;
  readonly criteria: CriteriaService;
  readonly notifications: NotificationService;
  readonly federation: FederationService;
  readonly clock: ClockPort;
  /** 「現在」の、最新の値の古さの上限（設備の「データが古い」の基準）に、取得間隔の倍数（`staleAfterIntervals`）を使う。 */
  readonly settings: Pick<
    AppSettings,
    'defaultIngestionIntervalMinutes' | 'staleAfterIntervals' | 'notification'
  >;
  /** 設備が、自動取り込みの対象か（取り込み元の有効・取得先）の判定に使う。 */
  readonly logger: Logger;
}

function toResult(
  draft: EvaluationDraft,
  equipment: Equipment,
  evaluatedAt: Date,
): EvaluationResult {
  const { evaluation } = draft;
  return {
    equipmentId: equipment.equipmentId,
    viewpointId: draft.viewpointId,
    horizon: draft.horizon,
    periodDays: draft.periodDays,
    status: evaluation.status,
    metrics: { ...evaluation.metrics },
    indicatorStatuses: { ...evaluation.indicatorStatuses },
    statusDetail: evaluation.statusDetail,
    diagnosticMessage: evaluation.diagnosticMessage,
    recommendedAction: evaluation.recommendedAction,
    criteriaVersion: draft.criteriaVersion,
    isCustomCriteria: draft.isCustomCriteria,
    evaluatedFrom: draft.evaluatedFrom.toISOString(),
    evaluatedTo: draft.evaluatedTo.toISOString(),
    evaluatedAt: evaluatedAt.toISOString(),
    unknownReason: evaluation.unknownReason,
    basisObservedAt: toIsoOrNull(draft.basisObservedAt),
    // 古いデータで判定したか（「現在」だけ。ほかは項目を持たない）
    ...(draft.basisStale === undefined ? {} : { basisStale: draft.basisStale }),
  };
}

/**
 * 保存済みの結果のうち、読んで使うもの。「現在」（短期）を持たない観点の短期の結果（以前の評価が保存した分。削除せず、残してある）は、
 * 除く（ハウスの集約・状態の変化の判定が、使わない。ADR-0028 の D-1）。
 */
function hasCurrentEvaluation(result: EvaluationResult): boolean {
  return result.horizon === 'LONG' || getViewpointDefinition(result.viewpointId).hasShortHorizon;
}

/** 指定した設備と、それを含むハウスを、設備の登録の順に返す。 */
function selectAffected(
  allEquipment: readonly Equipment[],
  only: ReadonlySet<EquipmentId>,
): Equipment[] {
  const included = new Set<EquipmentId>(only);
  for (const equipment of allEquipment) {
    if (only.has(equipment.equipmentId) && equipment.facilityId !== undefined) {
      included.add(equipment.facilityId);
    }
  }
  return allEquipment.filter((equipment) => included.has(equipment.equipmentId));
}

/** 評価する順: ロボット・センサーが先、ハウスが後（それぞれ、登録の順）。ハウスの結果は、配下の設備の結果から求める（D-19）。 */
function byEvaluationOrder(targets: readonly Equipment[]): Equipment[] {
  return [
    ...targets.filter((equipment) => equipment.equipmentType !== 'FACILITY'),
    ...targets.filter((equipment) => equipment.equipmentType === 'FACILITY'),
  ];
}

/** 評価に使う観測値の読み取り（評価の期間の観測値と、累積の項目の基準にする、期間より前の値）。 */
interface ObservationReads {
  readonly observations: readonly Observation[];
  readonly baselineObservations: readonly Observation[];
}

/** この回の評価で、設備ごとの観測値の読み取りを共有する入れ物（共有しない回は undefined）。 */
type SharedReads = Map<EquipmentId, Promise<ObservationReads>>;

/**
 * 設備ごとの読み取りを、この回の評価の中で共有するか。評価の対象が、1 つのハウス（と、その配下の設備）だけのときに限る。
 * ハウスの評価は、配下の設備の観測値も読む（運用面の観点。D-19）。配下の設備を先に評価しているため、同じ観測値（最長 90 日）を、
 * ハウスの評価でもう一度読まずに、先に読んだ結果を使う。共有した読み取りは、回の終わりまで保持するため、複数のハウスをまたぐ回
 * （全設備の評価など）では共有しない（保持する量が、1 つのハウスの評価で読む量を超えないようにする）。
 */
function shouldShareReads(targets: readonly Equipment[]): boolean {
  const groups = new Set(
    targets.map((equipment) =>
      equipment.equipmentType === 'FACILITY'
        ? equipment.equipmentId
        : (equipment.facilityId ?? equipment.equipmentId),
    ),
  );
  return groups.size <= 1;
}

export function createEvaluationService(deps: EvaluationServiceDeps): EvaluationService {
  const { repositories, criteria, notifications, federation, clock, settings, logger } = deps;

  /**
   * 「現在」の、最新の値の古さの上限。自動取り込みの対象の設備は、その設備の「データが古い」の基準。手動入力だけの設備・ハウスは、上限がない
   * （24 時間の窓。ハウスは、配下の結果から求め、配下にない観点だけ、自身の観測値で評価する）。
   */
  function shortBasisOf(equipment: Equipment): ShortBasis {
    return isAutoIngestionTarget(equipment)
      ? { staleLimitMinutes: staleThresholdMinutesOf(equipment, settings.staleAfterIntervals) }
      : {};
  }

  /**
   * 評価の単位の観測値を読む。`shared` があれば、設備ごとに読み、同じ回の中で、同じ設備を読み直さない
   * （評価の単位の設備の順に並べる。1 回の読み取りと同じ順序）。累積の項目の基準にする、期間より前の値は、設備・項目ごとの最新の 1 件のため、設備ごとの読み取りの和と同じ。
   */
  async function readObservations(
    equipmentIds: readonly EquipmentId[],
    readFrom: Date,
    now: Date,
    shared: SharedReads | undefined,
  ): Promise<ObservationReads> {
    const readOf = async (ids: readonly EquipmentId[]): Promise<ObservationReads> => {
      const [observations, baselineObservations] = await Promise.all([
        repositories.observations.findForEvaluation(ids, readFrom, now),
        repositories.observations.findLatestBefore(ids, CUMULATIVE_ITEM_KEYS, readFrom),
      ]);
      return { observations, baselineObservations };
    };
    if (shared === undefined) {
      return readOf(equipmentIds);
    }
    const parts = await Promise.all(
      equipmentIds.map((equipmentId) => {
        const cached = shared.get(equipmentId);
        if (cached !== undefined) {
          return cached;
        }
        const read = readOf([equipmentId]);
        shared.set(equipmentId, read);
        return read;
      }),
    );
    return {
      observations: parts.flatMap((part) => part.observations),
      baselineObservations: parts.flatMap((part) => part.baselineObservations),
    };
  }

  /**
   * ハウスの結果のうち、配下の設備の最も悪い結果にする部分（D-19）。配下の設備の結果は、この回で評価したものを使い、
   * 評価していない設備（一部の設備だけの評価のとき）は、保存済みの最新の結果を読む。設備に結果がない観点は含めない
   * （その観点は、ハウス自身の観測値で評価する）。
   */
  async function aggregateFromMembers(
    house: Equipment,
    allEquipment: readonly Equipment[],
    evaluatedInRun: ReadonlyMap<EquipmentId, readonly EvaluationResult[]>,
    now: Date,
    /** 集約する視点。省略は、すべて。保存済みの結果から読むときも、この視点だけ（別の視点の、古い結果を、新しい日時で保存しないため）。 */
    horizons?: readonly Horizon[],
  ): Promise<EvaluationResult[]> {
    const members = await Promise.all(
      memberEquipmentOf(house, allEquipment).map(async (member) => {
        const results = (
          evaluatedInRun.get(member.equipmentId) ??
          (await repositories.evaluations.listLatest(member.equipmentId))
        ).filter(hasCurrentEvaluation);
        return {
          equipmentName: member.name,
          results:
            horizons === undefined
              ? results
              : results.filter((result) => horizons.includes(result.horizon)),
        };
      }),
    );
    return aggregateWorstResults({ equipmentId: house.equipmentId, members, evaluatedAt: now });
  }

  /**
   * ロボットの日ごとの収穫数を、評価で読んだ観測値から作り直して保存する（ADR-0028 の D-4）。評価のジョブ・取り込みのあと・手動入力の保存の直後・
   * デモの投入が、すべて、ロボットの評価を通るため、ここ 1 か所に置く。
   * 通常の評価は、窓（38 日）の全体を作り直す。「現在」だけの評価は、読んだ 7 日分から、直近の日だけを再計算して、保存済みの日と合わせる。
   * 保存済みの項目がなければ、書かない（7 日分だけの項目は、今月を少なく見せるため。最初の通常の評価が、38 日分を作る）。
   * 書き込みの失敗は、評価を失敗にしない（収穫量は、評価の結果の補助の値。次の評価が、作り直す）。
   */
  async function saveDailyHarvest(
    equipment: Equipment,
    reads: ObservationReads,
    now: Date,
    days: number,
  ): Promise<void> {
    try {
      const isFullWindow = days >= HARVEST_DAILY_WINDOW_DAYS;
      // 窓の全体を作り直すときは、保存済みの日を使わない（読み取りを省く）
      const existing = isFullWindow
        ? undefined
        : await repositories.evaluations.getDailyHarvest(equipment.equipmentId);
      if (!isFullWindow && existing === undefined) {
        return;
      }
      const recomputed = computeDailyHarvest({
        equipmentId: equipment.equipmentId,
        ...reads,
        now,
        days,
      });
      await repositories.evaluations.saveDailyHarvest({
        equipmentId: equipment.equipmentId,
        days: mergeDailyHarvestDays(
          existing?.days ?? [],
          recomputed,
          harvestRangeStart(now, days),
          now,
        ),
        updatedAt: now.toISOString(),
      });
    } catch (error) {
      logger.error('日ごとの収穫数の保存に失敗しました', {
        equipmentId: equipment.equipmentId,
        ...errorLogFields(error),
      });
    }
  }

  /**
   * 設備の観点（短期・長期の各期間）を評価し、結果を保存する。設備（ロボット・センサー）は、その設備の観測値だけで評価する。
   * ハウスは、ロボットの観点・環境適応性を、配下の設備の最も悪い結果にし、運用面の観点（データ活用度合い・満足度）を、
   * ハウスと配下の観測値で評価する（D-19）。
   */
  async function evaluateAndSave(
    equipment: Equipment,
    allEquipment: readonly Equipment[],
    evaluatedInRun: ReadonlyMap<EquipmentId, readonly EvaluationResult[]>,
    statusCodes: ReadonlyMap<string, StatusCodeDefinition>,
    criteriaMap: ReadonlyMap<ViewpointId, ViewpointCriteria>,
    now: Date,
    shared: SharedReads | undefined,
    /**
     * 評価する視点（省略は、すべて）と、読む観測値の日数。「現在」だけの評価は、短期だけを、直近 7 日分。
     * `harvestDays` は、日ごとの収穫数（ロボット）を再計算する日数（今日を含む）。
     */
    mode: {
      readonly horizons?: readonly Horizon[];
      readonly readDays: number;
      readonly harvestDays: number;
    } = { readDays: LONGEST_PERIOD_DAYS, harvestDays: HARVEST_DAILY_WINDOW_DAYS },
  ): Promise<EvaluationResult[]> {
    const scope = resolveEvaluationScope(equipment, allEquipment);
    const aggregated =
      equipment.equipmentType === 'FACILITY'
        ? await aggregateFromMembers(equipment, allEquipment, evaluatedInRun, now, mode.horizons)
        : [];
    const aggregatedViewpointIds = new Set(aggregated.map((result) => result.viewpointId));
    const viewpointIds = viewpointsForEquipmentType(equipment.equipmentType)
      .map((meta) => meta.id)
      .filter((viewpointId) => !aggregatedViewpointIds.has(viewpointId));
    const readFrom = new Date(now.getTime() - mode.readDays * MS_PER_DAY);
    // 累積の項目の、期間の直前の値は、読んだ範囲（最長の期間）の中にあれば、それを使う。範囲より前の値だけ、別に読む（設備 × 項目の数の、少量の読み取り。D-26）
    const { observations, baselineObservations } = await readObservations(
      scope.equipmentIds,
      readFrom,
      now,
      shared,
    );
    const drafts = evaluateScope({
      observations,
      baselineObservations,
      now,
      viewpointIds,
      criteriaOf: (viewpointId) => {
        const effective = criteriaMap.get(viewpointId);
        if (effective === undefined) {
          throw new Error(`判断基準が見つかりません: ${viewpointId}`);
        }
        return effective;
      },
      statusCodes,
      expectedStreams: scope.expectedStreams,
      coverageSlotMinutes: settings.defaultIngestionIntervalMinutes,
      coverageEquipment: coverageEquipmentOf(equipment, allEquipment, settings.staleAfterIntervals),
      coverageManualSince: coverageManualSinceOf(equipment, allEquipment),
      horizons: mode.horizons,
      shortBasis: shortBasisOf(equipment),
    });

    const results = [...aggregated, ...drafts.map((draft) => toResult(draft, equipment, now))];
    // 結果は、観点・期間ごとに別のキーで、互いに独立のため、並列に保存する（1件ずつ待つと、DynamoDB への往復が、
    // 結果の数だけ直列になり、手動入力・取り込みの保存の応答が遅くなる）
    await Promise.all(results.map((result) => repositories.evaluations.saveLatest(result)));
    if (equipment.equipmentType === 'ROBOT') {
      await saveDailyHarvest(
        equipment,
        { observations, baselineObservations },
        now,
        mode.harvestDays,
      );
    }
    return results;
  }

  /**
   * 観点のステータスの変化を、通知・連携キュー・記録に反映する。
   * - 最終ステータス（短期・長期のうち「不明」を除いた悪い方）の変化は、連携キューへの積み込みと、記録（評価の推移）に使う。
   *   「現在」を持たない観点は、最終ステータス（＝期間の評価）の悪化を通知する
   * - 「現在」を持つ観点（重点 2 観点）は、「現在」と「期間の評価」ごとに、その評価の種類の履歴で悪化を判定し、それぞれ通知する
   *   （ADR-0033。最終ステータスでは、通知しない）。評価の種類の履歴は、通知の単位の設備（ロボット・センサー）だけが持つ
   * 「注意」「異常」への悪化は、履歴から、新しい出来事か（正常が一定時間続いたあとか）・より重い重大度かを判定して、通知する
   * （D-37・D-38・D-42）。通知の単位は、設備（ハウスの集約の結果は通知しない。ADR-0019 の「通知の単位」）。
   * 順序は、通知の作成 → （最終ステータスは）連携キューへの積み込み → 変化の記録。**記録を、完了の印として、最後に行う**。
   * どれかが失敗したら、記録しないため、次の評価で、同じ変化として再試行される（通知・連携が、永久に失われない）。
   * 記録の前に、通知・連携が済んでいる場合は、再試行で、通知・連携の項目が重複しうる（取りこぼしより重複を許容する。
   * 連携の重複は、ADR-0016 の D-06・ADR-0024 の 5 章のとおり、受け入れる）。
   * 戻り値の `changes` は、最終ステータスの変化の数（評価の種類ごとの変化は、数えない）。
   */
  async function recordStatusChanges(
    equipment: Equipment,
    results: readonly EvaluationResult[],
    now: Date,
    trigger: EvaluationTrigger,
  ): Promise<{ changes: number; notified: number }> {
    let changes = 0;
    let notified = 0;
    // 観点ごとに、最終ステータスの基準の期間（満足度は 30 日、ほかは 7 日。表示の既定の 30 日とは別）の長期の結果（すべての観点にある）を基準にする
    const defaultLongResults = results.filter(
      (result) =>
        result.horizon === 'LONG' && result.periodDays === statusPeriodDays(result.viewpointId),
    );
    // 評価の種類ごとに通知を判定する観点（「現在」を持つ観点で、通知の単位の設備のもの。ADR-0033）
    const judgesByHorizon = (viewpointId: ViewpointId): boolean =>
      isKeyViewpoint(viewpointId) &&
      isStatusChangeNotificationUnit(equipment.equipmentType, viewpointId);
    // 観点ごとの、直前のステータスの変化（最終ステータスと、評価の種類ごと）は、互いに独立のため、先に、まとめて並列に読む。
    // 通知・連携・変化の記録は、観点の順に、1件ずつ行う（通知・連携の順序と重複の抑制を、変えない）
    const [previousChanges, previousHorizonChanges] = await Promise.all([
      Promise.all(
        defaultLongResults.map((longResult) =>
          repositories.evaluations.getLastStatusChange(
            equipment.equipmentId,
            longResult.viewpointId,
          ),
        ),
      ),
      Promise.all(
        defaultLongResults.map((longResult) =>
          judgesByHorizon(longResult.viewpointId)
            ? Promise.all(
                HORIZONS.map((horizon) =>
                  repositories.evaluations.getLastStatusChange(
                    equipment.equipmentId,
                    longResult.viewpointId,
                    horizon,
                  ),
                ),
              )
            : Promise.resolve(undefined),
        ),
      ),
    ]);
    for (const [index, longResult] of defaultLongResults.entries()) {
      const viewpointId = longResult.viewpointId;
      const shortResult = results.find(
        (result) => result.viewpointId === viewpointId && result.horizon === 'SHORT',
      );
      const previous = previousChanges[index];
      const previousByHorizon = previousHorizonChanges[index];
      if (previousByHorizon !== undefined) {
        for (const [horizonIndex, horizon] of HORIZONS.entries()) {
          const result = horizon === 'SHORT' ? shortResult : longResult;
          const previousForHorizon = previousByHorizon[horizonIndex];
          if (result === undefined || previousForHorizon?.status === result.status) {
            continue;
          }
          const horizonNotified = await recordHorizonChange({
            equipment,
            result,
            horizon,
            // 評価の種類の履歴が、まだない（切り替えの直後）ときは、最終ステータスの履歴で判定する（ADR-0033）
            useFinalHistory: previousForHorizon === undefined && previous !== undefined,
            now,
            trigger,
          });
          if (horizonNotified) {
            notified += 1;
          }
        }
      }

      // 連携・記録の基準は、短期視点と長期視点（既定の期間）のうち「不明」を除いた悪い方
      const status = combineHorizonStatuses(shortResult?.status ?? null, longResult.status);
      if (previous?.status === status) {
        continue;
      }
      changes += 1;
      let stage: StatusChangeStage = 'NOTIFICATION';
      try {
        // 最終ステータスで通知するのは、「現在」を持たない観点だけ（「現在」を持つ観点は、上で、評価の種類ごとに通知する）。
        // 通知の判定は、今回の変化を記録する前の履歴で行う。履歴は、「注意」「異常」への変化のときだけ読む（変化のときだけの、まれな読み取り）。
        // 通知の単位は、設備（ハウスの集約の結果は、通知しない。D-19 の論点 3）。通知しない変化も、連携・記録は行う
        const notifiable =
          !isKeyViewpoint(viewpointId) &&
          isStatusChangeNotificationUnit(equipment.equipmentType, viewpointId) &&
          (status === 'CAUTION' || status === 'ERROR') &&
          isNotifiableStatusChange({
            history: await repositories.evaluations.listStatusChanges(
              equipment.equipmentId,
              viewpointId,
            ),
            next: status,
            now,
            recurrenceMinutes: settings.notification.recurrenceAfterNormalMinutes,
          });
        if (notifiable) {
          // 「現在」を持たない観点は、短期の結果がなく、最終ステータスは、期間の評価そのもの
          await notifications.notifyStatusChange({
            equipment,
            viewpointId,
            status,
            horizon: 'LONG',
            diagnosticMessage: longResult.diagnosticMessage,
            // 判断基準の変更の再評価で出た変化は、本文にその旨を示す（D-24）
            criteriaChange: trigger === 'CRITERIA_CHANGE',
          });
          notified += 1;
        }
        // 連携は、同じ悪さのときに「期間の評価」を送る（従来どおり）。「現在」の指標は、本日・最新の値に変わったため、
        // 外部に渡す指標の意味を変えない
        const basis =
          [longResult, shortResult].find((result) => result?.status === status) ?? longResult;
        stage = 'FEDERATION';
        await federation.enqueue({
          targetType: 'EVALUATION',
          targetRef: `${equipment.equipmentId}#${viewpointId}`,
          payload: {
            equipmentId: equipment.equipmentId,
            viewpointId,
            status,
            metrics: basis.metrics,
            diagnosticMessage: basis.diagnosticMessage,
            recommendedAction: basis.recommendedAction,
            evaluatedAt: basis.evaluatedAt,
          },
        });
        stage = 'RECORD';
        await repositories.evaluations.appendStatusChange({
          equipmentId: equipment.equipmentId,
          viewpointId,
          status,
          changedAt: now.toISOString(),
        });
      } catch (error) {
        throw new StatusChangeStageError(viewpointId, stage, error);
      }
    }
    return { changes, notified };
  }

  /**
   * 「現在」を持つ観点の、評価の種類（「現在」・「期間の評価」）ごとの変化を、通知と記録に反映する（ADR-0033）。
   * 悪化は、その評価の種類の履歴で判定する（`useFinalHistory` のときは、最終ステータスの履歴。切り替えの直後で、
   * 評価の種類の履歴がまだないとき。通知済みの状態が続くだけなら通知せず、本当の悪化は通知する）。
   * 順序は、通知の作成 → 変化の記録（記録を、完了の印として、最後に行う）。通知したら true。
   */
  async function recordHorizonChange(input: {
    equipment: Equipment;
    result: EvaluationResult;
    horizon: Horizon;
    useFinalHistory: boolean;
    now: Date;
    trigger: EvaluationTrigger;
  }): Promise<boolean> {
    const { equipment, result, horizon, now } = input;
    const { viewpointId, status } = result;
    let stage: StatusChangeStage = 'NOTIFICATION';
    try {
      const notifiable =
        (status === 'CAUTION' || status === 'ERROR') &&
        isNotifiableStatusChange({
          history: await repositories.evaluations.listStatusChanges(
            equipment.equipmentId,
            viewpointId,
            input.useFinalHistory ? undefined : horizon,
          ),
          next: status,
          now,
          recurrenceMinutes: settings.notification.recurrenceAfterNormalMinutes,
        });
      if (notifiable) {
        await notifications.notifyStatusChange({
          equipment,
          viewpointId,
          status,
          horizon,
          // 古いデータで判定した「現在」の通知は、本文に「古いデータ」を添える
          basisStale: horizon === 'SHORT' && result.basisStale === true,
          diagnosticMessage: result.diagnosticMessage,
          // 判断基準の変更の再評価で出た変化は、本文にその旨を示す（D-24）
          criteriaChange: input.trigger === 'CRITERIA_CHANGE',
        });
      }
      stage = 'RECORD';
      await repositories.evaluations.appendStatusChange({
        equipmentId: equipment.equipmentId,
        viewpointId,
        horizon,
        status,
        changedAt: now.toISOString(),
      });
      return notifiable;
    } catch (error) {
      throw new StatusChangeStageError(viewpointId, stage, error, horizon);
    }
  }

  /** 評価する設備。`only` を指定したら、その設備と、それを含むハウスだけ。 */
  async function execute(
    trigger: EvaluationTrigger,
    only: ReadonlySet<EquipmentId> | undefined,
  ): Promise<EvaluationRunSummary> {
    const now = clock.now();
    const allEquipment = await repositories.equipment.list();
    // 配下の設備（ロボット・センサー）を先に評価し、ハウスは、そのあとに評価する（ハウスの結果は、配下の設備の結果から求める。D-19）
    const targets = byEvaluationOrder(
      only === undefined ? allEquipment : selectAffected(allEquipment, only),
    );
    const statusCodeList = await repositories.statusCodes.list({ includeDeleted: true });
    const statusCodes = new Map(statusCodeList.map((definition) => [definition.code, definition]));
    const criteriaMap = await criteria.getAllEffective();

    let resultsSaved = 0;
    let statusChanges = 0;
    let notificationsCreated = 0;
    const failures: unknown[] = [];
    const evaluatedInRun = new Map<EquipmentId, readonly EvaluationResult[]>();
    const sharedReads: SharedReads | undefined = shouldShareReads(targets) ? new Map() : undefined;
    for (const equipment of targets) {
      await yieldToEventLoop();
      // 1つの設備の失敗が、残りの設備の評価・通知を止めないようにする
      try {
        const results = await evaluateAndSave(
          equipment,
          allEquipment,
          evaluatedInRun,
          statusCodes,
          criteriaMap,
          now,
          sharedReads,
        );
        evaluatedInRun.set(equipment.equipmentId, results);
        const outcome = await recordStatusChanges(equipment, results, now, trigger);
        resultsSaved += results.length;
        statusChanges += outcome.changes;
        notificationsCreated += outcome.notified;
      } catch (error) {
        // 状態の変化の処理の失敗は、観点と段階（通知・連携・記録）をログに残し、呼び出し元へは、元のエラーを伝える
        const original = error instanceof StatusChangeStageError ? error.original : error;
        failures.push(original);
        logger.error('設備の評価に失敗しました', {
          trigger,
          equipmentId: equipment.equipmentId,
          ...(error instanceof StatusChangeStageError
            ? {
                viewpointId: error.viewpointId,
                stage: error.stage,
                ...omitUndefined({ horizon: error.horizon }),
              }
            : {}),
          ...errorLogFields(original),
        });
      }
    }
    logger.info('評価を実行しました', {
      trigger,
      equipmentEvaluated: targets.length,
      resultsSaved,
      statusChanges,
      notificationsCreated,
      equipmentFailed: failures.length,
    });
    if (failures.length > 0) {
      throw failures[0];
    }
    return {
      equipmentEvaluated: targets.length,
      resultsSaved,
      statusChanges,
      notificationsCreated,
    };
  }

  /**
   * 「現在」だけの評価。`execute` と同じく、配下の設備を先に評価し、ハウスは、そのあとに、配下の設備の短期の結果から求める。
   * 状態の変化の処理は、行わない。
   */
  async function executeCurrent(
    trigger: EvaluationTrigger,
    only: ReadonlySet<EquipmentId> | undefined,
  ): Promise<EvaluationRunSummary> {
    const now = clock.now();
    const allEquipment = await repositories.equipment.list();
    const targets = byEvaluationOrder(
      only === undefined ? allEquipment : selectAffected(allEquipment, only),
    );
    const statusCodeList = await repositories.statusCodes.list({ includeDeleted: true });
    const statusCodes = new Map(statusCodeList.map((definition) => [definition.code, definition]));
    const criteriaMap = await criteria.getAllEffective();
    const mode = {
      horizons: ['SHORT'] as const,
      readDays: CURRENT_EVALUATION_READ_DAYS,
      harvestDays: HARVEST_CURRENT_UPDATE_DAYS,
    };

    let resultsSaved = 0;
    const failures: unknown[] = [];
    const evaluatedInRun = new Map<EquipmentId, readonly EvaluationResult[]>();
    const sharedReads: SharedReads | undefined = shouldShareReads(targets) ? new Map() : undefined;
    for (const equipment of targets) {
      await yieldToEventLoop();
      try {
        const results = await evaluateAndSave(
          equipment,
          allEquipment,
          evaluatedInRun,
          statusCodes,
          criteriaMap,
          now,
          sharedReads,
          mode,
        );
        evaluatedInRun.set(equipment.equipmentId, results);
        resultsSaved += results.length;
      } catch (error) {
        failures.push(error);
        logger.error('設備の「現在」の評価に失敗しました', {
          trigger,
          equipmentId: equipment.equipmentId,
          ...errorLogFields(error),
        });
      }
    }
    logger.info('「現在」の評価を実行しました', {
      trigger,
      equipmentEvaluated: targets.length,
      resultsSaved,
      equipmentFailed: failures.length,
    });
    if (failures.length > 0) {
      throw failures[0];
    }
    return {
      equipmentEvaluated: targets.length,
      resultsSaved,
      statusChanges: 0,
      notificationsCreated: 0,
    };
  }

  // 実行中の評価の完了を待つ鎖と、まだ始まっていない待機中の1回分（重なった要求は、これにまとめる）
  interface Pending {
    readonly promise: Promise<EvaluationRunSummary>;
    /** 待機中の1回分に、評価する設備を加える（undefined は、全設備）。 */
    readonly widen: (more: readonly EquipmentId[] | undefined) => void;
  }

  /**
   * 評価の依頼の鎖を作る。同時に 1 つだけ実行し、実行中に重なった要求は、実行が終わってから、1 回にまとめる。
   * この合流は、Node サーバー（ローカル・E2E）でだけ効く仕組み。Lambda は、1 つの実行環境が同時に 1 つの呼び出ししか処理しないため、
   * インスタンスをまたいでは、まとまらない（ジョブの排他は、ジョブ側のリース式ロックが行う）。
   * 全期間の評価と、「現在」だけの評価は、別の鎖（互いの待ちで、保存の応答を遅らせない。保存は、評価の日時が新しいときだけ）。
   */
  function createQueue(
    run: (
      trigger: EvaluationTrigger,
      scope: ReadonlySet<EquipmentId> | undefined,
    ) => Promise<EvaluationRunSummary>,
  ): (
    trigger: EvaluationTrigger,
    only: readonly EquipmentId[] | undefined,
  ) => Promise<EvaluationRunSummary> {
    let chain: Promise<unknown> = Promise.resolve();
    let pending: Pending | undefined;
    return (trigger, only) => {
      if (pending !== undefined) {
        pending.widen(only);
        return pending.promise;
      }
      // 評価する設備。undefined なら、全設備（全設備の要求が重なったら、全設備にする）
      let scope = only === undefined ? undefined : new Set(only);
      const promise = chain.then(async () => {
        // 開始の直前に届いた要求を、この回にまとめる
        await yieldToEventLoop();
        pending = undefined;
        return run(trigger, scope);
      });
      pending = {
        promise,
        widen(more) {
          if (more === undefined) {
            scope = undefined;
          } else if (scope !== undefined) {
            for (const equipmentId of more) {
              scope.add(equipmentId);
            }
          }
        },
      };
      chain = promise.then(
        () => undefined,
        () => undefined,
      );
      return promise;
    };
  }

  const request = createQueue(execute);
  const requestCurrent = createQueue(executeCurrent);

  return {
    evaluateAll: (trigger) => request(trigger, undefined),
    evaluateAffected: (trigger, equipmentIds) => request(trigger, equipmentIds),
    evaluateCurrent: (trigger, equipmentIds) => requestCurrent(trigger, equipmentIds),
  };
}
