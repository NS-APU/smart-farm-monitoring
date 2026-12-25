/**
 * 設備ごとの「接続設定」のダイアログ（SC-10。ADR-0026・ADR-0031。ADR-0022 の接続の項目・検証）の画面テスト。
 * ロボット・環境センサーの行の「接続設定」から開く（ハウスにはない。取り込みの参照権限 ingestion:read が必要）。
 * ファイルパス・取得間隔・自動取り込みの有効／無効（取り込みの設定）と、接続（プロトコル・ホスト名・ポート・認証方式）を、縦に並べて設定する。
 * 検証は共有のスキーマ（項目ごとにエラー）、保存は、取り込みの設定 → 接続の順、認証情報は書き込み専用、その設備だけの接続テスト、
 * 同じ種別の設備からのコピー（認証情報は写さない）、接続を未設定に戻す、設備の登録・修正のダイアログには接続の欄がないこと、
 * 設備 ID の説明（SC-10-5）、登録後の案内（SC-10-9）。値はすべて合成データ。
 */

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { equipmentTree, jsonResponse } from '../../support/frontend.ts';
import {
  at,
  callsOf,
  errorBody,
  loginWith,
  renderApp,
  type Routes,
} from '../../support/management-frontend.ts';

const CONNECTION = {
  type: 'HTTP',
  protocol: 'HTTPS',
  host: 'fileserver.example.ac.jp',
  port: 8443,
  authMethod: 'API_KEY',
  apiKeyHeaderName: 'X-Auth-Token',
};
const BASIC = { ...CONNECTION, authMethod: 'BASIC' };
const BEARER = { ...CONNECTION, authMethod: 'BEARER' };
const UPDATED_AT = '2026-11-09T02:00:00.000Z';
const DUMMY_PASSWORD = 'dummy-password-0123';

const SAVED_EQUIPMENT = {
  equipmentId: 'ROBOT-02',
  equipmentType: 'ROBOT',
  name: 'ロボット2',
  facilityId: 'HOUSE-01',
  isDeleted: false,
  createdAt: '2026-10-01T00:00:00.000Z',
};

/** 設備の取り込みの状況（既定: ROBOT-01。設備ごとの接続あり・認証情報は未設定）。 */
function status(overrides: Record<string, unknown> = {}) {
  return {
    equipmentId: 'ROBOT-01',
    name: '収穫ロボット1',
    sourceFilePath: '/data/robot-01.json',
    connection: BASIC,
    credentials: { state: 'NOT_CONFIGURED' },
    autoIngestEnabled: true,
    lastStartedAt: null,
    lastResult: null,
    lastSuccessAt: null,
    lastDataAt: null,
    ...overrides,
  };
}

function sourceOf(
  sourceId: string,
  kind: 'ROBOT' | 'SENSOR',
  equipment: readonly unknown[],
): Record<string, unknown> {
  return {
    sourceId,
    kind,
    profileId: `${sourceId}-v1`,
    formatProfile: { versionLabel: 'v0.1', status: 'PROVISIONAL' },
    lastStartedAt: null,
    lastSuccessAt: null,
    equipment,
    isRunning: false,
  };
}

/** 取り込みの応答。既定: ロボット（ROBOT-01）・センサー（SENSOR-01）。 */
function settings(
  robots: readonly unknown[] = [status()],
  sensors: readonly unknown[] = [
    status({
      equipmentId: 'SENSOR-01',
      name: '環境センサー1',
      sourceFilePath: '/data/sensor-01.json',
      connection: { ...CONNECTION, host: 'sensor.example.ac.jp' },
    }),
  ],
) {
  return {
    sources: [
      sourceOf('robot', 'ROBOT', robots),
      sourceOf('environment-sensor', 'SENSOR', sensors),
    ],
  };
}

function routes(extra: Routes = {}, response: unknown = settings()): Routes {
  return {
    'GET /ingestion/settings': () => jsonResponse(response),
    'PUT /ingestion/equipment/ROBOT-01/settings': () => jsonResponse(SAVED_EQUIPMENT),
    'PUT /ingestion/equipment/SENSOR-01/settings': () => jsonResponse(SAVED_EQUIPMENT),
    'PUT /equipment/ROBOT-01': () => jsonResponse(SAVED_EQUIPMENT),
    'PUT /equipment/SENSOR-01': () => jsonResponse(SAVED_EQUIPMENT),
    'PUT /equipment/HOUSE-01': () => jsonResponse(SAVED_EQUIPMENT),
    ...extra,
  };
}

function connectionResponse(overrides: Record<string, unknown> = {}) {
  return {
    equipmentId: 'ROBOT-01',
    connection: BASIC,
    credentials: { state: 'NOT_CONFIGURED' },
    ...overrides,
  };
}

beforeEach(() => {
  window.history.pushState(null, '', '/');
});

/** 修正のダイアログを開く（行: 0 = ハウス、1 = ロボット、2 = センサー）。 */
async function openEdit(rowIndex = 1): Promise<HTMLElement> {
  const rows = await screen.findAllByTestId('equipment-row');
  fireEvent.click(within(at(rows, rowIndex)).getByRole('button', { name: '修正' }));
  return screen.findByTestId('equipment-edit');
}

/** 設備ごとの「接続設定」のダイアログを開く（既定: ロボット ROBOT-01。環境センサーは SENSOR-01）。 */
async function openConnect(equipmentId = 'ROBOT-01'): Promise<HTMLElement> {
  await screen.findAllByTestId('equipment-row');
  fireEvent.click(screen.getByTestId(`equipment-connect-${equipmentId}`));
  return screen.findByTestId('connection-settings');
}

/** 接続の欄が、読み込まれるまで待つ。 */
async function connectionOf(form: HTMLElement): Promise<HTMLElement> {
  const section = await within(form).findByTestId('equipment-connection');
  await within(section).findByLabelText('ホスト', { exact: false });
  return section;
}

async function openConnection(
  equipmentId = 'ROBOT-01',
): Promise<{ form: HTMLElement; section: HTMLElement }> {
  const form = await openConnect(equipmentId);
  return { form, section: await connectionOf(form) };
}

/** ロボット・環境センサーの登録のダイアログを開く。 */
async function openChild(): Promise<HTMLElement> {
  await screen.findAllByTestId('equipment-row');
  fireEvent.click(screen.getByRole('button', { name: 'ロボット・環境センサーの登録' }));
  return screen.getByRole('form', { name: 'ロボット・環境センサーを登録' });
}

function choose(scope: HTMLElement, label: string, value: string): void {
  fireEvent.change(within(scope).getByLabelText(label, { exact: false }), { target: { value } });
}

function fillChild(form: HTMLElement, id = 'ROBOT-02', name = 'ロボット2'): void {
  choose(form, '親のハウス', 'HOUSE-01');
  choose(form, '設備ID', id);
  choose(form, '名称', name);
}

function indexOfCall(
  calls: readonly { method: string; path: string }[],
  method: string,
  path: string,
): number {
  return calls.findIndex((call) => call.method === method && call.path === path);
}

