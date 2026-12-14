/**
 * 自身のユーザー名の変更のダイアログ（SC-14 の本人用。UC-14。FR-9.7）。ヘッダーのユーザーメニューから開く。一般を含む、ログインしている全員が使える。
 * ユーザー ID・ロールは、表示だけで、変えられない（ロールの変更は、ユーザー管理だけ）。パスワードは、「パスワードの変更」で変える。
 * 変更できたら、ダイアログは開いたまま、結果を示す（閉じるまで、続けて確認できる）。
 */

import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { useAuth } from '../auth/auth-context.tsx';
import { Field, FormError } from './form-controls.tsx';
import { Modal } from './modal.tsx';
import { useSubmit } from '../hooks/use-submit.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { ResultNotice } from './result-notice.tsx';

const TEXT = MESSAGES.profile;
const USER_NAME_MAX_LENGTH = 200;

export function ProfileDialog(props: { readonly onClose: () => void }): ReactNode {
  const { user, updateUserName } = useAuth();
  const submit = useSubmit();
  const [userName, setUserName] = useState(user?.userName ?? '');
  const [clientError, setClientError] = useState<string | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const error = clientError ?? submit.fieldErrors.userName;

  async function handleSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    setSaved(false);
    const trimmed = userName.trim();
    const found =
      trimmed === ''
        ? TEXT.nameRequired
        : trimmed.length > USER_NAME_MAX_LENGTH
          ? TEXT.nameTooLong
          : undefined;
    setClientError(found);
    if (found !== undefined) {
      return;
    }
    const result = await submit.run(() => updateUserName(trimmed));
    if (result.ok) {
      setUserName(trimmed);
      setSaved(true);
    }
  }

  return (
    <Modal title={TEXT.title} testId="profile-dialog" onClose={props.onClose}>
      <p className="muted">{TEXT.lead}</p>
      <p>
        {TEXT.userId}: <span data-testid="profile-user-id">{user?.userId}</span>
      </p>
      <form
        className="entry-form"
        noValidate
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <Field label={TEXT.userName} name="userName" error={error}>
          {(control) => (
            <input
              {...control}
              type="text"
              autoComplete="name"
              value={userName}
              onChange={(event) => {
                setUserName(event.target.value);
                setSaved(false);
              }}
            />
          )}
        </Field>
        <FormError message={submit.formMessage} />
        <ResultNotice message={saved ? TEXT.saved : undefined} testId="profile-saved" />
        <div className="form-actions">
          <button type="submit" disabled={submit.busy}>
            {submit.busy ? TEXT.submitting : TEXT.submit}
          </button>
        </div>
      </form>
    </Modal>
  );
}
