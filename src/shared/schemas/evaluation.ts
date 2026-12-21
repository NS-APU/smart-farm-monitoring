/** 評価結果・ダッシュボードのスキーマ。data-dictionary.md 8.2、functional-specification.md 4.2。 */

import { z } from 'zod';
import {
  EquipmentIdSchema,
  EvaluationStatusSchema,
  HorizonSchema,
  IsoDateTimeSchema,
  JudgedStatusSchema,
  PeriodDaysSchema,
  UnknownReasonSchema,
  ViewpointIdSchema,
} from './common.ts';
import { ViewpointCriteriaSchema } from './criteria.ts';
import { HarvestInfoSchema } from './harvest.ts';

export const MetricValuesSchema = z.record(z.string(), z.number().nullable());
export type MetricValues = z.infer<typeof MetricValuesSchema>;

/** 判定に使ったステータスコード（ステータス指標がある観点。名称で表示する）。 */
export const StatusDetailSchema = z.object({
  code: z.string(),
  name: z.string(),
  category: JudgedStatusSchema,
});
export type StatusDetail = z.infer<typeof StatusDetailSchema>;

export const EvaluationResultSchema = z.object({
  equipmentId: EquipmentIdSchema,
  viewpointId: ViewpointIdSchema,
  horizon: HorizonSchema,
  /** 長期視点のみ。短期視点は null。 */
  periodDays: PeriodDaysSchema.nullable(),
  status: EvaluationStatusSchema,
  metrics: MetricValuesSchema,
  indicatorStatuses: z.record(z.string(), EvaluationStatusSchema),
  statusDetail: StatusDetailSchema.nullable(),
  diagnosticMessage: z.string(),
  recommendedAction: z.string(),
  criteriaVersion: z.string(),
  isCustomCriteria: z.boolean(),
  evaluatedFrom: IsoDateTimeSchema,
  evaluatedTo: IsoDateTimeSchema,
  evaluatedAt: IsoDateTimeSchema,
  /**
   * 「不明」の理由の種類（ADR-0028 の D-1）。「不明」以外は null。以前に保存した結果には、項目がない（省略。理由が分からない「不明」は、
   * データ不足として扱う）。
   */
  unknownReason: UnknownReasonSchema.nullable().optional(),
  /**
   * 「現在」（収穫速度・環境適応性。最新の値で評価する）の、使った最新の値の計測日時（画面が、取得時刻を示す）。
   * 古さの上限を超えた値も、本日（日本時間の 0 時から）の記録なら使って判定する。その値の計測日時のうち、最も新しいもの。
   * 「期間の評価」・使える値がない結果は null。以前に保存した結果には、項目がない（省略）。
   */
  basisObservedAt: IsoDateTimeSchema.nullable().optional(),
  /**
   * 古いデータで判定したか（ADR-0028 の D-1）。「現在」（最新の値で評価する観点）で、使った値のどれかの計測日時が、その設備の
   * 「データが古い」の基準（取得間隔 × 3、最低 3 分）を超えているとき true。上限が決まらない設備（手動入力だけ・ハウス自身の観測値）・
   * 値がない結果・「期間の評価」は、false または省略。以前に保存した結果には、項目がない（省略。古くないものとして扱う）。ハウスの結果は、採った設備の値。
   */
  basisStale: z.boolean().optional(),
  /**
   * ハウスの結果のうち、悪い設備の名前（推奨アクションの帯の「対象: 設備名」）。悪い設備を選んだ（「不明」を除いて選んだ）うえで、
   * 候補が複数のときだけ、その設備名。ほかは null（単独の設備の結果・すべて「不明」・候補が 1 つ）。以前に保存した結果には、項目がない（省略。null として扱う）。
   * 診断メッセージの先頭の `（設備名）` は、これとは別に残す。
   */
  worstEquipmentName: z.string().nullable().optional(),
});
export type EvaluationResult = z.infer<typeof EvaluationResultSchema>;

