/**
 * データ項目のカタログ（data-dictionary.md 4〜5章）。
 * 項目の名前・型・単位・取得元を1か所に定義し、検証・集計・画面の表示で共有する。
 * 状態は「仮」（取り込みの仕様が未提供。Q-001, Q-004）。確定仕様の提供後に更新する。
 * 値の範囲（min・max）は、「データとして許容する範囲」（取り込み・手動入力の共通。範囲外は不正にして、評価に使わない。ADR-0016 の D-10）。
 * 件数・金額・時間・分は、単位・集計期間が決まってから、範囲を足す。
 */

import type { EquipmentType, ObservationSource } from './status.ts';
import { VIEWPOINTS } from './viewpoints.ts';

export const CATEGORIES = [
  'HARVEST',
  'OPERATION',
  'STATUS',
  'ENVIRONMENT',
  'OPERABILITY',
  'SAFETY',
  'COST',
  'FAILURE',
  'SATISFACTION',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  HARVEST: '収穫情報',
  OPERATION: '稼働情報',
  STATUS: 'ステータス',
  ENVIRONMENT: '環境情報',
  OPERABILITY: '操作情報',
  SAFETY: '安全情報',
  COST: 'コスト情報',
  FAILURE: '故障情報',
  SATISFACTION: '満足度情報',
};

/**
 * 手動入力で選べるカテゴリ（FR-4.1）。自動取り込みの項目も、すべて、手動で入力できる（予備の入口。ADR-0016 の D-10）。
 * ステータスの項目（ステータスコード）は、文字列で、登録済みのコードから選ぶ。
 */
export const MANUAL_INPUT_CATEGORIES: readonly Category[] = [
  'OPERABILITY',
  'HARVEST',
  'OPERATION',
  'STATUS',
  'SAFETY',
  'COST',
  'FAILURE',
  'ENVIRONMENT',
  'SATISFACTION',
];

/**
 * 対象の設備の種別ごとに、手動入力で選べるカテゴリ。
 * - ハウス: 満足度情報だけ（満足度は、ハウスの評価）
 * - ロボット: 環境情報以外
 * - 環境センサー: 環境情報だけ
 * 既存の入力（この対応に合わない組み合わせ）は、一覧・履歴・修正で、そのまま扱う（新しい入力・変更だけを絞る）。
 */
const MANUAL_INPUT_CATEGORIES_OF_TYPE: Readonly<Record<EquipmentType, readonly Category[]>> = {
  FACILITY: ['SATISFACTION'],
  ROBOT: MANUAL_INPUT_CATEGORIES.filter(
    (category) => category !== 'ENVIRONMENT' && category !== 'SATISFACTION',
  ),
  SENSOR: ['ENVIRONMENT'],
};

/** 対象の設備の種別で、手動入力できるカテゴリ（表示順は、手動入力のカテゴリの順）。 */
export function manualCategoriesOfEquipmentType(equipmentType: EquipmentType): readonly Category[] {
  return MANUAL_INPUT_CATEGORIES_OF_TYPE[equipmentType];
}

export type ItemValueType = 'integer' | 'number' | 'string';

/**
 * 集計の種類（evaluation.md 5 章、ADR-0017）。
 * - TOTAL: 期間内の合計（件数・時間・金額など、記録ごとの発生量。入力ごとの値を足す）
 * - CUMULATIVE: 累積の合計（収穫数・稼働時間など。値は、時間とともに増える累積のスナップショット）。期間の値は、期間内の増分の合計
 *   （期間の直前の値を基準にする。値が減ったときは、リセットとみなし、減った時点の値そのものを増分にする。D-26。暫定）
 * - LEVEL: 状態値。短期は期間内の最新値、長期は期間内の平均
 * - AVERAGE: 入力ごとの値（1 回の作業あたりの値）。期間内の、その項目が入力された件数での平均（短期・長期とも。操作ステップ数・操作時間。D-22）。
 *   入力が 0 件なら、未取得（不明）。`sumKey` があれば、期間内の合計も、その名前の値として持つ（合計どうしの比を求めるため）
 * - STATUS: ステータスコード。短期は最新、長期は期間内で最も悪いカテゴリ
 * - RATING: 入力者ごとの評価（満足度）。各入力者の期間内の最新の入力を取り、入力者の平均を取る（1 人 1 票。短期・長期とも。D-18）
 */
