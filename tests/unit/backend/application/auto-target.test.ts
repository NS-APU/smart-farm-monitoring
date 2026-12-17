/**
 * 自動取り込みの対象の判定（ADR-0016 の D-12。設備ごとの有効・無効は ADR-0031）の単体テスト。
 * ロボット・センサーは、自動取り込みが有効（省略は有効）で、取得先がある（設備ごとのファイルパスを持つ。ファイルサーバーは HTTP。ADR-0023）とき、
 * 自動取り込みの対象。対象でない設備（手動のみの運用）は、「古い」「未取得」の警告を出さない。
 */

import { describe, expect, it } from 'vitest';
import { isAutoIngestionTarget } from '../../../../src/backend/application/ingestion/auto-target.ts';

const ROBOT_WITH_PATH = { equipmentType: 'ROBOT', sourceFilePath: '/robots/1.json' } as const;

describe('自動取り込みの対象', () => {
  it('ファイルパスがあり、自動取り込みの指定がなければ（有効）、対象', () => {
    expect(isAutoIngestionTarget(ROBOT_WITH_PATH)).toBe(true);
  });

  it('自動取り込みを有効にしていて、ファイルパスがあれば、対象', () => {
    expect(isAutoIngestionTarget({ ...ROBOT_WITH_PATH, autoIngestEnabled: true })).toBe(true);
  });

  it('自動取り込みを無効にした設備は、ファイルパスがあっても、対象でない（手動のみ）', () => {
    expect(isAutoIngestionTarget({ ...ROBOT_WITH_PATH, autoIngestEnabled: false })).toBe(false);
  });

  it('同じ種別でも、設備ごとに決まる（一方を無効にしても、他方は対象）', () => {
    const disabled = { ...ROBOT_WITH_PATH, autoIngestEnabled: false };
    const other = { equipmentType: 'ROBOT', sourceFilePath: '/robots/2.json' } as const;
    expect([disabled, other].map((item) => isAutoIngestionTarget(item))).toEqual([false, true]);
  });

  it('設備にファイルパスがなければ、有効でも、対象でない（取得されない）', () => {
    expect(isAutoIngestionTarget({ equipmentType: 'ROBOT' })).toBe(false);
    expect(isAutoIngestionTarget({ equipmentType: 'SENSOR', autoIngestEnabled: true })).toBe(false);
  });

  it('ハウスは、対象でない', () => {
    expect(
      isAutoIngestionTarget({ equipmentType: 'FACILITY', sourceFilePath: '/houses/1.json' }),
    ).toBe(false);
  });
});