/**
 * データの新しさ: FRESH（新しい）／STALE（古い）／NONE（未取得）／MANUAL（手動のみの運用。選んだ設備〔ハウスなら配下〕に、
 * 自動取り込みの対象がない。警告せず、最終の手動入力を示す）。
 */
export const DATA_FRESHNESS_VALUES = ['FRESH', 'STALE', 'NONE', 'MANUAL'] as const;
export type DataFreshness = (typeof DATA_FRESHNESS_VALUES)[number];

/**
 * 「現在」: 観点の短期の評価（直近 24 時間。温度などの水準は直近値、ステータスコードは最新のコード）の結果。
 * 値・状態・診断・推奨アクションは、短期の 1 回の評価から作る（「期間」の結果と混ぜない）。評価の時刻は、「期間」と別に持つ（FR-5.6）。
 */
export const CurrentResultSchema = z.object({
  status: EvaluationStatusSchema,
  /** 主要メトリクス（名前 → 値。欠損は null）。 */
  metrics: MetricValuesSchema,
  metricStatuses: z.record(z.string(), EvaluationStatusSchema),
  statusDetail: StatusDetailSchema.nullable(),
  diagnosticMessage: z.string(),
  recommendedAction: z.string(),
  evaluatedFrom: IsoDateTimeSchema,
  evaluatedTo: IsoDateTimeSchema,
  /** この結果を評価した日時（「期間」の評価の日時とは、別）。 */
  evaluatedAt: IsoDateTimeSchema,
  isCustomCriteria: z.boolean(),
  /**
   * 「不明」の理由の種類（ADR-0028 の D-1）。「不明」以外は null。画面は、データの入力・取り込みへの案内を、データ不足のときだけ出す。
   * 以前に保存した結果の「不明」は、データ不足として返す。省略は、古いサーバーの応答。
   */
  unknownReason: UnknownReasonSchema.nullable().optional(),
  /**
   * 最新の値で評価する観点（収穫速度・環境適応性）の、使った最新の値の計測日時（画面が、見出しに示す）。それ以外・使える値がないときは null。
   * 古さの上限を超えた値も、本日の記録なら使う（古いデータ。`basisStale`）。
   */
  basisObservedAt: IsoDateTimeSchema.nullable().optional(),
  /** 古いデータで判定したか（画面が、注記とタグ「古いデータ」を示す）。省略は、古いサーバーの応答（古くないものとして扱う）。 */
  basisStale: z.boolean().optional(),
  /** 悪い設備の名前（「現在」の結果のもの。設備が複数のときだけ。ほかは null。省略は、古いサーバーの応答）。 */
  worstEquipmentName: z.string().nullable().optional(),
});
export type CurrentResult = z.infer<typeof CurrentResultSchema>;

/** ステータスごとの観点の数。 */
export const StatusCountsSchema = z.object({
  NORMAL: z.number(),
  CAUTION: z.number(),
  ERROR: z.number(),
  UNKNOWN: z.number(),
});
export type StatusCounts = z.infer<typeof StatusCountsSchema>;

