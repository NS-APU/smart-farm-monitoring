/**
 * 農業情報基盤への連携のポート（FederationPort。ADR-0004、architecture.md 5.3）。
 * 連携方式（API・データモデル・頻度）は未確定（Q-005）。方式ごとの実装はアダプタとして追加する。
 * 農業情報基盤の停止は、アプリケーションの異常とみなさず、他の機能に影響させない（NFR-2.1）。
 */

import type {
  FederationEndpoint,
  FederationSettings,
} from '@smart-farm/shared/schemas/federation-connection';
import type { FederationItem } from '@smart-farm/shared/schemas/ingestion';
import { namedErrorClass } from '../named-error.ts';

/** 連携に使う接続（接続先と設定がそろったもの）。 */
export interface FederationConnection extends FederationSettings {
  readonly endpoint: FederationEndpoint;
}

/** 連携先が停止している・応答がない（保留の対象）。 */
export class FederationUnavailableError extends namedErrorClass('FederationUnavailableError') {}

/** 連携先がデータを受け付けなかった（失敗の対象。再試行しても同じ結果の可能性がある）。 */
export class FederationRejectedError extends namedErrorClass('FederationRejectedError') {}

/** 送れなかった項目の結果（失敗: 再試行の対象。保留: 連携先が利用できないため、あとで再試行する）。 */
export interface FederationItemFailure {
  readonly outcome: 'FAILED' | 'HELD';
  /** 記録に残す文言（接続先・応答の本文・データを含めない）。 */
  readonly message?: string;
}

/** 送信の結果（項目ごと）。 */
export interface FederationSendResult {
  /**
   * 送れなかった項目（連携キューの項目の ID → 結果）。ここにない項目は、送れた（SENT）ものとして扱う。
   * すべて成功したときは、空でよい。
   */
  readonly failedItems: ReadonlyMap<string, FederationItemFailure>;
}

/** 送信の、任意の指定。`signal` が中止されたら、実装は、進行中の通信を破棄し、`OperationTimeoutError` で失敗する。 */
export interface FederationSendOptions {
  readonly signal?: AbortSignal | undefined;
}

export interface FederationPort {
  /**
   * 連携キューの項目を送り、項目ごとの結果を返す（一部の項目だけが受け付けられなかった場合は、その項目だけを failedItems に入れる）。
   * バッチ全体の失敗（接続できない・応答がない）は、例外で示す。
   * 停止中は FederationUnavailableError（全体を保留）、全体の拒否は FederationRejectedError（全体を失敗）。
   */
  send(
    items: readonly FederationItem[],
    options?: FederationSendOptions,
  ): Promise<FederationSendResult>;
}
