/**
 * 保存・削除などの操作（API の呼び出し）の実行と、その状態（実行中・エラー・項目ごとのエラー）。
 * 二重実行を防ぐため、実行中は busy を返し、実行中の run の再呼び出しは、操作を実行せず、失敗（ok: false。エラーは設定しない）を返す。エラーは、利用者向けのメッセージ（内部情報を含めない）で保持する。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client.ts';
import { MESSAGES } from '../i18n/messages.ts';

export type SubmitResult<Value> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false };

export interface SubmitState {
  readonly busy: boolean;
  readonly run: <Value>(action: () => Promise<Value>) => Promise<SubmitResult<Value>>;
  /** 項目ごとのエラー（項目名 → メッセージ）。 */
  readonly fieldErrors: Readonly<Record<string, string>>;
  /** 画面全体のエラーのメッセージ。エラーがなければ undefined。 */
  readonly formMessage: string | undefined;
  /** サーバーが返したエラーの種類（CONFLICT など）。エラーがない・サーバーのエラーでなければ undefined。 */
  readonly errorCode: ApiError['code'] | undefined;
  readonly clearError: () => void;
}

export function useSubmit(): SubmitState {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  // 再描画を待たずに判定するため、state ではなく ref で、実行中かを持つ
  const runningRef = useRef(false);

  const run = useCallback(async <Value>(action: () => Promise<Value>) => {
    if (runningRef.current) {
      return { ok: false } as const;
    }
    runningRef.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const value = await action();
      return { ok: true, value } as const;
    } catch (caught) {
      setError(caught);
      return { ok: false } as const;
    } finally {
      runningRef.current = false;
      setBusy(false);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(undefined);
  }, []);

  const fieldErrors = useMemo(
    () =>
      error instanceof ApiError
        ? Object.fromEntries(error.fields.map((field) => [field.name, field.message]))
        : {},
    [error],
  );
  const formMessage =
    error === undefined
      ? undefined
      : error instanceof ApiError
        ? error.message
        : MESSAGES.common.unexpectedError;

  const errorCode = error instanceof ApiError ? error.code : undefined;

  return { busy, run, fieldErrors, formMessage, errorCode, clearError };
}
