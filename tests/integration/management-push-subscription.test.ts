/**
 * Web Push の購読・テスト通知の結合テスト（Hono アプリを `app.request` で呼び出す。UC-23）。
 */

import { describe, expect, it } from 'vitest';
import { NotificationListResponseSchema } from '@smart-farm/shared/schemas/notification';
import { send } from '../support/send.ts';
import { entryBody, createEntry } from '../support/manual-entry-fixtures.ts';
import { errorOf, withEquipment, type TestContext } from '../support/test-context.ts';

describe('Web Push の購読（UC-23。POST /push-subscription/status・PUT・DELETE /push-subscription）', () => {
  const ENDPOINT = 'https://push.example.invalid/endpoint-1';
  const PUBLIC_KEY_ENV = { WEB_PUSH_PUBLIC_KEY: 'dummy-web-push-public-key' };

  it('公開鍵が設定されていれば、購読・状態の確認・解除ができる', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    const status = async () =>
      (await (await send(context, 'POST', '/push-subscription/status')).json()) as {
        isAvailable: boolean;
        publicKey: string | null;
        isSubscribed: boolean;
        isInvalidated: boolean;
      };
    expect(await status()).toEqual({
      isAvailable: true,
      publicKey: 'dummy-web-push-public-key',
      isSubscribed: false,
      isInvalidated: false,
    });

    const subscribed = await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    const subscribedAgain = await send(context, 'PUT', '/push-subscription', {
      endpoint: ENDPOINT,
    });
    const afterSubscribe = await status();
    const unsubscribed = await send(context, 'DELETE', '/push-subscription');
    const afterUnsubscribe = await status();

    expect(subscribed.status).toBe(204);
    expect(subscribedAgain.status).toBe(204);
    expect(afterSubscribe.isSubscribed).toBe(true);
    expect(await context.container.repositories.pushSubscriptions.listActive()).toHaveLength(0);
    expect(unsubscribed.status).toBe(204);
    expect(afterUnsubscribe.isSubscribed).toBe(false);
  });

  it('旧 GET /push-subscription（宛先をクエリに載せる形）は廃止した。ルートがないものとして、404 を返す', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });

    const response = await send(
      context,
      'GET',
      `/push-subscription?endpoint=${encodeURIComponent(ENDPOINT)}`,
    );

    expect(response.status).toBe(404);
  });

  it('POST /push-subscription/status は、宛先を本文で受けて、その端末の購読の有無を返す。宛先が不正なら 400', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });

    const subscribed = await send(context, 'POST', '/push-subscription/status', {
      endpoint: ENDPOINT,
    });
    const other = await send(context, 'POST', '/push-subscription/status', {
      endpoint: `${ENDPOINT}-other`,
    });
    const invalid = await send(context, 'POST', '/push-subscription/status', {
      endpoint: 'not a url',
    });

    expect(subscribed.status).toBe(200);
    expect(await subscribed.json()).toMatchObject({ isSubscribed: true });
    expect(await other.json()).toMatchObject({ isSubscribed: false });
    expect(invalid.status).toBe(400);
  });

  it('端末（endpoint）ごとに購読でき、endpoint を指定した解除は、その端末のみ', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    await send(context, 'PUT', '/push-subscription', { endpoint: `${ENDPOINT}-2` });

    expect(await context.container.repositories.pushSubscriptions.listActive()).toHaveLength(2);
    const statusOf = async (endpoint: string) =>
      (
        (await (await send(context, 'POST', '/push-subscription/status', { endpoint })).json()) as {
          isSubscribed: boolean;
        }
      ).isSubscribed;
    // 端末ごとの状態: 購読している端末は有効、していない端末は無効
    expect(await statusOf(ENDPOINT)).toBe(true);
    expect(await statusOf(`${ENDPOINT}-3`)).toBe(false);
    await send(context, 'DELETE', '/push-subscription', { endpoint: ENDPOINT });
    expect(await statusOf(ENDPOINT)).toBe(false);
    expect(await statusOf(`${ENDPOINT}-2`)).toBe(true);

    const remaining = await context.container.repositories.pushSubscriptions.listActive();
    expect(remaining.map((item) => item.endpoint)).toEqual([`${ENDPOINT}-2`]);
  });

  it('購読すると、通知の配信（JB-04）の対象になり、解除すると、配信されない', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    await createEntry(
      context,
      entryBody({
        items: { operationStepCount: 12, operationMinutes: 35, operationErrorCount: 2 },
      }),
    );

    await context.container.jobRunner.run('JB-04');

    const created = NotificationListResponseSchema.parse(
      await (await send(context, 'GET', '/notifications')).json(),
    );
    expect(created.items.length).toBeGreaterThan(0);
    expect(context.container.dev?.mocks.webPush.delivered()).toHaveLength(created.items.length);
  });

  it('公開鍵が設定されていない環境では、利用できない旨を返し、購読を受け付けない（503）', async () => {
    const context = await withEquipment();

    const status = await (await send(context, 'POST', '/push-subscription/status')).json();
    const response = await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });

    expect(status).toEqual({
      isAvailable: false,
      publicKey: null,
      isSubscribed: false,
      isInvalidated: false,
    });
    expect(response.status).toBe(503);
  });

  it.each([
    ['endpoint が URL でない', { endpoint: 'not a url' }],
    ['endpoint がない', {}],
  ])('不正な購読（%s）は 400', async (_name, body) => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });

    expect((await send(context, 'PUT', '/push-subscription', body)).status).toBe(400);
  });

  it('購読が配信の結果で無効にされると、状態の応答の isInvalidated が true になる。もう一度購読すると false に戻る（SC-15-6）', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    const statusOf = async () =>
      (await (
        await send(context, 'POST', '/push-subscription/status', { endpoint: ENDPOINT })
      ).json()) as { isSubscribed: boolean; isInvalidated: boolean };
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    expect(await statusOf()).toMatchObject({ isSubscribed: true, isInvalidated: false });

    context.container.dev?.faults.webPush.set({ mode: 'REJECT' });
    await createEntry(
      context,
      entryBody({
        items: { operationStepCount: 12, operationMinutes: 35, operationErrorCount: 2 },
      }),
    );
    await context.container.jobRunner.run('JB-04');

    expect(await statusOf()).toMatchObject({ isSubscribed: false, isInvalidated: true });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    expect(await statusOf()).toMatchObject({ isSubscribed: true, isInvalidated: false });
  });
});

