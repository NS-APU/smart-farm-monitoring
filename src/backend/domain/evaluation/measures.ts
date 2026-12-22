/**
 * 観測値 → 評価の入力（集計済みの値）への変換（純粋関数）。
 * 集計の規則は evaluation.md 5 章・ADR-0017:
 * - 使う観測値: 論理削除でない、品質が VALID または LATE、値がある、計測日時が期間内、評価時刻までに受信済み
 * - 同じ設備・項目・計測日時に自動取り込みと手動入力が重なる場合は、手動入力を使う（FR-4.1.4。Q の暫定。状態値・ステータスコード・手動専用の件数の項目）
 * - 合計（TOTAL。手動専用の件数など）: 期間内の入力ごとの値の合計
 * - 累積（CUMULATIVE。収穫数・稼働時間など。D-26）: 期間内の増分の合計。設備ごとに、計測日時の順に、直前の値との差を足す。
 *   期間の直前の値を基準にし（なければ 0 から）、値が減ったときは、リセットとみなして、減った時点の値そのものを増分にする。
 *   **取得元は、自動を優先する（D-26）**: 評価の期間に、設備・項目の自動取り込みの値（使える数値）が 1 件でもあれば、自動だけを使い、
 *   手動入力は使わない（別のカウンターがつながり、増分が壊れるため）。自動がなければ、手動だけを使う（手動のみの運用）。両方とも保持する（削除しない）。
 *   取得元は、評価の期間（短期 24 時間・長期の各期間）ごと、設備・項目ごとに決める（期間によって、取得元が変わりうる。例: 24 時間は自動なし→手動、
 *   7 日は自動あり→自動）。期間の直前の値（基準）も、選んだ取得元の値だけから選ぶ
 * - 平均（AVERAGE。操作ステップ数・操作時間。1 回の作業あたり。D-22）: 期間内に、その項目が入力された件数での平均（短期・長期とも）。
 *   `sumKey` のある項目は、期間内の合計も、別の値として持つ（操作エラー率は、合計どうしの比にするため）
 * - 状態値（LEVEL）: 短期は最新値、長期は平均。ステータス: 短期は最新、長期は最も悪いカテゴリ
 * - 最新の値で評価する短期（収穫速度・環境適応性。`latest`）: 累積の項目は、増分ではなく、同じ記録（同じ設備・同じ計測日時）の最新の累積値
 *   （ADR-0028 の D-1）
 * - 評価（RATING。満足度）: 各入力者の期間内の最新の入力を取り、入力者の平均を取る（1 人 1 票。短期・長期とも）
 * - 未取得の項目は、結果に含めない（0 で代用しない）
 */

