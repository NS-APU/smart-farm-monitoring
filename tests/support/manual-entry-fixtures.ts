/** 手動入力の結合テスト用の入力例（合成データ）。 */

import { expect } from 'vitest';
import {
  ManualEntrySaveResponseSchema,
  type ManualEntryInput,
} from '../../src/shared/schemas/manual-entry.ts';
import { SATISFACTION_TARGET_VIEWPOINT_IDS } from '../../src/shared/constants/viewpoints.ts';
import { ROBOT_ID } from './builders.ts';
import { send } from './send.ts';
import type { TestContext } from './test-context.ts';

export const OBSERVED_AT = '2026-10-09T02:00:00.000Z';

export function entryBody(overrides: Partial<ManualEntryInput> = {}): ManualEntryInput {
  return {
    equipmentId: ROBOT_ID,
    category: 'OPERABILITY',
    observedAt: OBSERVED_AT,
    items: { operationStepCount: 4, operationMinutes: 8, operationErrorCount: 0 },
    ...overrides,
  };
}

/** 満足度の入力（D-18: 9観点すべてが必須）。観点ごとの値は、指定がなければ 4。 */
export function satisfactionItems(
  overrides: Readonly<Record<string, number>> = {},
): Record<string, number> {
  return {
    ...Object.fromEntries(
      SATISFACTION_TARGET_VIEWPOINT_IDS.map((viewpointId) => [`satisfaction.${viewpointId}`, 4]),
    ),
    ...overrides,
  };
}

/** 満足度の入力から、指定した観点だけを除いたもの（一部の観点だけの入力）。 */
export function satisfactionItemsExcept(itemKey: string): Record<string, number> {
  return Object.fromEntries(Object.entries(satisfactionItems()).filter(([key]) => key !== itemKey));
}

/** 手動入力を登録し（201 を確認して）、保存の応答を返す。 */
export async function createEntry(context: TestContext, body: ManualEntryInput = entryBody()) {
  const response = await send(context, 'POST', '/manual-entries', body);
  expect(response.status).toBe(201);
  return ManualEntrySaveResponseSchema.parse(await response.json());
}