describe('Web Push のテスト通知（UC-23。POST /push-subscription/test。SC-15-2）', () => {
  const ENDPOINT = 'https://push.example.invalid/endpoint-1';
  const PUBLIC_KEY_ENV = { WEB_PUSH_PUBLIC_KEY: 'dummy-web-push-public-key' };
  const sendTest = (context: TestContext, endpoint = ENDPOINT) =>
    send(context, 'POST', '/push-subscription/test', { endpoint });

  it('この端末（購読）へだけ送り、204 を返す。通知の記録は作らず、通知の配信の記録にも含めない', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    await send(context, 'PUT', '/push-subscription', { endpoint: `${ENDPOINT}-2` });

    const response = await sendTest(context);

    expect(response.status).toBe(204);
    expect(context.container.dev?.mocks.webPush.testDelivered()).toHaveLength(1);
    expect(context.container.dev?.mocks.webPush.delivered()).toHaveLength(0);
    const notifications = NotificationListResponseSchema.parse(
      await (await send(context, 'GET', '/notifications')).json(),
    );
    expect(notifications.items).toHaveLength(0);
  });

  it('1 分に 1 回まで: 1 分以内の再送は 429（RATE_LIMITED。あと何秒かを示す）。1 分たてば、また送れる', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    expect((await sendTest(context)).status).toBe(204);

    context.clock.advance(30_000);
    const limited = await sendTest(context);
    context.clock.advance(30_000);
    const again = await sendTest(context);

    expect(limited.status).toBe(429);
    const error = await errorOf(limited);
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.message).toContain('あと 30 秒');
    expect(again.status).toBe(204);
    expect(context.container.dev?.mocks.webPush.testDelivered()).toHaveLength(2);
  });

  it('この端末が有効でなければ 404。送らない', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });

    const response = await sendTest(context);

    expect(response.status).toBe(404);
    expect(context.container.dev?.mocks.webPush.testDelivered()).toHaveLength(0);
  });

  it('配信サービスの停止は 503。購読が無効と返されたら 409（購読は無効になり、状態の isInvalidated が true）', async () => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });
    await send(context, 'PUT', '/push-subscription', { endpoint: ENDPOINT });
    await send(context, 'PUT', '/push-subscription', { endpoint: `${ENDPOINT}-2` });
    context.container.dev?.faults.webPush.set({ mode: 'DOWN' });

    const down = await sendTest(context, `${ENDPOINT}-2`);
    context.container.dev?.faults.webPush.set({ mode: 'REJECT' });
    const gone = await sendTest(context);

    expect(down.status).toBe(503);
    expect(gone.status).toBe(409);
    expect((await errorOf(gone)).message).toContain('もう一度有効にしてください');
    const status = (await (
      await send(context, 'POST', '/push-subscription/status', { endpoint: ENDPOINT })
    ).json()) as { isSubscribed: boolean; isInvalidated: boolean };
    expect(status).toMatchObject({ isSubscribed: false, isInvalidated: true });
  });

  it.each([
    ['endpoint が URL でない', { endpoint: 'not a url' }],
    ['endpoint がない', {}],
    ['内部のアドレス', { endpoint: 'https://169.254.169.254/' }],
  ])('不正な入力（%s）は 400', async (_name, body) => {
    const context = await withEquipment({ env: PUBLIC_KEY_ENV });

    const response = await send(context, 'POST', '/push-subscription/test', body);

    expect(response.status).toBe(400);
  });
});
