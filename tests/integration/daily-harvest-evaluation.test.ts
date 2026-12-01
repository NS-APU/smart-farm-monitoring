/**
 * 日ごとの収穫数の書き込み（ロボットの評価の最後。ADR-0028 の D-4。Issue #607）の結合テスト。
 * 評価のジョブ・取り込みのあと・手動入力の保存の直後・デモの投入は、すべて、ロボットの評価（`evaluateAndSave`）を通る。
 * 通常の評価は、読んでいる 90 日分の観測値から 38 日分を作る。「現在」だけの評価（手動入力の保存の直後。AWS）は、
 * 読んだ 7 日分から、今日を含む 7 日分だけを更新し、保存済みの項目がなければ書かない。書き込みの失敗は、評価を失敗にしない。
 */

import { describe, expect, it, vi } from 'vitest';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';
import type { LogFields, Logger } from '../../src/backend/application/ports/logger-port.ts';
import {
  FACILITY_ID,
  observation,
  ROBOT_ID,
  SENSOR_ID,
  type ObservationOverrides,
} from '../support/builders.ts';
import {
  TEST_NOW,
  withEquipment,
  type TestContext,
  type TestContextOptions,
} from '../support/test-context.ts';

// TEST_NOW は、日本時間 2026-10-09 12:00（今日 = 2026-10-09。窓は 2026-09-02〜2026-10-09。直近 7 日は 2026-10-03〜）
const ACTOR = toUserId('test-actor');

const harvest = (
  value: number,
  observedAt: string,
  source: ObservationOverrides['source'] = 'AUTO_IMPORT',
) => observation({ equipmentId: ROBOT_ID, itemKey: 'harvestCount', value, observedAt, source });

async function setup(
  rows: readonly ReturnType<typeof harvest>[] = [],
  options: TestContextOptions = {},
): Promise<TestContext> {
  const context = await withEquipment(options);
  await context.container.repositories.observations.saveMany([...rows]);
  return context;
}

const stored = (context: TestContext, equipmentId = ROBOT_ID) =>
  context.container.repositories.evaluations.getDailyHarvest(equipmentId);

function collectingLogger(): { logger: Logger; errors: { message: string; fields: LogFields }[] } {
  const errors: { message: string; fields: LogFields }[] = [];
  const logger: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: (message, fields = {}) => {
      errors.push({ message, fields });
    },
    child: () => logger,
  };
  return { logger, errors };
}

describe('通常の評価（evaluateAll・evaluateAffected）: 38 日分を書く', () => {
  it('評価のジョブ（evaluateAll）が、既存の観測値から、日ごと・手動優先の値を作って保存する（初回の作り直し）', async () => {
    const context = await setup([
      harvest(40, '2026-08-30T01:00:00Z'), // 窓（2026-09-02〜）より前。基準にだけ使う
      harvest(70, '2026-09-01T01:00:00Z'),
      harvest(100, '2026-10-05T01:00:00Z'),
      harvest(130, '2026-10-07T01:00:00Z'),
      harvest(12, '2026-10-07T02:00:00Z', 'MANUAL'),
      harvest(150, '2026-10-09T01:00:00Z'),
    ]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect(await stored(context)).toEqual({
      equipmentId: ROBOT_ID,
      days: [
        { date: '2026-10-05', count: 30, source: 'AUTO_IMPORT' },
        { date: '2026-10-07', count: 12, source: 'MANUAL' },
        { date: '2026-10-09', count: 20, source: 'AUTO_IMPORT' },
      ],
      updatedAt: TEST_NOW.toISOString(),
    });
  });

  it('観測値が 1 件もなくても、項目を書く（日の配列は空。「記録なし」と「項目なし」は、読む側が、同じに扱う）', async () => {
    const context = await setup();

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await stored(context))?.days).toEqual([]);
  });

  it('ハウス・センサーは、書かない（ロボットだけ）', async () => {
    const context = await setup([harvest(10, '2026-10-09T01:00:00Z')]);

    await context.container.evaluationService.evaluateAll('DEV');

    expect(await stored(context, FACILITY_ID)).toBeUndefined();
    expect(await stored(context, SENSOR_ID)).toBeUndefined();
    expect(
      (
        await context.container.repositories.evaluations.listDailyHarvest([
          FACILITY_ID,
          ROBOT_ID,
          SENSOR_ID,
        ])
      ).map((record) => record.equipmentId),
    ).toEqual([ROBOT_ID]);
  });

  it('取り込みのあとの評価（evaluateAffected）も書く。新しいデータで、値と更新日時が新しくなる', async () => {
    const context = await setup([harvest(100, '2026-10-09T00:00:00Z')]);
    await context.container.evaluationService.evaluateAffected('INGESTION', [ROBOT_ID]);
    expect((await stored(context))?.days).toEqual([
      { date: '2026-10-09', count: 100, source: 'AUTO_IMPORT' },
    ]);

    context.clock.advance(MS_PER_MINUTE);
    await context.container.repositories.observations.saveMany([
      harvest(130, '2026-10-09T03:00:30Z'),
    ]);
    await context.container.evaluationService.evaluateAffected('INGESTION', [ROBOT_ID]);

    expect(await stored(context)).toEqual({
      equipmentId: ROBOT_ID,
      days: [{ date: '2026-10-09', count: 130, source: 'AUTO_IMPORT' }],
      updatedAt: new Date(TEST_NOW.getTime() + MS_PER_MINUTE).toISOString(),
    });
  });

  it('窓（今日を含む 38 日）より古い日は、保存しない（通常の評価は、窓の全体を作り直す。保存済みの古い日も、残らない）', async () => {
    const context = await setup([harvest(5, '2026-09-01T05:00:00Z')]);
    await context.container.repositories.evaluations.saveDailyHarvest({
      equipmentId: ROBOT_ID,
      days: [{ date: '2026-09-01', count: 5, source: 'AUTO_IMPORT' }],
      updatedAt: '2026-09-01T10:00:00.000Z',
    });

    await context.container.evaluationService.evaluateAll('DEV');

    expect((await stored(context))?.days).toEqual([]);
  });
});

