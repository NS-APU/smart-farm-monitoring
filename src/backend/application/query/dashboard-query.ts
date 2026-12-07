/**
 * 参照（Query）: ダッシュボード（UC-01。FR-6.1〜6.3, 6.6, 6.7）。
 * 保存済みの最新の評価結果を読むだけで、この呼び出しでは評価しない（NFR-3.4）。
 */

import {
  DEFAULT_PERIOD_DAYS,
  type EvaluationStatus,
  type Horizon,
  type PeriodDays,
} from '@smart-farm/shared/constants/status';
import {
  defaultPeriodDays,
  viewpointsForEquipmentType,
  type ViewpointMeta,
} from '@smart-farm/shared/constants/viewpoints';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import { staleThresholdMinutesOf, type Equipment } from '@smart-farm/shared/schemas/equipment';
import type {
  CurrentResult,
  DashboardResponse,
  DataFreshness,
  EvaluationResult,
  StatusCounts,
  ViewpointCard,
} from '@smart-farm/shared/schemas/evaluation';
import type { HarvestInfo } from '@smart-farm/shared/schemas/harvest';
import { MS_PER_MINUTE, toIsoOrNull } from '@smart-farm/shared/time';
import { combineHorizonStatuses } from '../../domain/evaluation/grading.ts';
import type { ViewpointDefinition } from '../../domain/evaluation/definition.ts';
import { UNKNOWN_ACTION } from '../../domain/evaluation/messages.ts';
import { summarizeHarvest } from '../../domain/harvest/harvest-summary.ts';
import { getViewpointDefinition } from '../../domain/evaluation/viewpoints/registry.ts';
import { resolveEvaluationScope } from '../evaluation/scope.ts';
import { isAutoIngestionTarget } from '../ingestion/auto-target.ts';
import type { IngestionSettings } from '../ingestion/ingestion-settings.ts';
import { requireActiveEquipment } from '../equipment/require-active-equipment.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { Repositories } from '../ports/repositories.ts';
import type { AppSettings } from '../settings.ts';
import {
  basisStaleOf,
  findHorizonResults,
  selectDisplayedResult,
  unknownReasonFields,
  worstEquipmentNameOf,
} from './evaluation-selection.ts';

export interface DashboardParams {
  readonly equipmentId: EquipmentId;
  readonly horizon: Horizon;
  /** 長期の期間。指定しなければ、観点ごとの既定の期間（満足度は 30 日、ほかは 7 日）。 */
  readonly periodDays?: PeriodDays | undefined;
}

export interface DashboardQuery {
  get(params: DashboardParams): Promise<DashboardResponse>;
}

export interface DashboardQueryDeps {
  readonly repositories: Pick<Repositories, 'equipment' | 'observations' | 'evaluations'>;
  readonly ingestionSettings: IngestionSettings;
  readonly settings: Pick<AppSettings, 'staleAfterIntervals'>;
  readonly clock: ClockPort;
}

const NOT_EVALUATED_MESSAGE = '評価がまだ行われていません';

/** 評価がまだない観点のカード（長期の結果がない）。 */
function buildUnevaluatedCard(meta: ViewpointMeta): ViewpointCard {
  return {
    viewpointId: meta.id,
    name: meta.name,
    status: 'UNKNOWN',
    statuses: { short: null, long: 'UNKNOWN' },
    metrics: {},
    metricStatuses: {},
    statusDetail: null,
    diagnosticMessage: `${meta.name}: ${NOT_EVALUATED_MESSAGE}`,
    recommendedAction: UNKNOWN_ACTION,
    evaluatedFrom: null,
    evaluatedTo: null,
    isCustomCriteria: false,
    horizonUsed: 'LONG',
    evaluatedAt: null,
    current: null,
    // 評価がまだない観点の「不明」は、データの入力・取り込みで解消するため、データ不足
    unknownReason: 'DATA_SHORTAGE',
    basisObservedAt: null,
    worstEquipmentName: null,
  };
}

/** 「現在」（短期の結果）。短期を持たない観点（結果がない）は null。主要メトリクスは、「期間」と同じ（観点の定義）。 */
function buildCurrent(
  definition: Pick<ViewpointDefinition, 'dashboardMetrics'>,
  shortResult: EvaluationResult | undefined,
): CurrentResult | null {
  if (shortResult === undefined) {
    return null;
  }
  return {
    status: shortResult.status,
    metrics: Object.fromEntries(
      definition.dashboardMetrics.map((metricId) => [
        metricId,
        shortResult.metrics[metricId] ?? null,
      ]),
    ),
    metricStatuses: Object.fromEntries(
      definition.dashboardMetrics.flatMap((metricId) => {
        const status = shortResult.indicatorStatuses[metricId];
        return status === undefined ? [] : [[metricId, status]];
      }),
    ),
    statusDetail: shortResult.statusDetail,
    diagnosticMessage: shortResult.diagnosticMessage,
    recommendedAction: shortResult.recommendedAction,
    evaluatedFrom: shortResult.evaluatedFrom,
    evaluatedTo: shortResult.evaluatedTo,
    evaluatedAt: shortResult.evaluatedAt,
    isCustomCriteria: shortResult.isCustomCriteria,
    ...unknownReasonFields(shortResult),
    basisStale: basisStaleOf(shortResult),
    worstEquipmentName: worstEquipmentNameOf(shortResult),
  };
}

