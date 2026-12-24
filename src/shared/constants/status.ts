/**
 * ステータス（観点の判定結果）と関連する列挙値。
 * 識別子は data-dictionary.md 8.2 に従う。画面の表示名は別に持つ（STATUS_LABELS）。
 */

export const EVALUATION_STATUSES = ['NORMAL', 'CAUTION', 'ERROR', 'UNKNOWN'] as const;
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number];

/**
 * 「不明」の理由の種類（ADR-0028 の D-1）。画面が、データの入力・取り込みへの案内を、データ不足のときだけ示すために、評価の結果に持たせる。
 * - DATA_SHORTAGE: データ不足（未入力・未取得・古い）。入力・取り込みで解消する
 * - BELOW_MIN_COUNT: 待てば解消する（「現在」の累積が 0 で比が算出できない）。以前は、収穫精度の「現在」の最低件数（本日の収穫数）でも使った。
 *   収穫精度の「現在」をやめたあとも、以前に保存した結果を読めるよう、値は残す
 */
export const UNKNOWN_REASONS = ['DATA_SHORTAGE', 'BELOW_MIN_COUNT'] as const;
export type UnknownReason = (typeof UNKNOWN_REASONS)[number];

/**
 * 「不明」の理由が、データ不足か（データの入力・取り込みへの案内を出す理由か）。理由がない結果（以前に保存した結果）は、データ不足として扱う。
 * 待てば解消する理由（件数不足）には、案内を出さない。
 */
export function isDataShortage(unknownReason: UnknownReason | null | undefined): boolean {
  return unknownReason !== 'BELOW_MIN_COUNT';
}

/** 観測値から判定できる区分（「不明」を除く）。ステータスコードのカテゴリも同じ3区分。 */
export const JUDGED_STATUSES = ['NORMAL', 'CAUTION', 'ERROR'] as const;
export type JudgedStatus = (typeof JUDGED_STATUSES)[number];

export const STATUS_LABELS: Readonly<Record<EvaluationStatus, string>> = {
  NORMAL: '正常',
  CAUTION: '注意',
  ERROR: '異常',
  UNKNOWN: '不明',
};

/** ステータスの意味（画面の凡例。evaluation.md 2章の定義）。画面の文言として、そのまま表示する。 */
export const STATUS_MEANINGS: Readonly<Record<EvaluationStatus, string>> = {
  NORMAL: '判断基準を満たしています。',
  CAUTION: '正常ではありませんが、異常ほどではありません。農作業者の確認が望ましい状態です。',
  ERROR: '判断基準を満たしていません。農作業者の対応が必要です。',
  UNKNOWN: '評価に必要なデータが足りず、評価できません。',
};

/**
 * 「不明」（判定に必要なデータが足りない、または評価前）のときの推奨アクション（FR-5.5。文言は暫定。Q-010）。
 * 評価の結果（バックエンド）と、評価前の観点の表示（フロントエンド）で、同じ文言を使う。
 */
export const UNKNOWN_ACTION = 'データの取得・入力を確認してください（取り込みの状況、手動入力）。';

/**
 * 「不明」の理由が、待てば解消する（累積が 0 で比が算出できない）ときの推奨アクション。
 * データの入力・取り込みでは解消しないため、確認を促さない（ADR-0028 の D-2。案内はデータ不足のときだけ）。
 */
export const UNKNOWN_WAIT_ACTION =
  'データがそろうまで、お待ちください（評価は、自動で更新されます）。';

/** 悪さの順位。大きいほど悪い。「不明」は比較に使わない（evaluation.md 3章・5章）。 */
export const STATUS_SEVERITY: Readonly<Record<JudgedStatus, number>> = {
  NORMAL: 1,
  CAUTION: 2,
  ERROR: 3,
};

export const HORIZONS = ['SHORT', 'LONG'] as const;
export type Horizon = (typeof HORIZONS)[number];

