/**
 * 評価の単位（設備のまとまり）の全観点・全視点の評価（純粋関数）。
 * 短期視点（「現在」。観点ごとの窓）・長期視点（当日〜90日）の窓を決め、観点ごとに集計 → 判定 → メッセージ付与までを行う。
 * 入力（観測値・判断基準・時刻）はアプリケーション層が渡す。
 */

import {
  PERIOD_DAYS_OPTIONS,
  type Horizon,
  type PeriodDays,
} from '@smart-farm/shared/constants/status';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { ViewpointCriteria } from '@smart-farm/shared/schemas/criteria';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import { isCumulativeItem } from '@smart-farm/shared/constants/items';
import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import { MS_PER_HOUR, MS_PER_MINUTE, startOfJstDay } from '@smart-farm/shared/time';
import { evaluateHorizon, type HorizonEvaluation } from './engine.ts';
import type { Measures, ShortWindowKind, ViewpointDefinition } from './definition.ts';
import {
  aggregateMeasures,
  createBaselineIndex,
  usableObservedMs,
  type CoverageEquipment,
  type ExpectedStreams,
  type Point,
} from './measures.ts';
import { getViewpointDefinition } from './viewpoints/registry.ts';
import { viewpointSourceItemKeys } from './viewpoints/source-items.ts';

/**
 * 最新の値の窓の長さ（直近の時間）。古さの上限が決まらない設備（手動入力だけの設備・ハウス自身の観測値）の、「現在」の窓
 * （ADR-0028 の D-1）。手動入力が評価に使われるかの判定（manual-usage）は、短期の窓を、この長さで近似する。
 */
export const SHORT_HORIZON_HOURS = 24;

/**
 * 「現在」（短期の評価）だけを、手動入力の保存の直後に同期して評価するときに、読む観測値の日数。
 * 短期の窓は直近 24 時間だが、累積の項目の基準（窓の直前の値）は、取得元（自動取り込み・手動入力）ごとに、使える品質の最新の値を使う。
 * 24 時間分だけを読むと、基準が、全期間を読んだ評価（定期の評価）と違うことがあるため、7 日分を読む（7 日の範囲の中の基準は、同じ規則で求まる。
 * 7 日より前の基準は、設備・項目ごとの最新の値〔取得元・品質を問わない〕。評価が 90 日を読むときの、90 日より前の基準と同じ扱い）。
 */
export const CURRENT_EVALUATION_READ_DAYS = 7;

/**
 * 評価の期間（窓）。長期は当日〜90 日（直近の時間数で表す）。短期は、観点ごとの窓の種類（`shortWindow`）で決まる
 * （`hours` は、最新の値の窓の既定の長さ〔24 時間〕。窓の開始は `windowStart`）。
 */
export interface EvaluationWindow {
  readonly horizon: Horizon;
  readonly periodDays: PeriodDays | null;
  readonly hours: number;
  /** 短期の窓の種類（長期は null）。 */
  readonly shortWindow: ShortWindowKind | null;
}

/** 観点が評価する窓（短期は、短期の評価を持つ観点〔窓の種類がある〕だけ）。 */
export function evaluationWindows(shortWindow: ShortWindowKind | null): EvaluationWindow[] {
  const windows: EvaluationWindow[] = [];
  if (shortWindow !== null) {
    windows.push({ horizon: 'SHORT', periodDays: null, hours: SHORT_HORIZON_HOURS, shortWindow });
  }
  for (const periodDays of PERIOD_DAYS_OPTIONS) {
    windows.push({ horizon: 'LONG', periodDays, hours: periodDays * 24, shortWindow: null });
  }
  return windows;
}

/**
 * 「現在」（短期）の、最新の値の古さの上限の決め方。上限（分）は、設備の「データが古い」の基準（取得間隔 × 設定の倍数、最低 3 分）で、
 * 自動取り込みの対象の設備だけが持つ。上限がない（手動入力だけの設備・ハウス自身の観測値）は、24 時間の窓。
 * 上限を超えた値も、本日（日本時間の 0 時から）の記録なら、使って判定する。上限は、評価に使う値の範囲ではなく、「古いデータ」と示す基準として使う
 * （`basisStale`。使った値のどれかの計測日時が、上限を超えているとき）。
 */
export interface ShortBasis {
  readonly staleLimitMinutes?: number | undefined;
}

/**
 * 窓の開始。最新の値で、古さの上限がある設備は、本日（日本時間）の 0 時と、評価時刻から古さの上限だけ前の、早い方
 * （計測日時が、これより前の値は使わない。0 時の直前の、新しい値が、0 時を境に消えないよう、早い方にする）。
 * 上限がない設備は、評価時刻から 24 時間前。
 */