describe('接続設定のダイアログの表示・出し分け', () => {
  it('ロボットの行の「接続設定」で、ダイアログが開く。対象の設備と、「取り込みの設定」の欄（接続方式の選択はなく、プロトコル・ホスト名・ポート番号・認証方式）を表示する', async () => {
    renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();

    expect(screen.getByRole('dialog', { name: '接続設定' })).toBeDefined();
    expect(screen.getByTestId('connection-settings-dialog')).toBeDefined();
    expect(within(form).getByTestId('connection-settings-target').textContent).toContain(
      '収穫ロボット1（ROBOT-01）',
    );
    expect(within(section).getByText('取り込みの設定')).toBeDefined();
    expect(within(section).queryByText('取り込み元の接続')).toBeNull();
    expect(within(section).queryByLabelText('接続方式', { exact: false })).toBeNull();
    expect(within(section).getByLabelText('プロトコル', { exact: false })).toBeDefined();
    expect(within(section).getByLabelText('ホスト', { exact: false })).toBeDefined();
    expect(within(section).getByLabelText('ポート', { exact: false })).toBeDefined();
    expect(within(section).getByLabelText('認証方式', { exact: false })).toBeDefined();
  });

  it('入力欄は縦に並ぶ: コピー・ファイルパス・取得間隔・自動取り込みを有効にする・プロトコル・ホスト名・ポート番号・認証方式の順', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    const controls = [
      within(section).getByTestId('equipment-connection-copy'),
      within(section).getByLabelText('ファイルパス', { exact: false }),
      within(section).getByLabelText('取得間隔', { exact: false }),
      within(section).getByTestId('connection-auto-ingest'),
      within(section).getByLabelText('プロトコル', { exact: false }),
      within(section).getByLabelText('ホスト', { exact: false }),
      within(section).getByLabelText('ポート', { exact: false }),
      within(section).getByLabelText('認証方式', { exact: false }),
    ];
    controls.forEach((control, index) => {
      const next = controls[index + 1];
      if (next !== undefined) {
        expect(
          control.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeGreaterThan(0);
      }
    });
    expect(within(section).getByText('自動取り込みを有効にする')).toBeDefined();
  });

  it('各入力のヒントは、ラベル横の「？」のヘルプ（「{ラベル}の説明」のボタン）に出す。押すと、説明が開く', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    for (const name of [
      'ほかの設備の接続をコピー',
      'ファイルパス',
      '取得間隔',
      '自動取り込みを有効にする',
      'ホスト名（FQDN・IP アドレス）',
      'ポート番号',
    ]) {
      expect(within(section).getByRole('button', { name: `${name}の説明` })).toBeDefined();
    }
    const button = within(section).getByRole('button', { name: 'ポート番号の説明' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(
      within(section).getByText('省略すると、HTTPS は 443、HTTP は 80 を使います。'),
    ).toBeDefined();
  });

  it('自動取り込みを有効にする欄は、設備の設定を表示する（既定は有効。無効の設備は、外れている）。外した影響は、ヘルプに示す', async () => {
    const view = renderApp('/settings/equipment', routes());
    let { section } = await openConnection();
    expect(within(section).getByTestId<HTMLInputElement>('connection-auto-ingest').checked).toBe(
      true,
    );
    view.unmount();

    const tree = equipmentTree();
    const sensor = tree.facilities[0]?.children[1];
    if (sensor !== undefined) {
      Object.assign(sensor, { autoIngestEnabled: false });
    }
    renderApp('/settings/equipment', routes({ 'GET /equipment': () => jsonResponse(tree) }));
    ({ section } = await openConnection('SENSOR-01'));
    expect(within(section).getByTestId<HTMLInputElement>('connection-auto-ingest').checked).toBe(
      false,
    );
    fireEvent.click(
      within(section).getByRole('button', { name: '自動取り込みを有効にするの説明' }),
    );
    expect(within(section).getByText('手動のみの運用になり', { exact: false })).toBeDefined();
    expect(
      within(section).getByText('「データが古い」の警告も出なくなります', { exact: false }),
    ).toBeDefined();
  });

  it('環境センサーの「接続設定」のダイアログにも、接続の欄がある（その設備の接続を表示する）', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection('SENSOR-01');

    expect(within(section).getByLabelText<HTMLInputElement>('ホスト', { exact: false }).value).toBe(
      'sensor.example.ac.jp',
    );
  });

  it('ハウスの行には、「接続設定」のボタンを出さない（ロボット・環境センサーの行にだけ出す）。ハウスの修正のダイアログにも、接続の欄はない', async () => {
    renderApp('/settings/equipment', routes());
    const rows = await screen.findAllByTestId('equipment-row');

    expect(within(at(rows, 0)).queryByTestId('equipment-connect-HOUSE-01')).toBeNull();
    expect(within(at(rows, 0)).queryByRole('button', { name: /接続設定/ })).toBeNull();
    expect(
      within(at(rows, 1)).getByRole('button', { name: '収穫ロボット1の接続設定' }).textContent,
    ).toBe('接続設定');
    expect(within(at(rows, 2)).getByTestId('equipment-connect-SENSOR-01')).toBeDefined();
    fireEvent.click(within(at(rows, 0)).getByRole('button', { name: '修正' }));
    const house = await screen.findByTestId('equipment-edit');
    expect(within(house).queryByTestId('equipment-connection')).toBeNull();
  });

  it('ロボット・環境センサーの登録のダイアログには、ファイルパス・取得間隔・接続の欄がなく、「登録したあと、一覧の「接続設定」で設定します」の案内を示す', async () => {
    renderApp('/settings/equipment', routes());
    const form = await openChild();

    expect(within(form).queryByTestId('equipment-connection')).toBeNull();
    expect(within(form).queryByLabelText('ファイルパス', { exact: false })).toBeNull();
    expect(within(form).queryByLabelText('取得間隔', { exact: false })).toBeNull();
    expect(within(form).queryByLabelText('ホスト', { exact: false })).toBeNull();
    expect(within(form).queryByLabelText('プロトコル', { exact: false })).toBeNull();
    expect(within(form).queryByLabelText('認証方式', { exact: false })).toBeNull();
    expect(within(form).queryByTestId('equipment-file-path-guide')).toBeNull();
    expect(within(form).getByTestId('equipment-connection-after-register').textContent).toBe(
      'ファイルパス・取得間隔・接続は、登録したあと、一覧の「接続設定」で設定します。',
    );
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }));

    // ハウスの登録のダイアログには、案内も、接続の欄も出さない
    fireEvent.click(screen.getByRole('button', { name: 'ハウスの登録' }));
    const house = screen.getByRole('form', { name: 'ハウスを登録' });
    expect(within(house).queryByTestId('equipment-connection-after-register')).toBeNull();
    expect(within(house).queryByTestId('equipment-connection')).toBeNull();
  });

  it('ロボット・環境センサーの修正のダイアログにも、ファイルパス・取得間隔・接続・自動取り込みの欄はない（名称・親のハウス・データ上の識別子だけ）', async () => {
    renderApp('/settings/equipment', routes());
    const form = await openEdit();

    expect(within(form).queryByTestId('equipment-connection')).toBeNull();
    expect(within(form).queryByLabelText('ファイルパス', { exact: false })).toBeNull();
    expect(within(form).queryByLabelText('取得間隔', { exact: false })).toBeNull();
    expect(within(form).queryByLabelText('ホスト', { exact: false })).toBeNull();
    expect(within(form).queryByLabelText('自動取り込み', { exact: false })).toBeNull();
    expect(within(form).queryByTestId('equipment-connection-after-register')).toBeNull();
    expect(within(form).getByLabelText('名称', { exact: false })).toBeDefined();
    expect(within(form).getByLabelText('親のハウス', { exact: false })).toBeDefined();
  });

  it('取り込みの参照権限（ingestion:read）がない利用者には、「接続設定」のボタンを出さず、取り込みの設定を取得しない', async () => {
    const { calls } = renderApp('/settings/equipment', routes(), {
      login: loginWith(['equipment:manage']),
    });
    await screen.findAllByTestId('equipment-row');

    expect(screen.queryByTestId('equipment-connect-ROBOT-01')).toBeNull();
    expect(screen.queryByRole('button', { name: /接続設定/ })).toBeNull();
    const form = await openEdit();
    expect(within(form).queryByTestId('equipment-connection')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }));
    const child = await openChild();
    expect(within(child).queryByTestId('equipment-connection')).toBeNull();
    expect(calls.filter((call) => call.path.startsWith('/ingestion'))).toEqual([]);
  });

  it('設備を変更する権限（equipment:manage）がなくても、取り込みの参照権限があれば、「接続設定」を開ける', async () => {
    renderApp('/settings/equipment', routes(), { login: loginWith(['ingestion:read']) });
    const { form } = await openConnection();

    expect(within(form).getByTestId('connection-settings-target').textContent).toContain(
      'ROBOT-01',
    );
  });

  it('設定の権限（ingestion:configure）がない利用者には、入力を読み取り専用にし、保存のボタンを出さず、「閉じる」にする。認証情報の入力・コピー・解除は、出さない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes(
        {},
        settings([status({ credentials: { state: 'CONFIGURED', updatedAt: UPDATED_AT } })]),
      ),
      { login: loginWith(['equipment:manage', 'ingestion:read', 'ingestion:run']) },
    );
    const { form, section } = await openConnection();

    expect(
      within(section).getByLabelText<HTMLInputElement>('ファイルパス', { exact: false }).readOnly,
    ).toBe(true);
    expect(
      within(section).getByLabelText<HTMLSelectElement>('取得間隔', { exact: false }).disabled,
    ).toBe(true);
    expect(within(section).getByTestId<HTMLInputElement>('connection-auto-ingest').disabled).toBe(
      true,
    );
    expect(
      within(section).getByLabelText<HTMLSelectElement>('プロトコル', { exact: false }).disabled,
    ).toBe(true);
    expect(
      within(section).getByLabelText<HTMLInputElement>('ホスト', { exact: false }).readOnly,
    ).toBe(true);
    expect(
      within(section).getByLabelText<HTMLInputElement>('ポート', { exact: false }).readOnly,
    ).toBe(true);
    expect(
      within(section).getByLabelText<HTMLSelectElement>('認証方式', { exact: false }).disabled,
    ).toBe(true);
    expect(within(section).getByTestId('equipment-connection-readonly')).toBeDefined();
    expect(within(form).queryByRole('button', { name: '保存' })).toBeNull();
    expect(within(form).queryByRole('button', { name: 'キャンセル' })).toBeNull();
    // 認証情報は、状態だけ
    expect(within(section).getByTestId('equipment-credentials-status').textContent).toContain(
      '設定済み',
    );
    expect(within(section).queryByLabelText('パスワード', { exact: false })).toBeNull();
    expect(within(section).queryByRole('button', { name: '認証情報を保存' })).toBeNull();
    expect(within(section).queryByTestId('equipment-connection-copy')).toBeNull();
    expect(within(section).queryByTestId('equipment-connection-remove')).toBeNull();
    // 接続テストは、実行の権限があれば、できる
    expect(within(section).getByRole('button', { name: '接続テスト' })).toBeDefined();

    fireEvent.click(within(form).getByRole('button', { name: '閉じる' }));
    expect(screen.queryByTestId('connection-settings')).toBeNull();
    expect(calls.filter((call) => call.method === 'PUT')).toEqual([]);
  });

  it('実行の権限（ingestion:run）がなければ、接続テストのボタンを出さない', async () => {
    renderApp('/settings/equipment', routes(), {
      login: loginWith(['equipment:manage', 'ingestion:read', 'ingestion:configure']),
    });
    const { section } = await openConnection();

    expect(within(section).queryByRole('button', { name: '接続テスト' })).toBeNull();
    expect(within(section).getByTestId('equipment-connection-remove')).toBeDefined();
  });

  it('接続の情報を取得できないときは、その旨を示し、入力欄を出さず、保存できない（接続の状態が分からないまま保存しない）', async () => {
    const { calls } = renderApp('/settings/equipment', {
      'GET /ingestion/settings': () => errorBody(500, 'INTERNAL_ERROR', '取得できません'),
      'PUT /ingestion/equipment/ROBOT-01/settings': () => jsonResponse(SAVED_EQUIPMENT),
    });
    const form = await openConnect();

    expect((await within(form).findByTestId('equipment-connection-loading')).textContent).toContain(
      '接続の情報を取得できません',
    );
    expect(within(form).queryByLabelText('ホスト', { exact: false })).toBeNull();
    expect(within(form).getByRole<HTMLButtonElement>('button', { name: '保存' }).disabled).toBe(
      true,
    );
    expect(calls.filter((call) => call.method === 'PUT')).toEqual([]);
  });
});

