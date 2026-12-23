/**
 * 画面のタイトルを本文の見出し（h1）に合わせるフック（usePageTitle）の単体テスト（V-154）。
 */

import { act, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePageTitle } from '../../../src/frontend/hooks/use-page-title.ts';
import { MESSAGES } from '../../../src/frontend/i18n/messages.ts';

let setBody: (body: ReactNode) => void = () => undefined;

function Host(props: { readonly initial: ReactNode }): ReactNode {
  const [body, setState] = useState<ReactNode>(props.initial);
  setBody = setState;
  usePageTitle();
  return <main id="main">{body}</main>;
}

/** MutationObserver のコールバックは、マイクロタスクで呼ばれるため、変更のあとに待つ。 */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

function titleWith(heading: string): string {
  return `${heading} - ${MESSAGES.appName}`;
}

beforeEach(() => {
  document.title = '';
  window.history.pushState(null, '', '/');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('画面のタイトル（usePageTitle）', () => {
  it('見出しがなければアプリ名。見出しが読み込み後に現れたら、そのタイトルにする', async () => {
    render(<Host initial={<p>読み込み中</p>} />);
    expect(document.title).toBe(MESSAGES.appName);
    act(() => {
      setBody(<h1>観点の詳細</h1>);
    });
    await flush();
    expect(document.title).toBe(titleWith('観点の詳細'));
  });

  it('見出しの文字が変わったら追従する。状態のバッジ（子要素）の文字は含めない', async () => {
    render(
      <Host
        initial={
          <h1>
            設備A<span>稼働中</span>
          </h1>
        }
      />,
    );
    expect(document.title).toBe(titleWith('設備A'));
    act(() => {
      setBody(
        <h1>
          設備B<span>停止</span>
        </h1>,
      );
    });
    await flush();
    expect(document.title).toBe(titleWith('設備B'));
  });

  it('読み取った結果が現在のタイトルと同じなら、document.title に書かない', async () => {
    render(<Host initial={<h1>一覧</h1>} />);
    const setter = vi.fn();
    const original = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
    Object.defineProperty(document, 'title', {
      configurable: true,
      get: () => original?.get?.call(document) as string,
      set: (value: string) => {
        setter(value);
        original?.set?.call(document, value);
      },
    });
    try {
      act(() => {
        setBody(<h1>一覧</h1>);
      });
      await flush();
      expect(setter).not.toHaveBeenCalled();
      act(() => {
        setBody(<h1>詳細</h1>);
      });
      await flush();
      expect(setter).toHaveBeenCalledExactlyOnceWith(titleWith('詳細'));
    } finally {
      Reflect.deleteProperty(document, 'title');
    }
  });

  it('見出しと無関係な変化（表の更新など）では、見出しを読み直さない', async () => {
    render(
      <Host
        initial={
          <>
            <h1>一覧</h1>
            <table>
              <tbody>
                <tr>
                  <td>1</td>
                </tr>
              </tbody>
            </table>
          </>
        }
      />,
    );
    const main = screen.getByRole('main');
    const spy = vi.spyOn(main, 'querySelector');
    act(() => {
      setBody(
        <>
          <h1>一覧</h1>
          <table>
            <tbody>
              <tr>
                <td>2</td>
              </tr>
              <tr>
                <td>3</td>
              </tr>
            </tbody>
          </table>
        </>,
      );
    });
    await flush();
    expect(spy).not.toHaveBeenCalled();
  });

  it('アンマウントすると、監視をやめる（その後の変化でタイトルを変えない）', async () => {
    const { unmount } = render(<Host initial={<h1>一覧</h1>} />);
    const main = document.getElementById('main');
    unmount();
    document.title = 'そのまま';
    const detached = document.createElement('h1');
    detached.textContent = '新しい';
    main?.append(detached);
    await flush();
    expect(document.title).toBe('そのまま');
  });
});
