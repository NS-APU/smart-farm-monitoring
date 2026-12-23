/**
 * 取り込み用ファイルの検査（createFileInspector）の単体テスト。
 * 読めない理由（空・形式違い・計測日時なし）と、取り込みで「欠損」「不正」になる項目の警告を確認する。保存はしない。
 */

import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import { createFileInspector } from '../../../../src/backend/application/ingestion/ingestion-service.ts';
import {
  FormatError,
  type FormatProfile,
  type ParsedFile,
} from '../../../../src/backend/application/ports/format-profile.ts';

const NOW = new Date('2026-01-01T12:01:00.000Z');
const OBSERVED_AT = '2026-01-01T12:00:00.000Z';
const SOURCE: IngestionSource = { sourceId: 'robot', kind: 'ROBOT', profileId: 'robot-json' };
const EQUIPMENT = toEquipmentId('R-1');

function setup(parse: (content: string) => ParsedFile, sources: IngestionSource[] = [SOURCE]) {
  const profile: FormatProfile = {
    profileId: 'robot-json',
    version: '1.0.0',
    status: 'PROVISIONAL',
    versionLabel: 'robot-json@1.0.0(PROVISIONAL)',
    parse,
  };
  const loadStatusCodes = vi.fn(() => Promise.resolve(new Map()));
  const inspect = createFileInspector({
    ingestionSettings: { listSources: () => Promise.resolve(sources) },
    profiles: { get: (profileId) => (profileId === profile.profileId ? profile : undefined) },
    clock: { now: () => NOW, sleep: () => Promise.resolve() },
    settings: { lateAfterMinutes: 10, futureToleranceMinutes: 5 },
    loadStatusCodes,
  });
  return { inspect, loadStatusCodes };
}

describe('createFileInspector: ファイルの検査', () => {
  it('空のファイルは、置けない理由「ファイルが空です」にする（読み取りも、定義の読み出しもしない）', async () => {
    const parse = vi.fn();
    const { inspect, loadStatusCodes } = setup(parse);
    const result = await inspect('robot', EQUIPMENT, '  \n');
    expect(result).toEqual({
      ok: false,
      formatLabel: 'robot-json@1.0.0(PROVISIONAL)',
      size: 3,
      itemCount: 0,
      warnings: [],
      problems: ['ファイルが空です'],
    });
    expect(parse).not.toHaveBeenCalled();
    expect(loadStatusCodes).not.toHaveBeenCalled();
  });

  it('形式が仕様と異なれば、版を示して、置けない理由にする。形式の違い以外のエラーは、そのまま投げる', async () => {
    const { inspect } = setup(() => {
      throw new FormatError('不正');
    });
    expect(await inspect('robot', EQUIPMENT, '{')).toMatchObject({
      ok: false,
      problems: ['ファイルの形式が、取り込みの仕様（robot-json@1.0.0(PROVISIONAL)）と異なります'],
    });
    const { inspect: failing } = setup(() => {
      throw new TypeError('想定外');
    });
    await expect(failing('robot', EQUIPMENT, '{}')).rejects.toThrow('想定外');
  });

  it('計測日時が読み取れなければ（記録なし・日時が不正）、置けない理由にする', async () => {
    const noRecord = setup(() => ({ record: undefined, rejectedCount: 1 }));
    expect(await noRecord.inspect('robot', EQUIPMENT, '{}')).toMatchObject({
      ok: false,
      problems: ['計測日時が読み取れません'],
    });
    const badDate = setup(() => ({
      record: { observedAt: 'not-a-date', fields: { harvestCount: 1 } },
      rejectedCount: 0,
    }));
    expect(await badDate.inspect('robot', EQUIPMENT, '{}')).toMatchObject({
      ok: false,
      problems: ['計測日時が読み取れません'],
    });
  });

  it('読み取れたら、計測日時と項目数を返す。警告はなし', async () => {
    const { inspect } = setup(() => ({
      record: { observedAt: OBSERVED_AT, fields: { harvestCount: 12 } },
      rejectedCount: 0,
    }));
    expect(await inspect('robot', EQUIPMENT, '{"a":1}')).toEqual({
      ok: true,
      formatLabel: 'robot-json@1.0.0(PROVISIONAL)',
      size: 7,
      itemCount: 1,
      observedAt: OBSERVED_AT,
      problems: [],
      warnings: [],
    });
  });

  it('値がない項目・範囲外の項目は、項目名つきの警告にする（値は載せない）', async () => {
    const { inspect } = setup(() => ({
      record: {
        observedAt: OBSERVED_AT,
        fields: { harvestCount: null, harvestSecondsPerFruit: -1 },
      },
      rejectedCount: 0,
    }));
    const result = await inspect('robot', EQUIPMENT, '{}');
    expect(result.ok).toBe(true);
    expect(result.itemCount).toBe(2);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain('値がないため、取り込みでは「欠損」として扱われます');
    expect(result.warnings[1]).toContain('取り込みでは「不正」として扱われます');
    expect(result.warnings.join('')).not.toContain('-1');
  });

  it('取り込み元がない・取り込みの定義がないときは、設定の誤りとして投げる', async () => {
    const { inspect } = setup(() => ({ record: undefined, rejectedCount: 0 }), []);
    await expect(inspect('robot', EQUIPMENT, '{}')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
    const { inspect: unknownProfile } = setup(
      () => ({ record: undefined, rejectedCount: 0 }),
      [{ sourceId: 'robot', kind: 'ROBOT', profileId: 'unknown' }],
    );
    await expect(unknownProfile('robot', EQUIPMENT, '{}')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
  });
});
