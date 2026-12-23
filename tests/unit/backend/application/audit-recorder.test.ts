/**
 * 変更履歴の記録の補助（createAuditRecorder）の単体テスト。
 * 3 つの操作が、正しい操作・対象・変更者・変更前後で記録する。作成は変更前を、削除は変更後を、持たない。
 */

import { describe, expect, it, vi } from 'vitest';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { createAuditRecorder } from '../../../../src/backend/application/audit/audit-recorder.ts';

const ACTOR = toUserId('admin-1');

function setup() {
  const record = vi.fn(() => Promise.resolve());
  return { record, recorder: createAuditRecorder({ record }, 'equipment') };
}

describe('createAuditRecorder', () => {
  it('作成を、変更後だけで記録する（変更前のキーを持たない）', async () => {
    const { record, recorder } = setup();

    await recorder.created('E-1', ACTOR, { name: '新規' });

    expect(record).toHaveBeenCalledTimes(1);
    const input = record.mock.calls[0] as unknown[];
    expect(input[0]).toEqual({
      operation: 'CREATE',
      targetType: 'equipment',
      targetId: 'E-1',
      actor: ACTOR,
      after: { name: '新規' },
    });
    expect(Object.keys(input[0] as object)).not.toContain('before');
  });

  it('修正を、変更前と変更後で記録する', async () => {
    const { record, recorder } = setup();

    await recorder.updated('E-1', ACTOR, { name: '旧' }, { name: '新' });

    expect(record).toHaveBeenCalledWith({
      operation: 'UPDATE',
      targetType: 'equipment',
      targetId: 'E-1',
      actor: ACTOR,
      before: { name: '旧' },
      after: { name: '新' },
    });
  });

  it('削除を、変更前だけで記録する（変更後のキーを持たない）', async () => {
    const { record, recorder } = setup();

    await recorder.deleted('E-1', ACTOR, { name: '旧' });

    expect(record).toHaveBeenCalledTimes(1);
    const input = record.mock.calls[0] as unknown[];
    expect(input[0]).toEqual({
      operation: 'DELETE',
      targetType: 'equipment',
      targetId: 'E-1',
      actor: ACTOR,
      before: { name: '旧' },
    });
    expect(Object.keys(input[0] as object)).not.toContain('after');
  });

  it('対象の種類は、作成時に指定したものを使う', async () => {
    const record = vi.fn(() => Promise.resolve());

    await createAuditRecorder({ record }, 'criteria').created('V-1', ACTOR, {});

    expect(record).toHaveBeenCalledWith(expect.objectContaining({ targetType: 'criteria' }));
  });
});