describe('接続の入力（初期値・案内・警告）', () => {
  it('保存済みの接続を、入力に表示する。API キーのヘッダー名は、認証方式が API キーのときだけ', async () => {
    renderApp('/settings/equipment', routes({}, settings([status({ connection: CONNECTION })])));
    const { section } = await openConnection();

    expect(within(section).getByLabelText<HTMLInputElement>('ホスト', { exact: false }).value).toBe(
      'fileserver.example.ac.jp',
    );
    expect(within(section).getByLabelText<HTMLInputElement>('ポート', { exact: false }).value).toBe(
      '8443',
    );
    expect(
      within(section).getByLabelText<HTMLInputElement>('ヘッダー名', { exact: false }).value,
    ).toBe('X-Auth-Token');

    choose(section, '認証方式', 'BASIC');
    expect(within(section).queryByLabelText('ヘッダー名', { exact: false })).toBeNull();
  });

  it('ポートを省略すると、プロトコルの既定（HTTPS は 443、HTTP は 80）を、案内に示す', async () => {
    renderApp(
      '/settings/equipment',
      routes({}, settings([status({ connection: { ...BASIC, port: undefined } })])),
    );
    const { section } = await openConnection();

    expect(
      within(section).getByLabelText<HTMLInputElement>('ポート', { exact: false }).placeholder,
    ).toBe('443');
    choose(section, 'プロトコル', 'HTTP');
    expect(
      within(section).getByLabelText<HTMLInputElement>('ポート', { exact: false }).placeholder,
    ).toBe('80');
  });

  it('接続が未設定の設備は、「接続先が設定されていません」の案内を示し、入力は空から始まる', async () => {
    renderApp(
      '/settings/equipment',
      routes(
        {},
        settings([
          status({
            connection: undefined,
            credentials: { state: 'NOT_REQUIRED' },
          }),
        ]),
      ),
    );
    const { section } = await openConnection();

    expect(within(section).getByTestId('equipment-connection-unset').textContent).toContain(
      '接続先が設定されていません',
    );
    expect(within(section).getByLabelText<HTMLInputElement>('ホスト', { exact: false }).value).toBe(
      '',
    );
    expect(within(section).queryByTestId('equipment-connection-remove')).toBeNull();
  });

  it('設備の接続があるときは、未設定の注意を示さない', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    expect(within(section).queryByTestId('equipment-connection-unset')).toBeNull();
  });

  it('プロトコルが HTTP のときだけ、通信が暗号化されない旨を警告する', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    expect(within(section).queryByTestId('equipment-connection-plaintext-warning')).toBeNull();
    choose(section, 'プロトコル', 'HTTP');

    const warning = within(section).getByTestId('equipment-connection-plaintext-warning');
    expect(warning.getAttribute('role')).toBe('alert');
    expect(warning.textContent).toContain('暗号化されません');
    expect(warning.textContent).toContain('HTTPS');
  });

  it('プロトコルが HTTP で、認証方式が「なし」以外のときだけ、認証情報が暗号化されずに送られる旨を警告する。保存は妨げない', async () => {
    renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();
    const testId = 'equipment-connection-plaintext-auth-warning';

    // HTTPS + 認証あり（既定の接続）: 出さない
    expect(within(section).queryByTestId(testId)).toBeNull();

    // HTTP + 認証あり
    choose(section, 'プロトコル', 'HTTP');
    const warning = within(section).getByTestId(testId);
    expect(warning.getAttribute('role')).toBe('alert');
    expect(warning.textContent).toContain('認証情報');
    expect(warning.textContent).toContain('暗号化されずに');
    expect(warning.textContent).toContain('HTTPS');
    expect(within(form).getByRole('button', { name: '保存' }).hasAttribute('disabled')).toBe(false);

    // HTTP + 認証なし: 出さない
    choose(section, '認証方式', 'NONE');
    expect(within(section).queryByTestId(testId)).toBeNull();

    // HTTP + Basic / Bearer: 出す
    choose(section, '認証方式', 'BASIC');
    expect(within(section).queryByTestId(testId)).not.toBeNull();
    choose(section, '認証方式', 'BEARER');
    expect(within(section).queryByTestId(testId)).not.toBeNull();

    // HTTPS に戻す: 出さない
    choose(section, 'プロトコル', 'HTTPS');
    expect(within(section).queryByTestId(testId)).toBeNull();
  });
});

