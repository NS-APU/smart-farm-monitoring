/**
 * 観点の定義と、評価の入出力の型（ドメイン層）。
 * 観点の追加は、定義の追加（viewpoints/）と判断基準の既定値（shared/constants/default-criteria.ts）の追加で行う
 * （NFR-2.7, NFR-8.2、architecture.md 7章）。
 */

import type { JudgedStatus } from '@smart-farm/shared/constants/status';
import type { ShortWindowKind, ViewpointId } from '@smart-farm/shared/constants/viewpoints';
import type { StatusDetail } from '@smart-farm/shared/schemas/evaluation';

/** 期間で集計した入力値。取得できていない項目は、キーを持たない（0 で代用しない）。 */
export type MeasureValues = Readonly<Record<string, number>>;

/** 集計済みの入力（観測値 → 評価の入力）。 */
export interface Measures {
  readonly values: MeasureValues;
  /** ステータスコード（短期は最新、長期は期間内で最も悪いカテゴリ）。未取得は null。 */
  readonly status: StatusDetail | null;
  /**
   * 最新の値で評価したとき（短期・LATEST）の、項目ごとの、使った値の計測日時（ミリ秒。ステータスコードは `statusCode`）。
   * 使った値がない項目は含めない。観点が使う項目の分だけを、取得時刻にする（`scope-evaluator`）。
   */
  readonly latestObservedMs?: Readonly<Record<string, number>>;
}

export type MetricValueMap = Readonly<Record<string, number | null>>;

/**
 * 「現在」（短期の評価）の窓の種類（ADR-0028 の D-1）。定義は、画面と共有する（`shared/constants/viewpoints.ts`）。
 * - LATEST: 最新の値（収穫速度・環境適応性）。古さの上限は、設備ごと（scope-evaluator の `ShortBasis`）
 */
export type { ShortWindowKind };

export interface ShortWindow {
  readonly kind: ShortWindowKind;
}

/** 指標が算出できなくても、メトリクスから判定できる場合の例外の判定（`ViewpointDefinition.exceptionalJudgement`）。 */
export interface ExceptionalJudgement {
  readonly status: JudgedStatus;
  /** 診断メッセージに示す根拠（判定の文言は、エンジンが付ける）。 */
  readonly detail: string;
}

export interface ViewpointDefinition {
  readonly id: ViewpointId;
  /** 「現在」（短期評価）の窓。持たない観点は null（重点 2 観点だけが持つ。ADR-0028 の D-1）。 */
  readonly shortWindow: ShortWindow | null;
  /** 短期評価を持つか（`shortWindow` から導出する）。 */
  readonly hasShortHorizon: boolean;
  /** 判断基準（criteria の indicator）で判定する指標。 */
  readonly judgedIndicators: readonly string[];
  /**
   * ステータスコードのカテゴリを、「現在」（短期の評価）の判定に使うか（判断基準は編集できない。FR-5.7）。
   * 「期間の評価」では使わない（収穫速度の「現在」だけ。ADR-0029）。
   */
  readonly usesStatusIndicator: boolean;
  /** 一部の指標が取得できなくても、判定できた指標がすべて正常なら「正常」とするか（環境適応性）。ほかの観点は、判定できた指標に異常・注意があればそれを採り、すべて正常なら「不明」（evaluation.md 4 章）。 */
  readonly allowsPartialJudgement: boolean;
  /** 未取得ならば「不明」とする入力項目（項目の識別子。ステータスコードは statusCode）。 */
  readonly requiredInputs: readonly string[];
  /** ダッシュボードに出す主要メトリクス。 */
  readonly dashboardMetrics: readonly string[];
  /** 詳細画面に出す全メトリクス。 */
  readonly detailMetrics: readonly string[];
  /** 注意・異常のときの推奨アクション（文言は暫定。Q-010）。 */
  readonly attentionAction: string;
  /**
   * 分母が 0 などで指標が算出できないときの、観点ごとの例外（evaluation.md 4 章）。メトリクスだけから判定する
   * （評価と、保存済みの結果の再判定で、同じ判定にするため）。例外に当たれば、算出できない指標があっても、この判定にする。省略は、例外なし。
   */
  exceptionalJudgement?(metrics: MetricValueMap): ExceptionalJudgement | null;
  /** メトリクスを算出する純粋関数。算出できない（分母が 0・範囲外など）メトリクスは null。 */
  computeMetrics(values: MeasureValues): MetricValueMap;
  /**
   * 算出できない指標の補足（範囲外のため算出できない理由など）。「不明」の診断メッセージの理由に、続けて示す。
   * 範囲外の指標があるときだけ、文を返す。省略は、補足なし。
   */
  uncomputableNotes?(values: MeasureValues): readonly string[];
}

/** 観点の定義の記述。主要メトリクスを省略すると、判定する指標と同じになる（多くの観点で同じ）。 */
export type ViewpointSpec = Omit<
  ViewpointDefinition,
  'dashboardMetrics' | 'shortWindow' | 'hasShortHorizon'
> & {
  readonly dashboardMetrics?: readonly string[];
  /** 省略すると、短期評価を持たない。 */
  readonly shortWindow?: ShortWindow;
};

export function defineViewpoint(spec: ViewpointSpec): ViewpointDefinition {
  return {
    ...spec,
    shortWindow: spec.shortWindow ?? null,
    hasShortHorizon: spec.shortWindow !== undefined,
    dashboardMetrics: spec.dashboardMetrics ?? spec.judgedIndicators,
  };
}
