/**
 * Web Push の時間切れの順序の単体テスト。
 * web-push ライブラリは中止の信号（AbortSignal）を受けないため、進行中の通信は、ライブラリの時間切れが止める。
 * 外側の時間切れ（withTimeout）が先に来ると、結果を捨てたあとも通信が続くため、ライブラリの時間切れを短くする。
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../../../../src/backend/application/settings.ts';
import { WEB_PUSH_REQUEST_TIMEOUT_MS } from '../../../../src/backend/infrastructure/web-push/library-sender.ts';

describe('Web Push の時間切れの順序', () => {
  it('ライブラリの時間切れ（送信 1 回）は、配信全体の時間切れ（通知サービスの ioTimeoutMs）より短い', () => {
    expect(WEB_PUSH_REQUEST_TIMEOUT_MS).toBeLessThan(DEFAULT_APP_SETTINGS.notification.ioTimeoutMs);
  });
});