export function windowStart(window: EvaluationWindow, now: Date, basis: ShortBasis): Date {
  if (window.shortWindow === 'LATEST' && basis.staleLimitMinutes !== undefined) {
    return new Date(
      Math.min(
        startOfJstDay(now).getTime(),
        now.getTime() - basis.staleLimitMinutes * MS_PER_MINUTE,
      ),
    );
  }
  return new Date(now.getTime() - window.hours * MS_PER_HOUR);
}

export interface ScopeEvaluationInput {
  /** 評価の単位に含まれる設備の観測値（最長の期間の分）。 */
  readonly observations: readonly Observation[];
  /** 累積の項目の基準にする、`observations` の範囲より前の観測値（設備・項目ごとの、直前の値。D-26）。 */
  readonly baselineObservations?: readonly Observation[];
  readonly now: Date;
  readonly viewpointIds: readonly ViewpointId[];
  readonly criteriaOf: (viewpointId: ViewpointId) => ViewpointCriteria;
  readonly statusCodes: ReadonlyMap<string, StatusCodeDefinition>;
  readonly expectedStreams: ExpectedStreams;
  readonly coverageSlotMinutes: number;
  /** データ活用度合いを、設備ごとの間隔で数える設備（`AggregationInput.coverageEquipment`）。 */
  readonly coverageEquipment?: readonly CoverageEquipment[];
  /** 手動入力のスロットを数え始める下限（`AggregationInput.coverageManualSince`）。 */
  readonly coverageManualSince?: Date;
  /**
   * 評価する視点。省略すると、短期・長期のすべて。`['SHORT']` なら、短期だけ（短期を持つ観点だけ結果が出る）。
   * 手動入力の保存の直後に、「現在」（短期の評価）だけを、同期して評価するために使う。
   */
  readonly horizons?: readonly Horizon[] | undefined;
  /** 「現在」の、最新の値の古さの上限。省略すると、24 時間の窓（手動入力だけの設備・ハウス自身の観測値）。 */
  readonly shortBasis?: ShortBasis | undefined;
}

export interface EvaluationDraft {
  readonly viewpointId: ViewpointId;
  readonly horizon: Horizon;
  readonly periodDays: PeriodDays | null;
  readonly evaluation: HorizonEvaluation;
  readonly evaluatedFrom: Date;
  readonly evaluatedTo: Date;
  readonly criteriaVersion: string;
  readonly isCustomCriteria: boolean;
  /** 最新の値で評価した「現在」で、使った値のうち最も新しい計測日時（取得時刻）。それ以外は null。 */
  readonly basisObservedAt: Date | null;
  /**
   * 古いデータで判定したか（最新の値で評価した「現在」だけ。ほかは undefined）。使った値（観点の入力の項目。ステータスコードを含む）の
   * 計測日時のうち、最も古いものが、古さの上限を超えているとき true（新しい項目が、古い項目を隠さない）。上限がない設備は、常に false。
   */
  readonly basisStale?: boolean | undefined;
}

/**
 * 最新の値で評価した「現在」の、取得時刻: 観点が使う項目の、使った値の計測日時のうち、最も新しいもの。
 * 集計は、観点に依らず共有するため、観点が使わない項目の値を、取得時刻に含めない。最新の値で評価していない窓・使った値がなければ null。
 */
export function basisObservedAtOf(
  definition: ViewpointDefinition,
  measures: Measures,
): Date | null {
  const observedMs = (viewpointSourceItemKeys(definition) ?? []).flatMap((itemKey) => {
    const ms = measures.latestObservedMs?.[itemKey];
    return ms === undefined ? [] : [ms];
  });
  return observedMs.length === 0 ? null : new Date(Math.max(...observedMs));
}

/**
 * 最新の値で使った値の、最も古い計測日時（ミリ秒）: 観点が使う項目（`basisObservedAtOf` と同じ）のうち、値がある項目の計測日時の最小。
 * 使った値がなければ undefined。古いデータかどうかは、これで決める（最も新しい値〔取得時刻〕では、新しい項目が古い項目を隠す）。
 */
function oldestUsedObservedMs(
  definition: ViewpointDefinition,
  measures: Measures,
): number | undefined {
  const observedMs = (viewpointSourceItemKeys(definition) ?? []).flatMap((itemKey) => {
    const ms = measures.latestObservedMs?.[itemKey];
    return ms === undefined ? [] : [ms];
  });
  return observedMs.length === 0 ? undefined : Math.min(...observedMs);
}

