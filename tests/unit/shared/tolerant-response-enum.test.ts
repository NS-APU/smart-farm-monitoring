/**
 * 応答の列挙値の、未知の値への耐性（版ずれ）の単体テスト。
 * 応答専用のスキーマだけが、画面の知らない値を UNKNOWN として読む。保存する記録・要求のスキーマは、閉じた列挙のまま。
 */

import { describe, expect, it } from 'vitest';
import { tolerantEnum } from '../../../src/shared/schemas/common.ts';
import { HarvestInfoSchema } from '../../../src/shared/schemas/harvest.ts';
import {
  FacilityFederationLogListResponseSchema,
  FacilityIngestionLogListResponseSchema,
  FederationItemSchema,
  FederationLogListResponseSchema,
  FederationLogSchema,
  IngestionLogListResponseSchema,
  IngestionLogSchema,
  IngestionRunResponseSchema,
  IngestionSourceStatusSchema,
} from '../../../src/shared/schemas/ingestion.ts';
import { ManualEntryViewpointStatusSchema } from '../../../src/shared/schemas/manual-entry.ts';
import { harvestInfo } from '../../support/frontend.ts';

const AT = '2026-10-09T02:00:00.000Z';

const INGESTION_LOG = {
  logId: 'l-1',
  sourceId: 'robot',
  startedAt: AT,
  finishedAt: AT,
  result: 'SUCCESS',
  filesProcessed: 1,
  recordCount: 2,
  rejectedCount: 0,
  attempts: 1,
};
const FEDERATION_LOG = { logId: 'f-1', occurredAt: AT, result: 'SENT', itemCount: 1 };
const QUEUE = { PENDING: 0, SENT: 0, FAILED: 0, HELD: 0, EXPIRED: 0 };

describe('tolerantEnum', () => {
  const schema = tolerantEnum(['A', 'B']);

  it('既知の値は、そのまま読む。UNKNOWN も受け入れる', () => {
    expect(schema.parse('A')).toBe('A');
    expect(schema.parse('UNKNOWN')).toBe('UNKNOWN');
  });

  it.each([
    ['未知の文字列', 'C'],
    ['数値', 1],
    ['null', null],
    ['未指定', undefined],
  ])('%s は、UNKNOWN として読む', (_name, value) => {
    expect(schema.parse(value)).toBe('UNKNOWN');
  });

  it('nullable と組み合わせると、null は null のまま、未知の値は UNKNOWN', () => {
    const nullable = tolerantEnum(['A']).nullable();
    expect(nullable.parse(null)).toBeNull();
    expect(nullable.parse('Z')).toBe('UNKNOWN');
  });
});