import {
  STATUS_CODE_ITEM_KEY,
  findItemDefinition,
  isCumulativeItem,
} from '@smart-farm/shared/constants/items';
import { STATUS_SEVERITY, type Horizon } from '@smart-farm/shared/constants/status';
import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import type { StatusDetail } from '@smart-farm/shared/schemas/evaluation';
import type { StatusCodeDefinition } from '@smart-farm/shared/schemas/status-code';
import { MS_PER_DAY, MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { Measures } from './definition.ts';
import { normalizeMetric } from './numbers.ts';
import { isUsableQuality } from '../observation-quality.ts';

/** 評価の対象に、データの入口（ロボット・環境センサー）が存在するか。 */
export interface ExpectedStreams {
  readonly robot: boolean;
  readonly sensor: boolean;
}

/**
 * データ活用度合いの、設備ごとの数え方（自動取り込みの入口の設備）。スロットの長さは、その設備の「データが古い」の基準（分）。
 * 評価の範囲のロボット・環境センサーを 1 台ずつ並べる（ハウスは、配下の設備が並ぶ。ハウス自身は含めない）。
 */
export interface CoverageEquipment {
  readonly equipmentId: EquipmentId;
  readonly stream: 'robot' | 'sensor';
  readonly slotMinutes: number;
  /**
   * 設備の登録日時。数え始めるのは、評価の期間の開始（`from`）と、この日時の遅い方。登録前は数えない。
   * 登録から、スロット 1 つ分（`slotMinutes`）が経つまでは、この設備を数えない（登録直後の誤判定を避ける）。
   * 省略すると、期間の開始から数える（登録が期間より前の設備と同じ）。
   */
  readonly registeredAt?: Date;
}

/**
 * 最新の値で評価する短期（ADR-0028 の D-1）の指定。窓（古さの上限）は、呼び出し側が、点の範囲で決める。
 * 累積の項目は、増分の合計にせず、`snapshotItemKeys` がそろった記録（同じ設備・同じ計測日時）のうち、最新のものの累積値にする。
 */
export interface LatestInput {
  /** 同じ記録からそろえる累積の項目（収穫速度の、収穫稼働時間・走行停止時間・収穫数）。空なら、累積の項目は求めない。 */
  readonly snapshotItemKeys: readonly string[];
  /** 累積の値に、自動取り込みの値だけを使うか（自動取り込みの対象の設備。手動を混ぜない。D-26）。false は、窓の中に自動があれば自動、なければ手動。 */
  readonly autoOnly: boolean;
}

export interface AggregationInput {
  /** 期間（from〜to）の観測値。`usablePoints` を渡すときは、不要（渡さなければ、ここから、使える点を選ぶ）。 */
  readonly observations?: readonly Observation[];
  /**
   * 評価に使える点（`selectUsablePoints` の結果と同じ。期間内・使える・評価時刻までに受信済み）。評価の単位（`evaluateScope`）が、窓ごとに、
   * 全件の計測日時・受信日時を解釈し直さないよう、1 回だけ解釈した点から、窓の範囲を絞って渡す。
   */
  readonly usablePoints?: readonly Point[];
  /** 累積の項目の基準（`latestBaselineObservations` の結果から作る、基準のキー → 値）。省略すると、`priorObservations` から求める。 */
  readonly baselines?: ReadonlyMap<string, number>;
  readonly horizon: Horizon;
  /** 最新の値で評価する短期。省略すると、窓の中の値を、視点（短期・長期）の規則で集計する。 */
  readonly latest?: LatestInput;
  /** 集計期間の開始・終了（終了は評価時刻）。 */
  readonly from: Date;
  readonly to: Date;
  /** この時刻までに受信済みの値のみ使う（既定は to）。推移（区間ごとの集計）では、現在時刻を指定する。 */
  readonly knownAt?: Date;
  readonly statusCodes: ReadonlyMap<string, StatusCodeDefinition>;
  readonly expectedStreams: ExpectedStreams;
  /**
   * データ活用度合いの「期待される取得数」を数える間隔（分）。`coverageEquipment` がないときの、全設備共通の間隔（取り込み間隔の既定値）。
   * 設備の一覧を持たない呼び出しと、テスト専用の経路。評価・推移（本番の経路）は、必ず設備ごとの間隔（`coverageEquipment`）を渡し、この値は使わない。
   */
  readonly coverageSlotMinutes: number;
  /**
   * データ活用度合いを、設備ごとの間隔で数える設備（ロボット・環境センサー）。取得数・全データ数を、設備ごとに求めて、入口ごとに合算する。
   * 指定すると、`expectedStreams`・`coverageSlotMinutes` は、データ連携率に使わない（ここに並ぶ設備が、数える範囲）。
   * 観測値の入口は、観測値のカテゴリではなく、設備の種別（宣言した `stream`）を正とする。一覧にない設備の観測値は、数えない（期間の開始には使う）。
   */
  readonly coverageEquipment?: readonly CoverageEquipment[];
  /**
   * 手動入力のスロット（1 日）を数え始める下限（評価の対象の設備のうち、最も早い登録日時）。数え始めるのは、期間の開始（`from`）と、この日時の遅い方。
   * 省略すると、期間の開始から数える。
   */
  readonly coverageManualSince?: Date;
  /**
   * 累積の項目の基準にする、期間（from）より前の観測値（累積の項目だけが使われる。ほかの項目・期間内の観測値は無視する）。
   * 設備・項目・取得元ごとに、計測日時が最も新しい、使える観測値を、期間の直前の値にする（使う取得元の値だけを基準にする。D-26）。
   */
  readonly priorObservations?: readonly Observation[];
  /**
   * 合計（累積）の項目で、自動取り込みを使う設備・項目（`autoCumulativeKeysOf` の結果。D-26）。省略すると、この期間の観測値から決める。
   * 推移（区間ごとの集計）は、区間ではなく、推移の期間の全体で決めて渡す（区間ごとに取得元が変わらないように）。
   */
  readonly autoCumulativeKeys?: ReadonlySet<string>;
}

export interface Point {
  readonly observation: Observation;
  readonly observedMs: number;
}

/** 評価に使える観測値（論理削除でない・値がある・品質が使える・評価時刻までに受信済み）の計測日時（ミリ秒）。使えなければ undefined。 */
export function usableObservedMs(observation: Observation, knownAtMs: number): number | undefined {
  if (
    observation.isDeleted ||
    observation.value === null ||
    !isUsableQuality(observation.quality)
  ) {
    return undefined;
  }
  return Date.parse(observation.receivedAt) > knownAtMs
    ? undefined
    : Date.parse(observation.observedAt);
}

export function selectUsablePoints(
  observations: readonly Observation[],
  from: Date,
  to: Date,
  knownAt: Date,
): Point[] {
  const fromMs = from.getTime();
  const toMs = to.getTime();
  const knownAtMs = knownAt.getTime();
  const points: Point[] = [];
  for (const observation of observations) {
    const observedMs = usableObservedMs(observation, knownAtMs);
    if (observedMs === undefined || observedMs < fromMs || observedMs > toMs) {
      continue;
    }
    points.push({ observation, observedMs });
  }
  return points;
}

/** 累積の項目の、取得元を決める単位・基準を引く単位（設備・項目）。 */
function equipmentItemKey(observation: { equipmentId: string; itemKey: string }): string {
  return `${observation.equipmentId}#${observation.itemKey}`;
}

/** 累積の項目の基準を引く単位（設備・項目・取得元。取得元を混ぜない）。 */
export function baselineKey(
  observation: Pick<Observation, 'equipmentId' | 'itemKey' | 'source'>,
): string {
  return `${equipmentItemKey(observation)}#${observation.source}`;
}

/**
 * 合計（累積）の項目で、自動取り込みを使う設備・項目（キーは「設備#項目」）。使える点（期間内・使える品質・数値）に、自動取り込みが 1 件でもある
 * 設備・項目（D-26）。ここにない設備・項目は、手動入力だけを使う（手動入力もなければ、値は未取得）。
 */
export function autoCumulativeKeysOf(points: readonly Point[]): Set<string> {
  // 点ごとに、キーの文字列を組み立てない（窓ごと・点ごとの組み立てが、評価の時間の大きな部分を占めたため）。設備 → 項目の入れ子で、見つけたものだけ、キーにする
  const itemsByEquipment = new Map<string, Set<string>>();
  for (const { observation } of points) {
    if (
      observation.source === 'AUTO_IMPORT' &&
      typeof observation.value === 'number' &&
      isCumulativeItem(observation.itemKey)
    ) {
      const items = itemsByEquipment.get(observation.equipmentId);
      if (items === undefined) {
        itemsByEquipment.set(observation.equipmentId, new Set([observation.itemKey]));
      } else {
        items.add(observation.itemKey);
      }
    }
  }
  const keys = new Set<string>();
  for (const [equipmentId, items] of itemsByEquipment) {
    for (const itemKey of items) {
      keys.add(equipmentItemKey({ equipmentId, itemKey }));
    }
  }
  return keys;
}

/** 期間（from〜to。評価時刻までに受信済み）の観測値から、自動取り込みを使う設備・項目（合計〔累積〕の項目。D-26）を求める。 */
export function autoCumulativeKeysIn(
  observations: readonly Observation[],
  from: Date,
  to: Date,
  knownAt: Date = to,
): Set<string> {
  return autoCumulativeKeysOf(selectUsablePoints(observations, from, to, knownAt));
}

/** 合計（累積）の項目の手動入力が、自動取り込みを優先するため、評価に使われないか（D-26）。 */
export function isManualOverriddenByAuto(
  observation: Pick<Observation, 'equipmentId' | 'itemKey' | 'source'>,
  autoKeys: ReadonlySet<string>,
): boolean {
  return (
    observation.source === 'MANUAL' &&
    isCumulativeItem(observation.itemKey) &&
    autoKeys.has(equipmentItemKey(observation))
  );
}

/**
 * 累積の項目の、期間の直前の値（設備・項目・取得元ごとに、期間（fromMs）より前で、計測日時が最も新しい、使える数値の観測値）。
 * 取得元ごとに持つ（自動と手動を混ぜない。D-26）。推移（区間ごとの集計）が、区間をまたいで、基準を引き継ぐのにも使う。
 */
export function latestBaselineObservations(
  observations: readonly Observation[],
  fromMs: number,
  knownAtMs: number,
): Observation[] {
  const latest = new Map<string, { observedMs: number; observation: Observation }>();
  for (const observation of observations) {
    if (typeof observation.value !== 'number' || !isCumulativeItem(observation.itemKey)) {
      continue;
    }
    const observedMs = usableObservedMs(observation, knownAtMs);
    if (observedMs === undefined || observedMs >= fromMs) {
      continue;
    }
    const key = baselineKey(observation);
    const current = latest.get(key);
    if (current === undefined || observedMs > current.observedMs) {
      latest.set(key, { observedMs, observation });
    }
  }
  return [...latest.values()].map(({ observation }) => observation);
}

/** 累積の項目の基準を、期間（窓）の開始ごとに引く索引（`createBaselineIndex`）。 */
export interface BaselineIndex {
  /** `fromMs` より前で、最も新しい基準（基準のキー → 値）。`latestBaselineObservations` から作る値と同じ。 */
  before(fromMs: number): Map<string, number>;
}

/**
 * 累積の項目の基準の候補（設備・項目・取得元ごと）を、計測日時の順に 1 回だけ並べ、期間の開始ごとの基準を、二分探索で引く索引にする。
 * 窓（短期・当日〜90 日）ごとに、期間より前の全件を走査し直す（`latestBaselineObservations`）と、窓の数だけ、全件の解釈・キーの組み立てを繰り返すため。
 * 結果は `latestBaselineObservations(observations, fromMs, knownAtMs)` と同じ（同じ計測日時が複数あるときは、先に現れたものを使う）。
 */
export function createBaselineIndex(
  observations: readonly Observation[],
  knownAtMs: number,
): BaselineIndex {
  interface Candidate {
    readonly observedMs: number;
    readonly order: number;
    readonly value: number;
  }
  const groups = new Map<string, Candidate[]>();
  for (const [order, observation] of observations.entries()) {
    if (typeof observation.value !== 'number' || !isCumulativeItem(observation.itemKey)) {
      continue;
    }
    const observedMs = usableObservedMs(observation, knownAtMs);
    if (observedMs === undefined || Number.isNaN(observedMs)) {
      continue;
    }
    const key = baselineKey(observation);
    const candidate = { observedMs, order, value: observation.value };
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [candidate]);
    } else {
      group.push(candidate);
    }
  }
  for (const group of groups.values()) {
    group.sort((left, right) => left.observedMs - right.observedMs || left.order - right.order);
  }
  return {
    before(fromMs) {
      const baselines = new Map<string, number>();
      for (const [key, group] of groups) {
        // fromMs より前の、最後の候補（計測日時の昇順）
        let low = 0;
        let high = group.length;
        while (low < high) {
          const middle = (low + high) >>> 1;
          if ((group[middle]?.observedMs ?? Number.POSITIVE_INFINITY) < fromMs) {
            low = middle + 1;
          } else {
            high = middle;
          }
        }
        const last = group[low - 1];
        if (last === undefined) {
          continue;
        }
        // 同じ計測日時の候補は、先に現れた（order が小さい）ものを使う
        let first = low - 1;
        while (first > 0 && group[first - 1]?.observedMs === last.observedMs) {
          first -= 1;
        }
        baselines.set(key, group[first]?.value ?? last.value);
      }
      return baselines;
    },
  };
}

