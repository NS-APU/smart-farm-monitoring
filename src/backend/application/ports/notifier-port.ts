/**
 * 通知の配信手段のポート（NotifierPort。architecture.md 8章）。
 * 画面内の通知は、通知の保存そのもの（必ず行う）。追加の配信手段（Web Push、将来のメール等）を
 * このポートの実装として追加する。通知サービスの停止は、評価・取り込み・画面内通知に影響させない。
 */

import type { Notification } from '@smart-farm/shared/schemas/notification';
import type { PushSubscriptionRecord } from './records.ts';
import { namedErrorClass, type NamedErrorOptions } from '../named-error.ts';

export interface NotificationDeliveryErrorOptions extends NamedErrorOptions {
  /** 再送の対象か。既定は true（一時的な失敗）。false は、再送しても成功しない失敗（呼び出し側は、その購読の配信を断念する）。 */
  readonly retryable?: boolean;
}

/** 配信の失敗。既定は一時的な失敗（再送の対象）。メッセージに秘密情報・内部情報を含めない。 */
export class NotificationDeliveryError extends namedErrorClass('NotificationDeliveryError') {
  readonly retryable: boolean;

  constructor(message: string, options?: NotificationDeliveryErrorOptions) {
    super(message, options);
    this.retryable = options?.retryable ?? true;
  }
}

export type DeliveryOutcome = 'DELIVERED' | 'SUBSCRIPTION_GONE';

/** 配信の指定。 */
export interface DeliveryOptions {
  /**
   * Web Push の有効期限（秒）。配信の期限（通知を作ってから 1 時間。ADR-0019 の D-38）までの残りの時間。
   * この時間を過ぎると、配信サービスは、端末へ届けずに、破棄する。
   */
  readonly ttlSeconds: number;
}

/** テスト通知の指定（SC-15-2）。 */
export interface TestDeliveryOptions {
  /** Web Push の有効期限（秒）。テスト通知は、すぐに見るもの（古いものを、あとから届けない）ため、短くする。 */
  readonly ttlSeconds: number;
}

export interface NotifierPort {
  /**
   * 1つの購読へ配信する。購読が無効（解除・期限切れ）の場合は SUBSCRIPTION_GONE を返す
   * （呼び出し側が購読を無効にする）。一時的な失敗は NotificationDeliveryError を投げる。
   */
  deliver(
    notification: Notification,
    subscription: PushSubscriptionRecord,
    options: DeliveryOptions,
  ): Promise<DeliveryOutcome>;
  /**
   * 1つの購読へ、テスト通知を送る（設定画面の「テスト通知を送る」。SC-15-2）。通知の記録に結び付かない。
   * 結果の扱いは、`deliver` と同じ（購読が無効なら SUBSCRIPTION_GONE。一時的な失敗は NotificationDeliveryError）。
   */
  deliverTest(
    subscription: PushSubscriptionRecord,
    options: TestDeliveryOptions,
  ): Promise<DeliveryOutcome>;
}
