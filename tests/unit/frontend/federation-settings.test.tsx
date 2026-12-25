/**
 * 連携先の設定（SC-11。UC-15。ADR-0024）の画面テスト。
 * 項目は 1 行 1 項目。接続先の URL は、設定済みなら入力欄に表示する（伏字にしない）。テナント名・コンテキストのURL・有効／無効、保存、接続の確認、
 * 入力の検証、モックの環境の案内、参照だけの権限。
 */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../support/frontend.ts';
import {
  callsOf,
  errorBody,
  loginWith,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';

const SETTINGS = {
  tenant: 'smart_farm_monitoring',
  contextUrl: 'https://example.test/context.jsonld',
  enabled: false,
};

function settingsResponse(overrides: Record<string, unknown> = {}) {
  return {
    mode: 'ngsi-ld',
    settings: SETTINGS,
    endpoint: { configured: false },
    ...overrides,
  };
}

function routes(federationSettings: unknown, extra: Routes = {}): Routes {
  return {
    'GET /ingestion/settings': () => jsonResponse({ sources: [] }),
    'GET /ingestion/logs': () => jsonResponse({ items: [], nextCursor: null }),
    'GET /federation/logs': () =>
      jsonResponse({
        items: [],
        nextCursor: null,
        queue: { PENDING: 0, SENT: 0, FAILED: 0, HELD: 0, EXPIRED: 0 },
      }),
    'GET /federation/settings': () => jsonResponse(federationSettings),
    ...extra,
  };
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

/** ページの「連携先の設定」ボタンで、ダイアログを開く。設定を読み込んで、フォームが出るまで待つ。 */
async function panel(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: '連携先の設定' }));
  await screen.findByTestId('federation-endpoint-status');
  return screen.getByRole('dialog', { name: '連携先の設定' });
}

describe('連携先の設定の表示', () => {
  it('テナント名・コンテキストのURL・有効／無効と、接続先の状態（未設定）を示す。接続先の入力欄は、空', async () => {
    renderApp('/settings/ingestion/federation', routes(settingsResponse()));
    const scope = await panel();

    expect(within(scope).getByLabelText<HTMLInputElement>('テナント名').value).toBe(
      'smart_farm_monitoring',
    );
    expect(within(scope).getByLabelText<HTMLInputElement>('コンテキストのURL').value).toBe(
      'https://example.test/context.jsonld',
    );
    expect(within(scope).getByLabelText<HTMLInputElement>('連携を有効にする').checked).toBe(false);
    expect(within(scope).getByTestId('federation-endpoint-status').textContent).toContain('未設定');
    expect(within(scope).getByLabelText<HTMLInputElement>('接続先の URL').value).toBe('');
  });

  it('接続先が設定済みなら、設定済みと更新日時を示し、接続先の URL を、伏字にせず、入力欄に表示する', async () => {
    renderApp(
      '/settings/ingestion/federation',
      routes(
        settingsResponse({
          settings: { ...SETTINGS, enabled: true },
          endpoint: {
            configured: true,
            url: 'https://dummy.example.test/v1',
            updatedAt: '2026-11-13T03:00:00.000Z',
          },
        }),
      ),
    );
    const scope = await panel();

    const status = within(scope).getByTestId('federation-endpoint-status').textContent;
    expect(status).toContain('設定済み');
    expect(status).toContain('2026');
    expect(within(scope).getByLabelText<HTMLInputElement>('連携を有効にする').checked).toBe(true);
    const input = within(scope).getByLabelText<HTMLInputElement>('接続先の URL');
    expect(input.value).toBe('https://dummy.example.test/v1');
    expect(input.type).not.toBe('password');
  });

  it('項目は、1 行に 1 項目で、縦に並べる（横に並べるグリッドを使わない）', async () => {
    renderApp('/settings/ingestion/federation', routes(settingsResponse()));
    const scope = await panel();

    const stack = scope.querySelector('.form-stack');
    expect(stack).not.toBeNull();
    expect(scope.querySelector('.form-grid')).toBeNull();
    const labels = Array.from(stack?.querySelectorAll('.field') ?? []).map((field) =>
      field.getAttribute('data-field'),
    );
    expect(labels).toEqual(['endpoint', 'tenant', 'contextUrl', 'enabled']);
  });

  it('モックの環境では、設定が使われない旨を示す', async () => {
    renderApp('/settings/ingestion/federation', routes(settingsResponse({ mode: 'mock' })));
    const scope = await panel();

    expect(within(scope).getByTestId('federation-mock-note').textContent).toContain('モック');
  });
});