/** 観点のカード。主要メトリクスは、表示する視点（短期または長期）の結果から取る。 */
function buildCard(
  meta: ViewpointMeta,
  latest: readonly EvaluationResult[],
  params: DashboardParams,
): ViewpointCard {
  const definition = getViewpointDefinition(meta.id);
  const periodDays = params.periodDays ?? defaultPeriodDays(meta.id);
  const { shortResult, longResult } = findHorizonResults(latest, definition, periodDays);
  if (longResult === undefined) {
    return buildUnevaluatedCard(meta);
  }
  const { display, horizonUsed } = selectDisplayedResult(params.horizon, shortResult, longResult);
  return {
    viewpointId: meta.id,
    name: meta.name,
    status: combineHorizonStatuses(shortResult?.status ?? null, longResult.status),
    statuses: { short: shortResult?.status ?? null, long: longResult.status },
    metrics: Object.fromEntries(
      definition.dashboardMetrics.map((metricId) => [metricId, display.metrics[metricId] ?? null]),
    ),
    metricStatuses: Object.fromEntries(
      definition.dashboardMetrics.flatMap((metricId) => {
        const status = display.indicatorStatuses[metricId];
        return status === undefined ? [] : [[metricId, status]];
      }),
    ),
    statusDetail: display.statusDetail,
    diagnosticMessage: display.diagnosticMessage,
    recommendedAction: display.recommendedAction,
    evaluatedFrom: display.evaluatedFrom,
    evaluatedTo: display.evaluatedTo,
    isCustomCriteria: display.isCustomCriteria,
    horizonUsed,
    evaluatedAt: longResult.evaluatedAt,
    current: buildCurrent(definition, shortResult),
    ...unknownReasonFields(longResult),
    // 「期間」の推奨アクションの対象（カードの値・診断は表示する視点の結果だが、ダッシュボードは長期で示すため、長期の結果の設備名）
    worstEquipmentName: worstEquipmentNameOf(longResult),
  };
}

/** ステータスを数える。 */
function countStatuses(statuses: readonly EvaluationStatus[]): StatusCounts {
  const counts = { NORMAL: 0, CAUTION: 0, ERROR: 0, UNKNOWN: 0 };
  for (const status of statuses) {
    counts[status] += 1;
  }
  return counts;
}

/** 観点のカードを、最終ステータス（悪い方）ごとに数える。 */
function summarize(cards: readonly ViewpointCard[]): StatusCounts {
  return countStatuses(cards.map((card) => card.status));
}

/** 「現在」（短期の評価）のステータスごとの観点の数。短期を持たない観点は、数えない。 */
function summarizeCurrent(cards: readonly ViewpointCard[]): StatusCounts {
  return countStatuses(
    cards.flatMap((card) => (card.current === null ? [] : [card.current.status])),
  );
}

/** 「期間」（選んだ期間の評価）のステータスごとの観点の数。 */
function summarizePeriod(cards: readonly ViewpointCard[]): StatusCounts {
  return countStatuses(cards.map((card) => card.statuses.long));
}

/**
 * データの新しさを、設備ごとに判定する（ADR-0016 の D-12）。設備（ハウスなら配下のロボット・センサー）の、
 * 最終の受信日時が、その設備の基準（取得間隔 × 倍数、最低 3 分）を超えて古ければ、その設備は古い。1 つでも古ければ STALE。
 * まだデータのない設備は、判定しない（どの設備にもデータがなければ、NONE）。
 */
function judgeFreshness(
  members: readonly Equipment[],
  receivedAt: ReadonlyMap<EquipmentId, Date>,
  now: Date,
  multiplier: number,
): {
  readonly freshness: DataFreshness;
  readonly lastReceived: Date | null;
  readonly staleEquipment: DashboardResponse['staleEquipment'];
} {
  const staleEquipment: DashboardResponse['staleEquipment'][number][] = [];
  let lastReceived: Date | null = null;
  let hasData = false;
  for (const member of members) {
    const received = receivedAt.get(member.equipmentId);
    const thresholdMinutes = staleThresholdMinutesOf(member, multiplier);
    if (received === undefined || thresholdMinutes === undefined) {
      continue;
    }
    hasData = true;
    if (lastReceived === null || received.getTime() > lastReceived.getTime()) {
      lastReceived = received;
    }
    if (now.getTime() - received.getTime() > thresholdMinutes * MS_PER_MINUTE) {
      staleEquipment.push({
        equipmentId: member.equipmentId,
        name: member.name,
        lastReceivedAt: received.toISOString(),
        thresholdMinutes,
      });
    }
  }
  return {
    freshness: !hasData ? 'NONE' : staleEquipment.length > 0 ? 'STALE' : 'FRESH',
    lastReceived,
    staleEquipment,
  };
}