/** 同じ設備・項目・計測日時に自動取り込みと手動入力がある場合は、手動入力だけを残す。 */
function applyManualPriority(points: readonly Point[]): Point[] {
  // 判定する単位は、設備・項目・計測日時（取得元は含めない）。点ごとに、キーの文字列を組み立てず、設備 → 項目 → 計測日時の入れ子で引く
  const manualTimes = new Map<string, Map<string, Set<string>>>();
  for (const { observation } of points) {
    if (observation.source === 'MANUAL') {
      let items = manualTimes.get(observation.equipmentId);
      if (items === undefined) {
        items = new Map();
        manualTimes.set(observation.equipmentId, items);
      }
      const times = items.get(observation.itemKey);
      if (times === undefined) {
        items.set(observation.itemKey, new Set([observation.observedAt]));
      } else {
        times.add(observation.observedAt);
      }
    }
  }
  if (manualTimes.size === 0) {
    return [...points];
  }
  return points.filter(
    ({ observation }) =>
      observation.source === 'MANUAL' ||
      !manualTimes
        .get(observation.equipmentId)
        ?.get(observation.itemKey)
        ?.has(observation.observedAt),
  );
}

/** 計測日時が最も新しい点。同じ日時の点が複数あるときは、後のものを使う。 */
function latestOf<Item extends { readonly observedMs: number }>(
  items: readonly Item[],
): Item | undefined {
  let latest: Item | undefined;
  for (const item of items) {
    if (latest === undefined || item.observedMs >= latest.observedMs) {
      latest = item;
    }
  }
  return latest;
}

