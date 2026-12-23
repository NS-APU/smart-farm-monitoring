/**
 * 判断基準の編集の結合テスト（Hono アプリを `app.request` で呼び出す。UC-19）。
 */

import { describe, expect, it } from 'vitest';
import { AuditLogListResponseSchema } from '@smart-farm/shared/schemas/audit';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { ViewpointCriteriaSchema } from '@smart-farm/shared/schemas/criteria';
import { observation, SENSOR_ID } from '../support/builders.ts';
import { send } from '../support/send.ts';
import { errorOf, withEquipment, type TestContext } from '../support/test-context.ts';

describe('判断基準の編集（UC-19。GET・PUT・POST reset /viewpoints/{id}/criteria）', () => {
  const temperature = (overrides: Record<string, number> = {}) => ({
    indicator: 'temperatureCelsius',
    kind: 'RANGE',
    thresholds: { errorLower: 0, normalLower: 10, normalUpper: 25, errorUpper: 35, ...overrides },
    label: '温度（変更後）',
  });
  const environment = (overrides: Record<string, number> = {}) => [
    temperature(overrides),
    {
      indicator: 'humidityPercent',
      kind: 'RANGE',
      thresholds: { errorLower: 30, normalLower: 40, normalUpper: 80, errorUpper: 90 },
      label: '湿度',
    },
    {
      indicator: 'illuminanceLux',
      kind: 'RANGE',
      thresholds: { errorLower: 10000, normalLower: 20000, normalUpper: 40000, errorUpper: 50000 },
      label: '照度',
    },
    {
      indicator: 'co2Ppm',
      kind: 'RANGE',
      thresholds: { errorLower: 200, normalLower: 800, normalUpper: 1000, errorUpper: 3000 },
      label: 'CO2濃度',
    },
  ];
  const URL = '/viewpoints/environmentalAdaptability/criteria';

  /** 現在の版（GET の ETag）。更新・既定値へ戻す操作の If-Match に使う（SC-13-1）。 */
  async function currentEtag(context: TestContext, url = URL): Promise<string> {
    return (await send(context, 'GET', url)).headers.get('etag') ?? '';
  }
  /** 現在の版を If-Match に付けて、更新する。 */
  async function put(context: TestContext, body: unknown, url = URL) {
    return context.request(url, {
      method: 'PUT',
      body,
      headers: { 'if-match': await currentEtag(context, url) },
    });
  }
  /** 現在の版を If-Match に付けて、既定値へ戻す。 */
  async function reset(context: TestContext) {
    return context.request(`${URL}/reset`, {
      method: 'POST',
      headers: { 'if-match': await currentEtag(context) },
    });
  }

  it('既定値を返し、変更すると変更済み（版・変更者つき）になり、すべての利用者の評価に使われる', async () => {
    const context = await withEquipment();
    await context.container.repositories.observations.saveMany([
      observation({ equipmentId: SENSOR_ID, itemKey: 'temperatureCelsius', value: 27 }),
    ]);
    await context.container.evaluationService.evaluateAll('DEV');
    const initial = ViewpointCriteriaSchema.parse(await (await send(context, 'GET', URL)).json());
    expect(initial).toMatchObject({ isDefault: true, version: 'DEFAULT' });

    const response = await put(context, {
      criteria: environment({ normalUpper: 28 }),
    });

    expect(response.status).toBe(200);
    const updated = ViewpointCriteriaSchema.parse(await response.json());
    expect(updated).toMatchObject({
      isDefault: false,
      version: 'CUSTOM-1',
      updatedBy: 'test-user',
    });
    expect(updated.criteria[0]?.label).toBe('温度（変更後）');
    const detail = (await (
      await send(context, 'GET', `/viewpoints/environmentalAdaptability?equipmentId=${SENSOR_ID}`)
    ).json()) as { status: string; selected: { isCustomCriteria: boolean } };
    expect(detail.selected.isCustomCriteria).toBe(true);
    expect(detail.status).toBe('NORMAL');
    const again = ViewpointCriteriaSchema.parse(
      await (await put(context, { criteria: environment() })).json(),
    );
    expect(again.version).toBe('CUSTOM-2');
  });

  it('既定値へ戻すと、既定値の判定に戻り、変更履歴に残る', async () => {
    const context = await withEquipment();
    await put(context, { criteria: environment({ normalUpper: 28 }) });

    const response = await reset(context);

    expect(response.status).toBe(200);
    expect(ViewpointCriteriaSchema.parse(await response.json())).toMatchObject({
      isDefault: true,
      version: 'DEFAULT',
    });
    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=criteria')).json(),
    );
    expect(audit.items).toHaveLength(2);
    expect(audit.items[0]?.after).toMatchObject({ isDefault: true });
  });

  it('変更履歴に、変更前・変更後の内容（版・変更者を含む）と、既定値へ戻した記録を残す', async () => {
    const context = await withEquipment();
    await put(context, { criteria: environment({ normalUpper: 28 }) });
    await reset(context);

    const audit = AuditLogListResponseSchema.parse(
      await (await send(context, 'GET', '/audit-logs?targetType=criteria&direction=asc')).json(),
    );

    expect(audit.items).toHaveLength(2);
    expect(audit.items[0]).toMatchObject({
      operation: 'UPDATE',
      targetId: 'environmentalAdaptability',
      actor: 'test-user',
      before: { isDefault: true, version: 'DEFAULT' },
      after: { isDefault: false, version: 'CUSTOM-1', updatedBy: 'test-user' },
    });
    expect(audit.items[1]).toMatchObject({
      operation: 'UPDATE',
      targetId: 'environmentalAdaptability',
      actor: 'test-user',
      before: { isDefault: false, version: 'CUSTOM-1' },
      after: { isDefault: true, version: 'DEFAULT' },
    });
  });

  it.each([
    ['範囲型の大小関係が逆転', environment({ normalLower: 30 }), 'criteria.0.thresholds'],
    [
      '条件名が空',
      [{ ...environment()[0], label: '' }, ...environment().slice(1)],
      'criteria.0.label',
    ],
    [
      '条件名が長すぎる',
      [{ ...environment()[0], label: 'あ'.repeat(201) }, ...environment().slice(1)],
      'criteria.0.label',
    ],
    [
      '数値でない閾値',
      [
        {
          ...environment()[0],
          thresholds: { errorLower: 'a', normalLower: 10, normalUpper: 25, errorUpper: 35 },
        },
        ...environment().slice(1),
      ],
      'criteria.0.thresholds.errorLower',
    ],
    ['条件が空', [], 'criteria'],
    [
      '編集できない指標（ステータス）',
      [{ ...environment()[0], indicator: 'status' }],
      'criteria.0.indicator',
    ],
    [
      '指標の重複',
      [environment()[0], environment()[0], ...environment().slice(1)],
      'criteria.1.indicator',
    ],
    ['指標の不足', environment().slice(0, 3), 'criteria'],
    ['条件が21件', Array.from({ length: 21 }, () => environment()[0]), 'criteria'],
  ])('不正な入力（%s）は保存できない', async (_name, criteria, field) => {
    const context = await withEquipment();

    const response = await put(context, { criteria });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields?.map((item) => item.name)).toContain(field);
    expect(
      ViewpointCriteriaSchema.parse(await (await send(context, 'GET', URL)).json()).isDefault,
    ).toBe(true);
  });

  it('上限型・下限型の大小関係も検証する（収穫速度: 注意開始値 < 異常開始値）', async () => {
    const context = await withEquipment();
    const upper = (cautionFrom: number, errorFrom: number, indicator: string) => ({
      indicator,
      kind: 'UPPER',
      thresholds: { cautionFrom, errorFrom },
      label: indicator,
    });
    const valid = [
      upper(5, 10, 'travelStoppedRatePercent'),
      upper(60, 120, 'averageSecondsPerFruit'),
    ];

    const harvestSpeed = '/viewpoints/harvestSpeed/criteria';
    const reversed = await put(
      context,
      { criteria: [upper(10, 10, 'travelStoppedRatePercent'), valid[1]] },
      harvestSpeed,
    );
    const ok = await put(context, { criteria: valid }, harvestSpeed);

    expect(reversed.status).toBe(400);
    expect(ok.status).toBe(200);
  });

  it('存在しない観点は 404', async () => {
    const context = await withEquipment();

    expect((await send(context, 'GET', '/viewpoints/nothing/criteria')).status).toBe(404);
    expect((await send(context, 'PUT', '/viewpoints/nothing/criteria', {})).status).toBe(404);
    expect((await send(context, 'POST', '/viewpoints/nothing/criteria/reset')).status).toBe(404);
  });

  it('評価が失敗しても、判断基準の保存は成功する', async () => {
    const context = await withEquipment();
    context.container.evaluationService.evaluateAll = () => Promise.reject(new Error('評価の失敗'));

    expect((await put(context, { criteria: environment() })).status).toBe(200);
  });

  describe('版つき更新（SC-13-1。ETag と If-Match）', () => {
    const stored = async (context: TestContext) =>
      ViewpointCriteriaSchema.parse(await (await send(context, 'GET', URL)).json());

    it('GET は、判断基準の版を ETag に付ける。変わっていなければ、If-None-Match に 304 を返す', async () => {
      const context = await withEquipment();

      const first = await send(context, 'GET', URL);
      const etag = first.headers.get('etag');
      const again = await context.request(URL, { headers: { 'if-none-match': etag ?? '' } });

      expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
      expect(again.status).toBe(304);
    });

    it('If-Match がない更新は 428（PRECONDITION_REQUIRED）。保存しない', async () => {
      const context = await withEquipment();

      const response = await send(context, 'PUT', URL, { criteria: environment() });

      expect(response.status).toBe(428);
      expect((await errorOf(response)).code).toBe('PRECONDITION_REQUIRED');
      expect(await stored(context)).toMatchObject({ isDefault: true, version: 'DEFAULT' });
    });

    it('現在の版と一致しない If-Match の更新は 409（CONFLICT）。保存しない', async () => {
      const context = await withEquipment();

      const response = await context.request(URL, {
        method: 'PUT',
        body: { criteria: environment() },
        headers: { 'if-match': '"00000000000000000000000000000000"' },
      });

      expect(response.status).toBe(409);
      expect((await errorOf(response)).code).toBe('CONFLICT');
      expect(await stored(context)).toMatchObject({ isDefault: true, version: 'DEFAULT' });
    });

    it('現在の版と一致する If-Match の更新は成功する。弱い比較の接頭辞（W/）つきでも一致とみなす', async () => {
      const context = await withEquipment();
      const etag = await currentEtag(context);

      const weak = await context.request(URL, {
        method: 'PUT',
        body: { criteria: environment() },
        headers: { 'if-match': `W/${etag}` },
      });

      expect(weak.status).toBe(200);
    });

    it('ワイルドカード（*）は、条件として受け付けない（版を確かめない更新はできない）', async () => {
      const context = await withEquipment();

      const response = await context.request(URL, {
        method: 'PUT',
        body: { criteria: environment() },
        headers: { 'if-match': '*' },
      });

      expect(response.status).toBe(409);
      expect((await stored(context)).isDefault).toBe(true);
    });

    it('更新すると、版（ETag）が変わる。同じ内容で更新し直しても、変わる', async () => {
      const context = await withEquipment();
      const initial = await currentEtag(context);

      await put(context, { criteria: environment() });
      const first = await currentEtag(context);
      await put(context, { criteria: environment() });
      const second = await currentEtag(context);

      expect(new Set([initial, first, second]).size).toBe(3);
    });

    it('既定値へ戻しても、版（ETag）が変わる', async () => {
      const context = await withEquipment();
      await put(context, { criteria: environment() });
      const changed = await currentEtag(context);

      await reset(context);

      expect(await currentEtag(context)).not.toBe(changed);
    });

    it('ほかの変更（保存済みの判断基準の書き換え）でも、版（ETag）が変わる', async () => {
      const context = await withEquipment();
      await put(context, { criteria: environment() });
      const before = await currentEtag(context);
      const base = await stored(context);

      await context.container.repositories.criteria.save({
        ...base,
        version: 'CUSTOM-9',
        updatedBy: toUserId('other-admin'),
      });

      expect(await currentEtag(context)).not.toBe(before);
    });

    it('2 人が同じ版を読み、先に保存すると、後の保存は 409。先の変更は、上書きされない', async () => {
      const context = await withEquipment();
      const shared = await currentEtag(context);
      const saveWith = (etag: string, label: string) =>
        context.request(URL, {
          method: 'PUT',
          body: { criteria: [{ ...environment()[0], label }, ...environment().slice(1)] },
          headers: { 'if-match': etag },
        });

      const first = await saveWith(shared, '先に保存');
      const second = await saveWith(shared, '後から保存');

      expect(first.status).toBe(200);
      expect(second.status).toBe(409);
      expect((await stored(context)).criteria[0]?.label).toBe('先に保存');
      // 読み込み直した版なら、保存できる
      expect((await saveWith(await currentEtag(context), '読み直して保存')).status).toBe(200);
    });

    it('既定値へ戻す操作も、同じ扱い: If-Match がなければ 428、一致しなければ 409、一致すれば成功', async () => {
      const context = await withEquipment();
      await put(context, { criteria: environment() });
      const stale = await currentEtag(context);
      await put(context, { criteria: environment({ normalUpper: 28 }) });

      const missing = await send(context, 'POST', `${URL}/reset`);
      const mismatch = await context.request(`${URL}/reset`, {
        method: 'POST',
        headers: { 'if-match': stale },
      });

      expect(missing.status).toBe(428);
      expect(mismatch.status).toBe(409);
      expect((await stored(context)).isDefault).toBe(false);
      expect((await reset(context)).status).toBe(200);
      expect((await stored(context)).isDefault).toBe(true);
    });
  });
});