describe('保存（取り込みの設定 → 接続の順）', () => {
  it('取り込みの設定（ファイルパス・取得間隔・自動取り込み）の API に、入力を送る。空のファイルパス・既定の取得間隔は送らない。保存すると、閉じて、「接続設定を保存しました」を示す', async () => {
    const { calls } = renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();

    expect(
      within(section).getByLabelText<HTMLSelectElement>('取得間隔', { exact: false }).value,
    ).toBe('');
    expect(
      Array.from(
        within(section).getByLabelText<HTMLSelectElement>('取得間隔', { exact: false }).options,
      ).map((option) => option.textContent),
    ).toEqual([
      '既定（ロボット 1 分・環境センサー 5 分）',
      '1 分',
      '5 分',
      '10 分',
      '15 分',
      '30 分',
      '60 分',
    ]);
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect((await screen.findByTestId('equipment-notice')).textContent).toBe(
      '接続設定を保存しました。',
    );
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')[0]?.body).toEqual({
      autoIngestEnabled: true,
    });
    expect(screen.queryByTestId('connection-settings')).toBeNull();
    // 設備の登録・修正の API は、呼ばない
    expect(callsOf(calls, 'PUT', '/equipment/ROBOT-01')).toHaveLength(0);
  });

  it('ファイルパス・取得間隔・自動取り込みを変えて保存すると、その値を送る。「自動取り込みを有効にする」を外すと、false を送る', async () => {
    const { calls } = renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();

    choose(section, 'ファイルパス', ' /data/robot-new.json ');
    choose(section, '取得間隔', '15');
    fireEvent.click(within(section).getByTestId('connection-auto-ingest'));
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    await screen.findByTestId('equipment-notice');
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')[0]?.body).toEqual({
      sourceFilePath: '/data/robot-new.json',
      intervalMinutes: 15,
      autoIngestEnabled: false,
    });
  });

  it('保存済みのファイルパス・取得間隔を、入力に表示する。ファイルパスを空にし、取得間隔を既定に戻して保存すると、どちらも送らない（解除）', async () => {
    const tree = equipmentTree();
    const robot = tree.facilities[0]?.children[0];
    if (robot !== undefined) {
      Object.assign(robot, { sourceFilePath: '/data/robot-01.json', intervalMinutes: 30 });
    }
    const { calls } = renderApp(
      '/settings/equipment',
      routes({ 'GET /equipment': () => jsonResponse(tree) }),
    );
    const { form, section } = await openConnection();

    expect(
      within(section).getByLabelText<HTMLInputElement>('ファイルパス', { exact: false }).value,
    ).toBe('/data/robot-01.json');
    expect(
      within(section).getByLabelText<HTMLSelectElement>('取得間隔', { exact: false }).value,
    ).toBe('30');
    choose(section, 'ファイルパス', '');
    choose(section, '取得間隔', '');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    await screen.findByTestId('equipment-notice');
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')[0]?.body).toEqual({
      autoIngestEnabled: true,
    });
  });

  it('ファイルパスの形式が不正なときは、送らずに、項目に表示する（正しくすれば送る）', async () => {
    const { calls } = renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();

    choose(section, 'ファイルパス', 'data/robot-01.json');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect(
      await within(section).findByText('ファイルパスは、/ で始まるファイル 1 つを', {
        exact: false,
      }),
    ).toBeDefined();
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(0);
    expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);

    choose(section, 'ファイルパス', '/data/robot-01.json');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));
    await screen.findByTestId('equipment-notice');
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(1);
  });

  it('サーバーが、取り込みの設定の項目のエラー（ファイルパスの重複など）を返したら、その項目に表示し、ダイアログを閉じない。接続は送らない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/settings': () =>
          errorBody(422, 'VALIDATION_ERROR', '入力内容を確認してください', [
            { name: 'sourceFilePath', message: '別の設備が、同じファイルパスを使っています' },
          ]),
      }),
    );
    const { form, section } = await openConnection();

    choose(section, 'ファイルパス', '/data/robot-01.json');
    choose(section, 'ホスト', 'new.example.ac.jp');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect(
      await within(section).findByText('別の設備が、同じファイルパスを使っています'),
    ).toBeDefined();
    expect(screen.getByTestId('connection-settings')).toBeDefined();
    expect(screen.queryByTestId('equipment-notice')).toBeNull();
    expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
  });

  it('取り込みの設定を保存してから、変えた接続を保存する（ポートの省略は送らない）。認証情報の値は、送らない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/connection': () =>
          jsonResponse(connectionResponse({ connection: { ...BASIC, host: 'new.example.ac.jp' } })),
      }),
    );
    const { form, section } = await openConnection();

    choose(section, 'ホスト', 'New.Example.ac.jp');
    choose(section, 'ポート', '');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect((await screen.findByTestId('equipment-notice')).textContent).toBe(
      '接続設定を保存しました。',
    );
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/connection')[0]?.body).toEqual({
      connection: {
        type: 'HTTP',
        protocol: 'HTTPS',
        host: 'new.example.ac.jp',
        authMethod: 'BASIC',
        // 認証方式が API キー以外でも、保存済みのヘッダー名は、そのまま保つ
        apiKeyHeaderName: 'X-Auth-Token',
      },
    });
    expect(indexOfCall(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toBeLessThan(
      indexOfCall(calls, 'PUT', '/ingestion/equipment/ROBOT-01/connection'),
    );
    expect(screen.queryByTestId('connection-settings')).toBeNull();
  });

  it('接続を変えていないときは、接続を送らない（空白・大文字小文字の違いだけも、送らない）', async () => {
    const { calls } = renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();

    choose(section, 'ホスト', ' FILESERVER.example.ac.jp ');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    await screen.findByTestId('equipment-notice');
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(1);
    expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
  });

  it('接続が未設定で、何も入力しないときは、接続を送らない（未設定のまま）', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes(
        {},
        settings([
          status({
            connection: undefined,
            credentials: { state: 'NOT_REQUIRED' },
          }),
        ]),
      ),
    );
    const { form } = await openConnection();

    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    await screen.findByTestId('equipment-notice');
    expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
  });

  it('接続が未設定の設備に、ポートを入力して保存すると、ポートを数値で送る', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes(
        {
          'PUT /ingestion/equipment/ROBOT-01/connection': () =>
            // 応答に接続がなくても（省略できる）、送った接続を、保存済みとして扱う
            jsonResponse(connectionResponse({ connection: undefined })),
        },
        settings([
          status({
            connection: undefined,
            credentials: { state: 'NOT_REQUIRED' },
          }),
        ]),
      ),
    );
    const { form, section } = await openConnection();

    choose(section, 'ホスト', 'robot.example.ac.jp');
    choose(section, 'ポート', '9443');
    choose(section, '認証方式', 'BASIC');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    await screen.findByTestId('equipment-notice');
    const body = callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/connection')[0]?.body as {
      connection: { port: number };
    };
    expect(body.connection.port).toBe(9443);
  });

  it('設備の登録は、ファイルパス・取得間隔・接続を送らない。登録のあとに、取り込みの設定・接続の API も呼ばない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({ 'POST /equipment': () => jsonResponse(SAVED_EQUIPMENT, 201) }),
    );
    const form = await openChild();
    fillChild(form);
    fireEvent.click(within(form).getByRole('button', { name: '登録する' }));

    expect((await screen.findByTestId('equipment-notice')).textContent).toBe('登録しました。');
    expect(callsOf(calls, 'POST', '/equipment')[0]?.body).toEqual({
      equipmentId: 'ROBOT-02',
      equipmentType: 'ROBOT',
      name: 'ロボット2',
      facilityId: 'HOUSE-01',
    });
    expect(calls.filter((call) => call.path.startsWith('/ingestion/equipment'))).toEqual([]);
  });

  it('設備の修正は、その設備のいまのファイルパス・取得間隔を、そのまま送る（変更しない）。接続の API は呼ばない', async () => {
    const tree = equipmentTree();
    const robot = tree.facilities[0]?.children[0];
    if (robot !== undefined) {
      Object.assign(robot, { sourceFilePath: '/data/robot-01.json', intervalMinutes: 10 });
    }
    const { calls } = renderApp(
      '/settings/equipment',
      routes({ 'GET /equipment': () => jsonResponse(tree) }),
    );
    const form = await openEdit();

    choose(form, '名称', '収穫ロボット1（改）');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect((await screen.findByTestId('equipment-notice')).textContent).toBe('修正しました。');
    expect(callsOf(calls, 'PUT', '/equipment/ROBOT-01')[0]?.body).toEqual({
      name: '収穫ロボット1（改）',
      facilityId: 'HOUSE-01',
      sourceFilePath: '/data/robot-01.json',
      intervalMinutes: 10,
    });
    expect(calls.filter((call) => call.path.startsWith('/ingestion/equipment'))).toEqual([]);
  });

  it('接続の保存に失敗したら、取り込みの設定は保存済みである旨と、接続のエラー（項目ごと）を、ダイアログに残す。やり直すと、取り込みの設定を保存し直して、接続を保存する', async () => {
    let attempt = 0;
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/connection': () => {
          attempt += 1;
          return attempt === 1
            ? errorBody(422, 'VALIDATION_ERROR', '入力内容を確認してください', [
                {
                  name: 'connection.host',
                  message:
                    '内部のアドレス（ループバック・プライベート・リンクローカルなど）は、接続先に指定できません。',
                },
              ])
            : jsonResponse(connectionResponse());
        },
      }),
    );
    const { form, section } = await openConnection();
    choose(section, 'ホスト', '169.254.169.254');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect((await within(form).findByTestId('equipment-partial')).textContent).toBe(
      '取り込みの設定は保存しました。接続は、保存できませんでした。内容を確認して、もう一度「保存」を押してください。',
    );
    expect(within(form).getByText('内部のアドレス', { exact: false })).toBeDefined();
    expect(within(form).getByRole('alert').textContent).toBe('入力内容を確認してください');
    // ダイアログは、閉じない
    expect(screen.getByTestId('connection-settings')).toBeDefined();
    expect(screen.queryByTestId('equipment-notice')).toBeNull();

    choose(section, 'ホスト', 'robot1.example.ac.jp');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect((await screen.findByTestId('equipment-notice')).textContent).toBe(
      '接続設定を保存しました。',
    );
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(2);
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/connection')).toHaveLength(2);
  });

  it('接続の保存が、サーバーのエラー（接続のエラー）で失敗しても、取り込みの設定は保存済みである旨を、ダイアログに残す', async () => {
    renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/connection': () =>
          errorBody(500, 'INTERNAL_ERROR', '接続を保存できませんでした'),
      }),
    );
    const { form, section } = await openConnection();

    choose(section, 'ホスト', 'new.example.ac.jp');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect((await within(form).findByTestId('equipment-partial')).textContent).toContain(
      '取り込みの設定は保存しました',
    );
    expect((await within(form).findByRole('alert')).textContent).toBe('接続を保存できませんでした');
    expect(screen.getByTestId('connection-settings')).toBeDefined();
    expect(screen.queryByTestId('equipment-notice')).toBeNull();
  });

  it('取り込みの設定の保存に失敗したら、接続は送らない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/settings': () =>
          errorBody(500, 'INTERNAL_ERROR', '保存できませんでした'),
      }),
    );
    const { form, section } = await openConnection();

    choose(section, 'ホスト', 'new.example.ac.jp');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect((await within(form).findByRole('alert')).textContent).toBe('保存できませんでした');
    expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
  });
});