/** ダッシュボードの観点のカード。 */
export const ViewpointCardSchema = z.object({
  viewpointId: ViewpointIdSchema,
  name: z.string(),
  /** 短期・長期のうち「不明」を除いた悪い方（evaluation.md 5章）。 */
  status: EvaluationStatusSchema,
  statuses: z.object({
    short: EvaluationStatusSchema.nullable(),
    long: EvaluationStatusSchema,
  }),
  /** 主要メトリクス（名前 → 値。欠損は null）。 */
  metrics: MetricValuesSchema,
  /** 主要メトリクスごとの判定（メトリクスの良否を直感的に示す。FR-6.2）。判定していないメトリクスは含まない。 */
  metricStatuses: z.record(z.string(), EvaluationStatusSchema),
  statusDetail: StatusDetailSchema.nullable(),
  diagnosticMessage: z.string(),
  recommendedAction: z.string(),
  evaluatedFrom: IsoDateTimeSchema.nullable(),
  evaluatedTo: IsoDateTimeSchema.nullable(),
  isCustomCriteria: z.boolean(),
  /** 実際に表示に使った視点（短期評価を持たない観点で SHORT を指定された場合は LONG）。 */
  horizonUsed: HorizonSchema,
  /** 「期間」（上の値・診断・推奨アクション。選んだ期間の評価）を評価した日時。評価前の観点は null。 */
  evaluatedAt: IsoDateTimeSchema.nullable(),
  /** 「現在」（短期の評価）。短期を持たない観点、または、短期の評価がまだない観点は null（FR-5.6）。 */
  current: CurrentResultSchema.nullable(),
  /** 「期間」（長期の結果）の「不明」の理由。評価前の観点の「不明」は、データ不足。 */
  unknownReason: UnknownReasonSchema.nullable().optional(),
  /** 「期間」（長期の結果）の、最新の値の計測日時。長期の評価は最新の値を使わないため、通常は null。 */
  basisObservedAt: IsoDateTimeSchema.nullable().optional(),
  /** 「期間」（長期の結果）の、悪い設備の名前（設備が複数のときだけ。ほかは null。評価前の観点は null。省略は、古いサーバーの応答）。 */
  worstEquipmentName: z.string().nullable().optional(),
});
export type ViewpointCard = z.infer<typeof ViewpointCardSchema>;

export const DashboardResponseSchema = z.object({
  equipmentId: EquipmentIdSchema,
  horizon: HorizonSchema,
  periodDays: PeriodDaysSchema,
  /** 保存済みの評価結果のうち、最も新しい評価日時。評価がまだない場合は null。 */
  evaluatedAt: IsoDateTimeSchema.nullable(),
  /** 最終のデータ取得日時（FR-6.3）。 */
  lastReceivedAt: IsoDateTimeSchema.nullable(),
  /** データの新しさ（DATA_FRESHNESS_VALUES）。MANUAL は、手動のみの運用（自動取り込みの対象がない）。 */
  dataFreshness: z.enum(DATA_FRESHNESS_VALUES),
  /**
   * 最終の手動入力の日時（入力・修正した日時。手動入力の論理削除を除く）。手動のみの運用（`dataFreshness` が MANUAL）のときだけ持つ。
   * 手動入力がまだなければ null。
   */
  lastManualInputAt: IsoDateTimeSchema.nullable().default(null),
  /**
   * 古い設備（選んだ設備。ハウスなら配下のロボット・センサー）。設備ごとの基準（取得間隔 × 3、最低 3 分）を超えて、新しい計測値がない設備
   * （ADR-0016 の D-12）。まだデータのない設備は含めない。1 件でもあれば、`dataFreshness` は STALE。
   */
  staleEquipment: z.array(
    z.object({
      equipmentId: EquipmentIdSchema,
      name: z.string(),
      /** その設備の、最終のデータ取得日時（自動取り込み）。 */
      lastReceivedAt: IsoDateTimeSchema,
      /** その設備の「古い」の基準（分）。 */
      thresholdMinutes: z.number(),
    }),
  ),
  /** 短期・長期のうち悪い方（通知・連携の基準）の観点の数。画面は、下の 2 つを、別々に示す。 */
  summary: StatusCountsSchema,
  /** 「現在」（短期の評価）の観点の数。短期を持たない観点は、数えない。 */
  currentSummary: StatusCountsSchema,
  /** 「期間」（選んだ期間の評価）の観点の数。 */
  periodSummary: StatusCountsSchema,
  viewpoints: z.array(ViewpointCardSchema),
  /**
   * 収穫の情報（本日・今月の収穫数と今月の見込み。ADR-0028 の D-3）。ハウスは配下のロボットの合計、ロボットはそのロボット。
   * センサー、または、ロボットのいないハウスは null（帯を出さない）。以前の応答（持たない）も、null として読む。
   */
  harvest: HarvestInfoSchema.nullable().default(null),
});
export type DashboardResponse = z.infer<typeof DashboardResponseSchema>;

/** 観点の詳細（SC-03・SC-04）・推移（SC-03）のスキーマ。functional-specification.md 3.2・3.3。 */

