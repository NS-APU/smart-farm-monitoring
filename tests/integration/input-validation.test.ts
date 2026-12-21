/** 入力検証の統一（期間の前後関係・観点 ID・ステータスのコード値）の結合テスト。Hono アプリ（app.request）から呼ぶ。 */

import { describe, expect, it } from 'vitest';
import { DATE_RANGE_REVERSED_MESSAGE } from '../../src/shared/date-range.ts';
import { ErrorResponseSchema } from '../../src/shared/schemas/api.ts';
import { equipmentSet } from '../support/builders.ts';
import { createTestContext } from '../support/test-context.ts';

const EARLIER = '2026-10-01T00:00:00.000Z';
const LATER = '2026-10-02T00:00:00.000Z';

async function setup() {
  const context = await createTestContext();
  for (const equipment of equipmentSet()) {
    await context.container.repositories.equipment.save(equipment);
  }
  return context;
}

type Context = Awaited<ReturnType<typeof setup>>;

async function errorOf(context: Context, method: string, path: string, body?: unknown) {
  const response = await context.request(path, {
    method,
    ...(body === undefined ? {} : { body }),
  });
  const parsed = ErrorResponseSchema.safeParse(await response.clone().json());
  return { status: response.status, error: parsed.success ? parsed.data.error : undefined };
}

describe('期間の前後関係（from ≦ to）', () => {
  it.each([
    ['観測値の一覧', '/observations'],
    ['計測ごとの一覧', '/observations/measurements'],
    ['手動入力の一覧', '/manual-entries'],
    ['変更履歴', '/audit-logs'],
    ['取り込みのログ', '/ingestion/logs'],
  ])(
    '%s: 開始が終了より後なら 400。from・to のパスつきで、日本語のメッセージ',
    async (_name, path) => {
      const context = await setup();

      const { status, error } = await errorOf(
        context,
        'GET',
        `${path}?from=${LATER}&to=${EARLIER}`,
      );

      expect(status).toBe(400);
      expect(error?.code).toBe('VALIDATION_ERROR');
      expect(error?.fields?.map((field) => [field.name, field.message])).toEqual([
        ['from', DATE_RANGE_REVERSED_MESSAGE],
        ['to', DATE_RANGE_REVERSED_MESSAGE],
      ]);
    },
  );

  it.each([
    ['観測値の一覧', '/observations'],
    ['計測ごとの一覧', '/observations/measurements'],
    ['手動入力の一覧', '/manual-entries'],
    ['変更履歴', '/audit-logs'],
    ['取り込みのログ', '/ingestion/logs'],
  ])('%s: 開始 ＝ 終了、片方だけの指定は、受け付ける', async (_name, path) => {
    const context = await setup();

    for (const query of [`from=${EARLIER}&to=${EARLIER}`, `from=${LATER}`, `to=${EARLIER}`]) {
      expect((await context.request(`${path}?${query}`)).status).toBe(200);
    }
  });

  it('期間が必須の操作（並べ替え）で、開始が終了より後なら、期間の上限（31 日）より先に、前後関係を 1 回だけ指摘する', async () => {
    const context = await setup();

    const { status, error } = await errorOf(
      context,
      'GET',
      `/observations?sort=value&from=2026-12-01T00:00:00.000Z&to=${EARLIER}`,
    );

    expect(status).toBe(400);
    expect(error?.fields?.map((field) => field.name)).toEqual(['from', 'to']);
    expect(error?.fields?.every((field) => field.message === DATE_RANGE_REVERSED_MESSAGE)).toBe(
      true,
    );
  });
});

describe('観点 ID（観点の詳細・推移）', () => {
  it.each(['/viewpoints/unknown-viewpoint', '/viewpoints/unknown-viewpoint/series'])(
    '%s: 未知の観点は、設備の指定より先に、404（観点が見つかりません。）',
    async (path) => {
      const context = await setup();

      const { status, error } = await errorOf(context, 'GET', `${path}?equipmentId=NOT-EXIST`);

      expect(status).toBe(404);
      expect(error?.message).toBe('観点が見つかりません。');
    },
  );
});

describe('ステータスのコード値（パスのパラメータ）', () => {
  it.each([
    ['小文字', 'stopped'],
    ['数字で始まる', '1STOPPED'],
    ['101 文字', 'A'.repeat(101)],
  ])('PUT・DELETE /status-codes/:code: 形式が違う（%s）なら 400', async (_name, code) => {
    const context = await setup();

    const put = await errorOf(context, 'PUT', `/status-codes/${code}`, {
      name: '停止',
      category: 'NORMAL',
    });
    const del = await errorOf(context, 'DELETE', `/status-codes/${code}`);

    expect(put.status).toBe(400);
    expect(put.error?.code).toBe('VALIDATION_ERROR');
    expect(del.status).toBe(400);
    expect(del.error?.code).toBe('VALIDATION_ERROR');
    expect(put.error?.fields?.map((field) => field.name)).toEqual(['code']);
    expect(del.error?.fields?.map((field) => field.name)).toEqual(['code']);
  });

  it('形式が正しい未登録のコード値は、これまでどおり 404', async () => {
    const context = await setup();

    expect((await errorOf(context, 'DELETE', '/status-codes/NO_SUCH_CODE')).status).toBe(404);
  });
});