describe('接続の入力の検証（共有のスキーマ。項目ごとにエラー）', () => {
  it.each([
    [
      'ホストが空',
      { name: 'ホスト', value: '' },
      'ホスト名は、FQDN・IPv4・[IPv6] で指定してください',
    ],
    [
      'ホストにスキームを含む',
      { name: 'ホスト', value: 'https://fileserver.example.ac.jp' },
      'ホスト名は、FQDN・IPv4・[IPv6] で指定してください',
    ],
    ['ポートが範囲外', { name: 'ポート', value: '70000' }, '65535'],
    [
      'ポートが数字でない',
      { name: 'ポート', value: 'abc' },
      'ポート番号は、1〜65535 の数字で指定してください。',
    ],
    [
      'API キーのヘッダー名が使えない名前',
      { name: '認証方式', value: 'API_KEY', header: 'Authorization' },
      'このヘッダー名は使えません。',
    ],
  ])(
    '不正な入力（%s）は、設備も接続も送らず、項目にエラーを表示する',
    async (_name, change, message) => {
      const { calls } = renderApp('/settings/equipment', routes());
      const { form, section } = await openConnection();

      choose(section, change.name, change.value);
      if ('header' in change) {
        choose(section, 'ヘッダー名', change.header);
      }
      fireEvent.click(within(form).getByRole('button', { name: '保存' }));

      await waitFor(() => {
        expect(within(section).getAllByText(message, { exact: false }).length).toBeGreaterThan(0);
      });
      expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(0);
      expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
    },
  );

  it.each([
    ['プロトコルだけ HTTP にした', { name: 'プロトコル', value: 'HTTP' }],
    ['ポートだけ入力した', { name: 'ポート', value: '8443' }],
    ['認証方式だけ選んだ', { name: '認証方式', value: 'BASIC' }],
  ])(
    '接続が未設定で、%s（ホストは空）ときは、送らず、ホストの項目にエラーを表示する',
    async (_name, change) => {
      const { calls } = renderApp(
        '/settings/equipment',
        routes(
          {},
          settings([
            status({
              connection: undefined,
              credentials: { state: 'NOT_REQUIRED' },
            }),
          ]),
        ),
      );
      const { form, section } = await openConnection();

      choose(section, change.name, change.value);
      fireEvent.click(within(form).getByRole('button', { name: '保存' }));

      await waitFor(() => {
        expect(
          within(section).getAllByText('ホスト名は、FQDN・IPv4・[IPv6] で指定してください', {
            exact: false,
          }).length,
        ).toBeGreaterThan(0);
      });
      expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
      expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(0);
    },
  );

  it('取り込みの設定（ファイルパス）の入力のエラーと、接続の入力のエラーを、同時に表示する', async () => {
    renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();

    choose(section, 'ファイルパス', 'data/robot-01.json');
    choose(section, 'ホスト', '');
    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect(
      await within(form).findByText('ファイルパスは、/ で始まるファイル 1 つを', { exact: false }),
    ).toBeDefined();
    expect(
      within(section).getAllByText('ホスト名は、FQDN・IPv4・[IPv6] で指定してください', {
        exact: false,
      }).length,
    ).toBeGreaterThan(0);
  });

  it('取り込みの設定が正しくても、接続の入力が不正なら、取り込みの設定も送らず、項目にエラーを表示する', async () => {
    const { calls } = renderApp('/settings/equipment', routes());
    const { form, section } = await openConnection();
    choose(section, 'ファイルパス', '/data/robot-01.json');
    choose(section, 'ホスト', 'https://bad.example.ac.jp');

    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    expect(
      (
        await within(form).findAllByText('ホスト名は、FQDN・IPv4・[IPv6] で指定してください', {
          exact: false,
        })
      ).length,
    ).toBeGreaterThan(0);
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(0);
    expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
  });
});

describe('同じ種別の設備から接続をコピー（認証情報は写さない）', () => {
  const COPY_SETTINGS = settings(
    [
      status(),
      status({
        equipmentId: 'ROBOT-07',
        name: 'コピー元ロボット',
        connection: { ...CONNECTION, host: 'source.example.ac.jp', port: 9000 },
        credentials: { state: 'CONFIGURED', updatedAt: UPDATED_AT },
      }),
      // 接続が未設定の設備は、コピー元にならない
      status({
        equipmentId: 'ROBOT-09',
        name: '未設定のロボット',
        connection: undefined,
      }),
    ],
    [
      status({
        equipmentId: 'SENSOR-07',
        name: 'コピー元センサー',
        connection: { ...CONNECTION, host: 'sensor-source.example.ac.jp' },
      }),
    ],
  );

  it('選択肢は、同じ種別で、接続を持つ設備（自分自身を除く）だけ', async () => {
    renderApp('/settings/equipment', routes({}, COPY_SETTINGS));
    const { section } = await openConnection();

    const select = within(section).getByTestId<HTMLSelectElement>('equipment-connection-copy');
    expect([...select.options].map((option) => option.textContent)).toEqual([
      '選択してください',
      'コピー元ロボット（ROBOT-07）',
    ]);
  });

  it('環境センサーのダイアログでは、同じ種別（環境センサー）の設備が、選択肢になる', async () => {
    renderApp('/settings/equipment', routes({}, COPY_SETTINGS));
    const { section } = await openConnection('SENSOR-01');

    expect(
      [...within(section).getByTestId<HTMLSelectElement>('equipment-connection-copy').options].map(
        (option) => option.textContent,
      ),
    ).toEqual(['選択してください', 'コピー元センサー（SENSOR-07）']);
  });

  it('選ぶと、接続の項目（プロトコル・ホスト・ポート・認証方式・ヘッダー名）を入力欄に写し、写した旨と、認証情報は入力し直す旨を表示する。認証情報は写さない（まだ保存していない）', async () => {
    const { calls } = renderApp('/settings/equipment', routes({}, COPY_SETTINGS));
    const { section } = await openConnection();

    fireEvent.change(within(section).getByTestId('equipment-connection-copy'), {
      target: { value: 'ROBOT-07' },
    });

    expect(within(section).getByLabelText<HTMLInputElement>('ホスト', { exact: false }).value).toBe(
      'source.example.ac.jp',
    );
    expect(within(section).getByLabelText<HTMLInputElement>('ポート', { exact: false }).value).toBe(
      '9000',
    );
    expect(
      within(section).getByLabelText<HTMLSelectElement>('認証方式', { exact: false }).value,
    ).toBe('API_KEY');
    expect(
      within(section).getByLabelText<HTMLInputElement>('ヘッダー名', { exact: false }).value,
    ).toBe('X-Auth-Token');
    const copied = within(section).getByTestId('equipment-connection-copied').textContent;
    expect(copied).toContain('コピー元ロボット');
    expect(copied).toContain('まだ保存していません');
    expect(copied).toContain('認証情報は、写していません');
    // 認証情報の値は、写さない。写した認証方式は、まだ保存していないため、認証情報の登録は、保存のあとまで使えない（保存のあとに、入力し直す）
    expect(within(section).getByTestId('equipment-credentials-unsaved')).toBeDefined();
    expect(
      within(section).getByRole<HTMLButtonElement>('button', { name: '認証情報を保存' }).disabled,
    ).toBe(true);
    // 認証情報の欄は、写した認証方式（API キー）の入力欄になり、値は空のまま
    expect(
      within(within(section).getByTestId('equipment-credentials')).getByLabelText<HTMLInputElement>(
        'API キー',
      ).value,
    ).toBe('');
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-07/credentials')).toHaveLength(0);
    expect(calls.filter((call) => call.path.includes('/connection'))).toEqual([]);
  });

  it('コピーしたあと、保存すると、写した接続を、この設備の接続として保存する。コピー元の設備には、何も送らない。認証情報は、写さない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes(
        {
          'PUT /ingestion/equipment/ROBOT-01/connection': () => jsonResponse(connectionResponse()),
        },
        COPY_SETTINGS,
      ),
    );
    const { form, section } = await openConnection();
    fireEvent.change(within(section).getByTestId('equipment-connection-copy'), {
      target: { value: 'ROBOT-07' },
    });

    fireEvent.click(within(form).getByRole('button', { name: '保存' }));

    await screen.findByTestId('equipment-notice');
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/connection')[0]?.body).toEqual({
      connection: {
        type: 'HTTP',
        protocol: 'HTTPS',
        host: 'source.example.ac.jp',
        port: 9000,
        authMethod: 'API_KEY',
        apiKeyHeaderName: 'X-Auth-Token',
      },
    });
    expect(calls.filter((call) => call.path.includes('/ROBOT-07'))).toEqual([]);
    expect(calls.filter((call) => call.path.endsWith('/credentials'))).toEqual([]);
  });

  it('コピーできる設備がなければ、選択欄を使えなくして、その旨を示す', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    const select = within(section).getByTestId<HTMLSelectElement>('equipment-connection-copy');
    expect(select.disabled).toBe(true);
    expect(select.options[0]?.textContent).toContain('コピーできる設備');
  });
});

