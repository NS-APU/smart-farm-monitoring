/**
 * 取り込みの、ファイルごとの結果の集計・判定の単体テスト。
 * ファイルごとの結果を、設備ごと・取り込み元単位の結果に帰属させ（attributeOutcomes）、全体の件数に集計し（tallyOutcomes）、
 * 実行の結果（成功・一部成功・失敗）を決める（decideResult）。副作用のない関数の、現状の入出力を固定する。
 */

import { describe, expect, it } from 'vitest';
import { toEquipmentId, type EquipmentId } from '@smart-farm/shared/schemas/common';
import type { FacilityIngestion } from '@smart-farm/shared/schemas/ingestion';
import type { Observation } from '@smart-farm/shared/schemas/observation';
import {
  attributeOutcomes,
  decideResult,
  emptyTally,
  facilityResultsOf,
  failedOutcome,
  mergeFacilities,
  tallyErrorMessage,
  tallyOutcomes,
  type EquipmentIndex,
  type FileOutcome,
  type RejectionKind,
  type Tally,
} from '../../../../src/backend/application/ingestion/ingestion-service.ts';

const R1 = toEquipmentId('ROBOT-1');
const R2 = toEquipmentId('ROBOT-2');

const INDEX: EquipmentIndex = {
  members: [],
  facilityOf: new Map([
    [R1, 'FAC-1'],
    [R2, 'FAC-2'],
  ]),
  equipmentByFile: new Map([
    ['/r/1.json', R1],
    ['/r/2.json', R2],
  ]),
};

function outcomeOf(overrides: Partial<FileOutcome> & { fileId: string }): FileOutcome {
  return {
    recordCount: 0,
    rejectedCount: 0,
    failed: false,
    equipmentIds: [],
    savedByEquipment: new Map(),
    rejectedByEquipment: new Map(),
    unlinkedRejected: 0,
    facilities: [],
    unregisteredStatusCodes: new Map(),
    missingFields: [],
    itemRejectionReasons: new Map(),
    unlinkedRejectionReasons: new Map(),
    ...overrides,
  };
}

/** 比べやすいように、集計を、素の値にする。 */
function plain(tally: Tally | undefined): unknown {
  if (tally === undefined) {
    return undefined;
  }
  return {
    filesProcessed: tally.filesProcessed,
    recordCount: tally.recordCount,
    rejectedCount: tally.rejectedCount,
    failedFiles: tally.failedFiles,
    missingFields: [...tally.missingFields],
    rejectionReasons: Object.fromEntries(tally.rejectionReasons),
  };
}

const ZERO = {
  filesProcessed: 0,
  recordCount: 0,
  rejectedCount: 0,
  failedFiles: 0,
  missingFields: [],
  rejectionReasons: {},
};

