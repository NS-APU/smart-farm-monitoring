/**
 * 参照（Query）: 観点の詳細（UC-02・UC-04・UC-21。SC-03・SC-04）と、メトリクス・評価の推移（UC-03）。
 * - 詳細: 保存済みの最新の評価結果を読むだけで、この呼び出しでは評価しない（NFR-3.4）
 * - 推移: 観測値から、評価と同じ集計・算出式で、区間ごとのメトリクスを求める。ハウスを選んだとき、ロボットの観点・環境適応性は、
 *   配下の設備ごとに求めて、区間ごとに最悪の設備の系列を採る（評価と同じ。D-19。`worst-series.ts`）。評価の推移は、
 *   評価の状態変化の履歴から返す（architecture.md 4.3。FR-6.10）
 */

import { AppError } from '@smart-farm/shared/errors';
import { CUMULATIVE_ITEM_KEYS, satisfactionItemKey } from '@smart-farm/shared/constants/items';
import type { Horizon, PeriodDays } from '@smart-farm/shared/constants/status';
import {
  SATISFACTION_TARGET_VIEWPOINT_IDS,
  defaultPeriodDays,
  findViewpointMeta,
  viewpointsForEquipmentType,
  type ViewpointMeta,
} from '@smart-farm/shared/constants/viewpoints';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type {
  EvaluationResult,
  HorizonDiagnosis,
  MetricRow,
  RadarPoint,
  SeriesResponse,
  ViewpointDetailResponse,
} from '@smart-farm/shared/schemas/evaluation';
import { JST_OFFSET_MINUTES } from '@smart-farm/shared/time';
import { combineHorizonStatuses } from '../../domain/evaluation/grading.ts';
import type { ViewpointDefinition } from '../../domain/evaluation/definition.ts';
import {
  computeMetricSeries,
  planBuckets,
  type SeriesInput,
} from '../../domain/evaluation/series.ts';
import { aggregateWorstSeries } from '../../domain/evaluation/worst-series.ts';
import { getViewpointDefinition } from '../../domain/evaluation/viewpoints/registry.ts';
import { requireActiveEquipment } from '../equipment/require-active-equipment.ts';
import type { CriteriaService } from '../evaluation/criteria-service.ts';
import {
  coverageEquipmentOf,
  coverageManualSinceOf,
  memberEquipmentOf,
  resolveEvaluationScope,
} from '../evaluation/scope.ts';
import type { ClockPort } from '../ports/clock-port.ts';
import type { Repositories } from '../ports/repositories.ts';
import type { AppSettings } from '../settings.ts';
import {
  findHorizonResults,
  basisStaleOf,
  selectDisplayedResult,
  unknownReasonFields,
} from './evaluation-selection.ts';

export interface ViewpointQueryParams {
  readonly equipmentId: EquipmentId;
  readonly viewpointId: string;
  readonly horizon: Horizon;
  /** 長期の期間。指定しなければ、観点の既定の期間（満足度は 30 日、ほかは 7 日）。 */
  readonly periodDays?: PeriodDays | undefined;
}

export interface ViewpointQuery {
  detail(params: ViewpointQueryParams): Promise<ViewpointDetailResponse>;
  series(params: ViewpointQueryParams): Promise<SeriesResponse>;
}

export interface ViewpointQueryDeps {
  readonly repositories: Pick<
    Repositories,
    'equipment' | 'evaluations' | 'observations' | 'statusCodes'
  >;
  readonly criteria: CriteriaService;
  readonly settings: Pick<AppSettings, 'defaultIngestionIntervalMinutes' | 'staleAfterIntervals'>;
  readonly clock: ClockPort;
}

interface Target {
  readonly equipment: Equipment;
  readonly allEquipment: readonly Equipment[];
  readonly meta: ViewpointMeta;
  readonly definition: ViewpointDefinition;
}

function toDiagnosis(result: EvaluationResult): HorizonDiagnosis {
  return {
    horizon: result.horizon,
    periodDays: result.periodDays,
    status: result.status,
    diagnosticMessage: result.diagnosticMessage,
    recommendedAction: result.recommendedAction,
    statusDetail: result.statusDetail,
    isCustomCriteria: result.isCustomCriteria,
    criteriaVersion: result.criteriaVersion,
    evaluatedFrom: result.evaluatedFrom,
    evaluatedTo: result.evaluatedTo,
    evaluatedAt: result.evaluatedAt,
    ...unknownReasonFields(result),
    // 古いデータで判定したか（「現在」だけ）
    ...(result.horizon === 'SHORT' ? { basisStale: basisStaleOf(result) } : {}),
  };
}

