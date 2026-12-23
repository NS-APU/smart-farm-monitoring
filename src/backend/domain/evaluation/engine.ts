/**
 * 評価エンジン（ドメイン層の純粋関数）。
 * 「集計済みの入力・判断基準 → ステータス・診断メッセージ・推奨アクション」を、
 * 外部（DB・時刻・ネットワーク）に依存せず計算する（architecture.md 7章）。
 *
 * 判定のルール（evaluation.md）:
 * - 複数の指標は、最も悪い判定を最終ステータスとする
 * - 判定に必要なデータが未取得、判断基準が未設定、または、判定できた指標がすべて正常で、算出できない（分母が 0）指標が残る場合は「不明」
 * - 一部の指標が算出できなくても、判定できた指標に「異常」「注意」があれば、その最も悪い判定を採る（部分判定）
 * - 環境適応性は、取得できた指標だけで判定する（すべて正常なら「正常」）
 */

import {
  STATUS_INDICATOR_ID,
  formatMetricValue,
  getMetricMeta,
} from '@smart-farm/shared/constants/metrics';
import {
  STATUS_LABELS,
  type EvaluationStatus,
  type Horizon,
  type JudgedStatus,
  type UnknownReason,
} from '@smart-farm/shared/constants/status';
import type { ViewpointCriteria } from '@smart-farm/shared/schemas/criteria';
import type { StatusDetail } from '@smart-farm/shared/schemas/evaluation';
import { STATUS_CODE_ITEM_KEY, findItemDefinition } from '@smart-farm/shared/constants/items';
import { type Measures, type MetricValueMap, type ViewpointDefinition } from './definition.ts';
import { judgeByCriterion, worstJudgedStatus } from './grading.ts';
import { buildDiagnosticMessage, buildRecommendedAction } from './messages.ts';

export interface HorizonEvaluationInput {
  readonly definition: ViewpointDefinition;
  readonly measures: Measures;
  /** 判定に使う判断基準（既定値、または変更後）。 */
  readonly criteria: ViewpointCriteria;
  /**
   * 評価の視点。短期（「現在」）は、分母が 0 で算出できないのを、待てば解消する（累積のリセットの直後）として、
   * 「不明」の理由を、待てば解消する理由（`BELOW_MIN_COUNT`）にする。長期・省略は、データ不足（ADR-0028 の D-1）。
   * ステータスコードのカテゴリを判定に使うのも、短期だけ（ADR-0029）。
   */
  readonly horizon?: Horizon;
}

export interface HorizonEvaluation {
  readonly status: EvaluationStatus;
  readonly metrics: MetricValueMap;
  readonly indicatorStatuses: Readonly<Record<string, EvaluationStatus>>;
  readonly statusDetail: StatusDetail | null;
  readonly diagnosticMessage: string;
  readonly recommendedAction: string;
  /** 「不明」の理由の種類。「不明」以外は null。 */
  readonly unknownReason: UnknownReason | null;
}

function labelOfInput(inputKey: string): string {
  if (inputKey === STATUS_CODE_ITEM_KEY) {
    return getMetricMeta(STATUS_INDICATOR_ID).label;
  }
  return findItemDefinition(inputKey)?.label ?? inputKey;
}

/** ステータスコードのカテゴリを、この視点の判定に使うか（「現在」だけ。ADR-0029）。 */
function usesStatusIndicator(
  definition: ViewpointDefinition,
  horizon: Horizon | undefined,
): boolean {
  return definition.usesStatusIndicator && horizon === 'SHORT';
}

function findMissingInputs(
  definition: ViewpointDefinition,
  measures: Measures,
  horizon: Horizon | undefined,
): string[] {
  return definition.requiredInputs.filter((inputKey) => {
    if (inputKey === STATUS_CODE_ITEM_KEY) {
      // 判定に使わない視点では、未取得でも「不明」にしない
      return usesStatusIndicator(definition, horizon) && measures.status === null;
    }
    return measures.values[inputKey] === undefined;
  });
}

function unknownResult(
  definition: ViewpointDefinition,
  horizon: Horizon | undefined,
  measures: Measures,
  metrics: MetricValueMap,
  indicatorStatuses: Record<string, EvaluationStatus>,
  reason: string,
  unknownReason: UnknownReason,
  isCustomCriteria: boolean,
): HorizonEvaluation {
  return {
    status: 'UNKNOWN',
    metrics,
    indicatorStatuses,
    statusDetail: usesStatusIndicator(definition, horizon) ? measures.status : null,
    diagnosticMessage: buildDiagnosticMessage({
      viewpointId: definition.id,
      status: 'UNKNOWN',
      reason,
      unknownReason,
      details: [],
      isCustomCriteria,
    }),
    recommendedAction: buildRecommendedAction(definition, 'UNKNOWN', unknownReason),
    unknownReason,
  };
}

