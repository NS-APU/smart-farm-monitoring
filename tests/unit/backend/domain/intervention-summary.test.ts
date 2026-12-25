import { describe, expect, it } from 'vitest';
import { NotificationIdSchema, toEquipmentId, toUserId } from '@smart-farm/shared/schemas/common';
import type { Intervention } from '@smart-farm/shared/schemas/intervention';
import {
  computeInterventionMetrics,
  summarizeInterventions,
} from '../../../../src/backend/domain/intervention-summary.ts';

const N1 = NotificationIdSchema.parse('n-1');
const N2 = NotificationIdSchema.parse('n-2');

function intervention(id: string, overrides: Partial<Intervention> = {}): Intervention {
  return {
    interventionId: id,
    equipmentId: toEquipmentId('ROBOT-1'),
    startedAt: '2026-10-09T01:00:00.000Z',
    endedAt: '2026-10-09T02:00:00.000Z',
    kind: 'UNPLANNED',
    workType: 'FAILURE_RECOVERY',
    workerCount: 1,
    recordedBy: toUserId('user-1'),
    createdAt: '2026-10-09T02:00:00.000Z',
    updatedAt: '2026-10-09T02:00:00.000Z',
    isDeleted: false,
    ...overrides,
  };
}

const NO_NOTIFICATIONS = new Map<typeof N1, string>();

describe('介入記録の指標（computeInterventionMetrics）', () => {
  it('記録がないときは、件数 0・合計 0・平均 null（0 にしない）', () => {
    const metrics = computeInterventionMetrics([], NO_NOTIFICATIONS);

    expect(metrics).toEqual({
      count: 0,
      elapsedMinutes: { total: 0, average: null },
      workerHours: 0,
      workMinutes: { total: 0, average: null, targetCount: 0 },
      detectionToStart: { total: 0, average: null, targetCount: 0, excludedCount: 0 },
    });
  });

  it('人時は、作業人数 × 経過時間（時間）', () => {
    const metrics = computeInterventionMetrics(
      [intervention('a', { workerCount: 3 }), intervention('b', { workerCount: 1 })],
      NO_NOTIFICATIONS,
    );

    expect(metrics.workerHours).toBe(4);
    expect(metrics.elapsedMinutes).toEqual({ total: 120, average: 60 });
  });

  it('作業時間の平均は、待ち時間のある記録だけで割る（待ち時間 0 は対象、未入力は対象外）', () => {
    const metrics = computeInterventionMetrics(
      [
        intervention('a', { waitMinutes: 0 }),
        intervention('b', { waitMinutes: 30 }),
        intervention('c'),
      ],
      NO_NOTIFICATIONS,
    );

    expect(metrics.workMinutes).toEqual({ total: 90, average: 45, targetCount: 2 });
    // 経過時間の平均は、すべての記録で割る
    expect(metrics.elapsedMinutes.average).toBe(60);
  });

  it('検知から着手までの時間: 開始と通知の作成が同時刻（0 分）は対象。負の値は除いて件数を示す。通知なしは対象外', () => {
    const created = new Map([
      [N1, '2026-10-09T01:00:00.000Z'],
      [N2, '2026-10-09T01:10:00.000Z'],
    ]);

    const metrics = computeInterventionMetrics(
      [
        intervention('a', { notificationId: N1 }),
        intervention('b', { notificationId: N2 }),
        intervention('c'),
      ],
      created,
    );

    expect(metrics.detectionToStart).toEqual({
      total: 0,
      average: 0,
      targetCount: 1,
      excludedCount: 1,
    });
  });

  it('通知の作成日時を読めない記録（通知が削除済みなど）は、除いた件数に数える', () => {
    const metrics = computeInterventionMetrics(
      [intervention('a', { notificationId: N1 })],
      NO_NOTIFICATIONS,
    );

    expect(metrics.detectionToStart).toEqual({
      total: 0,
      average: null,
      targetCount: 0,
      excludedCount: 1,
    });
  });
});

describe('介入記録の集計（summarizeInterventions）', () => {
  const bucketStarts = [
    new Date('2026-10-09T00:00:00.000Z'),
    new Date('2026-10-09T01:00:00.000Z'),
    new Date('2026-10-09T02:00:00.000Z'),
  ];
  const period = { days: 1, bucket: 'HOUR', from: bucketStarts[0]?.toISOString() ?? '' } as const;

  it('内訳は、定義の順（種別・作業内容）で、記録のあるものだけ。設備別は、回数の多い順（同数は ID の昇順）', () => {
    const summary = summarizeInterventions({
      interventions: [
        intervention('a', {
          kind: 'PLANNED',
          workType: 'CLEANING',
          equipmentId: toEquipmentId('B'),
        }),
        intervention('b', { equipmentId: toEquipmentId('C') }),
        intervention('c', { workType: 'ADJUSTMENT', equipmentId: toEquipmentId('C') }),
        intervention('d', {
          kind: 'PLANNED',
          workType: 'INSPECTION',
          equipmentId: toEquipmentId('A'),
        }),
      ],
      notificationCreatedAt: NO_NOTIFICATIONS,
      period,
      bucketStarts,
    });

    expect(summary.byKind.map((row) => [row.kind, row.count])).toEqual([
      ['UNPLANNED', 2],
      ['PLANNED', 2],
    ]);
    expect(summary.byWorkType.map((row) => row.workType)).toEqual([
      'FAILURE_RECOVERY',
      'ADJUSTMENT',
      'INSPECTION',
      'CLEANING',
    ]);
    expect(summary.byEquipment.map((row) => [row.equipmentId, row.count])).toEqual([
      ['C', 2],
      ['A', 1],
      ['B', 1],
    ]);
  });

  it('推移: 開始日時が属する区間に数える（区間の開始時刻は、その区間）。期間の最後の区間は、期間の終わりまで', () => {
    const summary = summarizeInterventions({
      interventions: [
        intervention('a', {
          startedAt: '2026-10-09T00:59:59.999Z',
          endedAt: '2026-10-09T01:30:00.000Z',
        }),
        intervention('b', { startedAt: '2026-10-09T01:00:00.000Z' }),
        intervention('c', {
          startedAt: '2026-10-09T02:03:00.000Z',
          endedAt: '2026-10-09T02:30:00.000Z',
        }),
      ],
      notificationCreatedAt: NO_NOTIFICATIONS,
      period,
      bucketStarts,
    });

    expect(summary.trend.map((point) => [point.startsAt, point.count])).toEqual([
      ['2026-10-09T00:00:00.000Z', 1],
      ['2026-10-09T01:00:00.000Z', 1],
      ['2026-10-09T02:00:00.000Z', 1],
    ]);
  });

  it('集計の応答に、記録者・判定を含めない', () => {
    const summary = summarizeInterventions({
      interventions: [intervention('a')],
      notificationCreatedAt: NO_NOTIFICATIONS,
      period,
      bucketStarts,
    });

    expect(JSON.stringify(summary)).not.toContain('user-1');
  });
});