/** 視点（短期・長期）ごとの診断結果。 */
export const HorizonDiagnosisSchema = z.object({
  horizon: HorizonSchema,
  /** 長期視点のみ。短期視点は null。 */
  periodDays: PeriodDaysSchema.nullable(),
  status: EvaluationStatusSchema,
  diagnosticMessage: z.string(),
  recommendedAction: z.string(),
  /** 判定に使ったステータスコード（ステータス指標がある観点。名称で表示する）。 */
  statusDetail: StatusDetailSchema.nullable(),
  isCustomCriteria: z.boolean(),
  criteriaVersion: z.string(),
  /** 判定の対象期間。 */
  evaluatedFrom: IsoDateTimeSchema,
  evaluatedTo: IsoDateTimeSchema,
  evaluatedAt: IsoDateTimeSchema,
  /**
   * 「不明」の理由の種類（ADR-0028 の D-1）。「不明」以外は null。画面は、データの入力・取り込みへの案内を、データ不足のときだけ出す。
   * 以前に保存した結果の「不明」は、データ不足として返す。省略は、古いサーバーの応答。
   */
  unknownReason: UnknownReasonSchema.nullable().optional(),
  /** 「現在」（収穫速度・環境適応性）の、使った最新の値の計測日時（古さの上限を超えた、本日の値を含む）。それ以外・使える値がないときは null。 */
  basisObservedAt: IsoDateTimeSchema.nullable().optional(),
  /** 古いデータで判定したか（「現在」だけ。画面が、注記とタグ「古いデータ」を示す）。省略は、古くないものとして扱う。 */
  basisStale: z.boolean().optional(),
});
export type HorizonDiagnosis = z.infer<typeof HorizonDiagnosisSchema>;

/** 根拠のメトリクス（ダッシュボードに出さないものを含む全メトリクスの1行）。 */
export const MetricRowSchema = z.object({
  metricId: z.string(),
  /** 欠損・算出不能は null。 */
  value: z.number().nullable(),
  /** この指標の判定。判断基準で判定しない指標、評価できなかった指標は null。 */
  indicatorStatus: EvaluationStatusSchema.nullable(),
  /** ダッシュボードの主要メトリクスか。 */
  isPrimary: z.boolean(),
});
export type MetricRow = z.infer<typeof MetricRowSchema>;

/** 満足度のレーダーチャートの1軸（満足度以外の9観点。未入力は null）。 */
export const RadarPointSchema = z.object({
  viewpointId: ViewpointIdSchema,
  name: z.string(),
  score: z.number().nullable(),
});
export type RadarPoint = z.infer<typeof RadarPointSchema>;

export const ViewpointDetailResponseSchema = z.object({
  equipmentId: EquipmentIdSchema,
  viewpointId: ViewpointIdSchema,
  name: z.string(),
  /** 要求された視点と期間。 */
  horizon: HorizonSchema,
  periodDays: PeriodDaysSchema,
  /** 実際に表示に使った視点（短期評価を持たない観点で SHORT を指定された場合は LONG）。 */
  horizonUsed: HorizonSchema,
  hasShortHorizon: z.boolean(),
  /** 短期・長期のうち「不明」を除いた悪い方（evaluation.md 5章）。評価がまだなければ「不明」。 */
  status: EvaluationStatusSchema,
  /** 評価結果が保存されているか。 */
  isEvaluated: z.boolean(),
  short: HorizonDiagnosisSchema.nullable(),
  long: HorizonDiagnosisSchema.nullable(),
  /** 表示に使った視点の診断結果。 */
  selected: HorizonDiagnosisSchema.nullable(),
  /** 表示に使った視点の、全メトリクス（定義の順）。 */
  metrics: z.array(MetricRowSchema),
  /**
   * 「現在」（短期の評価）の、全メトリクス（`metrics` と同じ行・順。値と指標の判定は、短期の結果）。
   * 短期を持たない観点、短期の評価がまだない観点は null（FR-5.6）。
   */
  currentMetrics: z.array(MetricRowSchema).nullable(),
  /** 判定に使う判断基準（既定値、または変更後）。 */
  criteria: ViewpointCriteriaSchema,
  /** ステータスコードのカテゴリでも判定するか（判断基準は編集できない。FR-5.7）。 */
  usesStatusIndicator: z.boolean(),
  /** 満足度のみ: 9観点それぞれの満足度。 */
  radar: z.array(RadarPointSchema).nullable(),
});
export type ViewpointDetailResponse = z.infer<typeof ViewpointDetailResponseSchema>;

