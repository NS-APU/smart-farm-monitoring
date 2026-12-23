/**
 * パスワードの変更のダイアログ（FR-9.4・FR-9.7。D-45）。「設定 > ユーザー」と、ヘッダーのユーザーメニューで共通に使う。
 * - 自分のパスワード（`target` なし）: 現在のパスワードと、新しいパスワード（確認つき）を入力する。変更すると、ほかの端末のログインは解除される
 * - 管理者が、ほかの利用者のパスワード（`target` あり）: 新しいパスワード（確認つき）を入力する。決めたパスワードは、一時のもの
 *   （対象の利用者は、次のログインで、自分で決め直す）。ユーザーを管理する権限（user:manage）が要る（`PUT /users/:userId`）
 */

import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { findPasswordPolicyViolation, type PublicUser } from '@smart-farm/shared/schemas/auth';
import { updateUser } from '../api/management-endpoints.ts';
import { useAuth } from '../auth/auth-context.tsx';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { userLabel } from '../lib/user-label.ts';
import { Field, FormError } from './form-controls.tsx';
import { Modal } from './modal.tsx';
import { PasswordInput } from './password-input.tsx';

const TEXT = MESSAGES.changePassword;

/** 入力の検査（項目名 → メッセージ）。`current` が undefined のときは、現在のパスワードを求めない（管理者による変更）。 */
export function validatePasswordChange(
  current: string | undefined,
  next: string,
  confirm: string,
): Readonly<Record<string, string>> {
  const errors: Record<string, string> = {};
  if (current === '') {
    errors.currentPassword = TEXT.currentRequired;
  }
  if (next === '') {
    errors.newPassword = TEXT.newRequired;
  } else {
    const violation = findPasswordPolicyViolation(next);
    if (violation !== null) {
      errors.newPassword = violation;
    } else if (next === current) {
      errors.newPassword = TEXT.sameAsCurrent;
    }
  }
  if (confirm !== next && errors.newPassword === undefined) {
    errors.confirmPassword = TEXT.confirmMismatch;
  }
  return errors;
}

export function PasswordChangeDialog(props: {
  /** 管理者が変更する対象の利用者。なければ、自分のパスワード。 */
  readonly target?: PublicUser | undefined;
  readonly onClose: () => void;
  /** 変更できたとき（ダイアログは、呼び出し側で閉じる）。結果のメッセージを渡す。 */
  readonly onDone: (message: string) => void;
}): ReactNode {
  const { target } = props;
  const { api, changePassword } = useAuth();
  const submit = useSubmit();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [clientErrors, setClientErrors] = useState<Readonly<Record<string, string>>>({});
  const errors = { ...clientErrors, ...submit.fieldErrors };

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    const found = validatePasswordChange(target === undefined ? current : undefined, next, confirm);
    setClientErrors(found);
    if (Object.keys(found).length > 0) {
      return;
    }
    const result = await submit.run(() =>
      target === undefined
        ? changePassword(current, next)
        : updateUser(api, target.userId, {
            userName: target.userName,
            role: target.role,
            password: next,
            ...(target.version === undefined ? {} : { version: target.version }),
          }).then(() => undefined),
    );
    if (result.ok) {
      props.onDone(target === undefined ? TEXT.changed : TEXT.changedFor(target.userName));
    }
  }

  return (
    <Modal title={TEXT.title} testId="password-change-dialog" onClose={props.onClose}>
      <form
        className="inline-form"
        noValidate
        aria-label={TEXT.title}
        data-testid="password-change-form"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        {target === undefined ? (
          <p className="muted">{TEXT.lead}</p>
        ) : (
          <>
            <p data-testid="password-change-target">
              {TEXT.target}: {userLabel(target.userId, target.userName)}
            </p>
            <p className="muted">{TEXT.adminLead}</p>
          </>
        )}
        <div className="form-stack">
          {target === undefined ? (
            <Field label={TEXT.current} name="currentPassword" error={errors.currentPassword}>
              {(control) => (
                <PasswordInput
                  {...control}
                  autoComplete="current-password"
                  value={current}
                  onChange={(event) => {
                    setCurrent(event.target.value);
                  }}
                />
              )}
            </Field>
          ) : null}
          <Field
            label={TEXT.next}
            name="newPassword"
            error={errors.newPassword ?? errors.password}
            hint={TEXT.policyHint}
          >
            {(control) => (
              <PasswordInput
                {...control}
                autoComplete="new-password"
                value={next}
                onChange={(event) => {
                  setNext(event.target.value);
                }}
              />
            )}
          </Field>
          <Field label={TEXT.confirm} name="confirmPassword" error={errors.confirmPassword}>
            {(control) => (
              <PasswordInput
                {...control}
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => {
                  setConfirm(event.target.value);
                }}
              />
            )}
          </Field>
        </div>
        <FormError message={submit.formMessage} />
        <div className="form-actions">
          <button type="submit" disabled={submit.busy}>
            {submit.busy ? TEXT.submitting : TEXT.submit}
          </button>
          <button type="button" className="button-secondary" onClick={props.onClose}>
            {MESSAGES.form.cancel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