describe('attributeOutcomes: ファイルの結果の帰属', () => {
  it('ファイルの持ち主の設備の記録だけのファイルは、結果のすべてを、その設備の結果にする', () => {
    const result = attributeOutcomes(
      [
        outcomeOf({
          fileId: '/r/1.json',
          recordCount: 5,
          rejectedCount: 2,
          savedByEquipment: new Map([[R1, 5]]),
          rejectedByEquipment: new Map([[R1, 1]]),
          unlinkedRejected: 1,
          missingFields: ['temperature'],
          itemRejectionReasons: new Map<RejectionKind, number>([['INVALID_VALUE', 1]]),
          unlinkedRejectionReasons: new Map<RejectionKind, number>([['UNREADABLE_TIMESTAMP', 1]]),
        }),
      ],
      INDEX,
    );
    expect([...result.perEquipment.keys()]).toEqual([R1]);
    expect(plain(result.perEquipment.get(R1))).toEqual({
      filesProcessed: 1,
      recordCount: 5,
      rejectedCount: 2,
      failedFiles: 0,
      missingFields: ['temperature'],
      rejectionReasons: { INVALID_VALUE: 1, UNREADABLE_TIMESTAMP: 1 },
    });
    expect(plain(result.unlinked)).toEqual(ZERO);
    expect(result.unlinkedFacilities).toEqual([]);
  });

  it('持ち主のファイルに、ほかの設備の記録が入るときは、設備ごとの記録の数だけを、それぞれの設備の結果にする', () => {
    const result = attributeOutcomes(
      [
        outcomeOf({
          fileId: '/r/1.json',
          recordCount: 5,
          savedByEquipment: new Map([
            [R1, 3],
            [R2, 2],
          ]),
          rejectedByEquipment: new Map([[R2, 1]]),
        }),
      ],
      INDEX,
    );
    expect(plain(result.perEquipment.get(R1))).toEqual({
      ...ZERO,
      filesProcessed: 1,
      recordCount: 3,
    });
    expect(plain(result.perEquipment.get(R2))).toEqual({
      ...ZERO,
      filesProcessed: 1,
      recordCount: 2,
      rejectedCount: 1,
    });
    expect(plain(result.unlinked)).toEqual(ZERO);
  });

  it('保存した設備が 1 つだけのファイルは、結びつかない記録も、その設備に数える（取り込み元単位の結果にしない）', () => {
    const result = attributeOutcomes(
      [
        outcomeOf({
          fileId: '/unknown.json',
          recordCount: 4,
          rejectedCount: 2,
          savedByEquipment: new Map([[R2, 4]]),
          unlinkedRejected: 2,
          unlinkedRejectionReasons: new Map<RejectionKind, number>([['UNLINKED', 2]]),
        }),
      ],
      INDEX,
    );
    expect(plain(result.perEquipment.get(R2))).toEqual({
      ...ZERO,
      filesProcessed: 1,
      recordCount: 4,
      rejectedCount: 2,
      rejectionReasons: { UNLINKED: 2 },
    });
    expect(plain(result.unlinked)).toEqual(ZERO);
  });

  it('新しい記録を保存していない設備の結びつかない記録は、その設備に数えず、取り込み元単位の結果にする', () => {
    const result = attributeOutcomes(
      [
        outcomeOf({
          fileId: '/unknown.json',
          rejectedCount: 3,
          rejectedByEquipment: new Map([[R2, 1]]),
          unlinkedRejected: 2,
          unlinkedRejectionReasons: new Map<RejectionKind, number>([['UNREADABLE_TIMESTAMP', 2]]),
        }),
      ],
      INDEX,
    );
    expect(plain(result.perEquipment.get(R2))).toEqual({
      ...ZERO,
      filesProcessed: 1,
      rejectedCount: 1,
    });
    expect(plain(result.unlinked)).toEqual({
      ...ZERO,
      filesProcessed: 1,
      rejectedCount: 2,
      rejectionReasons: { UNREADABLE_TIMESTAMP: 2 },
    });
  });

  it('持ち主のいるファイルの失敗は、その設備の失敗にする', () => {
    const result = attributeOutcomes([failedOutcome('/r/1.json', 'FORMAT', 1)], INDEX);
    expect(plain(result.perEquipment.get(R1))).toEqual({
      ...ZERO,
      filesProcessed: 1,
      rejectedCount: 1,
      failedFiles: 1,
    });
    expect(plain(result.unlinked)).toEqual(ZERO);
    expect(result.unlinkedFacilities).toEqual([]);
  });

  it('設備が分からないファイルの失敗は、取り込み元単位の結果にする（ハウスごとの失敗も、そちらに載せる）', () => {
    const result = attributeOutcomes(
      [
        {
          ...failedOutcome('/unknown.json', 'READ', 1, ['FAC-2', 'FAC-1']),
          missingFields: ['humidity'],
        },
      ],
      INDEX,
    );
    expect(result.perEquipment.size).toBe(0);
    expect(plain(result.unlinked)).toEqual({
      ...ZERO,
      filesProcessed: 1,
      rejectedCount: 1,
      failedFiles: 1,
      missingFields: ['humidity'],
    });
    expect(result.unlinkedFacilities).toEqual([
      { facilityId: 'FAC-1', result: 'FAILURE', recordCount: 0 },
      { facilityId: 'FAC-2', result: 'FAILURE', recordCount: 0 },
    ]);
  });

  it('結果が null（取り込み済みで対象外）のファイルは、読み飛ばす', () => {
    const result = attributeOutcomes([null, null], INDEX);
    expect(result.perEquipment.size).toBe(0);
    expect(plain(result.unlinked)).toEqual(ZERO);
    expect(result.unlinkedFacilities).toEqual([]);
  });

  it('同じ設備の複数のファイルの結果は、合計する', () => {
    const result = attributeOutcomes(
      [
        outcomeOf({ fileId: '/r/1.json', recordCount: 2, savedByEquipment: new Map([[R1, 2]]) }),
        outcomeOf({ fileId: '/r/1.json', recordCount: 3, savedByEquipment: new Map([[R1, 3]]) }),
      ],
      INDEX,
    );
    expect(plain(result.perEquipment.get(R1))).toEqual({
      ...ZERO,
      filesProcessed: 2,
      recordCount: 5,
    });
  });
});

