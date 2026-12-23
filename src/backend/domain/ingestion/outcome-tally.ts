/**
 * 取り込みの、ファイルごとの結果の集計・判定（副作用なし）。
 * ファイルごとの結果（FileOutcome）を、設備ごと・取り込み元単位の結果に帰属させ、全体の件数に集計し、実行の結果（成功・一部成功・失敗）を決める。
 * ハウスごとの結果の統合、取り込みログの「エラー内容」の文言もここで決める。
 */

import type { EquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { FacilityIngestion, IngestionLog } from '@smart-farm/shared/schemas/ingestion';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import { isUsableQuality } from '../observation-quality.ts';

/** 設備ごとの、1 回の実行の集計（ログ・最終の実行の結果を決める）。 */
export interface Tally {
  filesProcessed: number;
  recordCount: number;
  rejectedCount: number;
  failedFiles: number;
  /** 設定したが、ファイルに見つからなかった項目の識別子（取り込みログの「エラー内容」に、項目名だけを残す）。 */
  missingFields: Set<string>;
  /** 取り込めなかった記録の、理由の種類ごとの件数（取り込みログの「エラー内容」に、件数だけを残す）。 */
  rejectionReasons: Map<RejectionKind, number>;
}

/** 記録を取り込めなかった理由の種類（表示順）。値・項目名は、ログに残さない。 */
export const REJECTION_LABELS = {
  UNDEFINED_ITEM: '定義にない項目',
  INVALID_VALUE: '値が不正',
  MISSING_VALUE: '値がない',
  UNREADABLE_TIMESTAMP: '計測日時が読めない',
  UNLINKED: '設備に結びつかない',
} as const;
export type RejectionKind = keyof typeof REJECTION_LABELS;
export type RejectionCounts = ReadonlyMap<RejectionKind, number>;

export function countRejection(
  counts: Map<RejectionKind, number>,
  kind: RejectionKind,
  by = 1,
): void {
  counts.set(kind, (counts.get(kind) ?? 0) + by);
}

export const emptyTally = (): Tally => ({
  filesProcessed: 0,
  recordCount: 0,
  rejectedCount: 0,
  failedFiles: 0,
  missingFields: new Set(),
  rejectionReasons: new Map(),
});

/**
 * 取り込みログの「エラー内容」。取り込めなかったファイルの件数と、設定した項目で、ファイルに見つからなかったもの（項目名だけ。値は含めない）。
 * どちらもなければ、なし（従来のログと同じ）。結果（成功・一部成功・失敗）は、項目の欠落では変えない。
 */
export function tallyErrorMessage(tally: Tally): string | undefined {
  const parts: string[] = [];
  if (tally.failedFiles > 0) {
    parts.push(`${String(tally.failedFiles)}件のファイルを取り込めませんでした`);
  }
  const reasons = (Object.keys(REJECTION_LABELS) as RejectionKind[]).flatMap((kind) => {
    const count = tally.rejectionReasons.get(kind) ?? 0;
    return count > 0 ? [`${REJECTION_LABELS[kind]} ${String(count)}件`] : [];
  });
  if (reasons.length > 0) {
    parts.push(`取り込めなかった記録: ${reasons.join('、')}`);
  }
  if (tally.missingFields.size > 0) {
    parts.push(`設定した項目がファイルに見つかりません: ${[...tally.missingFields].join(', ')}`);
  }
  return parts.length === 0 ? undefined : parts.join('。');
}

/** ファイルを取り込めなかった理由（通知・ログの文言を決める）。利用者に見せるため、内部情報を含めない。 */
export const FAILURE_REASONS = {
  READ: 'ファイルを読めませんでした',
  FORMAT: '形式が仕様と異なるため、取り込めませんでした',
  TOO_LARGE: 'ファイルが大きすぎるため、読み込めませんでした',
  UNEXPECTED: 'ファイルの取り込み中にエラーが発生しました',
} as const;
export type FailureKind = keyof typeof FAILURE_REASONS;

export interface FileOutcome {
  /** 取り込んだファイルの識別子（設備ごとのログの帰属に使う）。 */
  readonly fileId: string;
  readonly recordCount: number;
  readonly rejectedCount: number;
  readonly failed: boolean;
  /** 失敗した場合の理由（failed が true のとき）。 */
  readonly failureKind?: FailureKind;
  /** 観測値を保存した設備（評価し直す設備）。 */
  readonly equipmentIds: readonly EquipmentId[];
  /** 設備ごとの、保存した記録の数（評価に使える記録）。設備ごとのログに使う。 */
  readonly savedByEquipment: ReadonlyMap<EquipmentId, number>;
  /**
   * 設備ごとの、取り込めなかった記録の数（設備の項目で、定義にない項目・不正な値。不正な値は、新しく保存した観測値だけ数える。
   * 同じ不正な値が、更新のたびに、ログを増やさないように）。設備ごとのログに使う。
   */
  readonly rejectedByEquipment: ReadonlyMap<EquipmentId, number>;
  /** どの設備にも結びつかない、取り込めなかった記録の数（計測日時の誤り。失敗したファイルの 1 件も含む）。 */
  readonly unlinkedRejected: number;
  /** ハウスごとの結果（ファイルに結びつくハウスだけ）。 */
  readonly facilities: readonly FacilityIngestion[];
  /** 新しく保存した「不正」の観測値のうち、定義にないステータスコードの値の、コード値ごとの件数（SC-12-5）。 */
  readonly unregisteredStatusCodes: ReadonlyMap<string, number>;
  /** 設定したが、ファイルに見つからなかった項目の識別子（値は含めない）。 */
  readonly missingFields: readonly string[];
  /** 項目ごとの記録（定義にない項目・値が不正・値がない）を取り込めなかった理由の種類ごとの件数（設備のログに数える分）。 */
  readonly itemRejectionReasons: RejectionCounts;
  /** 設備に結びつかない記録（計測日時が読めない・設備が分からない）を取り込めなかった理由の種類ごとの件数。 */
  readonly unlinkedRejectionReasons: RejectionCounts;
}

export function failedOutcome(
  fileId: string,
  failureKind: FailureKind,
  rejectedCount = 0,
  failedFacilityIds: readonly string[] = [],
): FileOutcome {
  return {
    fileId,
    recordCount: 0,
    rejectedCount,
    failed: true,
    failureKind,
    equipmentIds: [],
    savedByEquipment: new Map(),
    rejectedByEquipment: new Map(),
    unlinkedRejected: rejectedCount,
    unregisteredStatusCodes: new Map(),
    missingFields: [],
    itemRejectionReasons: new Map(),
    unlinkedRejectionReasons: new Map(),
    facilities: failedFacilityIds.map((facilityId) => ({
      facilityId,
      result: 'FAILURE',
      recordCount: 0,
    })),
  };
}

/** 取り込み元の種別に合う設備の、対応表（ファイルの内容・パスから、設備・ハウスを引く）。 */
export interface EquipmentIndex {
  /** 取り込み元の種別に合う、有効な設備（取得間隔・ファイルパスを含む）。 */
  readonly members: readonly Equipment[];
  /** 設備 → 閲覧範囲のハウス（ロボット・センサーは親のハウス）。 */
  readonly facilityOf: ReadonlyMap<EquipmentId, string>;
  /**
   * ファイルのパス（設備の sourceFilePath）→ そのファイルの設備（記録の設備・取り込みログの設備）。
   * 設備ごとに 1 ファイル（パスは、設備の間で一意。ファイルの中に設備の識別子は持たない）。
   */
  readonly equipmentByFile: ReadonlyMap<string, EquipmentId>;
}

/** ハウスごとの結果を、まとめる（同じハウスは、1 つに。失敗が 1 つでもあれば失敗、件数は合計）。 */
export function mergeFacilities(entries: readonly FacilityIngestion[]): FacilityIngestion[] {
  const merged = new Map<string, FacilityIngestion>();
  for (const entry of entries) {
    const current = merged.get(entry.facilityId);
    merged.set(
      entry.facilityId,
      current === undefined
        ? entry
        : {
            facilityId: entry.facilityId,
            result:
              current.result === 'FAILURE' || entry.result === 'FAILURE' ? 'FAILURE' : 'SUCCESS',
            recordCount: current.recordCount + entry.recordCount,
          },
    );
  }
  return [...merged.values()].sort((left, right) =>
    left.facilityId.localeCompare(right.facilityId),
  );
}

export function decideResult(counts: {
  filesProcessed: number;
  failedFiles: number;
  recordCount: number;
  rejectedCount: number;
}): IngestionLog['result'] {
  if (counts.filesProcessed === 0 || (counts.failedFiles === 0 && counts.rejectedCount === 0)) {
    return 'SUCCESS';
  }
  return counts.recordCount > 0 ? 'PARTIAL' : 'FAILURE';
}

/** 保存した観測値から、ハウスごとの結果（成功。件数は、評価に使える記録）を求める。観測値がなければ、なし。 */
export function facilityResultsOf(
  observations: readonly Observation[],
  equipmentIndex: EquipmentIndex,
): FacilityIngestion[] {
  const entries: FacilityIngestion[] = [];
  for (const observation of observations) {
    const facilityId = equipmentIndex.facilityOf.get(observation.equipmentId);
    if (facilityId !== undefined) {
      entries.push({
        facilityId,
        result: 'SUCCESS',
        recordCount: isUsableQuality(observation.quality) ? 1 : 0,
      });
    }
  }
  return mergeFacilities(entries);
}

/**
 * 実行の結果を、設備ごとの結果と、設備に結びつかない結果に分ける。
 * ファイルが 1 つの設備のもの（設備のファイルパス）で、その設備の記録だけを含むときは、ファイルの結果のすべてを、その設備の結果にする。
 * 設備のファイルに、ほかの設備の記録が入る場合は、設備ごとの記録の数だけを、設備の結果にする。
 * 取り込めなかった記録・取り込めなかったファイル（設備が分からない）は、設備に結びつかない結果（取り込み元単位）にする。
 */
export function attributeOutcomes(
  outcomes: readonly (FileOutcome | null)[],
  equipmentIndex: EquipmentIndex,
): {
  readonly perEquipment: ReadonlyMap<EquipmentId, Tally>;
  readonly unlinked: Tally;
  readonly unlinkedFacilities: readonly FacilityIngestion[];
} {
  const perEquipment = new Map<EquipmentId, Tally>();
  const unlinked = emptyTally();
  const unlinkedFacilities: FacilityIngestion[] = [];
  const tallyOf = (equipmentId: EquipmentId): Tally => {
    const found = perEquipment.get(equipmentId) ?? emptyTally();
    perEquipment.set(equipmentId, found);
    return found;
  };
  for (const outcome of outcomes) {
    if (outcome === null) {
      continue;
    }
    const owner = equipmentIndex.equipmentByFile.get(outcome.fileId);
    const involved = new Set([
      ...outcome.savedByEquipment.keys(),
      ...outcome.rejectedByEquipment.keys(),
    ]);
    if (owner !== undefined && [...involved].every((id) => id === owner)) {
      const tally = tallyOf(owner);
      tally.filesProcessed += 1;
      tally.recordCount += outcome.recordCount;
      tally.rejectedCount +=
        (outcome.rejectedByEquipment.get(owner) ?? 0) + outcome.unlinkedRejected;
      tally.failedFiles += outcome.failed ? 1 : 0;
      addMissing(tally, outcome);
      addReasons(tally, outcome.itemRejectionReasons);
      addReasons(tally, outcome.unlinkedRejectionReasons);
      continue;
    }
    // 記録を保存した設備が 1 つだけのファイルは、結びつかない記録（解釈できない行など）も、その設備のログに数える
    // （1 つの設備のファイルの結果が、2 件のログに分かれないように）。新しい記録がないときは、数えない（同じ行が、ログを増やさない）
    const sole = involved.size === 1 ? [...involved][0] : undefined;
    const soleHasData = sole !== undefined && (outcome.savedByEquipment.get(sole) ?? 0) > 0;
    for (const equipmentId of involved) {
      const tally = tallyOf(equipmentId);
      tally.filesProcessed += 1;
      tally.recordCount += outcome.savedByEquipment.get(equipmentId) ?? 0;
      tally.rejectedCount += outcome.rejectedByEquipment.get(equipmentId) ?? 0;
      addMissing(tally, outcome);
      addReasons(tally, outcome.itemRejectionReasons);
      if (soleHasData) {
        addReasons(tally, outcome.unlinkedRejectionReasons);
        tally.rejectedCount += outcome.unlinkedRejected;
      }
    }
    if (soleHasData && !outcome.failed) {
      continue;
    }
    if (outcome.failed || outcome.unlinkedRejected > 0) {
      if (involved.size === 0) {
        addMissing(unlinked, outcome);
      }
      addReasons(unlinked, outcome.unlinkedRejectionReasons);
      unlinked.filesProcessed += 1;
      unlinked.rejectedCount += outcome.unlinkedRejected;
      unlinked.failedFiles += outcome.failed ? 1 : 0;
      if (outcome.failed) {
        unlinkedFacilities.push(...outcome.facilities);
      }
    }
  }
  return {
    perEquipment,
    unlinked,
    unlinkedFacilities: mergeFacilities(unlinkedFacilities),
  };
}

export function addReasons(tally: Tally, reasons: RejectionCounts): void {
  for (const [kind, count] of reasons) {
    countRejection(tally.rejectionReasons, kind, count);
  }
}

export function addMissing(tally: Tally, outcome: FileOutcome): void {
  for (const itemKey of outcome.missingFields) {
    tally.missingFields.add(itemKey);
  }
}

/** ファイルごとの結果（取り込み済みで対象外の null を除く）を、件数に集計する。 */
export function tallyOutcomes(outcomes: readonly (FileOutcome | null)[]): {
  readonly filesProcessed: number;
  readonly recordCount: number;
  readonly rejectedCount: number;
  readonly failedFiles: number;
  /** 最初に失敗したファイルの理由（通知の文言に使う）。 */
  readonly firstFailureKind: FailureKind | undefined;
  /** 観測値を保存した設備（評価し直す設備）。 */
  readonly affectedEquipmentIds: readonly EquipmentId[];
  /** ハウスごとの結果。 */
  readonly facilities: readonly FacilityIngestion[];
} {
  const affected = new Set<EquipmentId>();
  const facilityEntries: FacilityIngestion[] = [];
  let filesProcessed = 0;
  let recordCount = 0;
  let rejectedCount = 0;
  let failedFiles = 0;
  let firstFailureKind: FailureKind | undefined;
  for (const outcome of outcomes) {
    if (outcome === null) {
      continue;
    }
    filesProcessed += 1;
    recordCount += outcome.recordCount;
    rejectedCount += outcome.rejectedCount;
    failedFiles += outcome.failed ? 1 : 0;
    firstFailureKind ??= outcome.failureKind;
    for (const equipmentId of outcome.equipmentIds) {
      affected.add(equipmentId);
    }
    facilityEntries.push(...outcome.facilities);
  }
  return {
    filesProcessed,
    recordCount,
    rejectedCount,
    failedFiles,
    firstFailureKind,
    affectedEquipmentIds: [...affected],
    facilities: mergeFacilities(facilityEntries),
  };
}