/** 満足度のレーダーチャートの軸（満足度以外の9観点。未入力は null）。 */
function radarOf(display: EvaluationResult | undefined): RadarPoint[] {
  return SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId) => ({
    viewpointId,
    name: findViewpointMeta(viewpointId)?.name ?? viewpointId,
    score: display?.metrics[satisfactionItemKey(viewpointId)] ?? null,
  }));
}

export function createViewpointQuery(deps: ViewpointQueryDeps): ViewpointQuery {
  const { repositories, criteria, settings, clock } = deps;

  /** 設備と観点を確認する。存在しない設備・観点、その設備では評価しない観点は、NOT_FOUND。 */
  async function resolveTarget(params: ViewpointQueryParams): Promise<Target> {
    const equipment = await requireActiveEquipment(repositories.equipment, params.equipmentId);
    const meta = findViewpointMeta(params.viewpointId);
    if (meta === undefined) {
      throw new AppError('NOT_FOUND', '観点が見つかりません。');
    }
    if (!viewpointsForEquipmentType(equipment.equipmentType).some((item) => item.id === meta.id)) {
      throw new AppError('NOT_FOUND', 'この設備では評価しない観点です。');
    }
    return {
      equipment,
      allEquipment: await repositories.equipment.list(),
      meta,
      definition: getViewpointDefinition(meta.id),
    };
  }

  return {
    async detail(params) {
      const { meta, definition } = await resolveTarget(params);
      const periodDays = params.periodDays ?? defaultPeriodDays(meta.id);
      const latest = await repositories.evaluations.listLatest(params.equipmentId);
      const { shortResult, longResult } = findHorizonResults(latest, definition, periodDays);
      const { display, horizonUsed } = selectDisplayedResult(
        params.horizon,
        shortResult,
        longResult,
      );

      const metricRowsOf = (result: EvaluationResult | undefined): MetricRow[] =>
        definition.detailMetrics.map((metricId) => ({
          metricId,
          value: result?.metrics[metricId] ?? null,
          indicatorStatus: result?.indicatorStatuses[metricId] ?? null,
          isPrimary: definition.dashboardMetrics.includes(metricId),
        }));
      const metrics = metricRowsOf(display);

      return {
        equipmentId: params.equipmentId,
        viewpointId: meta.id,
        name: meta.name,
        horizon: params.horizon,
        periodDays,
        horizonUsed,
        hasShortHorizon: definition.hasShortHorizon,
        status:
          longResult === undefined
            ? 'UNKNOWN'
            : combineHorizonStatuses(shortResult?.status ?? null, longResult.status),
        isEvaluated: longResult !== undefined,
        short: shortResult === undefined ? null : toDiagnosis(shortResult),
        long: longResult === undefined ? null : toDiagnosis(longResult),
        selected: display === undefined ? null : toDiagnosis(display),
        metrics,
        currentMetrics: shortResult === undefined ? null : metricRowsOf(shortResult),
        criteria: await criteria.getEffective(meta.id),
        usesStatusIndicator: definition.usesStatusIndicator,
        radar: meta.id === 'satisfaction' ? radarOf(display) : null,
      };
    },

    async series(params) {
      const { equipment, allEquipment, meta, definition } = await resolveTarget(params);
      const horizonUsed: Horizon =
        params.horizon === 'SHORT' && definition.hasShortHorizon ? 'SHORT' : 'LONG';
      const requestedPeriodDays = params.periodDays ?? defaultPeriodDays(meta.id);
      const periodDays = horizonUsed === 'SHORT' ? null : requestedPeriodDays;
      const now = clock.now();
      // ハウスのロボットの観点・環境適応性は、配下の設備ごとに求める（評価と同じ。配下に、その観点を評価する設備がなければ、ハウス全体で 1 つ）
      const members = memberEquipmentOf(equipment, allEquipment).filter((member) =>
        viewpointsForEquipmentType(member.equipmentType).some((item) => item.id === meta.id),
      );
      const scopes =
        members.length === 0
          ? [resolveEvaluationScope(equipment, allEquipment)]
          : members.map((member) => resolveEvaluationScope(member, allEquipment));
      const equipmentIds = scopes.flatMap((scope) => scope.equipmentIds);

      const plan = planBuckets(now, horizonUsed, periodDays, JST_OFFSET_MINUTES);
      const from = plan.starts[0] ?? now;
      // 累積の項目の、最初の区間の基準（期間の直前の値）も読む（設備 × 項目の数の、少量の読み取り。D-26）
      const [observations, priorObservations] = await Promise.all([
        repositories.observations.findForEvaluation(equipmentIds, from, now),
        repositories.observations.findLatestBefore(equipmentIds, CUMULATIVE_ITEM_KEYS, from),
      ]);
      const statusCodeList = await repositories.statusCodes.list({ includeDeleted: true });
      const baseInput = {
        definition,
        now,
        horizon: horizonUsed,
        periodDays,
        statusCodes: new Map(statusCodeList.map((code) => [code.code, code])),
        coverageSlotMinutes: settings.defaultIngestionIntervalMinutes,
        timeZoneOffsetMinutes: JST_OFFSET_MINUTES,
      } satisfies Omit<
        SeriesInput,
        | 'observations'
        | 'priorObservations'
        | 'expectedStreams'
        | 'coverageEquipment'
        | 'coverageManualSince'
        | 'criteria'
      >;
      // 最悪の設備は、評価と同じ判定後のステータスで選ぶ（設備が 2 つ以上のときだけ、判断基準を読む）
      const effectiveCriteria =
        scopes.length > 1 ? await criteria.getEffective(meta.id) : undefined;
      const memberSeries = scopes.map((scope) => {
        const ids = new Set(scope.equipmentIds);
        return {
          equipmentId: scope.equipment.equipmentId,
          equipmentName: scope.equipment.name,
          result: computeMetricSeries({
            ...baseInput,
            observations:
              scopes.length === 1
                ? observations
                : observations.filter((item) => ids.has(item.equipmentId)),
            priorObservations:
              scopes.length === 1
                ? priorObservations
                : priorObservations.filter((item) => ids.has(item.equipmentId)),
            expectedStreams: scope.expectedStreams,
            coverageEquipment: coverageEquipmentOf(
              scope.equipment,
              allEquipment,
              settings.staleAfterIntervals,
            ),
            coverageManualSince: coverageManualSinceOf(scope.equipment, allEquipment),
            ...(effectiveCriteria === undefined ? {} : { criteria: effectiveCriteria }),
          }),
        };
      });
      const firstSeries = memberSeries[0];
      if (firstSeries === undefined) {
        throw new Error('推移の対象の設備がありません。');
      }
      const result = {
        bucket: firstSeries.result.bucket,
        from: firstSeries.result.from,
        metrics:
          memberSeries.length === 1
            ? firstSeries.result.metrics
            : aggregateWorstSeries(memberSeries),
      };

      const history = await repositories.evaluations.listStatusChanges(params.equipmentId, meta.id);
      const fromIso = result.from.toISOString();
      const initial = history.filter((entry) => entry.changedAt < fromIso).at(-1)?.status ?? null;
      const latest = await repositories.evaluations.listLatest(params.equipmentId);
      const { shortResult, longResult } = findHorizonResults(
        latest,
        definition,
        requestedPeriodDays,
      );

      return {
        equipmentId: params.equipmentId,
        viewpointId: meta.id,
        horizon: params.horizon,
        horizonUsed,
        periodDays,
        hasShortHorizon: definition.hasShortHorizon,
        bucket: result.bucket,
        from: fromIso,
        to: now.toISOString(),
        metrics: result.metrics,
        statusHistory: {
          initial,
          changes: history
            .filter((entry) => entry.changedAt >= fromIso)
            .map((entry) => ({ changedAt: entry.changedAt, status: entry.status })),
        },
        feedback: {
          short: shortResult === undefined ? null : toDiagnosis(shortResult),
          long: longResult === undefined ? null : toDiagnosis(longResult),
        },
      };
    },
  };
}