/**
 * 入力者ごとの最新の入力の平均（1 人 1 票）。入力の回数に偏らない。入力者の記録がない入力は、1 人の入力として扱う。
 * 期間内に入力のない人は、含まれない（点は、期間内のものだけが渡る）。
 */
function averageOfLatestPerEntrant(points: readonly Point[]): number | undefined {
  const latestByEntrant = new Map<string, { observedMs: number; value: number }>();
  for (const { observation, observedMs } of points) {
    if (typeof observation.value !== 'number') {
      continue;
    }
    const entrant = observation.enteredBy ?? '';
    const current = latestByEntrant.get(entrant);
    // 同じ日時なら、後に現れた点を使う
    if (current === undefined || observedMs >= current.observedMs) {
      latestByEntrant.set(entrant, { observedMs, value: observation.value });
    }
  }
  if (latestByEntrant.size === 0) {
    return undefined;
  }
  let total = 0;
  for (const { value } of latestByEntrant.values()) {
    total += value;
  }
  return normalizeMetric(total / latestByEntrant.size);
}

function aggregateNumericItem(
  aggregation: 'TOTAL' | 'LEVEL' | 'AVERAGE' | 'RATING',
  horizon: Horizon,
  points: readonly Point[],
): number | undefined {
  if (aggregation === 'RATING') {
    return averageOfLatestPerEntrant(points);
  }
  const numeric = points.flatMap(({ observation, observedMs }) =>
    typeof observation.value === 'number' ? [{ observedMs, value: observation.value }] : [],
  );
  const latest = latestOf(numeric);
  if (latest === undefined) {
    return undefined;
  }
  if (aggregation === 'LEVEL' && horizon === 'SHORT') {
    return latest.value;
  }
  const total = numeric.reduce((sum, point) => sum + point.value, 0);
  return normalizeMetric(aggregation === 'TOTAL' ? total : total / numeric.length);
}