/** 長期視点の期間（日）。表示の既定は 30（FR-5.6）。 */
export const PERIOD_DAYS_OPTIONS = [1, 7, 30, 60, 90] as const;
export type PeriodDays = (typeof PERIOD_DAYS_OPTIONS)[number];
/** 表示の既定の長期の期間（日）。画面で期間を選んでいないときの表示（ダッシュボード・観点の詳細・推移）に使う（ADR-0028）。 */
export const DEFAULT_PERIOD_DAYS: PeriodDays = 30;
/**
 * 最終ステータス（通知・連携・変化の記録の基準）に使う長期の期間（日。満足度を除く）。表示の既定（30 日）とは別で、7 日のまま。
 * 長い期間では、直近の悪化が薄まり、通知が遅れるため。
 */
export const STATUS_BASIS_PERIOD_DAYS: PeriodDays = 7;

export const EQUIPMENT_TYPES = ['FACILITY', 'ROBOT', 'SENSOR'] as const;
export type EquipmentType = (typeof EQUIPMENT_TYPES)[number];
/** 設備の種別の日本語名（メッセージ用）。 */
export const EQUIPMENT_TYPE_LABELS: Readonly<Record<EquipmentType, string>> = {
  FACILITY: 'ハウス',
  ROBOT: 'ロボット',
  SENSOR: '環境センサー',
};

export const OBSERVATION_SOURCES = ['AUTO_IMPORT', 'MANUAL'] as const;
export type ObservationSource = (typeof OBSERVATION_SOURCES)[number];

export const OBSERVATION_QUALITIES = ['VALID', 'MISSING', 'LATE', 'INVALID'] as const;
export type ObservationQuality = (typeof OBSERVATION_QUALITIES)[number];

export const NOTIFICATION_KINDS = [
  'STATUS_CHANGE',
  'INGESTION_FAILURE',
  'FEDERATION_EXPIRED',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const READ_STATES = ['UNREAD', 'READ'] as const;
export type ReadState = (typeof READ_STATES)[number];

/** 連携キューの項目の状態。EXPIRED（期限切れ）は、破棄の期限（既定 30 日）を過ぎて、破棄した項目（ADR-0016 の D-06）。 */
export const FEDERATION_STATUSES = ['PENDING', 'SENT', 'FAILED', 'HELD', 'EXPIRED'] as const;
export type FederationStatus = (typeof FEDERATION_STATUSES)[number];
/** 連携の結果（成功／失敗／保留／期限切れ。FR-8.3）。キューの状態から、送信前の PENDING を除いたもの。 */
export const FEDERATION_RESULTS = ['SENT', 'FAILED', 'HELD', 'EXPIRED'] as const;
export type FederationResult = (typeof FEDERATION_RESULTS)[number];

/**
 * 全体の既定の取得間隔（環境変数 DEFAULT_INGESTION_INTERVAL_MINUTES）の候補（分）。FR-1.5。評価の網羅の枠・デモの配信の間隔に使う。
 * 設備ごとの取得間隔の候補は、下の EQUIPMENT_INTERVAL_MINUTES_OPTIONS（ADR-0016 の D-11）。
 */
export const INGESTION_INTERVAL_MINUTES_OPTIONS = [5, 15, 30, 60, 360, 1440] as const;
export type IngestionIntervalMinutes = (typeof INGESTION_INTERVAL_MINUTES_OPTIONS)[number];

/**
 * 設備（ロボット・センサー）ごとの取得間隔の候補（分。ロボット・センサー共通。ADR-0016 の D-11）。
 * 6 時間・日次は外し、1 分・10 分を加えた。10 秒・30 秒は、見送る（取り込みのジョブの定期起動の最短が 1 分のため）。
 */
export const EQUIPMENT_INTERVAL_MINUTES_OPTIONS = [1, 5, 10, 15, 30, 60] as const;
export type EquipmentIntervalMinutes = (typeof EQUIPMENT_INTERVAL_MINUTES_OPTIONS)[number];

/** 「データが古い」の基準の最低値（分。設備ごとの基準 = 取得間隔 × 倍数が、これに満たなければ、これにする。ADR-0016 の D-12）。 */
export const MIN_STALE_THRESHOLD_MINUTES = 3;

/** 設備の取得間隔を指定しなかったときの、種別ごとの既定（分。ロボット 1 分・環境センサー 5 分。D-11）。 */
export const DEFAULT_INTERVAL_MINUTES_BY_TYPE = {
  ROBOT: 1,
  SENSOR: 5,
} as const satisfies Record<string, EquipmentIntervalMinutes>;