export type ItemAggregation = 'TOTAL' | 'CUMULATIVE' | 'LEVEL' | 'AVERAGE' | 'STATUS' | 'RATING';

export interface ItemDefinition {
  readonly itemKey: string;
  readonly category: Category;
  readonly label: string;
  /** データ入力の画面での項目名（省略は `label`。満足度は、カテゴリの見出しが「満足度情報」のため、観点の名前だけにする）。 */
  readonly entryLabel?: string;
  readonly unit: string;
  readonly valueType: ItemValueType;
  readonly min?: number;
  /** データとして許容する上限（取り込み・手動入力の共通）。 */
  readonly max?: number;
  /** 手動入力の上限（`max` より狭いとき。誤りを防ぐため。省略は `max` と同じ。ADR-0016 の D-10）。 */
  readonly manualMax?: number;
  readonly aggregation: ItemAggregation;
  /** AVERAGE の項目で、期間内の合計も集計するときの、合計の値の名前（評価の入力の値のキー。項目としては、入力・保存しない）。 */
  readonly sumKey?: string;
  /** データ入力の画面で、入力欄の説明（値の範囲）に添える注意（省略は添えない。操作ステップ数・操作時間は、1 回の作業あたりの値）。 */
  readonly entryNote?: string;
  readonly origins: readonly ObservationSource[];
}

const MANUAL: readonly ObservationSource[] = ['MANUAL'];
const BOTH: readonly ObservationSource[] = ['AUTO_IMPORT', 'MANUAL'];

/** ステータスコードの項目キー（評価では、ステータスの判定の入力として特別に扱う）。 */
export const STATUS_CODE_ITEM_KEY = 'statusCode';
/** 1 回の作業あたりで入力する項目の、入力欄の注意（1 件の入力 = ロボットの 1 回の作業〔収穫の開始から終了まで〕のために行った操作）。 */
export const PER_WORK_ENTRY_NOTE = '1 回の作業（収穫の開始から終了まで）あたりの値を入力';
/** 操作ステップ数の、期間内の合計の値のキー（操作エラー率 = 操作エラー数の合計 ÷ 操作ステップ数の合計。ステップ数は平均で評価するため、合計を別に持つ）。 */
export const OPERATION_STEP_SUM_KEY = 'operationStepCountSum';
/** 満足度の項目の、スターの上限（1〜この値）。 */
export const SATISFACTION_MAX_STARS = 5;

export function satisfactionItemKey(viewpointId: string): string {
  return `satisfaction.${viewpointId}`;
}

/** 満足度の項目: 満足度以外の9観点に対する、1〜5 スターの評価（整数）。 */
const SATISFACTION_ITEMS: readonly ItemDefinition[] = VIEWPOINTS.filter(
  (viewpoint) => viewpoint.id !== 'satisfaction',
).map((viewpoint) => ({
  itemKey: satisfactionItemKey(viewpoint.id),
  category: 'SATISFACTION',
  label: `満足度（${viewpoint.name}）`,
  entryLabel: viewpoint.name,
  unit: 'スター',
  valueType: 'integer',
  min: 1,
  max: SATISFACTION_MAX_STARS,
  aggregation: 'RATING',
  origins: MANUAL,
}));

