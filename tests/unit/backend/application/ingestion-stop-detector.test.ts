/**
 * 取り込みの失敗の通知（createFailureNotifier）と、データ取得の停止の検知（createStopDetector）の単体テスト。
 * 停止は、設備ごとの基準（取得間隔 × 倍数、最低 3 分）を超えて自動取り込みの受信がない設備。自動取り込みの対象外・未取得の設備は対象にしない。
 */

import { describe, expect, it, vi } from 'vitest';
import { toEquipmentId } from '@smart-farm/shared/schemas/common';
import type { Equipment } from '@smart-farm/shared/schemas/equipment';
import type { IngestionSource } from '@smart-farm/shared/schemas/ingestion';
import type { Logger } from '../../../../src/backend/application/ports/logger-port.ts';
import type { NotificationService } from '../../../../src/backend/application/notification/notification-service.ts';
import { createFailureNotifier } from '../../../../src/backend/application/ingestion/ingestion-failure-notifier.ts';
import { createStopDetector } from '../../../../src/backend/application/ingestion/ingestion-stop-detector.ts';

const NOW = new Date('2026-01-01T12:00:00.000Z');
const MINUTE = 60_000;
const SOURCE: IngestionSource = { sourceId: 'robot', kind: 'ROBOT', profileId: 'robot-json' };