describe('連携先の設定の保存', () => {
  it('接続先・テナント名・コンテキストのURL・有効を送って保存する。開き直すと、保存した接続先の URL を入力欄に表示し、設定済みを示す', async () => {
    let saved = false;
    const { calls } = renderApp(
      '/settings/ingestion/federation',
      routes(settingsResponse(), {
        'GET /federation/settings': () =>
          jsonResponse(
            saved
              ? settingsResponse({
                  settings: { ...SETTINGS, tenant: 'my_tenant', enabled: true },
                  endpoint: {
                    configured: true,
                    url: 'https://platform.example.test/api/orion/ngsi-ld/v1',
                    updatedAt: '2026-11-13T03:00:00.000Z',
                  },
                })
              : settingsResponse(),
          ),
        'PUT /federation/settings': () => {
          saved = true;
          return jsonResponse(
            settingsResponse({
              settings: { ...SETTINGS, tenant: 'my_tenant', enabled: true },
              endpoint: {
                configured: true,
                url: 'https://platform.example.test/api/orion/ngsi-ld/v1',
                updatedAt: '2026-11-13T03:00:00.000Z',
              },
            }),
          );
        },
      }),
    );
    const scope = await panel();

    fireEvent.change(within(scope).getByLabelText('接続先の URL'), {
      target: { value: 'https://platform.example.test/api/orion/ngsi-ld/v1' },
    });
    fireEvent.change(within(scope).getByLabelText('テナント名'), {
      target: { value: 'my_tenant' },
    });
    fireEvent.click(within(scope).getByLabelText('連携を有効にする'));
    fireEvent.click(within(scope).getByRole('button', { name: '連携先の設定を保存' }));

    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/federation/settings')).toHaveLength(1);
    });
    expect(callsOf(calls, 'PUT', '/federation/settings')[0]?.body).toEqual({
      settings: {
        tenant: 'my_tenant',
        contextUrl: 'https://example.test/context.jsonld',
        enabled: true,
      },
      endpoint: 'https://platform.example.test/api/orion/ngsi-ld/v1',
    });
    // 保存に成功したら、ダイアログを閉じて、結果をページに示す
    expect((await screen.findByTestId('federation-settings-result')).textContent).toContain(
      '保存しました',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toContain('platform.example.test');

    // 開き直すと、保存した接続先の URL が、入力欄に表示される
    const reopened = await panel();
    expect(within(reopened).getByLabelText<HTMLInputElement>('接続先の URL').value).toBe(
      'https://platform.example.test/api/orion/ngsi-ld/v1',
    );
    expect(within(reopened).getByTestId('federation-endpoint-status').textContent).toContain(
      '設定済み',
    );
    // 開き直したとき、前回の保存の結果は、消える
    expect(screen.queryByTestId('federation-settings-result')).toBeNull();
  });

  it('接続先の URL を変えずに保存すると、接続先を送らない（変更履歴に、接続先の更新を残さない）', async () => {
    const { calls } = renderApp(
      '/settings/ingestion/federation',
      routes(
        settingsResponse({ endpoint: { configured: true, url: 'https://dummy.example.test/v1' } }),
        {
          'PUT /federation/settings': () => jsonResponse(settingsResponse()),
        },
      ),
    );
    const scope = await panel();

    fireEvent.change(within(scope).getByLabelText('テナント名'), {
      target: { value: 'other_tenant' },
    });
    fireEvent.click(within(scope).getByRole('button', { name: '連携先の設定を保存' }));

    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/federation/settings')).toHaveLength(1);
    });
    expect(callsOf(calls, 'PUT', '/federation/settings')[0]?.body).toEqual({
      settings: { ...SETTINGS, tenant: 'other_tenant' },
    });
  });

  it('接続先の入力が空なら、接続先を送らない（保存済みの接続先を保つ）', async () => {
    const { calls } = renderApp(
      '/settings/ingestion/federation',
      routes(settingsResponse({ endpoint: { configured: true } }), {
        'PUT /federation/settings': () => jsonResponse(settingsResponse()),
      }),
    );
    const scope = await panel();

    fireEvent.change(within(scope).getByLabelText('テナント名'), {
      target: { value: 'other_tenant' },
    });
    fireEvent.click(within(scope).getByRole('button', { name: '連携先の設定を保存' }));

    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/federation/settings')).toHaveLength(1);
    });
    expect(callsOf(calls, 'PUT', '/federation/settings')[0]?.body).toEqual({
      settings: { ...SETTINGS, tenant: 'other_tenant' },
    });
  });

  it.each([
    ['接続先が URL でない', '接続先の URL', 'not-a-url', '接続先は、http または https'],
    ['テナント名が不正', 'テナント名', 'Bad Tenant', 'テナント名は'],
    ['コンテキストが URL でない', 'コンテキストのURL', 'x', 'コンテキストのURLは'],
  ])('入力の検証: %s は、項目のエラーを示し、送らない', async (_name, label, value, message) => {
    const { calls } = renderApp('/settings/ingestion/federation', routes(settingsResponse()));
    const scope = await panel();

    fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
    fireEvent.click(within(scope).getByRole('button', { name: '連携先の設定を保存' }));

    expect(await within(scope).findByText(message, { exact: false })).toBeDefined();
    expect(callsOf(calls, 'PUT', '/federation/settings')).toHaveLength(0);
  });

  it('サーバーの項目のエラー（接続先が未設定のまま有効）を、示す', async () => {
    renderApp(
      '/settings/ingestion/federation',
      routes(settingsResponse(), {
        'PUT /federation/settings': () =>
          errorBody(400, 'VALIDATION_ERROR', '入力内容に誤りがあります。', [
            { name: 'settings.enabled', message: '接続先を設定してから、有効にしてください。' },
          ]),
      }),
    );
    const scope = await panel();

    fireEvent.click(within(scope).getByLabelText('連携を有効にする'));
    fireEvent.click(within(scope).getByRole('button', { name: '連携先の設定を保存' }));

    expect(
      await within(scope).findByText('接続先を設定してから、有効にしてください。'),
    ).toBeDefined();
  });
});

