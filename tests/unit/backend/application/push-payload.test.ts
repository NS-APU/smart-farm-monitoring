/** Web Push の本文（通知の見出し・本文・識別子。Issue #241）の単体テスト。形式は、共有のスキーマ（PushPayloadSchema）に合わせる。 */

import { describe, expect, it } from 'vitest';
import { PushPayloadSchema, type Notification } from '@smart-farm/shared/schemas/notification';
import {
  buildPushPayload,
  buildTestPushPayload,
  PUSH_MESSAGE_MAX_LENGTH,
} from '../../../../src/backend/application/notification/push-payload.ts';

function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    notificationId: 'n-1' as Notification['notificationId'],
    kind: 'STATUS_CHANGE',
    message: '【異常】安全性（ハウス1）: 転倒を検知しました',
    createdAt: '2026-11-09T01:00:00.000Z',
    dedupKey: 'key-1',
    deliveries: [],
    ...overrides,
  };
}

describe('buildPushPayload', () => {
  it('種別の表示名を見出しに、メッセージを本文に、通知の識別子を付ける。共有のスキーマ（PushPayloadSchema）に適合する', () => {
    const payload = buildPushPayload(notification());

    expect(payload).toEqual({
      title: '状態の悪化',
      message: '【異常】安全性（ハウス1）: 転倒を検知しました',
      notificationId: 'n-1',
    });
    expect(PushPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it('上限（300 文字）ちょうどは、そのまま。超えると、末尾を「…」にして、上限に収める', () => {
    const exact = buildPushPayload(notification({ message: 'あ'.repeat(PUSH_MESSAGE_MAX_LENGTH) }));
    const over = buildPushPayload(
      notification({ message: 'あ'.repeat(PUSH_MESSAGE_MAX_LENGTH + 1) }),
    );

    expect(exact.message).toBe('あ'.repeat(PUSH_MESSAGE_MAX_LENGTH));
    expect(over.message).toBe(`${'あ'.repeat(PUSH_MESSAGE_MAX_LENGTH - 1)}…`);
    expect(over.message).toHaveLength(PUSH_MESSAGE_MAX_LENGTH);
  });
});

describe('buildPushPayload: 評価の種類（Issue #608）', () => {
  it('本文の先頭近くにある評価の種類（［現在］・［期間の評価］）は、上限を超えて切り詰めても、残る', () => {
    const message = `【異常】収穫精度（ロボット1）［現在］: ${'あ'.repeat(PUSH_MESSAGE_MAX_LENGTH)}`;

    const payload = buildPushPayload(notification({ message }));

    expect(payload.message).toHaveLength(PUSH_MESSAGE_MAX_LENGTH);
    expect(payload.message.startsWith('【異常】収穫精度（ロボット1）［現在］: ')).toBe(true);
  });
});

describe('buildTestPushPayload（テスト通知の本文。#159 SC-15-2）', () => {
  it('見出しは「テスト通知」。通知の識別子は、固定の `test`（通知の記録に結び付かない）。共有のスキーマ（PushPayloadSchema）に適合する', () => {
    const payload = buildTestPushPayload();

    expect(payload).toEqual({
      title: 'テスト通知',
      message: 'これは、通知の設定の確認のための、テスト通知です。この端末に届いています',
      notificationId: 'test',
    });
    expect(PushPayloadSchema.safeParse(payload).success).toBe(true);
  });
});
