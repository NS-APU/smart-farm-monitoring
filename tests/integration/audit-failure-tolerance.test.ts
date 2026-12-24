/**
 * 変更履歴の記録が失敗したときの扱いの結合テスト。
 * 記録の失敗は、ログ（error）に残し、操作の結果（成功）・保存したデータ・評価の実行には影響させない。
 */

import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import { ManualEntrySaveResponseSchema } from '@smart-farm/shared/schemas/manual-entry';
import type { Logger } from '../../src/backend/application/ports/logger-port.ts';
import { OBSERVED_AT, createEntry, entryBody } from '../support/manual-entry-fixtures.ts';
import { send } from '../support/send.ts';
import {
  createTestContext,
  withEquipment,
  type TestContext,
  type TestContextOptions,
} from '../support/test-context.ts';

function capturingLogger(): { readonly logger: Logger; readonly error: ReturnType<typeof vi.fn> } {
  const error = vi.fn();
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error,
    child: () => logger,
  };
  return { logger, error };
}

/** 変更履歴の書き込みを、すべて失敗させる。 */
function failAuditWrites(context: TestContext): void {
  context.container.repositories.auditLogs.add = () =>
    Promise.reject(new Error('書き込みの失敗（テスト）'));
}

async function withFailingAudit(options: TestContextOptions = {}) {
  const log = capturingLogger();
  const context = await withEquipment({ ...options, logger: log.logger });
  return { context, ...log };
}

describe('変更履歴の記録の失敗（手動入力）', () => {
  it('登録: 記録に失敗しても 201 を返し、入力を保存し、評価も実行する', async () => {
    const { context, error } = await withFailingAudit();
    failAuditWrites(context);
    const evaluate = vi.spyOn(context.container.evaluationService, 'evaluateAffected');

    const response = await send(context, 'POST', '/manual-entries', entryBody());

    expect(response.status).toBe(201);
    const saved = ManualEntrySaveResponseSchema.parse(await response.json());
    const { items } = await context.container.repositories.manualEntries.list(
      {},
      { limit: 10, cursor: undefined },
    );
    expect(items.map((item) => item.entryId)).toEqual([saved.entry.entryId]);
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[1]).toMatchObject({
      operation: 'CREATE',
      targetType: 'manual-entry',
      targetId: saved.entry.entryId,
    });
  });

  it('修正: 記録に失敗しても 200 を返し、修正を保存し、評価も実行する', async () => {
    const { context, error } = await withFailingAudit();
    const { entry } = await createEntry(context, entryBody({ observedAt: OBSERVED_AT }));
    failAuditWrites(context);
    const evaluate = vi.spyOn(context.container.evaluationService, 'evaluateAffected');

    const response = await send(
      context,
      'PUT',
      `/manual-entries/${entry.entryId}`,
      entryBody({ items: { operationMinutes: 9 } }),
    );

    expect(response.status).toBe(200);
    const stored = await context.container.repositories.manualEntries.get(entry.entryId);
    expect(stored?.items).toEqual({ operationMinutes: 9 });
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[1]).toMatchObject({ operation: 'UPDATE' });
  });

  it('削除: 記録に失敗しても 200 を返し、入力を削除済みにし、評価も実行する', async () => {
    const { context, error } = await withFailingAudit();
    const { entry } = await createEntry(context);
    failAuditWrites(context);
    const evaluate = vi.spyOn(context.container.evaluationService, 'evaluateAffected');

    const response = await send(context, 'DELETE', `/manual-entries/${entry.entryId}`);

    expect(response.status).toBe(200);
    const { items } = await context.container.repositories.manualEntries.list(
      {},
      { limit: 10, cursor: undefined },
    );
    expect(items).toHaveLength(0);
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[1]).toMatchObject({ operation: 'DELETE' });
  });
});

describe('変更履歴の記録の失敗（そのほかの管理操作）', () => {
  it('設備の登録・ステータスコードの登録: 記録に失敗しても、成功を返し、保存する', async () => {
    const log = capturingLogger();
    const context = await createTestContext({ logger: log.logger });
    failAuditWrites(context);

    const equipment = await send(context, 'POST', '/equipment', {
      equipmentId: 'HOUSE-N1',
      equipmentType: 'FACILITY',
      name: '新しいハウス',
    });
    const statusCode = await send(context, 'POST', '/status-codes', {
      code: 'CHARGING',
      name: '充電中',
      category: 'NORMAL',
      description: '充電している',
    });

    expect(equipment.status).toBe(201);
    expect(statusCode.status).toBe(201);
    expect(
      await context.container.repositories.equipment.get(toEquipmentId('HOUSE-N1')),
    ).toBeDefined();
    expect(log.error).toHaveBeenCalledTimes(2);
  });
});