describe('接続の確認', () => {
  it('結果（成功・失敗）のメッセージを示す', async () => {
    let ok = true;
    const { calls } = renderApp(
      '/settings/ingestion/federation',
      routes(settingsResponse({ endpoint: { configured: true } }), {
        'POST /federation/test': () =>
          jsonResponse(
            ok
              ? { ok: true, message: '農業情報基盤に接続できました。' }
              : { ok: false, message: '農業情報基盤に接続できません' },
          ),
      }),
    );
    const scope = await panel();

    fireEvent.click(within(scope).getByRole('button', { name: '接続を確認' }));
    const success = await within(scope).findByTestId('federation-test-result');
    expect(success.textContent).toContain('農業情報基盤に接続できました。');
    expect(success.className).toContain('form-success');

    ok = false;
    fireEvent.click(within(scope).getByRole('button', { name: '接続を確認' }));
    await waitFor(() => {
      expect(within(scope).getByTestId('federation-test-result').textContent).toContain(
        '農業情報基盤に接続できません',
      );
    });
    expect(within(scope).getByTestId('federation-test-result').className).toContain('form-error');
    expect(callsOf(calls, 'POST', '/federation/test')).toHaveLength(2);
  });
});

describe('権限', () => {
  it('参照だけの権限（ingestion:read）では、入力は変更できず、保存・接続の確認の操作も、ない', async () => {
    renderApp('/settings/ingestion/federation', routes(settingsResponse()), {
      login: loginWith(['ingestion:read']),
    });
    const scope = await panel();

    expect(within(scope).getByLabelText<HTMLInputElement>('テナント名').readOnly).toBe(true);
    expect(within(scope).getByLabelText<HTMLInputElement>('連携を有効にする').disabled).toBe(true);
    expect(within(scope).queryByRole('button', { name: '連携先の設定を保存' })).toBeNull();
    expect(within(scope).queryByRole('button', { name: '接続を確認' })).toBeNull();
  });
});