export function evaluateScope(input: ScopeEvaluationInput): EvaluationDraft[] {
  const drafts: EvaluationDraft[] = [];
  const nowMs = input.now.getTime();
  // 計測日時・受信日時の解釈と、評価に使えるかの判定は、観測値ごとに1度だけ行う（窓ごと・観点ごとに、全観測値を解釈し直さない。V-072）。
  // 窓（from〜to）の点は、解釈済みの点から、計測日時の範囲で絞る（元の順序を保つ）
  const usablePoints: Point[] = [];
  for (const observation of input.observations) {
    const observedMs = usableObservedMs(observation, nowMs);
    if (observedMs !== undefined) {
      usablePoints.push({ observation, observedMs });
    }
  }
  // 累積の項目の基準（窓より前の、最も新しい値）は、候補を 1 回だけ並べた索引から、窓の開始ごとに引く（窓ごとに、全件を走査し直さない）
  const baselineIndex = createBaselineIndex(
    [...(input.baselineObservations ?? []), ...input.observations],
    nowMs,
  );
  // 集計の結果は、観点に依存しない（観測値・視点・窓・設備の構成だけで決まる）。同じ窓は、観点をまたいで共有する（V-072）
  const measuresCache = new Map<string, Measures>();
  const shortBasis = input.shortBasis ?? {};
  // 自動取り込みの対象の設備（古さの上限がある）は、累積の値に、自動だけを使う（手動を混ぜない。D-26）
  const autoOnly = shortBasis.staleLimitMinutes !== undefined;

  /** 窓（`from` から評価時刻まで）の集計。`snapshotItemKeys` は、最新の値の窓で、同じ記録からそろえる累積の項目（それ以外は空）。 */
  const measuresOf = (
    window: EvaluationWindow,
    from: Date,
    snapshotItemKeys: readonly string[],
  ): Measures => {
    const latestKey = window.shortWindow === 'LATEST' ? snapshotItemKeys.join(',') : '-';
    const cacheKey = `${window.horizon}|${String(from.getTime())}|${latestKey}`;
    const cached = measuresCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
    const fromMs = from.getTime();
    const measures = aggregateMeasures({
      usablePoints: usablePoints.filter(
        ({ observedMs }) => observedMs >= fromMs && observedMs <= nowMs,
      ),
      baselines: baselineIndex.before(fromMs),
      horizon: window.horizon,
      ...omitUndefined({
        latest: window.shortWindow === 'LATEST' ? { snapshotItemKeys, autoOnly } : undefined,
      }),
      from,
      to: input.now,
      statusCodes: input.statusCodes,
      expectedStreams: input.expectedStreams,
      coverageSlotMinutes: input.coverageSlotMinutes,
      ...omitUndefined({
        coverageEquipment: input.coverageEquipment,
        coverageManualSince: input.coverageManualSince,
      }),
    });
    measuresCache.set(cacheKey, measures);
    return measures;
  };

  for (const viewpointId of input.viewpointIds) {
    const definition = getViewpointDefinition(viewpointId);
    const criteria = input.criteriaOf(viewpointId);
    for (const window of evaluationWindows(definition.shortWindow?.kind ?? null)) {
      if (input.horizons !== undefined && !input.horizons.includes(window.horizon)) {
        continue;
      }
      const from = windowStart(window, input.now, shortBasis);
      // 最新の値の評価は、同じ記録からそろえる累積の項目（観点の必須の入力のうち、累積の項目）を、集計に渡す
      const snapshotItemKeys =
        window.shortWindow === 'LATEST' ? definition.requiredInputs.filter(isCumulativeItem) : [];
      const measures = measuresOf(window, from, snapshotItemKeys);
      const evaluation = evaluateHorizon({
        definition,
        measures,
        criteria,
        horizon: window.horizon,
      });
      const basisObservedAt = basisObservedAtOf(definition, measures);
      // 古いデータで判定したか（最新の値で評価する窓だけ。上限がない設備は false）。最も古い値で決める（境界: 上限ちょうどは、古くない）
      const oldestMs = oldestUsedObservedMs(definition, measures);
      const basisStale =
        window.shortWindow === 'LATEST'
          ? shortBasis.staleLimitMinutes !== undefined &&
            oldestMs !== undefined &&
            nowMs - oldestMs > shortBasis.staleLimitMinutes * MS_PER_MINUTE
          : undefined;
      drafts.push({
        viewpointId,
        horizon: window.horizon,
        periodDays: window.periodDays,
        evaluation,
        evaluatedFrom: from,
        evaluatedTo: input.now,
        criteriaVersion: criteria.version,
        isCustomCriteria: !criteria.isDefault,
        basisObservedAt,
        basisStale,
      });
    }
  }
  return drafts;
}