describe('「現在」だけの評価（evaluateCurrent）: 直近 7 日分だけを更新する', () => {
  it('保存済みの項目がなければ、書かない（7 日分だけの項目は、今月を少なく見せるため。最初の通常の評価が、38 日分を作る）', async () => {
    const context = await setup([harvest(10, '2026-10-09T01:00:00Z')]);

    await context.container.evaluationService.evaluateCurrent('MANUAL_ENTRY', [ROBOT_ID]);

    expect(await stored(context)).toBeUndefined();
  });

  it('保存済みの項目があれば、直近 7 日（今日を含む）だけを再計算して合成する。7 日より前の日は、保存済みのまま', async () => {
    const context = await setup([
      harvest(100, '2026-10-01T01:00:00Z'),
      harvest(130, '2026-10-07T01:00:00Z'),
      harvest(150, '2026-10-09T01:00:00Z'),
    ]);
    await context.container.evaluationService.evaluateAll('DEV');
    expect((await stored(context))?.days).toEqual([
      { date: '2026-10-01', count: 100, source: 'AUTO_IMPORT' },
      { date: '2026-10-07', count: 30, source: 'AUTO_IMPORT' },
      { date: '2026-10-09', count: 20, source: 'AUTO_IMPORT' },
    ]);
    context.clock.advance(5 * MS_PER_MINUTE);
    await context.container.repositories.observations.saveMany([
      harvest(101, '2026-10-01T02:00:00Z'), // 7 日より前（再計算しない）。7 日の窓の基準にはなる
      harvest(140, '2026-10-08T01:00:00Z'),
      harvest(7, '2026-10-09T02:00:00Z', 'MANUAL'),
    ]);

    await context.container.evaluationService.evaluateCurrent('MANUAL_ENTRY', [ROBOT_ID]);

    expect(await stored(context)).toEqual({
      equipmentId: ROBOT_ID,
      days: [
        // 2026-10-01 は、保存済みのまま（再計算すると、101 になる）
        { date: '2026-10-01', count: 100, source: 'AUTO_IMPORT' },
        // 基準は、7 日の窓の前の最新の値（101）
        { date: '2026-10-07', count: 29, source: 'AUTO_IMPORT' },
        { date: '2026-10-08', count: 10, source: 'AUTO_IMPORT' },
        // 今日は、手動があるため、手動だけ
        { date: '2026-10-09', count: 7, source: 'MANUAL' },
      ],
      updatedAt: new Date(TEST_NOW.getTime() + 5 * MS_PER_MINUTE).toISOString(),
    });
  });

  it('7 日の中で、記録がなくなった日（論理削除）は、消える', async () => {
    const context = await setup([
      harvest(100, '2026-10-08T01:00:00Z'),
      harvest(120, '2026-10-09T01:00:00Z'),
    ]);
    await context.container.evaluationService.evaluateAll('DEV');
    expect((await stored(context))?.days).toHaveLength(2);
    context.clock.advance(MS_PER_MINUTE);
    await context.container.repositories.observations.saveMany([
      { ...harvest(120, '2026-10-09T01:00:00Z'), isDeleted: true },
    ]);

    await context.container.evaluationService.evaluateCurrent('MANUAL_ENTRY', [ROBOT_ID]);

    expect((await stored(context))?.days).toEqual([
      { date: '2026-10-08', count: 100, source: 'AUTO_IMPORT' },
    ]);
  });
});

