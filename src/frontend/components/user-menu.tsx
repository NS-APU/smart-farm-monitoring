/**
 * ヘッダーのユーザーメニュー（functional-specification.md 2.3・ui-design-guidelines.md 8 章）。
 * ユーザーアイコン・ユーザー名・ロールを 1 つのボタンにし、押すと、個人に関する操作を開く:
 * ユーザー名の変更・パスワードの変更・通知の設定、テーマ（システム・ライト・ダーク。選ぶとすぐ切り替わる）、ライセンス（いずれも、ダイアログで行う・表示する）、ログアウト（それぞれ、区切り線で分ける）。
 * 狭い幅（900px 以下）では、アイコンだけにする（名前・ロールは、ボタンの名前で読み上げる）。長いユーザー名は、省略する（全文は、ボタンの名前・ツールチップ）。
 * 開閉・キーボード（↑↓・Home・End・Esc）・位置の補正は、hooks/use-popup-menu.ts。
 */

import { lazy, Suspense, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../auth/auth-context.tsx';
import { usePopupMenu } from '../hooks/use-popup-menu.ts';
import { useThemePreference } from '../hooks/use-theme-preference.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { roleDisplayName } from '../lib/role-name.ts';
import type { ThemePreference } from '../lib/theme.ts';
import { Icon, type IconName } from './icon.tsx';
import { LicensesDialog } from './licenses-dialog.tsx';
import { Modal } from './modal.tsx';
import { PasswordChangeDialog } from './password-change-dialog.tsx';
import { ProfileDialog } from './profile-dialog.tsx';
import { ResultNotice } from './result-notice.tsx';

// 通知の設定は、Web Push の部品を含むため、開くときに読み込む
const PushSettingsDialog = lazy(() =>
  import('./push-settings-dialog.tsx').then((module) => ({ default: module.PushSettingsDialog })),
);

/** ユーザーメニューから開くダイアログ。 */
type MenuDialog = 'profile' | 'password' | 'push' | 'licenses';

/** ユーザー名・パスワード・通知の設定（この順）。ライセンスは、テーマの下に、別のまとまりとして置く。 */
const DIALOG_ITEMS: readonly { readonly dialog: MenuDialog; readonly label: string }[] = [
  { dialog: 'profile', label: MESSAGES.profile.link },
  { dialog: 'password', label: MESSAGES.changePassword.link },
  { dialog: 'push', label: MESSAGES.nav.pushSettings },
];

const THEME_OPTIONS: readonly {
  readonly value: ThemePreference;
  readonly label: string;
  readonly icon: IconName;
}[] = [
  { value: 'system', label: MESSAGES.theme.systemDefault, icon: 'theme-system' },
  { value: 'light', label: MESSAGES.theme.light, icon: 'theme-light' },
  { value: 'dark', label: MESSAGES.theme.dark, icon: 'theme-dark' },
];

export function UserMenu(): ReactNode {
  const { user, logout } = useAuth();
  const { open, toggle, close, wrapperRef, triggerRef, listRef, onMenuKeyDown, onBlur } =
    usePopupMenu();
  const { preference, select } = useThemePreference();
  const themeHeadingId = useId();
  const [dialog, setDialog] = useState<MenuDialog | undefined>(undefined);
  // 自分のパスワードを変えた結果（ダイアログを閉じたあとに、示す）
  const [passwordResult, setPasswordResult] = useState<string | undefined>(undefined);
  if (user === null) {
    return null;
  }

  const roleName = roleDisplayName(user.role);
  const roleText = roleName === undefined ? '' : `（${roleName}）`;

  /** ダイアログを開く。閉じたとき、ユーザーのボタンにフォーカスが戻るよう、先に、ボタンへフォーカスを移してから、メニューを閉じる。 */
  function closeDialog(): void {
    setDialog(undefined);
  }

  function openDialog(next: MenuDialog): void {
    close(true);
    setDialog(next);
  }

  return (
    <>
      <div ref={wrapperRef} className="popup-menu user-menu" onBlur={onBlur}>
        <button
          type="button"
          ref={triggerRef}
          className="user-trigger"
          aria-label={`${MESSAGES.layout.user}: ${user.userName}${roleText}`}
          title={`${user.userName}${roleText}`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
        >
          <Icon name="user" size={18} />
          <span className="user-label">
            <span className="user-name" data-testid="user-name">
              {user.userName}
            </span>
            {roleName === undefined ? null : (
              <span className="user-role" data-testid="user-role">
                {roleText}
              </span>
            )}
          </span>
        </button>
        {open ? (
          <div
            ref={listRef}
            role="menu"
            tabIndex={-1}
            aria-label={MESSAGES.layout.userMenu}
            className="popup-list"
            onKeyDown={onMenuKeyDown}
          >
            {DIALOG_ITEMS.map((item) => (
              <button
                key={item.dialog}
                type="button"
                role="menuitem"
                className="popup-item"
                onClick={() => {
                  openDialog(item.dialog);
                }}
              >
                {item.label}
              </button>
            ))}
            <div role="separator" className="popup-separator" />
            <div role="group" aria-labelledby={themeHeadingId}>
              <div id={themeHeadingId} className="popup-heading">
                {MESSAGES.theme.label}
              </div>
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={option.value === preference}
                  className="popup-item"
                  onClick={() => {
                    select(option.value);
                    close(true);
                  }}
                >
                  <Icon name={option.icon} size={18} />
                  <span>{option.label}</span>
                  <span className="popup-check" aria-hidden="true">
                    {option.value === preference ? <Icon name="check" size={16} /> : null}
                  </span>
                </button>
              ))}
            </div>
            <div role="separator" className="popup-separator" />
            <button
              type="button"
              role="menuitem"
              className="popup-item"
              onClick={() => {
                openDialog('licenses');
              }}
            >
              {MESSAGES.licenses.link}
            </button>
            <div role="separator" className="popup-separator" />
            <button
              type="button"
              role="menuitem"
              className="popup-item"
              onClick={() => {
                close();
                void logout();
              }}
            >
              {MESSAGES.layout.logout}
            </button>
          </div>
        ) : null}
      </div>
      {/* ヘッダーの行（横に並べる要素）の外（body）に描画する。行の中だと、ほかの要素と重なって、レイアウトが崩れる */}
      {dialog === undefined && passwordResult === undefined
        ? null
        : createPortal(
            <>
              {dialog === 'profile' ? <ProfileDialog onClose={closeDialog} /> : null}
              {dialog === 'password' ? (
                <PasswordChangeDialog
                  onClose={closeDialog}
                  onDone={(message) => {
                    setDialog(undefined);
                    setPasswordResult(message);
                  }}
                />
              ) : null}
              {dialog === 'push' ? (
                <Suspense fallback={null}>
                  <PushSettingsDialog onClose={closeDialog} />
                </Suspense>
              ) : null}
              {dialog === 'licenses' ? <LicensesDialog onClose={closeDialog} /> : null}
              {passwordResult === undefined ? null : (
                <Modal
                  title={MESSAGES.changePassword.title}
                  testId="password-change-result"
                  onClose={() => {
                    setPasswordResult(undefined);
                  }}
                >
                  <ResultNotice message={passwordResult} testId="password-change-done" />
                </Modal>
              )}
            </>,
            document.body,
          )}
    </>
  );
}