/** 期間内の入力の値の合計（AVERAGE の項目の `sumKey`）。数値でない値は数えない（平均と同じ点だけを足す）。 */
function sumOfNumericPoints(points: readonly Point[]): number {
  let total = 0;
  for (const { observation } of points) {
    if (typeof observation.value === 'number') {
      total += observation.value;
    }
  }
  return normalizeMetric(total);
}

/**
 * 累積の値の増分の合計。計測日時の順の値を、直前の値（最初は基準）との差で足す。値が減ったときは、リセットとみなし、減った時点の値そのものを増分にする
 * （D-26）。評価の期間の値と、日ごとの収穫数（ADR-0028 の D-3）が、同じ規則を使う。
 */
export function cumulativeIncrement(sortedValues: readonly number[], baseline: number): number {
  let total = 0;
  let previous = baseline;
  for (const value of sortedValues) {
    total += value >= previous ? value - previous : value;
    previous = value;
  }
  return total;
}

/**
 * 累積の項目の期間の値: 期間内の増分の合計（D-26）。設備ごとに、計測日時の順に、直前の値（期間の最初は、基準。なければ 0）との差を足す。
 * 値が減ったときは、リセットとみなし、減った時点の値そのものを増分にする。
 */
function aggregateCumulativeItem(
  itemKey: string,
  points: readonly Point[],
  baselines: ReadonlyMap<string, number>,
  autoKeys: ReadonlySet<string>,
): number | undefined {
  const byEquipment = new Map<string, { observedMs: number; value: number }[]>();
  for (const { observation, observedMs } of points) {
    if (typeof observation.value !== 'number') {
      continue;
    }
    const group = byEquipment.get(observation.equipmentId);
    if (group === undefined) {
      byEquipment.set(observation.equipmentId, [{ observedMs, value: observation.value }]);
    } else {
      group.push({ observedMs, value: observation.value });
    }
  }
  if (byEquipment.size === 0) {
    return undefined;
  }
  let total = 0;
  for (const [equipmentId, group] of byEquipment) {
    // 同じ計測日時は、元の順序を保つ（安定な並べ替え）。並んでいる入力は、並べ替えない
    if (
      group.some(
        (point, index) => index > 0 && point.observedMs < (group[index - 1]?.observedMs ?? 0),
      )
    ) {
      group.sort((left, right) => left.observedMs - right.observedMs);
    }
    // 基準は、使う取得元（自動があれば自動、なければ手動）の値だけから選ぶ
    const source = autoKeys.has(`${equipmentId}#${itemKey}`) ? 'AUTO_IMPORT' : 'MANUAL';
    total += cumulativeIncrement(
      group.map((point) => point.value),
      baselines.get(`${equipmentId}#${itemKey}#${source}`) ?? 0,
    );
  }
  return normalizeMetric(total);
}

