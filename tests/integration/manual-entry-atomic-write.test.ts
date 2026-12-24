/**
 * 手動入力の保存・修正・削除の原子性（入力・観測値・連携キューを 1 回で書く）と、
 * 一意キーの競合（同時の保存で、片方だけが成功する）の結合テスト。
 */

import { describe, expect, it } from 'vitest';
import { ManualEntrySaveResponseSchema } from '@smart-farm/shared/schemas/manual-entry';
import { ROBOT_ID } from '../support/builders.ts';
import { send } from '../support/send.ts';
import { OBSERVED_AT, createEntry, entryBody } from '../support/manual-entry-fixtures.ts';
import { withEquipment, type TestContext } from '../support/test-context.ts';

const LOOKBACK = new Date('2026-10-01T00:00:00Z');

/** 入力を、1 回の操作（commitWrite）以外で書く経路（save）を失敗させ、commitWrite の呼び出しを数える。 */
function forbidSeparateSave(context: TestContext): { readonly commits: () => number } {
  const { manualEntries } = context.container.repositories;
  const commit = manualEntries.commitWrite.bind(manualEntries);
  let count = 0;
  manualEntries.save = () => {
    throw new Error('個別の保存は、使わない');
  };
  manualEntries.commitWrite = (write) => {
    count += 1;
    return commit(write);
  };
  return { commits: () => count };
}

async function stored(context: TestContext) {
  const { manualEntries, observations, federation } = context.container.repositories;
  return {
    entries: (await manualEntries.list({}, { limit: 100, cursor: undefined })).items,
    observations: await observations.findForEvaluation(
      [ROBOT_ID],
      LOOKBACK,
      new Date(context.clock.now()),
    ),
    // 評価の結果も連携キューに積まれるため、手動入力のデータの項目だけを数える
    federation: (await federation.listDue(new Date('2100-01-01T00:00:00Z'), 1000)).filter((item) =>
      item.targetRef.startsWith('manual-entry#'),
    ).length,
  };
}

describe('手動入力の書き込みの原子性', () => {
  it('保存・修正・削除は、入力・観測値・連携キューを、個別に書かず、1 回の操作で書く', async () => {
    const context = await withEquipment();
    const before = (await stored(context)).federation;
    const spy = forbidSeparateSave(context);

    const saved = await createEntry(context, entryBody());
    const updated = ManualEntrySaveResponseSchema.parse(
      await (
        await send(
          context,
          'PUT',
          `/manual-entries/${saved.entry.entryId}`,
          entryBody({ items: { operationStepCount: 9 } }),
        )
      ).json(),
    );
    const deleted = await send(context, 'DELETE', `/manual-entries/${saved.entry.entryId}`);

    expect(updated.entry.items).toEqual({ operationStepCount: 9 });
    expect(deleted.status).toBe(200);
    const after = await stored(context);
    expect(after.entries).toHaveLength(0);
    expect(spy.commits()).toBe(3);
    expect(after.federation).toBe(before + 3);
  });

  it('書き込みが失敗したら、入力・観測値・連携キューのどれも残さず、再送で保存できる', async () => {
    const context = await withEquipment();
    const { manualEntries } = context.container.repositories;
    const before = (await stored(context)).federation;
    const original = manualEntries.commitWrite.bind(manualEntries);
    let failNext = true;
    manualEntries.commitWrite = (write) => {
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error('書き込みの失敗（テスト）'));
      }
      return original(write);
    };

    const failed = await send(context, 'POST', '/manual-entries', entryBody());
    const afterFailure = await stored(context);
    const retried = await send(context, 'POST', '/manual-entries', entryBody());

    expect(failed.status).toBe(500);
    expect(afterFailure.entries).toHaveLength(0);
    expect(afterFailure.observations).toHaveLength(0);
    expect(afterFailure.federation).toBe(before);
    expect(retried.status).toBe(201);
    expect((await stored(context)).observations).toHaveLength(3);
  });

  /** 次の 1 回の書き込み（commitWrite）だけを失敗させる。 */
  function failNextCommit(context: TestContext): void {
    const { manualEntries } = context.container.repositories;
    const original = manualEntries.commitWrite.bind(manualEntries);
    let failNext = true;
    manualEntries.commitWrite = (write) => {
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error('書き込みの失敗（テスト）'));
      }
      return original(write);
    };
  }

  it('修正の書き込みが失敗したら、元の入力・観測値・連携キューのまま変わらず、再送で修正できる', async () => {
    const context = await withEquipment();
    const saved = await createEntry(context, entryBody({ note: '元' }));
    const beforeFailure = await stored(context);
    failNextCommit(context);
    const url = `/manual-entries/${saved.entry.entryId}`;
    const body = entryBody({ items: { operationStepCount: 9 }, note: '修正' });

    const failed = await send(context, 'PUT', url, body);
    const afterFailure = await stored(context);
    const retried = await send(context, 'PUT', url, body);

    expect(failed.status).toBe(500);
    expect(afterFailure).toEqual(beforeFailure);
    expect(afterFailure.entries[0]).toMatchObject({ note: '元', isDeleted: false });
    expect(retried.status).toBe(200);
    expect((await stored(context)).entries[0]).toMatchObject({ note: '修正' });
  });

  it('削除の書き込みが失敗したら、入力・観測値・連携キューは残り、再送で削除できる', async () => {
    const context = await withEquipment();
    const saved = await createEntry(context, entryBody());
    const beforeFailure = await stored(context);
    failNextCommit(context);
    const url = `/manual-entries/${saved.entry.entryId}`;

    const failed = await send(context, 'DELETE', url);
    const afterFailure = await stored(context);
    const retried = await send(context, 'DELETE', url);

    expect(failed.status).toBe(500);
    expect(afterFailure).toEqual(beforeFailure);
    expect(afterFailure.entries).toHaveLength(1);
    expect(retried.status).toBe(200);
    expect((await stored(context)).entries).toHaveLength(0);
  });

  it('同じ設備・項目・計測日時の保存を同時に行うと、片方だけが成功し、もう片方は 409（CONFLICT）で、観測値は 1 組だけ', async () => {
    const context = await withEquipment();
    const before = (await stored(context)).federation;

    const responses = await Promise.all([
      send(context, 'POST', '/manual-entries', entryBody({ note: 'A' })),
      send(context, 'POST', '/manual-entries', entryBody({ note: 'B' })),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const after = await stored(context);
    expect(after.entries).toHaveLength(1);
    expect(after.observations).toHaveLength(3);
    expect(after.federation).toBe(before + 1);
  });

  it('計測日時を変えない修正は、修正前の観測値と同じ一意キーを書き直しても成功する', async () => {
    const context = await withEquipment();
    const saved = await createEntry(context, entryBody({ observedAt: OBSERVED_AT }));

    const response = await send(
      context,
      'PUT',
      `/manual-entries/${saved.entry.entryId}`,
      entryBody({ observedAt: OBSERVED_AT, note: '修正' }),
    );

    expect(response.status).toBe(200);
    const after = await stored(context);
    expect(after.observations).toHaveLength(3);
    expect(after.observations.every((item) => item.note === '修正')).toBe(true);
  });
});