/** 指標ごとの判定と、最終ステータスを決めるための材料（メトリクスと判断基準から求める）。 */
interface MetricJudgement {
  readonly indicatorStatuses: Record<string, EvaluationStatus>;
  readonly judgements: JudgedStatus[];
  readonly details: string[];
  /** 算出できなかった指標（取得できた指標だけで判定する観点〔環境適応性〕では空）。 */
  readonly uncomputable: string[];
  readonly unconfigured: string[];
}

/** 観点の例外（算出できない指標があっても判定できる場合）に当たれば、算出できない指標を、その判定に置き換える。 */
function applyExceptionalJudgement(
  definition: ViewpointDefinition,
  metrics: MetricValueMap,
  judgement: MetricJudgement,
): void {
  const exception = definition.exceptionalJudgement?.(metrics) ?? null;
  if (exception === null || judgement.uncomputable.length === 0) {
    return;
  }
  for (const indicator of definition.judgedIndicators) {
    if ((metrics[indicator] ?? null) === null) {
      judgement.indicatorStatuses[indicator] = exception.status;
    }
  }
  judgement.uncomputable.length = 0;
  judgement.judgements.push(exception.status);
  judgement.details.push(`${exception.detail}（${STATUS_LABELS[exception.status]}）`);
}

/**
 * メトリクス・ステータスコードのカテゴリ・判断基準から、指標ごとの判定を求める。評価（`evaluateHorizon`）と、
 * 保存済みの結果の再判定（`rejudgeStatus`。判断基準の影響のプレビュー）が、同じ判定になるように、ここに 1 か所だけ置く。
 */
function judgeMetrics(
  definition: ViewpointDefinition,
  horizon: Horizon | undefined,
  metrics: MetricValueMap,
  status: StatusDetail | null,
  criteria: ViewpointCriteria,
): MetricJudgement {
  const judgement: MetricJudgement = {
    indicatorStatuses: {},
    judgements: [],
    details: [],
    uncomputable: [],
    unconfigured: [],
  };
  for (const indicator of definition.judgedIndicators) {
    const criterion = criteria.criteria.find((candidate) => candidate.indicator === indicator);
    const value = metrics[indicator] ?? null;
    if (criterion === undefined) {
      judgement.unconfigured.push(getMetricMeta(indicator).label);
      judgement.indicatorStatuses[indicator] = 'UNKNOWN';
    } else {
      const judged = value === null ? 'UNKNOWN' : judgeByCriterion(criterion, value);
      if (judged === 'UNKNOWN' || value === null) {
        if (!definition.allowsPartialJudgement) {
          judgement.uncomputable.push(getMetricMeta(indicator).label);
        }
        judgement.indicatorStatuses[indicator] = 'UNKNOWN';
      } else {
        judgement.indicatorStatuses[indicator] = judged;
        judgement.judgements.push(judged);
        judgement.details.push(
          `${criterion.label} ${formatMetricValue(indicator, value)}（${STATUS_LABELS[judged]}）`,
        );
      }
    }
  }

  applyExceptionalJudgement(definition, metrics, judgement);

  if (usesStatusIndicator(definition, horizon) && status !== null) {
    judgement.indicatorStatuses[STATUS_INDICATOR_ID] = status.category;
    judgement.judgements.push(status.category);
    judgement.details.push(`ステータス ${status.name}（${STATUS_LABELS[status.category]}）`);
  }
  return judgement;
}

/**
 * 指標ごとの判定から、最終ステータス（判定できなければ、「不明」の理由と種類）を決める。
 * 判断基準が未設定の指標があれば「不明」。算出できない指標があるときは、判定できた指標（ステータスコード・例外の判定を含む）に
 * 「異常」「注意」があれば、その最も悪い判定を採り（判定できなかった指標を `undetermined` に示す）、すべて正常（または 1 つもない）なら「不明」（安全側）。
 * 分母が 0 で算出できないときの「不明」は、短期（「現在」）なら、待てば解消する（累積のリセットの直後など）、長期なら、データ不足。それ以外は、データ不足。
 */
function decideOutcome(
  judgement: MetricJudgement,
  uncomputableIsTransient: boolean,
):
  | { readonly worst: JudgedStatus; readonly undetermined: readonly string[] }
  | { readonly reason: string; readonly unknownReason: UnknownReason } {
  if (judgement.unconfigured.length > 0) {
    return {
      reason: `判断基準が未設定の指標: ${judgement.unconfigured.join('、')}`,
      unknownReason: 'DATA_SHORTAGE',
    };
  }
  const worst = worstJudgedStatus(judgement.judgements);
  if (judgement.uncomputable.length > 0) {
    if (worst === 'ERROR' || worst === 'CAUTION') {
      return { worst, undetermined: judgement.uncomputable };
    }
    return {
      reason: `算出できない指標: ${judgement.uncomputable.join('、')}（収穫数や稼働時間が 0 などのため）`,
      unknownReason: uncomputableIsTransient ? 'BELOW_MIN_COUNT' : 'DATA_SHORTAGE',
    };
  }
  return worst === null
    ? { reason: '観測値が1つも取得できていません', unknownReason: 'DATA_SHORTAGE' }
    : { worst, undetermined: [] };
}