export const ITEM_CATALOG: readonly ItemDefinition[] = [
  // 自動取り込み（ロボットデータ）。data-dictionary.md 5.1
  {
    itemKey: 'harvestCount',
    category: 'HARVEST',
    label: '収穫数',
    unit: '個',
    valueType: 'integer',
    min: 0,
    aggregation: 'CUMULATIVE',
    origins: BOTH,
  },
  // データ辞書（data-dictionary.md）の項目。自動取り込み（robot-json）と合成データが使う。参考の項目で、収穫速度の平均処理時間は、収穫稼働時間と収穫数から算出する。
  // 削除すると、手動入力の選択肢・取り込みの扱い（未定義の項目は不正として拒否）が変わるため、勝手に消さない。
  {
    itemKey: 'harvestSecondsPerFruit',
    category: 'HARVEST',
    label: '1果実あたりの収穫時間',
    unit: '秒/果実',
    valueType: 'number',
    min: 0,
    max: 3600,
    manualMax: 1800,
    aggregation: 'LEVEL',
    origins: BOTH,
  },
  {
    itemKey: 'operatingHours',
    category: 'OPERATION',
    label: '稼働時間',
    unit: '時間',
    valueType: 'number',
    min: 0,
    aggregation: 'CUMULATIVE',
    origins: BOTH,
  },
  // データ辞書（data-dictionary.md）の項目。自動取り込み（robot-json）と合成データが使う。参考の項目で、どの観点の判定にも使わない。
  // 削除すると、手動入力の選択肢・取り込みの扱い（未定義の項目は不正として拒否）が変わるため、勝手に消さない。
  {
    itemKey: 'standbyHours',
    category: 'OPERATION',
    label: '待機時間',
    unit: '時間',
    valueType: 'number',
    min: 0,
    aggregation: 'CUMULATIVE',
    origins: BOTH,
  },
  {
    itemKey: 'harvestOperatingHours',
    category: 'OPERATION',
    label: '収穫稼働時間',
    unit: '時間',
    valueType: 'number',
    min: 0,
    aggregation: 'CUMULATIVE',
    origins: BOTH,
  },
  {
    itemKey: 'travelStoppedHours',
    category: 'OPERATION',
    label: '走行停止時間',
    unit: '時間',
    valueType: 'number',
    min: 0,
    aggregation: 'CUMULATIVE',
    origins: BOTH,
  },
  {
    itemKey: STATUS_CODE_ITEM_KEY,
    category: 'STATUS',
    label: 'ステータスコード',
    unit: '',
    valueType: 'string',
    aggregation: 'STATUS',
    origins: BOTH,
  },
  // 環境情報（環境センサー、手動入力）
  {
    itemKey: 'temperatureCelsius',
    category: 'ENVIRONMENT',
    label: '温度',
    unit: '℃',
    valueType: 'number',
    min: -50,
    max: 100,
    aggregation: 'LEVEL',
    origins: BOTH,
  },
  {
    itemKey: 'humidityPercent',
    category: 'ENVIRONMENT',
    label: '湿度',
    unit: '%',
    valueType: 'number',
    min: 0,
    max: 100,
    aggregation: 'LEVEL',
    origins: BOTH,
  },
  {
    itemKey: 'illuminanceLux',
    category: 'ENVIRONMENT',
    label: '照度',
    unit: 'lx',
    valueType: 'number',
    min: 0,
    max: 200_000,
    aggregation: 'LEVEL',
    origins: BOTH,
  },
  {
    itemKey: 'co2Ppm',
    category: 'ENVIRONMENT',
    label: 'CO2濃度',
    unit: 'ppm',
    valueType: 'number',
    min: 0,
    max: 10_000,
    aggregation: 'LEVEL',
    origins: BOTH,
  },
  // 手動入力。data-dictionary.md 5.2
  {
    itemKey: 'operationMinutes',
    category: 'OPERABILITY',
    label: '操作時間',
    unit: '分',
    valueType: 'number',
    min: 0,
    aggregation: 'AVERAGE',
    entryNote: PER_WORK_ENTRY_NOTE,
    origins: MANUAL,
  },
  {
    itemKey: 'operationStepCount',
    category: 'OPERABILITY',
    label: '操作ステップ数',
    unit: '回',
    valueType: 'integer',
    min: 0,
    aggregation: 'AVERAGE',
    sumKey: OPERATION_STEP_SUM_KEY,
    entryNote: PER_WORK_ENTRY_NOTE,
    origins: MANUAL,
  },
  {
    itemKey: 'operationErrorCount',
    category: 'OPERABILITY',
    label: '操作エラー数',
    unit: '回',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  // データ辞書（data-dictionary.md）の項目。手動入力の項目として画面に出る。参考の項目で、どの観点の判定にも使わない。
  // 削除すると、手動入力の選択肢・取り込みの扱い（未定義の項目は不正として拒否）が変わるため、勝手に消さない。
  {
    itemKey: 'harvestAttemptCount',
    category: 'HARVEST',
    label: '収穫試行回数',
    unit: '回',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  // データ辞書（data-dictionary.md）の項目。手動入力の項目として画面に出る。収穫数の代替の候補（要確認）で、どの観点の判定にも使わない。
  // 削除すると、手動入力の選択肢・取り込みの扱い（未定義の項目は不正として拒否）が変わるため、勝手に消さない。
  {
    itemKey: 'harvestSuccessCount',
    category: 'HARVEST',
    label: '収穫成功回数',
    unit: '回',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  {
    itemKey: 'damagedFruitCount',
    category: 'HARVEST',
    label: '果実損傷数',
    unit: '個',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  // データ辞書（data-dictionary.md）の項目。手動入力の項目として画面に出る。未使用（要否は要確認）で、どの観点の判定にも使わない。
  // 削除すると、手動入力の選択肢・取り込みの扱い（未定義の項目は不正として拒否）が変わるため、勝手に消さない。
  {
    itemKey: 'misrecognitionCount',
    category: 'HARVEST',
    label: '誤認識数',
    unit: '回',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  {
    itemKey: 'wrongHarvestCount',
    category: 'HARVEST',
    label: '誤収穫数',
    unit: '個',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  {
    itemKey: 'missedFruitCount',
    category: 'HARVEST',
    label: '取り残し数',
    unit: '個',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  {
    itemKey: 'emergencyStopCount',
    category: 'SAFETY',
    label: '緊急停止回数',
    unit: '回',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  {
    itemKey: 'nearMissCount',
    category: 'SAFETY',
    label: 'ヒヤリハット件数',
    unit: '件',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  {
    itemKey: 'robotCostYenPerHour',
    category: 'COST',
    label: 'ロボットコスト',
    unit: '円/時間',
    valueType: 'number',
    min: 0,
    aggregation: 'LEVEL',
    origins: MANUAL,
  },
  {
    itemKey: 'laborCostYenPerHour',
    category: 'COST',
    label: '人件費',
    unit: '円/時間',
    valueType: 'number',
    min: 0,
    aggregation: 'LEVEL',
    origins: MANUAL,
  },
  {
    itemKey: 'maintenanceCostYen',
    category: 'COST',
    label: 'メンテナンス費',
    unit: '円/時間',
    valueType: 'number',
    min: 0,
    aggregation: 'LEVEL',
    origins: MANUAL,
  },
  {
    itemKey: 'electricityCostYen',
    category: 'COST',
    label: '電気代',
    unit: '円/時間',
    valueType: 'number',
    min: 0,
    aggregation: 'LEVEL',
    origins: MANUAL,
  },
  {
    itemKey: 'failureCount',
    category: 'FAILURE',
    label: '故障回数',
    unit: '回',
    valueType: 'integer',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  {
    itemKey: 'recoveryMinutes',
    category: 'FAILURE',
    label: '復旧に要した時間',
    unit: '分',
    valueType: 'number',
    min: 0,
    aggregation: 'TOTAL',
    origins: MANUAL,
  },
  ...SATISFACTION_ITEMS,
];

const ITEM_BY_KEY: ReadonlyMap<string, ItemDefinition> = new Map(
  ITEM_CATALOG.map((item) => [item.itemKey, item]),
);

/** 累積の項目か（期間の値を、増分の合計で求める項目。D-26）。 */
export function isCumulativeItem(itemKey: string): boolean {
  return ITEM_BY_KEY.get(itemKey)?.aggregation === 'CUMULATIVE';
}

/** 累積の項目の項目キー（期間の直前の値を読む対象）。 */
export const CUMULATIVE_ITEM_KEYS: readonly string[] = ITEM_CATALOG.filter(
  (item) => item.aggregation === 'CUMULATIVE',
).map((item) => item.itemKey);

export function findItemDefinition(itemKey: string): ItemDefinition | undefined {
  return ITEM_BY_KEY.get(itemKey);
}

export function itemsOfCategory(category: Category): readonly ItemDefinition[] {
  return ITEM_CATALOG.filter((item) => item.category === category);
}

/** 手動入力で入力できる上限（手動入力の上限があれば、それ。なければ、データとしての上限）。 */
export function manualMaxOf(item: ItemDefinition): number | undefined {
  return item.manualMax ?? item.max;
}

/**
 * 項目の値が、カタログの型・範囲に合うかを返す（取り込み・手動入力の検証で使う）。
 * `forManualInput`: 手動入力の上限（`manualMax`）で検証する（取り込みは、データとしての上限）。
 */
export function isValidItemValue(
  item: ItemDefinition,
  value: unknown,
  forManualInput = false,
): boolean {
  if (item.valueType === 'string') {
    return typeof value === 'string' && value.length > 0;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return false;
  }
  if (item.valueType === 'integer' && !Number.isInteger(value)) {
    return false;
  }
  if (item.min !== undefined && value < item.min) {
    return false;
  }
  const max = forManualInput ? manualMaxOf(item) : item.max;
  return max === undefined || value <= max;
}
