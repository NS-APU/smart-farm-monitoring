/**
 * 手動入力の保存の後の評価の更新（reevaluateAffectedOnWrite）の単体テスト（ADR-0014）。
 * `sync` は、影響した設備を評価して `DONE`。`deferred` は、「現在」だけを評価して `CURRENT`。失敗しても、例外にせず、ログに残す。
 */

import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import { reevaluateAffectedOnWrite } from '../../../../src/backend/application/evaluation/reevaluate-safely.ts';
import type { Logger } from '../../../../src/backend/application/ports/logger-port.ts';

const AFFECTED = [toEquipmentId('ROBOT-T1'), toEquipmentId('SENSOR-T1')];
const MESSAGES = { failure: '評価に失敗', currentFailure: '「現在」の評価に失敗' };

function setup(
  overrides: {
    evaluateAffected?: () => Promise<unknown>;
    evaluateCurrent?: () => Promise<unknown>;
  } = {},
) {
  const evaluation = {
    evaluateAll: vi.fn(() => Promise.resolve({})),
    evaluateAffected: vi.fn(overrides.evaluateAffected ?? (() => Promise.resolve({}))),
    evaluateCurrent: vi.fn(overrides.evaluateCurrent ?? (() => Promise.resolve({}))),
  };
  const error = vi.fn();
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error,
    child: () => logger,
  };
  return { evaluation: evaluation as never, mocks: evaluation, logger, error };
}

describe('reevaluateAffectedOnWrite', () => {
  it('sync: 影響した設備を評価し、DONE を返す', async () => {
    const { evaluation, mocks, logger } = setup();

    const state = await reevaluateAffectedOnWrite(
      'sync',
      evaluation,
      logger,
      'MANUAL_ENTRY',
      MESSAGES,
      AFFECTED,
    );

    expect(state).toBe('DONE');
    expect(mocks.evaluateAffected).toHaveBeenCalledWith('MANUAL_ENTRY', AFFECTED);
    expect(mocks.evaluateCurrent).not.toHaveBeenCalled();
    expect(mocks.evaluateAll).not.toHaveBeenCalled();
  });

  it('sync: 評価に失敗しても、ログに残して DONE を返す', async () => {
    const { evaluation, logger, error } = setup({
      evaluateAffected: () => Promise.reject(new Error('失敗')),
    });

    const state = await reevaluateAffectedOnWrite(
      'sync',
      evaluation,
      logger,
      'MANUAL_ENTRY',
      MESSAGES,
      AFFECTED,
    );

    expect(state).toBe('DONE');
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toBe('評価に失敗');
  });

  it('deferred: 「現在」だけを評価し、CURRENT を返す', async () => {
    const { evaluation, mocks, logger } = setup();

    const state = await reevaluateAffectedOnWrite(
      'deferred',
      evaluation,
      logger,
      'MANUAL_ENTRY',
      MESSAGES,
      AFFECTED,
    );

    expect(state).toBe('CURRENT');
    expect(mocks.evaluateCurrent).toHaveBeenCalledWith('MANUAL_ENTRY', AFFECTED);
    expect(mocks.evaluateAffected).not.toHaveBeenCalled();
    expect(mocks.evaluateAll).not.toHaveBeenCalled();
  });

  it('deferred: 「現在」の評価に失敗したら、ログに残して DEFERRED を返す', async () => {
    const { evaluation, logger, error } = setup({
      evaluateCurrent: () => Promise.reject(new Error('失敗')),
    });

    const state = await reevaluateAffectedOnWrite(
      'deferred',
      evaluation,
      logger,
      'MANUAL_ENTRY',
      MESSAGES,
      AFFECTED,
    );

    expect(state).toBe('DEFERRED');
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toBe('「現在」の評価に失敗');
  });
});