describe('手動入力の保存の直後', () => {
  const manualInput = (count: number) => ({
    equipmentId: ROBOT_ID,
    category: 'HARVEST' as const,
    observedAt: new Date(TEST_NOW.getTime() - 3_600_000).toISOString(),
    items: { harvestCount: count },
  });

  it('同期の評価（EVALUATION_ON_WRITE=sync。既定）: 保存の応答の前に、今日の値が、手動の値になる', async () => {
    const context = await setup([harvest(100, '2026-10-09T01:00:00Z')]);
    await context.container.evaluationService.evaluateAll('DEV');

    await context.container.manualEntryService.create(manualInput(9), ACTOR);

    expect((await stored(context))?.days).toEqual([
      { date: '2026-10-09', count: 9, source: 'MANUAL' },
    ]);
  });

  it('後回しの評価（EVALUATION_ON_WRITE=deferred。AWS）: 保存済みの項目があれば、7 日分を更新する。なければ、書かない', async () => {
    const context = await setup([harvest(100, '2026-10-09T01:00:00Z')], {
      env: { EVALUATION_ON_WRITE: 'deferred' },
    });

    await context.container.manualEntryService.create(manualInput(9), ACTOR);
    expect(await stored(context)).toBeUndefined();

    await context.container.evaluationService.evaluateAll('SCHEDULED');
    // 手動入力の値は、すでに保存済みで、通常の評価で、今日の値は、手動の値になる
    expect((await stored(context))?.days).toEqual([
      { date: '2026-10-09', count: 9, source: 'MANUAL' },
    ]);
    context.clock.advance(MS_PER_MINUTE);
    await context.container.manualEntryService.create(
      { ...manualInput(15), observedAt: new Date(TEST_NOW.getTime() - 1_800_000).toISOString() },
      ACTOR,
    );

    expect((await stored(context))?.days).toEqual([
      { date: '2026-10-09', count: 15, source: 'MANUAL' },
    ]);
  });
});

describe('書き込みの失敗は、評価を失敗にしない', () => {
  it('保存の失敗: 評価は成功し、評価結果は保存され、失敗はログに残る（設備 ID と、エラーの種類）', async () => {
    const { logger, errors } = collectingLogger();
    const context = await setup([harvest(10, '2026-10-09T01:00:00Z')], { logger });
    vi.spyOn(context.container.repositories.evaluations, 'saveDailyHarvest').mockRejectedValue(
      new Error('書き込みの失敗'),
    );

    const summary = await context.container.evaluationService.evaluateAll('DEV');

    expect(summary.equipmentEvaluated).toBe(3);
    expect(
      (await context.container.repositories.evaluations.listLatest(ROBOT_ID)).length,
    ).toBeGreaterThan(0);
    const logged = errors.filter((entry) => entry.message.includes('日ごとの収穫数'));
    expect(logged).toHaveLength(1);
    expect(logged[0]?.fields).toMatchObject({ equipmentId: ROBOT_ID });
    // 設備の評価の失敗としては、記録しない（評価は成功している）
    expect(errors.some((entry) => entry.message === '設備の評価に失敗しました')).toBe(false);
  });

  it('保存済みの項目の読み取りの失敗（「現在」だけの評価）: 評価は成功し、短期の結果は保存され、失敗はログに残る', async () => {
    const { logger, errors } = collectingLogger();
    const context = await setup([harvest(10, '2026-10-09T01:00:00Z')], { logger });
    vi.spyOn(context.container.repositories.evaluations, 'getDailyHarvest').mockRejectedValue(
      new Error('読み取りの失敗'),
    );

    await expect(
      context.container.evaluationService.evaluateCurrent('MANUAL_ENTRY', [ROBOT_ID]),
    ).resolves.toMatchObject({ equipmentEvaluated: 2 });

    expect(
      (await context.container.repositories.evaluations.listLatest(ROBOT_ID)).length,
    ).toBeGreaterThan(0);
    expect(errors.filter((entry) => entry.message.includes('日ごとの収穫数'))).toHaveLength(1);
  });

  it('保存の失敗があっても、次の評価で、保存できる（失敗の影響が残らない）', async () => {
    const context = await setup([harvest(10, '2026-10-09T01:00:00Z')]);
    const spy = vi
      .spyOn(context.container.repositories.evaluations, 'saveDailyHarvest')
      .mockRejectedValueOnce(new Error('書き込みの失敗'));

    await context.container.evaluationService.evaluateAll('DEV');
    expect(await stored(context)).toBeUndefined();
    context.clock.advance(MS_PER_MINUTE);
    await context.container.evaluationService.evaluateAll('DEV');

    expect(spy).toHaveBeenCalledTimes(2);
    expect((await stored(context))?.days).toHaveLength(1);
  });
});
