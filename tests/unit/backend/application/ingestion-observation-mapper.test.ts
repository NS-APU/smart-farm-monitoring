/**
 * パース結果から観測値への変換（toObservations）の単体テスト。
 * 定義にない項目・値の欠損・不正な値・設備に結びつかない・計測日時が読めない場合の、観測値と、却下の件数・理由の内訳を確認する。
 */

import { describe, expect, it } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type {
  FormatProfile,
  ParsedFile,
} from '../../../../src/backend/application/ports/format-profile.ts';
import { toObservations } from '../../../../src/backend/application/ingestion/observation-mapper.ts';

const EQUIPMENT = toEquipmentId('E-1');
const OBSERVED_AT = '2026-01-01T12:00:00.000Z';
const RECEIVED_AT = new Date('2026-01-01T12:01:00.000Z');
const RULES = { lateAfterMinutes: 10, futureToleranceMinutes: 5 } as const;

function profileOf(parsed: ParsedFile): FormatProfile {
  return {
    profileId: 'test-json',
    version: '1.0.0',
    status: 'PROVISIONAL',
    versionLabel: 'test-json@1.0.0(PROVISIONAL)',
    parse: () => parsed,
  };
}

/** 理由ごとの件数（0 件の理由は除く）。 */
function reasonCounts(reasons: ReadonlyMap<string, number>): Record<string, number> {
  return Object.fromEntries([...reasons].filter(([, count]) => count > 0));
}

function map(
  parsed: ParsedFile,
  equipmentId: typeof EQUIPMENT | null = EQUIPMENT,
  receivedAt = RECEIVED_AT,
) {
  return toObservations(
    profileOf(parsed),
    'file-1',
    '{}',
    equipmentId ?? undefined,
    new Map(),
    receivedAt,
    RULES,
  );
}

describe('toObservations: 観測値への変換', () => {
  it('正常な項目は、品質 VALID の観測値になり、版・ファイル・受信日時を持つ', () => {
    const result = map({
      record: { observedAt: OBSERVED_AT, fields: { harvestCount: 12 } },
      rejectedCount: 0,
    });
    expect(result.rejectedCount).toBe(0);
    expect(result.observations).toEqual([
      {
        equipmentId: EQUIPMENT,
        category: 'HARVEST',
        itemKey: 'harvestCount',
        observedAt: OBSERVED_AT,
        value: 12,
        source: 'AUTO_IMPORT',
        quality: 'VALID',
        receivedAt: RECEIVED_AT.toISOString(),
        sourceFileId: 'file-1',
        formatProfileVersion: 'test-json@1.0.0(PROVISIONAL)',
        isDeleted: false,
      },
    ]);
  });

  it('値が null の項目は、値を持たない MISSING の観測値になり、却下に数える（MISSING は却下の品質）', () => {
    const result = map({
      record: { observedAt: OBSERVED_AT, fields: { harvestCount: null } },
      rejectedCount: 0,
    });
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0]).toMatchObject({ quality: 'MISSING', value: null });
    expect(result.rejectedCount).toBe(1);
  });

  it('値が型・範囲に合わない項目は、不正（INVALID）の観測値として保存し、却下に数える（値は残す）', () => {
    const result = map({
      record: { observedAt: OBSERVED_AT, fields: { harvestCount: -1 } },
      rejectedCount: 0,
    });
    expect(result.observations[0]).toMatchObject({ quality: 'INVALID', value: -1 });
    expect(result.rejectedCount).toBe(1);
    expect(result.unlinkedRejected).toBe(0);
  });

  it('値が数値でも文字列でもない不正な値は、値を残さない（null）', () => {
    const result = map({
      record: { observedAt: OBSERVED_AT, fields: { harvestCount: { nested: true } } },
      rejectedCount: 0,
    });
    expect(result.observations[0]).toMatchObject({ quality: 'INVALID', value: null });
  });

  it('定義にない項目は、観測値にせず、設備ごとの却下と、定義にない項目の数に数える', () => {
    const result = map({
      record: { observedAt: OBSERVED_AT, fields: { noSuchItem: 1, harvestCount: 3 } },
      rejectedCount: 0,
    });
    expect(result.observations.map((item) => item.itemKey)).toEqual(['harvestCount']);
    expect(result.rejectedCount).toBe(1);
    expect(result.unknownItemCount).toBe(1);
    expect(result.itemRejected.get(EQUIPMENT)).toBe(1);
    expect(result.unlinkedRejected).toBe(0);
  });

  it('受信が計測より基準（遅れ）を超えて遅い項目は、LATE になる（却下ではない）', () => {
    const result = map(
      { record: { observedAt: OBSERVED_AT, fields: { harvestCount: 1 } }, rejectedCount: 0 },
      EQUIPMENT,
      new Date('2026-01-01T12:30:00.000Z'),
    );
    expect(result.observations[0]?.quality).toBe('LATE');
    expect(result.rejectedCount).toBe(0);
  });

  it('計測日時が、許容を超えて未来の項目は、不正（INVALID）になる', () => {
    const result = map(
      { record: { observedAt: OBSERVED_AT, fields: { harvestCount: 1 } }, rejectedCount: 0 },
      EQUIPMENT,
      new Date('2026-01-01T11:50:00.000Z'),
    );
    expect(result.observations[0]?.quality).toBe('INVALID');
    expect(result.rejectedCount).toBe(1);
  });

  it('設備に結びつかない記録は、観測値を作らず、「設備に結びつかない」として却下 1 件に数える', () => {
    const result = map(
      { record: { observedAt: OBSERVED_AT, fields: { harvestCount: 1 } }, rejectedCount: 0 },
      null,
    );
    expect(result.observations).toEqual([]);
    expect(result.rejectedCount).toBe(1);
    expect(result.unlinkedRejected).toBe(1);
    expect(reasonCounts(result.unlinkedReasons)).toEqual({ UNLINKED: 1 });
  });

  it('記録の計測日時が日時として読めなければ、観測値を作らず、「計測日時が読めない」として却下 1 件に数える', () => {
    const result = map({
      record: { observedAt: 'not-a-date', fields: { harvestCount: 1 } },
      rejectedCount: 0,
    });
    expect(result.observations).toEqual([]);
    expect(result.rejectedCount).toBe(1);
    expect(result.unlinkedRejected).toBe(1);
    expect(reasonCounts(result.unlinkedReasons)).toEqual({ UNREADABLE_TIMESTAMP: 1 });
  });

  it('プロファイルが記録を読めなかった（記録なし・却下 1）ときは、「計測日時が読めない」の 1 件になる', () => {
    const result = map({ record: undefined, rejectedCount: 1 });
    expect(result.observations).toEqual([]);
    expect(result.rejectedCount).toBe(1);
    expect(result.unlinkedRejected).toBe(1);
    expect(reasonCounts(result.unlinkedReasons)).toEqual({ UNREADABLE_TIMESTAMP: 1 });
  });

  it('見つからなかった項目（missingFields）は、そのまま返す。なければ空', () => {
    expect(
      map({ record: undefined, rejectedCount: 0, missingFields: ['harvestCount'] }).missingFields,
    ).toEqual(['harvestCount']);
    expect(map({ record: undefined, rejectedCount: 0 }).missingFields).toEqual([]);
  });

  it('設備が決まらない記録は、計測日時が読めなくても、「設備に結びつかない」だけを数える', () => {
    const result = map({ record: { observedAt: 'x', fields: {} }, rejectedCount: 0 }, null);
    expect(reasonCounts(result.unlinkedReasons)).toEqual({ UNLINKED: 1 });
  });
});