export const SERIES_BUCKETS = ['HOUR', 'DAY'] as const;

export const SeriesPointSchema = z.object({
  /** 区間の開始（UTC）。 */
  at: IsoDateTimeSchema,
  /** 欠損（区間にデータがない・算出できない）は null。 */
  value: z.number().nullable(),
});
export type SeriesPoint = z.infer<typeof SeriesPointSchema>;

/** 設備ごとの系列の点。`isWorst` は、その区間で、ハウスの系列（`points`）に、この設備の値を採ったか。 */
export const EquipmentSeriesPointSchema = SeriesPointSchema.extend({
  isWorst: z.boolean(),
});
export type EquipmentSeriesPoint = z.infer<typeof EquipmentSeriesPointSchema>;

/** ハウスを選んだときの、配下の設備 1 つの系列（設備ごとの集計）。 */
export const EquipmentSeriesSchema = z.object({
  equipmentId: EquipmentIdSchema,
  equipmentName: z.string(),
  points: z.array(EquipmentSeriesPointSchema),
  /** この設備の、期間の値。 */
  average: z.number().nullable(),
  /** 期間の値で、ハウスの期間の値（`average`）に、この設備の値を採ったか。 */
  isWorstOfPeriod: z.boolean(),
});
export type EquipmentSeries = z.infer<typeof EquipmentSeriesSchema>;

export const SeriesMetricSchema = z.object({
  metricId: z.string(),
  isPrimary: z.boolean(),
  /** ハウスを選んだときは、区間ごとに、最悪の設備（観点のステータスが最も悪い設備。評価と同じ）の値。設備を選んだときは、その設備の値。 */
  points: z.array(SeriesPointSchema),
  /** 期間の値（診断と同じ算出式を、推移の期間の全体に当てた値。区間の値の平均ではない）。ハウスを選んだときは、最悪の設備の値。算出できなければ null。 */
  average: z.number().nullable(),
  /** ハウスを選び、配下の設備が 2 つ以上のときだけ、設備ごとの系列（登録順）。それ以外は空。 */
  equipmentSeries: z.array(EquipmentSeriesSchema),
});
export type SeriesMetric = z.infer<typeof SeriesMetricSchema>;

export const StatusChangePointSchema = z.object({
  changedAt: IsoDateTimeSchema,
  status: EvaluationStatusSchema,
});
export type StatusChangePoint = z.infer<typeof StatusChangePointSchema>;

export const SeriesResponseSchema = z.object({
  equipmentId: EquipmentIdSchema,
  viewpointId: ViewpointIdSchema,
  horizon: HorizonSchema,
  horizonUsed: HorizonSchema,
  periodDays: PeriodDaysSchema.nullable(),
  hasShortHorizon: z.boolean(),
  /** 区間の単位: HOUR（短期、当日）／DAY（直近7日以上）。 */
  bucket: z.enum(SERIES_BUCKETS),
  from: IsoDateTimeSchema,
  to: IsoDateTimeSchema,
  metrics: z.array(SeriesMetricSchema),
  /** 観点の評価の推移（最終ステータスの履歴。FR-6.10）。期間の開始時点のステータスと、期間内の変化。 */
  statusHistory: z.object({
    initial: EvaluationStatusSchema.nullable(),
    changes: z.array(StatusChangePointSchema),
  }),
  /** 視点ごとのフィードバック（最新の診断メッセージ・推奨アクション）。短期評価がなければ short は null。 */
  feedback: z.object({
    short: HorizonDiagnosisSchema.nullable(),
    long: HorizonDiagnosisSchema.nullable(),
  }),
});
export type SeriesResponse = z.infer<typeof SeriesResponseSchema>;
