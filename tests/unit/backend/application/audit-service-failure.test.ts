/**
 * 変更履歴の記録（AuditService.record）が失敗したときの扱い。
 * 失敗は、ログに残し、呼び出し元（操作そのもの）には伝えない。ログには、変更前後の値を含めない。
 */

import { describe, expect, it, vi } from 'vitest';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { createAuditRecorder } from '../../../../src/backend/application/audit/audit-recorder.ts';
import { createAuditService } from '../../../../src/backend/application/audit/audit-service.ts';
import type { Logger } from '../../../../src/backend/application/ports/logger-port.ts';
import { createControllableClock } from '../../../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../../../src/backend/infrastructure/local/local-repositories.ts';

const ACTOR = toUserId('admin-1');
const SECRET_VALUE = 'dummy-secret-value';

function setup(failure: unknown = new Error('書き込みの失敗（テスト）')) {
  const { repositories } = createLocalRepositories();
  const error = vi.fn();
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error,
    child: () => logger,
  };
  // Error でない値（文字列）の失敗も再現するため、型だけ Error に合わせる
  const add = vi.fn(() => Promise.reject(failure as Error));
  const audit = createAuditService({
    auditLogs: { ...repositories.auditLogs, add },
    users: repositories.users,
    clock: createControllableClock(new Date('2026-12-01T00:00:00.000Z')),
    ids: createSequentialIdGenerator('audit'),
    logger,
  });
  return { audit, add, error };
}

describe('変更履歴の記録の失敗', () => {
  it('記録に失敗しても、例外を投げず、ログ（error）に 1 回だけ残す', async () => {
    const { audit, add, error } = setup();

    await expect(
      audit.record({ operation: 'UPDATE', targetType: 'equipment', targetId: 'E-1', actor: ACTOR }),
    ).resolves.toBeUndefined();

    expect(add).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[1]).toMatchObject({
      operation: 'UPDATE',
      targetType: 'equipment',
      targetId: 'E-1',
      errorMessage: '書き込みの失敗（テスト）',
    });
  });

  it('ログに、変更前後の値を含めない', async () => {
    const { audit, error } = setup();

    await audit.record({
      operation: 'UPDATE',
      targetType: 'equipment',
      targetId: 'E-1',
      actor: ACTOR,
      before: { name: SECRET_VALUE },
      after: { name: SECRET_VALUE },
    });

    expect(JSON.stringify(error.mock.calls)).not.toContain(SECRET_VALUE);
  });

  it('Error でない失敗でも、例外を投げない', async () => {
    const { audit, error } = setup('文字列の失敗');

    await expect(
      audit.record({ operation: 'DELETE', targetType: 'status-code', targetId: 'C', actor: ACTOR }),
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('記録の補助（作成・修正・削除）の経由でも、例外を投げない', async () => {
    const { audit, error } = setup();
    const recorder = createAuditRecorder(audit, 'equipment');

    await expect(recorder.created('E-1', ACTOR, { name: SECRET_VALUE })).resolves.toBeUndefined();
    await expect(recorder.updated('E-1', ACTOR, {}, {})).resolves.toBeUndefined();
    await expect(recorder.deleted('E-1', ACTOR, {})).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(error.mock.calls)).not.toContain(SECRET_VALUE);
  });
});
