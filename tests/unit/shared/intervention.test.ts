import { describe, expect, it } from 'vitest';
import {
  INTERVENTION_KINDS,
  INTERVENTION_WORK_TYPES,
  INTERVENTION_WORK_TYPES_BY_KIND,
  InterventionInputSchema,
  InterventionSchema,
  interventionElapsedMinutes,
  isWorkTypeOfKind,
  validateIntervention,
  type InterventionInput,
} from '@smart-farm/shared/schemas/intervention';
import {
  MAX_INTERVENTION_WORKER_COUNT,
  MAX_NOTE_LENGTH,
} from '@smart-farm/shared/constants/limits';

const NOW = new Date('2026-10-09T03:00:00.000Z');

function rawInput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    equipmentId: 'ROBOT-01',
    startedAt: '2026-10-09T01:00:00.000Z',
    endedAt: '2026-10-09T02:00:00.000Z',
    kind: 'UNPLANNED',
    workType: 'FAILURE_RECOVERY',
    workerCount: 2,
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}): InterventionInput {
  return InterventionInputSchema.parse(rawInput(overrides));
}

function fieldsOf(value: InterventionInput): string[] {
  return validateIntervention(value, NOW).map((error) => error.name);
}

describe('介入記録のスキーマ', () => {
  it('必須の項目だけで受け付け、待ち時間・関連する通知・メモは任意', () => {
    const parsed = input();

    expect(parsed.waitMinutes).toBeUndefined();
    expect(parsed.notificationId).toBeUndefined();
    expect(parsed.note).toBeUndefined();
  });

  it('作業人数は 1 以上の整数。0・負の値・小数は拒否する', () => {
    expect(InterventionInputSchema.safeParse(rawInput({ workerCount: 1 })).success).toBe(true);
    for (const workerCount of [0, -1, 1.5]) {
      expect(InterventionInputSchema.safeParse(rawInput({ workerCount })).success).toBe(false);
    }
  });

  it('作業人数は、上限（100）まで。上限を超える値は拒否する', () => {
    expect(
      InterventionInputSchema.safeParse(rawInput({ workerCount: MAX_INTERVENTION_WORKER_COUNT }))
        .success,
    ).toBe(true);
    expect(
      InterventionInputSchema.safeParse(
        rawInput({ workerCount: MAX_INTERVENTION_WORKER_COUNT + 1 }),
      ).success,
    ).toBe(false);
    expect(MAX_INTERVENTION_WORKER_COUNT).toBe(100);
  });

  it('待ち時間は 0 以上。0 は、未入力（不明）と区別して受け付け、負の値は拒否する', () => {
    expect(input({ waitMinutes: 0 }).waitMinutes).toBe(0);
    expect(InterventionInputSchema.safeParse(rawInput({ waitMinutes: -1 })).success).toBe(false);
  });

  it('メモは、備考と同じ上限（超えると拒否する）', () => {
    expect(
      InterventionInputSchema.safeParse(rawInput({ note: 'あ'.repeat(MAX_NOTE_LENGTH) })).success,
    ).toBe(true);
    expect(
      InterventionInputSchema.safeParse(rawInput({ note: 'あ'.repeat(MAX_NOTE_LENGTH + 1) }))
        .success,
    ).toBe(false);
  });

  it('種別・作業内容は、定義にある値だけ', () => {
    expect(InterventionInputSchema.safeParse(rawInput({ kind: 'OTHER' })).success).toBe(false);
    expect(InterventionInputSchema.safeParse(rawInput({ workType: 'UNKNOWN' })).success).toBe(
      false,
    );
  });

  it('保存用のスキーマは、記録者・作成と更新の日時・論理削除を持つ', () => {
    const stored = InterventionSchema.parse({
      ...rawInput(),
      interventionId: 'i-1',
      recordedBy: 'user-1',
      createdAt: '2026-10-09T02:30:00.000Z',
      updatedAt: '2026-10-09T02:30:00.000Z',
      isDeleted: false,
    });

    expect(stored.interventionId).toBe('i-1');
    expect(InterventionSchema.safeParse(rawInput()).success).toBe(false);
  });
});

describe('作業内容と種別', () => {
  it('作業内容の全体は、種別ごとの選択肢の和集合で、どちらの種別にも「その他」がある', () => {
    const union = new Set(
      INTERVENTION_KINDS.flatMap((kind) => INTERVENTION_WORK_TYPES_BY_KIND[kind]),
    );

    expect(new Set(INTERVENTION_WORK_TYPES)).toEqual(union);
    for (const kind of INTERVENTION_KINDS) {
      expect(isWorkTypeOfKind(kind, 'OTHER')).toBe(true);
    }
  });

  it('作業内容は、種別に合うものだけ', () => {
    expect(isWorkTypeOfKind('UNPLANNED', 'FAILURE_RECOVERY')).toBe(true);
    expect(isWorkTypeOfKind('UNPLANNED', 'INSPECTION')).toBe(false);
    expect(isWorkTypeOfKind('PLANNED', 'CALIBRATION')).toBe(true);
    expect(isWorkTypeOfKind('PLANNED', 'ADJUSTMENT')).toBe(false);
  });
});

describe('介入記録の項目間の検証', () => {
  it('正しい入力は、誤りなし。経過時間（分）は、終了 − 開始', () => {
    const value = input({ waitMinutes: 10 });

    expect(validateIntervention(value, NOW)).toEqual([]);
    expect(interventionElapsedMinutes(value)).toBe(60);
  });

  it('開始が終了より後、または同じ日時は、終了日時の誤り', () => {
    expect(fieldsOf(input({ startedAt: '2026-10-09T02:00:00.000Z' }))).toEqual(['endedAt']);
    expect(
      fieldsOf(
        input({ startedAt: '2026-10-09T02:30:00.000Z', endedAt: '2026-10-09T02:00:00.000Z' }),
      ),
    ).toEqual(['endedAt']);
  });

  it('未来の日時は不可。時計のずれの許容（5 分）までは受け付ける', () => {
    expect(
      fieldsOf(
        input({ startedAt: '2026-10-09T03:04:00.000Z', endedAt: '2026-10-09T03:05:00.000Z' }),
      ),
    ).toEqual([]);
    expect(
      fieldsOf(
        input({ startedAt: '2026-10-09T02:00:00.000Z', endedAt: '2026-10-09T03:06:00.000Z' }),
      ),
    ).toEqual(['endedAt']);
    expect(
      fieldsOf(
        input({ startedAt: '2026-10-09T03:10:00.000Z', endedAt: '2026-10-09T04:00:00.000Z' }),
      ),
    ).toEqual(['startedAt', 'endedAt']);
  });

  it('待ち時間は、経過時間（分）以下。経過時間と同じは受け付け、超えると待ち時間の誤り', () => {
    expect(fieldsOf(input({ waitMinutes: 60 }))).toEqual([]);
    expect(fieldsOf(input({ waitMinutes: 60.5 }))).toEqual(['waitMinutes']);
    expect(fieldsOf(input({ waitMinutes: 0 }))).toEqual([]);
  });

  it('作業内容が種別に合わないときは、作業内容の誤り', () => {
    expect(fieldsOf(input({ kind: 'PLANNED', workType: 'FAILURE_RECOVERY' }))).toEqual([
      'workType',
    ]);
  });
});
