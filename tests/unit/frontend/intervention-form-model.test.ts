import { describe, expect, it } from 'vitest';
import {
  buildInterventionInput,
  elapsedMinutesOf,
  workTypesOfKind,
  type InterventionFormValues,
} from '../../../src/frontend/components/intervention-form-model.ts';

/** 検証の基準の時刻（2026-10-09 12:00 JST）。 */
const NOW = new Date('2026-10-09T03:00:00.000Z');

const VALID: InterventionFormValues = {
  equipmentId: 'ROBOT-01',
  startedAt: '2026-10-09T10:00',
  endedAt: '2026-10-09T11:30',
  kind: 'UNPLANNED',
  workType: 'FAILURE_RECOVERY',
  workerCount: '1',
  waitMinutes: '',
  note: '',
  notificationId: undefined,
};

function build(overrides: Partial<InterventionFormValues> = {}) {
  return buildInterventionInput({ ...VALID, ...overrides }, NOW);
}

describe('介入記録のフォームの検証と変換', () => {
  it('入力が正しければ、日本時間の日時を UTC にして、本文にする。空欄の待ち時間・メモは、含めない', () => {
    const result = build();

    expect(result.errors).toEqual({});
    expect(result.input).toEqual({
      equipmentId: 'ROBOT-01',
      startedAt: '2026-10-09T01:00:00.000Z',
      endedAt: '2026-10-09T02:30:00.000Z',
      kind: 'UNPLANNED',
      workType: 'FAILURE_RECOVERY',
      workerCount: 1,
    });
  });

  it('待ち時間 0 は、本文に含める（未入力の「不明」と区別する）。関連する通知・メモも含める', () => {
    const result = build({ waitMinutes: '0', notificationId: 'n-1', note: 'ケーブルを交換した' });

    expect(result.input).toMatchObject({
      waitMinutes: 0,
      notificationId: 'n-1',
      note: 'ケーブルを交換した',
    });
  });

  it('全角の数字も、数値として読む', () => {
    const result = build({ workerCount: '２', waitMinutes: '１５' });

    expect(result.input).toMatchObject({ workerCount: 2, waitMinutes: 15 });
  });

  it('必須の欄が空なら、項目ごとに、未入力のエラーにする（開始日時は、空のままでは通らない）', () => {
    const result = build({
      equipmentId: '',
      startedAt: '',
      endedAt: '',
      kind: '',
      workType: '',
      workerCount: ' ',
    });

    expect(result.input).toBeUndefined();
    expect(Object.keys(result.errors).sort()).toEqual([
      'endedAt',
      'equipmentId',
      'kind',
      'startedAt',
      'workType',
      'workerCount',
    ]);
    expect(result.errors.startedAt).toBe('開始日時を入力してください。');
  });

  it('日時の形式が不正なら、エラーにする', () => {
    const result = build({ startedAt: '2026-10-09 10:00' });

    expect(result.errors).toEqual({ startedAt: '日時を正しい形式で入力してください。' });
  });

  it.each([
    ['0', '作業人数は 1 以上で指定してください。'],
    ['101', '作業人数は 100 以下で指定してください。'],
    ['1.5', '作業人数は整数で指定してください。'],
    ['abc', '作業人数は数値で指定してください。'],
  ])('作業人数「%s」は、エラーにする', (workerCount, message) => {
    expect(build({ workerCount }).errors).toEqual({ workerCount: message });
  });

  it('作業人数 100 は、境界で、保存できる', () => {
    expect(build({ workerCount: '100' }).input).toMatchObject({ workerCount: 100 });
  });

  it('待ち時間は、0 以上の数値。経過時間以下（経過時間と同じは、境界で保存できる）', () => {
    expect(build({ waitMinutes: '-1' }).errors).toEqual({
      waitMinutes: '待ち時間は 0 以上で指定してください。',
    });
    expect(build({ waitMinutes: 'abc' }).errors).toEqual({
      waitMinutes: '待ち時間は数値で指定してください。',
    });
    expect(build({ waitMinutes: '91' }).errors).toEqual({
      waitMinutes: '待ち時間は、経過時間（終了 − 開始）以下で指定してください。',
    });
    expect(build({ waitMinutes: '90' }).input).toMatchObject({ waitMinutes: 90 });
  });

  it('終了が開始より後でなければ、終了のエラー（開始と同じ日時も不可）', () => {
    const message = '終了日時は、開始日時より後にしてください。';

    expect(build({ endedAt: '2026-10-09T10:00' }).errors).toEqual({ endedAt: message });
    expect(build({ endedAt: '2026-10-09T09:00' }).errors).toEqual({ endedAt: message });
  });

  it('未来の日時は、開始・終了とも不可（時計のずれの許容は 5 分）', () => {
    const result = build({ startedAt: '2026-10-09T12:30', endedAt: '2026-10-09T13:00' });

    expect(result.errors).toEqual({
      startedAt: '開始日時に未来の日時は指定できません。',
      endedAt: '終了日時に未来の日時は指定できません。',
    });
    expect(build({ endedAt: '2026-10-09T12:05' }).input).toBeDefined();
    expect(build({ endedAt: '2026-10-09T12:06' }).errors.endedAt).toBe(
      '終了日時に未来の日時は指定できません。',
    );
  });

  it('作業人数などの誤りと、日時の前後・作業内容と種別の誤りを、同時に示す（直すたびに、別の誤りが出ない）', () => {
    const result = build({
      endedAt: '2026-10-09T09:00',
      workerCount: '101',
      waitMinutes: '-5',
      kind: 'PLANNED',
      workType: 'FAILURE_RECOVERY',
    });

    expect(result.input).toBeUndefined();
    expect(Object.keys(result.errors).sort()).toEqual([
      'endedAt',
      'waitMinutes',
      'workType',
      'workerCount',
    ]);
  });

  it('作業内容は、種別に合うものだけ', () => {
    const result = build({ kind: 'PLANNED', workType: 'FAILURE_RECOVERY' });

    expect(result.errors).toEqual({
      workType: 'この作業内容は、選んだ種別では指定できません。',
    });
  });

  it('メモが上限（2000 文字）を超えると、エラーにする', () => {
    expect(build({ note: 'あ'.repeat(2000) }).input).toBeDefined();
    expect(Object.keys(build({ note: 'あ'.repeat(2001) }).errors)).toEqual(['note']);
  });
});

describe('種別ごとの作業内容と経過時間', () => {
  it('作業内容は、種別ごとの固定の選択（どちらも「その他」を含む）。種別が未選択なら、空', () => {
    expect(workTypesOfKind('UNPLANNED')).toEqual([
      'FAILURE_RECOVERY',
      'ADJUSTMENT',
      'RESET_CHECK',
      'OTHER',
    ]);
    expect(workTypesOfKind('PLANNED')).toEqual([
      'INSPECTION',
      'CLEANING',
      'PART_REPLACEMENT',
      'SETTING_UPDATE',
      'CALIBRATION',
      'OTHER',
    ]);
    expect(workTypesOfKind('')).toEqual([]);
  });

  it('経過時間は、終了 − 開始（分）。読めない・終了が開始より後でないときは、なし', () => {
    expect(elapsedMinutesOf('2026-10-09T10:00', '2026-10-09T11:30')).toBe(90);
    expect(elapsedMinutesOf('', '2026-10-09T11:30')).toBeUndefined();
    expect(elapsedMinutesOf('2026-10-09T11:30', '2026-10-09T10:00')).toBeUndefined();
    expect(elapsedMinutesOf('2026-10-09T10:00', '2026-10-09T10:00')).toBeUndefined();
  });
});
