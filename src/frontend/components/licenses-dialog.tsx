/**
 * ライセンスのダイアログ（ユーザーメニューの「ライセンス」）。この画面（ブラウザに配布するコード）に含まれる、
 * オープンソースソフトウェアの、名前・版・ライセンス名と、ライセンスの本文（著作権表示を含む）を示す。
 * 一覧は、`pnpm licenses:generate` が出力した third-party-licenses.json（コミット済み。依存を更新したら、出力し直す）。
 * 本文が大きいため、ダイアログを開いたときに読み込む（別のチャンク。ダッシュボードの初期表示に含めない）。
 * 1 件ずつ、開閉できる（`details`）。既定は、閉じる。
 */

import { useEffect, useState, type ReactNode } from 'react';
import { MESSAGES } from '../i18n/messages.ts';
import { Modal } from './modal.tsx';

const TEXT = MESSAGES.licenses;

interface LicenseNotice {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly text: string;
}

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly notices: readonly LicenseNotice[] }
  | { readonly status: 'failed' };

export function LicensesDialog(props: { readonly onClose: () => void }): ReactNode {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    import('../third-party-licenses.json').then(
      (module) => {
        if (active) {
          setState({ status: 'ready', notices: module.default });
        }
      },
      () => {
        if (active) {
          setState({ status: 'failed' });
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <Modal title={TEXT.title} onClose={props.onClose} size="wide" testId="licenses-dialog">
      {state.status === 'loading' ? <p role="status">{TEXT.loading}</p> : null}
      {state.status === 'failed' ? (
        <p role="alert" className="form-error">
          {TEXT.loadFailed}
        </p>
      ) : null}
      {state.status === 'ready' ? (
        <>
          <p>{TEXT.intro}</p>
          <ul className="license-list" aria-label={TEXT.listLabel}>
            {state.notices.map((notice) => (
              <li key={`${notice.name}@${notice.version}`} data-testid="license-item">
                <details>
                  <summary>
                    <span className="license-name">{notice.name}</span>
                    <span className="license-version">{notice.version}</span>
                    <span className="license-kind">{notice.license}</span>
                  </summary>
                  <pre className="license-text">{notice.text}</pre>
                </details>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Modal>
  );
}