function equipmentOf(id: string, overrides: Partial<Equipment> = {}): Equipment {
  return {
    equipmentId: toEquipmentId(id),
    equipmentType: 'ROBOT',
    name: `ロボット${id}`,
    facilityId: toEquipmentId('F-1'),
    sourceFilePath: `/${id}.json`,
    intervalMinutes: 10,
    isDeleted: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

interface NotifyInput {
  reason: string;
  equipmentIds: string[];
  failureKeys: string[];
}

interface ClearInput {
  sourceId: string;
  situation: string;
  activeKeys: Set<string>;
  covers: (key: string) => boolean;
}

function setup(options: {
  equipment: Equipment[];
  receivedMinutesAgo: Record<string, number>;
  enabled?: boolean;
  notifyError?: Error;
}) {
  const notifyIngestionFailure = vi.fn<(input: NotifyInput) => Promise<null>>(() =>
    options.notifyError === undefined ? Promise.resolve(null) : Promise.reject(options.notifyError),
  );
  const clearRecoveredIngestionFailures = vi.fn<(input: ClearInput) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const notifications = {
    notifyIngestionFailure,
    clearRecoveredIngestionFailures,
  } as unknown as NotificationService;
  const error = vi.fn();
  const logger = { error } as unknown as Logger;
  const receivedAtByEquipment = vi.fn(() =>
    Promise.resolve(
      new Map(
        Object.entries(options.receivedMinutesAgo).map(([id, minutes]) => [
          toEquipmentId(id),
          new Date(NOW.getTime() - minutes * MINUTE),
        ]),
      ),
    ),
  );
  const detect = createStopDetector({
    repositories: {
      equipment: { list: () => Promise.resolve(options.equipment) },
      observations: { receivedAtByEquipment },
    } as never,
    ingestionSettings: {
      listSources: () => Promise.resolve([SOURCE]),
      saveSources: () => Promise.resolve(),
    },
    notifications,
    settings: { stopNotificationEnabled: options.enabled ?? true, stopAfterIntervals: 3 },
    failureNotifier: createFailureNotifier({ notifications, logger }),
    logger,
  });
  return {
    detect,
    notifyIngestionFailure,
    clearRecoveredIngestionFailures,
    error,
    receivedAtByEquipment,
  };
}

describe('createStopDetector: データ取得の停止の検知', () => {
  it('設備ごとの基準（間隔 10 分 × 3 = 30 分）を超えた設備を、停止として通知する', async () => {
    const { detect, notifyIngestionFailure } = setup({
      equipment: [equipmentOf('E-1'), equipmentOf('E-2')],
      receivedMinutesAgo: { 'E-1': 31, 'E-2': 30 },
    });
    await detect(NOW);
    expect(notifyIngestionFailure).toHaveBeenCalledTimes(1);
    expect(notifyIngestionFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceId: 'robot',
        situation: 'STOPPED',
        failureKeys: ['EQUIPMENT:E-1'],
        equipmentIds: ['E-1'],
        reason: expect.stringContaining(
          '「ロボットE-1」で、設備ごとの基準（取得間隔 × 3、最低 3 分）',
        ),
      }),
    );
  });

  it('止まった設備の名前は先頭の 3 つまで示し、残りは「ほか N 件」にする。設備 ID の順に並べる', async () => {
    const ids = ['E-5', 'E-3', 'E-1', 'E-4', 'E-2'];
    const { detect, notifyIngestionFailure } = setup({
      equipment: ids.map((id) => equipmentOf(id)),
      receivedMinutesAgo: Object.fromEntries(ids.map((id) => [id, 60])),
    });
    await detect(NOW);
    const input = notifyIngestionFailure.mock.calls[0]?.[0];
    expect(input?.equipmentIds).toEqual(['E-1', 'E-2', 'E-3', 'E-4', 'E-5']);
    expect(input?.reason).toContain('「ロボットE-1」「ロボットE-2」「ロボットE-3」ほか 2 件で');
  });

  it('自動取り込みの対象外（無効・取得先なし）、削除済み、未取得の設備は、対象にしない', async () => {
    const { detect, notifyIngestionFailure } = setup({
      equipment: [
        equipmentOf('E-1', { autoIngestEnabled: false }),
        equipmentOf('E-2', { sourceFilePath: undefined }),
        equipmentOf('E-3', { isDeleted: true }),
        equipmentOf('E-4'),
      ],
      receivedMinutesAgo: { 'E-1': 999, 'E-2': 999, 'E-3': 999 },
    });
    await detect(NOW);
    expect(notifyIngestionFailure).not.toHaveBeenCalled();
  });

  it('取り込み元の種別と違う設備（センサー）は、その取り込み元（ロボット）の停止に数えない', async () => {
    const { detect, notifyIngestionFailure } = setup({
      equipment: [equipmentOf('E-1', { equipmentType: 'SENSOR' })],
      receivedMinutesAgo: { 'E-1': 999 },
    });
    await detect(NOW);
    expect(notifyIngestionFailure).not.toHaveBeenCalled();
  });

  it('停止している設備がなければ通知せず、回復した項目を消す（取り込み元の全範囲。situation は STOPPED）', async () => {
    const { detect, notifyIngestionFailure, clearRecoveredIngestionFailures } = setup({
      equipment: [equipmentOf('E-1')],
      receivedMinutesAgo: { 'E-1': 5 },
    });
    await detect(NOW);
    expect(notifyIngestionFailure).not.toHaveBeenCalled();
    expect(clearRecoveredIngestionFailures).toHaveBeenCalledTimes(1);
    const input = clearRecoveredIngestionFailures.mock.calls[0]?.[0];
    expect(input?.sourceId).toBe('robot');
    expect(input?.situation).toBe('STOPPED');
    expect([...(input?.activeKeys ?? [])]).toEqual([]);
    expect(input?.covers('anything')).toBe(true);
  });

  it('停止中の項目は、消さない項目（activeKeys）として渡す', async () => {
    const { detect, clearRecoveredIngestionFailures } = setup({
      equipment: [equipmentOf('E-1')],
      receivedMinutesAgo: { 'E-1': 100 },
    });
    await detect(NOW);
    const input = clearRecoveredIngestionFailures.mock.calls[0]?.[0];
    expect([...(input?.activeKeys ?? [])]).toEqual(['EQUIPMENT:E-1']);
  });

  it('通知の失敗は、検知の結果に影響させず、ログに残して、回復の消去は続ける', async () => {
    const { detect, error, clearRecoveredIngestionFailures } = setup({
      equipment: [equipmentOf('E-1')],
      receivedMinutesAgo: { 'E-1': 100 },
      notifyError: new Error('通知の失敗'),
    });
    await expect(detect(NOW)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      'データ取得の停止の通知に失敗しました',
      expect.objectContaining({ sourceId: 'robot' }),
    );
    expect(clearRecoveredIngestionFailures).toHaveBeenCalledTimes(1);
  });

  it('設定が無効なら、何も読まず、通知もしない', async () => {
    const { detect, notifyIngestionFailure, receivedAtByEquipment } = setup({
      equipment: [equipmentOf('E-1')],
      receivedMinutesAgo: { 'E-1': 100 },
      enabled: false,
    });
    await detect(NOW);
    expect(receivedAtByEquipment).not.toHaveBeenCalled();
    expect(notifyIngestionFailure).not.toHaveBeenCalled();
  });

  it('読み始めた設備の一覧が失敗したときは、静かに終わる。一覧を渡さないときは、失敗を投げる', async () => {
    const failingDeps = {
      repositories: { equipment: { list: () => Promise.reject(new Error('読めない')) } } as never,
      ingestionSettings: {
        listSources: () => Promise.resolve([]),
        saveSources: () => Promise.resolve(),
      },
      notifications: {} as never,
      settings: { stopNotificationEnabled: true, stopAfterIntervals: 3 },
      failureNotifier: {} as never,
      logger: {} as never,
    };
    const detect = createStopDetector(failingDeps);
    await expect(detect(NOW, Promise.reject(new Error('読めない')))).resolves.toBeUndefined();
    await expect(detect(NOW)).rejects.toThrow('読めない');
  });
});