/**
 * 範囲外のため算出できない指標があるとき、「不明」の理由を、その旨に置き換える
 * （「収穫数や稼働時間が 0 などのため」とは、原因が違うため。入力の確認を促す）。範囲外の指標がなければ、そのまま。
 */
function reasonWithNotes(
  definition: ViewpointDefinition,
  measures: Measures,
  judgement: MetricJudgement,
  reason: string,
): string {
  const notes = definition.uncomputableNotes?.(measures.values) ?? [];
  if (
    notes.length === 0 ||
    judgement.unconfigured.length > 0 ||
    judgement.uncomputable.length === 0
  ) {
    return reason;
  }
  return `算出できない指標: ${judgement.uncomputable.join('、')}。${notes.join('')}`;
}

/** 1つの視点（短期または長期）の評価。 */
export function evaluateHorizon(input: HorizonEvaluationInput): HorizonEvaluation {
  const { definition, measures, criteria, horizon } = input;
  const isCustomCriteria = !criteria.isDefault;
  const metrics = definition.computeMetrics(measures.values);

  const missingInputs = findMissingInputs(definition, measures, horizon);
  if (missingInputs.length > 0) {
    const reason = `未取得の項目: ${missingInputs.map(labelOfInput).join('、')}`;
    return unknownResult(
      definition,
      horizon,
      measures,
      metrics,
      {},
      reason,
      'DATA_SHORTAGE',
      isCustomCriteria,
    );
  }

  const judgement = judgeMetrics(definition, horizon, metrics, measures.status, criteria);
  const outcome = decideOutcome(judgement, horizon === 'SHORT');
  if ('reason' in outcome) {
    return unknownResult(
      definition,
      horizon,
      measures,
      metrics,
      judgement.indicatorStatuses,
      reasonWithNotes(definition, measures, judgement, outcome.reason),
      outcome.unknownReason,
      isCustomCriteria,
    );
  }

  return {
    status: outcome.worst,
    metrics,
    indicatorStatuses: judgement.indicatorStatuses,
    statusDetail: usesStatusIndicator(definition, horizon) ? measures.status : null,
    diagnosticMessage: buildDiagnosticMessage({
      viewpointId: definition.id,
      status: outcome.worst,
      reason: '',
      details: judgement.details,
      detailStatuses: judgement.judgements,
      undetermined: outcome.undetermined,
      isCustomCriteria,
    }),
    recommendedAction: buildRecommendedAction(definition, outcome.worst),
    unknownReason: null,
  };
}

export interface RejudgeInput {
  readonly definition: ViewpointDefinition;
  /** 保存済みの結果の視点（ステータスコードのカテゴリは、短期の結果だけで判定に使う）。省略は長期。 */
  readonly horizon?: Horizon;
  /** 保存済みの結果の、ステータス・メトリクス・ステータスコードのカテゴリ。 */
  readonly status: EvaluationStatus;
  readonly metrics: MetricValueMap;
  readonly statusDetail: StatusDetail | null;
  /** 保存済みの結果の、指標ごとの判定（「不明」の結果が、未取得の項目によるもの〔空〕か、指標の判定に進んだもの〔空でない〕かを見分けるのに使う）。 */
  readonly indicatorStatuses: Readonly<Record<string, EvaluationStatus>>;
  /** 当てる判断基準（現在の基準、または入力途中の基準）。 */
  readonly criteria: ViewpointCriteria;
}

/**
 * 保存済みの評価結果（観測値は読まない）に、判断基準を当てて、ステータスを求め直す（判断基準の影響のプレビュー。SC-13-2）。
 * 「不明」の結果のうち、判定に必要な項目が未取得のもの（指標ごとの判定が空。メトリクスだけでは、未取得と算出できないを見分けられない）は、
 * 判断基準によらないため、「不明」のまま（再判定の対象外）。
 * それ以外は、評価と同じ判定（`judgeMetrics`・`decideOutcome`）を、保存済みのメトリクスに当てる
 * （「不明」でも、算出できない指標があるだけなら、閾値しだいで、一部の指標の「異常」「注意」を採る）。
 */
export function rejudgeStatus(input: RejudgeInput): EvaluationStatus {
  if (input.status === 'UNKNOWN' && Object.keys(input.indicatorStatuses).length === 0) {
    return 'UNKNOWN';
  }
  const outcome = decideOutcome(
    judgeMetrics(
      input.definition,
      input.horizon,
      input.metrics,
      input.statusDetail,
      input.criteria,
    ),
    // ステータスだけを使う（「不明」の理由の種類は使わない）
    false,
  );
  return 'worst' in outcome ? outcome.worst : 'UNKNOWN';
}