describe('取り込み・連携の応答の結果（未知の値は UNKNOWN）', () => {
  it('取り込みのログ: 結果と、ハウスごとの内訳の結果が未知でも、解析でき、UNKNOWN になる。既知の値は保つ', () => {
    const parsed = IngestionLogListResponseSchema.parse({
      items: [
        {
          ...INGESTION_LOG,
          result: 'NEW',
          facilities: [{ facilityId: 'H1', result: 'NEW', recordCount: 1 }],
        },
        { ...INGESTION_LOG, logId: 'l-2', result: 'PARTIAL' },
      ],
      nextCursor: null,
    });

    expect(parsed.items[0]?.result).toBe('UNKNOWN');
    expect(parsed.items[0]?.facilities?.[0]?.result).toBe('UNKNOWN');
    expect(parsed.items[1]?.result).toBe('PARTIAL');
  });

  it('ハウス別の取り込みの記録: 結果が未知でも、解析でき、UNKNOWN になる', () => {
    const parsed = FacilityIngestionLogListResponseSchema.parse({
      items: [
        {
          logId: 'l',
          facilityId: 'H1',
          sourceId: 'robot',
          occurredAt: AT,
          result: 'NEW',
          recordCount: 1,
        },
      ],
      nextCursor: null,
    });
    expect(parsed.items[0]?.result).toBe('UNKNOWN');
  });

  it('設備ごとの最終の結果: 未知でも解析でき、UNKNOWN になる。null は null', () => {
    const base = {
      sourceId: 'robot',
      kind: 'ROBOT',
      profileId: 'p',
      formatProfile: { versionLabel: 'v1', status: 'CONFIRMED' },
      lastStartedAt: null,
      lastSuccessAt: null,
      isRunning: false,
    };
    const equipment = (lastResult: unknown) => ({
      equipmentId: 'ROBOT-1',
      name: '収穫ロボット1',
      autoIngestEnabled: true,
      lastStartedAt: null,
      lastResult,
      lastSuccessAt: null,
      lastDataAt: null,
    });
    const parsed = IngestionSourceStatusSchema.parse({
      ...base,
      equipment: [equipment('NEW'), equipment(null)],
    });
    expect(parsed.equipment[0]?.lastResult).toBe('UNKNOWN');
    expect(parsed.equipment[1]?.lastResult).toBeNull();
  });

  it('即時取得の結果: 未知でも解析でき、UNKNOWN になる', () => {
    const parsed = IngestionRunResponseSchema.parse({
      sourceId: 'robot',
      result: 'NEW',
      filesProcessed: 0,
      recordCount: 0,
      rejectedCount: 0,
      attempts: 1,
    });
    expect(parsed.result).toBe('UNKNOWN');
  });

  it('連携のログ: 結果が未知でも、解析でき、UNKNOWN になる。連携キューの未知の状態の件数は、集計に含めない', () => {
    const parsed = FederationLogListResponseSchema.parse({
      items: [
        { ...FEDERATION_LOG, result: 'NEW' },
        { ...FEDERATION_LOG, logId: 'f-2' },
      ],
      nextCursor: null,
      queue: { ...QUEUE, NEW_STATUS: 3 },
    });
    expect(parsed.items[0]?.result).toBe('UNKNOWN');
    expect(parsed.items[1]?.result).toBe('SENT');
    expect(parsed.queue).toEqual(QUEUE);
  });

  it('ハウス別の連携の記録: 結果が未知でも、解析でき、UNKNOWN になる', () => {
    const parsed = FacilityFederationLogListResponseSchema.parse({
      items: [{ logId: 'f', facilityId: 'H1', occurredAt: AT, result: 'NEW', itemCount: 1 }],
      nextCursor: null,
    });
    expect(parsed.items[0]?.result).toBe('UNKNOWN');
  });

  it('保存する記録のスキーマは、閉じた列挙のまま（未知の結果・状態を拒否する）', () => {
    expect(IngestionLogSchema.safeParse({ ...INGESTION_LOG, result: 'NEW' }).success).toBe(false);
    expect(FederationLogSchema.safeParse({ ...FEDERATION_LOG, result: 'NEW' }).success).toBe(false);
    expect(
      FederationItemSchema.safeParse({
        federationItemId: 'i',
        targetType: 'NEW',
        targetRef: 'r',
        payload: {},
        status: 'PENDING',
        attempts: 0,
        enqueuedAt: AT,
        updatedAt: AT,
        nextAttemptAt: AT,
      }).success,
    ).toBe(false);
  });
});

describe('収穫の情報の、見込みを出せない理由（未知の値は UNKNOWN）', () => {
  it('未知の理由でも、解析でき、UNKNOWN になる。既知の理由・null は保つ', () => {
    expect(
      HarvestInfoSchema.parse({ ...harvestInfo(), forecastUnavailable: 'NEW_REASON' })
        .forecastUnavailable,
    ).toBe('UNKNOWN');
    expect(
      HarvestInfoSchema.parse({ ...harvestInfo(), forecastUnavailable: 'INSUFFICIENT_DAYS' })
        .forecastUnavailable,
    ).toBe('INSUFFICIENT_DAYS');
    expect(HarvestInfoSchema.parse(harvestInfo()).forecastUnavailable).toBeNull();
  });
});

describe('手動入力の保存後の観点のステータス（未知の値は UNKNOWN）', () => {
  it('ステータス・現在・期間の評価が未知でも、解析でき、UNKNOWN になる。null・既知の値は保つ', () => {
    const base = { viewpointId: 'harvestSpeed', name: '収穫速度' };

    expect(
      ManualEntryViewpointStatusSchema.parse({
        ...base,
        status: 'NEW',
        current: 'NEW',
        period: 'NEW',
      }),
    ).toMatchObject({ status: 'UNKNOWN', current: 'UNKNOWN', period: 'UNKNOWN' });
    expect(
      ManualEntryViewpointStatusSchema.parse({
        ...base,
        status: 'ERROR',
        current: null,
        period: 'NORMAL',
      }),
    ).toMatchObject({ status: 'ERROR', current: null, period: 'NORMAL' });
  });
});