/**
 * 収穫の情報（ADR-0028 の D-3）。対象のロボットは、ハウスなら配下のロボット、ロボットならそのロボット。ロボットがなければ（センサー・
 * ロボットのいないハウス）null。日ごとの収穫数は、保存済みの値を 1 回で読む（この呼び出しで集計し直さない）。
 * 古いロボットは、データの新しさの判定（自動取り込みの対象だけ。手動のみの運用は、判定しないため、空）から求める。
 */
async function buildHarvest(
  evaluations: DashboardQueryDeps['repositories']['evaluations'],
  members: readonly Equipment[],
  staleEquipment: DashboardResponse['staleEquipment'],
  now: Date,
): Promise<HarvestInfo | null> {
  const robotIds = members
    .filter((item) => item.equipmentType === 'ROBOT')
    .map((item) => item.equipmentId);
  if (robotIds.length === 0) {
    return null;
  }
  const records = await evaluations.listDailyHarvest(robotIds);
  return summarizeHarvest({
    records: new Map(records.map((record) => [record.equipmentId, record])),
    robotIds,
    staleRobotIds: new Set(
      staleEquipment.map((item) => item.equipmentId).filter((id) => robotIds.includes(id)),
    ),
    now,
  });
}

/** 日時のうち、最も新しいもの。なければ null。 */
function latestOfDates(dates: readonly Date[]): Date | null {
  return dates.reduce<Date | null>(
    (latest, date) => (latest === null || date.getTime() > latest.getTime() ? date : latest),
    null,
  );
}

export function createDashboardQuery(deps: DashboardQueryDeps): DashboardQuery {
  const { repositories, ingestionSettings, settings, clock } = deps;

  return {
    async get(params) {
      const equipment = await requireActiveEquipment(repositories.equipment, params.equipmentId);
      const allEquipment = await repositories.equipment.list();
      const scope = resolveEvaluationScope(equipment, allEquipment);
      const latest = await repositories.evaluations.listLatest(params.equipmentId);
      const now = clock.now();

      const cards = viewpointsForEquipmentType(equipment.equipmentType).map((meta) =>
        buildCard(meta, latest, params),
      );
      const evaluatedAt =
        latest
          .map((result) => result.evaluatedAt)
          .sort()
          .at(-1) ?? null;
      // データの新しさは、ロボット・センサーからの自動取り込みで、設備ごとに判定する（手動入力で、供給の停止が隠れないように。V-024）。
      // 自動取り込みの対象でない設備（取り込み元が無効・取得先がない）は、判定しない。対象が 1 つもなければ、手動のみの運用
      const members = allEquipment.filter(
        (item) =>
          !item.isDeleted &&
          item.equipmentType !== 'FACILITY' &&
          scope.equipmentIds.includes(item.equipmentId),
      );
      const sources = await ingestionSettings.listSources();
      const targets = members.filter((item) => isAutoIngestionTarget(item, sources));
      if (members.length > 0 && targets.length === 0) {
        const manualAt = await repositories.observations.receivedAtByEquipment(
          members.map((item) => item.equipmentId),
          { manualOnly: true },
        );
        return {
          equipmentId: params.equipmentId,
          horizon: params.horizon,
          periodDays: params.periodDays ?? DEFAULT_PERIOD_DAYS,
          evaluatedAt,
          lastReceivedAt: null,
          dataFreshness: 'MANUAL',
          lastManualInputAt: toIsoOrNull(latestOfDates([...manualAt.values()])),
          staleEquipment: [],
          summary: summarize(cards),
          currentSummary: summarizeCurrent(cards),
          periodSummary: summarizePeriod(cards),
          viewpoints: cards,
          harvest: await buildHarvest(repositories.evaluations, members, [], now),
        };
      }
      const receivedAt = await repositories.observations.receivedAtByEquipment(
        targets.map((item) => item.equipmentId),
        { autoImportOnly: true },
      );
      const { freshness, lastReceived, staleEquipment } = judgeFreshness(
        targets,
        receivedAt,
        now,
        settings.staleAfterIntervals,
      );

      return {
        equipmentId: params.equipmentId,
        horizon: params.horizon,
        periodDays: params.periodDays ?? DEFAULT_PERIOD_DAYS,
        evaluatedAt,
        lastReceivedAt: toIsoOrNull(lastReceived),
        dataFreshness: freshness,
        lastManualInputAt: null,
        staleEquipment,
        summary: summarize(cards),
        currentSummary: summarizeCurrent(cards),
        periodSummary: summarizePeriod(cards),
        viewpoints: cards,
        harvest: await buildHarvest(repositories.evaluations, members, staleEquipment, now),
      };
    },
  };
}