describe('createFailureNotifier: 取り込み失敗の通知と、回復した項目の消去', () => {
  function notifierWith(overrides: Partial<Record<'notify' | 'clear', Error>>) {
    const notifyIngestionFailure = vi.fn<(input: unknown) => Promise<null>>(() =>
      overrides.notify === undefined ? Promise.resolve(null) : Promise.reject(overrides.notify),
    );
    const clearRecoveredIngestionFailures = vi.fn<(input: unknown) => Promise<void>>(() =>
      overrides.clear === undefined ? Promise.resolve() : Promise.reject(overrides.clear),
    );
    const error = vi.fn();
    const notifier = createFailureNotifier({
      notifications: { notifyIngestionFailure, clearRecoveredIngestionFailures } as never,
      logger: { error } as never,
    });
    return { notifier, notifyIngestionFailure, clearRecoveredIngestionFailures, error };
  }

  it('取り込み元の表示名・理由・項目・設備を、通知に渡す。設備の指定は、省略すると空', async () => {
    const { notifier, notifyIngestionFailure } = notifierWith({});
    await notifier.notifyFailureSafely(SOURCE, '理由', ['k1']);
    expect(notifyIngestionFailure).toHaveBeenCalledWith({
      sourceId: 'robot',
      sourceName: 'ロボットデータ',
      reason: '理由',
      failureKeys: ['k1'],
      equipmentIds: [],
    });
  });

  it('通知の失敗は、投げずに、ログに残す', async () => {
    const { notifier, error } = notifierWith({ notify: new Error('失敗') });
    await expect(notifier.notifyFailureSafely(SOURCE, '理由', [])).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      '取り込み失敗の通知に失敗しました',
      expect.objectContaining({ sourceId: 'robot' }),
    );
  });

  it('回復の消去は、situation の既定が FAILURE。失敗は、投げずに、ログに残す', async () => {
    const ok = notifierWith({});
    const keys = new Set(['k1']);
    const covers = () => true;
    await ok.notifier.clearRecoveredFailuresSafely(SOURCE, keys, covers);
    expect(ok.clearRecoveredIngestionFailures).toHaveBeenCalledWith({
      sourceId: 'robot',
      situation: 'FAILURE',
      activeKeys: keys,
      covers,
    });
    const ng = notifierWith({ clear: new Error('失敗') });
    await expect(
      ng.notifier.clearRecoveredFailuresSafely(SOURCE, keys, covers),
    ).resolves.toBeUndefined();
    expect(ng.error).toHaveBeenCalledWith(
      '回復した取り込み失敗の記録の更新に失敗しました',
      expect.objectContaining({ sourceId: 'robot' }),
    );
  });
});