describe('設備の接続を未設定に戻す', () => {
  it('確認の文言を示し、キャンセルでは、何も送らない。確定すると、削除して、未設定を反映する', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'DELETE /ingestion/equipment/ROBOT-01/connection': () =>
          jsonResponse({
            equipmentId: 'ROBOT-01',
            credentials: { state: 'NOT_REQUIRED' },
          }),
      }),
    );
    const { section } = await openConnection();

    fireEvent.click(within(section).getByTestId('equipment-connection-remove'));
    const confirm = within(section).getByTestId('equipment-connection-remove-confirm');
    expect(confirm.textContent).toContain('未設定に戻します');
    expect(confirm.textContent).toContain('接続先が設定されていません');
    fireEvent.click(within(confirm).getByRole('button', { name: 'キャンセル' }));
    expect(within(section).queryByTestId('equipment-connection-remove-confirm')).toBeNull();
    expect(callsOf(calls, 'DELETE', '/ingestion/equipment/ROBOT-01/connection')).toHaveLength(0);

    fireEvent.click(within(section).getByTestId('equipment-connection-remove'));
    fireEvent.click(within(section).getByTestId('equipment-connection-remove-yes'));

    expect((await within(section).findByTestId('equipment-connection-result')).textContent).toBe(
      '接続を未設定に戻しました。',
    );
    expect(callsOf(calls, 'DELETE', '/ingestion/equipment/ROBOT-01/connection')).toHaveLength(1);
    // 解除のあと: 未設定。入力は空に戻り、解除のボタンは出ない（ダイアログは、閉じない）
    expect(within(section).getByTestId('equipment-connection-unset')).toBeDefined();
    expect(within(section).getByLabelText<HTMLInputElement>('ホスト', { exact: false }).value).toBe(
      '',
    );
    expect(within(section).queryByTestId('equipment-connection-remove')).toBeNull();
    expect(screen.getByTestId('connection-settings')).toBeDefined();
  });

  it('解除に失敗したら、エラーを表示し、確認は残す', async () => {
    renderApp(
      '/settings/equipment',
      routes({
        'DELETE /ingestion/equipment/ROBOT-01/connection': () =>
          errorBody(500, 'INTERNAL_ERROR', '解除できませんでした'),
      }),
    );
    const { section } = await openConnection();

    fireEvent.click(within(section).getByTestId('equipment-connection-remove'));
    fireEvent.click(within(section).getByTestId('equipment-connection-remove-yes'));

    expect((await within(section).findByRole('alert')).textContent).toBe('解除できませんでした');
    expect(within(section).getByTestId('equipment-connection-remove-confirm')).toBeDefined();
  });

  it('接続設定のダイアログは、設備が必ず存在するため、保存済みの接続があれば、接続テスト・解除のボタンを、常に使える（登録のダイアログには、接続の欄自体がない）', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    expect(
      within(section).getByRole<HTMLButtonElement>('button', { name: '接続テスト' }).disabled,
    ).toBe(false);
    expect(
      within(section).getByTestId<HTMLButtonElement>('equipment-connection-remove').disabled,
    ).toBe(false);
  });
});

describe('その設備だけの接続テスト', () => {
  it('その設備の API を呼び、結果を表示する（成功は成功の表示、失敗は失敗の表示。接続先・認証情報は、サーバーが返す文言のまま）', async () => {
    let ok = true;
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'POST /ingestion/equipment/ROBOT-01/test': () =>
          jsonResponse(
            ok
              ? { ok: true, message: '接続できました。' }
              : {
                  ok: false,
                  message:
                    '接続できませんでした（認証情報が設定されていません）。接続先と認証情報の設定を確認してください。',
                },
          ),
      }),
    );
    const { section } = await openConnection();

    fireEvent.click(within(section).getByRole('button', { name: '接続テスト' }));
    const success = await within(section).findByTestId('equipment-connection-result');
    expect(success.textContent).toBe('接続できました。');
    expect(success.className).toContain('form-success');
    expect(callsOf(calls, 'POST', '/ingestion/equipment/ROBOT-01/test')).toHaveLength(1);

    ok = false;
    fireEvent.click(within(section).getByRole('button', { name: '接続テスト' }));
    await waitFor(() => {
      expect(within(section).getByTestId('equipment-connection-result').textContent).toContain(
        '認証情報が設定されていません',
      );
    });
    expect(within(section).getByTestId('equipment-connection-result').className).toContain(
      'form-error',
    );
  });

  it('接続テストの API が失敗したら、エラーを表示する', async () => {
    renderApp(
      '/settings/equipment',
      routes({
        'POST /ingestion/equipment/ROBOT-01/test': () =>
          errorBody(500, 'INTERNAL_ERROR', 'テストできませんでした'),
      }),
    );
    const { section } = await openConnection();

    fireEvent.click(within(section).getByRole('button', { name: '接続テスト' }));

    expect((await within(section).findByRole('alert')).textContent).toBe('テストできませんでした');
  });

  it('接続の入力を変更していて、まだ保存していないときは、先に保存するよう案内し、接続テストできない（テストは、保存済みの接続で行うため）', async () => {
    renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    expect(
      within(section).getByRole<HTMLButtonElement>('button', { name: '接続テスト' }).disabled,
    ).toBe(false);
    choose(section, 'ポート', '9999');

    expect(
      within(section).getByRole<HTMLButtonElement>('button', { name: '接続テスト' }).disabled,
    ).toBe(true);
    expect(within(section).getByTestId('equipment-connection-test-unsaved').textContent).toContain(
      '保存してから、接続テストをしてください',
    );
  });

  it('接続テストの実行中は、ボタンに実行中の表示を出し、使えなくする', async () => {
    let finish: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    renderApp(
      '/settings/equipment',
      routes({ 'POST /ingestion/equipment/ROBOT-01/test': () => pending }),
    );
    const { section } = await openConnection();

    fireEvent.click(within(section).getByRole('button', { name: '接続テスト' }));

    await waitFor(() => {
      expect(
        within(section).getByRole<HTMLButtonElement>('button', { name: '接続テスト中…' }).disabled,
      ).toBe(true);
    });
    finish(jsonResponse({ ok: true, message: '接続できました。' }));
    await within(section).findByTestId('equipment-connection-result');
  });
});

