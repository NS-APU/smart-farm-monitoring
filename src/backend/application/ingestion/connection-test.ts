/**
 * 接続テストの実行（時間切れ・失敗の文言つき。取り込み元・設備で共通）。
 */

import { withTimeout } from '../with-timeout.ts';
import { FileSourceFailure } from '../ports/file-source-port.ts';

export interface ConnectionTestResult {
  readonly ok: boolean;
  /** 利用者に見せるメッセージ。内部情報・認証情報を含めない（NFR-5.6）。 */
  readonly message: string;
}

/** 接続テストを、時間切れ・失敗の文言つきで実行する（取り込み元・設備で共通）。 */
export async function runConnectionTest(
  test: () => Promise<void>,
  timeoutMs: number,
): Promise<ConnectionTestResult> {
  try {
    await withTimeout(test, timeoutMs, 'ファイルサーバーへの接続テスト');
    return { ok: true, message: '接続できました。' };
  } catch (error) {
    // 理由が分かる失敗（FileSourceFailure）は、理由を示す（接続先・認証情報を含まない固定の文言）
    const reason = error instanceof FileSourceFailure ? `（${error.message}）` : '';
    return {
      ok: false,
      message: `接続できませんでした${reason}。接続先と認証情報の設定を確認してください。`,
    };
  }
}