describe('tallyOutcomes: ファイルごとの結果の集計', () => {
  it('null を除き、件数を合計する', () => {
    const result = tallyOutcomes([
      null,
      outcomeOf({ fileId: 'a', recordCount: 3, rejectedCount: 1 }),
      outcomeOf({ fileId: 'b', recordCount: 4, rejectedCount: 0 }),
    ]);
    expect(result).toMatchObject({
      filesProcessed: 2,
      recordCount: 7,
      rejectedCount: 1,
      failedFiles: 0,
      firstFailureKind: undefined,
      affectedEquipmentIds: [],
      facilities: [],
    });
  });

  it('結果がなければ、すべて 0', () => {
    expect(tallyOutcomes([])).toMatchObject({ filesProcessed: 0, recordCount: 0, failedFiles: 0 });
    expect(tallyOutcomes([null])).toMatchObject({ filesProcessed: 0, recordCount: 0 });
  });

  it('失敗したファイルを数え、最初の失敗の理由を残す', () => {
    const result = tallyOutcomes([
      outcomeOf({ fileId: 'a' }),
      failedOutcome('b', 'FORMAT'),
      failedOutcome('c', 'TOO_LARGE'),
    ]);
    expect(result.failedFiles).toBe(2);
    expect(result.firstFailureKind).toBe('FORMAT');
  });

  it('影響した設備は、重複を除き、現れた順に返す', () => {
    const result = tallyOutcomes([
      outcomeOf({ fileId: 'a', equipmentIds: [R2, R1] }),
      outcomeOf({ fileId: 'b', equipmentIds: [R1] }),
    ]);
    expect(result.affectedEquipmentIds).toEqual([R2, R1]);
  });

  it('ハウスごとの結果は、同じハウスを統合する', () => {
    const result = tallyOutcomes([
      outcomeOf({
        fileId: 'a',
        facilities: [{ facilityId: 'FAC-2', result: 'SUCCESS', recordCount: 1 }],
      }),
      outcomeOf({
        fileId: 'b',
        facilities: [
          { facilityId: 'FAC-1', result: 'SUCCESS', recordCount: 2 },
          { facilityId: 'FAC-2', result: 'FAILURE', recordCount: 0 },
        ],
      }),
    ]);
    expect(result.facilities).toEqual([
      { facilityId: 'FAC-1', result: 'SUCCESS', recordCount: 2 },
      { facilityId: 'FAC-2', result: 'FAILURE', recordCount: 1 },
    ]);
  });
});

describe('decideResult: 実行の結果', () => {
  const base = { filesProcessed: 1, failedFiles: 0, recordCount: 0, rejectedCount: 0 };
  it.each([
    ['処理したファイルが 0 件', { ...base, filesProcessed: 0, failedFiles: 1 }, 'SUCCESS'],
    ['失敗も不正もない', { ...base, recordCount: 5 }, 'SUCCESS'],
    ['記録を保存して、不正がある', { ...base, recordCount: 5, rejectedCount: 1 }, 'PARTIAL'],
    [
      '記録を保存して、失敗したファイルがある',
      { ...base, recordCount: 5, failedFiles: 1 },
      'PARTIAL',
    ],
    ['記録を保存できず、不正がある', { ...base, rejectedCount: 2 }, 'FAILURE'],
    ['記録を保存できず、失敗したファイルがある', { ...base, failedFiles: 1 }, 'FAILURE'],
  ] as const)('%s → %s', (_name, counts, expected) => {
    expect(decideResult(counts)).toBe(expected);
  });
});