describe('認証情報の登録（D-47。書き込み専用。設備ごと）', () => {
  it('状態を示す: 未設定・設定済み（更新日時つき）・確認できない。認証が不要（認証なし）・接続が未設定は、登録の欄を出さない', async () => {
    const view = renderApp('/settings/equipment', routes());
    let { section } = await openConnection();
    expect(within(section).getByTestId('equipment-credentials-status').textContent).toContain(
      '未設定',
    );
    view.unmount();

    renderApp(
      '/settings/equipment',
      routes(
        {},
        settings([status({ credentials: { state: 'CONFIGURED', updatedAt: UPDATED_AT } })]),
      ),
    );
    ({ section } = await openConnection());
    const configured = within(section).getByTestId('equipment-credentials-status').textContent;
    expect(configured).toContain('設定済み');
    expect(configured).toContain('2026');
  });

  it('状態を確認できないとき・認証が不要のとき', async () => {
    const view = renderApp(
      '/settings/equipment',
      routes({}, settings([status({ credentials: { state: 'UNAVAILABLE' } })])),
    );
    let { section } = await openConnection();
    expect(within(section).getByTestId('equipment-credentials-status').textContent).toContain(
      '確認できません',
    );
    view.unmount();

    renderApp(
      '/settings/equipment',
      routes(
        {},
        settings([
          status({
            connection: { ...BASIC, authMethod: 'NONE' },
            credentials: { state: 'NOT_REQUIRED' },
          }),
        ]),
      ),
    );
    ({ section } = await openConnection());
    expect(within(section).queryByTestId('equipment-credentials')).toBeNull();
    expect(within(section).queryByTestId('equipment-connection-credentials-note')).toBeNull();
  });

  it('認証方式ごとに、合う入力欄だけを示す（Basic: ユーザー名・パスワード、Bearer: トークン、API キー: ヘッダー名と API キー）。なしは、認証情報の欄を出さない', async () => {
    const cases = [
      { connection: BASIC, shown: ['ユーザー名', 'パスワード'], hidden: ['トークン', 'API キー'] },
      { connection: BEARER, shown: ['トークン'], hidden: ['ユーザー名', 'パスワード', 'API キー'] },
      {
        connection: CONNECTION,
        shown: ['API キー'],
        hidden: ['ユーザー名', 'パスワード', 'トークン'],
      },
    ];
    for (const item of cases) {
      const view = renderApp(
        '/settings/equipment',
        routes({}, settings([status({ connection: item.connection })])),
      );
      const { section } = await openConnection();
      const credentials = within(section).getByTestId('equipment-credentials');
      for (const label of item.shown) {
        expect(within(credentials).getByLabelText(label, { exact: false })).toBeDefined();
      }
      for (const label of item.hidden) {
        expect(within(credentials).queryByLabelText(label, { exact: false })).toBeNull();
      }
      view.unmount();
    }

    renderApp(
      '/settings/equipment',
      routes(
        {},
        settings([
          status({
            connection: { ...BEARER, authMethod: 'NONE' },
            credentials: { state: 'NOT_REQUIRED' },
          }),
        ]),
      ),
    );
    const { section } = await openConnection();
    expect(within(section).queryByTestId('equipment-credentials')).toBeNull();
  });

  it('API キーのときは、ヘッダー名（接続の項目）と、API キーの値（認証情報）の両方を示す', async () => {
    renderApp('/settings/equipment', routes({}, settings([status({ connection: CONNECTION })])));
    const { section } = await openConnection();

    expect(within(section).getByLabelText('API キーのヘッダー名', { exact: false })).toBeDefined();
    expect(
      within(within(section).getByTestId('equipment-credentials')).getByLabelText('API キー'),
    ).toBeDefined();
  });

  it('認証方式を切り替えると、選んだ方式の入力欄に変わる（未保存の間は、入力できず、先に接続を保存する案内を示す）。「なし」にすると、欄が消える', async () => {
    renderApp('/settings/equipment', routes({}, settings([status({ connection: BEARER })])));
    const { section } = await openConnection();
    expect(within(section).getByLabelText('トークン', { exact: false })).toBeDefined();

    choose(section, '認証方式', 'BASIC');
    expect(within(section).queryByLabelText('トークン', { exact: false })).toBeNull();
    const username = within(section).getByLabelText<HTMLInputElement>('ユーザー名', {
      exact: false,
    });
    expect(username.disabled).toBe(true);
    expect(within(section).getByTestId('equipment-credentials-unsaved')).toBeDefined();

    choose(section, '認証方式', 'API_KEY');
    expect(within(section).queryByLabelText('ユーザー名', { exact: false })).toBeNull();
    expect(
      within(within(section).getByTestId('equipment-credentials')).getByLabelText('API キー'),
    ).toBeDefined();

    choose(section, '認証方式', 'NONE');
    expect(within(section).queryByTestId('equipment-credentials')).toBeNull();
  });

  it('Basic: ユーザー名とパスワード（伏せ字）を入力して保存する。設備の認証情報の API に、値を送り、入力欄を空に戻し、画面に値を残さない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/credentials': () =>
          jsonResponse({ state: 'CONFIGURED', updatedAt: UPDATED_AT }),
      }),
    );
    const { section } = await openConnection();
    const settingsCalls = callsOf(calls, 'GET', '/ingestion/settings').length;
    const password = within(section).getByLabelText<HTMLInputElement>('パスワード', {
      exact: false,
    });
    expect(password.type).toBe('password');
    expect(password.autocomplete).toBe('new-password');

    fireEvent.change(within(section).getByLabelText('ユーザー名', { exact: false }), {
      target: { value: 'dummy-user' },
    });
    fireEvent.change(password, { target: { value: DUMMY_PASSWORD } });
    fireEvent.click(within(section).getByRole('button', { name: '認証情報を保存' }));

    expect((await within(section).findByTestId('equipment-connection-result')).textContent).toBe(
      '認証情報を保存しました。',
    );
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')[0]?.body).toEqual({
      authMethod: 'BASIC',
      username: 'dummy-user',
      password: DUMMY_PASSWORD,
    });
    expect(within(section).getByTestId('equipment-credentials-status').textContent).toContain(
      '設定済み',
    );
    expect(
      within(section).getByLabelText<HTMLInputElement>('パスワード', { exact: false }).value,
    ).toBe('');
    expect(
      within(section).getByLabelText<HTMLInputElement>('ユーザー名', { exact: false }).value,
    ).toBe('');
    expect(document.body.innerHTML).not.toContain(DUMMY_PASSWORD);
    // 取り込みを読み直す
    await waitFor(() => {
      expect(callsOf(calls, 'GET', '/ingestion/settings').length).toBeGreaterThan(settingsCalls);
    });
    // ダイアログは、閉じない（取り込みの設定は、保存していない）
    expect(screen.getByTestId('connection-settings')).toBeDefined();
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(0);
  });

  it('Bearer・API キー: トークン・API キーの入力は、伏せ字で、保存して、送る', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes(
        {
          'PUT /ingestion/equipment/ROBOT-01/credentials': () =>
            jsonResponse({ state: 'CONFIGURED' }),
          'PUT /ingestion/equipment/SENSOR-01/credentials': () =>
            jsonResponse({ state: 'CONFIGURED' }),
        },
        settings(
          [status({ connection: BEARER })],
          [
            status({
              equipmentId: 'SENSOR-01',
              name: '環境センサー1',
              connection: CONNECTION,
            }),
          ],
        ),
      ),
    );
    const { form, section } = await openConnection();
    const token = within(section).getByLabelText<HTMLInputElement>('トークン', { exact: false });
    expect(token.type).toBe('password');
    fireEvent.change(token, { target: { value: 'dummy-token' } });
    fireEvent.click(within(section).getByRole('button', { name: '認証情報を保存' }));
    await within(section).findByTestId('equipment-connection-result');
    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }));

    const { section: sensorSection } = await openConnection('SENSOR-01');
    const apiKey = within(sensorSection).getByLabelText<HTMLInputElement>('API キー', {
      exact: true,
    });
    expect(apiKey.type).toBe('password');
    fireEvent.change(apiKey, { target: { value: 'dummy-api-key' } });
    fireEvent.click(within(sensorSection).getByRole('button', { name: '認証情報を保存' }));
    await within(sensorSection).findByTestId('equipment-connection-result');

    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')[0]?.body).toEqual({
      authMethod: 'BEARER',
      token: 'dummy-token',
    });
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/SENSOR-01/credentials')[0]?.body).toEqual({
      authMethod: 'API_KEY',
      apiKey: 'dummy-api-key',
    });
  });

  it('認証情報の欄で Enter を押すと、接続設定のフォームは送らず、認証情報を保存する。入力が足りないときは、保存せず、接続設定のフォームも送らない。Enter 以外のキーは、何もしない', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/credentials': () =>
          jsonResponse({ state: 'CONFIGURED', updatedAt: UPDATED_AT }),
      }),
    );
    const { section } = await openConnection();
    const user = within(section).getByLabelText('ユーザー名', { exact: false });
    const password = within(section).getByLabelText('パスワード', { exact: false });

    // 入力が足りない（ユーザー名だけ）: Enter でも、保存しない
    fireEvent.change(user, { target: { value: 'dummy-user' } });
    fireEvent.keyDown(user, { key: 'Enter' });
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(0);
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(0);

    // Enter 以外のキーは、何もしない
    fireEvent.change(password, { target: { value: DUMMY_PASSWORD } });
    fireEvent.keyDown(password, { key: 'a' });
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(0);

    // 入力がそろって Enter: 認証情報を保存する（設備のフォームは、送らない）
    fireEvent.keyDown(password, { key: 'Enter' });
    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(1);
    });
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/settings')).toHaveLength(0);
  });

  it('認証情報を保存している間に、もう一度 Enter を押しても、保存は二重に送らない。保存中の表示は、1 件目が終わるまで戻らない', async () => {
    let finish: (response: Response) => void = () => undefined;
    const { calls } = renderApp(
      '/settings/equipment',
      routes({
        'PUT /ingestion/equipment/ROBOT-01/credentials': () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
      }),
    );
    const { section } = await openConnection();
    const user = within(section).getByLabelText('ユーザー名', { exact: false });
    const password = within(section).getByLabelText('パスワード', { exact: false });
    fireEvent.change(user, { target: { value: 'dummy-user' } });
    fireEvent.change(password, { target: { value: DUMMY_PASSWORD } });

    fireEvent.keyDown(password, { key: 'Enter' });
    await waitFor(() => {
      expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(1);
    });
    fireEvent.keyDown(password, { key: 'Enter' });
    fireEvent.keyDown(user, { key: 'Enter' });

    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(1);
    expect(
      within(section).getByRole<HTMLButtonElement>('button', { name: '認証情報を保存' }).disabled,
    ).toBe(true);

    finish(jsonResponse({ state: 'CONFIGURED', updatedAt: UPDATED_AT }));
    expect((await within(section).findByTestId('equipment-connection-result')).textContent).toBe(
      '認証情報を保存しました。',
    );
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(1);
  });

  it.each([
    ['ユーザー名が空', { ユーザー名: '', パスワード: 'p' }, 'ユーザー名を入力してください。'],
    ['パスワードが空', { ユーザー名: 'u', パスワード: '' }, 'パスワードを入力してください。'],
    [
      'ユーザー名に : を含む',
      { ユーザー名: 'a:b', パスワード: 'p' },
      'ユーザー名に : は使えません。',
    ],
  ])('不正な入力（%s）は、送らず、項目にエラーを表示する', async (_name, values, message) => {
    const { calls } = renderApp('/settings/equipment', routes());
    const { section } = await openConnection();

    for (const [label, value] of Object.entries(values)) {
      fireEvent.change(within(section).getByLabelText(label, { exact: false }), {
        target: { value },
      });
    }
    fireEvent.click(within(section).getByRole('button', { name: '認証情報を保存' }));

    expect(await within(section).findByText(message)).toBeDefined();
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(0);
  });

  it('トークンに空白を含むときは、送らず、エラーを表示する', async () => {
    const { calls } = renderApp(
      '/settings/equipment',
      routes({}, settings([status({ connection: BEARER })])),
    );
    const { section } = await openConnection();

    fireEvent.change(within(section).getByLabelText('トークン', { exact: false }), {
      target: { value: 'dummy token' },
    });
    fireEvent.click(within(section).getByRole('button', { name: '認証情報を保存' }));

    expect(
      await within(section).findByText('英数字と記号だけで入力してください', { exact: false }),
    ).toBeDefined();
    expect(callsOf(calls, 'PUT', '/ingestion/equipment/ROBOT-01/credentials')).toHaveLength(0);
  });

  it('サーバーが項目のエラーを返したら、その項目に表示する。入力は、そのまま残す（再入力させない）', async () => {
    renderApp(
      '/settings/equipment',
      routes(
        {
          'PUT /ingestion/equipment/ROBOT-01/credentials': () =>
            errorBody(400, 'VALIDATION_ERROR', '入力内容に誤りがあります。', [
              { name: 'authMethod', message: '認証方式が、保存済みの接続と違います' },
            ]),
        },
        settings([status({ connection: BEARER })]),
      ),
    );
    const { section } = await openConnection();
    const token = within(section).getByLabelText<HTMLInputElement>('トークン', { exact: false });

    fireEvent.change(token, { target: { value: 'dummy-token' } });
    fireEvent.click(within(section).getByRole('button', { name: '認証情報を保存' }));

    expect(await within(section).findByText('認証方式が、保存済みの接続と違います')).toBeDefined();
    expect(token.value).toBe('dummy-token');
  });

  it('認証方式を変えて、まだ保存していないときは、先に接続を保存するよう案内し、登録できない', async () => {
    renderApp('/settings/equipment', routes({}, settings([status({ connection: BEARER })])));
    const { section } = await openConnection();

    choose(section, '認証方式', 'BASIC');

    expect(within(section).getByTestId('equipment-credentials-unsaved').textContent).toContain(
      '先に接続を保存',
    );
    expect(
      within(section).getByRole<HTMLButtonElement>('button', { name: '認証情報を保存' }).disabled,
    ).toBe(true);
  });

  it('接続がない設備で、認証方式を選んだだけ（未保存）のときは、登録の欄を出さず、接続を保存したあとに登録できる旨を案内する', async () => {
    renderApp(
      '/settings/equipment',
      routes(
        {},
        settings([
          status({
            connection: undefined,
            credentials: { state: 'NOT_REQUIRED' },
          }),
        ]),
      ),
    );
    const { section } = await openConnection();

    choose(section, '認証方式', 'BASIC');

    expect(within(section).queryByRole('button', { name: '認証情報を保存' })).toBeNull();
    expect(
      within(section).getByTestId('equipment-connection-credentials-note').textContent,
    ).toContain('接続を保存したあとに、登録できます');
  });
});

