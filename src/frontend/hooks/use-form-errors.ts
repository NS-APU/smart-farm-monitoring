/**
 * フォームの、項目ごとのエラーの合成。画面での入力の検査（clientErrors）・追加の項目ごとのエラー（extra）・
 * サーバーが返した項目ごとのエラー（submit.fieldErrors）を、1 つにまとめる。
 * 同じ項目にあれば、サーバーのエラーを優先し、次に追加のエラー、最後に画面での検査のエラーとする。
 */

import { useState } from 'react';
import type { SubmitState } from './use-submit.ts';

type FieldErrors = Readonly<Record<string, string>>;

export interface FormErrors {
  /** 画面に出す、項目ごとのエラー（画面での検査 < 追加 < サーバー の優先順位で合成）。 */
  readonly errors: FieldErrors;
  /** 画面での入力の検査のエラーだけ（サーバー・追加のエラーを含まない）。 */
  readonly clientErrors: FieldErrors;
  readonly setClientErrors: (errors: FieldErrors) => void;
}

export function useFormErrors(
  submit: Pick<SubmitState, 'fieldErrors'>,
  extra?: FieldErrors,
): FormErrors {
  const [clientErrors, setClientErrors] = useState<FieldErrors>({});
  return {
    errors: { ...clientErrors, ...extra, ...submit.fieldErrors },
    clientErrors,
    setClientErrors,
  };
}