describe('mergeFacilities: ハウスごとの結果の統合', () => {
  it('空なら空', () => {
    expect(mergeFacilities([])).toEqual([]);
  });

  it('同じハウスを 1 つにする（件数は合計。失敗が 1 つでもあれば失敗）', () => {
    const entries: FacilityIngestion[] = [
      { facilityId: 'FAC-1', result: 'SUCCESS', recordCount: 1 },
      { facilityId: 'FAC-1', result: 'FAILURE', recordCount: 0 },
      { facilityId: 'FAC-1', result: 'SUCCESS', recordCount: 4 },
    ];
    expect(mergeFacilities(entries)).toEqual([
      { facilityId: 'FAC-1', result: 'FAILURE', recordCount: 5 },
    ]);
  });

  it('すべて成功なら成功。ハウス ID の順に並べる', () => {
    expect(
      mergeFacilities([
        { facilityId: 'FAC-2', result: 'SUCCESS', recordCount: 1 },
        { facilityId: 'FAC-1', result: 'SUCCESS', recordCount: 2 },
        { facilityId: 'FAC-2', result: 'SUCCESS', recordCount: 3 },
      ]),
    ).toEqual([
      { facilityId: 'FAC-1', result: 'SUCCESS', recordCount: 2 },
      { facilityId: 'FAC-2', result: 'SUCCESS', recordCount: 4 },
    ]);
  });
});

describe('tallyErrorMessage: 取り込みログの「エラー内容」', () => {
  function tallyWith(overrides: {
    failedFiles?: number;
    reasons?: [RejectionKind, number][];
    missing?: string[];
  }): Tally {
    return {
      ...emptyTally(),
      failedFiles: overrides.failedFiles ?? 0,
      rejectionReasons: new Map(overrides.reasons ?? []),
      missingFields: new Set(overrides.missing ?? []),
    };
  }

  it('どれもなければ、なし', () => {
    expect(tallyErrorMessage(tallyWith({}))).toBeUndefined();
  });

  it('失敗したファイルだけ', () => {
    expect(tallyErrorMessage(tallyWith({ failedFiles: 2 }))).toBe(
      '2件のファイルを取り込めませんでした',
    );
  });

  it('理由の種類の件数だけ（表示順。件数 0 は載せない）', () => {
    expect(
      tallyErrorMessage(
        tallyWith({
          reasons: [
            ['UNLINKED', 1],
            ['INVALID_VALUE', 3],
            ['MISSING_VALUE', 0],
          ],
        }),
      ),
    ).toBe('取り込めなかった記録: 値が不正 3件、設備に結びつかない 1件');
  });

  it('見つからない項目だけ（項目名のみ）', () => {
    expect(tallyErrorMessage(tallyWith({ missing: ['a', 'b'] }))).toBe(
      '設定した項目がファイルに見つかりません: a, b',
    );
  });

  it('すべてあれば、「。」でつなぐ', () => {
    expect(
      tallyErrorMessage(
        tallyWith({ failedFiles: 1, reasons: [['UNDEFINED_ITEM', 2]], missing: ['a'] }),
      ),
    ).toBe(
      '1件のファイルを取り込めませんでした。取り込めなかった記録: 定義にない項目 2件。設定した項目がファイルに見つかりません: a',
    );
  });
});

describe('facilityResultsOf: 保存した観測値からの、ハウスごとの結果', () => {
  function observation(equipmentId: EquipmentId, quality: Observation['quality']): Observation {
    return {
      equipmentId,
      category: 'STATUS',
      itemKey: 'item',
      observedAt: '2026-01-01T00:00:00.000Z',
      value: 1,
      source: 'AUTO_IMPORT',
      quality,
      receivedAt: '2026-01-01T00:00:00.000Z',
      isDeleted: false,
    };
  }

  it('観測値がなければ、なし', () => {
    expect(facilityResultsOf([], INDEX)).toEqual([]);
  });

  it('評価に使える品質（正常・遅延）だけを、件数に数える。成功として、ハウスごとにまとめる', () => {
    const result = facilityResultsOf(
      [
        observation(R2, 'VALID'),
        observation(R1, 'LATE'),
        observation(R1, 'INVALID'),
        observation(R1, 'MISSING'),
      ],
      INDEX,
    );
    expect(result).toEqual([
      { facilityId: 'FAC-1', result: 'SUCCESS', recordCount: 1 },
      { facilityId: 'FAC-2', result: 'SUCCESS', recordCount: 1 },
    ]);
  });

  it('ハウスが分からない設備の観測値は、含めない', () => {
    expect(facilityResultsOf([observation(toEquipmentId('ROBOT-9'), 'VALID')], INDEX)).toEqual([]);
  });
});