describe('設備のダイアログの案内（SC-10-5・SC-10-9・取り込みの対象）', () => {
  it('設備 ID の決め方（使える文字・先頭・長さ・登録後は変更できない）を、登録のダイアログ（ハウス・ロボット・環境センサー）に示す。修正のダイアログには、示さない（SC-10-5）', async () => {
    renderApp('/settings/equipment', routes());
    await screen.findAllByTestId('equipment-row');

    fireEvent.click(screen.getByRole('button', { name: 'ハウスの登録' }));
    const rule = within(screen.getByRole('form', { name: 'ハウスを登録' })).getByTestId(
      'equipment-id-rule',
    );
    expect(rule.textContent).toContain('英数字・ハイフン（-）・アンダースコア（_）');
    expect(rule.textContent).toContain('先頭は英数字');
    expect(rule.textContent).toContain('100 文字以内');
    expect(rule.textContent).toContain('登録後は、変更できません');
    fireEvent.click(
      within(screen.getByRole('form', { name: 'ハウスを登録' })).getByRole('button', {
        name: 'キャンセル',
      }),
    );

    const child = await openChild();
    expect(within(child).getByTestId('equipment-id-rule').textContent).toContain('100 文字以内');
    fireEvent.click(within(child).getByRole('button', { name: 'キャンセル' }));

    const edit = await openEdit();
    expect(within(edit).queryByTestId('equipment-id-rule')).toBeNull();
  });

  it('ファイルパスの近くに、「ファイルのパスを設定すると、取り込みの対象になる。接続も設定すること」の案内を示す（接続設定のダイアログ。登録・修正のダイアログ・ハウスにはない）', async () => {
    renderApp('/settings/equipment', routes());
    const child = await openChild();
    expect(within(child).queryByTestId('equipment-file-path-guide')).toBeNull();
    fireEvent.click(within(child).getByRole('button', { name: 'キャンセル' }));

    const robot = await openEdit(1);
    expect(within(robot).queryByTestId('equipment-file-path-guide')).toBeNull();
    fireEvent.click(within(robot).getByRole('button', { name: 'キャンセル' }));

    const house = await openEdit(0);
    expect(within(house).queryByTestId('equipment-file-path-guide')).toBeNull();
    fireEvent.click(within(house).getByRole('button', { name: 'キャンセル' }));

    const { form } = await openConnection();
    const guide = within(form).getByTestId('equipment-file-path-guide').textContent;
    expect(guide).toContain('ファイルのパスを設定すると、取り込みの対象になります');
    expect(guide).toContain('接続（プロトコル・ホスト名など）も設定してください');
  });

  it('ハウスを登録したあと、「ロボット・環境センサーを登録」の案内を示し、押すと、ロボット・環境センサーの登録のダイアログを開く（SC-10-9）', async () => {
    renderApp('/settings/equipment', {
      ...routes(),
      'POST /equipment': () => jsonResponse(SAVED_EQUIPMENT, 201),
    });
    await screen.findAllByTestId('equipment-row');
    fireEvent.click(screen.getByRole('button', { name: 'ハウスの登録' }));
    const form = screen.getByRole('form', { name: 'ハウスを登録' });
    choose(form, '設備ID', 'HOUSE-02');
    choose(form, '名称', 'ハウス2');
    fireEvent.click(within(form).getByRole('button', { name: '登録する' }));

    expect((await screen.findByTestId('equipment-notice')).textContent).toBe('登録しました。');
    const next = screen.getByTestId('equipment-next-step');
    expect(next.textContent).toContain('続けて、ロボット・環境センサーを登録できます');
    fireEvent.click(within(next).getByTestId('equipment-next-register-child'));

    expect(screen.getByRole('dialog', { name: 'ロボット・環境センサーの登録' })).toBeDefined();
    // 案内は、ダイアログを開いたら、消える
    expect(screen.queryByTestId('equipment-next-step')).toBeNull();
  });

  it('ロボット・環境センサーを登録したあと、「データ入力へ」のリンクを示す。修正のあとには、案内を示さない（SC-10-9）', async () => {
    renderApp('/settings/equipment', {
      ...routes(),
      'POST /equipment': () => jsonResponse(SAVED_EQUIPMENT, 201),
    });
    const form = await openChild();
    fillChild(form);
    fireEvent.click(within(form).getByRole('button', { name: '登録する' }));

    await screen.findByTestId('equipment-notice');
    const next = screen.getByTestId('equipment-next-step');
    expect(next.textContent).toContain('ロボット・環境センサーを登録しました');
    expect(within(next).getByRole('link', { name: 'データ入力へ' }).getAttribute('href')).toBe(
      '/data-entry',
    );

    const edit = await openEdit();
    expect(screen.queryByTestId('equipment-next-step')).toBeNull();
    fireEvent.click(within(edit).getByRole('button', { name: '保存' }));
    await screen.findByTestId('equipment-notice');
    expect(screen.queryByTestId('equipment-next-step')).toBeNull();
  });

  it('取り込みからのリンク（?connect=設備 ID）で、その設備の「接続設定」のダイアログを開く。閉じると、URL の指定を外す', async () => {
    renderApp('/settings/equipment?connect=ROBOT-01', routes());

    const form = await screen.findByTestId('connection-settings');
    expect(screen.getByRole('dialog', { name: '接続設定' })).toBeDefined();
    expect(within(form).getByTestId('connection-settings-target').textContent).toContain(
      'ROBOT-01',
    );
    await connectionOf(form);

    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }));

    expect(screen.queryByTestId('connection-settings')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('?connect= の指定が、ハウス・存在しない設備なら、ダイアログを開かない。取り込みの参照権限がなければ、指定があっても開かない', async () => {
    const view = renderApp('/settings/equipment?connect=HOUSE-01', routes());
    await screen.findAllByTestId('equipment-row');
    expect(screen.queryByTestId('connection-settings')).toBeNull();
    view.unmount();

    window.history.pushState(null, '', '/');
    const second = renderApp('/settings/equipment?connect=ROBOT-99', routes());
    await screen.findAllByTestId('equipment-row');
    expect(screen.queryByTestId('connection-settings')).toBeNull();
    second.unmount();

    window.history.pushState(null, '', '/');
    renderApp('/settings/equipment?connect=ROBOT-01', routes(), {
      login: loginWith(['equipment:manage']),
    });
    await screen.findAllByTestId('equipment-row');
    expect(screen.queryByTestId('connection-settings')).toBeNull();
  });

  it('旧い取り込みのリンク（?edit=設備 ID）は、設備の修正のダイアログを開く。修正のダイアログには、接続の欄はない。閉じると、URL の指定を外す', async () => {
    renderApp('/settings/equipment?edit=ROBOT-01', routes());

    const form = await screen.findByTestId('equipment-edit');
    expect(screen.getByRole('dialog', { name: 'ロボットの修正' })).toBeDefined();
    expect(within(form).queryByTestId('equipment-connection')).toBeNull();

    fireEvent.click(within(form).getByRole('button', { name: 'キャンセル' }));

    expect(screen.queryByTestId('equipment-edit')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('設備を変更する権限がなければ、?edit= の指定があっても、ダイアログを開かない', async () => {
    renderApp('/settings/equipment?edit=ROBOT-01', routes(), {
      login: loginWith(['ingestion:read']),
    });
    await screen.findAllByTestId('equipment-row');

    expect(screen.queryByTestId('equipment-edit')).toBeNull();
  });
});