/**
 * 最新の累積値（同じ記録の、そろった項目の値。設備ごとに、最新の、そろった記録を選び、設備の値を足す）。
 * 最新の記録に欠けがあれば、その前の、そろった記録を使う（項目を、別々の記録から混ぜない）。そろった記録がなければ undefined。
 */
function latestCumulativeRecord(
  usable: readonly Point[],
  latest: LatestInput,
): { readonly values: Record<string, number>; readonly observedMs: number } | undefined {
  const itemKeys = new Set(latest.snapshotItemKeys);
  const candidates = usable.filter(
    ({ observation }) => typeof observation.value === 'number' && itemKeys.has(observation.itemKey),
  );
  const source =
    latest.autoOnly || candidates.some(({ observation }) => observation.source === 'AUTO_IMPORT')
      ? 'AUTO_IMPORT'
      : 'MANUAL';
  // 設備 → 計測日時 → 項目 → 値
  const records = new Map<string, Map<number, Map<string, number>>>();
  for (const { observation, observedMs } of candidates) {
    if (observation.source !== source || typeof observation.value !== 'number') {
      continue;
    }
    const byTime = records.get(observation.equipmentId) ?? new Map<number, Map<string, number>>();
    const items = byTime.get(observedMs) ?? new Map<string, number>();
    items.set(observation.itemKey, observation.value);
    byTime.set(observedMs, items);
    records.set(observation.equipmentId, byTime);
  }
  const totals: Record<string, number> = {};
  let newestMs: number | undefined;
  for (const byTime of records.values()) {
    const completeTimes = [...byTime]
      .filter(([, items]) => items.size === itemKeys.size)
      .map(([observedMs]) => observedMs);
    if (completeTimes.length === 0) {
      continue;
    }
    const observedMs = Math.max(...completeTimes);
    const items = byTime.get(observedMs);
    if (items === undefined) {
      continue;
    }
    for (const [itemKey, value] of items) {
      totals[itemKey] = (totals[itemKey] ?? 0) + value;
    }
    newestMs = Math.max(newestMs ?? observedMs, observedMs);
  }
  if (newestMs === undefined) {
    return undefined;
  }
  return {
    values: Object.fromEntries(
      Object.entries(totals).map(([key, total]) => [key, normalizeMetric(total)]),
    ),
    observedMs: newestMs,
  };
}

function resolveStatus(
  horizon: Horizon,
  points: readonly Point[],
  statusCodes: ReadonlyMap<string, StatusCodeDefinition>,
): { readonly detail: StatusDetail; readonly observedMs: number } | null {
  const resolved: { point: Point; detail: StatusDetail }[] = [];
  for (const point of points) {
    const definition =
      typeof point.observation.value === 'string'
        ? statusCodes.get(point.observation.value)
        : undefined;
    if (definition !== undefined && !definition.isDeleted) {
      resolved.push({
        point,
        detail: { code: definition.code, name: definition.name, category: definition.category },
      });
    }
  }
  if (resolved.length === 0) {
    return null;
  }
  let candidates = resolved;
  if (horizon === 'LONG') {
    // 引数の展開（Math.max(...配列)）は、点が約 12 万件を超えると、呼び出しのスタックが足りず失敗する
    // （ロボットが 1 分間隔の 90 日分）。件数に依存しないよう、ループで求める
    let worstSeverity = Number.NEGATIVE_INFINITY;
    for (const { detail } of resolved) {
      worstSeverity = Math.max(worstSeverity, STATUS_SEVERITY[detail.category]);
    }
    candidates = resolved.filter(
      ({ detail }) => STATUS_SEVERITY[detail.category] === worstSeverity,
    );
  }
  const latest = latestOf(candidates.map(({ point }) => point));
  const chosen = candidates.find(({ point }) => point === latest);
  return chosen === undefined
    ? null
    : { detail: chosen.detail, observedMs: chosen.point.observedMs };
}