describe('判断基準の同時の更新（UC-19。PUT・POST reset /viewpoints/{id}/criteria）', () => {
  const URL = '/viewpoints/environmentalAdaptability/criteria';
  const environment = (overrides: Record<string, number> = {}) => [
    {
      indicator: 'temperatureCelsius',
      kind: 'RANGE',
      thresholds: { errorLower: 0, normalLower: 10, normalUpper: 25, errorUpper: 35, ...overrides },
      label: '温度（変更後）',
    },
    {
      indicator: 'humidityPercent',
      kind: 'RANGE',
      thresholds: { errorLower: 30, normalLower: 40, normalUpper: 80, errorUpper: 90 },
      label: '湿度',
    },
    {
      indicator: 'illuminanceLux',
      kind: 'RANGE',
      thresholds: { errorLower: 10000, normalLower: 20000, normalUpper: 40000, errorUpper: 50000 },
      label: '照度',
    },
    {
      indicator: 'co2Ppm',
      kind: 'RANGE',
      thresholds: { errorLower: 200, normalLower: 800, normalUpper: 1000, errorUpper: 3000 },
      label: 'CO2濃度',
    },
  ];
  const currentEtag = async (context: TestContext): Promise<string> =>
    (await send(context, 'GET', URL)).headers.get('etag') ?? '';
  const stored = async (context: TestContext) =>
    ViewpointCriteriaSchema.parse(
      await context.container.repositories.criteria.get('environmentalAdaptability'),
    );
  const put = async (context: TestContext, body: unknown) =>
    context.request(URL, {
      method: 'PUT',
      body,
      headers: { 'if-match': await currentEtag(context) },
    });

  it('2 人が同じ版で、同時に保存すると、片方だけが成功し（200）、もう片方は 409。更新が消えず、版は 1 つだけ進む', async () => {
    const context = await withEquipment();
    const shared = await currentEtag(context);
    const saveWith = (label: string) =>
      context.request(URL, {
        method: 'PUT',
        body: { criteria: [{ ...environment()[0], label }, ...environment().slice(1)] },
        headers: { 'if-match': shared },
      });

    const responses = await Promise.all([saveWith('A の保存'), saveWith('B の保存')]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect((await stored(context)).version).toBe('CUSTOM-1');
  });

  it('2 人が同じ版で、同時に「既定値へ戻す」と保存をしても、片方だけが成功する', async () => {
    const context = await withEquipment();
    await put(context, { criteria: environment() });
    const shared = await currentEtag(context);

    const responses = await Promise.all([
      context.request(URL, {
        method: 'PUT',
        body: { criteria: environment({ normalUpper: 28 }) },
        headers: { 'if-match': shared },
      }),
      context.request(`${URL}/reset`, { method: 'POST', headers: { 'if-match': shared } }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });
});
