/**
 * 連携の送信の、項目ごとの結果（ADR-0016 の D-06・ADR-0024）の結合テスト。
 * 一部の項目だけが受け付けられなかったとき、その項目だけを失敗（または保留）にし、ほかの項目は送信済みにする。
 */

import { describe, expect, it } from 'vitest';
import { createFederationService } from '../../src/backend/application/federation/federation-service.ts';
import type { FederationItemFailure } from '../../src/backend/application/ports/federation-port.ts';
import { NULL_LOGGER } from '../../src/backend/application/ports/logger-port.ts';
import { DEFAULT_APP_SETTINGS } from '../../src/backend/application/settings.ts';
import { createControllableClock } from '../../src/backend/infrastructure/local/clocks.ts';
import { createSequentialIdGenerator } from '../../src/backend/infrastructure/local/ids.ts';
import { createLocalRepositories } from '../../src/backend/infrastructure/local/local-repositories.ts';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../src/shared/time.ts';
import { TEST_NOW } from '../support/test-context.ts';

function setup() {
  const { repositories } = createLocalRepositories();
  const clock = createControllableClock(TEST_NOW);
  /** 送れない項目（積んだときの targetRef → 結果）。 */
  const failures = new Map<string, FederationItemFailure>();
  const sent: string[] = [];
  const service = createFederationService({
    federation: repositories.federation,
    equipment: repositories.equipment,
    notifications: { notifyFederationExpired: () => Promise.resolve(null) },
    port: {
      send: (items) => {
        const failedItems = new Map<string, FederationItemFailure>();
        for (const item of items) {
          const failure = failures.get(item.targetRef);
          if (failure === undefined) {
            sent.push(item.targetRef);
          } else {
            failedItems.set(item.federationItemId, failure);
          }
        }
        return Promise.resolve({ failedItems });
      },
    },
    clock,
    ids: createSequentialIdGenerator(),
    settings: DEFAULT_APP_SETTINGS.federation,
    logger: NULL_LOGGER,
  });
  return { repositories, clock, service, failures, sent };
}

type Context = ReturnType<typeof setup>;

async function enqueue(context: Context, refs: readonly string[]) {
  for (const targetRef of refs) {
    await context.service.enqueue({ targetType: 'OBSERVATION', targetRef, payload: {} });
  }
}

async function statusOf(context: Context, targetRef: string) {
  const due = await context.repositories.federation.listDue(
    new Date(context.clock.now().getTime() + 365 * MS_PER_DAY),
    100,
  );
  return due.find((item) => item.targetRef === targetRef);
}

describe('項目ごとの結果', () => {
  it('一部の項目だけが受け付けられなかったとき、その項目だけを失敗にし、ほかは送信済みにする', async () => {
    const context = setup();
    context.failures.set('bad', { outcome: 'FAILED', message: '受け付けられませんでした' });
    await enqueue(context, ['good1', 'bad', 'good2']);

    const summary = await context.service.runPending();

    expect(summary).toEqual({ sent: 2, failed: 1, held: 0, expired: 0 });
    expect(context.sent).toEqual(['good1', 'good2']);
    const bad = await statusOf(context, 'bad');
    expect(bad).toMatchObject({
      status: 'FAILED',
      attempts: 1,
      result: '受け付けられませんでした',
    });
    expect(bad?.nextAttemptAt).toBe(new Date(TEST_NOW.getTime() + 5 * MS_PER_MINUTE).toISOString());
    expect(await statusOf(context, 'good1')).toBeUndefined();
  });

  it('連携のログに、結果ごとの項目数を残す（全件成功のときは、成功の 1 件だけ）', async () => {
    const context = setup();
    context.failures.set('bad', { outcome: 'FAILED' });
    context.failures.set('held', { outcome: 'HELD' });
    await enqueue(context, ['good', 'bad', 'held']);

    await context.service.runPending();

    const logs = (await context.repositories.federation.listLogs({ limit: 20 })).items;
    expect(
      logs
        .map((log) => [log.result, log.itemCount])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['FAILED', 1],
      ['HELD', 1],
      ['SENT', 1],
    ]);
  });

  it('保留の項目は、保留のまま、試行の回数を増やす', async () => {
    const context = setup();
    context.failures.set('held', { outcome: 'HELD' });
    await enqueue(context, ['good', 'held']);

    const summary = await context.service.runPending();

    expect(summary).toEqual({ sent: 1, failed: 0, held: 1, expired: 0 });
    expect(await statusOf(context, 'held')).toMatchObject({ status: 'HELD', attempts: 1 });
  });

  it('送信に成功した実行で、今回失敗した項目の次の試行を、今に戻さない（間隔を保つ）', async () => {
    const context = setup();
    context.failures.set('bad', { outcome: 'FAILED' });
    await enqueue(context, ['good', 'bad']);

    await context.service.runPending();
    const second = await context.service.runPending();

    expect(second).toEqual({ sent: 0, failed: 0, held: 0, expired: 0 });
  });

  it('不正な項目が続いても、あとから積んだ正常な項目は送られ、不正な項目だけが期限で破棄される', async () => {
    const context = setup();
    context.failures.set('bad', { outcome: 'FAILED' });
    await enqueue(context, ['good1', 'bad']);
    let expired = 0;
    for (let hour = 0; hour < 31 * 24; hour += 1) {
      context.clock.advance(60 * MS_PER_MINUTE);
      if (hour === 100) {
        await enqueue(context, ['good2']);
      }
      expired += (await context.service.runPending()).expired;
    }

    expect(context.sent).toEqual(['good1', 'good2']);
    expect(expired).toBe(1);
  });
});
