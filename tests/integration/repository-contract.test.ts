/**
 * Repository の契約テスト。ポート（application/ports/repositories.ts）の振る舞いを、実装ごとに検証する。
 * いまはローカル実装（メモリ、ファイル永続化）。DynamoDB の実装を追加する際は、同じテストを適用する
 * （architecture.md 14章「DBアダプタは Repository の契約テストを共通にする」）。
 */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError, ConcurrencyConflictError } from '@smart-farm/shared/errors';
import { NotificationIdSchema, toEquipmentId, toUserId } from '@smart-farm/shared/schemas/common';
import type { ManualEntry } from '@smart-farm/shared/schemas/manual-entry';
import type { Notification } from '@smart-farm/shared/schemas/notification';
import type { EvaluationResult } from '@smart-farm/shared/schemas/evaluation';
import type { DailyHarvestRecord } from '@smart-farm/shared/schemas/harvest';
import type { FederationItem } from '@smart-farm/shared/schemas/ingestion';
import {
  ManualEntryKeyConflictError,
  type Repositories,
} from '../../src/backend/application/ports/repositories.ts';
import { createLocalRepositories } from '../../src/backend/infrastructure/local/local-repositories.ts';
import {
  equipmentSet,
  FACILITY_ID,
  observation,
  ROBOT_ID,
  SENSOR_ID,
} from '../support/builders.ts';
import { TEST_NOW } from '../support/test-constants.ts';
import {
  createDynamoRepositoriesForTest,
  dropDynamoTestTables,
} from '../support/dynamodb-test-database.ts';

interface Subject {
  readonly repositories: Repositories;
  flush(): void;
}

const FACTORIES: readonly { readonly name: string; readonly create: () => Subject }[] = [
  {
    name: 'メモリ',
    create() {
      const { repositories, store } = createLocalRepositories();
      return {
        repositories,
        flush: () => {
          store.flush();
        },
      };
    },
  },
  {
    name: 'ファイル永続化',
    create() {
      const filePath = join(mkdtempSync(join(tmpdir(), 'smart-farm-repo-')), 'store.json');
      const { repositories, store } = createLocalRepositories({ filePath, flushDelayMs: 0 });
      return {
        repositories,
        flush: () => {
          store.flush();
        },
      };
    },
  },
  {
    name: 'DynamoDB',
    create() {
      return { repositories: createDynamoRepositoriesForTest(), flush: () => undefined };
    },
  },
];

afterAll(dropDynamoTestTables);

const USER = toUserId('user-1');
const OTHER_USER = toUserId('user-2');