describe('連携先の設定のダイアログ', () => {
  it('ページには、設定のフォームを置かず、「連携先の設定」ボタンで、ダイアログを開く。✕・Esc で、保存せずに閉じる', async () => {
    const { calls } = renderApp('/settings/ingestion/federation', routes(settingsResponse()));
    await screen.findByTestId('federation-queue');

    expect(screen.queryByTestId('federation-endpoint-status')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();

    const scope = await panel();
    expect(within(scope).getByRole('heading', { name: '連携先の設定' })).toBeDefined();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.queryByTestId('federation-settings-result')).toBeNull();
    expect(callsOf(calls, 'PUT', '/federation/settings')).toHaveLength(0);
  });

  it('保存に失敗したときは、ダイアログを閉じず、結果もページに示さない', async () => {
    renderApp(
      '/settings/ingestion/federation',
      routes(settingsResponse(), {
        'PUT /federation/settings': () =>
          errorBody(400, 'VALIDATION_ERROR', '入力内容に誤りがあります。', [
            { name: 'settings.enabled', message: '接続先を設定してから、有効にしてください。' },
          ]),
      }),
    );
    const scope = await panel();

    fireEvent.click(within(scope).getByLabelText('連携を有効にする'));
    fireEvent.click(within(scope).getByRole('button', { name: '連携先の設定を保存' }));

    expect(
      await within(scope).findByText('接続先を設定してから、有効にしてください。'),
    ).toBeDefined();
    expect(screen.getByRole('dialog', { name: '連携先の設定' })).toBeDefined();
    expect(screen.queryByTestId('federation-settings-result')).toBeNull();
  });

  it('ページ見出しの「連携先の設定」と「最新の状況を読み込む」は、間隔を保つ、ボタンの並び（page-meta-actions）に入る', async () => {
    renderApp('/settings/ingestion/federation', routes(settingsResponse()));
    await screen.findByTestId('federation-queue');

    const open = screen.getByRole('button', { name: '連携先の設定' });
    const reload = screen.getByRole('button', { name: '最新の状況を読み込む' });
    const group = open.closest('.page-meta-actions');
    expect(group).not.toBeNull();
    expect(group?.contains(reload)).toBe(true);
  });
});

describe('連携先の設定: 編集中にサーバーの値が変わったとき', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** 60 秒の読み直しを進めて、応答を反映させる。 */
  async function refreshOnce(): Promise<void> {
    await vi.advanceTimersByTimeAsync(60_000);
  }

  function otherRoutes(isOther: () => boolean): Routes {
    return routes(settingsResponse(), {
      'GET /federation/settings': () =>
        jsonResponse(
          isOther()
            ? settingsResponse({ settings: { ...SETTINGS, tenant: 'other_tenant' } })
            : settingsResponse(),
        ),
    });
  }

  it('編集中なら、入力を消さず、「最新の内容を読み込む」を示す。選ぶと、最新の値に入れ替わる', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval'] });
    let other = false;
    renderApp(
      '/settings/ingestion/federation',
      otherRoutes(() => other),
    );
    const scope = await panel();

    fireEvent.change(within(scope).getByLabelText('コンテキストのURL'), {
      target: { value: 'https://typing.example.test/ctx.jsonld' },
    });
    other = true;
    await refreshOnce();

    const notice = await within(scope).findByTestId('federation-settings-stale');
    expect(notice.textContent).toContain('別の管理者が設定を変更しました');
    expect(within(scope).getByLabelText<HTMLInputElement>('コンテキストのURL').value).toBe(
      'https://typing.example.test/ctx.jsonld',
    );
    expect(within(scope).getByLabelText<HTMLInputElement>('テナント名').value).toBe(
      'smart_farm_monitoring',
    );

    fireEvent.click(within(notice).getByRole('button', { name: '最新の内容を読み込む' }));

    await waitFor(() => {
      expect(within(scope).getByLabelText<HTMLInputElement>('テナント名').value).toBe(
        'other_tenant',
      );
    });
    expect(within(scope).getByLabelText<HTMLInputElement>('コンテキストのURL').value).toBe(
      SETTINGS.contextUrl,
    );
    expect(within(scope).queryByTestId('federation-settings-stale')).toBeNull();
  });

  it('編集していなければ、通知なしで、最新の値に入れ替わる', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval'] });
    let other = false;
    renderApp(
      '/settings/ingestion/federation',
      otherRoutes(() => other),
    );
    const scope = await panel();

    other = true;
    await refreshOnce();

    await waitFor(() => {
      expect(within(scope).getByLabelText<HTMLInputElement>('テナント名').value).toBe(
        'other_tenant',
      );
    });
    expect(within(scope).queryByTestId('federation-settings-stale')).toBeNull();
  });
});