function slotIndex(startMs: number, observedMs: number, slotMs: number, slotCount: number): number {
  return Math.min(slotCount - 1, Math.max(0, Math.floor((observedMs - startMs) / slotMs)));
}

interface CoverageEntry {
  readonly stream: 'robot' | 'sensor';
  readonly startMs: number;
  readonly slotMs: number;
  readonly slotCount: number;
  readonly slots: Set<number>;
}

/**
 * データ活用度合いの入力（取得数・全データ数）。定義（operation-health.md 1 章）:
 * 期間をスロットに区切り、データの入口（ロボット・環境センサー・手動入力）ごとに、
 * 値が1件以上あったスロットの数を「取得数」、スロットの総数を「全データ数」とする。
 * ロボット・環境センサーは、設備ごとに、その設備の「データが古い」の基準の長さで区切り、設備ごとの数を、入口ごとに合算する。
 * 設備ごとの数え始めは、期間の開始と設備の登録日時（`registeredAt`）の遅い方。登録後にデータが届かなかった期間は、欠測として数える
 * （最初の観測値からは数えない）。登録から、スロット 1 つ分が経つまでの設備は、数えない。
 * 手動入力のスロットは 1 日で、期間の開始と `coverageManualSince` の遅い方から数える。
 * 取得数には、手動優先（同じ計測日時の自動取り込みの値）などで集計から外れた値も、データが届いた・入力された事実として数える
 * （呼び出し側は、手動優先で除外する前の点を渡す）。
 * 数える設備も観測値もなければ、入力を作らない（undefined。観点は「不明」）。
 */
function computeCoverage(
  points: readonly Point[],
  input: AggregationInput,
): Record<string, number> | undefined {
  const fromMs = input.from.getTime();
  const toMs = input.to.getTime();
  const manualStartMs = Math.max(fromMs, input.coverageManualSince?.getTime() ?? fromMs);
  const manualSlotCount = Math.max(1, Math.ceil(Math.max(0, toMs - manualStartMs) / MS_PER_DAY));
  const manualSlots = new Set<number>();

  const entryOf = (
    stream: 'robot' | 'sensor',
    slotMinutes: number,
    startMs: number,
  ): CoverageEntry => ({
    stream,
    startMs,
    slotMs: slotMinutes * MS_PER_MINUTE,
    slotCount: Math.max(1, Math.ceil(Math.max(0, toMs - startMs) / (slotMinutes * MS_PER_MINUTE))),
    slots: new Set<number>(),
  });
  // 設備ごと（`coverageEquipment` がないときは、入口ごとに 1 つ。全設備共通の間隔）の、数える単位
  const entries = new Map<string, CoverageEntry>();
  if (input.coverageEquipment === undefined) {
    if (input.expectedStreams.robot) {
      entries.set('robot', entryOf('robot', input.coverageSlotMinutes, fromMs));
    }
    if (input.expectedStreams.sensor) {
      entries.set('sensor', entryOf('sensor', input.coverageSlotMinutes, fromMs));
    }
  } else {
    for (const item of input.coverageEquipment) {
      const registeredMs = item.registeredAt?.getTime();
      // 登録から、スロット 1 つ分が経つまでは、数えない
      if (registeredMs !== undefined && toMs - registeredMs < item.slotMinutes * MS_PER_MINUTE) {
        continue;
      }
      entries.set(
        String(item.equipmentId),
        entryOf(item.stream, item.slotMinutes, Math.max(fromMs, registeredMs ?? fromMs)),
      );
    }
  }
  // 観測値がなくても、数える設備があれば、取得数 0 として算出する。どちらもなければ、入力を作らない
  const hasCountedEquipment = input.coverageEquipment !== undefined && entries.size > 0;
  if (points.length === 0 && !hasCountedEquipment) {
    return undefined;
  }
  const entryKeyOf = (observation: Observation): string =>
    input.coverageEquipment !== undefined
      ? String(observation.equipmentId)
      : observation.category === 'ENVIRONMENT'
        ? 'sensor'
        : 'robot';

  for (const { observation, observedMs } of points) {
    if (observation.source === 'MANUAL') {
      manualSlots.add(slotIndex(manualStartMs, observedMs, MS_PER_DAY, manualSlotCount));
      continue;
    }
    const entry = entries.get(entryKeyOf(observation));
    if (entry !== undefined) {
      entry.slots.add(slotIndex(entry.startMs, observedMs, entry.slotMs, entry.slotCount));
    }
  }

  let robotDataCount = 0;
  let sensorDataCount = 0;
  let autoTotal = 0;
  for (const { stream, slots, slotCount } of entries.values()) {
    autoTotal += slotCount;
    if (stream === 'robot') {
      robotDataCount += slots.size;
    } else {
      sensorDataCount += slots.size;
    }
  }
  return {
    robotDataCount,
    sensorDataCount,
    manualDataCount: manualSlots.size,
    totalDataCount: autoTotal + manualSlotCount,
  };
}