function notification(id: string, overrides: Partial<Notification> = {}): Notification {
  return {
    notificationId: NotificationIdSchema.parse(id),
    kind: 'STATUS_CHANGE',
    viewpointId: 'safety',
    equipmentId: ROBOT_ID,
    status: 'ERROR',
    message: `通知 ${id}`,
    createdAt: `2026-10-09T0${id.slice(-1)}:00:00.000Z`,
    dedupKey: `key-${id}`,
    deliveries: [
      {
        channel: 'WEB_PUSH',
        result: 'PENDING',
        attempts: 0,
        updatedAt: '2026-10-09T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

function evaluationResult(overrides: Partial<EvaluationResult> = {}): EvaluationResult {
  return {
    equipmentId: ROBOT_ID,
    viewpointId: 'safety',
    horizon: 'SHORT',
    periodDays: null,
    status: 'NORMAL',
    metrics: { emergencyStopPerHour: 0 },
    indicatorStatuses: { emergencyStopPerHour: 'NORMAL' },
    statusDetail: null,
    diagnosticMessage: '正常',
    recommendedAction: '維持',
    criteriaVersion: 'DEFAULT',
    isCustomCriteria: false,
    evaluatedFrom: '2026-10-08T03:00:00.000Z',
    evaluatedTo: '2026-10-09T03:00:00.000Z',
    evaluatedAt: '2026-10-09T03:00:00.000Z',
    ...overrides,
  };
}

describe.each(FACTORIES)('Repository の契約（$name）', ({ create }) => {
  it('設備: 保存・取得でき、論理削除は一覧から除く（指定すれば含める）', async () => {
    const { repositories } = create();
    const [facility, robot] = equipmentSet();
    if (facility === undefined || robot === undefined) {
      throw new Error('テストの前提');
    }

    await repositories.equipment.save(facility);
    await repositories.equipment.save(robot);
    await repositories.equipment.save({ ...robot, isDeleted: true });

    expect(await repositories.equipment.get(facility.equipmentId)).toEqual(facility);
    expect(await repositories.equipment.get(toEquipmentId('NONE'))).toBeUndefined();
    expect(await repositories.equipment.list()).toEqual([facility]);
    expect(await repositories.equipment.list({ includeDeleted: true })).toHaveLength(2);
  });

  it('設備: ファイルパス（sourceFilePath）も、保存・取得できる', async () => {
    const { repositories } = create();
    const robot = equipmentSet()[1];
    if (robot === undefined) {
      throw new Error('テストの前提');
    }
    const withPath = { ...robot, sourceFilePath: '/data/robot-01.json' };

    await repositories.equipment.save(withPath);

    expect(await repositories.equipment.get(withPath.equipmentId)).toEqual(withPath);
    expect(await repositories.equipment.list()).toEqual([withPath]);
  });

  it('ステータスコード: 保存・取得でき、論理削除は一覧から除く', async () => {
    const { repositories } = create();
    await repositories.statusCodes.save({
      code: 'A',
      name: 'a',
      category: 'NORMAL',
      isDeleted: false,
    });
    await repositories.statusCodes.save({
      code: 'B',
      name: 'b',
      category: 'ERROR',
      isDeleted: true,
    });

    expect(await repositories.statusCodes.get('A')).toMatchObject({ name: 'a' });
    expect(await repositories.statusCodes.get('Z')).toBeUndefined();
    expect((await repositories.statusCodes.list()).map((item) => item.code)).toEqual(['A']);
    expect(await repositories.statusCodes.list({ includeDeleted: true })).toHaveLength(2);
  });

  describe('未登録のコード値（SC-12-5）', () => {
    const sortedByCode = <Item extends { readonly code: string }>(items: readonly Item[]) =>
      [...items].sort((left, right) => left.code.localeCompare(right.code));

    it('記録がなければ、空', async () => {
      const { repositories } = create();

      expect(await repositories.unregisteredStatusCodes.list()).toEqual([]);
    });

    it('件数を加え、最終の日時を更新する（なければ作る）。コード値ごとに 1 件', async () => {
      const { repositories } = create();
      const t1 = new Date('2026-11-01T01:00:00.000Z');
      const t2 = new Date('2026-11-02T02:00:00.000Z');

      await repositories.unregisteredStatusCodes.record('ERR_X', 2, t1);
      await repositories.unregisteredStatusCodes.record('ERR_Y', 1, t1);
      await repositories.unregisteredStatusCodes.record('ERR_X', 3, t2);

      expect(sortedByCode(await repositories.unregisteredStatusCodes.list())).toEqual([
        { code: 'ERR_X', count: 5, lastSeenAt: t2.toISOString() },
        { code: 'ERR_Y', count: 1, lastSeenAt: t1.toISOString() },
      ]);
    });

    it('同時の加算でも、件数を取りこぼさない', async () => {
      const { repositories } = create();
      const at = new Date('2026-11-01T01:00:00.000Z');

      await Promise.all(
        Array.from({ length: 5 }, () =>
          repositories.unregisteredStatusCodes.record('ERR_X', 2, at),
        ),
      );

      expect(await repositories.unregisteredStatusCodes.list()).toEqual([
        { code: 'ERR_X', count: 10, lastSeenAt: at.toISOString() },
      ]);
    });

    it('登録できない形式・日本語・100 文字の値も、そのまま記録でき、大文字・小文字は別の値', async () => {
      const { repositories } = create();
      const at = new Date('2026-11-01T01:00:00.000Z');
      const codes = ['err x', 'エラー', 'A'.repeat(100), 'abc', 'ABC'];

      for (const code of codes) {
        await repositories.unregisteredStatusCodes.record(code, 1, at);
      }

      const recorded = await repositories.unregisteredStatusCodes.list();
      expect(new Set(recorded.map((item) => item.code))).toEqual(new Set(codes));
      expect(recorded).toHaveLength(codes.length);
    });

    it('ステータスコードの定義（登録）とは別の記録（定義の一覧に、現れない）', async () => {
      const { repositories } = create();
      await repositories.unregisteredStatusCodes.record(
        'ERR_X',
        1,
        new Date('2026-11-01T01:00:00.000Z'),
      );

      expect(await repositories.statusCodes.list({ includeDeleted: true })).toEqual([]);
    });
  });

  it('判断基準: 変更後の値を保存・取得・削除できる', async () => {
    const { repositories } = create();
    const criteria = {
      viewpointId: 'safety' as const,
      criteria: [
        {
          indicator: 'a',
          kind: 'UPPER' as const,
          thresholds: { cautionFrom: 1, errorFrom: 2 },
          label: 'a',
        },
      ],
      version: 'v1',
      isDefault: false,
    };

    await repositories.criteria.save(criteria);
    expect(await repositories.criteria.get('safety')).toEqual(criteria);
    await repositories.criteria.delete('safety');
    expect(await repositories.criteria.get('safety')).toBeUndefined();
  });

  describe('観測値', () => {
    async function seeded() {
      const subject = create();
      const { observations } = subject.repositories;
      await observations.saveMany([
        observation({
          itemKey: 'harvestCount',
          value: 3,
          observedAt: '2026-10-09T01:00:00.000Z',
          receivedAt: '2026-10-09T01:10:00.000Z',
        }),
        observation({
          itemKey: 'harvestCount',
          value: 1,
          observedAt: '2026-10-09T02:00:00.000Z',
          receivedAt: '2026-10-09T02:10:00.000Z',
        }),
        observation({
          itemKey: 'operatingHours',
          value: 2,
          observedAt: '2026-10-09T02:00:00.000Z',
        }),
        observation({
          itemKey: 'failureCount',
          value: 1,
          source: 'MANUAL',
          observedAt: '2026-10-09T02:30:00.000Z',
        }),
        observation({
          itemKey: 'statusCode',
          value: 'RUNNING',
          observedAt: '2026-10-09T02:40:00.000Z',
        }),
        observation({
          equipmentId: SENSOR_ID,
          itemKey: 'temperatureCelsius',
          value: 21,
          observedAt: '2026-10-09T02:00:00.000Z',
          receivedAt: '2026-10-09T02:50:00.000Z',
        }),
        observation({
          itemKey: 'harvestCount',
          value: 99,
          observedAt: '2026-10-09T03:00:00.000Z',
          isDeleted: true,
        }),
      ]);
      return subject.repositories;
    }

    it('同じ一意キー（設備・項目・計測日時・取得元）の値は、上書きする', async () => {
      const repositories = await seeded();
      await repositories.observations.saveMany([
        observation({ itemKey: 'harvestCount', value: 30, observedAt: '2026-10-09T01:00:00.000Z' }),
      ]);

      const page = await repositories.observations.query(
        { itemKey: 'harvestCount' },
        { limit: 10 },
        { key: 'observedAt', direction: 'asc' },
      );

      expect(page.items.map((item) => item.value)).toEqual([30, 1]);
    });

    it('評価の入力: 指定した設備・期間の、論理削除でない観測値を返す', async () => {
      const repositories = await seeded();

      const found = await repositories.observations.findForEvaluation(
        [ROBOT_ID],
        new Date('2026-10-09T01:30:00.000Z'),
        new Date('2026-10-09T03:00:00.000Z'),
      );

      expect(found.map((item) => item.itemKey).sort()).toEqual([
        'failureCount',
        'harvestCount',
        'operatingHours',
        'statusCode',
      ]);
      expect(found.every((item) => item.equipmentId === ROBOT_ID && !item.isDeleted)).toBe(true);
    });

    it('期間の直前の値（累積の項目の基準。D-26）: 設備・項目ごとに、指定した日時より前の、論理削除でない最新の観測値を返す', async () => {
      const { repositories } = create();
      await repositories.observations.saveMany([
        observation({ itemKey: 'harvestCount', value: 5, observedAt: '2026-09-01T00:00:00.000Z' }),
        observation({ itemKey: 'harvestCount', value: 9, observedAt: '2026-09-02T00:00:00.000Z' }),
        // 論理削除は、使わない（その前の値に戻る）
        observation({
          itemKey: 'harvestCount',
          value: 99,
          observedAt: '2026-09-03T00:00:00.000Z',
          isDeleted: true,
        }),
        // 指定した日時ちょうど・それより後は、含めない
        observation({
          itemKey: 'harvestCount',
          value: 200,
          observedAt: '2026-10-01T00:00:00.000Z',
        }),
        observation({
          itemKey: 'harvestCount',
          value: 300,
          observedAt: '2026-10-02T00:00:00.000Z',
        }),
        observation({
          itemKey: 'operatingHours',
          value: 1.5,
          observedAt: '2026-09-02T00:00:00.000Z',
        }),
        // 対象でない項目・設備は、返さない
        observation({ itemKey: 'standbyHours', value: 4, observedAt: '2026-09-02T00:00:00.000Z' }),
        observation({
          equipmentId: SENSOR_ID,
          itemKey: 'temperatureCelsius',
          value: 20,
          observedAt: '2026-09-02T00:00:00.000Z',
        }),
      ]);

      const found = await repositories.observations.findLatestBefore(
        [ROBOT_ID, SENSOR_ID],
        ['harvestCount', 'operatingHours', 'travelStoppedHours'],
        new Date('2026-10-01T00:00:00.000Z'),
      );

      expect(
        found
          .map((item) => [item.equipmentId, item.itemKey, item.value, item.observedAt])
          .sort((left, right) => String(left[1]).localeCompare(String(right[1]))),
      ).toEqual([
        [ROBOT_ID, 'harvestCount', 9, '2026-09-02T00:00:00.000Z'],
        [ROBOT_ID, 'operatingHours', 1.5, '2026-09-02T00:00:00.000Z'],
      ]);
    });

    it('期間の直前の値: 手動入力と自動取り込みが混在していても、計測日時が最も新しいものを返す', async () => {
      const { repositories } = create();
      await repositories.observations.saveMany([
        observation({
          itemKey: 'harvestCount',
          value: 10,
          source: 'AUTO_IMPORT',
          observedAt: '2026-09-02T00:00:00.000Z',
        }),
        observation({
          itemKey: 'harvestCount',
          value: 12,
          source: 'MANUAL',
          observedAt: '2026-09-02T06:00:00.000Z',
        }),
      ]);

      const found = await repositories.observations.findLatestBefore(
        [ROBOT_ID],
        ['harvestCount'],
        new Date('2026-10-01T00:00:00.000Z'),
      );

      expect(found.map((item) => item.value)).toEqual([12]);
    });

    it('期間の直前の値: 対象がなければ、空を返す', async () => {
      const { repositories } = create();

      expect(
        await repositories.observations.findLatestBefore(
          [ROBOT_ID],
          ['harvestCount'],
          new Date('2026-10-01T00:00:00.000Z'),
        ),
      ).toEqual([]);
    });

    it.each([
      ['カテゴリ', { category: 'HARVEST' as const }, 2],
      ['項目', { itemKey: 'operatingHours' }, 1],
      ['取得元', { source: 'MANUAL' as const }, 1],
      ['設備', { equipmentIds: [SENSOR_ID] }, 1],
      ['期間（開始）', { from: new Date('2026-10-09T02:30:00.000Z') }, 2],
      ['期間（終了）', { to: new Date('2026-10-09T01:00:00.000Z') }, 1],
      ['論理削除を含める', { includeDeleted: true }, 7],
    ])('一覧: %s で絞り込める', async (_name, filter, expectedCount) => {
      const repositories = await seeded();

      const page = await repositories.observations.query(filter, { limit: 50 });

      expect(page.items).toHaveLength(expectedCount);
    });

    it('一覧: 期間の開始と終了が同じ日時なら、その日時の観測値だけを返す（両端を含む。計測単位の一覧が使う）', async () => {
      const repositories = await seeded();
      const instant = new Date('2026-10-09T02:00:00.000Z');

      const page = await repositories.observations.query(
        { from: instant, to: instant },
        { limit: 50 },
        { key: 'observedAt', direction: 'asc' },
      );

      // 2026-10-09T02:00 の観測値は、ロボットの 2 項目とセンサーの 1 項目。ほかの日時（01:00・02:30・02:40）は含まない
      expect(page.items.map((item) => item.itemKey).sort()).toEqual([
        'harvestCount',
        'operatingHours',
        'temperatureCelsius',
      ]);
      expect(page.items.every((item) => item.observedAt === '2026-10-09T02:00:00.000Z')).toBe(true);
    });

    it('一覧: 複数の項目（itemKeys）と、アプリ側の追加の条件（matches）で絞り込める', async () => {
      const repositories = await seeded();

      const byItems = await repositories.observations.query(
        { itemKeys: ['harvestCount', 'operatingHours'] },
        { limit: 50 },
      );
      const byPredicate = await repositories.observations.query(
        { matches: (item) => item.value === 21 },
        { limit: 50 },
      );
      const both = await repositories.observations.query(
        { itemKeys: ['harvestCount'], matches: (item) => item.value === 21 },
        { limit: 50 },
      );

      expect(new Set(byItems.items.map((item) => item.itemKey))).toEqual(
        new Set(['harvestCount', 'operatingHours']),
      );
      expect(byPredicate.items.map((item) => item.itemKey)).toEqual(['temperatureCelsius']);
      expect(both.items).toEqual([]);
    });

    it('一覧: 設備・項目・取得元（自動取り込み）・期間（終了を含む）・使える値（matches）で絞り、新しい順に 1 件だけ読める（保存の応答の「評価に使われるか」）', async () => {
      const repositories = await seeded();
      const equipmentId = toEquipmentId('ROBOT-CONTRACT');
      const sample = (observedAt: string, overrides: Partial<Parameters<typeof observation>[0]>) =>
        observation({ equipmentId, itemKey: 'harvestCount', value: 1, observedAt, ...overrides });
      await repositories.observations.saveMany([
        sample('2026-10-09T01:00:00.000Z', { value: 100 }),
        sample('2026-10-09T02:00:00.000Z', { value: 200 }),
        // 新しいが、使えない値（品質が有効でない・論理削除・手動入力・終了より後）
        sample('2026-10-09T02:10:00.000Z', { quality: 'INVALID' }),
        sample('2026-10-09T02:20:00.000Z', { isDeleted: true }),
        sample('2026-10-09T02:30:00.000Z', { source: 'MANUAL' }),
        sample('2026-10-09T03:30:00.000Z', {}),
        // 別の項目・別の設備
        sample('2026-10-09T02:40:00.000Z', { itemKey: 'operatingHours' }),
        observation({
          equipmentId: toEquipmentId('ROBOT-OTHER'),
          itemKey: 'harvestCount',
          value: 1,
          observedAt: '2026-10-09T02:50:00.000Z',
        }),
      ]);

      const page = await repositories.observations.query(
        {
          equipmentIds: [equipmentId],
          itemKey: 'harvestCount',
          source: 'AUTO_IMPORT',
          from: new Date('2026-10-08T03:00:00.000Z'),
          to: new Date('2026-10-09T03:00:00.000Z'),
          matches: (item) => item.quality === 'VALID',
        },
        { limit: 1 },
        { key: 'observedAt', direction: 'desc' },
      );

      expect(page.items.map((item) => [item.observedAt, item.value])).toEqual([
        ['2026-10-09T02:00:00.000Z', 200],
      ]);
    });

    it('一覧: 「問題あり」（有効でない: 欠損・遅延・不正）だけに絞り込める。計測日時の順・値の順のどちらでも。ほかの条件とも組み合わせられる（SC-09-3）', async () => {
      const repositories = await seeded();
      await repositories.observations.saveMany([
        observation({
          itemKey: 'harvestCount',
          value: null,
          quality: 'MISSING',
          observedAt: '2026-10-09T04:00:00.000Z',
        }),
        observation({
          itemKey: 'operatingHours',
          value: 5,
          quality: 'LATE',
          observedAt: '2026-10-09T04:10:00.000Z',
        }),
        observation({
          itemKey: 'failureCount',
          value: -1,
          quality: 'INVALID',
          source: 'MANUAL',
          observedAt: '2026-10-09T04:20:00.000Z',
        }),
        observation({
          equipmentId: SENSOR_ID,
          itemKey: 'temperatureCelsius',
          value: 99,
          quality: 'INVALID',
          observedAt: '2026-10-09T04:30:00.000Z',
        }),
        // 論理削除した問題ありは、含めない
        observation({
          itemKey: 'standbyHours',
          value: null,
          quality: 'MISSING',
          isDeleted: true,
          observedAt: '2026-10-09T04:40:00.000Z',
        }),
      ]);
      const qualities = (items: readonly { quality: string }[]) =>
        [...new Set(items.map((item) => item.quality))].sort();

      const byTime = await repositories.observations.query(
        { problemOnly: true },
        { limit: 50 },
        { key: 'observedAt', direction: 'asc' },
      );
      const byValue = await repositories.observations.query(
        { problemOnly: true },
        { limit: 50 },
        { key: 'value', direction: 'asc' },
      );
      const combined = await repositories.observations.query(
        { problemOnly: true, equipmentIds: [ROBOT_ID], source: 'MANUAL' },
        { limit: 50 },
      );
      const off = await repositories.observations.query({ problemOnly: false }, { limit: 50 });

      expect(byTime.items.map((item) => item.itemKey)).toEqual([
        'harvestCount',
        'operatingHours',
        'failureCount',
        'temperatureCelsius',
      ]);
      expect(qualities(byTime.items)).toEqual(['INVALID', 'LATE', 'MISSING']);
      expect(byValue.items.map((item) => item.itemKey).sort()).toEqual(
        byTime.items.map((item) => item.itemKey).sort(),
      );
      expect(combined.items.map((item) => item.itemKey)).toEqual(['failureCount']);
      // 指定しない（false）なら、絞らない（有効な 6 件 + 問題あり 4 件。論理削除を除く）
      expect(off.items).toHaveLength(10);
    });

    it('一覧: 計測日時・カテゴリ・値で並べ替えられる（既定は計測日時の新しい順）', async () => {
      const repositories = await seeded();
      const query = (key: 'observedAt' | 'category' | 'value', direction: 'asc' | 'desc') =>
        repositories.observations.query(
          { equipmentIds: [ROBOT_ID] },
          { limit: 50 },
          { key, direction },
        );

      const byDefault = await repositories.observations.query(
        { itemKey: 'harvestCount' },
        { limit: 50 },
      );
      const byValue = await query('value', 'desc');
      const byCategory = await query('category', 'asc');
      const byTime = await query('observedAt', 'asc');

      expect(byDefault.items.map((item) => item.value)).toEqual([1, 3]);
      expect(byValue.items[0]?.value).toBe(3);
      expect(byCategory.items[0]?.category).toBe('FAILURE');
      expect(byTime.items[0]?.observedAt).toBe('2026-10-09T01:00:00.000Z');
    });

    it('一覧: ページ分割し、次のページのカーソルを返す', async () => {
      const repositories = await seeded();

      const first = await repositories.observations.query({}, { limit: 4 });
      const second = await repositories.observations.query(
        {},
        { limit: 4, cursor: first.nextCursor ?? undefined },
      );

      expect(first.items).toHaveLength(4);
      expect(first.nextCursor).not.toBeNull();
      expect(second.items).toHaveLength(2);
      expect(second.nextCursor).toBeNull();
      expect(
        new Set(
          [...first.items, ...second.items].map(
            (item) => `${item.itemKey}${item.observedAt}${item.source}${item.equipmentId}`,
          ),
        ).size,
      ).toBe(6);
    });

    it('一覧: 不正なカーソルは、入力不正（VALIDATION_ERROR）にする', async () => {
      const repositories = await seeded();

      await expect(repositories.observations.query({}, { limit: 5, cursor: '!!' })).rejects.toThrow(
        AppError,
      );
      await expect(
        repositories.observations.query(
          {},
          { limit: 5, cursor: Buffer.from('-3').toString('base64url') },
        ),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('最終のデータ取得日時: 受信日時の最大（設備を指定すればその設備のみ）。1件もなければ null', async () => {
      const repositories = await seeded();
      const empty = create().repositories;

      expect(await repositories.observations.latestReceivedAt()).toEqual(
        new Date('2026-10-09T03:00:00.000Z'),
      );
      expect(await repositories.observations.latestReceivedAt([SENSOR_ID])).toEqual(
        new Date('2026-10-09T02:50:00.000Z'),
      );
      expect(await empty.observations.latestReceivedAt()).toBeNull();
    });

    it('設備ごとの最終の手動入力の日時: 手動入力（論理削除を除く）だけの、受信日時の最大。自動取り込みは含めない。なければ、含めない', async () => {
      const repositories = await seeded();
      await repositories.observations.saveMany([
        observation({
          itemKey: 'failureCount',
          value: 2,
          source: 'MANUAL',
          observedAt: '2026-10-09T02:35:00.000Z',
          receivedAt: '2026-10-09T02:36:00.000Z',
        }),
        observation({
          itemKey: 'failureCount',
          value: 3,
          source: 'MANUAL',
          observedAt: '2026-10-09T05:00:00.000Z',
          receivedAt: '2026-10-09T05:00:00.000Z',
          isDeleted: true,
        }),
      ]);

      const manual = await repositories.observations.receivedAtByEquipment([ROBOT_ID, SENSOR_ID], {
        manualOnly: true,
      });

      expect(Object.fromEntries(manual)).toEqual({
        [ROBOT_ID]: new Date('2026-10-09T02:36:00.000Z'),
      });
    });

    it('設備ごとの最終のデータ取得日時: データのある設備だけを返す。自動取り込みのみ（手動入力・論理削除を除く）と、全体を、選べる', async () => {
      const repositories = await seeded();

      const auto = await repositories.observations.receivedAtByEquipment(
        [ROBOT_ID, SENSOR_ID, FACILITY_ID],
        { autoImportOnly: true },
      );
      const all = await repositories.observations.receivedAtByEquipment([ROBOT_ID]);

      expect(Object.fromEntries(auto)).toEqual({
        [ROBOT_ID]: new Date('2026-10-09T02:40:00.000Z'),
        [SENSOR_ID]: new Date('2026-10-09T02:50:00.000Z'),
      });
      expect(Object.fromEntries(all)).toEqual({
        [ROBOT_ID]: new Date('2026-10-09T03:00:00.000Z'),
      });
      expect((await repositories.observations.receivedAtByEquipment([])).size).toBe(0);
      expect(
        (await create().repositories.observations.receivedAtByEquipment([ROBOT_ID])).size,
      ).toBe(0);
    });
  });

  it('評価結果: 評価の日時が古い結果は、新しい結果を上書きしない（同じ日時は上書きする。別の視点・期間は独立）', async () => {
    const { repositories } = create();
    const newer = evaluationResult({ status: 'ERROR', evaluatedAt: '2026-10-09T03:05:00.000Z' });
    const older = evaluationResult({ status: 'NORMAL', evaluatedAt: '2026-10-09T03:00:00.000Z' });
    await repositories.evaluations.saveLatest(newer);

    // 遅れて終わった古い評価（別の実行・Lambda）が、新しい結果を上書きしない
    await repositories.evaluations.saveLatest(older);
    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'SHORT', null))?.status,
    ).toBe('ERROR');
    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'SHORT', null))?.evaluatedAt,
    ).toBe('2026-10-09T03:05:00.000Z');

    // 同じ日時は、上書きする（再保存）。さらに新しい日時も、上書きする
    await repositories.evaluations.saveLatest({ ...newer, status: 'CAUTION' });
    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'SHORT', null))?.status,
    ).toBe('CAUTION');
    await repositories.evaluations.saveLatest(
      evaluationResult({ status: 'NORMAL', evaluatedAt: '2026-10-09T03:10:00.000Z' }),
    );
    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'SHORT', null))?.status,
    ).toBe('NORMAL');

    // 長期の結果は、別のキー（古い日時でも、まだなければ保存する）
    await repositories.evaluations.saveLatest(
      evaluationResult({ horizon: 'LONG', periodDays: 7, evaluatedAt: '2026-10-09T03:00:00.000Z' }),
    );
    expect(await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'LONG', 7)).toBeDefined();
  });

  it('評価結果: 悪い設備の名前（worstEquipmentName）を、保存・読み取りで往復する。項目がない以前の保存も、そのまま読める', async () => {
    const { repositories } = create();
    await repositories.evaluations.saveLatest(
      evaluationResult({ status: 'ERROR', worstEquipmentName: '収穫ロボット2' }),
    );
    await repositories.evaluations.saveLatest(
      evaluationResult({
        horizon: 'LONG',
        periodDays: 7,
        status: 'CAUTION',
        worstEquipmentName: null,
      }),
    );
    // 以前の保存: 項目がない（evaluationResult は、既定で項目を持たない）
    await repositories.evaluations.saveLatest(evaluationResult({ viewpointId: 'durability' }));

    const named = await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'SHORT', null);
    expect(named?.worstEquipmentName).toBe('収穫ロボット2');
    const unnamed = await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'LONG', 7);
    expect(unnamed?.worstEquipmentName).toBeNull();
    const before = await repositories.evaluations.getLatest(ROBOT_ID, 'durability', 'SHORT', null);
    expect(before?.status).toBe('NORMAL');
    expect(before?.worstEquipmentName ?? null).toBeNull();

    // 一覧（ダッシュボードが読む経路）でも、同じ
    const listed = await repositories.evaluations.listLatest(ROBOT_ID);
    expect(listed).toHaveLength(3);
    expect(listed.filter((item) => item.worstEquipmentName === '収穫ロボット2')).toHaveLength(1);
    expect(listed.filter((item) => (item.worstEquipmentName ?? null) === null)).toHaveLength(2);
  });

  it('評価結果: 古いデータで判定したか（basisStale）を、保存・読み取りで往復する（true・false）。項目がない以前の保存も、そのまま読める', async () => {
    const { repositories } = create();
    await repositories.evaluations.saveLatest(
      evaluationResult({ status: 'ERROR', basisStale: true }),
    );
    await repositories.evaluations.saveLatest(
      evaluationResult({ viewpointId: 'durability', basisStale: false }),
    );
    // 以前の保存: 項目がない（evaluationResult は、既定で項目を持たない）
    await repositories.evaluations.saveLatest(evaluationResult({ viewpointId: 'costEfficiency' }));

    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'SHORT', null))?.basisStale,
    ).toBe(true);
    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'durability', 'SHORT', null))?.basisStale,
    ).toBe(false);
    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'costEfficiency', 'SHORT', null))
        ?.basisStale,
    ).toBeUndefined();

    // 一覧（ダッシュボードが読む経路）でも、同じ
    const listed = await repositories.evaluations.listLatest(ROBOT_ID);
    expect(listed.filter((item) => item.basisStale === true)).toHaveLength(1);
    expect(listed.filter((item) => item.basisStale === false)).toHaveLength(1);
    expect(listed.filter((item) => item.basisStale === undefined)).toHaveLength(1);
  });

  it('評価結果: 観点・視点・期間ごとの最新を上書き保存し、状態の変化を記録できる', async () => {
    const { repositories } = create();
    await repositories.evaluations.saveLatest(evaluationResult());
    await repositories.evaluations.saveLatest(evaluationResult({ status: 'ERROR' }));
    await repositories.evaluations.saveLatest(evaluationResult({ horizon: 'LONG', periodDays: 7 }));

    expect(
      (await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'SHORT', null))?.status,
    ).toBe('ERROR');
    expect(await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'LONG', 7)).toBeDefined();
    expect(
      await repositories.evaluations.getLatest(ROBOT_ID, 'safety', 'LONG', 30),
    ).toBeUndefined();
    expect(await repositories.evaluations.listLatest(ROBOT_ID)).toHaveLength(2);
    expect(await repositories.evaluations.listLatest(SENSOR_ID)).toHaveLength(0);

    expect(await repositories.evaluations.getLastStatusChange(ROBOT_ID, 'safety')).toBeUndefined();
    await repositories.evaluations.appendStatusChange({
      equipmentId: ROBOT_ID,
      viewpointId: 'safety',
      status: 'CAUTION',
      changedAt: '2026-10-09T01:00:00.000Z',
    });
    await repositories.evaluations.appendStatusChange({
      equipmentId: ROBOT_ID,
      viewpointId: 'safety',
      status: 'ERROR',
      changedAt: '2026-10-09T02:00:00.000Z',
    });
    expect((await repositories.evaluations.getLastStatusChange(ROBOT_ID, 'safety'))?.status).toBe(
      'ERROR',
    );
    // 状態の変化の履歴は、古い順（評価の推移。FR-6.10）。観点・設備ごと
    expect(
      (await repositories.evaluations.listStatusChanges(ROBOT_ID, 'safety')).map(
        (entry) => entry.status,
      ),
    ).toEqual(['CAUTION', 'ERROR']);
    expect(await repositories.evaluations.listStatusChanges(ROBOT_ID, 'durability')).toEqual([]);
    expect(await repositories.evaluations.listStatusChanges(SENSOR_ID, 'safety')).toEqual([]);
  });

  it('評価の種類ごとのステータスの変化: 最終ステータスの変化とは別に、評価の種類ごとに、最後の変化と古い順の履歴を持つ（ADR-0033）', async () => {
    const { repositories } = create();
    const change = (
      horizon: 'SHORT' | 'LONG' | undefined,
      status: 'NORMAL' | 'CAUTION',
      at: string,
    ) =>
      repositories.evaluations.appendStatusChange({
        equipmentId: ROBOT_ID,
        viewpointId: 'harvestSpeed',
        ...(horizon === undefined ? {} : { horizon }),
        status,
        changedAt: at,
      });
    await change(undefined, 'CAUTION', '2026-10-09T01:00:00.000Z');
    await change('SHORT', 'CAUTION', '2026-10-09T01:00:00.000Z');
    await change('SHORT', 'NORMAL', '2026-10-09T01:05:00.000Z');
    await change('LONG', 'CAUTION', '2026-10-09T01:00:00.000Z');

    const statuses = async (horizon?: 'SHORT' | 'LONG') =>
      (await repositories.evaluations.listStatusChanges(ROBOT_ID, 'harvestSpeed', horizon)).map(
        (entry) => entry.status,
      );
    expect(await statuses()).toEqual(['CAUTION']);
    expect(await statuses('SHORT')).toEqual(['CAUTION', 'NORMAL']);
    expect(await statuses('LONG')).toEqual(['CAUTION']);
    expect(
      await repositories.evaluations.getLastStatusChange(ROBOT_ID, 'harvestSpeed', 'SHORT'),
    ).toMatchObject({ horizon: 'SHORT', status: 'NORMAL', changedAt: '2026-10-09T01:05:00.000Z' });
    expect(
      (await repositories.evaluations.getLastStatusChange(ROBOT_ID, 'harvestSpeed'))?.status,
    ).toBe('CAUTION');
    expect(
      await repositories.evaluations.getLastStatusChange(SENSOR_ID, 'harvestSpeed', 'SHORT'),
    ).toBeUndefined();
  });

  describe('日ごとの収穫数（ADR-0028 の D-4）', () => {
    const ROBOT_2_ID = toEquipmentId('ROBOT-T2');
    const record = (
      equipmentId: typeof ROBOT_ID,
      updatedAt: string,
      count: number,
      overrides: Partial<DailyHarvestRecord> = {},
    ): DailyHarvestRecord => ({
      equipmentId,
      days: [
        { date: '2026-10-08', count, source: 'AUTO_IMPORT' },
        { date: '2026-10-09', count: count + 1, source: 'MANUAL' },
      ],
      updatedAt,
      ...overrides,
    });

    it('保存・取得でき、保存のない設備は undefined（評価結果の一覧には、含まれない）', async () => {
      const { repositories } = create();
      expect(await repositories.evaluations.getDailyHarvest(ROBOT_ID)).toBeUndefined();

      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:00:00.000Z', 5),
      );

      expect(await repositories.evaluations.getDailyHarvest(ROBOT_ID)).toEqual(
        record(ROBOT_ID, '2026-10-09T03:00:00.000Z', 5),
      );
      expect(await repositories.evaluations.getDailyHarvest(SENSOR_ID)).toBeUndefined();
      // 評価結果の一覧は、日ごとの収穫数の項目を解釈しない（読み込めなくならない）
      expect(await repositories.evaluations.listLatest(ROBOT_ID)).toEqual([]);
    });

    it('更新日時が古い保存は、新しい保存を上書きしない。同じ日時・新しい日時は、上書きする', async () => {
      const { repositories } = create();
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:05:00.000Z', 50),
      );

      // 遅れて終わった古い書き込み（別の実行・Lambda）は、新しい値を上書きしない
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:00:00.000Z', 10),
      );
      expect((await repositories.evaluations.getDailyHarvest(ROBOT_ID))?.days[0]?.count).toBe(50);

      // 同じ日時は上書き（再保存）
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:05:00.000Z', 60),
      );
      expect((await repositories.evaluations.getDailyHarvest(ROBOT_ID))?.days[0]?.count).toBe(60);

      // 新しい日時は上書き。日が減っても（空でも）、そのまま置き換わる
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:10:00.000Z', 0, { days: [] }),
      );
      expect(await repositories.evaluations.getDailyHarvest(ROBOT_ID)).toEqual({
        equipmentId: ROBOT_ID,
        days: [],
        updatedAt: '2026-10-09T03:10:00.000Z',
      });
    });

    it('更新日時は、ミリ秒の違い（同じ秒の中）でも、時刻の順で比べる', async () => {
      const { repositories } = create();
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:00:00.500Z', 50),
      );

      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:00:00.000Z', 10),
      );

      expect((await repositories.evaluations.getDailyHarvest(ROBOT_ID))?.days[0]?.count).toBe(50);
    });

    it('一覧: 指定した設備のうち、保存のあるものだけを、指定した順に返す（重複・保存のない設備・空の指定も扱える）', async () => {
      const { repositories } = create();
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:00:00.000Z', 1),
      );
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_2_ID, '2026-10-09T03:00:00.000Z', 2),
      );

      const both = await repositories.evaluations.listDailyHarvest([
        ROBOT_2_ID,
        ROBOT_ID,
        ROBOT_ID,
      ]);
      const some = await repositories.evaluations.listDailyHarvest([SENSOR_ID, ROBOT_ID]);

      expect(both.map((item) => item.equipmentId)).toEqual([ROBOT_2_ID, ROBOT_ID]);
      expect(some.map((item) => item.equipmentId)).toEqual([ROBOT_ID]);
      expect(await repositories.evaluations.listDailyHarvest([])).toEqual([]);
      expect(await repositories.evaluations.listDailyHarvest([SENSOR_ID])).toEqual([]);
    });

    it('設備の削除（deleteByEquipment）で、その設備の項目も消える。ほかの設備は残る', async () => {
      const { repositories } = create();
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-09T03:00:00.000Z', 1),
      );
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_2_ID, '2026-10-09T03:00:00.000Z', 2),
      );

      await repositories.evaluations.deleteByEquipment(ROBOT_ID);

      expect(await repositories.evaluations.getDailyHarvest(ROBOT_ID)).toBeUndefined();
      expect(await repositories.evaluations.getDailyHarvest(ROBOT_2_ID)).toBeDefined();
      // 削除のあとに、古い更新日時で保存しても、保存できる（削除で、新しい日時の条件も消える）
      await repositories.evaluations.saveDailyHarvest(
        record(ROBOT_ID, '2026-10-01T00:00:00.000Z', 3),
      );
      expect((await repositories.evaluations.getDailyHarvest(ROBOT_ID))?.days[0]?.count).toBe(3);
    });
  });

  describe('通知', () => {
    async function seeded() {
      const { repositories } = create();
      await repositories.notifications.add(notification('n-1'));
      await repositories.notifications.add(
        notification('n-2', { kind: 'INGESTION_FAILURE', dedupKey: 'same' }),
      );
      await repositories.notifications.add(notification('n-3', { dedupKey: 'same' }));
      return repositories;
    }

    describe('重複抑制つきの追加（addUnlessSuppressed）', () => {
      const KEY = 'STATUS_CHANGE#dedupe-target';
      const at = (hour: number): string => `2026-10-09T0${hour}:00:00.000Z`;

      it('同じキーの最新が、抑制の開始時刻より新しければ、追加しない', async () => {
        const { repositories } = create();
        await repositories.notifications.add(
          notification('n-1', { dedupKey: KEY, createdAt: at(1) }),
        );

        const added = await repositories.notifications.addUnlessSuppressed(
          notification('n-2', { dedupKey: KEY, createdAt: at(2) }),
          new Date('2026-10-09T00:30:00.000Z'),
        );

        expect(added).toBe(false);
        expect((await repositories.notifications.findLatestByDedupKey(KEY))?.notificationId).toBe(
          'n-1',
        );
        expect(
          await repositories.notifications.get(NotificationIdSchema.parse('n-2')),
        ).toBeUndefined();
        expect(await repositories.notifications.unreadCount(USER)).toBe(1);
      });

      it('最新が、開始時刻と同じか古ければ追加し、最新が新しい通知になる', async () => {
        const { repositories } = create();
        await repositories.notifications.add(
          notification('n-1', { dedupKey: KEY, createdAt: at(1) }),
        );

        // 開始時刻と同じ時刻の通知は、抑制の窓の外（境界は、窓に含めない）
        const added = await repositories.notifications.addUnlessSuppressed(
          notification('n-2', { dedupKey: KEY, createdAt: at(2) }),
          new Date(at(1)),
        );

        expect(added).toBe(true);
        expect((await repositories.notifications.findLatestByDedupKey(KEY))?.notificationId).toBe(
          'n-2',
        );
        expect(await repositories.notifications.unreadCount(USER)).toBe(2);
      });

      it('同じキーが、まだない場合は、追加する', async () => {
        const { repositories } = create();

        const added = await repositories.notifications.addUnlessSuppressed(
          notification('n-1', { dedupKey: KEY, createdAt: at(1) }),
          new Date(at(0)),
        );

        expect(added).toBe(true);
        expect((await repositories.notifications.findLatestByDedupKey(KEY))?.notificationId).toBe(
          'n-1',
        );
      });

      it('同じキーを同時に追加しても、通知は 1 件だけ作られる', async () => {
        const { repositories } = create();
        const ids = ['n-1', 'n-2', 'n-3', 'n-4', 'n-5', 'n-6'];

        const results = await Promise.all(
          ids.map((id, index) =>
            repositories.notifications.addUnlessSuppressed(
              notification(id, { dedupKey: KEY, createdAt: at(index + 1) }),
              new Date(at(0)),
            ),
          ),
        );

        expect(results.filter(Boolean)).toHaveLength(1);
        expect(await repositories.notifications.unreadCount(USER)).toBe(1);
        const latest = await repositories.notifications.findLatestByDedupKey(KEY);
        const stored = await Promise.all(
          ids.map((id) => repositories.notifications.get(NotificationIdSchema.parse(id))),
        );
        expect(stored.filter((item) => item !== undefined)).toHaveLength(1);
        expect(stored.find((item) => item !== undefined)?.notificationId).toBe(
          latest?.notificationId,
        );
      });
    });

    it('取り込みの失敗の項目（通知の重複の抑制）を、重複抑制のキーごとに保存・読み出し・削除できる（空にすると削除）', async () => {
      const { repositories } = create();
      const key = 'INGESTION_FAILURE#robot';
      expect(await repositories.notifications.getIngestionFailureKeys(key)).toEqual([]);

      await repositories.notifications.setIngestionFailureKeys(key, [
        'EQUIPMENT:r1:理由A',
        'UNEXPECTED',
      ]);
      await repositories.notifications.setIngestionFailureKeys('INGESTION_STOPPED#robot', [
        'EQUIPMENT:r1',
      ]);

      expect(await repositories.notifications.getIngestionFailureKeys(key)).toEqual([
        'EQUIPMENT:r1:理由A',
        'UNEXPECTED',
      ]);
      expect(
        await repositories.notifications.getIngestionFailureKeys('INGESTION_STOPPED#robot'),
      ).toEqual(['EQUIPMENT:r1']);

      await repositories.notifications.setIngestionFailureKeys(key, ['UNEXPECTED']);
      expect(await repositories.notifications.getIngestionFailureKeys(key)).toEqual(['UNEXPECTED']);

      await repositories.notifications.setIngestionFailureKeys(key, []);
      expect(await repositories.notifications.getIngestionFailureKeys(key)).toEqual([]);
      expect(
        await repositories.notifications.getIngestionFailureKeys('INGESTION_STOPPED#robot'),
      ).toEqual(['EQUIPMENT:r1']);
    });

    describe('同時刻の通知の順序', () => {
      const SAME_TIME = '2026-10-09T01:00:00.000Z';

      it('作成日時が同じ通知は、通知 ID の降順に並ぶ（追加の順に依らない）', async () => {
        const { repositories } = create();
        for (const id of ['n-b', 'n-c', 'n-a']) {
          await repositories.notifications.add(notification(id, { createdAt: SAME_TIME }));
        }
        const page = await repositories.notifications.list(USER, {}, { limit: 10 });
        expect(page.items.map((entry) => entry.notification.notificationId)).toEqual([
          'n-c',
          'n-b',
          'n-a',
        ]);
      });

      it('重複抑制のキーの最新は、作成日時が同じなら、通知 ID が大きい方（追加の順に依らない）', async () => {
        const { repositories } = create();
        const KEY = 'STATUS_CHANGE#same-time';
        for (const id of ['n-b', 'n-c', 'n-a']) {
          await repositories.notifications.add(
            notification(id, { dedupKey: KEY, createdAt: SAME_TIME }),
          );
        }
        expect((await repositories.notifications.findLatestByDedupKey(KEY))?.notificationId).toBe(
          'n-c',
        );
      });
    });

    it('新しい順に一覧でき、種別・既読／未読で絞り込める。既読は利用者ごと', async () => {
      const repositories = await seeded();
      expect(
        await repositories.notifications.markRead(
          NotificationIdSchema.parse('n-1'),
          USER,
          new Date('2026-10-09T05:00:00Z'),
        ),
      ).toBe(true);

      const all = await repositories.notifications.list(USER, {}, { limit: 10 });
      const unread = await repositories.notifications.list(
        USER,
        { readState: 'UNREAD' },
        { limit: 10 },
      );
      const read = await repositories.notifications.list(
        USER,
        { readState: 'READ' },
        { limit: 10 },
      );
      const failures = await repositories.notifications.list(
        USER,
        { kind: 'INGESTION_FAILURE' },
        { limit: 10 },
      );
      const otherUserUnread = await repositories.notifications.list(
        OTHER_USER,
        { readState: 'UNREAD' },
        { limit: 10 },
      );

      expect(all.items.map((entry) => entry.notification.notificationId)).toEqual([
        'n-3',
        'n-2',
        'n-1',
      ]);
      expect(unread.items).toHaveLength(2);
      expect(read.items.map((entry) => entry.notification.notificationId)).toEqual(['n-1']);
      expect(failures.items).toHaveLength(1);
      expect(otherUserUnread.items).toHaveLength(3);
    });

    it('未読の件数は、利用者ごとに数える', async () => {
      const repositories = await seeded();
      await repositories.notifications.markRead(NotificationIdSchema.parse('n-1'), USER, TEST_NOW);
      await repositories.notifications.markRead(NotificationIdSchema.parse('n-1'), USER, TEST_NOW);

      expect(await repositories.notifications.unreadCount(USER)).toBe(2);
      expect(await repositories.notifications.unreadCount(OTHER_USER)).toBe(3);
    });

    it('存在しない通知を既読にすると false を返す', async () => {
      const repositories = await seeded();

      expect(
        await repositories.notifications.markRead(
          NotificationIdSchema.parse('none'),
          USER,
          TEST_NOW,
        ),
      ).toBe(false);
    });

    it('一括で既読にでき、絞り込みの範囲のみ既読にする', async () => {
      const repositories = await seeded();

      const failuresOnly = await repositories.notifications.markAllRead(
        USER,
        { kind: 'INGESTION_FAILURE' },
        TEST_NOW,
      );
      const rest = await repositories.notifications.markAllRead(USER, {}, TEST_NOW);
      const again = await repositories.notifications.markAllRead(USER, {}, TEST_NOW);

      expect(failuresOnly).toBe(1);
      expect(rest).toBe(2);
      expect(again).toBe(0);
      expect(await repositories.notifications.unreadCount(USER)).toBe(0);
    });

    it('一括既読は、until 以前（ちょうどを含む）に作成された通知だけを既読にする。範囲の未読の件数と一致する', async () => {
      const repositories = await seeded();
      const until = new Date('2026-10-09T02:00:00.000Z');

      const counted = await repositories.notifications.countUnread(USER, { until });
      const countedStatusChanges = await repositories.notifications.countUnread(USER, {
        kind: 'STATUS_CHANGE',
        until,
      });
      const marked = await repositories.notifications.markAllRead(USER, { until }, TEST_NOW);

      expect([counted, countedStatusChanges, marked]).toEqual([2, 1, 2]);
      // until より後の通知（n-3）は、未読のまま。ほかの利用者は、変わらない
      const unread = await repositories.notifications.list(
        USER,
        { readState: 'UNREAD' },
        { limit: 10 },
      );
      expect(unread.items.map((entry) => entry.notification.notificationId)).toEqual(['n-3']);
      expect(await repositories.notifications.unreadCount(USER)).toBe(1);
      expect(await repositories.notifications.unreadCount(OTHER_USER)).toBe(3);
      expect(await repositories.notifications.countUnread(USER, { until })).toBe(0);
    });

    it('範囲の未読の件数: 絞り込みなしは、すべての未読。既読だけの範囲（READ）は、0。通知一覧も until で絞れる', async () => {
      const repositories = await seeded();
      await repositories.notifications.markRead(NotificationIdSchema.parse('n-1'), USER, TEST_NOW);

      expect(await repositories.notifications.countUnread(USER, {})).toBe(2);
      expect(await repositories.notifications.countUnread(USER, { readState: 'READ' })).toBe(0);
      expect(
        await repositories.notifications.markAllRead(USER, { readState: 'READ' }, TEST_NOW),
      ).toBe(0);
      const upToSecond = await repositories.notifications.list(
        USER,
        { until: new Date('2026-10-09T02:00:00.000Z') },
        { limit: 10 },
      );
      expect(upToSecond.items.map((entry) => entry.notification.notificationId)).toEqual([
        'n-2',
        'n-1',
      ]);
    });

    describe('ハウスの補完と再集計（rebuildFacilityIndex。保守の移行コマンドが使う）', () => {
      const HOUSE_1 = toEquipmentId('HOUSE-1');
      const HOUSE_2 = toEquipmentId('HOUSE-2');
      const ROBOT_1 = toEquipmentId('ROBOT-1');
      const ROBOT_2 = toEquipmentId('ROBOT-2');
      const facilityOf = (item: Notification) =>
        item.equipmentId === ROBOT_1 ? HOUSE_1 : item.equipmentId === ROBOT_2 ? HOUSE_2 : undefined;

      /** ハウスのない通知 n-1・n-2（ハウス 1）、n-3（ハウス 2）、n-4（ハウスを求められない）。user-1 は n-1 を既読にしている。 */
      async function legacySeed() {
        const { repositories } = create();
        const { notifications } = repositories;
        await notifications.add(notification('n-1', { equipmentId: ROBOT_1 }));
        await notifications.add(notification('n-2', { equipmentId: ROBOT_1 }));
        await notifications.add(notification('n-3', { equipmentId: ROBOT_2 }));
        await notifications.add(
          notification('n-4', { equipmentId: toEquipmentId('GONE-ROBOT'), dedupKey: 'gone' }),
        );
        await notifications.markRead(NotificationIdSchema.parse('n-1'), USER, TEST_NOW);
        return notifications;
      }

      const unreadByHouse = async (notifications: Repositories['notifications']) => [
        await notifications.unreadCount(USER, [HOUSE_1]),
        await notifications.unreadCount(USER, [HOUSE_2]),
        await notifications.unreadCount(OTHER_USER, [HOUSE_1]),
        await notifications.unreadCount(OTHER_USER, [HOUSE_2]),
      ];

      it('ハウスのない通知にハウスを補い、ハウス別の未読の件数に反映する。求められない通知は、補わない', async () => {
        const notifications = await legacySeed();

        // 補う前は、ハウスで絞ると、どの通知も該当しない
        expect(await unreadByHouse(notifications)).toEqual([0, 0, 0, 0]);

        const result = await notifications.rebuildFacilityIndex({
          facilityOf,
          userIds: [USER, OTHER_USER],
          dryRun: false,
        });

        expect(result).toMatchObject({ notifications: 4, assigned: 3, facilities: 2, users: 2 });
        expect(await unreadByHouse(notifications)).toEqual([1, 1, 2, 1]);
        expect((await notifications.get(NotificationIdSchema.parse('n-3')))?.facilityId).toBe(
          HOUSE_2,
        );
        expect(
          (await notifications.get(NotificationIdSchema.parse('n-4')))?.facilityId,
        ).toBeUndefined();
      });

      it('dryRun: 書き込まず、補う件数と、確認した件数だけを返す', async () => {
        const notifications = await legacySeed();

        const result = await notifications.rebuildFacilityIndex({
          facilityOf,
          userIds: [USER, OTHER_USER],
          dryRun: true,
        });

        expect(result).toMatchObject({ notifications: 4, assigned: 3, facilities: 2, users: 2 });
        expect(await unreadByHouse(notifications)).toEqual([0, 0, 0, 0]);
        expect(
          (await notifications.get(NotificationIdSchema.parse('n-1')))?.facilityId,
        ).toBeUndefined();
      });

      it('2 回続けて実行しても同じ（2 回目は、補う通知がない）', async () => {
        const notifications = await legacySeed();
        const options = { facilityOf, userIds: [USER, OTHER_USER], dryRun: false };
        await notifications.rebuildFacilityIndex(options);
        const before = await unreadByHouse(notifications);

        const second = await notifications.rebuildFacilityIndex(options);

        expect(second).toMatchObject({ notifications: 4, assigned: 0, facilities: 2, users: 2 });
        expect(await unreadByHouse(notifications)).toEqual(before);
      });

      it('通知がない・利用者がいなくても動く（件数は 0）', async () => {
        const { repositories } = create();

        const empty = await repositories.notifications.rebuildFacilityIndex({
          facilityOf,
          userIds: [],
          dryRun: false,
        });
        expect(empty).toMatchObject({
          notifications: 0,
          assigned: 0,
          counters: 0,
          facilities: 0,
          users: 0,
        });

        const notifications = await legacySeed();
        const withoutUsers = await notifications.rebuildFacilityIndex({
          facilityOf,
          userIds: [],
          dryRun: false,
        });
        expect(withoutUsers).toMatchObject({ notifications: 4, assigned: 3, users: 0 });
      });
    });

    describe('閲覧範囲（ハウス）', () => {
      const HOUSE_1 = toEquipmentId('HOUSE-1');
      const HOUSE_2 = toEquipmentId('HOUSE-2');
      const ids = (page: { items: { notification: Notification }[] }) =>
        page.items.map((entry) => entry.notification.notificationId);

      /** n-1・n-3 はハウス 1、n-2 はハウス 2、n-4 はハウスなし（取り込みの失敗）。 */
      async function scoped() {
        const { repositories } = create();
        await repositories.notifications.add(notification('n-1', { facilityId: HOUSE_1 }));
        await repositories.notifications.add(notification('n-2', { facilityId: HOUSE_2 }));
        await repositories.notifications.add(notification('n-3', { facilityId: HOUSE_1 }));
        await repositories.notifications.add(
          notification('n-4', { kind: 'INGESTION_FAILURE', equipmentId: undefined, dedupKey: 'f' }),
        );
        return repositories.notifications;
      }

      it('一覧: 指定したハウスの通知だけ（ハウスなしの通知は含めない）。空の指定は何も返さない。指定なしは全部', async () => {
        const notifications = await scoped();
        const list = (facilityIds?: readonly (typeof HOUSE_1)[]) =>
          notifications.list(USER, facilityIds === undefined ? {} : { facilityIds }, { limit: 10 });

        expect(ids(await list([HOUSE_1]))).toEqual(['n-3', 'n-1']);
        expect(ids(await list([HOUSE_2]))).toEqual(['n-2']);
        expect(ids(await list([HOUSE_1, HOUSE_2]))).toEqual(['n-3', 'n-2', 'n-1']);
        expect(ids(await list([]))).toEqual([]);
        expect(ids(await list())).toEqual(['n-4', 'n-3', 'n-2', 'n-1']);
      });

      it('一覧: 設備を指定すると、その設備の通知だけ（設備のない通知は含めない）。種別・既読・ハウスの範囲と、組み合わせられる', async () => {
        const { repositories } = create();
        const robotA = toEquipmentId('ROBOT-A');
        const robotB = toEquipmentId('ROBOT-B');
        const add = (item: Notification) => repositories.notifications.add(item);
        await add(notification('n-1', { facilityId: HOUSE_1, equipmentId: robotA }));
        await add(notification('n-2', { facilityId: HOUSE_1, equipmentId: robotB }));
        await add(notification('n-3', { facilityId: HOUSE_2, equipmentId: robotA }));
        await add(
          notification('n-4', {
            kind: 'INGESTION_FAILURE',
            equipmentId: undefined,
            dedupKey: 'f',
          }),
        );
        const list = (filter: Parameters<typeof repositories.notifications.list>[1]) =>
          repositories.notifications.list(USER, filter, { limit: 10 });

        expect(ids(await list({ equipmentId: robotA }))).toEqual(['n-3', 'n-1']);
        expect(ids(await list({ equipmentId: robotB }))).toEqual(['n-2']);
        expect(ids(await list({ equipmentId: robotA, facilityIds: [HOUSE_1] }))).toEqual(['n-1']);
        expect(ids(await list({ equipmentId: robotA, kind: 'INGESTION_FAILURE' }))).toEqual([]);
        expect(ids(await list({ equipmentId: toEquipmentId('ROBOT-C') }))).toEqual([]);
        // ページ分割（1 件ずつ）でも、ほかの設備の通知を飛ばして、漏れなく返す
        const first = await repositories.notifications.list(
          USER,
          { equipmentId: robotA },
          { limit: 1 },
        );
        const second = await repositories.notifications.list(
          USER,
          { equipmentId: robotA },
          { limit: 1, cursor: first.nextCursor ?? undefined },
        );
        expect([ids(first), ids(second), second.nextCursor]).toEqual([['n-3'], ['n-1'], null]);
        // 設備を指定しないときは、今までどおり、すべて
        expect(ids(await list({}))).toEqual(['n-4', 'n-3', 'n-2', 'n-1']);
      });

      it('一覧: ページ分割（1 件ずつ）でも、範囲外の通知を飛ばして、範囲内の通知を、漏れなく返す', async () => {
        const notifications = await scoped();

        const first = await notifications.list(USER, { facilityIds: [HOUSE_1] }, { limit: 1 });
        const second = await notifications.list(
          USER,
          { facilityIds: [HOUSE_1] },
          { limit: 1, cursor: first.nextCursor ?? undefined },
        );

        expect([ids(first), ids(second), second.nextCursor]).toEqual([['n-3'], ['n-1'], null]);
      });

      it('未読の件数: ハウスごとのカウンターの合計。指定なしは、全体。既読にすると、そのハウスの分が減る。ほかの利用者は、変わらない', async () => {
        const notifications = await scoped();
        const unread = (user: typeof USER, facilityIds?: readonly (typeof HOUSE_1)[]) =>
          notifications.unreadCount(user, facilityIds);

        expect([
          await unread(USER, [HOUSE_1]),
          await unread(USER, [HOUSE_2]),
          await unread(USER, [HOUSE_1, HOUSE_2]),
          await unread(USER, []),
          await unread(USER),
        ]).toEqual([2, 1, 3, 0, 4]);

        await notifications.markRead(NotificationIdSchema.parse('n-1'), USER, TEST_NOW);
        // 同じ通知を、もう一度既読にしても、数え直さない
        await notifications.markRead(NotificationIdSchema.parse('n-1'), USER, TEST_NOW);

        expect([
          await unread(USER, [HOUSE_1]),
          await unread(USER, [HOUSE_2]),
          await unread(USER),
          await unread(OTHER_USER, [HOUSE_1]),
          await unread(OTHER_USER),
        ]).toEqual([1, 1, 3, 2, 4]);
      });

      it('範囲の未読の件数・一括既読: 指定したハウスの通知だけ（件数と、既読にした件数が一致する）。ほかのハウス・ハウスなしは、未読のまま', async () => {
        const notifications = await scoped();

        const counted = await notifications.countUnread(USER, { facilityIds: [HOUSE_2] });
        const marked = await notifications.markAllRead(USER, { facilityIds: [HOUSE_2] }, TEST_NOW);

        expect([counted, marked]).toEqual([1, 1]);
        expect(await notifications.countUnread(USER, { facilityIds: [HOUSE_2] })).toBe(0);
        expect(await notifications.unreadCount(USER, [HOUSE_2])).toBe(0);
        expect(await notifications.unreadCount(USER, [HOUSE_1])).toBe(2);
        expect(await notifications.unreadCount(USER)).toBe(3);
      });

      it('一括既読（範囲の指定なし）でも、ハウスごとのカウンターが合う', async () => {
        const notifications = await scoped();

        await notifications.markAllRead(USER, {}, TEST_NOW);

        expect([
          await notifications.unreadCount(USER, [HOUSE_1]),
          await notifications.unreadCount(USER, [HOUSE_2]),
          await notifications.unreadCount(USER),
          await notifications.unreadCount(OTHER_USER, [HOUSE_1]),
        ]).toEqual([0, 0, 0, 2]);
      });
    });

    it('同じ重複抑制のキーの、最新の通知を取得できる', async () => {
      const repositories = await seeded();

      expect((await repositories.notifications.findLatestByDedupKey('same'))?.notificationId).toBe(
        'n-3',
      );
      expect(await repositories.notifications.findLatestByDedupKey('none')).toBeUndefined();
      expect((await repositories.notifications.get(NotificationIdSchema.parse('n-2')))?.kind).toBe(
        'INGESTION_FAILURE',
      );
      expect(
        await repositories.notifications.get(NotificationIdSchema.parse('none')),
      ).toBeUndefined();
    });

    it('通知のメモ: 追記でき、通知ごとに、入力の古い順に取得できる。件数は、通知ごとに数える', async () => {
      const { repositories } = create();
      await repositories.notifications.add(notification('n-1'));
      await repositories.notifications.add(notification('n-2'));
      const memo = (id: string, notificationId: string, minute: number, body = `メモ ${id}`) => ({
        memoId: id,
        notificationId: NotificationIdSchema.parse(notificationId),
        enteredBy: USER,
        body,
        createdAt: `2026-10-09T10:0${String(minute)}:00.000Z`,
      });

      const MULTILINE_BODY = '清掃して復旧した' + String.fromCharCode(10) + '（2 行目）';
      // 追記の順と、日時の順を、一致させない（入力の古い順は、日時の順）
      await repositories.notifications.addMemo(memo('m-2', 'n-1', 5));
      await repositories.notifications.addMemo(memo('m-1', 'n-1', 0, MULTILINE_BODY));
      await repositories.notifications.addMemo(memo('m-3', 'n-2', 1));
      await repositories.notifications.addMemo({ ...memo('m-4', 'n-1', 5), enteredBy: OTHER_USER });

      const first = await repositories.notifications.listMemos(NotificationIdSchema.parse('n-1'));
      const counts = await repositories.notifications.memoCounts(
        ['n-1', 'n-2', 'n-3'].map((id) => NotificationIdSchema.parse(id)),
      );

      // 同じ日時は、メモの識別子の順。本文は、そのまま保存される（改行を含む）
      expect(first.map((item) => item.memoId)).toEqual(['m-1', 'm-2', 'm-4']);
      expect(first[0]).toEqual(memo('m-1', 'n-1', 0, MULTILINE_BODY));
      expect(first[2]?.enteredBy).toBe(OTHER_USER);
      expect(
        await repositories.notifications.listMemos(NotificationIdSchema.parse('n-none')),
      ).toEqual([]);
      expect([...counts]).toEqual([
        ['n-1', 3],
        ['n-2', 1],
        ['n-3', 0],
      ]);
      expect(await repositories.notifications.memoCounts([])).toEqual(new Map());
    });

    it('状態変化の通知の日時: 指定した日時より新しい状態変化の通知の、設備・観点・評価の種類・作成日時を、古い順に返す', async () => {
      const { repositories } = create();
      await repositories.notifications.add(notification('n-1'));
      await repositories.notifications.add(
        notification('n-2', { viewpointId: 'durability', equipmentId: SENSOR_ID }),
      );
      await repositories.notifications.add(
        notification('n-3', {
          kind: 'INGESTION_FAILURE',
          sourceId: 'robot',
          dedupKey: 'INGESTION_FAILURE#robot',
          viewpointId: undefined,
          equipmentId: undefined,
          status: undefined,
        }),
      );
      // 評価の種類を持つ通知（ADR-0033）。以前の通知（n-1・n-2）は、持たない
      await repositories.notifications.add(notification('n-4', { horizon: 'SHORT' }));

      const all = await repositories.notifications.listStatusChangeTimes(
        new Date('2026-10-09T00:00:00.000Z'),
      );
      const afterSecond = await repositories.notifications.listStatusChangeTimes(
        new Date('2026-10-09T02:00:00.000Z'),
      );

      // 取り込み失敗の通知（n-3）は含めない。古い順
      expect(all).toEqual([
        { equipmentId: ROBOT_ID, viewpointId: 'safety', createdAt: '2026-10-09T01:00:00.000Z' },
        {
          equipmentId: SENSOR_ID,
          viewpointId: 'durability',
          createdAt: '2026-10-09T02:00:00.000Z',
        },
        {
          equipmentId: ROBOT_ID,
          viewpointId: 'safety',
          horizon: 'SHORT',
          createdAt: '2026-10-09T04:00:00.000Z',
        },
      ]);
      expect(all[0]?.horizon).toBeUndefined();
      // 指定した日時ちょうどの通知は、含めない（より新しいもの）
      expect(afterSecond).toEqual([
        {
          equipmentId: ROBOT_ID,
          viewpointId: 'safety',
          horizon: 'SHORT',
          createdAt: '2026-10-09T04:00:00.000Z',
        },
      ]);
      expect(
        await repositories.notifications.listStatusChangeTimes(
          new Date('2026-10-10T00:00:00.000Z'),
        ),
      ).toEqual([]);
    });

    it('配信が未完了の通知: Web Push のまとめの状態が未完了（PENDING）の通知だけを返す', async () => {
      const { repositories } = create();
      const delivery = (result: 'PENDING' | 'SUCCESS' | 'FAILURE', attempts: number) => [
        { channel: 'WEB_PUSH' as const, result, attempts, updatedAt: '2026-10-09T00:00:00.000Z' },
      ];
      const perSubscription = (result: 'FAILURE' | 'ABANDONED') => [
        {
          subscriptionId: 's-1',
          result,
          attempts: 3,
          updatedAt: '2026-10-09T00:00:00.000Z',
        },
      ];
      await repositories.notifications.add(
        notification('n-1', { deliveries: delivery('PENDING', 0) }),
      );
      await repositories.notifications.add(
        notification('n-2', { deliveries: delivery('SUCCESS', 1) }),
      );
      // 購読ごとの状態を持たない失敗は、再送の対象ではないため、返さない
      await repositories.notifications.add(
        notification('n-3', { deliveries: delivery('FAILURE', 2) }),
      );
      // 断念して終了した失敗（購読ごとの状態がある）は、返さない
      await repositories.notifications.add(
        notification('n-4', {
          deliveries: delivery('FAILURE', 7),
          webPushDeliveries: perSubscription('ABANDONED'),
        }),
      );
      await repositories.notifications.add(notification('n-5', { deliveries: [] }));
      // 再送待ちの購読があり、まとめの状態が未完了の通知は、返す
      await repositories.notifications.add(
        notification('n-6', {
          deliveries: delivery('PENDING', 3),
          webPushDeliveries: perSubscription('FAILURE'),
        }),
      );

      const undelivered = await repositories.notifications.listUndelivered();
      await repositories.notifications.update(
        notification('n-1', { deliveries: delivery('SUCCESS', 1) }),
      );
      const afterUpdate = await repositories.notifications.listUndelivered();

      expect(undelivered.map((item) => item.notificationId).sort()).toEqual(['n-1', 'n-6']);
      expect(afterUpdate.map((item) => item.notificationId).sort()).toEqual(['n-6']);
      // 購読ごとの状態は、保存・取得できる
      expect(undelivered.find((item) => item.notificationId === 'n-6')?.webPushDeliveries).toEqual(
        perSubscription('FAILURE'),
      );
    });
  });

  it('取り込み: ファイルごとに、最新の版の記録だけを持つ。同じ識別子・同じハッシュを、取り込み済みとして判定できる', async () => {
    const { repositories } = create();
    const base = { sourceId: 'robot', fetchedAt: '2026-10-09T01:00:00.000Z', recordCount: 1 };
    await repositories.ingestion.recordFile({
      ...base,
      fileId: 'a.json',
      contentHash: 'h1',
      result: 'SUCCESS',
    });
    await repositories.ingestion.recordFile({
      ...base,
      fileId: 'bad.json',
      contentHash: 'h2',
      result: 'FAILURE',
    });

    expect(await repositories.ingestion.findIngestedFile('robot', 'a.json', 'h1')).toBeDefined();
    // 名前が違えば、内容が同じでも、別のファイル（取り込む。観測値は、同じ値なら保存しない〔D-08〕）
    expect(
      await repositories.ingestion.findIngestedFile('robot', 'copy.json', 'h1'),
    ).toBeUndefined();
    // 名前が同じでも、内容が変わっていれば、新しい版として取り込む
    expect(
      await repositories.ingestion.findIngestedFile('robot', 'a.json', 'h-new'),
    ).toBeUndefined();
    // 失敗したファイルも、同じ名前・同じ内容のときだけ、取り込み済み（失敗）として判定する
    expect(await repositories.ingestion.findIngestedFile('robot', 'bad.json', 'h2')).toBeDefined();
    expect(
      await repositories.ingestion.findIngestedFile('robot', 'other.json', 'h2'),
    ).toBeUndefined();
    expect(
      await repositories.ingestion.findIngestedFile('environment-sensor', 'a.json', 'h1'),
    ).toBeUndefined();

    // 新しい版を記録すると、前の版は上書きされる（ファイルごとに、最新の 1 件）
    await repositories.ingestion.recordFile({
      ...base,
      fileId: 'a.json',
      contentHash: 'h-new',
      result: 'SUCCESS',
    });
    expect(await repositories.ingestion.findIngestedFile('robot', 'a.json', 'h-new')).toBeDefined();
    expect(await repositories.ingestion.findIngestedFile('robot', 'a.json', 'h1')).toBeUndefined();
  });

  it('取り込みログ: 新しい順に一覧でき、取り込み元で絞り込める。設備ごとのログは、その取り込み元の絞り込みに含まれる', async () => {
    const { repositories } = create();
    const log = (
      logId: string,
      sourceId: string,
      startedAt: string,
      equipmentId?: typeof ROBOT_ID,
    ) => ({
      logId,
      sourceId,
      ...(equipmentId === undefined ? {} : { equipmentId }),
      startedAt,
      finishedAt: startedAt,
      result: 'SUCCESS' as const,
      filesProcessed: 1,
      recordCount: 1,
      rejectedCount: 0,
      attempts: 1,
    });
    // 設備ごとのログは、設備の一覧（設備ごとの最終の実行）から探す実装がある（DynamoDB）ため、先に最終の実行を記録する
    const started = new Date('2026-10-09T00:00:00.000Z');
    await repositories.ingestion.recordEquipmentRuns(
      [ROBOT_ID, SENSOR_ID].map((equipmentId) => ({
        equipmentId,
        startedAt: started,
        finishedAt: started,
        result: 'SUCCESS' as const,
        dataIngested: false,
      })),
    );
    await repositories.ingestion.addLog(log('l-1', 'robot', '2026-10-09T01:00:00.000Z'));
    await repositories.ingestion.addLog(log('l-2', 'robot', '2026-10-09T02:00:00.000Z', ROBOT_ID));
    await repositories.ingestion.addLog(
      log('l-3', 'environment-sensor', '2026-10-09T03:00:00.000Z', SENSOR_ID),
    );
    await repositories.ingestion.addLog(
      log('l-4', 'environment-sensor', '2026-10-09T04:00:00.000Z'),
    );

    const all = await repositories.ingestion.listLogs({}, { limit: 10 });
    const robot = await repositories.ingestion.listLogs({ sourceId: 'robot' }, { limit: 10 });

    expect(all.items.map((item) => item.logId)).toEqual(['l-4', 'l-3', 'l-2', 'l-1']);
    expect(all.items.map((item) => item.equipmentId)).toEqual([
      undefined,
      SENSOR_ID,
      ROBOT_ID,
      undefined,
    ]);
    expect(robot.items.map((item) => item.logId)).toEqual(['l-2', 'l-1']);
  });

  it('取り込みログ: 開始日時が同じログは、ログ ID の降順に並ぶ（全体・ハウス別とも。追加の順に依らない）', async () => {
    const { repositories } = create();
    const startedAt = '2026-10-09T01:00:00.000Z';
    for (const logId of ['l-b', 'l-c', 'l-a']) {
      await repositories.ingestion.addLog({
        logId,
        sourceId: 'robot',
        startedAt,
        finishedAt: startedAt,
        result: 'SUCCESS' as const,
        filesProcessed: 1,
        recordCount: 1,
        rejectedCount: 0,
        attempts: 1,
        facilities: [
          { facilityId: 'house-b', result: 'SUCCESS' as const, recordCount: 1 },
          { facilityId: 'house-a', result: 'SUCCESS' as const, recordCount: 1 },
        ],
      });
    }
    const all = await repositories.ingestion.listLogs({}, { limit: 10 });
    const facility = await repositories.ingestion.listFacilityLogs(['house-a', 'house-b'], {
      limit: 10,
    });
    expect(all.items.map((item) => item.logId)).toEqual(['l-c', 'l-b', 'l-a']);
    expect(facility.items.map((item) => `${item.logId}/${item.facilityId}`)).toEqual([
      'l-c/house-b',
      'l-c/house-a',
      'l-b/house-b',
      'l-b/house-a',
      'l-a/house-b',
      'l-a/house-a',
    ]);
  });

  it('取り込みログ: 設備・結果・期間で絞り込める。設備を指定すると、その設備のログと、指定した取り込み元の（設備に結びつかない）ログを返す。条件つきでも、ページを送れる', async () => {
    const { repositories } = create();
    const started = new Date('2026-10-09T00:00:00.000Z');
    await repositories.ingestion.recordEquipmentRuns(
      [ROBOT_ID, SENSOR_ID].map((equipmentId) => ({
        equipmentId,
        startedAt: started,
        finishedAt: started,
        result: 'SUCCESS' as const,
        dataIngested: false,
      })),
    );
    const log = (
      logId: string,
      startedAt: string,
      result: 'SUCCESS' | 'PARTIAL' | 'FAILURE',
      sourceId: string,
      equipmentId?: typeof ROBOT_ID,
    ) => ({
      logId,
      sourceId,
      ...(equipmentId === undefined ? {} : { equipmentId }),
      startedAt,
      finishedAt: startedAt,
      result,
      filesProcessed: 1,
      recordCount: 1,
      rejectedCount: 0,
      attempts: 1,
    });
    await repositories.ingestion.addLog(
      log('l-1', '2026-10-09T01:00:00.000Z', 'SUCCESS', 'robot', ROBOT_ID),
    );
    await repositories.ingestion.addLog(
      log('l-2', '2026-10-09T02:00:00.000Z', 'PARTIAL', 'robot', ROBOT_ID),
    );
    await repositories.ingestion.addLog(log('l-3', '2026-10-09T03:00:00.000Z', 'FAILURE', 'robot'));
    await repositories.ingestion.addLog(
      log('l-4', '2026-10-09T04:00:00.000Z', 'SUCCESS', 'environment-sensor', SENSOR_ID),
    );
    await repositories.ingestion.addLog(
      log('l-5', '2026-10-09T05:00:00.000Z', 'FAILURE', 'environment-sensor'),
    );
    await repositories.ingestion.addLog(
      log('l-6', '2026-10-09T06:00:00.000Z', 'FAILURE', 'robot', ROBOT_ID),
    );
    const ids = async (filter: Parameters<typeof repositories.ingestion.listLogs>[0]) =>
      (await repositories.ingestion.listLogs(filter, { limit: 20 })).items.map(
        (item) => item.logId,
      );

    // 設備: その設備のログ + 指定した取り込み元の、設備に結びつかないログ
    expect(await ids({ equipment: { equipmentId: ROBOT_ID, sourceId: 'robot' } })).toEqual([
      'l-6',
      'l-3',
      'l-2',
      'l-1',
    ]);
    // 取り込み元の指定がなければ（設備が削除済みなど）、その設備のログだけ
    expect(await ids({ equipment: { equipmentId: ROBOT_ID, sourceId: undefined } })).toEqual([
      'l-6',
      'l-2',
      'l-1',
    ]);
    expect(
      await ids({ equipment: { equipmentId: SENSOR_ID, sourceId: 'environment-sensor' } }),
    ).toEqual(['l-5', 'l-4']);
    // 結果: 成功は SUCCESS。失敗は、FAILURE と、一部成功（PARTIAL。取り込めなかったものがある）
    expect(await ids({ result: 'SUCCESS' })).toEqual(['l-4', 'l-1']);
    expect(await ids({ result: 'FAILURE' })).toEqual(['l-6', 'l-5', 'l-3', 'l-2']);
    // 期間（両端を含む）
    expect(
      await ids({
        from: new Date('2026-10-09T02:00:00.000Z'),
        to: new Date('2026-10-09T04:00:00.000Z'),
      }),
    ).toEqual(['l-4', 'l-3', 'l-2']);
    expect(await ids({ from: new Date('2026-10-09T05:00:00.000Z') })).toEqual(['l-6', 'l-5']);
    expect(await ids({ to: new Date('2026-10-09T01:00:00.000Z') })).toEqual(['l-1']);
    // 組み合わせ
    expect(
      await ids({
        equipment: { equipmentId: ROBOT_ID, sourceId: 'robot' },
        result: 'FAILURE',
        from: new Date('2026-10-09T02:00:00.000Z'),
      }),
    ).toEqual(['l-6', 'l-3', 'l-2']);
    // 取り込み元と設備の併用はしない（設備を指定すれば、取り込み元は、設備から決まる）が、取り込み元だけの指定も、条件と併用できる
    expect(await ids({ sourceId: 'robot', result: 'SUCCESS' })).toEqual(['l-1']);
    // 条件つきでも、ページを送れる
    const first = await repositories.ingestion.listLogs(
      { equipment: { equipmentId: ROBOT_ID, sourceId: 'robot' }, result: 'FAILURE' },
      { limit: 2 },
    );
    const second = await repositories.ingestion.listLogs(
      { equipment: { equipmentId: ROBOT_ID, sourceId: 'robot' }, result: 'FAILURE' },
      { limit: 2, cursor: first.nextCursor ?? undefined },
    );
    expect(first.items.map((item) => item.logId)).toEqual(['l-6', 'l-3']);
    expect(second.items.map((item) => item.logId)).toEqual(['l-2']);
    expect(second.nextCursor).toBeNull();
  });

  it('取り込み: 取り込み元の最終の開始日時を、記録・取得できる。古い日時で戻さない。ログの追加では、変わらない', async () => {
    const { repositories } = create();
    const t1 = new Date('2026-10-09T01:00:00.000Z');
    const t2 = new Date('2026-10-09T02:00:00.000Z');

    await repositories.ingestion.recordSourceStarted('robot', t2);
    await repositories.ingestion.recordSourceStarted('robot', t1);
    await repositories.ingestion.addLog({
      logId: 'l-1',
      sourceId: 'environment-sensor',
      startedAt: t2.toISOString(),
      finishedAt: t2.toISOString(),
      result: 'SUCCESS',
      filesProcessed: 1,
      recordCount: 1,
      rejectedCount: 0,
      attempts: 1,
    });

    expect(await repositories.ingestion.lastStartedAt('robot')).toEqual(t2);
    expect(await repositories.ingestion.lastStartedAt('environment-sensor')).toBeNull();
    expect(await repositories.ingestion.lastStartedAt('none')).toBeNull();
  });

  it('取り込み: 設備ごとの最終の実行（開始・終了・結果・最後の成功・最後にデータが取れた日時）を、上書きで 1 件ずつ記録・取得できる。新しい実行だけで更新し、空の指定は何もしない', async () => {
    const { repositories } = create();
    expect((await repositories.ingestion.listEquipmentRuns()).size).toBe(0);
    const at = (minute: number) => new Date(`2026-10-09T01:0${String(minute)}:00.000Z`);
    const run = (
      equipmentId: string,
      minute: number,
      result: 'SUCCESS' | 'PARTIAL' | 'FAILURE',
      dataIngested: boolean,
    ) => ({
      equipmentId,
      startedAt: at(minute),
      finishedAt: at(minute + 1),
      result,
      dataIngested,
    });

    await repositories.ingestion.recordEquipmentRuns([
      run('ROBOT-1', 1, 'SUCCESS', true),
      run('SENSOR-1', 1, 'FAILURE', false),
    ]);
    // 空振り（成功・データなし）: 開始・終了・結果は更新し、最後にデータが取れた日時は、そのまま
    await repositories.ingestion.recordEquipmentRuns([run('ROBOT-1', 3, 'SUCCESS', false)]);
    // 失敗: 結果は更新するが、最後の成功・最後にデータが取れた日時は、そのまま
    await repositories.ingestion.recordEquipmentRuns([run('ROBOT-1', 5, 'FAILURE', false)]);
    // 古い実行は、戻さない
    await repositories.ingestion.recordEquipmentRuns([run('ROBOT-1', 2, 'SUCCESS', true)]);
    await repositories.ingestion.recordEquipmentRuns([]);

    const states = await repositories.ingestion.listEquipmentRuns();
    expect(states.size).toBe(2);
    expect(states.get('ROBOT-1')).toEqual({
      startedAt: at(5),
      finishedAt: at(6),
      result: 'FAILURE',
      lastSucceededAt: at(4),
      lastDataAt: at(2),
    });
    expect(states.get('SENSOR-1')).toEqual({
      startedAt: at(1),
      finishedAt: at(2),
      result: 'FAILURE',
      lastSucceededAt: null,
      lastDataAt: null,
    });
  });

  describe('ハウス別のログ（一般ユーザーが、閲覧できるハウスの分だけを見る）', () => {
    const ingestionLog = (
      logId: string,
      startedAt: string,
      facilities?: { facilityId: string; result: 'SUCCESS' | 'FAILURE'; recordCount: number }[],
    ) => ({
      logId,
      sourceId: 'robot',
      startedAt,
      finishedAt: startedAt,
      result: 'SUCCESS' as const,
      filesProcessed: 1,
      recordCount: 3,
      rejectedCount: 0,
      attempts: 1,
      ...(facilities === undefined ? {} : { facilities }),
    });

    it('取り込みログ: ハウスごとの記録を、指定したハウスの分だけ、新しい順に返す。ハウスの記録がないログは、含めない', async () => {
      const { repositories } = create();
      await repositories.ingestion.addLog(
        ingestionLog('l-1', '2026-10-09T01:00:00.000Z', [
          { facilityId: 'house-a', result: 'SUCCESS', recordCount: 2 },
          { facilityId: 'house-b', result: 'FAILURE', recordCount: 0 },
        ]),
      );
      await repositories.ingestion.addLog(ingestionLog('l-2', '2026-10-09T02:00:00.000Z'));
      await repositories.ingestion.addLog(
        ingestionLog('l-3', '2026-10-09T03:00:00.000Z', [
          { facilityId: 'house-a', result: 'SUCCESS', recordCount: 1 },
        ]),
      );

      const onlyA = await repositories.ingestion.listFacilityLogs(['house-a'], { limit: 10 });
      const both = await repositories.ingestion.listFacilityLogs(['house-a', 'house-b'], {
        limit: 10,
      });
      const none = await repositories.ingestion.listFacilityLogs([], { limit: 10 });

      expect(onlyA.items).toEqual([
        {
          logId: 'l-3',
          facilityId: 'house-a',
          sourceId: 'robot',
          occurredAt: '2026-10-09T03:00:00.000Z',
          result: 'SUCCESS',
          recordCount: 1,
        },
        {
          logId: 'l-1',
          facilityId: 'house-a',
          sourceId: 'robot',
          occurredAt: '2026-10-09T01:00:00.000Z',
          result: 'SUCCESS',
          recordCount: 2,
        },
      ]);
      expect(both.items.map((item) => `${item.logId}/${item.facilityId}`)).toEqual([
        'l-3/house-a',
        'l-1/house-b',
        'l-1/house-a',
      ]);
      expect(none.items).toEqual([]);
      expect(none.nextCursor).toBeNull();
    });

    it('取り込みログ: ハウス別の一覧は、ページで続きを取れ、同じログの複数のハウスを、取りこぼさない', async () => {
      const { repositories } = create();
      await repositories.ingestion.addLog(
        ingestionLog('l-1', '2026-10-09T01:00:00.000Z', [
          { facilityId: 'house-a', result: 'SUCCESS', recordCount: 1 },
          { facilityId: 'house-b', result: 'SUCCESS', recordCount: 1 },
        ]),
      );
      await repositories.ingestion.addLog(
        ingestionLog('l-2', '2026-10-09T02:00:00.000Z', [
          { facilityId: 'house-a', result: 'SUCCESS', recordCount: 1 },
          { facilityId: 'house-b', result: 'SUCCESS', recordCount: 1 },
        ]),
      );

      const seen: string[] = [];
      let cursor: string | undefined;
      for (let index = 0; index < 10; index += 1) {
        const page = await repositories.ingestion.listFacilityLogs(['house-a', 'house-b'], {
          limit: 1,
          cursor,
        });
        seen.push(...page.items.map((item) => `${item.logId}/${item.facilityId}`));
        if (page.nextCursor === null) {
          break;
        }
        cursor = page.nextCursor;
      }

      expect(seen.sort()).toEqual(['l-1/house-a', 'l-1/house-b', 'l-2/house-a', 'l-2/house-b']);
    });

    it('取り込みログ: 全体のログ（管理者向け）は、ハウスごとの内訳を含めて、そのまま返す', async () => {
      const { repositories } = create();
      await repositories.ingestion.addLog(
        ingestionLog('l-1', '2026-10-09T01:00:00.000Z', [
          { facilityId: 'house-a', result: 'SUCCESS', recordCount: 2 },
        ]),
      );

      const all = await repositories.ingestion.listLogs({}, { limit: 10 });

      expect(all.items[0]?.facilities).toEqual([
        { facilityId: 'house-a', result: 'SUCCESS', recordCount: 2 },
      ]);
    });

    const federationLog = (
      logId: string,
      occurredAt: string,
      facilities?: { facilityId: string; itemCount: number }[],
    ) => ({
      logId,
      occurredAt,
      result: 'SENT' as const,
      itemCount: 5,
      ...(facilities === undefined ? {} : { facilities }),
    });

    it('連携ログ: ハウスごとの記録を、指定したハウスの分だけ、新しい順に返す。ハウスの記録がないログは、含めない', async () => {
      const { repositories } = create();
      await repositories.federation.addLog(
        federationLog('f-1', '2026-10-09T01:00:00.000Z', [
          { facilityId: 'house-a', itemCount: 2 },
          { facilityId: 'house-b', itemCount: 3 },
        ]),
      );
      await repositories.federation.addLog(federationLog('f-2', '2026-10-09T02:00:00.000Z'));
      await repositories.federation.addLog({
        ...federationLog('f-3', '2026-10-09T03:00:00.000Z', [
          { facilityId: 'house-a', itemCount: 1 },
        ]),
        result: 'HELD',
      });

      const onlyA = await repositories.federation.listFacilityLogs(['house-a'], { limit: 10 });
      const onlyB = await repositories.federation.listFacilityLogs(['house-b'], { limit: 10 });
      const none = await repositories.federation.listFacilityLogs([], { limit: 10 });

      expect(onlyA.items).toEqual([
        {
          logId: 'f-3',
          facilityId: 'house-a',
          occurredAt: '2026-10-09T03:00:00.000Z',
          result: 'HELD',
          itemCount: 1,
        },
        {
          logId: 'f-1',
          facilityId: 'house-a',
          occurredAt: '2026-10-09T01:00:00.000Z',
          result: 'SENT',
          itemCount: 2,
        },
      ]);
      expect(onlyB.items.map((item) => item.itemCount)).toEqual([3]);
      expect(none.items).toEqual([]);
    });
  });

  it('連携キュー: 次の試行の日時が来た、送信済みでない項目を、積んだ順に返す', async () => {
    const { repositories } = create();
    const item = (
      id: string,
      status: 'PENDING' | 'SENT' | 'FAILED' | 'HELD',
      nextAttemptAt: string,
      enqueuedAt: string,
    ) => ({
      federationItemId: id,
      targetType: 'EVALUATION' as const,
      targetRef: id,
      payload: {},
      status,
      attempts: 0,
      enqueuedAt,
      updatedAt: enqueuedAt,
      nextAttemptAt,
    });
    await repositories.federation.enqueue(
      item('f-2', 'PENDING', '2026-10-09T00:00:00.000Z', '2026-10-09T00:02:00.000Z'),
    );
    await repositories.federation.enqueue(
      item('f-1', 'HELD', '2026-10-09T00:00:00.000Z', '2026-10-09T00:01:00.000Z'),
    );
    await repositories.federation.enqueue(
      item('f-3', 'SENT', '2026-10-09T00:00:00.000Z', '2026-10-09T00:03:00.000Z'),
    );
    await repositories.federation.enqueue(
      item('f-4', 'FAILED', '2026-10-09T09:00:00.000Z', '2026-10-09T00:04:00.000Z'),
    );

    const due = await repositories.federation.listDue(new Date('2026-10-09T03:00:00.000Z'), 10);
    const limited = await repositories.federation.listDue(new Date('2026-10-09T03:00:00.000Z'), 1);
    await repositories.federation.update({
      ...item('f-2', 'SENT', '2026-10-09T00:00:00.000Z', '2026-10-09T00:02:00.000Z'),
    });

    expect(due.map((entry) => entry.federationItemId)).toEqual(['f-1', 'f-2']);
    expect(limited).toHaveLength(1);
    expect(await repositories.federation.countByStatus()).toEqual({
      PENDING: 0,
      SENT: 2,
      FAILED: 1,
      HELD: 1,
      EXPIRED: 0,
    });
  });

  it('連携キュー: 期限切れの項目は、送信の対象にも、戻す対象にも含めず、状態ごとの件数に数える', async () => {
    const { repositories } = create();
    const base = {
      targetType: 'EVALUATION' as const,
      payload: {},
      attempts: 1,
      updatedAt: '2026-10-09T00:00:00.000Z',
      nextAttemptAt: '2026-10-09T09:00:00.000Z',
    };
    await repositories.federation.enqueue({
      ...base,
      federationItemId: 'x-1',
      targetRef: 'x-1',
      status: 'HELD',
      enqueuedAt: '2026-10-09T00:01:00.000Z',
    });
    await repositories.federation.update({
      ...base,
      federationItemId: 'x-1',
      targetRef: 'x-1',
      status: 'EXPIRED',
      enqueuedAt: '2026-10-09T00:01:00.000Z',
    });
    const now = new Date('2026-10-09T12:00:00.000Z');

    expect(await repositories.federation.listDue(now, 10)).toEqual([]);
    expect(
      await repositories.federation.listWaiting(new Date('2026-10-09T03:00:00.000Z'), 10),
    ).toEqual([]);
    expect(await repositories.federation.countByStatus()).toEqual({
      PENDING: 0,
      SENT: 0,
      FAILED: 0,
      HELD: 0,
      EXPIRED: 1,
    });
  });

  it('連携キュー: 同じ項目の状態を、同時に別の状態へ更新しても、状態ごとの件数の合計が、項目数からずれない', async () => {
    const { repositories } = create();
    const base = {
      targetType: 'EVALUATION' as const,
      targetRef: 'c-1',
      payload: {},
      attempts: 0,
      enqueuedAt: '2026-10-09T00:01:00.000Z',
      updatedAt: '2026-10-09T00:01:00.000Z',
      nextAttemptAt: '2026-10-09T09:00:00.000Z',
      federationItemId: 'c-1',
    };
    await repositories.federation.enqueue({ ...base, status: 'HELD' });

    await Promise.all([
      repositories.federation.update({ ...base, status: 'SENT' }),
      repositories.federation.update({ ...base, status: 'FAILED' }),
    ]);

    const counts = await repositories.federation.countByStatus();
    expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(counts.HELD).toBe(0);
  });

  it('連携キュー: 同じ項目を、同時に積んでも、状態ごとの件数は、1 件分だけ増える', async () => {
    const { repositories } = create();
    const item = {
      federationItemId: 'c-2',
      targetType: 'EVALUATION' as const,
      targetRef: 'c-2',
      payload: {},
      status: 'PENDING' as const,
      attempts: 0,
      enqueuedAt: '2026-10-09T00:01:00.000Z',
      updatedAt: '2026-10-09T00:01:00.000Z',
      nextAttemptAt: '2026-10-09T09:00:00.000Z',
    };

    await Promise.all([
      repositories.federation.enqueue(item),
      repositories.federation.enqueue(item),
      repositories.federation.enqueue(item),
    ]);

    expect((await repositories.federation.countByStatus()).PENDING).toBe(1);
  });

  it('連携キュー: 次の試行の日時が先の、保留・失敗の項目だけを、積んだ順に返す（送信に成功した後に、すぐ送る対象）', async () => {
    const { repositories } = create();
    const item = (
      id: string,
      status: 'PENDING' | 'SENT' | 'FAILED' | 'HELD',
      nextAttemptAt: string,
      enqueuedAt: string,
    ) => ({
      federationItemId: id,
      targetType: 'EVALUATION' as const,
      targetRef: id,
      payload: {},
      status,
      attempts: 1,
      enqueuedAt,
      updatedAt: enqueuedAt,
      nextAttemptAt,
    });
    const future = '2026-10-09T09:00:00.000Z';
    const past = '2026-10-09T00:00:00.000Z';
    await repositories.federation.enqueue(item('w-3', 'HELD', future, '2026-10-09T00:03:00.000Z'));
    await repositories.federation.enqueue(
      item('w-1', 'FAILED', future, '2026-10-09T00:01:00.000Z'),
    );
    // 次の試行の日時が来ている（送信の対象）、送信済み、待機（積んだばかり）は、含めない
    await repositories.federation.enqueue(item('w-2', 'HELD', past, '2026-10-09T00:02:00.000Z'));
    await repositories.federation.enqueue(item('w-4', 'SENT', future, '2026-10-09T00:04:00.000Z'));
    await repositories.federation.enqueue(
      item('w-5', 'PENDING', future, '2026-10-09T00:05:00.000Z'),
    );
    const now = new Date('2026-10-09T03:00:00.000Z');

    const waiting = await repositories.federation.listWaiting(now, 10);
    const limited = await repositories.federation.listWaiting(now, 1);

    expect(waiting.map((entry) => entry.federationItemId)).toEqual(['w-1', 'w-3']);
    expect(limited.map((entry) => entry.federationItemId)).toEqual(['w-1']);
  });

  it('連携ログ: 新しい順に一覧できる', async () => {
    const { repositories } = create();
    await repositories.federation.addLog({
      logId: 'a',
      occurredAt: '2026-10-09T01:00:00.000Z',
      result: 'HELD',
      itemCount: 2,
    });
    await repositories.federation.addLog({
      logId: 'b',
      occurredAt: '2026-10-09T02:00:00.000Z',
      result: 'SENT',
      itemCount: 2,
    });

    const page = await repositories.federation.listLogs({ limit: 10 });

    expect(page.items.map((entry) => entry.logId)).toEqual(['b', 'a']);
  });

  it('変更履歴: 操作種別・変更者・期間で絞り込める（新しい順）', async () => {
    const { repositories } = create();
    const entry = (
      auditId: string,
      operation: 'CREATE' | 'UPDATE' | 'DELETE',
      actor: typeof USER,
      occurredAt: string,
    ) => ({
      auditId,
      operation,
      actor,
      occurredAt,
      targetType: 'manual-entry' as const,
      targetId: 'e-1',
    });
    await repositories.auditLogs.add(entry('a-1', 'CREATE', USER, '2026-10-09T01:00:00.000Z'));
    await repositories.auditLogs.add(
      entry('a-2', 'UPDATE', OTHER_USER, '2026-10-09T02:00:00.000Z'),
    );
    await repositories.auditLogs.add(entry('a-3', 'DELETE', USER, '2026-10-09T03:00:00.000Z'));

    const ids = async (filter: Parameters<Repositories['auditLogs']['list']>[0]) =>
      (await repositories.auditLogs.list(filter, { limit: 10 })).items.map((item) => item.auditId);

    expect(await ids({})).toEqual(['a-3', 'a-2', 'a-1']);
    expect(await ids({ operation: 'UPDATE' })).toEqual(['a-2']);
    expect(await ids({ actor: USER })).toEqual(['a-3', 'a-1']);
    expect(await ids({ targetType: 'manual-entry' })).toEqual(['a-3', 'a-2', 'a-1']);
    expect(await ids({ targetType: 'criteria' })).toEqual([]);
    expect(await ids({ targetType: 'manual-entry', targetId: 'e-1' })).toEqual([
      'a-3',
      'a-2',
      'a-1',
    ]);
    expect(await ids({ targetId: 'e-2' })).toEqual([]);
    expect(await ids({ direction: 'asc' })).toEqual(['a-1', 'a-2', 'a-3']);
    expect(await ids({ direction: 'desc' })).toEqual(['a-3', 'a-2', 'a-1']);
    expect(
      await ids({
        from: new Date('2026-10-09T02:00:00.000Z'),
        to: new Date('2026-10-09T02:30:00.000Z'),
      }),
    ).toEqual(['a-2']);
  });

  it('ユーザー: 保存・取得・一覧・削除できる', async () => {
    const { repositories } = create();
    const user = (userId: string) => ({
      userId: toUserId(userId),
      userName: userId,
      role: 'worker',
      passwordHash: 'scrypt$00$00',
      createdAt: '2026-10-09T00:00:00.000Z',
    });
    await repositories.users.save(user('b-user'));
    await repositories.users.save(user('a-user'));

    expect((await repositories.users.list()).map((item) => item.userId)).toEqual([
      'a-user',
      'b-user',
    ]);
    expect(await repositories.users.get(toUserId('a-user'))).toBeDefined();
    await repositories.users.delete(toUserId('a-user'));
    expect(await repositories.users.get(toUserId('a-user'))).toBeUndefined();
  });

  it('ユーザー: 「パスワードの変更が必要」の印（mustChangePassword）を、保存して、取得できる。印のない記録は、印なしのまま（既存のユーザー）', async () => {
    const { repositories } = create();
    const base = {
      userName: 'u',
      role: 'worker',
      passwordHash: 'scrypt$00$00',
      createdAt: '2026-10-09T00:00:00.000Z',
    };
    await repositories.users.save({
      ...base,
      userId: toUserId('flagged'),
      mustChangePassword: true,
    });
    await repositories.users.save({
      ...base,
      userId: toUserId('cleared'),
      mustChangePassword: false,
    });
    await repositories.users.save({ ...base, userId: toUserId('legacy') });

    expect((await repositories.users.get(toUserId('flagged')))?.mustChangePassword).toBe(true);
    expect((await repositories.users.get(toUserId('cleared')))?.mustChangePassword).toBe(false);
    expect((await repositories.users.get(toUserId('legacy')))?.mustChangePassword).toBeUndefined();
  });

  describe('ユーザー: 版つきの更新・削除（同時の更新との競合）', () => {
    const userOf = (userId: string, role = 'admin') => ({
      userId: toUserId(userId),
      userName: userId,
      role,
      passwordHash: 'scrypt$00$00',
      createdAt: '2026-10-09T00:00:00.000Z',
    });
    /** 2 人の管理者（版のない記録）を置く。 */
    async function seedAdmins(users: Repositories['users']) {
      await users.save(userOf('admin-a'));
      await users.save(userOf('admin-b'));
    }
    const A = toUserId('admin-a');
    const B = toUserId('admin-b');

    it('更新: 版が一致すれば、版を 1 増やして保存する（版のない記録は 0 から）。読み捨てる版は、渡した記録の version', async () => {
      const { repositories } = create();
      await seedAdmins(repositories.users);

      const first = await repositories.users.update({ ...userOf('admin-a'), userName: '1回目' }, 0);
      const second = await repositories.users.update(
        { ...first, userName: '2回目', version: 99 },
        1,
      );

      expect(first.version).toBe(1);
      expect(second.version).toBe(2);
      expect(await repositories.users.get(A)).toMatchObject({ userName: '2回目', version: 2 });
    });

    it('更新: 版が違う・記録がないときは、競合（ConcurrencyConflictError）で、何も書かない', async () => {
      const { repositories } = create();
      await seedAdmins(repositories.users);
      await repositories.users.update(userOf('admin-a'), 0);

      await expect(
        repositories.users.update({ ...userOf('admin-a'), userName: '古い版' }, 0),
      ).rejects.toBeInstanceOf(ConcurrencyConflictError);
      await expect(
        repositories.users.update({ ...userOf('nobody'), userName: '記録なし' }, 0),
      ).rejects.toBeInstanceOf(ConcurrencyConflictError);

      expect((await repositories.users.get(A))?.userName).toBe('admin-a');
      expect(await repositories.users.get(toUserId('nobody'))).toBeUndefined();
    });

    it('更新: 証人の版が違う・証人の記録がないときは、競合で、対象も書かない', async () => {
      const { repositories } = create();
      await seedAdmins(repositories.users);
      await repositories.users.update(userOf('admin-b'), 0);

      await expect(
        repositories.users.update({ ...userOf('admin-a'), role: 'general' }, 0, {
          userId: B,
          version: 0,
        }),
      ).rejects.toBeInstanceOf(ConcurrencyConflictError);
      await expect(
        repositories.users.update({ ...userOf('admin-a'), role: 'general' }, 0, {
          userId: toUserId('nobody'),
          version: 0,
        }),
      ).rejects.toBeInstanceOf(ConcurrencyConflictError);
      expect((await repositories.users.get(A))?.role).toBe('admin');

      await repositories.users.update({ ...userOf('admin-a'), role: 'general' }, 0, {
        userId: B,
        version: 1,
      });
      expect((await repositories.users.get(A))?.role).toBe('general');
    });

    it('削除: 版が一致すれば、消す。違う・記録がない・証人の版が違うときは、競合で、何も消さない', async () => {
      const { repositories } = create();
      await seedAdmins(repositories.users);
      await repositories.users.update(userOf('admin-b'), 0);

      await expect(repositories.users.remove(A, 1)).rejects.toBeInstanceOf(
        ConcurrencyConflictError,
      );
      await expect(
        repositories.users.remove(A, 0, { userId: B, version: 0 }),
      ).rejects.toBeInstanceOf(ConcurrencyConflictError);
      await expect(repositories.users.remove(toUserId('nobody'), 0)).rejects.toBeInstanceOf(
        ConcurrencyConflictError,
      );
      expect(await repositories.users.get(A)).toBeDefined();

      await repositories.users.remove(A, 0, { userId: B, version: 1 });
      expect(await repositories.users.get(A)).toBeUndefined();
    });

    it('同時の降格: 2 人の管理者が、互いを、証人にして、同時に降格すると、どちらか一方だけが成功する（管理者は 0 人にならない）', async () => {
      for (let round = 0; round < 5; round += 1) {
        const { repositories } = create();
        await seedAdmins(repositories.users);

        const results = await Promise.allSettled([
          repositories.users.update({ ...userOf('admin-b'), role: 'general' }, 0, {
            userId: A,
            version: 0,
          }),
          repositories.users.update({ ...userOf('admin-a'), role: 'general' }, 0, {
            userId: B,
            version: 0,
          }),
        ]);

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        const failure = results.find((result) => result.status === 'rejected');
        expect(failure?.reason).toBeInstanceOf(ConcurrencyConflictError);
        expect(
          (await repositories.users.list()).filter((user) => user.role === 'admin'),
        ).toHaveLength(1);
      }
    });

    it('同時の削除: 2 人の管理者が、互いを、証人にして、同時に削除すると、どちらか一方だけが成功する', async () => {
      for (let round = 0; round < 5; round += 1) {
        const { repositories } = create();
        await seedAdmins(repositories.users);

        const results = await Promise.allSettled([
          repositories.users.remove(B, 0, { userId: A, version: 0 }),
          repositories.users.remove(A, 0, { userId: B, version: 0 }),
        ]);

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(await repositories.users.list()).toHaveLength(1);
      }
    });

    it('同時の更新: 同じ版からの 2 つの更新は、どちらか一方だけが成功する（更新の消失を防ぐ）', async () => {
      const { repositories } = create();
      await seedAdmins(repositories.users);

      const results = await Promise.allSettled([
        repositories.users.update({ ...userOf('admin-a'), userName: '更新1' }, 0),
        repositories.users.update({ ...userOf('admin-a'), userName: '更新2' }, 0),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect((await repositories.users.get(A))?.version).toBe(1);
    });
  });

  it('ユーザー: recordLogin は、lastLoginAt だけを更新し、ほかの項目（ロールなど）は変えない', async () => {
    const { repositories } = create();
    const base = {
      userId: toUserId('login-user'),
      userName: 'u',
      role: 'worker',
      passwordHash: 'scrypt$00$00',
      createdAt: '2026-10-09T00:00:00.000Z',
      mustChangePassword: true,
    } as const;
    await repositories.users.save(base);

    await repositories.users.recordLogin(base.userId, '2026-10-10T01:02:03.000Z');

    expect(await repositories.users.get(base.userId)).toEqual({
      ...base,
      lastLoginAt: '2026-10-10T01:02:03.000Z',
    });
  });

  it('ユーザー: recordLogin は、存在しないユーザーを作らない（削除済みのユーザーを復活させない）', async () => {
    const { repositories } = create();

    await repositories.users.recordLogin(toUserId('missing-user'), '2026-10-10T01:02:03.000Z');

    expect(await repositories.users.get(toUserId('missing-user'))).toBeUndefined();
    expect(await repositories.users.list()).toEqual([]);
  });

  it('ユーザー: recordLogin は、版（version）を変えない。直後の版つきの更新は、読んだ版のまま成功する', async () => {
    const { repositories } = create();
    const base = {
      userId: toUserId('login-version-user'),
      userName: 'u',
      role: 'worker',
      passwordHash: 'scrypt$00$00',
      createdAt: '2026-10-09T00:00:00.000Z',
    } as const;
    await repositories.users.save(base);
    const updated = await repositories.users.update({ ...base, userName: 'v1' }, 0);
    expect(updated.version).toBe(1);

    await repositories.users.recordLogin(base.userId, '2026-10-10T01:02:03.000Z');

    expect((await repositories.users.get(base.userId))?.version).toBe(1);
    const next = await repositories.users.update({ ...updated, userName: 'v2' }, 1);
    expect(next.version).toBe(2);
  });

  it('閲覧の割り当て（ハウスごと）: 保存・取得・一覧・削除ができ、同じハウスは上書きする。ハウスの識別子の順に返す', async () => {
    const { repositories } = create();
    const record = (facilityId: string, userIds: string[]) => ({
      facilityId: toEquipmentId(facilityId),
      userIds: userIds.map((userId) => toUserId(userId)),
    });
    await repositories.facilityAccess.save(record('HOUSE-B', ['user-1']));
    await repositories.facilityAccess.save(record('HOUSE-A', ['user-1', 'user-2']));
    await repositories.facilityAccess.save(record('HOUSE-B', ['user-2']));

    expect(await repositories.facilityAccess.list()).toEqual([
      record('HOUSE-A', ['user-1', 'user-2']),
      record('HOUSE-B', ['user-2']),
    ]);
    expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-A'))).toEqual(
      record('HOUSE-A', ['user-1', 'user-2']),
    );
    expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-C'))).toBeUndefined();
    await repositories.facilityAccess.delete(toEquipmentId('HOUSE-A'));
    expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-A'))).toBeUndefined();
    expect((await repositories.facilityAccess.list()).map((item) => item.facilityId)).toEqual([
      'HOUSE-B',
    ]);
  });

  it('Web Push の購読: 有効なものだけ返し、無効化・利用者ごとの削除ができる', async () => {
    const { repositories } = create();
    const subscription = (subscriptionId: string, userId: typeof USER) => ({
      subscriptionId,
      userId,
      endpoint: `https://push.invalid/${subscriptionId}`,
      isActive: true,
      createdAt: '2026-10-09T00:00:00.000Z',
    });
    await repositories.pushSubscriptions.save(subscription('s-1', USER));
    await repositories.pushSubscriptions.save(subscription('s-2', USER));
    await repositories.pushSubscriptions.save(subscription('s-3', OTHER_USER));

    await repositories.pushSubscriptions.deactivate('s-1');
    await repositories.pushSubscriptions.deactivate('none');
    expect(
      (await repositories.pushSubscriptions.listActive()).map((item) => item.subscriptionId).sort(),
    ).toEqual(['s-2', 's-3']);
    await repositories.pushSubscriptions.deleteByUser(USER);
    expect(
      (await repositories.pushSubscriptions.listActive()).map((item) => item.subscriptionId),
    ).toEqual(['s-3']);
  });

  it('Web Push の購読: 利用者ごとに一覧でき（無効を含む）、識別子で削除できる。同じ識別子は上書きする', async () => {
    const { repositories } = create();
    const subscription = (subscriptionId: string, userId: typeof USER, endpoint: string) => ({
      subscriptionId,
      userId,
      endpoint,
      isActive: true,
      createdAt: '2026-10-09T00:00:00.000Z',
    });
    await repositories.pushSubscriptions.save(subscription('s-2', USER, 'https://push.invalid/a'));
    await repositories.pushSubscriptions.save(subscription('s-1', USER, 'https://push.invalid/b'));
    await repositories.pushSubscriptions.save(
      subscription('s-3', OTHER_USER, 'https://push.invalid/c'),
    );
    await repositories.pushSubscriptions.save(subscription('s-2', USER, 'https://push.invalid/a2'));
    await repositories.pushSubscriptions.deactivate('s-1');

    const own = await repositories.pushSubscriptions.listByUser(USER);
    await repositories.pushSubscriptions.delete('s-2');
    await repositories.pushSubscriptions.delete('none');

    expect(own.map((item) => item.subscriptionId)).toEqual(['s-1', 's-2']);
    expect(own[1]?.endpoint).toBe('https://push.invalid/a2');
    expect(own[0]?.isActive).toBe(false);
    expect(
      (await repositories.pushSubscriptions.listByUser(USER)).map((item) => item.subscriptionId),
    ).toEqual(['s-1']);
  });

  describe('手動入力（1回の入力）', () => {
    const entry = (entryId: string, overrides: Partial<ManualEntry> = {}): ManualEntry => ({
      entryId,
      equipmentId: ROBOT_ID,
      category: 'OPERABILITY',
      observedAt: '2026-10-09T01:00:00.000Z',
      items: { operationMinutes: 5 },
      enteredBy: USER,
      createdAt: '2026-10-09T01:00:00.000Z',
      updatedAt: '2026-10-09T01:00:00.000Z',
      isDeleted: false,
      ...overrides,
    });

    async function populated() {
      const subject = create();
      const { manualEntries } = subject.repositories;
      await manualEntries.save(entry('e-1'));
      await manualEntries.save(
        entry('e-2', {
          category: 'FAILURE',
          observedAt: '2026-10-09T02:00:00.000Z',
          enteredBy: OTHER_USER,
        }),
      );
      await manualEntries.save(
        entry('e-3', { equipmentId: SENSOR_ID, observedAt: '2026-10-09T03:00:00.000Z' }),
      );
      await manualEntries.save(entry('e-4', { isDeleted: true }));
      return subject.repositories;
    }

    const ids = async (
      repositories: Repositories,
      filter: Parameters<Repositories['manualEntries']['list']>[0],
      sort?: Parameters<Repositories['manualEntries']['list']>[2],
    ) =>
      (await repositories.manualEntries.list(filter, { limit: 10 }, sort)).items.map(
        (item) => item.entryId,
      );

    it('保存・取得でき、一覧は、論理削除を除き、計測日時の新しい順（既定）で返す。同じ識別子は上書きする', async () => {
      const repositories = await populated();
      await repositories.manualEntries.save(entry('e-1', { note: '修正後' }));

      expect(await ids(repositories, {})).toEqual(['e-3', 'e-2', 'e-1']);
      expect((await repositories.manualEntries.get('e-1'))?.note).toBe('修正後');
      expect((await repositories.manualEntries.get('e-4'))?.isDeleted).toBe(true);
      expect(await repositories.manualEntries.get('none')).toBeUndefined();
    });

    it('カテゴリ・設備・期間・アプリ側の条件（matches）で絞り込める', async () => {
      const repositories = await populated();

      expect(await ids(repositories, { category: 'FAILURE' })).toEqual(['e-2']);
      expect(await ids(repositories, { equipmentId: SENSOR_ID })).toEqual(['e-3']);
      expect(await ids(repositories, { from: new Date('2026-10-09T02:00:00.000Z') })).toEqual([
        'e-3',
        'e-2',
      ]);
      expect(await ids(repositories, { to: new Date('2026-10-09T02:00:00.000Z') })).toEqual([
        'e-2',
        'e-1',
      ]);
      expect(await ids(repositories, { matches: (item) => item.enteredBy === OTHER_USER })).toEqual(
        ['e-2'],
      );
    });

    it('計測日時・カテゴリ・入力者で並べ替えられる（同じ値は、計測日時の新しい順）', async () => {
      const repositories = await populated();

      expect(await ids(repositories, {}, { key: 'observedAt', direction: 'asc' })).toEqual([
        'e-1',
        'e-2',
        'e-3',
      ]);
      expect(await ids(repositories, {}, { key: 'category', direction: 'asc' })).toEqual([
        'e-2',
        'e-3',
        'e-1',
      ]);
      expect(await ids(repositories, {}, { key: 'category', direction: 'desc' })).toEqual([
        'e-3',
        'e-1',
        'e-2',
      ]);
      expect(await ids(repositories, {}, { key: 'enteredBy', direction: 'asc' })).toEqual([
        'e-3',
        'e-1',
        'e-2',
      ]);
    });

    it('ページ分割し、不正なカーソルは入力不正にする', async () => {
      const repositories = await populated();

      const first = await repositories.manualEntries.list({}, { limit: 2 });
      const second = await repositories.manualEntries.list(
        {},
        { limit: 2, cursor: first.nextCursor ?? undefined },
      );

      expect(first.items.map((item) => item.entryId)).toEqual(['e-3', 'e-2']);
      expect(second.items.map((item) => item.entryId)).toEqual(['e-1']);
      expect(second.nextCursor).toBeNull();
      await expect(
        repositories.manualEntries.list({}, { limit: 2, cursor: 'bad' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    describe('入力・観測値・連携キューの不可分な書き込み（commitWrite）', () => {
      const AT = '2026-10-09T01:00:00.000Z';
      const manualObservation = (entryId: string, itemKey: string, isDeleted = false) => ({
        ...observation({
          itemKey,
          value: 5,
          observedAt: AT,
          source: 'MANUAL',
          enteredBy: USER,
          isDeleted,
        }),
        manualEntryId: entryId,
      });
      const federationItem = (id: string): FederationItem => ({
        federationItemId: id,
        targetType: 'OBSERVATION',
        targetRef: `manual-entry#${id}`,
        payload: { entryId: id },
        status: 'PENDING',
        attempts: 0,
        enqueuedAt: AT,
        updatedAt: AT,
        nextAttemptAt: AT,
      });
      const lookup = (repositories: Repositories, itemKey = 'operationMinutes') =>
        repositories.observations.findByKey(ROBOT_ID, itemKey, AT, 'MANUAL');

      it('入力・観測値・連携キューの項目を、まとめて書く（連携の件数・最終の手動入力の日時・一覧にも反映する）', async () => {
        const { repositories } = create();

        await repositories.manualEntries.commitWrite({
          entry: entry('e-1', { observedAt: AT }),
          observations: [manualObservation('e-1', 'operationMinutes')],
          federationItems: [federationItem('f-1'), federationItem('f-2')],
        });

        expect((await repositories.manualEntries.get('e-1'))?.entryId).toBe('e-1');
        expect(await lookup(repositories)).toMatchObject({
          manualEntryId: 'e-1',
          isDeleted: false,
        });
        expect((await repositories.federation.countByStatus()).PENDING).toBe(2);
        expect(
          (
            await repositories.observations.findForEvaluation(
              [ROBOT_ID],
              new Date(AT),
              new Date(AT),
            )
          ).length,
        ).toBe(1);
        expect(
          await repositories.observations.latestReceivedAt([ROBOT_ID], { manualOnly: true }),
        ).not.toBeNull();
      });

      it('ほかの入力の、論理削除でない観測値と、一意キーが重なるときは、ManualEntryKeyConflictError で、何も書かない', async () => {
        const { repositories } = create();
        await repositories.manualEntries.commitWrite({
          entry: entry('e-1', { observedAt: AT }),
          observations: [manualObservation('e-1', 'operationMinutes')],
          federationItems: [federationItem('f-1')],
        });

        await expect(
          repositories.manualEntries.commitWrite({
            entry: entry('e-2', { observedAt: AT }),
            observations: [
              manualObservation('e-2', 'operationStepCount'),
              manualObservation('e-2', 'operationMinutes'),
            ],
            federationItems: [federationItem('f-2')],
          }),
        ).rejects.toBeInstanceOf(ManualEntryKeyConflictError);

        expect(await repositories.manualEntries.get('e-2')).toBeUndefined();
        expect(await lookup(repositories, 'operationStepCount')).toBeUndefined();
        expect(await lookup(repositories)).toMatchObject({ manualEntryId: 'e-1' });
        expect((await repositories.federation.countByStatus()).PENDING).toBe(1);
      });

      it('論理削除済みの観測値の一意キーは、別の入力が使える', async () => {
        const { repositories } = create();
        await repositories.manualEntries.commitWrite({
          entry: entry('e-1', { observedAt: AT, isDeleted: true }),
          observations: [manualObservation('e-1', 'operationMinutes', true)],
          federationItems: [],
        });

        await repositories.manualEntries.commitWrite({
          entry: entry('e-2', { observedAt: AT }),
          observations: [manualObservation('e-2', 'operationMinutes')],
          federationItems: [],
        });

        expect(await lookup(repositories)).toMatchObject({
          manualEntryId: 'e-2',
          isDeleted: false,
        });
      });

      it('修正: 同じ入力の、修正前（論理削除）と修正後の観測値が、同じ一意キーでも書ける（あとのものを残す）。計測日時を変えると、古い位置は論理削除し、新しい位置は有効にして、入力の位置も移る', async () => {
        const { repositories } = create();
        await repositories.manualEntries.commitWrite({
          entry: entry('e-1', { observedAt: AT }),
          observations: [manualObservation('e-1', 'operationMinutes')],
          federationItems: [],
        });

        await repositories.manualEntries.commitWrite({
          entry: entry('e-1', { observedAt: AT, note: '修正後' }),
          observations: [
            manualObservation('e-1', 'operationMinutes', true),
            { ...manualObservation('e-1', 'operationMinutes'), note: '修正後' },
          ],
          federationItems: [federationItem('f-1')],
        });
        const later = '2026-10-09T03:00:00.000Z';
        // 計測日時を変える修正: 古い位置の観測値を論理削除し、新しい位置の観測値を有効にする（同じ書き込みで）
        await repositories.manualEntries.commitWrite({
          entry: entry('e-1', { observedAt: later }),
          observations: [
            manualObservation('e-1', 'operationMinutes', true),
            {
              ...manualObservation('e-1', 'operationMinutes'),
              observedAt: later,
            },
          ],
          federationItems: [],
        });

        expect(await lookup(repositories)).toMatchObject({ isDeleted: true });
        expect(
          await repositories.observations.findByKey(ROBOT_ID, 'operationMinutes', later, 'MANUAL'),
        ).toMatchObject({ manualEntryId: 'e-1', isDeleted: false });
        const listed = await repositories.manualEntries.list({}, { limit: 10 });
        expect(listed.items.map((item) => [item.entryId, item.observedAt])).toEqual([
          ['e-1', later],
        ]);
      });
    });
  });

  it('設定: キーごとに値を保存・取得できる。未設定は undefined', async () => {
    const { repositories } = create();

    expect(await repositories.settings.get('a')).toBeUndefined();
    await repositories.settings.set('a', { nested: [1, 2] });
    expect(await repositories.settings.get('a')).toEqual({ nested: [1, 2] });
  });
});

describe('ファイル永続化', () => {
  function newFile(): string {
    return join(mkdtempSync(join(tmpdir(), 'smart-farm-persist-')), 'nested', 'store.json');
  }

  it('日ごとの収穫数を、再起動後も保持する。保存の条件（古い更新日時が負ける）も、読み込み後に働く', async () => {
    const filePath = newFile();
    const day = { date: '2026-10-09', count: 5, source: 'AUTO_IMPORT' } as const;
    const first = createLocalRepositories({ filePath });
    await first.repositories.evaluations.saveDailyHarvest({
      equipmentId: ROBOT_ID,
      days: [day],
      updatedAt: '2026-10-09T03:00:00.000Z',
    });
    first.store.flush();

    const second = createLocalRepositories({ filePath });
    second.store.load();

    expect(await second.repositories.evaluations.getDailyHarvest(ROBOT_ID)).toEqual({
      equipmentId: ROBOT_ID,
      days: [day],
      updatedAt: '2026-10-09T03:00:00.000Z',
    });
    await second.repositories.evaluations.saveDailyHarvest({
      equipmentId: ROBOT_ID,
      days: [],
      updatedAt: '2026-10-09T02:00:00.000Z',
    });
    expect((await second.repositories.evaluations.getDailyHarvest(ROBOT_ID))?.days).toHaveLength(1);
  });

  it('保存したデータを、再起動（新しいインスタンスの読み込み）後も保持する', async () => {
    const filePath = newFile();
    const first = createLocalRepositories({ filePath });
    const [facility] = equipmentSet();
    if (facility === undefined) {
      throw new Error('テストの前提');
    }
    await first.repositories.equipment.save(facility);
    await first.repositories.observations.saveMany([
      observation({ itemKey: 'harvestCount', value: 3 }),
    ]);
    await first.repositories.settings.set('k', 'v');
    first.store.flush();

    const second = createLocalRepositories({ filePath });
    second.store.load();

    expect(await second.repositories.equipment.list()).toHaveLength(1);
    expect((await second.repositories.observations.query({}, { limit: 10 })).items).toHaveLength(1);
    expect(await second.repositories.settings.get('k')).toBe('v');
    // 読み込み後に追加した観測値も、設備ごとの索引に反映される
    await second.repositories.observations.saveMany([
      observation({ itemKey: 'harvestCount', value: 4, observedAt: '2026-10-09T02:30:00.000Z' }),
    ]);
    expect(
      await second.repositories.observations.findForEvaluation(
        [ROBOT_ID],
        new Date('2026-10-09T00:00:00Z'),
        new Date('2026-10-09T04:00:00Z'),
      ),
    ).toHaveLength(2);
  });

  it('変更は、少し待ってからまとめてファイルへ書く', async () => {
    const filePath = newFile();
    const { repositories } = createLocalRepositories({ filePath, flushDelayMs: 10 });

    await repositories.settings.set('k', 'v');
    // 実際の待ち時間が処理の負荷で前後しても安定するよう、書かれるまで待つ
    await vi.waitFor(() => {
      expect(JSON.parse(readFileSync(filePath, 'utf8'))).toMatchObject({ version: 1 });
    });
  });

  it('ファイルがなければ、空の状態で始める', () => {
    const { store, repositories } = createLocalRepositories({ filePath: newFile() });

    store.load();

    return expect(repositories.equipment.list()).resolves.toEqual([]);
  });

  it('ファイルの内容がスキーマに合わなければ、読み込みを失敗させる（壊れたデータを使わない）', () => {
    const filePath = newFile();
    mkdirSync(dirname(filePath), { recursive: true });
    const { store } = createLocalRepositories({ filePath });
    writeFileSync(
      filePath,
      JSON.stringify({ version: 1, collections: { equipment: [{ equipmentId: 'X' }] } }),
    );

    expect(() => {
      store.load();
    }).toThrow();
  });

  it('リセットすると、すべてのデータを消す', async () => {
    const { repositories, store } = createLocalRepositories();
    await repositories.settings.set('k', 'v');

    store.clear();

    expect(await repositories.settings.get('k')).toBeUndefined();
  });

  it('同じ名前のコレクションを重複して登録できない', () => {
    const { store } = createLocalRepositories();

    expect(() => store.collection('equipment', z.string(), (value) => value)).toThrow('重複');
  });
});

describe.each(FACTORIES)('Repository の契約: 条件つき保存（$name）', ({ create }) => {
  describe('判断基準の条件つき保存・削除（版: CUSTOM-n）', () => {
    const criteriaOf = (version: string, label = 'a') => ({
      viewpointId: 'safety' as const,
      criteria: [
        {
          indicator: 'a',
          kind: 'UPPER' as const,
          thresholds: { cautionFrom: 1, errorFrom: 2 },
          label,
        },
      ],
      version,
      isDefault: false,
    });

    it('保存済みの記録がないことを期待して保存できる。すでにあれば、競合（409）で、書かない', async () => {
      const { repositories } = create();

      await repositories.criteria.saveIf(criteriaOf('CUSTOM-1'), undefined);
      await expect(
        repositories.criteria.saveIf(criteriaOf('CUSTOM-1', '後から'), undefined),
      ).rejects.toBeInstanceOf(ConcurrencyConflictError);

      expect(await repositories.criteria.get('safety')).toEqual(criteriaOf('CUSTOM-1'));
    });

    it('保存済みの版と一致するときだけ保存する。一致しなければ、競合（409）で、書かない', async () => {
      const { repositories } = create();
      await repositories.criteria.saveIf(criteriaOf('CUSTOM-1'), undefined);

      await repositories.criteria.saveIf(criteriaOf('CUSTOM-2', '更新'), 'CUSTOM-1');
      const stale = repositories.criteria.saveIf(criteriaOf('CUSTOM-2', '古い版'), 'CUSTOM-1');

      await expect(stale).rejects.toMatchObject({
        code: 'CONFLICT',
        message: '他の管理者が変更しました。読み込み直してください。',
      });
      expect(await repositories.criteria.get('safety')).toEqual(criteriaOf('CUSTOM-2', '更新'));
    });

    it('同じ版からの同時の保存は、片方だけが成功する', async () => {
      const { repositories } = create();
      await repositories.criteria.saveIf(criteriaOf('CUSTOM-1'), undefined);

      const results = await Promise.allSettled(
        ['A', 'B', 'C'].map((label) =>
          repositories.criteria.saveIf(criteriaOf('CUSTOM-2', label), 'CUSTOM-1'),
        ),
      );

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(2);
    });

    it('記録がないことを期待した同時の保存も、片方だけが成功する', async () => {
      const { repositories } = create();

      const results = await Promise.allSettled(
        ['A', 'B'].map((label) =>
          repositories.criteria.saveIf(criteriaOf('CUSTOM-1', label), undefined),
        ),
      );

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    });

    it('削除: 保存済みの版と一致するときだけ削除する。一致しなければ、競合で、残す', async () => {
      const { repositories } = create();
      await repositories.criteria.saveIf(criteriaOf('CUSTOM-1'), undefined);

      await expect(repositories.criteria.deleteIf('safety', 'CUSTOM-0')).rejects.toBeInstanceOf(
        ConcurrencyConflictError,
      );
      expect(await repositories.criteria.get('safety')).toBeDefined();
      await repositories.criteria.deleteIf('safety', 'CUSTOM-1');

      expect(await repositories.criteria.get('safety')).toBeUndefined();
    });

    it('削除: 記録がないことを期待するときは、記録がなければ何もしない。あれば、競合で、残す', async () => {
      const { repositories } = create();

      await repositories.criteria.deleteIf('safety', undefined);
      await repositories.criteria.saveIf(criteriaOf('CUSTOM-1'), undefined);
      await expect(repositories.criteria.deleteIf('safety', undefined)).rejects.toBeInstanceOf(
        ConcurrencyConflictError,
      );

      expect(await repositories.criteria.get('safety')).toBeDefined();
    });

    it('削除: 記録がない（削除済み）のに、版を指定すると、競合', async () => {
      const { repositories } = create();

      await expect(repositories.criteria.deleteIf('safety', 'CUSTOM-1')).rejects.toBeInstanceOf(
        ConcurrencyConflictError,
      );
    });

    it('同じ版からの同時の「削除」と「保存」は、片方だけが成功する', async () => {
      const { repositories } = create();
      await repositories.criteria.saveIf(criteriaOf('CUSTOM-1'), undefined);

      const results = await Promise.allSettled([
        repositories.criteria.deleteIf('safety', 'CUSTOM-1'),
        repositories.criteria.saveIf(criteriaOf('CUSTOM-2'), 'CUSTOM-1'),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    });
  });

  describe('閲覧の割り当ての条件つき保存（版）', () => {
    const record = (userIds: string[]) => ({
      facilityId: toEquipmentId('HOUSE-A'),
      userIds: userIds.map((userId) => toUserId(userId)),
    });

    it('記録がない（版 0）ときに保存でき、版は 1 になる。続けて、読んだ版で保存すると、版が進む', async () => {
      const { repositories } = create();

      await repositories.facilityAccess.saveIf(record(['user-1']), 0);
      expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-A'))).toEqual({
        ...record(['user-1']),
        version: 1,
      });
      await repositories.facilityAccess.saveIf(record(['user-2']), 1);

      expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-A'))).toEqual({
        ...record(['user-2']),
        version: 2,
      });
    });

    it('版のない既存の記録は、版 0 として扱う（移行不要）', async () => {
      const { repositories } = create();
      await repositories.facilityAccess.save(record(['user-1']));

      await repositories.facilityAccess.saveIf(record(['user-2']), 0);

      expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-A'))).toMatchObject({
        userIds: ['user-2'],
        version: 1,
      });
    });

    it('版が合わなければ、競合（409）で、書かない。引数の記録の version は無視する', async () => {
      const { repositories } = create();
      await repositories.facilityAccess.saveIf(record(['user-1']), 0);

      await expect(
        repositories.facilityAccess.saveIf({ ...record(['user-2']), version: 99 }, 0),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      await expect(
        repositories.facilityAccess.saveIf(record(['user-2']), 2),
      ).rejects.toBeInstanceOf(ConcurrencyConflictError);

      expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-A'))).toMatchObject({
        userIds: ['user-1'],
        version: 1,
      });
    });

    it('同じ版からの同時の保存は、片方だけが成功する（記録がないときも、版のない既存の記録のときも）', async () => {
      const { repositories } = create();
      const settled = (labels: string[]) =>
        Promise.allSettled(
          labels.map((label) => repositories.facilityAccess.saveIf(record([label]), 0)),
        );

      const fromEmpty = await settled(['user-1', 'user-2', 'user-3']);
      await repositories.facilityAccess.delete(toEquipmentId('HOUSE-A'));
      await repositories.facilityAccess.save(record(['legacy']));
      const fromLegacy = await settled(['user-1', 'user-2', 'user-3']);

      for (const results of [fromEmpty, fromLegacy]) {
        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      }
      expect(await repositories.facilityAccess.get(toEquipmentId('HOUSE-A'))).toMatchObject({
        version: 1,
      });
    });
  });
});