/** 観測値を、視点（短期・長期）に応じて集計し、評価の入力にする。 */
export function aggregateMeasures(input: AggregationInput): Measures {
  const usable =
    input.usablePoints ??
    selectUsablePoints(input.observations ?? [], input.from, input.to, input.knownAt ?? input.to);
  const autoKeys = input.autoCumulativeKeys ?? autoCumulativeKeysOf(usable);
  // 合計（累積）の項目は、自動があれば、手動入力を使わない（D-26）。それ以外は、同じ計測日時のときだけ、手動入力を優先する
  const preferred = applyManualPriority(
    autoKeys.size === 0
      ? usable
      : usable.filter(({ observation }) => !isManualOverriddenByAuto(observation, autoKeys)),
  );

  const pointsByItem = new Map<string, Point[]>();
  for (const point of preferred) {
    const group = pointsByItem.get(point.observation.itemKey);
    if (group === undefined) {
      pointsByItem.set(point.observation.itemKey, [point]);
    } else {
      group.push(point);
    }
  }

  const baselines =
    input.baselines ??
    new Map(
      latestBaselineObservations(
        input.priorObservations ?? [],
        input.from.getTime(),
        (input.knownAt ?? input.to).getTime(),
      ).flatMap((observation) =>
        typeof observation.value === 'number'
          ? [[baselineKey(observation), observation.value] as const]
          : [],
      ),
    );
  const values: Record<string, number> = {};
  // 最新の値で使った値の、項目ごとの計測日時（短期・LATEST だけ）
  const latestObservedMs: Record<string, number> = {};
  for (const [itemKey, points] of pointsByItem) {
    const definition = findItemDefinition(itemKey);
    if (definition === undefined || definition.aggregation === 'STATUS') {
      continue;
    }
    // 最新の値で評価するときは、累積の項目を、増分にしない（下で、同じ記録の最新の累積値を求める）
    if (definition.aggregation === 'CUMULATIVE' && input.latest !== undefined) {
      continue;
    }
    const aggregated =
      definition.aggregation === 'CUMULATIVE'
        ? aggregateCumulativeItem(itemKey, points, baselines, autoKeys)
        : aggregateNumericItem(definition.aggregation, input.horizon, points);
    if (aggregated !== undefined) {
      values[itemKey] = aggregated;
      if (definition.aggregation === 'AVERAGE' && definition.sumKey !== undefined) {
        values[definition.sumKey] = sumOfNumericPoints(points);
      }
      if (input.latest !== undefined && definition.aggregation === 'LEVEL') {
        latestObservedMs[itemKey] = points.reduce(
          (newest, { observedMs }) => Math.max(newest, observedMs),
          Number.NEGATIVE_INFINITY,
        );
      }
    }
  }
  if (input.latest !== undefined && input.latest.snapshotItemKeys.length > 0) {
    const record = latestCumulativeRecord(usable, input.latest);
    if (record !== undefined) {
      Object.assign(values, record.values);
      for (const itemKey of Object.keys(record.values)) {
        latestObservedMs[itemKey] = record.observedMs;
      }
    }
  }

  if (input.horizon === 'LONG') {
    // 手動優先で集計から外れた値も、データが届いた・入力された事実として数える（`preferred` ではなく `usable` を渡す）
    Object.assign(values, computeCoverage(usable, input));
  }

  const resolved = resolveStatus(
    input.horizon,
    pointsByItem.get(STATUS_CODE_ITEM_KEY) ?? [],
    input.statusCodes,
  );
  if (input.latest !== undefined && resolved !== null) {
    latestObservedMs[STATUS_CODE_ITEM_KEY] = resolved.observedMs;
  }
  return {
    values,
    status: resolved?.detail ?? null,
    ...(input.latest === undefined ? {} : { latestObservedMs }),
  };
}
